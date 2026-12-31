# Moving the engine to Rust — the plan

Written 2026-12-12 at the owner's request ("I know I will want to move this
over to rust… write the Rust port plan"). For the owner to approve before any
Rust lands. The measurements behind the choice of Rust (speed, threads,
Rust vs C++) are in `ENGINE_SPEED_OPTIONS.md`.

## What moves, and what does not

| part | today | after the port |
|---|---|---|
| the engine (`src/engine/`, 126 files, ~119k lines) | TypeScript, run in a web worker | Rust, compiled to WebAssembly, run in the same worker |
| the interface (`src/ui/`) | TypeScript + React | unchanged |
| the map and the 3D city (`src/map/`) | MapLibre + three.js | unchanged |
| the city generator (`src/citygen/`) | TypeScript | unchanged (runs once, at a new game) |
| the build | Vite → one HTML file (`playable/`) | the same; the WebAssembly is inlined into it |
| tests, probes, tools (`test/`, `tools/`) | Node scripts calling the engine bundle | the same scripts, calling the Rust engine through the same functions |

**The destination is a desktop app** (owner, 2026-12-12: "I want to
eventually move to a desktop app so we can utilize the player's full PC"):
the same web page in a Tauri window, with the Rust engine running natively
beside it on every core. Until the app replaces it, the game stays one HTML
file opened from disk, and looks and plays the same: **the Rust engine is
built twice from one source** — native for the app, WebAssembly for the
HTML file — and every parity check runs on both.

Why this makes Rust the route, not just a fast option: in a desktop app,
JavaScript threads still cannot share the game's objects (each would get its
own 31 MB copy, the wall option 2 hit), while native Rust threads read one
copy safely. Native code also has no 4 GB memory ceiling and no garbage
collector, and runs ~2–2.5x faster than JavaScript (WebAssembly: ~1.5–2x).

## The one rule that makes it work

**Each piece is ported, proved identical, switched over, and its TypeScript
deleted — in that order, in small PRs to main.** At no point are there two
live versions of a rule for longer than one PR: once a piece is in Rust, its
rules are changed in Rust. The game is playable on main every day of the port.

"Proved identical" means what it has meant all December: the same state,
value for value, month after month, on the same seeds (the method of
`tools/perf-identical.mjs` and `test/helpers-determinism.mjs`), plus
`pnpm conserve` and `pnpm baseline:check` at the end of each phase.

## What the measurements say about the shape of the job

Measured on main, 2026-12-12:

- **80 of the 126 engine files (102k of 119k lines) import each other in one
  loop**, through `value.ts` (imported by 65 files) and `types.ts` (112).
  So the engine cannot be ported file by file in dependency order. It is cut
  along **call paths** instead: a function and everything it calls, starting
  from paths whose inputs are small and whose outputs are numbers.
- **The land price is the best first path.** `landPsfNow` takes a lot and a
  ~0.45 MB market and returns a number; 143 distinct functions run under it;
  it is ~12% of a late giant month. Step 1 of option 2 (#1170) already proved
  it can be priced away from the month and handed back exactly.
- **The random numbers are portable exactly**: mulberry32 (`market.ts
  mulberry32Step`), integer arithmetic only, per-channel streams in
  `s.streams`.
- **Floating point is the risk to retire first.** The engine calls
  `Math.pow` 191 times, `Math.exp` 183, `Math.log` 175 (plus `sqrt`, `hypot`,
  `cos`…). `sqrt` and arithmetic are exact in both languages; `pow`/`exp`/`log`
  are not specified bit for bit by JavaScript. V8's come from fdlibm; Rust's
  `libm` crate is also an fdlibm port. Phase 0 proves they agree on many
  millions of inputs (including every input the engine actually feeds them
  over a run); where one differs, the Rust side carries V8's routine.
- **JavaScript's object key order is a trap.** The engine iterates objects
  with `Object.keys/values/entries` (480 sites) and `for…in` (67). In
  JavaScript, keys that look like array indexes (`"1001940006"`, every bbl)
  come first in numeric order, then the rest in insertion order. Rust maps do
  neither. The state's maps are ported as a map type that reproduces exactly
  that order, or every loop over deeds runs in a different order and the
  month differs. TRAP: a value read through `serde_json::Value` (a query's or
  an action's arguments in `action_json`, anything built with `json!`) has its
  object keys SORTED, since serde_json is built without `preserve_order`. A
  query whose answer depends on key order (proforma.ts dominantOf on a tie)
  must be handed ordered pairs, not an object (batch 4).
  month differs.
  TRAP (actions, 2026-12-15): `serde_json::Value` (no `preserve_order`) sorts
  an object's keys. An action argument read through `Value` loses its order:
  a custom use mix `{ office: 0.5, multifamily: 0.5 }` came back
  multifamily-first, so the tie for its dominant use (the first key holding
  the largest share) broke the other way, and the build months, the cap and
  the cost all moved. Read an object argument whose ORDER matters with
  `actions::ordered_mix` / `ordered_arg` (the arguments' raw text, parsed
  into JsMap). A `json!` object sorts too: a record built with `json!` and
  then `from_value` loses its maps' order, so set those maps on the typed
  record afterwards (actions/dev.rs startDevelopment's `d.mix`). rs-action's
  `order` option checks named maps' key order.
- **Text the engine writes must match too**: news lines and labels use
  `toFixed` (860 sites) and `toLocaleString` (125). Both are ported as small
  formatting functions with their own tests against the JavaScript output.
- **Sorting**: 223 sorts. JavaScript's sort is stable, as is Rust's
  `sort_by`; comparators that can return NaN are found and fixed in
  TypeScript first, so both sides order the same.
- **The state's types**: `types.ts` is 6,849 lines with 97 exported types.
  They are generated into Rust structs once (phase 2), and saves keep their
  JSON shape, so every existing save still loads.

The Rust toolchain (1.97) is already on the machines that run this repo's
agents; the WebAssembly target and `wasm-bindgen` are added in phase 0.

## Phases

Times are working estimates for steady agent work with checks; phase 1
exists partly to correct them.

### Phase 0 — groundwork (≈1–2 weeks, ~6 PRs; no behaviour change)

1. `broadway-and-wall/engine-rs/`: a Rust crate, built to WebAssembly by
   `pnpm engine:rs`, and a CI step that builds it and runs its tests (kept
   inside the ~35 s smoke budget by caching; the build moves to the nightly
   suite if it cannot be).
2. The bridge: the WebAssembly loads in the sim worker, in Node (for tests and
   tools) and in the playable (inlined, like the worker today). A
   `?engine=rs` switch, off by default.
3. **Floating point proof**: `pow`, `exp`, `log`, `hypot`, `cbrt`, `log1p`,
   `expm1`, `cos`, `atan2` in Rust compared with V8 on random inputs and on
   every argument logged from a 20-year run. Any mismatch is fixed on the Rust
   side before anything else is ported.
4. **The random streams**: mulberry32 and the channel logic in Rust, matched
   draw for draw against `market.ts rng`.
5. **The key-order map** and **the formatters** (`toFixed`,
   `toLocaleString` as the engine uses them), each with tests against the
   JavaScript output.
6. **The parity harness**: `test/rs-parity.mjs`, which runs a function (and
   later a month) both ways and reports the first difference, field by field.

### Track D — the desktop shell (in parallel; does not wait on the port)

Today's game (TypeScript engine and all) in a Tauri window: an installer,
saves on disk, the sim and helper workers as today. It does not depend on
any phase above, so a separate agent can build it alongside phases 0–1, and
the app is real and testable long before the engine is fully ported.

- **Tauri** (Rust; ~10 MB installers; uses each system's own web engine:
  WebView2/Chromium on Windows, WebKit on macOS, WebKitGTK on Linux) over
  **Electron** (bundles Chromium: identical rendering everywhere, ~100 MB+
  installers). Check the map and the 3D city (MapLibre, three.js, the sea
  shader) on macOS WebKit early; if it falls short, Electron is the fallback.
- The app serves the page itself with the cross-origin isolation headers
  (COOP/COEP), so shared memory and WebAssembly threads are available from
  the first build.
- Saves move from browser storage to files; autosave and the save list keep
  working; old browser saves can be imported.
- The single HTML file keeps shipping until the owner retires it.

### Phase 1 — the land price in Rust (≈2–4 weeks, ~5–8 PRs) — THE TRIAL

The 143 functions under `landPsfNow` (the residual, the development pro
forma, construction quotes, the use mix, products, underwriting), ported as a
pure function `land_prices(recs, market) -> prices`, used exactly where
#1170's helpers are used today: as the firms' turn opens, and when a lot is
read cold.

Each PR ports a slice bottom-up (the use mix and products, then the
construction quote, then the pro forma, then the residual), each slice proved
against the TypeScript on every lot of the reference towns.

**What phase 1 reports to the owner, measured:**
- the late giant month with land prices from Rust, both builds: native (what
  the desktop app gets) and WebAssembly (the HTML file), on one thread and on
  the helper cores;
- how many parity fixes it took per 1,000 lines, and of what kind;
- a firm estimate for phases 2–5.

**Gate: the owner decides whether to continue** on those numbers (decided 2026-12-12: continue the whole port; see "What the owner approves now"). If the
answer is no, the Rust land price can stay (it is proven and faster) or be
removed whole; nothing else depends on it.

### Phase 0 and 1 — what was measured (2026-12-12)

Landed: #1175 (crate, build, bridge, `?engine=rs`), #1179 (V8's Math in
Rust, bit for bit), #1180 (random streams, key-order map, formatters,
`test/rs-parity.mjs`), #1181 (the land price in Rust, proved on every lot),
#1183 (the land price wired into the month behind the switch).

**Parity.** Every lot of the default map (new game and three months, at the
firms' pause and at month close: 8,100 lots) and of the giant map at year 20
(15,682 lots) prices identically, bit for bit, in WebAssembly and native
(`test/rs-land.mjs`, `engine-rs/src/bin/land-check.rs`; both run in CI's
rust job). With the switch on, 36 months on two seeds give states identical
to the TypeScript baseline (`perf-identical`), and MEMO_CHECK re-strikes
every Rust price in TypeScript without a difference.

**Parity fixes: 4 in ~2,700 lines of Rust (≈1.5 per 1,000 lines), none of
them a game rule, none needing a TypeScript change.**

| kind | count | what |
|---|---|---|
| floating point | 2 | `pow`: a transcription slip in one line of V8's fdlibm; `log10`: V8 uses the older fdlibm routine, not FreeBSD's |
| formatting | 1 | `String(x)`: Rust's shortest-digit printer breaks an exact midpoint upward, JavaScript to even |
| key order | 0 | |
| other | 1 | the market crossing as JSON: serde_json's default float parser is not exactly rounded (`float_roundtrip` is) |

Phase 1 alone: 1 fix in ~1,190 lines (≈0.8 per 1,000). The `Math`
functions were checked on 3M random inputs each and on all 527M calls a
20-year game makes; every result was identical after the two fixes.

**Speed: the late giant month** (year 20 save, 6,273 lots, 4 cores, `tools/perf-engine.mjs`):

| | one thread | 3 helper cores |
|---|---|---|
| TypeScript | 4,284 ms | 3,968 ms |
| land prices from Rust, WebAssembly (the HTML file) | 4,079 ms | 3,818 ms |
| land prices from Rust, native (the desktop app; worked out: the month above with the measured native land time swapped in) | ≈3,990 ms | ≈3,800 ms |

On equal work, a cold pass over every lot of that town: TypeScript 782 ms,
WebAssembly 382 ms (**2.0×**), native 279 ms (**2.8×**). The month moves only
5–7% because the land price is now a small part of it: after #1170 and the
memos, TypeScript spends about 550 ms of the 4.3 s month on land, and Rust
prices the whole town in 349 ms (WebAssembly) or 259 ms (native).

**What this says about the rest.** The port itself is cheap to keep exact:
the only faults were in the plumbing (math library, number printing, the
JSON crossing), all caught by the harnesses, all now fixed for every later
phase. The payoff is per piece of code moved: about 2× in WebAssembly and
about 3× native on numeric code. The month gains that only once the rest of
it moves, which is phases 2–4. Firm estimate on the measured rate (~1,500
lines of TypeScript ported and proved a working day, slower in stateful
code): phase 2 three to four weeks, phase 3 ten to twelve weeks, phase 4 two
weeks, phase 5 three to four weeks: **about four to five months in all**,
as the plan said. A finding for phase 2: a typed Rust struct writes its
fields in a fixed order, but a JavaScript object's key order is the order
its keys were first set, so states round-trip byte for byte only if Rust
keeps that order (a key-order map, `engine-rs/src/jsvalue.rs`) wherever the
engine or a save reads it.

**Recommendation: continue.** Parity costs about one plumbing fix per
thousand lines, and the speed gain per line is real. The land price alone is
not worth keeping for speed (5–7% of the month); it is worth keeping as the
first proved piece.

### Progress after phase 1 (2026-12-12)

- **#1184 — the state through Rust and back, byte for byte.**
  `engine-rs/src/jsvalue.rs` holds a JavaScript value as the state does
  (objects in JavaScript's key order, strings as UTF-16) and reads and writes
  JSON exactly as `JSON.parse` / `JSON.stringify`. `test/rs-state.mjs` (and
  `json-check` natively) round-trips the saved state: default map identical;
  giant year 20 (30 MB) identical, 4.3 s in WebAssembly, 0.6 s native. So a
  whole-state crossing each month is too slow in WebAssembly: the state must
  cross in parts, as the phase says.
- **Every land price read in Rust, one lot at a time** (the next PR): a
  profile of the late giant month showed most land reads miss the town pass
  (they are asked before the firms' pause, on the market as it stood then).
  `value.ts landPsfNow` now asks Rust on every miss; the market crosses once
  while it lasts (keyed on `LAND_CTX`), ~7 a month. The one-thread town pass
  is dropped: pricing lots as they are asked is faster. Months 2–4 of the
  giant year-20 save, one thread: TypeScript ≈5.5 s a month, Rust land
  ≈4.8 s (**≈12% faster**; the town pass gave 5–7%). Proved: MEMO_CHECK
  re-strikes every Rust price (12,533 on the default map over six months;
  5,320 in the giant year-20 month; `test/rs-month.mjs` in CI), `perf-identical` 2 seeds × 36 months identical,
  helpers-determinism and memo-purity unchanged.

- **The land residual's schemes from Rust, and the Rust land path twice as
  fast** (the PR after): `value.ts residualCoreOf` (the residual every whole
  land read and the land queue run) takes each scheme's pro forma lines from
  Rust (`land_schemes`) and runs a pro forma in full only for the few
  schemes whose building it keeps (`RsProForma`, lazy). And the Rust land
  path itself: profiled natively (callgrind), 44% of it was `exp` and `pow`
  recomputed with the same arguments for one lot (the band kernels, the
  location rent); a small memo keyed on the arguments' bits returns exactly
  what the call would. Native 41 → 21 µs a lot, WebAssembly 62 → 32 µs.
  Months 2–4 of the giant year-20 save, one thread: TypeScript ≈5.5 s a
  month, Rust land ≈4.3 s (**≈22% faster**). Proved: MEMO_CHECK works out
  every scheme's lines again in TypeScript (132,537 on the default map in one
  month, 79,827 in the giant month; no scheme where Rust and TypeScript
  tried different ones), every lot's price bit for bit in both builds,
  `perf-identical` identical.

- **The game state's types in Rust, generated from types.ts** (phase 2's
  first bullet). `tools/rs-types.mjs` reads `types.ts` with the TypeScript
  compiler and writes every type `GameState` reaches (524) as Rust
  (`engine-rs/src/state/types.rs`, 6,761 lines; serde): objects as structs,
  string-literal unions as enums, records as `JsMap` (keys in JavaScript's
  order), `T | null` kept apart from absent, numbers as `JsNum` (JSON's null
  read as NaN, as JSON.stringify writes NaN and the infinities). Five places
  stay a dynamic value (a union of objects, an `unknown`). `--audit <state>`
  walks a real state against the types and lists every mismatch at once.
  The state reads into the types and back with every value intact: default
  map (new game, months 1–2) and giant year 20 (33.8 MB; native 0.6 s,
  WebAssembly 0.66 s warm). CI: `rs-types --check` (smoke) and the round
  trip in both builds (rust job). The typed state is a cargo feature
  (`typed-state`), off in the build the game ships: its serde code is ~3 MB
  of WebAssembly.

  **What the typed state found in types.ts** (fixed in types.ts, no
  behaviour change): `econ.rentPath` holds only the classes whose index has
  moved (now `Partial`); every street tenant carries `zSeen`, set through a
  cast and never declared (now declared); `CityLoan.modM` the same (now
  declared); a cleared lot's `built[bbl].class` is `"land"`, written through
  a cast (kept, and read in Rust as a class or "land": `OVERRIDES` in
  rs-types.mjs). Two numbers JSON cannot carry: a firm's talk with no
  deadline (`negs.*.T = Infinity`, which save.ts already restores on load)
  and the holes of a sparse array (`economy.servedM`); both read as NaN.

**Where the month goes once land is in Rust** (giant year-20 save, one
thread, profiled, ms a month of ≈4,550): the firms' turn — tickRivals 1,100,
the listings they review (tickListingAbsorption) 870, the owners they ring
(tickOffTape) 640 — then the street's tenants 330, the city's firms 320, city
growth 280, listings 260, households 250, the land queue 110. The market
and the economy (`tickEcon`, `tickEconomy`, `tickDemand`) are under 1%
together. Within the firms' turn the time is spread over hundreds of small
functions (no one over 4%), all reading the state: no further kernel moves
the month much. So:

- phase 3's order is right for correctness (self-contained first) but gives
  no speed until item 6 (the firms); the speed of phases 2–4 comes all at once,
  when the month runs in Rust on the typed state;
- the state cannot cross each month as JSON (giant: 4.3 s in WebAssembly,
  #1184), so a ported subsystem must run on the state where it lives: the
  typed state above is where every port from here works, and TypeScript reads
  the state back only for the interface, once a month.

- **Phase 3's method: the month's steps on the typed state, proved by
  replay** (the PR after). `engine-rs/src/month` holds steps of the month
  ported to run on the typed state; `test/rs-step.mjs` proves each one: for
  every state of real games (two seeds, a new game and twelve months) and
  eight jittered copies of each (every scalar on the state, the market and
  the economy scaled by a factor in [-1, 3), so branches a young game never
  reaches are reached), the state is read back from its own JSON so both
  sides start from the very same numbers, the TypeScript step and the Rust
  step are run on it, and every value after must be the same. A deliberate
  one-ulp fault in a Rust step is caught (the jitter is what catches it: the
  plain early-game states did not). First steps: `tickOilPrice` and
  `tickOpexInputs` (inputs.ts), with the cause ledger they write
  (`why.ts`: why, whyOnce, whyNation, trimWhy) and JavaScript's key order
  for maps (`JsMap::set`: array-index keys first, ascending). One parity fix:
  `a += x - y + z` is `a + (x - y + z)` in JavaScript, not left to right
  (kind: float, an evaluation-order slip). 468 replays identical.

- **More of the month's small steps, and `toPrecision`** (the PR after):
  `tickApprLag` (value.ts, the appraisers' lag), `syncFiledPlans` (dev.ts,
  the plans on file), and the first of market.ts: `stepCredit` (the window
  before there are banks) and `tickCapitulation` (how long concessions have
  stood at their deepest). `fmt.rs` gains `to_precision` (exact, as
  `to_fixed`: checked against JavaScript on 1.8 million numbers in
  `rs-parity fmt`). The generated types now hold `Record`s over a union of
  keys as `JsMap` (the engine iterates them, so their key order is state),
  and every string enum has `as_str`. The replay jitters arrays too, and a
  step can ask for what it needs to do anything (`PREP` in rs-step.mjs: a
  state with no banks for `stepCredit`, a year of marked sales for
  `tickApprLag`), so the branch a young game never takes is taken.

- **The trades and the cycle in Rust, the engine's tables generated, and the
  ledger's economy entries** (the PR after): `tickIndustryCycle` with
  `derivePhase` (the cycle dated off the town's payrolls, rumours and all)
  and `locationCost`; the cause ledger's `whyTrade`, `whyIndustry`,
  `whyTown`, `whyExports` and `whyHouseholdSpend`, replayed by asking every
  one of them (`whyEcon` in rs-step). `tools/rs-tables.mjs` writes the
  constant tables a step reads (the 68 industries' labels and trends, the
  trades' map onto them, what households' spending buys, the rent base, the
  cycle-dating rules) from the engine bundle into
  `engine-rs/src/month/tables.rs`, objects in JavaScript's key order;
  `--check` in CI. Copying a table by hand is how a port drifts. (A few
  private constants are exported for it: `AGGLOM`, `MOM_UNITS`, `PKG_EASE`,
  `RUMORS`, the dating rules, `CAT_WORD`.) rs-step now says, step by step,
  in how many replays the step moved the state, and fails a step that never
  did: a replay that changes nothing proves nothing. The typed-state test
  builds use a `typed` cargo profile (no LTO): 84 s instead of ~5 min, the
  same numbers (Rust has no fast-math). 1,404 replays identical.

- **The tenant books, the supply queue, and a step's return value** (the
  PR after): all of `tenantBooks.ts` (`tenantFin`, `tickTenantFin`,
  `bookProfile`, `revAnchor`, the street cohorts `tickStreetTenants`, and
  value.ts `hashNormal`), replayed as a month of the books of every street
  tenant (`tenantBooks` in rs-step; some books opened afresh, some tenants
  in sheds); `settleSupplyDeliveries` with `ensureQueue` and
  `syncSupplyViews` (supply.ts); `tickSwans` (swans are off, `SWANS_OFF`:
  only that branch is ported, and the Rust stops if they are switched back
  on). A step's return value is compared too (`state_step` appends it after
  a \u0001). types.ts declares `econ.settledBbls`, written through a
  cast (and the casts on a tenant's `empRef`, already declared, are gone).
  Parity notes: JSON.stringify writes -0 as 0,
  and the typed state now does too (kind: serialisation). The bundle's
  entry now includes `swans` and `types` (their constants feed
  rs-tables; no export was lost). 2,808 replays identical (twelve entries).

- **The nation and the contractors** (the PR after): `tickNation` (the
  neutral rate, supply shocks, spendNation, the credit cycle,
  tickHouseholds, the recession clock, Okun, the Phillips curve, the chair
  and the committee, the term premium and the loan index; every draw on the
  "nation" stream) and `tickContractors` (the book, backlogs, the lowest
  bid, the awards to the player and to firms, failures, re-tenders,
  entrants, whyTrades). rs-step's bot now breaks ground once (a 40M purse),
  so the months it replays carry a player's job, and `RS_COVER=1` lists the
  news a step wrote: awards, re-tenders, failures and entrants were all
  reached. 2,548 replays of fourteen entries identical.
  Ported as is, for the owner to decide (a fix is its own TypeScript PR):
  market.ts `n.curveSm` starts from `(n.curveSm ?? x) + (x - (n.curveSm ?? 0)) / 12`,
  which is 13/12 of the first month's curve, not the curve; the rate
  decision's news and `raiseAlert` unshift onto the news without its
  120-item cap; tickHouseholds' `gapPrev` is never read, and `DEM.PROF`
  is 0 but still multiplied in. Parity note: a required number stored as
  NaN is written as null, which TypeScript reads back through `??`
  defaults and Rust keeps as NaN; no state the game reaches has one.

- **The cap-rate read-out** (the PR after): propmarket.ts `tickCapRead`,
  whole: `tickLocBeliefs` (what buyers have seen of each submarket) with
  value.ts `locRiskTable`, `locFill`, `locBandCounts`, `locMonths`,
  `credShrink`, `trigamma`; and `tickCapReadInner` with the appraisers' grid
  (`within`, `gridBeta`, `gridS2`, `gridQ`, `capIndex`, `zCap`, `netCap`,
  `toRef`, `wMedian`) and its ledger entry (`engine-rs/src/month/capread.rs`).
  The constants come through rs-tables (a few exported for it: `TAPE_MONTHS`,
  `MIN_EVIDENCE`, `RIDGE`, `CAP_Q0`, `Q_PRIOR_YRS`, `HUBER_K`, `HUBER_PSI2`,
  `CLASS_WORD`). Its PREP thins and ages the tape, mixes every kind of print,
  restarts indexes, makes a grid singular, gives the volatility a year record,
  and makes submarket records new, old-style, unbelieved, long, or one band
  alone: every branch reached (counted in a throwaway instrumented build).
  518 replays identical over 36 months. Parity note: the replay reads the
  state from JSON, where a NaN is null; in JavaScript `null` is 0 in
  arithmetic, in Rust NaN, so a PREP must not write null into a number the
  step does arithmetic on (kind: harness).

- **The street by quality, the land read, and the city's month** (the same
  PR): bands.ts `tickBands` with its band reads (`bandReadOut`,
  `filteredBandReadOut`, `believe`, `recentre`, `moveOdds`, ...) in
  `bands.rs`; propmarket.ts `tickLandRead` and its grid in `propmarket.rs`;
  and market.ts `tickEcon` whole in `econ.rs`: the register's people, the
  wage-price system, productivity, the secular eras and the online share,
  each class's month (expectations, starts, deliveries, demand, the firms
  counted off the map, sublet, vacancy), the rents read off the leases
  (`filteredReadOut`) with their ledger marks, growth expectations, the
  build cost and the contractors, the history line, and the month's reads
  (`noteReads`, `whyVacancy`, `whyMark`/`whyAt`), calling every step above
  in the TypeScript's order. Its PREP sends the month off its usual path
  (a class counted off the map afresh, the street without its rolls or its
  firms, firms looking for a first shed, eras ending, the contractors'
  opening, the office glut the news tells of). Found in passing: plans.ts
  and tenantMarket.ts both export `COMP_WINDOW_M` (12 and 6), so the bundle
  kept neither; tenantMarket.ts adds the alias `RENT_COMP_WINDOW_M`. Also
  ported as is: the land read keeps prints `>= month - TAPE_MONTHS` while
  `landS2` keeps `> month - TAPE_MONTHS` (37 months against 36); an early
  exit in tickLandRead after the index's variance has grown leaves
  `landReadOut` unaged; the comment "the read stands where it was" is
  contradicted by the no-window branch setting `landIdx` to the index;
  bands.ts comments call `nb` the band's swing taken back out, but
  `recordLease` multiplies it by the band's rent; turnover.ts says
  absorption.ts re-exports `GROSS_TURNOVER` and it does not. `capread.rs`
  and `propmarket.rs` each carry the appraisers' grid helpers (`within`,
  `gridBeta`, `gridQ`, `wMedian`): to be made one module.

- **The economy's month in Rust, and typed arrays held as their values**
  (the PR after): `TypedArray` in the typed state is now the decoded
  elements of their own type (a Float32Array write rounds to f32, the integer
  arrays wrap as ToInt32, a Uint8ClampedArray clamps and rounds half to even)
  and writes back the very `{__ta, b64}` bytes save.ts writes. economy.ts
  `tickEconomy` and `economyToEngine` ported (with sfc.ts's ledger moves,
  households.ts `householdMoney` / `registerPayroll` / `registerLabour` /
  `taxRate` / `thetaNat`, market.ts `shortIndexOf` / `lenderDebtCap`, the
  output solve, the named links' flows, posted pay and prices, quality, and
  the yearly `whyPay` / `whyOrders`). Every branch reached by a replay
  (counted in the TypeScript, then the counters removed). rs-step compares
  a typed column element by element: V8 and Rust write different NaN payload
  bits, which no JavaScript value can tell apart; a jittered state the
  TypeScript refuses (sfc.transfer throws on a non-finite amount) is counted
  and not replayed. Not ported: a packed household register
  (unpackHouseholds: the Rust stops). 1,090 replays identical (fourteen
  entries); 356 of the two new steps at six jittered copies.

- **The parcel table in Rust, and the lot as the city reads it** (the PR
  after): `ParcelRecord` generated from src/data/types.ts; the wasm takes the
  city's table once (`parcels_load`, the real city's 1,473 lots read and
  written back value for value by `parcels_check`). `engine-rs/src/month/lots.rs`
  ports value.ts `resolveRec` and `resolveRecBare` with everything under them:
  mix.ts `mixOf` / `useSf` / `uses` / `commercialShare`, leasing.ts
  `isCommercial`, the rentable feet (`rentableRatio`, the vertical core),
  plates.ts `stacksOf` / `typicalSuiteSf`, `liveDemand`, merged sites, the
  delivered building, `anchorOpen`, the cornice datum (`blockGeo`), the town's
  maturity, `siteGroundMult` and the anchor's trade-area draw. rs-step gains
  READERS, judged on what they return (each must give more than one answer),
  and a PREP that writes a record on the town (deliveries, sites, a cleared
  two-block site big enough for a centre, rezonings, variances, landmarks,
  drifted blocks, an anchored centre on a player's deed). The trade-area walk
  goes over every deed in table order where the TypeScript walks a grid's
  candidates: the candidates are a superset of the circle in the same order,
  so the sum is the same. value.ts keeps its views (the snapshot of the town,
  the cornice memo) on object identity; Rust keeps them per state read, which
  is what a replay gives the TypeScript, and they are to be keyed on the
  month and the record's writes when the month itself moves to Rust. The
  reference city has no vacant lot of 100,000 sf, so only the PREP's
  assembled site reaches the trade-area branch.

- **Rent, the town's demand, the stamps and the firms' beliefs** (the PR
  after): `engine-rs/src/month/rent.rs` ports value.ts's rent and occupancy
  by use (`useRentPsfYr`, `useOccupancy`, `overallScore`, `locationRentMult`,
  `streetLetShare` and what is under them), judged as a reader (`rentAll`).
  `demand.rs` ports demand.ts `tickDemand` (the block model, employment, the
  transit and park lines, the city's funding, civic lot takings and the voided
  contract). `stamps.rs` ports `stampStockVintage` and `stampBands`;
  `beliefs.rs` ports beliefs.ts `tickBeliefs` with credibility.ts. Constants
  reach Rust through grouped exports (`DEMAND_K`, `BELIEFS_K`) and aliases
  where two modules export one name (`LOC_RENT_SPREAD`, `VALUE_DEMAND_GAMMA`).
  Finding, for the owner, not changed: in `stampBands` a delivered building
  is read as its override, which has no demand score, so its location premium
  is NaN and the TypeScript always skips it; the Rust skips delivered
  buildings by name, to the same effect. Not reached by any replay: a voided
  contract with an agreed deposit (no state has talks at that point), and the
  rumour of a new line (it needs a line year within the replayed months).

- **The firm's founding mind, its forecasts and its leasing edge** (the PR
  after): `engine-rs/src/month/mind.rs` ports firmMind.ts `foundMind` /
  `mindOf` (the capital table, the founding draws, the principals and their
  ages, the fund's horizon) and plans.ts `ownTilt`; `forecasts.rs` ports
  forecastRecord.ts `tickForecasts` and letRecord.ts `tickLetEdges` with
  credibility.ts `credibilityFromSums`. The capital table reaches Rust one
  field a table (`CAPITAL_PREMIUM`, ...; a missing hold or life is `[]`).
  firmMind.ts `mindFlat` (every founding draw at its median) is a test
  switch the game never turns on, and has no port. The PREP forgets minds on
  every kind of capital, with founders, ages and dealt leverage, so a mind
  founded in Rust is compared whole. 112 replays identical.

- **The street's flats** (the PR after; the first slice of subsystem 2):
  `engine-rs/src/month/flats.rs` ports streetRolls.ts `tickStreetFlats`
  (each block's book re-priced on its own lettings, its due leases renewed or
  lost, the town's renters let in proportion to its pull; or, with the
  household register running, its pull and ask posted for the households),
  with `readFlats`, `measureFlatBands`, `flatUnitSf`, the private leasing
  stream (`privately`), market.ts `recordDeal` / `priceLevel12`,
  absorption.ts `staleDiscount`, citygov.ts `renewalAsk`, rivals.ts
  `gradeOf` and letRecord.ts `noteLet`. streetRolls.ts's `growing` (the
  opening's fill) is false after the opening, and the step is ported for that
  case. 56 replays identical; the PREP turns the household register off on
  most jittered copies, so both branches run.

- **The desks' prices and the player's fund** (the PR after; subsystem 3
  begun): `engine-rs/src/month/pricing.rs` ports pricing.ts (`liveSpread`,
  `costFloor`, `economicCost`, `bankRatePct`), lenders.ts `deskPricing` /
  `deskPxOf`, sponsor.ts `sponsorStanding`, market.ts `shortIndexOf` and
  credit.ts `lineLender` / `locRate`, judged as a reader (`pricesAll`).
  `fund.rs` ports fund.ts `tickFund` (with `settleFund`, the waterfall, the
  reserve, the LPs' pace review, default and the fund's end), `tickTrustNote`
  and notes.ts `tickFirmHeldLoans`, with types.ts `logBooks` for a line that
  names no deed and `pnlAdd`. types.ts `mleg` writes only the money audit's
  probe, so it has no port yet; the audit's legs need it when the month moves
  to Rust. Not ported: `tickFundRaise` (it reads the investors' street,
  rivals.ts `firmEntryPitch`) and sim.ts `windDownFund` (it reads the
  building's value). Finding, fixed in the generated types: a field
  `x?: T | null` (five: the fund, the trust note, a mezzanine loan, a goal,
  an IRR) lost a stored null on the way into Rust, because serde reads a null
  Option as absent; the game writes `trustNote = null` itself. Such fields
  now keep it (`opt_nullable`). The 810 optional numbers still read a stored
  null as absent, as every replay so far has; a stored null there is a NaN
  the TypeScript wrote, and the question is left for when it is met.

- **The land price and the building's value on the typed state** (the PR
  after): `land.rs` crosses the typed market and lot into the phase-1 land
  kernel exactly as landRs.ts `landMarketRs` / `landRecRs` lay them out,
  refusing what they refuse (a null, NaN or infinity in what crosses), so
  value.ts `landPsfNow` and `landValue` need no TypeScript (reader `landAll`).
  `value.rs` ports value.ts `noiYr` (a building's), `capRateFor`,
  `locRiskPremium`, `incomeValueAsIs` (both lease adjustments: the street's
  own roll and the in-place index), `leaseUpMarkAt` (an unowned record's),
  `leaseUpWeight`, `landAppraisalFloor`, `assetValue`, `occupancy`,
  `marketRentPsfYr`, `taxBorneShare` and proforma.ts `wreckCost` (reader
  `valueAll`). The phase-1 kernel's own copies of some of these (on its own
  market layout) are left as they are. A refused market or lot has no price
  in Rust; no replay met one. One ambiguity carried from the typed state: a
  per-class number stored as null and one stored as NaN both read as NaN,
  where landRs.ts takes `filedAt`'s null as 0 and refuses a NaN; no replay
  met either. This unblocks streetRolls.ts `syncStreetRolls` (leasing.ts
  `streetLease` assesses the building), sim.ts `windDownFund` and the firms.
  `street.rs` ports `syncStreetRolls` itself, with `syncFlats`, the firms'
  identities (`ensureFirm`, `indOfTrade`, `lvlNow`, `rentSpw`,
  `firmNeedNow`), `toSeekers`, `movePreleasedIn` and leasing.ts
  `streetLease`, `minLettableSf`, `tenantExpensePsfYr` and the deposit; the
  PREP pre-lets deliveries on letters of every shape, takes buildings off the
  street and brings sold ones back with their books. Not ported:
  `growOpeningStreet`, which runs only when the town is founded. A lease
  field that is NaN (a jittered letter with no rent) is kept as the
  TypeScript keeps it, not dropped.

- **The banks' month** (the PR after): `lenders.rs` ports lenders.ts
  `tickLenders` whole:
  - the debt markets shutting and reopening (debt.ts `windowOpen`,
    `underwritingStandards`);
  - the receiver's payouts (`tickReceivership`);
  - every desk's named book, counted from loanbook.ts `cityLoanBook` and
    `deskTotals`, and the tape of new lending;
  - the panic after a failure;
  - the deposit market (`tickDeposits`, `bankFunding`);
  - each desk's statement, losses (`trackLosses`, `expectedLoss`), capital,
    parent and dividend, and its appetite;
  - closure by each charter's rule, with `maybeRaiseInsurance`,
    `repudiateCommitments`, the failure's cause and types.ts `raiseAlert`;
  - the reopening;
  - `priceDesks` and the credit window.

  The PREP fails, reopens and recapitalises desks, unprices deposits, starts
  panics, and puts the town's loans in default, on watch and on the tape.

  Not ported, because no state the game makes needs them:
  - `seizeDeposits` changes nothing while the operating account sits inside
    the insurance limit (`cashSplit`);
  - `initLenders` runs only for a state with no lenders.

- **The desks' quotes on the street** (the PR after): `quote.rs` ports
  debt.ts `quote` as a borrower who is not the player gets it (no standing,
  no file, no concentration, no hold size). It comes with:
  - the products (`PRODUCTS`, generated as rows) and pricing.ts `lossClassOf`;
  - the risk model: `deskRiskView` with the land tape, the balloon loss
    curve, `deskAdvance` and its reference loss, `loanEl`;
  - `statedLtv`, `productSpread`, `requiredDscr`, `loanMin`, `sizeRest`
    with its repricing passes, and `windowOpen`;
  - amortize.ts `monthlyPayment`;
  - rivalDebt.ts `deskQuotes`;
  - the contest: `matchedRate`, `noteShutOut`, `noteCompetition`.

  It is proved by the reader `quotesAll`. Every replayed state quotes a grid
  of buildings (three values, five yields including none and a loss, five
  classes and none, three conditions, with and without a plan's value). A
  contest is settled on each grid point, and each sheet's spread, advance,
  coverage and least loan are read. The PREP moves the desks' appetite and
  records, the town's own tape, the outlook and the window.

- **The building's own rent** (rides with the quotes, because main brought it
  while they were in review): subjectRent.ts `subjectRentMult` and value.ts
  `apprRentPsfYr` in `rent.rs`, read where TypeScript reads them: a standing
  building's `noiYr`, the street roll's market and the in-place gap in
  `incomeValueAsIs`, and the leasing commission in `leaseUpMarkAt`. The PREP
  writes reads on hundreds of buildings (some on an older building on the
  lot, some months old). A mutation in the read (×1.001 on its premium) is
  caught by `valueAll`.

- **The street's new leases as evidence** (step `noteStreetSubjectRents`,
  `subject.rs`): each street lease that starts this month moves its
  building's read, against the market sim.ts reads for it (the owner's grade;
  a firm's deed on the age curve, a street deed at its own index). The PREP
  starts leases this month on every use, with and without free months, on
  buildings with reads fresh, old and about an older building, and on the
  player's deeds.

- **The brokers' surveys** (steps `tickBrokerSurvey` and `tickLandSurvey`, `surveys.rs`, on `tape.rs`'s
  `pushPrint` and `pushLandPrint`): each class's six indications on its month of the quarter (the second-best
  firm's number for a stabilised building, income plans only, read as a cap through its stabilised income), and the
  land panel's two lots a month (the land funds' and builders' second-best number, or a land fund a sponsor would
  raise where the street has none; a year with fewer than half the lots bid prints nothing). Wired with `viaRs`
  (2026-12-15). The PREP moves the month across the quarter and the year, stresses firms, turns builders into pure
  land funds and back, and seeds a year's tally that passes and fails the censoring rule.
- **Your portfolio desk** (step `tickPortfolio`, `portfolio.rs`): a book taken to market gets one indication a
  month from the firms that can close it whole (`portfolioQuote`, `portfolioBuyers`, portfoliosale.ts
  `packageCanClose`, rivals.ts `packageFinance` and `packageRoom`), an approach lapses with its bid, and a fund behind
  its deployment pace rings with a number for a slice of your best buildings (propmarket.ts `packageBids`). TRAP:
  value.ts `asOutsider` hides your undisclosed deeds from every read under it (`hiddenFromStreet`); in Rust it is the
  `outside` flag, carried to dealView and to inPlace (room.rs `in_place_noi_as`). `marketAppraisal` does not read it:
  your deed is always appraised as yours. TRAP: market.ts `rrange` draws on the econ stream by default (draws.rs
  `rrange` is the leasing stream's). The PREP gives you forty deeds, a book on the market in each state (young and
  stale, bids live and lapsed, an approach with and without its bid) and opens closed-end funds behind their pace.
- **The land tape** (step `landSales`, `listings.rs`, the first piece of sim.ts `refreshListings`): each private
  owner's vacant lot, at its review (`deedBasisMonth`), listed where the lot is ripe or a land fund would clear the
  owner's reservation (`landFundBid`, `ownerAskPsf`). Wired in the month with `viaRs`; so is `noteStreetSubjectRents`
  (2026-12-15). Found by the replay: sim.ts's `DEED_BASIS` memo was keyed without the lives' anchor
  (`s.lifeAnchorM`), which the game never changes but a jittered replay does; the key now carries it.

- **The register of deeds** (reader `holdersAll`, `owners.rs`): owners.ts
  `buildRegister`, `register` and `holderOf` (the tiers by size and by lot,
  the dirt pools without institutions, the power law inside a tier, the
  salt of a deed that traded, the families that used to be firms). It is
  memoised per town and mix as the TypeScript is. It reads the mix the game
  froze (`s.registerMix`); a bare state's mix (composition.ts) is not ported,
  because the month never sees one. The PREP salts traded deeds, pins deeds
  to retired families (some traded since), and hands deeds to the city and
  to firms. This is the first piece of the street's loans (`tickStreetLoans`).
  A holder's id is its tier's letter and its place in the tier, major `M{i}`,
  middle `m{i}`, small `s{i}` (`holder_id_of`; until 2026-12-13 major and
  middle were both `m{i}`, which this replay found on seed 12007; an older
  save is split by holderIds.ts).
  TRAP: that migration is TypeScript only. The Rust month runs only after
  TypeScript's load path and advanceMonth entry, which migrate first; when the
  month is wired, the Rust month refuses a state without `holderIds == 2`.

- **A building on the table** (reader `dealViewAll`, `dealview.rs`):
  propmarket.ts `dealView`, the part of every bid that does not depend on
  the bidder, for a deed the street reads off the market (not the player's,
  nothing disclosed). It ports `upkeepOf`, dev.ts `catchUpCapex`,
  `locRiskPremium` with its growth, debt.ts `streetRefiProceeds`,
  `stabViewFor` and `streetRateAt`. It covers the ordinary read, the
  courthouse steps (bridge money, the bottom of the grade), the stabilised
  survey read and the no-loan read. The PREP grades listings, opens and
  refuses conversations, wears deeds, tags products and writes location
  tables.
- **The roll in place** (`holding.rs`, read through `dealViewAll` and
  `valueToAll`): the disclosed roll and the player's own deed. This is
  value.ts `inPlace` with a holding (`asIfOwned`, `contractNoiYr`,
  `holdingNOIYr` and the operating statement's NOI: leases, recoveries on
  net, gross and base-year terms, the flats' roll, the tax roll with its
  abatement, the ground rent). It also ports `physicalOcc`, `rollTerms`
  with citygov.ts `flatRollStep`, `rollDurations`, `leaseUpGapNoiYr`,
  `vacantPossessionCost`, `remainingAbatement`, `hiddenFromStreet` (a
  firm's read, `asOutsider`) and the ground-leased fee's coupon. The PREP
  gives the player standing deeds (let, half let, in a gut, ground leased,
  abated, landmarked, on the market) and puts rolls of every shape on
  listings and in conversations. Not ported: a lot's statement
  (`lotStatementYr`), which dealView never reads.

- **What a building is worth to one bidder** (reader `valueToAll`, in
  `dealview.rs`): propmarket.ts `valueTo` on the street's views. It covers the
  capital stack with the desk's coupon curve (`rdAt`) and the loan cap, the
  bidder's growth belief (the class record, the submarket's, its own rent
  signal by lean), the site hurdle, and the gap held for the market's time.
  It also ports `bentIndex`, market.ts `underwrittenGrowthPct` and
  `gapDuration`. Five bidders read every building, with and without a rent
  signal, on the ordinary and the courthouse-steps views. The roll's own
  durations (`rollDurations`) come with the disclosed roll.

  The TypeScript remembers `deskAdvance`, its reference loss and the land
  tape's read on their full inputs; Rust works them out each time. That is
  the same answer and costs nothing to keep until the month runs in Rust.

  This is what the private owners' mortgages (`tickStreetLoans`) and the
  firms' borrowing need next. Not yet ported: the player's quote (standing,
  file, concentration, hold size, guarantor) and rivalDebt.ts `shopLoan` /
  `pickDesk` (room by borrower).

- **A building's appraisal and what a deed conveys** (reader `appraiseAll`,
  `appraise.rs`): value.ts `holdingValue` (`holdingValueParts`: the
  stabilised income at the all-in yield, the roll's gap held for each
  lease's term, `termAndReversionParts`, a new building's lease-up mark,
  `leaseUpMark` and `leaseUpMarkAt` whole, the free rent owed, the catch-up,
  the land floor, `taxAbatementTerms` with `propertyTaxYr`, and on a
  leasehold `leaseholdGroundPv` with `groundLeasePv`, `steppedRentPv` and
  `groundRentRate`), and leasing.ts `conveyedValue`: the paper a deed
  conveys (genRentRoll with no closing: the street's roll, the flats at
  their roll or, with none on record, the parcel's own seeded draw) at a
  grade, or in distress. Every built building conveys six ways and every
  deed of the player's is appraised with and without the month. The PREP
  adds deeds delivered lately, in a programme, and leaseholds resetting to
  the market; it takes blocks' households off the record and the streams
  off the state.

  It found a TypeScript fault, fixed first in its own PR (#1208): the land
  price's memo was keyed without the class and the floor area, which the
  price reads (a vacant lot earns its car park), so the bare lot under a
  building was served the building's price or the other way round, by
  which was asked first. Measured: a 12-month game is bit-identical either
  way; the leased fees are where it bit.

- **How a firm marks its book** (reader `markAll`, `mark.rs`): rivals.ts
  `markRival` and `markAsset` (the held appraisal on its key, else
  `bookAppraisal` at the sales' evidence, `marketAdj`; the roll in the
  building run through the player's statement, `streetVessel`; with no roll,
  the market's occupancy moved by the firm's own; dirt at its carry and car
  park, `lotStatementYr`, nothing under a job, `siteAtWork`; work in place
  at cost, `wipOf`), with `assetGrade`, `deedCondIdx` and `assessedValue`.
  The PREP gives books held marks on the deed's key and stale ones,
  repositioned buildings, firms that keep their stock well or badly, lots,
  and jobs in the ground with money sunk. Measured coverage on one seed:
  1,730 roll marks, 78 by occupancy, 78 lots, 26 sites at work, 447 held.

- **A firm as a bidder** (reader `bidderAll`, `bidder.rs`): propmarket.ts
  `bidderOf`: the mind's trend read and leasing edge, `dealLtvCap`, the
  premium less `deployDiscountPp` (fund.ts `deploymentPace` and
  `lpWouldEndPace` through `deployRamp`, `rivalPeriodEndM`, `horizonOf`'s
  investment period), and `recordSpreadOf` (debt.ts `recordSpread` with
  `bookLgd`). The PREP founds minds afresh, moves leasing edges and targets,
  makes closed-end funds behind and ahead of pace (some past their period,
  some voted off) and gives firms credit records against books with and
  without a resolved default. Measured coverage: 22 firms on the deploy ramp
  and 217 with a record spread in 816 reads.

- **The firms' January appraisal** (step `appraiseBooks`, in `mark.rs`):
  rivals.ts `appraiseBooks`, every deed of every book appraised in January
  (`bookAppraisal`), and in any month a deed whose key (class, area, grade)
  has moved. The rest keep their appraisal, and marks on deeds sold go.
  140 of 140 replays over 13 months moved the state and matched.

- **What a firm owes a year** (reader `billsAll`, `firmbills.rs`):
  rivals.ts `billsOf`. This is the debt service by row (rivalDebt.ts
  `monthlyService` unrepriced, `rowPrincipal`, `rowsOf` in the record's
  order) and the line's coupon at its bank (`lineBankOf`, `lineRatePct`).
  It also covers overhead (`firmOverheadAnnual`), the planning team
  (devTeam.ts `devTeamCostMonthly` through holderFloor.ts
  `statutoryDollars` and the CPI-U table), the income tax (`rivalTaxable`),
  equity promised to jobs, and each loan near maturity's gap to what the
  desks lend on the fresh appraisal. With it, lenders.ts
  `cashInterestMonthly` (`depositApy`, `sweepApy`). The PREP brings loans
  due (some extended), lines drawn at pinned and failed banks, teams,
  promised equity, cash either side of the insured limit, desks with and
  without a posted rate, and an unknown policy rate. Measured coverage on
  one seed: 421 refinancing gaps, 194 lines, 161 teams in 646 reads.

- **A firm's mind kept current, and its deal team** (steps `ensureMinds`,
  `ensureTeams`, reader `teamAll`, `team.rs`): firmMind.ts `ensureMinds`
  (a mind founded where there is none, `refreshHorizon` keeping a
  closed-end fund's horizon on its vintage) and rivals.ts `ensureTeams` /
  `teamOf`. A team is built from the equity to place a year (an evergreen
  book's turnover and callable money, a fund's undrawn commitment over its
  period), the size of a deal (its own trades, its book, the tape's in its
  box), what it sells (`deedEndM` per deed), and from those the closes,
  professionals, slots, looks and asset managers. 120 of 120 replays match.

- **A firm's loans amortised, its stale extensions dropped, its record
  closed for the month** (steps `amortizeRows`, `pruneExtensions`,
  `closeRecordMonth`, `rivalbook.rs`): rivalDebt.ts `amortizeRows` (each
  row's principal paid down on its schedule, paid rows struck, the firm's
  debt summed from rows, lines and jobs), rivals.ts `pruneExtensions` (now
  exported, no other change) and firmRecord.ts `closeRecordMonth` (a record
  opened and backfilled from the equity history where there is none, the
  month's NAV and flows, January's year row, the cash-flow windows trimmed).
  Replayed on records missing, ended, with long windows and year rows, in
  January and not: 420 of 420 replays match on two seeds over 13 months.

- **A firm's money for the month** (step `rivalMoney`, `rivalbook.rs`
  `rival_money`): tickRivals' money block for each living firm, in the
  loop's order: its book marked (`aum`, the record's month, `markNoi`,
  `markLand`), its floating rows repriced on the short index with caps
  honoured until they lapse (rivalDebt.ts `repriceRows`), rent in, debt
  service and deposit interest on the account, each deed's month on its
  own ledger (rivalLedger.ts `tagRivalMonth`, with the year-on look-back of
  dealReview.ts `reviewDeed`), and the rows amortised. The book's capital
  and leasing spend arrive from tickAssetManagement, not yet ported, so the
  step allocates none (TypeScript's replay takes the same zero). 140 of 140
  replays match on two seeds over 13 months, with ledgers missing, stale and
  mid-quarter and look-backs due in every class.

- **A firm's office and its tax** (step `rivalOffice`, `firmend.rs`):
  rivals.ts `rivalOfficeMonth`, run after `rivalMoneyMonth` as tickRivals
  runs them. Both were pulled out of tickRivals' loop as they were, export
  only: a 12-month game on seed 550991 hashes identically, month by month,
  before and after. The office's overhead and the dev team's payroll; an
  empty office short of its rent wound up (rivals.ts `returnCapital`,
  firmRecord.ts `closeRecord`, `spinOnEnd` and `pushLeaver`: principals
  whose record matched the street's go out to raise, fundSize.ts
  `recordReturn` / `streetReturn` on types.ts `deedIrr`); in January the
  race-chart point, the high-water mark and the income tax. A finding kept,
  not fixed: `streetReturn`'s memo is keyed on the state object, the month,
  the window and the latest close, so a firm whose record closes in the
  same month as the others' does not change the key and later reads in that
  month take the street's median from before it closed. The port keeps the
  memo for the life TypeScript gives it (one step here; the month once the
  firms' month is whole). 140 of 140 replays match on two seeds over 13
  months, with 75 wind-ups, 9 principals leaving, 30 new highs and 86 tax
  bills on one seed.

- **A firm's loan book** (steps `loanBookOps`, `loanBookSettle`,
  `rivaldebt.rs`): rivalDebt.ts `deskRoom` / `deskWithRoom` (each desk's
  street paper, lines and jobs against debt.ts `nameLimit` and its capital
  target, the opening's three quarters of the book), `pickDesk` on
  `shopLoan` (every open sheet's coupon to this borrower less its record,
  held to the runner-up's term sheet and noted in the contest's tape; the
  roomiest desk when none writes it; the street's coupon when every window
  is shut), `originateRow` (one first mortgage a deed, backdated at the
  opening, syndicated past the desk's room, floaters capped at the table,
  the file and the record opened), `renewRow`, `streetLoanCost`,
  `originationCost`, `drawLine`, `addToLine`, `payDown`, `dropDeed`,
  `saleRelief`, `settleSale` (a short sale charged to the desk: lenders.ts
  `chargeLenderLoss`, the record resolved) and `markPayments` (the
  shortfall on the rows that cover least, arrears, status, defaults and
  cures, the cause ledger, the desk files on the player's events). 280
  replays match (both steps, fuzzed), with every desk shut or
  without room, syndicated and backdated loans, floaters, short sales,
  defaults and cures, and covenant trips at quarter ends.

  It found a TypeScript fault, fixed first in its own PR (#1211): debt.ts
  `relDiscountAt` called `creditDiscount(s, rec)`, whose `rec` defaults to
  the player's record, so a firm with no record of its own was priced on
  the player's (107 of 225 asks 19bp cheaper with the player holding five
  clean loans), and `originationCost` passed no record at all.

- **The balloon workout's pieces** (step `workoutParts`, `workout.rs`):
  workout.ts `deskCondition`, `deskWillExtend`, `extensionFeePct`,
  `extensionBumpPct`, `extensionMonths` (the econ stream), and from
  rivals.ts `deskFor` (hash32 over UTF-16), `recallShare`, `recallable`,
  `callCapital` (with firmRecord.ts `noteFlow`) and `lineRoom` (its memo is
  pure, so Rust works it out every time), and plans.ts `heldGrowth` /
  `growthBelief` (with forecastRecord.ts `forecastLambda`). 130 replays
  match on two seeds; on one seed 236 calls are answered, 799 firms find a
  desk willing to extend and 510 have room on their line. What is left of
  `tickMaturities` is its sale rungs (`duressOffer`, `listShortSale`), which
  price the deed on a bid round of the town's firms (propmarket.ts
  `forcedSalePrice`): that is the property market, item 6.

- **The firms' income plans** (step `planIncome`, `firmplans.rs`): the
  first piece of the bid round, built from the bottom up. It ports plans.ts
  `planValues` with `income` (what a cap-rate survey asks: keep the
  building let, or let its empty space). That takes `assetRateOf`,
  `ratesOf`, `streamOf`, `noiPath`, `gapYears`, `solve`, `compsCapRead`,
  `ownCapRead`, `exitCapOf`, `sellYears`, the inputs and the label. It also
  needs beliefs.ts `capCycle` / `capReversionLn` and a firm's cap read,
  dealReview.ts `lookbackAdj` and rivals.ts `streetSaleCost`. The comps
  read is memoised in TypeScript; Rust reads it fresh. The step asks every
  living firm about every fifth building, three ways: as a buyer, as an
  owner part-way through its hold, and as a seller that cannot put the sale
  off. It runs on the street's view and an outsider's. 18 replays match on
  two seeds. On one seed's jittered copies about 53,000 plans are priced:
  25,000 that sell, 32,000 levered, 22,000 on comps a firm has seen, 2,500
  with a look-back correction and 8,700 on a cap cycle.

- **The firms' use plans** (step `planUse`, `firmplans.rs` `plan_values`):
  `planValues` without `income`, which adds reposition and occupy to the
  income plans. It brings in plans.ts `repositionWork` and dev.ts
  `programCost`; the `PROGRAMS` and `PROGRAM_LIFT` tables are new.
  Converting and tearing down are not ported yet, so the step takes those
  two plans off each mind before it asks. A worn view goes beside the
  street's and an outsider's. 18 replays match on two seeds. On one seed's
  copies about 51,000 holds, 35,000 repositions and 67 occupies are priced.

- **The residual's scheme and its working** (step `residualAll`; `land/mod.rs`
  `residual_scheme`, `month/land.rs` `as_built`, `scheme_upkeep`). This is
  value.ts `residualSchemeLive` at today's rents, which is what a firm prices
  a lot's scheme on (plans.ts `schemeOnSite`, `devScheme`). It reports the
  winner, every use's own best scheme (`all`, products included), and the
  working: the income, exit yield and tax, the income lost while it lets,
  the carry, the queue, the months, and propmarket.ts `schemeUpkeep` on the
  building.
  - The land kernel's pro forma now also returns the building and its
    schedule (gsf, floors, coverage, months, exit cap, the as-built record).
  - The scheme is collected from the same walk the land price takes
    (`residual_core_with`), so the two cannot pick different schemes.
  - Land prices are unchanged: identical on every lot, natively and in
    WebAssembly.
  - 18 replays match on two seeds. One seed's copies give 11,000 schemes,
    48 of them products.
  - Next: banking land (`holdValueFor`) and a firm's own scheme (`buildPlan`,
    `devScheme`).

- **Building on a lot, and tearing down** (step `planUse`, `firmplans.rs`).
  This is plans.ts `buildPlan` with `schemeOnSite`, `schemeAt`, `marginAt`,
  `buildMargin` and `clearedSite`, plus proforma.ts `constructionRatePct`
  (new table `CONSTRUCTION_DESK_SPREAD`). The land gate and the `locked`
  test come with it.
  - The step now asks about lots as well as buildings.
  - Only converting and banking land are still taken off the minds.
  - The jitter varies who builds (to sell, to hold, for its own use, not at
    all), the land mandate, the crews' cost and the landmarks.
  - 18 replays match on two seeds. On one seed's copies about 4,600
    redevelop plans are priced, 2,100 of them on lots.

- **Banking land** (step `planUse`; `firmplans.rs` `hold_value_for`,
  `rent_vol`, `Lot`; `land/mod.rs` `residual_full`, `scheme_at_rents`).
  This is propmarket.ts `holdValueFor`, the option to wait for a builder,
  priced over horizons and three quadrature nodes of the rent. It brings in
  value.ts `schemeAtRents` (the residual's picks re-run at other rents)
  and `rentVol`, and plans.ts's `land_bank` plan.
  - It found a TypeScript fault, fixed first in its own PR (#1220).
    `holdValueFor`'s scheme memo was keyed on the rent multiple to three
    decimals. Its value memo was keyed on the banker's id and file, not its
    rate, belief or horizon. Either way a firm could be handed another
    input's answer, by which asked first. Measured: two seeds play 24
    months bit-identical either way.
  - Rust keeps neither memo; both are pure now.
  - Only converting is still taken off the minds.
  - 18 replays match on two seeds. One seed's copies price 1,900 land banks
    beside 6,000 redevelop plans on 4,400 lots.

- **Converting a shell** (step `planUse`; `firmplans.rs` `reuse_scheme`;
  `land/mod.rs` `pro_forma_desk`; `contractors.rs` `tender_ratio`). This is
  dev.ts `planReuseAt` and plans.ts's `convert` plan. It runs on
  planDevelopment's pro forma with the desk's own inputs: its own programme,
  a shell that already stands, the building to clear, this job's own tender
  (contractors.ts `tenderQuote`) and the site's own cost draw
  (`projectCostMult`).
  - The land residual asks the same pro forma with none of these, so land
    prices are unchanged. rs-land is identical on 3,682 lots, wasm and native.
  - The replay now also visits every listed building. Some listings are
    jittered to disclose a near-empty shell, so a converter can take one.
  - Nothing is taken off the minds now.
  - 18 replays match on two seeds. One seed's copies price about 700
    conversions.

- **A firm's band and its share of a scheme's equity** (step `roomAll`, a
  whole-town reader; `room.rs`). This brings in reputation.ts `rivalBand`, and
  with it the record a firm is scored on (`rivalEvidence`, `scoreOf`,
  `floorBand`). It also brings in rivals.ts `sponsorShareOf`, `dealLtvCap`,
  `dealCallable` and `callForShort`, plans.ts `buildEquityOf`, and dev.ts
  `openConstructionDesks`.
  - The jitter covers: firms ranked and scored; realised rows of every kind;
    a team's heritage; stress; opening firms; deal terms on and off; desks
    shut; funds in and out of their period.
  - 30 replays match on two seeds, and every band appears both ranked and
    scored.

- **A firm's room and its number on a deed** (step `limitAll`, a whole-town
  reader; `room.rs` `equity_room`, `contracted_equity`, `reserve_of`;
  `firmplans.rs` `fundable_plan`, `firm_limit`). This is propmarket.ts
  `equityRoom`, and with it rivals.ts `contractedEquity`: the cheques held by
  the firm's offers, bids and contracts on your deeds, and by an indication
  on your book (`acquisitionLoan`, `packageFinance`, value.ts `inPlace`). It
  also covers `reserveOf` and the line's room, then plans.ts `fundablePlan`
  and `firmLimit`.
  - One path is not ported: a deed of yours with no appraisal this year and
    no cost (value.ts `liveHoldingValue`, the player's own mark). That case
    stops the Rust with "not ported" instead of returning another number.
  - The jitter buys three listed buildings for you, puts firms' offers and
    bids on them, and offers your book whole.
  - 18 replays match on two seeds. One seed's copies price 23,000 limits,
    1,200 of them on schemes that must keep their equity in hand. 23 firms
    hold money for deals in hand.

- **A firm's ticket and its team's room** (step `ticketAll`, a whole-town
  reader; `room.rs` `ticket_of`, `min_equity`, `deployable`, `deal_room`,
  `in_hand_counts`, `closes_at`, `year_left`). This is rivals.ts `ticketOf`
  and `minEquity`: the equity the firm can deploy (`positionOf`'s
  `deployable`), spread over the closes its team can still make. It also
  covers `dealRoom` (the team's room in the month a deal would close, with
  a builder held to its development team, devTeam.ts `devRoom`),
  `inHandCounts` and `yearLeft`.
  - One path is not ported: a building firm with no development team on
    file (devTeam.ts `devTeamOf`, sizing a team from the record). The month
    sizes every building firm before the firms trade, so the round never
    meets it. That case stops the Rust with "not ported".
  - The jitter adds the room's deeds and desks, signs some offers into
    contracts, and makes some campaigns a call for offers. It also has firms
    running off, firms with no deal log and firms not yet staffed.
  - 18 replays match on two seeds. The replays read about 530 tickets and
    50 builders' rooms per seed.
  - The same jitter showed a harness fault in `limitAll`'s: on a jittered
    town, your purchase could print a comp whose mark was NaN. JSON writes
    that as null, and the typed state reads it as absent. The jitter now
    skips that purchase.

- **The bid round** (step `bidAll`, a whole-town reader; `bidround.rs`
  `bid_round`, `purse_floor`, `affordable`, `hears_of_listing`;
  `firmplans.rs` `box_admits`). This is propmarket.ts `bidRound`:
  - who is in the room (the broker's clients first, the team's room, the
    ticket, open outcry only for those who buy worn);
  - each firm's number (`firmLimit`) and what it can fund;
  - the purse rule and the seller's floor;
  - the leverage ceiling and the desk's room;
  - each bidder shaded by where its number sits in the room.
  - A round on the tape spends its firms' looks: see the next item.
  - The step runs rounds on every 3rd listing and on each of your deeds on
    offer, in four forms by turns: as listed, at the courthouse steps, on an
    opening listing with its floor named, and as a lender's sale.
  - The jitter adds firms under stress or selling up, and listings still
    with their broker's clients.
  - 18 replays match on two seeds: 842 rounds and 3,538 bids, 550 rounds
    with several bidders, 638 bids held to the purse.

- **The tape's looks** (step `tapeAll`, a whole-town reader that writes the
  firms' look records; `bidround.rs` `plan_tape_looks`, `tape_look`,
  `note_tape_pass`). This is propmarket.ts `planTapeLooks`, the month's
  reads handed out by the listing brokers round by round, and `tapeLook`
  and `noteTapePass`. The round on the tape now spends its firms' looks. The
  round holds a working copy of every firm's look record, and the step
  writes it back.
  - The step runs the month's rounds on every listing in turn, then on each
    of your deeds on offer.
  - The jitter leaves the look records as a month does: planned this month
    or an earlier one, part spent, with listings read and passed on at asks
    above and below today's, and some firms with none.
  - 18 replays match on two seeds, and every one moves the state: 4,231
    looks spent, 3,046 passes and 1,183 bids.

- **The land round and the forced sale** (step `landBidAll`, a whole-town
  reader; `bidround.rs` `land_bid_round`, `forced_sale_bid`,
  `forced_sale_price`, `forced_sale_ask`). This is propmarket.ts
  `landBidRound`: firms that build or bank dirt, with room, bidding their own
  plan for the lot with the scheme's equity kept in hand, on the land desk's
  half-advance. It also covers `forcedSaleBid` / `forcedSalePrice` and
  `forcedSaleAsk`. The tape's step (`tapeAll`) now sends a lot to the land
  room, as firmDeals.ts does.
  - The step runs land rounds on every lot listed (as listed, with no floor,
    and as a lender's sale) and on every 13th lot in town. It also reads
    forced sales on every 4th listing and every 61st lot.
  - 18 replays match on two seeds: 563 land rounds with 799 bids, 748
    forced sales of buildings (588 with a bid) and 235 of lots (92).

- **The private owners' lives** (step `holderLifeAll`, a whole-town reader;
  `life.rs` is life.ts: the SSA tables, survival, the dated deaths and the
  annuities; `holderlife.rs` is holderLife.ts: `livesOf`, `holderMind`,
  `holderBasisMonth`, `lockInShare`, `selfManaged`, `managesUntilM`,
  `selfManagementPV`, `divorceMOf`, `datedNeeds`, `estateDeathM`,
  `inheritedShare`). This is the first piece the private owners' mortgages
  (streetLoans.ts) need.
  - The step reads every holder in the register. The jitter writes later
    generations, estates, needs, retirements, divorces and dissolutions on a
    quarter of them.
  - 18 replays match on two seeds, covering every form (2,298 families, 740
    LLCs, 354 trusts, 150 settled estates, 288 institutions, 70 general
    partnerships), 365 divorces, 2,874 management clocks and 59 estate clocks.
  - The replay found two TypeScript faults in `livesOf`'s memo, fixed in
    TypeScript first (PR #1229). First, a later generation was memoised under
    the day-one key, so a state without heirs got stale ones. Second, the key
    named the holder's id alone, and ids collide: "major" and "middle" holders
    both take `m{i}`. The ids themselves still collide in every store keyed by
    holder (`holderLife`, `deedHolder`). That is a finding for its own change
    with a save migration, not for the port.

- **The private owners' books, the court's route and the tax law** (steps
  `holderBooksAll` and `holderTaxAll`, whole-town readers).
  - `holderbooks.rs` is ownership.ts `deedUpkeep`, `holderCfads` and
    `holderReserve`, propmarket.ts `courtRecovery` and `recoveryFloor`, and
    holderFloor.ts `lenderReserve`, `deskCouponPct`, `reoReserve` and
    `defaultFloor`.
  - `holdertax.rs` is holderFloor.ts's tax law and basis: `realCreLevel`,
    `capitalTaxStatus`, the gain rates, `taxOnGain`, `netOfSale`,
    `priceForNet`, the estate tax (federal and New York's), `scpaCommission`,
    `underpaymentRatePct`, `lastSale` and `holderBasis`. It also covers
    history.ts `propertyTimeline` and tax.ts `depreciableBasis`.
  - The jitter moves the index, the cost index, the transfer tax, the desks'
    funding and losses, and the town's inflation and units. It also writes
    trades on the deeds' logs and bases stepped up at deaths.
  - 36 replays match on two seeds.
  - The harness now reads a Rust return as JSON reads the TypeScript one
    (`JSON.stringify` writes -0 as 0; serde keeps the sign). A jittered town
    with a negative price level found the difference.

- **A private holder's read of its own deed** (step `holderViewAll`, a
  whole-town reader).
  - `holderfloor.rs` `holder_view` is holderFloor.ts `holderView`: the deal on
    the roll the deed conveys (leasing.ts `conveyedDeed` and `ownerDisclosure`,
    now `appraise::conveyed_deed` and `owner_disclosure`), struck at the
    holder's own read of the market (plans.ts `ownRead` through
    `streetReader`, now `firmplans::own_read` and `street_reader`).
  - `dealview::deal_view_own` is dealView with the owner's paper. `deal_view`
    calls it with none, and dealViewAll, valueToAll, appraiseAll and markAll
    still match.
  - 18 replays match on two seeds, over every 9th deed, every listing, the
    player's deeds and the open approaches.

- **A private holder's floor** (step `holderFloorAll`, a whole-town reader).
  - `holderfloor.rs` now carries holderFloor.ts's `holderKeep`,
    `holderFloor` (with an estate's tax and its months to sell),
    `holderSaleTax`, `revealPremium` and `revealedPremium`, `tapeHazard` and
    `streetPrepayPenalty`, and ownership.ts `holderAccounts` and `deedNote`.
  - `streetloans.rs` begins the private owners' mortgages with
    streetLoans.ts `openingNote`, `buyerAdvance` and `amortised`: the note a
    deed carries before the street's loans are seeded (a month-0 state).
  - `dealview::lot_noi_after_tax_yr` is value.ts `noiAfterTaxYr` for any
    deed: a lot reads its lot statement (`mark::lot_noi_yr`), not the
    building's expense stack. The building-only `noi_after_tax_yr` gave a
    lot the building formula, which no replay had reached before. A
    jittered month-0 town found it.
  - 18 replays match on two seeds, over every 13th deed, every listing and
    every 5th street loan, each read by three holders.

- **The street's notes: service, room and the shop** (step `streetShopAll`).
  - `streetloans.rs` adds streetLoans.ts `streetDebtService`,
    `holderExposure(s)`, `roomOf`, `deskHasRoom`, `writeLoan` and
    `buyerLoan`, and rivalDebt.ts `shopLoan`'s offers for a borrower that
    takes the sheets' coupons (`shop_offers`). `rivaldebt::name_limit_at` is
    debt.ts `nameLimit` with its book argument.
  - streetLoans.ts exports roomOf, writeLoan and buyerLoan for the harness.
    Nothing else changes.
  - 18 replays match on two seeds, and 72 more on a third seed over five
    months with quotesAll and loanBookOps. The jitter moves desk books and
    capital, loan shares, interest-only months, products and zero coupons.

- **The street's quarterly read** (step `readHolders`, a mover).
  - `streetloans.rs` `read_holders` is streetLoans.ts `readHolders`. It
    covers who holds each deed, its value (annual) and income (quarterly),
    each change of hands since the last read, the buyers' notes, and each
    holder's cash flow, reserve and account. `owner_closes` and `retire`
    are the seller's closing and the backstop.
  - The money audit's legs (`mleg`) write nothing to the state, so the label
    of who took a deed off the register (firms.ts ownerFirm, demand.ts
    isCivicLand) is not needed.
  - **Not ported: the opening book** (the first read, on a state with no
    street loans). It sizes each desk's share less what it holds of the
    town's named paper (loanbook.ts cityLoanBook). lenders.rs keeps that
    walk private, and another session owns that file. `read_holders` stops
    with a named panic there. The fix is to make `city_loan_book` and
    `desk_totals`'s `named` visible to this module.
  - lenders.ts bookShareOf is evaluated into `BOOK_SHARE_OF` and
    `BOOK_SHARE_KIND` by rs-tables, for that opening book.
  - 24 replays match on two seeds, and 52 more on a third through month 12
    (the annual re-appraisal). The jitter covers new holders with and
    without a market sale, deeds with no holder on record, deeds that left
    (merged, a stray record), a desk's receiver listing, notes in default,
    values to re-read, and accounts to open and close.

- **The street's month** (step `tickStreetLoans`, a mover).
  - `streetloans.rs` adds:
    - `pay_month` (streetLoans.ts payMonth): floaters repriced, each
      holder's account paid or short, missed coupons accrued, and the cause
      ledger's first miss;
    - `roll_balloon` (rollBalloon): the best takeout, a syndicate, the gap
      paid, an extension, or a default listed at its broker's ask;
    - `cash_out_at_renewal`;
    - `foreclose`: the desk's charge-off, the receiver's listing and the news;
    - `retire_folded_loans`;
    - `tick_street_loans`, the whole month.
  - TS mutates a loan in place while it reads the register (a desk's
    exposure to the holder). The Rust works on a copy, so it writes the copy
    back before each such read.
  - **A TypeScript fault found here and fixed first (#1237).** The land
    memo was keyed without `econ.deskPx`. A land price read before the
    month's tickLenders (readHolders, each quarter) was served to every read
    after it at last month's desk prices.
  - On jittered states only, a new listing's reserve can be NaN in both
    engines (JSON null). The Rust sets it as a number so the null survives.
  - 24 replays match on two seeds, and 156 more on a third through month 12
    with readHolders and streetShopAll. The jitter covers balloons due
    (renewed, paid down, extended, syndicated, or unpaid and listed),
    coupons missed by holders out of cash, notes ripe for the court,
    floaters, defaults curing, and lots folded into sites. RS_COVER counts
    the foreclosures.
  - Still in TypeScript from streetLoans.ts: the opening book, and the
    closings other subsystems call (ownerSells, assumeStreetNotes,
    holderBorrow, maturityReviews). They port with their callers.

- **The tenant market's rules** (step `tenantMarketAll`, a reader; the
  first piece of the street's leasing month, `tickStreetRolls`).
  - `tenantmkt.rs` ports tenantMarket.ts:
    - the landlord's book: `askOf`, `reviewAsk` (the month-dark trade, and
      pricing by patience for shops and sheds), `noteLetting`,
      `reservation`, `noteContest`;
    - a firm's side: `tenantHeads`, `hourCost`, `placeCost`, `worthOf`,
      `moveCostPsfYr`;
    - the bargain: `bargain`, `dealEff`, `firmWalkAway`, `bidCeiling`,
      `contestPrice`;
    - a lease's shape and its comp: `leaseShape`, `recordLease`;
    - bands.ts `tenantQualityTerms`.
  - industries.ts `sfMix` is evaluated per industry into `INDUSTRY_SF_MIX`
    by rs-tables.
  - types.ts: a holding's ask book is now typed as `LandlordAsk` (the same
    shape it always had), so Rust has one struct for the street's books and
    the player's. A type-only change.
  - 36 replays match on three seeds. The jitter covers missing, zero and
    negative asks, packages at and past the deepest, stale reviews, long
    patience, firms without books, and industries out of range. NaN is left
    out of the jitter: a NaN that goes through JSON reaches TypeScript as
    null (read as 0) and Rust as NaN, and the game's books never hold one.

- **What the street's month reads of a building and a firm** (step
  `leaseReadsAll`, a reader).
  - `leasereads.rs` ports:
    - leasing.ts: `expenseLoadPsf`, `commercialSf`, `vacantSf`,
      `useVacantSf`, `notReadySf`, `renewalRefreshShare`, `marketedAgeM`,
      `reachOf`, `termBandM`, `chosenTermM`, `depositFor`;
    - tenantBooks.ts: `rentCapacity` (it opens the anchor's entries on
      first read, as the TypeScript does), `entrantMargin`, `finGrade`;
    - tenantMarket.ts `creditOfSize`, absorption.ts `currentAskPsfYr` and
      `currentPackage`, value.ts `locBandOf`, market.ts `makeReadyMonths`,
      mix.ts `dominantUse`.
  - plates.ts `SIZE_DIST` is a table now.
  - 36 replays match on three seeds. The jitter covers suites in
    make-ready (some untagged), space on the market for a while, holdings
    with no assessment, trades growing and shrinking, and anchors not yet
    opened.

- **A new firm's draws, and each firm's places** (steps `firmDrawsAll`, a
  mover on the leasing stream, and `locCtxAll`, a reader).
  - `draws.rs` ports plates.ts `drawTenantSf` (with `Phi`, `PhiInv`, `erf`
    and `sizeScale`), leasing.ts `pickSector`, `pickName` and `namesFor`,
    market.ts `industryPull`, and streetRolls.ts `formFor`.
    - plates.ts `erf` is exactly 0 at 0 (`Math.sign`); quote.rs's `erf` is
      not, so it is not reused.
    - The whole-bay rule of `drawTenantSf` (remnantSf) is not reached from
      the street's month (its cap is three plates), so the Rust stops with a
      named panic there.
    - THE MONTH'S NAMES IN USE (leasing.ts `NAMES_IN_USE`) are built at the
      first name drawn in a state's month, from the rolls, holdings and
      seekers as they stand then, and kept up only by later draws. `Names`
      holds that set; the month's caller keeps one.
    - The name parts are tables now (`FIRM_NAME_PARTS`, exported for
      rs-tables).
  - `locctx.rs` ports tenantMarket.ts `locCtx`. JavaScript Maps are walked
    in insertion order where a float sum depends on it (`OrdMap`). The
    TypeScript keeps the first context of the month (`CTX`) until the month
    ends; the caller holds it.
  - streetRolls.ts exports `formFor` and leasing.ts `namesFor`, for the
    harness. Export-only changes.
  - The draws: 27 replays match on three seeds, the names and the
    leasing stream included. The places: 48 replays on three seeds, with
    firms that move buildings, lose their ids, share an id, or turn to
    flats. By month 2 the states carry all three kinds of place (partners,
    workers' homes, customers).

- **The street's firms live a month** (step `tickStreetRolls`, a mover).
  - `streetmonth.rs` ports streetRolls.ts `tickStreetRolls`:
    - `marketView` (the lazy going/asking/months-to-let memos are lazy in
      Rust too);
    - each firm's month (`staffMonth`, renewals, `renewInPlace`, the
      leases that end, the firms that fail or leave town);
    - the seekers, their space and formation;
    - the shop and the bid rounds (`premises`, the player's candidates and
      the street's);
    - the month's close (ages, reviews, the player's book re-marked, the
      counts).
  - rivalLedger.ts's OPEX side channel (`noteRivalOpex`/`takeRivalOpex`) is
    mirrored in Rust as a thread-local. The step returns each firm's take,
    and the replay compares it. rivalbook.rs's `rival_money` still passes 0
    for both, so wire `take_rival_opex` there when the firms' month runs in
    Rust.
  - IND_VIEW (the booked industry of each firm) is passed in.
  - **Wiring trap:** the step builds the month's `CTX` (locCtx) and
    `NAMES_IN_USE` fresh. In the game, either may already exist from earlier
    in the month. The month's caller must hold one of each and pass it in.
  - Only visibility changed in street.rs, flats.rs, econ.rs, draws.rs and
    tenantmkt.rs (`pub(super)`), plus one new function: `ensure_firm_in`
    takes the industry view.
  - 48 replays match on three seeds over three months, and 26 on CI's
    six-month run. The jitter covers:
    - leases ending today, firms out of cash, outgrown or on their
      anniversary;
    - holdovers;
    - seekers in talks at the player's buildings or tired of looking;
    - player buildings with brokers, time on the market and leasing holds;
    - stressed owners.
  - The runs reached every kind of seeker, firms that failed or left town,
    moves, tours, news from the player's buildings, and turned retail and
    industrial. They never turned office.

- **The households live a month** (step `tickHouseholdRegister`, a mover; `engine-rs/src/month/households.rs`).
  The register's columns convert on every store as JavaScript's typed arrays do. The jobs market
  (`matchJobs`, `settleLabour`), the region's rented homes (`tickMainland`), tenure, life events,
  the island's blocks and the flats' pricing (`priceFlats`, `writeRolls`) are all ported. Causes that
  read the households mid-month (`whyIndustry`) see the register put back for the call (`with_reg`).
  Not ported: the opening's register and a packed register (each stops with a named panic). TRAP: the
  TypeScript holds the columns from `ensureCap` to `compact`. A reallocation in that window would write
  to stale columns there, so the Rust stops instead.
  FINDING (TypeScript; fixed in both 2026-12-14, FLATS_SEARCH_PLAN.md step 1): `mainRoomFor` had a dangling `else`
  (`if (a) for (...) if (ten === TEN_MAINLAND) held += wt; else held = mk.occ;`). The `else` binds to
  the inner `if`, so every row that is not a renter across the water resets the count to `mk.occ`.
  It counted the tally plus the renters after the last other row.

- **The player's leasing desk, its readers** (reader `leaseDeskAll`; `engine-rs/src/month/leasedesk.rs`,
  and `offer_for_player`/`stay_odds` in `streetmonth.rs`). These are the pieces `tickLeasing` reads:
  - letters and their terms: `letterPost`, `letterTerms`, `fitOutPsf`, `netEffectivePsf`,
    `stampReservation`, `tourOpen`;
  - a sitting tenant's fit and renewal: `suiteFit`, `fitWantSf`, `renewalIntent` over `stayOdds`;
  - what a firm offers for the player's space: `offerForPlayer`, `holdBack`;
  - the plates: `blocksOf`, `matchBlock`, `blockIdForSf`, `assignTenantFloors`;
  - wear and the capital plan's bill: `condWear`, `capPlanBillMo`.

  The reader runs on the player's deeds (`prepDeeds`): about 100 firms' offers and 60 renewal reads a
  state.
  TRAP (for the whole month in Rust): the desk's view and the renewal read's view are each built at
  their first read of the month and kept. They share the month's location context the way
  tenantMarket.ts `locCtx` memoises it (`DeskViews`). In the game, `tickStreetRolls` builds that
  context earlier in the month, so a ported month must hand it on rather than build it again.

- **The player's credit line and the live mark of a deed** (reader `creditAll`; `engine-rs/src/month/credit.rs`,
  `fund.rs` log_books_deed): lineBase, lineSizing, locAvailable, fundCashNeed, spendable, fundAndBook,
  drawLineInPlace, coverCashShortfall; ownedValueParts with rolloverReserve, liveHoldingValue, covenantNoiYr,
  leasedFeeValue (groundLeaseTerms, the FMV reset's cap now in appraise.rs GroundTerms); logBooks naming a deed
  (tagDeed, the fund vehicle's settlement, a syndicate's pending, no P&L on a live fund's own deed). Proved on
  prepped books: old and current appraisals, loans and mezz, booked months, leases rolling and on notice,
  deposits, fixed/CPI/FMV ground leases, fund-owned and co-owned deeds, a drawn line at review. TRAP:
  credit.ts memoises the undrawn room on (state, month, cash, line balance) and does NOT forget it when a
  deed's value moves; the Rust memo is the same, thread-wide, and `loc_memo_clear` is the new-state boundary
  (a ported whole month calls it where the TypeScript run would see a new state object, e.g. after cloneState).
  TRAP: rolloverReserve reads renewal odds through the month's stay view, so the line's size depends on the
  same DeskViews the desk uses: hand the month's views through, do not build fresh ones.

- **Signing a letter at the player's building** (step `signAll`; `engine-rs/src/month/signing.rs`): signLoi
  (new leases, renewals re-measured and for less, the same or more, expansions; the fit-out, walls and
  commission paid or the commission owed, the lease-up reserve drawn, a JV partner's call, the deposit through
  the fund where it owns the deed, the tenant placed on its floors, the comps, the subject rent, the book's
  ask, the town's pool, the news and a major lease's history) and withdrawDeadLetters. The whole state is
  compared. TRAP: a value TypeScript writes as NaN is saved as null and stays a key; a Rust struct built
  through serde_json::json! drops it (a NaN in json! is Null, and an Option reads Null as None), so set such
  fields on the struct. TRAP: signLoi's `_signFailed` flag is the Rust `Err`; respondLOI (next) turns it into
  the player's error.
- **Answering a letter** (step `respondAll`; `engine-rs/src/month/respond.rs`): respondLOI's accept, pass and
  counter (the tenant tours with the terms when it has the time, or answers by its reservation: takes them,
  comes back once at its best, walks on a best-and-final, or signs at the runner-up when the counter was far
  off and that building still has space), with counterBack, rentForNE, tenantAnswer, termIndifferenceShift,
  the tour swept on a signing, the replies kept, and credit.rs drawLoc for a cheque the account cannot cover.
  Every path is reached in the replays, including the line drawn and then the space lost the same month.
  Not ported: a pre-lease letter (it is priced as the building it will be; development's domain) panics.
  The toast text (`msg`) is not compared; the error and the whole state are. TRAP: TS returns the ORIGINAL
  state on most refusals; Rust works in place, so it clones at the start and restores. TRAP: drawLoc clones
  the state, so the letter object TS keeps mutating is an orphan: a space lost after a draw leaves the letter
  as it stood at the draw.
- **The building's own leasing team** (step `autoLeaseAll`; `engine-rs/src/month/autolease.rs`):
  autoLeaseDesk. On a deed set to auto-lease, the desk does one of these with each letter:
  - signs it when it nets more than waiting at the ask (autoAccept: the wait from the market's clock and the
    building's own record, the owner's cost of money, the carry);
  - counters once at the ask (autoCounterRent, under the caps and the market floor), and the tenant answers
    (tenantCounterOutcome);
  - passes;
  - refers a major lease, or one over the size limit, to the owner.
  A tour goes to the letter that nets most (loiMarket with the block's shape, loiMandateScore). Then the
  tenants' relief and give-back asks are answered (answerAsk). Pre-lease letters panic as not ported.
  TRAP: TS answers an ask on a copy and drops the copy on a refusal; the month's desk views stay with the
  state for the whole desk. TRAP: a tour's winner is signed against the building of the first letter the
  desk reached on that tour (TS keeps that letter's `h` and `rec`); a tour is always one building's, so the
  Rust reads the winner's own, and the PREP keeps tours to one building. The reader `autoReadsAll` proves
  what the desk reads of every letter (the market by the block's shape, the street's package, the rule,
  the caps, the floor). A letter with no use on a building of nothing but flats reads the building's blend.
  The tenant never walks on the desk's counter (it is never best-and-final), so that branch is not reached.

- **The player's leasing month** (steps `tickLeasing` and `stampApproaches`;
  `engine-rs/src/month/leasingmonth.rs`). leasing.ts `tickLeasing` whole, and what it alone needed:
  - the paper on open off-market conversations (`stampApproaches`, with `genRentRoll` unsettled);
  - the letters' sweep and the counters that come due (`respondLOI`); asks let lapse; dead letters;
  - per deed:
    - the flats' month (`flatRollMonth`);
    - wear, service and the capital plan (`fundAndBook`);
    - leases running out and their make-ready (`playerTenantLeft` sends the firm to the seekers with the
      rent it paid);
    - tenants going dark (and the alert);
    - give-back and relief asks;
    - the anniversary bump and the headcount;
    - expansions and renewals (`offerForPlayer`);
    - dark months;
    - the player's tours becoming letters (`tourOpen`);
  - then the building's own leasing team.
  TRAP: TS keeps the desk views on the state object, so the whole month, `autoLeaseDesk` included, reads
  one set (`auto_lease_desk_in` takes the caller's). TRAP: `staffMonth` with no month view reads the
  industries fresh at each call; inside the real month `tickStreetRolls` has set that view for the
  state, so wiring must hand the month's map through. TRAP: `monthLabel` of a NaN or fractional month
  reads "undefined", as JavaScript indexes an array. TRAP: the desks find a letter by its id; ids are
  unique in a real state, and the PREP keeps `nextLoiId` above every id it writes.
  24 replays match at two months and every branch is reached (counters due, lapsed asks, move-outs,
  going dark and the major alert, both asks, bumps, remnant and grown expansions, leaving and refused
  renewals, renewal letters, tours read and offered, auto-leased tours).
- **The credit line's month** (step `tickLoc`; `engine-rs/src/month/loc.rs`): tickLoc with
  monthlyDebtService and sweepLocIdleCash. The bank's annual review (and a save reviewed on net worth,
  migrated), the line pinned to its bank and released, interest, the shortfall drawn, idle cash swept, an
  over-advance paid back from cash above next month's debt service, cleared, or charged the default margin
  after a quarter. The PREP sets the line just over its own limit (credit.ts locLimit on the copy).
- **The player's loans** (step `tickLoanAll`: tickLoan on every deed as sim.ts calls it, with
  the deed's last booked month as its cash flow; `engine-rs/src/month/playerloans.rs`): a filed loan's default
  interest (senior or junior), the floating coupon through its cap and off either index, the payment re-cut,
  the lender's appraisal (reappraise), the quarter-end coverage test and the LTV test, the equity cure from cash
  (equityCureNeed; uncurable with no income, switched off, no cash), the sweep, the workout desk after two years
  of breach, arrears and their file (workout.ts openWorkout), crumbs, the mezz's coupon, arrears, file and
  balloon (retired or filed), and a mezz with no senior. A `LOAN_PRODUCT_ROWS` table carries productById over
  the internal products (lender, ltvMaintenance). Every branch was counted on the replays with temporary
  counters.
- **The player's balloon** (in `tickLoanAll`; `engine-rs/src/month/balloon.rs`): debt.ts `debtCollateral` (the
  day's appraisal, seasoning on cost, contract income, `collateralHaircut` with value.ts `concentration` and
  `industryConcentration` and leasing.ts `walt`, the bridge plan aged by `seasonPlan`), `balloonLadder` (the
  cheapest desk that clears, else the biggest cheque; the fee with points and a cap), `originate` with
  `playerOffers`/`playerRate` (the coupon held to the best other offer, the contest recorded, the file and the
  record), and the four outcomes: renewed (the fee paid or added to the note), retired from cash with the mezz,
  a smaller loan and the gap paid (or none under $100K), a workout file. All counted on the replays, with a
  renewal refused at the table. Not reachable: the gap loan re-sized (`h.loan.balance !== qd.principal`), since
  the ladder and the table read the same quote on the same state.
  FINDING (types.ts, fixed): a renewal writes `renewedM` on the loan, which `Loan` did not declare, so the typed
  state would have dropped it; it is declared now (a type, no rule).
  TRAP: tickLoan mutates the deed's loan in place while fundableNow walks the book (lineBase reads every
  balance), so the Rust writes through `s.holdings` at each step rather than on a copy. In the renewal the
  new note is on the deed before its fee is drawn (the line's base reads it).
- **A desk sells the player's loan** (step `maybeSellYourLoan`; `engine-rs/src/month/sellyourloan.rs`): notes.ts
  `sellYourDefaultToACompetitor` (each debt buyer, `paperBuyers`, that admits the building offers its bid for the
  deed, `firmLimit`, discounted at its own rate to the July auction and capped at the balance; the bank takes the
  best if it beats `paperAsk`; the buyer's third in equity and the rest on its line, the bank's loss charged, the
  file's lender and the loan's holder are the firm's, a firm-held loan row) and the performing loans a pressed desk
  sells to a debt fund with room, the largest first, one a desk. The plan's shared `Room` is a speed memo only;
  the Rust prices each firm alone. 48 replays identical (both sales, from five desks); shadowed and driven
  identical, levered and idle.
- **The holdings loop in the month** (steps `holdingsMonth` and `debtClaims`; `engine-rs/src/month/holdingsmonth.rs`):
  sim.ts's loop over the player's deeds, moved verbatim into `holdingsMonth` (a renovation finished, the deed's
  income and its trailing twelve months, tickLoan, the books and the income statement's revenue, the lease-up
  reserve drawn or closed, a JV partner's share, the quarter's report on the asset, the month's cash into the
  account), and what follows it into `debtClaims` (the facility and its debt service, the line covering the
  account, the line's one notice, handed `drawnAtOpen`). The extraction moved no number (a 12-month levered game
  hashes the same; `pnpm conserve` passes). holding.rs `operating_statement` gives operatingStatement's egi,
  baseRent and freeRent (operating_noi reads its noi, unchanged).
  The month's first steps handed arguments besides the state: `viaRs(name, s, run, args)` takes them as a thunk,
  read only while the hook is on; rs-shadow.mjs and rs-drive.mjs send them after the step's name and a \u0002
  (month/mod.rs `run_step_args`), as rs-step.mjs's `ARGS` does for its replays.
  TRAP: **the line's memo is module memory** (credit.ts `_locAvailCache`, keyed on the state, month, cash and
  line balance). It does not forget a deed's loan moving, so one deed's tickLoan can hand the next a stale room;
  that is the rule, and the crossing carries it: in (`locMemoOf`) and out (each step returns the memo it leaves;
  rs-drive.mjs `SIDE` puts it back with `setLocMemo`).
  TRAP: **two records in one deed's month.** The loop resolves the deed's record before a renovation finishing
  this month stamps `specOf`/`gradesOf`; tickLoan (a balloon's `originate` reads `rec.buildSpec`), the income
  statement and the quarter's report read that one, while ownedMonthlyNoi resolves the record again and reads
  the new spec. The Rust does the same. (A finding for the TypeScript, not fixed here.)
  FINDING (fund.rs, not fixed here): the books add as `(e[key] ?? 0) + amt`. In TypeScript a NaN written in the
  month stays NaN; fund.rs `add` reads every NaN as the JSON null a save leaves and starts again from 0, so a
  NaN line on the month's books comes back a number. Reached only on a jittered replay (a jittered
  `locIdxMeanBy` makes every building's opex NaN), so holdingsMonth's replay keeps that input real (`REAL`).
  The replays (rs-step.mjs `holdingsMonth`, `debtClaims`: tickLoanAll's and the facility's PREPs, with
  renovations due, leased fees, JV partners, lease-up reserves with and without shell floors, full trailing
  books, quarter months, the account overdrawn, the notice set or not) reach every outcome of the balloon, the
  cures, breaches and sweeps, the mezz, missed payments, workouts, renovations, the reserve closing, the
  facility's branches and the line's notice: 96 replays identical.
  The proofs in the month: in rs-shadow.mjs and rs-drive.mjs the player owned nothing, so the loop never ran
  there. `--levered` opens with five levered deeds bought with the game's own closing (test/rs-player.mjs:
  cordage, harbor, pelican and savings paper; one seed left with $92K of cash, so the line's room is read). CI
  runs both levered on `--only holdingsMonth,debtClaims,tickFacility,tickWorkouts,tickLoc`: 3 months on 550991
  and 12007, identical shadowed and driven.
  FINDING (not this step's): with the player's deeds, the street's rolls differ. In the shadow, tickStreetRolls
  (`heldTenants[].hdNote` only in TypeScript; then `heldBooks[].ask` a month behind) and tickLeasing (the tenants'
  `staff` and `fin`) differ from month 1 on 550991; driven, syncStreetRolls alone moves the tenants' `fin` though
  it matches in the shadow (a crossing loss: identity or a module table). Every other ported step matches with
  the player's book. Without it, as CI has always run, all match.
- **The desks' quotes to the player** (reader `playerQuoteAll`; `engine-rs/src/month/playerquote.rs`): debt.ts
  `quote` for a borrower with a name (the file's advance `relAdvance`, the record's price, standing, a desk full of
  the player's paper or of one class `concentrationRoom`, the hold size `holdMaxOf` with cityscale.ts
  `sizeAreaScale`, a strong guarantor's tenth and `guarantorCap`, an appraisal over the price), `productOpen`,
  `conditionOk` with value.ts `buildTier`. Tables `PRODUCT_TERMS`, `SIZE_AREA_SCALE`, `STANDARD_LOTS`,
  `BUILD_TIERS`. Counted on the replays: shut windows, hold caps, minimum loans, guarantor caps, class cuts,
  single-name room, standing, the strong name and the repricing passes.
- **The player's net worth** (reader `netWorthAll`; `engine-rs/src/month/networth.rs`): value.ts `portfolioMark`
  with waterfall.ts `distribute`/`settlePeriod`/`sponsorPosition`, fund.ts `gpInterestInFund`, vehicles.ts
  `partnerShare`, `cipEquity`, `collateralAsIs`. The PREP builds deals in surplus and shortfall and one whose deed
  is gone, JV partners, the fund's and co-owned jobs, notes performing and not, a trust note, a receiver's claim,
  an auction deposit, brokers owed. Counted: every branch.
- **The player's default files** (steps `tickWorkouts`, `reinstateFundedForeclosures`;
  `engine-rs/src/month/playerworkout.rs`): workout.ts `tickWorkouts` (a matured note's file turned to a balloon
  file, a covenant file closed once the loan performs, the funded auto-cure with `refreshCureAmount` and
  `applyCurePayment`, an extension run out, servicing at the default rate for a year, the holdover year
  `holdoverDecision` with `workoutMood`, the notice clock and its filing, a filing pulled back while the coupon
  clears, `holdoverSpentOnFiling`) and `reinstateFundedForeclosures`. The PREP opens files of every cause, stage and
  holder (a fund that bought the paper, a firm), senior and junior, serviced, past maturity, extended or not.
  FINDING (TypeScript, kept, not fixed): in `tickWorkouts` the keep-alive above the notice clock moves `decideM`
  past this month whenever the coupon is fundable, so the clock's own "coupon fundable, roll the window" branch
  (and its six-monthly "still waiting" news) and the last-look `autoCureIfFunded` under it cannot be reached: the
  same state already failed the first auto-cure. Counted at zero on the replays. Removing them is a TypeScript
  change, in its own PR.
- **The player's facility** (step `tickFacility`; `engine-rs/src/month/facility.rs`): facility.ts `tickFacility`
  (the pool swept of deeds that left, an old covenant acceleration withdrawn, the floating reprice, the payment with
  only funded dollars amortising, arrears and acceleration for them, the pool covenant `facilityMetrics` and its
  cash cure in part or in full, the breach's notices, the sweep's skim, and the maturity ladder: renewed by the
  cheapest desk that writes the whole balance (`facilityQuotes` with `poolQuality`, debt.ts `stackPayoff` and
  `prepayPenalty`, `renewalMarket`, `takeFacilityRoll`; fees financed, wired, or short), retired from liquidity,
  called, accelerated a year on), and the receiver's grace months at the default rate. Every branch counted on the
  replays. Not ported: the receiver's sale (`accelerate` past its grace) needs propmarket.ts `foreclosureSale` and
  the deed-closing machinery (`closeDeedLedger`, `conveyForeclosed`); it panics as not ported, and the PREP keeps an
  acceleration inside its grace.
  FINDING (types.ts, fixed): the roll writes `renewedM` on the facility, as on a loan; `Facility` declares it now.
- **Firms asking the player for a private bridge** (step `tickPrivateCredit`; `engine-rs/src/month/privatecredit.rs`):
  privateCredit.ts `tickPrivateCredit` (asks lapsing, and where the borrower went; the sleeve
  `privateSleeveCapacity` on net worth, cash over the reserve and the credit book; `rivalNeedsPrivate` with every
  reason; the pick, the coupon over `privateBase`, points and term on the econ stream). Every branch counted.
  Not yet: `tickPrivateBorrow` (the player's private quotes) reads debt.ts `refiQuotes` (the refinance card) and
  rivals.ts `positionOf` (a firm's deployable cash), neither in Rust yet.
- **The notes the player owns** (step `serviceNotes`; `engine-rs/src/month/playernotes.rs`): notes.ts `serviceNotes`
  (exported for the replay, visibility only): the collateral sold (repaid out of the proceeds), the coupon, a
  maturity repaid by the firm's refinancing (dealView's sizing) and its cash and line, `goBad`, arrears, a
  reinstatement or a payoff, with privateCredit.ts `clearPrivateOrigination`. Every branch but one counted. Not
  ported: taking the deed (`takeDeed`, a deed in lieu here) needs value.ts `recordComp` and rivals.ts
  `clearRivalClaims`; it panics as not ported, and the PREP keeps defaulted notes small against their buildings.
  The rest of `tickNotes` (the firms buying paper, loan-to-own, offers expiring, paper brought to market) and
  `maybeSellYourLoan` read the firms' `positionOf`, `firmLimit` and `boxAdmits`.
  TRAP (fund.rs `log_books`, not mine to change): a booked NaN is NaN in TypeScript for the rest of the month
  (`(e[key] ?? 0) + amt` keeps it), but Rust cannot tell an in-month NaN from JSON's null and reads it as 0 at the
  next booking, so a second booking in the same month erases it. Only a NaN amount reaches it (a jittered market:
  a negative location pivot makes `collateralAsIs` NaN); the PREP keeps such buildings off a defaulted note. A
  whole month in Rust should carry the state's own nulls apart from the month's NaNs (phase 4).
- **The player's refinance card, its numbers** (reader `refiQuotesAll`; `engine-rs/src/month/refi.rs`): debt.ts
  `refiQuotes` (every sheet on the deed's `debtCollateral`, cut for the roll, at `playerRate`, refused as the same
  loan again by `noOpRefi` with `refiCost`, what may be written; the payoff with a pledged deed's release,
  facility.ts `allocatedAmount` and `releaseCost`). The reader also returns `debtCollateral` itself on every deed.
  The card's words are not ported. It is what `tickPrivateBorrow` reads.
  FINDING (Rust, fixed): `holding.rs` `holding_noi_yr` had no lot branch: value.ts `holdingNOIYr` reads a lot (land,
  or no building) as `lotStatementYr(rec, econ).noi`, the car park less the carry, and the Rust went on to the
  operating statement and read 0. No replay had asked it about a lot until the refinance card read the player's
  development site. `lot_statement_noi` is the branch now; the whole replay suite was re-run on it.
- **The street's loan ledger squared** (step `tickLedger`; `engine-rs/src/month/ledgerbook.rs`): ledger.ts
  `tickLedger` (rows off deeds that changed hands or of firms that died, `heldBy` for paper bought by the player or a
  firm, a firm's debt re-summed from its rows, line and jobs with a drift booked to the line or paid down, each desk's
  `classBook`). With loanbook.ts `cityLoanBook(s, parcels)` and `deskTotals(...).byClass` as `classed_loan_book` and
  `by_class`: a mirror of lenders.rs `city_loan_book` (which reads the book without parcels, so without classes),
  loan for loan in the same order. Every branch counted.
- **The street's opening book** (`engine-rs/src/month/streetloans.rs` `seed_opening_book`; steps `readHolders`,
  `tickStreetLoans`, no longer guarded on a seeded book): readHolders' first call, every private deed's opening note
  (`openingNote`) spread across the live desks by `bookShareOf` less what each already holds of the town's named paper
  (`classed_loan_book`), best debt yield first, under each desk's one-borrower limit on the book it opens with. The
  new-game states seed over 5,000 notes on the replays, every one matching.
- **A book bought on one cheque** (step `packageAll`; `engine-rs/src/month/package.rs`): rivalDebt.ts
  `financePackage` (`finance_package(s, i, total, &[(bbl, v, noi, class, condition)])`: the package's debt spread
  by value, each piece written by its desk), for portfoliosale.ts tickPortfolios; its sizing (packageFinance) is
  the listings port's portfolio.rs `package_finance`.
- **The exit's small pieces, for the month's close** (step `exitPartsAll`; `engine-rs/src/month/playerexit.rs`):
  vehicles.ts `routeProceeds` (a fund deed, a co-owned one, a syndicate, a JV partner, none; a surplus and a
  shortfall), sponsor.ts `markSponsor` of every kind (with the lost-standing alert), and, already ported, facility.ts
  `releaseCost` (refi.rs), debt.ts `stackPayoff` (facility.rs), workout.ts `couponFundable` (playerworkout.rs).
  Not yet: sim.ts `receiverTakesJob` needs the deed's closing (`closeDeedLedger`, `settleDeedPayablesAtExit`,
  `leaveDeedCond`: the sales session's deedexit.rs).
- **The firm's balloons ahead of time** (step `maturityWindowAll`; `engine-rs/src/month/firmdebt.rs`): rivals.ts
  `ltvAim` (`ltv_aim`; the ceiling is takeprivate.rs `ltv_ceiling`) and `maturityWindow`
  (`maturity_window(s, town, i, &mut wound)`): a balloon inside REFI_LEAD_M a refinance at the mandate's ceiling
  leaves short, past what the firm's money covers (position.rs `position_of`), listed on keep terms while a sale's
  time is left (seller.rs `seller_terms_keeping`), on forced terms once it is not, or a listing of the firm's own
  dropped to them in place; the deeds join `wound`. Every branch counted (keep and forced listings, a drop in
  place, a keep over the mark, a listing too late to close, another seller's listing, a gap the money covers).
- **Taking the deed** (step `takeDeedAll`, and `serviceNotes`' deed in lieu, no longer a named panic;
  `engine-rs/src/month/playernotes.rs`): notes.ts `takeDeed` (`take_deed`, by a deed in lieu or at the auction) with
  `wreckedRoll` (the roll culled on the econ stream to what the obligor was running, the leavers' deposits never
  crossing), leasing.ts `genRentRoll` at a closing (`settled_roll`: the deposits to cash, `takeStreetListing`, then
  `blocksOf`), types.ts `autoLeaseOnClose` and rivals.ts `clearRivalClaims`. The tape prints the trade on the deed
  as the player's (value.ts rawMarketAppraisal reads ownedValueParts there): comps.rs `record_comp_own` hands
  tape.rs `print_trade`/`implied_cap` the player's own mark (credit.rs `owned_value`); every other caller is
  unchanged. TRAP: a deed's `assessed` or cost that is NaN on a jittered market is JSON's null and stays a key, so
  the deed's numbers are set as numbers, not through JSON.
- **The firms' bought loans foreclosed** (step `takeRivalNotes`; playernotes.rs `take_rival_notes`): notes.ts
  `takeRivalNotes`, the file on a loan a firm bought comes due and the deed goes on the steps (bidRound, the
  face as the credit bid): a bid over the face takes it, repays the note and pays the old owner the surplus;
  else the note's buyer takes the deed. Both outcomes counted.
- **Who buys paper, and a firm's cheque** (step `paperAll`; `engine-rs/src/month/paper.rs`): notes.ts `pCure`,
  `paperBuyers` (positionOf's deployable and leverage, the box for loan-to-own) and `holdPaper`; rivals.ts
  `fundCheque` with `lineDrawFor` (the partners first, then the line). Buyers found, capital called and the line
  drawn, all counted. FINDING (notes.ts `paperWorth`, for the owner): it calls `firmLimit` with no parcel table,
  so no equity-room check, and its convert plan reads `reuseScheme(s, undefined, …)`, null on a fresh state but
  the month's memo (REUSE_MEMO) where an earlier caller asked with the table: what a firm pays for the same paper
  depends on what ran first. paperWorth's users (loanToOwnBids, expireOffers, bringPaperToMarket,
  maybeSellYourLoan) wait on that call.
- **The paper desk** (steps `paperWorthAll` (a reader), `loanToOwnBids`, `bringPaperToMarket`; paper.rs): notes.ts
  `paperWorth` (on the town's parcels since its TS fix), `bestPaperBuyer`, `loanToOwnBids` (a hunter buys an open
  defaulted loan on its line and files, on the file clock hash01 sets), `noteFairPct`, `noteAskPct`,
  `sellingBecause` and `bringPaperToMarket` (a receiver's filing cabinet, a pressed desk's defaulted or performing
  loan). TRAP: bringPaperToMarket sorts a receiver's loans with a comparator that is not an order ("watch" and
  "workout" each sort first against the other), so the order is V8's sort's own: firmops::js_sort_by, which matches
  it exactly below 64 rows. Every branch counted.
- **The player's private quotes** (step `tickPrivateBorrow`, in the month through viaRs; privatecredit.rs
  `tick_private_borrow`): privateCredit.ts `tickPrivateBorrow` with `playerNeedsPrivateBorrow` (refiQuotes'
  sheets: a balloon file, a maturity inside six months, a gap to the payoff, the banks shut),
  `rivalLendRatePct`, `rivalCanLend`, `cheapestLender` and debt.ts `isPrivatePaper`. Quotes lapsing and issued,
  counted.
- **The line's month-end draw and the folded lots' notes, in the month** (steps `coverCashShortfall`,
  `retireFoldedLoans`; already ported in credit.rs and streetloans.rs): proved on their own and wrapped in viaRs
  (sim.ts, every call in the month). Both of retireFoldedLoans' branches (a named owner closes, the record names
  none) and the shortfall's news, partial and full draws are counted.

- **The appraisers' months and the player's ground leases** (steps `annualAppraisals`, `tickLandComps` in
  `month/apprmonth.rs`; `tickGroundLeases` in `month/groundlease.rs`). January's deed values and the assessment
  roll; the quarter's land comps by district with the forced-sale read; the ground lots on offer, taken, running
  out (reverting, bought out, cleared), defaulting, and their rent reviews, with the city's leases.
  TRAP: `{ ...raw, ...standing }` keeps the parcel's own key wherever the standing building has none (its mix
  above all), so the Rust merges the two as JSON objects rather than copying fields. TRAP: `START_YEAR` is 2000;
  read it from `tables.rs`, never retype it. TRAP: `GROUND_TENANTS` is not exported, so its eight rows are
  copied in `groundlease.rs`; change both together.

- **The black swans** (step `tickBlackSwans` in `month/blackswans.rs`, and `forceSwan*` steps that start each kind
  without waiting on the dice). The capital wave's phases, the panic and its lender loss, the old campus, the
  embargo, the arrivals, the five national swans and their published hooks, and the anchor employers (chosen,
  walking, breaking ground, reviewed, leaving). TRAP: `publishNatSwans` builds the sector maps with
  `sec[k] = (sec[k] ?? 0) + d`, so their key order is the order the swans first touch each sector; the Rust keeps
  an ordered list, not a map. TRAP: a "coming" anchor that does not walk falls through into the "here" block in
  the same month (no `continue`). TRAP: the test towns have fewer than two growth poles, so anchors never fire
  without the replay's `prepPoles`. TRAP: `ANCHOR_KIND` is not exported; its rows are copied in `blackswans.rs`.

- **The firm's epithets** (step `tickFirm` in `month/firmrep.rs`): what the city says of the player firm
  (firm.ts `claimsNow`), each claim keeping the month it first came true. TRAP: the class and the tenant industry
  are read off `[...map.entries()].sort(...)[0]`, a stable sort, so a tie goes to the first inserted; the Rust
  keeps ordered lists. TRAP: `new Map(epithets.map(...))` keeps the last of a repeated id. firm.ts joined
  test/entry.mjs's module list so the replay can call it. 126 replays match at six months; every claim is
  reached except "free and clear" (a book over $20M under 18% leverage, which the early replay months never hold).

- **A sort that sees a NaN** (rivalDebt.ts `pickDesk`, `shopLoan`, `deskQuotes`, the line paydown and the
  arrears order). TRAP: a jittered book can leave a desk's room or a coupon NaN, and `(a, b) => b.room - a.room`
  is then not a consistent comparator: the order is whatever V8's TimSort makes of it. Rust's `sort_by` made
  another, and a refinance went to Ashford instead of Alden (CI's rivalStress, once new steps moved the fuzz
  stream onto that state). Those sorts now use `firmops::js_sort_by`, which runs V8's algorithm under 64
  elements. Any port of a numeric `.sort` comparator should use it. TRAP within the trap: V8 reads a NaN
  from the comparator as 0, a tie (`SortCompareUserFn`: `if (NumberIsNaN(v)) return 0`), not as a failed
  `< 0`; js_sort_by does the same since a refinance went to First Harbor instead of Ashford (CI's rivalPayout,
  three desks, one with a NaN room). rivals.ts `lineBankOf` (`x || y` on a NaN first key) uses it too.

- **The city's firms** (economy.ts `tickFirms`, step `tickEconFirms`; `engine-rs/src/month/economy.rs`
  `tick_firms`): firms gone from the street close their books, new ones get an industry, each industry's
  heads and the off-map sample, oil, exports and the named links. TRAP: `x[i] += a + b - c` is
  `x[i] + ((a + b) - c)` in JS, not `((x[i] + a) + b) - c`; the trend and lnNat updates were an ulp off until
  grouped. TRAP: economy.ts's `Z_RHO`/`Z_SIG` (0.985, 0.033) are not tenantBooks.ts's (`Z_SIG` 0.075); they
  are exported as `OFF_Z_RHO`/`OFF_Z_SIG`. Replayed 126 of 126 at 6 months, fuzz 8, with the opening, closures,
  new firms, the first tender and lost customers all reached.

- **A named firm as a seller** (reader `sellerAll`; `engine-rs/src/month/seller.rs`). The first piece
  of the rest of the firms' month (item 6): what a sale nets the firm and the least it takes, read by its
  balloons, its squeeze and its reviews.
  - rivals.ts `gainsTaxOn` (with `basisShare` and a REIT's prohibited-transactions tax), `jvLpTake`,
    `disposalNet`, `duressReserve`, `duressOffer`, `routeSaleNet`, `voluntaryTerms`, `rivalAsk`;
  - propmarket.ts `sellerTerms` (all three whys), `redeployCost`, `shortSaleFloor`; acquire.ts
    `pFail` and `psaFailRate`; firmMind.ts `deedHeldM`. team.rs `deed_end_m` is now public.
  - `sellerTerms`' `keeping` (windDown's income-only hold, `{ income: true, endM, exitPx }`) is
    `seller_terms_keeping`. firmplans.rs `PlanOpts` carries `income`, which `fundable_plan` passes to
    `plan_values` (the edit agreed with firmplans.rs's owner). The reader replays it on every third deed.
  - The PREP gives loans over and under the deed at every coupon and maturity, deal investors, REITs
    inside their safe harbour, a basis, the street's failed contracts and your record, brokers off, ties.
  - 56 replays match on two seeds over six months. One seed's copies cover 120 sales routed to the
    room, 35 rung to you and 20 to the tape; 506 taxed sales, 39 with deal investors, 38 under water.
  - TRAP for the month: tickRivals runs inside `withConveyedMemo` and `withFirmWindow`. Both memos
    are pure, and the Rust works each read out again.

- **A board's banker rings the player** (step `tickTakePrivateApproach`, reader `takePrivateQuoteAll`;
  `engine-rs/src/month/takeprivate.rs`). The first of the corporate month (tickCorporate, tickAuction,
  tickTakePrivateApproach, tickPortfolios, tickTalks).
  - takeprivate.ts `takePrivateQuote`: the numbers and whether the quote is open. It covers:
    - the situation and its text (`situationOf`);
    - each deed as it conveys at the firm's grade;
    - the least each would sell for on the firm's terms (seller.rs `seller_terms`);
    - NAV, keep and the ask;
    - the blockers (as a yes or no).
  - The quote's display lines are not ported (deeds' NOI, occupancy and deposits, the premium, `askWhy`).
    Nothing in the month reads them.
  - `tickTakePrivateApproach` covers the offer lapsing, July, the three-year gap, `newsChance`, the purse
    (credit.rs `fundable_now`), the street's cheap screen, the best book by gross, and the offer and its
    news line.
  - Also ported: rivals.ts `ltvCeiling`, and the file's own `money` (millions to one place) and `poss`.
  - The PREP covers:
    - Julys over thirty years, the player with and without deeds or a purse;
    - offers live and lapsing, a recent call, a game over;
    - firms that have failed, are in arrears, near their ceiling or losing the leasing war;
    - firms cooling off, building, owner-users, or holding a deed the player owns, a note, a talk or civic land;
    - a deed missing from the table;
    - the street's mark scaled both ways.
  - Temporary counters in the bundle reached every branch except `takePrivateQuote` for an unknown firm,
    which the month cannot reach.
  - 280 replays match (two seeds, six months, fuzz 9).
  - TRAP: TypeScript's `capitalOf` reads the mind's capital before the firm's own word. mind.rs `source_of`
    reads them the other way round, so `capital_of` is its own function.
  - In the month: wrapped in `viaRs` (sim.ts) with tickTalks. rs-shadow, 12 months on two seeds: identical at all
    24 calls of each. rs-drive, 12 months: identical.

- **The player's negotiations a month on** (step `tickTalks`; `engine-rs/src/month/talks.rs`,
  `sellerread.rs`). It ports these from acquire.ts:
  - `tickTalks` and its parts: `tickOne`, `ensureNegs` (a talk from an old save becomes a negotiation),
    `mirrorTalk`, `pruneNegs`;
  - the money side: `forfeitDeposit` (a contract that falls due unfunded pays the firm or holder its
    deposit), `payHolder`, `notePsa`;
  - small helpers: `sellerParty`, `Cap`, `fmtM`.

  For the old-save path it also ports plans.ts `sellerReadOf` and `ownReadOf`, the seller's own read
  (ownerDisclosure on the conveyed deed; the no-reference-price read off the stabilised income at the
  party's cap read). negotiation.rs gives `neg_id`.
  - The PREP covers:
    - contracts due and not due, with deposits that go to a firm, a holder, an off-market holder or
      nobody, the listing relisted or still live;
    - talks that are live, ending or extended;
    - talks whose listing is gone, with and without a negotiation;
    - talks from an old save, with the read stamped or unstamped, no ask, nothing disclosed, a land
      listing, a receiver's or a nameless holder's listing;
    - an approach on an owner's open clock;
    - negotiations walked from and kept, closed, or a firm's;
    - a month that empties the talks and the negotiations.
  - Temporary counters reached every branch except `mirrorTalk` onto a talk that does not exist, which
    tickTalks never calls. 140 replays match (two seeds, six months, fuzz 9).
  - TRAP: JSON writes an owner's open-ended clock (`T = Infinity`) as null. The TypeScript month holds
    Infinity (save.ts `migrateNegs` restores it on load), so the Rust step restores it before it reads.
    The replay calls `migrateNegs` before the TypeScript step to match.
  - TRAP: talkOn's branch that resumes an old line (`old`) is not reached from ensureNegs, which only
    runs where no negotiation exists, so it is not ported.
  - The harness entries of the corporate month are appended at the end of ALL (`ALL.x = ...`). Inserted
    in the middle, they moved CI's shard split and the shared PREP random stream, and that exposed a
    `rivalStress` mismatch that was already there (a stressed firm's refinance picks another lender;
    reported).

- **Whether the street takes a new fund** (reader `firmEntryPitchAll`; `engine-rs/src/month/firmentry.rs`). rivals.ts
  `firmEntryPitch`:
  - the leverage: the cap rate plus underwritten growth, over the coupon a firm pays;
  - the product: the year's trades and job starts per firm, against what a sponsor must deploy;
  - the thinning: the money already chasing deals (`marketAppetite`);
  - the pitch (the distress pitch when the coupon is over the total return), and the slots.

  Its four constants (`RATE_SPREAD`, `SPREAD_FULL`, `DISTRESS_PITCH`, `DEPLOY_YR`) are exported from rivals.ts and
  generated into tables.rs. Read by the firms' entry, successor funds, land funds and foreign money, and by month
  close's fund raise. The PREP moves the cap rates and the index, adds and removes a year of trades, varies the
  dry-powder record and makes firms builders or not. 140 replays match, with 115 different answers.
- **The firms as companies** (step `tickCorporate`; `engine-rs/src/month/corporate.rs`, `investors.rs`).
  - corporate.ts whole:
    - deaths in the month they fall due, and January's retirements (firmMind.ts `principalDiesM` on the life
      table, `principalsLeave`, `retireAndLog`, `successorTeam`: mind.rs `principals` now takes the succession's
      seat);
    - the succession: heirs keep the firm, sell up, or keep the buildings in kind (rivals.ts `retireInKind`); a
      sponsor sells to an institution, its next partners raise on the fund-growth law (fundSize.ts `poolGrowth`,
      `chungSlope`, `excessOf`), it merges, or it runs off; an institution hands over;
    - September's mergers (`bookMix`, `overlap`, `canAbsorb`, `growthOver`, `absorb`) and platform sales
      (`institutionFor`, `gainFromTrade` on the take-private quote, `completePlatformSale`);
    - the ten-year returns (the record's index, else the race chart).
  - The rest of what it needs, from main's shared pieces:
    - transfer.rs `transfer_deed` with no price and not a deal (the company path: the ledger and the hold clock go
      with the deed, the old paper settles at nothing);
    - buying.rs `conveyed_cond_idx` and `take_conveyed_cond`;
    - investors.rs `investor_pool`, `pool_left`, `commit_local`, and households.rs `investable_surplus`;
    - new here: investors.rs `draw_rival_raise` and corporate.rs `assume_book` (rivalDebt.ts assumeBook).
  - The fund-growth slopes are tables now (`CHUNG_B0`, `CHUNG_BN`, `CHUNG_N_MAX`).
  - The PREP covers:
    - Septembers and Januaries over twenty years;
    - principals dying (the lead, the second, both) and past retiring age;
    - every kind of money, and minds that hold for good or not, with closed-end horizons;
    - records and race charts over ten years: doubled, failed, empty, under two years;
    - funds closed on the pools;
    - families that could keep the book in kind (one with a live job);
    - fifteen-year platforms losing the leasing war;
    - a street of one kind of money to merge, one too thin to, one that builds (so a merger carries a vacant lot);
    - credit shut, no household register, no firms at all.
  - Temporary counters reached every branch except four the month cannot reach:
    - a conveyed deed no living firm owns (the absorbed firm is living while its deeds move);
    - growthOver's length guard (its caller checks first);
    - succession's guard for a failed or running-off firm (its callers exclude both);
    - transferDeed's priced path.
  - 140 replays match (two seeds, six months, fuzz 9).
  - TRAP: plans.ts `planValues` with no view reads the building at its market appraisal (value.ts
    `marketAppraisal`, no grade). The replay found mergers and platform sales choosing differently while
    firmplans.rs `plan_values` returned nothing without a view; it now builds that view itself, so
    `firm_limit(.., None, ..)` is the TypeScript call.
  - Run through viaRs (sim.ts, inside the firms' window). rs-shadow over 12 months × 2 seeds is identical
    (24 calls). rs-drive needs a SIDE hook: rivalDebt.ts assumeBook bumps the loan book's revision
    (loanBookTouched), module memory every desk's walk of the record is keyed on, and a Rust run leaves it where
    it was. tickRivalTakeovers assumes paper the same way and gets the same hook. With it, seed 550991 drives
    12 months identical. Seed 12007 differs at month 12 by $1K in firms' offers on two lots, and it differs the
    same way with tickCorporate left in TypeScript (--skip): that one is not this step's.
  - TRAP: retireInKind's name drops the company word by regex, and the leftmost match wins ("X Estate Co." loses
    " Estate Co.", not " Co.").

- **A debt buyer buys a whole company** (step `tickRivalTakeovers`, run through viaRs; `engine-rs/src/month/takeovers.rs`).
  - takeprivate.ts `tickRivalTakeovers`, each July:
    - a debt buyer the tape has not fed for a year ranks the boards' own quotes (`takePrivateQuote`: equity per
      dollar of ask, distress counting double) and looks at as many as its team can;
    - it takes the one that leaves it most over the ask, on its own limits for the deeds (`firmLimit`, else the
      conveyed value less the street's sale cost);
    - the paper is assumed (`assumeBook`, corporate.rs), the deeds move with their condition (transfer.rs
      `transfer_deed`, buying.rs), and the cheque comes from the account, the partners' capital and the line.
  - rivals.ts `fundCheque` is ported here (assetmgmt.rs `line_draw_for` is now pub(super)). The take-private quote
    also carries its deeds' values and the book mark.
  - The PREP covers: July or not; debt buyers unfed for a year or fed this year, builders, stressed; deep
    pockets or none; leverage room or none; wide teams; targets cheap on their marks. Temporary counters
    reached every branch (each guard, a limit and none, a better pick replacing a first, takeovers done).
  - 140 replays match (fuzz 9). rs-shadow and rs-drive: 12 months on 2 seeds (Julys included).
  - TRAP: the deeds in the quote are sorted by value with a NaN difference (a deed with no value). A std sort
    panics on that comparator; `js_sort_by` gives V8's order. Found by the replay as a wasm `unreachable`.
  - TRAP: the candidates' order is `y.score - x.score || id`: a NaN score difference falls to the id compare
    (`||`), not to a tie.
- **Who joins the street** (rivals.ts `maybeNewFirm`, `maybeSuccessorFunds`, `maybeLandFund`, `tickForeignMoney`;
  `engine-rs/src/month/firmentry.rs`). These fill the four stubs in rivalsmonth.rs (tickRivals), and each is also a
  step of its own for the replay.
  - A first close accrues at the street's pitch, and a ready founder takes the slot first: the spinout's name, its
    record and heritage (reputation.ts `inheritRecord`), its person, and the carry. A new name is the first unused
    house of its kind (`kindNames`, `firmNameFromFounder`, `spareFirmName`).
  - Successor funds: on the road, closing pro rata on the pools (`closeSponsorFunds`, fundSize.ts `proRataFill`),
    the new fund's clock (`startFundClock`, firmMind.ts `refreshHorizon`), and a blocked junior leaving
    (`blockedJunior`). Firms that ARE the money take their share of their own pools, and the open-end funds' share
    is tilted by their rank (fundSize.ts `coreFlowFactors`, `trailingReturn`, `downsFlow`).
  - Land funds raise on dirt listed or held under what a holder would pay (propmarket.ts `entrantBankerView`,
    value.ts `ownerAskPsf`). The capital wave's funds are raised abroad and called home.
  - Uses heirfirm.rs `firm_seats` and `investor_seats` (#1307) and investors.rs `draw_rival_raise`.
  - New tables: the roster's houses by kind (`ROSTER_OPENING_KINDS`, `ROSTER_SPARE_KINDS`, from mindMigrate.ts
    `legacySource`), `NAME_POOL`, `HOUSES`, the foreign and land funds' names, `OWN_POOLS`, `DOWNS_*`,
    `RAISE_M`, `FIRST_TIME_SHARE`, `SUCCESSOR_RESERVE`, `SUCCESSOR_DRY_SHARE`, `MIN_TENURE_M`,
    `RECORD_WINDOW_M` and `OWNER_ERR_SIGMA`.
  - The PREPs cover:
    - the street open, open only to distress money, or shut;
    - founders ready or not, at the end of their window, with or without a person, outlook and lender file;
    - the pool on, drawn down, or struck afresh;
    - a crowded street (no seat), and every roster name and founder's form already taken;
    - a set piece with two open-end funds ranked on a year's record, and a closed-end sponsor whose fund closes
      with a junior the seat will not reach.
  - 560 replays match (fuzz 9). Temporary counters reached every branch except these.
  - Unreachable:
    - blockedJunior's junior-past-retiring-age guard: closeSponsorFund calls retireAndLog just before it, which
      retires every principal at that age;
    - blockedJunior's multiple guard: it runs only once own > street, which already makes the multiple over 1;
    - firmNameFromFounder's drawn name: the draws pick from the forms its first loop already found taken;
    - spareFirmName's null (every surname with every other taken).
  - Not reached by the PREP: spareFirmName's lead-equals-surname skip, and the two pair forms. They take every
    roster name and every form of the lead's surname to be in use at once.
  - TRAP: serde_json here keeps object keys sorted (no preserve_order). A `why` event's numbers built from `json!`
    came out in a different key order than TypeScript's. They are built in order (`nmap`).
  - TRAP: firmMind.ts `sourceOf` reads `r.capital` before the mind's. A PREP that sets only `mind.capital`
    changes what `mindOf` says but not `sourceOf`.

- **Foreclosure sales** (step `tickAuction`, run through viaRs; `engine-rs/src/month/auction.rs`). auction.ts as
  #1283 left it, with no courthouse auction:
  - The banks notice sales on the street's buildings (`tickBankForeclosures`). Borrowers who can, and should,
    reinstate. A desk files on its own row three months unpaid, modifies a loan whose building carries its coupon,
    or carries one rather than break its capital target.
  - A funded reinstate pulls your building out (playerworkout.rs).
  - Each August after the third July, the files settle on credit bids (`settleForeclosures`):
    - your notes take their deeds (paying the borrower any excess over your claim);
    - your buildings under a workout go to their lenders (`yoursToLender`: the senior, then the junior; guarantees;
      a firm holding your paper books the deed; the desk lists its REO with the surplus owed past its claim);
    - the banks' files go to their REO desks.
  - Uses actions.ts `transferGroundLeaseOffBook` (ported here) and rivaldebt.rs `target_capital` (lenders.ts
    `lenderConstitution().target`).
  - portfoliosale.ts `openReoPortfolio` (a desk that took two or more deeds this August opens a package) is the
    listings session's portfolios.rs (#1317). The replay that first called it found portfolios.rs printing money
    with two places in the millions; portfoliosale.ts has its own money with one (as takeprivate.ts), now used.
  - The PREP covers:
    - Augusts after the third July, and other months;
    - notes filed and past their July (some worth more than owed);
    - workouts in foreclosure, senior or junior, with mezz behind, recourse or not, accrued interest, a firm
      holding your paper, or no debt left;
    - the banks' files: past their July or not, firms able or not to cure, stressed, a dead firm, a listing in the
      way, a row on another desk;
    - rows three months unpaid to notice, modify or carry (a thin desk, a lot, a desk wound up).
  - 140 replays match (fuzz 9). rs-shadow and rs-drive: 3 months on 2 seeds (the August settlement is proven by
    the replay). Temporary counters reached every branch but one, which is unreachable:
    yoursToLender's surplus to you. The credit bid is at most the debt, and the net is under the bid after fees.
  - TRAP: a listing's REO numbers (loanBasis, mark, reoBook, reoLoss, reserve) are NaN where the market cannot
    price the as-is value. TypeScript writes them as null. Built through `json!`, a NaN became an absent field,
    so they are set on the struct.

#### Item 5: development and the city (map, 2026-12-14)

What the month runs of development and the city, in sim.ts's order, still in TypeScript:
`reconcileSupplyQueue` and `clawbackSlippedDeliveries` (supply.ts), `fundJobs` (rivals.ts, the
city's jobs funded), `refreshDevelopmentFeasibility` (dev.ts), `refreshLandQueue` (value.ts),
`tickPlanning` (zoning.ts), `tickSplits` (lotsplit.ts), `tickCityGov` (citygov.ts),
`tickCityGrowth`, `tickDevelopments`, `tickConstructionLeasing`, `tickPrograms` and
`tickBuildToSuit` (dev.ts). Already ported: `settleSupplyDeliveries`, `syncFiledPlans`,
`tickContractors`, `stampStockVintage`. Ported bottom-up, each its own PR:

- **The delivery queue squared with the jobs** (steps `reconcileSupplyQueue`,
  `clawbackSlippedDeliveries`; `engine-rs/src/month/supply.rs`, with `queueSupplyProject`,
  `programmeSf`, `rentableFromSpec`). PREP builds rows whose job is gone, sold, standing, orphaned
  or carried on a ground lease, legacy rows, a second job on one lot, and player jobs settled then
  slipped (some reuse). TRAP: `new Map(jobs.map(...))` keeps the LAST job on a lot; Rust searches
  from the end. `b[k] += …` on a starts record missing the class is NaN, kept.

- **The city's jobs funded** (step `fundJobs`; `engine-rs/src/month/cityjobs.rs`): the anonymous
  merchant builders (`fundAnonymousCityJob`, `anonShouldOrphan`), a firm's job after its site risk
  (dev.ts `siteRisk` on the firms' stream), its partners' calls (`jvCall`, `jvFund`), its line
  (`lineDrawFor`, a fresh `markRival` when the marks are unstruck), the capitalised coupon,
  `cureOrStop`, a seized lender's job carried in cash and moved to another desk, and
  `orphanCityJob` (`noteRealised` at 0x, the firm's network, `takeJv`, `stallSupplyProject`). With
  `rescheduleSupplyProject`, `noteDeployed` and the deed ledger's `dev` line. 84 replays match; a
  scratch probe counted every branch on the prepped states (change orders, delays and failed subs
  through a rigged stream, merchant jobs orphaned in frightened credit, desks replaced, partners
  funding and losing, lines drawn on fresh marks, cures begun and cleared).
  TRAP: the jobs are funded most-progressed first (a NaN progress compares equal), and each firm job
  draws the firms' stream in that order, so the order is part of the state. `noteRealised` leaves
  `realised: []` on a firm even when it writes no row.

- **City Hall** (step `tickCityGov`; `engine-rs/src/month/citygov.rs`): the opening (`openCityGov`), the
  roll (`revalue`, `grandList`, the rate rolled back on a revaluation, the abated roll), the spread,
  the capital programme and voted works, the pension plan, bonds and notes falling due, a refused
  roll (`startCrisis`: the control board, the cuts and surcharge, the swan, the alert), July's budget
  by platform (`fiscalYear`, the board handing back), November's election, and what the town reads
  (`bsJobPull`, `fiscalRel`, `taxMult`). With value.ts `classValuePsf`, market.ts
  `islandResidents`, homeprice.ts `fundamentalHomePsf`. 84 replays match; the runs reached the
  opening under two platforms, budgets by mayors and by the board, elections won and re-won,
  five crises and a board handing the books back.
  TRAP: the budget's and the election's cause entries ask `whyAt`, `whyTown` and `whyNation`
  before the event is written, so their ids come first; `lastFy` is a JSON copy (a NaN is null).

- **Planning** (step `tickPlanning`; `engine-rs/src/month/planning.rs`, `lots::nearby_lots`): the
  variance board (`decideVariance` on `quoteCore`, `useCore`, `findingsOf`, `findingsLine`; the
  standing building's `marketAppraisal`, the player's deed at its year's appraisal through
  credit.rs) and the landmarks commission (`tickLandmarks`, `landmarkHardship`, `hearingCounsel`:
  votes, hardship relief, contests by the player and by firms, the calendaring schedule). 84 replays
  match. A grant needs a market where a taller scheme pays: at month 0 no sampled lot of either seed
  gains (1,688 reads), at rents x8 47 of 422 are granted and 140 refused as out of character, so the
  PREP raises rents x8 on some states and puts the player's deeds on lots that gain.
  TRAP: three different functions are called `hash01` (hash.ts, owners.ts, rivalDebt.ts); the
  commission's schedule reads hash.ts's (demand.rs `hash01`). `landRead(...).builder` is the
  residual's best scheme (`land::residual_scheme`): the Rust stops with a named panic where the land
  kernel will not take the lot.
- **The construction desks' quotes** (reader `constructionQuotesAll`; `engine-rs/src/month/devdesk.rs`):
  dev.ts `constructionQuotes` (why a desk is shut), proforma.ts `deskQuote`, `constructionLtc`,
  `constructionRatePct` on a named desk with the player's record (`creditDiscount`), `reserveFor`.
  84 replays match on a grid of four mixes and four job sizes; PREP fails banks, shrinks books to
  the hold limit, frightens credit, drops the desks' published prices and writes a record.
- **The player's jobs, a month** (step `tickDevelopmentsUndelivered`; `engine-rs/src/month/devmonth.rs`):
  dev.ts `tickDevelopments` up to delivery, `tickRepudiation`, supply.ts `cancelSupplyProject`,
  market.ts `addStock`, syndicate.ts `chargeDevFee`. The replay moves any job due this month to the
  next, on both sides, because `deliver` is not ported yet (a job due stops with a named panic).
  84 replays match; reached: refinanced at another desk, refinance short and none quoting, the
  reserve topped up, equity calls, change orders (under a GMP), delays, failed subs, sold sites.
  TRAP: a state is replayed at the end of its month, so the month's spend is already in
  `buildSpent`; the PREP clears it to make the S-curve pay again.
- **Delivery** (step `tickDevelopments`, deliveries included; devmonth.rs `deliver`, with
  `dominantOf`, demand.ts `nudgeBlockDemand`, `restrikeAppraisal` through credit.rs
  `live_holding_value`): the building on the map (a product's suites, draw and anchors), the
  holding opened (grade, abatement, the firm's ops policy), the build-to-suit and anchor leases with
  their deposits, saved contingency back, the lease-up reserve advanced (released in a fund, held by
  the lender otherwise, short where the commitment has no room), the mini-perm (a fixed or capped
  takeout, mezz carried into it), the pre-lets signed through signing.rs `sign_loi`, auto-lease, the
  year's appraisal, the record and the alert. 82 replays match; the runs signed pre-lets, lost
  some the building could not take, and reached every reserve case.
  Not ported: a pre-let with no letter (old saves; leasing.ts `genAnchorTenant`), a named panic.
  TRAP: products.ts `suiteSf` is not in tables.rs; devmonth.rs keeps the ten products' suites.
- **Capital programmes finishing** (step `tickPrograms`; devmonth.rs): the lift toward the building's
  ceiling, the grade, the news. 84 replays match; lobby, systems and facade programmes reached.
- **Leasing a frame** (step `tickConstructionLeasing`; `engine-rs/src/month/devlease.rs`): leasing.ts
  `asBuiltView`, `preleaseStep`, `writePreleaseLetter`, `preleaseOnAuto`, `deliveryRiskDiscount`,
  `firmTakesPrelease` (the auto-lease desk's rule from autolease.rs at the firm's own line rate, its
  counter and the tenant's answer), plates.ts `sizeMean` and `drawTenantSf` with the shed's whole bay
  (draws.rs stops on it). 84 replays match; a scratch probe counted 58 letters firms took and 6 they
  refused, and the replays wrote letters to the player's desk.
  TRAP: autolease.rs reads the holding off the state by its lot; a firm's job has no holding there, so
  `firm_takes_prelease` puts the as-built vessel on the state under the lot for the desk's reads and
  takes it off again (a firm's job is never on a deed of the player's; asserted).
  `letterView` and `commitPrelease` are ported and proved too (reader `commitPreleaseAll`: letters the
  frame can take, too big, on a job that is gone). Still to wire: the player's desk on a pre-lease letter
  (autolease.rs and respond.rs stop on one; TS `autoLeaseDesk` prices it on `letterView`'s vessel and
  signs it through `commitPrelease`, `respondLOI` the same), in the coordinating session's files.
- **The desk's plan, and build-to-suit** (reader `planAll`, step `tickBuildToSuit`;
  `engine-rs/src/month/devplan.rs`, and `land::pro_forma_ext`): dev.ts `planDevelopment` and
  `underwriteDevelopment` on the land kernel's pro forma, which gains what the plan asks beyond the
  residual (`Ext`: the construction lender's own desk quote, a build-to-suit lease, a wanted advance)
  and the lines the plan reads (the advance's test, the rate, the build-to-suit's share and cost, the
  first year's tax, the lease-up's clock and cover). `pro_forma_desk` calls it with nothing asked,
  so the residual's arithmetic is unchanged (land, residual, plan and value readers re-run identical).
  Then dev.ts `btsRentRead`, `mintBtsCommitment` and `tickBuildToSuit`. `planAll` matches on 84
  replays over ten lots, four uses, two heights and a build-to-suit at two credits (advances sized by
  cost, value, takeout and lease; plans no desk funds); `tickBuildToSuit` on 84 (tenants passing,
  signing and walking from a start-by date).
  Not ported: a plan for a product (products.ts; `planDevelopment`'s `custom.product`), a named panic.
  FINDING (kept): `planDevelopment` reads the site's cost draw at `rec.siteAt.ground` when the lot has
  one, but `underwriteDevelopment` passes `siteGroundMult` alone, so the same lot can be planned and
  underwritten at two cost draws. Both are ported as they stand.
- **What pencils in the town** (step `refreshDevelopmentFeasibility`; `engine-rs/src/month/devfeas.rs`):
  the January sample of vacant and replaceable lots (the seed's LCG over the table), each
  underwritten at every use and rung (devplan.rs, value.ts `schemeFloorLadder`), the street's best
  hurdle on each (item 6's streetread.rs), `redevelopmentBasis` on the kernel's new `land::land_read`
  (the price and which evidence carried it; `land_psf` returns its price, unchanged), and the market's
  `sitePencil`, `siteHurdle` and `infillShare`. 56 replays match on CI's run (32 run the full read,
  about a second each).
  TRAP: the street's read writes the economy (`equityStretch`) while the read goes on; the month's
  `Town` (land market, lots) is struck once at the start, as TypeScript's LAND_CTX holds it.
- **The trades and the exit valves** (steps `tickCrews`, `tickCityExits`; `engine-rs/src/month/citygrowth.rs`):
  the first four steps of `tickCityGrowth`. dev.ts `tickCrews` (the workforce against the order book,
  market.ts `refPipeShare`, `crewCapacity`, `jobLoad`); `tickIndustrialExit`, `tickSurplusExit` (the worst
  old building worth more cleared, on the "indust" and "exit" streams, `onSchedule`, `surplusSf`,
  `residenceVac`, `worthMoreCleared`, market.ts `retireStock`) and `retireOffMapSurplus`. Four functions
  in dev.ts are now exported for the replay (an export only). 56 replays each match; the PREP shrinks old
  buildings to one floor at three times the rent on half the copies so that both valves clear (no
  building in the opening town is worth more cleared).
- **An older save's pre-lets open** (deliver; devlease.rs `gen_anchor_tenant`): leasing.ts
  `genAnchorTenant`, a pre-let filed with a size and a discount and no letter, placed at market on its
  use's stack (signing.rs `place_on_stack`, now `pub(super)`), with the vacant-space retry. Deliver's
  last named panic is gone. tickDevelopments' PREP files such pre-lets (too big, too small, a use the
  building has not got); 4 deliveries place them, and 56 replays match.
- **The auto-lease desk answers pre-lease letters** (autolease.rs `auto_lease_desk_in`, `auto_sign`): a letter on
  the player's frame is worked as the building it will be (leasing.ts `letterView`). The view's holding stands
  under the lot while the letter is worked, and the real holding goes back after (the loop body is one labelled
  block, so every exit restores it). Agreed letters ride on the job (devlease.rs `commit_prelease`); nothing
  moves until delivery. The desk's two "not ported" stops are gone (respond.rs, the player's own answer, still
  has its stop). autoLeaseAll's PREP writes the month's letters on the frames plus letters that pass, refer and
  are agreed; 56 replays match, and tickLeasing (which runs the desk) still matches.
  TRAP: the desk finds a letter by id. respondAll's PREP numbered letters without moving `nextLoiId`, so a
  pre-lease letter written after it took id 1 twice and Rust worked the wrong one. Ids are unique in a game
  (`s.nextLoiId++`); the PREP now moves the counter.
- **A product's plan** (devplan.rs `Ask.product`, `Plan.product`; `underwrite_development`'s product): the kernel's
  product scheme (products.ts) with its anchor's trade draw, read as `resolveRec` stamped it or
  `tradeAreaDemand`; an unknown key plans as no product, as `productOf` does. planAll now plans and underwrites
  every product key at its use (and a box asked as a shop) on its lots and on the four land lots over 20,000 sf;
  56 replays match. FINDING: this island's largest land lot is 34k sf, so a neighbourhood centre and anything
  bigger never fits, and the trade draw is never read in the replay (pad, strip and flex plans are; pad has no
  trade radius).
- **A firm's own scheme on a lot** (reader `devSchemeAll`; citygrowth.rs `dev_scheme`): plans.ts `devScheme`. For each
  use in the firm's box the zoning hosts, the residual's own best scheme for that use is priced on the firm's
  numbers (firmplans.rs `scheme_at`, now `pub(super)`, visibility only; its upkeep from the row's own building),
  and the best is its scheme. With the map, each vacant neighbour nobody holds is tried in bbl order and joins
  while its marginal surplus is positive (devfeas.rs `redevelopment_basis` as the holder's price).
  - The kernel's `UseScheme` now keeps its building (`built`); land prices are unchanged.
  - **The lot adjacency is new state**: `state::ADJACENCY`, loaded once by lib.rs `adjacency_load` (the city's
    `adjacency`, or null), as the parcel table is. The month's wiring must load it.
  - 56 replays match on two seeds, each reading every living firm on every 23rd lot and, with the map, every 7th
    vacant lot. The PREP triples rents on most copies, because no scheme assembles at today's rents (at three
    times, 158 of 545 schemes take one to three neighbours).
  ROOT CAUSE, a replay artifact and not a game bug: replays that ran one reader after another on the same copy
  disagreed with Rust. TypeScript's land memo gates the council's policy on `govStamp`, which citygov.ts bumps
  every time an abatement or a rent cap turns on or off; those are the only policy fields a land read takes from
  `econ.gov`, and the tax rate reaches it through `taxMult`, which the gate reads. Three PREPs (planAll's,
  prepMarket's, prepGov's) wrote an abatement without the stamp, so the memo served a read struck under the other
  policy (planDevelopment's land basis 0.7% off; residualAll's schemes up to a third off). The PREPs now bump
  `govStamp` as citygov.ts does, and the replay keeps the shared memo, so a gate that misses a field the game
  changes is still caught (as "the lot under a building" was).
- **The plan's spec** (devplan.rs `Ask.spec`; the kernel's `Ext.spec`, 0.5 when absent): planDevelopment and
  underwriteDevelopment at any spec (value.ts BUILD_TIERS) and a wanted leverage, as firmDevReview prices a site's
  tiers. The kernel already read spec everywhere TypeScript does (the cost multiplier, the opening condition, the
  as-built record); only the value was fixed. planAll adds every tier on three lots; 56 replays match, with land
  prices unchanged.
- **A builder's canvass** (reader `canvassAll`; citygrowth.rs `canvass`): dev.ts `canvass`, the doors a firm knocks on
  a month, by district in proportion to its deeds there plus one, each district walked from its cursor, the last
  door's tie by a hash (the sort's `||` read as V8 does, firmops `js_sort_by`). The month's lot list is the table's
  keys here; the wiring must pass sim.ts's list (a split's lot goes at its end). 56 replays match and move the cursors.
- **Building quality's month pieces** (PR 1258's "still TypeScript only", items 1-2, and the studio's grades):
  - dev.ts `tickAutoReplace` (step `tickAutoReplace`; devmonth.rs `tick_auto_replace`, under `viaRs` in sim.ts):
    on a deed with a standing order, the part furthest past due (value.ts `partDueM`) is replaced like for like,
    through programRefusal's questions (a ground lessee, a partner's consent, a part as good as new, cash and the
    line) and paid as beginProgram pays (credit.rs `fund_and_book`). Fund deeds are replaced by hand. 56 replays
    match, starting all four jobs.
  - The gut renovation finishing (step `finishRenovations`; devmonth.rs `finish_renovation`): the code in sim.ts
    tickMonth's holdings loop is now dev.ts `finishRenovation`, called from the same place (moved, not changed).
    Every grade (or the one spec) lifts 0.4 of the way to 0.75, the condition goes to the ceiling, and all four
    parts with it. 56 replays match. Its month wiring sits inside the coordinator's holdings loop, before each
    deed's income.
  - planDevelopment's custom grades (devplan.rs `Ask.grades`, `grades_cost_mult`; the kernel's `Ext.spec_k`):
    the spec is the grades' cost-weighted mean and the hard cost is priced part by part. planAll adds a mixed and
    an equal set; 56 replays match. `Plan` now implements `Default`, so a new field does not break other files.
- **The frame nobody owns** (step `orphanToTape`; `engine-rs/src/month/orphans.rs`, `pub` for the firms' month):
  rivals.ts `orphanToTape` with `frameBid`. Each orphaned frame not listed in two years goes on the tape at
  the room's second-best builder's number (the finished building as if vacant on the market's pro forma, at
  the builder's own margin, less the cost to finish and the rent forgone while it lets), never under the dirt.
  A mixed job is priced on the street's mixed stack (`MIXED_STACK`, the kernel's `Desk.mix`). 56 replays match:
  42 receiver sales and 38 relistings. `rescueOrphan` (it needs #1268's `transfer_deed`, `owner_sells`) and
  `reviewOwnSites` (its groundbreak needs #1268's deal partners, position and `claim_job`) follow #1268.
- **A builder takes a stalled frame** (step `rescueOrphan`; orphans.rs `rescue_orphan`, `pub` for the firms' month):
  rivals.ts `rescueOrphan`/`rescueOne`. Every frame six months on the receiver's list is offered to the builders.
  It goes to the one whose own number (frameBid) is highest among those with a free place in their acquisition team
  (room.rs `deal_room`) and the cash to close and carry the restart. The price is the ask when that bid meets it,
  else the best bid once the frame has sat a year. A private owner is settled (transfer.rs `owner_sells`), the deed
  moves (`transfer_deed`), the construction loan stays with the job and its desk reprices it, and the restart takes
  half the original build, at least six months. 56 replays match (12 frames bought).
  (strikeExpectedTenders and reconcileContracts were ported twice, in parallel; the month-close session's
  contractors.rs/monthclose.rs versions are kept and my tenders.rs is removed.)
- **A firm breaks ground** (step `breakGroundAll`; `engine-rs/src/month/groundbreak.rs` `break_ground`, `pub`):
  rivals.ts `breakGround` with contractors.ts `signContract` (a firm's job) and dev.ts `noteRecordPlan`. The building
  cleared (or the shell kept for a conversion); the deal's investors signed (investors.rs `form_jv`) and the first
  40% of the equity drawn; the job on the city's list with its commitment, rate and desk; the contract signed at the
  bid the plan was priced on; the delivery queued; a build-to-suit tenant poached (claimjob.rs). The plan now
  carries that bid (devplan.rs `Plan.bid`, contractors.rs `tender_quote`, claimjob.rs `plan_of_json` reads it). The
  replay starts the first building firms on the first free vacant lots and one teardown: 56 replays match, and
  planAll still matches with the bid read.
- **A mixed programme, a conversion, an owner's redevelopment** (devplan.rs `Ask.mix`/`Ask.shell`, `normalize_mix`,
  `plan_reuse_at`; groundbreak.rs `owner_redevelopment` with dev.ts `replacementSearch`; step `ownerRedevAll`):
  planDevelopment for "mixed" with a custom split (proforma.ts normalizeMix) and a standing shell; dev.ts
  planReuseAt (the shell converted to flats or mixed, cut to what a conversion replaces, the shell's value carried);
  and an owner weighing its building against every use and rung it builds, on its own hurdle (streetread.rs
  `firm_hurdle`). planAll adds the mixed plans and conversions; ownerRedevAll's PREP shrinks old buildings so
  replacements clear. 56 replays each match. (value.ts zoneUseBar and zonePermits hold nothing back here: the
  town has no use districts, so planDevelopment's zoning test is not ported.)
- **The owner's review of its own sites** (step `reviewOwnSitesAll`; `engine-rs/src/month/ownsites.rs` `review_own_sites`,
  `pub` for tickRivals; with devTeam.ts `notePencil` and rivals.ts `poolHeld`): each due deed (annually, at once when the
  land market's scheme for a lot changes or a building was just bought) weighs B (built at the firm's margin), W (held for
  a builder, firmplans.rs `hold_value_for` on the firm's banker view), S (sold: the land round's top bid, or the
  building's mark, net of costs and tax) and K (kept). It lists what a buyer nets more for, reworks buildings
  (repositionWork, paid on the line), and starts what its team, its desk and its money allow (convert, tear down,
  build), best surplus per dollar of its equity first; a scheme it cannot fund is listed when a buyer nets more than
  the site without it. 56 replays match (every copy moves); in comparable states the branches all fire (6 sites
  listed, 30 starts, 387 repositionings, 8 teardowns over 24 states).
- **The firms' development review** (step `firmDevReviews`; `engine-rs/src/month/firmreview.rs`; dev.ts `firmDevReviews`
  was extracted from tickCityGrowth's last two lines so the replay calls the same loop). Each living firm with a team
  works its looks over its passive leads (a founder's site, the lots next to its own) and its canvass. It screens
  standing buildings for `worthClearing`, prices its own scheme (`devScheme`, assembled with `assembledLandBasis`),
  picks the build tier by `tierProfit` (with `reserveGap`, which reads the plan's capital plan: `Plan.upkeep_cx` is
  new), and commits the best surplus per dollar of its own equity (`commitPlan`: the land contract, its deposit leg,
  `dev.commit` on the cause ledger with `whyBelief`, and the month's orders). `raiseContract`, `dropProposal`,
  `noteOpening`, `retailWantsMixed`, `cityCoverage` (the mixed stack's tightest coverage) and teamFor's looks come
  with it. TRAP: teamFor reads the team with no parcel table (`devTeamOf(s, null, r)`), unlike the January sizing,
  which reads it with one. 42 replays match once the firms' investorPool fix (#1298) is in; the PREP plants a
  founder's site that assembles and old one-storey buildings, so every branch fires in comparable states (96 commits,
  73 under a land contract, 62 teardowns, 62 at another tier, assembly, 109 openings over 36 states).
- **The committed schemes come due** (step `breakCommittedPlans`; `engine-rs/src/month/breakplans.rs`, with dev.ts
  `breakCityGround` on the monthly path, `assemblyFree` and `demolishFor`). Each plan whose start month has come is
  re-read on today's numbers and the firm's own hurdle (`firm_hurdle`; the street's `street_read` for a plan with no
  firm). It starts (the job, the pipeline, `claim_job`, the contract at its bid, the teardown), closes on its land
  contract and holds the lot, or walks (the deposit stays with the holder). 42 replays match. The PREP's plans are
  drawn from the firm's own `devScheme` but are not ones the review committed, and most fail the firm's hurdle at
  today's rents. It raises rents on most copies so the start branch fires (10 starts, 3 teardowns, 38 closings over
  36 states). breakCityGround's backdated opening frames are not ported (game creation only).
- **The town's builders, once a month** (step `tickBuildersAll`; `engine-rs/src/month/founders.rs`: dev.ts
  `publicOpenings`, `tickBuilders` with `convertRegister`, `tickBuilderFirms` and `foundersFor`). A withdrawn listing
  whose scheme clears its last ask is an opening. A founder sets up for an opening when its need fits the year's
  first-time money (rivals.ts `firstCloseOf`, `firstClosedThisYear`, `noteFirstClose`), there is a seat
  (`firmCeiling`/`firmSeats`) and the scheme passes (`founderScheme`); it is named by `builderName`. A builder with
  a year of looks and nothing found or held winds up at the January sizing. An old save's register becomes firms.
  42 replays match; every branch fires in comparable states (15 founded, 9 wound up, 3 public openings, 24 register
  conversions over 48 states).
- **The deliveries** (step `tickDeliveries`; `engine-rs/src/month/deliveries.rs`; dev.ts `tickDeliveries` was
  extracted from tickCityGrowth's first loop, no rule change). Each job whose month has come opens: on the map with
  its ground floor (`land::street_programme`, new: capRetail(withStreetRetail) for a job with no programme), the
  block's demand nudged, the record and the city's list written. It then goes to whoever built it: a ground lessee;
  the firm (rivals.ts `jobDelivered`: the deed, the construction debt rolled into a takeout row, the team resized
  with the parcel table); or an old register's merchant (`settleMerchant` and `settleBuilder`: worth against the
  loan, the keys handed back and a receiver's listing, the builder folding). 42 replays match (179 takeouts, 30
  merchant settlements, 22 receiver listings, 14 builders folding over 48 states; the ground-lessee branch is not
  reached). TRAP: a NaN set through `serde_json::json!` becomes null and then an absent field; TypeScript keeps
  `reserve: NaN` on the object, so the field is set directly.
- **The teams** (step `tickDevTeams`; citygrowth.rs `tick_dev_teams`): sized in January and for a firm with none,
  with the parcel table (the firms' `size_dev_team_with`, #1298). 42 replays match.
- **tickCityGrowth whole** (step `tickCityGrowth`; citygrowth.rs `tick_city_growth`), under `viaRs` in sim.ts. The
  crews, the exit valves, the deliveries, the openings and builders, the teams, the committed schemes and every
  firm's review. rs-step, rs-shadow and rs-drive (3 months, seeds 550991 and 12007) match. It leans on the firms'
  `size_dev_team_with` and investorPool fix (#1298), listings.rs `owner_ask_psf` and `house_broker_name`, and
  investors.rs `draw_rival_raise`.
- **What item 5 still needs:** nothing the month runs. The plan's display lines (`noiLines`, `useLines`, the
  lender's note) are read only by the UI and never stored in GameState; breakCityGround's backdated opening frames
  run only at game creation (seedOpeningPipeline).
- **Lot splits recorded** (step `tickSplits`; `engine-rs/src/month/splits.rs`). lotsplit.ts `tickSplits`
  whole. It only finishes splits filed in old saves (new ones are no longer filed), but it is the one step that
  writes the parcel table, so it is ported rather than left behind. What it does:
  - the board's vote on a major split (`hash01`), and the split refused;
  - the player's recording (`recordSplit`):
    - the new lots' records (`splitRecords`, `pieceAddress`), with a lost corner and an easement's burden;
    - land deeds (`landHolding`) carrying the parent's landAdj and zoneUse;
    - basis and assessment divided by relative value (`ownedHoldingValue`);
    - the loan split by value, or the lots released at 115% with a paydown and its prepayment;
    - all or nothing when the cash is short;
  - a firm's recording (`recordRivalSplit`).
  How the table is written: the records are built from a copy of the parent, then written in one short
  `PARCELS.borrow_mut()` with `JsMap::set` (JavaScript's key order). Every view kept on the table is then
  forgotten (`splits::forget_caches`: the lot geometry and the demand model, as TS `bumpTable`). No borrow is
  held across a call. The step returns the BBLs it added to the list: Rust keeps no BBL list, and until the
  month runs in Rust the caller writes the lots into its own table and list.
  Proof: rs-step runs the TypeScript on a copy of the table and list. It compares the state, the BBLs added and
  every piece's record in the table after the step, then loads the Rust table again. Every branch is reached
  except one that cannot be: the fund-short throw after the cash check (`fundCashNeed` with no line pays in
  full whenever `floor(cash) >= due`, and `due` is whole).
  TRAP: TS keeps the desk views and the month's location context on the state object, so a whole month that
  records two splits values the second with a context built before the first was written. The Rust builds
  fresh views per split; the replay starts from a fresh state each time, so it cannot see the difference. A
  ported month must hand the month's views through, as the leasing month does.
  TRAP: the rollback restores the holdings, this split's pieces and the BBL list. The table keeps lots that
  materializeSplits wrote for other recorded splits, and so do the landAdj/zoneUse copies and anything
  `fundCashNeed` or the valuations wrote. TS does the same, and Rust matches it.
  Found, not changed: lotsplit.ts says pieceAddress turns "16 Cortland St" into "16A Cortland St", but the first
  new lot is k = 1, so it is "16B Cortland St" (the comment on the next line, "lot B", agrees with the code).
- **The broker's off-market call** (step `tickBrokerCalls`, reader `worthCallAll`; `engine-rs/src/month/brokercalls.rs`).
  actions.ts `tickBrokerCalls`:
  - the gate (`FIRST_CALL_M`);
  - the odds: book, cycle (`cycleHot`), credit, purchasing power (`locAvailable`, the book's equity), record
    (`closeOdds`), one draw either way;
  - the broker's file: the class held most, in the broker's order. The first pool is the deeds of firms you know
    plus holders you have closed with (`relOf`, `isCold`); the second is the town. Skipped: open conversations
    (`approachLive`), listings, and values outside the book's band (`netWorthLike`, `dollarLevel`);
  - the whisper:
    - a firm's own ask (`rivalAsk`, under stress or not);
    - a register holder's floor and room, on its own stamped paper (`holderView`, `holderFloor`, `OWNER_ROOM`);
    - a lender's or anyone else's motivated discount (`cycleDown`, the idle desk);
  - the cap; the yield test (value.ts `worthTheCall`, also proved alone by `worthCallAll`); the news.
  TRAP: `bbls` is sim.ts's list. The replay passes the table's keys, which are the list's order until a split
  appends a lot whose BBL reads as an array index (the table puts it in numeric order, the list at the end).
  The wiring must pass the month's list.
  TRAP: TS writes `stampApproach(...)`'s returned record. Rust `stamp_approach` stamps the record already in
  `s.approaches`, so the port writes the bare record first and then stamps it. A record that was there and not
  live is overwritten, then deleted if the call is not made, as in TS.
- **The month's close** (the inline body of sim.ts `tickMonthSteps` after `tickTalks`; `engine-rs/src/month/monthclose.rs`),
  one piece per PR, each lifted into a named TS function first (no rule or number changed):
  - The 1031 clock (step `closeExchanges`; actions.ts `exchangeTaxAtRisk`). 126 replays match; counters
    reached tax due and none, part and nothing replaced, a sale named, unnamed and blank, windows kept.
    TRAP: the close's news is a plain `unshift` (no cap at 120, unlike `pushNews`).
  - The firm's own month (step `chargeFirmMonth`): the overhead (sim.ts `firmOverheadMonthly`, on last
    month's GAV or, with none stamped, value.ts `portfolioMark`'s GAV, here `portfolio_gav`), the July notice
    of a capital plan unfunded, the overdraft's interest and the deposit's (firmbills.rs
    `cash_interest_monthly`). 126 replays match; counters reached a spectator, the book marked afresh with
    0, 1 and 4 deeds, July with one and several plans cut, a sandbox overdrawn, interest earned and not.
  - Stale off-market asks (step `expireApproaches`; acquire.ts `approachLive`, leasing.ts `conveyedValue`).
    126 replays match; asks lapsed on the record's life and on the window, refusals and empty asks kept,
    a lot gone, asks withdrawn on price and kept.
  - January (step `yearEndTax`): value.ts `cityLoanScale`, the roll on the firm's deeds (`assessedValue` on a
    revaluation, a leased fee at its appraisal), depreciation (holdertax.rs), the deed's income through every
    vehicle (the fund's, co-owned, syndicated, a JV), the firm's deductions, books.ts `closePnlDepreciation` and
    tax.ts `settleIncomeTax`. 126 replays match; counters reached a revaluation, each vehicle, mezz, a capped
    depreciation, a facility and a line, tax due with and without a carried loss, and loss years banked.
    The branch "tax due, nothing sheltered, more than $1K still banked" cannot be reached (sheltering under
    $1K means income under $1,250, whose tax is under $1K).
    TRAP: the roll is written before the deed's income is read; the income's tax line reads it.
    FIXED on the way: credit.rs `owned_holding_noi_yr_from_rec` read a lot with no job on it as 0; TS
    `holdingNOIYr` gives it `lotStatementYr`'s car park less the carry. Every reader of the deed's income
    (covenant NOI, the line, the leasing month) now matches TS on a held lot.
  - The player's syndicates (steps `settleSyndications`, `reviewSyndications`; `engine-rs/src/month/syndicate.rs`):
    waterfall.ts (`accrueMonth`, `contribute`, `distribute`, `settlePeriod`, `seriesIrr`, `lpCapShare`) and
    syndicate.ts (`settleSyndications` as the month runs it, `chargeDealFee`, `closeSyndication` without a
    recap, `reviewSyndications`). 252 replays match; counters reached payouts, calls (with room and without),
    the asset-management fee, deals closing at a gain and a loss with and without an IRR, sourced and
    unsourced networks, and each of the four flags (and one already raised).
  - The quarter's read of the record (step `updateReputation`, run as the month runs it on standing.ts
    `recordMarks`; `engine-rs/src/month/reputation.rs`): `returnsToDate`, `recordMarks`, reputation.ts
    `playerEvidence`, `scoreOf` (with misconduct), `floorBand`, `rankBand`, `rankStreet`, `reputationNow`,
    `updateReputation`; the rivals' record is room.rs's `rival_evidence`. 126 replays match; counters reached
    every kind of exit (own money and syndicated, at a gain and a loss, forced, misconduct, no money in),
    held marks (and one inside the appraisal's noise), recaps sold over the buyout, funds wound up at a gain
    and a loss, credit events inside an exit and not, deeds with their own ledger (pooled, too new, recourse,
    a JV, old enough for an IRR), the firm's growth, and a band held, pending, rising and falling.
  - The month's mark (step `markMonth`, lifted into sim.ts: value.ts `portfolioMark` with `collateralAsIs`,
    fund.ts `gpInterestInFund` and waterfall.ts `sponsorPosition`), books.ts `stampPnlMonth`, and the quiet
    desk and the century (step `quietDeskAndCentury`, lifted). 378 replays match; counters reached deeds in
    the fund, co-owned, syndicated, a JV's and the firm's own, a fund's NAV positive and nothing, notes not
    performing on a building and a lot (an obligor gone), stale and fresh letters, inbound asks, a
    negotiation, and the century passed.
  - The deeds that left (step `closeDeedsMonth`, lifted: the news cap, actions.ts `transferGroundLeaseOffBook`,
    an assembled site's lots, workout files, types.ts `sweepDeedLedgers`). 252 replays match; counters reached
    leased fees gone and held (the city's leases opened and not), lots left behind with deposits and without
    (in the fund and not), and files with a loan, a mezz and nothing.
  - `reconcileContracts` and `strikeExpectedTenders` were ported twice, here and in tenders.rs (above); the
    tenders.rs ports are kept and this session's copies removed, so each has one Rust port.
  - The month's dry powder (step `recordDryPowder`; rivals.ts `recordDryPowder` on room.rs `deployable`, the
    position a fresh month reads). 126 replays match; counters reached builders left out, firms with money to
    put out, and an empty street (0).
  - The milestones (step `checkMilestones`; sim.ts `MILESTONES`, exported for the replay). The Rust arm reads
    the month's net worth off `portfolioMark` (nothing between `markMonth` and the milestones moves the mark).
    126 replays match; every one of the 22 rungs was passed in them, and a sandbox scored nothing.
  - The year's mark (step `stampYearMark`; standing.ts `streetStanding` on mark.rs `mark_rival`, firmCapital.ts
    `firmCapital`'s tier). The arm reads the month's net worth as `checkMilestones` does. 126 replays match;
    counters reached the opening mark, Decembers at tiers 0 to 3 with a firm above and none, a year already
    marked, and the record past 240.
  - December's balance sheet (step `maybeStampYearEndBalance`; books.ts `captureBalanceSnapshot` on
    `buildBalanceSheet`'s arithmetic, credit.rs `line_sizing` for the line's limit). 126 replays match;
    counters reached every class (buildings, lots, leased fees; syndicated and co-owned), fund deeds and jobs,
    notes not performing, this year's sheet replaced and the history trimmed at 120.
  - The liquidity notice (step `liquidityNotice`, lifted from tickMonthSteps with the insolvency clock,
    `insolvencyMonth`, whose port waits on the loans and sales sessions' exit helpers). 126 replays match;
    counters reached each test (empty floors, money thin, the sixth month) and the notice in thousands. Not
    reached: the notice in millions (a book with ~3M sf empty carries a line far over 35% of it).
  - The player's fund raise (step `tickFundRaise`; `engine-rs/src/month/fundraise.rs`): fund.ts `tickFundRaise`,
    `closeFundRaise`, `fundSizeNow`; rivals.ts `firmEntryPitch` (pub(super), for the corporate session too) and
    `livingRivals`; syndicate.ts `ffAvailable`; reputation.ts `playerTerms`' band and `scaleMult`, on
    investors.rs. `firmEntryPitch` and `ffAvailable` are also proved alone (reader `entryPitchAll`, 104
    different answers). 126 replays match; counters reached a raise shelved, too young, behind a live fund,
    off the road without a fund (with a last fund and without), without the co-invest in cash, closed full and
    short (a first fund and a successor), and commitments from the network and each of the four pools.
    FIXED on the way: investors.rs `open_sources` struck the year's investor pool even when the band opens no
    investor type; TypeScript strikes it only through `poolLeft`, so a low band left no pool on the state.
  - The insolvency clock (step `insolvencyMonth`; `engine-rs/src/month/insolvency.rs`), lifted verbatim from
    tickMonthSteps: the months underwater, the seizure (the most valuable seizable deed, the firm's own before a
    syndicate's: its liens and break fees, the facility's release, the forced sale at the courthouse or to the
    deal's investors, the tax, recourse holes charged to the firm and the rest written off by the lenders, the
    exit, the deed's deposits, ground lease and condition, the news), the receiver taking a job in the ground
    (winddown.rs `receiver_takes_job`, its result now carrying what the news reads), and game over. With
    rivals.ts `conveyForeclosed` (no other port existed): a firm that wins the auction or can close buys it
    (buying.rs `rival_buys`, closing.rs `rivals_who_can_close` ordered by `firm_limit`), else the receiver lists
    it (holderbooks.rs `reo_reserve`). 126 replays match; counters reached the clock at each month, two years
    underwater, a sandbox, seizures of the firm's own and a syndicate's deed, credit bids and auctions won (a
    firm buying), shortfalls on senior and mezz, recourse and not, the facility's release, tax on a gain, deeds
    on file taken when nothing else was left, the receiver short and in surplus, and nothing left.
    Not reached: the line or the fund still able to pay after the shortfall draw (it has just drawn them), and
    a leased fee among the deeds seized (its transfer is `closeDeedsMonth`'s, proved there).
    TRAP: a NaN reserve on the receiver's listing is a key TypeScript keeps (JSON null); build the listing's
    numbers on the struct, not through `serde_json::json!`, which drops it.
  - Deal-by-deal raises (step `tickRaises`; `engine-rs/src/month/raise.rs`): raise.ts `tickRaises`, `closeRaise`;
    investors.ts `circleMonth`, `commitHazard`, `circleNoise`, `relationshipFactor`, `streetPercentile` (on
    reputation.rs `street_place`). 126 replays match; counters reached raises dropped (a job in the ground, a lot
    sold), filed and not for each use, commitments from the network and each pool, investors who lost with the
    sponsor (0.3) and made money (1.5), and raises failing short of half their target.
    STUBS (named `todo!`): a raise that reaches half its target breaks ground through dev.ts `startDevelopment`
    (this session ports it next, in startdev.rs), and a custom mixed scheme's mix through proforma.ts
    `normalizeMix` (dev/city's devplan.rs `normalize_mix`, #1294). The replays keep every raise short of half.
  - All of the above run inside real months under rs-shadow and rs-drive (13 months on seed 550991, and 3 on
    both seeds): identical to TypeScript.
- **What a sale of yours nets** (reader `saleProceedsAll`; `engine-rs/src/month/sale.rs`). The seller's side
  of the closing table, the first piece of the player's sale (acceptSaleOffer is next):
  - actions.ts `saleProceedsToSeller`, `sellerCashAtClose`, `saleTaxQuote`, `saleFeeRate`, `quietFeeRate`,
    `saleGains`, `sponsorsSaleTax`, `saleClosesIntoExchange`, `shortSaleRelief`;
  - vehicles.ts `vehicleOf`, `partnerShare`, `taxShare`, `routeProceeds`, `consentFor` (its exchange rule),
    `exchangeMinPrice`, `purseOf`;
  - waterfall.ts `lpCapShare`, `distribute`, `settlePeriod`, `investorsTakeOfExit`;
  - debt.ts `stackPayoff`; facility.ts `allocatedAmount`, `releaseCost`; types.ts `nextJulyAfter`.
  The reader asks each of your deeds at three prices. The PREP adds fund and co-owned deeds, JV partners,
  syndicates (one hurdle or three, money pending either way), kickers, prepayment, workouts (the lender takes a
  short sale or refuses it), recourse, the facility, marketed and quiet sales, and a town with no firm to sell
  to. Every branch is reached, counted only inside the replays (`globalThis.__R` around the TypeScript call,
  in a throwaway copy of the harness). actions.ts now exports `SALE_FRICTION` for rs-tables (no behaviour
  change).
- **A deed leaving the book** (step `deedExitAll`; `engine-rs/src/month/deedexit.rs`). These are the helpers
  every exit shares, all `pub(super)`: the player's sale, a receiver's sale and a fund's wind-down call them.
  - types.ts `closeDeedLedger` (the ledger read into the exit record once trusted) and `poolDeedLedger`;
  - leasing.ts `settleDeedPayablesAtExit` (the brokers paid at the table, or accrued to the closed deed through
    `accrueToDeed`);
  - value.ts `leaveDeedCond`;
  - leasing.ts `depositsOn`.

  The step runs these on each of your deeds in turn: every third deed's ledger pooled first, then the payables,
  then the exit record. Every branch is reached.

  The sale's own close is also in `sale.rs`, written and not yet proved: actions.ts `openExchange`,
  `applyExchangeReplacement` and `exchangeTaxAtRisk`, credit.ts `monthlyDebtService` and `sweepLocIdleCash`,
  streetLoans.ts `noteRegisterBuy`. acceptSaleOffer's replay will prove them; it waits for the firms session's
  `rivalBuys` and `recordComp`.

  TRAP: TS passes the holding as it stood before the sale's clone into `settleDeedPayablesAtExit`. The Rust
  `partner_funds` reads the deed in the state. It is the same deed at that point in the close (it leaves the
  book afterwards); a caller that removes the holding first must move this call before the removal.
- **What a firm reads when it answers a seller** (reader `firmReadsAll`; `engine-rs/src/month/firmdeals.rs`). The
  pieces the player's sale (tickSales, quietOffer, firmAnswer) and the tape's talks share:
  - firmDeals.ts `chaseHorizon`, `chaseEnds`, `classHazards`/`classHazard`, `limitToday`, `walkToday` (its
    `chequeView` and propmarket.ts `affordable` on it), `firmW`, `forgoneOf`;
  - rivals.ts `marketAppetite`;
  - acquire.ts `concessionRead` with credibility.ts `credibilityKSums`.
  The reader asks the first six living firms about every 4th listing and every 3rd of your deeds. The PREP gives
  dry-powder records (rising, falling, all zero), sellers' concessions on record or not, pursuits let go this
  month, last month or long ago, closed-end funds near or past the end of investing, a builder firm held to no
  deal count, and a deed at no price. Every branch is reached.
  TRAP: TS planValues builds a building's deal view itself when it is handed none, at the market's appraisal
  (value.ts marketAppraisal, no grade). The Rust `firm_limit` reads the view it is given, so callers build it
  first with `firmdeals::default_view`, which needs the state mutably (the player's own deed is its year's
  appraisal). planning.rs `market_appraisal` now takes an optional grade (None is TS's undefined) and is
  `pub(super)`; `tickPlanning` was replayed again and is unchanged.
  TRAP: walkToday's view is the firm's read as an outsider only when the caller runs inside value.ts
  `asOutsider` (actions.ts walkAwayToday). The Rust takes it as a flag (`outside`).
- **The holdout** (reader `holdoutAll`; `engine-rs/src/month/sales.rs`, the first of tickSales). These read
  the lot adjacency (`state::ADJACENCY`, loaded once by `adjacency_load`):
  - actions.ts `holdoutAssembler`: the living assembler, its plans assemble or redevelop, not under stress, not
    already turned down, owning a lot next to your deed, with the largest assemblage gain (ties by id);
  - `assemblageGain`: the block with your deed in it, cleared, on its own plans, less the demolition
    (proforma.ts `wreckCost`), less its number as owner on each lot it holds there.

  The reader asks every deed of yours, then every living firm's gain where it owns a lot next door. The PREP puts
  neighbouring lots in firms' books, sets their plans, and adds stress, turn-downs and dirt priced up or down.
  Every branch is reached.
  TRAP: each held lot's view is built first (`firmdeals::default_view`), as TS planValues builds it when handed
  none.
- **A firm's quiet sales** (step `quietSalesAll`, reader `firmMoveAll`; `engine-rs/src/month/quiet.rs`, all for
  tickRivals). These are:
  - firmDeals.ts `openQuiet`: a forced seller rings its top bidder privately, on the one rulebook (the buyer's
    `firmBook` and `firmMove`, its `readOpening` and `finalOffer`, against negotiation.ts `sellerAnswer`). An
    accept closes through buying.rs `rival_buys`; a counter opens the talk in `s.negs`;
  - rivals.ts `quietTalkBbls`, `quietSoldNews` (with `stakeIn`), `sellerEvent` (the planned hold up, or the
    building delivered and let, read through dealView's letting gap) and `listVoluntary` (on the seller's clock).

  rivals.ts exports `quietTalkBbls` and `listVoluntary`. acquire.ts adds `PSA_DEPOSIT_PCT`, because auction.ts also
  exports a `DEPOSIT_PCT` and the bundle keeps neither. No behaviour changed.

  The step gives each of the first six living firms one quiet try with the next firm as buyer, at numbers it
  can pay or not and under or over the ask. The reader runs `firmMove` on a grid: with and without the seller's
  word, a standing bid, a rival in the room, at and past the deadline. Every branch is reached but one, which
  cannot fire: openQuiet's fall-through when the buyer's first move is a walk or a zero price. openQuiet never
  asks with a pursuit, and once the walk-away is at least a price tick, the opening on a read above it is the
  walk-away itself.

- **The quiet listing's offer** (reader `quietOfferAll`; `sales.rs` `quiet_offer`, `own_read_on_listing`,
  `opening_on_listing`). This is actions.ts `quietOffer`: each firm in the room answers your ask on its own line
  (negotiation.ts `buyerAnswer` on its read of your floor). The best answer from a firm whose number you have not
  let go is the offer. Two firms that both take the ask push it to the cover's number, never past the leader's
  walk-away. actions.ts now exports `quietOffer` for the replay (no behaviour change).
  Until roomForYourSale is ported (it needs `rival_can_close`, from the firms session), the reader hands it a
  room of the first five living firms with walk-aways around the deed's basis. The PREP gives asks under, at and
  over what the room pays, firms' first months on the listing, numbers you let go, concessions on your record,
  and closed-end funds. Every branch is reached: accept, counter, walk; both take the ask; no cover; a number
  already let go; nobody.

- **A half-built job taken over with its site** (reader `takeoverAll`; `takeover.rs`). These are more of
  executePurchase's pieces:
  - dev.ts `takeoverEquityNeed` and `takeoverDevelopment`;
  - contractors.ts `takeoverPrice`, and `signContract` for your job (`sign_contract_player`, with its cause in
    the ledger and its news);
  - citygov.ts `abatementAtStart`; dev.ts `saidAt` with no study;
  - the records a closing leaves: owners.ts `credit` (`credit_holder`) and rivals.ts `tie`.

  contractors.rs `hard_share` and `load_of` are now `pub(super)`. Every reachable branch is counted.
  - TRAP: the takeover plans with `{ vested: true, shell: true }`. `vested` skips planDevelopment's zoneUseBar,
    and devplan.rs `plan_development` reads no use bar at all, so the vesting has nothing to skip there. If
    devplan.rs ever adds the bar, `Ask` needs a `vested` flag.
  - TRAP: `s.cityJobs = (s.cityJobs ?? []).filter(...)` creates the list when it is absent, and Rust must too.
  - Unreachable: takeoverPrice with a tender quote but no index (a quote needs the contractors' book, which
    carries the index), and signContract with a bid but no book (the bid comes from the same book).

- **Your month as a seller** (step `tickSales`, reader `unsolicitedAll`; `sales.rs` `tick_sales`,
  `room_for_your_sale`, `walk_away_today`, `unsolicited_bidder`, `run_call_for_offers`, `rank_bids`,
  `accept_sale_offer`, `decline_sale_offer`, `apply_sale_instructions`). This is actions.ts `tickSales` with what
  it calls:
  - The holdout rings first, then the unsolicited caller (one a month, across the book).
  - A campaign takes pre-emptive and early bids, then the bids due on its date; stale bids are dropped.
  - Offers lapse. A quiet listing's room meets the standing offer, a late bidder can top an offer, and a leased
    fee draws a lone caller.
  - Then the broker acts on standing instructions and closes signed contracts (acceptSaleOffer: the waterfall,
    short sales, the fund's purse, the facility release, the 1031, merged lots, the ground lease, the buyer's
    closing).

  `accept_sale_offer` is `pub(super)` and works in place; on an error the state is restored as it was. actions.ts
  now exports `unsolicitedBidder` for the reader (no behaviour change). The PREP builds on the closing's books
  and the holdout's street. It adds:
  - a quiet phone (nothing listed, the firms' year clear, an assembler around one deed, a deed marked at nothing);
  - a lone land campaign at no price;
  - signed contracts under the loan: short sales in workout, a fund deed, the seller covering from thin cash;
  - an instruction close into a shortfall, merged lots, a full exit record, a facility of one deed, lowball
    offers from the flush firm.

  Every reachable branch is counted (98 replays at --fuzz 6, plus unsolicitedAll for each caller's reason).
  - TRAP: `roomForYourSale` runs the round with `tape: true`, so it spends and records the firms' looks
    (`Rival.looks`). Pass the looks to `bid_round` / `land_bid_round` and write them back; with `None`, every
    replay differs in `rivals[].looks`.
  - TRAP: `walkAwayToday` is `asOutsider` (value.ts: a global counter while it runs, which hides your leases
    from the street's view). Rust mirrors it with a thread-local in `dealview.rs`, `as_outsider`, which
    `hidden_from_street` reads.
  - TRAP: a standing offer or live bid is a deal in the firm's hands (rivals.ts `teamLoad`), so a book of
    offers fills every team, and nobody can take a call. A new game's firms also took their deeds within the
    year, so their deal count is spent. Coverage needs `r.deals = []`.
  - TRAP (firms' `room.rs`): its `owned_holding_value` stops with "not ported: liveHoldingValue" on a deed whose
    appraisal is from an earlier year (January, before the year's appraisal). The PREP keeps deeds on this
    year's appraisal or at cost; `credit.rs` has the full `live_holding_value`.
  - Unreachable: the early call's "no bid above nothing". A bid at or under zero needs the ask at zero, where
    every firm's walk reaches the ask, so the call goes pre-emptive instead. Also unreachable from tickSales:
    acceptSaleOffer's "no live offer" and "lapsed" refusals, and the instruction pass's lapsed offer (the
    month lapses those first).

- **The pieces your purchase reads** (reader `buyPiecesAll`; `buy.rs`). These are what actions.ts
  `executePurchase` reads around the closing, ported ahead of it:
  - actions.ts `incomingDeposits` and `conveyedGrade` (the paper a deed conveys with);
  - fund.ts `fundSplitOf`, `fundEntitlement`, `splitCheques` and `recordAllocation`;
  - broker.ts `creditBrokerFee` (listings.rs `rel_for` is now `pub(super)`);
  - firm.ts `firmName` and `describeFirm`, with `headlineEpithet`;
  - investors.ts `heldByRaises`;
  - debt.ts `playerRate` (balloon.rs `player_offers`, then quote.rs `matched_rate`) and `allInCostPct` (on the
    table `PRODUCT_POINTS`).

  actions.ts now exports `incomingDeposits` for the replay (no behaviour change). All 28 branches are counted.
  - TRAP: a fund split of NaN cannot reach either side: JSON writes it as null, so the TS state keeps a
    `fundSplit: null` key that the typed state drops. `Number.isFinite` in fundSplitOf is a guard against a
    state the game cannot hold, and the PREP does not set it.
  - actions.ts `buyQuote` (`buy_quote`, reader `buyQuoteAll`), on loans' `PlayerQuote`. The reader asks every desk
    and all cash, on the first eight listings, three of your deeds and a deed the table does not know, at full
    and half leverage and at 25 times the price, with a sponsor worth a little or under water. Every reachable
    branch is counted, every bind among them. The table `MIN_ACQ_LOAN` is new.
  - TRAP: the plan's stabilised view of a lot (loans' balloon.rs `stab_view_for`, now `pub(super)`) reads value.rs
    `noi_yr`, which gave 0 on a lot until #1339 gave it the lot branch value.ts `noiYr` has.
  - Unreachable: a quote that lends without a stated LTV (`dress` sets it on every path that lends).
  - Next: `executePurchase` itself, `pub(super)` for the corporate session.

- **A lot's income in value.rs `noi_yr`** (`value.rs` `lot_statement_noi`, `lot_statement_noi_at`). value.ts `noiYr`
  on a lot (land, or no building) is the lot's statement (`lotStatementYr`): its car park less its carry. value.rs
  `noi_yr` read the lot's uses, found none, and gave 0. Each caller that could see a lot guarded it with one of
  three copies of the statement: dealview.rs `lot_statement_noi_yr`, holding.rs `lot_statement_noi` and mark.rs
  `lot_noi_yr`. Loans' balloon.rs `stab_view_for` had no guard. Now `noi_yr` takes the lot branch first, as TS does,
  and the three copies are one, value.rs `lot_statement_noi_at` (with the site flag and a land price in hand), plus
  `lot_statement_noi` on this month's market.
  - TRAP: a value.rs helper that mirrors a TS one must take every branch the TS one does, including the lot branch
    its callers usually guard. A caller that forgets the guard gets 0, not an error.

- **The balloons that land** (step `tickMaturities`, a mover; `maturities.rs`, `firmops.rs`). rivals.ts
  `tickMaturities` for each living firm, after its money and office as tickRivals runs them. Each loan comes
  due on its own date and is worked down the ladder: renewed (with cash taken out where the spread pays the
  table), paid from cash, moved to the line, extended by its desk, paid by a capital call, sold with equity
  in it (`listUnderDuress`, rung to you or listed at the room's bid), short-sold (`listShortSale`), or handed
  back (`deedInLieu`).
  - `maturities.rs` also ports propmarket.ts `foreclosureSale` and `courthouseBid`, and debt.ts
    `streetRefiProceeds` with its `binding`. quote.rs `street_quote_why` returns the test that sized a
    quote; `street_quote` is unchanged.
  - `firmops.rs` holds the small writers the firms' month shares: rivalLedger.ts `tagLedger`,
    `tagRivalDeed`, `takeRivalLedger`, `closeRivalLedger`; types.ts `ledgerResult`; firmLog.ts `logFirm`
    with its deed and price; rivals.ts `noteRealised`, `noteLost`, `forgetDeed`, `orphanCityJob`,
    `setExtended`, `clearExtended`, `reoTerm`; history.ts `recordPropertyEvent`; supply.ts
    `stallSupplyProject`; firmDeals.ts `onSellerClock`; lenders.ts `lenderPressure`.
  - rivals.ts exports `tickMaturities` for the harness. Nothing else changes.
  - A duress listing discloses the deed's roll as genRentRoll copies it: the street's tenants placed on the
    stack (plates.ts `assignTenantFloors`). The first replay found the floors missing.
  - Not reached from here: `deedInLieu`'s squeeze (no deed named: the weakest, or a foreclosure with a
    surplus) and `listShortSale` over the whole book. Both port with the stress path.
  - The PREP brings balloons due and past, paper extended and held for a sale, loans over what the desks
    write, dry and flush accounts, uncalled commitments, mandates that lever up, deeds already listed.
  - 56 replays match on two seeds over six months (28 s). Four months of both seeds reach every rung: 4 capital
    calls, 5 extensions, 12 duress listings, an off-market ring, 4 short sales and dozens of hand-backs.
  - TRAP for the month: the step builds the land market and the lots' snapshot once per firm (`Town`).
    TypeScript reads the land through `LAND_CTX` and the conveyed value through `withConveyedMemo`. Both
    are pure, so a whole-month port may hold one `Town` for the firms' turn.

- **The firm's payout after its balloons** (step `rivalPayout`, a mover; `payout.rs`). rivals.ts
  `rivalPayoutMonth` covers three things: an empty book's debt settled (`settleEmptyBook`), the LPs'
  annual review of a fund's pace (`lpWouldEndPace`), and the surplus. The surplus is paid down to the
  leverage target, then paid out as the firm's money sends it: a REIT's 90%, open-end, pension and
  syndicator income, a closed-end fund after its period. It returns the book's leverage after the payout.
  - The block was pulled out of tickRivals into `rivalPayoutMonth` as it was. `tools/perf-identical.mjs`
    hashes 13 states of seed 550991 identical before and after.
  - The step runs each living firm's money, office, balloons and `pruneExtensions` first, as tickRivals
    does. bidder.rs `lp_would_end_pace` is now public.
  - The PREP brings quarter ends, funds at their LPs' review ahead of and behind pace, every kind of
    money, surpluses over the leverage target, empty books still owing, and recent distributions.
  - 56 replays match on two seeds over six months (31 s). Three months of one seed's copies cover 26
    payouts, 32 paydowns and 2 investment periods ended by the LPs.

- **A firm in arrears** (step `rivalStress`, a mover; `stress.rs`). rivals.ts `rivalStressMonth`, the end
  of a firm's month. An overdrawn account draws the line, and the month's payments are marked. Then the
  arrears clock, a capital call, a sale to raise cash (`marketAssetToRaise`) or a short sale over the
  whole book, the keys handed back (`deedInLieu`'s squeeze, a foreclosure with a surplus included), and
  the failure (`chargeSponsorFailure`: the creditors paid from the forced sales and the account, recourse
  pro rata, each desk charged its share). An empty book's clock runs, and a vehicle at its end winds up
  (`vehicleOver`).
  - Pulled out of tickRivals into `rivalStressMonth` as it was. With `rivalPayoutMonth`,
    `tools/perf-identical.mjs` hashes 13 states of seeds 550991 and 12007 identical before and after.
  - firmend.rs `Month` now carries the month's service by row and each deed's mark, for `markPayments`.
  - The PREP puts firms behind at the months the clock lists, hands back and fails. It covers overdrafts
    small and large, callable money, lines drawn, jobs carrying debt, and empty books on a spent vehicle
    or a year idle.
  - Three months of one seed's copies cover 12 failures, 8 wind-ups, 4 hand-backs, 12 duress or short
    listings, and 64 firms caught up.

- **A failed firm's month** (step `deadFirms`, a mover; `deadfirm.rs`). rivals.ts `deadFirmMonth`:
  firmRecord.ts `deadRecordMonth`, the epilogue, `settleEstate` (lenders.ts `creditLenderRecovery`, ported
  locally because lenders.rs is another session's file), and the receiver's releases. Each desk sells its
  share of the book over its REO window, the dearest to carry first.
  - Pulled out of tickRivals into `deadFirmMonth` as it was (perf-identical, as above).
  - A listing's numbers are set after the listing is built, so a NaN stays JSON's null as in TypeScript.
    `json!` drops them.
  - TRAP (sorting): `(a, b) => a.y - b.y || (a.bbl < b.bbl ? -1 : 1)` is not a consistent comparator
    when a yield is NaN (a deed with NaN income on a jittered town). The order then depends on V8's
    algorithm. `firmops::js_sort_by` is V8's sort for arrays under 64 (one counted run, then binary
    insertion) and, since 2026-12-15, V8's whole TimSort from 64 up (below). A replay found it (seed 550991,
    month 4, fuzz 1).
  - TRAP (sorting, 64 and up; 2026-12-15): js_sort_by used to be a stable sort from 64 elements, exact only for a
    consistent comparator. ownership.ts allOwners sorts its 246 owners by `b.sheet.assets - a.sheet.assets`, and on
    seed 550991's jittered month 0 (fuzz 1) thirty firms and most families mark NaN (in both languages, identically):
    V8 put r32 at place 30, Rust r30, which read as "r30 marks differently". It never did: every firm's markRival is
    identical (rivalEquity now replayed over every living firm, not the first four). js_sort_by now runs V8 12.4's
    TimSort line for line (array-sort.tq: minrun, CountAndMakeRun, binary insertion, MergeCollapse and
    MergeForceCollapse, MergeAt's gallops, MergeLow/MergeHigh with minGallop) on the indices and applies the order.
    Checked against V8 on 3000 arrays of 64 to 5000 (ties, NaN shares 0 to 60%, runs up and down; `a - b`, `b - a`
    and an `||` tie-break): all identical; the old stable sort differs on them. A consistent comparator orders as
    before, so no proved step moves.

- **A firm's asset management** (step `assetManagement`, a mover; `assetmgmt.rs`). rivals.ts
  `tickAssetManagement`, the first thing a living firm does in its month:
  - its book's occupancy against the market's (value.ts `occupancy` with the street's rolls taken out
    and put back);
  - its asset managers' reach (`leaseW`);
  - a listing exclusive on space that has sat (leasing.ts `exclusivePays`, `exclusiveGainM`);
  - the largest tenant lost this month (history.ts `noteTenantMove`, the news);
  - the capital plan's cheque on the line where the account is short (`lineDrawFor`), and the
    plant's wear;
  - finished repositionings, and each repositioned deed's grade.
  The capex goes through the OPEX side channel. The step returns each firm's take, and the replay
  compares it.
  - rivals.ts exports `tickAssetManagement` for the harness. Nothing else changes.
  - Wiring for the month in Rust: `rivalbook::rival_money` still passes 0 capex and leasing. It must
    take the firm's `take_rival_opex` once asset management and the street's month run before it.
  - FINDING (TypeScript, kept exactly, not fixed): `exclusivePays` is never true on the street.
    `exclusiveGainM` peaks under one month of letting (0.87-0.95 at age 0, about 0 from age 12). The
    fee it must beat is (6% - 4%) of the term: 1.44 months on industrial, 1.68 on retail, 1.92 on
    office. So a street roll never takes a listing exclusive, and `roll.broker` is only ever cleared.
    LEASING_BROKER_PLAN.md is the place to decide whether that is the intent.

- **One negotiation rulebook** (reader `negotiationAll`; `negotiation.rs`). negotiation.ts, the pure
  rules every sale is struck by. None of it reads the state:
  - the price tick, the seller's walk-away, target and line (`askAt`), and its answer to the standing
    bids (`sellerAnswer`, `bidEV`);
  - an owner's answer (`ownerAnswer`) and the deadline round (`deadlineRound`);
  - the seller's line as a buyer reads it (`readLine`, `lineAt`, `waitOnLine`);
  - the buyer's line (`bidAt`), the room still there (`roomStill`, `keptFor`), its answer (`buyerAnswer`)
    and the posted opening (`postedOpening`).
  `tapeHazard` was already in holderfloor.rs.
  - The reader builds inputs from every listing and its first four living firms. They cover counters,
    seller lines, deposits and failure odds, owners' own floors, asks and named prices, finalists
    dropped, open-ended deadlines, buyers at, before and past their horizon, rivals in the room, the
    seller's read with and without spread, and a pursuit elsewhere.
  - 32 replays match on two seeds over three months.
  - `deadlineRound`'s ranking uses `firmops::js_sort_by` (V8's order).

- **The street's read of a scheme** (step `streetReadAll`; `streetread.rs`; item 5's feasibility and
  city growth read it). rivals.ts `streetRead`: the best hurdle among the firms that would and could
  build a scheme, and who. It brings with it:
  - `firmHurdle`, `hurdleAt` and `outlookMult`;
  - `buildsWithoutBank`, `boxBuilds` and `canCarryAnother`;
  - devTeam.ts `hasFreeSlot`;
  - plans.ts `builderMargin` (firmplans.rs `margin_at` and `asset_rate` are now public);
  - dev.ts `equityStretch`. It keeps the market's usual construction leverage on the economy (`ltcNow`,
    `ltcUsual`, `ltcUsualM`) at its first read of a month, so this is a step, not a reader. It reads
    item 5's `devdesk.rs` desk table.
  - **devTeam.ts `devTeamOf` is ported** (room.rs `dev_team_of`, teamFor's sizing of a building firm
    with no team on file): its pace and cheque from its own jobs, the town's or the opening's, its money
    (positionOf's deployable) and its pencils. The "not ported" stop in room.rs is gone. A month-0 state
    reaches it: builders are first sized in tickCityGrowth (tickDevTeams).
  - The step reads 40 plans (every use, financed and not, with and without the outlook, the stretch
    read or handed in) on states whose PREP varies the builders' money, boxes, outlooks, stress, cash
    and team room, and the leverage memory.
  - 56 replays match on two seeds over six months. ticketAll and bidAll (which read the team's room)
    still match.

- **A deed changes hands** (step `deedTransfers`; `transfer.rs`). This is the closing path every
  purchase, claim and transfer settles through:
  - rivals.ts `transferDeed` (one deed, one owner: the holder paid at a price, or the ledger moved with
    no price), `firmSells` (the gains tax charged, `gainsTax`; the loan and the line retired; the deal
    investors' take; the ledger closed onto the record; an empty book settled, an estate paid, a
    builder's team re-sized), `noteDeal` and `takeJv`;
  - streetLoans.ts `noteRegisterBuy` and `ownerSells` (on streetloans.rs `owner_closes`);
  - devTeam.ts `sizeDevTeam` (room.rs `dev_team_sized`, which returns the whole team now).
  - The step moves deeds between living firms three ways (at a price, with no price, as a deal at no
    price), sells some to outsiders, and closes some register deeds.
  - The PREP adds the seller's situation, deeds the firms built, failed sellers, ledgers, missing
    deal logs and pending register buys.
  - 56 replays match on two seeds over six months.

- **The town's equity and a firm's deal investors** (reader `investorsAll`; `investors.rs`):
  - investors.ts `cityAttractiveness`, `rePremium`, `reAllocation`, the year's pool (`investorPool`),
    `poolLeft`, `openSources`, `pitchAppeal` and `commitDealPartners`;
  - reputation.ts `rivalScaleMult`;
  - rivals.ts `dealPartners`, `formJv`, `firmNetworkCap` and `firmFfLeft`.
  - The savers are ported too: households.ts `investableSurplus` and `commitSavings` are in
    households.rs (pub), and investors.ts `commitLocal` is in investors.rs.
    - A year's pool on a town with a register reads its savers, and a deal's local money leaves
      their accounts.
    - The reader now strikes pools afresh (the PREP deletes the pool in some states), signs a deal's
      investors on every fourth firm (rivals.ts `formJv`, now exported) and commits local money to a
      fund.
  - 56 replays match on two seeds over six months.

- **A firm takes the site and breaks ground** (rivals.ts `claimJob`, `poachForBuildToSuit`;
  dev.ts `projectedDevIrr`, rivals.ts `dealPitch`, waterfall.ts `lpNetIrr`) is ported in
  `month/claimjob.rs`, on item 5's `devplan::Plan` (there is no second DevPlan).
  - The replay is `claimJobAll`. A step can now take arguments: test/rs-step.mjs `ARGS[step]` reads
    them off the state, TypeScript gets the object, and Rust gets the JSON after the step's name and
    a `\u0002` (mod.rs `run_step_args`). Here the arguments are sites (register deeds, tape lots,
    firms' own lots), each with a scheme from TypeScript's `underwriteDevelopment` and a builder to
    claim it. Some sites are next to the player; some have a deposit paid.
  - The PREP gives firms money and empties the investors.
  - 56 replays match on two seeds over six months. They reach claims from a register owner, from a
    firm's book (firmSells) and from the tape, with and without the bank lending toward the site,
    and starts no balance sheet carries.
  - Not reached: a start held by the pool (no builder here takes partners: its sponsor share is 1),
    and a build-to-suit poaching a tenant (the replay's player has no let building).
  - A parity fix came with it: TypeScript's `tagLedger` dates a deed's `from` at its first "bought"
    cheque, and `firmops::tag_ledger` had not.
  - `cityjobs.rs` exposes `jv_fund`, `note_deployed` and `line_draw_for` as pub(super).

- **Whether a firm can close** (rivals.ts `rivalCanClose`, `hasPlanAt`, `closingFinance`,
  `closingFee`, `acquisitionLoan`, `closingCheque`, `rivalsWhoCanClose`) is ported in
  `month/closing.rs`, all pub for the sales and corporate ports.
  - The replay is the reader `canCloseAll`: ten deeds (the tape, the player's book, a spread of the
    city) at three prices, against every living firm, some of them bound by a contract.
  - 56 replays match.
  - A parity fix came with it: TypeScript's `noiAfterTaxYr` on a lot is its `noiYr`, with no tax
    taken off. `room::in_place_noi` called `dealview::noi_after_tax_yr`, which has no lot branch,
    and so took tax off a lot's income.
    - In a real game that turned a lot's 0 into a small negative, so a lot's loan was sized on land
      desks either way. A jittered negative tax rate made it positive, and the loan went to the
      income desks. That is how the replay found it.
    - `dealview::noi_after_tax_yr` (another session's file) still has no lot branch. Its other
      callers pass built deeds.

- **A firm's position** (rivals.ts `positionOf`, `readPosition`, `staffOf`, `execSellM`) is ported
  in `month/position.rs` and is pub (the loans session's tickPrivateBorrow reads it).
  - It covers the money, the balloons with their refinancing gaps, the deadlines, the book, the
    clocks, the team and the staff.
  - TypeScript's two memos (`windowPosition` and the month's) are pure, so Rust reads the position
    fresh each time.
  - The replay is the reader `positionAll`: every firm, every third one read with no parcel table.
    The PREP sets the heirs' and called-home clocks and leverage over the mandate's ceiling.
  - 56 replays match. Every deadline kind is reached except `invest_end`, which no state here
    carries (TypeScript reads none either).

- **What a sale writes** is ported, so every sale in the month can record itself.
  - `month/tape.rs` writes the cap and land tapes (propmarket.ts `printTrade`, `impliedCap`,
    `pushPrint`, `capSee`, `apprSee`, `gridAdd`, `closeYear`, `features`, `deedIdx`,
    `printLandTrade`, `impliedLandLevel`, `pushLandPrint`, `landX`; value.ts `noteApprCheck`,
    `rawMarketAppraisal` for deeds that are not yours).
  - `month/comps.rs` records the sale (comps.ts `recordComp`, `landEvidenceAdj`,
    `landEvidenceWeight`; acquire.ts `noteConcession`, `sellerKeyOf`).
  - Everything is pub for rivalBuys and the sales and survey steps. The tapes' reads stay in
    capread.rs and propmarket.rs (now pub(super)).
  - The land kernel has `land::land_read_full`, which returns LandRead's income and its texture.
    LandRead's `texture` is the seed, 0.30 of the texture.
  - The replay `recordCompAll` covers buildings and lots, at four prices and grades, with income and
    other plans, distress and off-market sales. A PREP dates the appraisers' open year back so a
    print closes it, and gives the forced-sale discount a measured weight.
  - 56 replays match. They reach cap prints, land prints and year closes.
  - TRAP: TypeScript's `features` reads `demandLinear(score) / 100`, which is not always
    `demandIdx` to the last bit.

- **A firm buys a deed** (rivals.ts `rivalBuys`) is ported in `month/buying.rs`, with
  `conveyedCondIdx`, `takeConveyedCond`, `sellerKey`, `adjoinsOwnDirt` (on state::ADJACENCY),
  `streetLoanCost`, dealReview.ts `noteUnderwriting` and plans.ts `underwrittenNoi1` (in firmplans.rs).
  - The replay `rivalBuysAll` covers listings, firms' deeds, register deeds and a spread of the city
    at three prices. Each has a living firm preferred in turn, or nobody where the deed has no job.
    It covers the signed and off-market cases and a receiver as payee. The PREP gives firms money.
  - 56 replays match. They reach purchases with and without a loan, three-in-a-month news, firms
    selling (firmSells) and register owners selling (ownerSells).
  - The stalled-frame route (no buyer preferred) is ported too, on dev/city's `orphans::frame_bid`.
    The replay `frameBuysAll` covers rivalBuys with nobody preferred on the city's single-use jobs,
    at three prices. 56 replays match, with purchases in 41.
  - The tickRivals body's first look is ported too: a deed you lost to this firm, offered to you
    before the tape (an approach, stamped, if worth the call). It waits on the tickRivals replay.
  - TRAP: `transferDeed`'s `deal` defaults to true.
- **planValues with no view** reads the building at its market appraisal (value.ts
  `marketAppraisal`, no grade), as TypeScript does. `firmplans::plan_values` returned nothing
  instead. The reader `planNoViewAll` (firmLimit with no view) matches 56 replays.
- **A lot's income**: value.ts `noiYr` on a lot is its statement (`lotStatementYr`: the car park
  less the carry), and `noiAfterTaxYr` takes no tax off it.
  - `dealview::noi_after_tax_yr` now has that branch (`lot_statement_noi_yr`), and
    `room::in_place_noi` reads it.
  - `value::noi_yr` (another session's file) still has no lot branch.
  - dealViewAll, canCloseAll, roomAll, markAll, sellerAll and recordCompAll still match.

- **The firms' month body** (rivals.ts `tickRivals`) is written in `month/rivalsmonth.rs` against
  named `todo!()` stubs. It is not replayed yet and no step runs it.
  - Written: the order of the month; the leverage cut (a quarter's end, over the ceiling: pay down,
    then the deeds cheapest to give up); the own-book review (a twelfth a month, a stamped review and
    a seller's event first); each sale's route (the quiet route for QUIET_CAPITAL, else a listing);
    `reviewSince`; `yearOnRecord`.
  - Stubbed, as their owners port them:
    - corporate: maybeNewFirm, maybeSuccessorFunds, maybeLandFund, tickForeignMoney;
    - dev/city: rescueOrphan, reviewOwnSites (orphanToTape is wired to orphans.rs);
    - loans: noteReserve (maturityWindow and ltvAim are wired to firmdebt.rs);
    - sales: quietTalkBbls, sellerEvent, openQuiet, quietSoldNews, listVoluntary;
    - this port: windDown, and the beaten deed offered to you.

- **A firm winds down** (rivals.ts `windDown`, `exitClock`, `stakeIn`) is ported in
  `month/firmwinddown.rs` and called by the tickRivals body. Each deed whose clock has run is
  handled one of three ways:
  - listed at the voluntary terms where there is room on the clock and the market beats keeping it
    to the deadline (sellerTerms keeping, at the forced sale's price);
  - listed or re-termed at the forced terms in time to close, a team's slots at a time;
  - with four or more due, offered as one package (portfoliosale.ts `listWindDownPackage`, the
    listings session's; a named todo past its own first test).
  - The replay `windDownAll`: every firm whose clock runs. Each first gets an empty package on the
    market, so the package route declines as it does for a firm with one up. The PREP starts the
    called-home and heirs' clocks. 56 replays match, with fund-life listings and their news.
  - `windDown` is now exported from rivals.ts (no other change).

- **The street assembles** (rivals.ts `tickRivalAssembly`; types.ts `foldDeedLedger`) is ported in
  `month/assembly.rs` and runs on state::ADJACENCY. A builder holding touching lots of dirt folds
  them into one site where the site is worth at least 98% of the lots apart.
  - The step `tickRivalAssembly`: the PREP moves the month to a quarter's first, and hands some
    builders two or three free touching lots and the cash. 56 replays match, with assemblies in 28.
  - TRAP: a declined fold restores `merged` as an empty table where there was none
    (`{ ...(s.merged ?? {}) }`).
  - recordDryPowder was already ported (monthclose.rs).

- **The desks call owners off the tape** (offmarket.ts `deskCalls`, `publicLeads`; actions.ts
  `ownerAnswersCall`, `ownerNumber`, `assemblagePressure`; propmarket.ts `anchoredAsk`,
  `sellerBasis`; value.ts `ownerAskPsf`) is ported in `month/deskcalls.rs`: the first half of
  firmDeals.ts `tickOffTape`.
  - The step `deskCallsAll` runs the month's calls, then each owner's answer on the "calls"
    stream. 56 replays match: 129 owners quote a number, 196 do not, 5 have no floor.
  - The lot index is the parcel table's keys in JS order (integer-like BBLs first), so each
    "reach" knock lands on the same deed in both engines.

- **The firms' month** (rivals.ts `tickRivals`, `month/rivalsmonth.rs`) is whole: corporate's firmentry.rs,
  dev/city's orphans.rs and ownsites.rs, loans' firmdebt.rs and sales' quiet.rs are called, and the step
  `tickRivals` replays it. 56 replays match. Its PREP puts some firms at the end of their arrears calendar or at
  a notice quarter, empties some (no deeds, loans, jobs or cash), and all but closes the entry test's raise, so
  the replays reach: 6 firms born, 27 failed (the desks take the relationship), 29 wound up (an empty office it
  could not pay for), 27 receiver listings, 100 voluntary and 88 maturity listings, 12 quiet talks opened. Not
  reached here: a quiet sale that closes at once between two firms (sales' step for openQuiet replays it).
  - noteReserve (`room::note_reserve`) writes each firm's reserve to `GameState.monthReserve` at the top of the
    month, as TS does (#1335, #1344), and reserveOf reads it for the rest of the month.
  - Still a todo: portfoliosale.ts listWindDownPackage (the listings session's), not reached by these replays.

- **The firm deals off the tape** (firmDeals.ts `tickOffTape`) are ported in `month/offtape.rs`, on deskcalls.rs:
  serviceApproach, serviceQuiet, openApproach, ownerRead, deedBids, playerCover, settle, closeApproach, closeQuiet,
  quietFallsThrough (with rivals.ts listForcedExit), toListingTalk, endTalk, postStanding, pruneFirmNegs,
  chequeView with equityNeed. sim.ts runs it, and tickRivalAssembly, through `viaRs`.
  - The step `tickOffTape`: 56 replays match. Its PREP puts some quiet talks at or past the seller's deadline
    and lists some deeds in an approach, so every branch is reached: talks opened, moved, closed, let go;
    quiet sales and quiet talks falling to the tape; approaches carried onto a listing.
  - TRAP: an owner's open-ended clock (`T`) is Infinity, which the state's JSON copy carries as null. Both
    engines run migrateNegs first, as tickTalks does (`talks::migrate_negs`).
  - TRAP: a listing built with `json!` loses a NaN reserve (null reads as absent). Set `ask` and `reserve`
    after (offtape.rs, quiet.rs list_voluntary).
  - `settle`, `Accept`, `standing`, `post_standing`, `end_talk`, `prune_firm_negs` and `equity_need` are the
    one copy loan month's reviewTape calls.

- **Fix (room.rs)**: a firm's cheque on a deed of yours under offer read `owned_holding_value`, which stopped
  the port where the deed's appraisal was from an earlier year (value.ts liveHoldingValue). It now reads
  credit.rs `live_holding_value`, on a copy of the state, since room.rs reads `&GameState`. bidAll's PREP gives a
  quarter of the deeds under offer last year's appraisal: 16 such deeds in its 56 replays, all matching.
- **Fix (dealview.rs)**: `stab_view_for` had no lot branch. TRAP: `value::noi_yr` has none either, but TS
  `noiYr` on a lot is `lotStatementYr(...).noi` (a car park less its carry). So a bridge desk (Cordage) sized a
  firm's land loan on no stabilised view in Rust: a smaller loan, and no contest noted (`s.loanCompete`). Found by
  tickOffTape's replay. `value::noi_yr` itself is unchanged (35 callers); any new caller on a lot must take the
  lot branch itself.
- tickRivals' body now calls dev/city's `orphans::rescue_orphan` and `ownsites::review_own_sites`.

- **Fix (firmops.rs)**: a second copy of supply.ts `stallSupplyProject` refreshed `econ.pipeline`; the TS one
  leaves the month's pipeline snapshot alone. An orphaned city job (rivals.ts orphanCityJob) then moved the
  pipeline in Rust only. The tickRivals replay found it on a jittered state; firmops now calls
  `cityjobs::stall_supply_project`, the one copy.

- **Fix (investors.rs)**: investors.ts `openSources` touches the year's pool (`poolLeft` strikes
  it) only for types of investor open to the sponsor's band. `open_sources` struck it every time,
  so a sponsor in a band no type would back made a pool appear in Rust only. It was found when
  claimJobAll's jitter moved.
- `devplan::Plan` has a Default (item 5), and claimjob.rs's `plan_of_json` fills the rest from it,
  so a new Plan field no longer breaks it.

- **Fix (room.rs, devTeamOf)**: devTeam.ts `sizeDevTeam(s, parcels, r)` reads the firm's money with
  the parcel table (its balloons' gaps, its line, the cheques it holds) when tickDevTeams,
  jobDelivered or a groundbreak sizes the team. `teamFor` and `firmSells` read it without the table.
  - `transfer::size_dev_team_with(s, i, Some(&town))` and `room::dev_team_sized_with` now read it
    with the table. `size_dev_team(s, i)` stays the no-table read.
  - The step `sizeDevTeamAll` sizes every other firm each way and matches 56 replays. dev/city
    found it.
  - TRAP: TS reads that position while a `sizing` guard blanks the firm's own team room. Calling
    `position_of` from `dev_team_of` recursed through `deal_room`; the deployable needs neither.

### Report before the firms (2026-12-12, as the owner asked)

Written as phase 3 reaches item 6 (the firms and the property market). It is
a report, not a stop point.

**Where the port stands.** 60 replay steps run on the typed state. They cover:
- the market and the economy (item 1);
- the street's tenants, flats and rolls read (part of item 2);
- the lenders, the desks' quotes and a firm's whole loan book (most of item 3);
- of the firms (item 6): the minds and teams, the bills, the books'
  appraisals, the month's money, office and tax, the record, and the balloon
  workout's pieces.

Every step matches TypeScript value for value: 1,080 replays on two seeds,
three states, two jittered copies each. 15,175 lines of Rust stand against
119,782 lines of engine TypeScript.

Still in TypeScript, by the plan's items:
- item 2: the street's rolls month (`tickStreetRolls`, the largest cost after
  the firms);
- item 3: the private owners' mortgages (`tickStreetLoans`) and the player's
  loans;
- item 4: households;
- item 5: development and the city;
- item 6: the bid round and the plans under it (propmarket.ts `bidRound`,
  plans.ts `planValues`) and the rest of the firms' month.

The bid round is the piece every other subsystem leans on: a firm's forced
sale, a foreclosure's listing price (streetLoans.ts) and every listing read it.
So it comes next, ported bottom-up as the loan book was. The plan's order
otherwise stands.

**Parity fixes in the stateful code** (phase 2 onward, about 13,500 lines of
Rust):

| kind | count | what |
|---|---|---|
| evaluation order | 1 | `a += x - y + z` is `a + (x - y + z)` |
| serialisation | 1 | JSON.stringify writes -0 as 0 |
| harness | 1 | JSON's null is 0 in JavaScript arithmetic and NaN in Rust's, so a PREP never writes null |
| TypeScript faults found, fixed in TypeScript first | 5 | the land price's memo keyed without the class and floor area (#1208); a firm priced on the player's credit record (#1211); the land banker's memos keyed on less than they read (#1220); a private holder's life memo stale across generations and colliding ids (#1229); the land memo keyed without the desks' published prices (#1237) |
| findings kept, not fixed | 1 | streetReturn's memo key does not move when another firm's record closes in the same month |

That is about one fix per 4,000 lines, none of them a game rule. Exactness
is not the cost of this port.

**Speed, measured.** These are each ported step's own time on a month-6 state
of seed 550991, in ms per run. The copy of the state is taken out, using
`RS_BENCH` in `test/rs-step.mjs` and `engine-rs/src/bin/step-bench.rs`.

| step | TypeScript | Rust native | Rust WebAssembly |
|---|---|---|---|
| tickEconomy | 9.5 | 3.3 | 6.8 |
| tickDemand | 7.8 | 5.3 | 4.9 |
| loanBookOps | 33.4 | 10.9 | 20.8 |
| quotesAll | 34.4 | 21.7 | 38.7 |
| rivalMoney | 21.0 | 35.6 | 47.2 |
| syncStreetRolls | 6.0 | 15.0 | 24.9 |
| valueAll | 40.6 | 143.1 | 207.5 |
| dealViewAll | 245.3 | 315.2 | 619.1 |
| appraiseAll | 186.1 | 501.1 | 745.0 |

Steps under about 2 ms cannot be read this way: copying a 5 MB state is the
noise.

Two structural faults were found and fixed, with no answer changed:
- `JsMap` looked a key up by walking its entries, which made every reader of
  the parcel table quadratic. Resolving every lot fell from 1,385 ms to 27 ms.
- `land::market_of` wrote the whole economy to JSON (the street's rolls and
  tenants included) to read some 40 fields, once per firm. A firm's money
  month fell from 553 ms to 36 ms natively.

A desk's published price was also copied on every read (`desk_px_of`).

What remains is the decisive finding: **the TypeScript remembers what the
Rust works out again.** TypeScript keeps a month's land prices
(`LAND_CTX`), the street's quotes (keyed on `streetInputs`), the desks'
rooms and the tickets. Every one is pure, and memo-purity.mjs works every hit
out again. The Rust ports the arithmetic and none of the memos, so every lot's
deal view asks the street's desks afresh. Where the work is the same, Rust
is ahead: the economy is 3× faster natively and the loan book 3×, and phase
1's cold land pass measured 2.8× native and 2.0× WebAssembly.

So the speed the port is for needs one more piece of work: the month's pure
memos ported with the month. Each is kept per month, as the TypeScript keeps
it, and proved by a MEMO_CHECK as in TypeScript. That belongs to phase 4,
when the month runs in Rust end to end. Porting memos step by step now would
be wasted, because the steps' boundaries go away then.

**A fresh estimate.** This session ported and proved about 2,000 lines of
TypeScript a working day in the firms' code, with its jitter, PREP and
coverage. What is left of phase 3 is about 60,000 lines of engine TypeScript
that the month runs, which is 30 to 40 working days. Phase 4 grows by about
a week for the memos. In all: **phase 3 about seven to nine more weeks,
phase 4 three weeks**, then phases 5 and 6 as planned. That is close to the
first estimate (four to five months from phase 0), with the memos the one
new item.

- **The player's paper, a month** (step `tickNotes`; `engine-rs/src/month/notesmonth.rs`): notes.ts tickNotes over the
  loans session's pieces (playernotes.rs serviceNotes and takeRivalNotes, paper.rs loanToOwnBids and
  bringPaperToMarket) and expireOffers here: a lapsed offer the firm that values it most at the ask takes, a performing
  loan as a bond (fundCheque, the borrower keeps the deed), a defaulted one loan-to-own (a third equity, the rest on its
  line, the deed in 9-17 months drawn on the econ stream: notes.ts `rrange`, not draws.rs's leasing one). 48 replays
  identical; shadowed and driven identical, plain and levered.
  FINDING (TypeScript, not fixed here): expireOffers' loan-to-own branch is unreachable in the month. loanToOwnBids
  runs first over the same offers, in the same order, with the same rule (bestPaperBuyer over paperBuyers at the ask),
  so any defaulted offer a firm would take at expiry it has already taken; only a buyer whose money ran out on another
  offer in between could differ. The replays reach the performing branch and loanToOwnBids, not that one.
- **The tape's private windows** (step `tickEarlyLooks`; `engine-rs/src/month/earlylooks.rs`): broker.ts
  tickEarlyLooks, the first half of actions.ts tickListingAbsorption. sim.ts now calls its two halves in turn
  (tickEarlyLooks wrapped, then firmDeals.ts reviewTape, still TypeScript). A firm's quiet call lapses into an
  ordinary listing; a broker's early look closes, counted as ignored on the broker's file unless the deed is in
  talks or owned. 48 replays identical; shadowed and driven identical.
- **The tape's review** (step `reviewTape`; `engine-rs/src/month/reviewtape.rs`, its shared pieces in `tapetalk.rs`):
  firmDeals.ts reviewTape, the second half of tickListingAbsorption, written in full: honourLegacyFinals, the rooms
  (bidRound/landBidRound on the tape, a short sale's lender floor, the seller's read), tapePursuits and talkRoom,
  firmOnListing, the horizon walks, callForBest, sellerReview, signPlayer and strikeDeal, closeOnTape and afterSale
  (with noteRoundClosed and beliefs.ts whyBelief), the counters, noteRoundFailed / noteLandRoundFailed, the voluntary
  withdrawals, the half-built lots. sim.ts wraps it (`viaRs("reviewTape", …)`). settle, postStanding, endTalk,
  pruneFirmNegs, equityNeed and standing are the firms session's offtape.rs (#1324), called from tapetalk.rs.
  Proved: rs-step `reviewTape` 48 replays identical (3 months, 550991 and 12007, fuzz 5), the real states reaching
  the firms' accepts, the settle and the closings (counted on 21 month-end states of three seeds: 157 listings sold
  on the tape, 28 withdrawn at reserve) and the PREP's states reaching firms opening, resuming and walking (pursuit,
  past their limit at the horizon), counters and finals, your offer taken and signed, sellers coming back to you,
  short-sale floors, legacy finals and the cap and land tapes. Not reached: "outbid" (your open talk on a deed a firm
  closes). rs-shadow and rs-drive, plain and `--levered`: identical. The pieces owned here are proved alone by
  `tapeTalkAll` (sellerOf, standingTop, talkRoom, lastMonthOf, listingReserve, voluntaryAtReserve, strikeDeal,
  noteRoundFailed/Closed, noteLandRoundFailed, tie, whyBelief): 48 replays identical.
  - TRAP: **object identity in the rooms.** firmOnListing replaces a firm's talk that is not this listing's (an
    earlier listing of the deed) or not open with a fresh object; the room's list of talks (onDeed) still holds the
    old one, and what the review does to it reaches nothing. reviewtape.rs skips a replaced talk there.
  - TRAP: **rooms is a Map by deed**: a second listing of one deed replaces the room's value at the first one's place
    (its firms still move, in tapePursuits' order, with no room count). Kept as `Rooms`.
  - Speed memos only, not ported (checked): withLoanIndexHeld (no loan is written in the rooms), withRoomMemo (line
    room and ticket read once while no book moves), TALKS_BY_DEED (no talk opened after the rooms; MEMO_CHECK).
  - credit.ts `_locAvailCache` (module memory keyed on the state object, cash and the line's balance) is read by
    sellerReview's spendable; the arm clears Rust's at its start, as TypeScript misses on a fresh object.
  - `equity_need` (firms') strikes chequeView at the price; acceptOf uses the room's view (struck at the ask) where
    there is one, so tapetalk.rs has `equity_need_on` for that case.
  - settleReoSale / settleReoSurplus are portfolios.rs's (#1301); afterSale calls them.

### The month itself: every ported step shadowed in real months (2026-12-15)

`test/rs-step.mjs` proves a step on the states a month ENDS on. Inside a month a step meets the state the steps
before it left, which no end-of-month replay sees. `test/rs-shadow.mjs` runs real months with sim.ts's
`monthStepHook` on: every call wrapped in `viaRs(name, s, …)` (the ported steps, named as in month/mod.rs) is
copied as it meets the state, run in TypeScript on the game and in Rust on the copy, and the two must be the same.
The game follows TypeScript, so a difference is reported at the step and month it arises. In the game the hook is
off and each step runs as written. CI runs it as the replay job "the month itself" (3 months, two seeds, ~2 min).

First run: 44 steps identical over 3 months on 550991 and 12007 (42 over 12 months before refreshDevelopmentFeasibility
and refreshLandQueue landed). One gap, listed on every run (rs-shadow.mjs `GAPS`): tickStreetLoans's first month
(readHolders' opening book needs lenders.rs's city loan book with classes; the loans session has it).

To wire a new step: wrap its call in sim.ts with `viaRs("<its arm>", s, () => …)`. A step not wrapped is not proved in the month.
This is also the seam the switch-on uses: `monthStepHook` replaced by one that runs Rust and keeps its state.

### The month driven by Rust (2026-12-15)

`test/rs-drive.mjs` plays N months in TypeScript alone, then plays them again with `monthStepHook` running every
ported step in Rust and keeping Rust's result, and compares the whole state after every month. This is what the
switch-on does. First result: 12 months on 550991 and 12007, identical. CI runs 3 months as the replay job "the
month driven by Rust".

What it found was the crossing, not Rust. Each one is a save and a load, and two of its losses moved the game. Both
reproduce with `--roundtrip` (JSON only, no Rust):
- TRAP: **side ledgers outside the state.** rivalLedger.ts's month opex (noteRivalOpex) is a module Map. tickStreetRolls'
  arm returns each firm's {capex, leasing}, and the driver notes it back (`SIDE`). Any new step that writes a module
  table must do the same.
- TRAP: **Infinity.** JSON writes it as null. An approached owner's open-ended clock (negs[].T) came back null and the
  talk expired. The driver runs the game's own load fix-up (acquire.ts migrateNegs).
- TRAP: **object identity.** The month keeps views keyed on the objects they were built from (rivals.ts bookIndex by
  firm, POSITION, plans.ts REUSE_MEMO), and WHEN a view is first built is part of the month. Replacing the state with
  fresh objects rebuilt them on a later state: a firm's walk-away price moved (550991, month 8), and looks were filed
  as passes (12007, month 6). The driver writes the result INTO the existing objects (`patchInto`), so every object
  still there keeps its identity. Phase 2 must keep this: Rust holds the views for the month, or the month's memos stop
  keying on identity.
- TRAP: **the parcel table is outside the state.** A lot split (lotsplit.ts `tickSplits`, `splits.rs`) writes the
  parcel table and the BBL list, which neither crossing carries. Rust's step writes Rust's own table (`parcels_load`'s);
  in rs-drive the TypeScript table takes the same pieces from the state through the game's own load path (sim.ts
  `restoreCuts`, the `SIDE` entry), and each run, and each seed in rs-shadow, plays on its own copy of the table
  (a split played in one run used to stay in the table for the next). `--split` files a firm's two-lot split at the
  opening, recorded in month 2; CI's month replays run with it (2026-12-15).
- Also seen, harmless so far: -0 (loanTape cmp.junior.marginSum) and undefined-valued keys come back as 0 and absent.

### Traps found 2026-12-15 (later)

- TRAP: NaN and null are one value on the Rust side (2026-12-15, found by the loan-month session). The game's books add
  with `(e[key] ?? 0) + amt`: a NaN already in memory stays NaN, while a null (what a save writes for NaN) counts as
  0. JSON turns the NaN into null and JsNum reads null back as NaN, so Rust cannot tell them apart. fund.rs `add`
  follows the saved game (NaN counts as 0). The two differ only when a NaN reaches the books, and that is a money
  bug of its own that conserve fails on. Seen only on fuzzed replays, never in a played month. Phase 4 keeps the
  state in Rust and does not cross JSON, so it must decide this once: the load turns null into 0 where TS reads `?? 0`.
- TRAP: a held copy that was an alias. streetRolls.ts syncStreetRolls kept `e.heldTenants` and `e.heldBooks` as
  the holdings' own tenant arrays and asking books, so the month's later edits (hdNote, staff, fin) showed through,
  until a save and load cut the link. Rust copies; TypeScript copies too from its own PR (a rule fix, with conserve). Without the copy, rs-shadow and
  rs-drive with the levered player differed from month 1. With it they are identical, and `pnpm conserve` passes.

- TRAP: five dollar formats (the money sweep, 2026-12-15; three mismatches found by replays the same day). A Rust
  line must use the formatter its TypeScript line uses, and the formatter goes with the TS FILE, not the Rust file:
  a Rust file that ports functions from two TS files can need two. The map:
  - money.ts `money` ("$1.23M", "$123K", "$9,999", "−$" for negatives, "$—" for NaN) is `demand::money`. Nearly every
    TS file imports it.
  - portfoliosale.ts and takeprivate.ts each define their own `money` ("$1.2M", "$123K" below a million, "$NaNK" for
    NaN). It is `takeprivate::money`. portfolios.rs uses it for portfoliosale.ts's lines only: its auction.ts
    (`settleReoSurplus`) and lenders.ts lines use `demand::money`.
  - acquire.ts `fmtM` is `demand::fmt_m` (talks.rs keeps a copy).
  - debt.ts `usdM` is playerquote.rs `usd_m`.
  - facility.ts `dollars` is facility.rs `dollars`.
  - lenders.ts `usdShort` is `usd_short` in lenders.rs and rivaldebt.rs.
  - streetLoans.ts `usdK` is streetloans.rs `usd_k`.

  Every call site in engine-rs/src/month was checked against the TS file its function ports. The only mismatch is
  portfolios.rs `settle_reo_surplus`, fixed in #1334.

### The insolvency clock and the facility's receiver (2026-12-15)

- sim.ts `insolvencyMonth` and rivals.ts `conveyForeclosed` are month close's `engine-rs/src/month/insolvency.rs`
  (#1288); `convey_foreclosed` and `Reo` are made reachable from facility.rs.
- facility.ts `accelerate` past its grace (facility.rs; it used to panic): the receiver sells the pool deed by deed
  (maturities.rs `foreclosure_sale`, the deed's closing, `convey_foreclosed`) until the balance and its 6% are
  covered, releases the rest, pays a surplus, and books the shortfall to the guarantor or as the lender's loss
  (spread over its credit-bid deeds' `reoLoss`).
- Proof: rs-step `insolvencyMonth` (#1288's fuzz) and `tickFacility` (stories 5 and 6: accelerated 0-6 months
  back, the pool far over or under the balance, a rich street, leased fees and files on the deeds). 8 months,
  fuzz 24, both seeds: 900 replays identical. Counted in the TypeScript (then removed): every branch of the
  receiver's sale (grace 8, bids 58, credit bids 560, released 237, surplus 4, recourse 5, lender's loss 6, reoLoss
  110) and of conveyForeclosed (winner 49, another firm 4, nobody 15; REO 566, with share 6, none 13); the clock's
  every branch except the line or the fund still able to pay after the shortfall draw (as #1288 found).
  rs-shadow and rs-drive (3 months, two seeds, --split; and --levered) identical with `insolvencyMonth` in them.

- TRAP: a stale copy in the off-market refusals (found porting submitBlindBid and counterOffMarket, 2026-12-15).
  When an owner ends the talks, actions.ts `shutDoorWithOwner` calls owners.ts `offend`, whose `hangUpWithHolder`
  writes a spread copy of every approach to the holder's deeds back into `s.approaches`. The caller then deletes
  `na.ask` (and `na.reserve`) on the approach object it held before the copy. So where the deed has a named holder,
  the refused approach keeps its ask and floor; with no holder, they go. The news line's "18+ months" also reads the
  copy's own cold date (the door), not the holder's longer one. Nothing reads a refused approach's ask, so the game is
  unchanged. actions/offmarket.rs `shut_door_with_owner` copies it as TypeScript has it (it returns whether the
  approach was replaced). A TS fix (delete on `s.approaches[bbl]`) would move no number, but it is its own PR.

### What the month still runs in TypeScript, and who ports it (2026-12-15)

Of the month's 155 calls in sim.ts, 46 run through `viaRs` (proved in the month by rs-shadow and rs-drive). The
rest, by owner (sizes are the function bodies in lines; each also needs what it calls):
- loans: tickLoan (debt.ts, 448), tickLedger, tickPrivateCredit, tickFacility, tickWorkouts, tickLoc (#1262),
  tickNotes, maybeSellYourLoan, tickPrivateBorrow (71), coverCashShortfall, retireFoldedLoans.
- firms: tickRivals (rivals.ts, 376, the firm's month), tickRivalAssembly (72), recordDryPowder, rivalBuys.
- sales: tickSales (actions.ts, 340), tickListingAbsorption, tickOffTape (firmDeals.ts, 80).
- corporate: tickCorporate (#1303), tickTakePrivateApproach, tickTalks (#1267), tickRivalTakeovers; the firms' entry
  (maybeNewFirm, maybeSuccessorFunds, maybeLandFund, tickForeignMoney); tickPortfolios, tickPortfolio, then the
  foreclosures (the auction itself was removed in TypeScript, #1283).
- month close: tickRaises, settleSyndications, reviewSyndications, updateReputation, recordMarks, the month's stamps,
  checkMilestones (#1272).
- dev/city: tickCityGrowth (165), tickAutoReplace, tickSplits (32), strikeExpectedTenders, reconcileContracts.
- listings and portfolios (new session): refreshListings (sim.ts, 410), tickPortfolio (182), tickPortfolios
  (portfoliosale.ts, 307), tickBrokerSurvey, tickLandSurvey, noteStreetSubjectRents.
- chief of staff: tickFundRaise, windDownFund (147), sweepDeedLedgers, distressTally, and the switch-on.
When a step is ported, wrap its call in sim.ts with `viaRs` and run rs-shadow and rs-drive (3 months, two seeds).
When every call goes through Rust, the month can cross once (phase 2), and that is where the speed comes from:
today a Rust-driven month is slower (19.5 s of Rust steps against 2.8 s of TypeScript steps over 6 months), all of
it the state's JSON crossing at every step.

### The month's TypeScript gaps: phase 4's own measure (2026-12-15)

`test/rs-gaps.mjs` (TypeScript only, no Rust build) plays months and, at every `viaRs` step, compares the state the
step is handed with the state the previous step left. Where they differ, unported code ran in between: a GAP. The
month is one Rust call when there are none. It also reports stretches that took time but changed nothing (unported
code idle that month). A gap is a lower bound: code that changed nothing, or only module memory, does not show.

On main at c0e1a62 (6 months, seeds 550991 and 12007, the idle opening player): **8 gaps**, about half the month's
TypeScript time, and no idle stretches over 5 ms. By owner:
- the month's opening (`freshMonthViews`, `restoreCuts`, `migrateEconomy`, `s.month++`): chief of staff, in the
  phase-4 runner;
- `tickStreetRolls → tickEcon`: noteStreetSubjectRents (listings);
- `tickFirm → tickFirmHeldLoans`, 1.3 s, the largest: the firms' turn (tickRivals, tickRivalAssembly,
  tickRivalTakeovers, tickCorporate, tickOffTape) plus tickPrivateBorrow, tickNotes and maybeSellYourLoan (firms,
  corporate, sales, loans);
- `tickCityGov → tickDevelopments`: tickCityGrowth (dev/city);
- `tickBrokerCalls → tickTakePrivateApproach`: tickListingAbsorption, the surveys, tickPortfolios (sales, listings);
- `stampPnlMonth → quietDeskAndCentury`: checkMilestones, stampYearMark (month close, #1288);
- `quietDeskAndCentury → reconcileContracts`: refreshListings (listings);
- `tickTaxAppeals → settleLeasingPayables`: tickLoc (loans, #1262).
With the levered player (`--levered`, test/rs-player.mjs from the loan-month branch) there are 13: the five more are
the holdings loop around tickLoan (loan month's holdingsMonth), tickAuction (being removed), tickPrivateBorrow /
tickNotes / maybeSellYourLoan (loans), and playerSpace (wrapped in #1292).

### The state held in Rust between steps, and the marks (2026-12-15)

MEASURED: a month driven by Rust with the state crossing as JSON at every step was **16x slower** than TypeScript
(rs-drive, seed 550991, 6 months: 148 s against 9 s). The Rust steps are fast; the crossing is not. At month 6 the
state is ~5 MB of JSON, and one crossing (stringify, Rust's read and write, parse, patch) cost ~0.3 s, at ~75 a
month. Two fixes, numbers unchanged (rs-drive identical on both seeds, held and per step):
- JSON.parse with a reviver is ~5x slower than without (78 against 16 ms on that state): the typed columns are now
  revived inside the patch that already walks the state (rs-drive patchValue / revived). 148 -> 93 s.
- **The state is held in Rust across consecutive ported steps** (`state_hold` / `state_step_held` /
  `state_release`, month/mod.rs HELD) and crosses back only where TypeScript still runs. 93 -> 35 s, 872 -> 282
  crossings. `rs-drive --held` is what CI runs; `--why` lists where the state still crosses.

For that the month must SAY where TypeScript runs. In sim.ts every stretch of the month that reads or writes the
state outside a viaRs step sits in `viaTs(name, s, run)` or between `monthMark(s, "ts")` and `monthMark(s, "rs")`.
**Rule for the port sessions: when you port a stretch, turn its viaTs into a viaRs (and drop its marks); when you
add TypeScript to the month, mark it.** `test/rs-gaps.mjs` FAILS on a change between two steps that no mark covers
(at 2026-12-15: 9 gaps, every one marked). A READ the marks miss cannot be seen by hashing; rs-drive --held finds
what it changes. Left to hold (per month): ~12 viaTs stretches and 4 marked blocks (each a release and a re-hold),
5 steps nested in refreshListings (a full crossing each), and two steps with a side effect outside the state
(tickStreetRolls' firm OPEX, tickSplits' parcel table), given back to apply it. As the gaps are ported, these go;
at none, the month is one hold and one release, and phase 4's runner is that.

**The switch-on harness (phase 4, step 1-2): one copy of the hook, in engine code.** `src/engine/rsDrive.ts`
`installRsDrive(rs, table, adjacency, { held, replace, skip, only })` is what rs-drive's test hook was. It covers
hold, release, crossing in place, migrateNegs, the side effects outside the state, and steps with arguments
(which give the held state back first). It takes the Rust module as an argument, so the test, conserve and the
page share it. Every crossing bumps the loan book's revision (`loanBookTouched`): month close found a takeout
written in Rust left TypeScript's loan index stale (an extra start at seed 550991, month 3). It is off unless a
harness or the page installs it.
- **conserve with Rust driving** (`RS_TYPED=<dir> pnpm conserve`, held). It passes: no unexplained dollar over
  3 seeds × 240 months. It took 3,071-3,236 s a seed against TypeScript's 377-385 s, about **8.2x over 20 years**
  (the 3-month rs-drive shows about 5x: the state, and so each crossing, grows with the town).
- **FINDING: the Rust-driven 20-year game is not TypeScript's.** conserve reconciled 720 months driven by Rust
  against 715 in TypeScript (a bot's game ended at a different month). rs-drive --held without the bot first
  differs at seed 12007, month 12 (the first January): firms' walk-away prices on land talks
  (`negs.*|firm:rN.priv.W`, `offers[0].price`) are $1,000 apart. It is not a wrong port: rs-shadow over the same
  12 months shows every step identical. It is not held mode: crossing at every step differs at the same place.
  And it is not rivals.ts RESERVE: it differs with that memo bypassed. It is TypeScript memory that a crossing
  leaves stale.
  **CAUSE (bisected with `--only`): stampBands' crossing.** value.ts's land memo gate (`LAND_GATE`) keeps the very
  `econ.tierCtx` and `econ.bandStamp` objects it was built on, as its record of the bands. TypeScript's stampBands
  assigns new objects each January, so the gate sees new data and clears the memo. A crossing patched January's
  numbers into the old objects, editing the gate's own record, so the gate held, and last year's land residuals
  were served on this year's bands. A deep copy taken after the patch could not help: by then the gate's record
  already matched. **Fix (rsDrive.ts `REPLACED`; corporate found the same and its list, #1341, closed for this):**
  a crossing swaps a changed whole-replaced econ field for a new object, as TypeScript's writers do. The fields are
  `tierCtx`, `bandStamp`, `landQueuePrev`, `landComps`, `deskPx`, `tenderExp`, `capFit` and `locRisk`; the land
  memo's gate and landMarketRead's snapshot keep each by identity. Seed 12007 then matches through month 14.
  **THE RULE FOR THE SWITCH-ON: patch in place what TypeScript edits, replace what it replaces.** Patching keeps
  identity, which the views keyed on an object need (bookIndex, POSITION, tenantMarket's CTX). But a field that
  TypeScript's writer hands a fresh object, and that a reader keeps the old object of as a record, must come back as
  a new object, or the reader compares the record with itself. A writer that starts replacing an econ field whole
  adds it to `REPLACED`.
- **The page (phase 4, step 3): `?engine=rs` drives the month in Rust in the sim worker.** `pnpm engine:rs
  --typed-web` builds the typed engine with wasm-bindgen's web glue into `public/engine-rs-typed/`. It is git-ignored
  and never inlined: `vite.config.ts` sets `copyPublicDir: false`, so neither the playable nor the zip carries it.
  The sim worker fetches it at run time (`src/engine-rs/typed.ts`) and installs `rsDrive` (held) for its town. It
  releases the state before posting a month back, and says which engine ran the month (`__sim.engine()`: "month in
  Rust (typed 13.7 MB)", or "month in TypeScript (no typed build)" when the file is not there).
  **Size:** 13.71 MB of WebAssembly, 3.79 MB at gzip -9, fetched once; the page's own bundle is unchanged.
  **Time** (`tools/month-probe.mjs`, headless Chromium on the dev server, the first city, 8 months): TypeScript
  1.0-1.6 s a month (1.35 s over months 3-8), Rust-driven 4.9-6.0 s (5.65 s over months 3-8), about **4.2x**. As
  in rs-drive, it is the crossings, not the Rust steps.
- **The typed build's size against its speed** (2026-12-15, measured; the profile is unchanged). It stays at
  opt-level 2 with no wasm-opt. **Revisit once the month is one Rust call**: today a Rust-driven month's time is
  mostly the JSON crossings, so the Rust code's own speed decides little.

  | typed build | wasm | gzip -9 | speed |
  |---|---|---|---|
  | opt-level 2 (today) | 13.31 MB | 3.66 MB | rs-shadow's Rust steps (3 months, 550991) 22.2 / 22.9 s |
  | + wasm-opt -O (binaryen 116; 7 min) | 12.13 MB | 3.88 MB | rs-drive held 24.9 s against 25.9 s: no change |
  | opt-level "s" | 10.18 MB | 2.88 MB | rs-shadow's Rust steps 26.8 s: ~19% slower |
- **Still open:** on today's main, seed 12007 also differs at month 5 (`econ.landIx`, firms' `looks.seen/pass`),
  with or without that fix. That is the identity-memo class corporate is bisecting, and the firms' RESERVE fix
  (#1335).

### Phase 2 — the state lives in Rust (≈3–5 weeks)

- `types.ts` generated into Rust structs, with the key-order maps; the state
  round-trips to JSON byte for byte (every save in `test/` loads and saves
  back identical).
- The month's entry point in Rust holds the state; for now it calls back into
  TypeScript for everything not yet ported. Each crossing copies only what it
  needs. This is the slowest stage of the port (many crossings), so it is
  kept short.
- From here the interface gets the state once a month, as it gets it from
  the worker today.

### Phase 3 — the subsystems, in order (≈2–3 months)

Ordered by how much each crossing costs and how self-contained each is:

1. market and the economy (`market.ts`, `economy.ts`, `regime.ts`, `demand.ts`)
2. leasing and the street (`leasing.ts`, `streetRolls.ts`, `absorption.ts`)
3. banks and debt (`debt.ts`, `lenders.ts`, `rivalDebt.ts`, `loanbook.ts`)
4. households (`households.ts`)
5. development and the city (`dev.ts`, `plans.ts`, `citygov.ts`, growth)
6. the firms and the property market (`rivals.ts`, `propmarket.ts`,
   `firmDeals.ts`, `negotiation.ts` — the largest, last)

Each subsystem: ported in slices, proved per month on two seeds, switched on,
its TypeScript deleted. `pnpm conserve` after each one that moves money.

### Phase 4 — the month in Rust; the TypeScript engine retired (≈2–3 weeks)

- `advanceMonth` is Rust end to end. `src/engine/` keeps only the types the
  interface reads and the calls into the engine.
- Final proof on whole games: `pnpm conserve:full` (seven seeds × 50 years),
  `pnpm baseline:check`, `pnpm money-audit`, the full nightly suite.
- **The player's actions** (what the interface calls between months) go through one wasm entry,
  `action_json(name, args, state)` (engine-rs `actions/`): it returns the state after, `{err?, msg?}` and
  whatever else the action returns, and a refusal gives back the state it was handed, as TypeScript does.
  A read-only quote returns its object and leaves the state alone. Each is proved by `test/rs-action.mjs`,
  TypeScript and Rust on the same fuzzed states, the whole state compared, and the run fails an action never
  both done and refused. Debt first (2026-12-15): drawLoc, repayLoc, payOffLoan, paydownLoan, placeMezz,
  mezzQuote; then buyRateCap, refinance, the facility (openFacility, refinanceFacility, repayFacility,
  releaseFromFacility), the default files (serviceWorkout, cureWorkout, requestForbearance, deedInLieu), the note
  desk (buyNote, modifyNote, fileOnNote, sellNote, discountedPayoff) and the private desk (fundPrivateAsk,
  declinePrivateAsk, acceptPrivateBorrowQuote, declinePrivateBorrowQuote). The read-only quotes the debt screens
  call go through the same entry (`actions/quotes.rs`, the arms in debt.rs): refiQuotes (the whole card, its words
  included) and deskAdvice, facilityQuotes and facilityStatus, mezzQuote, payoffQuote, noteBid, and the small reads
  (spendable, locRate, locAvailable, locLimit, locDrawFor, payOffDue, prepayPenalty, facilityMetrics,
  facilityDrawTerms, creditBookRoom, privateSleeveCapacity, workoutMood, pledgeable; a deed's dscr, ltv,
  lenderValue, equityCureNeed and covenantNoiYr, on its holding or a what-if one the screen passes). An action that
  goes through drops the month's noted reserves (`monthReserve`), as types.ts cloneState does from its copy. CI
  replays them all in four parts (`--shard`, `--cases 3`: a sampled run notes an action not seen both done and
  refused; the full run fails on it). Not reached by the replays yet: a fund's GP advance cap refusing, Cordage's
  mezz window shut, the credit book's limit on buyNote, a release price over what the player has.
- **The player's fund vehicle** (engine-rs `actions/fund.rs`, 2026-12-15): raiseFund (with fundRaiseQuote, the
  refusal it reads), callFundCapital, distributeFund (the waterfall, fund.rs `apply_distribute`) and fundSplitOf;
  the raise's close is the month's (fundraise.rs). 544 replays on seeds 550991 and 12007. Not reached yet: the street
  not backing funds, a band no source opens.
- **The docket** (sim.ts `attentionItems`, 2026-12-15; since 2026-12-22 one copy, engine-rs `src/attention.rs`,
  answers the desk list and stops the clock): the whole function as one
  read-only query, its 41 kinds in TypeScript's order (critical first), with what it reads that was not yet in Rust:
  buybox.ts `inBuyBox` (`landPencils` on the builder's residual, value.ts `inPlace`'s NOI), the fund's deployment
  pace, credit.ts `operatingReserve` and `parkedOnLine`. rs-action replays it on states that carry a little of every
  kind (`kinds: true` tallies the rows reached): 108 replays, 8 months, 2 seeds, 5 copies, every row the same. Not
  reached yet: a construction capital call (the replay's states hold no development of the player's), the six-month
  investment-period stop.
- **Read-only queries** (engine-rs `actions/queries.rs`, chained after debt.rs; 2026-12-15): the interface's calls
  that answer a number or an object, each the existing Rust port of the TypeScript function (checked by hand to be
  the same rule, not a firm's or the street's variant), a parcel record passed as its bbl and resolved as the
  interface does (`resolveRec`), a holding as its bbl. rs-action proves each `read: true, noWhy: true` (no `why`, so
  no refused side): the answer compared, Rust's state checked whole on the first case and as the same text after.
  A read parses the state once for all its cases. 2 seeds × 7 months × 4 copies:
  - value.ts (7040 replays): initialCondition 424, marketAppraisal 984 (owned, listed with and without a grade),
    useRentableSf 784, marketRentPsfYr 848, flatsRollPsf 144, useRentPsfYr 784, operatingStatement 288 (the
    statement's every line: holding.rs OpStatement now carries them all), recoveryOf 96, landValue 424, physicalOcc
    144, assetValue 704, capRateFor 704, plateOf 424, remainingAbatement 288. Not exposed: landRead (its LandRead
    carries the builder's and holder's bids, the scheme and the option; Rust's land_read_full answers the price,
    the winner, the income and the seed only).
  - leasing.ts, mix.ts, space.ts (7624 replays): walt 288, useVacantSf 576 (with and without the month, make-ready
    floors tagged and not), minLettableSf 784, loiSigningCost 1152, loiSigningCash 576, bumpOf 672 (letters and
    leases, a NaN bump), exclusiveFeeRate 1152, isCommercial 424, vacantSf 144, dominantUse 424, uses 424, useSf
    784, availability 224. A letter is passed whole (the interface holds it): the state's own and one of each kind
    written per deed, its fee read as the interface reads it.
  - dev.ts, absorption.ts, pricing.ts, market.ts (2504 replays): replacementCost 424, currentAskPsfYr 288 (the
    book's ask, none, a zero ask, months dark), bankRatePct 1736 (each bank's income product on its benchmark as the
    banks' desk calls it, with and without the relationship discount, and the 0.05 floor), shortIndexOf 56 (stored,
    off the policy rate, off the index).
  - Findings: none differ. TRAP: Rust has two shortIndexOf ports (pricing.rs and economy.rs). On a stored null they
    differ (economy.rs returns it, as TypeScript does; pricing.rs reads it as 0), but no stored null reaches Rust: the
    typed state reads a JSON null in an optional number (`shortIndex: Option<JsNum>`) as absent, so the key comes back
    missing and both take the next route (tried: a replay that stores a null shortIndex fails on the state itself,
    `$.econ.shortIndex: only in TypeScript`). The query keeps pricing.rs's, proved on the stored, policy and index
    routes; a save never writes a null there.
  - history.ts, owners.ts, rivals.ts, actions.ts' sale reads, plates.ts (batch 2, 13985 replays): propertyTimeline
    841 (holdertax.rs: one row walk now answers both the month's reduced view and the whole events, a comp folded
    in as a trade with its outcome; an old save with no log, a log and the tape holding the same trade),
    holderOf 4992 (owners.rs holder_of: the player's, a firm's, the city's, a retired family's pin, a sold deed's
    salt, a bbl not in the table), ownerOf 4100 (deskcalls.rs owner_of, now pub: two firms listing one deed, the
    first wins), saleProceedsToSeller 1008 and sellerCashAtClose 1008 (sale.rs, Proceeds now serialises: each
    deed at seven prices on the debt states, short sales in a workout, kickers, fund deeds), saleClosesIntoExchange
    720, stacksOf 1316 (lots.rs: the city's buildings and delivered mixes of two and three commercial uses, flats
    over shops, too few floors for each). Findings: none differ. The timeline's sort is now firmops::js_sort_by
    (V8's) where it was Rust's stable sort: the same order for any month that is a number. TRAP: the many private
    `owner_of` copies in month/ are the same rule as deskcalls.rs's; reuse that one. Cost: a query parses the whole
    state per case in Rust, so holderOf's 5000 cases dominate the run (~20 min for the seven).
  - The screens' summary reads (month/summary.rs, new: none had a Rust port; 1644 replays): portfolioMonthlyCF 84
    (sim.ts, with portfolioPropertyMonthlyCF: the debt states, the line drawn, construction loans), goalProgress
    196 and goalVerdict 196 (goals.ts: every goal, met, part, none, settled, past its deadline; a fund vehicle,
    fund deeds, JV shares), yearReview 1008 (standing.ts, with competitorYear and ordinal: closed years written
    in, ranks up, down, level and first, 11th-13th and 21st-23rd, a tier off the list, a fractional year;
    TIER_LABEL is now a generated table), periodRecap 160 (the earlier state passed whole as the argument: the
    month before, the opening, the same state). A read whose branches turn on the state alone takes `copies`
    prepped states and a `tag` that counts the answers it reached. Findings: none differ.
    Skipped: attentionItems (sim.ts, 648 lines, 41 kinds of item: the docket). It would need the bank seizure,
    the debt kinds (arrears, balloons, the facility's six, mezz, notes, NPLs, REO, sweeps, workouts; the loans
    session's), the fund's advance, review, idle cash and calls, the deal kinds (offers, contracts, LOIs, talks,
    private asks, portfolio bids, take-privates, early looks), the lease kinds (renewals, non-renewals, tenant
    asks, dark tenants, the roll) and the exchange, with their helpers (fundDeployment, locAvailable,
    balloonLadder, fundAdvanceCap/Room, canClose, inBuyBox, leaseUpRoom, loiNeedsPrincipal, vehicleSigns, ...).
  - The screens' reads (batch 3, month/screens.rs new, the rest existing ports; 2026-12-15; 34628 replays in two
    runs, 2 seeds × 7 months × 4 copies):
    - value.ts, demand.ts, mix.ts, history.ts, dev.ts, space.ts (20156 replays): inPlace 1408 (screens.rs, asIfOwned
      written as the object TypeScript returns: yours, a leased fee of yours, dirt, a listing's disclosed paper, the
      class model), demandNow 1316 (lots.rs live_demand: a block's drift, its anchor, a capped anchor),
      ownedHoldingNoiYr 144 and ownedContractNoiYr 144 (credit.rs, holding.rs: leased fees, guts under way),
      scoreParts 3040 (rent.rs building_score_parts, now building_score's body: with and without the tier context, a
      use and a condition given), appraise 3936 (screens.rs, the per-parcel hash; an empty bbl, negative values),
      isLeasedFee 200, avgUnitSf 1316, districtLabel 1316, isMixedUse 1316 (delivered mixes of two and three uses:
      true 308, false 1008), maxBuildable 1316 (the 0.01 steps summed as TypeScript sums them), deliverySchedule 280
      (overdue cohorts, none, 1-4 years), legVacancy 672 and legRent 672 (the legs submarkets returns),
      marketBalance 560 (econ.rs market_balance, real_eff_rent_yoy new: every state reached, glut 13, acute
      shortage 60; no year of record, a history rent without the effective one), describePropertyEvent 2540 (each
      of the nine kinds, every optional line present, empty and zero).
    - leasing.ts, space.ts, standing.ts, actions.ts (14472 replays): occupancyRead 216 (fully let 19, a remainder
      22), portfolioOccupancy 112 (null 31: leased fees and merged lots out), unitStatus 288 (make-ready by use and
      unused), marketRentFor 576 (effective and face, the ask stance by use), submarkets 112 (by district and by
      block, the whole table), returnsToDate 112 (reputation.rs returns_to_date, now record_marks' first half and
      rs-step's updateReputation unchanged: pooled, a ledger from after the deed, IRRs at a year held, recourse
      under water), buyQuote 13056 (buy.rs buy_quote, the object TypeScript returns, every bind reached:
      appraisal, closed, condition, credit, dscr, dy, guarantor, income, ltv, minloan, none, stab).
    - The harness fails when TypeScript is nudged (tried: appraise's mid +1, marketBalance's soft on a glut,
      inPlace's disclosed vessel's plan: 75 of 1980 replays differ). Findings: none differ. Finding for
      TypeScript: unitStatus is a read that writes. Through plates.ts blocksOf it sets each tenant's floorLo/floorHi
      and `h.blocks` on the store's own holding; the Rust query reads a copy. A screen read should not move state.
      Measured (state-ab, sorted keys, --sales, 36 months; unitStatus on every holding after each month against
      none): 550991 differs in 1 month of 36, 12007 in 5, each gone the next month, since the engine restamps
      (blocksOf on acquisition, on each signing and in the lease month). The engine reads what it stamps:
      leasing.ts's LOI block kind takes a cached `h.blocks` first, recombinationCost reads the tenant's floor span,
      and assignTenantFloors keeps floors already set; the fix waits on the chief.
  - The leasing desk's reads (corporate, 2026-12-15; engine-rs `actions/leasereads.rs`, its own module in RUNS,
    test/rs-action/leasereads.mjs): leasing.ts askNetFor, autoLeaseRule, autoLeaseYear, blendExtendQuote,
    buyoutQuote, depositAtSigning, exclusiveGainM, leasableUses, letterView, loiNeedsPrincipal, loiOutcome,
    marketTiPsfYr, marketedAgeM, netEffectivePsf, notReadySf, preleasedShare (devlease.rs preleased_share, new),
    renewalIntent, specSuiteQuote, suiteFit, suiteSf, termBandM, termPushBands, unitCount, unitStatusByUse,
    unlettableRemainderSf (depositsHeld is month close's, #1405). blendExtendQuote and specSuiteQuote are now
    actions/leasing.rs functions the actions call too (blend_extend_quote, spec_suite_quote: the same arithmetic,
    lifted out of blendExtend and buildSpecSuites). The PREP writes marketing clocks, make-ready floors with and
    without a use, staff against the suite, caps on auto-lease, auto-lease logs, deposits, a job of yours under way
    on a free lot (pre-let and anchored); every read reached its null and its value (a bargain tenant's extension and
    a cut, a quote too small and one that fits, the rule general, falling and capped).
    TRAP: a holding the PREP writes must be the type's shape (`mktSince` entries carry `sf`), and a NaN in a log
    reads back as a missing field: the round trip, not the port, differs.
    TRAP: letterView's vessel with no holding under it is TypeScript's `{ bbl, costBasis: 0, ... }`; the typed
    Holding carries boughtM, cfHistory and loan, so the read drops them there.
    TRAP: a read whose result has a `why` (renewalIntent's reasons) counts as refused in rs-action unless it says
    what refused is (here a tenant not on the roll, answered null).
      FINDING (owner decides, not changed): unitStatusByUse counts a tenant with no `use` under dominantUse, while
      blocksOf counts it under the first commercial use. On flats over shops the two disagree.
      TRAPs: value.rs loc_risk_prem and dealview.rs loc_risk_premium are one rule ported twice (to dedupe in a later
      PR if they are the same rule); networth.rs and
      sale.rs each port vehicles.ts partnerShare; the `money` helpers in month/ are demand.rs's (money.ts) or
      takeprivate.rs's (its own), so use those. The typed state has no `built[].unitsRes`, and a delivered record
      written with one fails the state check.
    - Skipped: landRead (its LandRead carries the ResidualScheme with every use's bid and its working, and the
      LandOption's v, k, vStar, beta, sigma and delta; Rust's land kernel keeps the price, the winner, the income and
      the seed only, so the port would add several hundred lines to land/mod.rs); marketValueBridge (holdingValueParts'
      every term, the term-and-reversion legs gapF/gapC/vacN with their D's, and ownedValueParts with the rollover
      reader; appraise.rs holding_value returns the value alone; over 150 lines); ownerAt (OwnerView needs
      holderAccounts' whole statement, where holderfloor.rs carries five lines, plus rivalAccounts, ownerIndex's walk
      of the deed table, firmMind.ts mandateLine with the CAPITAL labels and standingWith; about 180 lines).
  - The screens' small reads (batch 4, month/screens.rs's batch-4 section and demand.rs block_report new, the rest
    existing ports; 2026-12-15; 52605 replays in three runs, 2 seeds × 7 months × 4 copies):
    - acquire.ts, actions.ts, firm.ts, firmMind.ts, storyline.ts, demand.ts, standing.ts, streetRolls.ts, comps.ts,
      dev.ts, goals.ts, holderLife.ts, jobTrouble.ts (31821 replays): approachLastM 185 and approachLive 735
      (brokercalls.rs; the approach on the bbl: a number named, refused, lapsed; true 51), lastMonthOf 672
      (tapetalk.rs), sellerOf 4880 (tapetalk.rs seller_of_full, now with the register's holderId: a failed firm's
      receiver, a stressed firm, a short sale, a receiver's listing, each kind held and anonymous), sellerText 336
      (SELLER_TEXT now a generated table; seller_label reads it), siteDeeds 257 (one to four deeds), saleExchangeNote
      1008 (null, the floor, every $1: a deed depreciated past its basis), counterFrom 392, groundLeaseQuote 11872
      (groundlease.rs, its Quote now carries the land and the coupon: pad and tower terms on each review, null on
      built and short ground), firmShort and firmName 56 each, capitalLabel 784 (CAPITAL_LABEL generated), mindOf
      1948 (founded and stored minds), labelOf 1948, blockReport 1536 (a line funded in the walk, of each kind, a
      sigma; balanced or not; null), ordinal 1120, lookingFor 224, salesYear 504 (a short tape, sf 0, distress, no
      year before, salesTapeFrom), takeoutHedgeCost 840 and takeoutHedgeRequired 280, demolitionCost 760, goalDef
      448, holdersUnderPressure 84 (each of the six reasons, none), jobTrouble 896 (each of the six labels, null;
      jobTrouble.ts is now in test/entry.mjs's bundle).
    - leasing.ts, mix.ts, proforma.ts, propmarket.ts, rivals.ts, sim.ts, types.ts, value.ts (19488 replays):
      netEffectivePsf 2304, depositsHeld 56, blendExtendQuote 528 (actions/leasing.rs blend_extend_quote, now
      blendExtend's own: a cut 67, a bargain 18, null), leasableUses 1316, notReadySf 1440, autoLeaseRule 288 (on a
      copy: the general rule, the falling floor with and without caps), renewalIntent 96 (on a copy), unlettable-
      RemainderSf 720, mixName 1316 (over shops 167, a split, one use), dominantOf 336, capReadLine 336 (stale, a
      read, none), marketAppetite 84, gradeOf 4600, firmOverheadMonthly 84 (on a copy; with and without prevGav),
      planSpec 168, liveDemand 2016, buildTier 784, proFormaNOIYr 2280 (value.rs pro_forma_noi_yr, now also
      dealview.rs stab_view_for's), asIfOwned 448 (screens.rs as_if_owned_json), contractNoiYr 288.
    - The harness fails when TypeScript is nudged (tried: counterFrom's tick +1, salesYear's median, jobTrouble's
      overdue sentence: 62 of 192 replays differ). Findings: none differ. TRAP: an object argument reaches Rust as a
      serde_json map, which (no preserve_order) sorts its keys, so a read whose answer turns on key order gets the
      wrong order: dominantOf's mix is passed as its entries. TRAPs: proforma.ts dominantOf is ported twice
      (devmonth.rs on a mix map, land/value.rs on the kernel's Mix); firmOverheadMonthly (monthclose.rs) writes
      firmOverheadAnnual and PROJECTS_PER_PM as literals, not tables; flats.rs grade_of keeps its own private
      owner_of. No TypeScript read of the batch writes its state (checked: the state's JSON after each call against
      before, 3 months × 2 copies). Not reached: autoLeaseRule's floor at the ask (it always falls while space waits).
    - Skipped: none of the batch.
  - value.ts's ask, flats, occupancy and income reads (batch 5, 2026-12-15; 33322 replays, 2 seeds × 7 months ×
    4 copies): askPctOfStance 816 and askStanceOfPct 784 (holding.rs, new; settings.rs setStance's private stance_of
    now calls them: halves, the -99 floor and past it, NaN, ±Infinity and null to 0), stanceOf 720 (holding.rs, new,
    now askPremium's body: a use's own, the building's, none), flatsAskPsf 216 (holding.rs, new, households.rs
    heldFlatsDoor's inline copy now calls it: the leasing office's price, none, a px of 0), flatsMarkPsf 144,
    managedRentPsfYr 432 (respond.rs market_rent, now pub: a use 288, the blend 144; stances by use, landmarked),
    heldOccupancy 216 (appraise.rs), holdingNOIYr 648 (holding.rs: a gut with and without ground rent out, a leased
    fee, the clock before and after), netEquivalentRent 2016 (screens.rs, with classExpensePsf's total: each use, a
    rent given, none, zero, below zero; the class vacancy and cap missing, a cap under the 3% floor), occupancy 1974
    (value.rs), useOccupancy 11721 (rent.rs: as is and stabilised, the street's rolls gone, the lease-up running),
    ownedMonthlyNoi 216 (credit.rs owned_holding_noi_yr_from_rec / 12: a leased fee's coupon, zero and negative, a
    gut), streetLetShare 5264 (rent.rs: none 4154, full 257, a share 853), newerStock 8155 (screens.rs: ties in year
    and size broken by bbl, firmops::js_sort_by; every limit, 0, negative and fractional as slice reads them).
    The harness fails when TypeScript is nudged (newerStock's tie-break reversed, netEquivalentRent's unrecovered
    share +1e-12). Findings: none differ. TRAP: askPctOfStance's argument cannot be NaN or Infinity across JSON (it
    reads null, so Rust answers 0 where TypeScript answers NaN or Infinity); a saved stance is always finite.
  - value.ts's disclosure, tax, income and lot reads (batch 6, 2026-12-15; 18702 replays, 2 seeds × 7 months ×
    4 copies): disclosureFor 1371 (holding.rs: a listing's paper with a roll and an occupancy alone, an open
    conversation's, a refused one, nothing sent: null 583, occ 86, roll 702), grossTaxYr 648 (holding.rs: the roll
    value and the cost basis under it, the appeal's `{ ...h, assessed }`, an abatement running, ended and none, the
    levy and the month missing, 0 on a lot), incomeValueAsIs 6138 (value.rs: each grade, a condIdx given and not,
    the street's rolls gone, 0 on dirt), lotStatementYr 2412 (value.rs lot_statement_at, new, now the body of
    lot_statement_noi_at: the car park and none, a site, the office rent and the fill missing), noiLines 6138
    (value.rs noi_lines, new, now the body of noi_mgmt: stabilised and as is, no feet, below zero; no `occOf`, a
    function does not cross), ownedHoldingNoiYrFromRec 444 (credit.rs: a building, a leased fee with a coupon, zero
    and none, a lot, a lot with ground broken), siteAtWork 1551 (mark.rs: the player's job, a firm's started, one not
    yet, two on one lot). rs-step refreshListings, holdingsMonth, tickFirm (126 replays) pass on the two refactors.
    The harness fails when TypeScript is nudged (grossTaxYr ×(1+1e-12), noiLines' stabilised vacancy +1e-6: 285 of
    882 replays differ). Findings: none differ. Note: TypeScript siteAtWork memoises each job list's earliest start
    by the array and its length (SITE_STARTS); a job edited in place at the same length reads stale there, while
    Rust walks the list each time. Not seen in the replays (each case reads a fresh state). TRAP: dealview.rs
    `disclosed` repeats holding.rs disclosure_for's test (it is `disclosure_for(..).is_some()`).

#### The paper (2026-12-15)

`engine-rs/src/actions/paper.rs`: stories.ts writePaper (every section: the deeds' arcs, the player's exits, block
and past, the street's obituaries, spin-offs and buyers, the skyline and almanac, stations, cranes and rezonings,
the numbers, the long shift and swans, gluts and squeezes, the league table, failed banks, tenant moves). A read: arms as in queries.rs. mix.ts districtLabelOf's WeakMap memo is a pure function of the parcel
table, so it is recomputed, not carried. The deed histories are a JavaScript Map (insertion order, the comps'
new deeds appended); every sort is js_sort_by; metres uses fmath cos and hypot.
Proof: test/rs-action/paper.mjs. A two-month game has no history, so the prep writes one (years on the clock, deed
logs on the player's block, near a station and across the city, comps already in the log and new, exits and what
followed, failed and spun-out firms with year-end equity, swans, a line, a rezoning, ten years of market history,
the delivery queue, failed banks, tenant moves, tall jobs, landmarks). 720 prepped states (3 seeds × 4 months × 60)
identical, every story kind reached (flip 4528, haircut 3188, curse 3619, stall 4031, convert 7588, short life,
after-built 1094, got-away 1517, dodged 1297, block crane 979 and default 1047, past 55, obituary 4672, spin-off
5971, buyer 355, tallest 720, oldest down 637, station 564, cranes 677, rezone 581, shift 1281, swan-on 695, glut
284, running out, leader 661, you-rank 528 both ways, climber 666, bank 1018, tenants 494, leave 438, sign 443);
rs-action 84 replays (2 seeds, 2 months, fuzz 3; one case a state, the prep's six copies on odd fuzz). storyRank is street.rs's (main). Nudged TypeScript (dollarPts' 4.5, one kicker) fails it.
Findings: none differ.

#### The leasing desk as actions (2026-12-15)

`engine-rs/src/actions/leasing.rs`: respondLOI, answerAsk, setAutoLease, setAutoCaps, setBuildingAutoCaps,
buildSpecSuites, blendExtend, buyOutTenants, replayed in test/rs-action.mjs (letters written as rs-step's
signAll writes them, countered, touring and final; tenants' asks; buildings on auto-lease; short cash).
respondLOI's Rust returns the message TS shows (respond.rs, `Ok(msg)`). `Outcome.keep`: a refusal on which TS
hands back its working copy (answerAsk's "no longer on the roll", respondLOI's struck-off letter) keeps the
state as the arm left it. Every action that answers on `cloneState` drops `monthReserve`, as the clone does.
One gap, by design: a pre-lease letter is priced as the building it will be (development); `action_json`
answers "no action" for one and the caller runs TypeScript.
- **Your sale book** (engine-rs `actions/sell.rs`, the sales session's; 2026-12-15): listForSale,
  setSaleInstructions, repriceListing, setBroker, setBrokerAll, and the negotiation, counterSale, counterBid,
  bestAndFinal, acceptBid, with actions.ts firmAnswer as `sales::firm_answer` (the firm's walk-away today, its line
  re-anchored on where it stands, its read and the room's, negotiation.rs buyer_answer, and only a number it can
  close at). rs-action's `salePrep` gives the player more deeds and puts some on the market (quiet, a campaign, a
  bid list from living firms, an offer from one), prices the offers off the building's appraisal, and leaves the
  firms flush or broke, with room to deal or not; each action draws six of its cases a state (`some`).
  TRAP: every success answers on a clone, and a clone carries none of the month's noted reserves (types.ts
  cloneStateRaw), so `sell::run` clears `monthReserve` first, before the firm's answer reads anything.
  TRAP: `listForSale`'s instructions are tested only when given (`null` is none), as `setSaleInstructions` reads them.
  2 seeds × 7 months × 6 copies: 4166 replays identical (listForSale 203 done / 469 refused, setSaleInstructions
  105/399, repriceListing 58/446, setBroker 341/139, setBrokerAll 110/58, counterSale 90/750, counterBid 125/283,
  bestAndFinal 76/186, acceptBid 109/219). The firm's answers are rare outcomes, so their if-outcomes were counted
  over four runs (the 73 ifs of the nine actions and firmAnswer, both ways). A firm's final counter is reached
  through an assembler's offer, whose limit is its `asm`. Not reached: acceptBid's retrade at the signing (its
  walk-away under the bid while it can still close at the bid, so its purse caps the walk and its cheque clears).
  - **acceptSaleOffer as the interface's call** (sell.rs, on sales.rs `accept_sale_offer`, the month's port): its
    checks read the state as handed and the port settles the clone's reserves itself, so `sell::run` does not clear
    them first for this one. Its prep adds lapsed offers, a package's close, a buyer gone from the street, a buyer
    able to close (flush, a clear year, room on its team, a signed contract), a short sale (a non-recourse loan in
    workout, priced about at the deed's worth), a facility with a balance left or not, a fund deed, a ground lease, a
    workout, and a long exit list. 2 seeds × 7 months × 6 copies: 277 replays identical (38 done, 239 refused);
    every outcome of its 22 `if`s reached but two that cannot happen (a short sale's deed always still carries its
    loan when the record is written, and a buyer rivalCanClose passed always closes in rivalBuys).
- **Your purchase** (engine-rs `actions/purchase.rs`, the sales session's; replayed by rs-action as `executePurchase`).
  A price that is not a finite number is refused first in both engines (#1430: "That price is not a number. Nothing
  closed."), so a NaN market read never books a NaN basis or a NaN books line; a street book's or take-private's leg
  refuses its whole closing with it.
  This is actions.ts `executePurchase` with `withinAdvanceCap` (mod.rs `advance_cap_refusal`), `execute_purchase`
  public in the crate for the buying actions and the corporate session. It covers:
  - the refusals: a city ground lease, a civic lot, an unknown lot, a deed you own, a crane on site, a desk that
    will not lend, the fund or the sponsor short;
  - the fund's share and the call on commitments, a co-share's split books, the broker's fee;
  - the seller: a firm (transfer.rs `firm_sells`), a desk holding a failed firm's deed, a receiver's listing, or
    the register (`owner_sells`);
  - the holding with the house rules, the desk's loan (balloon.rs `originate`), the 1031 it completes;
  - the paper: the listing's or an approach's roll, or one drawn (playernotes.rs `settled_roll`, now crate-public
    with the distress flag and the fund's deposits, `move_deposit_of`, `take_street_listing_of`);
  - the desk's REO true-up and surplus, the news, the deed ledger's plan, a half-built job taken over;
  - the LPs' allocation record and the tape.
  rs-action's `purchasePrep` gives a fund (a split, all of it, short, near its cap), a sponsor flush or short, 1031s
  open, listings with paper or none and without a grade, distressed, REO with a surplus, half-built jobs,
  approaches with paper, house rules, landmarks, the city's lots and ground leases, works on a deed, and a failed
  firm whose deeds a desk holds; `purchaseCase` draws eight purchases a state, a civic lot now and then. 2 seeds ×
  7 months × 4 copies: 448 replays identical (166 done, 282 refused); the 46 `if`s counted, every reachable
  outcome reached.
  - TRAP: the tape reads the deed as yours once it is (rawMarketAppraisal: ownedValueParts). `record_comp` would
    stop at tape.rs's "not ported" on your own deed; `record_comp_own` with your own mark (credit.rs
    `owned_value`) is what playernotes.rs `take_deed` does too.
  - TRAP: TypeScript buys on a clone, which carries none of the month's noted reserves (types.ts cloneStateRaw):
    `uncapped` clears `monthReserve` on its copy before the closing reads anything.
  - Unreachable:
    - the co-share books of an entity deal (`entity` sets the split to 0);
    - a desk that will not fund what it quoted, or funds a different amount (`buy_quote` and `originate` size
      alike);
    - a deed with no holder after the closing;
    - a negative deposit balance on paper (the quote's deposits are the same roll's);
    - withinAdvanceCap's refusal (a purchase the fund cannot pay is refused first, and the call on commitments
      covers the rest, so the GP advance does not grow).
- **A bid on a listing, and off the market** (engine-rs `actions/buying.rs`, the sales session's; replayed by rs-action
  as `buyListing` and `buyOffMarket`). It reuses the listings session's buy.rs `talk_on`, `read_of`, `cold_on_deed`
  and offmarket.rs `submit_blind_bid`, `shut_door_with_owner`, `cold_refusal`, and their rs-action states (`buyPrep`,
  `offPrep`).
  - actions.ts buyListing. The checks run in order: the listing, a holder who will not take your call, a real number,
    the equity against what you can fund (buy.rs `buy_quote`, credit.rs `fundable_now`), and one offer a month. Then the
    seller answers on its own line, acquire.ts sellerNeeds (`seller_needs`: your talk on the listing, its floor, the
    best standing offer a firm has made, tapetalk.rs `standing_top`, and its read). At or over what it needs and its
    floor, the deed closes (purchase.rs `execute_purchase`). Under it, the seller says what it would take and how many
    firms have offers in, and the ask stands (`{ refused: true }`). `bidPrep` adds offers made this month, a listing
    the table does not know, and the purse short or flush. 2 seeds × 7 months × 4 copies: 448 replays identical (166
    done, 282 refused). Every outcome of the 12 `if`s of buyListing, sellerNeeds, talkOn and coldOnDeed is reached but
    one that cannot happen (a refused bid's listing is always still there to mark).
  - actions.ts buyOffMarket. The owner's ask is taken at or over it; a blind bid goes where it asked for one
    (submitBlindBid). Your number is put to its floor (actions.ts ownerFloor): over it, the deed closes; within its room,
    or to a holder who holds, the owner holds its ask; further under, the door shuts (shutDoorWithOwner). Its prep adds
    lapsed asks and calls with neither an ask nor a floor. 2 seeds × 7 months × 4 copies: 948 replays identical (244
    done, 704 refused); all 11 `if`s reached both ways.
  - TRAP: the purse and the quote read the state as handed; the seller's answer reads TypeScript's clone, so
    `monthReserve` is cleared between them.
  - TRAP (as offmarket.rs says): where a holder hangs up, the approach in the state is the hang-up's copy, so
    buyOffMarket's `delete na.ask` does not reach it; the news reads the door's own cold date.
#### The firms' reads for the screens (firms, 2026-12-15)
`engine-rs/src/actions/firmreads.rs` and `actions/peers.rs` hold group (b)'s firm side, as action_json reads:
- rivals.ts: marketAppetite, gradeOf, rivalCondition, assetGrade, markRival, livingRivals, firmEntryPitch,
  positionOf (with the parcel table and without);
- firm.ts: firmName, firmShort, generateFirmName;
- firmLog.ts: movesOf, streetMoves;
- firmMind.ts: mindOf, capitalLabel, planWord, mandateLine;
- firmCapital.ts: firmCapital, firmMilestonesHit, nextFirmMilestone;
- standing.ts: firmTier;
- firmCard.ts: beliefRows, cardLines, latestPlan;
- peers.ts: cityRankings.
A firm is passed as its id, and a firm not on the street reads null.
**How they were checked.** test/rs-action.mjs replays them on states that vary:
- the firms: a mind or condition index missing, a repositioned deed, a failed firm, the dry-powder record, a
  fund's size and deployment;
- the player's standing: lender files, clean and forced exits, a fund live, failed, returned or paid in kind,
  milestones;
- the street's diary and its latest buys;
- the beliefs: some firms' or all missing;
- the peers: the month moved past the record, so the projection runs; the nation's series missing; a short
  history.
**Shared code and data.**
- `monthclose::firm_capital_read` is the one copy of firmCapital's pillars: the year mark's tier and the screen's
  readout both use it.
- `peers.rs` reads src/data/peerCities.json, compiled in (`include_str!`).
- The tables CAPITAL_LABEL, MILESTONE_LABELS, FIRM_FIRST/SUFFIX, PLAN_WORD and CLASS_WORD come from the engine
  (tools/rs-tables.mjs). firmCard joins the harness bundle (test/entry.mjs).
**Owned elsewhere.** The rest of standing.ts and reputation.ts is month close's (actions/standing.rs).
returnsToDate is loan month's. competitorOpeningRange is setup (group c), and it returns a function.
- **Reads from the sale desk and the month bar** (engine-rs `actions/deskreads.rs`, the sales session's; replayed by
  test/rs-action/deskreads.mjs, `read: true`): actions.ts quietFeeRate and saleFeeRate (month/sale.rs), counterTakeOdds,
  and sim.ts opportunitiesStop, monthCashBit and firmBookStress. The states have the street's record of you, deeds on the
  market marketed or quiet or not, fund deeds, each of the book's conditions as often as the others, a town whose firms
  are all gone, and the clock's stop setting. 2 seeds × 7 months × 4 copies: 2584 replays identical; all 13 `if`s reached
  both ways. counterFrom, saleExchangeNote and firmOverheadMonthly are #1410's. Not here: saleExchangeLadder (it reuses
  #1410's exchange note once that lands), sim.ts stopRule (a closure over attentionItems, phase 5), and restoreCuts (it
  rewrites the parcel table, not the state).

#### value.ts's reads for the screens (firms, 2026-12-15)
`engine-rs/src/actions/valuereads.rs` holds value.ts's reads, under the split with loan month (they took a
holding's income, occupancy and asks, and buildTier):
- **The building's quality:** buildingGrade, buildingScore, condScore100, scoreCard, condIdxOf, condWear,
  gradesAt, initialCondIdx, partDueM, partEffAgeM, partLifeM, roofLeaking, specOfGrades, capPlanBillMo,
  renovationCost, plateEfficiency, rentableRatio, rentableSf, rentableFromSpec.
- **The land, the marks and the net worth:** resolveRec, bareLandRec, landPsfNow, landPricesFor,
  collateralAsIs, isVacantLandLoanCollateral, leasedFeeValue, netWorth, portfolioMark, ownedHoldingValue, propertyTaxYr;
- **The value bridges:** valueBridge and marketValueBridge. appraise::holding_value_parts and
  credit::owned_value_parts are the one copy of the appraisal: holding_value and owned_value read their `.value`.
buildingScore on a screen reads the deed's recorded condition (streetCondIdxAt on the whole state). The score
context's unrecorded read is scoreCard's.
**How they were checked.** Replayed in test/rs-action/valuereads.mjs on states that vary a holding's condition,
the street's record of a deed, buildings delivered at each spec and age, the stock vintages and the tier context,
ground leases (with rent and without), and the year's appraisals.
**landRead, whole (its own PR).** `land::Opt` now carries the whole LandOption (V − K, V, K, the trigger V*, β, σ,
δ, the use), and `land::land_read_whole` the whole LandRead. The scheme is `residual_scheme`'s (every use's bid
and working, the as-built records), with its upkeep. The hot path keeps its shape: `residual_core` stores the
option's other fields, which it already computed, and nothing else.
**How landRead was checked.** It was replayed with every winner reached (builder, holder, sales, texture), ripe and
waiting options, and lots with no scheme. rs-shadow (3 months × 550991 and 12007), rs-step (refreshLandQueue,
tickLandComps, refreshDevelopmentFeasibility) and rs-runner all pass.
**Runner timing for landRead** (12 months, 550991, interleaved): base 71.0 s and 67.0 s, with it 73.7 s and
67.7 s. The means are 69.0 s and 70.7 s, within the run-to-run spread (the base alone moved 4 s).
**Finding:** engine-rs has two collateral_as_is, in networth.rs and monthclose.rs (owners: month close and
loans). The replay used networth.rs's.
#### The cast (storyline.ts headliners, 2026-12-15)
`engine-rs/src/actions/storyline.rs`: headliners (the roles nemesis, neighbour, high-flyer, circling and upstart, then
the biggest books to `max`), with arcOf, whyLine, comingFor and plans.ts firmPlanLine (bestPlan with the view
planValues makes when handed none, as firmreads.rs latest_plan builds it, on resolveRec's record). The firm itself
(`r`) is the state's rival as it serializes. labelOf is queries.rs's and beatsBetween stories.rs's; storyline.ts has
no other interface read. Its marketAppraisal is tape.rs market_appraisal_as on a deed not the player's, and
planning.rs market_appraisal (which writes) on a copy where a firm's deed is the player's.
Proof: test/rs-action/storyline.mjs (ties, your defaulted paper in a firm's hands and filed on, deeds and jobs on the
player's block, credit booms and crunches, distress on the tape, stress, upstarts, uncalled money, called-home and
heirs' sales, planned holds, balloons, half-assembled blocks). 270 prepped states identical (3 seeds × 6 months ×
15), every role and every living firm's arc reached (crisis 134, strained 121, raising 135, deploying 268,
overreaching 170), every coming line (filed on 20, holds your loan 77, the plan 1495, must sell 398, planned hold
118, balloons 1212, assembly 50, tops out 172, LP money 94); rs-action 180 replays (2 seeds, 2 months, fuzz 3; max
6, 5 and 2). Findings: none differ.

#### The interface's calls into the engine (inventory, 2026-12-15)

The month is not the whole engine: the screens call `src/engine` directly.
Counted on main at 7d8714c63 (`tools`-free script: every value a file outside
`src/engine` imports from it; 228 files): **681 symbols from 85 modules.**
"In Rust" below means engine-rs has a function of the same snake_case name: a
proxy, checked by hand for the actions (a same-named Rust fn can be the firms'
version of the rule, e.g. `deed_in_lieu` is rivals.ts's).

| group | what | symbols | TS lines (own bodies) | same-named in Rust |
|---|---|---|---|---|
| (a) actions | what the store dispatches (src/state/store.ts): buy, sell, lease, finance, develop, raise, funds, notes, zoning | 115 | 4,905 | 9 fns (772 lines) |
| (b) queries | values, quotes, statements, views the screens read | 436 fns | 6,950 | 187 (3,146 lines) |
| (c) creation and load | newGame 170, firstListings 68, initEcon 317, normalizeParcels, migrateHolderIds 116, restoreCuts, save.ts | 17 fns | 839 | 0 |
| (k) constants | labels, tables, setup options | 89 | — | — |

**(a) The actions already ported whole** (the month's auto-play calls them):
acceptSaleOffer (portfolios.rs/sales.rs), respondLOI (respond.rs), answerAsk
(autolease.rs), drawLoc (credit.rs). The rest, ranked by the share of the
engine functions each reaches (three calls deep) that Rust already has:
75-90%: refinance, refinanceFacility, openFacility, counterSale, counterBid,
requestForbearance, listPortfolio, acceptPortfolioBid, acceptPrivateBorrowQuote,
the leasing setters (setAutoLease, setAutoCaps, setBuildingAutoCaps);
60-75%: approachOwner, buyListing, buyOffMarket, deedInLieu (player's),
contestLandmark, fileVariance, fileTaxAppeal, repayFacility, releaseFromFacility,
the notes desk (buyNote, sellNote, fileOnNote, discountedPayoff), paydownLoan,
payOffLoan, placeMezz, buyRateCap, offerTakePrivate, buyPortfolio, recapBuyout,
leasehold (sellLandLeaseBack, buyLandBack), negotiate, acceptCounter,
startDevelopment, startAdaptiveReuse, demolish, bestAndFinal, acceptBid;
under 60%: assembleLots, counterOffMarket, closeDeal, raiseFund, callFundCapital,
closeRaiseNow, jv (sellStake, buyOutPartner, fundTakesSiteShare),
proposeBuildToSuit, startProgram, setOpsPolicy, applySplitFeatures;
and ~25 setters and declines with no Rust callee at all (setBroker, delist,
declineSaleOffer, setSaleInstructions, setStance, setOps, setFlats*, setMinLeaseSf*,
setLeasingHold, cancelRaise, pullGroundOffer, delistPortfolio...), each a few
lines of field writes. Store-dispatched reads (attentionItems 649 lines,
portfolioMonthlyCF, yearReview, periodRecap, goalVerdict) belong with (b).

**Order.** (1) The entry and its proof: `action_json(name, args, state)` in
engine-rs, and an rs-step-style replay that runs the TS action and the Rust one
on the same fuzzed states, comparing the state and the returned value (or the
refusal). Prove it on the setters first: no rule to port, so a failure is the
harness. (2) The actions whose pieces are in Rust, each its own small PR. (3)
The large ones (buying, assembly, build-to-suit, portfolio sales), after their
pieces. (4) (b) as reader arms, screen by screen; (c) last (newGame and
firstListings are world generation; save.ts stays TypeScript in the browser).
Nothing is wired into the interface until a group is whole.

**Who.** Each action goes to the session that owns the pieces it reuses:
selling, listing, brokers and offers → the player's sales session; buying,
approaches, negotiation, assembly → listings/corporate; debt, facility, line,
workouts, private credit → the loans sessions; leasing answers and setters →
whoever owns leasing (respond.rs, autolease.rs); development, programmes,
build-to-suit, demolition, ops → dev/city; portfolios, take-private, notes,
street books → corporate; funds, raises, JVs, recaps, leaseholds, tax appeals,
zoning, the setters and the harness → month close.

#### (c) creation: a new game in Rust (creation, 2026-12-15)

`engine-rs/src/creation/`, entry `creation_json(name, args, state)`: one of newGame's steps on a state, or one of
its pure pieces (state "null"). sim.ts `newGameStepHook` names the steps (off in the game). Proof:
`test/rs-newgame.mjs` replays each ported step on the state TypeScript handed it and compares the whole state;
the matrix is seeds x city sizes (hamlet..giant) x every setup the start page sends (none, default, sandbox,
inheritance, prefunds, a firm name, the clocks, the options off, rival capital, garbage), plus a game with no
parcels. CI runs hamlet and city.

Slices (each a PR): 1. the harness, normalizeSetup, generateFirmName, shortFirmName, stockFromParcels,
restampOpeningHistory, the opening news (done, #1372); 2. initEcon (open_game: the literal, the setup's flags, initEcon with
the pre-history and the opening rents' q solve; the literal's banks are handed in until 3); 3. done (creation/lenders_open.rs); 4. done (creation/composition.rs, rivals_open.rs); 5-8 done (minds and lives, the opening surveys, reconcileDemand, the books restruck); 9 ported, pending (below); 11 (firstListings): its steps named (newGameStepHook); migrateHolderIds (the guard), cityLoanScale, playerSpace, noteFirmLive0, the books marked and trimmed, ensureTeams done; growOpeningHouseholds (with households.ts seedHouseholdRegister, in month/households.rs) done; registerMix, seedOpeningPipeline (creation/pipeline_open.rs: the builders, their frames backdated through breakCityGround's opening branch, their plans on file, each decided on the market of its month), openingFirmReviews and the opening refreshListings (listings.rs refresh_listings_opening) done, so every step newGame and firstListings name is replayed; 12: normalizeParcels and restoreCuts done; the load (save.ts migrateSaveState on a v40 save: unpackHouseholds with mendPeople, regrowEconomy's growCols, ensureStreams, the life anchor, the sales tape's start, the module memory a save drops) done, proved by test/rs-load.mjs; an older save is refused in Rust and migrates in TypeScript; migrateHolderIds is a pre-v2 save's migration (a new game opens at HOLDER_IDS_V and it returns at once), left with save.ts in TypeScript; 3. initLenders + publishOpeningPrices (a new file,
not lenders.rs); 4. initRivals; 5. ensureHolderLives; 6. the opening cap and land surveys; 7. reconcileDemand;
8. settleOpeningRates + restrikeOpeningBooks; 9. inheritPortfolio; 10. the whole new_game in one call;
11. firstListings; 12. restoreCuts, normalizeParcels, migrateHolderIds.

TRAP (found in slice 2): **serde_json's `Map` sorts its keys** (the crate does not enable `preserve_order`). A
state or a map built with `json!` and read typed comes out with every JsMap in alphabetical order, and a later step
walking it (simulateHistory's draws over `Object.keys(econ.rentIdx)`) takes its draws in the wrong order. The
values matched everywhere else, so only the rents moved. creation/ writes what it builds as JSON text in the
engine's order (`econ::obj`) or sets typed fields; rs-newgame fails where Rust holds a map's keys sorted and
TypeScript does not.

BLOCKER (found in slice 9): **the opening street**. syncStreetRolls on a town with no street rolls grows it
(streetRolls.ts growOpeningStreet): twelve years of tickStreetRolls and tickStreetFlats with the module flags
`growing` and `openingRef` set, then the rents, concessions and occupancy read off what grew. month/streetmonth.rs
and flats.rs run with both flags off. inheritPortfolio (slice 9) and firstListings (slice 11) both reach it; the
growing mode has to be ported into the street's month (about eight branches) before either can be replayed.

OPEN ITEM (phase 5, the desktop app): **saves from older versions**. Rust reads back a save this version wrote
(creation/load.rs load_save, v40) and refuses an older one; save.ts migrateSaveState's migrations of older saves
stay in TypeScript. To decide before the switch: whether an old save loads through TypeScript once and is then
re-saved at the current version (Rust never meets an old one), or whether the migrations are ported.

FINDING (slice 12): mix.ts deriveMix memoises a "mixed" lot's derived mix by bbl in module memory (DERIVED) and
never clears it, so a second town opened in the same page session reads the first town's mix for a bbl both share
(bbls repeat between generated towns). No generated town has a "mixed" lot, so only an old table can reach it. Rust
keeps nothing between tables. rs-newgame checks normalizeParcels on the first town of a run only.

Known limit: normalizeSetup's firm name is cut at 48 UTF-16 units; a cut through a surrogate pair leaves a lone
surrogate in TypeScript, which a Rust String cannot hold (it becomes U+FFFD). The start page's input never sends one.

#### The phase-4 runner: the month's own glue in Rust (corporate, 2026-12-15)

The month is sim.ts `tickMonthSteps`: about 90 steps in a fixed order, the conditions around some of them (a
quarter, a January, a first month), two locals carried between steps (`drawnAtOpen`, `nw`), the bookkeeping
between steps (the insolvency clocks, the liquidity notice), one yield point (the firms' turn), and the stretches
still in TypeScript (`viaTs`, `monthMark`, #1318). The runner ports that glue. It does not port any step.

What it is:
- `month::runner`: one table, `MONTH`, the month in sim.ts order. Each entry is a step name, a kind and a
  condition:
  - kinds: a ported step (run_step's arm), a glue block ported here, or a TypeScript stretch, named as its viaTs
    or its marks name it;
  - conditions: always; `month % 3 == 0`; January after the first month; "no stockVintage, or January"; "no
    assessRoll, or January"; "no bandStamp, or January"; cash below zero.
- `tick_month(s, ctx, from) -> Stop`. It runs the table from `from`: each ported entry in place, checking its
  condition, until it meets a TypeScript entry. It returns that entry's index and name, or the month's end.
  `ctx` holds the locals (`drawnAtOpen`, `nw`) and the yield ("firms"). The caller runs the TypeScript stretch
  and calls again with the next index. Wired into nothing in the game.
- `month_ts_left()`: the table's TypeScript entries, in order. That is the list the sessions shrink, as
  test/rs-gaps.mjs measures it from the TypeScript side. A port flips its entry from TypeScript to ported; the
  table, sim.ts's viaRs and the runner change in the same PR.
- The glue ported here, each as a named block proved on its own (rs-step, with a PREP):
  - `monthOpens` (already a step);
  - the insolvency clocks: underwaterMs/insolventMs, the three-month notice, the two-year end, insolventMs reset.
    The seizure itself is the chief of staff's `insolvencyMonth`, a TypeScript entry until ported;
  - the liquidity notice (vacant floors against cash and line, every sixth month);
  - the quarterly reputation pair's condition, the January tax, and the first-month stamps.
  - The month's opening fix-ups (freshMonthViews, restoreCuts, setRivalAdjacency, migrateEconomy) and its close
    (forgetMonthViews) are module memory and save migration. They stay TypeScript until phase 2 holds the state.

The proof, `test/rs-runner.mjs`:
- It plays N months in TypeScript and records the state at every boundary between a ported stretch and a
  TypeScript one (the hooks monthStepHook, monthMarkHook).
- At each boundary it starts the runner from TypeScript's state there, with the same ctx, and checks that it
  stops at the same next boundary with the same state.
- Every ported stretch of the month is checked as one Rust call, conditions and order included. Seeds 550991
  and 12007, 12 months (a January, quarters, an August), in CI's replay job once it is fast enough.
- The reference is rs-drive with the state held (#1318). rs-runner adds the runner's order and conditions; the
  steps themselves are already proved.

The order of PRs:
1. this section;
2. the table, `tick_month` and rs-runner, with every inline block a TypeScript entry;
3. the glue blocks one by one (the insolvency clocks, the liquidity notice), each flipping its entry;
4. as each session lands a port, its entry flips in its own PR.

When `month_ts_left()` is empty, the month is one Rust call (phase 2's crossing once a month).

PR 2 (corporate, 2026-12-15): `engine-rs/src/month/runner.rs` (MONTH: 96 entries, 10 still TypeScript after main ported tickNotes, maybeSellYourLoan and refreshListings),
`tick_month`, and the wasm calls `month_run(state, ctx, from)` and `month_table()`, with `test/rs-runner.mjs`.
Results:
- Seed 550991, 12 months: every stretch matches (the table's order and conditions, the state, the stop, and
  drawnAtOpen, the line's memo and nw).
- Seed 12007: matches until month 10, then differs at tickLandSurvey. That is the RESERVE trap below, not the
  runner.
- `--levered` 550991 differs in month 1 at tickStreetRolls: the player's levered deeds' held books (heldBooks
  ask, heldTenants). rs-shadow shows the same on that one step, so it is the step's port, not the runner.

TRAP: **the line's memo (credit.ts locMemoOf) is module memory as well**. The runner carries it in `ctx.locMemo`
from holdingsMonth to debtClaims. The harness hands it in at a stretch's start from TypeScript's memo. Once the
stretches before holdingsMonth are Rust, the memo has to be produced in Rust, or kept in the state.

TRAP found while preparing this (2026-12-15): **module memory a later step reads**. rivals.ts RESERVE is each
firm's reserve, noted at the opening of tickRivals' firm loop and read for the rest of the month (reserveOf). It
lives outside the state, so a Rust step after it (tickLandSurvey's landMaxPrice, through fundablePlan) computes
the reserve fresh. Seed 12007, month 10: firm r39 bid $0 in TypeScript and $82,504 in Rust on one lot, and the
survey printed a different land level. TypeScript on a fresh copy of the state prints what Rust prints. Every
memo the month keeps for later steps has to live in the state, or in Rust once the state does. memoCheck does
not cover this one.

TRAP (corporate, 2026-12-15): **the month's tenant names (leasing.ts NAMES_IN_USE) live outside the state.**
pickName avoids every name in the set, which is built at the month's first name from the rolls, holdings and seekers
and never pruned, so a tenant who left mid-month keeps its name taken. Rust mirrors it (draws.rs `Names`, kept by
the caller), but neither side holds it in the state: a crossing between two naming steps rebuilds it, and a departed
tenant's name could be drawn again. Not seen in a replay (rs-drive --held is clean for 12 months on both seeds).
Left until one shows it; the fix then is the month's set in the state, or the month's departed names.

- Your book sold whole (corporate, 2026-12-15): portfolio.ts `listPortfolio`, `delistPortfolio`, `repricePortfolio`,
  `counterPortfolio`, `acceptPortfolioBid` and the schedule they read, `portfolioSettlement`; portfoliosale.ts
  `listStreetPortfolio` and `withdrawPortfolio`. In `engine-rs/src/actions/portfolio.rs` on the action entry, proved in
  test/rs-action.mjs (each seen done and refused, every refusal reached; the close with the fund's book and its tax,
  the pool repaid through its floor, an assembled site's lots, the 1031). `buyPortfolio`, `offerStreetBook`,
  `acceptStreetBook` and `offerTakePrivate` follow on sales' `execute_purchase` (#1384). TRAPs:
  - portfolioSettlement walks the facility on a COPY (TypeScript's shallow view): Rust puts the copy on the state
    for each leg's `saleProceedsToSeller`, the state's own back after.
  - TypeScript records each deed's comp while the deed is still yours, so the tape's raw appraisal is the owned one
    (value.ts ownedValueParts): Rust passes `credit::owned_value` as `record_comp_own`'s `own_mv`, as playernotes.rs
    does (tape.rs panics on the unported path otherwise). Any action that writes a comp before the deed leaves.
  - An action TypeScript runs on a clone hands back a state without `monthReserve` (types.ts cloneStateRaw drops
    it); one that works in place keeps it. action_json drops it for every action that goes through, unless the arm
    says `Outcome.keep` (listStreetPortfolio and withdrawPortfolio work in place).
- The firms' turn split (corporate, 2026-12-15): the stretch sim.ts held in TypeScript from the yield to the end of
  the firms' window is now the yield alone (runner.rs `firmsYield`: the helpers seed TypeScript's land memo and write
  nothing to the state), then `tickRivals` as a viaTs (firms' port flips it), then tickRivalAssembly,
  tickRivalTakeovers, tickCorporate and tickOffTape held in Rust. The window (rivals.ts withFirmWindow, leasing.ts
  withConveyedMemo) stays around them in TypeScript: its caches are memo-checked against a fresh read, so they are
  TypeScript's speed, not a stretch of the month. rs-runner and rs-drive --held pass 12 months on both seeds; the
  held drive crosses 192 times a seed for 12 months, from 432.
- **Stays as interface data (not ported; `tools/rs-interface.mjs`'s remaining count can leave these out).** Functions
  the interface imports from src/engine that compute nothing: they hand back catalogue entries whose labels and
  blurbs are words for the screen, and the UI can keep them when the TypeScript engine retires.
  - products.ts `productOf(key)` and `productsForUse(use)`: the product catalogue's own entries (PRODUCT_TYPES).
    Rust holds the numbers the pro forma reads (land/products.rs), and `layoutProduct`, which computes, is ported.

- The street's books bought (corporate, 2026-12-15): portfoliosale.ts `buyPortfolio`, `offerStreetBook`,
  `acceptStreetBook` in `actions/portfolio.rs`, each deed conveyed by sales' `execute_purchase` (all or none), a
  desk's REO deeds settled with the desk, the package applied to a live 1031. rs-action: each done and refused.
  TRAP (closed by sales in #1384): `execute_purchase` at a NaN price (a jittered market pricing a deed at NaN) wrote
  the holding through `json!`, which dropped a NaN `assessed` that TypeScript keeps as null; costBasis and assessed
  are now set on the struct.
  A book with a deed priced at NaN is refused whole (#1430: executePurchase refuses a non-finite price in both
  engines), so rs-action asks every book.

- A firm taken private (corporate, 2026-12-15): takeprivate.ts `offerTakePrivate` and the closing it runs (`runClose`:
  each deed by sales' `execute_purchase` at its share of the real-estate price, on the cheapest desk that will lend
  (`bestProduct`) or cash, its transfer tax funded and capitalised; the firm's paper repaid at par and the firm
  retired from the street), in `actions/takeprivate.rs`. month/takeprivate.rs's quote now carries what the closing
  reads: the deeds' rows (address, value, land) in the quote's order, the deposits that come across, and why it is
  not for sale (takePrivateQuote's refusals with blockers). rs-action: 1120 replays identical; rs-step on
  tickTakePrivateApproach and tickRivalTakeovers unchanged. TRAP: a board's no is a clone of the state the offer was
  made on, and answers `{ refused: true }`: the entry keeps monthReserve on an answer, so the arm drops it itself.

### Phase 5 — what Rust unlocks (after the port)

- **Firms on many cores, one copy of the state** (option 2 without the copy
  that held it to ~1.4–1.5x in JavaScript), natively in the desktop app
  (rayon). The HTML file opened from disk gets no shared memory, so there it
  stays single-copy, as today.
- **Data layout**: the indexes as integer ids and flat arrays (the 20x the
  kernels measured in `tools/lang-bench/`), now native to the language.
  First step (2026-12-15, the sales session): the key index of `JsMap` (every parcel, built and merged lookup) and
  TownSnap's trade-area memo hash with FxHash (`engine-rs/src/fxhash.rs`) instead of std's SipHash, which took ~0.5
  s of a 3-month held run's Rust time. Both maps are read only by key, never iterated, so no number can move
  (rs-drive and rs-shadow identical). The held Rust steps, median of three: seed 550991 5.56 → 5.10 s, 12007 5.49
  → 4.71 s.
- **Land prices kept per market** (month/value.rs LandPx, the sales session's, 2026-12-15; built on market_of's memo).
  LandPx memoised value.ts landPsfNow's price per LandPx, and one is made at nearly every call site, so the memo died
  young. A market market_of makes now carries a number (Market.gen, not serialised), and the prices struck on it are
  kept by that number and the lot's kernel inputs (rec_buf, bit for bit) for every LandPx made on it, the last four
  markets' at a time. The price is a pure function of those two, so no number moves. Held Rust steps, median of three
  against market_of's memo alone: seed 550991 5.26 → 4.92 s, 12007 5.22 → 4.53 s; rs-drive --held --split and
  rs-shadow identical.
- **The held state's views** (engine-rs `month/heldviews.rs`, the sales session's, 2026-12-15). value.ts keeps the
  blocks' skyline (corniceDatum, per block, built at the first read) and the town its trade areas read (drawSnap and
  its memo, DRAW_ON) for as long as the state object lives in its month; a Rust step rebuilt both at every step. The
  state held in Rust (month::hold_json) is one object while held, so its views are kept keyed to the hold (a generation
  every hold bumps) and the month: the skyline block by block at the first read, the town at the step's first
  TownSnap, shared by the stretch's steps with its trade-area memo. A re-hold starts them afresh; a lot split drops
  the town (lots::forget_table); any other state (a replay's own JSON, a copy a step makes) reads as before. Held Rust
  step time, 3 months, median of three: seed 550991 5.50 → 3.94 s, 12007 5.04 → 3.75 s; rs-drive --held (3 months
  × 2 seeds with --split, 12 months on 550991, --levered on the loans' steps) and rs-shadow identical.
- **A firm's founded mind kept** (month/mind.rs mind_of, the sales session's, 2026-12-15). A firm with no stored mind
  had it founded anew (foundMind: its draws hashed from the seed, its principals' names and ages) at every read, ~0.5 s
  of a held 3-month run. foundMind reads the seed, the month and the firm's id, capital, target leverage, birth, fund
  vintage, founder and classes, nothing else: the minds founded are kept by exactly those (numbers bit for bit), so
  no number moves. Held Rust steps, median of three: seed 550991 5.53 → 5.16 s, 12007 5.04 → 4.79 s; rs-drive
  --held --split and rs-shadow identical.
- **The firms' turn without a TypeScript stretch** (sim.ts, runner.rs; the sales session's, 2026-12-15). The yield
  as the firms' turn opens (`yield "firms"`) was bracketed by monthMark "ts"/"rs" so that helper threads could read
  the state and warm TypeScript's land memo, which changes no number (test/helpers-determinism.mjs). A month held in
  Rust prices in Rust and never reads that memo, so the marks go: the yield reads and writes nothing, a caller with
  helpers reads the state for them inside viaTs("firmsYield") (tickMonthWith), and a month held in Rust (rsDrive's
  mark hook) skips them and keeps the state held. runner.rs drops ts("firmsYield"): monthSetup is the month's one
  TypeScript entry (creation's). rs-drive --held --split (550991, 12007 × 3) identical, one mark crossing a month (at
  its end); rs-shadow, rs-runner and rs-gaps as before; helpers-determinism's one thread and three helpers still
  give the same hashes. (Its "in place" run, `owned`, differs at months 2-3 on main too: a finding for its owner.)
  Rust has no land memo of its own yet (landPsfNow's): a pure-performance one, keyed on the lot's kernel inputs and
  the market, is the next speed item on that path.
- No garbage collector: the ~10% of a month it takes today goes.
- **The held month's speed (the switch-on cannot ship slower than TypeScript; sales session, 2026-12-15).**
  Measured on the rs-drive `--held` path (3 months, wasm typed build, a timer on every Rust call, JSON and GC). On
  main the Rust-driven month ran 2.4–2.6x TypeScript's time (seed 550991: TS 4.1–4.3 s, driven 10.0–10.9 s; 12007:
  3.5–4.0 s vs 9.1–9.2 s). Ranked:
  1. Crossings, about 68% of the excess: 14 a month, about 200 ms per round trip of the 4.7–5 MB state (JS stringify
     with rsReplacer 97 ms, 64 ms without the replacer; Rust parse ~30; Rust serialize ~25; JS parse 14; patchInto 35).
  2. Rust's compute slower than TypeScript's on some steps, +1.5–2.0 s per 3 months: reviewTape 1.9–2.3x,
     refreshDevelopmentFeasibility 4x, tickOffTape 2.7–3.2x, tickBrokerSurvey 3.4–4.5x, syncStreetRolls,
     annualAppraisals and tickLandSurvey 3–7x; tickStreetLoans, tickStreetRolls, tickHouseholdRegister and the econ
     steps are faster. The same step twice on one held state: tickBrokerSurvey 109 → 52 ms, reviewTape 104 → 66 ms
     (views rebuilt per step, where TypeScript keeps module memos across steps).
  3. Not the cause: GC (0.33 s driven vs 0.29 s TS); the build profile (opt 3, fat LTO, one codegen unit: −6% on
     the Rust steps, and a 9.5 min build).
  - **PR 1, the avoidable crossings** (rsDrive.ts, sim.ts): the month's opening mark moves before monthOpens (the
    line drawn at the open is read first; the turn of the month does not move it); holdingsMonth and debtClaims run
    on the held state with their arguments (`HELD_ARGS`: module memory and a local, never the state); tickSplits gives
    the state back only in a month that recorded a lot. 42 → 12 crossings per 3 months; driven 8.0–8.3 s and 6.4–7.0
    s (1.7–1.9x TS). rs-drive (with --split, and --levered on the loans' steps), rs-shadow, rs-runner and rs-gaps as
    before.
  - Next: a cheaper crossing (stringify without the replacer function; a patch of what moved), then step views kept
    across held steps.
- **Not engine calls; they stay where they are** (the interface's calls that are not ported as actions):
  lotsplitGeom.ts applySplitFeatures (map drawing: the GeoJSON parcel features cut for the map, no game state in or
  out; it stays with the interface and the map, which move to the game engine); sim.ts stopRule (a closure over
  attentionItems: phase 5's switch layer); sim.ts restoreCuts (load-time parcel-table work: creation).

#### The TypeScript game's numbers already differ by browser (listings, 2026-12-15; decided by the chief)

The browser's V8 does not compute `Math.exp`, `log`, `pow`, `sin`, `cos`, `atan`, `cbrt`, `expm1`, `log1p` and
`log10` as Node's does. Measured on 20,000 inputs, Chromium 158 against Node 22's V8 12.4: exp differs on 1,924,
pow on 1,934, sin on 698 and log on 182, each in its last bits; sqrt and hypot agree. So the TypeScript game already
gives slightly different numbers in different browsers and browser versions, and a saved game does not replay
the same on two machines. The Rust engine uses its own math (fmath, ported from Node's V8: test/rs-math.mjs) and
gives the same numbers on every machine.

Decision: accept it. Do not port fdlibm to TypeScript, because the TypeScript engine does not outlive the port.
Every CI and Node proof stays exact, bit for bit against Node's V8, with no tolerance. The one exception is the
interface switch's shadow **in a browser**: a number within 4 ulp of TypeScript's is counted apart, per function,
as "the browser's Math" (`ulp` in the report), and never as the same.

#### The interface switch (listings, approved by the chief 2026-12-15)

The screens' calls into the engine (rs-interface's list) answered by Rust's action entry, behind
`?iface=ts|rs|shadow`, default `ts`. Nothing is on in the game.

- **Where it lives.** `src/iface/runtime.ts` holds the mode, the held state, the adapter and the shadow's report. The
  Rust module is handed in and never imported, so the page bundle carries no WebAssembly.
  `src/iface/gen/<module>.ts` is generated by `tools/rs-iface-gen.mjs`, which has a `--check`. Each file does
  `export *` of the engine module and overrides only the functions with a Rust arm
  (`export const f: typeof T.f = via(...)`). Everything else falls through to TypeScript.
- **The UI's imports do not change.** A Vite resolveId plugin points `@/engine/<m>` at `src/iface/gen/<m>.ts` for
  importers outside `src/engine` and `src/iface`. tsc and Node tests read the engine itself.
- **The arguments.** They are generated from the parameter types: the state is the held one, the town is dropped, a
  record or a holding is passed as its bbl, and anything else goes as JSON. A small hand table covers the rest, and
  the generator fails on a type it cannot place. An action's refusal hands back the original state object.
- **The state crosses once.** Rust holds the store's state by identity: the store replaces `game` and never edits
  it. The held slot is the month's own (month/mod.rs HELD, see below), so phase 5's month in Rust runs on the same
  copy. Under the flag the page loads the typed build async; until it is ready every call is TypeScript.
- **Shadow mode.** Both engines run and TypeScript's answer is used. Answers are compared as JS values, so
  Infinity, -0, undefined and NaN are told apart. The report (`window.__iface.report()`) counts, per function:
  - calls, answers from Rust, same, differ, and falls through by reason;
  - the time each engine took and the crossings;
  - the first differences with their path;
  - **a TypeScript read that wrote the state** (the #1382 class; unitStatus stamping `h.blocks` is the known one).
- **The proof** is `test/rs-iface.mjs`:
  - (a) the generator's check;
  - (b) every rs-action case's `ts` lambda run through the engine and through the layer in rs mode, compared as JS
    values, with a Rust-call counter so a silent fall-through cannot pass;
  - (c) off mode makes 0 Rust calls;
  - (d) each kind of fall-through answers in TypeScript;
  - (e) a refusal returns the same object, and a read on the held state crosses 0 times;
  - (f) later, start-probe under `?iface=shadow`.
- **The PRs, in order:**
  1. The held calls (this PR). `state_hold` is the interface's hold: it fills the one slot the month's held steps
     use. `iface_call(name, args, read)` answers on it: an action in place, keeping its after-state held (read with
     `state_held`, which leaves it held), a read on a copy so the held state is left as it was.
     `month_run_held(ctx, from)` runs the month's runner on the same slot. So after the interface holds the
     store's state, the month needs no second copy and no crossing until the page wants the result. Proof:
     `rs-action --held` (every action through the held slot) and `rs-runner --held`.
  2. The generator, `gen/`, the runtime in off mode, the plugin, and tests (a), (c) and (d).
     **A new Rust arm needs no regeneration**: until gen/ is regenerated (the merge trains do it) the call simply
     answers in TypeScript. CI's `--check` (~0.1 s) fails only on a wrapper whose Rust arm is gone, and prints how
     many arms are not yet wrapped. A changed signature is tsc's to catch (the wrapper is `typeof` the function).
  3. The rs and shadow modes, with tests (b) and (e).
  4. Page loading under the flag, the report, and test (f).

#### The stop rule as data (2026-12-15)
`stopRule` was a closure over the month a run began. It is now data, `StopRuleData` (sim.ts `stopRuleData`: the cards
seen, the docket's keys and the items already due at the start, the clock setting, the stopping alerts already
raised), evaluated by `stopAt`; the closure is `stopAt` on that data, so every caller is unchanged. Rust evaluates the
same data (engine-rs attention.rs: `attention_items`, `stop_rule`, `stop_at`; wasm `attention_json`). Proof:
test/rs-stop.mjs (a played game's docket, the rule and each month's stop, by both; CI runs 30 months of one seed),
and `advanceUntilAttention` on a played game, two seeds, 48 months: the same 77 stops before and after.
  PR 3, landed rules (listings, 2026-12-15):
  - **Arguments.** A parameter named `rec` that a ParcelRecord can be passed to (the engine's `rec: { bldgArea;
    floors }` subsets) crosses as a record. A string named `bbl` beside a record or holding of the same lot crosses
    once, because the arms take the lot once. A second GameState (periodRecap's earlier state) crosses as JSON. An
    argument an arm does not take is marked `unsent` in HAND, and a call that passes one answers in TypeScript.
    **Finding:** `inPlace`'s `ownPaper` is not taken by Rust's arm, so with it the call stays TypeScript.
  - **An action's state.** `iface_call` hands back the after-state with the call, or "" when the state is as it
    was. In that case the switch returns the very object it was given, as TypeScript does for a refusal or for
    nothing to do.
  - **Comparison.** A key holding `undefined` compares as no key: JSON drops it, and a screen reading `o.k` sees
    undefined either way. Infinity, -0, NaN and a top-level `undefined` are still told apart.
  - **The shadow's write detector** is proved by a probe, a wrapped read that writes. The engine's known one
    (unitStatus) already reads on a copy (`blocksRead`), and no case in the replay wrote its state.
  - **Measured** (seed 550991, months 0-1, 422 cases): rs answers 700 of 700 calls; shadow, 422 of 422 the same.
    Each case holds a fresh copy, so Rust's 74 s is crossings: ~0.17 s a hold at this size. In the game a state
    crosses once a month or once an action. A read also answers on a clone of the held state. Cost on the page is
    measured in PR 4.

#### The month's opening in Rust (2026-12-15)
The runner's month (month/runner.rs) no longer starts in TypeScript: `ts("monthSetup")` is gone. Its first entries
are advanceMonth's prologue, `migrateHolderIds` and `registerMix` (When::Prologue: they run when the caller says the
month is advanceMonth's, Ctx.prologue; a run of months, advanceUntilAttention, has none), then the set-up:
`freshMonthViews`, `restoreCuts` (on Rust's table, state::PARCELS), `setRivalAdjacency` and `migrateEconomy`.
freshMonthViews and setRivalAdjacency are TypeScript's module memory: Rust keeps no view across months and holds the
adjacency it was handed, so its arms leave the state as it is, and a driver runs their TypeScript side anyway
(rsDrive.ts sideOf, with restoreCuts' cut lots into the game's own table; none of the three gives the held state
back). migrateEconomy and migrateHolderIds are guards: an old save's migration stays in TypeScript. advanceMonth's
copy (cloneState) is no step: the held state is Rust's own, never the caller's object. In sim.ts the held mark now
opens the month (before the prologue and the set-up), so a held month does not cross at its start. The runner's
month has one TypeScript entry left, firmsYield. Proof: rs-runner (12 months, both seeds), rs-drive --held --split
and rs-shadow --split (3 months, both seeds); a TypeScript-only game is unchanged (state-ab, 8 months, the same hashes).
#### Rust's table is the table of record for cuts (2026-12-15)
A lot cut by a split (tickSplits) or a save's cut lots (restoreCuts) are cut in Rust's table (state::PARCELS), and
the game's TypeScript table, which serves the screens, is filled from it: the steps answer the lots added and every
piece's record, and lotsplit.ts `adoptCuts` puts them in (new lots in the order Rust added them; the table's version
moves). rsDrive.ts's tickSplits and restoreCuts sides adopt that answer, so neither gives the held state back. A load
path goes through sim.ts `restoreCutsHere`: Rust's table where a driver is installed (engineSwitch.cuts, rsDrive.ts
`rsCutter`: the sim worker, a harness), TypeScript's restoreCuts on the page, which carries no WebAssembly. A record
Rust writes has its type's field order and no key for a field TypeScript clears to undefined; its values, and the
table's order of lots, are TypeScript's. Proof: rs-load (each save's cuts, by TypeScript and through Rust's table,
both seeds) and rs-drive --held --split (the months and the game's table after them).
  PR 4, the page (listings, 2026-12-15):
  - `src/iface/page.ts` is loaded only under `?iface=rs|shadow`, through a dynamic import in main.tsx. It fetches the
    typed build from beside the page (`node tools/engine-rs.mjs --typed-web`, never shipped), instantiates it
    asynchronously on the page's thread, and follows the store's `game` and town. Until the build is ready, and if
    it is not there, every call is TypeScript with nothing else done.
  - Rust's read arms now answer on the held state in place, not on a copy (`rs-action --held` proves each leaves
    it as it was). That took the page's Rust time from 32 s to 7.4 s for 2 months.
  - **`tools/iface-probe.mjs`** (Playwright, dev server, `?iface=shadow`): break ground, then play months and open
    every desk after each. Measured over 2 months:
    - 6,094 calls; Rust answered 5,264;
    - 48 within 4 ulp (the browser's Math: demandNow 32, inPlace 14, submarkets 2);
    - **1 difference**: a submarkets `rentSum` (54,170.910185610905 against ...95), about 5 ulp. It is a sum of
      many terms, each carrying the browser's last bits, and Node's rs-iface finds submarkets identical;
    - **0 TypeScript reads wrote the state**;
    - 830 calls fell through on a holding that is not the store state's own (a screen's derived view);
    - 39 crossings, about 6 s of the 7.4 s.
    The most called reads are useSf, demandNow, districtLabel, inPlace, scoreParts, useRentableSf, uses and walt.

#### The browser shadow report (phase 5's gate; 2026-12-16)

`test/rs-browser.mjs` (its run, `test/rs-browser-run.mjs`, has no Node imports and runs in both): the month with
Rust holding the state (src/engine/rsDrive.ts, as `?engine=rs` holds it) against TypeScript alone, in Playwright's
Chromium and in Node, one month at a time from the same state. The opening state is made once in Node and handed to
every run (a new game is TypeScript, on the running JavaScript's Math). Each month starts from Rust's month before,
read back as the game loads a save (save.ts migrateSaveState, then sim.ts restoreCuts for the table), so a
difference is that month's own and every environment plays the same input; each month's Rust and TypeScript result
is hashed so the environments can be compared. Every differing value is listed with its distance in ulps. It also
probes V8's math functions in the page against the engine's (fmath.rs, `math_batch`).

  node tools/engine-rs.mjs --typed-state <n> && node tools/engine-rs.mjs --typed-web <w>
  node test/rs-browser.mjs --typed <n> --typed-web <w> --months 24 --seeds 550991 [--node-math] [--out f]

Evidence (Chromium 158.0.8127.88 against node 22 / V8 12.4; seed 550991, 24 months, the owner's run; 12007 too):
- Node: 0 differences in every month, and every Math function identical to the engine's.
- The held Rust month gives the same bits in Chromium as in Node: identical by hash in all 24 months of 550991,
  with Chromium's own Math in the page (the engine's Rust carries its own math; the month calls none of the page's).
- Chromium's own Math is NOT node's. On 200,000 inputs each, exp differs on 10%, log 4%, log10 0.2% (up to 2 ulps),
  log2, log1p 4%, expm1 7%, pow 8%, sin and cos 3%, atan 4%, atan2 18%, tanh (up to 3 ulps), cbrt 8%; every one
  within 3 ulps, most 1 (hypot identical). A newer V8 no longer computes these as node 22's fdlibm does.
- So TypeScript's own month in Chromium moves: on 550991, 78,141 values differ over 24 months (64,084 within 4
  ulps; the rest carried through the month, the largest values near zero or a threshold crossed; heaviest in
  economy.f and the street rolls).
- With the page's Math.exp, log, log10, log2, log1p, expm1, pow, sin, cos, atan, atan2, tanh, cbrt and hypot
  replaced by the engine's own before the engine loads (`--node-math`), Chromium's TypeScript is exact too: 0
  differences in 48 months (550991 and 12007), every month hashing as Node's. The page's Math is the whole of it.

DECISION (the CoS, 2026-12-16): the gate is restated as (1) Rust's own math gives the same bits in every browser
and in Node, and (2) with Node's Math in the page, Chromium is exact. Both hold, so the gate PASSES. The remaining
differences are TypeScript's own browser dependence, which the game has today; the switch to Rust reduces it.

What still runs TypeScript on the page's Math (the follow-up; shrinks to zero as these go to Rust):
- Inside a held month: nothing. Every Math call counted by stack over 24 held months of 550991 in Node: 0 (a
  TypeScript-only month makes about 2.1 million). The marks and stretches the month once handed back are all in
  Rust now (runner.rs: 107 entries, 0 still TypeScript), which is why the Rust month hashes alike everywhere.
- Outside the month, still TypeScript: a new game (newGame, firstListings: the city's opening draws, the first
  tape); the load path (save.ts migrateSaveState and its migrations); the player's actions and the screens' reads
  not yet answered in Rust (tools/rs-interface.mjs --list); helper-core pricing (sim.ts firmsYield, priceTownOnHelpers,
  not used in a held month). A browser game started in Rust from a save made elsewhere plays the same months; one
  opened in the browser opens on that browser's Math.
- TRAP (found by this report): a month replayed from JSON needs the game's load path. A talk's open deadline is
  T = Infinity, which JSON writes as null; save.ts migrateSaveState puts it back (migrateNegs). Read back with a
  bare JSON.parse, TypeScript took null as a deadline and moved an offer ($2,928,000 against $2,465,000, seed
  550991 month 8) while Rust's load read it as none.
- TRAP: the page's Math must be replaced before the engine module loads; replaced after, values computed at load
  keep the page's (seen as 35 differences on 12007's first months).

#### The switch-on: one setting, and its checklist (listings, 2026-12-16)

The game on Rust is ONE setting, `src/engine/rustSetting.ts`: `?rust=on|off` on the page or `BW_RUST=1|0` in Node,
else `RUST_DEFAULT`, which is the page's default only (a sim worker is told by the page; a Node harness runs
TypeScript unless BW_RUST, BW_ENGINE or BW_IFACE ask, so the flip moves no test's engine). On, it turns on both halves at once: the month held in Rust (engineSwitch.ts and
simClient.ts, as `?engine=rs` did) and the player's actions and the screens' reads through the interface switch in
`rs` mode (src/iface/runtime.ts, as `?iface=rs` did; main.tsx starts it). The older flags still win where given
(`?engine=ts`, `?iface=shadow`), so a report can still run one half alone. `RUST_DEFAULT` is `false` until the
checklist below passes on main with the month stack merged; the flip is one line, in its own PR.

The checklist (every line exact unless it says otherwise; the chief signs it off before the flip):
1. Conservation with the game on Rust: 3 seeds x 240 months, the month held and the bot's every call through the
   switch. `node tools/engine-rs.mjs --typed-state <dir>`, then
   `RS_TYPED=<dir> RS_IFACE=1 pnpm conserve`: no month out of balance, every ledger category exercised, and the
   run fails if Rust answered none of the bot's calls (it prints how many it answered and why the rest fell through).
2. The held month against TypeScript: `node test/rs-drive.mjs --typed <dir> --held --months 36
   --seeds 550991,12007,22,73303,4242`: every month identical.
3. The interface: `node test/rs-iface.mjs --typed <dir>` in all four modes (CI runs it in five parts): every case
   through the switch answers as the engine does.
4. The browser: `node test/rs-browser.mjs` (above), Rust's month the same bits in Chromium as in Node, and the shadow
   report from a real page (`tools/iface-probe.mjs`): every read the screens make answered by both engines within
   4 ulps (the browser's own Math; every Node and CI proof stays exact).
5. Speed: the held month is not slower than TypeScript's on the page (the sales session's measure, above).

Run 2026-12-16 on this PR (the typed build of main at #1500, 4 cores):
- 1: 3 seeds x 240 months, none out of balance, every required ledger category moved; the bot's calls 513 of 521,
  587 of 600 and 255 of 256 answered by Rust (the rest an econ not the state's: the bot hands a copy, which falls
  through to TypeScript by design).
- 2: 36 months on 550991, 12007, 22, 73303 and 4242: every month the month TypeScript plays.
- The game itself the same: after 60 months of conserve's bot on 550991, TypeScript alone and Rust (the month held
  and every call through the switch) end on the same state, every value (`HASH=canon`, keys sorted), but one -0
  written as 0 by the drive's crossing (loanTape[0].cmp.junior.marginSum; JSON has no -0).
- 3: rs-iface, all five CI parts pass.
- 4 (one seed, 550991, 6 months; Chromium 158): the held Rust month exact in Node and the same bits in Chromium in
  all 6 months; with node's Math in the page TypeScript is exact too. The page under `?iface=shadow` (iface-probe,
  `?godot`, month 0 and 1, every desk): 5,150 calls, 4,844 answered by Rust, 0 differ, 2,250 within 4 ulp, 0 wrote.
- Click check (Playwright, `?godot` with the setting on, the desktop's Godot messages {t:"click"}/{t:"dbl"}): the
  property file of a deed you own, the buying file of a listing and Market's For sale (35 rows) show real content at
  month 0 and month 2; no page errors. With `?rust=off` the same.
- 5, after #1506 (the switch's read speed): a Month click 0.54-0.56 s (month 1) and 1.30 s (month 2) with the
  setting on, against 0.38-0.47 s and 1.30-1.35 s off; Rust's time over the session 1.8-2.0 s where it was 10-12 s.
  The chief took it as passing (close enough; the worker's Rust text for the page, branch claude/iface-worker-text,
  follows the flip). Before #1506 it failed, as follows.
- 5 FAILED on the page (2026-12-16, before #1506): a Month click took 3.0-3.8 s with the setting on against 0.4-1.2 s off; the
  screens' reads answered in Rust cost about 10x TypeScript's (iface-probe: the same calls, TypeScript 0.57 s,
  Rust 5.68 s with its crossings; a session of a few desks and two months, 10 s in Rust). In rs-browser's own run the
  held month itself is faster than TypeScript's (Chromium, 6 months: Rust 5.5 s, TypeScript 10.5 s), so the page's
  cost is around the month (the worker's crossings) and in the per-call cost of a read, not in the month's work.

Found by the gate, and fixed here (none was seen by rs-iface, whose cases call one function on one state):
- The capped actions (`refinance`, `startDevelopment`, `payOffLoan`, `paydownLoan`, `placeMezz`, `demolish`,
  `startRenovation`, `startAdaptiveReuse`, `startProgram`) take `...a: Parameters<typeof xUncapped>`; the
  generator read the rest tuple as ONE argument, so the whole state crossed as the bbl and Rust answered "You don't
  own that." It now expands the tuple into its labelled elements.
- An action's state came back from Rust through JSON with every open owner clock (negs[].T = Infinity) as null,
  which TypeScript reads as a deadline. The switch now lands an action's state as the month's drive does
  (acquire.ts migrateNegs, rivalDebt.ts loanBookTouched).
- Through the switch the bot never built or sold in 60 months (dev and sold flat); with both fixes its game is
  TypeScript's. `RS_TYPED=<dir> RS_IFACE=1 BW_IFACE=shadow pnpm conserve` lists every call where the two engines
  answer differently.

### Phase 6 — the desktop app runs the native engine

The desktop app is a Godot 4 window with the React panels in a web view (godot_wry; AGENTS.md;
`prototypes/street-block/`, `src/godot/bridge.ts`). The page and Godot talk in small JSON messages, asynchronously
(`window.ipc.postMessage` one way, document `message` events the other). The engine moves out of the page into
Godot's process as native Rust.

#### The design (listings, 2026-12-15; prep only, nothing built)

- **One GDExtension, `engine-gd`**: a crate beside engine-rs that depends on it (typed-state) and on gdext (the
  `godot` crate). godot_wry is itself a Rust GDExtension, so the export already ships one. It exposes one class,
  `BwEngine`, with the calls the WebAssembly build has, taking and returning the same strings: `parcels_load`,
  `adjacency_load`, `state_hold`, `iface_call`, `state_held`, `month_run_held`, `creation_json`. The protocol
  the interface switch proved (#1426, #1444) carries over unchanged.
- **One engine thread.** The engine's state is thread-local: the held state, the town, and the memos (16
  `thread_local!`s, all `Rc`/`RefCell`). So `BwEngine` starts one OS thread that owns all of it, and every call is
  a job sent to it. GDScript gets the answer as a signal, so a 1–2 s month never stalls Godot's frame. Nothing
  thread-unsafe crosses.
- **The held state lives there.** It is held once and kept across months: `month_run_held` runs the month on it
  and the interface's calls answer on it. One copy, in the app's process.
- **The panels' calls.** The page posts `{t:"eng", id, name, args, read}`; shell.gd hands it to `BwEngine`; the
  answer comes back as `{t:"eng-r", id, head, ret, state?}`. **This path is asynchronous.** The interface
  switch's calls are synchronous (a screen reads a number while it renders), so in order:
  1. **The month runs natively** (the CPU is there). The page sends "advance" and gets the state back once a
     month. Its own TypeScript keeps answering the screens' reads on that state, as today.
  2. **The player's actions go native** (a click can wait). The store's action awaits `{t:"eng"}` and sets
     `game` from the answer. About 115 store actions turn async, done behind the same flag, module by module.
  3. **Reads go native last**, and only if the page needs it: either by making the screens' engine reads async
     (a large interface change), or by keeping the switch's WebAssembly on the page for reads, with a second
     held copy refreshed once a month.
- **The firms on many cores** (firmsYield's helpers). Today the helpers are JavaScript workers (simWorker's shards).
  Natively they become a pool of engine threads, each with its own town and a read-only copy of the state at the
  yield, each deciding its share of the firms. The thread-locals isolate them for free (measured below). Sharing one
  copy instead (`Arc` state, the town in a `OnceLock`) is phase 5's data-layout work; until then each helper costs
  a hold (31 ms at month 12 on the test town).
- **Saves and the browser build stay TypeScript.** The one-file HTML keeps the TypeScript engine (or the wasm
  switch). Only the desktop app runs native.

#### Measured today (2026-12-15; seed 550991, the test town, month 12, a 5.5 MB state; 4 cores; `tools/native-bench/`)

| | TypeScript (Node) | native Rust |
|---|---|---|
| a month (month 13) | **2,436 ms** (2,401 in the 94 ported steps) | each ported step alone on the month-13 state: **1,510 ms** (see 2) |
| tickRivals | 864 ms | 195 ms |
| the state in / out | JSON.parse 22 ms / stringify 117 ms | hold 31 ms / out 16 ms |
| the town in | (resident) | 5 ms |
| a screen read (useSf, uses, demandNow, districtLabel, scoreParts) | 0.43 µs (resolveRec 2.9 µs) | **~165 µs**, the same for each |
| 1 / 2 / 4 threads, each its own town and state, 2 firms' turns each | — | 484 / 493 / 539 ms wall (they scale) |

- **gdext builds**: `godot` 0.3.5 with engine_rs (typed-state) as a cdylib builds in 5 m 50 s cold. The `.so` is
  31 MB, not stripped and without LTO.
- **Not measurable here** (no Godot and no display in the container):
  - loading the extension in Godot;
  - wry's message throughput for a multi-MB state on Windows (WebView2);
  - a Windows build.

  These are the next measurements, on a Windows runner or the owner's machine.

**Findings to act on before the switch-over:**
1. **A Rust read resolves its lot again every call** (`resolve_rec`: the cornice datum, the town's maturity, the
   site's ground multiplier, a fresh TownSnap): ~165 µs, against TypeScript's 2.9 µs `resolveRec`. A memo of
   resolved records kept with the held state (cleared when the state is held again, an action lands, or the month
   runs) should bring reads to TypeScript's order.
2. ~~refreshDevelopmentFeasibility runs every month natively~~ **Withdrawn (the bench's error):** Rust has
   TypeScript's skip (devfeas.rs, `sitePencil && month % 12 != 0`). The dumped state was at month 12 and the bench
   started the runner after `monthSetup`, which is where the month advances, so the step ran as January's annual
   refresh. Measured again with the state at month 13, each ported step alone on that state:
   - native, **1,510 ms in 99 steps**, against TypeScript's 2,401 ms in its 94;
   - **two steps are slower natively than in TypeScript**: `reviewTape` 421 ms against 185, and `tickOffTape`
     327 against 166 (likely a memo TypeScript keeps and the port rebuilds). They are the next to profile;
   - `tickRivals` 364 against 864.
3. A fair whole-month comparison needs the runner over real months (rs-runner's stretches, natively). This table's
   month row is a single state, not a run.

#### The Windows build, checked from Linux (listings, 2026-12-16)

The owner plays on Windows; the containers are Linux. What can be built or checked here, and what cannot:

- **The extension cross-builds for Windows**: `engine_gd.dll` (27 MB) with mingw (`x86_64-pc-windows-gnu`) in
  6 m 18 s. It exports `gdext_rust_init`, and it imports only Windows' own libraries (KERNEL32, ntdll, msvcrt,
  bcryptprimitives, the synch API set). It needs no mingw runtime DLL beside it. `tools/engine-gd-test.mjs` builds
  and copies it when `BW_GODOT` is a Windows `.exe`, and the `.gdextension` it writes lists it.
- **The game's Windows export** is already built from Linux by the release script (`tools/release.sh`, Godot 4.8's
  Windows export template). godot_wry's Windows library comes from its release.
- **Not checkable here**: Wine is the nearest, and it does not run in these containers (`wine cmd /c ver` dies
  with "double free or corruption"). So nothing has run the Windows build yet.

**For the owner, on a Windows machine** (each a few minutes once the build is on it):
0. **The full release run**: `prototypes/street-block/tools/release.sh` (or its steps 2-5 where the assets are
   already built). The export now carries the native engine. `tools/package-engine-gd.sh`, called by
   export-shell-godot.sh, puts `engine_gd.dll` and `libengine_gd.so` under `addons/engine_gd/` with their
   `.gdextension`, and the typed WebAssembly in `ui/engine-rs-typed/` (the export's include filter takes it). It
   checks every path the `.gdextension` names. Proved here with `--dry-run`: the files land where the
   `.gdextension` and the page expect them, and headless Linux Godot loads the packaged extension from
   `addons/engine_gd/` and gets an answer from its engine thread. The release itself (Blender, the assets, the
   export templates) was not run here. The Windows zip should now hold `engine_gd.dll` beside the exe.
1. Start the Windows build with the native engine: `"Broadway and Wall.exe" -- --native-engine --ipc-log` (Godot's own
   arguments come first, the game's after ` -- `; the shell also accepts them without it, from 2026-12-16). The page should report `eng-ready: on`; with `--ipc-log` the
   shell prints the page's messages.
2. Play a month: the month should turn, and the page's `window.__sim.where()` should read `native`. This proves
   engine-gd's DLL loads in Windows Godot, the engine thread runs, and WebView2 carries a multi-MB state through
   `post_message`.
3. Time a month on the default and the giant map, native against the browser build. This is the number phase 6
   is for.
4. The desks' reads and actions in the page's Rust (`?iface=rs`, which the shell adds under `--native-engine`):
   the typed WebAssembly is beside the page (`res://ui/engine-rs-typed/`, step 0). Check that the web view
   loads it from `res://` (a module import and a wasm fetch through godot_wry's protocol).
5. If a giant late state (~31 MB) stalls WebView2's `post_message`, send only what the screen draws, as phase 6
   says.

#### The PRs, in order (each shown to the chief before it is built)

1. `engine-gd`: the crate, `BwEngine` and its engine thread, and a headless Godot test that loads it and runs one
   month on a held state against `month_run`.
2. shell.gd and `src/godot/bridge.ts`: the `{t:"eng"}` messages, and an async engine client in the page.
3. The month native in the app: the store's advance goes to `BwEngine` under the Godot shell (a flag first),
   with the state back once a month. Proof: rs-drive's held month, and the same month through the client.
4. The findings above: the record memo, and reviewTape's and tickOffTape's native cost.
5. The player's actions async through the native engine.
6. The firms' helpers as engine threads.
7. When the owner retires the one-file HTML, the WebAssembly build goes with it.

## Expected payoff (estimates, to be replaced by measurements)

| | a late giant month |
|---|---|
| today (main, 3 helpers on 4 cores) | ~5.5 s |
| Rust as WebAssembly, one copy of the rules (phase 4) | ~1.5–2x faster |
| + data layout (phase 5) | more; measured per index |
| desktop app, native, all cores (phase 6) | ~3–4x faster than today |

### Building quality landed (PR 1258, 2026-12-15): what is ported, what is not

`BUILDING_QUALITY_PLAN.md`, all five phases, is on main. A building's
condition is now four parts (roof, facade, mechanicals, lobby; `Holding.parts`),
each with its own life, wear and grade (`s.gradesOf`, value.ts `GRADE_SHARE`).
Upkeep is Maintain or Defer (`OPS_PLAN` has two entries; Reposition is gone).
A works job replaces one part, like for like or one grade up or down
(`Holding.program.grade`).

**Mirrored in Rust and replayed identical** (rs-step, 112 replays plus CI):
- `engine-rs/src/month/parts.rs`: value.ts partWear, partMaintainedWear,
  partUpkeepBack, roofLeaking, partsMean, syncParts and maintainedWear.
  PART_LIFE_Y and PART_WEAR are tables.
- tickLeasing's condition block (`leasingmonth.rs`): parts, Maintain/Defer,
  and the leak.
- tickDevelopments' delivery (`devmonth.rs`): each part opens at its grade,
  and `gradesOf` is written.
- tickPrograms (`devmonth.rs`): the part becomes new, at the job's grade.
- assetManagement's firm book (`assetmgmt.rs`): maintained wear.
- Grade reads: `lots.rs` spec_of_grades/gradesOf, `rent.rs` (the bones),
  `holding.rs` plant_save, and `dealview.rs`/`firmplans.rs` (job price by
  part grade, catch-up by part).

**Still TypeScript only.** Whoever ports these must use the rules above,
not the old ones:
1. dev.ts `tickAutoReplace` (sim.ts runs it right after tickPrograms). On a
   holding with `autoReplace`, it starts the part furthest past due through
   programRefusal/beginProgram. Fund holdings are skipped.
2. The gut renovation finishing inside sim.ts tickMonth (`renovatingUntilM`).
   It lifts every grade in `gradesOf` (or `specOf`), sets condIdx to the
   ceiling and sets all four parts to it.
3. Player actions: dev.ts `startProgram(s, parcels, bbl, id, grade?)`, which
   uses partGrades/withPartGrade and prices at the grade, and the studio's
   Custom grades (`planDevelopment` custom.grades, proforma
   `gradesCostMult`).

## Rules while the port runs

- **A piece being ported is frozen in TypeScript for that PR's life**;
  rule changes to it go into the Rust version once it lands. Every other
  piece is developed as normal.
- **No piece switches on without the parity proof**, and no behaviour change
  rides along with a port. A port that needs a rule fixed fixes it in
  TypeScript first, in its own PR, with its own checks.
- Every PR is small, starts from the latest main, and lands by PR.
- **How the port sessions work together (2026-12-15).** Before porting a function, search every port branch,
  not only main (`git grep "fn <name>"` over `refs/remotes/origin/claude/*`), and call what exists. Waiting on
  someone else's piece, write against a named `todo!("<fn> — <owner>")` stub. Merge main into a PR only when it is
  dirty (CI already tests the PR merged with main). Port PRs leave `playable/` alone: it conflicted on nearly every
  merge, and CI's freshness check cannot see it (a fresh checkout gives every file the same mtime). The
  coordinating session's PRs refresh it as they land. Whoever breaks main fixes it at once, in a one-line PR.
- The engine's standing rules (CLAUDE.md: no fake numbers, the ledger, the
  conserve gate) are unchanged; a port moves code, not economics.
- **Keep CI's Rust job inside its time limit (owner, 2026-12-12).** Compiling
  is not the cost: on CI, `cargo test` takes ~11–13 s with the build cached.
  The parity replays are the cost, and their step labels understate them.
  On main's run 48994079784 the job took ~13.5 min of its
  `timeout-minutes: 20`:
  - "the month's steps in Rust… (phase 3; ~2 min)" took **9.5 min**;
  - "the game state typed in Rust… (phase 2; ~1 min)" took **2.6 min**.

  Every subsystem ported in phase 3 adds replay, so this job runs out of time
  partway through phase 3 unless it is managed. Before a PR adds a replay:
  1. Time the job.
  2. Keep it under ~15 min.
  3. Make each step's label say its measured time.
  4. If it does not fit, split the job into parallel jobs, cut the per-PR
     replay to the subsystem the PR touches, or move the full replay to the
     nightly suite (`full.yml`).

  Never raise the timeout to make room, and never drop a parity proof.

  **Done 2026-12-12 (option 4, parallel jobs).** On #1211 the job ran 16
  min (the step replay 8.6 min against its "~5 min" label, the whole-town
  readers 3.3 min against "~2 min"), and an earlier PR had raised its limit
  from 20 to 30 minutes, which this rule forbids. The limit is 20 again and
  the step replay is its own job, `rust-steps`, a matrix of four: the steps
  in three shards (`rs-step.mjs --shard i/3`, every third step) and the
  whole-town readers. Each shard builds the typed WebAssembly itself (~1.5
  min with the cache). When a shard nears 15 min, add a shard; the replay
  itself is never cut.

## What the owner approves now

1. This plan, and phases 0 and 1 (the groundwork and the trial).
   Approved 2026-12-12, with the desktop app as the destination.
2. Track D (the desktop shell) can start in parallel when the owner says so.
3. The gate after phase 1: continue, keep only the Rust land price, or stop.
   **Decided 2026-12-12: continue the whole port, phases 2 to 6** (owner: "I
   want the whole port to keep going"), on the phase 1 numbers above. There
   are no further stop points before the end. What the owner asked to keep:
   - CI's Rust job stays inside its time limit ("Rules while the port runs");
   - before the firms (phase 3 item 6), write into this plan, as a report and
     not a stop: the month's measured speed, the parity fixes in the stateful
     code, and a fresh estimate;
   - a subsystem switched on in the game, with its TypeScript deleted, has
     passed `pnpm conserve` on the Rust build first, as phase 3 already says.
4. When the HTML file is retired: the owner's call, once the app is shipping.
