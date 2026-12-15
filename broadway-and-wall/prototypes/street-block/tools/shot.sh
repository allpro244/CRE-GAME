#!/usr/bin/env bash
# One picture of the run-time city, in software (Xvfb + llvmpipe: slow, minutes; looks only, never timings).
#   tools/shot.sh <dev project> <out.png> --payload-file=<payload.json> [--view=x,y,dist,yaw_deg,tilt] [--time=H --month=M --weather=K] [--tier=2] [--frames=12]
# Payloads: tools/payload.sh <seed> <classic|natural> <size> <dev> <out.json>
set -euo pipefail
D="$1"; OUT="$(readlink -f "$2")"; shift 2
N=$(( 90 + RANDOM % 400 ))
Xvfb :$N -screen 0 1600x900x24 >/dev/null 2>&1 & XP=$!
sleep 2
DISPLAY=:$N timeout 900 godot --path "$D" --resolution 1280x720 -- --shot="$OUT" "$@" 2>&1 | grep -E "WORLD|SHOT|SCRIPT ERROR|Parse Error|at: GDScript" || true
kill $XP 2>/dev/null || true
