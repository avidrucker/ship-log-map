// src/utils/mapHelpers.js

/**
 * Map data normalization
 */

// Ensure every node has size/color/x/y; every edge has id & direction
export function normalizeGraphData(data) {
  if (!data) return { nodes: [], edges: [], notes: {} };
  
  const normalizedNodes = (data.nodes || []).map(node => ({
    id: node.id,
    title: node.title || node.label || '',
    x: typeof node.x === 'number' ? node.x : 0,
    y: typeof node.y === 'number' ? node.y : 0,
    size: node.size || 'regular',
    color: node.color || 'gray',
    imageUrl: node.imageUrl || 'unspecified'
  }));

  const normalizedEdges = (data.edges || []).map(edge => ({
    id: edge.id || `${edge.source}__${edge.target}`,
    source: edge.source,
    target: edge.target,
    direction: edge.direction || 'forward'
  }));

  return {
    nodes: normalizedNodes,
    edges: normalizedEdges,
    notes: data.notes || {},
    mode: data.mode || 'editing',
    mapName: data.mapName || 'default_map',
    cdnBaseUrl: data.cdnBaseUrl || '',
    orientation: data.orientation || 0,
    compassVisible: data.compassVisible !== false,
    bgImage: data.bgImage || {
      imageUrl: "",
      x: 0,
      y: 0,
      scale: 100,
      opacity: 100,
      visible: false,
      included: false
    }
  };
}
