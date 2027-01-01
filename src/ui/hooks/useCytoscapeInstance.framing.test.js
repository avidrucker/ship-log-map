// Characterization tests for fitToSelection's framing math (issue 66).
//
// They pin the exact zoom and pan that the CURRENT code produces, so the math can be
// moved into contexts/camera/domain without changing behaviour. Real headless
// Cytoscape supplies positions, sizes and bounding boxes; only the container size
// (cy.width/cy.height, which are 0 when headless) is set by the test.
//
// Numbers in these tests describe current behaviour, not a rule anyone chose.
// Issue 67 asks whether the multi-element branch is right; it is pinned as-is here.

import { describe, test, expect } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';
import cytoscape from 'cytoscape';
import { useCytoscapeInstance } from './useCytoscapeInstance';

const W = 1000;
const H = 800;

function makeCy({ zoom = 1, width = W, height = H } = {}) {
  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: 'preset' },
    elements: [
      { data: { id: 'reg', size: 'regular' }, position: { x: 100, y: 200 } },
      { data: { id: 'half', size: 'half' }, position: { x: -50, y: 40 } },
      { data: { id: 'dbl', size: 'double' }, position: { x: 500, y: -300 } },
      { data: { id: 'nosize' }, position: { x: 10, y: 20 } },
      { data: { id: 'odd', size: 'huge' }, position: { x: 0, y: 0 } },
      { data: { id: 'p' }, position: { x: 0, y: 0 } },
      { data: { id: 'q' }, position: { x: 30, y: 20 } },
      { data: { id: 'far' }, position: { x: 2000, y: 1000 } },
      { data: { id: 'short', source: 'p', target: 'q' } },
      { data: { id: 'long', source: 'p', target: 'far' } },
    ],
  });
  cy.width = () => width;
  cy.height = () => height;
  cy.zoom(zoom);
  cy.pan({ x: 0, y: 0 });
  return cy;
}

async function frame(ids, options = {}, cyOptions = {}, cy = makeCy(cyOptions)) {
  const { result } = renderHook(() => useCytoscapeInstance());
  act(() => result.current.setCytoscapeInstance(cy));
  let ok;
  await act(async () => {
    ok = await result.current.fitToSelection(ids, { animate: false, saveCamera: false, ...options });
  });
  return { ok, zoom: cy.zoom(), pan: { ...cy.pan() } };
}

// Expected values were read from the current code's output, then hand-checked for
// 'reg': target area is the top half (1000 x 400); desired size min(400, 1000) * 0.7 = 280;
// zoom 280 / 175 = 1.6; pan = (500 - 100 * 1.6, 200 - 200 * 1.6) = (340, -120).
const cases = [
  ['regular node, top half', ['reg'], {}, {}, 1.6, { x: 340, y: -120 }],
  ['regular node, bottom half', ['reg'], { targetHalf: 'bottom' }, {}, 1.6, { x: 340, y: 280 }],
  ['half node', ['half'], {}, {}, 2.3333333333333335, { x: 616.6666666666666, y: 106.66666666666666 }],
  ['double node', ['dbl'], {}, {}, 0.8235294117647058, { x: 88.23529411764707, y: 447.0588235294117 }],
  ['node with no size reads as regular', ['nosize'], {}, {}, 1.6, { x: 484, y: 168 }],
  ['node with an unknown size uses regular numbers', ['odd'], {}, {}, 1.6, { x: 500, y: 200 }],
  // Short edge, padding 50: the 100 px minimum box height gives (400 - 100) / 100 = 3.
  ['short edge: 100 px minimum height', ['short'], {}, {}, 3, { x: 455, y: 170 }],
  ['short edge, padding 0: 3.0 cap', ['short'], { padding: 0 }, {}, 3, { x: 455, y: 170 }],
  ['short edge, narrow container: 100 px minimum width', ['short'], {}, { width: 200 }, 1, { x: 85, y: 190 }],
  ['short edge, padding 80', ['short'], { padding: 80 }, {}, 2.4, { x: 464, y: 176 }],
  ['long edge', ['long'], {}, {}, 0.29850746268656714, { x: 201.49253731343288, y: 50.74626865671644 }],
  ['several elements, current zoom 1', ['p', 'q', 'far'], {}, {}, 0.29069767441860467, { x: 209.30232558139534, y: 54.65116279069767 }],
  // Twice the zoom-1 result: the branch multiplies by cy.zoom() (issue 67). Pinned as-is.
  ['several elements, current zoom 2', ['p', 'q', 'far'], {}, { zoom: 2 }, 0.5813953488372093, { x: -81.39534883720933, y: -90.69767441860466 }],
  ["one node with zoomLevel 'fit'", ['reg'], { zoomLevel: 'fit' }, {}, 9.375, { x: -437.5, y: -1675 }],
];

describe('fitToSelection framing (characterization, issue 66)', () => {
  test.each(cases)('%s', async (_name, ids, options, cyOptions, zoom, pan) => {
    const result = await frame(ids, options, cyOptions);
    expect(result).toEqual({ ok: true, zoom, pan });
  });

  test.each([
    ['no matching element', ['nope']],
    ['empty id list', []],
  ])('%s: returns false and leaves the camera alone', async (_name, ids) => {
    expect(await frame(ids)).toEqual({ ok: false, zoom: 1, pan: { x: 0, y: 0 } });
  });

  // Side effect of the current code (issue 68 asks whether it is wanted): framing one
  // edge writes the edge's box center into the object edge.position() returns.
  test("framing one edge writes the box center into the edge's position()", async () => {
    const cy = makeCy();
    const edge = cy.getElementById('short');
    const bb = edge.boundingBox();
    expect(edge.position()).toEqual({ x: 0, y: 0 });
    await frame(['short'], {}, {}, cy);
    expect(edge.position()).toEqual({ x: bb.x1 + bb.w / 2, y: bb.y1 + bb.h / 2 });
  });

  test("framing one node leaves its position() unchanged", async () => {
    const cy = makeCy();
    await frame(['reg'], {}, {}, cy);
    expect(cy.getElementById('reg').position()).toEqual({ x: 100, y: 200 });
  });
});
