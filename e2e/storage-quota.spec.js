// e2e/storage-quota.spec.js
// localStorage is shared by the map autosave and the image thumbnail cache
// (`shipLogImageCache`), which grows with every map the user opens. These tests check
// that an edit still survives a reload when that cache has filled the origin's quota.
import { test, expect } from '@playwright/test';
import { openApp, importMap, graph, button, waitForGraph, expectStored } from './helpers/app.js';

const IMAGE_CACHE_KEY = 'shipLogImageCache';

/**
 * Fill localStorage via the image-cache key until only `headroom` characters are left.
 * Entries look like real cache entries (thumbnail data URLs keyed by image URL).
 * Returns the number of characters stored in the cache.
 */
async function fillImageCache(page, headroom) {
  return page.evaluate(({ key, headroom }) => {
    localStorage.removeItem(key);
    const fits = (n) => {
      try { localStorage.setItem('__probe__', 'x'.repeat(n)); return true; }
      catch { return false; } finally { localStorage.removeItem('__probe__'); }
    };
    // Binary-search the free space, in characters.
    let lo = 0, hi = 20_000_000;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
    const budget = lo - headroom;
    const entry = 'data:image/webp;base64,' + 'A'.repeat(9_000);
    const cache = {};
    let i = 0;
    const overhead = 2; // {}
    let size = overhead;
    for (;;) {
      const k = `https://example.invalid/old-map/img${i}.png`;
      const add = JSON.stringify(k).length + JSON.stringify(entry).length + 2;
      if (size + add > budget) break;
      cache[k] = entry; size += add; i++;
    }
    const pad = budget - size - 60;
    if (pad > 0) cache['https://example.invalid/pad'] = 'P'.repeat(pad);
    localStorage.setItem(key, JSON.stringify(cache));
    return localStorage.getItem(key).length;
  }, { key: IMAGE_CACHE_KEY, headroom });
}

async function addNodeAndReload(page) {
  await button(page, 'Add New Node').click();
  await expect.poll(() => graph(page).then(g => g.nodes.length)).toBe(4);
  await page.waitForTimeout(1500); // autosave debounce is 500 ms
  await page.reload();
  await waitForGraph(page, 3);
  await page.waitForTimeout(500);
  return (await graph(page)).nodes.length;
}

test.describe('map autosave when localStorage is nearly full', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page);
    await expectStored(page, s => s.nodes.length === 3);
  });

  test('control: with free space, an added node survives a reload', async ({ page }) => {
    expect(await addNodeAndReload(page)).toBe(4);
  });

  test('with the image cache filling the quota, an added node survives a reload', async ({ page }) => {
    const filled = await fillImageCache(page, 50);
    expect(filled).toBeGreaterThan(1_000_000); // precondition: the cache really fills storage
    await page.reload(); // the app hydrates the big cache, as after visiting many maps
    await waitForGraph(page, 3);
    expect(await addNodeAndReload(page)).toBe(4);
    // Non-vacuity: the cache cannot still hold the filler, or there would have been no room.
    const left = await page.evaluate((k) => (localStorage.getItem(k) || '').length, IMAGE_CACHE_KEY);
    expect(left).toBeLessThan(filled);
  });
});
