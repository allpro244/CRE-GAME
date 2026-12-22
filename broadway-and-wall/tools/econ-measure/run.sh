#!/bin/bash
# run.sh <patch name> [small|great]: plays this branch's engine with and without patches/<name>.patch and prints the
# difference. small: eight towns of 766 lots for 30 years; great: the largest city for 10 years, and four openings of it.
# Run on GitHub by the full suite's `only` input; nothing here is part of the game.
set -e; cd "$(dirname "$0")"; n=$1; mode=${2:-small}; export STATE_EVERY=0
build() { cargo build --release 2>&1 | tail -n 3; cp target/release/econrun ./$1; }
build before; (cd "$(git rev-parse --show-toplevel)" && git apply "$OLDPWD/patches/$n.patch"); build after
mkdir -p out/y_before out/y_after
if [ "$mode" = small ]; then
  for w in before after; do for i in 1 2 3 4 5 6 7 8; do echo "$w $i"; done; done |
    xargs -P 4 -L 1 sh -c './$0 towns/small $1 360 out/y_$0/s$1 2>&1 | tail -n 1'
  python3 cmp.py out/y_before out/y_after; python3 rowmet.py y_before y_after
else
  for w in before after; do echo "$w 777 120 out/yg_$w"; for s in 101 202 303; do echo "$w $s 1 out/yo_${w}_$s"; done; done |
    xargs -P 4 -L 1 sh -c './$0 towns/great $1 $2 $3 2>&1 | tail -n 1'
  python3 great_cmp.py before after
  python3 - <<'P'
import json
for f in ['yg_{}']+['yo_{}_%d'%s for s in(101,202,303)]:
    for n in('before','after'):
        w=json.loads(open('out/'+f.format(n)+'.jsonl').readline())
        print(f.format(n),'opening vacancy %',{k:round(100*v,1) for k,v in w['cityVac'].items()},'rent index',{k:round(v,3) for k,v in w['effRentIdx'].items()})
P
fi
