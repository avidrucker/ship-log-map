// src/useCytoscapeInstance.js
import { printDebug } from '../../shared/debug.js';

/**
 * useCytoscapeInstance — Imperative bridge for graph viewport concerns
 *
 * Responsibilities
 * - Create and cache a Cytoscape instance ref, exposing stable imperative
 *   helpers (fit, resize, pan/zoom readouts) while keeping React declarative.
 * - Debounce expensive operations and coordinate "fit on next render" flows.
 *
 * Returns
 * - { cyRef, requestFit(), onResize(), getCameraInfo() }
 *
 * Gotchas
 * - Never mutate domain data here; it’s purely for viewport/instance lifecycle.
 */

/**
 * **`useCytoscapeInstance.js`** 
 * - Custom hook for Cytoscape instance management
   - Eliminates `document.querySelector("#cy")?._cy` calls
   - Provides `updateNodeInPlace()` for avoiding recreation
   - Includes optimized methods for common operations
 */

import { useRef, useCallback, useState } from 'react';
import { usesCloseFraming, frameSubject } from '../../contexts/camera/domain/framing.js';

/**
 * Custom hook to manage Cytoscape instance with performance optimizations
 */
export function useCytoscapeInstance() {
  const cytoscapeRef = useRef(null);
  // State to store the original camera position when zooming to selection
  const [originalCamera, setOriginalCamera] = useState(null);
  
  // Set the Cytoscape instance reference
  const setCytoscapeInstance = useCallback((instance) => {
    cytoscapeRef.current = instance;
  }, []);
  
  // Get the current Cytoscape instance
  const getCytoscapeInstance = useCallback(() => {
    return cytoscapeRef.current;
  }, []);
  
  // Update node data in place without recreation
  const updateNodeInPlace = useCallback((nodeId, updates) => {
    const cy = cytoscapeRef.current;
    if (!cy) return false;
    
    try {
      const node = cy.getElementById(String(nodeId));
      if (node.length === 0) return false;
      
      Object.entries(updates).forEach(([key, value]) => {
        node.data(key, value);
      });
      
      return true;
    } catch (error) {
      console.warn('Failed to update node in place:', error);
      return false;
    }
  }, []);
  
  // Update edge data in place without recreation
  const updateEdgeInPlace = useCallback((edgeId, updates) => {
    const cy = cytoscapeRef.current;
    if (!cy) return false;
    
    try {
      const edge = cy.getElementById(String(edgeId));
      if (edge.length === 0) return false;
      
      Object.entries(updates).forEach(([key, value]) => {
        edge.data(key, value);
      });
      
      return true;
    } catch (error) {
      console.warn('Failed to update edge in place:', error);
      return false;
    }
  }, []);
  
  // Clear all selections in Cytoscape
  const clearCytoscapeSelections = useCallback(() => {
    const cy = cytoscapeRef.current;
    if (cy) {
      cy.elements().unselect();
    }
  }, []);
  
  // Get current viewport center in world coordinates
  const getViewportCenter = useCallback(() => {
    const cy = cytoscapeRef.current;
    if (!cy) return { x: 0, y: 0 };
    
    const extent = cy.extent();
    return {
      x: (extent.x1 + extent.x2) / 2,
      y: (extent.y1 + extent.y2) / 2
    };
  }, []);

  // Save current camera state
  const saveOriginalCamera = useCallback(() => {
    const cy = cytoscapeRef.current;
    if (!cy) return null;
    
    const camera = {
      zoom: cy.zoom(),
      pan: { ...cy.pan() }
    };
    
    setOriginalCamera(camera);
    return camera;
  }, []);

  // Restore camera to original state with smooth animation
  // Returns: Promise<void> when animation completes (or resolves immediately if not animating)
  const restoreOriginalCamera = useCallback((animate = true) => {
    const cy = cytoscapeRef.current;
    if (!cy || !originalCamera) return Promise.resolve(false);
    
    try {
      if (animate) {
        // Pause viewport streaming during animation to prevent competing render cycles
        const hasStreamingControl = typeof cy.__pauseViewportStreaming === 'function';
        if (hasStreamingControl) {
          cy.__pauseViewportStreaming();
        }
        
        // Stop any ongoing animations to prevent interruption
        cy.stop(true, true); // clearQueue=true, jumpToEnd=true
        
        // Use cy.animate() with complete callback for better reliability
        return new Promise((resolve) => {
          cy.animate(
            { zoom: originalCamera.zoom, pan: originalCamera.pan },
            {
              duration: 500,
              easing: 'ease-in-out-cubic',
              queue: false, // Don't queue this animation
              complete: () => {
                setOriginalCamera(null);
                
                // Resume viewport streaming after animation completes
                if (hasStreamingControl) {
                  cy.__resumeViewportStreaming();
                }
                
                resolve(true);
              }
            }
          );
        });
      } else{
        cy.zoom(originalCamera.zoom);
        cy.pan(originalCamera.pan);
        setOriginalCamera(null);
        return Promise.resolve(true);
      }
    } catch (error) {
      console.warn('Failed to restore original camera:', error);
      return Promise.resolve(false); // fail closed so callers don't hang
    }
  }, [originalCamera]);

  // Fit to selection in the top half of the viewport
  // Returns: Promise<void> that resolves when the camera finishes moving
  const fitToSelection = useCallback((elementIds, options = {}) => {
    const cy = cytoscapeRef.current;
    if (!cy || !elementIds || elementIds.length === 0) return Promise.resolve(false);

    const {
      animate = true,
      padding = 50,
      targetHalf = 'top', // 'top' or 'bottom'
      saveCamera = true,
      zoomLevel = 'close' // 'close' for single element zoom, 'fit' for fitting multiple elements
    } = options;

    try {
      // Save current camera state if requested
      if (saveCamera) {
        saveOriginalCamera();
      }

      // Get the elements to fit
      const elements = cy.elements().filter(el => elementIds.includes(el.id()));
      if (elements.length === 0) return Promise.resolve(false);

      // The framing math lives in contexts/camera/domain (issue 66); this reads the
      // numbers it needs from Cytoscape.
      let subject;
      if (usesCloseFraming(zoomLevel, elements.length)) {
        const element = elements[0];
        subject = element.isNode()
          ? { node: { position: element.position(), size: element.data('size') } }
          : { edge: element.boundingBox() };
      } else {
        subject = { group: elements.boundingBox() };
      }

      const { zoom: targetZoom, pan: targetPan } = frameSubject({
        container: { width: cy.width(), height: cy.height() },
        subject,
        currentZoom: cy.zoom(),
        padding,
        targetHalf,
      });

      // Kept from the previous code (issue 68 asks whether it is wanted): framing one
      // edge writes the box center into the object Cytoscape's edge.position() returns.
      if (subject.edge) {
        const elementPos = elements[0].position();
        elementPos.x = subject.edge.x1 + (subject.edge.w / 2);
        elementPos.y = subject.edge.y1 + (subject.edge.h / 2);
      }

      // Apply the transformation
      if (animate) {
        // Pause viewport streaming during animation to prevent competing render cycles
        const hasStreamingControl = typeof cy.__pauseViewportStreaming === 'function';
        if (hasStreamingControl) {
          cy.__pauseViewportStreaming();
        }
        
        // Stop any ongoing animations to prevent interruption
        cy.stop(true, true); // clearQueue=true, jumpToEnd=true
        
        // Use cy.animate() with a proper promise-based approach
        return new Promise((resolve) => {
          cy.animate(
            { 
              zoom: targetZoom, 
              pan: targetPan 
            },
            {
              duration: 500,
              easing: 'ease-in-out-cubic',
              complete: () => {
                // Resume viewport streaming after animation completes
                if (hasStreamingControl) {
                  cy.__resumeViewportStreaming();
                }
                resolve(true);
              }
            }
          );
        });
      } else {
        cy.zoom(targetZoom);
        cy.pan(targetPan);
        printDebug("Fit to selection (instant):", { elementIds, targetHalf, targetZoom, targetPan });
        return Promise.resolve(true);
      }

      // Note: animated branch already returned a promise
    } catch (error) {
      console.warn('Failed to fit to selection:', error);
      return Promise.resolve(false);
    }
  }, [saveOriginalCamera]);

  // Check if we have a saved camera state
  const hasOriginalCamera = useCallback(() => {
    return originalCamera !== null;
  }, [originalCamera]);

  // Export current node positions from Cytoscape
  const exportNodePositions = useCallback(() => {
    const cy = cytoscapeRef.current;
    if (!cy) return [];
    // Only export positions for domain nodes (parent containers), never the
    // short-lived practice-resize copy (data.__warmup, see resizeWarmup.js)
    return cy.nodes('.entry-parent').filter(node => !node.data('__warmup')).map(node => ({
      id: node.id(),
      x: node.position('x'),
      y: node.position('y')
    }));
  }, []);
  
  return {
    setCytoscapeInstance,
    getCytoscapeInstance,
    updateNodeInPlace,
    updateEdgeInPlace,
    clearCytoscapeSelections,
    getViewportCenter,
    exportNodePositions,
    saveOriginalCamera,
    restoreOriginalCamera,
    fitToSelection,
    hasOriginalCamera
  };
}
