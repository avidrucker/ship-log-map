// src/ui/debug/debugSnapshot.js
// Builds the data shown in the Debug modal. Body moved verbatim from App.jsx's
// getDebugData; `positions` is the result of exportNodePositions().
import { ZOOM_TO_SELECTION, DEBUG_LOGGING, DEV_MODE } from '../../shared/config/features.js';

export function buildDebugSnapshot({
  positions, graphData, mode, zoomLevel, cameraPosition,
  selectedNodeIds, nodeSelectionOrder, selectedEdgeIds, shouldFitOnNextRender,
  loadError, noteEditingTarget, noteEditingType, noteViewingTarget, debugModalOpen,
  lastUndoState,
}) {
  const updatedNodes = positions.length
    ? positions.map(pos => ({
        ...graphData.nodes.find(n => n.id === pos.id),
        x: pos.x, y: pos.y
      }))
    : graphData.nodes;

  return {
    timestamp: new Date().toISOString(),
    nodes: updatedNodes,
    edges: graphData.edges,
    notes: graphData.notes,
    mode,
    camera: {
      zoom: zoomLevel,
      position: cameraPosition
    },
    selections: {
      nodes: {
        ids: selectedNodeIds,
        order: nodeSelectionOrder
      },
      edges: {
        ids: selectedEdgeIds
      }
    },
    ui: {
      shouldFitOnNextRender,
      loadError,
      noteEditingTarget,
      noteEditingType,
      noteViewingTarget,
      debugModalOpen
    },
    undo: {
      canUndo: !!lastUndoState,
      lastGraphState: lastUndoState
    },
    features: {
      ZOOM_TO_SELECTION,
      DEBUG_LOGGING,
      DEV_MODE
    }
  };
}
