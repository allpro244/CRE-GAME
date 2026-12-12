# Deep playtest 1 of 3 — the economy (2026-12-12)

**Question:** run the city with no player, and with a passive player, for 50
years and find where the economy behaves unlike a real one. This is a report,
not a fix: every finding names the mechanism, the file, the realistic fix and
its size, and says whether it is **proven**, **likely** or **opinion**.

Read with `CLAUDE.md` (realism first, no fake numbers, difficulty is an output).
Prior work this builds on and does not repeat: `RENT_COLLAPSE_HANDOFF.md`
(cap read anchored to income, free-rent arithmetic, the flats' opening flush),
`FLATS_LEASING_PLAN.md`, `BANKING.md`, `REAL_ECONOMY_PLAN.md`.

## How it was measured

| | |
|---|---|
| Engine | `main` at 7076629 (0 commits behind `origin/main` at the start) |
| Town | the reference town (`makeCity("somewhere", 1)`, ~88k people, 1,495 lots), opened as the game opens it (`appWhere`) |
| Seeds | 16 market seeds: 550991 12007 73303 4242 91117 20603 31337 777 1009 65537 2718 8191 4099 16411 99991 52361 |
| Horizon | 600 months each, resurrected on game over (none was needed: 0 resurrections) |
| Arms | `none` (nobody plays) and `passive` (the player buys the cheapest listed building for cash in month 1 and holds it) |
| Statistics | per-seed statistic, then mean ± s.e. across seeds and seeds up/down; cyclical numbers are ten-year means; stocks are read at the end |

Probes (all in `tools/playtest/`, outputs in `tools/out/playtest/`, gitignored):

```
sh tools/playtest/econ-batch.sh                 # 16 seeds x 2 arms x 600 months, one process a seed (≈17 min a seed)
MINM=600 node tools/playtest/econ-report.mjs none   # every table below; add a section name to print one
SEED=12007 YEARS=8  node tools/playtest/land-decomp.mjs   # what moves the median lot
SEED=12007 YEARS=15 node tools/playtest/cost-decomp.mjs   # construction cost: inputs vs contractors' markup
SEED=4242  YEARS=20 node tools/playtest/bank-rails.mjs    # desks on the 1.15 appetite cap
SEED=550991 AT=240  node tools/playtest/supply-why.mjs    # why vacant lots are not built on
```

`econ-run.mjs` writes one row a month (macro, banks, credit book, firms, each
class's asking/effective rent, vacancy, cap, stock, pipeline, build cost, the
rents signed that month, the land tape) and every January the whole land
distribution, the builder's residual against the land price, and the
occupancy identity (`occGap`, the baseline's).

Every metric was checked to move before it was trusted. One did not and was
fixed in the probe: a desk's `chargeOffsYr` resets in January, so a January
sample read ~0; charge-offs are taken from the cumulative total.

---

## Findings, ranked by impact

### 1. Supply does not answer demand: the town builds sheds and almost nothing else for fifty years — PROVEN (symptom), LIKELY (cause)

**What is wrong.** Over 50 years, with population +13% (log 0.130 ± 0.018)
and jobs +8%, the town adds:

| class | log stock growth, 50 y | years with no net new stock | years with vacancy < 2% | q (value / hard cost), decades 1→5 |
|---|---|---|---|---|
| office | 0.043 ± 0.020 | 91 ± 4% | 1% | 1.39 1.58 1.98 1.88 1.55 |
| retail | 0.032 ± 0.008 | 72 ± 4% | **72 ± 4%** | 1.17 1.24 1.39 1.30 1.28 |
| multifamily | 0.082 ± 0.033 | 81 ± 6% | 0% | **0.79 0.84** 1.11 1.29 1.34 |
| industrial | **0.444 ± 0.047** | 33 ± 4% | 78 ± 4% | 1.27 1.25 1.32 1.30 1.28 |

(q = the class's net rent capitalised at its cap rate, over the class's hard
cost a foot; land, soft cost and margin excluded, so q ≈ 1.5-1.7 is roughly
where a typical site pencils.)

Shops sit under 2% vacancy in 72% of all years and nobody builds a shop;
offices are worth 1.4-2.0x their hard cost from decade 2 on and no office is
added in 91% of years; apartments are worth less than their hard cost for
the first twenty years, and in those years the town adds none while its
population grows. Industrial is the only class that builds.

Lot by lot (`supply-why.mjs`, seed 550991, months 120 and 240): of 385 / 352
vacant lots, the best scheme with a positive residual is industrial on
130 / 325, retail on 20 / 12, **apartments on 0 / 0, office on 0 / 0**; the
development option's best use is industrial on 337 / 251 lots and apartments
on 4 / 0 — on a map where 172 / 160 of the vacant lots are in R4 districts.
The median builder's bid is $0 / $10.3 a foot against a land price of
$27.9 / $44.9; share of vacant lots where a builder can pay the price:
1% / 0%. Across 16 seeds the share of vacant lots that pencil runs 5.4%,
2.6%, 2.2%, 1.5%, 5.5% by decade, and the median builder's residual is
0.14-0.27 of the land price. 98-187 firms carry a development canvass; they
find 25-27 sites a year that pencil and have 4-5 jobs live.

**The real mechanism it violates.** Tobin's q / the stock-flow model
(DiPasquale & Wheaton 1992, *Real Estate Economics* 20; Poterba 1984): when
an asset class is worth more than it costs to replace, it gets built until it
is not; when vacancy sits at 1-2% for decades, rents rise until it does.
Neither happens here for shops and offices. And land trades at the
residual of the marginal builder — the price of a lot cannot sit 4-7x above
what anyone could pay to build on it for fifty years, because nobody buys
dirt at that price (Capozza & Helsley 1989: the option premium over the
residual is bounded by the value of waiting, and it collapses as V
approaches the trigger).

**Responsible code.** Three pieces combine; the first two are measured, the
third is a lead:
- `value.ts readLand`: the land price is the income approach (builder's
  residual where ripe, else the holder's option plus car-park income) scaled
  by the district's sales ratio (finding 2). For a lot nobody would build on
  today the income approach is the holder's number (on 72-90% of lots in
  `land-decomp.mjs`, seeds 550991 and 73303, the lot is not ripe), and the holder's option on a scheme with V/K 0.84
  (trigger 1.08-1.23) is worth more than the builder will pay. A firm that
  underwrites a site therefore buys land at the holder's number and cannot
  make the scheme pay.
- `proforma.ts` exit yield for flats: cap + the full tax load (flats bear all
  of it, `taxBorneShare`), with the flats' cap at 7.7% (ten-year mean) against
  a 4.85% policy rate. Flats' value under hard cost for twenty years is the
  arithmetic of those two numbers.
- Lead, not proven: the office and shop builders read `forwardVacancy` and
  their own demand trend; offices did not build at 5-6% vacancy and q ≈ 2.
  Whether that is the demand gate or the land price was not separated.

**The realistic fix (a mechanism, not a constant).** Land must clear: a lot's
price is what a buyer will pay, and for most lots the buyer is a builder. A
holder's reservation number is the holder's, not the market's — price a lot
at the higher of the builder's residual and *what a land banker would pay
with its own cost of carry*, and let the holder's option set the holder's
walk-away in a negotiation, not the appraisal. Then a firm's canvass finds
sites at prices it can pay, starts follow q, and q falls back toward 1.
Separately, test the flats' cap level against the town's own required
return (finding 6).

**Size.** Large: it decides what the city looks like at year 50, whether the
player can ever buy a site that pencils (1.5-5.5% of lots do), and it starves
every rent of the supply response that would cap it.

### 2. Land prices do not learn their level from neighbouring trades; they ride the residual and swing 2-3x a year — PROVEN

**What is wrong.** A lot's price is `(wSales · r · income + wSeed · seed +
3 · income) / (wSales + wSeed + 3)` (`value.ts readLand`), where `r` is the
district's median of price / income-approach on recent land sales
(`comps.ts tickLandComps`). Once the opening seed has aged out (12-month
half-life, gone at 60 months), **every lot's price is its own income approach
times a factor between ~0.7 and ~1.1**. Sales cannot set a level; they can
only scale the residual. When the residual moves, every lot moves with it,
whatever the neighbours just paid.

Measured (`land-decomp.mjs`):

| seed, month | median land $/sf | median income approach | district ratio r |
|---|---|---|---|
| 73303, 60 → 72 | 23.0 → **62.7** | 24.1 → 65.4 | 0.92 → 0.89 |
| 73303, 108 → 120 | 58.2 → 39.6 | 58.1 → 41.4 | 1.03 → 0.94 |
| 550991, 228 → 240 | 24.1 → **44.3** | 24.3 → 45.6 | 0.82 → 0.74 |
| 12007, 36 → 48 | 7.9 → **27.4** | 5.4 → 30.6 | 0.71 → 0.75 |

The sales ratio is steady (0.7-1.1) while the level doubles or halves in a
year. Across 16 seeds the real median land price by decade (log, vs decade 1)
is +0.21, +0.41, +0.24, +0.11 with a seed-to-seed s.e. of 0.08-0.35;
p90/median goes 4.9 → 10.3 by decade 5; the median's annual change is barely
correlated with jobs (0.09 ± 0.05) or the policy rate (−0.08 ± 0.03).

**And for the first four years the option is valued with no volatility.**
`landSigma` is measured off the town's own history (`market.ts
measurePropertyVol`, called each January) and is undefined until 48 months
of history exist. `value.ts residualCoreOf` reads `econ.landSigma?.[use] ?? 0`;
with σ = 0 and the policy rate under the exit yield, `optionBeta` returns
Infinity and the option is worth its intrinsic value — zero where nothing
pencils. Seed 12007: holder wins 0.26-0.27 of lots in months 0-36, 0.77 at
month 48, and the median lot goes $7.9 → $27.4 that year. Every seed's land
level in years 0-4 is the opening survey decaying toward the intrinsic value,
then a step when σ switches on.

**Real mechanism.** Sales comparison is the primary approach to land value
(*The Appraisal of Real Estate*, 15th ed., ch. 17-18): an appraiser adjusts
neighbouring land sales per foot for size, location and zoning; the residual
is a check, used alone only where there are no sales, because it is a
leveraged difference (V − K) that magnifies every error in rent, cap and
cost. Real land indices move a lot, but in step with property values, not 2-3x
in a year on flat sales (Nichols, Oliner & Mulhall 2013, *Regional Science
and Urban Economics* 43: US metro land prices fell ~30-50% peak-to-trough over
several years in 2007-11, the most violent episode on record). And no
market prices an option on zero volatility because its own tape is short:
an appraiser uses the volatility of comparable markets.

**Responsible code.** `value.ts readLand` (the ratio form of the sales
evidence), `comps.ts tickLandComps`, `market.ts` January block and
`measurePropertyVol`, `value.ts residualCoreOf` (`?? 0`).

**Realistic fix.** (a) Read land sales as a price per foot of land, adjusted
lot-to-lot by the same location texture the opening survey uses (`landRead
.texture`), and reconcile *that* level with the income approach by
credibility weight — so three sales at $40 next door say $40, not "0.9 of
whatever the residual says". (b) Start σ from a prior — the volatility of
the national property market the town sits in, sourced (e.g. de-smoothed
NCREIF ~10-15%/yr) — and move it toward the town's own reading as its
history grows (the same credibility rule the comps desk uses).

**Size.** Large: land is the input to every development decision, every land
loan's collateral and the tax roll; a 2-3x swing in a year is visible on the
map and the player can trade on it.

### 3. Lending standards are a constant: every bank's appetite rests on its cap, losses are near zero and acyclical, and a credit crunch moves no price — PROVEN

**What is wrong.**
- Each desk's appetite is `min(1.15, …)` (`lenders.ts` ~1536) and is capped
  again where the window reads it (~1727). Seed 4242, 20 years: the banks
  and the life companies sit **on the cap in 98% of months**, the conduit
  in 88%, the debt fund 34%. The window (`creditIdx`) moves 0.82-1.08 in
  twenty years; across 16 seeds its standard deviation over a run is
  0.06 and it never reaches either of its old guards (0.4 / 1.25). (All seeds
  record the cap count from this run on — `bank.atCap` in the rows.)
- Charge-offs: **0.009 ± 0.003% of the book a year** (ten-year mean), the worst
  year of any seed 0.33 ± 0.06%, and uncorrelated with unemployment
  (0.02 ± 0.07). Defaults run 0.30%/loan-year with 5.3% loss given default.
  No bank failed in any seed; bank foreclosure files open averaged 0.02.
- Crunches: 16 episodes where the window fell ≥ 0.15 in 12 months. From a
  year before to a year after: senior spread −0.07 ± 0.05 pp, office cap
  +0.20 ± 0.32 pp, flats cap +0.19 ± 0.27, sheds −0.09 ± 0.33, real median
  land −10% ± 19% (8 up / 8 down). **No price measurably falls.** The policy
  rate falls 0.76 ± 0.20 pp over the same window, so the crunches are the
  window following a rate cut, not credit tightening on its own.
- The senior spread and the cap rates are uncorrelated (office 0.08 ± 0.09,
  flats 0.08 ± 0.08); the spread rises with unemployment (0.37 ± 0.05).

**Real mechanism.** US bank CRE charge-offs ran ~0.1-0.3%/yr in ordinary
years and ~2-3% at the 2009-10 peak (FDIC Quarterly Banking Profile;
Federal Reserve charge-off rates on commercial real estate loans). The
Senior Loan Officer Survey swings from net easing to 80% net tightening
inside a cycle, and tightening is followed by falling CRE prices and rising
cap rates (Lown & Morgan 2006, *JMCB* 38). A model where desks are always at
full appetite cannot produce that.

**Responsible code.** `lenders.ts` appetite (`raw`, `nimFac`, `watchFac`,
`liqFac` and the 1.15 cap): with capital comfortably above target and
margins over break-even, every factor is ≥ 1 and the cap is what sets the
answer. Losses: the watch list rarely holds anything because buildings
rarely stop covering their coupon (charge-offs ~0).

**Realistic fix.** Remove the cap and let appetite be the desk's own
marginal decision: lend while the expected return on the next loan clears
the cost of the capital it consumes, which falls as the book grows against
the desk's capital and as expected loss on the marginal borrower rises —
so a desk with headroom does not lend without limit, and its standards
tighten when its *forecast* of losses rises (unemployment, falling values),
not only after losses arrive. Then check that a crunch moves prices.

**Size.** Large for the game's difficulty: the refinancing cliff, covenant
traps and forced sales (CLAUDE.md's list of what makes CRE hard) need credit
that tightens. Today it does not.

### 4. Shop and shed vacancy is pinned at 1-2%, does not move with the cycle, and shop rents do not answer it — PROVEN

**What is wrong.** Ten-year mean vacancy: shops 1.2 ± 0.3%, sheds
1.2 ± 0.2%, flats 4.6%, offices 7.7%. Shops and sheds sit on the residence
floor (`residenceVac`, the mechanism's own floor) 2.6% and 7.5% of all months.
Vacancy by phase barely moves (shops 2.4 / 2.0 / 2.1 / 2.0% in expansion /
peak / recession / recovery; sheds 1.9 / 1.8 / 2.0 / 1.6), and the annual
correlation of vacancy with unemployment is **negative** for shops
(−0.19 ± 0.08, 7 of 11 seeds) and sheds (−0.13 ± 0.08, 9 of 11). Shop rent
growth does not respond to vacancy (correlation −0.08 ± 0.03; the
coefficient on last year's vacancy 0.02 ± 0.05), against flats −0.65 and
offices −0.42.

**Real mechanism.** Vacancy rises in recessions and falls in booms in every
property type (US retail availability 2008-10 +3-4 pp; industrial +4 pp);
rent growth is a falling function of vacancy relative to its natural rate
(Wheaton & Torto 1988; the rent-adjustment equation). A market at 1%
vacancy for decades sees rents rise until it builds.

**Responsible code.** Retail demand and rent are in the shop-sales path
(`streetRolls.ts`, `leasing.ts` occupancy-cost rule, `REAL_ECONOMY_PLAN.md`
§4.1): a shop's rent is bounded by its sales, and sales are set by spending,
not by how scarce space is. When space is short, sales per foot of the shops
that exist should rise (the same spending over fewer feet) and with them the
rent a tenant can pay; the measurements say that channel is not reaching the
asking rent. Sheds: off-map demand (`REAL_ECONOMY_PLAN.md` §4.5) — not traced.

**Realistic fix.** Sales per foot from the town's spending over the shop
stock that exists (so scarcity raises the rent a tenant can bear), and a
recession that cuts spending, closes shops and empties space. No floor or
target vacancy.

**Size.** Medium-large: shops are a fifth of the stock, and an always-full
class makes shop investing a bond in every phase.

### 5. The opening is not a steady state: build cost +26% and every rent −5-13% in the first years — PROVEN (symptom), LIKELY (cause)

**What is wrong.** Real construction cost (`costIdx / cpi`) rises
**+10.5% ± 1.0% in year 1 (14 of 14 seeds up), +26% ± 2% by year 5**, then
drifts **−6.5% ± 4.6%** over the next 45 years. Real wages do the same, less:
+4.2% ± 0.7% in year 1, +14% by year 5. At the cost index's 45% labour share,
wages explain about 6 of the 26 points. Decomposed on seed 12007
(`cost-decomp.mjs`): the input index (materials + labour) is +20% against
national CPI in year 1 with wages +2%, and the contractors' markup then goes
−6% → +21% in years 1-9 as the trades' workforce (`crewIdx`) shrinks 23% and
utilisation rises to 1.24 in a town that is building almost nothing (finding 1).

Rents over the same years (real asking, year 2 vs opening, four seeds):
offices −4 to −17%, shops −8 to −13%, flats −7 to −17%, sheds −4 to −20%,
with no new supply and steady employment; they recover over 5-10 years.
`RENT_COLLAPSE_HANDOFF.md` fixed the flats' version of this in large towns;
it is still present, smaller, in every class in the reference town.

**Real mechanism.** A game that opens in an ordinary year should open near
its own steady state; the first years' moves should be the cycle, not the
model settling.

**Responsible code.** `market.ts` ~5590-5620 (the input index's first
months: `costInputsPrev` absent → `inflExp/12`; the opening strike
`costInputIdx = costIdx / (1 + markupNow)` against an opening markup that is
negative) and `dev.ts tickCrews` (the workforce sheds while the repair load
it carries is fixed). The rent transient was not traced past the handoff's
diagnosis.

**Realistic fix.** Run the cost index's inputs and the contractors' book in
the pre-game history the households and the street already live through
(`growOpeningHouseholds`, the street's twelve-year history), so the opening
index is the one those inputs produce; same for the asking rents.

**Size.** Medium: it decides every opening pro forma and the player's first
purchases, and it is the period every new game is played in.

### 6. Cap rates sit far over the policy rate and ignore the price of credit — LIKELY

Ten-year means against a 4.85% policy rate: office 9.94 ± 0.64%, shops 8.32,
flats 7.66, sheds 7.85 — spreads of 2.8-5.1 pp. Caps do follow the rate
(slope 0.59-0.79, correlation of changes 0.41-0.48) but not the lenders'
senior spread (correlations −0.06 to +0.08). Office caps range 4.9-14.8%
within runs. Real: cap rates sit 1.5-3.5 pp over the ten-year Treasury in
most of 1990-2023 (NCREIF; RCA), and move with credit spreads (Chervachidze &
Wheaton 2013, *Real Estate Economics* 41: the debt market's spread explains
much of the 2000s cap compression). The 5 pp office spread is what makes
office land unbuildable at q ≈ 2 on hard cost, and the flats' 2.8 pp is what
holds flats' q under 1 for twenty years (finding 1). Lead: the buyers'
required return in `propmarket.ts` (the cap read off trades and the buyer's
debt cost, `capRead.debt`) — trace why the senior spread does not reach it.
**Size:** medium-large through finding 1.

### 7. The shown market rent is not what tenants sign — PROVEN, small

New office leases sign **5.4% ± 0.4% over the asking index** in tight markets
(0.7% under in soft), office **renewals 11.1% ± 0.4% over it**, shops 5% over
in both tight and soft markets, sheds 2% over. Flats new leases sign 0.9%
under, flats renewals **9.1% under**. The effective index is 93.5-95% of
asking for commercial classes, 97.9% for flats. Two answers to "what is the
market rent": the index is a filtered geometric mean of the deals
(`tenantMarket.ts filteredReadOut`), the signed leases are their arithmetic
by foot (`RENT_COLLAPSE_HANDOFF.md` finding 5 measured the same gap). The
renewal premium on top of that is the in-place tenant's cost of moving,
which is real; the flats' renewal discount is loss-to-lease, also real. Fix:
publish the index on the deals' own sf-weighted mean, so the screen and the
leases agree. **Size:** small, but the player prices every lease off the
shown number.

### 8. Rails and two-answer constants found on the way — PROVEN, small each

- `lenders.ts` appetite `min(1.15, …)` binds 88-98% of months (finding 3):
  fake five. It is applied twice (~1536 and ~1727).
- `value.ts classValuePsf`: `Math.max(3, e.capRate[k])` — a cap floor of 3%
  in the value the build brake and the assessor read, while every other
  reader uses the cap as it is. Did not bind in these runs (min cap 3.7%) but
  is a second answer.
- `value.ts interimValuePsf`: every lot's car-park income is capitalised at
  the **office** cap (floored at 0.5%), whatever the lot's district.
- `market.ts` ~5609: `costInputIdx *= 1 + drift + rrange(s, −0.0012, 0.0012)`
  — a random magnitude inside the model (fake six); the cost index's inputs
  are computable.
- `BASELINE.json` / `tools/baseline.mjs` count `rail.cap.*.hi` at 11% and
  `.lo` at 3.4%, but no such clamp exists in the engine any more (office caps
  reach 14.8%; office sits over 11% in 9.6 ± 3.5% of months). That metric
  measures a level, not a rail; it should be renamed or retired.
- The occupancy identity holds: city vacancy against the buildings' own
  occupancy differs by 0.00-0.19 pp in every class (`occGap`).

### 9. What behaves like a real economy (so nobody "fixes" it)

- Flats' rent: real +33% over 50 years (log 0.330 ± 0.052, 11 of 11 up) with
  population +13% and little new stock; it answers vacancy strongly
  (−0.70 ± 0.13 per unit of last year's vacancy, 11 of 11).
- Office: vacancy rises in recessions (5.6% → 7.1%) and after the few supply
  waves (+2.5-2.9 pp for three years, clearing by year 4); rent falls with
  vacancy (−0.42).
- No class has a >25% real fall in three years except once in office across
  11 seeds; the worst three-year falls are 12-22%.
- Real construction cost after the opening is flat to slightly falling over
  45 years, real wages +63% over 50 — a plausible Baumol shape.
- The occupancy identity (`occGap`) holds to a fifth of a point.

## Passive player vs nobody

*(pending — the 16 passive seeds are running; paired table to follow.)*

## Top 5

1. **Land does not clear to builders** (finding 1): the holder's option prices
   95%+ of lots above any builder's residual, so the town builds sheds and
   little else for fifty years. Fix: price land at what a buyer will pay;
   keep the holder's option as the holder's walk-away.
2. **Land has no level of its own** (finding 2): sales only scale the
   residual, so land swings 2-3x a year; and σ = 0 for the first 48 months.
   Fix: sales comparison per foot reconciled with the residual; σ from a
   sourced prior.
3. **No credit cycle** (finding 3): desks on the 1.15 appetite cap 88-98% of
   months, charge-offs ~0.01%/yr and acyclical, crunches move no price. Fix:
   appetite as the desk's marginal decision on forecast losses, no cap.
4. **Shops and sheds full in every phase** (finding 4): vacancy 1-2% and
   acyclical, shop rent deaf to vacancy. Fix: sales per foot over the stock
   that exists; recessions cut spending.
5. **The opening settles for five years** (finding 5): real build cost +26%,
   rents −5-13%. Fix: run cost and asking rents through the pre-game history.
