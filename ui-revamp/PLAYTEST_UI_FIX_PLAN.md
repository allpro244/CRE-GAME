# Plan: fixing the findings of playtest 3 (the player's seat)

Written 2026-12-12 from `ui-revamp/PLAYTEST_UI.md`. That report has the
evidence and screenshots for every finding; this plan does not repeat them.
Every finding in the report has a place below. The finding IDs (B1, M5, F1,
P3 and so on) are the report's.

## The rules every PR here keeps

- **These docs rule.** `UI_IMPROVEMENTS_PLAN.md` (beautiful, creative,
  intuitive, practical), `AGENTS.md` and `broadway-and-wall/CLAUDE.md`.
- **The UI does not build its own models.** When two screens disagree, the
  fix is one engine helper that both read, or a label that names the basis
  of each figure. A screen never gets its own new estimate.
- **Engine PRs** run `pnpm engine` and the CI smoke steps. A PR that moves
  money also runs `pnpm conserve`. A PR that moves value also runs
  `pnpm baseline:check` in the background and says which standing numbers
  moved and why.
- **UI PRs** are checked in a real browser at 1440×900, in light and dark,
  with before and after screenshots, as `UI_IMPROVEMENTS_PLAN.md` rule 9
  requires.
- **Each PR is small.** It starts from the latest `origin/main` and lands
  on its own. One line in a table below is one PR unless it says
  otherwise.
- **Red means act now. Gold means watch.** Every red that a PR adds also
  carries a word.

## Order

| Phase | What it fixes | PRs | Why it goes here |
|---|---|---:|---|
| 0 | A probe that checks one quantity gives one answer | 1 | It catches the M-class faults and stops them coming back |
| 1 | The figures a player decides on (top 5 #1, #3, #5) | 8 | Wrong numbers lead to wrong decisions |
| 2 | Engine truths behind the figures (B1, M5's book) | 3 | Two of the top 5 are the engine's, not the screen's |
| 3 | Events that happen in silence (I1, I2, F3, F4) | 5 | A player cannot learn from what they cannot see |
| 4 | Decisions with a missing number (I3, I4, I5, M6) | 6 | Building, selling and leasing need one more figure each |
| 5 | Speed (F1, F2) | 2 + measurement | Measure on real hardware first |
| 6 | Polish (B2, B3, F5, F6, P1–P13) | 5 | Cheap, and they make everything above read right |

That makes about 30 PRs. Phases 1 and 3 can run in parallel; their files
barely overlap.

---

## Phase 0: the one-answer probe

**0.1 `tools/one-answer.mjs`.**
- **What it does.** It ages a seed with the conserve bot. At months 1, 13,
  60 and 120 it reads each quantity through every helper a screen uses,
  and lists any pair that disagrees beyond rounding without a label that
  names a different basis.
- **The pairs it checks.**

  | Quantity | Helpers compared |
  |---|---|
  | Cash to close | `cashToClose` and the commit pane's default product |
  | LTV | `ltv` and `debt / ownedHoldingValue` (the basis must be stated) |
  | DSCR | the `dscr` covenant figure and the in-place figure |
  | NOI | `ownedHoldingNoiYr`, the memo's `noi` and the sale desk's NOI |
  | Market rent for one use | `marketRentPsfYr`, `loiMarketPsf`, `currentAskPsfYr` and the rent roll's "vs mkt" basis |
  | Occupancy | the Leasing page's denominator and the file's rentable feet |
  | Size rank | the setup's count and `streetStanding().of` |

- **How it is used.** Today it prints the report's table. As each later PR
  lands, the PR moves its pair from "known" to "must agree", so a pair
  cannot quietly come apart again. It is a report, not a CI gate, like
  `pnpm report`.
- **Size.** S–M.

---

**0.1 result (2026-12-12).** `broadway-and-wall/tools/one-answer.mjs` was run on
seed 550991 at months 1, 13 and 60 (about 1 minute):
- **Agree:** market rent, effective (`marketRentFor` against `useRentPsfYr`), and
  occupancy (`portfolioOccupancy` against the sum of the buildings).
- **Differ, labelled:**
  - LTV on the lender's mark against LTV on the value of record: up to 26% apart.
  - DSCR on the covenant basis against in place: up to 58× on a deed in lease-up.
  - NOI as this month's cash against the contract basis: up to 102% apart in a
    free-rent month.

  Each screen now names its basis (1.2–1.4, 1.7, 4.6).
- The UI-only pairs (cash to close, the letter's market) were checked in the browser
  by 1.1 and 1.6.

## Phase 1: the figures a player decides on

| # | Finding | Change | Files | Done when |
|---|---|---|---|---|
| 1.1 | **M1** | `cashToClose` returns two answers: `cheapest` (the product the commit pane defaults to) and `least` (the smallest equity cheque any lender writes), each with its lender. The bar reads "$324K with Keystone (cheapest) · as little as $186K with Cordage's 3-yr bridge". Within reach tests `cheapest`; a second chip, "with a bridge", tests `least`. The commit pane's default comes from the same function. | `ui/afford.ts`, `panels/file/Buy.tsx`, `panels/MarketPage.tsx` | Probe pair 1 agrees. For every row, the Within reach count equals the buy file's verdict. |
| 1.2 | **M2** | Every LTV names its basis: "77% LTV on the lender's $1.23M mark". Capital's header becomes "LTV on appraisal", and its column "LTV on lender's mark". The lender's mark shows in the hover. | `PropertyFile.tsx`, `file/read.ts`, `DebtPage.tsx` | No LTV on screen without its basis. |
| 1.3 | **M3** | Capital leads with the covenant figure: "Coverage 1.23× on the covenant's last 12 months (in place 1.84×)". The maturity wall and the rows already use the covenant figure. | `DebtPage.tsx` | Probe pair 3 is labelled. |
| 1.4 | **M4** | The line's header prints the test that binds (`lineCovenant().binding`): leverage, coverage, receiver or equity, with its own figure. "Line left" in the top bar gets a hover giving the change since last month and its cause, read from `lineSizing`. It is red only below one month of G&A plus debt service. | `DebtPage.tsx`, `TopBar.tsx`, `engine/credit.ts` (export the sizing parts if they are not already) | The header and the engine's binding agree in every probe month. |
| 1.5 | **M5 (UI)** | The asking-rent row, the Occupancy To-do and the file's Rent vs market card show the ask's gap: "Ask $19.81 · **+37% over market**", gold beyond ±15%, red beyond ±40%. The words "street ask" become "the street's book: +37%". A letter more than 40% under market loses its one-click Sign on the docket and the modal, and shows "Your ask is the cause → Set the ask". | `file/Bench.tsx`, `file/PropertyFile.tsx`, `docket/build.ts`, the letter modal | No ask more than 15% from market appears without its gap. |
| 1.6 | **M7** | One helper, `marketRentFor(game, parcels, bbl, use, basis)` in `engine/leasing.ts`, with `basis` either `"effective"` or `"face"`. The lease card, Building table, lever, letter, docket and rent roll all read it, and each says which basis it shows. | `engine/leasing.ts`, the five screens | Probe pair 5 agrees. |
| 1.7 | **M8** | Each figure carries its basis. Value says "of record (Jan)" or "today". NOI says "in place" or "booked, last 12 mo". Value per sf is on rentable feet everywhere, including the map card. The Portfolio KPI is computed from the totals row. Type names are the engine's class label everywhere: "Multifamily" or "Mixed-Use", never "Apartments" for both. Split into two PRs: value and NOI, then Portfolio and names. | `PropertyFile.tsx`, `file/Sale.tsx`, `MapRail.tsx`, `PortfolioPage.tsx`, `MarketPage.tsx` chips | Probe pair 4 agrees. No unlabelled second value is on one screen. |
| 1.8 | **M9, M10, M11** | Three labels. (a) The buy file says "this building's cap". (b) The size rank counts the same set the setup names, or the setup says "of 73 owners". Pick one: **recommended**, rank against `s.rivals`, and have the setup say "72 owners: 29 property firms, 43 families, funds and institutions". (c) The Land page prints "—" for any horizon longer than its history. It uses one scale for the chart and the index. Its chart starts after the first year if that year is the opening warm-up; check that before changing it. | `Buy.tsx`, `GameSetup.tsx`, the land block in `panels/markets/` | Probe pair 7 agrees. |

---

## Phase 2: engine truths

| # | Finding | Change | Checks |
|---|---|---|---|
| 2.1 | **B1 (timing)** | Each January, `annualAppraisals` (`value.ts:6688`, run from `sim.ts:1205`) strikes every holding, including one bought that same January. Skip a holding when `h.boughtM >= y * 12`, so it is carried at cost until the next January, as the file's tooltip promises. Check that delivery restrikes (`restrikeAppraisal`) still apply. | `pnpm conserve`, `pnpm baseline:check`. The probe shows the Value card at cost through month 11 for a January buy. |
| 2.2 | **B1 (size of the swing)** | First measure: why did district multifamily vacancy read 19.6% and then 5.0% one month later, and why does the "occupancy against a stabilised roll" line carry −$840K on a building with a WALT of 0.0? Read `ownedValueParts` / `marketValueBridge` and the district vacancy that feeds stabilised occupancy. **This is an investigation first** (the realism rule in `CLAUDE.md`). The fix is whatever is broken: probably a smoothed district read, as appraisers smooth, with the source cited. Record it in `REAL_ECONOMY_PLAN.md`. | A month-on-month appraisal-change distribution over 3 seeds × 20 years, before and after. Moves of 30% or more in a month on a stable building should go to near zero. |
| 2.3 | **M5 (engine)** | First measure: the street book (`streetRolls.ts`, `h.ask[use]`) for a player's building opens 37% over market in month 1 and falls to 14% of market after 11 dark months. Are both mechanisms, or is either a rail resting on a bound (fake number five)? Count over 3 seeds how often a player's book sits more than 40% from market. Then decide either: (a) a deed bought from the street keeps the seller's book only if it is within the market's band, otherwise opening at the market's effective rent; or (b) the book is right and only the UI warning (1.5) is needed. **A decision for the owner, with the measurement attached.** | The same count, before and after. `pnpm conserve`. |

### Phase 2 results (2026-12-12)

- **2.1 landed.** A deed bought in January holds at cost until the next January.
  `pnpm conserve` passes.
- **2.2, measured; no engine change yet.** Instrument: `broadway-and-wall/tools/appraisal-ask-probe.mjs`
  (one seed a process; 22, 550991 and 12007, 240 months each).

  | Seed | Strikes | Over 30% | Stable | Stable over 30% | Largest monthly availability jump, flats / others |
  |---|---:|---:|---:|---:|---|
  | 22 | 19 | 1 | 13 | 0 | 33.7 pts / ≤3 |
  | 550991 | 43 | 2 | — | 0 | 17.1 pts / ≤3 |
  | 12007 | 38 | 9 | 28 | 5 | 15.8 pts / ≤3.8 |

  - Seed 12007's five: one delivery (a filter fault in the probe), and four on one
    94–100% let industrial building.
  - That building is valued on its **land floor** most years. Its land value saw-tooths
    ±40% a year, and the strike multiplies that land figure by the industrial class's
    sales factor.
  - Written up with the trace as `REAL_ECONOMY_PLAN.md` 8.5. It is an engine fault to
    fix by mechanism, not here.
  - **The flats availability series jumps 16–34 points in a month** on every seed,
    while other uses move under 4. That is the "19.6% then 5.0%" the playtest saw.
    It is the next thing to trace: what moves `econ.history[].avail.multifamily`
    month to month.
- **2.3, measured: the book is a mechanism, not a rail.** Building-months with space on
  offer, the ask net of its package against the effective market:
  - seed 22: 239 building-months, 22 more than 40% under, none over; median 0.90 of
    market. The commonest value holds 2.9% of them.
  - seed 550991: 396 building-months, none more than 40% either way; median 0.86.
  - seed 12007: 288 building-months, 28 more than 40% under, none over; median 1.02.
    The commonest value holds 2.8%.

  No pile-up at a bound, so this is not a rail. The deep-under cases are a dark
  building's book walking down. So the default stands: **(b), the UI warning (1.5)**.
  It is now on the card, the To-do, the lever and every far-under letter.

  **Owner's decision (2026-12-12): "it should always try to stay at the market rate."**
  Landed in `streetRolls.ts`: each month after the street's review, the player's book
  is re-marked to the street's posted asking for that space (`V.asking`, posted
  effective over market) with the going package of concessions. This is the
  2026-12-08 relisting rule, applied every month. The ask lever (`askPremium`) is now
  the only way to move off market; street landlords keep the month-dark trade. Same
  probe, after:
  - seed 22: 245 building-months, 0 more than 40% under (was 22); 1 over. Net
    median 1.16 of effective market (p05 1.06, p95 1.25); the commonest value
    holds 5.7%.
  - seed 12007: 303 building-months, 0 either way (was 28 under). Median 1.11
    (p05 0.99, p95 1.21).

  The book sits about 10–16% over effective market because asking rents sit over
  what deals sign at: the concessions and the negotiation close the gap. The
  probe compares against effective rent, so this is the street's own asking
  premium, not a rail. `pnpm conserve`: 720 months reconciled.

---

## Phase 3: events that happen in silence

| # | Finding | Change | Files |
|---|---|---|---|
| 3.1 | **I1 (the record)** | Add a `PropertyEventKind` of `"tenant-out"`, with the party, sf, rent and outcome. Write it where the player's tenant leaves (`leasing.ts:1759`, which already has the reason as `leftWhy`) and where a tenant defaults. The outcome is the engine's own reason: "did not renew: offered $X against your ask $Y", "defaulted (credit C)" or "moved to larger space at …". | `engine/types.ts`, `engine/history.ts`, `engine/leasing.ts`, the default path |
| 3.2 | **I1 (the screen)** | "What happened here" shows the new events. The lease calendar marks each departure. A renewal that fails at odds above 80% gets a one-line docket item for one month: "Thorne & Greer left: their offer $16.10 against your ask $19.81". | `file/History.tsx`, `file/Calendar.tsx`, `docket/build.ts` |
| 3.3 | **I2** | The file's coverage To-do reads the cure record: "Auto-cure has paid $154K here (`loan.curedPaid`). At the Sep test it will take about $X." The estimate comes from the same sizing the cure uses at `debt.ts:2714`; export it. A docket line appears when the next cure cheque is more than 5% of cash. | `engine/debt.ts` (export the sizing), `PropertyFile.tsx` To-do, `docket/build.ts` |
| 3.4 | **F3** | Letters and renewals stop being modals. They go to the docket, which already carries Sign / Counter / Pass on its rows. Modals stay for owner decisions: a swan, the Fed, a sale's confirmation. "Lease signed — OK" becomes a toast. A setting, "Letters as pop-ups", keeps the old way for those who want it. | `LeaseToasts.tsx`, `CardQueue.tsx`, `modals.tsx`, `docket/Docket.tsx` |
| 3.5 | **F4** | Letters fold by building and use: "755 Milk St · industrial: 9 letters, $2.47–2.66/sf, all −86%". One Open goes to the Deals compare (4.5). If the ask is the cause (1.5), it says so with "Set the ask". | `docket/build.ts` |

---

## Phase 4: decisions with a missing number

| # | Finding | Change | Files |
|---|---|---|---|
| 4.1 | **M6** | The buy file's "Rent against market?" tile splits the commercial roll from the flats. A red chip appears for any lease worth more than 10% of rent that ends within 3 months: "Grocer, 26% of the building, ends this month, +26% over market". Its renewal odds come from `stayOdds`, the same figure the owned file shows. | `file/Buy.tsx` `BuiltTiles` |
| 4.2 | **I3 (Sites)** | The Sites header counts what it lists ("2 listed · 11 of 348 lots pencil: 9 off the market → Owners"). The lot's buy file carries the Sites verdict ("builder can pay $125K · 0.68× · best scheme Retail 1 fl") from the same function the table reads. | land block in `panels/markets/`, `file/Buy.tsx` |
| 4.3 | **I3 (studio)** | The studio opens on the scheme that pencils best within the firm's reach (the Sites best scheme, scaled to `spendable`), not on the largest envelope. "Use today's street rents" also fills months to let (the market's absorption for the class) and exit cap (the class cap), each marked "the street's; yours to change". The yield shows as soon as the studio opens. This is consistent with `BUILD_DESK_PLAN.md` phases 1–3; coordinate with whoever holds that plan. | `file/Build.tsx` |
| 4.4 | **I4** | The sell desk adds one strip comparing hold and sell. Hold 3 years: NOI from the rent roll, debt service, and exit at the class cap, giving cash to you then, discounted at the line rate. Sell now: cash to you. Below them: loss or gain on cost, and tax, from the engine's sale tax. The 1031 line the Deals card already prints comes too. Any new projection goes in `engine/` as `holdVsSell()`, so the buyers can read it as well (parity). | `engine/` (new helper), `file/Sale.tsx` |
| 4.5 | **I5** | Letters for the same space sit side by side on Deals. The better figure in each row is marked, with one Accept. This is `UI_IMPROVEMENTS_PLAN.md` §3b, which is still open. | `panels/DealsPage.tsx` |
| 4.6 | **I6** | Every top-bar figure gets a hover in words. "VEHICLE" is renamed to what it is (the fund vehicle's equity, if that is what `TopBar` reads), with a hover. CF/YR on a firm with no deeds reads "G&A only" and is ink, not red. | `TopBar.tsx` |

---

## Phase 5: speed (measure on real hardware first)

### 5.0 Measure

Before any code changes, run `tools/perf-pages.cjs --pages portfolio` and
`tools/perf-play.cjs --at 1,10,25` on a machine with a real GPU. The
playtest's figures came from software GL on 4 CPUs.
- If Portfolio still takes more than 1 s at Year 10, do 5.1.
- If a month through the worker still costs more than 2× a month on the
  page thread, do 5.2.

Write the figures into `OPTIMIZATION_HANDOFF.md`.

### 5.1 F1: Portfolio open time

- **Suspects, in order.**
  1. "Show on map" or the book layer repaints the 3D city behind the
     modal.
  2. The sparklines force a layout per row.
  3. The type bar.
- **Method.** Profile with the map off and on. Fix whichever one owns the
  native time.
- **Done when.** Portfolio opens in under 300 ms at Year 25, measured.

### 5.2 F2: month time and a cue while it runs

- **The cue** ships either way. A thin progress line runs in the date block
  while the worker works, and the Advance button reads "Working…". **Size
  S.**
- **The cause** is fixed only if 5.0 confirms it. If the worker loses CPU
  to the map, pause the map's render loop while a month runs (the loop is
  already paused under Play). **Size M.**

---

## Phase 6: polish

These are grouped into five PRs by file.

### 6.1 Ratios and colour (`PortfolioPage.tsx`, `DebtPage.tsx`, `file/Sale.tsx`, `file/PropertyFile.tsx`, `file.css`)

- **B3.**
  - With NOI ≤ 0, show "no income".
  - Above 10×, show ">10×".
  - A negative going-in yield reads "no income: priced on lease-up".
- **F5.** Remove red from:
  - CF/yr when the firm has no deeds;
  - "Return so far" in the first year;
  - the bars of the value bridge (use ink, with teal and gold for the
    sign);
  - "List it".

  Then audit `UI_IMPROVEMENTS_PLAN.md` §4 again on a month-6 save.

### 6.2 Occupancy and empty states (`LeasingPage.tsx`, `file/Buy.tsx`)

- **B2.** The remnant counts in the denominator: "92% · 939 sf remnant,
  lets only to a neighbour".
- **P4.**
  - Hide "Against what you own" when you own nothing.
  - "The space to let" reads "None", or the space below the smallest
    lettable suite.
  - Fix the plurals ("1 lease disclosed").

### 6.3 Navigation (`TopBar.tsx` rail, `PortfolioPage.tsx`, `file/PropertyFile.tsx`)

- **F6.** A Portfolio row opens the property file. The map card stays for
  clicks on the map.
- **P1.** The rail lights the page the file was opened from.
- **P2.** A file that changes deed (buy file to owned file) opens scrolled
  to the top.

### 6.4 Words (`file/Buy.tsx`, `MiscPages.tsx`, `GameSetup.tsx`, the letter modal, the bridge labels)

- **P3.** Bridge labels wrap to two lines and are not cut off. The full
  text goes in the hover.
- **P5.** One name for each use (with 1.7).
- **P6.** A lot's card reads "Location 52", not "Building".
- **P7.** The zoning card and the studio quote floors from one function.
- **P8.** The Primer says "City page", and its worked example uses a
  typical building in this town.
- **P12.** An offer in the seller's last month says "the listing ends this
  month; if they don't take it, it leaves the market".
- **P13.** "Deferred if cash short" shows only when cash is short.

### 6.5 Setup and the shipped file (`GameSetup.tsx`, `citygen`, `playable/`)

- **P9.** Either the setup seed seeds the game (`game.seed`), so the same
  seed replays the same market, or the setup says "the seed draws the
  town; the market is new each game". **Recommended:** carry the seed
  through. A reproducible game is what a playtest and a bug report need.
  Check `pnpm rng-audit` and RNG discipline before choosing.
- **P10.** The lot count is one figure everywhere: the size chip, the
  preview and the generated town.
- **P11.** Rebuilding `playable/` writes `VERSION.txt` from the git
  commit.

---

## Decisions needed from the owner

1. **2.3**: decided (owner, 2026-12-12): the player's ask stays at the market's
   asking; the lever is the only deviation. Landed; see Phase 2 results.
2. **3.4**: decided (owner, 2026-12-12): "every LOI is a pop up card and stops the
   game unless you're on autoleasing". Every letter the owner answers takes the
   screen (the letters setting is gone, and the cards-off switch no longer hides
   letters) and stops Year / Skip / Play the month it arrives (`stopRule`; it used
   to stop only on the letter's last month). A held second Space is dropped when a
   letter lands. Auto-lease buildings answer their own letters, save a major lease
   they refer up. Checked in `test/quiet-clock.mjs` and in the browser.
3. **1.8(b)**: decided (owner deferred to the recommendation): rank against all
   owners. Landed.
4. **6.5 P9**: decided (owner deferred to the recommendation): the setup note says
   the market is new each game. Carrying the seed into the economy would undo
   the October 2026 decision that the economy is random every game (`startRun`).

## Done when

- `tools/one-answer.mjs` reports every pair as agreeing or labelled.
- Replaying the playtest's two sessions produces none of its findings.
- The top 5 are gone on a fresh save:
  - every ask gap is shown;
  - Value holds at cost until the January after a purchase;
  - the cash-to-close bar matches the button;
  - departures and cures are on the record;
  - no second figure appears without its basis.
- Portfolio opens in under 300 ms at Year 25 on real hardware.
- `PLAYTEST_UI.md` gets a "Fixed" column with the PR number for each
  finding.
