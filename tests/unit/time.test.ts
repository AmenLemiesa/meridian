import { describe, it, expect } from 'vitest';
import { exifLocal, parseOffset, gpsUtc, offsetFromGps, zoneOffset, dateFromName, resolveTime } from '../../src/ingest/time';

describe('time', () => {
  it('parses camera dates and rejects reset clocks', () => {
    expect(exifLocal('2024:04:12 15:20:11', '348')).toBe('2024-04-12T15:20:11.348');
    expect(exifLocal('0000:00:00 00:00:00')).toBeUndefined();
    expect(exifLocal('2000:01:01 00:00:00')).toBeUndefined();
    expect(exifLocal('1970:01:01 00:00:00')).toBeUndefined();
  });
  it('parses offsets', () => {
    expect(parseOffset('+09:00')).toBe(540);
    expect(parseOffset('-05:30')).toBe(-330);
    expect(parseOffset('+05:45')).toBe(345);
    expect(parseOffset('+15:00')).toBeUndefined();
  });
  it('derives the offset from the GPS clock', () => {
    const utc = gpsUtc('2019:03:21', '16:04:21.01')!;
    expect(offsetFromGps('2019-03-21T11:04:22', utc)).toBe(-300);
    // A stale GPS fix 40 minutes old is not a zone
    expect(offsetFromGps('2019-03-21T11:44:22', utc)).toBeUndefined();
  });
  it('finds zone offsets including DST and odd zones', () => {
    expect(zoneOffset('America/New_York', '2024-07-01T12:00:00')).toBe(-240);
    expect(zoneOffset('America/New_York', '2024-01-01T12:00:00')).toBe(-300);
    expect(zoneOffset('Asia/Kathmandu', '2024-01-01T12:00:00')).toBe(345);
    expect(zoneOffset('Australia/Adelaide', '2024-01-01T12:00:00')).toBe(630);
    expect(zoneOffset('Pacific/Apia', '2024-01-01T12:00:00')).toBe(780);
    // Spring-forward gap (02:30 doesn't exist) and fall-back overlap (01:30 happens twice)
    expect([-300, -240]).toContain(zoneOffset('America/New_York', '2024-03-10T02:30:00'));
    expect(zoneOffset('America/New_York', '2024-11-03T01:30:00')).toBe(-240);
  });
  it('reads dates from file names', () => {
    expect(dateFromName('PXL_20240412_152011123.jpg')).toEqual({ local: '2024-04-12T15:20:11', utc: true });
    expect(dateFromName('IMG-20240412-WA0003.jpg')?.local).toBe('2024-04-12T12:00:00');
    expect(dateFromName('Screenshot 2024-04-12 at 3.20.11 PM.png')?.local).toBe('2024-04-12T03:20:11');
    expect(dateFromName('IMG_1234.HEIC')).toBeUndefined();
  });
  it('prefers offset over GPS over zone', () => {
    const r = resolveTime({ local: '2024-04-12T15:00:00', offsetMin: 540 }, 'x.jpg', 0);
    expect(r.utc).toBe(Date.parse('2024-04-12T06:00:00Z'));
    const z = resolveTime({ local: '2024-04-12T15:00:00', lat: 35, lng: 135 }, 'x.jpg', 0, () => 'Asia/Tokyo');
    expect(z.source).toBe('exif+zone');
    expect(z.offsetMin).toBe(540);
    const f = resolveTime({ local: '2024-04-12T15:00:00' }, 'x.jpg', 0);
    expect(f.floating).toBe(true);
  });
});

describe('time edge cases', () => {
  it('handles leap seconds, impossible dates and southern DST overlaps', () => {
    expect(exifLocal('2016:12:31 23:59:60')).toBe('2016-12-31T23:59:59');
    expect(exifLocal('2024:02:30 10:00:00')).toBeUndefined();
    expect(zoneOffset('Australia/Sydney', '2024-04-07T02:30:00')).toBe(660);
    expect(zoneOffset('Europe/London', '2024-10-27T01:30:00')).toBe(60);
  });
});
