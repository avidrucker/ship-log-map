// src/adapters/storage/viewStateStore.js
//
// localStorage access for view/session state that App.jsx used to read and write
// directly. Keys, value formats and error behaviour are exactly the previous inline
// code's (including where it did or did not catch exceptions), so behaviour is unchanged.

const CAMERA_KEY = 'shipLogCamera';
const NOTE_COUNT_OVERLAY_KEY = 'shipLogNoteCountOverlay';
const LAST_LOADED_MAP_URL_KEY = 'shipLogLastLoadedMapUrl';
const imageListHashKey = (mapName) => `shipLog:imageListHash:${mapName || 'default'}`;

// The saved camera as an object, or null when missing, not JSON, or not an object.
// (A damaged value used to throw here while App built its initial state, which left
// the app on its error screen.)
function readSavedCamera() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CAMERA_KEY));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Saved camera zoom, or 1 when nothing usable is stored. */
export function loadCameraZoom() {
  const saved = readSavedCamera();
  return saved ? saved.zoom || 1 : 1;
}

/** Saved camera pan position, or {x:0,y:0} when nothing usable is stored. */
export function loadCameraPosition() {
  const saved = readSavedCamera();
  return saved ? saved.position || { x: 0, y: 0 } : { x: 0, y: 0 };
}

/** Save the camera. Does not catch storage errors; the caller does. */
export function saveCamera({ zoom, position }) {
  localStorage.setItem(CAMERA_KEY, JSON.stringify({ zoom, position }));
}

/** Whether the note-count overlay was on; false if unset or unreadable. */
export function loadNoteCountOverlay() {
  try { return JSON.parse(localStorage.getItem(NOTE_COUNT_OVERLAY_KEY)) || false; } catch { return false; }
}

/** Save the note-count overlay flag. Does not catch storage errors (as before). */
export function saveNoteCountOverlay(visible) {
  localStorage.setItem(NOTE_COUNT_OVERLAY_KEY, JSON.stringify(visible));
}

/** URL of the last map loaded from a CDN, or ''. */
export function loadLastLoadedMapUrl() {
  return localStorage.getItem(LAST_LOADED_MAP_URL_KEY) || '';
}

/** Remember the last loaded map URL; an empty value removes the entry. */
export function saveLastLoadedMapUrl(url) {
  if (url) {
    localStorage.setItem(LAST_LOADED_MAP_URL_KEY, url);
  }
  else {
    localStorage.removeItem(LAST_LOADED_MAP_URL_KEY);
  }
}

/** Hash of the image list last sent to the service-worker cache for this map, or null. */
export function loadImageListHash(mapName) {
  return localStorage.getItem(imageListHashKey(mapName));
}

/** Remember the image list hash for this map. */
export function saveImageListHash(mapName, hash) {
  localStorage.setItem(imageListHashKey(mapName), hash);
}
