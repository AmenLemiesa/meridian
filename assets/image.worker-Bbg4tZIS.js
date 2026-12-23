(function() {
  "use strict";
  function canvas(w, h, p3) {
    if (typeof OffscreenCanvas !== "undefined") {
      const c2 = new OffscreenCanvas(w, h);
      return { c: c2, g: c2.getContext("2d", { colorSpace: p3 ? "display-p3" : "srgb", alpha: false }) };
    }
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return { c, g: c.getContext("2d", { colorSpace: p3 ? "display-p3" : "srgb", alpha: false }) };
  }
  async function toBlob(c, type, quality) {
    if ("convertToBlob" in c) return c.convertToBlob({ type, quality });
    return new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("encode failed")), type, quality));
  }
  async function encodeSizes(src, sizes, p3) {
    const W = src.width, H = src.height;
    const out = [];
    let from = src, fw = W, fh = H;
    for (const size of [...sizes].sort((a, b) => b - a)) {
      const k = Math.min(1, size / Math.max(W, H));
      const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
      while (fw / w > 2.5) {
        const { c: c2, g: g2 } = canvas(Math.round(fw / 2), Math.round(fh / 2), p3);
        g2.imageSmoothingQuality = "high";
        g2.drawImage(from, 0, 0, c2.width, c2.height);
        from = c2;
        fw = c2.width;
        fh = c2.height;
      }
      const { c, g } = canvas(w, h, p3);
      g.imageSmoothingQuality = "high";
      g.drawImage(from, 0, 0, w, h);
      const small = size <= 640;
      out.push({ blob: await toBlob(c, small ? "image/webp" : "image/jpeg", small ? 0.8 : 0.9), w, h });
      from = c;
      fw = w;
      fh = h;
    }
    return out.sort((a, b) => a.w - b.w);
  }
  async function resizeImage(input) {
    const bmp = await createImageBitmap(input.file, { imageOrientation: "from-image" });
    try {
      return await encodeSizes(bmp, input.sizes, input.p3);
    } finally {
      bmp.close();
    }
  }
  self.onmessage = async (e) => {
    const { id, input } = e.data;
    try {
      self.postMessage({ id, result: await resizeImage(input) });
    } catch (err) {
      self.postMessage({ id, error: String(err?.message ?? err) });
    }
  };
  self.postMessage({ ready: true });
})();
