#!/bin/bash
cd /tmp/claude-0/s/622077186640/scratchpad/far
BW_SW=$3 timeout 1800 ./farstudy.bin play towns/$1 $2 $4 out/p-$1-$2-$3.json >> out/play.log 2>&1 || echo "FAILED $1 $2 $3 rc $?" >> out/play.log
