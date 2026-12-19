#!/usr/bin/env bash
# Full regression gate for refactor PRs. Every step must pass; a refactor that only moves
# code must not change any test, the golden file, or the e2e results.
#   CHROME_PATH=/usr/bin/google-chrome ./scripts/verify-refactor.sh   (CHROME_PATH optional)
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }

step "lint";                      npm run lint --silent
step "unit tests (jest)";         npm test --silent 2>&1 | grep -E "^(Tests|Test Suites):"
step "unit tests (vitest)";       npx vitest run 2>&1 | grep -E "Test Files|Tests "
step "golden file unchanged";     git diff --exit-code --stat -- test-support/golden/ && echo "golden: unchanged"
step "production build";          npx vite build --base=/ship-log-map/ --outDir /tmp/verify-dist --logLevel error && echo "build: ok"
step "architecture rules";        node scripts/check-architecture.mjs
step "e2e (smoke, churn, regression)"; npm run e2e:ci --silent 2>&1 | grep -E "passed|failed|flaky"
