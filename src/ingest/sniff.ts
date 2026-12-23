import type { Kind } from '../model/types';

const EXT: Record<string, Kind> = {
  heic: 'heic', heif: 'heic', hif: 'heic', jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg', png: 'png', webp: 'webp', avif: 'avif', gif: 'gif',
  mov: 'video', mp4: 'video', m4v: 'video', '3gp': 'video', avi: 'video', mkv: 'video', webm: 'video',
};

/** Files that are never photos: macOS metadata, Photos edit sidecars, thumbnails caches. */
export function isJunk(name: string) {
  return /^\._|^\.DS_Store$|\.aae$|^Thumbs\.db$|^desktop\.ini$/i.test(name) || name.startsWith('.');
}

export function kindByName(name: string): Kind {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return EXT[ext] ?? 'other';
}

/** Kind from the first bytes, which wins over the extension (iPhone exports often lie). */
export function kindByBytes(b: Uint8Array): Kind | undefined {
  if (b.length < 12) return;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  const box = String.fromCharCode(b[4], b[5], b[6], b[7]);
  if (box === 'ftyp') {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    const head = String.fromCharCode(...b.subarray(8, Math.min(b.length, 40)));
    if (/avif|avis/.test(head) && !/heic|heix/.test(head)) return 'avif';
    if (/^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|heif)$/.test(brand)) return 'heic';
    if (/^(avif|avis)$/.test(brand)) return 'avif';
    return 'video'; // qt, isom, mp42 …
  }
}
