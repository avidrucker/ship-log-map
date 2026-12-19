// scripts/check-architecture.mjs
// Enforces the hexagonal dependency rules (dependencies point inward):
//   contexts/*/{domain,application}/**  no React, no Cytoscape, no browser globals (window, document,
//                         localStorage, sessionStorage, fetch), no imports of adapters/ or ui/
//   adapters/**           no React, no imports of ui/
//   shared/**             no imports of contexts/, adapters/ or ui/
//   ui/**                 no direct localStorage/sessionStorage (go through adapters/storage)
// Run: node scripts/check-architecture.mjs   (exit 1 on any violation)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DOMAIN_GLOB = /src\/contexts\/[^/]+\/(domain|application)\/.+\.(js|jsx)$/;

const FORBIDDEN_IMPORTS = [
  [/^react(-dom)?$/, 'React belongs in ui/'],
  [/^cytoscape/, 'Cytoscape belongs in adapters/cytoscape/'],
  [/\/adapters\//, 'domain must not depend on adapters'],
  [/\/ui\//, 'domain must not depend on ui'],
];
const FORBIDDEN_GLOBALS = [
  [/\bwindow\./, 'window'], [/\bdocument\./, 'document'], [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'], [/\bfetch\(/, 'fetch'],
];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const LAYER_RULES = [
  [/^src\/adapters\/.+\.(js|jsx)$/, [[/^react(-dom)?$/, 'adapters must not use React'], [/(^|\/)ui\//, 'adapters must not depend on ui']]],
  [/^src\/shared\/.+\.(js|jsx)$/, [[/(^|\/)(contexts|adapters|ui)\//, 'shared must not depend on contexts/adapters/ui']]],
];

const violations = [];
for (const file of walk(path.join(ROOT, 'src'))) {
  const rel = path.relative(ROOT, file);
  if (/\.test\.jsx?$/.test(rel)) continue;
  const layer = LAYER_RULES.find(([re]) => re.test(rel));
  if (layer) {
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      for (const [re, why] of layer[1]) if (re.test(m[1])) violations.push(`${rel}: imports '${m[1]}' (${why})`);
    }
  }
  if (/^src\/ui\//.test(rel)) {
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    if (/\b(localStorage|sessionStorage)\./.test(src)) violations.push(`${rel}: uses storage directly (use adapters/storage)`);
  }
  if (!DOMAIN_GLOB.test(rel)) continue;
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    for (const [re, why] of FORBIDDEN_IMPORTS) if (re.test(m[1])) violations.push(`${rel}: imports '${m[1]}' (${why})`);
  }
  for (const [re, name] of FORBIDDEN_GLOBALS) if (re.test(src)) violations.push(`${rel}: uses ${name}`);
}

// Every relative import must resolve to a file (catches a broken move before tests do).
const SCAN = ['src', 'e2e', 'test-support'].map(d => path.join(ROOT, d)).filter(d => fs.existsSync(d));
for (const file of SCAN.flatMap(walk)) {
  if (!/\.(m?js|jsx)$/.test(file)) continue;
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  for (const m of src.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const base = path.resolve(path.dirname(file), m[1]);
    const ok = [base, base + '.js', base + '.jsx', base + '.json', path.join(base, 'index.js')]
      .some(c => fs.existsSync(c) && fs.statSync(c).isFile());
    if (!ok) violations.push(`${path.relative(ROOT, file)}: unresolved import '${m[1]}'`);
  }
}

if (violations.length) {
  console.error('Architecture violations:\n  ' + violations.join('\n  '));
  process.exit(1);
}
console.log('architecture: all layer rules pass; all relative imports resolve');
