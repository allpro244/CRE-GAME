# Tests, pull requests and merging

- **Agents merge their own PRs; the owner does not merge.** "Merge" means merge once the `smoke` CI job is green; the Rust replay jobs are not the gate. **Order: local checks, then merge, then stop.** Run `pnpm gate` (or `conserve`) before merging, and only when the change touches the engine or money; a UI, Godot or docs change needs only CI. Never start a check after the merge: it can't stop anything, and the owner waits on it.
  **The merge command**, run on its own with the head commit written out in full (no `cd ...;` before it, no `$(...)` in it):
  `gh api -X PUT repos/allpro244/CRE-GAME/pulls/<number>/merge -f merge_method=squash -f sha=<40-character sha>`.
  `.claude/settings.json` allows that form without asking the owner (owner, 2026-12-21), because GitHub itself refuses any merge
  to `main` until `smoke` has passed on that commit. Merge only your own PR.
- **Fast tests while building, one `conserve` right before merge** (owner, 2026-12-21). While iterating: `tsc -b`, `cargo test` and the one harness for what you changed. Then a single `conserve` run on the code you will merge (latest `main` merged in first), only when money or the engine changed. Run it beside the other last checks, never after each edit.
- **Harnesses on the typed Rust build need `wasm-bindgen` 0.2.100.** If `wasm-bindgen --version` fails: `cargo install wasm-bindgen-cli --version 0.2.100 --locked`. Do this before the first engine build, which stops at its last step without it.
- Branch from the latest `origin/main`; merge `main` back before a PR; land small PRs. Before any probe, `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0 (the session-start hook warns if not).

## Commands (repo root; they delegate into `broadway-and-wall/`)

| Command | Time | Use |
|---|---|---|
| `pnpm install` | | bootstrap (no TypeScript engine bundle any more; harnesses run on the typed Rust build, `test/rs-engine.mjs`) |
| `pnpm dev --host 0.0.0.0 --port 5173` | | dev server |
| `pnpm gate` | minutes | before merging a change to the engine or money |
| `pnpm conserve` | ~7 min | after any money change (`conserve:full` is 50 years) |
| `pnpm check` | 1-2 h | nightly only; never unless asked |
| `node broadway-and-wall/tools/start-probe.mjs` | 1-3 min | times opening, a new game, saving, loading and the menu, split into parts (needs `tools/bootstrap.sh` and engine-gd: its head says how) |

CI gate is the `smoke` job in `.github/workflows/check.yml`: tsc, the page built as the release builds it (`package:onefile`) and opened in headless Chrome (`test/page-loads.mjs`), the wrappers' Rust arms, and engine-rs `cargo test`. A Stop hook runs its fast checks on changed game code before an agent finishes. Use the `verify` skill to see a change working.

Beside it, engine PRs get `month-work`: the machine instructions one month of a fixed saved game takes, against `engine-rs/regress/work.json`. Red means the change makes months over 3% more work: look for what repeats, and where the feature is worth it, record the new count with its reason in the same PR (`node tools/month-work.mjs --record "why"`, needs `valgrind`).

Also beside it, on PRs that touch Rust and on `main`: `engine-tests`, in two parts, runs every test in `engine-rs/src` and `engine-rs/tests`. Smoke's plain `cargo test` reports "0 passed" for each file in `tests/`, because they need the typed state. Wait for both parts and fix what is red before you merge. One file here, from `engine-rs/`: `CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --locked --features typed-state --test <file>` (without the panic setting the link can fail with "requires panic strategy `abort`").
