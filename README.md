# Broadway & Wall

This repository contains **one game: Broadway & Wall**.

There is no other playable product in this repo. Work only under
[`broadway-and-wall/`](broadway-and-wall/).

**The game is the desktop app**: Godot 4 draws the city (code, Blender kits and the
release script in [`broadway-and-wall/prototypes/street-block/`](broadway-and-wall/prototypes/street-block/)),
and the game's React panels sit on top in a web view. The old MapLibre + three.js map
in the browser build is the frozen backup (branch `claude/browser-map-final`).
Build the desktop app with `bash broadway-and-wall/prototypes/street-block/tools/release.sh`
(see `RELEASE_CHECK.md` there).

## Start here

```bash
pnpm install
pnpm dev            # vite for broadway-and-wall
pnpm check          # engine harness
pnpm gate           # conservation / invariant gates
```

## Docs

- [`broadway-and-wall/README.md`](broadway-and-wall/README.md) — how to run and package
- [`broadway-and-wall/HANDOFF.md`](broadway-and-wall/HANDOFF.md) — traps, open faults, current state
- [`broadway-and-wall/CLAUDE.md`](broadway-and-wall/CLAUDE.md) — economy / engine rules
- [`broadway-and-wall/AGENTS.md`](broadway-and-wall/AGENTS.md) — agent brief
- [`broadway-and-wall-spec-v2.md`](broadway-and-wall/archive/broadway-and-wall-spec-v2.md): the original design spec (history)

## Agents

If you are an automated agent: read **`AGENTS.md`** at the repo root before
doing anything else. The game lives in `broadway-and-wall/`, not at the repo root.
