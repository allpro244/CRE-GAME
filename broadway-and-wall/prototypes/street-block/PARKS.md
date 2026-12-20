# Parks at gameplay distance

## What the generator supplies

In src/citygen/citygen.mjs the reserved polygon protects the lot frontage. Its inset green gets a walk 6 m inside the edge. Cemeteries get a chapel and a 14 × 11 m planting grid, batteries a mast, markets six sheds, and ordinary parks a loop with spokes from the first four vertices. The town places civic landmarks afterwards. Water and roads can split the walks. Park paths also carry the waterfront promenade, and tree and bench points include sites outside parks.

## Implementation plan

1. Keep that geometry and the simulation random streams intact. Carry the park flavour through src/godot/cityPayload.ts. Work in payload metres after buildings are known.
2. For spacious, unobstructed greens, fit an inset circuit, four street approaches, a paved central court wide enough for the existing landmark, and a fountain where clear. Keep the original design for sites that cannot fit safely.
3. Preserve long lawn views. Group mature broadleaves and evergreen plantings around the circuit, edge the court with curved planted beds, then place seating and lights. Batch the new Blender parts through the street kit.
4. Check clearance, deterministic output, fallback and variation with headless fixtures. Compare matched January views in Rookwich, inspect another park and check summer. Review geometry counts separately from Windows performance.

## Verification and next pass

Run tools/payload.sh with the seeds below, then pass their JSON paths after the double dash to tools/check-gardens.gd in a Godot development project. Rebuild blender/street_kit.py and import the project for pictures. The Windows release runs the kit script automatically.

The fixture and five natural street village payloads passed 12,769 checks. Rookwich (city 12345) fit 11/11 parks. Harbour seeds 1, 3252, 42 and 4604 fit 10/11, 6/10, 6/6 and 4/5 respectively. Narrow, very small, irregular and stream-crossed sites can retain generator paths and planting. On sites with one pond, four approaches meet an offset shoreline path where both circuits have clearance. Retain existing planting and walks if the banks pinch, a stream crosses, or buildings prevent a safe shoreline layout. The next pass should connect gates to nearby crossings. Current gates use the park axes. The pedestrian route network is unchanged.

The controls and candidates used the same payload including the additional flavour field, which the old renderer ignores. The TypeScript build, park-clearance.mjs and Godot grounds, distant tree, park distance and garden checks passed. See GRAPHICS.md for camera settings and caveats.
