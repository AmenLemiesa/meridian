// HEIC/HEIF decoding with libheif (shipped unmodified under vendor/libheif, LGPL-3.0).
import { encodeSizes, type Out } from './resize';

export type HeicIn = { file: Blob; sizes: number[]; p3?: boolean; base: string };

type HeifImage = { get_width(): number; get_height(): number; is_primary(): boolean; display(d: { data: Uint8ClampedArray; width: number; height: number }, cb: (d: unknown) => void): void; free(): void };
type Lib = { HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[]; decoder: unknown }; heif_context_free(c: unknown): void };

let lib: Lib | undefined;

export function wasmAllowed() {
  try {
    new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
    return true;
  } catch {
    return false;
  }
}

/** Loads libheif with whatever this context offers: importScripts in a worker, a script tag on the page. */
export async function loadLib(base: string): Promise<Lib> {
  if (lib) return lib;
  const file = wasmAllowed() ? 'libheif-bundle.js' : 'libheif-purejs.js';
  const url = new URL(`vendor/libheif/${file}`, base).href;
  const g = self as unknown as { libheif?: () => Lib; importScripts?: (u: string) => void; document?: Document };
  if (typeof g.importScripts === 'function' && !g.document) {
    g.importScripts(url);
  } else {
    await new Promise<void>((res, rej) => {
      const s = document.createElement('script');
      s.src = url; s.onload = () => res(); s.onerror = () => rej(new Error('Could not load the HEIC decoder'));
      document.head.appendChild(s);
    });
  }
  if (!g.libheif) throw new Error('HEIC decoder missing');
  lib = g.libheif();
  return lib!;
}

export async function decodeHeic(input: HeicIn): Promise<Out> {
  const l = await loadLib(input.base);
  const buf = new Uint8Array(await input.file.arrayBuffer());
  const dec = new l.HeifDecoder();
  const imgs = dec.decode(buf);
  try {
    if (!imgs.length) throw new Error('Not a readable HEIC image');
    const im = imgs.find((i) => i.is_primary()) ?? imgs[0];
    const w = im.get_width(), h = im.get_height();
    const data = new ImageData(w, h, input.p3 ? { colorSpace: 'display-p3' } : undefined);
    const ok = await new Promise<unknown>((res) => im.display(data, res));
    if (!ok) throw new Error('HEIC decode failed');
    // Shrink straight from the pixels: no second full-size canvas (a 48 MP photo is ~190 MB as RGBA).
    for (const i of imgs) try { i.free(); } catch { /* ignore */ }
    imgs.length = 0;
    const big = Math.max(...input.sizes);
    const k = Math.min(1, (big * 1.5) / Math.max(w, h));
    const bmp = await createImageBitmap(data, k < 1 ? { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'high' } : {});
    try {
      return await encodeSizes(bmp, input.sizes, input.p3);
    } finally {
      bmp.close();
    }
  } finally {
    for (const i of imgs) try { i.free(); } catch { /* already freed */ }
    try { if (dec.decoder) l.heif_context_free(dec.decoder); dec.decoder = null; } catch { /* ignore */ }
  }
}
