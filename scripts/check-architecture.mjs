// scripts/check-architecture.mjs
// Enforces the hexagonal dependency rules on src/contexts/*/domain/**:
//   - no React, no Cytoscape, no browser globals (window, document, localStorage, fetch)
//   - no imports from adapters/ or ui/ (the domain is the inside of the hexagon)
// Run: node scripts/check-architecture.mjs   (exit 1 on any violation)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DOMAIN_GLOB = /src\/contexts\/[^/]+\/domain\/.+\.(js|jsx)$/;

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

const violations = [];
for (const file of walk(path.join(ROOT, 'src'))) {
  const rel = path.relative(ROOT, file);
  if (!DOMAIN_GLOB.test(rel) || /\.test\.jsx?$/.test(rel)) continue;
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
    for (const [re, why] of FORBIDDEN_IMPORTS) if (re.test(m[1])) violations.push(`${rel}: imports '${m[1]}' (${why})`);
  }
  for (const [re, name] of FORBIDDEN_GLOBALS) if (re.test(src)) violations.push(`${rel}: uses ${name}`);
}

if (violations.length) {
  console.error('Architecture violations:\n  ' + violations.join('\n  '));
  process.exit(1);
}
console.log('architecture: domain layer is clean');
