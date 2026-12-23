import { Globe } from './globe/globe';
const q = new URLSearchParams(location.search);
const c = document.getElementById('c') as HTMLCanvasElement;
const g = new Globe(c);
const fit = () => g.resize(innerWidth, innerHeight);
fit(); addEventListener('resize', fit);
g.view = { lat: +(q.get('lat') ?? 30), lng: +(q.get('lng') ?? -20), dist: +(q.get('dist') ?? 2.6), tilt: +(q.get('tilt') ?? 0) };
g.frameY = +(q.get('fy') ?? 0);
g.setSun(q.get('t') ? Date.parse(q.get('t')!) : Date.parse('2024-06-21T18:00:00Z'));
const pins = [
  { lat: 47.61, lng: -122.33, weight: 0.8 }, { lat: 40.71, lng: -74.0, weight: 0.6 }, { lat: 37.77, lng: -122.42 }, { lat: 64.15, lng: -21.94, inferred: true },
  { lat: 51.5, lng: -0.12, weight: 0.7 }, { lat: 46.5, lng: 9.84 }, { lat: 38.72, lng: -9.14 }, { lat: 35.01, lng: 135.77, weight: 1 },
];
g.loadBorders('./data/borders.b64.txt');
g.loadTextures('./earth', () => {
  g.setPins(pins);
  g.setProgress(+(q.get('cur') ?? 4), +(q.get('vis') ?? 4));
  (window as unknown as { __ready: boolean }).__ready = true;
});
(window as unknown as { g: Globe }).g = g;
