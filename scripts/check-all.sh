#!/usr/bin/env bash
# Runs every check for the three Linkpost repos (checked out side by side):
# lint, typecheck, unit tests and build in each, then the API e2e tests and the
# browser e2e tests (Playwright, in linktre-app). Needs Java 21+ for the emulators.
#
#   scripts/check-all.sh            everything
#   scripts/check-all.sh --quick    skip both e2e suites
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
QUICK=false
[[ "${1:-}" == "--quick" ]] && QUICK=true

results=()
failed=0

step() {
  local repo="$1" label="$2"
  shift 2
  echo
  echo "━━━ $repo: $label"
  local start=$SECONDS
  if (cd "$ROOT/$repo" && "$@"); then
    results+=("PASS  $repo: $label ($((SECONDS - start))s)")
  else
    results+=("FAIL  $repo: $label ($((SECONDS - start))s)")
    failed=1
  fi
}

for repo in linktre linktre-app linktre-client; do
  if [[ ! -d "$ROOT/$repo/node_modules" ]]; then
    echo "$ROOT/$repo/node_modules is missing: run npm ci there first." >&2
    exit 1
  fi
done

step linktre lint npm run lint
step linktre typecheck npm run typecheck
step linktre "unit tests" npm test --silent
step linktre build npm run build

step linktre-app lint npm run lint
step linktre-app typecheck npm run typecheck
step linktre-app "unit tests" npm test
step linktre-app build npm run build

step linktre-client lint npm run lint
step linktre-client typecheck npm run typecheck
step linktre-client "unit tests" npm test
step linktre-client build npm run build

if ! $QUICK; then
  step linktre "API e2e (emulators)" npm run test:e2e
  step linktre-app "browser e2e (Playwright)" npm run test:e2e
fi

echo
echo "━━━ Summary"
printf '%s\n' "${results[@]}"
exit $failed
