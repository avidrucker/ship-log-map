// Tests for scripts/check-no-npm.mjs (issue 72).
// Prove arm: every way npm or npx can come back is reported. Control arm: the names that
// only contain the letters are not.

import { describe, test, expect } from '@jest/globals';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findViolations } from './check-no-npm.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-no-npm.mjs');

const one = (p, content) => findViolations([{ path: p, content }]);

describe('findViolations: reported (prove arm)', () => {
  test.each([
    ['workflow step', '.github/workflows/ci.yml', '      - run: npm ci'],
    ['workflow npx', '.github/workflows/ci.yml', '        run: npx playwright install'],
    ['package.json script', 'package.json', '    "e2e": "npm run build && playwright test"'],
    ['shell script', 'scripts/verify-refactor.sh', 'step "lint"; npm run lint'],
    ['JS script', 'scripts/perf/frame-report.mjs', "execSync('npx vite build')"],
    ['markdown doc', 'README.md', 'Run `npm test` before pushing.'],
    ['start of line', 'README.md', 'npm install'],
    ['end of line', 'README.md', 'install deps with npm'],
  ])('%s', (_name, p, line) => {
    expect(one(p, `first line\n${line}\n`)).toEqual([`${p}:2: ${line.trim()}`]);
  });

  test.each(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'sub/dir/package-lock.json'])(
    'lockfile %s', (p) => {
      expect(one(p, '{}')).toEqual([`${p}: npm/Yarn lockfile (this project uses pnpm-lock.yaml only)`]);
    });
});

describe('findViolations: not reported (control arm)', () => {
  test.each([
    ['pnpm command', 'README.md', 'Run `pnpm test` and `pnpm exec vitest`.'],
    ['npm-debug.log in .gitignore', '.gitignore', 'npm-debug.log*'],
    ['package named npm-run-path', 'README.md', 'depends on npm-run-path'],
    ['scoped @npmcli package', 'README.md', '@npmcli/arborist'],
    ['npmjs.com link', 'README.md', 'see https://www.npmjs.com/package/cytoscape'],
    ['.npmrc file name', 'README.md', 'settings live in .npmrc'],
    ['pnpm-lock.yaml engines field', 'pnpm-lock.yaml', "    engines: {node: '>=14', npm: '>=6'}"],
    ['binary file', 'public/a.png', null],
  ])('%s', (_name, p, content) => {
    expect(one(p, content)).toEqual([]);
  });
});

describe('CLI on a real git repo', () => {
  function repo(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-npm-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    for (const [p, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
      fs.writeFileSync(path.join(dir, p), content);
    }
    return dir;
  }
  const run = (dir) => spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });

  test('control: clean repo exits 0', () => {
    const r = run(repo({ 'README.md': 'pnpm test\n', '.gitignore': 'npm-debug.log*\n' }));
    expect(r.status).toBe(0);
  });

  test('prove: an npx line in a workflow exits 1 and names the line', () => {
    const r = run(repo({ '.github/workflows/ci.yml': 'steps:\n  - run: npx eslint .\n' }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('.github/workflows/ci.yml:2: - run: npx eslint .');
  });

  test('prove: a package-lock.json exits 1', () => {
    const r = run(repo({ 'package-lock.json': '{}' }));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('package-lock.json: npm/Yarn lockfile');
  });

  test('control: a binary file whose bytes happen to spell npm is skipped', () => {
    const r = run(repo({ 'public/blob.bin': Buffer.from('npm run x\0\x01\x02') }));
    expect(r.status).toBe(0);
  });

  test('control: a git-ignored file is not checked', () => {
    const r = run(repo({ '.gitignore': 'notes/\n', 'notes/todo.md': 'npm run x\n' }));
    expect(r.status).toBe(0);
  });
});
