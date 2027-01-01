// e2e/event-wiring.spec.js
// Cytoscape events are re-wired only when the mode changes, not on every render
// (issue 74; behaviour from PR 3, CytoscapeGraph.jsx effect with deps [mode]).
// Each re-wire replaces cy._eventCleanup, so its identity shows whether a re-wire happened.
import { test, expect } from '@playwright/test';
import { openApp, importMap, button, clickEl, clickEmptyCanvas } from './helpers/app.js';

const tagWiring = (page) => page.evaluate(() => {
  const cy = document.getElementById('cy')._cy;
  window.__wiring = cy._eventCleanup;
  return typeof cy._eventCleanup;
});
const sameWiring = (page) => page.evaluate(() => document.getElementById('cy')._cy._eventCleanup === window.__wiring);

test('selecting, deselecting and opening modals keep the same event wiring; a mode switch re-wires', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  expect(await tagWiring(page)).toBe('function');

  // Re-renders that are not a mode change.
  await clickEl(page, 'Alpha');
  await clickEl(page, 'Beta');
  await clickEmptyCanvas(page);
  await button(page, 'Show help and app info').click();
  await page.getByRole('button', { name: /^(Close|✕|×)$/ }).first().click();
  await page.waitForTimeout(300);
  expect(await sameWiring(page)).toBe(true);

  // Control: a mode switch does re-wire.
  await button(page, 'Switch to Playing Mode').click();
  await expect.poll(() => sameWiring(page)).toBe(false);
});
