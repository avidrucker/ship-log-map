// e2e/dangling-edges.spec.js
// Maps loaded by URL (?map=) or CDN are not validated. An edge pointing at a node that
// doesn't exist made Cytoscape throw, so the app showed no graph, and because the map
// had already been saved, every later visit showed no graph either.
import { test, expect } from '@playwright/test';
import { BASE_URL, FIXTURE, graph } from './helpers/app.js';

const URL_ = 'https://maps.example.test/dangling/map.json';
const ids = (m) => m.nodes.map(n => n.id).sort();

async function loadByUrl(page, map) {
  await page.route(URL_, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map) }));
  await page.goto(`${BASE_URL}?map=${encodeURIComponent(URL_)}`);
}

test.describe('a map with an edge to a missing node', () => {
  const DANGLING = { ...FIXTURE, mapName: 'dangling', edges: [...FIXTURE.edges, { id: 'Alpha__Ghost', source: 'Alpha', target: 'Ghost', direction: 'forward' }] };

  test('loads by URL with every node and every valid edge', async ({ page }) => {
    await loadByUrl(page, DANGLING);
    await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(ids(FIXTURE));
    expect((await graph(page)).edges).toEqual(['Alpha__Beta', 'Beta__Gamma']);
  });

  test('still shows the graph after a reload without ?map=', async ({ page }) => {
    await loadByUrl(page, DANGLING);
    await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(ids(FIXTURE));
    await page.waitForTimeout(1000); // autosave debounce
    await page.goto(BASE_URL);
    await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(ids(FIXTURE));
  });

  test('keeps the dangling edge in the saved map (nothing is deleted)', async ({ page }) => {
    await loadByUrl(page, DANGLING);
    await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(ids(FIXTURE));
    await page.waitForTimeout(1000);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ship_log_map_v1')).edges.map(e => `${e.source}->${e.target}`).sort());
    expect(saved).toEqual(['Alpha->Beta', 'Alpha->Ghost', 'Beta->Gamma']);
  });

  test('control: the same map without the bad edge loads by URL', async ({ page }) => {
    await loadByUrl(page, { ...FIXTURE, mapName: 'clean' });
    await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(ids(FIXTURE));
    expect((await graph(page)).edges).toEqual(['Alpha__Beta', 'Beta__Gamma']);
  });
});
