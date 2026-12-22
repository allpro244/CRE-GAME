# PC benchmark, build 0184cfaf4 (2026-12-22)

Great City, Metropolis, map seed 20261216, economy seed 777. All four parts finished on the first try, no page death: the web view
peaked at 2,057 MB with 50 buildings owned. This is the "before" run for PRs 1800, 1828, 1829 and 1831, none of which is in it.
Graphics flew at month 0 under a pinned sky; the run of b53cb6dc5 flew at month 72, so the camera passes of the two do not compare.

## What it says

**A frame at Ultra, orbit: 29.2 ms (34 fps), all of it the card's.** Switched off one at a time:

| | saves, orbit | saves, low flight |
|---|---|---|
| the extra pixels (scale 2.0 down to 1.0) | 12.1 ms | 14.0 ms |
| the same with FSR 2 at native size | 12.2 ms | 13.8 ms |
| scale 1.5 | 7.2 ms | 8.3 ms |
| sun shadows | 7.4 ms | 6.3 ms |
| streets | 4.0 ms | 5.1 ms |
| bounced light | 2.6 ms | 6.8 ms |
| edge smoothing (TAA) | 1.6 ms | 1.7 ms |
| bounced light gathered at half size | 0.2 ms | 1.5 ms |
| web view, clouds, traffic, people | under 0.3 ms each | under 0.3 ms each |

**A stall about every 1.6 s at Max, Extreme and Ultra, not at High.** The two frames of it take 38 to 40 and 48 to 54 ms at Ultra. The slowest
frames on the card carry about 9 ms more depth pre-pass and 12.5 ms more opaque pass, at any scale: a second drawing of the city. It goes with
buildings hidden, and not with any lighting effect off. It fits `atmosphere.gd` `_refresh_probe()`: the city's reflection is captured again when
the camera has moved 150 m (tier 2; 350 m at tier 1), at most every 1.5 s. The slowest 1% of frames are at 20 fps at Ultra and 27 at Max for it,
against 60 at High (orbit).

**A month is still two things one after the other:** 581 ms in the engine, then 609 for everything else. A month played ahead costs 206 ms, so
about 400 ms of the 609 is the state on its way to the page. The Skip says the same: `state_wait_ms` 420 for one state of 40 M characters.
Only month 1 of 36 was played ahead. A Skip month costs 640 ms in all.

**While months run** the game draws 35 fps, the slowest 1% at 4.7, with 20 ms of scripts in the average frame (0.8 ms in the Skip).

## Parts

| part | result |
| --- | --- |
| start | ok |
| graphics | ok |
| months | ok |
| clicks | ok |

# run1

Godot 4.8-stable (official), window 2560x1440 on 2560x1440 @ 240 Hz, native engine ON, page Rust on. Run took 16.6 min.

Town: somewhere, giant, metropolis, map seed 20261216, economy seed 777, 4404 lots.

Page errors: ResizeObserver loop completed with undelivered notifications. · ResizeObserver loop completed with undelivered notifications.

## Clicks (ms from letting go of the mouse button)

55 clicks, 54 finished, 1 did not. Showed something within 100 ms: 52 of 54. Finished within 300 ms: 50 of 54.

| when | click | n | failed | page got it, median | worst | first change, median | worst | finished, median | worst |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 owned | open a desk | 6 | 0 | 1 | 15 | 0 | 0 | 28 | 83 |
| 50 owned | close a desk | 6 | 0 | 1 | 116 | 0 | 109 | 83 | 144 |
| 50 owned | switch a tab | 11 | 0 | 1 | 1 | 0 | 0 | 212 | 391 |
| 50 owned | open an owned building | 1 | 0 | 1 | 1 | 0 | 0 | 564 | 564 |
| 50 owned | open a part of the file | 6 | 0 | 1 | 1 | 0 | 0 | 124 | 261 |
| 50 owned | close a file | 3 | 0 | 1 | 1 | 0 | 0 | 124 | 167 |
| 50 owned | open a building for sale | 2 | 0 | 1 | 1 | 0 | 0 | 73 | 91 |
| 50 owned | open the Build desk | 2 | 0 | 1 | 1 | 0 | 0 | 18 | 92 |
| 50 owned | pick a use to build | 2 | 1 | 1 | 1 | 0 | 0 | 1,519 | 1,519 |
| 50 owned | click a building | 3 | 0 | 1 | 1 | 58 | 75 | 76 | 109 |
| 50 owned | open its file | 1 | 0 | 1 | 1 | 0 | 0 | 19 | 19 |
| a month running | open a desk | 6 | 0 | 1 | 14 | 0 | 166 | 22 | 344 |
| a year running | open a desk | 6 | 0 | 1 | 17 | 0 | 48 | 26 | 204 |

Slowest

| when | click | page got it | first change | panel up | finished | page busy | longest | engine rounds | answers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 owned | pick a use to build: use 2 | 1 | 0 | 79 | 1,519 | 50 | 50 | 0 | 0 |
| 50 owned | open an owned building: Portfolio row | 1 | 0 | 55 | 564 | 518 | 378 | 0 | 0 |
| 50 owned | switch a tab: Market / Land | 1 | 0 | 301 | 391 | 298 | 298 | 0 | 0 |
| a month running | open a desk: City (again) | 14 | 166 | 166 | 344 | 225 | 150 | 0 | 0 |
| 50 owned | switch a tab: Market / Brokers | 1 | 0 | 14 | 261 | 0 | 0 | 0 | 0 |
| 50 owned | open a part of the file: Occupancy | 1 | 0 | 9 | 261 | 0 | 0 | 0 | 0 |
| 50 owned | switch a tab: City / Record | 1 | 0 | 26 | 259 | 0 | 0 | 0 | 0 |
| 50 owned | switch a tab: City / Competitors | 1 | 0 | 83 | 247 | 78 | 78 | 0 | 0 |
| 50 owned | switch a tab: Market / All buildings | 1 | 0 | 55 | 243 | 0 | 0 | 0 | 0 |
| 50 owned | open a part of the file: Debt | 1 | 0 | 13 | 212 | 0 | 0 | 0 | 0 |
| 50 owned | switch a tab: Capital / Investors | 1 | 0 | 12 | 212 | 0 | 0 | 0 | 0 |
| a month running | open a desk: Portfolio (again) | 11 | 60 | 60 | 210 | 0 | 0 | 0 | 0 |
| a year running | open a desk: Market (again) | 1 | 0 | 9 | 204 | 0 | 0 | 0 | 0 |
| 50 owned | open a part of the file: NOI | 1 | 0 | 11 | 181 | 0 | 0 | 0 | 0 |
| 50 owned | close a file: owned | 1 | 0 | 18 | 167 | 0 | 0 | 0 | 0 |

Did not finish, or pressed again

| when | click | why | mouse |
| --- | --- | --- | --- |
| 50 owned | pick a use to build: use 1 | up, but never stopped changing | ok |

## Start-up

| step | ms |
| --- | --- |
| Launch → Godot running | 1,777 |
| Launch → page opened | 1,954 |
| Launch → menu | 3,251 |
| Break ground → town cut | 8,793 |
| Break ground → playing (page) | 9,316 |
| Break ground → Godot built the city | 18,567 |
|   of which Godot's city build (one frame) | 9,372 |
| Break ground → playable (60 page frames after) | 18,815 |

4404 lots. Worst Godot frame during start-up: 125 ms.

```
ENGINE: native engine ON (engine_gd loaded, --ts-engine not given)
CITY loaded in 203 ms
WALLS 100 families, materials in 180 ms
STREETS faces: 3 bogus segment(s) skipped
STREETS ms: index 18, materials 70, ground_polys 150, kerbs 104, markings 167, wear 105, plan_trees 81, tree_pits 7, piers 0, shore_parks_paths 3, ground_mesh 62, load_kit_trees 363, faces 159, stations 31, posts 32, waterfront 2, harbour 0, parks 0, benches_manholes 8, sheds_vendors 0, commit_multimeshes 448, yard_items 1465, yards 211
WORLD built Sedgwick Reach: 4404 lots, 5683 volumes, 386 chunks, 3809 prop groups in 8509 ms { "materials": 204, "ground": 773, "buildings": 4291, "landmarks": 0, "props": 3241 } buildings { "roofkit": 256, "bidx": 0, "wallkit": 195, "cells": 3797, "kitload": 110 }
LIFE built (ms): streets 151, flow 129, people 376, signs 34
LIFE signs set in 0 ms, doors in 0 ms
NAMES 18 place, 70 seams
LIFE signs set in 189 ms, doors in 403 ms
LIFE signs set in 22 ms, doors in 22 ms
LIFE signs set in 21 ms, doors in 20 ms
LIFE signs set in 14 ms, doors in 11 ms
LIFE signs set in 18 ms, doors in 13 ms
LIFE signs set in 18 ms, doors in 14 ms
LIFE signs set in 18 ms, doors in 16 ms
LIFE signs set in 18 ms, doors in 17 ms
LIFE signs set in 18 ms, doors in 17 ms
LIFE signs set in 18 ms, doors in 15 ms
LIFE signs set in 17 ms, doors in 14 ms
```

## Months, one after another (ms)

|  | months | month, median | worst | engine, median | worst | everything else, median | worst | game MB, peak | web view MB, peak |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| year 1 | 12 | 1,112 | 1,503 | 547 | 876 | 571 | 687 | 9,513 | 1,275 |
| year 2 | 12 | 1,186 | 1,525 | 570 | 915 | 602 | 643 | 9,272 | 1,298 |
| year 3 | 12 | 1,254 | 1,639 | 634 | 1,023 | 624 | 663 | 9,162 | 1,417 |
| all | 36 | 1,192 | 1,639 | 581 | 1,023 | 609 | 687 | 9,513 | 1,417 |

One Skip: 36 months in 23,048 ms, 22,430 ms of it the engine.

| month | all | engine | everything else | page busy | page's longest gap | JS heap MB |
| --- | --- | --- | --- | --- | --- | --- |
| 1 (played ahead) | 206 | 0 | 206 | 205 | 206 | 118 |
| 2 | 1,275 | 588 | 687 | 204 | 205 | 142 |
| 3 | 1,112 | 552 | 561 | 197 | 205 | 287 |
| 4 | 1,098 | 562 | 536 | 195 | 195 | 409 |
| 5 | 1,101 | 511 | 590 | 222 | 223 | 204 |
| 6 | 1,106 | 547 | 559 | 248 | 201 | 347 |
| 7 | 1,107 | 516 | 591 | 191 | 199 | 471 |
| 8 | 1,166 | 605 | 562 | 192 | 199 | 597 |
| 9 | 1,116 | 545 | 571 | 194 | 202 | 722 |
| 10 | 1,123 | 547 | 575 | 206 | 212 | 296 |
| 11 | 1,192 | 589 | 602 | 289 | 233 | 423 |
| 12 | 1,503 | 876 | 626 | 211 | 214 | 552 |
| 13 | 1,117 | 543 | 574 | 202 | 203 | 267 |
| 14 | 1,186 | 614 | 572 | 198 | 205 | 397 |
| 15 | 1,201 | 643 | 558 | 201 | 207 | 527 |
| 16 | 1,186 | 585 | 601 | 328 | 201 | 269 |
| 17 | 1,140 | 538 | 602 | 207 | 208 | 399 |
| 18 | 1,128 | 520 | 608 | 206 | 206 | 530 |
| 19 | 1,203 | 559 | 643 | 205 | 206 | 300 |
| 20 | 1,194 | 579 | 615 | 268 | 224 | 430 |
| 21 | 1,191 | 561 | 630 | 339 | 226 | 561 |
| 22 | 1,199 | 570 | 629 | 295 | 244 | 278 |
| 23 | 1,168 | 576 | 592 | 258 | 206 | 428 |
| 24 | 1,525 | 915 | 610 | 256 | 209 | 560 |
| 25 | 1,307 | 662 | 646 | 277 | 223 | 692 |
| 26 | 1,202 | 590 | 613 | 325 | 212 | 259 |
| 27 | 1,220 | 596 | 624 | 267 | 215 | 403 |
| 28 | 1,159 | 550 | 609 | 265 | 213 | 535 |
| 29 | 1,220 | 608 | 612 | 270 | 218 | 302 |
| 30 | 1,222 | 581 | 641 | 349 | 225 | 438 |
| 31 | 1,254 | 634 | 620 | 279 | 233 | 575 |
| 32 | 1,303 | 659 | 644 | 269 | 211 | 294 |
| 33 | 1,304 | 678 | 626 | 273 | 219 | 432 |
| 34 | 1,308 | 645 | 663 | 318 | 268 | 204 |
| 35 | 1,359 | 705 | 655 | 360 | 244 | 333 |
| 36 | 1,639 | 1,023 | 616 | 266 | 216 | 470 |

## Camera passes

| pass | quality | fps | 1% low fps | video MB | p95 ms | p99 ms | worst ms | >33 ms | >100 ms | GPU ms | CPU render ms | TIME_PROCESS ms | draw calls | tris M | GPU % | game CPU % | web CPU % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| orbit | low | 161.2 | 46.7 | 1,370 | 12.4 | 21.4 | 52.1 | 4 | 0 | 5.4 | 1.7 | 18.0 | 2,484 | 12.5 | 81 | 20 | 0 |
| orbit | medium | 80.6 | 56.3 | 1,717 | 13.7 | 17.8 | 39.4 | 5 | 0 | 12.2 | 3.4 | 21.6 | 7,972 | 42.8 | 99 | 10 | 0 |
| pan | high | 86.0 | 30.8 | 1,592 | 16.1 | 32.5 | 45.5 | 13 | 0 | 11.3 | 4.1 | 25.2 | 9,354 | 31.5 | 98 | 10 | 0 |
| zoom | high | 89.8 | 38.9 | 1,597 | 18.4 | 25.7 | 45.1 | 3 | 0 | 10.9 | 3.4 | 25.8 | 6,825 | 29.2 | 99 | 10 | 0 |
| orbit | high | 74.2 | 60.2 | 1,597 | 14.9 | 16.6 | 23.3 | 0 | 0 | 13.4 | 3.6 | 20.4 | 8,300 | 43.1 | 99 | 8 | 0 |
| flylow | high | 136.6 | 71.8 | 1,599 | 8.6 | 13.9 | 37.1 | 1 | 0 | 7.1 | 1.6 | 18.4 | 2,817 | 22.5 | 82 | 7 | 0 |
| pan | max | 59.8 | 28.0 | 2,340 | 24.1 | 35.8 | 47.0 | 15 | 0 | 16.3 | 4.6 | 32.6 | 10,404 | 34.9 | 99 | 10 | 0 |
| zoom | max | 57.2 | 25.3 | 2,340 | 29.3 | 39.5 | 55.1 | 19 | 0 | 17.0 | 4.1 | 34.1 | 7,733 | 31.9 | 97 | 11 | 0 |
| orbit | max | 56.4 | 26.6 | 2,340 | 20.5 | 37.5 | 42.0 | 17 | 0 | 17.2 | 4.0 | 32.9 | 8,583 | 43.6 | 94 | 10 | 0 |
| flylow | max | 74.1 | 28.6 | 2,340 | 18.8 | 35.0 | 40.0 | 19 | 0 | 13.0 | 2.2 | 30.1 | 2,887 | 22.9 | 99 | 6 | 0 |
| pan | extreme | 46.3 | 23.9 | 2,879 | 30.8 | 41.9 | 51.1 | 33 | 0 | 21.1 | 4.8 | 38.4 | 10,883 | 35.8 | 100 | 9 | 0 |
| zoom | extreme | 44.6 | 22.4 | 2,879 | 36.0 | 44.7 | 51.7 | 45 | 0 | 21.9 | 4.3 | 36.9 | 8,096 | 32.3 | 99 | 8 | 0 |
| orbit | extreme | 44.5 | 24.0 | 2,879 | 24.6 | 41.7 | 46.2 | 18 | 0 | 21.9 | 4.0 | 39.3 | 8,747 | 43.8 | 100 | 6 | 0 |
| flylow | extreme | 52.9 | 26.0 | 2,879 | 25.4 | 38.5 | 46.0 | 19 | 0 | 18.3 | 2.5 | 36.7 | 2,921 | 23.1 | 99 | 6 | 0 |
| pan | ultra | 34.9 | 20.8 | 3,654 | 38.2 | 48.1 | 66.9 | 137 | 0 | 28.1 | 5.0 | 45.8 | 11,282 | 36.6 | 85 | 7 | 0 |
| zoom | ultra | 33.8 | 19.3 | 3,660 | 42.5 | 51.9 | 56.9 | 104 | 0 | 29.1 | 4.3 | 46.9 | 8,510 | 32.8 | 100 | 5 | 0 |
| orbit | ultra | 33.6 | 19.5 | 3,660 | 36.8 | 51.3 | 55.0 | 32 | 0 | 29.1 | 4.2 | 46.7 | 8,893 | 44.0 | 98 | 4 | 0 |
| flylow | ultra | 36.6 | 20.5 | 3,660 | 36.3 | 48.7 | 55.2 | 45 | 0 | 26.6 | 3.0 | 46.9 | 2,960 | 23.3 | 100 | 4 | 1 |

Window: 2560x1440.

### What the card spends a frame on: ultra (ms, each render pass)

| render pass | pan | zoom | orbit | flylow | all, average | p95, worst move | in the 10 slowest on the card | in the 10 longest frames |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Render Opaque Pass | 10.74 | 10.51 | 11.03 | 9.20 | 10.37 | 15.83 | 21.28 | 12.14 |
| GI + Render Depth Pre-Pass (Parallel) | 4.75 | 5.41 | 5.57 | 3.85 | 4.89 | 8.61 | 5.25 | 5.61 |
| Render GI + Render Directional/SpotLight Shadows (Parallel) | 4.76 | 4.16 | 5.62 | 4.02 | 4.64 | 6.95 | 5.25 | 5.38 |
| TAA | 0.99 | 0.94 | 0.97 | 0.88 | 0.95 | 1.03 | 0.96 | 0.96 |
| Process SSR | 0.96 | 0.93 | 1.04 | 0.78 | 0.93 | 1.14 | 0.98 | 0.97 |
| Process SSIL | 0.67 | 0.88 | 0.78 | 1.14 | 0.87 | 1.24 | 0.85 | 0.82 |
| Render SDFGI | 0.10 | 0.60 | 0.07 | 2.67 | 0.86 | 5.07 | 1.17 | 0.70 |
| SDFGI Scroll SDF | 0.89 | 0.56 | 0.66 | 0.55 | 0.67 | 1.53 | 0.60 | 0.64 |
| SDFGI Occlusion | 0.73 | 1.20 | 0.32 | 0.36 | 0.65 | 2.60 | 0.85 | 0.94 |
| SDFGI Store | 0.70 | 0.95 | 0.37 | 0.48 | 0.62 | 1.70 | 0.74 | 0.79 |
| Glow | 0.57 | 0.57 | 0.57 | 0.57 | 0.57 | 0.60 | 0.57 | 0.57 |
| SDFGI Jump Flood Optimized (Half-Size) | 0.51 | 0.56 | 0.38 | 0.37 | 0.45 | 0.93 | 0.47 | 0.51 |
| Process SSAO | 0.32 | 0.32 | 0.32 | 0.35 | 0.33 | 0.41 | 0.32 | 0.33 |
| Auto exposure | 0.31 | 0.31 | 0.31 | 0.31 | 0.31 | 0.32 | 0.31 | 0.31 |
| Copy Final Framebuffer (SSIL/SSR) | 0.30 | 0.28 | 0.30 | 0.25 | 0.28 | 0.33 | 0.29 | 0.29 |
| Tonemap | 0.18 | 0.17 | 0.18 | 0.17 | 0.18 | 0.18 | 0.18 | 0.18 |
| Render Depth Pre-Pass | 0.14 | 0.14 | 0.16 | 0.17 | 0.15 | 0.00 | 7.44 | 0.65 |
| Render 3D Transparent Pass | 0.10 | 0.14 | 0.20 | 0.15 | 0.15 | 0.55 | 0.35 | 0.17 |
| Render CanvasItems | 0.08 | 0.08 | 0.08 | 0.08 | 0.08 | 0.08 | 0.08 | 0.08 |
| Setup Sky | 0.07 | 0.08 | 0.07 | 0.08 | 0.08 | 0.08 | 0.40 | 0.11 |
| Average SDFGI Probes | 0.07 | 0.07 | 0.07 | 0.06 | 0.07 | 0.07 | 0.07 | 0.07 |
| SDFGI Jump Flood (Half-Size) | 0.07 | 0.08 | 0.05 | 0.04 | 0.06 | 0.30 | 0.05 | 0.04 |
| Render Fog | 0.05 | 0.06 | 0.05 | 0.06 | 0.05 | 0.07 | 0.04 | 0.04 |
| Render Sky | 0.03 | 0.03 | 0.02 | 0.01 | 0.02 | 0.05 | 0.26 | 0.03 |

The 10 longest frames of each move: 51.5 ms long, 32.5 on the card, 1.0 in scripts; average scripts 1.0.
The 10 slowest on the card: 38.2 ms long, 49.0 on the card, 1.0 in scripts; average scripts 1.0.

### What each part costs: pan@ultra

Full picture: 30.7 ms a frame (32.6 fps), GPU 30.1 ms, CPU render 6.0 ms, TIME_PROCESS 49.3 ms; the 1 full-picture passes read 30.7 ms (the noise).

| switched off | frame ms | saves ms | GPU saves | CPU render saves | TIME_PROCESS saves | draw calls saved | worst ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| sdfgi | 26.8 | 3.8 | 3.8 | 0.3 | 8.8 | 6 | 51.8 |

### What each part costs: orbit@ultra

Full picture: 29.2 ms a frame (34.2 fps), GPU 28.6 ms, CPU render 4.1 ms, TIME_PROCESS 45.3 ms; the 4 full-picture passes read 29.4 and 29.2 and 29.2 and 29.1 ms (the noise).

| switched off | frame ms | saves ms | GPU saves | CPU render saves | TIME_PROCESS saves | draw calls saved | worst ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gihalf | 29.0 | 0.2 | 0.2 | 0.1 | 1.1 | 2 | 53.0 |
| scale100 | 17.1 | 12.1 | 12.0 | 0.1 | 11.6 | 12 | 41.0 |
| scale150 | 22.0 | 7.2 | 7.2 | 0.1 | 4.9 | 6 | 52.9 |
| fsr2native | 17.1 | 12.2 | 12.0 | 0.3 | 9.1 | -153 | 50.3 |
| taa | 27.6 | 1.6 | 1.6 | 0.3 | -0.6 | 2 | 52.1 |
| sdfgi | 26.6 | 2.6 | 2.6 | 0.0 | 4.5 | 1 | 49.5 |
| district | 28.4 | 0.8 | 0.8 | -0.2 | 1.5 | 1 | 49.5 |
| shadows | 21.8 | 7.4 | 7.4 | 2.1 | 5.8 | 5,554 | 44.9 |
| carshadows | 28.9 | 0.3 | 0.3 | 0.0 | -1.5 | 113 | 52.6 |
| cloudvolume | 29.1 | 0.1 | 0.1 | 0.0 | -2.7 | -3 | 59.6 |
| webview | 29.1 | 0.2 | 0.2 | 0.0 | 2.0 | -1 | 51.4 |
| buildings | 18.7 | 10.6 | 10.3 | 1.8 | 17.2 | 4,465 | 30.7 |
| streets | 25.3 | 4.0 | 3.7 | 0.7 | 4.6 | 1,393 | 52.0 |
| props | 27.1 | 2.1 | 1.8 | 0.8 | 2.1 | 2,206 | 46.8 |
| life | 28.1 | 1.1 | 1.0 | 0.1 | 3.3 | 357 | 48.9 |
| flow | 28.2 | 1.0 | 0.9 | 0.2 | 2.4 | 284 | 49.9 |
| traffic | 29.1 | 0.1 | 0.1 | 0.0 | 1.2 | 2 | 51.9 |
| people | 29.0 | 0.2 | 0.2 | 0.0 | -0.7 | 67 | 51.8 |

### What each part costs: flylow@ultra

Full picture: 27.2 ms a frame (36.7 fps), GPU 26.6 ms, CPU render 2.8 ms, TIME_PROCESS 45.6 ms; the 4 full-picture passes read 27.2 and 27.1 and 27.2 and 27.4 ms (the noise).

| switched off | frame ms | saves ms | GPU saves | CPU render saves | TIME_PROCESS saves | draw calls saved | worst ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gihalf | 25.7 | 1.5 | 1.5 | 0.1 | 4.7 | 7 | 48.7 |
| scale100 | 13.2 | 14.0 | 13.8 | 0.7 | 13.4 | 57 | 36.7 |
| scale150 | 18.9 | 8.3 | 8.2 | 0.4 | 7.1 | 28 | 43.2 |
| fsr2native | 13.4 | 13.8 | 13.6 | 0.6 | 9.3 | -31 | 40.2 |
| taa | 25.6 | 1.7 | 1.6 | 0.2 | 0.4 | 7 | 56.0 |
| sdfgi | 20.5 | 6.8 | 6.7 | 0.9 | 8.8 | 25 | 44.9 |
| district | 26.8 | 0.4 | 0.4 | 0.1 | -0.3 | 2 | 61.1 |
| shadows | 20.9 | 6.3 | 6.7 | 0.5 | -6.5 | 2,145 | 127.6 |
| carshadows | 27.1 | 0.2 | 0.2 | 0.0 | -4.7 | 112 | 52.9 |
| cloudvolume | 27.3 | -0.0 | 0.0 | -0.1 | 2.3 | -2 | 50.7 |
| webview | 27.2 | 0.0 | 0.1 | -0.0 | 2.0 | -1 | 52.2 |
| buildings | 25.9 | 1.3 | 1.0 | 0.2 | 6.8 | -85 | 40.4 |
| streets | 22.1 | 5.1 | 4.8 | 1.2 | 6.8 | 1,312 | 43.3 |
| props | 26.0 | 1.2 | 1.0 | 0.4 | -0.5 | 643 | 48.6 |
| life | 25.4 | 1.8 | 1.7 | 0.2 | 4.7 | 324 | 52.6 |
| flow | 25.8 | 1.5 | 1.4 | 0.0 | 5.7 | 235 | 47.4 |
| traffic | 27.3 | -0.0 | 0.0 | -0.1 | -1.3 | -1 | 57.3 |
| people | 27.1 | 0.2 | 0.3 | -0.0 | -0.5 | 88 | 55.0 |

### The worst frames of all the passes

| ms | pass | GPU | CPU render | scripts | page msgs ms | messages that frame | camera (x,y,z) | draw calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 127.6 | cam:flylow:ultra:off=shadows | 17.3 | 121.7 | 27.1 | 0.0 |  | 314,16,241 | 864 |
| 70.4 | cam:flylow:ultra:off=shadows | 21.7 | 68.2 | 124.5 | 0.0 |  | 289,16,287 | 609 |
| 66.9 | cam:pan:ultra | 34.0 | 5.4 | 44.4 | 0.0 |  | -154,618,528 | 11,635 |
| 64.3 | cam:pan:ultra | 32.4 | 5.5 | 49.4 | 0.0 |  | 377,618,81 | 13,327 |
| 63.5 | cam:pan:ultra | 34.9 | 7.1 | 107.2 | 0.0 |  | 155,618,268 | 12,859 |
| 63.2 | cam:pan:ultra | 32.1 | 6.3 | 37.1 | 0.0 |  | 662,618,-159 | 14,271 |
| 61.1 | cam:flylow:ultra:off=district | 26.6 | 3.0 | 30.3 | 0.0 |  | 233,16,359 | 3,074 |
| 60.6 | cam:pan:ultra | 29.6 | 5.9 | 37.8 | 0.0 |  | 830,618,-301 | 14,446 |
| 59.6 | cam:orbit:ultra:off=cloudvolume | 27.8 | 3.9 | 30.4 | 0.0 |  | 124,393,74 | 7,938 |
| 59.4 | cam:pan:ultra | 29.5 | 6.2 | 30.8 | 0.0 |  | 835,618,-305 | 14,502 |
| 59.1 | cam:flylow:ultra | 25.8 | 3.0 | 34.1 | 0.0 |  | 356,16,89 | 2,832 |
| 58.6 | cam:pan:ultra | 35.0 | 6.6 | 129.7 | 0.0 |  | 158,618,266 | 12,876 |

## Where the memory is (MB)

|  | menu | city built | drawn, low | drawn, medium | drawn, high | drawn, max | drawn, extreme | drawn, ultra | end |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Windows: game private** | 2,925 | 5,751 | 7,914 | 8,088 | 8,253 | 8,436 | 9,072 | 10,431 | 9,499 |
| **Windows: web view private** | 0 | 902 | 496 | 449 | 447 | 451 | 459 | 460 | 1,961 |
| **Whole card in use** | 3,359 | 3,871 | 5,334 | 5,355 | 5,403 | 5,525 | 5,983 | 7,458 | 6,618 |
| **Godot on the card** | 83 | 83 | 1,370 | 1,717 | 1,592 | 2,340 | 2,879 | 3,654 | 1,738 |
| textures | 55 | 55 | 834 | 1,170 | 1,035 | 1,714 | 2,204 | 2,910 | 1,041 |
| buffers | 13 | 13 | 464 | 473 | 483 | 538 | 588 | 657 | 598 |
| **The game's process** |  |  |  |  |  |  |  |  |  |
| private, all of it | 2,925 | 5,365 | 7,995 | 8,074 | 8,253 | 8,415 | 9,072 | 10,432 | 9,511 |
| code's heaps, in use | 563 | 2,452 | 2,866 | 2,873 | 2,879 | 2,912 | 2,923 | 2,928 | 3,197 |
| code's heaps, held | 604 | 2,668 | 3,177 | 3,191 | 3,198 | 3,225 | 3,237 | 3,241 | 3,799 |
| buffers shared with the card | 1,674 | 1,726 | 3,443 | 3,509 | 3,559 | 3,667 | 4,138 | 5,617 | 4,158 |
| other blocks over 64 MB | 806 | 1,133 | 1,488 | 1,426 | 1,587 | 1,627 | 1,794 | 1,614 | 1,769 |
| 1 to 64 MB | 406 | 2,462 | 3,014 | 3,087 | 3,054 | 3,069 | 3,087 | 3,144 | 3,528 |
| under 1 MB | 12 | 14 | 15 | 16 | 16 | 16 | 16 | 16 | 17 |
| charged but not in the address space (video) | 26 | 31 | 35 | 37 | 37 | 37 | 39 | 41 | 40 |
| **Meshes and instances** |  |  |  |  |  |  |  |  |  |
| world: buildings | — | 137 | 140 | 140 | 140 | 140 | 140 | 140 | 152 |
| world: parts on buildings | — | 90 | 90 | 90 | 90 | 90 | 90 | 90 | 93 |
| streets | — | 56 | 63 | 63 | 63 | 63 | 63 | 63 | 81 |
| people | — | 34 | 34 | 34 | 34 | 34 | 34 | 34 | 34 |
| flow | — | — | 10 | 10 | 10 | 10 | 10 | 10 | 10 |
| world: props | — | 5 | 6 | 6 | 6 | 6 | 6 | 6 | 6 |
| world | — | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| nodes | 27 | 29,089 | 32,591 | 32,591 | 32,591 | 32,591 | 32,591 | 32,591 | 32,610 |

The heaps' held memory is inside the blocks listed under it, so the lines do not add up to private.

## Page → Godot messages, whole run

| type | count | KB | Godot parse+handle ms total | Godot worst ms | page build ms total (bridge.ts) |
| --- | --- | --- | --- | --- | --- |
| city | 1 | 4,044 | 9709.8 | 9709.8 | 66.4 |
| signs-d | 92 | 5,400 | 3275.4 | 247.9 | — |
| eng | 492 | 1,730,619 | 3070.6 | 83.3 | — |
| bench-save | 34 | 19,017 | 1910.5 | 115.2 | — |
| dyn | 47 | 886 | 1671.7 | 42.4 | 481.1 |
| finishes | 94 | 9,976 | 1235.8 | 220.2 | — |
| bench-cam | 64 | 6 | 1181.3 | 38.9 | — |
| signs | 1 | 362 | 606.5 | 606.5 | — |
| sky | 47 | 4 | 215.6 | 21.7 | 1.1 |
| eng-month | 46 | 3 | 182.8 | 7.1 | — |
| deskPreview | 2,631 | 292 | 108.5 | 4.8 | — |
| bench-part | 4 | 0 | 68.2 | 56.2 | — |
| bench-seg | 16 | 1 | 51.1 | 32.9 | — |
| bench-click | 55 | 4 | 49.1 | 1.4 | — |
| vacancy | 48 | 607 | 42.1 | 1.6 | — |
| graphics | 2 | 0 | 24.9 | 22.3 | — |
| market | 41 | 5 | 20.9 | 0.7 | — |
| bench-spots | 1 | 0 | 15.8 | 15.8 | — |
| phase | 4 | 0 | 12.2 | 9.2 | — |
| pause | 118 | 3 | 8.9 | 0.7 | — |
| ptr | 10 | 0 | 4.3 | 1.8 | — |
| clear | 1 | 0 | 3.4 | 3.4 | — |
| sel | 17 | 1 | 1.6 | 0.2 | 0.8 |
| typing | 101 | 3 | 1.5 | 0.0 | — |
| watch | 63 | 6 | 0.7 | 0.0 | — |
| eng-log | 1 | 0 | 0.3 | 0.3 | — |
| fly | 5 | 0 | 0.1 | 0.0 | — |
| bench-view | 3 | 0 | 0.1 | 0.0 | — |
| eng-hello | 1 | 0 | 0.1 | 0.1 | — |
| ui | 5 | 0 | 0.1 | 0.0 | — |
| ready | 1 | 0 | 0.1 | 0.1 | — |
| lensdata | 1 | 0 | 0.0 | 0.0 | 0.3 |
| owned | 1 | 0 | 0.0 | 0.0 | 0.4 |
| deskClose | 2 | 0 | 0.0 | 0.0 | — |
| names | 1 | 0 | 0.0 | 0.0 | — |
| marks | 1 | 0 | 0.0 | 0.0 | 0.9 |
| photo | 1 | 0 | 0.0 | 0.0 | — |
| orbitLens | 1 | 0 | 0.0 | 0.0 | — |

| bridge.ts work | calls | ms total | worst ms |
| --- | --- | --- | --- |
| sync(all) | 5,788 | 4121.0 | 258.8 |
| life(signs,vacancy,market) | 5,788 | 866.1 | 41.8 |
| dyn | 212 | 481.1 | 256.8 |
| city | 1 | 66.4 | 66.4 |
| sky | 106 | 1.1 | 0.1 |
| marks | 212 | 0.9 | 0.2 |
| sel | 54 | 0.8 | 0.2 |
| owned | 212 | 0.4 | 0.1 |
| lensdata | 216 | 0.3 | 0.2 |

Windows readings: game private memory 3 → 6,923 MB (peak 11,276), web view 0 → 729 MB (peak 2,057) over 250 samples.

