// src/adapters/cytoscape/byId.test.js
import { describe, test, expect } from '@jest/globals';
import cytoscape from 'cytoscape';
import { elementById, elementsByIds } from './byId.js';
import { applySearchSelection } from './searchHighlighter.js';

// Ids that are not plain selector syntax: digits first, non-ASCII, quotes, comma,
// space, colon, brackets, backslash, '#', '.', '__'.
const ODD = ['1st_Floor', '123', 'Ünïcode', "it's", 'say"hi"', 'a,b', 'a b', 'a:b', 'a[1]', 'a\\b', 'a#b', 'a.b', 'a__b'];

function makeCy() {
  const nodes = ['plain', ...ODD].map(id => ({ group: 'nodes', data: { id } }));
  const edges = [{ group: 'edges', data: { id: 'plain__1st_Floor', source: 'plain', target: '1st_Floor' } }];
  return cytoscape({ headless: true, elements: [...nodes, ...edges] });
}

describe('elementById / elementsByIds', () => {
  test.each(ODD)('elementById finds exactly the element with id %p', (id) => {
    const el = elementById(makeCy(), id);
    expect(el.length).toBe(1);
    expect(el.id()).toBe(id);
  });

  test('elementsByIds returns exactly the listed elements and skips unknown ids', () => {
    const cy = makeCy();
    const got = elementsByIds(cy, ['1st_Floor', 'a,b', 'nope', 'plain__1st_Floor']);
    expect(got.map(e => e.id()).sort()).toEqual(['1st_Floor', 'a,b', 'plain__1st_Floor']);
  });

  test('control: an unknown id gives an empty collection', () => {
    expect(elementById(makeCy(), 'missing').empty()).toBe(true);
    expect(elementsByIds(makeCy(), []).empty()).toBe(true);
  });
});

describe('applySearchSelection with odd ids', () => {
  test('selects and highlights exactly the given nodes and edges', () => {
    const cy = makeCy();
    applySearchSelection({ cy, nodeIds: ['1st_Floor', 'Ünïcode', 'a,b'], edgeIds: ['plain__1st_Floor'] });
    expect(cy.$('.search-glow').map(e => e.id()).sort()).toEqual(['1st_Floor', 'a,b', 'plain__1st_Floor', 'Ünïcode'].sort());
    expect(cy.$(':selected').length).toBe(4);
  });

  test('control: a node id passed as an edge id is not selected (nodes and edges stay separate)', () => {
    const cy = makeCy();
    applySearchSelection({ cy, nodeIds: [], edgeIds: ['plain'] });
    expect(cy.$('.search-glow').length).toBe(0);
  });
});
