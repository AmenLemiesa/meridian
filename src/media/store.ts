// Thumbnails and screen-sized images for the story, made on demand and kept within a memory budget.
import type { Photo } from '../model/types';
import { Pool } from './pool';
import { resizeImage, type ResizeIn, type Out } from './resize';
import { decodeHeic, type HeicIn } from './heicDecode';

export type Img = { url: string; w: number; h: number };
const THUMB = 360;

export class MediaStore {
  private thumbs = new Map<number, Img>();
  private displays = new Map<number, Img & { size: number }>();
  private pendingThumb = new Map<number, Promise<Img>>();
  private pendingDisplay = new Map<number, Promise<Img>>();
  private placeholders = new Map<number, string>();
  private order: number[] = []; // display LRU, most recent last
  private image: Pool<ResizeIn, Out>;
  private heic: Pool<HeicIn, Out>;
  failed = new Set<number>();
  maxDisplays = 10;
  /** Bumped on every new folder, so late results from the last one are dropped. */
  private gen = 0;

  constructor(private base: string) {
    const cores = Math.max(2, Math.min(8, navigator.hardwareConcurrency || 4));
    this.image = new Pool<ResizeIn, Out>(() => new Worker(new URL('./image.worker.ts', import.meta.url)), Math.min(3, cores - 1), resizeImage, { name: 'images', retryLocal: false });
    this.heic = new Pool<HeicIn, Out>(() => new Worker(new URL('./heic.worker.ts', import.meta.url)), 2, decodeHeic, { name: 'heic', recycleAfter: 30, readyMs: 8000, jobMs: 90000, retryLocal: false });
  }

  get onMainThread() { return this.image.onMainThread || this.heic.onMainThread; }

  /** The small embedded EXIF preview as an instant blurred placeholder, if the file has one. */
  placeholder(p: Photo): string | undefined {
    if (this.placeholders.has(p.id)) return this.placeholders.get(p.id);
    if (!p.meta.thumb) return;
    const url = URL.createObjectURL(p.meta.thumb instanceof Blob ? p.meta.thumb : new Blob([p.meta.thumb], { type: 'image/jpeg' }));
    this.placeholders.set(p.id, url);
    return url;
  }

  peekThumb(id: number) { return this.thumbs.get(id); }
  peekDisplay(id: number) { return this.displays.get(id); }

  thumb(p: Photo, priority = 10): Promise<Img> {
    const have = this.thumbs.get(p.id);
    if (have) return Promise.resolve(have);
    if (this.failed.has(p.id)) return Promise.reject(new Error('could not be opened'));
    const pend = this.pendingThumb.get(p.id);
    if (pend) return pend;
    const gen = this.gen;
    // A display decode already under way also makes the thumbnail: wait for it rather than decoding twice.
    const disp = this.pendingDisplay.get(p.id);
    const job = disp
      ? disp.then(() => this.thumbs.get(p.id) ?? this.thumb(p, priority))
      : this.make(p, [THUMB], priority, 't' + p.id).then((out) => { if (gen !== this.gen) throw new DOMException('stale', 'AbortError'); return this.keepThumb(p.id, out[0]); });
    this.pendingThumb.set(p.id, job);
    job.catch((e) => { if ((e as DOMException)?.name !== 'AbortError') this.failed.add(p.id); }).finally(() => { if (this.pendingThumb.get(p.id) === job) this.pendingThumb.delete(p.id); });
    return job;
  }

  /** An image sized for this screen. Untouched JPEGs are shown as they are; others are re-encoded. */
  display(p: Photo, longEdge: number, priority = 0): Promise<Img> {
    const have = this.displays.get(p.id);
    if (have && have.size >= longEdge * 0.8) { this.touch(p.id); return Promise.resolve(have); }
    if (this.failed.has(p.id)) return Promise.reject(new Error('could not be opened'));
    const pend = this.pendingDisplay.get(p.id);
    if (pend) { this.reprioritize(p.id, priority); return pend; }
    const megapixels = ((p.meta.width ?? 4000) * (p.meta.height ?? 3000)) / 1e6;
    const direct = (p.kind === 'jpeg' || p.kind === 'webp' || p.kind === 'png' || p.kind === 'gif' || p.kind === 'avif') && megapixels <= 26 && p.size < 30e6;
    let job: Promise<Img>;
    if (direct) {
      const url = URL.createObjectURL(p.file);
      const r = p.aspect || 1.5;
      const w = r >= 1 ? longEdge : Math.round(longEdge * r), h = r >= 1 ? Math.round(longEdge / r) : longEdge;
      const img = { url, w, h, size: Infinity };
      this.storeDisplay(p.id, img);
      if (!this.thumbs.has(p.id)) this.thumb(p, priority + 5).catch(() => {});
      return Promise.resolve(img);
    }
    const sizes = this.thumbs.has(p.id) || this.pendingThumb.has(p.id) ? [longEdge] : [THUMB, longEdge];
    // A queued thumbnail-only job is replaced by this one, which makes both.
    if (!this.pendingThumb.has(p.id)) { this.image.cancel((k) => k === 't' + p.id); this.heic.cancel((k) => k === 't' + p.id); }
    const gen = this.gen;
    job = this.make(p, sizes, priority, 'd' + p.id).then((out) => {
      if (gen !== this.gen) throw new DOMException('stale', 'AbortError');
      if (out.length > 1) this.keepThumb(p.id, out[0]);
      const big = out[out.length - 1];
      const img = { url: URL.createObjectURL(big.blob), w: big.w, h: big.h, size: longEdge };
      this.storeDisplay(p.id, img);
      return img;
    });
    this.pendingDisplay.set(p.id, job);
    job.catch((e) => { if ((e as DOMException)?.name !== 'AbortError') this.failed.add(p.id); }).finally(() => { if (this.pendingDisplay.get(p.id) === job) this.pendingDisplay.delete(p.id); });
    return job;
  }

  private make(p: Photo, sizes: number[], priority: number, key: string) {
    const p3 = /apple/i.test(p.meta.make ?? '') && p.kind === 'heic';
    return p.kind === 'heic'
      ? this.heic.run({ file: p.file, sizes, p3, base: this.base }, priority, key)
      : this.image.run({ file: p.file, sizes }, priority, key);
  }

  private keepThumb(id: number, o: Out[number]) {
    const old = this.thumbs.get(id);
    if (old) return old;
    const img = { url: URL.createObjectURL(o.blob), w: o.w, h: o.h };
    this.thumbs.set(id, img);
    return img;
  }

  private storeDisplay(id: number, img: Img & { size: number }) {
    const old = this.displays.get(id);
    if (old && old.url !== img.url) URL.revokeObjectURL(old.url);
    this.displays.set(id, img);
    this.touch(id);
    while (this.order.length > this.maxDisplays) {
      const drop = this.order.shift()!;
      const d = this.displays.get(drop);
      if (d) { URL.revokeObjectURL(d.url); this.displays.delete(drop); }
    }
  }

  private touch(id: number) {
    this.order = this.order.filter((x) => x !== id);
    this.order.push(id);
  }

  /** Keep the photos near the viewer first in line; drop work for photos far away. */
  focus(ids: number[], near?: number[]) {
    const rank = new Map(ids.map((id, i) => [id, i]));
    const re = (key: string | undefined, p: number) => {
      if (!key) return p;
      const id = +key.slice(1);
      const r = rank.get(id);
      return r === undefined ? p + 100 : (key[0] === 'd' ? r : r + 2);
    };
    this.image.reprioritize(re);
    this.heic.reprioritize(re);
    // Screen-sized images for photos far away are not needed any more.
    const keep = new Set(ids.flatMap((id) => ['d' + id, 't' + id]));
    for (const id of near ?? []) keep.add('t' + id);
    const drop = (k?: string) => !!k && !keep.has(k);
    this.image.cancel(drop); this.heic.cancel(drop);
    // Keep the ones in focus from being evicted.
    for (const id of ids.slice(0, 4).reverse()) if (this.displays.has(id)) this.touch(id);
  }

  private reprioritize(id: number, priority: number) {
    const f = (key: string | undefined, p: number) => (key === 'd' + id ? Math.min(p, priority) : p);
    this.image.reprioritize(f); this.heic.reprioritize(f);
  }

  clear() {
    for (const m of [this.thumbs, this.displays]) for (const v of m.values()) URL.revokeObjectURL(v.url);
    for (const u of this.placeholders.values()) URL.revokeObjectURL(u);
    this.thumbs.clear(); this.displays.clear(); this.placeholders.clear(); this.order = []; this.failed.clear();
    this.pendingThumb.clear(); this.pendingDisplay.clear();
    this.gen++;
    this.image.cancel(() => true); this.heic.cancel(() => true);
  }
}
