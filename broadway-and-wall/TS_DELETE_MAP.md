# What breaks when `src/engine/` is deleted (dry run, 2026-12-18)

A dry run for `TS_RETIRE_PLAN.md` step 5. The owner approved deleting the TypeScript engine; saves older than version
40 may simply be refused. On the branch `claude/ts-retire-delete-dryrun` (never merged), cut from main at b787ad6,
`src/engine/` (134 files, 6.7 MB) was deleted and the build, the bundle, the tests and CI were run. This file maps every
break to what replaces it. Nothing here changes the game.

Reproduce: check out the branch and run `node tools/ts-delete-map/classify.mjs . <main's src/engine dir>` (app
imports) and `node tools/ts-delete-map/deps.mjs . <list of .mjs files>` (scripts). Both scripts are on that branch only.

## 1. What fails

| check | result with `src/engine/` gone |
|---|---|
| `tsc -b` | **2,957 errors in 233 files**: 811 "cannot find module" (TS2307) in 219 files; the rest follow from those (2,146: implicit any, unknown, wrong index) |
| `vite build` | fails: 87 unresolved imports (rolldown stops at the first batch) |
| `pnpm engine` (`test/mkengine.mjs`) | 124 esbuild errors; no `test/.engine.mjs` |
| scripts that import `test/.engine.mjs` (directly or through a helper) or read `src/engine` | **567** (test/ 406, tools/ 161) |
| CI `check.yml` | smoke fails at `pnpm engine`; the rust job fails at its first TS comparison; all 24 `rust-steps` shards fail; only `typed-build` passes |

## 2. The app's imports, by what replaces them

Every name a file outside `src/engine/` imports from it: **1,585 imports in 139 files (670 distinct symbols)**,
plus the 80 generated wrappers in `src/iface/gen`. Each one fails to compile today.

| replaced by | imports | files | symbols |
|---|---|---|---|
| **A. a Rust arm through `src/iface`** | **1,157** | 102 | 520 |
| **B. `src/shared`** | **127** | 34 | 84 |
| **C. a native engine call** | **25** | 9 | 21 |
| **D. deleted with the browser build** | **276** | 29 | 183 |
| total | 1,585 | 139 | 670 (a symbol imported by several kinds of caller is counted once per group above) |

(A file can appear in more than one row. Every import landed in one of these four groups; none is left unplaced.)

### A. Rust arm through `src/iface` (1,157 imports, 102 files, 520 symbols)

All 1,157 already have a wrapper in `src/iface/gen` (`via(name, T.fn, spec)`, 544 wrapped functions in 80 modules),
so a Rust arm answers them today. Who calls: panels 940, store and state 116, other UI 93, Godot page 7, the switch 1.
Busiest modules: value 283, leasing 125, debt 99, actions 71, dev 44, mix 42, credit 35, lenders 27.

What has to change before the delete:
- **The wrappers lose their TypeScript.** Each `src/iface/gen/<m>.ts` starts `export * from "@/engine/<m>"` and
  passes `T.fn` to `via`. Those are the 80 module errors. `tools/rs-iface-gen.mjs` must write Rust-only wrappers
  from a signature list kept outside the engine (src/shared types plus each arm's spec), not from the engine's source.
- **`via` falls back to TypeScript today** (`src/iface/runtime.ts`): when there is no engine yet, a what-if state the
  screen built, an argument that is not the held state's own, or any Rust refusal (`fell`). With no TypeScript, each
  of those needs a Rust answer or an explicit "no answer" in the panel. Count them with `ifaceReport()` in a long
  playtest before the delete. A fallback still firing means a panel goes blank.
- **Native (desktop) reads are asynchronous.** As step 2b says: a `useEngine(read, args)` hook per panel, or the page
  keeps the wasm engine for synchronous reads. Today's 1,157 are synchronous calls in React.

### B. `src/shared` (127 imports, 34 files, 84 symbols)

| what | imports | files | symbols |
|---|---|---|---|
| types already declared or re-exported in `src/shared`: repoint the import | 100 | 22 | 60 |
| types not yet in `src/shared`: move the declaration into `src/shared/engineTypes.ts` | 25 | 17 | 22 |
| value already in `src/shared` (`capPremiumOn`, `shared/debt.ts`): repoint | 1 | 1 | 1 |
| `applySplitFeatures` (lotsplitGeom: geometry, no game state): move | 1 | 1 | 1 |

60 of the 100 are `src/shared/engineTypes.ts` itself (59) and `shared/negotiation.ts` (1), which re-export from the
engine: the declarations have to move into them, so `src/engine/types.ts` moves whole into `src/shared/` first. The
22 types still to move: PartyRef, BuyProduct, LOIAction, GoalId, BuyBox, Standing, AttentionRoute,
BalanceSheetView, PnlView, BudgetLines, Deadline, RentBasis, ScoreParts, RankRow, TakePrivateTerms, YourStudy,
DevPlan, RefiQuote, BuildingGrade, CommercialUse, SpaceBlock, LeaseOutlook. No constant or table is left: step 5
groundwork already moved them all.

### C. Native engine calls (25 imports, 9 files, 21 symbols)

| what | imports | where | native replacement |
|---|---|---|---|
| the month | 12 | simClient (advanceMonth, advanceUntilAttention, nativeMonth, nativeMonthAhead, nativeSpan, finishNativeMonth, forgetLaneTown), nativeActions and nativeLoad (nativeHeld, nativeLaneTown), store (restoreCutsHere) | `month_run_held` and `attention_json` through engine-gd; the lane helpers in `engine/nativeMonth.ts` move to `src/state/` (page plumbing, not rules) |
| saves and load | 5 | saves (packSaveState, migrateSaveState), store (migrateHolderIds), runtime and nativeNewGame (migrateNegs) | `state_held` and `state_hold`, `load_save` (`?native-load=1`, 40 saves byte for byte). Saves before version 40 are refused (owner, 2026-12-18), so migrateSaveState and migrateHolderIds go, with no port |
| a new game | 8 | townWorker (newGame, firstListings, normalizeParcels), platWorker (initEcon, openingPriceLevel, assetValue, initialCondition, normalizeParcels) | `creation_json` (`nativeNewGame.ts`), and `parcels_load`. The setup screen's price preview needs Rust's openingPriceLevel/openingEcon on the page |

### D. Deleted with the browser build (276 imports, 29 files, 183 symbols)

| what | imports | files |
|---|---|---|
| shelved new shell `src/ui/next/` (only `?ui=next`) | 243 | 21 |
| old browser map `src/map/` (MapView, hoverCard, demandTiers) | 18 | 3 |
| the browser's month worker `src/state/simWorker.ts` | 10 | 1 |
| the engine switch's plumbing (rustAsked in runtime and simClient) | 2 | 2 |
| the TS loan book's memo counter `loanBookTouched` (runtime, nativeNewGame) | 2 | 2 |
| wasm bridge `src/engine-rs/typed.ts` (RsEngine type) | 1 | 1 |

`src/ui/next/` is the largest piece. Classic reuses some of its tables, but those tables reach the engine through
`src/ui/next`'s own imports, so the owner decides: delete it, or move the reused tables into Classic first (each
then becomes group A).

## 3. Tests and tools (567 scripts, plus `tools/conserve-rs.mjs`)

| group | scripts | what they become |
|---|---|---|
| **parity tools, TypeScript as the answer key** | **88** | **retire** once TS is gone |
| **conserve and baseline** | **3** | Rust-only versions; `conserve-rs` retires |
| **`pnpm gate`'s other harnesses** | **4** | switch to the Rust build |
| **audits and generators that read `src/engine/` source** | **21** | retarget to `engine-rs/src` or retire |
| **the TS bundle's own plumbing** | **5** | delete |
| **other harnesses in the suite** (`pnpm check`, package scripts, full.yml) | **222** | switch to the Rust build, or retire one by one |
| **other loose probes, playtests, MDGA instruments** | **225** | retire (rebuild on Rust only if needed again) |
| total | 568 | |

### Parity tools (88): retire

They prove Rust equal to TypeScript. With no TypeScript there is nothing to compare: test/rs-action.mjs and its 48
modules in test/rs-action/, rs-step, rs-shadow, rs-drive, rs-iface, rs-newgame, rs-runner, rs-load, rs-stop, rs-state,
rs-land, rs-month, rs-math, rs-parity, rs-arms, rs-browser, rs-gaps; native-month, native-actions, native-load,
natswans; desk-parity, lender-file-parity, loc-parity, rival-parity, helpers-determinism, worker-determinism,
land-fast; tools: rs-types, rs-tables, rs-iface-gen, lib/rs-iface-lists, rs-month-probe, rs-regress, value-parity,
perf-identical, math-args, engine-gd-test, native-bench/dump and dump-giant.

Before they go (plan step 4): take their final agreeing states as **Rust's own fixtures**: more saved months for
`engine-rs/tests/regress.rs`, a set of saves for load, one new game per setup, and one replay per player action with
its expected after-state hash. Then `cargo test` holds what they proved. Two keep a Rust-only half:
- `rs-arms.mjs`: "no action is answered by two Rust modules" needs only `engine-rs/src/actions`;
- `rs-iface-gen.mjs`: rewritten to generate the Rust-only wrappers (section 2A), with a `--check`.

### conserve and baseline (3)

- `test/conserve.mjs` → **Rust only**. Today it imports the TS bundle for newGame, normalizeParcels, firstListings,
  advanceQuarter and the switch (9 functions). The bot (`conserve-bot.mjs`) calls 21 more: buy, sell, fund, refinance,
  develop. The Rust version starts from `creation_json` and runs `month_run_held`. The bot's calls go through the Rust
  arms (the `RS_TYPED` + `RS_IFACE=1` mode already does this, but through `test/.engine-iface.mjs`, which still bundles
  TS). The dollar reconciliation reads the held state as JSON.
- `tools/baseline.mjs` → **Rust only**. The month already runs on Rust (`RS_TYPED`). Its 52 standing numbers are read
  with 19 TS functions (landRead, landValue, costFloor, residenceVac, useOccupancy, mixOf, ...). Each needs its Rust
  arm (most are wrapped in `src/iface/gen`), or the numbers move into a Rust binary. `BASELINE.json` carries over
  unchanged: TS and Rust agree on all 52 today.
- `tools/conserve-rs.mjs` → **retire** (TS against Rust).

### `pnpm gate` (4): switch to the Rust build

extleak, city-accept, invariants and vehicles go to the Rust build, the same way as conserve.

### Source audits and generators (21)

| script | reads | becomes |
|---|---|---|
| rng-discipline, rng-audit | `src/engine/*.ts`, sim.ts | the same rules over `engine-rs/src` |
| mechanism-audit | `src/engine` (coins, draws, constants, ledger rows) | retarget to `engine-rs/src` (its baselines restart) |
| runner-table | sim.ts against runner.rs | retire (runner.rs is the month) |
| floor-demand | industries.ts → `src/citygen/floorDemand.mjs` | generate from `src/shared/industryData.ts` or Rust |
| no-engine-imports, ts-engine-uses | app imports of the engine | retire (zero by definition) |
| rail-audit, rails, constants, firm-iq, smalllot-size, smalllot-lines, build-years | engine source text plus the bundle | retire, or read engine-rs |
| money-audit, lease-up-cost, lease-shape, succession, tour-bargain, year-on-record, stress/B-capital-markets | the bundle plus a source read | as the harnesses below |

### Bundle plumbing (5): delete

test/entry.mjs (the module list), .entry-ops.mjs, mkengine.mjs (`pnpm engine`), fresh.mjs (bundle freshness; it
**passes for nothing** once there are no sources, so it must go, not stay green), run.mjs (the suite runner,
rewritten over the Rust build).

### Other harnesses (447)

222 are wired into `pnpm check`, package scripts or full.yml: test/ 204, tools/ 13, tools/mdga 4, tools/econprobe 1.
They need a Node harness over the Rust build (the typed wasm `engine_rs.js`, already what `--typed` loads): new game,
month, actions and reads by name. Then each is switched, or retired if it only measured TS behaviour. 225 are loose:
test/ 104, tools/ 56, tools/playtest 25, tools/probes 13, tools/mdga 13, tools/econprobe 11, test/stress 3. Retire
them with the engine.

## 4. CI (`.github/workflows/check.yml`) step by step

| job / step | with `src/engine/` gone | becomes |
|---|---|---|
| smoke: `pnpm engine` | fails (124 errors) | delete |
| smoke: types (`tsc -b`) | fails (section 1) | keep |
| smoke: fresh, rng-discipline, land-fast, playable-fresh | fresh passes vacuously, rng-discipline and land-fast fail, playable-fresh passes (committed playable) | fresh and land-fast retire; rng-discipline retargets to Rust; playable-* go with the browser build |
| smoke: playable-loads | passes (prebuilt HTML) | goes with the browser build |
| smoke: godot-decoupled | passes | keep |
| smoke: rng-audit, mechanism-audit | fail (read `src/engine`) | retarget to `engine-rs/src` |
| smoke: old-readers | passes | keep (its counts drop) |
| smoke: rs-types, rs-tables, runner-table | fail | retire (Rust is the source of truth) |
| smoke: rs-iface-gen --check, rs-arms | fail | keep, Rust-only (section 3) |
| smoke: engine-rs --check | passes | keep |
| smoke: rs-math, rs-parity | fail (bundle) | retire |
| rust: cargo test, engine-rs --verify | unaffected | keep |
| rust: rs-land + land-check, rs-month, rs-state (typed and json) + state-check/json-check | fail (`pnpm engine`, TS dumps) | retire; fixtures under `engine-rs/tests` replace the dumps |
| rust: regress (Rust's own saved months) | passes, but runs after the failing steps | keep; the job's only replay |
| typed-build | passes | keep only if a Node harness over the typed build stays (section 3) |
| rust-steps (24 shards: rs-step ×8, readers, rs-shadow, rs-drive, rs-action ×5, rs-iface ×6, rs-newgame, the runner/load/stop/player list) | all fail at `pnpm engine` | retire all; replaced by `cargo test` over the fixtures |

## 5. Order this suggests

1. Fixtures from the parity tools into `engine-rs/tests` while TS and Rust still agree (plan step 4, widened).
2. `src/engine/types.ts` and the 22 types into `src/shared/` (B).
3. Rust-only wrappers: rs-iface-gen from a signature list, `via` without a TS fallback, and the fallbacks counted to
   zero in a playtest (A).
4. New game and the setup preview on `creation_json` on the page; refuse saves before version 40 (C).
5. conserve, baseline and the gate on a Node harness over the Rust build. Switch or retire the 222 suite harnesses.
6. Owner: `src/ui/next/` and the browser build (D). Then delete `src/engine/`, the bundle plumbing, the parity tools
   and the CI steps above, in one PR.
