# PC benchmark, build b53cb6dc5 (2026-12-22)

Great City, Metropolis, map seed 20261216, economy seed 777. Parts 1 to 3 finished. In part 4 the page ran out of memory while the
50 buildings were being bought, before the first click. Graphics ran at month 72, after the months and the Skip; the run before it
(build of PR 1739) ran graphics at month 0 and in a maximised window, so the two differ in city age and weather too.

| pass | High before | High now | Ultra before | Ultra now |
|---|---|---|---|---|
| pan | 79.4 | 82.8 | 38.1 | 31.7 |
| zoom | 110.3 | 85.2 | 36.7 | 30.7 |
| orbit | 91.7 | 71.0 | 36.4 | 30.4 |
| flylow | 142.5 | 130.0 | 36.8 | 31.4 |

GPU ms, orbit: High 10.7 to 14.0, Ultra 27.0 to 32.2. Frames per second above.

## This PC
```
{
  "build": "b53cb6dc503fa6f67f1947922927c6116dd337d5 2026-12-22T02:19:43Z",
  "cpu": "AMD Ryzen 7 9800X3D 8-Core Processor, 8 cores, 16 threads, 4700 MHz",
  "ram_gb": 30.8,
  "ram_sticks": [
    "16 GB 6000 MT/s",
    "16 GB 6000 MT/s"
  ],
  "gpus": [
    "NVIDIA GeForce RTX 5070 Ti, driver 32.0.16.2101, 2560x1440 @ 239 Hz",
    "AMD Radeon(TM) Graphics, driver 32.0.11034.2, x @  Hz"
  ],
  "os": "Microsoft Windows 11 Home 10.0.26300",
  "power_plan": "Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)",
  "disk": "TEAM TM8FGM002T SSD 1863 GB",
  "webview2": "159.0.4402.72",
  "nvidia": "NVIDIA GeForce RTX 5070 Ti, 621.01, 16303 MiB, 5, 16, 300.00 W",
  "game_already_open": 0
}
```

## Parts

| part | result |
| --- | --- |
| start | ok |
| months | ok |
| graphics | ok |
| clicks | the game closed or crashed (exit code 0) |

# run1

Godot 4.8-stable (official), NVIDIA GeForce RTX 5070 Ti (1.4.357), AMD Ryzen 7 9800X3D 8-Core Processor, window 2560x1440 on 2560x1440 @ 240 Hz, native engine ON, page Rust on. Run took 8.3 min.

## Start-up

| step | ms |
| --- | --- |
| Launch → Godot running | 1,410 |
| Launch → page opened | 1,594 |
| Launch → menu | 1,950 |
| Break ground → town cut | 14,689 |
| Break ground → playing (page) | 15,238 |
| Break ground → Godot built the city | 24,259 |
|   of which Godot's city build (one frame) | 9,107 |
| Break ground → playable (60 page frames after) | 24,508 |

4404 lots. Worst Godot frame during start-up: 108 ms.

## Months, one after another (ms)

|  | months | month, median | worst | engine, median | worst | everything else, median | worst | game MB, peak | web view MB, peak |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| year 1 | 12 | 1,132 | 1,460 | 562 | 886 | 567 | 658 | — | — |
| year 2 | 12 | 1,170 | 1,587 | 578 | 999 | 585 | 980 | — | — |
| year 3 | 12 | 1,338 | 1,728 | 705 | 1,116 | 628 | 668 | — | — |
| all | 36 | 1,193 | 1,728 | 584 | 1,116 | 588 | 980 | — | — |

One Skip: 36 months in 24,404 ms, 23,765 ms of it the engine.

| month | all | engine | everything else | page busy | page's longest gap | JS heap MB |
| --- | --- | --- | --- | --- | --- | --- |
| 1 (played ahead) | 199 | 0 | 199 | 199 | 200 | 366 |
| 2 | 1,233 | 576 | 658 | 260 | 210 | 318 |
| 3 | 1,062 | 538 | 524 | 187 | 195 | 469 |
| 4 | 1,153 | 602 | 552 | 212 | 219 | 568 |
| 5 | 1,094 | 496 | 598 | 201 | 204 | 714 |
| 6 | 1,132 | 535 | 597 | 258 | 207 | 836 |
| 7 | 1,139 | 572 | 567 | 198 | 204 | 740 |
| 8 | 1,131 | 576 | 556 | 197 | 198 | 844 |
| 9 | 1,193 | 619 | 574 | 191 | 199 | 990 |
| 10 | 1,114 | 549 | 564 | 212 | 213 | 1,121 |
| 11 | 1,192 | 562 | 630 | 320 | 262 | 1,248 |
| 12 | 1,460 | 886 | 574 | 202 | 206 | 1,080 |
| 13 | 1,552 | 572 | 980 | 254 | 204 | 1,344 |
| 14 | 1,182 | 578 | 604 | 211 | 219 | 1,454 |
| 15 | 1,225 | 642 | 583 | 347 | 222 | 1,603 |
| 16 | 1,117 | 537 | 580 | 268 | 218 | 1,712 |
| 17 | 1,098 | 504 | 594 | 208 | 213 | 1,424 |
| 18 | 1,143 | 576 | 567 | 263 | 214 | 1,536 |
| 19 | 1,127 | 545 | 582 | 202 | 202 | 1,684 |
| 20 | 1,218 | 603 | 615 | 315 | 205 | 1,797 |
| 21 | 1,170 | 584 | 586 | 202 | 203 | 1,946 |
| 22 | 1,168 | 584 | 584 | 264 | 216 | 2,061 |
| 23 | 1,222 | 637 | 585 | 269 | 221 | 2,211 |
| 24 | 1,587 | 999 | 588 | 264 | 217 | 2,344 |
| 25 | 1,233 | 646 | 588 | 267 | 212 | 1,987 |
| 26 | 1,201 | 594 | 607 | 264 | 216 | 2,120 |
| 27 | 1,197 | 613 | 584 | 270 | 218 | 2,269 |
| 28 | 1,167 | 568 | 599 | 264 | 213 | 2,403 |
| 29 | 1,237 | 609 | 628 | 301 | 242 | 2,554 |
| 30 | 1,411 | 762 | 649 | 375 | 240 | 2,676 |
| 31 | 1,397 | 729 | 668 | 295 | 238 | 2,816 |
| 32 | 1,338 | 705 | 632 | 285 | 232 | 2,970 |
| 33 | 1,418 | 757 | 660 | 319 | 257 | 3,111 |
| 34 | 1,453 | 790 | 663 | 358 | 240 | 2,617 |
| 35 | 1,431 | 772 | 658 | 311 | 254 | 2,772 |
| 36 | 1,728 | 1,116 | 612 | 297 | 240 | 2,911 |

## Camera passes

| pass | quality | fps | 1% low fps | video MB | p95 ms | p99 ms | worst ms | >33 ms | >100 ms | GPU ms | CPU render ms | TIME_PROCESS ms | draw calls | tris M | GPU % | game CPU % | web CPU % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pan | low | 143.6 | 33.1 | 1,405 | 18.8 | 30.2 | 121.2 | 13 | 1 | 5.1 | 2.5 | 28.4 | 4,238 | 11.7 | — | — | — |
| zoom | low | 210.6 | 68.7 | 1,383 | 11.9 | 14.6 | 23.7 | 0 | 0 | 4.6 | 1.8 | 10.7 | 2,863 | 10.9 | — | — | — |
| orbit | low | 181.2 | 138.2 | 1,383 | 6.2 | 7.2 | 7.7 | 0 | 0 | 5.4 | 1.6 | 6.8 | 2,436 | 13.2 | — | — | — |
| flylow | low | 408.5 | 174.7 | 1,384 | 3.4 | 5.7 | 9.9 | 0 | 0 | 2.3 | 0.7 | 9.3 | 597 | 4.9 | — | — | — |
| pan | medium | 89.9 | 33.2 | 1,784 | 15.1 | 30.2 | 37.2 | 6 | 0 | 10.7 | 4.2 | 22.8 | 9,641 | 35.2 | — | — | — |
| zoom | medium | 93.6 | 38.0 | 1,784 | 17.6 | 26.3 | 51.2 | 3 | 0 | 10.4 | 3.4 | 20.3 | 6,767 | 32.5 | — | — | — |
| orbit | medium | 79.4 | 68.2 | 1,784 | 14.1 | 14.7 | 15.4 | 0 | 0 | 12.5 | 3.5 | 15.3 | 7,814 | 46.7 | — | — | — |
| flylow | medium | 144.4 | 77.9 | 1,784 | 8.1 | 12.8 | 38.5 | 2 | 0 | 6.7 | 1.6 | 14.0 | 2,795 | 26.1 | — | — | — |
| pan | high | 82.8 | 30.0 | 1,659 | 16.3 | 33.4 | 40.9 | 13 | 0 | 11.6 | 4.2 | 25.7 | 9,449 | 35.2 | — | — | — |
| zoom | high | 85.2 | 35.4 | 1,659 | 18.8 | 28.3 | 40.8 | 4 | 0 | 11.4 | 3.6 | 23.9 | 6,909 | 33.1 | — | — | — |
| orbit | high | 71.0 | 60.6 | 1,659 | 15.5 | 16.5 | 17.6 | 0 | 0 | 14.0 | 3.8 | 15.6 | 8,349 | 48.4 | — | — | — |
| flylow | high | 130.0 | 72.3 | 1,659 | 9.2 | 13.8 | 40.1 | 2 | 0 | 7.5 | 1.6 | 13.4 | 2,823 | 26.5 | — | — | — |
| pan | max | 55.8 | 26.3 | 2,401 | 25.6 | 38.0 | 46.2 | 25 | 0 | 17.3 | 4.9 | 32.4 | 10,682 | 39.9 | — | — | — |
| zoom | max | 52.9 | 24.2 | 2,401 | 30.0 | 41.3 | 45.7 | 19 | 0 | 18.4 | 4.3 | 41.1 | 8,025 | 36.2 | — | — | — |
| orbit | max | 52.7 | 25.3 | 2,401 | 20.8 | 39.5 | 43.4 | 18 | 0 | 18.4 | 4.0 | 32.5 | 8,745 | 49.6 | — | — | — |
| flylow | max | 65.1 | 27.0 | 2,401 | 19.8 | 37.0 | 41.2 | 20 | 0 | 14.8 | 2.3 | 32.7 | 2,902 | 27.0 | — | — | — |
| pan | extreme | 42.0 | 19.6 | 2,940 | 32.8 | 51.0 | 85.0 | 31 | 0 | 23.0 | 5.5 | 43.9 | 11,277 | 41.7 | — | — | — |
| zoom | extreme | 40.4 | 21.9 | 2,940 | 36.2 | 45.7 | 51.8 | 64 | 0 | 24.1 | 4.4 | 39.6 | 8,426 | 36.7 | — | — | — |
| orbit | extreme | 40.5 | 22.1 | 2,940 | 26.5 | 45.2 | 49.5 | 18 | 0 | 24.0 | 4.3 | 38.7 | 8,983 | 50.2 | — | — | — |
| flylow | extreme | 45.6 | 23.3 | 2,940 | 28.6 | 42.9 | 47.6 | 21 | 0 | 21.2 | 2.6 | 36.7 | 2,941 | 27.3 | — | — | — |
| pan | ultra | 31.7 | 18.9 | 3,715 | 42.5 | 53.0 | 63.1 | 193 | 0 | 31.0 | 5.1 | 45.4 | 11,826 | 43.1 | — | — | — |
| zoom | ultra | 30.7 | 18.0 | 3,726 | 44.5 | 55.5 | 61.5 | 131 | 0 | 31.9 | 4.8 | 47.7 | 8,823 | 37.1 | — | — | — |
| orbit | ultra | 30.4 | 18.3 | 3,726 | 34.9 | 54.7 | 57.9 | 102 | 0 | 32.2 | 4.5 | 46.6 | 9,193 | 50.7 | — | — | — |
| flylow | ultra | 31.4 | 17.7 | 3,726 | 39.6 | 56.6 | 65.8 | 132 | 0 | 31.0 | 3.0 | 49.5 | 2,987 | 27.5 | — | — | — |

### The worst frames of all the passes

| ms | pass | GPU | CPU render | scripts | page msgs ms | messages that frame | camera (x,y,z) | draw calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 121.2 | cam:pan:low | 4.1 | 2.5 | 52.1 | 0.0 |  | 955,618,-406 | 4,371 |
| 85.0 | cam:pan:extreme | 28.7 | 75.1 | 50.4 | 0.0 |  | 416,618,48 | 13,128 |
| 82.4 | cam:pan:extreme | 25.2 | 70.9 | 47.7 | 0.0 |  | 833,618,-303 | 14,360 |
| 65.8 | cam:flylow:ultra | 40.0 | 3.3 | 41.3 | 0.0 |  | -445,16,330 | 3,176 |
| 64.1 | cam:flylow:ultra | 36.8 | 4.5 | 35.2 | 0.0 |  | -39,16,496 | 2,612 |
| 63.1 | cam:pan:ultra | 38.5 | 5.2 | 58.5 | 0.0 |  | -158,618,532 | 12,215 |
| 62.7 | cam:pan:ultra | 37.6 | 5.8 | 133.6 | 0.0 |  | 167,618,258 | 13,189 |
| 61.5 | cam:zoom:ultra | 41.0 | 10.4 | 58.3 | 0.0 |  | 587,1987,856 | 23,976 |
| 60.6 | cam:pan:extreme | 29.4 | 5.1 | 49.3 | 0.0 |  | -145,618,521 | 11,668 |
| 60.6 | cam:zoom:ultra | 34.3 | 4.1 | 43.9 | 0.0 |  | 31,332,195 | 9,594 |
| 60.2 | cam:pan:ultra | 35.1 | 5.4 | 36.7 | 0.0 |  | 382,618,77 | 13,587 |
| 60.1 | cam:flylow:ultra | 35.3 | 4.7 | 54.0 | 0.0 |  | -332,16,431 | 3,703 |

## Where the memory is (MB)

|  | menu | city built | drawn, low | drawn, medium | drawn, high | drawn, max | drawn, extreme | drawn, ultra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Windows: game private** | — | — | — | — | — | — | — | — |
| **Windows: web view private** | — | — | — | — | — | — | — | — |
| **Whole card in use** | — | — | — | — | — | — | — | — |
| **Godot on the card** | 83 | 59 | 1,405 | 1,784 | 1,659 | 2,401 | 2,940 | 3,715 |
| textures | 55 | 31 | 834 | 1,176 | 1,041 | 1,714 | 2,204 | 2,910 |
| buffers | 13 | 13 | 485 | 507 | 517 | 572 | 622 | 690 |
| **The game's process** |  |  |  |  |  |  |  |  |
| private, all of it | 2,889 | 5,107 | 8,105 | 8,414 | 8,770 | 9,039 | 10,073 | 10,972 |
| code's heaps, in use | 549 | 2,454 | 3,110 | 3,142 | 3,156 | 3,159 | 3,176 | 3,173 |
| code's heaps, held | 590 | 2,685 | 3,645 | 3,672 | 3,680 | 3,677 | 3,697 | 3,700 |
| buffers shared with the card | 1,673 | 1,471 | 2,924 | 3,083 | 3,406 | 3,703 | 4,415 | 5,638 |
| other blocks over 64 MB | 771 | 1,096 | 1,750 | 1,870 | 1,889 | 1,862 | 2,184 | 1,850 |
| 1 to 64 MB | 407 | 2,495 | 3,376 | 3,406 | 3,421 | 3,418 | 3,416 | 3,422 |
| under 1 MB | 12 | 15 | 17 | 17 | 17 | 18 | 18 | 19 |
| charged but not in the address space (video) | 26 | 31 | 37 | 37 | 38 | 39 | 41 | 43 |
| **Meshes and instances** |  |  |  |  |  |  |  |  |
| world: buildings | — | 137 | 151 | 151 | 151 | 151 | 151 | 151 |
| world: parts on buildings | — | 90 | 92 | 92 | 92 | 92 | 92 | 92 |
| streets | — | 56 | 81 | 81 | 81 | 81 | 81 | 81 |
| people | — | 34 | 34 | 34 | 34 | 34 | 34 | 34 |
| flow | — | — | 10 | 10 | 10 | 10 | 10 | 10 |
| world: props | — | 5 | 6 | 6 | 6 | 6 | 6 | 6 |
| world | — | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| nodes | 26 | 29,088 | 32,624 | 32,624 | 32,624 | 32,624 | 32,624 | 32,624 |

The heaps' held memory is inside the blocks listed under it, so the lines do not add up to private.

## Page → Godot messages, whole run

| type | count | KB | Godot parse+handle ms total | Godot worst ms | page build ms total (bridge.ts) |
| --- | --- | --- | --- | --- | --- |
| city | 1 | 4,044 | 9506.0 | 9506.0 | — |
| signs-d | 37 | 2,484 | 1618.2 | 230.4 | — |
| dyn | 38 | 504 | 1347.9 | 46.2 | — |
| signs | 1 | 362 | 593.3 | 593.3 | — |
| finishes | 37 | 1,461 | 584.8 | 207.1 | — |
| bench-cam | 24 | 2 | 417.4 | 38.0 | — |
| eng | 168 | 107,533 | 186.2 | 63.1 | — |
| eng-month | 37 | 3 | 184.9 | 7.3 | — |
| sky | 38 | 4 | 148.6 | 19.5 | — |
| bench-save | 15 | 749 | 104.8 | 13.0 | — |
| vacancy | 38 | 551 | 38.7 | 1.7 | — |
| toggleFullscreen | 1 | 0 | 31.3 | 31.3 | — |
| bench-seg | 10 | 1 | 30.6 | 26.0 | — |
| graphics | 1 | 0 | 20.8 | 20.8 | — |
| market | 33 | 4 | 17.1 | 0.8 | — |
| phase | 4 | 0 | 14.1 | 10.5 | — |
| bench-part | 3 | 0 | 10.6 | 7.7 | — |
| pause | 75 | 2 | 4.9 | 0.2 | — |
| clear | 1 | 0 | 2.9 | 2.9 | — |
| eng-log | 1 | 0 | 0.3 | 0.3 | — |
| eng-hello | 1 | 0 | 0.1 | 0.1 | — |
| ready | 1 | 0 | 0.1 | 0.1 | — |
| sel | 1 | 0 | 0.0 | 0.0 | — |
| display | 1 | 0 | 0.0 | 0.0 | — |
| lensdata | 1 | 0 | 0.0 | 0.0 | — |
| owned | 1 | 0 | 0.0 | 0.0 | — |
| names | 1 | 0 | 0.0 | 0.0 | — |
| ui | 1 | 0 | 0.0 | 0.0 | — |
| marks | 1 | 0 | 0.0 | 0.0 | — |
| photo | 1 | 0 | 0.0 | 0.0 | — |
| orbitLens | 1 | 0 | 0.0 | 0.0 | — |

| bridge.ts work | calls | ms total | worst ms |
| --- | --- | --- | --- |

