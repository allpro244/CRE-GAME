# Do rents rise too fast, and is the game too easy? (2026-12-22)

Findings only: no game code changes here. All plays ran main at `64162e85c` before the economy fixes listed at the end. No player took part in the rent runs.

## Short answers

| Question | Answer | How sure |
|---|---|---|
| Do office rents rise too fast? | New leases: a little fast for 20 years, then they give it back. After 30 years office rents have gained nothing after inflation. Rent in place: yes, too fast in the first ten years | New leases: good (18 plays in two town sizes, 8 of them 30 years long). Rent in place: good on direction, one full play in the largest city |
| Is prime different? | It is dearer, not faster. The best tenth of offices rises at the same pace as the worst third. It looks faster because its owners renovate more | Good in the middle town, thin in the largest city |
| What makes it feel fast? | In the largest city, office rents jump 15 to 18% in the first year while jobs fall. The opening rent is set below what tenants then sign at | Good: all three openings |
| Is it too easy? | Average returns match real ones. What is missing is losing: no plan lost money over 20 years | Thin: smallest town only, two openings |
| Which way do the fixes push? | None of them slows office rents on average. The one that moves the opening most raises the largest city's first office rent by 13%, which should take out most of the first year jump | See the table below |

## Rent growth by use

Rents on new leases after free rent, % a year: before inflation / after inflation. Median of the plays.

| Town (plays) | Use | Years 0 to 20 | Lowest to highest play, after inflation |
|---|---|---|---|
| Small, 766 lots (6) | Office | +3.8 / +1.3 | -0.5 to +2.3 |
| | Shops | +2.3 / -0.3 | |
| | Flats | +2.7 / +0.4 | |
| | Sheds | +2.5 / +0.1 | |
| Middle, 1,412 lots (4) | Office | +3.7 / +1.3 | +0.1 to +2.1 |
| | Shops | +2.2 / -0.1 | |
| | Flats | +2.7 / +0.2 | |
| | Sheds | +2.2 / 0.0 | |
| Largest city, 4,404 lots (1) | Office | +3.0 / 0.0 | one play |
| | Shops | +3.0 / 0.0 | one play |
| | Flats | +2.8 / -0.2 | one play |
| | Sheds | +0.3 / -2.7 | one play |

Real offices, any 20 years from 1987 to 2022, after inflation: United States -1.4 to 0.0, New York -0.7 to +2.1 (middle +0.8), San Francisco -2.3 to +1.9 ([Moody's](https://ma.moodys.com/rs/961-KCJ-308/images/Compared%20to%20Past%20Cycles%20How%20Bad%20Has%20the%20Pandemic%20Been%20for%20Offices.pdf), read off its charts). So the game's office rents sit inside New York's range and above the national one. Office is the only use that beats inflation.

### Office by stretch of years

| Town | Years 0 to 2 | Years 0 to 5 | Years 5 to 10 | Years 10 to 20 | Best 5 years | Worst 12 months | Average empty |
|---|---|---|---|---|---|---|---|
| Small | -4.3 (-6.9 to +4.4) | +2.8 (-2.3 to +6.2) | +6.4 (+0.4 to +7.3) | +2.9 (+1.4 to +5.4) | +9.9 | -12 | 5.7% |
| Middle | +2.7 (+0.5 to +13.6) | +5.6 (+3.4 to +7.2) | +4.0 (+1.2 to +6.7) | +2.6 (+0.6 to +4.6) | +8.1 | -11 | 5.2% |
| Largest city | +8.8 | +4.7 | +3.2 | +2.2 | +6.8 | -10 | 8.1% |
| Real US, from 2000 | -8.2 | -4.0 | +1.7 | +2.4 | +8.4 | about -9 in 2009 | |
| Real New York, from 2000 | -6.0 | -3.1 | +3.3 | +3.2 | +12.4 | | |

The game need not copy 2000, but its slumps are mild: San Francisco lost 32% a year for two years after 2000.

### Thirty years, small town (8 openings, an earlier build of the same day)

| Office rent after inflation, % a year | Years 0 to 20 | Years 20 to 30 | All 30 |
|---|---|---|---|
| Median (lowest to highest) | +1.0 (-0.4 to +1.6) | -1.7 (-7.2 to +1.4) | -0.1 (-1.5 to +1.1) |

Builders start 0.1% of the office stock a year in the first ten years, 0.7% in the next ten and 1.2% after that. Rents climb while little is built and fall back when it is. That is a believable pattern. A 20 year game mostly sees the climb.

### Rent in place (what an owner collects)

% a year, before inflation, renovated buildings included. Real offices, old and new leases mixed: 2.0 from 2000 to 2005, 1.5 from 2005 to 2010, 1.8 over 2000 to 2020, best five years 4.0 ([producer price index](https://fred.stlouisfed.org/data/PCU5311205311202)).

| Office | Years 0 to 5 | Years 5 to 10 | Years 0 to 20 |
|---|---|---|---|
| Small, best tenth | +5.1 (+4.0 to +7.7) | +6.0 (+3.6 to +6.4) | +5.8 |
| Small, worst third | +3.9 (+2.2 to +4.3) | +5.4 (+5.2 to +5.5) | +4.3 |
| Middle, best tenth | +5.0 (+3.3 to +5.4) | +5.9 (+4.1 to +7.2) | +4.0 |
| Middle, worst third | +4.2 (+3.6 to +5.4) | +4.2 (+3.5 to +4.7) | +3.5 |
| Largest city, best tenth | +5.7 | +5.8 | +3.4 |
| Largest city, worst third | +7.6 | +5.7 | +3.7 |

This is the clearest gap from real life: an owner's office rent roll grows two to four times as fast as real ones did over the same years. Leases on the books at the opening are under the market, and renewals sign 8 to 16% above the rent index, so each one that comes due adds a step. I did not split the two, and part of the gap is renovation, which the real series mostly leaves out.

## Prime

The same office buildings, held at the condition they opened in, % a year over 20 years:

| Town (plays) | Best tenth | Worst third | Rent level against the average, best / worst |
|---|---|---|---|
| Small (3) | +3.6 | +3.5 | 1.29 / 0.84 |
| Middle (4) | +3.7 | +3.6 | 1.26 / 0.87 |
| Largest city (1) | +3.2 | +3.3 | 1.48 / 0.90 |

- With renovations counted, the best tenth rises 8.4% a year in the middle town's first five years against 5.5% without, and 7.0% against 4.8% in the largest city.
- In real New York the best buildings rose 6.55% a year in upswings against 6.03% for all, and fell 14.48% a year in recessions against 11.73% ([Gupta and others](https://conference.nber.org/conf_papers/f183536/f183536.pdf)). The game's prime does not fall harder. That half is missing.

## Why

1. **Opening rent in the largest city.** The office index rises 17.6, 14.7 and 17.9% in the first year of three openings. Inflation is under 2%, jobs change by -5.1, -2.1 and +0.2%, and empty space goes up. New tenants sign 4 to 6% above the going rent every month for half a year. The rent the city opens on is simply too low. After that one step its office rents trail inflation.
2. **Thin building early.** See the 30 year table.
3. **Renewals read as the market.** In a month when nobody new signs, the office index is read off renewals, which are dearer (`month/econ.rs`, `filtered_read_out`). In the small and middle towns 22 to 28% of months are like that, and all of the index's climb falls in those months. **But taking it out does not slow rents:** 8 paired plays of 30 years give a 20 year change of 0.0 points a year (plus or minus 0.3). The index then climbs in the months with new leases instead. The fault is real and worth fixing. It is not the reason rents rise.

## Too easy

Starting cash $2.5M, smallest town, first opening, 20 years. The test buyer does only what its plan says.

| Plan | Return a year on the opening cash | Times the opening cash | If all is really sold at year 20 |
|---|---|---|---|
| One good office, with a loan | 8.0% | 4.6 | 8.4% |
| Same, its letters never answered | 2.3%, building lost | 1.6 | |
| Best flats, with a loan | 7.2%, down to a fifth of the cash in year 3 | 4.0 | 9.0% |
| Best offices, with a loan | 6.0% | 3.2 | 9.9% |
| Average offices, with a loan | 5.6% | 3.0 | 5.8% |
| Best offices, no loan | 5.0% | 2.7 | 6.8% |
| Cash in the bank | 2.4% | 1.6 | |

Real, a year: 5.6% on offices without debt over 40 years ([San Diego](https://catcher.sandiego.edu/items/usd/Modeling_Strategic_Office_Allocations_in_Institutional_Real_Estate_Portfolios.pdf)); all property 8.2% without debt and 6.8% with it, 1982 to 2004 ([Wharton](https://realestate.wharton.upenn.edu/wp-content/uploads/2017/03/538.pdf)).

- **The averages are fair.** The game does not hand out more than real offices did.
- **The bad cases are missing.** No plan lost money over 20 years. In real life about 11% of five year holds of the whole office index lost money from 1989 to early 2022, and 23% of office loans sold as bonds since 1995 defaulted ([KBRA](https://www.kbra.com/publications/wdqmQrBV)). Two openings are too few to call this proved.
- **The market is not full of bargains.** Only 4 to 7% of offices for sale are appraised more than 10% over their asking price. In the second opening the careful buyer found nothing to buy in 20 years.
- **Selling is generous.** 25 sales in the first opening closed at a median of 1.2 times the value shown on the page (0.78 to 2.38), 10 of them above 1.3 times. Two offices shown at $2.75M and $3.96M sold for $6.55M and $9.17M, because two rich bidders kept topping each other. This is the part I would check first.

## The new office shown 42% above its cost (338 Milk St)

I could not find that town, so I built 14 new empty offices in each of two games in the largest city.

| | Game 1 | Game 2 |
|---|---|---|
| Value shown over cost, middle building | +53% | +15% |
| Same, counting interest, fees and land carry | +38% | +7% |
| Same, with 10% for the buyer's lease-up risk | +19% | -8% |
| What empty ones really sold for, share of the value shown | 0.65 (6 sold) | 0.72 (2 sold) |
| Same, share of cost | 1.05 | 1.12 |
| Let after 12 months, average | 29% | 32% |

- **Is the gain real?** Mostly not. Sold empty, these buildings bring about what they cost.
- **Why does the page say more?** It takes off the months to let, free rent, fit-out and fees, but no profit for the buyer who takes the risk, and its cost leaves out interest and land carry.
- **Why is the asking rent above what tenants pay?** It is quoted before free rent and allowances, and landlords ask a little over the market. Real Manhattan Class A signs 20 to 26% under asking ([JLL figures](https://commercialobserver.com/2024/12/asking-vs-taking-rents-manhattan-office-2024/)).
- **Why empty for months?** New offices take a year or more to fill. 6 of 14 in one game were still empty after two years.

## The opening rent rule

The game opens with values above building cost where few lots are vacant (`creation/econ.rs`, `opening_tobin_q`).

| Question | Answer |
|---|---|
| Is the rule sourced? | No. The papers it cites blame limits on building, not a lack of vacant lots: "Even if vacant land is rare, new units can be supplied by 'building up'" ([Glaeser and others](https://media4.manhattan-institute.org/pdf/cr_39.pdf)). Across 15 US cities, vacant land explains none of the gap |
| Does it apply to offices? | No sign of it. "Nor was there any indication of a 'regulatory tax' on office property in Manhattan" ([Cheshire and Hilber](https://mpra.ub.uni-muenchen.de/5435/1/MPRA_paper_5435.pdf)) |
| What should it read? | One ratio per use, with land worth what is left after building cost and profit. Check against real shares: land is 32% of a finished commercial project and 18% of flats ([Bokhari and Geltner](http://www.roiw.org/2019/n3/roiw12357.pdf)). No published formula from unused floor area exists, so none should be made up |
| How much does it hand the player over ten years? | Not measured. No play with the ratio set to 1 finished |

In the opening towns 81 to 89% of the floor area the rules allow is unused. By the source's own test they are not short of space.

## What the fixes do to office rents

| Fix | Effect | Measured on |
|---|---|---|
| Stop the 60 firm limit at the opening | Largest city's opening office rent $33.97 to $38.29 (+13%), empty offices 7.8 to 7.2% | one opening, by the Manhattan session |
| Index reads new leases only | 0.0 points a year over 20 years (plus or minus 0.3) | 8 small towns |
| Teardowns pay the tenants | -0.2 points a year over 20 years (plus or minus 0.2) | 8 small towns |
| Shed jobs (1826) | Offices -0.5 points a year over 20 years (plus or minus 0.2). Sheds -0.6 | 8 small towns |
| Shop and shed sales counted by prices | Offices +0.4 (plus or minus 0.25), sheds +0.7, shops +0.5 points a year | 8 small towns, trial version |
| The rest of row 2 (rents from each tenant's own books) | Not known | never run |

## Suggested order

| # | Change | Likely effect |
|---|---|---|
| 1 | Open the largest city's office rent where tenants will sign: drop the 60 firm limit, then see what is left of the jump | Takes out most of a 15 to 18% first year rise |
| 2 | Find why late sales close at up to 2.4 times the value shown | Removes the biggest gift found in the test plays |
| 3 | Show an empty new building at what buyers pay for it, or show the finished value beside it | Paper gain of 15 to 53% falls to about nothing |
| 4 | Read the rent index from new leases only | No change in pace. The reason on screen becomes true |
| 5 | Replace the vacant land rule with a ratio per use | Lower opening values in dense cities. Needs its own study |

## Limits

- The largest city has one full 20 year play, one of 19 years and one of 3.5 years.
- The money plans ran in the smallest town only, on two openings, and the second bought almost nothing. The largest city play had bought nothing by year 6 when it was stopped.
- The real figures come mostly from one publisher's charts, read off by hand.
- Nobody has checked these findings independently.
