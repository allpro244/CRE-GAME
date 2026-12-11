# SKYLINE LOOK PLAN

The owner's target: the city should read the way a city-builder like Cities:
Skylines reads — a sunny, slightly miniature city you want to look at — on the
engine we have (three.js inside MapLibre), with every step made in code and
judged by screenshot. This file is the queue and the rules.

## How a step is judged

- **One reference set.** `seed 4242`, the same camera positions every round:
  downtown at the default camera, a street close-up, a skyline view, and the
  whole island. Before and after are always the same town from the same place.
- **One step per round.** Built, shot before/after, shown to the owner,
  approved or redirected. Nothing reaches `main` unapproved.
- **Quality-gated.** Anything that costs frame rate rides the existing graphics
  setting (Low / Medium / High). Low must stay as fast as it is today.
- **No fake numbers here either.** Looks only. Nothing in this plan is read by
  the engine; `test/design.mjs` and the baseline must not move because of it.

## The queue, by payoff

1. **Post-processing** (`src/map/real/post.ts`). One full-screen pass over the
   finished city frame: a warm, slightly saturated colour grade with a gentle
   S-curve; a soft bloom on bright surfaces (sunlit facades, lit windows at
   night); a tilt-shift band that blurs the top and bottom of the frame by how
   steeply the camera looks down and how close it is, so street views read as
   a model and the island view stays sharp; a light vignette. High: all of it.
   Medium: grade and vignette. Low: off.
2. **Lighting and sky.** A warmer, lower sun; a blue-tinted shadow fill instead
   of grey; softer shadow edges; the haze tinted to match the grade.
3. **Greenery.** Street trees on every block face, more species and sizes,
   planted yards behind houses, fuller parks. The single biggest softener of a
   grid in the reference look.
4. **Facade depth.** Parallax windows (reveals that shift with the view, no new
   geometry) and more real geometry on fronts and roofs — balconies, cornices,
   rooftop units — from the kit the renderer already has.
5. **Reflections.** Glass towers mirror the sky and their neighbours (reflection
   probes), so the glass reads as glass inside a look that supports it. The
   parked `claude/glass-prototype` branch's per-building glass tint returns here.

## Not in scope

Weathering and ageing (declined by the owner). "For lease" boards or banners
on buildings (declined by the owner, 2026-12-08; empty floors show as dark,
unblinded windows and that is all). Night or dusk visuals (the game has no
night mode). Engine changes of any kind.

## Progress

Reference set: Metropolis development, seed 4242, July (the game opens in
January: bare trees and winter yards are not the target look), shot only once
the city is fully built (`__three.live`) — earlier shots caught MapLibre's
placeholder extrusions.

- **Round 1** — post pass, lighting, greenery, window reveals, reflection
  probe. First Metropolis shots: tilt-shift and bloom far too strong, a yellow
  cast; toned down.
- **Round 2** — lawn-green yards and parks; soft-filtered shadows and a
  tighter shadow box (the rooftop "staircases" were shadow aliasing).
- **Round 3** — a patchwork of roof tones (black tar to white coat); stair
  bulkheads in the building's own material (the instance kind had not been
  flagged colourable, so every one was the same tan).
- **Round 4** — curtain walls reflect the probe brighter and stay glassy
  further off: blue glass rather than near-black stripes.
- **Round 5** — ambient occlusion (High only): a half-size distance pass of
  the city plus a street-level plane (MapLibre owns the real ground), distance
  taken per pixel, and a crease counted only where both neighbours of a pair
  stand nearer — so no grazing-angle banding and no silhouette halos.
  `?post=aoview` shows the term alone. Also back on PCFShadowMap: three r185
  retired PCFSoftShadowMap (the round 2 change had silently fallen back).
- **Round 6** — clear air over the view: the haze now starts past the camera's
  focus (0.85× its distance, was 0.35×) and takes only the far city; a lower
  cap. The skyline keeps its colour instead of fading to milk.
- **Round 7** — punched windows (masonry and panel fronts, not curtain walls)
  take a modest sky tint, stronger looking down; blinds and curtains as drawn.
  The old city's windows read as glass rather than black holes, without the
  washed-out look of the parked glass prototype.
- **Round 8** — market squares and batteries are laid in stone courses (a
  generated `bw-grain-setts` pattern at double pixel density, so a flag is a
  flag and not a car-length slab); the centre of the reference view was one
  flat beige field.
- **Round 9** — cost: the occlusion distance pass is redrawn only when the
  camera moves (or every half second for the traffic), not on every one of
  the ~30 repaints a second the cars cause; and the paving fades in only at
  street zoom, where a pattern drawn at a fixed screen size reads as stone.
- **Round 10** — night: each window draws its own lit/dark and lamp colour
  from its cell hash (about half dark; warm tungsten, a few cool
  fluorescent), so a tower at night is a field of rooms rather than one lit
  slab. `shoot-design.mjs` gained `dusk=` for night review shots.
- **Round 11** — night streets: every street lamp throws a soft warm pool on
  the carriageway (an additive `glow` instance per lamp, opacity following the
  hour; nothing by day).
- **Round 12** — livelier streets: traffic every ~24 m of kerb (was 34), a
  walker every ~12 m of footway (was 16), both still thinned by the street's
  demand, the hour and the graphics setting (applyCrowd). Walkers were held
  short of the first try's 9 m: a figure is a pixel at the default camera and
  every one is stepped each frame.
- **Round 13** — balconies on every apartment front whose original family
  carries them (via `baseOf`, so the pattern book's later families count),
  now including stack-bond brick, rainscreen, timber and new limestone; and
  up post-1990 glass apartment towers in alternate stacks. Review shots now
  use exact cameras (`z=`, `pitch=`, `bear=` in `shoot-design.mjs`), so two
  builds frame identically.
- **Round 14** — moonlight: after dark the key light is weak and cool rather
  than off, and the sky fill dims less, so roofs and walls keep their shape
  under the lit windows.

### Cost and robustness check (after round 13)
Median frame time in the software renderer this work is reviewed in (no
GPU, so only the ratios mean anything): session start, High 7.7 s; now, High
10.1 s, Medium 5.5 s. The forced-repaint test redraws the occlusion pass every
frame; in play it is cached while the camera holds still. A quality ×
time-of-day sweep (seeds 101, 2024, 31337, 777; High and Medium; day and
night) found one crash — `lotMassing` reading past the end of a lot outline —
fixed in #231; the sweep is clean since.
- **Round 15** — canal and slip water a stained teal (`CANAL_WATER`) with a
  weaker sky reflection: at full strength every canal read flat royal blue
  beside a turquoise sea. Judged on a default-size town (seed 101), the city
  most players start in.
- **Round 16** — golden hour: the finishing pass takes the low sun's warmth
  (`uGolden`, from the same dusk curve as the sun's colour): lit surfaces go
  amber, shadows a little violet. Noon and night unchanged.
- **Rounds 10, 11, 14 and 16 removed.** The game has no night mode: the hour
  is locked to afternoon (`MapView.tsx`, owner: "we don't need a night mode,
  that's pointless"), so per-room night windows, street-light pools,
  moonlight and the golden-hour grade were dead weight (the light pools cost
  an instance per lamp by day). Do not add night or dusk visuals.
- **Round 18** — road paint. The streets were bare asphalt (MapLibre's
  10 cm centre lines were under a pixel from every camera, and most streets
  had none). The 3D city now paints them (`buildMarkings`), by the carriageway
  measured kerb to kerb on the ground polygons: a dashed yellow centre line
  from 8 m, a double yellow with white lane lines from 15 m, and a stop bar
  before every junction. No paint inside a junction (a disc sized to the
  crossing streets, and wherever road continues past either kerb). The old
  MapLibre lane layers are hidden once the 3D city is up.
- **Round 19** — the roof kit. Roof plant was dropped at random spots at a
  random angle, plain tan or orange boxes and condensers with three studs
  (read as toy bricks). Now laid out square to the building's long wall with a
  clear margin and no overlaps: a stair bulkhead (door, hood, vent, dark
  membrane top in a light coping; brick-toned on brick) near the middle, a
  lift overrun beside it from ~6 storeys, a second stair on a big floor plate,
  a louvred plant room on an office or tower floor plate; packaged units with
  louvred coils and flush fan grilles in a row on one side, exhaust fans on
  the other; split condensers along a parapet; brick chimney stacks on
  pre-war masonry; New York tanks with hoops on a braced steel deck.
- **Round 20** — greenery. Out of leaf (November to March, and the game
  opens in January) a tree was its summer crown painted grey: khaki blobs
  down every street. Now the crown is cut to a lattice of twigs (an alpha
  mask over UVs wrapped round each foliage cluster) in dark bark tones, so
  the street shows through and the shadows are a tracery. Street trees run
  larger and more varied (mature 10-15 m on a wide footway). An in-town empty
  lot, MapLibre's flat lawn before, grows clumps of scrub along its edges and
  a self-seeded tree or two (a new `bush`, the same foliage and seasons),
  hung on the deed so they clear when it is built on.
- **Round 21** — relief on the fronts (option B of the owner's choice: real
  geometry on our own buildings rather than a bought model kit). Every
  punched window on a building up to 60 m gets a real sill under it, and on
  a masonry front a lintel or a hood over it, placed from the family's own
  painted window rectangle so it sits exactly under and over the opening;
  front and top faces only (the camera looks down), in their own mesh that
  Low leaves out. Shop fronts get a pier between every bay and a fascia
  under a projecting cornice, painted as one (shopkeeper green, black,
  oxblood, cream; bronze or dark aluminium uptown). Cost on High: 8.5M to
  9.9M triangles a frame, software renderer 8.2 s to 9.2 s.
- **Round 22** — balconies as the building would have them. They were one
  grey box on a few modern families, on the longest wall only, and built
  toward the inside of the wall (local +y), so most stood hidden in their own
  building. Now (`balconies`) on every street front, centred on the windows
  of the building's own floor grid (above a shop or a stone base too): a
  post-war slab carries stacks in alternate bays, in pairs or in every bay,
  with a concrete parapet before ~1985, a steel rail, or a glass rail after;
  a glass apartment tower after 1990 glass-railed stacks; a pre-war
  classical stone apartment house a balustraded stone balcony along the
  floor over the base and the floor under the cornice; a lower classical or
  Victorian front iron Juliet rails on its principal floors. Walk-ups keep
  their fire escapes. ~2,000 in Metropolis.
- **Round 23** — tall buildings step back. The 1916 setbacks covered only
  the pre-war masonry towers over 70 m. Now the white-brick apartment towers
  of 1946-61 over 70 m take the wedding cake too, and the 40-70 m masonry
  mid-rises of 1916-61 (deco, stone, terracotta, white brick, brick, buff)
  step once: a full-lot base to about two-thirds of the height, a terrace,
  the upper floors 3-5 m back (27 in Metropolis). Post-war towers over
  100 m rarely go up as a plain prism (2% from 10%; tiers more likely).
  A building the player designs keeps the player's choice: the design tab's
  Crown (Setback, Wedding cake) still decides it.
- **Round 24** — windows with real depth. The opening stopped at the
  pane: a dark rectangle with a painted jamb. Now an unshaded pane on a
  punched window (not curtain walls, not blinds or curtains) shows a room
  behind it by interior mapping: each pixel follows the eye's ray into a
  room the size of its bay and storey, 4 m deep, and takes the colour of
  the back wall, a side wall, the floor (wood or carpet) or the ceiling,
  dimmer with depth. It moves with the camera, so the window reads as an
  opening. Shader only, fades out past ~320 m with the other relief.
- **Round 25** — the ground round a building. About a third of every built
  lot is open (offices 40%, shops 37%, apartments 34%, industry 19%) and it
  showed the block fill, which went lawn-green in summer whatever stood
  there: a bank tower in a front lawn. Each built lot now lays its own ground
  (`lotGrounds`) by use and era: offices and shops a granite-flag plaza with
  trees in grates or planters along the front; apartment houses before 1940
  paved areaways and yards; from 1940 on mown lawn (seasonal, takes snow)
  with a paved walk from the street to the building and a tree or two on a
  big lawn; industry an asphalt work yard. Hung on the deed and collapsed
  away on demolition. The block fill itself now only reaches four tenths of
  the way to lawn green in summer.
- **Round 27** — behind the building (`backLot`). A back wall is one whose
  ground runs on as lot for 4 m or more. Pre-1940 walk-ups get fenced back
  gardens a house wide, each with a patio by the back door, a tree or shrubs,
  a flower bed and sometimes a shed; post-war apartments a parking lot in
  bays where the depth allows, else a lawn with benches and trees; offices
  and shops a service yard (asphalt, cars, dumpsters, a condenser); industry
  trailers and pallets. The lawn texture is mottled instead of striped, and
  no paved squares are dropped into lawns.
- **Round 28** — no two lawns alike. Each built lot's lawn draws one of
  eight grass tones (lush, ordinary, dry, yellowing, blue-green,
  sun-bleached, dark) and has its texture rotated and shifted; over all of
  it, two octaves of world-space noise (11 m and 38 m) lighten and darken
  the grass across lot lines. Shader and vertex colour only.
- **Round 29** — the edge of town. Empty lots outside downtown were tan
  gravel yards, hedged pastures and market gardens. Now each is an overgrown
  field (rough tussocky grass, scrub clumps thick toward the edges, young
  self-seeded trees, a broken fence) or an old surface lot (faded, patched,
  cracked asphalt with weeds in the cracks and ghost bay lines, an abandoned
  car or two). How far gone (`scruff`) follows demand: tidy at 60, rough
  below 30, derelict below 22, where four lots in ten are the old asphalt.
- **Round 30** — always afternoon, cloud shadows. `setDayPhase` now pins
  the hour to the calibrated day whatever it is passed (the owner: "absolutely
  no nighttime in this game"), so no caller can bring the dusk machinery back.
  Cloud shadows: what round 17 reached for, without drawing a cloud. A field
  of cumulus cells (~420 m, four octaves of value noise) at a 1,400 m base,
  sampled where each surface's line to the sun meets it, takes up to 55% (later 45%) of
  the sun's direct light (the sky fill is untouched), drifting at ~8 m/s. It
  rides the shared air hook (`addHaze`), so every lit material and the
  shadow catcher over MapLibre's ground carry it; the sea takes most of its
  shade from the catcher and gives up its glitter. Fair weather shades ~22%
  of the ground, more as the sky fills, none under a full overcast (no
  direct sun left to take); off on Low. Two faults found on the way: the
  noise sum bunches round 0.5, so the coverage threshold is fitted to its
  measured quantiles (a naive `1 - cover` shaded 7% for "34%"); and three
  uploads `cameraPosition` only to some material kinds, not the shadow
  catcher, which then painted the whole ground one shade — the field carries
  its own `cloudEye`. Measured against main on the reference camera: 5-15%
  darker in cloud-shaped patches over land and water.
- **Round 31** — mechanical floors. A modern or glass tower over 100 m (28+
  storeys) is broken every 16-24 storeys by a plant floor in its own louvred
  `@screen` wall (two storeys over 220 m), on the body's floor grid, so a
  tall slab reads as stacked blocks instead of one stripe. Masonry towers
  keep their plant in the setbacks and crown, as they did.
- **Round 32** — the clouds, finished. Close in, a cloud's soft edge spans
  the whole frame and reads as a smudge (and a passing one dims the building
  being inspected): the shade is full from the district view out and a third
  of it at street level. Far off, the air hides it as it hides everything
  else: gone by ~7 km, so the horizon is haze and not grey smears. The field
  moved to its own module (`clouds.ts`) so anything else that shows the sky
  reads the same cells. On the Metropolis default camera the open-water
  patches read as ink blots: the edge is now a broad penumbra (a cumulus has
  no hard edge and the sun is a disc) and the shade at most 45% of the sun.
  Clouds drawn into the sky itself (the finishing pass,
  where the distance pass shows no geometry above the horizon) were built and
  dropped: at the 70° pitch limit the sky is a sliver at the top of the
  frame even in a tall window, too little to judge or to be worth the pass.
- **Round 33** — wind in the trees. Every street tree's crown leans downwind
  with the square of its height above the fork (~10 cm at the top of a 7 m
  crown), in two slow periods phased by where it stands, so a row ripples
  instead of nodding as one. Vertex shader on the shared foliage material;
  bushes, near the ground, barely move.
- **Checked, not changed: the black towers.** The 1958 dark tower
  (`blackglass`) reads near-black from the play camera, which looked like a
  hole in the city. Tried as a dielectric (metalness 0.12, full sky probe):
  no measurable change on the reference shot, because a wall seen from above
  mirrors the street and the buildings opposite, not the sky, and 4% of a
  dark street is dark. That is what smoked glass looks like from a roof
  across the street; the look is right and stays.
- **Round 34** — oil-canning. Close in, a curtain wall read as one smooth
  mirror holding one smeared image of the city. No curtain wall is flat: each
  pane is set a fraction of a degree off true, so the reflection breaks into
  a faint grid of slightly different panes. Each glass pane's normal now
  tilts by up to ~2.5° from its cell hash (glass fronts only, faded out past
  ~320 m with the rest of the relief, where it would shimmer). Measured on a
  street camera: brightness spread across a glass tower's panes +2.5 (sd
  36.6 to 39.1) against +0.2 on a brick front used as the control.
- **Round 35** — no night, and the names under the lens. Night is gone from
  the code, not pinned off: the dusk state and setDayPhase, every night and
  golden-hour term in the light, lit-window emission and the `lit` attribute
  (occupancy was only ever shown as rooms lit after dark), the night veil
  over the ground, lamp glow and the park lamps' light pools, the post pass's
  uNight, the .bw-night label CSS. District and station names (the
  neighbourhoods) show only while the Demand lens is up.
- **Round 36** — winter. The owner: "winter used to be the prettiest part
  about this game, now it's the ugliest by far". Measured: snow lay only in
  a month the weather roll said it was snowing (~35% of winter months), so
  most Januaries were a summer city with the leaves taken off, and even under
  snow the roofs stayed grey (+0.2 albedo) and the harbour kept its summer
  turquoise. Now:
  - *A snowpack* (`cityVisuals snowCoverAt`): each snowfall adds to the
    cover, each month keeps a share (most in deep winter, little in March,
    none April-November). Lying snow in 36% of Decembers, 58% of Januaries
    and Februaries, 33% of Marches over 300 seeds x 20 years: Boston's
    winter. Flakes fall only in a snowing month.
  - *Snow that is snow*: flat roofs to ~0.7 albedo under full cover against
    the ploughed dark streets; gravel lots and yards under it, areaways and
    plazas shovelled grey, work yards ploughed; bare crowns and pines
    frosted.
  - *A winter harbour*: from December to February the sea's sand, shelf and
    deep colours, and MapLibre's shoal fill under the clear waterline, turn
    slate and steel-green, snow or not.
- **Round 37** — the waterline is a line. From the street the shore was a
  sawtooth: the sea's distance-to-shore field is a sweep over a land mask
  rasterised at ~2.6 m, so the waterline followed that raster's stairs (a
  step every 15-20 px at street zoom). Within four texels of the shore each
  texel now holds its exact signed distance to the nearest edge of the real
  rings (negative on the dry side, carried by a 6 m bias the shader takes
  off), so the filtered zero crossing falls on the true line. (Mitring the
  shore band corners in citygen was tried first, on the guess that the bands
  were the teeth: parcels hashed identically on six towns, and the teeth
  stayed — reverted.)
- **Round 38** — the occlusion's stepped rings. Every tree crown and
  building edge on the ground wore a blocky, banded dark ring (`?post=aoview`
  shows it plainly). Two causes: the distance pass ran at half resolution
  with nearest filtering, so along every silhouette a frame pixel read the
  distance of a 2x2 block that belonged to another surface; and only six of
  the twelve sample pairs were used, each worth a fixed sixth, so the shade
  came in six hard steps. Now the distance pass is full resolution (radius
  doubled in its texels, the same reach on screen) and all twelve pairs are
  taken. A per-pixel rotation of the pattern was tried and dropped: it hid
  the steps but left a grain on every flat plaza. High only, as before.
- **Round 17 (not merged)** — flat cloud sheets a few hundred metres up, seen
  only from the island view. Dropped: a flat sprite cannot be a volumetric
  cloud, and a lone hard-edged one read as an object, not weather. Branch
  `claude/skyline-r17` kept for reference.
- **Window reveals, traced (December 2026; owner: "I wish the buildings had
  more 3d depth on their facade")** — step 4's reveal used to be a darkened
  band at the jamb and a flat grey sill. Now `REVEAL_FRAG` follows the eye's
  ray into each punched opening and finds what it meets first: a jamb, the
  sill, the head or the glass.
  - The face it meets shows the wall folded round the opening's edge
    (`recessWall` samples the albedo, mask and pane maps there with explicit
    gradients, and paints it as `PAINT_FRAG` would).
  - That face is lit by its own normal (`recN`/`recK` at the normal stage),
    so the sill catches the sky and a jamb turns from the sun.
  - It is shaded where the head or a jamb stands between it and the sun
    (`directionalLights[0]`, up to 42% darker).
  - All of this is per pixel, every punched window at every height, and
    fades out with the rest of the relief (`farK`).
  - The view vector had been the wrong way round since step 4: three's
    `vViewPosition` already points from the surface to the eye, so
    `normalize(-vViewPosition)` showed the head instead of the sill, the
    near jamb instead of the far one, and the room's ceiling looking down.
    Found by tinting each face a debug colour; fixed.
  - Real geometry was tried first: a face with the openings cut out, the glass
    set back, and four reveal quads per window, up to 60 m. It looked right,
    but it took the city from 1.05 M to 1.78 M triangles, about 200 MB more
    vertex data. It was dropped for this.

- **Piers that stand out (December 2026, same request)** — `FamilySpec.pier`
  (half-width as a share of the bay, how far proud in metres) lays a real
  pier on every inner bay line of a wall run, its whole height: the painted
  pier as the front, two sides and a cap. That is four quads a bay whatever
  the height, so it costs about 3% of the city's triangles (1.048 M to
  1.080 M on the test city). The pier casts a sun shadow and breaks the
  silhouette.
  - Pattern book: Sullivan, Greek Revival antae, PWA, Stripped Classical,
    Gothic skyscraper.
  - Originals: deco and deco brick, terracotta, polychrome Gothic, cast
    iron, loft/warehouse, daylight factory, Brutalist fins.
  - Families whose columns stop at each floor (Beaux-Arts, Egyptian,
    Armory) are left painted.
- **Floor lines as ledges (December 2026, same request)** — the stone band
  or corbelled dentil course `facadeDetail` paints at the foot of every
  storey is now a real ledge. The painted band is its front and it has a lit
  top. It applies to the original families whose detail belt is `band` or
  `dentil`, and runs a little past each end of a wall run so two walls meet
  round a corner. It adds about 1.6% to the city's triangles (1.080 M to
  1.098 M on the test city).
- **Mullion caps and fins (December 2026, same request)** — the pier
  mechanism now also stands the curtain wall's caps off the glass, on the
  bay lines where `paintCurtain` paints them: stick-system pressure caps on
  `glass` (~10 cm), Seagram's bronze I-beams on `blackglass` (~16 cm), and
  the 45 cm aluminium blades on `fins`. The flush 1990s skins (blue, green,
  silver: structural silicone and mirror) and the horizontal bronze bands
  stay flat, as they are in life. About 0.6% more triangles (1.098 M to
  1.104 M on the test city).
- **Slab edges, egg-crate, eyebrows (December 2026, "go deeper")** — a
  census of the test city (2,848 storeys) showed where the flat walls were:
  brick 17%, precast 14%, loft/industrial 14%, buff 12%, 1950s modern 8%,
  metal panel 6%, daylight factory 5%. So:
  - the floor slab `facadeDetail` paints on a concrete frame (`slab`: loft,
    daylight factory, grid, white brick, Brutalist) is a real ledge ~10 cm
    proud;
  - the 1960s concrete `grid` gets columns as well, so it reads as an egg-crate;
  - `FamilySpec.brow` lays a sunshade the length of each storey just over the
    windows, on a share of a family's buildings: streamline moderne's eyebrows
    (60%, 35 cm) and the 1950s office's brise-soleil (35%, 55 cm). They're drawn
    with the sills, so they take the trim's paint and drop out on Low.
  Together about 1.1% more triangles (1.104 M to 1.116 M).
- **Pop-out window frames (December 2026)** — the 2010s metal-panel and
  fibre-cement fronts hang a box frame round some of their windows (40% and
  30%, 35 and 30 cm proud). Each frame has a head, a sill and two cheeks, and
  follows the stagger (`winJitter`) the texture paints the windows with: the
  same four-cell offset, by bay and storey parity. Each building has one colour:
  its frame's dark metal, white, or weathering steel. It is drawn with the sills
  (Low leaves it out). About 3.5% more triangles (1.116 M to 1.156 M), the
  most of any depth step, because every frame is eight quads.
- **Base course (December 2026)** — every wall that meets the pavement
  stands on a course of something harder than itself: granite or limestone
  under a masonry front (80 cm), a brownstone's own dark stone, or a concrete
  upstand under panel and frame walls (45 cm). It stands a few centimetres
  proud and never rises above the ground storey's sills. Shopfronts, lobbies,
  arcades and rusticated bases bring their own foot. About 0.8% more triangles.
- **The parapet is the wall going on up (December 2026)** — the parapet's
  outside face was the trim's cream, so every flat roof wore the same thick
  pale rim and the city read as a card model. Now the outside face is the
  wall's own material and paint, cut from the plain band between one storey's
  window heads and the next storey's sills (squeezed where the parapet is
  taller). The inside face is the roofing turned up it, and only the coping on
  top keeps the trim. Curtain walls keep their dark cap. No extra triangles.
- **Roof colours by era (December 2026, owner: "a variety of roof colors")** —
  flat roofs drew mostly white or cream, and post-war families had no dark
  membrane at all. `roofTone` now picks from the roofings each period actually
  laid, by share. Pre-war: fresh or weathered tar, gravel, tan or rose-buff
  cap sheet, aluminium silver, white coat. Post-war: white TPO, black EPDM,
  stone ballast, weathered tar, cap sheet, grey PVC. 2000s: white, grey PVC,
  black, planted. Industrial and glass towers get their own mixes.
- **Roof textures by roofing (December 2026, owner: "give the roofs their
  own textures")** — `roofKind` says which surface `roofTone`'s choice is:
  membrane (the old `roofTex`), gravel ballast (a dense speckle of stones,
  thinner in drifts), built-up tar (mottled flood coat, metre laps, cracks)
  or granulated cap sheet (metre-wide rolls, each a shade off, lap lines).
  The flat deck goes to `roof:<kind>`, a buffer whose material shares the
  membrane's colour (snow, season, the owner's gold) and differs only in its
  map. Everything that asked `=== "roof"` now asks `isRoof`.
- **Depth as a design choice (December 2026, owner: "a whole new dimension to
  design properties", with photos of 2010s mid-rises)** — `BuildingDesign.depth`
  is a "Depth" row on the Design tab (LookPicker), with these options:
  - Flat: strip the period's relief;
  - Floor bands: white slab edges at every floor;
  - Window frames: a box frame round every window;
  - Balconies: every bay of every upper floor, glass, steel rail or slab;
  - Deep grid: piers and spandrels cut from the wall's own solid strips, as an
    egg-crate;
  - Pop-out bays: boxes at a rhythm up the street front.

  `withDepth` swaps a family's relief for the chosen one on the building's own
  walls only. It is looks only today, but in life balconies, bays and deep
  surfaces cost money: pricing them is an engine change for later, with the
  owner's say.

- **Owner's notes, 2026-12-11.**
  - *"Too many buildings spawning with spires."* A mast or a spire is now the
    exception (`towerTop`): on a generated town 26 of 55 buildings over 45 m
    had a pointed top, now 6. The odds rise with height (8% under 100 m, 18%
    to 160 m, 35% above), a mast is scaled to its building, a deco crown takes
    a spire one time in five and only from 90 m, and a château or ziggurat
    flagpole is one in three. A crown the player names is always drawn.
  - *"The bloom is probably too much… want to see the city from a farther
    distance at a higher resolution."* Bloom is down about a third on High
    (0.35 → 0.24) and Ultra (0.22 → 0.15). The far city keeps a quarter of
    the model blur the foreground takes (High: the top of the frame; Ultra:
    everything past the focus), so the skyline behind the block in view reads.
  - The parking pad `backLot` lays behind post-war apartments, offices and
    shops was wound face-down and never drawn, so the cars stood on the lawn.
    It faces up now.
- **The ground model** (owner, 2026-12-11: *"I want to get more thoughtful
  about what we do with the land surrounding buildings, right now it is often
  grass, and looks off"*). About a quarter of every built lot is open
  (offices 21%, shops 25%, housing 26-29%, industry 25%, measured on three
  towns), and `lotGrounds` laid all of it as lawn except industry's, with a
  strip of paving along the street. Round 26 had gone the other way (one
  paving over the whole lot) and that read wrong too: the fault is one
  surface, not which one. `lotGround` now lays each lot as the few places its
  open ground really is:
  - *The yard*, by use, age and district (the lot's demand score: 62+ is
    downtown, under 38 the edge). Industry an asphalt work yard; offices and
    shops a concrete service court or an asphalt lot, never grass; housing
    paved yards downtown, lawns and gardens at the edge, a mix between.
  - *The front*: stone flags for an office or shop, concrete areaways before
    1940, after it whatever the yard is, with a walk to the door across a lawn.
  - *A lawn has edges*: a paved apron along the building, and a hedge or a
    fence on its lot lines (three lots in four), so two lawns never run into
    one field. A paved yard shows a kerb on its lot lines.
  - *A court* (the building faces itself across open ground): flags with
    planters and a tree in a grate, or a garden court with a path down the
    middle. Never cars.
  - *Cars only where a car can get*: a parking court is laid only where its
    aisle runs clear, 3.2 m wide, to a street, and the drive is laid with it,
    with painted bay lines. With no way in the yard stays a yard.
  - *Grounds, not a field*: the lawn of a post-war apartment house is planted
    with mature shade trees (one to about 260 m2 of open ground, [K]), none on
    the car park.
  - *A building put up during the game* gets the same ground by the same
    function (`buildItem`); it used to stand on the block fill, lawn green all
    summer.

  Measured on a generated town (Town, Provincial, seed 4242): built lots'
  ground is 13% lawn, 41% concrete, 43% asphalt, 2% stone flags; before, all
  of it but industry's was lawn. Not done: a shop with its car park in front;
  and whether a quarter of every downtown lot should be open at all (the
  generator's coverage, not the look).
- **Empty lots outside downtown** (owner, 2026-12-11: *"Do the empty lots at
  the edge of town next"*). In town an empty residential lot was MapLibre's
  flat fill and nothing else, and past the fringe line a field was one card
  of rough grass. On a Young town that flat fill was over half of all the
  empty land (68 lots, 9.7 ha of 18.7), and an unbuilt quarter read as a golf
  course. `emptyLot` now lays every empty lot that is not a car park as real
  ground with what empty land shows:
  - *What it is*, by how long it has waited (the lot's demand) and where:
    long grass, tawnier than a lawn (most of them); gone to trees, more often
    the thinner the demand; kept mown, among houses where land is wanted; a
    neighbourhood garden (beds in rows, a shed) on a small house lot. Among
    houses one lot in twelve is an old car park (it was none).
  - *Its lines*: scrub and self-seeded trees along the side and back lines,
    so a block of empty lots is a block of lots; a kept lot is fenced.
  - *The street side*: in town the frontage is cut a mower's width back from
    the footway; past the fringe the grass stands to the kerb.
  - *Who crosses it*: a path worn to bare earth across a lot with two street
    sides.
  All of it hangs on the deed and clears when the lot is built on.
- **The two flushes** (found doing the above). The city's props are turned
  into meshes twice, once after the lots and buildings and once after the
  streets and parks, and a kind placed in both kept only its second batch.
  Every `trunk`, `crown`, `bush`, `flowerbed` and `lamp` placed on a lot
  was thrown away when the streets placed their own, and each deed was left
  holding instance numbers that belonged to something else. Lot trees
  (rounds 20, 25, 29, the ground model) were never drawn in a town with
  street trees. `flushInst` now adds to a kind instead of replacing it. On
  Town / Young town / seed 4242 the drawn trees went from about 1,900 to
  2,668 and the scrub from 79 clumps to 2,035.

## Where it stands, and what is left

Rounds 1–16 are on `main`, less the four night rounds. Against the session's starting point (same town,
same cameras): a graded, tilt-shifted frame; warm sun with blue-filled
shadows; ambient occlusion; tree-lined streets and wooded parks; recessed
windows that catch the sky; glass towers that reflect the city; patchwork
roofs; paved squares; balconies; livelier streets.

What still separates it from a city-builder's look is mostly **geometry**:
those games use hand-modelled buildings (real recesses, ledges, rooftop
equipment, signage), where ours are extruded footprints in painted elevations.
The next tier of work, in order of payoff:

1. Parallax windows proper (the reveal shader fakes the jamb; a parallax
   interior would give depth to every pane).
2. Rooftop equipment as a richer kit (stair towers, louvred plant rooms,
   antennas) placed by building type and size.
3. Ground-floor geometry: recessed shop bays and entrance canopies for every
   style, not only the ones that have them now.
4. Volumetric clouds for the island view (raymarched, High only), if wanted —
   flat sprites were tried and dropped (round 17).

## Ultra (December 2026)

A sixth graphics setting above Extreme, for an RTX 5070 Ti class card. Lower
settings draw exactly as before. On Ultra:

- **The city's own frame** (`src/map/real/frame.ts`). The city is drawn into a
  half-float, 4-sample buffer with its depth kept, laid over the map's ground
  by coverage, and finished from that: occlusion from real depth (no second
  drawing of the city), bloom only from light brighter than white, the tone
  curve last, and depth of field by distance from the focus in place of the
  blur band across the screen. The map's depth range is read, not overridden:
  widening it emptied the sun's shadow maps.
- **The near shadow** (`nearShadow.ts`). A second 4096 map of the same sun
  over the few hundred metres the camera is looking at (10-25 cm a texel),
  fading to the island's map at its edge. It rides a second directional light
  that gives no light; that light must come after the sun in the scene
  (`placeNear`).
- **The sky and the far shore** (`sky.ts`). The camera may tip to 82 degrees
  (70 elsewhere); behind the city there is a graded sky, cumulus banked along
  the horizon and a mainland across the water, and the far plane reaches the
  horizon (`extendFar`).
- **Detail held further out**: fronts keep their relief, rooms and mirror
  glass to twice the distance (`gFar`), since Ultra draws at twice the pixels.
- **Mirrors of what is on screen** (`reflect.ts`). The frame keeps a
  half-size copy of itself (light values, and each pixel's distance). Glass,
  the harbour, the canals, the ponds and wet streets follow their reflected
  ray across the last frame and show what it meets; where it leaves the
  screen or passes behind something the reflection probe stands, as before.
  A view that has just come to rest is drawn once more so its mirrors show
  that view. The probe capture never reads the kept frame (`bwHistOn` is 1
  only while the main frame is drawn).

- **A view at rest keeps improving** (`frame.ts`, `jitterProj`). While the
  camera has not moved, each frame is drawn a fraction of a pixel aside, with
  its shadow, occlusion, mirror and bounce samples turned to a new angle, and
  averaged with the frames before it (48 frames, then the picture stands).
  The average is held to what the current frame shows round each pixel, so
  traffic, people and water are not smeared. The first frame after any move
  is drawn alone, as before.
- **A shadow's edge is as wide as its caster is far** (`nearShadow.ts`,
  `bwSoftShadow`). The near map is read as the shadow of a disc (0.45 degrees
  of radius): sharp at a kerb, soft under a cornice sixty metres up. The few
  taps it takes are what the averaging above smooths.
- **How much sky a place sees** (`skylight.ts`). The city is drawn once from
  straight above (heights), and from that the open share of the sky is worked
  out for every point at 1.5, 9, 28 and 75 m over the street. Every lit
  material reads it (in `addHaze`, a few metres out along its normal) and
  takes that share of the sky's light; the map's ground takes it in the
  frame. Worked out again only when the city's shape changes (`skyDue`).
- **Light thrown back** (`frame.ts`, `BOUNCE_FRAG`). Each pixel gathers the
  light of sunlit surfaces within a few tens of metres that face it, from
  the frame itself, and returns its own colour's share.
- Texture reads inside shader loops are explicit-level (`textureLod`): the
  Windows drivers refuse the implicit kind there, and the software renderer
  used for review does not.

Review flags: `?nohdr` (Ultra without its frame), `?nonear` (without the near
shadow), `?nomirror` (the probe alone; live: `__three.mirrors = false`),
`?norefine` (`__three.refine`), `?noskylight` (`__three.skyK`), `?nobounce`
(`__three.bounceK`), `?skyres=512`, `?msaa=0..8`, `?post=aoview`. Reviewed in the software renderer only:
frame rate on a real card is not measured here.

**Depth on the street's own buildings (2026-12-08).** `streetDepth()` in RealCity gives
infill built from 2005 a depth look by family, class and a per-building hash (seedK):
homes in metal panel / fibre cement / rainscreen / timber get balconies 30%, ledges 22%,
frames 14%; new brick and stone homes get balconies or a deep grid; brick homes mostly
balconies; offices in stone get the grid, panel offices ledges. Older stock stays flat.
A player design's own `depth` always wins; a player-designed building with no choice
stays as it was. Shares are by eye from 2005–2020 New York infill: looks only, no money.

**Two-material fronts (2026-12-08).** `BuildingDesign.second = { facade, at }`: whole bays
clad in another facade family, drawn into that family's wall buffer with the main front's
bay and floor grid, so the windows keep one rhythm. `corners` (end bays of every run; a
run of one or two bays turns whole), `middle` (a centre third on fronts of 5+ bays),
`stripes` (alternate inner bays) stand 0.22 m proud with cheeks, a cap and a soffit, and
meet round a corner where both fronts turn; `top` clads the top storey or two flush.
Belts, piers, frames and sills keep to the main bays; floor bands step out over a proud
section. The street gives 30% of its 2005+ homes, hotels and offices in the new-century
families a second material (`streetSecond`, SECOND_OF by family; looks only). Design
row "Second material" in LookPicker: where, then in what.

**Loggias (2026-12-08).** Depth option `loggias`: balconies set into the wall. On each run
of 3+ loggia widths, alternate spans of G bays (one bay of 2.4 m or more, else two or
three, so a loggia is a room wide) open from the first upper floor to a storey below the
top. Each storey's opening is cut between a 1.05 m parapet and a 0.3 m beam; behind it
the room has a back wall in the facade's own window texture (a glazed wall) at up to
1.6 m deep, two cheeks, a floor, a ceiling, the parapet's coping and inner face, all in a
sliver of plain wall from the texture and shaded (back 0.46, cheeks 0.56, ceiling 0.4).
Sills and frames skip the open bays. The street's 2005+ homes in the panel, new brick
and stone, and brick families draw it 12-15% of the time (streetDepth).

**Corners (2026-12-08).** `BuildingDesign.corner`: `chamfer` and `round` cut or round every
convex corner of the footprint (chamferRing, before the volume is drawn, so walls, roof
and parapet follow); `tower` stands a square volume at the best right-angled corner
(convex, both fronts 8 m+, the longest pair of fronts wins), 0.3 m proud of both, a
storey or so over the roof: period masonry ends it in a slate pyramid (the hip roof on a
square), anything else in a parapet; with a second material set it wears that. Over a
shop storey it starts above the shopfront. The street: 1880-1915 masonry walk-ups 12%
towers, 1890-1935 masonry offices and lofts 10% cut corners, deco 1925-1950 15% rounded,
new-century infill 5% towers and 4% cut (streetCorner; looks only). A glass corner is
Second material, Corners, Glass. Design row "Corners" in LookPicker.
