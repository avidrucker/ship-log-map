// src/utils/cdnHelpers.load.test.js
// handleLoadFromCdn: success / failure flows and the shared in-flight ref.
// The original suite only exercised the early-return guards (mutation score 1%).
import { jest } from '@jest/globals';
import { handleLoadFromCdn, buildCdnUrl, buildAlternativeBaseUrls, validateCdnUrl } from './cdnMapLoader.js';
import { ACTION_TYPES } from '../../ui/state/appStateReducer.js';

const MAP_JSON = {
  nodes: [{ id: 'A', title: 'A', x: 1, y: 2 }], edges: [], notes: {},
  mode: 'playing', mapName: 'Gaia Yoga', cdnBaseUrl: 'https://cdn.example.com/maps',
  orientation: 90, compassVisible: false, bgImage: { included: false },
};

function makeParams(overrides = {}) {
  return {
    cdnBaseUrl: 'https://cdn.example.com/maps/',
    mapName: 'Gaia Yoga!',
    setCdnLoadingState: jest.fn(),
    setIsLoadingFromCDN: jest.fn(),
    currentCdnLoadRef: { current: null },
    normalizeGraphData: (d) => ({ ...d }),
    hydrateCoordsIfMissing: (g) => ({ ...g, hydrated: true }),
    setGraphData: jest.fn(),
    dispatchAppState: jest.fn(),
    clearCytoscapeSelections: jest.fn(),
    clearUndoState: jest.fn(),
    defaultShipLogData: { nodes: [], edges: [] },
    ACTION_TYPES,
    setBgImage: jest.fn(),
    ...overrides,
  };
}

const okFetch = (data = MAP_JSON) => jest.fn().mockResolvedValue({ ok: true, status: 200, statusText: 'OK', json: async () => data });
const types = (p) => p.dispatchAppState.mock.calls.map(([a]) => a.type);
const payloadOf = (p, type) => p.dispatchAppState.mock.calls.find(([a]) => a.type === type)?.[0].payload;

function setSearch(search) { window.history.replaceState({}, '', '/' + search); }

beforeEach(() => { setSearch(''); jest.spyOn(console, 'error').mockImplementation(() => {}); jest.spyOn(console, 'debug').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); delete global.fetch; });

describe('handleLoadFromCdn — success', () => {
  test('fetches <base>/<sanitized map name>.json without a double slash', async () => {
    global.fetch = okFetch();
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(global.fetch).toHaveBeenCalledWith('https://cdn.example.com/maps/gaia_yoga.json');

    global.fetch = okFetch();
    await handleLoadFromCdn(makeParams({ cdnBaseUrl: 'https://cdn.example.com/maps', mapName: '' }));
    expect(global.fetch).toHaveBeenCalledWith('https://cdn.example.com/maps/default_map.json');
  });

  test('sets hydrated graph data and dispatches map metadata', async () => {
    global.fetch = okFetch();
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setGraphData).toHaveBeenCalledTimes(1);
    const g = p.setGraphData.mock.calls[0][0];
    expect(g.hydrated).toBe(true);
    expect(g.nodes).toEqual(MAP_JSON.nodes);
    expect(payloadOf(p, ACTION_TYPES.SET_MAP_NAME)).toEqual({ mapName: 'Gaia Yoga' });
    expect(payloadOf(p, ACTION_TYPES.SET_CDN_BASE_URL)).toEqual({ cdnBaseUrl: 'https://cdn.example.com/maps' });
    expect(payloadOf(p, ACTION_TYPES.SET_ORIENTATION)).toEqual({ orientation: 90 });
    expect(payloadOf(p, ACTION_TYPES.SET_COMPASS_VISIBLE)).toEqual({ visible: false });
    expect(payloadOf(p, ACTION_TYPES.SET_ZOOM_INTERNAL)).toEqual({ zoom: 1 });
    expect(payloadOf(p, ACTION_TYPES.SET_CAMERA_POSITION_INTERNAL)).toEqual({ position: { x: 0, y: 0 } });
    expect(types(p)).toEqual(expect.arrayContaining([ACTION_TYPES.CLEAR_ALL_SELECTIONS, ACTION_TYPES.TRIGGER_GRAPH_UPDATE]));
    expect(p.clearCytoscapeSelections).toHaveBeenCalled();
    expect(p.clearUndoState).toHaveBeenCalled();
  });

  test('loading state goes on then off; ref is released', async () => {
    global.fetch = okFetch();
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setCdnLoadingState.mock.calls).toEqual([[{ isLoading: true, error: null }], [{ isLoading: false, error: null }]]);
    expect(p.setIsLoadingFromCDN.mock.calls).toEqual([[true], [false]]);
    expect(p.currentCdnLoadRef.current).toBeNull();
  });

  test('requests a fit 150ms after load, not before', async () => {
    jest.useFakeTimers();
    global.fetch = okFetch();
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(types(p)).not.toContain(ACTION_TYPES.SET_SHOULD_FIT);
    jest.advanceTimersByTime(149);
    expect(types(p)).not.toContain(ACTION_TYPES.SET_SHOULD_FIT);
    jest.advanceTimersByTime(1);
    expect(payloadOf(p, ACTION_TYPES.SET_SHOULD_FIT)).toEqual({ shouldFit: true });
  });

  test('map without a background image turns the BG layer off', async () => {
    global.fetch = okFetch();
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setBgImage).toHaveBeenCalledWith({ imageUrl: '', x: 0, y: 0, scale: 100, opacity: 100, visible: false, included: false });
  });
});

describe('handleLoadFromCdn — mode selection', () => {
  const modeAfter = async (search, json = MAP_JSON) => {
    setSearch(search);
    global.fetch = okFetch(json);
    const p = makeParams();
    await handleLoadFromCdn(p);
    return { graph: p.setGraphData.mock.calls[0][0].mode, dispatched: payloadOf(p, ACTION_TYPES.SET_MODE).mode };
  };
  test('no query params → editable, keeps the map’s own mode', async () => {
    expect(await modeAfter('')).toEqual({ graph: 'playing', dispatched: 'playing' });
    expect(await modeAfter('', { ...MAP_JSON, mode: undefined })).toEqual({ graph: 'editing', dispatched: 'editing' });
  });
  test('query params without canedit → forced playing', async () => {
    expect(await modeAfter('?map=x', { ...MAP_JSON, mode: 'editing' })).toEqual({ graph: 'playing', dispatched: 'playing' });
  });
  test('canedit=true → map’s own mode', async () => {
    expect(await modeAfter('?map=x&canedit=true', { ...MAP_JSON, mode: 'editing' })).toEqual({ graph: 'editing', dispatched: 'editing' });
  });
});

describe('handleLoadFromCdn — failures', () => {
  test('HTTP error → error state, no graph change, ref released', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' });
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setGraphData).not.toHaveBeenCalled();
    expect(p.setCdnLoadingState).toHaveBeenLastCalledWith({ isLoading: false, error: 'HTTP 404: Not Found' });
    expect(p.setIsLoadingFromCDN).toHaveBeenLastCalledWith(false);
    expect(p.currentCdnLoadRef.current).toBeNull();
  });
  test('non-object JSON → error state', async () => {
    global.fetch = okFetch(null);
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setGraphData).not.toHaveBeenCalled();
    expect(p.setCdnLoadingState).toHaveBeenLastCalledWith({ isLoading: false, error: 'Invalid JSON structure: not an object' });
  });
  test('network rejection → error state with the message', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    const p = makeParams();
    await handleLoadFromCdn(p);
    expect(p.setCdnLoadingState).toHaveBeenLastCalledWith({ isLoading: false, error: 'offline' });
  });
  test('exception while applying data → error state, loading cleared', async () => {
    global.fetch = okFetch();
    const p = makeParams({ setGraphData: () => { throw new Error('boom'); } });
    await handleLoadFromCdn(p);
    expect(p.setCdnLoadingState).toHaveBeenLastCalledWith({ isLoading: false, error: 'boom' });
    expect(p.setIsLoadingFromCDN).toHaveBeenLastCalledWith(false);
  });
});

describe('handleLoadFromCdn — shared in-flight ref (also used by useMapLoading)', () => {
  // useMapLoading (back/forward navigation) takes over the ref with its own URL while
  // this load is in flight. The superseded load must drop its result AND leave the
  // newer owner's ref alone — otherwise the newer load sees ref !== its URL, treats
  // itself as superseded, never applies the map, and never clears the spinner.
  function takeOverDuringFetch(ref, newOwner) {
    return jest.fn().mockImplementation(async () => {
      ref.current = newOwner;
      return { ok: true, status: 200, statusText: 'OK', json: async () => MAP_JSON };
    });
  }

  test('control: an uninterrupted load releases the ref', async () => {
    const p = makeParams();
    global.fetch = okFetch();
    await handleLoadFromCdn(p);
    expect(p.currentCdnLoadRef.current).toBeNull();
  });

  test('superseded load drops its result', async () => {
    const p = makeParams();
    global.fetch = takeOverDuringFetch(p.currentCdnLoadRef, 'https://other/map.json');
    await handleLoadFromCdn(p);
    expect(p.setGraphData).not.toHaveBeenCalled();
  });

  test('superseded load does not clobber the newer load’s ref', async () => {
    const p = makeParams();
    global.fetch = takeOverDuringFetch(p.currentCdnLoadRef, 'https://other/map.json');
    await handleLoadFromCdn(p);
    expect(p.currentCdnLoadRef.current).toBe('https://other/map.json');
  });
});

describe('URL helpers', () => {
  test('buildCdnUrl encodes map + file and avoids duplicating the map segment', () => {
    expect(buildCdnUrl('', 'm', 'a.png')).toBeNull();
    expect(buildCdnUrl('https://x/', 'Gaia Yoga', 'a b.png')).toBe('https://x/Gaia%20Yoga/a%20b.png');
    expect(buildCdnUrl('https://x/Gaia%20Yoga//', 'Gaia Yoga', 'a.png')).toBe('https://x/Gaia%20Yoga/a.png');
    expect(buildCdnUrl('https://x/Gaia Yoga', 'Gaia Yoga', 'a.png')).toBe('https://x/Gaia Yoga/a.png');
    expect(buildCdnUrl('https://x', undefined, 'a.png')).toBe('https://x/default_map/a.png');
  });
  test('buildAlternativeBaseUrls maps raw.githubusercontent ⇄ jsDelivr', () => {
    expect(buildAlternativeBaseUrls('https://raw.githubusercontent.com/u/r/main/maps/'))
      .toEqual(['https://cdn.jsdelivr.net/gh/u/r@main/maps']);
    expect(buildAlternativeBaseUrls('https://cdn.jsdelivr.net/gh/u/r@main/maps'))
      .toEqual(['https://raw.githubusercontent.com/u/r/main/maps']);
    expect(buildAlternativeBaseUrls('https://cdn.jsdelivr.net/gh/u/r/maps')).toEqual([]);
    expect(buildAlternativeBaseUrls('https://example.com/x')).toEqual([]);
    expect(buildAlternativeBaseUrls('not a url')).toEqual([]);
  });
  test('validateCdnUrl flags tree URLs and non-http, suggests trimmed URLs', () => {
    expect(validateCdnUrl('')).toMatchObject({ isValid: false, issues: ['URL empty'] });
    expect(validateCdnUrl('https://github.com/u/r/tree/main/x')).toMatchObject({
      isValid: false, suggestion: 'https://github.com/u/r/raw/main/x' });
    expect(validateCdnUrl('https://x/y/')).toMatchObject({ isValid: true, suggestion: 'https://x/y', issues: [] });
    expect(validateCdnUrl('https://x/y')).toMatchObject({ isValid: true, suggestion: null });
    expect(validateCdnUrl('ftp://x')).toMatchObject({ isValid: false, issues: ['Must start with http(s)://'] });
  });
});
