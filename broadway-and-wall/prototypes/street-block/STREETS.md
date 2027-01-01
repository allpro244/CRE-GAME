# Step 3 — streets and ground (branch `claude/city-streets`)

Everything here is built at run time from the game's payload; nothing is baked for one
town. `world.gd` hands the ground and the street furniture to **`godot/streets.gd`**
(`_build_ground` → `streets.build_ground`, end of `_build_props` → `streets.build_furniture`).

## What is drawn, and from what

| Thing | Data it stands on | Where |
|---|---|---|
| Asphalt with wear: repair patches, sealed cracks, two wheel paths and an oil stripe per lane | `pavement`; centre lines + `linew` (carriageway width) → parking lane + 3.3 m lanes | `ground.gdshader` (`road`), `wear.gdshader`, `_wear` |
| Lane markings: double yellow, lane dashes on avenues, a dashed white on wide local streets | `centerline0/1/2` (generator's marking class) | `_markings` |
| Crossings: continental zebras + stop lines | classic plan: generator `zebra`; natural plan: derived at every block corner that turns like a junction, from `faces` (`hw`, `sw`) | `_markings`, `_crossings` |
| Kerbs 15 cm high (footway slab walls), granite edge stone, concrete gutter, kerb drains short of each corner | `sidewalk` polygons, `curb` lines, `faces` | `_ground`, `_kerbs`, `_faces` |
| Footways paved by district (the generator's district tone, payload `d`): concrete flags, brick, modern pavers, bluestone, warm concrete; de-tiled, sparse gum and grime; darker damp gutters; lot forecourts in pavers | `sidewalk`, `block` | `_ground_poly`, `ground.gdshader` (`stain`, `detile`) |
| Street trees: grown in Blender (trunk, limbs, branches, twigs; leaf-cluster cards at true scale), one species a face (London plane, honey locust, callery pear), a third young, 7.5-9.5 m, in granite-edged pits with iron guards; leaves follow `city_season` (autumn colours; bare in winter, the cards then draw fine twigs) | `faces` (footway ≥ 2 m) | `_plan_trees`, `_tree_pits`, `foliage.gdshader` |
| Parks: lawn (CC0 grass, worn/dry patches, follows `city_season`), gravel paths between steel edging with worn lawn edges, granite park kerb, benches, fountains (turned basin, bowl, jet, spill, paved ring), lawns mown in stripes, leaf litter under every tree in autumn, the generator's trees (mature plane and locust) | `park`, `median`, `parkpath`, `parkkerb`, `bench` (with bearing), `tree` | `build_ground`, `_parks` |
| Water: the material, its shelf colour and shore foam are step 4's (`water.gdshader`, `atmosphere.gd` shore field). Streets draws the geometry: the sea, creeks and ponds, and the shore sloping on down under the water (wet sand off beaches, rock off natural ground) so the waterline follows the coast; the generator's `shallows` are no longer a raised sheet | `stream`, `pond`; coast = outer rings of land/beach/rock/marsh whose outside is not ground | `_shoreline` |
| Seawall: seaworn stone face, cobbled quay apron, granite coping on the water edge; along the water edge a railing (open at the piers, with mooring bollards), lamps, benches facing the water, plane trees in pits on the apron; the gaps where the generator's pieces meet at a bend are closed, so it reads as one wall | `seawall`, `quay` | `build_ground`, `_shoreline`, `_seawall_notches`, `_waterfront` |
| Piers (as the old map: every 70-100 m along the quay where it runs along the shore): plank deck on piles, cleats, lamps, rails; moored launches (lofted hull: V bottom, turned bilge, rising sheer; cabin, cockpit, outboard); the ferry terminal and ferry on a long waterfront | `quay` | `_piers`, `_harbour` |
| Promenade: herringbone paving, the esplanade rail and benches on their bearings | `esplanade`, `rail`, `bench` | |
| Kerbside: parked cars (the life step's car models and shader; 6.3 m slots, facing their lane, a cab now and then), pay stations, hydrants (the CC0 file holds a fresh and an aged one side by side; streets.gd splits them), bins, signals with mast arms, signposts, bus stops (a shelter, or a pole on a narrow footway: placed once `loops.gd` knows where the buses wait, `put_stops`), steel corner posts, tactile warning pads at every crossing, subway entrances at stations, benches/planters/bike racks on wide footways, road works now and then | `faces`, `station`, crossings | `_faces`, `_stations`, `_corner_posts`, `put_stops` |
| What kind of street each is: whole streets joined from the block lines, one character each (planted median, bus lane, bike lane, parked rows, side street); their medians; the asphalt no street uses, as plazas. The traffic reads the same plan | `centerline0/1/2`, `linew`, `faces`, `pavement`, `park` | `street_plan.gd`; `_median`, `_median_items`, `_plazas`, `_plaza_furniture`, `traffic.gd _kerbs` |
| Open land at the edge of town: meadow over whole blocks, copses, rail fences, streets without city dressing; lawns or meadow along the promenade | `parcels` (how much stands empty round here), `esplanade`, `rail` | `street_plan.gd _thin_out, thin_at, openness`; `_meadow_items`, `_shore_park`, `TOWN_ONLY` |
| Country roads: a street between open land with no building along it has a gravel shoulder, meadow over its footway and half its trees, and no crosswalks, signals, arrows, bollards, parked cars or bins. All of that is held back and laid the moment the game puts a building beside it | `parcels`, `curb`, `faces`; the game's `dyn` items | `edge_roads.gd`; `_put_at_junction`, `_verges` |
| Lane paint: red bus lanes with their letters, green bike lanes with a bicycle every 25 m, arrows before the stop lines, hatched boxes where avenues cross, humps. Trench patches, potholes now and then | `faces`, the plan | `_lanes`, `_boxes`, `_lane_kind` |
| Sidewalk sheds: on some faces of four-floor-plus facades standing on (or within 2.8 m of) the building line, a run of 3.05 m bays from the facade to half a metre short of the kerb: pipe posts with knee braces, hunter-green parapet, pale soffit with a strip light a bay. No trees, lamps or small furniture under them | `faces`, building rings (`W.bidx`) | `_plan_sheds`, `_place_sheds`, `in_shed` |
| Street vendors: hot-dog carts under blue and yellow umbrellas at avenue corners; green newsstands with magazines on the widest footways (no text) | `faces` (road ≥ 5 m, footway ≥ 3.2 / 3.8 m) | `_plan_vendors` |
| Vacant lots (the game's empty `land` lots, 29% of the test town): gravel worn to dirt, weeds in clumps by the season, a chain-link fence along the street sides with a gate gap now and then, a self-seeded young tree or two; dressed only while nothing of the game's stands on the lot (`W.dyn`) | `parcels` (`cls` land), lot rings | `_yard`, `_vacant_ground`, `_vacant_items`, `chainlink.gdshader`, `ground.gdshader` (`weeds`) |
| Empty lots and yards of the New look from High up: a car park, a container yard, a cleared site behind plywood, a shop's floor left behind, a garden, a wild one, chosen by size and place; behind and beside every building a yard of asphalt, concrete or dirt with fences, walls, sheds, skips, cars. One ground material draws what lies on them, so that they differ from 900 m too. A tower's granite plaza keeps to its streets; beside and behind it is yard. Where the plan parks nobody, a row of cars on streets of 6.8 to 7.2 m and one at either kerb of those of 7.8. In paint: a white net on one in five of the wide square crossings, slanted bars in corners and on road that nothing drives over, a crosswalk also where a street runs out on a wide place | lot rings, footprints, `cls` | `open_lots.gd`, `open_lot.gdshader`, `photo_streets.gd _sides, _box, _painted_off, _ways` |
| Set into the walk: diamond-plate cellar doors against shop fronts, vent grates on wide avenue footways, utility covers and valve boxes everywhere | `faces`, lot class | `_faces`, `plate.gdshader`, `ventbars.gdshader` |
| Tower plazas: an office (or 8+ floors) standing more than 4 m back from its street line gets the setback paved in granite, raised granite planters (clipped shrubs, a young tree), granite benches, steel posts along the street edge (the walk to the doors open), now and then a sculpture (black cube on its corner, a weathering-steel arc) | lot rings, footprints, `cls`, floors | `_tower_setback`, `_open_ground`, `_plaza_items` |

Lots' yards: `dress_lot(bbl)` / `clear_lot(bbl)` (buildings' `_dyn_building` calls them;
both idempotent, a footprint signature from `W.dyn` decides a redress). An apartment house
gets a garden (lawn round the building, small trees, a bench under some), a shop or office a
forecourt (trees in pits, planters); industry and empty land stay bare. Yard props are per
150 m cell batches rebuilt on the next idle frame; every lot is dressed at build (~80 ms).

What stands along the shore and in the parks: `streets.gd _shore_life` (boulders, reeds, dune grass, wrack, groynes, lifeguard chairs, the sea wall's weed, ladders and ring buoys) and `park.gd` (`_playground`, `_graves`, `grass_edges`).

Weather and season: `ground.gdshader` reads step 4's globals `city_snow`, `city_wet`,
`city_season` (registered by streets.gd if atmosphere.gd has not). Snow lies on lawns and
footways (shovelled thinner) and is ploughed to grey slush on the roads; wet darkens and
shines everything, with puddles in the low spots of roads and flags; lawns are fresh in
spring, tired in autumn, straw in winter. `--season=0..1` sets the season for pictures.
Daylight only: nothing here has a night path.

Choices the generator does not make (which slot holds a car, where a hydrant stands) are a
hash of the position (`hsh`), so the same city always looks the same.

## Blender street kit

`blender/street_kit.py` writes `assets/props/street_kit/*.glb` (gitignored; `tools/bootstrap.sh`
runs it): bench, signal, signpost,
shelter, bus stop pole, mooring bollard, fountain, subway entrance, steel post, pay station, planter, pile,
launch, cleat, tree pit, tactile pad, ferry, ferry terminal, kerb drain, cone, barrier, bike rack, sidewalk shed (bay, end, cap), hot-dog cart, newsstand, chain-link fence panel, and the
**grown trees** (`grown_tree`: a recursive branching generator; three species, mature and
young, each with a LOD; leaf-cluster cards drawn by `godot/foliage.gdshader`; bark from CC0
bark_platanus / bark_brown_02). Sapling Tree Gen is not bundled with Blender 5.3. Godot swaps a part's `paint` for the instance colour (launches), `water` for
the water shader, the bark and leaves materials per species. Parked cars are the life
step's (`assets/life`, `blender/life_kit.py`), so there is one car kit.

Parts one walks past (benches, planters, bus shelters, kiosks, signs, the median's beds, ...) come in two: the whole one, and
`<part>_lod.glb` of a few dozen triangles, which stands for it past `FURN_NEAR` and throws its shadow everywhere (`_lighter`,
`KIT_LODS`). Plain colours cost nothing: `_merged` puts them all in one surface (`kitpaint.gdshader`), so a part has as many draw
calls as it has special materials, plus one. Material names that begin with `vary_` take a livery by place, those with `bed_` are
leaves and petals (`bedding.gdshader`: a planting scheme every 60 m, gone in winter). `poster` is a lit sheet (`poster.gdshader`).
`tools/kit-lineup.gd` shows any of them close up in seconds; `tools/street-views.gd` takes pictures of a town from exact places.

## Speed

- `streets.gd` prints `STREETS ms: ...` per phase. Natural town, game path (quick renderer):
  WORLD props ~780-820 ms, streets' share ~430 ms (kit ~100, faces ~85, commit ~100,
  yards ~80); Forward+ adds shader work (props 1.3-1.4 s there).
- Each kind is one mesh, a surface a material (its parts' transforms baked in, the swapped
  materials set on this copy, never on the imported mesh), so a 150 m cell draws a kind
  with one MultiMesh (2,672 for 33,135 props; it was 7,212, one a surface). MultiMeshes are
  filled with one buffer write.
- The Blender kit exports one mesh a material and no emission (a glTF emissive material
  compiled a whole shader variant at load: 611 ms for the shelter); the lit parts use
  `glow.gdshader`. Parked cars read life's `cars.bin` (life_meshes.gd), not the glbs.
- Imported kit meshes are kept alive (freeing them synced with the render thread).
- Vacant lots (389 in the natural town) are dressed nearest the camera first, 6 ms a frame;
  all at once for a picture (`--lazy-yards` measures the game path in a picture run). The
  snowbanks are built the first time snow lies.
- The ground's and street props' textures are VRAM-compressed with mipmaps
  (`fetch-assets.sh` writes their `.import`): lossless and mipless they took ~0.75 s to load.
- No threaded loading: `load_threaded_request` of glTF scenes hung the Forward+ renderer, and
  even textures-only deadlocked the merged build.
- Small parts fade out past 260 m. Trees: the full model to 120 m, a LOD to 1.5 km.

## For the other steps

- `footway_obstacles()`: [Vector2 centre (payload frame), radius] of everything standing on
  the footways (long items as 2-4 circles along their long axis, tree pits as four), for
  life's pedestrians.
- `eye_clear_of_cars(pt, eye_y)`: world.eye_outside calls it so a picture's eye never starts
  inside a parked car or a tree trunk ("SHOT WARNING: camera inside ...").
- `in_shed(p)`, `near_door(p)`: world's lamps keep out of sheds and doorways.
- `signal_state(heading, t)` (on city_clock.gd's time, the lamps' own; loops.gd times the cars to it), `_lane_kind(a, road)` (bus / bike / ""): life's traffic can
  keep its lanes off the kerbside lanes.
- Parked cars: 6 m clear of every crossing's stripes, off bends, wholly in the parking lane.
- Centre lines and lane dashes stop at junctions.
- Props only the Blender block prototype reads (tree_small_02, trashbag, utility_box_01) get
  a `.gdignore`: Godot neither imports nor packs them (75 MB).

## Assets (all CC0, Poly Haven, fetched by `tools/fetch-assets.sh`)

grass_ground, granite_tile, granite_wall, seaworn_stone_tiles, weathered_planks,
gravel_ground_01, coast_sand_01, seaside_rock, herringbone_pavement, square_concrete_pavers,
cobblestone_large_01, bark_platanus, bark_brown_02, brick_floor_02, stone_pavers, rectangular_paving (plus the textures and props step 1 already used: asphalt_02,
concrete_pavement, concrete_floor_02, concrete_wall_008, fire_hydrant, metal_trash_can,
water_manhole_cover, street_lamp_01).

## Pictures

`shots/streets/*.jpg`, Forward+ (lavapipe), 1280x720, midday: a street at eye height, a
crossing, the square's trees and fountain, the quay and pier, a park in autumn (leaf
litter), an apartment house's garden.

## Not done / next

- Plazas on shop and office lots need open ground to show: in the test towns those lots are
  nearly all building.
- The trees' far LOD could become crossed-card impostors if the tree count grows a lot.
