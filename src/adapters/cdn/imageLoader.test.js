// src/utils/imageLoader.test.js
// loadImageWithFallback: short-circuits, URL fallback order, cache-mode retry,
// jsDelivr ⇄ raw.githubusercontent alternates, in-flight de-duplication, cache use.
// (Full-size path only: the thumbnail path needs <canvas>, which jsdom lacks; it is
// covered end-to-end by the Playwright suites.)
import { jest } from '@jest/globals';
import { loadImageWithFallback, imageCache, clearAllImageCaches } from './imageLoader.js';

const ok = (body = 'img') => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => 'image/png' }, blob: async () => new Blob([body], { type: 'image/png' }) });
const notFound = () => ({ ok: false, status: 404, statusText: 'Not Found', headers: { get: () => 'text/html' } });
const FULL = { fullSize: true };

beforeEach(() => { clearAllImageCaches(); jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { delete global.fetch; jest.restoreAllMocks(); });

test('no path → "image not found" SVG, no fetch', async () => {
  global.fetch = jest.fn();
  const out = await loadImageWithFallback('', 'm', 'https://cdn');
  expect(out).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('data: URLs are returned unchanged, no fetch', async () => {
  global.fetch = jest.fn();
  expect(await loadImageWithFallback('data:image/png;base64,AA', 'm', 'https://cdn')).toBe('data:image/png;base64,AA');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('no CDN base URL → not-found SVG, no fetch', async () => {
  global.fetch = jest.fn();
  expect(await loadImageWithFallback('a.png', 'm', '')).toMatch(/^data:image\/svg/);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('success on the primary URL with the force-cache mode', async () => {
  global.fetch = jest.fn().mockResolvedValue(ok('hello'));
  const out = await loadImageWithFallback('a b.png', 'Gaia Yoga', 'https://cdn.x/maps', FULL);
  expect(out).toMatch(/^data:image\/png;base64,/);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('https://cdn.x/maps/Gaia%20Yoga/a%20b.png', { cache: 'force-cache' });
});

test('retries with no-cache, then tries the jsDelivr alternate for raw.githubusercontent', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce(notFound()).mockResolvedValueOnce(notFound()).mockResolvedValueOnce(ok());
  const out = await loadImageWithFallback('a.png', 'm', 'https://raw.githubusercontent.com/u/r/main', FULL);
  expect(out).toMatch(/^data:image\/png/);
  expect(global.fetch.mock.calls).toEqual([
    ['https://raw.githubusercontent.com/u/r/main/m/a.png', { cache: 'force-cache' }],
    ['https://raw.githubusercontent.com/u/r/main/m/a.png', { cache: 'no-cache' }],
    ['https://cdn.jsdelivr.net/gh/u/r@main/m/a.png', { cache: 'force-cache' }],
  ]);
});

test('every attempt failing (incl. network errors) → not-found SVG', async () => {
  global.fetch = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(notFound());
  const out = await loadImageWithFallback('a.png', 'm', 'https://cdn.x', FULL);
  expect(out).toMatch(/^data:image\/svg/);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('concurrent requests for the same image share one fetch', async () => {
  let resolve;
  global.fetch = jest.fn().mockReturnValue(new Promise(r => { resolve = r; }));
  const a = loadImageWithFallback('a.png', 'm', 'https://cdn.x', FULL);
  const b = loadImageWithFallback('a.png', 'm', 'https://cdn.x', FULL);
  resolve(ok());
  const [ra, rb] = await Promise.all([a, b]);
  expect(ra).toBe(rb);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('thumbnail requests use the cache; full-size requests bypass it', async () => {
  imageCache.set('m:a.png', 'data:image/webp;base64,CACHED');
  global.fetch = jest.fn().mockResolvedValue(ok());
  expect(await loadImageWithFallback('a.png', 'm', 'https://cdn.x')).toBe('data:image/webp;base64,CACHED');
  expect(global.fetch).not.toHaveBeenCalled();
  expect(await loadImageWithFallback('a.png', 'm', 'https://cdn.x', FULL)).toMatch(/^data:image\/png/);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
