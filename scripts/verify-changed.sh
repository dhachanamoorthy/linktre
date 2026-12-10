#!/usr/bin/env bash
# Runs only the checks the current change needs, across the two Linkpost repos.
# "Changed" = commits since the merge-base with master, plus uncommitted and untracked files.
#
#   scripts/verify-changed.sh          lint, typecheck, unit tests, build for each changed repo;
#                                      API e2e if the API changed; browser e2e if any repo changed
#   scripts/verify-changed.sh --quick  skip both e2e suites
#
# Before declaring work done run scripts/check-all.sh (the full gate CI mirrors).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
QUICK=false
[[ "${1:-}" == "--quick" ]] && QUICK=true

for repo in linktre linktre-app; do
  if [[ ! -d "$ROOT/$repo/node_modules" ]]; then
    echo "$ROOT/$repo (or its node_modules) is missing: check it out and run npm ci there first." >&2
    exit 1
  fi
done

changed() { # repo -> 0 if it has changes relative to master
  local repo="$1" base ref
  for ref in master origin/master; do
    base=$(git -C "$ROOT/$repo" merge-base HEAD "$ref" 2>/dev/null) && break
  done
  if [[ -z "${base:-}" ]]; then
    echo "$repo: no master or origin/master to compare with; run git fetch origin master." >&2
    exit 1
  fi
  [[ -n "$(git -C "$ROOT/$repo" diff --name-only "$base")" ||
     -n "$(git -C "$ROOT/$repo" ls-files --others --exclude-standard)" ]]
}

results=(); failed=0
step() {
  local repo="$1" label="$2"; shift 2
  echo; echo "━━━ $repo: $label"
  local start=$SECONDS
  if (cd "$ROOT/$repo" && "$@"); then results+=("PASS  $repo: $label ($((SECONDS - start))s)")
  else results+=("FAIL  $repo: $label ($((SECONDS - start))s)"); failed=1; fi
}

any=false; api=false
for repo in linktre linktre-app; do
  changed "$repo" || continue
  any=true; [[ $repo == linktre ]] && api=true
  step "$repo" lint npm run lint
  step "$repo" typecheck npm run typecheck
  step "$repo" "unit tests" npm test --silent
  step "$repo" build npm run build
done

if ! $any; then echo "No changes in any repo: nothing to verify."; exit 0; fi
if ! $QUICK; then
  $api && step linktre "API e2e (emulators)" npm run test:e2e
  step linktre-app "browser e2e (Playwright)" npm run test:e2e
fi

echo; echo "━━━ Summary"; printf '%s\n' "${results[@]}"
exit $failed
