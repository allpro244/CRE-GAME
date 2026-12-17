#!/usr/bin/env bash
# Lets cargo reuse a cached target/ folder after a fresh git checkout (the Windows build on CI).
# A checkout stamps every file with the time of the checkout, so cargo sees all sources as newer than the cached
# build and rebuilds everything (~5 min for each engine library). `save` records each tracked file's content hash
# with the time the build started; `restore` gives every file whose content is unchanged since then that old time
# back, so only the files that really changed are newer and only what depends on them is rebuilt.
#   keep-mtimes.sh save    <manifest> <dir>...   (before the build)
#   keep-mtimes.sh restore <manifest> <dir>...   (after a checkout, before the build)
set -euo pipefail
cmd="$1"; man="$2"; shift 2
root="$(git rev-parse --show-toplevel)"
cd "$root"
case "$cmd" in
  save)
    mkdir -p "$(dirname "$man")"
    { date +%s; git ls-files -s -- "$@" | awk '{print $2, $4}'; } > "$man.tmp"
    # a file edited but not committed has no matching hash: it is left as it is (newer), which is safe
    mv "$man.tmp" "$man" ;;
  restore)
    [ -s "$man" ] || { echo "keep-mtimes: no manifest at $man: full build"; exit 0; }
    t=$(head -1 "$man")
    n=$(tail -n +2 "$man" | sort > /tmp/keep-mtimes.old; git ls-files -s -- "$@" | awk '{print $2, $4}' | sort | comm -12 - /tmp/keep-mtimes.old | cut -d' ' -f2- | tee /tmp/keep-mtimes.same | wc -l)
    [ -n "$(git status --porcelain -- "$@")" ] && echo "keep-mtimes: uncommitted changes are kept newer"
    # skip files with uncommitted edits: their tracked hash matches but the content does not
    git status --porcelain -- "$@" | awk '{print $NF}' | sort > /tmp/keep-mtimes.dirty
    sort /tmp/keep-mtimes.same | comm -23 - /tmp/keep-mtimes.dirty | while IFS= read -r f; do touch -d "@$t" -- "$f"; done
    echo "keep-mtimes: $n unchanged files set back to $(date -u -d "@$t" '+%F %T') UTC" ;;
  *) echo "keep-mtimes.sh save|restore <manifest> <dir>..."; exit 1 ;;
esac
