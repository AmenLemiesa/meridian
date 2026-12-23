import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { parsePlaces, setPlaces } from '../../src/story/places';
import { buildStory, chapterTitle } from '../../src/story/build';
import type { Photo, RawMeta } from '../../src/model/types';

beforeAll(() => {
  const b = Buffer.from(fs.readFileSync('public/data/places.b64.txt', 'utf8'), 'base64');
  setPlaces(parsePlaces(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
});

let id = 0;
function photo(local: string, offset: number, gps?: [number, number], extra: Partial<RawMeta> = {}, name?: string): Photo {
  const meta: RawMeta = { local, offsetMin: offset, model: 'iPhone 15', ...extra };
  if (gps) { meta.lat = gps[0]; meta.lng = gps[1]; }
  const utc = Date.parse(local + 'Z') - offset * 60000;
  const n = name ?? `IMG_${1000 + id}.HEIC`;
  return { id: id++, file: {} as File, name: n, path: n, size: 1000 + id, kind: 'heic', meta, utc, offsetMin: offset, timeSource: 'exif+offset', confidence: 'unplaced', aspect: 4 / 3 };
}

const SEA: [number, number] = [47.61, -122.33];
const KYO: [number, number] = [35.0116, 135.7681];
const OSA: [number, number] = [34.6937, 135.5023];

function homeDays() {
  const out: Photo[] = [];
  for (let d = 1; d <= 6; d++) out.push(photo(`2024-03-0${d}T18:00:00`, -480, SEA));
  for (const d of ['2024-04-25', '2024-05-02', '2024-05-09']) out.push(photo(`${d}T18:00:00`, -420, SEA));
  return out;
}

describe('story', () => {
  it('finds home, a trip chapter and names it', () => {
    const ps = [...homeDays(), photo('2024-04-10T10:00:00', 540, KYO), photo('2024-04-10T11:00:00', 540, KYO), photo('2024-04-12T15:00:00', 540, OSA), photo('2024-04-12T16:00:00', 540, OSA), photo('2024-04-20T09:00:00', -420, SEA)];
    const s = buildStory(ps, { viewerOffsetMin: -480 });
    expect(s.home).toBeDefined();
    expect(s.chapters.map((c) => c.home)).toEqual([true, false, true]);
    expect(s.chapters[1].title).toBe('Japan');
    expect(s.chapters[0].title).toMatch(/^Seattle, /);
    expect(s.stops.find((x) => x.place?.name === 'Kyoto')).toBeDefined();
    expect(s.stats.countries).toBe(2);
  });
  it('interpolates, snaps and ties to trips', () => {
    const a = photo('2024-04-10T10:00:00', 540, KYO);
    const mid = photo('2024-04-10T10:30:00', 540);
    const b = photo('2024-04-10T11:00:00', 540, [35.02, 135.78]);
    const later = photo('2024-04-10T19:00:00', 540);
    const nextDay = photo('2024-04-11T20:30:00', 540);
    const s = buildStory([...homeDays(), a, mid, b, later, nextDay, photo('2024-04-11T08:00:00', 540, OSA)], { viewerOffsetMin: -480 });
    const P = (p: Photo) => s.photos.find((q) => q.id === p.id)!;
    expect(P(mid).confidence).toBe('interpolated');
    expect(P(later).confidence).toBe('nearby');
    expect(P(nextDay).confidence).toBe('trip');
    expect(P(nextDay).lat).toBeCloseTo(OSA[0], 3);
  });
  it('uses the time zone to keep a photo out of the wrong trip', () => {
    const tokyoNoGps = photo('2024-04-15T12:00:00', 540); // +09:00, 3 days after the last Japan fix
    const ps = [...homeDays(), photo('2024-04-10T10:00:00', 540, KYO), photo('2024-04-12T10:00:00', 540, KYO), tokyoNoGps];
    const s = buildStory(ps, { viewerOffsetMin: -480 });
    const p = s.photos.find((q) => q.id === tokyoNoGps.id)!;
    expect(p.confidence).toBe('trip');
  });
  it('hides duplicates and bursts, keeping the edited copy', () => {
    const orig = photo('2024-04-10T10:00:00', 540, KYO, { uniqueId: 'A' }, 'IMG_2000.HEIC');
    const edit = photo('2024-04-10T10:00:00', 540, KYO, { uniqueId: 'A' }, 'IMG_E2000.HEIC');
    const burst = photo('2024-04-10T10:00:00.400' as string, 540, KYO, {}, 'IMG_2001.HEIC');
    burst.meta.local = '2024-04-10T10:00:00.400';
    burst.utc = Date.parse('2024-04-10T10:00:00.400Z') - 540 * 60000;
    const s = buildStory([orig, edit, burst], { viewerOffsetMin: 540 });
    expect(s.photos.find((p) => p.id === orig.id)!.hidden).toBe('duplicate');
    expect(s.photos.find((p) => p.id === edit.id)!.hidden).toBeUndefined();
    expect(s.photos.find((p) => p.id === burst.id)!.hidden).toBe('burst');
  });
  it('still plays with no GPS at all', () => {
    const s = buildStory([photo('2024-01-01T10:00:00', 0), photo('2024-01-02T10:00:00', 0)]);
    expect(s.stops.length).toBe(1);
    expect(s.stops[0].photos.length).toBe(2);
  });
  it('titles chapters sensibly', () => {
    const p = (name: string, country: string, region?: string) => ({ name, country, region, cc: '', lat: 0, lng: 0, km: 0, label: '' });
    expect(chapterTitle([p('San Francisco', 'United States', 'California'), p('Yosemite', 'United States', 'California')])).toBe('California');
    expect(chapterTitle([p('Reykjavík', 'Iceland'), p('London', 'United Kingdom')])).toBe('Iceland & United Kingdom');
  });
});

describe('story edge cases', () => {
  it('collapses a long burst to one photo', () => {
    const ps = Array.from({ length: 10 }, (_, i) => { const p = photo('2024-04-10T10:00:00', 540, KYO); p.utc += i * 300; return p; });
    const s = buildStory(ps, { viewerOffsetMin: 540 });
    expect(s.photos.filter((p) => !p.hidden).length).toBe(1);
  });
  it('does not call a single trip home', () => {
    const ps = [...Array.from({ length: 6 }, (_, i) => photo(`2024-04-1${i}T10:00:00`, 540, [35.68, 139.76])), ...Array.from({ length: 3 }, (_, i) => photo(`2024-04-1${6 + i}T10:00:00`, 540, KYO))];
    const s = buildStory(ps, { viewerOffsetMin: -480 });
    expect(s.home).toBeUndefined();
    expect(s.chapters.length).toBe(1);
  });
  it('keeps far-off unplaced photos out of other stops', () => {
    const old = photo('2019-01-01T10:00:00', 0); old.meta.local = '2019-01-01T10:00:00';
    const s = buildStory([old, photo('2024-06-01T10:00:00', 120, [48.8584, 2.2945])], { viewerOffsetMin: 0 });
    expect(s.stops.length).toBe(2);
    expect(s.chapters.every((c) => !/1976|days/.test(c.subtitle) || !/19\d\d days/.test(c.subtitle))).toBe(true);
  });
  it('interpolates across the antimeridian', () => {
    const a = photo('2024-04-10T10:00:00', 720, [-16.8, 179.99]);
    const m = photo('2024-04-10T10:30:00', 720);
    const b = photo('2024-04-10T11:00:00', 720, [-16.8, -179.99]);
    const s = buildStory([a, m, b], { viewerOffsetMin: 720 });
    expect(Math.abs(s.photos.find((p) => p.id === m.id)!.lng!)).toBeGreaterThan(179);
  });
});
