#!/bin/bash
# several seeds of fuzz.mjs at once: many.sh "<seeds>" <months> <hostile> <jobs>
for s in $1; do echo $s; done | xargs -P ${4:-3} -I{} bash -c '
 s={}; M=(2500000 20000000 60000000 300000000 5000000); export MONEY=${MONEY:-${M[$((s%5))]}}; [ $((s%2)) = 0 ] && export SETUP_JSON="{\"inherit\":4}"
 SEED=$s MONTHS='$2' HOSTILE='${3:-0}' NO=1 node --max-old-space-size=3000 tools/breakage/fuzz.mjs > ${LOGS:-/tmp/breakage}/run-'${3:-0}'-$s.log 2>&1; echo "seed $s exit $?"'
