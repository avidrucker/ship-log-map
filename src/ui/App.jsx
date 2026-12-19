// src/App.jsx

/**
 * Outer Wilds–style Rumor Map — Application Shell
 *
 * REFACTORING STATUS - STEP 2 COMPLETED:
 * ✅ Graph Operations Hook (useGraphOperations) - COMPLETED
 *    - Replaced handleFitToView() with graphOps.handleFitGraph()
 *    - Replaced handleRotateMap() with graphOps.handleRotateRight() 
 *    - Removed rotateCompassOnly import (no longer needed)
 *    - Benefits: Direct Cytoscape manipulation, consistent camera updates
 *    - Note: graphOps.handleRotateNodesAndMap still uses local implementation (complex node rotation)
 * 
 * ✅ Map Loading Hook (useMapLoading) - COMPLETED
 *    - Replaced large URL monitoring useEffect with modular hook
 *    - Delegates CDN loading to cdnHelpers.js (no duplication)
 *    - Handles URL monitoring, mode logic, background image loading
 *    - Benefits: Cleaner App.jsx, reusable URL monitoring logic
 * 
 * ✅ Modal State Hook and Keyboard Handlers Hook - COMPLETED
 * 🔄 Modal State Hook (useModalState) - Modal open/close state management  
 * 🔄 Keyboard Handlers Hook (useKeyboardHandlers) - Keyboard shortcuts
 *
 * Responsibilities
 * - Owns top-level application state (graph data, UI mode, selections, modals).
 * - Coordinates data flow between domain logic (graph ops), Cytoscape rendering,
 *   background image layer, import/export, and feature flags.
 * - Bootstraps initial map from defaults, URL params, JSON file upload, or CDN.
 *
 * Key Interactions
 * - Renders <CytoscapeGraph/> and wires its callbacks to reducer actions.
 * - Hosts global controls: <UniversalControls/>, <GraphControls/>, modals
 *   (NoteEditor/Viewer, Debug, Share, BgImage).
 * - Uses useCytoscapeInstance() for lifecycle/sizing/fit control and camera info.
 * - Validates loaded maps via loadAndValidateRumorMapFromFile().
 *
 * State & Data Shape
 * - nodes: [{ id, label, x, y, color, image, noteCount, ... }]
 * - edges: [{ id, source, target, ... }]
 * - bgImage: { src, x, y, scale, opacity, included, visible }
 * - selection: { nodeIds: Set, edgeIds: Set }
 * - mode: 'editing' | 'playing'
 *
 * Gotchas
 * - Keep the graph as the single source of truth—Cytoscape does not mutate domain
 *   state directly; all edits flow through reducer actions.
 * - Avoid tight render loops: useMemo/useCallback where appropriate.
 * - URL/query import and JSON import must update BOTH domain state and UI toggles.
 */

import React, { useState, useEffect, useCallback, useRef, useReducer, useMemo, Suspense } from "react";
const CytoscapeGraph = React.lazy(() => import("./components/CytoscapeGraph.jsx"));
import defaultShipLogData from "../contexts/map/domain/defaultMap.json";
import GraphControls from "./components/GraphControls.jsx";
import UniversalControls from "./components/UniversalControls.jsx";
import NoteEditorModal from "./components/NoteEditorModal.jsx";
import NoteViewerModal from "./components/NoteViewerModal.jsx";
import DebugModal from "./components/DebugModal.jsx";
import ShareModal from "./components/ShareModal.jsx";
import ReadingModal from "./components/ReadingModal.jsx";
import CameraInfo from "./components/CameraInfo.jsx";
import ErrorDisplay from "./components/ErrorDisplay.jsx";
import CdnLoadingOverlay from "./components/CdnLoadingOverlay.jsx";
import CompassOverlay from "./components/CompassOverlay.jsx";
import { useCytoscapeInstance } from "./hooks/useCytoscapeInstance";
import { appStateReducer, initialAppState, ACTION_TYPES } from "./state/appStateReducer";
import { ZOOM_TO_SELECTION, DEBUG_LOGGING, DEV_MODE, GRAYSCALE_IMAGES, CAMERA_INFO_HIDDEN } from "../shared/config/features.js";
import { RESIZE_TRANSITION_MS } from "../shared/designTokens.js";
import { handleLoadFromCdn, setCdnBaseUrl, getCdnBaseUrl } from "../adapters/cdn/cdnMapLoader.js"; // getMapUrlFromQuery, clearQueryParams
import BgImageModal from "./components/BgImageModal.jsx";
import { useBgImageState } from "./background/useBgImageState";
// import { loadImageWithFallback } from "../adapters/cdn/imageLoader.js";
// import { dataUrlOrBlobToWebpDataUrl } from "../adapters/images/imageProcessing.js"
// import { serializeGraph } from "../contexts/map/domain/graphOps.js";
import { normalizeGraphData, hydrateCoordsIfMissing } from "../contexts/map/domain/mapNormalization.js";

// 🚀 New imports: centralized persistence + edge id helper
import { saveToLocal, loadFromLocal, saveModeToLocal, loadModeFromLocal, saveUndoStateToLocal, loadUndoStateFromLocal, saveMapNameToLocal, loadMapNameFromLocal, loadUniversalMenuCollapsed, loadGraphControlsCollapsed, loadCameraInfoCollapsed, saveUniversalMenuCollapsed, saveGraphControlsCollapsed, saveCameraInfoCollapsed } from "../adapters/storage/localStorageRepository.js";
// Add new persistence imports
import { loadOrientationFromLocal, saveOrientationToLocal, loadCompassVisibleFromLocal, saveCompassVisibleToLocal } from '../adapters/storage/localStorageRepository.js';
// renameNode moved to useNoteDataMutations hook
import { printDebug, printWarn } from "../shared/debug.js";
// import { rotateNodesAndCompass } from '../contexts/map/domain/rotation.js';  // REFACTOR STEP 1: Removed rotateCompassOnly - now using graphOps.handleRotateRight
import { getCanEditFromQuery, hasAnyQueryParams } from "../adapters/browser/queryParams.js";

// REFACTOR STEP 1: Import graph operations hook
import { useGraphOperations } from "./hooks/useGraphOperations.js";

// REFACTOR STEP 2: Import map loading hook for URL monitoring  
import { useMapLoading } from "./hooks/useMapLoading.js";

// REFACTOR STEP 3: Modal state + keyboard hooks
import { useKeyboardHandlers } from "./hooks/useKeyboardHandlers.js";

// camera hook (live viewport + debounced commits)
import { useCamera } from "./hooks/useCamera.js";

import { useUndo } from "./hooks/useUndo.js";

import { useImportExport } from "./hooks/useImportExport.js";
import { useNoteDataMutations } from "./hooks/useNoteDataMutations.js";
import { useNoteViewingState } from "./hooks/useNoteViewingState.js";
import { useReadingModal } from "./hooks/useReadingModal.js";

import { SearchUIProvider } from './search/SearchUIContext';
import { useSearchUI } from './search/useSearchUI';

import HashtagSearchBar from './search/HashtagSearchBar.jsx';

import { useGlobalSearchHotkeys } from './search/useGlobalSearchHotkeys.js';

import MobileSearchButton from './search/MobileSearchButton.jsx';

import useVisited from './hooks/useVisited.js';
import { makeVisitedLookup } from '../contexts/exploration/domain/visitedLookup.js';

import HelpModal from "./components/HelpModal.jsx";

import { cacheGraphImages } from '../adapters/browser/serviceWorker';

import { getNotesForTarget, hasContent } from '../contexts/map/domain/notes.js';

function uniqueSorted(arr) {
  return Array.from(new Set(arr)).sort();
}

function hashList(urls) {
  // tiny DJB2 string hash
  let h = 5381;
  for (let i = 0; i < urls.length; i++) {
    const s = urls[i];
    for (let j = 0; j < s.length; j++) {
      h = ((h << 5) + h) ^ s.charCodeAt(j);
    }
  }
  // stringify as base36 so it's short
  return (h >>> 0).toString(36);
}

/** ---------- helpers & migration ---------- **/
// Memoize the notes object itself to prevent unnecessary re-renders
const createGetNodeNotes = (notes) => (node) => {
  const nodeNotes = notes?.[node.id];
  return Array.isArray(nodeNotes) ? nodeNotes : [];
};

const createGetEdgeNotes = (notes) => (edge) => {
  const edgeNotes = notes?.[edge.id];
  return Array.isArray(edgeNotes) ? edgeNotes : [];
};

// Add this helper at the top of App.jsx or in a separate utils file
// Replace the buildFullImageUrl function with this improved version:
// Normalizes a CDN base + image path so the map segment appears exactly once
function buildFullImageUrl(imageUrl, cdnBaseUrl, mapName) {
  // 1) keep data URLs as-is
  if (!imageUrl || imageUrl.startsWith('data:')) return imageUrl;

  // 2) absolute URLs: return as-is
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl;

  if (!cdnBaseUrl) return imageUrl;

  // Normalize pieces
  const baseNoTrail = cdnBaseUrl.replace(/\/+$/, '');   // remove trailing slash(es)
  let pathNoLead   = imageUrl.replace(/^\/+/, '');      // remove leading slash(es)

  // Detect both encoded and decoded mapName at the beginning of the path
  const mapNameDecoded = mapName || '';
  const mapNameEncoded = encodeURIComponent(mapNameDecoded);

  const startsWithDecoded = pathNoLead.startsWith(mapNameDecoded + '/');
  const startsWithEncoded = pathNoLead.startsWith(mapNameEncoded + '/');

  // If the path already starts with the map name (decoded or encoded), strip it once
  if (startsWithDecoded) {
    pathNoLead = pathNoLead.slice((mapNameDecoded + '/').length);
  } else if (startsWithEncoded) {
    pathNoLead = pathNoLead.slice((mapNameEncoded + '/').length);
  }

  // Now ensure the base ends with exactly one map segment.
  // If base already ends with the map name (encoded or decoded), keep it;
  // otherwise append the ENCODED map name (safe for URLs).
  const baseEndsWithDecoded = baseNoTrail.endsWith('/' + mapNameDecoded);
  const baseEndsWithEncoded = baseNoTrail.endsWith('/' + mapNameEncoded);

  const baseWithMap = (baseEndsWithDecoded || baseEndsWithEncoded)
    ? baseNoTrail
    : `${baseNoTrail}/${mapNameEncoded}`;

  // Join
  return `${baseWithMap}/${pathNoLead}`;
}


function App() {
  
  // previously editingEnabled, getEditingEnabledFromQuery
  const canEdit = getCanEditFromQuery() || !hasAnyQueryParams();

  const fileInputRef = useRef(null);
  // Cached overlayManager module — populated on mount so resize animations are
  // ready on the first double-click without an async await in the hot path.
  const overlayManagerRef = useRef(null);
  useEffect(() => {
    import('../adapters/cytoscape/overlays.js').then(m => { overlayManagerRef.current = m; });
  }, []);
  // Per-node resize timer map: nodeId → timerId. Allows cancelling an in-flight
  // re-attach if the user double-clicks the same node again before the timer fires.
  const resizeTimersRef = useRef(new Map());
  // Ref to track current CDN loading operation
  const currentCdnLoadRef = useRef(null);
  // Suppress "empty selection" close while we're switching/opening a target
  const suppressEmptyCloseRef = useRef(false);
  const graphDataNodesRef = useRef([]);

  // Use the Cytoscape instance management hook
  const {
    setCytoscapeInstance,
    getCytoscapeInstance,
    updateNodeInPlace,
    clearCytoscapeSelections,
    getViewportCenter,
    exportNodePositions,
    // Camera state management for zoom-to-selection
    saveOriginalCamera, // eslint-disable-line no-unused-vars
    restoreOriginalCamera,
    fitToSelection,
    hasOriginalCamera
  } = useCytoscapeInstance();

  // ---------- Background image (encapsulated) ----------
  const {
    bgImage,
    setBgImage,
    bgImageModalOpen,
    openBgImageModal,
    closeBgImageModal,
    changeBgImage,
    loadImageFile,
    deleteImage,
    toggleVisible: toggleBgImageVisible,
    calibration: bgCalibration
  } = useBgImageState();

  // Get search UI context for opening the search bar
  const { open: openSearchBar, isOpen } = useSearchUI();

  // ---------- graph (nodes/edges/notes/mode) ----------
  const [graphData, setGraphData] = useState(() => {
    // Try new persistence; fall back to default
    const saved = loadFromLocal();
    if (saved) {
      return saved;
    }
    // default data normalized
    return defaultShipLogData;
  });

  // ---------- reducer state (camera, selections, ui) ----------
  const [appState, dispatchAppState] = useReducer(appStateReducer, {
    ...initialAppState,
    camera: {
      zoom: (() => {
        const saved = localStorage.getItem("shipLogCamera");
        return saved ? JSON.parse(saved).zoom || 1 : 1;
      })(),
      position: (() => {
        const saved = localStorage.getItem("shipLogCamera");
        return saved ? JSON.parse(saved).position || { x: 0, y: 0 } : { x: 0, y: 0 };
      })()
    },
    mode: (() => {
      // If canEdit is false → hard-read-only
      if (!canEdit) return 'playing';
      // Prefer persisted mode to preserve across refresh; else fallback to stored graph or default
      const saved = loadFromLocal();
      if (saved && typeof saved.mode === 'string') return saved.mode;
      return loadModeFromLocal();
    })(),
    mapName: (() => {
      const saved = loadFromLocal();
      if (saved && typeof saved.mapName === 'string') {
        return saved.mapName;
      }
      return loadMapNameFromLocal();
    })(),
    cdnBaseUrl: (() => {
      const saved = loadFromLocal();
      if (saved && typeof saved.cdnBaseUrl === 'string') {
        return saved.cdnBaseUrl;
      }
      return getCdnBaseUrl();
    })(),
    orientation: loadOrientationFromLocal(),
    ui: {
      shouldFitOnNextRender: false,
      loadError: null,
      universalMenuCollapsed: !canEdit ? true : loadUniversalMenuCollapsed(),
      graphControlsCollapsed: !canEdit ? true : loadGraphControlsCollapsed(),
      cameraInfoCollapsed: !canEdit ? true : loadCameraInfoCollapsed(),
      compassVisible: loadCompassVisibleFromLocal()
    },
    undo: {
      lastGraphState: loadUndoStateFromLocal()
    },
    lastLoadedMapUrl: localStorage.getItem('shipLogLastLoadedMapUrl') || '' // Track last loaded map URL for CDN
  });

  // Extract frequently used state for easier access
  const { selections, camera, ui, mode, mapName, cdnBaseUrl, undo, orientation } = appState;
  const compassVisible = ui.compassVisible;
  const selectedNodeIds = selections.nodes.ids;
  const nodeSelectionOrder = selections.nodes.order;
  const selectedEdgeIds = selections.edges.ids;
  const noteEditingTarget = selections.noteEditing.targetId;
  const noteEditingType = selections.noteEditing.targetType;
  const noteViewingTarget = selections.noteViewing.targetId;
  const debugModalOpen = selections.debugModal.isOpen;
  const helpModalOpen = selections.helpModal.isOpen;
  const zoomLevel = camera.zoom;
  const cameraPosition = camera.position;
  const shouldFitOnNextRender = ui.shouldFitOnNextRender;
  const loadError = ui.loadError;
  const lastUndoState = undo.lastGraphState;
  const universalMenuCollapsed = ui.universalMenuCollapsed;
  const graphControlsCollapsed = ui.graphControlsCollapsed;
  const cameraInfoCollapsed = ui.cameraInfoCollapsed;

  // Local UI state (not yet in reducer): note count overlay
  const [showNoteCountOverlay, setShowNoteCountOverlay] = useState(() => {
    try { return JSON.parse(localStorage.getItem('shipLogNoteCountOverlay')) || false; } catch { return false; }
  });
  const handleToggleNoteCountOverlay = useCallback(() => {
    setShowNoteCountOverlay(v => !v);
  }, []);

  // Reading modal state + callbacks
  const { readingModalOpen, openReadingModal, closeReadingModal } = useReadingModal({
    dispatchAppState,
    universalMenuCollapsed,
  });

  // Set up global hotkeys for search (Ctrl+F to open, Escape is handled by the search bar itself)
  // Disable search hotkey when reading modal is open to allow normal browser search
  useGlobalSearchHotkeys(openSearchBar, readingModalOpen);

  // Share modal (local state — no reducer needed)
  const [isShareModalOpen, setShareModalOpen] = useState(false);
  const openShareModal = useCallback(() => setShareModalOpen(true), []);
  const closeShareModal = useCallback(() => setShareModalOpen(false), []);

  // Individual modal dispatch callbacks (debug + help)
  const openDebugModal = useCallback(() => dispatchAppState({ type: ACTION_TYPES.OPEN_DEBUG_MODAL }), [dispatchAppState]);
  const closeDebugModal = useCallback(() => dispatchAppState({ type: ACTION_TYPES.CLOSE_DEBUG_MODAL }), [dispatchAppState]);
  const openHelpModal = useCallback(() => dispatchAppState({ type: ACTION_TYPES.OPEN_HELP_MODAL }), [dispatchAppState]);
  const closeHelpModal = useCallback(() => dispatchAppState({ type: ACTION_TYPES.CLOSE_HELP_MODAL }), [dispatchAppState]);

  // Initialize undo hook
  const { clearUndoState, saveUndoCheckpoint, applyUndoIfAvailable, canUndo } = useUndo(
    appState, 
    dispatchAppState, 
    getCytoscapeInstance, 
    clearCytoscapeSelections
  );

  // Initialize import/export hook // openShareModalWithCurrentState
  const { handleFileSelect, handleNewMap, exportGraphToJson } = useImportExport({
    dispatch: dispatchAppState,
    graph: {
      nodes: graphData.nodes,
      edges: graphData.edges,
      notes: graphData.notes,
      mode: mode,
      mapName: mapName,
      cdnBaseUrl: cdnBaseUrl,
      orientation: orientation,
      compassVisible: compassVisible,
      bgImage: bgImage
    },
    setBgImage,
    clearUndoState,
    onOpenShareModal: openShareModal,
    setGraphData,
    clearCytoscapeSelections,
    defaultShipLogData,
    getCanEditFromQuery,
    hasAnyQueryParams
  });

  // CDN loading state
  // const [currentMapUrl, setCurrentMapUrl] = useState(null); // Initialize as null to force initial check
  
  const [cdnLoadingState, setCdnLoadingState] = useState({ 
    isLoading: false, 
    error: null 
  });
  const [isLoadingFromCDN, setIsLoadingFromCDN] = useState(false); // Flag to prevent persistence conflicts

  // Single seam for undoable graph mutations: captures a checkpoint then applies the update.
  // All callers use this instead of calling saveUndoCheckpoint + setGraphData separately.
  const setGraphDataWithUndo = useCallback((updater) => {
    saveUndoCheckpoint({
      nodes: graphData.nodes,
      edges: graphData.edges,
      notes: graphData.notes,
      orientation
    });
    setGraphData(updater);
  }, [saveUndoCheckpoint, graphData, orientation, setGraphData]);

  // REFACTOR STEP 1: Initialize graph operations hook
  // This replaces individual handleFitToView, handleRotateMap, etc. functions
  const graphOps = useGraphOperations({
    cy: getCytoscapeInstance(),
    dispatch: dispatchAppState,
    graph: {
      nodes: graphData.nodes,
      edges: graphData.edges,
      notes: graphData.notes,
      orientation: orientation
    },
    selections: {
      selectedNodeIds,
      nodeSelectionOrder,
      selectedEdgeIds
    },
    setGraphData: setGraphDataWithUndo,
    clearCytoscapeSelections,
    updateNodeInPlace,
    getViewportCenter
  });

  // REFACTOR STEP 2: Initialize map loading hook for URL monitoring
  // This replaces the large URL monitoring useEffect in App.jsx
  useMapLoading({
    appState,
    dispatchAppState,
    defaultShipLogData,
    setGraphData,
    setBgImage,
    clearUndoState,
    setCdnLoadingState,
    setIsLoadingFromCDN,
    clearCytoscapeSelections,
    saveModeToLocal,
    loadModeFromLocal,
    currentCdnLoadRef,
    cdnBaseUrl,
    ACTION_TYPES
  });

  const toggleUniversalMenu = useCallback(() =>
    dispatchAppState({ type: ACTION_TYPES.SET_UNIVERSAL_MENU_COLLAPSED, payload: { collapsed: !universalMenuCollapsed } }),
  [dispatchAppState, universalMenuCollapsed]);
  const toggleGraphControls = useCallback(() =>
    dispatchAppState({ type: ACTION_TYPES.SET_GRAPH_CONTROLS_COLLAPSED, payload: { collapsed: !graphControlsCollapsed } }),
  [dispatchAppState, graphControlsCollapsed]);
  const toggleCameraInfo = useCallback(() =>
    dispatchAppState({ type: ACTION_TYPES.SET_CAMERA_INFO_COLLAPSED, payload: { collapsed: !cameraInfoCollapsed } }),
  [dispatchAppState, cameraInfoCollapsed]);


  // ---------- debug taps ----------
  // useEffect(() => { printDebug('🏠 App: zoomLevel changed to:', zoomLevel); }, [zoomLevel]);
  // useEffect(() => { printDebug('🏠 App: cameraPosition changed to:', cameraPosition); }, [cameraPosition]);
  // useEffect(() => { printDebug('🏠 App: shouldFitOnNextRender changed to:', shouldFitOnNextRender); }, [shouldFitOnNextRender]);
  // useEffect(() => { printDebug('🎮 App: mode changed to:', mode); }, [mode]);
  // useEffect(() => { 
  //   printDebug('📊 App: graphData changed - nodes:', graphData.nodes.length, 'edges:', graphData.edges.length, 'mapName:', graphData.mapName || 'default'); 
  //   printDebug('📊 [App] graphData changed:', { 
  //     nodeCount: graphData.nodes.length, 
  //     edgeCount: graphData.edges.length, 
  //     mapName: graphData.mapName || 'default',
  //     firstNode: graphData.nodes[0] ? `${graphData.nodes[0].id} (${graphData.nodes[0].title})` : 'none'
  //   });
  // }, [graphData]);

  // Add a special debug effect to track when graphData actually changes
  // useEffect(() => {
  //   printDebug('🔄 [App] graphData state updated! New data:', {
  //     nodeCount: graphData.nodes.length,
  //     edgeCount: graphData.edges.length,
  //     mapName: graphData.mapName,
  //     mode: graphData.mode,
  //     cdnBaseUrl: graphData.cdnBaseUrl,
  //     timestamp: new Date().toISOString()
  //   });
  // }, [graphData]);

  // REFACTOR STEP 2: URL monitoring is now handled by useMapLoading hook
  // Previous large URL monitoring useEffect has been moved to hooks/useMapLoading.js

// ---------- persistence ----------
  const persistTimerRef = useRef(null);
  useEffect(() => {
    // Don't persist while loading from CDN to avoid overwriting CDN data
    if (isLoadingFromCDN) {
      printDebug('[PERSISTENCE] Skipping persistence during CDN load');
      return;
    }

    // Debounce writes: coalesce rapid changes (e.g. every keystroke while editing a title)
    // into a single localStorage write 500ms after the last change.
    clearTimeout(persistTimerRef.current);
    const dataWithModeAndName = { ...graphData, mode, mapName, cdnBaseUrl, orientation, bgImage };
    persistTimerRef.current = setTimeout(() => {
      printDebug('[PERSISTENCE] Saving to local:', {
        nodeCount: dataWithModeAndName.nodes.length,
        mapName: dataWithModeAndName.mapName,
        mode: dataWithModeAndName.mode,
      });
      saveToLocal(dataWithModeAndName);
    }, 500);

    return () => clearTimeout(persistTimerRef.current);
  }, [graphData, mode, mapName, cdnBaseUrl, orientation, bgImage, isLoadingFromCDN]);

  // Save CDN base URL to imageLoader storage
  useEffect(() => {
    setCdnBaseUrl(cdnBaseUrl);
  }, [cdnBaseUrl]);

  // 🔴 Live camera values (smooth BG), plus debounced reducer commits
  const {
    livePan,
    liveZoom,
    onViewportChange,
  } = useCamera(dispatchAppState, appState);

  // ✅ ADD: Save immediately on page unload (no debounce)
  useEffect(() => {
    const handleBeforeUnload = () => {
      try {
        localStorage.setItem("shipLogCamera", JSON.stringify({
          zoom: liveZoom,
          position: livePan
        }));
        printDebug('[CAMERA] Saved final camera state on unload:', { zoom: liveZoom, position: livePan });
      } catch (e) {
        printWarn('Failed to save camera on unload:', e);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // Also save when component unmounts
      handleBeforeUnload();
    };
  }, [liveZoom, livePan]);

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
    localStorage.setItem("shipLogNoteCountOverlay", JSON.stringify(showNoteCountOverlay));
  }, [showNoteCountOverlay]);

  // Persist orientation & compass visibility
  useEffect(() => { saveOrientationToLocal(orientation); }, [orientation]);
  useEffect(() => { saveCompassVisibleToLocal(compassVisible); }, [compassVisible]);

  // Persist collapse states for UI panels
  useEffect(() => { saveUniversalMenuCollapsed(universalMenuCollapsed); }, [universalMenuCollapsed]);
  useEffect(() => { saveGraphControlsCollapsed(graphControlsCollapsed); }, [graphControlsCollapsed]);
  useEffect(() => { saveCameraInfoCollapsed(cameraInfoCollapsed); }, [cameraInfoCollapsed]);

  // Manage grayscale cache based on feature flag
  useEffect(() => {
    // Clear grayscale cache if feature is disabled
    if (!GRAYSCALE_IMAGES) {
      import('../adapters/cytoscape/cytoscapeAdapter.js').then(({ clearGrayscaleCache }) => {
        clearGrayscaleCache();
      });
    }
  }, []); // Run once on mount

  // Note data mutations (update notes content, image, and title/ID)
  const { handleUpdateNotes, handleUpdateTitle, handleUpdateImage } = useNoteDataMutations({
    setGraphData,
    setGraphDataWithUndo,
    dispatchAppState,
    selectedNodeIds,
    nodeSelectionOrder,
    noteEditingTarget,
    noteViewingTarget,
    mapName,
    cdnBaseUrl,
  });

  const handleUndo = useCallback(() => {
    applyUndoIfAvailable(setGraphData);
  }, [applyUndoIfAvailable]);

  // Per-map visited state (persists to localStorage, never in domain JSON)
  const {
    visited,
    markNodeVisited,
    markEdgeVisited,
    clearForMap: clearVisitedForMap
  } = useVisited(mapName);

  const handleClearVisited = useCallback(() => {
    const confirmed = window.confirm(
      `Are you sure you want to clear all reading history for "${mapName}"?\n\n` +
      'This will mark all nodes and edges as unvisited (unseen). This action cannot be undone.'
    );
    
    if (confirmed) {
      clearVisitedForMap();
    }
  }, [clearVisitedForMap, mapName]);

  // Typewriter control: per-target session data (typewriterReady, isUnseenAtOpen).
  // Indexed by targetId; created/cleared via noteViewingState callbacks below.
  const [viewSessions, setViewSessions] = useState({});

  const noteViewingState = useNoteViewingState({
    dispatchAppState,
    fitToNode: (nodeId) => ZOOM_TO_SELECTION ? fitToSelection([nodeId], {
      animate: true,
      padding: 80,
      targetHalf: 'top',
      saveCamera: !hasOriginalCamera(),
      zoomLevel: 'close',
    }) : undefined,
    restoreCamera: () => {
      if (ZOOM_TO_SELECTION && mode === 'playing' && hasOriginalCamera()) {
        restoreOriginalCamera(true);
      }
    },
    clearSelections: () => {
      if (mode === 'playing') {
        dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
        clearCytoscapeSelections();
      }
    },
    onBeforeOpen: (nodeId, sessionId, targetType, _switching) => {
      const unseenAtOpen = isUnseen(nodeId) && hasContent(graphData, nodeId);
      setViewSessions(prev => ({
        ...prev,
        [nodeId]: { id: sessionId, isUnseenAtOpen: unseenAtOpen, typewriterReady: !ZOOM_TO_SELECTION },
      }));
      if (targetType === 'node') markNodeVisited(nodeId);
      else markEdgeVisited(nodeId);
    },
    onZoomComplete: (nodeId, sessionId) => {
      setViewSessions(prev => {
        const session = prev[nodeId];
        if (!session || session.id !== sessionId) return prev;
        return { ...prev, [nodeId]: { ...session, typewriterReady: true } };
      });
    },
    onClose: (nodeId) => {
      setViewSessions(prev => {
        const { [nodeId]: _, ...rest } = prev;
        return rest;
      });
    },
  });
  const handleStartNoteViewing = noteViewingState.open;
  const handleCloseNoteViewing = noteViewingState.close;

  // Track App renders (for debugging if needed)
  const renderCountRef = useRef(0);
  renderCountRef.current++;

  // Stable ID fingerprints — change only when nodes/edges are added or removed, not on position edits
  const nodeIdsKey = useMemo(() => graphData.nodes.map(n => n.id).join('|'), [graphData.nodes]);
  const edgeIdsKey = useMemo(() => graphData.edges.map(e => e.id).join('|'), [graphData.edges]);

  // Memoized visited lookup: isUnseen(id) -> boolean
  // Uses ID fingerprints so position-only changes (drags) don't rebuild the lookup
  const isUnseen = useMemo(
    () => makeVisitedLookup({ nodes: graphData.nodes, edges: graphData.edges, visited }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodeIdsKey, edgeIdsKey, visited]
  );

  // ✅ ADD THIS RIGHT AFTER THE HOOK DECLARATIONS
  //// console.log('🏁 [App] Component rendered with:', { cdnBaseUrl, mapName, nodeCount: graphData.nodes.length, firstNodeImage: graphData.nodes[0]?.imageUrl });

  /** ---------- handlers ---------- **/

  // REFACTOR STEP 1: Replace handleFitToView with hook function
  // OLD: const handleFitToView = useCallback(() => { dispatchAppState({ type: ACTION_TYPES.SET_SHOULD_FIT, payload: { shouldFit: true } }); }, []);
  // NEW: Use graphOps.handleFitGraph which directly calls cy.fit() with proper padding

  const handleFitCompleted = useCallback(() => {
    dispatchAppState({ type: ACTION_TYPES.SET_SHOULD_FIT, payload: { shouldFit: false } });
  }, []);

  const clearError = useCallback(() => {
    dispatchAppState({ type: ACTION_TYPES.SET_LOAD_ERROR, payload: { error: null } });
  }, []);

  // Memoized full image URL list — only rebuilds when imageUrl values (or CDN settings) change,
  // not on position/title edits. nodeIdsKey is a cheap proxy: if no nodes were added/removed
  // and no imageUrls changed, this won't recompute.
  const imageUrlsKey = useMemo(
    () => graphData.nodes.map(n => n.imageUrl ?? '').join('|'),
    [graphData.nodes]
  );
  const graphImageUrls = useMemo(() => {
    const raw = graphData.nodes.map(n => n.imageUrl).filter(u => u && u !== 'unspecified');
    return uniqueSorted(raw.map(u => buildFullImageUrl(u, cdnBaseUrl, mapName)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrlsKey, cdnBaseUrl, mapName]);

// Warm the SW image cache ONCE per image set (and when it changes).
// Fires only when: SW is available, CDN load is done, we're online, and the URL list changed.
const didWarmRef = useRef(false);
useEffect(() => {
  if (!('serviceWorker' in navigator)) return;
  if (isLoadingFromCDN) return; // wait until CDN load completes
  const full = graphImageUrls;
  if (full.length === 0) return;
  const hash = hashList(full);
  const key = `shipLog:imageListHash:${mapName || 'default'}`;
  const prev = localStorage.getItem(key);
  // Only warm if new set or first time this session
  if (prev === hash && didWarmRef.current) return;
  // If offline, retry once we're online
  const doWarm = () => {
    cacheGraphImages(full);               // handles SW-ready & controller internally
    localStorage.setItem(key, hash);      // remember this set
    didWarmRef.current = true;
  };
  if (navigator.onLine) {
    doWarm();
  } else {
    const once = () => { window.removeEventListener('online', once); doWarm(); };
    window.addEventListener('online', once, { once: true });
  }
}, [isLoadingFromCDN, graphImageUrls, mapName]);

  // Debug modal open/close now via modalOps

  const handleEdgeSelectionChange = useCallback((edgeIds) => {
    printDebug('🏠 App: Edge selection changed:', edgeIds);
    dispatchAppState({
      type: ACTION_TYPES.SET_EDGE_SELECTION,
      payload: { edgeIds }
    });

    // In playing mode, close note viewer if no edges are selected
    if (mode === 'playing' && edgeIds.length === 0 && noteViewingTarget) {
      handleCloseNoteViewing();
    }
  }, [mode, noteViewingTarget, handleCloseNoteViewing]);

  const handleNodeSelectionChange = useCallback((nodeIds) => {
    printDebug('🏠 App: Node selection changed to:', nodeIds);

    // -------- selection bookkeeping (unchanged semantics) --------
    const newSelectionOrder = [...nodeSelectionOrder];
    const filteredOrder = newSelectionOrder.filter(id => nodeIds.includes(id));
    const newNodes = nodeIds.filter(id => !newSelectionOrder.includes(id));
    const updatedOrder = [...filteredOrder, ...newNodes];

    dispatchAppState({
      type: ACTION_TYPES.SET_NODE_SELECTION,
      payload: { nodeIds, selectionOrder: updatedOrder }
    });

    // Clear guards when we have a selection
    if (nodeIds.length > 0) {
      suppressEmptyCloseRef.current = false;
    }
  }, [nodeSelectionOrder, dispatchAppState]);

  const handleNodeDoubleClick = useCallback((nodeId) => {
    printDebug('🏠 App: Node double-clicked:', nodeId);

    const node = graphData.nodes.find(n => n.id === nodeId);
    if (!node) return;

    let nextSize;
    switch (node.size) {
      case "regular": nextSize = "double"; break;
      case "double":  nextSize = "half";    break;
      case "half":    nextSize = "regular"; break;
      default:        nextSize = "regular"; break;
    }

    // Detach note-count badge from compound parent before the size data changes.
    // While detached it is a standalone node, so its font-size/text-margin-y CSS
    // transition does not dirty the compound-bounds cache each frame → 60fps.
    // Re-attach after the 300ms transition + a small buffer.
    const cy = getCytoscapeInstance();
    const om = overlayManagerRef.current;
    const t0 = performance.now();

    // Cancel any in-flight re-attach timer for this node before starting a new animation.
    const existingTimer = resizeTimersRef.current.get(nodeId);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      resizeTimersRef.current.delete(nodeId);
      // If we interrupted a detached badge, re-attach it immediately before detaching again.
      if (cy && om && !cy.destroyed()) om.endNodeResizeAnimation(cy, nodeId);
    }

    if (cy && om) om.startNodeResizeAnimation(cy, nodeId, nextSize);

    graphOps.handleNodeSizeChange(nodeId, nextSize);
    if (DEV_MODE) {
      console.info('[RESIZE] handleNodeSizeChange took', Math.round(performance.now() - t0), 'ms');
    }

    if (cy && om) {
      // Drive timeout from the same token as the CSS transition-duration so they
      // can never silently drift apart. +60ms = one extra frame of buffer.
      const timerId = setTimeout(() => {
        resizeTimersRef.current.delete(nodeId);
        if (!cy.destroyed()) {
          om.endNodeResizeAnimation(cy, nodeId);
          if (DEV_MODE) {
            console.info('[RESIZE] endNodeResizeAnimation fired at', Math.round(performance.now() - t0), 'ms after dblclick');
          }
        }
      }, RESIZE_TRANSITION_MS + 60);
      resizeTimersRef.current.set(nodeId, timerId);
    }
  }, [graphData.nodes, graphOps, getCytoscapeInstance]);

  const handleEdgeDoubleClick = useCallback((edgeId) => {
    printDebug('🏠 App: Edge double-clicked:', edgeId);
    
    // Find the current edge
    const edge = graphData.edges.find(e => e.id === edgeId);
    if (!edge) return;

    // Cycle through directions: forward -> backward -> bidirectional -> forward
    let nextDirection;
    switch (edge.direction) {
      case "forward":
        nextDirection = "backward";
        break;
      case "backward":
        nextDirection = "bidirectional";
        break;
      case "bidirectional":
        nextDirection = "forward";
        break;
      default:
        nextDirection = "forward";
        break;
    }

    graphOps.handleEdgeDirectionChange(edgeId, nextDirection);
  }, [graphData.edges, graphOps]);

  // REFACTOR STEP 1: Replace handleRotateMap with hook function  
  // OLD: const handleRotateMap = useCallback(() => { const next = rotateCompassOnly(orientation); dispatchAppState({ type: ACTION_TYPES.SET_ORIENTATION, payload: { orientation: next } }); }, [orientation]);
  // NEW: Use graphOps.handleRotateRight which handles the same 90° clockwise rotation

  const handleToggleCompass = useCallback(() => {
    dispatchAppState({ type: ACTION_TYPES.SET_COMPASS_VISIBLE, payload: { visible: !compassVisible } });
  }, [compassVisible]);

  // map name
  const setMapName = useCallback((newMapName) => {
    dispatchAppState({ type: ACTION_TYPES.SET_MAP_NAME, payload: { mapName: newMapName } });
  }, []);

  // CDN base URL
  const setCdnBaseUrlHandler = useCallback((newCdnBaseUrl) => {
    dispatchAppState({ type: ACTION_TYPES.SET_CDN_BASE_URL, payload: { cdnBaseUrl: newCdnBaseUrl } });
  }, []);

  // notes — now stored in graphData.notes
  const handleStartNoteEditing = useCallback((targetId, targetType) => {
    // Zoom to selection if feature is enabled
    if (ZOOM_TO_SELECTION && targetId) {
      fitToSelection([targetId], {
        animate: true,
        padding: 80,
        targetHalf: 'top',
        saveCamera: true,
        zoomLevel: 'close' // Zoom in close for single element editing
      });
    }
    
    dispatchAppState({
      type: ACTION_TYPES.START_NOTE_EDITING,
      payload: { targetId, targetType }
    });
  }, [fitToSelection]);

  const handleEditSelected = useCallback(() => {
    // Edit the first selected node or edge
    if (selectedNodeIds.length > 0) {
      handleStartNoteEditing(selectedNodeIds[0], "node");
    } else if (selectedEdgeIds.length > 0) {
      handleStartNoteEditing(selectedEdgeIds[0], "edge");
    }
  }, [selectedNodeIds, selectedEdgeIds, handleStartNoteEditing]);

  const handleCloseNoteEditing = useCallback(() => {
    // Restore original camera if feature is enabled and we have a saved camera state
    if (ZOOM_TO_SELECTION && hasOriginalCamera()) {
      restoreOriginalCamera(true);
    }
    
    dispatchAppState({ type: ACTION_TYPES.CLOSE_NOTE_EDITING });
  }, [restoreOriginalCamera, hasOriginalCamera]);

  const handleModeToggle = useCallback(() => {
    const newMode = mode === 'editing' ? 'playing' : 'editing';
    dispatchAppState({
      type: ACTION_TYPES.SET_MODE,
      payload: { mode: newMode }
    });
    
    // Clear selections when switching modes
    clearCytoscapeSelections();
    dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
    
    // Close any open modals
    if (noteEditingTarget) {
      handleCloseNoteEditing();
    }
    if (noteViewingTarget) {
      handleCloseNoteViewing();
    }
  }, [mode, noteEditingTarget, noteViewingTarget, clearCytoscapeSelections, handleCloseNoteEditing, handleCloseNoteViewing]);

  const handleNodeClick = useCallback((nodeId) => {
    printDebug('👆 node tap:', { nodeId, mode, noteViewingTarget });
    if (mode !== 'playing') return;

    // Click same node → close (zoom-out)
    if (noteViewingTarget === nodeId) {
      printDebug('🔻 same-node clicked -> toggle close');
      // Explicit close — clear all state-machine guards so close() restores camera.
      noteViewingState.forceReset();
      suppressEmptyCloseRef.current = true;
      
      // Close viewer (this will restore camera immediately)
      handleCloseNoteViewing();
      // Explicitly clear selection so the node is truly deselected
      dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
      clearCytoscapeSelections();
      // Release the guard on next tick
      setTimeout(() => { suppressEmptyCloseRef.current = false; }, 0);
      return;
    } else {
      printDebug('🔺 different node clicked -> open/switch');
    }

    // Open OR switch always goes through handleStartNoteViewing.
    handleStartNoteViewing(nodeId, 'node');
  }, [mode, noteViewingTarget, noteViewingState, handleStartNoteViewing, handleCloseNoteViewing, clearCytoscapeSelections]);
      
  const handleEdgeClick = useCallback((edgeId) => {
    if (mode === 'playing') {
      // In playing mode, clicking an edge opens the note viewer
      handleStartNoteViewing(edgeId, "edge");
    }
    // In editing mode, clicking does nothing (selection is handled by Cytoscape)
  }, [mode, handleStartNoteViewing]);

  const handleBackgroundClick = useCallback(() => {
    // Set guard to prevent handleNodeSelectionChange from also closing
    suppressEmptyCloseRef.current = true;

    // Clear all selections first
    dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
    clearCytoscapeSelections();
    
    // Close note editing modal if open
    if (noteEditingTarget) {
      handleCloseNoteEditing();
    }
    // Close note viewing modal if open
    else if (noteViewingTarget) {
      handleCloseNoteViewing();
    }
    // Only restore camera if no modals are open (modals handle their own camera restoration)
    else if (mode === 'playing' && ZOOM_TO_SELECTION && hasOriginalCamera()) {
      restoreOriginalCamera(true);
    }

    // Clear the guard after a short delay to allow future empty selection closes
    setTimeout(() => {
      suppressEmptyCloseRef.current = false;
    }, 100);
  }, [mode, noteEditingTarget, noteViewingTarget, handleCloseNoteEditing, handleCloseNoteViewing, clearCytoscapeSelections, hasOriginalCamera, restoreOriginalCamera]);

  const areNodesConnected = useCallback((sourceId, targetId) => {
    return graphData.edges.some(e =>
      (e.source === sourceId && e.target === targetId) ||
      (e.source === targetId && e.target === sourceId)
    );
  }, [graphData.edges]);

  // ---------- keyboard shortcuts (moved to hook) ----------
  const isAnyModalOpen = !!(
    debugModalOpen || noteEditingTarget || noteViewingTarget ||
    helpModalOpen || bgImageModalOpen || isShareModalOpen
  );
  const closeAllModals = useCallback(() => {
    if (debugModalOpen) closeDebugModal();
    if (noteEditingTarget) handleCloseNoteEditing();
    if (noteViewingTarget) handleCloseNoteViewing();
    if (helpModalOpen) closeHelpModal();
    if (isShareModalOpen) setShareModalOpen(false);
    if (bgImageModalOpen) closeBgImageModal?.();
  }, [debugModalOpen, noteEditingTarget, noteViewingTarget, helpModalOpen, isShareModalOpen,
      bgImageModalOpen, closeDebugModal, handleCloseNoteEditing, handleCloseNoteViewing,
      closeHelpModal, closeBgImageModal]);
  const modalOps = { isAnyModalOpen, closeAllModals, toggleBgImageModal: openBgImageModal, isShareModalOpen, openShareModal, closeShareModal };

  useKeyboardHandlers({
    mode,
    getSelections: () => ({ selectedNodeIds, selectedEdgeIds }),
    onDeleteSelectedNodes: graphOps.handleDeleteSelectedNodes,
    onDeleteSelectedEdges: graphOps.handleDeleteSelectedEdges,
    graphOps,
    modalOps,
    onResetSelection: () => {
      dispatchAppState({ type: ACTION_TYPES.CLEAR_ALL_SELECTIONS });
      clearCytoscapeSelections();
    }
  });

  // Prepare debug data for debug modal
  const getDebugData = useCallback(() => {
    const positions = exportNodePositions();
    const updatedNodes = positions.length
      ? positions.map(pos => ({
          ...graphData.nodes.find(n => n.id === pos.id),
          x: pos.x, y: pos.y
        }))
      : graphData.nodes;

    return {
      timestamp: new Date().toISOString(),
      nodes: updatedNodes,
      edges: graphData.edges,
      notes: graphData.notes,
      mode,
      camera: {
        zoom: zoomLevel,
        position: cameraPosition
      },
      selections: {
        nodes: {
          ids: selectedNodeIds,
          order: nodeSelectionOrder
        },
        edges: {
          ids: selectedEdgeIds
        }
      },
      ui: {
        shouldFitOnNextRender,
        loadError,
        noteEditingTarget,
        noteEditingType,
        noteViewingTarget,
        debugModalOpen
      },
      undo: {
        canUndo: !!lastUndoState,
        lastGraphState: lastUndoState
      },
      features: {
        ZOOM_TO_SELECTION,
        DEBUG_LOGGING,
        DEV_MODE
      }
    };
  }, [
    exportNodePositions, graphData, mode, zoomLevel, cameraPosition, 
    selectedNodeIds, nodeSelectionOrder, selectedEdgeIds, shouldFitOnNextRender, 
    loadError, noteEditingTarget, noteEditingType, noteViewingTarget, debugModalOpen,
    lastUndoState
  ]);

  // Memoize background image object to prevent infinite re-renders
  const memoBgImage = useMemo(() => {
    if (!bgImage.imageUrl) return null;
    return {
      imageUrl: bgImage.imageUrl,
      visible: bgImage.visible,
      opacity: bgImage.opacity,
      calibration: bgCalibration
    };
  }, [bgImage.imageUrl, bgImage.visible, bgImage.opacity, bgCalibration]);

  const handleLoadFromCdnButton = useCallback((cdnBaseUrlArg) => {
  handleLoadFromCdn({
      cdnBaseUrl: cdnBaseUrlArg,
      mapName,
      setCdnLoadingState,
      setIsLoadingFromCDN,
      currentCdnLoadRef,
      normalizeGraphData,
      hydrateCoordsIfMissing,
      setGraphData,
      dispatchAppState,
      clearCytoscapeSelections,
      clearUndoState,
      defaultShipLogData,
      ACTION_TYPES,
      setBgImage
    });
  }, [
    setCdnLoadingState,
    setIsLoadingFromCDN,
    currentCdnLoadRef,
    setGraphData,
    dispatchAppState,
    clearCytoscapeSelections,
    clearUndoState,
    mapName,
    setBgImage
  ]);

  // Keep ref current so the position-update effect below doesn't need graphData.nodes in its deps
  useEffect(() => { graphDataNodesRef.current = graphData.nodes; }, [graphData.nodes]);

  useEffect(() => {
  // Only runs when lastActionType changes — graphData.nodes accessed via ref to avoid
  // re-triggering this effect on every node edit (which would be wasteful since the
  // if-guard below means we only do real work on TRIGGER_GRAPH_UPDATE).
  if (appState.lastActionType === ACTION_TYPES.TRIGGER_GRAPH_UPDATE) {
    const cy = getCytoscapeInstance();
    const nodes = graphDataNodesRef.current;
    if (cy && nodes) {
      printDebug('🔄 App: Forcing immediate position update in Cytoscape after loading from CDN');
      nodes.forEach(node => {
        const cyNode = cy.getElementById(node.id);
        if (cyNode.length > 0) {
          cyNode.position({ x: node.x, y: node.y });
        }
      });
    }
  }
}, [appState.lastActionType, getCytoscapeInstance]);


useEffect(() => {
  if (appState.lastLoadedMapUrl) {
    localStorage.setItem('shipLogLastLoadedMapUrl', appState.lastLoadedMapUrl);
  } 
  else {
    localStorage.removeItem('shipLogLastLoadedMapUrl');
  }
}, [appState.lastLoadedMapUrl]);

  const getNodeNotes = useMemo(() => createGetNodeNotes(graphData.notes), [graphData.notes]);
  const getEdgeNotes = useMemo(() => createGetEdgeNotes(graphData.notes), [graphData.notes]);

  /** ---------- render ---------- **/
  return (
      <div className="App">
        <HashtagSearchBar
          nodes={graphData.nodes}  // ✅ Use graphData.nodes
          edges={graphData.edges}  // ✅ Use graphData.edges
          getNodeNotes={getNodeNotes}  // ✅ Extract notes for nodes
          getEdgeNotes={getEdgeNotes}  // ✅ Extract notes for edges
          getCy={getCytoscapeInstance}  // ✅ Use the existing hook function
        />

        {/* Mobile Search Button - only visible on mobile, top center */}
        {/* Hide when reading modal is open to avoid interference */}
        <div className={`fixed top-0 left-0 right-0 z-999 pa2 dn-m dn-l tc w-100 ${isOpen || readingModalOpen ? 'dn' : ''}`}>
            <div className="dib">
              <MobileSearchButton />
            </div>
        </div>

        {/* Background image underlay - DISABLED: Now integrated into Cytoscape canvas */}
        {/* Background now renders as a Cytoscape node for perfect sync with pan/zoom */}
        {/* See CytoscapeGraph bgImage prop and bgNodeAdapter.js */}

        {canEdit && (
          <GraphControls
            selectedNodes={selectedNodeIds}
            selectedEdges={selectedEdgeIds}
            onCreateNode={graphOps.handleCreateNode}
            onDeleteSelectedNodes={graphOps.handleDeleteSelectedNodes}
            onDeleteSelectedEdges={graphOps.handleDeleteSelectedEdges}
            onEditSelected={handleEditSelected}
            onConnectNodes={graphOps.handleConnectSelectedNodes}
            onExportMap={() => exportGraphToJson(exportNodePositions)}
            onNewMap={handleNewMap}
            onNodeColorChange={graphOps.handleNodeColorChange}
            areNodesConnected={areNodesConnected}
            mode={mode}
            collapsed={graphControlsCollapsed}
            onToggleCollapsed={toggleGraphControls}
            onOpenDebugModal={DEV_MODE ? openDebugModal : undefined}
            onOpenShareModal={openShareModal}
            onUndo={handleUndo}
            canUndo={canUndo}
            onRotateCompass={graphOps.handleRotateRight}
            onOpenBgImageModal={openBgImageModal}
          />
        )}

        <UniversalControls
          fileInputRef={fileInputRef}
          onImportFile={handleFileSelect}
          onFitToView={graphOps.handleFitGraph}
          onModeToggle={canEdit ? handleModeToggle : undefined}
          mode={mode}
          showNoteCountOverlay={showNoteCountOverlay}
          onToggleNoteCountOverlay={handleToggleNoteCountOverlay}
          onRotateNodesAndCompass={graphOps.handleRotateNodesAndMap}
          orientation={orientation}
          compassVisible={compassVisible}
          onToggleCompass={handleToggleCompass}
          collapsed={universalMenuCollapsed}
          onToggleCollapsed={toggleUniversalMenu}
          cdnBaseUrl={cdnBaseUrl}
          onLoadFromCdn={handleLoadFromCdnButton}
          bgImage={bgImage}
          onToggleBgImageVisible={toggleBgImageVisible}
          onClearVisited={handleClearVisited}
          onOpenHelpModal={openHelpModal}
          onOpenReadingModal={openReadingModal}
        />

        <NoteEditorModal
          targetId={noteEditingTarget}
          targetType={noteEditingType}
          currentTitle={noteEditingTarget ? (noteEditingType === "node" 
            ? graphData.nodes.find(n => n.id === noteEditingTarget)?.title || ""
            : noteEditingTarget) : ""}
          currentImageUrl={noteEditingTarget && noteEditingType === "node" 
            ? graphData.nodes.find(n => n.id === noteEditingTarget)?.imageUrl || ""
            : ""}
          notes={noteEditingTarget ? (graphData.notes?.[noteEditingTarget] || []) : []}
          mapName={mapName}
          onUpdateNotes={handleUpdateNotes}
          onUpdateTitle={handleUpdateTitle}
          onUpdateImage={handleUpdateImage}
          onClose={handleCloseNoteEditing}
        />

        <NoteViewerModal
          key={noteViewingTarget || 'no-target'}
          targetId={noteViewingTarget}
          notes={noteViewingTarget ? getNotesForTarget(graphData, noteViewingTarget) : []}
          onClose={handleCloseNoteViewing}
          isUnseenAtOpen={viewSessions[noteViewingTarget]?.isUnseenAtOpen || false}
          typewriterReady={viewSessions[noteViewingTarget]?.typewriterReady || false}
        />

        <HelpModal
          isOpen={helpModalOpen}
          onClose={closeHelpModal}
        />

        {DEV_MODE && (
          <DebugModal
            isOpen={debugModalOpen}
            onClose={closeDebugModal}
            debugData={getDebugData()}
            getCytoscapeInstance={getCytoscapeInstance}
          />
        )}

        <ShareModal
          isOpen={isShareModalOpen}
          onClose={closeShareModal}
          mapName={mapName}
          cdnBaseUrl={cdnBaseUrl}
        />

        <ReadingModal
          isOpen={readingModalOpen}
          onClose={closeReadingModal}
          nodes={graphData.nodes}
          notes={graphData.notes}
          cdnBaseUrl={cdnBaseUrl}
          mapName={mapName}
          getCy={getCytoscapeInstance}
        />

        {(!CAMERA_INFO_HIDDEN && canEdit) && (
          <CameraInfo
            zoom={zoomLevel}
            pan={cameraPosition}
            selectedNodeIds={selectedNodeIds}
            selectedEdgeIds={selectedEdgeIds}
            mode={mode}
            mapName={mapName}
            onMapNameChange={setMapName}
            cdnBaseUrl={cdnBaseUrl}
            onCdnBaseUrlChange={setCdnBaseUrlHandler}
            collapsed={cameraInfoCollapsed}
            onToggleCollapsed={toggleCameraInfo}
          />
        )}

        <ErrorDisplay error={loadError} onClearError={clearError} />

        <CdnLoadingOverlay
          isLoading={cdnLoadingState.isLoading}
          error={cdnLoadingState.error}
          onDismiss={() => setCdnLoadingState({ isLoading: false, error: null })}
        />

        <Suspense fallback={<div className="spinner" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: 32, height: 32, border: '3px solid #fff', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />}>
          <CytoscapeGraph
            key={`graph-${cdnBaseUrl || 'none'}`}
            nodes={graphData.nodes}
            edges={graphData.edges}
            mode={mode}
            mapName={mapName}
            cdnBaseUrl={cdnBaseUrl}
            selectedNodeIds={selectedNodeIds}
            selectedEdgeIds={selectedEdgeIds}
            onNodeMove={graphOps.handleNodeMove}
            onViewportChange={onViewportChange} // 🔴 every-frame stream for BG
            initialZoom={zoomLevel}
            initialCameraPosition={cameraPosition}
            shouldFitOnNextRender={shouldFitOnNextRender}
            onFitCompleted={handleFitCompleted}
            onEdgeSelectionChange={handleEdgeSelectionChange}
            onNodeSelectionChange={handleNodeSelectionChange}
            onNodeClick={handleNodeClick}
            onEdgeClick={handleEdgeClick}
            onNodeDoubleClick={handleNodeDoubleClick}
            onEdgeDoubleClick={handleEdgeDoubleClick}
            onEdgeDirectionChange={graphOps.handleEdgeDirectionChange}
            onDeleteSelectedNodes={graphOps.handleDeleteSelectedNodes}
            onDeleteSelectedEdges={graphOps.handleDeleteSelectedEdges}
            onNodeSizeChange={graphOps.handleNodeSizeChange}
            onNodeColorChange={graphOps.handleNodeColorChange}
            onBackgroundClick={handleBackgroundClick}
            onCytoscapeInstanceReady={setCytoscapeInstance}
            showNoteCountOverlay={showNoteCountOverlay}
            notes={graphData.notes}
            visited={visited} /* pass visited to drive unseen badges */
            bgImage={memoBgImage}
          />
        </Suspense>

        {compassVisible && <CompassOverlay orientation={orientation} />}

        <BgImageModal
          isOpen={bgImageModalOpen}
          onClose={closeBgImageModal}
          bgImage={bgImage}
          onChange={changeBgImage}
          onLoadImage={loadImageFile}
          onDeleteImage={deleteImage}
        />
      </div>
  );
}

export default App;