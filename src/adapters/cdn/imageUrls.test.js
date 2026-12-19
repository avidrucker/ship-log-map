// src/adapters/cdn/imageUrls.test.js
import { describe, test, expect } from '@jest/globals';
import { buildFullImageUrl, uniqueSorted, hashList } from './imageUrls.js';

describe('buildFullImageUrl', () => {
  test('passes through empty, data: and absolute URLs', () => {
    expect(buildFullImageUrl('', 'https://c', 'm')).toBe('');
    expect(buildFullImageUrl(undefined, 'https://c', 'm')).toBeUndefined();
    expect(buildFullImageUrl('data:image/png;base64,AA', 'https://c', 'm')).toBe('data:image/png;base64,AA');
    expect(buildFullImageUrl('HTTPS://x/y.png', 'https://c', 'm')).toBe('HTTPS://x/y.png');
  });
  test('no CDN base → path unchanged', () => {
    expect(buildFullImageUrl('a.png', '', 'm')).toBe('a.png');
  });
  test('appends the encoded map name exactly once', () => {
    expect(buildFullImageUrl('a.png', 'https://c/maps/', 'Gaia Yoga')).toBe('https://c/maps/Gaia%20Yoga/a.png');
    expect(buildFullImageUrl('/a.png', 'https://c/maps//', 'Gaia Yoga')).toBe('https://c/maps/Gaia%20Yoga/a.png');
  });
  test('a path or base that already contains the map name does not repeat it', () => {
    expect(buildFullImageUrl('Gaia Yoga/a.png', 'https://c/maps', 'Gaia Yoga')).toBe('https://c/maps/Gaia%20Yoga/a.png');
    expect(buildFullImageUrl('Gaia%20Yoga/a.png', 'https://c/maps', 'Gaia Yoga')).toBe('https://c/maps/Gaia%20Yoga/a.png');
    expect(buildFullImageUrl('a.png', 'https://c/maps/Gaia%20Yoga', 'Gaia Yoga')).toBe('https://c/maps/Gaia%20Yoga/a.png');
    expect(buildFullImageUrl('a.png', 'https://c/maps/Gaia Yoga', 'Gaia Yoga')).toBe('https://c/maps/Gaia Yoga/a.png');
  });
  test('missing map name: empty segment (current behaviour)', () => {
    expect(buildFullImageUrl('a.png', 'https://c/maps', undefined)).toBe('https://c/maps//a.png');
  });
});

describe('list helpers', () => {
  test('uniqueSorted dedupes and sorts', () => {
    expect(uniqueSorted(['b', 'a', 'b'])).toEqual(['a', 'b']);
  });
  test('hashList is stable, order-sensitive and short', () => {
    expect(hashList(['a', 'b'])).toBe(hashList(['a', 'b']));
    expect(hashList(['a', 'b'])).not.toBe(hashList(['b', 'a']));
    expect(hashList([])).toBe((5381).toString(36));
    expect(hashList(['x'.repeat(1000)])).toMatch(/^[0-9a-z]{1,7}$/);
  });
});
