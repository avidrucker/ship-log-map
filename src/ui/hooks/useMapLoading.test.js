// src/hooks/useMapLoading.test.js
// ?map= loading: which mode wins, and whether the author's "Include in Export"
// (bgImage.included) is honoured.
import { jest } from '@jest/globals';
import { renderHook, waitFor } from '@testing-library/react';
import { useMapLoading } from './useMapLoading.js';
import { ACTION_TYPES } from '../state/appStateReducer.js';
import { saveModeToLocal, loadModeFromLocal } from '../../adapters/storage/localStorageRepository.js';

const MAP_URL = 'https://cdn.example.com/maps/m.json';
const json = (over = {}) => ({
  nodes: [{ id: 'A', title: 'A', x: 0, y: 0 }], edges: [], notes: {},
  mode: 'playing', mapName: 'm', cdnBaseUrl: 'https://cdn.example.com/maps',
  bgImage: { included: false, imageUrl: '', x: 0, y: 0, scale: 100, opacity: 100, visible: false },
  ...over,
});

function run(search, data) {
  window.history.replaceState({}, '', '/' + search);
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, statusText: 'OK', json: async () => data });
  const p = {
    appState: { lastLoadedMapUrl: '' },
    dispatchAppState: jest.fn(),
    defaultShipLogData: { nodes: [], edges: [] },
    setGraphData: jest.fn(),
    setBgImage: jest.fn(),
    setCdnLoadingState: jest.fn(),
    setIsLoadingFromCDN: jest.fn(),
    clearCytoscapeSelections: jest.fn(),
    clearUndoState: jest.fn(),
    saveModeToLocal,
    loadModeFromLocal,
    currentCdnLoadRef: { current: null },
    cdnBaseUrl: '',
    ACTION_TYPES,
  };
  renderHook(() => useMapLoading(p));
  return p;
}

beforeEach(() => { localStorage.clear(); jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); delete global.fetch; jest.restoreAllMocks(); });

const loadedMode = async (p) => {
  await waitFor(() => expect(p.setGraphData).toHaveBeenCalled());
  return p.setGraphData.mock.calls[0][0].mode;
};

describe('useMapLoading — mode', () => {
  test('control: without canedit the map is read-only', async () => {
    expect(await loadedMode(run(`?map=${MAP_URL}`, json({ mode: 'editing' })))).toBe('playing');
  });
  test('control: with canedit, a saved mode wins over the map JSON', async () => {
    saveModeToLocal('editing');
    expect(await loadedMode(run(`?map=${MAP_URL}&canedit=true`, json({ mode: 'playing' })))).toBe('editing');
  });
  test('with canedit and no saved mode, the map JSON mode applies', async () => {
    expect(await loadedMode(run(`?map=${MAP_URL}&canedit=true`, json({ mode: 'playing' })))).toBe('playing');
  });
});

describe('useMapLoading — background image', () => {
  test('control: no image URL → background off, no image fetch', async () => {
    const p = run(`?map=${MAP_URL}`, json());
    await waitFor(() => expect(p.setBgImage).toHaveBeenCalled());
    expect(p.setBgImage.mock.calls[0][0].included).toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  test('an image the author excluded from export (included:false) is not loaded', async () => {
    const p = run(`?map=${MAP_URL}`, json({ bgImage: { included: false, imageUrl: 'underlay.png', visible: true } }));
    await waitFor(() => expect(p.setBgImage).toHaveBeenCalled());
    expect(p.setBgImage.mock.calls[0][0].included).toBe(false);
    expect(global.fetch).toHaveBeenCalledTimes(1); // only the map JSON
  });
});
