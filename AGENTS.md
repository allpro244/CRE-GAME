# Agents — read this first

## Stay on course (owner's standing rule)

Run the **course check** (`.claude/skills/course-check/SKILL.md`, the
`course-check` skill) **often**:
- before starting a task;
- before waiting on anything slow;
- every ~30 minutes of work;
- after any surprise;
- before saying something is done.

At minimum, ask yourself:
- **Am I doing this as efficiently as possible?**
- **Will this get us to the end goal in the best way?**
- **Could I be doing this better, or is there something more important?**
- **Am I waiting on something?** What's the deadline, and what am I doing meanwhile?
- **How do I know it works?** Seen, not assumed.
- **Is finished work landing** (small PRs, merged), and does the owner know?

Act on every "no" immediately. Never leave a job running past about 2× its
expected time. Never hand the owner something you could do yourself.

**Don't make the owner wait (owner, 2026-12-16, after a benchmark took hours):**
- **Check the machine first.** A task that must run on the owner's PC ("measure
  on my PC", "my graphics card", Windows) cannot run in a cloud container. Check
  `uname -a` / `nvidia-smi` before anything else, and say so in the first reply
  with the option that works. The PC benchmark already exists:
  `broadway-and-wall/prototypes/street-block/BENCH.md` (`bench.ps1`; the owner runs
  it and sends back one zip; `tools/bench-report.mjs` reads it).
- **Give a time estimate up front**, and tell the owner when you pass 2× it, with
  what is left.
- **Godot in the cloud is for "does it work", never "how fast".** Software
  rendering runs at about 0.5 fps. Test the smallest town in one or two short
  runs (`tools/bootstrap.sh`, then the dev bridge `tools/godot-web.mjs`), and never
  wait on frame rates there.
- **"Merge" means merge** once the CI gate (`smoke`) is green; the Rust replay
  jobs are not the gate.


**This repository is Broadway & Wall only.**

**The desktop app is the game; Godot 4 draws the city** (owner, 2026-12-15:
"It's time to swap out the previous graphics engine with what you have built").
The desktop app is a Godot 4 window that draws the city from Blender assets, with
the game's React panels on top in a web view (godot_wry); the page talks to Godot
through `src/godot/bridge.ts`. The Godot code, its Blender kits and its tools live in
`broadway-and-wall/prototypes/street-block/` (`godot/`, `blender/`, `tools/`; the swap
plan is `SWAP_PLAN.md`, the release build `tools/release.sh` and `RELEASE_CHECK.md`).
No other game engine: Unreal was removed (2026-12-02) and Bevy is not used. The
engine is being ported to Rust to use the player's whole PC (owner, 2026-12-12;
plan: `broadway-and-wall/RUST_PORT_PLAN.md`).
**The old browser map is the frozen backup** (MapLibre + three.js, `src/map/`,
`src/map/real/`; its last state is marked by the branch `claude/browser-map-final`).
It still ships in the one-file browser build but is kept, not developed: do not
polish its drawing. `src/godot/` must not need it (`test/godot-decoupled.mjs` in the
CI gate). Catalogue and Build desk decisions (which forms, landmarks, facades, roofs
and crowns exist; `BuildingDesign` fields) carry over to Godot and are still worth
doing. The React app in `broadway-and-wall/` holds the game and its panels
and is shipped as one HTML file (`playable/`). **Classic is the
interface players get** (rail in `src/ui/TopBar.tsx`, desks in `src/ui/desks.ts`,
pages in `src/ui/panels/`; a deed you own opens the property file in
`src/ui/panels/file/`, the classic property file for owned deeds was removed
2026-12-03; a building or lot you do not own opens the buying file,
`src/ui/panels/file/Buy.tsx`, and only houses keep `PropertyPage`); the new shell in `src/ui/next/` is shelved (owner,
2026-10-23) and opens only with `?ui=next` — its tables are reused inside Classic.
UI rules and the clean-up record: `ui-revamp/CLEANUP_PLAN.md`. The engine (`src/engine/`), the city
generator (`src/citygen/`; the region map was removed 2026-12-08) and the UI are all
actively developed. Land work as small PRs to main. The CI gate is a ~35 s smoke test
(.github/workflows/check.yml: tsc, fresh bundle, rng discipline, playable,
rng audit); the full suite (`pnpm check`, 1-2 h) runs nightly as a report
(full.yml). Before a PR run targeted tests; `tools/start-probe.mjs` times a
real browser start.

- The game code is in **`broadway-and-wall/`**.
- Do **not** create, restore, or work on Groundwork. That product is gone.
- Do **not** treat a root-level `src/` tree (or anything named Groundwork /
  New Amsterdam / Meridian) as the active game — that is a stale branch tip.
- Work from **`main`**. Start every new branch from the latest `origin/main`,
  merge `main` back in before you open a PR, and land work by PR into `main`.
  Do not stack parallel feature branches off an old base. In cloud sessions
  `.claude/hooks/session-start.sh` does this at every start: it fetches
  `origin/main`, moves a branch with no work of its own onto it, and prints a
  WARNING if the branch is behind with work of its own. Act on that warning
  before measuring anything. Before any probe, check yourself:
  `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0.
  (2026-11-24: a session cloned a stale default branch and audited code 853
  commits old.) Cursor is no longer
  used: the `cursor/*` branches are months-old history, not working tips.
- Before engine or economy work: `broadway-and-wall/CLAUDE.md` and
  `broadway-and-wall/HANDOFF.md`.
- Before debt, lender or rival-debt work: `broadway-and-wall/BANKING.md`
  (the loan book, the price law, and the handoff for rival per-loan debt).
- Lenders' appraisals (a refinance reads January's value; one appraisal per loan date; desks differ in terms, not values) and the missing credit cycle: `broadway-and-wall/LENDER_APPRAISAL_PLAN.md` (plan for the owner, 2026-12-12; findings in `PLAYTEST_ECONOMY.md`).
- Empty buildings selling like let ones / lease-up risk / a premium for signed leases / core money buying vacancy: `broadway-and-wall/LEASE_RISK_PLAN.md` (owner, 2026-12-14; measured with `tools/mdga/empty-flip.mjs` and `tools/mdga/lease-risk.mjs`).
- Banks' margins / spreads too wide / making lenders compete deal by deal: `broadway-and-wall/BANKING_COMPETITION_PLAN.md`.
- Making firms distinct while staying smart (district knowledge, scale, investors, people; every rule shared with the player): `broadway-and-wall/FIRM_CHARACTER_PLAN.md`; measured with `tools/firm-variety.mjs`.
- Player/competitor parity (one rulebook; firms decide freely; owner 2026-11-06): `broadway-and-wall/PARITY_PLAN.md`.
- Economy realism queue (every number real, nothing artificial; from the 2026-11-05 audit): `broadway-and-wall/REAL_ECONOMY_PLAN.md`.
- Post-skyline / no-playtest queue: `broadway-and-wall/NO_PLAYTEST_PLAN.md`.
- Rents by asset class collapsing (50-year runs, find the cause): `broadway-and-wall/RENT_COLLAPSE_HANDOFF.md`.
- Buyers all think alike / selling negotiation feels scripted / builder firms as buyers: `broadway-and-wall/BUYERS_HANDOFF.md`.
- The competitor rebuild (what the new system does, what is removed, what is kept, the order): `broadway-and-wall/COMPETITORS_REBUILD_PLAN.md`.
- Its step 1 data model (firm, plan library, negotiation, holders; for the owner to approve before engine code): `broadway-and-wall/COMPETITORS_DATA_MODEL.md`.
- Its step 5 design (one negotiation rulebook: holders' floors, then alternating offers with deadlines and no dice; 13 small PRs): `broadway-and-wall/COMPETITORS_STEP5_NEGOTIATION.md`.
- Its step 6 design (the firm's month: position, team, deadlines, reviews, capital; 25 PRs in order): `broadway-and-wall/COMPETITORS_STEP6_FIRM_MONTH.md`.
- Building quality / score / condition / capital plan / one-off works redesign: `broadway-and-wall/BUILDING_QUALITY_PLAN.md` (absorbs `CAPEX_WORKS_PLAN.md`; plan for the owner, 2026-12-14).
- Apartments / flats leasing (the player's flats let by households, lease by lease; the flats card; the ask): `broadway-and-wall/FLATS_LEASING_PLAN.md`.
- How renters find and choose a flat (the +5-10% wall, instant fill at market, renters' search, tastes, deadlines, renewals against the street): `broadway-and-wall/FLATS_SEARCH_PLAN.md` (plan for the owner, 2026-12-14).
- Leasing broker / exclusive (it buys reach: every tenant rep hears of the space at once; `reachOf`): `broadway-and-wall/LEASING_BROKER_PLAN.md`.
- Speed / "the game gets slower every year": `broadway-and-wall/OPTIMIZATION_HANDOFF.md`.
- More cores / firms deciding at the same time / rewriting the engine in Rust or C++ (measured kernels): `broadway-and-wall/ENGINE_SPEED_OPTIONS.md`.
- Moving the engine to Rust (WebAssembly; the phases, the parity traps, the trial and its gate): `broadway-and-wall/RUST_PORT_PLAN.md` (phases 0–1 approved 2026-12-12; the desktop app is the destination).
- Firms underwrite every listing / buyer screen and team reads / the listing-pricing share of a month: `broadway-and-wall/BUYER_SCREEN_PLAN.md` (approved and landed 2026-12-11).
- UI work (Market search, docket inbox, lease offers, red means act, Portfolio trends, property file): `ui-revamp/UI_IMPROVEMENTS_PLAN.md` — the bar is beautiful, creative, intuitive and practical (owner, 2026-12-07).
- Fixing playtest 3's UI findings (one answer per number, silent events, ask gaps, Portfolio speed; ~30 PRs in order): `ui-revamp/PLAYTEST_UI_FIX_PLAN.md`, evidence in `ui-revamp/PLAYTEST_UI.md`.
- City → Markets revamp (Today page, market clock, build spread, money strip, one market's page): `ui-revamp/MARKETS_PLAN.md`.
- Build desk / build studio (the showpiece: one drawing you shape, a market study with evidence, the job after ground breaks; measured findings and PRs in order): `ui-revamp/BUILD_DESK_PLAN.md`.
- The studio's design feels overwhelming / shape, look, facade, steps, landmark in one place (the Design panel under the drawing): `ui-revamp/DESIGN_PANEL_PLAN.md`.
- Developer-only play (MDGA — Make Development Great Again): `broadway-and-wall/MDGA_PLAN.md`;
  instruments in `broadway-and-wall/tools/mdga/`.
- Commands from the repo root (`pnpm dev`, `pnpm check`, `pnpm gate`) already
  delegate into `broadway-and-wall/`.
- Cloud Agent bootstrap from repo root: `pnpm install` then `pnpm engine`
  (rebuilds `broadway-and-wall/test/.engine.mjs`). Dev server:
  `pnpm dev --host 0.0.0.0 --port 5173`. `pnpm check` is the full 1-2 h
  suite (nightly), not a smoke test; after a money change run `pnpm conserve`
  (~7 min; `pnpm conserve:full` is the 50-year run).

If your checkout does not contain `broadway-and-wall/`, you are on the wrong
ref. Stop and check out `main` before making changes.
