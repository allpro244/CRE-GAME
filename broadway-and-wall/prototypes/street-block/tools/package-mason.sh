#!/usr/bin/env bash
# THE BUILDING LIBRARY IN THE APP (broadway-and-wall/mason): puts mason_gd (class BwMason: whole buildings and rooftops
# drawn from rules; godot/mason.gd uses it) into a Godot project as addons/mason, and checks every file is where its
# .gdextension expects it.
#   tools/package-mason.sh <project dir> [--dry-run]   what export-shell-godot.sh calls: the Windows library, and the
#                                                      Linux one too unless QUICK=1
#   tools/package-mason.sh --linux <project dir>       for a development project (tests, pictures): the Linux library
#                                                      alone, no mingw needed
# A built library is kept in mason/gd/built with a stamp: the hash of all it was made of, and its own. While both hold it
# is used again; otherwise it is built (windows-build.yml carries the folder from one release to the next). FULL=1 builds
# anyway. MASON_GD_WIN / MASON_GD_LINUX: libraries built elsewhere, taken as given. CARGO_TARGET_DIR works as in cargo.
# --dry-run: no build; copies what is there and checks.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
M="$(cd "$HERE/../../mason" && pwd -P)"
GD="$M/gd"
WANT="windows linux"; [ -z "${QUICK:-}" ] || WANT="windows"
if [ "${1:-}" = "--linux" ]; then WANT="linux"; shift; fi
P="${1:?the Godot project folder}"
DRY="${2:-}"
[ -d "$P" ] || { echo "package-mason: FAIL: there is no project folder $P"; exit 1; }
A="$P/addons/mason"
# where each library lies, below mason/gd/built and below addons/mason/bin
declare -A LIB=([windows]=x86_64-pc-windows-gnu/mason_gd.dll [linux]=x86_64-unknown-linux-gnu/libmason_gd.so)
declare -A GIVEN=([windows]="${MASON_GD_WIN:-}" [linux]="${MASON_GD_LINUX:-}")

sha() { sha256sum | cut -c1-64; }

# All a library is made of, as one hash; fails when a file is missing. A file it embeds from any other folder belongs in
# this list too (build() looks). gd/rust-toolchain.toml pins the compiler; mingw's version is left out on purpose: a newer
# linker does not spoil a library that is already built.
made_of() {
  (
    cd "$M" &&
      { find -L src mats gd/src -type f -print0 &&
        printf '%s\0' Cargo.toml Cargo.lock gd/Cargo.toml gd/Cargo.lock gd/rust-toolchain.toml; } |
        LC_ALL=C sort -z | xargs -0 sha256sum &&
      sha256sum < "$HERE/tools/package-mason.sh" &&
      printf '%s\n' "${RUSTFLAGS:-}" "${CARGO_ENCODED_RUSTFLAGS:-}"
  ) | sha
}
# before any build: a source edited while cargo runs must not pass for one that was built
NOW=$(made_of) || NOW=""

# is the library $1 still what its sources make, and the file that was built?
kept() { [ -n "$NOW" ] && [ -s "$1" ] && [ "$(cat "$1.stamp" 2>/dev/null)" = "$NOW $(sha < "$1")" ]; }

build() {  # <windows|linux> <where to keep it>
  local out f other="" triple=()
  out="$(cd "$GD" && realpath -m "${CARGO_TARGET_DIR:-target}")"
  if [ "$1" = windows ]; then
    command -v x86_64-w64-mingw32-gcc >/dev/null || { echo "package-mason: FAIL: no mingw on this machine (x86_64-w64-mingw32-gcc), so no mason_gd.dll; the release's runner installs it (windows-build.yml)"; exit 1; }
    export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
    triple=(--target x86_64-pc-windows-gnu); out="$out/x86_64-pc-windows-gnu/release/mason_gd"
  else
    out="$out/release/libmason_gd"
  fi
  # cargo from inside mason/gd, so its rust-toolchain.toml is the one read. Cargo goes by the files' times and the stamp
  # by what is in them: our two crates are cleaned first, so a folder copied with its old times is never taken for built
  (cd "$GD" && cargo clean -q --release "${triple[@]}" -p mason -p mason_gd && cargo build --release "${triple[@]}")
  mkdir -p "${2%/*}"; rm -f "$2.stamp"; cp --remove-destination "$out.${2##*.}" "$2"
  # cargo writes down every file it read: one that made_of() does not count could change and nobody would notice
  for f in $(sed 's/^[^:]*://' "$out.d" | xargs realpath -ms); do
    case "$f" in "$M"/src/*|"$M"/mats/*|"$GD"/src/*) ;; *) other+=" $f" ;; esac
  done
  if [ -n "$other" ]; then echo "package-mason: WARNING: ${2##*/} is also made of$other: add it to made_of() in this script. Until then it is built again every time"
  elif [ -n "$NOW" ]; then echo "$NOW $(sha < "$2")" > "$2.stamp"; fi
}

for os in $WANT; do
  lib="${GIVEN[$os]}"
  if [ -z "$lib" ]; then
    lib="$GD/built/${LIB[$os]}"
    if [ -z "${FULL:-}" ] && kept "$lib"; then echo "package-mason: ${lib##*/}: nothing it is made of has changed, used again"
    elif [ "$DRY" = "--dry-run" ]; then echo "package-mason: ${lib##*/}: not what its sources make now (--dry-run: taken as it is)"
    else build "$os" "$lib"; fi
  fi
  [ -s "$lib" ] || { echo "package-mason: FAIL: $lib is not built"; exit 1; }
  mkdir -p "$A/bin/${LIB[$os]%/*}"
  # a new file in the old one's place: a Godot still running from this project keeps the one it opened
  cp --remove-destination "$lib" "$A/bin/${LIB[$os]}"
done

cat > "$A/mason.gdextension" <<'GDX'
[configuration]
entry_symbol = "gdext_rust_init"
compatibility_minimum = 4.1
reloadable = false

[libraries]
windows.debug.x86_64 = "res://addons/mason/bin/x86_64-pc-windows-gnu/mason_gd.dll"
windows.release.x86_64 = "res://addons/mason/bin/x86_64-pc-windows-gnu/mason_gd.dll"
linux.debug.x86_64 = "res://addons/mason/bin/x86_64-unknown-linux-gnu/libmason_gd.so"
linux.release.x86_64 = "res://addons/mason/bin/x86_64-unknown-linux-gnu/libmason_gd.so"
GDX
# it names only the libraries put here
for os in windows linux; do [[ " $WANT " == *" $os "* ]] || sed -i "/^$os\./d" "$A/mason.gdextension"; done
# Godot looks for new libraries only when the editor scans a project (--import, and so every export). A plain run reads
# them from this list, so a development project gets its line here
if [ "$WANT" = linux ]; then
  mkdir -p "$P/.godot"
  grep -qxF "res://addons/mason/mason.gdextension" "$P/.godot/extension_list.cfg" 2>/dev/null ||
    echo "res://addons/mason/mason.gdextension" >> "$P/.godot/extension_list.cfg"
fi

# every library the .gdextension names is where it says
bad=0
for res in $(grep -oE 'res://[^"]+' "$A/mason.gdextension" | sort -u); do
  f="$P/${res#res://}"
  if [ -s "$f" ]; then echo "package-mason: ok   $res ($(stat -c %s "$f") bytes)"; else echo "package-mason: FAIL $res is not in the project"; bad=1; fi
done
exit $bad
