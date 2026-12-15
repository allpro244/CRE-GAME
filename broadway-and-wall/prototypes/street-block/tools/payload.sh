#!/usr/bin/env bash
# node payload.sh-style: bundle payload-cli.ts with esbuild and run it.  payload.sh <seed> <streets> <size> <dev> <out>
set -euo pipefail
APP="$(cd "$(dirname "$0")/../../.." && pwd)"
B="$(mktemp -d)/payload.mjs"
"$APP/node_modules/.bin/esbuild" "$APP/prototypes/street-block/tools/payload-cli.ts" --bundle --platform=node --format=esm \
  --alias:@=$APP/src --outfile="$B" --log-level=warning
node "$B" "$@"
