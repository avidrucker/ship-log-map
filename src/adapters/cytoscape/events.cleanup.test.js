// src/adapters/cytoscape/events.cleanup.test.js
// wireEvents' cleanup must remove only the listeners wireEvents added.
// It used to call cy.removeListener('*'), which removes EVERY listener on the instance,
// including mount.js's cy.on('destroy') handler that unsubscribes the instance from
// imageLoader's placeholder listeners. With that handler gone, every unmounted
// Cytoscape instance stayed reachable (GitHub #40).
import { describe, test, expect, jest } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain, wireEvents } from './cytoscapeAdapter.js';
import { TEST_ICON_SVG } from '../../shared/testAssets.js';

const graph = {
  mapName: 't', cdnBaseUrl: '', notes: {},
  nodes: [
    { id: 'A', title: 'A', x: 0, y: 0, imageUrl: TEST_ICON_SVG },
    { id: 'B', title: 'B', x: 300, y: 0, imageUrl: TEST_ICON_SVG },
  ],
  edges: [{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }],
};

// CytoscapeGraph passes callbacks as React refs ({ current: fn }).
const ref = (fn) => ({ current: fn });

function setup() {
  const cy = cytoscape({ headless: true, styleEnabled: true, elements: buildElementsFromDomain(graph, { mode: 'editing' }) });
  const el = document.createElement('div');
  cy.container = () => el; // headless has no DOM container; wireEvents attaches DOM listeners to it
  return { cy, el };
}

describe('wireEvents cleanup', () => {
  test('keeps listeners that other code registered (destroy, tap, position, data)', () => {
    const { cy } = setup();
    const seen = [];
    cy.on('destroy', () => seen.push('destroy'));
    cy.on('tap', () => seen.push('tap'));
    cy.on('position', 'node', () => seen.push('position'));
    cy.on('data', 'node', () => seen.push('data'));

    const cleanup = wireEvents(cy, {}, 'editing');
    cleanup();

    cy.getElementById('A').position({ x: 5, y: 5 });
    cy.getElementById('A').data('size', 'double');
    cy.emit('tap');
    cy.destroy();
    // (moving compound node A also moves its entry child, so 'position' can fire twice)
    expect([...new Set(seen)]).toEqual(['position', 'data', 'tap', 'destroy']);
  });

  test('control: its own handlers are removed (no callbacks after cleanup)', () => {
    const { cy } = setup();
    const onNodeClick = jest.fn();
    const onBackgroundClick = jest.fn();
    const onNodeSelectionChange = jest.fn();
    const cleanup = wireEvents(cy, { onNodeClick: ref(onNodeClick), onBackgroundClick: ref(onBackgroundClick), onNodeSelectionChange: ref(onNodeSelectionChange) }, 'editing');

    cy.getElementById('A').emit('tap');
    expect(onNodeClick).toHaveBeenCalledTimes(1); // wired: the callback fires

    cleanup();
    onNodeClick.mockClear(); onBackgroundClick.mockClear(); onNodeSelectionChange.mockClear();
    cy.getElementById('A').emit('tap');
    cy.emit('tap');
    cy.getElementById('A').select();
    expect(onNodeClick).not.toHaveBeenCalled();
    expect(onBackgroundClick).not.toHaveBeenCalled();
    expect(onNodeSelectionChange).not.toHaveBeenCalled();
  });

  test('control: its DOM listeners are removed from the container', () => {
    const { cy, el } = setup();
    const added = []; const removed = [];
    const add = el.addEventListener.bind(el); const rem = el.removeEventListener.bind(el);
    el.addEventListener = (t, fn, o) => { added.push([t, fn]); add(t, fn, o); };
    el.removeEventListener = (t, fn, o) => { removed.push([t, fn]); rem(t, fn, o); };
    const cleanup = wireEvents(cy, {}, 'editing');
    cleanup();
    expect(added.length).toBeGreaterThan(0);
    for (const [t, fn] of added) expect(removed.some(([rt, rfn]) => rt === t && rfn === fn)).toBe(true);
  });

  test('wiring again after cleanup works (mode switch) and fires each callback once', () => {
    const { cy } = setup();
    const first = jest.fn(); const second = jest.fn();
    wireEvents(cy, { onNodeClick: ref(first) }, 'editing')();
    wireEvents(cy, { onNodeClick: ref(second) }, 'editing');
    cy.getElementById('A').emit('tap');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
