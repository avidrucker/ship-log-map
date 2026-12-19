// src/graph/cyAdapter.drag.test.js
// A node drag must not restyle the rest of the graph.
// Writing a flag with the core setter `cy.scratch(key, value)` makes Cytoscape run
// cy.updateStyle() → every element is restyled. That was done on every 'drag' event
// (i.e. every mousemove), so dragging one node re-ran style.apply() for the whole map
// each frame.
import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain, wireEvents } from './cytoscapeAdapter.js';
import { TEST_ICON_SVG } from '../../constants/testAssets.js';

const graph = {
  mapName: 't', cdnBaseUrl: '', notes: {},
  nodes: [
    { id: 'A', title: 'A', x: 0, y: 0, imageUrl: TEST_ICON_SVG },
    { id: 'B', title: 'B', x: 300, y: 0, imageUrl: TEST_ICON_SVG },
    { id: 'C', title: 'C', x: 600, y: 0, imageUrl: TEST_ICON_SVG },
  ],
  edges: [{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }],
};

function setup() {
  const cy = cytoscape({ headless: true, styleEnabled: true, elements: buildElementsFromDomain(graph, { mode: 'editing' }) });
  const el = document.createElement('div');
  cy.container = () => el; // headless has no DOM container; wireEvents attaches wheel/touch listeners to it
  wireEvents(cy, {}, 'editing');
  const styled = [];
  cy.on('style', e => styled.push(e.target.id()));
  return { cy, styled };
}

describe('dragging a node does not restyle unrelated elements', () => {
  test('control: a real style change on C is observed by the probe', () => {
    const { cy, styled } = setup();
    cy.getElementById('C__entry').addClass('search-glow');
    expect(styled).toContain('C__entry');
  });

  test('grab + 20 drag events + free on A never restyles B, C or the edge', () => {
    const { cy, styled } = setup();
    const a = cy.getElementById('A');
    a.emit('grab');
    for (let i = 0; i < 20; i++) a.emit('drag');
    a.emit('free');
    const unrelated = styled.filter(id => !id.startsWith('A'));
    expect(unrelated).toEqual([]);
  });

  test('the dragging flag is still tracked for overlay code', () => {
    const { cy } = setup();
    const a = cy.getElementById('A');
    a.emit('grab');
    expect(!!cy.scratch('_overlay_dragging')).toBe(true);
    a.emit('free');
    expect(!!cy.scratch('_overlay_dragging')).toBe(false);
  });
});
