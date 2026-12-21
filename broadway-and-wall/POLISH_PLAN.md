# Polish plan: make what exists work very well (2026-12-21)

Owner: improve every aspect of the game, with no brand new mechanics. This page sets the order, the lanes and
what "done" means. Detail stays in each topic's own plan (`docs/INDEX.md`).

## Rules

- No new mechanics. Fix, finish, speed up, clarify or beautify what is there. New ideas go to `IDEA_FEST.md`.
- Every PR names the scorecard line it moves, with a before and after.
- One writer per file. Each lane owns the files listed for it; a shared file waits its turn.
- Engine PRs get an independent review by an agent that did not write them.
- Small PRs, each from the latest `main`.

## Where it stands (measured on 0b41fa6 unless dated)

| Area | Finding |
|---|---|
| Main | Every post-merge `check` run that finished since Dec 20 failed (4 of 4 sampled). Most others were cancelled by the next merge |
| Main's failures | `native-parity`, `invariants`, `streams`, `rng-discipline`, `mechanism-audit`, stale committed WebAssembly |
| Nightly | Failed on each of the last 7 finished runs (Dec 15 to 20) |
| Nightly tests | 92 commands failed on Dec 20; 76 of them import the deleted TypeScript engine |
| Money | `money-audit`: 4,402 unexplained balance-months, 1,145 loan movements with no journal evidence (Dec 20) |
| Speed (owner's PC, Dec 17) | 7 s a month early, 8.4 s and climbing by about year 6; 11-15 fps while a month runs; worst frame 1.6 s. Several fixes since, not re-measured |
| Graphics | Dozens of rounds judged on software Compatibility stills. Forward+ in motion on a real GPU is unverified |
| Credit cycle (Dec 12) | Charge-offs 0.008% of loans a year against 0.1-0.3% in reality; no bank failure in 800 seed-years |

PR 1737 already targets `invariants`, `streams` and `rng-discipline`. Land it first; do not redo it.

## Wave 1: trust the checks (nothing else merges to the engine first)

1. Land PR 1737.
2. Stop a new merge from cancelling main's running check (`check.yml` `cancel-in-progress`, main only).
3. `native-parity`: five saved months play differently from their recordings. Find the PR behind each move, then
   re-record only what was intended. One of the five moves cash; start there.
4. Rebuild and commit the WebAssembly.
5. `mechanism-audit`: unsourced 202 to 1,007, draws 140 to 181. Establish how much is the count now reading Rust and
   how much is real before touching the baseline.
6. Port or retire each test that still imports the deleted engine. Retire only when another test covers it, named in the PR.
7. Fix what the ported tests then find.

**Done when** main and the nightly are green, and a deliberately broken engine line turns them red.

## Wave 2: lanes that run side by side

| Lane | Owns | Work, in order |
|---|---|---|
| A. Money and saves | `engine-rs/` debt, fund, settlement and save code | `money-audit` to zero · `conserve:full` seed 73303 · `qa:save` · `covenant-ltv`, `loc-pays-note`, `jv`, `loanbook`, `rival-assembly` · cash held at $1 by the line (`PLAYTEST_BUGS.md` 8) |
| B. Speed | `engine-rs/src/month/`, `engine-gd/`, page to Godot messages | Re-measure on the owner's PC · worker pool on `bid_round` with its 1-vs-N proof · loan and deed indexes · the growing `signs` message · panel memory · Portfolio open time |
| C. Economy | market, household and lender code, after A's PR on the same file lands | Bot exploits in `TODO.md` · flats rent swings · industrial occupancy rails that bind · opening cap rates that re-price within years · credit cycle |
| D. Interface | `src/ui/` | Remaining `PLAYTEST_UI_FIX_PLAN.md` rows · debt, selling, build and site, history desks on the property file · lease offers side by side · clear first hour (setup, empty states, what to do next) using existing screens |
| E. City | `prototypes/street-block/` | Hardware check first · then repeated roofs and plant · flat roof surfaces · dull streets · hard edge where downtown ends · sparse lobbies · confirm in a second city |
| F. Playtest | no game code; files findings only | Play whole careers through the desktop panels on several seeds and sizes, as developer, landlord, fund and lender-heavy borrower. Each finding: seed, month, steps, screenshot. Repair the bot that still drives the retired shell |

A and C share files, so C starts with measurement while A merges. E pauses new shader cost until the hardware
numbers are in.

## Wave 3: prove it

1. Fresh players: agents that know nothing of the code play the packaged build and report where they got stuck.
2. A century on each city size, with no failed invariant and no month that slows without a cause.
3. One full review of the diff since 0b41fa6: correctness, dead code, duplicate figures.
4. Release build, `RELEASE_CHECK.md`, then the owner's play session. What the owner hits first is fixed first.

## Scorecard

| Measure | Now | Target |
|---|---|---|
| Main and nightly checks | red | green 7 days running |
| Nightly tests on the deleted engine | 76 | 0 |
| Unexplained balance-months | 4,402 | 0 |
| Same figure, two answers across screens | unknown | 0 |
| Month, Great City, about year 6 (owner's PC) | 8.4 s | under 4 s |
| Month, year 25 against year 1 | unknown | no more than 1.5x |
| Frame rate while a month runs (owner's PC) | 11-15 fps | 60 fps, no frame over 100 ms |
| Portfolio at year 25 | unknown | under 300 ms |
| Bot money pumps listed in `TODO.md` | 3 (recheck after #1715) | 0 |
| Open boxes in `TODO.md` | 77 | each closed, or dropped with a reason |

Speed targets are goals, not forecasts. "Unknown" lines are measured before anyone works on them.

## Needs the owner

- Run `Benchmark.cmd` on the PC once now and once after lane B. A cloud session cannot measure a GPU.
- Decide whether engine PRs must also pass `native-parity`, `invariants` and `streams` before merging. Recommended:
  they are what let main go red unnoticed. UI and graphics PRs would keep today's gate.

## Not in this plan

New mechanics, zoning work, firms deciding simultaneously (changes behaviour), other engines, the browser build.
