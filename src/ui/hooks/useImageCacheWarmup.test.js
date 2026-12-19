// src/ui/hooks/useImageCacheWarmup.test.js
// The hook asks the service worker to cache the map's images once per image set.
import { jest } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';
import { useImageCacheWarmup } from './useImageCacheWarmup.js';

const nodesA = [{ id: 'A', imageUrl: 'a.png' }, { id: 'B', imageUrl: 'unspecified' }, { id: 'C', imageUrl: 'a.png' }];
const nodesB = [{ id: 'A', imageUrl: 'b.png' }];
const base = { cdnBaseUrl: 'https://cdn/maps', mapName: 'Gaia Yoga', isLoadingFromCDN: false };

let posted;
function installFakeServiceWorker() {
  posted = [];
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller: { postMessage: (msg) => posted.push(msg) },
      ready: Promise.resolve(),
      addEventListener() {}, removeEventListener() {},
    },
  });
}
const setOnline = (v) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v });

beforeEach(() => { localStorage.clear(); installFakeServiceWorker(); setOnline(true); });
afterEach(() => { delete navigator.serviceWorker; setOnline(true); jest.restoreAllMocks(); });

const urlsPosted = () => posted.filter(m => m.type === 'CACHE_IMAGES').map(m => m.urls);

test('control: without a service worker nothing is sent or saved', () => {
  delete navigator.serviceWorker;
  renderHook(() => useImageCacheWarmup({ ...base, nodes: nodesA }));
  expect(localStorage.length).toBe(0);
});

test('sends the unique full image URLs once and remembers the set', () => {
  renderHook(() => useImageCacheWarmup({ ...base, nodes: nodesA }));
  expect(urlsPosted()).toEqual([['https://cdn/maps/Gaia%20Yoga/a.png']]);
  expect(localStorage.getItem('shipLog:imageListHash:Gaia Yoga')).toBeTruthy();
});

test('re-rendering with the same images sends nothing new; a new image set is sent', () => {
  const { rerender } = renderHook((p) => useImageCacheWarmup(p), { initialProps: { ...base, nodes: nodesA } });
  rerender({ ...base, nodes: [...nodesA] });
  expect(urlsPosted()).toHaveLength(1);
  rerender({ ...base, nodes: nodesB });
  expect(urlsPosted()).toEqual([['https://cdn/maps/Gaia%20Yoga/a.png'], ['https://cdn/maps/Gaia%20Yoga/b.png']]);
});

test('waits until the CDN load has finished', () => {
  const { rerender } = renderHook((p) => useImageCacheWarmup(p), { initialProps: { ...base, nodes: nodesA, isLoadingFromCDN: true } });
  expect(urlsPosted()).toHaveLength(0);
  rerender({ ...base, nodes: nodesA, isLoadingFromCDN: false });
  expect(urlsPosted()).toHaveLength(1);
});

test('when offline, sends after the browser comes back online', () => {
  setOnline(false);
  renderHook(() => useImageCacheWarmup({ ...base, nodes: nodesA }));
  expect(urlsPosted()).toHaveLength(0);
  act(() => { window.dispatchEvent(new Event('online')); });
  expect(urlsPosted()).toHaveLength(1);
});

test('maps with no images send nothing', () => {
  renderHook(() => useImageCacheWarmup({ ...base, nodes: [{ id: 'A', imageUrl: 'unspecified' }] }));
  expect(urlsPosted()).toHaveLength(0);
});
