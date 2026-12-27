# Why a Great City sold too many buildings

26 December 2026. Main at `b217c7b` (#2079) against the branch `claude/great-city-sales`. Nobody playing.

**Not in the game: it empties small towns' shelves (27 December 2026).** The owner approved it, and it was put with #2056, #2087, #2091, #2093 and #2106 and played on 20 small towns for 25 years and six Great City maps for 10 (28 of the 78 games, one run a town):

| | Main | With all six |
|---|---|---|
| Small towns, buildings for sale in a month | 17 | 7 |
| Buildings willing sellers offer, the middle month | 13 | 5 |
| Months with two or fewer of them | 5% | 27% |
| Months with none | 0.7% | 6.3% |
| Towns with a year that averaged one building for sale, or none | 1 of 20 | 8 of 20 |
| Great City, buildings for sale in a month | 362 | 122 |

**Why.** Owners sell at close to the real rate with it (3.6% a year), but a building here sells in under three months where it takes 5.6 to 8.6 in life, so little stands on the shelf at any time. More sales than real had been covering for that. **Next:** make a sale take as long as it does, from the marketing to the closing, then merge this. Nothing in the rule itself is wrong that we know of.

One thing was added to it for main as it is now: when a whole firm is bought, its owners are paid out and nothing goes back into buildings, so its board weighs its buildings at what those owners ask, as before.

**Short answer**

- **Real big cities sell fewer buildings than we thought, not more.** About 2.5% a year in New York, by number. The 5.5% we held is a share of floor space, in larger properties.
- **Great City sold 10.8%.** Over half of those buildings were sold again within five years.
- **The cause: a firm kept a building only if it paid what the firm would ask of a new purchase.** Where the market paid more than that, it sold within a year or two, as if the money could be put back to work at the return it would like.
- **With the cure:** Great City 6.0%, small towns 4.2% (was 6.2%).

## The real figure

| City | A year, by number | How counted |
|---|---|---|
| Manhattan south of 96th Street | 2.5% on average since 1984, from 1.2% (2009) to 4.3% (2012) | Knakal's own count of 27,649 investment buildings [1] |
| Manhattan, all | 2.5% | My count: 542 a year at $100,000 or more, 2016 to 2025, of 21,400 [2] |
| New York, all five boroughs | 2.5% | The same: about 2,700 a year of 106,500 [2] |
| Chicago | 2 to 4.5% | My count, 2010 to 2025: 1,500 deeds and 2,850 parcels a year, of 62,600 parcels [3] |
| San Francisco | About 2% | My count: buildings whose last sale was the year before, 8 yearly rolls, of 17,800 [4]. A little low |

- **Large buildings sell as often as small ones in Manhattan:** 2.3 to 3.1% in every size from under 5,000 to over 250,000 sq ft [2].
- **By value the figure is far higher: 10.2% a year in New York**, 2.4% to 15.8%, 2002 to 2017 [5]. That is of the stock that big investors trade, at an estimated value. It is not a count of buildings.
- **5.5% is Ghent's average for US cities**, 4.3% in the slower half and 6.9% in the faster. It is floor space, not buildings, and leaves the smaller ones out [6].
- **So a Great City should sell 2 to 4.5% of its buildings a year.** It is still over that with the cure.

My counts use building classes C, D, E, F, K, L and O (no co-ops, condos or homes) in New York, assessor classes 3 and 5 in Chicago, and offices, shops, sheds, hotels and apartment buildings of 5 homes or more in San Francisco.

## Who sold, before

Six Great City maps for 10 years, three runs each. 20 small towns for 25 years, two runs each. Sales by choice or by event; forced ones are left out of the rows.

| Who | Great City: share of sales | Sells of what it owns, a year | Years held | Town: share of sales | Sells a year | Years held |
|---|---|---|---|---|---|---|
| Funds that never have to sell (pension, core, foreign) | 23% | 8.9% | 2.8 | 19% | 4.2% | 6.2 |
| Private owners | 22% | 4.3% | 17.7 | 22% | 3.0% | 22.2 |
| Private operators (firms) | 19% | **38%** | 1.7 | 9% | 9.7% | 2.7 |
| Funds with an end date | 17% | **26%** | 1.5 | 20% | 12% | 2.4 |
| REITs | 9% | 16% | 2.4 | 8% | 4.7% | 4.4 |
| Builders | 9% | 48% | 0.9 | 14% | 31% | 1.1 |
| Forced | 1.7% | | | 7.6% | | |

- Sold again within five years: 56% in Great City, 34% in small towns.
- Firms bought every building. No private person ever does (see FINDINGS_TOWN_MARKET.md).
- **Why Great City is worse:** more firms bid there, so the market more often pays over what one firm would ask. Firms own 47% of it, and most of its extra sales are theirs.

## The cause

1. **The wrong return.** At its yearly review a firm priced the building at the return it asks of a new deal (`seller_terms_keeping`, `seller.rs`). For a private operator that came to 86% of the market's price, for a fund with an end date 89%. Selling costs 3 to 6%, so in the Great City traced (map 3, 6 years) 73% and 91% of their reviews ended in a sale. A fund on a five year plan sold in its first year.
2. **What the money would do was left out.** A firm that sells has to buy again, at the same market's price. It gets the market's return, not the one it would like. The textbook test sets keeping against what the money would buy instead [7].
3. **Pension, core and foreign funds could not mend a roof.** Only some firms could do work on a building they owned. The others sold a tired one to somebody who could.

## The cure

- **While the money is meant to stay in buildings, a firm keeps one at what the town's buildings return** (`going_return`, `firmplans.rs`): the rate at which one like it, let as usual, is worth its going price over the same years. That is always so for a firm with no date to sell by, and to the end of its plan for a fund.
- **Where the sale is what the money is for, nothing changes:** a plan that is up, a building put up to be sold, a firm closing.
- **Any owner may do work that pays** on a building it is keeping. What its money may go and buy is unchanged.
- New building work and conversions must still earn the firm's own return.
- No quota, cap or waiting time. A firm sells the day after it buys if the numbers say so.

## What it does

Before and after, each on towns its own engine dealt. "Itself" is main against main with $1,000 moved in one firm. "Luck" is how often chance would give a gap this large. Six maps cannot show less than 3%.

| Great City, 10 years | Before | Itself | After | Luck | Real |
|---|---|---|---|---|---|
| **Buildings sold a year** | **10.8%** | 10.7 to 10.8% | **6.0%** | 3% | 2 to 4.5% |
| Sold again within five years | 56% | | 22% | | |
| Middle years held | 2.7 | | 6.8 | | 11 to 12 for large investors (Fisher and Young; Ghent), about 40 in Manhattan [1] |
| Forced, share of sales | 1.7% | 1.6 to 1.7% | 2.9% | 9% | 2 to 3% |
| Months to sell | 4.5 | 4.5 to 4.6 | **3.8** | 6% | 5.6 to 8.6 |
| **Sale price, share of appraisal** | **101%** | 101% | **113%** | 3% | |
| Sale price a foot | $448 | $448 | $497 | 6% | |
| Worth a foot, every building | $628 | $626 to $630 | $648 | 3% | |
| Firms' cash | $6.9B | $6.8B to $6.9B | $7.9B | 3% | |
| Buildings started a year | 43 | 43 to 44 | 41 | 19% | |
| Loan balances late | 0.41% | 0.40 to 0.42% | 0.29% | 9% | |
| **New firms a year** | **7.3** | 7.3 to 7.4 | **3.6** | 3% | |
| Firms that fail a year | 8.9 | 8.8 to 9.0 | 3.8 | 3% | |
| Run time, one core | 307 s | | 289 s | | |

| Small towns, 25 years | Before | Itself | After | Luck | Real |
|---|---|---|---|---|---|
| **Buildings sold a year** | **6.2%** | 6.2% | **4.2%** | 0% | 2 to 5.5% |
| Sold again within five years | 34% | | 16% | | |
| Middle years held | 4.8 | | 8.0 | | 11 to 12, large investors |
| **Forced, share of sales** | **8.3%** | 8.2 to 8.4% | **12.1%** | 0% | 2 to 3% |
| Months to sell | 3.2 | 3.2 | 2.9 | 0% | 5.6 to 8.6 |
| **Sale price, share of appraisal** | 101% | 101 to 102% | **105%** | 0% | |
| **Sale price a foot** | **$270** | $270 to $271 | **$246** | 0% | |
| Worth a foot, every building | $307 | $306 to $307 | $315 | 0% | |
| Firms' cash | $301M | $299M to $303M | $283M | 28% | |
| Buildings started a year | 7.4 | 7.4 | 7.1 | 5% | |
| Floor space started a year | 97,000 | 97,000 to 98,000 | 88,000 | 0% | |
| Loan balances late | 0.36% | 0.35 to 0.37% | 0.41% | 63% | |
| New firms a year | 3.2 | 3.1 to 3.2 | 3.1 | 56% | |
| Largest firm, share of firms' buildings | 22% | 22 to 23% | 20% | 2% | |

The number of forced sales in small towns does not change (3.3 to 3.7 a year, 45% luck). They are a larger share of fewer sales.

## What is worse, or still wrong

- **There is much less to buy.** In an ordinary month a small town has 9 buildings for sale, from 16, and a Great City 165, from 331. On opening day, lots counted, a small town has 21 listings, from 51, and one town of the twenty has 4. True to life, but a player will feel it.
- **Sale prices rise against appraisals**, because as many buyers want fewer buildings. The fall in price a foot in small towns is which buildings sell, since the same buildings are worth 3% more. I did not trace the mix.
- **Half as many new firms in Great City.** Investors back firms on how much trades. Failures fall more, so there are more firms in all.
- **Great City still sells 6.0%.** Half of that is private owners, who now sell 6.2% of what they own a year, from 4.3%: the same buyers find them instead. They already weigh their tax, their years and a swap.
- **Buildings sell faster still**, and they already sold too fast.
- **Shop yields in Great City go from 6.2 to 6.8%.** Not traced.
- **Not traced:** foreclosed lots that pile up while rates are high. The trace did not pass by them.
- **Not played**, on the page or in the Windows app.

## Two asks far under their appraisal (`test/invariants.mjs`, seed 4000, main at `b217c7b`)

| | 484 School St, month 97, exotic bot | 100 Barrworth Ave, month 109, builder bot |
|---|---|---|
| Seller | A pension fund, by choice, held 6 years | A pension fund, by choice. It paid $730,000 a year before |
| Asks | $548,000 | $338,000 |
| Appraisal | $930,000 | $719,000 |
| Eight other firms' own read | $534,000 to $857,000 (one in eight under $600,000) | $646,000 to $916,000 (this fund's own apart) |
| The one buyer | Would pay $852,000, has $408,000 | Would pay $587,000 and has it |

- **The ask is wrong, the appraisal is right.** Both shops are fully let, the second to month 192.
- **The cause is `lookback_adj` (`firmplans.rs`).** A firm marks down every building of a kind by how far its past forecasts missed. It averages the logarithm of the miss, so one shop building that earned almost nothing counts for more than all the rest. The two funds cut the income of every shop they price by 62% and 38%, signed leases too.
- **The draft #2087 does not cure them.** It raises an ask to what the second best buyer would pay, and each of these has one buyer.
- **This branch does not cure it either.** The two listings do not come up here, because the funds keep the shops. The fault is still there.
- On this branch the builder bot meets another kind at month 104: owners in default ask $66,000 for a lot where a builder would pay $173,000 and has it. Not traced.

## Run it again

```
node tools/month-bench.mjs <dir>/g1 --size giant --dev metropolis --seed 1 --run 1001   # town and village for a small town
cd engine-rs && cargo build --profile typed --features typed-state --bin month-bench --bin town-figures
target/typed/month-bench new <dir>/g1
BW_LANES=1 target/typed/town-figures <dir>/g1 10 <rows>/g1.jsonl      # every sale on its own line in <rows>/g1.jsonl.sales
node tools/town-figures.mjs <before rows> <after rows> --towns g --to 10
```

Tests: `engine-rs/tests/where_the_money_goes.rs`.

## Sources

1. [Knakal, Commercial Observer, March 2026](https://commercialobserver.com/2026/03/manhattan-investment-sales-forecast-2026/)
2. New York City's [sales by year](https://data.cityofnewyork.us/resource/w2pb-icbu.json) and [PLUTO, every lot](https://data.cityofnewyork.us/resource/64uk-42ks.json), queried 26 December 2026
3. Cook County Assessor, [sales](https://datacatalog.cookcountyil.gov/resource/wvhk-k5uv.json) and [parcels](https://datacatalog.cookcountyil.gov/resource/pabr-t5kh.json), Chicago's eight townships
4. San Francisco Assessor, [property tax rolls](https://data.sf.gov/resource/wv5m-vpq2.json)
5. [Devaney and co-authors, stock, ownership and turnover](https://centaur.reading.ac.uk/93949/1/Stock%20Ownership%20Turnover%20-%20Unformatted%20AAM.pdf), table V
6. [Ghent, What's Wrong with Pittsburgh?](https://conference.nber.org/conf_papers/f119202/f119202.pdf), table 12
7. [Fisher for the CCIM Institute, "hold as is" against "sell and buy"](https://carnm.realtor/?p=22683), read in summary only
