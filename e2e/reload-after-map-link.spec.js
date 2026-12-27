// e2e/reload-after-map-link.spec.js — issue 51.
// Opening a ?map= link records "last loaded URL" at once, but the map itself is saved to
// localStorage on a 500 ms debounce. A reload (or crash) inside that window used to bring back
// the previous map, and the app never fetched the link's map again (the URL already matched).
import { test, expect } from '@playwright/test';
import { FIXTURE } from './helpers/app.js';

const CDN = 'https://cdn.example.test/maps';
const MAP = {
  ...FIXTURE, mapName: 'm51', cdnBaseUrl: CDN,
  nodes: FIXTURE.nodes.map((n, i) => ({ ...n, id: `R${i}`, title: `R${i}` })), edges: [], notes: {},
};
const WANT = MAP.nodes.map(n => n.id).sort();
const LINK = `http://localhost:5173/ship-log-map/?map=${encodeURIComponent(`${CDN}/m51.json`)}&canedit=true`;

async function serveMap(page) {
  const fetches = { n: 0 };
  await page.route(`${CDN}/**`, (r) => {
    if (!r.request().url().endsWith('.json')) return r.fulfill({ status: 404 });
    fetches.n++;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAP) });
  });
  return fetches;
}
const shownIds = (page) => page.evaluate(() =>
  document.getElementById('cy')?._cy?.nodes('.entry-parent').filter(n => !n.data('__warmup')).map(n => n.id()).sort() ?? []);
const storedIds = (page) => page.evaluate(() =>
  (JSON.parse(localStorage.getItem('ship_log_map_v1') || 'null')?.nodes || []).map(n => n.id).sort());
const lastLoaded = (page) => page.evaluate(() => localStorage.getItem('shipLogLastLoadedMapUrl'));

// Open the link and wait until the map is on screen.
async function openLink(page) {
  await page.goto(LINK);
  await expect.poll(() => shownIds(page), { timeout: 20000 }).toEqual(WANT);
}

test('reload right after a map link loads: the link\u2019s map is shown again', async ({ page }) => {
  const fetches = await serveMap(page);
  await openLink(page);
  const before = { url: await lastLoaded(page), stored: await storedIds(page) };
  await page.reload();
  await page.waitForTimeout(3000);
  expect({ before, after: await shownIds(page), fetches: fetches.n })
    .toEqual({ before: expect.objectContaining({ url: `${CDN}/m51.json` }), after: WANT, fetches: expect.any(Number) });
});

test('tab crash right after a map link loads: reopening the link shows its map', async ({ page, context }) => {
  await serveMap(page);
  await openLink(page);
  // Crash the renderer: no pagehide/beforeunload/unload events run.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.crash').catch(() => {});
  const page2 = await context.newPage();
  await serveMap(page2);
  await page2.goto(LINK);
  await page2.waitForTimeout(3000);
  expect(await shownIds(page2)).toEqual(WANT);
});

test('control: reload after the save has happened shows the link\u2019s map, without a refetch', async ({ page }) => {
  const fetches = await serveMap(page);
  await openLink(page);
  await expect.poll(() => storedIds(page)).toEqual(WANT); // wait out the debounced save
  await page.reload();
  await expect.poll(() => shownIds(page), { timeout: 20000 }).toEqual(WANT);
  expect(fetches.n).toBe(1);
});

test('precondition: right after the map appears, the URL is recorded but the map is not saved yet', async ({ page }) => {
  await serveMap(page);
  await openLink(page);
  // This is the window the fixes must close. If this ever fails, the first two tests above
  // may pass without exercising the race, so check it whenever they change.
  expect({ url: await lastLoaded(page), stored: (await storedIds(page)).join(',') === WANT.join(',') })
    .toEqual({ url: `${CDN}/m51.json`, stored: false });
});
