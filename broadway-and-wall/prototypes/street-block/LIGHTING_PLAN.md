# Broadway & Wall lighting plan

**First target: native-resolution Max on an RTX 5070 Ti.** Record the display resolution, driver, engine build and frame pacing before picking a default. Extreme and Ultra render 2.25× and 4× as many pixels as native. Keep automatic quality selection and the player's choice. Every preset must keep the same city, simulation, weather and interface.

## 1. Forward+ integration

Settings, City look: **New** is described in [PHOTO_LOOK.md](PHOTO_LOOK.md). The table below is the look **Before**; where New differs, the row says so.

| Feature | Implementation in this branch | Next visual check |
| --- | --- | --- |
| Global illumination | Max and above light the shade with two lights without shadows (`atmosphere.gd _shade`: thrown back by sunlit fronts, and the open sky) and SSIL. SDFGI is off since 27 December 2026: the harbour probe laid its own ambient light over it. New, Max and above: each spot's own shade from a grid of light over the town (`city_light.gd`), in place of the two lights. | Look for lit undersides deep inside arcades. |
| Reflections | Medium and above use existing SSR and probes. Software renderers skip probes to avoid a black harbor. Use `--no-reflection-probes` to isolate probe artifacts on hardware. Water preserves nearby probe detail and blends into a shared distant cloud field. New, Max and above: the probe is for the water alone, glass mirrors its own street. | Pan until reflected buildings leave the screen. Watch for abrupt changes. Hardware rays remain pending. |
| Soft shadows | Max and above vary the existing PCSS sun angle with cloud cover and tighten contact occlusion. | Verify bench legs and roof equipment stay grounded without black outlines. |
| Cloud volume | Max and above integrate six samples through a finite cloud layer, sampling density toward the sun for self-shadow. The lower-cost sky remains in cubemaps and lower presets. | Check low-sun silhouettes, thin edges, motion and overhead cost at 1440p and 4K. |
| Volumetric light | Max and above vary fog scattering, sky fill and sun shafts with cloud cover, season and precipitation. New: one pass of haze over the finished picture (`city_air.gd`), from High up; the froxel fog rests. | Compare a sunlit avenue with heavy rain at the same camera. |
| Physically based materials | Water uses dielectric reflectance. Wet paving retains grain outside smooth puddles. Existing façade and ground textures remain in place. | Review asphalt, masonry, glazing and metal against the same sky. Coordinate any façade edits with its owner. |
| Exposure | Max and above meter the 3D camera with bounded adaptation. The UI is outside the exposure pass. New: exposure by the measured light and the curve of real cameras at every setting; the meter opens further in a street. | Walk from a shaded street to a snow-covered square and check for pumping or clipped roofs. |
| Temporal upscaling | Medium uses FSR2 at 85% per axis on Forward+. High and Max retain native resolution and TAA. | Look for ghosting on thin railings, moving cars and animated water. Compare with bilinear plus TAA. |

## 2. Verify the desktop build

Use the release engine and assets. Start at the player's normal resolution. Compare the same seed and time with the UI visible in clear July, snowy January, rain, overcast, and golden hour. Check a stationary harbor view, an orbit, a low flight and a street walk. Confirm that a city rebuild and a full Low → Max → Medium → Low cycle restore scale, shadows and exposure.

From this directory, use an imported shell-dev project for the smoke test.

```sh
godot --headless --path /tmp/gw --script "$PWD/tools/check-lighting.gd"
godot --path /tmp/gw --script "$PWD/tools/check-lighting.gd" -- --draw
```

The second command writes test-scene frames under Godot's user directory. Diagnostic switches after `--` are `--flat-clouds`, `--fixed-exposure` and `--no-fsr2`. For reproducible comparisons, turn off one effect at a time.

[PC benchmark](BENCH.md) example for the Windows export:

```powershell
& ".\Broadway and Wall.exe" -- --pcbench --pcbench-cam=quick --pcbench-q=high,max --pcbench-years=1 --pcbench-out=lighting-max.json
& ".\Broadway and Wall.exe" -- --pcbench --pcbench-cam=quick --pcbench-q=medium --pcbench-years=1 --pcbench-out=lighting-medium.json
```

Measure the full runs bracketing each disabled effect. Treat differences within their variation as noise. For a proposed 60 fps target, investigate passes over 16.7 ms and inspect the worst frames. Record VRAM use and stutters during streaming. Cloud software rendering cannot establish PC performance.

## 3. Hardware ray-traced reflections

The tested Godot 4.7.2 Forward+ API has no hardware reflection switch. Verify the target 4.8 export and renderer capabilities first. A GPU model alone cannot enable this feature.

1. Evaluate a supported renderer integration on an isolated branch. Confirm access to scene geometry, acceleration structures, depth, normals, roughness and motion vectors. Account for the cost of maintaining a custom engine if native support is absent.
2. Prototype static opaque buildings in one waterfront block. Reuse acceleration structures per mesh and update instances as lots change. Start with half-resolution reflection rays on smooth surfaces, limited range and a sky fallback.
3. Test off-screen buildings, moving objects, disocclusion and temporal denoising. Preserve SSR and probes when initialization fails or the GPU is unsupported. Avoid adding both reflection results at full strength.
4. Compare identical camera paths against Max. Require a visible improvement, stable frame times and acceptable memory use before offering a separate opt-in setting. Keep simulation and save formats independent of renderer choice.
