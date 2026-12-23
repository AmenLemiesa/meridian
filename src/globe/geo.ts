// Small spherical helpers shared by the globe and the story model.
export const DEG = Math.PI / 180;
export const EARTH_KM = 6371;

export type LatLng = { lat: number; lng: number };
export type Vec3 = [number, number, number];

/** Unit vector for a lat/lng, matching three.js SphereGeometry's equirectangular UVs. */
export function toVec(lat: number, lng: number): Vec3 {
  const p = lat * DEG, l = lng * DEG;
  return [Math.cos(p) * Math.cos(l), Math.sin(p), -Math.cos(p) * Math.sin(l)];
}

export function toLatLng(v: Vec3): LatLng {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return { lat: Math.asin(Math.max(-1, Math.min(1, v[1] / n))) / DEG, lng: Math.atan2(-v[2], v[0]) / DEG };
}

/** Great-circle angle between two points, radians. */
export function angle(a: LatLng, b: LatLng): number {
  const p1 = a.lat * DEG, p2 = b.lat * DEG, dl = (b.lng - a.lng) * DEG;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const km = (a: LatLng, b: LatLng) => angle(a, b) * EARTH_KM;

/** Spherical interpolation between unit vectors; handles nearly identical and antipodal inputs. */
export function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  d = Math.max(-1, Math.min(1, d));
  const w = Math.acos(d);
  if (w < 1e-6) return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  if (Math.PI - w < 1e-4) {
    // Antipodes: go via a point a quarter turn away (over the pole axis when possible).
    const mid = perpendicular(a);
    return t < 0.5 ? slerp(a, mid, t * 2) : slerp(mid, b, t * 2 - 1);
  }
  const s = Math.sin(w), k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
  return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
}

function perpendicular(a: Vec3): Vec3 {
  const ref: Vec3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const c: Vec3 = [a[1] * ref[2] - a[2] * ref[1], a[2] * ref[0] - a[0] * ref[2], a[0] * ref[1] - a[1] * ref[0]];
  const n = Math.hypot(...c);
  const p: Vec3 = [c[0] / n, c[1] / n, c[2] / n];
  // Rotate so the path tends to go "up" over the visible side.
  return [p[1] * a[2] - p[2] * a[1], p[2] * a[0] - p[0] * a[2], p[0] * a[1] - p[1] * a[0]];
}

/** Points along the great circle from a to b. */
export function greatCircle(a: LatLng, b: LatLng, n: number): Vec3[] {
  const va = toVec(a.lat, a.lng), vb = toVec(b.lat, b.lng);
  return Array.from({ length: n + 1 }, (_, i) => slerp(va, vb, i / n));
}

export function wrapLng(l: number) {
  return ((((l + 180) % 360) + 360) % 360) - 180;
}
