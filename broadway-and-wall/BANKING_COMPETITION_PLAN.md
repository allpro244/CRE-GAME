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
  **Examined (2026-12-05), not changed:** coverage is already in the loss
  model (`lossInputs`: the debt constant over the class's cap rate), so a fall
  in value with the income unchanged LOWERS the loss on a new loan at a given
  advance; and the desks' drift is credibility-weighted against the national
  record and capped at inflation (`deskRiskView`), so a local fall cannot be
  extrapolated into a runaway. No measurement shows the loop running.
- **The floating quote in the owner's screenshot** priced ~6 points under the
  same desk's fixed paper; the save's curve never shows that gap. Find it.
  **Found (2026-12-05):** it is the yield curve, not the desks. In the save
  the ten-year ran 4.3-4.5 points over the short index in 2045-46 (policy
  ~2%, ten-year 6.4-7.0%); a floater is priced off the short index and a
  fixed loan off the ten-year with the same funding spread (matched-maturity
  funds-transfer pricing), so the quotes sit that far apart plus the two
  products' terms. A 4.5-point term spread is past the steepest US curve on
  record (~3.8 points, 1992 and 2010): a question for the rates model
  (market.ts), not for the banks.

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
   **Found (2026-12-05):** most of this is already in the engine. A desk's
   room is the book its capital carries at its own target ratio less what it
   holds (`rivalDebt.deskRoom`), and one name's room is the legal lending
   limit on the WHOLE bank's capital (`nameLimit`: 15% of capital and surplus,
   12 CFR 32.3; the CRE desk is 27% of a community bank's assets, FDIC
   Quarterly 2024, so the town's CRE books sit near 245% of whole-bank
   capital, under the 2006 guidance's 300%). Every shop counts a desk only if
   it has room for the borrower, so a crunch reaches price as fewer offers and
   a dearer runner-up. The life companies' allocation is their capital at
   target: their national general account is not carried, and nothing
   measured says the town's slice binds before their capital does.
   **5a done:** a private owner borrows under the firms' rules — its room at a
   desk is the firms' `nameLimit` on the desk's book (the unsourced
   $5M-a-price-level floor is gone), and a buying owner takes the cheapest
   desk that writes the whole note with room for it, else the biggest cheque
   a desk with room will write (`pickDesk`'s order). Measured below.
6. **Delete the old machinery**, make `creditIdx` an output, update
   `BANKING.md`.
   **Done (2026-12-05):** `Lender.chase`, `usual0`, `usualShare` and the
   share-chasing rule in `priceDesks` are deleted; `liveSpread` is funding +
   this loan's loss + running cost + capital + rationing. `wonShare` stays as
   a reading on the bank's page. Why the winner is NOT priced up to the
   runner-up (a second-price auction): the measured gap between the cheapest
   writer and the next is 0.7-1.0 points on senior income paper, so second-
   price would add most of a point to every contested loan; the town's nine
   desks are not the whole market — a national lender can always write the
   loan — so the contestable price is cost plus the normal return on
   capital, which is what each desk asks. `creditIdx` is already an output
   (0.4 + 0.6 × the desks' capital-weighted appetite, lenders.ts); it still
   moves quote terms (advance, coverage) as the desks' collective reading,
   and `pull` (0.8 × (1 − appetite), [K]) is the one rationing dial left —
   the next candidate for a mechanism (a desk near its capital target pricing
   its scarce capital), not removed here because nothing yet stands in for
   it when every desk is short at once. Measured (seed 1001, 30 years,
   before → after): senior income winners' margin over own cost by five-year
   period 0.33/0.20/0.15/0.10/0.12/0.04 → 0.28/0.23/0.16/0.08/0.07/0.03 —
   unchanged within noise, because after step 1 the old margin sat near
   zero; what is gone is the machinery that could pump it.

## The gap between the cheapest desk and the next (traced 2026-12-05)

The 0.7-1.0-point gap was the life companies' funding: their desks were
charged the ten-year less 0.3 (an unsourced "annuity credit"), so an insurer
asked 0.5-0.6 over the ten-year on a 65% office loan against the banks'
2.3-2.7, and took ~90% of private owners' paper. A life company's mortgage
competes for the general account with a corporate bond of the same term, so
its desk is now charged the engine's own new-issue corporate spread
(`market.ts corpSpreadNew`: Baa 1.5 over the ten-year, moved by national
unemployment and swans — the same number the corporate debt ladder rolls
into). Measured at month 36, seed 1001: life asks 1.9-2.0 over the ten-year,
banks 2.3-2.8, the conduit 1.65; the cheapest-to-next gap is ~0.25. Five-year
street probe: owners' loans by kind life 313 → 205, banks 51 → 61, funds
45 → 63; owners' debt $458M → $373M. Loans from insurers cost ~1.3 points
more than before, so cap rates rise where insurers were the lenders.

## Next: national desks that can never lend again (found 2026-12-05)

Two of the nine desks stop lending for good on the default city (seed 1001):

- **Bowline National Bank dies in month 1.** The first tick resizes every
  desk's capital to keep its ratio on its NAMED book (lenders.ts, the
  `namedOnly` block). Bowline's named loans are $5.9M against the $51.7M its
  opening share sized, so its capital goes $6.2M → $1.0M; the dividend rule
  then holds it at the floor buffer ($20M × price level × 12% × 1.15 =
  $1.15M). That carries ~$9.7M of book, and every loan Bowline quotes is
  $12-15M, so it never has room for one, never earns, and never grows. Book
  $0 from month 36 to the end.
- **Meridian (the conduit) fades out from year 16.** It loses the contest on
  price (fair), its book runs off, its capital is paid down with the book,
  and the bond-market recap refills only to `book × target` — zero on a
  zero book. With $0.4M of capital it has room for $10M against a $16M
  minimum cheque, so when it is competitive again it still cannot write.

Both are the same fault: a national lender's limits are measured against
its slice of THIS town (capital, and `nameLimit = book × singleNameCap` for
the non-banks, which is zero on a zero book), so a small slice is an
absorbing state. In life a money-centre bank, a life company or a conduit
allocates capital to a market from a national balance sheet when the
market's loans clear its hurdle. The honest fix is that allocation: a
national desk's capital (and its single-name room) is drawn from a parent
when its priced loans earn over its hurdle and it has no room, and returned
when idle — a mechanism, with the parent's leg on the money audit.
Rejected: raising the $20M desk floor until a loan fits (a number chosen
for the outcome, CLAUDE.md fake #1).

**Done (2026-12-05): a parent behind each national desk** (`lenders.ts
parentOf`: Bowline's is its national bank, `x:parent`; the conduit's the bond
market, `x:bondMarket`). Every closing records, for each national desk that
quoted the whole loan under the winner's coupon and lost only for want of
room, the shortfall as a call on its parent (`debt.ts noteShutOut`). The next
month the parent puts in the capital that carries the desk's book plus the
calls at its target ratio (on the money audit against the parent; the
conduit's only while the national window is open), and the dividend rule
returns what goes unused. Because a desk's ask is its cost plus the hurdle on
its capital, a loan it would have won clears the parent's hurdle by
construction. A national desk's one-borrower limit is now its parent's
(`nameLimit` → no town limit), not a share of its slice. Life companies are
not given a parent yet: they never ran out of room.
`test/parent-capital.mjs` checks the call, the leg, the room it buys and the
return of idle capital.

Measured, seed 1001, 8 years (no long runs, per the owner): the parent put in
nothing, because neither desk was short of room for a loan it could win.
Bowline is not starved; it is dear. Its capital sits at 40% of its book
against a 12% target, and its ask (2.6 over the ten-year: wholesale funding
plus the highest capital target of the banks) is the dearest bank's, so it
wins almost nothing. That is a price question, not capacity. With the life
desks repriced (#959), the conduit grows ($105M → $224M book in 8 years)
instead of fading, so the year-16 room trap is now guarded against rather
than seen. Not run: the 30-year seed that showed the fade.

## The last dials (2026-12-05, owner: "fix 1-4")

1. **Bowline's funding mix.** It was 80% borrowed money; the two largest US
   banks fund about two-thirds of liabilities with deposits (JPMorgan Chase,
   Bank of America 2024 10-Ks), so 35%. Its 12% capital target is a G-SIB's
   CET1 requirement and stays. Measured (seed 1001, month 36): its ask is
   still the dearest bank's, 2.73 over the ten-year against 2.30-2.46,
   because its own loss record on a small book (0.58 against 0.33-0.34) and
   its capital target are higher, not because of a trap. It no longer dies:
   with a parent it has no floor and no name limit to fall under, and a
   desk with nothing on its book is not closed.
2. **`pull` deleted.** Sized off what a bank pays to raise equity (gross
   spread and issue discount, ~6% once, over a five-year loan at an 11%
   capital ratio) a capital-short premium is about 0.01 points, not 0.8. A
   short desk rations by quantity (room) and terms (appetite on advance and
   coverage), and the borrower pays the next desk's ask (matchedRate). The
   hometown bank's "slack in a crunch" was half of `pull` and went with it.
3. **The $20M floor replaced.** Every desk except the town's three banks has
   a parent that funds loans it can win (calls), refills its capital to target
   after losses (banks and the fund only while the national window is open;
   insurers and the agency always), and takes back idle capital (the
   dividend). The local banks keep `capitalFloor`: a de novo bank's ~$20M of
   required capital × the CRE desk's 27% share (BANK_CRE_SHARE), $5.4M in
   today's money. `test/parent-capital.mjs` checks both.
4. **The yield curve past the US record.** FRED T10YFF, monthly 1962-2026:
   the ten-year never ran 4.0 points over fed funds (max 3.80, 1992-12). The
   national block alone (40 seeds x 90 years): 0.95% of months at 4+ and a
   worst month of 9.8. Every extreme month had a disbelieved bank (credibility
   0.03-0.1) at a zero policy rate with inflation on target: the rule read its
   inflation gap against the DRIFTED target (3-6% after an inflation), saw
   the disinflation's 2% as a deep undershoot and cut to re-inflate — while
   the credibility judgement already read undershoots against 2%. The rule
   now reads the same gap (market.ts). After: 0.79% of months at 4+, 0.35% at
   4.5+ (from 0.49%), worst 7.4; recessions (5.0 a century), inflation (2.15%)
   and inversion (16%) unchanged.
   **The rest is not a fault (examined 2026-12-05, `tools/econprobe/curve.mjs`,
   ~10 s).** The months still past 3.8 come mostly just after a recession
   (unemployment 7.1%, inflation 2.0%, target 2.2%, credibility ~0.5): a
   2.9-point premium on a 1.5-point expected rebound, the shape of 1992-93
   (ACM premium ~2.3-2.6, expected rise ~1.5, spread 3.8). The US record is
   ONE 65-year draw, so it was compared with every 65-year stretch of the
   game (1,440 of them): the largest gap in a stretch has a median of 3.61
   (p25 3.16, p75 4.24, p90 4.77); the US's 3.80 sits at the middle, and 38%
   of stretches pass it. And the game's curve is CALMER than the real one, not
   wilder: ten-year monthly change sd 0.19 (US 1962-2026 0.27, since 1985
   0.24), gap to policy sd 1.01 (1.61 / 1.29), its monthly change sd 0.23
   (0.48 / 0.26) — FRED GS10, FEDFUNDS. Nothing to remove: no excess noise,
   no premium-path link the data show the game missing. Capping the 17% of
   stretches that pass 4.5 would fit the model to a single history, which is
   the tuning CLAUDE.md forbids. The owner's 2045-46 episode (4.3-4.5) is one
   of those stretches.

## How we know it works

6+ city seeds × 60 years, before and after each step: spread over the ten-year
by lender type, cap rate minus the ten-year, who wins which loans, and that
spreads widen when capital is short and tighten when it is idle — because
capital moved, not because a number was set. `pnpm conserve` and `pnpm
money-audit` every step. The acceptance question is a mechanism, not a band:
**a cheap desk with idle capital never holds a fat margin.**
