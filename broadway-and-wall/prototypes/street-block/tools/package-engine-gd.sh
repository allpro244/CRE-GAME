#!/usr/bin/env bash
# THE NATIVE ENGINE IN THE APP (RUST_PORT_PLAN.md phase 6): puts engine-gd (engine-rs as a GDExtension, for Windows
# and Linux) and the typed WebAssembly (the page's own Rust, ?iface=rs) into a Godot project that export-shell-godot.sh
# is about to export, and checks every file is where the .gdextension and the page expect it.
#   tools/package-engine-gd.sh <project dir> [--dry-run]
# Builds what is not built (cargo: the mingw cross-build for Windows; node tools/engine-rs.mjs --typed-web), or takes
# ENGINE_GD_WIN / ENGINE_GD_LINUX (the libraries) and TYPED_WEB (the typed web build's folder) as given.
# --dry-run: no build; copies what is already built and checks, so the step is proved where the release cannot run.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$(cd "$HERE/../.." && pwd)"
P="${1:?the Godot project folder}"
DRY="${2:-}"
GD="$APP/engine-gd"
WIN_LIB="${ENGINE_GD_WIN:-$GD/target/x86_64-pc-windows-gnu/release/engine_gd.dll}"
LINUX_LIB="${ENGINE_GD_LINUX:-$GD/target/release/libengine_gd.so}"
TYPED="${TYPED_WEB:-$APP/public/engine-rs-typed}"

if [ "$DRY" != "--dry-run" ]; then
  # cargo from inside engine-gd/, so its rust-toolchain.toml (the pinned rustc and the mingw target) is the one read:
  # with --manifest-path from elsewhere rustup takes the caller's folder's toolchain
  # after a fresh checkout cargo would rebuild both libraries from nothing (~5 min each): files unchanged since the
  # cached build get their old times back (keep-mtimes.sh), so only what changed is rebuilt
  MT="$GD/target/.src-hashes"
  bash "$HERE/tools/keep-mtimes.sh" restore "$MT" broadway-and-wall/engine-rs broadway-and-wall/engine-gd
  bash "$HERE/tools/keep-mtimes.sh" save "$MT.next" broadway-and-wall/engine-rs broadway-and-wall/engine-gd
  (cd "$GD" && CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc cargo build --release --target x86_64-pc-windows-gnu)
  # QUICK=1 (the Windows build): no Linux library, it is only for the Linux export and its smoke test
  [ -n "${QUICK:-}" ] || (cd "$GD" && cargo build --release)
  mv "$MT.next" "$MT"
  # the typed WebAssembly takes 3-4 min: rebuilt only when the engine's sources changed since the last one here
  ST="$APP/prototypes/street-block/.stamp-typed"
  SUM=$(cd "$APP/.." && { git ls-files -s -- broadway-and-wall/engine-rs broadway-and-wall/tools/engine-rs.mjs; git diff HEAD -- broadway-and-wall/engine-rs broadway-and-wall/tools/engine-rs.mjs; } | sha1sum | cut -c1-40)
  if [ -z "${FULL:-}" ] && [ -s "$TYPED/engine_rs_bg.wasm" ] && [ -f "$ST" ] && [ "$(cat "$ST")" = "$SUM" ]; then
    echo "package-engine-gd: the typed build is unchanged: skipped"
  else
    (cd "$APP" && node tools/engine-rs.mjs --typed-web) && echo "$SUM" > "$ST"
  fi
fi
NEED=("$WIN_LIB" "$TYPED/engine_rs_bg.wasm" "$TYPED/engine_rs.js"); [ -n "${QUICK:-}" ] || NEED+=("$LINUX_LIB")
for f in "${NEED[@]}"; do
  [ -s "$f" ] || { echo "package-engine-gd: FAIL: $f is not built"; exit 1; }
done

A="$P/addons/engine_gd"
mkdir -p "$A/bin/x86_64-pc-windows-gnu" "$A/bin/x86_64-unknown-linux-gnu" "$P/ui/engine-rs-typed"
cp "$WIN_LIB" "$A/bin/x86_64-pc-windows-gnu/engine_gd.dll"
[ -n "${QUICK:-}" ] || cp "$LINUX_LIB" "$A/bin/x86_64-unknown-linux-gnu/libengine_gd.so"
cat > "$A/engine_gd.gdextension" <<'GDX'
[configuration]
entry_symbol = "gdext_rust_init"
compatibility_minimum = 4.1
reloadable = false

[libraries]
windows.debug.x86_64 = "res://addons/engine_gd/bin/x86_64-pc-windows-gnu/engine_gd.dll"
windows.release.x86_64 = "res://addons/engine_gd/bin/x86_64-pc-windows-gnu/engine_gd.dll"
linux.debug.x86_64 = "res://addons/engine_gd/bin/x86_64-unknown-linux-gnu/libengine_gd.so"
linux.release.x86_64 = "res://addons/engine_gd/bin/x86_64-unknown-linux-gnu/libengine_gd.so"
GDX
# the page fetches the typed build from beside itself (src/engine-rs/typed.ts typedEngineBase: ui/engine-rs-typed/)
cp "$TYPED/engine_rs_bg.wasm" "$TYPED/engine_rs.js" "$P/ui/engine-rs-typed/"

# every library the .gdextension names is where it says, and the page's files are beside index.html's folder
bad=0
for res in $(grep -oE 'res://[^"]+' "$A/engine_gd.gdextension" | sort -u); do
  f="$P/${res#res://}"
  if [ -s "$f" ]; then echo "package-engine-gd: ok   $res ($(stat -c %s "$f") bytes)"; else echo "package-engine-gd: FAIL $res is not in the project"; bad=1; fi
done
for f in engine_rs_bg.wasm engine_rs.js; do
  if [ -s "$P/ui/engine-rs-typed/$f" ]; then echo "package-engine-gd: ok   res://ui/engine-rs-typed/$f"; else echo "package-engine-gd: FAIL ui/engine-rs-typed/$f"; bad=1; fi
done
exit $bad
