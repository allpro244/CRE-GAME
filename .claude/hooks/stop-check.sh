#!/usr/bin/env bash
# Stop hook: before an agent may finish, the fast CI checks must pass on any
# changed game code. Skips when nothing under broadway-and-wall/ changed
# (uncommitted or unpushed vs origin/main). Exit 2 sends the agent back.
input=$(cat)
cd "$CLAUDE_PROJECT_DIR" || exit 0
# Second stop in a row: don't loop forever; warn and let it go.
if echo "$input" | grep -q '"stop_hook_active": *true'; then exit 0; fi
changed=$( { git diff --name-only HEAD; git diff --name-only origin/main...HEAD 2>/dev/null; } \
  | grep -E '^broadway-and-wall/(src|test|tools)/.*\.(ts|tsx|mjs|js)$' | sort -u)
[ -z "$changed" ] && exit 0
cd broadway-and-wall || exit 0
out=$( { pnpm exec tsc -b && node test/rng-discipline.mjs && node tools/mechanism-audit.mjs --check \
  && node test/godot-decoupled.mjs && node tools/rs-types.mjs --check; } 2>&1 )
if [ $? -ne 0 ]; then
  echo "Fast CI checks fail on your changes; fix before finishing:" >&2
  echo "$out" | tail -30 >&2
  exit 2
fi
exit 0
