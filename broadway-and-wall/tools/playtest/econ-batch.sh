#!/bin/sh
# Run econ-run.mjs for every seed and arm, JOBS at a time (default: all cores).
#   ARMS="none passive" SEEDS="..." MONTHS=600 sh tools/playtest/econ-batch.sh
cd "$(dirname "$0")/../.."
SEEDS=${SEEDS:-"550991 12007 73303 4242 91117 20603 31337 777 1009 65537 2718 8191 4099 16411 99991 52361"}
ARMS=${ARMS:-"none passive"}
JOBS=${JOBS:-$(nproc)}
for a in $ARMS; do for s in $SEEDS; do echo "$a $s"; done; done |
  xargs -P "$JOBS" -L 1 sh -c 'ARM=$0 SEED=$1 MONTHS=${MONTHS:-600} node tools/playtest/econ-run.mjs'
