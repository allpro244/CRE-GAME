# Handoff — rents by asset class collapse in unrealistic ways

**Owner, 2026-12-02:** *"I noticed that some rents for asset classes drop
drastically in unrealistic ways. Can you do 5 50-year runs, track each asset
class's rent and vacancy, and figure out what's going on?"*

Read `CLAUDE.md` first. Realism outranks everything, and no number may be
tuned to make a chart look right. The job is to **find the mechanism** that
makes a rent fall, then decide whether that fall is real or a fault. Fix it
only if it is a fault, and fix it upstream.

## The case in hand

The owner played one game to about year 22 in a large city (~370,000 people).
Their screenshot of the apartment market showed:

| | Value |
|---|---|
| Asking rent | about $6/sf |
| Effective rent | about $2/sf |
| Cap rate | 2.05% |
| Vacancy | 10.4% |
| Leases coming due | 53 buildings, 1.1M sf |
| Retail vacancy | 25% |

**Their save is lost.** In two smaller towns over 22 years, I (the previous
agent) did not reproduce it: apartment rents ended 2.1–2.4× the opening
rent, with vacancy near 5%.

Three things in that screenshot are suspicious on their face:
- **Effective rent at a third of asking.** Concessions that large do not
  happen in life outside a crisis. Suspects: free months now sit outside the
  term (PR #902), the renewal free-rent share, and TI amortized into effective
  rent.
- **A 2% cap rate next to collapsing rents.** Prices did not follow income
  down, or the cap is computed on a different rent than the one shown.
- **Retail at 25% vacancy**, at the same time.

## The task

1. **Five 50-year runs, nobody playing.**
   - Use five different seeds.
   - Use at least one LARGE city if a generator setting gives one. The owner's
     city was big, and the small test town may never reach the state that
     breaks.
   - Use `loadCity` in `test/city.mjs` and check whether it takes a size or
     city index. A city near 370k people is the target.
   - Resurrect on game over: `if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }`.
   - A run with no player is ~600 months at ~1 s a month, so ~10 min each.
     Run them in parallel in the background.
2. **Record monthly, for each class** (office, retail, multifamily,
   industrial):
   - The rent index: `g.econ.rentIdx[k]`.
   - City vacancy: `g.econ.cityVac[k]`.
   - Cap rate: `g.econ.capRate[k]`.
   - Stock: `g.econ.stock[k]`.
   - The policy rate and economic phase: `g.econ.indexRate`, `g.econ.phase`.
   - Employment: `g.econ.employIdx`.
   - **The rents actually signed:** asking, net effective, free months and TI
     on new leases and renewals that month. Read them from the lease and comp
     records (`g.comps`; the `autoSign`/lease news in `leasing.ts`;
     `streetRolls.ts` for street renewals).
   - The index and the signed rents can disagree. If they do, that is a
     finding in itself.
   - `test/stats.mjs` already reads most of these, so copy its loop.
3. **Find every drop.**
   - A drop is a fall of more than 25% in a class's real rent within 3 years,
     or effective rent under half of asking.
   - For each drop, write down what happened in the 24 months before it:
     - stock delivered;
     - jobs and employment;
     - rate moves;
     - foreclosures and short sales;
     - which firms were cutting rents;
     - concession sizes.
4. **Trace the cause to the code.**
   - Rents are set and moved in `src/engine/tenantMarket.ts` (`leaseShape`,
     `reviewAskByPatience`), `leasing.ts` (letters, counters, `rentForNE`),
     `streetRolls.ts` (street renewals) and `value.ts` (`marketRentPsfYr`).
   - Demand is in `households.ts` (apartments: renters vs owners, `own`,
     `ownTaste`, move rates) and the employment model.
   - Supply is `dev.ts` (builders) and `rivals.ts`.
   - Classify each drop:
     - **Real.** A supply glut or a demand shock that the agents produced
       honestly. Not a bug: say so with the numbers.
     - **Mechanism fault.** Example: a feedback loop where a lower asking rent
       lowers the comps, which lowers the next ask, with no floor from
       holding costs or owners' reservation rents.
     - **Bookkeeping fault.** Example: effective rent computed wrongly, the
       free months counted twice, or the index and the signed rents diverging.
5. **Write up findings** in this file under a new "Findings" heading, then fix
   each real fault in its own small PR. Re-run the five seeds after each fix
   and show before and after.

## Leads I would check first

- **Effective vs asking.**
  - Free rent now sits outside the term (PR #902): a 5-year lease with 5 free
    months is 65 months. Check that net effective divides by the right number
    of months and does not count the free months twice.
  - Check renewal concessions (`renewalRefreshShare`) on top of that.
- **Apartment demand.**
  - Ownership vs renting (`households.ts`, OWN_RHO = 0.8, MOVE_OWN_M /
    MOVE_RENT_M) changed recently.
  - If households drift into owning over decades, rental demand falls while
    the stock is still there.
  - Track the renter share over the 50 years.
- **Comps feedback.** Listings now carry `compsPackage`
  (`reviewAskByPatience`, version F). Asks follow the comps, so check whether
  asks can follow the comps down with nothing stopping them.
- **Opening rents.** I checked whether the city starts above market and found
  it did not, but only for year one. Re-check it on a large city.
- **Builders keep delivering into a glut.** Check whether developers
  underwrite on today's rent or on a stale one.

## Rules

- Start from the latest `origin/main`:
  `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0.
  Then run `pnpm engine` before any probe.
- No tuning:
  - Never add a floor, cap or multiplier to hold rents up.
  - If a floor exists in life (an owner will not lease below operating cost
    plus the vacancy carry), model that owner's decision.
- Put the probe in `tools/` (e.g. `tools/rent-collapse.mjs`) so it can be
  re-run. Print one compact table per class per seed: year, rent, vacancy,
  cap, stock, signed NER/asking.
- Land small PRs to main. Run `node test/conserve.mjs` on anything that moves
  money, and `node test/realism.mjs`.
- After each landed fix, rebuild the playable (`pnpm -s package:playable`) and
  send the owner `playable/broadway-and-wall.html`. Talk plainly and briefly.

## Findings (2026-12-02)

Probe: `tools/rent-collapse.mjs` (`run <runIndex> <size> [months]`, then
`report`). Five 50-year runs, nobody playing, a different town each
(`CITY_SEEDS=1`), resurrected on game over. Monthly per class: asking and
effective index, vacancy, cap, stock, the rents signed that month (new and
renewal apart), rate, phase, employment, island demand (`islandWant`),
renters; the later runs add the mainland rent, the island renters' income
ratio and the cap read's evidence.

| run | size | people (yr 1 → 50) |
|---|---|---|
| city-4 | City | 85k → 97k |
| metro-0 | Metropolis | 266k → 283k |
| metro-1 | Metropolis | 194k → 278k |
| metro-2 | Metropolis | 191k → 222k |
| giant-3 | Great City | 336k → 370k (370k at year 20, the owner's town) |

The owner's exact screen (apartments asking ~$6, cap 2.05%, retail 25%
vacant at year 22) did not reappear, but every piece of it did, and the
pieces have one cause between them (finding 2).

### 1. "Effective rent at a third of asking" is mostly operating cost — display

The Economy page's apartment "Effective (landlord's net)" is the effective
rent **less the operating cost and tax the landlord pays** (`netEquivalentRent`).
Flats are gross leases, so with no concession at all a $25 asking rent shows
~$14 there (~$9 of opex and tax). At $6 asking, ~$4 of opex leaves ~$2: the
owner's screen. The effective rent itself (asking less free rent and fit-out)
sat at 0.88-0.99 of asking in every run, every class, every year; no month
anywhere had effective under half of asking. Not a bug, but the label reads as
"effective rent" and is not; worth a clearer caption.

### 2. The cap read lost its anchor to income (PR #888, 2026-12-01) — mechanism fault, the big one

Every trade's cap print is `(cap + tau) x mv / price - tau` (propmarket.ts
`impliedCap`). Since #888 `mv` is `marketAppraisal` = the raw appraisal x
`marketAdj`, the median of (price / raw appraisal) over the last year. So a
print reads `cap x (median price/raw) / (this deal's price/raw)`: how a deal
compares with the other deals, never what it paid for the income. Every cap
is a fixed point, and the class cap wanders:

- metro-2, years 31-33: policy rate 6-7.5%, flats' cap **1.6%**, sheds'
  **1.07%**, shops' 2.0%. Five years later the flats' cap is 8.8% at a 5% rate.
- metro-1: flats' cap 1.3-2.4% for years 40-49 (rate 2.7-4.6%).
- metro-0: sheds' cap 1.6-2.3% for years 33-39 (rate ~4%).
- Cap range across a run: 1.07% to 13.4%.

(Since 2026-12-31 the mainland's builders no longer read the flats' cap: FORMULA_LEDGER.md row 30.)
And the cap feeds supply. The mainland's builders value a home at
`rent / flats' cap` (households.ts `tickMainland`) and start homes on
(value / cost)^elasticity; the island's builders pencil off the class caps
too. In metro-2 the flats' cap fell to 1.6% at years 31-32; then:

| | yr 31.75 | yr 33.0 | yr 33.5 | yr 34.25 | yr 37.5 |
|---|---|---|---|---|---|
| island households wanting a flat | 21,131 | 16,382 | 18,175 | 22,133 | 23,235 |
| flats vacancy | 5.6% | 13.3% | 14.1% | 5.8% | 5.1% |
| flats asking | $54.0 | $42.7 | $34.4 | $34.1 | $56.6 |
| flats' island stock (Msf) | 18.65 | 18.73 | 18.81 | 18.82 | 19.20 |

Real apartment rent fell **39% in under three years**, with island stock up
1%, employment flat, unemployment falling and wages rising: demand left for
the mainland, then came back, and the rent took four years to recover. That
is the owner's picture: a collapsing apartment rent, high vacancy and a ~2%
cap at the same time. Fix (PR): read the print's yield off the raw (income)
appraisal, as before #888; `marketAdj` stays on the appraisal itself.

### 3. Free months sit outside the term, the arithmetic still inside — bookkeeping fault

PR #902 made a lease term + free months long with the whole term paid, so a
face nets `face x term / (term + free)`. Every effective-rent formula
(`leaseShape`, the comps in `recordLease`'s callers, `netEffectivePsf`,
`loiMandateScore`) still read `face x (1 - free / term)`. The landlord netted
more than the deal it priced (a 15% package netted 87% not 85%) and the comps
recorded less than was signed. Small (0.2-2% of rent) but wrong. Fix (PR):
one `paidShare(term, free)` in tenantMarket.ts, every reader on it.

### 4. The year-one apartment flush in big towns — mechanism fault, open

In every large town apartment rent falls 15-26% in the first 12-15 months
with no new supply and steady population, then holds there:

| run | island renters' income / town median (`renterInc`) | year-1 flats rent |
|---|---|---|
| city-4 | 0.99 | -4% |
| metro-2 | 1.06 | -2% |
| metro-0 | 1.13 | -20% |
| metro-1 | 1.16 | -16% |
| giant-3 | 1.25 | -26% |

The opening's island rent is struck from the builders' cost (market.ts, the
opening q solve) before any household exists; the island renters' incomes
are then solved so their median burden is 30% of that rent
(households.ts `seedHouseholdRegister`), while the region's households are
drawn round the town's wage-based median, owners taking the top. Island
renters move out at ~44% a year; their replacements must pass the
landlord's screen (rent <= half of pay). Measured on metro-0, months 2-4:
86% of the households touring island flats were capped by the screen, not
by taste (median screen budget ~$1,000 a month against a median flat at
~$1,650); ~300 a month could sign at the ask against ~480 moving out, so
vacancy rose ~1.4 points a month until the asks came down. A drifting
taste for the island (the OWN_RHO treatment) was tried and changed nothing
(month 13: vacancy 10.4% vs 10.9%), because the screen binds, not taste.
The fix belongs in the opening: strike the flats' opening rent where the
region's renters clear the island's turnover, or draw the region's renter
incomes to the island's. Not done yet.

### 5. Office booms and busts, and office real rent falls over 50 years — open

Every Metropolis and the Great City has an office boom-bust in years 5-8:
real rent up 20-30% from the opening at 6-7% vacancy, office stock up 12-39%
(metro-1: 4.27 → 5.94 Msf with employment *down* 4%), vacancy to 17-26%,
real rent down 25-28%. Over 50 years office real rent falls 40-60% in the
metros (metro-0 $41.8 → $16.8 in opening dollars) while office stock grows
50%+ on flat employment. Builders do count the pipeline and a demand trend
(market.ts `forwardVacancy`), so this is not blind building; the low caps of
finding 2 make building pencil and are the first suspect. Re-measure after
the cap fix before classifying.

**Checked after the cap fix (metro-2, 35 years): the office busts stay**
(real -26% to -38% within three years, four times), so they are not the cap
read. Two leads tested and rejected:
- *Asks follow the comps down (a ratchet).* New office leases sign 6-10%
  ABOVE last month's asking index on average in every run, not below; the
  gap is the index being a filtered geometric mean of the deals
  (tenantMarket.ts `filteredReadOut`, log comps) against a probe that averaged
  them by feet arithmetically, half the deals' log variance apart. No drift.
- *Flats sign under their index* (4-10%): selection, the cheaper blocks let
  first; the index is the asks by feet.
What is left is a thin market (1-6 new office leases a month in a
Metropolis, signed face scattered $20-55 round a $35-48 index) meeting
supply waves; the year-18 bust in metro-2 moved real rent -34% on vacancy
8.7 -> 11.5%. Real markets with this few deals do print like this; smoothing
it would be tuning. Still open: why office stock grows 50% over 50 years on
flat employment (re-measure on all five seeds after the cap fix).

### 6. A rate-cut apartment spike — open, probably real

city-4 years 38.9-40.3: flats asking +22% in 12 months ($58.8 → $72) as the
policy rate fell 5.6 → 4.0%, vacancy 6.4 → 5.0%, wages +3.5%; then back to
$50 as 10% more stock delivered. Island budgets are anchored to the mainland
rent (`mainRent`), not recorded in the first runs; the after-runs record it.

### Not faults

- Renewals sign above new leases early on (giant-3 flats year 1: renewals
  ~$19.7, new ~$14.5): sitting tenants were placed at the opening rent and
  pay the cost of a move to leave; it closes within ~2 years.
- Industrial real -25% (city-4 year 27.5): vacancy 2.8 → 10.6%, a demand
  dip on a 2% vacancy market; recovers.

## Results after the fixes (five seeds, before = main at e13f85b, after = both fixes)

`node tools/rent-collapse.mjs compare base fix2` (years = months both runs have):

| run | yrs | class | base: cap range | fix2: cap range | base: worst 3-yr real fall | fix2: worst 3-yr real fall | base: real rent, end/start | fix2: real rent, end/start |
|---|---|---|---|---|---|---|---|---|
| city-4 | 50 | office | 6.8-10.0% | 6.2-10.2% | -23% | -29% | 1.68 | 0.92 |
| city-4 | 50 | retail | 6.1-10.5% | 5.8-9.8% | -16% | -15% | 1.11 | 1.29 |
| city-4 | 50 | multifamily | 5.4-10.3% | 5.3-8.6% | -24% | -20% | 1.71 | 1.45 |
| city-4 | 50 | industrial | 6.7-9.0% | 5.7-9.2% | -27% | -16% | 0.93 | 1.03 |
| metro-0 | 40 | office | 5.4-9.3% | 5.8-9.0% | -35% | -46% | 0.50 | 0.44 |
| metro-0 | 40 | retail | 5.0-10.5% | 5.1-8.7% | -14% | -13% | 1.12 | 1.10 |
| metro-0 | 40 | multifamily | 4.7-11.2% | 4.9-8.1% | -29% | -37% | 0.83 | 1.02 |
| metro-0 | 40 | industrial | 1.6-10.9% | 5.0-7.9% | -16% | -17% | 1.05 | 1.13 |
| metro-1 | 43 | office | 4.6-9.7% | 4.9-7.3% | -39% | -41% | 0.51 | 0.66 |
| metro-1 | 43 | retail | 3.8-9.3% | 3.7-7.1% | -16% | -18% | 1.15 | 0.97 |
| metro-1 | 43 | multifamily | 1.5-10.5% | 3.7-6.9% | -31% | -32% | 0.81 | 1.01 |
| metro-1 | 43 | industrial | 3.6-9.4% | 3.5-7.0% | -16% | -16% | 1.04 | 1.02 |
| metro-2 | 50 | office | 4.6-10.2% | 5.7-9.8% | -33% | -38% | 0.71 | 0.65 |
| metro-2 | 50 | retail | 2.0-13.3% | 5.8-8.6% | -15% | -13% | 1.03 | 1.23 |
| metro-2 | 50 | multifamily | 1.2-11.2% | 5.3-8.7% | -38% | -24% | 0.95 | 0.83 |
| metro-2 | 50 | industrial | 1.1-14.6% | 5.7-8.4% | -23% | -17% | 1.02 | 1.00 |
| giant-3 | 26 | office | 7.2-10.9% | 7.1-9.8% | -43% | -34% | 0.75 | 0.63 |
| giant-3 | 26 | retail | 5.9-10.0% | 6.7-9.1% | -13% | -11% | 0.96 | 0.97 |
| giant-3 | 26 | multifamily | 3.8-9.4% | 6.8-8.6% | -28% | -26% | 1.10 | 1.26 |
| giant-3 | 26 | industrial | 5.9-13.6% | 6.6-9.0% | -17% | -12% | 0.99 | 1.01 |

- **Caps are anchored again.** Lowest cap anywhere 3.5% (metro-1, at a 1.4-4.6%
  policy rate), against 1.1% before; the 13-15% highs are gone too.
- **The supply-less apartment crash is gone.** metro-2 years 31-33 (real -39%
  with island stock +1%) does not happen; no apartment fall over 25% in any run
  is left without a supply wave or the opening flush behind it.
- **What remains, by class:**
  - flats: the year-one flush (finding 4, open), and gluts the builders made:
    metro-0 year 28.5 stock +21% in four years, vacancy 7 -> 17%, real -41%;
    metro-1 years 29 and 41, stock +7% and +10% as the policy rate doubled.
  - office: thin-market busts of -25% to -46% on supply waves (finding 5).
- The free-rent fix alone (`compare base fix1`, tools/out) moved nothing
  systematically: differences either way, as a 0.2-2% correction should.

## Round 2 (2026-12-02): the opening flush and office

### Finding 4, corrected: the flush is a transient, and it is fixed

The first diagnosis (the opening rent's *level* is 15-26% too high) was
wrong. Letting the town's households live before the game showed the flats'
own market finds roughly the solved rent when it is run long enough with the
firms' books kept (metro-0: $24.65 solved, $24.91 after 48 months) — and,
with the books held still as the street's history holds them, a level
6-25% under it that it then holds. What emptied the flats in year one was
households no month had touched, all deciding at once what a settled town
spreads over years. Metro-0, months 1-8, island flats:

| | month 1-2 | months 3-8 | settled |
|---|---|---|---|
| households out a month | ~530 | ~270 | ~240 |
| purchases a month | ~100 | ~30 | ~30 |
| evictions a month | 0-8 | 40-60 | ~15 |

plus one block emptied for rebuilding (222 households in month 3) and 2-5%
more flats from the opening's construction pipeline. The landlords, pricing
on their own guest cards, cut 20% into the vacancy that left.

**Fix (sim.ts `growOpeningHouseholds`):** the households live the last 24
months before the game (two of the flats' twelve-month leases): the firms set
their heads, the register follows the flats and fills the jobs, each block's
landlord prices on its own cards. The rest of the economy is held still, as
it is for the street's twelve-year history, the firms' books included —
kept, they moved the town's pay 20% in two years of a history that is meant
to stand still, and the flats' rent rode it (an oscillation, not a level).
The flats' references the opening struck at the solved rent (anchors,
expected rent, in-place real rent, the register's rent0, the cost-of-living
stamp, occupancy) are struck again at the rent the landlords found, as the
street's commercial indices already are at the end of its history.
`economy.ts` reads a month before the game (negative) into its revenue ring.

First 18 months, flats asking rent:

| town | solved -> opens at | before: month 0 -> 18 | after: month 0 -> 18 |
|---|---|---|---|
| City | $12.44 -> $11.64 | $12.44 -> $10.91 | $11.64 -> $12.81 (CPI +4%, pay +7%) |
| Metro-0 | $24.65 -> $22.06 | $24.65 -> $20.30 | $22.06 -> $24.35 |
| Great City | $20.48 -> $15.39 | $20.48 -> $15.67 | $15.39 -> $15.78 |

Cost: about 2 s more at the start of a Metropolis (the households' month is
~42 ms, the firms' heads the rest; ~87 ms a month in all).

### Finding 5: office — investigated, real, no fix

Every big town runs an office boom and bust in years 2-9, and office real
rent falls over 50 years. Traced on metro-1 (after the cap fix):

1. Rent runs up ~20% real in two years (months 36-66, $50.6 -> $61.3) at
   middling vacancy (7-11%): a thin market, 1-6 new leases a month, its index
   moved by a handful of deals.
2. Builders underwrite today's rent untrended plus each shop's own
   trend-following belief (dev.ts `momentumRead`, +/-25%), and they DO price
   the glut: their median stabilised vacancy was 19-21% at the peak (the
   market's forward vacancy, pipeline in, at their own tier). A peak rent at
   80% occupancy still pencils, so the pipeline grows (0.49 -> 0.83 Msf).
3. Deliveries land as rent turns: vacancy 24%, real rent -25% to -45%.

Each link is modelled behaviour with its source in the code; extrapolating
good years is the documented cause of real overbuilds, and the sizes are
inside real metro office busts (US national 1990-93 about -30 to -40% real;
San Francisco 2001-04 about -60%). Over 50 years occupied office grows in
step with the stock (metro-0 stock x1.53, occupied x1.51, vacancy ends where
it began): the extra office is used, not empty. Real rent falls with real
construction cost (x0.78-0.96) and, in towns that open above replacement
value, toward it (opening office q 0.77-1.88). The towns open 2-4 points
tighter than their own long-run office vacancy (the street's history forms
firms to the opening occupancy plus 3% between suites, and its firms grow),
which puts the first cycle in step across towns; the Great City opens looser
than its long run and busts anyway, so that is a synchroniser, not the
cause. Damping any of this would be tuning a behavioural constant to calm a
chart. Left as is.

Five 50-year runs, after the cap fix (fix2) against this fix (fix4), `node tools/rent-collapse.mjs compare fix2 fix4` (years = months both have):

| run | yrs | class | fix2: cap range | fix4: cap range | fix2: worst 3-yr real fall | fix4: worst 3-yr real fall | fix2: real rent, end/start | fix4: real rent, end/start |
|---|---|---|---|---|---|---|---|---|
| city-4 | 50 | office | 6.2-10.2% | 6.3-9.8% | -29% | -27% | 0.92 | 1.25 |
| city-4 | 50 | retail | 5.8-9.8% | 6.3-9.9% | -15% | -14% | 1.29 | 1.10 |
| city-4 | 50 | multifamily | 5.3-8.6% | 5.9-9.1% | -20% | -20% | 1.45 | 1.53 |
| city-4 | 50 | industrial | 5.7-9.2% | 6.4-9.8% | -16% | -17% | 1.03 | 0.90 |
| metro-0 | 49 | office | 5.8-9.0% | 5.8-8.8% | -46% | -46% | 0.60 | 0.58 |
| metro-0 | 49 | retail | 5.1-8.7% | 4.9-8.9% | -13% | -10% | 1.09 | 0.87 |
| metro-0 | 49 | multifamily | 4.9-8.1% | 4.7-8.5% | -37% | -23% | 0.89 | 0.88 |
| metro-0 | 49 | industrial | 5.0-7.9% | 4.9-8.0% | -17% | -14% | 1.17 | 1.07 |
| metro-1 | 50 | office | 4.9-7.3% | 5.4-7.2% | -41% | -30% | 0.75 | 0.74 |
| metro-1 | 50 | retail | 3.7-7.1% | 4.6-6.5% | -18% | -15% | 1.03 | 1.12 |
| metro-1 | 50 | multifamily | 3.7-6.9% | 4.5-6.7% | -32% | -23% | 1.20 | 1.28 |
| metro-1 | 50 | industrial | 3.5-7.0% | 4.0-7.2% | -16% | -17% | 1.00 | 1.07 |
| metro-2 | 46 | office | 5.7-9.8% | 5.9-9.5% | -38% | -40% | 0.64 | 0.66 |
| metro-2 | 46 | retail | 5.8-8.6% | 5.7-8.9% | -13% | -15% | 1.19 | 1.00 |
| metro-2 | 46 | multifamily | 5.3-8.7% | 5.3-9.1% | -24% | -25% | 0.82 | 0.95 |
| metro-2 | 46 | industrial | 5.7-8.4% | 5.7-9.1% | -17% | -27% | 0.87 | 0.73 |
| giant-3 | 32 | office | 7.1-9.8% | 7.5-9.4% | -34% | -40% | 0.75 | 0.81 |
| giant-3 | 32 | retail | 6.7-9.1% | 7.2-9.3% | -11% | -11% | 1.01 | 0.92 |
| giant-3 | 32 | multifamily | 6.8-8.7% | 6.8-8.7% | -26% | -15% | 1.18 | 1.66 |
| giant-3 | 32 | industrial | 6.6-9.0% | 7.1-9.3% | -12% | -20% | 1.08 | 1.09 |

No apartment fall over 25% in three years is left in any of the five runs.

## Round 3 (2026-12-02): the opening's cranes

The opening's starts were decided before the households found the flats' rent (sim.ts firstListings: seedOpeningPipeline ran before growOpeningHouseholds), so every builder underwrote the cost-solved rent: the large towns opened with 5-7% of their flats under construction and 25-45 deliveries in year one. Now decided after: 0.5-2.6% of flats, office and industrial unchanged. First three years, flats (fix4 before, fix5 after):

| town | stock growth yrs 0-3 | peak vacancy |
|---|---|---|
| City | +3.4% -> +0.1% | 8.6% -> 5.8% |
| Metro-0 | +5.5% -> +0.7% | 9.6% -> 7.8% |
| Metro-1 | +8.8% -> +1.5% | 9.0% -> 6.4% |
| Metro-2 | +5.0% -> +1.0% | 7.5% -> 7.1% |
| Great City | +3.2% -> +0.6% | 8.1% -> 7.3% |

## Round 4 (2026-12-04): the competitor rebuild's step 7

Every construction start is now a building firm's decision (COMPETITORS_REBUILD_PLAN.md section 18): firms with development teams and payrolls review sites with their own scheme and margin, commit under land contracts that are on the public record a 19-month lead before the start (PLAN_LEAD_M, sourced), and builders enter and leave on profit. The anonymous builder trade, its drawn looks and the shop habits are gone. What this round must re-measure on the five towns, before reading any rent result here as current:

- flats under construction / stock (the opening's cranes in Round 3 were measured on the old trade): median 2-5%, p90 <= ~8%;
- office booms and busts (Finding 5): plans are now public with a lag, which may flatten office cycles; report excess-vacancy years against ~40-50%, never tune a neglect factor;
- industrial undersupply (median vacancy 1.4-1.8%) no worse with the 19-month lead;
- demolitions ~0.5% of stock a year and mean age stable, now that teardowns go through redevelopment plans.

The households question (renters and `islandWant` growing with the stock at flat population) is the owner's, and it decides whether a high flats share is the builders' fault or demand's.

