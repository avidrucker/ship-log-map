// src/appStateReducer.coverage.test.js
// Every reducer action the original suite never dispatched (115 no-coverage mutants):
// each must change exactly its slice, leave every other slice referentially identical,
// and match its action creator.
import { appStateReducer, ACTION_TYPES, initialAppState, actions } from './appStateReducer';

// A non-initial base so "reset" actions are distinguishable from no-ops.
const base = {
  ...initialAppState,
  selections: {
    ...initialAppState.selections,
    nodes: { ids: ['X'], order: ['X'] },
    edges: { ids: ['E'] },
    renaming: { nodeId: 'X', value: 'old' },
  },
  camera: { zoom: 2, position: { x: 5, y: 6 }, lastUpdateSource: 'internal' },
  ui: { ...initialAppState.ui, shouldFitOnNextRender: false, loadError: 'prev', compassVisible: true },
  undo: { lastGraphState: { nodes: [{ id: 'U' }] } },
  bgImage: { imageUrl: 'u.png', x: 1, y: 2, scale: 50, opacity: 40, visible: true, included: true },
};

// [description, action, path to the slice that must change, expected value of that slice]
const cases = [
  ['setNodeSelection', actions.setNodeSelection(['A', 'B'], ['B', 'A']), ['selections', 'nodes'], { ids: ['A', 'B'], order: ['B', 'A'] }],
  ['setEdgeSelection', actions.setEdgeSelection(['A__B']), ['selections', 'edges'], { ids: ['A__B'] }],
  ['startRename', actions.startRename('N', 'Name'), ['selections', 'renaming'], { nodeId: 'N', value: 'Name' }],
  ['updateRenameValue', actions.updateRenameValue('new'), ['selections', 'renaming'], { nodeId: 'X', value: 'new' }],
  ['cancelRename', actions.cancelRename(), ['selections', 'renaming'], { nodeId: null, value: '' }],
  ['setMode', actions.setMode('playing'), ['mode'], 'playing'],
  ['setMapName', actions.setMapName('Gaia'), ['mapName'], 'Gaia'],
  ['setCdnBaseUrl', actions.setCdnBaseUrl('https://c'), ['cdnBaseUrl'], 'https://c'],
  ['setCompassVisible', actions.setCompassVisible(false), ['ui', 'compassVisible'], false],
  ['setShouldFit', actions.setShouldFit(true), ['ui', 'shouldFitOnNextRender'], true],
  ['setLoadError', actions.setLoadError('bad'), ['ui', 'loadError'], 'bad'],
  ['setLastLoadedMapUrl', actions.setLastLoadedMapUrl('https://m'), ['lastLoadedMapUrl'], 'https://m'],
  ['SET_UNDO_STATE', { type: ACTION_TYPES.SET_UNDO_STATE, payload: { graphState: { nodes: [] } } }, ['undo'], { lastGraphState: { nodes: [] } }],
  ['CLEAR_UNDO_STATE', { type: ACTION_TYPES.CLEAR_UNDO_STATE }, ['undo'], { lastGraphState: null }],
];

const get = (obj, path) => path.reduce((o, k) => o[k], obj);

describe.each(cases)('%s', (_name, action, path, expected) => {
  const next = appStateReducer(base, action);

  test('sets its slice', () => {
    expect(get(next, path)).toEqual(expected);
  });

  test('returns a new state and does not mutate the old one', () => {
    expect(next).not.toBe(base);
    expect(get(base, path)).not.toEqual(expected);
  });

  test('leaves every other top-level slice untouched (same reference)', () => {
    for (const k of Object.keys(base)) {
      if (k === path[0]) continue;
      expect(next[k]).toBe(base[k]);
    }
  });

  if (path.length === 2) {
    test('leaves sibling sub-slices untouched', () => {
      for (const k of Object.keys(base[path[0]])) {
        if (k === path[1]) continue;
        expect(next[path[0]][k]).toBe(base[path[0]][k]);
      }
    });
  }
});

describe('selections and camera', () => {
  test('CLEAR_ALL_SELECTIONS clears nodes + edges but keeps rename/notes/modals', () => {
    const next = appStateReducer(base, actions.clearAllSelections());
    expect(next.selections.nodes).toEqual({ ids: [], order: [] });
    expect(next.selections.edges).toEqual({ ids: [] });
    expect(next.selections.renaming).toBe(base.selections.renaming);
    expect(next.selections.debugModal).toBe(base.selections.debugModal);
    expect(next.camera).toBe(base.camera);
  });

  test.each([
    [ACTION_TYPES.SET_ZOOM, 'external'], [ACTION_TYPES.SET_ZOOM_EXTERNAL, 'external'], [ACTION_TYPES.SET_ZOOM_INTERNAL, 'internal'],
  ])('%s sets zoom and lastUpdateSource=%s, keeps position', (type, source) => {
    const next = appStateReducer(base, { type, payload: { zoom: 3 } });
    expect(next.camera).toEqual({ zoom: 3, position: { x: 5, y: 6 }, lastUpdateSource: source });
    expect(next.camera.position).toBe(base.camera.position);
  });

  test.each([
    [ACTION_TYPES.SET_CAMERA_POSITION, 'external'], [ACTION_TYPES.SET_CAMERA_POSITION_EXTERNAL, 'external'], [ACTION_TYPES.SET_CAMERA_POSITION_INTERNAL, 'internal'],
  ])('%s sets position and lastUpdateSource=%s, keeps zoom', (type, source) => {
    const next = appStateReducer(base, { type, payload: { position: { x: 9, y: 8 } } });
    expect(next.camera).toEqual({ zoom: 2, position: { x: 9, y: 8 }, lastUpdateSource: source });
  });

  test('action creators for zoom/position use the external-source actions', () => {
    expect(actions.setZoom(4)).toEqual({ type: ACTION_TYPES.SET_ZOOM, payload: { zoom: 4 } });
    expect(actions.setCameraPosition({ x: 1, y: 2 })).toEqual({ type: ACTION_TYPES.SET_CAMERA_POSITION, payload: { position: { x: 1, y: 2 } } });
  });
});

describe('background image', () => {
  test('SET_BG_IMAGE merges over the current background', () => {
    const next = appStateReducer(base, actions.setBgImage({ imageUrl: 'v.png', opacity: 90, included: true }));
    expect(next.bgImage).toEqual({ imageUrl: 'v.png', x: 1, y: 2, scale: 50, opacity: 90, visible: true, included: true });
    expect(next.selections).toBe(base.selections);
  });
});

describe('other action creators', () => {
  test.each([
    ['startNoteEditing', actions.startNoteEditing('A', 'node'), ACTION_TYPES.START_NOTE_EDITING, { targetId: 'A', targetType: 'node' }],
    ['closeNoteEditing', actions.closeNoteEditing(), ACTION_TYPES.CLOSE_NOTE_EDITING, undefined],
    ['startNoteViewing', actions.startNoteViewing('A'), ACTION_TYPES.START_NOTE_VIEWING, { targetId: 'A' }],
    ['closeNoteViewing', actions.closeNoteViewing(), ACTION_TYPES.CLOSE_NOTE_VIEWING, undefined],
    ['openDebugModal', actions.openDebugModal(), ACTION_TYPES.OPEN_DEBUG_MODAL, undefined],
    ['closeDebugModal', actions.closeDebugModal(), ACTION_TYPES.CLOSE_DEBUG_MODAL, undefined],
    ['openHelpModal', actions.openHelpModal(), ACTION_TYPES.OPEN_HELP_MODAL, undefined],
    ['closeHelpModal', actions.closeHelpModal(), ACTION_TYPES.CLOSE_HELP_MODAL, undefined],
  ])('%s', (_n, action, type, payload) => {
    expect(action.type).toBe(type);
    expect(action.payload).toEqual(payload);
  });
});

describe('unknown actions', () => {
  test('return the exact same state object', () => {
    expect(appStateReducer(base, { type: 'NOPE' })).toBe(base);
  });
});
