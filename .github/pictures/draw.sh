#!/bin/bash
# draw.sh: one job of request.json, in $JOB. Loads a town (or the piece of it that a camera sees), draws its views, keeps them in /tmp/pics/out.
#   name      names the job and its log
#   town      giant (the Great City) or natural (the small town)
#   cut       a view to cut the town to, as crop_view.py takes it; or "x,y,radius"
#   ref       a commit (all 40 letters of it) whose godot folder is drawn in place of this branch's
#   graphics, size, args, only      as tools/city-views.gd takes them
#   run       instead of views: commands for bash, in the street-block folder, with the project at /tmp/dev and results for $OUT
#   asks      requests as its --live takes them: "8|NAME:x,y,dist,yaw,tilt,hour,month,weather,lens;…", "old 8|…", "raw 8|…", "bare 2|…", "at=low 8|…"
set -uo pipefail
ROOT=$GITHUB_WORKSPACE; HERE=$ROOT/.github/pictures; P=$ROOT/broadway-and-wall/prototypes/street-block; S=/tmp/pics
get() { jq -r ".$1 // \"$2\"" <<< "$JOB"; }
name=$(get name x); town=$S/payloads/$(get town giant).json; cut=$(get cut ""); ref=$(get ref ""); gfx=$(get graphics ultra); size=$(get size 1600x900); args=$(get args ""); only=$(get only "")
mkdir -p $S/live/$name $S/lazy $S/out; cp $HERE/*.sh $HERE/*.py $S/live/; log=$S/live/$name.log
t0=$SECONDS; say() { echo "[$((SECONDS - t0)) s] $*"; }
( mkdir -p ~/tools && cd ~/tools && curl -fLsS --retry 3 -O https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip && unzip -qo Godot_v4.8-stable_linux.x86_64.zip && sudo ln -sfn ~/tools/Godot_v4.8-stable_linux.x86_64 /usr/local/bin/godot ) &
sudo apt-get update -q > /dev/null; sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q xvfb mesa-vulkan-drivers libgl1 libxi6 libxkbcommon0 libsm6 libjemalloc2 libvulkan-dev > /tmp/apt.log 2>&1 || tail -5 /tmp/apt.log
wait; say "machine: $(nproc) cores, $(free -m | awk '/Mem/{print $2}') MB; $(godot --version)"
gcc -O2 -shared -fPIC -o $S/lazy/liblazy.so $HERE/lazy.c -lpthread || exit 1
echo '{"file_format_version":"1.2.0","layer":{"name":"VK_LAYER_picture_lazy","type":"GLOBAL","library_path":"/tmp/pics/lazy/liblazy.so","api_version":"1.4.318","implementation_version":"1","description":"no stand-in pipelines","functions":{"vkNegotiateLoaderLayerInterfaceVersion":"vkNegotiateLoaderLayerInterfaceVersion"}}}' > $S/lazy/lazy.json
if [ -n "$ref" ]; then (cd "$ROOT" && git fetch -q --depth=1 origin "$ref" && git restore --source=FETCH_HEAD --worktree -- broadway-and-wall/prototypes/street-block/godot) || exit 1; say "the city of $ref"; fi
# the test project reads this commit's scripts
find /tmp/dev -maxdepth 1 -type l \( -name '*.gd' -o -name '*.gdshader' -o -name '*.gdshaderinc' \) -delete
for f in "$P"/godot/*.gd "$P"/godot/*.gdshader "$P"/godot/*.gdshaderinc; do ln -sfn "$f" /tmp/dev/$(basename "$f"); done
sed -e 's|run/main_scene="res://main.tscn"|run/main_scene="res://shell.tscn"|' "$P/godot/project.godot" > /tmp/dev/project.godot
if [ -d $HERE/art ]; then (cd $HERE/art && find . -name '*.xz' | while read -r f; do t=/tmp/dev/${f%.xz}; rm -f "$t"; xz -dc "$f" > "$t"; ls -la "$t"; done); fi
godot --headless --path /tmp/dev --import > /tmp/import.log 2>&1 || true; say "imported"
run=$(get run "")
if [ -n "$run" ]; then
  cd "$P"; export P OUT=$S/out TOWNS=$S/payloads VK_ADD_LAYER_PATH=$S/lazy; say "$run"
  timeout 3300 bash -c "$run" > $S/out/$name.txt 2>&1; r=$?; say "ended with $r"; tail -40 $S/out/$name.txt | cut -c1-240; exit $r
fi
if [ -n "$cut" ]; then
  case $cut in *,*,*,*) python3 -I $HERE/crop_view.py "$town" $S/town.json "$cut" "$(get pad 90)" ;; *) python3 -I $HERE/crop_payload.py "$town" $S/town.json ${cut//,/ } ;; esac || exit 1
  town=$S/town.json
fi
export VK_ADD_LAYER_PATH=$S/lazy LAZY_STATUS=$S/live/$name/lazy
( export LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libjemalloc.so.2 MALLOC_CONF="background_thread:true,dirty_decay_ms:500,muzzy_decay_ms:0,narenas:4,tcache_max:4096" VK_INSTANCE_LAYERS=VK_LAYER_picture_lazy
  exec xvfb-run -a -s "-screen 0 3840x2160x24" godot --fixed-fps 10 --path /tmp/dev --resolution $size --script "$P/tools/city-views.gd" -- --city=$town --out=$S/out --graphics=$gfx --settle=14 --live=$S/live/$name \
    --reflection-probes --photo --hide=lot_marks ${only:+--only=$only} $args ) > $log 2>&1 &
for i in $(seq 1 1500); do
  grep -q "^GRAPHICS" $log && break
  grep -qaE "Parse Error|Compilation failed|Killed" $log && { say "it broke while loading"; break; }
  [ $i -gt 20 ] && ! pgrep -f "live=$S/live/$name" > /dev/null && { say "it ended while loading"; break; }
  sleep 1
done
grep -q "^GRAPHICS" $log || { tail -60 $log | cut -c1-300; cp $log $S/out/$name.log; exit 1; }
say "the town stands"; bad=0
while IFS= read -r ask; do
  say "$ask"; timeout 2400 bash $S/live/send5.sh $name "$ask" | tail -12 || bad=1
  say "memory: $(ps -eo rss,comm --sort=-rss | awk '/godot/{print int($1/1024); exit}') MB"
done < <(jq -r '.asks[]' <<< "$JOB")
printf 'quit\n' > $S/live/$name/go; for i in $(seq 1 20); do pgrep -f "live=$S/live/$name" > /dev/null || break; sleep 1; done
grep -aE "SHADER ERROR|SCRIPT ERROR|Parse Error|Compile Error" $log | sort | uniq -c | head -12 | cut -c1-260
cp $log $S/out/$name.log; ls -la $S/out
ls $S/out/*.png > /dev/null 2>&1 || exit 1
exit $bad
