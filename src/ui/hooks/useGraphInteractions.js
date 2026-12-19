// src/ui/hooks/useGraphInteractions.js
// Selection changes, node/edge/background clicks and the editing <-> playing toggle.
// Callback bodies moved verbatim from App.jsx; the values they used from App's scope
// are now parameters.
import { useCallback, useRef } from 'react';
import { printDebug } from '../../shared/debug.js';
import { ZOOM_TO_SELECTION } from '../../shared/config/features.js';
import { ACTION_TYPES } from '../state/appStateReducer.js';

// dispatchAppState is React's useReducer dispatch (stable identity); it is listed in
// the dependency arrays only because the linter cannot see that through a parameter.
export function useGraphInteractions({
  mode, dispatchAppState, nodeSelectionOrder, noteViewingTarget, noteEditingTarget,
  noteViewingState, handleStartNoteViewing, handleCloseNoteViewing, handleCloseNoteEditing,
  clearCytoscapeSelections, hasOriginalCamera, restoreOriginalCamera,
}) {
  // Suppress "empty selection" close while we're switching/opening a target
  const suppressEmptyCloseRef = useRef(false);

  const handleEdgeSelectionChange = useCallback((edgeIds) => {
    printDebug('🏠 App: Edge selection changed:', edgeIds);
    dispatchAppState({
      type: ACTION_TYPES.SET_EDGE_SELECTION,
      payload: { edgeIds }
    });

    // In playing mode, close note viewer if no edges are selected
    if (mode === 'playing' && edgeIds.length === 0 && noteViewingTarget) {
      handleCloseNoteViewing();
    }
  }, [mode, noteViewingTarget, handleCloseNoteViewing, dispatchAppState]);

  const handleNodeSelectionChange = useCallback((nodeIds) => {
    printDebug('🏠 App: Node selection changed to:', nodeIds);

    // -------- selection bookkeeping (unchanged semantics) --------
    const newSelectionOrder = [...nodeSelectionOrder];
    const filteredOrder = newSelectionOrder.filter(id => nodeIds.includes(id));
    const newNodes = nodeIds.filter(id => !newSelectionOrder.includes(id));
    const updatedOrder = [...filteredOrder, ...newNodes];

    dispatchAppState({
      type: ACTION_TYPES.SET_NODE_SELECTION,
      payload: { nodeIds, selectionOrder: updatedOrder }
    });

    // Clear guards when we have a selection
    if (nodeIds.length > 0) {
      suppressEmptyCloseRef.current = false;
    }
  }, [nodeSelectionOrder, dispatchAppState]);

  const handleModeToggle = useCallback(() => {
    const newMode = mode === 'editing' ? 'playing' : 'editing';
    dispatchAppState({
      type: ACTION_TYPES.SET_MODE,
      payload: { mode: newMode }
    });
    
    // Clear selections when switching modes
    clearCytoscapeSelections();
    dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
    
    // Close any open modals
    if (noteEditingTarget) {
      handleCloseNoteEditing();
    }
    if (noteViewingTarget) {
      handleCloseNoteViewing();
    }
  }, [mode, noteEditingTarget, noteViewingTarget, clearCytoscapeSelections, handleCloseNoteEditing, handleCloseNoteViewing, dispatchAppState]);

  const handleNodeClick = useCallback((nodeId) => {
    printDebug('👆 node tap:', { nodeId, mode, noteViewingTarget });
    if (mode !== 'playing') return;

    // Click same node → close (zoom-out)
    if (noteViewingTarget === nodeId) {
      printDebug('🔻 same-node clicked -> toggle close');
      // Explicit close — clear all state-machine guards so close() restores camera.
      noteViewingState.forceReset();
      suppressEmptyCloseRef.current = true;
      
      // Close viewer (this will restore camera immediately)
      handleCloseNoteViewing();
      // Explicitly clear selection so the node is truly deselected
      dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
      clearCytoscapeSelections();
      // Release the guard on next tick
      setTimeout(() => { suppressEmptyCloseRef.current = false; }, 0);
      return;
    } else {
      printDebug('🔺 different node clicked -> open/switch');
    }

    // Open OR switch always goes through handleStartNoteViewing.
    handleStartNoteViewing(nodeId, 'node');
  }, [mode, noteViewingTarget, noteViewingState, handleStartNoteViewing, handleCloseNoteViewing, clearCytoscapeSelections, dispatchAppState]);
      
  const handleEdgeClick = useCallback((edgeId) => {
    if (mode === 'playing') {
      // In playing mode, clicking an edge opens the note viewer
      handleStartNoteViewing(edgeId, "edge");
    }
    // In editing mode, clicking does nothing (selection is handled by Cytoscape)
  }, [mode, handleStartNoteViewing]);

  const handleBackgroundClick = useCallback(() => {
    // Set guard to prevent handleNodeSelectionChange from also closing
    suppressEmptyCloseRef.current = true;

    // Clear all selections first
    dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
    clearCytoscapeSelections();
    
    // Close note editing modal if open
    if (noteEditingTarget) {
      handleCloseNoteEditing();
    }
    // Close note viewing modal if open
    else if (noteViewingTarget) {
      handleCloseNoteViewing();
    }
    // Only restore camera if no modals are open (modals handle their own camera restoration)
    else if (mode === 'playing' && ZOOM_TO_SELECTION && hasOriginalCamera()) {
      restoreOriginalCamera(true);
    }

    // Clear the guard after a short delay to allow future empty selection closes
    setTimeout(() => {
      suppressEmptyCloseRef.current = false;
    }, 100);
  }, [mode, noteEditingTarget, noteViewingTarget, handleCloseNoteEditing, handleCloseNoteViewing, clearCytoscapeSelections, hasOriginalCamera, restoreOriginalCamera, dispatchAppState]);

  return {
    handleEdgeSelectionChange, handleNodeSelectionChange, handleModeToggle,
    handleNodeClick, handleEdgeClick, handleBackgroundClick,
  };
}
