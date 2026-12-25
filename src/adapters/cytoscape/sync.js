// src/adapters/cytoscape/sync.js
// Diffs the domain graph against the live instance and applies the changes.
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import { deserializeGraph } from "../../contexts/map/domain/graphOps.js";
import { TEST_ICON_SVG } from "../../shared/testAssets.js";
import { GRAYSCALE_IMAGES } from "../../shared/config/features.js";
import { preprocessImageToGrayscale, shouldProcessForGrayscale } from "../images/grayscale.js";
import { getCdnBaseUrl } from "../cdn/cdnMapLoader.js";
import { loadImageWithFallback, imageCache } from "../cdn/imageLoader.js";
import { printDebug } from "../../shared/debug.js";
import { refreshPositions as refreshOverlayPositions } from "./overlays.js";
import { buildElementsFromDomain } from "./elements.js";
import { removeWarmupElements } from "./resizeWarmup.js";
import { pendingImageLoads, pendingNodeImageUpdates } from "./adapterState.js";

// True when any key in `next` differs (by ===) from the element's current data.
// Object/array values compare by reference, so they are always rewritten (same as before).
function dataDiffers(el, next) {
  const cur = el.data();
  for (const k of Object.keys(next)) if (cur[k] !== next[k]) return true;
  return false;
}

function sortedArraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Replace elements with a fresh build from the domain state
export function syncElements(cy, graph, options = {}) {
  // existingNodeIds is only needed in the structural-change path — moved inside that branch
  
  const onImageLoaded = (nodeId, imageUrl) => {
    if (!cy || cy.destroyed()) return;
    if (nodeId && !nodeId.endsWith('__entry')) {
      const possibleChild = `${nodeId}__entry`;
      if (cy.getElementById(possibleChild).length > 0) nodeId = possibleChild;
    }
    const el = cy.getElementById(nodeId);
    if (el && el.length > 0) {
      el.data('imageUrl', imageUrl);
      //// cy.style().update();
    }
  };

  const { mode = 'editing' } = options;

  const newElements = buildElementsFromDomain(
    graph,
    { ...options, onImageLoaded, forceImageLoad: false, cdnBaseUrlOverride: graph.cdnBaseUrl }
  );

  printDebug(`🔄 [cyAdapter] Syncing elements`);

  // *** FIX: Preserve background node before any changes ***
  const bgNode = cy.getElementById('__background_image_node__');
  let preservedBgNode = null;
  
  if (bgNode.length > 0) {
    preservedBgNode = {
      data: { ...bgNode.data() },
      position: { ...bgNode.position() },
      style: {
        width: bgNode.style('width'),
        height: bgNode.style('height'),
        opacity: bgNode.style('opacity')
      },
      locked: bgNode.locked(),
      classes: bgNode.classes()
    };
    printDebug('🖼️ [cyAdapter] Preserving background node before sync:', {
      id: preservedBgNode.data.id,
      position: preservedBgNode.position,
      opacity: preservedBgNode.style.opacity
    });
  }

  const currentZoom = cy.zoom();
  const currentPan = cy.pan();
  const currentPositions = {};
  cy.nodes().forEach(node => { const p = node.position(); currentPositions[node.id()] = { x: p.x, y: p.y }; });

  // Compare only domain-built nodes. Overlay badges (node/edge note counts, unseen "!")
  // are added by overlayManager with data.__overlay=true; counting them here made every
  // sync look structural (full teardown + re-add) whenever an edge had notes or the map
  // was in playing mode.
  // The practice-resize copy (data.__warmup, resizeWarmup.js) is not domain data either.
  const currentNodes = cy.nodes().filter(n => !n.data('__overlay') && !n.data('__warmup') && !n.hasClass('background-image-node')).map(n => n.id()).sort();
  const currentEdges = cy.edges().map(e => e.id()).sort();
  const newNodes = newElements.filter(e => e.group === 'nodes').map(e => e.data.id).sort();
  const newEdges = newElements.filter(e => e.group === 'edges').map(e => e.data.id).sort();
  const nodesChanged = !sortedArraysEqual(currentNodes, newNodes);
  const edgesChanged = !sortedArraysEqual(currentEdges, newEdges);

  if (!nodesChanged && !edgesChanged) {
    // Build a single id→element map so we avoid N individual cy.getElementById() calls.
    // Wrap in a batch so each .data() write defers style recalcs until endBatch().
    const eleById = new Map();
    cy.elements().forEach(el => eleById.set(el.id(), el));
    cy.startBatch();
    newElements.forEach(newEl => {
      const el = eleById.get(newEl.data.id);
      // Write only when something changed: every write fires a 'data' event, and the
      // overlay manager refreshes all badges on each one (63 writes per edit on Gaia Yoga).
      if (el && dataDiffers(el, newEl.data)) el.data(newEl.data);
    });
    cy.endBatch();
  } else {
    // Structural rebuild: drop the practice-resize copy first (resizeWarmup.js stops when it's gone).
    removeWarmupElements(cy);
    // Only compute when we actually need it (structural change path)
    const existingNodeIds = new Set(cy.nodes('.entry-parent').map(n => n.id()));
    const newNodeIds = new Set();
    newElements.filter(e => e.group === 'nodes' && e.data.id.endsWith('__entry')).forEach(el => {
      const parentId = el.data.parent;
      if (parentId && !existingNodeIds.has(parentId)) {
        newNodeIds.add(parentId);
      }
    });
    
    const modifiedElements = newElements.map(el => {
      if (el.group === 'nodes' && el.data.id.endsWith('__entry')) {
        const parentId = el.data.parent;
        if (parentId && newNodeIds.has(parentId)) {
          return {
            ...el,
            classes: el.classes ? `${el.classes} node-entering` : 'entry node-entering',
            data: { ...el.data, isNewlyCreated: true }
          };
        }
      }
      return el;
    });

    // Incremental structural update (GitHub #41): remove only elements that are gone,
    // add only new ones, and update the data of the rest in place. Removing and re-adding
    // every element fired an add/remove event per element, each of which re-ran the
    // overlay refresh, and froze the UI (576 ms per "Add New Node" on Gaia Yoga).
    // Kept elements keep their object identity, position, selection and classes.
    const newIds = new Set(newElements.map(el => el.data.id));
    const isStale = (el) => {
      if (el.id() === '__background_image_node__') return false;
      if (el.data('__overlay')) {
        // A note/unseen badge goes when its host node or edge goes; the overlay
        // refresh after the sync re-creates or recounts the rest.
        const host = el.data('hostId') || el.data('edgeId');
        return Boolean(host) && !newIds.has(host);
      }
      return !newIds.has(el.id());
    };

    cy.startBatch();

    cy.elements().filter(isStale).remove();

    const eleById = new Map();
    cy.elements().forEach(el => eleById.set(el.id(), el));
    const toAddNodes = [];
    const toAddEdges = [];
    modifiedElements.forEach(newEl => {
      const el = eleById.get(newEl.data.id);
      if (el) {
        if (dataDiffers(el, newEl.data)) el.data(newEl.data);
      } else if (newEl.group === 'edges') {
        toAddEdges.push(newEl);
      } else {
        toAddNodes.push(newEl);
      }
    });
    // Nodes first: an edge's endpoints and an entry's parent must exist when it is added.
    if (toAddNodes.length) cy.add(toAddNodes);
    if (toAddEdges.length) cy.add(toAddEdges);

    // Existing nodes keep their on-screen positions (cy may be ahead of the domain, e.g.
    // right after a drag). Nothing was re-added, so only restore positions that moved.
    cy.nodes().forEach(node => {
      const savedPosition = currentPositions[node.id()];
      if (!savedPosition) return;
      const p = node.position();
      if (p.x !== savedPosition.x || p.y !== savedPosition.y) node.position(savedPosition);
    });

    cy.endBatch();

    cy.zoom(currentZoom);
    cy.pan(currentPan);

    setTimeout(() => {
      newNodeIds.forEach(parentId => {
        const entryNode = cy.getElementById(`${parentId}__entry`);
        if (entryNode.length > 0) {
          printDebug(`🎬 [cyAdapter] Triggering CSS animation for: ${entryNode.id()}`);
          entryNode.removeClass('node-entering');
          setTimeout(() => {
            entryNode.data('isNewlyCreated', null);
            printDebug(`✅ [cyAdapter] CSS animation complete for: ${entryNode.id()}`);
          }, 600);
        }
      });
    }, 50);
  }

  const expectedParentGrabbable = mode === 'editing';
  cy.batch(() => {
    cy.nodes().forEach(n => {
      if (n.hasClass('entry-parent')) {
        if (expectedParentGrabbable) n.grabify(); else n.ungrabify();
      } else {
        n.ungrabify();
      }
    });
  });

  cy.nodes('.entry-parent').forEach(parent => {
    const parentId = parent.id();
    const entryChildId = `${parentId}__entry`;
    if (cy.getElementById(entryChildId).empty()) {
      cy.add({
        group: 'nodes',
        data: {
          id: entryChildId,
          parent: parentId,
          label: parent.data('label') || '',
        size: parent.data('size') || 'regular',
          color: parent.data('color') || 'gray'
        },
        position: parent.position(),
        selectable: false,
        grabbable: false,
        classes: 'entry'
      });
    }
  });

  try {
    const g = deserializeGraph(graph);
    const mapName = g.mapName || 'default_map';
    const effectiveCdn = graph.cdnBaseUrl || getCdnBaseUrl();

    if (!effectiveCdn) {
      printDebug(`⚠️ [cyAdapter] syncElements: no effective CDN base URL; deferring image loads`);
    } else {
      g.nodes.forEach(n => {
        const orig = n.imageUrl;
        if (!orig || orig === 'unspecified' || typeof orig !== 'string') return;
        if (orig.startsWith('data:')) return;

        const loadKey = `${mapName}:${orig}`;
        if (imageCache.has(loadKey)) return;
        if (pendingImageLoads.has(loadKey)) {
          printDebug(`⏳ [cyAdapter] syncElements: image already loading ${orig}`);
          return;
        }

        pendingImageLoads.add(loadKey);
        printDebug(`🔄 [cyAdapter] syncElements: starting deferred image load for ${orig}`);

        const entryChildId = `${n.id}__entry`;

        loadImageWithFallback(orig, mapName, effectiveCdn)
          .then(async (dataUrl) => {
            pendingImageLoads.delete(loadKey);
            if (!dataUrl) return;

            let finalUrl = dataUrl;
            if (GRAYSCALE_IMAGES && shouldProcessForGrayscale(dataUrl, TEST_ICON_SVG)) {
              try {
                finalUrl = await preprocessImageToGrayscale(dataUrl, orig, TEST_ICON_SVG);
              } catch {
                finalUrl = dataUrl;
              }
            }

            if (cy && !cy.destroyed()) {
              onImageLoaded(entryChildId, finalUrl);
            } else {
              pendingNodeImageUpdates.push({ nodeId: entryChildId, imageUrl: finalUrl });
            }
          })
          .catch(err => {
            pendingImageLoads.delete(loadKey);
            console.warn(`❌ [cyAdapter] syncElements: failed to load image ${orig}`, err);
          });
      });
    }
  } catch (e) {
    printDebug(`⚠️ [cyAdapter] syncElements: deferred image bootstrapping failed: ${e?.message || e}`);
  }

  refreshOverlayPositions(cy);

  return cy;
}
