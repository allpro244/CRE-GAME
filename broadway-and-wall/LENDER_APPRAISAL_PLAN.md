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
| F | The street barely borrows: median senior LTV 0.20 against targets of 0.6-0.7. Desks would lend 0.75; in-place yield on the firm's book (median 5.0-7.4%) is about the coupon (6.0-7.6%), so the positive-leverage refinance often fails. | `sizing-why.mjs`, `credit-report.mjs` | `rivals.ts` renewal ~6500, `payDown` ~7270, `acquisitionLoan` |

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
  where the gap comes from (income? cap? occupancy?). First reads
  (`one-value.mjs`, 2 seeds): occupancy agrees; the book sits over the class
  model and the appraisal under the book, so `marketAdj` (the sales ratio)
  and the class model's NOI are the first suspects.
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
- This only works once step 3 has made the income and the value honest; on
  today's numbers it would change little (5-7.4% yield against a 6-7.6% coupon).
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
