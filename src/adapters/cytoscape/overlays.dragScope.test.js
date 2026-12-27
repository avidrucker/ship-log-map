// src/adapters/cytoscape/overlays.dragScope.test.js — issue 42.
// While a node is dragged, only the badges that follow it may be repositioned: its own
// note-count and unseen badges, and the badges of its connected edges. Every other badge
// position write is wasted work (each one dirties that badge's bounds and texture), and on a
// 504-node map those writes made most drag frames miss the 60 fps budget.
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

describe('refreshPositions scoped to moved nodes', () => {
  test('no badge outside the moved node\u2019s own and its edges\u2019 is written', () => {
    const cy = makeGraph();
    cy.getElementById('A').position({ x: 50, y: 40 });
    const writes = recordWrites(cy);
    refreshPositions(cy, { nodes: cy.getElementById('A') });
    expect(writes.filter(id => !A_BADGES.includes(id))).toEqual([]);
    // non-vacuous: the badges that had to move (A's unseen, A→B's two) were written
    expect([...new Set(writes)].sort()).toEqual(['A__B__edgeNoteCount', 'A__B__edgeUnseen', 'A__nodeUnseen']);
  });

  test('scoped and full refresh put every badge in the same place', () => {
    const scoped = makeGraph(); const full = makeGraph();
    for (const cy of [scoped, full]) cy.getElementById('A').position({ x: 50, y: 40 });
    refreshPositions(scoped, { nodes: scoped.getElementById('A') });
    refreshPositions(full);
    const pos = (cy) => Object.fromEntries(badgeIds(cy).map(id => [id, cy.getElementById(id).position()]));
    expect(pos(scoped)).toEqual(pos(full));
    // and A's note-count badge really followed A (non-vacuous: it was at (0, 0) before)
    expect(scoped.getElementById('A__nodeNoteCount').position()).toEqual({ x: 50, y: 40 });
  });

  test('a full refresh with nothing moved writes no positions', () => {
    const cy = makeGraph();
    const writes = recordWrites(cy);
    refreshPositions(cy);
    expect(writes).toEqual([]);
  });
});

describe('scope: badges of other nodes are not even visited', () => {
  // Put an unrelated badge (B's unseen badge) out of place on purpose. A scoped refresh for A
  // must leave it there; a full refresh would put it back. This tells scoped from full apart,
  // which the write counts above can't (a full refresh skips unchanged badges too).
  const offB = (cy) => { cy.getElementById('B__nodeUnseen').position({ x: -999, y: -999 }); };
  test('refreshPositions(cy, { nodes: A }) leaves B\u2019s badge untouched', () => {
    const cy = makeGraph(); offB(cy);
    cy.getElementById('A').position({ x: 50, y: 40 });
    refreshPositions(cy, { nodes: cy.getElementById('A') });
    expect(cy.getElementById('B__nodeUnseen').position()).toEqual({ x: -999, y: -999 });
  });
  test('control: a full refresh puts B\u2019s badge back', () => {
    const cy = makeGraph(); offB(cy);
    refreshPositions(cy);
    expect(cy.getElementById('B__nodeUnseen').position()).not.toEqual({ x: -999, y: -999 });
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

  test('a drag of A leaves the badges of unrelated nodes untouched (scoped, not full)', () => {
    const cy = makeGraph();
    const cleanup = attachDragBadgeUpdater(cy);
    cy.getElementById('B__nodeUnseen').position({ x: -999, y: -999 });
    cy.getElementById('A').position({ x: 80, y: 20 });
    cy.getElementById('A').emit('drag');
    flushFrames();
    expect(cy.getElementById('B__nodeUnseen').position()).toEqual({ x: -999, y: -999 });
    cleanup();
  });
});
