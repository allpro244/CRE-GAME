# Graphics review: the rounds so far

History, oldest first. The rules are in `GRAPHICS.md`. Read the newest round, and search here for the building or effect you are about to change. Add each new round at the end.

## Aerial review, 18 December 2026

The first control was `fix/city-facade-mix` at `eca24dc`. It already has a height field for district reflections, cloud shadows, AgX, metered exposure, high-detail Blender parts and multiple distance filters. The remaining skyline problem cuts across those systems. An oblique facade could lose entire floors when one bay compressed, and authored stonework could cover almost all of a wall shader. The 196.8 m precast tower on Sedgwick Reach lot 1001360002 is a useful test.

- [Compatibility study](https://github.com/allpro244/CRE-GAME/actions/runs/50339477462) and [Forward+ High study](https://github.com/allpro244/CRE-GAME/actions/runs/50340372835) isolate the wall shader. Independent visual review found clearer Art Deco recesses and little change to the dominant precast tower. Clouds moved between captures. Compare facade crops only for these two runs.
- [Integrated comparison](https://github.com/allpro244/CRE-GAME/actions/runs/50341140394) uses a fixed 60 Hz simulation step for both captures. It includes the original renderer and the revised renderer with updated precast panels, glazing and distance haze. The ten-frame warmup is for temporal history. The fixed step cannot measure throughput.
- Reproduce with the metropolis profile above, seed 20261216, classic streets, September, fair weather, 1220 × 1080. The skyline camera is 152 m high at 17:39, the approach is 65 m high at 16:00. Payload SHA-256 is `bf4eba2e78b862c111437c688738c98c7c5dac613f9ee007825713a2d109ba3f`. Each run's aerial-review artifact contains the original PNGs, reports and logs.

### Rendering and cost

The six presets map to three lighting tiers. Max, Extreme and Ultra share the top lighting tier. Ultra draws four times the native pixels and retains large tower details to 850 m plus the batch radius. Advanced graphics can keep those meshes while changing the internal resolution. Compare Ultra Auto, Ultra 125% and Max on the same Windows route before recommending a target resolution. Use BENCH.md for stock presets. Bench mode intentionally ignores saved custom settings, so inspect customized settings separately in normal play.

The screen-space and height-field reflections have different jobs. The height field estimates nearby massing and misses fine facade detail. Reflected water farther from shore relies on the procedural sky. Check reflections on a moving approach and while panning over the harbour. Check tree transitions at 120, 450 and 700 m, and street wear at 600 m. Review the first few frames after a zoom for temporal ghosting. These static studies do not test motion, Ultra GPU time or the Windows overlay.

### Integration decision

[HighPlant study](https://github.com/allpro244/CRE-GAME/actions/runs/50343884684) compares the original seed on the facade branch with a stepped Blender mechanical enclosure. Use the tower profile at revision `1d2f4ce` to repeat it. The new 780-triangle enclosure replaces the 788-triangle one only on sufficiently broad precast towers at least 170 m tall. The roof camera at 231 m shows the cooling banks, the skyline camera shows the silhouette. Both versions stayed at 1,408 roof-view draw calls. The shaft still repeats.

[Current comparison](https://github.com/allpro244/CRE-GAME/actions/runs/50344410338) uses main `54a46d1` as the control and `d24a5fc` as the candidate. The additional district styles on main cause the generator to assign Breuer to the same lot. Compare only within each pair. No renderer changes were made to the generator's family selection.

| Forward+ High, software Vulkan | Draw calls | Primitives | Reported video memory |
| --- | ---: | ---: | ---: |
| Skyline, both versions | 5,447 | 32,756,607 | 1,245 MB |
| Approach, both versions | 5,054 | 35,274,496 | 1,245 MB |

The shader can take three extra height samples for smooth district reflections. Equal geometry counts do not demonstrate equal GPU cost. Profile that change in motion on hardware. Software rendering disables the live reflection probes. No RTX timings have been obtained for these revisions.

Keep this work under review. The Manhattan references have more varied silhouettes and distinct layers of sunlit and shaded glass. The main remaining issues are repetitive tall shafts, broad flat rooftop surfaces and weak directional variation in glazing. Use a second seed with more exposed curtain wall before changing glass response again.

### Window lighting study

[Initial glass study](https://github.com/allpro244/CRE-GAME/actions/runs/50348388191) and [revised daylight study](https://github.com/allpro244/CRE-GAME/actions/runs/50350581705) use the same control, `e21f285`. Use the metropolis profile for the 16:00 approach and 17:39 skyline. The daylight profile repeats the approach at 13:00 and 19:00. Both profiles use the same city and Forward+ High settings as the integrated comparison.

Independent review rejected the first pass because dimming the entire interior also removed the light caught by shades. Revision `100aa1b` separates a cool skylight approximation behind the glass from the warmer contribution of room lights. The mix depends on solar elevation and cloud cover. At 19:00 the sun is still four degrees above the horizon. This study covers daylight through golden hour.

Generated and player offices now carry the office flag into the wall mesh. Ordinary office windows share a circuit and roller setting across three bays. Curtain walls retain six-pane office suites. Homes retain individual variation, with open sashes limited to a small subset of eligible windows. Occupancy is a deterministic visual approximation, independent of tenant and lease state. The lighting test checks the mesh flag for offices, apartments and hotels and the daylight transition on shared and fixed materials.

At 16:00 the revised blinds are visible in the square windows of the white mid-rise. Independent review recommended retaining the revision for review while flagging the tallest tower as flat at skyline distance. The 16:00 and 17:39 captures retained the draw counts, primitive counts and reported video memory in the table above. The eleven headless checks passed. These results do not measure shader time on hardware.

### District reflection study

[Matched Godot views](https://github.com/allpro244/CRE-GAME/actions/runs/50355062470) compare `3f0e7e8` with `c32870c`. The overlook and glazing profiles repeat the skyline and approach. The oblique profile looks toward the bronze tower from 104 m at 16:30. The same imported kit and capture script are used for each pair.

For each generated or player volume, the field stores the top elevation and its linear wall and glass palette weighted by height. This keeps empty texels from darkening the silhouette under bilinear sampling. Landmark sections without a finish use a neutral default. Changes to a facade invalidate the affected tiles even if the roof height stays constant. A demolition reveals the material and height underneath.

High, Max, Extreme and Ultra trace up to 8, 10, 12 and 16 coarse samples respectively, with a short refinement at a facade hit. Low and Medium skip the district trace. The additional three half-float channels cost six bytes per texel in each field copy, capped at 6 MiB per copy. The Sedgwick Reach comparison allows up to 4 MB of additional reported static and video memory each. Draw and primitive budgets remain unchanged.

The field approximates massing, finish and illumination. It cannot reproduce an individual reflected window or a gap below a skybridge. The existing sky, reflection probes and screen-space paths still provide other reflections. Hardware ray tracing would require a separate acceleration structure, ray pipeline, denoising and device fallback. There is no hardware ray tracing switch in this study.

All three Forward+ High pairs passed. The skyline, oblique and approach kept 5,447, 3,278 and 5,054 draw calls respectively. Primitive counts were identical within each pair. Reported static and video memory each increased by 3 MB. Independent visual review found the bronze tower reflected adjacent buildings at both distances, with soft, blocky edges and a repetitive window grid on the white tower. Check those edges in motion on hardware before approval. These screenshots use software Vulkan without live probes and do not establish GPU frame time.

### Sky and lighting study

Compare [the first pass](https://github.com/allpro244/CRE-GAME/actions/runs/50358427741) and [the revised pass](https://github.com/allpro244/CRE-GAME/actions/runs/50360277308) to the same merged control `cc75f1a`. The first pass lost tower and cloud contrast toward the low sun. Revision `10bf5cd` reduces forward scattering near the existing solar glow, shortens the cloud fade near the horizon, and preserves more clear air before the haze builds up.

The sky approximates single scattering with wavelength-dependent Rayleigh coefficients and a forward aerosol phase function. It blends with the existing solar palette, with less influence under overcast. The water and sky share the direction of the ground shadows. The decal and sky still use different noise fields, so individual cloud shadows will not line up exactly.

The High review uses the filtered cloud layer. Max and Extreme integrate six samples through the volume, Ultra ten with a second sunward density sample. Ultra extends the volumetric lighting range from 260 to 420 m at equal integrated extinction. These are quality choices that need moving-camera GPU measurements. The visibility sweep checks settings and numeric ranges in 3,600 cases across six quality presets, six weather states, four months, five times and five camera distances.

Use the September metropolis payload and Forward+ High as above. Run the following profiles with tools/graphics-review.sh.

| Profile | Camera height | Hour | Weather | Inspect |
| --- | ---: | ---: | --- | --- |
| overhead | 342 m | 17:39 | Fair | Lot boundaries and rooftop contrast |
| overlook | 152 m | 17:39 | Fair | Shaded walls and shoreline |
| golden | 152 m | 18:25 | Fair | Tower silhouette against the low sun |
| rain | 152 m | 15:00 | Rain | Near roofs and distant visibility |

All four revised pairs matched their controls in draw calls, primitive counts and reported static and video memory. In the golden camera, the upper tower crop (x 446–518, y 324–469) had an 8-bit Rec.709 luma standard deviation of 16.0 in the control, 9.7 in the first pass and 14.9 in the revision. This is a local contrast check for the loss of window detail, not a scene-wide score. Fixed-step software Vulkan captures do not measure RTX frame rates, motion stability or Ultra image quality.

## Postwar office architecture review, December 18

Compare main 9c2c5bd9 with 04df29d2 in [the matched run](https://github.com/allpro244/CRE-GAME/actions/runs/50383557985). Each JPEG shows the control above the revision. These are crops of the same fixed Godot 4.8 Forward+ High camera at 1220 × 1080, seed 20261216, fair September weather, traffic and names hidden.

| View | Draw calls before → after | Primitive change |
| --- | ---: | ---: |
| [152 m skyline](broadway-and-wall/prototypes/street-block/shots/architecture/skyline.jpg) | 5447 → 5465 | +11006 |
| [342 m aerial](broadway-and-wall/prototypes/street-block/shots/architecture/overhead.jpg) | 4696 → 4716 | +12582 |
| [65 m approach](broadway-and-wall/prototypes/street-block/shots/architecture/approach.jpg) | 5054 → 5078 | +11456 |
| [241 m roof detail](broadway-and-wall/prototypes/street-block/shots/architecture/crown.jpg) | 1551 → 1523 | −115076 |

Generated Breuer offices use paired vertical ribs aligned with window bays. The 54-storey tower on 1001360002 replaces its equipment screen with a stepped lift house and cooling galleries. Two smaller offices on 1001030001 and 1000210002 use an offset plant room. The fit test reserves a metre around the perimeter. Rebuild the single-surface parts with Blender in background mode using blender/terraced_plant.py and run tools/check-skyline.gd after reimport.

The first pass had two dark stripes that read as missing floors. The revision halves their height on the facade and adds four louvres to the blank central panel. The check allows 1% extra counters for the added geometry. Reported video memory stayed at 1248 MB and static memory rose by at most 1 MB. These software-rendered frames do not establish Ultra performance, camera-motion stability or RTX frame times.

### Harbor water and far shore

The original sea spans 40 km, but the camera's far plane is 9 km away. From a 152 m camera that exposes nearly a degree of sky beneath the distant hills. [First study](https://github.com/allpro244/CRE-GAME/actions/runs/50366135720) matched the far water and lower sky colors and removed the white gap. The flat strip that remained was most visible at sunset. The channel job in that run failed during Blender setup.

[Revised study](https://github.com/allpro244/CRE-GAME/actions/runs/50367800947) compares `10660bf` with merged main `9c2c5bd`. The sky projects the shore at an assumed distance of 11 km, adjusting the waterline with camera height. The horizon is a procedural backdrop. The actual coastline, buildable land and camera clip are unchanged.

The water filters wave slopes by projected pixel footprint and transfers unresolved variation to roughness. Low through High use four swell directions. Max, Extreme and Ultra add two longer wave trains. The local reflections setting still controls how the harbor falls back to the sky. The lighting tests verify sky and water color and glare agreement in the 3,600 visibility cases.

Use the same Sedgwick Reach payload and High settings as the lighting study. In addition to overlook and golden, use quay (16 m at 16:00, looking toward the docks) and channel (124 m at 15:00, looking along the waterfront). Keep sky and water in the same revision as harbor_clouds.gdshaderinc.

[Final comparison](https://github.com/allpro244/CRE-GAME/actions/runs/50369633064) uses the same control and revision `2d126c5`. Five scales of wind ripple fade independently. The previous cutoff left oversized swells through the middle of the channel. Independent review found a more natural scale transition and retained shoreline reflections. A soft blue band still appears at the far shore.

In the overlook crop at x 100–239, mean 8-bit luma in six-row strips starting at y 390, 403 and 426 changed from 156, 192, 109 to 172, 132, 115. This local test detects the bright stripe between the hills and water. The golden view has 5,415 pixels above luma 240 in the sun path (x 460–799, y 446–509), down from 6,449. All four pairs matched in draw calls, primitive counts and reported static and video memory. These fixed-step High captures do not test temporal aliasing, Ultra swell or hardware frame times.

## Facade motion review, December 18

[Matched Godot run](https://github.com/allpro244/CRE-GAME/actions/runs/50415779782) compares aa495061 with 6ae2952c. Sedgwick Reach, seed 20261216, payload SHA256 `bf4eba2e78b862c111437c688738c98c7c5dac613f9ee007825713a2d109ba3f`. Godot 4.8 Forward+ High, software Vulkan, 1220 × 1080, fair September weather, traffic and labels hidden. The 152 m camera starts at 17:39. The 65 m and 241 m checks use 16:00.

[Skyline](broadway-and-wall/prototypes/street-block/shots/facade-motion/Skyline.jpg) · [Approach](broadway-and-wall/prototypes/street-block/shots/facade-motion/Approach.jpg) · [Roof detail](broadway-and-wall/prototypes/street-block/shots/facade-motion/Roof-detail.jpg)

The 82–142 mm joint between the concrete fins can dominate a single sample at distance. The vertex shader closes the inner edges as the joint becomes unresolved, retaining the outer shape. Partially covered office windows now retain a share of their reflection as their edges move across a pixel.

Run `python3 tools/measure-ribs.py DIRECTORY pan` or `push` on the extracted artifact. Each sequence tracks 96 heights on each of six ribs on lot 1001360002 for 13 frames. Contrast measures the peak brightness in the core relative to the sides, in 8-bit luma units. Step is the absolute change in that contrast between frames.

| Move | Mean step before → after | 95th percentile step | Samples below 10 contrast |
| --- | ---: | ---: | ---: |
| Pan 2.76 m | 4.35 → 1.86 | 22.07 → 4.36 | 8.40% → 0% |
| Forward 16.2 m | 4.42 → 1.69 | 21.27 → 4.13 | 6.81% → 0% |

Independent inspection found continuous ribs on the upper shaft, retained near detail and slightly softer glass contrast on approach. At the starting pose both builds drew 5,465 calls and 32,767,613 primitives. The approach and rooftop matched their controls at 5,078 and 1,523 calls respectively. Video memory remained 1,248 MB and reported static memory rose by 1 MB on approach. These counters do not capture fragment cost. Check GPU frame times and moving glass at night on Ultra before generalizing beyond this tower.

## Photographic finish and native temporal AA

Forward+ Medium and higher apply an optional SDR color pass after temporal resolve and AgX, before labels and the web UI. It increases midtone separation, cools neutral shade and warms bright surfaces as the sun falls. Rain and fog ease the color adjustment. Adaptive sharpening targets intermediate contrast and backs off on flat sky and high-contrast edges. Auto reduces the strength above 100% render scale. The one shared full-screen pass is hidden when both effects are disabled. Low and Compatibility skip it.

In Graphics, select **FSR 2 Native AA** to set render scale to 100% and use FSR 2 instead of Godot TAA. Changing scale away from 100% returns AA to Auto. FSR 2 controls its own sharpening, with Minimum as its lowest setting. The separate adaptive filter is never stacked on top. To compare the previous High finish, use Auto AA at 100%, disable Photographic color and turn Adaptive sharpening off.

### NVIDIA feasibility

The stock Godot 4.8 Windows export used here has no DLSS or DLAA scaling mode. The [Godot scaling options](https://docs.godotengine.org/en/stable/tutorials/3d/resolution_scaling.html) and the [NVIDIA integration checklist](https://developer.nvidia.com/rtx/streamline/get-started) describe different integration points. There is no NVIDIA runtime or DLSS setting in this build.

For a Windows prototype, build a matching custom Forward+ export template and verify the graphics backend and SDK initialization requirements before device creation. Check driver and device support before offering a mode. Replace the temporal resolve before post-processing and supply HDR scene color without UI, depth, jitter, exposure and motion vectors. Check moving traffic, glass, animated trees and water. Use SDK-recommended input dimensions for Quality and full resolution for DLAA. Reset history on camera cuts and resizes. Keep the web UI at output resolution and retain the standard Godot path if initialization fails.

On an RTX 5070 Ti, compare native TAA, native FSR 2, DLAA and DLSS Quality at matched output sizes. Record GPU frame time, 1% lows and dedicated memory after warm-up in the same dense city. Inspect fine mullions in motion, disocclusions, wet roads and UI sharpness. Frame generation would require separate presentation and latency work.

### Matched captures

[Five review jobs](https://github.com/allpro244/CRE-GAME/actions/runs/50422542766) compared 9ddeb45 with 600a24e on Godot 4.8 Forward+, Vulkan llvmpipe, High, 1220 × 1080, seed 20261216. These are software renderer counters. RTX frame times and Ultra performance remain unverified.

[Aerial](broadway-and-wall/prototypes/street-block/shots/photographic/Aerial.jpg) · [Daylight](broadway-and-wall/prototypes/street-block/shots/photographic/Daylight.jpg) · [Sunset](broadway-and-wall/prototypes/street-block/shots/photographic/Golden-hour.jpg) · [Rain](broadway-and-wall/prototypes/street-block/shots/photographic/Rain.jpg) · [TAA vs native FSR 2](broadway-and-wall/prototypes/street-block/shots/photographic/Native-AA.jpg)

- One extra draw call and two triangles. Video memory grew 10–11 MiB. This exceeded the initial 0.5% limit. The finish test now caps video memory growth at 8 bytes per output pixel rounded up to whole MiB and enforces a single quad. It retains the 0.5% static memory tolerance.
- The first grade clipped 159,097 red samples in the sunset. The revised roll-off restores the control count of 5,644. The test rejects a rise above 0.1% of the frame in any channel.
- Over 13 pan frames, mean rib contrast increased from 36.64 to 46.44. No samples fell below 10. The motion test warned about higher absolute variation (mean 1.86 to 2.10 and p95 4.36 to 5.08). Check shimmer on hardware before promotion.
- Both AA crops use the new finish and automatic sharpening for each mode. Their original control images match byte for byte. Native FSR 2 at 100% with TAA disabled used 1,346 MiB and 5,508 calls versus 1,259 MiB and 5,466 calls with the new TAA finish. Small roof edges look harsher. Native FSR 2 remains optional and was only tested at a fixed pose.

## Build Desk design fidelity

The desktop studio and job viewer request a private Godot viewport. It draws the delivered building via the same dynamic item conversion and cell builder as the city. Camera changes reuse the existing geometry. The viewport borrows city materials and sun lighting and places the design on its parcel with a five-metre grid. Street traffic, surrounding buildings, weather overlays and the full-screen city grade are excluded. The standalone viewer is retained for disconnected clients or if a frame fails or takes over eight seconds.

The page requests at most 12 preview frames per second, with one outstanding request and a 960 px long-edge limit. These are bandwidth limits. Actual Windows WebView frame time and GPU readback cost still need measurement. Confirm on desktop that spinning, dragging, zooming, switching lots, closing the desk and reopening a construction job behave normally.

[Matched Godot captures](https://github.com/allpro244/CRE-GAME/actions/runs/50433382239) use the same test parcel, lighting, preview rig and cameras for f394960 and 2bb8217. They isolate renderer changes. The earlier desktop viewer itself is not shown. The upper image in each pair is the old renderer.

- [Recessed loggias and trim](broadway-and-wall/prototypes/street-block/shots/build-desk/residences.jpg)
- [Green roof and crown](broadway-and-wall/prototypes/street-block/shots/build-desk/aerial.jpg)
- [Stepped office with glass bays and upper cladding](broadway-and-wall/prototypes/street-block/shots/build-desk/office.jpg)

Run `node prototypes/street-block/tools/desk-validation.mjs` from broadway-and-wall for fit rules, legacy material aliases and preview/delivery payload equality. Run the headless Godot checks in tools/check-desk.gd and tools/check-preview.gd on an imported shell project. The latter also accepts `-- --pictures=DIR` with a rendering device to exercise JPEG capture.

## Plaza and office daylight review, December 19

Compared 3842183 with the planting, office and material changes on a Langwick Point district from seed 7890. Payload SHA-256 was `73db3838f1d9dc51e02c7eff28c08d8ab8b0b66054434114ef53ae7b67876795`. Godot 4.8 used High, Compatibility on llvmpipe, 1280 × 720, September at 15:00, fair weather. Staged six floors on lot 1000750003 with a 52 × 24 m footprint.

| View and camera (eye → target in payload metres) | Before | After |
| --- | --- | --- |
| Avenue, final fit-out (554, −4, 3.1 → 571, 14, 2) | [Walk](broadway-and-wall/prototypes/street-block/shots/daylight-finishes/Walk-Before.jpg) | [Walk](broadway-and-wall/prototypes/street-block/shots/daylight-finishes/Walk-After.jpg) |
| Breuer, 1981, facade condition 0.44 (551, −7, 10.5 → 571, 14, 9) | [Concrete](broadway-and-wall/prototypes/street-block/shots/daylight-finishes/Stone-Before.jpg) | [Concrete](broadway-and-wall/prototypes/street-block/shots/daylight-finishes/Stone-After.jpg) |

The generated district view (600, −22, 56 → 534, 26, 15) went from 2,670 calls and 19,781,210 primitives to 2,766 and 19,618,226. Static memory went from 179 to 181 MB and video memory stayed at 758 MB. Mixed young and mature trees split more batches. The planting study alone reached 2,761 calls. The counter, screens and chairs are shader details. Upper floor interiors remain subtle at grazing angles. Next check tree batching and glazing transitions in motion on Forward+ hardware. The software stills do not establish GPU performance or temporal stability.

### Snow across Rookwich Square

Seed 12345, payload SHA-256 `115c31293aa1bbf98022aac0ca01cde561e16fc1d2dfd3b6c0cb4f71251c2c10`, eye (40, −140, 245) → (1, 9, 5), January 13:00 clear, snow cover forced to 0.55 in the capture project. Godot 4.8 Compatibility on llvmpipe, tier 0, 1280 × 720, traffic and flow hidden. Some kit meshes and surface textures were unavailable in both captures.

The baseline (`square-before.png`) shows regular diagonal stripes across the oval. The revised view (`square-after.png`) shows irregular exposed grass and larger patches on roofs. Both captures used 737 draw calls, 1,737,002 primitives, 178 MB static and 440 MB video memory. Images are local to the review workspace. Check snow edges in motion on Forward+ hardware with the full asset set.

## Park distance review, 19 December 2026

Langwick Point, seed 7890, 160-volume district from payload SHA256 b272a3cce22061f45a90b0689ac9dcd775d642df044503be4eba076387150de1.
Godot 4.8 Compatibility High, 1120×630, eye (-203,-517,710) toward (96,23,0) in payload coordinates,
26° field of view and a 2 m capture near plane on both sides to avoid software depth artifacts.
Matched images supplied in chat. January snow at 15:00 (Park-Snow-Before.png and Park-Snow-After.png)
went from 1,887 to 1,793 calls and 7,489,235 to 7,512,261 primitives. July fair at 15:00
(Park-Summer-Before.png and Park-Summer-After.png) went from 1,896 to 1,802 calls and
6,891,825 to 6,914,851 primitives. Distant trees use 50 triangles instead of 32 in one surface
instead of two. The extra geometry separates branches and foliage and restores the pond edge.
The next check is motion through 700 m on Forward+ hardware. These stills do not measure GPU time.

## Build desk roof and camera studies

The picker checks the facade at the roofline, including an upper band. Recheck the automatic choices in `streetFacade` when changing `world.gd`'s `_family` pools or lot hash. The two implementations agreed on 504 combinations of lot, use, era and height. The desk validation harness covers saved finishes and colorways. The skyline harness checks tint at topping out and delivery, and the preview harness checks vertical camera travel without a rebuild.

Local studies in `Build-desk-studies.html` compare a 17-floor, 60.35 m office on a 20 m square footprint with Park Avenue Bronze in carbon and a green roof. Godot 4.7.2 Compatibility on llvmpipe, 416 × 470, azimuth −0.67, elevation 0.10 radians, sun rotation (−40°, −35°, 0°). The original and tinted Slender lantern each used 35 draws and 21,238 primitives. The original and tinted Square lantern each used 35 draws and 21,286 primitives. Close views used 3.2× zoom. Next check right-drag at high zoom in the Windows WebView with Forward+ and moving shadows.

### Parcel selection at 224 Batterymarch

Rookwich seed 12345, payload SHA-256 `115c31293aa1bbf98022aac0ca01cde561e16fc1d2dfd3b6c0cb4f71251c2c10`, June 13:00 clear, tier 0, 1280 × 720, Godot 4.8 Compatibility on llvmpipe. Selected and hovered 1000130001 with neighbour 1000130002. Traffic and flow hidden. Some textures and kit meshes were unavailable.

Local captures `parcel-before.png` and `parcel-after.png` look from (209, −304, 95) to (273, −219, 15). The yellow prism and teal neighbour outline disappeared. In this first pass foreground buildings hid the rear boundary. Draw calls fell from 591 to 589 and primitives from 1,775,181 to 1,775,151. The reverse angle in `parcel-front.png` from (332, −154, 108) shows the gold line following the angled frontage. Check visibility at low camera angles and motion on Forward+ hardware.

The final selection in `parcel-visible.png` uses a 5 px gold rim, up from 4 px in the first review. It follows the ground boundary and draws through buildings so the whole parcel stays visible. Hover and ownership lines stay at 2 px.

## Park landscape review

Controls from 847dd0260 and park-landscapes candidates. Godot 4.7.2 Compatibility on llvmpipe, max, fair, January at 14:00, 1120 × 800, three frames, LIFE_HIDE=traffic,flow. Captures are outside Git in /workspace/Parks.html.

| Site and payload SHA-256 | Eye | Before and after | Draw calls | Primitives |
|---|---|---|---|---|
| Rookwich 12345, 7a8d4dea1da7279cec916cb8819d88490a555511a002512136f87144a3e5b1bd | 45,-67,67,0,8,0 | [Original](/workspace/winter-original.png) · [Garden](/workspace/oval-winter.png) | 3714 → 3778 | 17,614,196 → 17,218,431 |
| New Falwold 42, 5df043190f01d41587b25ec26c20279d1bfacf3a818809426390d4448b0fcf09 | -357,-263,120,-432,-150,0 | [Original](/workspace/civic-before.png) · [Garden](/workspace/civic-winter.png) | 3174 → 3261 | 10,571,215 → 10,715,466 |

The oval gained four visible entrances. The civic wings have paved surrounds and an offset fountain. [July view](/workspace/civic-summer.png) at -375,-237,93,-432,-150,0 shows the summer canopy. Extra local batches for borders, firs and lamps increase calls. Both controls and candidates exceeded the software renderer's 4096 shader instance limit. No Forward+, motion or Windows GPU verification. Next inspect the fir silhouettes and winter branch density close up, then pond-side layouts. See prototypes/street-block/PARKS.md in the game folder.

### Shoreline pass

New Falwold 42, same payload and settings as the civic review, eye -96,-185,190,-154,-18,0. [Before](/workspace/pond-before.png) at 4998e52bf and [after](/workspace/pond-garden.png). The new circuit follows the bank and links all four entrances. Added seating and grouped trees account for additional batches. The first pass showed depth stripes at distance. The final pass separates gravel from edging and caps the Compatibility lawn depth adjustment at 8.5 cm. The existing shader instance limit still applies. Next compare movement across the pond in Forward+.

## Architecture review candidate · fd9a9857f base

See [implementation and elevation register](broadway-and-wall/ARCHITECTURE_PLAN.md). New modules live in `blender/neighborhood.py` and `assets/kit/neighborhood.glb`. The same fit rows feed the desk, the city and its inspector tests. The signature resolver retains saved keys.

Rookwich 12345, 381 parcels, 1280 × 720, Godot 4.8 Compatibility, software OpenGL, daytime with shadows. Compare identical payload, camera and light against the original audit at 847dd0260. These are observed submissions in the review viewport. The revisions and the automatically selected buildings both differ, so this comparison cannot isolate a single shader or kit.

|View|Visible primitives, audit → candidate|Draw calls, audit → candidate|
|---|---:|---:|
|150 m|692,260 → 885,073|2,639 → 2,147|
|300 m|809,381 → 855,810|2,601 → 1,853|
|600 m|799,493 → 862,132|2,147 → 1,443|
|960 m|596,027 → 685,516|1,267 → 1,184|
|Skyline|748,227 → 804,288|2,070 → 1,557|

The candidate submits more primitives at all five views, especially 150 m (+27.9%). Draw calls fell across all five. The first integrated candidate submitted 1,063,434 primitives at 300 m. Eleven Beaux-Arts volumes accounted for 437,636 assembled triangles in a diagnostic of static walls. Moving small ironwork to separate batches reduced the 300 m submission to 855,810 while retaining the main rails. Check transition distance and visibility in motion before accepting. No FPS conclusion from software rendering.

Visual checks cover four actual landmark claims, 36 controlled landmark plans, 13 solver forms and near, pedestrian and overhead views of the ten new studies plus seven controls. Crystal regained its blue glazing. Transfer bands now support the changing rhythm of the rotating Prism. Garden doors can sit outside the center crop. The deck study still has closed backing and must stay out of the catalog. Recheck materials under Forward+, rain and low sun. Run the PC benchmark before release.

### Revised facade distribution and detail batches

Repeat of the Rookwich comparison above with revised use eligibility. Continuous structural balcony rails share end posts. Smaller rails travel with the close-up grille. Only fine balcony and dock meshes use 40 m groups within the current cells, so a nearby building keeps fewer distant parts active. The period regression now checks aggregate instance counts per part across groups.

|View|Revised primitives|Revised calls|
|---|---:|---:|
|150 m|674,870|1,825|
|300 m|725,137|1,765|
|600 m|713,860|1,424|
|960 m|561,674|1,172|
|Skyline|668,074|1,546|

Both counts fell below the original audit in all five views. At 150 m the reductions were 2.5% for primitives and 30.8% for calls. Checked static closeups of the balcony, both industrial types and Streamline. Verify moving transitions and frame times on Windows hardware. Automatic selection also changed between runs.

## Daylight blocks and service roofs · 20 December 2026

Compared the unmodified 0c52eea game shell with the same generated payload, weather, clock, FOV and camera transform. The owner comparison set is in Daylight-Review.zip with original PNGs, a per-pose CSV and the external replay scene. The review used Godot 4.8, High, Compatibility on llvmpipe, 1024 × 640, month 9, names and moving flows off, parked cars on. Captures follow a single completed draw per pose. These are still-image workload checks. They cannot establish GPU frame times, temporal stability or Forward+ appearance.

The photographic references were industrial Brooklyn and mixed-height blocks in New York and Philadelphia. Grouped bays, parapet returns, equipment access, daylight on adjacent wall planes and the size of repairs relative to the street were the most useful comparisons.

1. Recover mass and material at the map camera. Project window returns from the close-view recess depth, filter masonry, restore the tall Parkstone end stacks and group central piers. The texture cache now measures a grid of linear reflectance samples instead of a single central point.
2. Break up roof plates according to construction. Use sheet seams, local repairs and runoff aligned to the parapet, smaller cabinets on compact sites and paired service rows on suitable commercial roofs. Rebuilt the four-material packaged unit in Blender, 216 triangles down from 224. Revisited the first pass to reduce roof brightness.
3. Tackle repetition and pixel noise. Vary leaf timing consistently through distance changes, reduce weed sparkle and filter road sealant by pixel coverage. Preserve normal map controls and existing weather choices.
4. Gate the change on the 22 Godot checks and the paired captures. The UI clock check requires an actual viewport. The fullscreen and photo-lens checks leave the same single CanvasItem and ObjectDB exit warnings on the baseline.

Kirkbury Neck, seed 1869, natural / hamlet / metropolis. Payload SHA-256 `e746d683cacb026c1ae10a31b68b0489717534cbfbfae6f6f961b1d20dada335`. Orbit inputs use focus east/north, distance, yaw in degrees and pitch offset in radians. All views have a 72° field of view.

| View | Orbit | Light | Calls before → after | Primitives before → after |
|---|---|---|---:|---:|
| Industrial | 220,270,92,205,-0.28 | 15:45 fair | 2,608 → 2,609 | 9,569,856 → 9,590,848 |
| Office block | 107,-64,147,128,-0.14 | 12:30 clear | 3,062 → 3,065 | 9,794,356 → 9,860,380 |
| District | -30,-53,235,39,0 | 15:00 fair | 3,986 → 3,989 | 12,103,969 → 12,169,801 |

The extra modeled piers and surrounds cost at most three calls across these views. The first seed reported 580,592,562 → 580,661,986 video bytes. Keep the generated end-stack treatment limited to exposed stone elevations. The smaller plant uses existing instancing groups.

Next priority is broad daylight variation across glazed towers, particularly against the waterfront. Validate neighboring-building reflections and camera motion on Forward+ before changing tint or exposure. The software Vulkan runs ended before a usable capture. Repeated civic silhouettes, low-poly conifers, sparse industrial walls and overly broad junctions remain visible. No zoning, generated floor areas, simulation, saved designs or camera defaults were changed.

## Reflected ground, civic roof profiles, street scale and tree crowns

Reviewed the game shell at High, Godot 4.8 Compatibility on llvmpipe, 1024 × 640, 72° field of view, September. The baseline was fa317ad. The subsequent Rust month optimization left the renderer unchanged. The Kirkbury Neck payload matches the SHA-256 above. The second city, Yarworth Roads, seed 3219, classic / hamlet / village, uses SHA-256 `c2d479fbd87f5dc63fba9befd5bb35280585ffc19e006a00238ca52d8e5a8dee`. Compare equal camera transforms with labels and moving traffic hidden. Parked vehicles can change when the available curb length changes.

1. At an oblique angle the office tower read as gray horizontal strips. Reflect neighboring window bays and sample a mipmapped city ground plan on downward misses. Keep it static across building edits. The existing building field updates separately. Reduced the darkening after reviewing the first pass. Low and Medium avoid the extra ray work.
2. The waterfront revealed two red towers with identical stepped parapets. Use the generator's civic components to fit hipped roofs, bell roofs and spires. Keep the slate and copper distinct. Check the civic height mapping when changing the generator. Use the existing Blender mechanical plant on suitable broad stepped office roofs. Preserve player designs and envelope dimensions.
3. Account for sidewalks and reserved lanes before adding dividers. Resolve the two opposing footways and paint a complete crossing once, including on the classic plan. Use those crossings for visual traffic stopping distances. The natural road generator still leaves large paved junctions.
4. Give trees more irregular outlines and smoother light across a crown. Check deciduous trees, conifers and the distant representation together. Close views still reveal leaf cards.

| Kirkbury Neck | Camera input | Light | Calls before → after | Primitives before → after |
|---|---|---|---:|---:|
| Office orbit | -93,52,104,205,-0.14 | 16:30 fair | 3,494 → 3,500 | 11,500,196 → 11,588,696 |
| Waterfront eye → target | -155,115,140 → -55,-66,24 | 10:00 overcast | 4,144 → 4,146 | 12,772,577 → 12,904,888 |
| District orbit | -30,-53,235,39,0 | 15:00 fair | 4,004 → 4,028 | 12,179,191 → 12,254,700 |

The renderer reported 580,661,986 → 583,748,518 video bytes in these views. These counters do not measure shader time. All 24 Godot checks passed including reflection updates and material binding, 27 civic roof fits with clearance checks, and opposing sidewalk tests. Software Forward+ ended before the first usable frame. Next priority is to check glass edges, reflection motion and frame time on hardware Forward+, then tackle the remaining repetitive private office massing and wide asphalt at skew intersections.

## Office profiles, setback balconies and daylight

Baseline 63689f1. Kirkbury Neck seed 1869 and Yarworth Roads seed 3219 use the two payload hashes above. The game shell ran High Compatibility on software GL, 1024 × 640, September, 72° field of view. Repeat the office, waterfront and district views above, the midday orbit (107,-64,147,128,-0.14, clear 12:30), and the lower eye view (-189,-214,67 → -29,-64,38, fair 17:18).

1. Followed Classic's useStudio, scheme, designFit, deskItem and dynItems through the preview viewport, construction and completed building. Form retention and skin affect priced area and cost. Leave both, manual steps, signatures, roof overrides, zoning and saves alone. A preview with four full-width floors and twelve narrower floors exposed balcony rows suspended beside the upper walls. Attach them to the actual finished plate at each height and reject locations inside adjacent wings. Keep the proposal's neutral backdrop while following current sun, shadow and ambient settings.
2. Give long postwar slabs projecting piers and parapet returns. On eligible roofs use paired service cores, fitted mid-rise lift houses, lanterns or continuous inclined screens. Clip the choice by roof clearance, upper plate, era, family and height. The Blender source for the three new instanced details is terraced_plant.py. These automatic profiles only apply to the initial generated city. Keep the existing named crown picker and do not substitute any profile for a plain player-built block.
3. Sample the local horizon for diffuse light on sheltered facades and roofs. Use the existing height field, skip the additional samples on Low and Medium or with AO disabled, and reduce the added fill with actual SDFGI. The first pass put blades only on the upper shaft. Extending the pattern down the tower improved continuity. Reducing normal bias exposed spots on paving in the diagonal neighborhood. Keep the original receiver offset and widen shadow filtering with cloud.

| Integration study | Draw calls before → after | Primitives before → after |
|---|---:|---:|
| District | 4,090 → 4,106 | 12,290,296 → 12,349,758 |
| Midday | 3,077 → 3,067 | 9,983,610 → 9,971,308 |
| Waterfront | 4,192 → 4,217 | 12,913,328 → 12,885,076 |

These measurements are from the second architecture study before the final spacing and shadow adjustments. Software geometry counters do not measure GPU frame time. The family matrix exercises the profile solver at 5, 10, 15, 25, 35, 50 and 70 floors. It is not a visual acceptance test of every combination. Next, review moving sun and glass at hardware Forward+ quality and address repetition across the smaller, still rectangular private buildings.

## Mid-rise neighborhood review, December 20, 2026

Baseline `4af9281`. The generated-city comparison used the game shell with the same frozen payload, camera transform, 72° field of view, month, time and weather per pair. High, Compatibility, Mesa software rendering, 1024 × 640. Traffic, flow and labels hidden. Generate from `broadway-and-wall/prototypes/street-block` with `bash tools/payload.sh 9364 natural town metropolis /tmp/tar.json` and `bash tools/payload.sh 1673 natural hamlet metropolis /tmp/whit.json`. Run `tools/check-neighborhood.gd` with both payload paths after `--` to check lot identity and order independence.

1. Repeated designs cluster even when parcel IDs differ. Use reversed survey edges to identify physical neighbors. Keep the existing use, year and height candidate pool. Prefer a fit to the street width, breaking ties by adjacent family. Reuse the choice for walls, roofs, props and signs. Product, landmark and designed builds retain their own paths.
2. Retain the Build Desk catalog and saved keys. Across 96 material keys and seven fixed heights (5, 10, 15, 25, 35, 50, 70), 391 of 672 elevations were outside the listed fit ranges and seven exercised an internal material. The isolated stress plates bypass normal assignment. Judge street identity at permitted heights. Brick, Romanesque lofts, mills, mixed-use podiums, clinics, screened offices and arched residences get bay-aligned Blender parts. Postwar office fins and residential terraces reach more mid-rise floors. Vary duplex balcony stacks and retail canopies. Emit dormers only on a constructed mansard.
3. Inspect ordinary blocks from above. Reduce over-bright membrane and silver coating tones, vary the scale of service structures and limit repeated water tanks on lower roofs. Keep a conservative collision envelope around the roof equipment.

| City | Occupied lots | Shared edges | Same base family before | After |
|---|---:|---:|---:|---:|
| New Tarrcombe | 590 | 375 | 23 | 4 |
| Whitworth Reach | 311 | 158 | 16 | 5 |
| Kirkbury Neck | 221 | 133 | 6 | 0 |
| Yarworth Roads | 204 | 116 | 13 | 5 |

Only exact shared edges of at least 2 m are counted. Partial overlaps and lots across a street are outside this metric. Ten matched views of the first two towns totalled 39,563 → 39,585 draw calls and 151,582,358 → 145,178,100 submitted primitives. The overhead park view rose from 5,432 to 5,594 calls. These counters do not establish frame time. The remaining priorities are the flat appearance of tall curtain-wall boxes, repeated opaque clinic glass and the transition between the near and far window materials. Verify on hardware Forward+ and in installed saves.

## Daylight through tower glass and compact roof profiles, December 20, 2026

Baseline `1368b9e`. New Tarrcombe, seed 9364, 656 parcels and 840 building volumes. Compared frozen month 9 shell captures with identical cameras, time and weather within each pair. High, OpenGL Compatibility, Godot 4.8, Mesa llvmpipe, 1024 × 640, 72° field of view. Traffic, pedestrians and labels hidden.

1. Interior light and specular light have different inputs on Compatibility. A five-value calibration with sky ambient and sky reflections confirmed that the renderer decodes emission from sRGB. Keep incident radiance linear. Encode only the upper glazed interior contribution on Compatibility. The first comparison overpowered the reflected buildings. Account for inward transmission through the coating when skylight illuminates the room. Keep room geometry visible beyond the pressure-cap fade.
2. The skyline previously assigned every hit a 3.2 m window grid. Fit bays along the dominant wall and store its orientation and opening fractions in one RGBA8 texture. Paint both maps together, with the same dirty tiles and height order. Take one nearest sample for a detailed wall hit. The new map costs at most 4 MiB each on CPU and GPU. Reflections still approximate setbacks, short walls, parks and plant enclosures. A park can appear as a solid green patch.
3. Fit the top plane to eligible generated towers on convex four-sided lots. Harbor uses a shared ridge across two roof planes. Facet tapers its folded bays above a floor joint. Exchange continues straight to a sloping termination. Use the Blender IntakeCap and weathered standing seams. Leave stepped wings, player designs, saved tiers, simulation floor plates and priced area alone.

| View | Draw calls before | Draw calls after |
| --- | ---: | ---: |
| Harbor, afternoon | 2,634 | 2,627 |
| Folded offices, clear | 3,839 | 3,477 |
| Exchange, afternoon | 6,275 | 5,866 |
| Waterfront map | 3,193 | 3,162 |
| Park frontage | 4,555 | 4,330 |
| Central offices | 4,847 | 4,843 |
| Aerial overview | 5,594 | 5,592 |
| Overcast avenue | 4,702 | 4,875 |

Single-frame counters include culling and camera history. The run order differed between captures. The widest view changes little and the overcast view costs more. Reported video memory rose by about 1.4 MiB. These samples do not establish GPU frame time. Check motion on hardware, especially panning through the room fade, high-contrast roof edges and the interaction of nearby screen reflections with the approximate district field. Next address tree crowns and broken ground shadows in reflections across parks.

## Park light, neighboring towers and service roofs, December 20, 2026

Compared the Godot shell at `1b23c6f` with this revision in New Tarrcombe, month 9, seed 9364. The frozen payload has 656 parcels and 840 volumes. SHA256 `2628bd4cf27e61ebf90950a54301f1867b3645e771a11ad5f916d8c3faf77c27`. The intervening change to main affected Rust only. The owner's comparison files are Park-Views.html (before and after sliders) and Park-Review.zip (native PNGs, poses, logs, measurement scripts and scene payload). Regenerate street props for each revision before importing.

1. The fountain park used a ring of 29 firs and 17 planes. It now has 6 firs, 19 planes and 19 locusts, including small groups inside the walks. The central lawn, seating and approaches stay open. Blend out the 3.5 m grass tile, its normals and occlusion together. Keep shorter grass variation in world space, fading before it aliases. A smaller branch cluster now stays nearer to its supporting twig at distance.
2. Reuse surveyed walkways and actual tree placements for reflections. Two filtered coverage layers at 6 and 12 m have separate deciduous and evergreen channels. The extra texture is at most 512 squared RGBA8 with mipmaps. Downward rays missing the building field can see paths, fountain basins, crowns and approximate shadows. The lower glass still lacks individual branches. Test in motion with screen-space reflections.
3. Resolve near-equal towers within 58 m after checking use, period, height, frontage and shared edges. Reserve explicit designs. In nine generated cities, 474 lots at least 45 m high yielded 487 pairs within three nominal floors of each other. Matching base facade families fell from 36 to 1 (New Tarrcombe, 5 to 0 among 64 pairs). This metric ignores paint and cannot measure similarity of outlines. Separate gray material comparisons revealed one persistent box profile. Fit a low offset lift on compact neighboring Breuer offices where the roof has room. On long slabs align the service enclosure and piers to the mullion grid.
4. Finish gallery stairs at the coping instead of blocking the roof with repeated enclosures. Use twin condensers, service pads aligned with equipment rows, perimeter staining and age-dependent drain collars. These changes leave floor areas, program selection, player designs and the simulation intact.

Godot 4.8, High, Compatibility, Mesa software rendering at 1024 × 640, 72° vertical FOV. Traffic movement, crowds and labels hidden. No simulation advancement. Coordinates use the review camera convention. Map views use focus, distance, yaw and pitch offset. Close views give the eye and target.

| View | Pose | Hour and weather | Draws before → after | Primitives before → after |
| --- | --- | --- | ---: | ---: |
| Fountain | 7,36,114,132,-0.19 | 14.25 fair | 4,102 → 3,779 | 16.16M → 15.62M |
| Walk | -40,17,35,20,48,4 | 14.25 fair | 3,756 → 3,751 | 14.44M → 15.03M |
| Reflection | 5,40,42,47,-28,29 | 11.5 clear | 3,914 → 3,047 | 13.10M → 11.95M |
| Aerial | -30,10,370,214,0.04 | 15 fair | 5,592 → 5,589 | 17.09M → 17.44M |

Counters are individual frames. Camera order and culling vary. The finer tree meshes raise primitive counts at the walk and district views. Reported video memory rose by about 3.1 MiB in these captures. Check GPU timing and transitions before inferring performance. The next geometry review should check long uninterrupted street walls, especially mid-rise party walls and the roof edge seen from above.

### Office shoulders and masonry openings · New Tarrcombe

On generated stock, trim the final few storeys of eligible convex office plates on a bay grid. Keep a continuous lobby, roof plant clearance and the original material above the terrace. Long service piers retain the parent grid through the setback. The renderer keeps the original simulation area and lot. This is a visual approximation of stock buildings. Player-authored sections and roof choices are unchanged.

The Blender kit adds folded fins and curtain posts. Brick sills and lintels follow the shader openings, including the wider centre bay. Check the long dark office at camera eye (-104, -47, 91), target (-175, 16, 55), 15 clear and the brick block at (-132, -185, 38), target (-94, -155, 13), 13 fair. Use seed 9364 and the same payload between captures.

A headless sweep on a 40 × 24 m lot sampled 96 variants at 5, 10, 15, 25, 35, 50 and 70 storeys. Of 274 within the catalogued height ranges, 38 → 68 had at least 0.5 m of sustained side movement (largest 90th to 10th percentile spread of four side extents between 12% and 90% of height, above 4.5 m). Straight profiles also have a place. Total shell and finish triangles for that subset rose from 8,429,440 to 8,667,760 before culling. This equal-weight geometry sweep cannot predict city frequency or GPU frame time. Use check-office-terraces.gd and check-brick-reveals.gd for alignment regressions.

### Daylight through glass · New Tarrcombe

The slat filter applies to fine lines. Keep the backing of a suite visible until the larger opening merges with its neighbours. The resolved and filtered paths now use the same sky source, with transmission through clear glazing on the inward and outward trip. Emission on upper windows stays linear until the final Compatibility conversion. The specular blend with reflection probes no longer controls the intensity of room lighting.

On detailed reflected buildings a single height lookup towards the sun approximates shadow at the reflected hit. It can miss narrow or distant occluders. Keep the existing reflection step budgets. The wall shader still skips the height field on Low and Medium. Dense cloud suppresses sharp solar shadows, shifts energy into diffuse fill, and reduces the difference in ambient light across opposite faces. Distance haze and camera exposure are unchanged.

Review the 15 clear service tower and 12 overcast block (map -70,-100,140,-44,-0.26) against the same seed 9364 payload. Run tools/check-window-daylight.gd with a display to test the material in isolation. Its unbound height field isolates probe weight from local reflection content. The fixed environment tests the room signal independently of directional lighting. The existing check-lighting.gd also checks shadow response across all six presets.

### Shared frontages and glazed rooflights · New Tarrcombe

For stock buildings of ten storeys or more, prefer the catalogue's construction period within the existing weighted cohort. Street width and repeated families on a common lot edge take priority. Where two glazed neighbours are within three floor heights, prefer a different wall system if otherwise tied. Families with inclined or folded roofs at 60 m or above retain the original selection rules. Keep the same family when still tied. A three-bay apartment face can carry one full-depth balcony stack with a clear bay at each corner.

Pre-war commercial plates can take one or two 6.32 × 2.46 m hipped rooflights. Fit them after the main plant in the plate's own frame. Keep the maintenance walk and light courts clear. The three surfaces share the existing kit materials and prop cells. Rebuild the model with blender/build_kit.py. Silver roof coatings now lose gloss with wear using the existing drainage field.

Check tools/check-neighborhood.gd and tools/check-period.gd. On seed 9364, compare the row from (-211,66,83) towards (-162,114,29) at 12:45 fair and the old office from (47,18,90) towards (74,-2,53) at 13:45 fair, in east, north, elevation metres. Of 590 occupied lots, 37 changed family against dfe4b66. Outside-period picks among 114 tall properties fell from 47 to 10. Four shared edges still have matching families. This is one frozen city and a catalogue consistency check. It does not measure frame rate or architectural quality.

### Neighborhood depth, crossings and working roofs · December 21, 2026

Compare fd7d393 with this aerial update. The renderer did not change in the intervening Rust commit. For New Tarrcombe, seed 9364, use map 22,66,530,137,-0.47 at 15 fair for the ocean, 15,-35,320,42,0 at 13 fair for pavement and -228,-128,120,240,-0.20 at 15 fair for apartment stairs. Inspect the cedar tank from 47,18,90 towards 74,-2,53 at 13.75 fair. For Rookwich, seed 12345, natural town village, compare -64,-129,212,23,0 at 14 fair for factory roofs and 53,-81,92,5,-0.14 at 16 fair for the cooling tower.

1. In OpenGL Compatibility the old 10 cm near plane let underlying ground show through the streets and even the ocean through land. The near plane now follows eye height with a clearance guard from the elevation tiles. Walk mode and Forward+ retain their existing behavior. Additional 700 m and 1120 m captures kept the land visible.
2. Centre paint respects pedestrian and stop markings. Reuse the crossing layout without changing traffic routes. The street test measured 1,856 crossings in ten snapshots. Mixed grid plans can still be sparse.
3. Compare sheet wear and the relief of the sawtooth and gable slopes. Rebuild the stair enclosure, lift plant, cedar tank and cooling cells with blender/build_kit.py. A disconnected stave can flip in normal recalculation. The new check-aerial.gd tests the imported timber, component bounds, industrial seam directions and camera clearance after demolition.
4. Verify the remaining issues in motion on hardware. In particular check the tilt beside tall crowns, small reflected window rows and the continuity of mature planting. The roof pass leaves the block layout, player design choices and building statistics intact.

| Compatibility capture | Draw calls before → after | Primitives before → after |
| --- | --- | --- |
| High, sum of 14 views, 1184 × 740 | 57,906 → 58,236 | 200,909,406 → 203,070,481 |
| Ultra, sum of two views, 1024 × 640 | 6,593 → 6,660 | 25,416,204 → 25,617,006 |

These are Godot workload counters on llvmpipe. The new plant adds geometry and the camera affects visibility. Measure GPU time separately. Screen-space effects, temporal AA, volumetric fog and SDFGI require the Forward+ check. Original PNGs, capture settings and logs accompany the review outside Git.

### Apartment terraces and daylight glass · December 21, 2026

Compare aedb0b2 with the follow-up apartment and glass commit. The matched review ships separately as Massing-and-Glass.html and Massing-Evidence.zip. Camera-Matches.csv in the archive records the precise transforms, configuration, workload counters and image hashes. Use September in both cities.

- New Tarrcombe, seed 9364. From east, north and elevation (342,82,63), aim at (354,122,20) at 14.25 fair. Confirm that the corner terrace has a guard, with the plant up on the smaller roof. From (325,65,36) towards (354,122,26), the camera resolves to (338.1503,90.84707,36) in both versions. Verify full-height doors clear of window equipment. At the park use the 155 m gameplay camera at (151,-142), yaw 84 and pitch offset -0.16 at 10.5 clear. Compare at 320 m and 530 m using the preceding review's map settings.
- Rookwich, seed 12345, natural town village. From (26,-127,32) towards (57,-114,12) at 15.25 fair, inspect the mid-century office. Shades should follow the suite with variation on individual tracks. Check the reverse angle in motion to confirm stability of the blinds, the reflection field and the near to far transition.
- Run tools/check-apartment-terraces.gd on the imported project. The test verifies winding, bounds, an unchanged property, plant placement, door tags and prop ownership for later demolition. The archive's separate sample.gd audit recorded 114 front setbacks, 84 end setbacks and 7 corner setbacks across ten frozen cities. The minimum retained upper plate was 66.4%. These are visual approximations of the stock massing. No computed areas, rents, zoning, property decisions or Build Desk tiers change.
- Existing Blender furniture, housings, postwar facade components and plant are fitted to the new plates. A deep crown over the one-storey Rivercourt terrace hid most of the glazing. Keep its thin coping instead. The window overlay must never put an air conditioner or a window box across a terrace door.
- Remaining work includes the bronze wall's blocky reflections, sparse lobbies and the larger-scale street pattern. Test moving cameras, screen-space reflections, fragment cost, shadow stability and temporal AA in Windows Forward+. These static software OpenGL views do not establish hardware speed. Two standalone tests, fullscreen and photo lens, report a CanvasItem at exit.

All 32 standalone Godot scripts passed. Godot 4.8 Compatibility on Mesa llvmpipe reported the following totals across matched frames. Counts include all visible material and equipment changes. They do not measure frame time.

| Preset | Pairs | Draw calls before → after | Primitives before → after |
| --- | --- | --- | --- |
| High | 19 | 70,012 → 69,905 | 253,016,608 → 251,969,209 |
| Ultra | 2 | 6,660 → 6,659 | 25,617,006 → 25,617,364 |

## Residential balcony placement and midcentury office bays, December 21, 2026

Compared with [PR #1723](https://github.com/allpro244/CRE-GAME/pull/1723) at `66f7105`. The matched gallery, originals and ordered replay views are in the session deliverables Facade-Review.html and Facade-Evidence.zip. The test scene extends the game shell and freezes the city, camera, time and weather. No labels, moving traffic or native simulation.

- New Tarrcombe, seed 9364, lot 1001120009, 13:15 fair. The narrow apartment front keeps one setback. Brighter metal and a glass guard alone still left a visually disconnected single-bay projection in the first trial. Park South now needs two contiguous balcony bays and one clear return bay on each side. The standard finish uses smoked bronze. The slate version retains green glass.
- Lot 1001220002, 15:00 fair and 12:00 overcast. This wide tower has a plant screen. Keep its private decks. The guard uses two Blender uprights per module and one glass run with end returns. A residential setback suppresses private projections. The first unobstructed floor and the bay run control sliding-panel placement across the wall shader transition. Build Desk loggias retain their own controls.
- Rookwich, seed 12345, lot 1001540004, 15:15 fair. A rolled center section extends up each generated Madison bay, with a filtered shader divider at distance. The slab band continues through the last window head. Recess depth, jointing and shelter control the lobby paving. Bulkheads have high vents and base flashing. The stepped Art Deco grille now has a three-fold profile in place of vanishing thin ribs.

All 32 standalone Godot checks passed. The period regression covers the width threshold, clear platform height, orientation, equipment screen, unobstructed terrace, guard count and office cap count. The two existing standalone fullscreen and photo-lens cleanup warnings remain. The ten matched High views at 1184 × 740 total 36,062 → 36,154 calls and 131,017,981 → 131,456,811 submitted primitives. The extra geometry includes the new guard returns, rolled sections, rooftop vents and folded grilles. No simulation area, use, rent or class inputs changed.

The two Rookwich Ultra frames at 1024 × 640 total 6,659 → 6,681 calls and 25,617,364 → 25,697,976 primitives. In both presets reported video memory fell slightly. These are software Compatibility workload counters. Hardware Forward+, moving reflections, transparent sorting and GPU frame time still need verification. The next visual priorities are the blocky upper reflections, empty repeated decks and repeated dark office elevations at normal map distance.

## Office frontages and the Build Desk · 21 December 2026

Compare with dd4b064. Two facing dark curtain walls on different lots in Rookwich highlighted a gap between the shared-edge rule and tower spacing. Resolve only repeats among ordinary offices of at least four floors below 45 m, within 58 m and three storey heights. Preserve the original automatic selector for the desk and legacy designs. Exclude assigned products, landmark sites, signatures and player designs. Prefer a period-appropriate Civic Arcade or Oriel Exchange on sufficiently wide straight fronts, then unused options from the existing pool. For the same ten fixed layouts the 325 eligible offices formed 537 comparable pairs. Matching base keys fell from 61 to 4. This counts family repetitions, not perceptual similarity.

- Civic Arcade in Post-war has precast piers that widen into the slab, with a recessed reveal at each joint. The truncated top floor at (63,-85) in Rookwich still seats against the coping. Look from (94,-111,31) toward (63,-85,14) at 14.5 fair.
- Oriel Exchange in Ornate Masonry turns the glazing around two real folds and carries its bay coordinates through both. Flush returns have separate sills. Look from (247,-191,38) toward (230,-159,10) at 14.5 clear. Blender source and the exported office_bays kit live together with the other street-block assets.
- Desk previews and delivered buildings share geometry, trims and tiers. A custom depth treatment or secondary bay skin takes precedence. Check design-cases.ts, check-desk.gd and check-neighborhood.gd. Rebuild swatches with node tools/godot-facades.mjs. Neither the priced form nor the simulation changed.

Godot 4.8 Compatibility on llvmpipe, High, 1184 × 740, Rookwich seed 12345. At map 53,-81,92,5,-0.14, September 16:00 fair, 2,754 → 2,708 calls and 10,982,736 → 11,024,884 submitted primitives. No hardware timing claim. Inspected the desk, street, district and skyline. Existing simplified roof reflections, repeated lobby treatments and flat shade cloth are still visible. All 32 standalone Godot checks ran, with the office geometry check repeated after fitting the upper pier. The existing photo lens and fullscreen shutdown warnings persist. Frozen city payloads and direct preview requests omit the native simulation and React panel.

## Daylight glass · 21 December 2026

Base 57fc4b0. In Rookwich the close Madison office reflected objects beyond the narrow lane while missing the facing wall. The sharp-glass path now starts at 4.5 m past the normal offset and spends more of the same 8–16 samples nearby. This trades some far reach for better near coverage. The existing facade atlas steers the reflected floor grid and daylight toward the principal wall axes, with a soft transition around corners. The coating treats transmitted room colors separately from the exterior reflection. Roller edges and stable suite layouts give the close view more depth.

- Reproduce the alley at (44,-145,22) toward (56,-108,10), 14:45 fair. Check the two faces and the interior screens. Use New Tarrcombe at (-183,81,64) toward (-164,111,46), 13:15 fair for bronze glass and (-68,-61,61) toward (-81,-90,48), 16:00 overcast for the glass behind the balconies.
- check-window-daylight.gd with a display at 640 × 400 switches only the paint of a four-meter-deep strip across the alley. The old build had zero qualifying pixels. The revised one had 82,710 of 256,000. This tests visibility alone. Lighting, field updates, district, contemporary and desk checks passed.
- Eleven frozen, matched High frames in the two cities at 1184 × 740 gave identical totals of 32,198 calls and 125,708,954 submitted primitives before and after. Shader time is unmeasured. These are Godot 4.8 Compatibility captures on Mesa software rendering with native engine, UI and traffic off. No Windows or Forward+ validation. Distant differences are small. The two-meter height field can still break up oblique reflections, particularly on the bronze wall. Check moving, grazing views and GPU time on a hardware build.

## Gameplay orbit · 21 December 2026

On 5c00bdc the telephoto control was confined to photo mode. Cycle the degrees by Walk. Orbit-Lenses.jpg compares the normal map with the new skyline view. On New Tarrcombe seed 9364, payload 2628bd4cf27e61ebf90950a54301f1867b3645e771a11ad5f916d8c3faf77c27, pivot -87,-66, distance 135, yaw -67.38, no pitch offset, September 15:15 fair, the 72/38/20 degree lenses picked 1001220007 at center each time. The eye and pitch deliberately change. Godot 4.8 High Compatibility software 1080×720, no UI, native engine or traffic. 5379/4059/3088 draws, 19.16/13.63/8.52 million submitted primitives. Fixed 72 degree control (0,-63,175,104,-0.33) restored the original transform. check-orbit and check-photo-lens passed. No Windows input or hardware timing verification. Follow up on the repeated flush silhouettes in the skyline and distance-limited trim.

## Tower shoulders · 21 December 2026

In the 9364 payload above the Madison office rose straight to a full-width parapet despite a narrow service enclosure. Fit setbacks to the existing Blender equipment and leave clearance. Taller Park South apartments can use the corner terrace detail. No parcel, floor count, height, player design, or simulation edits.

Tower-Shoulders.jpg looks from (482,-211,191) to (10,-58,50) at 20°, September 15:15 fair. Upper-Setbacks.jpg uses the 20° gameplay pivot above. Both are actual High Compatibility software frames. The second view went from 8.52 to 8.61 million submitted primitives, 3088 to 3367 calls in different capture orders. The 72° view at that pivot went from 19.16 to 18.88 million. Verify performance on hardware. Check rotated service clearances with check-office-terraces, and tower restrictions with check-apartment-terraces. Repeated dark penthouses and gray glass remain visible.

## Facing glass, daylight and wall finishes · 21 December 2026

In the two New Tarrcombe views above the adjacent office often shadowed its own reflection. Sample sky obstruction toward the observing pane, moderate reflected foliage, and separate the diffuse response of lowered blinds from the reflected scene and lamps. On the higher tiers include buildings across wider avenues in the sky visibility estimate. Clear weather has a cooler ambient component. Exposure and sun strength are unchanged. Sill runoff and sheltered stone follow the window opening and existing finish wear. The brighter first trial of the blind fabric exaggerated horizontal strips on bronze glazing and was reduced.

Daylight-Study.jpg and Shadow-Study.jpg use the same High 20° views as the last round. The counters matched for each pair (3367 and 2615 draws, 8609288 and 8523026 primitives). Also checked a 38° close view from (117,-96,63) to (10,-58,46) and 72° overcast from (-68,-61,61) to (-81,-90,48). Differences are subtle in shade. Added texture fetches need hardware timing. No Forward+ claims. Next inspect repeated mechanical houses and thin detail in the new long lens.

## Apartment cores and metal roofs · 21 December 2026

At the 72° orbit control above, the foreground is one 14-story Rivercourt building with two mirrored mechanical floors. Keep the lift house and replace the duplicate with an aligned stair, cooler, vents and access pads. Coordinates are inside the original fitted footprint, with one registration per property. Check-shaft now also covers 12 rotated plates. Office service layouts and player-selected crowns are unchanged. Extend the existing standing seam surface to plain raked crowns. Roof metal shows staggered laps, sheet-to-sheet variation and dulling.

Apartment-Services.jpg, High Compatibility, same 9364 pivot and sun. The regular view measured 5266 to 5377 draws and 18.87M to 19.12M primitives. The control at 0,-63,175,104,-0.33 went from 4986 to 4799 and 17.37M to 16.86M. These single-frame counts depend on capture order and visibility margins. No GPU time measurement. Inspect far range trim next.

## Telephoto facade detail · 21 December 2026

Using the new gameplay orbit, the campaign camera can be 600 m from a facade that still fills the screen. In New Tarrcombe the projecting arches and oriel surrounds disappeared under magnification. Keep a bounded set of profiles up to 170 m farther on High and above, including on newly built cells. The 42/52° transition band avoids resetting view ranges on each frame. Filter cornice moulds and ventilation fins by pixel coverage.

- Distant-Arches.jpg is a 2× crop of Skyline-Detail.jpg. September 15:15 fair, High, 1080×720, software Compatibility, 20°, look at (-87,-66,40) from (-221,-120,80), (-355,-174,120), (-623,-282,200). A 0.4 m lateral move checked that the details remained visible. These are stills, not a motion or GPU benchmark.
- Matched 600 m counters moved from 3075 to 3114 draws and 8244566 to 8348906 submitted primitives. The wide control at yaw -67.38 stayed at 5377 draws and 19116069 primitives. The 150 m pair was pixel identical. Verify temporal stability, lens switch CPU cost and tier scaling on hardware. Check-detail-lens covers initialization, tier changes, new cells, transition hysteresis and return to wide.
- The next issue is repeated opaque office backing in the oblique skyline. Keep any further density changes separate from rendering work.

## Generated Madison offices · 21 December 2026

Rookwich 12345, September fair 15:15, camera (26,-127,32) looking at (57,-114,12), 72° horizontal. Compare Rookwich-Metalwork.jpg and Rookwich-Detail.jpg. The first aluminium test was too bright in afternoon sun. The final Blender kit has darker folded infill, two spaced sun blades supported at three points on southerly aluminium faces, and a coping at the final roof. Bronze keeps the ventilation pans without blades. Both use the existing rolled stile's detail range. Build Desk still uses the complete PW4 assembly.

- Rebuild with Blender from blender/office_bays.py. Run check-period.gd after importing. It checks the mesh budget, full floors above the lobby, setback starts, orientation, bronze and player overrides.
- High Compatibility, software, 1184×740. At the 72° Rookwich camera above the counters moved from 2360 to 2370 draws and 12632079 to 12648127 primitives. In New Tarrcombe 9364, the 72° view from (77,-96,43) aimed at (50,-81,42) at 10:15 fair, 1080×720 moved from 3099 to 3101 draws and 11835389 to 11915333 primitives. The 20° orbit held at 3100 and 8555469. Compare in the same sequence, as cell visibility varies with capture order. No PC timings.
- Next priority is breaking up repeated workstation silhouettes and continuous banks of office blinds behind the glazing.

## Office interiors and daytime glass · 21 December 2026

Keep the same cities and settings as the metalwork review. In Rookwich also check a morning view from (42,-140,23) towards (53,-117,15.5), fair 10:30 at 72°. In New Tarrcombe use (-145,-86,38) towards (-114,-61,39), fair 15:15 at 72°, for the bronze Exchange curtain wall.

- Madison's opaque top band had cut through the last 645 mm of glass. The head now meets the metalwork. The close view uses separate depths for desktops, chairs, monitors and inner glazed partitions. The same pane tilt now survives the transition to filtered glass. Paired office blinds share the suite setting with individual adjustments. The cloth transmits some interior light. These patterns are visual and independent of leases.
- Run check-window-daylight.gd at 640×400 with a display. All six sampled floors showed variation across twelve lites. Sampled brightness drift was zero after the camera returned. The nearby facade test changed 83133 of 256000 pixels. No new geometry in the shader pass. The fragment cost needs checking on a gaming GPU.
- Next priority is improving the fidelity of nearby reflected facades at oblique angles. Furniture still uses simplified silhouettes. In the wide view the repeating masonry roofs and mechanical enclosures remain easier to spot than details inside individual windows.

## Two mid-rise frame systems · 21 December 2026

Rookwich 12345, High at 1184×740, September fair. From (19,-174,36) towards (55,-155,15), 13:15 and 72°, compare the Market facade with the previous grid. The first trial used dark metal panels and left a blank frieze. The revised folded apron has a pressed field and a louver bank above the final full bay where space permits. At the normal orbit (79,-48), 118 m, yaw -42°, pitch offset -0.17 at 15:15, see the projecting concrete beams at the central grey office. Keep player projects, towers and part of the original stock on the old framing. Rebuild office_bays.py in Blender, import and run check-midrise.gd.

Correction to the Madison entry above. The reported final hardware shadow and LOD optimizations were local to the review project. This change ships them. The baseline was rerun with the exact d5ca483 wall code and kit. In the 118 m orbit, 3856 draws and 17077397 primitives became 3843 and 17064525. These are software Compatibility counters, not PC timings. Next examine reflected street geometry on angled glass.

## Reflection planes · 21 December 2026

New Tarrcombe 9364. Compare the Harbor wall looking from (64,-52,43) toward (45,-30,31) at 15:30 fair and the Exchange from (-93,-90,34) to (-121,-64,29) at 11:00 fair. Both 72° at 1080×720, High Compatibility with the camera collision correction enabled.

The first pass anchored window grids to fitted rectangular plates. A second pass separated shaded walls, glass and narrow sills and adjusted the local reflection for sRGB output. Oblique hits still use a coarse search, with the previous approximation on irregular plans. The extra half-float map costs up to 8 MiB each on CPU and GPU at 1024 square. It updates with the dirty building field. The shader samples it on detailed glass hits. Matched Harbor counts held at 3956 draws and 15614685 primitives. No GPU timing claim.

Check reflection-field and window-daylight for rotation, demolition, binding, a visible effect from fitted planes, and reflected paint. Close views still simplify trim and roof equipment. Next look at repeated access cores and plant from the normal orbit.

## Mid-rise rooftop equipment · 21 December 2026

Rookwich 12345, September. Match the 72° orbit at (79, -48), 118 m, yaw -42°, pitch offset -0.17 at 15:15 fair. Also check the stair monitor from (78,-85,37) toward (73,-34,13) under overcast sky at 12:15. Eight High Compatibility views match camera, weather and hour across the change. The orbit went from 3843 draws and 17064525 primitives to 3835 and 17069357. Across all eight the draw count changed by -32 to +20. These are software renderer counts, with no gaming GPU timings.

New choices fit existing roof slots. Some postwar precast lift rooms have an inset louver bank and some stairs have a raised daylight strip. Shorter modern buildings can use a low three-fan chiller. The first export hid its grilles under the cylinder caps. Corrected the heights and checked again from above. Rebuild with build_kit.py and reimport. Check aerial for asset bounds and deterministic selection, daylight for cooling assemblies, skyline and desk for custom crowns. Large unbroken roof membranes and weak contact shadows under smaller equipment still stand out from above.

## Daylight glass · 21 December 2026

New Tarrcombe 9364, September, city payload SHA256 2628bd4cf27e61ebf90950a54301f1867b3645e771a11ad5f916d8c3faf77c27. Compare 778f0b7 with the daylight-glazing branch at High Compatibility 1184×740. The later main change c793bd1 has no street-block edits. The camera inputs below use focus east/north, distance, yaw in degrees and pitch offset in radians.

- At (-87,-66), 135 m, -67.38°, 0, 20° lens, 15:15 fair, compare the two green residential towers and the bronze office. In the first trial the tint changed but the long lens retained bright roller patches. Filtering by both distance and projected height helped. The second trial held at 3397 draws and 8441361 primitives in both captures. Repeat at 12:15 overcast.
- At (35,-62), 152 m, -32°, -0.11, 72° lens, 13:30 fair, the return glass on the right has a warmer reflection. Both captures had 5200 draws and 19191266 primitives. Also inspect the same two residential towers at (-74,-89), 182 m, -65°, -0.37, 72° lens, 15:15 fair.

Twelve finishes share one wall material. Each of 28 curtain wall, fin, diagrid and ribbon designs has three compatible options. A stable parcel seed selects one across the elevations of that design. A sample of 16 generated glass buildings used four coatings before and nine after. Frosted balcony aprons remain separate. Desk choices, floor counts and economic data are unchanged.

Run check-window-daylight with a display. Three identical offices matched their assigned coatings when those finishes were forced in turn. Holding projected size fixed, the mean luminance range across seven Harbor floors fell from 0.135 at 32 m to 0.022 at 220 m and returned to 0.135. This measures the test facade only. Check desk, contemporary, lighting, district, midrise, period, reflection-field, orbit, detail-lens and photo-lens as well.

Remaining issues include flat areas on shaded glazing and simplified reflections of irregular plans. Next verify reflections in motion on Forward+ hardware, especially the transition between street and sky. Software render counts do not establish hardware performance.

## Shaded glass and neighboring walls · 21 December 2026

Repeat the New Tarrcombe 9364 payload above in September, Godot 4.8 High Compatibility, 1184×740, without interface, labels or moving traffic. Compare d4257c3 with neighbor-light-1740. The intervening b6b58e4 changes benchmark controls but leaves the glazing and field unchanged. The owner review includes the original PNG pairs and transforms in Facade-Light.zip and the slider in Facade-Light.html.

- At focus (-74,-89), orbit 182 m, yaw -65°, pitch offset -0.37, 72° lens, 15:15 fair, compare the bronze office and green tower. Both images have 7,927 calls and 25,669,356 primitives. At 12:15 overcast, both have 6,282 calls and 20,103,581 primitives. Recess shading alone made little difference. Separating the lit return across the street from the glass backing made reflected window rows easier to see.
- At (-83,-103), 135 m, pitch offset -0.28, 72°, 14:30 fair, compare the two faces at yaw 64° (4,588 calls and 17,069,608 primitives) and 71° (4,699 and 16,975,705). The effect is smaller on the pale silver glass. The distant view across the water changed very little. At (-90,-64), 185 m, yaw 146°, pitch offset -0.18, 11:00 clear, the requested 48° setting was unsupported. Both captures kept the preceding 20° game lens.
- Reuse the nearest-sampled box map. Negative half-length encodes a finite edge for irregular outlines up to 16 sides. The march still approximates very narrow lots, complex plans and grazing hits. It omits equipment, detailed ornament and real interiors. The pane uses its neighbor's selected finish, wall direction, height and approximate exposure. No new texture binding, geometry pass, player option or simulation input.

Run check-window-daylight with a display at 640×400. Swapping only the opposing wall's red and blue paint changed 83,171 of 256,000 pixels in the expected direction. Fitted rectangles and irregular walls both changed the captured reflection. Check-reflection-field also covers a court, variant coatings and byte-exact restoration after removing an overlapping owner.

A headless microbenchmark used the 840 input rings, one plate each with the same bay parameters. Ten alternating passes under software rendering load gave median initial replace plus flush times of 40 ms before and 137 ms after. Alternating removal and restoration of the last ring cost 1.62 ms before, 4.13 ms without caching and 1.86 ms with it. These timings are noisy and isolate field maintenance. The CPU span cache is bounded at 32 KiB per eligible irregular plate. No fit work happens on simple camera movement.

Next check continuous pans on Forward+ hardware for aliasing at the skyline, transitions between the local field and probes, memory and GPU frame time. Profile full field creation on a larger map before adding more taps.

## 2026-12-21 · Six existing street and freight facades

Retail Parade follows the 5.6 m shop grid across the sign band. Garden Apartments aligns the porch and stairs with the upper window bay. Stepped Portico uses the center bays to connect its entrance and crest. Trade Court has drive-in doors and suite entries, Distribution Hall has one dispatch entrance per loading face, and Hunts Point Depot has a cantilevered canopy. The loading treatment is visual only. The catalog, generated swatches, product rules, leases and economics are unchanged.

Compared with 2ad32db in New Tarrcombe, seed 9364, September fair daylight, Godot 4.8 High Compatibility on Mesa llvmpipe. Each pair matched the camera transform, 72° horizontal field, time and 1184 × 740 viewport. Moving traffic, labels and UI were hidden. Seven views used temporary design selections on generated lots, two left the generated buildings untouched. Camera columns give focus east and north, orbit distance, yaw, pitch offset and local hour. Values show whole-frame counters before → after.

| View | Camera | Draw calls | Submitted primitives | Godot video memory in bytes |
| --- | --- | ---: | ---: | ---: |
| Retail Parade | 265,-224,73,0,-0.18 · 14.5 | 3,667 → 3,649 | 12,205,707 → 12,188,091 | 674,388,912 → 676,484,236 |
| Generated avenue | 275,-184,124,-23,-0.23 · 14.5 | 4,554 → 4,535 | 15,437,277 → 15,412,901 | 674,388,912 → 676,484,236 |
| Garden Apartments | 265,-224,77,0,-0.18 · 14.5 | 3,408 → 3,389 | 11,536,604 → 11,520,140 | 674,311,120 → 676,396,316 |
| Stepped Portico | -117,-78,169,-105,-0.26 · 15.25 | 5,977 → 5,959 | 20,626,642 → 20,607,872 | 674,375,452 → 676,498,296 |
| Distribution Hall | 433,-362,132,-163,-0.24 · 14.5 | 2,249 → 2,251 | 9,229,113 → 9,230,903 | 674,389,944 → 676,485,268 |
| Hunts Point Depot | 433,-362,132,-163,-0.24 · 14.5 | 2,258 → 2,256 | 9,227,783 → 9,229,339 | 674,390,904 → 676,488,744 |
| Trade Court | 433,-362,132,-163,-0.24 · 14.5 | 2,252 → 2,254 | 9,226,733 → 9,228,673 | 674,388,920 → 676,486,568 |
| Depot corner | 443,-346,99,159,-0.26 · 14.5 | 2,260 → 2,258 | 9,958,139 → 9,958,677 | 674,390,904 → 676,488,744 |
| Generated blocks | 257,-200,215,-60,-0.30 · 13.25 | 4,755 → 4,744 | 14,992,568 → 14,975,726 | 674,389,944 → 676,485,268 |

The new relief shares the existing band material. Reusing the hood, porch, portal, crest and dock modules avoids new texture sets and mesh assets. Additional geometry remains in the existing mesh batches. No new per-building records or queues. The software renderer reported about 2 MiB more video memory in these views. This does not measure Windows process memory or hardware frame time.

Verified the actual Blender module extents on six frontage widths and inspected six paired Build Desk previews, including the one-story freight elevations. The desk, neighborhood, period, city-facades, midrise, district, contemporary, preview, aerial and window-daylight checks passed. Next review the flat street sides of freight buildings and upper office window repetition. The loading fronts read more distinctly than the side walls. Automatic equipment on player roofs was excluded to keep the dynamic city pipeline unchanged.

## 2026-12-21 · Simpler shopfronts, office elevations and drive-ins

Removed the full-height Stepped Portico piers and their connecting beams. Kept the glass, granite mix, window dimensions and stepped crest from #1744. Retail Parade regains the continuous parapet, wider windows and two canopy finishes. Both Blender parts are fitted to the same 5.6 m tenant grid and sized to keep the main sign area clear.

Trade Court now pairs one office entry with one drive-in per complete three-bay group. On the 40 m Build Desk lot that changes three pedestrian entries and four shutters to two entries and two shutters. This layout is a visual convention, independent of simulated tenant count. Distribution Hall and Hunts Point Depot retain their dock counts. The door window and shelter choice follows the building seed. Individual shutters can still be open or partway up. Use the existing pixel footprint to filter the shutter ribs as the camera pulls back.

Compared with #1744 (63f7553) in New Tarrcombe, seed 9364, September fair daylight, Godot 4.8 High Compatibility on Mesa llvmpipe. Each pair matched the camera transform, 72° horizontal field, time and 1184 × 740 viewport. Moving traffic, labels and UI were hidden. Seven views used temporary design selections on generated lots, two left the generated buildings untouched. Camera columns give focus east and north, orbit distance, yaw, pitch offset and local hour. Values show whole-frame counters before → after.

| View | Camera | Draw calls | Submitted primitives | Godot video memory in bytes |
| --- | --- | ---: | ---: | ---: |
| Retail Parade | 265,-224,73,0,-0.18 · 14.5 | 3,649 → 3,670 | 12,188,091 → 12,202,783 | 676,484,236 → 674,677,540 |
| Generated avenue | 275,-184,124,-23,-0.23 · 14.5 | 4,535 → 4,566 | 15,412,901 → 15,434,577 | 676,484,236 → 674,677,540 |
| Garden Apartments | 265,-224,77,0,-0.18 · 14.5 | 3,389 → 3,411 | 11,520,140 → 11,534,248 | 676,396,316 → 674,616,024 |
| Stepped Portico | -117,-78,169,-105,-0.26 · 15.25 | 5,959 → 5,992 | 20,607,872 → 20,623,648 | 676,498,296 → 674,664,080 |
| Distribution Hall | 433,-362,132,-163,-0.24 · 14.5 | 2,251 → 2,257 | 9,230,903 → 9,233,797 | 676,485,268 → 674,678,572 |
| Hunts Point Depot | 433,-362,132,-163,-0.24 · 14.5 | 2,256 → 2,262 | 9,229,339 → 9,232,233 | 676,488,744 → 674,682,048 |
| Trade Court | 433,-362,132,-163,-0.24 · 14.5 | 2,254 → 2,260 | 9,228,673 → 9,231,567 | 676,486,568 → 674,679,872 |
| Depot corner | 443,-346,99,159,-0.26 · 14.5 | 2,258 → 2,264 | 9,958,677 → 9,962,481 | 676,488,744 → 674,682,048 |
| Generated blocks | 257,-200,215,-60,-0.30 · 13.25 | 4,744 → 4,774 | 14,975,726 → 14,993,340 | 676,485,268 → 674,678,572 |

Existing modules, shader inputs and materials only. No new textures or per-property fields. Camera order was held fixed for these frame counters. Software rendering does not establish Windows memory use or hardware GPU frame times.

Inspected matched Build Desk frames and gameplay views. The neighborhood check covers office crest placement at four heights, canopy alignment on rotated frontages and Trade Court layout for one through 21 bays. Desk, period, city-facades, preview, midrise, aerial and window-daylight also passed. The remaining challenge is upper-floor repetition. Preserve the continuity of the stonework in future window studies.

Street placement follow-up for the owner of streets.gd. In this same payload at 594 Vesey St (1000740001), focus 463,-333, distance 39, yaw 77°, pitch offset -0.25, inspect the southeast end of the loading elevation. Existing benches and trees can occupy the approach to a drive-in. Street placement remains unchanged in this patch.

## 2026-12-21 · Stepped Portico roofline

Removed the automatic 1.8 m white stepped crest from every eligible Stepped Portico elevation. The common parapet, selected crowns, stair bulkhead, stone and window schedule remain intact. No new textures, meshes or persistent fields. The existing shared Blender kit remains unchanged.

Compared the 16-story Build Desk preview and a 19-story selected office at 1001220007 in New Tarrcombe against #1749. The camera transform, fair September daylight at 15:15 and 72° field of view matched at 1184 × 740. Focus (-117,-78), distance 169 m, yaw -105°, pitch offset -0.26. Godot 4.8 High Compatibility on Mesa llvmpipe reported 6,283 → 6,280 draws, 21,300,132 → 21,299,844 submitted primitives and 674,663,048 → 674,662,792 bytes of video memory for the whole frame. Hardware frame time was not measured.

The neighborhood test checks the plain roofline and absence of full-height piers at 6, 16, 19 and 35 floors. Desk, preview, city-facades and contemporary checks also passed. Future review can address the plain central bulkhead independently of the parapet.

## 2026-12-22 · Rooftops from rules

Every flat roof of the town now has a rooftop drawn by a small Rust library (`broadway-and-wall/mason`, its README has the rules): ordinary roofs by the building's age and use nearly everywhere, and on a few of the taller homes, hotels and offices one that people use: garden, pool, café, sports, farm or solar. Each has seven or eight plans, and the lot's own number sets the plan, paving, planting and colours, so no two are alike. Lower roofs with more than 120 m² open beside what stands on them get one too, and so do the flat decks of mansards: 3,708 rooftops in the largest city (Sedgwick Reach, 20261216), 402 in the town. The player picks one, and its plan, under Rooftop at the Build desk. Looks only: the choice is a word in `BuildingDesign.kit`, which nothing prices.

A block's rooftops share one or two surfaces at three levels of detail, drawn on Godot's worker threads as the camera comes. The old plant, tanks and plant screens stay in the code for a build without the library.

Compared with 8d54199, September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, the gameplay camera's own pitch, yaw 40°. Whole-frame counters, before → after.

| View | Focus, distance | Draw calls | Triangles |
| --- | --- | ---: | ---: |
| Town | 65,-147 · 300 | 3,612 → 3,203 | 9.95M → 9.10M |
| Town | 65,-147 · 150 | 3,560 → 3,097 | 10.77M → 10.00M |
| Town | 65,-147 · 600 | 4,308 → 3,926 | 6.45M → 5.67M |
| Largest city, towers | -60,-330 · 300 | 5,464 → 4,771 | 30.82M → 26.43M |
| Largest city, dense | -360,240 · 300 | 5,094 → 4,224 | 22.42M → 18.54M |
| Largest city, middle | 0,600 · 600 | 7,341 → 6,339 | 25.90M → 21.56M |

Checks: `cargo test` in `mason/` (every rooftop on 90 sizes of roof at three levels), `test/godot-mason.mjs` (the Build desk's names against the library's plans), and a town with lots cleared, built on, owned and given back. Not measured: frame time on a graphics card.

Still weak: large slab roofs keep the older service boxes of towers with a skyline top, and a base with its tower in the middle keeps the older deck. Next: whole buildings from the same library in place of the weakest walls.

## 2026-12-22 · Whole designs in place of the weakest walls, and a Build desk of pictures

Eight designs now stand where twelve of the weakest wall styles stood. Each is a whole building drawn by rules in `broadway-and-wall/mason` (`src/d/KEY.rs`, `mats/KEY.txt`): three shapes, three street levels and three finishes that were drawn to go together, for a lot of any size it is offered on, at three levels of detail.

| Design | After | Takes the place of | Floors | Lots |
| --- | --- | --- | ---: | --- |
| Main Street shops | brick shop rows, 1880 to 1930 | Retail Parade, before 1946 and some later | 1 to 3 | 8.5 to 70 m |
| Vaulted shops | Kimbell Art Museum, 1972 | Retail Parade, from 1982 | 1 to 2 | 8.5 to 70 m |
| Folded roof shops | Norms, Los Angeles, 1957 | Retail Parade, 1946 to 1981 | 1 to 2 | 8.5 to 70 m |
| Sawtooth works | Ford plant, Richmond, 1931 | Trade Court, Distribution Hall, Bush Terminal, Navy Yard Workshop, Hunts Point Depot | 1 to 4 | 8.5 to 80 m |
| Garden homes | The Sea Ranch, 1965 | Garden Apartments | 1 to 4 | 8.5 to 60 m |
| Garden steps | Via Verde, the Bronx, 2012 | Main Street Podium | 4 to 10 | 8.5 to 60 m |
| Deep precast | Weaver Building, 1968 | Sculpted Precast, Board-Form Concrete | 4 to 30 | 8.5 to 60 m |
| Ocean liner | Aquatic Park Bathhouse, 1939 | the older Ocean Liner, Motor Inn | 1 to 14 | 8.5 to 60 m |

`mason.gd pick` says who gets one and `FITS` where each goes; `facades.gd RETIRED` names the wall that takes over where none fits, so a saved building keeps a building that suits it. A design is looks only: it is a word in `BuildingDesign.kit`, which nothing prices, and its form is priced as the plain block.

The Build desk asks for a design in five steps, each a row of pictures of the player's own building on its own lot: design, shape, street level, materials, rooftop. Godot draws the pictures (`desk_preview.gd deal`), in the same light at any hour. The property file's "Building" view is now the building the city draws.

Compared with 8d54199 (before the rooftops), September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, the gameplay camera's own pitch, yaw 40°. Whole-frame counters.

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Town 65,-147 · 150 m | 3,560 → 2,904 | 10.77M → 11.11M |
| Town 65,-147 · 300 m | 3,612 → 2,942 | 9.95M → 10.25M |
| Town 65,-147 · 600 m | 4,308 → 3,813 | 6.45M → 7.36M |
| Largest city, tall quarter -60,-330 · 300 m | 5,464 → 4,704 | 30.82M → 25.33M |
| Largest city, dense quarter -360,240 · 300 m | 5,094 → 4,076 | 22.42M → 18.71M |
| Largest city, middle 0,600 · 600 m | 7,341 → 6,187 | 25.90M → 21.33M |

Draw calls fall 11 to 20% everywhere. Triangles fall 17 to 18% in the largest city and rise 3% (14% at 600 m) in the small town, where these designs stand on more than half of the lots.

The rest of the game knows a design's own shape: the gold line of a player's building runs along its roof edge (`mason/src/crest.rs`), a renovation's scaffold stands against its walls, tenants' names go on its sign boards, and a finished job changes from site to building without a gap.

Checks: `cargo test` in `mason/` (`tests/designs.rs`: every design on 60 lots over its whole range at three levels: drawn, inside its lot, tall enough, nothing to see through, light enough far off), `test/godot-mason.mjs`, `tools/check-preview*.gd`, `check-desk.gd`, `check-city-facades.gd`, and the desk played from an empty lot to breaking ground, at the same price before and after the choices. Not measured: frame time on a graphics card.

Still weak: the brick works that stay (dark pitched roofs on plain boxes) are now the plainest things in a low street. Next: eight designs for middling and tall buildings.

## 2026-12-22 · Lots of any shape, and five of the new designs redrawn

A whole design used to stand only on a lot close to a rectangle. Now it takes the largest plot in the lot with no corner sharper than 62 degrees (`mason/src/fit.rs`), and what a wedge, an L or a notch leaves free is paved and planted in the colours of the rooftops (`src/roofs/yard.rs`). A lot longer than the design's most, or than five times its own depth, has two to six buildings of the design with planted ways between them (`src/lib.rs` `parts`, `each`, `group`): in different shapes where the town chose, in the shape the player picked on theirs. A building site follows: every building of a long lot rises, each round its own lift core.

| Buildings with a whole design | Lots | On two or more buildings | With planted corners |
| --- | ---: | ---: | ---: |
| Hamlet (307 lots) | 118 | 6 | 26 |
| Town (620 lots) | 258 | 17 | 54 |
| Largest city | 1,656 | 82 | 104 |

Main Street shops, Ocean liner, Sawtooth works, Garden homes and Deep precast were redrawn after a second blind review by an AI architect (each up by 0.7 to 1.5 of 10): deeper shop windows and roofs that are never blank, a farther view that keeps its colour, and three shapes that differ at the player's distance. The shop rows of Queen Anne, Romanesque and Bayard stock now go to Main Street shops where they are one or two floors of trade, and low Art Deco from 1926 on to Ocean liner.

The older walls: a side wall over a lower neighbour has the front's windows (`world.gd _volume`); only buildings before 1946 keep a bare side, with its painted sign. The dark factory gables of the brick works are flat roofs with north lights, tanks and stairs.

The Build desk says why a scheme has no price and what to do about it ("Too small to build: it needs 2,000 sf to rent. Add a floor."), and says it is working one out while the engine answers.

Same views as the round above, September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, yaw 40°.

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Town 65,-147 · 150 m | 2,904 → 2,870 | 11.11M → 11.05M |
| Town 65,-147 · 300 m | 2,942 → 2,875 | 10.25M → 10.33M |
| Town 65,-147 · 600 m | 3,813 → 3,723 | 7.36M → 7.34M |
| Largest city, tall quarter -60,-330 · 300 m | 4,704 → 4,650 | 25.33M → 25.05M |
| Largest city, dense quarter -360,240 · 300 m | 4,076 → 4,048 | 18.71M → 18.66M |
| Largest city, middle 0,600 · 600 m | 6,187 → 6,132 | 21.33M → 21.19M |

Checks: `cargo test` in `mason/` (`odd_lots_are_filled`: every design on wedges, trapezoids, Ls and long lots covers its plot, stays inside its lot and never overlaps its yards), `test/godot-mason.mjs`, the check tools for the desk, its pictures, walls, neighbours and older roofs, and the desk played on a wedge and a long lot from the empty lot to breaking ground. Not measured: frame time on a graphics card.

Still weak: Deep precast is a quarter of all designs in the largest city, and the plain dark boxes of the older glass and loft walls are what stands out among the new ones. Next: the eight designs for middling and tall buildings.

## 2026-12-22 · Eight designs for middling and tall buildings

Eight more whole designs from rules (`mason/src/d/`), sixteen in all. Each has three shapes, three street levels and three finishes, on any lot of its size:

| Design | After | Takes the place of | Floors | Side |
| --- | --- | --- | --- | --- |
| Stepped Art Deco | Empire State Building, 1931 | Art Deco | 9 to 90 | 13 to 49 m |
| Gothic office block | American Radiator Building, 1924 | Gothic Revival | 9 to 60 | 13 to 45 m |
| Bronze frame | Seagram Building, 1958 | Madison, Avenue and Exchange walls | 7 to 90 | 13 to 49 m |
| Granite stairs | One Eleven Congress, Austin, 1987 | Postmodern, and some 1976 to 2003 glass and fluted offices | 6 to 90 | 13 to 49 m |
| Limestone house | 15 Central Park West, 2008 | Parkstone, and some Sutton and River Court homes | 7 to 90 | 13 to 49 m |
| Offset frames | One South First, Brooklyn, 2019 | Recessed Grid, Terraces | 5 to 30 | 13 to 45 m |
| Rod screens | The New York Times Building, 2007 | Ceramic Screen, Clinic | 6 to 90 | 13 to 45 m |
| Tall arches | 130 William, 2022 | William Street Arches | 5 to 90 | 13 to 45 m |

None is taller than twelve times its least side (Offset frames four and a half). `facades.gd RETIRED` names the wall that takes over from each of the thirteen styles where no design fits. A town has more of the quiet finishes than of the bold ones (`mason.gd COMMON`).

A wall the player picks by name stands as picked: `mason.gd built` used to swap it for a new design. The gold line round a player's building keeps whole on walls that end in pinnacles (`mason/src/crest.rs`).

| Buildings with a whole design | Before | Now |
| --- | ---: | ---: |
| Hamlet (307 lots) | 118 | 120 |
| Largest city (3,865 buildings) | 1,656 | 2,074 |

Same views as the round above, September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, yaw 40°.

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Town 65,-147 · 150 m | 2,870 → 2,862 | 11.05M → 11.02M |
| Town 65,-147 · 300 m | 2,875 → 2,861 | 10.33M → 10.30M |
| Town 65,-147 · 600 m | 3,723 → 3,719 | 7.34M → 7.28M |
| Largest city, tall quarter -60,-330 · 300 m | 4,650 → 4,016 | 25.05M → 21.30M |
| Largest city, dense quarter -360,240 · 300 m | 4,048 → 3,711 | 18.66M → 15.63M |
| Largest city, middle 0,600 · 600 m | 6,132 → 5,641 | 21.19M → 15.98M |

Checks: `cargo test` in `mason/` (every design on 60 lots over its whole range at three levels, on wedges, Ls and long lots, and its gold line), 120 more random lots each, `test/godot-mason.mjs`, the check tools for the desk, its pictures, walls and neighbours, and the desk played at nine floors from the empty lot to breaking ground. Not measured: frame time on a graphics card.

Still weak: the older walls that stay (Sutton, River Court, the brick and loft walls, Lincoln Colonnade) are now what looks plain beside the new ones, and have not been improved. Next: the signature towers.

## 2026-12-22 · Six signature towers, and which tower suits which lot

The first six of eleven new signature towers, whole buildings from rules like the sixteen designs (`mason/src/d/t_*.rs`), each after a real one:

| Tower | After | Floors | Side | Built from |
| --- | --- | --- | --- | --- |
| Gilded Crown | American Radiator Building, New York, 1924 | 18 to 100 | 18 to 50 m | 1915 |
| Limestone Spire | Empire State Building, New York, 1931 | 20 to 100 | 19 to 60 m | 1924 |
| Night Split | Pennzoil Place, Houston, 1975 | 22 to 90 | 18 to 55 m | 1972 |
| Granite Steps | Norwest Center, Minneapolis, 1988 | 22 to 90 | 18 to 55 m | 1980 |
| Folding Lattice | no one building | 22 to 90 | 18 to 55 m | 1990 |
| Bronze Steps | 270 Park Avenue, New York, 2025 | 30 to 100 | 18 to 90 m | 2000 |

One stands alone and upright on its lot, and what it leaves of the lot is its plaza (`fit.rs tower`: the largest tower whose foot stands on the lot, square to its longest street). `mason.gd TOWERS` has the least and most floors for each metre of its sides, so none is a block or a needle. A town has each kind once, on its tallest buildings of the right years (`_landmarks`); a tall building a rival puts up later may be one too, by the quarter it stands in, so two of a kind are never near each other. The 24 older towers still stand and are still on offer.

**The Build desk says why.** The Landmarks tab shows the towers that suit the lot at the height in hand, and what each other one needs: "From 38 floors here", "Up to 57 floors here", "Needs a squarer lot", "Needs a building 59 ft wide". For the older 24 this is new: `signature.ts SUITS` has how tall each must be for the size of its lot and how long a lot it takes, from pictures of every form on sixteen lots, and `deskShapes.ts landmarkBar` finds the last floor its own plan stands at. Before, the desk offered a landmark on any lot its plan could be squeezed onto, and refused ten of them at the very floor it said they start from. Nothing that stands changes.

Tall arches, Limestone house and Bronze frame have their final drawings: calmer walls and curved bay fronts on the Limestone house, fewer and larger bays in deeper bronze on the Bronze frame. The cards of a property bought a moment ago show bars until the engine has answered, where they showed zeros.

The largest city has four of the six, the handmade Manhattan (14,950 lots) all six, a town or a hamlet none: nothing there is tall enough.

Same views as the round above, September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, yaw 40°.

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Largest city, tall quarter -60,-330 · 300 m | 4,016 → 4,018 | 21.30M → 21.27M |
| Largest city, dense quarter -360,240 · 300 m | 3,711 → 3,711 | 15.63M → 15.62M |
| Largest city, middle 0,600 · 600 m | 5,641 → 5,641 | 15.98M → 15.99M |

The two skyline views, against the game before any of the whole designs and new rooftops (everything merged since is in these numbers, not only this work):

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Largest city, skyline from the south · 1,350 m | 14,877 → 12,371 | 41.04M → 25.70M |
| Largest city, skyline from the east · 1,500 m | 13,874 → 11,556 | 41.43M → 24.52M |

Checks: `cargo test` in `mason/` (each tower on 60 lots over its whole range at three levels, and on odd lots), `test/godot-landmarks.mjs` (every form has the lots it suits, is offered from the very floor it starts at, and "up to" is the last floor its plan stands at), `test/godot-mason.mjs`, the check tools for the desk, its pictures, walls, neighbours and skyline, six towers seen on odd town lots, and the desk played at 26 and 40 floors. Not measured: frame time on a graphics card.

Still weak: two near-black glass slabs (Rounded Curtain Wall in its smoke colour) now stand out in the largest city's skyline, and the older walls that stay have not been improved. Next: the last five signature towers, brick warehouses, painted houses and garden apartments, and the colours of the older glass walls.

## 2026-12-22 · Warehouse lofts, painted houses, garden balconies, and finished roofs on new towers

Three more whole designs from rules (`mason/src/d/`), nineteen in all, for the places where most of the older walls still stood:

| Design | After | Takes the place of | Floors | Side |
| --- | --- | --- | --- | --- |
| Warehouse lofts | Empire Stores, Brooklyn, 1885, and the Puck Building, New York, 1886 | the warehouse and trade walls of 3 to 7 floors | 1 to 7 | 9 to 46 m |
| Painted houses | the Painted Ladies, San Francisco, 1895 | Queen Anne, and some small shops and homes built before 1926 | 2 to 5 | 9 to 45 m |
| Garden balconies | Manhattan House, New York, 1951 | six in ten of the Sutton and River Court homes | 3 to 22 | 9 to 45 m |

**Lighter glass and slate.** The near-black slabs in the skyline were one second colour of the Rounded Curtain Wall: its glass came in graphite, smoke or black. Seven second colours are now a stone or steel tone lighter (`facades.gd`: harbor#smoke, facet#pewter, prism#ink, outrigger#titanium, fluted#steel, parksouth#slate, sutton#slate, and a little lincoln#pewter), and the three darkest glass coatings give back more of the sky. No wall changed its shape or its number of triangles.

**Towers that go up during a game have a finished roof.** A new tower in an older glass style (20 floors and up, or 9 and up in the postwar ones) ended in the same beige rim round a black lid, which is what the game's camera sees most of it. It takes a rooftop from the library now, as the town's own buildings do: garden, pool, court, farm, terrace or its plant behind a screen. Only the tall Fluted Piers keep their stepped crown, with a roof on it in place of the black plate.

**More than half of the new tall buildings are whole designs.** Rivals' buildings and the desk's "Street's choice" from 1996 on took an older wall most of the time above 15 floors (offices of 26 floors and up: 9 in 10; homes of 41 floors and up: all, and 85% of them the same Brooklyn terracotta). `mason.gd` `OF_NOW` shares them out among Rod screens, Bronze frame, Offset frames, Tall arches and Limestone house. Low new buildings: homes over a shop of 1 to 4 floors no longer come out as 1870s Romanesque, shops of 3 to 11 floors no longer all as Metal Screens.

| New buildings of 2001 to 2030 with a whole design | Before | Now |
| --- | ---: | ---: |
| Offices, 16 to 25 floors | 36% | 72% |
| Offices, 26 to 40 floors | 10% | 50% |
| Offices, 41 to 70 floors | 1% | 45% |
| Homes, 16 to 25 floors | 46% | 77% |
| Homes, 26 to 40 floors | 15% | 55% |
| Homes, 41 to 70 floors | 0% | 40% |
| Hotels, 26 to 40 floors | 17% | 60% |
| Homes over shops, 26 to 40 floors | 0% | 47% |
| Shops, 4 to 8 floors | 0% | 60% |

(600 lots a row, before the signature towers take their share.)

**The Build desk keeps the building in sight, and large.** The drawing and the 3D view stay at the top while the pictures of the designs scroll by, and the price and Break ground stay beside them. On a low window (under 780 pixels) they scroll away as before. The property file was 1,180 pixels wide on every screen, so on a 2560 × 1440 one the building had 300 × 340 pixels: the file now widens with the window up to 1,560, and the 3D view takes the larger share.

| 3D view of the building, pixels | Before | Now |
| --- | ---: | ---: |
| 2560 × 1440 | 297 × 336 | 571 × 560 |
| 1920 × 1080 | 297 × 336 | 571 × 413 |
| 1600 × 900 | 297 × 336 | 320 × 361 |

`mason row` draws two rows of a design back to back, as a block of narrow lots.

| Buildings with a whole design | Before | Now |
| --- | ---: | ---: |
| Town, 435 buildings | 262 (60%) | 341 (78%) |
| Largest city, 3,861 buildings | 2,074 (54%) | 2,728 (71%) |

Same views as the rounds above, September fair daylight at 15:15, Godot 4.8 Forward+ High on lavapipe, 1920 × 1080, 72° field of view, yaw 40°.

| View | Draw calls | Triangles |
| --- | ---: | ---: |
| Town 65,-147 · 300 m | 2,861 → 2,628 | 10.30M → 10.91M |
| Town 65,-147 · 150 m | 2,862 → 2,674 | 11.02M → 11.68M |
| Town 65,-147 · 600 m | 3,719 → 3,526 | 7.28M → 8.01M |
| Town -150,-60 · 220 m | 2,904 → 2,721 | 11.24M → 12.46M |

The figures were taken with the town as it starts, before the towers' new roofs and the new share of designs, which only touch what goes up during a game.

Checks: `cargo test` in `mason/` (each design on 60 lots over its whole range at three levels, and on odd lots), `test/godot-mason.mjs`, the check tools for the desk, its pictures, walls, neighbours and skyline, sixteen older walls side by side before and after their new colours, a town with 46 new towers before and after, and the desk played from the first card to opening day with the view held in place, light and dark, at 2560 × 1440, 1920 × 1080, 1600 × 900 and 1366 × 768. Not measured: frame time on a graphics card.

## 2026-12-22 · Courtyard flats, a grand mansard, patchwork terraces, and the leases on the real building

Three more whole designs from rules (`mason/src/d/`), twenty-two in all, for the homes that still had older walls:

| Design | After | Takes the place of | Floors | Side |
| --- | --- | --- | --- | --- |
| Courtyard flats | the Astral Apartments, Brooklyn, 1886 | most brick, Romanesque and Italianate homes of 3 to 14 floors | 3 to 14 | 9 to 46 m |
| Grand mansard | the Ansonia, New York, 1904 | most Beaux-Arts homes and hotels | 4 to 24 | 9 to 46 m |
| Patchwork terraces | Peabody Terrace, Cambridge, 1964 | most of the concrete, colonnade and terrace homes of the 1950s to 1970s | 4 to 40 | 9 to 45 m |

| Buildings with a whole design | Before | Now |
| --- | ---: | ---: |
| Town, 435 buildings | 341 (78%) | 351 (81%) |
| Largest city, 3,861 buildings | 2,728 (71%) | 3,225 (84%) |

**The property file shows who holds each floor on the building itself.** Its Leases view drew a plain box in the stand-in wall for every building with a whole design, a signature tower or a rooftop, while the Building view beside it had the real one. The city's own renderer draws both now: `lease_skin.gd` lays each lease's colour over the finished picture (one full-screen pass that finds each pixel's floor and its place along the building from the depth texture), so windows, bays, balconies and terraces read through, floors are as high as the design has them, and the roof stays its own. Pointing, picking, the four lenses, the "as of" date, the roster and the calendar work as they did. The page's own renderer stays for the plain case where the app's gives no picture. Months no longer rebuild that building: only its leases, and what it wears (works, wear, empty shops, opening bunting), bring a new picture. While the engine reads a new month the last colours stay on.

- `src/ui/panels/file/leaseTable.ts` says what holds each piece of each floor, for both renderers.
- With the leases on it a building stands without its scaffold, whose netting hides the floors, and without the camera's glow, which made empty flats shine. The Building view shows both.
- Garden steps climbs higher than its count of floors: `Info.eaves` says how high, and what lies above goes with the top lease.
- `tools/check-leases.gd` checks twelve kinds of building and a landmark of the town: every floor has its piece, the pointer finds what lies under it, nothing is laid beside the building, and the page's colours come back as they were sent. With a renderer and `-- --pictures=DIR` it saves them.
- `mason/tests/designs.rs` holds the floor heights that view uses to the designs' own.

**Room for more designs.** Surfaces share one table of 128 kinds in `mason.gdshader`, and 125 were taken. Roughness is rounded to twentieths and metalness to tenths, which no picture shows: 89 are in use with all twenty-eight designs, and a test guards the limit.

| View of the town (High, 1920 by 1080) | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| 65, -147 from 300 m | 2,628 | 2,526 | 10.91M | 10.98M |
| 65, -147 from 150 m | 2,674 | 2,534 | 11.68M | 11.69M |
| 65, -147 from 600 m | 3,526 | 3,414 | 8.01M | 8.06M |
| -150, -60 from 220 m | 2,721 | 2,672 | 12.46M | 12.51M |

Checks: the core library's tests, `check-leases`, pictures of all twenty-two designs in all three shapes with leases on their walls, the desk preview, roof, wall, skyline and shader checks, the page built and opened, and a joined run of the app on two small homes and an office (buy, point, click, drag, wheel, scroll, lenses, works, months). Not measured: frame time on a graphics card.

## 2026-12-22 · No two towers alike, brownstones, three tall modern designs and four more signature towers

**The report** (first playtest): the two largest buildings of a game looked exactly the same, two Bronze Steps a few hundred metres apart. Played on for 25 years in the largest city, half of the 360 tall buildings that went up wore an older wall, so the same white grid and the same dark slab stood again and again, and nothing kept a signature tower from standing twice.

**The rule** (`mason.gd`, "no two alike"; `mason/README.md` says how it works). What a competitor builds, where and how high stays its own business. Godot settles what a building of 12 floors and more looks like, once, as it is begun:

- nobody but the player ever gets a signature tower whose kind already stands, the town's own and the player's counted;
- any other design takes the one of its nine looks (three shapes, three finishes) whose nearest twin stands farthest away, and a design with no twin in sight goes before one that has one (in sight: 25 m for each floor);
- a standing building never changes, and a loaded game shows the towers it was saved with (`user://looks/`, by campaign; the save knows nothing of looks).

| 360 tall buildings of a 25 year game, largest city | Before | Now |
| --- | ---: | ---: |
| With older walls | 52% | 5% |
| Kinds of signature tower standing twice | possible | none |
| Skyline from the south, High, 1920 by 1080 | not measured | 10,573 draw calls, 26.33M triangles |

For comparison, the same view of the city as it starts, without those buildings, took 12,371 draw calls and 25.70M triangles.

**Why so many had older walls: narrow lots.** Competitors build 45 to 67 floors on lots 12 m wide, which leaves a building of 9 to 10 m, and most designs stopped at 13 to 18 m. Each was drawn on hundreds of narrow lots (`mason fuzz`), its faults mended (rods, stone, bronze) and its least side brought down to 8 to 10.5 m. Designs with a court or a slab behind another have a least depth now too, which the Build desk names ("Needs a building 43 ft deep").

New designs (`mason/src/d/`):

| Design | After | Floors | Side |
| --- | --- | --- | --- |
| Brownstones | the row houses of Park Slope and Harlem, 1880 to 1900 | 2 to 7 | 4.8 to 40 m |
| Garden spiral | The Spiral, New York, 2023 | 12 to 80 | 9.5 to 60 m |
| Glass crown | Frost Bank Tower, Austin, 2003, and One Bryant Park, New York, 2009 | 12 to 80 | 9.5 to 60 m |
| Copper bends | the American Copper Buildings, New York, 2017 | 12 to 80 | 10 to 60 m |
| Tapering Shards (signature) | One Vanderbilt, New York, 2020 | 28 to 100 | 14 to 60 m |
| Gathered Columns (signature) | 175 Park Avenue, New York | 30 to 100 | 18 to 50 m |
| Stacked Houses (signature) | 56 Leonard Street, New York, 2017 | 28 to 90 | 14 to 50 m |
| Feathered Terracotta (signature) | 111 West 57th Street, New York, 2021 | 45 to 110 | 15 to 40 m |

Brownstones stand on the old lots too narrow for any other design (under 9 m, up to 7 floors, before 1946), one house or a row.

| Buildings with a whole design | Before | Now |
| --- | ---: | ---: |
| Town, 435 buildings | 351 (81%) | 359 (83%) |
| Largest city, 3,861 buildings | 3,225 (84%) | 3,299 (85%) |
| Handmade Manhattan, 14,598 buildings | 2,828 (19%), counted before courtyard flats and grand mansard | 12,011 (82%), 6,761 of them brownstones |

| View of the town (High, 1920 by 1080) | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| 65, -147 from 300 m | 2,526 | 2,503 | 10.98M | 10.93M |
| 65, -147 from 150 m | 2,534 | 2,519 | 11.69M | 11.64M |
| 65, -147 from 600 m | 3,414 | 3,369 | 8.06M | 7.99M |
| -150, -60 from 220 m | 2,672 | 2,665 | 12.51M | 12.52M |

A brownstone is light: 426 triangles on average from far off on Manhattan's lots, and all 12,011 whole designs of the island together 14M at that distance.

Checks: `cargo test` in `mason/` (each design on 60 lots over its whole range at three levels, and on odd lots), `check-looks` on a town and on the largest city with and without the buildings of a played game, `check-leases` pictures of the new designs with leases on their walls, the scene checks for walls, roofs, skyline, preview and shaders, the town and the largest city after 25 years by day, and the new designs at dusk. Not measured: frame time on a graphics card.

Still weak: one older wall, Brooklyn Tower, has near-black backs on its crown (`tools/district.py`, `BKCrest...`), which show from above. Few buildings wear it now.

## 2026-12-22 · Rippled balconies, and a signature tower after Marina City

The last two designs of the set.

| Design | After | Floors | Lots |
| --- | --- | --- | --- |
| Rippled balconies | Aqua, Chicago, 2009, and St. Regis Chicago, 2020 | 12 to 80 | 10 to 60 m |
| Concrete Petals (signature) | Marina City, Chicago, 1968 | 22 to 90 | 18 to 42 m |

Rippled balconies draws a tower by its floor edges alone: each slab reaches 0.4 to 3.5 m past the glass in long waves, a little different on every floor. Three shapes (hills, stems, soft terraces), three street levels, three finishes. Concrete Petals has petal balconies over a spiral of parked cars, a gap between the two and an opening flower on top; a long lot carries two. The town gives it to homes and hotels only.

**The tall designs now share a whole town.** A new tower counted only the towers of a design within sight, so two towers across a small town could both be a Glass crown, one silver and one green. Every other one counts now, the near ones most.

| Check (`check-looks`) | Before | Now |
| --- | ---: | ---: |
| 120 towers in a town: pairs of twins within sight | 11 | 6 |
| of them with 30 floors or more | 1 | 0 |

**The Build desk refused towers that fit.** Before a design was picked, the 3D side asked what fits with the footprint of the street's own choice, which is narrower on a long lot than a design's. It now asks with a design's (`desk_preview.gd _plan`, held by `check-preview-guard`). On the 599 larger lots of a town at four heights, 914 of 2,396 schemes get another offer, 417 of them more signature towers.

Drawing cost: the four standing views of the town are unchanged (2,503, 2,519, 2,665 and 3,369 draw calls). Six Rippled balconies in place of six Garden spirals and Glass crowns: 7.24M triangles against 7.10M from 300 m. A Concrete Petals in place of a Gathered Columns: 5.05M against 5.03M from 420 m.

| Triangles on average | Near | Middle | Far |
| --- | ---: | ---: | ---: |
| Rippled balconies | 28,631 | 11,353 | 3,190 |
| Concrete Petals | 38,035 | 18,843 | 4,555 |

Checks: `cargo test` in `mason/`, `check-looks` in both towns, leases on both designs, the 15 scene checks, the page built and opened, both designs picked in the Build desk of a real game at an unchanged price, and the pictures above looked at. Not measured: frame time on a graphics card.


## 2026-12-22 · Ordinary New York: twice the designs, one block each

After playing the build, the owner asked for twice the designs, "more typical normal buildings, less crazy modern buildings", in New York colours, and "Make all the dual buildings into one block". They liked four best: Lincoln Colonnade, Bronze frame, Beaux-Arts and Sullivan Terracotta: one solid block, an even rhythm of windows, a clear base and top, in stone, brick or bronze. That is the recipe for everything below.

| Whole designs at the Build desk | Before | Now |
| --- | ---: | ---: |
| Modern | 17 | 34 |
| Historic | 10 | 20 |
| Signature towers | 11 | 11 |

| New, modern | After | Floors | Three shapes | Three finishes |
| --- | --- | --- | --- | --- |
| Brick infill | Fourth Avenue, Brooklyn, 2010s | 3 to 20 | even block, metal penthouse, glazed corner | red-brown brick, grey brick, black brick |
| Grey brick apartments | 40 East End Avenue, New York, 2019 | 5 to 55 | framed top, loggia terrace, stone corner | charcoal and limestone, grey and black, brown and buff |
| Stone and brick apartments | Rector Place, Battery Park City, New York, 1987 | 6 to 45 | gabled crown, copper roof, corner bays | orange red brick, buff brick, brown brick |
| White brick apartments | Imperial House, East 69th Street, New York, 1961 | 5 to 40 | full block, stepped penthouses, balcony ends | white glaze, grey-blue glaze, tan glaze |
| Broadway corner | The Laureate, Broadway, New York, 2008 | 5 to 40 | round corner, metal roof, bay windows | limestone and bronze, stone and green, buff and black |
| Green terracotta | The Fitzroy, West 24th Street, New York, 2019 | 4 to 35 | fluted parapet, small setbacks, stepped middle | green and copper, oxblood and bronze, cream and green |
| New townhouses | State Street Townhouses, Brooklyn, 2006 | 2 to 6 | flat fronts, zinc top, metal bays | red and plum, buff and grey, limestone and dark |
| Steel window hotel | The Ludlow Hotel, New York, 2014 | 4 to 40 | brick parapet, roof glasshouse, brick corners | red-brown brick, charcoal brick, washed brick |
| Concrete grid | Kips Bay Towers, New York, 1963 | 4 to 40 | pure grid, set-back top, solid ends | grey concrete, cream concrete, brown-pink concrete |
| Corner market | Brick corner stores of Brooklyn and Queens, New York, 1920s | 1 to 4 | long band, stepped gables, glazed lantern | red brick, cream and green, brown and copper |
| Market row | Rebuilt market houses of Gansevoort Street, New York, 2010s | 1 to 7 | brick block, glass top, steel corner | red brown brick, whitewashed brick, dark brown brick |
| Glass bank | 510 Fifth Avenue, New York, 1954 | 1 to 6 | set-back top, thin roof, stone corner | aluminium and granite, bronze and travertine, dark steel and marble |
| Brick warehouse | Brick warehouses of Long Island City, New York, 1930s to 1950s | 1 to 5 | stepped parapet, skylights, office corner | red brick, blond and green, grey and black |
| Pinstripe tower | 1251 Avenue of the Americas, New York, 1971 | 6 to 90 | sheer block, set-back top, glass corners | limestone, rose granite, grey granite |
| Black granite piers | CBS Building, New York, 1965 | 6 to 90 | sheer block, two set-backs, cut corners | black granite, brown granite, grey granite |
| Steel panels | Socony-Mobil Building, New York, 1956 | 4 to 60 | steel slab, set-back top, round corners | brushed steel, champagne metal, dark pewter |
| Green glass office | Corning Glass Building, 717 Fifth Avenue, New York, 1959 | 4 to 60 | sheer box, set-back top, marble end | sea green, smoke black, slate blue |
| Banded granite | Equitable Center, Seventh Avenue, New York, 1986 | 6 to 80 | arched crown, set-back arch, glazed bay | limestone and red granite, buff and green granite, pale grey and black |
| Brick office block | 375 Hudson Street, New York, 1987 | 2 to 35 | stone top, stepped top, round corner | buff and cream, red and grey, grey and white |
| Folded window hotel | New York Hilton, Avenue of the Americas, New York, 1963 | 5 to 60 | sheer slab, stepped top, stone frame | limestone and blue, travertine and bronze, white and black |

| New, historic | After | Floors | Three shapes | Three finishes |
| --- | --- | --- | --- | --- |
| Pre-war apartments | West End Avenue, New York, 1925 | 4 to 30 | full block, terraces under the roof, stone corner | red brick, buff brick, grey brick |
| Tenement | Walk-ups of the Lower East Side, New York, 1890s | 3 to 8 | one front, pediments, bay windows | red brick, buff brick, dark brick |
| Palazzo office | The Cunard Building, 25 Broadway, New York, 1921 | 5 to 50 | great cornice, columned tier, end pavilions | pale limestone, grey granite, warm buff stone |
| White loft building | Loft buildings of lower Fifth Avenue, New York, 1905 | 4 to 32 | copper cornice, set-back colonnade, round corner | white and copper, cream and bronze, grey-pink and iron |
| Georgian hotel | The Barclay Hotel, East 48th Street, New York, 1926 | 3 to 36 | white balustrade, setback top, slate roof | red brick, rose brown brick, tan brick |
| Ridgewood flats | Mathews Model Flats, Ridgewood, Queens, 1910 | 2 to 7 | paired bows, stepped gables, round corner | yellow brick, tan and red, red and buff |
| Concourse flats | Art Deco apartment houses of the Grand Concourse, the Bronx, 1937 | 3 to 16 | banded block, stepped top, round corner | buff and brown, orange and cream, grey brick |
| Corner bank | Greenwich Savings Bank, New York, 1924 | 1 to 4 | columned hall, temple front, domed corner | limestone, grey granite, brown sandstone |
| Department store | B. Altman and Company, Fifth Avenue, New York, 1906 | 2 to 16 | full block, clock corner, arched hall | limestone, buff brick and stone, red brick and stone |
| Daylight factory | Bush Terminal, Brooklyn, 1911 | 1 to 14 | plain block, roof lantern, stair tower | grey concrete, red brick, cream concrete, buff brick, whitewash and green |

| Drawn again as one block | After | Three shapes | Three finishes |
| --- | --- | --- | --- |
| Postwar apartments | Manhattan House, East 66th Street, New York, 1951 | plain slab, setback top, terraced front | grey and white, red and cream, buff and bronze |
| Brick balcony house | Butterfield House, 37 West 12th Street, New York, 1962 | plain block, set-back top, corner balconies | red brick and cream, grey brick, buff brick and bronze |
| Bronze frame | Seagram Building, New York, 1958 | slab and spine, stepped top, tall crown | warm bronze, green bronze, pale bronze |
| Garden steps | Via Verde, the Bronx, New York, 2012 | long steps, full block, stepped ends | red and bronze, grey and walnut, buff and green |
| Stone frames | One South First, Brooklyn, 2019, drawn as a solid New York loft block | plain block, set-back top, clock corner | limestone, brownstone, grey granite |
| Tall arches | 130 William, New York, 2022 | solid block, stepped back, round corner | limestone, red brick, dark stone |
| Deep precast | Weaver Building, Washington, 1968 | raised block, deep crown, set-back front | warm sand, cream, cool grey |
| Copper block | American Copper Buildings, New York, 2017 | straight block, folded top, sloping roof | brown copper, pale metal, green top, dark zinc |
| Rippled balconies | Aqua, Chicago, 2009 | broad waves, soft block, set-back top | white concrete, warm sand, grey concrete |
| Glass crown | One Bryant Park, New York, 2009 | folded crown, slanted crown, cut corners | silver, bronze, smoke grey |
| Brick flats | Astral Apartments, Brooklyn, 1886 | arched recesses, corner tower, set-back top | red brick, buff brick, plum brick |
| Grand mansard | The Ansonia and the Dorilton, New York, 1904 | corner turrets, full roof, high pavilion | pale limestone, red brick, buff brick |
| Gothic office block | Trinity Building, 111 Broadway, New York, 1905 | corner cupola, set-back top, great gable | limestone, red brick, grey granite |
| Warehouse lofts | Empire Stores, Brooklyn, 1885 | stepped gable, carriage arch, corner tower | red brick, brown brick, plum brick |
| Streamline block | the Starrett-Lehigh Building, New York, 1931 | straight block, set-back top, stair tower | red-brown brick, buff and black, grey brick |
| Wooden row houses | the frame row houses of Greenpoint and Bushwick, Brooklyn, about 1895 | cornice row, corner turret, slate mansard | muted paint, deep paint, grey paint |

**One lot, one block.** No design stands as two towers, boxes pushed apart or a slim tower beside a low hall any more, in any shape. Sixteen designs are drawn again, and single shapes of Garden spiral, Stepped Art Deco, Limestone house, Rod screens and Granite stairs. What is left of steps is a top set back on the same block. A lot of any length holds one building (before, a long lot was cut into two or three), and a lot of the generated town that had wings or a pair of towers gets one block over the ground between them (`mason.gd _ground`). The signature towers are as they were.

**Three designs left the game**: Vaulted shops, Folded roof shops and Garden homes. A building saved with one shows Corner market or New townhouses, with the same shape, street level, colour and rooftop number (`masonDesign.ts GONE`). Prices are untouched: every design costs what the plain block costs.

**The ordinary ones are the common ones.** The town no longer deals designs by floors alone. `mason.gd USUAL` says for each use from which year to which, from how many floors to how many and how often a design comes up. A design after its time is ten times rarer, at an unusual height five times.

| What stands in the generated towns | Before | Now |
| --- | ---: | ---: |
| Town, 435 buildings: with a whole design | 359 (83%) | 394 (91%) |
| Town: different designs | 19 | 33 |
| Town: the most common one | Sawtooth works, 16% | Corner market, 11% |
| Largest city, 3,861 buildings: with a whole design | 3,299 (85%) | 3,299 (85%) |
| Largest city: different designs | 20 | 42 |
| Largest city: the most common one | Main Street shops, 11% | Corner market, 7% |

Homes in the largest city are now pre-war apartments (234), white brick apartments (196), brick balcony houses (166), postwar apartments (165) and Concourse flats (151) before anything else. Before, they were Patchwork terraces (290), Garden balconies (259), Courtyard flats (206) and Garden steps (133).

**Shared parts.** The new designs are recipes of 60 to 250 lines over `mason/src/kit.rs`: walls with windows in every pattern, piers, courses, street levels with shops and awnings, balconies, fire escapes, bay windows. Each part draws its own three levels of detail.

**Black patches on walls in the Build desk at Ultra** came from bounced light that never settles in single pictures. The studio now goes without it and gets the same amount as fill.

**Lighter than before.** The town at High, 1920 by 1080:

| View of the town | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| 65, -147 from 300 m | 2,503 | 2,239 | 10.93M | 8.96M |
| 65, -147 from 150 m | 2,519 | 2,429 | 11.64M | 9.90M |
| 65, -147 from 600 m | 3,369 | 2,819 | 7.99M | 5.53M |
| -150, -60 from 220 m | 2,665 | 2,558 | 12.52M | 10.48M |

Very large lots are heavy from close by (Grey brick apartments up to 216,000 triangles, Green terracotta 177,000, Broadway corner 168,000, Gothic office block 121,000), and far lighter from 330 m on.

Checks: `cargo test` in `mason/` (each design on 60 lots over its whole range at three levels, and on odd lots), 20 more random lots a design, three lots a design compared near, middle and far (three of 162 a hair over the limit: Stone frames, Folded window hotel, Rippled balconies), `check-looks` (120 new towers in a town: 2 pairs of twins within sight, none with 30 floors or more), leases on the redrawn designs, the Build desk's own checks, the 15 scene checks, the page built and opened, each design's picture at the Build desk at Ultra, and the town from the player's camera, looked at.

Not measured: frame time on a graphics card.

Known: Garden steps looks striped above about 16 floors. Wooden row houses form an L with gardens behind on a deep corner lot, as real rows do.

## 2026-12-23: your own steps in any design, and six materials

**Steps in the design.** A building stepped at the Build desk (own steps, or a form whose parts stand on one another) was drawn as a plain block with a plain wall. Now `mason/src/stack.rs` draws any design in steps: each step is that design again, with its own street level at the bottom, its cornice at the top of each step, terraces on the setbacks and the rooftop on the last one. The steps keep the price they had: they give up floor area and add wall, whatever the design. Landmarks keep their own shape. Forms that are no nest of blocks (twin towers and the like) still come with a plain wall, and the desk says so on the card.

**Six materials.** 53 of the 54 ordinary designs have six materials instead of three, Glass bank five: 161 new ones, all of a New York street (buff, dark, orange, grey and white brick, brownstone, limestone, granite, glazed terracotta, dark green and slate paint, bronze, rust steel, old copper). The first three are as they were, so saved buildings look the same. The generated town wears the new ones too, the bold ones rarely (`mason.gd COMMON`): one pair of tall twins in sight of each other on the test town, two or three before.

Names that told a color were changed where the color can: Green terracotta is Glazed terracotta, Black granite piers is Granite piers. The keys in saved games are the same.

Checks: `cargo test` in `mason/`, `godot-mason`, `godot-dyn` and `design` tests, `check-leases` and `check-looks`, every new material looked at on its card, own steps and materials played at the Build desk at 1920 by 1080 and 2560 by 1440. The total cost stayed the same through every look.

Not measured: frame time on a graphics card.

Known: in the far versions seven of about 480 comparisons are a little over the color or outline limit (Green glass office on one lot, Folded window hotel, Corner market's third shape).

## Building sites, 23 December 2026

The owner's note: cranes clip into buildings, are out of scale for their lots, and a site is not enjoyable to watch. The cause was one crane for every job of four floors or more: a 50 m arm pointing a random way, its foot beside the core so every slab ran through it, no look at the neighbours, nothing moving.

- `godot/sites.gd` now fits a crane to each lot: a truck crane at the kerb up to five floors, a flat arm only where its whole circle clears the town, else a luffing crane that stays steep enough to miss what is round it. The mast stands beside the building or in a bay cut out of its floors, climbs three pieces at a time, and shares the ground with the cranes near it.
- Near the camera (the ten nearest sites) it works: hook to the truck or the kerb, load to the deck, crew, excavator and dump truck, concrete pump and placer, hoist. A stopped job stands still. A month's new floors come down into place one at a time, a cleared building comes down floor by floor behind its netting, the last beam goes up with a tree and a flag.
- "Watch site" circles the selected job; "Time-lapse" puts a delivered building up again.
- `tools/check-sites.gd` stages 90 jobs on a real town and follows every crane through five rounds: nothing may enter a building, a frame or another crane. With the clearance taken out it fails (thousands of hits), so it does look.
- Cost, headless in the cloud, 90 sites rebuilt in one month: 418 ms, against 395 ms before. A moving crane costs about 0.05 ms a frame of script. Not measured on a PC.
- The game has no night, so lights do not come on at the end of a job.

## Less work per frame, same picture · 25 December 2026

Largest generated city (Great City, Metropolis, map seed 20261216, economy seed 777), played 14 months: 33 building sites. Ultra, 1920 by 1080, Forward+ on software Vulkan. **None of this was measured on a real PC: these are counts, not frame rates.**

`tools/town-months.mjs` plays the town and saves what the page sends Godot; `tools/frame-cost.gd` counts what each system draws, times the scripts and lands months. Focus -80, -30 (downtown), yaw 40.

| January, 15:30 | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| The game's camera, 450 m | 5,551 | 5,497 | 39.1M | 31.9M |
| Street, 35 m | 2,745 | 2,580 | 29.1M | 25.2M |
| Skyline, 1,400 m | 14,556 | 12,726 | 35.3M | 30.4M |
| Building sites (-580, -600), 260 m | 4,542 | 4,454 | 33.7M | 27.5M |

| July, 19:00 (the game has no night) | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| 450 m | 4,298 | 4,177 | 27.6M | 21.4M |
| 35 m | 2,990 | 2,842 | 27.6M | 23.1M |
| 1,400 m | 14,913 | 13,097 | 32.0M | 27.3M |

Picture and sun's shadow together, everything at full detail (see the counter below). Video memory is the same to 2 MB. No new material or shader.

**What cost the most** (450 m, before; picture + shadow, triangles): the shadow of the designed buildings 11.6M, parked cars, trees and street props 8.3M, older walls 6.7M, driving cars 4.5M, building sites 3.4M, the designed buildings themselves 3.0M. People, signs and pins are small. Scripts take 1.5 to 2.5 ms a frame.

**What changed**
- **Building sites** (`sites.gd`) were one set of instances for the whole town, in a box 40 km wide. The camera was always inside it, so every crane, crew and 10,000-triangle truck in the city was drawn whole, in the picture and in each of the sun's four shadow layers, wherever one looked. They stand in 500 m squares now, and each site that moves is its own. What stands (masts, ties, trucks) is laid out once, not every frame, and a crane neither in the picture nor throwing a shadow into it is not posed. Scripts on a busy view of sites: 0.61 to 0.32 ms.
- **Shadows of far blocks** (`mason.gd _shade`): past 380 m the middle level of a block casts its shadow, while the near level is still what one sees.
- **Parked cars** (`streets.gd`): past 300 m the simplified car casts the shadow. From 1,200 m a coarser car is drawn, as for the driving ones: it is 4 to 7 pixels long there, and had 2,000 triangles.
- **Far street props** (`streets.gd _group_far`): signals (12 materials) and newsstands (29) took a draw call a material for each 150 m of town. Past 900 m a 600 m square draws them together.
- **A month landing**: rebuilding blocks and signs starts one frame after the page's messages. Worst frame of scripts over four months: 22.0 to 18.9 ms on average, in the cloud.

**The picture.** Nine views before and after at 2x, by day and at 19:00, traffic and people hidden, camera and cranes held: between 0 and 0.2% of pixels differ by more than 8 of 255, single pixels along shadow edges and far cars. The worst spots were looked at five times enlarged. Screen effects (bounced light, reflections) were off in these pictures and nothing here touches them.

**Godot's triangle counter is too low for some things.** A MultiMesh whose mesh has its own levels of detail counts as one instance, however many it draws. The sites showed as 0.04M where 0.69M were drawn. Earlier figures in this file have that error. `frame-cost.gd` switches levels of detail off to count.

**On a PC:** `Benchmark.cmd` has two new switches in its Ultra cost passes: `sites` (building sites off) and `farcut` (far parked cars, props and shadows as before this round). They take the places of `leaves` and `thinshadows`, which `--pcbench-cam=full` still flies.

**Left, in order of size**
- The driving cars' shadow is 2.9M triangles at 450 m: `flow.gd` gives the shadow node the light model, where its comment says the far mesh. Not touched, as another agent had the file.
- Older walls: 1,800 shadow draw calls at 450 m, one for each kind of trim in each block.
- One building in a rebuilt block or one site is a single step of 9 to 16 ms in the cloud, over the 4 ms a frame meant for it.

## Streets with a character each · 25 December 2026

The owner's note: "Streets look boring: medians, lane markings, crosswalks, street furniture, variety." Rookwich (seed 12345, the small town) and Sedgwick Reach (seed 20261216, Great City, Metropolis), 13:00 and 18:30, from the game's camera, the street and the skyline.

**What was wrong, worst first**
1. From the game's camera every street was the same dark grey, and the footways nearly as dark.
2. Where grids meet and round the squares lay wide asphalt no street uses (2 hectares in the small town), with pale slivers of the town's base showing through.
3. The 20 m boulevards were bare: only paint.
4. Bus and bike lanes were drawn by lot for each block face, so a red lane came and went by the block; the centre line was painted two or three times, a metre apart.
5. One lamp post for every street.

**What changed** (drawing only: nothing in `src/citygen`, no lot, price or save)
- `godot/street_plan.gd` joins the generator's lines into whole streets and gives each one character: a planted median, a bus lane (with its letters), a bike lane, or two parked rows. The longest avenues come first, so every town has some of each. Boulevards always have trees down the middle.
- **Medians** have a granite kerb, trees, hedge, flowers and keep-right boards. They stop short of every junction.
- **Plazas**: asphalt no street uses is paved, with posts, tree tubs, tables under umbrellas, benches, a bike dock and a kiosk. 35 in the small town (1.6 ha), 55 in the Great City (1.4 ha).
- Avenues are dark and new, side streets grey and patched, footways lighter. Lane arrows, hatched boxes where two avenues cross, humps on some long side streets.
- Tall lamps over the avenues, the old lanterns elsewhere. Bags out on side streets, bike docks, kiosks, and now and then a steaming stack over a leaking main.
- The nine new parts are in `blender/street_kit.py`.

| Before | After |
| --- | --- |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/square_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/square_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/boulevard_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/boulevard_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/avenue_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/avenue_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/town_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/town_after.jpg) |

**Cost.** Great City, Ultra, 1920 by 1080, `frame-cost.gd`, picture and shadow together. Counts, not frame rates.

| View | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| The game's camera, 450 m | 4,146 | 4,257 | 23.1M | 22.4M |
| Street, 35 m | 1,802 | 1,902 | 15.6M | 15.0M |
| Skyline, 1,400 m | 10,052 | 10,306 | 21.3M | 21.9M |
| Over a boulevard, 260 m | 2,663 | 2,837 | 14.1M | 15.8M |

Fewer from the game's camera and the street, because an avenue's new lamp has 261 triangles and the old one thousands. More over a boulevard: its trees. Video memory and script time are the same. Laying the streets takes 0.4 s longer in the largest city, 0.2 s in the small one (in the cloud).

**Cars.** The lanes keep to their own side of a median, and the edge of a plaza is a road's edge (beside a square cars had kept up to 17 m off their street). No two cars touch in either town. Cars out: Great City 3,259 before and 3,312 now, the small town 1,199 and 993, six other small towns 2,814 and 2,841 together: how the loops fall changes it either way. `check-cars.gd --cars-off-limits` looks at every car against every median and plaza: it found 562 places in the Great City at first, 3 now (a corner cut).

Not measured: frame time on a graphics card. Not judged in motion.

## The edge of town · 25 December 2026

The owner's note: "Downtown blends into the land around it", instead of stopping at a hard edge. The towns are islands, so the edge is the outer blocks and the shore. In the small towns a quarter of the blocks stand empty there: fenced gravel rectangles between full city streets, then one band of bare paving all round.

- **Open land.** A block where 60% of the lots stand empty, among lots of which 45% do within 170 m, is a meadow over its lots and what lies between them. Trees gather in copses that run on over the lot lines, with brush, tall grass and, along some streets, a split-rail fence. 89 of Rookwich's 354 blocks, 13 of the Great City's 834. An empty lot downtown is still a fenced building site.
- **Its streets** have grass between kerb and walk, half the lamps, few parked cars, and no bus lane, median, arrows, news boxes, meters or bins. Small crossings have a stop line and no stripes.
- **The shore park.** Lawns with trees and benches lie along the promenade, broken where people cross. Where the town is thin the meadow runs down to the walk.
- A building put up on open land clears its own lot; the rest stays green. Which blocks are open is read from the town as it was generated, so a street that fills up in play keeps its grass and its few parked cars.

| Before | After |
| --- | --- |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/edge_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/edge_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/island_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/island_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/island_evening_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/island_evening_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/shore_walk_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-2026-12/shore_walk_after.jpg) |

**Cost**, against the round above. Ultra, 1920 by 1080, picture and shadow together, counts.

| View | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| Rookwich, the game's camera, 300 m | 2,146 | 2,195 | 13.73M | 14.20M |
| Rookwich, the edge, 450 m | 2,318 | 2,457 | 9.85M | 10.46M |
| Rookwich, skyline, 900 m | 3,581 | 3,665 | 8.60M | 8.15M |
| Great City, the game's camera, 450 m | 4,263 | 4,267 | 22.4M | 22.4M |
| Great City, skyline, 1,400 m | 10,313 | 10,333 | 21.9M | 21.8M |

Checked: 45 scene checks, building sites, tower looks and walkable roofs on Rookwich, no two cars touching in either town, summer and January.

Not done, because it is not drawing: smaller lots, lower buildings and fewer streets toward the edge. Not measured: frame time on a graphics card.

## Less work per frame, round two · 25 December 2026

The same town and settings as the round before (Great City, 14 months played, Ultra, 1920 by 1080), with the new streets (#2019) and the edge of town (#2025) in; the low flight and the pictures are from before #2025. **Nothing here was measured on a real PC: these are counts from a machine without a graphics card, not frame rates.** "Before" is the same build with this round's switches off.

| Picture and sun's shadow | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| January 15:30, the game's camera, 450 m | 4,415 | 4,403 | 22.8M | 20.3M |
| Street, 35 m | 1,919 | 1,919 | 15.3M | 15.1M |
| 1,000 m | 8,763 | 8,538 | 24.3M | 20.7M |
| Skyline, 1,400 m | 11,016 | 10,431 | 23.5M | 20.8M |
| July 13:00, 450 m | 5,893 | 5,866 | 28.3M | 25.2M |
| 1,000 m | 11,097 | 10,843 | 30.8M | 25.6M |
| Skyline, 1,400 m | 12,584 | 11,970 | 27.0M | 23.0M |

**These do not compare with the last entry's figures.** It counted two frames after the camera had moved, before the small mouldings' shadows had been dropped (that goes 250 a frame): its 31.9M at 450 m is 23.5M once settled. `frame-cost.gd` now waits.

**The longest frames of a low flight** (120 m, Ultra, everything that reaches the card, which Godot's own counters do not show):

| Triangles | Before | Now |
| --- | ---: | ---: |
| An ordinary frame | 27.7M | 27.7M |
| 95 of 100 frames are under | 38.6M | 29.9M |
| The peaks, each time the bounced light moves on | 45M to 52M | 32M to 34M |
| One frame after the camera has jumped 150 m (without the new streets) | 125M | 58M |

**What changed**
- **The bounced light** (`streets.gd _spare_light`). SDFGI, at Max and up, draws what stands round the camera again as it moves, and takes every copy of a thing whatever its visibility range: each tree four times, each parked car and lamp post with its 4,000 triangles, into cells 0.4 to 6.4 m wide. The lightest copy stands for it now.
- **The driving cars' shadow** (`flow.gd`) comes from the coarse car where a 300 m chunk's middle is past 380 m. 2.7M triangles at 450 m before the new streets, 2.0M with them, 2.9M in July.
- **Far blocks** (`mason.gd _shade`): past 1,000 m the far level of a block casts its shadow.
- **Wall trim** (`world.gd HUNG`): panels, lintels and piers stop casting where the shadow map's offset is twice what they stick out, as thin mouldings did already.
- **Far street lamps** share draw calls from 1,200 m: 540 fewer in a skyline, for 0.3M more triangles outside the picture.
- **Instance lists** of blocks rebuilt in play are on the card once, not twice: 15 MB at most (CPU_USE_REPORT.md section 16).

**The picture.** With and without all of it, in one run with the clock stopped, so every car stands in the same place: 35 m to 1,400 m, January and July, traffic in view, at the screen's size and at 2x. Of the pixels, 0 to 0.1% differ by more than 8 of 255, along shadow edges, and close up none; with the last round's cuts taken back too, 0.3% of a skyline at 2x. The bounced light was compared apart, in a park full of trees from the air and at eye level (one pixel over 12 of 255), and in four frames of a 120 m low flight (8 of 255 at most). The worst spots were looked at six times enlarged.

**Tried and dropped**
- Far blocks' shadows from 700 m: 1M triangles more, but shadow edges moved by up to five pixels and one tower's changed shape.
- Far trees in squares: they vanished. Past the end of a visibility parent's range Godot hides its children too.
- Sharing a designed building's equal corners: only 4% of them are.
- Holding back a slow building to the next frame when a month lands: worst frame of scripts 15.8 to 14.4 ms, no more than chance, and twice as many frames until the town stands.

**Script time** was measured again without a renderer: 2 ms a frame in flight, 5 at worst; a month's worst frame 15 to 17 ms, most of it one older building at a time. Beside software Vulkan the same scripts read up to thirty times as long, so such figures mean nothing.

**On a PC:** `Benchmark.cmd` shows each cut with a switch of its own in its Ultra cost passes: `carshade`, `blockshade`, `trimshade`, `lampgroups`, `lightcopies`, and `farprops` for the last round's (called `farcut` there). They take the places of `ground`, `trees`, `furniture`, `props` and `flow`, which `--pcbench-cam=full` still flies, so it runs no longer. `farcut` takes back all of them at once (`godot/bench.gd` CUTS).

**Left**
- The shadow passes are still half of the triangles at 450 m, a third of that the middle level of blocks from 380 to 1,000 m.
- A skyline's draw calls: the older walls (about 3,900 with their trim), 1,200 pieces of ground, 1,150 far blocks. Fewer needs shared materials.

## The streets up close, and roads where the town ends · 25 December 2026

The last two rounds' streets, looked at from the footway. The median's flowers were coloured wedges and its hedge a row of lumps, a bus shelter was six boxes, a kiosk a slab with a blank light. At the edge of town, full crosswalks and signals stood between empty fields. Rookwich (seed 12345, the small town) and Sedgwick Reach (the Great City), 13:00 and 18:30. Drawing only: nothing in `src/citygen`, no lot, price or save, no facade, rooftop or tower.

| Before | After |
| --- | --- |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/boulevard_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/boulevard_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/boulevard_evening_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/boulevard_evening_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/parts_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/parts_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/edge_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/edge_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/road_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/road_after.jpg) |

The same corner once something is built on it: ![](broadway-and-wall/prototypes/street-block/shots/streets-up-close-2026-12/road_built.jpg)

**What changed**
- **Twenty parts made again** in `blender/street_kit.py`: the median's bed (a clipped box hedge, bedding flowers in eight colours, a new planting every 60 m, gone in winter) and its hazard board, plaza tables with folding chairs and ribbed umbrellas, bus shelter, bus stop, information kiosk, bike dock, stop, parking and one-way signs with their words on them, planters, tree tubs, benches, newspaper boxes, pay stations, bollards, litter baskets and trash cans. Lit posters have six designs. Signs, kiosks, boxes and pay stations keep out of the tree pits.
- **Country roads** (`edge_roads.gd`). A street between open land with no building along it has a gravel shoulder over its kerb, meadow over its footway with a path trodden through, and half its trees. It has no crosswalk, signal, arrow, bollard, parked car or bin; a stop sign and a worn line are all a junction gets. 106 of Rookwich's 774 stretches of street. The city's things for it are made all the same and held back: a building on a lot beside it, or a site at work there, and they are laid, 2 ms a frame.
- **Cars.** None touches a median or a plaza now, in either town or in two more (4 places before in the small one, 3 in the Great City), and `check-cars.gd --cars-off-limits` fails at the first. The lanes look for a plaza all along a street, not at its middle only; a median ends before cars swing round into it; and where a car's corner would still cross one, its path gives way by a hand's breadth or two (`loops.gd _keep_off`). Side streets 7.8 m wide and more have one parked row, on the same side all along, where the two ways still have 5 m: 1,500 more parked cars in the Great City, and as many on the move (3,347 against 3,312). Narrower ones, as all the small town's, have none: two cars could no longer pass.
- **A month landing.** An older building and a building site can stop between two walls or floors and go on in the next frame (`world.gd _rest`), and the yards and the signs take turns while blocks are rebuilt. `check-cell-rests.gd` builds blocks both ways and compares every corner: 62 blocks and sites, 1,421 rests, no difference.

**Cost.** Great City, 14 months played, Ultra, 1920 by 1080, 13:00, `frame-cost.gd`, picture and shadow together. **Counts from a machine without a graphics card, not frame rates.**

| View | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| The game's camera, 450 m | 5,860 | 5,610 | 25.4M | 25.4M |
| Street, 35 m | 1,787 | 1,523 | 13.3M | 12.9M |
| Skyline, 1,400 m | 11,775 | 11,217 | 22.7M | 22.6M |
| Over a boulevard, 260 m | 4,560 | 3,305 | 19.5M | 15.0M |
| On the boulevard, 35 m | 1,447 | 1,177 | 10.1M | 7.9M |

What paid for it: a part's plain colours are one surface, not a draw call each (`kitpaint.gdshader`); a light copy of each part stands for it farther off and in every shadow; a fire hydrant had 10,200 triangles and has 2,700; and a parked or driving car's shadow comes from a copy of 700 triangles at most made for it. The visible parked car is Godot's own simplifier's work now, 4,700 triangles where merging corners on a grid had left 6,300 and dents.

| Scripts, eight months landing, two runs, no renderer | Before | Now |
| --- | ---: | ---: |
| The worst frame of a month, on average | 14.9 ms | 12.4 ms |
| Of that the rebuilt blocks, on average | 11.8 ms | 8.3 ms |
| An ordinary frame | 2.6 ms | 2.4 ms |

**Left**
- What stands in a month's worst frame now is mostly the page's own messages, 7 to 8 ms of it.
- The solid tables and chairs outside some shops belong to the building designs (`mason/src/d`), which this round did not touch.
- Whole ordinary frames were not timed on a graphics card, and nothing was judged in motion.

## Parks, squares and the shore · 25 December 2026

What lies between the streets, brought up to them. Rookwich (seed 12345, the small town) and Sedgwick Reach (seed 20261216, the Great City), Max, from the game's height, low over it and at walking height; 13:00, last light (19:00), rain and snow. Drawing only: nothing in `src/citygen` or the engine, no lot, price or save, no facade, rooftop or tower.

**The game has no night** (owner, 15 December: no night, no dusk, no lamp light pools), so there was nothing to look at after 19:00 and no lamp light was added.

**The ten worst things, worst first**
1. The rocky shore was a flat brown sheet, the marsh a lawn with a gravel strip, the beach bare clay.
2. Flower beds were green blocks with rows of orange cones, like flowerpots.
3. Trees had round doilies for leaves, some hanging in the air, and stood on cones; low over a park a spray became one leaf a metre long.
4. Park paths and courts were orange earth, the loudest thing in a park from the air.
5. Lawns were mint green felt.
6. Wedges of paving or open water showed between the shore's pieces.
7. A gravel strip and a second railing ran down the middle of the quay.
8. The railing was three boxes, 1,800 times over.
9. Noon rain read as nightfall, with puddles as black blobs even on pale stone.
10. Park lamps burned at noon, no park had a playground, and the churchyard had no graves.

| Before | After |
| --- | --- |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/square_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/square_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/park_walk_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/park_walk_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/battery_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/battery_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/beach_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/beach_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/beach_walk_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/beach_walk_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/quay_walk_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/quay_walk_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/rocks_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/rocks_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/marsh_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/marsh_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/great_city_park_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/great_city_park_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/great_city_walk_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/great_city_walk_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/last_light_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/last_light_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/rain_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/rain_after.jpg) |

New, with nothing before it: ![](broadway-and-wall/prototypes/street-block/shots/parks-shore-2026-12/churchyard_after.jpg)

**What changed**
- **Trees** (`street_kit.py grown_tree`, `foliage.gdshader`): sprays folded along their twigs, with a stem and leaves standing off it; a trunk that spreads into its roots; no twig far outside the crown. A bigger tree has more leaves, not bigger ones, and with distance leaves grow two and four cells wide, each spray at a distance of its own, so none turns into one ragged leaf. The wood has less than half its triangles, which paid for the whole round. The fir has a far copy of its own (Godot's simplifier had left it without a top).
- **Parks** (`park.gd`): hedge, bedding and lavender borders; pale stone-dust paths with ragged grass over their edges (`lawnedge`); courts with granite bands; mulch round every trunk; a two-bowl fountain; cast lamps, out by day; a playground (tower, slide, rope bridge, swings, springers) where a lawn has room between its walks; rows of stones in the churchyard. The generator's random numbers are untouched: no tree moved, those on a playground are left out.
- **The shore** (`streets.gd _shore_life`): boulders heaped at the waterline, beds of reeds, dune grass in drifts, wrack, driftwood, groynes, lifeguard chairs; weed below the tide line, ladders and ring buoys on the sea wall. The wedges between the shore's pieces are filled. The generator's walk along the water is two courses of granite in the paving, and the quay has one railing, at the water.
- **Rain**: a puddle shows the paving through it, darker, and the exposure is 1.8 times what it was in rain (`atmosphere.gd`).

**Cost.** Ultra, 1920 by 1080, 13:00, `frame-cost.gd`, picture and shadow together. **Counts from a machine without a graphics card, not frame rates.**

| View | Draw calls before | Now | Triangles before | Now |
| --- | ---: | ---: | ---: | ---: |
| Rookwich, the game's camera, 300 m | 2,820 | 2,764 | 14.8M | 12.3M |
| Rookwich, over the square, 45 m | 1,206 | 1,202 | 12.3M | 11.1M |
| Rookwich, over the battery park, 150 m | 1,786 | 1,765 | 10.9M | 9.8M |
| Rookwich, the beach, 120 m | 1,002 | 995 | 3.8M | 3.5M |
| Rookwich, the marsh, 260 m | 1,369 | 1,352 | 6.1M | 5.4M |
| Rookwich, skyline, 900 m | 3,698 | 3,664 | 7.5M | 7.1M |
| Great City, the game's camera, 450 m | 4,043 | 4,011 | 17.1M | 15.6M |
| Great City, over the park, 60 m | 1,436 | 1,414 | 10.8M | 10.1M |
| Great City, the beach, 260 m | 1,699 | 1,689 | 6.4M | 5.6M |
| Great City, the marsh, 120 m | 1,289 | 1,285 | 5.9M | 5.6M |
| Great City, the sea wall, 120 m | 1,291 | 1,282 | 4.6M | 4.2M |
| Great City, skyline, 1,400 m | 4,189 | 4,156 | 6.7M | 6.6M |

Texture memory is the same (821 MB), buffers 1 MB more at most. No lights were added. What paid: the lighter trees, near and far; no shadow past 190 m from railings, grass and beds; single small things not drawn past 900 m, where they are two or three pixels; the second railing on the quay.

Checked: the same town on 1, 2 and 4 cores (`city-hash.gd`, 16 lines, both towns), `check-lanes.py`, 7,816 garden checks, distant trees, park distances, no car on a median or plaza. A town goes up no slower (4.7 to 4.9 s against 5.3 to 5.7).

Colours were judged in Forward+: the OpenGL renderer hid that the lawn, the rocks and the reeds bleached in full sun.

**Left**
- Not measured: frame time on a graphics card. Not judged in motion: the reeds, the trees' change of leaves with distance.
- Rain is still sombre from the air; its sky and light were left alone.
- Where the promenade bends, its railing's sections overlap or leave gaps, as the generator places them.
- `check-grounds.gd` stops with a script error (`mode`) and hangs, on `main` too.

## The city by day · 27 December 2026

The picture as one thing: light, air, sky, water and ground, from the camera the game is played with. Rookwich (seed 12345, the small town) and Sedgwick Reach (seed 20261216, the Great City, Metropolis), Max, clear June, six views each (`tools/city-views.gd`): the skyline, a district, a street, the water's edge, a park, one's own building. By day only. Drawing only: no facade, window, rooftop, kit or design was touched, nor the engine.

Looked at beside daylight photographs of New York ([Midtown and downtown in haze](https://www.pexels.com/photo/aerial-view-of-new-york-city-skyline-on-a-sunny-day-34714158/), [towards the harbour](https://www.pexels.com/photo/aerial-photography-of-city-during-daytime-529621/), [the island from the bay](https://www.pexels.com/photo/aerial-footage-of-a-bay-and-cityscape-with-skyscrapers-11317194/), [the East River](https://www.pexels.com/photo/new-york-skyline-view-from-above-12171678/), [the Hudson piers](https://www.pexels.com/photo/stunning-aerial-view-of-manhattan-skyline-34642898/), [Brooklyn's roofs](https://www.pexels.com/photo/stunning-aerial-view-of-brooklyn-skyline-31955376/), [the park and its trees](https://www.pexels.com/photo/skyscrapers-over-trees-at-central-park-16535944/)).

**The five differences that cost most, worst first**
1. Flat light: a pale wall in shade was as bright as one in the sun, and the shade was one blue tone whichever way it faced.
2. No air: the last block of the town was as sharp and dark as the first.
3. A dead sea (one navy sheet) under a blank or smeared sky, and no cloud's shade on the town in any dry month.
4. Roads, yards, footways and empty lots all the same grey brown.
5. Mustard meadows and candy green trees; the park's pond white with surf.

**The cloud's pictures were not the release's.** On software Vulkan the city's reflection probe is left out, because it can turn the harbour black there. On a real card that probe covers the whole town, and its even ambient light replaces what the bounced light (SDFGI) works out. So Max, Extreme and Ultra paid for SDFGI (7 ms a frame at Ultra, 17 December) and, with the probe on in software, showed none of it at street or roof height, while cloud pictures at Max showed near black shade. Not yet confirmed on a card. `--reflection-probes` has the probe in software too. **Judge light at Max with it, or with SDFGI off.**

### Light and air
- **The shade has light of its own** (`atmosphere.gd _shade`): two lights without shadows, warm from the sunlit fronts across the street and cool from the open sky. SDFGI is off in every look. The sun is half as strong again against the fill, and the default hour is 16:30, not 15:30, for longer shadows.
- **Air**: the haze still starts 200 m past what one looks at, but builds within a few blocks of that, not two kilometres.
- **Clouds**: a dry month has cumulus with blue between, more of them in some months than in others, and their shade lies on the town.

### Water
- **The sun on the sea** (`water.gdshader`): at Max and up a wide sheet of light lies under the sun, as from an aeroplane, single flashes close by. How wide is worked out from Cox and Munk's measure of wave slopes (1954). The lower looks keep their narrow glint. The sea pales toward the horizon as the sky does.
- **Ponds** were white with foam: a pond lies inside the land of the shore map, so all of it counted as the wash at a wall.
- **High, Medium and Low** have the same balance of sun and fill as Max now, with the numbers they already had: no light or pass was added.
- **The Build desk's picture** takes the city's sun but has a fill of its own, and came out washed pale after the light above. It has its old brightness again.

Tried and dropped: lanes of wind hundreds of metres wide (they cannot be seen at playing size), a haze that starts nearer than 200 m past the focus (`check-lighting.gd` holds that ground clear, rightly), SDFGI with the city's probe out of its way (the avenues stayed far too dark at three times its strength and a brighter sky).

### Ground and greens
- **Streets** are darker and more even than the footways, so the plan of the town reads from the air. Paving, yards and quays are toned down to what they are in photographs beside a sunlit wall.
- **Empty lots** are gravel, old asphalt and weeds, not pale sheets. **Meadows** are grass, not mustard, and tree green is a little deeper.

| Before | After |
| --- | --- |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_skyline_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_skyline_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_district_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_district_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_park_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/great_city_park_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/opening_view_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/opening_view_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/skyline_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/skyline_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/district_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/district_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/square_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/square_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/waters_edge_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/waters_edge_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/sun_on_the_sea_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/sun_on_the_sea_after.jpg) |
| ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/sky_before.jpg) | ![](broadway-and-wall/prototypes/street-block/shots/city-by-day-2026-12/sky_after.jpg) |

**Cost**, Max, 1280 by 720, `city-views.gd`, picture and shadow together. **Counts from a machine without a graphics card, not frame rates.** Below Max nothing is added: the same passes, another hour, sky and haze.

| Rookwich | Draw calls before | Now | Triangles before | Now | Video memory before | Now |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Skyline, 900 m | 3,597 | 3,594 | 6.78M | 6.78M | 1,418 MB | 1,006 MB |
| District, 300 m | 2,312 | 2,286 | 10.31M | 10.15M | 1,610 MB | 1,212 MB |
| Over the square, 150 m | 2,210 | 2,232 | 12.55M | 12.28M | 1,666 MB | 1,261 MB |

The 400 MB went with SDFGI. Its passes go with it; two lights without shadows come.

The Great City's pictures are taken without the probe, which does not fit this machine's memory with that town, and its "before" with SDFGI off, which comes to the same light.

**Exposure in the cloud's pictures.** Godot's meter moves by its speed times a frame's seconds. A software frame takes 3 to 5, so the step overshot and exposure jumped between its two limits, 17% apart, by an even or odd count of frames: pictures at Max taken here before may be off by that much. `city-views.gd` ties the speed to the frame, and a view now comes out alike whatever was shot before it.

**Checked**: `check-lighting.gd` and the Build desk's checks; High and Low looked at too. January, late gold, morning, overcast, rain and snow were looked at while the light was tuned, not again at the end.

**Left**, what still looks wrong first
- The designed buildings' pale stone is close to white, so in shade it is still as bright as sunlit brick (facades: TODO.md).
- The sea from the height of the whole town has little on it: no boats under way, no wakes.
- From above, trees of one street are one size and colour.
- Not measured: frame time on a graphics card. Not judged in motion: the glitter, the clouds' shade as it drifts.

## Street fronts, window frames and roof metal on the older walls, 27 December 2026

What #1779 offered and the whole designs did not already bring, carried over by hand. An older wall at the Build desk takes fitted shopfronts (canvas awnings, metal canopy, bronze, steel), an entrance (glass canopy, stone surround, steel, stoop, portico) or loading docks, with its metal, stone or canvas; window frames in five colors; and five metals on a pitched roof. Whole designs, landmarks and the six rooftops are as they were. The choice rides at the end of `BuildingDesign.kit` (`src/godot/streetSky.ts`), unpriced, and only what suits the use, height and ground floor is offered or drawn.

- Two faults of the older roofs and bases went with it: gable and shed roofs had no end walls, so one saw through them, and columns or an arcade on a lot under 6 m wide left the building in the air.
- 468 older designs were drawn on both sides: the meshes are the same to the last number, but for the gables and sheds, which are closed.
- Six customized buildings in Rookwich (12345, natural, village; Compatibility, Medium, 1120 × 630): 2,884 draw calls close up on both sides, triangles 13,775,838 to 13,778,146; from the skyline 3,357 on both sides, 7,530,931 to 7,531,459.
- The concrete under the trim takes three quarters of the light from any color it is given, so chosen stone is drawn in `ceramic` and metal in `pier_metal`.
- Left out of #1779: its rooftops (the ones from #1871 stand), the new gambrel shape, crown footings, arcade arches and paver tones, which would have changed buildings already standing.
- Repeat with `tools/check-street-sky.gd` and `tools/desk-validation.mjs`.

## Glass by name, a Glass tab, and colors that stuck out, 31 December 2026

The owner asked for buildings that look better and a Glass tab with new glass designs, and sent a picture of a red brick tower with a mint green strip of bays: odd colors like that spoil a building.

- **Glass by name** (`mason/src/mats.rs`, `walls.gdshader hall_pane`). A material can now say its coating, what stands behind it and its metal: `Glass glass bronze office 5a4635`. Before, whole designs borrowed the glass of an older wall, so every design had the same two or three glasses, and the colored glass between two floors was plain paint. The pane now mirrors the sky in its coating's color, differs a little from the next one, and has a home, an office, a shop or a lobby behind it, laid out in metres. A test holds the names to `facades.gd GLAZING` and the shader.
- **The Glass tab** at the Build desk, between Modern and Historic. Glass bank, Green glass office, Rod screens, Garden spiral and Glass crown moved there, with the six older glass walls. Bronze frame, Copper blades, Rippled bays and Pinstripe tower stay in Modern: metal and stone carry them, not glass. "Best here" shows up to three of the tab.
- **Four new designs** from `mason/src/curtain.rs`, a shared curtain wall: Park Avenue glass (Lever House, 1952), Clear glass tower (7 World Trade Center, 2006), White frame apartments (165 Charles Street, 2006) and Bottle glass lofts (40 Bond Street, 2007). The town uses them from the years their models were built: `mason.gd USUAL`.
- **Colors that stuck out.** All 324 finishes of the 54 Modern and Historic designs were compared part by part with their own walls. In 33 designs, green, mint and blue bays, panels, frames and cornices that belonged to no part of the building are now bronze, iron, charcoal or its own stone. Copper green stays where a real roof or dome has it.
- Lobbies behind glass had one bright picture of a sunset on every wall. They now have timber or stone walls, and two of three a quiet canvas, no two alike.
- Triangles near, middle and far of a middling building: Park Avenue glass 7,170, 2,641 and 700; Clear glass tower 11,922, 4,138 and 1,026; White frame apartments 9,230, 3,271 and 878; Bottle glass lofts 10,519, 2,327 and 690.
- Judged in the city at Max on software Vulkan. Not judged: Ultra's reflections in motion, and frame time, on a graphics card.

## The other six glass designs, 31 December 2026

The Glass tab now has fifteen designs, ten of them new: five for offices and five for apartments, low to tall.

- Offices: **Grey glass office** (500 Park Avenue, 1960), **Marble-end slab** (the UN Secretariat, 1952) and **Vertical fin tower** (One Manhattan West, 2019). Apartments: **Bronze glass apartments** (Olympic Tower, 1975), **Blue glass apartments** (The Orion, 2006) and **Striped glass apartments** (One57, 2014).
- How they differ: flat glass, floor bands, solid marble ends, upright fins, bronze frames, balconies with a sliding door behind each, and stripes of three glasses. The apartments have a bar across every window and panes that open.
- The town: from the years their models were built, each at a small weight. Glass stays the exception among its new buildings.
- Triangles near, middle and far on lots of 9 to 60 m by 60 m, the mean of 60 each: 3,233 to 17,019, 857 to 5,941 and 514 to 2,079.

## The existing buildings: rooms behind the windows and the weakest 15, 31 December 2026

All 54 Modern and Historic designs were photographed in the city at three distances and scored from 1 to 10. Landmarks were left as they are, and every design keeps its name and key.

- **What was wrong with nearly all of them**: the panes borrowed the glass of an older wall, which shows a flat blue sheet, and shop windows were a plain lit color. Every design now names its glass (`Glass glass smoke office a39a8e`), so there is a room, a blind, a ceiling, goods on shelves or a lobby behind it. Front doors look into a lobby and no longer into a shop (`kit.rs ENTRY`).
- **The weakest 15** (scores before, 4.5 to 6): Steel panels, Folded window hotel, Postwar apartments, Granite stairs, White brick apartments, Concrete grid, Copper block, Granite piers, Glazed terracotta, Daylight factory, Deep precast, Banded granite, Rippled balconies, Brick infill, Brick warehouse.
- Windows sit deeper in the wall (White brick 0.18 to 0.30 m, Concrete grid 0.35 to 0.50, Brick infill 0.30 to 0.42). Ribs and piers stand further out. White brick has a pale stone belt over its base and a cornice; Brick infill a corbelled top and a pale course under each pair of floors; Granite piers a dark attic under a broad stone lid; Brick warehouse a stone coping.
- Six that read as nearly black from the play camera have lighter walls: Steel panels (paint now, no dark mirror), Granite stairs, Glazed terracotta, Banded granite, Folded window hotel and Daylight factory. Copper block lost its green sign band.
- Colors worn only far away were matched again to the new glass in every finish (`mason tones`).

## Ten more New York designs, 31 December 2026

The owner asked for more styles and variety, still New York. Five are in the Historic tab and five in Modern, each after a real building.

- Historic: **Cast-iron front** (72 to 76 Greene Street, 1873), **Printing house** (the Puck Building, 1886), **Victorian hotel** (Hotel Chelsea, 1884), **Setback loft building** (Garment Center Capitol, 1921) and **Tudor apartments** (Prospect Tower, Tudor City, 1927).
- Modern: **Limestone ribbons** (445 Park Avenue, 1947), **Granite and steel office** (the Ford Foundation, 1967), **Round bay tower** (The Corinthian, 1988), **Copper pyramid tower** (One Worldwide Plaza, 1989) and **New Art Deco tower** (Rose Hill, 2021).
- Every one is a solid block with a base, an even beat of windows and a top. Every panel, frame and awning is in a color of its own building. The town builds them too, from their real years, at small weights (`mason.gd USUAL`).
- The parts they share are new and in a file of their own, `mason/src/kit/more.rs`: folded and round bays, tall arches, columns, gables, battlements, chimneys, a hipped roof with dormers, iron balconies. No older design changed.
- From afar, brick between windows takes a color of its own (`WallF`, set with `mason tones`), so a tower keeps its color as the camera pulls back.
- Triangles near, middle and far: from 12,226, 4,818 and 770 (Printing house, 28 by 26 m, 9 floors) to 42,244, 5,898 and 2,724 (Round bay tower, 34 by 30 m, 30 floors). Copper pyramid tower at 40 floors has the heaviest middle, 12,672.
- Judged in the city at Max on software Vulkan. Not judged: Ultra's reflections in motion, and frame time, on a graphics card.

## Eight designs after recent New York towers, 31 December 2026

The owner asked for twenty towers proposed or built in New York over the last few years, to take ideas from. These are the eight that fit the game's streets: brick and stone, one solid block, nothing from Miami. All are in the Modern tab.

- Offices: **Woven brick office** (515 Seventh Avenue, proposed 2024) and **Tall stone grid** (415 Madison Avenue, proposed 2021).
- Apartments, some also hotels or offices: **Arched setback tower** (520 Fifth Avenue, 2026), **Brick arch apartments** (65 Franklin Street), **Fading brick lofts** (277 Canal Street), **Speckled brick tower** (175 East 82nd Street, due 2027), **Round-corner apartments** (Bronx Point) and **Deep frame apartments** (147-27 Archer Avenue, Queens).
- A reviewer who had not built them scored all eight. Two passed as they were (Fading brick lofts 8.3, Arched setback tower 7.6); the six under 7.5 were changed on each point raised, and not scored again.
- `cargo test` found a wall with nothing behind it on Arched setback tower: on a narrow lot, a strip of the lower wall rose past the end of the wall behind it. Such a strip now stops as low as the corner.
- The town builds them from 2010 to 2018 on, at small weights (`mason.gd USUAL`).
- Triangles near, middle and far on a usual lot: from 12,646, 3,756 and 1,122 (Deep frame, 16 floors) to 33,588, 8,638 and 1,928 (Arched setback, 36 floors). Large lots cost more: Arched setback reached 104,676 near on a random lot of up to 60 m.

## Old towers with real tops, and a skyline of many colors, 31 December 2026

The owner asked what makes the Manhattan map not feel like Manhattan. Three answers were fixed here, for every city: old towers ended in flat roofs, showy designs stood everywhere, and tall towers were too often red, orange or brown.

- **Tops.** Five new Historic designs, each after a real tower: **Stone pyramid tower** (14 Wall Street, 1912), **Temple top tower** (the Consolidated Edison tower, 1928), **Copper spire tower** (40 Wall Street, 1930), **Steeple hotel** (the Sherry-Netherland, 1927) and **Tank house apartments** (One Fifth Avenue, 1927). Each has a different top for each of its three shapes. **Stepped Art Deco** has a stepped lantern on Shoulders and a tank house on Wedding cake, from 16 floors up; Full block is as it was, and its orange brick is a quiet tan.
- **Repeats** (`mason.gd FEW`, `ALIKE`, `TOPPED`). Twelve showy designs stand twice in a town at most, the four grand old tops four times, always on the tallest buildings of the right use and years. The tall ones choose their looks first, from the top down. The same shape in another color now counts as a copy when it stands near.
- **Color** (`mason.gd TINT`, `MIX`, `SKY`). Tall towers were red, orange or brown too often. A first try took nearly all of it out, and the owner said the skyline "almost looks worse due to a lack of color". So every finish now says which of five colors it is, and from 12 floors up red, brown and grey come up less while buff, blue and green come up more: about a fifth of the tall towers are red or brown, a fifth buff, a tenth blue or green. Low blocks keep their red brick. Aged copper roofs are a clear green on fifteen designs, where they read as grey from afar.
- **One wall a front.** The owner pointed at Broadway corner's dark bronze bays and asked for every such strip of another color to go. Thirty-five designs had one in some shape or finish: bays, corners, stair towers, balcony stacks. All of them now wear the wall's own brick or stone, and relief and windows tell them apart. `mason strips` finds them, and the test `no_front_has_a_strip_of_another_colour` keeps them out.
- A reviewer who had not built the six towers scored them 7.0 to 8.2; each was then changed on the points raised, and not scored again.
- Measured on the Manhattan map, towers of 20 floors and more: red or brown 35% before, 23% now; buff 15%, now 20%; blue or green 3%, now 7%. Towers with a neighbor of the same shape within 250 m: 146 before, 54 now; in a generated Great City 28 before, 8 now.
- Looks only: no price, floor area, zoning or month changes. What a player picked stands as picked, and a campaign keeps the looks it was saved with (`user://looks`).
- Not judged: Ultra's reflections in motion, and frame time, on a graphics card.

## A building fills its whole lot, 31 December 2026

The owner put two lots together into an L and the building stood on half of it, with plants on the rest: "most build shapes do this". It was every design: each stood on the largest four-cornered plot of its lot and the leg became a garden.

- Each leg of an L, a T or a U is now built on (`mason/src/wing.rs`), as part of the same building: the same street level, walls and storeys, and one roof where both are flat and equally high. The leg ends where the main block steps back, so a tower keeps its top. Beside a landmark it stays low. An arm past the end of the main block, as on a U, is built against the leg that stands there.
- No design had to be drawn again: a leg comes from the design's own rules. What either part has inside the other is left out, and a plain wall closes the joint.
- It counts everywhere a building does: the frame while it goes up, the click on it, the gold line of a player's own, the garden and pavement round it, and competitors' buildings.
- A pointed corner, or two lots that only touch at a corner, is planted as before: a leg there would be a sliver.
- A design is now used where it covers 58% of a lot with its legs, its main block 45% (`mason.gd COVERED`, `MAIN`), so odd lots have more designs to choose from.
- `cargo test` stands every design on an L, a T, a U and a leaning L at two heights and looks for holes from four sides.
- Looks only: the floor area of a building on an odd lot was always counted for the whole lot.

## Landmarks with the right proportions, 31 December 2026

The owner: "most of the landmarks proportions on most sizes of blocks and stories high looks very off. They all need to be improved, or most of them." All eleven were drawn again, each with rules for its base, its shaft and its top on every lot and height it is offered at, and looked at on a sheet of lots from the smallest to the largest at four heights each.

- Each is one solid tower: a base over the whole plot, one shaft, one clear top that is sized by the shaft. Nothing is split, stacked or twinned any more. Names and keys are the same, so saved games keep theirs.
- What each is after now: **Limestone Spire** the Empire State Building, **Gilded Crown** the American Radiator Building, **Granite Steps** 30 Rockefeller Plaza, **Night Split** Citigroup Center, **Concrete Petals** the brick balcony towers of the 1960s, **Folding Lattice** the Hearst Tower, **Tapering Shards** One Vanderbilt, **Bronze Steps** 270 Park Avenue, **Gathered Columns** One Madison, **Stacked Houses** 56 Leonard Street, **Feathered Terracotta** 111 West 57th Street.
- Four finishes each, where most had one or two, and each a different color of wall. The first is what a tower saved without a finish wears.
- On an odd lot a landmark gets low wings of its own on the legs, three to sixteen floors.
- `mason.gd TOWERS`: Granite Steps belongs to 1928 to 1965 now. Tapering Shards goes to four floors for each metre of its narrow side, not six: thinner than that it read as a needle.
- A reviewer who had not drawn them scored each and named its faults; all were then changed once more.
- Looks only: no price, floor area, zoning or month changes.

## Buildings that take up their plot, 1 January 2027

The owner, with a lot from straight above: "fix buildings not taking up their entire (or as much as they can) plot of land particularly when the game starts." A town's plan drew each building on part of its lot (68 to 74% of the land), and a new building was drawn at the percent of the lot it is priced at, 70 or 80%, with a strip of plants all round.

- A building now stands on its whole lot (`src/godot/fillLots.ts`, on the way to Godot): 95 to 98% of the land in the two towns the check builds. The plan's own outline goes along as `was` and only chooses how the building looks, so no building changed its design, finish, roof or storeys: 732 of 732 on the test town.
- A new building fills its lot at the most its use may cover (70% for apartments, 80% for offices) and less in proportion where the player chose less. The percent is a rule of money and zoning and has not changed; the Build desk calls it the floorplate.
- What stays open: the garden behind a row house, a truck yard at a shed of one floor, the light court of a large apartment house, the car park of the planned shops, and corners too pointed for a wing.
- A landmark has low wings on what its shaft leaves free (`fit::tower` STRIP), and is no wider than its height carries (`mason.gd _as_high`). It takes its form by the ground the plan gave it and stands on all of its lot.
- `test/godot-fill.mjs` holds the share of the land covered, that every outline stays inside its lot, and that nothing priced moves.
- Looks only: no price, floor area, zoning or month changes.

## Ten more towers, each unlike the rest, 1 January 2027

The owner: "we could still use alot more variety of towers in all aspects." Eleven were drawn after New York buildings the game had nothing like, scored by a reviewer who had not drawn them, and changed on what it found. Ten went in.

| Design | After | Era | What is its own |
|---|---|---|---|
| Blue terracotta tower | McGraw-Hill Building, 1931 | Historic | level window bands in glazed tile, a ribbed fin on top |
| Colored terracotta lofts | Two Park Avenue, 1927 | Historic | a broad block with one band of colored tile at each step |
| Orange brick ziggurat | Barclay-Vesey Building, 1926 | Historic | upright brick piers, cut corners, low steps |
| Clock tower office | Metropolitan Life Tower, 1909 | Historic | four clocks under a steep roof |
| Copper dome tower | CitySpire, 1987 | Modern | an eight-sided shaft under a dome |
| Sweeping base office | W. R. Grace Building, 1974 | Modern | a front that curves out to the street |
| Split pediment tower | 550 Madison Avenue, 1984 | Modern | a gable with a round notch, a tall arched base |
| Slender brick tower | Carnegie Hall Tower, 1990 | Modern | level bands of stone, a wide metal cornice |
| Eight-sided slab | the former Pan Am Building, 1963 | Modern | a broad slab folded in at both ends |
| Steel Sunburst (landmark) | Chrysler Building, 1930 | Landmark | seven steel arches and a needle |

- Six finishes each and four for the landmark: green, blue, red, cream, black, tan and brown walls, so the skyline has real color.
- Left out: an oval tower after 885 Third Avenue. It read as a drum from the play camera and left the corners of its lot open.
- `mason.gd USUAL` gives each the years and heights of its own time; `FEW` holds the bold ones to two to four a town.
- Looks only: no price, floor area, zoning or month changes.

## The older landmarks leave the starting towns, 1 January 2027

The owner sent a picture of a stepped tower with blank walls and a dark hipped top, and asked what the "abomination" was. It was the Ziggurat, one of the older landmark forms (`src/godot/signature/`), which every big town began with. Three faults met in it:

- A town's landmark was drawn without its lot, so the full-height block it replaced counted as a neighbor standing against every step above the base, and the steps were bricked up as party walls. Every older landmark with steps had this.
- Nothing took a town's landmark down. Once the lot was cleared or built on, the old tower stayed. Clearing one in a test town showed it.
- `landmarks.gd` read a metal above 1 as a share of 255, so gold and steel came out black. Copper came out bright turquoise, because its color is a share of the trim's and was used as it stood.

Nine landmarks of a generated town were drawn as they were and again with the town's own pick for the lot (`mason.gd`). The town's pick looked better on all nine, so a town no longer begins with an older form and the code that placed them is gone. A player can still build them: their metals now have the colors they were given, and their steps have windows. The Ziggurat is retired, and a saved one is drawn as the Sunburst.

## The city by daylight, as a photograph has it, 1 January 2027

The owner: "Make the city in Broadway & Wall look like a photograph." The test: our picture beside a real daylight photo of New York from the same height and angle, and a fresh reviewer has to look twice. This is the first part, the light, the camera and the air. Windows, streets, roofs, walls, trees and water follow, each as a change of its own. Settings, **City look** has New and Before; how the new one is built: `PHOTO_LOOK.md` in street-block.

Ours were measured beside 38 photos from the air and 25 from the street, each with its lens, its place and the height of its sun worked out.

| What gave ours away, worst first | Now | From |
|---|---|---|
| One even shade in every street, a third to a half as bright as the sun | Every spot has its own: how much sky it sees and what the sunlit walls and paving round it hand on, in cells of air over the town, worked out on the card when the sun or a building changes | Max |
| No real darks, whites held back in grey, a bright picture whatever the light | The middle curve of 14 real cameras; an exposure that follows the light and opens in a street | Low |
| A sun and a sky set by eye: too warm, too much fill | Both as New York's weather stations measured them, by the sun's height, the month and the haze | Low |
| Haze that starts behind the town, thick and cream | Haze from the first metre, blue-grey, 40 to 80 km of sight | Low |
| Nothing but sea to the horizon | Low city across the water, suburbs among trees, hills | Low (the land), High (its houses) |
| Every window mirrored one picture of the town taken from above it | Each window mirrors its own street | Max |
| Only large things had a shadow from higher up | Cars, parapets, tanks and cornices keep theirs | Medium |

**How it was judged.** One sunlit wall against the same wall in shade is 4 to 23 times brighter on those photos; ours was 2 to 3 times. Asphalt in the sun reads .118 to .243 there, .017 to .060 in shade, with two and a half times as much blue as red. The new shade was held against those figures in the raw light, before the camera, at 430, 250, 120, 55 and 26 m.

Before and now, Ultra: `shots/daylight-2027-01/` in street-block. (The white lamp posts and hydrants in them are the picture tool's doing, mended since.)

**What it costs**, one neighborhood of the Great City (1,288 lots), 960 x 540, before and now:

| | From 450 m up: draw calls | triangles, millions | In a street: draw calls | triangles, millions | Video memory, MB |
|---|---|---|---|---|---|
| Low | 1,320 → 1,321 | 3.8 → 3.8 | 820 → 816 | 3.9 → 3.9 | 765 → 765 |
| Medium | 2,557 → 1,980 | 8.2 → 6.2 | 1,367 → 1,392 | 9.2 → 9.3 | 929 → 929 |
| High | 2,680 → 2,061 | 8.6 → 6.4 | 1,388 → 1,415 | 9.8 → 10.0 | 1,001 → 1,001 |
| Max | 2,738 → 2,094 | 9.8 → 7.1 | 1,390 → 1,424 | 9.9 → 10.3 | 1,164 → 1,162 |
| Extreme | 2,761 → 2,113 | 10.5 → 7.8 | 1,385 → 1,424 | 10.0 → 10.3 | 1,226 → 1,225 |
| Ultra | 2,788 → 2,131 | 11.2 → 8.5 | 1,391 → 1,425 | 10.0 → 10.4 | 1,312 → 1,311 |

- The sun's shadows pay for the rest. Four layers lay behind each other, reached twice as far down as anything can be seen and drew most towers two or three times. From above there is now one, on the whole of the map, that ends where the ground leaves the picture: as fine as they were where one looks, finer beyond. Near a street there are four as before, and each pixel reads one of them, not two.
- The light in the streets lives on the graphics card alone: 50 MB, worked out again within half a second of a change of sun or building, nothing in between. Advancing a month does not wait for it.
- Every surface reads that light twice. Counted by a real card's compiler (Mesa's, RX 7900 XTX) that is 0.03 to 0.08 ms at Ultra for a material that filled the whole picture.
- One haze pass over the finished picture replaces the fog volumes of Max and above.
- Low and Medium take what is free: the measured light, the camera, the haze in the engine's own fog (sea and far land write theirs by direction), the land across the water without houses.
- In the benchmark each part has its own off switch (`photolight`, `photoair`, `photoshore` and so on, `BENCH.md`); `photo` is all of it.

**Tried and left out**

- Lifting shade by a local tone map, as the photographs' own cameras partly do: halos round every tower. The light itself is held instead: a place that gets a tenth of an open place's light is drawn with three tenths of it.
- Keeping four shadow layers from above and cutting them closer: as sharp, and a fifth more to draw than the look before.
- Cells of 5 m for the light in the Great City, in place of 8: two and a half times the memory and the work, no closer to the traced light, and nobody can tell the pictures apart, not even in a passage 6 m wide between walls of 60 m.
- A warmer white balance down in the streets: too little to see.
- The engine's own ways to a bounced light (SDFGI, VoxelGI, baked lightmaps, a grid of probes): each needs static light, or redraws the town, or has been tried and dropped here (see above).
- Shadow maps of 16,384 (+403 MB) and ray traced sun shadows: the soft edge of a real shadow is wider than what they would sharpen.
- FSR 2 at native size as Ultra's finish: it waits for a benchmark run.

**Found on the way, for both looks**

- Setting a town's graphics threw away every shader the engine had compiled: `directional_soft_shadow_filter_set_quality` does that even for the value already set. It is now called only for a new one.
- A City look saved as Before reaches the first town before it is built.

**What still looks fake**: windows, roofs, roads, walls, trees and water are today's in this change. Each gets its own.

Looks only: no price, floor area, zoning, save or month changes. Not judged: frame rate, and Ultra in motion, on a graphics card.

## Streets as they are in New York, 1 January 2027

Second part of the photograph's look (City look, New). The owner had called the streets "boring: medians, lane markings, crosswalks, street furniture, variety". Measured beside photos of Herald Square, Chelsea, Madison Street and 34th Street.

- Every block of road is a sheet of its own with its own asphalt: fresh, patched or old, dug up along a pipe and closed again, sealed cracks, oil where cars wait, lanes polished by wheels, covers, valves, dirty gutters. One shader draws all of it (`street.gdshader`, `photo_streets.gd`). The see-through layer of wheel tracks is gone.
- Markings as the city paints them: a crosswalk at every junction that needs one (2,702 in the Great City, 380 before) with bars 0.33 m wide every 0.93 m, stop lines behind them, double yellow and broken lines, parking lines, tan corners, red bus lanes, green bike lanes, turn arrows, a hump here and there. Lines thinner than a pixel grow faint, they don't crawl.
- Sidewalks change every few metres: flags of three sizes, some poured again, bluestone, cellar doors, gratings, gum, jointed granite kerbs.
- Parked cars stand bumper to bumper in the colors New York's are (white, black, grey, silver, then blue and red), with cabs and white vans, never on a crosswalk. Moving cars stop at the painted stop lines. There are no more of those than before.

Before and now: `shots/daylight-2027-01/streets.jpg` in street-block.

**What it costs.** A sunlit road filling the picture at Ultra: 0.06 to 0.17 ms more, and 6.2 ms less where the wheel tracks lay. Parked cars 1.6 ms less. 1 to 2 MB of memory, nothing to download, 0.6 s more to build the Great City. Low and Medium read no more textures than before (73 at most, 74 before).

**Left out:** the asphalt photo with its cracks (the same crack every 4 m), small repairs on a grid (confetti), the engine's clear coat (an open sky mirrored in a deep street), trucks at the kerb (no light model for one yet), a more orange cab (photos as bright as ours show the same lemon yellow).

**Still fake:** four car models and no trucks, roads perfectly flat, large junctions a little empty, hard edges on puddles.

Looks only: no price, floor area, zoning, save or month changes.

## Roofs in the tones of New York's, 1 January 2027

Part of the photograph's look (City look, New). Roofs were one clean tan with a few beige, yellow, green and red ones. 132 sunlit roofs were measured in eight photos from the air: 39% white or pale grey, 22% black, 17% silver, 19% grey or gravel.

- Roofs come in that mix, in tones taken from those photos, chosen by a building's height and its own batch of paint. Each level can differ, and one large roof in three is laid in two halves.
- They are drawn as built: rolls of real width with lapped seams, patches with straight edges, lead round the drains, flashing along the parapet, joints between pavers, stones of 2 to 5 cm in gravel. Each detail fades to its mean before a pixel can no longer hold it.
- Gardens, lawns, decks, pools and terraces stay as they were.

Before and now: `shots/daylight-2027-01/roofs.jpg`.

**What it costs.** No textures, triangles, draw calls or memory. By a real card's compiler at most 0.56 ms at Ultra if roofs filled the picture. Low and Medium take the tones alone: 5 reads of noise fewer on the older roofs, some 50 steps of arithmetic more on the new ones.

**Left out:** sheets lined up with the map on round and L-shaped roofs (rays and odd angles; those stay plain), gravel as square tiles (a mosaic), a list of roof rectangles handed to the card (memory at every setting, and the corners' numbers give the same for nothing).

**Still fake:** few and simple boxes stand on the roofs, every roof is clean, and a parapet's inner face has the wall's color.

Looks only: no price, floor area, zoning, save or month changes.

## Windows that mirror their own street, 1 January 2027

Part of the photograph's look (City look, New). Glass gives ours away first: every pane was the same, and all of them mirrored one picture. Measured beside the MetLife tower on Bryant Park, 300 Madison, 1095 Sixth Avenue and Whitehall Street.

- From High up each pane mirrors the real town across the street: houses by their true outlines with windows and shades of their own, the sun and the shade on them, sky, clouds, lawns and trees. It looks along its own ray through the town's height map (`glass_look.gdshaderinc`).
- How much a pane gives back follows the physics of double glass: clear glass 11 parts in 100 straight on, tinted 6, coated towers 25, all more toward the edge. Each pane sits a fraction of a degree off true.
- Behind it hang shades, by room, tenant and floor (59% of New York's glass is covered), and dark rooms with a patch of sun by the window. Open windows are 6 to 10 parts in 100 as bright as their sunny wall, 12 to 16 before, 2 to 7 on photos.
- Low and Medium mirror sky over a made-up row of houses, without a texture read.
- The Build desk's glass mirrors sky over a pale ground. Its lower floors had been nearly black.

**What it costs.** Nothing to download, no memory, triangles or draw calls. By a real card's compiler the whole wall shader falls by a fifth at Low and Medium and a sixth from High up. A glass pixel reads 16 to 29 textures, 19 to 29 before; where a look brushes past a house up to 33.

**Left out:** the engine's own mirror with its dimming (a tenth of the light arrived; it is divided out now), fully sunlit rooms (windows too light), house outlines straight from the height map's slopes (ragged walls), cars in the mirrored street (noise), ray traced glass (possible from a script, but no stock way to denoise it; kept for later).

**Still fake:** green towers too bright and even from the air (their painted floors), mirrored streets without cars or people, at High all mirrored designs in one pale stone.

Looks only: no price, floor area, zoning, save or month changes.

## Water with the sky and the town in it, 1 January 2027

Part of the photograph's look (City look, New). The harbor was one turquoise sheet: blue over red read 2.5 to 8.6, on photos of the Hudson, the Harlem and the Upper Bay 0.6 to 1.9.

- Every spot has a slope, by the slopes measured at sea for a light breeze, and mirrors the sky in that direction. Looked down on, the water is olive to grey-brown; toward the horizon it takes the sky's color, with no line where sea and sky meet (`sea.gdshader`).
- From High up the card works the waves out, 60 times a second (`sea_waves.gd`). Waves too small for a pixel widen the glitter, they don't flicker or vanish.
- The town stands in the water as long warm and dark columns, also where it is outside the picture (High and up).
- Boats: an orange ferry, a tug with its barge, fast boats, sails, launches and a ship at anchor, at real sizes and speeds, with wakes (`boats.gd`). A town with land at its back has none.
- Ponds are still, olive, and freeze from their edges; from High up each mirrors the trees and houses on its own bank. Fountains are clear.

Before and now: `shots/daylight-2027-01/water.jpg`.

**What it costs.** By a real card's compiler the sea is a little cheaper than the old water at every setting. Waves and the town's outline: 6 MB and an estimated 0.05 to 0.2 ms at High and up, nothing below. Boats: 10 draw calls and 2,274 triangles at every setting. Saved from Max up: the harbor's reflection of the town from above is no longer drawn.

**Left out:** that reflection on the sea (greener, duller, towers smeared over all of it), screen-space reflections alone (nothing for a town outside the picture), threads of foam (dotted lines), boats going round in circles (over the far bank).

**Still fake:** boats are plain boxes from nearer than 100 m and the ferry never docks; all buildings in the water have one wall color; no whitecaps; at Low and Medium the town does not stand in the sea.

Looks only: no price, floor area, zoning, save or month changes.

## Trees, lawns and shrubs by daylight, 1 January 2027

Part of the photograph's look (City look, New). From above, crowns were pale, bluish green balls, all of one kind alike; on photos they are the darkest things in the city after its windows.

| | Before | New | Photos |
|---|---|---|---|
| Lit crowns from 430 m, lightness / green-red / yellow-blue | 55 / −20 / 27 | 43 / −24 / 30 | 40 to 43 / −23 / 31 |
| All of a crown, lightness | 42.5 | 30.6 | 25.5 |
| Specks under a pixel at 430 m | 5.5 | 3.9 | 3.2 |
| Lawn, lightness | 52 to 62 | 45 | 30 to 44 |
| Light left under bare trees in January | | 0.68 | 0.58 |

- A crown is a heap of boughs (`tree_form.gdshaderinc`): light and yellower where the sun gets in, dark and cool between and below, and leaves let light through. Each tree has its own width, height, lean, boughs and green.
- Trees past 450 m, which had no shadow at all, throw one as large and dark as the near ones do (`tree_shade.gdshader`, High and up).
- Lawns have patches, worn spots and, close up, blades. The blurred stripes are gone.
- Winter: a thin grey brown haze of twigs over dark limbs, and shadows that branch. In fall each tree turns in its own week.

Before and now: `shots/daylight-2027-01/park.jpg`.

**What it costs.** No download, no texture reads (lawns read 4 fewer). By a real card's compiler near leaves take 0.3% more per pixel, lawns 0.5%, far crowns 3.4%; each corner of a leaf 50% more, by estimate under 0.1 ms. 0.28 MB, and 64 bytes a tree for the far shadows.

**Left out:** full tufts of leaves (salt and pepper from above), far crowns with bulges (cut stones), far winter shadows from specks or a fine grid, bare crowns lit like leafy ones, near and far shadows overlapping where they change over.

**Still fake:** six tree models stand behind all the shapes; firs are spiky and hedges boxes; fine specks at 100 to 200 m; far trees a little too round; winter shadows lose their limbs at 450 m; November's gold is a little loud.

Looks only: no price, floor area, zoning, save or month changes.

## Walls by daylight, 1 January 2027

Part of the photograph's look (City look, New). Beside photos ours had too strong a red in brick, too yellow a stone, and brick that turned to streaks from 60 to 300 m.

- **Color.** Stone, terracotta, concrete and buff brick get back the blue their paints lacked: limestone goes from hue 95 to 84 (photos 82 to 85) and cream stays cream beside white. What a strong red has over a muted one is cut to four tenths: sunlit red brick from strength 35 to 27 (photos 25 to 33), as light as before.
- **Brick** in its real size, each with a tone of its own, one in twenty burnt darker, joints 4 mm deep and in shade. From afar a pixel takes the true mean of the bricks under it, so nothing streaks or crawls.
- **Cut stone** in blocks of 45 by 95 cm, each its own piece; polished granite has its grain; concrete and render have soft clouds and pits; painted iron is smooth and slightly uneven.
- Hedges and vines had been two to three times too light.
- No dirt, streaks or ageing. What a building's own condition adds to its walls stays, because it tells the player something.

**What it costs.** No textures, triangles, draw calls, memory or download. By a real card's compiler 0.05 to 0.1 ms at Ultra for a picture that is a quarter brick. Low and Medium: 8 to 125 steps more on a wall, out of some 19,000.

**Left out:** formwork and tie holes in concrete (the shader cannot tell it from trim), a random color for each building, deeper shade under cornices (not to be seen in the photos at hand), one brick a pixel from afar (diagonal streaks).

**Still fake:** large plain walls very even, edges of sills and courses perfectly sharp, bronze and painted metal at the sidewalk mirror nothing.

Looks only: no price, floor area, zoning, save or month changes.

## The city look after its readers and three fresh reviewers, 1 January 2027

**Readers** went through the code of every part, and a second one tried to refute each find. What held up is mended here:

- **Roof edges.** Every parapet had one pale coping, so from the air the town was drawn in white lines. Copings are now the wall's own stone, lead, bluestone or the roof's membrane, a few of each.
- **Glass.** Mirrored streets had bright slits at party walls, and a look could step over a low house. Each window of a design has shades of its own (they came out alike in every house of one design), shops have none.
- **Trees.** Bark is the kit's own material again, which turned it less blue and took a shader away. Trees in yards throw a far shadow too, crowns no longer stand in house walls, and the walker's camera goes round the larger ones.
- **Far shore.** Land over there without white specks, and towers with piers, bands, a base and a crown.
- **Camera.** In a street the sensitivity goes by the eye's height above it, and by the mean light of 17 photographs from the sidewalk.
- **Ponds** are round again, lawns and concrete calmer.
- The list of windows in the height map exists only where the glass shows it: 3.3 MB less on Low, on Medium and with Before.

**Three fresh reviewers** each got four pairs, ours beside a daylight photo from the same height and angle, unlabeled. All three picked the photo at first sight, in every pair. How much each thing gave away, all points together:

| Water | Roofs | Glass | Roof edges and trim | Empty lots | Trees | Shade and haze | Near shore | Far shore | Walls | Streets |
|---|---|---|---|---|---|---|---|---|---|---|
| 185 | 92 | 77 | 75 | 70 | 64 | 50 | 46 | 44 | 16 | 10 |

(About 70 of the water's points went to bare ground at the edge of a cropped town: the picture's fault, not the game's.) They found the asphalt in the shade, the step from sun to shade near the ground, the sharpness of edges, the cars, the tree shade on the roads, the depth of windows, the brick's color, the water tanks and the worn lane paint right. The next round takes the list from the top.

Looks only: no price, floor area, zoning, save or month changes.

## Haze, stone and shade after the three reviewers, 1 January 2027

Part of the photograph's look (City look, New). The reviewers named a veil over the nearest blocks, chalk white trim on every house and shade too light for its sun.

- **Haze** begins at the nearest ground in the picture, not at the lens, as a photographer sets the black by the blocks in front. The darkest twentieth of a strip of city, as a code of 255, beside six photos: from 0.9 to 1.6 km off ours was 13 too light and is 1 too light now; from 4 to 10 km it was 25 too light and is 16, inside what the photos differ among themselves. Low and Medium get the same from the engine's depth fog (`city_air.gd` CLEARED, `atmosphere.gd` `_look_fog`).
- **Stone and trim.** In eight photos 29 to 67% of all that is lit is tan or buff; ours was 5 to 17%, and 15 to 34% white. The paints keep their yellow now and get a little red, greys lean warm, and what gave back more than 16% of the light is brought together: limestone from 0.37 to 0.24, trim from 0.44 to 0.25, white paint from 0.80 to 0.45 (`wall_look.gdshaderinc` `wall_paint`). The step is the same for every hue, so the houses of one design stay a family. Brick and block in slate blue or green (57 of the library's 1,817 such paints) keep a third to two thirds of their hue; doors, canopies and painted trim keep all of it.
- **Brick, cut stone and plain stone** vary half as much again from patch to patch.
- **Shade from the air** (Max up) was lifted too far: the same wall stood 3.8 times as bright in the sun as in the shade, in the photos 4.4 to 23 times, in the middle 6.7. An open place now has the light it gets and only deep streets are lifted (`photo_look.gd` HOLD): 5.3 times. The darkest 1, 5 and 25% of the small town come to codes 9, 21 and 56; the middle of 11 photos has 10, 18 and 58.
- **Shade down in a street** was too dark and too blue: a photographer there opens for the shade and the camera's white balance follows. The lift goes to 1.9 as the eye comes down from 250 to 60 m (HOLD_NEAR), and red and blue are weighed 1.05 to 0.88 in the curve's own table (WARM). In the middle of 16 street photos the road lies at L* 65 and b* +3 in the sun, 20 and -5 in the shade. Ours had 70 and -2, 14 and -10; now 65 to 68 and +2 to +4, 20 to 22 and -4 to -6, from Medium to Extreme. Under cloud both go back: there is no shade to open for.
- **On foot and in a car** the light follows the eye's own height too: from a roof the town is seen in the light it has from the air, and nothing jumps when one gets on or off the ground.

**What it costs.** No textures, triangles, draw calls or memory; a few steps of arithmetic on a wall, at every setting. The balance is free: the picture goes through that table already.

**Left out:** thicker air (one reviewer's photo asked for it; in the middle of six, ours is already thicker than theirs), a warmer picture from the air (the photos there are as white as ours), high thin clouds (4 of 16 street photos have them, hardly one from the air), soot and streaks (the owner wants no ageing).

Looks only: no price, floor area, zoning, save or month changes.

## Cars with glass, leaves on planters, and people in their own clothes, 1 January 2027

Part of the photograph's look (City look, New). One reviewer wrote of the cars: "black lozenges without glass, roof or shine". Close up their windows were holes, the planters in front of the houses smooth lumps, and the crowd looked washed out.

- **Car glass** mirrors a twelfth of what it faces, more at a slant. Behind it stand the dashboard and the seats, black in most cars, grey or sand in some; half the cars have dark glass behind the front seats. In three daylight photos most panes give back 0.05 to 0.2 of what the road beside them does, and up to five times as much where they mirror the sky.
- **What a car mirrors** has a border: sky above the roofs, houses below them. How high the roofs stand on that side comes from the street light grid.
- **Panels** are swollen, not flat: the upper half of a flank looks up at the sky, the lower half at the road, and roof and bonnet are bent across.
- **Planters, hedges and small trees** of the building library have leaves with gaps between them, as bright on the whole as before (within 3% from any distance).
- **People.** The colors of their clothes were handed over as a screen shows them and taken for light, so a black shirt came out mid grey. They are converted now, and black cloth gives back two parts in a hundred.

**What it costs.** Nothing worth the name: by a real card's compiler 4 cycles on a car and 5 on a wall with leaves, out of 19,500. (The look before takes 22,800 for a car.) No new triangles, draws or textures.

**Left out:** real seats behind a real pane (a see-through pass over every car), and more black cars or moving cabs: the shares already match the photos.

**Still fake:** the bodies themselves. Within 15 m one sees smooth shells with few gaps and plain lamps.

Looks only: no price, floor area, zoning, save or month changes.

## Water that is a sea, 1 January 2027

Part of the photograph's look (City look, New). Three fresh judges gave the water the heaviest weight of all (185 points): ridges like corduroy, one blue at every distance, nothing mirrored.

| | Before this | Now | Photos |
|---|---|---|---|
| Strongest line against the rest, near | 112.9 | 42.3 | 17 to 34 |
| The same across the harbor | 255 | 36 | 17 to 34 |
| Color strength far, middle, near | 17, 15, 13 | 7, 6, 4 | 3, 0, 0 |
| Change between two frames | 0.41 | 0.24 | |

- From High up the card sums a random sea with a Fourier transform on two tiles (256 m of waves, 24 m of ripples, 130,000 waves each, a breeze of 4.5 m/s) in place of 110 trains of waves side by side. Waves too small for a pixel go into the roughness.
- The tone is fitted to six photos of known place, lens and sun: olive brown under the eye, grey to pale far out. The far bank's towers and the near shore's trees stand in it.
- Wakes are churned and break into lace, surf is white at the edge only, shadows on the water are soft and bent.

**What it costs.** `sea.gdshader` 20,659 to 20,712 cycles from High up (its own sums, without the engine's light: 3,935 to 4,044, and 3,741 to 3,451 on Low and Medium). 7.6 MB. No triangles.

**Left out:** ships' swell of 12 to 26 m (broad bands), a browner body (mustard under a June sun), puffs of wind from noise, lanes drawn by the wind, ripples ten times stronger in puffs.

**Still fake:** near water less brown than the Harlem River, far water a little dark (L* 58 for 71 to 80), rows of waves on Low and Medium.

Looks only: no price, floor area, zoning, save or month changes.

## The far bank and the town's own, 1 January 2027

Part of the photograph's look (City look, New). Across the water stood cubes that faded to navy at the foot, blank, behind one smeared brown band; the town's own edge was a clean tan ribbon with nine docks alike.

Before and now: `shots/daylight-2027-01/shore-2.jpg` in street-block.

- Each stretch of the far bank is a park, yards, a highway, rails, houses or wild ground, with trees, wharfs, barges and old posts. Towers come as slabs, crosses and stepped blocks with windows, balconies and lift houses, as light at the foot as at the top (20.3 and 20.3%, before 11.7 and 3.5, photo 13.5 and 12.9).
- `photo_shore.gd` lays the town's own shore anew from the map's lines: of 67 stretches round the small town 23 are sand, 21 brush, 10 rock, 9 wall with a yard, 4 reeds. Marsh with creeks and mud that ends at the streets, jetties as heaps of rock, docks that all differ. The ferry lies on the side away from the next dock, launches off the ground.
- Low, Medium and Before keep the shore and docks they had.

**What it costs.** Far houses are denser, so High draws them only within 1,350 m of the near bank (before 1,700): 11,470 boxes in the Great City for 12,225. Max 47,315 in the small town for 50,933, Extreme and Ultra 6 to 8% more. The near shore adds 60 to 120 calls and 40,000 to 180,000 triangles where it is in view, and 0.2 to 0.5 s once while the town loads; the first change to High or to New in a running game lays it in one frame of 0.3 to 0.66 s. `photo_shore.gdshader` takes 10,939 cycles where it covers a ground of 19,917.

**Left out:** the kit's piles for old docks, round marsh pools, lines of wrack, a marsh edge random every 3 m (a comb), crumbling the bank late in the shader (40,391 cycles), pale ocean sand.

**Still fake:** a beach of about even depth where the plan has one, the promenade's even lozenges.

Looks only: no price, floor area, zoning, save or month changes.

## Windows by floor and tenant, 1 January 2027

Part of the photograph's look (City look, New). Glass towers were powder blue punch cards, or chessboards of teal and brown.

Before and now, with the whole round: `shots/daylight-2027-01/district-2.jpg` in street-block.

- Shades go by floor and tenant: one floor in twelve shut nearly all along, half of them open, on the rest a quarter of the tenants at one height, three, five or eight panes in a row.
- Shades behind tinted glass keep a quarter of the tint. Strongly colored panes: powder blue tower 25.5 to 0.9%, green tower 17.8 to 0.0%.
- Far windows sit in their hole and mirror a plain street of 30 m houses, so patches run over several windows and floors. Windows in sunlit brick give back .031 to .037 of the light (before .023 to .127, photos .02 to .045). Shutters, sills, coolers and paired windows are the same near and far.
- Blue metal and enamel of the library's towers keep a third of their blue; teal, navy and glazed tile keep theirs.

**What it costs.** Nothing: walls 60,761 to 60,728 cycles from High up, and far windows skip a search of about 20 reads.

**Left out:** a grid of ceiling lights in far windows (too light), one mirrored house for a whole wall (every window the same), a stronger coat on mirror glass.

**Still fake:** mirror glass gives back .1 where photos show .16 to .25; the tallest tower is an even grid by design.

Looks only: no price, floor area, zoning, save or month changes.

## Trees of every age, 1 January 2027

Part of the photograph's look (City look, New). Crowns were blue green balls on sticks, all of one size; in fall they went acid yellow.

| | Before this | Now | Photos |
|---|---|---|---|
| Hue of 54 crowns | 119 | 87 | 83 |
| Green over red | 1.40 | 1.18 | 1.17 |
| Acid yellow in October, share of the picture | 0.67% | 0.003% | 0.007 to 0.10% |

- Sizes after New York's street tree count of 2015: one in twenty just planted, 15% young, the rest grown (0.36 to 1.18 of the kit's tree). A young one carries its crown over people's heads, as the city prunes it.
- A crown is a heap of boughs with an open outline and dark gaps, from the street to 1,500 m. In October one tree in three has turned; in winter a bare crown throws the shadow of its limbs. New leaves are pale in April, hardly in May.
- No leaf near the eye is longer than 12 cm: some stood in the air as large as plates.

**What it costs.** No triangle, call, texture or read. Leaves 16,713 to 16,754 cycles, far crowns 16,547 to 16,569 from High up and 19,863 to 16,352 on Low and Medium; the far shadows' hull 7,359 to 8,079, in the shadow pass only.

**Left out:** empty pits (cars would run into a trunk nobody sees), half of the trees turned in October, a fan of straight strokes as a bare tree's shadow, far crowns from smooth tufts (bunches of grapes).

**Still fake:** street trees in even rows, crowns that touch only in parks, no light through the nearest leaves; some designs bring yard trees of their own, with plain faces for leaves.

Looks only: no price, floor area, zoning, save or month changes.

## Roofs of tar, silver, gravel and white, 1 January 2027

Part of the photograph's look (City look, New). Roofs were trays of one flat gray with a pale rim.

| | Before this | Now | Photos |
|---|---|---|---|
| Perfectly even patches at 110 m | 33% | 2.2% | 2.9% |
| Spread within a plain patch at 110 m, levels | 1.8 | 3.6 | 4 to 11 |
| The same at 260 m | 3.2 | 5.2 | 4 to 11 |
| Bright rims in the designs' own paint, spots at 450 m | 30,295 | 10,595 | |
| The same at 894 m | 14,472 | 5,183 | |

- Tones from tar to white by the shares measured at 127 places on seven photos (`roof_look.gdshaderinc`). Sheets have laps and seams, silver has brush marks, gravel a grain; snow covers them like the rest.
- Copings are lead, zinc, bluestone or the wall's own stone. Old copper is a pale gray green, its cornices long sheets. Tanks have gray brown staves. No two skylights are alike.

**What it costs.** `mason.gdshader` 19,768 to 19,836 cycles, `roofs.gdshader` 19,813 to 19,867, no more reads, no triangles. Low and Medium: the tones alone.

**Left out:** boxes, ducts, coolers and vents painted on by the shader. They were built and measured well, and a reader took them apart: 64% ran into real machines, walls and edges, they vanished as one came closer, and they stood on roofs the player had left bare. Machines are laid by the building library. Also an instance uniform for each block's direction (the engine's limit of 4,096).

**Still fake:** skylights in ruled rows, silver roofs a little too neutral, middle grays far off.

Looks only: no price, floor area, zoning, save or month changes.

## Empty lots, yards and curbs in use, 1 January 2027

Part of the photograph's look (City look, New). Twenty vacant lots were one grey slab each, every yard a lawn with pavers, and half the curbs empty.

| Small town | Before this | Now | Photos |
|---|---|---|---|
| Lawns with pavers between houses | 1,911 | 158 | |
| Parked cars | 1,279 | about 3,900, 1,800 of them on lots | |
| Asphalt in the sun | 118 to 147 | 104 to 121 | 96 to 135 |
| Sidewalk in the sun | 178 to 198 | 137 to 175 | 103 to 211 |

- Empty lots: 83 car parks, 32 wild lots, 31 container yards, 28 cleared sites, 20 old building floors, 11 gardens, and meadow at the edge. They still read as empty lots.
- Cars at both curbs where a lane stays free: new rows keep 3.5 m from the line moving cars follow and 5 m from a hydrant. The number of moving cars stays as it was (small town 1,077 to 1,026, a part of the Great City 1,216 to 1,242).
- Junctions are one surface with the street; nets and barred corners; stop lines where cars stop; crosswalks where a street runs out on a wide place. Paint wears off stone by stone.
- What stands on the lots and on the new shore stops a walker and a driven car.

**What it costs.** By itself 16 to 22% more triangles from the air on High and Max in the small town, most of them cars on lots. The whole look with all its parts still draws less than the look before. Great City from 680 m up (`-13,-108,684,327,-0.593`, 640x360):

| Setting | Draw calls, before / now | Million triangles, before / now | Card memory, MB |
|---|---|---|---|
| Low | 3,277 / 3,087 | 7.16 / 7.32 | 1,070 / 1,069 |
| Medium | 5,804 / 5,205 | 14.79 / 12.93 | 1,268 / 1,267 |
| High | 5,573 / 4,910 | 19.17 / 16.76 | 1,441 / 1,454 |
| Max | 5,972 / 5,036 | 23.48 / 19.12 | 1,673 / 1,728 |
| Extreme | 6,008 / 5,075 | 24.64 / 20.36 | 1,746 / 1,794 |
| Ultra | 6,061 / 5,109 | 25.19 / 20.88 | 1,855 / 1,893 |

Off switch in the benchmark: `photolots`.

**Left out:** wide soft patches in car parks (cloud shadows), guide lines across the wide places, whole cars out to 175 m, four far copies a cell for cars on lots (330 calls, now one).

**Still fake:** every building stands alone with four finished fronts; church and park lawns are one even green; on some building sites trucks stand in parked cars.

Looks only: no price, floor area, zoning, save or month changes.

## Walls from the sidewalk, 1 January 2027

Part of the photograph's look (City look, New). From a street some 15 m up things on our walls looked made, each measured beside close photographs of New York fronts.

| | Before this | Now | Photos |
|---|---|---|---|
| Mortar against dark brick, how many times as light | 4.6 | 1.95 | 2.0 to 2.35 |
| Joints in a cornice, sill or coping | none in 60 m | every 1.4 m | every 1.2 to 1.5 m |
| Plain wall in the sun, change from pixel to pixel | 0.5% | 3 to 4% | 3.4% |

- **Bands in one piece.** Any band of smooth stone longer than 2 m has a joint every 1.4 m through all its mouldings, and each stone a tone of its own (4%). On the library's houses the shader works out a face's length and height by itself, so no model changes.
- **Mortar too pale.** On dark brick it was a white grid. It is held at 1.95 times the wall's own tone, and the most speckled brick speckles a little less.
- **Blotched brick on the older facades** (about 30% of the houses): a photographed brick that came round again every 2 m, with green in its joints. Their brick is laid by the library's rule now, in its real size.
- **Concrete, render and smooth stone** have a fine grain as small as the picture can hold, out to some 130 m. No stains.
- The very reddest bricks are calmed to what 43 photos of brick fronts have. Copper on cornices is streaked sheet.

**What it costs.** `mason.gdshader` 19,768 to 19,836 cycles together with the roofs, `walls.gdshader` 60,781 to 60,885 together with the windows, `kit.gdshader` 19,440 to 19,515. The bands first took 12% on the library's walls: they shared two slopes with the roofs far off in the program, and the card had to keep them in hand all the way. They take slopes of their own now. In Before too, a balcony's side wall is drawn in by 3 cm (`world.gd` `_slimmed`), where two faces lay in one plane and flickered.

**Left out:** soot, streaks and stains (the owner wants no ageing), chipped edges.

**Still fake:** window frames stand a little proud of the stone on some ground floors, flower boxes are flat planks.

Looks only: no price, floor area, zoning, save or month changes.

## Cars with real bodies, 1 January 2027

Three fresh judges at street level named the cars first: smooth shells without gaps, plain lamps, light under the floor.

| | Before this | Now |
|---|---|---|
| Triangles of a car close by | 8,916 to 10,184 | 4,485 to 4,780 |
| The same from 45 m on | about 3,850 | 1,704 to 2,026 |
| `cars.bin` | 14.1 MB | 9.2 MB |

- `blender/car_body.py` builds sedan, hatchback, SUV, van and cab as one smooth skin with arches, lamps, glass, grille, plates and door gaps cut in. Seats show through the glass, wheels have 22 sides and come in five designs, cabs carry TAXI, a medallion number and a lit sign. Box truck, bus and mixer are reworked (`truck_body.py`).
- Every car has a dark floor. Under each one in the photos lies a strip of codes 3 to 17.
- **From Max up paint and glass mirror a street with edges** (`life_vehicle.gdshaderinc` `car_mirror`): two rows of houses in lots of 7.5 m, with windows, shops and the sun on them, as high as the light from that side says. They run over a car as it drives. Before, a black car was one soft gray.
- No two cars of one paint are parked nose to tail.
- **`tools/check-shaders-built.gd`** builds every shader as a card does, in under a minute, and the release runs it. The mirror's variable had the name of a uniform of the driven car's shader: Godot's own check reads past that, and the game goes down with such a shader.
- Length, width, driving and everything a car bumps into are the same. Before has the same bodies with its own paint.

**What it costs.** `life_car.gdshader` 19,541 to 19,688 cycles, `life_flow.gdshader` 19,470 to 19,615. With Before moving cars take 20,742 to 22,777, a register step. The Blender step of a build takes 80 s (12).

**Left out:** a second coat by the engine (it would mirror the whole open sky in every street), the models of before for Before (both sets in memory).

**Still fake:** within 4 m mirrors are many-sided and seats flat; the mirrored houses are not the ones that stand there.

Looks only: no price, floor area, zoning, save or month changes.

## Streets exposed for the sun, 1 January 2027

Part of the photograph's look (City look, New). Three fresh judges put our streets beside photos of New York and told them apart partly by the light: road in the shade as light as another city's in the sun, a pale sky, one blue for all shade. What the road, the sky and the walls give in photos with a known sun now says how far the lens opens.

Before this and now: `shots/daylight-2027-01/streets-2.jpg` in street-block. (The second street in a cut of the town, so a few houses differ.)

| Street level | Before this | Now | Photos |
|---|---|---|---|
| Asphalt in the sun, codes of 255 | 158 to 190 | 116 to 169 | 119 to 168 |
| Asphalt in the shade | 41 to 78 | 27 to 56 | 29 to 68 |
| Sun against shade on the screen | 5 to 12 times | 8 to 17 times | 7 to 26 times |
| Sky 14 to 20 degrees up, blue against red | 2.0 to 3.1 | 3.8 to 5.3 | 3.6 to 5.0 (middle) |
| A wall's blue in the shade against its own in the sun | 1.3 to 2.0 times | 1.2 to 1.7 times | 1.1 to 1.9 times |

- `atmosphere.gd` `_open_up`: near the ground the meter aims a fifth lower than from the air and opens by at most 1.3 stops (2.4). Shade there is lifted by 1.5 (1.9).
- **High and below have no meter.** They open by 1.3 stops times the share of sky the houses hide, and only while the eye is below the roofs: above them a narrow street burnt the sunny roofs out.
- **The sky one looks at** (`sky.gdshader` `sky_drawn`) is as deep a blue as cameras draw it, in every month. Measured in 23 clear photos from streets and from the air. Its light, the mirrors in glass and water, haze, cloud and the glow round a low sun are untouched.
- **Shade on a wall** keeps one color from face to face (`city_light.gdshaderinc` `city_even`). A limestone front was slate blue and the sides of its piers warm gray, with a ruled line between them. Level ground keeps the sky's blue.
- **Seen toward the sun** a town shows its shaded sides, and was blue: 1.12 to 1.22 times as much blue as red in the middle tones, where ten photos have 1.01. The white balance leans that way now as it does in a street, by up to a fifth more (`TOWARD`). With the sun behind, nothing changes.

**What it costs.** Nothing: the same shaders within 20 cycles of 20,000.

**Left out:** a darker road under a brighter camera (asphalt is right as it is), the photos' full blue (three times ours over the green: it looked painted), a warmer balance from the air in every direction.

**Still fake:** streets are narrower than most photographed ones, so less sun and sky come in.

Looks only: no price, floor area, zoning, save or month changes.

## Seven unitized curtain walls, visual approval pending

Branch `design/architectural-glass`, based on `9a4c3b39c`. The two commits since the first control at `14dc87537` did not touch the renderer or its input. Pictures and the capture scripts travel in the separate Glass-Review bundle, outside the repository. Open its `index.html` and use Compare → Existing glass, then In the city → Guide. The bundle includes the original PNGs and the research notes.

The first review covered the 15 glass designs and the earlier wall variants. At desk size a bright band repeated every floor could swamp the mullions. The strongest earlier designs had a legible change of volume, especially Garden spiral and Glass crown. The revisions removed the extra door on the curve of Radius, thinned its silver bands, stepped the graphite ribs above their screen, opened the planted terrace guards and gave each fold two faces of unequal width. The setback check on a 51 × 15.6 m plan caught opposite folds crossing on the last of five tiers. A reduced recess and shallower folds keep the upper plate open. Repeated short runs of bronze and graphite piers now use rectangular sections.

The seven designs share the wall material and the existing paint batches. Their own flag selects filtered seals, a recessed panel, a room behind each vision opening and grouped light at dusk. Painted sections opt in to sRGB output on Compatibility. The sky shader reads the pass flag inside `sky()` so a Compatibility driver can compile the helper. That correction is common to both controls. See `broadway-and-wall/mason/README.md` for the Blender source and the new palette options.

**Control.** Generate Sedgwick Reach with `bash tools/payload.sh 20261216 classic city metropolis`, SHA-256 `d6c73cfe4f9d42b4ccfbbda063ba194f8c54634dd7c48c3979dcc70903df0f4d`. Godot 4.8 Compatibility, Max, 1220 × 1080, September fair 17:39, traffic and flow hidden, names off, eye and target `-320,165,152,-51.784,-79.707,88`. The [control](/workspace/Glass-Review/Evidence/Control.png) and [unstaged candidate](/workspace/Glass-Review/Evidence/Unstaged.png) in the review workspace were byte-identical. Both reported 4,609 calls, 4,638 objects, 19,295,913 primitives, 316 MB static and 1,001 MB video memory. The [district](/workspace/Glass-Review/City-guide.png) uses the same payload plus seven explicit redevelopment items. At 1632 × 1104 with the camera in `Evidence/views`, it reported 3,345 calls and 11,492,632 primitives. Compare only like views.

**Geometry.** With 22 floors, a 38 × 30 m site, first shape, first finish, lobby and no rooftop equipment, the mean near, middle and far triangle counts were 6,882, 1,967 and 659. The seven older designs on the comparison sheet averaged 11,452, 4,200 and 1,171 in the same test. Terraces cost most up close. Their 14,988 triangles fell to 824 at distance. The new glass fits on one shared surface per family. The paint table holds 94 rows of 128.

**Open checks.** Forward+ and Compatibility ran in software. Compare the early fall light on the folded wall and the narrow fins on a Windows GPU with temporal AA in motion. The eight-frame Forward+ sweeps show some shimmer. Dark images use a studio light test beyond the playable hours. The automatic mid-century service tower made a nine-floor terrace block too tall for the preview guard. Keeping the modern roof on low terrace blocks fixed it. The old `screen` and `screen#graphite` aliases still exceed the guard with the original automatic roof. The graphics script invokes the car probe without its required city argument, so run the camera and relevant checks separately until that runner is updated. No simulation or save schema changes.
