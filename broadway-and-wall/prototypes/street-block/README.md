# Street block prototype — Blender + Bevy vs Blender + Godot

> **Decision (owner, 2026-12-15): Godot 4 is the engine for the whole renderer,
> with Blender for assets.** Measured on the owner's PC (RTX 5070 Ti, 1440p),
> the whole city ran 2.6-3.6x faster in Godot at every quality level (high: 221
> fps, slowest 1% at 131, against Bevy's 86 and 48) and loaded faster; Godot also
> looked better at street level and at dusk. Details: CITY_TEST.md. The Bevy
> viewers stay here as the record of the comparison.


A test, not game code. It answers one question for the owner: **which engine
should draw a walkable Broadway & Wall?** Both engines get the same block, the
same art, the same cameras and the same walking rules, so the only thing that
differs is the engine.

The block is real game data: **Rookwich, block 100019** (city seed 12345),
exported from the game's own city generator, with its eight lots, their
building classes, years, floor counts and setback tiers, plus the 28
neighbouring blocks around it.

```
tools/export-block.mjs   game city generator -> assets/block.json (local metres)
tools/fetch-assets.sh    Poly Haven textures and props (CC0) -> assets/tex, assets/props
blender/build_block.py   block.json + textures + props -> assets/block.glb (and optional Cycles renders)
bevy/                    Bevy 0.20 viewer: walk, or render shots.json
godot/                   Godot 4.8 viewer: walk, or render shots.json
shots.json               the five shared camera positions and the sun
shots/                   renders from each, named blender_cycles_*, bevy_*, godot_*
```

## Rebuild and run (on your PC)

```bash
cd broadway-and-wall/prototypes/street-block
node tools/export-block.mjs > assets/block.json
sh tools/fetch-assets.sh
blender -b --python blender/build_block.py
```

Walk it in Bevy (Rust toolchain needed):

```bash
cd bevy && cargo run --release
```

Walk it in Godot (Godot 4.8, first run imports the model):

```bash
cd godot && godot --path .
```

Controls in both: click to grab the mouse, WASD to walk, Shift to run, Esc to
release. You collide with the game's building footprints.

Render the comparison shots instead of walking:

```bash
cd bevy && cargo run --release -- --shots
```

```bash
cd godot && godot --path . -- --shots
```

```bash
SAMPLES=64 blender -b --python blender/build_block.py -- --render
```

## Performance test (Godot, on your PC)

A neighbourhood of the detailed block, 7 x 7 = 49 blocks (about half a square
kilometre at full street-level detail), with an on-screen counter: frames per
second, the slowest 1% of frames, draw calls, triangles and video memory.

Walk it (1 / 2 / 3 switch Low / Medium / High, G toggles flying with Q / E for
down / up, H hides the counter):

```bash
cd godot && godot --path . res://perf.tscn
```

Benchmark it: flies a fixed route (along the streets, then over the roofs) for
20 seconds at each quality level, prints the results and saves them to
`shots/perf_<your graphics card>.json`:

```bash
cd godot && godot --path . res://perf.tscn -- --bench
```

Add `--grid=9` for 81 blocks. Quality levels: **High** is the look in the
comparison shots (real-time bounced light, ambient occlusion, reflections, 8K
sun shadows); **Medium** drops the bounced light and reflections; **Low** also
drops ambient occlusion and glow, renders at 75% resolution and shows street
props only within 90 m. Godot simplifies distant meshes on its own at every
level.

In the window, **B** runs the same benchmark without the command line and
shows the results on screen (also copied to the clipboard); **F11** toggles
full screen; **Esc** frees the mouse, and a second Esc quits.

**As a stand-alone program** (nothing to install on the PC that runs it):
`tools/export-perf.sh` packages the test with Godot's export templates into
`out/BroadwayStreetTest-windows.zip` (a 210 MB .exe that opens full screen)
and a Linux build. Results are saved beside the .exe.

## What is in the kit

Everything on the block is built by `build_block.py` from the game's numbers:
recessed windows with sills, lintels, frames and a room with blinds behind
the glass; storefronts with bulkheads, lit interiors with shelves, signs in 3D
letters, awnings and a half-drawn shutter; apartment entrances with canopies,
lamps and house numbers; an office lobby behind precast columns; an industrial
loading door; bracketed cornices, parapets with coping, stair bulkheads, roof
water tanks and fire escapes. Sidewalks, kerbs, centre lines and zebra
crossings are drawn around every block.

Props are Poly Haven models (CC0): street lamp, fire hydrant, trash can,
window air conditioners, manhole cover, trash bags, utility box and a street
tree (thinned from 2 million triangles to about 64 thousand). Textures are
Poly Haven too (CC0): brick, limestone, precast concrete, pavement, asphalt,
kerb stone, shutter. Downloads are not committed; `fetch-assets.sh` gets them.

## Known gaps

- Screenshots in the cloud were rendered on a software GPU (llvmpipe), so
  they show the look, not the speed. Frame times only mean something on a
  real graphics card.
- Neighbouring blocks use a cheap facade (flush windows, no rooms behind the
  glass), on purpose: detail where you stand, less across the street.
- No cars, people or night lighting yet.
