# City generator, next: Natural streets (beta)

Branch `citygen-next`. Opt-in only: a setup choice **Streets: Classic / Natural (beta)**.
Classic stays the default until the owner says otherwise. Code: `src/citygen/natural.mjs`
(the network) and `naturalTown()` in `src/citygen/citygen.mjs` (the network into blocks).

## 1. The complaint, and why it happens

> "it currently feels like there are different templates in the city generation and its a
> very not visually appealing hard line, it doesn't feel natural"

That is literally how the classic generator works:

- **Each district picks a template** from a menu: organic / chamfer / superblock / curvi /
  radial / lattice (`island.mjs` `kindFor`, ~l.1150-1230; builders in `citygen.mjs`
  `latticeDistrict`, `curviDistrict`, `radialDistrict`, `organicDistrict`).
- **Districts sit on 1-3 "surveys" deliberately set 24-90 degrees apart** (`island.mjs`
  THE SURVEYS, ~l.1000-1130), so neighbouring districts' grids meet at large angles.
- **The district partition is a BSP of straight half-planes**, and each district's grid is
  clipped to its leaf. Where two leaves meet there is a straight cut, often drawn as a
  narrow "seam" reservation (`cfg.diagonals[0 .. plan.seams)`).

So every town is a quilt: a rotated grid in the middle, differently-angled grids round it
meeting at straight seams, and a radial fan stamped wherever the radial template landed.
No amount of tuning the bands changes that; the structure is the template.

## 2. The method

One street network for the whole island, grown from the land and from history.

1. **A street-direction field** (a 2-D tensor field, as in Chen, Esch, Wonka, Müller &
   Zhang, *Interactive Procedural Street Modeling*, SIGGRAPH 2008, and the open-source
   MapGenerator that follows it). At each point the field is a weighted sum of basis fields:
   - **shore**: streets run along the water and straight up from it (falls off over ~150 m);
   - **the old town**: rings and spokes round the landing (the harbour head, a little
     inland), over a walking-town radius of 250-420 m, faded out at its very centre so the
     spokes do not knot;
   - **each district's survey**: a grid at its bearing, weighted by a Gaussian blur
     (sigma 170 m) of that district's ground, so one survey turns into the next over a few
     hundred metres instead of at a seam. Planned (lattice/chamfer/superblock) districts are
     held to their grid hardest, the old town least;
   - **squares and boulevards**: streets frame a square and meet a boulevard square on;
   - **creeks**: like a small shore;
   - **wander**: a slow rotation (waves 260-560 m long), +-22 degrees in the old town and
     +-4 in surveyed ground (the North End against the Back Bay).

   A tensor field cannot tell a grid at 0 degrees from the same grid at 90 and would cancel
   them, so each survey is entered at whichever of its two directions lies nearer the field
   already there, with its two block pitches swapped to match.
2. **Arterials first, then streets** (Chen et al. sec. 5): streamlines of the two families
   are traced by RK2 in 5 m steps from the landing and the cores, at four times the block
   pitch, then the ordinary streets at the block pitch the districts already draw (their
   `stPitch`/`avePitch`, so block sizes stay the calibrated ones). Each family takes the
   survey's short pitch as far as it runs along the survey's streets and the long pitch as
   far as along its avenues, blended harmonically (a family at 45 degrees to a 78 x 300 m
   survey is laid ~124 m apart). A line stops at the shore, at a square's frontage, at
   standing water, or within half a spacing of another line of its family (Chen et al.'s
   own 0.5); new seeds are dropped a spacing to each side and, for the other family, along
   it, and are not started within 0.6 of a spacing of a street.
3. **Blocks from the street graph**: streets, the shore and every square's frontage road are
   noded into a planar graph; dangling ends reach forward up to 3/4 of a block to meet the
   next street, the rest are pruned; the faces are the blocks. A slightly bent face is
   straightened (the street gets the metre or two), a really concave one is cut from its
   reflex corner by a new cross street, an over-large one is cut to the local block size.
4. **Everything after that is the classic pipeline, unchanged**: `claimCell` (shore, parks,
   boulevards, ponds), `pushBlock` (now told each edge's street — arterials are 18-30 m
   between building lines, ordinary streets the district's own width), the wedge rule, the
   frontage plat, land use, settlement order, massing, the map layers.

**The landing square.** Natural towns start at the landing (the harbour head, ~150 m
inland toward the core) and get a 60 x 44 m market square there unless a programmed park
already sits within 150 m: Dock Square's order of size, squared to the shore. It is where
the old town's roads converge, and without it they knot into wedges.

**Squares, boulevards, downtown.** A square pulls the streets square to itself for about
two blocks (weight 3, 170 m), a boulevard for a block and a half either side, so the blocks
it cuts are clean trapezoids; downtown's survey is held hardest (weight 1.8 against 1.25 for
other planned districts). **Slivers are merged**: a graph face under 40% of the local block
or narrower than 30 m on average is merged into the neighbour it shares the most street
with (the street between them is not built), never across the shore or a square.

**Street names.** Each traced street is named once, end to end: arterials take the island's
avenue names, longest first; other streets a name from the pool of the district their
middle runs through; no name twice. A lot's address is the street its longest kerb-line
edge faces (else its nearest named street) and a number along it, rising away from the
landing, two numbers per 2.2 m (a hundred to a ~110 m block), odd left, even right; no
address repeats. **Needles.** Where streets cross under 45 degrees the block's point is cut
off square where it is 18 m across and paved as a traffic island (also on the inset, where
unequal half-streets can make a new point), and a needle lot at the slanted end of a row is
merged into its neighbour.

**Party lines.** A face too concave to be one convex block is cut into convex pieces only
because the lot cutter wants convex blocks; the cut is a party line between two halves of
one block, so it pays no street, and a half whose long side is that line is platted as one
row of full-depth lots rather than two rows back to back.

**Estates** (the superblock district) are cut to their own slab size, and their ordinary
streets take the town's median street width — in classic only the estate's ring road is
22-25 m wide.

What is kept: the coast, the districts' roles and flavours, park and boulevard programmes,
civic sites, streams, demand, every name. What is dropped in Natural mode: the survey seam
reservations (the hard lines), and the radial/curvi/chamfer templates as stamped shapes.

Every shape number in `natural.mjs` is commented as calibrated (block pitches, street
widths, which are the districts' own) or set by eye on the six seeds below (falloff radii,
wander, the 0.62 stop distance).

## 3. Before / after (same coast, same seed, same districts)

Rendered with the setup screen's own drawing (`platPreview.mjs`), City size unless noted.
Left: Classic. Right: Natural.

Seed 2967923640 "New Wickmoor", Great City — the owner's screenshot:
![](docs/citygen-next/pair-giant-2967923640.jpg)

Seed 2967923640, City:
![](docs/citygen-next/pair-2967923640.jpg)

Seed 1 "Barrworth Landing":
![](docs/citygen-next/pair-1.jpg)

Seed 20261 "Stanton Bight":
![](docs/citygen-next/pair-20261.jpg)

Seed 555 "Yarcott Roads":
![](docs/citygen-next/pair-555.jpg)

Seed 3252 "Barrmere Point":
![](docs/citygen-next/pair-3252.jpg)

Seed 481923 "Stancliff Landing":
![](docs/citygen-next/pair-481923.jpg)

Measured on the prototype (City size; `tools/platlib.mjs`):

| seed | lots classic | lots natural | change |
|---|---|---|---|
| 2967923640 | 951 | 1047 | +10% |
| 1 | 1453 | 1440 | -1% |
| 20261 | 1384 | 1124 | -19% |
| 555 | 1191 | 1142 | -4% |
| 3252 | 1076 | 1048 | -3% |
| 481923 | 999 | 981 | -2% |
| 2967923640 Great City | 3876 | 4218 | +9% |

Sharp corners (interior angle under 30 degrees), six seeds above: natural blocks 24 → 0
after the needle rule; lots 57 → 11 natural (classic: 100).

`test/plat.mjs` on its twelve pinned seeds (City): lots 13,257 classic → 12,632 natural
(-5%); sliver 0% and spikes 0% in both; street share (pavement per unit of block) median
1.61 classic → 1.48 natural; largest unprogrammed void the same (a park apron, 14,943 m2).
Land use still follows demand: in the top 15% of lots by demand, office is 51% / 40% / 54%
of lots on seeds 2967923640 / 555 / 1 (classic 44% / 40% / 48%), and the town's office
floor area is within -21% / +17% / +3% of classic.

Lot counts stay inside the classic town-to-town spread (the economy's calibration reads lot
count and area per size preset), and the natural network leaves less unprogrammed asphalt
at the shore than classic. Generation takes ~1.5x as long (0.8-1.6 s per City island).

## 4. Phases

1. **Prototype (done)**: the network, blocks and lots through the classic pipeline,
   `makeCity(..., { streets: "natural" })`; before/after images.
2. **Build-out behind the option**: the setup choice; stored with the run (`GameSetup.streets`,
   `GameState.cityStreets`, passed to `makeCity` on every rebuild, like `cityParks`);
   plat preview; water crossings (streets bridge creeks at the island's bridge sites);
   squares at the landing; street naming along the real streets; arterial widths and marking;
   tests (`city-accept`, `citygen-variety`, invariants, `playable-loads`) on Natural cities;
   a scripted few-year playthrough on a Natural town with no page errors.
3. **Draft PR "City generator: Natural streets (beta)"**, merged from main regularly.
4. **After the owner has looked**: the default, and retiring the seams/templates if Natural
   becomes the only generator.

## 5. Risks

- **Economy calibration**: lot count and mean lot size per size preset move a few per cent per
  seed (table above). Within the classic spread, but the default must not change until the
  owner decides; Classic towns are byte-identical (the option is a separate branch of the code).
- **Saves**: a Natural town must rebuild as Natural. The choice is stored with the run and an
  absent field means Classic, so old saves rebuild exactly. No `SAVE_VERSION` bump is needed
  for an additive optional field (to be confirmed against the save loader in phase 2).
- **Junction knots**: where several streets converge at acute angles a few small wedge
  blocks remain (the wedge and gore rules handle them; sliver % is 0).
- **Part of the network is cut, not traced**: where the field diverges, faces bigger than
  1.7 blocks are cut by straight streets to the local block size (classic's own
  `splitCells`). Visible as an occasional straight short street.
- **No inland water to bridge**: since plan 12 a generated town has no creeks or canals
  (owner's call), so "water crossings" is a no-op today; the field has a creek basis ready.
- **Small/odd blocks** near converging streets and a wiggly shore; the wedge rule and the
  gore rule already take the worst, sliver % is 0-0.1.
- **Performance**: ~1.5x generation time; Great City ~2.1 s. Acceptable for the setup preview
  (off-thread) but watched.

## 6. Plan 25: a bigger town is made of more city

Until plan 25 a town drew three to five districts, its parks and about ten stations first, and its size then stretched the
drawing: Great City was City seen through a magnifying glass. From plan 25 a Natural town larger than City gets more of
everything at the size it really is. Hamlet, Town and City are cut as before, and an older save keeps its own town.

- **Counts** come from the land, at Manhattan's density: neighbourhoods, parks, small squares, stations
  (`src/citygen/quarters.mjs`, with each source). A neighbourhood has a kind (lofts, tenements, rows, flats, an estate) that
  sets its blocks, lots, storeys and years, and its edges run down streets.
- **Centres**: the main downtown, a second one, sometimes a third, and a shopping street in each neighbourhood.
- **Height**: the ground at the centre was priced the same in every size, and every tower stopped at 4.5 times its plate's
  narrow side. Both now follow the size: dearer ground builds taller and slimmer, to the 7 to 1 the Empire State stands at.
  Above that the lot's own zoning stops it (63 floors at most).
- **Slips, promenade and ponds** keep their real size instead of being stretched with the shore.
- **World City** is sized by its lots: `stretchFor` in `src/citygen/index.mjs`.
