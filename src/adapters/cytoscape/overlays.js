/**
 * overlayManager.js
 *
 * Single place to create, position, refresh, and remove "overlay" graph elements
 * that visually attach to nodes/edges (e.g., note-count badges, "unseen/visited" badges).
 */

// import { printDebug } from "../../shared/debug.js";

//// Dependencies (soft): tokens for sizes/offsets //////////////////////////////////
import { printDebug } from '../../shared/debug.js';
import { setCyFlag, deleteCyFlag } from './flags.js';

let TOKENS = {
  NODE_SIZES: {
    regular: { width: 120, height: 160 },
    small:   { width: 100, height: 120 },
    large:   { width: 160, height: 200 }
  },
  OVERLAY: {
    cornerOffset: { x: 25, y: 20 },     // nudge from top-right corner
    edgeCornerOffset: { x: 35, y: -10 }, // nudge from edge note-count badge
    edgeOffsetY: -18,                    // vertical nudge from edge midpoint
    badgeSize: { w: 36, h: 36 }
  }
};

// Try to import tokens if available, otherwise use defaults
try {
  const { NODE_SIZES, OVERLAY } = await import('../../shared/designTokens.js');
  TOKENS = { 
    NODE_SIZES: NODE_SIZES || TOKENS.NODE_SIZES, 
    OVERLAY: OVERLAY || TOKENS.OVERLAY 
  };
} catch (e) {
  // Fall back to local TOKENS
  printDebug('📏 [overlayManager] Using default tokens (tokens.js not found)', e);
}

const CLS = {
  NOTE_NODE: 'note-count',
  NOTE_EDGE: 'edge-note-count',
  UNSEEN_NODE: 'unseen',
  UNSEEN_EDGE: 'edge-unseen',
  ENTRY_PARENT: 'entry-parent'
};

const OVERLAY_ADD_SELECTOR = 'node.edge-note-count, node.edge-unseen, node.note-count, node.unseen';

function stopOverlayAnims(cy) {
  if (!cy || cy.destroyed()) return;
  // Skip badges currently in the resize-animation borrow/return window — their
  // CSS transition must run to completion. stopOverlayAnims with jumpToEnd=true
  // would kill the transition before the first frame is drawn.
  cy.$(OVERLAY_ADD_SELECTOR).not('.resize-animating').stop(true, true);
}

//// Helpers //////////////////////////////////////////////////////////////////////////

/** Normalize Record|Map -> Map<string, number> */
function toNumMap(maybe) {
  if (!maybe) return new Map();
  if (maybe instanceof Map) return maybe;
  return new Map(Object.entries(maybe));
}

/** Normalize Set|string[] -> Set<string> */
function toSet(maybe) {
  if (!maybe) return new Set();
  if (maybe instanceof Set) return maybe;
  if (Array.isArray(maybe)) return new Set(maybe);
  return new Set();
}

/** Corner (top-right) position for an entry-parent node */
function topRightCornerPos(parentNode) {
  const bb = parentNode.boundingBox({ includeLabels: false, includeOverlays: false });
  return {
    x: bb.x2 + TOKENS.OVERLAY.cornerOffset.x,
    y: bb.y1 + TOKENS.OVERLAY.cornerOffset.y
  };
}

/** Midpoint (plus a slight vertical offset) for an edge */
function edgeMidpointPos(edgeEle) {
  const s = edgeEle.source().position();
  const t = edgeEle.target().position();
  return {
    x: (s.x + t.x) / 2,
    y: (s.y + t.y) / 2 + TOKENS.OVERLAY.edgeOffsetY
  };
}

/** Resilient getter for an element by id (empty -> null) */
function getById(cy, id) {
  if (!id) return null;
  const ele = cy.getElementById(id);
  return (ele && !ele.empty()) ? ele : null;
}

/** ID helpers to avoid collisions across overlay types */
function idNodeNote(hostId)   { return `${hostId}__nodeNoteCount`; }
function idEdgeNote(hostId)   { return `${hostId}__edgeNoteCount`; }
function idNodeUnseen(hostId) { return `${hostId}__nodeUnseen`; }
function idEdgeUnseen(hostId) { return `${hostId}__edgeUnseen`; }

//// Creation / update ////////////////////////////////////////////////////////////////

/** Ensure a node-note-count badge exists & positioned. */
function ensureNodeNoteBadge(cy, parentEntryNode, count) {
  const hostId = parentEntryNode.id();
  const badgeId = idNodeNote(hostId);
  let badge = getById(cy, badgeId);

  if (!count || count <= 0) {
    if (badge) cy.remove(badge);
    return;
  }

  const size = parentEntryNode.data('size') || 'regular';

  if (!badge) {
    badge = cy.add({
      group: 'nodes',
      data: { id: badgeId, parent: hostId, hostId, label: String(count), size, __overlay: true, isNewlyCreated: false },
      classes: CLS.NOTE_NODE,
      selectable: false,
      grabbable: false
    });
    // badge.lock();       // double-lock defensively
    badge.ungrabify();  // just in case
    badge.stop(true, true);
  } else {
    badge.data('label', String(count));
    badge.data('size', size);
  }

  badge.position(parentEntryNode.position());
  if (cy.scratch('_noteCountsHidden')) {
    badge.addClass('hidden');
  } else { 
    badge.removeClass('hidden');
  }
}

/** Ensure an edge-note-count badge exists & positioned. */
function ensureEdgeNoteBadge(cy, edgeEle, count) {
  const hostId = edgeEle.id();
  const badgeId = idEdgeNote(hostId);
  let badge = getById(cy, badgeId);

  if (!count || count <= 0) {
    if (badge) cy.remove(badge);
    return;
  }

  if (!badge) {
    badge = cy.add({
      group: 'nodes',
      data: { id: badgeId, edgeId: hostId, label: String(count), __overlay: true, isNewlyCreated: false },
      classes: CLS.NOTE_EDGE,
      selectable: false,
      grabbable: false
    });
    // badge.lock();
    badge.ungrabify();
    badge.stop(true, true);
  } else {
    badge.data('label', String(count));
  }

  const pos = edgeMidpointPos(edgeEle);
  badge.position({ x: pos.x + TOKENS.OVERLAY.edgeCornerOffset.x, y: pos.y + TOKENS.OVERLAY.edgeCornerOffset.y });
  if (cy.scratch('_noteCountsHidden')) badge.addClass('hidden'); else badge.removeClass('hidden');
}

/** Ensure an "unseen" badge for an entry node exists (only if not visited). */
function ensureNodeUnseenBadge(cy, parentEntryNode, isVisited) {
  const hostId = parentEntryNode.id();
  const badgeId = idNodeUnseen(hostId);
  const existing = getById(cy, badgeId);

  if (isVisited) {
    if (existing) cy.remove(existing);
    return;
  }

  const badge = existing || cy.add({
    group: 'nodes',
    data: { id: badgeId, hostId, label: '!', __overlay: true, isNewlyCreated: false },
    classes: CLS.UNSEEN_NODE,
  selectable: false,
  grabbable: false
  });
  // badge.lock();
  badge.ungrabify();
  badge.stop(true, true);

  badge.position(topRightCornerPos(parentEntryNode));
}

/** Ensure an "unseen" badge for an edge exists (only if not visited). */
function ensureEdgeUnseenBadge(cy, edgeEle, isVisited) {
  const hostId = edgeEle.id();
  const badgeId = idEdgeUnseen(hostId);
  const existing = getById(cy, badgeId);

  if (isVisited) {
    if (existing) cy.remove(existing);
    return;
  }

  const badge = existing || cy.add({
    group: 'nodes',
    data: { id: badgeId, edgeId: hostId, label: '!', __overlay: true, isNewlyCreated: false },
    classes: CLS.UNSEEN_EDGE,
  selectable: false,
  grabbable: false
  });

  // badge.lock();
  badge.ungrabify();
  badge.stop(true, true);

  const noteBadge = getById(cy, idEdgeNote(hostId));
  if (noteBadge) {
    const p = noteBadge.position();
    badge.position({ x: p.x + TOKENS.OVERLAY.edgeCornerOffset.x, y: p.y + TOKENS.OVERLAY.edgeCornerOffset.y });
  } else {
    const mid = edgeMidpointPos(edgeEle);
    badge.position({ x: mid.x + TOKENS.OVERLAY.edgeCornerOffset.x, y: mid.y + TOKENS.OVERLAY.edgeCornerOffset.y });
  }
}

//// Public: ensure all overlays //////////////////////////////////////////////////////

export function ensure(cy, model, mode = 'editing') {
  if (!cy || cy.destroyed()) return;

  const nodeCounts = toNumMap(model?.nodeNoteCounts);
  const edgeCounts = toNumMap(model?.edgeNoteCounts);
  const visited = {
    nodes: toSet(model?.visited?.nodes),
    edges: toSet(model?.visited?.edges)
  };

  // Only show unseen badges in playing mode
  const showUnseenBadges = mode === 'playing';

  cy.startBatch();

  // NODE overlays
  cy.nodes(`.${CLS.ENTRY_PARENT}`).forEach((parent) => {
    const id = parent.id();
    const count = nodeCounts.get(id) ?? 0;

    ensureNodeNoteBadge(cy, parent, count);

    // Only create unseen badges in playing mode
    if (showUnseenBadges && count > 0) {
      ensureNodeUnseenBadge(cy, parent, visited.nodes.has(id));
    } else {
      // Remove unseen badge if it exists (for mode switching or no content)
      const unseenId = idNodeUnseen(id);
      const existingUnseen = getById(cy, unseenId);
      if (existingUnseen) cy.remove(existingUnseen);
    }
  });

  // EDGE overlays
  cy.edges().forEach((edgeEle) => {
    const id = edgeEle.id();
    const count = edgeCounts.get(id) ?? 0;

    ensureEdgeNoteBadge(cy, edgeEle, count);
 
    if (showUnseenBadges && count > 0) {
      ensureEdgeUnseenBadge(cy, edgeEle, visited.edges.has(id));
    } else {
      const unseenId = idEdgeUnseen(id);
      const existingUnseen = getById(cy, unseenId);
      if (existingUnseen) cy.remove(existingUnseen);
    }
  });

  cy.endBatch();
  stopOverlayAnims(cy);
}

let isRefreshing = false; // Recursion guard

//// Public: refresh positions only ///////////////////////////////////////////////////
/** Write a badge position only when it changes: each write dirties the badge's bounds and texture. */
function setPos(badge, p) {
  const cur = badge.position();
  if (cur.x === p.x && cur.y === p.y) return;
  badge.position({ x: p.x, y: p.y });
}

function edgeIdOfBadge(badge, ...suffixes) {
  let id = badge.data('edgeId') || badge.id() || '';
  if (!badge.data('edgeId')) for (const sfx of suffixes) id = id.replace(sfx, '');
  return id;
}

// One function per badge kind: where that badge belongs, given its host.
function placeNodeNote(cy, badge, hostId) {
  const parent = getById(cy, hostId);
  if (parent) setPos(badge, parent.position()); // centered on host entry-parent
}
function placeNodeUnseen(cy, badge, hostId) {
  const parent = getById(cy, hostId);
  if (parent) setPos(badge, topRightCornerPos(parent)); // top-right corner
}
function placeEdgeNote(cy, badge, edgeId) {
  const edgeEle = getById(cy, edgeId);
  if (!edgeEle) return;
  const mid = edgeMidpointPos(edgeEle); // always from the edge midpoint
  setPos(badge, { x: mid.x + TOKENS.OVERLAY.edgeCornerOffset.x, y: mid.y + TOKENS.OVERLAY.edgeCornerOffset.y });
}
function placeEdgeUnseen(cy, badge, edgeId) {
  const edgeEle = getById(cy, edgeId);
  if (!edgeEle) return;
  // near the note-count badge if present; else from the midpoint
  const noteBadge = getById(cy, idEdgeNote(edgeId));
  const p = noteBadge ? noteBadge.position() : edgeMidpointPos(edgeEle);
  setPos(badge, { x: p.x + TOKENS.OVERLAY.edgeCornerOffset.x, y: p.y + TOKENS.OVERLAY.edgeCornerOffset.y });
}

/**
 * Put badges where they belong.
 * - `refreshPositions(cy)`: every badge.
 * - `refreshPositions(cy, { nodes })`: only the badges of those entry-parent nodes and of
 *   their connected edges (issue 42: during a drag nothing else moves).
 * Positions that would not change are not written.
 */
export function refreshPositions(cy, { nodes } = {}) {
  if (!cy || cy.destroyed() || isRefreshing) return;

  isRefreshing = true;

  try {
    cy.startBatch();

    if (nodes) {
      nodes.forEach((n) => {
        const hostId = n.id();
        const note = getById(cy, idNodeNote(hostId));
        if (note) placeNodeNote(cy, note, hostId);
        const unseen = getById(cy, idNodeUnseen(hostId));
        if (unseen) placeNodeUnseen(cy, unseen, hostId);
      });
      // Edge note badges before edge unseen badges: an unseen badge is placed from its note badge.
      const edges = nodes.connectedEdges();
      edges.forEach((e) => { const b = getById(cy, idEdgeNote(e.id())); if (b) placeEdgeNote(cy, b, e.id()); });
      edges.forEach((e) => { const b = getById(cy, idEdgeUnseen(e.id())); if (b) placeEdgeUnseen(cy, b, e.id()); });
    } else {
      cy.nodes(`.${CLS.NOTE_NODE}`).forEach((badge) => placeNodeNote(cy, badge, badge.data('hostId')));
      cy.nodes(`.${CLS.UNSEEN_NODE}`).forEach((badge) => placeNodeUnseen(cy, badge, badge.data('hostId')));
      cy.nodes(`.${CLS.NOTE_EDGE}`).forEach((badge) =>
        placeEdgeNote(cy, badge, edgeIdOfBadge(badge, /__edgeNoteCount$/, /__noteCount$/)));
      cy.nodes(`.${CLS.UNSEEN_EDGE}`).forEach((badge) =>
        placeEdgeUnseen(cy, badge, edgeIdOfBadge(badge, /__edgeUnseen$/, /__unseen$/)));
    }

    cy.endBatch();
  } finally {
    isRefreshing = false;
    stopOverlayAnims(cy);
  }
}

//// Public: drag-time badge updater ///////////////////////////////////////////////////

/**
 * Keep badges following dragged nodes: at most one refresh per animation frame and per
 * 100 ms, covering only the nodes dragged since the last one (issue 42). Moved from
 * CytoscapeGraph.jsx. Returns a cleanup function.
 */
export function attachDragBadgeUpdater(cy) {
  let rafId = null;
  let lastUpdateTime = 0;
  const MIN_UPDATE_INTERVAL = 100; // Max 10 updates per second
  const moved = new Set(); // ids of nodes dragged since the last refresh

  const scheduleUpdate = (evt) => {
    if (evt?.target?.id) moved.add(evt.target.id());
    // Check time FIRST — if a RAF is already pending, let it fire rather than
    // cancelling it (the old cancel-before-check pattern lost pending updates).
    const now = performance.now();
    if (now - lastUpdateTime < MIN_UPDATE_INTERVAL) return; // too soon
    if (rafId !== null) return;                             // already scheduled

    rafId = requestAnimationFrame(() => {
      rafId = null;
      lastUpdateTime = performance.now();
      const ids = [...moved];
      moved.clear();
      try {
        const nodes = cy.collection(ids.map(id => cy.getElementById(id)).filter(n => n.length));
        refreshPositions(cy, { nodes });
      } catch (e) {
        console.warn('edge-count update failed:', e);
      }
    });
  };

  cy.on('drag', 'node.entry-parent', scheduleUpdate);
  cy.on('dragfree', 'node.entry-parent', scheduleUpdate);

  return () => {
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    moved.clear();
    cy.off('drag', 'node.entry-parent', scheduleUpdate);
    cy.off('dragfree', 'node.entry-parent', scheduleUpdate);
  };
}

//// Public: attach/detach geometry listeners /////////////////////////////////////////

/**
 * Minimal event hooks: when hosts finish moves or are repositioned, refresh overlays.
 * Pan/zoom are handled by the camera; no listeners here.
 */
export function attach(cy) {
  if (!cy || cy.destroyed()) return;
  if (cy.scratch('_overlayManager_attached')) return;

  const onMoveFree = () => refreshPositions(cy);
  const onNodeData = () => refreshPositions(cy);

  // Throttle position updates to one per animation frame during drag.
  // Badges are now standalone nodes (no compound parent), so every position
  // event on the entry-parent would otherwise cause a startBatch/endBatch
  // repaint — once per pixel moved.
  let rafPending = false;
  const onPosition = () => {
    if (cy.scratch('_overlay_dragging')) return; // compound children auto-move on drag canvas
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (cy && !cy.destroyed()) refreshPositions(cy);
    });
  };
  const onAddOverlay = (evt) => {
    const n = evt.target;
    if (!n || !n.isNode()) return;
    // Kill any queued animations and keep it inert, but do not lock:
    try { n.stop(true, true); n.ungrabify(); n.selectify(false); } catch { /* noop */ }
  };

  setCyFlag(cy, '_overlayManager_attached', true);
  setCyFlag(cy, '_overlayManager_handlers', { onMoveFree, onPosition, onNodeData, onAddOverlay });

  cy.on('free', 'node.entry-parent', onMoveFree);
  cy.on('position', 'node.entry-parent', onPosition);
  cy.on('data', 'node.entry-parent', onNodeData);
  cy.on('add', OVERLAY_ADD_SELECTOR, onAddOverlay);
}


export function detach(cy) {
  if (!cy || cy.destroyed()) return;
  if (!cy.scratch('_overlayManager_attached')) return;

  const { onMoveFree, onPosition, onNodeData, onAddOverlay } = cy.scratch('_overlayManager_handlers') || {};
  if (onMoveFree)   cy.off('free', 'node.entry-parent', onMoveFree);
  if (onPosition)   cy.off('position', 'node.entry-parent', onPosition);
  if (onNodeData)   cy.off('data', 'node.entry-parent', onNodeData);
  if (onAddOverlay) cy.off('add', OVERLAY_ADD_SELECTOR, onAddOverlay);

  deleteCyFlag(cy, '_overlayManager_handlers');
  deleteCyFlag(cy, '_overlayManager_attached');
}


//// Public: resize-animation borrow/return ///////////////////////////////////////////
// Temporarily detach both the entry node and the note-count badge from their compound
// parent so that their CSS transitions run as standalone nodes.  A standalone node's
// style transitions do NOT dirty the compound-parent bounds cache, so there is no
// extra renderer.notify('bounds') per frame → 60fps is maintained.
// Call startNodeResizeAnimation() before the size data changes, then
// endNodeResizeAnimation() after the CSS transition duration has elapsed.

export function startNodeResizeAnimation(cy, hostId, nextSize) {
  if (!cy || cy.destroyed()) return;
  // Skip detach while dragging: staying compound during drag is safer than briefly
  // becoming standalone, which would drop nodes off the drag-canvas layer.
  if (cy.scratch('_overlay_dragging')) return;

  // Entry node borrow: detach so its CSS transition doesn't dirty entry-parent bounds cache
  // each frame (dirtyCompoundBoundsCache → renderer.notify('bounds') → ~2fps stutter).
  const entry = cy.getElementById(`${hostId}__entry`);
  if (entry && entry.length > 0) {
    entry.move({ parent: null });
    entry.position(cy.getElementById(hostId).position()); // defensive absolute-pos sync
    entry.addClass('resize-animating');
    if (nextSize) entry.data('size', nextSize); // start CSS transition NOW, synchronously
  }

  // Badge borrow — now independent of entry (old code returned early when !badge,
  // which would have silently skipped the entry borrow above for badge-less nodes).
  const badge = getById(cy, idNodeNote(hostId));
  if (!badge) return;
  badge.move({ parent: null });
  badge.addClass('resize-animating');     // protect from stopOverlayAnims (see ensure())
  if (nextSize) badge.data('size', nextSize); // start transition NOW, synchronously
}

export function endNodeResizeAnimation(cy, hostId) {
  if (!cy || cy.destroyed()) return;

  // Entry node return
  const entry = cy.getElementById(`${hostId}__entry`);
  if (entry && entry.length > 0) {
    entry.removeClass('resize-animating');
    entry.move({ parent: hostId });
  }

  // Badge return
  const badge = getById(cy, idNodeNote(hostId));
  if (badge) {
    badge.removeClass('resize-animating');
    badge.move({ parent: hostId });
    refreshPositions(cy);
  }
}

//// Public: removal //////////////////////////////////////////////////////////////////

export function removeAll(cy) {
  if (!cy || cy.destroyed()) return;
  cy.nodes(`.${CLS.NOTE_NODE}, .${CLS.UNSEEN_NODE}, .${CLS.NOTE_EDGE}, .${CLS.UNSEEN_EDGE}`).remove();
}

export function setNoteCountsVisible(cy, visible) {
  if (!cy || cy.destroyed()) return;
  setCyFlag(cy, '_noteCountsHidden', !visible);
  const sel = `.note-count, .${CLS.NOTE_EDGE}`;
  if (visible) cy.nodes(sel).removeClass('hidden');
  else         cy.nodes(sel).addClass('hidden');
}

// convenience
export function hideNoteCounts(cy){ setNoteCountsVisible(cy, false); }
export function showNoteCounts(cy){ setNoteCountsVisible(cy, true); }

//// Private exports for testing (optional) //////////////////////////////////////////

export const _priv = {
  toNumMap, 
  toSet,
  topRightCornerPos, 
  edgeMidpointPos,
  ensureNodeNoteBadge, 
  ensureEdgeNoteBadge,
  ensureNodeUnseenBadge, 
  ensureEdgeUnseenBadge,
  idNodeNote, 
  idEdgeNote,
  idNodeUnseen,
  idEdgeUnseen,
  CLS, 
  TOKENS
};
