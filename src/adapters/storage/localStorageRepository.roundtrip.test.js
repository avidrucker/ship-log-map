// src/persistence/persistence.roundtrip.test.js
// Round-trips and corrupted-storage handling for the localStorage / file bridge.
// The original suite covered only loadFromLocal's mode sanitising (mutation score 6%).
import { jest } from '@jest/globals';
import {
  newBlankMap, saveToLocal, loadFromLocal, saveModeToLocal, loadModeFromLocal,
  saveUndoStateToLocal, loadUndoStateFromLocal, saveMapNameToLocal, loadMapNameFromLocal,
  loadFromFile, saveOrientationToLocal, loadOrientationFromLocal,
  saveCompassVisibleToLocal, loadCompassVisibleFromLocal,
  saveUniversalMenuCollapsed, loadUniversalMenuCollapsed,
  saveGraphControlsCollapsed, loadGraphControlsCollapsed,
  saveCameraInfoCollapsed, loadCameraInfoCollapsed,
  saveLastQueryParamsToLocal, loadLastQueryParamsFromLocal,
} from './localStorageRepository.js';

const graph = () => ({
  nodes: [{ id: 'A', title: 'A', x: 10, y: -5, size: 'large', color: 'blue', imageUrl: 'a.png' }],
  edges: [{ id: 'A__A', source: 'A', target: 'A', direction: 'bidirectional' }],
  notes: { A: ['hello'] },
  mode: 'playing', mapName: 'Gaia Yoga', cdnBaseUrl: 'https://cdn/x', orientation: 90, compassVisible: false,
  bgImage: { included: true, imageUrl: 'underlay.webp', x: 3, y: 4, scale: 80, opacity: 50, visible: true },
});

beforeEach(() => { localStorage.clear(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe('graph save/load round-trip', () => {
  test('nodes, edges, notes, mode, name, CDN URL and background survive', () => {
    expect(saveToLocal(graph())).toBe(true);
    const g = loadFromLocal();
    expect(g.nodes).toEqual(graph().nodes);
    expect(g.edges).toEqual(graph().edges);
    expect(g.notes).toEqual(graph().notes);
    expect(g).toMatchObject({ mode: 'playing', mapName: 'Gaia Yoga', cdnBaseUrl: 'https://cdn/x' });
    expect(g.bgImage).toEqual(graph().bgImage);
  });

  test('data: URL backgrounds are not written to storage (size guard)', () => {
    saveToLocal({ ...graph(), bgImage: { ...graph().bgImage, imageUrl: 'data:image/webp;base64,AAAA' } });
    expect(localStorage.getItem('ship_log_map_v1')).not.toContain('data:image');
    expect(loadFromLocal().bgImage.imageUrl).toBe('');
  });

  test('custom key is respected and isolated', () => {
    saveToLocal(graph(), 'other');
    expect(loadFromLocal()).toBeNull();
    expect(loadFromLocal('other').mapName).toBe('Gaia Yoga');
  });

  test('corrupted JSON, JSON null, or a throwing localStorage → null, not a crash', () => {
    localStorage.setItem('ship_log_map_v1', '{nope');
    expect(loadFromLocal()).toBeNull();
    localStorage.setItem('ship_log_map_v1', 'null');
    expect(loadFromLocal()).toBeNull();
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(loadFromLocal()).toBeNull();
  });

  test('saveToLocal reports failure when storage throws (quota)', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded'); });
    expect(saveToLocal(graph())).toBe(false);
  });

  test('newBlankMap is an empty editable map', () => {
    expect(newBlankMap()).toEqual({ nodes: [], edges: [], notes: {}, mode: 'editing', __version: 1 });
  });
});

describe('undo snapshot persistence', () => {
  test('round-trips and clears', () => {
    expect(saveUndoStateToLocal(graph())).toBe(true);
    expect(loadUndoStateFromLocal().nodes).toEqual(graph().nodes);
    expect(saveUndoStateToLocal(null)).toBe(true);
    expect(loadUndoStateFromLocal()).toBeNull();
  });
  test('corrupted snapshot → null', () => {
    localStorage.setItem('ship_log_map_undo_v1', '{');
    expect(loadUndoStateFromLocal()).toBeNull();
  });
});

describe('mode persistence', () => {
  test('control: valid modes round-trip; nothing stored → editing', () => {
    expect(loadModeFromLocal()).toBe('editing');
    saveModeToLocal('playing');
    expect(loadModeFromLocal()).toBe('playing');
    saveModeToLocal('editing');
    expect(loadModeFromLocal()).toBe('editing');
  });
  test('an invalid stored mode is not returned', () => {
    localStorage.setItem('ship_log_map_mode_v1', 'Playing');
    expect(loadModeFromLocal()).toBe('editing');
  });
  test('callers can ask for "no saved mode" instead of the editing default', () => {
    expect(loadModeFromLocal(null)).toBeNull();
    saveModeToLocal('playing');
    expect(loadModeFromLocal(null)).toBe('playing');
  });
});

describe('small UI settings', () => {
  test('map name round-trips with default', () => {
    expect(loadMapNameFromLocal()).toBe('default_map');
    saveMapNameToLocal('Gaia Yoga');
    expect(loadMapNameFromLocal()).toBe('Gaia Yoga');
  });
  test('orientation is normalised to 0–359 and junk reads as 0', () => {
    expect(loadOrientationFromLocal()).toBe(0);
    saveOrientationToLocal(-90);
    expect(loadOrientationFromLocal()).toBe(270);
    saveOrientationToLocal(450);
    expect(loadOrientationFromLocal()).toBe(90);
    localStorage.setItem('ship_log_orientation_v1', 'abc');
    expect(loadOrientationFromLocal()).toBe(0);
  });
  test('compass defaults to visible and round-trips false', () => {
    expect(loadCompassVisibleFromLocal()).toBe(true);
    saveCompassVisibleToLocal(false);
    expect(loadCompassVisibleFromLocal()).toBe(false);
  });
  test.each([
    [saveUniversalMenuCollapsed, loadUniversalMenuCollapsed],
    [saveGraphControlsCollapsed, loadGraphControlsCollapsed],
    [saveCameraInfoCollapsed, loadCameraInfoCollapsed],
  ])('collapse flag %#: default false, independent keys, coerced to boolean', (save, load) => {
    expect(load()).toBe(false);
    save('yes');
    expect(load()).toBe(true);
    save(0);
    expect(load()).toBe(false);
  });
  test('collapse flags use separate keys', () => {
    saveUniversalMenuCollapsed(true);
    expect(loadGraphControlsCollapsed()).toBe(false);
    expect(loadCameraInfoCollapsed()).toBe(false);
  });
  test('last query params round-trip; null stores {}', () => {
    expect(loadLastQueryParamsFromLocal()).toEqual({});
    saveLastQueryParamsToLocal({ map: 'x', canedit: 'true' });
    expect(loadLastQueryParamsFromLocal()).toEqual({ map: 'x', canedit: 'true' });
    saveLastQueryParamsToLocal(null);
    expect(loadLastQueryParamsFromLocal()).toEqual({});
  });
});

describe('loadFromFile', () => {
  const file = (obj) => new File([typeof obj === 'string' ? obj : JSON.stringify(obj)], 'map.json', { type: 'application/json' });

  test('parses an exported map including orientation and background', async () => {
    const g = await loadFromFile(file(graph()));
    expect(g.nodes).toEqual(graph().nodes);
    expect(g).toMatchObject({ mode: 'playing', mapName: 'Gaia Yoga', cdnBaseUrl: 'https://cdn/x', orientation: 90 });
    expect(g.bgImage).toEqual(graph().bgImage);
  });
  test('invalid mode → editing; bad background fields fall back to defaults', async () => {
    const g = await loadFromFile(file({ nodes: [], edges: [], mode: 'admin', bgImage: { included: 'yes', x: 'NaN', scale: null } }));
    expect(g.mode).toBe('editing');
    expect(g.bgImage).toEqual({ included: false, imageUrl: '', x: 0, y: 0, scale: 100, opacity: 100, visible: false });
  });
  test('malformed JSON rejects', async () => {
    await expect(loadFromFile(file('{oops'))).rejects.toThrow();
  });
});
