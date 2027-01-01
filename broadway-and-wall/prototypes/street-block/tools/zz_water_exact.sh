#!/bin/bash
# the look Before with the sea's old files and its new ones, the clock standing still; then the new look's flicker, and Low
cd "$P"; F="godot/sea.gdshader godot/sea_waves.gd godot/day_light.gdshaderinc"
mkdir -p /tmp/keep && cp $F /tmp/keep/
draw() {
  mkdir -p $OUT/$1
  xvfb-run -a -s "-screen 0 1920x1080x24" godot --fixed-fps 10 --path /tmp/dev --resolution 960x540 --script "$P/tools/zz_water_exact.gd" -- --city=$TOWNS/natural.json --lab=$OUT/$1 --graphics=max --settle=6 \
    "--views=xd:65,-624,915,141,-0.829,10.1,11,clear,40;xh:-235,-524,580,281,-0.555,10.2,11,clear,40;xpond:-300,660,110,30,-0.3,14,6,clear,50;xrain:330,-500,190,150,-0.22,15,6,rain;xjan:-235,-524,580,281,-0.555,13,1,snow,40" \
    "--views2=ld:65,-624,915,141,-0.829,10.1,11,clear,40;lh:-235,-524,580,281,-0.555,10.2,11,clear,40" > $OUT/$1/log.txt 2>&1
  echo "$1: $(ls $OUT/$1/*.png | wc -l) pictures in $SECONDS s"; grep -aE "SCRIPT ERROR|SHADER ERROR|Parse Error" $OUT/$1/log.txt | sort | uniq -c | head -5
}
draw now
git fetch -q --depth=1 origin 128df115e53414c67cbf8016963058b3b714e15f && git restore --source=FETCH_HEAD --worktree -- $F && git status --short -- $F
draw base
draw base2
cp /tmp/keep/* godot/
