#!/bin/bash
# checks.sh [names]: the city's own checks without a window, four at a time; each one's last line, and the whole log in $OUT
cd "$P" || exit 1; mkdir -p $OUT
names=${*:-shaders pixel-share lighting thin-shadows desk preview city-facades distant-trees street-scale reflection-field street-sky detail-lens district cell-rests:$TOWNS/natural.json looks:$TOWNS/natural.json}
one() {
  n=${1%%:*}; a=""; [[ "$1" == *:* ]] && a=${1#*:}; t0=$SECONDS
  timeout 600 godot --headless --path /tmp/dev --script "$P/tools/check-$n.gd" -- $a > $OUT/check-$n.log 2>&1; r=$?
  echo "$n exit $r in $((SECONDS - t0)) s: $(grep -v '^ *at:\|godot-rust\|^Godot Engine\|^$\|WARNING\|leaked' $OUT/check-$n.log | tail -1 | cut -c1-190)"
}
export -f one; printf '%s\n' $names | xargs -P 4 -I{} bash -c 'one {}' | sort
