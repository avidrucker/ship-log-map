// src/bg/useBgImageState.js

/**
 * useBgImageState — Background image state + helpers
 *
 * Responsibilities
  // handy derived mapping for BgImageLayer "calibration"
  // ⚡ Memoized to prevent infinite render loops
  const calibration = useMemo(() => {
    console.log('🔄 [useBgImageState] Calibration recalculating:', { x: bgImage.x, y: bgImage.y, scale: bgImage.scale });
    return {
      tx: bgImage.x,
      ty: bgImage.y,
      s: (bgImage.scale ?? 100) / 100
    };
  }, [bgImage.x, bgImage.y, bgImage.scale]);s
 * - Encapsulates bg image metadata (src, x, y, scale, opacity, included, visible).
 * - Exposes load/delete/toggle/transform helpers for App to compose.
 *
 * Returns
 * - [bgImage, actions] where actions = { load(src), remove(), setVisible(bool),
 *   setIncluded(bool), setTransform({x,y,scale,opacity}) }
 */

import { useCallback, useEffect, useState, useMemo } from "react";
import { loadBgImageFromLocal as loadFromLocal, saveBgImageToLocal as saveToLocal } from "../../adapters/storage/bgImageStore.js";

/** Public hook API
 * - bgImage: state object
 * - setBgImage: raw setter (for power users / modal)
 * - modalOpen + open/close
 * - helpers: change, loadImage(file), deleteImage(), toggleVisible()
 */
export function useBgImageState() {
  const [bgImage, setBgImage] = useState(() => loadFromLocal() ?? ({
    imageUrl: "",
    included: false,
    x: 0,
    y: 0,
    scale: 100,
    opacity: 100,
    visible: false
  }));

  const [bgImageModalOpen, setBgImageModalOpen] = useState(false);

  // persist
  useEffect(() => { saveToLocal(bgImage); }, [bgImage]);

  // modal controls
  const openBgImageModal = useCallback(() => setBgImageModalOpen(true), []);
  const closeBgImageModal = useCallback(() => setBgImageModalOpen(false), []);

  // ergonomic updaters used by UI
  const changeBgImage = useCallback((next) => setBgImage(next), []);
  const loadImageFile = useCallback((file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      setBgImage((bg) => ({
        ...bg,
        included: true,
        imageUrl: e.target.result,
        visible: true
      }));
    };
    reader.readAsDataURL(file);
  }, []);
  const deleteImage = useCallback(() => {
    setBgImage((bg) => ({ ...bg, included: false, imageUrl: "", visible: false }));
  }, []);
  const toggleVisible = useCallback(() => {
    setBgImage((bg) => ({ ...bg, visible: !bg.visible }));
  }, []);

  // handy derived mapping for BgImageLayer "calibration"
  // ⚡ Memoized to prevent infinite render loops
  const calibration = useMemo(() => ({
    tx: bgImage.x,
    ty: bgImage.y,
    s: (bgImage.scale ?? 100) / 100
  }), [bgImage.x, bgImage.y, bgImage.scale]);

  return {
    bgImage,
    setBgImage,              // raw setter (kept for flexibility)
    bgImageModalOpen,
    openBgImageModal,
    closeBgImageModal,
    changeBgImage,
    loadImageFile,
    deleteImage,
    toggleVisible,
    calibration
  };
}
