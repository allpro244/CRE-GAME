# Late game: is there a reason to keep playing once you are rich?

December 2026. Report only: no game code was changed.

**Short answer.** To about year 25, yes, on both map sizes. After that it depends on the size of the city.

- **In a Town, the market stops.** Listings fall from about 50 at a time to about 5 by year 35. At year 50 one rich player had $83M in cash, $143M of credit, and two bank-owned scraps of land at $7K each to choose from. Nothing seriously threatened them either.
- **In Great City, it stays alive and gets dangerous.** There are usually 200 to 500 buildings for sale, still so at year 60 with nobody playing. One rich owner fell from $351M to $126M between years 31 and 49. The other lost 42% in two years and recovered.
- **On both, big choices rarely come to you.** You wait for them, or hunt for them in tables. In Great City the wait is filled with cards that need no answer: 75 tenant bankruptcies in two years.
- **The best late-game moves are hidden or broken.** Tearing down and rebuilding what you own, taking over a rival, and raising a large fund all exist. Each has a problem that keeps players away from it.

## What has been fixed

| Finding | Status | Fixed in |
|---|---|---|
| Bug 1, takeover terms $0 at first | Reproduced. The desk waits for the engine, and Buy is off until it answers. The same fault gave every yearly goal picked the wrong goal, due in month 0; opened counters at $0; set custom build grades to nothing; and broke "No TI, lower rent". All fixed, and a check keeps it out (`test/click-reads.mjs`) | #1983 |
| Bug 2, no confirmation | Fixed | #1983 |
| Top 10 item 3, Firms for sale | Built: City, Competitors, Firms for sale | #1983 |
| Bug 5, a firm's page disagrees | Fixed: building types read what stands there now, and the banker's offer shows today's asking price, which is what is charged | #1983 |
| Bug 7, the Deals badge | Fixed: Deals opens on the tab the badge counts, every visit | #1983 |
| Top 10 item 1, what could replace a building | Built: a standing building's Build tab has the study, and Market, Land lists the ones that pay. In the Town at year 50 it lists 29 of 109. No engine change was needed | #1983 |
| Top 10 item 5, debt turning | Built: Capital, Debt, Next 3 years | #1983 |
| Top 10 item 8, buildings as groups | Built: search by address, district or tenant, then select what is shown and set auto-lease, list, take off the market, sell as a package or borrow together. Selling a package could not be done at all in the desktop app: ticking a building reset the page | #1985 |
| Bug 4 and top 10 item 2, bankruptcy cards | Fixed: a card only for a tenant that pays 10% or more of all your rent, the rest in one line of news a month | #1986 |
| Bug 6, builder names | Fixed: the founder's full name once the plain names are taken, then two partners' | #1986 |
| Bug 3 and top 10 item 9, a fund that fails with no warning | Fixed: in Open items from a year before, with your share due, the date and what you are short. Short, it stops the clock | #1988 |
| Take private, the cash needed | Fixed: short of money, the terms were up to 88% too high. They now say what the closing takes with its loans. A refused loan did not come up again in 2,300 closings; if one does, that building takes the next lender's loan or closes in cash | #1988 |

## How it was played

- Town (678 lots) and Great City (4,352 lots), both Young town, town number 7. Never Manhattan. Runs are named by their market number, such as 12007. y20 means year 20.
- **By bot:** `tools/late/rich.mjs` builds and sells until it is worth $40M, then builds, buys and keeps. It borrows about 55% and uses only actions the screens offer. Auto-lease is on, which removes most small leasing decisions.
- **Starting cash:** $2.5M for Town 4242 and 31337. $20M, the most the setup page offers, for Town 12007 and both Great City games, so that they were rich by year 20.
- **By hand:** saves loaded through the game's own Import button into the real page, on the real engine. 25 months from year 20 and 24 from year 50 (Town 12007), 24 from year 35 (Town 4242), and in Great City 4242 24 from year 20, 23 from year 35 and 24 from year 50. In Great City I mostly answered what came up and did not go hunting.
- **Control:** Town 12007, Town 4242 and Great City 4242 with a player who does nothing.
- There is no Godot here, so the map was blank. Speed was not judged.

## A month at year 50

**Town** (12007, January 2050). Net worth $404M, 84 buildings, rank 9 of 15. You press Advance. A card says a tenant paying 0% of your rent has gone bankrupt. You press OK. The list on the left shows loans that will renew by themselves. The Market page has two lots, both marked "Does not pencil". You press Advance again.

**Great City** (4242, January 2050). Net worth $779M, 270 buildings, rank 26 of 69. You press Advance, then OK on three or four bankruptcy cards. 200 to 500 buildings are for sale, but only about a quarter ask as much as 1% of what you are worth. Failed loan tests take cash each month without asking. In 24 months cash went from $31.8M to under $1M, and nothing on the way asked me for a plan.

What came up without going looking:

| | Town, y20 | Town, y35 | Town, y50 | Great City, y20 | y35 | y50 |
|---|---|---|---|---|---|---|
| Months played | 25 | 24 | 24 | 24 | 23 | 24 |
| Buildings owned | 41 | 33 | 84, then 130 | 125 | 269 | 270 |
| Leases to approve | 3 | 0 | 4 | 2 | about 9 | 7 |
| Offers to buy from you | 1 | 0 | 1, plus bids on one I listed | 1, for six buildings | 0 | 0 |
| First looks at a building | 5 | 2 | 0 | 20 | 7 | 4 |
| Whole firms offered to you | 1 | 1 | 0 | 0 | 0 | 1 |
| Loans to buy or make | 0 | 0 | 3 | 3 | 3 | 0 |
| **Decisions a month** | **0.4** | **0.1** | **0.3** | **1.1** | **0.8** | **0.5** |
| Cards with nothing to decide | 2 | 1 | 5 | 15 | 9 | 75 |

**The best moments**

- Year 20: an offer 91% over appraisal for a small shed from a builder.
- Year 20: a rival's board offering its whole firm for $20.4M.
- Year 50: buying The Delancey Trust, 46 buildings, for $283.8M in one click. It took all the cash and most of the credit line. Then nothing followed from it. No integration, no reaction from rivals, no trouble with lenders.

**What can still hurt you**

- **Town: not much.** Net worth does fall: 12007 dropped 10% or more five times after year 15, 20% at worst, and 4242 dropped 27% once. No rich Town game had a forced sale.
- **Great City: debt, slowly.** 12007 fell 64% from year 31 to 49. When I played 4242 passively from year 35, 83 of 269 buildings broke loan terms within two years and cash ran out. That is a real late-game fight, and the game hardly says it has started. Even so, no building was taken in any run.
- Failed loan tests are paid from cash without asking: $2.7M in one month in the Town at year 20.
- Nearly all of a fall lands in January, when buildings are appraised. The middle January moved net worth 4% to 9%, the worst 34%. Other months moved it 0.3% to 0.5% (known: "January's value jumps").

**What money can't buy**

- Buildings in a Town, once listings dry up. Owners you ring do name a price, but want a middle of 36% to 51% over appraisal at year 50.
- Building land. In the Town 4 empty lots of 678 are left by year 35. In Great City at year 36, 14 were for sale and one paid to build on.
- Any say in the city. You can appeal a tax bill or contest a landmark. Elections, taxes, stations and parks happen to you.

## The numbers

Listings are counted once a year and averaged over the decade. Rows are the Town unless marked.

| Listings | Years 1-10 | 11-20 | 21-30 | 31-40 | 41-50 | 51-60 |
|---|---|---|---|---|---|---|
| 12007, rich player | 48 | 35 | 25 | 5 | 3 | 5 |
| 12007, nobody playing | 51 | 26 | 22 | 17 | 11 | 7 |
| 4242, rich player | 49 | 28 | 23 | 5 | 4 | 18 |
| 4242, nobody playing | 50 | 32 | 26 | 12 | 31 | 42 |
| 31337, rich player | 61 | 33 | 13 | 6 | 2 | 4 |
| **Great City** 12007, rich player | 305 | 263 | 243 | 287 | 284 | |
| **Great City** 4242, rich player | 528 | 354 | 275 | 232 | 314 | |
| **Great City** 4242, nobody playing | 531 | 342 | 303 | 250 | 321 | 345 |
| **Great City** 4242, asking 1% or more of the player's worth | 315 | 184 | 118 | 75 | 100 | |

The Town market thins with or without a player. In 4242 it partly came back after year 40, more so with nobody playing. Great City never dries up.

| Sales a year, all owners | First 20 years | 20 to 35 | 35 to 50 | 50 to 60 |
|---|---|---|---|---|
| 12007 | 84 | 34 | 4 | 6 |
| 4242 | 72 | 30 | 12 | 26 |

| Rich player, Town 12007 | Year 10 | 20 | 30 | 40 | 50 | 60 |
|---|---|---|---|---|---|---|
| Net worth | $34M | $103M | $110M | $179M | $404M | $539M |
| Cash | $4M | $8M | $8M | $47M | $83M | $193M |
| Your share of floor space | 1.9% | 5.9% | 8.1% | 8.7% | 12.4% | 14.5% |
| Largest firm's share | 12% | 19% | 26% | 31% | 31% | 35% |
| Largest firm's net worth | $279M | $602M | $897M | $1.8B | $3.3B | $5.8B |
| Firms alive | 42 | 35 | 25 | 16 | 14 | 12 |
| Rank | 11 of 43 | 10 of 36 | 14 of 26 | 12 of 17 | 9 of 15 | 9 of 13 |

| Rich player, Great City 4242 (12007 in brackets) | Year 10 | 20 | 30 | 40 | 49 |
|---|---|---|---|---|---|
| Net worth | $62M ($156M) | $163M ($311M) | $298M ($326M) | $602M ($251M) | $695M ($126M) |
| Buildings owned | 17 (81) | 125 (192) | 216 (259) | 266 (300) | 268 (299) |
| Your share of floor space | 0.6% (1.6%) | 2.2% (3.3%) | 3.6% (3.9%) | 4.0% (3.9%) | 3.7% (3.5%) |
| Largest firm's share | 2% (3%) | 5% (8%) | 7% (13%) | 10% (14%) | 9% (18%) |
| Largest firm's net worth | $210M ($364M) | $444M ($1.4B) | $929M ($2.7B) | $2.3B ($5.5B) | $6.2B ($10.8B) |
| Firms alive | 149 (144) | 143 (132) | 121 (93) | 89 (72) | 74 (60) |

| New floor space in the Town, thousand sf | 1-10 | 11-20 | 21-30 | 31-40 | 41-50 | 51-60 |
|---|---|---|---|---|---|---|
| 12007, rich player | 917 | 1,030 | 1,055 | 335 | 249 | 119 |
| 4242, rich player | 757 | 1,191 | 843 | 593 | 857 | 434 |

**Do rivals still matter?** As a scoreboard, yes: in the Town the leader stays 6 to 69 times your size. As opponents, it depends. In Great City they still bid, buy and build around you. In the Town less and less: they hold what they have, rarely sell, and rarely buy. Every living firm in Town 12007 (14 of 14 at year 50) would sell itself whole, most at net worth and some at up to 23% over what their buildings are worth less debt.

**Does the skyline stagnate?** In 12007, yes: 14 buildings of 15 floors or more after 60 years, tallest 35 floors, and building nearly stops after year 30. In Town 4242 it keeps growing, to 37. Great City never stops: 100 to 181 such buildings by year 49, the tallest 56 to 64 floors.

**Do prices drift somewhere silly?** Mostly no.

- After inflation, rents, wages and building costs move slowly.
- Odd: office cap rates in 12007 climb to 13% to 15%, with or without a player. One 274,000 sf office earning $17.3M a year was valued at $100.9M, a 17% cap.
- Odd: over 60 years the Town's floor space rises 47% to 69% while population moves between down 12% and up 13%, and vacancy stays normal. Not explained.

**Do goals run out?** The yearly goals don't quite: 4 of 7 were still open at year 60. But they are small beside a $500M firm ("Deliver five buildings"). Milestones do. In 12007 nothing was reached between year 27 and year 50.

## Why the Town's market stops

Not settled. What was measured, and what it suggests:

**Confirmed: in the Town, firms keep buildings far past the plan on their own page.** Middle time a building has been held:

| | Says it holds | Town 12007, y50 | Town 4242, y50 | Great City 4242, y50 |
|---|---|---|---|---|
| Syndicators | about 5 years | 33 years | 26 years | 11 years |
| Merchant builders | about 1 year, "builds to sell" | 28 years | 37 years | 2 years |

**Confirmed: cash piles up.** Firms in Town 12007 held $4.9B of cash against $5.9B of buildings at year 50. Seven of 14 had more cash than buildings. One pension fund had $205M of buildings and $972M of cash. In Great City 4242 it was $6.7B against $62.6B. In `payout.rs:99`, cross-border investors, private operators and merchant builders pay out nothing. Pension and core funds pay at most three months of income a quarter, so money from a sale can stay put for good.

**Confirmed: few new firms in the Town.** 3 were founded in 12007 from year 40 to 50, against 53 from year 10 to 20. Great City 4242 founded 150 from year 25 to 35.

**Suspected: a small town runs out of different opinions.** With 14 firms, a seller finds nobody who will pay more than it thinks keeping the building is worth. Fewer sales mean fewer new funds, and funds with an end date are the ones that must sell. One line makes waiting free: in `firmplans.rs:349`, `sell_years`, a firm past its planned hold always gets "at least one more year". That line runs in Great City too, where sales go on, so it cannot be the whole cause.

It also closed the fund market to me. In December 2050 my $498M raise was shelved because "investors are not backing property funds right now", and $5M of legal fees was gone.

## Bugs found on the way

1. **Takeover terms show $0 the first time (confirmed, twice).** City, Competitors, a firm, Take private, Calculate terms. The first click shows price $0, costs $0, premium down 100%, and "Buy for $19.41M" is live. The second click shows the truth: $32.4M needed. `TakePrivateDesk.tsx:113` keeps the placeholder answer it gets while the engine is still working.
2. **A $283.8M takeover has no confirmation (confirmed).** Selling a $2M shed has one.
3. **A fund can fail with no warning (confirmed).** I paid $1.84M to raise $184.5M. 14 months later it did not close, because I had $4.1M in cash and needed $5.5M. The only word was one line of news. Nothing was in Open items before or after (`fundraise.rs:107`).
4. **Bankruptcy cards ignore your size (confirmed).** A $167M firm was stopped for $9K a year of lost rent, a $539M firm for $84K, "0% of your rent roll". In Great City from year 50 there were 75 such cards in 24 months. The card shows if the tenant had 20% of its building, whatever that is of the whole (`leasingmonth.rs:507`).
5. **A firm's page disagrees with itself (confirmed).** Okonkwo Builders: "Land 6, Industrial 2" beside a list with five apartment buildings. The same building is Retail in one table and Apartments in the next. The offer was $20.39M on one page and $19.41M on another, same month.
6. **Great City runs out of builder names (confirmed).** By year 50 rivals are called "Builder No. 503".
7. **The Deals badge says 1 and opens on "No open deals" (confirmed).** The offer is under Your sales.

## Top 10 improvements

Ranked by how much they'd make a player keep going, against the effort. All but one deepen something already in the game.

| # | Change | Why | Effort |
|---|---|---|---|
| 1 | **Show what could replace a building you own.** Today the Build tab says only "New construction requires vacating and demolishing the building". Let the study run on a standing building, counting buyouts, the loan and lost rent. List the best on the Land page | At year 50 in the Town, the engine's own plan cleared its hurdle on 41 of my 84 buildings, and no screen said so. This is what real owners do when land runs out | Small to medium |
| 2 | **Cards and Open items that grow with you.** Judge a card by your whole rent roll, not one building. Group the rest in one monthly line | 75 empty cards in two years bury the few that matter. One rule in `leasingmonth.rs:507` | Small |
| 3 | **Fix the takeover desk.** Right numbers on the first click, a confirmation, and a "Firms for sale" list with price, buildings and cash needed | The biggest thing a rich player can do is broken on the first click and buried in a table. 14 of 14 Town rivals and 50 of 68 in Great City would sell at year 50 | Small |
| 4 | **Keep a small town trading.** Trial two real mechanisms, one at a time, over 60 years on both map sizes: firms past their hold take the best real bid unless a fresh plan beats it, and firms return sale money they do not reinvest, on the terms their kind of investor really has (with sources) | The root of the empty Town. Would bring back listings, bidding and new funds. Fourth only because the cause is not proven | Medium to large |
| 5 | **Tell a big owner when debt is turning.** One view of the next three years: loans due, what they would renew for, loans near their limits, cash after paying for it all | Great City's real late-game fight. I went from $32M to nothing in two years with no warning beyond a red mark | Medium |
| 6 | **Make a takeover an event.** Lenders must agree to take on the loans, some tenants and partners can leave on a change of owner, a rival can top your bid | It is the best late decision and has no second act. Uses lender limits, consents and bidding already there | Medium |
| 7 | **Longer goals from records already kept.** Biggest owner of a district, buildings of yours still standing after 25 years, a fund returned at a profit, top investor rating, coming through a slump without losing a building | 23 years passed with no milestone. Legacy without heirs | Small |
| 8 | **Run 100 buildings as groups.** Filter and tag the Portfolio, then refinance, sell or set policy for a group | The list has no search or filter, and a rich Great City owner has 270 buildings | Medium |
| 9 | **Warn before a fund closes.** An Open item with your share due and the date, and a way to set the cash aside | $1.84M and $4.98M lost in two tries. The top investor rating needs a returned fund, so this is the late game's ladder | Small |
| 10 | **A voice in the city.** Offer land or money for a station or park near your buildings. City Hall already has votes, budgets and civic works. Your share decides if it is funded | Late money meets a real choice, and neighbors gain too. Real owners do this through development agreements | Medium to large |

**Tearing down, tested.** The two Town games were replayed from year 35 with a bot that also rebuilds its own buildings. At year 55 it was worth $596M against $549M (12007) and $129M against $98M (4242). Two games are too few to be sure, but it does not cost money and it gives the player something to do. That bot read a study the screens don't show.

## Against real owners at this scale

| Real owners deal with | In the game | Gap |
|---|---|---|
| Lenders | Strong: tests, sweeps, renewals, limits per borrower | Problems are paid off automatically until the cash is gone, so trouble arrives late and quietly |
| Investors | Strong: record, rank, funds | Fund raising can end with no warning |
| Large projects | Good Build desk | Land runs out and rebuilding is hidden |
| Reputation | Tracked for investors and lenders | Little to spend it on once it is high |
| Big tenants | Largest was 4% of rent in the Town at year 50, 1% in Great City at year 35 | No anchor tenant is ever fought over |
| City politics | Elections, budgets, civic works | You can only watch |
| Staff | None for the player | The owner's decision (firms only), so not suggested |
| Legacy | Record page and nicknames | No long goals. Heirs are ruled out |

Major shocks are switched off for now (the owner's decision, December 2026). That also makes the late game calmer than it was built to be.

## Not certain

- Three Town markets and two Great City ones are a small sample, all on one map seed. All three Towns dried up. Neither Great City did. Nothing was tested between the two sizes.
- Great City with a rich player was stopped at about years 49 and 52. Only the run with nobody playing reached 60.
- The two Great City players split: one kept growing, one shrank for 18 years. Part of that is the bot's borrowing.
- The bot is a careful owner, not the best possible one.
- The causes marked suspected were read in the code, not proven by a trial fix.
