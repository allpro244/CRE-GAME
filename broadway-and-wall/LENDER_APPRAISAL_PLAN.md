# Lenders: one appraisal on the day of the loan, desks that differ in their terms, and a credit cycle

Status: **plan, for the owner (2026-12-12).** It merges two pieces of work:

- another session's plan, *"lenders appraise for themselves, on the day of
  the loan"* (branch `claude/vigilant-lovelace-5fgk3o`, probes in
  `tools/playtest/{lease-mark,ask-mark,firm-health,seller-read,buy-mark}-probe.mjs`);
- `PLAYTEST_ECONOMY.md` (PR #1182): the town has no credit cycle.

Read first: `AGENTS.md`, `CLAUDE.md`, `BANKING.md`,
`BANKING_COMPETITION_PLAN.md`, `PARITY_PLAN.md`. Line numbers are from main
at 43c7b7f.

## What is wrong

| # | fault | evidence | where |
|---|---|---|---|
| A | A refinance lends on the value struck last January. Lease up a building in March and no desk lends a dollar more until the next January. | `lease-mark-probe` (2 seeds × 3 y): +40% signed rent moves the live value +6-7% and refi proceeds 0 to +0.5% | `debt.ts debtCollateral` ~3413 reads `ownedHoldingValue` → `value.ts ownedHoldingValueFromRec` ~6697 (`h.yrApprV`) |
| B | Parity: a firm's balloon gets a fresh appraisal; the player's refinance gets January's. | code | `rivals.ts markAsset(…, true)` ~6479 vs A |
| C | The appraisal lets vacant space at the owner's ask (`managedRentPsfYr`, `askPremium`). An appraiser reads the market, not the owner's ask. | `ask-mark-probe` | `value.ts` term-and-reversion leg |
| D | One building has three values: the firm's book is 0.98-1.24 of the class model (`assetValue`), and the city's appraisal, which desks lend on, is 0.64-1.03 of the book. The class model's NOI runs over the roll's (in-place over class 0.76-1.01). | `one-value.mjs`, seeds 4242 and 12007, months 24-120 | `value.ts` `marketAppraisal`, `assetValue`, `inPlace` |
| E | No credit cycle: banks, life companies and conduits sit on the 1.15 appetite cap 91-94% of desk-months; charge-offs 0.008% of the book a year and flat through 76 recessions; crunches move no price. | `PLAYTEST_ECONOMY.md`, 16 seeds × 50 y | `lenders.ts` ~1455 (parent top-up), ~1470 (buffer), ~1536 and ~1727 (cap); `debt.ts underwritingStandards` |
| F | The street barely borrows: median senior LTV 0.20 against targets of 0.6-0.7. Desks would lend 0.75; the cash-out test at a balloon passes on only 16-31% of buildings; from year 5, 45-74% fail on the spread (book NOI yield over the coupon, median 0.5-1.4 points). | `sizing-why.mjs`, `credit-report.mjs`, `cashout-why.mjs` | `rivals.ts` renewal ~6500, `payDown` ~7270, `acquisitionLoan` |

A to C are about **what value the lender sees**. E and F are about **how
lenders and borrowers respond**. D sits under both: no desk can be sized
honestly while the building has two values.

## Where this plan differs from the other session's

**Kept:** a fresh appraisal when a loan is sized (A); the player and firms
sized by the same function (B); the appraisal ignores the owner's ask (C);
seasoning (cost cap inside `REFI_SEASON_M`); covenants re-tested on the
annual appraisal; live net worth as the owner's call.

**Changed: desks do not appraise for themselves.** The other plan gave each
desk its own value, with a cap rate widened by its own losses and capital.
That is not how lending works. An independent appraiser sets the value, and
the rules require it to be independent of the lender: FIRREA Title XI and the
Interagency Appraisal and Evaluation Guidelines (2010), and the appraiser
independence rules at 12 CFR 34.45 and 323.5 [S]. Desks differ in what they do
with that value. Giving every desk its own value would also make fault D worse
(fake three: the same quantity with two answers). So:

- **one appraisal per building per date**: as-is, plus as-stabilised where a
  bridge desk asks for it (Appraisal Institute, *The Appraisal of Real
  Estate*, 15th ed., ch. 7) [S];
- **the desks differ in their underwriting terms**: which income they lend on,
  how far they cut it, minimum debt yield and debt coverage at a stressed rate,
  advance rate, holdback. A desk that has lost money in a class tightens its
  terms in that class, not its view of the building's value.

**Added:** D (one valuation) and E-F (the cycle).

## Owner's rule to change

value.ts ~6693 quotes the owner (2026-12-01): *"all appraisals should
recalculate in December-January, no other time."* Step 1 narrows it. The
year's appraisal stays the book mark, the statement and the covenant test.
**New money** (a refinance, a loan increase, a purchase loan) is sized on an
appraisal dated the day of the loan, because a lender orders one for every
new extension of credit (12 CFR 34.43) [S]. The PR must say this in its
description; the owner may refuse it.

## Progress (2026-12-12)

- **0, 1, 2, 3** landed: #1195, #1201, #1202.
- **4: already true, measured** (`tools/playtest/desk-terms.mjs`, 2 seeds,
  months 60 and 120: every desk quoting every firm building on one appraisal).
  Every desk reads the same `coll.value`. Between desks, the sd of log proceeds
  is 0.15-0.31 and the coupon range is 1.6-3.2 points, and that spread comes
  from terms:
  - a life company lends on about 20% of buildings, a conduit on 2-14%, the
    money-centre bank on 93-100%;
  - the bridge fund lends on all of them at 74-86% loan-to-value.
  The land desks also quote built buildings, at 38-60% LTV and the dearest
  coupons, so no borrower picks them (a product-menu tidy, not a value gap).
- **5: already true, by reading the code.** Firm purchases, balloons and
  cash-outs go through `marketAppraisal` / `bookAppraisal` (= the roll's value
  × `marketAdj` since #1202) and through the same desks (`streetRefiProceeds`,
  `pickDesk`).
- **6: done; see the PR.** Measured on 3 seeds × 50 years against the same
  seeds before. Where 90-96% of desk-months had rested on the 1.15 cap, banks
  now sit at full appetite in 25-36% of months. Their margin, watch list and
  deposits ration the rest, and bank appetite moves 2-4× as much (sd
  0.03-0.07 → 0.12-0.13). Appetite still does not track unemployment
  (corr −0.19 to +0.15), and charge-offs stay at 0.02-0.08% a year: with the
  street's median senior LTV at 0.19, a recession has no loans to hurt.
- **7: done; see the PR.**
  - The cash-out test at a balloon reads total return (yield + the firm's
    underwritten growth, `plans.ts heldGrowth`), as the fund pitch does.
  - A cash-out now pays the table on the new money only. It had been
    charged the refinance fee twice.
  - Paired on 2 seeds: cash-outs pass 1.5-4× as often. By year 20, loans
    are 0.26-0.27 of book (from 0.17-0.19) and firm leverage is 0.30-0.45
    (from 0.23-0.35).
  - A yearly review between balloons needs prepayment terms on firm loans;
    without them, a mid-term re-papering is a free refinance. It is not
    built.
- **8:** not to be done (owner, 2026-12-12).

## Steps, one PR each, in order

Each step uses the evidence standard of `CLAUDE.md`: paired before and after
on the same seeds (8+, 16 for a headline), mean ± s.e., seeds up/down,
cyclical numbers as ten-year means, resurrected worlds, `pnpm engine` before
every probe. After any money change, run `pnpm conserve` and `pnpm money-audit`.
`pnpm mechanism` may not go up.

### 1. A dated appraisal for new money (A, B)
- New `loanAppraisal(s, rec, h, parcels)` in value.ts: the live value
  (`liveHoldingValue`) checked by `marketAdj`, as of today. One function for
  every borrower.
- `debtCollateral` reads it for new money. Seasoning is unchanged.
- Go through every reader of the held mark (debt.ts ~2480-2495 `apprV` and
  `origValue`, ~3118, ~3187; actions.ts sale marks and power). Each one is
  **loan sizing** (dated appraisal) or **mark, statement or covenant**
  (annual). Write the choice in a comment at each site.
- `rivals.ts markAsset` at a balloon calls the same `loanAppraisal`.
- Measure: `lease-mark-probe` on 8 seeds; refi proceeds should follow the
  live value. Conservation passes.

### 2. The appraisal ignores the owner's ask (C)
- The lease-up leg lets vacant space at the market rent, not
  `managedRentPsfYr`.
- Measure: `ask-mark-probe`; the appraisal is flat across asks from −24% to
  +1000%.

### 3. One value for a building (D) — `REAL_ECONOMY_PLAN.md` Phase 2
- First a probe, not code: for every building in 8 seeds at months 60, 120
  and 240, compute `assetValue`, `marketAppraisal`, `liveHoldingValue`, the
  firm's own mark and in-place NOI ÷ the class cap. Report each ratio and
  where the gap comes from (income? cap? occupancy?).
- **Read so far** (`one-value.mjs`, 4 seeds, months 6-240; medians by class):
  - For a street building that is not on the market, `marketAppraisal` has
    no rent roll to read (`disclosureFor` is null), so it is the **class
    model** (`assetValue`) times the sales ratio (`marketAdj`). The firm's
    book is the **roll's** value (`conveyedValue`) with **no** sales ratio.
  - The roll's value runs over the class model by 11-24% in years 1-3
    (book/class 1.10-1.24), converging to 0.94-1.07 by year 10-20.
  - The sales ratio is 0.96-1.05 in years 1-2, then 0.83-0.95 (buyers pay
    5-17% under the income approach) from year 3.
  - So the desk lending to a firm (book, no ratio) and the desk lending to the
    player (`loanAppraisal`: roll × ratio) read the same kind of building up
    to 17% apart. That is a parity gap as well as a second answer.
- **Proposal** (for a design note before code): one appraisal function,
  `appraisal(s, rec, roll)` = the roll's value at the building's condition ×
  `marketAdj`, used by the firm's book (`rivals.ts bookAppraisal`), the
  city's appraisal and `loanAppraisal`. A building with no roll in view (a
  street building nobody is dealing on) is the one case for the class model,
  and the probe says how far that lags the rolls. Separately: why buyers pay
  5-17% under the income approach from year 3 (the firms' own reads,
  `plans.ts ownRead`), which is the reason the ratio exists.
- Then make the class model and the appraisal agree by fixing the input that
  is wrong, not by scaling one to match the other. This step is the largest
  and needs its own short design note once the probe is read.

### 4. Desks differ in their terms, not their values (rewrite of the other plan's PR 2)
- `quote(…, appraisal)` (debt.ts 1887) gets the one appraisal from step 1.
  What each kind lends on is set in its product, with a source:
  - **life company**: in-place income, low advance, long fixed term;
  - **bank**: as-is value, recourse, coverage at a stressed rate;
  - **debt fund / bridge**: as-stabilised (`stabViewFor`), with the lease-up
    part held back and released as space leases (extend the existing
    holdback, do not fork it);
  - **conduit**: in-place income, the strictest debt yield.
- A desk's own loss record in a class (`lossEw`, `typeBook`) moves **its
  terms** in that class (expected loss in the spread, a lower advance) by the
  amount its realised loss rate implies. Read `quote` first: some of this may
  already be there; do not count it twice.
- Measure: the same building quoted by every desk on 8 seeds. Report the
  spread between desks (mean ± s.e.) and that the spread comes from terms,
  with one appraisal.

### 5. Firms' loans on the same function (B, parity)
- `acquisitionLoan`, the `dealView(…, marketAppraisal(…))` sites
  (rivals.ts ~5117, ~6772; plans.ts ~1031) and balloons all use step 1's
  appraisal and step 4's terms.
- Coordinate with `claude/vigilant-lovelace-5fgk3o`, which already changes
  `acquisitionLoan`; merge it first.
- Measure: `firm-health-probe` (4+ seeds × 15 y): firms alive, failed,
  equity, starts.

### 6. Lender appetite without a cap (E)
- Appetite is the desk's marginal decision: lend the next dollar while its
  expected return beats the cost of the capital it uses, with expected loss
  read from **forecast** conditions (unemployment trend, value trend, its own
  watch list), not only realised losses.
- Delete the 1.15 clamp at both sites and the `clampSigned` on `bankApp` in
  `underwritingStandards`. Remove the automatic parent top-up to target: a
  parent sends capital when the desk's return on it beats the parent's other
  uses. Keep the dividend rule.
- Re-check `underwritingStandards`' window, centred on its own ten-year
  mean, so that a lasting change can still read as tight.
- Measure with `credit-why.mjs` and `credit-report.mjs` (16 seeds × 50 y,
  ~17 min a seed): share of desk-months on any rail (expect it to fall to
  about zero, since there is no rail); charge-offs in recession years
  against the years before (expect a rise, with a sign that holds across
  seeds); `econ-report.mjs recessions` and `banks` (crunches should move cap
  rates up and land down). Report what happens; do not tune toward a target.

### 7. Firms lever when leverage pays (F)
- The positive-leverage test stays. It runs at purchase and at a yearly
  review, not only at a balloon, so firms move toward their target LTV when
  debt is cheap against income and pay it down when it is not.
- Measured first (`cashout-why.mjs`): at a balloon the test passes on
  16-31% of buildings; from year 5, 45-74% fail on the spread (book NOI yield
  over the coupon, median 0.5-1.4 points). Moving the test off the balloon
  adds chances; it does not widen the spread. Why the spread is so thin
  (cap rates against the coupon, and the desks' spread over the index) is
  the question for this step, and step 3's single value changes the yield
  the test reads.
- Measure: street debt/AUM and senior LTV (`credit-report.mjs`), ten-year
  means, 16 seeds; then step 6's cycle measurements again, since leverage is
  what turns a recession into losses.

### 8. Net worth on live value (owner's call)
Ask the owner before doing it.

## Why this order

Steps 1-2 are small, already measured and visible to the player at once:
value-add finally pays at the refinance. Step 3 is the foundation for both
halves, so it comes before the desks are made distinct (4) and before the
cycle (6-7); a cycle built on two values would show a crisis in one of them.
Step 6 before 7, because 6 is a pure mechanism change, measurable on today's
low leverage (appetite should already move with forecasts). Step 7 then
supplies the losses that give the cycle its teeth.
