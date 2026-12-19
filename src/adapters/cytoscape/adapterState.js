// src/adapters/cytoscape/adapterState.js
// Module-level state shared by the Cytoscape adapter modules.

// Track pending image loads to prevent duplicate requests
export const pendingImageLoads = new Set();

// Queue for image updates that finish loading before Cytoscape instance exists
export const pendingNodeImageUpdates = [];

// Track current active Cytoscape instance (helps with React 18 StrictMode double mount)
let currentActiveCy = null;
export const getActiveCy = () => currentActiveCy;
export function setActiveCy(cy) { currentActiveCy = cy; }
