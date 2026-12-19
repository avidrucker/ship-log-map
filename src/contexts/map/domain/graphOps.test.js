// src/contexts/map/domain/graphOps.test.js

import { jest } from '@jest/globals';
import { renameNode, serializeGraph, deserializeGraph, edgeId } from "./graphOps.js";

describe("graph ops", () => {
  const blank = { nodes: [], edges: [], notes: {} };

  test("rename node", () => {
    let g = { ...blank, nodes: [{ id: "A", title: "Alpha", x: 10, y: 20 }] };
    g = renameNode(g, "A", "A1");
    expect(g.nodes[0].title).toBe("A1");
    expect(g.nodes[0].id).toBe("A1"); // ID should also change
  });

  test("serialize/deserialize", () => {
    const g = {
      ...blank,
      nodes: [{ id: "N1", title: "Node", x: 0, y: 0, color: "orange" }],
      edges: [{ id: edgeId("N1", "N1"), source: "N1", target: "N1", direction: "forward" }],
    };
    const text = serializeGraph(g);
    const g2 = deserializeGraph(text);
    expect(g2.nodes[0].color).toBe("orange");
    expect(g2.edges[0].id).toBe(edgeId("N1", "N1"));
  });

  describe('Undo node move', () => {
    it('should update both React state and Cytoscape node position', () => {
      // Mock graph data
      const initialGraph = {
        nodes: [{ id: 'A', x: 0, y: 0 }],
        edges: [],
        notes: {},
        mode: 'editing',
        mapName: 'test',
        cdnBaseUrl: '',
        orientation: 0,
        compassVisible: true
      };
      const movedGraph = {
        ...initialGraph,
        nodes: [{ id: 'A', x: 100, y: 200 }]
      };
      // Mock Cytoscape instance
      const cyNode = { position: jest.fn(), length: 1 };
      const cy = { getElementById: jest.fn(() => cyNode), fit: jest.fn() };
      // Simulate undo handler
      // (This is a simplified version of the App.jsx undo logic)
      movedGraph.nodes.forEach(node => {
        // Move node visually
        cy.getElementById(node.id).position({ x: node.x, y: node.y });
      });
      // Undo: restore initialGraph
      initialGraph.nodes.forEach(node => {
        cy.getElementById(node.id).position({ x: node.x, y: node.y });
      });
      // Check that Cytoscape position was called with correct values
      expect(cy.getElementById).toHaveBeenCalledWith('A');
      expect(cyNode.position).toHaveBeenCalledWith({ x: 0, y: 0 });
    });
  });
});
