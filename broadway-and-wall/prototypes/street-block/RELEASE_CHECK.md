# Release check: the Windows build, right first time

The owner gets one Windows build after the final merge, over a slow connection, so the build
is made and checked by one script, and nothing ships unless its smoke test passes.

## One run

From a cloud container on the latest `main` (the Godot city lives on main since PR #1379; the
prototype branch is retired). `git fetch origin main && git checkout --detach origin/main` first:

```
broadway-and-wall/prototypes/street-block/tools/bootstrap.sh      # once per container
bash broadway-and-wall/prototypes/street-block/tools/release.sh   # ~6 min warm, ~15 cold (bash, not sh)
```

`release.sh` does, in order, and stops at the first failure:

1. **Assets**: CC0 textures and props (`fetch-assets.sh`), the crowd (`fetch-people.sh`,
   `blender/people_kit.py`, `people-tex-clean.py`), the street kit, the life kit (cars),
   the hero. It fails if `life/people.bin`, `life/cars.bin`, `hero/hero.glb` or the street kit
   are missing.
2. **The game's UI**: `pnpm package:onefile` -> `dist/broadway-and-wall.html` (one file, ~13 MB).
3. **Export templates**: Godot 4.8 Windows and Linux release templates (downloaded once,
   ~1.3 GB, only the two needed are kept).
4. **godot_wry 1.0.2** (the web view that shows the game's panels; MIT).
5. **Export**: `tools/export-shell-godot.sh` -> `out-release/BroadwayAndWall-windows.zip`
   ("Broadway and Wall.exe" + godot_wry.dll + engine_gd.dll + mason_gd.dll + READ_ME) and `out-release/linux/`. The two Rust
   libraries are the engine (`package-engine-gd.sh`) and the buildings drawn from rules
   (`package-mason.sh`); each is built only when its own sources change.
6. **Smoke test**: the Linux build, headless under Xvfb, builds the game's default town and
   saves a picture. PASS needs `CITY loaded` and no `SCRIPT ERROR`, parse error, missing file
   or missing kit part in `smoke.log`.

Output: `out-release/BroadwayAndWall-windows.zip`, `release.log`, `smoke.log`, `smoke.png`.
Nothing is uploaded or published by the script.

## What the pack carries (checked 2026-12-15)

Every `.gd`, `.gdshader`, `.gdshaderinc` (except the old `main.gd`/`perf.gd`); `tex/`, `props/`
(incl. `street_kit/`), `kit/` (incl. `site_*`, `ghost_words.png`), `life/` (`people.bin`,
`cars.bin`, car glbs, `people_tex/`), `hero/hero.glb`, `ui/index.html`,
`city_view.json`. The class_name cache (`LifeMeshes`, ...) comes from an editor scan the export
script runs before exporting. Non-resource files ride on the include filter
(`*.json, ui/*.html, life/*.bin`).

## Known, harmless in the smoke log

- `ALSA ... ` and one `ERR_CANT_OPEN` right after it: no sound card in a container.
- `Object 'WebView' already has member 'set_visible'`: godot_wry 1.0.2 registering against
  Godot 4.8; the web view still loads.

## Size

The export recompresses textures the scripts load themselves (wall arrays, people), which
import lossless (~1.5-2 MB a 1024 px photo), as lossy WebP q 0.8 in the build only: the same
memory once loaded, a third of the download. VRAM-compressed textures (S3TC/BPTC) ship once;
there are no ETC2/ASTC copies, and the sources are already 1024 px. The biggest single item
left is the street tree mesh (props/tree_small_02, 56 MB imported): streets is decimating it.

## Numbers from main (2026-12-15, main d9601552 + the wet-streets commit)

| | |
|---|---|
| Windows zip to send | 122 MB |
| Windows exe | 249 MB |
| Smoke test, CITY loaded (lavapipe, assets rebuilt) | 12.2 s |
| Whole run, assets already fetched | ~6 min |

## Numbers (2026-12-15, prototype 10391e2b, before the final merge)

| | before | with lossy WebP |
|---|---|---|
| Windows zip to send | 255 MB | 167 MB |
| Windows exe | 376 MB | 288 MB |
| Smoke test load (lavapipe) | 4.9 s | 4.4 s warm, 6.3 s cold (walls rebuilt) |
