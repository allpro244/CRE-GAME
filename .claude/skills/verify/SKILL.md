---
name: verify
description: See a change working in the real game before calling it done. Use after any change to the engine, panels or Godot bridge.
---

# Verify

Pick the row for what changed. Run it; report what you saw, not what you expect.

| Changed | Run (from `broadway-and-wall/`) | Pass looks like |
|---|---|---|
| anything | `pnpm --dir broadway-and-wall exec tsc -b` and `exec vite build` | no errors |
| engine (engine-rs) | in `engine-rs/`: `CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --locked --features typed-state` (one file: `--test <file>`; a plain `cargo test` skips every file in `tests/`) | all pass |
| money (cash, ledger, loans) | `pnpm conserve` (~7 min, background it) | "reconciled", coverage line has no dead categories |
| engine, city | `pnpm gate` | exit 0 |
| panels, UI | `pnpm run package:onefile`, then `node test/page-loads.mjs` | page opens, no console errors |
| a new game's start | `node tools/start-probe.mjs <url>` with `BW_CHROME=/opt/pw-browsers/chromium` | prints a start time under the limit |
| Godot side | `prototypes/street-block/tools/bootstrap.sh`, then `tools/godot-web.mjs` | scene loads, one screenshot; never judge speed in the cloud |

For UI changes, take a Playwright screenshot of the panel you touched and look at it.
If a step can't run here (needs the owner's PC), say so; don't claim it passed.
