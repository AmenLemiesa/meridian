import { DEG, wrapLng, type LatLng } from './geo';

/** The point on Earth where the sun is overhead at a given instant (NOAA low-precision formulas, ~0.1 deg). */
export function subsolarPoint(date: Date | number): LatLng {
  const t = typeof date === 'number' ? date : date.getTime();
  const n = t / 86400000 - 10957.5; // days since J2000.0 (2000-01-01 12:00 UTC)
  const L = 280.46 + 0.9856474 * n;
  const g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 4e-7 * n) * DEG;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / DEG;
  const gmst = 280.46061837 + 360.98564736629 * n;
  return { lat: decl / DEG, lng: wrapLng(ra - gmst) };
}
