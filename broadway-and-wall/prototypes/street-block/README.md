# Street block prototype — Blender + Bevy vs Blender + Godot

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
