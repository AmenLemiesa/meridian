// van Wijk & Nuij "smooth and efficient zooming and panning" on a sphere: the camera rises
// while it travels so long flights feel like one continuous move, then settles in.
import { angle, toVec, slerp, toLatLng, type LatLng } from './geo';

export type View = { lat: number; lng: number; dist: number; tilt: number };

export type FlightPlan = {
  duration: number; // ms
  at(t: number): View; // t in [0,1], already eased
};

const RHO = 1.42;
const MAX_DIST = 2.8; // camera distance from target in Earth radii

export function planFlight(from: View, to: View, opts: { fov: number; speed?: number; maxMs?: number; minMs?: number } ): FlightPlan {
  const tanH = Math.tan((opts.fov * Math.PI) / 360);
  const d = angle(from, to); // radians on the unit sphere = arc length in Earth radii
  const w0 = 2 * from.dist * tanH, w1 = 2 * to.dist * tanH;
  const rho2 = RHO * RHO;
  let S: number, u: (s: number) => number, w: (s: number) => number;
  if (d < 1e-6) {
    const k = w1 < w0 ? -1 : 1;
    S = Math.abs(Math.log(w1 / w0)) / RHO;
    u = () => 0;
    w = (s) => w0 * Math.exp(k * RHO * s);
  } else {
    const b = (i: 0 | 1) => {
      const wi = i ? w1 : w0;
      return (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho2 * rho2 * d * d) / (2 * wi * rho2 * d);
    };
    const r = (i: 0 | 1) => Math.log(Math.sqrt(b(i) * b(i) + 1) - b(i));
    const r0 = r(0), r1 = r(1);
    S = (r1 - r0) / RHO;
    if (!Number.isFinite(S)) S = Math.abs(Math.log(w1 / w0)) / RHO;
    u = (s) => (w0 / rho2) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0));
    w = (s) => (w0 * Math.cosh(r0)) / Math.cosh(RHO * s + r0);
  }
  const va = toVec(from.lat, from.lng), vb = toVec(to.lat, to.lng);
  const minMs = opts.minMs ?? 900, maxMs = opts.maxMs ?? 4500;
  const duration = Math.max(minMs, Math.min(maxMs, (S * 1000) / (opts.speed ?? 1.2) * 0.9 + 350));
  return {
    duration,
    at(t) {
      const s = t * S;
      const along = d < 1e-6 ? 0 : Math.max(0, Math.min(1, u(s) / d));
      const ll = d < 1e-6 ? { lat: to.lat, lng: to.lng } : toLatLng(slerp(va, vb, along));
      let dist = w(s) / (2 * tanH);
      if (!Number.isFinite(dist)) dist = from.dist + (to.dist - from.dist) * t;
      // Pin the ends exactly and keep the arc inside the cap.
      if (t >= 1) dist = to.dist;
      dist = Math.min(Math.max(MAX_DIST, from.dist, to.dist), Math.max(Math.min(from.dist, to.dist) * 0.98, dist));
      if (t <= 0) return { ...from };
      if (t >= 1) return { ...to };
      const tilt = from.tilt + (to.tilt - from.tilt) * smooth(t);
      return { lat: ll.lat, lng: ll.lng, dist, tilt };
    },
  };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Gentle ease for the flight parameter itself: slow start, long settle. */
export function flightEase(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function lerpLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  return toLatLng(slerp(toVec(a.lat, a.lng), toVec(b.lat, b.lng), t));
}
