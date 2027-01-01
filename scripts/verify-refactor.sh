#!/usr/bin/env bash
# Full regression gate for refactor PRs. Every step must pass; a refactor that only moves
# code must not change any test, the golden file, or the e2e results.
#   CHROME_PATH=/usr/bin/google-chrome ./scripts/verify-refactor.sh   (CHROME_PATH optional)
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }

step "lint";                      pnpm --silent lint
step "unit tests (jest)";         pnpm --silent test 2>&1 | grep -E "^(Tests|Test Suites):"
step "unit tests (vitest)";       pnpm exec vitest run 2>&1 | grep -E "Test Files|Tests "
step "golden file unchanged";     git diff --exit-code --stat -- test-support/golden/ && echo "golden: unchanged"
step "production build";          pnpm exec vite build --base=/ship-log-map/ --outDir /tmp/verify-dist --logLevel error && echo "build: ok"
step "architecture rules";        node scripts/check-architecture.mjs
step "pnpm only";                 node scripts/check-no-npm.mjs
step "e2e (smoke, churn, regression)"; pnpm --silent e2e:ci 2>&1 | grep -E "passed|failed|flaky"
