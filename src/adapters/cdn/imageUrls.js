// src/adapters/cdn/imageUrls.js
// Image URL helpers (moved verbatim from App.jsx): CDN URL assembly, plus the list
// helpers used to decide when to re-warm the service-worker image cache.

export function uniqueSorted(arr) {
  return Array.from(new Set(arr)).sort();
}

export function hashList(urls) {
  // tiny DJB2 string hash
  let h = 5381;
  for (let i = 0; i < urls.length; i++) {
    const s = urls[i];
    for (let j = 0; j < s.length; j++) {
      h = ((h << 5) + h) ^ s.charCodeAt(j);
    }
  }
  // stringify as base36 so it's short
  return (h >>> 0).toString(36);
}

// Add this helper at the top of App.jsx or in a separate utils file
// Replace the buildFullImageUrl function with this improved version:
// Normalizes a CDN base + image path so the map segment appears exactly once
export function buildFullImageUrl(imageUrl, cdnBaseUrl, mapName) {
  // 1) keep data URLs as-is
  if (!imageUrl || imageUrl.startsWith('data:')) return imageUrl;

  // 2) absolute URLs: return as-is
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl;

  if (!cdnBaseUrl) return imageUrl;

  // Normalize pieces
  const baseNoTrail = cdnBaseUrl.replace(/\/+$/, '');   // remove trailing slash(es)
  let pathNoLead   = imageUrl.replace(/^\/+/, '');      // remove leading slash(es)

  // Detect both encoded and decoded mapName at the beginning of the path
  // No map name: use the same folder the image loader uses (buildCdnUrl), not an
  // empty segment, which produced "<base>//<file>".
  const mapNameDecoded = mapName || 'default_map';
  const mapNameEncoded = encodeURIComponent(mapNameDecoded);

  const startsWithDecoded = pathNoLead.startsWith(mapNameDecoded + '/');
  const startsWithEncoded = pathNoLead.startsWith(mapNameEncoded + '/');

  // If the path already starts with the map name (decoded or encoded), strip it once
  if (startsWithDecoded) {
    pathNoLead = pathNoLead.slice((mapNameDecoded + '/').length);
  } else if (startsWithEncoded) {
    pathNoLead = pathNoLead.slice((mapNameEncoded + '/').length);
  }

  // Now ensure the base ends with exactly one map segment.
  // If base already ends with the map name (encoded or decoded), keep it;
  // otherwise append the ENCODED map name (safe for URLs).
  const baseEndsWithDecoded = baseNoTrail.endsWith('/' + mapNameDecoded);
  const baseEndsWithEncoded = baseNoTrail.endsWith('/' + mapNameEncoded);

  const baseWithMap = (baseEndsWithDecoded || baseEndsWithEncoded)
    ? baseNoTrail
    : `${baseNoTrail}/${mapNameEncoded}`;

  // Join
  return `${baseWithMap}/${pathNoLead}`;
}
