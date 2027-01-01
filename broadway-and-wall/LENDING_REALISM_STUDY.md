# Lending in Broadway & Wall: what is real, what isn't, what to fix first

The study changed no game code. What has been built from it since is listed under "Built so far". Measured 2026-12-22 on main at `fcba697`, random crises off: ten 20-year games, seven City and three Great City. No Manhattan map. The one later change on main (#1907, land contracts) touches no lending file and is not in these numbers.

## What you would notice

- **In a bad year your loan gets smaller, but its spread doesn't rise.** In life the spread is the first thing banks raise.
- **The riskiest lender is often the cheapest.** Cordage lends 89% of value and still has the lowest rate on a $20M office in 44% of months.
- **Banks hardly matter.** They hold 2 to 13% of mortgages. In life, 38%.
- **A maturing loan is rarely a threat.** 96 to 97% of competitors' loans renew whole, in good years and recessions alike.
- **A clean record earns you almost nothing.** A bad one costs real money.
- **Your own loan can hurt you by mistake.** Eight bugs are listed below.

## The seven answers

### 1. Who lends?

Nine lenders. Their terms really differ. Their behavior mostly doesn't: they stop for the same reasons and foreclose on the same clock.

| Lender | Money from | Lends on | Loan size, day one (upper limits bind only you) | Most it lends | Average rate, year 5 |
|---|---|---|---|---|---|
| First Harbor, local bank | Deposits | Any building, land | Up to $6M | 82% | 6.50% |
| Alden, savings bank | Deposits | Any building, nearly all construction | $2.5M to $25M | 85% | 6.36% |
| Bowline, national bank | Markets, parent | Larger buildings | $8M to $120M | 80% | No loans left |
| Tidewater, local bank | Deposits | Land, construction | Small | 75% of cost | 7.09% |
| Pelican, life insurer | Priced off company bonds | Safer buildings, 15 years | $4M and up | 68% | 6.18% |
| Ashford, life insurer | Same | Safer buildings, 10 years | $3M and up | 73% | 6.29% |
| Keystone, agency | Agency bonds, flat 0.20 over the ten-year | Apartments only | Any | 85% | 6.13% |
| Meridian, conduit | Flat 0.30 over the ten-year | Larger buildings, 10 years | $10M and up | 85% | 5.74% |
| Cordage, debt fund | Flat 1.10 over the short rate | Most buildings, 3 years, floating | Any | 92% | 6.68% |

A lender stops when its capital falls under about 60% of its target, or when thin margins, bad loans and lost deposits add up to the same. Meridian also stops when the national credit window drops under 0.6.

### 2. How does a lender decide?

It appraises the building, then lends the smallest of: a share of value, what the income covers, and what a minimum yield allows. The rate is cost of money, expected loss, running cost and return on capital, trimmed to just beat the runner-up.

| | Good loan: 73 Coenties Slip, apartments | Bad loan: 243 Liberty Ave, office |
|---|---|---|
| Request | $17.7M purchase, appraised $18.5M, 8 quotes | $52.8M purchase, appraised $45.2M |
| Loan | Alden, $11.5M at 6.49%, 7 years, sized by income | Cordage, $38.9M, 3 years, floating |
| Covenant | Income 1.29 times payments, same as it was sized at | Income 0.72 times payments on day one |
| Monthly checks | Failed the first test after principal started, at 57% of value. $1.1M paid down over six months | Two tenants left, then a cash sweep |
| Maturity | Renewed itself: Keystone, $9.5M at 5.74% | Best new offer $23.4M against $38.9M owed |
| End | Fine | Lender took it at $43.1M and wrote off $3.5M |

Appraisal, approval and closing happen in one click. The appraisal is free.

### 3. How do lenders compete?

On today's rate alone, among lenders willing to write the whole loan. The lowest rate wins, even by a hair. Speed, relationship, recourse, fees and prepayment cost play no part when a competitor or private owner chooses.

| Lender | New loans | Why |
|---|---|---|
| Cordage | 41% | Its floating rate is compared with fixed rates as if they were the same. It is charged nothing for its own capital |
| Meridian | 30% | Its cost of money ignores the bond market |
| Keystone | 13% | Apartments only |
| Banks | 11% | Usually dearer than Meridian |
| Life insurers | 5% | Lose to Meridian on rate |

**Bowline is dear, not starved.** Meridian can write 93 to 95% of the same loans for 0.76 to 0.95 points less. Bowline had no losses and plenty of capital. Its old loans ran off, it won almost none back, and its deposits then shrank with its book.

### 4. What moves the credit market?

| Link | Status | What I found |
|---|---|---|
| Economy → interest rates | Works | |
| Economy → national credit window | Works | But it hears only unemployment and rates. Lender losses never reach it |
| Bond market → Meridian's and Cordage's cost | **Missing** | Banks and insurers have this link |
| Deposits → lending | **Backward** | Deposits follow loans, so a bank never runs short |
| Losses → bank capital | **Weak** | Capital takes 27% of a loss. The other 73% is booked nowhere |
| Capital → standards | **Weak** | Five of nine lenders are refilled by a parent in one month, no limit |
| Standards → loan size | Works | |
| Standards → loan rate | **Missing** | A scared lender lends less at the same spread |
| Loans → building bids | **Weak** | Bids are worked out from three lenders of nine |
| Credit → building prices | **Weak** | Reaches prices only through buyers who borrow, and barely |
| Credit → construction → vacancy → rents | Works | |
| Recession → building income | **Very weak** | A typical building's income never fell more than 1.5% in a year. Not a lending fault, but the main reason defaults stay low |
| Income → missed payments → losses | Works, cushioned | Investors always answer a capital call. Without that, 90-day defaults go from 0.34% to 2.9% a year (one town) |

**Dice:** none in a quote or a missed payment. Chance does set construction overruns, resale prices after foreclosure, how long a failed lender stays gone, extension length, and a monthly push of up to 0.30 points on the ten-year.

### 5. Over 20 years, does credit really cycle?

It tightens and recovers. It never seizes up.

| | Game | Real life |
|---|---|---|
| Very tight | 11% of months. 1 to 4 spells a game, 4 to 24 months, typically 9 | 40% or more of banks tightening in 18% of quarters since 1990 |
| Set off by | Rising national unemployment | Also losses, funding and fear. Three of seven spells had no recession |
| Bond market | Shut once in ten games, 12 months | CMBS fell from $230B (2007) to $3B (2009) |
| New loans, year after | Not clearly lower | Down 52% from 2021 to 2023 |
| Construction starts, year after | About 20% below normal | Apartment starts down 13% |
| Office rents, year after | Down about 3% | Not checked |
| Building prices | Office value down about 3% in the year after | Down 39% in 2007 to 2009, 13% in 2022 to 2024 |

### 6. What does it mean for you?

One apartment building, same income plan, quoted to you on five dates. Rates, prices and lenders all move together.

| | Easy | Normal | Tight | Very tight | Tightest |
|---|---|---|---|---|---|
| Best ordinary loan | $16.9M at 4.74% | $15.3M at 5.90% | $13.6M at 5.95% | $11.9M at 6.81% | $11.6M at 7.29% |
| Alden, 7 years fixed | $14.3M at 5.18% | $12.9M at 6.34% | $11.3M at 6.59% | $10.6M at 6.71% | $10.4M at 7.21% |
| Cordage | $22.0M at 6.79% | $18.3M at 6.62% | $19.0M at 6.37% | $21.1M at 6.17% | $17.6M at 4.84% |
| Lenders quoting | 8 | 8 | 8 | 6 | 6 |

- **Most of that is interest rates.** Hold rates and prices still and the best loan only goes from $15.5M in an easy year to about $13.8M in a tight one.
- **Maturing loan:** small risk. It renews by itself if any lender covers it. In the tightest month I played, 3 of 12 quotes did.
- **Track record:** 30 clean loans cut the rate about 0.01 points. One building handed back costs 0.25 to 0.6.

### 7. What is realistic, and what matters most?

| Real | Not real |
|---|---|
| How a loan is sized | Who holds the debt |
| How a bank builds its rate | Cordage's and Meridian's prices |
| Normal-year defaults | Bad-year defaults, spreads and prices |
| Smaller loans in a tight year | Cordage lending 89% through a crunch |
| Slow, costly foreclosure | Choosing a lender on rate alone |

What matters most when you play: which lender is cheapest, and whether a crunch makes money dear and buildings cheap. Both are off today.

## Game against real life

| | Game | Real life | Source |
|---|---|---|---|
| Mortgages held: banks | 8% at year 5, 6% at year 20 | 38% | [MBA](https://www.scotsmanguide.com/news/commercial-and-multifamily-mortgage-debt-plows-past-5-trillion-in-the-first-quarter/) |
| Conduit | 37%, 44% | 13% | Same |
| Agency | 19%, 17% | 23% | Same |
| Life insurers | 15%, 6% | 15% | Same |
| New loans: debt funds | 33 to 58% | 14% | [CREFC](https://www.crefc.org/common/Uploaded%20files/Learn/CREFCFinanceData/2026%20MarketMetrics/CREFC%20MarketMetrics_7-17-26.pdf) |
| New loans: banks | 5 to 13% | 35% | Same |
| Conduit spread | 1.5 to 1.6 points | 2.64 | [Fed study, 2012 to 2017](https://www.federalreserve.gov/econres/feds/files/2019079pap.pdf) |
| Debt fund against a bank | Cheaper in 58% of months | Dearer by 0.4 to 3.3 points | [BXMT](https://www.boardroomalpha.com/sec/bxmt-10-k-2026-02-11-0001061630-26-000009), [TRTX](https://www.webull.com/news/15821339731546112), several others |
| Debt fund, share of value | Up to 89% | 65 to 70% | Same |
| Typical loan, share of value | 28% (competitors) | 56 to 65% | Fed study |
| Banks widening spreads when they tighten | No | First thing they do | [Fed survey, Feb 2009](https://www.federalreserve.gov/boarddocs/SnLoanSurvey/200902/fullreport.pdf) |
| Behind on payments, normal | 0.5% | 0.7 to 1.2% | [Fed](https://www.federalreserve.gov/releases/chargeoff/delallsa.htm) |
| Behind on payments, tightest months | 1.1% | 8.8% (2010), 12% (1991) | Same |
| Bank losses a year, recession | 0.7%, partly inflated by bug 8 | 2.3% (2009, 2010) | [Fed](https://fred.stlouisfed.org/series/CORCREXFACBS) |
| Alden's construction loans against capital | Over 100% in 1 month in 10, peak 267% | Examiners step in at 100% | [Fed guidance](https://www.federalreserve.gov/boarddocs/srletters/2007/SR0701a2.pdf) |

Other sources: tightening [1](https://fred.stlouisfed.org/series/DRTSCREL) [2](https://fred.stlouisfed.org/series/SUBLPDRCSN), prices [Fed](https://fred.stlouisfed.org/series/BOGZ1FL075035503Q), CMBS issuance [CREFC](https://css.crefc.org/uploadedfiles/CMSA_Site_Home/Industry_Resources/Research/Industry_Statistics/CMSA_Compendium.pdf). **Weak spots:** debt fund numbers come from two big public lenders and rate sheets. The link from tightening to starts leans on 2007 to 2009.

## Your head start, checked

| Your note | Now |
|---|---|
| 3,715 loans, $10.6B | Great City: 3,669 to 3,849 loans and $10.6B to $14.4B at year 5; 3,793 to 3,896 and $12.6B to $18.0B at year 10; 3,796 to 4,114 and $21.4B to $29.9B at year 20. City: about 1,000 loans, $3.2B to $5.7B |
| Banks 13%, conduit 35% | Same problem in every town, and it grows. Counting credit lines, banks hold 21% at year 5 and 14% at year 20 |
| Bowline shrinks | Yes, in every town. See answer 3 |
| Debt fund priced too close to a bank | Yes. By year 20 it was the cheapest lender in one Great City, at 5.12% |
| All expect the same losses on day one | Yes. A lender that never makes a type of loan keeps the starting number for good |
| 4 in default, 59 in workout | Looks like a January count. Competitors pay a year of income tax that month and hundreds of loans go one payment late, then recover. A recession only moves late loans from 0.7% to 1.0% |

## What to improve, in order

I tested the parts marked **tested** on a private copy of the engine, 20 years each. With the switches off it matched the game exactly.

| # | Fix | You would notice | Why it's real | What else changes | Risk | Month speed |
|---|---|---|---|---|---|---|
| **1** | **Charge Cordage for its capital, compare floating and fixed loans fairly, let banks' floating loans compete.** Tested. You OK'd this on 2026-12-22 | Cordage goes from one of the cheapest to the dear fallback, up 1.4 to 1.6 points | Debt funds cost more than banks in every source | Its new loans fall from 45 to 25% and 58 to 20% | Tight spells get milder: very tight months fell from 33 to 0 and 31 to 1. Ship it with 2 | No change I could measure |
| **2** | **Make a crunch raise rates.** Meridian's and Cordage's cost follows the bond market (tested). Every lender prices in losses it sees coming (not tested) | Quotes jump in a bad year, Meridian first | Wider spreads are what banks change first | Meridian's spread reaches 2.3 to 2.6 points. Its new loans fall to 5 and 9%; agencies and insurers pick them up. The tested part adds only about 0.24 points per point of unemployment, so the untested part has to carry the crunch | Meridian ends up a little too small, so it needs the real CMBS spread | No change I could measure for the tested part |
| **3** | **Let credit reach building prices.** Buyers bid with the loan they can really get that month, from any of nine lenders. Not tested | Fewer bidders and lower prices in a crunch. Cash buys well | Prices fell 39% in 2007 to 2009 | Prices, sales, starts | Largest effect on prices. Adding bond spreads to buyers' required return, a simpler idea, did almost nothing | The one to watch: bids are a busy part of the month |
| 4 | Losses hurt the lender that made them: fix bug 8, and let a bank take its whole loss (your open choice). Tested in the weakest town | Your local bank can really fail | Real banks bear all of it | Fixing the bug cut bank write-offs from $247M to $168M and stopped both failures. With whole losses, Tidewater fails 6 times, no one else | Tidewater is too small to survive | Not measured, likely none |
| 5 | Borrowers weigh more than rate: prepayment cost, recourse, speed, current lender | Banks come back, and you have reasons to pick one | Losing on rate by 0.25 costs a real lender 7 to 12 points of share, not every loan | Banks reach 27 to 35% in a paper replay. Fixes 1 and 2 alone leave them near 15% | Partly new. Your call | Small, not measured |
| 6 | One rulebook: loan caps, lender's spare capital, last-resort loans and free extensions the same for you, competitors and owners | Others get turned down too | | More forced sales | Some owners fail who don't now | Small |
| 7 | Covenants set below the level a loan was sized at | A good loan stops failing its first test | One real 2015 deal sweeps cash at 1.10x on loans made at 1.66x and up | Fewer sweeps | Makes your loans easier | None |
| 8 | A clean record and a long relationship improve your terms | Loyalty pays | Real numbers still needed | Your quotes | Must be earned, not a bonus | None |
| 9 | A credit page: lending standards over time, your building's quote now against last year, who left and why | You see it coming. 6 of 21 tight spells had no story, the rest up to 7 months late | | Screens and news only | Low. Pays off most after 2 | None |
| 10 | Loan minimums tested on the loan asked, and not outgrowing the town | Bowline and Meridian still quote you in year 20. Today they refuse 93 to 95% of mid-size buildings in two of three towns | | Meridian loses its smallest loans | Low | None |
| 11 | Alden's construction loans held to Alden's own spare capital | Builders get turned away in booms | Examiners look at 100% of capital | Fewer starts at the peak | Starts fall | None |

### Built so far

Six generated cities, 20 years each, before and after.

| Row | What changed | What it did |
|---|---|---|
| 1 | Cordage is charged for its investors' money. Every loan is weighed over its own benchmark, by you, competitors and private owners. The local banks' and the agency's floating loans compete | Cordage was the cheapest lender in 50% of months and is now in none. Its share of new loans falls from 35 to 57% to 15 to 31%. Banks' rises from 4 to 14% to 11 to 18%. Fewer loans are written, 5 to 25% less by value |
| Bugs 1 to 6 | Your own loans: a loan kept current on a default costs 1.15 payments, not 2.15. A cure pays what the failed test needs, on the payment that test read, and pays only when it clears the breach. "Ask me" pays nothing by itself. A loan coming due is refinanced for what a lender will write and you pay the gap. Your rate limit on renewals is kept. An extension's higher rate stays on a floating loan. The portfolio facility follows the same rules | Seed 4242, 40 saved months: 22 cures paid in full ($3.37M) had still failed, now none. Two maturing loans that had taken $1.45M and $1.56M of cash now take $104K and $241K. Competitors and prices do not move |
| 9 and bug 7 | A credit page on Capital, Lenders: standards over time, your best loan now against a year ago with what changed it, and what each loan due within two years would renew at. News the month lending tightens or eases, naming who pulled back and why. The one-borrower limits shown are the ones the engine uses | Stories come 0 months late; they came up to 7 months late or never. First Harbor's limit read $25.2M and is $16.6M, Alden's read $73.7M and is $43.6M. No rate, loan or price changes |
| 2 to 8 and 10 | Rates follow what each lender's own money costs and the losses it sees coming. A bid uses the largest loan really on offer that month. Losses stop at the debt, and a bank also bears its other loans' losses. A loan is weighed all in. One rulebook for you, competitors and private owners. Coverage tests by kind of lender. A tenth of a point off at a bank you already borrow from. Minimums on the loan asked. How each works, with sources: `BANKING.md`, "How lenders price, size and lose" | Table below |
| 11 | Not built. Holding the four construction lenders to their spare capital took building from 19.0M to 11.9M sf in two test cities: the game has only those four, and no way for a bank to share a large loan with others, as real banks do | |
| 11, built 2026-12-31 | A local bank sells other banks what its limit and its capital do not let it keep, for you, competitors and private owners. What it has promised on buildings going up counts against its capital (`BANKING.md`, One rulebook) | Four towns, 70 years, a player that borrows. Local banks write 42% of new loans by value in years 21 to 40 (19% before) and Bowline almost none (7% before). Construction loans begun: 497 in years 1 to 20 (488 before), 201 in years 21 to 40 (251), 130 in years 41 to 60 (178), 95 in years 61 to 70 (67). The fall is not builders turned away: played on for ten years from the same saved towns, these rules begin 62 loans where the old ones begin 49, and 93 where they begin 91. Why the towns differ by then was not found. Local banks' capital ends at $3.3M in 2000 dollars (25.7M before): they shrank before too, and Alden was held up by construction loans of up to 28 times its capital |

### What rows 2 to 8 and 10 did

Five generated cities, 240 months each, on main of 2026-12-23. Averages.

| | Before | After |
|---|---|---|
| New loans: banks / agency / insurers / bonds / debt fund | 15 / 23 / 6 / 33 / 23% | 39 / 31 / 3 / 15 / 12% |
| Largest loan on a small office, easiest and tightest year | 86 / 86% of value | 88 / 82% |
| Cheapest rate over its benchmark, same years | 1.68 / 1.80 points | 1.87 / 2.03 |
| Debt fund's rate | 7.93% | 6.79% |
| Months tight / very tight, of 240 | 47 / 20 | 23 / 6 |
| Behind on payments, average / worst month | 0.60 / 3.8% | 0.67 / 4.7% |
| Written off | $195M | $107M |
| Test office, year 20 | $29.6M | $30.5M |
| Worst three-year fall in its value | 23% | 26% |
| Building starts | 10.8M sf | 11.3M sf |
| Building sales | $15.8B | $14.9B |

**What got worse:** credit is tight about half as often, and very tight in under 3% of months, where in life 40% or more of banks were tightening in 18% of quarters since 1990. A good part is the debt fund, which used to pull back when long rates jumped though its own lines follow the short rate.

**Two corrections to this study.** Row 4 said a bank should take its whole loss. The capital a bank shows here is its property loans' 27% share of the whole bank's, so 27% of a loss was right; what was missing was the bank's losses on its other loans. And competitors paid no charge for paying a loan off early until row 5 was built.

### What fixes 1 and 2 did

New loans over 20 years, two City games (seed 777 / seed 1), one run each.

| | Now | Fix 1 | Fixes 1 and 2 | Real, 2025 |
|---|---|---|---|---|
| Banks | 12 / 5% | 15 / 13% | 16 / 13% | 35% |
| Agency | 10 / 9% | 19 / 18% | 33 / 25% | 23% |
| Life insurers | 4 / 5% | 6 / 11% | 17 / 31% | 10% |
| Conduit | 28 / 24% | 36 / 37% | 5 / 9% | 18% |
| Debt fund | 45 / 58% | 25 / 20% | 29 / 21% | 14% |
| Cordage's average rate | 6.33 / 7.39% | 7.95 / 8.80% | 8.03 / 8.83% | |
| Best bank fixed rate | 6.41 / 9.07% | 6.46 / 9.19% | 6.52 / 9.07% | |
| Very tight months | 33 / 31 | 0 / 1 | 0 / 0 | |

### My first three: 1, 2 and 3, in that order

1 makes it matter who you borrow from. 2 makes a bad year cost you. 3 makes that bad year a chance to buy. Fix 1 alone would make credit calmer, so 2 should follow right behind it.

**One thing outside lending:** recessions barely touch building income. Until they do, defaults will stay low whatever we fix here.

## Bugs, whatever you pick

| # | Bug |
|---|---|
| 1 | "Pay monthly" on a defaulted loan charges 2.15 times the payment. The screen shows 1.15 |
| 2 | A covenant cure paid in full can still fail on rounding: 30 of 66 did. Already on the open list |
| 3 | Automatic cures spend all your cash even when it can't fix the breach. "Ask me" is ignored once a default file opens |
| 4 | If a maturing loan is short, the game pays off the whole loan from your cash before trying just the gap, and charges a new-loan fee anyway |
| 5 | Auto-renewal can move you into Cordage's floating loan. The "unless the rate rises by more than" setting does nothing |
| 6 | An extension's higher rate on a floating loan is shown but never charged |
| 7 | The lender page shows wrong one-borrower limits for all nine lenders |
| 8 | A lender can lose more than it lent: Alden was charged $30.4M on a $2.8M loan. The private owner's leftover equity vanishes too |

## New mechanics

**Owner said no on 2026-12-22. Don't propose these again:**

- Extension options agreed up front
- Taking over a seller's loan
- Loan approval and rate lock before closing
- Negotiable loan terms
- Lender-held reserves
- Renovation money paid in stages
- A servicer for Meridian loans

Not decided: a paid appraisal, lenders selling bad loans to each other.

## The earlier plans

| Plan | Finished | Dropped, not proposed again | Still open |
|---|---|---|---|
| BANKING.md | Loan book, pricing rule, covenants | A cash account for banks. Foreclosure on a covenant breach while you still pay | |
| BANKING_COMPETITION_PLAN | One shop for all borrowers, runner-up pricing, private owners under real limits, insurers priced off company bonds, Bowline's funding | Second-price auction, a higher $20M floor, capping the yield curve, changing the loss loop | Building-type limits, conduit priced off bonds, insurers' allocations |
| LENDER_APPRAISAL_PLAN | Dated appraisals, one value for all lenders | Each lender appraising for itself. Net worth on live value | Yearly review of competitors' loans |

## Not tested

- The second half of fix 2, all of fixes 3 and 5 to 11, and any of this on your PC.
- Trials are one run each per town, so treat small differences as noise.
- Recessions are rare in the logs (142 months), and one weak town drives most bad-year losses.
- The capital-call test was one town.
- The bad loan and the tightest maturity were played on the build just before the random crises were switched off.
- Two of the ten games share the same national economy, so that is nine different histories.
