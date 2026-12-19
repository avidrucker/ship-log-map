#!/usr/bin/env python3
"""Move JS/JSX modules and rewrite every relative import that points at them.

Usage: mv_module.py <repo> <old> <new> [<old> <new> ...]   (paths relative to repo)

- Uses `git mv` so history follows the file.
- Rewrites static imports/exports, dynamic import(), and jest/vi mock paths in
  src/, e2e/, test-support/ — both imports OF the moved file and the moved file's own
  relative imports (its directory changed).
- Preserves each specifier's extension style (with or without .js/.jsx).
- Also rewrites plain path strings in stryker.config.json "mutate".
"""
import os, re, subprocess, sys, json

repo = sys.argv[1]
pairs = list(zip(sys.argv[2::2], sys.argv[3::2]))
os.chdir(repo)

SCAN_DIRS = ['src', 'e2e', 'test-support']
EXTS = ('.js', '.jsx', '.mjs')
SPEC_RE = re.compile(r"""((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\b(?:jest|vi)\.(?:mock|unstable_mockModule|doMock)\(\s*)(['"]))(\.{1,2}/[^'"]+)(['"])""")

def files():
    for d in SCAN_DIRS:
        for root, _, fs in os.walk(d):
            if 'node_modules' in root:
                continue
            for f in fs:
                if f.endswith(EXTS):
                    yield os.path.normpath(os.path.join(root, f))

def resolve(from_file, spec):
    """Return the repo-relative file a relative specifier points to, or None."""
    base = os.path.normpath(os.path.join(os.path.dirname(from_file), spec))
    for cand in (base, base + '.js', base + '.jsx', base + '.json', os.path.join(base, 'index.js')):
        if os.path.isfile(cand):
            return cand
    return None

def make_spec(from_file, target, old_spec):
    rel = os.path.relpath(target, os.path.dirname(from_file)).replace(os.sep, '/')
    if not rel.startswith('.'):
        rel = './' + rel
    # keep the original style: extensionless specifiers stay extensionless
    old_has_ext = re.search(r'\.(m?js|jsx|json)$', old_spec) is not None
    if not old_has_ext:
        rel = re.sub(r'\.(js|jsx)$', '', rel)
        if rel.endswith('/index'):
            rel = rel[:-len('/index')]
    return rel

moves = {os.path.normpath(a): os.path.normpath(b) for a, b in pairs}

# 1) Before moving: record what every import resolves to.
plan = {}
for f in files():
    s = open(f, encoding='utf8').read()
    refs = []
    for m in SPEC_RE.finditer(s):
        tgt = resolve(f, m.group(3))
        if tgt:
            refs.append((m.group(3), tgt))
    plan[f] = refs

# 2) Move.
for a, b in moves.items():
    os.makedirs(os.path.dirname(b), exist_ok=True)
    tracked = subprocess.run(['git', 'ls-files', '--error-unmatch', a], capture_output=True).returncode == 0
    if tracked:
        subprocess.run(['git', 'mv', a, b], check=True)
    else:
        os.rename(a, b)

# 3) Rewrite: each file at its new location, each target at its new location.
changed = 0
for f, refs in plan.items():
    newf = moves.get(f, f)
    s = open(newf, encoding='utf8').read()
    def repl(m):
        spec = m.group(3)
        tgt = resolve(f, spec)  # resolved against the OLD tree layout (recorded)
        tgt = dict(refs).get(spec, tgt)
        if not tgt:
            return m.group(0)
        new_tgt = moves.get(tgt, tgt)
        if newf == f and new_tgt == tgt:
            return m.group(0)
        return m.group(1) + make_spec(newf, new_tgt, spec) + m.group(4)
    s2 = SPEC_RE.sub(repl, s)
    if s2 != s:
        open(newf, 'w', encoding='utf8').write(s2)
        changed += 1

# 4) stryker mutate list
if os.path.exists('stryker.config.json'):
    c = json.load(open('stryker.config.json'))
    c['mutate'] = [moves.get(os.path.normpath(p), p).replace(os.sep, '/') for p in c.get('mutate', [])]
    json.dump(c, open('stryker.config.json', 'w'), indent=2)

print(f"moved {len(moves)} file(s); rewrote imports in {changed} file(s)")
