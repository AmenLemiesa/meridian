// Finding photos in what the viewer picked or dropped, and reading their metadata.
import type { Photo, Kind } from '../model/types';
import { Pool } from '../media/pool';
import { readMeta, type MetaResult } from './metadata';
import { isJunk, kindByName } from './sniff';
import { resolveTime } from './time';

export type Found = { file: File; path: string };

/** Walks a dropped folder (Chrome and Safari give at most ~100 entries per readEntries call). */
export async function filesFromDrop(items: DataTransferItemList): Promise<Found[]> {
  const out: Found[] = [];
  const entries: FileSystemEntry[] = [];
  for (const it of [...items]) {
    const e = it.webkitGetAsEntry?.();
    if (e) entries.push(e);
    else { const f = it.getAsFile(); if (f) out.push({ file: f, path: f.name }); }
  }
  const walk = async (e: FileSystemEntry, prefix: string): Promise<void> => {
    if (e.isFile) {
      const f = await new Promise<File | null>((res) => (e as FileSystemFileEntry).file(res, () => res(null)));
      if (f) out.push({ file: f, path: prefix + f.name });
    } else if (e.isDirectory) {
      const r = (e as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res) => r.readEntries(res, () => res([])));
        if (!batch.length) break;
        for (const c of batch) await walk(c, prefix + e.name + '/');
      }
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

export function filesFromInput(list: FileList): Found[] {
  return [...list].map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name }));
}

export type ScanProgress = { read: number; total: number; located: number; latest?: Photo };

/** Reads every candidate's metadata (a few at a time, off the main thread when possible). */
export async function scan(found: Found[], onProgress: (p: ScanProgress) => void, zoneAt?: (lat: number, lng: number) => string | undefined, signal?: AbortSignal): Promise<{ photos: Photo[]; skipped: number; videos: number }> {
  const candidates = found.filter((f) => !isJunk(f.file.name) && f.file.size > 0);
  const media = candidates.filter((f) => { const k = kindByName(f.file.name); return k !== 'other' || !/\.[a-z0-9]{2,4}$/i.test(f.file.name); });
  const pool = new Pool<File, MetaResult>(() => new Worker(new URL('./meta.worker.ts', import.meta.url)), Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1)), readMeta, { name: 'metadata' });
  const photos: Photo[] = [];
  let read = 0, located = 0, skipped = 0, videos = 0, id = 0;
  let last = 0;
  signal?.addEventListener('abort', () => pool.dispose(), { once: true });
  try {
  await Promise.all(media.map(async (f, i) => {
    if (signal?.aborted) return;
    let r: MetaResult;
    try { r = await pool.run(f.file, i); } catch { if (signal?.aborted) return; r = { kind: kindByName(f.file.name), meta: {}, error: 'unreadable' }; }
    if (signal?.aborted) return;
    read++;
    if (r.kind === 'video') videos++;
    else if (r.kind === 'other' || r.error === 'unreadable') skipped++;
    else {
      const t = resolveTime(r.meta, f.file.name, f.file.lastModified, zoneAt);
      if (r.meta.thumb instanceof ArrayBuffer) r.meta.thumb = new Blob([r.meta.thumb], { type: 'image/jpeg' });
      if (t.source === 'filename' && !r.meta.local && t.floating) r.meta.local = new Date(t.utc).toISOString().slice(0, 19);
      const p: Photo = {
        id: id++, file: f.file, name: f.file.name, path: f.path, size: f.file.size, kind: r.kind as Kind, meta: r.meta,
        utc: t.utc, offsetMin: t.offsetMin, timeSource: t.source, confidence: 'unplaced', aspect: aspectOf(r.meta),
      };
      if (t.floating) p.offsetMin = undefined;
      if (r.meta.lat !== undefined) located++;
      photos.push(p);
      const now = performance.now();
      if (now - last > 60 || read === media.length) { last = now; onProgress({ read, total: media.length, located, latest: p }); return; }
    }
    const now = performance.now();
    if (now - last > 60 || read === media.length) { last = now; onProgress({ read, total: media.length, located }); }
  }));
  } finally {
    pool.dispose();
  }
  // File-time dates: if many share one modification time (a copy, not a capture), they carry no information.
  const fileTimed = photos.filter((p) => p.timeSource === 'file');
  if (fileTimed.length > 5) {
    const span = Math.max(...fileTimed.map((p) => p.utc)) - Math.min(...fileTimed.map((p) => p.utc));
    if (span < 120e3) { const order = [...fileTimed].sort((a, b) => a.path.localeCompare(b.path)); order.forEach((p, i) => (p.utc += i)); } // keep folder order
  }
  // A Live Photo's motion clip (IMG_1234.MOV beside IMG_1234.HEIC) is part of the photo, not a separate video.
  const stems = new Set(photos.map((p) => p.path.replace(/\.[^.]+$/, '').toLowerCase()));
  const live = media.filter((f) => kindByName(f.file.name) === 'video' && stems.has(f.path.replace(/\.[^.]+$/, '').toLowerCase())).length;
  return { photos, skipped, videos: Math.max(0, videos - live) };
}

export function aspectOf(m: { width?: number; height?: number; orientation?: number }) {
  if (!m.width || !m.height) return 0;
  const swap = m.orientation !== undefined && m.orientation >= 5;
  return swap ? m.height / m.width : m.width / m.height;
}
