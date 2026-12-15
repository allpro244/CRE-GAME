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
# The system asset pack (CC0, as each file's header says): clothes, hair and shoes fitted to
# the base body by people_kit.py. Only the pieces it uses are kept.
Z="$D/system.zip"
[ -s "$D/system/clothes/female_sportsuit01/female_sportsuit01.mhclo" ] || {
  [ -s "$Z" ] || curl -sfL -o "$Z" https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
  python3 -I - "$Z" "$D/system" <<'PY'
import sys, zipfile, os
z = zipfile.ZipFile(sys.argv[1]); out = sys.argv[2]
keep = ["clothes/male_elegantsuit01", "clothes/male_worksuit01", "clothes/male_casualsuit01", "clothes/male_casualsuit02", "clothes/male_casualsuit03",
        "clothes/male_casualsuit04", "clothes/male_casualsuit05", "clothes/male_casualsuit06",
        "clothes/female_casualsuit01", "clothes/female_casualsuit02", "clothes/female_elegantsuit01", "clothes/female_sportsuit01",
        "clothes/shoes01", "clothes/shoes02", "clothes/shoes03", "clothes/shoes04", "clothes/shoes05", "clothes/shoes06",
        "skins/young_african_male", "skins/young_asian_male", "skins/young_caucasian_male", "skins/middleage_african_male", "skins/middleage_asian_male", "skins/middleage_caucasian_male",
        "skins/young_african_female", "skins/young_asian_female", "skins/young_caucasian_female", "skins/middleage_african_female", "skins/middleage_asian_female", "skins/middleage_caucasian_female",
        "hair/short02", "hair/short01", "hair/short03", "hair/afro01", "hair/bob02", "hair/long01", "hair/ponytail01"]
for n in z.namelist():
    if any(n.startswith(k + "/") for k in keep) and (n.endswith(".obj") or n.endswith(".mhclo") or "diffuse" in n.split("/")[-1]):
        z.extract(n, out)
PY
  touch "$D/system/.done"; rm -f "$Z"
}
echo "makehuman system pieces in $D/system"
