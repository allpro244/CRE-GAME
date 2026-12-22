# How land is priced, what is wrong with it, and what FAR needs (2026-12-22)

An investigation. Nothing in the game was changed. Measured on main b53cb6d in a scratch copy: six small towns (1,063 to 1,534
lots, 2 to 4 market seeds each) and the largest city (6,212 lots, 4 seeds). "Measured", "read" and "inferred" are marked where it matters.

## The short answer

1. **Nearly half of an opening land price is made up.** The town generator stamps each lot with a number, and a survey of 24 empty lots
   scales it. It carries 42% to 46% of the largest city's opening price, 20% to 68% in small towns.
2. **That stamp is why the opening price jumps when cost rules change.** The draft plan raised the largest city's opening land by 40% (four
   seeds: +1% to +45%). About 3 points came from what builders can pay, 37 from the stamp. Take the stamp out and price land on what the street would bid.
3. **FAR is almost idle.** With the stamp held to one side, taking FAR out changes what builders can pay by 0.0% at opening rents in all seven towns.
4. **Rivals sign and do not build because two sums differ.** About 4 in 10 contracts fail the starting sum on the day they are
   signed. The start reads the site's own cost draw; the signing does not.
5. **Prices do not run away on themselves.** Marking the estimate up 25% leaves the same lot's sale price about unchanged. It mostly changes which lots sell.

## How one real lot is priced

Lot 1002450002 in small town "village 1", year 5: 13,924 sq ft, empty. Best use: a two floor shed of 23,700 sq ft.

| Step | $ per sq ft of lot |
|---|---|
| What the finished shed is worth to a builder, after its 17% margin and the wait | 159.4 |
| Less building it, fees, interest and the empty months | -130.6 |
| **Builder's sum** (what is left for the land) | **28.8** |
| What the lot is worth held instead: parking 22.1, plus the chance to build later 7.8 | **29.8** |
| The higher of the two carries on, at a weight of 3 | 29.8 |
| Nearby sales: lots in this district sold for 1.04 times this sum. Weight 6.0 | 31.1 |
| The fading starting price. Weight 0.11 by now (it began at 3) | 6.8 |
| **Price: the weighted average** | **30.4, or $423,000** |

Two things to see. The builder's sum is a small gap between two large numbers, so 1% on the building's value moves this land by about 5%. And
this sum already counts other empty lots that would build first (the queue). Without them the lot would be $39.9.

## What is wrong

| # | What happens | Why (engine-rs/src) | How big (measured) | The fix | What else it moves | Confidence |
|---|---|---|---|---|---|---|
| 1 | The starting price is a stamp, not evidence | The generator draws $60 to $440 a foot by location with a random +/-15% (`citygen.mjs:3091`, `build.mjs:509`). The survey takes the middle of 24 empty lots and multiplies every lot in town by it (`surveys_open.rs:79`, `land/mod.rs:579`) | See the next table. In the three city-like towns the street's bids stray about 4% to 12% from the builder's sum and about 51% to 56% from the stamp | Drop the stamp. Opening price = the builder's or holder's sum. Enter the 24 bids as the first sales, as bid over sum, and let them age like sales | Opening land up 22% on average in 8 small town runs (-16% to +56%), then no clear difference by years 2 to 15 | High on the cause, medium on the size |
| 2 | The survey is out of date on day one | It runs before demand is settled, interest rates are set and parking is shared out (`creation/mod.rs:247-259`) | Read again at the opening it gives 20% to 26% less in the largest city, on 4 seeds of 4. In small towns it is off by more than 20% in 16 of 24 | Survey last | Only the start price, so it goes with 1 | High |
| 3 | 24 lots are too few, and the wrong ones | They are empty lots: worse located than the town, and 6% to 15% of what builders would pay for all its land | A different 24 lots move the answer by about 20% to 40% either way | Goes with 1 | | High |
| 4 | Land drops in one month in year 2 | The queue of other lots needs 12 months of records, so it is off until month 13 (`devfeas.rs:198`) | Land falls 16% that month (4% to 35%, 12 runs of 12), 1% with the queue left out | Start the queue at opening, from the town's own yearly wear and the demand it opened with | Opening land lower by a similar amount | High on the fault. The opening demand figure needs a source |
| 5 | At opening every lot can fill its own building | Same cause | Best flats schemes add up to 0.8 to 4.0 times the town's standing flats (1.6 in the largest city) | The same queue. It already exists; it takes 17% to 30% off land in later years | | High |
| 6 | The queue itself swings | It divides by what the last 1 to 5 years took up, so a slow spell reads as decades of waiting | It takes anywhere from 1% to 80% of a town's land value, year to year | Divide by expected demand, the same forecast builders use for rent | Calmer land. Not tested | Medium |
| 7 | Only heights 1, 2, 4, 8, 14 and the tallest allowed are tried | `land/value.rs:286` | Trying every height adds to the builder's sum: +10% to +29% in small towns, +2% to +19% in the largest city (4 seeds) | Try every sensible height | More 3 and 7 floor flats | High |
| 8 | Car parks are either 100% full or empty | One car for every office job, and no lot below 100% if jobs exceed spaces (`devfeas.rs:160`). The rate follows office rent one for one, with no source | 37% to 55% of spaces sit in districts read as 100% full. Real downtown lots peak at 40% to 71% full. Parking is 14% to 21% of empty land value in a typical town, up to 69% | Cap at measured fullness, use drivers per job (27% to 41% drive alone in two US downtowns), charge a city parking tax where there is one | At 70% full, empty land loses about 6% (0% to 27%); with a 20% tax about 9% (0% to 40%) | High on the fault, medium on the numbers |
| 9 | Contracts signed and not built (economy row 3, pricing part) | The start multiplies cost by a random site draw with a 15% spread (`devplan.rs:73`); the signing uses the ground alone. The signing also counts a firm's own crews (about 5% cheaper); the start does not | Of 1,116 contracts, 42% fail the starting sum the same day. In a second set of 229: 77% fail where the draw is above average, 5% where it is not. With one cost and one income figure in both sums, 4% fail | One sum for both. Builders learn site costs before they sign, so the signing should read the same cost | Fewer signings, fewer walk-aways. Later: replace the draw, which the no dice rule does not allow | High on the cause. The fix itself was not run |
| 10 | A let building's value leaps in January (economy row 9) | It is marked at its site value when that is higher (`month/value.rs:325`), and the site value is the thin gap above | 300 doublings in 184,000 building years. In 140 the best height leapt too: one went from 14 to 54 floors and its land from $1,402 to $5,191 a foot | Every height (7), steadier queue (6), and charge for emptying the building, as buyers already do. Emptying is left out today | Net worth and credit lines jump less | High on the cause, medium on how much each part cures |
| 11 | Two ways to price waiting | The town uses a formula (`option_value`), firms a 15 year forecast (`hold_value_for`) | Bids are 1.1 to 1.4 times the town's figure in the cities, up to 2 times in small towns | Use the firms' forecast for both | Edge lots mostly. Not tested | Medium |

The opening price under the draft plan, every town dealt again under each rule (median, and range over 4 seeds):

| Town | Opening price | Builders' part | Start price's part |
|---|---|---|---|
| Village 1 | +16% (+14% to +26%) | +9% | +6% |
| Village 2 | +17% (+7% to +18%) | +11% | +4% |
| Harbour 3 | +10% (+2% to +20%) | +1% | +8% |
| Harbour 5 | +14% (+4% to +34%) | 0% | +13% |
| Metropolis 4 | +13% (+1% to +21%) | -2% | +18% |
| Metropolis 6 | +20% (+10% to +24%) | -3% | +19% |
| Largest city | +40% (+1% to +45%) | +3% | +37% |

(Each column is its own median, so the parts need not add up exactly.) Dealing a town again also re-rolls its firms and cap rates, so some of this is chance.

## The weights: sourced or chosen?

| Rule | Source |
|---|---|
| Sales and the builder's sum weigh the same at three recent sales | Chosen. The old code says "a stated shape, not fitted". Assessors' standards (IAAO, read) give an order, sales first, but no weights |
| A sale loses half its weight in a year | Chosen. It leans on a lender rule asking for sales inside 12 months, which sets no half life |
| The start price begins at three sales' weight and halves yearly | Chosen, to match the two above |
| Parking price and running cost | Sourced (Colliers 2012, VTPI). Rate following office rent: chosen |

From year 2, sales carry a third to three quarters of the price in the three towns read year by year.

**Do sales echo the estimate?** Tested by marking every estimate up 25% or down 20% for a year in a copy of the game, 24 starts in six small towns.

| | Estimate down 20% | Unchanged | Up 25% |
|---|---|---|---|
| Lots sold | 682 | 609 | 464 |
| Middle sale price over the builder's sum | 1.08 | 1.13 | 1.23 |
| The same lot's price, sold in both | 0% middle, -1% average | | 0% middle, +5% average |

So bids come from firms' own sums, not the estimate. A high estimate kills the weak sales, and those left look dearer. About a third of an error
feeds back this way. That fades on its own and does not run away. Not tested in the largest city.

## The cost numbers PLAN.md left open

| Item | Settled? | Number | Why |
|---|---|---|---|
| 2. Office cost by height | Mostly | 0.26 per gross foot, tested from 0.15 to 0.45 | The 0.5 and 0.541 are per USABLE foot. Using them with a separate loss of space counts the loss twice. 0.45 is the same study per gross foot. Same-city guides give about 0.14 to 0.17. At 0.26 towers of 18 to 75 floors cost less than today: that stands |
| 3. Flats cost and lost space | **No** | Publish results at 0.10, 0.26 and 0.42 | Studies run from 0.06 to 0.56. The 0.42 sample starts at 5 floors, so it already holds the move from wood to concrete: use it OR the frame step, never both. Space: about 83% usable at 8 floors, 78% at 30, 75% at 60 |
| 4. Rent by floor, rented flats | Partly | 0.03, buildings with a lift only | The 0.07 is sale prices in tall towers. The 0.03 is Swiss rents, read as quoted in another paper. Leave walk-ups alone: 0.07 cut bids on empty lots in Village 2 by 59% |
| 5. Wood and concrete | Yes | Keep 0.68, 0.83 and 1.00 | Six cost sources give 0.60 to 0.76 and 0.68 to 0.90. The step at 8 floors is partly real: heavier piles, lifts, pumps. No physical limit for wood was found, only rising effort at 5 to 6 floors |
| 6. Build time | Yes | 18 months + 0.38 a floor, from 8 floors up | A Korean study of 1,159 buildings and a Toronto rule of thumb agree within about 5 months. Below 8 floors keep today's |

Links, quotes and what could not be opened: `LAND_VALUE_SOURCES.md`.

## What this means for each step of PLAN.md

| Step | Change |
|---|---|
| 1. One copy of each rule | Add two: the site cost read at signing and at start (9), and the price of waiting (11) |
| 2. Every sensible height | Go ahead. It also removes part of the January leaps. Alone it raises what builders can pay by 2% to 29% |
| 3. Starting land price | **Do this first, before 2.** Take the stamp out rather than re-scale it. Pass test: on one opened town, a cost rule change moves the price only as much as it moves the builder's sum |
| New, with 3 | Start the queue at opening (4, 5). Otherwise opening land is too high, then drops in month 13 |
| 4. Height costs | Office 0.26, frame and build time as above. Flats stay open: the owner should see three results. Rent by floor 0.03, lifts only |
| 5. A scheme's own space lowers rent | Still needed. The queue holds back neighbours, not the scheme itself |
| 6. Daylight | No new evidence |
| 7. Limits come off | With the stamp gone, the part of the price that read FAR is gone too. No per-lot conversion of the start price is needed for new games. Old saves: the stamp fades out in 5 years by itself |
| 8 to 10 | No change |

## What is not known

- The fixes were not run together. Row 1 was run on its own; rows 4, 6, 8, 9 and 11 are designs.
- Small towns with much empty land do not agree well: there the builder's sum misses street bids by 31% to 73%.
- The largest city was read at opening on 4 seeds, not over 15 years.
- No player actions, saves, ground leases or landmarks were tested.
