#!/usr/bin/env bash
# The release build, one run: every generated asset, the game's one-file UI, the Godot exports
# for Windows and Linux, and a headless smoke test of the Linux build that FAILS on any missing
# file, missing kit part or script error. Nothing is uploaded or published.
#   tools/release.sh [out dir]      (default: prototypes/street-block/out-release)
# Needs network for first-time downloads (export templates ~1.3 GB, godot_wry ~30 MB, CC0 assets).
# See RELEASE_CHECK.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
OUT="$(mkdir -p "${1:-$HERE/out-release}" && cd "${1:-$HERE/out-release}" && pwd)"
LOG="$OUT/release.log"; : > "$LOG"
say() { echo "== $*" | tee -a "$LOG"; }
# FAST REBUILDS (owner, 2026-12-16: "how can we shorten this to 30-60 seconds"). A step whose inputs have
# not changed since its last run here is skipped: each step leaves a stamp, the hash of what it reads.
# QUICK=1 also skips the Linux export and its smoke test (the Windows build only; release runs keep both).
# FULL=1 rebuilds everything.
stamp() { (cd "$APP/../" && { git ls-files -s -- "$@"; git diff HEAD -- "$@"; git ls-files -o --exclude-standard -- "$@" | xargs -r sha1sum; }) | sha1sum | cut -c1-40; }
fresh() { [ -z "${FULL:-}" ] && [ -f "$HERE/.stamp-$1" ] && [ "$(cat "$HERE/.stamp-$1")" = "$2" ]; }

say "1/6 assets: textures, props, people, street kit, life kit, hero"
SA=$(stamp broadway-and-wall/prototypes/street-block/blender broadway-and-wall/prototypes/street-block/tools/fetch-assets.sh broadway-and-wall/prototypes/street-block/tools/fetch-people.sh broadway-and-wall/prototypes/street-block/tools/people-tex-clean.py)
if fresh assets "$SA" && [ -s "$HERE/assets/life/people.bin" ] && [ -s "$HERE/assets/hero/hero.glb" ]; then say "   unchanged since the last build: skipped"; else
(cd "$HERE" && sh tools/fetch-assets.sh) >>"$LOG" 2>&1
(cd "$HERE" && sh tools/fetch-people.sh && blender -b --python blender/people_kit.py && python3 tools/people-tex-clean.py assets/life/people_tex) >>"$LOG" 2>&1
(cd "$HERE" && blender -b --python blender/street_kit.py) >>"$LOG" 2>&1
(cd "$HERE" && blender -b --python blender/life_kit.py) >>"$LOG" 2>&1
(cd "$HERE" && mkdir -p assets/hero && blender -b -P blender/hero_kit.py -- "$HERE/assets/hero/hero.glb") >>"$LOG" 2>&1
for f in assets/life/people.bin assets/life/cars.bin assets/hero/hero.glb assets/props/street_kit/kerbramp.glb; do
  [ -s "$HERE/$f" ] || { say "FAIL: $f was not built"; exit 1; }
done
echo "$SA" > "$HERE/.stamp-assets"; fi

say "2/6 the game's one-file UI (dist/broadway-and-wall.html)"
SU=$(stamp broadway-and-wall/src broadway-and-wall/index.html broadway-and-wall/package.json broadway-and-wall/vite.config.ts broadway-and-wall/pnpm-lock.yaml broadway-and-wall/package broadway-and-wall/public broadway-and-wall/engine-rs/src broadway-and-wall/tools/engine-rs.mjs)
if fresh ui "$SU" && [ -s "$APP/dist/broadway-and-wall.html" ]; then say "   unchanged since the last build: skipped"; else
(cd "$APP" && pnpm install --frozen-lockfile && pnpm package:onefile) >>"$LOG" 2>&1
echo "$SU" > "$HERE/.stamp-ui"; fi

say "3/6 Godot 4.8 export templates (Windows and Linux release only)"
T="$HOME/.local/share/godot/export_templates/4.8.stable"
if [ ! -s "$T/windows_release_x86_64.exe" ] || [ ! -s "$T/linux_release.x86_64" ]; then
  mkdir -p "$T" "$OUT/dl"
  curl -sfLo "$OUT/dl/tpl.tpz" https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_export_templates.tpz
  unzip -qo -j "$OUT/dl/tpl.tpz" templates/windows_release_x86_64.exe templates/linux_release.x86_64 templates/version.txt -d "$T"
  rm -f "$OUT/dl/tpl.tpz"
fi

say "4/6 godot_wry 1.0.2 (the web view; MIT)"
WRY="${WRY:-$OUT/dl/wry/godot_wry/addons/godot_wry}"
if [ ! -f "$WRY/WRY.gdextension" ]; then
  mkdir -p "$OUT/dl/wry"
  curl -sfLo "$OUT/dl/wry/godot_wry.zip" https://github.com/doceazedo/godot_wry/releases/download/v1.0.2/godot_wry.zip
  (cd "$OUT/dl/wry" && unzip -qo godot_wry.zip)
fi

say "5/6 export Windows and Linux"
WRY="$WRY" bash "$HERE/tools/export-shell-godot.sh" "$OUT" >>"$LOG" 2>&1
[ -s "$OUT/GodotPanelsTest-windows.zip" ] && { [ -n "${QUICK:-}" ] || [ -s "$OUT/linux/GodotPanelsTest.x86_64" ]; } || { say "FAIL: export produced no build (see export-win.log / export-linux.log)"; exit 1; }

if [ -n "${QUICK:-}" ]; then
  grep -E "SCRIPT ERROR|Parse Error" "$OUT/export-win.log" && { say "FAIL: script errors in the export (export-win.log)"; exit 1; }
  say "QUICK: no Linux build or smoke test. The Windows build to send: $OUT/GodotPanelsTest-windows.zip"; exit 0
fi
say "6/6 smoke test: the Linux build, headless, the game's default town"
# the web view's Linux library needs WebKitGTK to load (only for this test; Windows uses WebView2)
ldconfig -p | grep -q libwebkit2gtk-4.1 || (apt-get install -y -q libwebkit2gtk-4.1-0 || (apt-get update -q && apt-get install -y -q libwebkit2gtk-4.1-0)) >>"$LOG" 2>&1 || true
N=$(( 200 + RANDOM % 300 )); Xvfb :$N -screen 0 1600x900x24 >/dev/null 2>&1 & XP=$!; sleep 2
( cd "$OUT/linux" && DISPLAY=:$N timeout 300 ./GodotPanelsTest.x86_64 --resolution 1280x720 -- \
    --shot="$OUT/smoke.png" --payload-file="$HERE/assets/payload-natural.json" --view=150,-150,600,60,-0.2 --frames=8 ) > "$OUT/smoke.log" 2>&1 || true
kill $XP 2>/dev/null || true
# known-harmless lines: no sound card in a container (ALSA, ERR_CANT_OPEN right after it)
BAD=$(grep -E "SCRIPT ERROR|Parse Error|kit parts missing|missing|Cannot open file|Failed loading resource|No loader found|not found" "$OUT/smoke.log" | grep -viE "alsa|audio" || true)
LOAD=$(grep -oE "CITY loaded in [0-9]+ ms" "$OUT/smoke.log" || true)
echo "$BAD" | sed '/^$/d' | tee -a "$LOG"
if [ -z "$LOAD" ] || [ -n "$BAD" ] || [ ! -s "$OUT/smoke.png" ]; then say "FAIL: smoke test (see $OUT/smoke.log)"; exit 1; fi
say "PASS: $LOAD (software rendering; a real GPU is much faster)"
ls -la "$OUT/GodotPanelsTest-windows.zip" "$OUT/windows" "$OUT/linux" | tee -a "$LOG"
say "the Windows build to send: $OUT/GodotPanelsTest-windows.zip"
