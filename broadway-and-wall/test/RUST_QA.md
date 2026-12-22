# Running Broadway & Wall QA

Use pnpm 9, the toolchain in engine-rs/rust-toolchain.toml and wasm-bindgen CLI 0.2.100. Install from the repository root with `pnpm install --frozen-lockfile`. Run commands below in broadway-and-wall. Run native CPU checks on Linux with taskset and two or more available processors.

## Before each simulation change

1. Check the base with `git fetch origin main` and `git rev-list --count HEAD..origin/main`. Record the commit, seed, city, setup, action script and exact engine build. Run `pnpm qa:quick` on the unchanged base. The quick suite includes isolated mutations, AI operating settlements, owner sales and debt service, contractor books and a career with real purchases and a replay.
2. Keep the tree and engine builds paired. Unset RS_TYPED and RS_QA after editing Rust or switching branches. With no overrides the tools rebuild through Cargo. For repeated checks of a frozen revision, build both modules once.

```sh
export RS_TYPED="$(mktemp -d)" RS_QA="$(mktemp -d)"
node tools/engine-rs.mjs --typed-state "$RS_TYPED"
node tools/engine-rs.mjs --typed-state "$RS_QA" --qa
```

3. Before and after, use `BW_SEED=22 BW_SIZE=hamlet YEARS=30 TRACE=/tmp/base-22.sha pnpm qa:campaign`. For the second run set EXPECT to the original trace and TRACE to a fresh filename. Repeat for 12007, 4242 and 77. This reproduces the earlier competitor experiment on the hamlet map with the historical four-argument newGame call. Also run the same pair of commands with `--desktop-setup` after `qa:campaign` and separate trace files. That fifth argument passes city size and lot count to the engine just as the app does. The two setups can produce different capital limits and rival populations. Remove BW_DENSITY, BW_STREETS and BW_CITY overrides for these reference runs. A comparison and an invariant check are independent. A red run can write a complete matching trace. If a run stops early it cannot certify parity.
4. Run `pnpm gate`, `pnpm qa:parity`, `pnpm money-audit`, `pnpm baseline:check`, `pnpm mechanism --check`, `pnpm rng-audit` and `node test/rng-discipline.mjs`. In engine-rs run `cargo test --release --locked` and `cargo test --profile typed --locked --features typed-state --test regress`. The latter checks the five saved months. Repeat the smoke steps in .github/workflows/check.yml, including the generated interface, engine stamp, type checks, single-file page and headless browser.
5. Compare existing failures by seed, month and affected deed or firm. Record all unresolved failures. The current branch does not have a clean economic sign-off. Preserve the reference files. A changed result needs its own explanation.

## What each command proves

| Command | Scope and limits |
|---|---|
| pnpm gate | Runs all original stages plus the controls and settlements. Each failure is retained. GATE_JOBS defaults to one. Increase only with spare memory. A signalled child or a timeout fails the run. |
| pnpm conserve | The bot reconciles consolidated player and fund cash, line balances and deposits against the books. Legacy syndicate fees run on a separate cloned contract. No fixture transfers enter campaign totals. |
| node test/settlements.mjs | Actual Rust rival_money on cloned states. Sums deed cash and debt service, checks principal, line coupons, interest and the final operating cash. Does not reconcile acquisitions, payroll or capital after the operating step. |
| pnpm money-audit | Checks the economic ledger, individual balances, credit and income records. Missing bilateral entries fail the audit. A residual without a journal is an evidence gap. Do not count the residual as money created. |
| pnpm baseline:check | Compares the historical city and six 300-month trajectories. Reports moves of at least 0.5% using the owner's reporting convention. Missing metrics and mismatched inputs fail. A diagnostic run cannot replace BASELINE.json. |
| pnpm mechanism --check | Counts source candidates under the frozen historical limits. Compares changed rails and arithmetic against QA_BASE or origin/main. Source matches need review. They are not economic conclusions. |
| pnpm qa:parity | Replays exact states, reloads and repeats, then compares the native engine API under CPU affinity limits with typed Wasm. Also checks QA Wasm with recording off and on. Does not boot Godot or validate the Windows DLL. |
| pnpm qa:campaign | Passive player, $20M setup, four inherited deeds. Set YEARS to 30, 50, 100 or another positive whole year count. One process per city. Hashes the opening and every full serialized state. |
| pnpm long-game | Plays 50 years as three players (idle, buy and hold, borrow and build) on five economies, a process a run. Each year it records time per month, save size, counts and what broke. Every month it checks titles, debts, player cash against the ledger, dangling references and jobs, sales, loans or leases past their own date. Every fifth year the save is reopened in a fresh engine and must play the next year identically. A bankrupt player is recorded and staked again. Set RS_QA to add test/state-checks.mjs each year. FROM restarts from a saved year. |
| node test/endings.mjs | Five years of a small town as the borrower who builds, then five endings from the same month, each played on: out of money, the fund at the end of its life with cash and without, every loan due with no cash, a building torn down and rebuilt. Each month is audited and each ending must save and reopen. |
| pnpm check and pnpm no-playtest | Nightly manifests in test/suites.json. Every command runs even when another fails. Several retained commands still require migration. |
| pnpm stress | Economic stress experiments from the app directory. At the repository root use pnpm econ:stress. Root pnpm stress runs the career instead. |

## Comparing two releases

Build each revision in its own checkout. Save a new DUMP outside the tree for each revision with identical seeds, horizon, generator, plan and setup. Run `node tools/baseline-paired.mjs old.json new.json` on the two exports. The paired report requires matching scenario metadata and ordered seed lists. It rejects lost columns and nonfinite samples. A dollar amount moving up from zero has no finite percentage change. Review the absolute values.

## Nightly and release checks

Run full conservation, the citywide journal audit, all three acceptance reports, the shock and stress batteries, the fixture replays, the entire retained suite and multi-size campaigns. Use ACCEPT_STRICT=1 for acceptance sign-off. Keep full logs and traces. Run the dedicated century control only with a functioning flat-mind instrument. A normal century cannot stand in for that experiment. Check the existing cached Windows workflow on a real release runner. Treat a time limit, a missing artifact, zero relevant transactions or a skipped prerequisite as incomplete.

## Test author notes

The Node bridge holds one game and one town per module. Use E.touched(g) after editing a held fixture in place. Use E.reloadTown(parcels, adjacency) after editing lots and E.checkpoint(g) before querying a specific state. Clone the lot list between seeds because subdivision changes it. Use the normal typed module for campaigns. The extra QA entry points link against the isolated instrumented crate and live in test/qa.rs and test/journal.rs. Probe copies must never overwrite held game state.

For long jobs, export one seed per process with `SEEDS=550991 DUMP=/tmp/550991.json node tools/baseline.mjs` and repeat for each seed in BASELINE.json. Keep outputs tied to a single revision. Run `node tools/baseline-summary.mjs` followed by the six filenames to combine them. This reader requires the full cohort, scenario metadata and every reference column. It reports the same lower median and movement threshold as the monolithic run.

## Parallel acceptance runs

The local manifests run every command. Nightly CI partitions each manifest by index across ten separate runners with NIGHTLY_SHARD from 0 to 9 and NIGHTLY_COUNT=10. A green shard says nothing about the other nine. A signal and a nonzero exit both fail the shard.

For the full macro acceptance cohort, run `node test/sim-accept.mjs` normally or export inputs with MACRO_COUNT=10 and MACRO_SHARD from 0 through 9, each with an empty MACRO_OUT. Combine the 40 files in a new directory. Run the same script with MACRO_IN set to that directory and no MACRO_OUT. The reader checks every monthly sample, the seed and a digest of the engine module, test code and city. It uses the same trajectories for income, policy and construction cost and runs the paired office shocks separately. Exporting a shard is not an acceptance test.

For a smaller local probe of the lending and workout mechanisms run `node test/loanbook.mjs`, `node test/levered-close.mjs`, `node test/covenant-ltv.mjs`, `node test/covenant-t12.mjs`, `node test/loc-pays-note.mjs` and `node test/invariant-play.mjs`. Check for real loan, cure and shortfall activity. Keep a failed coverage check visible when the generated town lacks a qualifying deal.

## Instrumented journal and financial fixtures

The normal typed build uses the working tree. Only `--qa` creates a private source copy inside the Cargo target directory. It exposes selected internal operations and inserts calls to `test/journal.rs` before posting sites. Each insertion checks the source text and expected number of occurrences. A source change that invalidates a hook must stop the QA build. Review the economic meaning of any revised hook even when it still matches. The copy is removed on process exit. No shipping feature, package or save field is added.

- Run `pnpm qa:journal` for the fund waterfall, GP advance, bank coupon, creditor priority and mutation controls. The gate runs this on a hamlet.
- Run `BW_SEED=22 YEARS=30 pnpm qa:journal-parity` and repeat for 77, 12007 and 4242. The normal and recording-enabled modules must produce identical held JSON every month. Invariant failures remain failures even when all hashes agree. The five regression saves are compared with recording both off and on by `pnpm qa:parity`.
- Run `BW_SIZE=hamlet SEEDS=11,22 HZ=120 JOURNAL_OUT=/tmp/bw-posts.jsonl pnpm money-audit` with a **new** path. Each line contains one month or its following bot step. The observer records amount, account, field, category, counterparty, parcel where available and sequence. IDs identify postings within a run. They do not link all payments to the corresponding receipt. Source lines refer to the generated copy. For diagnosis, repeat with `DROP_LEG=interest`. The audit must report additional discrepancies. A category with no real entries fails the control.
- Run `node test/fund.mjs`, `node test/fund-plumbing.mjs`, `node test/fund-size.mjs`, `node test/fund-default.mjs`, `node test/fund-endgame.mjs` and `node test/fund-save-migration.mjs`. The migration fixture removes fields from a current-version vehicle before running the actual load function. This is a compatibility probe, not a collection of real older saves.
- Also run `node test/bank-seizure.mjs`, `node test/foreclosure-credit-bid.mjs`, `node test/seizure-shortfall.mjs` and `node test/insolvency-sale.mjs`. The last test needs a market with an eligible office. Failure to find an eligible asset is a coverage failure.

The journal is partial. Some game operations run on copies for pricing or projections. Bot entries are diagnostic and separate from posted monthly activity. Aggregate bank income cannot be paired to individual borrower coupons without accounting for participations, external lenders and the time of recognition. An external pool label is not evidence of receipt. A fund's commitment reduction is a change in uncalled capital, never a second cash payment. Do not count sponsor contributions planted by the bot as income. A balance residual on its own cannot prove a leak. Inspect the matching loan, closing or statement before assigning a cause.

## Closing and save checks

A closing routed through Rust's rival_buys has one tx value across its buyer and seller journals. The buyer debit reads the acquisition terms. The seller receipt reads the private or firm settlement. The audit checks amount, sign, parcel, account identity and cardinality within that closing, then nets cash per account pair per month. A group can contain several sales. External payees are counted separately. Unresolved owners are still forbidden. A sample with no verified closings fails. To exercise the missing receipt control run the following on the same build.

```sh
BW_SIZE=hamlet SEEDS=11 HZ=3 pnpm money-audit
BW_SIZE=hamlet SEEDS=11 HZ=3 DROP_LEG=sale pnpm money-audit
```

Compare the failed closing count and the first transaction IDs. Other accounting failures may already make the first command exit nonzero.

The quick gate runs the public desktop resume action for a v40 save, a missing city seed and a refused v39 save. Run `pnpm qa:save` for the browser test. Set BW_CHROME to the executable if Chrome or Chromium is outside the standard Linux paths. The test uses a disposable profile and loopback server, imports a generated state, saves it in IndexedDB, reads metadata, exports it and resumes it through Rust. It also verifies packed v40 fixture layouts, the size budget and autosave cadence. A file from an earlier version is subject to the refusal policy in src/state/nativeLoad.ts.

Use `BW_SIZE=hamlet node test/jv.mjs` for the building partner and waterfall regression. Players cannot sell stakes; the only partner is the trust a fund leaves when it winds down and the sponsor cannot pay. The test compares the whole-building mark before the partner arrives, after, and after the buy-out. For the land residual identity use `BW_SIZE=hamlet SEEDS=550991,12007 MONTHS=0,72 node test/residual-recon.mjs`. It passes the test's ground cost to the Rust desk directly. The public player wrapper supplies the player's own construction season instead.
