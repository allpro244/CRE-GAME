# Broadway & Wall played by 24 people: what to fix first

## What became of them (29 December 2026)

**All 174 board entries (the 169 findings, some split in two) are fixed.** 18 workers did it, seven testers then played the result by hand, and more repair jobs took what those testers and the owner, playing, found. Per finding: `node broadway-and-wall/docs/many-players/fix/board.mjs`. What was left is in `TODO.md`. The rest of this page is as it was found on 27 December.

**What the owner asked for while playing (28 and 29 December):** building starts the day you click, for you and for competitors, with no plans to file (#2188, #2202); appraisals once a year; the DSCR of last month; every page of the interface simpler, with one typeface in five sizes and charts before figures (`ui-revamp/DECLUTTER.md`, #2190 to #2211); a listing that stays for sale until you sell or withdraw it (#2212).

**What it did to the towns.** 12 Towns played by nobody, 15 years each, before the run (`01c2da8`) and late in it (`47fb1b8`, before the last 14 and before building started at once), yearly averages of years 2 to 15:

| | Before | After |
|---|---|---|
| Shops that renew | 75.8% | 81.9% |
| Offices that renew | 66.6% | 69.1% |
| Buildings sold | 24.8 | 24.6 |
| Listed at a time | 13.6 | 12.9 |
| Building starts | 6.84 | 7.05 |
| Firms failed | 3.04 | 2.95 |
| Largest firm's share | 22.5% | 19.0% |
| New loans | 36.6 | 43.3 |
| Failed loan tests | 3.16 | 4.10 |
| Forced sales | 3.46 | 4.50 |
| Worth of a building, a square foot, inflation taken out | $319 | $319 |

Worse: more loan tests fail and more sales are forced (that rise could be luck, 6% odds). Shop space in trades the town has too much of drifts further by year 10 (2.52% to 3.04%).

**The last tester** played 17 years from $2.5M: better to play than its fault lists suggest, about four stops a year, and would play again with $5M or an early fund. At $2.5M one falling building decides too much.

## As found

27 December 2026. Findings only: no game code was changed. Tested on main at `9f7c0cb` (#2126). #2127 and #2128 landed during the test and were not played.

24 agents each played their own town by clicking the real page, 1 to 25 game years each. 12 agents who had not played then tried to prove every finding wrong on fresh games. 3 readers (a designer, a real estate professional, a fan) ranked what was left on their own.

**Result: 169 confirmed, 12 not repeated, 9 on purpose.**

- **To fix one:** take its key and search `docs/many-players/FINDINGS_DETAIL.md` for `## KEY`. Each entry has the steps, seeds, picture, cause and smallest fix. Read only that entry.
- **Hurt x often:** each 1 to 5, set by the checker, not the player.
- **Players were not told each other's findings**, so "who hit it" is a fair count.
- **The page ran without the 3D city behind it.** Nothing here is about the map, looks, camera, speed or the Windows app.
- The known list (`docs/many-players/KNOWN.md`) went to every player so nobody reported it again. What the owner has on hold is left out.

## The ten changes that would improve the game most

| # | What is wrong | Who hit it (of 24) | The fix | Job |
|---|---|---|---|---|
| 1 | **The clock runs past the things you would act on.** Next decision ran 24 to 36 months in one press. 30 of 31 dated tenant requests lapsed inside one, and 21 of 28 recessions began with no stop. Big tenants leave, plans get approved and jobs go late without a word | 8: newcomer, real estate pro, careful landlord, developer, lazy player, forecasts, recession, boredom | Stop on those events and once each January. Say on every stop why it stopped. Keep a row in Open items for large empty space. Keys: SKIP, NO-LEAVING-NEWS, NO-APPROVAL-NEWS, NO-BTS-NEWS, NO-SUBFAIL-NEWS, RELIEF-REFUSED | medium |
| 2 | **The loan page hides what can sink you.** At purchase you never see the lender's minimum DSCR, the first test date or the cost to repay early. 47 of 77 purchases opened on a losing loan when one that earned would close | 6: newcomer, heavy borrower, first ten minutes, recession, words and layout, boredom | Add those three rows. Open on the cheapest loan the player can close, and say why it was picked. Show the credit limit after closing. Keys: LOAN-MIN, LISTING-LOAN, PRESELECT-a, PRESELECT-b | small |
| 3 | **You learn what a building would sell for only after you buy it.** Best bids come in 7 to 23% under appraisal, and the page before buying shows only the appraisal. The broker's estimate can also be badly wrong: 'No buyers now' on buildings that then drew bids | 6: fixer, dealmaker, raider, very rich player, forecasts, realism | Correct the estimate first, then show it with its usual range on the buying page and in a firm purchase. Keys: BESTBID-a, APPRAISAL-GAP-a, APPRAISAL-GAP-b | small |
| 4 | **Creditors take your best building for almost nothing.** A hole of $5K to $25K costs $130K to $410K. A debt free building worth $1.40M went for $23K, and the creditors relisted it at $1.40M the same month | 3: heavy borrower, bad player, money exploits | Take the building that best clears the debt after loans, tax and costs. Set a price floor. Pay the owner what is left over. Keys: SEIZE-FREE, SEIZE-a, AUCTION-BILL | medium |
| 5 | **Repairs promise gains that never arrive, and losses never cut tax.** 33 buildings: $13.2M spent, $15.7M of further gain promised, about none in the appraisal a year later. The money spent is left out of cost. A year that lost $502K on sales still paid $152K of tax | 7: newcomer, careful landlord, heavy borrower, fixer, bad player, first ten minutes, boredom | Show the change to expect in the next appraisal beside the gain. Mark which parts pay. Count parts in cost, and set losses on sales against gains. Keys: WORKS-GAIN, WORKS-LOSS-a, COST-BASIS, TAXLOSS | medium |
| 6 | **Letters and offers act on the wrong lease, or vanish.** When a tenant leaves, open renewal letters point at the wrong tenant: signing one can rewrite another tenant's lease. Awaited counters disappear, declining a bid throws away the backup buyer, and failed fund raises vanish | 8: careful landlord, heavy borrower, fund manager, dealmaker, bad player, very rich player, forecasts, leasing | Store the tenant itself in the letter, not its place on the list. Keep other bidders' dates. Keep the backup. Show a card when a raise fails. Keys: TWO-LETTERS, COUNTER-GONE, BACKUP, FUND-DIES, OVERLET | medium |
| 7 | **Renewals have one right answer: ask for the most.** Of 186 extreme counters, 9 lost the tenant. A tenant paying far over market always signs a long extension at close to its old rent. New terms start the day you sign, not when the old lease ends | 6: real estate pro, careful landlord, breaker, realism, leasing, boredom | Make the risk of losing the tenant grow past its limit. Cap extensions at what it would take in a renewal. Start new terms when the old lease ends. Print space given back. Keys: ASK-MOON, EXTEND, COUNTER-FINAL, RENEWAL-DAY, RENEWAL-BUMP, RENEWAL-HALF | medium |
| 8 | **The Build desk plans with the wrong dates and sometimes the wrong building.** Opening and lease up dates leave out the 19 months of approval. Best size named a small losing scheme where flats would make far more | 7: real estate pro, developer, bad player, very rich player, forecasts, realism, words and layout | Add approval as the first row and shift the dates. Compare every allowed use at its own best height. Keys: APPROVAL-DATES, ADVICE-USE-a, ADVICE-USE-b, LEASEUP | medium |
| 9 | **Lenders have holes a careful player lives in.** A bank that refuses you lends on the same buildings as a portfolio. A lender you handed a building back to lends again next month. Mezzanine ignores the price paid. A lender's lot falls 1.5% a month with no floor | 5: heavy borrower, developer, bad player, money exploits, recession | One credit rule for every product. Size mezzanine on the lower of price and appraisal. Set a floor under a lender's lot. Keys: FACILITY, MEZZ, WALKAWAY-a, LENDER-LOT, CREDITOR-CLOCK | medium |
| 10 | **Rich or steady players have nothing left to want.** 42 of 138 firms in default could not be bought because of one building under construction, however large the firm. Others go for 5% of their ask. The rich player scored 5 with a target firm and 1 without | 5: raider, lazy player, recession, rival watcher, boredom | Let a buyer take over live jobs and their loans, with a fair price floor. Add player picked long goals, tracked each January. List what each firm did with you. Keys: TAKEOVER-BLOCK, TAKEOVER-PRICE-a, WATCHLIST-a, NO-MEMORY, FAILED, IDLE-SAFE | large |

## Every confirmed bug, worst first

| Key | What is wrong | Who hit it | Hurt x often | Job |
|---|---|---|---|---|
| APPROVAL-DATES | Before the city answers, the Build desk's opening and lease up dates leave out the 19 months of approval | developer, bad player, forecasts, realism, words and layout | 4 x 5 | medium |
| FAILED | Firms that closed debt free, paid out, merged or retired are all shown as "Failed" | raider, recession, rival watcher, boredom | 4 x 4 | small |
| COST-BASIS | Replaced parts are left out of Cost and of History, so gains, and the taxable gain on sale, are overstated | fixer | 3 x 5 | medium |
| BACKUP | Declining an offer, or a counter that fails, also throws away the backup buyer shown beside it | heavy borrower, dealmaker, bad player | 4 x 3 | small |
| BESTBID-a | The broker's best bid can be wildly wrong, even 'No buyers now' on a building that then draws bids | very rich player, forecasts, realism | 4 x 3 | small |
| FUND-DIES | A fund raise that fails at closing just vanishes: no card, no message on any page, and credit is not used | fund manager, bad player, very rich player | 4 x 3 | medium |
| ADVICE-USE-a | Best size can name a small losing or weak building where flats would make many times more | developer, very rich player | 4 x 3 | medium |
| FUND-WINDUP | A fund that ends any amount under 1.00x is marked as a forced sale and lender's loss, even with no loans | fund manager, breaker | 4 x 3 | medium |
| TAXLOSS | Losses on sales never reduce tax: a year that lost $502K still paid $152K of income tax | heavy borrower, bad player | 4 x 3 | medium |
| FLATS-ASK | Asking 20% more for apartments makes renewing households pay far less than market | breaker | 4 x 3 | small |
| BESTFINAL | A buyer's 'Best and final' does not end talks: the seller just counters, or reopens next month | dealmaker | 3 x 4 | small |
| BROKER-UNDONE | Hire for all leasing brokers falls back to 0 within a month, and nothing says so | lazy player | 3 x 4 | small |
| MARKETBOX | After a "1 yr" jump the Market box labels many months of change as "1 mo" | newcomer | 3 x 4 | small |
| RENEWAL-DAY | A renewal's new rent, free months and smaller space start the day you sign, not when the old lease ends | real estate pro | 3 x 4 | medium |
| TEST-DATE | Capital gives the wrong date for a loan's DSCR test and says no paydown is needed below the minimum | words and layout | 3 x 4 | small |
| SEIZE-FREE | Creditors can take a debt-free building for the size of your overdraft, 1% to 4% of its appraisal | money exploits | 5 x 2 | medium |
| TWO-LETTERS | When a tenant leaves, open renewal letters point at the wrong tenant: doubles, dead buttons, wrong lease rewritten | forecasts | 5 x 2 | medium |
| GHOST | A tenant that has signed at a rival's new building can still be extended, or asks for its old space again | real estate pro, careful landlord | 3 x 3 | medium |
| CASHBAR-a | One construction or works payment is averaged and shown as a monthly cash drain that will empty the credit line | very rich player | 3 x 3 | small |
| CASHBAR-b | Top bar cash flow subtracts construction loan interest that the loan's own reserve is paying | developer | 3 x 3 | small |
| CASHBAR-d | Paying down the credit line sets off a low cash warning while $2.4M of credit is free | newcomer | 3 x 3 | small |
| RECORD-SITE | A building site held 2 years is scored as a big loss because the money spent building is left out | words and layout | 3 x 3 | medium |
| SITE-AS-LAND | A half built building counts as bare land in a takeover but at cost on the balance sheet | raider | 3 x 3 | medium |
| STANDING | Standing order to replace parts stops at one dear part and never does the cheap ones behind it | lazy player | 3 x 3 | small |
| COUNTER-GONE | Countering a second bidder can make the first one's awaited answer vanish without any result | leasing | 4 x 2 | small |
| CREDIT-A-a | A shop with no cash, big losses and negative net worth is still rated credit A on the buy page | real estate pro | 4 x 2 | small |
| DOUBLECLICK | A double click on Borrow can take a second loan at another bank, with full recourse | breaker | 4 x 2 | small |
| FOUNDER | After a change of boss the page names the new boss as founder; builders show absurd staff numbers | raider, rival watcher | 2 x 4 | small |
| OWNER-SAYS-a | An owner says 'Call me in Feb 2001' but the page will not let you ask until Mar 2001 or much later | fixer, dealmaker | 2 x 4 | small |
| ASK-TWICE | The letter card's 'asking' rent is not the asking rent shown on the building page | leasing | 2 x 4 | small |
| BANKFILTER | The market filters 'With bank loan' and 'With any loan' always keep the same buildings | first ten minutes | 2 x 4 | small |
| EFFECTIVE-RENT | Effective rent shows above asking rent with "-4.0% concessions" when rents are falling | lazy player | 2 x 4 | small |
| ESC | Escape in the Facts drawer of a building you do not own closes the whole page | first ten minutes | 2 x 4 | small |
| EXT-LOWER | Extend early cuts rents already below market, while the page says below-market rent stays | breaker | 2 x 4 | small |
| OFFER-17-a | A lease offer at your own asking rent can be shown as up to 17% over asking | fixer | 2 x 4 | small |
| RENEWAL-BUMP | A renewed lease's yearly raise comes on the old lease's anniversary, often within months of signing | breaker | 2 x 4 | medium |
| LOT-PRICE | Press List straight after typing a high price and it lists at a hidden cap, about twice your cost | bad player, money exploits | 3 x 2 | small |
| BOOKS-a | Buying with your fund books its half of the price as a gain on "Sales against appraisal" | numbers | 3 x 2 | small |
| FORECLOSE-DATE | The red line says a lender forecloses within 1 month, for many months, while the building says up to a year | heavy borrower | 3 x 2 | small |
| FUND-SHARE | You must have cash for the whole signing bill on a building the fund half owns, though the fund then pays its share | fund manager | 3 x 2 | medium |
| LEASEHOLD | Leaseholds: value stops at $0, some that earn show $0, cannot be listed, and show a cap rate before ground rent | money exploits | 3 x 2 | medium |
| NEW-OLD-PARTS | Some new buildings by competitors carry the worn condition of the building they replaced | real estate pro | 3 x 2 | small |
| OWN-MARKET | With a raised asking rent, the letter card calls your own price 'market' | breaker | 3 x 2 | small |
| REFI-APPRAISAL-a | Refinancing in the lender's yearly appraisal month keeps the old value, so a new loan can start in breach | recession | 3 x 2 | small |
| SALEPAGE-b | Package sale cap rate multiplies one month's free rent by 12, so it reads far too low | dealmaker | 3 x 2 | small |
| TAKEOVER-PRICE-c | "Left after closing" can read minus $60M on a firm purchase that then goes through | very rich player | 3 x 2 | small |
| BOOKS-c | Books show a "Your fund" loss from the first day, before any fund exists | words and layout | 2 x 3 | small |
| FUND-FNF | Friends' money paid back still counts as 'In your deals' until the whole fund is wound up | fund manager | 2 x 3 | medium |
| OFFER-17-b | A page says a space cannot be let, yet the appraisal adds a large sum for letting it | fixer | 2 x 2 | medium |
| OWNER-SAYS-b | Private owners say 'We only just bought it' about buildings the page says they have held 16 to 38 years | dealmaker | 2 x 2 | small |
| PASTDUE-b | A cash sweep caused by loan to value is explained in To do with a DSCR that passes | heavy borrower | 2 x 2 | small |
| OVERLET | A letter still offers 4,559 sf when only 2,106 sf is left, and signs for the smaller space without saying so | careful landlord | 3 x 1 | small |
| SALEPAGE-a | Opened in the month you buy, the sale page shows the wrong equity, a 0.00x multiple and an investor hit | dealmaker, money exploits | 2 x 1 | small |
| COUNTER-LOW-a | On lots priced under about $10K, offering the full ask can be answered with a higher price | newcomer | 1 x 2 | small |
| CURE-b | Mezzanine loans say interest only until a date years after they mature | money exploits | 1 x 2 | small |

## Every confirmed exploit, worst first

| Key | What is wrong | Who hit it | Hurt x often | Job |
|---|---|---|---|---|
| ASK-MOON | Countering a renewal with the highest rent possible almost never loses the tenant | breaker, leasing | 3 x 5 | medium |
| CLOSEMARK | After one low offer, the 'Est. close' mark shows almost exactly the least the seller will take | dealmaker | 3 x 5 | small |
| EXTEND | Tenants paying far over market always sign a long early extension at close to their old rent | real estate pro, careful landlord, leasing, boredom | 4 x 3 | medium |
| MEZZ | Mezzanine on a building just bought ignores the price paid, so debt can pass the price and cash comes back | heavy borrower, money exploits | 4 x 3 | medium |
| TAKEOVER-PRICE-a | A firm one month late on its loans often sells for 5% of its asking price, and nothing says so | raider | 4 x 3 | small |
| PARKING | Some lots are priced as if their car park earned nothing, so a $5K lot can take about $53K a year | developer, bad player | 4 x 2 | medium |
| FACILITY | Banks that decline you on your credit record still lend on the same buildings as a portfolio facility | heavy borrower | 4 x 2 | small |
| LENDER-LOT | A lender's lot is cut 1.5% a month with no floor, so it can ask far under its debt and its worth | developer | 4 x 2 | medium |
| LANDSALE | A few buildings can be bought and their land sold the same day for more than the whole price paid | money exploits | 3 x 2 | small |
| STALE-ASK | A listed building can fill up and be worth far more while its ask stays put or keeps falling | dealmaker | 3 x 2 | small |
| WALKAWAY-a | Hand back buildings and the same lender lends again next month; the debt cleared is never taxed | recession | 3 x 2 | medium |
| ASK-SPIKE | Raising all asking rents for one month lifts some renewal letters; a big rise loses others | timing exploits | 2 x 2 | small |
| CREDITOR-CLOCK | One month with cash at zero or above restarts the creditors' six-month countdown | bad player | 2 x 2 | small |
| DROP-BROKER | Dropping the broker on signing day cuts the commission on a pre-lease from 6% to 4% | timing exploits | 1 x 1 | small |

## Feels fake, worst first

| Key | What is wrong | Who hit it | Hurt x often | Job |
|---|---|---|---|---|
| LEASEUP | The desk's lease up time is far too long for most small shops and sheds, and does not separate good from bad | real estate pro, developer, very rich player, forecasts, realism | 3 x 4 | medium |
| DEAD-FUNDS-a | Closed end funds keep buying after their buying period, and some after the fund has ended | rival watcher | 3 x 4 | small |
| TAKEOVER-BLOCK | One building under construction makes a whole firm, however large, impossible to buy | raider | 3 x 4 | medium |
| SEIZE-a | Creditors take your most valuable building over a small hole and sell it for just the debt on it | bad player | 5 x 2 | medium |
| OVERASK-a | Estate sales tagged 'Motivated seller' ask 14 to 54% over appraisal | real estate pro, recession | 3 x 3 | small |
| BOOKS-d | Net worth ignores a signed sale price, so closing a sale books a loss already known | fund manager | 3 x 3 | medium |
| FROZEN-BID-a | A bid on your marketed building is never raised when it renews, even if the firm would now pay more | dealmaker | 3 x 3 | small |
| LOWDEBT-b | In Great Cities some listed companies end up with a few lots and most of their worth in cash | rival watcher | 3 x 3 | medium |
| NEWSHOPS-b | New tenants ask for a rent cut a month or two after signing, and the $8,000 fee usually beats the cut | careful landlord, bad player, boredom | 2 x 4 | small |
| RELIEF-FEE-a | Granting rent relief costs at least $8,000 in legal fees, usually more than a year of the relief itself | bad player, leasing, boredom | 2 x 4 | small |
| RIVAL-FLIP-a | The firm that just sold you a building often bids to buy it back, at 20 to 30% less | dealmaker | 2 x 4 | small |
| TIES | After best and final, the top two bids match to the dollar in about half of all rounds | dealmaker | 2 x 4 | small |
| NEWSHOPS-a | New shops that fail young nearly all fail in month 6 or 7, because none is allowed to fail sooner | careful landlord, realism | 3 x 2 | medium |
| LOWDEBT-a | In a Great City about four in ten low debt firms carry far more debt than their target | rival watcher | 2 x 3 | medium |
| OVERASK-c | Owners in loan trouble refuse, or name a price typically 20 to 60% over appraisal | recession | 2 x 3 | medium |
| RECORD-STEPS-b | Investors ignore how your running fund is doing until it is wound up | fund manager | 2 x 3 | small |
| DEAR-LOANS | Pension funds and insurers with unused bank credit ask you for small loans at 11 to 13% | rival watcher | 2 x 2 | small |
| FUND-DEFAULT | Friends and family offer their full money for a new fund while your loans are in default | bad player | 2 x 2 | medium |
| BESTBID-b | A buyer can cut an accepted bid by any amount; one cut 61%, but large cuts are very rare | very rich player | 2 x 1 | small |
| OPPOSITE | A tenant asking for lower rent can at the same time ask to take more space | leasing | 2 x 1 | small |

## Missing, confusing, boring or ugly, worst first

| Key | What is wrong | Who hit it | Hurt x often | Job |
|---|---|---|---|---|
| APPRAISAL-GAP-a | Best bids come in about 7 to 23% under appraisal, and the likely bid is shown only after you buy | fixer, dealmaker, forecasts | 4 x 5 | small |
| LOAN-MIN | The loan page at purchase never shows the lender's minimum DSCR, its test date or the prepayment penalty | heavy borrower, first ten minutes, recession | 4 x 5 | small |
| LISTING-LOAN | A listing often shows only the dearest loan, at a loss, while cheaper loans would earn | words and layout | 4 x 5 | small |
| SKIP | Next decision runs one to three years past lapsing tenant requests, big notices and recessions | newcomer, careful landlord, lazy player, recession, boredom | 4 x 4 | small |
| NO-LEAVING-NEWS | Big tenants give notice or sign elsewhere without a stop, and empty space drops off Open items | real estate pro, careful landlord, boredom | 4 x 4 | medium |
| NO-APPROVAL-NEWS | City approval of your plans never stops the clock and Portfolio still says Draft plan | developer, forecasts | 4 x 4 | small |
| WORKS-GAIN | Gain after cost on replacements never shows up in Value: the appraisal rises by about the bill and no more | careful landlord | 4 x 4 | medium |
| WORKS-LOSS-a | Parts past due notice and To do line give one cost and never say which jobs pay and which lose | newcomer, first ten minutes, boredom | 3 x 5 | small |
| WORKS-HIDDEN-a | Before buying, a page with the rent roll open shows one lump for repairs, not what each part costs or earns | fixer | 3 x 5 | medium |
| RENEWAL-HALF | A renewal card does not say the tenant is giving back part of its space | real estate pro, realism, boredom | 4 x 3 | small |
| LOAN-FIGS | DSCR and LTV for one loan differ between pages because the labels do not say which sum is used | newcomer, heavy borrower, lazy player, first ten minutes | 3 x 4 | medium |
| ECONWORD | "Expansion" and "peak" follow past town jobs, not property, and nothing on screen says so | newcomer, recession | 3 x 4 | small |
| ADVICE-USE-b | A lot for sale shows only the game's one scheme; you cannot try your own design before buying | developer | 3 x 4 | medium |
| DECLINE-COST | When a tenant leaves at lease end you pay a large make-ready bill that no screen names | bad player | 3 x 4 | small |
| FUND-NEXT | The game sells you a second fund with a closing date it cannot meet until the first fund is wound up | fund manager | 3 x 4 | small |
| FUND-WARN | Selling a fund building never shows its equity multiple or what the sale does to your investor record | fund manager | 3 x 4 | medium |
| NAMES-b | Refinance says "Max LTV 89%: lends up to 99% of value", and counts loans as lenders | words and layout | 3 x 4 | small |
| NO-MEMORY | A firm's page does not show your offers, refusals or talks with it | rival watcher | 3 x 4 | medium |
| PRESELECT-a | The loan page can open on the dearest loan, at a loss, with no reason, when a cheaper one also closes | newcomer | 3 x 4 | small |
| RELIEF-FEE-b | A tenant's request for relief shows no sign of how likely it is to fail and no link to its accounts | leasing | 3 x 4 | small |
| RELIEF-REFUSED | Auto-lease grants or refuses tenants' rent cuts for you, and no setting or total says so | lazy player | 3 x 4 | small |
| SHED-LAND | Land per buildable sf for sheds counts lots priced for other uses, and land rose 1.8 to 7 times in 6 years | realism | 3 x 4 | small |
| SLIDER | Moving the asking rent slider does not update how many tenants would sign until you press Set | forecasts | 3 x 4 | medium |
| WATCHLIST-a | Firms to watch lists the biggest firms and almost never one that is in trouble | raider | 3 x 4 | small |
| BOOKS-b | "Sales against appraisal" shows a loss on a building you only just bought | first ten minutes, breaker | 2 x 5 | small |
| AUTOPAY-GAP | Automatic payment set to 'Pay it' lets a loan default over a 2% gap in value with $17.8M available | lazy player | 3 x 3 | small |
| IDLE-SAFE | In a small town, holding five buildings and doing nothing gives a slow, uneventful climb | lazy player | 3 x 3 | small |
| LOAN-SWAP | The debt fund's quote prints a minimum DSCR at closing of 1.00x that it does not apply | timing exploits, recession | 3 x 3 | small |
| NO-SUBFAIL-NEWS | A subcontractor failure is listed for one month only and usually does not stop the clock | developer | 3 x 3 | small |
| RENEW-CASH | The cash a loan renewal is said to need can jump tenfold as it nears, with no range or warning | forecasts | 3 x 3 | medium |
| RIVAL-NEWS-b | A firm in trouble offers you a building, but Open items calls it only 'A broker's first look' | raider | 3 x 3 | small |
| VALUE-LIST-a | All buildings: Value is a guess shown as fact and jumps when you see the rent roll | fixer | 3 x 3 | small |
| WATCHLIST-b | A firm can read Healthy within months of a default while it has almost no cash | raider | 3 x 3 | small |
| WORKS-HIDDEN-b | The conversion study is blank while the building has a loan or is over 20% let | fixer | 3 x 3 | medium |
| PRESELECT-b | Closing with the credit line can leave it over its limit, and the page does not warn first | newcomer, boredom | 4 x 2 | medium |
| APPRAISAL-GAP-b | A firm's 'Net to its owners, sold individually' counts appraisals, not what bidders would pay | raider | 4 x 2 | medium |
| CURE-a | 'Cure $138K' on a matured loan does not end the default, and the Cure button keeps the old price | breaker | 4 x 2 | small |
| NO-BTS-NEWS | A build to suit tenant signs with a start deadline and no message, open item or stop | developer | 4 x 2 | small |
| POOL-LOAN | The lender table for one loan on many buildings hides how little some lenders will lend | very rich player | 4 x 2 | small |
| VALUE-MOVE-a | A fully let building lost a third of its value in one January and the game says only "Market" | real estate pro | 4 x 2 | medium |
| WORKS-LOSS-b | Tax appeals are offered that cost more than they can save even if won | newcomer, first ten minutes | 2 x 4 | small |
| CASHBAR-c | Top bar cash flow leaves out interest earned on cash, and its hover does not say so | first ten minutes | 2 x 4 | small |
| COUNTER-FINAL | A modest counter on a renewal often returns a final offer at exactly the rent first offered | boredom | 2 x 4 | small |
| NAMES-a | The same thing goes by several names: worn parts, buying criteria and the 10-yr rate | words and layout | 2 x 4 | small |
| NARROW-b | The "List at" button on the sale page sits on top of the rows behind it | words and layout | 2 x 4 | small |
| NARROW-d | At 1600x900 the Market card can cover the left end of the map toolbar | newcomer | 2 x 4 | small |
| RECORD-STEPS-a | A sale's score jumps at hidden multiples: 0.97x costs 27 points, 1.01x earns 7, and 1.15x earns no more | fund manager | 2 x 4 | small |
| RIVAL-NEWS-a | The competitor construction card does not name the builder, and rivals' troubles are not told | rival watcher | 2 x 4 | small |
| SEED-WEALTH | The same town opens 2 to 3.5 times dearer or cheaper by hidden chance, with the same starting cash | realism | 2 x 4 | small |
| PASTDUE-a | The 3 year loan forecast says no loans are due while loans past due are owed now | heavy borrower, breaker | 3 x 2 | small |
| RIVAL-DEADLINE | Countering one bidder cuts the other bidders' deadline to this month, with no warning | careful landlord, leasing | 3 x 2 | small |
| SCORE100 | Firms tie at 100.0 and are ranked by a rule the page never gives, which can hold you a tier down | fund manager, very rich player | 3 x 2 | small |
| AUCTION-BILL | A foreclosed building sold for more than its loan still bills you, and the card never says why | heavy borrower | 3 x 2 | small |
| BOOKS-e | Lost purchase deposits are counted as G&A and have no line anywhere in Books | breaker | 3 x 2 | small |
| CARDS-a | A big, thinly funded firm gets one card per failing loan, up to 15 in a row | very rich player | 3 x 2 | medium |
| LOW-OFFERS | A few renewals come in at half the market rent, with no reason and the wrong main button | leasing | 3 x 2 | small |
| FUND-QUIET | The card that ends your fund leaves out its multiple, yearly return, fees and your promote | fund manager | 2 x 3 | small |
| HISTORY | The firm's History lists deals and milestones but not lost tenants or loan paydowns | lazy player | 2 x 3 | small |
| LENDER-NOTES-b | A lender with a loan for sale is listed as "Not selling" just below | words and layout | 2 x 3 | small |
| NARROW-a | At 1280x720 the Leasing Vacant list can run past its frame, and tab counts do not match lists | words and layout | 2 x 3 | small |
| NARROW-e | On a building's refinance card the declined lenders table is cut off at 1600x900 | heavy borrower | 2 x 3 | small |
| SLIDER-STEP | The counter's rent slider moves in 25 cent steps and starts off the tenant's offer, coarse for cheap space | leasing | 2 x 3 | small |
| START-HERE-b | Start here says buy 3 yr or more of lease left, but the list cannot filter on it | first ten minutes | 2 x 3 | small |
| TAKEOVER-PRICE-b | Nobody ever bids against you for a whole firm, even one offered at a deep discount | raider | 2 x 3 | medium |
| VALUE-LIST-b | A building's Facts drawer gives a second NOI, cap rate and appraisal that differ from its page | first ten minutes | 2 x 3 | small |
| WORKS-LINES | A part's gain changes when another part is started, sometimes from loss to gain, and nothing says why | fixer | 2 x 3 | medium |
| DEAD-FUNDS-c | A firm with no buildings and in default is still shown raising tens of millions | rival watcher | 2 x 2 | small |
| EMPTY-ADVICE-a | An empty floor worth $0.00/sf to tenants still gets the advice to lower the rent | fixer | 2 x 2 | small |
| LENDER-NOTES-a | Lending standards shows a note up to two years old, written as if it were happening now | recession | 2 x 2 | small |
| TWO-RANKS-b | Loan test lines can fill most of a big firm's Recent activity, one line per loan | rival watcher | 2 x 2 | small |
| VALUE-MOVE-b | One building shows two very different land values, $3,064 and $4,998 per sf | real estate pro | 2 x 2 | small |
| TWO-RANKS-a | The firm page gives last January's rank with no date, beside a live count in the top bar | rival watcher | 1 x 4 | small |
| LOTS-COMPANY | A company offer counts bare lots as buildings, quotes an old price and opens the list, not the firm | dealmaker, boredom | 3 x 1 | small |
| STALE-SALE | A buyer that cannot pay on a signed contract walks free, and the card looks like a new offer | developer | 3 x 1 | small |
| NARROW-c | Open items shows about three entries on a small screen and does not say how many are below | words and layout | 1 x 3 | small |
| CREDIT-A-b | A failing firm's asking price can come to more than the listed prices of everything it owns | real estate pro | 2 x 1 | small |
| SAVENAME | A very long save name pushes all Load and Delete buttons off the page; small windows cut boxes off | breaker | 2 x 1 | small |
| INHERITED-a | Setup says each inherited building has a loan of about 35%, but some have less or none | words and layout | 1 x 2 | small |
| FIRM-OFFER | An offer for a firm below its spare cash is blocked with a message about a building, not the price | money exploits | 1 x 1 | small |
| INHERITED-b | A big listing promises savings "with your others" in a district where you own nothing | first ten minutes | 1 x 1 | small |

## What three readers said, each alone

**Designer: why someone would stop playing.** 1. The clock swallows years, and the big events in them. 2. The figures you act on do not come true, or two pages disagree. 3. The first purchase can be a trap the page does not explain. 4. Leasing is the most common job, and most of it has one plain answer. 5. Once you are stable or rich, there is nothing left to want.

**Real estate professional: what feels fake.** 1. Distress is priced backwards: small debts take your best building for almost nothing, while estates ask over the odds. 2. Lenders do not protect themselves or remember who burned them. 3. Tenants renew as if they had no other choice. 4. The bidding room gives itself away: final is not final, bids do not rise, and top bids tie. 5. Capital spent and money lost do not count for tax.

**Fan of the genre: additions worth 20 more hours.** 1. Ambitions: pick a long goal in this town and be measured on it. 2. Real raids: buy a large firm with its loans and its half built jobs, against another bidder. 3. Fight for your tenant when a rival courts it. 4. Firms you follow, with a history between you. 5. Your plan for a deal: write it before you bid, get marked on it after.

All three put these in their ten: stop the clock for large tenant news, show the full loan before closing, make creditors fair, give renewals risk, correct the broker's best bid and show it before buying. The top ten above is built from those, the hurt and often scores, and how many players hit each.

## Fun: do not break these

1. **Best and final on your own sale.** One press, real tension, a clear result. 50 Assembly St: the top bidder could not raise the money, the second dropped out, the third bought it. Dealmaker, timing exploits, developer, boredom.
2. **The Build desk, floor by floor.** It shows what each extra floor adds or loses. The developer cut a tower from 30 floors to 18; the very rich player called it the best page in the game. Plan vs actual after opening was praised by four players.
3. **Trouble you can see coming.** The loan test warned months ahead with the exact sum, then was paid from the player's own cushion (515 The Parade). Careful landlord, real estate pro, timing exploits, recession.
4. **The default page.** Cure, extension and deed in lieu side by side, each with its price. The lazy player's first real decision. Heavy borrower, bad player, breaker, recession, lazy player.
5. **Several tenants after one space.** Best figures in green, their books one click away. Holding out can lose them all. Leasing, newcomer, careful landlord, dealmaker.

Also liked: the reason each lender gives for its loan size, net worth change by cause in Books, raising a first fund, and reading which firm is weak.

## Looks odd but is on purpose

- **APPROVAL-SAME:** City approval is a flat, free, certain 19 months for every size and use
- **COUNTER-LOW-b:** Sellers often take a first offer 4% under the ask at once, but not on every seed
- **WALKAWAY-b:** A deed in lieu clears a full recourse loan with nothing owed, and the page says so
- **AUTO-RENEW:** Automatic renewal picks by spread over benchmark, so it can take a fixed loan at a higher rate
- **WORKS-RENO:** Full renovation costs about three times the parts for about a third more rent, and never beats them in small towns
- **ONE-LENDER:** Cordage has no limit on one borrower; the rules table and its own page both say so
- **COC:** Buying page cash on cash leaves out upkeep and added G&A, and lists both nearby
- **CARDS-b:** The central bank card always stops the game, even when little change is expected
- **STRANDED:** An offer that strands space says Leased after 100%, but the same card warns how much is left unleasable

## Not repeated, so dropped

- **MARKET-RENT:** The default asking rent sits above the shown market rent, mostly for industrial space, but not by 55%
- **EMPTY-TOWER:** New buildings are not generally worth twice their cost empty, and filling them does add value
- **EMPTY-ADVICE-b:** Space asked under market does draw offers; the 32 months empty were offers not signed
- **FLATS-23:** Flats let 23% under asking in a recession: one save only; the usual gap is about 10% in all years
- **LATE-WALL:** A rich firm could still buy two mid sized firms; only the four biggest were out of reach, on price
- **SHOP-RENT:** The desk's shop rent is usually close to what new shops sign, but it can sit far above the leases listed beside it
- **START-HERE-a:** The Start here advice did not lead to bad first purchases
- **DEAD-FUNDS-b:** Paying nearly double the next bid happened once; the usual gap is about 5%
- **RIVAL-FLIP-b:** Rivals who lost a building to you do not normally bid far more for it afterwards
- **SEIZE-b:** A creditors' sale does not generally beat the open market; more often it brings less
- **FROZEN-BID-b:** Ignored off-market offers do not climb every month: over a year they drift up or down
- **OVERASK-b:** Motivated sellers who are not estates do ask less than the appraisal

## Seen once, not checked

- Numbers player: income tax is never explained on any page. In 2003 it was 56% of income before tax, because repairs are added back.
- Numbers player: the cash flow statement for 2001 leaves out a construction payment made at the year's end.
- Money exploits player: one page error in January 2004 when a sale offer lapsed ("Cannot read properties of undefined (reading 'price')"). Two tries to repeat it failed.

## What nobody managed to test

- The 3D city, looks, camera, walking, photos, speed and the Windows app
- Joining lots and assembling sites
- Buying a loan in default and foreclosing on a rival
- Buying a very large firm (blocked: see TAKEOVER-BLOCK); one large firm was bought
- A fund run to its end date with promote paid, clawback, or a manager removed by investors
- A tax free exchange (1031) followed to the end, except where it happened by itself
- Ironman and Sandbox, City and Metropolis sizes (checkers used City for a few repeats)
- Vacating a building by buying out its tenants
- Standing orders for repairs, building managers and pre built suites over many years
- Very large tenants: the biggest lease argued over was about 13,000 sf

## The players

Fun is the player's own score for each year, 1 to 5. "Reached" and seeds are in each diary.

| Player | Town, seeds (map / market) and how it ended | Years scored | Fun, average | Fun by year |
|---|---|---|---|---|
| [newcomer](docs/many-players/diaries/p01-newcomer.md) | Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001, start $2.5M. Diary closed Jan 2017 (year 18): net worth $6.75M, rank 11 of 18, median competitor $22.30M. One more Next decision press ran it to Feb 2018: net worth $6.89M. | 17 | 2.6 | 4 1 1 4 4 5 3 2 2 2 1 2 1 4 4 3 2 |
| [real estate pro](docs/many-players/diaries/p02-broker.md) | Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002, $10.00M start. Last date Oct 2015 (month 189, Year 16). End net worth $44.19M, cash $2.76M, rank 44 of 122 by net worth. | 16 | 3.3 | 5 3 4 4 1 1 5 3 3 4 3 4 1 4 4 3 |
| [careful landlord](docs/many-players/diaries/p03-careful.md) | New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003, $5M start. Played to Nov 2020 (month 250, year 21). Net worth $13.45M, last rank seen 7 of about 20 (leader about $120M in 2017). Debt about $4M on $17M of buildings, $1.58M cash, 96% let. | 20 | 3.0 | 4 1 3 1 2 5 3 4 2 3 3 4 4 3 5 4 2 2 3 2 |
| [heavy borrower](docs/many-players/diaries/p04-borrower.md) | Wendmarsh Head, Town, map seed 41004, market seed 71004, $5M start. Life 1 ended in game over in Feb 2005 at -$384K, rank 28 of 28. Life 2, restarted from Jan 2000 on the same seeds, was played to Feb 2015 (month 181): cash $13K, net worth $2.69M, rank 16 of 29, 3 buildings, $5.04M debt. | 15 | 3.3 | 4 4 4 4 3 2 5 3 2 4 3 4 3 3 2 |
| [developer](docs/many-players/diaries/p05-developer.md) | Kirkmere Landing, Great City, map seed 41005, market seed 71005, starting cash $10M. Played Jan 2000 to Apr 2016 (month 195). End net worth $349.21M. Rank last seen 62 of 117 in early 2009; final rank not read. | 16 | 3.5 | 3 3 2 4 4 4 5 2 4 4 3 4 4 5 3 2 |
| [fixer](docs/many-players/diaries/p06-fixer.md) | Falby Point, Town, map seed 41006, market seed 71006, $5M starting cash. Last date reached Jan 2016 (month 192, 16 full years). End net worth $16.28M, rank 12 of 25. I reloaded once, in Jan 2000, to buy 311 Harbour Ave with cash instead of a loan. | 16 | 3.9 | 4 4 4 3 3 4 4 4 3 5 4 4 3 4 4 5 |
| [fund manager](docs/many-players/diaries/p07-fundmanager.md) | Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007, $10.00M starting cash. Last date reached Jun 2015 (year 16, month 185). End net worth $12.95M, rank 59 of 150. | 15 | 3.6 | 4 4 4 3 4 4 2 5 5 3 4 3 2 3 4 |
| [dealmaker](docs/many-players/diaries/p08-dealmaker.md) | Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008, $5M cash. Last date reached Nov 2014 (year 15). End net worth $5.04M, rank 13 of 25 when last seen in Apr 2014. Low $2.63M in Oct 2002, high $7.03M in Sep 2013. | 15 | 3.2 | 4 3 3 2 4 5 4 3 3 5 3 3 2 2 2 |
| [raider](docs/many-players/diaries/p09-raider.md) | New Mardale, Great City, map seed 41009, market seed 71009, $20M starting cash. Main game played to Dec 2014 (end of year 15), end net worth $941K. Rank last seen 94 of 151 in Dec 2011; I did not note it at the end. Side tests from saves: a second line that kept its cash until 2004, played to Jan 2005 (net worth $24.03M). | 15 | 1.9 | 4 2 2 4 1 3 2 2 2 1 1 1 1 1 1 |
| [lazy player](docs/many-players/diaries/p10-lazy.md) | Quinford Reach, Hamlet, map seed 41010, market seed 71010, starting cash $5M. Main game played to Oct 2024 (year 25): net worth $15.87M, rank 7 of 11. Run on to May 2027 to test one setting: net worth $16.66M, rank 7 of 11. | 25 | 1.4 | 3 2 2 3 2 1 1 1 1 1 1 1 2 2 1 1 1 1 1 1 1 1 1 1 1 |
| [bad player](docs/many-players/diaries/p11-badplayer.md) | Harrport, Hamlet, map seed 41011, market seed 71011, $1M cash, firm Reckless Realty. First try: Jan 2000 to game over in Apr 2003, net worth -$18K, rank 12 of 12. Second line, from my Apr 2002 save and the Jan 2004 autosave: up to $613K in Dec 2009, then game over in Feb 2013, net worth -$37K, rank 10 of 10. About 15.8 years pla | 14 | 3.1 | 4 4 5 3 4 3 2 3 2 2 3 3 4 2 |
| [very rich player](docs/many-players/diaries/p12-rich.md) | New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012, loaded from town-71012-rich-y35 in Jan 2035 with $12.95M cash and $320.47M net worth, rank 2 of 16 (the firm began in Feb 2000 with $20.00M). Last date reached Jan 2050, 15 years played. End net worth $493.55M, rank 5 of 12, cash $106.47M, unused credi | 15 | 3.3 | 4 4 5 4 3 2 4 2 5 3 5 3 3 2 1 |
| [first ten minutes](docs/many-players/diaries/p13-firstten.md) | Four starts. 1) Port Grancott, Town, map 42013, market 72013, $2.5M, reached Jan 2001, net worth $2.45M, rank 14 of 19. 2) Granwich, Town, map 42113, market 72113, $2.5M, reached Sep 2001, $2.68M, rank 25 of 30 when last shown in Jan 2001. 3) Falholm Landing, Hamlet, map 42213, market 72213, $1M, reached Mar 2001, $1.05M, rank 8 | 4 | 2.8 | 2 3 4 2 |
| [money exploits](docs/many-players/diaries/p14-moneyexploit.md) | Vanemouth, Town, map seed 42014, market seed 72014, $10M start. Main line played Jan 2000 to Jan 2010 (120 months), with a second line branched from Sep 2001 to Jul 2003. Best net worth $13.81M (main line, Jan 2005). End net worth $764K in Jan 2010; last rank read was 11 of 28 (Apr 2008), end rank not read. | 10 | 3.0 | 4 5 4 4 2 2 3 3 2 1 |
| [timing exploits](docs/many-players/diaries/p15-timingexploit.md) | Pemberton Trust (firm) on Presdale Neck. Random city, Town, Young town, map seed 42015, market seed 72015, starting cash $10M, no inherited buildings. Played Jan 2000 to Jan 2008 (96 months). End: cash $7.05M, net worth $23.78M. | 8 | 3.6 | 4 3 3 5 5 4 2 3 |
| [breaker](docs/many-players/diaries/p16-breaker.md) | Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016, starting cash $5M, window mostly 900x600. Last date Dec 2007 (month 95, end of year 8). End net worth $2.07M, rank 8 of 16, three defaults on record. | 8 | 3.1 | 4 3 3 4 4 2 3 2 |
| [numbers](docs/many-players/diaries/p17-numbers.md) | Pembwell Ferry (Town, Young town), map seed 42017, market seed 72017, $10M starting cash, 3 inherited buildings. Firm Rutherford Properties. Reached Jan 2005. Net worth $16.76M to $25.67M, rank 10 of 27 to 11 of 29. | 5 | 3.0 | 3 3 4 3 2 |
| [forecasts](docs/many-players/diaries/p18-forecasts.md) | Stanwich, Town, map seed 42018, market seed 72018, $10.00M start, firm Sandiford & Sons. Played Jan 2000 to Jan 2010 (month 120). End net worth $16.23M, rank 11 of 23. | 10 | 3.1 | 4 3 3 4 4 2 4 1 3 3 |
| [realism](docs/many-players/diaries/p19-realism.md) | Salfield Ferry, Great City, map seed 42019, market seed 72019, $20M start. Played Jan 2000 to Jan 2006 (month 72). End net worth $16.99M, rank 27 of 143, cash $7.17M. Second look only: New Sedgworth, Town, map seed 42119, market seed 72119, $20M, Jan 2000, plus the same Town with seven other market seeds, opening page only. | 6 | 3.5 | 3 4 4 3 3 4 |
| [recession](docs/many-players/diaries/p20-recession.md) | Radfield Roads, Town, map seed 42020, market seed 72020, $5M. Last date reached May 2013 (year 14). End net worth $9.18M, rank 15 of 31. Two recessions lived: Mar 2002 to Jan 2003 and Nov 2006 to Jul 2007. | 14 | 3.2 | 3 4 4 4 4 5 4 3 2 3 3 2 2 2 |
| [rival watcher](docs/many-players/diaries/p21-rivals.md) | Harrwick Haven, Great City, map seed 42021, market seed 72021, starting cash $5M, firm Watcher Realty. Played Jan 2000 to Dec 2024 (25 full years). End net worth $12.02M, rank 69 of 147, owning one apartment building, 14 South Packet St. | 25 | 3.6 | 4 4 5 4 5 3 4 4 4 3 3 4 3 4 2 2 3 2 2 4 3 5 4 4 4 |
| [leasing](docs/many-players/diaries/p22-leasing.md) | Chadham Sound (Town), map seed 42022, market seed 72022, $20M start, last date Apr 2004 (month 51), net worth $17.50M (down from $20M). Rank was 2 of 13 in Feb 2000; I did not record the closing rank. 26 buildings, about 48 leases, 108 lease matters decided: about 28 real choices, 75 with one plain answer, 5 that could not be ju | 4 | 3.5 | 4 3 3 4 |
| [words and layout](docs/many-players/diaries/p23-words.md) | Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023, $20M cash, 4 inherited buildings. Played Jan 2000 to Apr 2003. End net worth $26.99M, rank 3 of 25. | 3 | 3.3 | 3 3 4 |
| [boredom](docs/many-players/diaries/p24-boredom.md) | Bramdale Haven, Town, map seed 42024, market seed 72024, $10M starting cash, no inherited buildings, clock on "What you own" except Oct 2005 to Nov 2007 on "Everything". Last date reached Sep 2011 (month 140). Net worth $10.81M, rank 18 of 40. At the end of year 10 (Dec 2009): $9.27M, rank 18 of 46. | 10 | 2.5 | 3 1 3 4 2 3 3 4 1 1 |
