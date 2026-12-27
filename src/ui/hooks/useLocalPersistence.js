// src/ui/hooks/useLocalPersistence.js
// Autosaves the map (debounced) and the small view preferences to localStorage.
// Effect bodies moved verbatim from App.jsx.
import { useEffect, useRef } from 'react';
import { printDebug } from '../../shared/debug.js';
import {
  saveToLocal, saveModeToLocal, saveMapNameToLocal, saveUndoStateToLocal,
  saveOrientationToLocal, saveCompassVisibleToLocal,
  saveUniversalMenuCollapsed, saveGraphControlsCollapsed, saveCameraInfoCollapsed,
} from '../../adapters/storage/localStorageRepository.js';
import { saveNoteCountOverlay } from '../../adapters/storage/viewStateStore.js';

export function useLocalPersistence({
  graphData, mode, mapName, cdnBaseUrl, orientation, bgImage, isLoadingFromCDN,
  lastUndoState, showNoteCountOverlay, compassVisible,
  universalMenuCollapsed, graphControlsCollapsed, cameraInfoCollapsed,
}) {
  const persistTimerRef = useRef(null);
  const pendingSaveRef = useRef(null); // the debounced save not yet written, if any

  // Issue 54: write a pending save right away when the page is left (reload, close, navigate),
  // so the debounce can't drop the latest edit. pagehide only: a beforeunload listener keeps
  // pages out of Firefox's back/forward cache.
  useEffect(() => {
    const flush = () => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      clearTimeout(persistTimerRef.current);
      pendingSaveRef.current = null;
      saveToLocal(pending);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  useEffect(() => {
    // Don't persist while loading from CDN to avoid overwriting CDN data
    if (isLoadingFromCDN) {
      printDebug('[PERSISTENCE] Skipping persistence during CDN load');
      clearTimeout(persistTimerRef.current);
      pendingSaveRef.current = null;
      return;
    }

    // Debounce writes: coalesce rapid changes (e.g. every keystroke while editing a title)
    // into a single localStorage write 500ms after the last change.
    clearTimeout(persistTimerRef.current);
    const dataWithModeAndName = { ...graphData, mode, mapName, cdnBaseUrl, orientation, bgImage };
    pendingSaveRef.current = dataWithModeAndName;
    persistTimerRef.current = setTimeout(() => {
      pendingSaveRef.current = null;
      printDebug('[PERSISTENCE] Saving to local:', {
        nodeCount: dataWithModeAndName.nodes.length,
        mapName: dataWithModeAndName.mapName,
        mode: dataWithModeAndName.mode,
      });
      saveToLocal(dataWithModeAndName);
    }, 500);

    return () => clearTimeout(persistTimerRef.current);
  }, [graphData, mode, mapName, cdnBaseUrl, orientation, bgImage, isLoadingFromCDN]);

  // Save mode to localStorage
  useEffect(() => {
    saveModeToLocal(mode);
  }, [mode]);

  // Save map name to localStorage
  useEffect(() => {
    saveMapNameToLocal(mapName);
  }, [mapName]);

  // Save undo state to localStorage
  useEffect(() => {
    saveUndoStateToLocal(lastUndoState);
  }, [lastUndoState]);

  // Save note count overlay state to localStorage
  useEffect(() => {
    saveNoteCountOverlay(showNoteCountOverlay);
  }, [showNoteCountOverlay]);

  // Persist orientation & compass visibility
  useEffect(() => { saveOrientationToLocal(orientation); }, [orientation]);
  useEffect(() => { saveCompassVisibleToLocal(compassVisible); }, [compassVisible]);

  // Persist collapse states for UI panels
  useEffect(() => { saveUniversalMenuCollapsed(universalMenuCollapsed); }, [universalMenuCollapsed]);
  useEffect(() => { saveGraphControlsCollapsed(graphControlsCollapsed); }, [graphControlsCollapsed]);
  useEffect(() => { saveCameraInfoCollapsed(cameraInfoCollapsed); }, [cameraInfoCollapsed]);
}
