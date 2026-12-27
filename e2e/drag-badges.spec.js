// e2e/drag-badges.spec.js — issue 42 control.
// After a real mouse drag, every note badge must sit where a fresh page load puts it.
import { test, expect } from '@playwright/test';
import { openApp, importMap, stored, expectStored, screenPos, centerOn } from './helpers/app.js';

const badgePositions = (page) => page.evaluate(() => {
  const cy = document.getElementById('cy')?._cy;
  const out = {};
  if (!cy || cy.destroyed()) return out;
  cy.nodes().filter(n => n.data('__overlay')).forEach(n => {
    const p = n.position(); out[n.id()] = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
  });
  return out;
});

test('badges follow a dragged node and match a fresh load', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await centerOn(page, 'Alpha');
  const before = await badgePositions(page);
  expect(Object.keys(before)).toEqual(expect.arrayContaining(['Alpha__nodeNoteCount', 'Alpha__Beta__edgeNoteCount']));

  const start = await screenPos(page, 'Alpha');
  const alpha0 = (await stored(page)).nodes.find(n => n.id === 'Alpha');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) { await page.mouse.move(start.x + i * 10, start.y + i * 6); await page.waitForTimeout(20); }
  await page.mouse.up();
  await expectStored(page, s => s.nodes.find(n => n.id === 'Alpha').x > alpha0.x, 'Alpha saved at its new position');
  await page.waitForTimeout(500);
  const afterDrag = await badgePositions(page);
  // non-vacuous: the edge badge really moved with the drag
  expect(afterDrag['Alpha__Beta__edgeNoteCount']).not.toEqual(before['Alpha__Beta__edgeNoteCount']);

  await page.reload();
  await expect.poll(() => badgePositions(page).then(p => Object.keys(p).length)).toBe(Object.keys(before).length);
  expect(await badgePositions(page)).toEqual(afterDrag);
});
