# mason: whole buildings from rules

A small Rust library that draws a whole building at once: its body for a lot of any size and any number of floors, in
one of three shapes, with one of three street levels, in one of up to six finishes (materials), with a rooftop on it. It
draws the same building at three levels of detail, so a city of thousands stays light. Looks only: nothing here knows
about money, floor area rules or the save.

| Where | What |
|---|---|
| `src/mesh.rs` | the drawing board: boxes, prisms, glass, sweeps; the levels of detail |
| `src/d/KEY.rs` + `mats/KEY.txt` | one design: its rules, and its finishes |
| `src/kit.rs` | the parts ordinary buildings are put together from |
| `src/curtain.rs` | a wall of glass hung in front of the floors: panes, lines, fins, cut and rounded corners, the street level under it |
| `src/stack.rs` | a player's own steps: one stepped building in any design |
| `src/roofs.rs` + `mats/roof.txt` | the rooftops people use: garden, pool, court, farm, solar, cafe |
| `src/roofs/plain.rs` + `mats/roofplain.txt` | a city's ordinary roofs: old, mid, late (by the building's age), works, home |
| `src/fit.rs` | which way a design faces on a lot, the four corners it is bent to, its legs on an odd lot, and what it leaves free |
| `src/wing.rs` | a building on an L, a T or a U: the design's legs and how they join its main block |
| `src/roofs/yard.rs` | a small planted place at street level of any outline, in the colours of the rooftops |
| `src/out.rs`, `src/mats.rs` | from faces to what Godot draws |
| `src/main.rs`, `src/look.rs` | the tool `mason`: a quick picture, a count of triangles, a list of faces |
| `gd/` | the same as a Godot class, `BwMason`. A library of its own, so a change of looks never rebuilds the engine's |
| `../prototypes/street-block/godot/mason.gd`, `mason.gdshader` | who gets which building, streaming near, middle and far; the material |

    cargo test
    cargo run --release -- look out.png infill 23.4 33.4 9 1 1            # KEY width depth floors shape street
    cargo run --release -- look out.png infill 23.4 33.4 9 1 1 level=1 dist=600 finish=2 roof=pool
    cargo run --release -- look out.png infill 23.4 33.4 9 1 1 eye=6,-30,1.7 to=0,-16,3      # as somebody standing there
    cargo run --release -- stats infill 23.4 33.4 9 1 1
    cargo run --release -- look out.png infill 23.4 33.4 9 1 1 steps=3x2.1    # in steps of the player's own; also steps=4@0,9@3.5
    cargo run --release -- far gothic 28 24 20 1 1 finish=4,5,6        # is it the same building in the middle and far off?
    cargo run --release -- tones gothic 28 24 20 1 1 finish=4          # what colour its far-only parts should have
    cargo run --release -- strips battery flats                       # does a front have an upright strip of another colour?
    cargo run --release -- lot out.png infill "0,0 38,2 9,33" 9 1 1            # on a lot of any outline (metres east, north)

## A design

**What the owner likes** (2026-12-22): the ordinary buildings a city like New York is full of. One solid block, an even
rhythm of windows, a clear base and a clear top, in brick, stone, terracotta, steel or bronze. No design reads as two
buildings, on any lot; the bold ones are the exception (`mason.gd USUAL`).

**One wall a front** (2026-12-31): a bay window, a corner, a stair tower or a stack of balconies wears the brick or stone of
its wall, in every finish, and is told apart by its relief and its windows. A second colour may run ACROSS a building (a
base, a course, a top floor), or stand in every bay alike (piers, the panels between them), never up it in one place.
`mason strips [KEY ...]` lists the fronts that break this, worst first, and `cargo test` fails on them.

Most of those are put together from `src/kit.rs`: walls with windows of every pattern, piers, courses and cornices that turn
corners, whole street levels, balconies, fire escapes, bay windows, parapets and roofs. Each part draws its own three levels
of detail, so a design made of them is a recipe of 60 to 180 lines (`src/d/infill.rs` is a plain one, `prewar.rs` and
`tenement.rs` have more to them).

`pub fn build(m: &mut Mesh, lot: Lot) -> Info` in `src/d/KEY.rs`. The lot is centred on 0,0: x across the front (`w`), y
back (`d`), z up, metres. **South (-y) and east (+x) are the fronts the players see**; `fit.rs` turns them to the streets.
Stay inside the lot, except what a real building hangs over its pavement (a cornice, a canopy: up to 1.7 m).

`Info` says what was built: the floor area in m2; the flat roofs that are free (`Tray`, the main one first), where the
rooftop goes, so a design leaves those bare: parapet and paving, no plant; how high its own paving lies; its doors on the
streets, the main one first; and the blank boards over its shops, where the game writes the tenants' names.

The same lot must always give the same building: chance comes only from `pyrand::Rand` with a fixed seed.

## Lots of any shape

A design is drawn for a rectangle and then bent to four corners: the largest plot in the lot with none sharper than 62
degrees (`fit::seat`). These make the rest of the lot good:

* **An L, a T, a U**: each leg the plot leaves free is built on too (`fit::wings`, `src/wing.rs`), as a plain block of the same
  design with the same street level, walls and storeys: it runs into the main block, what either has inside the other is left
  out, and its roof is one with the main block's or stops at its wall. A leg is as tall as the main block's straight wall
  beside it, so it ends where that steps back; beside a signature tower it stays low. You write nothing for it: it comes from
  your design's row in `src/d/mod.rs` (`Plain { shape, edge }`) and from `lot.under`. Look at it with `mason lot`, and
  `cargo test` stands every design on an L, a T, a U and a leaning L.
* **A wedge or a notch**, too thin or too pointed for a leg: what is free is cut into outlines that bulge everywhere and each is
  paved and planted (`roofs/yard.rs`). A design is used where it covers 58% of the lot and more with its legs, its main block 45%
  (`mason.gd COVERED`, `MAIN`).
* **A long lot**: one building fills it, however long (`mason.gd LONGEST`): more bays of the same rhythm, never a second
  building beside the first. `cargo test` draws every fourth lot long, up to 190 m.
* **A narrow or shallow lot**: competitors build 40 floors and more on lots 12 m wide, which leaves a building of 9 m. Each
  design has its own least side, and one with steps toward the street its least depth (`FITS`). Before you lower
  either, run `mason fuzz KEY W0 W1 F0 F1 [deep=13]`: it draws hundreds of lots and names every fault. With `screen=5120` a true gap
  keeps its share, a row of pixels along an edge loses it.

## A player's own steps

`Spec::steps` turns any design but the signature towers into one stepped building (`src/stack.rs`): each step is the design
itself on that step's plan, cut free of its street level and its crown, closed with a parapet of its own materials and paved
as a terrace. Only the lowest has the street level, only the top one the crown and the rooftop. What a design has to say
about it is one row, `Plain` in `src/d/mod.rs`. Its own three shapes rest meanwhile. `mason fuzz KEY W0 W1 F0 F1 steps=7`
draws random steps no narrower than 7 m.

## No two alike

A skyline is known by its tall buildings, so from 12 floors up no two look the same while another look is free
(`mason.gd`, "no two alike"). It settles looks only: what a competitor builds, where and how high is the engine's business.

* Nobody but the player ever gets a signature tower whose kind already stands, the town's own and the player's counted.
  What the player picks stands as picked.
* Every other design comes in three shapes and up to six finishes. A tower takes the look whose nearest twin is the
  farthest away, and a design with no twin in sight goes before one that has one. In sight is 25 m for each floor.
  The same shape in other colours counts as a twin too, from nearer by (`ALIKE`). A design with a famous top of its own in
  each shape (`TOPPED`) counts as a twin in any colour, from as far as the top is seen.
* Showy designs (`FEW`: the great arch, the copper pyramid, the folded crown) stand twice in a town at most, and the old towers
  with a famous top (stone pyramid, temple, copper spire, steeple) four times, only in their own years and never on a long slab
  (`LONG`): on its tallest buildings of the right use, never under 12 floors. The town's tall ones are given their looks from the top down.
* A skyline has some of every colour (`TINT`, `MIX`): from 12 floors up red, brown and grey come up less, and buff, blue and
  green glass more; low streets keep their red brick. Neither a brown skyline nor a grey one: about a fifth of the tall towers
  are red or brown, a fifth buff. `TINT` says what colour each finish is, and `test/godot-mason.mjs` holds it to the desk's paints.
* What a building nobody designed becomes is chosen by `USUAL` (`_kinds`): for each use, the designs that suit its year and
  height, the ordinary ones often and the bold ones rarely; of the tall ones those the town has the fewest of first, the
  near ones counting most. **A new design belongs on that table**, or no building of the city ever wears it.
* A building saved with a style the designs took over has the design named for that style (`HEIRS`); one saved in a design
  that left the game stands in another (`src/godot/masonDesign.ts GONE`).
* A look is given once. The save knows nothing of it, so Godot keeps each campaign's looks in `user://looks/`.

`godot --headless --path godot --script $PWD/tools/check-looks.gd -- PAYLOAD.json [LISTS.json]` plays the building of a whole
game: a look that changes while the building stands, a signature tower that stands twice or a loaded game that looks
different is a fault, and it lists the nearest twins and how many towers kept older walls.

## Rooftops

A rooftop is a word and a number: `garden:48213`. The number, the lot's own, sets the plan, the paving, the planting and
the colours, so no two roofs are alike and one roof is always the same. `garden:48213:2` is plan 2 (from 0) whatever the
number says: a player's choice (`PLANS`, whose names are in `src/godot/masonDesign.ts`; `test/godot-mason.mjs` holds the
two together). `mason.gd rooftop()` says which building of the town gets what: ordinary roofs nearly everywhere, one
people use on a few of the taller homes, hotels and offices, never the same kind on neighbours.

## Levels of detail

`m.l` is 0 near, 1 middle (from some 330 m on High, 520 on Ultra), 2 far (900, 1,400). At those distances a pixel is
about 0.2 and 0.6 m. So:

* Boxes and prisms leave by themselves once their second-largest side is under 0.20 m (level 1) or 0.55 m (level 2).
* Everything else is the design's to thin out: curves with fewer segments (`m.pick(24, 10, 6)`), balusters and slats
  as one solid panel, planting as one low box of leaves, no door handles, no furniture at level 1, no planting under a
  metre at level 2.
* **Nothing may open a hole or change the outline or the average colour.** Where thin parts together make a tone (a
  screen of rods, a brick pier's joints), level 2 gets one flat face in their average colour, not nothing.
* Budgets for a middling building, triangles: near up to about 20,000, middle a quarter of near, **far 300 to 1,200**.
  A city shows a few dozen near, a few hundred middle, thousands far.
* `m.close_up(|m| ..)` is for the smallest pieces: only the closest view has them, and they cast no shadow.

## Finishes

`mats/KEY.txt` holds a block for each finish, starting `finish`; a line is `Name colour roughness metalness [grain]` or
`Name wall FAMILY tint` for glass (a family of `facades.gd`: `harbor` clear, `exchange` dark), or glass by name:

    Glass glass bronze office 5a4635        # its coating, what stands behind it, its metal

The coatings are `facades.gd GLAZING`; behind the glass is a `home`, an `office`, a `shop`, a `lobby`, or a `panel` of its
metal's colour (what is between two floors). Use it for all new glass: the pane mirrors the sky, no two panes are quite
alike, and there are rooms behind it. A grain (`brick`,
`block`, `board`, `leaf`, `gravel`) is what the shader draws close up; `lamp` shines after dark.

The seven contemporary curtain walls use `src/d/unit.rs`. To regenerate the extruded sections in `src/d/profiles.rs`,
run `blender -b -P blender/glass_profiles.py` from `prototypes/street-block`. A section starts and ends at the glazing.
Its vertices run from left to right so that the end caps can follow a recessed or bevelled nose.

    finish srgb
    Glass glass bronze office 5a4635 unit
    Span glass bronze panel 534844 unit

The optional `unit` suffix on office, home and panel glass selects the narrower seals and room treatment in
`glass_look.gdshaderinc`. The ordinary lobby and shop rows still draw the ground floor. The optional `srgb` on a finish
asks the Compatibility renderer to encode the painted faces for display. The high bit of a **paint** row carries this
flag. Mask it off when looking up the row, including when testing for leaves. Glass stores its flags separately.

The first block names every material. A later one says only what it changes, and the rest is the first's. A design has six,
or fewer where a sixth would only repeat; a signature tower has one to four.

* Each finish of a design is told from the others on a small picture: another wall, not another trim. Between them there is
  a light one, a dark one, a warm one and a cool one, and all are what a New York street has.
* **The game shows a colour about a third lighter than it is written**, and shaded walls bluer: `7d4637` looks like
  `b06050`, a slate blue is written almost grey, a copper green dark, and no wall is lighter than `d2c8b4`.
* A material only the middle and far levels wear (`WallF`, `Bay~`, `FarSh`) is the average of what stands there close up.
  `tones` says what it should be, `far` whether the building changes on the way out.
* The names and paints for the Build desk are in `../src/godot/masonDesign.ts` (`WHOLES`), and how often the town has each
  finish in `mason.gd COMMON`; `node test/godot-mason.mjs` tells when the three disagree.
