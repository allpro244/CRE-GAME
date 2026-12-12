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

**The game stays one HTML file, opened from disk, and looks and plays the
same.** A desktop app (Tauri) is a separate, later decision (phase 6); nothing
in phases 0–5 depends on it.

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
  month differs.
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
- the late giant month with land prices from Rust (one thread, and on the
  helper cores);
- how many parity fixes it took per 1,000 lines, and of what kind;
- a firm estimate for phases 2–5.

**Gate: the owner decides whether to continue** on those numbers. If the
answer is no, the Rust land price can stay (it is proven and faster) or be
removed whole; nothing else depends on it.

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

### Phase 5 — what Rust unlocks (after the port)

- **Firms on many cores, one copy of the state** (option 2 without the copy
  that held it to ~1.4–1.5x in JavaScript). In the HTML file this needs
  WebAssembly threads, which need shared memory, which a page opened from
  disk does not get; so it arrives with phase 6, or when the game is served.
- **Data layout**: the indexes as integer ids and flat arrays (the 20x the
  kernels measured in `tools/lang-bench/`), now native to the language.
- No garbage collector: the ~10% of a month it takes today goes.

### Phase 6 — optional: the desktop app (owner's decision, later)

The same web page in a Tauri window, the engine native beside it, with all
the machine's threads and no 4 GB memory ceiling. It changes how the game is
shipped (an app instead of one HTML file), so it is the owner's call after
phase 4, against the owner's 2026-12-02 decision that the browser is the game.

## Expected payoff (estimates, to be replaced by measurements)

| | a late giant month |
|---|---|
| today (main, 3 helpers on 4 cores) | ~5.5 s |
| Rust as WebAssembly, one copy of the rules (phase 4) | ~1.5–2x faster |
| + data layout (phase 5) | more; measured per index |
| desktop, native, all cores (phase 6) | ~3–4x faster than today |

## Rules while the port runs

- **A piece being ported is frozen in TypeScript for that PR's life**;
  rule changes to it go into the Rust version once it lands. Every other
  piece is developed as normal.
- **No piece switches on without the parity proof**, and no behaviour change
  rides along with a port. A port that needs a rule fixed fixes it in
  TypeScript first, in its own PR, with its own checks.
- Every PR is small, starts from the latest main, and lands by PR.
- The engine's standing rules (CLAUDE.md: no fake numbers, the ledger, the
  conserve gate) are unchanged; a port moves code, not economics.

## What the owner approves now

1. This plan, and phases 0 and 1 (the groundwork and the trial).
2. The gate after phase 1: continue, keep only the Rust land price, or stop.
3. Phase 6 (desktop) stays a separate decision.
