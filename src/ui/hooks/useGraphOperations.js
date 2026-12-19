// src/hooks/useGraphOperations.js
import { useCallback } from 'react';
import { incrementOrientationBy90 } from '../../contexts/map/domain/rotation';
import { rotateNodesAndCompass } from '../../contexts/map/domain/rotation.js';
import { edgeId } from '../../contexts/map/domain/graphOps.js';
import { printDebug } from '../../shared/debug.js';
import { ACTION_TYPES } from '../state/appStateReducer';

/**
 * Custom hook for graph operations
 * @param {Object} params - Parameters object
 * @param {Object} params.cy - Cytoscape instance function
 * @param {Function} params.dispatch - State dispatch function
 * @param {Object} params.graph - Graph data (nodes, edges, notes, orientation)
 * @param {Object} params.selections - Current selections
 * @param {Function} params.setGraphData - Undo-aware setter; caller saves checkpoint before applying update
 * @param {Function} params.clearCytoscapeSelections - Function to clear Cytoscape selections
 * @param {Function} params.updateNodeInPlace - Function to update node in Cytoscape
 * @param {Function} params.getViewportCenter - Function to get viewport center
 * @returns {Object} Graph operation functions
 */
// Returns `notes` without the given keys; same object if nothing was removed.
function withoutKeys(notes, keys) {
  if (!notes) return notes;
  let changed = false;
  const out = {};
  for (const k of Object.keys(notes)) {
    if (keys.has(k)) changed = true;
    else out[k] = notes[k];
  }
  return changed ? out : notes;
}

export function useGraphOperations({
  cy,
  dispatch,
  graph,
  selections,
  setGraphData,
  clearCytoscapeSelections,
  updateNodeInPlace,
  getViewportCenter
}) {
  const { nodes, orientation } = graph;
  const { selectedNodeIds, nodeSelectionOrder } = selections; // selectedEdgeIds

  // Existing operations
  const handleRotateLeft = useCallback(() => {
    const newOrientation = (orientation - 90 + 360) % 360;
    dispatch({ type: ACTION_TYPES.SET_ORIENTATION, payload: { orientation: newOrientation } });
  }, [dispatch, orientation]);

  const handleRotateRight = useCallback(() => {
    const newOrientation = incrementOrientationBy90(orientation);
    dispatch({ type: ACTION_TYPES.SET_ORIENTATION, payload: { orientation: newOrientation } });
  }, [dispatch, orientation]);

  const handleFitGraph = useCallback(() => {
    const cyInstance = typeof cy === 'function' ? cy() : cy;
    if (!cyInstance) return;

    printDebug('🎥 GraphOps: handleFitGraph called');
    
    // Get all nodes for fitting
    const allNodes = cyInstance.nodes();
    
    try {
      
      if (allNodes.length === 0) {
        printDebug('🎥 GraphOps: No nodes to fit, centering view');
        
        // Pause viewport streaming during animation to prevent competing render cycles
        const hasStreamingControl = typeof cyInstance.__pauseViewportStreaming === 'function';
        if (hasStreamingControl) {
          cyInstance.__pauseViewportStreaming();
        }
        
        // Stop any ongoing animations to prevent interruption
        cyInstance.stop(true, true); // clearQueue=true, jumpToEnd=true
        
        // No nodes to fit to, animate to center
        cyInstance.animate({
          pan: { x: 0, y: 0 },
          zoom: 1
        }, {
          duration: 400,
          easing: 'ease-in-out-cubic',
          queue: false, // Don't queue this animation
          complete: () => {
            dispatch({ type: ACTION_TYPES.SET_ZOOM_INTERNAL, payload: { zoom: 1 } });
            dispatch({ type: ACTION_TYPES.SET_CAMERA_POSITION_INTERNAL, payload: { position: { x: 0, y: 0 } } });
            
            // Resume viewport streaming after animation completes
            if (hasStreamingControl) {
              cyInstance.__resumeViewportStreaming();
            }
          }
        });
        return;
      }

      printDebug('🎥 GraphOps: Animating fit to all nodes');

      // Pause viewport streaming during animation to prevent competing render cycles
      const hasStreamingControl = typeof cyInstance.__pauseViewportStreaming === 'function';
      if (hasStreamingControl) {
        cyInstance.__pauseViewportStreaming();
      }

      // Stop any ongoing animations to prevent interruption
      cyInstance.stop(true, true); // clearQueue=true, jumpToEnd=true

      // Use animate with fit option for smooth transition
      cyInstance.animate({
        fit: {
          eles: allNodes,
          padding: 50
        }
      }, {
        duration: 400,
        easing: 'ease-in-out-cubic',
        queue: false, // Don't queue this animation
        complete: () => {
          // Update app state with the new camera position after animation
          const finalZoom = cyInstance.zoom();
          const finalPan = cyInstance.pan();
          
          printDebug('🎥 GraphOps: Fit animation complete', { zoom: finalZoom, pan: finalPan });
          
          dispatch({ type: ACTION_TYPES.SET_ZOOM_INTERNAL, payload: { zoom: finalZoom } });
          dispatch({ type: ACTION_TYPES.SET_CAMERA_POSITION_INTERNAL, payload: { position: finalPan } });
          
          // Resume viewport streaming after animation completes
          if (hasStreamingControl) {
            cyInstance.__resumeViewportStreaming();
          }
        }
      });
    } catch (error) {
      console.error('Error animating fit to graph:', error);
      // Fallback to instant fit if animation fails
      try {
        cyInstance.fit(allNodes || cyInstance.nodes(), 50);
        
        const cameraInfo = {
          zoom: cyInstance.zoom(),
          position: cyInstance.pan()
        };
        dispatch({ type: ACTION_TYPES.SET_ZOOM_INTERNAL, payload: { zoom: cameraInfo.zoom } });
        dispatch({ type: ACTION_TYPES.SET_CAMERA_POSITION_INTERNAL, payload: { position: cameraInfo.position } });
      } catch (fallbackError) {
        console.error('Error with fallback fit:', fallbackError);
      }
    }
  }, [cy, dispatch]);

  // New mutation operations
  const handleNodeMove = useCallback((nodeId, pos) => {
    const { x: newX, y: newY } = pos;
    printDebug('🏠 GraphOps: handleNodeMove', nodeId, newX, newY);

    setGraphData(prev => ({
      ...prev,
      nodes: prev.nodes.map(n => (n.id === nodeId ? { ...n, x: newX, y: newY } : n))
    }));
  }, [setGraphData]);

  const handleCreateNode = useCallback(() => {
    printDebug('🏠 GraphOps: Create node');

    let counter = 1, uniqueId, uniqueTitle;
    do {
      uniqueId = 'untitled' + counter;
      uniqueTitle = 'untitled' + counter;
      counter++;
    } while (nodes.some(n => n.id === uniqueId || n.title === uniqueTitle));

    const { x: centerX, y: centerY } = getViewportCenter();

    const newNode = {
      id: uniqueId,
      title: uniqueTitle,
      size: "regular",
      color: "gray",
      x: Math.round(centerX),
      y: Math.round(centerY),
      imageUrl: "unspecified"
    };

    setGraphData(prev => ({ ...prev, nodes: [...prev.nodes, newNode] }));
  }, [nodes, getViewportCenter, setGraphData]);

  const handleDeleteSelectedNodes = useCallback((nodeIds) => {
    printDebug('🏠 GraphOps: Deleting nodes:', nodeIds);

    setGraphData(prev => {
      const doomed = new Set(nodeIds);
      const filteredNodes = prev.nodes.filter(n => !doomed.has(n.id));
      const filteredEdges = [];
      prev.edges.forEach(e => {
        if (doomed.has(e.source) || doomed.has(e.target)) doomed.add(e.id);
        else filteredEdges.push(e);
      });
      // Drop notes of the deleted nodes and of their connected edges (undo restores them).
      const notes = withoutKeys(prev.notes, doomed);
      return { ...prev, nodes: filteredNodes, edges: filteredEdges, notes };
    });

    clearCytoscapeSelections();
    dispatch({
      type: ACTION_TYPES.SET_NODE_SELECTION,
      payload: { nodeIds: [], selectionOrder: [] }
    });
  }, [setGraphData, clearCytoscapeSelections, dispatch]);

  const handleDeleteSelectedEdges = useCallback((edgeIds) => {
    printDebug('🏠 GraphOps: Deleting edges by id:', edgeIds);

    setGraphData(prev => {
      const doomed = new Set(edgeIds);
      return {
        ...prev,
        edges: prev.edges.filter(e => !doomed.has(e.id)),
        notes: withoutKeys(prev.notes, doomed)
      };
    });

    clearCytoscapeSelections();
    dispatch({
      type: ACTION_TYPES.SET_EDGE_SELECTION,
      payload: { edgeIds: [] }
    });
  }, [setGraphData, clearCytoscapeSelections, dispatch]);

  const handleConnectSelectedNodes = useCallback(() => {
    if (selectedNodeIds.length === 2 && nodeSelectionOrder.length === 2) {
      const [sourceId, targetId] = nodeSelectionOrder;
      printDebug('🏠 GraphOps: Connecting (ordered):', sourceId, '->', targetId);

      setGraphData(prev => {
        const exists = prev.edges.some(e => e.source === sourceId && e.target === targetId);
        if (exists) return prev;
        const newEdge = {
          id: edgeId(sourceId, targetId),
          source: sourceId,
          target: targetId,
          direction: "forward"
        };
        return { ...prev, edges: [...prev.edges, newEdge] };
      });

      clearCytoscapeSelections();
      dispatch({
        type: ACTION_TYPES.SET_NODE_SELECTION,
        payload: { nodeIds: [], selectionOrder: [] }
      });
    }
  }, [selectedNodeIds, nodeSelectionOrder, setGraphData, clearCytoscapeSelections, dispatch]);

  const handleEdgeDirectionChange = useCallback((edgeIdArg, newDirection) => {
    printDebug('🏠 GraphOps: Changing edge direction:', edgeIdArg, '->', newDirection);

    setGraphData(prev => ({
      ...prev,
      edges: prev.edges.map(e => (e.id === edgeIdArg ? { ...e, direction: newDirection } : e))
    }));
  }, [setGraphData]);

  const handleNodeSizeChange = useCallback((nodeId, newSize) => {
    printDebug('🏠 GraphOps: Changing node size:', nodeId, '->', newSize);

    updateNodeInPlace(nodeId, { size: newSize });

    setGraphData(prev => ({
      ...prev,
      nodes: prev.nodes.map(n => (n.id === nodeId ? { ...n, size: newSize } : n))
    }));
  }, [updateNodeInPlace, setGraphData]);

  const handleNodeColorChange = useCallback((nodeIds, newColor) => {
    printDebug('🏠 GraphOps: Change color:', nodeIds, '->', newColor);

    nodeIds.forEach(id => updateNodeInPlace(id, { color: newColor }));

    setGraphData(prev => ({
      ...prev,
      nodes: prev.nodes.map(n => (nodeIds.includes(n.id) ? { ...n, color: newColor } : n))
    }));
  }, [updateNodeInPlace, setGraphData]);

  const handleRotateNodesAndMap = useCallback(() => {
    const cyInstance = typeof cy === 'function' ? cy() : cy;

    // Compute rotated positions before calling setGraphData so the updater stays pure
    const { nodes: rotated } = rotateNodesAndCompass(nodes, orientation);
    printDebug('🌀 GraphOps: Rotated nodes data updated, triggering re-render:', {
      nodeCount: rotated.length,
      firstNodeBefore: nodes[0] ? `(${nodes[0].x}, ${nodes[0].y})` : 'none',
      firstNodeAfter: rotated[0] ? `(${rotated[0].x}, ${rotated[0].y})` : 'none'
    });

    setGraphData(prev => ({ ...prev, nodes: rotated }));

    // Apply Cytoscape DOM mutations AFTER setGraphData — outside the updater so the
    // updater stays pure and avoids layout thrashing from sync DOM reads/writes
    if (cyInstance) {
      printDebug('🔄 GraphOps: Forcing immediate position update in Cytoscape after rotation');
      rotated.forEach(node => {
        const cyNode = cyInstance.getElementById(node.id);
        if (cyNode.length > 0) cyNode.position({ x: node.x, y: node.y });
      });
      cyInstance.fit(cyInstance.nodes(), 50);
    }

    const next = ((orientation + 90) % 360 + 360) % 360;
    dispatch({ type: ACTION_TYPES.SET_ORIENTATION, payload: { orientation: next } });
  }, [orientation, nodes, setGraphData, cy, dispatch]);

  // Legacy operations for backward compatibility
  const handleResetSelection = useCallback(() => {
    const cyInstance = typeof cy === 'function' ? cy() : cy;
    if (!cyInstance) return;
    cyInstance.elements().unselect();
    clearCytoscapeSelections?.();
  }, [cy, clearCytoscapeSelections]);

  return {
    // Existing operations
    handleRotateLeft,
    handleRotateRight,
    handleFitGraph,
    handleResetSelection,
    
    // New mutation operations
    handleNodeMove,
    handleCreateNode,
    handleDeleteSelectedNodes,
    handleDeleteSelectedEdges,
    handleConnectSelectedNodes,
    handleEdgeDirectionChange,
    handleNodeSizeChange,
    handleNodeColorChange,
    handleRotateNodesAndMap
  };
}