# Competitor audit: how smart are the firms, and how different are they? (2026-12-10)

An investigation, not a fix. No engine code was changed. Every number below comes from a run at
`8e82ea3` (origin/main, 0 commits behind), engine bundle rebuilt first. Any probe that ran past
year 30 revived a game that had ended (none needed it: `revived 0` on all four 50-year runs).

## The runs

All runs use the standard town (`BW_SIZE=town`, the town of `loadCity(0)`) and the market seeds
**12007, 4242, 73303 and 550991**.

| run | what | months |
|---|---|---|
| `tools/firm-iq.mjs` | the existing scorecard: 3,502 firm building purchases followed, 89,769 firm-buyer talks | 4 × 360 |
| cohort probe | every firm, loan, buy and sale; a yearly book snapshot; the cohort alive at year 1 | 4 × 600 |
| variety probe | at months 36, 120 and 240, every living firm's own number (`firmLimit`) for the same 120 buildings at their appraisal | 4 × 240 (12 samples, 1,440 buildings) |
| build probe | every firm job from start to 36 months after delivery | 4 × 360 |
| existing tests | rival-smart, firm-mind, visible-buyers, ownership, rival-parity | as written |

The probes were scratch files and are not committed. Their method is described in each section so
they can be rebuilt. Code reading, cited by file:line, backs the "script or decision" and "same
rules" sections.

---

## Scorecard

| question | verdict | the numbers |
|---|---|---|
| **1a. Buy below their own value, sell above it** | **pass on the buy side, weak on the sell side** | 3 of 3,463 buys (0.1%) paid more than the buyer's own number; median price was 0.967 of it. On the sell side, 25% of unforced sales went below the seller's own value of keeping the building (22% of voluntary sales, 48% of quiet sales). |
| **1b. Time the cycle** | **fail** | Firms spend about the same each month in every phase: $6.4–6.7M of buildings in each. Net buy share is 0.25 in the cheapest third of months and 0.23 in the richest. The median purchase earned 0.914 of what buying the index over the same months earned (PME). 97% of refinancings happen in the balloon month itself. |
| **1c. Walk from deals that don't pay** | **pass** | 20,492 talks were walked away from and 45,014 expired, against 3,511 closed. Only 20 closed outside the zone between seller's floor and buyer's limit. |
| **1d. Builds pay off against the pro forma** | **cannot be graded as built; pays on cost** | Only 74 of 472 firm starts carry the yield on cost they were underwritten at. Realised NOI two years after delivery is 9.3% of the build budget, 2.7 points over the market cap at the start. Land funds realise 3.1% levered against a 19.9% hurdle. |
| **1e. Realised returns vs underwritten and a benchmark** | **weak** | Firm PME is 0.978. 5 of 8 kinds of money clear their own hurdle: value-add funds make 8.2% against 16.1%, merchant builders 17.3% against 21.7%, land funds 3.1% against 19.9%. Realised returns fall 0.28% a year below underwritten for each extra bidder in the room. |
| **1f. Competent-investor mistakes** | **several** | 36% of levered building buys have a going-in cap below the loan coupon. Forced selling is no worse in a crash than in a boom (3% of sales in every phase), because the firm's debt rules are softer than the player's (Q4). No run-down: condition median 0.74, p10 0.67. Occupancy runs at market (0.96 vs 0.95). |
| **2. Decide or script** | **the price is decided; what surrounds it is scripted** | 0 coins in the firm files. Bid, sale reserve, build test and accept-or-counter are computed. Leverage, the balloon ladder, distress, new money, entry, mergers and distributions run on fixed rules. |
| **3. How different are they** | **across kinds yes; within a kind near-copies** | Kind of money explains **91–99%** of the spread in firms' numbers for the same building. Two firms of one kind correlate 0.96–1.00 across buildings and pick the same plan 94–100% of the time. Their levels differ by a typical 1–4%. |
| **4. The player's rules** | **partly** | The same lending desks and price law, and the same buy closing cost. Firms are spared covenant sweeps, cures, recourse, prepayment penalties, leasing commissions and construction overruns; they also read the player's true rent roll. The player is spared the 19-month planning lead and deal capacity. |
| **5. 25–50 years** | **stable, but not cycle-driven** | Of the 73 firms alive at year 1: 70% alive at year 10, 52% at year 25, 38% at year 50. Core, pension and REIT money survives; operators and merchant builders do not. Failures do not cluster in recessions. 547 merchant builders came and went: median life 30 months. |

---

## Q1. How smart are they?

### Buying: disciplined, and roughly as good as the appraisal
- **Own-number discipline** (firm-iq §2):
  - 3 of 3,463 purchases (0.1%) closed above the buyer's own number by more than the month's drift. The median price is 0.967 of it.
  - On closed talks, 0.1% were above the limit the firm carried into the talk.
- **Shading:** the price moves to 0.005 closer to the firm's own number for each extra bidder (±0.001).
- **Winner's curse is still there:** realised minus underwritten unlevered return falls 0.28% a year per extra bidder (±0.05%, n 2,557). In rooms of 7+ bidders the winner's surplus is about zero (0.1%).
- **Valuation skill** (firm-iq §1, deeds sold on to a third party, n 1,162):
  - The firm's error sd is 0.248 with bias 0.010. The engine's hidden appraisal does 0.250 with bias −0.025.
  - Pension accounts forecast best: 0.170 against the appraisal's 0.205.
  - Syndicators and value-add funds are the noisiest (0.308 and 0.304). Their departures from the mark barely carry through to outcomes (slope 0.21 and 0.59).
- **The firm's read of what the market pays** (`ownRead`) is weaker: sd 0.333, against the appraisal's 0.252.
- **Learning is visible:**
  - The least experienced third of firms err 1.49× the appraisal on that read; the most experienced third 0.99×.
  - On the limit, the ratio falls from 0.97 to 0.91.
- **Core money pays above the appraisal:** pension accounts pay a median 1.145× the hidden mark, core funds 1.162×. They still forecast outcomes better than the mark does, so this is a low required return, not a mistake.

### Selling: a share of sales go below what keeping is worth to the seller
Of the unforced firm sales with a seller's keep value (n 2,064), 25% went below it. By kind:

| kind | share of unforced sales below keep |
|---|---|
| value_add_fund | 54% |
| core_open_end | 41% |
| pension_sma | 37% |
| syndicator | 22% |
| merchant_builder | 18% |
| private_operator | 14% |
| reit_listed | 10% |

By the listing's reason (re-cut from firm-iq's raw rows):

| reason | n | below keep | median price / keep | median price / mark |
|---|---|---|---|---|
| voluntary | 1,779 | 22% | 1.074 | 1.111 |
| quiet / no listing reason | 285 | **48%** | 1.009 | **0.898** |
| fund-life | 77 | 78% | 0.874 | 1.107 |
| maturity | 14 | 79% | 0.939 | 0.960 |

Fund-life and maturity sales are deadlines, so selling below keep there is expected. The quiet sales are the fault: off-tape sales go through at 0.90 of the mark and below the seller's own number half the time.

**Caveat:** firm-iq strikes the keep value at the sale price (`dealView(prev, rec, bbl, cp.price)`). `sellerTerms` strikes it at the seller's own read when it lists (propmarket.ts:981–1003). Tax and the loan scale with the price, so the voluntary figure is an upper bound; the quiet-sale figure does not depend on this.

### Timing the cycle: none in aggregate; mixed by kind, and wrong for value-add
- **Aggregate:** firm building purchases run at $6.4M a month in recovery and recession alike, $6.5M in expansion and $6.7M at peaks. Sales run $4.5–5.2M. (Cohort probe, 4 × 600 months.)
- **By cap-rate third** (firm-iq §3): net buy share is 0.25 in the cheap third of months, 0.17 in the middle third and 0.23 in the rich third.
- **PME of buys:** median 0.914. A perfect-foresight oracle buying from the same street would make 1.267.

Net buy share by phase, by kind (cohort probe; trough means recession or depression):

| kind | trough | recovery | expansion | peak | reads as |
|---|---|---|---|---|---|
| core_open_end | 0.59 | 0.42 | 0.42 | 0.21 | contrarian (good) |
| pension_sma | 0.22 | 0.34 | 0.61 | 0.65 | pro-cyclical |
| private_operator | 0.09 | −0.03 | −0.51 | −0.77 | sells into the top (good) |
| value_add_fund | **−0.43** | −0.11 | −0.05 | **0.20** | sells the trough, buys the peak (backwards) |
| syndicator | 0.26 | 0.24 | 0.10 | 0.00 | mildly contrarian |
| reit_listed | −0.25 | −0.21 | −0.06 | −0.10 | flat |

**The same shock** (cohort probe, 37 moves into a recession, 637 firm-shock pairs). Net buying as a share of AUM in the 12 months before against the 12 months after:
- core 0.04 → 0.05
- pension 0.04 → 0.04
- everyone else 0.00 → 0.00

Nobody changes course when the city turns.

**Refinancing ahead of the balloon:**
- 17,099 firm loan rows were re-originated. 97% of them in the month of maturity; the median was 0 months before it, and p90 also 0.
- Only 330 loans were repaid while the building was still held (median 29 months early).
- The 12-month lead (`REFI_LEAD_M`, rivals.ts:8095) is used only to list a building the firm cannot refinance (`maturityWindow`), never to refinance early.

### Walking away
Firm buyers ended 89,769 talks:

| outcome | talks |
|---|---|
| closed | 3,511 |
| sold elsewhere | 15,420 |
| expired | 45,014 |
| walked | 20,492 |

- Only 20 closed outside [seller's floor, buyer's limit].
- The failure is the other way round: 25% of talks with a zone of agreement ended with the buyer still at the table, and the deed then sold to nobody for a year (firm-iq §5).
- When the room's own best number covers the ask, only 67% of those listings are bought by the next month (firm-iq §8).

### Builds against the pro forma
**The underwriting is not recorded.**
- A firm job carries its underwritten yield on cost on 74 of 472 starts; 7 carry a `deedCf.uw`, and none carries the plan IRR.
- `breakGround` (rivals.ts:5299) pushes the job without `plan.yieldOnCost`, value or IRR.
- So no tool can grade a firm's build against what it underwrote. That is a gap in what is recorded, not in what the firm decides.

**What can be measured** (build probe, 447 delivered firm jobs; 367 merchant builder, 70 REIT, 35 value-add):

| measure | median | spread |
|---|---|---|
| Delivery against the planned month | 0 months late | p90 8; 20% more than 3 months late |
| Budget at delivery against budget at start | **0% in all 447 jobs** | |
| NOI 24 months after delivery / build budget (land excluded) | 9.3% | p10 5.8%, p90 12.3% |
| That yield less the market cap at the start | +2.7 points | 11% below zero |
| Appraisal 24 months after delivery / budget | 1.59 | 10% below 1 |
| Sale price / budget, for the 188 sold within 5 years | 1.34 | 18% below 1 |

- Starts by phase at start: recovery 357, recession 33, expansion 9, peak 9. The peak starts did worst (yield on cost only 0.5 points over the starting cap).
- At the start, firm-iq §6 measures a median yield-on-cost spread of 1.69 points over the market cap. Starts fall 0.34 a month per point of vacancy (±0.20), and 2% begin at a peak.

**Where the losses come from is land and leverage, not the building.** Levered IRR on the firms' own deed ledgers (firm-iq §4):

| kind | median levered IRR | hurdle | deeds below zero |
|---|---|---|---|
| land_fund | 3.1% | 19.9% | 44% |
| merchant_builder | 17.3% | 21.7% | 39% |

In the cohort runs, developer-owners realise 3.3% (46% below zero) and land funds 3.1% (44%). Firms bought 1,728 lots in the 50-year runs, 1,417 of them by merchant builders.

### Mistakes a competent investor would not make

**Negative leverage.** 36% of 4,922 levered building purchases had a going-in cap below the new loan's coupon (median cap 6.28% against coupon 6.05%).

| kind | share with negative leverage | median LTV |
|---|---|---|
| core_open_end | 37% | 0.20 |
| pension_sma | 36% | 0.13 |
| reit_listed | 43% | 0.34 |
| syndicator | 34% | 0.70 |
| value_add_fund | 35% | 0.51 |
| private_operator | 25% | 0.63 |
| merchant_builder | **70%** | 0.70 |

By phase it is flat: 30% at a peak, 39% in expansion, 34% in recession. A low cap can be right on a growth plan, but the borrowing does not respond to the spread (see Q2 #1).

**Forced into a crash: it does not happen, and that is the fault.**
- Forced sales are about 3% of firm sales in every phase (peak 2%, recession 3%, recovery 4%).
- Forced sales clear at 0.91–1.07 of the mark.
- Failures follow the calendar, not the cycle: recession has 18% of failures and 15% of the months; recovery 78% and 68%.
- Loans moving into workout: 12% of those moves happen in troughs, against 15% of the months.
- The firms' debt does not bite in a downturn, because its rules are softer than the player's (Q4 #1).

**Running buildings down: no.**
- Condition index median 0.74, p10 0.67; flat across kinds (0.70–0.80).
- On books that are mostly buildings (2,281 firm-years), occupancy is median 0.96 against the market's 0.95. Only 3.6% of firm-years sit more than 10 points under the market, and 1.1% are below 70%.

**Paying for land that does not pay:** yes; see builds above.

---

## Q2. Do they decide or follow a script?

`pnpm mechanism` counts in the firm files:
- 0 coins.
- rivals.ts: 4 draws and 4 unsourced constants.
  - Draws: names at :3867, :4645 and :4738; the size of a foreign fund ($4–10M by hash) at :4640.
  - Constants: `RATE_SPREAD` 1.9 at :185, `FIRMS` at :113, `FIRM_CEILING_MAX` 150 at :3424, `SPREAD_FULL` 3.5 at :3714.
- rivalDebt.ts: 1 draw, the opening loan's origin month (:531).
- firmMind, plans, negotiation, firmDeals, corporate, firmCapital and firmRecord: none.

**The audit cannot see magic numbers inside functions.** Every script below is invisible to it.

### Computed, with decisions traceable to their inputs
- **The bid.** `firmLimit` / `planValues` (plans.ts:997–1220) is a DCF on the firm's own inputs:
  - its own asset rate, re-levered by Modigliani–Miller (:231–264);
  - its growth belief from survey, broker and its own roll (beliefs.ts);
  - its exit cap from its own comps, its leasing edge and its build-cost edge.
  - Then the bid is shaded by bidders in the room (propmarket.ts:770+).
  - Traced on 3,448 of 3,463 buys, firm-iq reads the limit the firm carried in its own talk.
- **The sale reserve.** `sellerTerms` (propmarket.ts:969–1040) takes the keep value from the firm's own best plan as owner, less negative carry, plus gains tax, sale cost and the cost of redeploying.
- **The buyer's accept-or-wait.** `buyerAnswer` / `waitOnLine` (negotiation.ts:428–535) is optimal stopping against the chance the deal is still there.
- **Cash-out at refinance.** A positive-leverage test and a spread-versus-cost test (rivals.ts:6430–6450).
- **The build margin and land-fund entry.** `builderMargin` (plans.ts:617–680), and pipeline value against dry powder (rivals.ts:4696).

### Scripts where a calculation belongs (ranked by how much they decide)

1. **Leverage is a number drawn at founding.**
   - `dealLtvCap` = min(`ltvTarget`, `ltvMax`) (rivals.ts:2531, firmMind.ts:350).
   - Only firms on the `levered_irr` basis check that debt is accretive (`ratesOf`, plans.ts:259).
   - The target never moves with rates, the cycle, the deal or the firm's record.
   - On top of that, a step haircut: `dealLtvCap(s, r) * (ci < 0.8 ? 0.82 : 1)` (rivals.ts:7711 and :8020).
2. **The balloon ladder runs in a fixed order** (`tickMaturities`, rivals.ts:6373–6590).
   - The order is: cash, line, extension, capital call, sale, short sale, deed back.
   - The desk waits `held + 8` months for a sale (:6565). The extension is `s.month + 6` (:6572, :6579).
   - There is no early refinancing (measured above: 97% at maturity).
3. **Distress runs on a clock** (rivals.ts:7520–7590).
   - The cash cushion is `aum * 0.004`.
   - It sells on even months (`stressMs % 2 === 0`).
   - It hands back a deed every third month after `NOTICE_M`.
4. **New money is triggered by thresholds.**
   - A raise when dry powder falls under `SUCCESSOR_DRY_SHARE = 0.25` of equity (rivals.ts:4361).
   - Entry is a hazard with shape constants (`SPREAD_FULL`, `DISTRESS_PITCH`, `RAISE_M`, `FOUNDER_WINDOW_M`; rivals.ts:3828–4440). It reads `RATE_SPREAD` 1.9 rather than the coupons the desks quote.
5. **Distributions are set by kind of money** (rivals.ts:7207–7215).
   - Core, pension and syndicator money pays out `min(surplus, 3 × incomeMo)`; closed-end funds pay out everything after the investment period. (**Changed:** `payout.rs` now pays syndicators and private owners a quarter of what the year's income leaves after its bills. Private owners used to be paid nothing.)
   - The REIT's 90% is the statute, which is fine.
6. **Mergers and succession are scripted** (corporate.ts).
   - Mergers happen only between the 20th and 75th size percentile, in September, one a year (:321).
   - Deal costs are 0.02 × gross plus 0.01 × debt (:389).
   - Heirs keep the firm only if it matched the street (:556). A new team takes over at `nextTeamWeight ≥ 0.25` [K] (:574).
7. **The minimum ticket is a gate** (`ticketOf`, rivals.ts:530–555). The fixed cost of a deal should be charged inside the limit instead.
8. **The negotiation's concession is a straight line** (`askAt` negotiation.ts:113, `bidAt` :457). This is the visible cause of the 25% of talks that fail with a zone of agreement.
9. **Building has no option to wait.** `firmWouldBuild` (rivals.ts:343) is an NPV-now test; Titman's waiting value is applied only to land bankers (plans.ts:1010). This fits the land funds' 3.1% IRR against a 19.9% hurdle.

### What a firm cannot see well enough to decide
- **The rate path.** The discount rate is today's index (`bentIndex`, plans.ts:232). The refinancing at maturity is not priced into the hold value. A firm buying at a cap 0.2 points under the coupon cannot weigh that against a refinance it does not model.
- **Debt terms.**
  - It chooses a desk on the lowest coupon alone (`pickDesk`, rivalDebt.ts:455).
  - It does not match the term to the hold, and makes no fixed-or-floating choice.
  - Its loans carry no prepayment terms.
- **Where the cycle stands.** Beliefs extrapolate (an exponential memory with half the weight on the last year, beliefs.ts). No firm compares today's caps with its own long record of caps, which is why aggregate buying is flat across phases.
- **Its own build's underwriting after the start.** It is not stored on the job (Q1).

---

## Q3. How different are they?

### The same building in front of every firm (variety probe)
Method: 1,440 building-samples (4 seeds × months 36, 120 and 240 × 120 buildings), each priced at its appraisal by every living firm whose mandate admits it (`boxAdmits`, then `firmLimit`). Firms in stress were skipped. The median building was priced by 5–11 firms.

| measure | range over the 12 samples |
|---|---|
| Spread of the firms' numbers (max/min − 1), median | 24% to 107% |
| Share of the spread around each building's mean explained by kind of money | **91% to 99%** |
| sd of ln(number) within one kind, per building | 0.015 to 0.061 |
| sd across kind means | 0.085 to 0.220 |
| Same-kind firm pairs (8+ common buildings): correlation across buildings | **0.96 to 1.00** |
| Same-kind pairs: share of buildings where both chose the same plan | **94% to 100%** |
| Same-kind pairs: sd over buildings of ln(A/B) | usually 0.007 to 0.05 (a fixed level offset); a few samples 0.2–0.27 |
| Different-kind pairs: correlation | 0.14 to 0.98 (median of samples about 0.6–0.8) |
| Different-kind pairs: same plan | 0% to 96% |

**Within a kind, firms are scaled copies.** One firm's number is the other's times a constant. They order the town's buildings the same way and pick the same plan.
- Within-kind spread of the founding draw: private operators' premium runs 7.1–10.9 points, syndicators' 10.4–13.8. Merchant builders' leverage target is 0.70 for every one of 2 to 27 firms, and so is the ceiling (`ltvMax` and `basis` are the kind's row value, firmMind.ts:351).
- The only things that differ within a kind are the drawn premium, `ltvTarget`, the outlook's optimism and extrapolation, and which of three broker shops it uses.
- All of them shift a firm's number by the same factor on every building in a class.
- Nothing is specific to a building or a district: plans.ts has no district or concentration term.
- No value depends on what the firm already owns.

**Across kinds, they differ, and as documented** (firm-iq §9, 5 of 5 checks hold):
- Core levers less: pension 12%, core 19%, against value-add 42% and syndicators 53%.
- Core buys at lower caps (−0.41 and −0.28 points against the index), against operators at +0.61.
- Value-add and opportunistic money takes more distress: operators 31%, syndicators 29%, pension 11%.
- Core holds longer: pension 67 months, core 69, against syndicators 28.
- Merchant builders sell within 17 months.

### Other dimensions

**Leverage** (cohort, debt/AUM, firm-years), median [p10–p90]:

| kind | debt / AUM |
|---|---|
| pension_sma | 0.11 [0.00–0.25] |
| core_open_end | 0.18 [0.14–0.23] |
| reit_listed | 0.28 [0.20–0.36] |
| value_add_fund | 0.40 [0.20–0.56] |
| private_operator | 0.49 [0.36–0.61] |
| syndicator | 0.53 [0.39–0.65] |
| merchant_builder | 0.53 [0.31–0.70] |

**Hold period at sale** (cohort), median months: merchant builders 6, syndicators 30, operators 49, REITs 63, value-add funds 78, pension 86, core 91.

**Classes:**
- Private operators are 87% flats.
- Value-add funds are 42% industrial.
- Syndicators are spread (flats 37%, retail 28%, industrial 19%, office 17%).
- Core and pension money is about half flats and a third industrial.
- Book concentration (median HHI) is 0.53.
- No firm prefers a district: nothing in the limit reads one.

**Build or buy:**
- Building is confined to merchant builders, REITs and value-add funds: 367, 70 and 35 of 472 in-run starts.
- No pension, core, operator or syndicator started a job.

**The same shock:**
- Within-kind response sd is small for core (0.05) and pension (0.05). It is larger for syndicators (0.25), operators (0.21) and value-add funds (1.03), but the median change is 0 for all of them.
- Leverage does not predict the response: correlation of LTV with the change is −0.16 to +0.15.

### Does the record, staff and position change what a firm does later?
- **Some of the edge learns.** `letRecord.ts` updates the leasing pace and rent from the firm's own lettings. Valuation error falls with experience (Q1).
- **The required return and leverage never change after founding.** Nothing writes `premiumPp`, `ltvTarget` or `optimism`.
- **Measured, 26 firms alive at year 20 with 3+ realised exits before it** (cohort):
  - Spearman of the early median IRR with AUM growth from year 20 to 40: 0.18 (n 11).
  - With purchases per deed held: −0.37.
  - Survival to year 40: 3 of 13 in the top half against 8 of 13 in the bottom.
  - The sample is small and dominated by merchant builders, but there is no sign that a good record buys a firm more room.

### Could a player learn to read them?
**Across kinds, yes.** The kind of money is printed on the street table (Money column), and it predicts:
- the number (91–99% of the spread);
- leverage, hold and class;
- whether the firm builds;
- whether a pension fund chases a boom or a value-add fund dumps in a trough.

**Within a kind there is nothing to read.** The firms are copies, so once a player knows one syndicator they know them all. Within-kind differences are neither noise nor character: they are a fixed level.

---

## Q4. Do they live by the player's rules?

| rule | same? | edge | where |
|---|---|---|---|
| Lending desks and price law (`quote`, `matchedRate`) | yes | – | debt.ts:1887; rivalDebt.ts:395–470 |
| Points, refi fee, amortisation, extension rule | yes | – | rivalDebt.ts:574–622, :891 |
| Buy closing 2% | yes | – | actions.ts:127; rivals.ts:8767 |
| Sell closing and transfer tax | about the same | – | actions.ts:2931, :3643; rivals.ts:9174 |
| Rent rolls, management fee, capex | yes | – | `streetVessel`, rivals.ts:2499, :3288 |
| Construction cost | yes | – | rivals.ts:1048 |
| Covenant test, cash sweep, equity cure | **no**: the firm's quarter test only moves the desk relationship | firm | debt.ts:2706–2810 vs rivalDebt.ts:968, :998 |
| Foreclosure | **no** | firm | workout.ts:43–44 vs auction.ts:85–200 |
| Recourse | **no**: firms are non-recourse except on land | firm | debt.ts:144–348 vs rivalDebt.ts:783–792 |
| Guarantor cap against net worth | **no** | firm | debt.ts:1914–2023 vs skipped for `street` |
| Prepayment penalty | **no**: none on firm sale or refinance | firm | debt.ts:1531, 1594, 3568 vs rivalDebt.ts:757–800 |
| Leasing commission and cash fit-out | **no**: no commission line anywhere in streetRolls.ts or rivals.ts; fit-out becomes free rent | firm | leasing.ts:3140–3402 vs streetRolls.ts:2134 |
| Construction overruns | **no**: 0 of 447 firm jobs ever moved budget | firm | dev.ts:3039–3125, contractors.ts:500–540 vs the build probe |
| Income tax | **no**: firm uses a flat 25% on NOI − interest − basis × 0.7/33, no loss carry-forward, ignores its tax status; player has per-deed depreciation and an 80% NOL | mixed | sim.ts:1517–1535, tax.ts:167 vs rivals.ts:8100–8107 |
| Gains tax basis | **no**: firm uses the book average (basis ÷ deeds) | either | actions.ts:3640–3660 vs rivals.ts:4790, :4823 |
| Tax appeal, 1031 exchange | player only | player | |
| Planning lead before ground breaks | firm waits 19 months (`PLAN_LEAD_M`), player 0 | player | PARITY_PLAN.md |
| Deal capacity (a team's months) | firm only | player | rivals.ts:2842, :3169 |
| Information | **no** | firm | see below |

**Information, two ways:**
- **Firm edge.**
  - A firm valuing a building the player owns read the player's real rent roll and condition: `dealView` → `inPlace` "You own it. The roll IS the roll" (propmarket.ts:293, value.ts:5157). Measured on one deed (seed 4242): the same firm's number moved $456K between the deed let and the deed empty and worn, before the player had disclosed anything. **Fixed (step 0):** a firm reads a player deed from the street (`value.ts asOutsider`) until it is in a sale; `test/rival-parity.mjs` checks both sides.
  - *Corrected:* the build-to-suit poach (rivals.ts:2694) picks the largest tenant whose own renewal read says it would leave. That gives the same outcome as pitching every expiring tenant and letting each decide, so it is the tenant's decision, not a firm's knowledge, and not a leak.
- **Player edge.** In firm-mind's own run, 44 of 47 squeezed firms rang the player before going to the tape.

Recorded in PARITY_PLAN.md and fine: the 19-month planning lead.

---

## Q5. Twenty-five to fifty years

**A fixed cohort: the 73 firms alive at year 1**, four seeds, 600 months each:

| kind | n | alive y10 | alive y25 | alive y50 | how they ended | AUM y50 / y1, survivors (median) |
|---|---|---|---|---|---|---|
| core_open_end | 4 | 100% | 100% | 100% | – | 60.8 |
| pension_sma | 8 | 100% | 100% | 100% | – | 33.5 |
| reit_listed | 8 | 88% | 63% | 50% | absorbed 4 | 10.8 |
| value_add_fund | 4 | 100% | 75% | 50% | failed 1, wound up 1 | 0.96 |
| syndicator | 15 | 67% | 53% | 27% | absorbed 11 | 55.0 |
| private_operator | 21 | 62% | 38% | 19% | wound up 10, absorbed 6, retired 1 | 2.8 |
| merchant_builder | 13 | 38% | 15% | 15% | wound up 4, absorbed 3, failed 2, retired 2 | 53.9 |
| **all** | 73 | 70% | 52% | 38% | | |

**Entrants after year 1: 670.**
- 547 were merchant builders, with a median life of 30 months (p25 22, p75 54). Of all 560 merchant builders: 265 retired, 123 wound up, 97 failed, 63 absorbed.
- Also: 72 syndicators (12 alive at year 50), 20 developer-owners (4), 18 value-add funds (4), 8 cross-border (0).
- Living firms by decade (years 1/10/20/30/40/50):
  - 12007: 17/25/29/16/17/13
  - 4242: 17/30/26/22/20/17
  - 73303: 22/42/27/27/15/16
  - 550991: 17/14/14/23/20/12

**Why:**
- **Low-leverage, indefinite money compounds.** Pension accounts grow 3.5× to 79× nominal over 50 years and core funds 10× to 82×, with zero failures.
- **Operators wind up as their principals retire.** Succession is a rule, corporate.ts:556–574.
- **Syndicators are absorbed** (11 of 15), by mergers that are themselves scripted.
- **Merchant builders are one-project vehicles that churn.**
- **Failures do not follow the cycle.** 101 failures in the 50-year runs, by phase: recovery 79, recession 18, expansion 2, peak 2. Recovery is 68% of the months and recession 15%. Failures per share of months: 1.16 in recovery against 1.20 in recession, no difference.
- **What predicts failure is the mind:** the three cohort firms that failed had a median premium of 18.3 points, leverage target 0.70 and hold 2 years, against 3.9, 0.39 and 6 for the 28 survivors.
- **Firm-iq's 30-year runs:** 79 failures in 3,126 firm-years (2.53% a year); 180 deeds lost to a lender against 51,028 deed-years (0.35%).

---

## The faults, ranked by how much they hurt realism or play

Each fault has its evidence and a fix by mechanism, with no coefficient, as small PRs in order.

### 1. Within a kind of money, firms are copies (play: nothing to learn about a rival beyond its kind)
**Evidence:**
- Kind explains 91–99% of the spread in numbers for the same building.
- Same-kind pairs correlate 0.96–1.00 across buildings, with the same plan 94–100% of the time.
- `ltvMax` and `basis` are fixed per kind; `premiumPp`, `ltvTarget` and outlook are drawn once and never updated.
- Nothing in plans.ts is district- or portfolio-specific.

**Fix:**
- **PR 1a, the firm's own district record.** `beliefs.ts` already weights a firm's own floors by Bühlmann-Straub per class. Key the same credibility per (class, district), so a firm that owns on a street reads that street's rents and vacancy, and everyone else reads the survey. Numbers then differ building by building, by what each firm has seen.
- **PR 1b, portfolio fit in `firmLimit`.** Two terms:
  - management economies: the firm's own opex per foot, from its own books, falling with the feet it runs in a district;
  - concentration: the marginal building's covariance with the firm's book, priced through its own required return.
  Both come from the firm's own position, not a draw.
- **PR 1c, the required return follows the record.** A firm's cost of equity is what its investors demand given its realised record against its target (the Kaplan-Schoar flow-performance link firm-flows.mjs already measures). Write `premiumPp` from that, and `ltvTarget` from Q2 #1.

### 2. No view of the cycle: flat buying, value-add backwards, no early refinancing (realism)
**Evidence:**
- $6.4–6.7M a month bought in every phase. Net buy share 0.25 in the cheap third of months against 0.23 in the rich third. PME of buys 0.914.
- Value-add funds net sell in troughs (−0.43) and net buy at peaks (+0.20).
- Net buying is unchanged across 37 recession onsets.
- 97% of refinancings happen in the balloon month.

**Fix:**
- **PR 2a, a mean-reverting cap read.** Each firm keeps its own long record of class caps (beliefs.ts already has the survey). Its exit cap in `planValues` comes from that record's level and its own estimated speed of reversion, not from today's comps. Numbers then rise in troughs and fall at peaks without any timing rule. The outlook's extrapolation stays as the behavioural bias it is meant to be.
- **PR 2b, a rate path in the hold value.** Price the refinance at maturity: the loan's balloon against a forward from the index's own history, the same estimator. A cap under the coupon then shows its true cost.
- **PR 2c, early refinancing.** From `REFI_LEAD_M` before maturity, refinance when the quote now (with the row's prepayment term, Q4 #3) beats the expected quote at maturity.

### 3. The firms' debt does not bite (realism, and an edge over the player)
**Evidence:**
- Forced sales are about 3% of firm sales in every phase and clear at 0.91–1.07 of the mark.
- Failures do not cluster in recessions.
- No covenant sweep or cure, a flat 8% cure (`f.debt * 0.08`, auction.ts:102), no filing under $600K (auction.ts:150), non-recourse, no guarantor cap.

**Fix:**
- **PR 3a.** Run firm loan rows through the player's covenant tick: the row's own DSCR and LTV minimums, sweep, cure from cash.
- **PR 3b.** Run firm defaults through workout.ts's calendar and options. The cure is the actual arrears. Delete the $600K floor and the 4-a-month cap.
- **PR 3c.** Read `product.recourse` on firm rows; deficiencies go to the estate claims (rivals.ts around :1591). Apply the guarantor cap against the firm's net worth in `pickDesk`.
- **Then** measure forced sales and failures by phase again. They should move toward the troughs. If they do not, the next cause is upstream: the leverage in #4.

### 4. Leverage is a drawn constant (realism: 36% negative-leverage buys)
**Evidence:**
- 36% of levered building buys have the going-in cap below the coupon (merchant builders 70%).
- `dealLtvCap` = the drawn target (rivals.ts:2531).
- A credit-crunch step × 0.82 (rivals.ts:7711, :8020).
- Only levered_irr firms test accretion (plans.ts:259).

**Fix:**
- **PR 4a.** Delete the `ci < 0.8 ? 0.82 : 1` step; the desk's sizing (`streetRefiProceeds`) already reads credit.
- **PR 4b.** Choose the loan per deal: the size that maximises the plan's value to the firm. The trade-offs are the spread against the coupon, the refinance at maturity (#2b) and the covenant (#3a); `ltvMax` is only a bound. `ltvTarget` then becomes an output, the firm's average.

### 5. Land and builds: unrecorded underwriting, no option to wait, no overruns (realism; land funds 3.1% against 19.9%)
**Evidence:**
- Only 74 of 472 starts carry their pro forma; `breakGround` stores none of it (rivals.ts:5299).
- `firmWouldBuild` is NPV-now (rivals.ts:343).
- Land funds return a levered 3.1% (44% of deeds below zero), merchant builders 17.3% (39%), developer-owners 3.3%.
- 0 of 447 firm jobs saw their budget move, while the player's jobs take change orders.
- 547 merchant builders lived a median 30 months.

**Fix:**
- **PR 5a.** Store the plan on the job (yield on cost, value, IRR, land basis) so the look-back (dealReview.ts) and firm-iq can grade builds.
- **PR 5b.** Builders weigh building now against waiting (the Titman option, already in plans.ts:1010 for land bankers). Land bids use the same option value, so dirt is paid for at its option value, not its build-now residual.
- **PR 5c.** Firm jobs go through contractors.ts's re-tender and change orders as the player's do.

### 6. Parity gaps that favour the firms (play)
**Evidence:**
- No leasing commission or cash fit-out on street rolls.
- No prepayment penalty on firm sales or refinancings.
- Firms read the player's true roll (propmarket.ts:293 → value.ts:5157); fixed in step 0.
- A flat 25% income tax with a book-average basis.

**Fix:**
- **PR 6a.** A street signing charges the landlord the same commission and fit-out the player pays (leasing.ts's schedule).
- **PR 6b.** A `streetPrepayPenalty(row)` in `saleRelief`, `disposalNet` and the refinance cost test; the holders already do this (streetLoans.ts:323).
- **PR 6c.** Done (step 0): a firm reads a player's deed from the street until the player is selling. Left: the portfolio approach (portfolio.ts:916) still filters the player's deeds on their true occupancy and prices them on the player's own appraisal (`portfolioQuote` → `ownedHoldingValue`), plus a drawn premium (`rrange(s, 1.0, 1.09)`).
- **PR 6d.** Per-deed basis, allocated depreciation and loss carry-forward for firms, by their tax status.

Each of these gets a rule-equality check in `test/rival-parity.mjs`.

### 7. Quiet sales below the seller's own number (realism)
**Evidence:** 48% of the 285 quiet (off-tape) firm sales went below the seller's keep value, at a median 0.898 of the mark; most are value-add funds (98) and syndicators (19).

**Fix:**
- **PR 7a.** Trace which path writes those sales (firmDeals.ts quiet sales, or the deleveraging rungs). Make it take `sellerTerms`'s reserve as its floor, as a listing does.
- **PR 7b.** Fix firm-iq's keep to be struck at the seller's read, as `sellerTerms` strikes it, so the voluntary 22% is measured on one quantity, not two.

### 8. Talks that fail with a zone of agreement (play: deals that should happen don't)
**Evidence:**
- 25% of talks with W ≥ F ended with the buyer still at the table and the deed unsold for a year.
- Only 67% of listings the room's own number covers sell by the next month.
- Concession is a straight line (negotiation.ts:113, :457).

**Fix (PR 8a):** each month's offer is set from the buyer's updated read of the seller's floor (what the seller's counters have revealed) and the hazard of losing the deed (`roomStill`, already computed). A buyer whose number covers the ask meets it.

### 9. Scripts around the price (realism, once 1–4 land)
**Evidence:**
- Distress clocks (`aum * 0.004`, `stressMs % 2`, `% 3`; rivals.ts:7525–7584).
- Balloon holdover +8 and extension +6 (rivals.ts:6565–6579).
- The raise threshold 0.25 (rivals.ts:4361).
- Fixed distributions (rivals.ts:7207–7215).
- Scripted mergers (corporate.ts:321, :389).

**Fix, one PR each:** price the options each month and take the best. For distress: sell, hand back or carry on, net of what the lender takes. For new money: raise when the pipeline at the firm's own limits exceeds what it can deploy. For distributions: keep cash when its use inside the firm beats paying it out. For mergers: when the combined value net of costs beats standalone for both sides. Each removes a script the mechanism audit cannot count, so record each in FORMULA_LEDGER.md as it lands.

---

## What already works well (evidence)
- **Bidding discipline.**
  - 0.1% of buys above the firm's own number.
  - 20 of 3,511 closes outside [F, W].
  - Shading moves with the number of bidders.
  - 0 coins in the firm files.
- **Valuation is as good as the engine's own appraisal.** sd 0.248 against 0.250, bias 0.010. Pension accounts are better than the appraisal (0.170 against 0.205). Error falls with experience.
- **The kinds of money behave as documented, 5 of 5.**
  - Leverage sits at target with 0% of months over the ceiling, except merchant builders (3%) and land funds (15%).
  - Core money holds 67–91 months; merchant builders 6–17.
- **Buildings are run, not run down.** Occupancy is at market (0.96 against 0.95); the condition index median is 0.74 (p10 0.67).
- **Builds pencil.**
  - 1.69 points of yield-on-cost spread at start; 2.7 points realised two years after delivery.
  - Starts fall with vacancy; 2% begin at a peak.
  - The appraisal at 24 months is 1.59× the build budget.
- **Core money is the cycle's buyer of last resort.** Net buy share 0.59 in troughs against 0.21 at peaks, and it survives 50 years without a failure.
- **The sell side is computed** (`sellerTerms`), and the buy side reads the firm's own roll, condition and tax.

## The existing tools

| tool | trusted? | note |
|---|---|---|
| `tools/firm-iq.mjs` | **yes**, the main source here | Read-only (NOPROBE fingerprint), scores on outcomes, not on the hidden mark. Three limits: (1) its sell-side keep is struck at the sale price while `sellerTerms` strikes it at the seller's read (fault 7b); (2) development grades the yield on cost on only the 16% of starts that carry one; (3) the valuation test grades only deeds sold on, by design. |
| `tools/buyer-variety.mjs` | **no, as a measure of the firms** | One hardcoded seed (7919). It opens the game without the map's size (the old path competitor-proof flags as `WHERE=0`). It prices through `bidRound` off-tape, so it measures who the broker calls (median 1–6 firms, 0–30% of rounds empty in my runs) rather than how the firms value a deed. To measure that, ask `firmLimit` of every firm whose box admits it, as the variety probe here does. |
| `test/rival-smart.mjs` | **no** | Exit 1. "Have an opportunistic firm to watch" fails: no opportunity fund with 3+ buildings on the opening roster. "Disciplined styles take high-yield tickets more than thin ones" reads **0 vs 0 of 40**: no core firm bought at either price, so the check cannot move. It also opens with `newGame` without the map's size. |
| `test/firm-mind.mjs` | partly | 4 FAIL at this commit: a loan-to-own firm never buys the player's defaulted loan; 28/30 opening firms have a plan; 3 of 47 squeezed firms "broke" the ring-or-list rule. The mind and founding checks pass. |
| `test/rival-parity.mjs` | yes, but narrow | 10/10. Covers construction, the foreclosure cure and the empty firm only. It locks in the flat 8% cure (fault 3). |
| `test/visible-buyers.mjs` | yes | 35 OK, exit 0. Every buyer the player sees is a roster firm. |
| `test/ownership.mjs` | yes | 0 FAIL. Every deed has a readable owner; reading the accounts does not touch the RNG. |
| `pnpm mechanism` | yes, for what it counts | It counts module-level draws and constants. In-function magic numbers (× 0.82, `aum * 0.004`, `% 2`, `+ 8`, `+ 6`, 0.02 × gross) are invisible to it, and they are where the firms' scripts live. |
| `tools/competitor-proof.mjs`, `firm-flows.mjs`, `rival-dev.mjs`, `econstress.mjs` | not run here | firm-flows' flow-adjusted return is the right input for fault 1c; rival-dev overlaps with the build probe. |

## Reproducing
- **firm-iq:** `WORKER=town:<i>:30 node tools/firm-iq.mjs > raw/town-<i>-30.json` for i = 0, 1, 2, 5 (550991, 12007, 73303, 4242). Then `RAW=raw REUSE=1 SEEDS=4 YEARS=30 node tools/firm-iq.mjs` (rename i=5 to 3).
- **The cohort, variety and build probes** read only through engine exports:
  - `advanceQuarter`, `mindOf`, `markRival` and `s.cityLoans` for the cohort;
  - `marketAppraisal`, `dealView`, `boxAdmits`, `firmLimit` and `bidRound` for variety;
  - `s.cityJobs` and `markRival` for builds.
  Each is under 120 lines and can be rebuilt from the method in its section.
