// Reads what the camera wrote. Runs in a worker when possible; works on the main thread too.
import ExifReader from 'exifreader';
import type { Kind, RawMeta } from '../model/types';
import { exifLocal, gpsUtc, parseOffset } from './time';
import { kindByBytes, kindByName } from './sniff';

type Tag = { description?: string | number; value?: unknown } | undefined;
const str = (t: Tag) => (t?.description !== undefined ? String(t.description).replace(/\0/g, '').trim() || undefined : undefined);
const num = (t: Tag) => {
  if (!t) return;
  const v = t.value;
  if (typeof v === 'number') return v;
  if (Array.isArray(v) && typeof v[0] === 'number') return v.length === 2 && typeof v[1] === 'number' && Number.isInteger(v[0]) ? v[0] / (v[1] || 1) : v[0];
  if (Array.isArray(v) && Array.isArray(v[0])) return (v[0][0] as number) / ((v[0][1] as number) || 1);
  const n = parseFloat(String(t.description));
  return Number.isFinite(n) ? n : undefined;
};

export type MetaResult = { kind: Kind; meta: RawMeta; error?: string };

const HEAD = 256 * 1024;

export async function readMeta(file: File): Promise<MetaResult> {
  let kind = kindByName(file.name);
  let buf: ArrayBuffer;
  try {
    buf = await file.slice(0, Math.min(file.size, HEAD)).arrayBuffer();
  } catch (e) {
    return { kind, meta: {}, error: 'unreadable' };
  }
  kind = kindByBytes(new Uint8Array(buf, 0, Math.min(64, buf.byteLength))) ?? kind;
  if (kind === 'video' || kind === 'other') return { kind, meta: {} };
  let tags = parse(buf);
  // Some files keep their metadata further in (large previews first, or HEIC Exif items after the image data).
  if (!tags?.exif?.DateTimeOriginal && file.size > HEAD && file.size < 80e6) {
    try {
      const full = await file.arrayBuffer();
      tags = parse(full) ?? tags;
    } catch { /* keep what we have */ }
  }
  if (!tags) return { kind, meta: {}, error: kind === 'png' || kind === 'gif' ? undefined : 'nometa' };
  return { kind, meta: extract(tags, kind) };
}

function parse(buf: ArrayBuffer) {
  try {
    return ExifReader.load(buf, { expanded: true, excludeTags: { mpf: true } as never }) as Record<string, Record<string, Tag> & { image?: ArrayBuffer }>;
  } catch {
    return undefined;
  }
}

function extract(t: Record<string, Record<string, Tag> & { image?: ArrayBuffer }>, kind: Kind): RawMeta {
  const e = t.exif ?? {};
  const g = (t.gps ?? {}) as unknown as { Latitude?: number; Longitude?: number; Altitude?: number };
  const m: RawMeta = {};
  m.local = exifLocal(str(e.DateTimeOriginal) ?? str(e.CreateDate) ?? str(e.DateTimeDigitized), str(e.SubSecTimeOriginal))
    ?? exifLocal(xmpDate(t));
  m.offsetMin = parseOffset(str(e.OffsetTimeOriginal) ?? str(e.OffsetTime));
  m.gpsUtc = gpsUtc(str(e.GPSDateStamp), gpsTime(e.GPSTimeStamp));
  if (typeof g.Latitude === 'number' && typeof g.Longitude === 'number' && Number.isFinite(g.Latitude) && Number.isFinite(g.Longitude)
    && Math.abs(g.Latitude) <= 90 && Math.abs(g.Longitude) <= 180 && !(Math.abs(g.Latitude) < 1e-6 && Math.abs(g.Longitude) < 1e-6)) {
    m.lat = g.Latitude; m.lng = g.Longitude;
    if (Number.isFinite(g.Altitude)) m.alt = g.Altitude;
  }
  m.gpsError = num(e.GPSHPositioningError);
  m.direction = num(e.GPSImgDirection);
  m.make = str(e.Make);
  m.model = str(e.Model);
  m.lens = str(e.LensModel);
  m.software = str(e.Software);
  const ori = num(e.Orientation);
  m.orientation = ori && ori >= 1 && ori <= 8 ? ori : undefined;
  const f = t.file ?? {};
  m.width = num(e.PixelXDimension) ?? num(f['Image Width']) ?? num(e.ImageWidth);
  m.height = num(e.PixelYDimension) ?? num(f['Image Height']) ?? num(e.ImageLength);
  m.uniqueId = str(e.ImageUniqueID);
  const comment = str(e.UserComment) ?? '';
  m.isScreenshot = /screenshot/i.test(comment) || (kind === 'png' && !m.make);
  const th = (t as unknown as { Thumbnail?: { image?: ArrayBuffer } }).Thumbnail;
  if (th?.image && th.image.byteLength > 800 && th.image.byteLength < 200000) m.thumb = th.image.slice(0);
  return m;
}

function gpsTime(t: Tag): string | undefined {
  if (!t) return;
  const v = t.value as unknown;
  if (Array.isArray(v) && v.length === 3 && Array.isArray(v[0])) {
    const p = (v as [number, number][]).map(([a, b]) => a / (b || 1));
    return `${p[0]}:${p[1]}:${p[2]}`;
  }
  return str(t);
}

function xmpDate(t: Record<string, Record<string, Tag>>) {
  const x = t.xmp ?? {};
  const d = str(x.DateTimeOriginal) ?? str(x.DateCreated) ?? str(x.CreateDate);
  return d?.replace(/-/g, ':').replace('T', ' ');
}
