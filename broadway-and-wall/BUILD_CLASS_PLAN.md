# BUILD CLASS — WHY "BUILD CHEAP, FIX IT LATER" WINS, AND THE REVAMP

**Status (2026-10): built — see §8 and §9.** **Generated city, not Manhattan.** Every number here is from a generated city,
like every other harness in this repo.

Owner's ask (2026-10): *"Currently I think it's best to build as cheap quality as
possible then just improve it as you go along and it seems unbalanced. I'd like
this entire system revamped and rethought … somewhat simplified to manage but
more depth … certainly more depth on how it impacts your investment."*

Read CLAUDE.md first. The ask is treated as a hypothesis. It holds, and the
measurement below says why. **The fix is not to make cheap worse.** It is that
four real things a build quality decides are not modelled at all, so the only
thing the slider moves is a cost line and a thin rent line.

Lanes: other agents own UI, Market/Economics and Graphics. This plan is the
engine side of quality. Where it touches their lanes it says so (§6).

---

## 1. What the slider does today

One number, `buildSpec` 0..1 (0.5 = market), set at groundbreak.

| channel | where | effect, spec 0 → 1 |
|---|---|---|
| hard cost | `specCostMult` (proforma.ts) | ×0.69 → ×1.31 |
| rent | `specRentMult` (value.ts) | ×0.90 → ×1.10 |
| cap rate | `specSpread` (value.ts `capRate`) | +15bp → −15bp |
| condition ceiling | `condCeiling` | 0.90 → 0.995, decays 0.0027 → 0.0017 /yr |
| opening condition | dev.ts delivery | `min(ceiling, 0.90 + 0.09·spec)` |

What it does **not** touch: who the tenants are (`rollCredit` reads location
only), how long they sign (`termBandM` reads credit), how fast the plant wears
(`COND_DECAY` is per class, spec-blind), how occupancy behaves in a downturn,
lease-up speed, the lender's appetite, or who buys it on exit. Rivals and city
stock all build at 0.5, so there is no competitive set to be above or below.

## 2. Measured

### Day one — the pro forma (`planDevelopment`, 25-26 lots, demand > 55, 8 floors, 60% cover)

| spec | total cost | stabilised NOI | value ÷ cost (office) | value ÷ cost (flats) |
|---|---|---|---|---|
| 0.00 | 0.73× | 0.89× | **0.687** | **0.995** |
| 0.25 | 0.86× | 0.95× | 0.645 | 0.934 |
| 0.50 | 1.00× | 1.00× | 0.613 | 0.888 |
| 0.75 | 1.14× | 1.05× | 0.588 | 0.855 |
| 1.00 | 1.28× | 1.11× | 0.569 | 0.829 |

**Strictly monotone: the cheaper the bones, the better the deal, on every lot.**
Total cost spans 1.76×; NOI spans 1.24×. Probe: `test/_spec-pf.mjs` (scratch).

### The hold — `test/build-spec-arms.mjs` widened to spec 0 and 1

(Measured on the base BEFORE main's `7cdaf00`, which widened spec rent and cap
and added the static tours-first factor; §9 is the current comparison.)

4 seeds × 30 y × 6 new offices, unlevered, Fund plan, every letter signed at
asking, PV at 7%. Cost is **hard cost × spec only**, so it understates the
cheap side's edge (soft cost and contingency scale with hard). "+capex" buys
every programme as soon as it is allowed.

| arm | spec | build cost | rent ÷ idx | NOI − capex | PV − cost | beats Standard |
|---|---|---|---|---|---|---|
| floor | 0.00 | $75M | 1.52 | $422M | **$147M** | 3 / 4 |
| floor + capex | 0.00 | $75M | 1.55 | $411M | $109M | 2 / 4 |
| budget ("Box") | 0.28 | $94M | 1.63 | $455M | **$145M** | **4 / 4** |
| budget + capex | 0.28 | $94M | 1.68 | $441M | $95M | 1 / 4 |
| Standard | 0.50 | $109M | 1.67 | $434M | $104M | — |
| Standard + capex | 0.50 | $109M | 1.76 | $499M | $109M | 1 / 4 |
| signature | 0.88 | $135M | 1.83 | $506M | $107M | 1 / 4 |
| trophy | 1.00 | $143M | 1.87 | $503M | $100M | 1 / 4 |

Read:
- **Cheap wins the 30-year hold too, not just day one.** Budget beats
  Standard on every seed; floor on 3 of 4. Trophy earns ~$80M more NOI − capex
  than floor over thirty years and still loses, because it paid ~$68M more
  up front and nothing makes the extra rent *safer*. Per-seed spreads are wide
  (−$62M to +$138M), so read the paired column, not the means.
- **"Fix it later" through programmes does not pay** in this run — every
  +capex arm except Standard's is behind its own no-capex arm. What the owner
  is seeing is mostly the *build cheap* half: the upfront saving is never
  clawed back by a cheaper building's operation. The gut route (§2, point 3)
  was not in this probe; step 0 adds it.
- So step 1 (wear and opening grade) and step 3 (flight to quality) carry
  the weight; programmes are not where the exploit lives.

### Why "fix it later" works

1. **Condition is the big rent lever, and every spec can buy it.** Condition runs
   0.62 → 1.20 on rent and +185 → −40bp on cap. Spec runs 0.90 → 1.10 and ±15bp.
   A spec-0 office opens at its ceiling 0.90, which reads "good" (≥ 0.865 is the
   top of the table), so it collects the full 1.20× for ~13 years on the Fund
   plan — exactly what a trophy collects. Trophy only pulls ahead once the cheap
   ceiling decays, and slowly: 1.16× vs 1.20× at year 30.
2. **The plan bill does not know the plant is cheap.** Wear is spec-blind, so a
   value building costs the same reserve per foot to hold at "good" as a trophy.
   And since the reserve is priced on asset value, the cheaper building pays
   *less*.
3. **A gut upgrades the bones.** `sim.ts` steps spec `0.4 × (0.75 − spec)` on
   completion. From spec 0 that is two-thirds of the way to "standard" in one
   job; a second gut gets past it. The one thing condCeiling says money cannot
   buy, money buys.
4. **There is no downside in the cycle.** Cheap and trophy space lose tenants at
   the same rate in a glut, so the cheap building's risk profile is identical
   and its yield is higher. In life this is the single largest difference.

## 3. What real quality buys (the missing mechanisms)

Each is a fact about the business, not a balance lever.

- **Flight to quality.** When vacancy is high, rents on good space come down to
  where tenants in lesser space can afford to trade up, and they do. Lesser
  space empties first and refills last. Recent prints: Washington trophy vacancy
  ~10% against ~26% for B/C; Houston trophy 21% against 27.5% Class A overall
  (Q4 2024); CBRE: Class A/trophy rents up ~3%/yr since 2021, everything else
  down ~1%/yr. Quality is a **beta**, not just a level.
- **The tenant pool.** Credit tenants and long terms gather in good buildings —
  a bank does not sign fifteen years in a building that leaks. Lesser space lets
  to smaller, weaker, shorter covenants: more rolls, more downtime, more TI and
  commission cycles, more defaults.
- **Plant life.** Value-engineered systems, roofs and façades wear out sooner.
  The reserve a value building needs to stand still is higher, per foot, than a
  premium one.
- **Exit and debt.** Core buyers and the life company want Class A; Class B/C
  trades value-add, to a thinner pool, at a wider and less certain cap
  (Chicago CBD: stabilised A 9.25-11% vs value-add 10.75-12.75%, H1 2026).
- **You cannot retrofit bones.** Floor-to-floor, column grid, core, slab — what
  you built is what you have. A re-clad and re-plant lifts a building about one
  class, at more than it would have cost to build it in, and with the building
  empty while it happens.

## 4. The revamp — three layers, one new decision

Kept simple for the player: **one choice at groundbreak** (four named tiers),
**the two dials they already have** (service, plan), and **one label they read**
(Class A / B / C).

### Layer 1 — Bones (chosen once, permanent)

Snap the slider to four tiers. The number stays 0..1 underneath so saves and
every reader keep working.

| tier | spec | hard cost | what it is |
|---|---|---|---|
| Value | 0.15 | ×0.78 | value-engineered box, short-life systems |
| Standard | 0.50 | ×1.00 | what the street builds |
| Premium | 0.75 | ×1.155 | better skin, plant and lobby; institutional grade |
| Trophy | 0.95 | ×1.28 | name-on-the-building |

(Cost column is the existing `specCostMult`, untouched.)

Bones now set, in addition to today's ceiling:
- **plant wear rate** — `COND_DECAY × wearMult(spec)`, value wears faster.
  Shape parameter; calibrate on component-life tables (BOMA / RSMeans
  life-cycle: value-grade roofing and HVAC replacement cycles run materially
  shorter than institutional-grade). The plan bill already scales with wear, so
  this lands on the capex line by itself.
- **the opening grade** — a value building opens "standard", not "good". New
  is not the same as good; a value box is new and ordinary on day one.

### Layer 2 — Condition (unchanged mechanics)

`condIdx`, decay, the plan, programmes, gut — as today. Two changes:
- **A gut lifts bones at most one tier**, and the step is priced: the retrofit
  share of `RENO_COST_PSF` rises with the target spec. A gut never takes a
  Value box past Premium-minus. Replaces the `0.4 × (0.75 − spec)` step.
- Condition stops being the only premium a cheap building can buy — Layer 3
  reads bones and condition together.

### Layer 3 — Class (derived, what the market sees)

`classIdx = f(bones, condition, age against the city's stock)` read every
month, labelled A / B / C (+ "Trophy" at the top). Relative, because Class A is
relative: when a new tower delivers next door, everybody else moves down a
notch. This is the label on the tape, the rent roll and the leasing desk.

Class is the one input to five channels:

| channel | today | after |
|---|---|---|
| rent level | spec ×0.90–1.10 + condition | unchanged in level (§5) |
| **rent & occupancy beta** | none | arrival and renewal odds tilt toward high class as city vacancy rises above natural, away as it falls (flight to quality, both ways) |
| **tenant pool** | `rollCredit(location)` | `rollCredit(location, class)` → credit, and via `termBandM` term, deposit, default odds |
| **exit** | spec ±15bp | class-keyed buyer pool: cap spread and months-to-sell; C trades value-add |
| **debt** | life co `minCondition` | life co keys on class; C is bridge / regional only |

### Opex

The owner asked "maybe opex, not sure". **Recommended: not directly.** The
service dial already owns operating spend (Lean / Market / Institutional), and
operating cost follows the building's station through `locOpexMult`. A value
building's real extra cost is capital — plant replaced sooner — and that is
Layer 1's wear rate, which reaches the Books as capex, which is where it is in
life. One new opex channel would be a second answer to the same question.

## 5. What "balanced" means here — and what it must not mean

**Not** "every tier earns the same", and **not** "trophy wins". The real answer
depends on where and how long:

- Value should still win a **merchant build into a hot fringe market, sold at
  delivery** — cheap, fast, nobody holds it through a downturn.
- Trophy should win **prime dirt held through a cycle** — the beta and the
  tenant pool pay for themselves when the market turns.
- Standard / Premium are the long middle.

Acceptance (report, not gate): over the paired-seed arms in §7, **no tier is
best in every (location tercile × hold length × leverage) cell, and the best
tier rises with demand score and with hold length.** If Value still wins prime
30-year levered holds, a mechanism is missing; if Trophy wins the fringe flip,
one is overweight. Do not move `specCostMult`, `CONDITION_RENT_MULT`, or the
location tables to get there — those are calibrated, and the fault was never in
them.

Rent level is deliberately left alone in this plan: the A/B spread already
compounds spec × condition (1.10 × 1.20 = 1.32× over a standard B), which is
inside observed A/B asking spreads. Re-examine only if §7 shows the beta and
tenant pool channels are right and the level still is not.

## 6. Lanes

- **Market / Economics** — the flight-to-quality tilt reads city vacancy vs
  natural and lives in `absorption.ts leaseFactors` / `renewalIntent`. It must
  **redistribute** demand by class, not create it: the city's total take-up in a
  month is unchanged, only who wins it. Agree the hook before either side edits
  absorption.ts. Rivals choosing a tier (so the city has a real competitive set)
  is a supply-side change and is theirs to schedule.
- **UI** — DevelopDesk's slider becomes four tier buttons with a one-line
  "what you're buying" per tier; the holding card gains the Class label. The
  engine exposes `buildTier(spec)`, `classOf(rec, h, s)` and a per-tier pro
  forma read; layout is theirs.
- **Graphics** — optional: tier as a material/finish cue on the building.

## 7. Owner's decisions (2026-10)

- **A score, with the letter read off it.** 0-100, shown with its breakdown;
  the letter (Trophy / A / B / C) is the street's word for it. Everything
  that should slide reads the score; only yes/no gates read the letter or tier.
- **The score is the building only.** Structure 40 (the bones you built),
  condition 35 (the plant today), competitiveness 25 (age against the city's
  own stock in that use). Location stays out — it is already priced on its own
  and folding it in would count it twice. Service stays out — it is how the
  building is run, and renewals already read it.
- **No facade choice for now.** Taste, and the game already has many looks.
- **A second construction lever later: systems / energy performance.** Code
  minimum / efficient / high performance — the one place opex belongs (energy
  is ~a quarter to a third of office opex; Eichholtz, Kok & Quigley 2010 found
  ~3% rent and ~16% price premia for energy-rated offices), with exposure to
  energy prices and carbon rules as the long-hold risk. Its own phase, after
  this one is measured; touches the Market agent if energy prices exist.
- **The thing to close: build cheap, collect good rents, sell at a profit.**
  The flip should still exist — into a hot market it is a real timing bet —
  but it must not be a free mechanism. The fix is that **the buyer prices what
  the seller is walking away from.**

## 8. What was built (branch `claude/build-class-plan`)

Built on top of main's `7cdaf00` ("Build spec earns what better buildings
earn"), whose rent (±15%), cap (±40bp) and static "tours first" factor stay.
Nothing calibrated was retuned: `specCostMult`, `specRentMult`,
`CONDITION_RENT_MULT`, the location tables, programme costs and lifts are
untouched.

| piece | where | what |
|---|---|---|
| four tiers | `value.ts` `BUILD_TIERS`, `buildTier` | Value 0.15 / Standard 0.5 / Premium 0.75 / Trophy 0.95 on the existing 0..1 spec |
| cheap plant wears out sooner | `value.ts` `specWearMult`, applied in `leasing.ts` monthly decay | ×1.21 Value, ×1.0 Standard, ×0.85 Premium, ×0.75 Trophy; the plan bill scales with it |
| new is not good | `value.ts` `openingCondIdx`, used at delivery in `dev.ts` | below market spec opens lower in the "good" band; Standard and above open where they always did |
| building score | `value.ts` `buildingScore`, `buildingGrade`; `sim.ts` `stampStockVintage` → `s.stockVintage` (yearly) | 0-100, Trophy ≥ 90, A ≥ 72, B ≥ 50, C below |
| tenant pool | `leasing.ts` `rollCredit(…, score)` | score shifts the covenant draw, centred on 55 (ordinary standing stock), so a typical building draws as before; term follows credit |
| deposit bug | `leasing.ts` rent-roll seeding | the deposit was sized on a second, independent credit draw; now one covenant per tenant |
| flight to quality is a beta | `absorption.ts` "Specification" row × `qualityCycle` | 1.0 at natural vacancy, up to 1.9× in a glut, down to 0.6× when tight |
| …on the way out too | `leasing.ts` `renewalIntent` `fClass` | soft market: budget-building tenants trade up at the roll |
| buyer prices the reserve | `value.ts` `capRateFor` `reserveSpread` | the extra plan reserve a building needs over market-spec plant, capitalised (on a new office ~+5bp Value, ~−6bp Trophy) |
| life company | `debt.ts` `conditionOk(…, spec)`, `originate(…, spec)` | will not lend on Value bones, however new |
| desk | `DevelopDesk.tsx` | four tier buttons with cost / rent / wear per tier; presets snap to tiers |
| card | `PortfolioPage.tsx` ops row | "Building score 78 · Class A — Standard bones 20/40 · condition 33/35 · against the city's stock 24/25" |
| harness | `test/build-class-arms.mjs`, `pnpm class-arms` | tiers × flip at 36/48/60 months × 25-year hold, real budget (hard × spec + soft + contingency), paired seeds, phase at each sale |

Not built here, on purpose:
- **Gut renovation cap.** Main's step (`0.4 × (0.75 − spec)`) already lifts less
  than one tier from every starting point, which is what §4 asked.
- **Rivals choosing a tier.** Supply side; the Market agent's to schedule. Until
  then all city stock reads spec 0.5, which is why the score's tenant-pool
  centre (55) and the cap reserve (difference from market spec) are both set
  so ordinary stock is unchanged.
- **Months-to-sell by class.** No hook in the sale-timing model yet.

## 9. Measured after the build

`pnpm class-arms`, 4 seeds × 25 y × 6 offices, unlevered, Fund plan, PV at 7%,
3% sale cost. **First run kept the bought buildings' rent rolls** (EMPTY=0):

| | before (main) | after (this branch) |
|---|---|---|
| Value − Standard, sold at 36 m | ≈ +$5.9M | ≈ +$6.2M |
| Value beats Standard on the flip | 4/4 seeds | 4/4 seeds |
| Value − Standard, 25-year hold | ≈ +$5M | ≈ −$3M |
| Value beats Standard on the hold | 2/4 | 2/4 |

Read: the hold moved the right way; **the flip did not close**. The probe was
the reason it could not: every arm collected the same in-place leases for
years, so the sale priced those leases, not the tier. All twelve sales also
landed in recovery or expansion, so "loses into a soft market" was never
sampled. The harness now opens every delivery EMPTY (the default). One-seed
smoke on the empty version: Value − Standard at 36 m fell to +$0.8M on a
$12.5M Standard budget. **Open item: the full empty run, and a sale forced into
a downturn**, before calling the flip closed.

`pnpm check` on this branch: `conserve` reconciled every month (4,019).
Two failures are also on main and not from this change —
`advance.mjs` "regional quotes ≥ 30% of the opening tape" (main 27%, here 25%)
and `delivered-condition.mjs` (the delivered holding is gone a year later,
same crash on main). `invariant-play`-area "letters arrived on the desk" failed
once here and was not re-checked on main. `baseline:check` reported 30 of 45
metrics moved (rent indexes −55% to −63%) — far outside anything this change
touches, and main's BASELINE.json predates ~300 commits; **not regenerated
here**, left to the economy work.

## 10. Audit, 2026-12-04 — do the four tiers work in every class?

Owner's ask: *"Make sure the quality of buildings (value, standard, trophy,
etc) all 4 are working properly for each asset class. Compare the build cost,
the rent differences it achieves, the demand for it."*

### Day one, same lots, same month (`test/_tier-probe.mjs`, scratch; seed 12007, month 48, 10 lots per class)

Ratios are to Standard on the same lot. YoC = stabilised NOI / total cost.

| class | tier | total cost | rent | NOI | YoC % | exit cap % | building score |
|---|---|---|---|---|---|---|---|
| office | Value | 0.81 | 0.89 | 0.87 | 7.01 | 6.55 | 58 (B) |
| | Standard | 1 | 1 | 1 | 6.79 | 6.58 | 77 (A) |
| | Premium | 1.14 | 1.09 | 1.09 | 6.67 | 6.81 | 88 (A) |
| | Trophy | 1.25 | 1.16 | 1.17 | 6.58 | 6.82 | 96 (Trophy) |
| flats | Value | 0.79 | 0.94 | 0.93 | 6.87 | 7.17 | 60 |
| | Standard | 1 | 1 | 1 | 6.14 | 7.18 | 78 |
| | Premium | 1.15 | 1.05 | 1.07 | 5.84 | 7.13 | 89 |
| | Trophy | 1.27 | 1.10 | 1.13 | 5.69 | 7.16 | 98 |
| retail | Value | 0.81 | 0.92 | 0.93 | 5.14 | 5.80 | 60 |
| | Standard | 1 | 1 | 1 | 4.84 | 5.80 | 79 |
| | Premium | 1.14 | 1.06 | 1.05 | 4.66 | 5.80 | 90 |
| | Trophy | 1.24 | 1.11 | 1.09 | 4.55 | 5.80 | 98 |
| industrial | Value | 0.84 | 0.92 | 0.94 | 2.05 | 6.05 | 59 |
| | Standard | 1 | 1 | 1 | 2.11 | 6.05 | 78 |
| | Premium | 1.11 | 1.03 | 1.01 | 2.09 | 6.05 | 89 |
| | Trophy | 1.20 | 1.04 | 1.01 | 2.05 | 6.05 | 97 |

Read: cost and rent move in every class, but the rent a tier buys is smaller
than its cost in all four, so Value has the best yield on cost in office,
flats and retail, and industrial is flat across tiers (Trophy: +20% cost,
+1% NOI). The exit cap does not move with the tier at all.

### Why the exit never prices quality

`econ.capFit[k][2]`, the cap grid's spec slope, was **exactly 0 in every
class** after ten years (seed 12007): all 600 prints on the tape were spec
0.5, because every firm built the market spec (dev.ts, "7.22") and the
standing stock carries no spec. Buyers do price the tier when asked
(`test/_tier-buyers.mjs`: a new Trophy office is worth 1.191x Standard to a
generic bidder against 1.172x its NOI — lower reserve, longer-life plant;
Value 0.838x against 0.866x), but no such sale ever happened, so the grid —
and every pro forma's exit — never learned it.

### Band rent read was noise in the top bands — fixed

`tickBands` SET each band's swing to the raw six-month mean of its comps, so
one deep-package lease in a thin top band repriced every building at that
score. Now filtered with the class read's own gain (`filteredBandReadOut`).
Annualised sd of the band swings, years 1-10, seed 12007 (`test/_band-vol.mjs`):

| | before | after | worst band before → after |
|---|---|---|---|
| office | 12.4% | 8.5% | b8 16% → 6% |
| retail | 15.4% | 5.6% | b8 43% → 7% (range 0.42-0.95 → 0.51-0.92) |
| industrial | 9.2% | 5.0% | b7 15% → 6% |
| flats | 1.0% | 1.1% | (own survey path, untouched) |

What is left is a LEVEL, not noise: the top retail bands sit 10-50% under
their static premium and flat band 7 at 0.57-0.89, for years. That flattens
the tier gradient in those classes and is the next thing to explain.

### City builders choose a tier — built

A scheme that clears at the market spec is priced at all four tiers and the
firm builds the one with the largest `tierProfit` (the build desk's profit
line, now shared). The desk's Quality lever shows every tier's cost, NOI,
yield on cost and profit. Ten years, seed 12007 (`test/_tier-choice.mjs`):
the firms still chose Standard almost everywhere, ~1 in 10 flat schemes went
Value, none Premium or Trophy; the tape still held only spec-0.5 prints; no
change in speed (231 s against 235 s). So the choice was not what held
quality back: on the firms' own numbers it rarely pays.

### Where it pays — best tier by location (month 48, ~130 lots per use)

| use | demand <40 | 40-55 | 55-70 | 70+ |
|---|---|---|---|---|
| office | Value 62/62 | Value 25/25 | Value 23, Trophy 1 | Value 13, Standard 3, Trophy 5 |
| flats | Value 62/62 | Value 25/25 | Value 24/24 | Value 14, Trophy 7 |
| retail | Value | Value | Value | Value 21/21 |
| industrial | Value | Value | Value 23, Premium 1 | Value 21/21 |

The direction is right for office and flats (§5: the best tier rises with
location), but Value is far too dominant, and retail and industrial never
reward quality. Leads, in order:

1. **The capital plan is under the evidence.** `CAP_PLAN_RATE` 0.34% of value
   is tagged [S≠] and was set to match the old automatic plan. Capex on
   traditional property types runs ~20% of NOI (Green Street, via Nuveen
   2026), about 1.2% of value at a 6% cap, of which leasing capital is
   roughly half; the plan plus re-letting here is ~13% of NOI on a new
   office. Every tier's wear multiplier scales this bill, so a short-life
   plant is under-charged in proportion. Whole-economy change: needs the
   owner's call and a baseline.
2. **The top-band level discount** above (retail, flats).
3. **Buyers' growth ignores the building's own ageing** (economic
   depreciation, faster on lesser bones): `valueTo`'s g is the class's and
   the submarket's, never the building's.
4. **Standing stock has no spec**, so the tape only learns from new builds.

### The capital plan, sized to the evidence — built (2026-12-04, second pass)

`CAP_PLAN_RATE` 0.34% → 1.2% of value a year (types.ts, sourced there):
the Fund plan on the opening stock went from 3.0-3.4% of NOI to 10.5-12.0%,
against NCREIF building improvements at 12.0% (He et al., AEA 2018). And the
desk's and firms' profit line (`tierProfit`) now capitalises the plan a
scheme needs beyond the market spec's (`reserveGap`), the deduction every
bidder already makes (`valueTo` `cx`).

What a generic bidder pays, relative to Standard (month 48, seed 12007):

| class | Trophy NOI → buyer value | Value NOI → buyer value |
|---|---|---|
| office | 1.184 → 1.227 | 0.857 → 0.854 |
| flats | 1.165 → 1.198 | 0.910 → 0.798 |
| retail | 1.110 → 1.185 | 0.920 → 0.875 |
| industrial | 1.106 → 1.143 | 0.918 → 0.897 |

Best tier by location after it: office, demand 70+: Trophy 17 / 21 (was 5),
55-70: Trophy 3; flats, 70+: Trophy 8 / 21 (was 7). Retail and industrial:
Value on every lot still.

Paired against main (seeds 12007, 550991, 180 months, tools/baseline.mjs):
bank charge-offs 0.04% → 0.09% of book a year (both seeds), land p90 −23%,
land median +9%, industrial rent index +11%, vacancy down in office, flats
and industrial, employment and floor area within 2%. `conserve` 2 seeds x 300
months: every dollar reconciled, capex among the categories exercised.

Still open:
- ~~**The quality bands carry location.**~~ Split, §11.
- **Lenders size on NOI before reserves** (debt.ts `stabViewFor`, the DSCR and
  debt-yield tests); real underwriting is on net cash flow after replacement
  reserves and, for commercial, TI/LC. BANKING.md's lane.
- **Buyers' growth ignores the building's own ageing.** With the plan now
  carrying the cost of holding condition, the remaining drift is the ceiling
  and competitiveness; small in this model, not yet measured.

## 11. The address and the building, read apart (2026-12-05)

Owner: *"I think a trophy building should have much higher rents than 13%"*
and *"yes do both"* — split the market's correction into a location part and
a building part, and make the spec premium each class's own.

**The split.** A comp's rent over its static premium (`nb / idx`) is now
read as two swings multiplied: the address's (`econ.locBands`, ten bands of
`locScoreOf` — the demand score, a shop's walk-in draw) and the quality
band's (`econ.bands`, on `overallScore` as before). Each month the quality
bands are filtered on the deals with their address's swing taken out, then
the address bands on what the quality bands leave (one backfitting pass,
the same Kalman gain as the class read). Each set is re-centred on its own
evidence, so the level stays the class index's. Flats do the same off the
blocks' asking survey: `measureFlatBands` now also reports each address
band's ask over market net of its blocks' quality band (`pxL`). Every
market rent reads both swings (`swingOf`), and every comp records both, so
a lease's normalisation matches the rent it was priced at.

The location risk premium (`locRiskPremium`) is read at the address with an
ordinary building on it (building score 50), not at the building's own
score: a better building no longer moves itself into another band's risk
record.

**The spec premium by class** (`SPEC_RENT_SLOPE`, value.ts, sources there),
Trophy over Standard at one address: office +20%, flats +18%, industrial
+12%, retail +13.5% (unchanged: no source holding the trading area fixed).
Value under Standard: −15%, −14%, −9.5%, −10.5%.

**Measured** (seed 12007, month 120, `planDevelopment` on the same lots at
Trophy and Standard; main → this):

| class | exit cap, Trophy − Standard | Trophy NOI over Standard, by demand <40 / 40-55 / 55-70 / 70+ |
|---|---|---|
| office | +0.22 / +0.05 / −0.12 / +0.03 → 0.00 everywhere | 18 / 23 / 25 / 18% → 21 / 20 / 19 / 20% |
| flats | +0.17 everywhere → 0.00 | 12 / 8 / −1 / 24% → 26 / 20 / 11 / 27% |
| retail | 0.00 → 0.00 | 10 / 6 / 5 / 9% → 11 / 9 / 7 / 6% |
| industrial | ~0 → 0.00 | 18 / 12 / 6 / 3% → 10 / 7 / 5 / −10% |

The office quality bands now sit at 0.96-1.03 (main 0.69-1.06): what they
carried was the address, and it is now in the address bands (0.94-1.02).
Retail's address bands fall with the address (1.19 at band 2 to 0.70 at
band 8) and its quality bands still fall with score too: where every good
building sits on a good corner the two cannot be told apart, and the split
between them is the data's, not a rule's.

Best tier (the firm's choice, most profit): office 70+ Trophy 5 / 19, flats
70+ Trophy 7 / 19, Value nearly everywhere else in every class — on these
costs (+21-26% for Trophy) the extra rent pays only at the best addresses.

Still open:
- ~~**The top industrial quality band lets cheap.**~~ It was thin, §12.
- Retail's spec slope has no location-controlled source.

## 12. A thin band is believed as far as its evidence (2026-12-05)

**Measured first** (seed 12007, `test/_ind-band.mjs`): industrial's top
quality band (score 80-90) held **3 sheds, 1.4% of the class's stock**, and
15 leases in eight years (band 5: 336). At year 10 one of its three was let,
19% of the band. Its swing (0.80) was a deal or two wandering, and the
kernel read it whole for every shed scoring near it, a new Trophy among
them. Its static premium was not the fault: its leases signed −7% under it
on average with renewals at +22%, about the scatter of its neighbours.

**Fix** (bands.ts `believe`): what rents read (`bands[k].read`,
`locBands[k].read`) is each swing moved toward the class's mean by
Bühlmann-Straub credibility, Z = VHM / (VHM + P), with P the band's own
filter variance and VHM the bands' spread less what their uncertainty
explains — the same estimator the location risk table uses. The filter's
own state is untouched; tenants' moves still read the raw swing.

**After** (seed 12007, year 10, Trophy over Standard NOI on the same lots):

| class | <40 | 40-55 | 55-70 | 70+ |
|---|---|---|---|---|
| industrial | 10 → 12% | 7 → 12% | 5 → 12% | **−10 → +11%** |
| office | 21 → 28% | 20 → 28% | 19 → 25% | 20 → 22% |
| retail | 11 → 12% | 9 → 11% | 7 → 12% | 6 → 13% |

The office and industrial quality bands read 1.00 at every score: the
spread between them is smaller than the filter's own uncertainty about
them, so nothing is believed until the bands really part (a glut of new
towers, a flight to quality). Office Trophy runs above its +20% spec
premium because a new Trophy also opens at a better condition.

Still open:
- **Flats' bands are not shrunk**: their swing chases the blocks' asking
  survey and carries no variance. Band 7 reads 0.55 at year 10 (main 0.53),
  so a Trophy block at a 55-70 address nets only +9%. Needs the survey's
  sampling variance per band to feed the same credibility.

## Do not

- Do not shave cheap rents or add a penalty multiplier. The cheap building is
  not worse because we say so; it is worse because its plant dies sooner, its
  tenants are weaker, and it empties first.
- Do not rank on terminal net worth (QUALITY_BALANCE_PLAN.md: the exit lands
  wherever the cycle lands). Rank on PV of cash flow less real cost, paired.
- Do not tune any coefficient until the tiers sort the way §5 says.
