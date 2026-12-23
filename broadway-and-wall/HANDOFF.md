# HANDOFF: traps and open faults in the Rust engine

Read `CLAUDE.md` first; it is not repeated here. The rules and open faults were checked by reading the code on 2026-12-21. No harness was run, so every measurement is an old one, dated where the date is known.

Sections keep their old numbers because other files cite them. The full old file, with every other section (§7, §8, 0f, #1 and so on), is `broadway-and-wall/archive/HANDOFF_2026-12.md`. It describes the deleted TypeScript engine: history, not instructions.

## 2. Where the code is

Under `engine-rs/src/`:

- `month/`: the simulation. `runner.rs` holds the month's table of steps.
- `month/tables.rs`: the constants. Its header says it is generated, but the generator is gone, so edit it by hand.
- `actions/`: player actions and page reads.
- `creation/`: a new game. `land/`: land pricing. `state/types.rs`: the saved state.

`src/citygen/` generates the town from a seed at runtime. `pipeline/` is audit material.

## 4. Traps

**Before changing a constant or an odd rule, read why it is so.** The Rust port dropped most of the reasons and sources from the comments. The old file still has them: `git show b19bcea32^:broadway-and-wall/src/engine/<file>.ts` (deepen a shallow clone if git cannot find it).

### Harnesses

- **Some harnesses still need the deleted TypeScript bundle and cannot start.** Repair is under way (December 2026); `test/waiting.json` lists the ones waiting. Before relying on one, run `grep -lE '\.engine\.mjs|fresh\.mjs|@/engine/' <file>`: a match means it is probably dead.
- **`pnpm audit` runs pnpm's own package check.** For the economy audit, run `node tools/econaudit.mjs`.
- **An old engine build answers silently.** With `RS_TYPED` or `RS_QA` set, harnesses load that directory without checking its age. Unset them, or rebuild after every Rust edit with `node tools/engine-rs.mjs --typed-state <dir>` (add `--qa` for `RS_QA`).
- **Rust keeps its own copy of the state.** After editing a state object in place, call `E.touched(g)`, or Rust answers from the old copy.
- **One added or removed random draw re-rolls the world**, and that looks like a regression. Scale a threshold rather than change the draw count. To tell the two apart, compare the same seeds on both builds with `tools/baseline-paired.mjs`; its header has the commands.
- **A new mechanism that needs draws gets its own named stream**, added to `RNG_CHANNELS` in `rng.rs`. A name that is not listed silently starts from the economy's stream and repeats its numbers.
- **Count sales with `s.compsTotal`**, because `s.comps` is trimmed to a cap.

### Written twice: change both

If the copies differ, two parts of the game disagree silently.

- Firm ceiling and open seats: `month/founders.rs`, `month/heirfirm.rs`.
- `short_index_for`: `creation/econ.rs`, `month/nation.rs`.
- The whole rent, operating cost, condition and cap rate chain with its constants: `month/rent.rs`, `month/value.rs` and `month/tables.rs` price buildings, `land/value.rs` prices land and new schemes from its own copy. Change one and land is priced on the old rule. Grep the name across `engine-rs/src` first.
- `START_YEAR` (2000): `month/tables.rs`, `leasedesk.rs`, `rent.rs`, `mind.rs`, `land/value.rs` and `src/shared/types.ts`. A bare 2000 also sits in `demand.rs`, `nation.rs`, `econ.rs`, `rent.rs` and `EconomyPage.tsx`.

### State and time

- **To draw without moving the world**, save and restore both `s.rng` and all of `s.streams`, because draws use the named stream. Copy `privately()` in `flats.rs`.
- **Caches live in thread-local memos, not on the state.** Key each on everything it reads. One built from the parcel table must also be cleared by `forget_table`, or it outlives a new town or a split lot. The exception is `s.monthReserve`, each firm's reserve for the month: set it to `None` on any copy of the state you go on to change, as `actions/purchase.rs` does, or firms bid on a stale reserve.
- **Opening history runs on negative months**: back to 144 for the street and up to 720 for the nation. A missing month that defaults to 0 or -1 then reads as the future; use `f64::NEG_INFINITY`.
- **The opening runs live monthly code**: `tick_nation` and `step_credit` for 20 to 60 years, the street's leasing and flats for 12 years (`creation/street_open.rs`), then flats, firms and households for 24 months (`creation/first.rs`). Changing any of them changes every new game's start.
- **A slide in years 1 to 3 is usually the opening, not the economy.** If you change a monthly rule, change the code that seeds its stock too (`creation/*_open.rs`), or the start-up slide looks like a fault.
- **The setup seed fixes the town only.** The economy gets a fresh random seed each game, so pin the run seed too for a repeatable run.
- **The setup page's competitor table is fixed rows** (`OPENING_ROWS` and its neighbours in `tables.rs`), and the tool that measured them is dead. Changing ownership, dealing or map size makes them stale.

### Money

- **`conserve` counts sponsor and fund cash together.** The formula in `CLAUDE.md` leaves out `lpCalled` and `fees` (in) and `lpDistributed` (out).
- **Loan principal goes through `log_principal`**, which books to `borrowed`, negative for a paydown. Booking it to `debtSvc` would count it as a cost. A purchase or a sale is different: the loan never passes through cash there, so book only the net equity, to `bought` or `sold`.
- **The automatic covenant cures (`playerloans.rs`, `facility.rs`) use cash only; debt service may draw the credit line.** If the line could cure a breach, a thin sponsor would never fail. Once a workout file is open, its cure may draw the line (`playerworkout.rs`). The cash cure also runs before a breach is recorded, so a test must count cure payments as bites, not only `breachedSince`.
- **An open workout file switches off the balloon step in `tick_loan`.** From then on only the holdover code in `playerworkout.rs` acts: a year past maturity it extends once or files to foreclose, and only for files whose cause is `Balloon`. A new kind of file must handle maturity itself, or the loan sits past due.
- **Any new cut to a loan quote needs its own reason text** (`playerquote.rs`), or the desk shows a cheque that matches none of its tests.

### Pricing and leasing

- **Use rentable feet, never `bldgArea` or gross `use_sf`**, to size, let or price space (`lots::use_rentable_sf`). Mixing them once let feet that did not exist.
- **`managedRentPsfYr` without a `use` is the whole building's blend.** Never judge one lease against it.
- **Size loans and appraise on `contract_noi_yr`.** `holding_noi_yr` at the current month is cash, so a tenant in free rent reads as zero.
- **Appraise through `planning::market_appraisal`**, which handles any deed. `tape::market_appraisal_as` panics on one the player owns.
- **Price a rival's building with that firm's grade.** `None` means street condition, so the ask and the deed that closes would describe different buildings.
- **A vacant lot's static record has year built 0**, which pins a new building's condition at 0.58 for life. Use `lots::resolve_rec`, not the raw parcel.
- **Every path that writes or trims a lease must check `min_lettable_sf`**, or it leaves space nobody can rent.
- **A new way for the player to buy must call `cold_on_deed` or `cold_refusal` itself**, because an offended owner refuses the player and `execute_purchase` does not check. It does refuse a lot with a live city job; a new way to list or transfer a deed must check that itself.
- **`econ.starts` is this month's groundbreaking only.** Work under way is `deliveryQueue`; `econ.pipeline` is a stored view, refreshed by `sync_supply_views(e, true)`.

### City and households

- The black swans are off (`month/blackswans.rs`, `BLACK_SWANS_OFF`; owner, 2026-12-22) until they are redone. The city failing to refinance its debt still happens, as news and not a card.
- **A citywide change cannot move `demandScore`**, because the town mean is subtracted every month. Send it through population and jobs.
- **Read tax and policy through the shared readers** (`tax_rate`, `transfer_tax_rate`), not the base constants, or City Hall's policies miss your code.
- **The opening property tax is solved to balance City Hall's first budget** (`citygov.rs` `opening_books`; wages are taxed only where property cannot carry it), each July property closes the budget, and a fiscal crisis starts only when debt matures, cash is short and the market is shut. Do not hard-code any of them.
- **`JOB_SHORTLIST` is 2 on purpose:** it is offers held, not applications sent. At 6, low-paid trades lost staff faster (November 2026, not re-measured).

## Testing an early-years change

- Judge an opening change on about 12 towns for 3 years, paired by town. One town alone swung 5 to 10 points between changes (November 2026, not re-measured).
- Use about 4 towns for 50 years only for late harm. The owner plays saves of 60 to 100 years, so slow drift matters.
- `tools/baseline.mjs` takes `CITY_SEED`, `MONTHS`, `SEEDS` and `DUMP`. `baseline-paired.mjs` refuses to compare different towns, so run one pair per town, with at least two `SEEDS` each (it throws on one), and pool the results.

## 6. Open faults

Still open:

- **Lost checks.** Several checks that ran on the old engine have no Rust version, including `covenant`, `facility`, `citygov` and `tenantmarket`. What they guarded is unguarded until they are ported or replaced.
- **`reprice_tape` judges rival listings at street grade**, though they were priced at the firm's grade. A well or badly kept building can be repriced or withdrawn wrongly (`listings.rs`).
- **A landlord cannot lend a tenant its fit-out** and be repaid through rent. `Counter` in `respond.rs` has no term for it.
- **Local trades that cannot hire repost the same openings**, because `staff()` in `economy.rs` aims at heads for full demand. Read `REALISM_FIX_PLAN.md` findings 11 and 12 first.

Not re-checked: seen on the old engine, unknown on Rust. Measure before acting.

- Property values slid for the first three years in every town (November 2026). One suspect is the 2x clamp in `investors.rs`.
- Island renters bought first homes at 15 to 22% a year, doubled-up households grew over decades, and evictions rose in months 8 to 13 (November 2026). Likely cause, still in the code: `solve_own_mu` in `households.rs` counts mainland renters in the target but solves only over those who qualify, so island renters carry nearly all of it. The 4.6% target is sourced, so do not tune it.
- Buildings stayed dark for years (October 2026).
- A 10% office supply shock barely moved rents. Section B of `test/econ-accept.mjs` still tests it; use a balanced opening.
- `ECONOMY_AUDIT.md` shows `BACKWARDS` cells, and `BASELINE.json` has industrial vacancy on its floor in 5.3% of months. Both came from the TypeScript engine.
- Cap rates sat near 8% while money cost 2%.
- Values dropped by a third when a big tenant left. The formula has since changed.
- Commercial demand followed jobs wanted rather than jobs filled.

## Tried and dropped

Old-engine results. Do not retry these without a new reason.

- Two-way migration at the base move rate: towns shrank (November 2026).
- Stock-and-flow landlord pricing for flats: island vacancy got worse (November 2026).
- Staffing trades toward the custom they served: each quit cut the target again, and jobs fell 80% or more.
- Economic eras and presets: removed by the owner. Rates, credit and phase come out of `simulate_history`.
- The leasing plan desk and two-dial sheet: replaced by auto-lease per building. `LEASING_OVERHAUL_PLAN.md` still describes the leasing plan, so do not build from it.
- Holding builders' construction reserve back from acquisitions, to stop early values sliding: office cap rates went from 9.4% to 15.7% in year 1.
- Weighting job draws by the odds of being hired, to staff low-paid trades: no better than noise.
- Letting island movers tour from their own flat: 15 to 18% island vacancy by year 50.
