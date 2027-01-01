#!/bin/bash
# base.sh: a fresh GitHub machine made ready to draw the city (bootstrap.sh, without what the caches bring)
set -euo pipefail
ROOT=$GITHUB_WORKSPACE; P=$ROOT/broadway-and-wall/prototypes/street-block
mkdir -p ~/tools /tmp/pics/payloads "$P/assets/tex" "$P/assets/props"
cd ~/tools
[ -x Godot_v4.8-stable_linux.x86_64 ] || { curl -fLsS --retry 3 -O https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip; unzip -qo Godot_v4.8-stable_linux.x86_64.zip; rm Godot_v4.8-stable_linux.x86_64.zip; }
[ -x blender-5.3.1-linux-x64/blender ] || curl -fLsS --retry 3 https://download.blender.org/release/Blender5.3/blender-5.3.1-linux-x64.tar.xz | tar xJ
sudo ln -sfn ~/tools/Godot_v4.8-stable_linux.x86_64 /usr/local/bin/godot
sudo ln -sfn ~/tools/blender-5.3.1-linux-x64/blender /usr/local/bin/blender
sudo apt-get update -q >/dev/null; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q libgl1 libxi6 libxkbcommon0 libsm6 python3-pil python3-numpy >/dev/null
cd "$P"
echo "from the Windows build: $(ls assets | tr '\n' ' ') people: $(ls -la assets/life/people.bin 2>/dev/null | awk '{print $5}')"
sh tools/fetch-assets.sh
[ -f assets/life/people.bin ] || { sh tools/fetch-people.sh && blender -b --python blender/people_kit.py > /tmp/people.log 2>&1 && python3 tools/people-tex-clean.py assets/life/people_tex || { echo "no people"; tail -5 /tmp/people.log || true; }; }
# (a request that brings its own blender/ folder: what the last Windows build left is not taken for it)
[ -f "$ROOT/.github/pictures/whole" ] && rm -rf assets/props/street_kit assets/life/cars.bin
[ -d assets/props/street_kit ] || blender -b --python blender/street_kit.py > /tmp/kit.log 2>&1 || tail -5 /tmp/kit.log
[ -f assets/life/cars.bin ] || blender -b --python blender/life_kit.py > /tmp/life.log 2>&1 || tail -5 /tmp/life.log
mkdir -p assets/hero; [ -f assets/hero/hero.glb ] || blender -b -P blender/hero_kit.py -- "$P/assets/hero/hero.glb" > /tmp/hero.log 2>&1 || tail -5 /tmp/hero.log
(cd "$ROOT" && pnpm install --frozen-lockfile > /tmp/pnpm.log 2>&1 || (tail -5 /tmp/pnpm.log; pnpm install > /tmp/pnpm.log 2>&1))
bash tools/payload.sh 20261216 natural giant metropolis /tmp/pics/payloads/giant.json &
bash tools/payload.sh 12345 natural city village /tmp/pics/payloads/natural.json &
wait
ls -la /tmp/pics/payloads
mkdir -p /tmp/dev
bash tools/package-mason.sh --linux /tmp/dev 2>&1 | tail -3
bash tools/shell-dev.sh /tmp/dev
ls /tmp/dev/addons/mason/bin/* ; ls /tmp/dev/.godot/imported | wc -l; du -sh /tmp/dev assets /tmp/pics/payloads
ls -la assets/life/cars.bin assets/props/street_kit | head -40; sha256sum assets/life/cars.bin assets/props/street_kit/*.glb | head -40
