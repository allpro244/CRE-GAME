# Whole-city test: the same viewer in Bevy and in Godot

The owner's goal is to replace the game's whole renderer (today MapLibre +
three.js in `src/map/`), not to add a street mode. So this test asks what the
whole game needs, from the overview of the city down to a doorway, in both
engines, on the same files:

- `assets/city.json`: the whole city from the game's generator (`tools/export-city.mjs`):
  1,332 lots with their values, 1,436 building pieces, the ground the 2D map
  draws, trees, stations and labels. Metres, x east, y north.
- `assets/city.glb`: built by `blender/build_city.py`. Per block, `hi_<block>`
  (the street-level kit) and `lo_<block>` (flush windows). Ground objects
  `ground_*`. Props are separate instances named `tree*`, `lamp*`, `ac*`.
- `city_view.json` (`tools/make-view.py`): quality tiers and the benchmark route,
  read by both engines so they draw and fly exactly the same thing.

## What each viewer does (both must do all of it)

1. **Detail by distance.** `hi_*` visible to `tiers.hi_end[tier]` metres, `lo_*`
   from there on (20 m cross-fade where the engine has one); props to
   `tiers.prop_end[tier]`. That is the level-of-detail system the game will need.
2. **Map camera.** Wheel zooms (min 4 m to max 2,600 m from the point looked at);
   right-drag orbits; left-drag pans; W A S D pans. Pitch follows the zoom:
   looking down from far away, level with the street when close.
3. **Pick a building.** A click (no drag) casts a ray against the building prisms
   in city.json and selects the nearest: a highlight around it and a card with
   address, class, floors, year, land $/sf, assessed value, district. Hovering
   shows the address.
4. **Map overlay.** V cycles none / land value ($/sf) / demand: every building
   (and every empty lot) tinted by the value, translucent, the way the 2D map
   colours lots today.
5. **Labels that follow the camera.** District, park, water and station names
   from `labels`; district names only from above `tiers.label_far` metres. Badges
   over the 25 most valuable buildings ("$12.3M").
6. **Quality tiers.** 1 / 2 / 3 = low / medium / high (effects as in the street
   test; high is the comparison look).
7. **Counter.** fps, frame ms, 1% low, timed by the wall clock (not the engine's
   delta), and where the engine reports them draw calls and triangles.
8. **Benchmark.** B (or `--bench`): fly `route` (positions and look-at points at
   fractions `t` of the run, smoothstep between keyframes) for `bench_seconds` at
   each tier, low, medium, high. Report per tier: avg fps, 1% low fps, and avg
   fps in three camera-height bands: above 150 m, 15-150 m, below 15 m. Also the
   load time (start to first frame with the city). Save
   `perf_city_<engine>_<gpu>.json` beside the program (`shots/` when run from
   the source tree), show it on screen, print it.
9. **Screenshots.** `--shots`: route keyframes 0, 2 and 4 at high, after settling,
   to `shots/city_<engine>_<k>.png`, then quit.
