// src/adapters/images/offThreadImages.test.js
import { describe, test, expect, jest } from '@jest/globals';
import { createImageWorkerClient } from './offThreadImages.js';

/** Fake worker: `reply(msg, w)` decides what each request gets back (async). */
function fakeWorker(reply) {
  const w = {
    posted: [], terminated: false, onmessage: null, onerror: null,
    postMessage(msg) { w.posted.push(msg); Promise.resolve().then(() => reply(msg, w)); },
    terminate() { w.terminated = true; },
  };
  return w;
}
const ok = (msg, w) => w.onmessage({ data: { id: msg.id, ok: true, dataUrl: `worker:${msg.op}:${msg.args.blob ?? msg.args.src}` } });
const mainFallbacks = () => ({
  thumbnail: jest.fn(async (b) => `main:thumbnail:${b}`),
  webp: jest.fn(async (s) => `main:webp:${s}`),
});

describe('createImageWorkerClient', () => {
  test('thumbnail: uses the worker result and does not call the fallback', async () => {
    const fallbacks = mainFallbacks();
    const w = fakeWorker(ok);
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks });
    expect(await c.thumbnail('A', 100, 'image/webp', 0.85)).toBe('worker:thumbnail:A');
    expect(fallbacks.thumbnail).not.toHaveBeenCalled();
    expect(w.posted[0]).toMatchObject({ op: 'thumbnail', args: { blob: 'A', size: 100, mime: 'image/webp', quality: 0.85 } });
  });

  test('webp: a data URL goes to the worker with its arguments', async () => {
    const fallbacks = mainFallbacks();
    const w = fakeWorker(ok);
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks });
    expect(await c.webp('data:image/png;base64,AA', 2048, 0.82)).toBe('worker:webp:data:image/png;base64,AA');
    expect(w.posted[0]).toMatchObject({ op: 'webp', args: { src: 'data:image/png;base64,AA', maxDim: 2048, quality: 0.82 } });
    expect(fallbacks.webp).not.toHaveBeenCalled();
  });

  test('control: webp pass-through inputs (not a data URL or Blob) skip the worker', async () => {
    const fallbacks = mainFallbacks();
    const w = fakeWorker(ok);
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks });
    expect(await c.webp('https://x/y.png')).toBe('main:webp:https://x/y.png');
    expect(w.posted.length).toBe(0);
  });

  test('matches out-of-order replies to their requests by id', async () => {
    const queue = [];
    const w = fakeWorker((msg) => queue.push(msg));
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks: mainFallbacks() });
    const pA = c.thumbnail('A'); const pB = c.thumbnail('B');
    await Promise.resolve(); await Promise.resolve();
    for (const m of queue.reverse()) ok(m, w);
    expect(await Promise.all([pA, pB])).toEqual(['worker:thumbnail:A', 'worker:thumbnail:B']);
  });

  test('a per-image worker error falls back to the main thread for that image only', async () => {
    const fallbacks = mainFallbacks();
    const w = fakeWorker((msg, w) => (msg.args.blob === 'bad'
      ? w.onmessage({ data: { id: msg.id, ok: false, error: 'decode failed' } }) : ok(msg, w)));
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks });
    expect(await c.thumbnail('bad')).toBe('main:thumbnail:bad');
    expect(await c.thumbnail('good')).toBe('worker:thumbnail:good');
    expect(fallbacks.thumbnail).toHaveBeenCalledTimes(1);
  });

  test('a crashed worker: pending requests fall back, later requests skip the worker', async () => {
    const fallbacks = mainFallbacks();
    const created = [];
    const c = createImageWorkerClient({
      createWorker: () => { const w = fakeWorker((m, w) => w.onerror({ message: 'boom', preventDefault() {} })); created.push(w); return w; },
      fallbacks,
    });
    expect(await c.thumbnail('A')).toBe('main:thumbnail:A');
    expect(await c.webp('data:x,1')).toBe('main:webp:data:x,1');
    expect(created.length).toBe(1);
    expect(created[0].terminated).toBe(true);
    expect(created[0].posted.length).toBe(1);
  });

  test('control: no worker support (createWorker returns null) uses the main thread', async () => {
    const c = createImageWorkerClient({ createWorker: () => null, fallbacks: mainFallbacks() });
    expect(await c.thumbnail('A')).toBe('main:thumbnail:A');
  });

  test('control: a worker that cannot be constructed uses the main thread', async () => {
    const create = jest.fn(() => { throw new Error('CSP'); });
    const c = createImageWorkerClient({ createWorker: create, fallbacks: mainFallbacks() });
    expect(await c.thumbnail('A')).toBe('main:thumbnail:A');
    expect(await c.thumbnail('B')).toBe('main:thumbnail:B');
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('a fallback error still rejects (same as before the worker existed)', async () => {
    const c = createImageWorkerClient({ createWorker: () => null, fallbacks: { thumbnail: async () => { throw new Error('bad image'); }, webp: async () => 'x' } });
    await expect(c.thumbnail('A')).rejects.toThrow('bad image');
  });

  test('one worker serves every request (it is created once, not per image)', async () => {
    const w = fakeWorker(ok);
    const create = jest.fn(() => w);
    const c = createImageWorkerClient({ createWorker: create, fallbacks: mainFallbacks() });
    expect(await c.thumbnail('A')).toBe('worker:thumbnail:A');
    expect(await c.webp('data:x,1')).toBe('worker:webp:data:x,1');
    expect(await c.thumbnail('B')).toBe('worker:thumbnail:B');
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('no worker support is detected once; later requests go straight to the main thread', async () => {
    const create = jest.fn(() => null);
    const c = createImageWorkerClient({ createWorker: create, fallbacks: mainFallbacks() });
    expect(await c.thumbnail('A')).toBe('main:thumbnail:A');
    expect(await c.thumbnail('B')).toBe('main:thumbnail:B');
    expect(create).toHaveBeenCalledTimes(1);
  });

  test('stray worker messages (unknown id, no data) are ignored; the real reply still resolves', async () => {
    const w = fakeWorker((msg, w) => {
      w.onmessage({ data: { id: 9999, ok: true, dataUrl: 'stray' } });
      w.onmessage({ data: null });
      ok(msg, w);
    });
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks: mainFallbacks() });
    expect(await c.thumbnail('A')).toBe('worker:thumbnail:A');
  });

  test('webp: a Blob goes to the worker (not only data URLs)', async () => {
    const fallbacks = mainFallbacks();
    const w = fakeWorker((msg, w) => w.onmessage({ data: { id: msg.id, ok: true, dataUrl: 'worker:webp:blob' } }));
    const c = createImageWorkerClient({ createWorker: () => w, fallbacks });
    const blob = new Blob(['x'], { type: 'image/png' });
    expect(await c.webp(blob)).toBe('worker:webp:blob');
    expect(w.posted[0].args.src).toBe(blob);
    expect(fallbacks.webp).not.toHaveBeenCalled();
  });
});
