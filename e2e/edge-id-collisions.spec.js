// e2e/edge-id-collisions.spec.js
// KNOWN BUGS, marked test.fail() until fixed (Playwright reports them as passing
// while they fail, and as failing once the bug is fixed, so the marker must then go).
//
// Edge ids are `${source}__${target}`, and Cytoscape keeps nodes, their image entries
// (`${id}__entry`) and edges in one id space. When two of those ids are equal,
// Cytoscape refuses the second element and the edge silently disappears from the map.
// The saved map still has it.
import { test, expect } from '@playwright/test';
import { BASE_URL, graph } from './helpers/app.js';

const N = (id, x) => ({ id, title: id, x, y: 0, size: 'regular', color: 'gray' });
const URL_ = 'https://maps.example.test/collisions/map.json';

async function load(page, name, nodes, edges) {
  const map = { mapName: name, mode: 'editing', orientation: 0, compassVisible: true, cdnBaseUrl: '', nodes, edges, notes: {} };
  await page.route(URL_, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(map) }));
  await page.goto(`${BASE_URL}?map=${encodeURIComponent(URL_)}`);
  await expect.poll(() => graph(page).then(g => g.nodes), { timeout: 15000 }).toEqual(nodes.map(n => n.id).sort());
  await page.waitForTimeout(300);
  return page.evaluate(() => document.getElementById('cy')._cy.edges().map(e => `${e.source().id()}->${e.target().id()}`).sort());
}

test('control: edges between plain ids all render', async ({ page }) => {
  const edges = await load(page, 'plain', [N('a', 0), N('b', 200), N('c', 400)],
    [{ source: 'a', target: 'b', direction: 'forward' }, { source: 'b', target: 'c', direction: 'forward' }]);
  expect(edges).toEqual(['a->b', 'b->c']);
});

test.fail('KNOWN BUG: edge a->b disappears when a node is named "a__b"', async ({ page }) => {
  const edges = await load(page, 'edge_vs_node', [N('a', 0), N('b', 200), N('a__b', 400)],
    [{ source: 'a', target: 'b', direction: 'forward' }]);
  expect(edges).toEqual(['a->b']);
});

test.fail('KNOWN BUG: of edges a__b->c and a->b__c, the second disappears', async ({ page }) => {
  const edges = await load(page, 'edge_vs_edge', [N('a__b', 0), N('c', 200), N('a', 400), N('b__c', 600)],
    [{ source: 'a__b', target: 'c', direction: 'forward' }, { source: 'a', target: 'b__c', direction: 'forward' }]);
  expect(edges).toEqual(['a->b__c', 'a__b->c']);
});

test.fail('KNOWN BUG: edge x->entry disappears (its id is x\'s image entry id, "x__entry")', async ({ page }) => {
  const edges = await load(page, 'edge_vs_entry', [N('x', 0), N('entry', 200)],
    [{ source: 'x', target: 'entry', direction: 'forward' }]);
  expect(edges).toEqual(['x->entry']);
});
