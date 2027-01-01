# The PC benchmark

Choose **Extract All** on the Windows ZIP, double-click **Benchmark.cmd**, and walk away. Nothing else to press, 40
minutes at most. (Not "Run as administrator": the web view then ignores the setting that keeps its memory down.) It ends with **DONE** and the path of one `bench-<date>.zip`: send that back.

Always Great City / Metropolis, map seed 20261216, economy seed 777, or results stop being comparable. One game plays
five parts, about 25 minutes in all, each with its own limit:

| part | what it measures | stopped after |
|---|---|---|
| 1. start | launch to the menu, then starting the city, by step | 5 min |
| 2. graphics | pan, zoom, orbit and low flight at High to Ultra, one orbit at Low and Medium: frame rate, 1% lows, video memory; one orbit at Low to Max with the city's look before and with the new one; then what each system costs at Ultra, one switched off at a time | 14.5 min |
| 3. months | 36 months one after another with no pause, each split into the engine and everything else; then one Skip | 8.5 min |
| 4. clicks | real mouse clicks. The decisions, owning 10 buildings and again 50: list a building, set the ask, counter a tenant, sign a lease, counter a bid, accept a bid. Owning 50: every desk, tab, file and the Build desk; again while a month and a year run | 11 min |
| 5. a long game | the same game played on: a year of months with the Build desk open, then month after month towards year 40, as far as the time goes. Its average is the one the speed of a long game is judged by. In its last seconds that game is saved and opened again | 7.5 min |

- **The city's look** (Settings, City look: New or Before) is New in every pass since 1 January 2027. To compare with a run from before that day, read the rows without `photo`: that switch flies the look before. `photolight`, `photoshadows`, `photoair`, `photoglass`, `photosea`, `photoshore` and `photolots` leave one part of the new look out (`PHOTO_LOOK.md`).
- **A part that fails, hangs or crashes** is written down with its reason and the next one runs, in a new game if the old
  one is gone. If time is left, the failed one gets a second try in a fresh game. What was measured is saved as it goes. The zip is written whatever happened.
- The long game's months are in the file before it is saved and opened. A save or an opening that fails, hangs or takes the
  page down is named under "Saving and opening a game" in the report, and the part still counts. The save has a name of its
  own and is deleted again.
- The launcher (`tools/bench.ps1`, `support/` in the download) keeps the PC awake with the display on, brings the game
  back when another window takes its place, and every 4 s reads the memory, CPU and GPU of the game and its web view.
- Graphics flies at month 0 under a pinned sky (clear, January, 15:30) in fullscreen: a run that flew at
  another month had other weather and does not compare.
- Long frames (over 1.5 times the median) are counted for every stretch, with how far apart they come, whether steadily,
  and what took longer in them. A switch for something the build does not have is left out and named.
- Godot times every render pass on the card (`--gpu-profile`). The report lists them at Ultra, and what the 10 slowest
  frames of each stretch spent more on than the rest.
- Months and clicks run at the player's own frame rate and High; graphics runs with v-sync off.
- Since 31 December 2026 (city plan 25) that seed cuts another town: 4,452 lots for 4,404, with more tall buildings, parks and
  stations. Runs from before it do not compare.
- Since 25 December 2026 Godot builds the town on three threads (`CPU_USE_REPORT.md` section 37). The log's `WORLD built` line then
  gives the time of each stretch, not of each kind of work, and does not compare with an earlier run's; `WORLD went up` does.
- A month is timed from asking for it to the page's frame with it in. The engine's share is from the page's call to its
  answer, so it includes Godot passing the two messages on. The rest is split into waiting for the state, from asking for it
  until its last piece is in, and the page working.
- A click is timed from letting go of the button to the page's own frame, just before Windows shows it. A click that
  opens nothing says which control and why. The firm is a sandbox one with the cash for the 50 buildings.
- `bench.ps1 -Second "id,size,build-out"` plays a second town last, in a game of its own: a start, one orbit at High and at
  Ultra, six months. It is left out when under 8 minutes remain. `Benchmark.cmd` does not use it yet.

## In the zip

`pc.json` (the PC and the build's commit), `launcher.json` (each part: ok, or why not), `launcher.log`, and for each game
`run1.json`, `.log`, `.samples.csv` (Windows) and `.clicks.csv` (the mouse). A file that should be there and is not is named in
`launcher.log` and in the window. As tables:

```
node tools/bench-report.mjs <unzipped bench folder>
```

## For developers

`powershell -ExecutionPolicy Bypass -File support\bench.ps1 -Parts clicks` runs only some parts. The click test in the cloud,
where times only compare one build with another: `node tools/clicks-web.mjs` (options at the top of the file;
`--cam=one` plays the whole benchmark).

The game also has longer runs of its own, without the launcher's readings:

```
& ".\Broadway and Wall.exe" -- --pcbench --pcbench-cam=quick > run.log 2>&1
```

| flag | default | what it sets |
|---|---|---|
| `--pcbench` | | turns the benchmark on |
| `--pcbench-town` | `somewhere` | the map: `somewhere` (the island) or another the game has, by its id |
| `--pcbench-size` | `giant` | map size: `city`, `metro`, `giant` (Great City) or `world` (World City, 10,000 lots) |
| `--pcbench-dev` | `metropolis` | build-out: `village` (Young town) or `metropolis` |
| `--pcbench-seed` | 20261216 | the map seed |
| `--pcbench-runseed` | 777 | the economy's seed, pinned so every run plays the same months |
| `--pcbench-cam` | `full` | `one` (the benchmark above), `full`, `quick`, `none` or `clicks` |
| `--pcbench-parts` | `months,graphics,clicks` | with `one`: only these parts |
| `--pcbench-secs` | 30 | length of each camera pass |
| `--pcbench-years` | `1,10,20` | the checkpoint years |
| `--pcbench-q` | | only these graphics qualities, e.g. `high,ultra` (the last one for the parts and the hero) |
| `--pcbench-out` | `bench_<time>.json` next to the exe | the results file |
| `--pcbench-stay` | | keep the window open at the end |

`full` and `quick` also record:

- **What each system costs.** Three passes (flylow and pan at ultra, flylow at high) are flown again with
  one part switched off each time: `life`, `traffic`, `flow`, `people`, `signs`, `marks`, `labels`,
  `shadows`, `props`, `streets` (and inside it `trees`, `furniture`, `ground` and `wear`), `landmarks`, `buildings`, `webview`, `sites` (cranes, crews and their kit) and what far views and the bounced light leave out since 25 December 2026, drawn again: `farprops`, `carshade`, `blockshade`, `trimshade`, `lampgroups`, `lightcopies` (each explained at `godot/bench.gd` CUTS; `farcut` there is all of them), and the lighting effects `sdfgi`, `volfog`, `ssil`, `ssr`, `ssao` and `glow`. Each part off is compared with
  the full picture flown before and after it, and those two full-picture passes also show the noise.
- **[Lighting comparisons](LIGHTING_PLAN.md).** When the parts pass runs at Max, Extreme or Ultra, it also
  measures `cloudvolume` and `exposure` separately. At Medium it compares `fsr2` with bilinear scaling
  and TAA at the same pixel count. Use `--pcbench-q=medium` to include that comparison.
- **Hero mode.** Running and swinging round downtown at high and ultra.
- **Checkpoint years.** Advance 1 mo three times, 1 yr and Skip, then Portfolio, Market, Leasing, Capital, City and a
  property file opened twice each, cold then warm.

Triangles are Godot's own count, which takes a set of repeated objects whose mesh has levels of detail as one: building sites
read far too low. `tools/frame-cost.gd` counts them whole. Godot also leaves out what the bounced light redraws round a moving camera.

Every run keeps the 10 worst frames of each stretch with the camera and the page messages that landed in them, and says
where the memory is (`godot/mem.gd`) at the menu, once the city stands, at each quality and at the end.
