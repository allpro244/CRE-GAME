# The whole city in Godot — plan and working rules

Owner, 2026-12-15: Godot 4 + Blender is the game's renderer, for the whole city,
with the game's own React panels kept on top (godot_wry web view). The goal is a
city that looks phenomenal from the skyline down to the sidewalk. Prototype
branch only: `claude/street-block-prototype`. Nothing goes to `main` without the
owner asking.

> **NO NIGHT, EVER (owner, 2026-12-15, permanent).** This game will never have
> night time. No night mode, no dusk, no night lighting, no lit windows at night,
> no lamp light pools, no night headlights, no `night` uniforms, `--night` flags
> or code kept "for later". Daylight only: morning to golden hour. Any night code
> found is deleted, not disabled.

> **NO FOR-SALE OR FOR-LEASE BANNERS (owner, 2026-12-15, permanent).** Nothing in the
> city advertises a listing: no sale or lease banners, boards or labels.

> **WHEN A STEP IS DONE (owner, 2026-12-15).** No step stops until it looks
> phenomenal, and at the very least clearly better than the old three.js
> renderer. The owner is spending the week on visuals. Steps do NOT screenshot
> the old renderer (wasted time); the chief of staff (the parent session) judges
> each step's `shots/<step>/*.jpg` against it and accepts or sends the step back.

> **BLENDER: FOUNDATION FIRST, THEN PIECE BY PIECE (owner, 2026-12-15; to-do).**
> This week the procedural city is the priority: massing, facade rules, streets,
> light, life. Blender is used now only where the shape itself is the thing seen
> close up: the hero, people, cars, street furniture, trees' kit, balconies.
> LATER, once the procedural rules are settled, swap shader-drawn facade detail
> for modelled Blender pieces (real 3D window frames and sills, carved cornices,
> shopfronts, door surrounds, Deco ornament), one kit at a time, ordered by what
> walk mode sees most: (1) shopfronts and doors, (2) street-level window frames,
> (3) cornices and parapets, (4) crowns and landmarks. Rules: the procedural code
> still decides where each piece goes; pieces are instanced (MultiMesh) with LODs
> so the whole city stays fast; aerial views keep the shader detail.
>
> **Pulled forward now (chief of staff, 2026-12-15, owner left it to us):** two
> Blender kits start this week because the close-up view depends on them and
> their shape doesn't depend on facade rules: (a) ~~shopfront kit~~ — facades stay
> procedural for now (owner to the buildings session: foundation first), so
> shopfronts are done procedurally this week and modelled later; (b) **vehicles** (life: properly
> modelled car, taxi, van, truck and bus bodies replace the boxy ones); (c) **street
> and park trees** (streets: Blender Sapling/geometry-nodes trees per species, with
> real branching and leaf clusters, plus a bare winter variant). Window frames,
> cornices and crowns stay procedural until the rules are settled.

## How the city gets to the screen (step 1, landed)

- The game (`src/godot/bridge.ts`) sends Godot its city whenever it is generated
  or grows: `cityPayload.ts` (lots, building volumes, ground polygons already
  triangulated with holes, street lines, trees/benches/stations, labels; metres,
  x east, y north). And every lot it has changed since: `dynItems.ts` (job sites
  with progress, delivered and cleared buildings).
- Godot builds it all at run time in `godot/world.gd` (about 2 s): ground,
  buildings (walls drawn by `godot/walls.gdshader`: windows, shopfronts, curtain
  walls), roof tanks and bulkheads, trees and kerb lamps (glTF props, MultiMesh
  per 150 m cell). `set_dyn()` rebuilds only the 120 m cells that changed.
- `godot/shell.gd` is the app: the web view, camera, picking, selection, lenses,
  owned outline, and `--shot` for pictures. `godot/city.gd` is its base (camera,
  picking, overlays, labels, quality tiers, lights).
- No baked city: Blender makes PARTS (facade pieces, rooftop kit, street
  furniture), Godot places them from game data.

## The bar (owner, 2026-12-15)

"A lot more detail in the entire environment, across all six steps, than the
previous graphics engine had." The previous engine is the three.js city in
`broadway-and-wall/src/map/real/` (RealCity.ts and friends: about 40 facade
families with variants and tints in facades.ts, crowns and roofs, 37 signature
landmark forms, parks.ts, traffic.ts, people.ts, site.ts job sites, sky.ts,
clouds.ts, reflect.ts, post.ts). Read the part that matches your step: it is the
floor to beat, and its DECISIONS (which family a building wears, which tower is
a landmark, what a site looks like at each stage) carry over; only its drawing
is replaced.

## Steps

1. Run-time city from game data. **Done** (this commit).
2. **Buildings.** A building kit made in Blender and a richer wall shader:
   styles and eras (brick walk-ups, cast-iron lofts, pre-war stone offices, art
   deco, post-war slabs, glass towers), cornices and window surrounds, shop
   fronts with awnings and signs, rooftops (tanks, bulkheads, mechanical),
   interior-mapped windows (rooms behind the glass), wear.
3. **Streets and ground.** Proper kerbs, crossings and junctions on both street
   plans (classic grid, natural curves), sidewalk paving and variation, street
   furniture (benches, hydrants, bins, signs, signals), parked cars, the
   waterfront (harbour water, piers, seawall, quays), parks (paths, lawns,
   trees, fountains).
4. **Light and atmosphere.** Time of day, DAYLIGHT ONLY (owner 2026-12-15: no night whatsoever; the hour is held to sun >= 6 degrees),
   sky, fog and haze, seasons and weather, water that reflects, post-processing
   and quality tiers that stay fast.
   *Step 4 as built* (`godot/atmosphere.gd`, `sky.gdshader`, `water.gdshader`,
   `snow.gdshaderinc`): a daylight clock from the game's month (sun >= 6 degrees), the
   game's weather via the bridge's `{t:"sky"}`, haze, golden hour, the far shore, foam,
   drifting cloud shadows, seasons on the trees, snow on roofs, a warm split-tone grade.
   Globals for other shaders: `city_season`, `city_snow` (use `city_snow_apply` from
   `snow.gdshaderinc`), `city_wet`.

   *Cost per tier* (2026-12-15, metro payload, 1280x720, Forward+ on lavapipe =
   software Vulkan on CPU: compare the RATIOS, not the milliseconds; mean of 60 frames
   after 30, `--frame-ms`):

   | Tier | What it adds | Overview 700 m | Street level |
   |---|---|---|---|
   | 0 low | 2-split sun shadows, cheap glow, haze, 0.75 render scale, MSAA 2x | 320 ms (1.0x) | 755 ms (1.0x) |
   | 1 medium | + SSAO, 4 splits, TAA, reflection probe, full scale | 700 ms (2.2x) | 1213 ms (1.6x) |
   | 2 high | + SSR, SSIL, SDFGI, PCSS sun | 1075 ms (3.4x) | 1989 ms (2.6x) |

   Pictures must be taken with lavapipe present (`ls /usr/share/vulkan/icd.d/lvp_icd*`):
   without it Godot silently falls back to OpenGL (Compatibility), which has no
   SSAO/SSIL/SSR/SDFGI and caps lights at 8 an object, so nothing it shows is the real
   renderer. bootstrap.sh now installs it and warns if it is missing.

5. **Life.** Moving traffic and pedestrians, construction sites that read as
   sites (fences, hoardings, the frame rising; cranes and crews: `godot/sites.gd`), signage with the game's
   real tenant names, for-sale banners.
6. **Street level and landmarks**: the walkable mode, and the landmarks. Started:
   `src/godot/landmarks.ts` asks the old renderer's own catalogue
   (RealCityLayer.godotLandmarks, no drawing) for each landmark tower's parts and
   `godot/landmarks.gd` builds them. Only built-up towns have landmarks (90 m+).

## Who owns what (steps 2–5 run in parallel; keep to your files)

| Step | Owns | May touch lightly |
|---|---|---|
| 2 Buildings | `walls.gdshader`, `world.gd`: `_family`, `_tint`, `_volume`, `_proc_props`, the finished-building branch of `_dyn_building`; new `blender/build_kit.py`, `assets/kit/` | `_build_buildings` (roof props) |
| 3 Streets | `world.gd`: `_ground`, `_strip`, `_build_ground`, street furniture in `_build_props`; `src/godot/cityPayload.ts` (more ground data) | new prop files under `assets/` |
| 4 Light | `city.gd`: `_lights_and_sky`, `apply_tier`; new `godot/atmosphere.gd`; water material | `world.set_night` |
| 5 Life | `godot/traffic.gd` (the street network), `loops.gd` (where the cars drive), `flow.gd` (the cars), `city_clock.gd`, `people.gd`, signage; the job-site branch of `_dyn_building` (`if cons`) | `shell.gd` messages (add, don't change) |

New work goes in NEW files where it can; when editing a shared file, change
only your functions so merges stay clean.

## Working rules

- Each step runs as its own cloud session on its own branch (`claude/city-buildings`,
  `claude/city-streets`, `claude/city-light`, `claude/city-life`), made from
  `claude/street-block-prototype`. Commit small and push your own branch often.
  Never push any other branch; the coordinator merges into the prototype branch.
- First run `broadway-and-wall/prototypes/street-block/tools/bootstrap.sh`: it
  installs Godot 4.8 and Blender 5.3.1, a virtual screen, the CC0 textures and
  props (tools/fetch-assets.sh), node modules, test payloads in `assets/`
  (natural, classic, metropolis) and a dev project at /tmp/godot-dev.
- Downloaded assets stay out of git and are fetched by a script (extend
  fetch-assets.sh); Blender-made kits are rebuilt by their script. Only CC0 /
  freely licensed assets; list sources in your report.
- Dev loop: `tools/shell-dev.sh <dir>` once, then
  `tools/shot.sh <dir> out.png --payload-file=<payload.json> --view=x,y,dist,yaw_deg,tilt [--time=H] [--month=M] [--weather=K] [--tier=2]`
  (about 30 s a picture; software rendering, so judge looks, never speed).
  Payloads: `assets/payload-natural.json` (the game's default town),
  `payload-classic.json`, `payload-metro.json` (built up, tall); make others
  with `tools/payload.sh`.
- Speed matters on the player's PC: geometry is cheap here (one quad per wall,
  windows in the shader), props are MultiMesh, distant detail uses
  `visibility_range`. Do not add per-building nodes.
- Check scripts parse: `godot --headless --path <dir> --check-only -s res://<file>.gd`.
- Show before/after pictures for everything you change.
