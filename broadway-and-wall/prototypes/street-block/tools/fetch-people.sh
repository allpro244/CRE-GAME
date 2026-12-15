#!/usr/bin/env sh
# The MakeHuman base body and shape targets the crowd is built from (blender/people_kit.py).
# All CC0 (each file's header: "explicitly released as CC0 in september 2020"); see
# assets/life/CREDITS.txt. Kept out of git; people_kit.py's output (assets/life/people.bin) is committed.
set -e
HERE="$(cd "$(dirname "$0")/.." && pwd)"
D="$HERE/assets/makehuman"
mkdir -p "$D"
R=https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data
[ -s "$D/base.obj" ] || curl -sfL -o "$D/base.obj" "$R/3dobjs/base.obj"
for e in caucasian african asian; do for g in female male; do
  [ -s "$D/$e-$g-young.target" ] || curl -sfL -o "$D/$e-$g-young.target" "$R/targets/macrodetails/$e-$g-young.target"
done; done
echo "makehuman assets in $D"
