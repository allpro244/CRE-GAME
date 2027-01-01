# The city hero — the Rigger

Walk mode (F2) is third person: an original hero, a cable courier who crosses town on
lines cast from wrist-mounted casters. Branch `claude/city-hero`.

## The look (original — not any existing character)

Graphite work suit, safety-orange panels (shoulders, outer thighs, flanks, knee pads,
crest, boot soles), a smooth full helmet with ONE narrow teal visor slit and orange ear
pods, harness webbing, a cable reel on the back with a glowing rim, bulky wrist casters
with glowing rings, a glowing chevron on the chest plate. No spider emblem, no web
pattern, no mask lenses, no borrowed names.

All of it is made by `blender/hero_kit.py` from primitives (body = skin modifier over a
skeleton graph, subdivided; gear = rigid pieces bound to one bone each), with a humanoid
armature, weights by distance to the bones, and every animation keyed in the script:
idle walk run sprint jump fall land cast_R cast_L swing_R swing_L release_flip wall_run
perch dive. Feet are pinned to the ground on grounded frames. ~10k vertices, 9 materials.

    blender -b -P blender/hero_kit.py -- assets/hero/hero.glb      (bootstrap does this)

`assets/hero/hero.glb` is a build output (gitignored); `assets/hero/CREDITS.txt`.

## Materials

- `godot/hero_suit.gdshader` dresses the suit and gloves. Blender stores each vertex's
  REST position in UV (x, y; glTF flips V) and UV2 (z); the shader draws the orange
  quilted panels, grey yoke and shin guards, seams, contrast stitching, princess and
  inner-leg seams, ripstop weave, grain, street dust and the glowing piping from that
  position, so they are crisp at any distance and never swim when the body moves. The
  bump is done from screen derivatives (no tangents needed).
- `hero.gd::_dress` turns the exported PBR materials into the rest: clearcoated helmet
  and chest plate (`hero_shell`) and orange armour (`hero_armour`), a mirror visor,
  brushed metal casters, brighter glow.
- Shape: muscle sculpted onto the subdivided body (`sculpt()`), a sculpted helmet
  (brow, temples, chin, nape) with a neck seal, layered pauldrons and knee caps
  (`dome()`), separate fingers, runner boots.

## Secondary motion

The body banks into turns by the lateral acceleration the turn needs (atan(v·ω/g)); the
head turns toward where the player looks, or toward the anchor while swinging
(LookAtModifier3D on the `head` bone, limited to what a neck can do). A swing's rope is
reeled in until the bottom of its arc clears the street by 6 m.

## Controls (walk mode)

| Keys | Controller | |
|---|---|---|
| mouse | right stick | look: no button held, the cursor hidden (speed and invert in Settings) |
| WASD or arrows | left stick | walk where you look; Shift (B) to run, Ctrl to stroll |
| Space | A | jump; on a wall, kick off it (with a flip) |
| hold right mouse | right trigger | cast a line to the best wall ahead and above and swing; let go to fly |
| run into a wall | | climb it: forward up, back down, sideways along; no key holds on. At a slant, run along it |
| still on a roof edge | | perch (turns to face the drop) |
| V | X, right stick click | first person and back |
| M | | the big map; click it to go there |
| F | Y | into the car he faces, parked or stopped out of the traffic, and out again (`DRIVING.md`) |
| E | Y, away from cars | open the building in the middle of the picture |
| wheel | | nearer, further |
| Esc | | free the cursor; again to go back to the map. A click on the city takes the cursor again |

The page has the mouse and the keyboard (`src/godot/walk.ts`): it holds the cursor (pointer lock) and sends `look`,
`walkKeys`, `walkHold`, `walkUse`, `walkView`, and for a car `walkRide` and `walkReset` (`DRIVING.md`). A panel gets the cursor while it is open. Every key is let go when the
window loses the keyboard (`walk.ts` and `city.gd walk_drop_keys`).
Tests: `test/page-walk.mjs`, `tools/check-walk-move.gd`, `tools/check-walk-look.gd`, in a car `tools/check-drive.gd`; the real game: `tools/godot-web.mjs --steps=tools/steps/walk.mjs` and `steps/drive.mjs`.

Keys are ignored while the page is typing (`city._keys_blocked()`).

## Code

- `godot/hero.gd` — everything: model loading, AnimationTree (blend space idle/walk/run/
  sprint by speed; state machine for jump, fall, dive, land, cast, swing (seeked by
  pendulum phase), flip, wall run, perch), the controller (fixed 120 Hz steps), the
  spring-arm camera (shoulder offset, lag, wall collision, FOV kick), effects (glowing
  tapered cable ribbon with sag, anchor glow, wrist trail, dust, contact-shadow decal,
  speed-line overlay `godot/hero_speed.gdshader`).
- Collision and anchors use the city's own volumes (`city.B`: footprint ring, y0, y1) in
  a 16 m grid: no physics bodies. Cost ~0.1 ms a frame on the metropolis payload (1,483
  volumes); a cast is 20 rays.
- `godot/roof_things.gd`: what stands on the roofs near the walker, read from the drawn shape on a worker thread (30 cm
  columns): the body, the feet and the camera ask it. Nothing is loaded in the street. `tools/check-walk-roofs.gd` puts the
  walker on roofs all over a town and counts what they pass through.
- `city.gd`: hooks only (`hero` created in `set_walking`, stepped from `_walk_step`).
  `third_person := false` restores the old first-person walk.
- `godot/hero_view.gd` — the hero on a plain stage; contact sheets of the animations.

## Pictures and headless runs

    # all animations, 5 moments each (Vulkan is fine for this small scene)
    godot --path /tmp/godot-dev --resolution 300x380 -s res://hero_view.gd -- --sheet=out.png --frames=5 --yaw=40
    # the hero in the city: Forward+ (Vulkan, lavapipe) ~2 min a picture; --rendering-driver opengl3 for quick looks
    # (if facades come out black or magenta, delete the stale wall_tex_v1_* cache in the user:// folder)
    godot --path /tmp/godot-dev --resolution 1280x720 -- --shot=out.png --frames=2 \
      --payload-file=assets/payload-metro.json --walk=-39,76,30 --cam=30,10 \
      --sim="4,W;2,W;1.2,W+jump;3,W+swing;1.5,W;2.2,W+swing" --cam=f150,-10,1.6 --tier=0
    # the same run headless, printing state/position/speed every 0.25 s
    godot --headless --path /tmp/godot-dev -- --shot=x.png --frames=1 --payload-file=... --walk=... --cam=... --sim=... --trace

`--sim` is `secs,keys;secs,keys...` with keys W A S D jump swing walk joined by `+`;
`--cam=<yaw>,<pitch>` before the run, `--cam=f<deg>,<pitch>,<zoom>` after it (from the
hero's back, turned); `--pose=<anim>,<secs>` holds one frame. Pictures: `shots/hero/`.

## Tuning (hero.gd constants, game feel — not simulation numbers)

Gravity 1.7 g; run 5.2 m/s, sprint 8.6 m/s with Shift; jump 6.8 m/s; reel pull 26 m/s²
for 0.5 s; swing pump 9 m/s²; speed cap 48 m/s; climb 5.5 m/s, 9 running; wall run
up to 2.2 s.

## Next

- Hand IK on the line (the casting hand follows the anchor exactly).
- Interior facades for line anchors on glass (now any wall or roof takes a line).
- A camera that leans into the swing arc; sound.

## Getting in and out

- **The person on the map's bar** (`src/ui/WalkDrop.tsx`, `src/godot/walkDrop.ts`): dragged over the city, or pressed once
  to carry and pressed again to put down. The map still zooms and moves. The page sends `drop{k,x,y}`; Godot
  (`shell.gd _drop_msg`, `walk_drop.gd`) lights the spot and answers `drop{ok,label}`.
- **Where they land** (`walk_drop.gd`): a street, footway or park is that spot; a building is the pavement in front of it,
  facing it; water and anywhere with no room is refused. It keeps the town's ground, which `shell.gd` lets go of once the
  city stands.
- **Walk here** on a property (`walkTo{bbl}`) does the same; `walkTo{x,y}` is a place. F2 walks from the middle of the map.
- **The flight** (`city.gd flight`): 1.25 s down to the person or back up to the same map view, over where they stood.
  Any key or press skips it.

Tests: `tools/check-walk-drop.gd`, `test/page-walk.mjs`; the real game: `tools/godot-web.mjs --steps=tools/steps/walk-drop.mjs`.

## The corner map

`src/ui/WalkMap.tsx` draws it and `src/godot/walkMap.ts` holds the town's plan and the player's place. The plan is drawn
once from what Godot was sent; only the picture's middle moves. Godot sends `walkAt{x,y,yaw,label}` (metres east and north,
radians left of north) as it changes, at most 20 times a second. **M** opens the big map: streets are named, your buildings
are gold, and a click goes there (`walkTo{x,y}`, answered `went`; the sea answers nothing). A panel takes the corner.
Real game: `tools/godot-web.mjs --steps=tools/steps/walk-map.mjs`.

## Parked, to resume (owner, 2026-12-15: the hero is parked; feel is judged by playing)

Last state: claude/city-hero; Forward+ finals in shots/hero/.

- **Look (chief of staff, round-3 review):**
  1. Pauldrons are big round orange discs: make small close-fitting shoulder caps that follow
     the deltoid (< 60% of today's size), orange as an accent stripe, not the whole plate.
  2. Too much neon: keep emission only on the visor slit and a small ring on the reel hub;
     chest chevron, collar, wrist, ankle and yoke lines become seams or non-glowing piping.
  3. Helmet still reads as a glossy bowling ball: matte-to-satin graphite with a subtle
     carbon/composite texture; sharper silhouette (brow ridge, jaw guard, cheek planes);
     no bright rim on the side plates.
  4. Collar is a thick inflated ring: a slim neck seal.
  5. Harness straps are flat grey sticks: webbing width and thickness, buckles, curving over
     the shoulders.
- **Secondary motion:** spring/jiggle on the reel and straps (a reel bone + SpringBoneSimulator3D).
- **Camera vs traffic:** the camera avoids being inside a car/bus/person at its final spot,
  but its ray does not test moving vehicles, so one can still pass between hero and lens.
- **Feel tuning** (needs play, not pictures): run/sprint speeds, jump height, gravity
  (1.7 g), reel pull and rope take-up, swing pump, release boost, wall-run duration, camera
  lag/auto-follow rate, FOV kick; mouse orbit sensitivity in the web view.
- Hand IK on the line beyond the upper-arm aim; landing roll at high speed; sound.
