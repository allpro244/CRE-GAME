# What breaks when the 21 changes of 24 December are played together

25 December 2026. Report only: no game code was changed. Played on `main` at 5935d09 (#1995). #1998 and #2000 merged while this ran and were not played. Read against the findings below: #1998 reworked "Next 3 years" (loan payments, the credit line), but still leaves out swap tax (4) and the hidden tests (8), and the test estimates in 5 are unchanged. The other findings' code was not touched, except that #2000 adds buttons to the buying page.

**Short answer.** The 21 changes mostly hold together: money added up in every chain of moves whose total was checked. What breaks is **being told**. News is lost if you press T again quickly, a fund can be shut down without a word, and warned amounts are too low. Separately, and older than these changes, a town is not rebuilt the same by every browser version, which can change buildings under a save.

**After the fixes** (25 December 2026): all 17 are fixed. Findings 2 to 17 were each seen again on `main` at bc3c53a, after #1998 and #2000, before they were fixed; none turned out not to be a fault. The rest of this report is as written before them.

## How it was played

- The real page in Chromium 159 with the native Rust engine behind it, clicked by script, with T for one month. No Godot here, so the 3D map was blank. Not the Windows app.
- Generated towns only, map seed 7, Young town. The market seed is random in the game, so it was fixed to repeat a run. Month 0 is January 2000.

| Game | Town, market seed | Start | Played on screen |
|---|---|---|---|
| A, new player | Hamlet, 12007 | $2.5M | Months 0 to 95: four purchases, one off market, a building job, leases, sales, a fund |
| B, landlord | Town, 4242 | Bot save at month 240, 18 properties | Months 240 to 248: bulk tools, package, portfolio loan, land sale, conversion, takeover of 17 buildings |
| C, developer | Great City, 4242 | $20M and 4 buildings | Months 0 to 28: fund raised, closed and shut down, takeover of 3 buildings |
| C2 | Great City, 12007 | Bot save at month 120, $117M | Month 120 only: a portfolio loan on 33 buildings, the fund page |
| D, old save | Town, 31337 | Made on c440e3144, played on in new `main` | Months 120 to 134: land sold under a building, two listings with bids |

- A bot made the starting saves for B, C2 and D (`tools/late/rich.mjs`, given Chromium's own map: see finding 1). Everything after that was done on the page.
- "Seen" says how often each fault was seen. Sizes: **small** is one rule or one screen, **medium** is several places or an engine change with tests, **large** needs a design choice.

## The faults, worst first

| # | What I did | What I saw | What should happen | Likely from | To reproduce | Seen | Size | Fixed in |
|---|---|---|---|---|---|---|---|---|
| 1 | Made the same ten towns in Chromium 159 and in Node 22, which have different versions of the same JavaScript engine | 8 of 10 came out different, from 2 lots to 889 of 978. A save keeps the town's recipe, not its lots, and loads with no warning. One loaded building was let 100% to offices and also had 17 empty apartments whose rent it counted: $565K income a year, where its last month's books came to about $287K a year | The same town everywhere, or the save keeps its lots, or loading refuses a town that differs | Older than the 21. `src/citygen` uses `Math.sin`, `exp` and the like, whose last digit differs between versions | Table below | 10 towns, one save | Large | #2003 |
| 2 | Raised a $22.7M fund and bought nothing | In month 26 the investors ended it. The month's message was "cash +$753K. Roof, facade, systems and lobby past due at 848 Gasworks Ln". No card, no Open item. The investor score was -100 afterwards | A card: the fund has ended, why, what was paid back | #1975 and #1990 meet: one line a month, and a new "past due" row took it. The review itself was warned of in month 23 | C, load January 2002, press T twice | 2 | Small | #2006. A card says why it ended and what was paid back |
| 3 | Pressed T again soon after a month landed | The "Sold" card never came, and $1.31M arrived unexplained. "Fund closed" was lost the same way once. In Great City the month lands in 0.2 s but its message takes 3.2 to 3.5 s with Market open, about 1 s from the map | A card not yet shown is kept for the next month | #1977 (T) on #1975 (`tellMonth` in `store.ts`). Loan and attention news is caught up later. A sale, a fund closing and a finished building are only compared with the month just left. Play waits, and is fine | A, sign the sale of 58 Granby St in month 62, T to 64, T again within 0.3 s | 3 (sale twice on purpose, once in play) | Small | #2006. Sales and closings show at once; the rest waits for the next month that can speak |
| 4 | Sold in tax-free swaps and bought no replacement | $374K and $308K of tax left cash in months 247 and 248. The message said "cash -$340K. A broker's first look at 209 Front St ends next month". "Next 3 years" never counted the $707K due within six months. Open items shows a swap only in its last two months. A takeover of 17 buildings does not count as replacement, and nothing says so | The tax in the forecast, a row from the day the swap opens, the month's message naming the tax | #1983 (forecast), #1975 (warnings leave swaps out). Play does stop two months before | B, sell a package in month 241, T to 248. Also A, month 71, $155K | 2 games | Small | #2006. A row from the first day, a forecast column, a card and the month's message. The takeover desk says it does not count |
| 5 | Waited for loan tests I had been warned about | Much more was taken than the card said: **$120K became $220K** one month later, **$394K became $699K** in nine months. A third warning went from $245K to $475K in one month | An estimate at the test's own date: the full months still in the 12-month average are about to drop out | #1975 (`moneyAhead.ts` uses today's figure) | A, 156 Ferry Slip, months 82 and 83. D, 434 Commerce St, months 122 and 131. B, 524 Park Ave, months 240 and 241 | 3 | Medium | #2006. See "The new test estimate" |
| 6 | The firm buying my building went out of business before closing | The card says "Offer, $1.92M" with **Accept offer**. Two clicks later: "is out of business and cannot close", and the same card is back. The reason is in the engine's news, which no screen shows for this | "Buyer failed, sale is off", with Relist | Older. #1986 gave the reason for bids, not for a signed sale | A, sell 156 Ferry Slip in month 67, T to 69 | 2 | Small | #2006 |
| 7 | Opened "what could replace this building" on buildings in the portfolio loan | Cash needed leaves out releasing the building. 335 Union St shows $2.85M; release is another **$2.10M**. A building with its own loan does show its payoff | Release price in the cash, its 15% extra in the cost | #1983 (`rebuild.ts` reads `h.loan` and `h.mezz`, not the facility) | B, borrow on five buildings together, open Convert on one | 5 buildings | Small | #2006 |
| 8 | Raised cash while a loan test was coming | The $475K test vanished from Open items **and** from "Next 3 years", whose cash at the end was then $475K too high. The loan table on the same page still said $475K | A forecast counts every test | #1975 hides tests under 5% of cash; #1983 reuses that list to add up cash | B, month 240, draw the whole credit line | 2 | Small | #2006 |
| 9 | Bought a building with all parts due | The buying page said $127K due. A month later, with nothing replaced, $75K. On the first building, paying $29K for the roof also cleared a $126K facade | The same figure before and after | #1978 on the parts model: parts get their own ages only at the first month end (`sync_parts`), until then all four use the average | A, 7 Kiln St, months 10 and 11. 156 Ferry Slip, months 1 and 2 | 2 | Small | #2006 |
| 10 | Pressed Accept on a package bid | Two or three buildings sold for good in one click, 20% to 24% under appraisal. One building asks you to sign first | The same confirmation | Older. #1985 made packages work again, so it can now be reached | B, month 241, in two separate runs | 2 | Small | #2006 |
| 11 | Chose "Decide later" on a tenant's letter | It ran out with no reminder and no line afterwards. One was a renewal, and the tenant left | One reminder in its last month, one line when it lapses | #1975 gave contracts a last-month card, not letters | A, Battery Laundromat, months 51 to 57. C, Wolverton Letterpress, months 25 to 28 | 2 | Small | #2006 |
| 12 | Took over 17 buildings | Open items went from 7 to 16, then 27. Most rows were "past due", one per building, and pushed others under "Show more" | One folded row, as brokers' first looks have | #1990 and #1983 | B, month 241. Also C2, 24 items | 2 | Small | #2006 |
| 13 | Read cards as they opened | For about a second they show zeros with the button live: "Cash to sign $0, Sign, $0"; "Selling costs -$1.92M, Net proceeds $0". A loan card opened as ", Dec 2010" with no lender | Wait for the answers, as takeovers now do | #1983 fixed clicks, not cards that open by themselves | C, any letter. A, bids in month 67 | 6 or more | Medium | #2006. The card says Loading until every figure on it is in |
| 14 | Compared bid counts | Open items: "8 bids on 141 Hartwell St". The card: "Best of 2" | Count bids still standing | Older (`attention.rs` counts withdrawn bids) | B, month 241. Also 18 Kiln St, 4 against 3 | 2 | Small | #2006 |
| 15 | Pressed "Borrow on them together" | It opens on Alden, 7 yr fixed, which lent $625K on $16.3M of buildings and asked **$3.51M from me**. Another lender on the list paid out $6.86M | Open on the loan that pays out most, or the cheapest that covers the old loans | Older default (`"savings"` in `DebtPage.tsx`), now one click away through #1985 | B, month 241. Also C2, $26.9M due | 2 | Small | #2006. It leads the list with "Most cash to you" or "Least cash due" |
| 16 | Looked at a new, empty building's loan | "Loan near its limit: -0.51x, min 1.05x, Paydown to pass: None", in red, though its first test is years off. It reads as nothing to pay | The first test date, or no row until then | #1983 | A, 58 Granby St, month 42. B, 151 Quimby St | 2 | Small | #2006. No row until a test falls within a year; then its date |
| 17 | Bargained for a building a rival then bought | The page turned to "Off market". No message, card or Open item | "Outbid, sold at $842K" | Older; #1975 covers contracts, not talks | A, 209 Union St, months 1 and 2 | Once, then read in the code (`reviewtape.rs` writes it only to the news) | Small | #2006 |

### Smaller things

| What | Fixed in |
|---|---|
| Opening Capital, Investors for the first time logs a screen fault (`playerTerms: no engine answer`), in all three games. The page then draws correctly | #2006, and the same fault on the package bid card |
| The fund page offers one size only. A $117M firm was told investors would back $1.26B but it needs $50M in cash, so it could raise nothing. It also says the credit line cannot be used, yet cash drawn from the line counts. Older than the 21 | Open, `TODO.md` |
| The portfolio loan lists "Alden Savings & Trust, 7 yr fixed, 6.84%" twice with nothing to tell them apart | #2006, each row says its amortization |
| After a tenant's final offer, the card still compares your rent with their first offer | #2006 |
| "18k sf, 1 floors". "Suggested buy box: going-in cap 0% or more". A lower case "the Hargreaves Estate" as a card title | #2006 |
| Right after loading a save, the map panel lists jobs by lot number ("1001350003, Nov 2010") before the names arrive | #2006, block and lot until then |
| Old saves only: a building whose land was sold before #1982 keeps its full value until January. In D, $3.31M of net worth disappeared then | Fixed 2026-12-26: appraised without its land the first month it is played |

### The new test estimate

Buildings bought on loans in three saved games (`engine-rs/tests/loan_tests_ahead.rs`) and left unlet, 64 months in one and 40 in the others. 16 tests took cash. "Before" is the figure the card used to show the month before.

| Taken | Warned now | Before | | Taken | Warned now | Before |
|---|---|---|---|---|---|---|
| $2,596K | $2,594K | $2,185K | | $168K | $168K | $112K |
| $174K | $175K | $98K | | $1,677K | $1,677K | $1,392K |
| $1,246K | $1,246K | $931K | | $68K | $68K | $0 |
| $141K | $141K | $90K | | $56K | $56K | $0 |
| $156K | $157K | $104K | | $232K | $232K | $155K |
| $56K | $56K | $54K | | $230K | $230K | $154K |
| $240K | $240K | $245K | | $1,020K | $1,020K | $1,002K |
| $17K | None | None | | $25K | $25K | $7K |

- **The month before:** 15 of 16 within 1%. The other, $17K, had no warning: a household moved out of a small building in the test's own month. Runs of the same games on earlier versions of `main` had one figure 14% to 17% low.
- **Six months or more before:** 7 of the 16 had a figure by then, from 68% low to 14% high. Tenants who leave in between are not in it until they say so.

### Finding 1 in numbers

Lots that differ between Node 22 (V8 12.4) and Chromium 159, same seed and settings:

| Town | Lots | Different |
|---|---|---|
| Hamlet 7, 11, 12 | 329, 354, 386 | 23, 0, 20 |
| Town 7, 8, 9, 10 | 678, 639, 978, 778 | 9, 0, 889, 2 |
| City 7, 8 | 1,025, 1,031 | 32, 421 |
| Great City 7 | 4,352 | 37 |

- **What is not proved:** that two versions of the Windows web view differ. I had one Chromium. The web view updates itself, so it is worth checking first.
- **It also affects our own tools.** Tests and bots that make a town in Node do not play the page's town, and their saves show faults that are not in the game. I nearly reported one. Earlier findings made by loading bot saves into the page may include some.

## Screenshots

| Finding | Picture |
|---|---|
| 1. Let to offices, with 17 empty apartments | [picture](findings-new-breakages/1-map-changed-under-save.png) |
| 2. The month the fund was shut down | [picture](findings-new-breakages/2-fund-ended-no-word.png) |
| 4. A forecast without $707K of tax | [picture](findings-new-breakages/4-forecast-without-swap-tax.png) |
| 6. Refused, and the same offer is back | [picture](findings-new-breakages/6-dead-buyer-offer.png) |
| 7. Cash needed without the $3.22M share of the portfolio loan | [picture](findings-new-breakages/7-rebuild-without-facility.png) |

Findings 3 and 5 are among the worst five but are something missing, or two figures months apart, so 6 and 7 are pictured instead.

### After the fixes

A failed buyer, a forecast with the swap tax, and a rebuild with the release price, at 1280 and 1920 wide: [failed buyer](findings-new-breakages/fixed/buyer-failed-1280x720.png), [forecast](findings-new-breakages/fixed/forecast-1920x1080.png), [rebuild](findings-new-breakages/fixed/rebuild-1280x720.png), [swap tax](findings-new-breakages/fixed/swap-tax-1920x1080.png), [outbid](findings-new-breakages/fixed/outbid-1280x720.png), [pooled loan](findings-new-breakages/fixed/pooled-loan-1280x720.png), [package sale](findings-new-breakages/fixed/package-1280x720.png).

Played again on the old and new versions side by side: game A to month 96, game B from a 20 year save to month 252, game C until the investors ended its fund in month 26. Every sale had its card, every swap's tax was said, and no card opened on empty figures.

## What works well: keep it

- **Loan test cards.** Seen a year ahead, a month before, and when paid, with buttons to act. Only the amount was off.
- **Takeovers.** Terms wait for the engine, a confirmation shows cash left, and the cash taken matched: $12.27M quoted, $12.27M paid; $1.02M and $1.02M.
- **The buying page.** Appraisal, financing and closing lines add up, and the fund's version says who pays.
- **Countering a tenant.** Counter, final offer and Sign on one card.
- **Saves.** Save first, named and yearly loads, and import all worked. A save made on the old version opened with its listings and bids and played on for 12 months.
- **Portfolio.** Search by street, district or tenant, and picks stay when the search changes.
- **Selling land under a building.** The value fell by the land's part the same day, and buyers of the old save's building bid $251K, not $3.3M.
- **The portfolio loan guards.** A pledged building cannot be converted until it is released.
- **The start card, Play, 1 yr and Next decision** stopped where they should.
- **Fund closing.** Open items gave the date and your share a year ahead.

## Not tested

- The Windows app, the 3D city, sound and real speed. Times are from a cloud machine.
- A new ground lease to a builder, build to suit, joining lots, buying loans, bank workouts, bankruptcy cards, and a swap that is completed.
- The portfolio loan's own first test, a loan refused during a takeover, and a fund's full ten years.
- A conversion was started but not played to its opening.
- The landlord and developer games ran 8 and 28 months on screen, not years. Manhattan was not opened.
- What each fault did before the 21 changes was read from the code history, not played, except the old save.

# Played again on 25 December 2026, after #2005 to #2023

The changes of the day that could do harm where they meet: a decision brings back only the records it changed (#2017), and the next month is read before its click (#2022). Played on `main` at 8762613.

**Short answer.** Those two hold. No month and no figure read from the engine was wrong, however fast the clicks came. What was wrong is older or beside them: three figures on loans, what a loaded save leaves on screen, and a screen that wrote in the game it was reading.

## How it was played

- The real page in Chromium on the native engine, at 1366 x 768. No Godot, so no 3D city, and not the Windows app.
- A script pressed buttons and gave orders at random: before a month, while it was out and as it landed, twice quickly, on one page and then on another, with Play and years between. The large decisions (fund, takeover, pooled loan, package, extension, buyout, demolition, construction) were also made one at a time.
- After each round the page's game, the page's engine and the native engine were compared to the byte. Every answer the page held was asked again of a fourth engine given the whole state, and months were played again on it from the state before them. In part of the games the page's text was also compared with the same page drawn from nothing.

| Game | Played |
|---|---|
| Hamlet, market seeds 12007 and 77 | 43 months and 19 years |
| Town, seed 12007 | Months 0 to 177 |
| Great City, seed 12007, 121 buildings | Months 0 to 63 |
| Old save: Town, seed 31337, made on c440e3144 | Months 0 to 72 on the old version, 72 to 134 on the new |
| Hamlet with lots split on purpose, as no game split one by itself | 56 months, 10 lots split |

Over 100,000 answers and over 300 months were checked this way.

## The faults, worst first

| # | What I did | What I saw | What should happen | From | Fixed |
|---|---|---|---|---|---|
| 1 | Looked up the payoff of a building with a mezzanine loan, in its Actions menu or on its Debt page | The price of the first loan alone. The click pays off both: "Pay off, $402K" took $608K | The price of both | Older. The Debt desk had it right | Yes. `paydownDue`, one engine figure for the button and the order |
| 2 | Paid down part of a loan past its date | 1% more was taken than the slider said: $39,389 for $38,999 | "Default charges $390" on the slider, and in the button's price | #2010 and #2015. Known, left open there | Yes, the same figure |
| 3 | Waited for a loan to value test warned of on a building that loses money | About $81K and $84K were to be taken on two buildings. Nothing was: no paydown passes there, and a cash sweep starts. "Next 3 years" adds such figures up | No figure, as for a coverage test on such a building | #2006 (`loantest.rs` looked at the losses only in a month with a coverage test) | Yes, `loan_default.rs` |
| 4 | Opened a save over a later game of the same town | The game left stayed on screen: its milestone, its year's review, its messages (May 2001 over a game in February 2000), and Back led into it | Nothing of it | Older | Yes, `test/load-over.mjs` |
| 5 | Opened the page of a building with space to let | The page's engine then held another game than the player's: asking who may lease the space marks a trade as met for the first time. No figure changed, as the mark is that month's own. Without the page's own engine, the marks would have gone into the next month | Looking changes nothing | Older than both. Found by comparing the two engines | Yes, `engine-rs/tests/screen_reads.rs` |

No fault was found in the rules of the economy.

## Checked and right

- **The screens of #2014 and #2015.** Two lots' stages add up to their totals ($340K, $773K and $18K make $1.13M). The fund's own part (3%) and lawyers (1%) are what a $20M raise took. Nothing is cut off at 1366 x 768 on the pages looked at.
- **A rough warning.** One coverage test was put at $299K eight months ahead, marked rough, and $335K the month before. It took $334K.
- **The same figure on other pages.** Debt, cash flow, net worth, tenant deposits and value agree between Portfolio, Debt, Books, Leasing and the top bar in a town of 14 buildings.
- **Saves.** One opened during a month, during a purchase and during Play. The months played on from one save gave the later save again.
- **Memory.** After 160 months the hamlet's page held 61 MB, against 52 MB after 40, while its game grew from 5.2 to 7 MB. In Great City it stayed between 127 and 143 MB.

## Not tested

- The Windows app and the 3D city.
- A fund to its end, a swap completed, bankruptcy, a mezzanine loan taken on screen (its payoff is held by a test).
- #2018, #2020, #2025 and #2026, merged while this ran.

# The parts reached rarely, played to their end on 25 December 2026

Funds, tax-free swaps, bankruptcy, mezzanine loans, buying a whole firm, a building job that goes wrong, and tenants failing in several buildings at once. Played on `main` at f14ab03 (#2031).

**Short answer.** The money is right: in about 1,000 months and every deal, cash, loans and the books agreed to the dollar. What was wrong was, again, being told. Creditors could take your best building and the month's message was "cash +$513K". Two faults cost real money: a failed construction lender could be replaced by a bank that lent almost nothing, and a fund with nothing left went on for years calling its investors for your fee.

## How it was played

- The real page in Chromium on the native engine, at 1366 x 768, clicked by script. No Godot, so no 3D city, and not the Windows app.
- Two generated cities of 1,395 and about 1,400 lots, $20M, market seeds 12007 and 4242. Every step a player takes was done on screen.
- What would take years was set in the saved game first, and is marked **set** below: tenants gone, cash gone, a lender failed, an old low cost on a building sold in a swap.
- After each month and each deal, cash was checked against the books (`Δcash = books + credit line + tenant deposits`, the fund's cash counted in). There was no gap in either town.

| Played | Seed 12007 | Seed 4242 |
|---|---|---|
| Fund | Raised, 12 buildings, half the tenants gone (set), 9 sold, 1 bought by me, 2 years of extension, 3 left to its investors, closed in month 158 | 11 buildings, the same bad year, short of cash, taken by its investors in month 46. Again with my loans, to month 96. Again stopped at the yearly review, sold, closed |
| Fund with a profit | Loans set to almost nothing: $939K of promote paid | |
| Swap | Four sales. One completed, one part replaced and $72K taxed, one missed and $122K taxed | Three sales. One completed, $4,401 taxed on a small shortfall, one missed and $121K taxed |
| Bankruptcy | Missed payments, default, seizure by creditors, foreclosure auction, deed in lieu, and playing on | The same, to game over |
| Mezzanine loan | Refused with the reason; the first loan's test taken in cash | Taken, paid off, defaulted on, taken by creditors, and foreclosed on |
| A whole firm | Low offer refused, 16 buildings bought for $15.13M, 5 sold as a package | Low offer refused, 15 lots bought, 4 buildings sold as a package |
| Building job | | 8 floors, cost-plus. The lender failed (set), another took over, finished. Again with no cash: taken by creditors at 60% built |
| Tenants failing together | 2 buildings in one month (set) | 3 buildings in one month (set) |

## The faults, worst first

| # | What I did | What I saw | What should happen | Fixed |
|---|---|---|---|---|
| 1 | Let cash stay below zero for 6 months | Creditors took a $3.1M building. The message was "cash +$513K. 147 Thornstone Ave: 5 loan payments missed". No card, no Open item. 5 buildings went this way in the two games | A card and a message the month it goes, with the price and what is left to me | Yes |
| 2 | Let two loans go to the foreclosure auction | "cash −$305K". Two buildings gone and $299K charged on my guarantee, unsaid. Nothing in the month before | The same card, and a warning the month before | Yes |
| 3 | Had a construction lender fail | The next lender was picked by its rate alone: one that lent about $0.9M in place of $5.8M. I then paid $4.3M over the plan in monthly capital calls. Nothing said the lender had failed | The lender that asks least of me, and both events said | Yes |
| 4 | Sold the last building of a fund whose time to buy was over | It stayed open to the end of its ten years. Its investors were called every month to pay my fee, on capital already lost | Paid out and closed | Yes |
| 5 | Ran out of cash with a credit line | The line paid every bill, $450K in 16 months, unsaid until it was full and three loans went unpaid | Said when it starts, and again with a year and 3 months left | Yes |
| 6 | Ran short of cash on a building job | Nothing said that the job needed $1M more than I had | Said while there is time to sell or borrow | Yes |
| 7 | Ended a fund with buildings unsold | "It reached the end of its life with nothing left to sell". Three went to its investors. $156K and $239K owed to me by them was on no page | How many went, and what I am owed each month | Yes |
| 8 | Distributed $7.04M | "Distributed $6.10M: $4.93M to investors". They got $5.87M: the promote was left out | What left the fund | Yes |
| 9 | Had a loan test on a fund's building | "The paydown came out of your cash". The fund paid. The same words on a fund's loan coming due | Who pays | Yes |
| 10 | Refinanced into a smaller loan | The button said $958K due. It took $949K: the screen put the 1% fee on the old, larger loan | The same figure | Yes |
| 11 | Missed loan payments | "5 loan payments missed. Forecloses after 3", beside "$4,892 due within 6 months, or it forecloses" | One row once the lender has opened its file | Yes |
| 12 | Was short of cash, in the fund or my own | Said once, then nothing in the last month before the buildings go | Said again in the last month | Yes |

Smaller, all fixed: a fund that may still buy but has no cash said "Ended Mar 2006" in October 2003; a bankruptcy had two rows; "Quayside Apartment Co.. This cannot be undone"; an empty white box over the game over page; "NOI of $-36K/yr"; cash below zero with no building left said creditors would take your buildings.

## Checked and right

- **The fund's split.** Calls, fees, sales, payouts, promote and the investors' part, to the dollar, over 12 years.
- **Swap tax.** $194,108 and $125,397 taken, as warned on three pages.
- **Quotes and what was taken.** A firm for $15.13M, another for $2.18M, packages at $3.40M and $2.88M, a job's $1.87M, a payoff of $1.71M: the same to the dollar.
- **The loan test on screen.** $704K three months ahead, $700K the month before, $700K taken.
- **Saves.** Saved and loaded in the middle of the fund, a default, a takeover and a package. The months after were the same to the byte.

## Not tested

- The Windows app and the 3D city.
- A hostile bid: the game has none. An offer under the asking price is refused, for a year or two.
- A fire or a flood: the game has none. A shock to the whole country was not played.
- A mezzanine loan paid off by itself: there is no button for it (`TODO.md`).
- Private mezzanine from a competitor, and the portfolio facility taken by its receiver.
