// src/contexts/map/application/prepareLoadedMap.test.js
// Pins each map source's load rules exactly as the three inline implementations
// behaved before they were extracted (expected values transcribed from that code).
import { describe, test, expect } from '@jest/globals';
import { decideLoadedMode, planBackground, LOAD_POLICIES } from './prepareLoadedMap.js';

const BG = { included: true, imageUrl: 'underlay.png', x: 5, y: 6, scale: 80, opacity: 50, visible: false };
const OFF = { imageUrl: '', x: 0, y: 0, scale: 100, opacity: 100, visible: false, included: false };

describe('decideLoadedMode', () => {
  test.each(['file', 'url', 'cdn'])('%s: not editable → playing, whatever the map or saved mode', (src) => {
    expect(decideLoadedMode(src, { mapMode: 'editing', canEdit: false, savedMode: 'editing' })).toBe('playing');
  });
  test.each(['file', 'cdn'])('%s: editable → the map file\'s mode wins over the saved mode', (src) => {
    expect(decideLoadedMode(src, { mapMode: 'playing', canEdit: true, savedMode: 'editing' })).toBe('playing');
    expect(decideLoadedMode(src, { mapMode: undefined, canEdit: true, savedMode: 'playing' })).toBe('editing');
  });
  test('url: editable → saved mode, else the map file\'s mode, else editing', () => {
    expect(decideLoadedMode('url', { mapMode: 'playing', canEdit: true, savedMode: 'editing' })).toBe('editing');
    expect(decideLoadedMode('url', { mapMode: 'playing', canEdit: true, savedMode: null })).toBe('playing');
    expect(decideLoadedMode('url', { mapMode: undefined, canEdit: true, savedMode: null })).toBe('editing');
  });
  test('unknown source throws', () => {
    expect(() => decideLoadedMode('ftp', { canEdit: true })).toThrow(/Unknown map source/);
  });
});

describe('planBackground — file import (fetch only when included and a url is set)', () => {
  test('included + url → load; success keeps author fields; failure clears url', () => {
    const plan = planBackground('file', BG);
    expect(plan.kind).toBe('load');
    expect(plan.fileName).toBe('underlay.png');
    expect(plan.loaded('data:W')).toEqual({ ...BG, imageUrl: 'data:W', included: true });
    expect(plan.failed()).toEqual({ ...BG, imageUrl: '', included: false });
  });
  test('NOT included but url set → not fetched ("Include in Export" is respected)', () => {
    expect(planBackground('file', { ...BG, included: false })).toEqual({ kind: 'set', bgImage: { ...BG, imageUrl: '', included: false } });
  });
  test('no url → keeps author fields, url cleared, included false', () => {
    expect(planBackground('file', { ...BG, imageUrl: '' })).toEqual({ kind: 'set', bgImage: { ...BG, imageUrl: '', included: false } });
  });
});

describe('planBackground — ?map= link', () => {
  test('included + url → load with author fields', () => {
    const plan = planBackground('url', BG);
    expect(plan.kind).toBe('load');
    expect(plan.loaded('data:W')).toEqual({ ...BG, imageUrl: 'data:W', included: true });
    expect(plan.failed()).toEqual({ ...BG, imageUrl: '', included: false });
  });
  test('not included → no fetch; fields kept as-is incl. the url, included false', () => {
    expect(planBackground('url', { ...BG, included: false })).toEqual({ kind: 'set', bgImage: { ...BG, included: false } });
  });
  test('included but no url → no fetch, included false', () => {
    expect(planBackground('url', { ...BG, imageUrl: '' })).toEqual({ kind: 'set', bgImage: { ...BG, imageUrl: '', included: false } });
  });
});

describe('planBackground — CDN button', () => {
  test('included → load; success fills defaults (visible defaults to true)', () => {
    const plan = planBackground('cdn', { included: true, imageUrl: ' u.png ', x: 'bad' });
    expect(plan.kind).toBe('load');
    expect(plan.fileName).toBe('u.png');
    expect(plan.loaded('data:W')).toEqual({ imageUrl: 'data:W', included: true, x: 0, y: 0, scale: 100, opacity: 100, visible: true });
    expect(plan.failed()).toEqual(OFF);
  });
  test('included with an empty url falls back to underlay.png', () => {
    expect(planBackground('cdn', { included: true, imageUrl: '' }).fileName).toBe('underlay.png');
  });
  test('not included → everything off', () => {
    expect(planBackground('cdn', { ...BG, included: false })).toEqual({ kind: 'set', bgImage: OFF });
  });
  test('missing bgImage → everything off', () => {
    expect(planBackground('cdn', undefined)).toEqual({ kind: 'set', bgImage: OFF });
  });
});

test('policies are frozen (cannot be changed at runtime)', () => {
  expect(Object.isFrozen(LOAD_POLICIES)).toBe(true);
  expect(Object.isFrozen(LOAD_POLICIES.file)).toBe(true);
});
