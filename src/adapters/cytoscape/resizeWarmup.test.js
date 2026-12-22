// src/adapters/cytoscape/resizeWarmup.test.js
import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import styles from './stylesheet.js';
import { warmUpResizePath, removeWarmupElements, WARMUP_ID } from './resizeWarmup.js';
import { syncElements } from './sync.js';

const GRAPH = {
  nodes: [
    { id: 'A', title: 'A', x: 0, y: 0, size: 'regular', color: 'gray', imageUrl: 'unspecified' },
    { id: 'B', title: 'B', x: 200, y: 0, size: 'double', color: 'gray', imageUrl: 'unspecified' },
  ],
  edges: [{ source: 'A', target: 'B', direction: 'forward' }],
  notes: {},
};

function makeCy() {
  const cy = cytoscape({ headless: true, styleEnabled: true, style: styles, layout: { name: 'preset' } });
  syncElements(cy, GRAPH, { mode: 'editing' });
  return cy;
}
const snapshot = (cy) => cy.elements().map(e => ({ id: e.id(), data: { ...e.data() }, pos: e.isNode() ? { ...e.position() } : null, parent: e.isNode() ? e.data('parent') : null })).sort((a, b) => a.id.localeCompare(b.id));
const FAST = { transitionMs: 5 };

describe('warmUpResizePath', () => {
  test('resizes an invisible, non-interactive copy and leaves the graph exactly as it was', async () => {
    const cy = makeCy();
    const before = snapshot(cy);
    const p = warmUpResizePath(cy, FAST);
    // While running: the copy exists, is marked, invisible, ignores events, can't be selected or grabbed.
    const copy = cy.getElementById(WARMUP_ID);
    const entry = cy.getElementById(`${WARMUP_ID}__entry`);
    expect(copy.nonempty() && entry.nonempty()).toBe(true);
    expect(copy.data('__warmup')).toBe(true);
    expect(entry.data('__warmup')).toBe(true);
    expect(copy.hasClass('entry-parent')).toBe(true);
    expect(copy.style('opacity')).toBe('0');
    expect(entry.style('opacity')).toBe('0');
    expect(copy.style('events')).toBe('no');
    expect(copy.selectable() || copy.grabbable()).toBe(false);
    expect(copy.data('size')).toBe('double'); // first step: regular → double, started synchronously
    expect(await p).toBe(true);
    expect(cy.getElementById(WARMUP_ID).empty()).toBe(true);
    expect(cy.getElementById(`${WARMUP_ID}__entry`).empty()).toBe(true);
    expect(snapshot(cy)).toEqual(before);
  });

  test('runs once per Cytoscape instance', async () => {
    const cy = makeCy();
    expect(await warmUpResizePath(cy, FAST)).toBe(true);
    expect(await warmUpResizePath(cy, FAST)).toBe(false);
    expect(await warmUpResizePath(makeCy(), FAST)).toBe(true);
  });

  test('concurrent calls share one run', async () => {
    const cy = makeCy();
    const a = warmUpResizePath(cy, FAST);
    const b = warmUpResizePath(cy, FAST);
    expect(a).toBe(b);
    expect(await a).toBe(true);
  });

  test('if the copy is removed mid-run, it stops without error and may run again later', async () => {
    const cy = makeCy();
    const p = warmUpResizePath(cy, FAST);
    removeWarmupElements(cy);
    expect(await p).toBe(false);
    expect(await warmUpResizePath(cy, FAST)).toBe(true);
  });

  test('control: an empty graph does nothing and can warm up once nodes exist', async () => {
    const cy = cytoscape({ headless: true, styleEnabled: true, style: styles });
    expect(await warmUpResizePath(cy, FAST)).toBe(false);
    syncElements(cy, GRAPH, { mode: 'editing' });
    expect(await warmUpResizePath(cy, FAST)).toBe(true);
  });

  test('a data-only sync during the warm-up stays data-only (no rebuild) and the warm-up completes', async () => {
    const cy = makeCy();
    const hostA = cy.getElementById('A');
    const p = warmUpResizePath(cy, FAST);
    expect(cy.getElementById(WARMUP_ID).nonempty()).toBe(true);
    syncElements(cy, { ...GRAPH, nodes: GRAPH.nodes.map(n => (n.id === 'B' ? { ...n, color: 'red' } : n)) }, { mode: 'editing' });
    expect(cy.getElementById('A').same(hostA)).toBe(true); // same element object: no teardown/re-add
    expect(cy.getElementById('B').data('color')).toBe('red');
    expect(await p).toBe(true);
    expect(cy.getElementById(WARMUP_ID).empty()).toBe(true);
  });

  test('a structural sync during the warm-up removes the copy and stops the warm-up', async () => {
    const cy = makeCy();
    const p = warmUpResizePath(cy, FAST);
    syncElements(cy, { ...GRAPH, nodes: [...GRAPH.nodes, { id: 'C', title: 'C', x: 400, y: 0, size: 'regular', color: 'gray', imageUrl: 'unspecified' }] }, { mode: 'editing' });
    expect(cy.getElementById(WARMUP_ID).empty()).toBe(true);
    expect(cy.nodes('.entry-parent').map(n => n.id()).sort()).toEqual(['A', 'B', 'C']);
    expect(await p).toBe(false);
  });
});
