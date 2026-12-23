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
  let lib;
  function wasmAllowed() {
    try {
      new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
      return true;
    } catch {
      return false;
    }
  }
  async function loadLib(base) {
    if (lib) return lib;
    const file = wasmAllowed() ? "libheif-bundle.js" : "libheif-purejs.js";
    const url = new URL(`vendor/libheif/${file}`, base).href;
    const g = self;
    if (typeof g.importScripts === "function" && !g.document) {
      g.importScripts(url);
    } else {
      await new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = url;
        s.onload = () => res();
        s.onerror = () => rej(new Error("Could not load the HEIC decoder"));
        document.head.appendChild(s);
      });
    }
    if (!g.libheif) throw new Error("HEIC decoder missing");
    lib = g.libheif();
    return lib;
  }
  async function decodeHeic(input) {
    const l = await loadLib(input.base);
    const buf = new Uint8Array(await input.file.arrayBuffer());
    const dec = new l.HeifDecoder();
    const imgs = dec.decode(buf);
    try {
      if (!imgs.length) throw new Error("Not a readable HEIC image");
      const im = imgs.find((i) => i.is_primary()) ?? imgs[0];
      const w = im.get_width(), h = im.get_height();
      const data = new ImageData(w, h, input.p3 ? { colorSpace: "display-p3" } : void 0);
      const ok = await new Promise((res) => im.display(data, res));
      if (!ok) throw new Error("HEIC decode failed");
      for (const i of imgs) try {
        i.free();
      } catch {
      }
      imgs.length = 0;
      const big = Math.max(...input.sizes);
      const k = Math.min(1, big * 1.5 / Math.max(w, h));
      const bmp = await createImageBitmap(data, k < 1 ? { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: "high" } : {});
      try {
        return await encodeSizes(bmp, input.sizes, input.p3);
      } finally {
        bmp.close();
      }
    } finally {
      for (const i of imgs) try {
        i.free();
      } catch {
      }
      try {
        if (dec.decoder) l.heif_context_free(dec.decoder);
        dec.decoder = null;
      } catch {
      }
    }
  }
  self.onmessage = async (e) => {
    const { id, input } = e.data;
    try {
      self.postMessage({ id, result: await decodeHeic(input) });
    } catch (err) {
      self.postMessage({ id, error: String(err?.message ?? err) });
    }
  };
  self.postMessage({ ready: true });
})();
