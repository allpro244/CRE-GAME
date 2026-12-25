# First time player: findings, 2026-12-24

Two games played through the real screens as someone who has never seen the game and is not a property expert. No docs, plans or source were read until both games were over, except what was needed to launch it.

## Top 10

| # | What goes wrong | Smallest fix | Fixed in |
|---|---|---|---|
| 1 | A loan test took $491K of my $1.27M with one month's notice in small grey text | Warn from the first failing month, and stop the clock | #1975 |
| 2 | Buying flats shows market rent as the rent in place. Income fell 23% the month after I bought | Show the leases that exist | #1984 |
| 3 | The buy page says $138K of repairs. After buying, $426K is due now | Show the "due now" total before the offer | #1978. Parts that wear out within 2 years, upkeep and the added G&A: #2028 |
| 4 | Nothing says what to do first, what winning is, or what the primer is for | A five line start card | #1977 |
| 5 | The loan's rate, payment and yearly cash appear only after a deposit you can't get back | Add two columns to the Financing table before the offer | #1978 |
| 6 | One lender is listed two or three times with no difference shown. The floating loans sort to the top | Add a "Fixed or floating, years" column | #1978. Two of one length from one lender: #2028 |
| 7 | Net worth jumps every January (down $185K, down $360K, up $458K) with no reason given | One line naming the buildings, linking to Books | #1975 |
| 8 | My investor record became "Toxic" and I was never told I had one | A notice when the tier changes | #1975 |
| 9 | "20 tenants seeking" before I bought. "0 fit, none would sign" after | Show the "fit" count before the offer | #1978. How many would sign: #2028 |
| 10 | Signing a lease at 19% more rent turned cash flow from +$66K to -$116K a year, in red | Show free rent on its own, don't multiply it by 12 | #1979 on the building's page, #2028 in the top bar and the seller's statement |

## How it was played

- Generated towns, default settings: City, Young town, $2.5M, Standard. Clicks on the real buttons with Playwright, 1600 x 1000, pictures of the screens looked at as I went.
- The page has no engine of its own now, so a headless Godot ran the native engine behind it, as in the desktop app.
- **Run 1**: New Hartmere, seed 2738313627, Jan 2000 to Apr 2002 (27 months). Highest cap rate first, floating bank loan, one month at a time. Ended at $2.04M.
- **Run 2**: Brammouth, seed 3967942688, Jan 2000 to Mar 2002 (26 months). Flats first, bridge loan, countered a lease, bought a cheap lot, built, used the 1 yr button. Ended at $3.00M, mostly from a building I put up without knowing if it would pay.
- Run 2 was then replayed twice from its January 2000 autosave to check findings 1 and 2.
- The map seed does not repeat the economy, so run 1 can't be repeated exactly.

**Could not see:** the city view (blank here), so nothing on the map, its colors, walking or finding a building by looking. The 3D building view mostly stayed on "Loading" under software drawing, which is this container and not a finding. Speed was not judged.

**Marks:** *Confirmed* means seen twice, or seen once and the cause found in the code. *Seen once* means just that. *Known* means it is already in PLAYTEST_UI.md, PLAYTEST_BUGS.md, PLAYTEST_RICHES.md or TODO.md.

## The first game, event by event

| | Run 1 | Run 2 |
|---|---|---|
| First purchase | Feb 2000, shops at 186 Long Wharf Rd, $830K. Worth $694K the next January | Jan 2000, flats at 396 Everett St, $1.49M |
| First loan | 7.57% floating, because it was first in the list. 8.57% by Apr 2002 | Bridge loan, 86% of the price |
| First lease | Oct 2000, month 10 | Feb 2000, a renewal at +19% after a counter |
| First bad surprise | Apr 2000: the only tenant of a warehouse bought the month before leaves | Mar 2001: $491K gone |
| First sale | Jan 2002, 958 Liberty Ave. The page said +3%. I got back 0.66 of what I put in | Apr 2001, 217 Ingram St. The page said +10%. I got back 0.90 |

## The top 10 in full

### 1. A loan test takes a fortune with almost no warning. Confirmed, partly known (I2)
- **Screen:** map, Open items. Run 2, Feb to Mar 2001.
- **I thought:** the 1 yr button stops when something needs me. It ran all 12 months.
- **True:** it landed on "396 Everett St: Mar 2001 DSCR test takes about $421K of cash", for the next month. The bill was $491K, 39% of my cash. No card, no red, no pause. The message on top that month was about another lender selling a loan. $116K more went in June. The lender could not have come after my other assets: the loan was non-recourse, and nothing suggested I could say no.
- **Why:** `src/ui/docket/build.ts` skips this notice until the loan is 12 months old, and a quarterly test can come right after that. In the replay 98 Spring St fell under its limit in May 2000. The notice first showed in Feb 2001, nine months later.
- **There is no advance notice at all for the loan to value test.** In run 1 the first word was "$17K paid down ... LTV 84% failed the 82% test".
- Neither test is on the list that stops the clock (`engine-rs/src/attention.rs`).
- **Fix:** show the row from the first month the building fails, with "First test Mar 2001". Do the same for LTV. Mark it red. Stop the clock once when it first appears. Add an "Ask me instead" button to the row (the switch exists on Capital, Debt).

### 2. The buy page shows market rent as the flats' rent in place. Confirmed
- **Screen:** buy page, "Per rent roll" and "Trailing 12 mo".
- **I thought:** the flats pay $36.17/sf, exactly market. Net income $137K, and $37K a year left after the loan.
- **True:** one month later they paid about $27. Net income was $105K and $5K was left. No tenant had moved and nothing explained it.
- **Repeated:** all three flats buildings I bought showed "+0%" against market, then fell.

| Building | Net income on the buy page | Mar 2000, still 100% let |
|---|---|---|
| 396 Everett St | $137K | $105K |
| 2 Hartwell St | $69K | $59K |
| 98 Spring St | $38K | $35K |

- **Why:** a listing's flats rent is written as the market rent (`flats_mark_psf` in `leasingmonth.rs` and `mark.rs`). The real leases replace it at the first month end after you own it (`households.rs`).
- This breaks the owner's rule quoted in `AcquireDesk.tsx`: "no hidden or guessing work in the noi or occupancy when buying a property". The price, the appraisal and the loan offers all rest on the wrong figure. It also led straight to finding 1.
- **Fix:** fill the listing's rent from the block's real leases, which the engine already holds. This is an engine change and needs `pnpm conserve`.

### 3. Most of the repair bill is hidden until you own it. Confirmed
- **Screen:** buy page and its Facts drawer, then Building on a building you own.
- **I thought:** "Deferred maintenance -$138K" in the Appraisal table was a value adjustment, already in the price.
- **True:** Building then listed roof, facade, systems and lobby, all "now", $426K in total, on an $830K purchase I had put $241K into. Facts only says "Condition: Worn".
- The two figures measure different things: $138K brings each part up to a standard, $426K replaces them all. Neither page says so, or what happens if I do nothing.
- **Fix:** on the buy page, one row: "Parts due now: 4 of 4, $426K to replace". In Building, one line on what waiting costs.

### 4. No start, no goal. Confirmed
- **Screen:** first screen after Break ground.
- **I thought:** "Commercial real estate primer. NOI, valuation and debt, with this market's figures" was the tutorial.
- **True:** it opens a rule sheet on how to lose (creditors, defaults, covenants) and a glossary of over 100 terms. It has no valuation section and no figures from this market. Nothing says buildings are bought under Market. I tried Deals first.
- No screen says what a good result is. The only ladder in the game, the investor tiers, sits under Capital, Investors.
- **Fix:** change the card to "New here?" with five lines and a button to Market (text below). Change the primer's description to "Rules and terms".

### 5. You pay before you see what the loan costs. Confirmed
- **Screen:** buy page, Financing table, before and after an agreed price.
- **I thought:** I would see what I keep each year before committing.
- **True:** before the offer it shows only the cash needed. Rate, yearly payment, cash flow and cash on cash appear once a non-refundable deposit is paid. That second screen is very good. It comes too late.
- **Fix:** add "Rate" and "Cash flow, year 1" to the first table.

### 6. The loan list hides the one difference that matters. Confirmed
- **Screen:** lender list after the price is agreed. Run 2 showed Alden Savings & Trust three times at 7.34%, 8.38% and 8.51%.
- **I thought:** it was a mistake, so take the lowest.
- **True:** the low ones float. The type and length show only in small text after you pick a row. My 7.57% became 8.57% and my 6.99% became 7.99%.
- The first row is picked for you, except when the cheapest loan costs more than the building earns. Then "All cash" is picked, with "Negative leverage" as the only reason.
- **Fix:** a column: "Floating, 5 yr". Say "All cash is picked because these loans cost more than the building earns".

### 7. Values stand still all year, then jump in January. Confirmed (all four Januaries in the two games). The purchase rule is noted in PLAYTEST_UI.md B1
- **Screen:** top bar, and the Value card ("at cost until Jan", in small grey text).
- **I thought:** I had done something wrong that month.
- **True:** buildings are carried at cost until January. My warehouse still read "$390K, +0%" while it stood empty. In Jan 2001 net worth fell $185K behind an unrelated lease card, while a message called the year -0.5%.
- Capital, Books, "Net worth change" explains it perfectly. Nothing leads there: clicking Net worth opens Portfolio.
- **Fix:** in January, one message: "January appraisals: 186 Long Wharf Rd -$153K, 18 Post Office Sq -$66K. See Books". Open Books when Net worth is clicked.

### 8. A reputation you are never told about. Confirmed
- **Screen:** Capital, Investors. Run 1, Apr 2002, opened by chance.
- **I thought:** I was playing with my own money and nobody was keeping score.
- **True:** "Investor record: Toxic, 39th of 40". Friends and family money: $2.50M in total, $0 open to me. On day one all $2.50M had been open. Selling at a loss cost 51 points, and holding buildings worth less than I put in cost 35 more.
- No notice, card, warning on the Sell screen or line in the year's review mentions it.
- **Fix:** a notice when the tier changes. On the Sell screen, one row: "Investor record: about -51". On the start card: "Friends and family will back you with up to $2.5M".

### 9. Demand is overstated before you buy. Confirmed
- **Screen:** buy page, "Vacant 2,000 sf, 20 tenants seeking 324,000 sf industrial".
- **I thought:** 20 tenants want this space.
- **True:** the building page, right after closing: "17 mo on market, 0 fit, none would sign. All need more space than this." It then offers "Set asking rent", which can't fix size. It took 11 months to let.
- **Fix:** use the owned building's line on the buy page: "20 looking, 0 fit. Empty 17 mo".

### 10. A good lease looks like a disaster. Confirmed
- **Screen:** top bar, right after signing the best lease of the game (rent up 19%, 34% over market, 8 years).
- **I thought:** I had misread the terms.
- **True:** the figure is this month times 12, and the lease starts with three free months.
- **Fix:** when free rent is running, say so next to the figure, such as "3 months free, then $111K/yr from this building".

## Full list, ranked by how much a player notices against the effort

Effort: S is a wording or one row change, M is a small feature or engine change. Numbers 1 to 10 are above.

| # | Screen | I thought | True | Fix | Effort | Status | Fixed in |
|---|---|---|---|---|---|---|---|
| 1 | Open items | 1 yr stops for trouble | $491K taken | Warn early, stop the clock | M | Confirmed, part known | #1975 |
| 3 | Buy page | Repairs are $138K | $426K due now | One row | S | Confirmed | #1978. Parts that wear out within 2 years, upkeep and the added G&A: #2028 |
| 6 | Lender list | Duplicate rows | Fixed or floating | One column | S | Confirmed | #1978. Two of one length from one lender: #2028 |
| 4 | First screen | Primer is a tutorial | Rules and glossary | Start card | S | Confirmed | #1977 |
| 9 | Buy page | 20 tenants want it | 0 fit | Use the other line | S | Confirmed | #1978. How many would sign: #2028 |
| 10 | Top bar | I signed badly | Free rent times 12 | Name the free rent | S | Confirmed | #1979 on the building's page, #2028 in the top bar and the seller's statement |
| 7 | Top bar | I lost money this month | January appraisal | One message | S | Confirmed | #1975 |
| 5 | Buy page | I'd see the cost first | Only after the deposit | Two columns | S | Confirmed | #1978 |
| 8 | Investors | No score kept | Toxic | Notice and Sell row | S | Confirmed | #1975 |
| 2 | Buy page | Flats pay market rent | 25% less | Use the real leases | M | Confirmed | #1984 |
| 11 | Open items, Apr 2000 | The red rows on top are urgent | Five "Boland Reade's first look" rows in red. "Capstan Hardwoods leaving 18 Post Office Sq in 1 month", all of that building's rent, was seventh, cut off below the fold | Your own buildings first. Fold first looks into one row | S | Confirmed | #1975 |
| 12 | Building, To do | I can do what it says | "Renovate" on a full building needs it 35% let or less, and cost $1.50M on an $830K building. "Renew" with 2 months left has nothing to press. A tenant that stays sends its own offer the month before | Hide what can't be done, or say why in the row: "They will write to you by April" | S | Confirmed, both games | #1979 |
| 13 | Buy page offers | They refused their own price | I offered $1.18M, the answer was "Best and final: $1.18M". The gap was $6,000 | Show full dollars in offers and counters | S | Confirmed: offer page and sale counter | #1978. Deals and the message: #2028 |
| 14 | Value card, Sell | "+3%" is my gain | Best bids came in 8% to 28% under in run 1, 12% under in run 2 | On Sell: "Recent bids run about 12% under appraisal" | S | Confirmed. The gap is known (TODO.md). The player isn't told | #2028: the best bid a broker would expect, and the equity multiple at that bid |
| 15 | Sale | A buyer with a "Good record of closing" will close | Withdrew the instant I signed, with no reason. The next bid was $100K lower | Give the reason: loan refused, inspection, found another | S | Seen once | #1986 |
| 16 | End this game? | "Save first" saves | It opens the Saves page. I ended the game and lost it. The start menu shows "No named saves" and no autosaves | Make the button save, with the name already filled in | S | Confirmed in `TopBar.tsx` | #1977 |
| 17 | Saves, Load | "Go back" cancels | "Go back" is the button that loads. "Cancel" is beside it | "Load Jan 2000" | S | Confirmed | #1977 |
| 18 | Top bar, day one | A bug: I own nothing and lose $39K a year | Staff and office costs. First named in Books | Hover: "Staff and office $39K/yr" | S | Known (I6, F5) | #2028 |
| 19 | Rent cut request | Two deadlines | Message: "Respond by Jun 2001". List: "Answer by May 2001". Same gap on the second request | Print one month | S | Confirmed twice | #2028 |
| 20 | Rent cut request | Declining might lose the tenant | Nothing says what declining does | Say what follows. In the code, a request left to lapse keeps the full rent and marks the tenant as strained | S | Confirmed that it is not said | #2000 |
| 21 | Build desk | It would stop me if it lost money | Profit reads "Enter study" until I type three figures, but Break ground spends $147K at one click. "Use market figures" is inside a closed section | Open Market study first. Ask to confirm when profit is unknown | S | Confirmed | #1998 |
| 22 | Top bar, Market | Just a label | "Expansion", "peak", "recession" changed in three months with no message, and nothing says what to do about it | A notice when it changes, with what it usually means for rent, loans and sales | S | Confirmed | #2028 |
| 23 | Top bar at 1600 wide | | Market disappears when "Next due" appears, so it was gone just when I needed to know it was a recession | Drop Rank first | S | Confirmed, three times | #1975 |
| 24 | First look | Ignoring a broker is free | "Letting it lapse hurts your standing", five at once, for a firm with three small buildings | Count them once a month, or offer at most two | M | Confirmed in `earlylooks.rs` | #PRNUM: no mark. That broker rings you less about that type of building |
| 25 | First look row | It opens the building | It opened the whole 160 row Market list, with the building's card underneath | Open the building | S | Seen once | #2000 |
| 26 | Capital "!" | Something is wrong now | "56% of mortgage debt due within 3 yr". It stays red for years | Amber dot, or none until 12 months | S | Known kind (F5) | #2028: only in the last 12 months |
| 27 | Vacant space | I can act on this | "Typical tenant values it at $6.92/sf ... Your minimum $6.73, moving cost $2.12. Gap $1.29/sf". I never set a minimum | "Too dear by $1.29/sf. Lower the rent or offer free months" | S | Confirmed | #2028 |
| 28 | Flats | I'd hear if they emptied | Over a skipped year 3 of 4 flats went empty. The first I saw was in the loan notice | A row when a building falls under 75% let | S | Confirmed | #2028 |
| 29 | Market, land | 7,000 sf for $27K is a bargain | "+251%" and "Residual $1/sf". Worth $7,695 | "Worth $1/sf to build on, asking $4" | S | Confirmed | #2028 |
| 30 | Purchase offers in my inbox | | "Kessler Construction's board will sell you the company for about $0.7M", with no word on what it is or why I'd want it | One line on what you get | S | Seen once | #2028: how many buildings it owns |
| 31 | Sale bids | Two different events | The same bids arrive as two cards in a row, Review bids then the bid | One card | S | Confirmed, twice | #1979 |
| 32 | New game | | Ironman, Sandbox, Seed, Clock stops for, No private funds and Break ground (start) have no explanation. Build-out has one, and it helps | One line under Mode, as Build-out has | S | Confirmed | No longer true: Mode, Clock, Seed and the types each have a line. Checked on screen, 2026-12-25 |
| 33 | Portfolio, day one | I overpaid | "Equity multiple 0.95x" in red on closing day | Grey for the first 12 months | S | Known (F5) | #2028 |
| 34 | Small wording | | "5k sf, 1 floors". "Countered at $1.57M" is their counter, not mine. "Offered them a better deal" when the new rent is $10.31 against my $6.97. "100% of leased area expires" on flats with one shop | Fix the words | S | Confirmed | #2028. "A better deal" stays: the tenant weighs the address and the move too |

### Suspected, not proven
- **An empty building worth four times as much in four months.** 44 Quimby St, run 1: asked $2.46M empty in April 2000, appraised $2.66M to $3.00M. By August a rival owned it, 100% let, appraised $9.79M to $11.04M. Either the best deal in the game was handed to a new player with a red "None" on it, or a rival fills 30,000 sf far too fast. Not traced.
- **A building reads differently once you sell it.** 217 Ingram St was $1.79M on $221K of income while mine. Three months after I sold it at $1.57M it read $2.03M to $2.29M on $154K.
- **"95% renewal odds", then the tenant left.** One case proves nothing about the odds. But with one tenant paying all the rent, the page should say what the other 5% costs. Losing tenants without a reason (I1) has since been fixed: this time I was told why.
- **Construction finished two months late with no message at the time.** I had skipped the year, so I may have missed one.

## The first moment with nothing to do

- **June 2000, month 6 of run 1.** All my buildings were bought, both empty spaces had been priced, no offer was open, and $1.59M sat idle. I pressed Advance until October. June to September 2001 was the same.
- The game had plenty for me: 100 or so listings, friends and family money, a recession to buy in. No screen said so.
- **Smallest fix:** when Open items is empty and cash is over a set share of net worth, one row, such as "$1.59M idle. 43 buildings for sale you can afford".

## Terms never explained where they are met

Most column headings have a hover, and it is good. These had none, or only a glossary entry that doesn't help:

- **Top bar:** "10-yr" (a government bond rate: nothing says why I care), "expansion, peak, recession, recovery", "Rank" (by size), "Available credit" falling from $716K to $435K with no reason.
- **Buying:** "Est. close", "Negative leverage", "Limited to 77% LTV by the lender's risk model at 1.36x DSCR", "Appraiser judgment", "Income below stabilized", "RESIDUAL $0/SF".
- **Loans:** "Points", "IO", "Recourse to the firm". "Covenant" is defined, but not that it can take your cash.
- **Leasing:** "LOI" (used on tabs and cards), "Your minimum", "net effective". "11% under market" on a rent above market is only clear once you know free months are counted.
- **Good or bad?** Rent 9% above market shows as "+9%" with no hint that it will fall when the lease ends.

## Warnings that came too late

| Event | First warning | When it was first knowable |
|---|---|---|
| $491K loan paydown | 1 month before, after a skipped year | About 9 months before, on the replayed building |
| $17K loan to value paydown | None | Jan 2001, 13 months before, when my own value put the loan at 89% |
| Only tenant leaving | 1 month before | The lease end was in red on the buy page, a fair warning. The 95% odds undid it |
| Repair bill | After closing | Before the offer |
| Loan cost | After the deposit | Before the offer |
| Investor record | Never | At each loss |
| Net worth falls | After | Every month, as rents and tenants change |

**Warnings that worked:** the 18 Post Office Sq loan test was announced nine months ahead with an amount, and it passed. "Every lease ends at once" on Full renovation. "Hold less sell $68K" on Sell. "Cancel, forfeit $22K".

## A short first-hour guide

For the start card, five lines:

1. Open Market. Pick a let building with a lease of 3 years or more. A very high cap rate means short leases or worn parts.
2. Read three things before you offer: when leases end, parts due now, and cash left after the loan.
3. Borrow less than they offer. Each loan has a limit it must keep, and if it fails, the shortfall comes out of your cash.
4. Keep cash for repairs and empty months. An empty space can take a year to let.
5. Press Next decision. It stops at the next thing that needs you.

For the rest of the hour, on the primer page:

- Your buildings are priced once a year, in January. A quiet year can hide a loss.
- Expect bids under the appraisal, and 3% to 4% in selling costs.
- Selling at a loss hurts your investor record, which decides who will back you.
- Always counter once on a lease. The tenant told me when an offer was final.
- Capital, Books shows why your net worth moved.

## What already works well

The lease card and its counter screen. The Sell screen. The sale result card, with what you put in and got back. "Next decision". The vacant space panel, which says plainly why nobody signs. The page after a price is agreed. Books. These are the models to copy for the fixes above.

## Choices made

- "Default settings" was taken literally: no inherited buildings, though "2 buildings" may be the kinder first game.
- I bought with the first loan in the list and the highest cap rates, as a newcomer would.
- Run 2 began with the memory of run 1, so its first impressions count for less.
- No game code, tests or settings were changed.

## Checked again, 2026-12-25 (#2028)

`test/buy-page-after.mjs` buys 20 buildings of each type over five seeds at the asking price and holds the page to the books a month later. Debt service, cash to close, parts due, free rent and tenants that fit are exact. Where no tenant moved, income is exact too, but for apartments, which turn over every month (the middle building +0.9%).

Two new games were then played for two years each through the real page (map 7 and economy 12007, map 21 and economy 4242): three buildings each, leases signed as they came, one sold. What still surprises:

- **The January appraisal is a large fall in a falling market.** (#PRNUM: see below.) Net worth dropped $185K and $201K in one game, $219K and $443K in the other, with buildings still full. The message names the buildings. Nothing during the year says it is coming.
- **The broker's estimate can be well off.** (#PRNUM.) 168 School St: $722K expected, sold at $721K. 599 Trinity Pl: $930K expected, sold at $1.18M. Over 100 sales the middle miss was 9% to 13% of the appraisal.
- **A bid can be cut after you accept it.** (#PRNUM.) One buyer went from $829K to $721K in a month.
- **One bad sale makes the investor record Toxic.** (#PRNUM.) Both games. The notice comes months after the sale, not before it.
- **A tenant bankrupt six months in** cost $4,756 of repairs and a quarter of a building's space. Its request for a rent cut in the first month was the only sign.
- **An idle month still says nothing.** The row suggested above for idle cash is not built, nor are the terms with no hover.

## Reputation, warnings and buyers, 2026-12-25 (#PRNUM)

**What real people hold against a sponsor**

| Who | What they look at | For how long | Source |
|---|---|---|---|
| Investors | Every program the sponsor ran, with its bad outcomes set beside the good ones | 10 years | SEC Industry Guide 5, item 8, as staff apply it in comment letters (AEI Core Property Income Trust 2011, Excel Trust 2010). The guide's own text was not opened |
| Investors, after a failure | Little: founders whose last company failed succeed 20% of the time, first timers 18%, those with a success 30% | | Gompers, Kovner, Lerner and Scharfstein, *Journal of Financial Economics* 2010. Venture capital, the nearest study found |
| Lenders | Bankruptcies, foreclosures and deeds handed back | Not found | Greystone's summary of the 2026 agency rules |
| Sellers | Whether you close what you sign | | Already its own record in the game, untouched |

So a loss on your own money is now weighed as a gain is, by how many there are. Losses of investors' money, buildings lost to a lender, forced sales and broken guarantees still land in full.

| Record, 0.66x back on your own money | Before | Now |
|---|---|---|
| One sale, $250K in | −41, Toxic | −3, Unknown |
| One sale, $2M in | −82, Toxic | −9, Unknown |
| Four sales, $2M in each | Toxic | −83, Toxic |
| One building lost to its lender | Questioned | Questioned |

- The Investors page gives each entry its points today, which add up to the score, when it comes off the record, what moved the score last quarter, and when it mends. The Sell panel says what a sale at that price does to the record before you sell.
- **First looks:** a broker rings about a type of building as often as you have taken up its looks at that type: half at first, a third after one passed, more after one taken. Forgotten after six years.
- **January:** a fall of over 5% of net worth is said as soon as today's market would bring it, as an estimate, with the causes. Over 108 appraisals the middle estimate missed by 4.7% in June, 2.8% in September and 1.1% in December. It saw 69 of 73 falls over 5% by September.
- **Buyers' cuts:** a bid you take the month it is made is never cut. After that the buyer prices the building again. The old reasons ("investment committee did not approve", "their lender cut the loan") were picked by rule, not from what had changed. Now the cut names what moved it most, with the figure when it bid. Buyers whose value had slipped by 1% or 2% used to walk away, over rounding and a guess at the building's condition; now they ask for less, or sign. Of 31 bids taken a month or more late, 16 signed, 5 cut (1.7% in the middle case) and 10 withdrew, nearly all with their money gone elsewhere. For 4 of the 5 cuts the reason was the buyer's own forecast, which nothing on screen shows; what the player can do is take the bid in its first month, and the confirm box says so.
- **The broker's estimate** has a range beside it: the spread of buyers' own values, 10% either side. 40% to 52% of the best bids landed in it.
