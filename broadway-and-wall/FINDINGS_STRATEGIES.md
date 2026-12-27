# Which strategies pay, and why (26 December 2026)

Findings only. No game code was changed. All figures are from main `b44e39475`, which has #2075, #2077 and #2083. Four later changes are not in them: #2079, #2085, #2088 and #2089. The land fault in section 4 was checked again with all four in.

Scripts played 29 strategies through the player's own actions for 20 years, on 10 small towns and 6 Great City maps: 806 games. Every strategy played the same maps. Figures are the middle game. A game that went broke counts as $0.

## 1. The short answer

- **Building to keep is the best plan in a small town at every starting sum.** From $10M it ends at $50.2M, against $33.8M for buying and holding with no debt. That gap is likely but not certain (7 of 10 towns, 6% chance of luck). From $2.5M it is clearer (8 of 10, 1.2%).
- **In Great City building is far ahead.** It ends at $151M to $158M from $10M, against $35.5M for holding, on all six maps.
- **Avoiding bad deals pays. Extra care does not.** Section 3.
- **A small start is a different game.** From $1M, 60% debt broke 7 of 10 games, and taking whatever is offered broke 8 of 10. From $10M no small town game went broke.
- **One exploit is proven:** Great City land appraisals (section 4). No strategy made money from nothing.

## 2. Results

"After selling everything" pays the loans, selling costs and tax on what is owned in year 20. Unfinished buildings count for little there, which is why builders drop so far. "Worst year" is the middle game's worst. "Could be luck" is how often random signs on the town by town differences from doing nothing would give a gap this large. Six maps can never show less than 3%.

### Small town, $10M start, ten towns

| Strategy | Year 5 | Year 10 | Year 20 | After selling everything | A year | Worst year | Beat doing nothing | Could be luck | Year 20 from $1M |
|---|---|---|---|---|---|---|---|---|---|
| Build and keep | $18.7M | $22.1M | $50.2M | $42.6M | 8.4% | -8.8% | 10 of 10 | 0.2% | $3.81M, 1 of 10 broke |
| Buy and hold, no debt | $12.2M | $17.7M | $33.8M | $28.9M | 6.3% | -5.9% | 10 of 10 | 0.2% | $2.00M, 1 of 10 broke |
| Buy and hold, 60% debt | $10.7M | $15.8M | $33.4M | $26.0M | 6.2% | -18.7% | 10 of 10 | 0.2% | $0, 7 of 10 broke |
| Careful owner, no debt | $11.7M | $16.0M | $33.1M | $28.8M | 6.2% | -4.5% | 10 of 10 | 0.2% | $1.78M |
| Fund that buys and holds | $11.8M | $15.5M | $30.4M | $26.4M | 5.7% | -5.9% | 10 of 10 | 0.2% | $1.32M |
| Buy from forced sellers, 40% debt | $12.2M | $17.4M | $29.8M | $25.0M | 5.6% | -7.8% | 10 of 10 | 0.2% | $1.01M, 2 of 10 broke |
| Careful owner, 40% debt | $12.0M | $15.5M | $29.2M | $25.4M | 5.5% | -7.2% | 10 of 10 | 0.2% | $2.21M |
| Careful, all in one district | $11.4M | $14.6M | $29.1M | $25.1M | 5.5% | -7.8% | 10 of 10 | 0.2% | $1.79M |
| Careful owner, 60% debt | $11.3M | $15.0M | $28.2M | $25.2M | 5.3% | -7.2% | 10 of 10 | 0.2% | $1.40M, 1 of 10 broke |
| Fix up, let again, keep | $13.0M | $15.7M | $28.1M | $23.4M | 5.3% | -11.6% | 10 of 10 | 0.2% | $0.94M, 1 of 10 broke |
| Careful and bargains hard | $11.5M | $15.3M | $27.2M | $23.8M | 5.1% | -2.8% | 10 of 10 | 0.2% | $1.73M |
| Buy, let, refinance, repeat | $12.3M | $12.5M | $25.8M | $17.8M | 4.8% | -17.7% | 8 of 10 | 15.4% | $0, 7 of 10 broke |
| Buy lots and resell | $12.6M | $16.3M | $23.2M | $22.7M | 4.3% | -5.9% | 10 of 10 | 0.2% | $3.50M |
| Build and sell, no loan | $11.6M | $15.3M | $22.5M | $20.0M | 4.1% | -16.3% | 8 of 10 | 11.7% | $1.30M, 1 of 10 broke |
| Build and sell, bargains for lots | $12.2M | $14.7M | $20.1M | $20.0M | 3.5% | -17.7% | 7 of 10 | 4.9% | $2.31M |
| Build, let, sell | $13.3M | $15.9M | $20.0M | $19.7M | 3.5% | -23.5% | 8 of 10 | 18.0% | $1.58M |
| Fund that builds and sells | $10.6M | $13.9M | $19.1M | $18.0M | 3.3% | -15.5% | 7 of 10 | 15.4% | $2.01M |
| Build and sell on opening day | $10.4M | $12.5M | $18.9M | $18.7M | 3.2% | -23.4% | 5 of 10 | 22.7% | $1.73M |
| Lend and buy loans | $11.6M | $13.5M | $17.8M | $17.8M | 2.9% | 1.3% | 10 of 10 | 0.2% | $0.88M |
| Buy from forced sellers, resell | $11.4M | $13.3M | $17.6M | $17.5M | 2.9% | -6.0% | 8 of 10 | 1.4% | $1.14M |
| Wait in cash for a crash | $11.3M | $13.0M | $17.1M | $17.1M | 2.7% | -7.3% | 4 of 10 | 77.0% | $0.84M |
| Take over firms, keep | $9.87M | $12.0M | $17.1M | $14.4M | 2.7% | -16.1% | 5 of 10 | 47.7% | $0.65M, 3 of 10 broke |
| Do nothing | $11.3M | $12.9M | $16.9M | $16.9M | 2.7% | 1.7% |  |  | $0.88M |
| Raise a fund, do nothing | $11.3M | $12.8M | $16.8M | $16.7M | 2.6% | 1.5% | 0 of 10 | 0.2% | $0.82M |
| Buy buildings and resell | $10.0M | $11.1M | $14.6M | $14.3M | 1.9% | -10.2% | 3 of 10 | 3.5% | $0.84M |
| Take whatever is offered | $8.60M | $7.98M | $10.8M | $8.57M | 0.2% | -31.2% | 2 of 10 | 10.4% | $0, 8 of 10 broke |
| Fix up, let, sell | $12.3M | $9.07M | $10.3M | $10.1M | 0.1% | -20.1% | 0 of 10 | 0.2% | $0, 7 of 10 broke |
| Take over firms, sell the parts | $8.36M | $7.78M | $7.91M | $7.79M | -1.2% | -23.0% | 0 of 10 | 0.2% | $0.30M, 3 of 10 broke |
| Build on any site offered | $8.64M | $8.20M | $6.61M | $2.35M | -2.1% | -26.3% | 0 of 10 | 0.2% | $0, 5 of 10 broke |

From $2.5M, year 20: build and keep $14.0M, buy lots and resell $8.89M, buy and hold, no debt $7.28M, careful owner, no debt $6.80M, build, let, sell $5.54M, careful owner, 40% debt $5.53M, build and sell on opening day $4.38M, buy and hold, 60% debt $4.20M, do nothing $3.59M, buy, let, refinance, repeat $1.70M. Refinancing broke 3 of 10; nothing else played from $2.5M went broke.

### Great City, $10M start, six maps

| Strategy | Year 5 | Year 10 | Year 20 | After selling everything | A year | Worst year | Beat doing nothing | Could be luck | Year 20 from $1M |
|---|---|---|---|---|---|---|---|---|---|
| Build and sell on opening day | $19.0M | $30.5M | $158M | $54.0M | 14.8% | -24.5% | 6 of 6 | 3.1% | $26.0M |
| Build and keep | $27.9M | $52.5M | $151M | $111M | 14.5% | -8.0% | 6 of 6 | 3.1% | $8.82M |
| Fund that builds and sells | $14.0M | $34.7M | $68.3M | $46.6M | 10.1% | -40.8% | 5 of 6 | 90.6% | not played |
| Buy buildings and resell | $15.0M | $20.6M | $55.4M | $45.9M | 8.9% | -15.0% | 6 of 6 | 3.1% | not played |
| Buy lots and resell | $30.4M | $23.8M | $44.4M | $37.0M | 7.7% | -11.6% | 6 of 6 | 3.1% | $16.3M |
| Buy and hold, no debt | $13.9M | $17.7M | $35.5M | $29.7M | 6.5% | -7.9% | 6 of 6 | 3.1% | $2.13M |
| Careful owner, no debt | $13.4M | $16.5M | $32.1M | $27.7M | 6.0% | -6.9% | 6 of 6 | 3.1% | not played |
| Careful owner, 40% debt | $13.2M | $16.1M | $31.1M | $26.2M | 5.8% | -10.9% | 6 of 6 | 3.1% | $1.01M |
| Buy from forced sellers, 40% debt | $11.9M | $16.2M | $27.1M | $21.8M | 4.6% | -15.8% | 4 of 6 | 21.9% | not played |
| Wait in cash for a crash | $11.6M | $12.6M | $16.2M | $16.2M | 2.4% | 1.2% | 2 of 6 | 50.0% | not played |
| Do nothing | $11.2M | $12.6M | $16.2M | $16.2M | 2.4% | 1.7% |  |  | $0.87M |
| Take over firms, keep | $8.41M | $8.51M | $14.0M | $11.4M | 1.7% | -21.9% | 2 of 6 | 78.1% | not played |
| Take whatever is offered | $5.09M | $4.85M | $3.07M | $2.02M | -6.1% | -52.7% | 1 of 6 | 6.3% | $0, 6 of 6 broke |
| Build on any site offered | $6.53M | $3.85M | $0.65M | $0.12M | -12.9% | -35.5% | 0 of 6 | 3.1% | not played |

### Against competitors and real life

| | A year |
|---|---|
| Player, buy and hold, no debt, after tax and office costs | 6.3% small town, 6.5% Great City |
| Player, build and keep | 8.4% small town, 14.5% Great City |
| Competitors still in business, middle | 5.9% small town, 5.8% Great City |
| The best competitor in each town, middle | 10.5% small town, 13.2% Great City |
| US institutional property, 20 years, before fees | [7.1% (NCREIF) and 6.8% (ODCE funds)](https://www.smu.edu/-/media/site/cox/centersandinstitutes/folsom/research/3q-2025-private-real-estate-performance.pdf) |
| Real funds after fees, 20 years | [7.2% core, 8.2% value added, 7.7% opportunistic](https://meketa.com/wp-content/uploads/2022/08/MEKETA_Non-Core-Real-Estate_2022.pdf) |

Prices in general rose 2.1% to 2.5% a year. Holding, and the competitors, are close to real life. Building in Great City is not. The competitors' figures leave out the half that closed, sold or merged within 20 years, so they flatter them. The real figures were read from search extracts, not the full papers.

## 3. The reasons

**Building in Great City: flats.** The build and sell games sold 204 blocks of flats at a middle profit of 39% on cost in 25 months, and 1% lost money. Real developers look for [15% to 20%](https://www.rics.org/content/dam/ricsglobal/documents/to-be-sorted/performance-metrics-required-returns-and-achieved-returns-for-uk-real-estate-development.pdf), and some lose. In small towns the middle is 15% and 27% lose, which is about right. The high sale prices and low opening rents behind part of this are on hold by the owner (22 December), so they are reported, not raised as faults.

**Keep or sell.** In a small town keeping beats selling on opening day in 9 of 10 (0.4%). Selling costs 3%, tax, and about 8% off the appraisal for an empty building. In Great City from $10M they tie on net worth, and keeping has far the smaller bad years. From $1M selling wins on all six maps, because the money goes round faster.

**Lots.** Bought at the asking price and relisted at 1.6 times, coming down: a middle profit of 25 to 26% on the price paid after 19 to 23 months, with 16% at a loss. In small towns the lots are small (middle sale $170,000), so it pays best on a small start: $3.50M from $1M, never broke. That beats holding (8 of 10, 2.3%).

**Buying buildings to resell.** It loses to doing nothing in small towns. In Great City it ends at $55.4M, nearly all from sheds on sites a tower could use. Five sales in six maps made 38% of the shed profit.

**Debt.** With $10M, 60% debt ends where no debt does and has worse years. With $1M, 60% debt is ruin. A careful owner at 40% did no better or worse than with none (from $1M: +$0.16M, 6 of 10, could be luck). Only builders gain from it: from $1M, a loan ends at $1.73M against $1.30M without.

**Waiting for a crash** ends where doing nothing does. **Taking over firms** does no better than doing nothing, and loses in most Great City games. **Raising a fund and doing nothing** loses its costs. **Lending** adds about $1.5M to doing nothing from $10M: safe, and small.

**Full renovation** never added more than it cost: 520 small town looks at a building found none worth doing, so "fix up" was letting empty space again.

### Does skill pay?

| From $10M | Small town | Great City |
|---|---|---|
| Careful owner over taking whatever is offered | +$16.4M, 10 of 10 | +$24.0M, 6 of 6 |
| Choosing sites over building on any | +$13.5M, 9 of 10 | +$157M, 6 of 6 |
| Careful owner over plain buy and hold, both no debt | -$3.85M, 4 of 10, could be luck | -$7.29M, 2 of 6, could be luck |
| Bargaining hard over plain careful, 40% debt | -$0.51M, 5 of 10, could be luck | not played |

Reading the figures at all is worth a great deal. Beyond that, more care only leaves cash idle: the careful owner bought 12 buildings to the plain one's 17. Bargaining bought at 93% of appraisal against 97%, on fewer buildings.

## 4. Exploits and faults

**1. Land in Great City can be appraised at many times its worth, and a bank lends on it (proven).** Seed 12007, map 7, $10M start, `STRATS=lots`, on `b44e39475`:
1. Month 19: buy the empty lot at 725 Broad St (1000280001) for $1.50M, cash.
2. Month 36: the January appraisal goes from $2.69M to $85.89M. Net worth goes from $11.9M to $101.9M.
3. Month 37: First Harbor Bank lends $19.4M on it at 6.99%, interest only for three years.

No buyer came at the appraised price or at the reductions in the three years that followed. It sold in month 135 for $8.69M. The loan is one you answer for yourself, so this is cheap borrowing on a false value, not free money.

*Cause:* `tick_land_comps` (`apprmonth.rs`) takes each sale's price over what a builder would pay for that lot, and `land_read_whole` (`land/mod.rs`) applies the district's middle ratio to every lot. Where a builder would pay almost nothing the ratio is huge. The Exchange read 99 times in month 35, from 10 sales, and 0.30 a quarter later. January's appraisal keeps whatever it reads. *On main with all four later changes* this lot is appraised at $4.47M in month 36, but the fault remains: Great City seed 5150, map 53, read 115 times in Tannery Flats in month 39, from two sales, and over 10 times in 27% of its readings.

**2. Old sheds on tower sites are appraised far above what they sell for.** In Great City 95 of 503 sheds were bought under 70% of appraisal, 81 of them from forced sellers. Seed 5150, month 27: lot 1006450001 bought for $2.57M, appraised that day at $12.14M. In January, month 36, it went on the books at $8.61M, from $2.62M, and net worth rose $5.3M. Of the sheds bought under 40% of appraisal, the middle one resold for 1.10 times its price, so mostly the appraisal is wrong. A few did resell near it (lot 1000770004, $1.12M in month 149, $5.65M in month 176). Lenders were not fooled on the first shed: the most any would write in January was $1.27M, half its price, because they lend on its income.

**3. Forced sellers in small towns sometimes let go of good buildings at half price.** Seed 777, month 96: an office (1000010001) for $10.5M against an appraisal of $19.6M. It is rare: 89 of 2,603 purchases were under 70%. Living off it pays no more than ordinary holding.

**4. A loan request can be open for a building the firm no longer owns** (small). Seed 5150, month 56, 448 Tannery Rd; seed 1492, month 106, 90 Chandlery Row; five in all. Funding it is refused and no money moves.

2 and 3 were not run again on later code. #2088 changes how owners price, and #2089 how buildings are appraised.

## 5. Hard choices, and clear best answers

**Hard choices**
- Small start: lots (safe, small, runs out of lots) or building to keep (more, and 1 of 10 broke).
- Great City, small start: build and sell (fastest, a 38% loss in its worst year) or lots (nearly as much, far steadier).
- Great City, large start: sell for speed or keep for smaller bad years.

**Clear best answers**
- Build flats in Great City, always.
- Never build on a site without reading the figures.
- Owe little on buildings you hold. Debt gives an owner nothing for its risk.
- Buy plenty, soon. Idle cash costs more than a slightly worse building.

**Choices that are there and never pay:** full renovation, takeovers, waiting for a crash, a fund in a small town over doing the same alone.

## 6. Most worth changing, worst first

1. Land appraisals that jump on a few odd sales, and the loan on them.
2. Flats in Great City: 39% on cost with almost no losers.
3. Debt on buildings you hold brings no clear reward at any level, so there is no choice to make.
4. Appraisals of old sheds on tower sites, which net worth counts at once.
5. Renovation never pays, and takeovers seldom do.

## 7. What could be luck, and limits

- Ten towns and six maps. Trust a gap marked under 5%; with this many tests, treat 1% to 5% as likely, not certain. Middle figures for Great City could move a long way with other maps.
- Each strategy is one script's version of it. A better takeover or renovation player may do better. Scripts also click faster than a person, so read the winners as an upper range.
- Net worth leaves out tax owed on a later sale. Use the "after selling everything" column to compare holders with sellers.
- Great City from $1M was played with 7 of the 29 strategies, from $10M with 14, and small towns from $2.5M with 10.

## Run it again

`OUT=<folder> START=10 SEEDS=10 node tools/strategy-replays.mjs`, then `node tools/strategy-table.mjs <folder> --size town --start 10 --deals`. `SIZE=giant` for Great City, `STRATS=a,b` for some. A stopped run carries on where it was. Helpers: `strategy-lots.mjs`, `strategy-market.mjs`, `strategy-repairs.mjs`.
