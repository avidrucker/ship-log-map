/* global Buffer */
// e2e/helpers/app.js
// Shared helpers for the regression (golden-flow) suite.
// They drive the app the way a user does (real mouse/keyboard on the Cytoscape canvas,
// real buttons and file inputs) and read results back from three independent places:
//   - the rendered graph (Cytoscape instance on #cy),
//   - the persisted domain state (localStorage autosave),
//   - files the app produces (downloads).
import { expect } from '@playwright/test';

export const BASE_URL = 'http://localhost:5173/ship-log-map/';
export const STORAGE_KEY = 'ship_log_map_v1';

// A small map with every feature the flows touch: 3 nodes, 2 edges, node + edge notes,
// a hashtag, colors and sizes. No imageUrl → the app uses its built-in test icon (no network).
export const FIXTURE = {
  mapName: 'regression_fixture',
  mode: 'editing',
  orientation: 0,
  compassVisible: true,
  cdnBaseUrl: '',
  nodes: [
    { id: 'Alpha', title: 'Alpha', x: -300, y: 0, size: 'regular', color: 'gray' },
    { id: 'Beta', title: 'Beta', x: 0, y: 0, size: 'double', color: 'blue' },
    { id: 'Gamma', title: 'Gamma', x: 300, y: 0, size: 'half', color: 'green' },
  ],
  edges: [
    { id: 'Alpha__Beta', source: 'Alpha', target: 'Beta', direction: 'forward' },
    { id: 'Beta__Gamma', source: 'Beta', target: 'Gamma', direction: 'forward' },
  ],
  notes: {
    Alpha: ['First note about #yoga'],
    Beta: ['Beta note'],
    Alpha__Beta: ['Edge note'],
  },
};

export async function waitForGraph(page, minNodes = 1) {
  await page.waitForFunction((n) => {
    const cy = document.getElementById('cy')?._cy;
    return cy && !cy.destroyed() && cy.nodes('.entry-parent').length >= n;
  }, minNodes, { timeout: 30000 });
}

export async function openApp(page, query = '') {
  page.on('dialog', d => d.accept()); // "New map" confirm etc.
  await page.goto(BASE_URL + query);
  await waitForGraph(page);
}

/** Import a map through the real "Load JSON" file input. */
export async function importMap(page, map = FIXTURE) {
  await page.locator('input[type="file"][accept=".json"]').setInputFiles({
    name: `${map.mapName}.json`, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(map)),
  });
  await expect.poll(() => graph(page).then(g => g.nodes.join(',')), { timeout: 15000 })
    .toBe(map.nodes.map(n => n.id).sort().join(','));
  await page.waitForTimeout(400); // let fit/appear animations finish so clicks land
}

/** What Cytoscape currently renders (domain elements only, sorted). */
export function graph(page) {
  return page.evaluate(() => {
    const cy = document.getElementById('cy')?._cy;
    // The instance can be briefly absent while the graph remounts (e.g. right after an import).
    if (!cy || cy.destroyed()) return { nodes: [], edges: [], pos: {}, selected: [] };
    // Skip the app's short-lived, invisible practice-resize copy (data.__warmup;
    // src/adapters/cytoscape/resizeWarmup.js): it is not a domain node.
    const domain = cy.nodes('.entry-parent').filter(n => !n.data('__warmup'));
    const nodes = domain.map(n => n.id()).sort();
    const edges = cy.edges().map(e => e.id()).sort();
    const pos = Object.fromEntries(domain.map(n => [n.id(), n.position()]));
    const selected = cy.$(':selected').map(e => e.id()).sort();
    return { nodes, edges, pos, selected };
  });
}

/** The persisted map (autosave is debounced, so poll). */
export function stored(page) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), STORAGE_KEY);
}

export async function expectStored(page, predicate, message) {
  await expect.poll(async () => { const s = await stored(page); return !!s && predicate(s); },
    { timeout: 5000, message }).toBe(true);
}

/** Viewport coordinates of a node (or edge midpoint). */
export async function screenPos(page, id) {
  return page.evaluate((id) => {
    const cy = document.getElementById('cy')._cy;
    const el = cy.getElementById(id);
    const bb = document.getElementById('cy').getBoundingClientRect();
    const p = el.isEdge() ? el.renderedMidpoint() : el.renderedPosition();
    return { x: bb.left + p.x, y: bb.top + p.y };
  }, id);
}

/** Pan (not zoom) so the element is in the middle of the canvas, clear of the side panels. */
export async function centerOn(page, id) {
  await page.evaluate((id) => {
    const cy = document.getElementById('cy')._cy;
    const el = cy.getElementById(id);
    if (el.renderedBoundingBox().x1 > 250 && el.renderedBoundingBox().x2 < cy.width() - 250) return;
    cy.center(el);
  }, id);
  await page.waitForTimeout(100);
}

export async function clickEl(page, id, opts = {}) {
  await centerOn(page, id);
  const p = await screenPos(page, id);
  await page.mouse.click(p.x, p.y, opts);
}

export async function dblclickEl(page, id) {
  await centerOn(page, id);
  const p = await screenPos(page, id);
  await page.mouse.dblclick(p.x, p.y);
}

export async function clickEmptyCanvas(page) {
  const bb = await page.locator('#cy').boundingBox();
  await page.mouse.click(bb.x + 20, bb.y + bb.height - 20);
}

export const button = (page, title) => page.locator(`button[title="${title}"]`);
