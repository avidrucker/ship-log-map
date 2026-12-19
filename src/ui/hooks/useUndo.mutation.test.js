// src/hooks/useUndo.mutation.test.js
// Kills useUndo mutants that survived: null Cytoscape instance, stale callbacks after
// state changes, and real compound-node position restore (not just a mock call log).
import { jest } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';
import cytoscape from 'cytoscape';
import { useUndo } from './useUndo.js';
import { ACTION_TYPES } from '../state/appStateReducer.js';

const snapshot = { nodes: [{ id: 'A', x: 100, y: 50 }], edges: [], notes: {}, orientation: 0 };
const noop = () => {};

test('undo works before Cytoscape has mounted (getCytoscapeInstance → null)', () => {
  const setGraphData = jest.fn();
  const { result } = renderHook(() => useUndo({ undo: { lastGraphState: snapshot } }, noop, () => null, noop));
  let ok;
  expect(() => act(() => { ok = result.current.applyUndoIfAvailable(setGraphData); })).not.toThrow();
  expect(ok).toBe(true);
  expect(setGraphData).toHaveBeenCalledWith(snapshot);
});

test('a snapshot without nodes does not touch Cytoscape', () => {
  const getElementById = jest.fn();
  const { result } = renderHook(() => useUndo({ undo: { lastGraphState: { edges: [] } } }, noop, () => ({ getElementById }), noop));
  act(() => { result.current.applyUndoIfAvailable(noop); });
  expect(getElementById).not.toHaveBeenCalled();
});

test('missing undo slice is treated as "nothing to undo"', () => {
  const { result } = renderHook(() => useUndo({}, noop, () => null, noop));
  expect(result.current.canUndo).toBe(false);
  expect(result.current.applyUndoIfAvailable(noop)).toBe(false);
});

describe('callbacks track the latest props', () => {
  test('applyUndoIfAvailable sees a checkpoint saved after the first render', () => {
    const setGraphData = jest.fn();
    const { result, rerender } = renderHook(({ s }) => useUndo(s, noop, () => null, noop),
      { initialProps: { s: { undo: { lastGraphState: null } } } });
    expect(result.current.applyUndoIfAvailable(setGraphData)).toBe(false);
    rerender({ s: { undo: { lastGraphState: snapshot } } });
    expect(result.current.canUndo).toBe(true);
    act(() => { result.current.applyUndoIfAvailable(setGraphData); });
    expect(setGraphData).toHaveBeenCalledWith(snapshot);
  });

  test('save/clear use the latest dispatch', () => {
    const d1 = jest.fn(); const d2 = jest.fn();
    const { result, rerender } = renderHook(({ d }) => useUndo({ undo: {} }, d, () => null, noop), { initialProps: { d: d1 } });
    rerender({ d: d2 });
    act(() => { result.current.saveUndoCheckpoint(snapshot); result.current.clearUndoState(); });
    expect(d1).not.toHaveBeenCalled();
    expect(d2.mock.calls.map(([a]) => a.type)).toEqual([ACTION_TYPES.SET_UNDO_STATE, ACTION_TYPES.CLEAR_UNDO_STATE]);
    expect(d2.mock.calls[0][0].payload).toEqual({ graphState: snapshot });
  });
});

test('restores positions on a real compound graph (parent + entry child move together)', () => {
  const cy = cytoscape({ headless: true, layout: { name: 'preset' }, elements: [
    { data: { id: 'A' } },
    { data: { id: 'A__entry', parent: 'A' }, position: { x: 0, y: 0 } },
    { data: { id: 'B' }, position: { x: 7, y: 7 } },
  ] });
  const { result } = renderHook(() => useUndo({ undo: { lastGraphState: {
    nodes: [{ id: 'A', x: 100, y: 50 }, { id: 'Gone', x: 1, y: 1 }] } } }, noop, () => cy, noop));
  act(() => { result.current.applyUndoIfAvailable(noop); });
  expect(cy.getElementById('A').position()).toEqual({ x: 100, y: 50 });
  expect(cy.getElementById('A__entry').position()).toEqual({ x: 100, y: 50 });
  expect(cy.getElementById('B').position()).toEqual({ x: 7, y: 7 }); // untouched
});
