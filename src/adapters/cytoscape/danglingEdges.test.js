// src/adapters/cytoscape/danglingEdges.test.js
// A map can hold an edge whose source or target node doesn't exist (hand-edited JSON
// loaded by URL or CDN, which aren't validated). Cytoscape throws when asked to create
// such an edge, which used to leave the app with no graph at all, also after reloads
// because the map was already saved.
import { describe, test, expect, jest } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain } from './elements.js';
import { syncElements } from './sync.js';

const NODES = [
  { id: 'A', title: 'A', x: 0, y: 0, size: 'regular', color: 'gray', imageUrl: 'unspecified' },
  { id: 'B', title: 'B', x: 200, y: 0, size: 'regular', color: 'gray', imageUrl: 'unspecified' },
];
const GOOD = { id: 'A__B', source: 'A', target: 'B', direction: 'forward' };
const DANGLING = [
  { id: 'A__Ghost', source: 'A', target: 'Ghost', direction: 'forward' },
  { id: 'Ghost__B', source: 'Ghost', target: 'B', direction: 'forward' },
];
const graphWith = (edges) => ({ nodes: NODES, edges, notes: {} });

describe('edges whose endpoints are missing', () => {
  test('buildElementsFromDomain leaves them out and keeps every valid edge', () => {
    const els = buildElementsFromDomain(graphWith([GOOD, ...DANGLING]), { mode: 'editing' });
    expect(els.filter(e => e.group === 'edges').map(e => e.data.id)).toEqual(['A__B']);
  });

  test('Cytoscape can be created from the elements (it threw before)', () => {
    const els = buildElementsFromDomain(graphWith([GOOD, ...DANGLING]), { mode: 'editing' });
    expect(() => cytoscape({ headless: true, elements: els })).not.toThrow();
  });

  test('syncElements renders the graph, and a second identical sync is data-only (no rebuild)', () => {
    const cy = cytoscape({ headless: true, styleEnabled: true });
    const g = graphWith([GOOD, ...DANGLING]);
    syncElements(cy, g, { mode: 'editing' });
    expect(cy.nodes('.entry-parent').map(n => n.id()).sort()).toEqual(['A', 'B']);
    expect(cy.edges().map(e => e.id())).toEqual(['A__B']);
    const a = cy.getElementById('A');
    syncElements(cy, { ...g }, { mode: 'editing' });
    expect(cy.getElementById('A').same(a)).toBe(true);
  });

  test('a warning names each skipped edge', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      buildElementsFromDomain(graphWith([GOOD, ...DANGLING]), { mode: 'editing' });
      const text = warn.mock.calls.map(c => c.join(' ')).join('\n');
      expect(text).toMatch(/A__Ghost/);
      expect(text).toMatch(/Ghost__B/);
    } finally {
      warn.mockRestore();
    }
  });

  test('control: a graph without dangling edges is built unchanged', () => {
    const els = buildElementsFromDomain(graphWith([GOOD]), { mode: 'editing' });
    expect(els.filter(e => e.group === 'edges').map(e => e.data)).toEqual([{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }]);
    expect(() => cytoscape({ headless: true, elements: els })).not.toThrow();
  });
});
