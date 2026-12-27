// e2e/edit-before-reload.spec.js — issue 54.
// The map autosave is debounced 500 ms. An edit made just before a reload (or tab close) must
// still be there after the reload.
import { test, expect } from '@playwright/test';
import { openApp, importMap, button, FIXTURE } from './helpers/app.js';

const shown = (page) => page.evaluate(() => document.getElementById('cy')?._cy?.nodes('.entry-parent').length ?? 0);
const stored = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem('ship_log_map_v1') || 'null')?.nodes || []).length);
const N = FIXTURE.nodes.length;

async function addNodeThenReload(page, waitMs) {
  await openApp(page);
  await importMap(page, FIXTURE);
  await expect.poll(() => stored(page)).toBe(N);
  await button(page, 'Add New Node').click();
  await expect.poll(() => shown(page)).toBe(N + 1);
  await page.waitForTimeout(waitMs);
  const storedAtReload = await stored(page);
  await page.reload();
  await page.waitForTimeout(3000);
  return { storedAtReload, after: await shown(page) };
}

test('an edit made right before a reload survives it', async ({ page }) => {
  const r = await addNodeThenReload(page, 0);
  // The debounced save had not run yet, so this exercises the window (not vacuous).
  expect(r.storedAtReload).toBe(N);
  expect(r.after).toBe(N + 1);
});

test('control: an edit already saved by the debounce survives a reload', async ({ page }) => {
  const r = await addNodeThenReload(page, 1500);
  expect(r).toEqual({ storedAtReload: N + 1, after: N + 1 });
});
