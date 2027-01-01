#!/bin/bash
# send4.sh <name> "<request>": as send.sh, for a session started with start4.sh. Asks again until the request's pictures left nothing out
# (up to a dozen draws in a frame before the last are let pass: a thing met for the first time; the picture is the last frame).
S=/tmp/pics; d=$S/live/$1; t0=$SECONDS; o=$d/send4.$$; whole=0
st() { python3 -I $S/live/lazy_state.py $d/lazy; }
exec 8>$d.lock4; flock 8
for i in $(seq 1 12); do
  a=($(st)); q="$2"; had=${b[4]:-0}
  [ $i -gt 1 ] && [ $whole = 0 ] && [[ "$q" == *"|"* ]] && { h="${q%%|*}"; q="${h% *}"; [ "$q" = "$h" ] && q="" || q="$q "; q="${q}3|${2#*|}"; }      # (only to ask for what is missing)
  bash $S/live/send.sh "$1" "$q" > $o 8>&- || { cat $o; rm -f $o; exit 1; }
  b=($(st)); out=$(( ${b[1]} - ${a[1]} ))
  if [ $out -le 12 ] && { [ $out = 0 ] || [ ${b[2]} -lt $(( ${b[0]} - 1 )) ]; }; then
    if [ $i = 1 ] || [ $whole = 1 ]; then cat $o; rm -f $o; echo "whole at try $i after $((SECONDS - t0)) s (pipelines built ${b[4]}, stand-ins skipped ${b[3]}, draws let pass $out)"; exit 0; fi
    whole=1; continue
  fi
  # (a draw or two in every frame whose pipeline never comes, while nothing new is being built: as whole as it gets)
  if [ $i -gt 1 ] && [ $(( ${b[4]} - had )) -le 12 ] && [ $out -le $(( 2 * (${b[0]} - ${a[0]}) + 2 )) ]; then
    cat $o; rm -f $o; echo "whole but for $out draws in $(( ${b[0]} - ${a[0]} )) frames, at try $i after $((SECONDS - t0)) s (pipelines built ${b[4]})"; exit 0
  fi
  whole=0; n=${b[4]}; still=0
  while [ $still -lt 4 ]; do sleep 1; b=($(st)); if [ "${b[4]}" = "$n" ]; then still=$((still + 1)); else n=${b[4]}; still=0; fi; done
  echo "try $i: $out draws left out, pipelines built ${b[4]}, $((SECONDS - t0)) s"
done; cat $o; rm -f $o; echo "STILL LEAVING OUT"
