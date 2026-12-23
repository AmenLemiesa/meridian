// Decoding and resizing, shared by the image worker and the main-thread fallback.
export type ResizeIn = { file: Blob; sizes: number[]; heic?: false; p3?: boolean };
export type Out = { blob: Blob; w: number; h: number }[];

function canvas(w: number, h: number, p3?: boolean) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h);
    return { c, g: c.getContext('2d', { colorSpace: p3 ? 'display-p3' : 'srgb', alpha: false }) as OffscreenCanvasRenderingContext2D };
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d', { colorSpace: p3 ? 'display-p3' : 'srgb', alpha: false }) as CanvasRenderingContext2D };
}

async function toBlob(c: OffscreenCanvas | HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, quality));
}

/** Draws `src` at each long-edge size (largest first, stepping down for quality) and encodes them. */
export async function encodeSizes(src: CanvasImageSource & { width: number; height: number }, sizes: number[], p3?: boolean): Promise<Out> {
  const W = src.width, H = src.height;
  const out: Out = [];
  let from: CanvasImageSource = src, fw = W, fh = H;
  for (const size of [...sizes].sort((a, b) => b - a)) {
    const k = Math.min(1, size / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    // Halve in steps when shrinking a lot, which keeps fine detail from aliasing.
    while (fw / w > 2.5) {
      const { c, g } = canvas(Math.round(fw / 2), Math.round(fh / 2), p3);
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, 0, 0, c.width, c.height);
      from = c; fw = c.width; fh = c.height;
    }
    const { c, g } = canvas(w, h, p3);
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, 0, 0, w, h);
    const small = size <= 640;
    out.push({ blob: await toBlob(c, small ? 'image/webp' : 'image/jpeg', small ? 0.8 : 0.9), w, h });
    from = c; fw = w; fh = h;
  }
  return out.sort((a, b) => a.w - b.w);
}

export async function resizeImage(input: ResizeIn): Promise<Out> {
  const bmp = await createImageBitmap(input.file, { imageOrientation: 'from-image' });
  try {
    return await encodeSizes(bmp, input.sizes, input.p3);
  } finally {
    bmp.close();
  }
}
