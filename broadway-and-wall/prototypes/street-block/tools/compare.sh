#!/bin/sh
# Render every shared camera in both engines, day and evening, in parallel,
# then build the side-by-side sheets in shots/. Usage: sh tools/compare.sh
set -e
cd "$(dirname "$0")/.."
LOG=${LOG:-/tmp}
# debug profile already optimises dependencies (Cargo.toml); RELEASE=1 for a full release build
if [ -n "$RELEASE" ]; then (cd bevy && cargo build -q --release); BEVY=bevy/target/release/street-block-bevy
else (cd bevy && cargo build -q); BEVY=bevy/target/debug/street-block-bevy; fi
(cd godot && godot --headless --path . --import >/dev/null 2>&1)
run() {  # $1 = day|evening
  flag=""; [ "$1" = evening ] && flag="--evening"
  xvfb-run -a -s "-screen 0 1280x720x24" "$BEVY" --shots $flag > "$LOG/bevy-$1.log" 2>&1 &
  b=$!
  (cd godot && xvfb-run -a -s "-screen 0 1280x720x24" godot --path . --rendering-driver vulkan -- --shots $flag) > "$LOG/godot-$1.log" 2>&1 &
  g=$!
  wait $b $g
  grep -hE "BEVY (scene|frame)|GODOT (scene|frame)" "$LOG/bevy-$1.log" "$LOG/godot-$1.log"
}
run day
run evening
python3 tools/sheet.py
