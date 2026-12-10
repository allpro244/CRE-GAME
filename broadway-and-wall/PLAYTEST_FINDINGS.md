# Playtest findings — 2026-12-09

Six play styles, headless and in the browser, against `origin/main` at
`3f590f0` (merge of #1089). Ranked by severity. Fixed findings name their PR;
open ones are proposals, not built.

## How it was played

- **Headless**: `tools/playstyles.mjs` (new, in this commit). Six bots —
  `landlord` (buy stabilised, hold, lease), `flipper` (buy, renovate, sell),
  `developer` (buy land, build, lease up), `leverage` (max debt, refinance),
  `passive` (start the game and do nothing), `adversarial` (absurd inputs,
  walk-aways, churn). Each ran 20 game years on seeds 7919 and 550991 (some
  also 12007), $2.5M start. Every player action is wrapped in `act()`, which
  reconciles cash against the books across that one action and reads net worth
  either side of it; the month tick is reconciled separately; the engine's own
  `checkInvariants` runs every quarter; cash, rent indices, cap rates, vacancy,
  listings, loans and occupancy are scanned every month; each game year is timed.
  Run: `pnpm engine && STYLE=landlord SEED=7919 YRS=20 node tools/playstyles.mjs`.
  Note: `CITY=` does **not** vary the city (only `CITY_SEEDS=1`/`BW_SEED` do),
  so every headless run here is the same 1,473-parcel city.
- **Also used**: `tools/mdga/plan-vs-delivered.mjs`, `tools/deepplay.mjs`,
  `pnpm conserve` (after every money change), small probes for land
  clearing prices and firm populations.
- **Browser**: Playwright against `pnpm dev`, swiftshader WebGL. Started new
  games, toured all 18 rail pages at year 0, year 2 and after buying, bought a
  building (negotiate → Commit tab), bought land, opened the build studio,
  advanced months, timed start and month speed, three city screenshots.
  Not attempted in the browser: refinancing and selling through the UI (done
  headless only).

## Outcomes, for context (20 years, same city)

| style | seed 7919 NW× | seed 550991 NW× | notes |
|---|---|---|---|
| passive | 1.77 | 1.15 | cash only; deposit rate |
| landlord | 3.98 | 3.27 | best style |
| developer | 1.96 | 2.08 | see finding 1 — part of it is valuation |
| flipper | 1.32 | 0.97 | renovation mostly refused: "Too much of the building is leased" |
| leverage | 0.34 | 0.11 | 1 and 3 game overs; ~40 walk-aways forfeiting $3.4M / $4.6M in deposits (bot's recklessness, deposits forfeit by design) |
| adversarial | 1.19 | 1.01 | absurd inputs all refused or harmless |

**No action in any style leaked a dollar or raised net worth by more than its
cost** (per-action reconciliation, ~tens of thousands of actions). Browser:
**no console errors and no NaN/undefined text** on any of the 18 pages, at any
point visited.

---

## FIXED (all merged to main 2026-12-10)

### F1. Month-0 history point is stale — land index and office cap read wrong for 10 years · **HIGH** · PR #1090 (merged)
- **What**: `econ.history[0]` is recorded by `newGame` *before*
  `settleOpeningRates` runs, so the opening point holds pre-survey values.
- **Evidence**: landIdx at history[0] 2.29 / 2.33 / 2.28 vs 0.91 / 0.44 / 0.46
  at month 1 (seeds 7919 / 550991 / 12007); capOffice 8.5 vs 7.11 / 10.13. The
  City → Land page said "−80% nominal since Jan 2000" at month 1.
  `landRiskRead` (debt.ts ~1040–1060) reads `h[0]` for its look-back, so lender
  land-risk was wrong from month 36 to ~131.
- **Cause**: `sim.ts` newGame records history then settles rates.
- **Fix**: `restampOpeningHistory(s.econ)` (market.ts) re-records the single
  month-0 point after `settleOpeningRates`. tsc, fresh, rng-discipline,
  playable-fresh/-loads, rng-audit, mechanism `--check`, old-readers pass;
  `pnpm conserve` 720 months, none out of balance.

### F2. Engine `loi` invariant fires in normal play — dead lease letters · **HIGH** · PR #1093 (merged)
- **What**: when a space signs away (to another letter, a renewal, an
  expansion), other letters of intent for that space stayed live until the
  month tick; signing one of them was refused "lost the space". The tick's
  own withdrawal also used the full minimum-lettable floor for *expansions*,
  so small expansion letters outlived their space.
- **Repro**: `STYLE=landlord SEED=550991` invariant `loi` at m187;
  seed 7919 m172 and m220; `STYLE=flipper SEED=550991` m19.
- **Cause**: leasing.ts — withdrawal only in the tick; floor ignored `l.kind`.
- **Fix**: `withdrawDeadLetters(s, parcels, q, onlyBbl?)`, called by the tick
  and immediately after a letter is accepted or a counter is taken; floor is
  `min(l.sf, minLettableSf)` for expansions. New `test/dead-letters.mjs`
  (fails 2/2 on main, passes with the fix). Conserve green.

### F3. Unsolicited portfolio approach locks the portfolio desk and single-building sales · **MEDIUM-HIGH** · PR #1094 (merged)
- **What**: an unsolicited approach whose bid lapsed kept `s.portfolioSale`
  for the whole `RUN_M` (9 months) marketing window it never had, kept
  inviting further indications, and `listForSale` refused every building in it
  with "you have listed it as part of a portfolio" — which the player had not.
- **Repro**: `STYLE=flipper SEED=550991 YRS=20` — 401 refusals in 20 years;
  approach cleared at +10 months vs bid lapse at +4.
- **Cause**: portfolio.ts `tickPortfolio` treated unsolicited approaches like
  listed campaigns; actions.ts refusal text.
- **Fix**: lapse ends the approach (news line "…lapsed. Portfolio desk free.");
  refusal names the bidder and says to answer or decline the approach. New
  `test/unsolicited-portfolio.mjs` (fails 2/2 on main, passes). Conserve green.
  Note: the change in draw count re-rolls worlds after the first approach.

### F4. Property card shows two different $/sf for the same value · **LOW-MEDIUM (UI)** · PR #1091 (merged)
- **What**: header "/sf value" divided by rentable area; the card's own
  Value/sf tile divides by gross. $119/sf vs $96/sf on the same building
  (ratio 1.23).
- **Cause**: `src/ui/panels/ParcelDesk.tsx` ~201.
- **Fix**: header uses gross area; tooltip gives both. Verified in browser
  ($38 = $38).

### F5. "Coupon 0.00%" on an all-cash close · **LOW (UI)** · PR #1092 (merged)
- **Cause**: `src/ui/panels/AcquireDesk.tsx` ~1518 rendered the row
  regardless of principal. **Fix**: only when `principal > 0`. Verified in browser.

---

## FOUND LATER, FIXED AND MERGED (O1, O5–O9) — AND STILL OPEN (O2–O4)

### O1. Newly delivered offices stay empty while marked near full: their ask runs away from the market · **HIGH** · FIXED, PRs #1102 (asking rent) and #1103 (auto-lease wait)
- **What**: a building the player develops is marked well above cost and
  often above its own plan value while almost empty.
- **Evidence** (`node tools/mdga/plan-vs-delivered.mjs`, seed 7919):
  office 12 fl delivered m24 at 13% occupancy valued $40.72M vs plan value
  $33.03M; office 8 fl m264 2.25× basis at 14% occupancy; across offices
  delivered value 1.13–2.25× basis at 0–15% occupancy. 36 months later NOI is
  0.04–0.45× plan while value is still 1.1–1.3× plan at 19–62% occupancy
  (auto-lease on). Multifamily the other way: 0.59–0.80× plan value at 95%
  occupancy. `MDGA_PLAN.md` F6 recorded MF 0.84–1.87× and offices leased
  82–99% — this is a regression since. Developer bot, same seed: 5 fl office
  cost $1.18M → $2.47M at delivery, never reached 85% leased; mixed 7 fl
  $3.22M → $4.88M, net worth +$2.5M in one year with no income behind it.
- **Root cause, measured 2026-12-10** (seed 7919, 12-floor office started m24,
  delivered m46, 47,784 sf rentable, auto-lease on; probe in the session
  scratchpad, `o1.mjs` / `o1d.mjs`): the valuation is not the broken part. The
  appraisal (`leaseUpMark` → `leaseUpMarkAt`, value.ts ~5728/5852) deducts the
  income lost at the market's fair-share clock (`leaseUpMonthsOf`, 15–21 months
  here) and the street's `assetValue` gives the same number ($41.2M vs $40.7M),
  so value has one answer. **The building does not get fair share because its
  own asking rent runs away from the market while it sits empty:**

  | months after delivery | 0 | 1 | 2 | 4 | 6 | 8 |
  |---|---|---|---|---|---|---|
  | its posted effective ÷ its market rent | 1.00 | 1.20 | 1.25 | 1.33 | 1.36 | 1.37 |
  | the street's books with space to let (median) | 1.08 | 1.10 | 1.13 | 1.12 | 1.19 | 1.14 |
  | tours it drew (cumulative) | 0 | 0 | 0 | 0 | 0 | 2 |

  Fair share of the town's lettings (~6,500 sf/month, its ~42K of ~160K vacant
  feet) is ~1,700–2,300 sf a month; it let 8,848 sf in its first year and was
  45% let after three. Two rules stack (`streetRolls.ts` ~2030–2060,
  `tenantMarket.ts reviewAsk` 406–476):
  1. Space coming back to market is listed at the street's asking ratio
     (2026-12-08 change), here +20% in the first month.
  2. While a book's own space has been dark for less than the market's months to
     let, `reviewAsk` applies the month-dark trade (`darkCostStep`:
     ln(best months ÷ market months) ÷ ε), which is positive whenever the town
     lets faster than the 24-month optimum, so an empty building with no tours
     raises its ask every month (~+2%/month here) on the market's evidence and
     ignores its own. Street books rarely show this because their space is dark
     for ~2 months; a whole new building is dark for 15+.
- **Fixed (owner approved 2026-12-10), two PRs, both merged:**
  - **#1102** `darkCostStep` now reads the book's own months to let at its
    own post (`postMonthsToLet`, through the tenant's choice rule, so
    d ln M / d ln post = ε) floored by its own months dark. A book over the
    going rent, or dark past the best months, cuts. Paired 15-year runs on
    four seeds: posted p90 ÷ market 1.32–1.48 → 1.18–1.31, office vacancy
    lower in 9 of 12 five-year windows, office rent index −14% to +5% by seed,
    other classes within ±6%. `test/dark-ask.mjs`.
  - **#1103** the auto-lease desk's wait (`autoWaitMonths`) counted each
    letter as the whole empty space letting, so a 48K sf building drawing
    2K sf letters read a 4–9 month wait and passed letters above the market.
    A letter now counts as its share of the empty feet. No effect without a
    player (paired runs identical). `test/auto-wait.mjs`.
  - The building above: 17% → **59% let at two years** with both.
  - **Still open:** on seed 12007 some new offices are 14–30% let at two years
    while marked ~1.45× basis. Re-run `tools/mdga/plan-vs-delivered.mjs` on
    main to see what remains. Multifamily (0.59–0.80× plan value at 95% let)
    is a separate question: the plans overstate flats.

### O2. Private land listed at ~40% of appraisal — a buy-and-remark pump · **HIGH**, root cause not pinned
- **What**: the engine's own `listing` invariant fires on land: "asking 0.09M
  against 0.22M appraisal — 57% under" (`STYLE=leverage SEED=7919`, m28,
  lot 1002470004, 20 South State St, a car park, 5,414 sf; also m61 "0.47M vs
  0.81M — 42% under").
- **Pump, reproduced**: buying it at ask with injected cash (agreed at once,
  closes cash) is marked $93.8K until m35, then $230.0K at m37 — +$136K on
  $94K, plus a ~21% cash yield from the car park meanwhile.
- **Clue**: the lot's `landValue` jumped +65% in one month (131,264 → 216,360)
  while the land index moved +1.7% (1.401 → 1.425); the listing's ask/reserve
  ($92K) matches the *previous* value's neighbourhood, i.e. the listing was
  priced from a stale or different land value. Ruled out: the main landSales
  put path (would price ~$236K), `holderAsk` and the tape-review reserve
  rewrite (buildings only). In passive worlds 87 new private land listings
  were all ≥1.00× conveyed value, so it needs the player/rival activity of a
  busy world to appear. The refresh floor (`ASK_FLOOR` 0.70, sim.ts:484–535)
  only lifts listings that already exist.
- **Proposal**: find which writer creates a land listing without the
  `ASK_FLOOR`/value read (log the call stack when a listing appears with
  ask < 0.7× appraisal); price it from the same `landValue` the appraisal uses.

### O3. Land clearing prices scatter 87%–376% of appraisal · **MEDIUM**
- **Evidence**: seed 7919, warm 4 years, each parcel marketed properly at
  appraisal: land bids 0.87–3.76× appraisal (a $783K lot drew $2.94M; a lot
  paid $873K appraised $2.52M a year later). Buildings, same probe: 0.79–1.38×,
  mostly 0.88–1.12×.
- **Reading**: the land appraisal is not learning from what land clears at
  (fake #2, "a label not a price") — consistent with O2. Proposal: let the
  land appraisal read residual and comparable land trades the way building
  appraisals read the tape.

### O2/O3 follow-up: why land jumps (2026-12-10, measured on main da6e26b)
- **Size.** Seed 7919, months 4–36, no player: 11.6% of lot-months moved more
  than 25% beyond the land index. The monthly move was p50 ×1.045, p90 ×1.25
  and p99 ×2.50. Other seeds: 22 6.5%, 550991 4.5%, 12007 0.85%.
- **The cheap listing (O2) no longer reproduces.** New land listings on four
  seeds have ask/value p10 1.00 and median 1.00–1.13. The minimum, 0.70, is
  the `ASK_FLOOR` distress sale, which is by design. The remaining fault is
  the value moving, not the listing reading a stale one.
- **Fixed, PR #1109: `planRho` flipped from 1 to 0 on one walk-away.** The
  share of filed plans a study expects to start was `started / resolved`. At
  month 21 five industrial plans walked, so 314k sf still on file stopped
  counting. The industrial forward vacancy went 14.3% → 5.7%, shed NOI rose
  11–12%, and land rose with it. The fix keeps the prior as one observation.
  - On the same world, the largest monthly move in forward vacancy falls from
    8.5 to 3.8 points; otherwise the change is neutral.
  - Paired runs on diverging worlds: large moves 11.6 → 6.6% (seed 7919),
    6.5 → 5.1% (22), 4.5 → 3.7% (550991) and 0.85 → 2.2% (12007).
- **What is left is leverage on noisy monthly inputs, so these are
  proposals.** Where land is a thin slice of finished value, a 1% move in an
  input moves land 10–15%. Lot 1000980003: v 1914, k 1786, so land is 7% of
  value. The inputs that move it:
  1. **The cap index** (propmarket.ts `tickCapRead`, a filtered index re-fit
     monthly with process noise `gridQ/12`) moves 20–55 bp in a month: office
     +33 bp at m10, retail +55 bp at m30, flats ±20–30 bp. Real cap surveys
     move about 10–25 bp a quarter. Check whether `CAP_Q0` and the monthly
     re-fit of the grid slopes (`fits[k] = gridBeta`) are sized from evidence.
  2. **Build quotes**: the 8-floor office cost moved 214 → 249 $/sf over five
     months, at up to +6% in a month.
  3. **Concessions**: the office effective/face ratio went 0.942 → 0.974 in a
     month, and the residual reads it directly.
  4. **The forward-vacancy demand trend** (`classDrvTrend` × 30 months ×
     occupied): flats swung from +0.78‰ to −1.29‰ a month within a year, which
     is ±3–4 points of forward vacancy.
  5. **The comps term is `landComps.r × income`.** It inherits the residual's
     swings instead of anchoring them; a real comparable is a trade $/sf.
     This was a deliberate 2026-12-08 change (comps.ts), so it is the owner's
     call.
- **Not a fault: switching between schemes.** Near-tied 4- and 8-floor
  schemes swap, but the max over them is continuous; the jump is in the
  inputs above.

### O2/O3 follow-up 2: should land comparables be $/sf adjusted for slow lot features? (measured: no)
- **Question.** Should comparables be price per foot adjusted for slow lot
  features, instead of the current sale price ÷ income estimate?
- **Measured.** Four seeds, 10 years, 131–224 non-distress land sales each.
  Within-year regression of log sale $/sf of land on:
  - location demand + lot size: R² 0.43–0.57;
  - plus buildable floor area and permitted uses: R² 0.43–0.58;
  - the lot's income approach at closing, alone: R² 0.77–0.88, elasticity
    0.98–1.01;
  - all of them together: R² 0.80–0.89 (the features add ≤0.03).
- **The prices are not an echo of the appraisal.** On seeds 7919 and 22, most
  sales are marketed rounds with bidders pricing their own residuals. Price ÷
  income at closing: p10 0.60–0.64, median 0.96–0.98, p90 1.23–1.33.
- **Conclusion.** In this town, what land sells for moves one for one with
  the residual, because the bidders price it that way. A features-only
  comparable would miss each lot's sale price by ×1.5–1.8 (residual sd
  0.40–0.59) against ×1.2–1.45 now. Its steadiness would come from ignoring
  what buyers pay, which is fake #3 (two answers for one price). The current
  ratio × income design is what the evidence supports. Demand for a lot
  already reaches its price through the residual (rents, vacancy, the
  absorption queue).
- **Where the fix is.** The residual's inputs, which bidders and appraisers
  both read: the cap index's 20–55 bp monthly moves, build-quote and
  concession noise, and the demand-trend term (list above). Steadying those
  steadies the prices and the appraisals together.

### O4. Later years run slower · **LOW** (re-measured: mostly my machine load, not the game)
- **First reading** (playtest, 2–6 jobs sharing 4 cores): 13.5 s per game year
  early, 45–60 s in years 15–20.
- **Re-measured on an idle machine** (2026-12-10, `node tools/perf-engine.mjs
  --years 20`, seed 550991): the engine runs 970 ms a month in year 1 and
  1,100–1,430 ms in years 15–20, about +35% over twenty years while the firm
  list grows from 37 to 108 entries (55 live). That matches
  `OPTIMIZATION_HANDOFF.md`, which also measured that pruning failed firms and
  the state copy cost almost nothing. The large slowdown I first saw was CPU
  contention between my own runs. Browser: start to playable ~6 s; 1.06–1.41 s
  per month advanced (≈13–17 s a game year) at year 1–2.
- **No fix built.** What is left is the modest engine growth and the
  browser-side growth the handoff tracks; the owner's own machine is the open
  measurement there.

### O5. Evergreen firms that bid forever and never buy never wind up · **LOW-MEDIUM** · FIXED, PR #1100
- **Evidence** (seed 7919, year 10): Brannock Property Co. $25.8M cash,
  empty 95 months, 0 deals; Underhill $14.5M empty 100 months; Pemberly $11.4M
  empty 75 months.
- **Cause**: `vehicleOver` (rivals.ts:3310–3320) resets the evergreen wind-up
  clock on any bid in the last `SITE_REVIEW_M`, so a firm whose bids never win
  is immortal. Real LPs redeem from a manager who does not deploy for years.
- **Proposal**: the clock reads deals (or capital deployed), not bids; or LP
  redemption pressure grows with undeployed months.

### O6. Pension funds and insurers miss tiny payments at month 4 · **LOW** · FIXED, PR #1101 (loan fee and sale costs paid from an emptied account; 133 → 7 firm-months below zero)
- **Evidence**: seed 7919 m4, 8 of 37 rivals had negative cash: Garrison Mutual
  Life −$385, Alden Pension −$641, Ovington −$1,277, Kingsbridge −$4,321,
  Marlowe −$706, Tallow Lane −$12,558, Beckwith −$12,700, Garrity −$43,732.
  A missed payment starts the arrears clock by design (rivals.ts ~7425) and is
  shown on the Players page — the mechanism is fine; the question is why an
  insurer has no cash buffer or line room for a $385 payment. Proposal: give
  institutional balance sheets a liquidity reserve sized from their mandate.

### O7. UI: you can agree a price you cannot close · **LOW (UI)** · FIXED, PR #1097
- Negotiate checks only the deposit; the Commit tab then shows close disabled
  when equity exceeds cash, and walking away forfeits the deposit. Correct by
  design but a trap: proposal — show "you would need $X more to close" on the
  negotiate step before agreeing.

### O8. UI: land file shows two values without saying which counts · **LOW (UI)** · FIXED, PR #1098 (two measures, now labelled; Value is the one in net worth)
- Land file shows "Value $2.03M" and "Land value $1.16M" (car-park income
  capitalised vs residual land). Proposal: label which one net worth uses.

### O9. Looks: max zoom puts the camera inside building geometry · **LOW** · FIXED, PR #1099
- Zooming in 11 wheel steps from the default view ends with the camera
  through a block, showing a flat clipped face. Mid zoom looks clean: no
  z-fighting, floating geometry or clipping seen; parks, streets and
  labels draw correctly. Buildings at mid zoom are plain grey boxes, which
  reads as repetitive. Proposal: clamp zoom/pitch so the near plane cannot
  cross a roof, or collide the camera with building height.

### Not bugs (checked)
- "Land sells at 20–30% of appraisal" was a bot accepting early-round bids;
  a full marketed campaign clears buildings at 88–112% of appraisal.
- Rival "proliferation" to 196 is the array including failed firms; at
  year 10, 70 live firms, 22 of them empty (15 builders).
- Negotiating at $1 is treated as a normal low opening offer and refused.
- Deposit forfeiture on walk-away is by design (acquire.ts ~920–940).
- Flipper refusals "Too much of the building is leased" are a real
  constraint (you cannot gut occupied floors).
