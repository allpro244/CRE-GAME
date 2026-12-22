# Agents: read this first

This repository is **Broadway & Wall** only. Game code is in `broadway-and-wall/`.
If your checkout lacks that folder, you are on the wrong ref: check out `main`.
Groundwork, New Amsterdam, Meridian, a root-level `src/` and `cursor/*` branches are dead history.

## Owner's standing rules
- Before presenting a facade as final, thoughtfully detail it in Blender, integrate those parts in the game and inspect the result in Godot at close range and skyline scale. Label earlier images as studies.

- **Reuse unchanged Windows engine builds.** Keep automatic Windows releases after merges. UI, facade and asset edits should reuse a verified cached native DLL when engine inputs match. Keep the input list in package-engine-gd.sh current, including files Rust embeds from outside the crates. Rebuild on missing or mismatched inputs or outputs. Reserve FULL=1 for deliberate clean builds. Never skip packaging the updated UI and Godot content.

- **Course check** (`course-check` skill) at the start, after a surprise, and before saying done. Act on every "no".
- **Don't make the owner wait.** Never leave a job past ~2x its expected time; tell the owner when you pass it, with what is left. Never hand the owner something you could do yourself.
- **Check the machine first.** "On my PC", "my graphics card", Windows: a cloud container can't do it. Say so in the first reply. The PC benchmark exists: `broadway-and-wall/prototypes/street-block/BENCH.md`.
- **Godot in the cloud is for "does it work", never "how fast"** (software rendering, ~0.5 fps). Smallest town, one or two short runs (`tools/bootstrap.sh`, then `tools/godot-web.mjs`).
- **Agents merge their own PRs; the owner does not merge.** "Merge" means merge once the `smoke` CI job is green; the Rust replay jobs are not the gate. **Order: local checks, then merge, then stop.** Run `pnpm gate` (or `conserve`) before merging, and only when the change touches the engine or money; a UI, Godot or docs change needs only CI. Never start a check after the merge: it can't stop anything, and the owner waits on it.
  **The merge command**, run on its own with the head commit written out in full (no `cd ...;` before it, no `$(...)` in it):
  `gh api -X PUT repos/allpro244/CRE-GAME/pulls/<number>/merge -f merge_method=squash -f sha=<40-character sha>`.
  `.claude/settings.json` allows that form without asking the owner (owner, 2026-12-21), because GitHub itself refuses any merge
  to `main` until `smoke` has passed on that commit. Merge only your own PR.
- **Fast tests while building, one `conserve` right before merge** (owner, 2026-12-21). While iterating: `tsc -b`, `cargo test` and the one harness for what you changed. Then a single `conserve` run on the code you will merge (latest `main` merged in first), only when money or the engine changed. Run it beside the other last checks, never after each edit.
- **Harnesses on the typed Rust build need `wasm-bindgen` 0.2.100.** If `wasm-bindgen --version` fails: `cargo install wasm-bindgen-cli --version 0.2.100 --locked`. Do this before the first engine build, which stops at its last step without it.
- **No stake sales.** The owner removed selling a stake in a building (2026-12-21): do not bring it back in any form. The one partner left is the trust a wound-down fund leaves on a deed.
- **Every PC, average to powerful:** same game, only faster or slower. A month is byte-identical on any core count; graphics scale, the simulation never does. Before engine, month, app or graphics work: `broadway-and-wall/CPU_SCALING_PLAN.md`.
- **Save tokens:** read only what the task needs (`docs/INDEX.md` names one plan per topic; never `archive/` unless asked); Grep or `sed -n` ranges over whole large docs; pipe long output through `tail`; subagents only for parallel work; long-lived facts go in repo files, not Claude memory; one task per session.

## What the game is

- **The desktop app is the game; Godot 4 draws the city** from Blender assets, with the React panels on top in a web view (godot_wry), talking through `src/godot/bridge.ts`. Godot code, kits and tools: `broadway-and-wall/prototypes/street-block/` (`SWAP_PLAN.md`, `tools/release.sh`, `RELEASE_CHECK.md`). No other engine (Unreal removed, Bevy unused).
- **The engine is Rust** (`broadway-and-wall/engine-rs/`; native in the desktop app through engine-gd): `RUST_PORT_PLAN.md`. The TypeScript engine (`src/engine/`) is **deleted** (owner, 2026-12-18; `TS_RETIRE_PLAN.md` step 5). The page calls the engine through generated wrappers, `src/iface/gen/<module>` (`tools/rs-iface-gen.mjs`, from the declarations in `src/shared/types/engine/*.d.ts`); its types are `src/shared/engineTypes.ts`. A call no engine answers gives a safe empty value. Saves before version 40 are refused.
- **The browser build is retired** (owner, 2026-12-17): no committed `playable/`, no browser map view, no `?ui=next`. The old map's last state is the branch `claude/browser-map-final`. What is left in `src/map/` is what the desktop reads: data helpers for the Godot bridge and `src/map/real/` (RealCity), which builds the models of the property file's and Build desk's 3D views (`src/ui/panels/viewerCity.ts`); do not polish its city drawing. `src/godot/` must not need `src/map/real`. Catalogue and Build desk decisions still carry over to Godot.
- **The game has one interface**, the one `src/App.tsx` mounts (rail `src/ui/TopBar.tsx`, desks `src/ui/desks.ts`, pages `src/ui/panels/`). An owned deed opens `src/ui/panels/file/`; a building you don't own opens `file/Buy.tsx`; only houses keep `PropertyPage`. The tables reused from the retired new shell live in `src/ui/kit/`. UI rules: `ui-revamp/CLEANUP_PLAN.md`.

## Before you work

- Engine or economy: `broadway-and-wall/CLAUDE.md` and `HANDOFF.md`. Any other topic: its plan in `docs/INDEX.md`.
- Branch from the latest `origin/main`; merge `main` back before a PR; land small PRs. Before any probe, `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0 (the session-start hook warns if not).

## Commands (repo root; they delegate into `broadway-and-wall/`)

| Command | Time | Use |
|---|---|---|
| `pnpm install` | | bootstrap (no TypeScript engine bundle any more; harnesses run on the typed Rust build, `test/rs-engine.mjs`) |
| `pnpm dev --host 0.0.0.0 --port 5173` | | dev server |
| `pnpm gate` | minutes | before a PR |
| `pnpm conserve` | ~7 min | after any money change (`conserve:full` is 50 years) |
| `pnpm check` | 1-2 h | nightly only; never unless asked |
| `node broadway-and-wall/tools/start-probe.mjs` | | times a real browser start |

CI gate is the `smoke` job in `.github/workflows/check.yml`: tsc, the page built as the release builds it (`package:onefile`) and opened in headless Chrome (`test/page-loads.mjs`), the wrappers' Rust arms, and engine-rs `cargo test`. A Stop hook runs its fast checks on changed game code before an agent finishes. Use the `verify` skill to see a change working.

### Ongoing graphics work
For Broadway & Wall visual changes follow [the graphics review process](GRAPHICS.md). Read the current priorities, coordinate file ownership, and carry the highest-impact unresolved issue into the next review. Keep the owner's gameplay camera in the comparison.
