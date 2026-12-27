// e2e/hover-cursor.spec.js — issue 63.
// Cytoscape resizes and fully redraws whenever any attribute of its container (#cy) changes
// (a MutationObserver in the canvas renderer). The hover cursor must therefore not be written
// on #cy, and hovering or dragging must cause no Cytoscape resize.
import { test, expect } from '@playwright/test';
import { openApp, importMap, screenPos, centerOn } from './helpers/app.js';

async function watch(page) {
  await page.evaluate(() => {
    const c = document.getElementById('cy');
    window.__w = { attrChanges: 0, resizes: 0 };
    new MutationObserver((ms) => { window.__w.attrChanges += ms.length; }).observe(c, { attributes: true });
    c._cy.on('resize', () => { window.__w.resizes++; });
  });
}
const cursorAt = (page, p) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, p);

test('hovering nodes and edges and dragging a node never resizes Cytoscape', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await centerOn(page, 'Beta');
  await page.waitForTimeout(300);
  await watch(page);
  const a = await screenPos(page, 'Alpha'), b = await screenPos(page, 'Beta');
  // sweep back and forth across Alpha and Beta (and the Alpha→Beta edge between them)
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i <= 20; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 20, a.y + (b.y - a.y) * i / 20);
    for (let i = 20; i >= 0; i--) await page.mouse.move(a.x + (b.x - a.x) * i / 20, a.y + (b.y - a.y) * i / 20 + 40);
  }
  // drag Beta
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(b.x + i * 8, b.y + i * 5);
  await page.mouse.up();
  await page.waitForTimeout(400); // longer than Cytoscape's 100 ms resize debounce
  expect(await page.evaluate(() => window.__w)).toEqual({ attrChanges: 0, resizes: 0 });
});

test('control: the hover cursor still works (pointer over a node, not over empty space)', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await centerOn(page, 'Beta');
  await page.waitForTimeout(300);
  const b = await screenPos(page, 'Beta');
  const box = await page.locator('#cy').boundingBox();
  const empty = { x: box.x + 5, y: box.y + box.height - 5 };
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.move(b.x, b.y);
  await expect.poll(() => cursorAt(page, b)).toBe('pointer');
  await page.mouse.move(empty.x, empty.y);
  await expect.poll(() => cursorAt(page, empty)).not.toBe('pointer');
});
