// src/hooks/useGraphOperations.js
import { useCallback } from 'react';
import { incrementOrientationBy90 } from '../../contexts/map/domain/rotation';
import { rotateNodesAndCompass } from '../../contexts/map/domain/rotation.js';
import {
  moveNode, makeUntitledNode, appendNode, deleteNodes, deleteEdges, addEdgeIfMissing,
  setEdgeDirection, setNodeSize, setNodesColor, replaceNodes,
  orientationAfterLeftTurn, orientationAfterMapRotation
} from '../../contexts/map/domain/mapEdits.js';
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
    const newOrientation = orientationAfterLeftTurn(orientation);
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

    setGraphData(prev => moveNode(prev, nodeId, pos));
  }, [setGraphData]);

  const handleCreateNode = useCallback(() => {
    printDebug('🏠 GraphOps: Create node');

    const newNode = makeUntitledNode(nodes, getViewportCenter());

    setGraphData(prev => appendNode(prev, newNode));
  }, [nodes, getViewportCenter, setGraphData]);

  const handleDeleteSelectedNodes = useCallback((nodeIds) => {
    printDebug('🏠 GraphOps: Deleting nodes:', nodeIds);

    setGraphData(prev => deleteNodes(prev, nodeIds));

    clearCytoscapeSelections();
    dispatch({
      type: ACTION_TYPES.SET_NODE_SELECTION,
      payload: { nodeIds: [], selectionOrder: [] }
    });
  }, [setGraphData, clearCytoscapeSelections, dispatch]);

  const handleDeleteSelectedEdges = useCallback((edgeIds) => {
    printDebug('🏠 GraphOps: Deleting edges by id:', edgeIds);

    setGraphData(prev => deleteEdges(prev, edgeIds));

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

      setGraphData(prev => addEdgeIfMissing(prev, sourceId, targetId));

      clearCytoscapeSelections();
      dispatch({
        type: ACTION_TYPES.SET_NODE_SELECTION,
        payload: { nodeIds: [], selectionOrder: [] }
      });
    }
  }, [selectedNodeIds, nodeSelectionOrder, setGraphData, clearCytoscapeSelections, dispatch]);

  const handleEdgeDirectionChange = useCallback((edgeIdArg, newDirection) => {
    printDebug('🏠 GraphOps: Changing edge direction:', edgeIdArg, '->', newDirection);

    setGraphData(prev => setEdgeDirection(prev, edgeIdArg, newDirection));
  }, [setGraphData]);

  const handleNodeSizeChange = useCallback((nodeId, newSize) => {
    printDebug('🏠 GraphOps: Changing node size:', nodeId, '->', newSize);

    updateNodeInPlace(nodeId, { size: newSize });

    setGraphData(prev => setNodeSize(prev, nodeId, newSize));
  }, [updateNodeInPlace, setGraphData]);

  const handleNodeColorChange = useCallback((nodeIds, newColor) => {
    printDebug('🏠 GraphOps: Change color:', nodeIds, '->', newColor);

    nodeIds.forEach(id => updateNodeInPlace(id, { color: newColor }));

    setGraphData(prev => setNodesColor(prev, nodeIds, newColor));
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

    setGraphData(prev => replaceNodes(prev, rotated));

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

    const next = orientationAfterMapRotation(orientation);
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