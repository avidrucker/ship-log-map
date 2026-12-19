// src/ui/hooks/useNodeResizeAnimation.js
// Double-click on a node: cycle its size and run the badge detach/re-attach choreography
// that keeps the resize transition at 60fps. Moved verbatim from App.jsx (only
// `graphData.nodes` is now the `nodes` parameter).
import { useCallback, useEffect, useRef } from 'react';
import { printDebug } from '../../shared/debug.js';
import { DEV_MODE } from '../../shared/config/features.js';
import { RESIZE_TRANSITION_MS } from '../../shared/designTokens.js';
import { nextNodeSize } from '../../contexts/map/domain/mapEdits.js';

/** Returns the node double-click handler. */
export function useNodeResizeAnimation({ nodes, graphOps, getCytoscapeInstance }) {
  // Cached overlayManager module — populated on mount so resize animations are
  // ready on the first double-click without an async await in the hot path.
  const overlayManagerRef = useRef(null);
  useEffect(() => {
    import('../../adapters/cytoscape/overlays.js').then(m => { overlayManagerRef.current = m; });
  }, []);
  // Per-node resize timer map: nodeId → timerId. Allows cancelling an in-flight
  // re-attach if the user double-clicks the same node again before the timer fires.
  const resizeTimersRef = useRef(new Map());

  const handleNodeDoubleClick = useCallback((nodeId) => {
    printDebug('🏠 App: Node double-clicked:', nodeId);

    const node = nodes.find(n => n.id === nodeId);
    if (!node) return;

    const nextSize = nextNodeSize(node.size);

    // Detach note-count badge from compound parent before the size data changes.
    // While detached it is a standalone node, so its font-size/text-margin-y CSS
    // transition does not dirty the compound-bounds cache each frame → 60fps.
    // Re-attach after the 300ms transition + a small buffer.
    const cy = getCytoscapeInstance();
    const om = overlayManagerRef.current;
    const t0 = performance.now();

    // Cancel any in-flight re-attach timer for this node before starting a new animation.
    const existingTimer = resizeTimersRef.current.get(nodeId);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      resizeTimersRef.current.delete(nodeId);
      // If we interrupted a detached badge, re-attach it immediately before detaching again.
      if (cy && om && !cy.destroyed()) om.endNodeResizeAnimation(cy, nodeId);
    }

    if (cy && om) om.startNodeResizeAnimation(cy, nodeId, nextSize);

    graphOps.handleNodeSizeChange(nodeId, nextSize);
    if (DEV_MODE) {
      console.info('[RESIZE] handleNodeSizeChange took', Math.round(performance.now() - t0), 'ms');
    }

    if (cy && om) {
      // Drive timeout from the same token as the CSS transition-duration so they
      // can never silently drift apart. +60ms = one extra frame of buffer.
      const timerId = setTimeout(() => {
        resizeTimersRef.current.delete(nodeId);
        if (!cy.destroyed()) {
          om.endNodeResizeAnimation(cy, nodeId);
          if (DEV_MODE) {
            console.info('[RESIZE] endNodeResizeAnimation fired at', Math.round(performance.now() - t0), 'ms after dblclick');
          }
        }
      }, RESIZE_TRANSITION_MS + 60);
      resizeTimersRef.current.set(nodeId, timerId);
    }
  }, [nodes, graphOps, getCytoscapeInstance]);

  return handleNodeDoubleClick;
}
