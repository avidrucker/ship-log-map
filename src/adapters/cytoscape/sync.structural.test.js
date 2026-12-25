// src/adapters/cytoscape/sync.structural.test.js
// What syncElements does when nodes or edges are added or removed ("structural" sync).
// Characterization: these pin the behaviour users rely on (camera, positions,
// background, draggability, entry children, new-node animation flags, overlays) so
// the sync can be made incremental (GitHub #41) without changing it.
import { describe, test, expect, jest, afterEach } from '@jest/globals';
import cytoscape from 'cytoscape';
import { buildElementsFromDomain, syncElements, updateOverlays } from './cytoscapeAdapter.js';
import { ensureBgNode } from './backgroundNode.js';
import { TEST_ICON_SVG } from '../../shared/testAssets.js';

const node = (id, x, extra = {}) => ({ id, title: id, x, y: 0, size: 'regular', color: 'gray', imageUrl: TEST_ICON_SVG, ...extra });
const BASE = {
  mapName: 't', cdnBaseUrl: '', notes: {},
  nodes: [node('A', 0), node('B', 300)],
  edges: [{ id: 'A__B', source: 'A', target: 'B', direction: 'forward' }],
};
const withC = (g = BASE) => ({ ...g, nodes: [...g.nodes, node('C', 600)], edges: [...g.edges, { id: 'B__C', source: 'B', target: 'C', direction: 'forward' }] });
const withoutB = (g = BASE) => ({ ...g, nodes: g.nodes.filter(n => n.id !== 'B'), edges: [] });

function mount(graph = BASE, mode = 'editing') {
  const cy = cytoscape({ headless: true, styleEnabled: true, layout: { name: 'preset' }, elements: buildElementsFromDomain(graph, { mode }) });
  return cy;
}
const domainIds = (cy) => ({
  nodes: cy.nodes('.entry-parent').map(n => n.id()).sort(),
  entries: cy.nodes('.entry').map(n => `${n.id()}<${n.parent().id()}>`).sort(),
  edges: cy.edges().map(e => `${e.id()}:${e.source().id()}->${e.target().id()}`).sort(),
});

afterEach(() => { jest.useRealTimers(); });

describe('syncElements, structural change (characterization)', () => {
  test('adding a node and an edge renders exactly the new graph', () => {
    const cy = mount();
    syncElements(cy, withC(), { mode: 'editing' });
    expect(domainIds(cy)).toEqual({
      nodes: ['A', 'B', 'C'],
      entries: ['A__entry<A>', 'B__entry<B>', 'C__entry<C>'],
      edges: ['A__B:A->B', 'B__C:B->C'],
    });
  });

  test('removing a node removes its entry and its edges', () => {
    const cy = mount();
    syncElements(cy, withoutB(), { mode: 'editing' });
    expect(domainIds(cy)).toEqual({ nodes: ['A'], entries: ['A__entry<A>'], edges: [] });
  });

  test('keeps the camera (zoom and pan)', () => {
    const cy = mount();
    cy.zoom(1.7); cy.pan({ x: 123, y: -45 });
    syncElements(cy, withC(), { mode: 'editing' });
    expect(cy.zoom()).toBeCloseTo(1.7);
    expect(cy.pan()).toEqual({ x: 123, y: -45 });
  });

  test('existing nodes keep their on-screen position; the new node gets its domain position', () => {
    const cy = mount();
    cy.getElementById('A').position({ x: 500, y: 222 }); // e.g. mid-drag, not yet in the domain
    syncElements(cy, withC(), { mode: 'editing' });
    expect(cy.getElementById('A').position()).toEqual({ x: 500, y: 222 });
    expect(cy.getElementById('B').position()).toEqual({ x: 300, y: 0 });
    expect(cy.getElementById('C').position()).toEqual({ x: 600, y: 0 });
  });

  test('data changes that arrive with a structural change are applied', () => {
    const cy = mount();
    const g = withC({ ...BASE, nodes: BASE.nodes.map(n => (n.id === 'A' ? { ...n, color: 'red', title: 'A!' } : n)) });
    syncElements(cy, g, { mode: 'editing' });
    expect(cy.getElementById('A').data('color')).toBe('red');
    expect(cy.getElementById('A__entry').data('label')).toBe('A!');
  });

  test('a new node\'s entry is marked as new, then unmarked (50 ms, then 600 ms)', () => {
    jest.useFakeTimers();
    const cy = mount();
    syncElements(cy, withC(), { mode: 'editing' });
    const entry = () => cy.getElementById('C__entry');
    expect(entry().hasClass('node-entering')).toBe(true);
    expect(entry().data('isNewlyCreated')).toBe(true);
    expect(cy.getElementById('A__entry').hasClass('node-entering')).toBe(false);
    expect(cy.getElementById('A__entry').data('isNewlyCreated')).toBeFalsy();
    jest.advanceTimersByTime(60);
    expect(entry().hasClass('node-entering')).toBe(false);
    expect(entry().data('isNewlyCreated')).toBe(true);
    jest.advanceTimersByTime(650);
    expect(entry().data('isNewlyCreated')).toBeFalsy();
  });

  test('the background node survives with its data, position and opacity', () => {
    const cy = mount();
    ensureBgNode(cy, { imageUrl: TEST_ICON_SVG, visible: true, opacity: 40, calibration: { tx: 10, ty: 20, s: 1 } });
    const bg = () => cy.getElementById('__background_image_node__');
    const before = { data: { ...bg().data() }, pos: { ...bg().position() }, opacity: bg().style('opacity') };
    syncElements(cy, withC(), { mode: 'editing' });
    expect(bg().nonempty()).toBe(true);
    expect({ data: { ...bg().data() }, pos: { ...bg().position() }, opacity: bg().style('opacity') }).toEqual(before);
  });

  test.each(['editing', 'playing'])('draggability in %s mode: parents only in editing, never entries', (mode) => {
    const cy = mount(BASE, mode);
    syncElements(cy, withC(), { mode });
    for (const id of ['A', 'B', 'C']) expect(cy.getElementById(id).grabbable()).toBe(mode === 'editing');
    for (const id of ['A__entry', 'B__entry', 'C__entry']) expect(cy.getElementById(id).grabbable()).toBe(false);
  });

  test('switching mode on a sync updates draggability (editing → playing → editing)', () => {
    const cy = mount(BASE, 'editing');
    syncElements(cy, BASE, { mode: 'playing' });
    expect(['A', 'B'].map(id => cy.getElementById(id).grabbable())).toEqual([false, false]);
    syncElements(cy, BASE, { mode: 'editing' });
    expect(['A', 'B'].map(id => cy.getElementById(id).grabbable())).toEqual([true, true]);
    expect(cy.getElementById('A__entry').grabbable()).toBe(false);
  });

  test('a parent that lost its entry child gets one back', () => {
    const cy = mount();
    cy.getElementById('B__entry').remove();
    syncElements(cy, withC(), { mode: 'editing' });
    expect(cy.getElementById('B__entry').nonempty()).toBe(true);
    expect(cy.getElementById('B__entry').parent().id()).toBe('B');
  });

  test('note badges are right after a structural sync and an overlay refresh', () => {
    const cy = mount();
    const notes = { A: ['a1', 'a2'], C: ['c1'], B__C: ['e1'] };
    updateOverlays(cy, notes, true, { nodes: new Set(), edges: new Set() }, 'editing');
    syncElements(cy, withC(), { mode: 'editing' });
    updateOverlays(cy, notes, true, { nodes: new Set(), edges: new Set() }, 'editing');
    const badges = cy.nodes().filter(n => n.data('__overlay')).map(n => n.id()).sort();
    expect(badges).toEqual(expect.arrayContaining(['A__nodeNoteCount', 'C__nodeNoteCount']));
    expect(badges.some(id => id.startsWith('B__C'))).toBe(true);
    expect(badges.some(id => id.startsWith('B__node'))).toBe(false);
  });

  test('a structural sync followed by the same graph again is a no-op (no removals)', () => {
    const cy = mount();
    syncElements(cy, withC(), { mode: 'editing' });
    const removed = []; cy.on('remove', e => removed.push(e.target.id()));
    syncElements(cy, withC(), { mode: 'editing' });
    expect(removed).toEqual([]);
  });
});

// GitHub #41: a structural sync used to remove every element and add them all back,
// which fired an 'add'/'remove' event per element (each re-running the overlay refresh)
// and froze the UI (576 ms per "Add New Node" on Gaia Yoga). Only changed elements
// may be touched.
describe('syncElements, structural change touches only what changed', () => {
  function track(cy) {
    const ev = { add: [], remove: [] };
    cy.on('add', e => ev.add.push(e.target.id()));
    cy.on('remove', e => ev.remove.push(e.target.id()));
    return ev;
  }

  test('adding a node keeps every unchanged element as the same object', () => {
    const cy = mount();
    updateOverlays(cy, { A: ['a1'] }, true, { nodes: new Set(), edges: new Set() }, 'editing');
    const keep = ['A', 'A__entry', 'B', 'B__entry', 'A__B', 'A__nodeNoteCount'];
    const before = Object.fromEntries(keep.map(id => [id, cy.getElementById(id)[0]]));
    expect(Object.values(before).every(Boolean)).toBe(true); // precondition: all exist
    syncElements(cy, withC(), { mode: 'editing' });
    // compare identities as booleans: a failing toBe on Cytoscape elements prints them in full
    const same = Object.fromEntries(keep.map(id => [id, cy.getElementById(id)[0] === before[id]]));
    expect(same).toEqual(Object.fromEntries(keep.map(id => [id, true])));
  });

  test('adding a node fires add events only for the new elements, and no removes', () => {
    const cy = mount();
    const ev = track(cy);
    syncElements(cy, withC(), { mode: 'editing' });
    expect(ev.remove).toEqual([]);
    expect([...ev.add].sort()).toEqual(['B__C', 'C', 'C__entry']);
  });

  test('removing a node removes only it, its entry and its edges', () => {
    const cy = mount();
    const a = cy.getElementById('A')[0];
    const ev = track(cy);
    syncElements(cy, withoutB(), { mode: 'editing' });
    expect([...ev.remove].sort()).toEqual(['A__B', 'B', 'B__entry']);
    expect(ev.add).toEqual([]);
    expect(cy.getElementById('A')[0] === a).toBe(true);
  });

  test('adding a node writes no data to unchanged elements', () => {
    const cy = mount();
    const writes = []; cy.on('data', e => writes.push(e.target.id()));
    syncElements(cy, withC(), { mode: 'editing' });
    expect(writes.filter(id => ['A', 'A__entry', 'B', 'B__entry', 'A__B'].includes(id))).toEqual([]);
  });

  test('badges of a removed node and of its removed edges go; other badges stay', () => {
    const cy = mount();
    const notes = { A: ['a1'], B: ['b1'], A__B: ['e1'] };
    updateOverlays(cy, notes, true, { nodes: new Set(), edges: new Set() }, 'editing');
    const badges = () => cy.nodes().filter(n => n.data('__overlay')).map(n => n.id()).sort();
    expect(badges().length).toBe(3); // precondition: A, B and edge badges exist
    const aBadge = cy.getElementById('A__nodeNoteCount')[0];
    syncElements(cy, withoutB(), { mode: 'editing' });
    expect(badges()).toEqual(['A__nodeNoteCount']);
    expect(cy.getElementById('A__nodeNoteCount')[0] === aBadge).toBe(true);
  });

  test('control: a no-op sync adds and removes nothing', () => {
    const cy = mount();
    const ev = track(cy);
    syncElements(cy, BASE, { mode: 'editing' });
    expect(ev).toEqual({ add: [], remove: [] });
  });
});
