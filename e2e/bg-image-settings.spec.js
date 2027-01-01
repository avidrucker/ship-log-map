/* global Buffer */
// e2e/bg-image-settings.spec.js
// The Background Image Settings controls reach the background node (issue 74; controls
// from PR 3). Unit tests in src/adapters/cytoscape/backgroundNode.test.js pin the node's
// geometry rules; this pins the wiring from the modal's inputs to that node.
import { test, expect } from '@playwright/test';
import { openApp, importMap, button } from './helpers/app.js';

// 1x1 red PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64');
const BG_NODE_ID = '__background_image_node__';

// Position, size and alpha of the background node, or null when there is none.
const bgNode = (page) => page.evaluate((id) => {
  const cy = document.getElementById('cy')?._cy;
  if (!cy) return 'no-cy';
  const n = cy.getElementById(id);
  if (!n.length) return null;
  return {
    x: Math.round(n.position('x')), y: Math.round(n.position('y')),
    width: Math.round(n.numericStyle('width')), height: Math.round(n.numericStyle('height')),
    alpha: n.data('bgAlpha'),
  };
}, BG_NODE_ID);

// At scale s the node is 10000*s square with its top-left at (X, Y).
const expected = ({ x = 0, y = 0, scale = 100, opacity = 100 }) => {
  const size = Math.round(10000 * scale / 100);
  return { x: x + size / 2, y: y + size / 2, width: size, height: size, alpha: opacity / 100 };
};

test('background settings move, scale, fade, hide and reset the background node', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await button(page, 'Background Image Settings').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Load Image' }).click();
  await (await chooser).setFiles({ name: 'bg.png', mimeType: 'image/png', buffer: PNG });

  // Control: a new image starts at offset 0, 0, scale 100%, opacity 100%.
  await expect.poll(() => bgNode(page)).toEqual(expected({}));

  // Each setting is a <label> holding its text and input(s). Scale and opacity have a
  // slider and a number box in one label; the label names only the slider, so inputs
  // are found through their label.
  const field = (text, type) => page.locator('label', { hasText: text }).locator(`input[type="${type}"]`);
  const number = (text) => field(text, 'number');
  await number('X Offset:').fill('100');
  await number('Y Offset:').fill('-40');
  await number('Scale (%):').fill('50');
  await number('Opacity (%):').fill('40');
  await expect.poll(() => bgNode(page)).toEqual(expected({ x: 100, y: -40, scale: 50, opacity: 40 }));

  // The scale slider drives the same value.
  await field('Scale (%):', 'range').fill('200');
  await expect.poll(() => bgNode(page)).toEqual(expected({ x: 100, y: -40, scale: 200, opacity: 40 }));

  // Hiding removes the node; showing brings it back with the same settings.
  const show = page.getByRole('checkbox', { name: 'Show Background Image' });
  await show.uncheck();
  await expect.poll(() => bgNode(page)).toBeNull();
  await show.check();
  await expect.poll(() => bgNode(page)).toEqual(expected({ x: 100, y: -40, scale: 200, opacity: 40 }));

  // Reset BG puts offset, scale and opacity back.
  await page.getByRole('button', { name: 'Reset BG' }).click();
  await expect.poll(() => bgNode(page)).toEqual(expected({}));
});

// PR 3 memoized the background object ("to prevent infinite re-renders"). Without that
// memo (App.jsx memoBgImage, or the calibration in useBgImageState) every App render
// re-runs ensureBgNode, which rewrites the node. No other test notices that, so this
// counts writes to the node while unrelated UI re-renders the App.
test('unrelated re-renders do not rewrite the background node', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await button(page, 'Background Image Settings').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Load Image' }).click();
  await (await chooser).setFiles({ name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await expect.poll(() => bgNode(page)).toEqual(expected({}));
  await page.getByRole('button', { name: 'Close' }).first().click();

  await page.evaluate((id) => {
    const cy = document.getElementById('cy')._cy;
    window.__bgWrites = 0;
    cy.getElementById(id).on('data position style lock unlock', () => { window.__bgWrites += 1; });
  }, BG_NODE_ID);

  // Open and close the help modal three times: App state changes, the background doesn't.
  for (let i = 0; i < 3; i += 1) {
    await button(page, 'Show help and app info').click();
    await page.getByRole('button', { name: /^(Close|✕|×)$/ }).first().click();
  }
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__bgWrites)).toBe(0);

  // Control: the listener does see a real settings change.
  await button(page, 'Background Image Settings').click();
  await page.locator('label', { hasText: 'X Offset:' }).locator('input[type="number"]').fill('10');
  await expect.poll(() => page.evaluate(() => window.__bgWrites)).toBeGreaterThan(0);
});
