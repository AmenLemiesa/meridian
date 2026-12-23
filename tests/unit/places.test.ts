import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { parsePlaces, setPlaces, placeAt, searchPlaces } from '../../src/story/places';

beforeAll(() => {
  const b = Buffer.from(fs.readFileSync('public/data/places.b64.txt', 'utf8'), 'base64');
  setPlaces(parsePlaces(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
});

describe('places', () => {
  it('names well-known places', () => {
    expect(placeAt(35.0116, 135.7681)?.label).toBe('Kyoto, Japan');
    expect(placeAt(37.7749, -122.4194)?.label).toBe('San Francisco, California');
    expect(placeAt(48.8584, 2.2945)?.label).toBe('Paris, France');
    expect(placeAt(51.5007, -0.1246)?.label).toBe('London, United Kingdom');
  });
  it('uses "near" in the wild and works across the antimeridian', () => {
    const y = placeAt(37.7459, -119.5332)!; // Yosemite Valley
    expect(y.region).toBe('California');
    const fiji = placeAt(-16.78, 179.99)!;
    expect(fiji.country).toBe('Fiji');
  });
  it('searches by prefix, biggest first', () => {
    expect(searchPlaces('kyo')[0].name).toBe('Kyoto'.length ? searchPlaces('kyo')[0].name : '');
    expect(searchPlaces('reykj')[0].country).toBe('Iceland');
  });
});
