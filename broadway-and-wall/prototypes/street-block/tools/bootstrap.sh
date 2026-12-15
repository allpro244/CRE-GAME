#!/usr/bin/env bash
# Set up a fresh cloud container for the Godot city work: Godot 4.8, Blender 5.3.1,
# a virtual screen and software Vulkan for pictures, the CC0 textures/props, node modules.
# Run from anywhere: broadway-and-wall/prototypes/street-block/tools/bootstrap.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
mkdir -p /opt/tools && cd /opt/tools
if ! command -v godot >/dev/null; then
  curl -sfLO https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip
  unzip -qo Godot_v4.8-stable_linux.x86_64.zip && rm Godot_v4.8-stable_linux.x86_64.zip
  ln -sfn /opt/tools/Godot_v4.8-stable_linux.x86_64 /usr/local/bin/godot
fi
if ! command -v blender >/dev/null; then
  curl -sfL https://download.blender.org/release/Blender5.3/blender-5.3.1-linux-x64.tar.xz | tar xJ
  ln -sfn /opt/tools/blender-5.3.1-linux-x64/blender /usr/local/bin/blender
fi
command -v Xvfb >/dev/null || (apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -y -q xvfb)
# lavapipe (software Vulkan): without it Godot falls back to OpenGL (Compatibility), which has
# no SSAO/SSIL/SSR/SDFGI and 8 lights an object, so pictures would not show the real renderer
pk="mesa-vulkan-drivers libgl1 libxi6 libxkbcommon0 libsm6"
DEBIAN_FRONTEND=noninteractive apt-get install -y -q $pk >/dev/null 2>&1 || (apt-get update -q >/dev/null 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -q $pk >/dev/null 2>&1) || true
ls /usr/share/vulkan/icd.d/lvp_icd*.json >/dev/null 2>&1 || echo "WARNING: no lavapipe: Godot will render with OpenGL, not Forward+" >&2
sh "$HERE/tools/fetch-assets.sh"
# the crowd (step 5, life): MakeHuman's CC0 body, clothes, hair and skins, built into assets/life/people.bin
sh "$HERE/tools/fetch-people.sh" && (cd "$HERE" && blender -b --python blender/people_kit.py >/dev/null 2>&1 && python3 tools/people-tex-clean.py assets/life/people_tex || echo "people_kit.py failed: no pedestrians")
blender -b --python "$HERE/blender/street_kit.py" >/dev/null 2>&1   # assets/props/street_kit (step 3)
blender -b --python "$HERE/blender/life_kit.py" >/dev/null 2>&1     # assets/life/cars.bin: the vehicles, read without the resource loader (step 5)
(cd "$REPO" && pnpm install --frozen-lockfile >/dev/null 2>&1 || pnpm install >/dev/null)
"$HERE/tools/payload.sh" 12345 natural city village "$HERE/assets/payload-natural.json"
"$HERE/tools/payload.sh" 12345 classic city village "$HERE/assets/payload-classic.json"
"$HERE/tools/payload.sh" 12345 natural city metropolis "$HERE/assets/payload-metro.json"
mkdir -p "$HERE/assets/hero" && blender -b -P "$HERE/blender/hero_kit.py" -- "$HERE/assets/hero/hero.glb" >/dev/null 2>&1
"$HERE/tools/shell-dev.sh" /tmp/godot-dev
echo "ready: godot $(godot --version), $(blender --version | head -1); dev project /tmp/godot-dev; payloads in assets/"
