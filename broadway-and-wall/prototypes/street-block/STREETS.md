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
| Footways: concrete flags (de-tiled), sparse gum and grime; lot forecourts in pavers | `sidewalk`, `block` | `ground.gdshader` (`stain`, `detile`) |
| Street trees: one planting a face, 7.5-9.5 m, in granite-edged pits with iron guards | `faces` (footway ≥ 2 m) | `_plan_trees`, `_tree_pits` |
| Parks: lawn (CC0 grass, worn/dry patches), gravel paths, granite park kerb, benches, fountains, the generator's trees | `park`, `median`, `parkpath`, `parkkerb`, `bench` (with bearing), `tree` | `build_ground`, `_parks` |
| Water: harbour, shallows, creeks, ponds; a foam wash along every shore edge; wet sand on beaches | `shallows`, `stream`, `pond`; coast = outer rings of land/beach/rock/marsh/seawall whose outside is not ground | `water.gdshader`, `foam.gdshader`, `_shoreline` |
| Seawall: seaworn stone face, cobbled quay apron, granite coping on the water edge, mooring bollards | `seawall`, `quay` | `build_ground`, `_shoreline`, `_waterfront` |
| Piers (as the old map: every 70-100 m along the quay where it runs along the shore), piles, moored launches; the ferry terminal and ferry on a long waterfront | `quay` | `_piers`, `_harbour` |
| Promenade: herringbone paving, the esplanade rail and benches on their bearings | `esplanade`, `rail`, `bench` | |
| Kerbside: parked cars (6.3 m slots, facing their lane, a cab now and then), pay stations, hydrants, bins, signals with mast arms, signposts, bus shelters, steel corner posts, subway entrances at stations, benches/planters/bike racks on wide footways, road works now and then | `faces`, `station`, crossings | `_faces`, `_stations`, `_corner_posts` |

Choices the generator does not make (which slot holds a car, where a hydrant stands) are a
hash of the position (`hsh`), so the same city always looks the same.

## Blender street kit

`blender/street_kit.py` writes `assets/props/street_kit/*.glb` (gitignored; `tools/bootstrap.sh`
runs it): four cars (open wheel arches, rims, plates, mirrors), bench, signal, signpost,
shelter, mooring bollard, fountain, subway entrance, steel post, pay station, planter, pile,
launch, ferry, ferry terminal, kerb drain, cone, barrier, bike rack, and the **street tree**
(~250 triangles: trunk, leader, 110 leaf cards drawn by `godot/foliage.gdshader`). Godot swaps
a part's `paint` for the instance colour (cars, launches), `water` for the water shader,
`leaves` for the foliage shader.

## Speed

- All furniture is MultiMesh per 150 m cell; small parts fade out past 260 m.
- The CC0 tree the city used (`tree_small_02`) is **about 2 million triangles a copy**. The
  ~270 park trees alone were ~0.5 billion triangles; every tree (park and street, several
  thousand) is now the kit tree.
- The ground is one mesh, one surface per material.

## Assets (all CC0, Poly Haven, fetched by `tools/fetch-assets.sh`)

grass_ground, granite_tile, granite_wall, seaworn_stone_tiles, weathered_planks,
gravel_ground_01, coast_sand_01, seaside_rock, herringbone_pavement, square_concrete_pavers,
cobblestone_large_01 (plus the textures and props step 1 already used: asphalt_02,
concrete_pavement, concrete_floor_02, concrete_wall_008, fire_hydrant, metal_trash_can,
water_manhole_cover, street_lamp_01).

## Pictures

`shots/streets/before_*.jpg` (the prototype branch's ground) and `after_*.jpg`, same views:
natural-plan overview, a street at eye height (~1.6 m), the square, the harbour, the beach;
classic-plan street; metropolis overview. Note: in this container Godot falls back to the
OpenGL 3 (compatibility) renderer under Xvfb, so judge looks, never speed.

## Not done / next

- Parked cars are still simple shapes beside the street tree's detail.
- Plazas: lot forecourts are one paver material; the old map's courtyards (garden court,
  paved yard with trees in grates) are a lot-level decision still to carry over.
- The stepped outline of the generator's seawall polygons shows from above.
