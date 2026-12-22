#!/usr/bin/env bash
# The five look-development views (step 4, light), at midday and golden hour, as one board.
#   tools/beauty.sh <dev project> <out dir> [extra godot args, e.g. --tier=2 --weather=rain]
# Natural payload (the game's default town), the full scene (trees, traffic, people), tier 1 by
# default. ~2-3 min a picture on lavapipe. Needs the full bootstrap (street, people, life kits).
# Deterministic crowds and traffic: --life-seed=7 (same placement every run) and --life-clear=8
# (no person within 8 m of the camera); life.gd honours them. The cars drive the same laps every run.
# Writes <out>/beauty_<view>_<time>.png and <out>/beauty_board.png (5 across, midday over golden).
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
D="${1:?dev project}"; OUT="$(mkdir -p "$2" && cd "$2" && pwd)"; shift 2
P="$HERE/assets/payload-natural.json"
VIEWS=(
  "aerial|--view=150,-150,600,60,-0.2"
  "avenue|--view=249,-163,40,-44,-0.7"
  "park|--view=10,20,60,30,-0.2"
  "quay|--view=696,-219,70,90,-0.15"
  "sidestreet|--walk=230,-182,-135,10 --hide=hero"
)
for t in "midday|13" "golden|18.4"; do
  tn=${t%%|*}; h=${t##*|}
  for v in "${VIEWS[@]}"; do
    n=${v%%|*}; a=${v#*|}
    # shellcheck disable=SC2086
    timeout 420 bash "$HERE/tools/shot.sh" "$D" "$OUT/beauty_${n}_${tn}.png" --payload-file="$P" $a --time=$h --month=6 --tier=1 --frames=16 --life-seed=7 --life-clear=8 "$@" | grep -E "SCRIPT ERROR|SHOT WARNING" | head -3
    pkill -f "Xvfb :" 2>/dev/null
    echo "beauty $n $tn"
  done
done
python3 - "$OUT" <<'PY'
import sys, os
from PIL import Image
o = sys.argv[1]
names = ["aerial", "avenue", "park", "quay", "sidestreet"]
s = Image.new("RGB", (5 * 512, 2 * 288))
for r, t in enumerate(["midday", "golden"]):
    for c, n in enumerate(names):
        f = f"{o}/beauty_{n}_{t}.png"
        if os.path.exists(f):
            s.paste(Image.open(f).resize((512, 288)), (c * 512, r * 288))
s.save(f"{o}/beauty_board.png")
print("board", f"{o}/beauty_board.png")
PY
