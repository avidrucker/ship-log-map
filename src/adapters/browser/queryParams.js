// Browser adapter: reads the app's options from the page URL (?map=, ?canedit=).
// Moved verbatim from utils/mapHelpers.js so map normalization stays free of window access.

// Check if URL has any query parameters
export function hasAnyQueryParams() {
  return window.location.search && window.location.search.length > 1;
}

// previously getEditingEnabledFromQuery
export function getCanEditFromQuery() {
  const urlParams = new URLSearchParams(window.location.search);
  const canedit = urlParams.get('canedit');
  return canedit === 'true';
}

// Get normalized map URL from query parameters
export function getNormalizedMapUrlFromQuery() {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get('map') || '';
}
