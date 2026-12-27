// src/adapters/cytoscape/mount.js
// Creates and mounts the Cytoscape instance; applies queued image updates.
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import cytoscape from "cytoscape";
import cytoscapeStyles from "./stylesheet.js";
import { TEST_ICON_SVG } from "../../shared/testAssets.js";
import { imageCache, onDefaultPlaceholderLoaded } from "../cdn/imageLoader.js";
import { printDebug } from "../../shared/debug.js";
import { installAppearOnAdd } from "./appearAnimation.js";
import { attach as attachOverlayManager, detach as detachOverlayManager } from "./overlays.js";
import { buildElementsFromDomain } from "./elements.js";
import { pendingImageLoads, pendingNodeImageUpdates, getActiveCy, setActiveCy } from "./adapterState.js";

// Create & mount Cytoscape instance
// Renderer settings shared by both mount paths. Values unchanged from before issue 59.
export const RENDERER_OPTIONS = Object.freeze({
  pixelRatio: 1,
  motionBlur: true,
  textureOnViewport: false,
  hideLabelsOnViewport: true,  // skip label rendering while moving
  hideEdgesOnViewport: false,
});

/**
 * Issue 59: switch Cytoscape's motion blur off only while nodes are being dragged.
 * Measured (frame-report.mjs, 504 nodes, 10 alternating runs): motion blur off everywhere
 * halved slow drag frames but added slow frames to pan and zoom; this keeps it on for those.
 * Cytoscape already does the same during box selection. `motionBlurEnabled` is internal
 * renderer state, read on every draw; e2e/renderer-settings.spec.js pins the behaviour so a
 * Cytoscape upgrade can't break it unnoticed. Returns a cleanup function.
 */
export function installDragMotionBlurOff(cy) {
  const r = cy.renderer?.();
  if (!r || !('motionBlurEnabled' in r)) return () => {};
  const initial = r.motionBlurEnabled;
  const off = () => { r.motionBlurEnabled = false; };
  const restore = () => { r.motionBlurEnabled = initial; };
  cy.on('grab', 'node', off);
  cy.on('free', 'node', restore);
  return () => { cy.off('grab', 'node', off); cy.off('free', 'node', restore); restore(); };
}

export async function mountCy({ container, graph, styles = cytoscapeStyles, mode = 'editing' }) {
  let cy;
  const unsubscribePlaceholder = onDefaultPlaceholderLoaded((mapName, dataUrl) => {
    try {
      if (!cy || cy.destroyed()) return;
      const domainMapName = graph.mapName || 'default_map';
      if (mapName !== domainMapName) return;
      let updated = 0;
      cy.nodes('.entry').forEach(n => {
        const original = n.data('originalImageUrl');
        const current = n.data('imageUrl');
        if ((original === 'unspecified' || !original) && (!current || current === TEST_ICON_SVG)) {
          n.data('imageUrl', dataUrl);
          updated++;
        }
      });
      if (updated) {
        printDebug(`🖼️ [cyAdapter] Applied CDN default placeholder to ${updated} nodes after async load`);
        //// cy.style().update();
      }
    } catch { /* noop */ }
  });

  // Create image update callback aware of active instance
  const onImageLoaded = (nodeId, imageUrl) => {
    // Redirect parent id to child if necessary (backward compatibility safeguard)
    if (nodeId && !nodeId.endsWith('__entry')) {
      const possibleChild = `${nodeId}__entry`;
      if (cy && cy.getElementById(possibleChild).length > 0) {
        printDebug(`🛠️ [cyAdapter] Redirecting onImageLoaded target from parent '${nodeId}' to child '${possibleChild}'`);
        nodeId = possibleChild;
      }
    }
    
    // If local cy reference not set yet just queue
    if (!cy) {
      pendingNodeImageUpdates.push({ nodeId, imageUrl });
      return;
    }

    // *** FIX: Check if this specific cy instance is still active and not destroyed ***
    const isThisCyActive = getActiveCy() === cy && !cy.destroyed();
    if (!isThisCyActive) {
      printDebug(`🔄 [cyAdapter] Image callback for inactive instance - discarding. node=${nodeId}`);
      
      // Only forward to active instance if there IS an active instance and it has this node
      if (getActiveCy() && !getActiveCy().destroyed()) {
        const activeNode = getActiveCy().getElementById(nodeId);
        if (activeNode.length > 0) {
          activeNode.data('imageUrl', imageUrl);
          //// currentActiveCy.style().update();
          printDebug(`✅ [cyAdapter] Forwarded image update to active instance for node ${nodeId}`);
        } else {
          printDebug(`🚫 [cyAdapter] Active instance doesn't have node ${nodeId} - discarding image update`);
        }
      }
      return;
    }

    const node = cy.getElementById(nodeId);
    if (!node || node.length === 0) {
      printDebug(`⚠️ [cyAdapter] Cannot find node ${nodeId} on this instance - discarding`);
      return;
    }

    try {
      node.data('imageUrl', imageUrl);
      //// cy.style().update();
      printDebug(`✅ [cyAdapter] Updated node "${nodeId}" image on active instance (imageUrl length: ${imageUrl?.length || 0})`);
    } catch (err) {
      console.error(`❌ [cyAdapter] Failed to update node ${nodeId} image:`, err);
    }
  };

  // Check if any images need to be loaded
  const { nodes } = graph;
  if (typeof window !== 'undefined' && pendingImageLoads.size > 0) {
    printDebug(`♻️ [cyAdapter] Clearing ${pendingImageLoads.size} stale pendingImageLoads for new mount`);
    pendingImageLoads.clear();
  }
  const needsImageLoading = nodes.some(node => {
    const imageUrl = node.imageUrl;
    if (!imageUrl || imageUrl === "unspecified" || imageUrl.startsWith('data:')) {
      return false;
    }
    const cacheKey = `${graph.mapName || ''}:${imageUrl}`;
    return !imageCache.has(cacheKey);
  });

  const cdnBaseUrlOverride = graph.cdnBaseUrl;

  if (needsImageLoading) {
    printDebug(`⏳ [cyAdapter] Some images need loading, mounting with placeholders first...`);
    
    const elements = buildElementsFromDomain(graph, { mode, onImageLoaded, forceImageLoad: true, cdnBaseUrlOverride });
    printDebug(`🚀 [cyAdapter] Mounting cytoscape with image loading enabled`);
    
    cy = cytoscape({
      container,
      style: styles,
      elements,
      selectionType: mode === 'editing' ? "additive" : "single",
      ...RENDERER_OPTIONS,
      layout: { name: 'preset' }
    });

    const detachAppearAnimation = installAppearOnAdd(cy, { 
      skipInitial: true,
      onlyWhenFlag: 'isNewlyCreated'
    });

    attachOverlayManager(cy);
    const detachDragMotionBlurOff = installDragMotionBlurOff(cy);
    // Kill any queued animations that were scheduled pre-attach
    try { 
      cy.$('node.edge-note-count, node.edge-unseen, node.note-count, node.unseen').stop(true, true); 
    } catch {
      printDebug('Error stopping animations');
    }

    try { 
      cy.on('destroy', () => { 
        try { 
          cy.__eventsWired = false;
          unsubscribePlaceholder(); 
          detachAppearAnimation?.();
          detachOverlayManager(cy);
          detachDragMotionBlurOff();
        } catch { /* noop */ } 
      }); 
    } catch { /* noop */ }

    setActiveCy(cy);
    
    if (pendingNodeImageUpdates.length) {
      printDebug(`📦 [cyAdapter] Applying ${pendingNodeImageUpdates.length} queued image updates after mount`);
      pendingNodeImageUpdates.splice(0).forEach(({ nodeId, imageUrl }) => {
        onImageLoaded(nodeId, imageUrl);
      });
    }
    
    return cy;
  } else {
    printDebug(`✅ [cyAdapter] All images are cached, mounting with cached images...`);
    
    const elements = buildElementsFromDomain(graph, { mode, onImageLoaded, forceImageLoad: false, cdnBaseUrlOverride });
    printDebug(`🚀 [cyAdapter] Mounting cytoscape with cached images`);
    
    cy = cytoscape({
      container,
      style: styles,
      elements,
      selectionType: mode === 'editing' ? "additive" : "single",
      ...RENDERER_OPTIONS,
      layout: { name: 'preset' }
    });

    const detachAppearAnimation = installAppearOnAdd(cy, { 
      skipInitial: true,
      onlyWhenFlag: 'isNewlyCreated'
    });
    
    attachOverlayManager(cy);
    const detachDragMotionBlurOff = installDragMotionBlurOff(cy);
    // Kill any queued animations that were scheduled pre-attach
    try { 
      cy.$('node.edge-note-count, node.edge-unseen, node.note-count, node.unseen').stop(true, true); 
    } catch {
      printDebug('Error stopping animations');
    }

    try { 
      cy.on('destroy', () => { 
        try { 
          unsubscribePlaceholder(); 
          detachAppearAnimation?.();
          detachOverlayManager(cy);
          detachDragMotionBlurOff();
        } catch { /* noop */ } 
      }); 
    } catch { /* noop */ }

    setActiveCy(cy);

    if (pendingNodeImageUpdates.length) {
      printDebug(`📦 [cyAdapter] Applying ${pendingNodeImageUpdates.length} queued image updates after mount (cached path)`);
      pendingNodeImageUpdates.splice(0).forEach(({ nodeId, imageUrl }) => {
        onImageLoaded(nodeId, imageUrl);
      });
    }
    
    return cy;
  }
}
