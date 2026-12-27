// e2e/renderer-settings.spec.js — issue 59.
// Cytoscape motion blur stays on (as before) except while nodes are dragged: measured on a
// 504-node map, motion blur during a node drag made more drag frames miss 20 ms, while turning
// it off everywhere added slow frames to pan and zoom. Checked on both mount paths
// (no images to load / images still loading). `motionBlurEnabled` is internal Cytoscape renderer
// state, so this also catches a Cytoscape upgrade that renames or drops it.
import { test, expect } from '@playwright/test';
import { openApp, importMap, screenPos, centerOn, FIXTURE } from './helpers/app.js';

const settings = (page) => page.evaluate(() => {
  const r = document.getElementById('cy')?._cy?.renderer();
  return r && { motionBlurEnabled: r.motionBlurEnabled, textureOnViewport: r.textureOnViewport,
    hideEdgesOnViewport: r.hideEdgesOnViewport, pixelRatio: r.forcedPixelRatio ?? null };
});
const AT_REST = { motionBlurEnabled: true, textureOnViewport: false, hideEdgesOnViewport: false, pixelRatio: 1 };

async function checkDragCycle(page) {
  expect(await settings(page)).toEqual(AT_REST);
  await centerOn(page, 'Beta');
  const p = await screenPos(page, 'Beta');
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(p.x + i * 6, p.y + i * 4);
  expect((await settings(page)).motionBlurEnabled).toBe(false);   // while dragging
  await page.mouse.up();
  expect(await settings(page)).toEqual(AT_REST);                  // restored on release
}

test('no images to load: motion blur on at rest, off while dragging a node, on again after', async ({ page }) => {
  await openApp(page);
  await importMap(page, FIXTURE);
  await checkDragCycle(page);
});

test('images still loading: same behaviour', async ({ page }) => {
  const CDN = 'https://cdn.example.test/maps';
  await page.route(`${CDN}/**`, r => r.fulfill({ status: 404, body: '' }));
  await openApp(page);
  await importMap(page, { ...FIXTURE, cdnBaseUrl: CDN, nodes: FIXTURE.nodes.map(n => ({ ...n, imageUrl: `${n.id}.png` })) });
  await checkDragCycle(page);
});
