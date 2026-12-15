#!/usr/bin/env bash
# Package the Bevy whole-city test as a stand-alone Windows program (nothing to install).
# Needs: rustup target x86_64-pc-windows-gnu, mingw-w64 (x86_64-w64-mingw32-gcc), and
# assets/city.glb + assets/city.json + city_view.json already built.
# Output: <out>/BevyCityTest-windows.zip  (city.exe, city_view.json, assets/, READ_ME.txt)
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$HERE/out}"
( cd "$HERE/bevy" && cargo build --release --target x86_64-pc-windows-gnu --bin city )
D="$OUT/BevyCityTest"; rm -rf "$D"; mkdir -p "$D/assets"
cp "$HERE/bevy/target/x86_64-pc-windows-gnu/release/city.exe" "$D/BevyCityTest.exe"
x86_64-w64-mingw32-strip "$D/BevyCityTest.exe"   # drop debug info: 199 MB -> 111 MB
cp "$HERE/city_view.json" "$D/"
cp -L "$HERE/assets/city.glb" "$HERE/assets/city.json" "$D/assets/"
cat > "$D/READ_ME.txt" <<'TXT'
Broadway & Wall - whole-city test, Bevy 0.20

Double-click BevyCityTest.exe (keep it in this folder, beside assets\ and
city_view.json). Windows may warn that the program is unrecognised (it is not
signed): click "More info" then "Run anyway". The whole city of Rookwich, built
from the game's own generator, opens from above.

  Mouse wheel    zoom, from the whole city down to the street
  Right-drag     turn (and tilt)
  Left-drag      pan; a click without dragging selects a building
  W A S D        pan, Shift faster
  V              map overlay: off / land value ($/sf) / demand
  1 / 2 / 3      low / medium / high quality
  B              benchmark: flies the same route as the Godot test at each
                 quality level, about 2.5 minutes, hands off. The results are
                 shown on screen and saved beside the .exe as
                 perf_city_bevy_<your graphics card>.json. Send that file back.
  H              hide the counter
  Esc            quit
TXT
( cd "$OUT" && rm -f BevyCityTest-windows.zip && zip -q -r -9 BevyCityTest-windows.zip BevyCityTest )
ls -la "$OUT/BevyCityTest-windows.zip"
