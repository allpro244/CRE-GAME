# Economy realism audit (2026-12-22)

Question: where does the economy do things real commercial real estate would not, and which line of code causes it?

How it was measured:
- 8 small towns (economy seeds 1 to 8), 30 years each, nobody playing, on main 0b58d46. The Great City (map 20261216, economy 777) for 10 years.
- Seven readers traced the odd results to code. Two others then tried to disprove each finding: 28 confirmed, 13 partly right, 0 disproved.
- Trial fixes ran on the same 8 towns, in a scratch copy. A trial result is quoted only if it stands out from the 11 or 12 other sets of runs: any change to the rules re-rolls the town's luck, and one set of 8 towns differs from the next by chance alone.

"Feel" means a player would notice the change.

**Decided by the owner (2026-12-22):** fix rows 1, 4, 5, 6, 7, 8, 11, 12, 13 and the funding part of row 3, each merged once measured. Row 2 after row 1, its effect on rents shown to the owner before it merges. Row 9 and the pricing part of row 3 wait for the land study. Row 10 is not built (the owner again, 2027-01-01: "Private owners can do nothing but sell. That's a rule"). Rows 14 to 30 are clear faults and need no decision (18 waits for 3).

**Built:** row 6, 2026-12-22, both halves (numbers in the pull request and in `LENDING_REALISM_STUDY.md`, row 1).

## Ranked: the causes that matter most

| # | What happens | Why it is not real | Cause in the code | Fix | Trial result | Feel |
|---|---|---|---|---|---|---|
| 1 | Sheds are 99% full and up to 19% of demand goes unmet, for decades | New shed firms open in trades that have no work in town. By year 30 shed firms employ 1.3 to 1.9 times what their trades want | A new shed firm's trade is drawn from the region's opening mix, not from the trades that are short (`streetmonth.rs:1181`) | Draw it from the trades that are short, as offices and shops do | Unmet demand by decade: 8.2, 17.0, 19.1% of stock becomes 0.2, 1.9, 4.5%. Vacancy in years 1 to 10: 3.6 to 5.6% | Yes |
| 2 | Shed and shop rents cannot rise past their opening level, however full the buildings are | A tenant's top rent should come from its own sales. Shed tenants break even at 2.6 to 4.6 times the rent they pay, shops at 2.1 to 2.6 | The ceiling is the opening rent carried forward (`leasereads.rs:66`), and sales are divided by wages and then multiplied by prices (`economy.rs:920`) | First use one price index for sales. Then take the ceiling from the firm's own books. Only after 1: at 1% vacancy rents could double at once | First step only: real shed rent growth in years 1 to 10 goes from -0.1 to +0.8% a year, years 21 to 30 from 0.0 to +1.1% | Yes |
| 3 | Builders sign land contracts and then do not build: 106 of 821 started (13%) | A builder signs when the scheme works and the money is there | Signing and the start value the scheme with two different sums (`firmreview.rs:313`, `breakplans.rs:140`). Of 326 due, 56% fail the second sum and 29% lack the money, a lender or a team. New builders are founded with 12 months of costs for a 19 month wait (`founders.rs:184`): 1 of 391 built its own site. Bids assume about half the equity the start asks for (`room.rs:187`) | One sum at bid, signing and start. Set the equity aside at signing. Found a builder with the money its site needs | One sum alone: 13 to 15%, not clear of chance. The money half is untested | Yes |
| 4 | Let buildings are torn down. The town's own clearing took 71, and 51 of the 52 checked had tenants. Firms took 168, and 34 of the 35 checked had leases still running | A lease binds the owner. Tenants are bought out or the owner waits, and the mortgage is paid first | The clearing step never reads the rent roll or the loan (`citygrowth.rs:130`). A firm's plan prices the buyout and the start never pays it (`ownsites.rs:179`, `breakplans.rs:29`) | Clear only empty buildings with no mortgage, and bill the owner. A firm pays the tenants or waits | Town's clearing: teardowns in years 1 to 10 go from 4.4 to 1.8 a town. Firm buyouts: no clear change in the totals | A little |
| 5 | A firm's building changes condition when it is priced, lent on or listed | The condition is a recorded fact. One building cannot have two | The recorded number is dropped and rebuilt from the grade word and the age (`appraise.rs:326`, `listings.rs:128`, `mark.rs:46`). It is off by more than 0.05 on 69% of firms' buildings | Read the recorded number everywhere | Shed prices over appraised value in years 1 to 10: 1.13 to 1.05 | A little |
| 6 | One debt fund writes 62% of building loans. Banks fall from 35% of lending to 2 to 6% | A fund's investors want about 12% on the money it ties up, so its loans cost more than a bank's | The fund is charged nothing for its capital (`pricing.rs:99`). Banks' floating loans are left out of the comparison | Charge the fund its own existing ratio. Let banks' floating loans compete | First half only: banks' share at year 10 goes from 9.6 to 13.5% | Yes: bridge, mezzanine and private loans get dearer |
| 7 | Private firms never pay their owners. 31 of them hold $4.87B, 48% of all firms' cash | Owners take the profit home | Their payout is zero (`payout.rs:92`) | Pay out as the syndicators do. Leave out merchant builders, who really do recycle their money | Not run | Yes: fewer cash-rich bidders |
| 8 | A firm makes its final offer, the seller accepts, and the firm refuses its own price at the closing | It priced the building at that number the same month | The closing re-prices the building at the bid, not at the ask the bid was read from (`closing.rs:73`). 22 of 141 listings with an acceptable offer failed this way, 7 more because the bid forgets the loan fee (`bidround.rs:61`) | Honour the month's number. Keep the cash, team and lender tests. Count the fee in the bid | Running | A little |
| 9 | A let shed goes from $4.6M to $28M in one January while the best bid is $4.2M | A site value counts only if buyers would pay it | A building is marked at the builder's residual for its lot, a small difference between two large numbers (`value.rs:325`) | Read lot sales in their own dollars. Charge for emptying the building | Not run | Yes: net worth and credit line stop jumping |
| 10 | Private owners never buy: 0 of 13,200 sales. Their buildings fall by more than half in 30 years | They are the most common buyers of small buildings | Both bidding rounds loop over firms only (`bidround.rs:92,170`) | Let them bid | Not run. Close to a new mechanic | Yes |
| 11 | Private owners never borrow more on a building that has gone up | They refinance as firms do | Growth is left out of their sum, unlike the firms' (`streetloans.rs:59,682`) | Use the firms' sum | Queued | A little |
| 12 | The player's tenants renew on a dice roll | A tenant compares staying with its other options, as every other tenant in town does | `leasingmonth.rs:673`, `leasedesk.rs:341` | Price the service and condition into the space, then let the tenant choose | Not run | Yes |
| 13 | Land a firm buys sits unread for exactly 12 months, then the starts come all at once | Builders plan before they close | The first review waits for the yearly one (`ownsites.rs:80`) | Review at purchase, with the existing 19 month planning time | First half only (no planning time): shed starts in years 1 to 10 go from 0.68 to 1.55% of stock a year | A little |

## Clear faults a player would hardly notice

| # | What happens | Cause | Fix | Trial result |
|---|---|---|---|---|
| 14 | 8.9% of firms' loans are behind every January, against 1% in summer | A year's tax is taken in one bill, before owners are asked for money (`firmend.rs`, `stress.rs:196`) | Quarterly tax, as the law has it. Ask the owners first | January: 8.9 to 1.1%. Built in #1993 |
| 15 | REITs pay nothing in 272 of 573 years. REITs, pensions and core funds pay company tax | `payout.rs:86`; `firmend.rs`, `firmbills.rs:206` | Pay while building, tax only what is kept | 30 of 582 years. Payouts go from 9 to 42% of income |
| 16 | An estate sold two offices worth about $30M each for $0.7M and $1.7M | Interest on the whole tax bill is charged against every building (`holderfloor.rs:259`) | Charge each building only its own share, up to the due date | Running |
| 17 | The office rent index climbs in months when nobody new signs | It falls back to renewals, which sit 8.5% higher (`econ.rs:303`) | Let the index stand | Does not calm the office cycle |
| 18 | "Building pays" is read from builders who cannot fund it | `devfeas.rs:78,140` | Add the equity test | Explains about a quarter of the empty signal |
| 19 | Your offer is ignored when a higher bidder falls through | `reviewtape.rs:479` | Go back to you | Only happens in play |
| 20 | Builders rank sites by profit times cheque, not profit per dollar | `firmreview.rs:357` | Divide by the site's own cheque | Hardly moves the town |
| 21 | A bank's loss comes back the next month | `lenders.rs:521,530` | Net the loss once | No bank fails either way |
| 22 | Firms take mortgages under $100,000 | The minimum is read only for the player (`closing.rs:31`) | Use it for all | Queued |
| 23 | Sales are recorded with the wrong condition | The seller's record is deleted first (`buying.rs`) | Grade first | Recording only. The high sale prices in the first reading came from this |
| 24 | A firm's listing is withdrawn on another condition than its own | `listings.rs:228` | Use the listing's | Small |
| 25 | The city taxes a building by its condition on opening day | `apprmonth.rs:45` | Use today's | Small |
| 26 | Lenders read private buildings at the centre of the grade word | `streetloans.rs:277`, `holderfloor.rs:121`, `stress.rs:75`, `privatecredit.rs:137`, `firmwinddown.rs:51` | Read the recorded number | Small |
| 27 | Packages and failed firms' buildings use a second pricing model | `portfolios.rs:37`, `stress.rs:75`, `deadfirm.rs:115` | Use the rent roll | Small |
| 28 | A firm you approach states its building in good condition and hands it over worn | The approach reads the street's record, not the owner's (`leasingmonth.rs:79`) | Read the owner's record, as a listing does | Only happens in play |
| 29 | A building you sell or hand back is priced at the area's typical occupancy until the next month | Its tenants move to the town's books only at the month's update (`street.rs` sync) | The tenants stay with the building the day it closes | Only happens in play |
| 30 | Listing a lot for a build-to-suit tenant counts the area's rise or fall twice, and ten screens show that score | The month's change is added to a score that already has it (`devplan.rs`, `queries.rs`) | Count it once | Only happens in play |

## Held back

| What | Why |
|---|---|
| Buyers and builders forecast rent in opposite directions about 70% of the time | The builders' side is deliberate and documented. The owner's choice |
| 30% of shed tenants move by a coin | Three places use the same number and must change together |
| Banks' deposits follow their own lending | The trial fix moved nothing. Do 6 first |
| A renewal at the full asking rent raises the next ask | Deliberate (ECONOMY.md). Only its zero waiting time is wrong |
| Office tenants' taste for a building grows with the rent | 0.19 was derived on that basis. Look again after 1 and 2 |
| Building on listed lots showed a gain in 46 of 49 tests | A symptom of 3: few builders compete for the lots. Test again after 3, no penalty on the player |

## Looked at and sound

- Buying is no easy win. $15M over five years: all cash 3.0 to 3.5% a year, with loans -1.8 to +7.8%, buy and resell -23 to -32%.
- The bounds on cap rates (2 to 20%) never bind, and cap rates move with interest rates.
- Office vacancy near 10% fits the two years a suite takes to let. Flats behave as a market should.
- Most small lots not being worth building on is real.
- Tight sheds are mainly a small town result. In the Great City shed vacancy ran 3.5 to 8.1%.
