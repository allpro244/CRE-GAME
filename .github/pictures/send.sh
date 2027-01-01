#!/bin/bash
# send.sh <name> "<frames>|<views>": ask a session for pictures and come back when they are there (run it in the background).
# One request at a time: a second one waits until the first is answered.
S=/tmp/pics; d=$S/live/$1
exec 9>$d.lock; flock 9
rm -f $d/done; n=$(grep -c VIEW $S/live/$1.log); printf '%s\n' "$2" > $d/go.tmp; mv $d/go.tmp $d/go
while true; do
  [ -f $d/done ] && { grep VIEW $S/live/$1.log | tail -n +$((n+1)) | cut -c1-150; grep -E "SHADER ERROR|error:|Parse Error|SCRIPT ERROR" $S/live/$1.log | grep -v "Out of bounds" | sort | uniq -c | head -8; exit 0; }
  pgrep -f "live=$d" >/dev/null || { echo "session $1 ended"; tail -5 $S/live/$1.log | cut -c1-200; exit 1; }
  sleep 1
done
