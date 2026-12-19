#!/usr/bin/env bash
# Run on Linux with Godot 4.8, Xvfb and an imported development project.
set -euo pipefail
tools=$(cd "$(dirname "$0")" && pwd)
project=$(realpath "${1:?usage: graphics-review.sh PROJECT PAYLOAD NEW_OUTPUT_DIR}")
payload=$(realpath "${2:?missing city payload}")
out=$(realpath -m "${3:?missing fresh output path}")
test -f "$project/project.godot" && test -s "$payload" || exit 2
profile=${4:-rookwich}
weather=fair
if [[ $profile == rain ]]; then weather=rain; fi
case "$profile" in
  native|pan|push|quay|channel|golden|rain|overhead|rookwich|metropolis|tower|daylight|overlook|oblique|plant|glazing) resolution=1220x1080 ;;
  staged) resolution=1280x800 ;;
  *) echo "Unknown camera profile $profile" >&2; exit 2 ;;
esac
case "${REVIEW_RENDERER:-gl_compatibility}" in
  gl_compatibility) renderer=gl_compatibility; frames=3; quality=max ;;
  forward_plus) renderer=forward_plus; frames=10; quality=high ;;
  *) echo "Expected gl_compatibility or forward_plus" >&2; exit 2 ;;
esac
mkdir "$out"
exec > >(tee "$out/report.txt") 2>&1
git -C "$tools" rev-parse HEAD
git -C "$tools" status --short
godot --version
echo "SETTINGS renderer=$renderer graphics=$quality resolution=$resolution weather=$weather month=9 frames=$frames LIFE_HIDE=traffic,flow names=off"
sha256sum "$payload"
printf '[{"t":"names","on":false}]\n' > "$out/names.json"
for test in "$tools"/check-*.gd; do
  name=$(basename "$test" .gd)
  echo "$name"
  XDG_DATA_HOME="$out/headless-data" timeout 90 godot --headless --path "$project" --script "$test" > "$out/$name.log" 2>&1
  if grep -E 'ERROR:|Assertion failed|failures=[1-9]|errors=[1-9]' "$out/$name.log"; then exit 1; fi
  tail -2 "$out/$name.log"
done
capture() {
  local name=$1 eye=$2 hour=$3
  echo "$name $eye $hour"
  local -a extra=()
  if [[ $profile == pan || $profile == push ]]; then extra+=("--motion=$profile"); fi
  if [[ ${REVIEW_NATIVE:-0} == 1 && $profile == native ]]; then
    printf '[{"t":"graphics","q":"high","overrides":{"aa":"fsr2","scale":100}}]\n' > "$out/native-aa.json"
    extra+=("--msgs=$out/native-aa.json")
  fi
  LIFE_HIDE=traffic,flow timeout 900 xvfb-run -a -s '-screen 0 1800x1800x24' godot \
    --fixed-fps 60 --path "$project" --rendering-method "$renderer" --audio-driver Dummy --resolution "$resolution" -- \
    --shot="$out/$name.png" --frames="$frames" --payload-file="$payload" --msgs="$out/names.json" \
    --eye="$eye" --graphics="$quality" --month=9 --time="$hour" --weather="$weather" "${extra[@]}" > "$out/$name.log" 2>&1
  if grep 'ERROR:' "$out/$name.log"; then exit 1; fi
  test -s "$out/$name.png"
  if [[ $profile == pan || $profile == push ]]; then
    for i in {00..12}; do test -s "$out/$name-$i.png"; done
  fi
  grep 'SHOT draw calls' "$out/$name.log"
}
case "$profile" in
  rookwich)
    capture district -320,390,205,0,0,20 17.2
    capture courtyard -265,172,36,-235,131,10 13 ;;
  staged)
    capture skyline -320,390,205,0,0,132 17.65
    capture approach -320,390,80,0,0,132 17.65 ;;
  quay) capture quay -331,-690,16,-220,-517,15 16 ;;
  channel) capture channel -400,-790,124,10,-570,24 15 ;;
  golden) capture golden 321,-34,152,-52,-111,98 18.42 ;;
  rain) capture rain -320,165,152,-51.784,-79.707,88 15 ;;
  overhead) capture overhead -205,76,342,-51,-114,20 17.65 ;;
  native) capture native -320,165,152,-51.784,-79.707,88 17.65 ;;
  pan) capture pan -320,165,152,-51.784,-79.707,88 17.65 ;;
  push) capture push -320,165,152,-51.784,-79.707,88 17.65 ;;
  overlook) capture skyline -320,165,152,-51.784,-79.707,88 17.65 ;;
  oblique) capture bronze -166,-34,104,-51,-135,76 16.5 ;;
  plant) capture crown -75,-109,241,-29.8,-164.6,207 16 ;;
  glazing) capture approach 165,-315,65,-51.784,-79.707,76 16 ;;
  daylight)
    capture noon 165,-315,65,-51.784,-79.707,76 13
    capture evening 165,-315,65,-51.784,-79.707,76 19 ;;
  metropolis|tower)
    if [[ "$profile" == tower ]]; then
      capture crown -65,-124,231,-29.8,-164.6,203 16
    fi
    capture skyline -320,165,152,-51.784,-79.707,88 17.65
    capture approach 165,-315,65,-51.784,-79.707,76 16 ;;
esac
echo 'Ready for visual review'
