// scripts/check-no-npm.mjs
// This project uses pnpm only (issue 72). Fails when:
//   - a file in the repo uses the npm or npx command (any file: workflows, package.json
//     scripts, shell and JS scripts, docs), or
//   - an npm or Yarn lockfile is present (package-lock.json, npm-shrinkwrap.json, yarn.lock).
// Not matched: words that only contain the letters (pnpm, npm-run-path, npm-debug.log,
// @npmcli/..., npmjs.com, .npmrc).
// Checks tracked files plus untracked files that git does not ignore.
// Run: node scripts/check-no-npm.mjs [repo-dir]   (exit 1 on any violation)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The word npm or npx, not part of a longer name.
export const NPM_WORD = /(?<![\w@-])(npm|npx)(?![\w-])/;

export const FORBIDDEN_LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock'];

// pnpm's lockfile names npm packages and `engines: {npm: ...}` fields; this script and its
// test name the commands on purpose.
export const EXEMPT_PATHS = ['pnpm-lock.yaml', 'scripts/check-no-npm.mjs', 'scripts/check-no-npm.test.js'];

/** Violations for a list of { path, content } files (content null for unreadable/binary). */
export function findViolations(files) {
  const violations = [];
  for (const { path: p, content } of files) {
    if (FORBIDDEN_LOCKFILES.includes(path.posix.basename(p))) {
      violations.push(`${p}: npm/Yarn lockfile (this project uses pnpm-lock.yaml only)`);
      continue;
    }
    if (EXEMPT_PATHS.includes(p) || content == null) continue;
    content.split('\n').forEach((line, i) => {
      if (NPM_WORD.test(line)) violations.push(`${p}:${i + 1}: ${line.trim()}`);
    });
  }
  return violations;
}

function readRepoFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root });
  return out.toString('utf8').split('\0').filter(Boolean).map(p => {
    let content = null;
    try {
      const buf = fs.readFileSync(path.join(root, p));
      if (!buf.includes(0)) content = buf.toString('utf8');
    } catch { /* deleted in the working tree but still in the index */ }
    return { path: p, content };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const violations = findViolations(readRepoFiles(root));
  if (violations.length) {
    console.error(`no-npm: ${violations.length} violation(s). Use pnpm (e.g. \`pnpm <script>\`, \`pnpm exec <bin>\`):`);
    violations.forEach(v => console.error(`  ${v}`));
    process.exit(1);
  }
  console.log('no-npm: no npm or npx use, no npm/Yarn lockfile');
}
