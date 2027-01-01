# ECONOMY.md — the market rebuild

**No playtest in this repository is based on Manhattan. Every playtest, every harness run and every number quoted in any of these documents is on a GENERATED city.** The Manhattan pipeline exists (`pnpm pipeline:manhattan`) and is not what any of this was measured on.

**Status: AWAITING OWNER APPROVAL. No implementation until this document is signed off.**

The mandate, verbatim: *"THE ECONOMY IS THE GAME, AND RIGHT NOW IT'S FAKE...
I don't care if the current demand and land value systems get gutted or thrown
out entirely."* This document is the synthesis of three independently-produced
designs (economist-first: a full DiPasquale-Wheaton block ledger; game-first:
four readable dials; refactor-first: minimum surgical change), each written
against the measured acceptance-test results. Where they agreed I took the
agreement; where they disagreed I chose and say why; where I disagree with the
mandate itself, that is in **Pushback**, per your instruction.

---

## 1. The diagnosis (measured, 2026-08-04, `pnpm econ:accept`)

| Test | Verdict | Numbers |
|---|---|---|
| A. Location spread | **FAIL** | Identical 60k sf buildings, demand 16 vs 98: $81 vs $113/sf = **1.40x** (need 2–3x). Occupancy **inverts**: worst corner 100% in 16 months; best 75% in 29. |
| B. Supply shock | PASS (today) | +10% stock: vacancy 11.8→20.1%, rents −18.2%, 31mo to 80%, neighbours −7pp. Your report was true of the build you played; this week's absorption model fixed it. |
| C. Cycle | PASS (today) | 13.7% drawdown through recession windows; 25.2% worst anywhere. Same: predates your build. |
| D. Conservation | **FAIL** | +12% stock injected: **39.4%** of the new supply conjured its own tenants (budget: 15%). |

The guilty mechanisms, by name (all three designers independently confirmed):

1. **The tenant printer** — `market.ts` clamps occupied to a floor of
   `0.55 × stock`. An occupancy floor that scales with supply mints tenants.
2. **Stock-scaled absorption** — the absorb clamps and noise are
   `± % × stock`: a bigger city of *buildings* signs leases faster. It should
   be a bigger city of *tenants*.
3. **The ceiling-pinning leak** — the demand target is uncapped while occupied
   is capped at the frictional ceiling, so a mature city banks invisible
   "pent-up demand" that pours instantly into any injection.
4. **Symmetric affordability** — rent elasticity −0.58 means a supply shock
   that cuts rents 18% *manufactures ~11% more demand* through cheapness
   alone, at monthly speed.
5. **The location plateau** — `locationRentMult = 0.62 + 0.76·demandIdx`
   spans only 1.5x edge-to-edge, and the achieved spread compresses to 1.40x.
6. **The saturation that blinds arrivals** — `loiOdds = min(0.85, capture/deal)`
   pins at 0.85 for *any* sizeable vacancy anywhere, so a fringe tower and a
   prime tower draw letters at the same rate — and the fringe one, cheaper and
   less locally contested, **fills first**. This is why your two towers rented
   the same: location priced the letter a little and the queue not at all.

Your suspicion — *"occupancy drifts toward a target and rents follow a demand
index, with no finite pool of tenants anywhere"* — was exactly right.

---

## 2. The model

### Architecture decision

The economist design's full block-level occupancy ledger is the right *end
state*, but it carries the longest risk register (self-competition loops,
residual-land violence, a 6-item probe list) for two tests that already pass.
The refactor designer's warning decided it: *"if the current model is pinned at
its ceiling 80% of the time, a pool is the fix; a full parallel system risks a
second fake stapled to the first."* **v1 is the conservation core + location
teeth + sticky asking**, built from the refactor and game-first designs, with
four economist pieces grafted in because they are cheap and load-bearing
(per-block natural vacancy and churn, the vacancy lens, the asking/effective
split as UI, the capitulation news). The block ledger remains the documented
v2 if v1's block-level behavior proves too coarse.

### 2a. Conservation of demand (fixes D; principle 1)

New state on `econ` (per use k):

```
pool[k]        demanded SF — THE finite tenant pool. Init stock₀·(1−natVac).
affordEff[k]   damped affordability multiplier, init 1.0.
locIdxMean     sf-weighted mean demandIdx of built stock, measured once per
               city at init — the pivot that keeps every location curve
               mean-neutral on any map we ever ship.
```

The monthly walk:

```
targetRaw = baseStock·(1−natVac) · employIdx^elastic · (1 + 11·sectorMom) · affordEff
            └─ baseStock is FROZEN at newGame. Supply never touches demand.
affordRaw = ((rentIdx/RENT_BASE)/employIdx)^(−0.40 comm / −0.50 mf)   [was −0.58/−0.62]
affordEff += 0.010 · (affordRaw − affordEff)          half-life ≈ 6 years
pool      += 0.10 · (targetRaw − pool)                demand forms in ~a year
pool      −= 0.25 · max(0, pool − ceiling·1.02)       unhousable demand stops looking
```

Absorption, all stock-scaling deleted:

```
absorb   = clamp(0.055·(pool − occupied), −0.006·occupied, +0.010·occupied)
           + occupied · rrange(±0.0005)               ← occupied-scaled, not stock
occupied = clamp(occupied + absorb, 0, stock·(1−friction))
           ← the 0.55·stock floor is DELETED. The only floor is zero.
```

And the letter machinery: `marketRequirement`'s churn becomes
`occupied · GROSS_TURNOVER/12` (was `stock ·`), with turnover rebased
(0.088→0.099 office etc.) so citywide letter volume is bit-identical at
natural vacancy. Empty buildings do not generate move-outs.

**Why D passes:** the pool never reads live stock; churn scales with tenants;
the floor is gone; absorption speed is tenant-scaled; the only remaining
induced channel is the slow damped affordability, contributing ~12–15% of an
injection over 36 months — inside your 15% budget, and deliberately not zero
(see Pushback #2).

### 2b. Location with teeth (fixes A; principle 5)

Both halves — what a corner *charges* and what it *captures* — steepen, both
pivoted on the measured city mean so the aggregate price level cannot move as
a side effect:

```
RENT     locationRentMult = clamp((demandIdx/locIdxMean)^1.05, 0.42, 1.75)
         (as-built: the design's 0.9 measured 1.87x ACHIEVED — vintages and
         concessions eat a fifth of the asking spread, so asking runs ~2.7x
         for the test's 2.0x achieved; measured 2.37x achieved, median → 1.0)
ARRIVAL  Location factor  = clamp((demandIdx/locIdxMean)^3.0, 0.10, 3.4)
         → a ~14x tour-traffic ratio between the fringe and the prime corner
ODDS     loiOdds = 0.85·(1 − e^(−capture/(0.85·typicalDeal)))
         the soft curve keeps ORDERING all the way up — the saturation that
         made arrivals location-blind is dead
CEILING  supportableOcc = clamp(0.945 + 0.75·(demandIdx − locIdxMean), 0.68, 0.985)
         (as-built, the decisive lever the design underweighted: pace alone
         never fixed the DESTINATION — given 12 years the worst corner still
         ground to 100%. The pool of names that will take an address is
         finite: arrival odds taper to a door-knock trickle inside 8pp of the
         ceiling, and the requirement that tours is capped at what is left of
         the pool — toSuites rounds UP a suite, so the letter is dropped when
         the demised ask overshoots the pool by more than a sliver of a suite.)
CHURN    renewals gain fLoc = clamp(0.88 + 0.20·demandIdx, 0.88, 1.08) — fringe
         rolls turn over faster ("a better building across town made them an
         offer")
OCC      useOccupancy's location term 0.16→0.22, and per-block natural
         vacancy runs structurally looser on the fringe (economist graft):
         vstar_b = natVac · clamp(1.30 − 0.50·demandIdx, 0.80, 1.45)
```

**Why A passes:** achieved-rent spread measured 2.37x ≥ 2.0. The fringe
building now draws ~1/14th the traffic per marketed foot, churns faster, and
— the as-built addition — runs out of willing tenants near 70–80% while
prime carries ~92–100%: measured at yr 12, worst 50% vs best 83% with the
worst building shedding tenants through the downturn. The inversion dies
because *pace* and *destination*, not just price, now live on the gradient.

### 2c. Sticky asking, moving effective (strengthens C and B; principles 3–4)

```
concIdx[k]   0..1 concession dial. Target = clamp(11·(vac−natVac) + phaseNudge, 0, 1),
             chased at 0.25/mo — free rent moves in MONTHS.
vacOverM[k]  months vacancy has sat >1.5pp over natural — the capitulation clock.
ASKING       rentIdx: shortage pushes it up immediately; cuts ramp in only as
             min(1, vacOverM/6) — the landlord stares at the empty floor for
             half a year before touching the face rate.
EFFECTIVE    effRentIdx = rentIdx · (1 − CONC_DEPTH·concIdx), CONC_DEPTH = 0.30
```

**The consumer rule, stated once:** everything that *values an asset* reads
**effective** (NOI, appraisals, DSCR sizing, dev pro-formas, rival
underwriting). Everything that *quotes or reports the market* reads **asking**
— the parcel card, the letting panel, the arriving letter, the renewal mark
(`managedRentPsfYr`, which grosses the effective index back to face; see
`faceGrossUp`). A LOI's FACE rent is a quote and reads asking; what it NETS,
after the free rent and fit-out the same dial writes, is the effective index —
that identity is the whole point and `pnpm rent-chart` measures it.

*Corrected 2026-08.* Quotes read `effRentIdx` and the desk then wrote the
concession package on top, charging the concession twice: measured over four
playthroughs, buildings quoted 11–13% under the ASKING line the page draws and
deals struck 18–27% under the EFFECTIVE line that claims to be where deals
strike. CONC_DEPTH was 0.14 and unmeasured; 0.30 is the deal-weighted fit to
the package the leasing desk actually writes. A grep-audited checklist of every `rentIdx` read ships with the
change, plus an invariant asserting `effRentIdx ≤ rentIdx`.

**Player-visible (load-bearing, not polish):** the Economy tab's rent chart
becomes two lines — ASKING and EFFECTIVE with the gap shaded as concessions —
and a capitulation news item fires when asking finally cracks ("office
landlords have started cutting face rents after a year of empty floors").
Without this UI, sticky asking *reads* as "the chart ignores the recession,"
which is the exact complaint that started this. I would block ship on it.

### 2d. Quality segments the market (principle 7)

The cheap, visible form — not a 12-pool A/B/C submarket stack:

```
VINTAGE TILT   when the market sheds tenants, the shed is distributed by
               vintage: mktDelta · clamp(0.5 + age/80, 0.5, 1.7), renormalised
               to a measured city mean of exactly 1.0 — the 1928 building
               sheds ~3x what last year's does, and the citywide books still
               reconcile.
RENEWAL POACH  in a delivery year, renewal odds on worn/obsolete stock fall
               ("the new tower on Fifth is taking your tenants to lunch").
```

New Class A wounds old B *through the same wire test B already measures*, so
the neighbour-wound clause gets stronger, not regressed.

### 2e. Land value (principle 6 — partially adopted; see Pushback #3)

v1: the land index gains a vacancy discount — *no builder pays up into a
glut* — and the parcel panel gains the true per-parcel residual as a
**display**: "best use: office — a new building here clears $X/sf against
$Y/sf to build; the dirt is the difference," or "nothing pencils here at
today's rents and costs." The full balance-sheet residual is deferred: all
three designers independently flagged it as hyper-volatile (a levered
difference of two large numbers that goes negative across half the map every
glut), and two of three recommended exactly this staging. It becomes its own
project after the market it would be a residual *of* demonstrably works.

### What is deliberately NOT touched

- **`demand.ts` — the block surface, poles, transit, employment-in-place.**
  You said the demand system could be gutted. All three designers
  independently refused, and I agree: it is the only module that already
  obeys conservation (redistributive by construction, measured 0.974–0.992x),
  and it is the mechanism by which *your building changes the city* — the
  fantasy of the whole game. It was never the fake part; the citywide pools
  it feeds were.
- The phase machine, monetary eras, credit cycle, sector and industry clocks,
  the construction pipeline/cohorts, cap-rate machinery, and the entire
  player-facing leasing loop (tours, letters, counters, renewals) keep their
  exact shape. Zero new clicks anywhere. Depth is read, never clicked.
- The macro/inflation workstream (price level, real wages, expectations in
  the loan index, 5/15/30/50/100-year graphs) was HELD rather than landed on
  code this rebuild would gut; it becomes Phase 6 on top of the new market,
  where nominal-vs-real finally has an honest substrate.

---

## 3. What gets deleted, file by file

- `market.ts`: the `0.55·stock` occupancy floor; the stock-scaled absorb
  clamps and noise; the fast symmetric affordability term; the target-chase
  as the thing occupied follows (its calibrated formula survives as the
  pool's input). Everything else — phases, eras, credit, employment, city
  layer, sector/industry clocks, starts/cohorts, cap rates — survives verbatim.
- `absorption.ts`: stock-based churn; the `mood` double-count; the flat
  Location curve; the hard `min()` in loiOdds. The requirement/capture
  machinery, sub-linear marketing, deal-size distributions, shadow supply,
  and the months-to-let closed form survive.
- `value.ts`: the old `locationRentMult` constants; `useOccupancy`'s
  cycle-swing double-count. The idio/trouble texture, opex stack,
  recoveries, cap machinery survive.
- `leasing.ts`: `concessionPressure` collapses to a read of `concIdx` (one
  source of truth); everything else untouched.

---

## 4. Recalibration plan (budgeted as heavily as the model, per the mandate)

| Consumer | What moves | Retune |
|---|---|---|
| Valuation | Fringe assets reprice ~−25%, prime ~+10–15%, one time; glut appraisals mark down up to ~14% further via effective rent | Mean-preservation is enforced at the curve level (static sweep per city, ±1%); verify invariant value-jump bounds |
| Cap rates | No formula change; honest vacancy makes CAP_VAC_BETA bite | Measure cap sigma over 3×50y; if >±60bp/yr, trim beta 20% |
| Development | Pro-formas underwrite effective rent + capped lease-up; fringe ground-up stops penciling (intended) | If citywide starts fall >30%, raise the starts coefficient — never the vacancy gate first |
| Rivals | Inherit via shared functions; fringe-heavy books run structurally worse | If rival attrition doubles, raise their bid discipline — never soften the market |
| Lenders | DSCR sees effective NOI → more breaches in gluts (intended) | Haircut *generated* rival-loan LTVs ~5pts; live sizing rules untouched |
| Note desk | Fringe collateral marks honestly lower; spreads widen | Re-measure the earned-return band |
| play50 gate | Run LAST: worst >$1M, median $30–150M, bankruptcies possible | Arc levers: RENT_BASE ±5%, CONC_DEPTH ±0.02 (re-measure with `pnpm rent-chart`). The conservation machinery and location curves are **not** arc levers |

**Implementation order** (each phase ends with the four tests + invariants):

0. *Probes first:* instrument the D decomposition (is the control run
   ceiling-pinned? — sizes the pool machinery); static locIdxMean sweep of
   both cities.
1. Conservation core → D goes green, B/C hold.
2. Location teeth (sweep GAMMA_ARRIVAL 2.2/3.0/3.8 against A; letters-volume
   guard ±10%) → A goes green.
3. Asking/effective split + the two-line chart → C re-verified.
4. Vintage tilt, renewal poach, vacancy lens, Economy-tab dials.
5. The recalibration table above, then the play50 gate.
6. (After approval of the running whole) the macro/inflation layer.

Two test-suite additions recommended by the panel, adopted: a mid-gradient
assertion (letters at demand 30 vs 70 must differ ≥2x — so future tuning can't
quietly re-flatten the middle where the game is actually played), and an upper
bound on B's lease-up (≤120 months in a recovery market — a building that
*never* leases shouldn't pass a queue test).

---

## 5. Pushback (per your instruction to push back)

1. **The 2–3x spread should be earned across rent AND pace, not rent alone.**
   This design lands ~2.3x on face rents — the bottom of your band — and puts
   the rest of the felt difference in traffic (14x), lease-up speed, churn,
   and concessions, so the fringe/prime *NOI and value* spread runs well past
   3x. Real intra-city face spreads on physically identical buildings run
   1.6–2.2x; pushing rent alone to 3x silently rebalances the entire game
   around one constant (an earlier measured attempt moved the median outcome
   from $93M to $1.09B). If you want 3x on rent alone, it is a separate
   balancing campaign and should be priced as one.
2. **The 15% induced-demand budget is right for the test window, wrong as a
   permanent law.** Cities that build DO grow — over years, through
   employment and population, which your city layer already models. The
   design caps *fast* induction at ~12–15% and lets *slow* induction live
   where it belongs. The cost: a decade-long unhousable shortage can't
   persist (excess demand sheds in months). If you want that regime — the
   housing squeeze where anything leases instantly for years — say so, and D's
   window moves to 24 months to make room for it.
3. **Land as a pure balance-sheet residual is deferred, not refused.** All
   three designers hit the same wall: a levered difference of two large
   numbers whipsaws, and dirt that is worthless-then-priceless on a two-year
   cycle is realism that isn't fun. v1 ships the residual as the *teaching
   display* plus a glut-discounted land index; the full residual becomes its
   own measured project on top of a working market.
4. **`demand.ts` stays.** Reasons above; gutting it would burn the one system
   already obeying your first principle.
5. **Sticky asking needs its UI to be part of the model.** Six months of
   face-rate denial with no effective line visible reads as a broken chart. The
   two-line rent chart is load-bearing; I would block ship on it.

---

*Approve, amend, or push back on any section. Nothing in §2–5 is implemented
until you do — the acceptance suite (`pnpm econ:accept`) is already committed
and failing A and D, which is the state this document starts from.*

---

# OPEN FINDINGS — measured, not fixed

Three things this branch's harnesses found and proved. The first has since been
fixed, from the other end, by a parallel session on the same branch — its entry
stays because the measurement is the useful part. The other two are open: each
is a real defect with a number on it, neither is a change the brief asked for,
and both are economy rebalances that should be their own decision rather than a
side effect of a bug fix.

## 1. The takeout bills a full payment on a building it knows cannot pay — FIXED

*Superseded. A parallel session on this branch reached the same gap from the
other side and fixed it properly; this entry is kept for the measurement.*

`deliver()` rolls the construction loan into a mini-perm that is interest-only
for two years, carries a covenant holiday for three, and matures in five. All
three of those dates say the same thing: the lender knows this building cannot
cover itself yet. And then it billed the sponsor the whole monthly payment from
the first month anyway. On the small merchant job measured for this: $53k a
month against a 12,300 sf office with no tenants, out of an account the equity
draw had already emptied, on a building `leaseUpFactor` expects to take 38
months to fill. `planDevelopment`'s lease-up reserve carried ten months of
OPERATING cost and zero months of debt service.

Two attempts, and the second one is the right one. **Reverted:** a debt-service
reserve inside the takeout facility, sized on a flat month count. It did not
destroy value per deal — it removed the cash constraint that had been standing
in for underwriting, and the merchant went from 2 sites in fifty years to 6 and
lost money on the extra four (median $3.7M and one wipeout became −$5.5M and
three). Running out of cash mid-job is not discipline, but it was doing
discipline's job. **Shipped instead:** an operating deficit reserve in the
budget, sized on the INTEGRAL of the monthly shortfall between debt service and
the NOI the building actually earns as it fills. Averaging a stream that is
deeply negative for eighteen months and positive for twenty reserves exactly
zero, which is why a flat number could not work.

## 2. Buying a district pushes its land value DOWN

New in `pnpm stress --only=B`. A whale with $400M buys every lot it can inside
one district for twenty-five years — 116 to 142 of them — and the district's
land $/sf falls 6.6% RELATIVE to the rest of the same town, measured as a
difference in differences so the RNG drift between arms cancels.

`landPsfNow` reads `rec.landPsf × siteQualityMult × econ.landIdx × level ×
cycle` and nothing else. `bumpLand` writes a per-parcel adjustment and is called
by exactly two things: a delivery, and a rezoning. Nothing anybody BUYS moves
the ground under it. The player's demand is not an input to the land market, so
absorbing a third of a district's dirt reads to the appraiser as one fewer
building trading there — which is the sign it does move, and it is backwards.

## 3. The pro forma's exit and the mark disagree by a third

`planDevelopment` values the finished building at `stabNoi / exitCap`, where
exitCap is `capRateFor(asBuilt, econ, "good")`. `holdingValue` marks the same
building at `noiYr / (cap + TAX_RATE)` with the roll-quality spread on top.
Measured on the 174,300 sf tower: the plan says $299.9M, the mark says $196.5M.
Both handle tax, differently; the plan uses a 90% stabilised occupancy where
the mark uses the site's own `useOccupancy`; the mark carries a 55bp empty-roll
spread the plan does not. None of these is wrong on its own and the gap is a
third of the value of every development decision in the game. A developer
reading a 9.49% yield on cost against a 5.33% exit is being shown 1.78x on a
job that will mark at 1.03x the day it opens.

---

# THE INCOME ANCHOR IS NOT HOLDING — traced, not fixed

`sim:accept` F fails, and unlike its neighbour on the same run it is not a
sampling problem. It is the finding.

**What F asks.** Rent is a payment out of somebody's income, so real rent per
square foot cannot durably outrun the wages of the city paying it. The file's
own header quotes the owner: *"rent should be a by product of the economy, and
the economy should be very complex and pulls on each other and intertwines and
not have anything be fakely made up."* F is that sentence as a test.

**What it measures now.** Over sixteen seeds, fifty years each:

| | rent less wage | rent-to-income at yr 50 | real rent growth |
|---|---|---|---|
| before the merge (`c75012c`) | **0.14 pp/yr** | **1.06x** | 1.13% mean / 1.15% median |
| after the merge (`965b9b8`) | **0.94 pp/yr** | **1.56x** | 1.57% mean / 1.96% median |

Before, rents tracked wages and the ratio was trendless, which is what the real
series does. After, rents beat wages by a point a year forever, and individual
seeds finish at 1.9x–2.1x — past F's own 1.8x rail.

**Bisected in one cut.** Disabling the lease-up mark inside `assetValue`
restores 0.14 pp/yr and 1.06x exactly. That change is the trigger.

**But it is not the fault, and reverting it would hide the fault.** Tracing the
macro series with the mark on and off:

- Office vacancy sits at **exactly 3.7%** at year 50 in five of six traced
  runs. 3.7% is `friction` — a third of `NATURAL_VAC.office`, the frictional
  floor in the `cityVac` clamp. The market is not clearing; it is resting on a
  rail.
- Office stock grows **+20%** across fifty years while jobs grow **+46%**.
  Supply expands at less than half the rate of the employment that bids for it.

Pinned there, the tight-side rent term is `clamp(-gap * 0.090, 0, 0.009)` —
linear, and applied at a gap that cannot get any wider because vacancy cannot
go below friction. So a permanent, constant upward push on rent with nothing to
relieve it. The glut side of that same expression was made superlinear
precisely because a saturating term meant "every further point of vacancy cost
nothing"; the shortage side still has the mirror of that bug.

The income anchor below it is real and is trying. It pulls toward an EARNED
rent-to-income, where "earned" is `tightEma`, a twenty-year memory of having
been genuinely tight. A market pinned at frictional vacancy for five decades
reads as permanently, genuinely tight — so the anchor keeps raising the ratio
it is anchoring to. It is not being overridden; it is being told the shortage
is real, because by its own measure it is.

So the lease-up mark did not break the anchor. It moved enough seeds onto the
rail for the rail to show, which is the correct outcome for a correct change,
and is why it stays in.

**What to fix, in order.**

1. ~~The shortage side of `vacTerm` should be superlinear and uncapped the way
   the glut side already is, so a market that cannot get any tighter stops
   pretending the pressure is constant.~~ **Done** in `market.ts`: pinned
   `vacTerm` is 0; near-floor shortage saturates by room above friction;
   on-rail scarcity weights `structTight` *flow* plus a reduced level (full
   level off-rail). Flow-only was tried and rejected — it killed price
   rationing and regressed supply-answers. Harness: `test/rent-anchor.mjs`.
2. ~~Supply has to answer employment. +20% stock against +46% jobs over fifty
   years is the imbalance underneath everything else here; the rent term is
   only how it surfaces.~~ **Done** via densify/delivery (`test/supply-answers.mjs`).
3. ~~`tightEma` should distinguish a market that is tight because demand is
   strong from one that is tight because nothing can be built. The second is
   not a Manhattan premium, it is a supply failure, and it should not earn a
   permanently rising rent-to-income.~~ **Done**: while vacancy is pinned,
   `tightEma` targets 0 (faster fade). Availability on the rail is saturated;
   it cannot mint Manhattan from “can’t build.” Measured: avg TE while pinned
   now sits *below* overall avg (was above); median max TE ~0.17 (was ~0.53).

**Land work is unblocked on the rent input.** Median rent−wage is ~0.20 pp/yr
and RTI ~1.03× on the rent-anchor seeds — no longer a point-a-year runaway.

**Soft-market asking escalator — also done.** While availability sits above
natural, asking no longer compounds full `inflExp` or positive phase/job/sector
sentiment (and positive cycle lift is refused on the frictional rail too).
In-place leases still escalate in `leasing.ts`; the asking index stays
flat-to-down on a soft sheet so REAL rents fall with CPI until space clears.
A partial CPI carry returns only when rent has already under-shot wages badly
(prevents an RTI death spiral). Measured: soft-month real office ~−3%/yr;
century median real ~1.2%/yr (was ~1.43%) with rent−wage ~0. Marketplace-vs-
develop softness remains a separate OPEN item.

# H IS THE LAST ONE, AND I THINK IT IS THE TEST — your call, not mine

`sim:accept` is 3 of 4. F passes, G passes, I passes. H fails on one clause and
I have not touched it, because it is your scenario written from your words and
because I already caught myself once this session saying "that is realistic"
about a number that had appeared right after my own change. Here is the whole
case; the decision is yours.

**The clause.** `loan index 6.32% -> 7.12% median over the glut (need not to
RISE: a glut is a demand shock)`.

**Decomposed** — the loan index is `policy + termPrem`, and the engine widens
the premium when credit is frightened:

```
                         vac     loan  =  policy  + premium   credit  cityU   natU
month 0                 45.0%   6.32%    4.79%     1.53%      0.65    4.7%   5.10%
months 1-12             45.0%   6.75%    5.00%     1.75%      0.63    6.5%   5.00%
months 24-96 (H window) 37.4%   7.12%    5.29%     1.86%      0.86    2.8%   4.85%
months 96-144           16.6%   4.94%    3.17%     1.78%      0.91    1.8%   5.20%
```

**Three separate problems with the clause, in order of how much they bother me.**

1. *It reads the wrong series.* `indexRate` is what a BORROWER pays: the policy
   rate plus what the market charges for risk. The claim "policy cuts into a
   demand shock" is about the policy rate alone. The premium going 1.53 to 1.86
   as lenders stare at 45% vacancy is not a bug, it is the single most
   documented fact about CRE credit in a downturn — spreads blew out in 1990
   and 2009 while the policy rate was being cut, and `market.ts` says so in the
   comment above the line that does it.

2. *The scenario is a supply shock, not a demand shock.* H injects four million
   square feet. Nobody lost a job building it, no tenant left, and the effect
   on the labour market is that space got cheap — city unemployment goes 4.7%
   to 2.8% and the city ADDS twelve thousand jobs. National unemployment falls,
   5.10% to 4.85%. There is genuinely nothing here for a central bank to ease
   into. A demand shock would be tenants handing space back, and that is a
   different injection.

3. *The window measures the recovery.* Months 24 to 96 begin two years after
   the shock. The easing, such as it is, happens in months 1-12 — and the
   engine does ease there relative to trend before the city recovers.

**What the bank does when you ask it directly** (measured over seven seeds,
against the policy rate rather than the loan rate):

```
corr(national unemployment, POLICY)  -0.529    it reads its mandate, hard
corr(city unemployment,     POLICY)  -0.328
corr(inflation,             POLICY)  +0.267
```

**What I would change, if you agree.** Keep the phase clause exactly as it is —
it is the heart of the test and it passes. Replace the single rate clause with
the two claims it was reaching for, which are separable and both true of a real
glut: the RISK PREMIUM must widen (a lender looking at empty floors must charge
for it), and the POLICY rate must not tighten on account of the glut. Then add
a second scenario for the thing H's sentence actually describes — tenants
handing back four million square feet — where the bank should visibly ease,
because that one really is a demand shock.

I have not done it. Say the word.

# LAND LEARNED FROM TRADES — and the first cut compounded

The wire is right and the first version of it was circular. Both halves are
worth keeping written down, because the second half is the more useful lesson.

## The circularity

A land ask in this engine IS the appraisal times a denial factor —
`refreshListings` prices off `assetValue`, and for dirt `assetValue` IS
`landValue` — and dirt trades at the ask. So comparing a print to
`landPsfNow` produced a ratio pinned above one BY CONSTRUCTION, at whatever
the seller's denial band happened to be. Every quarter the wire read that
premium as "the market pays over appraisal" and marked the city up again.
Compounding, forever, on the most fundamental price in the game.

It did not look like a bug in test B, which went from -6.6% to +33.5% and read
as a triumph. It looked like a bug two tests over:

```
strategies ending in the black      5 of 8  ->  3 of 8
a competent operator survives       ...     ->  1 world in 4   (34 BROKEN)
all-cash                            $47M    ->  -$8.9M, 2 wipeouts
```

Land was inflating under everybody and the tax roll was chasing it.

**The fix is to measure the district against the REST OF TOWN**, in the same
window, under the same denial band. That difference is real information about
location — it is what a comps sheet actually tells an appraiser — and it cannot
drift, because the citywide median is the reference. If every district clears
4% over appraisal then no district is hot and nothing moves. B still reads
+24.1%, and the tournament came back better than it has ever been: **7 of 8
strategies in the black**, all-cash at $47.1M with **zero wipeouts** and the
lowest drawdown of any strategy, 34 back to WIRED at 75% survival.

## And it had been propping up sim:accept F and H

This is the part to keep. With the compounding version, `sim:accept` read 4 of
4. With the correct version it reads 2 of 4 — F and H both fail again.

That is not a regression. Inflating land raised `assetValue`, which raised the
value-to-replacement ratio the city reads before it builds, which produced
**more supply than the model would otherwise have made** — and that extra
supply was holding rents down and letting the glut clear. F and H were passing
on the back of a bug.

What the bug was propping up is the thing that has been named twice in this
document and not yet fixed: **supply cannot answer price**. `cityInfillCap`
caps infill at the block's existing datum plus a step that grows only with the
town's age — so a district at 3.7% vacancy with rents tripling is allowed
exactly as much height as one that is half empty. Zoning answers scarcity now;
the envelope on any individual site still does not.

Until that is fixed, F and H are the honest reading of a city that cannot build
its way out of a shortage, and the 4-of-4 that preceded them was a number
standing on a broken input. Left failing.

# THE SPACE-TO-LABOUR WIRE — built, then recalibrated, and one thing left open

The wire is in: construction employment, a non-saturating return wire from the
cost of space to the demand for it, and zoning that answers scarcity. It closed
F and H together. Two notes on it, both honest.

## The first cut was three to five times too hot

Removing the rail from `spacePull` entirely was wrong. At rent-to-income 1.8x
it ran -6.5%/yr and compounded: one traced seed shed **37,000 jobs, 24% of its
employment, in five years**, rents collapsed 191 to 31 behind it, occupancy
went to 15%, and it bankrupted an ALL-CASH owner — which is not something a
market can do to somebody with no debt. The tournament measured it: the safest
posture in the game went from $116.8M real with zero wipeouts to -$14.6M with
three, holding nothing at the end.

Firms cannot leave that fast and neither can people. A lease has a term, a
relocation costs money and takes a year to plan, and the staff have houses. The
worst year any large metro has ever had is about four per cent, and that is now
a floor on the RATE, not on the pressure — the term still grows with the
overshoot through the whole range a real city occupies and only meets the rail
past 2.2x.

    1.5x rent-to-income  ->  -1.2%/yr     an expensive city, losing a little
    2.0x                 ->  -3.3%/yr     a city genuinely hollowing out
    3.0x                 ->  -4.1%/yr     the rail: nobody leaves faster

Recalibrated, it is better than both earlier versions on every measure:

| | before the wire | wire, uncapped | wire, calibrated |
|---|---|---|---|
| rent less wage | 0.94 pp/yr | 0.63 pp/yr | **0.17 pp/yr** |
| rent-to-income at yr 50 | 1.56x | 1.36x | **1.08x** |
| dispersion (sd) | 1.00pp | 1.77pp | **0.72pp** |
| seeds over the 1.5 rail | 69% | 56% | **19%** |
| all-cash, seed 11 | — | bankrupt, gameOver | **$396.1M** |

## And G is open — the inflation leg of the Taylor rule halved

`sim:accept` G now fails on one of its two clauses:

```
corr(inflation, loan index)     median 0.24   (need >= 0.35)   FAILS
corr(unemployment, loan index)  median -0.12  (need <= 0)      passes
```

The bank itself is not broken, and the decomposition says so — measured
directly against the policy rate rather than the loan rate:

```
corr(national unemployment, POLICY)  -0.529   the bank reads its mandate
corr(city unemployment,     POLICY)  -0.328
corr(inflation,             POLICY)  +0.267
```

It eases into a weak labour market, hard. What has weakened is the inflation
leg, and the likely reason is this wire: the employment channel gives the Okun
half of the Taylor rule far more to do than it had, so a dual-mandate bank
responding to both spends less of its variance on prices. That is what a real
dual-mandate bank does — but "that is realistic" is exactly the sentence to be
suspicious of when it arrives right after your own change, and the threshold
should not be touched until somebody has actually established whether 0.24 is
the right number for a bank that reads smoothed, lagged inflation and
deliberately looks through supply shocks. Left failing on purpose.

# THE SPACE MARKET DOES NOT FEED BACK INTO THE REAL ECONOMY

F and H are the same missing wire, in opposite directions, and neither is a
rates problem.

## What the glut actually does

Test H drops 4M sf of empty office on the city and asserts the loan index must
not rise, "because a glut is a demand shock". Decomposed over its own window:

```
                         vac     loan  =  policy  +  premium   credit  cityU   natU
month 0                 43.6%   6.24%     5.18%      1.06%      0.77    3.3%   4.73%
months 24-96 (H window) 34.4%   7.18%     5.33%      2.01%      0.80    1.9%   4.71%
```

**The central bank is not tightening into the glut.** Policy moves 15bp. The
entire rise is the term premium nearly doubling as credit takes fright —
`termPrem = 1.55 + 1.85 * max(0, 1 - creditIdx)`, and the code's own comment
says why: *"spreads blow out in a crisis even as the policy rate is being
cut."* That is what happened to CRE debt in 1990 and again in 2009. The model
is right and **H's rate clause is testing the wrong quantity**: it reads
`indexRate`, the all-in cost of borrowing, against a claim that is about the
policy rate.

## The real defect it is pointing at

Look at the last two columns. Through a **43.6% office vacancy**, with the rent
index collapsing 78 to 31:

- city unemployment **falls**, 3.3% to 1.9%
- city jobs **rise**, 138,758 to 153,502
- national unemployment moves 4.73% to 4.71% — nothing

A city drowning in empty offices adds fifteen thousand jobs. The glut is not an
economic event at all. Construction stops, tenants are not expanding, landlord
income halves — and the labour market never hears about it. So there is nothing
for the central bank to respond to, anywhere, and no amount of tuning the
policy rule will produce a response to a shock that was never transmitted.

## And it is the same hole F falls through

F's finding was rents outrunning wages by a point a year with the market pinned
on its frictional vacancy floor and supply growing at half the rate of jobs.
Both tests are describing one thing: **the space market is downstream of the
economy and never upstream of it.** Rent can run away forever because nothing
it does can push back on the incomes that pay it, and a glut cannot hurt
because nothing it does can reach the labour market either.

## Why NOT to make the central bank read the city

It was already built that way and deliberately removed. The retired note in
`market.ts`:

> THE OLD CITY-LEVEL POLICY RATE read the CITY's unemployment, so a player who
> wrecked his own city was handed a rate cut for it. The nation sets the price
> of money now.

That is correct on both counts. A central bank does not set policy for one
city, and a rule that eases when the player's own overbuilding hurts the local
labour market is a money pump wearing a Taylor rule. The city already reaches
the nation, honestly and weakly, at `n.unemp += 0.004 * (cityU - n.unemp)` —
"one city, one per cent of a nation", which is the right weight.

## The fix, and why it delivers what the rate idea was reaching for

Wire the space market into the city's own labour market, and let the existing
city -> nation -> policy chain do the rest:

1. **A glut costs jobs.** Construction employment stops when the pipeline
   stops; that is immediate and large. Tenants shedding space are tenants
   shedding people. Landlord income collapsing is spending that does not
   happen.
2. **A shortage costs jobs too, at the other end** — this is F's half. A city
   that cannot house the firms that want to be in it does not grow into the
   rent; the firms go somewhere else. That is the missing brake that lets rent
   outrun income indefinitely today, and it is the same wire.
3. **Then the bank responds on its own**, through the 0.004 channel, at the
   scale one city deserves — easing into a local slump and tightening into a
   local boom exactly as intended, without ever being told to look at a city.

That produces the symmetry the rate proposal was after, and it produces it as a
consequence rather than as an instruction. H's rate clause should then be
re-specified to test the policy rate and the premium separately, because they
are supposed to move in opposite directions in a credit event and the current
clause cannot tell the difference.

# GATE REGRESSION AT THE MERGE — triaged; one was the test, one was the model

The acceptance gates went from **econ 5/5, sim 3/4** to **econ 4/5, sim 2/4**
across the merge with the parallel session. Both new failures were isolated to
that session's head (`3fb95dc`) run on its own, in a clean worktree, with
byte-identical numbers to the merged tree.

**Both are now resolved as diagnoses.** D was the estimator and is fixed — see
below, and `econ:accept` is back to 5/5. F is a real model defect and has its
own section above; it stays red on purpose until the anchor is fixed, because
the honest reading is that the merge exposed it rather than caused it.

| test | on `c75012c` (this side) | on `3fb95dc` (their side) | merged |
|---|---|---|---|
| econ D. CONSERVATION | PASS, conjured median 1.2% | **FAIL, median 19.0%** | FAIL, median 19.0% |
| sim F. INCOME ANCHOR | PASS, real rent 1.04%/yr | **FAIL, 1.51%/yr** | FAIL, 1.51%/yr |
| sim H. THE GLUT IS SEEN | FAIL (pre-existing) | FAIL | FAIL |

**D. CONSERVATION — the test, and it is fixed.** Measured over fifteen pairs
on both trees: induced demand is **−2.5% before the merge and +3.7% after**,
against a 15% budget. The model conserves tenants on both sides and got
slightly tighter, not looser. But the gate took a median of THREE pairs from a
distribution with a 22–27pp standard deviation, and a median-of-3 drawn from it
reads over budget **24% of the time regardless of the engine** — so this gate
failed one run in four for no reason, and cost an afternoon proving nothing had
moved. Induced demand is an expectation, so it now takes the MEAN over twelve
pairs and reports its own standard error. The 15% budget is untouched.

**F. INCOME ANCHOR — the model faults named above are fixed.** §F #1/#3
(vacTerm / tightEma) and #2 (supply answering) are closed; see the struck
items and `test/rent-anchor.mjs` / `test/supply-answers.mjs`. The historical
seven-seed median of 1.51%/yr and sixteen-seed 1.96%/yr were the *pre-fix*
reading of the rail tax. Post-fix medians: real office ~1.43%/yr, rent−wage
~0.20 pp/yr, RTI ~1.03×, TE-while-pinned below overall TE.

`heldOccupancy` was the other suspect and is exonerated: it has no consumers in
`src/engine` at all.

# INDUSTRIAL COMPOSITION LEFT; THE SHEDS DID NOT — fixed

`industComp` declines at the NY/SF/London manufacturing floor-space half-life.
Rezoning's `gone()` read only the price-exit ratchet on `baseStock`. Falling
demand made space cheap, so the ratchet never fired, `gone` stayed 0, and
M-land stayed a life sentence. Measured on six null centuries before the fix:
stock/open ≈ 0.98, soft ≈ 84% of months, real industrial rent ≈ −2.2%/yr while
IC → 0.35.

**Shipped:** (1) `gone()` reads `industComp` for industrial; (2) `tickIndustrialExit`
clears empty surplus sheds to land at trickle-or-ordinary rate, yielding crane
priority when office is chronically short; own RNG channel so densify dice are
untouched. After: stock/open ≈ 0.70, soft ≈ 52%, real ≈ −1.3%/yr. Harness:
`test/industrial-exit.mjs`.

# H'S RATE CLAUSE READ THE WRONG SERIES — harness fixed

Glut transmission to labour / credit / NOI / concessions is wired (see
`test/glut-transmission.mjs`). `sim:accept` H now asserts policy must not
tighten into the glut and the term premium must widen — not loan-index drift,
which correctly rises when spreads blow out.

# LEASE COMMISSIONS WERE COST-INDEXED TWICE — fixed

`planDevelopment` sized the lease-up reserve as `(TI + LC) × costIdx`. TI is a
construction number and belongs under `costIdx`. LC is already `rent × months ×
rate` — today's rent, already carrying a century of inflation. Multiplying it
by `costIdx` again made late-century lease-up reserves larger than hard cost
(measured: ~$770M lease-up on a $418M office job at costIdx≈21), so densify
could not clear a structural office short even when stabilised NOI / build cost
cleared the hurdle. `leaseUpValue`'s vacant-building fill cheque already used
the correct split (`TI×costIdx + LC`); the residual land fit cost did not.

**Shipped:** same identity in `planDevelopment` and the land residual; densify
in-kind / extra teardown passes gate on frictional pin + `startOwed`, not only
`structTight` (seeds with a full office book but moderate employment gap were
still freezing the wrecking ball). Harnesses: `test/lease-up-cost.mjs`,
`test/late-densify.mjs`.

# PINNED ASKING STILL COMPOUNDED FULL CPI — fixed

After soft-market mute and tightEma fade-on-rail, hot seeds still printed
~+1.2%/yr **real** office rent in months vacancy sat on the frictional floor
(soft months almost absent). `vacTerm` was already 0 on the rail; the twin of
the soft escalator was still live: `firmW=1` whenever `gap≤0`, so asking kept
full `inflExp` forever on saturated availability, and a stable `structTight`
level term paid on top.

**Shipped:** on-rail scarcity is flow-only (shortfall *worsening*); asking
carries a lease-roll fraction of CPI while pinned (restored toward full carry
only when rent is already cheap against pay); stronger cheap-side income
anchor on the rail so RTI cannot death-spiral. Measured: median pin-month real
~−0.2%/yr (was ~+1.2%); century median real office ~0.9%/yr (was ~1.3–1.5%);
supply-answers still green. Harness: `test/rent-anchor.mjs` pin-real clause.

# FIRM-NEAR-RAIL SCARCITY WAS THE HOCKEY STICK — fixed

Pin-only mute left the climb in months with vacancy just above friction
(`vac ∈ (friction, friction+2pp)`): full `st×0.045` level scarcity plus full
CPI asking printed **+4–5%/yr real** in that band (~20% of months) and late
soft share on hot seeds was ~0%. Same saturation economics as the pin.

**Shipped:** (1) scarcity *level* scales with room above friction (`railSat`,
same shape as vacTerm); near the rail → mostly flow; (2) rail-bound escalator /
press bleed / lift gate extend to friction+1.2pp; (3) cheap-side pull on the
rail targets an RTI *floor* (~0.65), not earned sustain — hard enough to track
wages when under the floor, then stops; (4) real `costIdx` mean-reverts toward
a ~0.4%/yr-above-CPI fair path so construction cannot compound a century boom
from one-way rent catch-up. Measured: median rail-bound real ~+0.3%/yr (was
firm-near +4–5%); century real office ~0.85%/yr; real construction cost
~+0.5%/yr (was ~+0.8–1.1%). Harness: `test/rent-anchor.mjs` rail-real +
cost-real clauses.

# AN 8% CAP ON 2% MONEY — half the wire was right, and the other half was the glut

The owner's report, verbatim: *"There are times when the base rate is 2% but
the lowest cap rate I can sell my building is 8%. Isn't this a problem?"* Two
questions in that: is the cap-rate-to-rate wire realistic, and if it is, where
does the 8 come from. Both measured, eight procedural cities × 100 years each,
monthly (`pnpm capvsrate`, Sep 2026, before any change):

```
index bin      n     office p10/p50/p90   multifam p50   office − index p50
 0-2         503     4.94  7.07  9.00        5.08           5.40
 2-2.5      1202     5.79  8.49  9.49        5.99           6.22
 2.5-3      1336     6.42  8.83  9.64        6.60           6.09
 3-4        1321     6.23  8.77 10.07        6.45           5.35
 4-5         953     6.56  8.44 10.84        6.17           3.82
 5-6        1171     6.82  8.54 10.93        6.41           3.02
 6-8        1350     7.25  9.34 11.00        7.06           2.62
 8-10        643     8.20 10.59 11.00        8.69           1.34
 10+        1121    10.90 11.00 11.00       11.00          −5.06
```

Cheap money is 17.8% of the century (index ≤ 2.5%), and in those months the
office cap is **8.17% in the median month, 8% or over in 54.5% of them** — a
620bp spread over the index, against a real 2010-20 record of 280-500bp
(CBRE: multifamily 230, office 280, retail 320, industrial 340 over the
ten-year; the GFC peak ran the all-property spread to ~440). The owner is
right that the number is wrong. The decomposition says which term:

```
office cap target, index ≤ 2.5%      p10     p50     p90
  CAP_BASE                           8.50    8.50    8.50
  0.55 × (index − 5.4)              −2.00   −1.78   −1.63
  −0.25 × cycleDev                  −0.11    0.07    0.15
  crunch  1.6 × (1 − creditIdx)      0.00    0.49    0.63
  sector  −30 × sectorMom           −0.23    0.04    0.23
  vacRisk (clamped −0.6 … +2.0)     −0.60    1.42    2.00
  flows                             −1.30   −0.63    0.18
  TARGET                             5.20    8.01    9.16
```

**The rate wire does what it says** — it takes 178bp off. What puts the cap at
8 is the vacancy term (+1.42 median, pinned at its +2.0 guard at p90) and the
credit crunch (+0.49). And those are not independent of the rate: **62% of
all cheap-money months are the city's recession or depression phase**, because
the policy rate is at its 0.25% floor precisely when the country is in a deep
recession, and the city is in a glut at the same time. Split by phase:

```
index ≤ 2.5%                     n     office cap p50   office vacancy p50
  recession / depression      1050        8.75              33.2%
  recovery / expansion / peak  655        6.67               9.8%
```

**At a 2% index in a functioning market the engine prices office at 6.67%.**
That is the 2013-19 record (national office 6.5-7.0 on a ~2% ten-year, trophy
CBD at 4.5-5, suburban Class B at 7.5-8.5 — and `capRateFor` spreads the
city's buildings 4.9 / 7.5 / 9.7 at p10/p50/p90 around it, good condition 6.7,
worn 8.05, which is that distribution). The 8.75 is a market with a third of
its offices empty. In 2009-11 the real thing produced exactly that — office
caps of 8-8.4 on a 3% ten-year — and then healed in three years as vacancy
came off 17.5% and credit reopened. The engine's glut does not heal: office
vacancy sits at **23.4% in the median cheap-money month** and 33% in the
depression ones, against a US national peak of ~19.5% (1991, 2024). That is
`archive/REALISM_AUDIT_2026-08.md` §1 — standing stock has no exit, so a glut cannot
clear — read through the cap rate. The cap is pricing the vacancy honestly;
the vacancy is the fake number.

## What was fixed: the top of the wire

The same table has a second fault, and it IS the wire. Above a 10% index the
office cap is **on the 11% ceiling in the median month**, and the ceiling
binds in **17.4% of all months** (multifamily 7.7%) — a load-bearing rail,
fake number five. The term read the NOMINAL index at 0.55 per point, so a
Great Inflation at a 14% index asked for a 13% cap. The record refused that
every time: 1981, ten-year 14%, office 9-10; 1978, 8.4% against caps of 8.5;
property yields spent 1979-84 BELOW the ten-year by up to four points. The
inflation inside a nominal rate is also inside next year's rent, so a buyer
capitalises against the index less the inflation the public expects.

And the pass-through is one-sided, because rents are sticky downward: a lease
carries a fixed 2-3% bump whatever the CPI does, which is why US rent growth
never turned negative through 2010-15 at 1.5% inflation. This matters here
because the engine's `inflExp` sits at **zero in the median cheap-money month**
(p10 −0.5%) — a symmetric real-rate term was tried first and lifted every
cheap-money cap by about a point, the opposite of the record. So expected
inflation enters the cap target only above the 2% target it is anchored to
(`inflOver` in `market.ts`); at or under it the expression is exactly the
nominal one it replaces, and the modern-era calibration does not move.

After, same eight seeds and eras (`pnpm capvsrate`):

```
                                          before      after
office cap ON the 11% ceiling, all months  17.4%       4.5%
multifamily on the ceiling                  7.7%       0.5%
index ≥ 10: office cap p50                 11.00      10.44   (inflExp p50 7.1% → 5.2%)
index 6-8:  office cap p50                  9.34       8.19
index ≤ 2.5: office cap p50                 8.17       6.35
index ≤ 2.5, recession/depression           8.75       7.87   (office vacancy 33% → 21%)
index ≤ 2.5, functioning market             6.67       6.08   (vacancy 9.8% → 6.0%)
whole run: office cap p50 / spread p50   8.93 / 3.69  7.74 / 2.58
```

Read the bottom half of that table with `HANDOFF.md` §4 in mind: a change
that moves values moves every state-dependent branch after it, so the after
run is a different century on the same seeds, and this one drew far less
office vacancy (17.6% → 8.9% at the whole-run median). The term is identical
by construction wherever expected inflation is at or under target, so the
cheap-money moves are mostly the world, not the wire; the depression months
still print 7.9 on 21% vacancy, which is the diagnosis above holding. The
top half is the wire: the ceiling has gone from the number to a guard, and
what still touches it is the engine's Volcker — a real policy rate of 7.6%
in the median high-rate month, twice the real 1981-82 peak, which is the
central bank's aggressiveness and not the cap's to fix.

## What is not fixed, and what would fix it

Two upstream faults, both named before, both larger than a cap-rate change:

1. **The glut has no exit** (`archive/REALISM_AUDIT_2026-08.md` §1). Office vacancy
   runs 17.6% at the century median and 33% in a depression, because no class
   but industrial can mothball, demolish or convert. Until standing stock can
   leave, `vacRisk` will price a vacancy no real market has had, and the +2.0
   guard on it will keep binding. The realistic mechanism is written down
   there: a carrying-cost comparison per building, not a development pro
   forma. Do not weaken `CAP_VAC_BETA` (0.12/pp is inside the 2024
   cross-metro evidence — SF at 30%+ vacancy traded office at 8-10 caps on a
   4.2% ten-year) and do not raise the guard first.

2. **Credit stays shut for as long as the glut lasts.** `creditIdx` targets
   0.62 through a depression, and the depression is stretched while slack is
   load-bearing, so `crunch` sits at +0.5-0.6 for a decade. The real CRE
   credit crunches lasted about three years (1990-93, 2008-11): bank losses
   were recognised and capital rebuilt on the lender's clock while the space
   market was still empty. The mechanism is capital availability derived
   from the lenders' own balance sheets (`lenders.ts` already carries capital
   ratios and panic spreads) rather than from the property phase table — a
   change that touches every borrowing quote and every rival, and should be
   its own decision.

Neither should be reached for through the cap formula. Severing the vacancy
or credit pricing to make cheap money read cheap would be a fake number
wearing the owner's request.


# THE RENT ROLL WAS BIGGER THAN THE BUILDING — fixed

Found on the owner's own screen: "Leased 7,504 sf of 5,986 sf". A five-storey
office of 8,314 gross feet at 72% efficiency has 5,986 rentable feet, and its
roll carried 7,504 — two tenants sized off the GROSS plate. Occupancy printed
100% with a suite still empty, and the rent on 1,518 feet that do not exist
arrived every month.

The seam: HANDOFF §7 1b moved every READER of area — `occupancyRead`,
`useVacantSf`, rent, NOI, cap, stock — onto `rentableSf`, and left the
WRITER on gross. `stacksOf` built plates from `useSf`, `typicalSuiteSf` and
`drawTenantSf` drew suites from those plates, `buildRentRoll` filled toward
`useSf × targetOcc`, `blocksOf` laid vacant blocks from `useSf − tenants`,
and the `overleased` invariant measured tenants against `useSf` — so the
identity "tenants + vacant blocks == useSf" held to the foot while the
building it described was 8-28% smaller than the roll. One quantity, two
answers, with the invariant written on the wrong one.

Everything in the physical layer reads rentable now. Measured on three
procedural cities × five years: 0 of 1,945 listing legs let past rentable
(before: any leg could run to gross). `pnpm suite-occ` and `pnpm
plates-blocks` assert the identity on rentable feet; the 9,371 ft shed is one
8,295 ft plate. This changes how many tenants a roll draws, which re-rolls
every century (§4 of HANDOFF) — the baseline moves, and the direction is the
correction: smaller rolls, lower in-place income on the same buildings, and
an occupancy figure that can no longer be pinned at 100% by arithmetic.

# STANDING ROLLS LEFT SLIVERS — fixed

`buildRentRoll` filled a leg toward its target with log-normal draws and
stopped when what was left could not take a tenancy, so a 3,000 ft shop was
generated as a 2,500 ft tenant and a 500 ft remnant, and a five-floor office
as four floors let and one unlettable strip. Each sliver was honest in itself
(`occupancyRead` names it) but the market model that prices the building
counts those feet as occupiable, and `pnpm playtest` §B put the seam at 17pp
for retail, 10pp industrial, 3pp office once the rolls were on rentable feet.

A landlord generating a standing roll demised to fit: when the space a draw
would leave cannot be let on its own, the tenant took it. Measured, same
harness, re-rolled world: retail 17pp → 8pp, industrial 10 → 9, office 3 → 8
(rolls 82 → 85% let; the market side moved the other way on the re-roll).
What remains is the for-sale skew the harness names and the −14/+5pp opening
draw, both deliberate. Prospects arriving later still leave remnants through
`matchBlock`, on purpose — that is the demise trade the leasing overhaul
built, and `pnpm demise` keeps it a minority of vacant feet.

# A STANDING ROLL LETS A SUITE, NOT THE VACANCY FRACTION — fixed

On a multi-plate leg `buildRentRoll` fills toward `legSf × targetOcc`, and
the "whole leg under the norm is the shop" branch took `free` — the target's
remainder — as the tenancy when it was under the demise floor. That is right
on a one-plate shop (the target IS the leg) and wrong on two plates at a 47%
target: a 1,953 ft tenant on a 4,110 ft shop leg, under the 2,000 ft floor.
Nobody demises to the market's vacancy fraction; they let a suite. The branch
now writes `min(legSf, floorSf)` and the roll runs a shade over target. The
floor never exceeds the plate (`typicalSuiteSf`), so it is the whole leg only
when the leg is the suite. No draw order changed.

# A REFINANCE QUOTE WITH NO REASON IS A DEAD BUTTON — fixed

`refiQuotes` sized on three tests and then multiplied by `collateralHaircut`
(concentration, rollover inside two years, one trade), and the card printed
the name of the test beside a cheque the haircut had halved. Separately the
"advance rate" leg is the desk's stated rate after `advanceFactor` (credit
window × lender appetite), your standing and the desk's book, and the card
printed the stated rate. Both reasons are now on the quote and the desk, and
`pnpm refi-bind` asserts proceeds = min(legs) × haircut with the haircut named
whenever it bit.

# THE CRANES WERE ALREADY UP — fixed

Every city opened with an empty construction pipeline. Real cities carry one
to three per cent of their floor area in the air at any moment — more at the
top of a cycle, less at the bottom — and some of it is half built on the day
a newcomer arrives. The opening pipeline is not a new number: the crew count
is the town's contractor capacity (`crewCapacity`, stock turnover × build
duration), how busy they were is the growth loop's own appetite read off
vacancy slack, and every start goes through `startCityJob` — the same site
contest and pro forma the city runs every month — backdated a random way into
its build with the ledger and the delivery queue stamped as of that month.
Measured: 0-3.5% of stock at the bell; on half the seeds the pro forma clears
nothing, which is the development-pencils fault the pipeline now shows at
month zero instead of hiding behind an empty sky.

# A LEANED-ON BANK LEANS BACK — the fiscal-pressure freeze, and the pace of a frightened bank

Forty centuries, no player, the nation model alone: the median seed peaked at
12.6% money, one century in ten pinned the 23% index ceiling, and one policy
rate reached 31.9%. The trajectories all had the same shape. A fiscal-pressure
episode (`pressureM`, 30-96 months) froze the policy rate outright — 0.3% or
4.9% for five to eight years — while `easeEma` compounded the ease into 20%
inflation, credibility hit its 0.10 floor, expectations pinned their 16% clamp
and the target drifted to its 6% ceiling; when the pressure lifted, the rule
asked for 30% and the bank climbed toward it at three-quarters a meeting for
five years, reading trend inflation through a twelve-month smoothing, so it
peaked two years after inflation did.

Neither half is history. The Martin Fed under the Vietnam build-out took the
funds rate from 4% to 9% between 1965 and 1969 — leaned on, it still leaned
back, at about a third of the rule's pace. And Volcker, once he had the
argument to win, moved in points: 11% to 17.6% in eight months, 9% inside the
next quarter, 19% six months after that.

So: under pressure the bank moves a quarter point, only on a visible miss,
never the frightened three-quarters (two points a year at most); and in the
restore regime — credibility under 0.55 with inflation seen above 4.5% — it
moves a point and a half a meeting, both ways. Measured, the freeze alone:

    peak policy      p50 10.2 → 9.9    p90 22.8 → 17.6    max 31.9 → 27.3
    50-yr max index  p90 23.0 → 19.5   (the ceiling no longer binds at p90)
    months above 10% p50 5% → 4%       peak inflation p90 15% → 13%

...and with the Volcker step on top (same 40 seeds × 50 years):

    peak policy      p50 10.2 → 9.8    p90 22.8 → 19.6    max 31.9 → 24.5
    peak inflation   p90 15% → 14%     max 22% → 18%      (the 0.22 clamp no longer binds)
    50-yr max index  p50 12.6 → 12.1   p90 23.0 → 21.3    max 23.0 (one seed still touches it)
    months above 10% p50 5% → 4%       p90 21% → 23%

The step trades a little at p90 for the whole of the extreme tail: a bank
that reaches the breaking rate while inflation is still rising peaks lower
and breaks it earlier, so the worst century now looks like 1981 (24.5% money
against 18% inflation) rather than something no developed economy has seen.
The opening draw (regime.ts) is untouched: 12 of 40 games still open above
10%, which is the era table and the owner's call. What remains of the tail —
one seed in forty at the 23% ceiling, p90 months-above-10% unchanged — sits
in the expectations channel (`inflExp` still reaches its 16% clamp in the
worst seed) and is the next thing to trace.

# A CHEAP BUILDING IS CHEAPER TO RUN — fixed

The playtest that found it: a 5,004 sf apartment block on the waterfront at a
demand score of 24, bought at 96% let for $363K on its roll, appraised at
$53-60K three years later at 95% let — because the market rent for that
address is $10 a foot, opex was a flat $8.23 a foot for every apartment in
town, and the estimate of its income was $3,010 a year.

Measured at the opening bell, six seeds, every standing building:

    apartments   demand 0-19: rent $13.5/rsf  NOI $3.8  margin 28%  value $36/gsf
                 demand 80-99: rent $48.2/rsf  NOI $40.9  margin 85%  value $502/gsf
                 prime/fringe value 13.9x     (rent 3.6x, NOI 10.8x)
    office       prime/fringe value 6.3x      retail 26.4x

Real secondary metros run three to four times fringe to prime for apartments
and office. The rent gradient is already at the top of what `locationRentMult`
is meant to produce; what multiplied it was a cost that did not move with the
address. The NAA and IREM income-expense surveys put class-A garden apartments
at about 1.3x class-C operating cost per foot against rents about 1.7x apart:
an elasticity of about one half. `locOpexMult` applies that through the same
location multiplier the rent reads, pivoted on the city's mean address, at
every site that prices a parcel (NOI, the operating statement, base-year
stops, tax recovery, the site pro forma). The class-level pro formas read the
mean or the P90 site as before. Same six seeds after:

    apartments   demand 0-19: NOI $6.0  margin 44%  value $56/gsf
                 demand 80-99: NOI $38.9  margin 81%  value $407/gsf
                 prime/fringe value 7.3x
    office       4.9x          retail 16.7x

What remains of the apartment spread is the rent gradient itself (3.6x
between the extreme fifths against the 2-2.5x the `LOC_SPREAD` comment cites
for the business) and a small cap-rate location term; retail's is its own
footfall gradient, by design. Both are calibration questions for
`locationRentMult`, not for the expense line.

# YOU ALWAYS GOT TO BORROW THE SAME LTV — fixed

The owner's complaint, verbatim, and measured exact. `pnpm ltvdist` over six
seeds and thirty years of live listings, every income desk quoted on every
built listing, the best senior advance any desk would write, cut every way:

    credit window open ≥0.95   p50 58%      phase expansion   p50 59%
    credit window 0.40-0.60    p50 60%      phase recession   p50 56%
    era disinflation           p50 59%      class multifamily p50 58%
    era zirp                   p50 57%      class office      p50 58%
    occupancy ≥90%             p50 59%      index rate <2%    p50 62%
    occupancy <50%             p50 53%      index rate 6-9%   p50 55%
    overall  p5 46%  p25 53%  p50 58%  p75 62%  p95 69%

Three things made the sheet a constant. Each product's `ltv` was a number on
a brochure that nothing moved. `advanceFactor` could only cut — a credit index
above one did nothing, so the top of the cycle looked like the middle. And the
debt fund, the one desk whose sheet says 80%, was funded at index + 1.1 and
earned index + 1.9 on its book like a bank, so a bank's margin formula sat on
its floor in every month of every run (appetite median 0.31 with capital at
23-26% against a 22% target — flush and rationing forever) and the 80% desk
wrote 53%, under the hometown bank.

What moves a sheet in life is the loan-officer survey: standards ease at the
top of a cycle because every desk is competing for the same paper, and
tighten in a quarter when either the capital markets or the desks' own
capital go. Both are already state here. `underwritingStandards` is
0.65 × the credit window (`creditIdx`, centred at 0.90, ±0.22 to the rails)
+ 0.35 × the street's book-weighted appetite (`bankApp`, centred at 0.90,
±0.25), clamped to −1…+1. Each desk's sheet moves within its own band around
the mid-cycle rate — up less than down, because standards loosen over years
and tighten in a quarter:

    harbor    68%   +5 / −10        conduit   75%   +5 / −12
    savings   72%   +6 / −12        cordage   80%   +5 / −10
    pelican   58%   +3 / −6         mezz      85%   +5 / −10
    land      50%  +10 / −15  (first to go, last back)

then property type (apartments +5, warehouses +2, shops −2, offices the
sheet), the engineer's report (a worn or obsolete building has 3 points held
back for the repairs), and your file with the desk (up to +4 on the same
relationship curve as the coupon discount; not the conduit, which sells the
loan, nor the debt fund, which prices you). The coverage tests move with
standards too, and only at the top — the `tight` terms already did the
bottom: at +1 the underwritten DSCR drops 0.07 (1.25x → 1.18x) and the
debt-yield floor 12% (9% → 7.9%), which is the 2006 conduit sheet and the
reason a boom's loans are the ones that go wrong. `advanceFactor`, the
concentration tests and your standing come off the sheet after, as before.

The fund's book yields index + 4.5 now (bridge at +4.1 floating, mezz at +8),
and every kind rations against its OWN normal margin (`NORMAL_NIM`: a bank's
4.1 points, the insurer's 3.3, the conduit's 1.6 gain-on-sale, the fund's
3.4) — the bank's original curve expressed as a share of it, so a bank is
numerically unchanged and a conduit earning its whole margin is at 1 rather
than at half.

After, same six seeds, same cuts (`pnpm ltvdist`, `pnpm advance` gates the
mechanism):

    best senior advance, by credit window   open ≥0.95 p50 75%  ·  0.60-0.80 p50 62%  ·  <0.60 p50 54%
    best PERMANENT desk (banks, life, conduit)   open 60%  ·  0.80-0.95 55%  ·  0.60-0.80 48%  ·  shut 42%
    hometown bank, sheet today   open 71% → shut 59%;  written p50 60% → 42%
    index rate <2% p50 78%  ·  6-9% p50 61%          overall p5 48%  p25 60%  p50 69%  p75 76%  p95 84%
    Cordage appetite p50 0.31 → 0.97;  conduit 0.33 → 0.47 (shut 31% of months, as before)

The banks' written advance moves less than their sheets because coverage and
debt yield still size a low-cap building in a cheap-money era (harbor: DSCR
binds 44% of the time with the window open) — which is the 2021 market, not a
defect.

What it did to the city. `pnpm baseline:check` on the six standing seeds
read population −6%, land median −29% and retail vacancy doubled, which is
the signature the file's own header warns about: a change that moves money
changes the number of draws and re-rolls the century. Twelve seeds, both
engines, same city, 300 months (`scratchpad/abdist.mjs`, means):

                       before    after
    population         40,384   41,101      land median $/sf   108    111
    jobs               22,296   22,499      office rent idx   46.5   47.5
    buildings           900.3    900.3      retail rent idx   26.4   30.5
    floor area (M sf)   10.71    10.57      retail vacancy    7.7%   6.9%
    street debt/basis     84%      89%      rival failures /25y  8.3   10.3
    bankApp (mean)       0.83     0.89      city starts (sf)  17.8k  21.0k

Per seed the city metrics move both ways (550991 land 69 → 183, 12007
120 → 74); the distributions are the same. What moves one way is the credit
market: the street carries five points more debt, starts more, and loses a
quarter more firms over a quarter-century — a boom's loans are the ones that
go wrong, and that is now true of the street's as well as yours. BASELINE.json
was regenerated on this commit for that reason. The acquisition card prints the sheet and how it was built ("their
68% sheet, +5 for multifamily, −3 held back for the repairs on the engineer's
report"), the refinance desk carries the same, and The Banks page has a
"Sheet today" column and the standards word at the top.

# A WONDERFUL CASH-FLOWING ASSET BORROWED LIKE A PROJECT — fixed

The owner: "I have a wonderful cashflowing asset yet the best loan I can get
is a 2.2 DSCR." Reproduced from the owner's chair (`scratchpad/refi-repro`,
four seeds, the best cash-flowers on the opening tape, bought for cash and
refinanced a year later):

    2856 Old State St  flats   99% let   mark $1.95M   harbor $0.95M  49% of mark  2.10x
    1940 Old State St  flats   94% let   mark $2.12M   harbor $1.11M  52%          2.30x
    354 Old Union St   flats   97% let   mark $1.51M   harbor $0.57M  38%          2.78x
    1448 Old State St  office  87% let   mark $3.80M   harbor $0.93M  24%          7.55x

Four cuts, stacked multiplicatively, none of them what a credit committee
does:

1. **The credit window counted twice.** `advanceFactor` carried
   `(1 − 0.30 × tight)` from before the standards band existed, and the band
   (previous section) moved the sheet on the same credit index. A shut window
   took the hometown bank to 68 − 10 = 58 on the sheet and then × 0.86 on the
   factor: 50%, against the 58% the band was written to produce. My error,
   one commit old. `advanceFactor` is now the desk's own appetite alone; the
   window lives in `statedLtv`, once, with the hometown bank's `ease` for its
   friends on the down band.

2. **A collateral haircut that took half the loan.** `collateralHaircut`
   stacked a single-name test (to 32 points), a rollover test (18) and a
   trade test (16 + 26 if the trade is contracting) to a floor of 0.50, AFTER
   the three sizing tests. So "100% of the income is the law firms" halved
   the loan on a full office building — every small office building in town
   is let to a few professional firms — and a block of flats read "the
   biggest tenant is 71% of the roll" because its two shops at grade were
   graded as if they were the building; the flats are `h.occ`, not tenants,
   and were never in the roll the test read. A single tenant with credit on a
   long lease is the MOST financeable income there is. Now: the flats are
   never graded, the commercial tests are weighted by the commercial share of
   the income (`commercialShare`), single-name is 10 points for weak short
   paper, 5 with credit OR term, 0 with both (a credit-tenant lease),
   rollover is 10 points once more than half the roll expires inside two
   years (the re-leasing reserve, in proceeds), the trade test needs four
   names or a contracting trade (6 + 15), and the floor is 0.75.

3. **A bank "full" of the class its town is made of.** `concentrationRoom`
   capped a bank's book at 45% in one class; in a city whose stock is half
   flats every bank sat over it from the first month ("First Harbor is
   already 48% multifamily against a 45% limit", on a town that is 48%
   multifamily) and took a slice off every apartment loan for ever. The cap
   is now the kind's floor or a quarter over the town's own mix, whichever is
   higher.

4. **One debt-yield floor for every class.** The agencies write flats at a
   seven-to-eight per cent debt yield where an office desk wants nine, because
   a hundred households do not go dark on one date. The floor on apartments
   is 85% of the product's.

And the coverage tests now move on standards in both directions (they read
`tight` on the way down and standards on the way up — two variables for one
cycle): 1.25x becomes 1.40x and the floor 11.25% with the window shut, 1.18x
and 7.9% at the top.

The card was also contradicting itself: it printed coverage on the
interest-only year's payment (1.71x) beside "binds coverage" from a desk that
had sized to 1.40x on the amortising payment. `dscrAtMax` is on the payment
the desk sized to now, with the IO year reported as the holiday it is
(`dscrIoAtMax`, and the refinance desk prints both).

Same four buildings after, same window (shut, standards −0.9):

    2856 Old State St  flats   harbor $1.09M  57% of mark  1.40x on the amortising payment  binds coverage
    1940 Old State St  flats   harbor $1.27M  59%          advance rate
    354 Old Union St   flats   harbor $0.79M  52%          coverage
    1448 Old State St  office  savings $2.01M 53%          advance rate — the one lease rolls inside two years, 20 points off

`pnpm refi-strong` gates the shape (the haircut cases above; the window
counted once; coverage on standards; the flats' floor; and, from the owner's
chair in an ordinary window, every stabilised building's best permanent
quote sized to the sheet or to coverage) and is in `pnpm check`.

What it did to the city. The street is sized by the same desks, so the
street borrows to the sheet once as well: its opening debt is up ~5% (the
roster's equity goes one building further) and it loses a firm or so more
per quarter-century. Thirty-six seeds on both engines, same city, 300
months (`scratchpad/abdist.mjs`, means):

                          before    after
    population            40,309   38,061   (−5.6%)
    jobs                  22,201   20,828   (−6.2%)
    buildings              894.9    895.5
    land median $/sf        96.4     79.1
    rival failures /25y     10.2     11.1
    city starts (sf)       19.5k    16.1k

Per seed the swing is ±20-75% (a recession that lands in year two instead
of year six is a different century), so this is a few per cent of drift
under heavy re-roll noise, in the direction a more levered street would
produce, and it is recorded here rather than tuned away. BASELINE.json was
regenerated on this commit.

# ONE BUILDING, THREE APPRAISALS IN SIX MONTHS — fixed

HANDOFF 0f, reproduced on 2856 Old State St (11,129 sf of flats, 99% let,
`scratchpad/threeappr.mjs`) and taken apart:

    parcel desk (assetValue, class model, no roll)          $2.52M
    ask basis   (conveyedValue: the roll, taxed at nothing)  $2.76M  → ask $3.11M
    deed        (holdingValue: the roll, taxed at the price) $2.43M
    month 4                                                 $1.93M
    month 5                                                 $2.95M   (+53%, same tenants, same rent)

Four faults, none of them the market:

1. **Rent and the cap rate read the grade as a step.** `condIdx` drifts a
   thousandth a month; `condGrade` reads a word off it; `CONDITION_RENT_MULT`
   and `capRateFor`'s quality spread read the WORD. At 0.5195 → 0.5200 the
   building crossed into "standard": rent ×1.19, cap −70bp, mark +53%, in one
   month. Both readers now interpolate between the grades' centres
   (`condMultAt`, `qualSpreadAt`; `COND_CENTRE` 0.17 / 0.43 / 0.65 / 0.865),
   every owned reader passes `h.condIdx`, and a reader that only has the word
   prices at that grade's centre — the table value, so nothing that only knew
   the word moved. The grade keeps its jobs as a label and a gate.
2. **The seller paid no property tax.** The vessel `conveyedValue` and
   `stampListing` built to strike the ask had no basis, `grossTaxYr` read
   zero, and the ask was struck on a third more income than the building
   earns. Every vessel now carries `assessed` at the standing assessment
   (`assetValue`, the class model — what the assessor's roll says before
   anyone pays a new price) and the index and the flats' in-place rent the
   deed will convey (`Listing.condIdx`, `resRentPsf`; the purchase takes
   them over verbatim, at the closing month, not month zero's age).
3. **Three readers.** The parcel desk, the tape and `buyQuote` appraised
   with the class model; the ask and the deed with the roll. `marketAppraisal`
   is the one reader now — the disclosed roll capitalised at the cap the
   roll's quality earns, taxed at the standing assessment; `holdingValue` on
   the same vessel the deed will be marked with — used by the parcel desk,
   the tape, the broker's calls, the acquisition card's default price and the
   lender's appraisal. The only thing that changes at the closing is the
   reassessment at the price, and the card says so on the tax line.
4. **Apartment income read the spot market.** `holdingNOIYr` priced the
   flats at this month's index × occupancy, so a 9% index move was a 27% NOI
   move the same month on the same tenants. `Holding.resRentPsf` is the roll
   in place: it opens at the market when the roll is written and closes a
   twelfth of its gap to the market each month (`tickLeasing`) — loss-to-lease
   on the way up, the lag that keeps a full building from tracking the index
   on the way down.

After, same building: $2.95M appraised, $3.00M ask basis, $2.91M marked the
day it closed (the tax reset), then $2.74M, $2.66M, $2.53M … as the flats'
market fell 9% over the year and the roll followed it a twelfth at a time.
The tape against the appraiser, 1,015 listings over six seeds
(`scratchpad/askmark.mjs`): ask / market appraisal p10 0.93, p50 1.02, p90
1.12 (was p5 0.48 … p95 1.50 against the class model); motivated sellers
p50 0.88; asks capitalise in-place NOI at 5.71% against a 5.82% market cap
(was 5.12% against 6.18%). `pnpm appraisal` gates all four and is in
`pnpm check`.

# THREE OF FIVE DESKS WERE FURNITURE — fixed

Measured on the opening tape of three seeds (357 built listings, median ask
$1.05M, p90 $3.5M): the regional quoted 9% of them ($2.5M minimum loan), the
life company 0% ("good" buildings only — 5% of a generated city's stock —
and a $4M minimum), the conduit 0% ($10M minimum). The hometown bank and the
debt fund were the market.

A desk's minimum cheque is a fact about its cost of underwriting against the
yield on the loan, written for the buildings it actually sees. So it scales
with the town: `loanScale` is the median built value over a $4M reference
(clamped 0.25-4, read at the opening bell and every January), `loanMin`
applies it to every product's minimum with a floor ($500K, the life
company $750K, the conduit $1M), and the refinance desk's "below their
minimum" line prints this town's number. The life company takes a standard
building (at a quarter point over its good-building sheet until 2026-12-31; `conditionOk`,
`minCondition: "standard"`); worn and obsolete still go to the banks and the
fund. After, same tape: regional 47%, life company 18%, conduit 7% (36% of
listings over $2.5M). `pnpm advance` gates it.

# WHAT THE MONEY COSTS, AND WHO IS SIGNING FOR IT

Two things the debt desks never said.

**All-in cost.** The refinance table sorted by what reaches your account,
which put the debt fund — most proceeds, most expensive — on top of every
list, and the acquisition chooser listed the desks in sheet order as if
they were peers. `allInCostPct` is the coupon plus points and the cap
premium spread over the hold the paper runs (its term, or seven years):
two points and a cap on three-year bridge paper is 1.08 points a year on
top of the coupon; eight tenths of a point on seven-year regional paper is
0.11. Both desks print it; the acquisition chooser orders by it (desks that
will write first); and `deskAdvice` names the cheapest permanent desk that
clears the payoff and, when the most money on the table is bridge money on
a building that is already let, what taking it costs a year and when the
balloon lands.

**The guarantor.** Bank paper is recourse — the desk has your signature as
well as the deed — and every community and regional CRE loan carries a
guarantor covenant: net worth at some multiple of the loan. Nothing tested
it, so a $2M sponsor could sign for $20M at the hometown bank. Recourse
desks now cap the loan at twice the guarantor's net worth (`guarantorCap`,
the middle of practice for a small sponsor), the card says so ("wants a
guarantor worth half the loan — your balance sheet carries $X, so they will
sign $2X"), and a guarantor worth three times the paper is worth a tenth
of a point on the coupon. Non-recourse desks — the life company, the
conduit, the debt fund — size on the building alone, which is what
non-recourse means and the reason a thin sponsor's first big building is a
bridge deal or a life-company deal. The cap grows as you do: this is the
positive side the sponsor record never had.

# A GLUT IS A PROPERTY EVENT, NOT A DEPRESSION — fixed

Twenty-four seeds of the baseline city, 300 months (`scratchpad/phasedist`):
the phase machine spends 22% of months in recovery, 48% in expansion, 12%
at the peak, 17% in recession and 1% in depression; recession spells run a
median 11 months (max 31). Jobs' worst peak-to-trough was a median 8%, p90
16%, max 22%, and two cities in twenty-four ended more than a tenth below
their own peak. Most of that is the shape of a business cycle. One city was
not: harness seed 20603 sat in "depression" for twelve years with office
vacancy at 30% and flats at 22%, lost 28% of its jobs and 22% of its people
while the nation expanded, and took delivery of 78 buildings while it did.

Two mechanisms, both wrong in the same direction:

1. **The local phase bled jobs on its own.** `jobDrift` ran −3.7% a year in
   "recession" and −1.2% in "depression" whether or not the nation was in
   one, and a glut keeps the phase machine in depression until the slack
   clears (`slackEma > 0.09`) — so the glut cost jobs, the jobs cost tenants,
   the tenants cost the glut. Houston in 1986 and Dallas in 1988 lost jobs to
   the oil bust and the S&L failures and recovered on the national cycle
   inside six years with vacancy still in the twenties; nowhere has a
   property glut alone taken a city down a quarter. The local phase's drift
   runs at less than half its rate outside a national recession now
   (recession −1.4%/yr, depression −0.4%/yr); `natPull` is what costs a city
   jobs.
2. **The pro forma ignored the market's vacancy.** `devPencils` underwrote
   90% occupancy (95% for flats) whatever the market was doing, so the
   pipeline kept starting into the glut. The lease-up assumption is the
   market's now, with a margin: untouched to 1.5× natural vacancy, down to
   half at 3× — at which point nothing pencils, which is what a glut is for.

After, same 24 seeds: worst drawdown median 5%, p90 14%, max 23%; one city
in twenty-four ends more than a tenth off its peak; depression 1.2% of
months (a property depression still happens — it just stops being a
demographic one). Seed 20603: jobs −7% at the worst against −28%, people
−4% against −22%, office vacancy peaking at 21% against 30%. `pnpm glut`
gates the pencil, the drift and the seed, and is in `pnpm check`.

# ONE RESERVATION, TWO DOORS — fixed

The tape (`bidOdds`) centred a seller's acceptance curve on `reserveMidOf`
— the kind's floor plus a lift, less a motivated discount — shifted by the
cycle (−0.035 in a recession, +0.025 in an expansion), and `closingBand`
printed that centre on the offer desk as "typically closes at X–Y% of the
ask". The negotiation path (`reservationOf`) carried its own floor, its own
phase shifts (−0.055 / +0.03) and its own distress notches, so the same
estate wanted two different numbers depending on whether you bid on the
tape or rang them, and the band the desk printed was wrong for the door
you were knocking on. Both paths read `reserveMidOf` and one `phaseShift`
now; the certainty discount, the reputation multiplier, the tape-as-outside-
option floor and the lender's basis rules are unchanged; the off-market
counter prints the same band the tape does, with the phase named.

---

# THE PLAYTHROUGH'S FOUR MARKS (Sep 2026)

Four places where a desk printed one number and the world ran on another,
found by playing thirty years three times through the engine's own actions
(`archive/PLAYTHROUGH_2026-09.md`). None of them is a coefficient; each is a reader
that had two answers.

## A delivered building's condition

`deliver()` wrote the word "good" and computed the index off the static
land record, whose year built is zero, so every ground-up delivery carried
condIdx 0.58 — the floor of `condCeiling` — while the plan had priced the
scheme at "good". The index is what every reader takes. Measured, one
79K sf apartment tower that cleared its hurdle at 6.69% against 6.64%:

    at delivery        before 23.9M (55% of basis)   after 34.3M (80%)
    at 91% let         before 26.6M (62%)            after 39.8M (92%)
    NOI at 91% let     before 1.12M                  after 1.53M  (plan 2.63M pre-tax)
    rent at delivery   before $34.5 (standard)       after $44.4 (good, 0.93)

The remaining gap to the plan is the assessment at cost (the appeal desk
exists for it) and three years of rent movement during the build. The
ceiling is now read off the record `deliver()` had just written; a
conversion keeps the old bones' year because no capital makes 1930 new.

## A matured note

A balloon nobody would take out sat past maturity for as long as the coupon
cleared: 61 building-months in three campaigns, one for years. Now, after
twelve serviced months, a desk with capital documents an extension (the
forbearance desk's own fee, bump and sweep, once per note) and anyone else
files; a covenant file open at maturity becomes a balloon file; the extended
maturity closes the file so the takeout ladder quotes fresh. Two invariants
hold it (`balloon`), and `test/balloon-holdover.mjs` walks the extension, the
refusal of a second one, and a receiver's filing.

## A marketed bid list

Bids were drawn from 86% to 109% of the owner's mark in an expansion. The
mark is made of the compressed cap rate, so the process paid the boom twice:

    accepted bid / appraisal, marketed sales    before (n=36)   after (n=56)
    p25                                         105%            102%
    p50                                         108%            105%
    p90                                         113%            111%

Bids now centre on the mark (88–106% in an expansion, 88–97% in a crunch),
and best and final sharpens by 0.5–3.5% instead of 0.5–5.5%. The residual
few per cent is the max of a handful of draws, which is what a competitive
process is for. The outliers above 130% in the after-run were the rollover
reserve (below) lifting off a listing mark when the tenant renewed during
marketing — the reserve is capped at a quarter of the mark for that reason.

## In-place NOI, and the roll about to roll

`holdingNOIYr(…, month)` is cash; a tenant in free rent is zero in it. The
desks printed that as in-place NOI, the lender underwrote it, Portfolio and
Debt summed it, and the appraisal (which had always capitalised the
contract) disagreed with all of them. `contractNoiYr` is the desk reading
now; cash stays cash where cash is meant.

The mark also carries `rolloverReserve`: for every commercial lease inside
twelve months, `(1 − p) × (downtime + TI + commission)` with `p` the leasing
desk's own renewal read, fading in over the final year, capped at 25% of the
mark. It is the reserve an appraiser carries and it turns the expiry cliff
into a slope on the way down. It does not change the cliff's depth — the
55/45 in-place/stabilised blend does that, and the appraiser's fix (a partly
vacant standing building at stabilised value less lease-up cost, the
`leaseUpMarkAt` arithmetic beyond a first lease-up) is the next measured cut.

# THE TAPE AND THE DESK WERE TWO PRO FORMAS — one now (`proforma.ts`)

The land market's builder residual (`landRead` → `residualScheme`) and the
Develop desk (`planDevelopment`) price the same building from opposite ends:
at a land basis equal to the residual, the desk's hurdle must read exactly
1.0 for the residual's own scheme. Measured on 867 lots (3 seeds × months
0/60/150/300), it read p05 0.81 / p50 1.10 / p95 1.54, 13% within ±3% — the
tape said PENCILS on lots the desk scored 0.71 and said no on lots the desk
passed. Every line was written twice and nine of them disagreed: massing
(residual 70% coverage with no structure clamp; desk opened at 60%), street
retail (desk programmed it, residual did not — and the desk then valued the
building without it), GMP premium, rent (desk took concessions off twice for
lease-up; read spot while the residual read `rentExp`), income (flat 90/95%
vs `noiYr` stabilised), exit cap (through-cycle vs spot) and tax load,
lease-up (deficit reserve only on the desk; size-scaled carry only on the
residual), finance (flat 65% LTC / index+2.1 / 2.5 yrs / no points vs the
desk's quote, schedule and origination) and time (fixed 2.5-year discount vs
nothing).

**Shipped:** `developmentProForma` is the desk's pro forma; `planDevelopment`
calls it with the chosen lender and the price paid, and the residual solves
the same function for land with the volume desk's market quote
(`marketConstructionQuote`, whose bank appetite `tickLenders` publishes on
econ) and the lot as if vacant. Both underwrite the expected market
(`underwritingEcon`: `rentExp`, `capExp`) — a building planned today is let
and sold years from now, and spot underwriting of dirt was already measured
to draw land down 83-93%. Both charge land carry at the 12% land rate for
the scheme's own construction schedule (`landCarryFactor`), replacing the
fixed BUILD_DISCOUNT. The desk opens on the residual's coverage as well as
its use and floors. After: 1,095 lots, every one at hurdle 1.000.
`test/residual-recon.mjs` (in `pnpm check`) holds it to ±3%; it fails on the
old code (16 of 201 inside).

What moved (BASELINE, 6 seeds × 300 months, medians): land p10 +76%, median
+30%, p90 −8%, affordable lots 0.074 → 0.111; floor area −9%, buildings −3%,
demolitions 12 → 26. Land rose where the residual had been under-reading
income (flat occupancy, no plate premium, no shops at grade) and where the
fixed 2.5-year wait overstated a short schedule (a two-storey shed or shop
goes up in 12-19 months: +12-18% on those lots; towers carry longer and lose
4-8%). Floor area fell because the desk — which the named firms' `claimJob`
also underwrites with — now pays for the dirt's time and prices the expected
rather than the spot market: with those two terms switched off on the desk
alone the same build recovers to 10.74M sf of the 11.07M, and the remaining
~3% is the unified stack itself.

## A listing's rent roll ages

Listings carry a synthetic rent roll so rivals and appraisers can price in-place
income. The roll was drawn once and never aged: a tenant whose lease ended in
month 40 was still paying in month 200, as far as every buyer on the tape could
see. Now expired leases drop off the roll each month (sim.ts, listing tick).
Measured by attribution — the same batch with only this line disabled moves 0 of
39 baseline metrics; with it, 8 move: office rent index 41.95 → 48.94 (+16.7%),
retail vacancy 4.62% → 3.82%, multifamily occupancy gap −0.445 → −0.022, median
land +2.7%, floor area −1.4%, employment +1.7%. A buyer who no longer pays for
tenants who have left bids for space they can actually let, which is the
correction, not a tuning.

## The lease-up mark follows occupancy, not the calendar

`leaseUpMark` priced a new building "as is on completion" for a fixed 19 or 38
months after delivery and then handed it to the ordinary blend. Measured at
the window's edge on the same state: an office 88% let fell 24.5% in one month,
flats 65% let fell 44%, and 882 unowned records stepped down by up to 21.9%.
Inside the window the calendar also ran backwards — an office still empty at
month 37 marked 13% above its opening day. The mark now applies while
occupancy is below the corner's stabilised level (`stabilisedOccupancy`),
deducts only the gap to that level, reads the time still to run off the
market's lease-up curve, and fades out between one and two spans (that bound
is judgement, not calibration). Worst step across the old edge is now ~1%.

Baseline moved 20 of 39 (land p90 +81%, multifamily rent index +38%, retail
occupancy gap 0.16 → 1.55, demolitions 26 → 17). Most of that is the six
baseline seeds reshuffling: on a 12-seed sweep of ten-year means, office rent
moved +7% and median land 134.9 → 149.9 against a 2.7× seed-to-seed spread.
The modest real shift is buildings no longer being marked below what they are
worth for having been built recently.

# A FIRM WITH NOTHING LEFT WAS STILL ON THE STREET — fixed

When a rival sells its last building, `debtReleasedOnSale` retires a
leverage-share proxy (`price × debt/aum`), not the actual mortgage, so a crumb
of debt usually survived the sale. Husk retirement needs `debt <= 0`, and a
few-thousand to several-hundred-thousand dollar balance amortising on a thirty-year schedule never gets there.
Measured on seed 22 with no player, year 38: 13 of 25 "live" firms held no
building and all 13 still owed money ($1k-$501k). `emptyMs` was 0 on every
one of them, and 11 sat with their cash paid out to the $2M working-reserve
floor (`Math.max(2_000_000, aum × …)` with aum 0). From year 27 on they were
the median firm: `streetStanding().medianRival` read $2.00-2.02M for the last
twelve years of the run. The statistic was measuring the floor. A few carried a
residual larger than their cash, which left a live firm with no assets and
negative equity.

**Shipped** (`settleEmptyBook`, rivals.ts). With no deed left there is no
collateral, so whatever is still on `r.debt` is unsecured. No lender leaves
an unsecured balance outstanding against a shell, so it is called and repaid
from the account. This runs at the sale that empties the book (`rivalBuys`,
`sellToOutsider`) and again every month in `tickRivals`, which catches a deed
in lieu, a receiver and any other way a last building can leave. A firm with
a live construction job is exempt, because its debt is a facility secured on
the site. If the account cannot cover the call, the rest stays owed and the
existing arrears calendar winds the firm up, charging the loss to the lender.
The reserve floor itself is right: a firm with buildings keeps $2M of working
cash. It only turned into a statistic because firms that should have been
wound up were stuck on it. `test/rival-husks.mjs` (in `pnpm check`) covers
the call, the insolvent wind-up and a 16-year street. It fails 7 of 8 on the
old engine (782 firm-months of an empty book carrying debt with cash in the
bank, 51 at negative equity outside arrears, 399 past the wind-up window).

Seed 22 after the fix: no firm with an empty book owes anything at any
five-year sample, and medianRival over years 27-38 ranges $2.9-21M instead of
sitting on the floor. **This does make a
headline number worse.** Firms that sat as zombies are now wound up, and entry
(`firmEntryPitch`) does not fully replace them. Operating firms (at least one
deed) at month 300 across 10 seeds averaged 18.7 before and 15.8 after. On
seed 11 the street is down to 8 firms by year 38. Under the old code, 4 of 19
husks on seed 550991 did "redeploy", after a median of 91 months sitting on
$2M, and that was never a real firm. How thin the street gets now is a
question for the entry model. It is recorded here and was not tuned.

Baseline (six seeds) moved 19 of 39. Re-rolled on 18 seeds, paired, ten-year
means: no metric shifts at |t| ≥ 2. The six-seed headline moves are
reshuffles: office rent +14% on six seeds is +7% on 18 (t 1.6), and the
retail occupancy gap swinging 1.55 → −0.59 is 0.85 → 0.81 on 18 (t −0.1).
Removing zombie cash changes which firm wins which draw on the rivals stream,
and that is enough to re-roll the city. The one borderline mover is
`dev.affordableLotShare`, −12% on the 18-seed mean (t −1.9).

# THE DESK SAID A 5% MARGIN WAS A LOSS — the note fixed; the market measured

The complaint was that listed lots almost never clear the hurdle, that a bot
started zero developments while rivals delivered 45-48 a run, and that lots
ask about 1.15× land value. Measured:

- **The same hurdle and the same pro forma.** Rivals (`startOwnJob` →
  `underwriteDevelopment`) and the anonymous city starts call
  `planDevelopment` and build at `hurdleRatio >= 1`. The only difference is
  the land basis. A rival's own lot enters at today's `landValue`
  (opportunity cost), while the player's enters at `costBasis`. On
  builder-won lots, land is 3-6% of the all-in basis, so the difference moves
  the hurdle by under 1% (seed 22: a lot bought at 0.94-1.05× land value
  plans at 0.996-1.004 on cost and 1.000 at market). It is noted here and was
  not changed.
- **A builder-won lot clears at hurdle 1.0 by construction.** The residual
  that prices it already capitalises the 17% `DEV_MARGIN`, and
  `test/residual-recon.mjs` holds that to ±3%. On seeds 22/33 (sampled every
  three years for 40 years), land listings planned at 0.68-1.01 at their asks.
  3 of 60 were at ≥1, 15 were above value-breakeven (0.855), and the
  builder-won ones clustered at 0.98-1.0. A bot that demands 1.10-1.15 is
  asking for 10-15% above a merchant builder's margin on land a competitive
  market has already priced at that margin. That is the bot's own threshold,
  not a closed market. In the competitive case, excess margin is bid into
  the dirt.
- **Lots with no residual ask like any other seller.** Texture- and
  holder-priced lots (most of the vacant city) get the ordinary bid-ask
  `denial` spread on `conveyedValue`. Nothing builds on them at any price
  near land value, for the player or for rivals. **Approaching an unlisted
  owner** of a builder-won lot draws a quote at their reservation (option)
  value. On seeds 22/33 the quotes ran p50 1.53× land value and planned at a
  hurdle of p50 0.85 (0 of 440 at ≥1). That is the premium an unsolicited
  offer pays.

What was actually wrong was the lender note. It told the player that any
plan under 1.0 was "a way to build a building for more than it is worth".
The required yield includes the margin, so value/cost = hurdle ×
(1 + DEV_MARGIN), and that sentence is only true below 1/1.17 ≈ 0.85. A lot
bought a few points over the residual plans at 0.95-0.99: a building worth
11-16% more than it cost, thinner than a merchant builder needs. The note
(dev.ts) and both Develop panels now say that. The start is not gated on the
hurdle, so the player can still take the thinner margin.

# A $2.5M FIRM AND THE SMALL LOT — mostly real economics; two artefacts fixed, two found

The finding was that a firm at the default $2.5M start cannot find a lot it
can afford whose development clears hurdle 1.0 in twenty years, on any of
seven seeds, and that the best affordable small-lot plans reach 0.79. The
question was whether that is how land works or an artefact. Instruments:
`tools/smalllot.mjs` walks every vacant listing annually for 7 seeds × 20
years and plans the Develop desk's best scheme at the ask, over use ×
coverage (0.35-0.9) × floors (1-4, 6, max). Cash need is land + 2% closing +
equity + points + the 6% change-order margin `startDevelopment` requires.
`tools/smalllot-lines.mjs` breaks the cost lines out per rentable foot.
`tools/smalllot-size.mjs` re-reads every vacant lot at seven sizes with
location, zoning and market held fixed.

**The finding mostly reproduces. The 0.79 ceiling does not.** With the
desk's full dial range, an affordable listing at ≥1.0 turns up rarely: 8 to
10 lot-years in 140 seed-years. Five of seven seeds see at least one. The
median affordable plan is 0.45-0.62. Ceilings in the 0.79 range come from
sweeping fewer schemes.

## Why small listed lots do not pencil (current engine, 7 seeds × 20 yrs)

| lot sf | listings | priced by builder / holder / texture | residual ≤ 0 | best affordable hurdle, median / max | ≥1.0 |
|---|---|---|---|---|---|
| < 3k | 43 | 1 / 0 / 42 | 86% | 0.46 / 1.04 | 1 |
| 3-5k | 107 | 11 / 1 / 95 | 79% | 0.57 / 1.11 | 5 |
| 5-8k | 101 | 23 / 0 / 78 | 59% | 0.57 / 1.20 | 4 |
| 8-15k | 20 | 6 / 0 / 14 | 45% | 0.47 / 0.94 | 0 |

There are three reasons, in order of size. All three are real.

1. **Most small lots on the tape are dirt with no building in it.** On
   59-86% of small listings, no use covers its own construction and the
   trade's margin at underwritten rents. The ask is then the
   sales-comparison texture floor (`readLand`), about $55-65/sf. That is not
   a builder's bid. Even with free land, the median small lot's best scheme
   yields 3.9-4.6% ex-land against a ~7% requirement (hurdle ~0.6), so the
   dirt price is not what kills it. Most dirt does not pencil. The parcel
   panel said so ("Nothing pencils today … the street sets it, not the
   income"), and so did the desk's note. The Marketplace row said nothing:
   the chip rendered only when a builder bid existed. It now reads **NO
   BUILDER BID**.
2. **Small vacant lots sit on weaker streets.** Vacant lots under 8k sf have
   median demand 31-33 and FAR ~6. Lots over 8k sf have demand 43-44 and FAR
   13-14. Best-scheme NOI per rentable foot is ~$22 on the small lots against
   ~$28-30 on the large ones. That is the generated city's geography, and it
   is also how cities look: big vacant parcels are the assembled or
   institutional sites.
3. **Where a small lot does pencil, it is priced for a building a $2.5M firm
   cannot finance.** On builder-priced listings (ask = the trade's
   residual), the trade's best scheme clears at a median of 1.02. But it is a
   median 40,700 gsf building needing **$9.6M** of cash. The firm can fund a
   plan on only 14 of 41 such lots, and the best of those plans at a median
   of **0.81**. A smaller building on the same dirt still carries land
   priced for the bigger one. This is the ordinary mechanism that keeps small
   developers off good sites: land clears at its highest and best use, and
   the highest and best use is bigger than your balance sheet.

**Size alone, holding everything else** (`smalllot-size.mjs`, 947 vacant
lots, two seeds, year 10, five storeys of flats at 70% coverage, pre-fix):

| lot sf | 2,000 | 3,000 | 4,500 | 7,000 | 10,000 | 25,000 |
|---|---|---|---|---|---|---|
| rentable / gross | 0.71 | 0.73 | 0.80 | 0.84 | 0.87 | 0.91 |
| all-in non-land $/rentable sf | 441 | 430 | 395 | 373 | 362 | 355 |
| NOI $/rentable sf | 22.1 | 22.3 | 22.2 | 22.5 | 22.5 | 22.6 |
| exit yield | 5.85 | 5.85 | 5.85 | 5.85 | 5.85 | 5.85 |
| lots with a positive residual | 25% | 25% | 30% | 35% | 38% | 41% |

The only size-dependent line is **plate efficiency**, the core. Rent, the
exit cap, soft cost, contingency, points and the lease-up reserve per foot
are flat in size.

## The candidates, line by line

- **Fixed or minimum costs.** None exist. Soft cost is 16% of hard,
  contingency 6%, points a share of the commitment. No construction desk has
  a minimum loan (First Harbor has a hold *maximum*). The perm minimums
  (`loanMin`) bind at takeout, not in the hurdle. If anything the game is
  generous to small jobs here. Real small projects carry near-fixed design,
  permit, legal and lender-fee minimums that are a larger share of a $2M job
  than of a $20M one.
- **The core. This was an artefact, and it is fixed.** `coreLoss` charged
  420 sf a floor (two stairs ~340, a lift ~60, risers ~20) on every storey
  of every building. A one-storey building has no stair and no lift. Under
  the 2010 ADA Standards 206.2.3 Exc. 1, a private building under three
  storeys, or under 3,000 sf a storey, needs no lift. `rentableRatio(plate,
  floors)` now reads both rules, and five storeys and up always have a lift.
  Paired on the same states, the fix lifts the best affordable small-lot
  hurdle by **1-4%** (median 0.490 → 0.500, 0.579 → 0.589, 0.540 → 0.551
  by band). It is honest and it is small. It does not explain the gap.
- **Price on a rail.** The texture floor sets the ask on most small lots.
  That is the third bid in the auction, not a clamp on a variable, and
  REALISM_AUDIT already records it as an open finding (reservation versus
  transaction price). A player who buys such a lot is paying the street's
  comparable-sales price for dirt with no building in it. The parcel panel,
  the desk and now the tape all say so.
- **Small new buildings.** Flats have no plate rent effect. Office, shops and
  sheds lose 5-8% of rent per halving of the plate below 4,300 sf (floor
  0.85). New small buildings get no class-B treatment and no cap-rate
  premium. That is not an artefact against small lots.
- **Two more low-rise lines, not changed.** `BUILD_MONTHS` starts office at
  30 months and flats at 22 for a one-storey building. Real low-rise
  schedules run 10-18 months. The lease-up reserve's size factor also only
  lengthens big schemes and never shortens small ones. Together they are
  worth about **3%** of hurdle on a small job: land carry at 12% for the
  extra year, plus the interest reserve. Both constants also drive the
  city's start-to-delivery lag, so they belong to a separate change measured
  against the cycle.

## The residual could not see the bottom of the ladder — fixed

`residualFloorChoices` priced office and flats at 8 storeys, 14 storeys and
the envelope, and shops and sheds only at two storeys. The desk can draw one
to four. On fringe dirt, that low-rise range is the only building that
covers its cost. So the desk found schemes with a positive residual on lots
where the tape said no builder bid (fake #3). At the residual's own coverage
that was 21 of 434 vacant 3-5k sf lots and 20 of 287 5-8k sf lots. Rungs 1,
2 and 4 are now in the residual, and 1 for shops and sheds.
`test/small-lot-rungs.mjs` asks the desk for every zoning-legal 1-, 2- and
4-storey scheme and requires the builder bid to cover it. It fails on the
old engine (25 lots) and passes now, and it is in `pnpm check`.

**Baseline move, attributed.** On the same states, land moves by ≤1% at
p10, median and p90, and builder-priced vacant lots go 85→85, 25→26 and
45→46 on three seeds. The residual only ever gains schemes. `BASELINE.json`
moved more than that (rentIdx office −10%, flats −12%, land.p90 −38%). That
is the re-roll the file warns about: any change to rentable feet changes
the rng path. Over 14 seeds × 25 years (ten-year means), the rent indices
before → after are office 49.4 → 51.1, flats 38.9 → 40.3, shops
31.1 → 30.1 and sheds 14.6 → 14.4, against a cross-seed range of
24-78 for office. There is no level shift. `pnpm gate` passes.

## The desk was looser than the land market — both fixed

Both made small lots look *better* to the player than the market priced
them, and both were fake #3. Neither explained the small-lot shortfall, and
fixing them makes the desk slightly less generous, not more.

**Zoning use.** `zonePermits` (R = flats; M = sheds, flats only once
industry has left and never while sheds are short; sheds on C only below
demand 45) governed the residual, the city and the rivals.
`startDevelopment` never asked it. In the core-fix run, 4 of the 10
affordable plans that cleared ≥1.0 were uses the zoning does not host (e.g.
two storeys of shops at 1.23 on an R6 lot the tape prices as flats only).

- `zoneUseBar` (value.ts) is the same rule asked of a whole programme, with
  the reason in words. A mixed stack needs every use permitted except shops
  at grade, up to the street-retail share the pro forma programmes on any
  lot (the accessory ground floor a residential overlay allows).
- `planDevelopment` returns no plan for a barred use. `startDevelopment`,
  `proposeBuildToSuit` and `startAdaptiveReuse` refuse with the reason. A
  takeover of a half-built job is vested and keeps its use.
- The desk offers only the permitted uses, names the others with the
  reason, and says that the board's variance (the Zoning section) buys
  envelope, not use. No use variance exists in the engine; the city maps
  use district by district (`zoneUse`, fringe C to M when sheds are short).
- **The rivals had the same fault.** `useForZone` weighted flats on M by how
  much industry had left, even while sheds were short, so a rival drew a
  use `zonePermits` refuses (2 starts in 3 seeds × 25 years). It now asks
  `zonePermits`. The pro forma refused those starts a line after the rolls
  were spent, so the rng path is unchanged and BASELINE moved 0 of 39.
- The harness bots pick a permitted use through the engine's rule
  (`test/permitted-use.mjs`), including `conserve` and `invariants`. The
  rule was not loosened for them. `conserve`'s crane had been building
  illegal uses on 4 of its 7 seeds (sheds on R4 lots, flats on M while
  sheds were short). All 7 now break ground on legal dirt, and every ledger
  category still moves. The bot's lifetimes re-roll: 2,699 → 2,434 months
  reconciled after both fixes, which is still above the 2,242 floor
  recorded when the crane was added.

**Site coverage: one limit per use, `MAX_COVERAGE` (proforma.ts).** The
desk let every use cover 90% of the lot. The residual held offices and
flats to 70% and shops and sheds to 85%. The plate is one footprint carried
the full height, so each limit is the share of the lot a typical building
of that use covers:

| use | limit | source |
|---|---|---|
| flats | 0.70 | NYC Quality Housing interior-lot coverage is 60-70% (R6 60, R7 65, R8-R10 70). Light-and-air and rear-yard rules hold most codes to 60-80%. |
| offices | 0.80 | Commercial districts have no coverage cap on a commercial building, but above the first storey they require a 20 ft rear yard (ZR 33-26), which is 80% of a 100 ft deep lot. A tower sets back further (40-50%, ZR 33-45), and the player can draw that. |
| shops, sheds | 0.85 | These are one or two storeys. The ground floor may run to the lot line and the upper storey takes the rear yard. Sheds give up yard to loading berths. This is a judgement between the two, and it is the residual's long-standing figure. |

The only part of the residual that changed is offices, from 70% to 80%.
Flats come down to the residual's figure on the desk. A mixed programme
takes the strictest use in it (flats over shops keep the flats' rear yard).
A standing shell (conversion, takeover) keeps its footprint. Shops and
sheds now rung at every storey up to their cap: 1 and 2. The old
`round(far / 0.7)` dropped the two-storey box on low-FAR dirt the desk
could draw.

Measured:

- **Desk against market** (`tools/smalllot-lines.mjs`, 2 seeds, year 10,
  vacant lots with a positive builder bid, zoning-legal sweep). The desk's
  best residual over the engine's was median 1.30 (p10 1.07, p90 1.90).
  It is now 1.00 (p10 0.82, p90 1.00). Five lots in 276 remain above 1.1×.
  All are 17-18 storey flats, where the desk plans against the legal
  envelope and the residual against the one the city permits
  (`infillShare`). That split is deliberate and documented at the
  residual.
- **A lot bought at the residual** (`tools/smalllot.mjs`, 3 seeds × 12
  years, H@resid). It planned at 1.022-1.037 on lots under 8k sf. It now
  plans at 0.995-1.000. `test/residual-recon.mjs` reads 1.000 at p05, p50
  and p95.
- **City-wide land, same state, two engines** (`tools/coverage-move.mjs`).
  At months 60 and 180 (3 seeds, 8,112 lot-reads), 22 lots moved (0.3%),
  all where offices set the price. At months 192, 252 and 300 (4 seeds,
  16,224 reads), 1,127 moved (6.9%). The late-run prime ground is where
  offices bid. Office-priced lots rose a median of 27.5% (p90 47.6%). The
  residual is leveraged: a plate 14% larger at the same cost per foot adds
  more than 14% to what is left for the dirt. Of the flats-priced lots, 285
  flipped to an office price-setter. The city-wide median did not move
  (141.9 → 141.8), and p90 rose 7% (1,131 → 1,210).
- **BASELINE** (`pnpm baseline:check`, 6 seeds). The rng path re-rolls (16
  of 39 moved; land.p90 +32%, affordableLotShare +12%, demolished +17%,
  employed +5.6%). Over 14 seeds × 25 years (ten-year means), before →
  after, with the standard error of the difference: land.p90 1,062 → 1,396
  (+31% ± 16%), land.med 145.4 → 145.7 (0.1% ± 11%),
  dev.affordableLotShare 0.151 → 0.165 (+9% ± 14%), rentIdx office 54.0
  → 55.9 (+3% ± 13%), flats 40.8 → 39.8 (−2% ± 7%), employed −3.5% ± 3.9%,
  demolished +10% ± 14%. Every metric is within about one standard error
  except land.p90, which is the office-land move above (same-state +7% at
  p90, amplified by the path). No rail binds more often. `BASELINE.json` is
  regenerated.

## What a small firm realistically does instead (suggested, not built)

A real $2.5M developer does not compete for dirt priced for a $10M building.
Four paths are real at this scale, and most are one step from mechanisms
already in the engine:

- **Pick the site its balance sheet can build.** A one- or two-storey
  flex/industrial box or a two-storey shop on fringe C or M dirt: cash need
  $0.5-1.8M, 12-19 months. The rare ≥1.0 affordable plans in the tables are
  mostly this. Now that the residual prices these rungs, the tape shows them
  as PENCILS rather than hiding them.
- **Bring in equity.** Real small developers bring in outside money or put
  up the land for a promote. `jv.ts` and the fund vehicle exist. A
  land-contribution JV, where the developer supplies site and
  entitlement/management and the partner writes 80-90% of the equity, is
  the standard path onto a $10M job.
- **Take the land on option, not title.** A few percent down for 12-24
  months while the lot is entitled and the equity is raised. That is the
  holder's bid, turned into a strategy.
- **Walk-up infill and ground-floor retail with flats over.** These are now
  modelled correctly (no lift, one-storey box with no core). They pencil
  where rents support them, which on this map is the better C and R streets,
  not the fringe.

# THE STREET THINNED TO TWO — entry and exit read the wrong return (Sep 2026)

`test/firms.mjs` failed on PR #165: seed 7777 ran 26 · 22 · 18 · 11 · 11 ·
10 · 8 · 8 · 4 · 2 firms by decade and 4242 ended at 3. The base (#164)
passed by one firm. The test floor was not the problem. The model was.

**Both builds collapse.** 6 seeds (7777, 4242, 11, 22, 33, 44) × 100 years,
no player, `tools/firm-flows.mjs`. #164 ran
29.7 · 27.0 · 21.3 · 12.5 · 10.0 · 8.7 · 7.8 · 5.8 · 6.0 · 5.0 and #165 ran
29.7 · 27.0 · 21.0 · 13.0 · 11.2 · 9.5 · 6.5 · 5.0 · 3.8 · 3.3. Exits were
37.8 and 42.0 per century. 72-75% of them were empty-book wind-ups (the husk
rule). The rest were arrears, mostly pe and opportunistic. Takeovers and
succession were zero in an unplayed run. Entry was 1-4 firms a decade.

**Why entry stalled.** `firmEntryPitch` multiplies leverage × product ×
thin. Product sat at 0.8-1.0 all century (a thin street has plenty to buy).
Leverage was the going-in cap over the coupon, as a share of `SPREAD_FULL`
= 1.7. That was calibrated when the spread was positive in 59.4% of months
(p50 +1.20). The cap block has since been re-levelled (it capitalises
against the index less expected inflation). Re-measured, the spread was
positive in 35.8% (#164) and 41.3% (#165) of months, median −0.48 and −0.33.
So the leverage term was zero in about 59% of months. In one #165 decade it
was zero in 98% of months, and in seed 7777's last decade in 100%. Nothing
could raise a fund in the median year.

**Why exits ran ahead.** Two faults, both measured on the husks:

- *Entrants gave their capital back before they bought anything.* A new fund
  distributed 35% a month of called capital above the $2M reserve. A
  distribution counts as "deployed", so the empty-book clock started at
  once. 72 of the 106 entrant husks had never held a deed, and 105 had
  "distributed".
- *Incumbents sold down and their committees could not rebuy.* `rivalBuys`'
  hurdle (`YIELD_OVER_COUPON`, family +1.40, core +1.10) was read against
  the same going-in-over-coupon spread. With that spread at p50 −0.4, a
  family office cleared its own hurdle in well under one month in ten. 94
  of the 145 opening-roster husks had not bought one building all century
  (median 111 months since their last purchase). They sold on the hold
  clock and were wound up with the proceeds.

**The fix: three places now read the return the business reads.**

1. **The pitch is total return over the coupon.** That is going-in yield plus
   `underwrittenGrowthPct` (the 2% contractual bump, or expected inflation
   when it runs higher). It is the same growth the cap-rate target already
   capitalises (market.ts), so there is one answer to what a buyer expects
   rent to do. A fund is sold on an IRR, and positive leverage on an IRR
   means the unlevered return beats the cost of debt. 2005-07, the biggest
   raising years on record, were raised at going-in yields at or under the
   mortgage coupon. `SPREAD_FULL` was re-anchored by its own stated method,
   the p90 of positive months: +3.53 on #165 and +3.39 on #164, so 3.5. The
   spread is now positive in about 95% of months, p50 +1.9. The raise still
   refuses when there is nothing to buy (product) and when there is no
   spread.
2. **The committee reads the same number.** A fund raised on "total return
   beats the coupon" whose committee refused anything without a going-in
   spread was fake #3. The hurdles did not move. Only the spread they are
   read against changed.
3. **A new fund recycles through its investment period.** It follows
   `FUND_INVEST_M`, the LPA the player's own vehicle runs on
   (`scheduledDistribution`). No distributions happen for 60 months after the
   close. A fund that has not deployed by then starts distributing, and the
   husk rule winds it up. That is what happens to a blind pool that cannot
   find deals.

**Result**, same six seeds: 29.7 · 28.0 · 25.2 · 18.2 · 14.5 · 13.8 · 12.8 ·
10.3 · 10.3 · 12.0. No seed ends under 7. `firms.mjs` reads 7777 as
26 · 24 · 21 · 19 · 15 · 14 · 12 · 9 · 8 · 13 and 4242 as 30 · 27 · 27 · 20
· 14 · 14 · 14 · 13 · 12 · 14. Rival purchases per century rose from 1,086
to 2,045. Arrears exits rose (pe from 26 to 73 across the 6 centuries). More
firms now buy at thin going-in yields with leverage, and more of them get
caught, which is the realistic direction. Named-firm entry is still an
output of deal flow. The street thins from an opening roster the town never
carried to about a dozen firms, and nothing floors it.

**Why #165 made it worse, and whether that is realistic.** The zoning and
coverage rule removed illegal schemes. City starts fell from 134.5 to 114.2
per century and rival purchases from 1,266 to 1,086. Exits rose by about 4
per century. The per-seed end count moved −1.7 firms (paired t ≈ −2, 6
seeds). The rival-income channel was not the cause: named firms claimed
0.5-1 jobs a century on both builds. #165 tipped a street that was already
collapsing for the reasons above, and fewer legal schemes is the correct
direction.

**Baseline.** 14 seeds × 25 years, paired, #165 → this: no metric moved at
|t| ≥ 2. The largest moves were land.med −18.5% (t −1.05), vac.office −17.6%
(t −1.48) and land.p90 +14.5% (t 0.65). Summed rail binding fell from 0.32
to 0.17. The six-seed record moves as a re-roll, because the pitch now draws
on the rivals stream in months it used to skip. `BASELINE.json` is
regenerated.

**Still open.** Merchant builders buy only land. Land has no in-place income,
so the yield committee refuses every lot that is not a distress sale, and
merchants can build only through `claimJob`. In unplayed runs, named firms
claimed about one or two city jobs a century, far below the 45-48 deliveries
a run quoted earlier in this file. A land purchase should be underwritten on
the residual (`underwriteDevelopment`), not on yield. That is not changed
here.

# THE CITY DREW EVERY BUILDING ON A 0.62 PLATE — the order book could not see commercial land (Sep 2026)

`test/orderbook.mjs` failed on PR #165. `econ.startOwed` is the order book:
square feet the space market has ordered, cleared through entitlement, and
waiting for a crane. On all six of the test's seeds it was never positive for
office, retail or industrial. Only flats ever carried a book, so every class
printed r = n/a.

On seed 9001, office vacancy sat at 0.054 and industrial at 0.025 from year 6
to year 20, on both #164 and #165. Those values are not clamps. They are the
frictional (residence-time) floors, and `rail.vac.*` does not count them,
because it watches only the 0/0.45 guard. Over the same years, office
`structTight` rose to 0.29 and real office rent rose about 30%. That is a
shortage the supply side never answered.

**The chain.** The monthly order is `devPencils × credit × sitePencil`.
`sitePencil` is the 97th-percentile appetite of the full parcel pro forma over
sampled lots (`refreshDevelopmentFeasibility`). It read 0 for all three
commercial uses in every annual sample.

Neither pro forma was at fault. The class pro forma cleared: `devPencils`
for office ran 1.0-3.0. The parcel pro forma also cleared where it should:
`landRead` showed office as the highest and best use (the builder bid wins,
on an office scheme) on 54 vacant lots of seed 9001 at year 18. Industrial
held that position on 116-167 lots of seed 9005, and retail on up to 51 lots
of seed 9002. On every one of those lots, the residual's own scheme plans at
exactly 1.00 in `underwriteDevelopment`.

**The fault is fake #3: one quantity, two answers.** The residual prices dirt
on a building at the use's coverage limit (`MAX_COVERAGE`: flats 0.70,
offices 0.80, shops and sheds 0.85; before #165 the figures were 0.70 and
0.85). Every autonomous path drew a flat 0.62 plate instead: the sampler,
`startCityJob`, `tickTeardowns`, the rivals' `startOwnJob` and `claimJob`. So
every autonomous scheme paid for land priced on a building 13-37% bigger than
the one it drew.

The table counts lots that cleared under each plate, on the same lots (seeds
9001/9005/9006, years 18-21, lots where that use is highest and best):

| use | clears at 0.62 | clears at the use's own plate |
|---|---|---|
| office | 0 of 54; 0 of 22 | 7 of 54; 11 of 22 |
| industrial | 0 of 116 | 54 of 116 |
| retail | 0 of 5 | 5 of 5 |
| flats | 1-4 of 94 | 7-24 of 94 |

The lots that still fail are those where the residual prices more floors than
`cityInfillCap` allows on that lot. That is the known infill-share seam, and
it is documented at the residual. Letting the sampler draw a one-storey shed
added nothing. #165 widened the office gap by moving the residual from 0.70 to
0.80. That is why the office book that #164 formed on some seeds disappeared.

**The fix.** `cityCoverage(use)` in dev.ts returns `maxCoverageFor(use)`, the
same limit the residual and the desk read. It now sets the plate in the
sampler and in every autonomous start path. `cityInfillCap` (height) and the
player's desk are unchanged.

**Same state.** `tools/plate-move.mjs` takes the old engine's state and asks
both engines for `sitePencil`, on the 6 baseline seeds at months 60, 180 and
300. The number of reads with pencil > 0:

| use | old | new |
|---|---|---|
| office | 0 of 18 | 6 of 18 |
| retail | 0 of 18 | 4 of 18 |
| industrial | 0 of 18 | 2 of 18 |
| flats | 7 of 18 | 15 of 18 |

No pricing function reads the city's plate, so `landRead` is identical on
identical state. Every land move below therefore comes through what got
built.

**Paired, 14 seeds × 25 years.** The baseline metrics were run on two
engines that differ in one line: "old" has `cityCoverage` returning 0.62.
Figures are before → after, ± the standard error of the difference.

- **Supply now answers the shortage.**
  - `occGap.office` fell from 2.20 to 0.82 (−62%, t −3.4, lower on 14 of 14
    seeds).
  - `vac.office` rose from 0.057 to 0.083 (t 2.7). It is off the frictional
    floor and still under the 0.115 natural rate. `vac.retail` rose from
    0.055 to 0.076 (t 2.1).
  - Floor area rose 5.6% ± 2.0%. Buildings rose 1.6%, higher on 13 of 14
    seeds.
  - Real office rent fell 18% ± 11% (t −1.7) and flats fell 7.5% ± 4.8%.
  - On the 6 baseline seeds (`tools/plate-move.mjs`, paired), office carried
    a book in 23-58% of months on 5 of 6 seeds, against 0 on all 6 before.
    Retail carried one on 6 of 6 seeds and industrial on 3 of 6.
- **Land got cheaper.** `land.p90` fell 46% ± 7% (lower on 14 of 14 seeds),
  the median 22% ± 9% and p10 23% ± 11%. Lower rents mean lower residuals.
  The builder-priced prime lots are now built on instead of standing at
  their residual. `dev.affordableLotShare` fell from 0.171 to 0.112
  (t −2.8) for the same reason: the lots a builder can pay for get used up.
- **Occupancy follows vacancy.** `roll.commercialOcc` fell from 0.871 to
  0.855 and `deadLegShare` rose from 0.058 to 0.066.
- **Unchanged.** Employment (+2.2% ± 3.1%) and population did not move. The
  rail binds stay near zero.
- **Demolitions fell 15%.** A crane now finds greenfield dirt where it used
  to have to tear something down.

`BASELINE.json` is regenerated.

**A balloon fault the new path exposed.** Under the new build, the levered
bot in `pnpm gate` reached a filed balloon that the coupon pull-back
returned to notice 15 months past maturity. The same pull-back exists in
both `tickWorkouts` and the July docket. Now a matured note that is past its
holdover year gets the holdover decision instead: the one extension if it is
unused, otherwise it stays filed. `test/balloon-holdover.mjs` scenario C
covers both code paths, with a control case inside the holdover year.

# BUILDERS COULD NOT BUY DIRT, FUND A JOB, OR PRICE THE HEIGHT THEY WERE ALLOWED (Sep 2026)

Three faults recorded as open at the end of "THE STREET THINNED TO TWO" and
"THE CITY DREW EVERY BUILDING ON A 0.62 PLATE". Instruments:
`tools/rival-dev.mjs` (starts and deliveries by named firms against the
anonymous city, vacant lots bought by the street, per century of an unplayed
run), `tools/claim-gates.mjs` (which of `claimJob`'s gates each building firm
fails on every city start), `tools/land-tape.mjs` (every vacant listing, who
priced it, whether its residual scheme clears at the ask),
`tools/envelope-seam.mjs` and `tools/envelope-move.mjs` (the residual's height
against the city's on the same lot; land prices on one state under two
engines).

## What the street was actually building (before, 6 seeds x 100 years)

The earlier note said named firms took "one or two city jobs a century". On
this engine that is true of **building on their own land** (`startOwnJob`):
0.17 starts a century. Claims of the city's own pipeline (`claimJob`) ran
10-90 a century (mean 37.7), so named firms delivered 6.7-32.8% of the city's
buildings (mean 19.0%). Vacant lots bought by the street: 19 a century, 3 of
them by developers and **none by a merchant builder**. The three opening
merchants sold their opening books on the hold clock by year five, could not
fund a job and were wound up as empty books inside the first decade.

Why, in order:

1. **Dirt was judged on its yield.** `rivalBuys` read every listing's
   going-in yield plus growth over the coupon. A vacant lot yields nothing,
   so the spread was the whole coupon below zero and every committee refused
   every lot that was not a distress sale.
2. **A firm with a pencilling lot never looked at it.** `startOwnJob` put one
   site a month in front of the committee, chosen on demand and
   densification. Over 30 years of seed 7777, 2,987 of 3,236 picks were
   worn buildings whose replacement did not pencil (22 cleared), so dirt
   that did pencil was never underwritten.
3. **The equity cheque ignored the firm's own funding.** A groundbreak's
   first draw had to come out of the operating account alone, while the same
   firm drew its corporate line for an acquisition (`rivalBuys`) and a
   balloon. Over 40 years of seed 7777, 170 of the 307 firm-job pairs that
   failed on cash would have been covered by the line.
4. **A deal-by-deal sponsor had to write all of a job's equity.** This file
   already said a merchant builder "syndicates each job and dissolves it at
   the sale" (RECALL). Nothing acted on it. The median day-one cheque was
   $6.0M against a median builder account of $1.3M.
5. **The dominant gate is size, and it stays.** `projectCost <= 0.9 x AUM +
   5 x cash` failed 472-508 firm-job pairs in 40 years, more than cash. The
   median city job is $39-43M and the roster's builders are $3-9M shops. This
   is the guarantor test a construction lender applies to a sponsor (net
   worth and liquidity against the loan), so it is not relaxed here. It is
   why merchants remain scarce: a merchant sells its buildings by design, so
   its AUM is near zero between jobs and it only qualifies for the city's
   smallest jobs.

## The fixes

- **Land is bought on the residual.** A firm that builds (BUILD_APPETITE >
  0) prices a vacant lot on the residual's own scheme (`landRead`: highest
  and best use, `zonePermits`, the use's MAX_COVERAGE plate, the lot's height
  cap), planned at the ask on the desk every autonomous start uses
  (`underwriteDevelopment`: the construction desks' terms, the trade's margin
  in the required yield). It clears when the scheme clears at the price,
  that is, when the ask is at or under the residual. Its fit is the
  yield-on-cost cushion over the required yield, in the points the yield
  committee reads. A firm that does not build keeps the yield test.
- **Dirt bought on the residual is built on the residual's scheme.**
  `startOwnJob` builds a vacant lot's HBU scheme (use, floors, plate) rather
  than a use drawn from the zone table, and lots whose builder bid sets the
  price are underwritten before any teardown.
- **One funding rule.** `claimJob`, `startOwnJob` and the JEV groundbreak
  test and draw the corporate line (`lineDrawFor`, `drawLine`) exactly as
  `rivalBuys` does.
- **Deal-by-deal equity.** Merchant builders and developers syndicate each
  job: the firm writes a 10% co-invest (`SPONSOR_COINVEST`, the "90/10 JV";
  5-10% is the range institutional LPs require of a developer partner) and
  outside investors write the rest, including their share of every later
  capital call. The sponsor's own land or building counts as its in-kind
  share. At a sale the investors take their capital and FUND_PREF first, then
  their share of the excess after FUND_PROMOTE (`jvLpTake`). The pref and
  promote are the ones the player's own vehicle runs on. Every settlement
  (`rivalBuys`, `sellToOutsider`, the player buying from a firm,
  `transferDeed` at a price) and the disposal decision (`disposalNet`) read
  the same take. A deed that leaves any other way (foreclosure, deed in lieu,
  an orphaned frame) takes the investors' equity with it. Not modelled: the
  investors' share of operating cash between delivery and sale. The Jev
  ledger identities carry the investor flow as `partners`.
- **JEV builders** drew a flat 0.62 plate in both the option list and the
  groundbreak. They now draw `cityCoverage(use)`, like every other
  autonomous start.

## One lot, one envelope

(History. The limits this section is about are gone: since 2026-12-22 a building's height is
set by what each floor costs and earns and by what has really been built, at most 24 times as
tall as it is wide and 163 floors. `one-envelope` and `small-lot-rungs` tested the limits and
went with them; `engine-rs/tests/height.rs` now holds the builder's search to every height.)

The residual priced every lot on the town's median buildable share of the
legal envelope (`infillShare`). Every autonomous start is held to the lot's
own cap (`cityInfillCap`: the block's cornice datum plus the market's push).
On seeds 9001/9005 at years 10 and 18, the residual's scheme was taller than
the cap on 2-13% of builder-priced vacant lots, and cut to the cap it planned
at hurdle 0.925-0.99 at the land's own price. The land was priced for a
building nobody would be permitted to put up. The teardown desk also read
maturity 1 while every other path read month/780, so one lot had two heights
depending on which crane asked.

- `heightCapFloors` (value.ts) is the rule, moved unchanged out of
  `cityInfillCap`, which now wraps it. `townMaturity` is the one maturity.
- `resolveRec` stamps each record with its block's cornice datum
  (`corniceDatum`, memoised per state) and the town's maturity. The residual
  caps each use's envelope at `heightCapFloors x MAX_COVERAGE[use]` on those.
  `infillShare` is only the fallback for a record nobody resolved.
- The player's desk still plans against the legal envelope. Above the cap is
  the discretionary review the city buys with `entitlementPremium`, and the
  residual does not price that option.
- `test/one-envelope.mjs` (in `no-playtest`) requires every builder-priced
  vacant lot's scheme to fit its cap. It fails on the old engine (14 lots)
  and passes now (0 of 291). `residual-recon` still reads 1.000 at p05, p50
  and p95, and `small-lot-rungs` passes.
- **Same state, two engines** (`tools/envelope-move.mjs`, seeds
  9001/9005/9006 at months 60, 180, 300): 5-205 of 1,352 lots move per read,
  both ways (moved lots p10 0.77-0.90, p90 0.95-1.20). The city median does
  not move, and p90 falls 0-2%. Where the cap now sits between the old rungs
  the winning scheme is often the cap itself, so the residual now builds to
  the height the city permits.
- Cost: `resolveRec` now always copies the record. A 20-year run is about 5%
  slower.

## Result (6 seeds x 100 years, no player, before -> after)

| per century | before | after |
|---|---|---|
| city jobs claimed by named firms | 37.7 (10-90) | 58.7 (27-81) |
| named firms building on their own land | 0.17 | 2.7 |
| share of city deliveries by named firms | 19.0% (6.7-32.8) | 25.7% (15.1-36.9) |
| vacant lots bought by the street | 19.2 | 64.0 |
| living firms at year 100 | 9.8 | 10.2 |

Seed by seed, the claims and delivery share are re-rolls: they rose on 4 of 6
seeds, and the paired t is about 1.5 for both. Own-land starts and land
purchases rose clearly. Most lots go to pe and opportunistic funds, which
both build. Family land buys (12 -> 85) are distress lots taken on the
unchanged yield test. Merchant builders still barely exist after the first
decade (1 lot, 2 own starts across six centuries), for reason 5 above. That
is the open finding: a merchant's capacity is its equity and its investors,
not a book of buildings it sells by design. The honest fix is a
sponsor-covenant test (net worth and liquidity against the loan) that
replaces the AUM rule for every builder, and it is not made here.

`firms.mjs` passes. Seed 7777's decade series ran 26 · 26 · 16 · 15 · 18 ·
15 · 12 · 6 · 11 · 5 (end 5, previously 13). 4242 ended at 11 (previously
14). Across the six seeds above, end-of-century living firms did not fall
(9.8 -> 10.2). `conserve` reconciled 2,399 months with every category
exercised (floor 2,242).

**Baseline.** 14 seeds x 25 years, paired (`tools/baseline.mjs` with
`SEEDS`/`ENGINE`/`DUMP`, then `tools/baseline-paired.mjs`): no metric moved
at |t| >= 1.4. The largest moves were city.buildings +0.5% ± 0.4% (t 1.39),
dev.affordableLotShare −9.8% ± 10.4%, land.p90 −9.9% ± 14.8% and land.med
−1.9% ± 7.9%. No rail binds more often. The six-seed record re-rolls (21 of
39 metrics moved by more than 0.5%) because the rivals stream now draws in
months it used to skip. `BASELINE.json` is regenerated.

# NO SHEETS, NO STYLES — the old firm removed (competitor rebuild step 10, Dec 2026)

Every firm on the street is a business with its own money and its own mind,
and nothing else. The record is COMPETITORS_REBUILD_PLAN.md §19; what it
means for the economy:

- **Founding.** A firm is founded from its kind of money and its capital
  (`foundMind`), at the opening, at a raise, in the foreign wave and for a
  land fund. Nothing is cast: no 1-100 sheet, no profile, no style, no
  thesis. A REIT and a private owner-operator hold the class they were dealt.
- **Its money decides its clock and its partners.** Recall, syndication and
  "is an investor vehicle" read how the money is pooled (CAPITAL `pool`
  [D]); the hold clock is the mandate's planned hold; the ticket comes from
  the team; firm loans amortise on their product's schedule.
- **Its numbers decide its price.** A firm's ask is its own number; a
  take-private asks the book's keep value plus its cash; a raider is a firm
  whose mandate and numbers buy the company; a platform sale happens on gain
  from trade; mergers happen by box; the holdout's price is the assembler's
  assemblage gain; private credit comes from the cheapest willing lender at
  its own rate; a firm's coupon is its loan's.
- **The market reads the street.** Market appetite is the street's dry powder
  over its expanding median, not a neutral constant.
- **Gone with no replacement:** feuds, the grudge score, the hidden backer,
  successions (firm principals have no age, see "NO AGE" below) and the
  seller-kind tables (a private seller's floor is its own situation,
  `holderFloor.ts`).
- **Measured:** mechanism audit coins 23 → 13, draws 232 → 156, unsourced
  248 → 213, ledger 4 (against S0, the main before step 10).

# FIRMS ONLY — no people, by owner decision (supersedes the section below)

The owner's call: there are no people in this game, only firms. The staff
desk was a skeleton the owner did not want in the game yet, and the four
person traits (Deal sense, Bandwidth, Rigor, Access) were the wrong base for a
competitor. So:

**Removed.** `staff.ts` (payroll, hiring pool, capacity, poaching, the leasing
team handoff), `people.ts` (the player principal, competitor principals,
careers, founder people), the Staff page, PersonCard and the People lookup.
Spinouts stay, as firm events: a team leaves a competitor and raises.

**What it costs and why that is honest.**
- *Management.* Buildings run at the market's professionally-managed
  standard: the stamps that moved controllable opex, renewals, leasing odds,
  rent and tenant care, and the construction-manager factor on site risk, are
  gone. Each was 1.0 at a mid principal; the spread around it came from a
  person who no longer exists.
- *Overhead.* The office is whole again in G&A: the fixed base plus 0.28% of
  gross asset value. The staff split had cut the player's proportional rate to
  55% on the promise that salaries would carry the rest; with no payroll that
  was management for free. Competitors were already charged the full rate in
  their own tick, so the league table now measures both sides one way, and the
  owner and competitor statements (`ownership.ts`) print the same rate the
  cash pays. Since 2026-12 the asset managers and the buyers are on the payroll
  beside it, for you and for competitors alike (`month/staff.rs`): one manager
  for every 16 buildings past the first 16, one buyer for every 6.5 purchases a
  year past the first 6.5.
- *Competitor bidding.* The principal temperament weight on contested tape
  sales is gone. Firm-level differences come from each firm's own mind
  (its kind of money, mandate, edge, beliefs, team and book), founded from
  its capital with no trait sheet (competitor rebuild step 10,
  COMPETITORS_REBUILD_PLAN.md §19; the 1-100 sheet of COMPETITORS_PLAN.md
  is deleted).

Old saves strip every removed field on load (`migrateFirmsOnly`).

---

# NO AGE, NO MORTALITY — removed by owner decision

The owner's call, explicit and final: *"remove the age from everything … in
this game, everyone doesn't die so age doesn't matter."* Nobody in the game
has an age, a birth year, a death date, an estate or an heir. That covers the
player, staff, and every rival principal.

**Holders' principals excepted** (competitor rebuild step 8, PR 8.06): the
people behind a private register holder — a family, its partners, its heirs
— have lives on the SSA 2022 period table scaled to the mortality of the
families that own investment property (Chetty et al. 2016), see
`src/engine/life.ts` and `src/engine/holderLife.ts`. Their deaths step a
deed's basis up (§1014), so they set how much of a deferred gain a holder's
floor expects to pay (`holderFloor.ts`, the lock-in). The player, staff and
firm principals still have no age.

**Removed.**
- `estate.ts` is deleted. That takes out the opening age paired with the
  bankroll (`START_LIFE_CHOICES` / `lifeForCash`), the player's 70–105 death
  draw, the 40% estate tax over the exclusion, the step-up at death, §6166
  instalments, the `estateDue` attention item, continue-as-heir, and the
  closed-career card.
- From `people.ts`: `bornM`/`diesM`/`diedM`, the SSA period life table, rival
  principal mortality, and the rival estate sales it caused (up to six
  buildings listed as distress at 0.78–0.93 of value, then an heir seated).
- From `takeprivate.ts`: the `succession` situation. A founder aged 70 or more
  with nobody behind them used to put a healthy firm in play, with the
  premium capped at 1.03.
- From the UI: the age text on the start screen, the Age, Born and death-clock
  rows on PersonCard, the estate-tax desk, the career card at succession, the
  "Succession clears the name" line on the fund desk, and the principal's age
  on the street table.

**What replaced what.** No new numbers were added. Each age-driven trigger now
falls back to a non-age driver that already existed:
- *Family firm sells the company.* This used to happen "at succession or in
  trouble". It is now distress only (in arrears), using the distressed price
  that already existed (0.90 of property equity). A strained family still
  refuses.
- *Take-private situations.* Only `distressed`, `strained` and `healthy` are
  left. A firm comes into play only for the existing non-age reasons.
- *Rival estate listings.* Not replaced. Stock still reaches the tape through
  holder exits (`owners.ts`, which use flat per-holder hazards, not ages),
  fund-life and merchant exits, receivers, and voluntary listings. The
  register's `estate` holder kind stays. It is a legal form the deed is
  already held in on day one (executors and beneficiaries), and settling it
  runs on the existing flat 3%/yr hazard. No person dies to produce it.
- *Career seeds.* Previously `(age − 22) × 12 × 0.55` months. They are now
  years in the business directly, over the same spans the age draws fed:
  rivals 16–50, hires 6–33, and register heirs 6–26. The register keeps its
  owners-stream draw, so that stream is not re-rolled. The player opens with
  18 years, which was the old default principal's track record. The bankroll
  no longer buys or costs experience.
- *A failed fund.* `fundFailedM` used to be cleared by succession. It is now
  permanent, because there is no new name to clear it.

**Saves.** `migrateNoAge` (save.ts) runs on every load. It strips
`startAge`, `estateDue`, `careers`, and `bornM`/`diesM`/`diedM` from the
principal, rival principals, staff, pending hires, the hire pool and founder
bids. An estate bill still owing is dropped. `SAVE_VERSION` does not move,
because this is a field strip and not a break to the ground.

**Baseline, attributed.** The same states were run on two engines and paired
(`tools/baseline.mjs` with `SEEDS`/`ENGINE`/`DUMP`, then
`tools/baseline-paired.mjs`), on 24 seeds × 25 years. One metric moved at
|t| ≥ 2: `roll.deadLegShare` fell 3.9% ± 1.6% (t −2.4, down on 19 of 24
seeds). `roll.commercialOcc` rose 0.5% ± 0.3% (t 1.9). Both point the same
way, and the cause is consistent: there are no more batches of up to six
rival buildings listed at an estate haircut, followed by a change of hands
and a re-letting. On the first 12 seeds, `city.floorAreaM` read −2.8%
(t −1.9). On 24 seeds it read −1.2% ± 1.2% (t −1.0), which makes it a
re-roll. Every other metric was within |t| < 1.7, and no rail binds more
often. peopleRng now takes fewer draws (no death draws), so names and
attributes re-roll. The economy streams are untouched apart from the removed
estate listings. `BASELINE.json` is regenerated on the six standard seeds
against this attribution.

**firms.mjs passes, and the street is no thinner.** Decade series before →
after:
- seed 7777: 26·26·16·15·18·15·12·6·11·5 → 26·24·21·20·16·10·14·13·12·6
- seed 4242: 30·28·28·14·16·15·12·12·12·11 → 30·28·27·14·14·16·15·19·16·16

Rival principal deaths never ended a firm (an heir always took over), so
removing them does not remove a firm exit. ECONOMY.md's firm-flow section
above already counted "takeovers and succession" as zero exits in an
unplayed run.

# A SHORTAGE THAT DID NOT PRICE, AND A CITY THAT COULD NOT BUILD — fixed, one thing left open (2026-10-08)

Measured first over four 50-year worlds with no player (`advanceMonth`, one
row a month): every class sat on its vacancy floor (`residenceVac`) in 55-67%
of months, with looking demand 2% over stock and `structTight` 10-25%. Real
asking rose 0.2-2.5%/yr while pinned — no faster than a balanced market —
while soft markets fell 1-6%/yr. Four causes, all in the same loop:

1. **The city threw away the scheme that paid for the dirt.** `startCityJob`
   picked the lot with the best builder residual and then rolled a use off the
   zoning table and sized it off a young-town fraction. 97-98% of city
   groundbreaks failed the desk (median hurdle 0.40-0.64); every one that
   cleared was the lot's own scheme. Orders ran 1-4.5% of stock a year,
   deliveries 0.0-0.6%. **Fix:** build the residual scheme (use, floors,
   plate) when it pencils at the dirt's price.
2. **The shovel searched a third of what the pencil assumed.** `sitePencil`
   is the P97 of 36 *vacant* lots; the picker drew 36 parcels from the whole
   map and discarded the standing ones (~12 lots). **Fix:** examine 36
   eligible lots, with a draw cap.
3. **The rent equation refused to price a shortage on the floor.** The
   shortage branch was zero on the pin and scaled by room-above-friction near
   it; asking carried 35% of CPI there; stored pressure bled 10% a month.
   Each was added because a pinned rent compounded when supply never came.
   **Fix:** the shortage branch (this block's own 0.045 coefficient) applies
   wherever the market is short; full CPI in a firm market; no bleed. The
   level is held by the income anchor and `affordEff`.
4. **Construction cost chased office rents.** A catch-up pulled `costIdx`
   toward the office asking level (22-63% of months), so a shortage's margin
   went to the cost index. Underneath it the base drift was *expected*
   inflation with no labour share, so real cost slid 0.5-0.7%/yr whenever the
   trades were not fully booked — the catch-up had been propping that up.
   **Fix:** catch-up retired; cost drifts on realised inputs, 45% wages
   (RSMeans / BLS on-site labour share) and 55% CPI, plus `heat`.

Measured after (4 worlds, 50 years): real asking while pinned 2.0-3.2%/yr;
real rent overall 0.6-1.1%/yr; rent/wage 0.82-1.03 at the end; real
construction cost 0.86-1.11x. Paired against `39a191b` over 16 seeds x 300
months (`tools/baseline-paired.mjs`): office vacancy 6.8% -> 9.2%, retail
7.0% -> 9.3%, industrial 3.4% -> 5.9% (natural 11.5 / 8.5 / 7.0); months
on the residence floor down 24-43%; buildings +2.0% (t 5.5).

**The cost, stated plainly.** Jobs and population -5% (t -2.7): dearer
space rations demand, as it should, but it is a headline number down.
`dev.affordableLotShare` -24%: land re-prices on the higher rents.
`test/rent-anchor.mjs` (readiness) now breaches over a century: median real
office rent 1.1-1.4%/yr against its -1..+1 band, rent-to-income 1.22-1.26x
against 1.15 on three of four seeds. Its "pinned" clauses read
`frictionFloor`, which vacancy no longer touches, so they pass vacuously —
that harness needs to read `residenceVac`. The bands were NOT moved.

**What is still open.** Supply is still short of demand (stock ~0.7%/yr
against jobs ~1.1%/yr), and the reason is now location: of the best of 36
vacant lots the city examines, 49-83% carry no scheme worth building at all
(builder residual <= 0). The land a growing town has left is the fringe,
and fringe rents (`LOC_SPREAD` minimums 0.40-0.62 of the city index) do not
cover construction there. Whether demand spreads outward fast enough as the
core fills is the next question — MDGA phase 2's spillover measured small.
That is why a shortage lasts a century and the office band breaches.

Also fixed on the way: `landSales` (the MDGA land tape) listed lots in a
named firm's book as anonymous private sales, so the player could buy a deed
a rival already held (invariants, syndicator seed 4000).

# THE LABOUR MARKET HAD A WALL — replaced with flows (ECON_REALISM_PLAN phase A, 2026-10-08)

`jobs = min(wanted, labour force x 0.972)` put local unemployment on exactly
2.80% in 8-48% of months (rails: 38.6% of calls at the bound), and at exactly
2.80% at its lowest in every world. Participation was a constant 0.58.

Now employment is a stock moved by flows: separations at 2.6% a month (CPS,
Shimer 2005), openings = unfilled positions + replacements, hires = the
job-finding rate x searchers, with the finding rate rising in tightness at the
square-root matching elasticity (Petrongolo & Pissarides 2001) and saturating
below one. Its one parameter is solved from the opening steady state, not
tuned, and lands the opening job-finding rate at ~47%/month against ~45% in US
data. Participation moves 0.3 points per point of unemployment over a year
(Erceg & Levin 2014). Unfilled openings pull movers at ln2/36 a month
(Blanchard & Katz 1992 half-life).

A plain Cobb-Douglas matching function was tried first and REJECTED: past
about twice as many openings as searchers it hires every searcher, which put
unemployment on s/(s+1) = 2.52% in 10-27% of months — a new floor made of the
formula.

Measured (4 worlds x 50 years): unemployment min 2.9-3.6%, median 3.5-4.5%,
max 7.4-13.8%; no value holds more than 1.8% of months; participation
56.3-58.7%; nominal wage growth when unemployment is under 3.5% runs
4.1-5.4%; the wage-unemployment correlation is -0.34 to -0.76.

# THE CYCLE WAS A CLOCK — now it comes from the city's industries (ECON_REALISM_PLAN phase B, 2026-10-08)

Three layers of clocks drove the cycle: the city phase (a random countdown
that then SET job growth by label), a boom/steady/bust clock per property
class (`sectorPhase`) and one per trade (`industryPhase`). Measured: 52-71%
of local recession months fell while the nation was not worsening, and a
"recovery" averaged falling jobs on two of four worlds.

Now (B1) each of the ten trades follows national employment by its own beta
(BLS recession declines by industry), grows at its own long-run trend (BLS
CES), and takes hazard-drawn shocks with an 18-month half-life sized to move
a unit-volatility trade 4-12% of its local employment. Local-serving work
follows the export base with a 12-month half-life at Moretti's (2010)
multiplier of 1.6. National payrolls move 1.5% per point of unemployment
(2008-10). The phase is dated from the result like NBER dates a cycle. (B2)
Office and industrial demand follow their own tenant trades' employment
relative to the city; a class's momentum is its driver's growth against its
own five-year normal, so a class booms because its tenants are hiring.

Two first cuts were REJECTED on measurement: shocks scaled linearly with
volatility halved a tech sector in a decade on one world (one local
downturn of 161 months with 17% national coincidence); and one-for-one
national transmission left a city flat through a 6-point national
recession because trend growth cancelled it.

Also retired: the "monetary era" block, whose rate scares and surprise cuts
were printed as news but overwritten by `tickNation` every month — the loan
index never read them.

Measured (4 worlds x 50 years): 3-6 local downturns, 11-19% of time,
62-98% coinciding with national recessions (US: ~13% of time since 1950);
expansions 2-15 years with no built-in end; job growth positive in every
recovery. Months on the vacancy floor: retail 23% -> 7%, multifamily 61% ->
53%, industrial 51% -> 38% (B1 -> B2); real rents -0.1% to +0.7%/yr.

# PEOPLE WITH AGES, AND A WORKFORCE THAT COSTS SOMETHING (ECON_REALISM_PLAN phase C, 2026-10-08)

Natural increase was a constant 0.016% a month for a population with no ages.
Now three groups (Census 2020: 22 / 61 / 17) with US vital rates: births 11
per 1,000 to the working-age group (CDC NVSS), deaths 0.3 / 3 / 45 per 1,000
(CDC age-specific), ageing over 18 and 47 years, movers 75 / 20 / 5 by group
(Census CPS mobility). Participation reads the age mix (80% of working-age,
19% of over-65s, BLS CPS); apartment demand reads adults, who form
households. Measured: the 65+ share rises 17% -> 22-23% over 50 years (the
Census projection for the US is ~22% by 2050) and participation drifts to
56-57% with nothing telling it to.

Two corrections to phase B came out of measuring this:
- The cycle is dated off PAYROLLS (last month's filled jobs), as NBER dates
  one, not employers' demand: "recession" months showed rising jobs on three
  of four worlds.
- A dear workforce is hired less. Employers compare local pay with the
  national wage path (expectations plus productivity, no local tightness)
  at elasticity 0.5 (Hamermesh 1993 surveys -0.15 to -0.75; a firm that can
  hire in another city sits in the upper half), through a two-year average.
  Without it unfilled openings ran to 7-17% of the labour force (US maximum
  ~7.4%) and a national recession only trimmed vacancies.

Measured after (4 worlds x 50 years): 4-8 local downturns, 8-15% of time,
57-86% coinciding with national recessions; payrolls fall in every recession
and rise in every recovery; unfilled openings peak at 7.6-10.9%.

# LOCATION: STATIONS WERE WORTH HALF THE TOWN, AND THE REST PAID FOR THEM (phase L, 2026-10-08)

Measured on seed 1: lots vacant at the opening lost demand 28 -> 13 over 30
years, and by year 30 86-91% of vacant lots (38-45% of all lots) sat on the
location multiplier's floor (`LOC_SPREAD.min`). Decomposed, the block-demand
centre rose 12-14 points, mostly from transit: stations were inside the
centring, so a line near the core lifted its blocks and marked every other
block down by the mean. Three changes:

1. Civic works are added after centring — a line improves the places it
   serves and does not make the others worse (Gibbons & Machin 2005).
2. Civic lifts are sized to the evidence: a station was 16-26 points (about
   +50% rent at an ordinary address); the meta-analysis of 57 studies
   (Debrezion, Pels & Rietveld 2007) puts it at ~16% commercial, ~4%
   residential, so a station is 4-8 points, a park 2-4 (Crompton 2001), a
   bridge 3-7. Uncentred at the old size, 14% of blocks rode the drift cap.
3. The centre is weighted by land area, not land value, so the dearest
   blocks no longer set it. (Measured alone this moved little; kept because
   an acre that did not change should not be marked down.)

(Superseded 2026-12-31 for 1 and 3: works come off the average again, and
it is taken over the feet the town opened with. See the last section.)

After: fixed vacant lots' median demand 28 -> 21 (was -> 13); lots on the
floor 22-32% (was 38-45%); blocks on the drift cap 2%; median block drift
+2.8.

**Still open.** 57-74% of vacant lots end on the floor, and 14-42% start
there: the generator puts the fringe below the multiplier's minimum at the
opening, so `LOC_SPREAD.min` is in effect the price of fringe space (0.52x
the index for flats, 0.40x for offices), not a guard. Whether those ratios
are right for a town 1.0 x 1.7 km across is the calibration question the
location model needs next; it is why fringe land still rarely pencils.

# THE EDGE OF TOWN STAYS EMPTY — and the floor is not why (measured 2026-10-08, no change shipped)

57-74% of vacant lots end on the location multiplier's floor, and the
floors (flats 0.52, offices 0.40, sheds 0.62) are wider than the spreads the
code's own comment states. Two fixes were built and measured, and both were
REJECTED:

- **Floors at the stated spreads** (flats 0.87, offices 0.98, sheds 0.86):
  supply unchanged; offices lost nearly all location premium (98% of office
  lots on the floor, prime 1.43x); a fringe garden-apartment scheme still
  needed 0.94-1.00 of the city's rent to cover construction on free land.
- **A pivot solved so the stock's multiplier averages 1.0**: conceptually
  right (the index would then BE the average rent), but the curve is convex
  and floored, so the stock currently averages above 1.0 and the fix reprices
  every typical building down by that gap; the life company's quote share fell
  from >= 8% to 5% (test/advance.mjs). A citywide repricing, to be decided on
  its own.

**The finding.** At the city's AVERAGE location, a new apartment scheme is
worth about 1.00-1.09x its full cost including the developer's margin, on free
land, across twenty years. So only above-average dirt can ever pay for land.
Glaeser, Gyourko & Saks (2005) find prices at construction cost only in
elastic-supply metros and well above it (1.5-2x+) in constrained ones; this
city is constrained (classes sit on their vacancy floor 30-50% of months). The
edge of town is a question about the rent LEVEL against replacement cost —
the income anchor and the opening calibration — not about the spread.

# THE RENT LEVEL: what was holding it, and what was not (2026-10-08)

Asked to let a short, growing city's rents settle above replacement cost.
Measured first, and the obvious suspect was innocent:

- **The income anchor was not binding.** Rent-to-income starts at 1.0 and
  falls from there (0.4-0.9 of the opening by year 30-50), so the anchor's
  sustainable premium was never the ceiling. Its premium rule was still wrong
  in principle and is replaced: each class keeps a decade's memory of how
  short of space it has been — on the vacancy floor, how much demand the city
  cannot house (`structTight`, 10% of stock = fully short); off it,
  availability against natural — and a fully short city sustains +60%
  rent-to-income, about the spread between the most supply-constrained US
  metros and ordinary ones. The old rule refused to grow the premium while a
  class sat on its floor ("earned by demand, not by a supply failure"), which
  is backwards: a supply shortfall is what holds price above cost
  (Glaeser & Gyourko 2005; Saiz 2010). The city-class haircut is gone.
- **The leak was the escalator.** Asking rents escalated on EXPECTED
  inflation, anchored near 2%, while the city's own price level ran 0.3-0.8
  points a year faster (realised CPI 1.9-3.8%/yr against expectations of
  1.6-2.4%). Firm-market asking lost ground to its own currency every year.
  It now reads the city's realised trailing-year CPI, as a lease's CPI clause
  does; the soft-market gate is unchanged.

Measured (4 worlds x 50 years, mean): months on the vacancy floor office
36% -> 22%, multifamily 61% -> 46%; multifamily stock growth 0.92 -> 1.09%/yr;
real rents office +0.4, retail 0.0, multifamily +0.3, industrial -0.7%/yr
(industrial was +0.3; to be read against the paired baseline before trusting).

**What sets the level, then.** Supply at the margin: whenever the best
remaining lots pencil they are built, and only 5-10% of vacant lots do at any
time. Rents rise in a shortage (2-3%/yr real on the floor) until tenants
economise on space and households move out, and the edge of town waits — a
constrained-city equilibrium, now with a premium that can build while the
shortfall lasts.

## Assembly: where to find it, and the loans on the lots (2026-10)

Reported from play: an owner of two lots that plainly touch could not
assemble them. The engine had `assembleLots` all along; two things stood in
the way. The action lived at the foot of the Build tab's land desk and behind
a Portfolio row button, and it refused any lot carrying a loan ("pay it off
first") — which is most lots, because land is usually bought on a land loan.

- **Where.** A lot's own card now says, on its overview, "You own N lots
  touching this one" with an Assemble… button that opens the assembly there
  (`AssembleCard`).
- **The loans.** A merger re-papers the title, and no lender keeps a lien on
  a lot that has become part of someone else's site, so the loans come off at
  the filing: `assembleLots(…, { payoff: true })` retires each deed's senior
  and mezz with `payOffLoan` — the same rules, break fees and ledger entries
  as the Debt page's Pay off — after one funding test for the filing fee plus
  every payoff (`assemblyPayoff`). The assembly panel shows the payoff and
  the total cash at the filing before you commit.
- **Unchanged.** A building on a lot, a landmark, a listing, a ground lease, a
  facility pledge, a JV partner's consent and construction still block, each
  with its reason; contiguity and the per-deed fee are as they were.

Checked in the browser: a lot bought on a 60% land loan and an adjoining lot
bought outright; the card offered the assembly; the panel priced $106K of
filing plus a $328K payoff, $434K at the filing; after it, one 20,098 sf site,
the loan retired, $433,742 out of the account.

## A bank failure expensed the whole frozen balance (fixed 2026-10)

Reported from play: about $226M of sale proceeds vanished into "Firm
overhead" the month the firm's bank failed. The seizure rule (lenders.ts
`seizeDeposits`) is right that everything over the insurance limit leaves the
account that day, and right that the receiver pays back 60-90c over 1-3
years. The books were wrong: the whole exposure was logged as overhead, the
claim on the receiver was in nobody's net worth, and the payback came in years
later as "interest on cash". So the year printed a $226M overhead loss, net
worth fell by all of it, and a later year showed a fake windfall.

Now only the haircut is expensed; the frozen remainder is exchanged for a
claim ("bought" out, "sold" back in when the receiver pays), the claim counts
in net worth at its expected recovery (`portfolioMark`), and the failure is a
critical attention item that stops the clock once. `test/bank-seizure.mjs`
(in `pnpm check`) forces a failure on a $230M balance: $229.9M frozen,
$38.0M expensed, a $191.9M claim, net worth down $38.0M, the payback as cash
with no interest income. Saves with older claims keep their old booking so
their books still close.

Cash management (the treasurer's defence). A firm with $200M does not keep it
as an uninsured deposit at one bank. `cashSplit` divides cash into an operating
account held inside the deposit-insurance limit (ICS/CDARS do this for real
balances) and the rest swept into Treasury bills through a money fund; there is
no operating-balance setting and no sweep switch any more (owner's request: the
cash is safe). `cashInterestMonthly` (lenders.ts) is the one rule for what it
earns, for the player and every competitor: the operating account earns
`depositApy` (policy − 1.50%, the spread an operating account pays), the bills
`sweepApy` = `billYield` (policy − 0.10, FRED TB3SMFFM) less the money fund's
0.22% expense ratio (ICI 2023), floored at zero. A bank's own liquid assets
earn the same `billYield` without the fee (bankFunding). A failure seizes
nothing: the bank balance is insured and the bills are not the bank's.
`test/bank-seizure.mjs` checks it.

Pool refinancing. A facility could only be refinanced on two fixed bank
products, because the desk list named a product id that does not exist
("life" for the life-company desk "pelican") and left out the rest. The pool
desk now quotes every product that underwrites a stabilised pool: the bank
fixed loans (5/10/25-year), the life company, the CMBS conduit, the floating
bank loans and the agency ARM, each gated to the asset classes it lends on.
Floating pools reset monthly off their bench (SOFR-type short index or the
long index) plus the quoted spread, as single-asset floaters do. Recourse
follows the product. Still single-asset only: rate caps, bridge, mezzanine
and land loans, none of which is written on a cross-collateralised pool.

# THE LOAN INDEX WAS THE MOST PREDICTABLE NUMBER IN THE GAME — fixed (2026-10-09)

The loan index was `policy + termPrem`, with the premium reverting to 1.55
(plus a credit term) on an eight-month half-life. Month to month it was a
coin flip, as it should be. A year out it was not: the committee's moves are
predictable (in life too — the Fed telegraphs), and the index inherited them
point for point. A player who saw the short index climb could lock fixed and
beat a hiking cycle a bond market would have priced at its first step. The
curve could not invert, so the signal that preceded eight of the last ten US
recessions did not exist.

**The fix, two mechanisms in `tickNation`:**

1. **The index is a forecast.** `expectedPolicyAvg` runs the committee
   forward ten years with its own decision rule (`bankStep`, now shared by
   the real meeting and the forecast; the real calendar; fiscal pressure for
   as long as it has left). The rule's prescription (`nat.ruleRate`) decays
   to its long-run level — r* plus the inflation the market expects, which
   is the target only as far as the bank is believed — at `RULE_GAP_RHO =
   0.974`, MEASURED as the least-squares fit to the autocorrelation of that
   gap in the model's own national economy (40 seeds x 50y, horizons 1-120
   months). Model-consistent expectations, not a chosen speed.
2. **The premium reads credibility.** `termPremBase = 4.4 x (1 - cred) - 0.05`
   (+ the old credit term), CALIBRATED on the ACM ten-year premium at its two
   ends: ~0 under a believed bank (2010s), ~4 at the top of the Great
   Inflation (credibility on its floor). The monthly noise (+/-0.30,
   reversion 0.10) is unchanged; the level it reverts to now moves on
   credibility's decade-long clock.

**Measured** — 12 cities x 50 years, no player, against FRED (GS10 vs
FEDFUNDS, 1954-2026, same statistics):

| | before | after | US |
|---|---|---|---|
| R2, next-12m index change on last-6m short-index change | 0.13 | 0.03 | 0.01 |
| sign hit-rate of that signal (moves >= 50bp) | 72% | 58% | 61% |
| 12m index change per point of 12m policy change | 1.00 | 0.43 | 0.32 |
| months inverted (index < short) | 0.0% | 30.0% | 20.8% |
| index - short spread p5 / p50 / p95 | 0.83 / 1.52 / 2.20 | -1.50 / 1.01 / 4.16 | -1.59 / 1.10 / 3.20 |
| recessions preceded by an inversion (18m) | 0% | 59% | 80% |
| monthly change sd / lag-1 autocorrelation | 26.0bp / 0.16 | 21.2bp / 0.03 | 26.3bp / 0.31* |
| index max | 19.5% | 15.3% | 15.3% (1981) |
| index at its 1.45 floor | 0.9% | 0.0% | — |
| term premium half-life | 8.5 mo | 91 mo | years |

\* FRED's monthly averages put autocorrelation into the real series.

**What moved, said plainly.** The mean loan index fell 5.54% -> 5.19%
because the mean premium fell (the old 1.55 was above the 0.98 the US 10y-FF
spread actually averaged), and the median office cap rate followed it, 7.54%
-> 7.23%. Floating beat fixed over five years 69% of the time (was 80%), and
much less often right after the short rate has risen (57%) — the fixed lock is
now a real decision rather than a near-certain loss or a free option.

**Baseline, paired (12 seeds, `tools/baseline-paired.mjs`).** The six-seed
check reads large moves (office vacancy -45%, median land +89%); paired, they
are the re-roll a new rate path causes — office vacancy t -0.8, land t -0.5,
office rent t 0.06. Two moves are real: industrial rent -10.8% +/- 3.3%
(t -3.3, 11 of 12 seeds down) and built floor area +1.9% (t 2.0). Both are
what a 35bp-lower average cost of money should do: more gets built, and the
class with the cheapest, fastest construction absorbs it in rent. Accept test
B's lease-up clause reads "never inside 120 months" on its pinned seed; over
six seeds it fails on two both before and after (it sat at exactly 120 months
before), so that is the same re-roll. `pnpm gate` passes.

**Still open.** Inversions now precede recessions 59% of the time, not 80%,
and only 38% of inversion spells are followed by one within two years: the
national recession is a hazard that the real policy rate raises, so tight
money makes one likelier without scheduling it. The market's forecast does
not anticipate recessions it cannot see. That is a statement about the
recession model, not the bond market.

## Build-to-suit signed deals that could not pencil (fixed 2026-10)

An anchor on a BTS listing signed at 78-88% of market rent whatever the shell
cost. Measured on a live city at recovery and at peak: of ~420 vacant lots,
**zero** cleared the development hurdle on those terms for office, retail or
industrial. The listing filled and handed the player a lower rent on a job that
already did not pencil — the anchored plan could only beat spec through its
smaller lease-up reserve.

A build-to-suit is priced off cost. Now:

- `btsRentRead` solves the rent at which the anchored scheme clears the same
  hurdle the desk shows (same `planDevelopment`, same land basis), and the
  most an anchor pays: market for new space x (1 + `BTS_FIT_PREMIUM`, 10%,
  the middle of the 5-15% premium BTS deals are reported to carry).
- An arriving anchor signs at the larger of market and the rent the shell
  needs, if that is within its ceiling — a new building drawn around one
  occupier lets at market or better, never at a discount — and otherwise
  passes, with news naming both numbers, and the listing stays up.
- The developer names the primary term on the listing, 15-50 years from
  delivery, and the anchor signs for it with an annual bump (2% strong
  covenant, 2.5% solid). The anchor's leasing commission steps down with term
  (2% of rent on years 1-10, 1% on 11-20, none past 20) instead of 2% of every
  year, which had charged a fifty-year lease a full year's rent.
- Financing: the let share borrows at the credit-lease advance (68% / 58%)
  and the rest at the desk's spec advance — the let share alone used to be
  the whole loan, so a mostly-let office borrowed little more than spec — and
  the construction coupon is 75bp (strong) / 50bp (solid) inside spec, scaled
  by the let share (an estimate of the 50-100bp pre-leased credit deals price
  inside spec).
- The arrival hazard no longer multiplies by `buildClimate`: whether building
  pays is now asked of this shell at the table, so it is counted once.
- Signed terms carry an outside date (`BTS_START_WINDOW_M`, 12 months) and
  drop when the site leaves the book (sold, merged, ground-leased).
  `startDevelopment` takes the commitment from `s.btsProspects`, not from the
  caller.

Result (test city, ~345 lots per use): office and retail BTS can now close on
the 1-2% of lots near feasibility. **Industrial still never does**: the rent a
new shed needs runs 1.7-2.6x market on every lot measured, so no spec or
anchored shed pencils on vacant land. That is the development economy, not
BTS, and it is left for its own investigation.

---

# The economy is simulated, not drawn (2026-10-15)

**Before.** A national recession was a dice roll: a monthly hazard read off the
yield curve, then a depth and length drawn from the post-war record. Depth did
not depend on money (median unemployment rise 3.2-3.5 points whether policy had
been at neutral or four points over). Trades moved with one national number
times a beta. Tenants defaulted on a formula of the labour market and their
grade.

**Now, three layers, each with books:**

1. **The nation** (`tickNation`). The output gap is a state, moved by the
   Rudebusch-Svensson (1999) demand equation restated monthly: lagged real
   policy rate over neutral, the corporate sector's interest bill (35% floating,
   the rest a six-year ladder at the long rate), the credit window, panics,
   oil and fiscal shocks, and persistent demand waves. Unemployment follows by
   Okun's law, fast up and slow down. A recession is dated from output.
   Measured (30 centuries): unemployment 6.1 / 5.8 / 3.6 / 9.1 (mean, p50,
   p10, p90; US 5.7 / 5.5 / 3.9 / ~8.5); 15% of months in recession (US ~14%).
   Depth now follows the money: median unemployment rise 1.4 points with policy
   at or under neutral the year before, 5.3 points with more than three points
   over. Policy held for ten years: 4% -> unemployment 5.5%, 5% -> 6.2%,
   6% -> 6.9%, 8% -> 8.2%, 12% -> 10.8%, 20% -> 15.5% (curve -9.5 inverted).
2. **The town's ten trades** (`tickFirmBook`). Each carries aggregate books:
   sales, wages (local pay against national), rent (its own space), sticky
   costs, interest on a floating share plus a five-year fixed ladder, tax, cash,
   debt drawn while the lenders' window is open and capped at 3x interest cover.
   Staff follow sales and margins and are cut when cash runs short; firms fail
   when cover thins, cash runs out or sales fall. `FIRM_PROFILE` holds payroll,
   occupancy, margin, leverage, floating share and customer rate-sensitivity
   per trade. Under a 19.5% hold: apparel -34%, logistics -28%, finance -16%,
   medical flat, law up.
3. **Every tenant** (`tenantBooks.ts`). Hidden books drawn at signing from the
   trade's profile and the credit grade: revenue sized off the rent agreed, a
   fixed rent against moving revenue, its own debt at its own rate, cash.
   Default, relief letters and credit migration read cover and cash.
   Measured over 4 seeds x 12 years: annual default IG 0.4%, mid 2.3%, weak
   ~10%; under the 20% hold IG 0.8%, mid 2.7%, weak 15.6%.

## Round two of the simulated economy (2026-10-15)

Long-run validation (8 seeds x 60 years) found, and this round fixes:

- **A deflation trap.** One century's bank lost its credibility and expectations
  followed realised deflation down to -6%/yr for a decade while nominal pay sat
  frozen, so real pay rose 4.5x in sixty years. Two real limits are now in:
  inflation below zero approaches a soft floor near -2%/yr (pay is not cut;
  post-war fiat deflations ran -0.3% to -2%), and at the lower bound the other
  tools (asset purchases, fiscal stimulus) push demand in proportion to how far
  the rule sits under the floor.
- **The bond market's model of the cycle** (`RULE_GAP_RHO`) was fitted on the
  drawn economy; re-measured on the simulated one (0.974 -> 0.9445). The curve
  now inverts 11-12% of months (was 7%) and inversion precedes 55% of
  recessions (was 40%).
- **Labour markets bottom out.** Okun's level bends below 3.5% toward 2.5%
  (the post-war lows), so a boom goes into pay and prices, not into a 1.5%
  unemployment rate.
- **Street tenants fail.** Trade failures above the background now hand space
  back on everyone's buildings (`failedSf`), not only the player's. Under a 20%
  hold, peak annual failures return 2.5% of industrial stock, 1.6% of retail,
  0.8% of office.
- **Households borrow to shop.** Retail space demand carries a consumer-credit
  term: ~1.5% of spending per point of real money over neutral (`hhCredit`).
- Demand noise trimmed; weak-tenant background defaults lowered to small-firm
  norms.

Measured after: national unemployment 6.0 / 5.7 / 3.7 / 8.7 (mean / p50 / p10 /
p90; US 5.7 / 5.5 / 3.9 / ~8.5); output gap sd 2.6; policy over 10% in 10% of
months and inflation over 6% in 11% (US 1948-2024: ~9% and ~20%). Tenant
defaults (4 seeds x 12 years): weak 4.5%/yr, mid 1.6%, IG ~0; under a 20% hold
8.8 / 2.5 / 0.5%. Engine cost: ~10% more per month.

## Round three: what makes a recession, and what the bond market sees (2026-10-15)

- **Credibility is judged on the year, against the bank's own target.** It read
  each month's print (+/-0.4 points of noise) against a hard-coded 2%, so the
  bank lost belief by arithmetic: credibility under 0.5 in 51% of months and a
  median term premium of 3.4 points. Now 23% of months (the US: roughly the
  1966-85 stretch) and a median premium of 1.3 (ACM ~1.2), with the
  believed-bank premium at 0.6.
- **The banks' margin is the curve** (Adrian, Estrella & Shin 2019): a smoothed
  spread under its normal ~2.5 points slows lending and output a year on.
- **Demand noise trimmed** so more downturns are made by money than by chance;
  a recession is dated from a 0.3% fall off the output peak (2001's was ~0.3%).
- **Trades sell with output.** Their sales follow the national output gap;
  payrolls follow sales through each trade's books, so the lag of jobs behind
  output comes out of the accounts.

Measured (30 centuries): curve inverted 18% of months (US ~15-21%), inversion
ahead of 75% of recessions (US 8 of the last 10), 13% of months in recession
(US ~14%), about one recession a decade (US since 1983: one a decade; 1948-82
nearer 1.6), output gap sd 2.3 (CBO ~2.2), unemployment mean 6.2 / p90 8.3.
8 seeds x 60 years: real pay 1.5-1.8x, prices 2.3-4.8%/yr, jobs 1.06-2.8x.

## Round four: taking out what was still artificial (2026-10-15)

1. **The apartment "cap".** Flats sold out ~26-48% of months with a queue of
   1-4% of stock while real rents rose 3-7%/yr — a shortage clearing through
   price, which is real. Two artefacts it exposed are fixed: occupied space
   could stay above the cap, so vacancy fell to 0.12% against a 1.9% floor of
   flats between tenants (it now drains to the cap as leases turn); and
   construction switched on and off yearly on whether one best site cleared
   its hurdle (it now ramps up as the best sites come within a tenth of
   clearing — builders do not share one hurdle).
2. **Street tenants keep the same books as the player's.** Representative
   tenants per trade and covenant, six each, sized off the street's let space,
   on the player's tenants' accounts (tenantBooks.ts). Their failures above
   the background hand space back; the failed share re-lets to newcomers
   borrowing at today's lender limits. Peak annual failures under a 20% hold:
   2.2% of industrial stock, 1.5% retail, 0.3% office. In the process every
   tenant book moved to dollars of the day: revenue had been frozen in
   nominal terms while rents escalated, so a long inflation (prices x32)
   bankrupted the street. Tenants now keep ~1.5 months of costs in cash
   (US small-business median ~27 days) and re-lever as earnings grow.
3. **Panics are grown, not drawn.** A national private credit gap (BIS
   credit-to-GDP) builds with cheap money, loose lenders and a hot economy and
   is written down in slumps; its growth adds to spending (the credit
   impulse) and its unwinding subtracts. A bank panic's odds scale with it
   (Schularick & Taylor). Median recession unemployment rise 3.1 points
   (US 3.6), p75 4.8 (US 4.4).
4. **Households.** Real home prices chase income over the user cost of owning
   (mortgage rate + upkeep - expected appreciation - expected inflation),
   slowly; households spend ~4c/$ of housing wealth; refinancing waves when
   rates fall; renting vs owning reads the full cost of owning against rent.
   Real home prices: yoy sd 3.5%, worst century drawdown median ~28%
   (US 2006-12 ~35%).

Tenant defaults (4 seeds x 12 years): weak 4.8%/yr, mid 1.5%, IG 0.6%; under a
20% hold 16.5 / 5.8 / 2.4%. 8 seeds x 60 years: real pay 1.4-1.7x, no class on
the vacancy bound.

## Every building on the street has tenants (2026-10-16)

The street's tenants were representative cohorts — six per trade and covenant,
sized off the street's let space — and a building the player did not own had
no tenants at all: its occupancy was the street-wide figure plus a fixed hash
for its character, and a rival firm's book was one number walked toward the
market with an anchor loss drawn at a fixed hazard.

Now every standing commercial building the player does not own keeps a real
rent roll (streetRolls.ts): named tenants with leases, bumps, covenants and the
same hidden books the player's tenants keep. About 1,700-1,850 tenants on the
small map; +6% per simulated month.

- **Tenants live a month**: books run, failures are drawn off them (hashed on
  the tenant, so the world's dice do not move), leases expire and renew about
  55% of office, 65% of shop and 75% of shed space (CBRE/JLL; Prologis), or
  the tenant leaves.
- **The market says how much, the rolls say where.** The city's space market
  stays the calibrated aggregate (it carries the regional stock off the map);
  each month the street leases newcomers into vacant suites, weighted by
  vacant space x the building's draw (overall score, its own character — the
  dark lobby — and its owner's leasing desk), or sheds the space the market no
  longer holds, tilted toward the weakest buildings. The rolls track the
  market within ~0.5pt.
- **What a buyer sees is what is there.** A listing, an appraisal and a deed
  read the building's roll; as-is occupancy is the roll. A building the
  player buys leaves the street; one they sell carries its tenants back, books
  and all. A fresh delivery opens empty and leases up.
- **Rival books are their buildings.** A firm's occupancy is its buildings'
  rolls; its leasing care, an overstretched desk and a leasing push change
  how strongly its buildings draw tenants. "Lost a major tenant" now names the
  tenant and the building, from a real failure or move-out.
- The street's failures above the background feed the space market as space
  handed back, replacing the cohorts (still the fallback in a scratch economy).

Measured: small buildings run lumpier than the model's hash did — a two-suite
building with one suite empty is 50% let — so about a quarter of office
buildings under 10k sf sit below 60% while the sf-weighted share below 60% is
~8%. Larger buildings track the market. Also fixed on the way: the band
stamp's mean premium went NaN when one lot had no reading.

## The town's firms decide what is let (2026-10-16)

The street's rolls (previous section) were still shared out from the city's
aggregate: the space market decided how much was let and the rolls decided
where, newcomers were conjured to fill the gap, and a tenant who left
vanished. Now the firms are the market (streetRolls.ts).

- **Firms, not leases.** Every tenant is a firm with an id that it keeps when
  it moves. Its headcount follows its trade's payroll; the space it needs is
  that headcount at the space per head it chose when it signed, scaled by how
  today's rent compares (the same rent response as the city's demand
  equation).
- **Expiries are decisions.** A firm renews in place, resized to its need if
  the building has the room. Or it goes looking while it holds over: because
  it has outgrown the building, because it can afford better (flight to
  quality), because it must cut its rent, or for the ordinary reasons a share
  of every roll moves. In a town with more firms than its payrolls support,
  more of them close or leave. A firm that outgrows its suite mid-lease takes
  the space next door or looks.
- **Formation.** New firms form, and arrive from outside, at the pace the
  town's payrolls (and location, income and long-run shifts) call for more
  space than its firms hold. Half are sized by the suites actually on offer,
  as start-ups are.
- **One pool, one search.** Every firm looking tours the empty suites, the
  street's and the player's. Your leasing desk's prospects are firms from this
  pool, and a firm you turn down may sign down the street. It signs where the
  building's quality is closest to what it shops for, the space is there and
  the price is keen. Each building's ask is its market rent, marked down for
  how long the space has sat, with free rent at the market's concession level
  and a discount from a landlord in trouble. A firm that finds nothing within
  its patience leaves town. A tenant that leaves your building goes looking,
  and the paper reports where it lands. The old "they are taking space at
  (a random building)" line is gone.
- **Vacancy is what is left.** Office and shop occupancy is the sum of what
  the town's firms hold; nothing reconciles it to an aggregate. Sheds are
  half and half: the mapped ones are the firms', the region's off-map stock
  stays on the aggregate. The quality bands' stock and tenants are measured
  off the buildings.
- **Failures are the books.** Each firm's sales run on its trade's plus a
  persistent shock of its own (monthly persistence 0.985; about ±19% for a
  small unrated firm, less for bigger, investment-grade names, which sell to
  more customers). The fixed background failure odds are gone, apart from a
  few hundredths of a per cent for fraud or a founder's death. Measured, 2
  seeds x 12 years: weak 5.3-6.0%/yr, mid 0.9-1.6%, investment grade
  0.3-0.5%, several times higher in recession years.
- **Blocks of flats keep their households.** Renters move out at about 45% a
  year; movers and new households choose a block by quality, how keen its
  rent is and its owner's letting. A new block leases at most ~8% of its
  units, or two flats, a month. The number of households housed is the
  city's household and tenure arithmetic; where they live is these flows.
- **No drawn character.** The per-building hash (±11pp, "one building in
  eight troubled") is gone. A building is 68% let because of who left it and
  who would not come.
- **The opening street is grown.** Before the first listing is written, the
  town's firms and households live four years on the opening economy. The
  opening tape discloses the tenants actually in each building.

## The nation's output is what the country buys (2026-10-16)

The national output gap was a fitted autoregression (Rudebusch-Svensson
restated monthly, roots 0.95 and 0.67) with rate, credit, housing and
demand-noise impulses added on. Its persistence was two coefficients, and
its cycle came from those coefficients and a drawn demand shock.

Now output is the sum of what each part of the economy buys, at US shares
(BEA NIPA 1990-2019), each with its own state (market.ts `spendNation`):

- **Consumption (68%)** follows what households expect to earn: income
  smoothed over about four years, with a fifth hand-to-mouth. It moves with
  housing wealth (~4c/$), refinancing gains, the real rate over the past year
  or two, new borrowing (the credit impulse), and precautionary saving when
  unemployment starts to rise. Taxes come out and unemployment insurance goes
  in, so the government cushions every slump automatically.
- **Business investment (14%)** builds a capital stock toward what firms
  want: sized to the output they plan for (mostly trend, partly recent),
  scaled by the user cost of capital (the corporate book's rate less
  inflation plus wear, elasticity 0.4), what lenders will finance (the
  national window), and how much labour's share has squeezed margins after
  years of tight labour markets. Gross investment cannot fall below a third
  of replacement.
- **Inventories** are kept at about six weeks of sales; when sales fall,
  orders are cut below sales until the shelves clear.
- **Home building (4%)** follows home prices against their trend and the
  mortgage rate against what borrowers are used to.
- **Government (17%)** is a steady share, plus fiscal expansions under
  political pressure on the bank and what is done at the zero bound.
- **Exports** ride the rest of the world's cycle, the one part of demand
  outside the model. Imports leak 15% of everything bought.
- **Confidence**: consumer and business moods are persistent drawn states
  (as in Smets & Wouters 2007). They work only through what households set
  aside and what capital firms plan for.

The cycle comes out of the stocks answering each other: capital, shelves,
perceived income and the credit window. The bank-margin channel is
strengthened: an inverted curve shuts the national lending window twice as
hard as before. The bond market's forecast of policy normalising was re-fit
to the new dynamics (persistence 0.85).

Measured, 30 centuries (national block alone), old model then new:
unemployment mean 6.1 then 5.5 (US 5.7); output gap sd 2.87 then 2.85; months
in recession 15.8% then 15.0% (US ~14%); recessions per decade 1.05 then
1.06; median unemployment rise in a recession 3.2 then 3.7 (US 3.6);
preceded by an inversion 72% then 60% (US ~80%); depth by how tight money
was at the start 1.9 to 6.4 points, then 0.5 to 5.1. A one-point hike held a
year takes 1.5% off output at the trough, 20 months later, and unemployment
peaks about a point higher at two years.

## Rents come from deals, prices from bids, jobs from firms (2026-10-16)

**Rents from deals.** The office and shop rent index no longer follows an
equation of vacancy. Every lease signed in town — the player's, the street's
new leases and its renewals — is recorded as a deal at its rent relative to
the index, and each deal carries the market slack it was struck under. Each
month the index moves by what the last six months of deals say landlords are
getting, plus the contractual escalation. Each negotiation in turn reads the
recent deals: when tenants have been winning, the next asking rent opens
lower. Where no deal has been struck for six months, the index falls back to
the old vacancy reading. Apartments and sheds keep the aggregate reading
(sheds are mostly off-map).

**Prices from bids.** A building sold on the open market now draws one to
five bids from the buyers who qualify. Each bid is that buyer's own read of
value at the market's going cap rate, with about 7% disagreement between
buyers. The building clears at the second-best bid, above a reserve of 92%
of asking. If no bid clears the reserve, the listing stays on the market and
the seller re-prices toward the best bid, cutting at most 5% a round. The
town's cap rate then follows the recorded sales: with three or more
arm's-length sales in a year, it moves a tenth of the way toward what those
sales paid against what the model valued them at. A town with no sales holds
its last cap rate. Markets with few sales are sticky, as they are in reality.

**Jobs from firms.** Each firm sets its own headcount from three things:
half of its trade's swing in payroll, its own run of sales, and its margins.
New firms replace closures and carry the other half of the trades' net
change, in both directions. The town's employment is the space its firms
occupy divided by space per worker (office 230 sf, shops 420, sheds 550),
scaled to the opening job count. Population and household spending follow
from that, so the town's jobs are the sum of what its firms decide.

What the 60-year runs caught, and what changed:

- **Sheds stay a regional market.** Most industrial floor is off the map and
  its tenants are the region's distributors. When industrial firms formed
  only from the town's own trades, new sheds on the map stood empty while the
  region read short of space. Four of eight towns showed 37–45% vacancy with
  rents tripling. The sheds on the street now fill to their share of the
  region's demand.
- **The ledger's drift no longer switches markets.** Over decades the class
  stock ledger runs 2–4% ahead of the floors on the map. At a 2% threshold,
  that sliver alone sent shops back to the old aggregate equation, which read
  a 10–40% shortage at 4–13% vacancy. Offices and shops now stay the firms'
  market up to 10% off the map, with the sliver let at the street's own rate.
- **Entry reads the cost of space.** A firm's books open at the rent it
  signs, so they cannot tell an entrant that the town has become dear. Firms
  forced out by rent were being replaced one for one at the same rent, and
  shop rents tripled over 25 years at 3–7% vacancy. New firms now come in
  proportion to how affordable the class's rent is against the incomes that
  pay it. That is the same burden that sets space per worker, applied at unit
  elasticity: half the entrants where space costs twice as much, more where
  it is cheap (Hopenhayn 1992).
- **A start-up that never found a floor is not a closure.** New firms that
  run out of patience settle elsewhere. They were being counted as exits and
  replaced, which kept the queue of unhoused firms topped up indefinitely.
  On one run, 400k sf of searchers stood beside 360k sf of empty shops and
  read as a shortage. A firm that traded here and then gave up looking is
  still an exit.

## Taking out what was still artificial in demand and rents (2026-10-16)

- **Town fortunes.** Each trade's national trend is no longer a fixed number
  that is the same in every town. It wanders around its 1990–2019 mean, with a
  0.8%/yr spread and a 30-year memory. Each town's fortune in each trade
  starts partway through its story, not at zero. The town's own edge is now a
  continuing process (1.2%/yr spread, 20-year memory) instead of a draw that
  fades on a clock. Towns can now shrink.
- **Productivity.** The fixed 1.1%/yr plus a sine-wave era is gone. Labour
  productivity is technology growth, a persistent process centred on 1.1%/yr
  with a 0.5-point spread and a 20-year memory, plus a third of the growth of
  the nation's own capital stock over its trend.
- **Flats on leases.** Every block on the street carries one-year lease
  cohorts. About 55% renew at the block's rent less a sitting-tenant discount.
  A renter whose lease sits well under the market stays more often, and one
  asked for much more leaves. Each renewal and each new letting is a deal,
  and apartment rents follow the deals as offices and shops do. Flats per
  adult no longer draw from an era menu. They follow the national headship
  trend plus half of the town's job growth over the nation's, so a weak
  local labour market forms fewer households.
- **Firm revenue is what it sells.** A firm's sales are its people times its
  trade's sales per head, carried forward by productivity and prices. They
  are no longer read back from its rent. Firms sort into buildings by what
  they sell, so a dear town squeezes every firm's margin. New firms start in
  proportion to what a start-up would clear today against its trade's normal
  margin, which replaces the affordability rule.
- **Sheds are a matching market.** The region's distributors move as leases
  end (30% of expiries relocate). Movers, closures and the region's net new
  demand take empty floor wherever it is, and the map's sheds get movers in
  proportion to their share of the region's empty floor. There is no quota.
- **The world is an economy.** The rest of the world has its own output gap
  and central bank, and the two economies meet in the exchange rate. A point
  of real-rate differential moves the dollar about 4% over a year. Exports
  answer world demand (elasticity 1.5) and the dollar (0.5). Imports get
  cheaper as the dollar rises (0.3).
- **Natural vacancy is learned.** Each market's normal availability is its
  own history, with a 20-year half-life, starting from the national figures.
- **Guards.** These limits bound in no month over 3 towns × 60 years and are
  removed:
  - the rent floor at half the base rent;
  - the 3%-a-month press guard;
  - the regional-pull limit;
  - the local-inflation limit;
  - the inflation-expectations limit;
  - the employment limit;
  - the productivity limit (bound 2 months).

  The affordability band is now a smooth saturation rather than a hard stop.
- **Offices and shops are always the firms' market.** Even a 10% threshold
  on off-map stock was crossed in a boom (seed 32, year 54). Shops fell back to
  the aggregate equation, which read a 98% shortage at 12% vacancy, and real
  shop rents went from 11 to 85 in five years.

Measured, 16 towns × 60 years, real rent at year 60 (the four classes), and
population:

| | Office | Apartments | Industrial | Retail | Population |
|---|---|---|---|---|---|
| Before | 0.72–1.76 | 1.42–1.91 | 0.41–1.64 | 0.58–1.59 | 1.49–2.39 (8 towns) |
| Now | 0.53–2.84 | 0.99–2.68 | 0.37–3.25 | 0.46–2.20 | 1.31–3.16 |

Apartments still fall less often than the other classes, as they do in the US
record. Real incomes rise in nearly every town and housing demand rises with
them, while supply holds rents near what it costs to build. A town has to
lose its jobs before its flats lose their rent.

## No drawn eras; behaviour from budgets, costs and flows (2026-10-17)

**The eras are gone.** Offices, shops and sheds each drew a demand "era" every
12–25 years from a menu: "the browser eats the high street", "logistics
boom", "headquarters town". Each is now the thing that made it.

- **Offices:** no era. An office is wanted for the firms in it: their
  headcount, their trades and what space costs them. A headquarters town is a
  finance and law town, which its trades already are.
- **Online selling:** the share of store-type sales made at a distance moves
  over about five years toward the share at which buying online and in a
  shop cost the same. Two things set that share:
  - the technology of selling at a distance, which improves with this
    economy's own simulated technology level;
  - a shop's rent against a shed's.

  Anchors (US Census e-commerce series): 2% in 2000 and about 15% by 2020 at
  central technology growth. At most about half of what a high street sells
  can ship (groceries, services, food and drink, the clinic stay), and about
  40% of retail floor sells shippable goods.
- **Shops** lose that floor.
- **Sheds** gain about three times the warehouse space per online sale
  (Prologis). They also lose factories to a dear dollar, about 1% of factory
  floor a year per 10% of dear dollar, read from the world block's exchange
  rate, and win them back when it is cheap.

**Behaviour from what agents face:**

- **Firms' response to rent.** A firm's space per worker answers its rent at
  −σ × (1 − space's share of what it pays for space and staff). The share is
  read off the street firms' own books each month, and σ = 0.5 is the
  space–labour substitution elasticity. The fixed −0.40 for every class is
  gone. A dear town, where rent is a bigger slice of costs, economises
  proportionally less on each further point.
- **Apartment demand from household budgets** (Stone–Geary). A household
  needs at least half the opening's average home (a studio against the 900 sf
  the generator builds) and spends a share of what is left on more. Its
  income is pay times the share of the town in work. The budget is fixed by
  one measured fact: renters spend about 30% of income on rent (ACS).

  Every elasticity then follows and moves with the town: income about 0.6
  and price about −0.4 at the opening. This replaces:
  - the three income tiers;
  - the 1.2%-per-point jobless rule;
  - the 0.25 income elasticity.
- **Renter move-outs from flows.** Renters move out by leaving town (half
  again as mobile as everyone, carrying net out-migration), by buying (8% a
  year, falling as owning gets dear against renting), for a job (10% a year,
  more when the town is hiring), or through family life (22%, the CPS rate).
  These replace a flat 45%.
- **Turnover is measured.** Once a town has a record, frictional vacancy and
  search times read the share of let space its own tenants actually handed
  back over the last two years, not the national renewal studies.
- **Lease terms.** Within its covenant's band, a firm in a fast-growing
  trade signs shorter (the option to move), and one in a shrinking trade
  signs longer (Grenadier 1995).

**What remains a primitive, stated:**
- σ for substitution;
- the minimum home and the 30% rent share;
- the online anchors;
- the mobility rates by reason;
- the covenant term bands;
- the income elasticity of shed demand (0.4).

These are measured facts or technology and preference parameters, which any
model of behaviour has to start from. The elasticities that used to be typed
in now come out of them.

## Flats' vacancy floor, online ceiling, national cycle (2026-10-17)

**Flats pinned at the vacancy floor.** In the 100-year playthrough, apartment
vacancy sat at the transit floor for decades while rents ran far above the
cost of building. There were two causes:
- *The supply-price pull took a full step every month.* A landlord's asking
  rent was pulled toward the price of new supply. A 12-month flat lease is
  over long before a new building, 30 months away, can compete for the
  tenant. The pull is now weighted by the share of a lease that the next
  building can reach, `(lease − supply lag) / lease`:
  - zero for flats;
  - about 0.6–0.7 for office, retail and sheds, on 6- to 8-year leases.

  Flats now price today's scarcity, and office, retail and sheds still
  price tomorrow's competition.
- *Natural vacancy learned from shortages.* The town's sense of "normal"
  vacancy followed actual vacancy down, even when the market was short
  because of a supply lag. It no longer learns while the structural
  shortage indicator is on.

Result: in the probe town's depression, apartment vacancy went from 3.7% to
9.2%. Across 8 towns over 60 years, apartment vacancy ranges from 2.3% to
13% through cycles.

**Online selling** is capped at 40% of goods spending. Its response to
technology is slower, so the share keeps climbing through the century
instead of saturating by mid-century.

**National cycle recalibrated.** Before, recessions averaged 21 months and
the longest expansion in a century had a median of about 20 years. The
post-war US record is 11 months, with expansions of up to 10–12 years.

Changes:
- confidence moods are shorter-lived (persistence 0.85, innovation sd
  0.35%);
- restocking (6 months) and investment plans (40-month capital adjustment,
  6-month lag) are faster;
- profit and precautionary-saving channels are stronger;
- the central bank follows risk management: once unemployment has risen
  0.5 points in six months, it eases in half-point steps, or 0.75 after a
  1-point rise (as in 2001, 2008 and 2020);
- recessions are dated from a 0.6% fall from the peak.

Over 40 simulated centuries:

| Measure | Result | US post-war |
|---|---|---|
| Recessions per decade | 1.7 | about 1.6 |
| Length, median (90th percentile) | 13 (23) months | 11 months |
| Unemployment rise, quartiles | 1.5 / 2.7 / 5.0 points | — |
| Output-gap sd | 3.1% | — |
| Months in recession | 19% | about 14% |
| Longest expansion per century, median (max) | 16 (27) years | — |
| Yield curve inverted before a recession | 57% | — |

**Flats' quality bands are measured off the blocks.** Offices and shops
already measured their quality bands (stock and let space by score) from the
street's real rent rolls. Flats still kept them as bookkeeping:
- new floor arrived empty in the top band;
- households were spread across bands by room.

In the playthrough town, a band of new blocks that was 95% let read as 30%
empty. Its rent swing fell to 0.26, and the player's first block of flats let
at a third of the rent its desk had planned. The bands now read the blocks'
own rolls each month.

Over 8 towns × 60 years, apartment rents and vacancy keep their ranges: real
rent 1.1–2.0× by year 60, and vacancy cycling between 2% and 12%.

## Floating margins lock at signing; the premium prices upside inflation (2026-10-18)

**Floating loans.** A floater resets every month to the short index plus
its spread. The spread stored on the loan was the sheet spread. The coupon
signed at closing also carries that day's adjustments:
- the credit-window premium;
- the desk's appetite;
- the borrower's standing and relationship.

So all of those fell away the month after closing: a floater signed in a
crunch dropped a point or more while the fixed loan beside it stayed put. The
spread is now the one signed (`coupon − index`), as the facility's already
was. Only the index moves.

**The ten-year at zero.** Over 20 simulated centuries, policy under 0.5% came
with a 10-year rate of 5.65%, above the 5.09% of all months. The cause: a
recession's inflation undershoot cost the bank credibility, and the term
premium read credibility symmetrically, so the premium doubled to 2.8 exactly
when policy was at zero.

The term premium mostly prices the risk of more inflation, not less. With
expectations under target, long bonds hedge the downturn, and the ACM premium
fell, even going negative, in low-inflation years. The credibility term now
applies in full when expectations are at or above target, and fades to a
quarter as they fall a point under it.

| Measure | Before | After |
|---|---|---|
| 10-year at zero policy | 5.65% | 4.5% |
| Term premium, median | 1.43 | 1.21 (ACM ~1.2) |
| Term premium, 90th percentile | 4.86 | 2.80 (ACM ~3.5) |
| Months with credibility under 0.5 | 28% | 18% |

Recessions (1.7 a decade, median 12 months) and curve inversion (14% of
months) are unchanged.

# THE TENANT MARKET (ONE ECONOMY step 4) — rents are the leases

Office, shop and shed rents no longer follow the city's vacancy against a
"natural" rate. `tenantMarket.ts` holds the two sides:

- **Landlords post a face rent and a package** from their own leasing. Space
  that sits past the landlord's patience (about a year for office, ten
  months for shops, six for sheds) gets a sweeter package, then a lower face;
  space that lets at once, or a sitting tenant with nowhere else to go,
  takes the package back, then raises the face. Full buildings pass their
  costs through; empty ones follow the comps down. Owners whose mortgage is
  behind move faster and take less.
- **Firms shop.** A firm looking for space, or at the end of its lease, gets
  a broker's shortlist and weighs each building on its market rent, its fit
  with the quality the firm shops for, distance to its named partners and its
  island staff, a shop's walk-ins net of what the address already charges, the
  posted rent and the cost of moving. It takes the best; a close runner-up at
  a hungrier landlord buys it a concession.
- **The indices are read-outs**: asking and effective rent, the package
  between them and the quality bands' swing are the last six months' new
  leases, normalised to an ordinary building.

Measured on seed 550991 (`test/tenantmarket.mjs`, 10-15 years): renewals at
lease end 56-68% of office, 57-67% of shop and 53-57% of shed space, against
the lease-expiry studies' 55 / 65 / 75%; office packages run 15-25% of face
at 13-15% vacancy and vanish below 8%. Known: rents in a tight office market
rise more slowly than the old rule had them (its shortage slope was steeper),
and the shop market splits into good corners that raise and structural
vacancy that does not let — the town's shop vacancy runs about twice the old
figure.

**Follow-up (tenant market 2).** Measured, the two known faults had four causes,
none of them a slope:

- *A renewal could not reach a landlord's ask.* A sitting tenant was offered the
  face no higher than the comps, so a full building's ask — passing costs
  through, raised when a tenant had nowhere else to go — never reached a
  renewal. It is now offered the ask; its options (runner-up, cost of moving)
  are what discipline it.
- *Space letting as expected held flat in dollars* and followed the comps down —
  and the comps are the cheap end of what was on offer, since firms sign where
  the deal is best. It now passes costs through and follows the comps up only;
  down needs its own evidence, space sitting past patience.
- *"Fast" was invisible.* A landlord raised only on a letting that filled the
  building, against a patience learned from the same lettings, and its clock
  ran from the building's last full month, so a tower letting a suite a month
  was "dark for years". It now raises on any letting faster than the longer of
  its patience and the class's ordinary months on market, by the share let,
  and the clock is the age of the space on the market.
- *Most of the extra shop vacancy was not on the market at all*: 6-8% of shop
  space (8.4% at the opening) sat in remnants under the suite floor, carved by
  generated rolls and by renewals that shrank or grew a few hundred feet.
  Premises now never leave such a piece (the tenant keeps it or takes it, as
  the player's renewals already did). What remains of shop vacancy is churn:
  make-ready and space under six months on the market, from moves and failures
  running ~13% of let space a year.

Seed 550991, ten years: office index / CPI 0.86 -> 0.95 at ~10% vacancy;
shop remnant 6.5% -> ~1% of stock. The player's tenants make the same
comparison at their lease's end (month/streetmonth.rs `renewal_for_player`,
2026-12-22): six months out it weighs your asking rent and package against
its broker's shortlist, stays when staying is best, and otherwise signs at the
building that beat yours, names it, and moves in when its lease with you ends;
that building holds the space until then. One your building has no room for
takes the best space it is shown, and stays where it is when it finds none, as
a street firm does at the end of its search. The service it has been getting
counts in what the space is worth to it, at what that service costs to give
(`service_worth_psf`); condition was already in the space's rent and score. The
desk's renewal read (`renewalIntent`) is that comparison in expectation
(`stay_odds`) and draws nothing.

# WHAT MOVES A BLOCK'S DEMAND: the people on its streets, and nothing drawn (2026-12-31)

An owner put towers on every block round one of theirs. The block read about 60
with two of its neighbours over 90. Rents go as demand to the 1.22, so 60 beside
90 is 39% less rent across a street, about the sharpest step Manhattan has (Park
to Lexington Avenue, 38%, Colliers, first quarter of 2019); the other steps in
that list are 7 to 11%.

**What was wrong**, read on generated towns (`src/bin/demand-read.rs`):

- *Building stopped counting.* A block's gain was cut off at 1.86 times its
  opening people. By year 40, 157 of 834 blocks of the Great City town sat on
  that ceiling.
- *Much of the gap between neighbours was luck.* Each block held a random mix of
  trades, and its "hiring" added or took up to 16 points.
- *Owners were counted differently.* Your towers counted on leases signed over
  gross feet, 15 to 28% short of a competitor's, which counted as full from the
  day it opened.
- *A building pulled down still counted as standing.*
- *Demand fell when a tower opened.* Building sites carried a flat bonus that
  went the day they finished, 14 to 15 points on a busy corner.

**What moves it now** (`month/demand.rs`): the people who pass it on foot, from every
block in town: at work, at home and at the shops, off the leases as they stand and
by one rule for every owner (`people`). They are added up as trips a day, at New
York City's own planning rates, 18 for 1,000 ft of offices, 8.18 for an apartment
and 78.2 for 1,000 ft of shops (CEQR Technical Manual, December 2025, table 16-2).

How many come by falls with the distance. A walk in Manhattan is 1,720 ft on
average and 1,070 ft at the median (Fruin 1971, quoted in the city's Pedestrian
Level of Service Study, 2006), along streets that turn corners, so a place is 4/pi
as far to walk as it is away. Walks fall away as an exponential (Yang and Diez-Roux
2012, on the US travel survey, R2 0.98), and those still walking are spread round a
wider circle. So nobody is out of reach and there is no edge. Until 2027 it was a
straight line down to nothing at 270 m, a number with no source, over a floor of 6%
of a busy street, another.

The gain is the log against the same count on opening day, less what the buildings
the town opened with gained on average, which is in the town's rents already.

How much a log unit is worth comes from one published figure: a shop's rent
rises 0.25% for each 1% more people going by (Koster, Pasidis and van Ommeren
2019, "at least 0.25"). That is 9.4 points. Offices were not fitted, and come out
near what is published for them: where they are half of the footfall, twice the
jobs is 7% more office rent, against 6 to 8% over a US zipcode and about 20% in
London. The ceiling, the random mix, the site bonus and the one-off bump at
delivery are gone.

| Measured at year 20 | Before | After |
|---|---|---|
| Blocks with two neighbours 20 points or more above them, four small towns | 12.8% | 4.5% |
| The same at 30 points or more | 1.8% | 0% |
| Points a block gains, ten years on, from towers of 10 times their lots on every block within 160 m, small towns (48 blocks) | 1.6 | 2.2 |
| From towers of 20 times their lots | 4.9 | 5.1 |
| From towers of 40 times their lots | 6.7 | 8.4 |
| The worst any block did with the towers of 20 | -3.1 | +1.3 |
| The largest town (834 blocks, 12 of them ringed): towers of 20, of 40 | 4.3, 6.0 | 3.4, 6.6 |

Size counts all the way up, and building round a block no longer costs it. In the
saved town of the tests a block at 51 goes to 56, 59 and 63 with office towers of
10, 20 and 40 times their lots round it, and falls to 46 where the towers of 20
stand empty. Blocks within 160 m are a third of who walks past in an even town, so
a block downtown, with thousands going by already, gains less from the same towers.

The town as a whole (14 towns, 15 years): office, shop and apartment rents and every
vacancy move by less than luck does. Sheds rent 3.6% lower, with 3.2% more of them
built.

**The shops' own catchment** still weighs the workers and homes within 270 m. What a
shop can pay is its catchment over its address's rent, each against the town's, and
the walkers of a whole town are spread far more evenly than its rents. Read off
them, shop leases signed 10% dearer over 14 towns.

**Tried and dropped.** Jobs, homes and shops each with their own log: office
towers in place of the houses and shops round a block then cost it two of the
three, and towers of ten times their lots were worth under a point to it. The town's average by
land: houses on the empty edge took 5 to 10% off rents across the small town.
By the feet that stand today: a new district of towers was measured mostly
against itself, and lost up to half its gain. A tower going up counted before it opened:
its people left again the day it did, until its leases signed.

**What to know.** A block round which nothing is built slips a point or two
over decades. Old saves keep their scores and walk to the new ones at 7% of the way a
month, which has no source and is a judgement. A building on land you have leased
out has no rent roll in the game, so it counts at its market's occupancy.
