# City → Markets: the read of the town (plan, 2026-12-08)

## The brief

The owner, across one conversation (2026-12-08):

- *"Digest the information in a wonderfully creative yet intuitive and
  practical way."*
- *"Merge stuff, like the build costs, and maybe others should be on the
  main page."*
- *"Easy to digest important information the player can use to make
  decisions and/or find interesting as their simulation progresses."*
- *"How do you make sure this doesn't look like AI slop? Is everything there
  an experienced CRE professional would want to know?"*
- *"Is there anything on there that doesn't need to be, or takes up space it
  doesn't warrant?"*

The page therefore has to do four things:

1. **Lead to decisions.** Each figure is there because it changes something
   the player does.
2. **Be about the player.** The town's market is read against the player's
   own buildings and loans.
3. **Get richer with time.** Year 30 should be a better read than year 3,
   because the town now has a history.
4. **Read like the professional documents.** These are the quarterly broker
   market reports (CBRE and Cushman's MarketBeat, JLL research), CoStar's
   market pages and Green Street's price index: dense, exact, quiet.

## Rules

**The house rules** (`UI_IMPROVEMENTS_PLAN.md`), unchanged:
- Classic UI.
- Engine figures only, no fake numbers.
- Numbers first, prose on hover.
- Things move on click or drag, never on hover.
- Red means act now; gold means watch.
- No sideways scroll at 1280 px.

**Not AI slop.** The look to avoid is a grid of rounded cards, each with a
big number, a sparkline and a coloured arrow; labels like "Insights" or
"Signals"; generated sentences restating the numbers; colour as decoration;
everything given equal weight. Instead:

- **The industry's words.** Net absorption, availability rate, direct
  vacancy, under construction, deliveries, starts, asking and effective
  rent, cap rate, spread, maturities. No invented names: the decision links
  are called "Act on this". Labels and hover text use the formal terms
  and abbreviations a broker's report uses (inventory, NER, TI, GSF,
  BSF, RSF, YOC, residual land value, risk premium, watch list,
  delinquent, lease expirations, in-place rent) and say only the
  definition: no "what builders can pay", "the town", "desks", "pencils",
  "a borrowed dollar earns more than it costs" (owner, 2026-12-08). Twelve-month totals read "last 12 mo", not TTM; "under construction" is spelled out, never UC, which a broker reads as under contract (owner, 2026-12-08).
- **Every figure carries its unit and period.** "8.16% · +40 bp Y/Y", never
  "8.16% ▲". Rates are given in basis points of change; square feet as
  1.2M sf; money as $1.4M.
- **One precision per kind of figure**, the same everywhere: rates to two
  decimals, vacancy to one, rents to whole dollars on Today and cents on a
  market's page.
- **No generated prose on the page.** The engine's own reasons (`rentWhy`,
  `capReadLine`, `whyReads`) stay as hover text.
- **Colour is data:**
  - one fixed colour per class (Office, Retail, Apartments, Industrial,
    Land), the same on every chart
  - teal for good, gold for watch, red for act now
  - no gradients, glows or emoji
- **Few charts, each making one point.** No sparkline on every figure;
  sparklines only where the direction is the point.
- **Footnotes, not tooltips, for definitions.** A one-line key under a table
  says what "availability" counts. Hover is for the why, not the what.
- **The deletion test** before each PR: every element on a screenshot must
  answer "what decision does this change, or what does it explain that
  nothing else does?" Anything that cannot answer comes out.

**Space:**

- **Today holds at most 48 figures, counted in the PR** (raised from 40 by the owner, 2026-12-08, for net effective rent and the pipeline column). To add a figure to
  Today, move one off it.
- **Every figure is shown in exactly one place.** Anywhere else it appears as
  a link to that place.
- **A chart earns its space by showing what a number cannot:** a direction, a
  shape, or a comparison. A chart whose lines sit on top of each other is cut.

## What the page is today

Measured at 1440×900, game year 4:

- **The parts.** Four views (Sectors · Rates · City · Record) and nine cards
  that switch what is drawn below them:
  - markets: Office, Retail, Apartments, Industrial, Land
  - an institution: Banks
  - people: Employers, Districts
  - a jump away: Industries
- **The front is 1.5 screens.** Most of it is four "stock vs leased" charts
  whose two lines overlap (1.2M standing, 1.18M leased).
- **A market card carries nine figures.** Yield on cost and cap rate sit a
  column apart, never compared.
- **A market's detail is 3.4–3.7 screens:** a 14-row grid, six charts, the
  developers, submarkets and the 15 largest tenants.
- **The Banks view is 3.2 screens:**
  - the player's own cash and treasury bills
  - nine lender cards
  - an appetite chart
  - a lender table
- **Build cost is shown three ways:**
  - $/sf on each card
  - a raw index (about 35–45) on Rates
  - "index 43" rebased to 100 on City, and "Construction cost: index 0.43"
    above it

  "Pay in town: index 0.37" has no base either.
- **"Vacancy" means two measures.** For office: 9.4% on the card
  (availability: vacant plus sublet), 5.4% "direct vacancy" in the detail,
  5.3% on City → Record → The street.
- **The Land index chart opens with a spike to 200**, the history's first
  stamp, not a market move.
- **Red marks a soft market or a thin yield on cost.** Neither is act-now.
- **Missing on Markets entirely:**
  - the sales market (trades are only on the Tape)
  - the town's loan maturities
  - tenants searching for space
  - the player's own position against each market

## The shape of the page

```
Markets:  Today · Office · Retail · Apartments · Industrial · Land · Money · Town
```

One row of sub-tabs replaces the views switch and the nine cards.
`useDeskView` remembers the last one. Anything on Today that names a market,
a rate or a place opens its tab on click.

## Today: one screen at 1440×900

A sketch. The figures are from the probe save or illustrative.

```
┌ MONEY ──────────────────────────────────────────────────────────────────────────────┐
│ Base rate 4.63% −40 bp Y/Y │ Lending 65–80% LTV · +2.4 pts │ Jobs 38.5k +1.5% Y/Y        │
├ THE MARKETS ────────────────────────────────────────────────────┬ THE CLOCK ─────────┤
│            Avail.         Asking    Cap          Land   Build  Spread You │ rents rising │
│ Office     9.4% ▕──•─▏    $21 +3%   8.16% ▕─•▏   $38    $150   +0.4   ●   │ ●Apt  ●Ret   │
│ Retail    10.9% ▕─•──▏    $14 +7%   8.06%        $31    $145   −0.9       │ ────┼── avail│
│ Apartments 5.5% ▕•───▏    $11 +6%   7.68%        $22    $121   −3.1   ●   │     │ ●Off   │
│ Industrial 17.0% ▕───•▏    $4 −1%   8.44%         $9     $59   −3.4       │ falling ●Ind │
│ (rents $/sf/yr on each class's lease basis · land $/buildable sf · build $/sf)      │
│ Sales 12 mo: 41 trades · $186M · median $97/sf +4% · 7% distressed            │
├ AHEAD: 3 YEARS ─────────────────────────────┬ SINCE YOU LAST LOOKED (Mar 2001) ┤
│ new supply by year and class (bars)         │ Office cap +40 bp                 │
│ your leases ending, same years (ticks)      │ Industrial avail. +3.1 pts        │
│                                             │ Retail asking +7%                 │
├ ACT ON THIS ────────────────────────────────┴───────────────────────────────────┤
│ Office: building pays +1.2 pts → 7 lots pencil (Land)                          │
│ Debt adds to returns in Office, Retail → buy with a loan (Market)              │
│ 2004: 180k sf of office delivers as 3 of your leases end → renewals (Leasing)  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Money: three figures

Base rate, lending terms and jobs. Each is a figure with its 12-month change,
and a click opens its tab (Money or Town) at that chart. Wages move to Town.

Build cost and land are **not** in the strip. They sit in the markets table,
per class, on the same row as that class's rent (owner, 2026-12-08: *"land
prices need to be on the same page as rents for each class, along with
construction prices"*). A town-wide build-cost index means nothing next to a
$21 office rent. Office land at $38 per buildable square foot and a $150/sf
office build cost do.

- **Lending terms** are what the lenders quote today: the range of loan to
  value on offer and the typical spread over base, from the lenders' own
  quotes (`lenders.ts`, the quotes `buyQuote` reads). This is the figure the
  old "Credit window" index stood for, in units a borrower reads.

### The markets table: levels, and you

One row per class; Land has its own tab.

| Column | What it is (engine) |
|---|---|
| **Avail.** | availability rate (`availability`), with a range bar: the town's own lowest-to-highest since founding (`hist.avail`), a tick at today. Hover: "lowest since 2019", and direct vacancy. |
| **Asking** | asking rent on its lease basis (`rentIdx`, `LEASE_BASIS`) and its real change Y/Y (`realRentYoy`). Hover: effective rent, the landlord's net, rent by grade. |
| **Cap** | cap rate (`cap`) with its range bar (`hist.cap`). Hover: `capReadLine` (trades, buyers' debt, bid-ask). |
| **Land** | what land costs, $ per buildable sf, where this class can be built: the median over the town's vacant lots that admit the class of each lot's reconciled land price (`value.ts` `landPsfNow`: comparable land sales by district, reconciled with the builders' residual), on the lot's zoned envelope. Its Y/Y change and the number of lots it is read on show on hover. Not the builder's residual alone: that is rent minus cost by definition, so a spread read on it would always come out at the builder's margin. |
| **Build** | hard plus soft construction cost, $/sf of building, for this class today (the build cost by class the cards show now, from the engine's construction quotes), with its Y/Y change on hover. This replaces the town-wide build-cost index. |
| **Spread** | the development spread, in points: yield on cost minus cap rate, with **land in the cost**. Yield on cost = the class's landlord's net × occupancy ÷ (build $/sf + land $/buildable sf). The cards today leave land out ("excluding land"), which overstates every spread; this column fixes it. Positive reads in teal: a new building is worth more than it costs. Negative is a plain figure, never red. Hover shows the stack: value $/sf (net × occupancy ÷ cap) against cost $/sf (land + build), and what the buildings under construction actually started at. |
| **You** | a dot in the class colour where the player owns that class. Hover: your sf, your vacancy against the market, your in-place rent against the market (the Portfolio's own `inPlace` and market-rent reads). |

Under the table, one line on **sales over 12 months**:
- trades and dollar volume
- median $/sf and its change
- share distressed

All of it comes from the comps tape (`comps.ts`). Caution: the tape keeps at
most 240 prints (`MAX_COMPS`). The line counts from the tape only if 12
months fit inside it; otherwise it needs a monthly running total. Check this
before building, so the figure can never be the cap.

### The clock: direction, not levels

The property clock the industry publishes (JLL's Property Clock): recovery,
expansion, oversupply, recession.

- **Axes.** x is the 12-month change in availability
  (`marketBalance().availCh`); y is the 12-month real change in asking rent
  (`realRentYoy`). Both are 12-month changes, so the dots do not jitter month
  to month.
- **Dots.** One per class, in the class colour. The quadrants carry the
  engine's own state words (`marketBalance().state`, `sectorPhase`).
- **Click a dot.** That market's trail is drawn: its last 36 months, with the
  black swans and rate turns of those months marked (the same marks as the
  net-worth chart). A second click opens the market's tab. With no click,
  there are no trails. Hover only shows the figures.
- **Size.** About 260×200 px. It is a glance, not a centrepiece.

### Ahead: the next three years

*Superseded (owner, 2026-12-08): "just the pipeline as a % of what is being
built is fine enough." The chart is not built. Today's table carries a
Pipeline column instead: space under construction as a % of the class's
standing stock, with the feet and the next 12 months' deliveries on hover.
The original sketch is kept below for the record.*

One small chart:
- **Bars:** new space due by year and class (the pipeline by delivery year,
  as each market's page already draws it).
- **Ticks:** the player's own lease expiries in the same years and classes
  (the holdings' rent rolls).

This is the lease-up risk on the buildings the player owns, and nothing else
on the page shows it. The detailed three-year availability projection stays
on each market's page.

### Since you last looked: at most 5 lines

The largest moves since the player last opened Markets. That month is a
per-save convenience kept in browser storage; without it, the window is 12
months.

- **Ranked by size against each figure's own history**, so a 40 bp cap move
  and a 3-point vacancy move compete fairly. The ranking is a standardised
  change, not a threshold.
- **Candidate figures:**
  - each class's availability, asking rent and cap rate
  - the base rate
  - jobs
  - new developers entering a class
- **Each line is a link.** When nothing moved much, the box says so in one
  line.

### Act on this: links from the market to the page where you act

Each line appears only when its condition holds. Each condition switches at
a natural zero, not a tuned threshold.

| When | Says | Opens |
|---|---|---|
| Spread > 0 in a class | "Office: building pays +0.4 pts · 7 lots pencil" (lot count from `landPencils`) | Land, filtered to lots that pencil |
| Cap > the buyers' loan rate | "Debt adds to returns in Office" (positive leverage: cap against the rate on `buyQuote`) | Market › For sale, "With a loan" |
| New space delivers in a year a player's lease ends, same class | "2004: 180k sf of office delivers as 3 of your leases end" | Leasing, renewals for those buildings |
| A player's in-place rent is under market by more than the cost of the vacancy a turn would take (`inPlace`, market rent, the class's months to let) | "Your office: rents 8% under market at 4 renewals" | Leasing, renewals |

At most 4 lines, largest first. Never red: these are opportunities and
risks to watch, and the docket already carries what is due.

### The figure count

| Section | Figures |
|---|---|
| Money | 3 |
| Markets table (4 classes × Avail., Asking, Net eff., Cap, Land, Build, Spread, Pipeline) | 32 |
| Sales | 4 |
| Since you last looked | ≤5 |
| Act on this | ≤4 |
| **Total** | **≤48** |

The budget rose from 32 to 40 for land and build cost by class, and to 48 (owner, 2026-12-08) for net effective rent beside asking and the pipeline column that replaced the Ahead chart. Build cost
left the money strip to make room.

The clock and the three-year look-ahead are charts, not figures. The You
dots carry their figures on hover.

## A market's tab: at most 2 screens

The same order a broker's report uses. Each head is a figure row and at
most one chart.

**Owner, 2026-12-08:** leasing first, then development, in one head; supply
and demand in one head; no land price or residual land value on a market's
tab (they are on Markets › Land; land still enters the spread).

| Head | Figures | Chart |
|---|---|---|
| **Leasing and development** | asking · effective · net effective · TI (`marketTiPsfYr`) · rent by grade · development cost $/GSF · stabilized value $/GSF · development spread (land in the cost) · pipeline YOC | asking and effective rent; under the figures, asking rent against construction cost, both indexed to 100 |
| **Supply and demand** | inventory · occupied · availability · net absorption 12m · deliveries 12m · under construction · scheduled deliveries · months of supply · tenants in market · Industries link | inventory against occupied inventory, sf (owner, 2026-12-08, in place of the availability line); net absorption against deliveries, by year |
| **Sales** | trades · volume · median $/sf · cap rate · spread to base · buyers and sellers by kind (comps) | cap rate against the base rate, two lines on one % axis |
| **Debt** | the lenders' terms for this class (their LTV adjustment by class) · this class's loans maturing by year · delinquency on them (`loanbook.ts`) | none: one row of figures |
| **You** | your sf · your availability · your rent against market · your leases ending by year | none: the figures link to Portfolio |

- **Vacancy, named once.** "Availability" (vacant plus sublet) is the
  headline everywhere. "Direct vacancy" is the dashed line on the Supply
  chart and a column where a table needs it. City → Record → The street
  changes its header to "Direct vacancy". One word, one meaning.
- **The cap rate as a stack.** Base rate + spread = cap rate, with the
  buyers' loan rate marked: two segments and a tick, from `capReadLine`, in
  place of the sentence "8.16% = base 4.63% + 3.53 pts".
- **Places and people, under a fold:**
  - **Districts:** a map of the town, each neighbourhood shaded by its
    availability against the town (teal tighter, grey level, gold looser),
    drawn by the Market tab's mini-map canvas, scaled up. Hover shows the
    figures; click shows the district's row. The map replaces the
    submarket table.
  - **The 5 largest tenants**, with "all n →".
  - **The developers**, linked to Players.
- **Cut:**
  - the "by building score" table
  - the cumulative absorption chart
  - the separate concessions chart

## Land

- **Figures:**
  - land price change, 12 months, from the land index
  - land trades over 12 months and their median $/sf (`tickLandComps`)
  - lots that pencil, per class (`landPencils`), each linked to Market › Land
    filtered
  - rezonings over 5 years
- **One chart:** land price since founding. Its first stamp is dropped, and
  the chart note says the series starts at month 1.

## Money

- **Base rate**, with the long-run rate dashed (the Rates chart, as it is).
- **Cap rates against the base rate:** the four classes' caps and the base
  rate on one % axis, so the spread is visible.
- **Lending now:** one table, one row per lender, with each lender's latest
  quote:
  - kind
  - term
  - loan to value
  - rate
  - stability
  - your relationship

  This replaces the nine lender cards; the cards' figures are the same.
- **The maturity wall:** the town's loans maturing by year, by kind of
  borrower (yours, firms, private owners), from `loanbook.ts`. This is where
  the next refinancing crunch shows before it happens.
- **Distress:** delinquency and bank-owned sales over 12 months.
- **The lender book** (the current table and appetite chart) under a fold,
  linked to Capital for the full financials.
- **Moved to Capital:** the player's own cash, treasury bills and operating
  account. They are not market facts.

## Town

The demand behind every market, and the city government:

- **Six rows:**
  - jobs, Y/Y
  - unemployment
  - region population
  - average pay $/yr, real Y/Y
  - cost of living against national
  - City Hall's property tax rate, and assessment roll change

  The 17-row "City today" and its repeats (nominal and real wage, three pay
  comparisons, mean and median income) shrink to these.
- **Charts:** jobs, and unemployment. Real output, price level and region
  population go under a fold.
- **Moved to the Apartments tab:** the mainland housing and household tables
  (rental homes, going rent, rent share of pay). They are apartment demand.
- **Unchanged, under a fold:** the central bank and City Hall (budget, debt,
  policy, the record). The "Model" footnote moves here too.
- **Bare indices go:**
  - "Pay in town: index 0.37" becomes average pay $/yr.
  - "Construction cost: index 0.43" becomes the build cost change, which
    lives once, in Money's build-cost figure and chart.

## What a professional expects: the engine audit

Checked against the engine on 2026-12-08. "Not modelled" items are left off
the page and recorded here as missing realism; they are never faked.

| Item | Engine | Where it goes |
|---|---|---|
| Inventory, availability, direct vacancy | modelled (`econ.stock`, `availability`, `hist.vac`) | market tab · Today |
| Net absorption, deliveries, under construction | modelled (`hist.abs`, `hist.comp`, `econ.pipeline`) | market tab |
| Construction starts | modelled: summed monthly (`supply.ts`, `market.ts`). A history series needs checking. | market tab |
| Asking, effective rent, concessions | modelled (`rentIdx`, `effRentIdx`) | Today · market tab |
| TI allowances | modelled (`marketTiPsfYr`) | market tab, Leasing |
| Rent by grade | modelled | market tab, Leasing |
| Tenants searching for space | modelled (`econ.seekers`) | market tab, Demand |
| Renewals against new lettings, average term | new lettings recorded (`letRecord.ts`); renewals and terms are on the rent rolls. Check before building. | market tab, Leasing |
| Cap rate, spread to base, bid-ask | modelled (`cap`, `capReadLine`) | Today · market tab · Money |
| Cap rate by grade | **not modelled**: one cap per class | left off |
| Sales trades, volume, $/sf, distressed, off-market | modelled (`comps.ts`). Caution: 240-print cap. | Today · market tab, Sales |
| Buyers and sellers by kind | named on each comp; kind via the owner register. Check. | market tab, Sales |
| Lending terms quoted today | modelled (`lenders.ts`, `buyQuote`) | Today · Money |
| Town-wide loan maturities | modelled: every named loan (`loanbook.ts`) | Money · market tab, Debt |
| Delinquency, bank-owned sales | modelled (`streetLoans.ts`, `loanbook.ts`, receiver sales on the tape) | Money |
| Yield on cost, build cost $/sf | modelled (build cost by class). The cards' yield on cost leaves land out. | Today, Build and Spread |
| Land price per buildable sf, by class | modelled per lot (`landPsfNow`: district comps reconciled with the residual); summarised per class over vacant lots that admit it. Check the units (envelope sf) and the cost of the read before building. | Today, Land · market tab, Development |
| Jobs by trade, office-using jobs | modelled (`industries.ts`, `tenantBooks.ts`) | Industries tab, linked from Demand |
| Property tax rate, assessment roll | modelled (`citygov.ts`, `hist.assessRoll`) | Town |
| Operating cost $/sf by class | modelled (`classExpensePsf`) | market tab, Leasing (hover) |

## Cut list

| Cut | Why |
|---|---|
| Four "stock vs leased" charts | lines overlap; availability says it |
| The "City" pseudo-card | a tall box holding three numbers |
| Employers, Districts, Industries cards | one or two low-value figures; Industries is its own tab |
| Cumulative absorption chart | repeats the yearly bars |
| Concessions chart | the gap on the rent chart |
| "By building score" table | niche; the grade rents carry it |
| 15 largest tenants | 5, with "all n →" |
| Nine lender cards | one table with the same figures |
| Cash and treasury on Banks | the player's own money, on Capital |
| 17-row "City today" | 6 rows |
| Build cost as raw index and as rebased index | build $/sf per class on the markets table; one chart of its change on Money |
| Submarket table | the districts map |
| Five of the nine figures on each market card | on hover and on the market's tab |

## Fixes found on the way

- **Yield on cost without land.** The cards' "yield on cost · typical"
  divides by build cost only. Every spread read off it is too high. The
  Spread column puts land in the cost.
- **Land index opening spike.** Drop the series' first stamp.
- **Two vacancies called "Vacancy".** Availability, and direct vacancy, by
  name.
- **Red where nothing needs acting on.** Plain, or gold where the player owns
  that class and the trend runs against them.
- **"Record" clash.** The views switch's "Record" could be confused with the
  desk's Record tab. It goes with the views switch, and City Hall's record
  moves under Town.

## The two checks before M1 (2026-12-08)

Measured on seed 7777 (`test/city.mjs` city 0) at months 37 and 241.

- **Land is per sf of lot, not per buildable sf.** `landPsfNow` and
  `landRead().psf` are $ per sf of LOT. On the zoned envelope
  (`farMaxFor × envelopeRealisation`) land reads $2.50–5.70 per buildable
  sf, because the schemes that win build far below the envelope (median
  usable FAR 0.7–0.9 against envelopes of 2 and more). A spread struck on
  that would leave land almost out of the cost again. So Today divides
  each lot's price by the floor area **that class's own best scheme** reaches
  on it (`ResidualScheme.all[].scheme.usable`) and takes the median over the
  lots where the class has a scheme. Year 3: retail $37 (19 lots),
  apartments $19 (180), office $18 (8), industrial $21 (28). Year 20:
  apartments $37 (271), industrial $35 (196), office $96 (1), retail $61 (2).
  The lot count is on hover; where no lot carries a scheme the cell reads "—".
- **Reading every vacant lot is fast enough.** 402 lots: 44 ms cold the
  first time in a month, 3 ms warm (landRead's memo). Year 20, 343 lots:
  22 ms cold. A month's tick is 1.1–2.2 s. Cached per game state.
- **The sales tape.** About 80 building and land prints a year on this
  city, so 12 months fit in the 240 prints today, but a bigger town would
  not. The engine now keeps `salesTape`: every building that closed in the
  last 24 months, by age, never by count (`comps.ts salesYear`).

## PRs, in order

Today comes first, because the decisions are worth more than the navigation.
Each PR is small and checked in a real browser in light and dark at 1440 and
1280 px, with the figure count and the deletion test in its description.

1. **M1 · Today: the markets table, Money and sales.** The table with
   Avail., Asking, Cap, Land, Build, Spread and You (land in the cost); the
   money strip; the sales line. Build cost is shown once, per class. The Today sub-tab is added beside the old views until
   M5.
2. **M2 · Today: the clock and the pipeline.** The clock with trails on click;
   pipeline as % of stock in the table (Ahead chart dropped, owner 2026-12-08).
3. **M3 · Today: Since you last looked, and Act on this.** As built
   (2026-12-08): a move is listed when it is at least one standard deviation
   of that figure's own moves over windows of the same length (the natural
   unit of "unusual"; the box says when nothing is). "New developers
   entering a class" is not a candidate yet. The positive-leverage line is one
   line naming every class where cap > the median quoted rate. The
   lots-pencil line opens the Land desk; the Market tape has no pencils-only
   filter outside the player's buy box, which a link should not change.
4. **M4 · A market's tab.** Supply, Demand, Leasing, Sales, Debt, You; one
   vacancy word; the cap-rate stack; the cuts.
5. **M5 · The sub-tabs.** Today · markets · Land · Money · Town replace the
   views switch and the nine cards; Banks becomes Money; cash moves to
   Capital. As built (2026-12-08): the cash box is on Capital › Debt;
   Employers, Districts and City Hall's record sit under folds on Town until
   M7/M8; the four stock-vs-leased charts are cut.
6. **M6 · Money.** The lending table, the maturity wall, distress, caps
   against base. As built (2026-12-08): BookLoan carries `maturityM`; one chart
   holds base rate, long-run rate and the four caps, and a click on a legend
   entry hides that line (owner, 2026-12-08); the lender cards are replaced
   by the table; lender financials, the credit window and construction cost
   sit under a fold.
7. **M7 · Places.** The districts map. As built (2026-12-08): on each
   market's tab, in the fold, in place of the submarket table. With four
   districts and one of them holding most of the town, a district map was one
   tone, so it shades each block (space.ts `submarkets(…, "block")`) by direct
   vacancy against the town's (summed from the same legs: like for like; the
   old table set district vacancy against town availability). Hover or click
   a block for inventory, direct vacancy, average rent, demand score, vacant
   lots.
8. **M8 · Town and Land.** Six rows, real units, the chart fixes, the
   housing tables to Apartments. As built (2026-12-08): Town shows six
   figures (jobs, unemployment, region population, average pay $/yr with real
   Y/Y, cost of living vs. national, property tax rate with the assessment
   roll's Y/Y: City Hall's yearly record now keeps the roll's total,
   `gov.hist[].roll`), the jobs and unemployment charts, and folds for real
   wage, real output, price level and population; employers; districts and
   civic works; central bank and City Hall. The 17-row "City today" is gone.
   Land shows land price 12 mo, land trades (last 12 mo) and median $/sf of lot (the
   sales tape now records lots, k "land"; salesYear with no class still reads
   buildings only), rezonings (5 yr), vacant lots, a lots-that-pencil table
   per class linked to the land listings, and one chart (nominal and real)
   from month 1. The mainland housing tables are a fold on Apartments.

## Done when

- **Rent, land and build on one row.** Every class shows rent, land
  ($/buildable sf) and build cost ($/sf) on the same row of Today, and the
  spread is computed from exactly those figures.
- **Today fits one screen** at 1440×900, holds at most 48 figures (counted in
  the PR), and has no sideways scroll at 1280.
- **A market's tab is at most 2 screens** (today 3.4–3.7). Money is at most
  2 (today 3.2).
- **One place per figure.** Every figure appears in one place; elsewhere it
  is a link.
- **Units and periods.** No index without a unit and a base, and every
  change says its period.
- **One vacancy word.** "Vacancy" on its own appears nowhere.
- **Traceable to the engine.** Every figure on Today names its engine
  function in the file header; every Act-on-this line switches at a natural
  zero.
- **The sales line cannot read the tape's cap.** It is checked against a run
  with more than 240 trades a year.
- **Click, never hover.** Clicks open; hover only highlights.
- **Speed.** Switching sub-tabs runs in under 16 ms of script (production
  build), and `tools/start-probe.mjs` is no slower.
- **The interest test.** The same save is screenshotted at year 3 and year
  30. The year-30 Today must show more context (range bars, clock marks,
  since-you-looked), not the same page with bigger numbers.
