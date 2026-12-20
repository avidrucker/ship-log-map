// src/adapters/images/renderUrls.js
// Short URLs for Cytoscape to render long data: URLs.
//
// Why: Cytoscape hashes the string value of every style property whenever an
// element's style updates, including on every frame of a style transition. Node
// thumbnails are ~9 KB data URLs and the background image is ~550 KB, so each
// style update hashed kilobytes of text (measured: ~4.7 ms per frame of a node
// resize transition on Gaia Yoga). A blob: URL for the same bytes is ~60 chars.
//
// Element data keeps the original data URL (export, persistence and debug tools
// read it); only the stylesheet maps it through toRenderUrl.

const MIN_LENGTH = 1024; // shorter strings hash cheaply; not worth a Blob
const renderUrls = new Map(); // data URL → blob URL (one Blob per distinct image)

function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('malformed data URL');
  const meta = dataUrl.slice(5, comma); // after "data:"
  const payload = dataUrl.slice(comma + 1);
  const parts = meta.split(';');
  const type = parts[0] || 'text/plain';
  if (parts.includes('base64')) {
    const bin = atob(payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  return new Blob([decodeURIComponent(payload)], { type });
}

/**
 * Returns a short blob: URL for a long data: URL, or the input unchanged when it is
 * not a long data URL or the environment has no URL.createObjectURL.
 * The same data URL always maps to the same blob URL. Blob URLs are never revoked:
 * one per distinct image, for the page's lifetime.
 */
export function toRenderUrl(url) {
  if (typeof url !== 'string' || url.length < MIN_LENGTH || !url.startsWith('data:')) return url;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') return url;
  const cached = renderUrls.get(url);
  if (cached) return cached;
  let out;
  try {
    out = URL.createObjectURL(dataUrlToBlob(url));
  } catch {
    return url;
  }
  renderUrls.set(url, out);
  return out;
}

/** Test hook: forget all mappings (does not revoke). */
export function __resetRenderUrls() { renderUrls.clear(); }
