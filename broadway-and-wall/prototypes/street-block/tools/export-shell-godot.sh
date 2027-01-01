#!/usr/bin/env bash
# Package "the game's panels over the Godot city" as a Windows program.
# Needs: Godot 4.8 + export templates, the godot_wry add-on unpacked at
# $WRY (default: scratch download; https://github.com/doceazedo/godot_wry, MIT), and
# the game's one-file build (pnpm package:onefile -> broadway-and-wall/dist/broadway-and-wall.html).
# Output: <out>/BroadwayAndWall-windows.zip ("Broadway and Wall.exe" + godot_wry.dll + engine_gd.dll + mason_gd.dll + READ_ME)
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
OUT="${1:-$HERE/out-shell}"
WRY="${WRY:?set WRY to the unpacked godot_wry/addons/godot_wry folder}"
# the project folder is KEPT between builds (owner, 2026-12-16: builds too slow): Godot's import cache
# (.godot/imported) then reimports only what changed instead of every texture and model. Scripts and the
# page are replaced each time; asset folders are copied over (cp -u: only newer files). FULL=1 starts clean.
P="$OUT/proj"; [ -n "${FULL:-}" ] && rm -rf "$P"; rm -rf "$OUT/windows" "$OUT/linux"; rm -f "$P"/*.gd "$P"/*.gdshader "$P"/*.gdshaderinc; mkdir -p "$P/addons/godot_wry/bin" "$P/ui" "$OUT/windows" "$OUT/linux"
G="$HERE/godot"
# no baked city: the game sends its own and world.gd builds it
cp -L "$G/city_view.json" "$G/shell.tscn" "$G/inter.woff2" "$P/"
# the icon and the opening picture (tools/brand.mjs)
mkdir -p "$P/brand" && cp "$G/brand/icon.png" "$G/brand/icon.ico" "$G/brand/splash.png" "$P/brand/"
# the sounds (tools/make-sounds.py), and the list of who made them
mkdir -p "$P/sound" && rm -f "$P"/sound/*.ogg && cp "$G"/sound/*.ogg "$G/sound/sources.json" "$P/sound/"
# every script and shader except the old baked-city/bench mains (steps add their own: landmarks.gd, atmosphere.gd, life.gd...)
for f in "$G"/*.gd "$G"/*.gdshader "$G"/*.gdshaderinc; do
  case "$(basename "$f")" in main.gd|perf.gd) ;; *) cp -L "$f" "$P/" ;; esac
done
# A restored project can have newer timestamps than the checked-out kit.
# Preserve imported data for identical files, but always replace changed GLBs.
mkdir -p "$P/kit"
for model in "$HERE"/assets/kit/*.glb; do
  target="$P/kit/${model##*/}"
  cmp -s "$model" "$target" || cp -L "$model" "$target"
done
# Blender kits the steps generate (assets/life, ...), when present
for k in life street hero; do [ -d "$HERE/assets/$k" ] && mkdir -p "$P/$k" && cp -rLpu "$HERE/assets/$k/." "$P/$k/"; done
# the walk-mode hero (blender/hero_kit.py -> assets/hero/hero.glb)
[ -s "$HERE/assets/hero/hero.glb" ] || echo "WARNING: assets/hero/hero.glb missing (blender -b -P blender/hero_kit.py -- assets/hero/hero.glb): no hero in walk mode"
# the crowd (life): people.bin and people_tex/ are generated (bootstrap.sh: fetch-people.sh + people_kit.py)
[ -s "$HERE/assets/life/people.bin" ] || echo "WARNING: assets/life/people.bin missing (run fetch-people.sh and blender -b --python blender/people_kit.py): no pedestrians"
mkdir -p "$P/tex" "$P/props"; cp -rLpu "$HERE/assets/tex/." "$P/tex/"; cp -rLpu "$HERE/assets/props/." "$P/props/"
cp "$WRY/WRY.gdextension" "$P/addons/godot_wry/"
cp -r "$WRY/bin/x86_64-pc-windows-msvc" "$WRY/bin/x86_64-unknown-linux-gnu" "$P/addons/godot_wry/bin/"
[ -d "$WRY/icons" ] && cp -r "$WRY/icons" "$P/addons/godot_wry/"
cp "$APP/dist/broadway-and-wall.html" "$P/ui/index.html"
# the native engine (engine-gd, on unless --ts-engine) and the page's own Rust (the typed WebAssembly, ?iface=rs)
bash "$HERE/tools/package-engine-gd.sh" "$P" ${ENGINE_GD_DRY:+--dry-run}
# the building library (mason/gd: whole buildings and rooftops drawn from rules)
bash "$HERE/tools/package-mason.sh" "$P" ${ENGINE_GD_DRY:+--dry-run}
NAME="Broadway and Wall"
sed -e 's|export_path="../out/windows/BroadwayStreetTest.exe"|export_path="../windows/'"$NAME"'.exe"|' \
    -e 's|^application/modify_resources=false|application/modify_resources=true\napplication/icon="res://brand/icon.ico"\napplication/product_name="Broadway \& Wall"\napplication/file_description="Broadway \& Wall"|' \
    -e 's|export_path="../out/linux/BroadwayStreetTest.x86_64"|export_path="../linux/BroadwayAndWall.x86_64"|' \
    -e 's|include_filter="\*.json"|include_filter="*.json,ui/*.html,life/*.bin,ui/engine-rs-typed/*"|' \
    "$G/export/export_presets.cfg" > "$P/export_presets.cfg"
# THE PLAYER'S SAVES LIVE UNDER THE PROGRAM'S FIRST NAME. Godot names the folder for its data after config/name, and the
# program was called "Broadway & Wall (Godot city, game panels)" until December 2026: the web view's store in there holds
# every save, so that folder is named outright and never changes (test/godot-name.mjs).
SAVES="app_userdata/Broadway \\& Wall (Godot city, game panels)"
sed -e 's|run/main_scene="res://main.tscn"|run/main_scene="res://shell.tscn"|' \
    -e 's|^config/name=.*|config/name="Broadway \& Wall"\nconfig/icon="res://brand/icon.png"\nconfig/use_custom_user_dir=true\nconfig/custom_user_dir_name="Godot/'"$SAVES"'"\nconfig/custom_user_dir_name.linuxbsd="godot/'"$SAVES"'"\nboot_splash/image="res://brand/splash.png"\nboot_splash/bg_color=Color(0.101961, 0.133333, 0.188235, 1)|' \
    -e 's|^window/size/viewport_height=720|window/size/viewport_height=720\nwindow/size/mode=2|' \
    "$G/project.godot" > "$P/project.godot"
cd "$P"
# size: textures the scripts load themselves (wall arrays, people) import lossless, ~1.5-2 MB a
# 1024 px photo; in the build they go lossy WebP (q 0.8, ~0.2 MB). Same memory once loaded
# (both are kept uncompressed); the dev project keeps its lossless imports.
find . -name "*.import" -print0 | xargs -0 grep -l "^compress/mode=0" | while read -r f; do
  sed -i -e 's|^compress/mode=0|compress/mode=1|' -e 's|^compress/lossy_quality=.*|compress/lossy_quality=0.8|' "$f"
  rm -f ".godot/imported/$(basename "${f%.import}")"-*.ctex 2>/dev/null || true
done
godot --headless --path . --import >/dev/null 2>&1 || true
# a full editor scan so class_name scripts (LifeMeshes, ...) are in the global class cache the export carries
godot --headless --editor --path . --quit >/dev/null 2>&1 || true
# a shader that does not compile leaves no other trace than a part of the city drawn flat grey: no build with one
godot --headless --path . --script "$HERE/tools/check-shaders.gd" > ../export-shaders.log 2>&1 || true
if grep -q "SHADER ERROR" ../export-shaders.log || ! grep -q "^SHADERS " ../export-shaders.log; then echo "export-shell-godot: FAIL: a shader does not compile (see export-shaders.log)"; exit 1; fi
# and built as a card builds it, where there is a virtual screen with a Vulkan driver: the check above lets some mistakes through, and the
# game goes down with such a shader
if command -v xvfb-run >/dev/null && ls /usr/share/vulkan/icd.d/lvp_icd*.json >/dev/null 2>&1; then
  xvfb-run -a godot --path . --rendering-method forward_plus --script "$HERE/tools/check-shaders-built.gd" > ../export-shaders-built.log 2>&1 || true
  if grep -q "^REFUSED\|Error compiling" ../export-shaders-built.log; then echo "export-shell-godot: FAIL: the card's compiler refuses $(grep "^BUILD " ../export-shaders-built.log | tail -1) or one before it (see export-shaders-built.log)"; exit 1; fi
  grep "^BUILT" ../export-shaders-built.log || echo "export-shell-godot: WARNING: the shaders could not be built here (see export-shaders-built.log)"
fi
godot --headless --path . --export-release "Windows" "../windows/$NAME.exe" > ../export-win.log 2>&1 || true
[ -n "${QUICK:-}" ] || godot --headless --path . --export-release "Linux" ../linux/BroadwayAndWall.x86_64 > ../export-linux.log 2>&1 || true
# Godot copies both Rust libraries beside the program. Without one the game still opens (no months, or only the old
# buildings), and a QUICK build has no smoke test to notice
for f in engine_gd.dll mason_gd.dll; do [ -s "../windows/$f" ] || { echo "export-shell-godot: FAIL: $f is not beside the program (see export-win.log)"; exit 1; }; done
cp "$G/export/READ_ME_SHELL.txt" ../windows/READ_ME.txt
# the PC benchmark (BENCH.md): one file to click, and what it needs out of the way in support/
mkdir -p ../windows/support
sed 's/\r$//;s/$/\r/' "$HERE/tools/Benchmark.cmd" > ../windows/Benchmark.cmd
cp "$HERE/tools/bench.ps1" ../windows/support/bench.ps1
git -C "$HERE" show -s --format='%H %cI' HEAD > ../windows/support/build.txt
cd ../windows && ls -la && rm -f ../BroadwayAndWall-windows.zip && zip -q -r -1 ../BroadwayAndWall-windows.zip *.exe *.dll READ_ME.txt Benchmark.cmd support
ls -la "$OUT"/*.zip
