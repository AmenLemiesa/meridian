// Turns a pile of photos into a story: resolves times, estimates missing places, groups stops and chapters.
import type { Photo, Stop, Chapter, Story, Moment, Place } from '../model/types';
import { haversine as km, placeAt } from './places';
import { wallMs } from '../ingest/time';
import { slerp, toVec, toLatLng } from '../globe/geo';

const H = 3600e3;
const DAY = 24 * H;

export type BuildOptions = { showScreenshots?: boolean; homeHint?: { lat: number; lng: number }; viewerOffsetMin?: number };

/** Number in an iPhone-style name (IMG_1234 → 1234), used as a weak tie-breaker. */
export function seqNumber(name: string) {
  const m = /(?:IMG|DSC|DSCF|DSCN|P|_MG|IMG_E)_?(\d{3,6})/i.exec(name);
  return m ? +m[1] : undefined;
}

/** Fills offsets for photos whose clock gave no zone, from the nearest photo that had one. */
export function borrowOffsets(photos: Photo[], viewerOffsetMin: number) {
  const known = photos.filter((p) => p.offsetMin !== undefined && p.timeSource !== 'file');
  const byWall = (p: Photo) => (p.meta.local ? wallMs(p.meta.local) : p.utc + (p.offsetMin ?? 0) * 60000);
  const counts = new Map<number, number>();
  for (const p of known) counts.set(p.offsetMin!, (counts.get(p.offsetMin!) ?? 0) + 1);
  const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? viewerOffsetMin;
  const sorted = known.map((p) => ({ w: byWall(p), o: p.offsetMin! })).sort((a, b) => a.w - b.w);
  for (const p of photos) {
    if (p.offsetMin !== undefined || !p.meta.local) continue;
    const w = wallMs(p.meta.local);
    let best: { w: number; o: number } | undefined, bd = Infinity;
    // binary search for the neighbour
    let lo = 0, hi = sorted.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (sorted[mid].w < w) lo = mid + 1; else hi = mid - 1; }
    for (const c of [sorted[lo - 1], sorted[lo]]) if (c && Math.abs(c.w - w) < bd) { bd = Math.abs(c.w - w); best = c; }
    const off = best && bd < 3 * DAY ? best.o : common;
    p.offsetMin = off;
    p.utc = w - off * 60000;
    p.timeSource = best && bd < 3 * DAY ? 'exif+neighbour' : 'exif';
  }
}

/** Hides exact duplicates (same moment, same camera), quick bursts and, unless asked, screenshots. */
export function curate(photos: Photo[], opts: BuildOptions) {
  const seen = new Map<string, Photo>();
  for (const p of photos) {
    if (!p.meta.local) continue;
    const key = `${p.meta.local}|${p.meta.model ?? ''}|${p.meta.uniqueId ?? ''}`;
    const prev = seen.get(key);
    if (!prev) { seen.set(key, p); continue; }
    // Keep the edited copy (IMG_E…), otherwise the larger file.
    const pe = /IMG_E\d/i.test(p.name), qe = /IMG_E\d/i.test(prev.name);
    const copy = (x: Photo) => /copy|\(\d+\)/i.test(x.name);
    const keepNew = pe !== qe ? pe : p.size !== prev.size ? p.size > prev.size : copy(p) !== copy(prev) ? copy(prev) : p.path < prev.path;
    if (keepNew) { prev.hidden = 'duplicate'; seen.set(key, p); } else p.hidden = 'duplicate';
  }
  const ordered = photos.filter((p) => !p.hidden).sort((a, b) => a.utc - b.utc);
  let kept = ordered[0];
  for (let i = 1; i < ordered.length; i++) {
    const b = ordered[i];
    // Compare with the previous photo shot (kept or not), so a long burst collapses to its first frame.
    const prev = ordered[i - 1];
    if (b.utc - prev.utc < 1500 && (kept.meta.model ?? '') === (b.meta.model ?? '') && kept.kind === b.kind && b.meta.local && b.utc - kept.utc < 20000) b.hidden = 'burst';
    else kept = b;
  }
  if (!opts.showScreenshots) for (const p of photos) if (!p.hidden && p.meta.isScreenshot) p.hidden = 'screenshot';
}

/**
 * Home is where photos keep coming back to: the area (about 25 km) with the most distinct days,
 * spread over weeks and with time away in between. A folder from one trip has no home.
 */
export function findHome(photos: Photo[], hint?: { lat: number; lng: number }) {
  if (hint) return hint;
  type Cell = { i: number; j: number; days: Set<string>; first: number; last: number; lat: number; lng: number; n: number };
  const cells = new Map<string, Cell>();
  let first = Infinity, last = -Infinity;
  const tagged = photos.filter((p) => p.confidence === 'exact' && p.lat !== undefined);
  for (const p of tagged) {
    const i = Math.round(p.lat! / 0.25), j = Math.round(p.lng! / 0.25);
    const key = `${i}:${j}`;
    const c = cells.get(key) ?? { i, j, days: new Set(), first: Infinity, last: -Infinity, lat: 0, lng: 0, n: 0 };
    c.days.add(new Date(p.utc + (p.offsetMin ?? 0) * 60000).toISOString().slice(0, 10));
    c.first = Math.min(c.first, p.utc); c.last = Math.max(c.last, p.utc);
    c.lat += p.lat!; c.lng += p.lng!; c.n++;
    cells.set(key, c);
    first = Math.min(first, p.utc); last = Math.max(last, p.utc);
  }
  // Score each cell together with its neighbours, so a home on a cell edge is not split in two.
  let best: { days: Set<string>; first: number; last: number; lat: number; lng: number; n: number } | undefined;
  for (const c of cells.values()) {
    const agg = { days: new Set<string>(), first: Infinity, last: -Infinity, lat: 0, lng: 0, n: 0 };
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const o = cells.get(`${c.i + di}:${c.j + dj}`);
      if (!o) continue;
      for (const d of o.days) agg.days.add(d);
      agg.first = Math.min(agg.first, o.first); agg.last = Math.max(agg.last, o.last);
      agg.lat += o.lat; agg.lng += o.lng; agg.n += o.n;
    }
    if (!best || agg.days.size > best.days.size) best = agg;
  }
  if (!best || best.days.size < 3) return undefined;
  const span = (best.last - best.first) / DAY, total = (last - first) / DAY;
  const away = tagged.some((p) => p.utc > best!.first && p.utc < best!.last && km(p.lat!, p.lng!, best!.lat / best!.n, best!.lng / best!.n) > 100);
  if (span < 14 || span < total * 0.35 || !away && total < 60) return undefined;
  return { lat: best.lat / best.n, lng: best.lng / best.n };
}

/** Estimates places for photos without usable GPS. Photos must be sorted by time. */
export function inferPlaces(ps: Photo[], home?: { lat: number; lng: number }) {
  const tagged = ps.map((p, i) => (p.confidence === 'exact' ? i : -1)).filter((i) => i >= 0);
  if (!tagged.length) {
    if (home) for (const p of ps) if (p.confidence !== 'exact') { p.lat = home.lat; p.lng = home.lng; p.confidence = 'trip'; }
    return;
  }
  // Trips: runs of tagged photos more than 100 km from home, broken by 48 h without photos.
  type Trip = { start: number; end: number; idx: number[]; offsets: Set<number> };
  const trips: Trip[] = [];
  for (const i of tagged) {
    const p = ps[i];
    const away = !home || km(p.lat!, p.lng!, home.lat, home.lng) > 100;
    if (!away) continue;
    const t = trips[trips.length - 1];
    if (t && p.utc - t.end < 2 * DAY) { t.end = p.utc; t.idx.push(i); if (p.offsetMin !== undefined) t.offsets.add(p.offsetMin); }
    else trips.push({ start: p.utc, end: p.utc, idx: [i], offsets: new Set(p.offsetMin !== undefined ? [p.offsetMin] : []) });
  }
  let k = 0;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    if (p.confidence === 'exact') continue;
    while (k < tagged.length && tagged[k] < i) k++;
    const a = k > 0 ? ps[tagged[k - 1]] : undefined;
    const b = k < tagged.length ? ps[tagged[k]] : undefined;
    const da = a ? p.utc - a.utc : Infinity, db = b ? b.utc - p.utc : Infinity;
    const sameZone = (q?: Photo) => !q || p.offsetMin === undefined || q.offsetMin === undefined || p.timeSource === 'exif' || q.offsetMin === p.offsetMin;
    // 1) Between two nearby fixes taken close together: walk the line between them.
    if (a && b && da < 2 * H && db < 2 * H && km(a.lat!, a.lng!, b.lat!, b.lng!) < 50) {
      const t = da / (da + db || 1);
      const ll = toLatLng(slerp(toVec(a.lat!, a.lng!), toVec(b.lat!, b.lng!), t));
      p.lat = ll.lat;
      p.lng = ll.lng;
      p.confidence = 'interpolated';
      continue;
    }
    // 2) One fix within 12 h in the same zone: take it (file numbering breaks ties).
    const cands = [a && da < 12 * H && sameZone(a) ? { q: a, d: da } : undefined, b && db < 12 * H && sameZone(b) ? { q: b, d: db } : undefined].filter(Boolean) as { q: Photo; d: number }[];
    if (cands.length) {
      let pick = cands.sort((x, y) => x.d - y.d)[0].q;
      if (cands.length === 2) {
        const n = seqNumber(p.name), na = seqNumber(cands[0].q.name), nb = seqNumber(cands[1].q.name);
        if (n !== undefined && na !== undefined && nb !== undefined && Math.abs(na - nb) > 0) pick = Math.abs(n - na) <= Math.abs(n - nb) ? cands[0].q : cands[1].q;
      }
      p.lat = pick.lat; p.lng = pick.lng; p.confidence = 'nearby';
      continue;
    }
    // 3) Inside (or a day either side of) a trip whose time zone matches: the trip stop nearest in time.
    const trip = trips.find((t) => p.utc >= t.start - DAY && p.utc <= t.end + DAY && (p.offsetMin === undefined || p.timeSource === 'exif' || !t.offsets.size || t.offsets.has(p.offsetMin)));
    if (trip) {
      let best = trip.idx[0];
      for (const j of trip.idx) if (Math.abs(ps[j].utc - p.utc) < Math.abs(ps[best].utc - p.utc)) best = j;
      p.lat = ps[best].lat; p.lng = ps[best].lng; p.confidence = 'trip';
      continue;
    }
    // 4) Otherwise at home, if we know it and the zone agrees.
    if (home) {
      p.lat = home.lat; p.lng = home.lng; p.confidence = 'trip';
      continue;
    }
    // 5) Nearest fix in time within a week, else leave it unplaced.
    const near = da < db ? a : b;
    if (near && Math.min(da, db) < 7 * DAY) { p.lat = near.lat; p.lng = near.lng; p.confidence = 'trip'; }
    else p.confidence = 'unplaced';
  }
}

const centroid = (ps: Photo[]) => {
  // Mean on the sphere, so stops near the antimeridian stay put.
  let x = 0, y = 0, z = 0;
  for (const p of ps) {
    const la = (p.lat! * Math.PI) / 180, lo = (p.lng! * Math.PI) / 180;
    x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
  }
  return { lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lng: (Math.atan2(y, x) * 180) / Math.PI };
};

export function buildStory(all: Photo[], opts: BuildOptions = {}): Story {
  const viewer = opts.viewerOffsetMin ?? -new Date().getTimezoneOffset();
  const images = all.filter((p) => p.kind !== 'video' && p.kind !== 'other');
  borrowOffsets(images, viewer);
  for (const p of images) {
    const ok = p.meta.lat !== undefined && (p.meta.gpsError === undefined || p.meta.gpsError < 1000);
    p.lat = ok ? p.meta.lat : undefined; p.lng = ok ? p.meta.lng : undefined;
    p.confidence = ok ? 'exact' : 'unplaced';
  }
  curate(images, opts);
  const ps = images.filter((p) => !p.hidden).sort((a, b) => a.utc - b.utc || a.name.localeCompare(b.name));
  const homeLL = findHome(ps, opts.homeHint);
  inferPlaces(ps, homeLL);

  // Stops: consecutive photos within 25 km of the stop's first photos; a new stop after 3 days away.
  const stops: Stop[] = [];
  let cur: Photo[] = [];
  const unplaced: Photo[] = [];
  const flush = () => {
    if (!cur.length) return;
    const c = centroid(cur);
    stops.push({
      id: stops.length, lat: c.lat, lng: c.lng, place: null, photos: cur.map((p) => p.id), moments: [],
      start: cur[0].utc, end: cur[cur.length - 1].utc, offsetMin: cur[Math.floor(cur.length / 2)].offsetMin,
      inferred: cur.every((p) => p.confidence !== 'exact'), chapter: 0, home: false,
    });
    cur = [];
  };
  let anchor: { lat: number; lng: number } | undefined;
  for (const p of ps) {
    if (p.confidence === 'unplaced') { unplaced.push(p); continue; }
    const last = cur[cur.length - 1];
    if (!cur.length) { cur.push(p); anchor = { lat: p.lat!, lng: p.lng! }; continue; }
    const far = km(anchor!.lat, anchor!.lng, p.lat!, p.lng!) > 25;
    const later = p.utc - last.utc > 21 * DAY;
    if (far || later) { flush(); anchor = { lat: p.lat!, lng: p.lng! }; }
    cur.push(p);
    if (cur.length <= 5) anchor = centroid(cur);
  }
  flush();

  // A lone photo on the road between two stops folds into its neighbour when they are close.
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (s.photos.length > 1 || stops.length < 3) continue;
    const prev = stops[i - 1], next = stops[i + 1];
    const near = [prev, next].filter((o) => o && km(o.lat, o.lng, s.lat, s.lng) < 80 && Math.min(Math.abs(o.end - s.start), Math.abs(o.start - s.end)) < 6 * H)
      .sort((x, y) => km(x!.lat, x!.lng, s.lat, s.lng) - km(y!.lat, y!.lng, s.lat, s.lng))[0];
    if (near) {
      near.photos.push(...s.photos);
      near.start = Math.min(near.start, s.start); near.end = Math.max(near.end, s.end);
      stops.splice(i, 1); i--;
    }
  }
  const byId = new Map(all.map((p) => [p.id, p]));
  // Merge consecutive stops that ended up at the same place (e.g. after a fold).
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (km(a.lat, a.lng, b.lat, b.lng) < 25 && b.start - a.end < 21 * DAY) {
      a.photos.push(...b.photos); a.end = Math.max(a.end, b.end); a.inferred = a.inferred && b.inferred;
      stops.splice(i, 1); i--;
    }
  }
  // Unplaced photos join the stop nearest in time when it is within a few days (their place stays unknown);
  // otherwise they get a stop of their own, in time order, at the place of the stop before.
  const loose: Photo[] = [];
  for (const p of unplaced) {
    if (!stops.length) { loose.push(p); continue; }
    let best = stops[0], bd = Infinity;
    for (const s of stops) { const d = p.utc < s.start ? s.start - p.utc : p.utc > s.end ? p.utc - s.end : 0; if (d < bd) { bd = d; best = s; } }
    if (bd < 3 * DAY) best.photos.push(p.id); else loose.push(p);
  }
  for (const p of loose) {
    const last = stops.filter((s) => s.start <= p.utc).pop() ?? stops[0];
    const s: Stop = { id: 0, lat: last?.lat ?? 20, lng: last?.lng ?? 0, place: null, photos: [p.id], moments: [], start: p.utc, end: p.utc, offsetMin: p.offsetMin, inferred: true, chapter: 0, home: false };
    (s as Stop & { unknown?: boolean }).unknown = true;
    const k = stops.findIndex((x) => x.start > p.utc);
    const prev = stops[k < 0 ? stops.length - 1 : k - 1];
    if (prev && (prev as Stop & { unknown?: boolean }).unknown && p.utc - prev.end < 3 * DAY) prev.photos.push(p.id), prev.end = p.utc;
    else if (k < 0) stops.push(s); else stops.splice(k, 0, s);
  }
  stops.forEach((s, i) => {
    s.id = i;
    s.photos.sort((x, y) => byId.get(x)!.utc - byId.get(y)!.utc);
    const placed = s.photos.map((id) => byId.get(id)!).filter((p) => p.confidence !== 'unplaced');
    const timed = placed.length ? placed : s.photos.map((id) => byId.get(id)!);
    if (placed.length) { const c = centroid(placed); s.lat = c.lat; s.lng = c.lng; }
    s.start = Math.min(...timed.map((p) => p.utc)); s.end = Math.max(...timed.map((p) => p.utc));
    s.place = placed.length ? placeAt(s.lat, s.lng) : null;
    s.inferred = placed.every((p) => p.confidence !== 'exact');
    s.home = !!homeLL && km(s.lat, s.lng, homeLL.lat, homeLL.lng) < 100;
    s.moments = moments(s.photos.map((id) => byId.get(id)!));
  });

  // If there are no places at all, one stop holds everything so the story still plays.
  if (!stops.length && ps.length) {
    stops.push({ id: 0, lat: 20, lng: 0, place: null, photos: ps.map((p) => p.id), moments: moments(ps), start: ps[0].utc, end: ps[ps.length - 1].utc, inferred: true, chapter: 0, home: false });
  }

  const homePlace = homeLL ? placeAt(homeLL.lat, homeLL.lng) : null;
  const chapters = makeChapters(stops, !!homeLL, homePlace?.name);
  const countries = new Set(stops.filter((s) => s.place).map((s) => s.place!.cc));
  let dist = 0;
  for (let i = 1; i < stops.length; i++) dist += km(stops[i - 1].lat, stops[i - 1].lng, stops[i].lat, stops[i].lng);
  const days = ps.length ? new Set(ps.map((p) => new Date(p.utc + (p.offsetMin ?? 0) * 60000).toISOString().slice(0, 10))).size : 0;
  return {
    photos: all,
    stops,
    chapters,
    home: homeLL ? { ...homeLL, place: placeAt(homeLL.lat, homeLL.lng) } : undefined,
    stats: {
      photos: images.length, shown: ps.length, places: new Set(stops.filter((s) => s.place).map((s) => s.place!.label)).size, countries: countries.size, km: Math.round(dist), days,
      hidden: images.length - ps.length, unplaced: ps.filter((p) => p.confidence === 'unplaced').length,
      noGps: ps.filter((p) => p.confidence !== 'exact').length, videos: all.filter((p) => p.kind === 'video').length, unreadable: 0,
    },
  };
}

function moments(ps: Photo[]): Moment[] {
  const out: Moment[] = [];
  let last: Photo | undefined;
  for (const p of ps) {
    const m = out[out.length - 1];
    const split = !m || !last || p.utc - last.utc > 45 * 60e3 || (p.lat !== undefined && last.lat !== undefined && km(p.lat, p.lng!, last.lat, last.lng!) > 1.5);
    if (split) out.push({ photos: [p.id], start: p.utc, end: p.utc });
    else { m.photos.push(p.id); m.end = p.utc; }
    last = p;
  }
  return out;
}

function makeChapters(stops: Stop[], haveHome: boolean, homeName?: string): Chapter[] {
  const chapters: Chapter[] = [];
  for (const s of stops) {
    const c = chapters[chapters.length - 1];
    const prev = c && stops[c.stops[c.stops.length - 1]];
    const breakHere = !c || (haveHome ? c.home !== s.home || (s.start - prev!.end > 4 * DAY && !s.home) : s.start - prev!.end > 3 * DAY);
    if (breakHere) chapters.push({ id: chapters.length, title: '', subtitle: '', stops: [s.id], start: s.start, end: s.end, home: s.home });
    else { c.stops.push(s.id); c.end = s.end; }
  }
  for (const c of chapters) {
    const places = c.stops.map((i) => stops[i].place).filter(Boolean) as Place[];
    for (const i of c.stops) stops[i].chapter = c.id;
    c.title = c.home ? homeTitle(places, c.start, c.end, stops[c.stops[0]], homeName) : chapterTitle(places);
    c.subtitle = span(c.start, c.end, stops[c.stops[0]].offsetMin);
  }
  return chapters;
}

const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
function homeTitle(places: Place[], start: number, end: number, s: Stop, homeName?: string): string {
  const counts = new Map<string, number>();
  for (const p of places) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  const name = homeName ?? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Home';
  const mid = new Date((start + end) / 2 + (s.offsetMin ?? 0) * 60000);
  let m = mid.getUTCMonth();
  if (s.lat < 0) m = (m + 6) % 12;
  return (end - start) / DAY > 100 ? `${name}, at home` : `${name}, ${SEASONS[m]}`;
}

export function chapterTitle(places: Place[]): string {
  if (!places.length) return 'Somewhere new';
  const countries = [...new Set(places.map((p) => p.country))];
  if (countries.length === 1) {
    const regions = [...new Set(places.map((p) => p.region).filter(Boolean))];
    if (regions.length === 1) return regions[0]!;
    if (countries[0] === 'United States' && regions.length > 1) return regions.length === 2 ? `${regions[0]} & ${regions[1]}` : 'United States';
    const cities = [...new Set(places.map((p) => p.name))];
    if (cities.length === 1) return cities[0];
    return countries[0];
  }
  if (countries.length === 2) return `${countries[0]} & ${countries[1]}`;
  return `${countries[0]} to ${countries[countries.length - 1]}`;
}

export function span(start: number, end: number, offsetMin = 0) {
  const s = new Date(start + offsetMin * 60000), e = new Date(end + offsetMin * 60000);
  const days = Math.round((Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()) - Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate())) / DAY) + 1;
  const month = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const when = month(s) === month(e) ? month(s) : `${s.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC', ...(sameYear ? {} : { year: 'numeric' }) })} – ${e.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
  return days > 1 ? `${when} · ${days} days` : when;
}
