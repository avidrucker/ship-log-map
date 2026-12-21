// e2e/thumbnails.spec.js
// Node images loaded from a map's CDN are cropped to a square, shrunk to a thumbnail
// and cached as WebP data URLs. These tests check that the thumbnail work runs in a
// Web Worker (so the first load of an image-heavy map doesn't block the main thread)
// and that its output matches the main-thread implementation byte for byte. The map's
// background image is transcoded to WebP by the same worker; it gets the same checks.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_URL, graph } from './helpers/app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CDN = 'https://cdn.example.test/Thumbs';
const IMAGES = {
  'wide.jpeg': { file: 'thumb-wide.jpeg', type: 'image/jpeg' },
  'tall.png': { file: 'thumb-tall.png', type: 'image/png' },
};
const MAP = {
  mapName: 'Thumbs', cdnBaseUrl: CDN, mode: 'editing', orientation: 0, compassVisible: true,
  bgImage: { included: true, imageUrl: 'wide.jpeg', x: 0, y: 0, scale: 100, opacity: 50, visible: true },
  nodes: [
    { id: 'Wide', title: 'Wide', x: 0, y: 0, size: 'regular', color: 'gray', imageUrl: 'wide.jpeg' },
    { id: 'Tall', title: 'Tall', x: 300, y: 0, size: 'regular', color: 'gray', imageUrl: 'tall.png' },
  ],
  edges: [], notes: {},
};

async function routeCdn(page) {
  await page.route(`${CDN}/**`, (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop());
    if (name === 'map.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAP), headers: { 'access-control-allow-origin': '*' } });
    const img = IMAGES[name];
    if (!img) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: img.type, body: fs.readFileSync(path.join(here, 'fixtures', img.file)), headers: { 'access-control-allow-origin': '*' } });
  });
}

async function cachedThumbs(page) {
  return page.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('shipLogImageCache') || '{}');
    return Object.fromEntries(Object.entries(c).filter(([k, v]) => k.startsWith('Thumbs:') && typeof v === 'string'));
  });
}

async function loadThumbMap(page) {
  const workers = [];
  page.on('worker', (w) => workers.push(w.url()));
  await routeCdn(page);
  await page.goto(BASE_URL);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE_URL}?map=${encodeURIComponent(`${CDN}/map.json`)}&canedit=true`);
  await expect.poll(() => graph(page).then(g => g.nodes.join(',')), { timeout: 15000 }).toBe('Tall,Wide');
  await expect.poll(() => cachedThumbs(page).then(t => Object.keys(t).length), { timeout: 15000 }).toBe(2);
  return workers;
}

test.describe('CDN image thumbnails', () => {
  test('control: both images are cached as square WebP thumbnails', async ({ page }) => {
    await loadThumbMap(page);
    const thumbs = await cachedThumbs(page);
    for (const v of Object.values(thumbs)) expect(v.startsWith('data:image/webp;base64,')).toBe(true);
    const dims = await page.evaluate(async (urls) => Promise.all(urls.map(u => new Promise(res => {
      const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.src = u;
    }))), Object.values(thumbs));
    expect(dims).toEqual([[100, 100], [100, 100]]);
  });

  test('thumbnails are generated in a Web Worker', async ({ page }) => {
    const workers = await loadThumbMap(page);
    expect(workers.some(u => /imageWorker/.test(u))).toBe(true);
  });

  test('worker output equals the main-thread implementation', async ({ page }) => {
    await loadThumbMap(page);
    const thumbs = await cachedThumbs(page);
    const reference = await page.evaluate(async ({ cdn, names }) => {
      const { blobToThumbnailDataUrl } = await import('/ship-log-map/src/adapters/images/imageProcessing.js');
      const out = {};
      for (const n of names) {
        const blob = await (await fetch(`${cdn}/${n}`)).blob();
        out[n] = await blobToThumbnailDataUrl(blob, 100, 'image/webp', 0.85);
      }
      return out;
    }, { cdn: CDN, names: Object.keys(IMAGES) });
    for (const [name, ref] of Object.entries(reference)) {
      const key = Object.keys(thumbs).find(k => k.endsWith(name));
      expect(key, `cache key for ${name}`).toBeTruthy();
      expect(thumbs[key]).toBe(ref);
    }
  });
});

test('background image: transcoded in the worker, equal to the main-thread implementation', async ({ page }) => {
  const workers = await loadThumbMap(page);
  expect(workers.some(u => /imageWorker/.test(u))).toBe(true);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('shipLogBgImage') || '{}').imageUrl || ''), { timeout: 15000 })
    .toMatch(/^data:image\/webp;base64,/);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('shipLogBgImage')).imageUrl);
  const reference = await page.evaluate(async (url) => {
    const { blobToDataUrl, dataUrlOrBlobToWebpDataUrl } = await import('/ship-log-map/src/adapters/images/imageProcessing.js');
    const raw = await blobToDataUrl(await (await fetch(url)).blob());
    return dataUrlOrBlobToWebpDataUrl(raw, 2048, 0.82);
  }, `${CDN}/wide.jpeg`);
  expect(stored).toBe(reference);
});
