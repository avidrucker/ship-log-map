// src/contexts/map/domain/mapNormalization.test.js
// Filling in missing node coordinates (GitHub #43).
import { describe, test, expect } from '@jest/globals';
import { hydrateCoordsIfMissing, normalizeGraphData } from './mapNormalization.js';

const DEFAULT = {
  nodes: [
    { id: 'a', title: 'Alpha', x: 10, y: 20 },
    { id: 'b', title: 'Beta', x: 30, y: 40 },
  ],
};
const graph = (nodes) => ({ mapName: 'm', edges: [], notes: {}, nodes });

describe('hydrateCoordsIfMissing', () => {
  test('a node without coordinates takes them from the default node with the same id', () => {
    const out = hydrateCoordsIfMissing(graph([{ id: 'a', title: 'Other' }]), DEFAULT);
    expect(out.nodes[0]).toEqual({ id: 'a', title: 'Other', x: 10, y: 20 });
  });

  test('if no id matches, it takes them from the default node with the same title', () => {
    const out = hydrateCoordsIfMissing(graph([{ id: 'zzz', title: 'Beta' }]), DEFAULT);
    expect(out.nodes[0]).toMatchObject({ x: 30, y: 40 });
  });

  test('an id match wins over a title match', () => {
    const out = hydrateCoordsIfMissing(graph([{ id: 'a', title: 'Beta' }]), DEFAULT);
    expect(out.nodes[0]).toMatchObject({ x: 10, y: 20 });
  });

  test('with no match it falls back to (0, 0)', () => {
    const out = hydrateCoordsIfMissing(graph([{ id: 'q', title: 'Q' }]), DEFAULT);
    expect(out.nodes[0]).toMatchObject({ x: 0, y: 0 });
  });

  test('a node with only x or only y counts as missing; a node with both keeps its own (the same object)', () => {
    const keep = { id: 'a', title: 'Alpha', x: 99, y: 98 };
    const out = hydrateCoordsIfMissing(graph([keep, { id: 'b', title: 'Beta', x: 5 }]), DEFAULT);
    expect(out.nodes[0]).toBe(keep);
    expect(out.nodes[1]).toMatchObject({ x: 30, y: 40 });
  });

  test('coordinates of 0 are real coordinates, not missing', () => {
    const out = hydrateCoordsIfMissing(graph([{ id: 'a', title: 'Alpha', x: 0, y: 0 }]), DEFAULT);
    expect(out.nodes[0]).toMatchObject({ x: 0, y: 0 });
  });

  test('other graph fields pass through, and the input is not changed', () => {
    const input = graph([{ id: 'a', title: 'Alpha' }]);
    const out = hydrateCoordsIfMissing(input, DEFAULT);
    expect(out).toMatchObject({ mapName: 'm', edges: [], notes: {} });
    expect(input.nodes[0].x).toBeUndefined();
  });

  test('control: without a default graph (or a graph) the input is returned unchanged', () => {
    const g = graph([{ id: 'a' }]);
    expect(hydrateCoordsIfMissing(g, null)).toBe(g);
    expect(hydrateCoordsIfMissing(null, DEFAULT)).toBe(null);
  });
});

describe('loading pipeline: normalizeGraphData then hydrateCoordsIfMissing (current behaviour)', () => {
  // useMapLoading.js and cdnMapLoader.js call hydrate AFTER normalize, and normalize already
  // writes x/y = 0 for missing coordinates. So in the app, a node without coordinates is
  // never placed at its default-map position; it always lands at (0, 0). Pinned here so a
  // change to this is deliberate; whether it should hydrate is an open question (see PR).
  test('a node without coordinates ends up at (0, 0) even when the default map has it', () => {
    const out = hydrateCoordsIfMissing(normalizeGraphData(graph([{ id: 'a', title: 'Alpha' }])), DEFAULT);
    expect(out.nodes[0]).toMatchObject({ id: 'a', x: 0, y: 0 });
  });
});
