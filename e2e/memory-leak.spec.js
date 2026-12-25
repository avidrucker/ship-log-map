/* global WeakRef */
// e2e/memory-leak.spec.js
// Importing a map with a different CDN base URL replaces the Cytoscape instance
// (CytoscapeGraph is keyed by cdnBaseUrl). The old instance (with all its
// elements) must become garbage. It used to stay reachable through imageLoader's
// placeholder listeners, because wireEvents' cleanup removed the 'destroy' handler that
// unsubscribes it (GitHub #40). Uses WeakRefs plus a forced GC (Chrome DevTools Protocol).
import { test, expect } from '@playwright/test';
import { openApp, importMap, FIXTURE } from './helpers/app.js';

async function forceGc(page) {
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) {
    await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(100);
  }
  await cdp.detach();
}

/** Remember the current Cytoscape instance in a WeakRef (doesn't keep it alive). */
const trackCurrentCy = (page) => page.evaluate(() => {
  const cy = document.getElementById('cy')._cy;
  window.__cyRefs ||= [];
  window.__newInstances = (window.__newInstances || 0) + (window.__cyRefs.at(-1)?.deref() !== cy ? 1 : 0);
  window.__cyRefs.push(new WeakRef(cy));
});
const aliveCount = (page) => page.evaluate(() => window.__cyRefs.filter(r => r.deref() !== undefined).length);

test('control: the forced GC collects an unreachable object (the method works)', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { window.__probe = new WeakRef({ big: new Array(1e5).fill(1) }); });
  await forceGc(page);
  expect(await page.evaluate(() => window.__probe.deref() === undefined)).toBe(true);
});

test('Cytoscape instances replaced by imports are garbage-collected', async ({ page }) => {
  await page.route('https://cdn-*.example.test/**', r => r.fulfill({ status: 404, body: '' }));
  await openApp(page);
  for (let i = 0; i < 4; i++) {
    await importMap(page, { ...FIXTURE, mapName: `leak_${i}`, cdnBaseUrl: `https://cdn-${i}.example.test` });
    await page.waitForTimeout(2500); // let the practice resize and image work finish
    await trackCurrentCy(page);
  }
  // precondition: each import really created a new instance
  expect(await page.evaluate(() => window.__newInstances)).toBe(4);
  await forceGc(page);
  // control: the instance on screen is alive
  expect(await page.evaluate(() => window.__cyRefs.at(-1).deref() === document.getElementById('cy')._cy)).toBe(true);
  // the three replaced instances are gone
  expect(await aliveCount(page)).toBe(1);
});
