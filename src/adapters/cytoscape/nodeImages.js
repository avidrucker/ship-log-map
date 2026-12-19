// src/adapters/cytoscape/nodeImages.js
// Grayscale cache controls and forced per-node image refresh.
// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)

import { TEST_ICON_SVG } from "../../shared/testAssets.js";
import { GRAYSCALE_IMAGES } from "../../shared/config/features.js";
import { preprocessImageToGrayscale, clearGrayscaleCache as clearGrayscaleCacheUtil } from "../images/grayscale.js";
import { loadImageWithFallback } from "../cdn/imageLoader.js";
import { printDebug } from "../../shared/debug.js";
import { getActiveCy } from "./adapterState.js";

// Re-export clear function from grayscale utils
export const clearGrayscaleCache = clearGrayscaleCacheUtil;

// Re-export hasPendingGrayscaleConversions for backward compatibility
export { hasPendingGrayscaleConversions } from '../images/grayscale.js';

// Re-export updateCompletedGrayscaleImages for backward compatibility  
export { updateCompletedGrayscaleImages } from '../images/grayscale.js';

// Force immediate image update for a specific node
export async function forceNodeImageUpdate(nodeId, imagePath, mapName, cdnBaseUrl, immediateImageUrl = null) {
  printDebug(`🔄 [cyAdapter] Forcing image update for node ${nodeId} with path: ${imagePath}`);
  
  if (!getActiveCy() || getActiveCy().destroyed()) {
    printDebug(`⚠️ [cyAdapter] No active Cytoscape instance, cannot update node image`);
    return false;
  }

  const node = getActiveCy().getElementById(nodeId);
  if (!node || node.length === 0) {
    printDebug(`⚠️ [cyAdapter] Node ${nodeId} not found in active Cytoscape instance`);
    return false;
  }

  try {
    let imageUrl;
    
    if (immediateImageUrl) {
      printDebug(`⚡ [cyAdapter] Using immediate image URL for node ${nodeId}`);
      imageUrl = immediateImageUrl;
    } else {
      imageUrl = await loadImageWithFallback(imagePath, mapName, cdnBaseUrl);
      printDebug(`✅ [cyAdapter] Loaded image for immediate update: ${imageUrl.substring(0, 50)}...`);
    }
    
    let finalImageUrl = imageUrl;
    if (GRAYSCALE_IMAGES && !imageUrl.includes('data:image/svg+xml')) {
      finalImageUrl = await preprocessImageToGrayscale(imageUrl, imagePath, TEST_ICON_SVG);
      printDebug(`🎨 [cyAdapter] Applied grayscale for immediate update`);
    }
    
    node.data('imageUrl', finalImageUrl);
    //// currentActiveCy.style().update();
    printDebug(`✅ [cyAdapter] Successfully updated node ${nodeId} image immediately`);
    
    return true;
  } catch (error) {
    printDebug(`❌ [cyAdapter] Failed to force update node ${nodeId} image:`, error);
    return false;
  }
}
