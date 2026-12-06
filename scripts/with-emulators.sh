#!/usr/bin/env bash
# Runs a command with the Firebase emulators up, then stops them.
#   scripts/with-emulators.sh <emulators> <command>
#   scripts/with-emulators.sh auth,firestore "jest --config ./test/jest-e2e.json --runInBand"
# Tests use firebase.test.json: other ports than `npm run emulators` (firebase.json), so a dev
# emulator can keep running. emulators:exec exports the *_EMULATOR_HOST variables for those ports.
# The emulators need Java 21+. If the default `java` is older, a newer JDK is taken from
# JAVA_HOME or Homebrew (openjdk, openjdk@21+).
set -euo pipefail

ONLY="$1"
shift
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

java_major() {
  "$1" -version 2>&1 | awk -F'"' '/version/ { split($2, v, "."); print v[1]; exit }'
}

JAVA_BIN="$(command -v java || true)"
if [[ -z "$JAVA_BIN" || "$(java_major "$JAVA_BIN")" -lt 21 ]]; then
  for candidate in "${JAVA_HOME:-}/bin" /opt/homebrew/opt/openjdk/bin /opt/homebrew/opt/openjdk@*/bin /usr/local/opt/openjdk/bin; do
    if [[ -x "$candidate/java" && "$(java_major "$candidate/java")" -ge 21 ]]; then
      export PATH="$candidate:$PATH"
      JAVA_BIN="$candidate/java"
      break
    fi
  done
fi
if [[ -z "$JAVA_BIN" || "$(java_major "$JAVA_BIN")" -lt 21 ]]; then
  echo "The Firebase emulators need Java 21 or newer (found: ${JAVA_BIN:-none}). Install one, e.g. 'brew install openjdk'." >&2
  exit 1
fi

cd "$ROOT"
exec npx firebase emulators:exec --config firebase.test.json --only "$ONLY" --project demo-linktre "$*"
