// src/characterization.test.js
// Golden-file characterization of pure module outputs, for the hexagonal refactor.
//
// A refactor that only MOVES code must leave every value here byte-identical.
// The golden file is regenerated only on purpose:
//   UPDATE_GOLDEN=1 pnpm test src/characterization.test.js
// and the diff of test-support/golden/characterization.json is then reviewed like code.
// (A plain JSON file instead of snapshots, so Jest and Vitest share one artifact.)
import fs from 'node:fs';
import path from 'node:path';
import { buildElementsFromDomain } from './adapters/cytoscape/cytoscapeAdapter.js';
import cytoscapeStyles from './adapters/cytoscape/stylesheet.js';
import { normalizeGraphData } from './contexts/map/domain/mapNormalization.js';
import { getNotesForTarget, hasContent } from './contexts/map/domain/notes.js';
import { makeVisitedLookup } from './contexts/exploration/domain/visitedLookup.js';
import { bgCssTransform } from './contexts/background/domain/bgTransform.js';
import { generateImageFilename, generateImagePath, getNodeImageUrl } from './adapters/images/imageProcessing.js';
import { serializeGraph, deserializeGraph } from './contexts/map/domain/graphOps.js';
import { validateRumorMap } from './contexts/map/domain/mapValidation.js';

const GOLDEN = path.resolve('test-support/golden/characterization.json');

const graph = {
  mapName: 'golden', cdnBaseUrl: 'https://cdn.example/maps', mode: 'editing', orientation: 90, compassVisible: false,
  nodes: [
    { id: 'Alpha', title: 'Alpha', x: -300, y: 0, size: 'regular', color: 'gray', imageUrl: 'alpha.png' },
    { id: 'Beta', title: 'Beta', x: 0, y: 10, size: 'double', color: 'blue' },
    { id: 'Gamma', title: 'Gamma long title that wraps', x: 300, y: 0, size: 'half', color: 'green', imageUrl: 'data:image/png;base64,AA' },
  ],
  edges: [
    { id: 'Alpha__Beta', source: 'Alpha', target: 'Beta', direction: 'forward' },
    { id: 'Beta__Gamma', source: 'Beta', target: 'Gamma', direction: 'bidirectional' },
  ],
  notes: { Alpha: ['a #tag'], Alpha__Beta: ['e'] },
  bgImage: { included: true, imageUrl: 'underlay.webp', x: 1, y: 2, scale: 80, opacity: 50, visible: true },
};

// Functions (style mappers) are recorded by source, so editing one shows up in the diff.
// Vitest (Vite SSR) rewrites imported calls as `(0,__vite_ssr_import_N__.name)(…)`; Jest
// keeps `name(…)`. Normalize so both runners compare function sources the same way.
const fnSource = (f) => f.toString().replace(/\(0,\s*__vite_ssr_import_\d+__\.(\w+)\)/g, '$1');
const replacer = (_k, v) => (typeof v === 'function' ? `[fn] ${fnSource(v)}` : v);
const plain = (v) => JSON.parse(JSON.stringify(v, replacer));

function compute() {
  const vis = makeVisitedLookup({ nodes: graph.nodes, edges: graph.edges, visited: { nodes: new Set(['Alpha']), edges: new Set() } });
  return plain({
    elementsEditing: buildElementsFromDomain(graph, { mode: 'editing' }),
    elementsPlaying: buildElementsFromDomain(graph, { mode: 'playing' }),
    stylesheet: cytoscapeStyles,
    normalized: normalizeGraphData({ nodes: [{ id: 'n' }], edges: [{ source: 'n', target: 'n' }] }),
    // Key kept from when hydrateCoordsIfMissing ran here: removing it left the value unchanged.
    hydrated: normalizeGraphData({ nodes: [{ id: 'untitled1', title: 'x' }], edges: [] }),
    notes: [getNotesForTarget(graph, 'Alpha'), getNotesForTarget(graph, 'nope'), hasContent(graph, 'Alpha'), hasContent(graph, 'Beta')],
    visited: ['Alpha', 'Beta', 'Alpha__Beta'].map(id => [id, typeof vis === 'function' ? vis(id) : (vis.isVisited?.(id) ?? vis[id])]),
    bgTransform: bgCssTransform({ panX: 10, panY: -5, zoom: 2, tx: 3, ty: 4, s: 1.5 }),
    images: [generateImageFilename('Alpha', 'abc', 'png'), generateImageFilename('Alpha', 'abc', 'webp', 'thumbnail'),
      generateImagePath('golden', 'f.png'), getNodeImageUrl('Alpha', 'alpha.png'), getNodeImageUrl('Alpha', '')],
    serialized: JSON.parse(serializeGraph(graph)),
    deserialized: deserializeGraph(serializeGraph(graph)),
    validation: [validateRumorMap(graph), validateRumorMap({ nodes: [{ id: 'x', title: 'x', x: 0, y: 0, size: 'huge' }], edges: [] })],
  });
}

// Coverage runs (Istanbul) rewrite function source with counters such as `cov_abc().s[1]++`,
// so recorded function sources can't match the golden file there. In that case only the
// function bodies are masked (on both sides); every other value is still compared.
// Normal runs (and CI) compare function sources in full.
const INSTRUMENTED = /\bcov_\w+\(\)/;
const maskFns = (v) => JSON.parse(JSON.stringify(v), (_k, x) => (typeof x === 'string' && x.startsWith('[fn] ') ? '[fn]' : x));

test('pure module outputs match the golden file', () => {
  let actual = compute();
  const instrumented = INSTRUMENTED.test(JSON.stringify(actual));
  if (process.env.UPDATE_GOLDEN) {
    if (instrumented) throw new Error('UPDATE_GOLDEN under coverage would save instrumented source; run without --coverage');
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, JSON.stringify(actual, null, 2) + '\n');
  }
  let golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  if (instrumented) { actual = maskFns(actual); golden = maskFns(golden); }
  for (const key of Object.keys(golden)) {
    expect({ [key]: actual[key] }).toEqual({ [key]: golden[key] }); // per-key for readable diffs
  }
  expect(Object.keys(actual).sort()).toEqual(Object.keys(golden).sort());
});
