# Agents: read this first

This repository is **Broadway & Wall** only: a Rust engine, a city drawn by Godot 4, and React panels on top, shipped as a Windows app. Game code is in `broadway-and-wall/`; if your checkout lacks that folder, check out `main`.

This page is an index. Read only the rows your task touches.

| Touching | Read first |
|---|---|
| The engine, the economy, money | `broadway-and-wall/CLAUDE.md` |
| Running tests, opening a PR, **merging** | `docs/agents/merging.md` |
| Godot, Windows builds, the benchmark, speed, graphics settings | `docs/agents/godot.md`, then `broadway-and-wall/CPU_SCALING_PLAN.md` for speed |
| Facades, rooftops, light, how the city looks | `docs/agents/godot.md` and `GRAPHICS.md` |
| Panels, buttons, anything in `src/ui` | `docs/agents/panels.md`, then `ui-revamp/CLEANUP_PLAN.md` |
| Any other topic | the one line that fits in `docs/INDEX.md` |
| Seeing a change work | the `verify` skill |

## Owner's standing rules, for every task

- **Work from the latest `origin/main`.** Merge it in before you measure anything or open a PR. Land small PRs.
- **Agents merge their own PRs, only their own, once `smoke` is green.** Checks first, then merge, then stop. An engine or money change also needs one `pnpm conserve` on the code you merge.
- **Don't make the owner wait.** Never leave a job past about twice its expected time; say so when you pass it, with what is left. Never hand the owner something you could do yourself.
- **Check the machine first.** "On my PC", "my graphics card", Windows: a cloud container can't do it. Say so in the first reply.
- **Same game on every PC.** A month is byte-identical on any core count. Graphics scale, the simulation never does.
- **Gone for good, never bring back:** selling a stake in a building, in any form (the one partner left is the trust a wound-down fund leaves on a deed); the browser build; the TypeScript engine; Unreal and Bevy; Groundwork, New Amsterdam, Meridian, a root-level `src/` and `cursor/*` branches.
- **Course check** (`course-check` skill) at the start, after a surprise, and before saying done.
- **Save tokens.** Search or read line ranges in long files, pipe long output through `tail`, use subagents only for parallel work, never open `archive/` unless asked. One task per session. Long-lived facts go in repo files, not Claude memory.
