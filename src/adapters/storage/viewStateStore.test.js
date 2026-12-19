// src/adapters/storage/viewStateStore.test.js
// Pins the exact keys, formats and error behaviour that App.jsx used inline before.
import { jest } from '@jest/globals';
import {
  loadCameraZoom, loadCameraPosition, saveCamera, loadNoteCountOverlay, saveNoteCountOverlay,
  loadLastLoadedMapUrl, saveLastLoadedMapUrl, loadImageListHash, saveImageListHash,
} from './viewStateStore.js';
import { loadBgImageFromLocal, saveBgImageToLocal } from './bgImageStore.js';

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

describe('camera', () => {
  test('defaults when nothing is stored', () => {
    expect(loadCameraZoom()).toBe(1);
    expect(loadCameraPosition()).toEqual({ x: 0, y: 0 });
  });
  test('round-trips under the shipLogCamera key', () => {
    saveCamera({ zoom: 2.5, position: { x: 3, y: -4 } });
    expect(JSON.parse(localStorage.getItem('shipLogCamera'))).toEqual({ zoom: 2.5, position: { x: 3, y: -4 } });
    expect(loadCameraZoom()).toBe(2.5);
    expect(loadCameraPosition()).toEqual({ x: 3, y: -4 });
  });
  test('zoom 0 / missing fields fall back to the defaults', () => {
    localStorage.setItem('shipLogCamera', JSON.stringify({ zoom: 0 }));
    expect(loadCameraZoom()).toBe(1);
    expect(loadCameraPosition()).toEqual({ x: 0, y: 0 });
  });
  test('current behaviour: invalid JSON throws (App calls these while building its initial state)', () => {
    localStorage.setItem('shipLogCamera', '{not json');
    expect(() => loadCameraZoom()).toThrow(SyntaxError);
    expect(() => loadCameraPosition()).toThrow(SyntaxError);
  });
});

describe('note-count overlay flag', () => {
  test('default false; round-trips; unreadable → false', () => {
    expect(loadNoteCountOverlay()).toBe(false);
    saveNoteCountOverlay(true);
    expect(localStorage.getItem('shipLogNoteCountOverlay')).toBe('true');
    expect(loadNoteCountOverlay()).toBe(true);
    localStorage.setItem('shipLogNoteCountOverlay', '{');
    expect(loadNoteCountOverlay()).toBe(false);
  });
});

describe('last loaded map URL', () => {
  test('saves a URL, and an empty value removes the key', () => {
    expect(loadLastLoadedMapUrl()).toBe('');
    saveLastLoadedMapUrl('https://x/m.json');
    expect(localStorage.getItem('shipLogLastLoadedMapUrl')).toBe('https://x/m.json');
    expect(loadLastLoadedMapUrl()).toBe('https://x/m.json');
    saveLastLoadedMapUrl('');
    expect(localStorage.getItem('shipLogLastLoadedMapUrl')).toBeNull();
  });
});

describe('image list hash', () => {
  test('is stored per map name, with "default" for no name', () => {
    expect(loadImageListHash('Gaia')).toBeNull();
    saveImageListHash('Gaia', 'abc');
    saveImageListHash('', 'zzz');
    expect(localStorage.getItem('shipLog:imageListHash:Gaia')).toBe('abc');
    expect(localStorage.getItem('shipLog:imageListHash:default')).toBe('zzz');
    expect(loadImageListHash('Gaia')).toBe('abc');
    expect(loadImageListHash(undefined)).toBe('zzz');
  });
});

describe('background image settings', () => {
  test('nothing stored → null; round-trip; bad fields → defaults; bad JSON → null', () => {
    expect(loadBgImageFromLocal()).toBeNull();
    const bg = { included: true, imageUrl: 'u.webp', x: 1, y: 2, scale: 80, opacity: 50, visible: true };
    saveBgImageToLocal(bg);
    expect(loadBgImageFromLocal()).toEqual(bg);
    localStorage.setItem('shipLogBgImage', JSON.stringify({ x: 'a', scale: null }));
    expect(loadBgImageFromLocal()).toEqual({ included: false, imageUrl: '', x: 0, y: 0, scale: 100, opacity: 100, visible: false });
    localStorage.setItem('shipLogBgImage', '{');
    expect(loadBgImageFromLocal()).toBeNull();
  });
  test('a failing write is swallowed', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => saveBgImageToLocal({})).not.toThrow();
  });
});
