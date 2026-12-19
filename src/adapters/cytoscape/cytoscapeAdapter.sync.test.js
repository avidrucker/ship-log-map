// src/graph/cyAdapter.sync.test.js
// syncElements must take the cheap "data-only" path when the domain graph's ids are
// unchanged — regardless of which overlay badges (note counts, unseen "!") exist.
// Overlay badges are created by overlayManager, not by buildElementsFromDomain, so
// they must not make the structural diff think nodes were added or removed.
import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain, syncElements, updateOverlays } from './cytoscapeAdapter.js';
import { TEST_ICON_SVG } from '../../constants/testAssets.js';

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
