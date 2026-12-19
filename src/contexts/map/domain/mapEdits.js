// src/contexts/map/domain/mapEdits.js
//
// Editing operations on the map, as pure functions: (graph, args) -> new graph.
// These are the exact transformations the editor applies (moved verbatim out of the
// setGraphData(prev => ...) callbacks in ui/hooks/useGraphOperations.js), so the
// rules live in the domain and the hook only wires them to React state and Cytoscape.
//
// Every function returns a new graph object and never mutates its input. When nothing
// changes, some return the same object (addEdgeIfMissing) so React can skip a render.
//
// Note: graphOps.js has an older, parallel API (addNode, removeNodeAndEdges,
// connectNodes, ...) that the app does not call; its rules differ in small ways
// (e.g. normalisation, edge replacement). These functions are the ones in use.

import { edgeId } from './graphOps.js';

// Returns `notes` without the given keys; same object if nothing was removed.
function withoutKeys(notes, keys) {
  if (!notes) return notes;
  let changed = false;
  const out = {};
  for (const k of Object.keys(notes)) {
    if (keys.has(k)) changed = true;
    else out[k] = notes[k];
  }
  return changed ? out : notes;
}

/** Move one node to a new position. */
export function moveNode(prev, nodeId, pos) {
  const { x: newX, y: newY } = pos;
  return {
    ...prev,
    nodes: prev.nodes.map(n => (n.id === nodeId ? { ...n, x: newX, y: newY } : n))
  };
}

/**
 * The node the "Add" button creates: the first free `untitledN` (id and title both
 * unused), placed at `center` rounded to whole pixels.
 */
export function makeUntitledNode(nodes, center) {
  let counter = 1, uniqueId, uniqueTitle;
  do {
    uniqueId = 'untitled' + counter;
    uniqueTitle = 'untitled' + counter;
    counter++;
  } while (nodes.some(n => n.id === uniqueId || n.title === uniqueTitle));

  const { x: centerX, y: centerY } = center;

  return {
    id: uniqueId,
    title: uniqueTitle,
    size: "regular",
    color: "gray",
    x: Math.round(centerX),
    y: Math.round(centerY),
    imageUrl: "unspecified"
  };
}

/** Append a node. */
export function appendNode(prev, newNode) {
  return { ...prev, nodes: [...prev.nodes, newNode] };
}

/** Delete nodes, their incident edges, and the notes of all of them. */
export function deleteNodes(prev, nodeIds) {
  const doomed = new Set(nodeIds);
  const filteredNodes = prev.nodes.filter(n => !doomed.has(n.id));
  const filteredEdges = [];
  prev.edges.forEach(e => {
    if (doomed.has(e.source) || doomed.has(e.target)) doomed.add(e.id);
    else filteredEdges.push(e);
  });
  // Drop notes of the deleted nodes and of their connected edges (undo restores them).
  const notes = withoutKeys(prev.notes, doomed);
  return { ...prev, nodes: filteredNodes, edges: filteredEdges, notes };
}

/** Delete edges and their notes. */
export function deleteEdges(prev, edgeIds) {
  const doomed = new Set(edgeIds);
  return {
    ...prev,
    edges: prev.edges.filter(e => !doomed.has(e.id)),
    notes: withoutKeys(prev.notes, doomed)
  };
}

/**
 * Add a forward edge source -> target unless one already exists (the reverse
 * direction counts as a different edge). Returns `prev` itself when nothing changes.
 */
export function addEdgeIfMissing(prev, sourceId, targetId) {
  const exists = prev.edges.some(e => e.source === sourceId && e.target === targetId);
  if (exists) return prev;
  const newEdge = {
    id: edgeId(sourceId, targetId),
    source: sourceId,
    target: targetId,
    direction: "forward"
  };
  return { ...prev, edges: [...prev.edges, newEdge] };
}

/** Set one edge's direction. */
export function setEdgeDirection(prev, edgeIdArg, newDirection) {
  return {
    ...prev,
    edges: prev.edges.map(e => (e.id === edgeIdArg ? { ...e, direction: newDirection } : e))
  };
}

/** Set one node's size. */
export function setNodeSize(prev, nodeId, newSize) {
  return {
    ...prev,
    nodes: prev.nodes.map(n => (n.id === nodeId ? { ...n, size: newSize } : n))
  };
}

/** Set the color of several nodes. */
export function setNodesColor(prev, nodeIds, newColor) {
  return {
    ...prev,
    nodes: prev.nodes.map(n => (nodeIds.includes(n.id) ? { ...n, color: newColor } : n))
  };
}

/** Replace all nodes (e.g. with rotated copies). */
export function replaceNodes(prev, nodes) {
  return { ...prev, nodes };
}

/** Orientation after a 90° counter-clockwise turn, in [0, 360). */
export function orientationAfterLeftTurn(orientation) {
  return (orientation - 90 + 360) % 360;
}

/** Orientation after rotating the whole map 90° clockwise, in [0, 360). */
export function orientationAfterMapRotation(orientation) {
  return ((orientation + 90) % 360 + 360) % 360;
}

/** Double-click size cycle: regular -> double -> half -> regular (unknown -> regular). */
export function nextNodeSize(size) {
  let nextSize;
  switch (size) {
    case "regular": nextSize = "double"; break;
    case "double":  nextSize = "half";    break;
    case "half":    nextSize = "regular"; break;
    default:        nextSize = "regular"; break;
  }
  return nextSize;
}

/** Double-click direction cycle: forward -> backward -> bidirectional -> forward (unknown -> forward). */
export function nextEdgeDirection(direction) {
  let nextDirection;
  switch (direction) {
    case "forward":
      nextDirection = "backward";
      break;
    case "backward":
      nextDirection = "bidirectional";
      break;
    case "bidirectional":
      nextDirection = "forward";
      break;
    default:
      nextDirection = "forward";
      break;
  }
  return nextDirection;
}
