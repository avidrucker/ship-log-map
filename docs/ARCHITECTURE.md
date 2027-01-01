# Architecture

Ship Log Map uses a **hexagonal** layout (ports and adapters) organised by
**bounded context** (domain-driven design). Dependencies point inward:

```
            ui/  (React: composition root, components, hooks)
             │
             ▼
 adapters/ ──► contexts/*/domain   ◄── shared/ is usable by every layer
 (Cytoscape,    (pure rules: no React,
  storage,       no Cytoscape, no browser
  CDN, images,   globals, no I/O)
  browser)
```

`scripts/check-architecture.mjs` enforces these rules in CI:

| Layer | May not |
|---|---|
| `src/contexts/*/domain/` | import React, Cytoscape, `adapters/` or `ui/`; use `window`, `document`, `localStorage`, `sessionStorage` or `fetch` |
| `src/adapters/` | import React or `ui/` |
| `src/shared/` | import `contexts/`, `adapters/` or `ui/` |

## Bounded contexts (`src/contexts/`)

| Context | Owns | Domain modules |
|---|---|---|
| **map** | nodes, edges, notes, ids, the map document | `graphOps.js` (create/rename/connect/delete, serialize), `mapValidation.js`, `mapNormalization.js`, `notes.js`, `rotation.js`, `defaultMap.json` |
| **exploration** | playing mode: what the reader has seen | `visitedLookup.js` |
| **search** | hashtags and query parsing | `hashtags.js` |
| **background** | underlay image placement | `bgTransform.js` |
| **camera** | zoom, pan, orientation | `framing.js` (zoom and pan that frame a node, edge or group in half the view). Debounced viewport commits stay in `ui/hooks/useCamera.js`; orientation helpers are still in `contexts/map/domain` |

## Adapters (`src/adapters/`)

| Adapter | Talks to | Modules |
|---|---|---|
| `cytoscape/` | the Cytoscape renderer | `cytoscapeAdapter.js` (elements, sync, events), `overlays.js` (note-count / unseen badges), `stylesheet.js`, `backgroundNode.js`, `appearAnimation.js`, `searchHighlighter.js`, `flags.js` |
| `storage/` | `localStorage` | `localStorageRepository.js` (map, mode, undo, UI flags), `visitedStore.js` |
| `cdn/` | network | `cdnMapLoader.js` (map JSON), `imageLoader.js` (images with fallbacks and cache) |
| `images/` | canvas / FileReader | `imageProcessing.js` (thumbnails, WebP), `grayscale.js` |
| `browser/` | URL, service worker | `queryParams.js`, `serviceWorker.js`, `serviceWorkerLogger.js` |

## UI (`src/ui/`)

`App.jsx` is the composition root: it wires adapters to the hooks and renders the
components. `state/appStateReducer.js` holds UI state (selections, modals, camera).
`hooks/` contains the React hooks, `components/` the presentational components,
`search/` and `background/` their feature UIs.

## Shared (`src/shared/`)

`debug.js` (logging), `config/features.js` (feature flags), `designTokens.js`
(sizes and timings used by both the UI and the Cytoscape stylesheet), `testAssets.js`.

## Data flow

```
JSON file / ?map= URL / localStorage
        │  (adapters: storage, cdn, browser)
        ▼
mapValidation + mapNormalization  (contexts/map/domain)
        │
        ▼
App state (ui) ──► cytoscapeAdapter ──► Cytoscape canvas
        ▲                  │
        └── hooks ◄── user events (tap, drag, keys)
```

## Testing

| Suite | What it guards | Command |
|---|---|---|
| Unit (Jest; Vitest for mutation runs) | domain rules, adapters, hooks, reducer | `pnpm test` / `pnpm test:vitest` |
| Characterization | exact output of the pure modules (`test-support/golden/`) | part of `pnpm test`; regenerate with `UPDATE_GOLDEN=1` |
| Golden flows (Playwright) | 24 end-to-end user journeys | `pnpm e2e:regression` |
| Render churn (Playwright) | no per-frame restyles while panning | `pnpm e2e:churn` |
| Mutation (Stryker) | test strength | `pnpm mutate` |

`scripts/verify-refactor.sh` runs all of the gates above except mutation testing.
Use it before opening a refactor PR.

## Moving modules

`scripts/mv-module.py <repo> <old> <new> [...]` runs `git mv` and rewrites every
relative import, so moves stay mechanical and reviewable.
