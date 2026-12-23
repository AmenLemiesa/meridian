import { fetchBin } from '../util/bin';
import * as THREE from 'three';
import { TileLayer, type TileManifest } from './tiles';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { earthVertex, earthFragment, haloVertex, haloFragment, starVertex, starFragment, pinVertex, pinFragment } from './shaders';
import { toVec, toLatLng, angle, slerp, greatCircle, type LatLng, type Vec3 } from './geo';
import { subsolarPoint } from './sun';
import { planFlight, flightEase, type View } from './flight';

export type Pin = LatLng & { inferred?: boolean; weight?: number };
export type GlobeEvents = { pick: (i: number) => void; interact: () => void; hover: (i: number) => void };

const C = {
  atmoDay: new THREE.Color('#7FB6FF'),
  atmoTwilight: new THREE.Color('#F2A26A'),
  lights: new THREE.Color('#FFC46B').multiplyScalar(0.75),
  accent: new THREE.Color('#F5B544'),
  paper: new THREE.Color('#F2EDE4'),
};

const FOV = 30;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

type Anim = { start: number; dur: number; step: (t: number) => void; done?: () => void; group?: string };

export class Globe {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  view: View = { lat: 20, lng: 0, dist: 2.6, tilt: 0 };
  /** Vertical framing: 0 centres the target, positive values push it down the screen (fraction of height). */
  frameY = 0;
  frameX = 0;
  autoRotate = 0; // degrees of longitude per second
  reducedMotion = false;

  private earthMat: THREE.ShaderMaterial;
  private haloMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private pinMat: THREE.ShaderMaterial;
  private pins = new THREE.Points(new THREE.BufferGeometry(), undefined as unknown as THREE.Material);
  private pinData: Pin[] = [];
  private borders?: THREE.LineSegments;
  private routeAll = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial());
  private routeDone = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial());
  private hopIndex: number[] = []; // first segment of each hop in the route geometry
  private ring: THREE.Mesh;
  private anims: Anim[] = [];
  private flight?: { cancel: () => void; finish: () => void };
  private dirty = true;
  private running = false;
  private last = 0;
  private listeners: Record<string, ((...a: never[]) => void)[]> = {};
  private sun = new THREE.Vector3(1, 0, 0);
  private size = { w: 1, h: 1 };
  private frameTimes: number[] = [];
  private tier = 0;
  private lowPower = false;
  private tiles?: TileLayer;
  private hover = -1;
  private current = -1;
  private visited = -1;
  private cloudShift = 0;
  private pulseUntil = 0;
  maxTexture = 4096;

  constructor(private canvas: HTMLCanvasElement, opts: { lowPower?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#07090D');
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.tier = opts.lowPower ? 1 : 0;
    this.lowPower = !!opts.lowPower;
    this.maxTexture = this.renderer.capabilities.maxTextureSize;

    const tex = () => { const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; return t; };
    this.earthMat = new THREE.ShaderMaterial({
      vertexShader: earthVertex, fragmentShader: earthFragment,
      uniforms: {
        dayMap: { value: tex() }, nightMap: { value: tex() }, maskMap: { value: new THREE.Texture() },
        sunDir: { value: this.sun }, atmoDay: { value: C.atmoDay }, atmoTwilight: { value: C.atmoTwilight },
        lightsTint: { value: C.lights }, cloudShift: { value: 0 }, texel: { value: 1 / 2048 }, glint: { value: 1 }, closeUp: { value: 0 },
        dayTile: { value: new THREE.Texture() }, nightTile: { value: new THREE.Texture() }, tileGrid: { value: new THREE.Vector2(1, 1) },
        tileInfo: { value: new THREE.Vector4(0, 0, 0, 0) }, nightTileInfo: { value: new THREE.Vector2(0, 0) },
      },
    });
    const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 96), this.earthMat);
    earth.visible = false;
    earth.name = 'earth';
    this.scene.add(earth);

    this.haloMat = new THREE.ShaderMaterial({
      vertexShader: haloVertex, fragmentShader: haloFragment, side: THREE.BackSide, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { sunDir: { value: this.sun }, atmoDay: { value: C.atmoDay }, atmoTwilight: { value: C.atmoTwilight }, strength: { value: 1 } },
    });
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.1, 96, 48), this.haloMat);
    halo.renderOrder = 2;
    this.scene.add(halo);

    this.starMat = new THREE.ShaderMaterial({
      vertexShader: starVertex, fragmentShader: starFragment, transparent: true, depthWrite: false,
      uniforms: { pixelRatio: { value: 1 }, opacity: { value: 1 } },
    });
    this.scene.add(this.makeStars());

    this.pinMat = new THREE.ShaderMaterial({
      vertexShader: pinVertex, fragmentShader: pinFragment, transparent: true, depthWrite: false, depthTest: false, // back-facing pins are discarded in the shader
      uniforms: { pixelRatio: { value: 1 }, time: { value: 0 }, accent: { value: C.accent }, paper: { value: C.paper } },
    });
    this.pins.material = this.pinMat;
    this.pins.renderOrder = 5;
    this.pins.frustumCulled = false;
    this.scene.add(this.pins);

    for (const [line, op, width] of [[this.routeAll, 0.22, 1.25], [this.routeDone, 0.95, 2.4]] as const) {
      const m = line.material as LineMaterial;
      m.color = line === this.routeAll ? C.paper.clone() : C.accent.clone();
      m.linewidth = width;
      m.transparent = true;
      m.opacity = op;
      m.depthWrite = false;
      m.worldUnits = false;
      line.renderOrder = 4;
      line.frustumCulled = false;
      this.scene.add(line);
    }

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 96),
      new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 6;
    this.scene.add(this.ring);

    this.bindControls();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.running = false; });
    canvas.addEventListener('webglcontextrestored', () => { this.touch(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.last = 0; this.touch(); } });
    this.setSun(Date.now());
  }

  on<K extends keyof GlobeEvents>(k: K, f: GlobeEvents[K]) { (this.listeners[k] ??= []).push(f as (...a: never[]) => void); }
  private emit<K extends keyof GlobeEvents>(k: K, ...a: Parameters<GlobeEvents[K]>) {
    for (const f of this.listeners[k] ?? []) (f as (...x: unknown[]) => void)(...a);
  }

  /** Loads the Earth maps: a light set first so the globe appears fast, then the sharp set where it fits. */
  async loadTextures(base: string, onFirst?: () => void) {
    const loader = new THREE.TextureLoader();
    const load = (url: string) => new Promise<THREE.Texture>((res, rej) => loader.load(url, res, undefined, rej));
    const apply = (day: THREE.Texture, night: THREE.Texture, mask: THREE.Texture, w: number) => {
      for (const t of [day, night]) t.colorSpace = THREE.SRGBColorSpace;
      mask.colorSpace = THREE.NoColorSpace;
      for (const t of [day, night, mask]) {
        t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        t.wrapS = THREE.RepeatWrapping;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
      }
      const u = this.earthMat.uniforms;
      for (const [k, t] of [['dayMap', day], ['nightMap', night], ['maskMap', mask]] as const) {
        const old = u[k].value as THREE.Texture;
        u[k].value = t;
        this.renderer.initTexture(t);
        old.dispose();
      }
      u.texel.value = 1 / w;
      (this.scene.getObjectByName('earth') as THREE.Mesh).visible = true;
      this.touch();
    };
    const set = (w: number) => Promise.all(['day', 'night', 'mask'].map((n) => load(`${base}/${n}-${w}.webp`)));
    const [d1, n1, m1] = await set(2048);
    apply(d1, n1, m1, 2048);
    onFirst?.();
    const big = this.maxTexture >= 4096 && !this.lowPower && (navigator as { deviceMemory?: number }).deviceMemory !== 2 && Math.min(screen.width, screen.height) > 500;
    if (big) {
      try {
        const [d2, n2, m2] = await set(4096);
        apply(d2, n2, m2, 4096);
      } catch { /* keep the light set */ }
    }
  }

  async loadBorders(url: string) {
    try {
      const buf = await fetchBin(url);
      const a = new Int16Array(buf);
      const pos = new Float32Array((a.length / 2) * 3);
      for (let i = 0, j = 0; i < a.length; i += 2, j += 3) {
        const v = toVec(a[i] / 100, a[i + 1] / 100);
        pos[j] = v[0] * 1.0015; pos[j + 1] = v[1] * 1.0015; pos[j + 2] = v[2] * 1.0015;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.borders = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: C.paper, transparent: true, opacity: 0, depthWrite: false }));
      this.borders.renderOrder = 3;
      this.scene.add(this.borders);
      this.touch();
    } catch { /* borders are decoration */ }
  }

  private makeStars() {
    const n = 5200, pos = new Float32Array(n * 3), mag = new Float32Array(n);
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      // A faint band, like the Milky Way, tilted across the sky.
      const band = rnd() < 0.35;
      const x = r * Math.cos(th), y = band ? u * 0.18 : u, z = r * Math.sin(th);
      const v = new THREE.Vector3(x, y, z).normalize().applyAxisAngle(new THREE.Vector3(1, 0.2, 0).normalize(), 1.05).multiplyScalar(40);
      pos.set([v.x, v.y, v.z], i * 3);
      mag[i] = Math.pow(rnd(), 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    const p = new THREE.Points(g, this.starMat);
    p.frustumCulled = false;
    return p;
  }

  /** Full sharpness whenever the globe is still; a slow GPU may render lighter only while the camera moves. */
  private fullDpr() { return Math.min(window.devicePixelRatio || 1, 2); }
  private motionDpr() { return Math.min(this.fullDpr(), this.tier >= 2 ? 1 : this.tier === 1 ? 1.5 : 2); }
  private dpr = 0;
  private applyDpr(dpr: number) {
    if (dpr === this.dpr) return;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.size.w, this.size.h, false);
    this.starMat.uniforms.pixelRatio.value = dpr;
    this.pinMat.uniforms.pixelRatio.value = dpr;
  }

  resize(w: number, h: number) {
    this.size = { w, h };
    this.dpr = 0;
    this.applyDpr(this.flight ? this.motionDpr() : this.fullDpr());
    this.camera.aspect = w / h;
    for (const l of [this.routeAll, this.routeDone]) (l.material as LineMaterial).resolution.set(w, h);
    this.touch();
  }

  setSun(ms: number) {
    const p = subsolarPoint(ms);
    this.sun.set(...toVec(p.lat, p.lng));
    this.touch();
  }

  /** Moves the day/night line from one instant to another over `dur` ms (the "time passing" sweep). */
  sweepSun(fromMs: number, toMs: number, dur: number) {
    const span = toMs - fromMs;
    if (this.reducedMotion || dur <= 0) { this.setSun(toMs); return; }
    const a = this.sun.toArray() as Vec3;
    const b = toVec(subsolarPoint(toMs).lat, subsolarPoint(toMs).lng);
    const realTime = Math.abs(span) < 36 * 3600e3; // let the Earth really turn for gaps under a day and a half
    this.animate(dur, (t) => {
      const e = flightEase(t);
      if (realTime) this.setSun(fromMs + span * e);
      else { this.sun.set(...slerp(a, b, e)); this.touch(); }
    }, undefined, 'nav');
  }

  private animate(dur: number, step: (t: number) => void, done?: () => void, group?: string) {
    const a: Anim = { start: performance.now(), dur, step, done, group };
    this.anims.push(a);
    this.start();
    return a;
  }

  /** Flies the camera to a view. Resolves when it lands (or is cut short). */
  flyTo(to: Partial<View>, opts: { maxMs?: number; minMs?: number; frameY?: number; frameX?: number; instant?: boolean } = {}): Promise<boolean> {
    this.flight?.cancel();
    const target: View = { ...this.view, ...to };
    if (target.dist < 2.6) this.tiles?.prefetch(target.lat, target.lng);
    target.lng = this.view.lng + ((((target.lng - this.view.lng) % 360) + 540) % 360) - 180;
    const fy0 = this.frameY, fy1 = opts.frameY ?? this.frameY;
    const fx0 = this.frameX, fx1 = opts.frameX ?? this.frameX;
    if (opts.instant || this.reducedMotion) {
      this.view = target; this.frameY = fy1; this.frameX = fx1; this.touch();
      return Promise.resolve(true);
    }
    const plan = planFlight(this.view, target, { fov: FOV, maxMs: opts.maxMs, minMs: opts.minMs });
    return new Promise<boolean>((resolve) => {
      let live = true;
      const apply = (t: number) => {
        const e = flightEase(t);
        this.view = plan.at(e);
        this.frameY = fy0 + (fy1 - fy0) * e;
        this.frameX = fx0 + (fx1 - fx0) * e;
      };
      const anim = this.animate(plan.duration, (t) => { if (live) apply(t); }, () => { if (live) { live = false; this.flight = undefined; resolve(true); } }, 'flight');
      this.flight = {
        cancel: () => {
          if (!live) return;
          live = false;
          this.anims = this.anims.filter((x) => x !== anim);
          this.flight = undefined;
          resolve(false);
        },
        finish: () => {
          if (!live) return;
          live = false;
          this.anims = this.anims.filter((x) => x !== anim);
          apply(1);
          this.flight = undefined;
          this.touch();
          resolve(true);
        },
      };
    });
  }

  get flying() { return !!this.flight; }
  cancelFlight() { this.flight?.cancel(); }
  /** Jumps to the end of the current flight and lands there. */
  finishFlight() { this.flight?.finish(); }
  /** Stops the side animations of a navigation (sun sweep, route drawing) without touching the camera. */
  cancelGroup(group: string) {
    for (const a of [...this.anims]) if (a.group === group) { this.anims.splice(this.anims.indexOf(a), 1); a.step(1); }
    this.touch();
  }

  /** Estimated flight time for a hop, so the story can time the route draw and the sun sweep. */
  flightDuration(to: Partial<View>, maxMs?: number, minMs?: number) {
    return planFlight(this.view, { ...this.view, ...to }, { fov: FOV, maxMs, minMs }).duration;
  }

  setPins(pins: Pin[]) {
    this.pinData = pins;
    const n = pins.length;
    const pos = new Float32Array(n * 3), state = new Float32Array(n), inf = new Float32Array(n), w = new Float32Array(n);
    pins.forEach((p, i) => {
      const v = toVec(p.lat, p.lng);
      pos.set([v[0] * 1.004, v[1] * 1.004, v[2] * 1.004], i * 3);
      inf[i] = p.inferred ? 1 : 0;
      w[i] = p.weight ?? 0.4;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('state', new THREE.BufferAttribute(state, 1));
    g.setAttribute('inferred', new THREE.BufferAttribute(inf, 1));
    g.setAttribute('weight', new THREE.BufferAttribute(w, 1));
    this.pins.geometry.dispose();
    this.pins.geometry = g;
    this.current = -1; this.visited = -1;
    this.refreshPinStates();
    this.buildRoute(pins);
  }

  /** current: the stop being shown; visited: stops up to this index count as seen. -1 shows every pin as visited (overview). */
  setProgress(current: number, visited: number) {
    this.current = current; this.visited = visited;
    this.pulseUntil = performance.now() + 2600;
    this.refreshPinStates();
    const seg = visited < 0 ? this.hopIndex[this.hopIndex.length - 1] ?? 0 : this.hopIndex[Math.max(0, visited)] ?? 0;
    this.revealRoute(seg);
  }

  private refreshPinStates() {
    const a = this.pins.geometry.getAttribute('state') as THREE.BufferAttribute | undefined;
    if (!a) return;
    const pos = this.pins.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cx = this.current >= 0 ? pos.getX(this.current) : 0, cy = this.current >= 0 ? pos.getY(this.current) : 0, cz = this.current >= 0 ? pos.getZ(this.current) : 0;
    for (let i = 0; i < a.count; i++) {
      let s = this.visited < 0 || i <= this.visited ? 1 : 0;
      // Pins at the current place (a revisited home) take its state, so none draws over it.
      if (i === this.current || (this.current >= 0 && Math.hypot(pos.getX(i) - cx, pos.getY(i) - cy, pos.getZ(i) - cz) < 1e-4)) s = 2;
      else if (i === this.hover) s = Math.max(s, 1);
      a.setX(i, s);
    }
    a.needsUpdate = true;
    // Depth testing is off for pins, so draw order decides overlap: current pins last.
    const order: number[] = [], top: number[] = [];
    for (let i = 0; i < a.count; i++) (a.getX(i) > 1.5 ? top : order).push(i);
    this.pins.geometry.setIndex(order.concat(top));
    this.touch();
  }

  private buildRoute(pins: Pin[]) {
    const segs: number[] = [];
    this.hopIndex = [0];
    for (let i = 1; i < pins.length; i++) {
      const a = pins[i - 1], b = pins[i];
      const d = angle(a, b);
      if (d * 6371 > 20) {
        const n = Math.max(6, Math.min(72, Math.round(d * 60)));
        const pts = greatCircle(a, b, n);
        const lift = Math.min(0.12, d * 0.1);
        for (let k = 1; k <= n; k++) {
          const h0 = 1.004 + Math.sin(Math.PI * ((k - 1) / n)) * lift, h1 = 1.004 + Math.sin(Math.PI * (k / n)) * lift;
          const p = pts[k - 1], q = pts[k];
          segs.push(p[0] * h0, p[1] * h0, p[2] * h0, q[0] * h1, q[1] * h1, q[2] * h1);
        }
      }
      this.hopIndex.push(segs.length / 6);
    }
    for (const l of [this.routeAll, this.routeDone]) {
      l.geometry.dispose();
      const g = new LineSegmentsGeometry();
      if (segs.length) g.setPositions(segs);
      l.geometry = g;
      l.visible = segs.length > 0;
    }
    this.revealRoute(0);
  }

  private revealRoute(segments: number) {
    (this.routeDone.geometry as LineSegmentsGeometry).instanceCount = segments;
    this.touch();
  }

  /** Draws the hop into stop `i` over `dur` ms, slightly ahead of the camera. */
  drawHop(i: number, dur: number) {
    const a = this.hopIndex[Math.max(0, i - 1)] ?? 0, b = this.hopIndex[i] ?? a;
    if (this.reducedMotion || dur <= 0) { this.revealRoute(b); return; }
    this.animate(dur, (t) => this.revealRoute(Math.round(a + (b - a) * easeOut(t))), undefined, 'nav');
  }

  showRouteAll(v: number) { (this.routeAll.material as LineMaterial).opacity = v; this.touch(); }

  /** The landing ring: a quick amber ripple where the camera arrives. */
  ripple(p: LatLng) {
    if (this.reducedMotion) return;
    const v = new THREE.Vector3(...toVec(p.lat, p.lng));
    this.ring.position.copy(v.clone().multiplyScalar(1.004));
    this.ring.lookAt(v.clone().multiplyScalar(2));
    const m = this.ring.material as THREE.MeshBasicMaterial;
    this.animate(900, (t) => {
      const s = 0.006 + easeOut(t) * 0.05 * Math.min(1.6, this.view.dist);
      this.ring.scale.setScalar(s);
      m.opacity = (1 - t) * 0.85;
    }, () => { m.opacity = 0; });
  }

  /** Screen position of a point; `visible` is false on the far side. */
  project(p: LatLng): { x: number; y: number; visible: boolean; facing: number } {
    const v = new THREE.Vector3(...toVec(p.lat, p.lng)).multiplyScalar(1.004);
    const toCam = this.camera.position.clone().sub(v).normalize();
    const facing = v.clone().normalize().dot(toCam);
    const s = v.project(this.camera);
    return { x: ((s.x + 1) / 2) * this.size.w, y: ((1 - s.y) / 2) * this.size.h, visible: facing > 0.05 && s.z < 1, facing };
  }

  /** Lat/lng under a screen point, or null in space. */
  /** Turns on sharp close-up tiles, if the page ships them (see tiles.ts). */
  async loadTiles(base: string) {
    if (this.lowPower || this.maxTexture < 2048) return;
    try {
      const m = (await (await fetch(`${base}/tiles.json`)).json()) as TileManifest;
      this.tiles = new TileLayer(this.scene, this.earthMat.uniforms, this.renderer, base + '/', m, () => this.touch(), Math.min(screen.width, screen.height) > 500 ? 16 : 9);
      this.touch();
    } catch { /* no tiles: the base globe stays */ }
  }
  prefetchPlace(lat: number, lng: number) { this.tiles?.prefetch(lat, lng); }

  /** Where a coarse grid of screen points lands on the globe; nearer the middle counts more. */
  private hitRay = new THREE.Raycaster();
  private hitSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  private tileHits() {
    const out: { lat: number; lng: number; w: number }[] = [];
    const v = new THREE.Vector3(), ndc = new THREE.Vector2();
    for (let gy = 0; gy <= 4; gy++) for (let gx = 0; gx <= 6; gx++) {
      ndc.set((gx / 6) * 2 - 1, (gy / 4) * 2 - 1);
      this.hitRay.setFromCamera(ndc, this.camera);
      if (!this.hitRay.ray.intersectSphere(this.hitSphere, v)) continue;
      const ll = toLatLng([v.x, v.y, v.z]);
      out.push({ lat: ll.lat, lng: ll.lng, w: 2 - Math.hypot(ndc.x, ndc.y) + (gy <= 1 ? 0.5 : 0) });
    }
    return out;
  }

  unproject(x: number, y: number): LatLng | null {
    const ndc = new THREE.Vector2((x / this.size.w) * 2 - 1, -(y / this.size.h) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    return hit ? toLatLng([hit.x, hit.y, hit.z]) : null;
  }

  private pick(x: number, y: number, radius = 22): number {
    let best = -1, bd = radius * radius;
    this.pinData.forEach((p, i) => {
      const s = this.project(p);
      if (!s.visible) return;
      const d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  private bindControls() {
    const c = this.canvas;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0, vel = { lat: 0, lng: 0 }, lastT = 0, pinch0 = 0, dist0 = 0;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0; vel = { lat: 0, lng: 0 }; lastT = performance.now();
      this.anims = this.anims.filter((a) => a.group !== 'fling');
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = this.view.dist; }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) {
        if (e.pointerType === 'mouse') {
          const h = this.pick(e.offsetX, e.offsetY);
          if (h !== this.hover) { this.hover = h; this.refreshPinStates(); this.emit('hover', h); c.style.cursor = h >= 0 ? 'pointer' : 'grab'; }
        }
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 4) return;
      if (moved >= 4 && this.flight) this.cancelFlight();
      this.emit('interact');
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.view.dist = clampDist(dist0 * (pinch0 / Math.max(1, d)));
      } else {
        const k = (this.view.dist * 0.62 * FOV) / this.size.h;
        const now = performance.now(), dt = Math.max(1, now - lastT);
        lastT = now;
        const dLng = -dx * k / Math.max(0.2, Math.cos((this.view.lat * Math.PI) / 180)), dLat = dy * k;
        this.view.lng += dLng;
        this.view.lat = Math.max(-80, Math.min(80, this.view.lat + dLat));
        vel = { lat: (dLat / dt) * 16, lng: (dLng / dt) * 16 };
      }
      this.touch();
    });
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (moved < 5 && e.type === 'pointerup') {
        const i = this.pick(e.offsetX, e.offsetY, e.pointerType === 'mouse' ? 18 : 30);
        if (i >= 0) this.emit('pick', i);
      } else if (!this.reducedMotion && (Math.abs(vel.lat) + Math.abs(vel.lng) > 0.02)) {
        const v0 = { ...vel };
        this.animate(900, (t) => {
          const f = Math.pow(1 - t, 2) * 0.9;
          this.view.lng += v0.lng * f;
          this.view.lat = Math.max(-80, Math.min(80, this.view.lat + v0.lat * f));
        }, undefined, 'fling');
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.flight) this.cancelFlight();
      this.emit('interact');
      this.view.dist = clampDist(this.view.dist * Math.exp(e.deltaY * 0.0015));
      this.touch();
    }, { passive: false });
  }

  start() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(this.tick);
  }

  requestRender() { this.touch(); }
  private touch() { this.dirty = true; this.start(); }

  private tick = (now: number) => {
    if (!this.running) return;
    if (document.hidden) { this.running = false; return; }
    const dt = this.last ? Math.min(100, now - this.last) : 16;
    this.last = now;
    for (const a of [...this.anims]) {
      const t = Math.max(0, Math.min(1, (now - a.start) / a.dur));
      a.step(t);
      if (t >= 1) { this.anims.splice(this.anims.indexOf(a), 1); a.done?.(); this.dirty = true; }
    }
    if (this.autoRotate && !this.flight && !this.reducedMotion) { this.view.lng += (this.autoRotate * dt) / 1000; this.touch(); }
    const animating = this.anims.length > 0 || (this.current >= 0 && now < this.pulseUntil) || (!!this.autoRotate && !this.reducedMotion) || !!this.tiles?.fading(now);
    if (this.dirty || animating) {
      this.dirty = false;
      // Camera moves may render lighter on a slow GPU; every still frame is drawn at full sharpness.
      this.applyDpr(this.flight ? this.motionDpr() : this.fullDpr());
      this.draw(now, dt);
      if (this.flight) this.measure(dt);
    }
    if (animating || this.dirty) requestAnimationFrame(this.tick);
    else { this.running = false; this.last = 0; }
  };

  private measure(dt: number) {
    this.frameTimes.push(dt);
    // Judge over about 1.5 s of animation (or 90 frames, whichever comes first).
    if (this.frameTimes.length < 90 && this.frameTimes.reduce((a, b) => a + b, 0) < 1500) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (avg > 24 && this.tier < 2) this.tier++;
    else if (avg < 13 && this.tier > 0) this.tier--;
  }

  private placeCamera() {
    const v = this.view;
    const T = new THREE.Vector3(...toVec(v.lat, v.lng));
    const Y = new THREE.Vector3(0, 1, 0);
    let north = Y.clone().sub(T.clone().multiplyScalar(T.dot(Y)));
    if (north.lengthSq() < 1e-6) north = new THREE.Vector3(0, 0, -1);
    north.normalize();
    const t = v.tilt;
    const off = T.clone().multiplyScalar(Math.cos(t)).addScaledVector(north, -Math.sin(t)).multiplyScalar(v.dist);
    this.camera.position.copy(T).add(off);
    this.camera.up.copy(north.clone().multiplyScalar(Math.cos(t)).addScaledVector(T, Math.sin(t)));
    // Look slightly toward the planet centre when far out so the whole globe stays centred.
    const far = Math.min(1, Math.max(0, (v.dist - 1.1) / 1.2));
    const look = T.clone().multiplyScalar(1 - far);
    this.camera.lookAt(look);
    const { w, h } = this.size;
    this.camera.setViewOffset(w, h, -this.frameX * w, -this.frameY * h, w, h);
    this.camera.updateProjectionMatrix();
  }

  private draw(now: number, dt: number) {
    this.placeCamera();
    this.cloudShift += dt * 0.0000012;
    this.earthMat.uniforms.cloudShift.value = this.cloudShift;
    this.earthMat.uniforms.glint.value = Math.max(0, Math.min(1, (2.2 - this.view.dist) / 0.8));
    this.earthMat.uniforms.closeUp.value = Math.max(0, Math.min(1, (2.1 - this.view.dist) / 0.4));
    this.camera.updateMatrixWorld(); // tile picking needs this frame's camera
    if (this.tiles) this.tiles.update(this.tileHits(), this.view.dist, now);
    this.pinMat.uniforms.time.value = now / 1000;
    if (this.borders) {
      const m = this.borders.material as THREE.LineBasicMaterial;
      m.opacity = 0.16 * Math.max(0, Math.min(1, (1.6 - this.view.dist) / 1.0));
      this.borders.visible = m.opacity > 0.005;
    }
    // Stars dim as we come close, like eyes adjusting to the bright ground.
    this.starMat.uniforms.opacity.value = Math.min(1, 0.35 + this.view.dist * 0.3);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() { this.running = false; this.renderer.dispose(); }
}

function clampDist(d: number) { return Math.max(0.22, Math.min(4.2, d)); }
