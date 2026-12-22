# Broadway & Wall graphics review

The lead owns the visual direction, facade design, Blender integration, final Godot comparison and release decision. Start each authorized graphics session by reading the last review, checking current main and reproducing the most visible open defect. Assign a single measurable outcome to each relevant specialist when delegation is authorized. Leave unrelated specialists idle. One writer per file at a time. Use separate patches for shared shaders and world.gd, with the lead integrating them sequentially. Carry the highest-impact unresolved issue into the next review, and keep the owner's gameplay camera in the comparison.

| Specialist | Responsibility | Evidence |
| --- | --- | --- |
| Materials and architecture | NYC photo references, Blender modules, masonry, windows and roof detail | Reference notes, source, exported mesh and game close-up |
| Glass | Glazing, reflections, interiors, day and night response | Matching oblique views in sun and shade |
| Distance | Silhouettes, facade identity and smooth detail transitions | Same subject near, at 150 m, 300 m and 600 m |
| AA and lighting integration | Shimmer, exposure, motion stability, coordination with atmosphere work | Short camera movement and stills with identical lighting |
| GPU performance | Draw calls, memory, frame time, quality scaling | Comparable counters and hardware benchmark when available |
| Independent visual QA | Review the integrated build and flag regressions without editing the candidate | Reproduction, severity, screenshots, accept or revise |

## Each round
1. Choose one visible problem. Record the seed, payload hash, camera, renderer, preset, weather and time. Capture a baseline before editing. Keep the camera fixed during comparisons.
2. Run the affected checks after each change. After integration run the review script again with the same payload and a new output directory. Compare the images side by side at normal gameplay size first. Look for repeated silhouettes, lost details, clipping, aliasing and material seams. Inspect the close view second. Add targeted captures for the specialist's evidence.
3. Reject changes with broken checks, unexplained cost increases or no clear visual gain. Keep simulation, zoning, player choices and financial outcomes unchanged. Software rendering provides workload counters only. Use BENCH.md in street-block for Windows GPU evidence. Flag missing Forward+ or motion verification explicitly.
4. Record before/after links, render counters, unresolved defects and the next priority below. Report real game images to the owner. Follow AGENTS.md for PRs and merge authorization. Stop after merging.

## Reproduction
From broadway-and-wall/prototypes/street-block on Linux, use an imported Godot 4.8 development project pointing to the checkout, Xvfb and the same saved Rookwich seed 12345 payload on both sides.

    tools/graphics-review.sh PROJECT PAYLOAD NEW_OUTPUT_DIRECTORY

The district and courtyard views are calibrated to that map. The report captures revision, dirty files, payload checksum, tests, cameras and geometry counters. Keep PNGs and logs outside the repo. Runs are on demand.

## Priorities
1. Compare the repeated low-rise apartment slabs in Rookwich. Check lift enclosures, balcony guards, intersections with roof props and identical spacing across adjacent buildings.
2. Check whether generated buildings preserve the Blender-authored identities of the Build desk previews across distances. Test a second city before generalizing.
3. Inspect glass under changing sky and at night, then test moving railings and thin mullions in Forward+.

## Keep the review efficient
- Start from one visible defect and state the expected difference. Reuse unchanged captures by project revision, payload hash and settings.
- Assign only relevant specialists. Ask for a short conclusion, evidence path, risk and next decision. Keep long logs in files and inspect failures first.
- Check mesh bounds, shader loading, camera metadata and geometry counters before spending a full render. Serialize full city renders on software machines.
- Compare small matched views first. Inspect native resolution for fine features, shimmer or artifacts. Keep a control and one candidate per hypothesis.
- Pause changes whose benefit cannot be demonstrated here. Separate hardware-only work from software checks. Record rejected attempts to prevent repeated tuning.

## Real high-rise test
With the app dependencies installed, use the unmodified Sedgwick Reach generator for aerial and approach comparisons. Run from street-block. Use a new output directory for each revision.

    bash tools/payload.sh 20261216 classic city metropolis /tmp/sedgwick.json
    tools/graphics-review.sh PROJECT /tmp/sedgwick.json NEW_OUTPUT_DIRECTORY metropolis
    python3 tools/compare-graphics.py OLD_OUTPUT_DIRECTORY NEW_OUTPUT_DIRECTORY

The seed produced 13 properties taller than 80 m within 150 m of the camera target during development. Treat any staged tower scene separately. Fixed shots disable labels and moving traffic and use Compatibility, fair September weather, and max graphics. Check moving views and Forward+ separately.

For a Forward+ High check, prefix the capture command with `REVIEW_RENDERER=forward_plus`. It allows ten frames for temporal history. Compare identical renderer profiles only. If Pillow is installed, the comparison also counts pixels whose brightest RGB channel is below 5/255. This is a daylight diagnostic only. Inspect the affected geometry before attributing changes to a shader. Dark interiors, deep shadows and intentional silhouettes are valid.

Past rounds, with their pictures and counters: `GRAPHICS_HISTORY.md` (read the newest, search the rest). Record new rounds there.
