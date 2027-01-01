#!/usr/bin/env bash
# A lean Godot project for working on the run-time city (no baked city.glb to import):
# every script, shader and asset folder is SYMLINKED from godot/ and assets/, so edits are live.
#   tools/shell-dev.sh <dir>        then tools/shot.sh <dir> out.png [godot args...]
# Needs assets/tex and assets/props (downloaded textures and props; gitignored).
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
D="${1:?project dir}"; mkdir -p "$D"
G="$HERE/godot"
for f in city.gd shell.gd shell.tscn world.gd walls.gdshader city_view.json inter.woff2; do ln -sfn "$G/$f" "$D/$f"; done
for f in "$G"/*.gd "$G"/*.gdshader "$G"/*.gdshaderinc; do [ -e "$f" ] && ln -sfn "$f" "$D/$(basename "$f")"; done
ln -sfn "$(readlink -f "$HERE/assets/tex")" "$D/tex"
ln -sfn "$(readlink -f "$HERE/assets/props")" "$D/props"
ln -sfn "$G/sound" "$D/sound"
[ -d "$HERE/assets/kit" ] && ln -sfn "$HERE/assets/kit" "$D/kit"
[ -d "$HERE/assets/hero" ] && ln -sfn "$HERE/assets/hero" "$D/hero"
[ -d "$HERE/assets/life" ] && ln -sfn "$HERE/assets/life" "$D/life"
sed -e 's|run/main_scene="res://main.tscn"|run/main_scene="res://shell.tscn"|' "$G/project.godot" > "$D/project.godot"
# the building library (broadway-and-wall/mason): without it the city has its older walls and roofs
if command -v cargo >/dev/null; then bash "$HERE/tools/package-mason.sh" --linux "$D" >/dev/null 2>&1 || echo "shell-dev: no building library (tools/package-mason.sh --linux $D says why)"
else echo "shell-dev: no cargo, so no building library"; fi
godot --headless --path "$D" --import >/dev/null 2>&1 || true
echo "dev project ready: $D"
