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
| 5 | **done 2026-12-18** (owner approved): `src/engine/` deleted; types in `src/shared/types/engine/` | see "Step 5 done" below | 4 PRs |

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

On it now: cancelRaise, closeRaiseNow, closeDeal, offer (negotiate), acceptCounter, walkAway, appealTax (fileTaxAppeal). Proof:
`node test/native-actions.mjs --typed <dir>` (the typed WebAssembly build behind the same async call): the store actions on the native path (999+ proven; test/native-actions.mjs) as
TypeScript answers them, and each result held for the next action with no crossing.

closeRaiseNow's one difference (households' savings, seed 550991 month 2) was the test's, not Rust's: the harness
handed TypeScript its state without the reviver, so the savers' typed arrays read as `{__ta, b64}` objects and
TypeScript found no money to commit. Read back whole, both engines take the same local cheques.

Store actions M to Z, first batch (20): refi, placeMezz, paydownLoan, payOffLoan, proposeBts, raze, program, opsPolicy,
setSaleInstructions, runBestAndFinal, takeBid, prebuild, sellPortfolio, repricePortfolioSale, pullPortfolio,
serviceWorkout, offloadNote, offerStreetBook, takePrivate, payOffAtDiscount. sellNote and discountedPayoff are only
refused in a 3-month run, so native-actions' default run also plays them on seeds 550991, 12007, 22 to month 8.
Second batch (9; rateCap came in the A to L batch): respondLoi (now answers a promise; its three callers await it), reprice, renovate,
openFacility, refiFacility, repayFacility, releaseFacility, raiseFund, repayCredit; repayFacility, releaseFromFacility
and repayLoc join the wide run. Not moved, and why: closeRaiseNow (moved by #1587, not here); setGoal (newGoal is
a read that builds the goal, not an action on the state); setBuyBox, toggleWatch, setNoUnsolicited, setAutoCure,
setDepositBank, setCashMgmt, setDebtPolicy, setFundSplit (the page writes one field of `game`; no engine function);
the rest of M to Z are page settings (no `game`).


**What 2b still needs**

| piece | plan |
|---|---|
| the other store actions (~120) | the same `runAction` call, a batch a PR, each added to test/native-actions.mjs |
| the panels' reads (~420 wrapped functions, synchronous in React) | the native engine cannot answer synchronously. Plan: each panel's reads become one batched async query when the panel opens and when `game` changes (a `useEngine(read, args)` hook that shows the last answer, then the new one), the month's state still parsed on the page until every panel reads this way |
| the flag on by default | once every action is on the path and a Godot "does it work" run passes |
| month, save and new game | already in Rust on the desktop (month), or JSON (saves); new game runs in the town worker in TypeScript: give the worker the native engine's `creation_json` (openGame) through the page |

### The load path on the native engine (2026-12-17)

`?native-load=1` (or localStorage `bw.nativeLoad`): a save's resume (save.ts prepareSaveForResume) runs in Rust
(`src/state/nativeLoad.ts`, `iface/runtime.ts nativeResume`; Rust's arm `actions/creation.rs`, `creation/load.rs
load_save`). `test/native-load.mjs`: 40 saves (seeds 550991, 12007; months 0 to 12; the refusals) resumed byte for
byte as TypeScript resumes them. Still TypeScript: a save older than version 40 (its shape migrations, save.ts
migrateSaveState; Rust refuses it and the page falls back), migrateHolderIds before holder ids v2, and the setup
screen's price preview (platWorker.ts: a worker holds no typed engine; Rust's openingPriceLevel/openingEcon pieces are
there for when the preview moves to the page). Deleting src/engine/ means refusing saves older than version 40, or
porting their migrations: the owner's call.

### The app's reads outside the panels and the store (2026-12-17)

Every value `src/ui/` (outside `panels/`), `src/godot/`, `src/map/` and `src/data/` imports from the engine, checked
one by one against Rust's arms (`tools/lib/rs-iface-lists.mjs`): all but six were already wrapped by the switch.

| PR | the call | what |
|---|---|---|
| #1575 | AutoPlay's `stopRule` (a closure) | split into `stopRuleData` + `stopAt`; Rust arms (`actions/debt.rs`, on `attention.rs`'s stop rule), wrapped, rs-action replays |
| #1576 | econView / BizSheet's industries tables; developable's `farMaxFor` | `N_IND` and `IO_A` join the tables #1571 moved to `src/shared/industries.ts`; `farMaxFor` imported from proforma, where it is wrapped. `tools/mechanism-audit.mjs` now reads `src/shared` too (198 unsourced, the honest count) |
| #1578 | econView's `reviveEconomy`; GameSetup's `competitorOpeningRange` (a closure) | `reviveEconomy` and its column layout to `src/shared/economyCols.ts`; GameSetup calls the wrapped `competitorOpeningTable` and `openingRank` (`src/shared/rivals.ts`) |

Value imports of the engine in these folders (`src/ui/next` and `src/map` apart): **79 before, 76 after**; the 76
left are calls the switch wraps (Rust answers them) and import from `@/engine` until the wrappers become the import
path in step 5. Left here on purpose: `src/iface/runtime.ts` (the switch itself: resolveRec, migrateNegs, loanBookTouched,
rustAsked) goes with the TypeScript engine.

**For the browser-build retirement session** (frozen or shelved code, not ported):

- `src/map/` (old browser map, 3 files): 14 engine functions, every one wrapped by the switch. Nothing to port; it
  goes with the browser build.
- `src/ui/next/` (shelved shell, 22 files): 141 engine functions; 140 wrapped. Not wrapped: `market.openingVac`
  (CityNext; part of a new game, `creation_json` answers it in Rust). Imported through `dev.ts`'s re-exports, which
  the generator does not follow: `maxRetailShare`, `MIN_COVERAGE`, `maxFloorsFor`, `maxCoverageFor`,
  `zoningEnvelope`, `zoneUseBar`, `devMix` (BuildDesk, scheme.ts), and `lenders.CONSTRUCTION_LENDER`. Port what
  Classic reuses (its tables), drop the rest (step 5, the owner's decision).
### Step 2b, the screens' reads on the native engine (2026-12-18)

`?native-reads=1` (localStorage `bw-native-reads`): the page keeps a cache of the native engine's answers for the
state on screen (`iface/runtime.ts nativeReadsFill`, `state/nativeReads.ts`). A wrapped read is served from it when the
same read was answered on this state, else TypeScript answers and the read is noted; after each new state and after a
render that missed, the page asks the engine for every noted read and the screens that call `useNativeReads()` (the
property file, the Build and Acquire desks, the competitor cards) render again. Their memos key on
`nativeReadsVersion()`. `test/native-reads.mjs`: 1292 reads after a fill, 860 from the cache, every one as TypeScript
answers it. Found on the way: `jobTrouble`'s wrapper sent the job where the arm takes its index (fixed).

The rest of Classic's panels move onto the cache the same way, a few desks a PR (`useNativeReads()` in each component
that reads, `nativeReadsVersion()` in each memo over a read). `test/native-reads.mjs --panels` opens each panel listed in
`test/native-panels/*.tsx` on one game: its markup after the fills must be TypeScript's byte for byte, and the reads it
served from the cache and still answered in TypeScript (an argument not the state's) are counted per panel.

Left: the first render after a new state still answers in TypeScript (the fill lands after it); reads whose arguments
cannot cross yet (the 116 names the test lists) answer in TypeScript; then the flag on by default.

## Step 5 done: the TypeScript engine is deleted (2026-12-18)

The owner approved the delete ("It's fine if the engine breaks, just get it done"); saves older than version 40 are
refused. Four PRs:

| PR | what |
|---|---|
| #1613 | the engine's declarations, emitted by the compiler, checked in as `src/shared/types/engine/*.d.ts`; `src/shared/engineTypes.ts` reads them |
| #1616 | Rust-only wrappers: `tools/rs-iface-gen.mjs` writes `via(name, spec)` from the declarations, no TypeScript import; no engine answer gives an action's state unchanged or a read's safe empty value (`spec.none`, the return type's zero; 15 reads have none and throw). The app imports `@/iface/gen/<m>`; the vite redirect is gone. The month is native only (`src/state/nativeMonth.ts`; cut lots read back from the engine's table, spans stop on Rust's stop rule); `simWorker.ts` deleted |
| #1618 | the last app imports: new game dealt only natively; saves stored as held (Rust's `load_save` unpacks and refuses before v40); cuts on load natively; pure helpers (lotsplitGeom, isIronman, devMix, openingVac, normalizeParcels) to `src/shared`; the setup screen's price preview dropped |
| this | `src/engine/` deleted (134 files), with the bundle plumbing (`pnpm engine`, `test/mkengine.mjs`, `entry.mjs`, `fresh.mjs`) and the TypeScript-against-Rust parity tools (rs-step, rs-shadow, rs-drive, rs-action and its modules, rs-newgame, rs-land, rs-month, rs-state, rs-load, rs-stop, rs-runner, rs-player, rs-math, rs-parity, rs-gaps, rs-browser, native-month/actions/load/reads, natswans, desk/lender-file/loc/rival-parity, helpers/worker-determinism, land-fast, conserve-rs, rs-types, rs-tables, runner-table, value-parity, perf-identical, math-args, rs-month-probe, rs-regress, engine-gd-test, native-bench, ts-engine-uses, no-engine-imports). CI smoke: tsc, the page's vite build, godot-decoupled, godot-facades, old-readers, rs-iface-gen --check, rs-arms, engine-rs --check, engine-rs `cargo test`. The rust job keeps cargo test, `--verify` and Rust's own regression games; the replay job is gone |

**Left (not done here):**

- **Harnesses on the TypeScript bundle** (~450 scripts in test/ and tools/, most of `pnpm check`, `pnpm gate`'s
  city-accept/invariants/vehicles, baseline, the MDGA instruments): each fails until it is moved to the typed Rust
  build (`test/rs-engine.mjs`, as conserve and extleak were) or retired. The nightly full suite will be red until then.
- **Source audits that read `src/engine`**: rng-discipline, rng-audit, mechanism-audit (and `pnpm mechanism`'s ratchet,
  MECHANISM_BASELINE.json): out of smoke; retarget to `engine-rs/src`.
- **The one-file browser build** (`playable/`, test/playable-*): out of smoke; it plays no month without the native
  engine. Its retirement is #1572's.
- **Not yet tried in the desktop app**: the native-only month (cuts, spans), load, new game and the safe empty
  values. Expect breakage to surface in play; `window.__iface.totals()` counts the calls that got no answer
  (`fell`).
- The setup screen's opening-price preview (needs Rust's openingPriceLevel/openingEcon on the page).

## The browser build retired (owner, 2026-12-17)

| what | removed | kept, and why |
|---|---|---|
| the one-file browser build | `playable/` (committed HTML and zips), the browser zip and its launchers, `pnpm package` / `package:playable`, `test/playable-fresh.mjs` | `pnpm package:onefile`, the Godot window's page. CI builds it and opens it as Godot does (`test/page-loads.mjs`, `?godot`): with no native engine the page must refuse a new game and say why, and throw nothing |
| the shelved new shell (`?ui=next`) | `src/ui/next`: Shell and the pages only it drew | the tables Classic reuses, in `src/ui/kit/` |
| the browser map | `src/map/MapView.tsx`, style, sea, parkWalks, Badges, EventPops, `src/ui/MapBoundary.tsx` | the `src/map` data helpers the Godot bridge reads; `src/map/real` (RealCity), which builds the models of the property file's and Build desk's 3D views in the Godot window. Retiring it means a Godot render for those views or dropping them: the owner's call |
| `?engine=rs` | went with the TypeScript month (#1616, #1620) | |
