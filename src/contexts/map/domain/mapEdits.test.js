// src/contexts/map/domain/mapEdits.test.js
import { describe, test, expect } from '@jest/globals';
import {
  moveNode, makeUntitledNode, appendNode, deleteNodes, deleteEdges, addEdgeIfMissing,
  setEdgeDirection, setNodeSize, setNodesColor, replaceNodes,
  orientationAfterLeftTurn, orientationAfterMapRotation, nextNodeSize, nextEdgeDirection,
} from './mapEdits.js';

const g = () => ({
  mapName: 'm', orientation: 0,
  nodes: [
    { id: 'A', title: 'A', x: 0, y: 0, size: 'regular', color: 'gray' },
    { id: 'B', title: 'B', x: 10, y: 0, size: 'regular', color: 'gray' },
    { id: 'C', title: 'C', x: 20, y: 0, size: 'regular', color: 'gray' },
  ],
  edges: [
    { id: 'A__B', source: 'A', target: 'B', direction: 'forward' },
    { id: 'B__C', source: 'B', target: 'C', direction: 'forward' },
  ],
  notes: { A: ['a'], B: ['b'], A__B: ['ab'], B__C: ['bc'] },
});

// Each operation must leave its input untouched.
const frozen = (x) => JSON.stringify(x);

describe('node edits', () => {
  test('moveNode moves only that node', () => {
    const before = g(); const snap = frozen(before);
    const next = moveNode(before, 'B', { x: 5, y: 6 });
    expect(next.nodes.map(n => [n.id, n.x, n.y])).toEqual([['A', 0, 0], ['B', 5, 6], ['C', 20, 0]]);
    expect(next.edges).toBe(before.edges);
    expect(frozen(before)).toBe(snap);
  });

  test('makeUntitledNode picks the first id/title not used and rounds the centre', () => {
    expect(makeUntitledNode([], { x: 1.4, y: -2.6 })).toEqual(
      { id: 'untitled1', title: 'untitled1', size: 'regular', color: 'gray', x: 1, y: -3, imageUrl: 'unspecified' });
    const taken = [{ id: 'untitled1', title: 'x' }, { id: 'y', title: 'untitled2' }];
    expect(makeUntitledNode(taken, { x: 0, y: 0 }).id).toBe('untitled3');
  });

  test('control: appendNode adds a new id at the end', () => {
    const next = appendNode(g(), { id: 'D' });
    expect(next.nodes.map(n => n.id)).toEqual(['A', 'B', 'C', 'D']);
  });

  test('appendNode with an id that already exists changes nothing (same object)', () => {
    const before = g();
    expect(appendNode(before, { id: 'B', title: 'dup' })).toBe(before);
  });

  test('setNodeSize and setNodesColor touch only the named nodes', () => {
    expect(setNodeSize(g(), 'A', 'double').nodes.map(n => n.size)).toEqual(['double', 'regular', 'regular']);
    expect(setNodesColor(g(), ['A', 'C'], 'blue').nodes.map(n => n.color)).toEqual(['blue', 'gray', 'blue']);
  });

  test('replaceNodes swaps the node list only', () => {
    const before = g();
    const next = replaceNodes(before, [{ id: 'Z' }]);
    expect(next.nodes).toEqual([{ id: 'Z' }]);
    expect(next.edges).toBe(before.edges);
  });
});

describe('delete', () => {
  test('deleteNodes removes nodes, incident edges and all their notes', () => {
    const before = g(); const snap = frozen(before);
    const next = deleteNodes(before, ['A']);
    expect(next.nodes.map(n => n.id)).toEqual(['B', 'C']);
    expect(next.edges.map(e => e.id)).toEqual(['B__C']);
    expect(next.notes).toEqual({ B: ['b'], B__C: ['bc'] });
    expect(frozen(before)).toBe(snap);
  });

  test('deleteNodes with no notes affected keeps the same notes object', () => {
    const before = { ...g(), notes: { C: ['c'] } };
    expect(deleteNodes(before, ['A']).notes).toBe(before.notes);
  });

  test('deleteEdges removes edges and their notes only', () => {
    const next = deleteEdges(g(), ['A__B']);
    expect(next.edges.map(e => e.id)).toEqual(['B__C']);
    expect(next.notes).toEqual({ A: ['a'], B: ['b'], B__C: ['bc'] });
  });

  test('missing notes object is tolerated', () => {
    const before = { ...g(), notes: undefined };
    expect(deleteNodes(before, ['A']).notes).toBeUndefined();
    expect(deleteEdges(before, ['A__B']).notes).toBeUndefined();
  });
});

describe('edges', () => {
  test('addEdgeIfMissing adds a forward edge with the standard id', () => {
    const next = addEdgeIfMissing(g(), 'A', 'C');
    expect(next.edges.at(-1)).toEqual({ id: 'A__C', source: 'A', target: 'C', direction: 'forward' });
  });
  test('an existing edge returns the same graph object (no re-render)', () => {
    const before = g();
    expect(addEdgeIfMissing(before, 'A', 'B')).toBe(before);
  });
  test('the reverse direction counts as a different edge', () => {
    expect(addEdgeIfMissing(g(), 'B', 'A').edges.map(e => e.id)).toEqual(['A__B', 'B__C', 'B__A']);
  });
  test('setEdgeDirection changes only that edge', () => {
    expect(setEdgeDirection(g(), 'B__C', 'bidirectional').edges.map(e => e.direction)).toEqual(['forward', 'bidirectional']);
  });
});

describe('orientation', () => {
  test.each([[0, 270], [90, 0], [270, 180]])('left turn from %i is %i', (o, want) => expect(orientationAfterLeftTurn(o)).toBe(want));
  test.each([[0, 90], [270, 0], [-90, 0], [450, 180]])('map rotation from %i is %i', (o, want) => expect(orientationAfterMapRotation(o)).toBe(want));
});

describe('double-click cycles', () => {
  const sizes = [['regular', 'double'], ['double', 'half'], ['half', 'regular'], ['huge', 'regular'], [undefined, 'regular']];
  const directions = [['forward', 'backward'], ['backward', 'bidirectional'], ['bidirectional', 'forward'], ['sideways', 'forward'], [undefined, 'forward']];
  test.each(sizes)('size %s -> %s', (from, to) => expect(nextNodeSize(from)).toBe(to));
  test.each(directions)('direction %s -> %s', (from, to) => expect(nextEdgeDirection(from)).toBe(to));
});
