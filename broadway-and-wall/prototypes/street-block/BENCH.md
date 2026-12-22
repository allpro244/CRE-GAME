# The PC benchmark

Choose **Extract All** on the Windows ZIP, then double-click **Benchmark.cmd** in the extracted folder.
This launches the native graphics test on Great City / Metropolis. Allow 10–15 minutes.
Keep the game in front. Return the resulting `bench-<date>.zip`, even for an interrupted run.

Each of six presets runs a 16-second pan, 12-second zoom, 15-second orbit and 30-second low flight.
Twelve short repeats bracket individual effects with the full picture. These measure activity on High,
then shadows and SDFGI at street level and buildings, streets and shadows from above on Ultra.
The page stops scheduling passes at 13.5 minutes and the launcher stops the game at 15 minutes.
Startup, system sampling and ZIP packaging can vary. Economic checkpoints and hero runs are excluded.

**Always the same city** (owner, 2026-12-21): Great City / Metropolis, map seed 20261216, economy seed 777. Keep all
four in every mode, or results stop being comparable. The full set's small-town baseline is the one exception.

## Short test

Double-click **Short.cmd** for a first look. It flies the four camera passes at High and Ultra, then in a second
game times three months and a year. Each game closes once those are saved, 8 minutes at most. It leaves out the
other qualities, the panels, Skip, later years and the cost of each effect.

## Click test

Double-click **Clicks.cmd** and leave the mouse and keyboard alone: the test moves the mouse and clicks for real.
It opens every desk, switches the tabs, closes the desks and picks buildings in the city, at High, Ultra and Low,
then again while a year runs. Each click is timed from the mouse button to the first change on the page and to the
finished screen. The frame rate is the player's own (v-sync and the usual cap stay on). It clicks only while the game
is in front. About 5 minutes, 12 at most. Times stop at the page's own frame, just before Windows shows it.

## Game speed

Double-click **Speed.cmd** in the same folder. It skips the camera passes and times months, a year, a skip and
the panels at two points, in year 1 and about year 5, with memory sampled throughout. About 15 minutes, 30 at most.

## Extended tests

The game benchmarks itself on a real PC and writes everything a developer needs to find lag into one zip:
start-up, frame rate under every camera move at every graphics quality, what each system costs (each one
switched off in turn), hero mode, months/years/skips with Rust on and off, panel open times early and late, the
page→Godot messages, and memory, CPU and GPU use from Windows.

## Running it (Windows)

1. Get the Windows build (`BroadwayAndWall-windows.zip`) and unzip it.
2. The build includes `bench.ps1` beside `GodotPanelsTest.exe`.
3. Open PowerShell in that folder and run one of these:

   ```
   powershell -ExecutionPolicy Bypass -File .\bench.ps1 -Quick
   powershell -ExecutionPolicy Bypass -File .\bench.ps1
   ```

   `-Quick` takes about 30-40 minutes: two qualities, years 1 and 10. Without it, the full set takes about
   2-3 hours: all six qualities, 30 s camera passes, and years 1, 10 and 20. Add `-Only rust`, `-Only ts` or
   `-Only baseline` to run just one of the three games.
4. Leave the PC alone until it prints `DONE`. Keep the mouse off the game and run nothing heavy alongside it.
   Each game closes itself when its run ends.
5. Send back `bench-<date>.zip`.

One run by hand, without the script (no Windows memory, CPU or GPU readings):

```
.\GodotPanelsTest.exe -- --pcbench --pcbench-size=giant --pcbench-dev=metropolis --pcbench-cam=quick > run.log 2>&1
```

Flags (all after `--`):

| flag | default | what it sets |
|---|---|---|
| `--pcbench` | | turns the benchmark on |
| `--pcbench-size` | `giant` | map size: `city`, `metro` or `giant` (Great City) |
| `--pcbench-dev` | `metropolis` | build-out: `village` (Young town) or `metropolis` |
| `--pcbench-seed` | 20261216 | the map seed |
| `--pcbench-runseed` | 777 | the economy's seed, pinned so every run plays the same months |
| `--pcbench-cam` | `full` | `full`, `quick` or `none` |
| `--pcbench-secs` | 30 | length of each camera pass |
| `--pcbench-years` | `1,10,20` | the checkpoint years |
| `--pcbench-q` | | only these graphics qualities, e.g. `high,ultra` (the last one for the parts and the hero) |
| `--pcbench-out` | `bench_<time>.json` next to the exe | the results file |
| `--pcbench-stay` | | keep the window open at the end |
| `--ts-engine --ts-page` | | Rust off: the month and the panels run in TypeScript |

## What it does

The page (`src/godot/bench.ts`) plays the game through the store's own actions. Godot (`godot/bench.gd`)
moves the camera and times every frame. Each step is timed as a stretch of frames:

- **Start-up.** Break ground on the Great City / Metropolis, then three times: the town cut, the page
  playing, and Godot having built the city. The build lines (`WORLD built`, `STREETS`, `LIFE built`) are in
  the log.
- **Camera passes.** Four passes at each graphics quality (low to ultra), with v-sync off so the true frame
  rate shows:
  - **pan**: across downtown at 700 m;
  - **zoom**: from the street out to the whole town;
  - **orbit**: round downtown;
  - **flylow**: a loop through downtown just above the street.

  Each frame records:
  - wall time;
  - GPU time and CPU render time, from Godot's measured render times;
  - Godot's `TIME_PROCESS` (on the PC it ran above the frame time, so it is not script time alone);
  - draw calls, triangles and objects;
  - the time spent parsing and handling page messages.

  The 10 worst frames of each pass are kept with the camera position and the messages that landed in them.
- **What each system costs.** Three passes (flylow and pan at ultra, flylow at high) are flown again with
  one part switched off each time: `life`, `traffic`, `flow`, `people`, `signs`, `marks`, `labels`,
  `shadows`, `props`, `streets` (and inside it `trees`, `furniture`, `ground` and `wear`), `landmarks`, `buildings` and `webview`, and the lighting effects `sdfgi`, `volfog`, `ssil`, `ssr`, `ssao` and `glow`. Each part off is compared with
  the full picture flown before and after it, and those two full-picture passes also show the noise.
- **[Lighting comparisons](LIGHTING_PLAN.md).** When the parts pass runs at Max, Extreme or Ultra, it also
  measures `cloudvolume` and `exposure` separately. At Medium it compares `fsr2` with bilinear scaling
  and TAA at the same pixel count. Use `--pcbench-q=medium` to include that comparison.
- **Hero mode.** Running and swinging round downtown at high and ultra.
- **Months.** At years 1, 10 and 20, each of these is timed from the click until it is done:
  - Advance 1 mo, three times;
  - 1 yr;
  - Skip.

  Each one also records:
  - the engine's own `eng-month` times;
  - Godot's frames meanwhile (is the city frozen?);
  - the page's longest gap between frames and its long tasks (are the panels frozen?);
  - the bridge's work and the messages it sent.
- **Panels.** At each checkpoint year, Portfolio, Market, Leasing, Capital, City and a property file each
  open twice, cold then warm. Each open is timed to the last change on screen.
- **Memory.** At each step: Godot's static and video memory and the page's JS heap. Every 2 s, `bench.ps1`
  also reads from Windows:
  - the game's and the web view's working set, private memory and CPU;
  - the GPU's load, memory, clock and power (`nvidia-smi`).
  At the menu, when the city stands, after the first pass at each quality and at the end, the game also counts
  **where the memory is** (`godot/mem.gd`; `MEM` lines in the log, a table in the report): meshes and instances by
  the script that made them, textures and buffers on the card, and the process split by engine-gd (`memory.rs`).
  Outside the benchmark, `--mem` prints the same once the town is built.

## Reading the results

```
node tools/bench-report.mjs <unzipped bench folder>
```

This prints every table: start-up, the camera grid, the cost of each part, hero mode, the worst frames, where the
memory is, and for each checkpoint year the months, the panels and memory. It also prints the page→Godot
messages by type, with their size, Godot's handling time and the page's time spent building them.
