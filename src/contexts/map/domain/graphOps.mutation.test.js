// src/graph/ops.mutation.test.js
// Kills mutants that survived the original suite (see `npm run mutate`):
// removeNodeAndEdges and renameNode were only checked for node *count*, so dropping
// the edge filter, the notes filter, or the note migration all went unnoticed.
import { describe, test, expect } from '@jest/globals';
import { removeNodeAndEdges, renameNode } from './graphOps.js';

const base = () => ({
  nodes: [{ id: 'A', title: 'A' }, { id: 'B', title: 'B' }, { id: 'C', title: 'C' }],
  edges: [
    { id: 'A__B', source: 'A', target: 'B' },
    { id: 'C__A', source: 'C', target: 'A' },
    { id: 'B__C', source: 'B', target: 'C' },
  ],
  notes: { A: ['a'], B: ['b'], A__B: ['ab'], C__A: ['ca'], B__C: ['bc'] },
});

describe('removeNodeAndEdges', () => {
  test('removes exactly the node and its incident edges', () => {
    const g = removeNodeAndEdges(base(), 'A');
    expect(g.nodes.map(n => n.id)).toEqual(['B', 'C']);
    expect(g.edges.map(e => e.id)).toEqual(['B__C']);
  });
  test('control: unrelated notes are kept', () => {
    const g = removeNodeAndEdges(base(), 'A');
    expect(g.notes.B).toEqual(['b']);
    expect(g.notes.B__C).toEqual(['bc']);
  });
  test('drops notes of the node and of its incident edges', () => {
    const g = removeNodeAndEdges(base(), 'A');
    expect(Object.keys(g.notes).sort()).toEqual(['B', 'B__C']);
  });
});

describe('renameNode', () => {
  test('moves node notes and incident-edge notes to the new ids', () => {
    const g = renameNode(base(), 'A', 'Alpha');
    expect(g.nodes.find(n => n.id === 'Alpha').title).toBe('Alpha');
    expect(g.edges.map(e => e.id).sort()).toEqual(['Alpha__B', 'B__C', 'C__Alpha']);
    expect(g.notes).toEqual({ Alpha: ['a'], B: ['b'], Alpha__B: ['ab'], C__Alpha: ['ca'], B__C: ['bc'] });
  });
  test('same-id rename only changes the title and keeps everything else', () => {
    const g = renameNode(base(), 'A', 'A!'); // "A!" → id "A"
    expect(g.nodes[0]).toEqual({ id: 'A', title: 'A!' });
    expect(g.edges).toEqual(base().edges);
    expect(g.notes).toEqual(base().notes);
  });
  test('rename onto an existing title gets a unique id instead of colliding', () => {
    const g = renameNode(base(), 'A', 'B');
    expect(g.nodes.map(n => n.id)).toEqual(['B1', 'B', 'C']);
    expect(g.notes.B).toEqual(['b']);   // B's notes untouched
    expect(g.notes.B1).toEqual(['a']);  // A's notes followed it
  });
});
