# Playtest 3 of 3: the player's seat (2026-12-12)

This report covers the browser game played as a new player and as an expert.
It reports findings and proposes changes. It does not fix anything. Each
finding gives:

- **where** it is (the screen and the component file);
- **what the player sees** (a screenshot);
- **why** it confuses or misleads;
- **what the engine says** is true;
- **the change** proposed;
- **the size**: S is under a day, M is one or two PRs, L is more.

Findings are grouped as bugs, misleading numbers, missing information,
feedback and speed, and polish. Within each group they are ranked by how
much they change a player's decisions. The top 5 are at the end.

## How it was played

- **Build.** `main` at 7076629 (`HEAD..origin/main` = 0). Dev server
  (`pnpm dev`), Chromium through Playwright, 1440×900. Classic interface.
- **Session 1, the new player.** A standard game on "Somewhere else", City
  size, $2.5M, seed 1998911226, played by hand from the setup screen. I
  bought 41 Beaver St (74% flats, 26% shop) at its ask with the default
  loan. I let the shop and bought a lot (481 Vesey St). I opened the build
  studio. The game ran to April 2001 (Year 2).
- **Sessions 2–5, the expert.** A second game, aged by `test/conserve-bot.mjs`
  (it buys, leases, borrows and builds), plus a buyer capped at about 10
  deeds. The buyer had cash topped up so that it kept buying. I played and
  measured that book by hand at Year 3 (8 deeds), Year 10 (9 deeds) and
  Year 25 (21 deeds). The top-ups change cash, so no finding below rests on
  this game's cash level.
- **Screenshots.** Images named `n*` and `e*` are 2× captures. Images named
  `live-*` were captured at 1× during the first session and the Year-3
  expert session. The numbers quoted in the text come from those 1× images.
  The game cannot be replayed exactly: the setup seed reproduces the street
  plan, but the market (listings, rents) differs on every start (finding
  P9). So the 2× `n*` shots come from a fresh game on the same island, at
  the same steps (buy a let flats building at ask, close, advance one
  month). They show the same faults with different addresses and figures.
- **Containers.** This container has 4 CPUs and draws WebGL in software
  (SwiftShader). Every timing in §5 is high in absolute terms. The ratios
  between them are the result to read.

Screenshots are in `ui-revamp/shots/playtest-ui/`.

---

## 1. Bugs

### B1. The appraisal of record is re-struck one month after purchase, which breaks the file's own rule

- **Where.** The Value card on the property file
  (`panels/file/PropertyFile.tsx` `VitalsRaw`). Net worth in the top bar.
- **What the player sees.** 41 Beaver St, bought in January 2000 for
  $1.26M (closing included). In January the card reads "$1.26M · +0% on
  cost". In February it reads **$1.71M, +36% on cost, equity $768K,
  return so far 2.25×**, and net worth rises by $428K. Over the same month
  the only shop tenant left and NOI fell from $142K to $95K
  (`live-s10-closed`, `live-s13-feb`). The 2× replay shows the same
  pattern: 491 Federal St reads "$1.01M · +5% on $963K cost" one month
  after closing (`n6-owned-jan` → `n8-owned-feb`).
- **Why it misleads.** The card's tooltip says a deed bought this year is
  "carried at what it cost, closing included, until January's appraisal".
  A player reads +36% as a gain they made. In fact a tenant walked out.
- **What the engine says.** `holding.yrApprY = 0` and
  `yrApprV = 1,712,527` were set on the February tick.
  `ownedHoldingValue` returns $1.71M. The year-0 appraisal is struck after
  the purchase month, so the cost basis is never "carried until January".
  The size of the jump comes from the value bridge. In January,
  "Leases above a stabilised roll (100% occupied vs 78% stabilised)" took
  **−$840K** off the building. Its stabilised occupancy comes from the
  district's flats vacancy, which the file's own "Building and place"
  table shows moving from **19.6% to 5.0% in one month**. Once the shop
  emptied, occupancy fell below the stabilised roll and the −$840K
  disappeared.
- **Change.**
  1. Engine: strike the first appraisal of record in the January *after*
     the purchase month, as the tooltip promises.
  2. Engine, for `REAL_ECONOMY_PLAN.md`: a one-month swing of 15 points in
     district vacancy should not drive a 36% appraisal swing. Find out why
     the district read is that noisy.
  3. UI: when Value moves more than 10% in a month, show the bridge line
     that moved it ("−$840K occupancy adjustment gone: the shop is empty")
     under the card.
- **Size.** Engine timing S. Vacancy noise M (an investigation). UI line S.

### B2. Occupancy "100%" while a vacant suite is listed

- **Where.** The Leasing page header (`panels/LeasingPage.tsx`) and the top
  bar.
- **What the player sees.** After the 2,284 sf letter was signed in the
  3,223 sf shop: "OCCUPANCY 100.0% · 11,457 sf of 11,457 sf". The Vacant
  tab still shows "1". The file had shown 12,396 sf rentable a month
  earlier (`live-s20-signed`).
- **What the engine says.** The 939 sf remnant left after the letter drops
  out of the rentable base, so it is in neither the numerator nor the
  denominator.
- **Change.** Count the remnant in the denominator: 11,457 of 12,396 is
  92%. Add "939 sf remnant: lets only to a neighbour" under the figure.
- **Size.** S.

### B3. Ratios with no meaning are printed as numbers

- **Where.** The Portfolio table and Capital › Loan by loan
  (`panels/PortfolioPage.tsx`, `panels/DebtPage.tsx`).
- **What the player sees.** At Year 25: DSCR **146.86×** on 258 Church St,
  **−24.21×** on 72 North Federal St, and −0.43× on a lot in lease-up
  (`e2-portfolio-y25`, `e3-capital-y25`). In the sell desk: "a buyer reads
  **−3.25%** on −$25K NOI" (`live-e06-sell`).
- **Change.** When NOI ≤ 0, print "no income". When DSCR is above 10×,
  print ">10×". Keep the exact figure in the hover text.
- **Size.** S.

---

## 2. Misleading numbers (one quantity, two answers)

### M1. Cash to close: the bar quotes the bridge lender, but the button closes with the cheapest loan

- **Where.** The buy file's cash-to-close bar and Market's "Within reach"
  filter (`ui/afford.ts` `cashToClose`, `panels/file/Buy.tsx`).
- **What the player sees.** "**$186K** with a loan" on the bar, then
  "Close at $1.23M · **$324K** equity" on the button
  (`live-s05-buyfile`). The 2× replay shows "$150K with a loan" against
  "Close at $944K · **$357K** equity" (`n3-buy-file`,
  `n5b-under-contract-loans`).
- **What the engine says.** `cashToClose` takes the smallest equity cheque
  that any product will write. That is Cordage's 3-year floating
  interest-only bridge at 89% LTV. The commit pane defaults to the
  cheapest money, Keystone at 66–77% LTV. Within reach filters on the
  bridge figure, so it overstates what the player can buy by about 2×.
- **Change.**
  - Label the bar with the lender: "$186K with Cordage's 3-yr bridge ·
    $324K with the cheapest loan".
  - Within reach should test the cheapest loan by default, with "with a
    bridge" as a second chip.
- **Size.** S.

### M2. Value and LTV on one card use two different values

- **Where.** The property file, Debt card and gauge (`PropertyFile.tsx`,
  `panels/file/read.ts` `debt.ltv`).
- **What the player sees.** Value $1.71M. Debt $945K, "**77% LTV**"
  (`live-s13-feb`). $945K ÷ $1.71M is 55%.
- **What the engine says.** `ltv()` divides by `lenderValue`, $1.233M, the
  lender's mark at the purchase price. Net worth uses the appraisal of
  record. Capital › Debt shows the same split: "PORTFOLIO LTV 62%" in the
  header and "70%" on the only loan row (`live-s21-capital`).
- **Change.** Write the basis next to the ratio: "77% LTV on the lender's
  $1.23M mark". In Capital, label the header "LTV on appraisal" and the
  column "LTV on lender's mark".
- **Size.** S.

### M3. Capital › Debt shows two coverages: the headline 1.84× and the covenant's 1.23×

- **Where.** `panels/DebtPage.tsx`: the KPI strip, Loan by loan, and the
  maturity wall.
- **What the player sees.** "COVERAGE 1.84x" at the top. The loan row and
  the maturity wall both read "1.23" (`live-s21-capital`).
- **What the engine says.** `dscr()` returns 1.225: the covenant test, on
  trailing-12-month NOI. The headline uses in-place NOI ($130K over $71K
  of debt service). The covenant is the number that traps cash.
- **Change.** Label the headline "Coverage on in-place NOI" and add "on
  the covenant's trailing 12 months: 1.23×". Or lead with the covenant
  figure.
- **Size.** S.

### M4. The line-of-credit header names the wrong limit, and the line shrinks with no explanation

- **Where.** Capital › Line of credit (`DebtPage.tsx`) and "Line left" in
  the top bar (`TopBar.tsx`).
- **What the player sees.** "LIMIT · TOTAL DEBT ≤ 60% OF ASSETS: $198K"
  while leverage reads 25.46%. In the top bar, Line left went $902K →
  $445K → $380K → $198K over 15 months with nothing drawn. It turned red
  at $380K, then black at $198K (`live-s21-capital`, `live-s19-now`).
- **What the engine says.** `lineCovenant().binding === "coverage"`, so
  the line is sized on coverage, not on the 60% leverage test.
- **Change.**
  - Print the test that binds: "Limited by coverage: NOI covers the line
    at 1.xx×".
  - Give Line left a hover that explains any change of more than 10% since
    last month.
- **Size.** S.

### M5. The default "street ask" can sit far from market, and the player is not told

- **Where.** File › Occupancy › Asking rent (`panels/file/Bench.tsx`), the
  docket letters, and the engine (`engine/absorption.ts`
  `currentAskPsfYr`).
- **What the player sees.**
  - **Session 1.** The shop's ask is "$19.81/sf · street ask". The
    building panel says retail market here is $14.50. Only inside the
    lever does it say "35% over the market rent" (`live-s14-leasing-bench`,
    `live-s15-ask`). It had 0 tours in 6 months.
  - **Year 25.** 755 Milk St's default ask is **$2.48/sf** against a
    $17.22 market. The docket holds 30 letters "at $2.56/sf (−86% vs
    market)", each with a Sign button (`e1-map-docket-y25`).
- **What the engine says.** For non-flats uses the ask is the street
  owners' book, `h.ask[use].a`, set by `streetRolls.ts`. Its concession
  share is 1% in session 1, so the premium is not an effective-rent
  gross-up. At Year 25 the book is at `a = 2.48`, `c = 0.35` after 11
  dark months. The player never set either figure.
- **Why it matters.** "Street ask" reads as "the market". In both games
  the player's vacant space was priced well away from market by default.
  In one it went unlet. In the other, one click would sign 5-year leases at
  14% of market.
- **Change.**
  - UI: show the gap on the lever row and on the Occupancy To-do: "Ask
    $19.81 · **+37% over market**". Show it in gold beyond ±15% and red
    beyond ±40%.
  - UI: a letter more than 40% under market gets a warning chip, not a
    one-click Sign.
  - Engine (for the owners of `streetRolls`): check whether a book that
    falls to 14% of market after 11 dark months is a mechanism or a rail.
- **Size.** UI S. Engine M.

### M6. "Rent against market" blends flats and shops, and hides a lease ending this month at +26% over market

- **Where.** The buy file's "Rent against market?" tile
  (`panels/file/Buy.tsx` `BuiltTiles`) and the owned file's Rent vs market
  card.
- **What the player sees.** "**+6%** above market · $18.46 paid · $17.50
  market", and "0.0 yrs of leases left on average" (`live-s05-buyfile`).
  After closing, the lease card reads: "Thorne & Greer Grocers ·
  **$18.30 NNN · +26% vs $14.58 market · 0 mo to Jan 2000** · 100% of the
  roll" (`live-s12-lease`). The tenant left the next month.
- **Why it misleads.** The one lease that carries the building's commercial
  rent ends the month you buy, 26% over market. The buy file shows a
  blended +6% and a WALT of 0.0 with no warning.
- **Change.** On the buy file, give the commercial roll its own line, and
  add a red chip whenever a lease of more than 10% of rent ends within
  3 months: "Grocer, 26% of the building, ends this month, 26% over
  market".
- **Size.** M.

### M7. The market rent for the same space has four values

- **Where.** The lease card, the Building table, the Asking-rent lever, the
  letter modal, and the rent roll.
- **What the player sees.** For the 41 Beaver St shop: $14.58 (lease card),
  $14.50 (Building table), $15.59 (the letter: "−5% vs market ~$15.59"),
  and a rent-roll "VS MKT −6.4%" for the same lease the month it was
  signed (`live-s19-now`, `live-s20-signed`).
- **What the engine says.** The letter uses `loiMarketPsf`. The rest use
  `marketRentPsfYr` or `managedRentPsfYr`, in different months and on
  different (face or effective) bases.
- **Change.** Use one helper and one label everywhere: "market, effective"
  or "market, face", and the month it was read.
- **Size.** M.

### M8. The NOI and the value differ by screen

- **NOI.** In April 2001 the file NOI card read $95K (`ownedHoldingNoiYr`).
  Capital › Debt stack read "NOI $130K". On 1 North Water St at Year 3,
  the file read −$28K and the sell desk read "−$25K NOI".
- **Value.** On the same file: Value card **$755K** (the appraisal of
  record), and the sell desk's "**appraisal $778K** · at the appraisal
  $780K" (today's figure). The map card says "$732K – $825K". Value per
  square foot is **$181** on the file (rentable) and **$144** on the map
  card (gross) (`live-e03-nwater`, `live-e06-sell`).
- **Portfolio.** "PROPERTY CF / MO $30K" sits beside a totals row of
  "$33K". The type bar says "Mixed-Use 27%" and Concentration says
  "Multifamily 27%" for the same building (`e2-portfolio-y25`).
- **Change.**
  - Every Value carries its basis: "of record (Jan)" or "today".
  - Every NOI carries its basis: "in place" or "booked last 12 mo".
  - Value per square foot is on one basis everywhere.
  - The Portfolio KPI equals the totals row, and one name is used per use.
- **Size.** S each. About 5 small PRs.

### M9. "Market cap" on the buy file is the building's cap, labelled as the class's

- **Where.** `panels/file/Buy.tsx`, line 556.
- **What the player sees.** "Market cap 6.38% · *the street's, for this
  class*". The bridge below it says "apartment market cap 6.26%" and "This
  building's cap 6.38%". The 2× replay shows 5.70% against 5.9…%
  (`n3-buy-file`, `n4-buy-why-price`).
- **What the engine says.** `mktCap = capRateFor(rec, …)` is
  building-specific.
- **Change.** Relabel it "this building's cap (location, condition)".
- **Size.** S.

### M10. Size rank: the setup says 30th of 30, the top bar says 67th of 73, and the denominator moves

- **Where.** `GameSetup.tsx` line 279 and `TopBar.tsx`
  (`engine/standing.ts` `streetStanding`).
- **What the player sees.** The setup says "29 property firms; you open
  30th of 30". The first screen says "SIZE RANK 67th / 73". Over one year
  the denominator went 73 → 78 → 82 → 85 (`n1-first-screen`).
- **What the engine says.** `streetStanding` ranks every rival in
  `s.rivals` that has not failed (families, funds and others). The setup
  counts only property firms.
- **Change.** Rank against the same set the setup names, or rename one of
  the two ("of 73 owners").
- **Size.** S.

### M11. The Land page's history figures, early in a game

- **Where.** Market › Land (`panels/markets/*` land block).
- **What the player sees.** In April 2001: "Since Jan 2000: 151% nominal ·
  **+106.85%/yr real**", "1 yr +123.0%", and "5 yr **+0.0%** · 20 yr
  **+0.0%**". The chart's axis runs 0.20–0.50 while the table says "Land
  index 55" (`live-s23-land`).
- **Change.** Print "—" for any horizon longer than the history. Use the
  same scale on the axis and the index. Check whether a 123% rise in the
  first year is the opening warm-up showing through. If it is, start the
  chart after the warm-up.
- **Size.** S.

---

## 3. Missing information

### I1. "Why did this tenant walk?" has no answer in the UI

- **Where.** The property file's History section, "What happened here"
  (`panels/file/History.tsx`), and the lease calendar.
- **What the player sees.**
  - **Session 1.** Thorne & Greer showed "Renewal odds **96%**". The next
    month it was gone. No modal, no docket row, no line in the file
    (`live-s12-lease` → `live-s13-feb`).
  - **Expert.** Harrow & Weir defaulted at 1 North Water St. Once the alert
    is dismissed, the file's History lists only "Deed transferred · $996K"
    (`live-e00-alert`, `live-e05-history`).
- **Change.** Write every departure into "What happened here", with the
  engine's reason: did not renew (their offer against your ask), defaulted
  (credit), or moved to a larger space. Show it as a mark on the lease
  calendar. A renewal that fails at above 80% odds gets a one-line docket
  item.
- **Size.** M.

### I2. Auto-cure pays covenant cheques without telling the player

- **Where.** The file's To do and the docket (`docket/build.ts`, which only
  sees sweeps).
- **What the player sees.** 1 North Water St at Year 3: a red "**Fix the
  coverage** · DSCR 0.68× under 1.11×", while the docket lists only a
  rent-relief request (`live-e03-nwater`).
- **What the engine says.** `loan.curedPaid = $154,107`: automatic cures
  had already paid down the loan at each quarterly test. `dscrFail` was
  false, so nothing reached the docket. Two quarters later the loan was
  swept.
- **Change.** Replace the To-do row with "Auto-cure has paid $154K here. At
  the Sep test it will take about $X." Add a docket line when a cure
  cheque is more than 5% of cash.
- **Size.** S.

### I3. A new player cannot tell whether a lot can be built on

- **Where.** Market › Land › Sites; the lot's buy file
  (`panels/file/Buy.tsx`); the studio (`panels/file/Build.tsx`).
- **What the player sees.**
  1. The header says "Sites · **11 of 348** vacant lots pencil". The list
     shows 2. Both are under 1× (0.68× and 0.01×).
  2. The lot's buy file shows "FAR 12.0 · 42,720 sf" but not the Sites
     verdict ("builder can pay $125K" against a $184K ask).
  3. The studio opens on a 10-floor block of flats: **$10.69M** on a
     $188K lot, "Your cheque **$7.71M**, short $5.46M", for a firm worth
     $2.75M.
  4. Yield and profit stay "—" until three study fields are filled. "Use
     today's street rents" fills the rents but not months to let or exit
     cap.
  5. Once filled: yield 2.92%, profit **−$6.06M**
     (`live-s23-land`, `live-s27-studio-mf`).
- **Change.**
  - The Sites header names where the other 9 are, or counts only listed
    lots.
  - The land buy file carries the Sites verdict and its best scheme.
  - The studio opens on the scheme that pencils best within the firm's
    reach, not the largest envelope.
  - "Use today's street rents" also fills the market's months to let and
    the class exit cap. The player can still change them.
- **Size.** M. This overlaps `BUILD_DESK_PLAN.md` phases 1–3.

### I4. "Should I sell?" shows the cash from a sale but not the cost of holding

- **Where.** File › Value › Sell (`panels/file/Sale.tsx`).
- **What the player sees.** The price line, the cash at each price, and
  where $780K goes. There is no forward view, and the −26% loss on cost
  and the tax are absent (`live-e06-sell`).
- **Change.** Add one strip: "Hold 3 yrs: NOI, debt, value at the
  market's cap → cash to you" against "Sell now: $482K". Add loss on cost
  and tax (the Deals sale card already knows the 1031 deferral).
- **Size.** M.

### I5. Two letters for the same space are not compared

- **Where.** The letter modal queue (`LeaseToasts.tsx` and modals) and the
  Deals cards.
- **What the player sees.** Everard & Oakes ($20.24 effective, 5.6 yrs)
  and Orme & Tern ($19.35, 5.8 yrs) for the same 4,174 sf. They arrive as
  modal "1 of 3", then "1 of 2", one after the other. On Deals they are
  two separate cards with nothing marking the better one (`live-e10-deals`).
- **Change.** The compare that `UI_IMPROVEMENTS_PLAN.md` §3b describes:
  group by space, mark the better figure in each row, one Accept.
- **Size.** M.

### I6. Top-bar figures that are never explained

- "VEHICLE $28K → $271K" appears in the top bar with no label or hover
  the player can find.
- Line left (M4).
- "CF / YR −$42K" in red on the first screen, before the player owns
  anything. It is G&A, but nothing says so.
- **Size.** S.

---

## 4. Feedback and speed

All timings were taken in this container (software WebGL, 4 CPUs). The
engine on the page thread is the reference: ~1.0 s a month at Years 1–3,
0.65 s at Years 3–10, and 1.28 s at Years 10–25. Those agree with
`OPTIMIZATION_HANDOFF.md`.

| | Year 1–3 | Year 10 (9 deeds, 17 MB state) | Year 25 (21 deeds, 26 MB) |
|---|---:|---:|---:|
| Advance click to the new month, property file open | 11–15 s | — | — |
| `store.advance` through the worker, map only (median) | ~4.0 s | 7.7 s | 8.4 s |
| Open Portfolio | — | **9.4–12.6 s** | **10.6 s** |
| Open Leasing, Deals, Market, Capital, City | — | 125–270 ms | 160–420 ms |
| Cold start of the shipped `playable/broadway-and-wall.html` (12 MB), `tools/start-probe.mjs` | 7.3 s | | |
| Break ground to playing, dev server | 8.1 s | | |

### F1. Portfolio takes about 10 s to open on a mature book, and every other page opens in under 0.5 s

- **What the profile says.** A CDP profile of one open shows 6.7 s of
  native "(program)" time and under 60 ms of JavaScript. The time goes to
  compositing or GL, not to React or the engine.
- **Caveat.** Software GL inflates this. It needs one check on a real GPU
  with `tools/perf-pages.cjs --pages portfolio` before anyone acts on it.
  But the gap to every other page is 50×.
- **Suspects.** The Portfolio page's "Show on map" layer, or the sparklines
  forcing a map repaint behind the modal.
- **Size.** M (an investigation).

### F2. A month through the worker costs 4–8× a month on the page thread, and the gap doubles from Year 3 to Year 10

- The worker month is the Play button's own path. While a month runs,
  only the Pause button changes: the player cannot tell "working" from
  "stuck".
- **Change.** Show a thin progress line in the date block while the worker
  runs. Measure on real hardware whether the worker loses to the map for
  CPU (it did here).
- **Size.** S for the cue. M for the measurement.

### F3. One month produced six modals in a row

- **What the player sees.** In one month: a building delivered, three
  renewals and two letters, each a full-screen modal (`live-e00-alert`,
  `live-s19-now`).
- **Also.** In session 1, "Lease signed — OK" is a blocking modal that
  confirms a click the player just made.
- **Change.** Keep modals for owner decisions (a swan, the Fed). Send
  letters and renewals to the docket, which already has verbs on its rows.
  Replace the confirmation with a toast.
- **Size.** S.

### F4. The docket stops being an inbox on a big book

- **What the player sees.** "ON YOUR DESK · **41**" at Year 25. Two
  breaches sit above 30 letters that differ only in tenant name, all
  "−86% vs market" (`e1-map-docket-y25`).
- **Change.** Fold letters by building ("755 Milk St: 9 letters,
  $2.47–$2.66/sf, all −86%, your ask is the cause → Set the ask").
- **Size.** S.

### F5. Red that does not mean "act"

Each of these is red on routine readings:
- "CF / YR −$42K" before the player owns anything;
- "Return so far 0.94×" on closing day;
- the value-bridge bars;
- "List it" on the sell desk;
- "Line left $380K".

`UI_IMPROVEMENTS_PLAN.md` §4 rule: red means act now. **Size.** S.

### F6. Clicks to answer the expert's four questions (Year 3, 8 deeds)

| Question | Clicks | What happens |
|---|---:|---|
| Which building needs me? | 0, but the answer is wrong | The docket showed one rent-relief row. The covenant breach (I2) needed Portfolio → row → **map card → Open file** (3 clicks). A Portfolio row opens the map card, not the file. Needs-you chips do appear on Portfolio rows by Year 25 ("Sweep+3", "Letter+5"), but at Year 3 the breach building had none. |
| What is it worth? | 1 | It has three answers (M8). |
| Should I sell? | 4 | It has no answer (I4). |
| Why did the tenant walk? | — | It cannot be answered once the alert is dismissed (I1). |

**Change.** A Portfolio row opens the file directly; the map card stays
on map clicks. **Size.** S.

---

## 5. Polish

- **P1. The rail highlights the wrong page.** From Market, a buy file
  lights **Portfolio** on the rail (`live-s05-buyfile`, `n5b`).
- **P2. The file opens scrolled to the bottom** right after closing. It
  keeps the buy file's scroll position (`live-s10-closed`).
- **P3. The bridge labels are cut off:** "In-place NOI $140K ÷ apartment
  market cap 6.…" (`n4-buy-why-price`).
- **P4. Empty states.**
  - "Against what you own" draws an empty chart under "You own no
    buildings".
  - "The space to let: none · empty today · Fully let" uses three phrases
    for nothing. The replay shows "**2 sf** empty today" (`n5b`).
  - "Rent roll · 1 leases disclosed".
- **P5. Two names for one type.** The chips say "Apartments 90". The rows
  say "Multifamily" and "Mixed-Use".
- **P6. A lot shows a "Building 52 · location score" card.**
- **P7. Zoning disagrees.** "42,700 sf at 15 floors" on the card, against
  "Office up to 17 floors" and "Multifamily up to 16" in the studio.
- **P8. A stale page name.** The Primer says "watch that move on the
  Economy page", but the page is called City
  (`panels/MiscPages.tsx:49`). Its worked example is a $14M office, while
  a typical building in town is $1.34M.
- **P9. The setup seed does not reproduce the game.** It is "The same seed
  draws the same town", but `game.seed` differed on every start, so the
  listings and rents differ. Say so, or carry the seed through.
- **P10. Lot counts disagree.** Setup "City · 1.4k lots", preview "1,136
  lots", start probe "1090 lots".
- **P11. A stale version label.** `playable/VERSION.txt` reads
  "map-overhaul".
- **P12. A dead-end deadline.** An offer in the seller's last month reads
  "Your offer is in · next one Feb 2000. A standing offer stays until you
  replace it", while the listing ends in January (`live-s05` flow).
- **P13. Noise on every letter.** "Leasing commission … deferred if cash
  short" appears with $4.6M in cash.

---

## Top 5 (by effect on a player's decisions)

1. **M5. The default ask is far from market, and the player is not told.**
   At +37% the shop stays empty. At −86% it signs 5-year leases at 14% of
   market. Show the gap on the lever and the To-do. Guard letters more
   than 40% under market. Ask the `streetRolls` owners whether the book's
   swing is a mechanism. (UI S, engine M.)
2. **B1. Value moves +36% the month a tenant leaves.** The appraisal of
   record is struck a month after purchase, contrary to its own tooltip,
   and swings on a one-month district vacancy read. It inflates net worth
   and the size rank. (Engine S + M, UI S.)
3. **M1. Cash to close quotes the bridge lender.** Within reach and the
   buy bar overstate the player's reach about 2×, against the button the
   player then presses. (S.)
4. **I1 and I2. Silent events.** A tenant at 96% renewal odds leaves with
   no record anywhere, and auto-cure pays $154K with the docket silent. The
   player cannot learn from what happened. (M + S.)
5. **M2, M3 and M8. Two answers for one quantity on the same screen:**
   value against LTV, coverage against covenant, NOI and value per screen.
   Label each figure's basis. (About 5 S PRs.)

The Portfolio open time (F1, about 10 s on a mature book) is next. It
needs one check on real hardware before it outranks these.
