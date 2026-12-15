#!/usr/bin/env bash
# Bundle life-cli.ts with esbuild and run it.  life.sh <seed> <streets> <size> <dev> <months> <out.json>
set -euo pipefail
APP="$(cd "$(dirname "$0")/../../.." && pwd)"
B="$(mktemp -d)/life.mjs"
"$APP/node_modules/.bin/esbuild" "$APP/prototypes/street-block/tools/life-cli.ts" --bundle --platform=node --format=esm \
  --alias:@=$APP/src --outfile="$B" --log-level=warning
node --max-old-space-size=3000 "$B" "$@"
