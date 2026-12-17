# Retiring the TypeScript engine (plan, 2026-12-17)

Goal: the TypeScript engine (`src/engine/`) stops being the game. Rust (engine-rs, engine-gd on the desktop) runs the
month, answers the panels and the player's actions, and is checked by its own tests. Nothing in `src/engine/` is
deleted until what replaces it is proven and merged; retiring the browser build and deleting `src/engine/` are the
owner's decisions (step 5).

Rule for every step: no game rule or number changes. Each PR is proved byte for byte with `test/rs-step.mjs`,
`test/rs-drive.mjs --held` and `test/native-month.mjs` before it opens. Background: `RUST_PORT_PLAN.md` (phases 4 to
6, "The interface's calls into the engine"), `CPU_SCALING_PLAN.md`.

## 1. Inventory (main at c33e7d2)

Every value a file outside `src/engine/` imports from it (type-only imports left out).
Script: `node tools/ts-engine-uses.mjs` (re-run it to update these counts).

**145 files, 1,761 imports, 690 symbols from 89 modules.**

| who calls | files | symbols | imports |
|---|---|---|---|
| panels (`src/ui/panels/`) | 74 | 478 | 1,164 |
| shelved new shell (`src/ui/next/`, only `?ui=next`) | 22 | 169 | 274 |
| store, sim client, saves (`src/state/`) | 6 | 152 | 154 |
| other UI (`src/ui/`: rail, desks, cards) | 35 | 92 | 137 |
| old browser map (`src/map/`, frozen) | 3 | 17 | 20 |
| Godot page (`src/godot/`) | 4 | 8 | 8 |
| interface switch (`src/iface/`) | 1 | 4 | 4 |

Busiest modules: value 382 imports, types 159, leasing 149, debt 145, dev 86, actions 82, mix 50, credit 40.

**By purpose**

| purpose | where | state today |
|---|---|---|
| player actions (buy, sell, lease, loans, funds, notes, zoning; 328 store entries) | `src/state/store.ts` | routed through the interface switch; Rust on by default (`rustSetting.ts RUST_DEFAULT`) |
| panel reads (values, quotes, statements) | `src/ui/` | same switch; generated wrappers in `src/iface/gen` (79 files, 525 symbols) |
| the month | `src/state/simClient.ts` | desktop: native Rust (`nativeMonth`, engine-gd); browser: TypeScript or wasm |
| new game, load, save, migration | `src/state/`, `src/engine/save.ts` | TypeScript (newGame steps partly in Rust: `creation_json`) |
| money and economy tests | `test/conserve.mjs`, `tools/baseline.mjs` | TypeScript by default; conserve already has `RS_TYPED` and `RS_IFACE=1` modes |
| parity proofs | `test/rs-*.mjs`, `test/native-month.mjs` | TypeScript is the answer key |
| page's own state copy | store `game` | the whole state, adopted from Rust every month (`ifaceAdopt`) |

**What Rust does not answer yet.** Of the 684 symbols the interface uses, **524 already have a Rust wrapper**.
160 do not; 98 are constants, labels and classes (stay as data), and **62 are functions**:

- the month and its plumbing (14): advanceMonth(With), advanceUntilAttention(With), nativeMonth, nativeMonthAhead,
  nativeSpan, finishNativeMonth, forgetLaneTown, helperShards, installRsDrive, engineRs, engineSwitch, useRustEngine,
  rustAsked, stopRule;
- creation and saves (17): initEcon, normalizeParcels, migrateHolderIds, migrateNegs, restoreCutsHere,
  reviveEconomy, describeSetup, saveGame, loadGame, listSaves, deleteSave, clearAllSaves, exportSaveText,
  importSaveText, openingPriceLevel, openingVac, competitorOpeningRange;
- actions (6): applySplitFeatures, closeDeal, closeRaiseNow, hangUpOnCall, bidRound, autoLeaseYear;
- reads (25): planDevelopment, portfolioQuote, landPricesFor, landRead, streetView, devMix, economyByIndustry,
  capPremiumOn, condScore100, heldByRaises, loanBookTouched, maxRetailShare, monthLabel, negId, ownReadOf,
  ownerIndex, positionOf, productOf, productsForUse, saleExchangeLadder, serviceSpec, successorBar, zoneUseBar.

## 2. Order of work

| step | what | proof | estimate |
|---|---|---|---|
| 1 | this inventory and plan | none needed (docs and one read-only script) | 1 h (done) |
| 2a | port the 6 actions and 25 reads above to Rust arms, a few per PR, each with an `rs-action` replay | rs-action, rs-step, rs-drive --held, native-month | 3 to 5 days, ~8 PRs |
| 2b | desktop: actions and reads go to the native engine (`{t:"eng"}`, async store actions, module by module behind a flag); the page keeps only what the open panel needs, not the whole state each month | same, plus a short Godot "does it work" run | 1 to 2 weeks, ~10 PRs |
| 3 | `pnpm conserve` and `pnpm baseline` run on Rust: make `RS_IFACE=1` the default for conserve, add `ENGINE=rs` to baseline, compare one run of each against today's TypeScript numbers | the two runs match exactly | 2 to 3 days, 2 PRs |
| 4 | Rust regression tests: saved states (start, year 1, year 5, year 10, a bankruptcy, a crash) plus Rust's own expected hashes and numbers, checked in; `cargo test` and CI read them, no TypeScript needed | the snapshots are made while TypeScript and Rust still agree | 3 to 4 days, 2 to 3 PRs |
| 5 | **stop and ask the owner**: retire the one-file browser build, then delete `src/engine/` (types move to a small `src/types/`) | owner's decision | n/a |

Total before step 5: about 3 to 4 weeks of sessions.

## 3. Risks

| risk | guard |
|---|---|
| a port changes a number | every PR: rs-step, rs-drive --held, native-month, rs-action; conserve on Rust |
| async actions make the panels flicker or act on an old state | one module at a time behind a flag; the store waits for the answer before replacing `game` |
| CI's Rust jobs run out of time as replays grow | `RUST_PORT_PLAN.md` "Rules while the port runs": shard, never cut a proof |
| Rust's own tests freeze a bug | snapshots are taken only while TypeScript and Rust agree; a later change updates them with a stated reason, like BASELINE.json |
| the browser build drifts from the desktop | it keeps the wasm switch until step 5 |
| shelved `src/ui/next/` (274 imports) blocks deletion | decide with the owner in step 5: port its reused tables, drop the rest |
| the old map (`src/map/`, 20 imports) | frozen; goes with the browser build in step 5 |

## 4. Progress

### Step 3, conserve on Rust (2026-12-17)

`pnpm conserve:rs` (`tools/conserve-rs.mjs`) runs conserve on TypeScript and on the game on Rust (the month held in
Rust, the bot's calls answered by Rust) on the same seeds, and fails unless both reconcile every dollar and each
seed ends in the same game (`HASH=save`). `HASH_DUMP=<prefix>` writes the end states to diff.

| seed (20 years, the bot playing) | both engines reconcile every dollar | same end state? |
|---|---|---|
| 550991 | yes | **same game** |
| 22 | yes | **different** from game month 37 |
| 12007 | yes | **different** |

**The first difference (seed 22).** Reproduced from one saved state, so it is a calculation, not leftover memory:
`RS_TYPED=<dir> SEED=22 AT=36 node tools/rs-month-probe.mjs`. In month 37 the brokers' survey
(`propmarket.ts tickBrokerSurvey -> surveyClass`, Rust `month/surveys.rs survey_class`) prints one multifamily
cap at 9.6 in TypeScript and 9.576 in Rust (bbl 1000880005), and the multifamily cap index moves with it. Everything
after follows from that. (Also listed by the probe and harmless: `economy.servedM` holes, which a save writes as
null either way.) The likely place is the second best firm's price (`firm_limit`) for that building; not fixed yet.

**Why the existing proofs miss it.** rs-step, rs-drive and native-month replay games with no player, a few months
long. The conserve bot buys, borrows and sells for years, which reaches states they never see. So `pnpm conserve:rs`
is a needed proof in its own right, and **the desktop game today can drift from the TypeScript game after about
three years** on some seeds. Both stay internally consistent (every dollar booked).

**Consequence for the plan.** Steps 2b, 3 (switching conserve over) and 4 (Rust's own expected results) wait until
`pnpm conserve:rs` says "same game" on all three seeds: snapshots taken now would freeze a difference as the answer.

Not yet on Rust: `pnpm baseline` (it imports one engine bundle; the month there is still TypeScript). Next: give it
the same RS_TYPED drive conserve has.

### What step 2a really holds

Checked one by one, the 31 "actions and reads without Rust" are three kinds:

| kind | examples | what to do |
|---|---|---|
| Rust arm exists; the wrapper is skipped because the answer holds Infinity, NaN, a Map or a function, which JSON cannot carry | landRead, economyByIndustry, ownerIndex, portfolioQuote, planDevelopment (subset), bidRound | carry those values across (a JSON form for Infinity/NaN; Maps as pairs), then wrap |
| one-line pure helpers (no game state) | condScore100, monthLabel, negId | nothing: they move with the types to a small shared module in step 5 |
| no Rust arm | closeDeal, closeRaiseNow, applySplitFeatures, hangUpOnCall, streetView, devMix, capPremiumOn, productOf, productsForUse, serviceSpec, successorBar, zoneUseBar, saleExchangeLadder, maxRetailShare, heldByRaises, loanBookTouched | port, each with an rs-action replay |

### Parity reached (2026-12-17)

`pnpm conserve:rs`: seeds 550991, 22 and 12007, twenty years with the bot, **the same game on both engines** and
every dollar reconciled. The fixes, each found by the probes (`rs-shadow --bot`, `tools/rs-month-probe.mjs`):

| PR | the fault | where |
|---|---|---|
| #1549 | firms' comps read: a memo keyed on a full tape's length and last BBL | TypeScript |
| #1550 | the street's views kept for the whole month, reused by later steps | TypeScript |
| #1551 | the firms' location context, the same | TypeScript |
| #1552 | a new job's mix stored in sorted key order (`json!`) | Rust |
| this | the drive's copy-back kept old key order, so a later sum ran in another order | the test and browser drive (`rsDrive.ts`); the desktop reads the state fresh |

Lessons for the port: a memo must be invalidated by what it reads, never by a count; a cache keyed on the state
object lives for one step; a `json!` object sorts its keys, so a map built through one loses JavaScript's order.

Next: steps 2 to 4 above, with `pnpm conserve:rs` as the proof before each.

### Step 2 progress

| PR | moved to Rust | how | unwrapped left |
|---|---|---|---|
| #1556 | autoLeaseYear | its `worst` is Infinity only when the year has no signing; JSON writes it null, and the switch reads it back (`Spec.inf`, tools/rs-iface-gen.mjs HAND) | 61 of 62 |

Left in the first kind, and why each is not a field fix-up like this one: landRead (`option.beta` may be Infinity
or NaN, and both cross as null), economyByIndustry (a margin may be NaN or Infinity), landPricesFor (a typed array
answer), ownerIndex (Maps), portfolioQuote (a function), planDevelopment (Rust answers a subset of the plan).

### Baseline and regression on Rust (2026-12-17)

| PR | what |
|---|---|
| #1554 | `tools/baseline.mjs` runs the month on Rust with `RS_TYPED=<dir>`; a stale concession memo fixed |
| #1555 | step 4: `engine-rs/tests/regress.rs` replays five saved months natively and checks Rust's state hash (CI's rust job) |
| #1557 | two more stale TypeScript memos (a deed's basis month; the land price's crew index) |

**Step 3 done.** `pnpm baseline` on TypeScript and on Rust, six seeds × 300 months, on main e6b16c3:
**0 of 52 standing numbers differ** on any seed.

Step 2, next batch: non-finite numbers now cross as a marked string (`actions/mod.rs jn`, decoded by the switch's
reviver), which wraps landRead and economyByIndustry; positionOf and heldByRaises (Rust already had both; the UI
imported them through re-exports the generator does not follow); new arms for streetView, saleExchangeLadder;
ownReadOf wrapped for the player's own reader (`you`).

### Step 2: the bid round, the split drawing, and what the UI still runs in TypeScript (2026-12-17)

- **bidRound.** The property file read one number of the round (the top bid). It now calls `propmarket.ts
  streetBestBid`, which Rust answers (`actions/street.rs streetBestBid`); rs-action: 400 replays match. No screen
  calls bidRound itself, so its HAND skip is gone.
- **applySplitFeatures** (`lotsplitGeom.ts`) is geometry on the map's features (polygons cut along a split's lines),
  with no game state: it stays TypeScript and moves with the UI in step 5.

What the UI still imports from `src/engine/` that is not a Rust answer (`tools/lib/rs-iface-lists.mjs`), by kind:

| kind | functions | Rust entry that replaces it |
|---|---|---|
| the month | sim advanceMonth, advanceMonthWith, advanceUntilAttention, advanceUntilAttentionWith, restoreCutsHere, stopRule; nativeMonth nativeMonth, nativeMonthAhead, nativeSpan, finishNativeMonth, forgetLaneTown | `month_run_held` (wasm and engine-gd), with `attention_json` for the stop rule; the TS path is the browser build's |
| the switch's own plumbing | rsDrive installRsDrive, landRs useRustEngine, engineSwitch, rustSetting rustAsked | none: deleted with the TS month (they choose between the engines) |
| a new game | market initEcon, openingPriceLevel, openingVac; mix normalizeParcels; rivals competitorOpeningRange; holderIds migrateHolderIds | `creation_json` (engine-rs creation/, proven by test/rs-newgame.mjs); normalizeParcels and migrateHolderIds by `parcels_load` and `state_hold` on load |
| saves | save saveGame, loadGame, listSaves, deleteSave, clearAllSaves, exportSaveText, importSaveText | `state_held` (the save's text) and `state_hold` (a loaded save); listing and deleting saves is storage, page side |
| pure helpers (no state) | monthLabel, productOf, productsForUse, serviceSpec, negId, successorBar, describeSetup, reviveEconomy | none: move with the types to a UI module in step 5 |
| geometry | applySplitFeatures | none: UI module in step 5 |

### Step 5 groundwork: what the app still imports from the engine

`node tools/no-engine-imports.mjs` counts the app's imports of `src/engine` (outside the engine, its Rust bridge and
the switch's wrappers). At this PR: **600 imports of values in 130 files, 16 type-only in 16 files** (before: 688
and 145).

| moved | where |
|---|---|
| every type-only import of the app (56 types from 18 modules) | `src/shared/engineTypes.ts`, one file of `export type` lines; the declarations move into it when `src/engine/` goes |
| the product catalogue, whole (productOf, productsForUse, PRODUCT_TYPES, ...) | `src/shared/products.ts`; `engine/products.ts` re-exports it (the interface generator follows that) |
| monthLabel, negId, partyKey, TAX_RATE, MILL_RATE, PEER_SOURCES | `src/shared/{types,negotiation,value,peers}.ts`, verbatim |

Left in the engine on purpose: successorBar (reads the fund's ledger, fundDeployment), the industries tables (built
by code, not literals).
### Step 2b started: actions on the native engine (2026-12-17)

The async path is built once: `src/iface/runtime.ts nativeAnswer` (the async counterpart of `rustAnswer`, the same
argument encoding and landing) and `src/state/nativeActions.ts runAction` (the flag, one action at a time). Off by
default: `?native-actions=1` or localStorage `bw-native-actions` = "1". With it off, the store calls TypeScript
synchronously exactly as before.

On it now: cancelRaise, closeDeal, offer (negotiate), acceptCounter, walkAway, appealTax (fileTaxAppeal). Proof:
`node test/native-actions.mjs --typed <dir>` (the typed WebAssembly build behind the same async call): 661 actions as
TypeScript answers them, and each result held for the next action with no crossing.

Left on TypeScript: closeRaiseNow. Rust's raise close (a legacy save's raise; new games cannot open one) leaves the
households' savings different in one case (seed 550991 month 2). Fix in engine-rs month/raise.rs before moving it.

**What 2b still needs**

| piece | plan |
|---|---|
| the other store actions (~120) | the same `runAction` call, a batch a PR, each added to test/native-actions.mjs |
| the panels' reads (~420 wrapped functions, synchronous in React) | the native engine cannot answer synchronously. Plan: each panel's reads become one batched async query when the panel opens and when `game` changes (a `useEngine(read, args)` hook that shows the last answer, then the new one), the month's state still parsed on the page until every panel reads this way |
| the flag on by default | once every action is on the path and a Godot "does it work" run passes |
| month, save and new game | already in Rust on the desktop (month), or JSON (saves); new game runs in the town worker in TypeScript: give the worker the native engine's `creation_json` (openGame) through the page |


### Step 5a: the browser build retired (owner, 2026-12-17)

| PR | removed | kept, and why |
|---|---|---|
| #1572 | `playable/` (committed HTML and zips), the browser zip and its launchers, `pnpm package` / `package:playable`, `test/playable-fresh.mjs` | `pnpm package:onefile`: the Godot window's page. CI builds it and opens it as Godot does (`test/page-loads.mjs`, `?godot`) |
| #1573 | the shelved shell `src/ui/next` (`?ui=next`): Shell and the pages only it drew | the tables Classic reuses, moved to `src/ui/kit/` |
| #1574 | the browser map's view: `src/map/MapView.tsx`, style, sea, parkWalks, Badges, EventPops, `src/ui/MapBoundary.tsx` | `src/map` data helpers the Godot bridge reads; `src/map/real` (RealCity), which builds the models of the property file's and Build desk's 3D views in the Godot window |
| #1579 | `?engine=rs` in the page's sim workers (the worker now plays the TypeScript month, the desktop's fallback) | `engineSwitch`, `landRs`, `rsDrive`: the parity tests drive them from Node |

**What still needs `src/engine/` before it can be deleted:**

- the page imports about 600 values from it (`node tools/no-engine-imports.mjs`), the panels most of all; each needs a Rust answer through `src/iface` or a move to `src/shared`;
- the month's fallback: when the desktop's native engine cannot play a month, the page's sim worker (or the page) plays it in TypeScript (`state/simClient.ts`, `simWorker.ts`); deleting the engine means no fallback, or a wasm one;
- a new game, saves and load (`engine/save.ts`, `newGame`): partly in Rust (`creation_json`, `state_hold`) but driven from TypeScript;
- the parity proofs (rs-step, rs-drive, rs-action, rs-iface, native-month, conserve:rs) use TypeScript as the answer key; step 4's own Rust regression tests (`engine-rs/tests/regress.rs`) are the replacement and must cover what they check first;
- `src/map/real` (RealCity) for the 3D views: needs a replacement or the owner's call to drop those views (it does not import the engine much, but it is the last three.js/MapLibre code).
