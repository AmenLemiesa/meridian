// Sharp Earth close-ups: the globe is split into a grid of tiles (equirectangular, north row first).
// Tiles near what the camera sees are loaded on demand and drawn as sphere patches over the base globe,
// using the same Earth shader with a sharper day (and night) map. Nothing leaves the device: tiles ship
// with the page, and only the ones in view are decoded and kept on the GPU.
import * as THREE from 'three';
import { earthVertex, earthFragment } from './shaders';

export interface TileManifest {
  cols: number;
  rows: number;
  day: { size: number; pad: number; path: string };   // path like 'earth/tiles/day/{j}-{i}.webp'
  night?: { size: number; pad: number; path: string };
}

interface Tile {
  key: string; i: number; j: number;
  mesh?: THREE.Mesh; mat?: THREE.ShaderMaterial;
  day?: THREE.Texture; night?: THREE.Texture;
  state: 'loading' | 'ready' | 'failed';
  fadeStart: number; used: number;
}

const MAX_TILES = 16;
const FADE_MS = 450;

export class TileLayer {
  private tiles = new Map<string, Tile>();
  private queue: string[] = [];
  private inflight = 0;
  private group = new THREE.Group();
  private blank = new THREE.Texture();

  constructor(
    private scene: THREE.Scene,
    private shared: Record<string, THREE.IUniform>,
    private renderer: THREE.WebGLRenderer,
    private base: string,
    private m: TileManifest,
    private onChange: () => void,
  ) {
    this.group.renderOrder = 1;
    scene.add(this.group);
  }

  /** True while a tile is fading in, so the globe keeps drawing frames. */
  fading(now: number) {
    for (const t of this.tiles.values()) if (t.state === 'ready' && now - t.fadeStart < FADE_MS) return true;
    return false;
  }

  /** Called every drawn frame with the lat/lng hits of a coarse grid of screen points and the camera distance. */
  update(hits: { lat: number; lng: number; w: number }[], dist: number, now: number) {
    // Far away the base globe is already sharp enough: keep what is loaded, load nothing new.
    if (dist < 2.6) {
      const want = new Map<string, number>();
      for (const h of hits) {
        const k = this.keyFor(h.lat, h.lng);
        want.set(k, Math.max(want.get(k) ?? 0, h.w));
      }
      [...want.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_TILES - 4).forEach(([k]) => this.request(k, now));
    }
    for (const t of this.tiles.values()) {
      if (t.state !== 'ready' || !t.mat) continue;
      const a = Math.min(1, (now - t.fadeStart) / FADE_MS);
      const e = a * a * (3 - 2 * a);
      (t.mat.uniforms.tileInfo.value as THREE.Vector4).z = e;
      (t.mat.uniforms.nightTileInfo.value as THREE.Vector2).x = t.night ? e : 0;
    }
  }

  /** Warm the tiles around a place before the camera arrives. */
  prefetch(lat: number, lng: number, now = performance.now()) {
    const pts: [number, number][] = [[0, 0], [-8, 0], [8, 0], [0, -10], [0, 10]];
    for (const [dy, dx] of pts) this.request(this.keyFor(lat + dy, lng + dx), now);
  }

  private keyFor(lat: number, lng: number) {
    const { cols, rows } = this.m;
    const L = ((((lng + 180) % 360) + 360) % 360);
    const i = Math.min(cols - 1, Math.floor((L / 360) * cols));
    const j = Math.min(rows - 1, Math.max(0, Math.floor(((90 - lat) / 180) * rows)));
    return `${j}-${i}`;
  }

  private request(key: string, now: number) {
    const t = this.tiles.get(key);
    if (t) { t.used = now; return; }
    const [j, i] = key.split('-').map(Number);
    this.tiles.set(key, { key, i, j, state: 'loading', fadeStart: 0, used: now });
    this.queue.push(key);
    this.evict();
    this.pump();
  }

  private evict() {
    if (this.tiles.size <= MAX_TILES) return;
    const old = [...this.tiles.values()].filter((t) => t.state !== 'loading').sort((a, b) => a.used - b.used);
    while (this.tiles.size > MAX_TILES && old.length) this.drop(old.shift()!);
  }

  private drop(t: Tile) {
    this.tiles.delete(t.key);
    if (t.mesh) this.group.remove(t.mesh);
    t.mesh?.geometry.dispose();
    t.mat?.dispose();
    t.day?.dispose();
    t.night?.dispose();
  }

  private pump() {
    while (this.inflight < 2 && this.queue.length) {
      const key = this.queue.shift()!;
      const t = this.tiles.get(key);
      if (!t) continue;
      this.inflight++;
      this.load(t).finally(() => { this.inflight--; this.pump(); });
    }
  }

  private async load(t: Tile) {
    const url = (p: string) => this.base + p.replace('{j}', String(t.j)).replace('{i}', String(t.i));
    try {
      const [day, night] = await Promise.all([
        this.texture(url(this.m.day.path)),
        this.m.night ? this.texture(url(this.m.night.path)).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      if (this.tiles.get(t.key) !== t) { day.dispose(); night?.dispose(); return; }
      t.day = day; t.night = night;
      this.build(t);
      this.renderer.initTexture(day);
      if (night) this.renderer.initTexture(night);
      t.state = 'ready';
      t.fadeStart = performance.now();
      this.onChange();
    } catch {
      t.state = 'failed';
    }
  }

  private async texture(u: string) {
    const blob = await (await fetch(u)).blob();
    const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
    const tex = new THREE.Texture(bmp as unknown as HTMLImageElement);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  private build(t: Tile) {
    const { cols, rows } = this.m;
    const segU = 40, segV = 40;
    const g = new THREE.SphereGeometry(1, segU, segV, (2 * Math.PI * t.i) / cols, (2 * Math.PI) / cols, (Math.PI * t.j) / rows, Math.PI / rows);
    // Global (whole-globe) UVs, so the shader's other maps line up exactly with the base sphere.
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, (t.i + uv.getX(k)) / cols, 1 - (t.j + (1 - uv.getY(k))) / rows);
    }
    const pd = this.m.day.pad / (this.m.day.size + 2 * this.m.day.pad);
    const pn = this.m.night ? this.m.night.pad / (this.m.night.size + 2 * this.m.night.pad) : 0;
    t.mat = new THREE.ShaderMaterial({
      vertexShader: earthVertex, fragmentShader: earthFragment,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      uniforms: {
        ...this.shared,
        dayTile: { value: t.day },
        nightTile: { value: t.night ?? this.blank },
        tileGrid: { value: new THREE.Vector2(cols, rows) },
        tileInfo: { value: new THREE.Vector4(t.i, t.j, 0, pd) },
        nightTileInfo: { value: new THREE.Vector2(0, pn) },
      },
    });
    t.mesh = new THREE.Mesh(g, t.mat);
    t.mesh.renderOrder = 1;
    this.group.add(t.mesh);
  }

  dispose() {
    for (const t of [...this.tiles.values()]) this.drop(t);
    this.scene.remove(this.group);
  }
}
