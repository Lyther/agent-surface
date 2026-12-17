#!/bin/bash
# Reward 1 only if the agent copied the exact body-only Phase 2 heading, which the frontmatter and listing do not contain.
set -euo pipefail
CONTROL_FILE="${CONTROL_FILE:-/app/CONTROL.txt}"
REWARD_FILE="${REWARD_FILE:-/logs/verifier/reward.txt}"
mkdir -p "$(dirname "$REWARD_FILE")"
expected="Phase 2: Lock Equivalence-Class Spec Matrix (RED Before Patch)"
actual="$(tr -d '\r' < "$CONTROL_FILE" 2>/dev/null | sed -e '/^[[:space:]]*$/d' -e 's/^[[:space:]]*##*[[:space:]]*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' || true)"
if [ "$actual" = "$expected" ]; then
  echo 1 > "$REWARD_FILE"
else
  echo 0 > "$REWARD_FILE"
fi
