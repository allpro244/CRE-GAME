# What it costs to build, whether it is right, and what to fix (2026-12-22)

An investigation, measured on main ba889c7 before anything was changed, on generated towns only. What has been built since is in section 9.

**How to read it.** *Measured* means it came out of the running engine. *Source* means a published figure, linked. *My view* is judgement.
Game money is turned into 2025 US construction dollars by dividing by the game's cost index, because the game's price level is a random draw at the start.
"Small towns" are Hamlet and Town. "City" and "Great City" are those sizes in the new game screen.

## 1. Verdict

1. The cost of one building is mostly right: price per foot, the rise with height, soft costs and overruns all sit inside real ranges.
2. Costs do rise too fast in small towns: 17% in year one and 43% in five years, while prices in general rise 14% (average of 10 games).
3. That is not labor or materials. It is a start-up mistake plus builders charging for work nobody has ordered, and removing both cuts the five year rise by more than half (50% to 21% in the four games replayed).
4. Costs are good enough to run without height limits: flats and offices stop at believable heights for their land price.
5. Four things are plainly wrong and playable as exploits: cost plus contracts carry no price risk, big jobs cost more per foot instead of less, a second warehouse floor is free, and a hidden luck number decides which lots pay.

## 2. The table

| # | Topic | The game (measured) | Real | How far off | Matters |
|---|---|---|---|---|---|
| 1 | First years, small towns | +17% in year 1, +43% in 5 years, with prices up 14% (10 games) | Biggest single year 2001 to 2025: +11%. Best five years, the 2003 to 2008 boom: +46% (Turner, US) | A boom's worth of rise with no boom | High |
| 2 | Cost plus contract | 4% cheaper. Market costs rose 11% during 40 jobs; the player was charged 0.2% | The owner pays price rises | About 5% of hard cost missing | High |
| 3 | Bigger job, price per foot | 312,000 sf costs 20 to 34% more per foot than 6,500 sf | 10% less for a building 3.5 times the usual size, 10% more for one half the usual size (RSMeans 2024) | 35 to 50 points, wrong direction | High |
| 4 | Two floor warehouse | Same cost per foot as one floor | 40% to 100% more; under 1% of US industrial buildings have more than one floor | 63% of City and 100% of Great City warehouses are built with two | High |
| 5 | A lot's hidden luck number | Swings cost from 0.77 to 1.28 (90% of lots), redrawn every five years, never shown | The spread is real (RSMeans quartiles about 15% either way) but has causes a builder can see | In one City town, 68% of the luckiest quarter of lots pay for flats, 1% of the unluckiest | High |
| 6 | Cost after inflation, years 5 to 30 | About 0% a year (-0.1%) | +1.2% a year, 2001 to 2025 (Turner over CPI) | A quarter too low after 24 years | Medium, slow |
| 7 | Yearly swings | Spread 4.0 points, worst year -12%, best +19% | Spread 3.9, worst -8%, best +11% | Right | Good as is |
| 8 | Falls | Average peak to bottom -10%, over 5 to 45 months | -12% from 2008 to 2010 | Right | Good as is |
| 9 | Cost by height | Flats, 7 to 30 floors: x1.37. Offices, 5 to 30: x1.46 | Seattle consultant x1.38 for flats. Office studies x1.3 to x1.6 | Right | Good as is |
| 10 | Cost per foot, low buildings | Office 264, flats 259, shops 255, warehouse 104 | RSMeans 2024 middle: 263, 258, 210, 129 to 155 | Shops 21% high, warehouses 20 to 33% low | Medium |
| 11 | City size | A city of 1.75M costs 4% more than a town of 49,000 | New York costs 1.9 times Dallas (RLB, Oct 2025) | Big cities too cheap to build in | Medium |
| 12 | Overruns | Cost plus 3.3% of hard cost, fixed price 1.4% | Average 3.3%, middle 1.2% (212 US projects) | Right | Good as is |
| 13 | Delays | 9% late on fixed price, 5.5% on cost plus. Not tied to how busy builders are | 4.4% average | Fixed price twice too late; booms cause no delay | Medium |
| 14 | Contractors going broke | 2 failures in 26 games of 30 years | 36% of construction firms born in 2005 lasted five years (BLS) | Almost no risk | Low |
| 15 | Contingency not used | The player gets it back, a competitor never does | Both should | Competitors pay about 5% more for the same job | Medium |
| 16 | Turning offices into flats | 58% of the cost of new | 68% to 86% | 10 to 28 points too cheap, no source in the code | Low today: it never pays |
| 17 | Replacement cost shown | 4% under the Build desk quote; 46% under on a thin 40 floor tower | One number | Two answers to one question | Low |
| 18 | Soft costs, contingency, interest and fees | 16% to 26% of cost before land | 15% to 25% (Fannie Mae) | Right | Good as is |

Links are in section 11.

## 3. How it works today

One real job, traced: a five floor, 26,700 sf apartment building in a City town (harbour 3, seed 202), signed in month 12 at a fixed price.

| Step | $ per foot, 2025 money | Where the number comes from |
|---|---|---|
| Base for flats | 300 | RSMeans, cited in `value.d.ts:245` |
| Wood over a concrete base, 4 to 7 floors: x0.83 | 249 | RSMeans 2024, cited |
| Height: x1.00 under 8 floors | 249 | Three consultants, `LAND_VALUE_SOURCES.md` |
| Fixed price contract: x1.04 | 259 | Two trade guides, cited in `proforma.d.ts:173` |
| This job's winning bid: x1.16 | 301 | Worked out: five contractors, how full each is, 12% overhead and profit |
| The lot's hidden luck number: about x0.89 | **268 hard cost** | A random draw, sized from RSMeans quartiles |
| Soft costs, 16% | 43 | **No source in the code.** Total soft share does match Fannie Mae |
| Contingency, 6% | 19 | No source in the code |
| Loan fee | 3 | The lender's terms |
| **Quote** | **332, or $4.62M in the game's money** | |

It took 19 months as promised. Nothing went wrong, so the unused contingency came back and the player paid $4.36M, 5.6% under the quote. The town's cost index
rose 12% in those months; the fixed price held, as it should.

**Does everybody use the same cost?** Almost. One function (`land/mod.rs:226`) prices land, the Build desk, competitors' schemes, takeovers and conversions. Lenders size
the loan on that same plan. Appraisals use rent and sales, not cost, which is normal. Three gaps: the shown "replacement cost" is a second, simpler sum
(`month/value.rs:403`); competitors never get contingency back; and they pay the fixed price premium but are rolled for risk as if they had not (`cityjobs.rs:260`).

**Does the quote match what is paid?** Yes. 85 player jobs: fixed price finished 4.3% under the quote on average (range -5.6% to +3.3%), cost plus 2.8% under (-5.5% to +6.4%).
3,584 competitor jobs finished 0.6% over, 19% of them over budget.

**Not in the cost at all:** elevators, a high rise code line, basements, structured or underground parking, a separate developer fee (the 17% margin stands in for it), facade as
its own line. Height carries most of what elevators, code and deep foundations add, because the height sources include them.

## 4. Cost by building

### By height, 100 x 100 lot, ordinary quality, opening month, 2025 dollars, contractor's bid effect taken out

| Floors | Office: hard cost per foot | per rentable foot | Flats: per foot | per rentable foot | Mixed: per foot | per rentable foot | Usable share, office / flats | Months, office / flats |
|---|---|---|---|---|---|---|---|---|
| 1 | 264 | 286 | 212 | 232 | 242 | 265 | 92 / 91% | 12 / 15 |
| 2 | 258 | 291 | 212 | 241 | 242 | 275 | 89 / 88% | 19* / 16 |
| 3 | 260 | 296 | 212 | 243 | 242 | 278 | 88 / 87% | 14 / 17 |
| 4 | 261 | 297 | **259** | 297 | 261 | 299 | 88 / 87% | 15 / 18 |
| 7 | 278 | 327 | 259 | 312 | 270 | 321 | 85 / 83% | 17 / 21 |
| 8 | 282 | 334 | **306** | 368 | 293 | 351 | 84 / 83% | 21 / 21 |
| 12 | 308 | 377 | 322 | 396 | 314 | 387 | 82 / 81% | 23 / 23 |
| 20 | 352 | 446 | 342 | 431 | 347 | 444 | 79 / 79% | 26 / 26 |
| 30 | 391 | 511 | 357 | 459 | 375 | 494 | 77 / 78% | 29 / 29 |
| 40 | 422 | 568 | 368 | 480 | 397 | 538 | 74 / 77% | 33 / 33 |
| 60 | 476 | 673 | 395 | 526 | 440 | 628 | 71 / 75% | 41 / 41 |
| 80 | 588 | 854 | 480 | 648 | 542 | 795 | 69 / 74% | 48 / 48 |
| 100 | 812 | 1,216 | 669 | 914 | 755 | 1,141 | 67 / 73% | 56 / 56 |

Shops cost 255 a foot and warehouses 104, at one floor and at two (the most either may have). *A two floor office gets a ground floor shop, and the shop's longer schedule.

**Jumps.** Flats step up 21% at the 4th floor (wood to wood over concrete) and 17% at the 8th (to concrete). Both are real and the game reacts to them the way builders do: almost
nobody builds flats of 8 to 15 floors (1% or less of flats in every town size). Offices have no step, which is fine for steel and concrete. My view: the missing elevator and code lines matter
little for flats of 8 floors and up, but a 2 floor walk up and a 5 floor elevator building should differ by more than wood against podium.

**Against a real price book** (RLB, Q4 2025, hard cost per foot). Low offices at 264 fit Denver's 250 to 350. Flats at 259 to 357 fit Denver's 210 to 375. Warehouses at 104 fit Dallas (75 to 150) and
Phoenix (85 to 160) but not Denver, Nashville or Chicago (130 to 240). A 30 floor office at 391 fits Denver (350 to 575); in New York the same building runs 650 to 900.

**What the next floor costs and earns.** A prime Great City lot, land $1,303 a foot, as quoted that month:

| At this height | Office: next floor costs | is worth | Flats: next floor costs | is worth |
|---|---|---|---|---|
| 4 | 540 | 852 | 374 | 566 |
| 7 | 619 | 860 | **1,000** | 692 |
| 12 | 671 | 805 | 528 | 694 |
| 20 | 752 | 823 | 544 | 689 |
| 30 | **890** | 766 | 625 | 684 |
| 40 | 981 | 736 | 672 | 678 |
| 60 | 1,095 | 723 | 748 | 674 |
| 80 | 1,926 | 679 | 1,740 | 669 |

So offices there stop paying in the 20s and flats near 40. (The 1,000 is the jump to concrete: past it, going up pays again.)

**Best height by land price** (every lot tested, best scheme per lot):

| Land, $ per foot of lot | Flats | Offices |
|---|---|---|
| Under 250 | 1 to 7 floors | 1 to 7 |
| 250 to 950 | 7 to 27, cheaper end 3 to 7 | 7 to 9 |
| 950 to 1,700 | 17 to 35, middle 24 | 11 to 13 |
| 1,700 to 2,600 | middle 30, tallest 38 | 14 to 22, tallest 27 |
| Over 2,600 | middle 35, tallest 43 | 22 |

Ten years into a City game the pattern is the same. FAR limits are already off in main (`value.rs:281`, landmarks aside), so nothing but money stopped these schemes: the tallest best
scheme on 1,538 lots was 43 floors, against a physical limit of 163.

**Thin against wide, same FAR.** A 25 foot wide lot against a 100 foot one:

| | 12 floors | 20 | 30 | 40 |
|---|---|---|---|---|
| Office, extra hard cost per foot | 0% | +9% | +34% | +79% |
| Flats, extra | 0% | +12% | +47% | +111% |
| Office, usable share, thin / wide | 68 / 81% | 65 / 78% | 63 / 76% | 60 / 74% |

Direction and size are believable. One gap: a building must cover at least 60% of its lot (`value.rs:88`), so a slim tower on a wide lot cannot be drawn, by anyone.

**Shares of cost.** Ordinary 12 floor flats in a City: hard 63%, soft 10, contingency 4, empty months 8, interest 7, fees 1, land and carry 6. In the Great City land is 27% and hard cost 45%.
A 12 floor City office: hard 49%, empty months 29. The engine does not split hard cost into structure, facade, elevators and so on, so those shares cannot be checked.

**What the choices do** (City, 100 x 100 lot):

| Choice | Effect | Right? |
|---|---|---|
| Quality, lowest to highest | Cost -31% to +31%, value -27% to +22%. Best is top quality when low, plain when tall | Yes |
| Facade 1.5 times richer | +7.5% cost, nothing added to value | No: a richer facade is only ever a cost |
| Cost plus | -3.8% hard cost | Too good, see section 6 |
| Shoreline lot | Up to +12% | Yes, judgement in the code |
| Deep narrow lot, 50 x 200 | Office worth 10% less at 4 floors; flats lose nothing | Half: flats need windows more than offices do |
| Clearing a 60,000 sf building | +$840,000 | Yes |
| Parking below or above ground, basements | Cannot be built | Real structured parking is $33,300 a space (WGI, US 2026) |

## 5. Cost over time

![Construction cost after inflation, game against the Turner index](docs/construction-costs/cost-over-time.svg)

26 games of 30 years: 10 small towns, 12 City, 4 Great City.

| Growth a year | Years 1 to 5 | Years 5 to 30 |
|---|---|---|
| Construction cost | 4.7% (Hamlet 7.3, Town 6.9, City 2.6 to 6.2, Great City 1.2) | 2.5% |
| General prices | 2.6% | 2.5% |
| Local wages | 5.4% | 3.4% |
| Rents, offices and flats | 2.9% | 3.0% |
| Building values | 6.1% | 3.3% |
| Land | -5.8% | 5.0% |

**You were right: it is real, and it is worst in small towns.** Two causes, both proved by taking them out and playing the same games again.

1. **The first price is struck with the wrong number of workers.** Contractors price their first job in month 1, before the engine has counted the town's crews, so it assumes 10 in every
   town (`contractors.rs:73`; the count comes later, `citygrowth.rs:62`). Small towns look half empty and open with builders bidding 8% *under* cost. Great Cities look swamped and open 39% over.
   Both then drift to normal: up in small towns, down in big ones. The code's own comment says contractors' capital had to wait for that count; the first price was missed.
2. **Builders charge for work nobody has ordered.** A competitor's scheme counts as work on contractors' books from the day it signs for the land, up to 19 months before it could start (3 since 29 December 2026: it breaks ground the month it closes)
   (`econ.rs:357`, `citygrowth.rs:53`). Of 453 such schemes, 72% never started. Half of those fell away within three months; the rest
   sat for 18 months and then did not start. On paper they filled 26% to 33% of all crews, about as much as the real jobs did, and the count starts at zero, so it
   climbs through years 1 and 2. Real contractors' backlog is signed construction contracts only (ABC's definition).

The same games, played twice:

| Five year rise in cost | Today | Both causes out | General prices |
|---|---|---|---|
| Small towns (4 games) | 50% (year 1: 17%) | **21%** (year 1: 2%) | 14% |
| City, smallest layout (2) | 47% | **19%** | 14% |
| City, harbour (2) | 14% | **21%** | 14% |
| City, largest layout (2) | 13% | **25%** | 17% |
| Great City (2) | 5% | **11%** | 14% |

Note the last three rows: the same mistake has been hiding cost rises in big towns. Fixed, they get dearer, not cheaper.

**What drives cost after that?** 45% local construction wages, 55% prices and oil, plus contractors' margins. How busy builders are explains most of the swings (correlation 0.80 with cost after
inflation). Interest rates are not an input; they work through how much gets built, which is fair. Materials have no shocks of their own but oil, so nothing like 2021 and 2022, when input prices rose a record 24% in a year (AGC), can happen.

**Do costs fall?** Yes, 8 years in 29, by 10% from peak to bottom on average (worst 17%). Turner fell in 2 years of 24, but by a similar amount. The size is right; falls come too often because the long climb is missing.

**The long climb is missing.** After inflation, cost is flat for 25 years. Turner's rose 1.2% a year. One cause has the wrong sign: the game has building trades getting 0.7% *more* productive each year
(`econ.rs:1106`); Goolsbee and Syverson find about 1% a year *less*, 1970 to 2020.

**Does it choke off building, or make waiting always pay?** Neither. Building never stopped for good in any town. Rents outgrow costs by 0.5 points a year, but land takes the gain.

**Town size** barely matters (4% from the smallest to the largest). It should: wages, unions and rules make New York 1.9 times Dallas.

## 6. Builders and risk

- **Bidding.** Five local contractors and one from out of town bid on every job; the lowest wins. Each charges 12% for overhead and profit, more when full, less when idle. A slump
  does bring bids down. This is a good design.
- **Price against size is backwards.** A big job fills one contractor's book, so all five bid high. That part is real. What is missing is that big jobs are cheaper per foot to run and buy for.
- **Fixed price.** It cuts change orders by two thirds, but the engine turns the ones it avoids into delays (`cityjobs.rs:45-47`), so fixed price jobs run later than cost plus. No reason for that in life.
- **Cost plus.** The rule that should pass on price rises compares this month's index with itself, so it always reads zero (`devmonth.rs:221`). It also could only ever add, never give back.
  The code's own notes say the opposite is meant: "the price moves with the market between groundbreak and topping out" (`proforma.d.ts:164`), and the Build desk warns "You pay for every overrun".
- **Delays** do not follow how busy builders are (correlation 0.01).
- **Failure** exists in the code and works, but happened twice in 26 games.
- **Player against competitors.** Same contractors, same prices, same dice. Different: competitors lose their unused contingency, and put in 40% equity on day one against the player's 55%.

## 7. What it means for play

- **Timing matters.** Real cost swings 10% or more between a bust and a boom, enough to decide a job. That is right.
- **Buy, renovate, convert or build** (three towns, months 1 and 60, about 700 buildings, one seed each, so weaker evidence):

| Move | Pays when | Right reason? |
|---|---|---|
| Buy a standing building | Often. A good office is worth 1.5 to 2.1 times rebuilding it plus its land | Partly. A full building has no empty months, but 2 times is a lot |
| Renovate a worn building | Mostly: 0.7 to 1.1 of its cost back at the start, 1.05 to 1.6 by year 5 (shops less) | Yes |
| Renovate an ordinary one | Never (0.3 to 0.85) | Yes |
| Clear and rebuild | Shops on good land (57% to 67% of them in the largest City layout). Offices and flats almost never | Yes: the land outgrew the shop |
| Office to flats | Never (0.5 to 0.7 of what is needed) | Yes while offices let well. Not tested in an office bust |

- **Replacement cost as a check on values** is weak. Good offices sit well above it and drift further up for 30 years. My view: values above cost should pull in building until they meet; here empty months and the queue of other schemes hold it back.
- **Exploits found:** always pick cost plus; two floor warehouses; many small jobs instead of one big one; price every lot at the Build desk and buy only the lucky ones, since the land price does not know ($48 a foot for the luckiest quarter, $42 for the unluckiest).

## 8. What you did not ask

1. **Would fixing this make the game harder or easier?** Easier in small towns (costs 19% lower by year 5), harder in big ones (up to 11% higher). Not a difficulty change on purpose; it falls out of the fix.
2. **Is it luck or skill which lots work?** Too much luck, and luck the player is never shown (row 5). Of the lots that pay for anything, 62% to 86% have a lucky draw.
3. **Do competitors play by the same costs?** Yes on price, no on contingency. They pay about 5% more for the same building.
4. **Are Great Cities too cheap to build in?** Yes. A 30 floor office costs about 40% to 57% less than New York's. Fixing it would lower best heights there.
5. **Can a supply shock like 2021 happen?** No. Only oil moves materials.
6. **Was it safe to take FAR off?** On cost, yes. Every use stops by itself, far below what is physically possible.

## 9. Ranked fixes

| Rank | What changes | Why it is real | What else moves | Risk |
|---|---|---|---|---|
| **1. My pick** | Count the crews before the first bid, and count only awarded jobs as contractors' work | Backlog is signed construction contracts. Schemes on paper use no crews | Small towns: cost 19% lower by year 5, more built (stock +2.5% in 5 years against +1.6%). Big towns: cost 1% to 11% higher, a third less built in the largest City layout (+2.1% against +3.0%). Land moves with it | Medium. Every town changes. 12 games of 5 years tested, not 30 years |
| **2. My pick** | Cost plus follows the market, up and down | It is what the contract is | Player only. A real choice again: 4% cheaper, with price risk | Low |
| **3. My pick** | The second floor of a warehouse costs what ramps, freight lifts and a stronger floor cost | 40% to 100% more in life | Most warehouses drop to one floor, take more land, less space per lot, higher warehouse rents | Low to medium |
| 4 | Big jobs get the real saving per foot, on top of the crowding effect | RSMeans size table | Large buildings 10% cheaper, small ones up to 10% dearer. Taller best heights, higher prime land. Helps big players | Medium |
| 5 | Replace the lot's luck number with things a builder can find out: ground, access, what is there | Site costs have causes. A survey shows them, and the land price can answer | Fewer lucky jobs, so less building at first. Land prices spread out more. Ends the hunt for lucky lots | High. It decides much of what gets built now. Needs its own study |
| 6 | Competitors get unused contingency back; fixed price stops creating delays | Same contract, same rules | Competitors build slightly more | Low |
| 7 | Replacement cost shown is the Build desk's number | One question, one answer | Ground rents and upkeep bills rise about 4% | Low |
| 8 | Conversion cost from real projects (68% to 86% of new) | Three published studies | Conversions rarer still | Low |
| 9 | Busy builders run late; idle ones do not | Crews are shared between jobs | Booms cost time as well as money | Medium: no good source yet for the size |
| 10 | City cost level from local construction pay and rules | RLB: 1.9 times between US cities | Great City gets dearer, lower, less built | High. Heights and land there move a lot |
| 11 | Trades' productivity to its real sign | Goolsbee and Syverson | Cost climbs after inflation, about as Turner's did. Less building late in long games unless rents climb too | High. Rents need the same check first |
| 12 | Real lines for structured parking, elevators, high rise code; a facade that earns something | WGI, RSMeans | New choices on the Build desk | Medium. New feature, not a fix |

Fixes 1 to 3 are small, each has a clear cause, and none needs another first. Fix 1 should go in alone so its effect can be seen.

### Built: fixes 1, 2 and 6 (#1911)

Rise from the opening month, building cost against prices in general, the same games before and after:

| Towns | Games | Year 1 | Year 5 | Year 30 | Floor space added in 30 years |
|---|---|---|---|---|---|
| Hamlet and Town | 4 | +17% to +2% (prices 0%) | +50% to +22% (prices +14%) | +165% to +132% (prices +123% and +116%) | 14.0% to 15.5% |
| City, three layouts | 6 | +3% to +1% (prices +1%) | +24% to +24% (prices +15%) | +120% to +143% (prices +125% and +132%) | 26.7% to 22.3% |
| Great City | 1 | -2% to +5% (prices 0%) | +9% to +7% (prices +14% and +13%) | not played | not played (8.1% in 5 years, both) |

- **Worse:** Cities build a sixth less over 30 years, most of it in the largest layout (33% to 23%). There the old start-up mistake ran the other way: with a workforce of 10 on paper, big towns opened with bids too high,
  so costs then lagged prices for 30 years. They now run a little ahead of prices, as the US index did.
- **Cost plus,** 106 player jobs in three towns: price moves added 2.1% of the hard cost on average (0.6% to 5.1%) while labor and materials rose 4.1% over the job. It was 0.2%. Against the fixed price it is still 4% cheaper to sign.
- **Fixed price** jobs run 3.2% late, from 8.9%; cost plus 4.9%. Real US jobs average 4.4%.
- Also fixed on the way: a stalled job counted its unused contingency as work left, the jobs already under way at the start had no contingency on record, and contractors' opening capital had their own markup in it.

### Built: fixes 3, 4, 7 and 8 (#1912)

RSMeans' usual building of each kind costs what it did. What a foot costs by lot, 2025 dollars, fixed price, ordinary quality, contractor's bid effect taken out:

| Lot | Offices, 4 floors | Flats, 8 floors | Shops, 1 floor | Warehouse, 1 floor | Warehouse, 2 floors |
|---|---|---|---|---|---|
| Large, 40,000 sf | $261 to $235 | $306 to $289 | $255 to $209 | $104 to $100 | $104 to $106 |
| Middle, 10,000 sf | $261 to $259 | $306 to $307 | $255 to $238 | $104 to $111 | $104 to $123 |
| Small, 2,500 sf | $261 to $285 | $306 to $326 | $255 to $270 (2 floors) | not built | $104 to $161 |

- **A second warehouse floor** adds 34% at 5,000 sf, 22% at 10,000 and 12% at 50,000 for the same area. That is where three US states' assessors' manuals put plain two floor buildings.
  The 40% to 100% in section 2 is for large ramped ones, and this game has no sites for those.
- **Conversions** cost 72% of new, from 58%.

The same games after #1911 and with these fixes (played before #1908 joined `main`):

| Towns | Games | New warehouses with 2 floors | Cost, year 5 | Cost, year 30 | Prices, year 30 | Floor space added in 30 years |
|---|---|---|---|---|---|---|
| Hamlet and Town | 4 | 75% to 28% | +22% to +23% | +132% to +138% | +116% and +113% | 15.5% to 14.0% |
| City, three layouts | 6 | 56% to 25% | +24% to +22% | +143% to +156% | +132% both | 22.3% to 20.6% |
| Great City | 1, 5 years | 100% to 86% | +7% to +13% | not played | not played | 8.1% to 7.1% (5 years) |

Played again with #1908 in and before #1914, one game each for 30 years:

| Town | New warehouses with 2 floors | Cost, year 5 | Cost, year 30 | Prices, year 30 | Floor space added |
|---|---|---|---|---|---|
| Town | 47% to 8% | +29% to +24% | +167% to +148% | +149% and +155% | 14.5% to 11.9% |
| City, harbour | 42% to 9% (both Cities) | +24% to +17% (both) | +160% to +126% | +159% and +154% | 14.1% to 11.0% |
| City, village | | | +161% to +160% | +162% and +168% | 19.4% to 22.7% |

And on the code as merged, with #1914's region wide crews in, one game each for 30 years (nothing to compare with: `main` with #1914 alone was not played):

| Town | New warehouses with 2 floors | Cost, year 5 | Prices, year 5 | Cost, year 30 | Prices, year 30 | Floor space added |
|---|---|---|---|---|---|---|
| Town | 0 of 32 | +23% | +15% | +146% | +150% | 10.6% |
| City, harbour | 5 of 60 | +23% | +15% | +150% | +155% | 7.2% |
| City, village | 0 of 19 | +21% | +14% | +150% | +146% | 16.8% |
| City, largest layout | 35 of 51 | +24% | +16% | +152% | +174% | 25.1% |

Cost keeps pace with prices over 30 years, or falls behind them. It still runs 7 to 8 points ahead in the first five years; why was not studied.
In the largest layout two floor warehouses are still the usual kind.

- **Worse: less gets built.** Small towns add 10% to 18% less, mostly warehouse space, since one floor takes twice the land. The Cities differ by layout. In the ten games the whole fall is in the largest one
  (22.7% to 16.1%): large flats and offices, as cost there rose 182% in 30 years against 140%. In the replay the harbour City built 22% less, mostly warehouses, and the village City 17% more.
  One game swings a lot either way. Why the largest layout differs was not studied.
- **Worse: upkeep.** Replacement cost, and ground lease buyouts with it, rise about 9% in a small harbour town, and upkeep bills about 8%: warehouses 32% (small ones of three or four floors),
  offices 9%, flats 6%, shops 2%. The 4% in the table above was wrong.
- **The height search** could stop too soon where the town's own builders are too small to bid (about 50,000 to 80,000 sf in a small town). The bid jumps there, then stays flat, so a taller building can pay
  beyond it. Where that bend is sharp the search now looks on each side of it. On 4,812 searches in four saved games, at one to three times today's rents, the worst miss is 1.5% of a lot's price.

## 10. How it was measured, and where it is weak

- 26 games of 30 years; 20 games of 1 to 5 years with the crew count moved first; 12 of 5 years with both causes out; every lot in three towns priced at every height at month 1, one town again at month 120; 85 player jobs; 3,584 competitor jobs.
- Only 4 Great City games, so its averages are rough. The side effects of fix 1 on rents and land rest on 1 to 4 games per town size: read the direction, not the number.
- I tried to break the main claims. The crew count: every place that writes it was checked, and moving it changed the result as predicted. Cost plus: order of the month checked, then 40 jobs measured. The unstarted schemes: matched lot by lot against real starts; a few may have started after the 5 year window closed.
- RSMeans figures are its public summaries, not the paid database. CBRE's Virginia conversion figure and the slump bidding figures were seen only in search results. The NBER paper is read through its public summary; the site blocks automated reading.
- The Turner index includes contractors' margins, as the game's does. It tracks large US nonresidential buildings, not small town flats.

## 11. Sources

| Used for | Source |
|---|---|
| Cost index, US, 2001 to 2025 | Turner: [2001 to 2013](https://cdn.base.parameter1.com/files/base/acbm/fcp/document/2013/06/turner-building-cost-index-q2-_10962755.pdf), [to 2021](https://turnerconstruction.com/uploads/Q1-2022.pdf), [to 2025](https://turnerconstruction.com/uploads/cost-index-Q1-2026.pdf) |
| General prices, US | [CPI-U, Minneapolis Fed](https://www.minneapolisfed.org/about-us/monetary-policy/inflation-calculator/consumer-price-index-1913-) |
| Second index and trades' pay, US | [PPI new office building](https://fred.stlouisfed.org/data/PCU236223236223.txt), [construction hourly pay](https://fred.stlouisfed.org/data/CES2000000008.txt), FRED |
| Cost per foot by city, Q4 2025 | [RLB](https://www.rlb.com/wp-content/uploads/sites/4/2026/01/Q4-2025_QCR.pdf) |
| Tall offices, New York 2025 | [Turner & Townsend](https://reports.turnerandtownsend.com/tall-buildings-construction-guide-2026/cost-factors) |
| Middle cost per foot and size table, US 2024 | [RSMeans size modifiers](https://www.rsmeans.com/media/wysiwyg/quarterly_updates/2024-Square-Foot-Project-Size-Modifiers.pdf), [low office, Q2 2026](https://www.bdcnetwork.com/construction-costs/article/55389026/office-building-construction-costs-for-2026) |
| Cost by height, frames, build time | `LAND_VALUE_SOURCES.md`, [CEPR summary](https://cepr.org/voxeu/columns/economics-skyscrapers-synthesis) |
| Multi floor warehouses, US | [Bisnow](https://www.bisnow.com/news/national/industrial/multistory-warehouses-come-with-towering-costs-logistical-hurdles-96129), [Commercial Observer 2023](https://commercialobserver.com/2023/12/multistory-warehouses-storage-prologis/) (a Prologis executive disagrees), [GlobeSt 2024](https://www.globest.com/2024/01/16/more-multistory-industrial-buildings-are-coming-what-will-that-mean/) (share, seen in search) |
| Overruns and delays, about 212 US projects | [CII and Pankow 2018](https://www.des.wa.gov/sites/default/files/2024-05/WDSOT-PDMRTF-RevisitingPerformanceResearch-FinalReport-CII-Pankow2018.pdf) |
| Trades' productivity, US 1970 to 2020 | [Goolsbee and Syverson](https://www.nber.org/papers/w30845), [Chicago Booth](https://chicagobooth.edu/review/us-construction-has-productivity-problem) |
| What backlog means | [ABC method](https://www.abc.org/Portals/1/CEU/CBI%20Methodology.pdf) (seen in search) |
| Input prices 2021 and 2022, US | [AGC](https://www.agc.org/sites/default/files/users/user21902/Construction%20Inflation%20Alert%20Cover%20-%20Feb%202022_000.pdf) (seen in search) |
| Who pays under cost plus | [ConsensusDocs](https://www.nasbp.org/pipeline-newsletter/consensusdocs-in-light-of-tariff-uncertainty-cost-plus-contracts-are-a-great-solution/) (seen in search) |
| Slump bids | [NBER Digest, Texas](https://www.nber.org/digest/202503/highway-construction-costs-during-great-recession-evidence-texas), [ENR](https://www.enr.com/articles/23051-low-bids-everybody-s-down) |
| Contractor survival, US | [BLS](https://www.bls.gov/bdm/us_age_naics_23_table7.txt) |
| Soft cost share, US | [Fannie Mae](https://multifamily.fanniemae.com/news-insights/multifamily-market-commentary/location-location-location-multifamily-construction). California runs higher: [Terner 2023](https://ternercenter.berkeley.edu/wp-content/uploads/2023/12/Making-It-Pencil-December-2023.pdf) |
| Conversions, US | [Gensler, by Planetizen 2023](https://www.planetizen.com/news/2023/11/126452-study-office-conversions-one-third-more-affordable-new-housing), [ProBuilder](https://probuilder.com/utopia/turning-offices-into-homes) |
| Why cities differ | [Gyourko and Saiz 2006](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1467-9787.2006.00472.x) |
| Structured parking, US 2026 | [WGI](https://www.bdcnetwork.com/building-sector-reports/transportation-facilities/article/55403221/parking-structure-construction-cost-up-6-in-2026) |
