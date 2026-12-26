# The game's economy against real published figures (2026-12-24)

Findings only when written. The table under "The ten biggest gaps" says which are fixed since, and where.

**Verdict:** total returns, the price fall in a bad cycle, loan spreads, apartment running costs and most vacancy rates are close to real. The biggest misses a player would feel are in **selling buildings, local jobs, late loans and offices**.

## How it was measured

- Main at `c440e31`, Rust engine, nobody playing. Small town (size "Town") and Great City, seeds 1 to 10, 30 years each. Generated towns only.
- Figures are the average of the ten seeds, with the lowest and highest seed in brackets. "T" is the small town, "GC" is Great City.
- The state was read every third month, and 160 to 240 buildings per town were valued every January. Running months in bulk gave the same saved state as running them one by one (same hash after 24 months).
- The same seed gives the same national economy in both sizes, so there are ten national histories, not twenty.
- **What real places it is matched to:** T serves a region of 46,000 to 114,000 people, a small US metro. GC serves 311,000 to 803,000, a middle-sized one. Few sources publish by city size, so most real figures are US averages. A single city swings more than the nation, and I say so where it matters.
- **Years:** the game does not replay 2000 to 2030. It makes its own economy, with an average ten-year Treasury rate of 4.45%, against 3.3% in real life from 2000 to 2025. So I compare with long averages and the range across cycles, not with one year.
- **Money:** each town's price level is a random draw. Game dollars are divided by the cost index to get 2025 dollars. Shares and percentages need no conversion.
- Source marks: **[O]** I opened it. **[S]** I saw only a search extract, because the page was blocked. **[R]** taken from an earlier study in this repo.

## The main table

| Measure | Game | Real | Source | Verdict |
|---|---|---|---|---|
| **Selling** | | | | |
| Listings that sell (ordinary sellers) | T 26% (monthly check: 32%), GC 21% | About 72 to 78%: 22 to 28% are withdrawn | CoStar, US, 2017 to 2026 [S] 1 | **Far off** |
| Sale price against first ask | Middle sale 100% | 92 to 93% | CoStar, 2023 to 2025 [S] 1 | **Off** |
| Months to sell, those that sell | 4 to 5 | 5.6 to 8.6 (171 to 261 days) | CoStar, 2017 and 2026 [S] 1 | Quick |
| Buildings sold a year | T 4 to 9%, GC 6 to 11% of buildings | New York offices 4 to 12% of value or space | Devaney, 2002 to 2015 [O] 2 | Good |
| Forced sales, share of sales | T 14.5% [8 to 21], GC 7.0% [5 to 9] | 2 to 3% normally, 20% at the late 2010 peak | CoStar, MSCI [S] 1, 3 | **High** |
| **Loans** | | | | |
| Loan to value, new loans | Mean T 39%, GC 36%. By dollars T 51%, GC 47% | Mean: banks 56%, CMBS 65%, insurers 57% | Fed study, 2012 to 2017 [O] 4 | **Low** |
| Income over payments (30 year) | Middle loan 2.2 to 2.4 | 1.76 to 1.99, new CMBS | Trepp [S] 5 | Follows from small loans |
| Fixed rate over the ten-year | T 2.24, GC 2.12 points | 2.2 to 2.6 over swaps | Fed study [O] 4 | Good |
| Loan length | Banks 5 to 7 years, bonds 10, insurers 10 to 15 | Banks 6.6, CMBS 9.3, insurers 13.6 | Fed study [O] 4 | Good |
| Behind on payments, January | T 6.0% [2.2 to 15.8], GC 4.2% [1.9 to 8.0] | First quarter 6% above its neighbors | Fed, not adjusted for season, 1991 to 2026 [O] 6 | **Wrong pattern** |
| Behind on payments, other quarter ends | T 0.5%, GC 0.6% | Average 2.3%, middle quarter 1.5%, since 2000 | Fed [O] 6 | Low |
| Defaults | T 1.1%, GC 1.0% of loans a year | 16.9% over the loans' whole lives | KBRA, 1995 to 2025 [O] 7 | Plausible |
| Lost on a default | T 10%, GC 6% of the debt | 29% of all resolved loans, 50% where there was a loss | KBRA [O] 7 | **Low** |
| Written off a year | T 0.19%, GC 0.13% | Average 0.40%, middle quarter 0.12% | Fed, since 2000 [O] 6 | Good |
| Who holds loans: banks, agency, bonds, insurers, fund | T 32, 35, 13, 6, 14%. GC 44, 29, 13, 3, 11% | 38, 23, 13, 15%, rest others | MBA, 2026 [R] 8 | Insurers small |
| **Income and costs** | | | | |
| Vacancy, office | T 12.2% [9 to 18], GC 7.9% [7 to 10] | 12.6% | NCREIF, 20 years to 2025 [O] 9 | T good, GC low |
| Vacancy, shops | T 4.9% [3 to 8], GC 5.3% [4 to 8] | 7.4% shopping centers, long run | Cushman, US [S] 10 | Low |
| Vacancy, apartments | T 5.4%, GC 5.4% | 6.4%. All US rentals 8.2% (5.6 to 11.1) | NCREIF, Census 2000 to 2025 [O] 9, 11 | Good |
| Vacancy, sheds | T 4.1% [2 to 6], GC 6.6% [4 to 9] | 5.9% | NCREIF [O] 9 | Good. T falls to 2.4% after year 20 |
| Office running costs and tax, share of income | T 25%, GC 28% | 44% | BOMA, US, 2014 [O] 12 | **Low** |
| Apartment running costs and tax | T 39%, GC 43% | About 41% (income kept: 58.8%) | NAA, US, 2020 [O] 13 | Good |
| Upkeep and leasing works | T 0.8%, GC 0.8% of value a year | 1.8%, apartments 2.4% | MIT, US [O] 14 | Low by this source. Apartment upkeep per home fits one large REIT |
| **Leases** | | | | |
| New office lease | T 4.3, GC 4.7 years | 6.2 (74 months) | Avison Young, US, 2023 [O] 15 | Short, but the game's tenants are small (middle 3,500 to 3,800 sq ft) |
| Office renewal lease | 4.2 to 4.4 years | 5.0 | Same [O] 15 | Slightly short |
| Free rent, new office lease | T 5.3, GC 5.5 months | 6.7 (2019), 8.9 (2024), on larger leases | CBRE [S] 16 | Plausible |
| Offices that renew, by space | T 77%, GC 77% | 63 to 70%. One landlord's ten-year high: 81% | Piedmont, COPT [S] 17 | High |
| Shops that renew | T 78%, GC 77% | 90 to 94% | Kimco, InvenTrust, 2024 [S] 18 | Low against strong landlords |
| Sheds that renew | T 77%, GC 64% | 73 to 78% | Prologis, 2023 and 2024 [O], [S] 19 | Good to low |
| **Rent growth** | | | | |
| Apartments, a year | T 2.5%, GC 2.5%. After inflation +0.3 to +0.4% | 3.5% from 2000 to 2024 | BLS rent index [S] 20 | A little low |
| Sheds, a year | T 1.4%, GC 1.0%. After inflation -0.8 and -1.2% | No long series opened | | Not judged |
| Shops, best and worst year | T +18 and -10%. GC +27 and -14% | +4.5% was a strong US year (2022) | CoStar [S] 21 | **Jumpy**. One city moves more than the US |
| Offices, worst year | T -12%, GC -10% | US down 19% over 2001 to 2004, 10% over 2008 to 2010 | Scotsman Guide, secondary [O] 22 | Good |
| **Prices and returns** | | | | |
| Cap rate over the ten-year: apartments, shops, sheds, offices | T 1.9, 2.7, 2.6, 3.3. GC 1.1, 1.3, 1.5, 2.1 points | 2.3, 3.2, 3.4, 2.8 | CBRE, US, 2010 to 2020 [S] 23 | T good, **GC thin** |
| Total return a year, no debt | T 9.4% [7 to 13], GC 9.0% [6 to 12] | 8.4% since 1978, 7.1% over 20 years | NCREIF [S], [O] 24, 9 | Good |
| Yearly spread of returns | T 7.5, GC 8.6 points | 9.6 | NCREIF [O] 9 | Good |
| Return by type: office, shops, apartments, sheds | T 11.2, 9.2, 9.0, 10.1%. GC 9.8, 9.3, 8.5, 8.5% | 5.0, 6.3, 6.9, 10.7% | NCREIF, 20 years to 2025 [O] 9 | **Order wrong**: offices best, should be worst |
| Worst fall in value, one type | Average town: T 27 to 40%, GC 27 to 29% | 37 to 42% in 2007 to 2010 | Moody's index, through a secondary article [O] 25 | Good to mild |
| **Building** | | | | |
| Office space under construction, share of stock | T 0.43%, GC 0.13% | 1.5% over 25 years | Cushman, US [O] 26 | **Far too low** |
| Apartments under construction | T 2.1%, GC 2.3% | Not found | | Not judged |
| Building time, apartments | Middle job 17 (T), 15 (GC) months | 12 to 19 months, 20 homes or more | Census [R] 27 | Good |
| Cost per sq ft, without land, 2025 dollars | Office 363 to 388, shops 322 to 328, apartments 275 to 279, sheds 142 to 144 | See the earlier study | `CONSTRUCTION_COST_FINDINGS.md` [R] | Earlier verdict: mostly right |
| Land share of value, standing buildings | Middle building T 17%, GC 16%. All buildings together T 22%, GC 39% | About 45 to 49%, large investors' buildings. My own sum | From MIT [O] 14 | T low, GC close |
| **Town economy** | | | | |
| Local unemployment against the nation | T +3.0 points [1.7 to 5.0], GC +2.2 [0.8 to 4.3] | 226 of 388 metros within 1 point | Brookings, April 2017 [O] 28 | **Far off** |
| Job openings | Seed 1: 10% of workers while 9% were jobless | 2.2 to 4.8% from 2001 to 2019, peak about 7.5% | BLS [S] 29 | **Off** |
| **On hold by the owner** | | | | |
| Opening asking rent, 2025 dollars: office, shops, apartments, sheds | T 61, 42, 43, 15. GC 51, 37, 42, 15 | Offices 28.63 (US average, 2014 dollars) | BOMA [O] 12 | **On hold.** Low on screen, high once the price level is taken out |
| Building value over cost to replace | Middle building T 0.87, GC 0.88 | Not found | | **On hold** |

## The ten biggest gaps

Ranked by how much a player would feel them. **Confirmed** means both the number and the cause were checked. **Suspected** means the number is sure and the cause is my best reading.

| Gap | Fixed in |
|---|---|
| 1. Most buildings for sale never sell | #2024. Small towns 25% to 59% sold, Great City 18% to 54%, at 93% and 90% of the first ask |
| 2. Unemployment the nation does not have | Partly, #1992 and #2013. About 1.9 points are left in small towns and 1.0 in Great City |
| 3. Missed loan payments every January | #1993 |
| 4. Offices too cheap to run | #2036. 38% to 44% of income in small towns, 37% to 45% in Great City (BOMA: 44%). Office rents rose with it |
| 5. Too many forced sales | Partly. After #1987 to #1994: Great City 7.7% to 6.0% of sales, down on 5 of 6 maps. Small town 13.0% to 14.6%, could be luck. After #2024 small towns have one more a year, on fewer sales: 20% of sales, from 15% |
| 6. Hardly any offices get built | Small towns, yes: 0.46% of stock under way, against 0.4% in the US at the end of 2025. Office space let hardly grows in either size, so there is little to build for. Great City swings between 0.1% and 0.4% |
| 7. New loans are small | Mostly, #2036. 40% to 49% of value in small towns, 38% to 49% in Great City. The rest is what a building's income can carry at the game's interest rates |
| 8. Offices are the best investment | No longer so, once counted as NCREIF counts: after fit-outs and commissions. Third of four types in both sizes (below) |
| 9. Shop asking rents jump about | Partly, #2029. What is left is mostly how one city behaves (below) |
| 10. Great City prices leave little over a safe bond | Not fixed. On hold by the owner |

### After the fixes (#1987 to #1994, 24 December 2026)

Nobody playing, the same towns on main before the first of them (`e12beca`) and after the last. "Luck" is how often random plus and minus signs on the differences would give an average this large.

| | Town before | After | Luck, 10 seeds, 25 years | Great City before | After | Luck, 6 seeds, 20 years |
|---|---|---|---|---|---|---|
| Unemployment above the nation, points | 2.5 | 2.1 | under 1% | 2.0 | 1.6 | 3% |
| Loan balances late in January | 4.4% | 0.7% | under 1% | 2.9% | 0.6% | 3% |
| Late in other months | 0.4% | 0.6% | 28% | 0.8% | 0.6% | 6% |
| Forced, share of sales | 13.0% | 14.6% | 34% | 7.7% | 6.0% | 6% |
| Sales a year | 37 | 36 | 73% | 320 | 297 | 6% |
| Sale price a foot, inflation removed | $214 | $238 | 1% | $203 | $217 | 6% |
| Bankruptcies, whole run | 22.5 | 20.6 | 73% | 34 | 54 | 6% |
| Space started a year, thousand sq ft | 86 | 82 | 65% | 400 | 443 | 25% |

Vacancy and rents did not clearly move, but for shed rents in the Town (up 3%). The extra Great City bankruptcies are nearly all small builders with no buildings left (#1990).

### After the seller change (#2024, 25 December 2026)

Nobody playing, main at `a3a92f9` against the change, seeds 1 to 10 for 25 years and 1 to 4 for 20 years.

| | Town before | After | Luck | Great City before | After | Luck, 4 maps |
|---|---|---|---|---|---|---|
| Ordinary listings that sell | 25% | 59% | under 1% | 18% | 54% | 13% |
| Middle sale, share of first ask | 100% | 93% | under 1% | 99% | 90% | 13% |
| Months to sell | 3.1 | 2.7 | 5% | 4.0 | 4.0 | 88% |
| Building sales a year | 42 | 37 | 1% | 311 | 354 | 13% |
| Forced sales a year | 6.3 | 7.2 | 3% | 24.9 | 26.2 | 25% |
| Late loans, share of balances | 0.56% | 0.63% | 72% | 0.90% | 0.82% | 25% |
| Sale price a foot, inflation removed | $235 | $254 | 1% | $227 | $229 | 50% |

- **Cause, confirmed:** owners listed at a lowest price 8% over the best buyer, never came down to it, and each price cut used up the bidders' looks, so they dropped out. Listings ran out with good offers standing.
- **CoStar's measure is not quite this one.** It counts listings withdrawn against all listings, so one that lapses may not count. Real life could be under 72%.
- **Still off:** a sale takes 3 to 4 months, against 5.6 to 8.6. Four maps cannot show less than 13% luck.
- Measured with `tools/town-figures.mjs`, which now also gives listings, new loans, office costs and returns by type.

### After office costs from BOMA (#2036, 25 December 2026)

Main at `713e6ef` against the change, the same 14 maps.

| | Town before | After | Luck | Great City before | After | Luck, 4 maps |
|---|---|---|---|---|---|---|
| Costs and tax, share of office income | 38.1% | 44.3% | under 1% | 36.9% | 44.5% | 13% |
| Office rent a foot, inflation removed | $44.7 | $53.1 | 1% | $48.8 | $51.3 | 50% |
| Office vacancy | 12.0% | 11.2% | 14% | 8.0% | 7.8% | 63% |
| Office space under way, share of stock | 0.27% | 0.36% | 34% | 0.32% | 0.08% | 75% |
| Return on offices a year | 10.4% | 10.4% | 96% | 9.6% | 9.1% | 63% |

- The first report's 25% to 28% left out the location adjustment and the manager's fee. With them the share was 37% to 38%.
- **Rents, on hold by the owner:** up $6.70 a foot over all maps, give or take $3.90. Opening rents are set so a new office pays, and it costs $4.40 more to run. US asking rents averaged about [$33 in 2025](https://www.commercialedge.com/blog/national-office-report/).

### After ordinary loans for owners that owe little (#2036, 25 December 2026)

In the same pull request as the office costs, measured on its own: `9176d24` against this on top of it, seeds 1 to 10 for 25 years and 1 to 4 for 20 years.

| | Town before | After | Luck | Great City before | After | Luck, 4 maps |
|---|---|---|---|---|---|---|
| Average new loan to a firm, share of value | 40.5% | 49.2% | under 1% | 37.7% | 48.7% | 13% |
| New loans under 45% of value | 56% | 36% | under 1% | 60% | 36% | 13% |
| Late loans, share of balances | 0.47% | 0.42% | 31% | 0.94% | 1.14% | 38% |
| Bankruptcies a year | 4.31 | 4.16 | 65% | 7.74 | 6.92 | 25% |
| Forced sales a year | 6.9 | 6.7 | 69% | 26.9 | 25.5 | 63% |
| Building sales a year | 36 | 38 | 20% | 340 | 333 | 50% |
| Sale price a foot, inflation removed | $256 | $259 | 69% | $225 | $238 | 25% |

- **Cause, confirmed:** pension accounts, core funds and listed companies aim to owe 15% to 35% of what they own, and put that share on every building. NCREIF's owners put an ordinary loan, near 50%, on 55% of their buildings and none on the rest ([third quarter of 2026, page on leverage](https://ncreif.org/__static/jdj5jdewjhpevzdobzhqsg9drnuvmlho/3Q2026-NCREIF-Data-Review-Webinar-Slides.pdf)).
- **Still low:** real loans average 56% to 65%. Private buyers here aim at 60% to 70% and get about 50% to 55%, because buildings yield 6% to 7% while the base rate is near 6% in those towns: the lender's income test stops them.

**Returns by type, after capital spending** (the same runs, after). NCREIF takes fit-outs, commissions and replacements off its returns. The first report did not, which flattered offices most.

| | Town, before capital spending | After it | Great City, before | After it | Real, 20 years to 2025 |
|---|---|---|---|---|---|
| Offices | 10.0% | 8.6% | 8.9% | 7.9% | 5.0% |
| Shops | 10.1% | 9.4% | 8.8% | 8.3% | 6.3% |
| Apartments | 9.9% | 9.5% | 9.3% | 9.0% | 6.9% |
| Sheds | 8.6% | 7.9% | 7.1% | 6.7% | 10.7% |

- Each is give or take about half a point in small towns and a point in Great City, so third and second are close.
- **Sheds are now the odd one out:** last here, first in life. The 20 real years include online shopping's boom.
- **Office space let grows 0.0% to 0.1% a year** in both sizes. Shops grow 0.5% to 0.7% and sheds 0.6% to 0.9%. The 1.5% under way in the first table is an average over years when US office work grew. At the end of 2025 it was 0.4%, down from 0.8% a year before (Yardi Matrix, seen in search results only: the pages would not open).
- **Tried and left out:** real owners pay a renewing office tenant 63% of a new one's fit-out ([Cousins, 2025](https://s201.q4cdn.com/928444072/files/doc_financials/2025/q4/8-KEarningsReleaseEx99-1-4Q25.pdf)), the game about a third. Raising it lifted office returns to 9.5%, because buyers took the cost off the price.

### After the tenant and lease fixes (#2018, #2029, #2032, 25 December 2026)

Nobody playing, 25 years, ten small towns (size Town, built as a village) and three Great City maps, on main before the first of them (`e9208e9`) and with all three. Renewals count only the feet kept: a tenant that renews smaller has given the rest back. Three maps cannot show better than 25% luck.

| | Small town before | After | Luck | Great City before | After | Luck |
|---|---|---|---|---|---|---|
| Small shops standing empty | 20.7% | 11.0% | under 1% | 36.1% | 13.7% | 25% |
| Office space kept at a lease end | 65.7% | 64.8% | 55% | 74.8% | 72.2% | 50% |
| Shop space kept | 78.1% | 78.6% | 72% | 76.8% | 78.7% | 25% |
| Shed space kept | 71.2% | 72.6% | 36% | 61.7% | 60.1% | 50% |
| Offices empty | 13.1% | 12.0% | 11% | 8.31% | 8.29% | 100% |
| Shops empty | 4.71% | 4.68% | 96% | 5.71% | 5.31% | 50% |
| Sheds empty | 5.03% | 4.55% | 15% | 7.57% | 7.28% | 50% |
| Apartments empty | 5.09% | 5.12% | 76% | 5.55% | 5.33% | 25% |
| Office asking rent, $ | 47.7 | 47.0 | 76% | 44.9 | 49.2 | 25% |
| Shop asking rent, $ | 46.1 | 45.6 | 51% | 40.6 | 39.5 | 25% |
| Shed asking rent, $ | 12.8 | 12.9 | 77% | 12.0 | 12.0 | 100% |
| Shop rents, spread of yearly changes, points | 6.62 | 6.57 | 91% | 11.2 | 8.72 | 25% |
| Shop rents, best year | 15.1% | 13.4% | 27% | 30.9% | 21.1% | 25% |
| Shop rents, worst year | -14.4% | -12.1% | 34% | -23.5% | -14.6% | 25% |
| Office rents, spread of yearly changes, points | 7.00 | 6.63 | 41% | 6.27 | 4.49 | 25% |
| New office lease, years | 4.01 | 4.08 | 6% | 4.15 | 4.14 | 100% |
| New shop lease, years | 5.78 | 5.66 | 3% | 5.35 | 5.09 | 25% |
| Free rent, new office lease, months | 5.34 | 5.19 | 6% | 5.30 | 4.94 | 25% |
| Free rent, new shop lease, months | 3.45 | 3.48 | 81% | 3.31 | 3.17 | 50% |
| Forced, share of sales | 16.5% | 16.0% | 72% | 8.03% | 7.10% | 50% |
| Loan balances late | 0.48% | 0.75% | 22% | 1.28% | 0.84% | 50% |
| Bankruptcies, whole run | 120 | 115 | 68% | 152 | 169 | 25% |

### The sum of the changes since 24 December (26 December 2026)

Nobody playing, the same towns on every engine: 20 small towns (size Town, built as a village, seeds 1 to 20) for 25 years and 6 Great City maps (seeds 1 to 6) for 10. "24 December" is `5935d09`, its last commit. "Now" is main at `3591ccf` (#2062) with the last repair below (#2068), so #2053 is in it and #2065 is not. Six maps cannot show less than 3% luck.

| | Town, 24 Dec | Now | Luck | Great City, 24 Dec | Now | Luck | Real |
|---|---|---|---|---|---|---|---|
| Buildings sold a year | 7.1% | 6.6% | 7% | 10.0% | **11.2%** | 9% | 5.5% on average, 2% to 9% by city (Ghent, FINDINGS_TOWN_MARKET.md) |
| Forced, share of sales | 12.6% | **18.3%** | under 1% | 5.8% | 3.9% | 3% | 2 to 3%, 20% at the worst (1, 3) |
| Ordinary listings that sell | 33% | 54% | under 1% | 26% | 53% | 3% | About 72 to 78% (1) |
| Middle sale, share of first ask | 100% | 92% | under 1% | 100% | 89% | 3% | 92 to 93% (1) |
| Sale price a foot, inflation removed | $235 | $265 | under 1% | $404 | $435 | 9% |  |
| Value a foot, every building | $300 | $299 | 85% | $559 | $622 | 3% |  |
| Empty land sold, $ a foot | $47 | $60 | 20% | $275 | $277 | 94% |  |
| Office rent, $ | 59.7 | 59.9 | 93% | 79.3 | 88.1 | 3% | On hold |
| Shop, shed, apartment rent, $ | 45.7, 13.0, 42.4 | 45.1, 13.2, 42.5 | 23% or more | 58.7, 19.3, 48.3 | 59.6, 20.1, 49.3 | 6% or more |  |
| Offices empty | 10.7% | 10.8% | 87% | 9.2% | 9.6% | 44% | 12.6% (9) |
| Shops empty | 4.4% | 5.1% | 1% | 8.7% | 9.4% | 25% | 7.4% (10) |
| Sheds empty | 4.4% | 4.8% | 8% | 9.1% | 7.9% | 6% | 5.9% (9) |
| Apartments empty | 5.2% | 5.6% | under 1% | 5.2% | 5.4% | 22% | 6.4% (9) |
| Cap rates: office, shops, sheds, apartments | 8.2, 7.9, 7.6, 7.0% | 8.8, 8.0, 7.6, 7.3% | Offices and apartments under 1% | 6.4, 5.7, 5.9, 5.7% | 6.5, 6.0, 6.1, 6.1% | Shops 3% |  |
| Buildings started a year | 5.0 | 6.5 | under 1% | 39 | 46 | 6% |  |
| New buildings, share of all buildings a year | 0.9% | 1.1% | | 0.8% | 1.0% | | 1.0 to 1.2% (30) |
| Average new loan to a firm, share of value | 39% | 49% | under 1% | 36% | 49% | 3% | 56 to 65% (4) |
| Loan balances late | 0.40% | 0.43% | 65% | 0.87% | 0.56% | 9% | 2.3%, middle quarter 1.5% (6) |
| Bankruptcies a year | 0.98 | 0.91 | 59% | 0.22 | 0.18 | 94% |  |
| Firms that close owing nothing, a year | 3.1 | 2.6 | 2% | 5.9 | **9.1** | 3% |  |
| Firms that end for any reason, share of all firms a year | 16% | 14% | | 5% | 7% | | 7.4 to 10.1% (31) |
| New firms a year | 4.8 | 4.3 | 7% | 6.8 | 9.4 | 3% |  |
| Unemployment above the nation, points | 2.0 | 0.3 | under 1% | 1.2 | -0.3 | 3% | Within 1 point (28) |
| People | 76,100 | 75,100 | 3% | 2.10M | 2.08M | 6% |  |

**Which merge moved what.** The engine at each step, the same 20 small towns, first 6 years (Great City: 10 years). Steps not listed were not run on their own: #2003, #1997, #2008, #2002, #2012, #2013, #2016, #2020, #2018, #2029, #2032, #2035, #2042 and #2046.

| Building sales a year | 24 Dec | #2024 | #2042 | **#2021** | #2027 | #2036 | #2041 | #2043 | #2054 | #2047 |
|---|---|---|---|---|---|---|---|---|---|---|
| Small towns, all sales | 44.0 | 41.2 | 40.6 | **37.8** | 37.6 | 39.3 | 39.5 | 38.3 | 37.8 | 38.1 |
| Of them, never on the open market | 10.5 | 11.1 | 10.9 | **7.8** | 7.7 | 8.4 | 8.4 | 8.3 | 8.1 | 7.9 |

- **Sales fell in small towns with #2021, and mostly honestly.** Private owners' sales to firms fell in 20 of 20 towns. A firm used to see value in work on a building's parts that the owner's price left out, and rang: 446 building talks a town in 15 years, 290 since. Both count it now, so there are fewer bargains. This is my reading of the code beside the counts. Undoing it would bring the free value back, so it stays.
- **Great City never sold too few,** and sells more now, on 6 maps of 6. It is above any real city in the source.
- **#2043's 13% fewer sales did not repeat.** Played again on the code it merged onto (8 towns, 12 years): 38.1 to 37.7. It did cure something: ordinary sales went from 126% of the building's own appraisal to 104%.
- **#2021's 24% dearer land in Great City** is 10% on these maps (up on 6 of 6). Over all the changes land there did not clearly move.
- **Prices a foot are up 13% in small towns, but what all buildings are worth is not,** so which buildings sell has changed. In Great City they rose 8 and 11%, most of it before #2021. No fault was found behind it, and it waits for the owner.
- **Firms that close owing nothing: the rise is real, and no fault was found behind it.** Most are private operators that sold every building and gave the money back: 38 a map in 10 years, from 21 (3 maps), by a rule that was there before. #2021 adds 2.3 a year on 6 maps of 6, and why it does was not traced. New firms rose by nearly as many. All endings together now run at 7% of firms a year in Great City, just under real estate firms in life, and 14% in small towns, above them (31). About a third of owners who close call the business a success (32). In the game 62% of firms that end in small towns and 88% in Great City owe nothing, so too few end badly in Great City.
- **Worst now: forced sales in small towns**, 18% of sales and up in 20 of 20. Part came before #2053 (16%).

**Faults found on the way, and repaired.** Together they move nothing past luck in either size.
- What a firm that aims to owe little can pay was worked out on whether it would borrow at the seller's ask, not at the price it can reach. It was told to find in cash what it would have borrowed (`Borrows::reach`, `room.rs`).
- A private owner held out for the gain from work on its building that it never does (`does_works`, `holderfloor.rs`).
- A firm that cannot pay to rebuild a site sold it at its own books' value, up to a year old: one asked $512,000 on an appraisal of $950,000 (`ownsites.rs`).
- Owners read the land under a building at the lot's price, where the appraisal takes a builder's since #2052 (`seller_read`, `seller.rs`).

- **Appraisals of old buildings on tower lots leapt from month to month.** One unchanged shed: $3.90M, 1.19, 2.25, 1.50, 2.68, 3.39, 3.49, 2.23, 1.57, 3.37M (`city.mjs` town 0, seed 4000, lot 1000870006). An earlier version of this page blamed the lots a builder would build first. A trial showed that was a small part. What a builder can pay for a site is the little left after the cost of building, so it moves several times over with each month's rents, yields and queue for crews. Every lot's own price is kept for that reason: it moves half way to new evidence in a year (`tick_land_kept`, `apprmonth.rs`; Geltner 1993, Quan and Quigley 1991, Genesove and Mayer 2001). #2052 read the builder's price past that rule. The site under a building now keeps it too (`siteKept`). Leaps over 15% in a month on an unchanged building, for every 1,000 building months: 1.02 to none in 10 small towns over 6 years, 6.37 to 0.20 in 2 Great City maps over 3. What moves an appraisal now is a tenant, rents, yields, costs or a land sale.

**Found and not fixed**
- **A lender can lend on a site no builder would pay for any more.** The site follows the evidence slowly, so its price can stand above what a builder pays today. Buildings appraised over 25% above that: 2.9 in 1,000 at any time in small towns and 4.1 while unemployment climbs; 6.2 and 4.8 in Great City. Half last 3 months or less, 9 in 10 under a year, the longest 42 months. The middle one is appraised 34 to 43% above the most anyone would pay. Nobody can sell at that price, because a firm bids what the building is worth to it. A loan is also held to the building's income, which is small here, so the middle one could borrow 26 to 46% of what the best buyer pays. It could borrow more than any buyer pays in none of 443,000 readings in 8 small towns over 25 years, and in 21 of 588,000 in 3 Great City maps over 12, by $552,000 at the worst. None of the 21 came while unemployment was climbing.
- **Buyers' money, not their view of a building, stops half the sales.** Of firms' buildings whose owner would sell, some firm values 70% at the owner's lowest price or more, and one that can pay it turns up for 34% (6 small towns, 15 years).
- **Syndicators that raise money, buy nothing and close within the year:** about 13 a Great City map in 10 years, from 5 (3 maps). The rule that closes them is not new. Why they find nothing to buy was not traced.

### 1. Most buildings for sale never sell, and those that do sell at the full ask
- **Game:** 21 to 26% of ordinary listings sell. That comes from quarterly reads, which miss quick sales. A monthly check in three towns found 24, 28 and 53%, or 32% together. The middle sale is at 100% of the first ask.
- **Real:** 72 to 78% are not withdrawn, and sales close at 92 to 93% of the ask. CoStar's withdrawn share may not count every lapsed listing, so treat the gap as large, not exact.
- **Cause, suspected:** a listing ends after six months (`engine-rs/src/month/tables.rs:406`, dropped at `listings.rs:366`), about the time a real sale takes. A willing seller also withdraws the first month nobody bids at its lowest price (`reviewtape.rs:878` to `889`). In the check, 24 to 41% of unsold listings ended at that lowest price, and the middle one had cut its ask by only 3%.
- **Fix:** let sellers keep a listing going while holding costs and their reason to sell say so. Set the first ask above the price the seller expects, so there is room to bargain. Do not force sales.

### 2. Every town carries unemployment the nation does not have
- **Game:** 3.0 points above the nation in small towns and 2.2 in Great City, for all 30 years. Jobs fall 2.4% in the first year on average, and 9% in seed 1. Unemployment rose more than the nation's in year one in 9 of 10 small towns and 8 of 10 Great Cities. Loan defaults peak with it: 3.8% a year in year two, 0.5% later (small towns).
- **Cause, confirmed for part of it:** workers lose jobs twice. A flat 1.32% a month lose theirs at random (`households.rs:91`, used at `3095` to `3113`). That is the real national rate, which already includes layoffs. Then firms' own cuts are added on top (`match_jobs`, `2003` to `2018`). Total: 2.04% a month in seed 1 and 1.43% in seed 7.
- **Also suspected:** the chance of finding a job is set against the town's own past, not the nation's (`thetaRef`, `households.rs:2185`), so a bad start becomes normal.
- **Fix:** count firms' cuts first and draw at random only what is left of the 1.32%. Measure tightness against the nation.
- **You would notice:** fewer empty offices and failed loans in years one to five.

### 3. A wave of missed loan payments every January
- **Game:** 6.0% of loan balances are behind in January in small towns, against 0.5% at other quarter ends. Great City: 4.2 against 0.6%. The worst January averages 26% and 14%.
- **Real:** banks' first quarters run about 6% above the quarters either side. The game's January runs 7 to 12 times its other quarters.
- **Cause, confirmed:** a firm's whole year of income tax is taken in one bill in January (`firmend.rs:261` to `264`). Late loans are marked before the firm draws on its partners (`stress.rs:198`, then the capital call at `211`). In seed 1 one firm with $86M of loans, 38% of all firms' debt, missed in January and was paid up in February.
- **Already known:** row 14 of `ECONOMY_REALISM_AUDIT.md`, listed there as a clear fault. It is still in the game.
- **Fix:** tax each quarter, as the law has it, and call partners before marking a loan late.

### 4. Offices are too cheap to run
- **Game:** running costs and tax take 25 to 28% of office income. The sum leaves out the location adjustment, so the true share may be a point or two higher. **Real:** 44% ($13.32 of $30.47 a foot).
- **Cause, confirmed:** office costs are $4.17 plus $1.72 a foot (`tables.rs:656`, `657`) in today's money. BOMA's running costs alone, before insurance and tax, were $8.45 in 2014. The code's own note says no survey was checked. Opening rents near twice the base table make the share smaller still. That part is on hold.
- **Fix:** take office costs from BOMA. Opening rents are solved so that a new building pays (`creation/econ.rs:299`), so they would rise too. Show the owner that effect first.

### 5. Too many forced sales
- **Game:** 14.5% of sales in small towns and 7.0% in Great City. In years two to five, 21 to 34% and 13 to 17%. **Real:** 2 to 3%, and 20% at the worst.
- **Cause, suspected:** mostly gap 2, since defaults and forced sales bunch in the same early years. Few ordinary sales (gap 1) also raise the share.
- **Fix:** none of its own. Fix 1, 2 and 3, then measure again.

### 6. Hardly any offices get built
- **Game:** 0.13% of Great City's office stock is under construction on average, against 1.5% in life. Its office stock shrinks 1.9% in 30 years, though only 7.9% is empty.
- **Cause, suspected:** new offices do not pay at the game's rents. A rough sum for Great City: about $390 a foot to build plus land at a sixth of the total is $465. Rent of $51 less empty space, costs and tax, on 85% usable space, earns about $28, or 6.0%. Buyers pay a 6.5% yield. Rents do not climb after inflation (-0.1% a year), even with little space free.
- **Fix:** find why office rents stay flat when space is tight, starting with what tenants will pay (`leasereads.rs:117`). `ECONOMY_REALISM_AUDIT.md` row 2 found the same kind of ceiling for sheds and shops.

### 7. New loans are small
- **Game:** the average new loan is 36 to 39% of value, and 59 to 64% of loans are under 45%. **Real:** 56 to 65%, and only a quarter of bank loans are under 45%.
- **Cause, suspected:** a firm renews what it still owes as the building's value rises, and rarely borrows more. New large loans look normal: a tenth are at 68 to 70% or more.
- **Fix:** at each renewal let a firm compare borrowing up to its own target with leaving the equity in, at that month's rates.
- **You would notice:** firms with more cash to bid in good years, and more trouble in bad ones.

### 8. Offices are the best investment. In life they were the worst
- **Game:** 11.2% a year in small towns and 9.8% in Great City, first of four types in both. **Real:** 5.0%, last of four, over the 20 years to 2025.
- **Fair warning:** those years include the shift to working from home. Being last is not a law. Being first in both sizes is still worth a look.
- **Cause, suspected:** gap 4 leaves offices about 16 points more of their income than in life, and gap 6 leaves them few new competitors. Buyers do ask a higher yield for offices, which is right.
- **Fix:** 4 and 6 first.

### 9. Shop asking rents jump about
- **Game:** in Great City the yearly change has a spread of 9.5 points, with an average best year of +27%. Rents tenants are actually paying move only 1.2.
- **Real:** +4.5% was a strong US year. I found no series for single cities, so the size of the gap is not known.
- **Cause, found (#2029).** The index read only a month's new leases, about 14 in Great City against 23 renewals, and those few are mostly long empty shops let cheap. On one map it fell by a third in a year while shops were filling and renewals were struck 40% above it. It now reads both, as the CompStak and Columbia index does.
- **What is left is mostly real.** In [that study](https://business.columbia.edu/sites/default/files-efs/imce-uploads/svannieuwerburgh/papers/CQR_12012025.pdf) [O] the nation explains 2.3% of a city's yearly change in shop rents, at a slope of 0.58, so one city swings about 3.8 times as much as the country. US shop rents on all leases have had a best year of +9% and a worst of -13%. Beside that, +22 and -16% in Great City is not odd. The game's shop rents climb when under 3% of shops stand empty.
- **Not fixed:** in a small town with 2 or 3 new shop leases a month the index is as jumpy as it was.

### 10. Prices in Great City leave little reward over a safe bond
- **Game:** apartments pay 1.1 points over the ten-year, shops 1.3 and sheds 1.5. Small towns pay 1.9 to 2.7. **Real:** 2.3, 3.2 and 3.4 from 2010 to 2020. Those years had very low rates, which widens the gap. NCREIF's own values since 2000 average 2.2 points for all types.
- **Cause, suspected:** more bidders for each building in a large city.
- **Fix:** none until the owner takes high sale prices off hold. **On hold.**

## Smaller gaps

| What | Game | Real | Where to look |
|---|---|---|---|
| Lenders lose too little on a default | 6 to 10% | 29% | Follows partly from gap 7: small loans are well covered |
| Life insurers hold too few loans | 3 to 6% | 15% | `BANKING_COMPETITION_PLAN.md`, insurers' allocations, still open |
| Small towns run out of sheds after year 20 | 2.4% empty | 5.9% | `ECONOMY_REALISM_AUDIT.md` rows 1 and 2 |
| Offices renew a little too often | 77%. Counting only the feet kept, 66% in small towns and 75% in Great City; 65 and 72% since #2032 | 63 to 70% | The whole moving bill fell on the first lease and staying was free |

## What changed since the earlier studies

| Earlier finding | Now |
|---|---|
| Sheds 99% full (economy audit, row 1) | Better: 4.1% empty in small towns, 6.6% in Great City. Still tight late in small towns |
| Debt fund and bonds wrote most loans (lending study) | Better: banks hold 32 to 44%, near the real 38% |
| January payments (economy audit, row 14) | Still there |
| Building prices barely fell in a crunch (lending study) | The worst fall for one type now averages 27 to 40% |

Nothing found here should be fixed by a cap or a hidden adjustment. Each fix above is a rule real owners, lenders or employers follow.

## How fast towns grow (2026-12-26)

**Verdict:** real small towns do grow slowly, and a quarter to a third of them shrink. The game's had all stopped, for a reason no real town has: people left and nobody took their place.

### Real towns

American metropolitan and micropolitan areas of the two sizes the game's towns stand for, by their people in the first year. Growth a year, compounded.

| | Small, 46,000 to 114,000 people | Middle-sized, 311,000 to 803,000 | The nation |
|---|---|---|---|
| Jobs, 1995 to 2019, middle area | 0.46% | 1.24% | 1.29% |
| One in ten below, one in ten above | -0.40%, 1.60% | 0.20%, 2.21% | |
| Areas that lost jobs | 26% | 4% | |
| Jobs, 1970 to 2020, middle area | 1.01% | 1.44% | 1.52% |
| People, 1995 to 2019, middle area | 0.38% | 0.92% | 0.90% |
| Areas that lost people | 32% | 11% | |
| Homes, 2000 to 2010, middle area | 0.80% | 1.30% | 1.25% |
| Births less deaths, for 1,000 people a year, 2011 to 2019 | 1.3 | 3.4 | |
| The same, 2021 to 2024 | -2.3 | 0.6 | |
| From abroad, for 1,000 people a year, 2011 to 2019 | 0.9 | 1.8 | 2.8 |
| Moves within the nation, 2011 to 2019 | -0.7 | 2.6 | 0 |

Set these beside the nation they grew in. The game's nation follows the Congressional Budget Office: its labour force grows 0.35% a year, where it grew 0.9% from 1990 to 2019. A small town that grew 0.5% then would do well to grow at all now.

New space, the whole nation: what was built from 2010 to 2018 and still stood, a year, was 0.9% of all offices, 1.3% of shops and malls and 1.6% of warehouses. From 2000 to 2009 it was 1.4%, 2.6% and 1.8%. No figure by size of town was found.

Sources, all opened: [BEA, jobs by county, 1969 to 2022](https://apps.bea.gov/regional/zip/CAEMP25N.zip) and [before 2001](https://apps.bea.gov/regional/zip/CAEMP25S.zip), [BEA, people by county](https://apps.bea.gov/regional/zip/CAINC30.zip), [Census, what changed each area's people, 2010 to 2019](https://www2.census.gov/programs-surveys/popest/datasets/2010-2019/metro/totals/cbsa-est2019-alldata.csv) and [2020 to 2024](https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/metro/totals/cbsa-est2024-alldata.csv), [Census, homes by county](https://www2.census.gov/programs-surveys/popest/datasets/2000-2010/intercensal/housing/hu-est00int-tot.csv), [EIA, commercial buildings by the year they were built, table B9](https://www.eia.gov/consumption/commercial/data/2018/bc/xls/b9.xlsx). The sums are my own: counties added up into the areas as drawn in 2018.

### What had stopped the game's towns

Ten small towns, nobody playing, 50 years, one line for each version of the engine.

| Engine after | Jobs a year | Luck | Left, net, for 1,000 households a year | Unemployment |
|---|---|---|---|---|
| #2051 (`ca941797`) | 0.26% | | 3.3 | 6.6% |
| #2046, funds' credit lines | 0.24% | 26% | 3.3 | 6.7% |
| #2054, the land index | 0.23% | 70% | 3.6 | 6.7% |
| #2052, old buildings downtown | 0.21% | 62% | 3.4 | 6.7% |
| **#2047, newcomers and flats' rents** | **0.00%** | **under 1%, all 10 towns** | 4.7 | 5.4% |
| #2053, defaults come down to what a buyer pays | 0.04% | 34% | 4.2 | 5.3% |

**#2047 did it**, in all 10 towns (luck: under 1%). It was right in both its rules: a town's firms win the nation's orders by the workers the town has, and pay follows unemployment alone. But those rules read how many people a town has, and the game was losing them all along:

1. **Movers left and did not arrive.** Renters move 4.3 times as often as owners. They left the town at that rate, and came at the rate of an average household in a nation where two in three own. A town with more renters lost some every year, whatever it paid.
2. **People out of work left for other towns, and none came from other towns.** Some 5% of households with nobody at work leave a year, in every town, and the game had them arrive nowhere.
3. **Nobody came from abroad.** The nation's orders grow by a labour force that counts them. The town's people did not.

Before #2047 a town short of workers paid 11 to 13% over the nation, and that drew some of them back. With pay back at the nation's, the loss showed.

### The cure

**Movers and newcomers** (`arrivals_m`, `households.rs`). As many arrive as leave when pay, prices, services and the odds of work are the nation's. More come when they are better, fewer when worse, as before. Beside them come people from abroad, at the rate Census counts for a place of that size: 1.25 for 1,000 people a year at 100,000 people, and more in larger places (926 areas; the same slope in 2011 to 2019 and in 2021 to 2024).

**Growth for nothing, taken out** (`tick_quality`, `economy.rs`). A town opens with firms much alike and they grow apart over twenty years. The better ones win more orders, and the game counted that as the town beating the nation, whose firms grow apart just the same: after twenty years 5% and 13% more orders in two small towns followed, 23% in a great city. With people free to follow the orders, it alone gave small towns 0.14% a year. It is out, so the towns grow less than they would have.

**People answer a town's unemployment as strongly as measured** (`MOVE_UNEMP`, `households.rs`). In US states a point more of it than usual goes with 0.26% fewer people a year from moves, five years on 1.3% ([House, Proebsting and Tesar 2025](https://www.restud.com/wp-content/uploads/2025/06/MS32021.pdf), section 3.2), mostly because fewer come ([Foschi, House, Proebsting and Tesar 2025](https://www.brookings.edu/wp-content/uploads/2025/03/2_Foschi-et-al.pdf)). The game's movers answered with 0.08%: they weighed the share of people in work, which hardly moves. Found by playing whole centuries: a town whose trades shrank kept its people, and up to 15% of them out of work. Main does it too, 17% in one town of six.

No growth rate is written down anywhere, and nothing holds a town up or down.

| 50 years, nobody playing | Before #2047 | Main | Now | Real |
|---|---|---|---|---|
| **Small towns, 10 seeds:** jobs a year | 0.21% | 0.04% | 0.31% (10 of 10 up) | 0.46% where the nation did 1.29% |
| Slowest and fastest town | -0.01%, 0.30% | -0.30%, 0.34% | -0.05%, 0.57% | -0.40%, 1.60% for the middle eight in ten |
| People a year | 0.22% | 0.04% | 0.31% | 0.38% where the nation did 0.90% |
| Homes across the water a year | 1.05% | 0.99% | 0.86% | 0.80% in the 2000s |
| Unemployment, the nation's being 4.9% | 6.7% | 5.3% | 5.9% | |
| Pay over the nation's, against the opening | +11% | 0% | -1% | |
| Buildings started a year | 4.9 | 4.9 | 5.5 (9 of 10 up) | |
| Let space a year: offices, shops | -0.02%, 0.50% | -0.05%, 0.37% | 0.10%, 0.46% | |
| Let space a year: sheds, flats | 0.21%, 1.05% | 0.18%, 1.13% | 0.22%, 1.18% | |
| Empty: offices, shops, sheds, flats | 12.1, 4.3, 3.4, 5.2% | 11.7, 4.6, 3.9, 5.4% | 11.4, 4.5, 3.4, 5.6% | |
| Rents after inflation a year: offices, shops | -0.13%, 0.20% | -0.29%, 0.04% | -0.14%, 0.29% | |
| Rents after inflation a year: sheds, flats | -0.47%, 0.39% | -0.54%, 0.24% | -0.36%, 0.38% | |
| **Great City, 3 maps of 2.6 to 8.4 million:** jobs a year, 40 years | not run | 0.33% | 0.67% (3 of 3 up) | 1.44% where the nation did 1.29% (2 to 20 million) |
| Unemployment, the nation's being 5.5% | | 3.9% | 5.4% | |

"Before #2047" is main at `fecaf68c`, "Main" is `12b899b9`. "Now" is this change on main at #2060. Great City was played before the answer to unemployment went in, where a town with the nation's own unemployment has little to answer. The nation's labour force grows 0.35% a year in all of them.

**A century, the same ten small towns:** jobs grow 0.23% a year, from -0.21% to 0.53%. Two towns end smaller than they began and four shrink in the second fifty years. Main's six: -0.12% a year, five of the six smaller. Unemployment is over 10% in 26 years of 1,000, against 18 of 600 on main.

**Where those who arrive come from**, at the nation's pay and odds of work, for 1,000 households a year. Only the last is new to the game as a source; the first two were there and short of what left.

| | Small towns | Great City |
|---|---|---|
| Movers from other towns, renters and owners each at their own rate | 30.1 (93%) | 29.4 (85%) |
| People out of work in other towns | 1.3 (4%) | 1.6 (5%) |
| From abroad | 1.1 (4%) | 3.6 (11%) |

**What is on hold does not move at the opening.** The saved opening of a game is the same to the last byte with the change and without it: rents, sale prices and land. Over the 50 years sale yields are where they were (offices 9.3% from 9.4%, shops 7.5% both, sheds 7.2% both, flats 6.8% both). Rents rise a little, as in the table.

**Worst first, what is still not real:**

- **Towns differ less than real ones.** Over 50 years their growth is spread by 0.20 points and over a century by 0.26, where real small areas' is 0.8 to 1.0. Real areas also part ways by their weather, their universities and what it costs to live there, and those are not in the game.
- **A shrinking town still has too many out of work.** Late in a century three of the ten sit 4 to 6 points over the nation.
- **Small towns have more out of work than on main,** 5.9% against 5.3%, less than before #2047.
- **Small towns grow almost as fast as the nation.** In life they fell half a point a year behind it.

**What #2047 put right holds.** With 30% more people at once in six small towns, unemployment is 8.6 points up in the second year, 1.0 in years 4 and 5, and nothing after that (7.6, 0.7 and -0.1 when #2047 landed). Flats' rents are 24% up in years 4 and 5. In a slump they are 7.9% down in the third year, in 6 towns of 6. The slump was run before the change to firms' quality, and both before the stronger answer to unemployment.

### Offices after year 50

Building does not come back by itself. In years 50 to 100 an office is under way in 212, 135 and 17 months of 600 in three of the ten towns and in none in the other seven. The three are among those that grow. Why nobody starts one, read on the 40 best empty lots of three towns (`underwrite_development`):

- **The land runs out.** A town opens with 170 to 250 empty lots and has 10 to 30 left after thirty years. Flats and shops take them.
- **An office does not pay for itself.** Where the best lot gave a builder 1.1 to 1.3 times what it needs at the opening, it gives 0.65 to 0.87 after thirty years, and flats on the same lots 1.2 to 1.6. An office costs $275 to $430 a foot to build in 2025 dollars and earns $23 to $40 a year. It would have to earn 6 to 7% on its whole cost and land, and earns 5 to 7%.
- **Few new offices are needed.** Tenants take 0.1% more office space a year and 11% stands empty, so rents never climb to where a new one pays. Real towns this size barely grew either, and had built theirs when they did.

So this is the town's own answer, not a missing rule, for as long as jobs grow this slowly. Not looked at: whether builders clear old buildings for new ones as often as in life.

## Checks on my own script

- My first renewal rates were too high. A tenant that decides to leave gets six more months, and I had counted that as a renewal. Fixed before any figure here.
- "Late" means one missed payment or more. I had first labeled it 90 days. The Fed counts 30 days or more, which is close to the same test.
- A few forced listings are asked at close to nothing, so I use middle values for price against ask, not averages.
- Rents and vacancy use the town's own indexes, the ones a player sees.

## Not tested

- No fix was tried. Nobody played, so what a player pays, borrows or is offered was not measured directly.
- Main has moved on since. #1973 changes competitors' new funds and could move sales and loans a little.
- Real figures not found: single-city shop rents, shed rents since 2000, apartment building pipeline, value over replacement cost.

## Sources

1. CoStar price index releases: [2017](https://www.costargroup.com/sites/costargroup.com/files/docs/librariesprovider3/pr---ccrsi-files/ccrsi_nov2017.pdf), [April 2017](https://www.costargroup.com/press-room/2017/costar-commercial-composite-price-indices-advance-14), [2024](https://www.costargroup.com/press-room/2024/average-number-days-market-trended-lower-priced-listings-compared-prior-year), [November 2025](https://www.costargroup.com/sites/costargroup.com/files/2025-11-CCRSI/CCRSI_Nov2025.pdf)
2. [Devaney and co-authors, stock, ownership and turnover](https://centaur.reading.ac.uk/93949/1/Stock%20Ownership%20Turnover%20-%20Unformatted%20AAM.pdf)
3. [MSCI on distress in this cycle](https://www.msci.com/research-and-insights/blog-post/distress-hit-differently-in-this-cycle-and-debt-funds-may-be-the-reason)
4. [Federal Reserve FEDS 2019-079, table 1](https://www.federalreserve.gov/econres/feds/files/2019079pap.pdf)
5. [GlobeSt on Trepp, 2026](https://www.globest.com/amp/2026/04/14/lenders-squeeze-the-underwriting-not-the-leverage/)
6. Federal Reserve, banks' commercial property loans: [late](https://www.federalreserve.gov/releases/chargeoff/delallsa.htm), [late, not adjusted for season](https://www.federalreserve.gov/releases/chargeoff/delallnsa.htm), [written off](https://www.federalreserve.gov/releases/chargeoff/chgallsa.htm). Averages are my own sums
7. [KBRA conduit default and loss study, 2025](https://www.kbra.com/publications/wdqmQrBV)
8. [MBA through Scotsman Guide](https://www.scotsmanguide.com/news/commercial-and-multifamily-mortgage-debt-plows-past-5-trillion-in-the-first-quarter/), from `LENDING_REALISM_STUDY.md`
9. [NCREIF figures in SMU's third quarter 2025 report](https://www.smu.edu/-/media/site/cox/centersandinstitutes/folsom/research/3q-2025-private-real-estate-performance.pdf). Its yearly spread may be worked out from quarters, so it is not exactly my measure
10. [Cushman and Wakefield US retail, third quarter 2026](https://assets.cushmanwakefield.com/-/media/cw/marketbeat-pdfs/2026/q3/us-reports/national/q32026usretailmarketbeat.pdf)
11. [Census Housing Vacancy Survey, table 1](https://www.census.gov/housing/hvs/data/histtab1.xlsx). Average is my own sum
12. [BOMA 2014 office figures](https://www.fmlink.com/bomas-office-experience-exchange-report-reveals-increased-incomes-higher-expenses/)
13. [NAA income and expense survey, 2020 figures](https://naahq.org/sites/default/files/2021_ies_executive_summary_final.pdf)
14. [MIT, commercial building capital consumption](https://cre.mit.edu/news-insights/commercial-building-capital-consumption-in-the-us). Land share is my own sum: wear is 1.7% of property value and 3.1% of building value, so buildings are about 55% and land 45%. Per home upkeep: [Equity Residential 2014](https://www.sec.gov/Archives/edgar/data/0000906107/000090610715000007/eqr-20141231x10k.htm) [S], $1,304 a home
15. [Avison Young, office lease lengths, 2023](https://avisonyoung.us/w/differences-in-lease-term-lengths-among-office-using-industries-in-the-us)
16. [CBRE, office lease concessions](https://www.cbre.com/press-releases/office-lease-concessions-like-free-rent-and-tenant-improvement-allowances-declined)
17. [Piedmont, fourth quarter 2025](https://www.aol.com/articles/piedmont-pdm-q4-2025-earnings-163246877.html), [first quarter 2026](https://www.fool.com/earnings/call-transcripts/2026/05/01/piedmont-pdm-q1-2026-earnings-transcript/), [COPT through S&P](https://www.spglobal.com/market-intelligence/en/news-insights/articles/2023/6/office-reit-financial-performance-dips-amid-declining-occupancy-76018294)
18. [Kimco 2024](https://s1.q4cdn.com/944058265/files/doc_financials/2024/ar/441211-1_3_Kimco-AR_WR.pdf), [InvenTrust 2024](https://www.roic.ai/quote/IVT/transcripts/2024-year/4-quarter)
19. [Prologis 2023](https://ir.prologis.com/press-releases/detail/979/prologis-reports-fourth-quarter-and-full-year-2023-results), [early 2025](https://zacks.com/stock/news/2400687/prologis-q4-ffo-beat-estimates-rental-revenues-rise-yy) [S]
20. [BLS rent of primary residence](https://fred.stlouisfed.org/data/CUUS0000SEHA). 182.1 in early 2000, 415.7 in early 2024. Growth rate is my own sum
21. CoStar in [The Real Deal, 2022](https://therealdeal.com/miami/2022/10/04/us-retail-real-estate-rises-from-the-ashes/) and [CoStar, 2025](https://www.costar.com/article/995373714/retail-rents-post-slowest-growth-in-more-than-a-decade). The extract did not say which page carried the 4.5%
22. [Scotsman Guide on office rent falls](https://www.scotsmanguide.com/?p=51641)
23. [CBRE, 2024](https://www.cbre.com/insights/briefs/higher-for-longer-rates-implications-for-commercial-real-estate). Average since 2000: [Nareit](https://www.reit.com/news/blog/market-commentary/private-appraised-real-estate-valuations-remain-disconnected-market)
24. [NCREIF first quarter 2026 review](https://ncreif.org/__static/jdj5jdewjgvzs3pwvg1yd2jzamppdldp/NCREIF-1Q2026-Index-Review-Webinar-Slides(2).pdf), 8.43% a year since 1978
25. [Falls by type, 2007 to 2010](https://www.commercialappraiser.com/more/Q697/R10950/D/articles/pandemics-and-commercial-property-values/). Overall: [Moody's, December 2010](https://fcic-static.law.stanford.edu/cdn_media/fcic-docs/2010-12-21%20Moodys-REAL%20Commercial%20Property%20Price%20Indices,%20December%202010%20(Moody's%20Special%20Report).pdf)
26. [Cushman and Wakefield US office, first quarter 2025](https://assets.cushmanwakefield.com/-/media/cw/marketbeat-pdfs/2025/q1/us-reports/national/q12025usofficemarketbeat.pdf)
27. [Census, start to completion](https://www.census.gov/construction/nrc/xls/avg_starttocomp_cust.xlsx), from `LAND_VALUE_SOURCES.md`
28. [Brookings, on unemployment, metro areas](https://www.brookings.edu/articles/on-unemployment-metro-areas/)
29. [BLS job openings and unemployment](https://www.bls.gov/charts/job-openings-and-labor-turnover/job-openings-unemployment-beveridge-curve.htm)
30. EIA building survey: [2018, table B8](https://www.eia.gov/consumption/commercial/data/2018/bc/html/b8.php), 537,000 of 5.92 million commercial buildings built in the nine years 2010 to 2018, which is 1.0% a year; [2012](https://www.eia.gov/consumption/commercial/reports/2012/buildstock), 12% built in the ten years before. The divisions are my own, and demolished buildings are left out
31. [Census Business Dynamics Statistics, sector file 2022](https://www2.census.gov/programs-surveys/bds/tables/time-series/2022/bds2022_sec.csv): firms that died over all firms, real estate and rental (sector 53), 2010 to 2022. The division is my own. The game's firms are larger than most of these
32. [Headd 2003, Small Business Economics](https://ideas.repec.org/a/kap/sbusec/v21y2003i1d10.1023_a1024433630958.html), read in summary only

Ten-year Treasury average, 2000 to 2025: [monthly series](https://github.com/datasets/bond-yields-us-10y).
