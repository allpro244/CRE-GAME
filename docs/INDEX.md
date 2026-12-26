# Docs index: which plan to read for which task

Read only the entry that matches your task. Finished reports live in `broadway-and-wall/archive/` (history, not instructions).

- Any words the player reads (rules, approved terms, format, the check that enforces them): `ui-revamp/STYLE_GUIDE.md`; screens and word counts: `ui-revamp/SLOP_SCREENS.md`.
- What was left open on 2026-12-22 (pull requests, choices for the owner, 16 confirmed bugs with their fix hints): `docs/OPEN_ITEMS_2026-12-22.md`.
- Investor funds / GP and LP / who pays for a deal (findings, mockups and build order; approved 2026-12-23, steps 1 to 5 built): `broadway-and-wall/FUND_SYSTEM_PLAN.md`.
- Before debt, lender or rival-debt work: `broadway-and-wall/BANKING.md`
  (the loan book, the price law, and the handoff for rival per-loan debt).
- Lenders' appraisals (a refinance reads January's value; one appraisal per loan date; desks differ in terms, not values) and the missing credit cycle: `broadway-and-wall/LENDER_APPRAISAL_PLAN.md` (plan for the owner, 2026-12-12; findings in `PLAYTEST_ECONOMY.md`).
- Empty buildings selling like let ones / lease-up risk / a premium for signed leases / core money buying vacancy: `broadway-and-wall/LEASE_RISK_PLAN.md` (owner, 2026-12-14).
- Lending realism study (2026-12-22, findings only: who lends, the credit chain, 20-year cycles against real data, eleven ranked fixes with trial results, eight bugs): `broadway-and-wall/LENDING_REALISM_STUDY.md`.
- Banks' margins / spreads too wide / making lenders compete deal by deal: `broadway-and-wall/BANKING_COMPETITION_PLAN.md`.
- Making firms distinct while staying smart (district knowledge, scale, investors, people; every rule shared with the player): `broadway-and-wall/FIRM_CHARACTER_PLAN.md`.
- Player/competitor parity (one rulebook; firms decide freely; owner 2026-11-06): `broadway-and-wall/PARITY_PLAN.md`.
- Economy realism queue (every number real, nothing artificial; from the 2026-11-05 audit): `broadway-and-wall/REAL_ECONOMY_PLAN.md`.
- Economy realism audit of the Rust engine (2026-12-22): 41 unreal outcomes ranked, each with its line of code, fix and trial result: `broadway-and-wall/ECONOMY_REALISM_AUDIT.md`.
- The economy against real published figures, with sources, and which gaps are fixed (2026-12-24): `broadway-and-wall/FINDINGS_REAL_FIGURES.md`.
- Why small towns stop trading, seven trials, and which fix is in (2026-12-24): `broadway-and-wall/FINDINGS_TOWN_MARKET.md`.
- How the town reacts to one big event at a time (rates, recession, crunch, employer, new buildings, costs, tax, foreign money, growth) against real life, 15 faults with the command that shows each (2026-12-25): `broadway-and-wall/FINDINGS_SHOCKS.md`.
- Which strategies pay over 20 years and why, and which fixes are in (2026-12-24): `broadway-and-wall/FINDINGS_STRATEGIES.md`; its bots are on the branch `claude/find-strategy-replays`.
- Whether an owner sells when asked, private owners and competitors: what they said before, real figures, the rule now (`engine-rs/src/month/stance.rs`) and what it changed (2026-12-23): `broadway-and-wall/OWNER_SALES_FINDINGS.md`.
- What it costs to build: how the cost is worked out, cost by height and over time against real indexes, contractors, exploits, ranked fixes and which are built (2026-12-22): `broadway-and-wall/CONSTRUCTION_COST_FINDINGS.md`.
- How land is priced, what is wrong with it, and what removing FAR needs (2026-12-22, findings only): `broadway-and-wall/LAND_VALUE_FINDINGS.md`; sources on cost by height, frames, build time and parking: `broadway-and-wall/LAND_VALUE_SOURCES.md`.
- Post-skyline / no-playtest queue: `broadway-and-wall/NO_PLAYTEST_PLAN.md`.
- Rents by asset class collapsing (50-year runs, find the cause): `broadway-and-wall/RENT_COLLAPSE_HANDOFF.md`.
- Buyers all think alike / selling negotiation feels scripted / builder firms as buyers: `broadway-and-wall/BUYERS_HANDOFF.md`.
- The competitor rebuild (what the new system does, what is removed, what is kept, the order): `broadway-and-wall/COMPETITORS_REBUILD_PLAN.md`.
- Its step 1 data model (firm, plan library, negotiation, holders; for the owner to approve before engine code): `broadway-and-wall/COMPETITORS_DATA_MODEL.md`.
- Its step 5 design (one negotiation rulebook: holders' floors, then alternating offers with deadlines and no dice; 13 small PRs): `broadway-and-wall/COMPETITORS_STEP5_NEGOTIATION.md`.
- Its step 6 design (the firm's month: position, team, deadlines, reviews, capital; 25 PRs in order): `broadway-and-wall/COMPETITORS_STEP6_FIRM_MONTH.md`.
- Building quality / score / condition / capital plan / one-off works redesign: `broadway-and-wall/BUILDING_QUALITY_PLAN.md` (absorbs `archive/CAPEX_WORKS_PLAN.md`; plan for the owner, 2026-12-14).
- Apartments / flats leasing (the player's flats let by households, lease by lease; the flats card; the ask): `broadway-and-wall/FLATS_LEASING_PLAN.md`.
- How renters find and choose a flat (the +5-10% wall, instant fill at market, renters' search, tastes, deadlines, renewals against the street): `broadway-and-wall/FLATS_SEARCH_PLAN.md` (plan for the owner, 2026-12-14).
- Tenants / who rents, how big, how they behave, against real cities (counts, causes, sources, ranked improvements for the owner to pick): `broadway-and-wall/TENANT_STUDY.md` (2026-12-22).
- Its plan: rents, tenants, prime land and building cost, eleven steps in order (cause, fix, what is tested, when it passes): `broadway-and-wall/TENANT_PLAN.md` (2026-12-22).
- Leasing broker / exclusive (it buys reach, `reachOf`, and bargaining: a brokered letter opens halfway to the settled rent; the lever's sum is `house_read`): `broadway-and-wall/LEASING_BROKER_PLAN.md`.
- CPU use / average PCs and powerful ones / cores idle / threads (the standing plan): `broadway-and-wall/CPU_SCALING_PLAN.md`; measurements in `broadway-and-wall/CPU_USE_REPORT.md`.
- Speed / "the game gets slower every year": `broadway-and-wall/OPTIMIZATION_HANDOFF.md`.
- More cores / firms deciding at the same time / rewriting the engine in Rust or C++ (measured kernels): `broadway-and-wall/ENGINE_SPEED_OPTIONS.md`.
- Moving the engine to Rust (WebAssembly; the phases, the parity traps, the trial and its gate): `broadway-and-wall/RUST_PORT_PLAN.md` (phases 0–1 approved 2026-12-12; the desktop app is the destination).
- Retiring the TypeScript engine (inventory of its users, order, estimates, risks): `broadway-and-wall/TS_RETIRE_PLAN.md`.
- Firms underwrite every listing / buyer screen and team reads / the listing-pricing share of a month: `broadway-and-wall/BUYER_SCREEN_PLAN.md` (approved and landed 2026-12-11).
- What the late game is like and what is fixed (2026-12-24): `broadway-and-wall/FINDINGS_LATE_GAME.md`; its bot, which also makes late-game saves: `broadway-and-wall/tools/late/rich.mjs`.
- What a first time player ran into, ranked, with what is fixed (2026-12-24): `broadway-and-wall/FINDINGS_FIRST_TIME_PLAYER.md`; clicks for the common jobs: `broadway-and-wall/FINDINGS_CLICKS.md`.
- Getting rich by any means (every strategy against buy and hold, exploits with fixes, bugs with steps, 2026-12-23): `broadway-and-wall/PLAYTEST_RICHES.md`.
- Two moves on one building, saves and boxes: what broke when the game was pushed on purpose, with steps and which are fixed (2026-12-24): `broadway-and-wall/FINDINGS_BREAKAGES.md`.
- What broke when the 21 changes of 24 December were played together (17 faults, steps, which PR fixed each, and how close loan test warnings now are, 2026-12-25): `broadway-and-wall/FINDINGS_NEW_BREAKAGES.md`.
- Two games of over 20 years played on the real page, a small town and a Great City: engine faults with seed and month (open), page faults (fixed), what was fun and what was a chore (2026-12-25): `broadway-and-wall/FINDINGS_TWENTY_YEARS.md`.
- Figures that disagree between screens (24, with the right one, the cause and which PR fixed it, 2026-12-24): `broadway-and-wall/FINDINGS_NUMBER_MISMATCHES.md`.
- What is wrong on each screen, checked, with the fix (screen, problem, severity, fix; 375 rows, 2026-12-22): `ui-revamp/SCREEN_FINDINGS.md`.
- UI work (Market search, docket inbox, lease offers, red means act, Portfolio trends, property file): `ui-revamp/UI_IMPROVEMENTS_PLAN.md` — the bar is beautiful, creative, intuitive and practical (owner, 2026-12-07).
- Fixing playtest 3's UI findings (one answer per number, silent events, ask gaps, Portfolio speed; ~30 PRs in order): `ui-revamp/PLAYTEST_UI_FIX_PLAN.md`, evidence in `ui-revamp/PLAYTEST_UI.md`.
- Why one seed is one town in every browser, and how an old save gets its own town back: the heads of `broadway-and-wall/src/citygen/maths.mjs` and `src/state/townKeep.ts`; `test/same-town.mjs` holds it. In `src/citygen` call `TM.sin` and the rest, never `Math.sin` or `**`.
- City → Markets revamp (Today page, market clock, build spread, money strip, one market's page): `ui-revamp/MARKETS_PLAN.md`.
- Build desk / build studio (the showpiece: one drawing you shape, a market study with evidence, the job after ground breaks; measured findings and PRs in order): `ui-revamp/BUILD_DESK_PLAN.md`.
- Whole buildings and rooftops drawn from rules (the Rust library the city and the Build desk share): `broadway-and-wall/mason/README.md`.
- The studio's design feels overwhelming / shape, look, facade, steps, landmark in one place (the Design panel under the drawing): `ui-revamp/DESIGN_PANEL_PLAN.md`.
- Developer-only play (MDGA — Make Development Great Again): `broadway-and-wall/MDGA_PLAN.md`;
  instruments in `broadway-and-wall/tools/mdga/`.
