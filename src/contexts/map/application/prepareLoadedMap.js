// src/contexts/map/application/prepareLoadedMap.js
//
// The decisions every map load makes, in one place: which mode to open in, and what
// to do with the map's background image. Three sources load maps and each used to
// re-implement these rules inline (and they drifted apart):
//
//   'file' — Load JSON button        (ui/hooks/useImportExport.js)
//   'url'  — ?map= link              (ui/hooks/useMapLoading.js)
//   'cdn'  — CDN load button         (adapters/cdn/cdnMapLoader.js)
//
// LOAD_POLICIES below records how each source currently behaves. The functions are
// pure: image fetching/conversion stays with the caller, which follows the plan.

const BG_OFF = { imageUrl: "", x: 0, y: 0, scale: 100, opacity: 100, visible: false, included: false };

/**
 * Per-source rules (current behaviour, deliberately explicit so differences are visible).
 *
 * mode:
 *   'mapFirst'   editable → the map file's mode, else 'editing'
 *   'savedFirst' editable → the user's saved mode, else the map file's, else 'editing'
 *   (not editable → always 'playing')
 *
 * bgLoadWhen  — when to fetch the background image:
 *   'urlOnly'      imageUrl is non-empty (ignores bgImage.included)
 *   'includedAndUrl' bgImage.included AND imageUrl non-empty
 *   'included'     bgImage.included (an empty imageUrl falls back to 'underlay.png')
 * bgWhenSkipped — background state when not fetching:
 *   'keepClearUrl' author's fields, imageUrl ''      'keepAll' author's fields as-is
 *   'off'          everything reset to off
 * bgWhenLoaded  — background state after a successful fetch:
 *   'keepFields'   author's fields + the loaded image
 *   'withDefaults' author's transforms with defaults filled in (visible defaults to true)
 * bgWhenFailed  — after a failed fetch/convert:
 *   'keepClearUrl' author's fields, imageUrl '', included false   'off' everything off
 */
export const LOAD_POLICIES = Object.freeze({
  // file import used 'urlOnly' until it was fixed to respect Include in Export.
  file: Object.freeze({ mode: 'mapFirst', bgLoadWhen: 'includedAndUrl', bgWhenSkipped: 'keepClearUrl', bgWhenLoaded: 'keepFields', bgWhenFailed: 'keepClearUrl' }),
  url: Object.freeze({ mode: 'savedFirst', bgLoadWhen: 'includedAndUrl', bgWhenSkipped: 'keepAll', bgWhenLoaded: 'keepFields', bgWhenFailed: 'keepClearUrl' }),
  cdn: Object.freeze({ mode: 'mapFirst', bgLoadWhen: 'included', bgWhenSkipped: 'off', bgWhenLoaded: 'withDefaults', bgWhenFailed: 'off' }),
});

function policyFor(source) {
  const p = LOAD_POLICIES[source];
  if (!p) throw new Error(`Unknown map source: ${source}`);
  return p;
}

/**
 * Mode to open a loaded map in.
 * @param {'file'|'url'|'cdn'} source
 * @param {{ mapMode?: string, canEdit: boolean, savedMode?: string|null }} args
 */
export function decideLoadedMode(source, { mapMode, canEdit, savedMode = null }) {
  if (!canEdit) return 'playing';
  if (policyFor(source).mode === 'savedFirst') return savedMode || mapMode || 'editing';
  return (typeof mapMode === 'string') ? mapMode : 'editing';
}

/**
 * What to do with a loaded map's background image.
 * Returns either
 *   { kind: 'set', bgImage }                         — use this state, no fetch
 *   { kind: 'load', fileName, loaded(dataUrl), failed() } — fetch `fileName`, then use
 *                                                       loaded(webpDataUrl) or failed()
 * @param {'file'|'url'|'cdn'} source
 * @param {object} bg  the map's bgImage object (normalizeGraphData always provides one)
 */
export function planBackground(source, bg) {
  const p = policyFor(source);
  const b = (bg && typeof bg === 'object') ? bg : {};
  const hasUrl = !!b.imageUrl;

  let load;
  let fileName = b.imageUrl;
  if (p.bgLoadWhen === 'urlOnly') load = hasUrl;
  else if (p.bgLoadWhen === 'includedAndUrl') load = !!b.included && hasUrl;
  else {
    load = !!b.included;
    fileName = (typeof b.imageUrl === 'string' && b.imageUrl.trim() !== '') ? b.imageUrl.trim() : 'underlay.png';
  }

  if (!load) {
    if (p.bgWhenSkipped === 'off') return { kind: 'set', bgImage: { ...BG_OFF } };
    // The url source wrote `included = included && imageUrl` back before deciding.
    const included = p.bgLoadWhen === 'urlOnly' ? hasUrl : (!!b.included && hasUrl);
    if (p.bgWhenSkipped === 'keepAll') return { kind: 'set', bgImage: { ...b, included } };
    return { kind: 'set', bgImage: { ...b, included, imageUrl: "" } };
  }

  const loaded = (dataUrl) => (p.bgWhenLoaded === 'withDefaults'
    ? {
        imageUrl: dataUrl,
        included: true,
        x: Number.isFinite(b.x) ? b.x : 0,
        y: Number.isFinite(b.y) ? b.y : 0,
        scale: Number.isFinite(b.scale) ? b.scale : 100,
        opacity: Number.isFinite(b.opacity) ? b.opacity : 100,
        visible: (typeof b.visible === 'boolean') ? b.visible : true,
      }
    : { ...b, imageUrl: dataUrl, included: true });
  const failed = () => (p.bgWhenFailed === 'off'
    ? { ...BG_OFF }
    : { ...b, imageUrl: "", included: false });

  return { kind: 'load', fileName, loaded, failed };
}
