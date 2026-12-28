// Unit tests for the pure camera framing rules (issue 66). Plain numbers in, no
// renderer. The hook-level characterization tests in
// src/ui/hooks/useCytoscapeInstance.framing.test.js pin the same rules end to end.

import { describe, test, expect } from '@jest/globals';
import { usesCloseFraming, frameSubject } from './framing';

const container = { width: 1000, height: 800 };

describe('usesCloseFraming', () => {
  test.each([
    ['close', 1, true],
    ['close', 2, false],
    ['close', 0, false],
    ['fit', 1, false],
  ])('zoomLevel %s with %i element(s) -> %s', (zoomLevel, count, expected) => {
    expect(usesCloseFraming(zoomLevel, count)).toBe(expected);
  });
});

describe('frameSubject', () => {
  test('regular node fills 70% of the top half, centred there', () => {
    // min(400 * 0.7, 1000 * 0.7) / 175 = 1.6; pan = (500 - 100 * 1.6, 200 - 200 * 1.6)
    expect(frameSubject({ container, subject: { node: { position: { x: 100, y: 200 }, size: 'regular' } }, currentZoom: 1 }))
      .toEqual({ zoom: 1.6, pan: { x: 340, y: -120 } });
  });

  test('bottom half moves the target centre down by half the view height', () => {
    expect(frameSubject({ container, subject: { node: { position: { x: 100, y: 200 }, size: 'regular' } }, currentZoom: 1, targetHalf: 'bottom' }))
      .toEqual({ zoom: 1.6, pan: { x: 340, y: 280 } });
  });

  test.each([
    ['half', 280 / 120],
    ['double', 280 / 340],
    [undefined, 1.6],
    ['huge', 1.6],
  ])('node size %s -> zoom %d', (size, zoom) => {
    expect(frameSubject({ container, subject: { node: { position: { x: 0, y: 0 }, size } }, currentZoom: 1 }).zoom).toBe(zoom);
  });

  test('edge box smaller than 100 x 100 is treated as 100 x 100', () => {
    // padding 50: min((1000 - 100) / 100, (400 - 100) / 100, 3) = 3
    const { zoom, pan } = frameSubject({ container, subject: { edge: { x1: 0, y1: 0, w: 30, h: 20 } }, currentZoom: 1 });
    expect(zoom).toBe(3);
    expect(pan).toEqual({ x: 500 - 15 * 3, y: 200 - 10 * 3 });
  });

  test('edge zoom is capped at 3', () => {
    // padding 0 would give min(10, 4) = 4 without the cap
    expect(frameSubject({ container, subject: { edge: { x1: 0, y1: 0, w: 30, h: 20 } }, currentZoom: 1, padding: 0 }).zoom).toBe(3);
  });

  test('group framing scales with the current zoom (pinned as-is, see issue 67)', () => {
    const group = { x1: 0, y1: 0, w: 900, h: 300 };
    expect(frameSubject({ container, subject: { group }, currentZoom: 1 }).zoom).toBe(1);
    expect(frameSubject({ container, subject: { group }, currentZoom: 2 }).zoom).toBe(2);
  });
});
