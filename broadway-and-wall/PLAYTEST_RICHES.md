# Get rich playtest, December 2026

The report below is the game as it was played, before any fix. The five things in section 6 were fixed afterwards:

| # | Fixed | Where |
|---|---|---|
| 1 | An empty building is worth, and borrows on, what its buyers pay for it empty | #1967 |
| 2 | A lot is asked at no less than a builder could pay for it. The least its owner takes is unchanged | `test/lot-asks.mjs` |
| 3 | Bids expire | #1965 |
| 4 | Joined lots keep their value | #1966 |
| 5 | Three wrong screens | #1964 |

The rest of section 3 was fixed next:

| Item | Now | Where |
|---|---|---|
| Bug 6, fund books | Building works, prices, sales and loans have their own lines | #1969 |
| Bug 7, space left unleasable | The LOI, the open-items row and the Deals card say how much | #1969 |
| Bug 8, several values | A building you own has one appraisal. Lender's appraisal and job cost are named as such | #1969 |
| Bug 9, 29% or 27% under market | Not a bug: the two were read in different months, and the market had moved | |
| Bug 10, wrong labels | All fixed | #1969 |
| Bug 11, "Add $100M" | Off unless switched on in Settings | #1969 |
| Two sets of fund terms | The one-building terms show only while such a deal is live | #1969 |
| Fund cash earns nothing | Already fixed | #1962 |
| Fast typing loses digits | Reproduced (1234567 read 34567) and fixed | #1969 |
| Lenders switching on and off | Real, and right: they sit at the least capital they may hold, and what they can lend moves each month. The reason shown was wrong or missing, now fixed | `playerquote.rs` |
| Section 4, item 5, purchase loans ignore the leases | The buyer's lender makes the refinance desk's cut. Over 892 loans on three seeds, buying lent 4.4 points more on average and 20 at most, now 0.1 and 4 | `test/buy-refi-loan.mjs` |

Section 4, items 6 to 8 (a credit line that keeps a failed owner alive, asking 10% over, the size of a second fund) are choices about the design and were not changed.

Net worth after 20 years, Town, same bots, before and after the first five:

| Strategy | 12007/7 | 4242/11 | 31337/23 |
|---|---|---|---|
| Buy listed lots, relist | $11.55M, now $6.04M | $15.72M, now $6.59M | $4.59M, now $1.61M |
| Build, sell on opening day | $27.05M, now $15.08M | $6.93M, now $8.43M | $11.25M, now $7.51M |
| Build, lease, sell after 6 months | $29.27M, now $0.71M | $17.69M, now $9.72M | $19.46M, now $14.39M |
| Buy and hold | $4.30M, now $6.38M | $5.51M, now $2.30M | $0.20M, now bankrupt, month 205 |

Flipping lots still beats holding on two of three seeds. What is left is land rising while you hold it: lots now sell for 6% to 16% over their appraisal that day. Three seeds are few, and one bad building moves a run by millions.

**How it was played**

- Default settings, $2.5M start, Young town. Town (678 lots) and Great City (4,352 lots). Never Manhattan.
- By hand: 69 months through the real screens (Jan 2000 to Oct 2005).
- On the engine: 20-year games on three seeds, written as market/map: 12007/7, 4242/11, 31337/23. Months count from 0, January 2000.
- The bots use only player actions and numbers a screen shows. "Market figures" on the Build desk, the Land tab, the refinance quotes and the bids list are the main ones. They click faster than a person, so read their results as an upper range.
- Script mistakes found along the way were fixed and rerun. Where two versions of a bot exist, the table shows the fixed one unless it says "first version".

## 1. The richest game

**Build small shops, flats and sheds on cheap lots, sell each one the month it opens, repeat, and move up in size.** Great City, 12007/7, up to 16 jobs at once.

| | Year 1 | Year 5 | Year 10 | Year 20 |
|---|---|---|---|---|
| Net worth | $2.32M | $5.72M | $9.22M | $87.61M |
| Buy and hold, same seed | $2.63M | $3.23M | $0.50M | bankrupt, year 17 |
| Do nothing, same seed | $2.55M | $2.71M | $2.98M | $3.50M |

At the end: $22.35M cash, $28.67M debt, 18 buildings. 151 built, 123 sold. Most of the money came after year 11, when each sale reached $5M to $12.5M. Part of the $87.61M is booked value on new buildings, which buyers pay less for (bug 1).

It mostly repeats. On 4242/11 the same plan ended at $55.63M, $35.81M of it cash. On 31337/23 it ended at $3.10M: its first big shop sat empty and unsold for more than five years.

Richest in the Town: build, lease, sell after six months, 12007/7, first version of the bot: $2.26M, $3.96M, $7.37M, $31.06M. The most cash in the Town was "sell on opening day": $27.05M, $25.01M of it cash.

## 2. Every strategy

Net worth after 20 years, Town. "Do nothing" and "buy and hold" are on the same seed.

| Strategy | 12007/7 | 4242/11 | 31337/23 | Against buy and hold (middle of the three) | Biggest risk |
|---|---|---|---|---|---|
| Do nothing | $3.52M | $3.83M | $2.86M | -$0.78M | None. Cash earns interest |
| Plain buy and hold, 60% debt | $4.30M | $5.51M | $0.20M |  | Leases end together, loan due in a slump |
| Buy, lease up, refinance, repeat at maximum debt | bankrupt, month 220 | bankrupt, month 47 | bankrupt, month 131 | -$4.30M | Bankrupt on all three seeds |
| Apartments only, maximum debt | $4K | bankrupt, month 65 | bankrupt, month 109 | -$4.29M | Bankrupt or wiped out on all three |
| Buy worn apartments, renovate | $3.58M | $4.71M | $1.96M | -$0.72M | Work costs about the building's price and barely lifts rent |
| Lowball, relist until a high bid | $0.83M | $1.69M | bankrupt, month 82 | -$3.47M | Pays the spread twice |
| Buy in a slump, sell at a peak | $4.76M | $2.54M | bankrupt, month 208 | -$0.20M | Long waits, few buildings that pass |
| Buy bad loans at a discount | $4.10M | $3.83M | $2.96M | -$0.20M | Almost none for sale |
| Buy listed lots, relist, no debt | $11.55M | $15.72M | $4.59M | +$7.25M | Lots hard to sell in a slump |
| Build and keep, 3 jobs at a time | $12.79M | $10.92M | $5.81M | +$5.61M | Debt of $16M to $27M, values fall as buildings age |
| Build and keep, 8 jobs, maximum debt | $22.36M | $3.69M | $6.56M | +$6.36M | Cash under zero on all three |
| Build and keep, with upkeep, off-market lots too | $1.17M | $11.41M | $7.56M | +$5.89M | Same |
| Build, borrow on opening day, keep | bankrupt, month 132 | $2.41M | -$0.11M | -$3.10M | Bankrupt or near it |
| Build, borrow on opening day, sell after a year | $19.79M | $0.50M | $12.03M | +$11.83M | Interest while empty |
| Build, sell only in good years | $21.14M | $5.18M | $7.03M | +$6.83M | Waits too long in a long slump |
| Build, lease, sell after 6 months, off-market lots too | $29.27M | $17.69M | $19.46M | +$19.26M | Runs out of lots |
| Build, lease, sell after 6 months | $24.95M | $9.47M | $20.75M | +$20.56M | Fewer jobs, one bad year costs a lot |
| Build, sell on opening day | $27.05M | $6.93M | $11.25M | +$11.06M | Runs out of lots |
| Fund plus buy and hold | $3.17M | $5.35M | $0.39M | -$0.16M | Fund buys little, fees are small |
| Fund plus build and sell | $13.44M | $9.00M | $15.31M | +$9.15M | Second fund far too big (section 4) |

Great City, 20 years:

| Strategy | 12007/7 | 4242/11 | 31337/23 |
|---|---|---|---|
| Do nothing | $3.50M | $3.82M | $2.83M |
| Buy and hold, 60% debt | bankrupt, month 204 | bankrupt, month 119 | $1.27M |
| Build, sell on opening day, up to 16 jobs | $87.61M | $55.63M | $3.10M |


## 3. Bugs, worst first

**Confirmed** (steps, what I expected and what happened are in each entry)

1. **Net worth counts a new building as fully leased the day it opens, and keeps that number until January.**
   - Engine: 12007/7, lot 1000210001, 16,300 sf of shops, opens month 19 with no tenants and NOI of -$64K a year. Booked at $5.61M and still $5.39M or more 15 months later. A second new shop on 4242/11 (lot 1001220001) is booked at $713K, best bid $384K.
   - Worst case, Great City 31337/23: a 6,400 sf shop (lot 1000010001) cost $2.08M and opened in month 20. It had no tenant for more than five years, with auto-lease on. The books said $5.05M in month 32, on market rent of $70/sf that nobody paid. The best bid was $3.54M.
   - By hand: 25 Pearl St booked at $1.96M, best of six bids $1.32M. Selling it at market cut net worth by $755K in Nov 2002.
   - I listed 14 new buildings on the three seeds the month they opened. The best first bid was 54% to 94% of booked value on 12, and 2 drew none.
   - Existing buildings do it too: 12007/7, lot 1001170001 emptied, stayed at $648K, then fell to $218K in January. Net worth went from $2.58M to $851K around month 24.
   - Expected: the value moves when the tenants do.
2. **Combining two lots can create or destroy a fortune on paper.**
   - 4242/11, month 1: two empty lots bought for $15K, joined for a $32K fee, booked at $796K the same day (lot 1000700001, 32,496 sf). Listed for sale, it drew no bids in 24 months.
   - 31337/23, month 2: lots 1000750001 and 1000780002 bought for $1.11M at the asking prices, then joined. Net worth fell $792K that moment, because the deeds were carried at cost and the joined lot at land value ($368K).
   - Expected: joining moves net worth by the fee, plus a gain a buyer would pay for.
3. **The date of the debt test is wrong in the Debt panel.** By hand, a construction takeout loan with a three-year holiday. To do says "Not tested until Sep 2004, then quarterly". The Debt panel says "Cash sweep starts at the Dec 2001 test". Dec 2001 passed with no sweep and the panel moved to Dec 2002. `src/ui/panels/file/Debt.tsx:157` does not read the holiday.
4. **A lender with no money to lend gives the wrong reason.** 12007/7, months 2 and 3, after the news that First Harbor Bank is short of capital: its row says "NOI too low", and Alden's says "Below minimum loan". `refusalReason` in `src/ui/panels/purchaseTerms.ts` has no line for a shortage of capital.
5. **The buy screen's Financing table ignores who pays.** By hand, Mar 2001, 142 Salt Ln. With Fund I picked, the table still shows your own $1.35M of cash and the same figures as when you pay.
6. **The fund page shows building costs as lost rent.** By hand, Sep 2002: "Rent after costs and debt -$337K" for a fund with no tenants yet, while Construction shows -$583K. Part of the construction spending sits on the rent line.
7. **Signing a small tenant can leave the rest of the floor unleasable, with no warning.** By hand, 25 Pearl St, Jul 2002. Accepting a 1,385 sf offer turned the other 631 sf (31%) into an "unleasable remnant", and the second offer disappeared. The card says "100%" next to "69% of RSF".
8. **One building, several values.** 48 Broad St showed $994K, $1.01M and $1.03M on one screen. 52 Market St was "Appraised $1.66M" under Loans and $1.49M in Portfolio. 48 Broad St's cost read $739K in one place and $679K in another.
9. **The same offer is "29% under market" in the popup and "27%" or "26%" under in Open items.**
10. **Small wrong labels.**
    - "Jan appraisal" on buildings that opened in March and September.
    - "Buildable 0 sf" on 287 Cooper Ln while it builds 10,200 sf.
    - One month's news says "Retail asking rents rose 2.6%" and "asking rents being cut".
    - "Under construction" shows three jobs and leaves out the fourth.
    - Paying out the fund said "$402K today" on the button and $344K after (the rest was a capital call, not explained).
    - Auto-lease reads "0 of 3 buildings" beside brokers "0 of 4".
    - "Bids in 2 mo" arrived in one.
    - One tenant has two industry names: "Factories and logistics" in Leasing, another in Portfolio.
    - A Market listing highlights Portfolio in the menu.
11. **"Add $100M" is offered on the Saves page of a normal game.** Fine for testing. A player will press it.

**Known already, still happening**

- Listings can be withdrawn and relisted until a high bid lands (TODO.md).
- Two sets of fund terms: 12% and 10% on the Investors page, 8% and 20% in the fund.
- Land is appraised far under what it is worth to build on (OWNER_SALES_FINDINGS.md). Section 4, item 1 shows how much money that makes.
- Fund cash earns nothing while it waits.

**Suspected, not proven**

- Typing fast in the price box lost characters while the city was drawing slowly.
- Some lenders switch between lending and not lending from one month to the next on the same building.

**Passed**

- Save and reload is exact, twice: May 2000, and Jul 2005 with a fund, a line of credit and three buildings. Playing the same three months gave the same numbers both times.
- No crash and no stuck screen in 69 months by hand.

## 4. Exploits, most money first

"Extra" is net worth at year 20 over buy and hold on the same seed.

1. **Build on cheap lots, sell on opening day.** Every seed.
   - How: buy empty lots ($4K to $120K), build one or two floors, list the month it opens, take the first bid at 88% or more of booked value.
   - Town: $27.05M, $6.93M and $11.25M at year 20, which is $22.75M, $1.42M and $11.05M over buy and hold. Great City: $87.61M, $55.63M and $3.10M, where buy and hold went bankrupt twice and ended at $1.27M once.
   - Why it pays: buyers price an empty building close to a full one. Lot 1000210001 on 12007/7 cost $2.26M, was empty, and drew a $5.19M bid. Lots sell for a fraction of what the Build desk says they are worth to a builder.
   - Fix: bidders deduct what lease-up costs: lost rent until full, tenant fit-outs, commissions, and a profit for the risk. Lot owners ask what the best scheme leaves for the land, with the same figures the Build desk shows.
2. **Borrow more than a new building cost, the day it opens, with nobody in it.** Every seed, 12 of 13 buildings tested.
   - How: open a building, go to Refinance the same month, take Cordage (non-recourse) at the maximum.
   - Loan against cost: $4.09M on $2.26M, $1.78M on $1.12M, $611K on $343K. By hand: $941K on $858K for 4 Post Office Sq in Nov 2002, against a best bid of $1.10M. In 11 of 13 the cash out was more than all the money put in.
   - The screen shows a minimum DSCR of 0.90x on a building whose NOI is negative.
   - It is not free money if you keep the building. "Build, bridge, hold" reaches $14.85M at year 5 on 31337/23, then ends at -$113K. It goes bankrupt on 12007/7 and ends below doing nothing on 4242/11.
   - I could not finish the walk-away version: handing back the keys is only open once the loan is in default, and the game pays the loan from your cash until then.
   - Fix: size the loan to the lower of today's value and a share of cost. Hold back the rest until leases are signed, and keep an interest reserve.
3. **Buy listed lots and relist them.** Every seed: $11.55M, $15.72M and $4.59M at year 20, which is $7.25M, $10.21M and $4.39M over buy and hold. Slow in the middle: 31337/23 fell from $3.21M at year 5 to $2.71M at year 10.
   - How: pay up to 1.1 times appraisal for any listed lot, relist at 1.6 times, accept 1.12 times or more. No debt, no building.
   - Fix: the same land fix as item 1. Once owners ask what a lot is worth to a builder, the gap closes.
4. **Bids never change while you wait.** Every seed.
   - Six buildings listed at value in month 2 on the three seeds. The bids that arrived in months 3 and 4 were word for word the same in month 16, then the listing lapsed. The popup says to answer "before the bids expire".
   - It is a free year-long option: wait for the market, then take the old price or relist.
   - Fix: a bid is good for 30 to 60 days. After that the buyer rechecks it at today's rates and rents, or leaves.
5. **A purchase loan ignores leases about to end. A refinance does not.** Same building, same month, same lender (Cordage): 87% to buy and 70% to refinance on 12007/7, 88% and 72% on 4242/11, 89% and 72% on 31337/23. First Harbor shows the same gap. I did not turn it into profit, so treat it as a wrong number first. Fix: one sizing rule for both.
6. **A credit line keeps a failed owner alive.** Great City 31337/23, the empty shop above. From month 42 the firm had $0 cash, no tenants and one building that lost money. Its credit line still grew from $40K to $1.09M by month 78, drawn against the booked value. A real bank would freeze the line at the first missed test. Fix: size the line on income in place and close it when interest is not covered. (TODO.md already says the limit follows the marks. This shows how long it can run.)
7. **Ask 10% over market, always.** Three offices and shops per seed, auto-lease on, six years, five seeds (12007, 4242, 31337, 777, 90210).
   - 10% over beat asking market on net worth on 4 of 5 seeds, by $140K to $670K. It also collected more income on 4 of 5.
   - 10% under collected the least income on all five. On four of the five it filled no more space than asking market did (66% against 79% on 12007/7).
   - Expected: a low ask fills space faster and a high one leaves it empty longer. Small sample, so check this one with a bigger run.
   - Fix: more tenants should look at space that is priced under market, and fewer at space priced over it.
8. **A second fund many times bigger than the first, paid for doing almost nothing.** All three seeds, year 12 to 13.
   - The first $2.5M fund came back with $3.27M over 11 years on 4242/11 and the firm was worth $5.2M. Its next fund closed at $30.9M. On the other two seeds the second funds were $20.8M and $9.4M.
   - The $30.9M fund paid $855K in fees while it owned $307K of building, because the fee is charged on the whole promise during the buying years.
   - Partly policed already: on the two seeds where nothing was bought, investors ended the buying period after about a year and took their money back. Those funds still paid $260K and $118K. One small purchase kept the third alive a year longer.
   - Fix: size a new fund on how fast the last one was invested and how many deals it did, usually about twice the last one. Let investors cut the fee when most of the money sits uncalled.
9. **Bad loans pay off safely, but rarely.** 12007/7, month 38: a $775K loan bought for $694K was repaid in full two months later. Only 3, 1 and 0 such loans were affordable in 20 years on the three seeds, so it adds at most $580K. Balance is fine. There is just too little of it.

**What always wins, what never pays**

- Building and selling beat buy and hold on every seed in the Town except two versions on 4242/11: selling a year after an opening-day loan ($0.50M), and selling only in good years ($5.18M against $5.51M).
- Buying existing buildings with debt rarely beat doing nothing by much, and often lost. At maximum debt it went bankrupt or was wiped out on all three seeds.
- You lose by holding, with debt: old buildings most of all, but also new ones ("build and keep, with upkeep" ended at $1.17M on 12007/7). A builder who sold, without the opening-day loan, never went broke.
- Leasing choices moved little on the buildings I tested. Brokers, a 3,000 sf minimum size and five-year minimum leases each helped on some seeds and hurt on others. Pre-built suites were refused most of the time for lack of space.
- Pre-leasing: five shop, office and warehouse jobs on 12007/7 drew no pre-lease offers in 40 months. They were small, one or two floors. Build-to-suit worked: at least 7 of 12 listed lots on 4242/11 signed a 20-year tenant within 31 months.
- Taking over a firm costs what its buildings are worth, plus closing costs. One takeover per seed, broken up and sold, left $1.98M to $2.84M after five years, no better than doing nothing.
- Fund plus build and sell beat the same plan on your own money on two of three seeds. The first fund returned $4.17M, $4.97M and $3.27M on $2.5M. Profit share was $313K, $404K and $2K, fees $114K to $157K. A fair, slow start. The second fund is the problem (section 4, item 8).

## 5. Improvements

Ranked by how much better the game gets for the work.

| # | Change | Why | Effort |
|---|---|---|---|
| 1 | Show "buyers would pay" next to "booked value" on every building | Net worth misled me by up to 33% by hand | Small |
| 2 | Warn on an offer that leaves an unleasable piece | One click lost 31% of a building | Small |
| 3 | Sell in one step: pick the bid, confirm once | Review, Accept, then Sign is three confirmations per sale | Small |
| 4 | Condition column in the for-sale list | Old buildings lose money mostly on repairs, and you cannot see it until you open each one | Small |
| 5 | Say why a lot is cheap | The Land tab shows a lot asked at $14K and worth five times that to a builder, with no reason | Small |
| 6 | Take repairs off the price properly | A 1938 shop on 12007/7 has about $307K of work due and the price drops $84K | Medium |
| 7 | Bids that expire and buyers who come back lower | Turns waiting into a decision | Medium |
| 8 | More loans in trouble for sale, and lenders who ask for loans | 2 to 4 a town in five years, and nobody asked me for a loan. A debt strategy has almost nothing to do | Medium |
| 9 | Rivals who bid what a lot is worth to build on | Firms bought 57 to 135 listed lots per town in six years, yet only 15 to 36 empty lots were built on and prices stayed low | Large |
| 10 | Smaller swings in land prices | By hand, apartment land went from $39 to $2 per buildable sf in 10 months | Medium |
| 11 | A gut renovation that raises rent | $812K on a $1.04M 1908 building moved NOI from $23K to $26K | Medium |
| 12 | More to do once you own a Town | Lots run out around year 10 and cash sits idle | Large |

**Worked well by hand:** the squeeze in 2004 and 2005. A $5.9M apartment job ate the cash, a $1.21M loan came due at the same time, cash went to -$9K, and I had to sell two buildings to survive. That was the best stretch of the game. The Policy page and the 1031 deadline banner are clear.

**By hand, start to finish:** $2.50M to $3.04M in 69 months, peaking at $4.47M on paper. Seven buildings, one fund. Fund I built two buildings and showed 1.40 times its money and 18.1% a year in 2002.

## 6. The five things I would fix first

1. **Value and loans on empty buildings.** One fix for bug 1 and exploits 1, 2 and 6: value what is there today, less the cost of filling it.
2. **Land prices.** Owners ask what a builder could pay. This removes the lot flip and most of the easy building profit.
3. **Bids that expire, after 30 to 60 days.**
4. **Joined lots.** Value the joined site the way a buyer would, so joining cannot add $749K or take away $792K.
5. **Three wrong screens:** the debt test date, the lender refusal reason, and the Financing table when the fund pays.

## Not tested

- The city view, building pictures and speed. This machine has no Godot, so the map was blank.
- Walking away from a non-recourse loan (section 4, item 2).
- Office to apartment conversions beyond what CONSTRUCTION_COST_FINDINGS.md already covers.
- A second fund by hand. The engine runs raised two or three.

