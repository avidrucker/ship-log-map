// e2e/background-loading.spec.js
// How each of the three map-load paths treats the map's background image
// ("Include in Export" = bgImage.included). A fake CDN serves a 1x1 PNG so image
// requests can be counted; the resulting background state is read from localStorage.
/* global Buffer */
import { test, expect } from '@playwright/test';
import { openApp, importMap, waitForGraph, FIXTURE, BASE_URL } from './helpers/app.js';

const CDN = 'https://cdn.example.test/maps';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const bg = (included) => ({ included, imageUrl: 'underlay.png', visible: true, x: 0, y: 0, scale: 100, opacity: 100 });
const mapWith = (bgImage, cdnBaseUrl = CDN) => ({ ...FIXTURE, cdnBaseUrl, bgImage });

async function fakeCdn(page, mapJson) {
  const imageRequests = [];
  await page.route(`${CDN}/**`, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('.json')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mapJson) });
    imageRequests.push(path);
    return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  return imageRequests;
}

const storedBg = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('shipLogBgImage') || 'null'));
const underlayRequests = (reqs) => reqs.filter(p => p.endsWith('/underlay.png'));

async function expectLoaded(page, reqs) {
  await expect.poll(async () => (await storedBg(page))?.included).toBe(true);
  expect((await storedBg(page)).imageUrl).toMatch(/^data:image\/webp/);
  expect(underlayRequests(reqs)).toHaveLength(1);
}

async function expectNotLoaded(page, reqs) {
  await page.waitForTimeout(1500); // give a wrongly-started fetch time to land
  const s = await storedBg(page);
  expect(s?.included ?? false).toBe(false);
  expect(s?.imageUrl ?? '').not.toMatch(/^data:/);
  expect(underlayRequests(reqs)).toHaveLength(0);
}

test.describe('file import (Load JSON)', () => {
  test('control: an included background is fetched and shown', async ({ page }) => {
    const reqs = await fakeCdn(page, {});
    await openApp(page);
    await importMap(page, mapWith(bg(true)));
    await expectLoaded(page, reqs);
  });

  test('an excluded background is not fetched (CDN set)', async ({ page }) => {
    // KNOWN BUG: file import's policy is bgLoadWhen 'urlOnly' (ignores Include in Export).
    // Remove test.fail() when LOAD_POLICIES.file uses 'includedAndUrl'.
    test.fail();
    const reqs = await fakeCdn(page, {});
    await openApp(page);
    await importMap(page, mapWith(bg(false)));
    await expectNotLoaded(page, reqs);
  });

  test('an excluded background does not become the "image not found" placeholder (no CDN)', async ({ page }) => {
    // KNOWN BUG: file import's policy is bgLoadWhen 'urlOnly' (ignores Include in Export).
    // Remove test.fail() when LOAD_POLICIES.file uses 'includedAndUrl'.
    test.fail();
    const reqs = await fakeCdn(page, {});
    await openApp(page);
    await importMap(page, mapWith(bg(false), ''));
    await expectNotLoaded(page, reqs);
  });
});

test.describe('?map= link', () => {
  for (const [label, included] of [['an included background is fetched', true], ['an excluded background is not fetched', false]]) {
    test(label, async ({ page }) => {
      const reqs = await fakeCdn(page, mapWith(bg(included)));
      await openApp(page, `?map=${encodeURIComponent(`${CDN}/regression_fixture.json`)}&canedit=true`);
      await waitForGraph(page, 3);
      if (included) await expectLoaded(page, reqs); else await expectNotLoaded(page, reqs);
    });
  }
});

test.describe('CDN button (Reload map and state from CDN)', () => {
  for (const [label, included] of [['an included background is fetched', true], ['an excluded background is not fetched', false]]) {
    test(label, async ({ page }) => {
      const reqs = await fakeCdn(page, mapWith(bg(included)));
      await openApp(page);
      await importMap(page, mapWith(bg(false)));   // sets the CDN base URL so the button appears
      reqs.length = 0;
      await page.locator('button[title="Reload map and state from CDN"]').click();
      if (included) await expectLoaded(page, reqs); else await expectNotLoaded(page, reqs);
    });
  }
});

test('BASE_URL sanity', () => expect(BASE_URL).toContain('/ship-log-map/'));
