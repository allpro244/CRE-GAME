# Dense skyline stress fixture

This is a **staged** Rookwich city, separate from the unmodified Sedgwick Reach
gameplay benchmark in the repository's GRAPHICS.md. Use it to compare facade
legibility, roof silhouettes and graphics workload in a dense office district.
It bypasses simulation and zoning. Use a real city to evaluate what players
normally see.

Run from `broadway-and-wall/prototypes/street-block` with the app dependencies
installed. The fixture was verified with CPython 3.12 and the Linux wheels below.
Only payload generation needs Python geometry libraries.

```bash
work=$(mktemp -d)
python3 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install shapely==2.2.0 numpy==2.3.5
bash tools/payload.sh 12345 natural city village "$work/rookwich.json"
"$work/venv/bin/python" tools/stage-skyline.py "$work/rookwich.json" "$work/staged.json"
```

Keep both JSON files outside the checkout. The generator uses layout seed 571,
joins 337 original lots into 105 sites and inserts 191 volumes with one roof per
tower. It retains 753 original volumes, clears the Bell Alley sightline at lot
1000260003 and removes labels. The 2026 offices range from 9 to 81 floors,
including 69 towers of at least 20 floors. Godot selects facades through its
ordinary static building path. There are no Build desk overrides.

The SHA-256 of the 944-volume output must be
`1e850815511ecae6d40e8c43f534de40aa81590d7afe4510f61f1c8fe454f327`.
The generator rejects layout drift and existing output files. If the checksum
changes, check the source payload and pinned libraries before replacing a baseline.
The original source payload hash was
`6e391baf58151d8b776a19dc349fb60a2c480f526324fa497130d8a6b08aeab2`.

## Matched review

Set PROJECT to an imported Godot 4.8 development project. Run once per revision,
changing the output directory each time and reusing the same staged payload.

```bash
tools/graphics-review.sh "$PROJECT" "$work/staged.json" "$work/before" staged
# After applying the candidate to the project
tools/graphics-review.sh "$PROJECT" "$work/staged.json" "$work/after" staged
python3 tools/compare-graphics.py "$work/before" "$work/after"
```

The staged profile captures 1280 × 800 frames with fair September weather
and `--time=17.65`. The skyline camera uses `--eye=-320,390,205,0,0,132`.
The approach uses `--eye=-320,390,80,0,0,132`. Compare the same renderer,
resolution, graphics preset and frame count on both sides. Software GPU counters describe workload only.

## Motion and recovery

Use the same staged payload in a shell development project without WebView.
Run on a desktop with a working Forward+ renderer. On a Linux worker without
a display, prepend `xvfb-run -a` to Godot. Pick a new output directory per run.

```bash
LIFE_HIDE=traffic,flow godot --path "$PROJECT" --script "$PWD/tools/skyline-pan.gd" \
  --rendering-method forward_plus --audio-driver Dummy --resolution 1280x800 --fixed-fps 60 -- \
  --shot-pan="$work/pan" --pan-city="$work/staged.json" --graphics=high \
  --month=9 --time=17.65 --weather=fair --no-fit
python3 tools/compare-pan.py "$work/pan"
```

The fixed timestep controls animation. It does not measure frame rate. The
diagnostic needs Pillow 9.1 or newer. Inspect frames 006 through 011 at native
resolution. These share a pose, starting with the last moving frame. Look for
double edges on bright fins, delayed changes at the horizon and loss of window
contrast. Compare the same preset, weather, yaw and field of view between
revisions. A nonzero difference can also result from changing reflections or
exposure. The last frame is a reference, with no guarantee of full recovery.

### Photo frame lenses

Press P in the city. In Godot's overhead view, the button next to the exit hint switches between the standard 72° horizontal field of view and 38° for distant skylines. Pull the camera back to frame a wider district with the longer lens. Switching lenses does not move the camera. Leaving Photo frame restores the previous field of view.

For repeatable skyline captures, include these messages in the array passed to `--msgs` before `--eye`.

```json
[{"t":"names","on":false},{"t":"photo","on":true},{"t":"photoLens","tele":true}]
```

For the staged district with September fair weather at 18.15, compare `--eye=-690,730,84,0,0,130` at 38° with `--eye=-336,356,108,0,0,130` at 72°. This pair compares composition at similar subject scale. For material regressions keep both the lens and the eye identical.
