// src/ui/hooks/useImageCacheWarmup.js
// Sends the map's full image URLs to the service worker once per image set (and again
// when the set changes), after any CDN load has finished and while online.
// Moved verbatim from App.jsx.
import { useEffect, useMemo, useRef } from 'react';
import { cacheGraphImages } from '../../adapters/browser/serviceWorker';
import { uniqueSorted, hashList, buildFullImageUrl } from '../../adapters/cdn/imageUrls.js';
import { loadImageListHash, saveImageListHash } from '../../adapters/storage/viewStateStore.js';

export function useImageCacheWarmup({ nodes, cdnBaseUrl, mapName, isLoadingFromCDN }) {
  const graphData = { nodes }; // the moved code reads graphData.nodes
  // Memoized full image URL list — only rebuilds when imageUrl values (or CDN settings) change,
  // not on position/title edits. nodeIdsKey is a cheap proxy: if no nodes were added/removed
  // and no imageUrls changed, this won't recompute.
  const imageUrlsKey = useMemo(
    () => graphData.nodes.map(n => n.imageUrl ?? '').join('|'),
    [graphData.nodes]
  );
  const graphImageUrls = useMemo(() => {
    const raw = graphData.nodes.map(n => n.imageUrl).filter(u => u && u !== 'unspecified');
    return uniqueSorted(raw.map(u => buildFullImageUrl(u, cdnBaseUrl, mapName)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrlsKey, cdnBaseUrl, mapName]);

// Warm the SW image cache ONCE per image set (and when it changes).
// Fires only when: SW is available, CDN load is done, we're online, and the URL list changed.
const didWarmRef = useRef(false);
useEffect(() => {
  if (!('serviceWorker' in navigator)) return;
  if (isLoadingFromCDN) return; // wait until CDN load completes
  const full = graphImageUrls;
  if (full.length === 0) return;
  const hash = hashList(full);
  const prev = loadImageListHash(mapName);
  // Only warm if new set or first time this session
  if (prev === hash && didWarmRef.current) return;
  // If offline, retry once we're online
  const doWarm = () => {
    cacheGraphImages(full);               // handles SW-ready & controller internally
    saveImageListHash(mapName, hash);     // remember this set
    didWarmRef.current = true;
  };
  if (navigator.onLine) {
    doWarm();
  } else {
    const once = () => { window.removeEventListener('online', once); doWarm(); };
    window.addEventListener('online', once, { once: true });
  }
}, [isLoadingFromCDN, graphImageUrls, mapName]);
}
