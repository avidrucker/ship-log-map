// src/graph/cyAdapter.sync.test.js
// syncElements must take the cheap "data-only" path when the domain graph's ids are
// unchanged — regardless of which overlay badges (note counts, unseen "!") exist.
// Overlay badges are created by overlayManager, not by buildElementsFromDomain, so
// they must not make the structural diff think nodes were added or removed.
import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain, syncElements, updateOverlays } from './cytoscapeAdapter.js';
import { TEST_ICON_SVG } from '../../shared/testAssets.js';
import { WARMUP_ID } from './resizeWarmup.js';

function makeGraph() {
  return {
    mapName: 't',
    cdnBaseUrl: '',
    nodes: [
      { id: 'A', title: 'A', x: 0, y: 0, size: 'regular', color: 'gray', imageUrl: TEST_ICON_SVG },
      { id: 'B', title: 'B', x: 300, y: 0, size: 'regular', color: 'gray', imageUrl: TEST_ICON_SVG },
    ],
    edges: [{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }],
    notes: {},
  };
}

function mount(graph, notes, mode) {
  const cy = cytoscape({ headless: true, styleEnabled: true, elements: buildElementsFromDomain(graph, { mode }) });
  updateOverlays(cy, notes, true, { nodes: new Set(), edges: new Set() }, mode);
  return cy;
}

// Runs a no-op sync (same graph) and reports how many domain elements were torn down.
function removedOnNoopSync(cy, graph, mode) {
  const removed = [];
  cy.on('remove', evt => removed.push(evt.target.id()));
  syncElements(cy, graph, { mode });
  return removed.filter(id => id === 'A' || id === 'B' || id === 'A__B');
}

describe('syncElements structural diff ignores overlay badges', () => {
  test('control: no badges → no-op sync removes nothing', () => {
    const g = makeGraph();
    const cy = mount(g, {}, 'editing');
    expect(cy.nodes('.edge-note-count, .unseen, .edge-unseen').length).toBe(0);
    expect(removedOnNoopSync(cy, g, 'editing')).toEqual([]);
  });

  test('node note-count badges → no-op sync removes nothing', () => {
    const g = makeGraph();
    const cy = mount(g, { A: ['n1'] }, 'editing');
    expect(cy.nodes('.note-count').length).toBe(1);
    expect(removedOnNoopSync(cy, g, 'editing')).toEqual([]);
  });

  test('edge note-count badge → no-op sync removes nothing', () => {
    const g = makeGraph();
    const cy = mount(g, { A__B: ['edge note'] }, 'editing');
    expect(cy.nodes('.edge-note-count').length).toBe(1); // precondition: badge exists
    expect(removedOnNoopSync(cy, g, 'editing')).toEqual([]);
  });

  test('unseen badges (playing mode) → no-op sync removes nothing', () => {
    const g = makeGraph();
    const cy = mount(g, { A: ['n1'], A__B: ['e1'] }, 'playing');
    expect(cy.nodes('.unseen, .edge-unseen').length).toBe(2); // precondition
    expect(removedOnNoopSync(cy, g, 'playing')).toEqual([]);
  });
});

// Since PR 46 (incremental sync, issue 41) the structural path keeps unchanged elements, so
// "removes nothing" above passes even if badges are counted as structure. What the structural
// path still does is drop the practice-resize copy (resizeWarmup.js), which ends the warm-up
// and brings back the first-resize stall. So the copy must survive a no-op sync while badges
// exist (audit issue 71, PR 5).
describe('no-op sync with badges keeps the practice-resize copy', () => {
  function addWarmupCopy(cy) {
    cy.add([
      { group: 'nodes', data: { id: WARMUP_ID, __warmup: true }, position: { x: 0, y: 0 }, classes: 'entry-parent' },
      { group: 'nodes', data: { id: `${WARMUP_ID}__entry`, parent: WARMUP_ID, __warmup: true }, position: { x: 0, y: 0 }, classes: 'entry' },
    ]);
  }
  const warmupIds = (cy) => cy.elements().filter(el => el.data('__warmup')).map(el => el.id()).sort();

  test.each([
    ['no badges (control)', {}, 'editing'],
    ['node note-count badge', { A: ['n1'] }, 'editing'],
    ['edge note-count badge', { A__B: ['e1'] }, 'editing'],
    ['unseen badges (playing mode)', { A: ['n1'], A__B: ['e1'] }, 'playing'],
  ])('%s', (_name, notes, mode) => {
    const g = makeGraph();
    const cy = mount(g, notes, mode);
    addWarmupCopy(cy);
    expect(warmupIds(cy)).toEqual([WARMUP_ID, `${WARMUP_ID}__entry`].sort());
    syncElements(cy, g, { mode });
    expect(warmupIds(cy)).toEqual([WARMUP_ID, `${WARMUP_ID}__entry`].sort());
  });

  test('control: a real structural change (a node added) does drop the copy', () => {
    const g = makeGraph();
    const cy = mount(g, {}, 'editing');
    addWarmupCopy(cy);
    const g2 = { ...g, nodes: [...g.nodes, { id: 'C', title: 'C', x: 600, y: 0, size: 'regular', color: 'gray', imageUrl: TEST_ICON_SVG }] };
    syncElements(cy, g2, { mode: 'editing' });
    expect(warmupIds(cy)).toEqual([]);
  });
});

// Perf: the data-only path must write data only to elements whose data changed.
// Each write fires a 'data' event, and the overlay manager refreshes every badge on
// each 'data' event on an entry-parent, so writing all N elements costs O(N × badges).
describe('syncElements data-only path writes only changed elements', () => {
  function dataEventIds(cy, graph) {
    const ids = [];
    cy.on('data', evt => ids.push(evt.target.id()));
    syncElements(cy, graph, { mode: 'editing' });
    return ids;
  }

  test('no-op sync fires no data events', () => {
    const g = makeGraph();
    const cy = mount(g, {}, 'editing');
    expect(dataEventIds(cy, g)).toEqual([]);
  });

  test('control: changing one node size writes that node and no other domain element', () => {
    const g = makeGraph();
    const cy = mount(g, {}, 'editing');
    const g2 = { ...g, nodes: g.nodes.map(n => (n.id === 'A' ? { ...n, size: 'double' } : n)) };
    const ids = dataEventIds(cy, g2);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every(id => id === 'A' || id.startsWith('A__'))).toBe(true);
    expect(cy.getElementById('A').data('size')).toBe('double');
    expect(cy.getElementById('B').data('size')).toBe('regular');
  });

  test('control: changing an edge direction updates that edge', () => {
    const g = makeGraph();
    const cy = mount(g, {}, 'editing');
    const g2 = { ...g, edges: [{ ...g.edges[0], direction: 'backward' }] };
    const ids = dataEventIds(cy, g2);
    expect(ids).toContain('A__B');
    expect(cy.getElementById('A__B').data('direction')).toBe('backward');
  });
});
