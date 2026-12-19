// src/utils/notes.js
export function getNotesForTarget(graphData, id) {
  const raw = graphData?.notes?.[id];
  return Array.isArray(raw) ? raw : (raw ? [raw] : []);
}

export function hasContent(graphData, id) {
  return getNotesForTarget(graphData, id)
    .join('\n\n')
    .trim()
    .length > 0;
}

// Memoize the notes object itself to prevent unnecessary re-renders
export const createGetNodeNotes = (notes) => (node) => {
  const nodeNotes = notes?.[node.id];
  return Array.isArray(nodeNotes) ? nodeNotes : [];
};

export const createGetEdgeNotes = (notes) => (edge) => {
  const edgeNotes = notes?.[edge.id];
  return Array.isArray(edgeNotes) ? edgeNotes : [];
};
