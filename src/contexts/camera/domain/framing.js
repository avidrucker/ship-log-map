// src/contexts/camera/domain/framing.js
//
// Camera framing: which zoom and pan put a selection in the top or bottom half of the
// view. Pure arithmetic on plain numbers; the caller reads sizes and boxes from the
// renderer and applies the result. Moved unchanged from useCytoscapeInstance's
// fitToSelection (issue 66); the arithmetic and its order are the previous code's.

/** Whether one element gets "close" framing (sized by its own rules) rather than a fit of its box. */
export function usesCloseFraming(zoomLevel, elementCount) {
  return zoomLevel === 'close' && elementCount === 1;
}

// Base node size in pixels at zoom 1 (approximate), and the share of the target area
// the node should fill. Unknown sizes use the regular numbers.
function nodeSizing(size) {
  switch (size) {
    case 'half':    return { baseNodeSize: 120, zoomMultiplier: 0.7 };
    case 'regular': return { baseNodeSize: 175, zoomMultiplier: 0.7 };
    case 'double':  return { baseNodeSize: 340, zoomMultiplier: 0.7 };
    default:        return { baseNodeSize: 175, zoomMultiplier: 0.7 };
  }
}

/**
 * Zoom and pan that frame a subject in half of the view.
 *
 * @param {object} args
 * @param {{width:number, height:number}} args.container  view size in pixels
 * @param {object} args.subject  exactly one of:
 *   { node: { position: {x,y}, size } }  one node, close framing
 *   { edge: { x1, y1, w, h } }           one edge's bounding box, close framing
 *   { group: { x1, y1, w, h } }          bounding box of the elements to fit
 * @param {number} args.currentZoom  the renderer's zoom now (used by group framing)
 * @param {number} [args.padding=50]
 * @param {'top'|'bottom'} [args.targetHalf='top']
 * @returns {{zoom:number, pan:{x:number, y:number}}}
 */
export function frameSubject({ container, subject, currentZoom, padding = 50, targetHalf = 'top' }) {
  const containerWidth = container.width;
  const containerHeight = container.height;

  const targetHeight = containerHeight / 2;
  const targetY = targetHalf === 'top' ? 0 : containerHeight / 2;
  const targetCenterX = containerWidth / 2;
  const targetCenterY = targetY + (targetHeight / 2);

  let targetZoom;
  let center;

  if (subject.node) {
    const { baseNodeSize, zoomMultiplier } = nodeSizing(subject.node.size || 'regular');
    const desiredNodeSize = Math.min(targetHeight * zoomMultiplier, containerWidth * zoomMultiplier);
    targetZoom = desiredNodeSize / baseNodeSize;
    center = { x: subject.node.position.x, y: subject.node.position.y };
  } else if (subject.edge) {
    const bb = subject.edge;
    const elementWidth = Math.max(bb.w, 100); // minimum width for edge visibility
    const elementHeight = Math.max(bb.h, 100); // minimum height for edge visibility
    const availableWidth = containerWidth - (2 * padding);
    const availableHeight = targetHeight - (2 * padding);
    const zoomX = availableWidth / elementWidth;
    const zoomY = availableHeight / elementHeight;
    targetZoom = Math.min(zoomX, zoomY, 3.0); // cap at 3x zoom for edges
    center = { x: bb.x1 + (bb.w / 2), y: bb.y1 + (bb.h / 2) };
  } else {
    const bb = subject.group;
    const elementWidth = bb.w;
    const elementHeight = bb.h;
    const availableWidth = containerWidth - (2 * padding);
    const availableHeight = targetHeight - (2 * padding);
    const zoomX = availableWidth / elementWidth;
    const zoomY = availableHeight / elementHeight;
    // Multiplies by the current zoom, as the previous code did (questioned in issue 67).
    targetZoom = Math.min(zoomX, zoomY) * currentZoom;
    center = { x: bb.x1 + (elementWidth / 2), y: bb.y1 + (elementHeight / 2) };
  }

  return {
    zoom: targetZoom,
    pan: {
      x: targetCenterX - (center.x * targetZoom),
      y: targetCenterY - (center.y * targetZoom),
    },
  };
}
