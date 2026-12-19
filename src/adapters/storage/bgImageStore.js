// src/adapters/storage/bgImageStore.js
// localStorage access for the background image settings (moved verbatim from ui/background/useBgImageState.js).
import { printDebug } from "../../shared/debug";

/** LocalStorage key */
const LS_KEY = "shipLogBgImage";

/** Shape (documented for clarity)
 * {
 *   imageUrl: string,
 *   x: number,      // world offset
 *   y: number,      // world offset
 *   scale: number,  // percent (100 = 1:1 world-per-image-px)
 *   opacity: number,// 0..100
 *   visible: boolean
 * }
 */

export function loadBgImageFromLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // basic defensive defaults
    const result = {
      included: typeof parsed.included === "boolean" ? parsed.included : false,
      imageUrl: parsed.imageUrl ?? "",
      x: Number.isFinite(parsed.x) ? parsed.x : 0,
      y: Number.isFinite(parsed.y) ? parsed.y : 0,
      scale: Number.isFinite(parsed.scale) ? parsed.scale : 100,
      opacity: Number.isFinite(parsed.opacity) ? parsed.opacity : 100,
      visible: typeof parsed.visible === "boolean" ? parsed.visible : false
    };
    return result;
  } catch (err) {
    printDebug("Failed to load bg image from localStorage:", err);
    return null;
  }
}

export function saveBgImageToLocal(bg) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(bg));
  } catch {
    printDebug("Failed to save bg image to localStorage")
  }
}
