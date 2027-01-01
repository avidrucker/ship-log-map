// Regression guards for the background image node (issue 74; behaviour from PR 1 and PR 3).
// Real headless Cytoscape with the app's stylesheet. Each test names the rule it guards;
// the prove arms (which code change turns each test red) are recorded in the PR.

import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import styles from './stylesheet.js';
import { buildElementsFromDomain } from './cytoscapeAdapter.js';
import { ensureBgNode, removeBgNode } from './backgroundNode.js';
import { TEST_ICON_SVG } from '../../shared/testAssets.js';

const BG_ID = '__background_image_node__';
const IMG = TEST_ICON_SVG;

const graph = {
  mapName: 't', cdnBaseUrl: '', notes: {},
  nodes: [
    { id: 'A', title: 'A', x: 0, y: 0, size: 'regular', color: 'gray', imageUrl: IMG },
    { id: 'B', title: 'B', x: 300, y: 0, size: 'double', color: 'gray', imageUrl: IMG },
  ],
  edges: [{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }],
};

function mount({ withGraph = false } = {}) {
  return cytoscape({
    headless: true,
    styleEnabled: true,
    style: styles,
    layout: { name: 'preset' },
    elements: withGraph ? buildElementsFromDomain(graph, { mode: 'editing' }) : [],
  });
}

const bg = (cy) => cy.getElementById(BG_ID);
const shown = (cy) => {
  const n = bg(cy);
  return {
    position: { ...n.position() },
    width: n.numericStyle('width'),
    height: n.numericStyle('height'),
    bgAlpha: n.data('bgAlpha'),
    imageUrl: n.data('imageUrl'),
  };
};

describe('ensureBgNode: geometry from offset and scale', () => {
  // The image is treated as 10000 x 10000 world units at scale 1, with (tx, ty) its top-left.
  test.each([
    ['origin, scale 1', { tx: 0, ty: 0, s: 1 }, { x: 5000, y: 5000 }, 10000],
    ['offset, scale 1', { tx: 100, ty: -40, s: 1 }, { x: 5100, y: 4960 }, 10000],
    ['offset, scale 0.5', { tx: 100, ty: -40, s: 0.5 }, { x: 2600, y: 2460 }, 5000],
    ['no calibration uses 0, 0, 1', {}, { x: 5000, y: 5000 }, 10000],
  ])('%s', (_name, calibration, position, size) => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration });
    expect(shown(cy)).toMatchObject({ position, width: size, height: size });
  });
});

describe('ensureBgNode: opacity', () => {
  test.each([[100, 1], [40, 0.4], [0, 0]])('%i%% -> bgAlpha %d, read by the stylesheet', (pct, alpha) => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: pct, calibration: {} });
    expect(bg(cy).data('bgAlpha')).toBe(alpha);
    expect(bg(cy).numericStyle('background-image-opacity')).toEqual([alpha]);
  });

  test('opacity defaults to 100%', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, calibration: {} });
    expect(bg(cy).data('bgAlpha')).toBe(1);
  });
});

describe('ensureBgNode: shown and hidden', () => {
  test('control: visible with an image creates one locked, unselectable, ungrabbable node', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    expect(bg(cy).length).toBe(1);
    expect({ locked: bg(cy).locked(), selectable: bg(cy).selectable(), grabbable: bg(cy).grabbable() })
      .toEqual({ locked: true, selectable: false, grabbable: false });
  });

  test.each([
    ['visible false', { imageUrl: IMG, visible: false }],
    ['no image', { imageUrl: null, visible: true }],
    ['empty image', { imageUrl: '', visible: true }],
  ])('%s removes an existing node', (_name, args) => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    ensureBgNode(cy, { opacity: 100, calibration: {}, ...args });
    expect(bg(cy).length).toBe(0);
  });

  test('hidden from the start creates nothing', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: false, opacity: 100, calibration: {} });
    expect(cy.nodes().length).toBe(0);
  });

  test('removeBgNode removes it, and does nothing when there is none', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    removeBgNode(cy);
    expect(bg(cy).length).toBe(0);
    expect(() => removeBgNode(cy)).not.toThrow();
  });
});

describe('ensureBgNode: changing settings updates the one node', () => {
  test('new offset, scale, opacity and image: same single node, moved, resized, still locked', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: { tx: 0, ty: 0, s: 1 } });
    const other = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
    ensureBgNode(cy, { imageUrl: other, visible: true, opacity: 30, calibration: { tx: 10, ty: 20, s: 2 } });
    expect(cy.nodes().length).toBe(1);
    expect(shown(cy)).toEqual({ position: { x: 10010, y: 10020 }, width: 20000, height: 20000, bgAlpha: 0.3, imageUrl: other });
    expect(bg(cy).locked()).toBe(true);
  });
});

describe("background's place in Cytoscape's draw order (sortByZIndex, what its renderer uses)", () => {
  const drawOrder = (cy) => cy.elements().sortByZIndex().map(e => e.id());

  test('drawn below every entry node (the node images)', () => {
    const cy = mount({ withGraph: true });
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    const order = drawOrder(cy);
    const bgAt = order.indexOf(BG_ID);
    const entries = cy.nodes('.entry').map(n => order.indexOf(n.id()));
    expect(entries.length).toBe(2);
    expect(entries.every(i => i > bgAt)).toBe(true);
  });

  test('control: still below the entry nodes when a node is added after it', () => {
    const cy = mount({ withGraph: true });
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    cy.add([
      { group: 'nodes', data: { id: 'late' }, position: { x: 0, y: 0 }, classes: 'entry-parent' },
      { group: 'nodes', data: { id: 'late__entry', parent: 'late' }, position: { x: 0, y: 0 }, classes: 'entry' },
    ]);
    const order = drawOrder(cy);
    expect(order.indexOf('late__entry')).toBeGreaterThan(order.indexOf(BG_ID));
  });

  // Current behaviour, pinned as-is: edges and parent boxes are drawn BEFORE (under) the
  // background, because Cytoscape puts childless nodes in its top layer (issue 75 asks
  // whether that is wanted). If issue 75 changes this, this test changes with it.
  test('current order: edge, parent boxes, background, then entries (double-size below regular)', () => {
    const cy = mount({ withGraph: true });
    ensureBgNode(cy, { imageUrl: IMG, visible: true, opacity: 100, calibration: {} });
    // B is double-size: its entry has z-index 11, A's (regular) has 12, so B's is drawn first.
    expect(drawOrder(cy)).toEqual(['A__B', 'A', 'B', BG_ID, 'B__entry', 'A__entry']);
  });
});
