#!/usr/bin/env bash
# Package the Godot performance test as a stand-alone program (Windows .exe and Linux),
# so it runs on a PC with nothing installed. Needs Godot 4.8 and its export templates in
# ~/.local/share/godot/export_templates/4.8.stable/ (from Godot_v4.8-stable_export_templates.tpz).
# Output: out/BroadwayStreetTest-windows.zip and out/linux/.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$HERE/out}"
P="$OUT/proj"; rm -rf "$P"; mkdir -p "$P" "$OUT/windows" "$OUT/linux"
G="$HERE/godot"
cp -L "$G/block.glb" "$G/block.json" "$G/shots.json" "$G/perf.gd" "$G/perf.gd.uid" "$G/perf.tscn" "$P/"
cp "$G/export/export_presets.cfg" "$P/"
# the program opens straight into the test, full screen
sed -e 's|run/main_scene="res://main.tscn"|run/main_scene="res://perf.tscn"|' \
    -e 's|^window/size/viewport_height=720|window/size/viewport_height=720\nwindow/size/mode=3|' \
    "$G/project.godot" > "$P/project.godot"
cd "$P"
godot --headless --path . --import >/dev/null 2>&1 || true
godot --headless --path . --export-release "Windows" ../windows/BroadwayStreetTest.exe >/dev/null 2>&1
godot --headless --path . --export-release "Linux" ../linux/BroadwayStreetTest.x86_64 >/dev/null 2>&1
cp "$G/export/READ_ME.txt" ../windows/
cd ../windows && rm -f ../BroadwayStreetTest-windows.zip && zip -q -9 ../BroadwayStreetTest-windows.zip BroadwayStreetTest.exe READ_ME.txt
ls -la "$OUT"/*.zip "$OUT/linux"
