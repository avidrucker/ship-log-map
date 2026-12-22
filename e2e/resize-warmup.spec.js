// e2e/resize-warmup.spec.js
// After a map loads in editing mode, the app runs one invisible practice resize
// (src/adapters/cytoscape/resizeWarmup.js) so the first real resize isn't slower
// than later ones. These tests check that it runs and leaves no trace.
import { test, expect } from '@playwright/test';
import { openApp, importMap, graph, stored, expectStored, dblclickEl, FIXTURE } from './helpers/app.js';

const MEASURE = 'ship-log:resize-warmup';
const warmupRuns = (page) => page.evaluate((m) => performance.getEntriesByName(m).length, MEASURE);
// Raw Cytoscape state. `warmup` counts the practice copy; everything else excludes it,
// so a snapshot taken while the warm-up runs is comparable with one taken after.
const rawCy = (page) => page.evaluate(() => {
  const cy = document.getElementById('cy')._cy;
  const isWarmup = (e) => e.data('__warmup') || e.id().startsWith('__resize_warmup__');
  const real = cy.elements().filter(e => !isWarmup(e));
  return {
    warmup: cy.elements().filter(isWarmup).length,
    elements: real.length,
    sizes: Object.fromEntries(real.nodes('.entry-parent').map(n => [n.id(), n.data('size')])),
    entriesAttached: real.nodes('.entry').every(e => e.parent().nonempty()),
    selected: cy.$(':selected').length,
  };
});
const withoutWarmupCount = ({ cy: { warmup: _w, ...cy }, ...rest }) => ({ cy, ...rest });

test.describe('resize warm-up', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await importMap(page);
  });

  test('runs once after load', async ({ page }) => {
    await expect.poll(() => warmupRuns(page), { timeout: 10000 }).toBe(1);
    await page.waitForTimeout(1500);
    expect(await warmupRuns(page)).toBe(1);
  });

  test('control: leaves no trace in the graph, the saved map or the undo history', async ({ page }) => {
    await expectStored(page, s => s.nodes.length === FIXTURE.nodes.length);
    const savedUndo = () => page.evaluate(() => localStorage.getItem('ship_log_map_undo_v1')); // saved undo state
    const before = { graph: await graph(page), cy: await rawCy(page), stored: await stored(page), undo: await savedUndo() };
    await page.waitForTimeout(4000); // past the idle callback (≤ 1.5 s) and the warm-up (~0.75 s)
    const after = { graph: await graph(page), cy: await rawCy(page), stored: await stored(page), undo: await savedUndo() };
    expect(after.cy.warmup).toBe(0);
    expect(withoutWarmupCount(after)).toEqual(withoutWarmupCount(before));
  });

  test('control: the first real resize after the warm-up cycles the size and is saved', async ({ page }) => {
    await page.waitForTimeout(4000);
    const from = FIXTURE.nodes.find(n => n.id === 'Alpha').size;
    await dblclickEl(page, 'Alpha');
    await expectStored(page, s => s.nodes.find(n => n.id === 'Alpha').size !== from);
    await page.waitForTimeout(600);
    const cy = await rawCy(page);
    expect(cy.entriesAttached).toBe(true);
    expect(cy.warmup).toBe(0);
  });
});

test('the practice copy is never visible', async ({ page }) => {
  await openApp(page);
  await importMap(page);
  await page.waitForFunction(() => document.getElementById('cy')?._cy?.getElementById('__resize_warmup__').nonempty(), null, { timeout: 10000, polling: 5 });
  await page.waitForTimeout(150); // mid-transition of the copy
  // Compare what Cytoscape draws (cy.png of the current viewport), not a screenshot of
  // the page: DOM panels over the graph (FPS counter, zoom/camera readout) update on
  // their own and made screenshot comparisons flaky.
  const shot = () => page.evaluate(() => {
    const cy = document.getElementById('cy')._cy;
    return { png: cy.png({ full: false, scale: 1 }).split(',')[1], pan: cy.pan(), zoom: cy.zoom() };
  });
  const during = await shot();
  expect(await page.evaluate(() => document.getElementById('cy')._cy.getElementById('__resize_warmup__').nonempty())).toBe(true);
  await expect.poll(() => warmupRuns(page), { timeout: 10000 }).toBe(1);
  await page.waitForTimeout(300);
  const after = await shot();
  expect({ pan: after.pan, zoom: after.zoom }).toEqual({ pan: during.pan, zoom: during.zoom }); // same camera
  // Allow a few levels of antialiasing difference; the copy itself would differ by far more.
  expect(await maxPixelDiff(page, during.png, after.png)).toBeLessThanOrEqual(16);
});

/** Largest per-channel difference between two same-size base64 PNGs (0–255). */
async function maxPixelDiff(page, a, b) {
  return page.evaluate(async ([a64, b64]) => {
    const load = async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height).data;
    };
    const [da, db] = await Promise.all([load(a64), load(b64)]);
    if (da.length !== db.length) return 255;
    let max = 0;
    for (let i = 0; i < da.length; i++) { const d = Math.abs(da[i] - db[i]); if (d > max) max = d; }
    return max;
  }, [a, b]);
}
