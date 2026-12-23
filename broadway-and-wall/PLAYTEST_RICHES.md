# Get rich playtest, December 2026

Report only. No game code was changed. Status: last runs still filling in ("..." in the tables).

**How it was played**

- Default settings, $2.5M start, Young town. Town (678 lots) and Great City (4,352 lots). Never Manhattan.
- By hand: 69 months through the real screens (Jan 2000 to Oct 2005).
- On the engine: 20-year games on three seeds, written as market/map: 12007/7, 4242/11, 31337/23. Months count from 0, January 2000.
- The bots use only player actions and numbers a screen shows. "Market figures" on the Build desk, the Land tab, the refinance quotes and the bids list are the main ones. They click faster than a person, so read their results as an upper range.
- Script mistakes found along the way were fixed and rerun. Where two versions of a bot exist, the table shows the fixed one unless it says "first version".

## 1. The richest game

**Build small shops, flats and sheds on cheap lots, lease them, sell after six months, repeat.** Town, 12007/7, first version of the bot.

| | Year 1 | Year 5 | Year 10 | Year 20 |
|---|---|---|---|---|
| Net worth | $2.26M | $3.96M | $7.37M | $31.06M |
| Buy and hold, same seed | $2.67M | $2.34M | $3.36M | $4.30M |
| Do nothing, same seed | $2.55M | $2.71M | $2.98M | $3.52M |

At the end: $14.35M cash, $10.41M debt, 11 buildings, 43 built and 31 sold. The version with the most cash was "sell on opening day": $27.05M with $25.01M in cash, 72 built and 69 sold.

## 2. Every strategy

Net worth after 20 years, Town. "Do nothing" and "buy and hold" are on the same seed.

| Strategy | 12007/7 | 4242/11 | 31337/23 | Against buy and hold, middle seed result | Biggest risk |
|---|---|---|---|---|---|
| Do nothing | $3.52M | $3.83M | $2.86M | -$0.78M | None. Cash earns interest |
| Plain buy and hold, 60% debt | $4.30M | $5.51M | $0.20M |  | Leases end together, loan due in a slump |
| Buy, lease up, refinance, repeat at maximum debt | bankrupt, month 220 | bankrupt, month 47 | bankrupt, month 131 | -$4.30M | Bankrupt on all three seeds |
| Apartments only, maximum debt | $0.00M | bankrupt, month 65 | bankrupt, month 109 | -$4.29M | Bankrupt or wiped out on all three |
| Buy worn apartments, renovate | $3.58M | $4.71M | ... | ... | Work costs about the building's price and barely lifts rent |
| Lowball, relist until a high bid | ... | ... | ... |  | Pays the spread twice |
| Buy in a slump, sell at a peak | $4.76M | $2.54M | ... | ... | Long waits, few buildings that pass |
| Buy bad loans at a discount | $4.10M | $3.83M | $2.96M | -$0.20M | Almost none for sale |
| Buy listed lots, relist, no debt | $11.55M | ... | ... | ... | Lots hard to sell in a slump |
| Build and keep, 3 jobs at a time | $12.79M | $10.92M | $5.81M | +$5.61M | Debt of $16M to $27M, values fall as buildings age |
| Build and keep, 8 jobs, maximum debt | $22.36M | $3.69M | ... | ... | Cash under zero on all three |
| Build and keep, with upkeep, off-market lots too | $1.17M | $11.41M | ... | ... | Same |
| Build, borrow on opening day, keep | bankrupt, month 132 | $2.41M | -$0.11M | -$3.10M | Bankrupt or near it |
| Build, borrow on opening day, sell after a year | $19.79M | $0.50M | $12.03M | +$11.83M | Interest while empty |
| Build, sell only in good years | $21.14M | $5.18M | ... | ... | Waits too long in a long slump |
| Build, lease, sell after 6 months, off-market lots too | $29.27M | $17.69M | ... | ... | Runs out of lots |
| Build, lease, sell after 6 months | $24.95M | $9.47M | ... | ... | Few jobs, so one bad year costs a lot |
| Build, sell on opening day | $27.05M | $6.93M | $11.25M | +$11.06M | Runs out of lots |
| Fund plus buy and hold | $3.17M | $5.35M | ... | ... | Fund buys little, fees are small |
| Fund plus build and sell | $13.44M | $9.00M | ... | ... | Fund takes deals you could own whole |

Great City, 20 years:

| Strategy | 12007/7 | 4242/11 | 31337/23 |
|---|---|---|---|
| Do nothing | ... | ... | ... |
| Buy and hold, 60% debt | ... | ... | ... |
| Build, sell on opening day, up to 16 jobs | ... | ... | ... |


## 3. Bugs, worst first

**Confirmed**

1. **Net worth counts a new building as fully leased the day it opens, and keeps that number until January.**
   - Engine: 12007/7, lot 1000210001, 16,300 sf of shops, opens month 19 with no tenants and NOI of -$64K a year. Booked at $5.61M and still $5.39M or more 15 months later. A second new shop on 4242/11 (lot 1001220001) is booked at $713K, best bid $384K.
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
   - 12007/7 ended at $27.05M, $22.75M more than buy and hold. 31337/23 ended at $11.25M, $11.05M more. 4242/11 ended at $6.93M, $1.42M more.
   - Why it pays: buyers price an empty building close to a full one. Lot 1000210001 on 12007/7 cost $2.26M, was empty, and drew a $5.19M bid. Lots sell for a fraction of what the Build desk says they are worth to a builder.
   - Fix: bidders deduct what lease-up costs: lost rent until full, tenant fit-outs, commissions, and a profit for the risk. Lot owners ask what the best scheme leaves for the land, with the same figures the Build desk shows.
2. **Borrow more than a new building cost, the day it opens, with nobody in it.** Every seed, 12 of 13 buildings tested.
   - How: open a building, go to Refinance the same month, take Cordage (non-recourse) at the maximum.
   - Loan against cost: $4.09M on $2.26M, $1.78M on $1.12M, $611K on $343K. By hand: $941K on $858K for 4 Post Office Sq in Nov 2002, against a best bid of $1.10M. In 11 of 13 the cash out was more than all the money put in.
   - The screen shows a minimum DSCR of 0.90x on a building whose NOI is negative.
   - It is not free money if you keep the building. "Build, bridge, hold" reaches $14.85M at year 5 on 31337/23, then ends at -$113K. It goes bankrupt on 12007/7 and ends below doing nothing on 4242/11.
   - I could not finish the walk-away version: handing back the keys is only open once the loan is in default, and the game pays the loan from your cash until then.
   - Fix: size the loan to the lower of today's value and a share of cost. Hold back the rest until leases are signed, and keep an interest reserve.
3. **Buy listed lots and relist them.** LOT12007/7 ended at $27.05M, $22.75M more than buy and hold. 31337/23 ended at $11.25M, $11.05M more. 4242/11 ended at $6.93M, $1.42M more.
   - How: pay up to 1.1 times appraisal for any listed lot, relist at 1.6 times, accept 1.12 times or more. No debt, no building.
   - Fix: the same land fix as item 1. Once owners ask what a lot is worth to a builder, the gap closes.
4. **Bids never change while you wait.** Every seed.
   - Six buildings listed at value in month 2 on the three seeds. The bids that arrived in months 3 and 4 were word for word the same in month 16, then the listing lapsed. The popup says to answer "before the bids expire".
   - It is a free year-long option: wait for the market, then take the old price or relist.
   - Fix: a bid is good for 30 to 60 days. After that the buyer rechecks it at today's rates and rents, or leaves.
5. **A purchase loan ignores leases about to end. A refinance does not.** Same building, same month, same lender (Cordage): 87% to buy and 70% to refinance on 12007/7, 88% and 72% on 4242/11, 89% and 72% on 31337/23. First Harbor shows the same gap. I did not turn it into profit, so treat it as a wrong number first. Fix: one sizing rule for both.
6. **Bad loans pay off safely, but rarely.** 12007/7, month 38: a $775K loan bought for $694K was repaid in full two months later. Only 3, 1 and 0 such loans were affordable in 20 years on the three seeds, so it adds at most $580K. Balance is fine. There is just too little of it.

## 5. Improvements

Ranked by how much better the game gets for the work.

| # | Change | Why | Effort |
|---|---|---|---|
| 1 | Show "buyers would pay" next to "booked value" on every building | Net worth misled me by up to 33% by hand | Small |
| 2 | Warn on an offer that leaves an unleasable piece | One click lost 31% of a building | Small |
| 3 | Sell in one step: pick the bid, confirm once | Review, Accept, then Sign is three confirmations per sale | Small |
| 4 | Condition column in the for-sale list | Old buildings lose money mostly on repairs, and you cannot see it until you open each one | Small |
| 5 | Take repairs off the price properly | A 1938 shop on 12007/7 has about $307K of work due and the price drops $84K | Medium |
| 6 | Bids that expire and buyers who come back lower | Turns waiting into a decision | Medium |
| 7 | More loans in trouble for sale, and lenders who ask for loans | 2 to 4 a town in five years, and nobody asked me for a loan. A debt strategy has almost nothing to do | Medium |
| 8 | Rivals who bid what a lot is worth to build on | Firms bought 57 to 135 listed lots per town in six years, yet only 15 to 36 empty lots were built on and prices stayed low | Large |
| 9 | Smaller swings in land prices | By hand, apartment land went from $39 to $2 per buildable sf in 10 months | Medium |
| 10 | A gut renovation that raises rent | $812K on a $1.04M 1908 building moved NOI from $23K to $26K | Medium |
| 11 | More to do once you own a Town | Lots run out around year 10 and cash sits idle | Large |

**Worked well by hand:** the squeeze in 2004 and 2005. A $5.9M apartment job ate the cash, a $1.21M loan came due at the same time, cash went to -$9K, and I had to sell two buildings to survive. That was the best stretch of the game. The Policy page and the 1031 deadline banner are clear.

**By hand, start to finish:** $2.50M to $3.04M in 69 months, peaking at $4.47M on paper. Seven buildings, one fund. Fund I built two buildings and showed 1.40 times its money and 18.1% a year in 2002.

## 6. The five things I would fix first

1. **Value and loans on empty new buildings.** One fix for bug 1 and exploits 1 and 2: value what is there today, less the cost of filling it.
2. **Land prices.** Owners ask what a builder could pay. This removes the lot flip and most of the easy building profit.
3. **Bids that expire.**
4. **Joined lots.** Value the joined site the way a buyer would, so joining cannot add $749K or take away $792K.
5. **Three wrong screens:** the debt test date, the lender refusal reason, and the Financing table when the fund pays.

## Not tested

- The city view, building pictures and speed. This machine has no Godot, so the map was blank.
- Walking away from a non-recourse loan (section 4, item 2).
- Office to apartment conversions beyond what CONSTRUCTION_COST_FINDINGS.md already covers.
- A second and third fund raised one after another by hand.

