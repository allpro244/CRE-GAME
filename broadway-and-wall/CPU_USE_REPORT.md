# CPU use in the desktop app: measured (2026-12-17)

Question (owner): when the desktop app plays a month and draws the city, does it use the PC's cores well, or do
cores sit idle, work run twice, or work block other work?

**Short answer: no.** A month runs on one core. The desktop app uses fewer cores than the browser build did: it lost
the land-price helper cores (about -14% a month in the browser) and the month played ahead while the player reads.
Each month the 36 MB state is encoded, sent and parsed six times between the page, Godot and the engine, and about
0.8 s of that runs on Godot's main thread. Two steps run slower in native Rust than in TypeScript.

Test case: Great City (giant) x Metropolis, 6,254 lots, the harnesses' reference map seed (`test/city.mjs`), economy seed 777, a
state after 12 months (164 firms, ~600 listings, 36.2 MB of JSON). Machine: this cloud container, 4 cores of an
Intel Xeon at 2.1 GHz. The owner's PC (Ryzen 7 9800X3D, 8 cores / 16 threads) will be faster per core; the shares
should hold. Godot was used here only for CPU timings (JSON), never for frame rate.

## 1. What runs on which thread

### During a month (native engine on, the default)

| thread | process | what it does | busy? |
|---|---|---|---|
| `bw-engine` | Godot | the whole month: every step, one after another (`engine-gd/src/lib.rs`) | 100% for the month |
| Godot main | Godot | draws at 12 fps (the page sends `pause` while the clock runs, `bridge.ts`); parses the page's `state_hold` message and stringifies the `state_held` answer (`shell.gd _on_ipc`, `_send`) | light, plus two long stalls (below) |
| Godot render / workers | Godot | the renderer at 12 fps | light |
| page main | WebView2 | stringifies the state, wraps it in a message, parses the answer twice, holds it again in its own WebAssembly engine (`nativeMonth.ts`, `adoptInPage`) | ~0.7-1 s a month |
| sim workers, helpers | WebView2 | **none start**: `primeAhead` and `monthCore` skip them when the native engine is on (`simClient.ts`) | idle |
| everything else | | | idle |

On a 16-thread 9800X3D that leaves **about 14 of 16 hardware threads idle** for the whole month. The browser build
on the same PC uses the month's worker, up to 7 helper workers for land prices, and a second worker closing the next
month ahead.

Confirmed in code: `engine-rs` and `engine-gd` start no threads besides `bw-engine` (no rayon, no
`std::thread` outside `engine-gd`); the engine's state is 24 `thread_local!`s in `engine-rs/src`.

### During a frame (city view, no month running)

Godot main thread, every frame: `shell.gd _process` (engine poll, label projection, hover pick), `city.gd`,
`life.gd` driving `traffic.gd` and `people.gd` (cars and walkers stepped in GDScript, the lane queues re-sorted every
frame), `streets.gd`, `atmosphere.gd`. Nothing uses `WorkerThreadPool` or `Thread`. The renderer is Forward+ with
TAA and an 8192 px shadow map. **V-sync is off in `project.godot` and `Engine.max_fps` was 0**, so an idle city
view drew as many frames as the machine allows: 221-1,032 fps on the owner's PC (CITY_TEST.md), one core and the
GPU at full load to show a still picture.

What each part of the frame costs on the PC is already measured by the benchmark's "parts off" passes (BENCH.md);
no PC run has been sent back yet, so this report has no per-part frame numbers.

## 2. Measured time for each part

### A native month, entry by entry (`tools/native-bench`, 2 runs, identical states both times)

Whole month: **8.4-8.5 s** natively. TypeScript on the same state: 10.5 s (Node, one core).

| step | native ms | share | TypeScript ms (profile) |
|---|---|---|---|
| tickHouseholdRegister | 3,080 | 36% | 2,046 |
| tickOffTape | 1,861 | 22% | 900 |
| tickRivals | 1,225 | 14% | 1,946 |
| reviewTape | 989 | 12% | 1,459 |
| refreshListings | 441 | 5% | 433 |
| tickStreetRolls | 342 | 4% | 732 |
| tickCityGrowth | 145 | 2% | 401 |
| the other ~90 steps | 384 | 5% | |
| garbage collection | none | | 1,500 |

TypeScript times are from a V8 CPU profile (inclusive, with the profiler's overhead), for comparison only.
**`tickHouseholdRegister` is 1.5x slower natively and `tickOffTape` 2.1x slower** than in TypeScript: about 2 s a
month that is a port problem, not a language one (RUST_PORT_PLAN.md already flagged `tickOffTape` and `reviewTape` on
the small town; `reviewTape` has since become faster natively).

### The state's trips each month

| where | what | ms |
|---|---|---|
| page main | `JSON.stringify(state)` | 260 |
| page main | the state wrapped in the `{t:"eng"}` message (escaped again) | 199 |
| Godot main | `JSON.parse_string` of that 38.7 MB message | **347** |
| bw-engine | `state_hold` (parse into Rust) | 157 |
| bw-engine | the month | 8,450 |
| bw-engine | `state_held` (out) | 90 |
| Godot main | `JSON.stringify` of the `{t:"eng-r"}` answer | **451** |
| Godot main, benchmark only | the same stringify again for its size (`pcb.note_out`) | ~450 |
| page main | parse the answer message | 93 |
| page main | `JSON.parse(state, rsReviver)` | 214 |
| page main | the same text held again in the page's WebAssembly (`ifaceAdopt`) | not measured here; ~160+ (native `state_hold` is 157) |

About **1.6 s of CPU a month goes to moving the state**, ~0.8 s of it on Godot's main thread in two single frames
(the city freezes for ~0.35 s and ~0.45 s). In a Year or Skip span this repeats every month: `nativeSpan` sends the
state in and out for each month, though the engine already holds the month it just played.

Town load (`parcels_load` + `adjacency_load`, only when lots are cut): 15 ms natively.

### Can more engine threads run? (`tools/native-bench`, THREADS=1,2,3)

Each thread loads its own town and state (the `thread_local!`s isolate them) and plays the same month:

| engine threads | wall | every thread's month identical, byte for byte, to one thread's |
|---|---|---|
| 1 | 9,066 ms | yes |
| 2 | 9,213 ms | yes |
| 3 | 9,502 ms | yes |

They scale almost perfectly (+5% at 3 threads on 4 cores): memory bandwidth is not the limit, and a second engine
thread is safe today with no change to the engine.

## 3. Cores idle

- During a month: ~14 of 16 hardware threads on the owner's PC (1 engine thread, Godot and the page nearly idle
  apart from the state's trips).
- Between months, while the player reads: all but Godot's main thread. The browser build used this time to close the
  next month ahead; the desktop app does not (`primeAhead` returns when the native engine is on).
- In the city view: the opposite fault. Godot's main thread ran flat out for frames nobody needs (fixed, see 5).

## 4. Work done twice

1. **The state is held twice**: natively (the month) and in the page's WebAssembly (`?iface=rs`, the screens'
   synchronous reads). Two copies of a 36 MB state, and a second parse every month. Known and by design for now
   (RUST_PORT_PLAN.md phase 6, item 3), but it costs ~0.2 s a month and the memory.
2. **The state is JSON-encoded inside JSON** both ways, and parsed on Godot's main thread only to pull one string out.
3. **The state is sent in again each month** although the engine still holds the state it returned, unless the
   player acted in between.
4. **The engine's code is loaded twice**: native (engine-gd) and the 13 MB typed WebAssembly on the page. From the
   code, a *second* WebAssembly load in the page happens only if a sim worker starts (a month the native engine could
   not play, or `primeAhead` firing before `eng-ready` arrives); each such worker, and each helper, fetches its own
   13 MB copy. Not reproduced here (no WebView2). The benchmark now records it (see 6).
5. The benchmark stringifies every outgoing message twice (`pcb.note_out`), inflating its own month times by ~0.45 s.

## 5. Fixes, ranked by gain per day of work

| # | fix | expected gain | cost | behaviour change? |
|---|---|---|---|---|
| 1 | **Cap the city's frame rate at the screen's refresh** outside the benchmark (**done in this PR**, `shell.gd _apply_pause`) | idle city view: from 221-1,032 fps to the monitor's rate; a core and most GPU power freed. Months are unchanged (already 12 fps) | 0.1 day | none (the benchmark stays uncapped) |
| 2 | **Play the next month ahead natively** (**done**, section 9): a second engine thread (`bw-engine-ahead`) starts the month after the settled state; Advance on the same state takes its answer | Advance after a normal read: ~8.5 s to near 0. Proven safe above (two engines, identical months) | 2-3 days | none |
| 3 | **Fix the two slow native steps** (**done**, section 8: month 8.4 s to 4.7 s) (`tickHouseholdRegister`, `tickOffTape`): profile, find the memo or index TypeScript keeps and the port rebuilds | ~2 s of 8.5 s, ~24% of every month and span | 2-4 days | none (rs-step / rs-drive prove it) |
| 4 | **Stop the JSON-in-JSON on Godot's main thread** (**done**, section 9): `engine_link.gd` hands the page's raw message to `BwEngine`, which parses it and writes the answer message on the engine thread; and `pcb.note_out` measures the length once | ~0.8 s of Godot main-thread stalls a month gone (two frozen frames), ~0.45 s more under the benchmark | 1 day | none |
| 5 | **Keep the state held across months** (**done**, section 9): skip `state_hold` when the page's state is the one the engine returned (no action since); in spans, play month after month on the held state and send out only what the stop rule reads | ~0.7 s a month (page stringify, wrap, Godot parse, hold); more in Year and Skip | 1-2 days | none |
| 6 | **Land prices on helper engine threads** (the browser's option 2 step 1, natively): N threads with the town and the land market price their share of lots as the firms' turn opens | ~10-15% a month (the browser's measured -14%) | 2-3 days | none (`helpers-determinism` style check) |
| 7 | **Households' search in parallel**: 36% of the month. If the scoring of flats is read-only and the choices are applied in a fixed order afterwards, the scoring can split across threads with identical results | up to ~25-30% of the month; unknown until the step is read | 3-5 days to find out and build | none if the split is exact |
| 8 | **Traffic and people off the main thread** (`WorkerThreadPool` for `traffic._step` / `people._step`, or a compiled step) | unknown until the PC benchmark's `life` / `traffic` / `people` passes come back | 2-4 days | none |
| 9 | **Firms decide at the same time** (ENGINE_SPEED_OPTIONS.md option 2) | firms' steps are ~48% of the native month; ~1.5x on a late month | weeks | **yes, needs the owner's approval** |

Suggested order: 2, 3, 4, 5 (all exact, together about a week, and a month click would go from ~10 s of wall time to
near instant when the player reads, and to ~6 s when they do not), then 6 and 7, then the PC frame data for 8.

## 6. What this PR changes

- `shell.gd`: the frame cap (fix 1).
- `engine-rs/src/month/runner.rs`: an opt-in timer for each entry of the month (`profile_start` / `profile_take`).
  Off unless a bench turns it on; it only reads the clock. The shipped WebAssembly does not include it (the month
  module is behind `typed-state`, so the pkg stamp is unchanged).
- `tools/native-bench`: brought up to date (the runner has no `firmsYield` entry any more) and now times a whole
  month entry by entry and runs 1..k engines side by side with a byte-for-byte check.
- `src/godot/bench.ts`: the start-up record now carries `page_cores`, `sim_helpers` (sim workers started, 0 expected
  under the native engine) and `page_wasm_fetches` (how many times the page fetched the typed WebAssembly).

## 7. For the owner

One PC benchmark run would fill in the frame side: Benchmark.cmd (30 min, BENCH.md), then send the zip.
It gives the cost of traffic, people and every other part of the frame on the real machine, and the new start-up
fields answer whether the WebAssembly loads twice there.

## How to repeat

```
pnpm engine
mkdir -p out/g12 && OUT=out BW_SIZE=giant BW_DENSITY=metropolis node --max-old-space-size=8000 tools/native-bench/dump-giant.mjs 12
cargo build --release --manifest-path tools/native-bench/Cargo.toml
THREADS=1,2,3 tools/native-bench/target/release/native_bench out/g12 '["<bbl>", ...]'
```

## 8. Fix 3 done (2026-12-17): the two slow native steps

Callgrind on the native month showed both steps spent their time looking things up, not computing:

- **`JsMap::set` with a numeric key** (households' `match_jobs`): JavaScript keeps integer keys first, so the entry
  is inserted in place, and the map's key index was then thrown away. The next lookup rebuilt it, cloning every key.
  That was 47% of the two steps. Now the index is updated in place (`state/mod.rs`).
- **The desks' calls** (`deskcalls.rs`, inside `tickOffTape`): the candidates seen, the firm's own deeds, the
  month's deed reads, the listed and building lots were plain lists searched end to end, ~146,000 times a month.
  They are now hash sets and maps. Nothing walks them in order, so the answers are the same.

| step | before | after | TypeScript |
|---|---|---|---|
| tickHouseholdRegister | 3,080 ms | 812 ms | 2,046 ms |
| tickOffTape | 1,861 ms | 985 ms | 900 ms |
| **a whole native month** | **8.4 s** | **4.7 s (-44%)** | 10.5 s |

Same months: `test/rs-step.mjs` (the two steps against TypeScript, 12 months, two seeds) and `test/rs-drive.mjs
--held` (whole held months against TypeScript, 6 months, two seeds).

## 9. Fixes 2, 4 and 5 done (2026-12-17)

**2. The month ahead.** engine-gd now runs a second engine thread (lane 1, `bw-engine-1`), with its own town and
held state. Once the game settles, the page (`simClient.ts primeNativeAhead`) has it play the next month and keeps
only the text. A Month click on that same state uses it (`where` reads `native-ahead`). Any change to the state
throws the guess away, and with it lane 1's town, because a thrown-away month may have cut lots that no real month
cut. Nothing on the page changes until a guess is used. With a typical read longer than a month (4.7 s), Advance
answers at once.

**4. The state's JSON off Godot's main thread.** The page's `{t:"eng"}` message goes to the engine thread
unparsed (`engine_link.gd handle_raw`, engine-gd `submit_raw`). It is parsed there, and the whole `{t:"eng-r"}`
answer is written there, so Godot's main thread only forwards strings. That removes the ~0.35 s and ~0.45 s frozen
frames. The benchmark now stringifies each outgoing message once.

**5. The state stays held.** A month played from the very object the last native month returned (no action since)
skips sending the state in again: the page's stringify (~0.26 s), the message wrap (~0.2 s) and the engine's parse
(~0.16 s). Every month of a Year or Skip gets this too.

Same months, proved against TypeScript:

| proof | what | result |
|---|---|---|
| `test/native-month.mjs --ahead` | 24 months played ahead on a second engine instance and used, 12 guesses from other states played and thrown away between | 0 differ |
| `test/native-month.mjs --chain` | 24 months, each from the state the engine still held (sent in once a seed, not once a month) | 0 differ |
| `test/native-month.mjs` | 24 months and 4 spans (1 stopped early on an LOI) | 0 differ |
| `tools/engine-gd-test.mjs` | headless Godot: 29 calls through the raw path, lane 0 and a whole month on lane 1 | byte for byte as WebAssembly |

Not measured here: the real gain on the owner's PC (WebView2, Windows). The next `bench.ps1` run shows it: the
months' `eng-month` lines carry `ahead`, and the `eng` messages' Godot handling time drops to near zero.

## 10. Round 3 (2026-12-17): a late game, and two cheap fixes

Great City x Metropolis, seed 777, states saved by `tools/native-bench/dump-giant.mjs 12 60 120`, timed with
`tools/native-bench` (4-core cloud host; compare rows measured back to back only).

| state | native month | biggest steps |
|---|---|---|
| month 12 | 5.05 s | rivals 1.20, review tape 0.91, off tape 0.88, households 0.74 s |
| month 60 | 5.68 s | rivals 1.37, review tape 1.04, households 0.97, off tape 0.84 s |
| month 120 | 5.62 s | rivals 1.17, households 1.05, off tape 1.04, review tape 1.00 s |

The native month grows ~12% from year 1 to year 5 and then holds: the growth the owner's PC showed (7 to 8.4 s) is
mostly outside it (the state's trips and copies, fixes 4 and 5). The held state grows 36 to 53 MB, so hold and out
(150 to 230 ms, 94 to 133 ms) grow with it.

Fixes (month 60, four months each, back to back):

| change | month |
|---|---|
| main | 5.52 s |
| a lot's house broker remembered (a pure function of seed and lot, 7% of the month in callgrind) | 5.40 s |
| and the households step's maps on FxHash instead of SipHash (922 to 705 ms) | 5.08 s (-8%) |

Neither can change a result: the broker is the same function, remembered per seed; std's maps already iterate in a
random order per run, so nothing could depend on their order.

Left, by callgrind on month 60: `min_equity` / `deployable` 9% (already remembered in a scope that mirrors the
TypeScript; widening it needs proof the state did not change between calls), `bills_of` 9% (marks every loan near
maturity on each call), string compares 10% (`holder_of`, `desk_sums` and `rows_of` scan every city loan per firm:
an index by obligor would serve all three), `pow`/`exp`/`log` 9%.

Proofs: `test/rs-step.mjs --steps tickHouseholdRegister,tickRivals,reviewTape,tickOffTape --months 12`, 936 replays,
every value as TypeScript; `test/rs-drive.mjs --held --months 6 --seeds 550991,12007`, the months Rust drives are
the months TypeScript plays.

## 11. What can run side by side (2026-12-17, map only, nothing changed)

From the month-60 callgrind profile (section 10). The rule: a month byte for byte the same on 1 core or many.

| step | share of month | random draws | side by side? |
|---|---|---|---|
| households | ~17% | one stream, 170 draw sites, household by household | no, not without a stream per household (plays differently: owner's call) |
| bid rounds (`bid_round`: every firm's bid on a listing; called from the firms step and the review tape) | ~21% | none | **yes**: each firm's room, ticket, limit and bid only read the state; the bids are then sorted, which fixes the order |
| firms step, outside its bid rounds | ~10% | some | later, case by case |
| review tape, outside its bid rounds | ~8% | some | later |
| off-tape deals | ~12% | some | later |
| desk calls (one closure, 300,000 calls) | ~5% | none seen | candidate after the bid rounds |

What stands in the way of the bid rounds, all in engine-rs's per-thread data (25 `thread_local!`s):
- loaded data a worker thread would not have: the town's geometry (`lots.rs GEO`), the land markets (`land/mod.rs MARKETS`), the owners' register (`owners.rs REG`), held as `Rc` (one thread only); they need `Arc` or a copy per worker;
- one flag that changes results: `dealview.rs OUTSIDE` (a scope counter read by the bids) must be passed to the workers;
- caches that are safe to rebuild per worker (same values, only cost): `ROOM_MEMO`, `FOUND`, `BROKER_OF`, `LAND_PSF`, `KERNELS`, `POWS`, `LOC_MEMO`, the town snapshot;
- `looks` (the tape look book) is written per firm inside the loop: its writes must be gathered and applied in firm order afterwards.

Plan: a pool sized to the machine (cores minus one for Godot, minus one for the panels), first used for the per-firm part of `bid_round` with the results put back in firm order, proved by running every month with 1 worker and with N and comparing the state byte for byte (`native-bench THREADS` already compares months). Expected: the ~21% shrinks toward 21%/workers, so at most ~15-18% off the month on 8 cores, plus whatever the next candidates give.

## 12. Round 4 (2026-12-18): three lookups done once

Exact counts (callgrind, the month at month 60, instructions): main 77.43 G, after 73.96 G (-4.5%). Wall-clock
timing on the cloud host swings ±5%, so rounds this size are measured by instruction count from now on.

- `base_register`'s memo key: numbers compared, not formatted into text at every call (-2.4%).
- the flats step: the deeds' owners indexed once, not found by a walk per flat.
- the land listings: the firms' deeds gathered once, not walked for every lot in the town.

Proofs: rs-step tickStreetFlats, refreshListings, tickOffTape, reviewTape (936 replays) and rs-drive --held
(2 seeds, 6 months) match TypeScript.

Left: `desk_sums` / `rows_of` and `holder_of`'s `firm_owned` scan every firm or loan per call (~5%); a shared
index needs to know when the loans or deeds change, which nothing tracks yet.

## 13. Round 5 (2026-12-22): who owns a deed, looked up

Great City x Metropolis, map seed 20261216, economy seed 777, 4-core cloud host, before and after played in turn
(relative numbers only):

| months | before | after |
|---|---|---|
| 13 to 15 | 3.91 s | 2.90 s |
| 120 to 121 | 5.45 s | 4.45 s |

- "Which firm owns this deed" walked every firm's list of deeds, in about 60 places. `state::firm_of` reads one
  index of the street's deeds, built again only when some firm's list (`Rival.bbls`, a `Deeds`) has changed.
- `JsMap`'s key index is one flat table of hashes and places, not a map of copied keys: cheaper to build, to copy
  with the state and to ask. A test holds it against a plain walk through 18,000 random edits.
- Remembered: a building's rent bands by score (`rent.rs`), `Math.pow` by its two numbers' bits (`month/pows.rs`), a
  holder by id, the land market's reading of the economy.
- The household register's commute sums no longer look a firm up for every block.

**Measuring and proving a month** (the older `tools/native-bench`, rs-step and rs-drive are gone):

```
node tools/month-bench.mjs /tmp/town
cd engine-rs
cargo run --release --features typed-state --bin month-bench -- new /tmp/town
cargo run --release --features typed-state --bin month-bench -- play /tmp/town /tmp/town/m000.json 12 --fp after.txt
```

`--fp` writes each month's fingerprint of the whole state's text; the same command on the main you branched from
writes the "before" to compare. `--save <dir> --at 60,120` keeps the states of an aged game to start from, `--steps`
times each step of the month.

Proof of this round: 28 months of the Great City (12 from the start, 10 from month 60, 6 from month 119) and the five
saved games of `regress`, every byte as main plays them.

## 14. Round 6 (2026-12-22): the month on several cores

`engine-rs/src/month/lanes.rs` keeps a few threads from one batch to the next and shares a pure calculation out over
them: the cores less two (one for Godot, one for the panels), eight at most, one in the browser's engine. The answers
come back in the list's order and are added up on the month's own thread, so a month is the same on any PC.
`lanes::read` lends a thread what the month has already read of the held state (skylines, the town's demand, the
rooms); a read that the month would not have made at that point is never made early, since the first read of a block
fixes it for the month. `BW_LANES=1` turns the threads off.

Shared out: every bidder's price in a round, firms' tickets and room, the desks' reading of the market, the review of
listings, marks, own sites, the land queue, street buildings and rents, the household register's
distances and reserves. Waste removed on the way: keys formatted only to be compared, whole lots resolved for one
field, the market made again for every deed, the month's lists walked per firm.

Same city and seeds, 4-core cloud host, each build played in turn (relative numbers only):

| months | round 4 (main on 2026-12-21) | round 6, one core | round 6, four cores |
|---|---|---|---|
| 13 to 15 | 3.83 s | 2.18 s | 1.54 s |
| 120 to 121 | 5.85 s | 3.39 s | 2.63 s |

Proof: the 28 Great City months and five saved games of section 13 on one, three and four cores, every byte as main
plays them; a new Great City, every byte; `tests/listing_reads.rs` holds one core against 2, 4 and 8 in fresh
processes. A test build with debug assertions works many of the shared answers out the old way too and stops on a
difference.

## 15. After the engine: the month's state on its way to the page (2026-12-22)

The engine answers a month with the whole state, about 35 MB of text. The web view add-on hands the page each message
as a script with the message in it, and `post_message` writes it there as a string inside a string: the browser reads
one string that long at worse than linear cost, and the page then parses the message around it. The page now says it
can join parts (`parts` in its calls), the engine's own thread writes a long answer as messages of a megabyte
(`engine-gd/src/answer.rs`), and `shell.gd` posts each as the object it is (`eval`).

A 37 MB state in real Chrome on the cloud host, from script to text in hand:

| | whole (main) | in parts |
|---|---|---|
| time on the page's thread | 655 to 790 ms | 157 to 209 ms |
| the longest single pause | the whole of it | 32 to 38 ms |

The text is the same (`answer.rs` tests; `test/engine-batches.mjs`; a 9 MB saved game through headless Godot with the
real `engine_link.gd` and engine, on both engine threads at once). An older page or engine keeps the whole message.

## 16. Memory (2026-12-22): where it goes at the Great City

Great City x Metropolis, map seed 20261216, economy seed 777. **PC** is the owner's machine at 2560x1440: before this work,
and the benchmark of 2026-12-22 (build 0184cfaf4). **Cloud** is measured on a machine with no graphics card. **Computed** is
worked out from the two; the next PC benchmark checks it. MB unless marked.

**What the PC benchmark says**, the whole game's private memory (the web view apart):

| Great City, new game | Before | PC, 2026-12-22 | Since then (computed) |
|---|---|---|---|
| Menu | 2,700 | 2,925 | about 1,900 (#1859) |
| High | 8,600 to 9,500 | 8,253 | about 8,220 (#1858) |
| Ultra | 11,400 to 11,600 | 10,431 | about 10,290 (#1858) |
| Ultra after 72 months | | 10,972 (build b53cb6dc5) | |
| Highest of the whole run | | 11,276 | |

It is less than the first estimates here promised (6.9 to 7.8 GB at High, 9.8 at Ultra). About 600 at Ultra is not explained.
Where the 8,253 at High is:

| Part, PC | MB |
|---|---|
| Buffers shared with the graphics card | 3,559 (5,617 at Ultra) |
| Code's own data in use, about 1,390 of it the shader copy below | 2,879 |
| The rest: the drivers', Windows' and freed memory not given back | about 1,800 |

The shared number follows everything the card holds, to about 30 MB at every quality, so what is freed on the card is freed
twice. It is 1.3 to 2.1 GB more than Godot counts; half-empty 256 MB blocks are at least part of that.

Windows charges the game for what it puts on the card as well: private memory rises about 1:1 with Godot's video count.
So most of the 6 GB was buffers and textures, counted twice. Part by part, as worked out before that benchmark:

| Part, High, city standing | Before | After | From |
|---|---|---|---|
| Mesh and instance buffers on the card | 1,587 | about 490 | PC, then cloud (1,466 to 373) |
| Textures on the card | 2,171 | about 1,720 | PC, then computed |
| Godot's copy of every compiled shader (RAM) | about 1,500 | the same | cloud |
| Godot's own data: nodes, lists, script tables (RAM) | 793 | 698 | cloud |
| The Rust engine, both lanes, month 12 | 132 | 84 | cloud |
| Panels (WebView2's page process), month 22 | 838 | 405 to 441 | cloud |

The 6 GB target is not reached yet. The shader copy is the largest thing left.

**At the menu (2.7 GB on the PC).** 1,138 MB was video: screen buffers for a 3D view nobody saw, drawn at the full look
behind an opaque start screen. #1761 let them go again, and Godot's own count fell by about 950, but the process kept the
memory (2,925 on the PC). #1859 never takes it: the sky drawn at launch is small until a town stands. Held at the menu in the
cloud at 2560x1440: 1,536 before, 512 after; the most at launch 2,739 before, 512 after.

**The 600 MB at Ultra, looked for again (2026-12-25, cloud, 2560x1440, software Vulkan).** About 270 of it is room the driver was asked
for and nothing uses. Godot takes memory on the card in blocks of up to 256 MB and counts only what is in them:

| MB | Godot counts | Asked of the driver | Between |
|---|---|---|---|
| Menu | 103 | 256 | 153 |
| Great City, High | 1,862 | 1,989 | 127 |
| Great City, Ultra | 4,194 | 4,593 | 399 |

The other 330 were not found.

**The next PC benchmark will read higher at Ultra than the table above says.** Its build (22 December, 03:53) is from before the designed
buildings (#1871 and on). A block keeps its finest level as far as the quality draws it (`mason.gd REACH`: 330 m at High, 520 at
Ultra, 110 m ahead of the camera, and 260 m past that on the way out). Standing over downtown at 450 m, their meshes take 626 MB on
the card at High and 1,092 at Ultra, of 832 and 1,348 MB of buffers in all. Letting go of blocks sooner would free some of it,
and build them again on the way back: not changed.

**The instance lists kept twice are gone (2026-12-25).** With TAA on, Godot gives every list room for two and never takes it back.
`world.gd _filled` now writes a still list straight into a single one. It is worth 15 MB with every block of the Great City rebuilt, not
the 92 once worked out: there were a million boxes then and there are 268,000 now. `tools/check-lists.gd` holds it.

**Ultra's extra 1.9 GB** is screen buffers, most of it from drawing at twice the width and height: the picture itself 1,205, bounce
light (SDFGI) 568, TAA's history 337, screen-space light 294, reflections 188, glow 188 (computed at 1440p; High has 345 in
all). All of them are used on screen. Half-size bounce light would save 170 but changes 2% of pixels visibly, so nothing was
cut there. What did go is empty room: Godot keeps space for 512 lamps in every small tile of the view, and the town has no
lamps, two probes and one decal (its lit windows and street lamps are drawn by the shaders). 32 is the least Godot takes: 18 where
it took 158 at Ultra, 5 for 40 at High (#1858).

**What landed**

| PR | What | Saves |
|---|---|---|
| [#1766](https://github.com/allpro244/CRE-GAME/pull/1766), [#1771](https://github.com/allpro244/CRE-GAME/pull/1771) | mouldings as shared shapes; instance lists held once; upload buffer stops at 32 MB | 1,065 on the card, 1.2 GB of process RAM |
| [#1761](https://github.com/allpro244/CRE-GAME/pull/1761) | no city-sized screen buffers before a city | about 950 at the menu |
| [#1753](https://github.com/allpro244/CRE-GAME/pull/1753) | reflection atlas sized for the probes the city has | 450 on the card |
| [#1769](https://github.com/allpro244/CRE-GAME/pull/1769), [#1773](https://github.com/allpro244/CRE-GAME/pull/1773), [#1778](https://github.com/allpro244/CRE-GAME/pull/1778) | state text at one byte a letter; the panels let go of old months | about 400 in the page |
| [#1789](https://github.com/allpro244/CRE-GAME/pull/1789) | an owned building's 3D view lets go of its month | 26 to 28 for each month it is opened, without limit before |
| [#1759](https://github.com/allpro244/CRE-GAME/pull/1759) | the engine's second lane lets go of a played month | 48, more in a long game |
| [#1859](https://github.com/allpro244/CRE-GAME/pull/1859) | a small sky at launch, so the menu never takes a city's screen buffers | about 1,000 at the menu |
| [#1858](https://github.com/allpro244/CRE-GAME/pull/1858) | light buffers with room for 32 lamps, not 512 | 140 at Ultra, 80 at Extreme, 35 at High and Max |
| [#1755](https://github.com/allpro244/CRE-GAME/pull/1755), [#1836](https://github.com/allpro244/CRE-GAME/pull/1836) | the breakdown itself: `--mem`, and the PC benchmark's memory table, with Godot's heap, the shader copy and the process heap | |

**The panels in a long session.** The page held no old months (75 to 120 MB in use at any month), yet its process grew to
4 GB and died on Windows. Godot hands it each 1 MB part of a state as a script, and Chrome keeps the scripts it compiled,
text and all, for several collections: two copies of every part. Each month and each purchase left about 70 MB behind.
`shell.gd` now turns that cache off for the web view (`test/page-parts.mjs`).

| Great City, MB | Cache on | Off | From |
|---|---|---|---|
| 1,000 parts of 1 MB, highest heap | 2,001 | 87 | Windows, the real add-on |
| The same, web view process | 2,188 | 104 | Windows, the real add-on |
| 50 purchases, page process at its highest | 3,988 | 1,080 | cloud |
| 50 purchases, seconds | 205 | 144 | cloud |
| 10 months back to back, page process at its highest | 1,603 | 1,009 | cloud |
| 10 months, seconds for the whole run | 65.6 | 65.0 | cloud |

The setting is a browser argument (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, `--js-flags=--no-compilation-cache`). Microsoft
does not promise to keep such arguments, and WebView2 ignores them when the game is run as an administrator. In both cases
the page is as it was before, no worse.

**A long game** (Great City, 26 to 29 years, real page and engine on Windows, 5 runs): the page's memory after a clean-up goes
from about 100 to 260 to 350, and the game's process from 1,284 to about 1,490 (no city drawn). None of the five ran out of memory.
The state's text grows from 54 to 113 to 191 million letters, nearly all of it the household register: it is written at its
whole room, and that room doubles when it is full: 80 became 144 million letters inside a year, against about 1 in others.

**The shader copy.** Godot's Vulkan driver keeps an unpacked copy of every shader variant (re-spirv, used to fix a variant's
settings before the graphics driver sees it) for as long as the game runs. The city has 48 surface shaders with 28 variants
each: 28 to 40 MB a shader, 173 for the walls. It is the same for a hamlet and a Great City, and about 33 to 144 MB at the
menu. There is no setting for it. Turned off with a developer flag (`--generate-spirv-debug-info`, which costs its own
memory, so it is a test and not a fix):

| High, small town, cloud | With the copy | Without |
|---|---|---|
| Shader copy | 1,413 | 0 |
| Town built and first frames, 3 runs each | 34 to 40 s | 17 to 23 s |
| Street, evening and skyline pictures | | 0 pixels differ |

Merging twin shaders was looked at: only three pairs of plain materials are close, and their meshes carry colours that would
start to show. Removing the copy needs one line changed in Godot and our own Windows build of it. Not now (owner,
2026-12-22). From the cloud figures, `heap_used` near 2.3 GB with the city standing means the copy is there, near 1 GB means
it is not. The PC had 2,452 with the city built: it is there.

**Not taken, because the picture would change:** compressing the clothes and wall textures (about 460 on the card and 460
in RAM), half-size bounce light at Ultra (170).

**Not tested:** #1858 and #1859 on a graphics card, and whether a graphics driver compiles as fast without the shader copy.

**To measure again:** the PC benchmark prints the split at the menu, the city, each quality and the end
(`godot/mem.gd`, `engine-gd/src/memory.rs`); `--mem` prints it once a town is built. `heap_used` less the scene's own share
is where the shader copy shows on Windows.

## 17. The month ahead starts and ends inside the engine (2026-12-22)

After each month the page wrote its state out as text and posted it to the engine's second thread, which read it and
played the next month ahead; when that month was used, its text went back to the first thread the same way before any
panel could read it. Both trips were the whole state, 35 to 52 MB. Now the first thread lends the second a copy
(`state_lend`), the second leaves the state it ends on for the first (`state_pass`), and each takes it by a key the
page holds (`state_take`; `engine-rs/src/month/mod.rs` PASSED, `src/state/nativeMonth.ts`). The page still gets the
month's text once, to show it. Where a state is not the one waiting, the text is sent as before.

`month-bench ahead` plays months this way on two threads (4-core cloud host): lending takes 16 to 44 ms, taking it
back 4 to 23 ms. Reading the same state from text takes the engine 270 to 390 ms each way, besides the page's writing
and posting of it. Eleven Great City months (1 to 4, 61 to 64, 120 to 122) are byte for byte main's.

The price is memory: one state waits in the engine from the end of the month ahead until it is used or replaced.

**Buying quickly.** While the first thread answers a purchase it has no state to lend, so the page wrote the whole state
out for months the purchase was about to throw away. The months ahead now wait for the answer (`actionsSettled`,
`src/state/nativeActions.ts`). 25 purchases at the Great City, 0.2 to 0.7 s apart, real page and engine in the cloud, two
runs of each, the same game to the byte at the end:

| | Before | After |
|---|---|---|
| Whole states sent as text | 13 and 10 | 0 |
| A purchase, mean | 1,381 and 1,215 ms | 605 and 567 ms |
| A purchase, slowest | 2,539 and 2,383 ms | 782 and 786 ms |
| The page's process at its highest | 1,038 and 990 MB | 608 and 670 MB |

## 18. Round 7 (2026-12-22): work done twice inside a month

A profile of round 6 at year 5 still had half the month on one core, most of it the same answer worked out again.

- **By firm.** Every bidder's room walked the whole city's loans, plans and jobs to find one firm's. While a batch of
  bids is priced nothing writes those lists, so they are indexed by firm once (`room.rs` `room_memo_scope`).
- **A desk's sheet and its quotes.** The month asks the same desks the same quote in every round of bids. A sheet is kept
  on every number it reads of the books, bit for bit, and a quote on its sheet, price and income (`quote.rs`).
- **The land market**, made again for each lot, is kept on the numbers it is made of and lent to the lanes (`land.rs`).
- **Records copied to read one field** are read in place (`lots.rs` `uses_in`, `use_share`); a lot's scheme and the label of
  a bid's limit are worked out only where one is used.
- **More on the lanes:** the household register's passes, the review of the tape in batches, street firms' own months.

Great City, 4-core cloud host, each build played in turn (mean month, relative numbers only):

| months | main on 2026-12-21 | round 6 | round 7 |
|---|---|---|---|
| 1 to 4, four cores | 4.03 s | | 1.02 s |
| 61 to 65, four cores | | 1.66 and 1.76 s | 1.16 and 1.23 s |
| 61 to 63, one core | | 2.16 and 2.44 s | 1.60 and 1.68 s |
| 120 to 122, four cores | 5.41 s | | 1.43 s |

Proof: 28 Great City months (0 to 12, 60 to 70, 119 to 125) and the five saved games on one, three and four cores, byte for
byte as main played them on 2026-12-21; every engine test with debug assertions on, where kept answers are worked out again
and compared; the money check.

## 19. The month's state on the page (2026-12-22): big fields read when something asks for them

Three quarters of a Great City month's text is four fields that few screens read: the household register's columns
(11 to 22 MB), the street's rolls (8 to 9), the firms' ledger (6 to 7) and the street's flats (2). A click parsed them all.

- **The engine marks where they stand** in the text (`engine-rs/src/state/mod.rs` `text_with_cuts`: the state's text with a
  short list of places before it), and writes them over the lanes.
- **The page parses each when something first reads it** (`src/iface/runtime.ts` `later`): the field is there under its name,
  in its place, and is plain from then on. Those no screen asked for are read after the click, one to an idle moment, so
  the text can go and the autosave finds the state whole.
- **The street's signs, vacancies and the market** go to Godot after the click's own paint, not inside it (`bridge.ts`).

A month already played ahead, Great City months 2 to 5, the real page on the real engine (4-core cloud host):

| | before | after |
|---|---|---|
| click to done | 185 to 251 ms | 55 to 82 ms |

Proof: the marked text without its marks is the state's text to the byte on every saved game (`tests/state_text.rs`); a state
read either way is the same object, copies, saves and texts included (`test/native-span.mjs`), in Node and in Chrome.

## 20. A year is played while the player reads (2026-12-22)

The engine's second thread played one month ahead and stopped. A Year or Skip click threw that month away and played all of
its own. Now, 0.7 s after the month ahead has landed, the second thread plays on as a Year click would, to the month
that stops the clock or the twelfth (section 21 has how it is done now). The month it stops on is sent to the page as text, as the
month ahead is. A click before then takes the furthest month reached: that state goes to the first thread inside the
engine, which plays the rest.

| Great City, a Year click of 12 months (real page and engine, 4-core cloud host, relative only) | before | after |
|---|---|---|
| the player has read for half a minute (the turn is played) | 26.8 to 28.4 s | 0.18 to 0.26 s |
| clicked a month before the turn is played | 26.8 to 28.4 s | 2.5 s |
| a month played ahead, told to stop 40 ms in | runs to its end, 2.8 s (unoptimised build) | stops after 0.12 s |

The engine holds one state more while it plays on (its peak 446 MB before, 589 MB after), and the page one text more.

- **The stop is asked again on the click.** The stop rule is read from the state on screen, as before, and has to be the
  one the months ahead were played under. Cards seen since only take stops away, so those months stand, and the month
  reached is asked again under the rule of now. Any other difference: only the first month is used.
- **A decision, or another click, stops the second thread within a step** (`month/runner.rs` `drop_guesses`, called at
  once and not queued behind the month). It used to play the unwanted month out, and the next one waited behind it.
- **The picture comes first.** The months after the first use three cores at most, at the lowest priority. None is played
  ahead of Play, which takes each month as it lands.
- **Lots cut by a month ahead** are in the second thread's own table. The turn ahead ends before such a month, and the
  first thread plays it.

A turn that starts so ends on the same bytes, stops and stop reason as one that plays every month (`test/native-span.mjs`,
on the real engine: the whole turn, part of one, cards seen since, a rule that moved).

## 21. No month ahead is played twice (2026-12-22)

The second thread stopped at every month: it waited for the month's text to reach the page and for the page's next question.
A Month click threw away all it had played beyond the month that landed. A run of clicks went at the engine's pace with that
wait on top, and each click while the player read cost up to twelve months of work again.

Now it plays a line of months, one after the other, and waits for nothing (`src/state/nativeMonth.ts` `MonthsAhead`):

- **Each month's state waits in the engine** (`month/mod.rs` `PASSED`) until it is on screen, up to a Year click's twelve.
  A Month click moves the line on by one, and the thread plays one month more at the far end. One waiting Great City state
  takes 27 MB, less than its text. They may take a quarter of the PC's free memory, and there are never fewer than three. The
  engine's peak goes from 589 to 907 MB.
- **A third thread writes the texts** the page needs: of the next two months, and once all is quiet of the month a Year
  click would end on. It reads the waiting state while the second thread plays on.
- **A Year click right after a Month click** finds its months played too: every month is asked whether it stops a turn from
  each of the months before it.
- **Anything else drops the line** as before: a decision, a load, another town. It ends with a month that cuts lots.

| Great City, one month, click to done (real page and engine, 4-core cloud host, relative only) | before | after |
|---|---|---|
| 13 clicks, each as soon as the last has landed | 2.8 s | 0.91 s |
| 0.7 s between them | 2.6 s | 0.46 s |
| 2.5 s between them | 0.42 s | 0.08 s |

What a run of clicks waits for now is the 33 MB text on its way to the page, and after a dozen clicks the engine again.

The states and the lots are those one thread plays, whatever the order of clicks, turns, decisions, loads and failures:
`test/months-ahead.mjs` (thousands of clicks on an engine of a few lines, whose threads answer late and fail) and
`test/month-chain.mjs` (two real engines, byte for byte).

## 22. A land price in about half the time (2026-12-22)

Since height costs what it really costs, a lot's price tries some forty heights and products, and pricing land had become
over a quarter of the month. Each try worked out everything again: the street's rent and running costs, the vacancy to
come, how fast space lets, the cap rate, the lender's rate. On one lot in one month those are the same at any height.

- **Each is worked out once a lot** (`engine-rs/src/land/lot.rs` `LotReads`), when the first try asks, by the function that
  always did, and kept for the rest. A product that draws its own trade to the lot reads its place through a second one.
- **The height curves** (cost, rent, the core's share) are read off a table of whole floors.
- **A power whose answer cannot win is not taken**: an option held below its trigger is worth no more than the same sum with
  the power rounded down, and the queue of rival sites only ever takes from a price.

| Great City, cloud host, relative only | before | after |
|---|---|---|
| one land price, month 60 | 95 µs | 47 µs |
| instructions to price the same 1,260 lots | 691 million | 316 million |
| instructions, a whole month at year 5 | 12.8 billion | 10.3 billion |

Every price, every scheme and 26 Great City months (from months 0, 60 and 119, on one core and four) are the same to the
last bit.

## 23. The part one core plays alone, about half as long (2026-12-22)

A month's steps run in a fixed order. With many cores the shared batches shrink and what one core does alone is most of the
wait. At the Great City that was 36% of a month's work, spread thin. Each part now reads on all cores what only reads, then
draws, writes and adds up in the old order:

| on one core alone, share of the month | before | after |
|---|---|---|
| the firms' turn (`tick_rivals`) | 5.9% | 3.2% |
| the city's growth, with the firms' reviews of sites | 5.6% | 1.1% |
| the household register | 5.1% | 3.4% |
| the tape's review | 4.9% | 2.9% |
| the street's month and its rolls | 5.7% | 3.7% |
| the firms' economy | 2.0% | 0.7% |
| January's assessments and the town's stock | 2.3% | 0.1% |

(Each measured alone against the old month.) Work done twice is gone too: every negotiation walked for every lot a firm
looks at, whole maps built to look one name up, records and loans copied to read one number, the town's list of lots copied
seven times a month.

| Great City at year 5, cloud host, relative only | before sections 22 and 23 | after |
|---|---|---|
| a month on 4 cores (best of three runs of four months) | 1.36 s | 1.03 s |
| a month on 1 core | 2.35 s | 1.88 s |
| instructions a month | 12.8 billion | 9.7 billion |
| of it on one core alone | 36% | 25% |

The same game: 26 Great City months from months 0, 60 and 119 on one core and four, a new Great City, and the end states
of three 20 year games in which a player buys, builds, borrows and leases, are byte for byte what they were. The saved games
and the Great City months also ran with every debug check on.

## 24. The Windows engine: its memory and its instructions (2026-12-22)

A month asks for about four million small pieces of memory and gives them back, on every core at once. Rust takes them from
Windows' process heap, which is made for all programs, not for this. The engine library now brings its own allocator
(`engine-gd/src/lib.rs` `HEAP`, mimalloc), for its own Rust only: Godot, the web view and the driver keep theirs. It is also
built for the processors Godot itself needs (SSE4.2, 2009 and later; `engine-gd/.cargo/config.toml`), where rounding a number
is one instruction and no longer a call: a month rounds 4 million times. Nothing in either joins or reorders arithmetic.

The released library against this one, in Windows Godot 4.8 under Wine (4 cores, busy host, relative only), Great City months
61 to 64, three runs each, turn about:

| | released | this |
|---|---|---|
| a month, mean of 12 | 3.84 s | 3.27 s |
| most memory held by the process | 976 MB | 966 MB |

The states at the end of the four months are the same bytes from both, and the same as Linux's.

## 25. The same month with less work (2026-12-22)

Five parts of the month read less to reach the same answers:

- **Bids.** Whether a firm closes as small as a price asked needs its books, its bills and the gap on every loan that falls
  due. A bound on its own money settles most firms, its books most of the rest, and the gaps are read for the few in between
  (`month/room.rs` `ticket_over`). What a firm has seen of a market's prices is kept while it prices many buildings.
- **The household register.** The way from a lot to the flats is worked out once a lot, not once a firm on it; sorted lists
  are put in order only as far as they are read; a flat's value is kept for the round it is looked at in.
- **The street.** Each use keeps the list of places with room, brought up to date from the rolls that moved; a firm's month
  hands back the six numbers it moves, not the whole firm.
- **The town.** The land market is built from the economy's own fields without writing it out as text and reading it back;
  a land price keeps who would win the lot; lots under contract and districts are gathered once a month.
- **The lanes** stay awake 300 microseconds after a batch, as most batches come sooner than a sleeping thread wakes.

| Great City at year 5, cloud host, relative only | main | this |
|---|---|---|
| a month on 4 cores (mean of five runs of four months, turn about) | 1.68 s | 1.33 s |
| the best month of them | 1.19 s | 1.09 s |

The same game: 26 Great City months from months 0, 60 and 119 are byte for byte main's on one core and on four, on the main
that prices land without zoning. The engine's tests also ran with every debug check on.

## 26. Tried and dropped: a Windows engine laid out by a recording of played months (2026-12-22)

The compiler can lay code out by a recording of which way each branch went (`-Cprofile-use`). It did not make a Windows
library that could be released. What it would gain was timed later, on Linux, where it builds (2026-12-23, Great City at year
20): **7% of a month on one core, 3% on four**, the same bytes. Not worth a build this fragile.

- **The recording works.** This Windows target has no recorder, so 18 Great City months were recorded on Linux. For the names to
  match, each crate's `metadata` was set to its name and version in both builds, and the standard library's crate numbers in
  the recording were changed to the Windows ones. 5,034 functions kept; about 150 of them did not match the code.
- **The build takes too long.** With the recording, one unit of `engine_rs` grows by inlining until single steps of the
  optimiser run for minutes on one core (the SLP vectoriser, then LCSSA). The last stage takes under 9 minutes without the
  recording. With it, it was stopped unfinished three times: after 24 minutes as it stood, after 18 with the vectoriser off
  there, and after 15 with that and `-hot-callsite-threshold=600`.
- **To take it up again**, find the function that grows and keep its largest callee out of line. Time the library before
  anything else.

## 27. The lenders' sheets, worked out once for as long as they stand (2026-12-23)

Since each lender quotes its own terms (PR 1917), a month asks thousands of times what the open lenders charge and how much
each has left, and nearly every time nothing has changed since the last ask. `month/lendtape.rs` keeps the open sheets, the
shelf, each lender's limit and the going rate at each leverage until something they are worked out of moves.

- **Why it can't go stale.** Every number and name the answers are worked out of is listed in one place and compared, bit
  for bit, at every ask. A loan signed or a lender failing in the middle of a month starts afresh. With debug checks on,
  every answer is worked out again and compared.
- **A lender that can't beat the best offer so far isn't sized** (`Sheet::at_most`, which was already there).

| Great City at year 20, one core, cloud host, relative only | before | this |
|---|---|---|
| instructions in a month (callgrind, month 243) | 9.85 billion | 9.59 billion (2.7% less) |

(First written here as 10% of the time. That was one timing run; two later ones gave about 5%, and the count, which does not
swing with the machine, is the one to go by.)

The same game: 264 months of City and Great City are byte for byte main's on one core and on four, and the engine's
regress, height and land tests pass with every debug check on.

## 28. The lenders' tape compared once while nothing can write the game (2026-12-23)

Comparing the tape with the game at every ask was itself 5% of a month: thousands of asks, each reading every lender's
numbers and names. `lendtape::still(s)` is a guard that borrows the game, so while it stands the compiler lets nothing write
it, and the tape is compared at the first ask under it only. It stands over one look of a firm's at a deal, one lender's
search, and one lane's share of a read-only step. With debug checks on every ask compares as before.

| Great City at year 20, one core, cloud host, relative only | before | this |
|---|---|---|
| instructions in a month (callgrind, month 243) | 9.59 billion | 9.13 billion (4.8% less) |

Tried beside it and left out: the borrower, lender and lot names of the big maps packed into one number each (nothing beyond
the noise in either count or time), the city's loans indexed by borrower, and a talk's two sides as an enum (both did more
work in all than they saved).

## 29. Where the last slowdown came from, and the check that shows the next one (2026-12-23)

Machine instructions in one month of the same Great City at year 20 (callgrind, month 243, one core), each pull request built
as it was merged. Results differ between them, so this is the work each game asks for, not the same work done slower.

| after PR | billion instructions | against the one before |
|---|---|---|
| 1908 | 9.96 | |
| 1910 | 10.18 | +2.2% |
| 1911 (construction costs) | 10.24 | +0.6% |
| 1912 (contractors) | 10.16 | -0.8% |
| 1913 | 10.00 | -1.6% |
| 1914 (tenants) | 10.41 | +4.1% |
| 1915 | 9.99 | -4.0% |
| 1917 (lenders) | 12.03 | **+20%** |
| 1920 (land heights searched once) | 9.85 | -18% |
| 1934 (lenders' sheets kept) | 9.59 | -2.7% |
| 1951 (compared once a look) | 9.13 | -4.8% |

So nearly all of it was the lenders, and it is more than won back.

`tools/month-work.mjs` counts the same thing on a saved game in `engine-rs/regress`, and CI's `month-work` job runs it on every
engine pull request. It repeats to a tenth of a percent on any machine; over 3% more than `regress/work.json` fails it, with
the functions that grew. A change worth its cost records the new count and the reason in the same pull request.

## 30. A firm's loans found without walking the city's book (2026-12-23)

Asking what one firm owes read every loan in town, some 7,000 times in the part of a month only one core can play. Counted in
instructions it looked small. Timed, it was 6% of that part: the loans lie far apart in memory, and the borrower's name
farther still. `JsMap::rows_of` keeps a short number for each row's borrower, side by side, and reads the name only where the
number fits. Rows added, replaced or taken away through the map take their number with them; the one place that renames a
borrower in place (a merger) drops them all. With debug checks on, every answer is compared with the full walk.

| Great City at year 20, a month, cloud host, relative only | before | this |
|---|---|---|
| four cores | 785 ms | 754 ms (4% less) |
| one core | 1,425 ms | 1,383 ms (3% less) |

What one core plays alone, by time (on many cores this is most of a month): the firms' turn 27%, the review of the tape 22%,
the household register 22%, the street's month 9%, all else under 4% a step. Inside them no function is over 4% but the
household register itself (9%). So more cores past about eight add little, and what is left comes in ones and twos of a percent.

Tried for the Windows build and left out: one codegen unit with fat LTO, within the noise on one core and on four.

## 31. A long game's late months: one building handed back no longer auctions them all (2026-12-23)

A whole game of the Great City on today's rules, 480 months on four cores: 929 ms a month on average, 679 in the middle month of
the first five years, 758 of years 16 to 20, then slower with age: 1,034 in the last five. What grows is the firms' turn, and in it one
question. A firm that must hand a building back gives up the weakest of those a sale would not clear the loan on, and to find
it the game asked what a forced sale of **every** building it owns would fetch: 113 rounds of bids from every firm in town in
one month of an older save. They are reads alone, so the weakest is asked first and the first that would not clear is the one.
With debug checks on, the full list is asked too and must name the same building.

| Great City at year 40, 8 months, four cores, cloud host, relative only | before | this |
|---|---|---|
| a game on today's rules | 962 ms | 846 ms (12% less) |
| instructions, the heaviest month of an older save, one core | 18.0 billion | 17.0 billion |

Tried beside it and left out: asking the lender that could lend the most first (`most_lent_in`). Nearly every ask already sizes
one lender only.

## 32. July, when firms look for a firm to buy: every board's quote worked out once (2026-12-23)

Each July a debt buyer with nothing bought in a year asks every firm in town what its board would take, and each quote prices
every building that firm owns on its seller's own terms. Every such buyer asked all of them again, on one core. A quote is the
board's own, the same whoever asks, and a buyer that takes nobody leaves the game as it was: so the quotes are worked out once,
on all cores, and thrown away when a takeover goes through. With debug checks on, they are worked out again for each buyer and
must match. Most Julys have no such buyer, and nothing changes there; where several stand, the month was by far the longest
of its year.

| Great City, July of year 41 in an older save, four cores, cloud host, relative only | before | this |
|---|---|---|
| the month | 6.1 to 7.4 s | 1.2 to 1.4 s, as the months around it |

## 33. What the fixes of December 22 to 24 cost, and a month with 12% to 14% less work (2026-12-25)

Largest generated town (Great City x Metropolis, map seed 20261216, economy seed 777), one core, machine instructions
(callgrind) in one month, in billions. First each engine on the game it plays itself, then all four on one saved game, which
tells dearer code apart from a different town.

| engine | own game: month 61 | month 67 | month 85 | same save: month 61 | month 85 |
|---|---|---|---|---|---|
| before the lending fixes (#1917) | 9.04 | 9.29 | 8.83 | 8.28 | 8.01 |
| with them | 10.10 | 9.67 | 9.61 | 9.15 | 8.67 |
| before the fixes that followed #1970 on December 24 | 7.13 | 6.86 | 6.56 | 7.35 | 6.88 |
| main on December 25 | 7.41 | 6.86 | 7.01 | 7.41 | 7.01 |
| **with this change** | **6.38** | **5.97** | **6.17** | **6.38** | **6.17** |

So the lending fixes made the same month 8% to 10% dearer, and sections 27 to 32 had already won that back. The later fixes
of December 24 added 1% to 2% on the same save. The rest of what they moved is a different town, not dearer code.

What changed here, with every result the same to the byte:

- **A loan is tested once, at the limit that decides it.** A lender's risk model was searched, about 6 trial loans a quote, for
  the most it allows. In 85% to 98% of quotes its own ceiling, the income or the debt yield decides first. One look at that
  limit now shows it (`LossCurve::passes`, `quote.rs`, which says why one look is proof), and only the rest are searched. A
  lender whose coverage test alone keeps it under the best offer so far isn't sized (`at_most_covered`).
- **A lot's land price is worked out once on one market** (`Found`, `land/mod.rs`). It was kept with the lot's price of the
  past year in its key, so a lot asked with and without that price was worked out twice: 803 of 5,233 prices in a month. The
  best scheme on a lot, asked 741 times on that market, tried every height again; it now works through each use's best height only.
- **Rounding to a decimal** (`jsnum::fixed`, 700,000 times a month) takes the long 128-bit sum only beside a half.
- A renter's look over flats it can all afford moves nothing about, and a plan's income path is written into room made for it.

Why no kept answer can be old: a lot's is kept by the market it was struck on (a new number for every market made) and by every
number the residual reads of the lot, taken apart by name so that a new field does not compile until it is placed. With debug
checks on, every kept answer is worked out again and compared: the whole test suite and two months of the largest town pass so.
`a_sure_advance_is_one_the_search_reaches` and `fixed_like_js` compare the two shortcuts with the full sums on random numbers.

Memory: no more than the noise between runs (peak 358 MB before and after on one core, 367 to 381 MB before and 368 to 380
after on four).

What is left is spread thin. The largest: every lot's land price each month 16%, the household register 23%, the review of the
tape 15%, the firms' turn 14%. No function is over 4% by itself.

## 34. A decision brings back the records it changed (2026-12-25)

A decision already came back as the fields it changed, not as the whole state. But a field is long: taking one listing off a
list of 800 sent the list, one line in the log of reasons sent the log, one building's books sent everyone's. Now the state's
long lists and books cross by the records in them that differ (`engine-rs/src/state/parts.rs`), on the page and in the page's
own engine alike. A record that did not change stays the very same object, so a screen that watches it has nothing to redraw.

Two more things every decision did:

- **One order for many buildings is one message** (`iface_acts`): Auto-lease for all, List and Take off market on the
  Portfolio's selection. It was a message, a copy of the state and a comparison of the two for each building.
- **The town went to the second engine thread again after every decision** (3.4 MB), in case the month played ahead had cut
  lots. That thread now says whether it did, and the town goes again only then.

Great City x Metropolis, month 64, a player with 110 buildings, the real page on the real engine (4-core cloud host):

| | Before | After |
|---|---|---|
| Buying a building: text back from the engine | 5.3 MB | 30 KB |
| Any decision or setting: the town sent again | 3.4 MB | 0 |
| Auto-lease for all 110 buildings | 9.8 to 11.1 s, up to 36 MB back | 0.13 to 0.22 s, 0.3 MB |

Proof: `test/page-state.mjs` plays saved games on through purchases, refusals, sales, settings for one and for all, letters,
stars and months, and after every move holds the page's game, the page's engine and the engine that played it to the byte.
`engine-rs/tests/state_patch.rs` puts every patch between the saved games together again, and holds one order for many
buildings to one order for each. `test/months-ahead.mjs` drops months after they have cut lots. No game number changes.

## 35. The next month is read, and asked, before its click (2026-12-25)

The month after the one on screen has long been played by the time T is pressed (sections 17 to 21). What the click still
did was read it: the page's parse of 10 to 15 MB, the page's engine's own reading of the same text, and then every question
the open page asks of a month. All of it on the page's thread, in one piece. Now, while the player reads:

- **The next month's text is read a few fields to an idle turn** (`src/iface/runtime.ts` `readReady`), into a state on no
  screen. The page's engine puts its own together beside the one it holds (`state_next`, `engine-rs/src/month/mod.rs` NEXT).
  The engine says where each field stands (`text_with_cuts`). A click that comes early reads what is left.
- **The third engine thread answers what the screens will ask of it** (`iface_many`, `src/state/nativeMonth.ts` `foresee`):
  the questions the open pages asked of this month, put to the next one, with each building for sale at its price then.
- **A new building is held against the five largest without walking the whole town**: 10 to 15 ms for each building finished
  that month, every month.
- **The economy's books cross by the record too** (section 34): a tenant who moves in from another building sent every rent roll
  in the city back, 7.5 MB, for the one it left.
- **The top bar is measured only when what it shows has changed.** Each measuring lays the whole page out.
- **The empty end of a column is not sent or saved.** The household register's columns double when they fill, so up to half of
  them is zeros. They are left out of the month's text and of saves, and put back by whoever reads one.

Great City x Metropolis, month 64, a player with 110 buildings, 864 for sale; the real page on the real engine (4-core cloud
host, each build in turn from the same save, T pressed twice with each page open, 2.5 s after it is opened):

| From T to the month's message, ms | Before (without sections 34 and 35) | After |
|---|---|---|
| The map | 434 and 232 | 105 and 85 |
| Market open | 452 and 628 | 200 and 180 |
| Portfolio open | 360 and 548 | 160 and 245 |
| Leasing open | 409 and 367 | 245 and 246 |
| The page's process after those eight months | 1,100 MB | 1,025 MB |
| The game's process (no city drawn) after the same, then 11 decisions | 2,361 MB | 2,514 MB |

The game's process pays for the third engine thread's own town and, while it answers, a copy of the state it is asked about.
What is left in a click with Market open is mostly the page drawing itself and reading each answer.

Proof: `test/page-marks.mjs` lands every saved game after every other one with the reading cut short at each stage, and holds
the state, the engine's copy and 63 kinds of read to an engine that was given the whole text. `test/month-chain.mjs` plays clicks,
years, decisions and a cut lot on real engines and holds every figure drawn, asked ahead or not, to an engine that holds that
month alone. `engine-rs/tests/state_text.rs` and `test/page-state.mjs` hold the shortened text and a saved game to the byte.

## 36. Opening the game, starting a town, loading a save (2026-12-25)

The waits outside of play, from the click to a game that can be played. `tools/start-probe.mjs` runs the real page on the real
engine and the real city builder, over the dev bridge, and says what moved meanwhile (4-core cloud host, Godot without a
picture, so the first picture is not in it). The Great City is x Metropolis, map seed 20261216; the long game is its month 360
with no buildings of the player's: 58.4 MB as text.

| Wait, ms | Before | After |
|---|---|---|
| Continue, Great City, year 30 | 41,000 to 51,700 | 24,400 to 26,300 |
| Load a named save in play, the same | 13,550 | 5,544 |
| A new Great City | 31,857 | 25,839, and about 4,000 less from the setup page (below) |
| Load a named save in play, a new Great City | 4,920 | 2,010 |
| Continue, small town, year 30 | 8,029 | 6,164 |
| Load a named save in play, the same | 1,454 | 856 |
| A new small town | 7,366 | 6,401 |
| The game opens to the menu, its last game the long one | 1,326 | 846 |
| Back to the menu, Great City | 614 | 390 |
| Save under a name, Great City: new, and year 30 | 296, 976 | 271, the same |

| Work, Continue at year 30 | Before | After |
|---|---|---|
| The state's text sent to the engine | 3 times, 176 MB | once, 47 MB |
| Saves read from the disk, from the game's start | 2 | 1 |
| A named save of another town opened in play: saves read | 4 | 1 |
| The page's thread held, and at most at once | 8.2 s, 2.0 s | 3.8 s, 1.0 s |
| Blocks of the town built | 386, then 458 again | 386 and 77 building sites |
| The game's process at its highest (no picture) | 2,707 MB | 2,471 MB |

**Where the time goes.** Three quarters of it is Godot building the town, on one thread, in GDScript. In a new Great City the
engine dealing the opening takes as long, beside it. Reading the save, the engine and the page are the rest.

**What was done twice, or one after the other:**

- **The engine keeps what it opens and deals** (`state_open`, `state_deal`: `engine-rs/src/actions/creation.rs`). It read the save,
  answered it, forgot it, and was sent it again on both its threads. Now the lane holds the very state the page is told of. A
  town loaded after a state no longer costs the state (`parcels_load`), and a save's lots are cut again on the state held.
- **The saves list knows each save's town** (`src/state/saves.ts` SaveTown), so the menu, Continue and a load from play read no
  save to find out where it was played. A save from before is read once more and its record then made.
- **The town is cut before it is asked for.** The menu cuts the one Continue would open. The setup page's map was drawn from the
  town and the town thrown away: Break ground now takes that one (`src/state/townClient.ts`). 3 to 4 seconds of the largest,
  not in the table for a new game, which the probe starts without the setup page.
- **Godot starts on the town while the engine opens the save**, where the game has cut no lots.
- **Godot hears what the game has changed before the blocks go up** (`shell.gd _tell_early`). After thirty years every block had
  something new in it, and every one was built, then built again.
- **A shop's door looks for its pavement within 9 m**, not along every path within 240 m: 2.8 s of one frame, now 0.1
  (`people.gd _door_on`). Gardens and plazas ask the cheap question first: the gardens alone look for a door 188,000 times fewer.
- **Where the town's designs stand is worked out on every core** (`mason.gd _seats`), and where a bus can stop on the thread that
  lays out the cars (`traffic.gd bus_places`).

**Saving was already unfelt.** Year 30, with the clock running: a save is 170 pieces over about a second, 7 ms at most at a time,
and the page is never held for 50. Each field is now read as its turn comes, so a save right after a month reads no more at once.

Proof: `engine-rs/tests/open_save.rs` holds a save opened, a game dealt and lots cut on the held state to the old way, and a month
played on from each, to the byte. `tools/city-hash.gd` (its new `shown` and `designed`) gives the same 463 blocks, 4,370 designed
buildings, props and reflections for the long game's town told early or late, cut into slices or not, before and after.
`test/save-kill.mjs` kills the browser at the first piece of a save, twice in the middle and after it: the slot holds the save
before or the new one, whole. The cars, their loops and every number of them are the same too. `test/load-over.mjs` holds that no save is read to be offered.

The PC benchmark now saves the long game and opens it again at the end of its last part, inside that part's time, and says when the
engine had dealt the opening.

**What is left.** Continue's largest part is still Godot's one thread: the ground, the street furniture and the blocks of a Great City are
some 15 s here, and the question it asks most is whether a place is on the pavement (`streets.gd on_footway`, over half a
million times). In a new Great City the engine dealing the opening ends last.

## 37. The town built on three threads (2026-12-25)

What was left of Continue in section 36: Godot building the town on one thread. Its work by kind, a new Great City alone on a 4-core cloud
host without a picture, ms:

| Work | On the one thread | Now | Where |
|---|---|---|---|
| Materials; the footways, ground and streets sorted | 930 + 860 | 1,000 | sorting beside the materials |
| The ground's meshes: kerbs, markings, plazas, lanes, wear | 2,100 | 2,300, both and the kits | a thread for the streets |
| The lots' plan: designs, rooftops, fire escapes, doors | 2,400 | | a thread for the buildings |
| Street pieces loaded | 700 | | main |
| Where everything stands on the streets | 900 | 1,200 | the streets' thread |
| The streets furnished, the yards | 1,000 + 1,400 | 2,900, all three | main; the streets' thread |
| The blocks | 2,800 | | the buildings' thread; put up on main |
| Yards and props put up | 200 | 600 | main |

| Great City, year 30 | Before | After |
|---|---|---|
| The town goes up, alone, 4 cores | 11.4 to 13.4 s | 8.3 to 8.7 s |
| The town goes up in Continue, beside the engine and the page, 4 cores | 13.0 to 15.1 s | 9.9 to 10.2 s |
| The same, held to 2 cores | 15.7 to 17.2 s | 13.2 to 15.1 s |
| Continue, 4 cores | 20.2 to 22.2 s | 16.6 to 17.4 s |
| Continue, held to 2 cores | 26.5 to 28.8 s | 25.0 to 28.0 s |
| The longest frame while it goes up, alone | 539 to 735 ms | 255 to 382 ms |
| Frames over 60 ms, alone | 26 to 32 | 15 to 17 |
| Godot's process at its highest, Continue | 2,381 to 2,510 MB | 2,291 to 2,336 MB |
| The scripts' own memory at its highest | 873 MB | 877 MB: the yards are all up by then, and were not |

A new Great City goes up in 7.2 s in place of 11.1, but the wait for it is the same 22 s: the engine dealing the opening ends last.

**How.** `world.gd build` says what runs beside what, and `_aside` why it is split by kind and not dealt out by the piece: Godot settles what an
untyped line works on when it first runs, so two threads that run the same line for the first time together can read it half written. The
two threads share 20-odd small functions, all typed, and no list that one of them writes. `tools/check-lanes.py` reads the scripts and
fails on a function or a list they come to share that nobody has looked at, and on a thread that waits for a frame. That
last one was the real fault while this was made: a wait for a frame ends the thread there, the rest runs on the main one with
nobody waiting for it, and one town in six had other street lamps.

- **What the game changed is heard once, and the streets hear it after their yards are listed**, as before, however the threads run.
- **A yard round a building of the game is put up once.** It went up as the town had it and again a moment into play.
- **The main thread sleeps 6 ms of each frame it only waits in.** Without that, two cores were no faster.
- **A town built in one call** (a lot split in play, tools, pictures) runs the same steps one after another.
- **A change of graphics quality no longer stops half way.** Once a yard had been dressed again the list of props held one that was
  gone, and the look was left half applied (`city.gd apply_tier`).

Proof: `tools/city-hash.gd` gives the same 16 lines before and after, built in one call and on threads, held to 1, 2 and 4 cores: the year-30
Great City (817 lots changed), a new one, and a small town. It now brings the yards up to date first. Old and new drawn by Vulkan
in software differ by no more than old and old do (moving water and leaves). Closing the game while the threads run ends cleanly.

**Not built nearest the camera first.** Nothing shows until all of it stands, and which design a changed lot gets can hang on the lots
before it. **What is left** after the town in Continue is some 3.5 s of small steps on the main thread: cars, people, signs, light, labels.
No graphics card has run this yet: the next PC benchmark's start part will say.

## 38. What the economy changes of December 25 cost, and a month back to where it was (2026-12-25)

The largest generated town (Great City x Metropolis, map seed 20261216, economy seed 777), one core, machine instructions
(callgrind) in one month, in billions, every engine on the same two saves:

| engine | new town, month 4 | year 30, month 361 |
|---|---|---|
| last commit of December 24 (83e4fa6) | 6.37 | 9.57 |
| after #2001 (section 33) | 5.57 | 8.51 |
| after #2029 | 5.55 | 8.66 |
| after **#2024**, owners list what buyers would pay for | 6.80 (+22%) | 10.86 (+25%) |
| after #2042 | 6.80 | 10.80 |
| after **#2021**, the jobs on a building's parts are priced | 7.93 (+17%) | 12.50 (+16%) |
| after #2036 | 7.93 | 12.35 |
| after #2041 and #2043 | 8.10 | 12.91 |
| **with this (#2050 and the change after it)** | **6.14** | **9.53** |

So two changes made nearly all of the rise. By part, in billions: December 24, then before and after this.

| | new: 24th | before | after | year 30: 24th | before | after |
|---|---|---|---|---|---|---|
| the firms' turn | 0.66 | 1.68 | 0.75 | 1.26 | 4.20 | 1.75 |
| household register | 1.35 | 1.21 | 1.06 | 2.45 | 2.32 | 2.12 |
| review of the tape | 1.18 | 1.25 | 1.15 | 2.11 | 2.44 | 2.08 |
| every lot's land price | 1.12 | 0.87 | 0.86 | 1.46 | 1.30 | 1.29 |
| which owners list | 0.34 | 1.18 | 0.61 | 0.17 | 0.41 | 0.30 |
| the street's rolls | 0.36 | 0.38 | 0.33 | 0.41 | 0.43 | 0.37 |
| sales off the tape | 0.27 | 0.45 | 0.33 | 0.45 | 0.50 | 0.37 |
| all the rest | 1.08 | 1.09 | 1.05 | 1.26 | 1.31 | 1.25 |

On the clock (cloud host, relative only, medians of seven runs of four months). Eight cores are worked out, not run: every item of
every batch is timed on one core and dealt to eight lanes as `lanes.rs` deals them.

| ms a month | December 24 | before | after |
|---|---|---|---|
| new town, one core | 790 | 1,019 | 772 |
| new town, eight cores | 280 | 337 | 288 |
| year 30, one core | 1,247 | 1,635 | 1,248 |
| year 30, eight cores | 455 | 588 | 476 |

On one core a month is where it was. On eight it is 15% to 19% shorter than before this, and still 3% to 5% over December 24.

What changed, with every month the same to the byte:

- **A broker's yes or no** (`brokers_take`, `bidround.rs`). To learn whether anyone would pay an owner's lowest price, every firm in
  town was priced on the building. The first that would settles it. A firm whose money or best plan falls short is asked no
  further, and the one content with the least return is asked first. A firm's sales, and a month's reviews, are asked as one list
  over the cores.
- **What a buyer could pay is read once** for all of these: `room.rs` `Carried` keeps the firms' numbers from one of a firm's
  listings to the next, as nothing between them writes a book, and drops them at a sale that does.
- **A quiet sale** needs the two keenest buyers, so only those go to their lenders.
- **Jobs on a building's parts** are worked out when a buyer first prices one: most never are.
- **A firm paying for several jobs** keeps its buildings' appraisals (`gaps_struck`): only its money moves in between.
- **Small sums asked millions of times**: powers of one number take its logarithm once (`fmath::Powers`), what each lender has left
  for a firm is kept in a pass, `exp_col` works four at a time where the processor can (the same steps, none joined, the same
  bits), lot records share the strings no month changes, and a firm is not copied whole to note one payment.
- **Lists after a sale**: a deed's owner is found by walking only the lists that changed (`firm_of`), a firm's loans by looking
  over sixteen numbers at once (`rows_of`).

Why no kept answer can be old: with debug checks on, each is worked out the long way too and compared, and 2 months at year 30
and 9 of a new town pass so, on lanes. Main and this end on the same bytes on 1, 2, 4 and 8 lanes. Most memory held is within 1 MB
of main's (487 MB on one lane and 500 on four at year 30).

**What one core still plays alone**, ms a month at year 30, sampled on four lanes, 354 of 759: the household register 93, the review
of the tape 85 (41 of it the month's purchases, some hundred closings one after another), the firms' turn 79, the street's rolls 24,
sales off the tape 11, private credit 10, listings 9, the rest under 6 each. In a new town it is 169 of 423: the register 35, the tape 29,
the firms 26, the street 19, listings 18, sales off the tape 6. Inside them the largest are the register's own loops (28) and its flat
hunters' draws (18), whose random numbers follow one another. Nothing else is over 5% of what one core plays alone.

Tried and left out: firms' money checked in full before they are priced on a quiet sale (more work in a new town than it saved).
Looked at and not built: a firm's appraisals kept from one step of the month to the next (too many steps write what an appraisal
reads to prove that it stands), and the lenders' search started from a guess (about 1% by its share of the work).

## 39. What still waits on one core, shorter in a late game (2026-12-26)

The largest generated town (Great City x Metropolis, map seed 20261216, economy seed 777), 4-core cloud host, relative only.

**What the two economy changes before this cost** (machine instructions in one month, one core, billions, every engine on the
same two saves):

| engine | new town, month 5 | year 30, month 361 |
|---|---|---|
| after #2054 | 6.17 | 11.42 |
| after **#2052**, land appraised at what a builder would pay | 6.26 (+1.5%) | 11.86 (+3.8%) |
| after #2047, newcomers | 6.25 | 11.82 |
| after #2058, where this work began | 6.26 | 11.85 |
| with this (#2059, all but its last step) | 6.24 | 11.46 (3.3% less) |

The small saved game that CI counts reads 1% higher than main's, all of it in the land price, whose functions are called exactly as
often as before: the compiler laid them out another way. So a percent or two either way in such a count may be the build alone.
The recorded count stands.

**On the clock**, main with #2053 against the same with this change, the best of 6 to 12 runs taken in turn (a neighbour on the
host only ever adds time: one step nobody touched swung by 29% between runs, so single runs say nothing here):

| ms a month | new town, before | after | year 30, before | after |
|---|---|---|---|---|
| 1 lane | 769 | 688 | 1,444 | 1,320 (9% less) |
| 2 lanes | 558 | 569 | 1,069 | 952 (11% less) |
| 4 lanes | 427 | 432 | 846 | 729 (14% less) |
| 8 lanes, worked out | 307 | 284 | 585 | 545 (7% less) |

A new town is about where it was: its differences, both ways, are inside the noise. The gain is in a late game. Eight lanes are
worked out from every item of every batch, timed on one core and dealt out as `lanes.rs` deals them.

By part at year 30, ms a month, main and then this:

| | one core alone | | 4 lanes | | 8 lanes | |
|---|---|---|---|---|---|---|
| review of the tape | 140 | 98 | 217 | 185 | 180 | 144 |
| the firms' turn | 60 | 64 | 148 | 157 | 129 | 136 |
| household register | 73 | 74 | 113 | 121 | 94 | 99 |
| street rolls | 27 | 28 | 36 | 37 | 31 | 33 |
| the town's economy | 16 | 17 | 21 | 23 | 18 | 20 |
| listings | 14 | 12 | 30 | 28 | 23 | 21 |
| private credit | 13 | 0 | 13 | 3 | 13 | 2 |
| sales off the tape | 10 | 10 | 23 | 24 | 17 | 18 |
| **all** | **393** | **336** | **710** | **686** | **585** | **545** |

These runs of "this" were 4% to 8% slower than main's at steps nobody touched, so the smaller parts read a little worse than they are.
In all, two parts gave nearly the whole gain, the tape and private credit. The firms' turn and the register gave
nothing that can be told from the noise.

What changed, with every month the same to the byte:

- **Settling the tape** (`offtape.rs` `settle`, `reviewtape.rs`). When a firm could not carry all it had won, each seller it let
  go answered again, and at each answer the whole list of firms and deeds let go so far was copied. At year 30 that was some 35 ms a
  month on one core, as much as half of all the month's closings. There is one list now, and a pass's answers are weighed side
  by side: each reads and writes its own deed's talks alone.
- **Private credit** appraised every building in town one after another, and made the land market again for each. Shared out.
- **A broker's yes or no** counted the room on one lane while the others waited for it. The room is counted over all of them.
- **The register**: what each of a household's draws must clear for nothing to happen is worked out ahead with its money, so a
  quiet month is a few comparisons. A row that does not clear them goes back to its first draw. Columns are packed side by side.
- **The firms' upkeep** is read over the cores, and long lists of talks and rooms are let go over them.
- **Walks inside walks** became lookups: a firm's marks by deed, a deed's owner at a transfer, lots on the tape for a land fund.

**How to see it**: `BW_LANES=1 month-bench play ... --steps` prints for each step its time, what one core plays alone and what 2, 4
and 8 lanes would take, then every batch by its place in the code with its longest item. Take the best of several runs in turn.

**Checked**: 28 months (new town, years 10 and 30) on 1, 2, 4 and 8 lanes against main; 4 months with every debug check on; the engine's
whole test suite; the money check. Most memory held at year 30: 500 MB on one lane before and after.

**The work done before the click** (sections 17 to 21 and 35). Nothing is missing from it: the months ahead start 0.3 s after the
game last changed, and are thrown away only when the game on screen changes. A star or a draft on the Build desk is such a
change too, though no month reads it. Then the next month is played again at once. Keeping the months would mean writing the
star into every state that waits and every text on its way to the page: looked at and not built.

**What is left on one core**, the largest first: the month's purchases closed one after another (some 60 ms at year 30: each
writes the books, the lenders' room and the sales that the next one reads, so they stay in order), the register's flat hunters and
hires, whose draws follow one another, and the firms' turn. In the firms' turn most of the wait is batches of one or two
buildings, which more cores can't shorten: the time there is in the longest item. Only less work helps, or reading for many firms
at once, which would need proof that no firm's turn moves what the next one reads.

## 40. A seventh less work in every month (2026-12-27)

Great City x Metropolis (map seed 20261216, economy seed 777) and a small provincial town, one core, machine instructions
(callgrind) in one month, in millions. Each is the second month played after a load: the first also reads the town for the first
time (some 500 million in a Great City), which a game played on does once.

| | before | after | |
|---|---|---|---|
| small town, year 1 | 731 | 624 | 14.7% less |
| small town, year 20 | 823 | 673 | 18.3% less |
| Great City, year 1 | 6,716 | 5,746 | 14.4% less |
| Great City, year 20 | 7,722 | 6,565 | 15.0% less |

What changed, with every month the same to the byte:

- **A lot's land price** (`land/mod.rs`, `land/lot.rs`). Some forty heights are tried on a lot. The compiler now builds the plain
  scheme's pro forma without the products, the desk's asks and the build-to-suit it can't have, and gives back the five numbers a
  height is judged by. What a use rents by (`Leg`), its cost for a floor of this size, the carry over a number of months
  and the logs between the tender board's sizes are read once.
- **A renter's look at the street** (`households.rs` `FlatCols`, `Look`). Each renter whose answer is due values every flat to let,
  some 1,600 of them. The flats' terms stand in columns and are valued several at a time, in place: one it can't have is
  marked, not taken out.
- **The register's columns know their kind** (`state/mod.rs` `Col`). Each of some thirty million reads a month first asked which
  of nine kinds of array it was reading.
- **What a building earns, whatever its condition** (`value.rs` `Income`). An appraisal prices a building as it stands and with
  each set of jobs done: its uses, occupancy and costs are read once for all of them.
- **Powers side by side** (`fmath.rs` `exp_col`): the four tails of a loan's loss, a score's ten bands and a building's return over
  its years are columns now. Left to the compiler, a column of ten went one number at a time, so four at once is written out.
- **Whose deed is it** (`firm_of`): lists that changed since the index was made have an index of their own. They were
  walked at every question, 19,000 a month.
- **Each block's skyline** is worked out from every block's tallest building found once, not once for each block near it.
- **Names of up to 16 letters are compared without a call**, and rounding is no call on a processor without that instruction.

Why no answer can be another: every shortcut that keeps or reorders something is worked out the long way beside it under debug
checks and compared to the bit, and `exp_col_is_exp`, `ceil_is_ceil`, `same_is_equal` and `tails_side_by_side_are_the_tails` hold
the new sums to the old on random numbers.

**Checked**: 20 small towns for 25 years, another for 20 and three Great Cities for 20, every month the same bytes as main's; main's
next change merged in, five games again on 1, 2 and 4 lanes; months at years 1 and 20 with every debug check on; the money check.

Counted and not built: 46% of the heights tried are for a use that does not win the lot. Proving a use can't win without trying it
takes a sum nearly as long as the try, because rent, letting time and the loan all move with height.

## 41. A click with Market open no longer waits for one question (2026-12-27)

The next month is asked what the open page asked of this one before its click (section 35). Market draws only the rows in view,
so every month a few rows come into view that were not asked about: new listings, and old ones that move up. One such row was
enough: the first read that looks at the street's rent rolls makes the page's engine take in all of them, 75 to 170 ms for a
single answer. Reads that name a building's condition were never asked ahead for a listing that came.

Now (`src/state/nativeMonth.ts` `asksOn`) what a list of listings is asked is asked of every listing of the next month. A
building's condition is an answer itself, so the reads that name one go in a second message, with the condition it will have.

Great City x Metropolis, year 21, 600 to 890 for sale; the real page on the real engine, 4-core cloud host, eight clicks from the same
save with Market open, the builds in turn. From the click to the page drawn with the new month, the middle click, ms:

| | Before | After |
|---|---|---|
| First pair | 378 | 197 |
| Second pair | 287 | 235 |
| The longest the page is held in one piece, middle click, both pairs | 219 | 132 |

The cost: with Market open the third engine thread answers about 6,700 reads a month between clicks, not 3,000, and takes about
0.7 s for them, not 0.55. The map, Deals and Portfolio drew a month in 90 to 290 ms (the first with Deals just opened up to 650), most
of it the page drawing itself. Left as it was: about 0.1 s after the month is drawn, when the shop signs are read from every rent roll.

`test/month-chain.mjs` holds what is asked for a listing that came, one that moved up, a price that moved and a condition that changed.

## 42. A quarter less work in every month (2027-01-01)

Great City x Metropolis, map 20261216, economy 777, two months from saves at years 1, 10 and 30. Started from commit `f5b879c`.
Four economy changes came in on the way (larger buyers #2265, closing times #2272, block demand #2254, private owners' money #2294)
and gave every month new results, so "before" here is the newest main with this round's changes taken out, and both sides play the
same saves: #2309, #2308, #2304, #2301, #2298, #2293, #2291, #2289, #2283 to #2278 and #2266 reverted in that order, which they do cleanly.
**The owner's PC has not been measured yet**: one run of Benchmark.cmd on this will say what it comes to there.

Work a month, counted on one core:

| | Before | After | |
|---|---|---|---|
| Year 1 | 9,331 million instructions | 6,464 million | -31% |
| Year 10 | 7,492 | 5,516 | -26% |
| Year 30 | 8,067 | 6,166 | -24% |

Time a month in the cloud (4 cores, the two builds in turn, three months, best of five), ms:

| Lanes | Year 1 | Year 10 | Year 30 |
|---|---|---|---|
| 1 | 1,013 to 780 (-23%) | 861 to 687 (-20%) | 936 to 785 (-16%) |
| 2 | 660 to 529 (-20%) | 569 to 472 (-17%) | 627 to 534 (-15%) |
| 4 | 472 to 404 (-14%) | 424 to 369 (-13%) | 466 to 405 (-13%) |
| 8, on 4 cores | 615 to 553 (-10%) | 547 to 517 (-5%) | 551 to 494 (-10%) |

Most of what went was shared over the cores already, so the gain shrinks as lanes are added. Peak memory is where it was: 424 MB
on one lane and 461 on eight, against 425 and 459.

What gave the most, off a month at years 1, 10 and 30: signed deals looked up with the land price rounded in plain arithmetic (8%,
11%, 6%), private buyers' facts (3%, 5%, 8%) and the broker's price (5% at year 1 only).

What one core still plays alone counts about seven times as much on eight cores as what they share. It went from
1,085 to 1,049 million at year 1, 1,122 to 1,071 at year 10 and 1,554 to 1,455 at year 30.

What changed, each in a pull request of its own, with every month the same to the byte:

- **A broker's price for a building** (#2266): the second best bid is found with an early stop.
- **A building's place in the cap rate** (`value.rs` `CapSite`) is read once for all the conditions it is priced in.
- **A loan sized from two sides** instead of forty halvings.
- **The year's sales** are listed once for every firm that reads them.
- **A plan's years** are discounted four at a time, and the plan with no work in it once.
- **Renters' looks** (`households.rs`): most stop at whether the renter goes at all.
- **A sale's yearly return** (`deed_irr`) is found with a seventh of the looks.
- **Who owns a deed** (`firm_of`) is asked without comparing every firm's list each time.
- **Lists asked in order** are searched from where the last answer stood.
- **A private buyer's own facts** (`privatebuyers.rs`) are worked out once, not for every building it looks at.
- **A kept land price** is rounded in plain arithmetic.
- **Whether a firm has signed for a deed** (`room.rs` `signed_talk`) is looked up under the deed's name and its own. Since the closing
  times it walked every talk in the city, 16,500 times a month at year 10: 12% of that month, 7% at year 1, 5% at year 30.
- **What a firm's own sites still need** is read without listing the tape or making a record for each.
- **What a firm can put to work** is read once for its ticket and its budget (`room.rs` `Purse::on`).
- **An estate's other buildings** are found without asking who holds every lot in full.

**The wait from the click**, on the real page and the real engine in the cloud, year 30 with a large player:

- **News put away** (`src/state/newsAway.ts`). About one month in ten took several seconds to come up. Closing a news card, or old
  news passing by, took an alert out of the game, which made it another game to the engine: the months played ahead were dropped
  and the whole state was written out twice, 59 MB each. The page now notes what was put away beside the game and leaves it out
  of saves. That click went from 10.3 s to 0.13 s. The test browser is slow with large messages, so the app gains less.
- **The open items list** is made once for a new month, not once for each part of the page that shows it (#2297). With the news put
  away, the page's own work in a middle month went from 134 to 138 ms to 110 to 118 at year 10, and from 150 to 158 to 111 to 131 at
  year 30.

Godot's own part of the click can't be timed in the cloud.

Every shortcut is worked out the long way beside it under debug checks and compared to the bit.

**Checked**: two months at each of the three ages against main on 1, 2, 4 and 8 lanes, for each change; the same with every
debug check on, at the end; the engine's whole test suite; the money check for each; and, half way through the round, five other towns
(two hamlets, two small, one medium) dealt from nothing and played 20 years.

Tried and left, or looked at and not built:

- A building's site read in full only where clearing it would pay, and a renter's later looks drawn from a list kept up to date:
  0.1% to 0.2% each.
- The street's rent rolls read on the page before the click: 8 MB more between clicks, within the noise, and slower in a month
  where a screen asks the engine something new.
- A star, a buying rule or a Build desk step still drops the months played ahead, though no month reads them either. Keeping them
  means putting the new value on each month as it lands, and carrying it through a year played in one go.
- The scheme a lot would carry, kept beside its price once a firm has read it (#2306, closed): 0.3% less at year 1, 0.7% at year 10,
  0.2% more at year 30.
- The buildings a firm plans to rebuild appraised on every core: one core alone plays 14 to 22 million fewer, under 1% of the wait.
- The last three changes that went in each took under 2% off a month's work, which is where this round was to stop.
- A firm's appraisals kept from one step of its turn to the next: 3% to 4% at year 30, but an appraisal reads so much that the
  key would be as long as the work. Turned down before too.
- The year's sales kept while the cap tape stands still: about 1% at year 1, half that later.
- Half the dollars on a list found without sorting it: 0.7%.
- A fund raise that reads only the savers it reaches: under 2% before block demand (#2254), nothing measurable after it.
- The firms' log, the cap tape and a closed loan each shift a whole list down by one. It counts as 50 million instructions at year
  30, but it is a plain copy counted byte by byte, and takes about a millisecond.

What is left is spread thin. At year 30 one core alone plays the household register (349 million), the answers on buildings for sale
and their closings (250), the firms' turn (225) and the shops' rolls (181).

Two things seen on the way, both older than this round and left alone. With debug checks on, a new town stops at `heldviews.rs`
"the record of ... moved": the two records differ only in the notes of a kept price (`landKept`, `siteKept`), so the check is too
strict, not the town wrong. And `brokers_take` and `keenest_two` could pass over a firm that aims to borrow exactly a quarter and owes
exactly that, where rounding alone decides whether it borrows. Read in the code, not seen in any game played here.

## 43. A January with bids on the player's buildings

On the Great City, 96 purchases, five listings and 34 bids, the first January after listing took 152 s on a busy Linux
builder. Firms took 62 s, the portfolio step 42 s and off-market approaches 22 s. These are diagnostic times under load.
The cause is visible without a clock. Pricing one stale deed in the much smaller month-239 regression game allocated
14,410,473 bytes against 14,383,012 for a copy of that whole city. This could recur for each bidder before annual
appraisals ran. Keep the transaction order. Reuse the same valuation within one read pass, ask the renewal desk only
when a commercial lease qualifies, and share a guarantor valuation across the private lenders' application pass.

The year-25 first message took 208 ms of CPU time to escape for WebView and 54 ms with the block reader, median of
seven alternating trials on the same 45.6 MB reply, identical output. This measures the encoder alone. The page still
receives all the same fields. See [the long-career benchmark](LATE_MONTHS.md) for the two workloads and timing boundaries.
