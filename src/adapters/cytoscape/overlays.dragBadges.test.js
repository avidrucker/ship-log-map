// src/adapters/cytoscape/overlays.dragBadges.test.js — issue 42.
// While a node is dragged, only the badges that actually move may get a position write: the
// dragged node's unseen badge and its edges' badges. Every other write is wasted work (each one
// dirties that badge's bounds and texture); on a 504-node map those writes made most drag
// frames miss the 60 fps budget.
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import cytoscape from 'cytoscape';
import { ensure, refreshPositions, attachDragBadgeUpdater } from './overlays.js';

// A→B and C→D; every node and edge has notes, in playing mode, so all 4 badge kinds exist.
function makeGraph() {
  const node = (id, x, y) => ({ group: 'nodes', data: { id }, classes: 'entry-parent', position: { x, y } });
  const cy = cytoscape({
    headless: true, styleEnabled: false,
    elements: [
      node('A', 0, 0), node('B', 300, 0), node('C', 0, 300), node('D', 300, 300),
      { group: 'edges', data: { id: 'A__B', source: 'A', target: 'B' } },
      { group: 'edges', data: { id: 'C__D', source: 'C', target: 'D' } },
    ],
  });
  ensure(cy, {
    nodeNoteCounts: { A: 1, B: 1, C: 1, D: 1 },
    edgeNoteCounts: { A__B: 1, C__D: 1 },
    visited: { nodes: [], edges: [] },
  }, 'playing');
  refreshPositions(cy); // settle every badge once
  return cy;
}
const badgeIds = (cy) => cy.nodes().filter(n => !n.hasClass('entry-parent')).map(n => n.id()).sort();
const A_BADGES = ['A__nodeNoteCount', 'A__nodeUnseen', 'A__B__edgeNoteCount', 'A__B__edgeUnseen'].sort();

// Record which elements get a position write. Start recording AFTER moving the dragged node:
// node note-count badges are compound children of their node, so Cytoscape itself moves them
// with it, and that is not a write made by the code under test.
function recordWrites(cy) {
  const writes = [];
  cy.on('position', 'node', (e) => writes.push(e.target.id()));
  return writes;
}

describe('setup control', () => {
  test('the graph has all 12 badges (4 node note-counts, 4 node unseen, 2+2 edge)', () => {
    const cy = makeGraph();
    expect(badgeIds(cy)).toHaveLength(12);
    for (const id of A_BADGES) expect(badgeIds(cy)).toContain(id);
  });
});

describe('refreshPositions writes only badges whose position changes', () => {
  test('after moving A, only A\u2019s unseen badge and A\u2192B\u2019s badges are written', () => {
    const cy = makeGraph();
    cy.getElementById('A').position({ x: 50, y: 40 });
    const writes = recordWrites(cy);
    refreshPositions(cy);
    expect([...new Set(writes)].sort()).toEqual(['A__B__edgeNoteCount', 'A__B__edgeUnseen', 'A__nodeUnseen']);
    // and they really moved (A's unseen badge sits at A's top-right corner, not where it was)
    expect(cy.getElementById('A__nodeUnseen').position().x).toBeGreaterThan(50);
  });

  test('a full refresh with nothing moved writes no positions', () => {
    const cy = makeGraph();
    const writes = recordWrites(cy);
    refreshPositions(cy);
    expect(writes).toEqual([]);
  });

  test('control: a badge out of place is put back', () => {
    const cy = makeGraph();
    const p0 = cy.getElementById('B__nodeUnseen').position();
    cy.getElementById('B__nodeUnseen').position({ x: -999, y: -999 });
    refreshPositions(cy);
    expect(cy.getElementById('B__nodeUnseen').position()).toEqual(p0);
  });
});

describe('attachDragBadgeUpdater', () => {
  let rafQueue;
  beforeEach(() => {
    rafQueue = [];
    global.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
    global.cancelAnimationFrame = () => {};
  });
  afterEach(() => { delete global.requestAnimationFrame; delete global.cancelAnimationFrame; });
  const flushFrames = () => { const q = rafQueue; rafQueue = []; q.forEach(cb => cb()); };

  test('dragging A repositions only A\u2019s badges and its edges\u2019 badges', () => {
    const cy = makeGraph();
    const cleanup = attachDragBadgeUpdater(cy);
    const writes = recordWrites(cy);
    const a = cy.getElementById('A');
    a.position({ x: 80, y: 20 });
    writes.length = 0;
    a.emit('drag');
    flushFrames();
    expect(writes.filter(id => !A_BADGES.includes(id))).toEqual([]);
    expect([...new Set(writes)].sort()).toEqual(['A__B__edgeNoteCount', 'A__B__edgeUnseen', 'A__nodeUnseen']);
    const full = makeGraph(); full.getElementById('A').position({ x: 80, y: 20 }); refreshPositions(full);
    for (const id of A_BADGES) expect(cy.getElementById(id).position()).toEqual(full.getElementById(id).position());
    cleanup();
  });

  test('dragging two nodes in one frame repositions the badges of both', () => {
    const cy = makeGraph();
    const cleanup = attachDragBadgeUpdater(cy);
    const writes = recordWrites(cy);
    cy.getElementById('A').position({ x: 80, y: 20 });
    cy.getElementById('D').position({ x: 280, y: 330 });
    writes.length = 0;
    cy.getElementById('A').emit('drag'); cy.getElementById('D').emit('drag');
    flushFrames();
    expect([...new Set(writes)].sort()).toEqual(
      ['A__B__edgeNoteCount', 'A__B__edgeUnseen', 'A__nodeUnseen', 'C__D__edgeNoteCount', 'C__D__edgeUnseen', 'D__nodeUnseen']);
    cleanup();
  });

  test('after cleanup, a drag repositions nothing', () => {
    const cy = makeGraph();
    attachDragBadgeUpdater(cy)();
    cy.getElementById('A').position({ x: 80, y: 20 });
    const writes = recordWrites(cy);
    cy.getElementById('A').emit('drag');
    flushFrames();
    expect(writes).toEqual([]);
  });
});
