# Trying to break the game, 24 December 2026

Report first, fixes after: the "Fixed in" column says where. The test scripts are on the branch `claude/find-breakages`, in `tools/breakage/`. Each fix has a test in `engine-rs/tests/two_moves.rs`.

**How it was played**

- Generated towns only, mostly Hamlet, the smallest size. Engine at `main` c440e31.
- Random play: a bot that makes every move the screens can send, on ten seeds for 20 years each, with its cash, deeds, leases and loans checked after every move, not only every month.
- The real screens: the page in a browser with the real Rust engine behind it (`tools/breakage/ui.mjs`), clicked by a script and by a random clicker.
- "Hamlet 20261207, market 6" means the town made from map seed 20261207 and the market made from seed 6, started with $20M and four buildings (`inherit: 4`). Months count from 0, January 2000.
- Each fault says whether a player can reach it.

## The short list

| # | Fault | Reachable on screen | Kind | Fixed in |
|---|---|---|---|---|
| 1 | Sell the land under a building, then sell the building at its full price | Yes, done with the real buttons up to the bids | Money from nothing | #PRNUM |
| 2 | Accepting a package bid crashes the engine if two of its lots were joined after listing | Yes, done | Crash | #PRNUM |
| 3 | Sell a joined lot in a package and keep its land in your site | Yes, same steps as 2 | Land counted twice | #PRNUM |
| 4 | A tenant can sign a lease in a building being converted. It pays rent in a building site, then vanishes at opening with its deposit | Yes, also by auto-lease | Lost lease, money with no ledger line | #PRNUM |
| 5 | A building under conversion can back the portfolio loan. It ends up with two mortgages | Yes | Double pledge | #PRNUM |
| 6 | Listing buildings as a package cancels signed sale contracts, free and without a word | Yes, done | Broken contract | #PRNUM |
| 7 | "Call me in undefined 2009" | Yes | Wrong text | Open |
| 8 | An old save is refused with engine text cut off mid word | Yes, done | Unclear message | Open |
| 9 | A broken save file imports as good and shows as "undefined NaN" | Yes, done | Bad list row | Open |
| 10 | Buying out tenants, or signing a lease, can take cash below zero | Yes | Wrong affordability check | #PRNUM |

None of these is in TODO.md, PLAYTEST_BUGS.md or PLAYTEST_RICHES.md. (Bug 2 in PLAYTEST_RICHES.md was also about joined lots, but about their value, and that part is fixed and holds.)

## Confirmed, worst first

### 1. Sell the land, then sell the building for the full price anyway

- **Steps.** Hamlet 20261207, market 6, month 15. 106 Randwich Ave (lot 1000360002), no loan. Open the building's Sale tab. Press "Sell land". Then list the building at its appraised value, wait for bids, accept the best one and close.
- **Expected.** The buyer pays for a building on leased land: a lot less, because $30,469 a year of ground rent comes with it.
- **Actual.**

| | Bid | Cash in from the sales |
|---|---|---|
| Sold whole | $1,222,740 | $1,170,162 |
| Land sold first | $1,212,000 | $1,787,360 |

- That is $617,198 extra, or 53%. On market 5, 51 Beaver St (lot 1000830001) gives $1,248,171 against $1,049,829.
- **There are three separate faults here:**
  1. **Net worth jumps by the whole land price until January.** The appraisal stays at $1,222,740 after the land is gone, so net worth goes up $627,476. The next January it drops to $271,614. In year one, before the first January appraisal, the value falls at once as it should. The random bot saw the same thing on market 26, month 76: net worth from $9.68M to $12.00M in one click.
  2. **Buyers ignore the ground rent at any time.** In month 27, after January put the building at $271,614, I listed it at $979,663. Four firms bid, two of them at the full $979,663.
  3. **The ground lease disappears at the sale.** Once the buyer has the building no ground lease is on record and the trust that bought the land has nothing.
- **Reachable: yes.** On the real screens I pressed "Sell land, net $324K" on 178 Ferry Slip, saw net worth go from $26.84M to $27.17M, listed it and had bids of $456,000 and $451,000 the next month. The acceptance was done on the engine.
- **Where.** `engine-rs/src/actions/leasehold.rs:103` sells the land and leaves `apprV` alone. `engine-rs/src/month/playerloans.rs:154` is the only place that sets it. The firms' view of the building is `engine-rs/src/month/bidder.rs:218`.
- **Fix.** Appraise again when land is sold or bought back. Take the ground rent off the income in the buyers' view. Pass the ground lease to the buyer at closing.

### 2. A package bid crashes the engine after two of its lots are joined

- **Steps.** Own two lots side by side. List them as a package. When a bid arrives, join them ("Assemble"). Accept the bid.
- **Example.** Hamlet 20261209, market 5, $100M start, no buildings, month 4: 186 and 188 Calvert St, bid $31,212.
- **Expected.** Joining is refused while a lot is in a package, or the package counts the site as one deed.
- **Actual.** Joining is allowed. Accepting panics: `called Option::unwrap() on a None value` at `engine-rs/src/actions/portfolio.rs:246`. Selling the site takes the joined lot with it, then the loop looks for that lot's deed.
- **Reachable: yes, done through the page's own actions** with 510 and 524 Assembly St. The Assemble button was on offer with the package listed. The player sees "That did not go through. Press it again." and pressing again does the same. The game could still play the next month. The random bot also hit it by itself on market 24, month 130.
- **Fix.** Refuse to join a lot that is in a package (`engine-rs/src/actions/assembly.rs:128`, beside the check for a listed lot, which works). And drop joined lots from the list in `portfolio_settlement` instead of unwrapping.

### 3. Sell a joined lot and keep its land

- **Steps.** As above, but the package is one of the two lots and some other lot. Join the two, then accept.
- **Example.** Hamlet 20261209, market 5, month 4: package of 188 Calvert St and 159 Denholm St, bid $33,660. Join 186 and 188 Calvert St. Accept.
- **Expected.** Your site shrinks by the 26,567 sf you sold.
- **Actual.** Granite Mutual now owns 188 Calvert St and your site still has all 62,108 sf. It stays that way.
- You cannot sell a joined lot alone ("Sell the whole site"), so only the package route is open. The engine also accepts a package that names an already joined lot. The Portfolio page hides joined lots, so that second way is engine only.
- **Where and fix.** Same as 2. Also refuse joined lots in `list_portfolio` (`engine-rs/src/actions/portfolio.rs:78`).

### 4. A lease signed during a conversion is lost at opening, with its deposit

- **Steps.** Hamlet 20261207, market 5, month 16. 51 Beaver St (lot 1000830001) is empty and has a letter of intent from Kofi's Gifts. Start converting it to apartments. Sign the letter.
- **Expected.** The letter is withdrawn when work starts, as it is for a demolition.
- **Actual.**
  - Signing works and costs $45,841. The message says "51 Beaver St is 100% let".
  - The shop pays rent from month 17 to month 28 while the building is being rebuilt.
  - At opening in month 29 it is gone, on a lease that ran to month 95. No news line.
  - Its $13,704 deposit stays in your cash with no ledger line. This is the only leak the money check found in the random play (markets 3 and 27).
- **Reachable: yes**, and it needs no odd clicks. With auto-lease on, it happens by itself: I converted four empty buildings on markets 5 and 8, and tenants signed at two of them and sent a letter to a third during the work. In the random game on market 27, Water Street Corrugated signed at 116 Long Wharf Rd in month 189, during a conversion, and was wiped in month 197 with a $5,835 deposit.
- **Where.** `engine-rs/src/month/devmonth.rs:397` clears the tenants. `engine-rs/src/actions/dev.rs:556` clears them at the start but leaves the letters. `engine-rs/src/month/respond.rs:129` signs without asking whether work is under way.
- **Fix.** Withdraw letters when a conversion starts. Send none and sign none while it runs. At delivery, return any deposit through the ledger.

### 5. A building under conversion can back the portfolio loan

- **Steps.** Hamlet 20261207, market 5, month 1. Buy out the tenant at 51 Beaver St, start converting it, then go to the portfolio loan and pledge your buildings.
- **Expected.** Not offered. The rule exists the other way round: a pledged building must be released before a conversion ("Release this building from the portfolio facility first").
- **Actual.** It is on the list at its old value of $1,304,562, and Alden lends $974,842 on the pool. A $306,414 construction loan is already on it. At opening in month 14 it gets its own $284,029 mortgage and is still in the pool. Two lenders hold one building.
- **Reachable: yes, done.** On the Capital page, "Choose buildings" offered 403 Cooper Ln the moment its conversion had started.
- Ten of the random games ended with a building in both loans. Those were mostly building sites pledged as lots, which the screen does not offer.
- **Where and fix.** `engine-rs/src/actions/quotes.rs:235` (`pledgeable`) and `engine-rs/src/actions/debt.rs:541` (`open_facility`): refuse a deed with a job on it. `open_facility` checks only that you own the building, so on the engine it also takes lots, listed buildings and buildings in default. The screen filters those.

### 6. Listing a package cancels signed sale contracts

- **Steps.** Sign a sale contract on a building. On Portfolio press "Sell as package", tick that building and another, and list.
- **Expected.** The box is off, or the contract is honoured.
- **Actual.** The contract is gone. No news line, no cost, no mark on your name. On the engine: 131 Larkin St, $1,640,000 contract with Garrison Mutual Life. On the screens I did it to three signed contracts at once (127 Meeting St $2.17M, 73 Park Ave $825K and one more). The only message was "3 buildings listed as a package at $3.00M."
- The Sale tab hides "Delist" once a contract is signed, so this is the way round it: sign, wait, and drop the buyer if the market rises. A buyer who walks away in this game loses a deposit.
- **Where and fix.** `engine-rs/src/actions/portfolio.rs:78` (`list_portfolio` clears `h.sale`) and `src/ui/panels/PortfolioPage.tsx:533` (`blocked`). Refuse a building under contract. `delist` and `listForSale` on the engine have the same gap, with no button for it.

### 7. "Call me in undefined 2009"

- **Steps.** Market 25, month 104: approach the owner of 29 State St (lot 1000230002).
- **Actual.** "No. We only just bought it. Call me in undefined 2009." The same words go in City news. Seen on five of the random games.
- **Cause.** The month is 111.00000000000091. `engine-rs/src/month/stance.rs:189` builds it from years held times 12, and `month_label` (`engine-rs/src/month/econ.rs:681`) has no name for a fraction of a month.
- **Fix.** Round the month at `stance.rs:189` and `:246`.

### 8. Saves from before version 40 are refused with cut off engine text

- **Actual.** "That save cannot be opened: the engine could not open it (rust: prepareSaveForResume: load: a save of version 39 migr)." A save from a newer version says the same thing with 41.
- The refusal itself is right, and the game you were in carries on untouched.
- **Fix.** "This save is from an older version of the game and can no longer be opened." and a second line for newer ones. `engine-rs/src/creation/load.rs:188`, shown by `src/state/nativeLoad.ts`.

### 9. A broken save file imports as if it were good

- **Actual.** A file with the right wrapper but no game in it says "Imported as imported emptystate." and sits in the list as "undefined NaN, None". Loading it is refused safely.
- Files that are cut short, empty, plain text or some other JSON are refused clearly: "Cannot read that file." and "Not a Broadway & Wall save."
- **Fix.** Check the version, month and cash before writing it (`importSaveText`, `src/state/saves.ts`).

### 10. Cash can go below zero on a move that was checked first

Small and it heals at month end, but the check is wrong in each case.

- **Buying out tenants** counts the buyout and not the deposits it hands back. Market 23, month 214: cash from $0.67 to -$9,485 on a move that passed the check. `engine-rs/src/actions/leasing.rs:260`.
- **Signing a lease** can leave you a few hundred to a few thousand dollars under. Market 4, month 9: $0.91 to -$321 after drawing $3,000 on the line.
- **Closing a sale** for less than the loan. Market 22, month 55: $76,859 to -$523,636 with $5.9M still available on the line, which was not drawn.

## Suspected, or engine only

- **A relief request outlives a sale.** If a building sells in the month its tenant asks for rent relief, the request stays up for a building you no longer own until the next month. Answering says "That tenant is no longer on the roll." Harmless.
- **A package keeps a lost building for one month.** If a lender takes a building in a package, the package still names it until the next month closes. Market 22, month 146. No bid was out at the time, so I could not test accepting one. The code that would run is the line that crashes in fault 2.
- **Engine only: a pre-built suite with no size.** `buildSpecSuites` given no number reports "NaNk sf of retail, $-". The screen uses a slider and cannot send it.
- **Engine only: "keep this much cash" set to a non-number stops the clock.** Every month fails with "Advance failed. The previous month is still open." until the value is fixed. No screen sends it today. `setCashMgmt` in `src/state/store.ts` should refuse it.
- **No top limit on some boxes.** Minimum lease takes 1,000,000,000,000,000,000 sf and says so, and shows -5000000 as typed though it is read as none. Nothing breaks.

- **23 cents.** In the 100 year game, one month out of 1,200 (month 848, a month with a $3,467,750 call on the fund) moved $0.23 less cash than the ledger explains. It happened inside the month, not on a player's move. Not traced. It repeats from the saved state, so it can be: `FROM` a save near year 70 in `test/long-game.mjs`, market 777, player `build`.
- **Not repeated:** the clicking player once saw the clock busy for 15 seconds after a double click on "1 yr". My script was holding back every engine answer and five other jobs were running. The same double click finished in 2 to 6 seconds afterwards, so I put it down to my script.

## Known already, seen again

- Fund, land and package prices can be named far too low by the player and are taken. That is a bad deal, not a fault.
- The seed box draws the same town but a different market each time (PLAYTEST_BUGS.md, "Not bugs").
- A renovation takes its whole cost off net worth (PLAYTEST_RICHES.md, section 2).

## What held up

**Saving and reloading**
- 57 different save points, opened in a second engine and played 12 more months by the same player: every one matched exactly. They include building sites, open talks, a live fund, loans in default, no cash and 122 deeds. One was cut short because the game ended after a month, the same in both.
- 19 more in the 100 year game, all the same.
- On the real page: close five seconds after a decision, reopen, resume. The decision was there.
- Five saves kept in the repo from an earlier build (months 0 to 239) open and play on for 12 to 24 months with no fault.
- A refused or half missing save leaves the current game untouched and playable.

**Money**
- About 2,300 months of random play on ten markets, some 10 tries at a move a month, checked after each one (market 24 ended at month 130, on the crash in fault 2): the only leak is fault 4. Nothing became NaN or infinite.
- 100 years with a building player: 1,200 months, never broke, no orphaned deed, lease, loan or job.

| | Year 1 | Year 20 | Year 50 | Year 100 |
|---|---|---|---|---|
| Save size, MB | 2.96 | 6.84 | 8.17 | 9.97 |

- Growth slows and flattens. The engine's own memory was 31 MB at year 5 and 91 MB at year 95, and did not move over the next five years of play in either case. No errors.

**Two things at once**
- The page takes decisions in turn. Three identical clicks count once. Sell and refinance, sell and demolish, pay off and pay down, sell the land twice, and a month started three times all ended in one clean result or a plain refusal.
- A decision made while a month runs goes into that month or waits. Saving waits for the month. Nothing can be decided while a save opens.
- Refused with a clear reason: demolish, convert, build or join while listed. Build or sell a lot already joined to a site. List a building under construction. Pledge, then convert.
- A demolition withdraws the letters on the building.
- Bids stay good after you empty, mortgage or renovate a building that is for sale. The money adds up, but the buyer pays the same for a building you have just emptied.

**Boxes**
- Every price box I found was tried with 16 values: zero, negative, huge, blank, decimals, letters, percent, "NaN", "Infinity", Arabic digits, pasted text. All were pulled back to the allowed range or left as they were. None showed NaN on screen or moved money.
- The engine was also sent NaN, infinity and text in place of half the numbers in two random games. It refused or ignored them, apart from the pre-built suite above.

**Clicking anything**
- The random clicker made about 2,300 clicks and entries on 13 runs, with double clicks and clicks during a month. No page error, no blank screen, no engine crash, no cash without a ledger line.

## What was not covered

- Refinancing a bank loan while it is being sold, private loans, buying out a partner, tax credits on a landmark, and curing a default by hand. The bot rarely or never got the chance.
- Windows, the Godot city, frame rate and month speed.
- Bigger towns than Hamlet, apart from the saves in the repo.
- The box sweep did not reach the credit line, portfolio loan, takeover or package price boxes with typed text. Their engine calls were sent bad numbers directly.

## Running it again

```
node tools/breakage/fuzz.mjs      # SEED, MONTHS, MONEY, HOSTILE=0.5 for bad numbers
node tools/breakage/pairs.mjs     # two moves on one building
node tools/breakage/monkey.mjs    # clicks on the real page; needs BW_NATIVE, see ui.mjs
node tools/breakage/boxes.mjs     # PART=own, buy or pages
```
