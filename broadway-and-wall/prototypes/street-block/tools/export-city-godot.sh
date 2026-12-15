#!/usr/bin/env bash
# Package the Godot whole-city test as a stand-alone Windows program (and Linux).
# Needs Godot 4.8 + export templates (see export-perf.sh), assets/city.glb built by
# blender/build_city.py, assets/city.json and city_view.json.
# Output: <out>/GodotCityTest-windows.zip
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$HERE/out-city}"
P="$OUT/proj"; rm -rf "$P"; mkdir -p "$P" "$OUT/windows" "$OUT/linux"
G="$HERE/godot"
cp -L "$G/city.glb" "$G/city.json" "$G/city_view.json" "$G/city.gd" "$G/city.tscn" "$P/"
[ -f "$G/city.gd.uid" ] && cp "$G/city.gd.uid" "$P/"
sed -e 's|export_path="../out/windows/BroadwayStreetTest.exe"|export_path="../windows/GodotCityTest.exe"|' \
    -e 's|export_path="../out/linux/BroadwayStreetTest.x86_64"|export_path="../linux/GodotCityTest.x86_64"|' \
    "$G/export/export_presets.cfg" > "$P/export_presets.cfg"
sed -e 's|run/main_scene="res://main.tscn"|run/main_scene="res://city.tscn"|' \
    -e 's|config/name=.*|config/name="Broadway \& Wall city test (Godot)"|' \
    -e 's|^window/size/viewport_height=720|window/size/viewport_height=720\nwindow/size/mode=3|' \
    "$G/project.godot" > "$P/project.godot"
cd "$P"
godot --headless --path . --import >/dev/null 2>&1 || true
godot --headless --path . --export-release "Windows" ../windows/GodotCityTest.exe >/dev/null 2>&1
godot --headless --path . --export-release "Linux" ../linux/GodotCityTest.x86_64 >/dev/null 2>&1
cp "$G/export/READ_ME_CITY.txt" ../windows/READ_ME.txt
cd ../windows && rm -f ../GodotCityTest-windows.zip && zip -q -6 ../GodotCityTest-windows.zip GodotCityTest.exe READ_ME.txt
ls -la "$OUT"/*.zip "$OUT/linux"
