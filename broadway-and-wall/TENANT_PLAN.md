# Tenant and rent plan (2026-12-22)

The owner asked for one plan to get tenants, rents, land and building cost working well. The study behind it is
[`TENANT_STUDY.md`](TENANT_STUDY.md). "Today" means eight City towns played 20 years each on `main` at `fcba69780` plus the two office
fixes on branch `claude/realestate-game-claude-code-32bppd`. The owner said "Execute the plan" on 2026-12-22. Every step that moves rents,
empty space or building values is still shown to them before it merges.

**How sure.** Every cause was found in the code, and all but step 8's were measured on saved towns. Then two reviewers tried to prove them
wrong. What they changed:

| Checked | Verdict |
|---|---|
| One shared top rent sits under most of it | Partly. True for shops, offices and sheds. Not for land, building cost, the mix or flats |
| City Hall's opening tax and the made up land price lift prime land | Holds in all nine towns |
| Prime land can land before building cost | **Wrong.** On day one no builder has quoted a tower yet, so it is priced at a small job's margin. Alone, the land fix halves the ten best lots in three months. The two land together, with quotes by job size on day one |
| Offices need no lift | Holds after 20 years, but they fall to 0.81 of the opening by year 3. Watch years 1 to 5 in every step |
| Contractors' margins make building cost jump | Holds. All three parts must be one change |
| Trades dealt out evenly, then frozen. Nine names in ten with an "&" | Holds |
| 28 to 47 big office tenants with real sizes | Not tested. Office tenants about halve in number |
| Nothing else is missing | **Wrong.** Flats open about 15% too dear and have no step. Shops and sheds never weigh taxes and running costs |

One town at one month is noise. Every pass mark uses eight towns and several years.

## The one fault under most of them

Every company's top rent is the same number: the opening rent plus inflation (`month/leasereads.rs`, `rent_capacity`). Who the
company is, how well it sells and how good the corner is barely enter. So a full town cannot push rents up, every trade pays alike,
and the best corners pay little more than the rest.

## The steps, in order

| # | What the player notices today | Main cause | Fix | How far |
|---|---|---|---|---|
| 0 | Office rents ran away as a town grew | A firm's liking for a building was a share of the going rent, so every rise fed the next one | Liking is a share of what the space is worth to that firm, and it stays the same | Merged, [PR 1908](https://github.com/allpro244/CRE-GAME/pull/1908) |
| 0b | Every new game starts with a fall in rents | The opening counts the average rent one way and the months another | One way for both | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 11 | A firm could pay $360 a foot out of thin air ("phantom books") | Each company had real books in the town's economy and a second set made up from its rent. Leases read the second | One real set. Rent talks, credit and closings all read it. Moved up: lands with step 1 | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 1 | Full shops, flat rents. A theatre and a discount store pay the same | One top rent for everyone | Each company pays from its own sales. Shop landlords follow new leases up as well as down | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 2 | The best corner barely beats the average shop | The address can lift a shop's rent 3.1 times at most, a fixed cap | An address is worth the people who walk past it. No cap | The cap is gone. Closed: about right for a town this size (below) |
| 3 | Sheds always full, with a queue | New shed firms open with no work in town | They open only where jobs are short. Sheds take less space when rent is dear | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 4 | Every office trade pays the same and sits anywhere | A better building is worth the same to all | Law firms and funds pay up for better buildings, back offices take the cheap ones | Merged, [PR 1953](https://github.com/allpro244/CRE-GAME/pull/1953) |
| 5 | One trade fills half a town's offices by luck, doctors in every shop, every name with an "&" | The town deals trades out evenly, then keeps that mix for ever | A trade's space follows its jobs in town, among the trades the game already has. New names | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 6 | No big tenants to build for | Big firms are cut to fit an empty suite | Real sizes from the Census. One list of big firms looking, which anyone can sign before building | Offices: merged, [PR 1957](https://github.com/allpro244/CRE-GAME/pull/1957). Letters before opening come from companies looking: merged, [PR 1950](https://github.com/allpro244/CRE-GAME/pull/1950). Shops: merged, [PR 1958](https://github.com/allpro244/CRE-GAME/pull/1958). Luck that lasts: built for offices (`OFFICE_Z_RHO`, `tenant.rs`). Sheds: not built |
| 7 | Your tenants leave by a roll | One roll six months before the lease ends | They compare your space with real ones and say why they go | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 8 | Every tenant bargains the same way | One number decides, whatever the business | Fit-out money, free rent and lease length are worth what they are to that business | Lease length by trade: merged, [PR 1952](https://github.com/allpro244/CRE-GAME/pull/1952). Counters by what money costs the firm: merged, [PR 1955](https://github.com/allpro244/CRE-GAME/pull/1955) |
| 9 | Prime land climbs with flat rents | City Hall opens with too high a tax and cuts it. Half the opening price is made up | Tax from the city's own budget. No made up price | Merged, [PR 1914](https://github.com/allpro244/CRE-GAME/pull/1914) |
| 10 | Building cost jumps 11 to 18% in a year | Contractors price from the small town's own order book | Count the crews and work of the region around it | Built (#1911, #1914) |
| 12 | Too many dark shops, offices and sheds in the first three years | The town is grown on firms that skip part of their bill, then the bill arrives on day one. Closed firms are only partly replaced. Leases all end together | Every firm pays its whole bill from the start, a closed firm is replaced, leases end at different times | Merged, [PR 1936](https://github.com/allpro244/CRE-GAME/pull/1936) |
| 13 | A pre-lease letter comes from a company that does not exist | The letter makes up a name, trade and credit. No books, and an extra company in town at delivery | A real company from the looking list signs, waits, and moves at delivery. The letter says if it is local, new to town or a startup | Merged, [PR 1950](https://github.com/allpro244/CRE-GAME/pull/1950) |

**Why this order.** 0 is built, and every number here was measured on top of it. A company's own books (1) come before anything that
reads them (4, 6, 8). In sheds the queue goes before the top rent. The mix (5) comes before sizes (6), so the town is dealt once.
Prime rent (2) comes before prime land (9). 10 lands before or with 9, never after. Real books (11) moved up on 2026-12-22, when the
owner asked where tenants got the money for $360 a foot.

## Checked against the long record

Rents after inflation, 20 years on, against where they began. The US column is every 20 year span since 1995 in the government's index
of rents on all leases ([offices](https://fred.stlouisfed.org/series/PCU5311205311202),
[shops](https://fred.stlouisfed.org/series/PCU5311205311201), [sheds](https://fred.stlouisfed.org/series/PCU5311205311203), over
[prices](https://fred.stlouisfed.org/series/CPIAUCSL)), strong.

| | US | Today, eight towns | After the step |
|---|---|---|---|
| Offices | 0.79 to 1.02, middle 0.93 | 0.88 (0.69 to 1.03) | not known yet |
| Shops | 0.73 to 0.91, middle 0.80 | 1.00 (0.84 to 1.15) | 1.04, step 1 |
| Sheds | 0.69 to 0.83, middle 0.77 | 0.96 (0.51 to 1.08) | 0.75, step 3, three towns |

- **Offices need no lift.** Smaller towns drift down about as real US offices did. That item is closed.
- **Shops are the exception.** US shops got cheaper because the country added 23% more shopping centre space in ten years. Our towns add
  3% in twenty. Step 1 has the sum.

## What only the owner can decide

| | |
|---|---|
| Chains (one company, several leases) | A new mechanic. See the end of step 6 |
| More industries (the list in step 5) | **On hold.** Owner, 2026-12-22: "Lets hold off on adding additional industries for now" |
| Medical buildings, labs, data centres, coworking, self storage | Each needs a new kind of building or lease. On hold with the above |
| Government leases, rights to renew or expand, rent as a share of sales, "no rival shop next door" terms, suites under 2,000 sf | New mechanics |
| Rents, empty space and building values that move | Shown before each merge |

## How each step lands

One small pull request a step, on the latest `main`. Before and after from the same towns, and one real rent roll before and after. Then
`pnpm gate`, one `pnpm conserve`, the typed engine tests, month time before and after, the same month on one core and on many, an old save
opened. The recorded results change with each step, so agree with whoever else is in `engine-rs/src/month` or on land value who
re-records them.

## Step 0. Land the two office fixes

[PR 1908](https://github.com/allpro244/CRE-GAME/pull/1908). Played by the owner on 2026-12-22 ("Thats progress"), then "Execute the
plan". Nine towns, 20 years each, the same openings on the same `main` (`208a3936f`). Average office rent after inflation, against the
opening:

| | Years 1 to 5 | 6 to 10 | 11 to 15 | 16 to 20 | Last month | Highest, average town |
|---|---|---|---|---|---|---|
| Before | 1.02 | 1.23 | 1.10 | 0.87 | 0.93 | 1.39 |
| After | 0.87 | 0.95 | 0.92 | 0.86 | 0.88 | 1.08 |
| Empty before | 6.2% | 6.2% | 11.2% | 9.7% | | |
| Empty after | 8.3% | 6.7% | 8.7% | 7.5% | | |

- **Offices stop overshooting.** The towns no longer climb by 39% and fall back. A big town that climbed 61% now peaks 16% up.
- Shop, shed and flat rents and values move by 4% or less. Land ends at 1.23 times its opening after inflation, where it was 1.32.
  Office buildings are worth 20% less than at the opening after five years and 5% less after twenty; before, 9% more, then 2% less.
- **Side effect:** offices end 12% down in 20 years where they ended 7% down. Real US offices drifted 7% down (below).
- One tower at year 10: 12 office tenants at $83 a foot before, 20 tenants at $64 after.

## Step 1. Shop rents follow the market, and who the tenant is counts

**Found (eight towns, 20 years).** Shops go from 8% to 3% empty and rents end where they began after inflation. In years that open
under 3% empty rents rise 0.7%; in years over 8% empty they rise 1.0%. So emptiness does not move them. A theatre, a café and a
discount store pay the same: the trade explains 0.5% of the difference in rent, and chance alone gives 0.5%.

**What real shops do.** Thirteen US metros, 1982 to 2008
([Hendershott, Jennen and MacGregor 2009](https://eres.architexturez.net/system/files/sources/eres2009_280.content.ppt), conference
slides, fair; the [published version](https://link.springer.com/article/10.1007/s11146-013-9426-z) is behind a login):
- Real rent rises 0.56% for each 1% more real shop sales and falls 0.67% for each 1% more shop space. So 1% dearer rent goes with 1.5%
  less space in the end.
- Each point of space empty beyond about 6 to 7% takes 0.2 to 0.7% a year off real rents (my sum from their short run tables).

**Checked on the whole US, 2000 to 2010.** People up 10%, real sales in stores down 9% a person
([sales](https://fred.stlouisfed.org/series/RSAFS), [online share](https://fred.stlouisfed.org/series/ECOMPCTSA)), shopping centre
space up 23% ([Census, table 1061](https://www2.census.gov/library/publications/2011/compendia/statab/131ed/tables/12s1061.pdf)). The
equation says rents fall 13%. The government's index of shop rents fell 16%
([BLS](https://fred.stlouisfed.org/series/PCU5311205311201)). A good match.

**What our towns should do.** With each town's own people, pay, online share and shop space the equation says shops end **11% dearer**
after 20 years (8 to 15%, by how closely spending follows pay). Today's game says 1%. US shops as a whole got 9 to 27% cheaper over
every 20 years since 1995, because the country kept adding space. Our towns add 3% in 20 years.

**Why.**

| Cause | Where |
|---|---|
| Every shop's top rent is the opening rent plus inflation times its trade's sales a worker | `leasereads.rs:71-87` (`rent_capacity`), used at `tenantmkt.rs:261-264` (`worth_of`) |
| A shop landlord cuts towards new leases but never follows them up; a full building adds only inflation | `tenantmkt.rs:151-183` (`review_ask_by_patience`) |
| Shops take the same feet a worker at any rent. Offices already take less when rent is dear | `street.rs:41-51` (`rent_spw`) |
| The firm takes a random building's score as the quality it wants, and its trade is drawn afterwards | `streetmonth.rs:1463-1477` |
| Rent 10% dearer leaves 0.07% less space wanted in the end | `leasereads.rs:99-108`, `streetmonth.rs:1431-1447` |

**Fix (played in the engine, behind switches).**
1. Each company has its own rent budget a foot, kept for life: its sales a foot times the share of sales it spends on rent. Companies
   in one trade differ (the owner's idea). A firm already in place starts with what its place is worth, so nothing jumps on day one.
2. A new firm's trade comes first, then its budget, drawn around its trade's place in the market, and it is shown spaces near that
   budget.
3. The most it pays for a space: budget × (what is left of a sales dollar after wages, goods and a normal profit, over its rent
   share, plus the log of how much better the place is than its budget), less staff travel.
4. A bidder stops where the next shop it could get would leave it just as well off. The longer it has looked, the higher it goes.
5. Shop landlords move a twelfth of the way to new leases each month, up as well as down.
6. Feet a worker answer real rent at the US figure above.

**Before and after**, four City towns, 20 years each. Average rent after inflation, against the opening:

| | Years 1 to 5 | 6 to 10 | 11 to 15 | 16 to 20 | Last month |
|---|---|---|---|---|---|
| Today | 0.96 | 0.97 | 0.99 | 1.01 | 1.01 |
| With the fix | 0.98 | 1.05 | 1.04 | 1.10 | 1.04 |
| Empty today | 7.0% | 4.2% | 3.4% | 3.2% | |
| Empty with the fix | 4.5% | 4.4% | 4.0% | 5.7% | |

| | Today | With the fix | Real life |
|---|---|---|---|
| One point more empty moves rents, a year | −0.1% | −0.3% | −0.2 to −0.7% |
| How much of the difference in rents the trade explains | 0.5% | 11.4% | No figure found for shops |
| Best and worst 12 months | +14, −13% | +22, −13% | +9, −13% for all US leases ([BLS](https://fred.stlouisfed.org/series/PCU5311205311201), 1995 on). 11 Manhattan shopping areas doubled in four years, then [fell 23%](https://www.bisnow.com/news/new-york/retail/manhattan-retail-rents-decline-make-sense-81112) |

| Rent over the town's average, with the fix (today every trade is the same) | |
|---|---|
| Theatres and arts | 1.20 |
| Salons and repair | 0.92 |
| Clothing and home | 0.88 |
| Restaurants, clinics | 0.84 |
| Grocers, gyms, car dealers | 0.60 |
| Discount and department stores | 0.46 |

This is the real order of rent paid a foot (BEA, `tables.rs`).

**Not right yet.** It swings harder than today, most of all in the first years of a new game, because a new game opens with its best
3% of shops 13 to 21% empty and its ordinary streets nearly full. The opening should fill the best places first. Halving how much
profit a firm gives up to win a space was tried in four towns and made it worse (two ended about 40% up), so that is not the lever.

**Pass when:** shops end within the equation's range for their town; a point of empty space moves rents 0.2 to 0.7% a year; the
trade order holds; year 1 moves the average rent under 5%.

## Step 2. Prime corners earn it

**Found.** The dearest shop in town pays 2 to 4 times the average shop. In real cities the best street gets about 18 times:

| | Best street | Average shop | Times |
|---|---|---|---|
| Boston | Newbury Street [$480](https://www.cushmanwakefield.com/en/united-states/insights/enduring-allure-of-premier-retail-streets) | [$25](https://www.matthews.com/insights/boston-retail-2025) to [$28](https://www.matthews.com/insights/h125-retail-market-report-greater-boston-ma) | 17 to 19 |
| Chicago | Oak Street [$400](https://www.cushmanwakefield.com/en/united-states/insights/enduring-allure-of-premier-retail-streets) | [$22](https://www.lee-associates.com/wp-content/uploads/2026/01/2025-Q4-Chicago-IL-Retail.pdf) | 18 |

Both are bigger than our towns, and one best street is less than 1% of a city's shops. No figure found for a city our size. The gap is
too wide for that to explain it.

**Why.**

| Cause | Where | Size |
|---|---|---|
| The address can lift a shop's rent to 3.1 times the average and no more. It is a fixed cap | `tables.rs:67-69` (`LOC_SPREAD_MAX`), `rent.rs:207-214` | In a big town 4.5% of all shop space sits exactly at the cap |
| The address score stops at 100, and in a City town the average shop's address already has about 60% of the best one's pull | `rent.rs:41`, `locIdxMeanBy` | Best address 1.9 to 2.4 times the average in four towns, cap or no cap |
| Foot traffic can at most double what a shop is worth | `tenantmkt.rs:256-258` (`foot_factor`) | Seen: 0.5 to 1.6 |
| A corner is also marked by what its quality band last paid, so one weak spell drags the best ones to the middle | `rent.rs` (`swing_of`), `bands.rs` | Best 3% marked at 0.65 to 0.85 |
| No company sells enough a foot to pay more: clothing, jewellery and flagship stores are all one trade with one average | `tables.rs` (`INDUSTRY_IDS`) | |

**Fix.** A shop's address is worth what it does for sales: the people who walk past, with a real slope and no cap. Companies in one
trade differ in sales a foot as widely as real stores do, so a few can pay for the best street (step 1 gives them their own budget).
The band's mark goes. The trial of step 1 took only the band's mark out, and the dearest 1% of space stayed at 2.7 times the average.

**Not tested yet.** Needs a source for how shop rent rises with foot traffic, and one for how sales a foot differ between stores.
It raises prime shop rents and the land under them, so it goes before the land step and the owner sees the numbers first.

**Pass when:** in a big town the best street lets at 8 times the average shop or more, the town's average shop rent stays where step 1
left it, and nobody signs above what its own sales can carry.

**Closed on 2026-12-23: the pass mark was set on the wrong cities.** Boston and Chicago have five to nine million people. Our towns stand in a
region of 0.34 to 0.92 million. Charleston, South Carolina, has 0.87 million
([Census, through FRED](https://fred.stlouisfed.org/series/CRLPOP)). Rents on its best street, King Street, approach $100 a foot against
$27.68 for the average shop, 3.6 times
([Lee & Associates, Q4 2024](https://lee-associates.com/wp-content/uploads/2025/01/2024-Q4-Charleston-SC-Retail.pdf); weak: one city, asking
rents, one broker). In eight towns the dearest new shop lease is 2.2 to 3.3 times the average.

Two ways to lift it were tried. Rent that follows workers and residents a second time counts them twice. Counting shoppers as people who walk
past makes the blocks more alike, because shops stand all over town: the busiest block falls from 2.3 to 4.2 times the average to 1.6 to
2.3, and rents do not move. What is left needs something new, so it is the owner's to pick: luxury and flagship stores as their own trade (new
trades are on hold), or people counted by street front and not by block.

## Step 3. Sheds: only firms with work here, and rents that answer

**Found (eight towns, 20 years).** Seven of the eight end 0.6 to 1.4% empty with a queue at the door, and rents only keep up with prices.

**Why.**

| Cause | Where | Size |
|---|---|---|
| New shed firms open in trades that have no work in town | `streetmonth.rs:1446-1452`, `economy.rs:1000` | By year 20 towns hold 1.36 to 1.75 times the shed jobs they need; a third to almost half of those jobs are in 16 trades the town wants none of |
| On day one only 5 to 7 of 23 shed trades exist, and a trade with no firm that day is wanted at zero for ever | `draws.rs:69`, `:152`, `economy.rs:695`, `:1739` | With the first fix alone the town falls back to 6 to 9 trades: no factories, no equipment rental |
| Every shed firm's top rent is the opening rent plus inflation, the same for all | `leasereads.rs:71-88` | In full towns 56% of new leases sign within 5% of the most the firm may pay |
| Sheds take the same feet a worker at any rent | `street.rs:41-51` | |

**Order matters.** Raising the top rent first would send shed rents up 46 to 60% in ten years and leave sheds almost as full. The queue
has to go first.

**Fix.**
1. New firms open only in trades that are short of jobs ([PR 1826](https://github.com/allpro244/CRE-GAME/pull/1826), written, tested once
   on older code).
2. The opening is drawn so every trade the town has work for exists on day one.
3. Feet a worker answer rent, as for offices and shops.
4. Each firm's top rent comes from its own books, as in step 1.

**Played, 20 years each** (real rent at year 20 over the opening):

| | Today | Fix 1 alone | Fixes 1 to 3 | All four |
|---|---|---|---|---|
| Town 1 | 1.11 | 0.63 | 0.89 | 0.90 |
| Town 2 | 1.00 | 0.69 | 0.79 | 0.83 |
| Town 3 | 1.05 | 0.56 | 0.75 | 0.77 |
| Empty, average of the 20 years | 1.6 to 3.4% | | 3.1 to 6.0% | 4.1 to 6.6% |
| New firms with no home, year 20 | 7.5 to 10.9% of the floor | 0.1 to 1.6% | 0.1 to 1.9% | 0.7 to 2.2% |
| Rent in a year under 2% empty | +2.2% | | +3.6% | +6.2% (US 2005, 2006, 2012: +4.5 to +14%) |
| Shed trades in town, of 23 | 19 to 23 (5 to 7 at the opening) | 5 to 9 | 23 | 23 |

US shed rents ended between 0.69 and 0.83 of where they began over every 20 years since 1995, middle 0.77
([BLS](https://fred.stlouisfed.org/series/PCU5311205311203), strong, all leases). So the last two columns are what real sheds did, and
today's towns are too dear.

**The owner decides:** all four together take 10 to 23% off shed rents by year 20. One play a town and three towns so far; all eight before
the merge. No source was found for how feet a worker in a shed answer rent, so the office figure stands in.

**Tried and dropped:** landlords of sheds following new leases down as well as up. Rents only fell faster.

**Pass when:** shed jobs over jobs wanted stays 0.9 to 1.1; new firms with no home under 2% of the floor; empty space averages 4 to 7% over 20
years; real rents end 0.69 to 0.95 of the opening; 20 or more of 23 trades in town.

## Step 4. Office trades choose different buildings

**Found.** 3,502 office leases, eight towns and one bigger one: the trade explains 0.4% of the rent, and chance alone gives 0.3%. A law
firm, a fund and an insurer's back office pay the same and sit in the same buildings.

**Why.**

| Cause | Where |
|---|---|
| What a space is worth is one number for every trade: the opening rent carried forward, times the building's market rent | `leasereads.rs:71` (`rent_capacity`), `tenantmkt.rs:261` (`worth_of`) |
| The building comes first and the trade second: a firm takes a random building's score as the quality it wants, then its trade is drawn | `streetmonth.rs:1463-1477`, `draws.rs:152` |
| Travel is the only thing that differs, by $0.04 to $0.09 a foot from one building to the next | `tenantmkt.rs:223`, `230` |

**Fix.** A better building adds more dollars a foot for a trade that earns more from its address:
`worth of a space = its market rent + (g − 1) × (what the building is worth without this month's shortage − the town's average)`, where `g`
is the trade's rent budget a foot over the average firm's. At `g = 1`, or in an average building, it is exactly today's rule. All six places that read a
firm's worth use it, so the player and the competitors get the same bids.

Rank trades by what they pay for buildings (Census 2022, rent for land and buildings over pay, times BEA pay a foot), not by the BEA rent
line already in `tables.rs:158`, which counts cell towers and data centres. Dollars a foot: funds and brokers 67, law 65, software and publishing 48,
telecom 40, film 33.5, data 32.6, professional 32.4, real estate 31, banks 27, computer services 26, insurance 24, staffing 8.

**Tested on paper** (a script copy of the firms' month, 20 years, rent over the town's average):

| Trade | Today | With the rule, varied town | With the rule, plain town | Real life |
|---|---|---|---|---|
| Funds and brokers | 0.97 | 1.22 | 1.07 | Finance 1.11 to 1.19 |
| Law | 1.00 | 1.22 | 1.07 | 0.89 to 1.22 |
| Software, publishing | 1.01 | 1.12 | 1.04 | Tech 0.78 to 0.98 |
| Banks | 1.05 | 0.94 | 0.99 | |
| Insurance | 1.00 | 0.88 | 0.98 | |

The town's average rent moves +0.2% (error 0.5). Only leaning each trade to its end of the market, with no change to what it bids, does
little: law 1.09 and 1.02.

**Built and measured in the game (eight towns).** Rent over the town's average at the opening, before and after: funds 0.97 to 1.13, law 0.98 to
1.11, publishing 1.00 to 1.10, insurance 1.02 to 0.96, computer services 0.97 to 0.93. After 20 years it is smaller: funds 1.06, law 1.08. The trade
explains 2.8% of new rents, against 0.8% before (chance 0.5%). Office rents open 4.1% lower (error 1.7) and are level after that. A new office firm
is founded in its trade first and looks for a building that suits it. An office firm with its own rent budget, as shops have, was tried and
dropped: it lifted office rents 30 to 44% in the first five years.

**Watch.** Law takes 1.43 times its share of the best 38% of space (real 1.16). Seated firms re-sort at renewal: 241 leave in 20 years because nothing
fits, against 192 today.

**Pass when:** law and funds pay about 1.1 to 1.2 of the average where buildings differ; law's share of the cheapest quarter is 0.35 to 0.5 of
its share of all space; the average rent of eight towns moves under 1%.

Sources: rent by trade, Avison Young Manhattan
[Q3 2024](https://www.avisonyoung.us/documents/d/new-york/manhattan-office-report-q3-2024),
[Q2 2025](https://www.avisonyoung.us/documents/d/new-york/manhattan-office-report-2q25),
[Q4 2025](https://www.avisonyoung.us/documents/d/new-york/manhattan-office-report-4q25-update) and
[Q3 2026](https://www.avisonyoung.us/documents/d/us/manhattan-office-report-q3-2026), strong, one city;
[London](https://www.savills.co.uk/research_articles/229130/390337-0), good, one agent;
law by building grade, [Avison Young H2 2025](https://www.avisonyoung.us/documents/d/us/h2-2025-us-law-firm-report), strong;
93 tall buildings in 18 US cities, law 20% of tenants and 43% above floor 40,
[The Vertical City](https://www.clevelandfed.org/-/media/project/clevelandfedtenant/clevelandfedsite/events/2016/2016workshoponpureconomics/2016-the-vertical-city-rent-gradients-and-spatial-structure-pdf.pdf), strong;
rent over pay, [Census Service Annual Survey](https://www2.census.gov/programs-surveys/sas/tables/time-series/sas-latest/Table5.xlsx), strong for law, funds, insurance and
banks, weak for telecom, film and data; why better buildings go to firms that sell more a foot,
[Baum-Snow, Heblich and Rosenthal 2022](https://blogs.ubc.ca/davidoff/files/2022/05/cre_filtering_all.pdf), preliminary draft.
Inside one landlord's towers trades pay nearly the same
([Paramount 10-K 2024](https://www.annualreports.com/HostedData/AnnualReports/PDF/NYSE_PGRE_2024.pdf)): the trade picks the building, the building sets the rent.

## Step 5. The right companies, with real names

**Found (eight towns, year 20).** Insurers hold 25.9% of offices (their jobs need 13.5%). Headquarters need 12.8%, staffing 10.4% and
clinics 7.8%, and all three hold nothing. Doctors hold 37% of shops (need about 2%). 90% of names have an "&" (San Francisco's
register: 5.0%).

**Why.** The opening street picks trades evenly, then every trade keeps its first share for good (`draws.rs:155`, `economy.rs:695`,
`1000`, `1739`). Clinics count as office staff but can only rent shops (`tables.rs:19`, `113`, `167`). Every pair of 48 surnames makes
its own name, so one name pattern makes 2,256 of the list (`draws.rs:88-99`).

**Fix.** A trade's floor follows its jobs in town times feet a worker, at the opening and after, among the trades the game already has.
Names are picked by trade, pattern first. A used name is never given again. An unfinished version exists outside the repo (26 files);
it still applies to today's code but was never compiled, and it switches on trades that are on hold.

**What that gives with no new industries** (share of floor, average of eight towns):

| | Now | After | If the missing trades were in |
|---|---|---|---|
| Insurance, offices | 25.9% (2 to 53% by town) | about 23% | 13.5% |
| Consultants, accountants, offices | 7.1% | about 14% | 8.3% |
| Banks, offices | 11.8% | about 12% | 6.9% |
| Doctors, shops | 37.0% | about 2% | 1.7% |
| Clothing and home, shops | 16.7% | about 26% | 24.4% |
| Department and discount stores, shops | 6.6% | about 17% | 15.7% |
| Grocers, shops | 4.8% | about 12% | 11.6% |

So shops come right without them. Offices get the right spread between towns, but the space of the missing trades is shared out among
those present, so insurers stay near a quarter.

**Old saves** keep their tenants. When a firm of an overfull trade leaves, its feet go to a trade that is short. Never recount an old
save at once: doctors' space would be cut 40% a month.

**Pass when:** each trade's share of floor is within a third of the table's middle column on average, doctors near 2% of shops, names
with "&" near 1 in 10 or under, no two firms share a name.

**More industries: on hold** (owner, 2026-12-22: "Lets hold off on adding additional industries for now"). The list, for when it comes
back. None has to be invented: the town already has jobs in all 68 US industries
(`tables.rs:17`). But 42% of the office space those jobs call for belongs to trades that hold no space at all in any of the eight towns:

| Trade | Share of office space its jobs call for | Now |
|---|---|---|
| Head offices | 12.8% | 0 |
| Staffing, security and cleaning firms | 10.4% | 0 |
| Doctors, dentists and clinics | 7.8% | 0 (all in shops) |
| Nonprofits and personal services | 3.2% | 0 |
| Federal offices | 2.3% | 0 |
| Childcare and social services | 2.2% | 0 |
| Private schools and colleges | 1.6% | 0 |
| Couriers, utilities | 1.3% | 0 |

In shops the same goes for bank branches (2.3%), childcare (2.2%) and schools (0.8%), in sheds for repair firms (1.8%).

1. Switch these on together, so the town is dealt once and rents are judged once. Clinics: 0.24 of their staff in offices, 0.08 in shops
   ([JLL 2025](https://jll.com/content/dam/legacy/jll-com/documents/pdf/research/jll-2025-medical-outpatient-building-perspective.pdf),
   one year of movers); the rest sit in medical buildings the game does not have.
2. Then split the three broad shop trades into ones a player knows by sight: clothing, pharmacy, home goods; café, bar, fast food;
   salon, laundry, repair. Only where the Census and the IRS give sales, size and rent of its own.
3. Not here: medical buildings, labs, data centres, coworking, self storage. Each needs a new kind of building or lease, so each is
   the owner's yes or no.

## Step 6. Real sizes, and big tenants worth building for

**Found.** 5,658 office tenants average 6,305 sf and none has 100,000. No firm under 10,000 sf passed 25,000 in ten years (0 of 8,676).
0.6% of the space under construction is signed for (nearly 60% of US offices due in 2018,
[CBRE, second hand](https://commercialsearch.com/news/economy-watch-most-office-space-under-construction-already-preleased)).

| Cause | Where | Fix |
|---|---|---|
| The month's budget drops a firm bigger than what is left, and half of new firms are cut to the size of a random empty suite | `streetmonth.rs:1462-1493` | Form it at full size and carry the overdraft to next month (one saved number a use) |
| All office trades share one size spread with too short a tail | `tables.rs:168` | Each trade's own staff counts from Census County Business Patterns 2023, times feet a worker. Offices first, sheds once builders put up big ones |
| Credit is read from size with cut offs made for other sizes: 77.7% of shed floor is bottom grade | `leasereads.rs:115` | Cut offs from the same table |
| Good and bad years always fade, and staff follow 70% of them | `tables.rs:105-106` | Luck that lasts as measured on US employers: 0.9489 a year ([Pugsley, Sedlacek and Sterk](https://www.lse.ac.uk/CFM/assets/pdf/CFM-Discussion-Papers-2017/CFMDP2017-37-Paper.pdf)), staff follow in full |
| Builders never see who is looking; the letter before opening is made up on the spot | `devlease.rs:114-118`, `devplan.rs:274`, `firmplans.rs:455` | One list of firms looking. Player and competitors can sign them before building |

**What to expect** (bare model, not played): about 28 office tenants over 100,000 sf across eight towns, about half as many office
tenants, average 9,600 to 13,200 sf (downtown Houston about 15,000), office empty up about 3.5 points.

**Pass when:** big office tenants land between 28 and 47 over eight towns; firms of 20 to 499 staff growing a fifth or more in a year 10
to 12% (now 3.7%, [Census](https://www2.census.gov/ces/bds/experimental/bds2022_gr_ifzc.csv) 11.8%); failures stay under Census closings (4.4 to 6.3 a year per
100).

**Built for offices** (`trades.rs` `Sizes`, `streetmonth.rs` `tick_firms`). Each office trade's companies come at its own US count of workplaces by staff
(Census County Business Patterns 2023), up to the largest office building on the streets and never larger than the trade here. Eight towns:

| | Before | After |
|---|---|---|
| Office tenants, day one | 4,339 | 3,423 |
| Average | 6,927 sf | 8,893 sf |
| Over 50,000 sf, day one | 18 | 76 |
| Over 50,000 sf, year 20 | 11 | 35 |
| Over 100,000 sf, day one | 2 | 18 |
| Offices empty, years 1, 5, 10, 20 | 8.9, 10.8, 8.0, 7.4% | 8.7, 13.4, 10.7, 8.9% |

Office rents move within error. Offices are emptier because a large company needs a large block, and one that finds none in 15 months goes elsewhere.

**Known limit.** The large ones thin out: when one leaves, small ones take its floors before another comes. Firms that grow for years would make new ones
(luck that lasts, above). Built for offices since: figures in `FINDINGS_TWENTY_YEARS.md`, 6.

**Built for shops** the same way, up to the largest shop space on the streets. Eight towns:

| | Before | After |
|---|---|---|
| Shops, day one | 9,003 | 5,949 |
| Average grocer | 3,520 sf | 7,096 sf |
| Average nail salon, repair shop and the like | 3,570 sf | 3,772 sf |
| Over 25,000 sf, day one | 7 | 82 |
| Rent paid a foot, shops under 3,000 sf | $24.59 | $25.87 |
| Rent paid a foot, shops over 25,000 sf | $22.83 | $18.02 |
| Shops empty, years 1, 5, 10, 20 | 8.8, 7.4, 5.1, 4.7% | 7.8, 5.7, 3.4, 5.1% |

The going rent is 5 to 8% lower for ten years: a third fewer shops bid for the same places. Large stores end up where space is cheap and small ones in the
better places.

## Chains (owner's yes or no)

No firm can hold two leases today. A chain means one company with one set of books behind several leases: the same name in two of
your buildings, a tenant you know asking for space in your next one, and one failure that empties several places at once. In San
Francisco chains are 12% of shops and 31% of the space
([2014](https://default.sfplanning.org/legislative_changes/form_retail/Final_Formula_Retail_Report_06-06-14.pdf), that city limits them).
Firms already in business open 37% of new US workplaces
([Census](https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_fa.csv)). It touches about 20 engine files and 12 panels: failures, lender limits and
every place that assumes one firm has one lease. Steps 1 to 10 do not need it.

## Step 7. Your tenants choose to stay or go

**Found.** Six months before a lease ends in the player's building, one roll decides: 10 to 96% odds, made of service, condition,
trade, fit, credit and tenure multipliers (`month/leasedesk.rs`, `renewal_intent`; `leasingmonth.rs:677`). In every other landlord's
building the tenant compares staying with real buildings. The owner approved this fix on 2026-12-22 (row 12 of
[`ECONOMY_REALISM_AUDIT.md`](ECONOMY_REALISM_AUDIT.md)).

**Fix.** Service and condition are priced into the space, then the tenant takes its best deal, as on the street. Branch
`claude/econ-player-renewals-chosen` has it and a test; its last commit (a tenant with no room to grow goes to a building that has
the room) is marked unfinished, and it now conflicts with `main` in eight places. A tenant that goes says truly why.

**Pass when:** the renewal rate in the player's buildings at market rent matches the street's for the same use, and the letter or the
news says which building won.

## Step 8. Deals that fit the business

**Found.** A tenant's answer to a counter compares one number, the net effective rent, with its one hidden top price
(`respond.rs`, `tenant_answer`). Fit-out money is spread evenly over the term at no cost of money (`leasedesk.rs`,
`net_effective_psf`), and the length comes from its size grade (`leasereads.rs`, `chosen_term_m`). So every trade bargains the same way.

**Fix, from its own books.**
- A dollar of fit-out or a free month is worth what that money costs this firm to borrow. A young firm short of cash takes your fit-out
  and pays more rent; a bank would rather pay less.
- Length: moving and fit-out spread over more years, against how fast this trade's staff grow or shrink. Law and insurance sign long,
  young technology firms short.

Real life: Manhattan office moves, law $162 a foot for 130 months, technology $103 for 86
([Avison Young Q3 2026](https://www.avisonyoung.us/documents/d/us/manhattan-office-report-q3-2026), good, weighted to large leases).

**Pass when:** the trade explains part of lease length (now 0% for offices), and two tenants of the same size counter with different
terms for a reason the letter can say.

**Lease length, measured (eight towns, 20 years).** At the same credit the trade explains 7 to 8% of it, against 1% before. Insurance 7.7 years, law
7.0, computer services 5.8, film 5.6.

**Counters, measured.** Letters to a player who asks for a tenth more rent and half the fit-out, four saved months of one town, 45 that ended in a
counter both ways. A firm whose money costs more than the landlord's (38) comes back with 1.37 times the fit-out of its letter and 1.14 times the
rent; before, 0.76 and 1.01. One whose money is cheaper (7) comes back with 0.49 of the fit-out and 0.93 of the rent. What the landlord keeps after
both barely moves: 0.77 of the letter's rent against 0.76, and 0.705 against 0.71. Few new firms have money cheaper than a landlord's 8 to 10%.

## Small, same rules for everyone: your asking rent counts too

Competitors read what other landlords ask, never what the player asks (`streetmonth.rs`, `posts` reads the street's rolls only). The
player's signed leases and empty space do count. Letting the player's posted rent into the going rent, weighted by its empty feet
like everyone else's, closes that gap. Keep the read behind the player's own "market" button free of the player's own ask, or it would
chase itself.

## Step 9. Prime land climbs only when prime rent does

**Found.** The ten best lots of eight towns climb 2.0 times in 20 years after inflation while their rents stand still. The size is real:
over 45 twenty year stretches Manhattan land went from 0.5 to 25 times, middle 3.7
([Barr, Smith and Kulkarni, table A.1](https://sasn.rutgers.edu/sites/default/files/2024-02/Whats%20Mahattan%20Worth%20v3.1%20Oct%202015.pdf),
strong, noisy). The reasons are not: two mistakes at the start of a game explain it in every town.

| Cause (all eight towns) | Where | Size over 20 years |
|---|---|---|
| City Hall opens with a 1.81% property tax when its own budget needs 1.26 to 1.38%, then cuts it for years, half of it swapped for a new wage tax | `citygov.rs:319`, `:399`, `:573-580` | ×1.41 to ×1.78 |
| Half of the opening price is a made up number from the map generator, a quarter to two thirds of what builders would pay. It fades out in five years | `land/mod.rs:594-596`, `apprmonth.rs:121` | ×1.05 to ×1.59 |
| The first land survey runs before ten of month 1's readings exist (rent and empty space by place and quality, running cost, sublets and others) | `creation/mod.rs:251`, `:273`, `surveys_open.rs:79`, `bands.rs:76` | Month 1 jumps to 0.39 to 0.93 of the opening |
| Opening sites are counted one by one as if each were 26,000 sf | `pipeline_open.rs:250`, `:274`, against `citygrowth.rs:43` | 2.8 times too much under construction, so flats stand empty in year 1 |

Not behind it: rents, building cost, nearby sales. Falling yields push it up in some towns and down in others.

Real property tax moves far less: 53 US cities averaged 1.92% in 2009, 2.19% in 2013 and 1.92% in 2019
([Lincoln Institute](https://www.lincolninst.edu/sites/default/files/pubfiles/50-state-property-tax-comparison-for-2019_full.pdf), strong).
The game's cities cut 29 to 45% in the first three years. A local wage tax is almost 5% of local tax in the US
([Tax Foundation](https://taxfoundation.org/research/all/state/local-income-taxes-2023/), strong) and 18 to 35% here.

**Fix.**
1. Drop the made up number (the owner already said yes: "Fix land and contracts").
2. City Hall opens at the rate its own budget needs.
3. After that the property tax closes the budget each year (step 6.1 of `REAL_ECONOMY_PLAN.md`, planned, never built).
4. Opening sites are counted by floor area, as the running months already do.
5. The opening survey reads what month 1 reads.
6. No extra land rule. Dearer prime rent carries into land by itself: 10% more rent is worth 31 to 100% more land on these lots. So the
   prime corner step comes first.

**Tested.** 1, 2 and 4 were played for three years: the ten best lots then hold (×0.97, today ×1.30). 3 and 5 are on paper. With all five
the 20 year rise would be about ×1.4.

**Watch.** The best lots open 1.2 to 1.8 times dearer. Buildings are worth about 6 to 7% more at the start and 7% less later (my sum, flats).

**Pass when:** the opening tax rate is within 0.05 points of what the budget needs; the made up number is gone; month 1 prices are
within 10% of the opening; a town that opened without a wage tax has none at year 20.

**Go ahead.** Owner, 2026-12-22: "Your plan for step 9 sounds fine". Opening and later building values move, so the numbers are shown
before it merges.

## Step 10. Building cost stops jumping

**Built (#1911 and #1914, 2026-12-23).** #1911: plans nobody has signed no longer count as contractors' work, only signed work does. #1914:
the region's crews and their work (fix 1), and the first margin struck on them (fix 3). What is measured below is from before both. See
`CONSTRUCTION_COST_FINDINGS.md`, section 9.

**Found.** Over 20 years cost rises no faster than prices (−1.4 to +1.5% a year by town; real Turner index −0.93 to +1.46%). The
jumps are the fault: the same building costs 11 to 18% more within a year in every town, then slips back. After inflation the
yearly spread is 4.2%, against 2.8% for the real index (1965 to 2025).

**Why.** Four fifths of the swing is contractors' margins.

| Cause | Where | Size |
|---|---|---|
| Contractors price from the small town's own order book, as if no other crews were near | `citygrowth.rs:32-77`, `contractors.rs:73-130`, `tenders.rs:31-45` | The work they price from swings 17% a year; real metros 6.2%. 10% more work lifts cost 0.7 to 1.1%; published 0.17 to 0.26% |
| Plans nobody has signed count in full, and most never start | `econ.rs:357-361`, `citygrowth.rs:53` | Land already counts them at the share that starts (`planRho`), so one question has two answers |
| A new game sets its first margin with 10 crews, not the town's 40 to 102 | `contractors.rs:73`, `econ.rs:1124-1133` | First margins −8 to +41%. It sets the cost base for the whole game |
| Oil and inflation years | `econ.rs:1108-1116` | Real life, leave it |

**Fix, three together, no new number.**
1. Crews, repairs and work under way are counted over the town plus the region floor the game already keeps
   (`eco.floorSf − occupied`), with the region's cycle from the line `export_heads` already uses. The bid becomes one function
   (it sits in two files today).
2. Plans count at `planRho`.
3. No default of 10 crews: the first margin is the expected lowest bid with the town's real crews.

**Tested on paper** (eight towns, 152 years, building held as played): yearly spread 4.2 → 2.6%, years that fall over 2% from 22 to
4, first margins 3 to 10% in seven of eight towns.

**The catch.** At year 20 building is 1 to 25% dearer than today in seven of eight towns (middle +10%), and land falls about 3% for
each 1%. So it lands after the rent steps, and land is judged once. An old save shows the same cost the day it loads.

**Pass when:** yearly spread 2.0 to 3.2%; 10% more work lifts cost under 0.5%; month 1's margin equals the expected lowest bid; each
town still has one 12 month stretch of about +8 to +19% (real: +16.6% in 1974, offices +23.9% in 2022).

Sources: Turner index from [Census tables](https://www.census.gov/construction/c30/pdf/annindex.pdf) and
[Turner](https://turnerconstruction.com/uploads/cost-index-Q1-2026.pdf), strong;
[Gyourko and Saiz](https://realestate.wharton.upenn.edu/wp-content/uploads/2017/03/453.pdf), strong for homes;
[office building prices](https://fred.stlouisfed.org/series/PCU236223236223), strong, 2008 on; what counts as a contractor's
[backlog](https://www.abc.org/Portals/1/CEU/CBI%20Methodology.pdf), strong as a definition.

## Step 11. One real set of books for each company (the owner calls the old ones "phantom books")

**Found.** The town's economy keeps real books for every company: customers, suppliers, wages, tax, bank. The leases never read them.
Each tenant had a second set, worked backwards from its rent, so whatever it was asked for it could afford. In the real books 20 to 40%
of companies lost money every month and hundreds were deep in debt, and none closed for it.

**Fix (built).**
1. The second set is gone. A tenant's sales, wages, cash and debt are its own row in the town's economy.
2. The most it can pay is what a year of its sales leaves after wages, goods, tax and interest.
3. It borrows at its own rate up to its own bank's line. Out of cash at the end of the line, it closes and its bank takes the loss.
4. An older save moves over in its first month.

**Played, first town, year 10.** Profit out of sales:

| | Before | After | US ([BEA](https://www.bea.gov/data/gdp/gdp-industry), by the town's mix) |
|---|---|---|---|
| Offices | 27% | 30% | 31% |
| Shops | 12% | 16% | 17% |
| Sheds | 18% | 18% | 23% |
| Losing money in a month, offices, shops, sheds | 19 to 23%, 38 to 43%, 25 to 29% | 5%, 8%, 8% | |

**Still open.** Which numbers in this table hold in all nine towns.

## Step 12. Fewer dark shops in the first three years

**Found.**
1. The town is grown for twelve years before the game opens. In those years a firm's taxes, running costs and free months were left out of
   its bill. On day one the whole bill arrived, and shops that could never carry it closed in the player's first years.
2. A closed firm was only 80 to 90% replaced. The rest was held back by a trade's usual margin, a made up number.
3. The firms that first fill the town all signed in the same months, so their leases all ended in the same months.
4. A discount store was given 800 feet for each worker. Walmart, Target and Dollar General together report 1,175 million feet for 2.2 million
   workers, which is 530 (2023 annual reports:
   [Walmart](https://www.sec.gov/Archives/edgar/data/104169/000010416924000056/wmt-20240131.htm),
   [Target](https://corporate.target.com/investors/annual/2023-annual-report/10-k-report/10-k-part-i/item-2-properties),
   [Dollar General](https://www.sec.gov/Archives/edgar/data/29534/000155837024003813/dg-20240202x10k.htm)). At 800 it could not pay a shop's rent.

**Fix (built).** One bill, read everywhere and from the first year. As much is founded as closes. The first firms are part way through their
leases. 530 feet for each discount store worker; an older save's stores keep the floor they have.

**Measured.** Eight towns, 20 years, no player. Six month averages.

| | | Opening | Year 1 | Year 2 | Year 3 | Year 5 | Year 10 | Year 20 |
|---|---|---|---|---|---|---|---|---|
| Shops empty | before | 9.1% | 11.5% | 12.8% | 12.0% | 7.5% | 6.5% | 5.8% |
| | after | 8.2% | 8.5% | 9.1% | 8.7% | 6.4% | 6.2% | 5.7% |
| Offices empty | before | 10.4% | 11.4% | 10.3% | 9.4% | 7.6% | 7.5% | 6.6% |
| | after | 7.5% | 9.2% | 10.1% | 10.0% | 9.1% | 7.1% | 6.8% |
| Sheds empty | before | 7.0% | 8.7% | 10.0% | 9.5% | 8.1% | 7.4% | 2.4% |
| | after | 6.8% | 6.5% | 7.4% | 7.6% | 8.6% | 6.7% | 1.9% |
| Shop rent after inflation | before | 1.00 | .97 | 1.03 | 1.02 | 1.03 | 1.07 | 1.15 |
| | after | 1.00 | 1.00 | 1.10 | 1.07 | 1.02 | 1.07 | 1.19 |
| Office rent after inflation | before | 1.00 | .97 | .91 | .83 | .78 | .86 | .84 |
| | after | 1.00 | 1.03 | .98 | .95 | .89 | .89 | .88 |
| Shed rent after inflation | before | 1.00 | .99 | .97 | .88 | .79 | .74 | .76 |
| | after | 1.00 | .98 | .94 | .85 | .77 | .70 | .73 |

- Shops closing for each 100 a year, years 1 to 3: 9.5 before, 7.5 after. The US figure is 7.7
  ([Census, 2023](https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec.csv)).
- Land opens 16% dearer (give or take 9), and is within 3% of before from year 3 on.
- **Not fixed: offices.** They open fuller but reach the same 10% empty by year 2.

**Tried and left out.** Letting a trade take only the floor its usual firm can pay for: it opened every town with no warehouse company at all.
A pull to stay in town at the end of a lease: only 0.9% of office floor was then given up in a year, against 2.3% without it.

**Checks.** The mix test held each trade in one town to 15% of its due. Over 30 new towns main misses that for 49 trades and this for 51, so
the test now allows four in a town and also caps the floor in the wrong trades.
