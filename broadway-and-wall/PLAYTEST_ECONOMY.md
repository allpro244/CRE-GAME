# Deep playtest 1 of 3 — the economy: the credit cycle (2026-12-12)

**Owner's scope (2026-12-12): "Focus on #3 only."** The playtest ran the
whole economy; this report is about the one finding the owner chose — *there
is no credit cycle*. The other findings are listed at the end, one line each,
so they are not lost; they are not argued here.

Read with `CLAUDE.md` (realism first; no fake numbers; a rail that binds in
normal play is a bug), `BANKING.md` and `BANKING_COMPETITION_PLAN.md`.

## The finding in one paragraph

Lending standards in this town are a constant. Every bank, life company and
conduit desk rests on its 1.15 appetite cap in ~91-94% of all months for fifty
years, because the capital rules hold every desk between 1.0x and 1.15x its
capital target and that band maps onto an appetite above the cap. The desks'
capital never falls, because the loans never lose money: charge-offs run
**0.008% of the book a year**, and in a recession they do not rise. They
cannot rise, because the street borrows at a median **0.2-0.3 loan-to-value**
against a 0.7 target. The firms decline the leverage they want: a building's
in-place income yields a median 5-7% on the firm's own book against a coupon
of about 6-7.5%, so the cash-out refinance rarely passes its own
positive-leverage test (section 3; the cause is *likely*, not proven).
Without losses there is no tightening, and without tightening no price falls
when credit turns.

## How it was measured

| | |
|---|---|
| Engine | `main` at 7076629 (0 behind `origin/main` at the start) |
| Town | the reference town (`makeCity("somewhere", 1)`, ~88k people, 1,495 lots), opened as the game opens it (`appWhere`) |
| Seeds | 16 market seeds × 600 months, nobody playing (550991 12007 73303 4242 91117 20603 31337 777 1009 65537 2718 8191 4099 16411 99991 52361); 0 resurrections were needed |
| Desk-level runs | 4 of those seeds × 600 months with every desk recorded monthly (`credit-why.mjs`) |
| Statistics | a statistic per seed (or per episode), then mean ± s.e. and the count up/down |

```
sh tools/playtest/econ-batch.sh                          # the 16 x 50-year runs (≈17 min a seed, one process each)
MINM=600 node tools/playtest/econ-report.mjs none banks recessions
SEED=4242 MONTHS=600 node tools/playtest/credit-why.mjs   # every desk every month → tools/out/playtest/credit-<seed>.jsonl
node tools/playtest/credit-report.mjs                     # tables 2-4 below
SEED=4242 YEARS=20 node tools/playtest/ltv-origin.mjs     # LTV at writing and since
SEED=4242 AT=60,120,240 node tools/playtest/sizing-why.mjs # what the desks would lend, and which test binds
SEED=4242 YEARS=20 node tools/playtest/bank-rails.mjs     # desk-months on the cap, by kind
```

Every metric was checked to move before it was trusted. One did not, and the
probe was fixed: a desk's `chargeOffsYr` resets each January, so a January
sample read ~0. Charge-offs are taken from the cumulative `chargeOffsTotal`.

---

## 1. What a real credit cycle does, and what this one does

| | real (US, sources below) | here (16 seeds × 50 y) |
|---|---|---|
| CRE charge-offs, ordinary year | ~0.1-0.3% of loans | **0.008 ± 0.002%** (ten-year mean) |
| CRE charge-offs, worst year | ~2-3% (2009-10) | **0.34 ± 0.05%** (worst year of any seed) |
| charge-offs vs unemployment | rise sharply, lagging | correlation 0.05 ± 0.05 |
| bank failures | clustered in busts (FDIC: 465 in 2008-12) | **0 in 800 seed-years** |
| standards (SLOOS) | net tightening swings 0 → 80% in a bust | the window's s.d. over a run is 0.06; it never comes near its old guards (0.4 / 1.25) |
| loan-to-value at origination | 55-75% (CMBS / bank CRE) | **median 0.21-0.54** of the desk's own appraisal, falling to 0.2-0.3 after year 5 |
| crunch → prices | cap rates up, values down (2008-10: -35% CPPI) | no measurable move (below) |

Sources: FDIC Quarterly Banking Profile and Federal Reserve charge-off and
delinquency rates on commercial real estate loans (2007-12); FDIC failed-bank
list; Federal Reserve Senior Loan Officer Opinion Survey (net % tightening CRE
standards, 2007Q4-2009Q4); MBA and Trepp CMBS origination LTVs; Green Street
CPPI 2007-09. Lown & Morgan (2006, *JMCB* 38) for standards leading lending
and activity.

### Recessions (16 seeds, 76 episodes, `econ-report.mjs recessions`)

Each 12-month rise in unemployment of 1.5 points or more (one per three
years), from 12 months before the start to 12 months after:

| | change |
|---|---|
| unemployment | +1.87 ± 0.13 pp (73 of 76 up) |
| policy rate | −0.03 ± 0.11 pp |
| credit window (`creditIdx`) | −0.065 ± 0.009 |
| desks' mean appetite | −0.027 ± 0.009 |
| share of desks on the 1.15 cap | +0.02 ± 0.02 (no change) |
| senior spread | +0.16 ± 0.03 pp |
| office / flats cap rate | +0.06 ± 0.11 / +0.09 ± 0.08 pp (no change) |
| real median land | −3% ± 8% (32 up / 36 down) |
| charge-offs, % of book a year | 0.048 ± 0.010 the year before → **0.038 ± 0.006** the year after |
| defaults a year (street) | 5.8 ± 0.7 → 5.9 ± 0.8 |

A recession that takes two points onto unemployment moves no loss, no
standard and no price.

### Credit crunches (16 seeds, 27 episodes, `econ-report.mjs banks`)

Each fall of 0.15 or more in the credit window within 12 months, a year
either side: senior spread −0.06 ± 0.05 pp, office cap +0.01 ± 0.24, flats
cap +0.07 ± 0.19, sheds −0.16 ± 0.22, real median land −3% ± 12% (12 up / 15
down), charge-off rate −0.02 ± 0.03 pp. **No price measurably falls.** The
policy rate falls 0.74 ± 0.15 pp across the same windows (22 of 27 down): the
"crunches" are the window drifting with its own trailing mean after a rate
cut, not lenders pulling back.

---

## 2. Why every desk rests on the cap — PROVEN

`lenders.ts` (monthly, per desk):

```
raw      = capitalRatio / target
appetite = clamp(0, 1.15, (raw − 0.55) / 0.45 × nimFac × watchFac × liqFac)
```

Two other rules in the same function fix `raw`:

- **The parent tops the desk up to target** whenever capital falls under it
  (`lenders.ts` ~1455: banks and funds with a parent while the national
  window is above 0.6, insurers and the agency always), so `raw ≥ 1`.
- **The desk pays out everything over 1.15 × target** (8% of the excess a
  month, `buffer`), so `raw` sits just above 1.15.

`raw` = 1.15 gives a capital curve of (1.15 − 0.55)/0.45 = **1.33**. The cap
cuts it to 1.15. Anything with `raw` over 1.0675 is on the cap, which is the
whole band the two rules hold the desk in. Measured:

| kind | desk-months on the cap (12 seeds × 50 y) | seed 4242, 20 y (`bank-rails.mjs`) |
|---|---|---|
| bank | **94.3 ± 0.7%** | 98% |
| life company | **92.3 ± 1.0%** | 98% |
| conduit | **91.3 ± 0.8%** | 88% |
| debt fund | 40.9 ± 1.8% | 34% |

From the desk-level runs (`credit-report.mjs`, 4 seeds × 600 months), the
share of desk-months in which **the capital curve alone is over 1.15**, and
what takes a desk off the cap when it is off:

| kind | on the cap | capital curve alone over 1.15 | off the cap: margin / watch / deposits | off the cap: capital short | below target | parent in / dividends out ($M/yr) |
|---|---|---|---|---|---|---|
| bank | 94.5 ± 0.7% | 97.1 ± 0.5% | 2.7 ± 0.8% | 2.9 ± 0.5% | 0.8 ± 0.3% | 0.06 / 1.78 |
| life company | 94.3 ± 0.9% | 98.4 ± 0.6% | 4.1 ± 1.1% | 1.6 ± 0.6% | 0.0% | 0.28 / 4.27 |
| conduit | 91.2 ± 1.4% | 98.5 ± 0.4% | 7.3 ± 1.3% | 1.5 ± 0.4% | 0.2 ± 0.1% | 0.01 / 2.93 |
| debt fund | 37.1 ± 5.1% | 50.4 ± 5.4% | 13.3 ± 1.5% | 49.6 ± 5.4% | 0.5 ± 0.1% | 3.30 / 1.79 |

(4 seeds × 600 months; failed desk-months 0 for every kind; below 0.7x
target 0.0-0.2%.) The desks pay their parents 6-30 times what the parents put
in. Only the debt fund, whose capital target is set by its own fundraising,
is off the cap for want of capital; it is the one desk whose appetite moves.

The factors that exist to move appetite — margin against break-even
(`nimFac`), the watch list (`watchFac`, zero effect under 3% of the book
stressed), deposits (`liqFac`) — take a desk off the cap in a few per cent of
months. The watch list holds 2.0% of balances on average (1.1 ± 0.1% over the 4 desk-level runs; 2.0% in the first 176 months), under
the 3% at which `watchFac` starts to act, so the tightening the code was
written to do (*"standards tighten as unemployment starts rising, before the
losses arrive"*) cannot start.

This is CLAUDE.md fake five: a rail that binds in normal play. It is applied
twice — at the desk (`lenders.ts` ~1536) and again where the window reads it
(~1727: `Math.min(1.15, l.appetite)`). And the window's reader,
`debt.ts underwritingStandards`, maps `bankApp` through
`clampSigned((app − 0.90)/0.25)`, so 1.15 reads as +1, fully flush, almost
every month. The same function centres the window on its own ten-year mean
(`creditIdxMean`, `CREDIT_MEMORY_M = 120`), so any level that persists reads
"ordinary" by construction.

The comment above `lenders.ts` ~1410 records that the cap was pinned before
(an average of 1.15 over 2,400 lender-months) and the dividend rule was the
cure; it moved the pin from hoarded capital to the buffer. A comment above
`lenderPressure` (~544) records an earlier measurement of the same
desks: *"below target 25.4% of the time, below 0.7x target 5.5%, in
receivership 3.1%."* Today: below target 0.0-0.8% of desk-months, below 0.7x 0.0-0.2%,
receivership never. The cycle the code was written for has been lost
since that measurement.

## 3. Why the desks never lose money — PROVEN (measurements), LIKELY (cause)

Losses need loans that are larger than the buildings under them. Here they
are not.

**The book's loan-to-value** (`credit-report.mjs`, every January, senior
street loans over today's value from `assetValue`): median **0.20 ± 0.01**,
p90 0.43; share of loans over 80% 0.07%; over 100% 0.01% (4 seeds × 50 y).

**At origination** (`ltv-origin.mjs`, loans written in the last 12 months,
balance over the value the desk lent against, `origValue`):

| seed | year 1 | year 5 | year 10 | year 15 |
|---|---|---|---|---|
| 4242 | 0.52 | 0.29 | 0.31 | 0.24 |
| 550991 | 0.54 | 0.21 | — | — |

The firms' own leverage (debt over their own book mark) runs 0.37-0.53
against a median target (`mind.ltvTarget`) of 0.57-0.70. Across all 16 seeds
the street's debt over its AUM averages **0.27 ± 0.01** (ten-year mean).

**The desks are not what keeps leverage low** (`sizing-why.mjs`): asked what
they would lend today on every building a firm owns at a 75% covenant, the
desks lend the full 75% on the median building (p10 0.46-0.68), and the test
that binds is the borrower's covenant on 55-84% of buildings, debt yield on
15-43%, the advance rate on 0-5%.

**The borrowers decline it.** A firm takes more debt only at a balloon
(`rivals.ts`, the renewal branch near line 6500), and only with **positive
leverage**: the building's in-place yield (NOI / value) must beat the new
coupon, and the gain over the term must cover the closing costs.

**What stops it, measured** (`cashout-why.mjs`, 4 seeds, every firm building
put through that test as if its balloon fell that month; share of buildings,
mean of the seeds):

| month | would take cash | yield under coupon | spread too thin for the costs | desk would not size more | firm at its aim | no loan |
|---|---|---|---|---|---|---|
| 36 | 16% | 11% | 16% | 22% | 32% | 2% |
| 60 | 18% | 22% | 18% | 9% | 31% | 2% |
| 120 | 26% | 30% | 28% | 5% | 10% | 1% |
| 240 | 21% | 32% | 42% | 5% | 0% | 0% |
| 360 | 31% | 13% | 30% | 25% | 0% | 1% |

The test reads the firm's book (`markAsset`): NOI over value runs 6.3-9.5%
early and 6.3-7.9% from year 5 (`one-value.mjs`), and the median spread over
the loan's coupon is only **0.5-1.4 points**. So from year 5 on, 45-74% of
buildings fail on the spread. A balloon falls about every three years (median
35-39 months away), and between balloons amortisation, `payDown` (`rivals.ts`
~7270) and rising values push the loan-to-value down; the median loan sits at
0.19-0.29 of the book. Firms' own leverage runs 0.32-0.45 against aims of
0.58-0.69. Real CRE usually borrows with cap rates 1-3 points over the
mortgage rate (negative leverage, as in 2005-07 and 2022-23, is the
exception) [S: Geltner & Miller, ch. 13; Federal Reserve and ACLI mortgage
rates against NCREIF cap rates]; here the spread is under 1.5 points for 50
years.

*Correction (2026-12-12):* an earlier version of this section said in-place
NOI was 4-5% of value. That came from `sizing-why.mjs`, which valued every
building at "good" condition on the class model. On the firms' own grades
and books the in-place yield is 5-7.4%, and the yield the cash-out test
actually reads (the book's NOI) is 6.3-9.5%. The conclusion stands on the
measured spread above, not on the 4-5%.

Behind that is more than one answer to the same quantity (CLAUDE.md fake
three). `one-value.mjs`, same seeds and months, medians by class:

| value | over the class model (`assetValue`) |
|---|---|
| the firm's book (`markAsset`, the conveyed value on its roll) | 0.98-1.24 |
| the city's appraisal (`marketAppraisal`, what desks lend on) | 0.64-1.03 of the book |

The class model's NOI runs above the in-place NOI on the roll (in-place over
class 0.76-1.01; offices and flats 0.76-0.96). So one building carries three
values spanning up to a third, and the desks lend on the lowest. A firm's
leverage measured on its own book is lower again than the desk's view.

**Proven:** the thin spread is what stops most cash-outs (the table above).
**Likely, not proven:** that it is the main reason the book's leverage stays
at a third of the aim. Amortisation and `payDown` between balloons were not
measured separately.

## 4. What it costs the game

CLAUDE.md lists what makes CRE hard: *"the refinancing cliff when a balloon
lands in a bad market · covenant tests that trap cash flow · … · capital
calls."* Each one needs a lender that tightens and a loan big enough to be
in trouble. Here:

- Balloons falling due in the next 12 months average 11.8% of balances, and a
  loan at 0.2-0.3 LTV refinances in any market.
- The watch list holds ~2% of balances and does not rise with unemployment
  (correlation −0.03 ± 0.15; banks' mean appetite against unemployment +0.14 ± 0.06, the wrong sign).
- Bank foreclosure files open average 0.02 a month; no bank failed in 800
  seed-years.
- A player who levers to 70% is the only levered borrower in town. When a
  recession comes, nothing around them falls: no distressed sales, no
  courthouse lots, no buyers short of credit. The cheap assets a downturn is
  supposed to produce never appear.

## 5. The realistic fix — mechanisms, in order, no constants

1. **Make appetite the desk's marginal decision, with no cap.** A desk
   writes the next loan while its expected return clears the cost of the
   capital it consumes (the desk already prices this: `pricing.ts`
   `liveSpread`, `debt.ts deskAdvance`'s loss budget). It lends less as its
   book grows against its capital, and as its *forecast* loss on the marginal
   borrower rises: unemployment rising, values falling, its own watch list.
   Delete the 1.15 clamp at both sites and the `clampSigned` on `bankApp` in
   `underwritingStandards`. Delete the parent's automatic top-up to target
   (a parent sends capital when the line's return on it beats the parent's
   other uses, which is not in a recession), and keep the dividend rule.
   *Size:* `lenders.ts` appetite block and `parentOf` top-up, `debt.ts`
   `underwritingStandards`. Medium.
2. **Give a value one answer.** A building's value for the desk, the firm's
   mark and the city's class model should be one number: the income it
   produces at the class cap (REAL_ECONOMY_PLAN.md Phase 2, "one valuation").
   Until then the measured in-place yield cannot be compared with a coupon
   honestly. *Size:* large; already planned.
3. **Let firms lever to their target when leverage pays.** The
   positive-leverage test is right. It should run at acquisition and on a
   schedule (an annual review of whether a cash-out pays), not only at a
   balloon, so the street's leverage rises toward its mandates when debt is
   cheap and falls when it is not. *Size:* `rivals.ts` renewal branch and
   `acquisitionLoan`. Small.
4. **Then measure again** with the probes in this PR: desk-months on the cap
   (expect well under half), charge-offs in the worst year (expect ~1-3%),
   recession charge-offs over the year before (expect several times), a crunch
   moving caps and land (expect cap rates up and land down, with a sign that
   holds across seeds). Do not tune any of them to the target; if they do not
   move, find the next missing mechanism.

## Other findings from the same runs (not pursued, by the owner's choice)

Each is measured on the same 16 × 50-year runs; the numbers are in
`econ-report.mjs`'s other sections.

- **Supply does not answer.** Apartments and offices barely grow in 50 years
  (log stock +0.08 / +0.04) while population grows 13%. Shops sit under 2%
  vacancy in 72% of years and none are built. Only sheds build (+0.44). Land
  prices sit 4-7x over the builder's residual on the median vacant lot.
- **Land has no level of its own.** Sales scale the residual (`value.ts
  readLand`), so the median lot swings 2-3x in a year on a steady sales ratio.
  The development option is priced on σ = 0 for the first 48 months
  (`landSigma` absent → `?? 0`).
- **Shops and sheds are full in every phase:** ten-year vacancy 1.2%, and it
  does not move with the cycle. Shop rent ignores vacancy.
- **The opening settles for five years:** real build cost +26% ± 2%, every
  class's real rent −5-13% in years 1-2.
- **Small:** `value.ts classValuePsf` floors the cap at 3%; `interimValuePsf`
  prices every lot's car park on the office cap; `market.ts` ~5609 draws a
  random cost-index step (fake six); `BASELINE.json`'s `rail.cap.*` count an
  11% / 3.4% clamp that no longer exists (office caps reach 14.8%).

## Market rent: is the number everyone reads right? (2026-12-12, owner's question)

The owner asked whether "market rent" carries too much weight. Tenants kept signing above it, but buyers discounted those rents as if they would not last. A building that lets above market should still trade near the class cap.

**Measured, before the fix.** Probes are in `tools/playtest/`.

- **Right on the class** (`market-rent-check`, 4 seeds, months 36-180). New leases sign at a median 0.95-1.05× the model's market rent (`value.ts useRentPsfYr`) in every class. Office swings more because it has few deals.
- **Not right on the building** (`rent-components`, 2 seeds × 15 years, new leases only, log effective rent over the model):

  | | between buildings | within a building (one deal's noise) | carry-over, 3 yrs | carry-over, 6 yrs |
  |---|---|---|---|---|
  | retail | sd 0.16-0.17 | 0.11-0.13 | 0.56-0.66 | 0.44 |
  | office | 0.14-0.15 | 0.15-0.17 | 0.21-0.26 | 0.15-0.25 |
  | industrial | 0.08 | 0.09 | 0.44-0.47 | 0.39-0.44 |

  A building that lets above the model keeps letting above it. For shops, the gap between buildings is larger than one deal's noise.
- **Some of it is walk-ins** (`foot-premium`). Tenants pay a shop's walk-ins (`tenantMarket.ts footFactor`), and the comps are normalised by them, but the building's market rent leaves them out. Walk-ins explain 30-50% of a shop's premium; the rest is also the building's own.
- **The neighbours do not share it** (`rent-neighbours`, 2 seeds, month 120). The share of the premium common to a district is about 0. A block shares 0.06-0.26 on shops, about 0.1 on sheds and 0 on offices.
- **What it cost** (`tape-cap`, 2 seeds × 8 years). Every value read the model's rent and reverted each lease to it at expiry. Shops traded 9-19% over the class cap and sheds about 15% over; flats sat at it (1.00-1.02×) and offices at or under (0.85-0.97×). Buyers' walk-aways ran 8-12% further under book on buildings letting more than 15% over the model.

**The fix (`subjectRent.ts`).** The appraiser reads a building's market rent the way the Appraisal Institute describes: its own recent arm's-length leases are among its best comparables.
- Each new lease (street or player; renewals excluded) moves a per-building, per-use read of the premium over the model. The weight is K = P/(P + R), with P the between-building spread and R one deal's noise, both measured above.
- The read fades back to the model at the class's measured persistence.
- Every value of a standing building reads `value.ts apprRentPsfYr`: the appraisal, the roll's benchmark, the buyers' stabilised income (`dealView` via `noiYr`), the lender's collateral, the lease-up gap and the leasing reserve.
- Pro formas and schemes for new buildings read the model, and a read belongs to the building (year built and floor area), not the lot.
- The tenants' side is unchanged: a firm values a suite on what it is worth to it.

**Measured after, paired** (same city, same month, with and without the reads; `market-rent-check` PAIRED=1, 2 seeds, months 60 and 120):

| building's lettings over the model | buyers' walk-away | book |
|---|---|---|
| under 0.95× | −4% to −14% | −4% to −6% |
| 0.95-1.05× | ±1% | ±1% |
| 1.05-1.15× | +1% to +3% | 0% to +2% |
| over 1.15× | +1% to +7% | 0% to +5% |

**Firms' own views of market rent (the owner asked).** The neighbour measurement says a firm that owns buildings nearby has almost no evidence about another building's rent beyond the model and that building's own leases, except shops on the same block. A firm-by-firm belief with nothing under it would be a dice roll. What is real, and is next:
- the owner knows its own leases at once, while the street learns them through the comps with a reporting lag;
- shops on the same block share part of their premium;
- the firms' outlook (forecaster dispersion) already tilts their rent growth and exit cap.
