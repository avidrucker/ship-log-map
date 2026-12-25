// src/adapters/images/renderUrls.test.js
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { toRenderUrl, __resetRenderUrls } from './renderUrls.js';

const big = (n = 4000) => 'data:image/webp;base64,' + btoa('x'.repeat(n));

let created;
const realCreate = URL.createObjectURL;
beforeEach(() => {
  created = [];
  __resetRenderUrls();
  URL.createObjectURL = (blob) => { created.push(blob); return `blob:test/${created.length}`; };
});
afterEach(() => { URL.createObjectURL = realCreate; });

describe('toRenderUrl', () => {
  test('a long data URL becomes a short blob URL', () => {
    const out = toRenderUrl(big());
    expect(out).toBe('blob:test/1');
    expect(created[0].type).toBe('image/webp');
    expect(created[0].size).toBe(4000); // decoded bytes, not base64 text
  });

  test('the Blob holds exactly the decoded bytes (every byte value, in order)', async () => {
    // A blank image of the right size would also pass a size-only check (GitHub #43).
    const bytes = Array.from({ length: 4096 }, (_, i) => (i * 37 + 11) % 256);
    const b64 = btoa(String.fromCharCode(...bytes));
    toRenderUrl(`data:image/png;base64,${b64}`);
    const buf = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(new Uint8Array(r.result));
      r.onerror = reject;
      r.readAsArrayBuffer(created[0]);
    });
    expect(Array.from(buf)).toEqual(bytes);
  });

  test('the same data URL maps to the same blob URL (one Blob per image)', () => {
    const u = big();
    expect(toRenderUrl(u)).toBe(toRenderUrl(u));
    expect(created.length).toBe(1);
  });

  test('non-base64 (URL-encoded) SVG data URLs are decoded as text', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(2000) + '</svg>';
    toRenderUrl('data:image/svg+xml,' + encodeURIComponent(svg));
    expect(created[0].type).toBe('image/svg+xml');
    expect(created[0].size).toBe(svg.length);
  });

  test('control: short data URLs, http URLs and non-strings are returned unchanged', () => {
    const short = 'data:image/png;base64,AAAA';
    expect(toRenderUrl(short)).toBe(short);
    expect(toRenderUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(toRenderUrl(undefined)).toBe(undefined);
    expect(toRenderUrl('')).toBe('');
    expect(created.length).toBe(0);
  });

  test('control: without URL.createObjectURL the data URL is returned unchanged', () => {
    URL.createObjectURL = undefined;
    const u = big();
    expect(toRenderUrl(u)).toBe(u);
  });

  test('a malformed data URL is returned unchanged', () => {
    const bad = 'data:image/png;base64' + 'A'.repeat(3000); // no comma
    expect(toRenderUrl(bad)).toBe(bad);
  });
});
