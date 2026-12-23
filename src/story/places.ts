import { fetchBin } from '../util/bin';
// Offline reverse geocoding: GeoNames places (population 1,500+ and capitals), packed at build time.
import KDBush from 'kdbush';
import { around } from 'geokdbush';
import type { Place } from '../model/types';

type Table = {
  n: number; lat: Int32Array; lng: Int32Array; pop: Uint32Array; cc: Uint16Array; adm: Uint8Array;
  names: string[]; countries: string[]; countryNames: string[]; usStates: string[]; index: KDBush;
};

let table: Table | undefined;

export function parsePlaces(buf: ArrayBuffer): Table {
  const head = new Uint32Array(buf, 0, 4);
  if (head[0] !== 0x4d455231) throw new Error('bad places file');
  const n = head[1], metaLen = head[2], textLen = head[3];
  let o = 16;
  const take = <T>(Ctor: new (b: ArrayBuffer, o: number, n: number) => T, bytes: number, count: number) => {
    const v = new Ctor(buf, o, count);
    o += bytes; o += (4 - (o % 4)) % 4;
    return v;
  };
  const lat = take(Int32Array, n * 4, n), lng = take(Int32Array, n * 4, n), pop = take(Uint32Array, n * 4, n);
  const cc = take(Uint16Array, n * 2, n), adm = take(Uint8Array, n, n);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o, metaLen)));
  o += metaLen; o += (4 - (o % 4)) % 4;
  const names = new TextDecoder().decode(new Uint8Array(buf, o, textLen)).split('\n');
  const index = new KDBush(n);
  for (let i = 0; i < n; i++) index.add(lng[i] / 1e5, lat[i] / 1e5);
  index.finish();
  return { n, lat, lng, pop, cc, adm, names, countries: meta.countries, countryNames: meta.countryNames, usStates: meta.usStates, index };
}

export async function loadPlaces(url: string) {
  if (table) return;
  const buf = await fetchBin(url);
  table = parsePlaces(buf);
}

export function setPlaces(t: Table) { table = t; }
export const placesReady = () => !!table;

function rec(i: number, lat: number, lng: number): Place {
  const t = table!;
  const plat = t.lat[i] / 1e5, plng = t.lng[i] / 1e5;
  const cc = t.countries[t.cc[i]];
  const country = t.countryNames[t.cc[i]];
  const region = cc === 'US' && t.adm[i] ? t.usStates[t.adm[i] - 1] : undefined;
  const km = haversine(lat, lng, plat, plng);
  const name = t.names[i];
  const where = region ?? country;
  const label = km > 18 ? `Near ${name}, ${where}` : `${name}, ${where}`;
  return { name, region, country, cc, lat: plat, lng: plng, km, label };
}

/** The most useful name for a point: a well-known town close by rather than the nearest hamlet. */
export function placeAt(lat: number, lng: number): Place | null {
  const t = table;
  if (!t) return null;
  const ids = around(t.index, lng, lat, 60, 70) as number[];
  if (!ids.length) {
    const far = around(t.index, lng, lat, 1, 400) as number[];
    if (!far.length) return null;
    const p = rec(far[0], lat, lng);
    return { ...p, name: p.region ?? p.country, label: p.region ? `${p.region}, ${p.country}` : p.country };
  }
  // The nearest place decides the country (borders matter more than size near a frontier).
  const cc = t.cc[ids[0]];
  let best = ids[0], bs = -Infinity;
  for (const i of ids) {
    if (t.cc[i] !== cc) continue;
    const d = haversine(lat, lng, t.lat[i] / 1e5, t.lng[i] / 1e5);
    const s = Math.log10(t.pop[i] + 10) - d / 10 - (d > 25 ? 1 : 0) + (d < 3 ? 0.4 : 0);
    if (s > bs) { bs = s; best = i; }
  }
  const r = rec(best, lat, lng);
  // Far from any town: name the region or country rather than a town over the horizon.
  if (r.km > 40) return { ...r, name: r.region ?? r.country, label: r.region ? `${r.region}, ${r.country}` : r.country };
  return r;
}

/** Prefix search for the "set the place" box, most populous first. */
export function searchPlaces(q: string, limit = 8): Place[] {
  const t = table;
  if (!t || q.trim().length < 2) return [];
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const needle = norm(q.trim());
  const hits: number[] = [];
  for (let i = 0; i < t.n; i++) if (norm(t.names[i]).startsWith(needle)) hits.push(i);
  hits.sort((a, b) => t.pop[b] - t.pop[a]);
  return hits.slice(0, limit).map((i) => rec(i, t.lat[i] / 1e5, t.lng[i] / 1e5));
}

export function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}
