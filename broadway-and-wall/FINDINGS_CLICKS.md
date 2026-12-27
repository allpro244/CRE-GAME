# Click counts: the jobs a player does most (December 2026)

Report only. No game code, tests or settings were changed.

## Short version

- Most jobs are already short. Buying at the asking price is 4 clicks, listing a building 4, refinancing 3.
- The biggest waste is in small things that repeat: advancing the month, countering a tenant, reading loan terms one lender at a time.
- With 38 buildings, tenant letters are the largest job by far. Auto-lease already removes nearly all of them in 3 clicks, but nothing on the letter says it exists.
- Several events that cost money are not announced. In the test, a $422K deposit and a $178K loan paydown both went with no card and no message.

## How it was measured

- The page was built from `main` at c440e31 and driven in Chromium at 1920x1080 with real mouse clicks. The real Rust engine ran behind it, through a small stand-in for the desktop shell kept outside the repo.
- **Small book:** City, Young town, $2.5M, nothing inherited. Played by hand and by a card-answering script for 32 months, up to 6 buildings.
- **Large book:** Town, $20M, 4 inherited. Cash was set to $120M and 34 buildings were bought at once by script, which gave 38. Then 26 months were played by click.
- **Counts over 10 years:** both games were then run on for 96 months, logging every letter, request, offer and loan coming due. The game raised these. They are scaled to 120 months.
- **Counts marked "a"** are my assumptions, because the player decides how often to do them: 15 purchases, 60 listings opened, 10 counters from sellers, 10 comparisons, 5 building jobs, 5 or 15 sales, 10 or 60 asking rent changes, 40 or 120 looks at Open items.
- **Letters countered** are put at 1 in 5. In the 26 clicked months of the large book it was 8 of 38.
- A click is one mouse press. Dragging a slider counts as one. Counts start from the map unless stated.

## The jobs

Counts are for a small book of 5 to 6 buildings, then a large book of 38.

| Job | Clicks now | Clicks after | Times in 10 years, small / large | Clicks saved, small / large |
|---|---:|---:|---:|---:|
| Advance one month | 1 | 0, one key | 120 / 120 | 120 / 120 |
| Choose a loan, reading every lender's terms | 7 | 1 | 15 / 15 a | 90 / 90 |
| Look at a listing and go back to the list | 2 | 1 | 60 / 60 a | 60 / 60 |
| Counter a tenant's letter, to the end | 5 | 2 | 5 / 36 | 15 / 108 |
| Set one building's asking rent | 7 | 5 | 10 / 60 a | 20 / 120 |
| List, sell and close a building | 10 | 8 | 5 / 15 a | 10 / 30 |
| Answer a seller's counter from Deals | 3 | 2 | 10 / 10 a | 10 / 10 |
| Compare two buildings for sale | 5 | 4 | 10 / 10 a | 10 / 10 |
| Buy a lot and start a building | 10 | 9 | 5 / 5 a | 5 / 5 |
| Refinance, from Capital | 3 | 3 | 5 / 7 | 0 / 0 |
| Buy at the asking price, first loan offered | 4 | 4 | 15 / 15 a | 0 / 0 |
| Sign or decline a letter as offered | 1 | 1 | 20 / 138 | 0 / 0 |
| Check what needs attention and open it | 2 | 2 | 40 / 120 a | 0 / 0 |
| **Total** | | | | **340 / 553** |

Three things to know when reading it:

- **Auto-lease is separate.** All letters on the large book cost about 318 clicks in 10 years. With auto-lease on for all buildings, 3 letters came in 24 months in place of about 35. That is about 20 clicks in 10 years, the 3 to switch it on included.
- **The advance saving is a click turned into a key press,** not work removed. Space already plays a month a second, and Y and N already skip ahead.
- **Checking attention saves no clicks.** The gain there is that you would see it at all.

### What else each job took

| Job | Path now | Screens | Scrolls | Typed | Cards | Numbers to remember |
|---|---|---:|---:|---:|---:|---|
| Advance | Advance | 0 | 0 | 0 | 0 | None |
| Buy at asking | Market, row, Offer, Close | 2 | 0 | 0 | 0 | None. Close is below the fold at 1600x900 |
| Choose a loan | One click per lender to see its term, and fixed or floating | 1 | 0 | 0 | 0 | The last lender's all-in rate and terms |
| Seller's counter | Deals, Open, Accept | 2 | 0 | 0 | 0 | None. 1 click if you are still on the page |
| Counter a letter | Counter, move rent, Send, OK, Sign | 0 | 0 | 0 | 3 | None |
| Asking rent | Portfolio, row, Rents, Asking rent, -5, -5, Set | 2 | 0 | 0 | 0 | None |
| Asking rent, from the vacant list | Leasing, Vacant, row, Open building, Rents, Asking rent, -5, -5, Set (9) | 3 | 0 | 0 | 0 | Vacant space, once the list closes |
| Refinance | Capital, Refinance, Refinance (3), or Portfolio, Actions, Refinance, Refinance (4) | 1 to 2 | 0 to 1 | 0 | 0 | None |
| List | Portfolio, Actions, List for sale, Market | 1 | 0 to 1 | 0 | 0 | None |
| Sell | Review bids, Decide later, then Review bids, Accept, Sign contract, Close | 1 | 0 | 0 | 6 | None |
| Compare | Market, star, star, Shortlist, Compare | 1 | 0 | 0 | 0 | None |
| Build | Market, Land, lot, Approach owner, Buy, Build, use, Enter market study, Use market figures, Break ground | 3 | 0 | 0 | 0 | Which use suits the lot |
| Attention | Map, row | 1 | 0 | 0 | 0 | None |

Waits: nothing but the month itself. Speed was not judged.

Advancing, letters, buying, asking rent, refinancing, listing and comparing were repeated on the large book. The clicks were the same, plus one scroll to list a building. Closing a sale, answering a seller from Deals, reading every loan and the building job were counted on the small book only.

## Top 10 changes

| Change | Fixed in |
|---|---|
| 1. Contracts announced, and not put off past the closing | #1975 |
| 2. The month's own message | #1975. It failed in the desktop app too: the page asked the engine and read the answer before it came. The year's review, a goal met and what a year did were lost the same way |
| 3. A loan test that takes cash | #1975 |
| 4. Open items on every page | #1975 |
| 5. A tenant countered at market in one press | #1979 |
| 6. Auto-lease named on the letter | #1979 |
| 7. Each loan's terms in the lender list | #1978, #2028 |
| 8. Asking rent on the Vacant list | #1976 |
| 9. One card for new bids | #1979 |
| 10. A key for one month | #1977. Next and Previous on a listing: #2000 |
| Accept and Walk away on the Deals row; Compare as soon as two are starred | #2028 |
| Sorting: Capital loans, Portfolio returns, Industries | #1976. Building sites: #2000 |
| Escape on the Actions menu, All lots for sale | #1976 |
| Not built: a filter on Portfolio for warnings or one type, and sorting Rankings | Low value |

1. **Announce contracts, and stop their row being snoozed past the closing date.** Confirmed.
   - A seller took a standing offer, the deposit was paid, and only a row in Open items said so. On a second deal the contract ran out and $422K went. No card, no message.
   - The contract row sits under Notices, not "Answer by", and offers "Snooze 3 mo" when closing is 1 month away. The engine gives the row no last month, so the page treats it as undated.
   - Fix: give contract rows a last month to act, and show a card when an offer is accepted and in the last month to close.
   - Files: `engine-rs/src/attention.rs` (`contract:` row), `src/ui/docket/build.ts` (`snoozeUntil`), `src/ui/panels/modals.tsx`.
2. **Bring back the month's own message.** Confirmed in the cloud, worth one check on the desktop app.
   - The code writes "Feb 2000, cash +$20K" and the first new item after each month. I watched every message for 4 months. Cash moved by $870K or more in three of them, and it never appeared.
   - Likely cause: the message is built from two engine reads (`monthCashBit`, `attentionItems`) that give an empty answer the first time they are asked, and nothing asks again.
   - Files: `src/state/store.ts` (`advanceOne`), `src/iface/runtime.ts`.
3. **Say when a loan test takes your cash.** Confirmed.
   - $178K of my cash paid down the $221K loan on 143 State St, with a page open. It was only a news line and a row on the map's list. An earlier fix added the row (PLAYTEST_UI I2), but pages cover it.
   - Fix: a card for any paydown over 5% of cash. The next test over 5% of cash should also count in "Next due", which today shows a loan 11 months off and skips a $166K test next month.
   - Files: `engine-rs/src/month/playerloans.rs`, `src/ui/nextDue.ts`.
4. **Show Open items on every page.** Confirmed.
   - The list is on the map only. Someone who advances from Portfolio or Leasing never sees it. Rent relief requests and unasked offers have no card either, so all they show is a number beside Deals. The large book got 22 requests and 10 such offers in 8 years, and one request in the small book lapsed unseen.
   - Fix: an "Open items 4" button in the top bar that drops the same list over any page. Send the loan test and lease expiry rows straight to the loan or lease, not to a map card.
   - Files: `src/ui/TopBar.tsx`, `src/ui/docket/Docket.tsx`, `src/ui/docket/build.ts`.
5. **Shorten the tenant counter from 5 clicks to 2.**
   - Add "Counter at market" to the letter, beside Counter. Put the tenant's final terms and Sign or Decline on the reply card. Today the reply has only OK, and a second card then asks the question.
   - Files: `src/ui/panels/modals.tsx`, `src/ui/panels/LoiNegotiate.tsx`.
6. **Offer auto-lease on the letter.**
   - One line from about 10 buildings up: "Let auto-lease answer letters like this". It should open Policy, not switch it on: turning it on answers waiting letters at once, and Rent floor starts Off.
   - Files: `src/ui/panels/modals.tsx`, `src/ui/panels/HousePolicyDesk.tsx`.
7. **Show the loan's terms in the buying file's lender list.**
   - The list gives rate, points and max LTV. One bank can appear three times with nothing to tell the rows apart. The Capital refinance table already shows "5 yr fixed, 1 yr IO", all-in rate and net cash. Use those columns in both building files.
   - Files: `src/ui/panels/file/Buy.tsx`, `src/ui/panels/file/Debt.tsx`, as `src/ui/panels/RefiDesk.tsx` does.
8. **Let the Vacant list set the asking rent.**
   - Add an Asking rent column, with -5, +5 and Set on the row. The list shows average and market rent but not the asking rent, the one figure you control. 260 Milk St asked $26.71 against a $16.61 market and part of it had sat empty for 2 years 7 months.
   - Known: the default asking rent being far from market (PLAYTEST_UI M5). The owner chose to leave the default alone, so this only makes it visible.
   - Also open the building when a row is clicked. Today it closes Leasing and shows a map card, and Back then goes to a bare map.
   - File: `src/ui/panels/LeasingPage.tsx`.
9. **Merge the two bid cards.**
   - Each month with new bids shows "Bids received", then a second card with the same bid and the real figures. Drop the first when the second is coming.
   - Files: `src/ui/panels/modals.tsx` (`AlertModal`, `DecisionModal`).
10. **Add a key for one month, and Next and Previous on a listing.**
    - Space plays, Y is a year, N is the next decision. The most used button has no key. It should do nothing while a card is open.
    - On a building for sale, Next and Previous should follow the list's own order and filters.
    - Files: `src/ui/RightPanel.tsx`, `src/ui/Shortcuts.tsx`, `src/ui/panels/file/Buy.tsx`, `src/ui/panels/MarketPage.tsx`.

Smaller ones in the table: Accept and Walk away on the Deals row (`DealsPage.tsx`), Compare as soon as two are starred (`MarketPage.tsx`), "Use market figures" offered before the study is opened (`file/Build.tsx`).

The Build desk asks players to write their own market study on purpose (`ui-revamp/BUILD_DESK_PLAN.md`), so nothing here fills it in for them. The use picker could mark the use the Land list already recommended, which today has to be remembered.

## Other things found

**Disabled buttons that don't say why**

- No serious case on the six desks. Most have a hover text or a line beside them.
- "Set asking rent" is grey until you change the rent, with no hint.
- The + on Size limit and the Previous button on All buildings are grey with no hint. Both are at the end of their range.
- Buttons inside building files were read in the code, not all seen on screen.

**Events that need action but aren't announced**

- An accepted offer, and a contract about to run out (change 1).
- A coming loan test and the cash it takes (change 3).
- Rent relief and give-back requests, and unasked offers (change 4).
- Talks that end because the listing ran out or someone else bought. Four of six did so within 3 months, as news only.

**Dead ends**

- The Actions menu on Portfolio stays on screen after Escape. Escape closes the page behind it and leaves the menu floating over the map and over the next page. File: `PortfolioPage.tsx` (`RowMenu`).
- Leasing, Vacant: a row leads to a map card, and Back does not return to the list (change 8).
- Market, Land: "All lots for sale" opened every building for sale, with lots mixed in. The link does save a lot filter, but For sale had been opened earlier and did not pick it up. File: `MarketPage.tsx` (`allLots`).

**Tables that should sort or filter**

- Capital, Loans: no sorting. With 20 loans you would want maturity, rate and DSCR.
- Market, Land, Building sites: no sorting by price, size or residual. Fixed in #2000.
- Portfolio, Returns to date: no sorting by return.
- Portfolio, main table: it sorts, but cannot show only buildings with a warning, or one type.
- City, Industries (24 rows) and Rankings (33 rows): no sorting. Low value.

**Noise**

- Each purchase adds up to 3 rows about itself to Open items.
- After 34 purchases in one month, 9 of the first 10 rows were brokers' "first look" notices listed under "Answer by". Buying that fast is not normal play, so treat the size of it as **suspected**. The rows do not fold together or give a price.

**Suspected, not proven**

- On this machine a letter's card could appear well after the month did, and Advance still worked in between. A fast player might advance past a letter. Check on the desktop app.
- The asking rent panel said a typical tenant values one office at "$0.00/sf".

## Not covered

- Picking buildings on the city, the hover card and walking. The city was not drawn here.
- Build desk pictures and dragging the roof.
- Funds, partners, workouts, private lending, joining lots, buying a rival and selling a package.
- Speed of any kind, and the Manhattan map.
- The desktop app itself.
