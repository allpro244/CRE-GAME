# Numbers that do not match, December 2026

Report only. No game code, test or setting was changed.

**Result: 24 confirmed mismatches, 3 suspected, 3 already known.** The worst is that every apartment building for sale shows income its tenants do not pay. The basic money adds up: cash, net worth, sale proceeds, loan proceeds and the cash flow statement matched everywhere, to the dollar where I could follow it.

## How it was checked

- The page was built from `main` at c440e31 and driven with Playwright. The real Rust engine answered it through a stand-in for the Godot host. There was no 3D city, so nothing here is about the map picture.
- Generated towns only, Town size, Young town.

| Game | Run seed / map seed | Start | What it covers | Months |
|---|---|---|---|---|
| A | 12007 / 7 | $2.5M | New game, first purchase with a loan, January appraisal, buildings you do not own | Jan 2000 to Jan 2001 |
| B | 4242 / 11 | $20M | A 84% let building, a lot built on, a new loan, a sale, a portfolio facility | Jan 2000 to Dec 2001 |
| C | 31337 / 23 | $10M | A live fund, a building owned half by the fund | Jan 2000 to Apr 2001 |
| D | 12007 / 7 | $20M | 21 buildings, in trouble by the end | Jan 2000 to Jul 2002 |

- "Late game" here is 21 buildings and 30 months, not decades.
- To replay: the map seed goes in the setup page. The run seed is random in the real game, so I fixed it by making `crypto.getRandomValues` return it (`store.ts:3221`).
- Finding 1 was also measured on the engine alone, on all three seeds.
- PR 1971 merged while this ran. It is not in this build. It does not change the lines behind findings 5 and 6.

File paths are under `broadway-and-wall/`. `panels/` means `src/ui/panels/`.

## Confirmed, worst first

| Finding | Fixed in |
|---|---|
| 1. Apartments for sale show market rent | #1984 |
| 2. Leasing counts apartments at market rent |  |
| 3. Books, debt in the facility |  |
| 4. Average pay | Not a fault: two currencies. The page says so since #1984 |
| 5. What you owe, with a fund |  |
| 6. Competitors overstates your debt |  |
| 7. A loan offer's LTV and minimum DSCR | #1979 |
| 8. One building worth two amounts | #1979 |
| 9. Statement of a building you do not own | #1978 |
| 10. Lender rates, Capital and City |  |
| 11. In-place rent against asking or market |  |
| 12. Two reputations |  |
| 13. One tenant's share of the space | Open, needs the engine: TODO.md |
| 14. Trailing DSCR of one month | #1979 |
| 15. The rate cap | #1979 |
| 16. Money spent on a job |  |
| 17. A job's profit | #1979 |
| 18. Portfolio and the construction loan |  |
| 19. Building score and Score | #1979 |
| 20. Tenant shares of rent | #1979 on the building's page |
| 21. The map card's value | #1979 |
| 22. Two contingencies | #1979 |
| 23. Owner type | #1978 |
| 24. Smaller ones | #1978: the blended cap and the land line |

### 1. Apartments for sale show market rent as "in place"

- **Screen 1, buy page.** Game A, Jan 2000, 502 Hartwell St: apartment rent $14.74/sf in place, "+0%" against market. NOI $116K.
- **Screen 2, the same building's page one month after closing.** $13.44/sf, NOI $104K. Loan, tenants and market had barely moved (market $14.43).
- **How common.** At month 0 on three seeds, all 75 apartment listings showed exactly the market rent. The town already holds each building's real leases (`econ.flatRolls`). The middle building's tenants really pay 82%, 79% and 88% of what is shown (12007, 4242, 31337).
- **What it costs.** I bought 72 of them one at a time. NOI a month later was down 19%, 24% and 14% (middle building per seed). The worst fell from $6K to a loss, and 183 Trinity Pl fell from $141K to $77K. Of 24 buildings without apartments, 23 did not move.
- **It spreads.** NOI, cap rate, the For sale table, the bank's loan size and the closing page's "Year 1" all use the wrong rent. Occupancy can be wrong too: 5 Salt Ln was sold as 100% let and the real leases were 80% a month later.
- **Right:** the lower figure.
- **Where:** `engine-rs/src/month/listings.rs:133` to `149` makes up a roll for the listing. `month/holding.rs:150` falls back to market rent. The real leases arrive in `month/households.rs:2657`.
- **Fix:** when a building with apartments is listed or approached, take its rent and occupancy from `econ.flatRolls`. Prices will need a check afterwards, since sellers and banks read the same figure.

### 2. Leasing counts apartments at market rent and over the wrong area

| Game A, Feb 2000, 502 Hartwell St | Leasing | Building page |
|---|---|---|
| Rent a year | $202K | $168K |
| Average rent | $12.03/sf | $11.11/sf |
| Against market | 3.4% above | 5% below |

- With several buildings (game B, Mar 2000): Leasing says $1.33M, Portfolio's industry table adds up to $1.23M.
- **Right:** the building page.
- **Where:** `panels/LeasingPage.tsx:101`. It multiplies gross floor area by market rent.
- **Fix:** `useRentableSf` times `flatsRollPsf`, as `PortfolioPage.tsx` does. Use rentable feet in `leased` too (`LeasingPage.tsx:94`).

### 3. Books shows no debt on a building in the portfolio facility

- Game B, Dec 2001, three buildings behind one $4.27M loan. 320 Court St:

| | Books, By property | Building page and Portfolio |
|---|---|---|
| Debt | blank | $2.71M |
| Equity | $3.57M | $866K |
| Total equity, all buildings | $12.77M | $8.50M |

- The balance sheet on the same Books page has the $4.27M, so the table disagrees with the table above it.
- **Right:** Portfolio.
- **Where:** `panels/BooksPage.tsx:330` adds the mortgage and mezzanine only.
- **Fix:** use `deedDebtService(...).debt` (`src/ui/deedMarks.ts:63`), which already shares the facility out.

### 4. "Average pay" has two very different answers

**Checked while fixing (#1984): both figures are right.** Every game draws its own price level (`econ.priceLevel`, 0.30 in run seed 4242), and Economy is in that game's dollars. Rankings puts the town beside 32 real cities, so it is in real US dollars of 2000, pay and rent alike. Feeding Economy's figure into Rankings, as proposed below, was tried: it set a town's dollars against real ones and put 2 bed rent at 75% of pay. The page now says which dollars it uses.

| Same month | City, Markets, Economy | City, Rankings |
|---|---|---|
| Game A, Jan 2001 | $40,098 | $34,618 |
| Game B, Feb 2001 | $21,906 | $34,676 |

- Rankings uses 2000 dollars, which explains 2% or so, not this. One is higher in game A and lower in game B.
- Rankings also works out "2 bed rent, share of pay" from its figure: 49% in game B. On the Economy figure it would be about 78%.
- Both tables cover the mainland too, and their unemployment figures match.
- **Right:** Economy. It averages the pay of the town's own workers. Rankings takes the US average and scales it by a wage index.
- **Where:** `engine-rs/src/month/households.rs:3911` and `engine-rs/src/actions/peers.rs:117`.
- **Fix:** feed the town's own average pay, turned into 2000 dollars, into the town's Rankings row.

### 5. Three answers for what you owe, once you have a fund

- Game C, Apr 2001: one fund building ($527K loan) and one owned half each ($970K loan).

| Screen | Debt | LTV | Counts |
|---|---|---|---|
| Books, balance sheet | $2.08M | 32% | Leaves out the fund's own building |
| Capital, Debt and Portfolio | $2.60M | 36% | Everything, the fund's too |
| City, Competitors, your row | $2.94M | 40.4% | See finding 6 |

- **Right:** Books for what is yours.
- **Where:** `panels/DebtPage.tsx:235` loops over every holding.
- **Fix:** split the Debt page's headline into yours and the fund's, as Portfolio already does for equity ("Fund I's part").

### 6. Competitors overstates your debt

- Game B, Sep 2001: Competitors $6.59M, Debt and Books $6.48M. The gap is the $102K of tenant deposits. Game D: $19.14M against $18.95M.
- With a fund the gap is larger (finding 5), because the fund's buildings count as assets and its cash does not.
- **Right:** Debt.
- **Where:** `panels/StreetDesk.tsx:94` works debt out backwards as assets plus cash less net worth.
- **Fix:** add up the loans, as is done for rivals.

### 7. One loan offer, two LTVs and a DSCR under its own printed minimum

Game B, Mar 2000, 36 Commerce St, bought two months before for $3.28M with all costs. Borrowing $2.04M from Pelican.

| | On the offer | On the loan, one click later |
|---|---|---|
| Lender's appraisal | $3.52M | $3.28M |
| LTV | 58% | 62% |

- The offer also reads "DSCR 1.24x" next to "DSCR at closing, min 1.30x", and lends anyway.
- **Right:** 62%. In the first year lenders use the lower of value and cost. The real minimum that month was about 1.24x, because lending was "fairly loose".
- **Where:** `engine-rs/src/month/balloon.rs:133` (cost limit) is not passed to the page. `panels/file/Debt.tsx:331` and `panels/RefiDesk.tsx:299` print the product's standard 1.30x, while `month/quote.rs:392` applies the day's figure.
- **Fix:** show LTV on the figure the loan is sized on, and print the minimum in use that day.

### 8. A building you own is worth two amounts on its own page in the first year

- Game B, Mar 2000, 36 Commerce St: the Value tile says $3.28M, range $3.08M to $3.48M. Open Debt and it says "Appraisal, no debt $3.52M" and draws the chart on it. $3.52M is outside the range above it.
- The gap can be large and goes both ways. Game B, Apr 2000: 5 Front St is $2.49M on its page and $1.94M at the loan desk. 84 Coenties Slip is $3.71M and $4.34M.
- The Sell panel calls the first number "Appraisal". It is what you paid plus closing costs.
- PLAYTEST_RICHES.md bug 8 is marked fixed (#1969). This part remains.
- **Right:** both are real, and neither is labelled fully. The tile says "at cost until Jan"; the Sell and Debt panels do not.
- **Where:** `panels/file/PropertyFile.tsx:635`, `panels/file/Debt.tsx:491`, `panels/file/Sale.tsx:706`.
- **Fix:** in the Sell panel call it "Cost" until January, and name the other "Lender's appraisal today".

### 9. The statement of a building you do not own does not add up

- Game A, Jan 2000, 502 Hartwell St: $197K less $52K, $7,885 and $17K is $120K. The page prints NOI $116K. 171 Cooper Ln is short by $8K.
- After you buy it, the same statement has a "Reserves" line of $4,449.
- Only buildings with apartments are affected.
- **Right:** the NOI. A line is missing.
- **Where:** `panels/AcquireDesk.tsx:215`.
- **Fix:** add `st.reserve` (and ground rent) as rows, as `PropertyFile.tsx:1172` does.

### 10. Lender rates and limits differ between Capital and City

Game A, Jan 2001:

| | Capital, Lenders | City, Markets |
|---|---|---|
| First Harbor Bank rate | 7.65% | 8.94% |
| Alden Savings & Trust rate | 7.79% | 8.55% |
| Tidewater max LTV | 39% | 54% |
| Middle rate of the table | 7.65% | "Median loan rate" 8.05% |
| Range of max LTV | 39% to 89% | "65% to 89%" |

- Capital shows each lender's cheapest loan. City shows the first loan in its list, often a fixed one. Neither table says so.
- Markets then uses 8.05% to give advice: "Cap rate over 8.05% loan rate: Retail +35 bps".
- **Right:** both are real loans.
- **Where:** `panels/BankProfile.tsx:162`, `panels/markets/Money.tsx:84`, `panels/markets/Today.tsx:168`.
- **Fix:** one function for "this lender's headline loan", used by all three, and a Terms column on the Lenders page.

### 11. "48% under asking rent" and "5% below market"

- Game A, Jan 2001, one building. Markets, Apartments, Your portfolio: in-place rent $10.50/sf, 48% under asking rent. The building's page: 5% below market.
- Markets compares it with the city's average asking rent for new, better apartments ($20.10), and includes the ground-floor shop.
- **Right:** the building's page.
- **Where:** `panels/markets/MarketTab.tsx:295`.
- **Fix:** compare with the market rent of your own buildings (`readMemo().marketOnLet`).

### 12. "Toxic" and "New firm" are both your reputation

- Game B, Apr 2001, after one sale at a loss. Capital, Investors, Reputation: Toxic, score -54.2, no fund possible. City, Record, Reputation: New firm, level 0 of 5, 14%, and it had gone up since the sale.
- **Right:** both, they measure different things under one heading.
- **Where:** `src/ui/FirmStanding.tsx:20`, `panels/InvestorsPage.tsx` and `panels/FundDesk.tsx`.
- **Fix:** call the Record one "Firm level", and show the investor record as a line in it.

### 13. "One tenant has 100% of the leased space" when it has a third

- Game A, 502 Hartwell St: June's Diner has 5,032 of 15,096 sf. Portfolio says it is 18% of rent. The loan is cut 2% with that reason. 40 Bridge St in game B says the same.
- **Right:** 33%. The size of the cut is already scaled for the apartments, only the words are not.
- **Where:** `engine-rs/src/month/balloon.rs:95` to `97`.
- **Fix:** say "of the commercial space" when the building has apartments.

### 14. "DSCR, trailing 12 mo" can be one month

- Game C, Apr 2001, 386 Bank St, bought a month before. Its page says NOI $144K, cash flow $104K, and also "DSCR below 0x" and "DSCR -0.03x, min 1.15x" in red. The loan was offered at 2.27x.
- That one month had free rent in it and was multiplied by 12.
- **Right:** in-place NOI covers this loan 3.6 times while it is interest-only.
- **Where:** `engine-rs/src/month/credit.rs:77`.
- **Fix:** until there are 12 months, label it "Since purchase, 1 mo" and do not raise the red task before the first test is near.

### 15. The rate cap reads as the loan's top rate

- Game B, Jan 2000, 122 Bridge St. Build page: takeout rate 6.51% today, cap limits the rise to 1.5 points. A minute later the job page says "Takeout rate, capped at 5.91%", which is lower than today's rate.
- 5.91% is the index (4.41% plus 1.5). The loan costs about 2.1 points more, so its top is about 8.0%.
- **Where:** `panels/file/Build.tsx:1924`.
- **Fix:** print the index cap plus the spread, as Debt does for its caps ("max x% for 3 yr").

### 16. Money spent on a job: 15%, or nothing

- Game B, the month ground broke at 122 Bridge St. Books: spent $96K of $642K. Deals, Construction: spent 0%. The job page: paid to contractor $0, "$96K retainage".
- **Right:** Deals. The money is set aside, not spent.
- **Where:** `panels/BooksPage.tsx:280` (`sunk`) and `panels/file/job.ts:68`.
- **Fix:** call the Books column "Paid in", or use `jobRead().spent`.

### 17. The job's profit rises by $8K when you click Break ground

- Game B, Jan 2000: $267K on the Build page, $275K under "Your study" straight after. The difference is the $8,299 rate cap.
- **Right:** $267K.
- **Where:** `panels/file/Build.tsx:1475` and `:1914`.
- **Fix:** save the figure the player saw.

### 18. Portfolio leaves the construction loan out

- Game B, Feb 2001, 122 Bridge St. Portfolio: value $531K, debt blank, total debt $6.07M. Debt: total $6.33M, with $267K drawn on this job. Books: $437K spent on a lot that cost $361K.
- Portfolio takes the loan off the value and the cost, so equity is right and value, cost and debt are each $267K short.
- **Where:** `src/ui/deedMarks.ts:34`, `panels/PortfolioPage.tsx:91`.
- **Fix:** show the full money in the job as value and the loan as debt.

### 19. "Building 46/100" and "Building 35/100" on one page

- Game A, 502 Hartwell St. The tile is the overall score, location included. The card below is the building alone. In game B, 5 Front St reads 59 and 70. Portfolio and For sale use the first and call it "Score".
- **Where:** `panels/file/PropertyFile.tsx:727` and `:1330`.
- **Fix:** name the tile "Score".

### 20. Tenant shares: 100% or 19% of rent

- Game A, Feb 2000. Leasing, Rent by sector: Food and hospitality 100%. The building's page: 100% Restaurants. Portfolio, Concentration: Restaurants and bars 19%, Apartments 81%.
- **Right:** Portfolio. The other two leave out apartments.
- **Where:** `panels/LeasingPage.tsx:182`, `panels/file/Bench.tsx:881`.
- **Fix:** add an Apartments row, or say "of commercial rent". One set of industry names.

### 21. The map card divides the wrong value

- Game A, Jan 2001, 265 Park Ave (not yours). Card: $310/GSF and NOI $6.40M. Building page and All buildings: $302/GSF and $6.43M, on $82.71M.
- 10 of 22 buildings I sampled were off by 2% to 3.5%. The card's own value range agrees with the page, so the card disagrees with itself.
- **Where:** `panels/ParcelDesk.tsx:219` and `panels/GlanceCard.tsx:127` use the raw appraisal. The page uses `apMid(...)`.
- **Fix:** use `appraisedAt` on the card.

### 22. Two "contingency" amounts on the Build page

- Game B, 122 Bridge St: $32K in the cost list, "$39K contingency" under the Break ground button. The second is a 6% reserve kept back from your cash and is not in the total cost, so loan plus equity plus land is $39K more than the total.
- **Where:** `panels/file/Build.tsx:1220` and `:1491`.
- **Fix:** call the second "overrun reserve", as line 1301 already does.

### 23. Vasilis Brothers is an "Institution" and a "Private owner-operator"

- Game A, 265 Park Ave's seller block against Competitors. Saltmarsh Trust the same.
- **Where:** `panels/file/Buy.tsx:618` and the capital label in `panels/StreetDesk.tsx`.
- **Fix:** use the capital label for firms on both.

### 24. Smaller ones

| Where | Mismatch | Seen | Fix |
|---|---|---|---|
| Record, History | One purchase, "Bought for $1.27M" and "bought for $1.30M" (293 State St) | Game B, Jun 2000 | Say "cost" for the one with closing costs |
| Record, Year in review | Net worth $2.50M, "Flat", beside $2.48M in the top bar | Game A, the month of the first purchase | `src/ui/FirmTimeline.tsx:512`, use the live figure |
| Books, Net worth change | Total -$343K for a month when cash fell $339K. Tenant deposits of $4,063 are missing | Same. Right from month 2 on | `src/ui/vitals/Waterfall.tsx:119`, show deposits with no earlier month too |
| Groundbreaking headline | "$0.6M budget, 74% funded". $504K of $642K is 79% | Game B, Jan 2000. `engine-rs/src/actions/dev.rs:937` | Divide by the budget it prints |
| Buy page, Appraisal | "7.50% apartment cap" where Markets says 7.35%. It is a blend with the shop | Game A, 502 Hartwell St | Say "blended cap" |
| Investors, fund buildings | A half-owned row shows the whole value and debt, but half the cash flow and equity | Game C, 386 Bank St. `panels/FundDesk.tsx:157` | Show the fund's half throughout |
| Books and Investors | Your fund interest $308K and $309K | Game C, Apr 2001. `panels/FundDesk.tsx:41` leaves out tenant deposits. Books takes off the $8,810 on the fund's own building | Take deposits off |
| Build page | Land $404K for a lot that cost $361K. "Incl. carry" shows only in the pro forma | Game B, Jan 2000 | Say it in the cost list too |

## Suspected

- **"Cash returned $32K"** for 122 Bridge St in game B, a month after it opened with no tenant and negative income. Probably unused reserve paid back. I did not trace it.
- **City loans:** Markets says $534.6M outstanding and "$505.1M total" by year, and the ten bars add up to about $455M. Lines of credit and loans due after ten years would explain it. Not traced.
- **Net worth change against a month's news** was not compared headline by headline.

## Known already, still there

- **LTV on two bases** (PLAYTEST_UI.md M2, M3). Debt now names the lender's appraisal, Books does not. Game B, Sep 2001, 363 Milk St: 85% on Books, 78% on Debt, limit 80%. A player reading Books would think the loan is in breach.
- **"Market" cap on the buy page is the building's own** (M9).
- **Asking rent and market rent on different bases** (M7). "At market" asks $6.47 where market is $6.08. The task card explains it, the asking rent row does not.

## Two deals by hand

**A purchase with a loan.** Game A, 502 Hartwell St, $1.247M, First Harbor Bank, $946K at 7.80%.

| | By hand | Game |
|---|---|---|
| Due at closing: price, $25K costs, $18K fees, less deposits, loan and deposit paid | $321K | $320K |
| First-year interest, 7.80% of $946K | $73.8K | $74K |
| DSCR, 25 year schedule | 1.34x | 1.34x |
| Cash on cash, $42K on $339K | 12.4% | 12.4% |
| Cash after closing | $2,161,049 | $2,161,049 |
| **NOI in the second month** | **$116K a year** | **$104K. Finding 1** |

**A building project.** Game B, 122 Bridge St, 6,600 sf of shops.

| | By hand | Game |
|---|---|---|
| Total cost, eight lines added up | $1.096M | $1.10M |
| NOI: 5,419 sf at $20.60, 5% empty, less costs | $101.0K | $101K |
| Yield on cost, with $136K lost while letting | 8.20% | 8.20% |
| Value at 6.74% | $1.499M | $1.50M |
| Profit | $267K | $267K, then $275K. Finding 17 |
| Loan, 74% of $680K | $503K | $504K |
| Job cost at the end, plan $642K | | $609K |
| Opened | Aug 2001 | Aug 2001 |

Promises kept: the sale of 293 State St paid $1.09M as shown. The Pelican loan paid $2.00M as shown. The facility paid $4,180,452, exactly its quote. A lease quoted at $42K to sign cost $42,431.

## Every figure checked

| Figure | Screens | Matched? |
|---|---|---|
| Cash | Top bar, Debt, Books, balance sheet | Yes |
| Net worth | Top bar, Books, balance sheet, Competitors, Rank | Yes |
| Net worth | Record, in the month of a deal | No, 24 |
| Monthly change in net worth | Top bar, Books | Yes |
| Rank | Top bar, Investors, Competitors | Yes |
| Available credit, limit, drawn, over limit | Top bar, Debt, Books, Investors | Yes |
| Cash flow | Top bar, Debt less G&A | Yes |
| Cash flow of one building | Portfolio, its page, map card, fund page | Yes |
| Cash flow by year | Books, all lines against the change in cash | Yes |
| Occupancy | Top bar, Leasing, Portfolio, building page, map card | Yes |
| Occupancy | For sale, against real apartment leases | No, 1 |
| In-place rent | Portfolio, building page, map card | Yes |
| In-place rent | Buy page with apartments, Leasing, Markets | No, 1, 2 and 11 |
| Rent of one lease | Leasing, Deals, popup, building page | Yes |
| Offer against market, cost to sign, answer by | Popup, Deals, Open items | Yes |
| NOI | Portfolio, building page, Debt, map card (yours) | Yes |
| NOI | Buy page lines, before and after closing | No, 1 and 9 |
| Value of a building you own | Portfolio, Books, building page, map card | Yes |
| Value of a building you own | Loan desk, Sell panel, first year | No, 8 |
| Value of a building you do not own | Buy page, All buildings, For sale | Yes |
| Value of a building you do not own | Map card per foot | No, 21 |
| Cost, unrealized gain | Portfolio, building page, Books | Yes, except a job, 18 |
| Loan balance, rate, due date | Debt, Portfolio, building page | Yes |
| Total debt | Debt, Books | Yes, until you have a fund, 5 |
| Total debt | Competitors, Portfolio with a job | No, 6 and 18 |
| Debt by building with a facility | Books | No, 3 |
| LTV | Debt, building page | Yes |
| LTV | Books, loan offer, Competitors | No, 5, 6, 7 and known |
| DSCR | Debt, Portfolio, building page, map card | Yes, but see 14 |
| Minimum DSCR | Loan offer | No, 7 |
| Debt service, interest-only end, prepayment | Debt, building page | Yes |
| Loans due in 36 months, floating share | Portfolio, Debt | Yes |
| Fees, net loan proceeds | Offer against cash received | Yes |
| Lender rates and max LTV | Lenders, Markets | No, 10 |
| Lease end dates, WALT, leases ending in 12 and 24 months | Leasing, Portfolio, building page | Yes |
| Tenant and industry shares | Portfolio, Leasing, building page, loan note | No, 13 and 20 |
| Building score | For sale, Portfolio, building page | No, 19 |
| Land value, best size | Land, For sale, lot page, map card | Yes |
| Building cost, budget, opening date | Build, job page, Deals, Books | Yes |
| Money spent, profit, contingency, takeout rate | Build, job page, Deals, Books | No, 15, 16, 17 and 22 |
| Sale price, net proceeds, gain | Sell, Deals, contract, Books, Record | Yes |
| Fund cash, called, uncalled, fee, end dates | Top bar, Investors | Yes |
| Fund interest | Investors, Books | No, 24 |
| Reputation | Investors, Record | No, 12 |
| Property tax savings | Portfolio, Books, building page | Yes |
| Vacancy and availability | Markets, Record, building page | Yes, one rounding of 0.1 |
| Base rate, cap rates, spreads | Markets, top bar, buy page | Yes, except a blended cap, 24 |
| Average pay | Economy, Rankings | No, 4 |
| Population, unemployment | Economy, Rankings | Yes |
| Rival assets, debt, cash, net worth, LTV | Competitors, firm page, seller block | Yes |
| Owner type | Buy page, Competitors | No, 23 |

## Not tested

- Ground leases, 1031 exchanges, mezzanine loans, package sales, loans you own, takeovers and joined lots.
- A game of decades, or any size other than Town.
- The Manhattan map, on purpose.
