# Twenty years on the real page, twice

25 December 2026. Two games played through the screens on `main` at 7097355, after about 40 changes had merged in two days. Everything was done by clicking the page: nothing was bought, borrowed, leased or sold by calling the engine. A figure that looked odd was checked against the engine before it was called a fault.

**Short answer.** The money is right and saves are safe. The worst fault was in the city drawing: a year-21 Great City save crashed Godot as it loaded, both times I tried, until it was fixed here. The rest was mostly the page: the list of firms for sale held a big city's game for over four minutes, the buying page opened on a loan that left you with nothing, and a warning about a repaid credit line stayed up for 13 years. The page's faults are fixed, except for the short list at the end. The engine's faults are listed with seed and month and are **not** fixed here. The worst of them loses a signed sale.

## How it was played

| | Town game (T) | Great City game (G) |
|---|---|---|
| Town | Hamlet, Glenddon Roads, map 11 | Great City, Chadbourne Neck, map 12 |
| Market seed | 5150 | 9001 |
| Start | $2.5M | $10M and 2 buildings |
| Played | January 2000 to October 2022, months 0 to 273 | January 2000 to March 2021, months 0 to 254 |
| Done | Bought, borrowed, leased, built, took over a 14-lot firm, defaulted, lost two buildings to lenders, started again from $750K | Bought, borrowed, leased, raised a fund, sold, lost the fund, sold land for $9.07M, ended with $27M |

- The real page in Chromium with the native Rust engine behind it. There was no 3D map, and it was not the Windows app.
- The market seed is random in the game, so it was fixed to repeat a run. Month 0 is January 2000.
- Both games lived through recessions. The town game was saved, loaded back to an older save and loaded forward again: every figure compared was the same.

## Faults in the engine and the economy, worst first

Not fixed in #2061. Those marked fixed came after it (`engine-rs/tests/signed_deals.rs`).

| # | Game, month | What I saw | Cause, where found | What should happen |
|---|---|---|---|---|
| 1 | T, 102 to 103 | **A signed sale vanished.** 128 Court St: bid of $1.93M accepted in July 2008, "closes Sep 2008". In August the contract was gone without a word, and the same buyer bid $1.57M | `month/sales.rs`, `tick_sales` still runs the call for offers in the month it was due, though a contract is signed. `accept_bid` in `actions/sell.rs` leaves the date in place | No call for offers while under contract **Fixed:** under contract nobody else is asked, and the call that was due is made if the sale falls through |
| 2 | G, 172 | **A fund that ended on schedule was recorded as a default of $0.** The card said it "could not pay its bills", and the investor record lost 29.5 points | `month/fund.rs`, `settle_fund` tests `owes > 0.0`, which is true for a fraction of a cent | Under $1 owed is nothing owed **Fixed:** cents either side of nothing go with the last payout. A seizure a few cents short is no longer a shortfall charged to you, by the same rule |
| 3 | T, 116 to 273 | The credit line counted as over its limit for 13 years after it was repaid | `month/loc.rs`: `locOverMs` is only cleared in a month when the line has a balance. The false warning is fixed here, but `month/autolease.rs` still treats the firm as in trouble | Clear it when the balance is 0 **Fixed:** cleared the month the line is back under its limit, and a line with nothing drawn is over nothing |
| 4 | G, 164 | Auto-lease refused to renew the only tenant of 767 Ferry Slip, and the building went empty. Nothing was asked | The rule asks you only above 10,000 sf **and** 25% of the building. This tenant had 9,953 sf and 100% | Ask when the tenant is most of the building, at any size **Fixed:** the renewal of a tenant with more than half the building is yours to answer, at any size |
| 5 | G, 88 and 90; T, 147 | Offers from buyers who cannot pay: $2.38M and $2.07M on 1064 Harbour Ave, $172K on 3 State St. Each failed when accepted | The buyer's cash is checked at closing, not while the offer stands | Withdraw the offer when the buyer can no longer pay **Fixed:** at the end of the month a buyer that cannot buy takes its offer back, and one to whom the building is worth less comes down to its number. On a saved game 91 of 327 offers were refused when taken; now none of 305 is |
| 6 | T, 63; G, 85 | Tenants renewed far over market: $48.71 against $28.60 at 135 Bank St, $51.67 against $28.08 at 767 Ferry Slip. Expansions were 40% to 60% over | Not traced | A renewal near market **Fixed:** offices, both of them. A landlord with a full building never read what others were signing for: it added inflation and went up 6% each time a tenant renewed. See "Why office tenants go" below |
| 7 | G, 28 | Land up 214% in 28 months, through a recession. 463 of 520 lots for sale were worth building on at their asking price. 795 North State St asked $2.35M with a residual land value of $15.58M | Not traced | Owners ask closer to what the land is worth |
| 8 | G, 35 to 36 | December's forecast of January appraisals was a fall of $1.91M. It landed at $3.24M. One building, 963 Vesey St, was forecast at $647K and fell $1.75M | Not traced | A forecast within reach of the result **Traced:** two causes. The price of the site under an old building leapt from month to month, fixed by #2068: December's average miss in this city went from 3.6% of a building's value to 2.1%. The rest is an ordinary month: a building moves about 2%, and 2% of what you own can be half of a small fall. Tenants' notices are already counted |
| 9 | T, 0 to 11 | Cap rates rose 1.2 to 1.7 points in the first year while the 10-year Treasury rose 0.4. A new player's first buildings lose value and nothing says why | Not traced | Check the opening year |
| 10 | T, 143 | Building apartments showed a 46% profit on cost even if sold empty. Rent had gone from $30 to $44 since 2009 | Not traced | Check against real margins **Traced:** rents rose 26% in four years while building cost what it did in 2000 and yields fell from 8.0% to 7.3%, and no flats were under way in the town. Builders hold the lots and lack the money (FINDINGS_SHOCKS.md, 4b). The profit is what the figures come to, and it is not changed |
| 11 | G, 36 to 37 | 19, then 28 brokers' first looks at once, for a firm worth $14M | Not traced | A handful **Fixed:** a first look goes to one buyer, and a house broker has other clients: you are weighed against them, and the looks you have not answered count. Five games over two years: 544 first looks became 120 |
| 12 | G, 62 to 88 | One listing kept open brought 11 offers in 26 months, each 13% to 40% over the asking price | The asking price stayed while the appraisal rose. The page now points out an asking price far under appraisal | Bids near what buyers think it is worth, or a prompt to reprice **Traced:** not a fault of the bidding. Offers over the asking price come where two firms want the building, and stand at 0.98 to 1.04 of that day's appraisal in the middle. The asking price is what had fallen behind, and the page says so since #2061 |
| 13 | T, 1 | The seller countered my offer at $641K, then sold to someone else at $622K in the same month | Not traced | A last word before selling for less **Fixed:** a seller in talks with you asks once for your best, and gives you the month, before it takes less than it asked you |
| 14 | T, 17 | 39 Court St: $84K of unused contingency came back in cash, but its cost basis stayed at $1.52M | Not traced | Cost falls by what was returned **Fixed:** cost and tax assessment are what was spent |

Smaller: "Ostrander Builders's" in the news (`claimjob.rs`; `takeprivate::poss` does it right; every firm's name goes through it now). "Zoning max 111 floors" in a hamlet. A suggested buy box of "going-in cap 1.25% or more" (G, 28).

## Faults on the page, worst first

| # | Game, month | What I saw | Now |
|---|---|---|---|
| 0 | G, 254 | **Resume on the Great City save crashed Godot**, both times I tried. Since #2055 a thread puts buildings up while the main thread goes through the same list of their balconies and steps (`world.gd`, `_dyn_props_refresh`). `tools/check-lanes.py` cannot see it, because the call is deferred. Seen on Linux without the building models; the race does not depend on them, but Windows was not tried | The list waits until no thread is building. The game loaded on all 6 fresh starts since |
| 1 | G, 119 | City > Competitors > Firms for sale **froze the page for over 4 minutes** on the page's own engine, and held the next month for over 5 on the native one. It worked out a full takeover of all 104 firms, building by building | The page answers in about 1 second, and no later pause is over 2. Only firms you could reach are worked out. The rest say the least they would need |
| 2 | T, 1 and 36; G, 1 | **The buying page opened on the wrong loan.** It picked the lowest rate, even a loan of 19% of the price. That left me $727K short, or closed with all my cash and the credit line, with a workable loan two rows down | It opens on the cheapest loan your own cash can close with |
| 3 | T, 116 to 273 | "Line of credit balance is over its limit. Pay it down or the lender takes your free cash", in red, for 13 years with a balance of $0. It also stopped long skips | Gone when nothing is owed |
| 4 | G, 35 | A fund's limits (25% in one deal, loans to 70% of value) were said only when you pressed Close, with $104K of the fund's deposit already down | Said beside the loan before the offer, and Close is off |
| 5 | G, 1 | Every lease in a building you do not own was shown as NNN. 1167 North Mill St has 5 leases that are not, so its costs looked like the tenants' | The real lease type |
| 6 | G, 88 and 90 | Accept offer, Close sale, "can no longer pay", and the same card came back with Accept offer | The offer is off, and the card says you are still listed |
| 7 | G, 28 | Three loans had tests in December 2002: $1.80M of my $1.91M. Each row gave its own figure and nothing gave the total | "3 tests that month, $1.80M in all" |
| 8 | T, 17, 228 and 273; G, 1 | Appraisal messages were wrong. After a long skip, three years' change stood over one year's causes: "+$500K. Market −$58K". A building that had just opened counted as a gain of $1.39M. On the buying page, rents over market read as "below stabilized" | Says "since" and the month, leaves out new buildings, and names the right direction |
| 9 | G, 164 | "You declined the renewal", for one auto-lease had declined | Says your leasing team did |
| 10 | G, 28 | The Debt page named the test nearest its limit today, not the one that would fail. 884 Larkin was listed at 68% loan to value and failed on income | Names the test that will fail, and what it will read |
| 11 | G, 39 | "Investor record: Unknown to Questioned", and the only causes named were gains | Names what pulled it down |
| 12 | T, 88 to 93; G, 158 and 202 | A loan test card every quarter for a building whose lender already took its cash. "More than there is to pay it" beside $3.00M | Not repeated. "More than the cash to pay it", once the figure is known |
| 13 | G, 148 to 172 | A fund's last year was shown only in three single months, so a skip missed it | In Open items for its last 12 months |
| 14 | T, 147; G, 88 | My own listing asked half of its appraisal and nothing said so | A row in Open items at 20% under |
| 15 | G, 14 to 36 | Open items were a wall: 16 addresses in one row, a row for each bank-owned building, and my own purchases as news, twice each | Three names and "N more". Repeats folded. Own purchases left out |

| 16 | Both, at 1280x720 | Tables ran off the right edge with no way to reach the end: All buildings, Vacant, Expiring, Competitors, "Opportunities and risks" on the City page, and "Per rent roll" on the buying page | They fit. Every tab was checked again at that size |

Smaller, all fixed: "11.120000000000001 mo"; "$684K over limit" written as "Over $684K"; "$463K available" on the Build page, which was what would be left; "Rank −66 66 of 105"; "Co.."; "−$0"; "$1683" without its comma; "Review Review" on a building's row; "To do: None" on a building with a loan test coming; "% let" for leased; 14 lots called buildings; "$26K deposit paid, $26K by the fund"; firms that had failed listed with blank figures; a card's Central bank button that opened a page without it; a dark blue link on a red message; "Demand flat since 2000" in February 2000.

**A check that is already red on `main`:** `test/sale-page-after.mjs` fails with "page 0.518x, record 0.564x" (building 1000470002, seed 4242), on untouched `main` at 7097355 too. The multiple the Sell page gives and the one the record keeps are 0.046 apart on a sale at a loss; the test allows 0.035. CI does not run it. **Since fixed:** the page was wrong. It took the tenants' deposits off what the sale gave you, though they were never counted as money you put in. The two now agree to the third decimal on 36 sales. `test/auto-lease.mjs` was red too: it offered spaces under the 2,000 sq ft a suite is cut to, and the game blamed your cash for the refusal. It gives the real reason now.

## Every five years

| Years | Fun | A chore | What I wanted to know |
|---|---|---|---|
| T, 2000 to 2004 | Buying 135 Bank St at a 14.6% cap rate in the slump and watching $2.5M become $4.9M. Bargaining with a tenant over an LOI | Four loan test cards for one building in two years, each with a different figure. Signing LOIs one at a time | What all the bills in one month come to. Why apartments were empty |
| T, 2005 to 2014 | Trouble that was fair and well told: I took over a firm of 14 lots with nearly all my cash, defaulted, and lost 135 Bank St to creditors and 19 Jarvis to its lender | The same test card every quarter for a building whose lender already took its cash | No note made at the time |
| T, 2015 to 2022 | Going from $750K to $2M with one small building | Little: I skipped 16 and 36 months at a time | Why that building lost half its tenants in a year |
| G, 2000 to 2004 | Raising a fund. Filling the empty 1064 Harbour Ave | Three loans tested every quarter, three cards each time. Brokers' first looks | One figure for all the tests. Which building to sell first |
| G, 2005 to 2009 | Selling 1064 Harbour Ave after refilling it, then buying in the slump | 28 letters for shops of 2,000 sf. 27 open items, half of them repeats. Eleven offers on one listing | Which buildings earn their keep. When to turn on auto-lease |
| G, 2010 to 2021 | Selling the land under an empty office for $9.07M. Net worth reached $27M | Loan tests every quarter | That auto-lease was about to let an only tenant go |

**Worked well, leave alone:** the notice of default and its choices, "Borrow $5,000 and sign", the takeover's terms and its confirmation, named saves and loading, and the cards for buildings taken by lenders.

## Seen on the page and left

All seven mended on 26 December (`FINDINGS_NEWCOMER.md`).

- The new job's staff add about $70K a year to overhead, and the Build page does not say so (T, 1).
- An empty suite's asking rent ($56.21) is a face rent beside a market rent ($35.61) after free rent and TI, with no word that they differ (G, 26).
- A loan of 4% of the price is offered as a normal row (T, 1).
- "N more waiting" covers the messages above it. The "First purchase" flash comes a month late, over another card (G, 32; T, 1).
- A lot's name is cut and its tag hidden in the For sale list, though there is room (T, 0).
- The card for a lost deposit does not say the fund lost it (G, 32).
- "about $0.4M" for $400K, and "the Jessamine Estate" in lower case at the start of a cell (T, 1).

## Why office tenants go (6)

Nobody playing. "Luck" is how often chance alone would do as much.

| | Before | Renewals alone | All of it | In life |
|---|---|---|---|---|
| **12 small towns, 12 years** | | | | |
| Renewals over new leases | 31% | 18% | 15% | Chicago a little over, Stockholm 4% to 10% under |
| Office space kept at a lease's end | 61% | 74% | 70% | 63% to 70%, two landlords |
| Offices empty | 11.6% | 7.5% | 8.9% | 12.6% |
| Office asking rent a foot | $52.1 | $49.1 | $50.1 (luck under 1%) | |
| **Great City, 6 maps, 6 years** | | | | |
| Renewals over new leases | 28% | 12% | 13% | As above |
| Office space kept at a lease's end | 60% | 72% | 68% | As above |
| Offices empty | 10.0% | 6.4% | 7.7% | 12.6% |
| Office asking rent a foot | $50.5 | $48.3 | $49.4 (luck 13%) | |
| **Office companies, 6 small towns, 15 years** | | | | |
| Of about 20 people up, a fifth more in a year | 5.3% | 5.2% | 11.2% | 11.8% |
| Of about 20 people up, a fifth fewer in a year | 12.7% | 9.9% | 21.0% | 17.1% |
| Closed in a year, 10 to 19 people | 4.2% | 3.2% | 4.9% | 5.3% |
| Closed in a year, 20 to 99 people | 2.9% | 2.4% | 4.2% | 5.6% |
| Of those, out of money | 2.9% | 2.4% | 2.5% | About two thirds of closings |

Once more on `main` of 2026-12-26 (after #2089), the 12 small towns played three times each on both sides, $1,000 apart:

| | Main | With this | Luck | Main against itself |
|---|---|---|---|---|
| Renewals over new leases | 32% | 16% | under 1% | within 3% of itself |
| Office space kept at a lease's end | 62% | 67% | 2% | within 2% |
| Offices empty | 12.8% | 9.6% | under 1% | within 3% |
| Office asking rent a foot | $59.3 | $56.9, down 4.0% | 2% | within 1% |

Landlords' own loans did not move beyond luck: firms that failed (2.5 to 2.7 a year in small towns, 6.9 to 7.1 in Great City), loan tests failed and new loans. Nor did flats, shops, sheds, jobs or people.

Free months: a new office tenant gets 4.5 to 4.9 and one that stays 0.7 to 1.0, about a fifth. In life a new one gets 8.9 (CBRE, 2024) and brokers put one that stays nearer half of that, a weak source. Not changed.

| Why a tenant goes | In the engine | |
|---|---|---|
| It outgrows its space, or needs less | It was, too weak | Good and bad years faded by 17% a year, 5% in life, and staff followed 70% of them. Now 5% and all of them, for offices (`OFFICE_Z_RHO`, `tenant.rs`) |
| Its owner retires or sells up, or it merges and shuts the office | **Was missing** | Added at a third of the Census's closings, the share whose owners call the business a success ([Headd, 2003](https://doi.org/10.1023/A:1024433630958), abstract only). It shares the draw each company already makes a month (`owners_settle_on_closing`, `streetmonth.rs`) |
| It wants a better building, or is offered less elsewhere | It was | It compares real buildings. No source was found for how fast a company tires of a building, so nothing was added |
| It runs out of money, or leaves town | It was | |

Offices are still emptier in life, by 3 to 5 points. What is left is not known.

# Fifteen years in a town and twelve in Great City, everything new at once

27 December 2026. Two games on the real page (Chromium, native engine, no 3D map, not the Windows app) after more than 40 changes had merged in two days. Every decision was mine, taken from what the page said; a driver pressed the button I named. Many years went by on Next decision, so what happens between two stops was looked at less closely.

| | Town (T) | Great City (G) |
|---|---|---|
| Town | Yarmarsh Bight, map 41 | New Falwold, map 42 |
| Market seed | 6262 | 7373 |
| Start | $2.5M, window 1280x720 | $10M and 2 buildings, window 1920x1080 |
| Played | January 2000 to April 2015 | January 2000 to April 2012 |
| Net worth | $5.4M, 12th of 32 | $23.2M, 51st of 115 |
| Done | 7 purchases, 3 buildings put up (one after a demolition), 2 sales, a firm of 3 properties taken over, a private loan made, a refinancing | 5 purchases, a sale, a rival taken over and sold as a package, a fund raised and shut by its investors, 2 refinancings, a big office that failed its loan tests for years |

I did not lose a building to a lender. The big office came close: a new tenant and a refinancing saved it.

## The ten worst moments

| # | Game, month | What happened | Now |
|---|---|---|---|
| 1 | G, 26 | **The game stopped for good.** I closed a signed sale, the buyer could not pay, and from then on Advance, Next decision and every other button did nothing. One decision waited for another that waited for it. Only opening the game again helped | Cured, #2110. `test/one-decision.mjs` runs in smoke |
| 2 | G, 75 and 133 | **My net worth was mostly an appraisal nobody would pay.** 665 North Liberty St stood at $37.7M when brokers expected a best bid of $26.5M, and later $42.3M against $33.6M. That is $9M to $11M of the $18M to $27M I was told I was worth | Open, `TODO.md` |
| 3 | T, 17; G, 2 | A standing order to sign renewals at 90% of market did not sign one the page put at 4% over market. The order held it to the asking rent, the page to the rent after free months and fit-out | Cured: one market for both |
| 4 | G, 0 | Starting a new lobby turned a new facade from a loss of $111K to a gain of $212K, and added about $330K to every other job there. The building's page left the lobby out of today's value and counted it in tomorrow's | Cured |
| 5 | G, 58 to 62 | I took over a rival and my standing order spent $878K on parts for its three small buildings in four months, while the big office was failing a loan test. The buildings sold for $1.75M | Not a fault. A limit "only where it pays" is in `TODO.md` |
| 6 | G, 118 | The refinancing page opened on a loan $2.8M too small, with its button off. The lender that could do it was behind "Show 7 more" | Cured: it opens on the cheapest one your cash can close |
| 7 | G, 73 | With the fund's deposit paid, the closing page opened on a loan over the fund's own limit, with Close off | Cured: it opens on the largest the fund may take |
| 8 | T, 25 to 61 | The first shed I built stood empty for three years at $7.50/sf where the market paid $5.87. Its own page said so. Next decision never stopped for it | Not a fault. In `TODO.md` |
| 9 | G, 24 | Auto-lease cut 5,931 sf into two shops of 2,000 and left 1,931 sf that is "too small to lease" | Open, `TODO.md` |
| 10 | T, 13 | "No. We only just bought it. Call me in May 2002", beside "Held 25 yr" and "Ask again from Feb 2002" | Cured: one length of time held, one date |

## Smaller, cured

- The package offer that came back 49 times (Great City, June 2011, the career game): a buyer that cannot close when you accept takes its bid with it, and an unsolicited call nobody is left in ends. `engine-rs/tests/package_bids.rs`.
- A package bid came as two cards, one after the other (G, 63).
- A 1031 exchange's deadline counted from today, not from the closing two to four months later (G, 24).
- "Free rent this year −$247K" for a lease with four free months, $82K (G, 24).
- The middle of the Debt tile is the word DSCR, and pressing it opened the glossary (G, 75).
- "Auto-lease referred this lease to you, it needs your approval" came up after I had signed it, and so did my own signature as an open item (G, 104; T, 17).
- "Signing every open LOI costs $417K" with one LOI open, whose own row says it (G, 75).
- The Record's history left out the firm I bought and the closing of my fund (G, 147).
- Books gave tenant deposits as $696K at the top and $675K in the sheet below (G, 147). The first counted the fund's.
- Under contract, the page still said "Bids due" and "Review bids" (G, 26 to 28).
- Bidders on a bare lot planned "to tear it down" (T, 176).
- Loan requests said "Answer before May" and "Answer by April" for one date (T, 2).
- This month's autosave could not be loaded, though play had gone on since (G, 36).
- Standing orders did not say that the renewal of a tenant with over half a building always comes to you. In a small town that is nearly every tenant (T, 2).

## Fun and dull

**Fun.** Replacing a $160K shed with shops worth $1.4M, because the Land page put it at the top of its list. Bidding for the big office at 21% a year on the cash. Buying a rival with its own $13M. The new tenant for 20,596 sf who arrived with $186K in the bank and $539K to find. The net worth card: every time I wondered why it moved, it said.

**Dull.** Small renewals in the town: with one or two tenants a building, all of them came to me, order or no order. The same five loan and lease notices at every stop. Old small buildings in the town: held for 13 years, they made 2% to 4% a year, and only what I built paid.

No month was slow: 16 months of Great City took 14 seconds.
