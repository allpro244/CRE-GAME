# City → Markets: one read of the town (plan, 2026-12-08)

The owner's brief: *"digest the information in a wonderfully creative yet
intuitive and practical way"*, and *"merge stuff, like the build costs, and
maybe others should be on the main page."* The house rules from
`UI_IMPROVEMENTS_PLAN.md` all hold:
- Classic UI.
- Engine figures only, no fake numbers.
- Numbers first, prose on hover.
- Things move on click or drag, never on hover.
- Red means act now; gold means watch.
- No sideways scroll at 1280 px.

## What a player meets today

Measured at 1440×900, game year 4:

- **Four sub-views** (Sectors · Rates · City · Record) plus nine cards that
  switch what is drawn below them. Some cards are markets (Office, Retail,
  Apartments, Industrial, Land). Some are institutions (Banks). Some are
  people (Employers, Districts). One leaves the page (Industries).
- **The front (Sectors / City card) is 1.5 screens.** Most of it is four
  full-width "stock vs leased" charts whose two lines sit on top of each
  other: 1.2M standing against 1.18M leased is a flat band, so the chart
  says nothing the vacancy figure doesn't.
- **Each market card carries nine figures:**
  - vacancy
  - asking rent
  - effective rent
  - cap rate
  - build cost
  - yield on cost
  - pipeline
  - rent by grade
  - phase

  The one comparison a developer needs, yield on cost against the cap rate
  ("does building pay?"), is printed as two numbers a column apart and
  never compared.
- **A class's detail is 3.4–3.7 screens:**
  - a 14-row stat grid
  - six charts
  - the developers
  - submarkets
  - the 15 largest tenants
- **Build cost appears three ways in three places:**
  - $/sf on each card
  - "Build costs" on Rates, a raw index around 35–45
  - "Construction costs · index 43" on City, rebased to 100

  City also says "Construction cost: index 0.43" and "Pay in town: index
  0.37". An index with no unit and no base tells the player nothing.
- **Two different vacancies are both called "Vacancy".** For office, the
  card shows 9.4% (availability: vacant plus sublet), the detail shows
  "Direct vacancy 5.4%", and City → Record → The street shows 5.3%.
- **The Land index chart opens with a spike to 200** that falls to 100 in its
  first month. This is the first history point, not a market move.
- **Red is used for "soft market"** (industrial vacancy 17%, a yield on cost
  under 6%). Neither is something to act on now; they are things to watch.
- **The rates live a click away** from the cap rates they drive. Cap rate,
  base rate and the spread between them are the one chain every price on this
  page hangs off, and they sit on two different views.

## The idea: a weather report, then the depth

The page answers three questions in this order, each one a click deeper:

1. **What is the weather?** Money, demand and the four markets, on one
   screen. You can read it in ten seconds.
2. **Where is each market in its cycle, and does building pay?** The market
   clock and the build spread, which are the two creative pieces.
3. **Why?** Each market's supply, demand and price, then its places and
   people. This is the depth that is already here, reorganised and halved.

### 1. The front page, "Today", fits one screen at 1440×900

A sketch. The figures are from the probe save or illustrative, not targets.

```
┌ MONEY ──────────────────────────────────────────────────────────────────┐
│ Base rate 4.63% ▾0.4 · Credit window 104% open · Build cost +12%/yr ▲   │
│ Land +14.9%/yr · Jobs 38.5k +1.5% · Wages +3.5% real                   │
│ (each a figure + 3-yr spark; click opens its chart below, in place)     │
├ THE MARKET CLOCK ───────────────┬ THE FOUR MARKETS ────────────────────┤
│                                 │        Vac   Rent    Cap   Build     │
│   rising rents                  │ Office 9.4%  $21 ▲  8.16%  pays +1.2 │
│      ● Apts   ● Retail          │ Retail 10.9% $14 ▲  8.06%  −0.1      │
│  ─────────────┼───────────── vac│ Apts   5.5%  $11 ▲  7.68%  −2.8      │
│               │   ● Office      │ Indus 17.0%  $4  ▼  8.44%  −3.2      │
│   falling     │       ● Indus   │ (row click opens the market)         │
└─────────────────────────────────┴──────────────────────────────────────┘
```

- **The money strip merges the scattered pieces onto the front**, as the
  owner asked:
  - base rate (from Rates)
  - credit window (from Rates)
  - build cost (from Rates, City and the cards)
  - land (from its card)
  - jobs and wages (from the City card and City view)

  Each is one figure in real units, with its 12-month change and a
  sparkline. An index is never shown bare:
  - Build cost reads as a % change, with the $/sf by class on hover.
  - Wages read as a % change in real terms.

  Clicking a figure opens its full chart under the strip, and clicking again
  closes it. That is how Rates stops being a separate view.
- **The market clock** is the creative piece. It is the industry's own
  picture of the property cycle (recovery → expansion → hypersupply →
  recession), drawn from engine figures only:
  - x is the change in availability over 12 months (`marketBalance().availCh`).
  - y is the real rent change over 12 months (`realRentYoy`).
  - Each class is a dot in its own colour, with a faint trail of its last 12
    months (`hist.avail`, `hist.rent`), so you can see which way it is
    turning.
  - The quadrants carry the engine's own words (`marketBalance().state`,
    `sectorPhase`), not invented ones.
  - Clicking a dot opens that market, and hover only shows its figures. The
    whole town's cycle fits in one glance.
- **The four markets shrink to a table of four columns.** Vacancy, rent with
  its direction, cap rate, and **Build**:
  - Build is yield on cost minus cap rate, in points.
  - Positive means a new building is worth more than it costs, and the cell
    reads "pays +1.2" in teal.
  - Negative is a plain figure, never red: nothing to act on.
  - It is the single most practical number on the page for a developer, and
    both its halves are already engine figures (the card's yield-on-cost
    figure, and the cap rate).
  - The other five card figures (effective rent, build cost $/sf, pipeline,
    rent by grade, phase) move onto the row's hover and into the market's
    own page.
- **The four flat "stock vs leased" charts leave the front.** The vacancy
  chart inside each market carries the same fact in a readable form.

### 2. One market's page: supply, demand, price, at most 2 screens

The class detail is reorganised under three heads, each a figure row and one
chart. The grid, the six charts and the tables are kept but placed where they
answer something:

| Head | Figures (all already on the page) | One chart |
|---|---|---|
| **Supply** | stock · under construction · completions 12m · months of supply | pipeline by delivery year, with completions |
| **Demand** | net absorption 12m · occupied · the trades that fill it (link to Industries) | absorption vs completions |
| **Price** | asking · effective · concessions · cap · cap − base rate · build spread | rent and cap together (two panels, one x-axis; never two y-scales on one chart) |

- **Vacancy is named once, both ways.** "Available" (vacant plus sublet) is
  the headline. "Direct vacancy" is the dashed line on the same chart, as
  now. City → Record → The street says "Direct vacancy" in its header. One
  word, one meaning, everywhere.
- **The cap-rate chain is drawn as a stack** on the Price row: base rate +
  spread = cap rate, from `capReadLine`. "Cap vs base rate" is now a sentence
  in the grid; it becomes a bar of two segments with the buyers' loan rate
  marked.
- **The places and the people** (submarkets, the developers, the 15 largest
  tenants) sit under a fold. Each table shows 5 rows with "all n →". The
  developers are linked to Players; tenants and submarkets stay as they
  are.

### 3. The town: a map you can read

- **Districts become a map, not a table.** The Market tab's mini-map canvas
  is reused, scaled up. Each neighbourhood is shaded by its vacancy against
  the town for the chosen class, a diverging scale from tighter (teal)
  through grey to looser (gold). Hover shows the figures and click opens the
  submarket row. The numbers are the submarket table's own (vacancy, vs
  city, demand, rent).
- **"City" (the economy view) becomes "Town"**, with demand drivers first:
  - jobs, population and wages, in real units with their changes
  - then the six economy charts (unchanged, with the build-cost chart
    removed because it now sits in the money strip)
  - then the City today / Mainland / Households tables, under a fold
  - then the central bank and City Hall, as now

  Bare indices go: "Pay in town: index 0.37" reads as average pay
  ($/yr), "Construction cost: index 0.43" as the build-cost change.
- **Banks become a section of Money**, not a market card. The lender
  comparison and the lender book are already there; they move under the
  money strip's "Credit window" figure, which is the question they answer.
- **The cards row disappears:**
  - The four markets and Land are rows of the markets table (Land's row:
    land index change, lots, the builders' residual).
  - Banks, Employers and Districts become sections.
  - Industries is already its own City tab, so its card (which only jumped
    there) goes.

### The new shape of the page

```
Markets:  Today · Office · Retail · Apartments · Industrial · Land · Money · Town
```

The sub-tab strip replaces both the old views switch and the nine cards. A
market row, a clock dot, or a figure in the money strip opens the matching
sub-tab. `useDeskView` remembers the last one, as it does now.

## Fixes found on the way (each a line in a PR above)

- The Land index chart's first point (a spike to 200) is the history's
  opening stamp, not a market move. Start the series at the first month
  after it, and say so in the chart note.
- The Rates "Build costs" chart (raw index) and City's "Construction costs"
  (rebased to 100) become one chart: % change since the start of the
  window, build costs against the price level.
- "Vacancy" means two things (above).
- Red on a soft market or a thin yield on cost becomes plain. Gold is used
  only where the player holds that class and the trend runs against them.
- Clicking "Record" in the views switch could land on the desk's Record tab
  (the probe did). With the views switch gone, the City Hall record moves
  under Town and the clash ends.

## PRs, in order (each small, each checked in a real browser, light and dark)

1. **M1 · Money strip.** Base rate, credit window, build cost, land, jobs and
   wages on the front, each figure opening its chart in place. Rates folds
   in. Build cost is shown once.
2. **M2 · Four markets table + build spread.** The cards become a table of
   four figures plus Build (yield on cost − cap). The other figures go to
   the row's hover. The stock-vs-leased charts leave the front.
3. **M3 · The market clock.** An SVG drawn from `availCh` and `realRentYoy`,
   with 12-month trails, the engine's own state words, click to open.
4. **M4 · One market's page.** Supply / Demand / Price, the cap-rate stack,
   one name per vacancy, the places-and-people fold.
5. **M5 · Sub-tabs.** Today · markets · Land · Money · Town replace the views
   switch and the nine cards. Banks move under Money. The Industries card
   goes.
6. **M6 · Districts map.** The mini-map, shaded by vacancy against the town.
7. **M7 · Town.** Demand drivers first, real units instead of indices, the
   build-cost and land-index chart fixes, tables under a fold.

## Done when

- **Today fits one screen** at 1440×900, with no sideways scroll at 1280.
- **A market's page is at most 2 screens** (today 3.4–3.7).
- **Units, not indices.** No figure on the page is an index without a unit
  and a base.
- **One place each.** Build cost has one chart and one figure on the page.
- **One vacancy word.** "Vacancy" has one meaning on every page that shows
  it.
- **Traceable figures.** Every figure on Today traces to an engine function,
  named in the file header.
- **Click, never hover.** The clock's dots, the table's rows and the strip's
  figures open things on click; hover only highlights.
- **Fast enough to open.** `tools/start-probe.mjs` is no slower, and
  switching sub-tabs draws in under 16 ms of script (production build).
