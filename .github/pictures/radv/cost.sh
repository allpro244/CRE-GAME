#!/bin/bash
# cost.sh <shaders, by comma> [more: "--fix=name=value;…" --taa=0 --all --low]: what those shaders cost on a real card (Radeon RX 7900 XTX's
# compiler, no card needed), from the project at /tmp/dev: cycles of the worst path, as the driver's own statistics give them
H=$(cd "$(dirname "$0")" && pwd); B=/tmp/pics/radv; mkdir -p $B
[ -f $B/libfront.so ] || gcc -O2 -shared -fPIC -o $B/libfront.so $H/front.c -ldl -lpthread || exit 1
echo '{"file_format_version":"1.0.0","ICD":{"library_path":"/tmp/pics/radv/libfront.so","api_version":"1.4.318"}}' > $B/front_icd.json
export VK_DRIVER_FILES=$B/front_icd.json VK_ICD_FILENAMES=$B/front_icd.json RADV_FORCE_FAMILY=${FAMILY:-navi31} MESA_VK_WSI_DEBUG=sw MESA_SHADER_CACHE_DISABLE=true
unset VK_ADD_LAYER_PATH VK_INSTANCE_LAYERS
sh=$1; shift; gd=cost.gd; for a in "$@"; do [ "$a" = --low ] && gd=cost_low.gd; done
export FRONT_LOG=$B/cost-$$.stats; rm -f $FRONT_LOG
timeout 900 xvfb-run -a -s '-screen 0 640x480x24' godot --path ${DEV:-/tmp/dev} --rendering-method forward_plus --resolution 640x360 --script $H/$gd -- --shaders=$sh "$@" 2>&1 | grep -E "COST|^shader|SHADER ERROR|SCRIPT ERROR|   G|at: .*gdshader" | sed 's/^COST //'
rm -f $FRONT_LOG
