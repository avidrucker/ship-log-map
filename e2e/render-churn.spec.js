// e2e/render-churn.spec.js
// Guards against per-frame style recalculation during pan.
//
// Cytoscape <= 3.33 toggled `_private.backgrounding` twice per draw for every node
// WITHOUT a background image (our invisible entry-parent containers and the badges),
// calling node.updateStyle() → restyling the node and all compound relatives on every
// frame. On the Gaia Yoga map that was ~2/3 of render CPU while panning. Fixed upstream
// in 3.34+ (drawImages skips undefined urls).
//
// The assertions count events, not milliseconds, so they are deterministic.
// Run: pnpm exec playwright test e2e/render-churn.spec.js

import { test, expect } from '@playwright/test';

const BASE_URL = 'http://localhost:5173/ship-log-map/';

async function loadAndInstrument(page) {
  await page.goto(BASE_URL);
  await page.waitForFunction(() => {
    const cy = document.getElementById('cy')?._cy;
    return cy && !cy.destroyed() && cy.nodes('.entry-parent').length > 0;
  }, null, { timeout: 30000 });
  await page.waitForTimeout(1500); // let image loads / fit animation settle
  await page.evaluate(() => {
    const cy = document.getElementById('cy')._cy;
    const r = cy.renderer();
    window.__churn = { renders: 0, styleEvents: 0 };
    const orig = r.render;
    r.render = function (...a) { window.__churn.renders++; return orig.apply(this, a); };
    cy.on('style', () => { window.__churn.styleEvents++; });
  });
}

const reset = page => page.evaluate(() => { window.__churn.renders = 0; window.__churn.styleEvents = 0; });
const read = page => page.evaluate(() => ({ ...window.__churn }));

test('panning the camera does not restyle any element', async ({ page }) => {
  await loadAndInstrument(page);
  await reset(page);

  // Pan programmatically, one step per frame (no data/class/selection changes).
  await page.evaluate(async () => {
    const cy = document.getElementById('cy')._cy;
    for (let i = 0; i < 40; i++) {
      cy.panBy({ x: 3, y: 2 });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  const pan = await read(page);

  expect(pan.renders, 'precondition: the pan must actually redraw').toBeGreaterThan(10);
  expect(pan.styleEvents, `style events during ${pan.renders} pan redraws`).toBe(0);
});

test('control: the probe does see style events when styles really change', async ({ page }) => {
  await loadAndInstrument(page);
  await reset(page);
  await page.evaluate(async () => {
    const cy = document.getElementById('cy')._cy;
    cy.nodes('.entry').first().addClass('search-glow');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const c = await read(page);
  expect(c.styleEvents).toBeGreaterThan(0);
});
