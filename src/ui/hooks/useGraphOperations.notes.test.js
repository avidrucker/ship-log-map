// src/hooks/useGraphOperations.notes.test.js
// Deleting nodes/edges must also delete their notes. Otherwise notes are orphaned in
// saved/exported maps and silently "resurrect" when a node or edge with the same id
// (ids are derived from titles / endpoints) is created later.
import { renderHook, act } from '@testing-library/react';
import { useGraphOperations } from './useGraphOperations.js';

function setup() {
  const graph = {
    nodes: [
      { id: 'A', title: 'A', x: 0, y: 0 },
      { id: 'B', title: 'B', x: 100, y: 0 },
      { id: 'C', title: 'C', x: 200, y: 0 },
    ],
    edges: [
      { id: 'A__B', source: 'A', target: 'B', direction: 'forward' },
      { id: 'B__C', source: 'B', target: 'C', direction: 'forward' },
    ],
    notes: { A: ['a'], B: ['b'], C: ['c'], A__B: ['ab'], B__C: ['bc'] },
    orientation: 0,
  };
  const results = [];
  const params = {
    cy: () => null,
    dispatch: () => {},
    graph,
    selections: { selectedNodeIds: [], nodeSelectionOrder: [], selectedEdgeIds: [] },
    setGraphData: (fn) => { results.push(typeof fn === 'function' ? fn(graph) : fn); },
    clearCytoscapeSelections: () => {},
    updateNodeInPlace: () => {},
    getViewportCenter: () => ({ x: 0, y: 0 }),
  };
  const { result } = renderHook(() => useGraphOperations(params));
  return { ops: result, results };
}

describe('deleting graph elements also deletes their notes', () => {
  test('control: notes of untouched nodes and edges survive a node delete', () => {
    const { ops, results } = setup();
    act(() => ops.current.handleDeleteSelectedNodes(['A']));
    const g = results[0];
    expect(g.nodes.map(n => n.id)).toEqual(['B', 'C']);
    expect(g.notes.B).toEqual(['b']);
    expect(g.notes.C).toEqual(['c']);
    expect(g.notes.B__C).toEqual(['bc']);
  });

  test('node delete removes the node’s notes and notes of its connected edges', () => {
    const { ops, results } = setup();
    act(() => ops.current.handleDeleteSelectedNodes(['A']));
    const g = results[0];
    expect(g.notes).not.toHaveProperty('A');
    expect(g.notes).not.toHaveProperty('A__B');
  });

  test('edge delete removes only that edge’s notes', () => {
    const { ops, results } = setup();
    act(() => ops.current.handleDeleteSelectedEdges(['A__B']));
    const g = results[0];
    expect(g.notes).not.toHaveProperty('A__B');
    expect(Object.keys(g.notes).sort()).toEqual(['A', 'B', 'B__C', 'C']);
  });
});
