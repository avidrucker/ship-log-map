// src/adapters/images/offThreadImages.js
// Image processing in a Web Worker when the browser supports it (Worker +
// OffscreenCanvas + createImageBitmap), else on the main thread.
//
// If the worker fails on one image, that image is redone on the main thread. If the
// worker cannot be created or crashes, the worker is not used again for the rest of
// the page's life.
import { blobToThumbnailDataUrl, dataUrlOrBlobToWebpDataUrl } from './imageProcessing.js';
import { printDebug } from '../../shared/debug.js';

function defaultCreateWorker() {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  // Vite needs these worker options to stay static; a Stryker mutant here stops the whole run.
  // Stryker disable next-line all
  return new Worker(new URL('./imageWorker.js', import.meta.url), { type: 'module' });
}

/**
 * @param {object} [deps]
 * @param {() => Worker|null} [deps.createWorker]  returns a worker, or null when unsupported
 * @param {object} [deps.fallbacks]  main-thread implementations: { thumbnail, webp }
 */
export function createImageWorkerClient({
  createWorker = defaultCreateWorker,
  fallbacks = { thumbnail: blobToThumbnailDataUrl, webp: dataUrlOrBlobToWebpDataUrl },
} = {}) {
  let worker = null;
  let disabled = false;
  let nextId = 1;
  const pending = new Map(); // id → { resolve, reject }

  function disable(reason) {
    disabled = true;
    printDebug(`🧵 [imageWorker] disabled: ${reason}`);
    if (worker) { try { worker.terminate(); } catch { /* ignore */ } }
    worker = null;
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  }

  function getWorker() {
    if (disabled) return null;
    if (worker) return worker;
    try {
      worker = createWorker();
    } catch (e) {
      disable(`construct failed: ${e?.message || e}`);
      return null;
    }
    if (!worker) { disabled = true; return null; }
    worker.onmessage = ({ data }) => {
      const p = pending.get(data?.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.ok) p.resolve(data.dataUrl); else p.reject(new Error(data.error));
    };
    worker.onerror = (e) => { e?.preventDefault?.(); disable(`worker error: ${e?.message || 'unknown'}`); };
    return worker;
  }

  async function run(op, args, fallback) {
    const w = getWorker();
    if (w) {
      try {
        return await new Promise((resolve, reject) => {
          const id = nextId++;
          pending.set(id, { resolve, reject });
          w.postMessage({ id, op, args });
        });
      } catch (e) {
        printDebug(`🧵 [imageWorker] ${op} failed, using main thread: ${e?.message || e}`);
      }
    }
    return fallback();
  }

  return {
    /** Square thumbnail data URL; same contract as blobToThumbnailDataUrl. */
    thumbnail(blob, size = 100, mime = 'image/webp', quality = 0.85) {
      return run('thumbnail', { blob, size, mime, quality }, () => fallbacks.thumbnail(blob, size, mime, quality));
    },
    /** WebP data URL clamped to maxDim; same contract as dataUrlOrBlobToWebpDataUrl. */
    webp(src, maxDim = 2048, quality = 0.82) {
      const usable = (typeof src === 'string' && src.startsWith('data:')) || (typeof Blob !== 'undefined' && src instanceof Blob);
      if (!usable) return fallbacks.webp(src, maxDim, quality); // pass-through cases stay identical
      return run('webp', { src, maxDim, quality }, () => fallbacks.webp(src, maxDim, quality));
    },
  };
}

const shared = createImageWorkerClient();
export const makeThumbnailDataUrl = (...a) => shared.thumbnail(...a);
export const toWebpDataUrl = (...a) => shared.webp(...a);
