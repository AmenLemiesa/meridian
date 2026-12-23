// Turning camera clock readings into real instants.
import type { RawMeta, TimeSource } from '../model/types';

/** "2024:04:12 15:20:11" (+ subseconds) to "2024-04-12T15:20:11.348", or undefined if implausible. */
export function exifLocal(dt?: string, subsec?: string): string | undefined {
  if (!dt) return;
  const m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dt.trim());
  if (!m) return;
  const [, y, mo, d, h, mi, s] = m;
  const yr = +y;
  if (yr < 1990 || yr > 2100 || +mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +s > 60) return;
  if (y === '2000' && mo === '01' && d === '01') return; // a reset clock
  const ms = subsec && /^\d+$/.test(subsec.trim()) ? '.' + (subsec.trim() + '00').slice(0, 3) : '';
  const sec = +s > 59 ? '59' : s;
  const out = `${y}-${mo}-${d}T${h}:${mi}:${sec}${ms}`;
  return Number.isFinite(Date.parse(out + 'Z')) && new Date(out + 'Z').getUTCDate() === +d ? out : undefined;
}

/** "+09:00" / "-05:30" to minutes. */
export function parseOffset(s?: string): number | undefined {
  const m = s && /^([+-])(\d{2}):?(\d{2})$/.exec(s.trim());
  if (!m) return;
  const v = (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
  return v >= -12 * 60 && v <= 14 * 60 ? v : undefined;
}

/** Wall-clock string read as if it were UTC, in ms. */
export function wallMs(local: string): number {
  return Date.parse(local + 'Z');
}

/** GPS date + time ("2019:03:21", "16:04:21.01") to UTC ms. */
export function gpsUtc(date?: string, time?: string): number | undefined {
  if (!date || !time) return;
  const d = /^(\d{4}):(\d{2}):(\d{2})/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)/.exec(time.trim());
  if (!d || !t) return;
  const ms = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0) + Math.round(parseFloat(t[3]) * 1000);
  return Number.isFinite(ms) && +d[1] > 1990 ? ms : undefined;
}

/** Offset implied by a camera's local time and its GPS UTC stamp, rounded to 15 min, if plausible. */
export function offsetFromGps(local: string, utc: number): number | undefined {
  const diff = (wallMs(local) - utc) / 60000;
  const r = Math.round(diff / 15) * 15;
  if (Math.abs(diff - r) > 4) return; // a stale GPS fix, not a zone difference
  return r >= -12 * 60 && r <= 14 * 60 ? r : undefined;
}

const FMT = new Map<string, Intl.DateTimeFormat>();

/** UTC offset (minutes) of an IANA zone at a given wall-clock time. Uses the earlier instant in DST overlaps. */
export function zoneOffset(zone: string, local: string): number | undefined {
  try {
    let fmt = FMT.get(zone);
    if (!fmt) { fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }); FMT.set(zone, fmt); }
    const at = (ms: number) => {
      const part = fmt.formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
      const m = /GMT([+-])(\d{1,2}):?(\d{2})?/.exec(part);
      return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] ?? 0)) : 0;
    };
    const wall = wallMs(local);
    // Two passes: guess the instant with the offset at "wall as UTC", then correct.
    // Offsets that are true at the instant they imply; two in a fall-back overlap, none in a spring-forward gap.
    const tries = new Set([at(wall), at(wall - 3 * 3600e3), at(wall + 3 * 3600e3)].flatMap((o) => [o, o - 60, o + 60, o - 30, o + 30, at(wall - o * 60000)]));
    const valid = [...tries].filter((o) => at(wall - o * 60000) === o);
    if (valid.length) return Math.max(...valid); // the larger offset is the earlier instant
    return at(wall - at(wall) * 60000);
  } catch {
    return undefined;
  }
}

const FILENAME_DATES: [RegExp, (m: RegExpExecArray) => { local: string; utc?: boolean }][] = [
  // Pixel: PXL_20240412_152011123 (UTC)
  [/PXL_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/, (m) => ({ local: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`, utc: true })],
  // Android/Samsung: 20240412_152011, IMG_20240412_152011
  [/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})(?:[^\d]|$)/, (m) => ({ local: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` })],
  // Screenshot 2024-04-12 at 15.20.11
  [/(20\d{2})-(\d{2})-(\d{2})[ _]at[ _](\d{1,2})[.:](\d{2})[.:](\d{2})/, (m) => ({ local: `${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}:${m[6]}` })],
  // WhatsApp: IMG-20240412-WA0003 (date only; noon keeps the day stable)
  [/(?:IMG|VID)-(20\d{2})(\d{2})(\d{2})-WA\d+/, (m) => ({ local: `${m[1]}-${m[2]}-${m[3]}T12:00:00` })],
  // 2024-04-12 15.20.11 (Dropbox camera uploads)
  [/(20\d{2})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})/, (m) => ({ local: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` })],
];

export function dateFromName(name: string): { local: string; utc?: boolean } | undefined {
  for (const [re, f] of FILENAME_DATES) {
    const m = re.exec(name);
    if (m) {
      const r = f(m);
      if (exifLocal(r.local.replace('T', ' ').replace(/-/g, ':'))) return r;
    }
  }
}

export type TimeResult = { utc: number; offsetMin?: number; source: TimeSource; floating: boolean };

/**
 * Resolves a photo's instant from what the camera wrote, best source first:
 * OffsetTimeOriginal, then the GPS clock, then the time zone at the GPS position.
 * Without any of those the local time is "floating"; the caller may later borrow a neighbour's offset.
 */
export function resolveTime(meta: RawMeta, name: string, lastModified: number, zoneAt?: (lat: number, lng: number) => string | undefined): TimeResult {
  if (meta.local) {
    const wall = wallMs(meta.local);
    if (meta.offsetMin !== undefined) return { utc: wall - meta.offsetMin * 60000, offsetMin: meta.offsetMin, source: 'exif+offset', floating: false };
    if (meta.gpsUtc !== undefined) {
      const off = offsetFromGps(meta.local, meta.gpsUtc);
      if (off !== undefined) return { utc: wall - off * 60000, offsetMin: off, source: 'exif+gps', floating: false };
    }
    if (meta.lat !== undefined && meta.lng !== undefined && zoneAt) {
      const zone = zoneAt(meta.lat, meta.lng);
      const off = zone ? zoneOffset(zone, meta.local) : undefined;
      if (off !== undefined) return { utc: wall - off * 60000, offsetMin: off, source: 'exif+zone', floating: false };
    }
    return { utc: wall, source: 'exif', floating: true };
  }
  const fromName = dateFromName(name);
  if (fromName) return { utc: wallMs(fromName.local), offsetMin: fromName.utc ? undefined : undefined, source: 'filename', floating: !fromName.utc };
  return { utc: lastModified, source: 'file', floating: false };
}
