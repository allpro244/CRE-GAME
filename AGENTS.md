# Agents — read this first

## Stay on course (owner's standing rule)

Run the **course check** (`.claude/skills/course-check/SKILL.md`, the
`course-check` skill) at the start of a task, after any surprise, and before
saying something is done. At minimum, ask yourself:
- **Am I doing this as efficiently as possible?**
- **Am I waiting on something?** What's the deadline, and what am I doing meanwhile?
- **How do I know it works?** Seen, not assumed.
- **Is finished work landing** (small PRs, merged), and does the owner know?

Act on every "no" immediately. Never leave a job running past about 2× its
expected time. Never hand the owner something you could do yourself.

## Save tokens (owner, 2026-12-17)
- Read only what the task needs: `docs/INDEX.md` names one plan per topic; never
  read `archive/` unless asked. Use Grep and `sed -n` ranges over whole-file reads
  of large docs (`HANDOFF.md`, `ECONOMY.md`).
- Run targeted tests and `pnpm gate`; never `pnpm check` (1-2 h) unless asked.
  Pipe long output through `tail`.
- Use subagents only for independent parallel work; do small lookups yourself.
- Keep long-lived facts in repo files (this file, plans), not Claude memory.
- One task per session; finished plans move to `broadway-and-wall/archive/`.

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


**Every PC, average to powerful (owner, 2026-12-17):** the same game on every PC, only
faster or slower. A month is byte-for-byte the same on any core count; waste comes out
on one core before threading; parallel work uses a pool sized to the machine and keeps
a core for Godot and one for the panels; graphics scale, the simulation never does.
Before engine, month, app or graphics work: `broadway-and-wall/CPU_SCALING_PLAN.md`.

**Retiring the TypeScript engine** (2026-12-17): `broadway-and-wall/TS_RETIRE_PLAN.md`. The browser build is retired (owner, 2026-12-17); deleting `src/engine/` is the next step and needs the owner's go-ahead.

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
**The browser build is retired** (owner, 2026-12-17): no committed `playable/`, no browser
map view, no `?ui=next`, no `?engine=rs`. The old map's last state is the branch
`claude/browser-map-final`. What is left in `src/map/` is what the desktop reads: data
helpers for the Godot bridge (cityVisuals, civic, demandTiers, hoverCard, volume,
deskShapes) and `src/map/real/` (RealCity), which builds the models the property file's
and Build desk's 3D views show (`src/ui/panels/viewerCity.ts`). Do not polish its city
drawing. `src/godot/` must not need `src/map/real` (`test/godot-decoupled.mjs` in the
CI gate). Catalogue and Build desk decisions (which forms, landmarks, facades, roofs
and crowns exist; `BuildingDesign` fields) carry over to Godot and are still worth
doing. The React app in `broadway-and-wall/` holds the game and its panels;
`pnpm package:onefile` folds it into one HTML file (`dist/`), the Godot window's page. **Classic is the
interface players get** (rail in `src/ui/TopBar.tsx`, desks in `src/ui/desks.ts`,
pages in `src/ui/panels/`; a deed you own opens the property file in
`src/ui/panels/file/`, the classic property file for owned deeds was removed
2026-12-03; a building or lot you do not own opens the buying file,
`src/ui/panels/file/Buy.tsx`, and only houses keep `PropertyPage`); the shelved new shell was removed 2026-12-17; the tables
Classic reused from it live in `src/ui/kit/`.
UI rules and the clean-up record: `ui-revamp/CLEANUP_PLAN.md`. The engine (`src/engine/`), the city
generator (`src/citygen/`; the region map was removed 2026-12-08) and the UI are all
actively developed. Land work as small PRs to main. The CI gate is a ~35 s smoke test
(.github/workflows/check.yml: tsc, fresh bundle, rng discipline, the desktop
page built and opened (`test/page-loads.mjs`), rng audit, the Rust interface checks); the full suite (`pnpm check`, 1-2 h) runs nightly as a report
(full.yml). Before a PR run targeted tests; `tools/start-probe.mjs` times the
page's start in a browser.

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
- Before debt, economy, UI, competitor, leasing, banking or other topic work: find your topic in `docs/INDEX.md` and read only that plan. `broadway-and-wall/archive/` holds finished reports: history, not instructions.
- Commands from the repo root (`pnpm dev`, `pnpm check`, `pnpm gate`) already
  delegate into `broadway-and-wall/`.
- Cloud Agent bootstrap from repo root: `pnpm install` then `pnpm engine`
  (rebuilds `broadway-and-wall/test/.engine.mjs`). Dev server:
  `pnpm dev --host 0.0.0.0 --port 5173`. `pnpm check` is the full 1-2 h
  suite (nightly), not a smoke test; after a money change run `pnpm conserve`
  (~7 min; `pnpm conserve:full` is the 50-year run).

If your checkout does not contain `broadway-and-wall/`, you are on the wrong
ref. Stop and check out `main` before making changes.
