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

## 3. Tests and tools (567 scripts, plus `tools/conserve-rs.mjs`; each one sorted in section 6)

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

## 6. The scripts sorted: KEEP on Rust, RETIRE with TypeScript, DELETE (2026-12-18)

**Status after #1620** (src/engine/ deleted): 85 of the 88 parity tools and all 7 pieces of plumbing are gone; the
other three parity tools stay in Rust-only form (test/rs-arms, tools/rs-iface-gen, tools/lib/rs-iface-lists, as
section 3 said). test/entry-kind went with them. The harnesses run on Rust by default (`harnessEngine()` in
test/rs-engine.mjs); each KEEP script that still imports the bundle fails until it is moved. Every KEEP script moved
before the delete carries a TypeScript-against-Rust proof in its PR; one moved after it is checked against the
last commit with the TypeScript engine (b19bcea^), or, where TypeScript's answer was a stale memo, the difference is
explained.

Every one of the 567 scripts of section 3 (on main c5c1b5f77), sorted by what it is for. Made by
reading where each is wired (`pnpm gate`, `pnpm check`, a package script, check.yml, full.yml), which scripts import it,
which engine functions it calls and whether Rust answers each (`test/rs-engine.mjs`: a wrapper in `src/iface/gen`, or
a constant in `src/shared`), and by running each for 20 s on main to find the ones already broken.

| group | scripts | what happens to them |
|---|---|---|
| **KEEP, the gate and the standing checks** | **21** | ported to the Rust build one harness a PR (`ENGINE=rs`, `test/rs-engine.mjs`), each proved to print what its TypeScript run prints |
| **KEEP, the suite** (`pnpm check`, package scripts, CI) | **206** | ported in batches as the harness answers their calls: 48 of them already call only functions Rust answers |
| **RETIRE with TypeScript: parity tools** | **88** | prove Rust equal to TypeScript; nothing to compare once it is gone. **85 deleted in #1620**; rs-arms, rs-iface-gen and rs-iface-lists kept, Rust-only |
| **RETIRE with TypeScript: its own plumbing and bookkeeping** | **7** | the bundle, its freshness check, counts of the app's TS imports. **All deleted in #1620** |
| **RETIRE with TypeScript: loose probes** | **240** | one-off probes, playtests and instruments in no gate, suite, script or CI; rebuilt on `rs-engine.mjs` if a question needs them again |
| **DELETE now** (stale) | **5** | already broken on main: they call engine functions or files that no longer exist |
| total | 567 | |

### KEEP: the gate and the standing checks (21), in porting order

| script | what it is | Rust answers its calls? | on Rust |
|---|---|---|---|
| test/conserve | pnpm conserve / conserve:full (gate, check) | every call has a Rust answer | #1607 (same end-state hash, 3 seeds x 20 years) |
| test/extleak | pnpm gate | every call has a Rust answer | #1611 (same report, the gate run) |
| tools/qualitytest | pnpm quality | every call has a Rust answer | #1617 (same table, 3 seeds x 20 years) |
| test/city-accept | pnpm gate, pnpm report | every call has a Rust answer | #1615 (same report, 2 towns x 10 years) |
| test/invariants | pnpm gate | needs 4: checkInvariants, holdingValue, saleTaxQuote, noiYr |  |
| test/vehicles | pnpm gate | needs 6: vehicleOf, purseOf, routeProceeds, ownersShareOfProceeds, jvConsent, checkInvariants |  |
| tools/baseline | pnpm baseline / baseline:check (BASELINE.json, check) | needs 4: genRentRoll, residenceVac, liveSpread, PRODUCTS |  |
| test/econ-accept | pnpm report | needs 1: addStock |  |
| test/sim-accept | pnpm report | needs 1: addStock |  |
| tools/econaudit-core | pnpm audit (its core) | every call has a Rust answer |  |
| tools/econaudit | pnpm audit | needs 1: addStock |  |
| tools/econstress | pnpm stress | needs 2: holdingValue, noiAfterTaxYr |  |
| tools/exploit-bots | pnpm exploits | needs 8: capitalRow, conveyedGrade, SALE_BROKERAGE, playerDebtOn, CHASE_M, moneyProbe, ... |  |
| tools/proof | tools/proof.mjs (smoke alarm) | needs 2: householdStats, realPayRel |  |
| tools/competitor-proof | full.yml century | needs 9: mindFlat, BELIEF_ALPHA, BUILT_CLASSES, forecastLambda, devTeamOf, devScheme, ... |  |
| test/money-audit | pnpm money-audit (check) | needs 5: moneyProbe, mcut, mancestry, ledgerSum, ledgerGross |  |
| test/run | pnpm test (the suite runner: rewritten over the Rust build) | runs the suite: rewritten over the ported harnesses |  |
| tools/mechanism-audit | pnpm mechanism, CI smoke (retarget to engine-rs/src) | reads source, not the engine: retarget to engine-rs/src |  |
| tools/rng-audit | pnpm rng-audit, CI smoke (retarget to engine-rs/src) | reads source, not the engine: retarget to engine-rs/src |  |
| test/rng-discipline | CI smoke (retarget to engine-rs/src) | reads source, not the engine: retarget to engine-rs/src |  |
| tools/floor-demand | generates src/citygen/floorDemand.mjs (read src/shared) | reads src/engine/industries.ts: read src/shared instead |  |

money-audit is the one that needs Rust itself to change: it traps every balance write in the TypeScript month
(`moneyProbe`, property setters) and every `mleg`. Rust needs the same probe (legs and writes recorded behind a
feature) before it can be ported. tools/exploit-bots uses the same probe.

**How a harness is ported** (the four above): `const E = await harnessEngine()` (test/rs-engine.mjs) in place of the
bundle's import; every edit the harness makes to a state in place is followed by `E.touched?.(g)` (`{ town: true }` when it
edits the parcel table); run once with `RS_VERIFY=1 ENGINE=rs` for a few months (it fails naming any unmarked edit); then the
TypeScript run and `ENGINE=rs` must print the same report; add the harness to check.yml's `rust-only` matrix and an
`<name>:rust` package script. A function with no Rust answer reads as undefined and is named on stderr: give it an arm
(a wrapper, or `EXTRA` in rs-engine.mjs for an arm the page never calls) first.

### KEEP: the suite (206)

Listed with what Rust does not answer yet (blank: ready to switch to `harnessEngine()` now).

**test/** (196): abatement-bid (asOutsider, dealView, firmLimit +1), advance (quote, conveyedGrade, conditionOk +2), appraisal (holdingValue, condGrade, rawMarketAppraisal +3), approach-floor (rng, holderView, holderFloor +1), assemble-build (siteRoot, advanceUntilAttention), assemble (siteRoot, resolveRecBare), attention-route, auto-wait (scoreVacOf, overallScore, autoWaitMonths), autolease-market-floor (autoMarketFloor), autolease-size-limit (isMajorLease), balloon-holdover (openWorkout, checkInvariants, reinstateFundedForeclosures +2), bank-seizure (bankOf, tickLenders, tickReceivership), best-and-final (standingTop, sellerNeeds, PRICE_TICK), bid-counter (CHASE_M, forgoneOf), breakeven (residualScheme), broker-later (signLoi), broker-reach (reachOf, LISTED_REACH, exclusivePays +1), brokercall, bts (btsRentRead, BTS_START_WINDOW_M, BTS_TERM_DEFAULT_Y +1), build-class-arms (BUILD_TIERS, openingCondIdx, condCeiling +6), build-grades (BUILD_TIERS, condCeiling, partSpec +2), build-spec-arms (condCeiling, openingCondIdx, condGrade +3), builder-firms, buybox (creditBrokerFee), casualty-rebuild (BUILD_MONTHS, casualtyLoss), cheap-buy-loan (PRODUCTS, quote, monthlyPayment +2), cityclass-rents (cityFloorIntensity, cityClassFactor, REF_CITY_FAR), class-race, closing-gates (dealView, firmLimit, hasPlanAt +2), concessions (typicalSuiteSf, genRentRoll, clearRivalClaims +3), contract-listing (checkInvariants, reconcileContracts), contract-price (tenderQuote, siteSeason, takeoverPrice +2), covenant-ltv (LOC_LTV), covenant-t12 (COVENANT_TRAIL_M), covenant, credibility (credibilityK, varianceRatioK, credWeight), crews, cycle-dev, dark-ask (reviewAsk, darkCostStep), dead-letters (checkInvariants, withdrawDeadLetters), deal-room (teamOf, ensureTeams, dealRoom +9), dealt-opening (FIRM_KINDS, openingProbe, openingBuilders +9), deed-goes, deedledger (deedIrr, deedCfProbe, openWorkout +2), delivered-condition (condGrade, overallScore, checkInvariants +1), delivery-appraisal (landAppraisalFloor, wreckCost, vacantPossessionCost +2), delivery-notice, demise (blockIdentity, genRentRoll, matchBlock +1), design, drawdown (OPENING_VAC), econ-shape, economy (mulberry32Step, economyStreamStep, ledgerSum +11), empty-room (rowOn, duressOffer, syncDebt +5), entry-kind (sourceOf, firmCeiling, investorSeats +2), exchange-boot (applyExchangeReplacement, rivalCanClose, EXCHANGE_WINDOW_M), facility, firm-capital (legacySource, sourceOf, foundMind +4), firm-mind (foundMind, capitalRow, sourceOf +21), firm-position (CLOSES_PER_PRO, DEAL_WORK_M, LOOKS_PER_CLOSE +3), firm-tax (capitalRow, capitalTaxStatus, legacySource +19), firms, flat-comps-window, floating (expectedPolicyAvg, shortIndexFor, quote +4), foreclosure-credit-bid (courthouseBid, foreclosureSale, depositsOn +2), free-listing, fund-builds (checkInvariants), fund-clock (capitalRow, rowsOf, horizonOf +4), fund-default (depositsOn, tickFund, fundAdvanceRoom +3), fund-endgame (windDownFund, depositsOn, checkMilestones), fund-plumbing (packageCanClose, gpCapitalShare, saleTaxQuote +10), fund-save-migration (migrateSaveState, chargeFundEquity), fund-size (proRataFill, chungSlope, recordReturn +4), fund (totalLiquidity, poolLeft, openSources +13), fundsheet, glut (devPencils, forwardVacancy), goals, godot-dyn, godot-owned, godot-sel, ground-retail (maxRetailShare), gut-reno (condCeiling, condGrade), holder-alloc (eqIndex, ALLOC_REVIEW_MONTH, rebalanceSales), holder-ids (register, migrateHolderIds), holder-listing (holdingsOf, offend, isCold), holder-lives (kappaOf, survival, deathAgeAfter +12), housebroker (brokerIdFor, creditBrokerFee), households (packHouseholds, packHouseholdsForSave, mulberry32Step +9), inflation, insolvency-sale (openWorkout, checkInvariants), invariant-play (couponFundable, tickWorkouts, checkInvariants +1), jv-pool (sponsorShareOf, dealPartners, investorPool), jv (JV_DEAL_COST, saleTaxQuote, raiseLegalCost), keep-value (conveyedValue, dealView, deedHeldM +2), land-queue-curve (queueFactor), land-queue-monthly, land-scatter-recent (printLandTrade, landPrintScatter, tickLandRead), land-survey-monthly, land, leadlag (BUILD_MONTHS, ENTITLE_MONTHS, CONSTRUCTION_CLOSE_M), lease-shape (FREE_MAX_YR, leaseShape, paidShare +1), leasehold (groundRentRate, groundYieldPct, stackPayoff +3), leaseup-mark (stabilisedOccupancy, holdingValue, landAppraisalFloor +2), legmatch, let-edge (credibilityK, credibilityFromSums), levered-close (PRODUCTS), liquidity (holdingValue), listing-terms (voluntaryAtReserve, tickListingAbsorption, LISTING_TERM_M +1), loanbook (deskTotals, priceDesks, deskWillExtend +1), loc-draw, loc-pays-note (fundCashNeed), ltvdist (lenderAppetite), mandate-leverage (dealLtvCap, rowsOf, syncDebt +1), maturity-window (rowsOf, conveyedValue, dealView +6), memo-purity (memoCheck, rolloverReserve, conveyedValue +1), mezz-coupon, mezz-cure (openWorkout, depositsOn, settleForeclosures), min-lease-all, mixmatch, mortality, no-delivery-land-bump, no-purse-bids (bidRound, landBidRound, purseFloor +1), offmarket (stampApproach, holderView, holderFloor +6), one-envelope (townMaturity, cityInfillCap), one-suite-leg (seasonPlan, PLAN_CREDIT_M, PLAN_FADE_M +1), opening-land-survey, opening-notes (holderMind), orderbook, own-pools (OWN_POOLS, sourceOf, checkInvariants), ownership (register, holderMind), pay-ask (firmOffersOn, sellerWalkAway, listingReserve +3), paydown, peers (peerPop), pencils (HARD_COST_PSF, RENT_BASE), pipe-share (COMPLETION_SHARE, BUILD_MONTHS, refPipeShare), plates-blocks (genRentRoll, blockIdentity), playtest (genRentRoll), playthrough (checkInvariants, holdingValue, PRODUCTS), pnl, pool-entry (investorPool), principal-deaths (ensureMinds, principalDiesM, survival +1), products (PRODUCT_KEYS, PRODUCT_TYPES, projectCostMult +4), property-market (CAP_BASE, dealView, maxPrice +5), quality-arms (condGrade, opexPsf, recoverableService), quiet-clock (genRentRoll, clearRivalClaims, stopRule +1), quiet-treaty (conveyedValue, sellerTerms, bidRound +3), rate-stress, realism, refi-bind (debtCollateral, quote), refi-pledged (refiFacilityRelease), refi-strong (collateralHaircut, lenderAppetite, quote +4), relief-ask-once (autoLeaseDesk), rent-chart (addStock), rentable (REF_PLATE_SF, noiYr), rentexp-pencils (developerOptimism, devPencils), reo-books (openReoPortfolio, bookReservation), reo-package-payee (moneyProbe, mancestry, openReoPortfolio), repudiate, reputation (outcomeEvidence, sizeWeight, scoreOf +6), residual-recon (PLAN_LEAD_M), revealed-premium (holderView, holderFloor, streetSaleCost +8), rival-assembly (checkInvariants), rival-capital (lpNetIrr, BAND_TERMS, outcomeEvidence +5), rival-husks (FUND_INVEST_M), said-did, sale-instructions (applySaleInstructions), score-card (BUILDING_WEIGHTS, partNew, PROGRAMS +9), scoreboard, seizure-shortfall (stackPayoff, depositsOn, checkInvariants), seller-stats (bidRound, landBidRound, listingReserve +1), setup (DEFAULT_SETUP, simulateHistory, sourceOf +2), shortage (OPENING_VAC, residenceVac), small-lot-rungs (envelopeRealisation, zonePermits, MAX_COVERAGE +1), span-months (advanceUntilAttention), spec-rent (specRentMult, dealView, valueTo +2), standing (MILESTONES), station (demandModel), stories, stream-partition (RNG_CHANNELS, initStreams, migrateSaveState +3), streetrolls, succession (ensureMinds, RETIRE_AGE, eqOf +11), suite-occ (blockIdentity, typicalSuiteSf, stackForUse), swanfork (industryStress), take-private (conveyedValue, sellerTerms, conveyedDeed +2), tape, tenantmoves (signLoi), ti-probe (concessionPressure), tour-bargain (bargain, tourOpen, letterTerms +3), town-mix (cbpRate, cbpFirms, empShare +22), unsolicited-portfolio (tickPortfolio), unzoned (zonePermits), vac-tape (residenceVac), vacdist (OPENING_VAC, residenceVac), vactails (OPENING_VAC), variance-findings (checkInvariants), visible-buyers (portfolioBuyerDepth), year-on-record

**tools/** (6): deepplay (checkInvariants, replacementCostPsf, locationRentMult), economy (INDUSTRY_IDS, tickFirms, tickHouseholdRegister +4), households (tickHouseholdRegister, householdStats, islandRenterHouseholds +1), rail-audit, rails, scoreboard

**tools/mdga/** (4): feasibility (MAX_COVERAGE), growth, landtape (MAX_COVERAGE), plan-vs-delivered (MAX_COVERAGE, holdingValue, noiYr)

### RETIRE with TypeScript (335)

Parity tools (88): test/desk-parity, test/helpers-determinism, test/land-fast, test/lender-file-parity, test/loc-parity, test/native-actions, test/native-load, test/native-month, test/natswans, test/rival-parity, test/rs-action, test/rs-action/acquire, test/rs-action/assembly, test/rs-action/buy, test/rs-action/buybox, test/rs-action/buying, test/rs-action/city, test/rs-action/common, test/rs-action/comps, test/rs-action/creation, test/rs-action/credit, test/rs-action/debt, test/rs-action/debtreads, test/rs-action/deskreads, test/rs-action/dev, test/rs-action/filings, test/rs-action/firmreads, test/rs-action/fund, test/rs-action/groundlease, test/rs-action/jv, test/rs-action/leasehold, test/rs-action/leasereads, test/rs-action/leasing, test/rs-action/lendersreads, test/rs-action/loanbook, test/rs-action/mix, test/rs-action/offmarket, test/rs-action/opening, test/rs-action/owners, test/rs-action/paper, test/rs-action/peers, test/rs-action/portfolio, test/rs-action/purchase, test/rs-action/queries, test/rs-action/reads, test/rs-action/recap, test/rs-action/renovation, test/rs-action/sell, test/rs-action/settings, test/rs-action/sitegeo, test/rs-action/standing, test/rs-action/stories, test/rs-action/storyline, test/rs-action/street, test/rs-action/study, test/rs-action/takeprivate, test/rs-action/valuereads, test/rs-action/views, test/rs-action/zoning, test/rs-arms, test/rs-browser, test/rs-drive, test/rs-gaps, test/rs-iface, test/rs-land, test/rs-load, test/rs-math, test/rs-month, test/rs-newgame, test/rs-parity, test/rs-runner, test/rs-shadow, test/rs-state, test/rs-step, test/rs-stop, test/worker-determinism, tools/engine-gd-test, tools/lib/rs-iface-lists, tools/math-args, tools/native-bench/dump-giant, tools/native-bench/dump, tools/perf-identical, tools/rs-iface-gen, tools/rs-month-probe, tools/rs-regress, tools/rs-tables, tools/rs-types, tools/value-parity

Plumbing and bookkeeping (7): test/.entry-ops (the bundle's module list), test/entry (the bundle's module list), test/fresh (bundle freshness (passes vacuously with no sources)), test/mkengine (pnpm engine), tools/no-engine-imports (counts app imports of src/engine (zero by definition)), tools/runner-table (sim.ts against runner.rs (runner.rs is the month)), tools/ts-engine-uses (same)

Loose probes, **test/** (116): _band-vol, _ind-band, _split-probe, _start, _tier-buyers, _tier-choice, _tier-probe, _tier-probe2, approach-toast, assemble-razed, attention-load, attention, audit, auto-lease, banks-compete, banks, belief-cycle, blind-bid, books, bts-listing, build-years, buildout, capital-plan-cash, city-anonymous-capital, citygov, coinvest, continue-path, deed-leaves, deep-bugs, delivery-networth, dev-scheme, dev-team, devyield, dry-powder, econ, economy-honesty, economy-plausibility, facility-renew, filed-plans, firm-record, flip, forecast-record, foreclose-funded, friction-residence, fund-end, giant-perf, glut-transmission, godot-signs, great-city-perf, groundlease, holder-events, holder-floor, holders-stream, industrial-exit, land-appraisal-check, land-approach, land-contract, landshare, late-densify, lease-outlook, lease-up-cost, leaseup-reserve, leaseup, loan-payoff, loc-auto-paydown, loc-coverage-trail, loc-defends-deed, loc-keeps-alive, loc-pays-loans, loi-counter, loi-fund-sign, memory, merchant-exit, mezz-sale, neg-migrate, negotiation, opening-firm-reviews, opening-plans, parent-capital, play50, playdev, portfolio-sale, prelet-delivery, principal-ages, private-borrow, private-credit, private-mezz, property-history, refi-broken, rent-anchor, rent-why, reuse, rival-builders, rival-builds-probe, rival-deedledger, rival-loans, rival-smart, sale-keeps-listing, sale-offers-surface, save-firm-minds, save-migration, save-resume, settle-read, stats, street-grade, supply-answers, supplyqueue, talk-room, tape-looks-gate, tax-appeal, tenant-dark-alert, tenantmarket, title-transfer, underwriting, vacant-lease, why

Loose probes, **test/stress/** (3): 33-determinism, A-null-player, B-capital-markets

Loose probes, **tools/** (59): appraisal-ask-probe, ask-extremes, ask-response, bankplay, billion-2050, broker-draw, build-cycle, buyer-variety, century-play, century-report, century, centuryfork, claim-gates, constants-probe, constants, coverage-move, demand-top, devprobe, economy-century, envelope-move, envelope-seam, firm-flows, firm-iq, firm-tax-probe, firm-variety, flats-ask, flats-search, holder-floors, holders-report, households-life, land-tape, loan-competition, market-vs-ceiling, office-capacity, one-answer, perf-engine, plan-library, plate-move, play100-developer, play100-story, play1m, play50-frontier, playdev1, private-credit-play, projection-error, pt-econ, red-team-tape, rent-collapse, repudiate, reserve-sources, retail-letters, rival-dev, save-size, scoreboard-world, sell-haggle-probe, smalllot-lines, smalllot-size, smalllot, tender-size

Loose probes, **tools/econprobe/** (12): curve, demand, firmtiming, identities, industrial, nation-peg, nation, pencil, pinned, rings, series, supply

Loose probes, **tools/mdga/** (13): auto-lease-audit, cap-location, cap-spread, capreads, century-dev, citybuild, empty-flip, flat-bands, flat-incomes, floor-scan, lease-risk, office-vs-mf, ti-vs-rent

Loose probes, **tools/playtest/** (24): ask-mark-probe, bank-rails, blend-probe, buy-mark-probe, cashout-why, cost-decomp, credit-why, desk-terms, econ-run, exploits, firm-health-probe, land-decomp, lease-mark-probe, ltv-origin, mark-swing-probe, market-rent-check, one-value, rent-components, rent-neighbours, seller-read-probe, sizing-why, strategies, supply-why, tape-cap

Loose probes, **tools/probes/** (13): aprobe, assessprobe, bprobe, cprobe, dark, finprobe, landoption, mprobe2, nprobe, popprobe, pvprobe, tapeprobe, vprobe2

### DELETE now: already broken on main (5)

| script | what breaks |
|---|---|
| test/stress/C-leasing | TypeError: E.marketRequirement is not a function |
| tools/capvsrate | E.CAP_VAC_BETA and E.capFlowsOf are gone: TypeError reading 'office' of undefined (its package script `pnpm capvsrate` goes too) |
| tools/negotiation-probe | TypeError: E.walkOf is not a function |
| tools/playtest/foot-premium | stops: "ENGINE must export __deskView" |
| tools/town-mix | TypeError: E.openingTrade is not a function (builderTarget is gone too) |
