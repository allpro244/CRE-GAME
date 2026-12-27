# How land is priced, what is wrong with it, and what FAR needs (2026-12-22)

An investigation. Nothing in the game was changed. A fresh reviewer attacked the first draft; its corrections are in. Measured on main b53cb6d in a scratch copy: six small towns (1,063 to 1,534
lots, 2 to 4 market seeds each) and the largest city (6,212 lots, 4 seeds). "Measured", "read" and "inferred" are marked where it matters.

## The short answer

1. **Nearly half of an opening land price is made up.** The town generator stamps each lot with a number, and a survey of 24 empty lots
   scales it. It carries 42% to 46% of the largest city's opening price, 20% to 68% in small towns.
2. **That stamp and its survey are why the opening price jumps when cost rules change.** Dealing the largest city again under the draft plan raises its
   land by 40% (+1% to +45%, four seeds). Pricing the same dealt city under both rule sets gives about +16% (-4% to +22%), and on
   three seeds of four the stamp pushes it up more than what builders can pay does. The rest of the 40% is mainly that the survey is out of date on day one.
3. **FAR is almost idle.** Taking FAR out, with everything else held, changes what builders can pay by 0.0% in six of the seven towns and
   -0.3% in the other, at opening rents.
4. **Rivals sign and do not build partly because two sums differ.** About 4 in 10 contracts fail the starting sum on the day they are signed. The two
   sums read a different site cost, a different builder's cost and a different income.
5. **Prices show no sign of running away on themselves**, over the one year tested. Less than half of an error in the estimate reaches later sales.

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

Two things to see. The builder's sum is a small gap between two large numbers, so 1% on the building's value moves that sum by about 5%. And
this sum already counts other empty lots that would build first (the queue). Without them the lot would be $39.9.

## What is wrong

| # | What happens | Why (engine-rs/src) | How big (measured) | The fix | What else it moves | Confidence |
|---|---|---|---|---|---|---|
| 1 | The starting price is a stamp, not evidence | The generator draws $60 to $440 a foot by location with a random +/-15% (`citygen.mjs:3091`, `build.mjs:509`). The survey takes the middle of 24 empty lots and multiplies every lot in town by it (`surveys_open.rs:79`, `land/mod.rs:579`) | See the next table. In the three city-like towns the street's bids follow the builder's sum closely (4% to 12% scatter, 17% to 36% above it) and the stamp badly (51% to 56%). Part of that is built in: bidders use similar sums. In three of the other four towns the stamp follows bids as well or slightly better | Drop the stamp. Opening price = the builder's or holder's sum, with the survey's bids entered as the first sales. **It must come with 11**: see "Lots worth nothing" below | Only taking the stamp out was run: opening land +20% on average in 12 small town runs (-16% to +56%), then +2% on average over years 2 to 15 (-39% to +44%), not clear of chance | High on the cause, medium on the fix |
| 2 | The survey is out of date on day one | It runs before demand is settled, interest rates are set and parking is shared out (`creation/mod.rs:247-259`) | Read again at the opening it gives 20% to 26% less in the largest city, on 4 seeds of 4. In small towns it is off by more than 20% in 16 of 24 | Survey last | Only the start price, so it goes with 1 | High |
| 3 | 24 lots are too few, and the wrong ones | They are empty lots: worse located than the town, and 6% to 15% of what builders would pay for all its land | A different 24 lots move the answer by about 20% to 40% either way | Goes with 1 | | High |
| 4 | Land drops in one month in year 2 | The queue of other lots needs 12 months of records, so it is off until month 13 (`devfeas.rs:198`) | Land falls 16% that month in small towns (4% to 35%, 12 runs of 12) and 8% to 24% in the largest city (4 of 4). With the queue left out it moves -1% (-14% to +11%) in small towns, -5% to +9% in the city | Start the queue at opening, from the town's own yearly wear and the demand it opened with | Opening land lower by a similar amount | High on the fault. The opening demand figure needs a source |
| 5 | At opening every lot can fill its own building | Same cause | Best flats schemes add up to 0.8 to 4.0 times the town's standing flats (0.9 to 3.3 in the largest city, by seed) | The same queue. It already exists; it takes 17% to 30% off land in later years | | High |
| 6 | The queue itself swings | It divides by what the last 1 to 5 years took up, so a slow spell reads as decades of waiting | It takes about a quarter of small town land value in a typical year, but 1% to 80% across towns and years. Inside one town it can move 15 to 53 points in a year | Divide by expected demand, the same forecast builders use for rent | Calmer land. Not tested | Medium |
| 7 | Only heights 1, 2, 4, 8, 14 and the tallest allowed are tried | `land/value.rs:286` | Trying every height adds to the builder's sum: +10% to +29% in small towns, +2% to +19% in the largest city (4 seeds) | Try every sensible height | More 3 and 7 floor flats. Over 15 years, yearly land swings about 19% smaller, average land the same | High |
| 8 | Car parks are either 100% full or empty | One car for every office job, and no lot below 100% if jobs exceed spaces (`devfeas.rs:160`). The rate follows office rent one for one, with no source | In a typical town 37% to 55% of spaces sit in districts read as 100% full (18% to 100% across runs). Real downtowns peak at 50% to 73% full. Parking is 14% to 21% of empty land value in a typical small town, up to 69%, and about 1% in the largest city | Cap at measured fullness, use drivers per job (27% to 41% drive alone in two US downtowns), charge a city parking tax where there is one | At 70% full, empty land loses about 6% (0% to 27%); with a 20% tax about 9% (0% to 40%) | High on the fault, medium on the numbers |
| 9 | Contracts signed and not built (economy row 3, pricing part) | Three differences. The start multiplies cost by a random site draw with a 15% spread (`devplan.rs:73`); signing leaves it out. Signing counts a firm's own crews (4% to 5% cheaper); the start does not. They also read a different income for the same scheme | 42% of 2,072 contracts fail the starting sum the same day (35% to 51% by run). In a second set of 1,248: 34% fail. Without the draw 29%, with the crews 29%, with both 18%, with one cost and one income 9%. Still, about half of the failures when a start falls due would fail either sum: the market moved | One sum for both, and the contract carries its site cost to the start (the draw changes every five years, so about a third would otherwise meet a new one) | Fewer walk-aways. Later: replace the draw, which the no dice rule does not allow | High that the sums differ, medium on how much it cures. Not run |
| 10 | A let building's value leaps in January (economy row 9) | It is marked at its site value when that is higher (`month/value.rs:359`), and the site value is the thin gap above | 300 doublings in 184,000 building years, bunched: six town-years hold 169. In 140 the best height leapt too: one went from 14 to 54 floors and its land from $1,402 to $5,191 a foot. In 162 the queue had just eased | Charge for emptying the building, as buyers already do: it is left out today. Then a steadier queue (6). Trying every height was run and does **not** cure it: 267 doublings against 300 | Net worth and credit lines jump less | High on the cause, low on the cure: the main fix is not run |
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

**What this table can and cannot show.** Dealing a town again re-rolls its firms and cap rates and strikes the out-of-date survey anew. Pricing one dealt
city under both rule sets is the fairer test. The largest city, four seeds: +16%, +15%, +22%, -4%, of which the start price's part is +15, +13, +9 and +4 points.
The stamp also contains FAR (`land/value.rs:236`), so it rises when FAR goes even if no bidder pays more.

## Lots worth nothing

Without the stamp, some lots would open at $0, because nothing pays there and the town's formula gives waiting no value: none or almost none in the
cities, but 0% to 55% of lots in small towns (40% to 55% in four of the six towns on the seed with the highest interest rates). The stamp puts 10% to 17% of those towns' land value there.
Bidders do put a number on such lots: 24 surveyed ones drew bids of about $0.35 a foot. So the fix is to price waiting the way firms do (row 11) and take the
survey's bids in dollars, not as a multiple of a sum that is zero.

## The weights: sourced or chosen?

| Rule | Source |
|---|---|
| Sales and the builder's sum weigh the same at three recent sales | Chosen. The old code says "a stated shape, not fitted". Assessors' standards (IAAO, read) give an order, sales first, but no weights |
| A sale loses half its weight in a year | Chosen. It leans on a lender rule asking for sales inside 12 months, which sets no half life |
| The start price begins at three sales' weight and halves yearly | Chosen, to match the two above |
| Parking price and running cost | Sourced (Colliers 2012, VTPI). Rate following office rent: chosen |

From year 2, sales carry a third to three quarters of the price in the three small towns read year by year, and about 60% in the largest city.

**Do sales echo the estimate?** Tested by marking every estimate up 25% or down 20% for a year in a copy of the game, 24 starts in six small towns.

| | Estimate down 20% | Unchanged | Up 25% |
|---|---|---|---|
| Lots sold | 682 | 609 | 464 |
| Middle sale price over the builder's sum | 1.08 | 1.13 | 1.23 |
| The same lot's price, sold in both | 0% middle, -1% average | | 0% middle, +5% average |

So bids come mostly from firms' own sums. A high estimate stops the weak sales, those left look dearer, and the ones that do sell go for a little more.
Roughly a third of an error shows up in the next year's sales (0.3 to 0.4). Below one, that suggests errors fade rather than grow, but nothing longer than a year
and no large city was tested.

## The cost numbers PLAN.md left open

| Item | Settled? | Number | Why |
|---|---|---|---|
| 2. Office cost by height | Mostly | 0.26 per gross foot, tested from 0.15 to 0.45 | The 0.5 and 0.541 are per USABLE foot. Using them with a separate loss of space counts the loss twice. 0.45 is the same study per gross foot. Same-city guides give about 0.14 to 0.17. At 0.26 towers of 18 to 75 floors cost less than today: that stands. No source supports 0.26 above 60 floors |
| 3. Flats cost and lost space | **No** | Publish results at 0.10, 0.26 and 0.42 | Studies run from 0.06 to 0.56. The 0.42 sample starts at 5 floors, so it already holds the move from wood to concrete: use it OR the frame step, never both. Space: about 83% usable at 8 floors, 78% at 30, 75% at 60 |
| 4. Rent by floor, rented flats | Partly | 0.03, buildings with a lift only | The 0.07 is sale prices in tall towers. The 0.03 is Swiss rents, read as quoted in another paper. Leave walk-ups alone. The draft plan, with 0.07, cut bids on empty lots in Village 2 by 59%; without rent by floor they barely moved |
| 5. Wood and concrete | Yes | Keep 0.68, 0.83 and 1.00 | Six cost sources give 0.60 to 0.76 and 0.68 to 0.90. The step at 8 floors is partly real: heavier piles, lifts, pumps. No physical limit for wood was found, only rising effort at 5 to 6 floors |
| 6. Build time | Yes | 18 months + 0.38 a floor, from 8 floors up | A Korean study of 1,159 buildings and a Toronto rule of thumb agree within about 5 months. Below 8 floors keep today's |

Links, quotes and what could not be opened: `LAND_VALUE_SOURCES.md`.

## What this means for each step of PLAN.md

| Step | Change |
|---|---|
| 1. One copy of each rule | Add two: the sum read at signing and at start (9), and the price of waiting (11) |
| 2. Every sensible height | Go ahead. It calms yearly swings but does not cure the January leaps. Alone it raises what builders can pay by 2% to 29% |
| 3. Starting land price | **Do this first, before 2.** Take the stamp out rather than re-scale it, together with row 11 so no lot opens at nothing. Pass test: on one opened town, a cost rule change moves the price only as much as it moves the builder's sum |
| New, with 3 | Start the queue at opening (4, 5). Otherwise opening land is too high, then drops in month 13 |
| 4. Height costs | Office 0.26, frame and build time as above. Flats stay open: the owner should see three results. Rent by floor 0.03, lifts only |
| 5. A scheme's own space lowers rent | Still needed. The queue holds back neighbours, not the scheme itself |
| 6. Daylight | No new evidence |
| 7. Limits come off | With the stamp gone, the part of the price that read FAR is gone too. No per-lot conversion of the start price is needed for new games. Old saves: the stamp fades out in 5 years by itself |
| 8 to 10 | No change |

## What is not known

- The fixes were not run together. Taking the stamp out and trying every height were each run on their own; rows 4, 6, 8, 9, 10 and 11 are designs.
- Small towns with much empty land do not agree well: there the builder's sum misses street bids by 31% to 73%.
- The largest city was read at opening on 4 seeds and over its first 3 years, not 15.
- Before the queue starts, land in small towns falls a quarter against costs in the first 11 months (middle run; -52% to +31%), as cap rates rise and rents
  lag costs. In the largest city it rises 24% to 119%. That is the opening economy settling, not the land sum, and was not studied.
- No player actions, saves, ground leases or landmarks were tested.

Measuring code: `broadway-and-wall/land-study/`.

## After the height cost (2026-12-22): why opening land rose

Opening land rose 1% to 46% when height was priced by its sources and builders could find the best height. Two causes, split on the same seeds:

| Town | Land | Builders' sum | Opening price (made up) | Share of the rise that is the made-up price |
|---|---|---|---|---|
| Metropolis 4 | +45% | +39% | +55% | 47% |
| Metropolis 6 | +36% | +39% | +32% | 43% |
| Largest city, 777 | +46% | +21% | +81% | 73% |
| Largest city, 4242 | +25% | 0% | +62% | 99% |
| Village 1 | +29% | +33% | +15% | 14% |
| Village 2 | +34% | +50% | 0% | 0% |
| Harbour 3 | +1% | +7% | -3% | none |
| Harbour 5 | +19% | +22% | +15% | 37% |

- The builders' part is real: the old search offered 1, 2, 4, 8, 14 floors and the tallest, and most lots pay best in between.
- The other part is the known fault: the generator's price times a survey of at most 24 lots. It fades as lots sell; over years 5 to 15 the largest city's land is within 1.5% of before.

## Land prices no longer jump, and no lot is nearly free (2026-12-22)

Two faults were left: land moved 5% to 14% in a typical month, and small lots in small towns fell to a few hundred dollars or less. Both are fixed.

**The jumps.** A lot's price was this month's evidence and nothing else, and most of that is what a builder could pay, which is what little is left after the cost of building. It moves several times over with each month's rents, yields and queue for crews. Now each lot keeps its price and moves toward the month's evidence, half of the way in a year (`month/apprmonth.rs` tick_land_kept), as owners and appraisers do. What the evidence says, and so what land costs over the years, is not changed. That is why builders go on building, where the trial below stopped them.

**The nearly free lots.** Where nothing pays to build, a lot was worth almost nothing. The least any lot is worth is now what a house lot fetches in the cheapest hundredth of US neighbourhoods: $8,200 a quarter acre in 2012 to 2019, $5,860 in the dollars of 2000, and more a foot for a smaller lot (`land/value.rs` house_lot_psf). A lot of 1,435 sq ft is worth at least about $3,500.

Five years each, before and after, no player:

| Town (seed) | Typical monthly move | Largest monthly moves | Average land price per sq ft | Cheapest lot | Starts | New floor space, m sq ft | Firms failed |
|---|---|---|---|---|---|---|---|
| Village 1 (777) | 13.8% to 1.4% | -78%, +93% to -4%, +3% | $36 to $50 | $152 to $5,681 | 23 to 26 | 0.42 to 0.29 | 17 to 17 |
| Village 1 (4242) | 9.8% to 1.1% | -45%, +52% to -3%, +3% | $24 to $26 | $224 to $4,704 | 26 to 24 | 0.30 to 0.27 | 15 to 21 |
| Harbour 3 (777) | 8.3% to 0.5% | -32%, +38% to -1%, +2% | $93 to $89 | $95 to $5,716 | 57 to 58 | 0.93 to 0.78 | 23 to 23 |
| Harbour 3 (4242) | 7.0% to 1.0% | -22%, +38% to -2%, +2% | $44 to $40 | $773 to $4,773 | 15 to 31 | 0.23 to 0.40 | 14 to 16 |
| Metropolis 4 (777) | 8.2% to 0.9% | -53%, +47% to -2%, +4% | $581 to $619 | $128,823 to $188,293 | 61 to 70 | 1.42 to 1.76 | 59 to 68 |
| Metropolis 4 (4242) | 5.1% to 0.7% | -52%, +52% to -1%, +3% | $508 to $411 | $94,013 to $94,013 | 56 to 45 | 1.36 to 1.23 | 59 to 56 |
| Largest city (777) | 7.8% to 0.6% | -18%, +43% to -2%, +2% | $463 to $427 | $49,353 to $68,398 | 158 to 153 | 7.36 to 8.09 | 22 to 27 |
| Largest city (4242) | 12.3% to 0.6% | -37%, +41% to -2%, +3% | $232 to $227 | $6,328 to $23,042 | 166 to 118 | 8.73 to 6.70 | 24 to 30 |

Floor space is up 2% over the three small towns and down 8% in the largest city, where one seed is up 10% and the other down 23%. The cheapest lot is read once a year.

The price a lot is read at is kept in the save: two numbers a lot.

## Land priced from past sales: tried, not in the game (2026-12-22)

The owner asked for a price read off comparable sales, adjusted for demand and size. A trial did it (commit 31b9ce407, in the history of the branch claude/land-value), and it missed one condition: building must go on at a similar rate. In the largest city it did not.

Each town was played five years, today's pricing first, then prices from sales. Two seeds of each.

| Town | Land's typical monthly move | Largest monthly moves | Starts by other builders | New floor space, m sq ft | Firms failed |
|---|---|---|---|---|---|
| Village 1 (777) | 13.8% to 1.1% | -78%, +93% to -4%, 0% | 23 to 21 | 0.42 to 0.22 | 17 to 35 |
| Village 1 (4242) | 9.8% to 1.1% | -45%, +52% to -11%, +2% | 26 to 17 | 0.30 to 0.18 | 15 to 14 |
| Harbour 3 (777) | 8.3% to 0.6% | -32%, +38% to -4%, +4% | 57 to 30 | 0.93 to 0.58 | 23 to 17 |
| Harbour 3 (4242) | 7.0% to 0.7% | -22%, +38% to -12%, +3% | 15 to 16 | 0.23 to 0.25 | 14 to 30 |
| Metropolis 4 (777) | 8.2% to 0.5% | -53%, +47% to -4%, +1% | 61 to 60 | 1.42 to 1.55 | 59 to 65 |
| Metropolis 4 (4242) | 5.1% to 0.5% | -52%, +52% to -2%, +6% | 56 to 47 | 1.36 to 1.44 | 59 to 53 |
| Largest city (777) | 7.8% to 0.7% | -18%, +43% to -13%, +5% | 158 to 68 | 7.36 to 4.72 | 22 to 42 |
| Largest city (4242) | 12.3% to 0.9% | -37%, +41% to -8%, +8% | 166 to 42 | 8.73 to 1.60 | 24 to 41 |

What was asked about, on the first version and on this one:

- **Land falls in the first year.** No lot has sold when a game opens, so the first price is what builders could pay that day. The first sales come in lower, and so do the builders' own sums. The fall was 27% in Village 1 and Metropolis 4 and 13% in Harbour 3. It is now 17%, 11% and 5%.
- **Demand 60 in Metropolis 4 at year 5, $960 against a builder's sum of $343.** The first version set what a better street is worth with a formula, and it did not follow the town. The price now follows a curve read off the town's own building sums: $763 against $585.
- **Demand 80 in Metropolis 4 at the opening, $3,800.** With today's pricing it is $1,075 with the height limits on and $1,765 with them off, so the limits are $690 of it. The rest was the formula. It is now $3,205 against a builder's sum of $2,640.

A tenth of an acre, price per sq ft and what a builder could pay (seed 777):

| Demand | Village 1, opening | Village 1, year 5 | Harbour 3, opening | Harbour 3, year 5 | Metropolis 4, opening | Metropolis 4, year 5 |
|---|---|---|---|---|---|---|
| 20 | 13, 19 | 18, 28 | 16, 19 | 28, 26 | 134, 82 | 217, 125 |
| 40 | 17, 22 | 18, 30 | 22, 20 | 36, 27 | 155, 87 | 246, 113 |
| 60 | 95, 77 | 29, 43 | 54, 43 | 84, 65 | 958, 764 | 763, 585 |
| 80 | 408, 413 | 171, 73 | 204, 170 | 221, 197 | 3,205, 2,640 | 2,382, 1,977 |

**Likely cause, not proven.** Under today's pricing, the best land in the largest city is asked at about 60% of what a builder could pay on it, so a builder keeps the difference. From sales it is asked at close to all of it. The town also opens with 8 buildings planned by firms and not 61, because the opening's own builders face the higher price. The next step is to read the opening's builders and the sellers' asks on the new price before trying it again.

**Playing years before the game starts.** Two years of play before the opening cut the largest later monthly move to between 2% and 5% in small towns, but 17 to 25 of about 155 firms had failed by the opening. It also needs a start year that can move, which about 180 places in the code read as fixed.

## The land index, and land that opens cheap (2026-12-25)

**The index did not follow land.** The Market page draws the land index. It was read off the bids over the map generator's own number for each lot, and nothing is priced on that number any more. On ten Great City maps it moved 0.5 to 2.5 times in the first year while the lots rose 1.1 to 6.9 times, often the other way. On one city map (seed 20261) it opened at 0.003 and rose 42 times while the lots rose 1.7 times. In a new town it now moves by what each lot's own price did in the month, averaged, a lot against itself (repeat sales: Bailey, Muth and Nourse, 1963). A town dealt while the generator's number still counted keeps the old index. `engine-rs/tests/land_index.rs` holds the two together. Lenders read the index too, for how risky land is, so it moves results a little: nothing clearly worse over 10 small towns (25 years) and 10 Great City maps (10 years).

**Why land opens cheap.** Before any sale the town asks its firms what they would pay for 16 buildings of each class. Sixteen are too few to tell what good condition takes off a cap rate, so that effect opens at about a third of what the first year's bids show. New buildings open too cheap, and so does the land they would stand on, and both climb as the evidence comes in.

**Asking 72 buildings a class, as many as the brokers' record holds: tried, not in the game.** Lots' rise in the first year, Great City:

| Seed | 777 | 4242 | 99 | 11 | 222 | 3333 | 555 | 6060 | 8181 | 12007 |
|---|---|---|---|---|---|---|---|---|---|---|
| Asking 16 | 1.25 | 1.29 | 1.16 | 1.20 | 1.64 | 1.11 | 1.32 | 6.89 | 1.37 | 1.55 |
| Asking 72 | 1.07 | 1.26 | 1.20 | 1.00 | 1.26 | 1.11 | 1.40 | 1.27 | 1.04 | 1.50 |

Great City gets nothing worse for it. Small towns do: over 25 years late loans go from 0.81% to 1.01% of all loans (up in 8 of 10), and forced sales from 63 to 75 a town (up in 6 of 10; an earlier run of the same change had them up in all 10). Why a better opening read does that is not known. The next step is to find which loans run late: the ones dealt at the opening, or those made on the new values.

## An appraisal against what buyers pay (2026-12-26)

The question: an empty shed whose owner had to sell asked $471,000 with its site appraised at $1.57M. Which side is wrong? Every building and lot in 10 small towns over 25 years and 3 Great City maps over 10, once a year: the appraisal against the best bid any firm would make that day. The tool is `tools/appraisal-gap.mjs` with `engine-rs/src/bin/appraisal-gap.rs`.

**How wide, on main at #2068.** Best bid over appraisal:

| | Small towns: middle | Bid under half | Great City: middle | Bid under half |
|---|---|---|---|---|
| Sheds | 0.95 | 3.9% | 0.96 | 0.4% |
| Apartments | 0.92 | 0.8% | 0.88 | 0.0% |
| Shops | 0.91 | 3.2% | 0.92 | 2.6% |
| Offices | 0.83 | 10.5% | 0.85 | 0.3% |
| Empty buildings | 0.88 | 9.4% | 0.91 | 5.7% |
| Under a tenth of the feet a new building would have | 0.85 | 18.6% (of 43) | 0.90 | 15.1% |
| Appraised at what they earn | 0.92 | 2.9% | 0.90 | 0.2% |
| **Appraised at their site** | **0.76** | **26%** | **0.79** | **23%** |
| Empty lots | 0.13 | 63% | 1.08 | 25% |

Age hardly matters: 0.95 under 10 years, 0.91 over 60.

**The appraisals are not the wrong side.** Sales are the test. US institutions' buildings sold 12% away from an appraisal made two quarters before, either way, and 4 to 5% net (Cannon and Cole, 1984 to 2010, https://ideas.repec.org/p/pra/mprapa/52621.html). The game's unforced sales land 9% away in small towns and 14% in Great City, 4% and 12% under. Buildings appraised at their site sell at 97% of it in small towns (334 unforced sales, on main at #2066).

**What is short is money.** Money aside, the keenest firm would pay 1.4 times the appraisal of a site under an old building in small towns and 1.7 in Great City. In 94 to 96% of the readings it cannot: its cash is promised to the other sites it holds. What was wrong was how sellers answered that:

1. A private owner a year ahead of its loan falling due asked at once what the best buyer had the money for that day. A firm in that place asks its own number and comes down. Now both do, until a sale begun that month would close too late. One that owes more than its building fetches waits for the loan to fall due.
2. A private owner was put up for sale at a forced price after **one** missed payment, and stayed there when it had caught up. It now takes what the town's loan books call a default, 90 days or an unpaid balloon (12 CFR 217.101), and an owner that catches up withdraws.
3. A forced seller's ask could only fall. A lot listed in a month nobody had cash asked $4,714 with a builder in town that would pay $118,000. The broker's price is now this month's, up or down, for firms and their receivers too.
4. A firm bidding on a lot left out what its investors have promised it, where its last price for the same lot counted it.

**Tried, not in the game: a new builder founded for any site still for sale**, where today one is founded only for a site withdrawn unsold. It founds more builders (3.6 to 4.0 a year) and as many more fail (3.4 to 3.7, both 1% luck), and builds nothing more.

**What it did**, nobody playing, main at #2072 against main with all of it but the rule for an owner that owes more than its building fetches. That rule was added after; the branch replayed with it, on #2067, keeps the same forced sales (12.8% and 2.1% of sales) and sales (6.4% and 8.6% of buildings).

| | 20 small towns, 25 years: before | After | Luck | 3 Great City maps, 10 years: before | After (three maps cannot show under 25% luck) | Real |
|---|---|---|---|---|---|---|
| Forced, share of sales | 16.7% | 12.8% | 0% | 3.8% | 2.2% | 2 to 3%, 20% at the worst |
| Forced sales a year | 7.4 | 4.8 | 0% | 17.6 | 9.8 | |
| Buildings sold a year | 7.2% | 6.4% | 0% | 8.9% | 8.9% | about 5.5% |
| **Sale price a foot** | **$248** | **$259** | **0%** | $402 | $412 | |
| Empty land sold, a foot | $65 | $77 | 12% | $195 | $210 | |
| Buildings started a year | 7.1 | 7.1 | 84% | 37 | 41 | |
| Loan balances late (firms) | 0.38% | 0.34% | 44% | 0.46% | 0.27% | |
| New loan to a private owner, share of value | 29.8% | 31.3% | 1% | 31.4% | 31.8% | |
| Firms that fail a year | 3.3 | 3.3 | 51% | 9.7 | 10.2 | |
| Shed rent | $13.0 | $13.3 | 1% | $20.6 | $21.0 | |
| Unforced sale price over appraisal, middle | 0.97 | 0.96 | | | | |
| Average gap between the two, either way | 9.4% | 9.8% | | | | 12% |

**Sale prices rise 4% in small towns, up in 16 of 20.** They are on hold; this was not aimed at them. Fewer owners give buildings away, and the tape other prices are read off has fewer giveaways on it.

**What it did not do.** Low bids on old buildings worth their site: 1.4 to 1.0 in every 1,000 buildings bid under half (16% luck). The most a lender's tests allow passes the best bid in 3.7% and 4.5% of readings (11% luck). Both rest on how little cash builders have.

**Bad years still hurt.** Ten small towns, the four years after the event, on main at #2067 (`tools/shocks.mjs`). Forced sales of buildings, their middle price against the appraisal, and a foot:

| | Before: sales | Of appraisal | A foot | After: sales | Of appraisal | A foot |
|---|---|---|---|---|---|---|
| Nothing happens | 239 | 0.86 | $107 | 160 | 0.84 | $142 |
| Lenders cut lending in half | 384 | 0.73 | $77 | 278 | 0.82 | $112 |
| Rates up 3 points | 425 | 0.74 | $57 | 301 | 0.78 | $59 |

A crunch brings 74% more forced sales than a quiet town has (61% more before) and a rate rise 88% (78%). The discount in a crunch is shallower than it was: 18% under the appraisal, from 27%.

## Buildings nobody touched whose appraisal leaps (2026-12-26)

The question: 1 Broad St went from $1.73M to $5.09M in a January and back. What is left of such leaps, and which part of the appraisal makes them? Every standing building in 20 small towns over 25 years and 6 Great City maps over 10, every month, nobody playing: `engine-rs/src/bin/appraisal-moves.rs` plays, `tools/appraisal-moves.mjs` names the part.

| Moves of 30% or more in a month, before | Small towns | Great City |
|---|---|---|
| In a million building months | 2,187 | 1,012 |
| All | 7,369 | 3,291 |
| Of them with the same tenants | 185 | 246 |
| The wait for a tenant | 2,887 | 1,502 |
| Under 75% let | 2,172 | 429 |
| The building's own rent, after a lease | 1,980 | 810 |
| The site | 131 | 503 |
| Rents signed over or under the market | 161 | 33 |
| The location premium | 29 | 12 |

**Cured**
- **The lot's price inside the letting up mark.** #2052 took the lot's own price out from under standing buildings, and one copy was left: for its first years a building with empty space was marked at that price at least, with nothing off for clearing. Full, it was not. So one empty flat added $3.4M. It goes from the first month played, as other rules do while openings are on hold.
- **The location premium.** It was one number for each ten points of an address's score. It is read across them now, as rent and vacancy are. With the same tenants it made 20 leaps in the small towns, and makes none.

The count hardly moves (7,343 and 3,265): both faults are rare and large.

**The wait for a tenant, cured after them.** It takes the leaps from 7,459 to 6,336 in small towns and from 2,775 to 2,027 in Great City. It goes from the first month played: before the game opens, the clock for each use took 5.5% off small towns' land (160 towns, 3% luck).
- The months a space had stood dark were added to its wait. 4 small towns over 15 years:

| Shops dark for | Months until they let | The appraisal | The market's own clock |
|---|---|---|---|
| Under 1 month | 9 | 10 | 10 |
| 6 to 12 months | 12 | 22 | 13 |
| Over 2 years | 9 | 50 | 18 |

- A building of two uses let its shops on the flats' clock. That was the gap in `test/delivery-networth.mjs`.

**Not faults**
- A shop's own lease moves its market rent by two thirds of the surprise. The leases bear that out: a shop that lets over the market goes on doing so (between buildings 0.18 to 0.21 in logs, one deal's noise 0.24 in small towns and 0.16 in Great City).
- A lease renewed: the cost of emptying the building goes up the same day, and rent above the market lasts for years more.
- Great City's land in its first months is still settling. Most of its leaps in the site are then.

## Empty space, by how much of it there is (2026-12-27)

The question: falling under 75% let took a cut in the appraisal all at once, over the rent lost and the commission already counted. It was the largest single cause of leaps in small towns.

**What the cut is.** Each quarter brokers ask the same firms for the same buildings let and wholly empty (`surveys.rs`). The difference, past the rent lost and the commission, is what buyers ask for filling an empty one: mostly 3% to 14%. The appraisal took all of it off any building under 75% let.

**Twenty leaps, drawn at random** from the 5,640 in 20 small towns where the cut came or went. Each part is a share of the building's value let:

| Town, month | Let before and after, sq ft | Rent lost, commission | Its market rent | The cut | Right? |
|---|---|---|---|---|---|
| t6 11 | 0 to 10,565 | 12% | 0% | 15% | Yes, wholly empty |
| t10 260 | 2,460 to 0 | 9% | 12% | 12% | Yes |
| t11 196 | 3,291 to 0 | 22% | 5% | 4% | Yes |
| t20 198 | 6,909 to 0 | 28% | 7% | 6% | Yes |
| t2 70 | 0 to 3,127 | 11% | 1% | 9% | Yes |
| t2 131 | 0 to 6,070 | 19% | -6% | 17% | Yes |
| t7 119 | 0 to 4,707 | 13% | 11% | 6% | Yes |
| t16 268 | 0 to 1,923 | 1% | 34% | -2% | Yes |
| t11 300 | 2,698 to 7,238 | 2% | 22% | 43% | No, part of it was let all along |
| t16 52 | 2,226 to 10,133 | 2% | 44% | 6% | No |
| t3 287 | 19,808 to 24,387 | 2% | 21% | 7% | No |
| t20 285 | 46,171 to 47,593 | 0% | 7% | 15% | No: 15% of an office over 1,422 sq ft |
| t8 194 | 3,345 to 7,604 | 3% | 0% | 23% | No |
| t14 110 | 9,881 to 14,741 | 3% | 20% | 10% | No |
| t11 107 | 19,267 to 10,630 | 3% | 31% | 15% | No |
| t3 154 | 4,731 to 7,823 | 5% | 10% | 11% | No |
| t10 41 | 3,367 to 6,454 | 5% | -4% | 20% | No |
| t20 53 | 1,795 to 3,591 | 4% | 14% | 10% | No |
| t1 39 | 8,344 to 11,457 | 1% | 85% | 1% | No |
| t20 169 | 11,378 to 6,636 | 3% | 19% | 30% | No |

8 of the 20 are wholly empty on one side, and there the cut is right. In 12, and in 2,427 of the 5,640 (43%), part of the building was let all along and it was charged for filling space that was already full.

**Is the cut on a wholly empty building right?** Yes, in this town. Empty buildings sell for 1.00 of an appraisal that has it. So a one tenant building does fall about 20% the month it empties: 13 points for the wait, the fit out and the commission, and 7 for whoever takes that on.

**What each firm would pay** for the same 1,085 buildings (two small towns and a Great City map), over what it would pay for them let. The second best bid:

| Let, of what it lets in a usual year | Every firm | Without core funds |
|---|---|---|
| 80% | 0.98 | 0.99 |
| 76% | 0.90 | 0.99 |
| 50% | 0.89 | 0.98 |
| Empty | 0.87 | 0.95 |

So the step is in the bids, and it is core funds leaving. They buy nothing under 75% let (`building_gate`, `firmplans.rs`). The rule it comes from is about a whole fund: 75% of its gross assets in properties at least 75% let (https://user.ncreif.org/data-products/funds/).

**The cure** (`value::unlet_cut`). A building gives up that share of the cut which is left to fill, by the rent lost and the commission: space that takes longer to let counts for more. Nothing at the usual vacancy, all of it empty, and no step. It goes from the first month played. Openings are the same to the byte on 26 maps. By the second month all buildings together are worth 0.11% more in 20 small towns and 0.04% more on 3 Great City maps; 1 building of 9,384 and 6 of 12,975 moved over 30%.

**Leaps, and the price against the appraisal a month before.** Main at `28c050b4e`, three runs a town on each side, all firms' cash moved by $1,000 and $2,000 for the second and third:

| Moves of 30% or more in a month | 20 small towns, 25 years | 6 Great City maps, 10 years |
|---|---|---|
| All, three runs added up | 18,382 to 13,805 | 6,393 to 5,679 |
| Main's three runs | 6,153, 6,484, 5,745 | 2,110, 2,318, 1,965 |
| With the cure | 4,511, 4,727, 4,567 | 1,883, 1,891, 1,905 |
| Of them, the cut | 7,140 to 3,317 | 1,288 to 840 |

| Price over appraisal, middle sale, not forced | Small towns | Great City |
|---|---|---|
| Full | 1.00 to 1.00 | 1.00 to 1.00 |
| 75% to 97% let | 0.99 to 1.00 | 0.99 to 1.00 |
| Part empty, under 75% let | 1.02 to 0.97 | 0.99 to 0.97 |
| Empty | 1.00 to 1.00 | 0.99 to 0.99 |

**Everything else moves by no more than luck** (the same runs):

| | Small towns | Luck | Great City | Luck |
|---|---|---|---|---|
| Sale price of buildings, a foot | $272 to $271 | 70% | $449 to $448 | 78% |
| Buildings sold a year | 30.4 to 30.0 | 34% | 465 to 467 | 63% |
| Forced, share of sales | 7.3% to 7.5% | 39% | 1.6% to 1.9% | 38% |
| Forced listings a year | 3.7 to 3.8 | 31% | 15.2 to 17.3 | 9% |
| Listings owners chose, a year | 29.3 to 29.1 | 62% | 477 to 476 | 88% |
| Loans late | 0.17% to 0.19% | 42% | 0.49% to 0.51% | 81% |
| New loans a year | 48.5 to 47.6 | 11% | 374 to 374 | 100% |
| Buildings started a year | 6.4 to 6.4 | 55% | 43.4 to 42.2 | 31% |
| Office rent, a foot | $52.8 to $52.4 | 21% | $80.3 to $80.2 | 66% |
| Industrial yield | 7.91% to 7.85% | 1% | 6.60% to 6.55% | 53% |

The industrial yield is the one low figure of some 90 looked at in small towns, and the run below has it going the other way.

**Again on main with #2094 and #2098** (`390fd27`, one run a town): 5,926 to 4,780 leaps in small towns and 1,874 to 1,802 in Great City. Sale price a foot $271 to $279 (8% luck) and $451 to $456 (34%).

**Still wrong**
- A building part empty and under 75% let is appraised about 3% over what it sells for, where it was 2% under in small towns. Its buyers still lose core funds all at once at 75%. Letting a core fund hold a quarter of its money in such buildings, as the rule it comes from does, would close it. That changes who buys what, so it was not done here.
- Most leaps that are left come with a lease: the wait for a tenant, and what a building's own lease says of its market rent.

## Land that leaps, and sheds nobody would pay for (2026-12-26)

Seed 12007, Great City: a lot bought for $1.50M was appraised at $85.89M 17 months later, a bank lent $19.4M on it, and it sold for $8.69M.

**Why.** Each sale was kept as its price over what a builder would pay for that lot **that month**, and a district's middle ratio was put on every lot in it. What a builder would pay is what little is left after the cost of building. It moves several times over in a year. A lot sold when that sum was near nothing read at 50 or 100 times, and the ratio was then put on lots whose sum had come back.

**Now a sale is read as an appraiser reads one** (`read_sales`, `month/apprmonth.rs`).
- Every sale in town is evidence for every lot, after allowing for the address, the feet that may be built, the size of the lot and the builder's sum. How much each of those is worth is read off the sales themselves.
- A sale loses half its weight in a year. One far off the rest counts for little (Student's t, 4 degrees of freedom: Lange, Little and Taylor, 1989).
- It starts from what the town's empty lots are carried at, worth as much as three sales, so a thin market leans on what it knew.
- How much the reading counts for on a lot depends on how many sales were like that lot. Nothing is capped.
- The day a game opens is read the old way, since opening prices are on hold.

Tested first on main's own unforced sales, each one guessed from earlier sales only. The root mean square miss, in logs (smaller is better); guesses out by three times or more fall from 15% to 7% and from 11% to 7%:

| | 6 Great City maps, 2,259 sales | 20 small towns, 3,780 sales |
|---|---|---|
| The district's ratio times the builder's sum | 0.84 | 0.79 |
| Price a foot of what may be built, by district | 0.78 | 0.93 |
| **The reading used now** | **0.63** | **0.65** |

**Old buildings on rich sites.** They were appraised at their whole site, cleared. In Great City the same sheds sold again and again at about what they earn. An appraisal now takes what the building earns and the share of the step up to its site that buyers have paid lately (`site_share`): 0.5 to 1.2 on the six Great City maps after ten years, 0.8 to 1.1 in 20 small towns after 15. It is the weighted mean ratio assessors check values by (IAAO, Standard on Ratio Studies).

**Tried and taken out: a lot's own sale moving its price half way to what it fetched.** A cheap sale turned out to say nothing of the lot. Over some 28,000 resales within three years, lots first sold at a tenth to a fifth of their appraisal sold again at 1.1 to 1.7 times that same appraisal, whether the first owner was forced or not. They were bargains, and the appraisal was right.

**Lenders.** On a lot of yours, or a competitor's lot whose loan falls due, a lender counts the appraisal or what somebody would pay, whichever is less: the second best offer in town, or the lot's own worth to a builder or as a car park (`lent_on`, `bidround.rs`). Banks lend at most 65% on raw land, not 70% and 75% (12 CFR 365, appendix A).

**A loan request** goes when its building does (`withdraw_asks`, `privatecredit.rs`).

`engine-rs/tests/land_sales_read.rs` holds all four. Each fails on main. There, two odd sales raise another lot's reading 41 times; here, 1.07.

**What it did**, nobody playing, three runs a map each side (as dealt, and with $1,000 and $2,000 more for one firm), on main with #2096. Main's own three runs mostly differ by a few per cent of each figure. Luck is how often chance alone would move the maps this much; six maps cannot show under 3%.

| | Great City, 6 maps, 10 years: main | Now | Luck | 20 small towns, 15 years: main | Now | Luck |
|---|---|---|---|---|---|---|
| Land appraisals that move over 30% in a year | 24.9% | 14.9% | 3% | 19.4% | 14.9% | 0% |
| ...that more than double or halve | 4.81% | 0.50% | 3% | 3.48% | 2.56% | 12% |
| Biggest rise of one lot in a year | 14.8 times | 3.90 times | 3% | 4.88 times | 3.81 times | 2% |
| Sales reading that doubles or halves in a year | 27.9% | 9.53% | 3% | 22.1% | 7.39% | 0% |
| Sales reading over 3 times what the lot is carried at | 5.68% | 0.29% | 3% | 3.81% | 1.01% | 0% |
| Lot appraisal against its price, average gap | 48.8% | 42.1% | 6% | 52.4% | 51.7% | 74% |
| **Old building on a rich site**, appraisal over price | 1.41 | 1.21 | 6% | 1.17 | 1.13 | 42% |
| ...appraised at over twice its price | 31.4% | 23.0% | 6% | 12.0% | 9.73% | 67% |
| ...in a forced sale, over twice | 49.5% | 40.1% | 41% | 26.6% | 22.7% | 78% |
| **Empty lots carried at, a foot** | $28.0 | $21.8 | 6% | $30.2 | $26.1 | 0% |
| Lots sold, a foot | $24.5 | $20.3 | 3% | $38.0 | $33.5 | 6% |
| Lots sold a year | 60.2 | 86.0 | 6% | 16.5 | 17.2 | 41% |
| Loans on land, $M | 23.1 | 22.4 | 91% | 3.75 | 2.83 | 0% |
| Of them late | 7.57% | 2.54% | 3% | 2.69% | 2.80% | 91% |
| Buildings started a year | 37.5 | 40.7 | 53% | 7.71 | 7.90 | 41% |
| Sale price of buildings, a foot | $266 | $265 | 72% | $264 | $261 | 43% |
| Late loans, of all | 0.94% | 0.73% | 16% | 0.49% | 0.49% | 99% |
| New firms a year | 7.43 | 7.49 | 100% | 3.61 | 3.59 | 88% |
| Firms failed a year | 6.76 | 6.74 | 94% | 2.72 | 2.76 | 70% |

**Playing it: the lots strategy** (`STRATS=lots`, $10M, six Great City maps, 12 years; both sides just before #2094). It buys the dearest empty lots it can and resells them.

| | Main | Now |
|---|---|---|
| Lots held whose January appraisal more than doubled on the last | 29 of 2,333 | 5 of 3,018 |
| The biggest such rise | 207 times | 3.3 times |
| Januaries that raised net worth by half or more | 6 of 72 | 2 of 72 |
| Net worth after 12 years, middle of the maps | $32.8M | $23.2M |

Neither of the two that are left is an appraisal leaping. In one, lots bought far under their opening price in month 3 are counted at it (see below). In the other a seller asked $64,000 for a lot appraised at $18.8M.

**What is still wrong**
- 23% of old buildings on rich Great City sites still sell, unforced, for under half their appraisal (31% on main). Buyers pay 73% of the step up on a site worth $1M and 20% on one worth $10M, because few firms have that much. Reading the share by the size of the site was tried, and it guessed prices hardly better.
- A lot sells 42% to 52% away from its appraisal on average, either way (49% and 52% on main).
- Empty lots are carried at 14% to 22% less than on main, because the leaps mostly went up. Opening prices are the same to the byte on all 26 maps. In the first month played, land in three small towns was worth 0% to 1.4% more than on main.
- **Buying cheap can still double your net worth in the first January.** Opening prices are on hold, and some lots open at many times what they are worth. On seed 5150 a lot that opened at $12M was asked at $1.2M in month 3, counted at $8.1M in January and sold for $1.2M in month 85. Starting all lots at the new reading in the first month would cure it, and would cut that town's empty land by two thirds in a month, so it was not done.
