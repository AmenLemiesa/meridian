// Dates, numbers and coordinates, shown in the photo's own local time.
const local = (utc: number, off = 0) => new Date(utc + off * 60000);

export function dateLong(utc: number, off?: number) {
  return local(utc, off).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/ (\d)/g, '\u00a0$1');
}
export function dateShort(utc: number, off?: number) {
  return local(utc, off).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export function dateRange(a: number, b: number, off?: number, compact = false) {
  const s = local(a, off), e = local(b, off);
  const same = s.toISOString().slice(0, 10) === e.toISOString().slice(0, 10);
  if (same) return compact ? s.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/ (\d)/g, '\u00a0$1') : dateLong(a, off);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: !compact && sameYear && s.getUTCMonth() === e.getUTCMonth() ? 'long' : 'short', year: 'numeric', timeZone: 'UTC' });
  return fmt.formatRange(s, e).replace(/\s–\s/g, '\u00a0–\u00a0').replace(/ (\d)/g, '\u00a0$1');
}
export function time(utc: number, off?: number) {
  return local(utc, off).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}
export function stamp(utc: number, off?: number) {
  return local(utc, off).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
}
export function utcOffset(off?: number) {
  if (off === undefined) return '';
  const s = off < 0 ? '−' : '+', a = Math.abs(off);
  return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`;
}
export function coords(lat: number, lng: number) {
  const f = (v: number, p: string, n: string) => `${Math.abs(v).toFixed(2)}°\u2009${v >= 0 ? p : n}`;
  return `${f(lat, 'N', 'S')}  ${f(lng, 'E', 'W')}`;
}
export const n = (x: number) => x.toLocaleString();
export function plural(x: number, one: string, many = one + 's') { return `${n(x)} ${x === 1 ? one : many}`; }
export function escape(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
