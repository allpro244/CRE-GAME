# The photographic look

Settings, City look: **New** (this page) or **Before**. The aim (owner, 31 December 2026): a picture of the game beside a real
daylight photo of New York from the same height and angle, and a fresh reviewer has to look twice to tell which is which.
Rounds, costs and what was left out: `GRAPHICS_HISTORY.md` ("The city by daylight"). Daylight only: no night, no dusk, no ageing.

## Parts

Each has an off switch for pictures (`--photo-off=air,shore`) and for the benchmark (`photoair`, `photoshore`, `bench.gd`).

| Part | What it does | Code | From |
|---|---|---|---|
| always | sun and sky as New York's weather stations measured them, by the sun's height, the month and the haze; what roads, walks and paint give back of the light | `photo_look.gd` AIRS, GROUND; `day_light.gdshaderinc` | Low |
| `camera` | exposure that follows the light, the curve of 14 real cameras, a white balance that gets warmer down in a street (not under cloud); from Max up a meter that opens there and shade lifted as photographers lift it | `photo_look.gd` CAMERA, `atmosphere.gd` `_photo_camera`, `_open_up` | Low |
| `air` | haze from the nearest ground in the picture on, as a photographer sets the black by the blocks in front; bluer and brighter by where one looks (Low and Medium: the engine's fog in the same colours) | `city_air.gd` CLEARED | Low |
| `shore` | the low city across the water, to the hills: parks, yards, a highway, houses and towers with windows (Low and Medium: the land alone; High: houses near the water). From High up also the town's own shore, laid from the map's lines as sand, rock, bulkheads and brush, and docks that all differ | `far_shore.gd`; `photo_shore.gd`, `streets.gd` | Low |
| `light` | every spot's own shade: how much sky it sees and what the sunlit walls and paving round it hand on, in cells of air over the town, worked out on the card when the sun or a building changes | `city_light.gd` | Max |
| `shadows` | small things keep their shadow from higher up: seen from above, the whole shadow map is one layer that ends where the ground leaves the picture | `atmosphere.gd` `sun_reach` | Medium |
| `glass` | a window mirrors its own street as it stands, and behind it lie a dark room, its shades and its curtains (Low and Medium: the sky and a plain street) | `glass_look.gdshaderinc`, `walls.gdshader` | Low |
| `sea` | waves the card works out, mirroring the sky, the town, the shore's trees and the far bank; boats and their wakes (Low and Medium: the shader's own waves, mirroring only the sky) | `sea.gdshader`, `sea_waves.gd`, `boats.gd` | Low |
| `lots` | empty lots as car parks, yards, wild ground, cleared sites and gardens, yards between houses paved, cars at both curbs, barred corners and nets (Low and Medium: the tones and the markings) | `open_lots.gd`, `open_lot.gdshader`, `photo_streets.gd` | Low |

`--photo-off=tones` and `=sun` leave out the two halves of "always" in a picture.

## Surfaces

They come with "always" and have no switch of their own. Each says in its first lines what it was measured on.

| Surface | Code |
|---|---|
| asphalt street by street, patches, markings and how they wear, sidewalk flags | `street.gdshader`, `photo_streets.gd`, `paving.gdshader` |
| roofs: their mix, tones, seams and gravel | `roof_look.gdshaderinc`, `roofs.gdshader`, `mason.gdshader` |
| brick, cut stone, concrete, paint; the joints of bands, sills and copings | `wall_look.gdshaderinc`, `kit.gdshader`, `photo_look.gd` `stone`, `plain_stone` |
| cars' paint and glass, people's clothes | `life_car.gdshader`, `life_flow.gdshader`, `life_people.gdshader` |
| crowns, lawns, shrubs, the shadows of far trees | `tree_form.gdshaderinc`, `foliage.gdshader`, `distant_tree.gdshader`, `tree_shade.gdshader`, `ground.gdshader` `lawn_green` |

## Units

- A unit of Godot's light is 25 thousand lux (`photo_look.gd` KLX). A sun of energy E gives a wall square to it albedo x E, shade of strength L gives albedo x L.
- Map y is north, Godot z = -y. The picture tool's yaw: the camera looks toward bearing 360 - yaw.
- A shader that should read its street's own shade ends with `mat4 lit = city_lit(...)`, `IRRADIANCE = lit[0]`, `RADIANCE = lit[1]` (`city_light.gdshaderinc`). Both have no weight where the town has no light grid, and the engine's own ambient light stands.
- The haze of Max up (and High) is drawn over the finished town. What is see-through is drawn after it: seen from afar it must thin out by itself, `ALPHA *= exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0))`.
- Low and Medium have no such pass: the engine's fog has one colour for the whole picture. What is seen to the horizon (sea, far land) writes `FOG = haze_to(look, distance, its own FOG)` (`day_light.gdshaderinc`) and gets each direction's; above Medium that adds nothing.
- The plain materials of `world.gd` (`_std`, `_flat`, `_own`) are `kit.gdshader` with `#define PLAIN`, shaded as the engine's own plain material was.
- `photo_look.x` is 1 with the new look and 0.6 on Low and Medium: `> 0.5` asks for its tones, which cost nothing, `> 0.75` for a surface that takes reads, noise or triangles. Don't multiply by it.
- A new shader global goes into `project.godot` and into one include only: two includes that both declare it can't be used together.

## Pictures

```
xvfb-run -a godot --fixed-fps 10 --path PROJECT --resolution 960x540 --script tools/city-views.gd -- --city=PAYLOAD.json --out=DIR \
    --graphics=ultra --reflection-probes --photo --views='NAME:x,y,dist,yaw,tilt,hour,month,clear,lens'
```

- `--both` takes each view again in the look before; `--photo-off=` leaves a part out; `--raw=1` also writes the light before the camera; `--bare=1` shows what surfaces give back.
- `--only=walls.gdshader,mason.gdshader` draws the rest in plain tones: a part can be judged in a minute. The light can be judged with `--only=none`.
- `--live=DIR` keeps the town open: write views to `DIR/go`, and changed shaders and light scripts are read again before each picture.
- Without `--reflection-probes` a software renderer draws a black harbour.
- Without `--fixed-fps 10` the camera's meter jumps between its limits when a frame takes longer than the one before.
