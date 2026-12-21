// src/adapters/images/imageWorker.js
// Web Worker for image work that used to block the main thread on a map's first load.
// Each op repeats the steps of its main-thread twin in imageProcessing.js on
// OffscreenCanvas, so the output is byte-identical (checked by e2e/thumbnails.spec.js):
//   'thumbnail' ↔ blobToThumbnailDataUrl: draw the centered square, then draw that
//                 canvas scaled to size×size, encode.
//   'webp'      ↔ dataUrlOrBlobToWebpDataUrl: draw scaled so the longer side is at
//                 most maxDim (never upscaled), encode as WebP.
/* global FileReaderSync */

async function toBlob(src) {
  return typeof src === 'string' ? (await fetch(src)).blob() : src;
}

async function encode(canvas, type, quality) {
  const out = await canvas.convertToBlob({ type, quality });
  return new FileReaderSync().readAsDataURL(out);
}

async function thumbnail({ blob, size, mime, quality }) {
  const bmp = await createImageBitmap(blob);
  try {
    const side = Math.min(bmp.width, bmp.height);
    const square = new OffscreenCanvas(side, side);
    square.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, side, side);
    const out = new OffscreenCanvas(size, size);
    out.getContext('2d').drawImage(square, 0, 0, size, size);
    return await encode(out, mime, quality);
  } finally {
    bmp.close();
  }
}

async function webp({ src, maxDim, quality }) {
  const bmp = await createImageBitmap(await toBlob(src));
  try {
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
    return await encode(canvas, 'image/webp', quality);
  } finally {
    bmp.close();
  }
}

const OPS = { thumbnail, webp };

self.onmessage = async ({ data }) => {
  const { id, op, args } = data;
  try {
    const fn = OPS[op];
    if (!fn) throw new Error(`unknown op ${op}`);
    self.postMessage({ id, ok: true, dataUrl: await fn(args) });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e?.message || e) });
  }
};
