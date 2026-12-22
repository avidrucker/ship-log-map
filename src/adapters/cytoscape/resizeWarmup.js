// src/adapters/cytoscape/resizeWarmup.js
// Practice resize once per Cytoscape instance (a new instance is created per mount), so the user's first double-click resize is as
// smooth as later ones.
//
// Why: the first resize after a page load dropped more frames than later ones
// (Gaia Yoga, human-paced double-click: the frame after the click took 50–100 ms,
// mean 63, vs a mean of ~35 ms for later resizes). The browser had not yet run the
// resize code paths in this Cytoscape instance.
//
// How: copy one real node (entry-parent + entry) into the LIVE Cytoscape instance
// under WARMUP_ID, at the same position, invisible (opacity 0) and ignoring pointer
// events, and resize it with the same calls the app uses
// (startNodeResizeAnimation → size data write → transition → endNodeResizeAnimation),
// to the next size and back. Then remove it.
// A copy in a separate, off-screen Cytoscape instance helped less (measured: mean
// 47 ms vs 44 ms here), because Cytoscape keeps many caches per instance.
//
// Not touched: the domain graph, React state, undo history, localStorage.
// While the copy exists (~0.75 s), every element of it has data.__warmup = true.
// Readers of `.entry-parent` that produce output (sync's node comparison, export
// positions) skip those elements; a structural sync removes them (removeWarmupElements),
// which stops the warm-up (the caller may try again).
import { startNodeResizeAnimation, endNodeResizeAnimation } from './overlays.js';
import { nextNodeSize } from '../../contexts/map/domain/mapEdits.js';
import { RESIZE_TRANSITION_MS } from '../../shared/designTokens.js';
import { printDebug } from '../../shared/debug.js';

export const WARMUP_ID = '__resize_warmup__';
export const WARMUP_MEASURE = 'ship-log:resize-warmup';

const warmedInstances = new WeakSet();
const runningByInstance = new WeakMap();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Removes the warm-up copy, if any. Safe to call at any time. */
export function removeWarmupElements(cy) {
  if (!cy || cy.destroyed()) return;
  const els = cy.getElementById(WARMUP_ID).union(cy.getElementById(`${WARMUP_ID}__entry`));
  if (els.nonempty()) els.remove();
}

/** The node to copy: the first entry-parent (not a warm-up copy) that has an entry child. */
function pickHost(cy) {
  return cy.nodes('.entry-parent').filter((n) => !n.data('__warmup') && cy.getElementById(`${n.id()}__entry`).nonempty())[0] || null;
}

function copyOf(cy, host) {
  const hostId = host.id();
  const entry = cy.getElementById(`${hostId}__entry`);
  return host.union(entry).jsons().map((j) => {
    const id = j.data.id === hostId ? WARMUP_ID : `${WARMUP_ID}__entry`;
    const data = { ...j.data, id, __warmup: true };
    if (j.data.parent) data.parent = WARMUP_ID;
    return { group: 'nodes', data, position: { ...j.position }, classes: j.classes, selectable: false, grabbable: false };
  });
}

/**
 * Runs the practice resize once per Cytoscape instance. Later calls share the running promise,
 * or resolve false when already done. Never throws; failures are logged.
 * @param {object} cy  the app's live Cytoscape instance
 * @param {object} [opts]
 * @param {number} [opts.transitionMs]  how long to let each transition run
 * @returns {Promise<boolean>} true if this call chain ran the warm-up
 */
export function warmUpResizePath(cy, { transitionMs = RESIZE_TRANSITION_MS + 60 } = {}) {
  if (!cy || cy.destroyed() || warmedInstances.has(cy)) return Promise.resolve(false);
  if (runningByInstance.has(cy)) return runningByInstance.get(cy);
  const host = pickHost(cy);
  if (!host) return Promise.resolve(false); // no node yet; a later call can try again

  const running = (async () => {
    const t0 = performance.now();
    try {
      const copy = cy.add(copyOf(cy, host));
      copy.style({ opacity: 0, events: 'no' });
      const parent = cy.getElementById(WARMUP_ID);
      const from = parent.data('size') || 'regular';
      for (const size of [nextNodeSize(from), from]) {
        if (cy.destroyed() || parent.removed()) return false; // a structural sync removed it
        startNodeResizeAnimation(cy, WARMUP_ID, size);
        parent.data('size', size); // what syncElements writes after the React update
        await wait(transitionMs);
        if (cy.destroyed() || parent.removed()) return false;
        endNodeResizeAnimation(cy, WARMUP_ID);
      }
      warmedInstances.add(cy);
      performance.measure?.(WARMUP_MEASURE, { start: t0, end: performance.now() });
      printDebug(`🔥 [resizeWarmup] done in ${Math.round(performance.now() - t0)} ms`);
      return true;
    } catch (e) {
      printDebug(`🔥 [resizeWarmup] skipped: ${e?.message || e}`);
      return false;
    } finally {
      try { removeWarmupElements(cy); } catch { /* ignore */ }
      runningByInstance.delete(cy);
    }
  })();
  runningByInstance.set(cy, running);
  return running;
}

