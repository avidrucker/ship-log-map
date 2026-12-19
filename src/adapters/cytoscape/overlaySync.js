// src/adapters/cytoscape/overlaySync.js
// Applies notes / visited state to the overlay badges (note counts, unseen "!").
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import { ensure as ensureOverlays, refreshPositions as refreshOverlayPositions, setNoteCountsVisible } from "./overlays.js";

/**
 * Update overlays from a notes object and visibility flag.
 * IMPORTANT: While a node is being dragged, we only reposition overlays
 * (cheap) instead of re-ensuring/recreating them (expensive). This stops
 * badges from "flying" or snapping.
 */
export function updateOverlays(cy, notes, showNoteCountOverlay, visited = null, mode = 'editing') {
  if (!cy || cy.destroyed()) return;

  // If drag in progress, just reposition what already exists.
  const dragging = !!cy.scratch('_overlay_dragging');
  if (dragging) {
    refreshOverlayPositions(cy);
    setNoteCountsVisible(cy, showNoteCountOverlay);
    return;
  }
  
  // Build node/edge note counts from notes object
  const nodeNoteCounts = new Map();
  const edgeNoteCounts = new Map();

  // Pre-collect IDs once (O(n+m)) instead of one cy.getElementById per note (O(n) DOM queries)
  const cyNodeIds = new Set(cy.nodes(':parent').map(n => n.id()));
  const cyEdgeIds = new Set(cy.edges().map(e => e.id()));

  Object.entries(notes).forEach(([id, noteArray]) => {
    const count = Array.isArray(noteArray) ? noteArray.length : 0;
    if (count > 0) {
      if (cyNodeIds.has(id)) nodeNoteCounts.set(id, count);
      else if (cyEdgeIds.has(id)) edgeNoteCounts.set(id, count);
    }
  });
  
  // Ensure overlays exist & are correct
  ensureOverlays(cy, {
    nodeNoteCounts,
    edgeNoteCounts,
    visited: visited || { nodes: new Set(), edges: new Set() }
  }, mode);

  setNoteCountsVisible(cy, showNoteCountOverlay);
}
