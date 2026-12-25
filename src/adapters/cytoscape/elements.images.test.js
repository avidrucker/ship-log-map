// src/adapters/cytoscape/elements.images.test.js
// Which image each node's entry shows when elements are built (GitHub #43).
// This decides what every user sees: a cached thumbnail, the map's placeholder while an
// image loads, the built-in test icon, or an image that is already a data URL.
import { describe, test, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { buildElementsFromDomain } from './elements.js';
import { imageCache } from '../cdn/imageLoader.js';
import { buildCdnUrl } from '../cdn/cdnMapLoader.js';
import { pendingImageLoads } from './adapterState.js';
import { TEST_ICON_SVG } from '../../shared/testAssets.js';

const CDN = 'https://cdn.example.test/maps';
const PLACEHOLDER = 'data:image/svg+xml;base64,UExBQ0VIT0xERVI=';
const THUMB = 'data:image/webp;base64,VEhVTUI=';
const DATA_URL = 'data:image/png;base64,QUxSRUFEWQ==';

let mapCounter = 0;
let fetchCalls;
let realFetch;

/** A fresh map name per test, so the module-level caches don't leak between tests. */
function graphWith(nodes, { mapName = `m${++mapCounter}`, cdnBaseUrl = CDN } = {}) {
  return { mapName, cdnBaseUrl, notes: {}, edges: [], nodes: nodes.map((n, i) => ({ id: `N${i}`, title: `N${i}`, x: i * 100, y: 0, ...n })) };
}
const entryImage = (els, id = 'N0') => els.find(e => e.data.id === `${id}__entry`).data.imageUrl;

beforeEach(() => {
  fetchCalls = [];
  realFetch = global.fetch;
  // Every request fails (404) unless a test says otherwise: no real network in unit tests.
  global.fetch = jest.fn(async (url) => { fetchCalls.push(String(url)); return { ok: false, status: 404, statusText: 'Not Found', headers: { get: () => null } }; });
});
afterEach(() => { global.fetch = realFetch; });

const settle = () => new Promise(r => setTimeout(r, 0));

describe('buildElementsFromDomain: image shown for each node', () => {
  test('no image or "unspecified" shows the built-in test icon when the map has no placeholder', () => {
    const els = buildElementsFromDomain(graphWith([{}, { imageUrl: 'unspecified' }]), { mode: 'editing' });
    expect([entryImage(els, 'N0'), entryImage(els, 'N1')]).toEqual([TEST_ICON_SVG, TEST_ICON_SVG]);
  });

  test('"unspecified" shows the map\u2019s placeholder when one is cached; a missing image stays the test icon', () => {
    // A missing imageUrl becomes the test icon earlier, in deserializeGraph (graphOps.js),
    // so only "unspecified" (what map normalization writes) reaches the placeholder.
    const g = graphWith([{ imageUrl: 'unspecified' }, {}]);
    imageCache.set(`__default_placeholder__:${g.mapName}`, PLACEHOLDER);
    const els = buildElementsFromDomain(g, { mode: 'editing' });
    expect([entryImage(els, 'N0'), entryImage(els, 'N1')]).toEqual([PLACEHOLDER, TEST_ICON_SVG]);
  });

  test('an uncached file shows the map\u2019s placeholder while it is not loaded', () => {
    const g = graphWith([{ imageUrl: 'p.png' }]);
    imageCache.set(`__default_placeholder__:${g.mapName}`, PLACEHOLDER);
    expect(entryImage(buildElementsFromDomain(g, { mode: 'editing' }))).toBe(PLACEHOLDER);
    expect(entryImage(buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true }))).toBe(PLACEHOLDER);
  });

  test('an image that is already a data URL is used as-is, and the test icon stays the test icon', () => {
    const els = buildElementsFromDomain(graphWith([{ imageUrl: DATA_URL }, { imageUrl: TEST_ICON_SVG }]), { mode: 'editing' });
    expect([entryImage(els, 'N0'), entryImage(els, 'N1')]).toEqual([DATA_URL, TEST_ICON_SVG]);
  });

  test('a file name with a cached thumbnail shows the thumbnail; originalImageUrl keeps the file name', () => {
    const g = graphWith([{ imageUrl: 'a.png' }]);
    imageCache.set(`${g.mapName}:a.png`, THUMB);
    const entry = buildElementsFromDomain(g, { mode: 'editing' }).find(e => e.data.id === 'N0__entry');
    expect(entry.data.imageUrl).toBe(THUMB);
    expect(entry.data.originalImageUrl).toBe('a.png');
  });

  test('a cached thumbnail of another map is not used', () => {
    const g = graphWith([{ imageUrl: 'a.png' }]);
    imageCache.set(`some-other-map:a.png`, THUMB);
    expect(entryImage(buildElementsFromDomain(g, { mode: 'editing' }))).toBe(TEST_ICON_SVG);
  });

  test('without forceImageLoad, an uncached file shows the placeholder and nothing is fetched for it', () => {
    const g = graphWith([{ imageUrl: 'b.png' }]);
    const els = buildElementsFromDomain(g, { mode: 'editing' });
    expect(entryImage(els)).toBe(TEST_ICON_SVG);
    expect(fetchCalls.filter(u => u.includes('b.png'))).toEqual([]);
  });

  test("with forceImageLoad, an uncached file shows the placeholder and is fetched once from the map's CDN folder", async () => {
    const g = graphWith([{ imageUrl: 'b.png' }]);
    global.fetch = jest.fn((url) => { fetchCalls.push(String(url)); return new Promise(() => {}); }); // stays pending
    const opts = { mode: 'editing', forceImageLoad: true };
    expect(entryImage(buildElementsFromDomain(g, opts))).toBe(TEST_ICON_SVG);
    buildElementsFromDomain(g, opts); // a second build while the first load is pending
    await settle();
    expect(fetchCalls.filter(u => u.includes('b.png'))).toEqual([buildCdnUrl(CDN, g.mapName, 'b.png')]);
  });

  test('when the forced load finishes, onImageLoaded gets the entry id ("<id>__entry") and the pending mark is cleared', async () => {
    const g = graphWith([{ imageUrl: 'c.png' }]);
    const onImageLoaded = jest.fn();
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, onImageLoaded });
    expect(pendingImageLoads.has(`${g.mapName}:c.png`)).toBe(true);
    for (let i = 0; i < 20 && !onImageLoaded.mock.calls.length; i++) await settle();
    expect(onImageLoaded).toHaveBeenCalledTimes(1);
    expect(onImageLoaded.mock.calls[0][0]).toBe('N0__entry');
    expect(typeof onImageLoaded.mock.calls[0][1]).toBe('string');
    expect(pendingImageLoads.has(`${g.mapName}:c.png`)).toBe(false);
  });

  test('with forceImageLoad but no CDN base URL, nothing is fetched', async () => {
    const g = graphWith([{ imageUrl: 'd.png' }], { cdnBaseUrl: '' });
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, cdnBaseUrlOverride: '' });
    await settle();
    expect(fetchCalls.filter(u => u.includes('d.png'))).toEqual([]);
  });

  test('"unspecified" is never fetched, even with forceImageLoad', async () => {
    const g = graphWith([{ imageUrl: 'unspecified' }]);
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true });
    await settle();
    expect(fetchCalls.filter(u => u.includes('unspecified'))).toEqual([]);
  });

  test('two builds while a forced load is pending report the loaded image once', async () => {
    const g = graphWith([{ imageUrl: 'e.png' }]);
    const onImageLoaded = jest.fn();
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, onImageLoaded });
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, onImageLoaded });
    for (let i = 0; i < 20 && !onImageLoaded.mock.calls.length; i++) await settle();
    await settle();
    expect(onImageLoaded).toHaveBeenCalledTimes(1);
  });

  test('without a CDN base URL a forced load reports nothing (the node keeps its placeholder)', async () => {
    const g = graphWith([{ imageUrl: 'f.png' }], { cdnBaseUrl: '' });
    const onImageLoaded = jest.fn();
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, cdnBaseUrlOverride: '', onImageLoaded });
    for (let i = 0; i < 5; i++) await settle();
    expect(onImageLoaded).not.toHaveBeenCalled();
  });

  test('cdnBaseUrlOverride wins over the map\u2019s own cdnBaseUrl', async () => {
    const g = graphWith([{ imageUrl: 'g.png' }], { cdnBaseUrl: 'https://old.example.test/maps' });
    global.fetch = jest.fn((url) => { fetchCalls.push(String(url)); return new Promise(() => {}); });
    buildElementsFromDomain(g, { mode: 'editing', forceImageLoad: true, cdnBaseUrlOverride: CDN });
    await settle();
    expect(fetchCalls.filter(u => u.includes('g.png'))).toEqual([buildCdnUrl(CDN, g.mapName, 'g.png')]);
  });

  test("building elements starts loading the map's placeholder (default_image.svg) from its CDN folder", async () => {
    const g = graphWith([{ imageUrl: 'unspecified' }]);
    buildElementsFromDomain(g, { mode: 'editing' });
    await settle();
    expect(fetchCalls).toContain(buildCdnUrl(CDN, g.mapName, 'default_image.svg'));
  });
});
