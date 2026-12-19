#!/usr/bin/env python3
"""Split src/adapters/cytoscape/cytoscapeAdapter.js into single-responsibility modules.

Function bodies are copied byte-for-byte. The only code edits:
  - `currentActiveCy` (a reassigned module `let`) becomes getActiveCy()/setActiveCy()
    in adapterState.js, because importers cannot reassign an imported binding.
  - each new module gets exactly the imports it uses (computed from the original import
    block); cytoscapeAdapter.js becomes a facade that re-exports the same public API.
"""
import re, sys, os

ROOT = sys.argv[1]
SRC = os.path.join(ROOT, 'src/adapters/cytoscape/cytoscapeAdapter.js')
lines = open(SRC, encoding='utf8').read().split('\n')
text = '\n'.join(lines)

def find(pattern):
    for i, l in enumerate(lines):
        if re.match(pattern, l):
            return i
    raise SystemExit(f'not found: {pattern}')

def comment_start(i):
    """Walk back from a declaration over its contiguous comment block."""
    j = i
    while j > 0 and re.match(r'\s*(//|/\*\*|\*|\*/)', lines[j - 1]):
        j -= 1
    return j

# --- original import block -> name -> import-line template
header_end = find(r'^// Track pending image loads')
import_src = '\n'.join(lines[:header_end])
imports = []  # (local_name, statement_builder)
for m in re.finditer(r'import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["\']([^"\']+)["\'];?', import_src):
    default, named, spec = m.group(1), m.group(2), m.group(3)
    if default:
        imports.append((default, ('default', default, spec)))
    if named:
        for part in named.split(','):
            part = part.strip()
            if not part:
                continue
            orig, _, alias = part.partition(' as ')
            local = (alias or orig).strip()
            imports.append((local, ('named', part, spec)))

# --- segments (start at the comment block above each declaration)
idx = {
    'state': find(r'^// Track pending image loads'),
    'updateOverlays': comment_start(find(r'^export function updateOverlays')),
    'build': comment_start(find(r'^export function buildElementsFromDomain')),
    'mount': comment_start(find(r'^export async function mountCy')),
    'sync': comment_start(find(r'^function sortedArraysEqual')),
    'events': comment_start(find(r'^export function wireEvents')),
    'images': comment_start(find(r'^export const clearGrayscaleCache')),
    'debug': comment_start(find(r'^export function debugPrintEntireGraph')),
}
order = ['state', 'updateOverlays', 'build', 'mount', 'sync', 'events', 'images', 'debug']
bounds = {k: (idx[k], idx[order[i + 1]] if i + 1 < len(order) else len(lines)) for i, k in enumerate(order)}
seg = {k: '\n'.join(lines[a:b]).rstrip() + '\n' for k, (a, b) in bounds.items()}

# --- currentActiveCy -> accessor calls (only edit to function bodies)
def rewrite_active(s):
    s = re.sub(r'(?<!//// )\bcurrentActiveCy\s*=\s*([^;=][^;]*);', r'setActiveCy(\1);', s)
    s = re.sub(r'(?<!//// )\bcurrentActiveCy\b(?!\s*=[^=])', 'getActiveCy()', s)
    return s

MODULES = {
    'overlaySync.js': ('updateOverlays', 'Applies notes / visited state to the overlay badges (note counts, unseen "!").'),
    'elements.js': ('build', 'Builds Cytoscape element JSON from the domain graph (nodes, entries, edges, images).'),
    'mount.js': ('mount', 'Creates and mounts the Cytoscape instance; applies queued image updates.'),
    'sync.js': ('sync', 'Diffs the domain graph against the live instance and applies the changes.'),
    'events.js': ('events', 'Wires Cytoscape pointer/selection/drag events to app callbacks.'),
    'nodeImages.js': ('images', 'Grayscale cache controls and forced per-node image refresh.'),
    'debugDump.js': ('debug', 'Debug helper: prints the whole live graph.'),
}
LOCAL_EXPORTS = {  # symbols defined in sibling modules after the split
    'updateOverlays': './overlaySync.js',
    'buildElementsFromDomain': './elements.js',
    'syncElements': './sync.js',
}

def imports_for(body, self_name):
    out, seen = [], set()
    by_spec = {}
    for local, (kind, part, spec) in imports:
        if re.search(r'\b' + re.escape(local) + r'\b', body):
            if kind == 'default':
                out.append(f'import {part} from "{spec}";')
            else:
                by_spec.setdefault(spec, []).append(part)
    for spec, parts in by_spec.items():
        out.append(f'import {{ {", ".join(parts)} }} from "{spec}";')
    for sym, mod in LOCAL_EXPORTS.items():
        if mod != './' + self_name and re.search(r'\b' + sym + r'\s*\(', body) and not re.search(r'function ' + sym + r'\b', body):
            out.append(f'import {{ {sym} }} from "{mod}";')
    state = [n for n in ('pendingImageLoads', 'pendingNodeImageUpdates', 'getActiveCy', 'setActiveCy') if re.search(r'\b' + n + r'\b', body)]
    if state:
        out.append(f'import {{ {", ".join(state)} }} from "./adapterState.js";')
    return out

# relative specs were written relative to cytoscapeAdapter.js; new modules live in the same folder.
for name, (key, purpose) in MODULES.items():
    body = rewrite_active(seg[key])
    head = [f'// src/adapters/cytoscape/{name}', f'// {purpose}', '// (Split verbatim out of cytoscapeAdapter.js; see that file for the adapter overview.)', '']
    content = '\n'.join(head + imports_for(body, name) + ['', body])
    open(os.path.join(ROOT, 'src/adapters/cytoscape', name), 'w', encoding='utf8').write(content)

state_body = seg['state'].replace('let currentActiveCy = null;', 'let currentActiveCy = null;\nexport const getActiveCy = () => currentActiveCy;\nexport function setActiveCy(cy) { currentActiveCy = cy; }')
state_body = state_body.replace('const pendingImageLoads', 'export const pendingImageLoads').replace('const pendingNodeImageUpdates', 'export const pendingNodeImageUpdates')
open(os.path.join(ROOT, 'src/adapters/cytoscape/adapterState.js'), 'w', encoding='utf8').write(
    '// src/adapters/cytoscape/adapterState.js\n// Module-level state shared by the Cytoscape adapter modules.\n\n' + state_body)

# facade: original header comment + re-exports of the same public API
doc_end = find(r'^import ')
facade = '\n'.join(lines[:doc_end]).replace('// src/graph/cyAdapter.js', '// src/adapters/cytoscape/cytoscapeAdapter.js') + '''
// Public API of the Cytoscape adapter. Implementation is split by responsibility:
//   elements.js    domain graph -> Cytoscape element JSON
//   mount.js       create/mount the instance
//   sync.js        apply domain changes to a live instance
//   events.js      Cytoscape events -> app callbacks
//   overlaySync.js note-count / unseen badges
//   nodeImages.js  grayscale cache + forced node image refresh
//   debugDump.js   debug printing
//   adapterState.js shared module state
export { updateOverlays } from './overlaySync.js';
export { buildElementsFromDomain } from './elements.js';
export { mountCy } from './mount.js';
export { syncElements } from './sync.js';
export { wireEvents } from './events.js';
export { clearGrayscaleCache, hasPendingGrayscaleConversions, updateCompletedGrayscaleImages, forceNodeImageUpdate } from './nodeImages.js';
export { debugPrintEntireGraph } from './debugDump.js';
'''
open(SRC, 'w', encoding='utf8').write(facade)
print('split into:', ', '.join(['adapterState.js'] + list(MODULES)))
