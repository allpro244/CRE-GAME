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
