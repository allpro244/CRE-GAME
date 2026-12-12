# Optimization handoff — "the game gets slower every year"

Owner, 2026-12-01: *"As the game goes on it gets slower and slower. Have had to
stop playing the game around 2020 because it's so ridiculously slow."* The
owner also said each month feels noticeably longer than the one before.

The goal is to keep a 20-to-30-year game playable at roughly the speed of
year 2. Realism rules still apply (CLAUDE.md): do not speed things up by
simulating less of the economy. Find the waste.

## What is already known (measured 2026-12-01/02)

| Measured | Year 1–2 | Year 6 | Year 9–10 | Year 22 |
|---|---|---|---|---|
| Engine only, node (`advanceMonth`), ms per month | ~700 | — | — | ~1,000 |
| Real browser, seconds per game year (`advanceYear`) | 17 | 26 | 51–52 | (not reached) |

- **The engine is not the main problem.** Its per-month cost grows only about
  40% over 22 years. Twelve months of engine time is about 9–12 s per year.
- **The browser is the problem.** At year 2 it adds about 7 s per year on top
  of the engine. By year 10 it adds about 40 s. That overhead grows about
  linearly with game age, so something on the browser side scales with the
  history the game has accumulated.
- The firm count used to explode (795–850 firms). That was capped at 100–150
  live firms by built stock (`firmCeiling`/`firmSeats`, rivals.ts) in PR #899
  and later PRs. Failed firms still stay in `g.rivals` forever. That is
  suspect 4 below.

## Findings and fixes, 2026-12-02 (PRs #907, #909)

Measured in this container (headless Chromium, no GPU: the map draws in software at ~1 fps, so map timings here are not the owner's).

- **The engine does not slow with age.** `tools/perf-engine.mjs`: 0.8-1.1 s a month from year 1 to 21. A big firm (`tools/perf-play.cjs`, 140 deeds by year 20, map off) takes 1.11 s a month at year 1 and 1.30 s at years 10 and 20.
- **Suspects 1, 2 and 4 cost almost nothing on a year advance.** With the map off, the page adds under 1 s a year at year 22. The state grows from 8 to 17 MB (24 MB for a big firm) and is copied once each way per span.
- **What grew was the map, and three page-side faults were fixed:**
  - A GPU geometry leak in `RealCity.buildDyn`: about 15 geometries a month, 340 → 884 in 36 months (#907).
  - A whole 3D city left on the map whenever the city grew again while a replant was still building (forced test: 4 layers before, 2 after) (#909).
  - Autosave every 1.5 s under Play: now the first state of each new game year while the clock runs, and 5 s after the clock stops (#909).
  - Map animation now pauses while the clock runs (#909).
- **Engine levers measured and rejected:**
  - Copy-on-write instead of the monthly clone: the clone is 35 ms of ~1,000 ms (3.5%).
  - An annual land survey: it was annual once, and that was the fault `test/land-queue-monthly.mjs` guards. Buildings are already appraised annually (`annualAppraisals`).
  - `Object.values` in the loan walks: no measurable gain.
  - The profile is flat. The largest pieces are development residuals (~23%), bid rounds (~20%), listing absorption (~17%), land pricing (~16%) and GC (~12%).
- **Still needed:** the owner's machine.
  - Ask for a Performance panel screenshot during a slow month, and a save export.
  - If the map still grows on a real GPU, look at shadow-map updates and reflection-probe captures (`captureReflections`, high quality) as the city grows.
- `tools/perf-identical.baseline.json` was refreshed to main on 2026-12-02. Check every engine speed change against it.

## Findings and fixes, 2026-12-11: the big map is where the late game is slow

- **Measure on the largest map.** `tools/perf-engine.mjs` on the default
  town runs ~1.0 s a month at year 1 and ~1.3 s at year 22. With
  `BW_SIZE=giant` (the owner's kind of city: 120 firms from year 1, 428
  buildings by year 20) it was 5-6 s at year 2 and **10.8 s at year 20**.
  The engine is the late-game cost there, and it grows with the built
  stock and the firm roster (dead firms stay in `g.rivals`).
- **The browser numbers in this container are not the owner's.** In
  headless Chromium with no GPU, 36 s of a year's 46 s of page-thread time
  was `GLES2::ReadPixels` inside the compositor's commit: the software
  compositor reading the WebGL canvas back each frame. That does not
  happen on a real GPU. Use the engine timings, or the trace
  (`perf-years.cjs --profile N`), not `main` seconds.
- **What grew, and the fixes (all bit-identical, memo-purity passes):**
  - `windowPosition` compared each firm whole at every ticket, its open
    deed ledgers (`Rival.deedCf`, half its size, growing monthly) included.
    Nothing under `readPosition` reads them; the key skips them
    (`sameFirm`). `sameData` 7.9% → 1.1% of a year-20 month.
  - A stressed firm weighs each deed on a forced sale (`marketAssetToRaise`,
    `deedInLieu`, `listShortSale`): one full bid round per deed, every
    firm's ticket fresh each time. Those loops write no books and now run
    under `withTicketMemo` (`ticketOf` gained a MEMO_CHECK). 12.7% → small.
  - `bidRound`'s room (the tickets) and `landBidRound` ran outside the loan
    index, so each firm's line walked the whole loan record; the dry-powder
    pass too. All now under `withLoanIndex`.
  - The loan index carries the firms' drawn lines and job loans, so
    `deskRoom`/`deskWithRoom` stop walking the roster and the jobs.
  - `maturityReviews` sums holders' exposures off one walk of the register.
- **Result, largest map, side by side (4 runs at once):** year 2
  5.9 → 5.5 s/month; year 20 11.3 → 9.1 s/month (−20%).
- **What is left at year 20 (largest map):** GC ~10%;
  `developmentProFormaOf` ~4%; `deskRoomWalk` ~5% from scattered calls
  outside any read-only pass (`deskCalls`' tickets, `firmMaxPrice`,
  `closingFinance`); `loanIndexOf` ~2.4% (one per bid round; a held index
  across a whole read-only stage would cut it).
- `tools/perf-identical.baseline.json` was stale on main again (a
  behaviour change after the last save); re-saved from main 2026-12-11.

## Suspects, in the order I would check them

1. **Shipping the whole state from the worker every month.**
   - `src/state/simWorker.ts` posts the full `GameState` back (`post`, line ~54).
     Only registered typed-array buffers are transferred. Everything else is
     structured-cloned.
   - `src/state/simClient.ts` and `src/state/store.ts` then replace the store.
   - Anything that grows with time is copied every month: comps, news,
     history series, ledgers, `g.rivals` with dead firms, closed leases and
     loan books.
   - Measure first: time `postMessage` and the receive, and log
     `JSON.stringify(g).length` by key, per year.
   - Likely fixes:
     - Send a diff or only the slices the UI reads.
     - Move append-only history into transferable buffers.
     - Keep cold history in the worker and fetch it on demand.
2. **Autosave plus rewind points.**
   - `store.ts` ~840–900 (`writeRewind`, the idle autosave) serializes the
     whole state into IndexedDB.
   - The cost grows with state size, and `requestIdleCallback` with a
     3,000 ms timeout can still fire inside a year run.
   - Check how often it runs during `advanceYear`. Consider saving once per
     year, or when the player pauses, instead of after every change.
3. **React re-rendering everything that subscribes to `game`.**
   - Every month swaps the whole `game` object, so every selector that reads
     `s.game` re-renders.
   - The heavy ones are history charts, tables (portfolio, deals, comps) and
     the map layers (`src/map/MapView.tsx`, RealCity).
   - Use the React profiler and the in-game Performance panel (`PerfPanel.tsx`,
     toggle in the UI; `store.lastMonthMs`).
   - Likely fixes: narrow selectors, memoize derived tables, and skip map
     rebuilds when the inputs a layer reads have not changed.
4. **Unbounded arrays in the state.**
   - Audit every array or record that only grows: dead rivals, news, comps,
     ledger rows, lease history, closed loans and listings history.
   - For each, decide whether it is needed live, or can be archived
     (summarized, or moved out of the hot state).
   - Do not delete anything a report or a realism mechanism reads. Check with
     grep first.
5. **Engine hot spots that grow** (the smaller ~40% engine growth).
   - Profile with `node --cpu-prof` on a 20-year run of the test bundle.
   - Then compare the profile at year 2 with the profile at year 20 to see
     what grew.

## Tools

- **`tools/perf-years.cjs`**
  - A Playwright script against the dev server. It starts a game, times the
    first months, then times every `advanceYear` and prints seconds per year.
  - Run it like this:
    ```bash
    pnpm dev --host 0.0.0.0 --port 5173
    ```
    ```bash
    node tools/perf-years.cjs
    ```
  - Do not edit `src/` while it runs. A Vite reload kills the run (it once
    died at year 10 that way).
- **`tools/start-probe.mjs`** times a real browser start.
- **Engine-only timing.** Run `pnpm engine` first. Then loop
  `E.advanceMonth(g, parcels, bbls, adjacency)` from `test/.engine.mjs` and
  time each month (see any `test/*.mjs` for the setup lines). Resurrect on
  game over: `if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }`.
- **Saves.** The Saves page can export and import a save file
  (`exportSaveText`/`importSaveText`, `src/engine/save.ts`). A file exported
  from a slow year-20 game is the best test case. Ask the owner for one.

## Rules for this work

- **Measure before and after every change**, in the browser. Report seconds
  per year at year 2, 10 and 20.
- **Simulation results must not change.**
  - A pure speed change must leave the engine output bit-identical. Check
    `test/realism.mjs`, `test/conserve.mjs` and `pnpm baseline:check`.
  - If a change does move numbers, it is not a speed change. Stop and say so.
- **Land small PRs to main.**
  - The CI gate is the ~35 s smoke test.
  - Run `node test/conserve.mjs` on anything that touches money or saves.
- **Saves must stay loadable.** Any change to the state shape needs a
  migration in `migrateSaveState`.
- After each landed PR, rebuild the playable (`pnpm -s package:playable`) and
  send the owner `playable/broadway-and-wall.html`. Talk plainly and briefly.
  The owner wants speed.

## Open, unrelated to speed (for whoever picks it up)

- **Apartment rents collapsed in the owner's 370k-person city at year 22.**
  - In the owner's screenshot: $6 asking, $2 effective rent, a 2% cap rate
    and 10% vacancy.
  - Not reproduced: two smaller towns over 22 years kept flat rents at
    2.1–2.4× the opening and vacancy near 5%.
  - The owner's save is lost. If it happens again, ask for an export.
- **Shop rents on prime streets barely respond to vacancy.** Six attempts
  failed. The best of them cut prime-street vacancy from ~20% to ~14%, which
  shipped. Research on real retail (Benjamin, Jud & Winkler 1998) finds
  retail space demand inelastic, so this may be partly real.

## 2026-12-11 (later): line room read once per round and per weighing

Bit-identical (perf-identical PASS both seeds; memo-purity all equal).
`withRoomMemo` (propmarket.ts: a firm's line room, and its ticket, read once
while rooms are only asked) now also covers each `bidRound` and
`landBidRound` body, the stressed firm's weighing loops (`marketAssetToRaise`,
`deedInLieu`, `listShortSale`), the tape-read plan and the cap survey.
Profile share of a giant y20 month: line-room work 10.7% -> 7.4%, the
weighing loop 14% -> 11.5%; about 3-5% of the month in all.

What is left, by measurement (giant y20, share of the month):
- **`marketAssetToRaise` ~11.5%**: ~5 stressed firms a month each weigh
  ~100 deeds, every deed a full forced-sale auction of the town (982 rounds
  in two months, all distinct: nothing to cache). No exact shortcut: a
  deed's sale net is not provably monotone in price (debt released, gains
  tax and the JV partner's take all move with it), so a bound cannot skip
  rounds safely. The realistic fix is a design change (a broker's opinion of
  value off the deed's appraisal and the distressed prints, not an auction
  per deed) and needs the owner's approval.
- `reviewOwnSites` ~9.6% (a land room per site reviewed; the loop lists
  deeds as it goes, so no memo can span sites).
- Land residuals ~once per lot per month (`readLand`; 16% repeats within a
  month), GC ~7-10%, the rest spread thin.

## 2026-12-11: a stressed firm shortlists on its broker's opinion (owner-approved)

`marketAssetToRaise` (rivals.ts) ranks a squeezed firm's deeds on its
broker's opinion of value (duressOffer `opinion`: the deed as it conveys, no
auction), and puts only the shortlisted deed to the town's buyers (the
forced-sale room), trying the next if the room says it does not cover the
need. It held a full town auction for every deed it owned to choose one.
Profile share of a giant y20 month: the weighing 11.5% -> 2.5%.

Behaviour, 4 seeds from year 15 for five years, main vs this: firm failures
176 vs 174, stressed firm-months 1,290 vs 1,235, distress listings 526 vs 522,
AUM mixed either way. conserve passes; test/empty-room passes; test/firm-mind
has the same 3 failures on main as with this change (pre-existing).

## 2026-12-12: each bank's loans listed in record order (data layout, step 1)

Bit-identical (perf-identical PASS both seeds; MEMO_CHECK memo-purity all
equal, and under MEMO_CHECK every by-bank sum is compared with the full walk).
`rivalDebt.ts` keeps, beside each borrower's rows, each desk's rows in record
order (`byL`, `lenderRows`, `lenderIx`), under the same revision counter and
row-by-row backstop. A desk's room (`deskRoomWalk`), all desks' rooms
(`deskRooms`, `deskWithRoomWalk`) and the pass index (`loanIndexOf`) sum a
desk's own rows instead of walking the town's whole record. Profile share of
a giant y20 month: deskRoom 4.0% -> 0.6%, loanIndexOf 2.6% -> 1.2%, lineRoom
5.7% -> 2.5% (about 7% of the month). No writer moves a row to another lender
in place; a new one must keep that true or bump `loanBookTouched()`.
Next in the layout plan (ENGINE_SPEED_OPTIONS.md): the firm window, the tape.

## 2026-12-12: land prices on helper cores (option 2, step 1; owner-approved)

Bit-identical; the first use of more than one core for the month. The month
is a generator (`sim.ts tickMonthSteps`) that pauses as the firms' turn opens;
`advanceMonthWith` / `advanceUntilAttentionWith` (the browser's sim worker,
and `tools/perf-engine.mjs --helpers N`) price the town's lots there on helper
threads and seed the land memo with the prices (`value.ts landPricesFor`,
`seedLandPrices`). `advanceMonth` runs straight through. Giant y20 on 4 cores:
6.68 -> 5.73 s/month with 3 helpers. Checks: `test/helpers-determinism.mjs`
(MEMO_CHECK), `test/worker-determinism.mjs` (helpers lane vs plain worker),
`test/playable-loads.mjs` (two helpers answer in the real page). Design,
numbers and what it says about the rest of option 2: ENGINE_SPEED_OPTIONS.md.

Found on the way, not fixed here: on main, a month closed in the same process
that just ran `newGame`/`firstListings` differs from the same month closed in
a fresh process (or the sim worker) — a memo from the opening is served in
month 1. Harness probes run warm; the game's workers run cold. So
`test/worker-determinism.mjs` "worker vs one thread" fails on main. Filed as
its own task.

## 2026-12-12: the worker ticks its own copy; the land market's fast compare restored

Both bit-identical (perf-identical PASS both seeds; MEMO_CHECK memo-purity
all equal; test/helpers-determinism.mjs one thread = helpers = in place).
- The sim worker's state is its own (fresh off postMessage, never read
  again), so `advanceMonthWith(…, owned = true)` runs the month on it instead
  of on a copy (cloneStateRaw was ~3.5% of a late giant month).
- `value.ts landMarketSame` read the dictionaries one slot early from the
  commit that added `tenderExp` to LAND_SCALARS (1a300ace), so its load-time
  proof switched it off and every land read compared the market the slow way
  (~2%). Positions fixed; `test/land-fast.mjs` (CI smoke) fails if it is off.
Giant y20, 3 helpers on 4 cores: 5.94 -> 5.53 s/month.
