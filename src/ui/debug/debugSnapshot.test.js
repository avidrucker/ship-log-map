// src/ui/debug/debugSnapshot.test.js
import { describe, test, expect } from '@jest/globals';
import { buildDebugSnapshot } from './debugSnapshot.js';

const args = (over = {}) => ({
  positions: [],
  graphData: { nodes: [{ id: 'A', title: 'A', x: 0, y: 0 }, { id: 'B', title: 'B', x: 5, y: 5 }], edges: [{ id: 'A__B' }], notes: { A: ['n'] } },
  mode: 'editing', zoomLevel: 2, cameraPosition: { x: 1, y: 2 },
  selectedNodeIds: ['A'], nodeSelectionOrder: ['A'], selectedEdgeIds: [],
  shouldFitOnNextRender: false, loadError: null,
  noteEditingTarget: null, noteEditingType: null, noteViewingTarget: 'B', debugModalOpen: true,
  lastUndoState: null,
  ...over,
});

describe('buildDebugSnapshot', () => {
  test('without live positions, reports the stored nodes', () => {
    const snap = buildDebugSnapshot(args());
    expect(snap.nodes).toEqual(args().graphData.nodes);
    expect(snap.edges).toEqual([{ id: 'A__B' }]);
    expect(snap.notes).toEqual({ A: ['n'] });
  });

  test('live positions from Cytoscape replace stored x/y, keeping other fields', () => {
    const snap = buildDebugSnapshot(args({ positions: [{ id: 'B', x: 50, y: 60 }] }));
    expect(snap.nodes).toEqual([{ id: 'B', title: 'B', x: 50, y: 60 }]);
  });

  test('carries camera, selections, UI and undo state', () => {
    const snap = buildDebugSnapshot(args({ lastUndoState: { nodes: [] } }));
    expect(snap.mode).toBe('editing');
    expect(snap.camera).toEqual({ zoom: 2, position: { x: 1, y: 2 } });
    expect(snap.selections).toEqual({ nodes: { ids: ['A'], order: ['A'] }, edges: { ids: [] } });
    expect(snap.ui).toEqual({ shouldFitOnNextRender: false, loadError: null, noteEditingTarget: null, noteEditingType: null, noteViewingTarget: 'B', debugModalOpen: true });
    expect(snap.undo).toEqual({ canUndo: true, lastGraphState: { nodes: [] } });
    expect(Object.keys(snap.features).sort()).toEqual(['DEBUG_LOGGING', 'DEV_MODE', 'ZOOM_TO_SELECTION']);
    expect(Number.isNaN(Date.parse(snap.timestamp))).toBe(false);
  });
});
