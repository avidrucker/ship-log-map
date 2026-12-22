// src/adapters/cytoscape/cytoscapeAdapter.js

/**
 * Cytoscape Adapter (rendering + event wiring)
 *
 * Responsibilities
 * - Mount/tear down Cytoscape with a provided container element.
 * - Sync declarative domain `nodes`/`edges` to Cytoscape elements.
 * - Wire pointer/selection/double-click/background events back to React.
 * - Manage image placeholders + grayscale readiness for image nodes.
 *
 * Key Functions
 * - mountCy(container, opts) -> cy
 * - syncElements(cy, {nodes, edges})
 * - wireEvents(cy, callbacks)
 * - updateOverlays(cy, notes, showNoteCountOverlay)
 *
 * Contracts
 * - Receives dumb data (no Cytoscape instances); returns no domain mutations.
 * - Emits IDs and minimal payloads via callbacks; App decides how to react.
 */

// Public API of the Cytoscape adapter. Implementation is split by responsibility:
//   elements.js    domain graph -> Cytoscape element JSON
//   mount.js       create/mount the instance
//   sync.js        apply domain changes to a live instance
//   events.js      Cytoscape events -> app callbacks
//   overlaySync.js note-count / unseen badges
//   nodeImages.js  grayscale cache + forced node image refresh
//   debugDump.js   debug printing
//   adapterState.js shared module state
export { updateOverlays } from './overlaySync.js';
export { buildElementsFromDomain } from './elements.js';
export { mountCy } from './mount.js';
export { syncElements } from './sync.js';
export { wireEvents } from './events.js';
export { clearGrayscaleCache, hasPendingGrayscaleConversions, updateCompletedGrayscaleImages, forceNodeImageUpdate } from './nodeImages.js';
export { debugPrintEntireGraph } from './debugDump.js';
export { warmUpResizePath } from './resizeWarmup.js';
export { elementById, elementsByIds } from './byId.js';
