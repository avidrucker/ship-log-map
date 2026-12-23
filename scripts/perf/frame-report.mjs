#!/usr/bin/env node
// scripts/perf/frame-report.mjs
// Frame-time report for ship-log-map on real test maps. REPORT ONLY: it never fails
// because something is slow; it fails only if the app can't be measured (a map
// doesn't load, or the page throws).
//
// It serves a production build at http://localhost:<port>/ship-log-map/, answers
// requests to https://avidrucker.github.io/img-test-1/* from a local copy of the
// avidrucker/img-test-1 repo, loads each map with ?map=, and measures scripted
// interactions:
//   pan, panClose (zoomed in), zoom (wheel), drag, dragClose, resize (double-click
//   at human pace), viewNotes (playing mode: open three nodes' notes)
// plus first load: time until the graph is ready, and long main-thread tasks.
//
// Per scenario it records rAF frame intervals and the CPU time of each Cytoscape
// render() call. "over budget" = share of frames longer than 20 ms (16.7 ms × 1.2).
//
// Usage:
//   pnpm build:github
//   node scripts/perf/frame-report.mjs --build dist --maps-dir ../img-test-1 \
//     [--maps "Gaia Yoga/gaia_yoga.json,Outer Wilds/outer_wilds.json"] [--runs 2] \
//     [--only pan,zoom] [--out perf-report]
// Writes <out>.json and <out>.md. Set CHROME_PATH to use an installed Chrome instead
// of Playwright's Chromium.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return acc;
}, []));
const BUILD = path.resolve(args.build || 'dist');
const DATA = path.resolve(args['maps-dir'] || '../img-test-1');
const MAPS = (args.maps || 'Gaia Yoga/gaia_yoga.json').split(',').map(s => s.trim()).filter(Boolean);
const RUNS = Number(args.runs || 2);
const ONLY = args.only ? args.only.split(',') : null;
const OUT = args.out || 'perf-report';
const PORT = Number(args.port || 5180);
const CDN = 'https://avidrucker.github.io/img-test-1';

for (const [what, p] of [['build', path.join(BUILD, 'index.html')], ['maps', DATA]]) {
  if (!fs.existsSync(p)) { console.error(`Missing ${what}: ${p}`); process.exit(2); }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!p.startsWith('/ship-log-map')) { res.writeHead(404); return res.end(); }
  p = p.replace(/^\/ship-log-map\/?/, '');
  let f = path.join(BUILD, p || 'index.html');
  if (!f.startsWith(BUILD) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(BUILD, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

// ---------- page setup ----------
// The app falls back to its saved or default map when a ?map= URL fails, so "a graph
// appeared" doesn't prove the requested map loaded: wait for its exact node ids.
function expectedNodeIds(mapPath) {
  const f = path.join(DATA, mapPath);
  if (!f.startsWith(DATA) || !fs.existsSync(f)) throw new Error(`map file not found: ${f}`);
  return JSON.parse(fs.readFileSync(f, 'utf8')).nodes.map(n => n.id).sort();
}

async function openMap(browser, mapPath, query) {
  const expected = expectedNodeIds(mapPath);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route(`${CDN}/**`, route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/img-test-1\//, '');
    const f = path.join(DATA, rel);
    if (!f.startsWith(DATA) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'access-control-allow-origin': '*' } });
  });
  await page.addInitScript(() => {
    window.__longTasks = [];
    try { new PerformanceObserver(l => l.getEntries().forEach(e => window.__longTasks.push(e.duration))).observe({ type: 'longtask', buffered: true }); } catch { /* unsupported */ }
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const url = `${CDN}/${mapPath.split('/').map(encodeURIComponent).join('/')}`;
  const t0 = Date.now();
  await page.goto(`http://localhost:${PORT}/ship-log-map/?map=${encodeURIComponent(url)}${query}`);
  try {
    await page.waitForFunction((want) => {
      const cy = document.getElementById('cy')?._cy;
      if (!cy || cy.destroyed()) return false;
      const ids = cy.nodes('.entry-parent').filter(n => !n.data('__warmup')).map(n => n.id()).sort();
      return ids.length === want.length && ids.every((id, i) => id === want[i]);
    }, expected, { timeout: 60000 });
  } catch (e) {
    await ctx.close();
    throw new Error(`the requested map's ${expected.length} nodes never appeared`);
  }
  const readyMs = Date.now() - t0;
  await page.waitForTimeout(4000); // images, fit animation, resize warm-up
  const load = await page.evaluate(() => ({
    nodes: document.getElementById('cy')._cy.nodes('.entry-parent').length,
    longTasks: window.__longTasks.length,
    longTaskMs: Math.round(window.__longTasks.reduce((a, b) => a + b, 0)),
  }));
  await page.evaluate(() => {
    const cy = document.getElementById('cy')._cy;
    const r = cy.renderer();
    window.__perf = { render: [], frames: [], on: false };
    const orig = r.render;
    r.render = function (...a) {
      const t = performance.now();
      const out = orig.apply(this, a);
      if (window.__perf.on) window.__perf.render.push(performance.now() - t);
      return out;
    };
    let last = 0;
    const tick = (ts) => { if (window.__perf.on && last) window.__perf.frames.push(ts - last); last = ts; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  return { ctx, page, errors, load: { readyMs, ...load } };
}

async function measure(page, fn) {
  await page.evaluate(() => { window.__perf.render = []; window.__perf.frames = []; window.__perf.on = true; });
  await fn();
  await page.waitForTimeout(150);
  return page.evaluate(() => { window.__perf.on = false; return { render: window.__perf.render, frames: window.__perf.frames }; });
}

// ---------- scenarios ----------
const C = { x: 640, y: 400 };
const centreNode = (page) => page.evaluate(() => {
  const cy = document.getElementById('cy')._cy; const bb = document.getElementById('cy').getBoundingClientRect();
  let best = null;
  cy.nodes('.entry-parent').forEach(n => {
    const rp = n.renderedPosition(); const d = Math.hypot(rp.x - bb.width / 2, rp.y - bb.height / 2);
    if (!best || d < best.d) best = { d, x: bb.left + rp.x, y: bb.top + rp.y };
  });
  return best;
});
async function pan(page) {
  await page.mouse.move(C.x + 200, C.y); await page.mouse.down();
  for (let i = 0; i < 120; i++) { const t = i / 120 * Math.PI * 2; await page.mouse.move(C.x + 200 * Math.cos(t), C.y + 150 * Math.sin(t)); await page.waitForTimeout(16); }
  await page.mouse.up();
}
async function zoomIn(page) {
  await page.evaluate(async () => {
    const cy = document.getElementById('cy')._cy;
    cy.zoom({ level: 1.2, position: cy.nodes('.entry-parent').first().position() });
    await new Promise(r => setTimeout(r, 1500));
  });
}
async function zoom(page) {
  await page.mouse.move(C.x, C.y);
  for (let i = 0; i < 80; i++) { await page.mouse.wheel(0, i < 40 ? -60 : 60); await page.waitForTimeout(16); }
}
async function drag(page) {
  const p = await centreNode(page);
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  for (let i = 0; i < 120; i++) { const t = i / 120 * Math.PI * 2; await page.mouse.move(p.x + 120 * Math.sin(t), p.y + 80 * Math.sin(2 * t)); await page.waitForTimeout(16); }
  await page.mouse.up();
}
async function resize(page) {
  const p = await centreNode(page);
  for (let i = 0; i < 4; i++) {
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); await page.mouse.click(p.x, p.y, { clickCount: 2 });
    await page.waitForTimeout(700);
  }
}
async function viewNotes(page) {
  const targets = await page.evaluate(() => {
    const cy = document.getElementById('cy')._cy; const bb = document.getElementById('cy').getBoundingClientRect();
    return cy.nodes('.entry-parent').map(n => n.id()).filter(id => {
      const rp = cy.getElementById(id).renderedPosition(); const x = bb.left + rp.x; const y = bb.top + rp.y;
      return x > 260 && x < 1020 && y > 60 && y < 740;
    }).slice(0, 3);
  });
  for (const id of targets) {
    const p = await page.evaluate((id) => { const cy = document.getElementById('cy')._cy; const bb = document.getElementById('cy').getBoundingClientRect(); const rp = cy.getElementById(id).renderedPosition(); return { x: bb.left + rp.x, y: bb.top + rp.y }; }, id);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(1200);
  }
  await page.mouse.click(640, 790); await page.waitForTimeout(1200);
}
const SCENARIOS = [
  ['pan', '', pan], ['panClose', '', pan, zoomIn], ['zoom', '', zoom],
  ['drag', '&canedit=true', drag], ['dragClose', '&canedit=true', drag, zoomIn],
  ['resize', '&canedit=true', resize, zoomIn], ['viewNotes', '', viewNotes],
].filter(([name]) => !ONLY || ONLY.includes(name));

// ---------- stats ----------
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const summarize = ({ render, frames }) => ({
  frames: frames.length,
  overBudgetPct: r1(frames.filter(f => f > 20).length / Math.max(1, frames.length) * 100),
  frameP50: r1(pct(frames, 50)), frameP95: r1(pct(frames, 95)), frameMax: r1(frames.length ? Math.max(...frames) : null),
  draws: render.length, renderP95: r1(pct(render, 95)),
});

// ---------- run ----------
const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
const browser = await chromium.launch(launch);
const report = {
  date: new Date().toISOString(), commit: process.env.GITHUB_SHA || null, runs: RUNS,
  env: { cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, platform: `${os.platform()} ${os.release()}`, browser: `${browser.browserType().name()} ${browser.version()}` },
  maps: {},
};
const problems = [];
for (const mapPath of MAPS) {
  const m = (report.maps[mapPath] = { load: [], scenarios: {} });
  for (let run = 0; run < RUNS; run++) {
    for (const [name, query, fn, pre] of SCENARIOS) {
      let opened;
      try {
        opened = await openMap(browser, mapPath, query);
      } catch (e) {
        problems.push(`${mapPath} ${name}: map did not load (${e.message.split('\n')[0]})`);
        continue;
      }
      const { ctx, page, errors, load } = opened;
      if (name === SCENARIOS[0][0]) m.load.push(load);
      if (pre) await pre(page);
      (m.scenarios[name] ??= []).push(summarize(await measure(page, () => fn(page))));
      if (errors.length) problems.push(`${mapPath} ${name}: page errors: ${errors.slice(0, 2).join(' | ')}`);
      await ctx.close();
      process.stdout.write(`${mapPath} ${name} run ${run + 1}/${RUNS} done\n`);
    }
  }
}
await browser.close();
server.close();
report.problems = problems;

// ---------- write ----------
const avg = (xs) => (xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const span = (xs) => (xs.length ? (Math.min(...xs) === Math.max(...xs) ? `${Math.min(...xs)}` : `${Math.min(...xs)}–${Math.max(...xs)}`) : '—');
const lines = [
  '## Frame-time report (report only)',
  '',
  `${report.date}${report.commit ? ` · commit \`${report.commit.slice(0, 7)}\`` : ''} · ${RUNS} run(s) per scenario`,
  `${report.env.browser} · ${report.env.cpus} CPUs (${report.env.cpuModel}) · ${report.env.platform}`,
  '',
  '> Frames over budget = share of frames longer than 20 ms (16.7 ms × 1.2). Shared CI machines vary a lot between runs: compare trends and big jumps, not single numbers. Ranges are min–max across runs.',
  '',
];
for (const [mapPath, m] of Object.entries(report.maps)) {
  lines.push(`### ${mapPath}`, '');
  if (m.load.length) {
    lines.push(`First load: graph ready ${span(m.load.map(l => l.readyMs))} ms · ${m.load[0].nodes} nodes · long tasks ${span(m.load.map(l => l.longTasks))} (total ${span(m.load.map(l => l.longTaskMs))} ms)`, '');
  }
  lines.push('| Scenario | Over budget % | Frame p50 ms | Frame p95 ms | Worst frame ms | Render p95 ms | Draws |', '|---|---|---|---|---|---|---|');
  for (const [name, rs] of Object.entries(m.scenarios)) {
    lines.push(`| ${name} | ${span(rs.map(r => r.overBudgetPct))} | ${span(rs.map(r => r.frameP50))} | ${span(rs.map(r => r.frameP95))} | ${span(rs.map(r => r.frameMax))} | ${span(rs.map(r => r.renderP95))} | ${avg(rs.map(r => r.draws))} |`);
  }
  lines.push('');
}
if (problems.length) lines.push('### Problems', '', ...problems.map(p => `- ${p}`), '');
fs.writeFileSync(`${OUT}.json`, JSON.stringify(report, null, 2));
fs.writeFileSync(`${OUT}.md`, lines.join('\n'));
console.log(lines.join('\n'));
process.exit(problems.length ? 1 : 0);
