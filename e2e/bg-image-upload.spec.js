/* global Buffer */
// e2e/bg-image-upload.spec.js
// Background-image upload through the Background Image Settings modal (GitHub #43).
// Choosing a file shows it behind the graph, saves it, and it is still there after a reload.
import { test, expect } from '@playwright/test';
import { openApp, importMap, button, expectStored, stored } from './helpers/app.js';

// 1x1 red PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64');
const DATA_URL = `data:image/png;base64,${PNG.toString('base64')}`;
const BG_NODE_ID = '__background_image_node__';

// The background renders as a locked Cytoscape node (adapters/cytoscape/backgroundNode.js).
const bgNode = (page) => page.evaluate((id) => {
  const cy = document.getElementById('cy')?._cy;
  if (!cy) return 'no-cy';
  const n = cy.getElementById(id);
  return n.length ? { imageUrl: n.data('imageUrl'), locked: n.locked(), selectable: n.selectable() } : null;
}, BG_NODE_ID);

test('choosing a background image shows it, saves it, and it is back after a reload', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  // Control: the fixture map has no background image, so the layer is absent and nothing is saved.
  expect(await bgNode(page)).toBeNull();
  expect((await stored(page))?.bgImage?.imageUrl || '').toBe('');

  await button(page, 'Background Image Settings').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Load Image' }).click();
  await (await chooser).setFiles({ name: 'bg.png', mimeType: 'image/png', buffer: PNG });

  // The modal now offers to change or delete the image.
  await expect(page.getByRole('button', { name: 'Change Image' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Image' })).toBeVisible();
  // The graph shows it as a locked, unselectable background node carrying the exact file bytes.
  await expect.poll(() => bgNode(page)).toEqual({ imageUrl: DATA_URL, locked: true, selectable: false });
  // Saving: the image itself goes to its own key (adapters/storage/bgImageStore.js).
  // The map save keeps only the flags: serializeGraph drops data: URLs from the map key.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('shipLogBgImage') || 'null')))
    .toMatchObject({ imageUrl: DATA_URL, included: true, visible: true });
  await expectStored(page, s => s.bgImage?.included === true && s.bgImage.visible === true && s.bgImage.imageUrl === '',
    'map save keeps the background flags, not the data URL');

  // After a reload the background comes back from its own key.
  await page.reload();
  await expect.poll(() => bgNode(page), { timeout: 10000 })
    .toEqual({ imageUrl: DATA_URL, locked: true, selectable: false });
});
