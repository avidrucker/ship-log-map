// e2e/coord-hydration.spec.js
// What position a node gets when its map JSON has no x/y, on each of the three load paths.
// Link and CDN paths: normalizeGraphData writes 0 for missing x/y. File path: validateNode
// rejects the map. (Before issue 44 a hydrateCoordsIfMissing step ran after normalize; it never
// changed a position, and was removed. This spec gave the same results before and after.)
// Default map (src/contexts/map/domain/defaultMap.json): node "untitled1" at (547, 264).
/* global Buffer */
import { test, expect } from '@playwright/test';
import { openApp, importMap, waitForGraph, FIXTURE } from './helpers/app.js';

const CDN = 'https://cdn.example.test/maps';
// "untitled1": no x/y, and the default map has it. "Q": no x/y, no default match.
// "A": has x/y (control).
const MAP = {
  ...FIXTURE,
  mapName: 'regression_fixture',
  cdnBaseUrl: CDN,
  nodes: [
    { id: 'A', title: 'A', x: 111, y: 222 },
    { id: 'untitled1', title: 'untitled1' },
    { id: 'Q', title: 'Q' },
  ],
  edges: [],
  notes: {},
  bgImage: { included: false },
};

async function fakeCdn(page) {
  await page.route(`${CDN}/**`, (r) =>
    new URL(r.request().url()).pathname.endsWith('.json')
      ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MAP) })
      : r.fulfill({ status: 404 }));
}

// Model positions, as stored in the saved map (not screen positions).
const storedPositions = (page) => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('ship_log_map_v1') || 'null');
  return s && Object.fromEntries(s.nodes.map(n => [n.id, [n.x, n.y]]));
});

async function expectPositions(page) {
  await expect.poll(() => storedPositions(page), { timeout: 15000 }).toEqual({
    A: [111, 222],          // control: own coordinates kept
    untitled1: [0, 0],      // the default map has untitled1 at (547, 264): not used
    Q: [0, 0],              // no default match: origin
  });
}

test('file import (Load JSON) rejects the map: validateNode requires numeric x/y', async ({ page }) => {
  await openApp(page);
  const nodeIds = () => page.evaluate(() => document.getElementById('cy')._cy.nodes('.entry-parent').map(n => n.id()).sort().join(','));
  const before = await nodeIds();
  await page.locator('input[type="file"][accept=".json"]').setInputFiles({
    name: 'm.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(MAP)),
  });
  await page.waitForTimeout(1500);
  expect(await nodeIds()).toBe(before);            // nothing imported
  // Control: the same map with every node given x/y imports, so missing x/y is the only cause.
  const withCoords = { ...MAP, nodes: MAP.nodes.map(n => ({ x: 1, y: 2, ...n })) };
  await importMap(page, withCoords);
});

test('?map= link', async ({ page }) => {
  await fakeCdn(page);
  await openApp(page, `?map=${encodeURIComponent(`${CDN}/regression_fixture.json`)}&canedit=true`);
  await waitForGraph(page, 3);
  await expectPositions(page);
});

test('CDN button (Reload map and state from CDN)', async ({ page }) => {
  await fakeCdn(page);
  await openApp(page);
  await importMap(page, { ...MAP, nodes: [{ id: 'Z', title: 'Z', x: 5, y: 5 }] }); // sets the CDN URL
  await page.locator('button[title="Reload map and state from CDN"]').click();
  await expect.poll(() => storedPositions(page).then(p => p && Object.keys(p).sort().join(','))).toBe('A,Q,untitled1');
  await expectPositions(page);
});
