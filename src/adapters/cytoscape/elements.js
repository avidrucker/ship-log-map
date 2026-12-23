// src/adapters/cytoscape/elements.js
// Builds Cytoscape element JSON from the domain graph (nodes, entries, edges, images).
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import { deserializeGraph } from "../../contexts/map/domain/graphOps.js";
import { TEST_ICON_SVG } from "../../shared/testAssets.js";
import { GRAYSCALE_IMAGES } from "../../shared/config/features.js";
import { preprocessImageToGrayscale, getCachedGrayscaleImage, shouldProcessForGrayscale } from "../images/grayscale.js";
import { getCdnBaseUrl } from "../cdn/cdnMapLoader.js";
import { loadImageWithFallback, imageCache, getDefaultPlaceholderSvg, ensureDefaultPlaceholderLoaded } from "../cdn/imageLoader.js";
import { printDebug } from "../../shared/debug.js";
import { pendingImageLoads } from "./adapterState.js";

// Convert domain graph -> Cytoscape elements (now synchronous with fallback)
export function buildElementsFromDomain(graph, options = {}) {
  const { mode = 'editing', onImageLoaded = null, forceImageLoad = false, cdnBaseUrlOverride = undefined, markAsNew = false } = options;
  const g = deserializeGraph(graph);

  // Resolve effective CDN base URL with override priority to avoid first-load race with localStorage
  const effectiveCdnBaseUrl = cdnBaseUrlOverride !== undefined ? cdnBaseUrlOverride : (g.cdnBaseUrl || getCdnBaseUrl());
  if (cdnBaseUrlOverride !== undefined) {
    printDebug(`🌐 [cyAdapter] Using cdnBaseUrlOverride='${cdnBaseUrlOverride}' (g.cdnBaseUrl='${g.cdnBaseUrl || ''}')`);
  } else if (g.cdnBaseUrl) {
    printDebug(`🌐 [cyAdapter] Using graph.cdnBaseUrl='${g.cdnBaseUrl}'`);
  } else {
    printDebug(`🌐 [cyAdapter] Using persisted cdnBaseUrl='${effectiveCdnBaseUrl || ''}'`);
  }

  // Attempt (non-blocking) load of default placeholder if not already cached
  try { ensureDefaultPlaceholderLoaded(g.mapName || 'default_map', effectiveCdnBaseUrl); } catch { /* noop */ }
  const defaultPlaceholder = getDefaultPlaceholderSvg(g.mapName || 'default_map');

  // Process nodes - use cache/CDN/fallback system, then apply grayscale if enabled
  const nodes = [];
  g.nodes.forEach(n => {
    let imageUrl = n.imageUrl;

    // Handle "unspecified" or missing image URLs -> use CDN placeholder if available, else test icon
    if (!imageUrl || imageUrl === "unspecified") {
      imageUrl = defaultPlaceholder || TEST_ICON_SVG;
    } else if (imageUrl !== TEST_ICON_SVG && !imageUrl.startsWith('data:')) {
      printDebug(`🔍 [cyAdapter] Processing non-data-URL image: ${imageUrl}, forceImageLoad: ${forceImageLoad}`);
      const cacheKey = `${g.mapName || ''}:${imageUrl}`;
      if (imageCache.has(cacheKey)) {
        imageUrl = imageCache.get(cacheKey);
        printDebug(`✅ [cyAdapter] Using cached image for: ${n.imageUrl}`);
        printDebug(`🔍 [cyAdapter] Cached imageUrl is: ${imageUrl ? imageUrl.substring(0, 50) + '...' : 'null/undefined'}`);
      } else if (forceImageLoad) {
        const loadKey = `${g.mapName || ''}:${imageUrl}`;
        if (!pendingImageLoads.has(loadKey)) {
          pendingImageLoads.add(loadKey);
          printDebug(`🔄 [cyAdapter] Starting image load for: ${imageUrl}`);
          // IMPORTANT: update the CHILD node ("id__entry") where imageUrl lives.
          const parentIdForNode = n.id;
          const entryChildIdForNode = `${parentIdForNode}__entry`;
          const originalImageUrl = imageUrl;
          printDebug(`🎯 [cyAdapter] Scheduling async load for childId="${entryChildIdForNode}" originalUrl="${originalImageUrl}"`);
          
          if (effectiveCdnBaseUrl) {
            loadImageWithFallback(imageUrl, g.mapName || '', effectiveCdnBaseUrl).then(loadedImageUrl => {
              pendingImageLoads.delete(loadKey);
              printDebug(`✅ [cyAdapter] Image loaded for childId="${entryChildIdForNode}" originalUrl="${originalImageUrl}" length=${loadedImageUrl?.length || 0}`);
              
              // *** FIX: Check if callback is still valid before calling ***
              if (onImageLoaded && typeof onImageLoaded === 'function') {
                try {
                  onImageLoaded(entryChildIdForNode, loadedImageUrl);
                } catch (err) {
                  printDebug(`❌ [cyAdapter] Error in onImageLoaded callback: ${err.message}`);
                }
              }
              
              if (GRAYSCALE_IMAGES && shouldProcessForGrayscale(loadedImageUrl, TEST_ICON_SVG)) {
                printDebug(`🎨 [cyAdapter] Starting grayscale (post-display) for: ${originalImageUrl}`);
                preprocessImageToGrayscale(loadedImageUrl, originalImageUrl, TEST_ICON_SVG).then(grayscaleUrl => {
                  printDebug(`✅ [cyAdapter] Grayscale conversion complete for: ${originalImageUrl}`);
                  if (onImageLoaded && typeof onImageLoaded === 'function') { 
                    try {
                      onImageLoaded(entryChildIdForNode, grayscaleUrl); 
                    } catch (err) {
                      printDebug(`❌ [cyAdapter] Error in grayscale onImageLoaded callback: ${err.message}`);
                    }
                  }
                }).catch(error => { 
                  console.warn(`❌ [cyAdapter] Grayscale conversion failed for: ${originalImageUrl}`, error); 
                });
              }
            }).catch(error => {
              pendingImageLoads.delete(loadKey);
              console.warn(`❌ [cyAdapter] Failed to load image: ${originalImageUrl}`, error);
            });
          } else {
            printDebug(`⚠️ [cyAdapter] No effective CDN base URL available during load for '${imageUrl}'`);
          }
        } else {
          printDebug(`⏳ [cyAdapter] Image already loading: ${imageUrl}`);
        }
        imageUrl = defaultPlaceholder || TEST_ICON_SVG; // placeholder while loading
      } else {
        printDebug(`🔒 [cyAdapter] Skipping image load (not forced): ${imageUrl}`);
        imageUrl = defaultPlaceholder || TEST_ICON_SVG;
      }
    }
    
    // Apply grayscale to images that are already data URLs (cached images) - but not SVGs
    if (GRAYSCALE_IMAGES && shouldProcessForGrayscale(imageUrl, TEST_ICON_SVG)) {
      const originalPath = n.imageUrl; // The original filename
      let cached = getCachedGrayscaleImage(originalPath);
      if (!cached) {
        cached = getCachedGrayscaleImage(imageUrl); // Fallback to data URL key
      }
      
      if (cached) {
        printDebug(`✅ [cyAdapter] Using cached grayscale for data URL (key: ${originalPath ? 'path-based' : 'url-based'})`);
        imageUrl = cached; // already grayscale
      } else {
        printDebug(`🔄 [cyAdapter] Queueing grayscale conversion (will update later) for cached data URL`);
        preprocessImageToGrayscale(imageUrl, originalPath, TEST_ICON_SVG); // background; node shows color first
      }
    }
    
    const parentId = n.id; // domain id becomes parent container id
    const entryChildId = `${parentId}__entry`; // child visual node
    const entryClasses = markAsNew ? 'entry node-entering' : 'entry';
    
    nodes.push(
      {
        group: 'nodes',
        data: { id: parentId, size: n.size ?? 'regular', color: n.color ?? 'gray', label: '', isContainer: true },
        position: { x: n.x, y: n.y },
        selectable: true,
        grabbable: mode === 'editing',
        classes: 'entry-parent'
      },
      {
        group: 'nodes',
        data: { id: entryChildId, parent: parentId, label: n.title ?? '', color: n.color ?? 'gray', size: n.size ?? 'regular', imageUrl, originalImageUrl: n.imageUrl, isNewlyCreated: markAsNew },
        position: { x: n.x, y: n.y },
        selectable: false,
        grabbable: false,
        classes: entryClasses
      }
    );
  });

  // Leave out edges whose source or target node doesn't exist: Cytoscape throws on
  // them, which used to leave the app with no graph (also after reloads, because the
  // map was already saved). The domain graph keeps them; only rendering skips them.
  const nodeIds = new Set(g.nodes.map(n => n.id));
  const renderable = g.edges.filter(e => {
    if (nodeIds.has(e.source) && nodeIds.has(e.target)) return true;
    console.warn(`[elements] Skipping edge "${e.id}": ${nodeIds.has(e.source) ? '' : `source "${e.source}" `}${nodeIds.has(e.target) ? '' : `target "${e.target}" `}not found`);
    return false;
  });

  const edges = renderable.map(e => ({
    group: "edges",
    data: {
      id: e.id,
      source: e.source,
      target: e.target,
      direction: e.direction ?? "forward"
    },
    selectable: true
  }));

  return [...nodes, ...edges];
}
