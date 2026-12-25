# Which strategies pay, and why (24 December 2026)

Report only. No game code was changed. Measured on main `c440e31`, on generated towns, never Manhattan. Every run used that one commit. Main has moved on since (to `e12beca`). I read that code to see which findings still stand, and say so where it matters, but ran nothing on it.

**Labels.** *Confirmed*: measured, or read in the code and seen in a run. *Suspected*: likely, not proven. *Judgement*: my view.

## 1. The short answer

**In a Town, building does not pay much more than careful holding.** Building and selling ends at $6.42M at the middle. A careful holder ends at $5.87M with no debt and $6.21M at 40% debt. Those gaps could be luck. Doing nothing ends at $3.49M and plain holding at $4.17M.

**In Great City it pays about eight times as much, and that is real.** Building and selling ends at $51.45M at the middle, from $16.27M to $192.13M. A careful holder at 40% debt ends at $6.46M. Building won on all six seeds.

**Why plain holding does badly.** It buys cheap worn buildings, and buyers charge for the same wear twice. A full building loses value to age far faster than a real one. With debt, the loan then comes due on a building worth less than it. The tick box that prevents this is off, and nothing on the to-do list points to it.

**Why building does so well in Great City.** Flats. They earn 9% to 10% on cost where finished ones sell on a 5.3% yield, and the land price does not rise to take up the gap. The land is marked down as though the builder had to wait behind other lots, and a player builds at once. Good jobs never run out and grow with the firm, up to $127M for one, so the money compounds.

**Debt did not help holders.** At 60% it ended behind doing nothing at the middle in both sizes. Buy, let and refinance was the worst strategy in both, with 4 of 10 and 2 of 6 bankrupt.

## 2. Results

Default settings, $2.5M start, Young town, 20 years. Every strategy played the same seeds. A run that went bankrupt counts as $0.

"Could be luck" is a test on the difference from doing nothing, seed by seed: how often random plus and minus signs on the differences would give an average this large. Under 5% I call it real. With one test per strategy, treat anything between 1% and 5% as likely, not certain.

### Town, 678 lots or so, ten seeds

| Strategy | Middle | Worst | Best | Bankrupt | Against doing nothing (middle) | Beat doing nothing | Could be luck |
|---|---|---|---|---|---|---|---|
| Do nothing | $3.49M | $2.84M | $4.31M | 0 of 10 (0%) |  |  |  |
| Buy and hold, no debt | $4.17M | $2.59M | $6.54M | 0 of 10 (0%) | +$0.85M | 9 of 10 | 4% |
| Buy and hold, 40% debt | $3.42M | $0.56M | $6.50M | 0 of 10 (0%) | +$0.13M | 6 of 10 | 98% |
| Buy and hold, 60% debt | $2.23M | bankrupt | $14.88M | 1 of 10 (10%) | -$1.58M | 3 of 10 | 94% |
| Careful holder, no debt | $5.87M | $3.92M | $7.11M | 0 of 10 (0%) | +$2.05M | 10 of 10 | 0.2% |
| Careful holder, 40% debt | $6.21M | $1.46M | $7.71M | 0 of 10 (0%) | +$2.29M | 8 of 10 | 2% |
| Careful, no parts replaced, no debt | $5.20M | $3.44M | $6.58M | 0 of 10 (0%) | +$1.65M | 10 of 10 | 0.2% |
| Plain, parts replaced, no debt | $3.77M | $0.16M | $7.30M | 0 of 10 (0%) | +$0.53M | 5 of 10 | 69% |
| Buy, let, refinance, repeat | $0.14M | bankrupt | $4.89M | 4 of 10 (40%) | -$2.93M | 2 of 10 | 2% |
| Build, sell on opening day | $6.42M | $2.79M | $20.33M | 0 of 10 (0%) | +$2.77M | 9 of 10 | 0.4% |
| The same, no construction loan | $4.95M | $2.35M | $22.57M | 0 of 10 (0%) | +$1.33M | 7 of 10 | 4% |
| Build, let, then sell | $5.57M | $1.56M | $8.01M | 0 of 10 (0%) | +$1.62M | 8 of 10 | 4% |
| Build and keep | $8.43M | $5.68M | $21.77M | 0 of 10 (0%) | +$5.09M | 10 of 10 | 0.2% |
| Buy lots and relist | $5.63M | $3.17M | $11.64M | 0 of 10 (0%) | +$1.62M | 10 of 10 | 0.2% |
| Fund and building | $5.44M | $2.64M | $12.70M | 0 of 10 (0%) | +$1.37M | 9 of 10 | 0.6% |

### Great City, about 4,350 lots, six seeds

| Strategy | Middle | Worst | Best | Bankrupt | Against doing nothing (middle) | Beat doing nothing | Could be luck |
|---|---|---|---|---|---|---|---|
| Do nothing | $3.39M | $2.84M | $3.82M | 0 of 6 (0%) |  |  |  |
| Buy and hold, no debt | $5.35M | $3.04M | $7.73M | 0 of 6 (0%) | +$1.81M | 5 of 6 | 6% |
| Buy and hold, 40% debt | $2.84M | $2.11M | $6.27M | 0 of 6 (0%) | -$0.21M | 3 of 6 | 75% |
| Buy and hold, 60% debt | $1.80M | $0.03M | $6.99M | 0 of 6 (0%) | -$1.35M | 1 of 6 | 31% |
| Careful holder, 40% debt | $6.46M | $4.76M | $12.63M | 0 of 6 (0%) | +$3.24M | 6 of 6 | 3% |
| Buy, let, refinance, repeat | $1.04M | bankrupt | $5.54M | 2 of 6 (33%) | -$2.30M | 1 of 6 | 13% |
| Build, sell on opening day | $51.45M | $16.27M | $192.13M | 0 of 6 (0%) | +$48.27M | 6 of 6 | 3% |
| Build, let, then sell | $22.96M | $14.56M | $91.79M | 0 of 6 (0%) | +$19.62M | 6 of 6 | 3% |
| Build and keep | $24.17M | $10.86M | $53.18M | 0 of 6 (0%) | +$21.22M | 6 of 6 | 3% |
| Buy lots and relist | $9.63M | $5.36M | $13.51M | 0 of 6 (0%) | +$6.02M | 6 of 6 | 3% |
| Fund and building | $39.68M | $4.28M | $125.85M | 0 of 6 (0%) | +$36.01M | 6 of 6 | 3% |

Six seeds can never show better than 3% on this test, so every 3% here means all six seeds agreed. Six runs that built end between $0.7M and $3.5M too low because of the bug in section 5. No ranking changes.

The fund rows, in both sizes, are from before the new fund limits (#1971), so they may not hold on today's main.

| Comparison, Great City | Middle gap | Wins | Could be luck |
|---|---|---|---|
| Build and sell over careful holding, 40% debt | +$45.41M | 6 of 6 | 3%, real |
| Build and keep over careful holding, 40% debt | +$18.27M | 6 of 6 | 3%, real |
| Build and sell over build and keep | +$25.42M | 6 of 6 | 3%, real |
| Build and sell over build, let, sell | +$30.05M | 5 of 6 | 9%, could be luck |
| Careful holder over plain holder, 40% debt | +$3.62M | 5 of 6 | 6%, could be luck |
| Lots over plain holding, no debt | +$4.10M | 6 of 6 | 3%, real |
| Debt on a plain holder: 60% over none | -$2.68M | 1 of 6 | 9%, could be luck |

### Which gaps between strategies are real (Town)

| Comparison | Middle gap | Wins | Could be luck |
|---|---|---|---|
| Careful holder over plain holder, no debt | +$1.13M | 9 of 10 | 1.2%, real |
| Careful holder over plain holder, 40% debt | +$1.59M | 9 of 10 | 1.6%, real |
| Build and sell over plain holding, no debt | +$2.46M | 8 of 10 | 1.4%, real |
| Build and sell over plain holding, 60% debt | +$4.42M | 9 of 10 | 2.3%, real |
| Build and sell over **careful** holding, 40% debt | +$1.39M | 6 of 10 | 16%, could be luck |
| Build and sell over careful holding, no debt | +$0.79M | 7 of 10 | 17%, could be luck |
| Build and keep over careful holding, 40% debt | +$2.40M | 9 of 10 | 0.4%, real |
| Build and keep over build and sell | +$3.52M | 7 of 10 | 35%, could be luck |
| Debt on a plain holder: 40% over none | -$0.82M | 2 of 10 | 11%, could be luck |
| Debt on a careful holder: 40% over none | -$0.23M | 5 of 10 | 92%, no difference |
| Leasing up before selling, over selling on opening day | -$1.80M | 1 of 10 | 8%, could be luck |
| A fund with building, over building alone | -$0.42M | 3 of 10 | 20%, could be luck |

### What each bot does

| Strategy | Rule |
|---|---|
| Do nothing | Cash earns interest. The office still costs about $43K a year |
| Buy and hold | Buys any listed building that earns money and is asked furthest under its appraisal. Holds, never replaces parts |
| Careful holder | Condition Standard or better, 85% let or more, three years or more left on the leases, no building over 40% of the firm's worth, a year of loan payments in hand, no third of the rent ending in one year, one loan at a time, parts replaced when due, leases extended early |
| Careful, no parts replaced | The same buying and cash rules, the parts switch left off. A control |
| Plain, parts replaced | The plain holder with the switch on and no cash set aside. A control |
| Buy, let, refinance | Part-empty buildings on 70% debt, brokers on, cash taken out once let, repeat |
| Build and sell | Buys lots that pencil, builds the scheme the Build desk rates best, lists it the month it opens |
| Build, let, sell | The same, sold once 85% let and six months old, or after 18 months |
| Build and keep | Up to three jobs at a time, kept |
| Lots | Buys listed lots at up to 1.1 times appraisal, relists at 1.6 times, no debt |
| Fund and building | Raises a fund whenever investors will back one, and builds and sells |

All of them put a building up for sale when cash runs short, refinance in a loan's last year, use auto-lease, and sign the large leases auto-lease passes to the owner. They click faster than a person, so read results as an upper range.

## 3. Why holding fails

### It was partly the bot, twice

**Large leases nobody signed (my own script, fixed).** Auto-lease signs small leases and passes any lease of 10,000 sf or more that takes a quarter of the building to the owner. My first bot never answered. On 31337/23 it bought a 15,890 sf shop for $2.32M. The tenant offered to renew at $13.65/sf against a market of $12.79 and got no reply. The shop then stood empty for three years while 17 new offers I could count, at $13.77 to $14.42, went unsigned. That run ended at $0.05M. With the letters answered it ended at $3.33M. All results here use the fixed bot. The December playtest's bots were not saved, so I could not check them for the same fault (suspected).

**Buying whatever is cheapest.** The careful bot ends $1.13M ahead of the plain one with no debt, and never sold in a hurry. The control says how much is the buying: careful buying and cash rules alone give +$0.52M (8 of 10 seeds, 10%, could be luck), and replacing parts adds $0.29M more (9 of 10, 0.4%, real).

### But a worn building really is a trap

What happened to 297 buildings the plain holders bought (with 0%, 40% and 60% debt):

| Condition when bought | Buildings | Yield when bought | Value each year | Value after 5 years, share of price | Average let |
|---|---|---|---|---|---|
| Worn | 199 | 9.5% | -3.5% | 80% | 90% |
| Standard | 76 | 7.6% | -0.5% | 97% | 87% |
| Good | 22 | 6.8% | +0.7% | 104% | 88% |

The worn ones were well let. They lost value anyway. A paired test shows why. A buyer with $60M bought 15 listed worn buildings (14 on one seed) twice over the same town, once with "Replace parts when due" off, which is the game's setting, and once on:

| After five years, ten seeds | Switch off | Switch on |
|---|---|---|
| Value, share of price paid (middle) | 74% | 119% |
| Spent on the buildings, share of price | 2% | 20% |
| Value added by each extra repair dollar | | $2.55 (from $1.60 to $3.65) |

On all ten seeds the repaired set was ahead after paying for the repairs.

**Cause 1, confirmed: buyers charge for the same wear twice.** A buyer prices the building on its worn-out rent for good, and then also takes off the full cost of bringing it up to Standard (`engine-rs/src/month/dealview.rs`: `stab_pre` is read at today's condition, and `value_to` ends with `val -= v.catch_up`). A real buyer does the work and gets the better rent, or leaves it and saves the money. I took 71 worn listings in four towns and set each to Standard, which removes the repair charge. Each gained $1.82 of value per $1 of repair charge removed (8 in 10 between $1.46 and $2.61). A fair answer is a little over $1, for the trouble and the wait.

It goes a long way. Well-let buildings in the worst condition (below 0.45) were booked at a middle yield of 13%, and more than a fifth of them at over 20%, against 6.7% for good ones.

**Cause 2, confirmed: nobody tells the owner.** "Replace parts when due" is a tick box at the bottom of the Upkeep schedule, off by default. A part passing its due date puts nothing on the to-do list. The to-do list speaks up only when there is no cash for planned repairs. The for-sale list mentions repairs only when they and the lease risk pass a fifth of the price.

**Cause 3, confirmed: debt turns the paper loss into a real one.** The loan comes due on a building now worth less than the loan. At 60% debt the ten runs sold 47 buildings in a hurry, at a middle price of 54% of what they paid. Only 18 of the 47 were less than half let. The rest had tenants and rent, and could not be refinanced.

**Cause 4, confirmed: the office.** Running the firm costs $60K a year times the cost index, plus 0.28% of what it owns (`month/firmbills.rs`). Over 20 years that took $1.0M from a plain holder with no debt, a fifth of its building income, on top of the 4% management fee already taken out of that income. It does not stop when the firm owns nothing.

**Great City holds the same way.** Plain holders sold 46% of their buildings in a hurry at 60% debt and 3% with none. The careful one sold 8% at 40% debt, and its buildings gained 3.8% a year where the plain ones lost about 1.5%.

### Four failures, taken apart

**1. 6502/97, 60% debt, bankrupt month 188.** Five buildings bought by month 10 for $5.65M, $3.30M borrowed. One of them, lot 1000480002, a 14,696 sf warehouse from 1943, full the whole time:

| Month | Booked value | Income a year | Rent paid / market | City vacancy | Condition | Parts past due |
|---|---|---|---|---|---|---|
| 7 | $1.07M | $99K | $8.12 / $7.26 | 4.7% | 0.42 | $390K |
| 25 | $843K | $110K | $8.8 / $7.01 | 5.6% | 0.40 | $392K |
| 37 | $589K | $113K | $9.1 / $6.60 | 5.9% | 0.39 | $400K |
| 49 | $509K | $109K | $8.7 / $6.40 | 6.0% | 0.37 | $698K |
| 58 | sold, $509K | | | | | |

It cost $1.05M with a $628K loan. The loan had grown to $636K, the best offer to refinance it was $379K, and the sale took $167K of the owner's own cash. Income had gone up. Parts worth 37% of the price were already overdue on the day it was bought. By month 114 everything was sold. The firm then had $0.25M, no debt and no buildings, and the office bill of about $50K a year finished it 74 months later.

**2. 31337/23, 60% debt, ended at $0.32M.** Lot 1001420004, a 12,778 sf shop from 1933, one tenant, nearly nine years left. Bought for $780K. Full for 200 months, with income rising from $60K to over $70K a year. Booked at $739K in year 1, $538K in year 7 and $79K in year 17. The loan was $207K. Sold for $78,611, and the owner paid in $137K.

**3. 2718/83, 40% debt, ended at $0.56M.** A $2.27M office, 91% of the opening money, four tenants with 1.7 years left on average. It was 83% let at month 24, 49% at month 36 and empty at month 48. Income went from $142K to -$52K a year, with a $934K loan. Sold empty for $1.16M. This one is real life: one building, short leases, no reserve. The careful bot's rules exist to avoid it.

**4. 8088/61, buy, let, refinance, bankrupt month 150.** Ten buildings and $8.6M of debt by month 60, $1.9M of it cash taken out. Letting space cost $0.67M in five years. Then an office emptied, the loan payments had taken every dollar of building income by year 10, and six buildings went in two years. It did get its buildings let. The debt left no room for the next lease to end.

Going under on 60% to 70% debt with no reserve is realistic. Losing most of a full building's value to age is not. Commercial property in the US loses about 1.5% to 1.7% a year to age and needs about 1.8% of its value a year in capital spending ([Bokhari and Geltner](https://ideas.repec.org/a/bla/reesec/v46y2018i4p745-782.html), [MIT](https://cre.mit.edu/news-insights/commercial-building-capital-consumption-in-the-us)). The plain holder here spent 0.9% a year, the careful one 1.6%.

### What a fair holding return looks like

US institutional property returned [7.1% a year over 20 years](https://www.smu.edu/-/media/site/cox/centersandinstitutes/folsom/research/3q-2025-private-real-estate-performance.pdf) before fund costs, by the NCREIF index. The careful holder with no debt made 4.4% a year after office costs and tax, the plain one 2.6%, and doing nothing 1.7%. Careful holding is in a believable place. Plain holding is too harsh, mostly for the reasons above.

## 4. Why building pays

### The margin is normal in a Town and too fat in Great City

Every building built and then sold by the build-and-sell bots:

| | Town, 514 jobs | Great City, 518 jobs | Great City flats, 354 jobs |
|---|---|---|---|
| Profit on cost after 3% to sell (middle) | 14% | 30% | 37% |
| Middle half | 1% to 31% | 11% to 49% | 18% to 54% |
| Sold at a loss | 24% | 14% | 6% |
| Months from buying the lot to selling | 22 | 23 | 23 |
| Total spent, sold | $977M, $1,190M | $2,879M, $3,979M | |

Real figures: a "typical" 15% to 25% on cost ([Colorado Real Estate Journal](https://crej.com/?p=60487)), a yield on cost 1.5 to 2.5 points over the going cap rate ([Wall Street Prep](https://www.wallstreetprep.com/knowledge/development-spread/)), and for US home builders a 20.7% gross and 8.7% net margin on sales ([NAHB](https://www.nahb.org/news-and-economics/press-releases/2025/04/nahbs-new-study-provides-statistics-and-data-on-builder-financial-performance)). These are rough guides, and two of the three are not surveys.

The Town sits inside them. Great City shops (17%) and warehouses (1%) do too. Great City flats do not. The yield on cost over the cap rate, at the middle, when each job started:

| | Years 1 to 5 | Years 6 to 10 | Years 11 to 20 |
|---|---|---|---|
| Flats, Great City | 5.0 points | 4.4 | 4.0 |
| Flats, Town | 3.6 | 3.3 | 3.5 |
| Shops, Great City | 1.5 | 1.6 | 1.7 |
| Warehouses, Great City | 2.2 | 1.3 | none built |

Flats made $897M of the $980M profit in Great City.

### Where the margin comes from

Points of cost, all jobs added together, before the 3% to sell:

| Part | Town | Great City | Real? |
|---|---|---|---|
| Lot bought under the residual on the Land page | 4 | 5 | Yes. Someone has to find them |
| **Residual lower than the Build desk's own figures leave for land** | **15** | **21** | **No. See below** |
| Job came in under budget (contingency and lease-up money not used) | 6 | 9 | Partly. Selling empty leaves the buyer to pay for the letting |
| The 17% margin the land price leaves room for, less what an unlet building loses on sale | -3 | 3 | Yes |
| Total | 22 | 38 | |

So it is mostly **land**. It is not the market: with nobody playing, Great City flats rose 1.5 to 2.2 times over 20 years while prices in general rose 1.5 to 1.9 times. It is not speed either: jobs take about as long as in a Town.

**Cause 1, confirmed: the land price waits in a queue the player does not join.** The residual is cut for every other lot that would build first (`queue_factor`, `engine-rs/src/land/value.rs`), as if the owner must wait for them. The Build desk has no wait: a player starts the same month and sells on the day it opens. I read 32 Great City flats lots that pencil, on six seeds with nobody playing, and 70 in Towns:

| Land, as a share of the whole cost (middle) | Great City flats | Town flats |
|---|---|---|
| What the owner asks | 13% | 8% |
| Residual on the Land page | 16% | 14% |
| Residual without the queue cut | 25% | 21% |
| What the Build desk's figures leave after the same 17% margin | 26% | 17% |

Take the cut away and the two agree in Great City, and pass each other a little in a Town. For shops and warehouses the cut is close to nothing in Great City. Shops there pay a normal margin. Warehouses still show a gap I did not explain.

**Cause 2, suspected: rivals leave these flats unbuilt.** A 4 to 5 point spread lasted 20 years with about 5% of flats empty. In a real city other builders would take those lots until the spread closed. I did not test why they do not.

### Why that turns into eight times the money

1. **The jobs never run out.** In a Town build and sell started 94 jobs in years 1 to 5 and 5 in years 16 to 20, over ten seeds. In Great City it started 67 and 54, over six.
2. **They get bigger.** A lot in Great City takes a larger building. The biggest job was $127M, on the seed that ended at $192M. Jobs over $15M made 30% and lost money 3% of the time.
3. **The loan multiplies it.** The builder puts up about a quarter to a third of the cost, so 37% on cost can double the money put in within two years.

**Off-market lots pay better**: 17% against 13% on listed ones, with fewer losses (17% against 27%). #1968 raised what listed lots are asked at. An owner you ring uses a broker's figure only if it had the lot valued lately.

### Why it also beats plain holding in a Town

1. **It avoids the worn-building trap.** A new building has nothing due for years. That is why build and keep has the highest middle result: it yields 9.0% on cost, against the 7.4% a careful buyer gets, and carries no overdue parts.
2. **The loan is safer.** A construction loan runs about two years and a sale pays it off. A holder's loan comes due on a building that has aged.
3. **The same money goes round again.** 14% in 22 months is about 7% a year on cost, more on the builder's own share.
4. **It stops by itself.** 343 of the 514 jobs started in years 1 to 5, and 69 in years 11 to 20. Most builders end with idle cash.

With no construction loan, build and sell ends at $4.95M in place of $6.42M. The loan helps, but the difference could be luck.

### The Build desk promises more than you get

Confirmed. In a Town the desk's profit works out at 33% of cost at the middle and the sale brings 14%. In Great City it is 42% and 30%. The desk values the building fully let ("Stabilized value"), and an opening-day sale is empty: these buildings sold for 79% of the desk's figure in a Town and 83% in Great City. Fixed in #1998: the desk shows both.

### Lots still beat plain holding

Buying lots and relisting them beat doing nothing on all ten seeds, and beat plain holding on seven (9%, could be luck). It does not beat careful holding. 998 lots: 13% profit after costs over 20 months at the middle, and 31% sold at a loss. Lots bought in the first five years made 20%, later ones 8%. They were bought at 99% of appraisal and sold at 118% of it, so a patient seller still gets more than the appraisal says. In Great City it is stronger: 1,415 lots, 19% profit after costs over 16 months, sold at 131% of appraisal, and it beat plain holding on all six seeds (3%). Asking 1.6 times and waiting costs nothing, which `TODO.md` already lists.

### On hold

The owner has put changes to low opening rents and high sale prices on hold. For the record: finished buildings sold for 1.22 times what they cost to build in a Town and 1.38 times in Great City, land included.

## 5. A bug found on the way

**A tax-free swap wipes a building's value until January.** Confirmed. A newly bought building is booked at its cost for tax until the first January (`month/credit.rs:205`, `return h.costBasis.0`). After a 1031 swap that figure is the old building's low one, not the price paid. On 5150/53 in month 225 the firm sold a building and bought a shop for $11.99M, which was booked at $3.56M. Net worth went from $21.5M to $6.5M that month, to $3.9M the next, and back to $19.4M in January. On the same seed a $627K apartment building was booked at $12,540. 376 of the 2,424 purchases in the Town runs went through a swap that cut the figure. The same number feeds the credit line's limit. The line is still there on today's main. No Town result in section 2 is affected: none ended the run holding one. In Great City it left build and sell short by $2.8M on 5150/53, $1.0M on 777/31 and $0.7M on 90210/41, and a few others by less.

## 6. The top five fixes

| # | Fix | Why | Evidence | Fixed in |
|---|---|---|---|---|
| 1 | **Price land for the builder who can start now.** The best lots in the queue should be worth what the Build desk's figures leave after a normal margin. Keep the cut for lots that really must wait. Then see that rival builders take the flats lots that pay most | The main reason building runs away in Great City | Flats land at 16% of cost with the cut, 25% without, 26% on the Build desk. 37% profit on flats | #2008, after #1997. See below |
| 2 | **Charge for wear once.** Buyers and the appraiser price a worn building both ways, as it stands with its worn rent and no repair bill, and repaired with the bill and the better rent, and use the higher | The main reason holding fails | $1.82 lost per $1 of repairs due, 71 listings. Full buildings booked at a 20% yield | #1990 |
| 3 | **Tell the owner what is wearing out.** A part past its due date goes on the to-do list with its cost, and closing on a building asks whether to replace parts when due | The setting that decides the result is off and hidden. Main now shows the bill on the buying page (#1978), which does half of this | 74% against 119% of the price after five years, ten seeds of ten | #1990 |
| 4 | **Book a swapped building at the price paid**, and keep the tax figure for tax | Net worth and the credit line are wrong for up to a year | Section 5 | #1987 |
| 5 | **Show what the building would sell for on opening day**, beside the let value on the Build desk | A player borrows and builds on a figure they will not get | Town: 33% promised, 14% made | #1998 |

### Fix 1 was tried: it does not get the lots built

On main after #1994, nobody playing, an empty Great City lot whose best use is flats leaves a builder who starts now 25% on cost at the middle, against the 17% the land price allows for. About 470 such lots are empty at a time. So the gap is real.

A firm works out a lot both ways, starting now and waiting its turn, and used the second when it weighed building. The trial used the first:

| Middle or average over the run | Great City before | After | Maps | Town before | After | Towns |
|---|---|---|---|---|---|---|
| Land price, inflation removed | $39 | $67 | up 6 of 6 | $55 | $78 | up 8 of 10 |
| Margin on a flats lot | 25% | 21% | down 5 of 6 | 19% | 14% | down 10 of 10 |
| Empty flats lots | 471 | 527 | up 5 of 6 | 41 | 39 | up 5 of 10 |
| Buildings started a year | 28 | 23 | down 4 of 6 | 5.6 | 5.6 | up 8 of 10 |
| Loan balances late | 0.6% | 1.3% | up 6 of 6 | 0.6% | 0.6% | |

Land gets dearer, nothing more is built, and late loans double. So it is not merged; the change is kept as an open pull request.

**Why rivals leave the lots (confirmed on three Great City maps, year 10): the builders own them and have no money to build them.** Firms held 674 empty flats lots. Building them all needs about $3.4B of their own money, at 35% of cost. They held $0.36B. 60% of the lots belong to a firm already busy on another job. Only 6% belong to a firm with nothing under way that could pay for one. The likely fault is in what lets a builder buy lots it cannot fund. Real builders often hold later lots on option for a small deposit. That is the place to look next.

**The cause, found and fixed in #1997.** A firm bidding on a lot kept back that lot's own building money, but not what the lots it already held still needed, so one building's money could buy ten sites. Now the other sites come first. Empty lots held by firms fell 31% in the Town (10 seeds, real) and 28% in Great City (3 of 3 maps, too few to prove), and late loans did not rise. `tools/town-figures.mjs` makes the figures.

**Fix 1 went in after that, in #2008.** With the money counted, pricing a lot as if building starts now no longer doubles late loans. On the same three Great City maps, late loans go from 0.48% to 0.69% without #1997 (up on 3 of 3), and from 0.40% to 0.43% with it (up on 1 of 3). Land gets dearer again. It still does not get more built.

None of these is a cap. Fix 1 raises what lots cost, so check that enough still pencil in a Town, where the margin is already normal: 14% has little room to fall. Fix 2 raises what worn buildings cost to buy as well as what they sell for, so measure entry yields before and after. Fixes 2 and 3 overlap. If only one is done, do 2.

Smaller ideas:
- Let a small firm run a small office: a base for a firm that is trading, more per building, little for one holding only cash. Today it takes a fifth of a small owner's income and finished off a firm with no debt (6502/97). The right level needs a source, and I did not find one.
- When a large lease the team passed up is about to lapse, say so again. One unanswered letter cost three years' rent.
- Have an owner you ring about a lot ask the same as one who lists it.

## 7. How to check this

- `tools/strategy-replays.mjs`: every strategy and its rules. `OUT=<dir> node tools/strategy-replays.mjs`, with `SIZE=giant SEEDS=6` for Great City. `TRACE=1` with one run writes every lease letter and lease by month.
- `tools/strategy-repairs.mjs`: the paired repairs test. `tools/strategy-market.mjs`: the same market with nobody playing. `tools/strategy-lots.mjs`: the residual against the Build desk, lot by lot.
- Seeds, written market/map: 12007/7, 4242/11, 31337/23, 777/31, 90210/41, 5150/53, 8088/61, 1492/71, 2718/83, 6502/97. Great City used the first six.
- The runs used the same engine built natively for speed, driven through `test/rs-engine.mjs`. Its saved state after 24 months in the Town and 6 in Great City was byte for byte the same as the normal build's.

**Limits.** Ten seeds separate large gaps, not small ones, and six fewer still. Great City left out four controls (careful with no debt, the two parts tests, and building with no loan). The bots are one version of each strategy. I did not test office-to-flats conversions, build-to-suit, buying loans or takeovers. The market itself gave no help: rents and values in both sizes roughly followed prices over 20 years.
