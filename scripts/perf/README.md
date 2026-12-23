# Performance report

`frame-report.mjs` measures frame times of a production build on real maps from
[avidrucker/img-test-1](https://github.com/avidrucker/img-test-1). It is **report only**:
it never fails because something is slow. It fails only if a map doesn't load (it waits
for the map's exact node ids, because the app silently falls back to the saved or default
map) or the page throws an error.

## On GitHub
Actions → **Perf report** → Run workflow. Inputs:
- **maps:** comma-separated map files in img-test-1.
- **runs:** runs per scenario.
- **only:** a subset of scenarios.

The table appears in the run summary, and `perf-report.md` / `perf-report.json` are
uploaded as the `perf-report` artifact.

## Locally
```sh
git clone https://github.com/avidrucker/img-test-1 ../img-test-1
pnpm build:github
node scripts/perf/frame-report.mjs --build dist --maps-dir ../img-test-1 \
  --maps "Gaia Yoga/gaia_yoga.json" --runs 2 --out perf-report
```
Set `CHROME_PATH=/usr/bin/google-chrome` to use an installed Chrome instead of
Playwright's Chromium.

## Scenarios
| Name | What it does |
|---|---|
| `pan` / `panClose` | drag the background in a circle, at fit / zoomed in |
| `zoom` | 40 wheel steps in, 40 out |
| `drag` / `dragClose` | drag the node nearest the centre in a figure-eight (editing mode) |
| `resize` | 4 human-paced double-clicks on the centre node (size cycle) |
| `viewNotes` | playing mode: click three nodes, then the background |

**First load** records:
- the time until the requested map's nodes are all present;
- long main-thread tasks (> 50 ms) up to 4 s after that.

## Reading the numbers
- **Frames over budget:** the share of animation frames longer than 20 ms (16.7 ms × 1.2).
- **Render p95:** the 95th percentile of CPU time inside Cytoscape's `render()`.
- **Variation:** shared CI runners vary between runs, so compare large jumps against earlier reports rather than single numbers.
