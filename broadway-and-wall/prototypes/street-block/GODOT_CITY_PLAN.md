# The whole city in Godot — plan and working rules

Owner, 2026-12-15: Godot 4 + Blender is the game's renderer, for the whole city,
with the game's own React panels kept on top (godot_wry web view). The goal is a
city that looks phenomenal from the skyline down to the sidewalk. Prototype
branch only: `claude/street-block-prototype`. Nothing goes to `main` without the
owner asking.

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
4. **Light and atmosphere.** Time of day and night (lit windows: `world.set_night`),
   sky, fog and haze, seasons and weather, water that reflects, post-processing
   and quality tiers that stay fast.
5. **Life.** Moving traffic and pedestrians, construction sites that read as
   sites (fences, hoardings, cranes, the frame rising), signage with the game's
   real tenant names, for-sale banners.
6. **Street level and landmarks** (after 2–5): the walkable mode, signature
   hand-made landmark buildings.

## Who owns what (steps 2–5 run in parallel; keep to your files)

| Step | Owns | May touch lightly |
|---|---|---|
| 2 Buildings | `walls.gdshader`, `world.gd`: `_family`, `_tint`, `_volume`, `_proc_props`, the finished-building branch of `_dyn_building`; new `blender/build_kit.py`, `assets/kit/` | `_build_buildings` (roof props) |
| 3 Streets | `world.gd`: `_ground`, `_strip`, `_build_ground`, street furniture in `_build_props`; `src/godot/cityPayload.ts` (more ground data) | new prop files under `assets/` |
| 4 Light | `city.gd`: `_lights_and_sky`, `apply_tier`; new `godot/atmosphere.gd`; water material | `world.set_night` |
| 5 Life | new `godot/traffic.gd`, `godot/people.gd`, signage; the job-site branch of `_dyn_building` (`if cons`) | `shell.gd` messages (add, don't change) |

New work goes in NEW files where it can; when editing a shared file, change
only your functions so merges stay clean.

## Working rules

- Work in your own git worktree on your own local branch made from
  `claude/street-block-prototype`. Commit there; do not push. The coordinator merges.
- Assets that are not in git (downloaded textures and props): symlink
  `prototypes/street-block/assets/tex` and `assets/props` to
  `/home/user/CRE-GAME/broadway-and-wall/prototypes/street-block/assets/{tex,props}`.
  New downloaded/CC0 assets go under `assets/` too and stay out of git (list them
  and their source in your report). Only CC0 / freely licensed assets.
- Dev loop: `tools/shell-dev.sh <dir>` once, then
  `tools/shot.sh <dir> out.png --payload-file=<payload.json> --view=x,y,dist,yaw_deg,tilt [--night=1] [--tier=2]`
  (about 30 s a picture; software rendering, so judge looks, never speed).
  A real game payload: `/tmp/claude-0/s/936988378993/scratchpad/payload-game.json`
  (natural streets); make others with `tools/payload.sh`.
- Speed matters on the player's PC: geometry is cheap here (one quad per wall,
  windows in the shader), props are MultiMesh, distant detail uses
  `visibility_range`. Do not add per-building nodes.
- Check scripts parse: `godot --headless --path <dir> --check-only -s res://<file>.gd`.
- Show before/after pictures for everything you change.
