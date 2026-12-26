// src/contexts/map/domain/mapNormalization.test.js
// normalizeGraphData: node positions (GitHub issue 43, issue 44).
import { describe, test, expect } from '@jest/globals';
import { normalizeGraphData } from './mapNormalization.js';

describe('normalizeGraphData node positions', () => {
  test('a node missing x or y gets 0 for the missing one; given numbers are kept (0 included)', () => {
    const out = normalizeGraphData({ nodes: [
      { id: 'a', x: 111, y: 222 },
      { id: 'b' },
      { id: 'c', x: 5 },
      { id: 'd', x: 0, y: 0 },
      { id: 'e', x: '7', y: null },
    ], edges: [] });
    expect(out.nodes.map(n => [n.id, n.x, n.y])).toEqual([
      ['a', 111, 222], ['b', 0, 0], ['c', 5, 0], ['d', 0, 0], ['e', 0, 0],
    ]);
  });

  test('the input map is not changed', () => {
    const input = { nodes: [{ id: 'b' }], edges: [] };
    normalizeGraphData(input);
    expect(input.nodes[0]).toEqual({ id: 'b' });
  });
});
