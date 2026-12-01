# Office vacancy: the gross-basis ε fix, measured on eight seeds (2026-12-01)

**Verdict: the fix does nothing measurable on average. Not merged.**

The idea (handoff open problem #1, first tried in f3b8a270, reverted in 51d1df3e):
the office landlord's best months to let, `Mbest = 84/(ε−1)` (tenantMarket.ts
`bestMonthsToLet`), takes ε = 4.5 from a net-absorption "months of supply"
fact, while the clock it is compared with is gross (space on offer over
lettings). Re-deriving ε on the gross basis (a listing's ~12 months on market)
gives ε = 8, `TASTE.office = (6/7)/8 ≈ 0.107`.

Earlier three-seed runs showed office vacancy about 1.7 points lower and flats
rent swings worse "on 5 of 5 runs". On eight seeds, neither holds up.

Ten years, no player, `tools/probes/rentvac-ab.mjs`. A = main at 1bdf552e, B = ε 8.
Office availability is the monthly mean and the peak after year 2. Flats SD is
the standard deviation of yearly asking-rent growth after year 1.

| seed | office mean A→B | office peak A→B | flats SD A→B | flats max A→B | office SD A→B |
|---|---|---|---|---|---|
| 11    | 12.5 → 10.5 | 16.0 → 11.6 | 11.1 → 9.9  | 17.5 → 20.6 | 11.5 → 8.3 |
| 12007 | 12.2 → 10.7 | 18.6 → 12.6 | 10.6 → 15.2 | 17.9 → 30.3 | 9.8 → 8.0 |
| 4242  | 11.7 → 10.7 | 16.1 → 12.1 | 12.4 → 13.9 | 22.9 → 27.6 | 7.5 → 9.0 |
| 1     | 10.6 → 12.3 | 14.4 → 17.1 | 12.1 → 13.3 | 24.0 → 38.3 | 5.5 → 11.6 |
| 2     | 10.4 → 12.6 | 13.3 → 16.2 | 13.4 → 12.9 | 32.6 → 25.3 | 10.2 → 10.7 |
| 3     | 11.7 → 11.9 | 14.3 → 15.9 | 15.6 → 9.6  | 38.9 → 18.2 | 7.8 → 8.4 |
| 5     | 11.1 → 9.0  | 12.8 → 13.5 | 4.8 → 12.3  | 16.9 → 26.5 | 14.6 → 11.1 |
| 7     | 13.1 → 13.2 | 16.1 → 18.0 | 12.1 → 9.3  | 23.5 → 18.6 | 6.3 → 7.5 |
| **mean** | **11.7 → 11.4** | **15.2 → 14.6** | **11.5 → 12.1** | **24.2 → 25.7** | **9.2 → 9.3** |

What this says:

1. **Seed-to-seed spread swamps the effect.** The three seeds the earlier
   session used (11, 12007, 4242) happen to be the three where B lowers office
   vacancy; on 1, 2, 3 and 7 it raises it. Any A/B on these yearly numbers
   needs eight or more seeds. A three-seed verdict, either way, is noise. That
   includes the earlier "flats worse on 5 of 5" that caused the revert.
2. **Office vacancy is not out of range.** It averages 11.7% and peaks at
   13–19%, inside the 8–20% office band in the handoff. Problem #1 as stated
   is not the broken mechanism.
3. **What is out of range is rent volatility, in both builds.** Flats asking
   rent swings with a standard deviation of about 12 points a year, and the
   largest years reach 17–39%, while flats vacancy sits at 3–7%. Real US
   apartment rent growth runs a few points of SD. Office rent SD is about 9 points.
4. **The flats swing is a slow cycle, not monthly noise.** Seed 12007 A,
   monthly: the index falls 1–3% a month through year one as availability goes
   4→11% and island renters drop (open problem #3, year-one home buying), then
   climbs 1–3% a month for two years as they return. Office has no part in it.

Next: flats rent volatility (it feeds the realism test's 30% band and problem
#3) is a better target than office vacancy.

---

# Apartment rents and homeownership: what was measured, what failed (2026-12-01)

## 50-year baseline, main at 1bdf552e (seeds 1, 11, 12007, 4242)

| | vacancy mean (p10-p90) | real rent growth/yr | yearly rent SD | years >15% |
|---|---|---|---|---|
| flats | 5.4% (4.4-6.4) | +0.9% | 7.2 pts | 18/196 |
| office | 13.6% (10.4-16.7) | +0.2% | 9.4 pts | 14/196 (3 >30%) |
| shops | 7.0% (4.1-10.3) | +0.5% | 4.1 pts | 0/196 |
| sheds | 6.3% (3.3-11.0) | +0.4% | 4.8 pts | 4/196 |

- Flats' yearly SD is 11-12 points in decade 1, 3-8 after: their volatility is
  mostly the opening.
- **Owner households fall 16-24% in fifty years** (-23.4 / -15.6 / -22.0 / -23.7%).

## The year-one flats dip (open problem #3)

The taste for owning is redrawn at every decision (`OWN_SIGMA * R.n()`), so the
opening's renters, never sorted on it, drain: island renters buy at 9.9% a year
in year 1, 6.3% in year 2, 4.0% in year 3, 1.5-2.3% from year 6 (seed 12007).
The year-one excess (~170 households) matches the 178 the island flats lose.

Tried, not landed:
- **Persistent taste, opening sorted, centre solved on the opening's
  cross-section** (owners among the households a lender takes): island
  renters bought 14-25% a year, flats rent -42% in year 2. Much worse.
- **Persistent taste, sorted, centre as on main**: no year-one dip (rent -2%
  / -6% vs -15% / -1%; island renters 3,670 vs 3,589 at year 1), but island
  renters then almost never buy (0-0.3% a year from year 3) and owners still
  fall (-8.6% in ten years vs -9.4%). Over-corrects.

## Where owners go (seed 12007, owner households a year, by step of the tick)

| deaths, foreclosures, splits | renters buying | island buyers | owners leaving town | arrivals owning |
|---|---|---|---|---|
| -300 to -740 | +640 to +1,060 | +60 to +360 | -240 to -860 | ~0 |

Tried, not landed:
- **E: leave town by tenure.** Every household leaves at MOVE_M whatever it
  holds; owners move between states at 1.0% a year against renters' 4.3%
  (Census P20-565, Table 1, ACS 2009). Split by tenure: owners over fifty
  years -21.2% -> -18.9% (4 seeds), flats yearly SD 11.5 -> 9.4 (8 seeds), but
  `test/realism.mjs` seed 12007 failed (flats 34.5%, office 39.6% largest
  yearly move, where main passes at 17.9% / 24.5%). Reverted.
- **G: a landlord's house sells back.** An unsold resale becomes a rental for
  good (`r.mk.hB[0] += let_`, the older tier grew 8,865 -> 10,581 in eleven
  years); selling vacated ones to renters for whom owning is cheaper held the
  tier flat, but owners still fell 10% in twelve years (main 11.6%) and
  doubled-up rose to 3,213 (main 1,951). Not the main drain.

Next: buying cannot keep up with owners' exits. The comment on `DOWN_SAVE`
already measured starter prices +80% in twenty years against renters' pay
+60%; the house-price path (`homeprice.ts`, `homeMarket`'s user cost, which
has a 3.5% floor) is the next place to look.
