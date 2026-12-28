#!/usr/bin/env bash
# Builds what bw.mjs plays: the one-file page and the native engine. Run it again after a change to src/ or engine-rs/.
#   bash broadway-and-wall/tools/play/setup.sh          both
#   bash broadway-and-wall/tools/play/setup.sh page     only the page      ... engine    only the engine
set -euo pipefail
cd "$(dirname "$0")/../.."
what="${1:-both}"
if [ "$what" != engine ]; then pnpm run package:onefile 2>&1 | tail -2; fi
if [ "$what" != page ]; then (cd tools/play/native && cargo build --release --locked 2>&1 | tail -1); fi
