# Agents: read this first

This repository is **Broadway & Wall** only. Game code is in `broadway-and-wall/`.
If your checkout lacks that folder, you are on the wrong ref: check out `main`.
Groundwork, New Amsterdam, Meridian, a root-level `src/` and `cursor/*` branches are dead history.

## Owner's standing rules

- **Course check** (`course-check` skill) at the start, after a surprise, and before saying done. Act on every "no".
- **Don't make the owner wait.** Never leave a job past ~2x its expected time; tell the owner when you pass it, with what is left. Never hand the owner something you could do yourself.
- **Check the machine first.** "On my PC", "my graphics card", Windows: a cloud container can't do it. Say so in the first reply. The PC benchmark exists: `broadway-and-wall/prototypes/street-block/BENCH.md`.
- **Godot in the cloud is for "does it work", never "how fast"** (software rendering, ~0.5 fps). Smallest town, one or two short runs (`tools/bootstrap.sh`, then `tools/godot-web.mjs`).
- **Agents merge their own PRs; the owner does not merge.** "Merge" means merge once the `smoke` CI job is green; the Rust replay jobs are not the gate. **Order: local checks, then merge, then stop.** Run `pnpm gate` (or `conserve`) before merging, and only when the change touches the engine or money; a UI, Godot or docs change needs only CI. Never start a check after the merge: it can't stop anything, and the owner waits on it.
- **Every PC, average to powerful:** same game, only faster or slower. A month is byte-identical on any core count; graphics scale, the simulation never does. Before engine, month, app or graphics work: `broadway-and-wall/CPU_SCALING_PLAN.md`.
- **Save tokens:** read only what the task needs (`docs/INDEX.md` names one plan per topic; never `archive/` unless asked); Grep or `sed -n` ranges over whole large docs; pipe long output through `tail`; subagents only for parallel work; long-lived facts go in repo files, not Claude memory; one task per session.

## What the game is

- **The desktop app is the game; Godot 4 draws the city** from Blender assets, with the React panels on top in a web view (godot_wry), talking through `src/godot/bridge.ts`. Godot code, kits and tools: `broadway-and-wall/prototypes/street-block/` (`SWAP_PLAN.md`, `tools/release.sh`, `RELEASE_CHECK.md`). No other engine (Unreal removed, Bevy unused).
- **Rust port** of the engine: `broadway-and-wall/RUST_PORT_PLAN.md`. **Retiring the TypeScript engine:** `broadway-and-wall/TS_RETIRE_PLAN.md`; steps 1-4 by small PRs, retiring the browser build or deleting `src/engine/` needs the owner's approval.
- **The old browser map is a frozen backup** (`src/map/`, branch `claude/browser-map-final`): kept, not developed. `src/godot/` must not need it. Catalogue and Build desk decisions still carry over to Godot.
- **Classic is the interface players get** (rail `src/ui/TopBar.tsx`, desks `src/ui/desks.ts`, pages `src/ui/panels/`). An owned deed opens `src/ui/panels/file/`; a building you don't own opens `file/Buy.tsx`; only houses keep `PropertyPage`. `src/ui/next/` is shelved (`?ui=next` only). UI rules: `ui-revamp/CLEANUP_PLAN.md`.

## Before you work

- Engine or economy: `broadway-and-wall/CLAUDE.md` and `HANDOFF.md`. Any other topic: its plan in `docs/INDEX.md`.
- Branch from the latest `origin/main`; merge `main` back before a PR; land small PRs. Before any probe, `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0 (the session-start hook warns if not).

## Commands (repo root; they delegate into `broadway-and-wall/`)

| Command | Time | Use |
|---|---|---|
| `pnpm install && pnpm engine` | | bootstrap; `engine` rebuilds `test/.engine.mjs`, needed before any probe |
| `pnpm dev --host 0.0.0.0 --port 5173` | | dev server |
| `pnpm gate` | minutes | before a PR |
| `pnpm conserve` | ~7 min | after any money change (`conserve:full` is 50 years) |
| `pnpm check` | 1-2 h | nightly only; never unless asked |
| `node broadway-and-wall/tools/start-probe.mjs` | | times a real browser start |

CI gate is the `smoke` job in `.github/workflows/check.yml` (~35 s). A Stop hook runs its fast checks on changed game code before an agent finishes. Use the `verify` skill to see a change working.
