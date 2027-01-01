# Banking — how debt works now, and what the rivals revamp should pick up

This is the map of the banking system after the October 2026 revamp. Read it
before touching `debt.ts`, `lenders.ts`, `loanbook.ts`, `ledger.ts`,
`credit.ts`, `workout.ts` or `privateCredit.ts`.

The organising idea: **every dollar of named debt in the city is a loan on a
real lender's books.** One shared rule set prices that debt, and one count
decides who is exposed to whom and who is not paying.

## The pieces

| file | what it owns |
|---|---|
| `engine/amortize.ts` | The only payment arithmetic: `monthlyPayment`, `scheduledPayment`, `recastPayment(loan, month)`, `CAP_PREMIUM_PCT`. Imports nothing. |
| `engine/pricing.ts` | The price law. Desks in `s.lenders` price through `liveSpread(px, sheet, cls)` + `bankRatePct` off their own published parts (`econ.deskPx`); `deskRatePct` (window-based) remains only for private credit. `appetiteAdvance(app)`. Imports nothing. |
| `engine/streetLoans.ts` | The private owners' mortgages (`s.streetLoans`), loan by loan: seeded from the deed register, paid or missed out of each holder's own cash flow, balloons refinanced at the best quote, foreclosed on the player's calendar. |
| `engine/loanbook.ts` | `cityLoanBook(s, parcels?)`, which lists every named loan: yours (senior, mezz, facility, construction, the line) and the street's (the mortgage record and construction jobs). It also gives each loan's status (`current` / `watch` / `default`), and `deskTotals()` sums the list by holder. It is a view, not a store. |
| `engine/ledger.ts` | The street's mortgage record: prunes rows whose deed moved, marks paper held outside the banks, and reconciles each firm's debt to its loans. |
| `engine/rivalDebt.ts` | A firm's loans: origination at a real desk under the single-name and headroom limits (`deskRoom`), the line, sale payoffs, renewals, the monthly service and the payment status. |
| `engine/lenders.ts` | The desks' balance sheets. Each month the book is the **named loans** and nothing else; `priceDesks` publishes each desk's price parts; the credit window is their capital-weighted appetite. |
| `engine/credit.ts` | The revolver, written by a named bank (`lineLender`). It is sized and priced through that bank. |
| `engine/workout.ts` | The workout table. Extension odds and terms depend on lender type (`deskCondition`, `EXT_TERMS`). |

## A desk's book (2026-10-28: every loan named)

```
book       = Σ named loans (cityLoanBook): yours, the firms', the private owners', the cranes
delinquent = named in default / book
interest   = Σ coupons on the performing loans (lines without a coupon: index + book spread)
losses     = what chargeLenderLoss booked this month, each against a named borrower (lossLog), less recoveries,
             at the share this capital bears (a bank's: BANK_CRE_SHARE)
```

- **There is no anonymous book.** The families, partnerships and institutions
  in the deed register (owners.ts) carry their mortgages on the record
  (`streetLoans.ts`), seeded from the same hashed deed facts their statements
  used (`ownership.ts holderNoteTerms`: clear or not, the advance its kind
  writes, how far into its term). Counted, they come to ~29% of the private
  stock's value — the aggregate US CRE debt-to-value is ~25-35% — against the
  55% `initLenders` sized the opening books at, so on the first tick each desk
  keeps its capital RATIO on the smaller, real book (deposits shrink with it).
- **A payment is made or missed.** Each quarter the register's buildings are
  read (NOI after tax off the street rolls; appraisal annually) and each
  holder's cash flow before debt (`holderCfads`: NOI less leasing, capital
  plan and overhead). Each month the holder's account pays its debt service;
  short, it stops feeding the buildings that carry themselves least. A missed
  payment or an unrepaid balloon is a default, at default interest from the
  third missed payment or the due date; NOTICE_M + FORECLOSE_M later
  the desk forecloses, sells at `reoAsk` and books the shortfall against the
  holder by name. The building goes to the tape as REO and to a new owner.
- **Borrowers shop.** `rivalDebt.deskQuotes` is every open sheet's quote on a
  building; firms (`pickDesk`) and private owners (balloons, purchases) take
  the cheapest that will write the amount and has room for it.
- **A private owner's sale pays its note at the closing (2026-11-30).** The
  seller is paid into its own account (`s.holderCash`), its 3% selling costs
  come out, the desk is repaid out of the price, and a sale short of the note
  is the desk's charge-off (`streetLoans.ts ownerCloses`). A buyer new to the
  register pays with its new note plus its owners' equity. Every closing a
  firm, the player or a land developer makes with a private owner goes
  through `ownerSells`; `test/money-audit.mjs` reconciles each holder's
  mortgages against its principal legs and nets every price paid to an
  owner against what the owner received.

- **A failed firm's estate pays its creditors first (2026-11-30).** When a
  firm fails, `rivals.ts chargeSponsorFailure` charges its desks what an
  estate sold at forced-sale prices would leave short, and that charge-off
  now writes the loans down (the mortgage row, the line, a construction
  balance): the record keeps only what the estate is expected to pay. The
  desks' charged losses stay on the firm (`Rival.estate`), and `settleEstate`
  (each month, and at every receiver closing) pays out of the estate's
  account the line, then those desks pro rata up to what each charged
  (`lenders.ts creditLenderRecovery`, into capital at the scale the loss
  left it, less the tax the loss saved), then, with the book sold and every
  creditor whole, the partners.
  A receiver sale short of a written-down loan is a new loss, not the old one
  charged again. `test/money-audit.mjs` (ESTATES) fails on a charge-off left
  on the record at par or on a dead firm holding its creditors' money.

### Why a bank has no cash account (decided 2026-11-30)

The money audit (fix3/moneyaudit) asked whether the desks need a cash or
reserve balance, since their interest income is the coupons on their book and
their funding is a flow to "x:funding". Decided: **no**, and the boundary flow
is the honest one, for three measured reasons.

1. Every question the game asks of a bank is a capital question or a pricing
   question: room to lend (`deskRoom`, `nameLimit` on capital), failure and
   recapitalisation (capital ratio), and what money costs (`lenders.ts bankFunding`:
   deposits at the posted rate, the rest wholesale, repriced by a panic).
   Liquidity is modelled as the price of funding, which is how a run reaches
   a bank here (tickDeposits drains a weak bank's uninsured money into
   wholesale at a wider spread). The liquidity a bank does hold is already
   in that price (`LIQ_TARGET`: cash and securities at 12% of deposits, earning
   the bill rate). A reserve balance would be a number nothing reads.
2. The desks fund in a national market, not out of the city's agents' cash.
   The audit's year-end comparison (default map, 2 seeds) is deposits of
   $88-190M against $148-393M of tracked agents' cash. Those are not two
   answers to one question: the firms keep their dry powder in Treasury bills
   through money funds above the insured operating account
   (`cashInterestMonthly`), and that interest comes from "x:treasury".
3. A loan's principal moving between a desk and a borrower changes the book
   (an asset) and the borrower's cash, not the desk's capital, which is what
   the audit reconciles. Interest and fees are capital in, funding and opex
   are capital out, each with a leg.

What stays open: the insured operating account of each firm is a deposit at
a town bank in life, and `tickDeposits` does not count it in that bank's
deposits; and the interest borrowers pay runs slightly over what the desks
book (y10 $52.9M paid vs $52.3M booked, default map) — see the money audit's
open list.

## Pricing — own costs and rivals (2026-10-28)

`liveSpread = fund + el[class] + opex + scarce + cap[class]`, floored at
`fund + EL + opex + scarce` (a desk never lends under its own cost), coupon never under
0.05%. Published on `econ.deskPx` by `priceDesks` each month:

| part | what it is |
|---|---|
| `fund` / `dFund` | the desk's marginal funding over the market rate, and against its own usual mix: deposits it pays up for, borrowed money it leans on (wholesale spread widens with the national credit window), a panic surcharge |
| `el` / `dEl` | expected loss by class (income, construction, land, junior): ⅔ own 36-month loss experience + ⅓ the industry's long-run rate (`PRIOR_EL`: 0.35 / 1.0 / 1.5 / 1.5 %/yr) |
| `fund`, the agency | what its own guaranteed bonds pay over the ten-year (2026-12-31, `pricing.rs agency_bond_spread`): 0.34 in a usual month and 0.48 more for each point a company's bonds widen. It borrowed at a company's rate before, 1.5 |
| `scarce`, the agency | up to 0.35 as its year's limit runs short (2027-01-01, `aptcap.rs near`) |
| `fund`, the bond lender | what buyers pay for all the investment grade classes of a pool, by size: 1.36 times the safest one's (2026-12-31, `POOL_OVER_TOP`). Before, the safest one's alone |
| `cap`, the bond lender | the 8.5% of a pool under its investment grade classes, at the 15% its buyers ask. Before, 5% at 20% |
| `cap` | target capital × risk weight (1.0, HVCRE 1.5) × pre-tax hurdle. The debt fund (Cordage) pays it too since 2026-12-22, on its own share of each loan with no bank risk weights: before that its investors' return was left out and it was the cheapest lender in half of all months |

**A desk short of capital rations by quantity, not price (2026-12-05).** The
`pull` surcharge (0.8 × (1 − appetite), [K]) is deleted: a desk's room is its
capital at target less its book, it writes nothing it has no room for, and
the borrower pays the next desk's price. Appetite still moves the advance and
coverage. Every desk but the town's three banks has a parent (`parentOf`: the
money-centre bank's national bank, the insurers' general accounts, the
agency's MBS market, the fund's partners, the conduit's bond buyers) that
funds the loans it can win and its losses past its slice's capital; the local
banks keep a sourced floor (`capitalFloor`: a de novo bank's ~$20M × the CRE
desk's 27%), in today's money since 2026-12-31.

**A bank pays its owners out of what it earns (2026-12-31, `lenders.rs bank_dividend`).**
70 cents of each dollar, what US commercial banks paid from 1984 to 2025
([FDIC](https://api.fdic.gov/banks/summary)), never past the year's profit and what it
kept of the two before ([12 USC 60](https://www.law.cornell.edu/uscode/text/12/60)), and
only out of capital past 1.15 times what it needs. The rest is what it grows on. Before,
it handed over 8% a month of any capital it had not lent, so a bank that lost a few loans
shrank, could lend less to one borrower, and lost more. Capital past its loans earns the
Treasury bill rate. A lender with a parent still gives back what it does not lend.

**The agency (`LenderKind::Agency`, 2026-12-31).** Keystone sells every loan on in bonds
the government guarantees and keeps two fees, 0.95 points together. It does not close and
does not ration when its margin is thin: the Treasury has stood behind the two that exist
since September 2008. A save that has it as an insurer changes it in its first month.

**No competitive margin on the sheet (2026-12-05, BANKING_COMPETITION_PLAN.md).**
A desk asks its full cost and the normal return on its capital. Every borrower
(firm, private owner, the player) shops every open sheet in one place
(`rivalDebt.shopLoan`), and on a loan another desk would also write (the
whole amount, room for this borrower) the winner is held to just under the
best other offer, never over its own ask and never under its own economic
cost (`debt.ts matchedRate`; the player's coupon through `playerRate`, the
same number on the card and at the closing). The old desk-wide `chase` —
priced under or over the rivals by the desk's share of the town's lending
against its share of the opening book — pumped to 1.5-3.5 points on the
cheapest money in town in the owner's May-2054 save and is deleted. Each
closing's contest (runner-up gap, margin over cost) is on `s.loanTape[].cmp`;
`tools/loan-competition.mjs` prints it.

**Loans are compared over their own benchmark (2026-12-22, `quote.rs spread_of`).**
A fixed rate is weighed over the ten-year and a floating one over the short rate,
for the player, the firms and the private owners alike. Before, the printed rates
were compared, so a floating loan won whenever short rates were low. The two local
banks' and the agency's floating loans now compete for the town's loans too
(`quote.rs INCOME_SHEETS`).

Appetite = capital vs target × margin × watch list × deposit flow. The **credit
window** (`econ.creditIdx`, same field and scale) is `0.4 + 0.6 ×` the
capital-weighted appetite, gliding at the old speeds; `stepCredit` now writes
only the pre-history.

## Pricing (before 2026-10-28)


Every desk feeds `deskRatePct` the same facts and brings its personality
through its spread:

| paper | benchmark | spread | notes |
|---|---|---|---|
| Senior desks (`quote`) | loan index (fixed) / short index (floating) | product sheet | unchanged arithmetic |
| Mezz | loan index | 8.0 | now widens with the window; it was flat. Sized on the income as well as the value since 2026-12-31 |
| Revolver | **short index** | 4.0 | at the line bank's appetite, plus your standing; it was the loan index + 4, flat. Until 2026-12-31 it was never charged under the loan index |
| Construction | loan index until 2026-12-31, then the short index while it builds | desk table | the fund passes none of the window on (`ease: 0`); relationship discount on the same convex curve (`relCurve`) |
| Private credit | Cordage's floating sheet | + 2.5–5.0 draw | it was index + 6–9, flat; advance moves with underwriting standards |

## Lender types at the workout table

| type | will extend when | fee / bump / paydown, healthy (stretched) |
|---|---|---|
| bank | healthy, and the building covers the interest | 1% / +1.5 / 3% (2% / +3.0 / 8%) |
| life | stretched or better | 1% / +1.0 / 5% (2% / +2.0 / 10%) |
| conduit (special servicer) | healthy only | 1% / +0.5 / 5% (2% / +1.5 / 10%) |
| fund | stretched or better | 2% / +3.0 / 0, always |
| fund that BOUGHT this note | never | — |

"Healthy" means at least 0.7× the desk's own capital target; "stretched" means
at least 0.45×. These are the same bands the Banks page prints.

**What is deliberately NOT changed:** a covenant default never goes to
foreclosure while the coupon can be funded. That is the owner's standing rule
(`couponFundable`), and it is also how lenders behave: they trap cash and
demand a cure on a current loan, they do not auction it.

## The player's standing instruction

A balloon any desk will renew rolls on its own at maturity. It pays the same
closing costs a chosen refinance pays: the 1% fee, the new desk's points and a
cap on floating paper. Any fee the account cannot cover is added to the note.

`GameState.debtPolicy.rollMaxJumpBp` (set on the Debt page) adds one condition:
the clock stops when the renewal would reprice the coupon by more than that
amount. Covenant sweeps fold into a single docket line, keyed on the set of
swept deeds.

## Bugs fixed on the way

- Private credit looked up a lender called "Alden National", which never
  existed. Every private ask therefore said "the banks have stopped
  answering", in every market.
- A construction mini-perm was written as product `"cordage"` held by a bank.
  The private borrow desk read it as "already on private paper" and never
  quoted a takeout. Mini-perms are now `"miniperm"` and private loans are
  `"private"`. Both live in `INTERNAL_PRODUCTS`; `isPrivatePaper()` still
  reads old saves.
- `workoutMood`'s "they bought your loan" test was true if the fund had bought
  ANY of your loans. It now checks this note.
- Extension tests used absolute capital ratios. The conduit (4% target) could
  never extend, and the life company (18% target) extended while impaired.
- The single-name test missed the facility, mezz and the line.
- The mortgage record counted each street firm's construction debt twice.
- `books.ts` priced the line's interest with its own copy of the rate.

## The street's debt, loan by loan (the rivals handoff, done)

The four seams the banking revamp left for the rivals work are closed.
`engine/rivalDebt.ts` owns a firm's debt; `test/rival-loans.mjs` asserts it.

1. **Per-loan rival debt.** A firm's mortgages are real rows on
   `s.cityLoans`, one first mortgage per deed, originated when the debt is
   taken on: the opening book (backdated part-way through its term), an
   acquisition (`rivalBuys`, the steps, a package), a construction takeout at
   delivery, a cash-out refinancing. The amount is sized where it always was
   (`streetRefiProceeds` / `acquisitionLoan`); the desk is the cheapest one
   whose `quote(..., street = true)` funds that amount, among those with room
   under `placeLoan`'s two rules (now `deskRoom`: the single-name limit, which
   also counts the firm's line, and capital headroom). Its coupon and term are
   that desk's. `Rival.debt` is re-summed from the rows, the line and the
   construction balances after every change (`syncDebt`); the ledger counts
   any path that moved it some other way (`debtDrift`) and the test holds the
   count at zero. A sale pays off the mortgage on THAT building, then the line
   (`settleSale`); a foreclosure, the keys or a deed through the paper takes
   the row with the deed (`dropDeed`). A note sold out of the banks keeps its
   row, marked `heldBy`, off every desk's book but still owed.
2. **Status from payments.** Each month a firm short after its line misses
   the payments its buildings do not earn, the worst covered first, until the
   shortfall is placed (`mark_payments`). What is missed stays in its account
   and on the loan (`CityLoan.pastDue`), as yours does, and is paid once, when
   the money for it is there. A building that no longer covers its own coupon,
   or that lives on an extension, is on watch. Each bank files on its own
   worst loan three months in arrears, or changes it. See "Missed payments,
   default and foreclosure" below.
3. **The revolver as its own balance.** `Rival.lineBal` at `Rival.lineBank`
   (the bank holding most of the firm's mortgages), priced like yours:
   `deskRatePct(shortIndexOf(econ), LOC_SPREAD, { ci, app })`. It is repaid
   first from sale proceeds after the building's own mortgage, it carries a
   short sale's deficiency, and it is on `cityLoanBook` as `kind: "line"`.
   `Rival.revolver` stays as the lifetime tally of draws.
4. **Maturities from the rows.** `tickMaturities` reads each row's
   `maturityM` (or its extension date). A balloon the market will refinance
   renews at the cheapest desk that clears it (`renewRow`, the
   `balloonLadder` rule) and pays the renewal's closing costs; a gap is paid
   from cash, moved to the line, extended by the desk, called from partners,
   or the building is handed back.

Also fixed on the way: the street's carry charged the coupon on construction
balances that `fundJobs` already capitalises, so every crane's interest was
paid twice.

5. **One lender file, made of what happened (2069 report, `lenderfile.rs`).** The
   0 to 100 score is gone. It moved by amounts set by eye, gave nothing for years
   of paying a loan across several buildings, and by the end changed almost
   nothing: whether an insurer short of capital gave more time. A borrower's file
   at a lender is now its history: borrowing since, loans closed, money lent,
   months paid and months late, and its share of what the borrower owed anyone
   over five years (`GameState.lenderFiles`, `Rival.owed5`; private owners' off
   their loans). Two things read it, for every borrower alike:
   - **A bank's rate.** 12.9 basis points off at the whole of a borrower's
     lending over five years (Bharath, Dahiya, Saunders and Srinivasan), less in
     easy credit and more in a crunch, 20 points of swing (Bolton, Freixas,
     Gambacorta and Mistrulli, BIS WP 417). Nothing while a loan there is late,
     nor for ten years after that bank lost money on the borrower.
     Insurers, the agency and the bond lender give nothing for it: the rate they
     quote is what the loan sells for.
   - **The credit page's lender pillar:** months with every loan paid, of the
     months with a loan, over the ten years a lender looks back (`payLog`).
   More time at a loan's date is decided by what the lender can carry and what the
   building earns, not by who asks.

6. **The record prices the name (competitor rebuild step 9.08b).** The
   relationship curve (`REL_MAX`, a cap by desk kind set by eye) is gone. For
   every borrower — the player and every firm, the same function —
   `recordSpread` (debt.ts) prices the borrower's expected loss against the
   book's, the standard expected-loss price (Basel II: EL = PD × LGD):
   `(PD_b − PD̄)·LGD̂/T̄`, with `PD_b = (d + 2·PD̄)/(n + 2)` (Laplace, two
   pseudo-loans at the book's rate). A borrower's record (`creditRec`: loans
   closed `n`, loans that defaulted `d`) and the town's book (`creditBook`:
   every named borrower's loans, the private owners' included, their terms at
   closing, defaults, and the defaults resolved with what was owed and what
   the desks lost) give PD̄ = defaults/loans, T̄ = mean term at closing, and
   LGD̂ = loss/owed over resolved defaults (cures at no loss, Basel's workout
   LGD), shrunk to 35% (Basel II ¶295, the F-IRB minimum LGD on CRE
   collateral) by two pseudo-defaults. A default is ninety days past due on a
   coupon (Basel II ¶452), or a loan resolved at a loss or by the deed — a
   hand-back, a foreclosure, a short sale — whichever comes first; once per
   loan until it cures (`dflt` on the loan). A stranger pays the sheet; a long
   clean record earns back up to the book's own loss rate (about 30bp on a
   7% book default rate, 31% LGD, 7-year terms); one default in three loans is
   about 70bp over. The same at every desk, the conduit and the funds included
   (every desk reads the same disclosure schedule of past defaults), and
   nothing on mezz. (Until 2026-12-31 the bond lender and Cordage left it out, and
   the match took a bad record off the rate wherever one of them came second.) `pickDesk` takes it off
   (or adds it to) each desk's coupon for a firm as `quote` does for you;
   `spreadAdj` is the firm's record for underwriting. Not yet: the sponsor
   marks (`sponsorStanding`) still add their own spread and advance cut to the
   player's quotes, a second price on the same defaults with a ten-year
   memory, and firms carry none; the record has no look-back window.

## The playtest, and what it changed (2026-10-13)

`tools/bankplay.mjs` plays long campaigns and reports every desk against the
facts it models (FDIC QBP, Fed SLOOS, ACLI, Trepp). Run one seed per process
and aggregate:

```
SEED=1001 YEARS=60 node tools/bankplay.mjs > a.json      # BOT=levered for a borrowing player
node tools/bankplay.mjs --report a.json b.json ...
```

Measured on 6–8 seeds × 60 years with a passive player, before → after:

| | before | after | real |
|---|---|---|---|
| bank capital / NIM / ROA (median) | 11.9% / 3.9 / 1.3% | 12.0% / 4.0 / 1.4% | 8–12% / 3–4 / 1.0–1.3% |
| bank failures | 0.42%/yr, 7 of 12 failures in expansions | 0.21%/yr, in recessions and recoveries | 0.3–0.5%/yr, clustered in busts |
| months closed after a bank failure | 27 | 3 | a weekend (FDIC purchase and assumption) |
| conduit failures | 9, mostly in expansions | 0 (window shuts instead) | none: the bond window shuts |
| life company NIM / ROA | 3.2 / 2.1% | 1.7 / 1.0% | 1.5–2.5 / 0.5–1% |
| regional spread/advance: expansion → recession → depression | 171bp/72% → 194/69 → 245/71 | 172/70 → 210/66 → 254/65 | widens and cuts at the turns |
| street handbacks in a 30-year playthrough | 84 (76 with equity in them) | 23 (6) | only underwater buildings go back |

What changed:

- **The conduit is a securitiser.**
  - While the bond window is open its margin is the matched gain on sale, whatever rates do.
  - It bears losses only up to its retained first-loss slice; past that they are the bondholders'.
  - It is never seized: when the window shuts it stops writing.
- **Failures resolve the way they do.**
  - A failed bank is sold in a purchase and assumption and lends again within 1–3 months.
  - The receiver keeps the bad paper and sells it for 12–30 months (`receiverUntilM`, `notes.ts`).
  - In three resolutions of four the acquirer takes every deposit; otherwise the uninsured balance is a receivership claim.
  - A life company goes into a multi-year rehabilitation, and a fund winds down until a new vintage is raised.
- **Deposit insurance rises in a panic.** The first bank failure in a recession, or while another desk is in receivership, raises the limit 2.5× for good (October 2008, $100K → $250K).
- **Underwriting standards** are centred on an ordinary year (credit index 1.0), and the economic outlook (12-month rise in national unemployment) is the leading input, as loan officers report in the Fed's survey.
- **The life company** earns a life company's spread and funds at duration-matched rates, so it no longer stops quoting in every hiking cycle.
- **The street sells before it walks.**
  - A firm whose maturing loan cannot be refinanced lists the building if a sale would cover the loan, and its lender gives it months to close.
  - Keys go back only on a building under water.
  - A maturity default hands back THAT building, not the firm's least-liked one.
  - An empty room is not a building worth nothing (2026-12-04). A firm that must
    sell prices the sale on the route it would really take (`rivals.ts duressOffer`:
    the call to a buyer it can name at its private ask, the room's bid, or the tape
    at the deed's value when nobody bids). Whether a sale raises cash
    (`marketAssetToRaise`, the balloon's sale rung) and whether a building is under
    water (`deedInLieu`: that price less the cost of selling) read that one number.
    They read the room's bid alone, which is 0 when every firm that could bid is
    under stress itself (`test/empty-room.mjs`).
- **A purchase financed on a desk that will not lend is refused with the reason.** Before, it closed all cash without saying so.
- **A rival's debt no longer outlives its loan.** When an auction's buyer took
  title before the borrower was settled, `dropDeed` returned early and the
  firm kept owing the retired loan ($5.4M on one seed); it now always
  re-sums.

Test changes that came with it (each is a recalibration, not a weakening of
what the test computes):
- `advance.mjs` and `refi-strong.mjs` set the outlook as well as the window
  when they build "shut", "ordinary" and "loose" markets.
- The opening-tape quote floors are lowered to 25% (regional) and 4% (life
  company), because the opening month is a recovery and now reads slightly
  tight.
- `levered-close.mjs` counts only closings that wrote a loan, and asserts that
  a desk that quoted nothing refuses rather than closing all cash.

Already failing on `main` before this work, and untouched by it:
`rival-husks.mjs`, `offmarket.mjs` and `floating.mjs`.

## Seeing it: Capital → Banks

Every lender's books are open on one page (`src/ui/panels/BankProfile.tsx`,
page `"banks"`, a tab on the Capital desk; the palette and every lender name in
Debt and Markets link to it). Per desk: balance sheet (named book split into
yours / street mortgages / street lines / construction, anonymous book, capital
against target and seizure), an income statement this year against last
(`Lender.incYr` / `incPrevYr`, accumulated in `tickLenders` from the same
interest, funding, borne loss, opex and tax lines that move capital — nothing
on the page is computed separately from the engine), credit quality, every
product it will write today with live coupon, sizing and covenants, the
single-name limit and its biggest borrowers, your file and workout mood, its
named loan book, and its capital history and news. `lenderConstitution(l)`
exposes the kind constants the page quotes.

**The credit page (2026-12-23).** The top of that page (`src/ui/panels/CreditView.tsx`,
reads in `actions/creditreads.rs`) answers three questions: how hard loans are to get
and which way it is going, the best long-term loan on your building now against a year
ago with each cause's part of the change (`month/bestloan.rs`), and what each loan due
within two years would renew at today. The record behind it is `GameState.creditLog`
(`month/creditnews.rs`): lending standards each month for ten years, why each lender is
lending less, and the best loan each quarter. The news is written the month standards
cross into tight or very tight, or back, and names the lenders that pulled back and what
each was short of. Nothing in the month reads the record. A new thing that cuts a
lender's appetite must be added to the `held_back` list in `lenders.rs`, or the page
won't name it. The one-borrower limit shown is now the engine's own (`facility.rs
name_limit`).

## How lenders price, size and lose (2026-12-23, `LENDING_REALISM_STUDY.md` rows 2 to 8 and 10)

**Losses stop at the debt, and a bank bears all of its own.**
A building taken back is carried at no more than the loan. What a sale brings past the
debt goes to the owner who lost it. A bank's capital here is its property loans' 27%
share of the whole bank's. It bears 27% of each property loss, and now also what the
other 73% of the bank loses past a normal year (`lenders.rs`, from unemployment and
its rise). A good year hands a little back.

**What each lender's own money costs, and the losses it sees coming (`pricing.rs`).**
Meridian pays what its bond buyers ask, which follows the corporate bond market and
runs ahead of it past 2 points (`bond_buyers_spread`). Cordage's lines cost more as
national credit shuts (`fund_line_spread`). Its partners want 4.5 points over the
short rate, not a flat 12%, and its points at closing count toward that: on the bridge
loan (2 points over 3 years) they cover it, on the mezzanine loan (2.5 over 7) they
do not and the rate carries the rest (`fund_capital_charge`). Its monthly accounts hold it to
the same sum (`fund_partners`), and its lines' cost moves with the short rate the month
its loans' does. Every lender's expected loss is its own record moved
toward next year's losses (`losses_ahead`: the New York Fed's CLASS model on this
year's write-offs and the fall in prices), by the share of the loan's life they last.
Sources are beside each number.

**A bid uses the loan the closing will get (`rivaldebt.rs most_lent`).**
A buyer's price is built on the largest loan any open lender with room would write
that month on that building, not on one bank's price sheet. A lender that shuts or
runs out of room takes its loan out of the bid.

**A loan is weighed all in (`quote.rs over_of`).** Rate, points, a
floating loan's rate cap and the charge for paying off early, spread over the years the
borrower means to keep the building: a fund's plan, a private owner's 12, else 10.
Firms now pay the early payoff charge when they sell, as you and private owners do.
Since 2027-01-01 two more costs are in it, for you, the firms and the private owners alike, and
every page ranks loans on the sum and calls it the all-in rate.

| Cost | How it is worked out | Size |
|---|---|---|
| Signing a guarantee | a signer pays what the building does not. No source says how much that is a year, so it is taken to be as much as the lender expects to lose itself: its loss curve at that loan to value (`Sheet::guarantee`), a judgement. On land, the lender's own loss rate | about 0.3 to 0.4 points at 57% of value, 0.7 to 1.0 at 65 to 70% |
| Paying down principal | money put into the loan earns the loan's rate; the owner's own money has to earn more (`dealview.rs equity_base` plus what that owner asks). The gap, for as long as the money is in, by the loan's own schedule. The appraisers' [Ellwood formula](https://arxiv.org/pdf/2512.05736), month by month | 0.1 to 0.4 points: least on an insurer's loan, paid down slowly, most on ten years of cheap agency money |

That matches the one measure there is: recourse lowers a bank loan's rate ["by between 20 and 52 basis
points"](https://www.federalreserve.gov/econres/feds/files/2021079pap.pdf) at an average 57% of value. Over about 65%
the game's is higher than that, and nothing measured says whether it should be. The banks' rates are not
cut for it: they already match real banks', whose loans are mostly signed for.
You have no return of your own in the game, so yours is the middle of what private owners ask.
On your pages the all-in rate of a floating loan is its spread over the ten-year rate, like the town's
comparison (`buy.rs floating_for`). It was today's short rate, so the page called a floating loan the cheapest
while the automatic renewal took a fixed one. The parts are said beside it: "8.18%, incl. 0.09 for your
guarantee and 0.11 for paying principal".
**A building's price leaves the guarantee out.** What a buyer can pay already takes the loan to be paid
back in full, which is all a signer promises. The guarantee decides who lends, not what a building is worth.

**The agency may lend so much a year (`aptcap.rs`).** Keystone's limit is 40% of what the town lends on
apartments in an ordinary year, the average of the last six by the game's own record with inflation taken
out. That is what the regulator of the two agencies allowed them from 2020 to 2025: $892 billion of the
$2,244 billion all lenders lent on apartments. It is set each January, raised in the year when the town
lends more than that, and never cut: the regulator did the first in
[2016](https://www.fhfa.gov/news/news-release/fhfa-adjusts-multifamily-lending-caps-for-fannie-mae-and-freddie-mac)
and promised the second in
[2022](https://www.fhfa.gov/news/news-release/fhfa-announces-2022-multifamily-loan-purchase-caps-for-fannie-mae-and-freddie-mac).
As its lending runs ahead of the calendar its rates go up, by 0.35 points with the limit used: the two came
down ["30 to 40 basis points"](https://www.wealthmanagement.com/financial-planning/freddie-fannie-offer-more-competitive-loan-terms-after-re-set-lending-caps)
when their limits were reset in 2019. The straight line between is a judgement. Past the limit it lends no
more until January. Each loan counts as it closes, whoever borrows, and a renewal counts as a new loan: the old one paid off is
capital to lend again and none of the year's limit. Every source is in `aptcap.rs`.

**One rulebook for every borrower.** You, the firms and the private owners
meet the same tests at a lender. The code for each is in one place.

| Test | Rule | Where |
|---|---|---|
| Most to one borrower, local bank | three quarters of the legal limit: 15% of the whole bank's capital | `rivaldebt.rs name_limit` |
| Most to one borrower, national bank | its biggest loan | same |
| Most to one borrower, conduit, agency, insurer, fund | none: it sells the loan on or has a parent behind it | same |
| A loan over a local bank's limit | it writes the loan, keeps what its limit and spare capital allow and sells the rest to banks out of town ([12 CFR 32.2](https://www.law.cornell.edu/cfr/text/12/32.2), [OCC 97-21](https://www.occ.gov/news-issuances/bulletins/1997/bulletin-1997-21a.pdf)). It earns and loses on its own part. The credit line, a portfolio loan and a loan in trouble cannot be sold | `rivaldebt.rs reach`, `lead`, the loan's `share` |
| A credit line | no more than the bank's limit on one borrower, or its spare capital, less its other loans to them. What is drawn is never called for that. With nothing drawn it is at the bank with the most room | `rivaldebt.rs line_moves`; yours `credit.rs line_sizing`, a firm's `workout.rs line_room_with_rows` |
| Construction | the one of the four lenders that costs least, what it lends short of the most on offer counted as the builder's own money, on the borrower's own record. Over the short rate while it builds, then the ten-year at that lender's price for a finished building ([one lender's sheet](https://www.capitalimpact.org/download/construction-tenant-improvement-rehab-loans)). What is promised and not yet drawn counts against the bank | `devdesk.rs` |
| A second loan | income of 1.10 times the payments on both loans, each paid down over 30 years ([Greystone](https://www.greystone.com/wp-content/uploads/2020/06/Fannie-Mae-Greystone-Mezzanine-Loan-Term-Sheet.pdf)), when it is written and every quarter once it is a year old. Failing it, spare cash pays the second loan down | `actions/debt.rs mezz_quote`, `playerloans.rs test_mezz` |
| A firm bought whole | its loans are paid off, at what each charges for that, and the buyer borrows on its own name | `takeprivate.rs`, `takeovers.rs borrow_again` |
| Spare capital | capital over its target, less its loans, what it has promised on buildings going up, and what it has signed and been repaid since its month was struck. One count, moved by every loan signed, sold or paid off and added up again before others borrow, so two loans in one month cannot use the same capital | `rivaldebt.rs capital_left`, `moved`, `lenders.rs recount` |
| The loan you asked for | once your price is agreed, a national lender keeps the money for your loan until you close, and its parent puts in what it is short of | `buy.rs call_parents`, `lenders.rs asked_by_you` |
| Most in a year, the agency | 40% of what the town lends on apartments in an ordinary year | `aptcap.rs left` |
| A loan it already has | comes back to it when it is refinanced, and counts as room, though never past the agency's year | `rooms_after`, `old` |
| Too much of one building type | it lends a smaller share on that type | `quote.rs class_cut` |
| Maturity nobody will refinance | the lender decides (`workout::desk_will_extend`): 12 months at its own terms, then default. The paydown it asks for is paid in cash or there is no extension; a fee the borrower cannot pay goes on the loan. Twice at most (a judgement: no source gives a limit) | `maturities.rs`, `streetloans.rs roll_balloon`, `playerworkout.rs` |
| The building's leases | up to 20% less where one tenant pays most of the rent, many leases end soon or a trade is shrinking. Read whether or not the seller has shown them to the buyer | `balloon.rs read_of` |
| The building's condition | the grade it is sold in. Some lenders turn away a worn building, or the cheapest construction | `quote.rs Reading::taken` |
| Income | the loan's payments at a rate a point up if it floats. A bridge lender may count what the building will earn once let, only where that is more than it earns now | `quote.rs size_on`, `plan_leg` |
| Cash left after closing | Keystone only: 9 months of the new loan's payments, in cash and undrawn credit | `liquid.rs writes` |

There is no lender of last resort: the loan nobody would write, which the firms and
private owners could always get, is gone. A lender short of room writes what it has
room for, to any borrower. A firm's finished project that no lender will refinance in
full keeps its construction lender's loan, on the terms yours does.

**Loan minimums move in steps (`quote.rs loan_min`).** A lender's smallest
loan is its table figure raised a quarter at a time as prices pass each step. It no
longer grows with the town's building values, which had Bowline and Meridian refusing
93 to 95% of mid-size buildings by year 20.
The figures themselves: $1M for the two bigger banks and the national one, $2M for the
insurers, the bond lender and the agency. The bond lender's and the agency's are from
sources (`tables.rs PRODUCT_ROWS`); the banks' and insurers' are a judgement. The minimum
is tested on the loan asked, not on the most the lender would write.

**Coverage at closing (2026-12-31).** 1.25x at Meridian, First Harbor and on Keystone's fixed
loan, 1.15x on its floating one, at the capped rate. Keystone and Meridian lend 80% of value at
most, and Keystone does not ease its coverage in good times. All three were 1.15x, and 82% of
value, with no source.
[Freddie Mac](https://mf.freddiemac.com/docs/kdeal_investor_presentation.pdf),
[bond loans](https://www.wallstreetprep.com/knowledge/cmbs-loan/). Bowline's 1.20 and Alden's
1.30 have no source.

**A bank gives its own borrowers a better rate (`rivaldebt.rs Regular`).**
0.10 points off at a bank that already has a loan of yours, a firm's or a private
owner's, while every loan there is paid on time. Nothing at insurers, Meridian,
Keystone or Cordage. The evidence is on company loans (0.10 to 0.17), so the low end is
used, and it is weak for property. The larger loans a good file used to earn, up to 4
points of value and only for you, are gone: no evidence for them, and nobody else got
them.

**Each lender tests a loan the way it does in life.** (`playerloans.rs coverage_test`)

| Lender | Coverage the loan must keep | Tested | If it fails |
|---|---|---|---|
| Banks | The bank's usual minimum (First Harbor 1.15, under the 1.25 it lends at), or the level it was made at if that is lower | Each December, on the year's income. Every quarter once it has failed | Spare cash pays down the loan. A default file after two years |
| Meridian (bonds) | 0.25 under the coverage at closing, between 1.10 and 1.20 | Each quarter end | Spare cash pays down the loan until coverage has stood 0.05 higher for two quarters. Never a default |
| Pelican, Ashford, Keystone | None after closing | Never | |
| Cordage | As before | Each quarter end | As a bank |

Sources: [Webster Bank, 2019](https://www.sec.gov/Archives/edgar/data/1037390/000103739019000079/c390-20191220ex1018fc536.htm) and [Rabobank](https://www.sec.gov/Archives/edgar/data/1036188/000114036112028840/ex10_1.htm) for the banks, [a 2025 bond prospectus](https://www.sec.gov/Archives/edgar/data/2063020/000153949725001282/n5034_x2-premktts.htm) for the bonds. Two bank loans is a thin sample. A loan signed before this change keeps the test it was signed with. That insurers and the agency test nothing after closing is a judgement with no source of its own. Competitors' loans have no covenants: only yours do.

**No loan is asked for more coverage than it closed with.** Bridge loans closed under the
coverage they had to keep: 107 of 288. The coverage kept is now the lender's minimum or the
coverage at closing, whichever is lower, rounded down (`playerloans.rs coverage_test`). That
holds for a bond loan's cash sweep too.

**The agency wants cash left after closing (`liquid.rs`).** Fannie Mae's guide: "the combined
post-closing liquid assets (excluding any Small Mortgage Loan cash-out proceeds) of the
Borrower and all Key Principals equal at least 9 monthly payments of P&I"
([section 910.06](https://mfguide.fanniemae.com/fnmf-pdf/download/3871)). Investors' uncalled
money and undrawn credit count with cash, as in
[one mortgage's guaranty](https://www.sec.gov/Archives/edgar/data/908311/000090831124000069/exhibit102-dbxsheratongran.htm).
That guaranty means a fund's own line. Counting a bank line is a judgement: the guide does not say, and
[one broker](https://caffreyloans.com/fannie-mae-multifamily-affordable-housing/) says it does not
count. It counts here because the game pays spare cash into the line every month.
The guide asks it of small loans; the game asks it of all of Keystone's. A borrower with less
is refused, with the dollars missing. The lender holds none of it. Meridian and the insurers
are not held to a figure: no loan document or guide with one was found.

**A rate cap is an option, priced as one (`ratecap.rs`).** It was 1.25% of any loan. The price
now comes from the strike (a point over the short rate), the months it runs (3 years at most),
the ten-year rate and how far the short rate has moved in a year over the last ten years of the
game. Before the game has ten years, [the national record](https://fred.stlouisfed.org/series/FEDFUNDS)
fills in: 1.55 points. In life the same two-year cap went from $97,000 to $569,000 in a year
([Commercial Observer](https://commercialobserver.com/2023/03/rising-interest-rate-cap-costs-pressure-cre-borrowers)).
A cap that runs out before the loan is replaced at that day's price, from cash and then credit
([Freddie Mac asks for it](https://mf.freddiemac.com/docs/kdeal_investor_presentation.pdf)). A
borrower who can't pay floats uncapped and is asked again next month. You, the firms, the
private owners and the portfolio loan all buy it the same way.

**What is still not real.** (Four towns, 70 years, 2027-01-01.) Keystone makes 39.7% of new apartment loans by value, 37% to 42% by town, down from 76.1%; agencies made 41% in 2024 ([MBA](https://www.mba.org/news-and-research/newsroom/news/2025/09/04/multifamily-lending--increased-17-percent-to--289-billion-in-2024)). The limit does that and its price does not: it is still the cheapest by far (1.08 over the ten-year, insurers 1.88 and 1.99) and used 95% or more of its limit in 51 of the 76 years played on from year 50. In 2024 the two real agencies lent about $118 billion of the $140 billion they were allowed. Meridian makes 2.5% of new loans, up from 0.8% and against 28% while its money was priced too low; bond loans are 13% of what is owed in life. Its usual sheet, 2.48, is now close to what bond loans cost in life, 2.43 in a [Federal Reserve paper](https://www.federalreserve.gov/econres/feds/files/2022050pap.pdf) of loans made from 2012 to 2019 that has banks at 2.27 and insurers at 2.18 (it does not say over which rate). What the game's two insurers ask looks low against that, and the local banks' 2.1 to 2.3 looks right: the 2.62 quoted here before is from [an older paper](https://www.federalreserve.gov/econres/feds/files/2019079pap.pdf) that measures floating loans over the short rate. The cheapest lender still takes the whole loan. In life lenders a little dearer win some, so a quarter of a point takes the bond lender's share from 16% to 10% and not to nothing ([Glancy and others](https://davidglancy.github.io/ResearchPapers/GkknSegmentation.pdf)). Cordage, the dearest, makes 21.8% of new loans, up from 17.0%. A firm's or a private owner's guarantee is priced and never called: nobody but you pays one in a default. One failed construction loan can be larger than the lender's capital (Alden wrote off $701 million in one year in `city 21` and its construction rates passed 20% for four years; a local bank's property desk bears 27% of a loss, so it did not fail). Tidewater stays at the least a bank may hold, with a book of land loans and little else, and small builders who borrow on a lot and never build on it go bankrupt (24 in `town 3` when first measured; 18 in all four towns in this run, 12 of them in `city 21`). Competitors' and private owners' loans have no covenants. The four construction lenders still promise more than their capital covers (row 11). Holding them to it cut building by more than a third in two test cities, because the game has only those four and no way for a bank to share a large loan with others, as real banks do.

## Missed payments, default and foreclosure: one rulebook (2026-12-31)

The same functions for you, the firms and, where they borrow, the private owners.

| Step | The rule | Where |
|---|---|---|
| A payment is missed | It stays owed on the loan, and no money leaves the account. It is paid as soon as the money is there. After a notice only if you leave defaults to your firm (a firm: if it guaranteed the loan or the building is worth what it owes). A loan that is sold takes it along in its balance | `playerloans.rs miss_payment`, `rivaldebt.rs mark_payments` |
| Default interest | Four points over the loan's own rate, from the third missed payment or from the date an unpaid loan fell due. It is added to what clears the default, or paid monthly if you keep the loan current. What is unpaid when the default closes or the loan is extended goes on the balance. A failed loan test alone costs no default interest. Nothing else is charged: no 15% on the payment, no 1% of the balance | `playerloans.rs default_interest` |
| Stopping a sale | What was missed and the default interest ([RPAPL 1341](https://www.nysenate.gov/legislation/laws/RPA/1341)). A firm paid 8% of the loan | `auction.rs tick_bank_foreclosures`, `playerworkout.rs refresh_cure_amount` |
| The July sale | The firms bid. The lender bids what it is owed, or the building's worth if that is less. A bidder pays at least two thirds of its worth | `maturities.rs sold_for_debt` |
| The shortfall | The debt and the sale's cost, less the price or the building's worth, whichever is more ([RPAPL 1371](https://www.nysenate.gov/legislation/laws/RPA/1371)). Whoever guaranteed the loan owes it; a firm that lacks the cash puts it on its line of credit. Otherwise the lender loses it | `maturities.rs shortfall`, `rivaltests.rs recourse` |
| Handing it back | The same shortfall as a sale. It stops the default interest and marks your record less | `auction.rs sell_yours`, `maturities.rs deed_in_lieu` |
| A building sold for less than its loan | The bank lets the building go. Whoever guaranteed the loan owes the rest, after the costs of the sale | `rivaldebt.rs settle_sale`, `pay_shortfall` |
| A bank sells a loan | The bank takes its loss that day and is done with it ([SR 01-12](https://www.federalreserve.gov/boarddocs/srletters/2001/sr0112.htm)). The buyer is paid when the loan is repaid or the building sells. A loan that is paid on time goes to investors out of town, its lender still collecting for them | `paper.rs hold_paper`, `ledgerbook.rs tick_ledger` |
| The lender resells | It keeps what it is still out. The rest goes to a second lender, then to the old owner. What you paid on a guarantee is not collected twice | `insolvency.rs convey_foreclosed`, `portfolios.rs settle_reo_surplus` |

The four points are in loan agreements filed with the SEC (Barclays 2017, Bank of America 2018, MetLife 2016, JPMorgan 2021; links in
`playerloans.rs`). The portfolio loan pays the same default interest.

**What is still not real.** A lender's own income does not count the default interest or the late payments it collects later, and a loss
counts the unpaid interest with the loan. A loan you bought from a bank still ends on your own bid, with no other bidder. A private
owner's missed interest goes on its loan with no count of what would bring it current, and its building is sold at the lender's asking
price, not at an auction.

**How often loans fail** (four towns, 70 years each, before and after this change and the construction one). Loans late or in default:
0.20, 0.02, 0.15 and 0.28% in years 1 to 20, 21 to 40, 41 to 60 and 61 to 70 before, 0.13, 0.04, 0.04 and 0.08% after. The worst year
was 13.1% before and 2.0% after, each in one town. Written off: 0.004 to 0.04% of the
loans a year before, 0.001 to 0.01% after. Banks' real figures are 3.1% late on average, 0.6% in the best quarter
([Federal Reserve](https://www.federalreserve.gov/releases/chargeoff/delallnsa.htm)), and 0.45% a year written off
([Federal Reserve](https://www.federalreserve.gov/releases/chargeoff/chgallnsa.htm)). Firms and owners still borrow little for a bad year to
reach their lenders: new loans to private owners are 52 to 55% of value, up from 38 to 46% now that owners count expected growth as firms
do, and firms' are 50 to 52%.

## The portfolio loan is a loan like any other (2069 report)

It had its own rule book: every lender gave the same advance less a discount
for how alike the buildings were, tested value whether or not it does on a
building, let one be repaid free on any day, forgot a missed payment, and sold
the buildings three months after the default. It is now a mortgage secured by
several buildings, and its rules are the mortgage's, read by the same functions
(`poolquote.rs`, `facility.rs`).

| | A loan on one building | On several |
|---|---|---|
| Size | value, coverage and debt yield at that lender | the same limits on the buildings together |
| Rate | the lender's expected loss, matched to others' offers | the same; trouble at one building alone matters less (`shared_vol`) |
| Lease risk | cash held for tenants leaving soon | read on all the leases as one roll |
| Tests | the lender's own: a bank tests coverage and value, others less or nothing | the same |
| Passing a failed test | cash, then the credit line, never into a building worth less than it owes | the same |
| Repaying early | the loan's own penalty | the same, on a release too |
| A missed payment | stays owed, with the balance, until paid | the same |
| Default | three months late, six months' notice, 14 months to a sale | the same, and all the buildings go to it |
| At its date | a new loan at the best offer, or cash; a year's grace while interest is paid | the same |

What is its own: a building leaves for the greater of 115% of its share of the
loan by value and its share by income, so the one that earns the most cannot go
and leave the empty ones ([a loan agreement with both
tests](https://www.sec.gov/Archives/edgar/data/1526113/000152611317000017/gnlexhibit105-loanagreement.htm)).
The debt fund does not write one, since it lends on one building's plan.
A lender's appraisal is taken at the closing and once a year. A pool past its
date gets the year of grace and no extension, where a building's loan can be
extended twice, and a default file on it closes when what was missed is paid,
not after a year of on-time payments.

A loan signed before this keeps the tests it signed (`ltv_tested`) and owes no
penalty. Nothing is accelerated for a failed test alone: that starts the cash
sweep, as before. **Only the player can pool buildings.** Competitors borrow
building by building.
