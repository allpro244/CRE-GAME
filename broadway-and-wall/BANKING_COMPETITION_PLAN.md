# Banks that compete — the plan (2026-12-04)

Read `BANKING.md` first. This plan replaces how a desk sets its **margin**. It
does not touch how a desk counts its **costs**, which is the good part of the
banking system.

## Why

The owner's May-2054 save (giant frontier city): from about 2037 to 2042 the
ten-year sat near 5% while loans were written 5-8 points over it, cap rates ran
10-12% on the index, and loans showed 90% LTV at 3-4x coverage. In 2054 the
desks' quotes are still 3.5-4.4 points over the index on a plain office loan.

Each desk's coupon is `index + funding + loss + opex + capital + rationing +
chase` (pricing.ts `liveSpread`). In the save, `chase` — the competitive margin
— is the largest single part:

| desk | chase (pts) | share of the tape, usual share |
|---|---|---|
| Pelican Life | 3.53 | 0-2% vs 15% |
| Ashford Life | 3.42 | 1% vs 9% |
| Keystone agency | 3.26 | 23% vs 13% |
| Alden Savings | 1.91 | 5% vs 8% |
| First Harbor | 1.54 | 35% vs 28% |

The cheapest money in town, winning almost nothing, carries the fattest margin.
Real life-company mortgage coupons run about 1.5-2 points over Treasuries all
in. A buyer's value is NOI over the blended cost of debt and equity
(propmarket.ts `valueTo`), so ~0.6 of every point of spread lands in the cap
rate; lower values then read as high LTV on loans the income still covers.

### What is wrong with `chase` (lenders.ts `priceDesks`)

1. **A desk losing share raised its price.** `want = rivals − own − step`
   could sit above its current margin, so a desk behind its usual share moved
   UP toward its rivals. Measured: Pelican's charge climbed 2.7 → 3.3 points in
   2052-54 while it won 0-2% of the tape.
2. **"The rivals' price" was a volume-weighted average** that included the
   bridge fund's junior paper (its own loss rate ~2.9 pts) — a quarter of the
   town's volume standing in as the going price of a senior loan.
3. **It is a rule of thumb, not a market.** One margin per desk for every loan,
   moved 1/6 of the way to a target each month, the target set by the desk's
   share against its share of the YEAR-ONE book, in quarter-point steps with
   ±15% / +25% thresholds — all [K] judgement constants. Real lenders compete
   deal by deal: the winner prices against the runner-up on that loan.

Headless runs (default city, passive player, 40 years): the desks' `chase`
reaches 1.1-1.8 points by year 15 and stays there. The default city did NOT
reproduce the 2040 blowout — the desks carrying the margin were not winning
the loans — so the pump is one cause, not the whole one. Rationing (`pull`,
the credit window fell to 0.84 in 2036-37) and the loss loop below are the
others and are not yet isolated.

## The design: every loan is a small auction

1. **Who quotes.** Every desk whose program fits the deal (class, size,
   leverage policy, window open) and that has room: capital over its target on
   the book it would then hold, its commercial-real-estate concentration under
   its limit (the 2006 interagency guidance flags CRE over 300% of capital
   [S]), a life company inside its year's mortgage allocation.
2. **What each quotes.** Its own cost on THIS loan — funding, this loan's
   expected loss (`loanEl`), running cost, capital × hurdle. That is
   `economicCost` today; unchanged.
3. **Who wins, at what price.** The lowest cost wins and is held to just under
   the runner-up (the borrower circulates term sheets and asks the favourite
   to match). Margin = runner-up − winner's cost, per deal. A deal only one
   desk can do pays that desk's full ask (its cost + a normal return).
4. **A crunch is capacity, not a dial.** Fewer desks with room → a dearer
   runner-up → wider spreads. Idle capital everywhere → margins compress to
   the capital charge. `creditIdx` becomes a reading of the desks' room, not
   an input to prices.

### What is deleted at the end

`Lender.chase`, `usual0` / `usualShare` / `wonShare` as price inputs, the
quarter-point steps and share thresholds, and probably `pull` (capacity does
its job). Each removal lowers the mechanism audit's unsourced count.

### Also in scope

- **The loss loop.** A desk marks a loan's loss off the class's value today;
  a price fall alone widens spreads, which lowers prices. Real desks lend on
  an appraisal (which lags) and on coverage. Put both into `loanEl` so a
  price fall without an income fall cannot run away.
- **The floating quote in the owner's screenshot** priced ~6 points under the
  same desk's fixed paper; the save's curve never shows that gap. Find it.

## The PRs, in order

1. **Stopgap (this PR).** In `priceDesks`: a desk losing share never raises
   its margin; "the rivals' price" is the cheapest rival with capital room,
   not the volume-weighted average; a desk winning more than its share with
   its capital filling still widens from its own margin (a full balance sheet
   rationing). No new constants. Measured (default city, seed 1001): `chase`
   stays at 0 through 40 years without the full-sheet clause (was 1.1-1.8 pts
   by year 15); the final rule is measured in the PR.
2. **Instrument.** Record on `s.loanTape` each new term loan's winning quote
   and its runner-up (desk, spread, cost), by segment (senior income, agency,
   bridge, land). A probe prints the margin distribution. No behaviour change.
3. **One shop.** A single `shopLoan(s, request)` that the player, the firms
   (`rivalDebt.pickDesk`, `deskQuotes`) and the private owners
   (`streetLoans`) all call — one rulebook (PARITY_PLAN.md). Reuse the street
   quote memo; quotes are asked ~10,000 times a month.
   **Done (2026-12-05):** `rivalDebt.ts shopLoan` is the shop: every open
   sheet's offer to this borrower, its room, whether it writes the whole
   amount, the best writer and the runner-up from another desk. Firms
   (`pickDesk`) and private owners (`writeLoan`, the buyer's note, a
   refinanced balloon) shop there; the player's closing (`debt.ts
   originate`) records its contest against every other desk's quote to the
   player (`playerOffers`). Every borrower's choice is unchanged (state hash
   identical, the contest record aside); the contest record now counts a
   rival only if it has room for the borrower. Two rules still differ by
   borrower and are left for step 5 (capacity), where they belong:
   - **room for one name**: a firm's is `nameLimit(l)` on everything it owes
     the desk (mortgages, line, construction); a private owner's is
     `nameLimit(l, max(book, $5M × price level))` on its mortgages only;
   - **who chooses**: a firm takes the cheapest writer, else the biggest
     cheque with room; a private owner takes the cheapest that writes the
     amount whatever its room (`writeLoan`; the buyer's note checks room
     first). The player picks by hand from the Debt page.
4. **Runner-up pricing.** The winner's coupon is the runner-up's quote less a
   basis point, floored at its own cost; replaces `chase` in the coupon.
   **Done (2026-12-05):** `debt.ts matchedRate` — the winner writes at the
   best other writer's spread less one quote tick (0.01 pt), never over its
   own quote and never under its own economic cost on this loan (funding +
   the loan's expected loss + running cost + capital × hurdle). A loan no
   other desk would write pays the winner's own quote. Applied where every
   borrower closes: firms (`rivalDebt.pickDesk`), private owners
   (`streetLoans.writeLoan`, a refinanced balloon) and the player
   (`debt.ts playerRate`, used by `originate`, `actions.buyQuote` and
   `refiQuotes`, so the card's coupon is the coupon signed; the quote screens
   say "matched; its sheet said X%" when another desk's offer held it down).
   `chase` still sits in each desk's ASK until step 6; matching takes it out
   of any loan another desk contests. Measured
   (seed 1001, 30 years, `tools/loan-competition.mjs`, before → after):
   senior income winners' margin over own cost 0.21/0.16/0.08/0.07/0.10 →
   0.20/0.15/0.10/0.12/0.04 points by five-year period from year 5 — little
   change, because after step 1 the winners were already pricing 0.7-1.0
   points under the runner-up. The junior paper, where owners took a dearer
   desk for the bigger cheque, was charged over the cheapest rival by
   0.36-0.54 points in years 20-29; matching brings that to 0.26-0.31. In
   the closing test 187 of 492 player closings were held under the desk's
   own sheet. `pnpm conserve` (seeds 550991, 12007, 73303) reconciles.
5. **Real capacity.** Banks: capital and CRE concentration. Life companies: a
   yearly mortgage allocation off their general account. The conduit: priced
   off the bond market it sells into.
6. **Delete the old machinery**, make `creditIdx` an output, update
   `BANKING.md`.

## How we know it works

6+ city seeds × 60 years, before and after each step: spread over the ten-year
by lender type, cap rate minus the ten-year, who wins which loans, and that
spreads widen when capital is short and tighten when it is idle — because
capital moved, not because a number was set. `pnpm conserve` and `pnpm
money-audit` every step. The acceptance question is a mechanism, not a band:
**a cheap desk with idle capital never holds a fat margin.**
