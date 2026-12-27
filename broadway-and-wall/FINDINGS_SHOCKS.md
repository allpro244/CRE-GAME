# Does the town react to big events as a real one does? (2026-12-25)

Findings only, nothing in the engine was changed. Measured on commit `b2f7e2c`, all of it.

**Verdict:** rents, empty space and prices answer new buildings, dear money and lost tenants in the right direction, and mostly in the right order. Three things are missing. **A recession hardly leaves the job market**: it takes a little off flats' rents, and nothing off prices, loans or sales. **Trouble never turns into sales.** And **new people get almost no new homes**.

## The faults, worst first

"Town 6" is seed 6. The command is `hit <seed> <event>`, set up under "Run one yourself". Figures are against the same town left alone. "yr 2" is the average of the second year after the event.

| # | Fault | Mark | One town that shows it | All ten small towns, and Great City | Fixed in |
|---|---|---|---|---|---|
| 1 | A recession raises unemployment and little else. Prices, sales, new loans, late loans and bankruptcies do not answer | **No reaction** | `hit 6 demand-recession`: unemployment +3.5 points in yr 2, flats' values -0.6%, late loans +0.1 points | Unemployment +3.1 points in yr 2 (10 of 10). None of that list is outside chance in yrs 1 to 3. What does answer: flats' rent -3.8% in yr 3, shops 1.3 points emptier, fewer sheds started. Great City the same, except shops' values, -4.8% in yr 2 | #2041, in part: see below |
| 2 | Forced sales fall when loans dry up or rates jump, while the owners in trouble pile up on the market unsold | **Wrong way** | `hit 10 capital-credit-crunch`: 17 fewer forced sales in yr 1, distressed listings +31, +62, +88% | Forced sales in the first 3 years: 245 in a crunch, 196 with rates up, 326 left alone. Great City yr 1: 27 and 15 fewer a city | #2053 |
| 3 | Sales hardly fall in a credit crunch, and fall too little when rates jump | **Too weak** | `hit 10 capital-credit-crunch`: sales -20, +26, -3% in yrs 1, 2, 3, with new loans down 35 to 53% | Crunch -3, -10, +3% (chance). Rates up -20, -25%. Real: -51% in 2023, -72% by value in 2008 | Rates: #2041, #2088. Credit: still open, see below |
| 4 | When many people arrive, almost no flats are built for them | **Too weak** | `hit 2 demand-arrivals-30`: people +27% in yr 3, flats +0.2% after ten years | People +28% in yr 3, flats +0.7% after ten years. Great City +30% and +1.0% | #2047, in part |
| 5 | Rates held low: buyers' yields keep falling after the ten-year rate has turned and gone far above, so prices run away | **Wrong way** | `hit 1 capital-rates-down300`: in yrs 8 to 10 the ten-year is 13.4 points higher, the office cap rate 8.8 lower | Yrs 8 to 10: ten-year +4.9 points, cap rates -3.8 to -6.2 (10 of 10), land 18 times. Great City +9.0, -2.3 to -4.0, land 10 times | #2060, in part |
| 6 | Apartment rents do not follow inflation | **No reaction** | `hit 1 capital-rates-down300`: prices +116%, flats' rent -10% in yrs 8 to 10 | Prices +58%, flats' rent +6%, offices, shops and sheds +40 to +53%. Great City +82% and +13% | #2047 |
| 7 | Apartment rents rise in a slump | **Wrong way** | `hit 7 capital-rates-up300`: unemployment +12 points and flats' rent +17% in yrs 4 and 5 | Yrs 8 to 10: unemployment +13 points, consumer prices -8%, flats' rent +12%. Great City +14 points, +7% | #2047 |
| 8 | Dear money costs far too many jobs | **Too strong** | `hit 7 capital-rates-up300`: unemployment +8.3 points in yr 3 | Nation +8.9 points in yr 3. Lifted after 2 years it still reaches +8.3, then is gone by yr 6. Real: about 1.5 to 5 points for a 3 point rise | #2083, in part |
| 9 | Work comes back within months after a big employer leaves, and no other jobs go with it | **Too fast** | `hit 2 demand-employers-3pct`: jobs -1.4% in yr 1, -0.2% in yr 2 | 3% of jobs leave. Jobs -2.6% at month 2, -1.1% at month 9, -0.8% in yr 2. Real: the loss is still growing 4 years on. Great City back in a year | #2083, small towns only |
| 10 | Newcomers stay out of work for years | **Too strong** | `hit 2 demand-arrivals-30`: unemployment +9.4 points in yr 2, +4.3 in yrs 8 to 10 | +9.1 points in yr 2, +4.4 in yrs 4 and 5. Real: no rise from a 7% jump in workers in Miami | #2047 |
| 11 | Foreign money hardly reaches a Great City | **Too weak** | `HORIZON_M=120 node tools/shocks.mjs --size giant --seeds 3 --only capital-foreign-wave --out /tmp/gc`: no fund arrives in 3 years | Funds that came in 3 years: 4, 1 and 0. Small towns got theirs, and prices rose | |
| 12 | Dearer building lowers what standing buildings are worth | **Wrong way** | `hit 1 cost-construction-up40`: offices -4.9, -17.9, -16.6% in yrs 1, 2, 3 | Offices -7, -11, -12%, flats -5.5, -5.7%. Great City offices -7%, flats -5% and back by yr 4 | #2060, in part: offices still lose |
| 13 | A glut of offices empties the buildings first and lowers rents last | **Too slow** | `hit 6 supply-office-up25`: rent -5% in yr 2 with 10 points more empty, -31% in yrs 6 and 7 with the glut gone | Vacancy +13 points in yr 1, +0.1 in yrs 6 and 7. Rent -5 in yr 2, -19% in yrs 6 and 7. Great City the same (-31%) | |
| 14 | A glut of flats fills up too soon | **Too fast** | `hit 7 supply-multifamily-up25`: +14.8 points empty in yr 1, +6.1 in yr 2, none in yr 3 | +16, +6.9, +0.3 points, with 1% more people. Great City +17, +11, +4 | Not a fault, see below |
| 15 | Your own buildings' values move once a year, in January, when the street's have already moved | **Too slow, player only** | `hit 2 capital-rates-up300-believed --player`: your flats -4% in yr 1, the street's -19% | 4 towns, two buildings of each class. Six months after rates jump: yours 0%, the street's -15%. The same size by yrs 2 to 3 | |

What the player meets most: 1, 2 and 3. A bad year is only a headline, and a buyer who saved up for one finds little to buy.

## Downturns: what was wrong and what changed (faults 1, 2, 3, 5 and 12)

All five were still there when run again on `f8a9c30`. "Before" is the run just before each fault's own fix. Figures are ten small towns against the same towns left alone, "after" with all three changes in (`d30e8ee`).

| Fault | Before | After |
|---|---|---|
| 1. Values in a recession, yr 2: offices, shops, sheds, flats | +4, -2, -5, -1% | -4, -12, -9, -9%, back by yr 4 |
| 1. Buildings sold in a recession, yr 1 | No change | -10% (7 of 10) |
| 2. Forced sales a year in a credit crunch, yrs 3 and 4, against the town left alone | 10.3 for 9.4, 16.2 for 9.4 | 14.0 for 9.3, 19.0 for 7.7 (up in 9) |
| 2. The same with rates up | 5.5 for 9.4, 11.7 for 9.4 | 15.4 for 9.3, 14.3 for 7.7 (up in 7) |
| 2. The same with a crunch and a recession at once (`crash-2008`) | Not run | 19.5 for 9.3, 24.7 for 7.7 (up in 9 and 8) |
| 3. Buildings sold with rates up, yrs 1, 2, 3 | -20, -25% in yrs 1 and 2 | -35, -38, -29%. Real: -51% in 2023 |
| 3. Buildings sold in a credit crunch, yrs 1, 2, 3 | -3, -10, +3% | -16% (8 of 10), then -1, +12%: chance |
| 3. The same with `crash-2008` | Not run | -15% (9 of 10), -2, +28% |
| 5. Yields with rates held low, yr 3 | 2.4 to 3.6 points down | 2.0 to 3.2 down |
| 5. The same in yr 10, the ten-year up from 4.5 to 12.2% | 1.8 to 2.4% and flat | 2.9 to 4.4%, flats' and sheds' rising again |
| 5. Land by yr 10 | 45 times | 31 times |
| 12. Dearer building, yrs 3 and 10: shops, sheds, flats | -2, 0, -4%, then +8, +1, +1% | -1, +1, -2%, then +5, +8, +3% |
| 12. The same: offices | -11, -12% | -14, -12% |

**What changed, each with its source in the code:**

- **Buyers ask more for risk when company bonds do** (`tick_risk_ask`, #2041), and what everyone expects of rents follows the town's jobs (`jobs_outlook`). Lenders lend on the value they expect to last (`value_kept`).
- **A lender, or an owner in default, asks what a buyer in town would bid and can pay** (`come_down`, #2053), called again each month. Its floor was a share of the appraisal, which in a bad year nobody paid.
- **Buyers expect rents to fall back once building pays more than it usually does here** (`room_to_build`, #2060). They only stopped counting on a rise, while the best site paid five times over.

**A player who borrowed all it could, and one who bought for cash and waited** (eight towns, $10M each, two years to buy and then the event, average net worth in year 8):

| | Left alone | Crunch and recession at once | Rates up 3 points |
|---|---|---|---|
| Borrowed all it could | $11.3M | $11.8M, but $5.2M against $8.6M two years in (lower in 8 of 8) | Owes more than it owns in 6 of 8 |
| Paid cash and waited | $19.8M | $22.4M (ahead in 4 of 8), 9 buildings bought at a fifth under their appraisal | $12.6M, solvent in all 8 |

**Still wrong, and why:**

- **Sales fall for one year in a credit crunch and then come back** (fault 3), also when a recession comes with it (`crash-2008`). In 2008 they fell 72% by value. Buyers who need a loan do step back. Pension accounts, core funds, listed trusts and foreign money buy as much as before. The money behind them reads yields over the ten-year, which widens in a crash, so it is drawn in when in life it fled. Three fixes were built and measured: shares that fall when bonds ask more, new money weighed against the price of risk, and clients who stop adding once property is over its share. All point the right way and none moves sales, since the firms hold enough cash already. An owner's own loan priced at its ten-year average was tried too, with no effect.
- **A recession still hardly moves new loans, late loans or bankruptcies** (fault 1).
- **With rates up, foreclosed lots pile up.** No builder wants them at any price while money is that dear. Buildings sell within months.
- **Offices lose value when building gets dearer** (fault 12): their refits, repairs and insurance really do cost more.
- **Buyers count on today's inflation for good** (fault 5). Counting only on the part the bond market expects to last damps a boom further, but it took 34% off Great City land in a normal market, so it is not in.

**What moved in a town with no event.** Forced sales +24% in small towns and +55% in Great City with #2053, because buildings that stood unsold now sell. A fifth of sales are forced, which was too many before. New building -17 and -22% with it. Shops' yields up 0.2 to 0.4 points with #2060.

## Jobs: what was wrong and what changed (faults 8 and 9)

Both were run again on main with #2067 in it (`0d8fa5e`). Fault 9 had got worse: with people coming and going again, every job was back by the third year. Figures are ten small towns against the same towns left alone.

| Fault | Before | After | Real |
|---|---|---|---|
| 8. The nation's unemployment, rates up 3 points for two years, yrs 1, 2, 3 | +1.1, +5.0, +8.3 points | +0.6, +3.0, +5.3 | 1.2 to 4.8 at the worst (4) |
| 8. The town's | +0.2, +3.3, +7.6 | +0.2, +1.7, +4.9 | The same |
| 8. The same rise held for ten years, yr 3, yrs 4 and 5 | +7.8, +12 | +5.1, +8.9 | Never tried in life |
| 9. Jobs after employers with 3% of them leave, yrs 1, 2, 3 | -1.2, -0.4, +0.1% | -1.5, -1.1, -1.1% | Still falling in yr 4 (11) |
| 9. The same, yrs 4 and 5, 6 and 7 | +0.2, +0.4% | -1.0, -0.7% | |
| 9. People, yrs 4 and 5 | +0.3%, chance | -0.7% | Some leave |

**Great City, three maps:** the two year rise adds 5.2 points to the nation's unemployment in yr 3, was 8.5, and 4.4 to the town's, was 7.9 (3 of 3 both). A lost employer's jobs still come back there: -1.0, -0.2 and -0.5% in yrs 1 to 3, was -0.9, -0.2 and -0.2%, inside chance. Its trades have more firms left to bid.

**Three causes**, the first two measured in sixty nations run alone:

- **Lenders' caution was counted three times in what firms invest** (`spend_nation`). A slump widens the spread on a loan, slows what is lent, and was then taken off the capital firms want once more. Investment fell 29% in two years, against 9% in the Federal Reserve's model. With this and the next, 11%. Alone it takes the nation's worst from 8.5 to 5.2 points.
- **Trade answered the dollar the month it moved** (`spend_nation`). It now takes the years it takes in life: exports 2.9, 5.7 and 7.1% lower after one, two and three years of a dollar 10% dearer (Gruber, McCallum and Vigfusson 2016). With both, output is 2.1 and 5.0% lower after one and two years. The Federal Reserve's own model gives 1.8 and 5.1% for the same three points (Reifschneider, Tetlow and Williams 1999, table 3).
- **A trade won the same orders however few of its firms were left** (`tender_orders`). Those that stayed won a closed employer's customers back within a year. Its share of the bidders now goes with it, and new ones come as founders do.

**Still wrong, and why:**

- **The nation loses too many jobs for each point of output.** 0.8 points of unemployment for one of output, where the Federal Reserve's model has 0.4 (`OKUN`). Put right alone, no nation of the sixty saw unemployment rise 1.5 points in a year any more, because the shocks that start a slump are too small as well. The two have to change together.
- **The first jobs back are too quick.** A trade advertises for every worker its floor holds, ordered or not. In one town the restaurants had orders for 3,170, employed 3,119 and looked for 990 more, and whoever is let go falls into those. Making a trade advertise only what its orders need was built and measured. Open jobs went from 6.5 to 5.1% (3.1% in life), but towns left alone ended with 5% fewer jobs (9 of 10), and it did little for a lost employer, so it is not in.

**What moved in a town with no event** (twenty small towns over ten years): unemployment 6.1 to 5.9% (down in 14), more money lent (+4.5%, up in 17), late loans up in 15 of the 20 but hardly on average (0.24 to 0.25%). Inside chance: buildings sold +9% (up in 14), jobs +0.2%, people +0.4%, bankruptcies 11.4 to 10.2 a town, building +15% (up in 13), forced sales +0.2%, prices paid -0.3%. In a credit crunch 0.4 banks a town fail in yrs 2 and 3, was 0.1: could be chance.

**Sources read:** [Reifschneider, Tetlow and Williams](https://www.federalreserve.gov/pubs/bulletin/1999/0199lead.pdf), [Gruber, McCallum and Vigfusson](https://www.federalreserve.gov/econresdata/notes/ifdp-notes/2016/the-dollar-in-the-us-international-transactions-model-20160208.html), [Bassett, Chosak, Driscoll and Zakrajsek](https://www.federalreserve.gov/pubs/feds/2012/201224/201224pap.pdf).

## Sales and loans in bad years: what changed and what did not (faults 1b, 2b and 3b)

Run again on main with the jobs fix in it (`c24c99b77`). Buildings sold, ten small towns against the same towns left alone, yrs 1 and 2:

| Event | Before | After | Real |
|---|---|---|---|
| Rates up 3 points for two years | -19, -43% | -33, -51% (10 of 10) | -51% in 2023 |
| A crunch and a recession at once | +3, +5% | -9, -22% (7 of 10: could be chance) | -72% by value in 2008 |
| A credit crunch | +7, 0% | +1, -21% (7 of 10 in yr 2: could be chance) | |
| A recession | -2, +5% | -14 (8 of 10), -21% (6 of 10) | |
| New loans in a recession | -4, -4% | -5, -6% (9 of 10 in yr 2) | |
| Late loans and bankruptcies in a recession | None outside chance | None outside chance | |
| Forced sales a year in a crunch, against the town left alone | +3.2, +0.2, +4.6 in yrs 1 to 3 | +2.8, -0.7, +2.4 | Rise |

The same rules were measured on two earlier bases (`0d8fa5e` with the jobs fix). There a crunch took 2, 7 and 17% off sales in yrs 1 to 3, and a crunch with a recession 12 and 12%.

**Great City, three maps, yrs 1 and 2:** rates up take 33 and 59% off sales, was 29 and 31%. A recession takes 24 and 19%, was 29% and then 9% more, and 10 and 13% off new loans, was 9 and 2% (3 of 3 each). A crunch takes 12% off sales in its first year (3 of 3) and nothing after, was 5% (2 of 3).

**Why sales did not fall** (eight towns followed deal by deal through a crunch, 1,439 sales and 1,488 without and with it). Buyers with cash bought as many buildings as ever, whoever was selling. Owners who chose to sell went on selling, at whatever price buyers had come down to, and private owners whose loans were coming due sold three times as often.

**Two causes, now changed:**

- **Owners took today's price the month it changed.** They now go by the market of the past year, with the inflation they expect on top, up as well as down (`owners_late`). In New York and Phoenix what buyers would pay fell a year before what owners would take (Van Dijk, Geltner and Van de Minne, DNB working paper 583). Early in 2009 buyers' prices were 28% down on the year, and owners' rose 1% in the quarter (MIT, May 2009). With it a crunch takes the sales firms choose to make from 740 to 443 in eight towns.
- **Owners never counted on their own lender.** A loan that comes due where no new lender will lend enough is extended on the day, if the building covers its interest. A year ahead the owner did not know it, and sold (`counts_on_time`).

**Still wrong, and why:**

- **A credit crunch alone still hardly stops sales** (3b). Only 32% of the price of a building is borrowed in a normal year here, so buyers lose little when lenders shut. It takes 5 to 10% off prices, and a gap that small stops few sales. Waiting for lower prices would not stop buyers either: a building earns more than cash does, so it pays to wait only for a fall of over 3% or so.
- **Late loans and bankruptcies do not answer a recession** (1b). Owners hardly earn less: rents fall 4% at most and 1 point more stands empty, while the policy rate falls 3.7 points and their floating loans with it. The jobs are back in the third year. More late loans have to come from tenants who shrink and fail, not from the loans.
- **Foreclosed lots still pile up while rates are high** (2b). Two cures were built and neither moved it, so neither is in. (1) Whoever buys lots to wait expects building to pay again, as those who buy buildings do. It put the lots' worth up, and nobody bought. (2) A builder with no scheme that pays holds a lot beside one of its own. With rates held high the lots pile up as before. They already ask $1,000 to $20,000. Builders have $20M and more in hand and buy land only to build now, and the one land fund in a town has about $50,000. In life those lots go to house builders and to buyers of land from outside, and a town here has neither.

**What moved in a town with no event** (twenty small towns over ten years): money lent +4.6% (up in 15). Inside chance: buildings sold +5%, prices paid +1%, forced sales +2%, late loans 0.39 to 0.32%, bankruptcies 8.5 to 9.0 a town, unemployment, jobs, people and building. Firms' late loans 0.25 to 0.24% and buildings started 7.9 to 8.0 a year (ten of the towns).

In Great City left alone, six maps over ten years: forced sales 29 to 33 a year (up in 4 of 6, a split chance gives 1 time in 8), building under way -12% (down in 4, 1 time in 5), buildings started 39 to 40 a year, sales +7% (up in 5), firms' late loans 0.62 to 0.64%. Bankruptcies are the same, 30 a town in ten years. Three maps over five years had shown 21 to 26 bankruptcies and 23% less building: both were luck.

**Sources read:** [Van Dijk, Geltner and Van de Minne](https://www.dnb.nl/media/mfdcuyr2/working-paper-no-583_tcm47-371999.pdf), MIT Center for Real Estate in [May](https://news.mit.edu/2009/tbi-0512.html) and [August 2009](https://news.mit.edu/2009/tbi-0803.html), the bank regulators on [workouts, October 2009](https://www.federalreserve.gov/newsevents/pressreleases/bcreg20091030a.htm).

## Tenants in bad years: where the chain breaks (fault 1b)

Measured on main of 2026-12-26 (`7428a9b48`): twenty small towns, three runs each, against the same towns left alone, five years. "Chance" is how far two runs of one untouched town, $1,000 apart, stand from each other.

**Verdict:** a recession does reach tenants. It is lost between their staff and their floor, in offices most of all. What comes after that is nearer to life than it looked: in the recession of 2001 late loans in the US went from 1.5 to 1.8% (13).

| Link | Recession here (unemployment +3.0 points) | Rates up (unemployment +5.1 points) | In life | Mark |
|---|---|---|---|---|
| Staff: offices, shops, sheds, worst year | -2.1, -3.8, -5.4% | -4.0, -5.2, -8.6% | 2007 to 2010, unemployment +5 points: -6.7, -5.9, -14.9% (14) | Right order, a little weak |
| Companies that close in a year: offices, shops, sheds, worst year | +0.4, +0.6, +0.2 points on 3.3, 3.3, 2.8% | +1.0, +0.7, +0.4 | Workplaces, 2007 to 2009: +1.5, +0.1, +1.3 points on 11.7, 10.4, 9.6% (14). Closings hardly rise. Those that stay cut jobs and fewer open | Right |
| Space let: offices, shops, sheds, worst year | **-0.7** (chance 1.2), -1.7, -1.3% | -1.5, -2.8, -3.6% | Offices emptied by about half as much as they lost jobs | **Broken in offices** |
| Empty space: offices, shops, sheds, flats, worst year | **+0.8** (chance 1.0), +1.6, +1.3, +0.9 points | +1.3, +1.9, +2.0, 0 | 2007 to 2010: offices 12.5 to 17.6% (6), shops 8.9 to 10.6% in 2009 alone (15). Sheds 10.8% at the worst (16), flats 8.0% (17) | Offices weak, the rest fair |
| Asking rents: offices, shops, sheds, flats, worst year | **-0.9**, -3.5, -1.3, -3.2% | -1.8, -4.0, -5.0, 0% | Offices -6% in 2 years (6), sheds -9% in 2009 (16), flats -2.3% in 2009 (17) | Follow empty space |
| Free months in a new office lease | +0.5 on 4.3 | +0.8 | 9.7 to 12.5 in 2020 (18) | Weak |
| Office tenants that stay at a lease's end | No change outside chance | None | | |
| Owners' income: private owners, firms, worst year | -4.5, -3.9% | +0.4 to +4% | Leases run on, so a fall in rents takes years to arrive | Right |
| Loans late | +0.06 points on 0.36% (chance 0.10) | +0.2 | 2001: 1.5 to 1.8%. 2006 to 2010: 1.0 to 8.8% (13) | Right for 2001 |
| Property firms that fail a year | +0.3 a town on 0.3 | +0.8 | | |

**A credit crunch on its own** does nothing to tenants (inside chance), takes 10% off private owners' income by year 5 as buildings change hands, and adds 0.7 points of late loans to private owners in year 3 and 2 to 3 forced sales a town a year. **With a recession on top** (`slump`) tenants do as in the recession alone and forced sales rise by 3.4 a town in year 1.

**A big employer leaves** (3% of jobs): offices 6.4 points emptier in year 1 and 3.8 in year 3, office rents -5, -8 and -7%, private owners' income -8% and buildings that do not cover their loans +3.3 points. The chain works when space is handed back at once. Houston lost one job in eight between 1982 and 1987 and saw over 20 to 30% of its offices empty (19).

**Why a recession does not become late loans here, and why that is mostly right.** Of the loans on US banks' books in March 2010, 16.8% of those for construction were 90 days late, 4.2% of those on standing commercial buildings and 4.6% of those on flats, from 1.0, 0.6 and 0.6% three years before (20). That wave came from half built schemes, prices down 43% and loans of three quarters of the price that came due. Here a third of a price is borrowed and rents cover payments 2.2 times. So the way to more late loans is what buyers borrow (3b) and builders' loans, not tenants.

### Where it breaks: staff to floor, in offices

- **A queue takes what a bad year frees.** Office companies looking for space want 27% of all the let floor, and in the towns looked into 5 to 25% of it is wanted by new companies with no space at all, most of it by those that want 10,000 feet or more. The town founds others for their work after six months (`stuck`, `streetmonth.rs`) and they go on waiting up to fifteen, so the same work is asked for twice. When jobs go, the queue gets shorter (by 6 points of the let floor in year 2) and the let floor stays.
- **Space a tenant does not need goes nowhere.** An office company that shrinks keeps all its floor until the lease ends. The spare space is counted (`Econ.sublet`, 9% of the let offices) and nobody can rent it. Only your own tenants can ask to hand space back.
- Shops and sheds do not have the queue, and answer.

### Four cures tried

Ten small towns, 15 years, main and each trial twice. The code is commit `d6cd54c` on `claude/tenants-in-recessions`.

| Trial | Calm towns | Recession | In |
|---|---|---|---|
| Sheds' good and bad years last as offices' do (5% fade a year, 17% before), and staff follow them in full | Sheds of 20 to 99 people that stay cut 9.0% of their jobs a year, was 6.3% (life 8.2%, (14)). Rents, empty space and loans inside chance | No different | **Yes** |
| The same for shops | They cut 7.0%, was 4.8% (life 8.7%), but stay in 68% of their space at a lease's end, was 73% (life about 90%), and ask 4% more | No different | No |
| Offices let on what they do not need, asking what earns them most over the months left | Tenants stay in 61% of their space at a lease's end, was 55% (life 63 to 70%). 3.3% of the let floor on offer. With two to five years left it asks 10 to 25% under direct space (life 11 to 27%, (21)). **Rents -5%** | Inside chance | No |
| The same in sheds | Sheds 7.4% empty, was 6.1% (life 5.9%), rents -4% | Inside chance | No |
| A new company that has searched its months and found no room goes elsewhere | Offices 9.2% empty, was 8.5% (life 12.6%), and fewer fail. **Rents -7%** | Office rents -1 to -3% in years 2 to 5, where they had not moved | No |
| ... and its work stays elsewhere until its trade's companies turn over | Offices 10.6% empty. **Office rents -18%, shops' -12%** | Offices let -1.1% and 1.0 points emptier in year 3 | No |

**Why the offices are too full in small towns** (goal: 12.6% empty in life). They open at 7% empty, which is the owner's hold. After that the queue fills every block that falls empty. Each cure that empties them lowers rents as well: five years after the opening, office rents already stand at 0.90 of it and at 0.87 after fifteen, and in life they end twenty years at 0.79 to 1.02, 0.93 in the middle (`TENANT_PLAN.md`). So no cure of the queue can go in without the opening's empty space or rents changing with it.

**Still wrong:**

- **A recession reaches landlords no harder than it did.** None of the cures that could change that passed in calm towns.
- **A recession still hardly empties offices,** for the two reasons above. Letting spare space on and ending the double count are ready and are right in themselves. They wait for the opening.
- **The nation's recession is short.** Unemployment is back in year 3 and 2 points under in year 4. In life it was still 3 points up five years after 2007. A longer one (rates up) empties twice as much.
- **Shop sales end 5 to 7% lower in years 4 and 5 of a recession** when jobs are back. Not traced.
- **New companies keep coming.** In 2010 openings added 5.3% to office jobs, from 6.5% in 2007, and 4.9 from 7.1% to shops' (14).

**Run it yourself:** `node tools/bad-years.mjs` (its head says how); `test/bad-years.rs` reads every link each month.

### The one cure that went in, over every town

Main with #2090, with and without the cure: twenty small towns and six Great City maps, three runs each. "Chance" is main against itself, $1,000 apart. All 26 maps open byte for byte as they did.

| Calm towns, 15 years | Small towns | Chance | Great City | Chance | In life |
|---|---|---|---|---|---|
| **Sheds empty** | 5.8 to **6.2%** | 0.2 | 7.3 to 7.7% | 0.1 | 5.9% |
| **Shed asking rents** | +0.9% | 0.7% | **+1.7%** | 0.3% | |
| Jobs cut a year by shed companies of 20 to 99 people that stay | 6.2 to 9.0% | 0.1 | 5.6 to 8.3% | 0.0 | 8.2% (14) |
| Jobs they add | 4.5 to 6.6% | 0.1 | 4.9 to 7.4% | 0.0 | |
| Shed space whose tenant leaves town or closes, a year | 5.7 to 6.8% | 0.2 | 7.1 to 8.1% | 0.1 | |
| Shed tenants that stay at a lease's end | 59 to 58% | 0.6 | 48 to 46% | 0.4 | 63 to 70% |
| Shed companies that fail a year | 2.8 to 2.8% | 0.1 | 2.4 to 2.4% | 0.0 | |
| Asking rents of offices, shops, flats | +0.9, 0.0, +0.2% | 0.8, 1.0, 0.4% | +0.5, -0.4, +0.4% | 0.3, 0.4, 0.4% | |
| Loans late | 0.37 to 0.43% | 0.03, luck 35% | 0.33 to 0.31% | 0.02 | |
| Forced sales a year, a town | 3.1 to 3.4 | 0.2, luck 24% | 5.5 to 4.7 | 0.3, luck 34% | |

**What it costs:** sheds in small towns were 0.1 points too full against life and are now 0.3 too empty, and their tenants renew a little less often. Late in a long game small towns ran out of sheds (2.4% empty after year 20, `FINDINGS_REAL_FIGURES.md`), so it pushes the right way there.

**Checked again** on main with #2094, #2096 and #2100: the same twenty towns, then twenty that neither version had played. Shed space empty +0.5 and +0.4 points, shed rents +0.8 and +1.1%, all other rents inside chance both times. In the first twenty, offices were 0.6 points fuller and 3.1% of office companies failed a year instead of 3.9% (luck 5 and 1%). In the fresh twenty both were gone: 9.0 to 9.1% empty, 3.6 to 3.7% failed. So that was chance. Great City: shed rents +2.3%, sheds empty 7.3 to 7.4%, all else inside chance.

**What it does for a recession: nothing that can be told from chance.** Worst year, small towns, main and then with the cure: shed staff -5.4 and -5.3%, sheds empty +1.1 and +1.0 points, shed rents -1.5 and -1.2%. The same holds for rates up, a credit crunch, a big employer leaving and a slump, and in Great City. It went in because it is nearer to life in calm years.

**Sources read:** 13. [Fed, late commercial property loans](https://fred.stlouisfed.org/series/DRCRELEXFACBS). 14. [Census, Business Dynamics Statistics 2023](https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec.csv), sectors 51 to 55, 44 to 45 with 72, and 31 to 33 with 42 and 48 to 49; jobs are the sum of three years' net change; by size, [here](https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_iez.csv). 15. [Reis on strip malls](https://calculatedriskblog.com/2010/01/reis-strip-mall-vacancy-rate-hits-106.html) [S]. 16. [Colliers](https://www.supplychainbrain.com/articles/10083-us-industrial-markets-reflect-much-anticipated-recovery) and [ProLogis](https://ttnews.com/articles/prologis-warehouse-report-shows-declines-activity) on sheds [S]. 17. [Reis on flats](https://www.calculatedriskblog.com/2010/01/apartment-vacancy-rate-highest-on.html) [S]. 18. [CBRE on free rent](https://www.globest.com/2021/04/14/office-landlords-now-offering-more-than-a-year-of-free-rent) [S]. 19. Houston: [Chronicle](https://pressreader.com/usa/houston-chronicle/20160831/281517930552913), [Urban Land](https://urbanland.uli.org/economy-markets-trends/falling-oil-prices-temper-houstons-economic-surge) [S]. 20. [FDIC, first quarter 2010](https://www.fdic.gov/analysis/quarterly-banking-profile/qbp/2010mar/qbp.pdf) and [2007](https://www.fdic.gov/analysis/quarterly-banking-profile/qbp/2007mar/qbp.pdf). 21. [Colliers on sublets](https://knowledge-leader.colliers.com/?p=12152), [CBRE](https://www.wealthmanagement.com/office/good-news-office-landlords-sublet-flood-wane) [S]. No figures were found for shops, sheds and flats in Houston's bust, or for shops and flats in 2020.

## Newcomers and flats: what was wrong and what changed (faults 4, 6, 7, 10 and 14)

All five were still there when run again on `cfea265`. The table is ten small towns on main with #2043 in it (`40b1f0ed6`), without the fixes and with them. Figures are against the same town left alone.

| Fault | Before | After |
|---|---|---|
| 10. Unemployment after 30% more people, yr 2, yrs 4 and 5, yrs 8 to 10 | +9.1, +5.5, +2.4 points | +7.6, +0.7, -0.1 points |
| 4. Households in a home of their own ten years on | +7% for 12% more households | +12% for 18% more |
| 4. Homes owned, homes to let across the water | +7, +10% | +15, +11% |
| 4. Flats in town ten years on | 0.0% | +0.6% (6 of 10: chance) |
| 4. Flats' rents in yrs 4 and 5 | +17% | +22% |
| 6. Flats' rents with rates held low, yrs 8 to 10 | +3%, prices +54% | +28%, prices +58%, offices +43% |
| 7. Flats' rents in a slump, yrs 8 to 10 | +11% (6 of 10: chance) | -12% (10 of 10) |
| 14. Flats empty after 25% more of them, yrs 1, 2, 3 (on `cfea265`) | +16, +7.8, +1.0 points | +17, +11, +1.0 points |

**Great City, three maps, all three the same way:** unemployment after the arrivals +6.0 points before and +0.4 now in yrs 4 and 5, flats' rents in a slump +7.5 and -11% in yrs 8 to 10, with rates held low +9.4% (prices +78%) and +51% (prices +90%).

**Five causes, each measured alone:**

- **A. A home went to whoever came first in the register** (`tick_mainland`). Homes across the water are let anew every month. The rent was read off what everybody offered, and the homes were then handed out in the register's order, so newcomers, last in it, lived with others for years on good pay. They now go to who offers most. In the town followed, 5,300 households lived with others eight years on and 4,200 do now, and more of the newcomers buy.
- **B. The town won the nation's orders by the size it opened at** (`tick_exports`). A town a quarter larger lost the orders its new firms had won. They now go with its workers, since firms per worker stay the same over time (Karahan, Pugsley and Sahin 2019, equation 1). Alone it takes the rise in unemployment in yrs 4 and 5 from 4.7 to 0.3 points.
- **C. Slack was counted twice in pay** (`pay_slack`). The wage curve (pay 10% lower where unemployment is twice as high, Blanchflower and Oswald) is the whole effect as measured, and the openings for each person out of work were added on top. The town's pay froze for eight years. This also closes most of the gap between small towns' unemployment and the nation's.
- **D. Flats were weighed against the newest homes across the water alone** (`main_like`). Where nobody builds, those grow few and go to the richest, so their rent rose 45% in a slump while every other home's stood still. They are now weighed against the same homes from month to month. Alone it turns flats' rents in a slump from +5 to -7%.
- **E. Landlords' asks had no inflation in them** (`read_flats`). They moved only by how long flats stood empty, at most 0.9% a month however long the queue. The going rent now keeps up with prices, and the wait moves it from there. Alone it takes flats' rents with rates held low from +1 to +18%. Fault 6 was not the town's pay: pay kept up.

**What real towns do too.** People squeeze in first. Two years into the wave over a quarter of the region's households live with others in the town followed (9% before it), because newcomers arrive without work and homes take 18 months to build. Flats' rents still lag prices when rates are held low, because cheap money builds a third more homes across the water.

**Fault 4 is fixed for the region and not for the town.** People get homes, nearly all of them owned or across the water. Two earlier runs had flats in town up 4%, and this one has 0.6%, so the fixes do nothing there that can be told from chance. What holds flats back is builders' money. In two towns followed, nine in ten reviews of a lot whose flats pay ended "short of money": a builder with $100,000 to $200,000 in hand and a lot worth $400,000 to $900,000, needing $700,000 or more. Two trials did not help and are not in: counting the lot as the builder's own money in a partnership, and putting a lot its owner cannot build on up for sale.

**Fault 14 is not a fault.** The town on the map has about 8% of the region's homes, so a quarter more flats there is 2% more homes in the region. Austin's wave was a whole metro. In life 67% of the people in new buildings come from the same metro, and most of the moves it sets off are over in three years (Mast 2023). They fill at rents 21 to 28% lower, and rents stay lower, which is the answer to expect.

**The day a game opens is unchanged**, in 20 small towns and a Great City: rents, empty space, sale yields and unemployment. Two of the fixes (A and E) moved flats' opening rents by up to 12% in one town, 3% on average for E, so nothing in the two years a town lives before its game changes. A's old order is therefore still used in those two years.

**What else moved in a town with no event** (ten small towns over 15 years, three Great City maps over ten):

- Unemployment falls by 1.6 to 2.0 points, and by 1.3 to 1.4 in Great City.
- 3 to 4% fewer people, because pay no longer carries a premium for openings. Consumer prices 2 to 5% lower. (Over 50 years this stopped small towns growing. The premium had been hiding that movers left and did not arrive: fixed, see "How fast towns grow" in `FINDINGS_REAL_FIGURES.md`.)
- Flats' rents 4% lower over the first five years (9 of 10), 6% in Great City (3 of 3), and no different after that.
- In Great City 8 to 13 more bankruptcies and 13 to 15% fewer sales (3 of 3). The same comparison on `cfea265` had fewer bankruptcies and more sales, also in all three, so it is chance or it comes with what landed since. Three maps cannot say.
- Vacancies, prices, late loans, bankruptcies and building in small towns: inside chance.

**Fault 9 is no better.** Jobs still come back within a year or two after a big employer leaves (-0.7% in yr 2, was -1.5%, inside chance).

**Found on the way and fixed:** a fund winding down put a lot up for sale that it had already signed away to a builder (`firmwinddown.rs`).

**Sources read:** [Karahan, Pugsley and Sahin](https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr888.pdf), [Blanchflower and Oswald](https://warwick.ac.uk/fac/soc/economics/staff/ajoswald/download/newpalgravewcfeb06.pdf), [Gallin, Loewenstein, Montag and Verbrugge](https://www.clevelandfed.org/-/media/project/clevelandfedtenant/clevelandfedsite/events/inflation-dynamics-and-drivers/2024/loewenstein.pdf) on following the same rented homes, [Crone, Nakamura and Voith](https://www.philadelphiafed.org/-/media/frbp/assets/working-papers/2008/wp08-28.pdf) (rents rose 5.0% a year in 1940 to 1985, other prices 4.5%), [Mast](https://npr.brightspotcdn.com/f3/8c/d42a0f954679936ffd83de507b1a/journal-of-urban-economics-1-s2-0-s0094119021000656-main.pdf).

## Why, where it could be seen

- **1.** Followed month by month in town 1 (`demand-recession`). Lenders' easiness stays at 0.96 to 0.97 of normal, the most they lend stays at 89%, and what buyers expect rents to do does not move. The code that sets prices and bids reads neither unemployment nor how careful lenders are: only `buying.rs` reads `creditIdx`, which did not move. The recession also cuts interest rates, which holds prices up.
- **5.** Traced since: see above. Suspected then: buyers pay for the growth just seen, more than for the rate they borrow at. Your own flats in the low rate test earned 48% less, were worth 312% more, and lenders lent 43 to 62 points less of their value.
- **6.** Traced since: see above.
- **15.** Known: `LENDER_APPRAISAL_PLAN.md`, rows A and B. `apprV` in `playerloans.rs` is January's figure.
- The rest were not traced.

## Each event: what should happen, and what does

In the order it should happen. "Real" gives a source number; without one it is what usually happens and not a sourced figure. "Now" is the ten small towns. Great City is named where it differs.

### Rates up 3 points

Run three ways: held ten years, held and believed by the bond market, and lifted after two years. The last is the fair test of fading.

| In order | Real | Game | Mark |
|---|---|---|---|
| Ten-year rate | Moves little at first on the policy rate alone (1) | +0.8, +2.2 points | Right |
| Sales | -51% in 2023 (2) | -20, -25%, then +71% in yr 3 once lifted | Too weak |
| Cap rates | +0.4 to +0.8 for each point on the ten-year (3) | About +0.8 for each point | Right, top of the range |
| Prices | Offices -16%, flats -8% in 2023 (2) | -14 to -21% in yr 2, back by yrs 6 and 7 once lifted | Right |
| New building | Falls | -33, -72%, and above normal by yr 4 once lifted | Right |
| Loans made | Fall | -8, -23, -32% held | Right |
| Late loans | Rise after a year or two | +0.3 to +1.3 points | Right way, small |
| Forced sales | Rise | 3.9 fewer a town in yr 1 | Wrong way |
| Bankruptcies | Rise | +1.5 to +6.4 a town over ten years, held | Right way |
| Jobs | Unemployment +0.5 to +1.6 for each point (4) | +2.8 for each point by yr 3 | Too strong |
| Rents | Offices down after a year or two, flats slower | Offices down, flats up | Flats wrong way |

### Rates down 3 points

Rates were near the floor in some towns, so the cut that landed is 2.8 points on average.

| In order | Real | Game | Mark |
|---|---|---|---|
| Cap rates | Follow the ten-year down, and up again (3) | Down 5 to 6 points and stay down when the ten-year climbs | Wrong way after yr 5 |
| Prices | Rise, then give it back | For 2 years: +11 to +18% in yr 2, then sheds and shops 7 to 10% below by yrs 6 and 7 | Right. Held: runaway |
| Sales | Rise | +28% in yr 1 | Right |
| New building | Rises after a year | Great City +66% in yr 2, four times as much in yr 3 | Right |
| Jobs | Up, then a hangover | -2.6 points of unemployment in yr 3, then +2.6 in yrs 6 and 7 | Right |
| Bankruptcies | Fall, then rise after the boom | +4.8 to +6.9 a town late | Right |
| Rents | Follow prices in the shops | All but flats | Flats no reaction |

### A recession (18 months of weak spending and hiring)

| In order | Real | Game | Mark |
|---|---|---|---|
| Jobs | First to go | Unemployment +1.3, +3.1 points, back in yr 3 | Right |
| Sales | -72% by value in 2008 (5) | +2, -2% | No reaction |
| Loans made | Fall | -2, 0% | No reaction |
| Vacancy | Offices 12.5 to 17.6% in 3 years (6) | Offices +0.2 in yr 2, shops +1.3, flats +0.9 points | Offices no reaction, the rest weak |
| Office rents | -6% in 2 years (6) | No fall outside chance | No reaction |
| Flats' rents | Fall a little | -1.4, -3.8, -3.7% from yr 2 | Right |
| Prices | -43% in 2 years, crunch included (7) | Offices +6%, flats -2% in yr 2: chance | No reaction |
| Late loans | To 8.8% in 2010 (8) | -0.1 points | No reaction |
| Forced sales | From 4% to about 20% of sales in a year (9) | 329 against 326 | No reaction |
| New building | Falls | -10, -25%: chance. Sheds alone -40 to -53% | Weak |

2007 to 2009 was a recession and a credit crunch together, so it is the upper end. A mild recession alone would move prices less. It would not leave sales and late loans still.

### A credit crunch (lenders lend half as much for three years)

| In order | Real | Game | Mark |
|---|---|---|---|
| Loans made | Construction loans shrank by $64B in 1990 to 1992 (10) | -30, -36, -39%, back in yr 4 | Right |
| Sales | Fall hard (5, 10) | -3, -10, +3% | Too weak |
| New building | "Plummeted" (10) | -45, -70% | Right |
| Prices | Fall (10) | Flats and sheds -10%, shops -11%, offices -1 to -3% | Right, offices weak |
| Late loans, bankruptcies | Rise | +0.8 points, +2.2 a town | Right |
| Forced sales | Rise (9) | 245 against 326 | Wrong way |
| Fades | When lending returns | By yrs 4 and 5 | Right |

### A big employer leaves (offices with 3% of all jobs)

| In order | Real | Game | Mark |
|---|---|---|---|
| Jobs | The region loses more than the plant did: 35% of the loss is other firms, 4 years on (11) | -2.6% at month 2, half back by month 9 | Too fast, no spread |
| Office vacancy | Jumps and stays | +5.5, +2.9, +3.2, +1.6 points | Right |
| Office rents | Fall after | -6, -7, -7, -11% | Right |
| Office prices | Fall | -28, -23, -22, -23, then -7% | Right |
| Flats | A little emptier, rents softer | +0.5 points, rent -1.9 to -3.5% | Right |
| People | Some leave | -0.5% | Right way, small |
| Loans, sales, building | Small | None outside chance | Cannot say |

Great City: +2.9 points of empty offices and -15% in yr 1, gone in yr 2.

### A wave of new offices (25% more at once)

| In order | Real | Game | Mark |
|---|---|---|---|
| Vacancy | Jumps, and takes about ten years in Houston (12) | +13, +9, +8, +4, then gone in 6 years | A little fast |
| Rents | Fall while the space is empty | Lowest in yrs 6 and 7, when it is let | Too slow |
| Prices | Fall with rents | -11% in yr 1, lowest (-19%) in yrs 4 and 5 | Right |
| New offices | Stop for years (12) | Hardly any are ever built: known | Cannot say |
| Other buildings | Hardly notice | Same | Right |

### A wave of new flats (25% more at once)

| In order | Real | Game | Mark |
|---|---|---|---|
| Vacancy | Austin about 5 to 10 or 14%, still high years on (13) | +16, +6.9, +0.3 points | Too fast |
| Rents | Austin -17 to -22% from the top (13) | -4, -18, -24, -22, -15% | Right |
| Prices | Fall with rents | -11, -23, -27, -23, -14% | Right |
| New building | Austin starts -27% (13) | -51, -79, -53, -66% | Right, for a larger wave |

The renters come from across the water, not from new people.

### Building costs up 40%

| In order | Real | Game | Mark |
|---|---|---|---|
| New building | Fewer starts. Materials rose 41% in 2020 to 2022 (14) | -80, -78, -73% | Right |
| Land | Falls | -20 to -55% | Right |
| Standing buildings | Hold, or rise later as less is built | Offices -7, -11, -12% | Wrong way |
| Rents | Rise after years | Flats +9% in yrs 8 to 10 | Right |
| Builders | Some fail | 28% fewer firms by yr 6. Great City: 1 or 2 more fail | Right |

### Property tax doubled

| In order | Real | Game | Mark |
|---|---|---|---|
| Prices | Fall where the owner pays, hardly where tenants do (15) | Flats -12, -14, -12%, offices -11% in yr 1, shops and sheds none | Right |
| Land | Falls | -6 to -9% | Right |
| Rents | Rise slowly as less is built | Flats +5 to +7% in yrs 6 to 10 | Right |
| Bankruptcies | A few more | +3.3 a town, late | Right |
| Sales, loans, jobs | Small | None outside chance | Right |

### Foreign money (10% of what firms own, over three years)

| In order | Real | Game | Mark |
|---|---|---|---|
| Sales | Rise first | +54, +30% | Right |
| Prices | About 2% for each point of share, for homes in Britain (16) | +3 to +8%, cap rates -0.3 to -0.8 points | Right |
| Rents | Do not move | Same | Right |
| Ends | When the money goes home | Offices +29% in yrs 8 to 10 | Set by the test: the funds stay. Part is luck |

Great City: see fault 11.

### Fast growth (30% more people in two years)

| In order | Real | Game | Mark |
|---|---|---|---|
| Jobs | Follow the people. Unemployment did not rise in Miami in 1980 (17) | Jobs +12, +20%, but unemployment +4 to +9 points for three years | Too strong |
| Flats' rents | About +1% for each 1% more people (18) | +0.1, +3.4, +9.1, +17% for 21 to 28% more people | Too slow, too weak |
| Flats' vacancy | Falls hard | -0.7 to -1.2 points | Too weak |
| New flats | Rise for years | +0.7% in ten years | Too weak |
| Shops | Rents rise | +34% in yrs 4 and 5 | Right |
| Prices, land | Rise | Flats +25%, land +62 to +78% | Right |

## Reactions that never fade, vanish at once, or reach only one side

- **Never fade:** nothing that was lifted. A crunch is over by yr 5, a rate rise by yr 7. Held rates, dear building and high tax cannot fade, since the test holds them. Low rates held for ten years do not settle at all: they run away (fault 5).
- **Undo themselves within months:** the jobs a big employer takes (fault 9).
- **Only the player:** the January value (fault 15).
- **Only competitors:** none found. In 4 towns each event reached the player's loans, rates, tax and buildings at about the street's size. In a crunch, lenders offered the player 35 to 40 points of value less, and came back after three years.

## What could be luck

- Ten small towns. I call an effect real when nearly all of them moved the same way and further than in two tests that change nothing. Offices' prices in a crunch and flats' rents with rates up (fault 7) do not pass that. The two empty tests alone move office values by up to 9%, land 11%, starts 21% and listings 10%.
- **Three Great Cities prove nothing on their own.** They are used only to say whether they agree. Faults 9 and 11 lean on them most.
- One town is not proof. The town in each row was picked because it shows the fault clearly.
- Fault 7: 8 of 10 towns, and town 1 goes the other way. Fault 13: rent is down in all of the ten at some point, but the lowest year differs.
- Fault 3 in a crunch is a finding of "nothing seen". A fall under about 10% could hide in the noise.
- The rate tests that hold for ten years are harsher than anything real. Faults 5, 6 and 7 come from them, and would be smaller in a normal game.
- "Real" is mostly one episode in one country. Sources marked [S] were seen only as a search extract.

## Not counted, not tested

- Low opening rents, high sale prices and offices hardly ever being built are known. They are not counted here.
- No Manhattan map. The player test was 4 small towns, with cash purchases, and nobody made decisions.
- Main has moved on. #2020 (competitors' loans are tested while they run) and #2024 (owners list at what buyers would pay) may already change faults 2 and 3.

## Run one yourself

Needs the engine of `b2f7e2c` to give these exact figures. On today's engine the same commands show whether a fault is still there.

```bash
cd broadway-and-wall
hit() { local n=$1 e=$2; shift 2; HORIZON_M=120 node tools/shocks.mjs --size town --seeds $n --quiet "$@" --out /tmp/hit-$e-$n --only $e && node tools/shock-paths.mjs /tmp/hit-$e-$n; }
hit 6 demand-recession
```

- All ten towns with the noise: `--seeds 1,2,3,4,5,6,7,8,9,10 --only <event>,placebo-noise,placebo-lender`. Then `node tools/shock-paths.mjs <folder>`, and `--by-seed val.office,u` for each town. A star marks what is outside chance.
- Great City: `--size giant --seeds 1,2,3`.
- Every event ran 120 months after a 120 month opening. 180 small town runs, 54 Great City runs and 64 with a player. None failed, and every pair was identical until the event.

## Sources

1. [Policy surprises and long rates](https://www.nber.org/papers/w25127.pdf) [S]
2. MSCI on 2023: [sales](https://dallasnews.com/business/real-estate/2024/01/24/dallas-leads-us-in-commercial-property-sales-in-face-of-big-declines), [prices](https://www.bisnow.com/national/news/capital-markets/msci-capital-markets-2023-pricing-steady-sales-down-122567) [S]
3. [CBRE on cap rates and the ten-year](https://www.globest.com/2024/10/14/cap-rates-adjust-as-the-10-year-treasury-yield-fluctuates) [S]
4. [Coibion 2012](https://www.aeaweb.org/articles?id=10.1257/mac.4.2.1), [Romer and Romer 2023](https://www.nber.org/system/files/working_papers/w31170/w31170.pdf) [S]
5. [Counselors of Real Estate on 2008 sales](https://cre.org/real-estate-issues/emerging-from-the-rubble) [S]
6. Reis on offices: [vacancy](https://calculatedriskblog.com/2010/04/reis-us-office-vacancy-rate-highest.html), [rents](https://www.calculatedriskblog.com/2011/01/reis-office-vacancy-rate-steady-in-q4.html) [S]
7. [Moody's prices, November 2009](https://calculatedriskblog.com/2009/11/moodys-cre-prices-off-43-from-peak.html) [S]
8. [Fed, late commercial property loans](https://fred.stlouisfed.org/data/DRCRELEXFACBS) [S]
9. [Moody's on distressed sales](https://calculatedriskblog.com/2010/04/moodys-cre-prices-decline-26-in.html) [S]
10. 1990 to 1992: [FDIC](https://www.fdic.gov/system/files/2024-08/137_165.pdf), [Boston Fed](https://www.bostonfed.org/-/media/Documents/conference/36/conf36.pdf). They differ on how much was the crunch [S]
11. [Gathmann, Helm and Schönberg on mass layoffs in Germany](https://econpapers.repec.org/RePEc:oup:jeurec:v:18:y:2020:i:1:p:427-468.) [S]
12. Texas offices in the 1980s: [MIT](https://dspace.mit.edu/bitstream/1721.1/76014/2/21113772-MIT.pdf), [Dallas Fed](https://www.dallasfed.org/~/media/documents/research/swe/2005/swe0502a.pdf) [S]
13. Austin: [rents](https://www.yahoo.com/news/austin-rents-tumble-22-peak-130017907.html), [vacancy](https://teamprice.com/articles/austin-rent-drops-nearly-20-as-vacancy-rises-sharply), [starts](https://www.northmarq.com/sites/default/files/docs/NMMarketInsights-Q22026-Austin.pdf) [S]
14. [CBRE on building costs, 2022](https://www.cbre.com/insights/books/2022-us-construction-cost-trends/02-construction-activity) [S]
15. [Rolheiser, MIT, on who pays office property tax](https://cre.mit.edu/?p=16972) [S]
16. [Sá on foreign buyers and home prices](https://cepr.org/article/effect-foreign-investors-local-housing-markets-evidence-uk) [S]
17. [Card on the Mariel boatlift](https://davidcard.berkeley.edu/papers/mariel.pdf) [S]
18. [Saiz on arrivals and rents](https://repec.iza.org/dp2189.pdf) [S]
