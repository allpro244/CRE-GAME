# Why a small town stops trading, and what keeps it alive

December 2026. A study with trials, on the branch `claude/find-town-market`.

| Recommendation | Fixed in |
|---|---|
| 1. `tax`: the later sale owes its tax too | #1994 |
| 2. `ring`: firms ring firms about buildings | Not yet |
| Not settled: pension and core funds that never have to sell | #2012 |

**Short answer**

- **Main cause: a firm counts the tax on a sale as if keeping the building made it go away.** It only puts it off. The tax grows every year a building is held, so the longer a firm waits, the less it can sell. By year 60 it adds 19% of the building's value to what a firm wants, on buildings held past plan.
- **Private owners already count it correctly.** The same question has two answers in the engine.
- **Recommended: give firms the private owners' rule** (trial `tax`). In years 31 to 60, listings nearly double (15 of 16 towns rose) and sales rise from 2.8% to 3.6% of buildings a year (14 of 16). Great City hardly moves.
- **Second step: let firms ring each other about buildings.** Today they never do. It does little alone. On top of the tax rule, sales reach 4.3%, but that extra is not proven (12 of 16 against the tax rule alone).
- **Not the cause:** the cash firms sit on. Paying it out changed nothing about trading.
- **Not solved:** towns still slow down with age, only less, and the largest firm ends up larger.

## What was measured

- Main at `9869c78`, with nobody playing. Main has moved since; everything here stays on that commit.
- Small town ("Town", young): 16 generated towns of 591 to 903 lots, each its own map and market, 60 years. Great City: 3 maps, 60 years.
- Trials use the same towns with and without the change. Not every trial ran on every town: the count is in each table.
- "8/10" means 8 of the 10 towns rose. p is the chance of a split that lopsided by luck alone. Under 0.05 is called real here. Each trial has over 20 measures, so about one in each trial will pass that line by luck.
- Sales are buildings, not land, as a share of the town's built lots.

## The freeze is real, but it is a slowdown

| Sales a year, % of buildings | Years 1-10 | 11-20 | 21-30 | 31-40 | 41-50 | 51-60 |
|---|---|---|---|---|---|---|
| Town, average of 16 | 8.5 | 6.0 | 5.3 | 3.6 | 2.7 | 2.1 |
| Town, quietest and busiest | 6.2 to 10.3 | 3.9 to 8.7 | 2.7 to 8.5 | 1.4 to 6.7 | 0.8 to 5.3 | 0.6 to 4.5 |
| Towns under 1% | 0 | 0 | 0 | 0 | 1 | 5 |
| Great City, 3 maps | 7.4 to 9.2 | 8.5 to 9.6 | 8.5 to 9.7 | 5.5 to 8.1 | 3.8 to 8.9 | 3.8 to 8.2 |

**Real cities:** 5.5% a year on average, from about 2% to 9%. That is of floor space, in larger properties; by number of buildings, large cities sell 2 to 4.5% (FINDINGS_GREAT_CITY_SALES.md). Pittsburgh is among the lowest at 2.4% [1]. So the average old town is about as slow as the slowest real city. A third of them are far below any.

| Per year unless marked | Town 1-10 | 21-30 | 41-50 | 51-60 | Great City 1-10 | 51-60 |
|---|---|---|---|---|---|---|
| Firms founded | 5.3 | 2.4 | 1.1 | 1.5 | 6.1 | 12.1 |
| Buildings owned by firms | 70% | 92% | 94% | 95% | 46% | 99% |
| Sold by private owners or lenders to firms | 4.5% | 0.7% | 0.2% | 0.2% | 3.0% | 0.4% |
| Sold by firms to private owners | 0 | 0 | 0 | 0 | 0 | 0 |

All 16 towns and all three Great Cities:

| | Town 1-10 | 21-30 | 41-50 | 51-60 | Great City 1-10 | 51-60 |
|---|---|---|---|---|---|---|
| Listings at year end | 56 | 27 | 21 | 20 | 467 | 868 |
| Firms alive | 32 | 20 | 15 | 15 | 107 | 87 |
| Firms' cash, % of their buildings' value | 9 | 30 | 43 | 45 | 11 | 33 |
| Middle time held, years | 2.9 | 11.7 | 22.2 | 28.6 | 2.8 | 13.2 |

## Who refuses, and why

Every fifth year, every firm's building was put through the firm's own sale test, and every other firm was asked for its best bid. Shares are of the firm's own read of the market price. They are medians, so they do not add up exactly. First ten towns.

| Year 60 | Town, held past plan | Town, owners with no plan to sell | Great City, past plan | Great City, no plan |
|---|---|---|---|---|
| Worth to the firm if it keeps it | 0.96 | 1.16 | 0.93 | 0.95 |
| Tax added | 0.19 | 0.01 | 0.17 | 0 |
| Cost of selling | 0.03 | 0.04 | 0.03 | 0.03 |
| **The least it takes** | **1.19** | **1.26** | **1.14** | **1.04** |
| Best other bid | 0.85 | 1.04 | 0.75 | 0.93 |
| Bidders | 4 | 5 | 24 | 30 |
| Would list it | 2% | 2% | 9% | 41% |
| Stopped by the tax alone | 53% | 0% | 76% | 8% |

Three separate things:

1. **Firms past their plan** want to sell. Keeping is worth less to them than the market price. The tax stops them.
2. **Owners with no plan to sell** (pension funds, core funds, REITs, 60% of firm-owned buildings) value the building 16% above the market. In Great City they do not, and four in ten would list. I read this as thin bidding holding prices down in a town, but did not prove it.
3. **Buyers who would pay enough are never heard.** On 23% of the no-plan buildings the best other firm would clear the owner's number, and the building is not for sale. It was about 40% in years 25 and 35. `desk_calls` treats a building owned by a firm as "nobody to call" (`deskcalls.rs:293`). You can ring a competitor. Competitors cannot ring each other.

**Why it gets worse with time.** The tax grows with price rises and depreciation taken. The private owners, who supplied half of early sales, are mostly bought out by year 20. Fewer sales then mean fewer new firms, since investors back new firms on how much trades. Great City has the same tax fault, but it founds 10 to 14 firms a year, and those start with fresh purchases that owe little tax.

## The cause in the code

`seller.rs:170`. A firm sells when the market beats: worth of keeping + **all of today's tax** + costs. But the worth of keeping already ends in a sale, one year away for a firm past its plan, and no tax is taken off that later sale. So waiting looks free of tax, each year, for ever.

A private owner's version takes off what it expects to pay later (`holderfloor.rs:295`, `t_def`).

This corrects the earlier finding. "Always one more year" (`sell_years`) is not the fault by itself: comparing a sale today with a sale next year is how owners do it. It is the tax on one side only that makes next year always win.

## The trials

Years 31 to 60, small town. Each has its own commit and its own switch.

| Trial | What changes | Towns | Listings | New listings a year | Sales, % a year | Verdict |
|---|---|---|---|---|---|---|
| None | | 16 | 20.8 | 45.9 | 2.8 | |
| **`tax`** | The later sale owes its tax too | 16 | **38.3 (15/16)** | 85.2 (15/16) | **3.6 (14/16, p under 0.01)** | Real |
| `ring` | Firms ring firms, with the same limited staff time as other calls | 10 | 18.6 (5/10) | 42.2 (7/10) | 3.1 (6/10) | Could be luck |
| **`tax` + `ring`** | Both | 16 | **43.1 (16/16)** | 96.2 (16/16) | **4.3 (15/16, p under 0.01)** | Real against main. Not proven against `tax` alone (12/16, p 0.08) |
| `calls` | As `ring`, but every firm looks at every building | 16 | 34.5 (15/16) | 88.0 (16/16) | 5.1 (16/16) | Real, but staff have no such time |
| `tax` + `calls` | Both | 16 | 59.7 (16/16) | 145 (16/16) | 6.4 (16/16) | The same |

These ran on fewer towns. Without any change, the first ten towns sell 2.9% and the first eight 3.1%.

| Trial | What changes | Towns | Listings | New listings a year | Sales, % a year | Verdict |
|---|---|---|---|---|---|---|
| `plan` | Past its plan, a firm compares a sale with a whole new plan, not one more year | 10 | 29.3 (9/10) | 63.3 (9/10) | 4.0 (9/10, p 0.02) | Real. Works by discounting further ahead, so it hides the tax fault |
| `due` | Past its plan, a firm sells at its read of the market | 8 | 24.2 (7/8) | 80.3 (8/8) | 4.0 (6/8) | More listings are real, more sales not proven. Close to a forced sale |
| `payout` | Money beyond a year's buying plan goes back to investors | 10 | 17.8 (5/10) | 36.9 (5/10) | 2.5 (3/10) | **No help.** Firms alive fall (9 of 10) |
| `entry` | New firms backed whatever the town trades. A test of cause only | 8 | 20.3 (6/8) | 46.4 (7/8) | 3.5 (5/8) | Could be luck. Few new firms is mostly a result, not the cause |
| `tax` + `plan` | Both | 8 | 44.6 (8/8) | 99.2 (8/8) | 4.6 (8/8, p 0.01) | Real |
| `tax` + `payout` | Both | 10 | 27.1 (7/9, one level) | 61.5 (8/10) | 3.0 (5/10) | The payout undoes the gain |

**What else moves in the small town** (16 towns, years 31 to 60):

| | None | `tax` | `tax` + `ring` | Real or luck |
|---|---|---|---|---|
| Firms alive | 15.8 | 16.9 (10/16) | 16.5 (10/16) | Luck |
| Founded a year | 1.4 | 1.9 (12/16) | 1.9 (14/16) | Real for both together |
| Failed a year | 0.12 | 0.19 (11/16) | 0.15 (9/14) | Not proven |
| Forced sales a year | 0.9 | 0.8 (6/16) | 0.9 (7/15) | No change |
| Largest firm, % of buildings | 27.5 | **32.7 (15/16)** | **32.9 (15/16)** | Real, and unwelcome |
| Debt, % of buildings' value | 31 | **26 (1/16)** | **25 (0/16)** | Real |
| Price a foot, 2025 dollars | 220 | 237 (11/16) | 264 (13/16) | Real for both together |
| Office cap rate | 10.6 | 10.3 (4/16) | 10.3 (5/16) | Not proven |
| Shops cap rate | 7.7 | 7.6 (5/16) | 7.2 (2/16) | Real for both together |
| Apartment cap rate | 6.9 | 6.7 (5/16) | 6.6 (3/16) | Real for both together |
| Shed cap rate | 7.5 | 7.5 (7/16) | 7.2 (5/16) | Not proven |
| Floor space, million sf | 9.66 | 9.43 (3/16) | 9.54 (3/16) | Real, 1% to 2% less |
| Unemployment | 7.9% | 8.0% (9/16) | 8.0% (11/16) | Luck |

**How many towns still go quiet** in years 51 to 60, of 16:

| | None | `tax` | `tax` + `ring` |
|---|---|---|---|
| Average sales | 2.1% | 2.9% | 3.6% |
| Under Pittsburgh's 2.4% | 9 | 6 | 1 |
| Under 1% | 5 | 0 | 0 |

**Great City, years 21 to 40, 2 maps.** Two maps cannot prove anything. They show whether something breaks.

| | None | `tax` | `ring` | `tax` + `ring` | `calls` | `tax` + `calls` | `plan` | `due` | `payout` | `entry` |
|---|---|---|---|---|---|---|---|---|---|---|
| Listings | 409 | 535 | 400 | 609 | 535 | 794 | 472 | 428 | 392 | 409 |
| Sales, % a year | 7.9 | 8.5 | 7.8 | 9.0 | **13.4** | **13.1** | 9.0 | 8.6 | 7.1 | 7.9 |
| Firms alive | 98 | 96 | 99 | 103 | 103 | 104 | 93 | 99 | **68** | 98 |
| Founded a year | 11.8 | 8.9 | 9.5 | 10.2 | 9.4 | 9.6 | 10.1 | 9.2 | 9.9 | 11.8 |
| Failed a year | 1.8 | 2.7 | 2.4 | 3.4 | 3.0 | 2.9 | 2.3 | 3.0 | 2.4 | 1.8 |
| Price a foot | 186 | 195 | 178 | 204 | 171 | 186 | 174 | 172 | 194 | 186 |
| Office cap rate | 8.2 | 8.0 | 7.8 | 7.4 | 7.7 | 7.4 | 7.5 | 7.7 | 8.3 | 8.2 |
| Floor space, million sf | 53.8 | 52.3 | 53.8 | 53.4 | 53.9 | 51.8 | 53.4 | 53.4 | 53.3 | 53.8 |

- `calls` trades far more than any real city, so it is ruled out.
- `entry` changes nothing there: Great City always trades enough to draw new firms.
- Failures rose on both maps with `tax` and with `tax` + `ring`. Watch this one.

## Does it match real owners?

- **Tax put off is not tax avoided.** Ling and Petrova price what putting off the tax on a commercial building is worth: 10% to 62% of the tax, by how long the next building is held. If it is sold two years later, 9.6% [2]. Main counts 100%. The trial counts about 7% for one more year and a little over half for an owner with no date to sell.
- **Who owns the buildings sets how fast a city trades.** Ghent finds that funds, banks and managers investing other people's money hold about a year less than owners investing their own. REITs hold longest. Cities with fewer such investors trade less, Pittsburgh being the example [1]. So who owns a town mattering this much is realistic.
- **Unlike the game:** that shorter-holding group includes pension funds. Real pension and core funds do sell. The engine's own notes give a middle hold of about 11 years for them (`tables.rs`, on Fisher and Young). Here they rarely do.
- **Paying out sale money** is what real partnerships do, so the rule in `payout.rs` may still be wrong. It is just not why the town stops. I did not source each kind of firm's terms.
- **Firms ringing firms** is ordinary practice, but I found no reliable share of sales for it.

## Recommended

**1. `tax`, commit `f523c66`.** Drop the switch, keep the rule. It is right whatever it does to trading, because the engine should have one answer to this question. No cap, floor or forced sale: a firm still refuses any price under what keeping is worth.

**2. `ring`, commit `27a81af`, after the first has settled.** It uses the owner's answer your own calls already get, and each team's own limited staff time. Decide it on more towns than this.

**Risks of the first**

- **The largest firm grows**, from 28% to 33% of a town's buildings. Pension and core funds pay no tax, accept the lowest return and never have to sell, so more trading moves more buildings to them. At year 60 they hold 55% of a town's buildings, against 43% without the change.
- Competitors' prices to you drop on buildings they have held long, because you get the same number. That is fairer, and it makes buying easier.
- About 2% less floor space in towns and 3% less in Great City.
- More firm failures are possible.
- Buildings sold are more often ones nobody else wants: after the change, the best bid on buildings past plan is about 60% of the seller's own read at year 60. Lack of money explains few of them.
- The tax itself uses each firm's average cost per building, not that building's own (`basis_share`). Big buildings look more taxed and small ones less than they are. Not touched here.
- Checks not run: `conserve`, `money-audit`, `baseline`, the Rust tests. The rule moves no money by itself, but the first merge must run them.

**Same on every PC.** `tax` + `calls` gave the same final state on 1 and 4 lanes (12 years), `tax` + `ring` on 1 and 3 (15 years). With no trial named, four towns replayed over 60 years ended exactly as on main. No trial makes firms decide at the same time: firms still take their turns in order, and only reads are shared out.

## Not settled

- **Why owners with no plan to sell value town buildings 16% over the market.** This is the larger half of what is left. Office cap rates near 11% in towns, against 7% to 8% in Great City, point the same way.
- **Pension and core funds that never have to sell.** Real ones return money to clients and rebalance. The register's private institutions do rebalance here (`rebalance_sales`). The firms do not. This looks like the next thing to try. **Done in #2012:** sales in years 31 to 60 rose from 24 to 32 buildings a year (9 of 10 towns), and pension accounts fell from 39% to 31% of the firms' buildings. The largest firm hardly shrank (34% to 32%, could be luck).
- **No private buyers.** Nobody outside the firms bought a building in any run. Real small markets have many. This is probably why firms reach 95%, but it was not tried.
- Whether 60 years of `ring` beats `tax` alone.
- Great City with the trials past year 40, and any size between Town and Great City.
- A player in the town. Every run here had nobody playing.
- How the price a firm quotes you changes in play.

## Run it again

```
node tools/month-bench.mjs <dir>/t1 --size town --dev village --seed 1 --run 1001      # seed n, run 1000+n; giant for Great City
cd engine-rs && cargo build --profile typed --features typed-state --bin month-bench --bin town-market
target/typed/month-bench new <dir>/t1
BW_LANES=1 BW_TRIAL=tax,ring target/typed/town-market <dir>/t1 60 <rows>/tax+ring/t1.jsonl 5 1
node tools/town-market-table.mjs <rows>/base t --census
node tools/town-market-pairs.mjs <rows> t 31 60 base tax tax+ring
```

Trials by commit: `tax` f523c66, `plan` 0d8a17b, `due` 3b5e33b, `payout` ccd363d, `entry` a679215, `calls` 1e61a69, `ring` 27a81af. All need the switch in e74bab9.

## Sources

1. [Ghent, What's Wrong with Pittsburgh? Investor Composition and Trade Frequency in US Cities (2018 draft)](https://aeaweb.org/conference/2019/preliminary/paper/bt4F48Tt), read in part: turnover, holding by investor type.
2. [Ling and Petrova, on like-kind exchanges in commercial real estate (2017 draft)](https://benny.aeaweb.org/conference/2017/preliminary/paper/Y6B2YAHi), read in part: the worth of putting off the tax. The industry paid for part of this work.
