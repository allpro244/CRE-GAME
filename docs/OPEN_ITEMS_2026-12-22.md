# Open after the night of 2026-12-22

Written by the coordinating session when it stopped. A record of that moment: check GitHub before acting on a row.

## Pull requests waiting

| PR | What | State when this was written | Who |
|---|---|---|---|
| 1846, 1843, 1844, 1845, 1873 (in that order) | Economy: a use's share of stock, a bank's loss stays lost, no token mortgages, package value, bank lots and real defaults (1873 carries 1838 and 1823: close those two after it) | Joined on `db5c36b7c` with 1874: the recorded games pass with 1873's recording (1845 and 1873 clash only in `regress/expected.json`), and so do `bank-lot-build` and `steps-sale`. `conserve` and `invariants` did not finish. Alone, the first four failed `invariants` once: a bank lot asked at $0 (`reo_ask` in `month/streetloans.rs`, seed 4000, month 91) | Land value |
| 1874 | Decisions about twice as fast, Market and Land drawn before the lots are read | The recorded games pass. Needs `conserve`, and Market, Land and City opened once with their figures compared | Months |
| 1870 | Building cost by height, a site under contract can't be sold twice | Gate running | Land value |
| 1875 | Ultra: FSR 2 with full detail as an option, thin mouldings | Picture tests running | Ultra |
| 1826 | A new shed firm opens where firms are short | On hold | nobody |

## For the owner to decide

- Ultra's default picture (four ways, page with pictures made).
- Any change to rents, and whether a bank bears the whole of a loan loss (now 27%).
- Whether a firm that buys a loan may still foreclose while the borrower pays (a fix is written, not merged).
- The seven choices in `ui-revamp/CLEAR_LEFT.md` (branch `claude/clear-all`).
- The mechanism audit's limits: reset to today's Rust counts or not.
- January's value jumps, car parks.
- Findings on why the game feels easy: no code changes for now (owner, 2026-12-22).

Decided: competitor firms never decide at the same time (owner, 2026-12-22). Month speedups keep every result identical.

## Bugs found by the review of that night's merges

Eight helpers read and played everything merged that night, and each finding was tried again by a second one. These stood. All but the camera one were in the game before that night. Nobody is assigned.

### Closing the game still loses everything since the last autosave: the write made as the page is left never reaches the disk

- **Where:** `broadway-and-wall/src/state/store.ts:1121`
- **When:** The player closes the game with a newer state in memory than on disk. That is within about 5 s of a decision (SAVE_QUIET_MS), or during Play or within 5 s of pausing it, when the last autosave can be several game months old. PR 1829 says the newest state 'is now written whole as the page is left'. On a real close it is not.
- **Player sees:** Continue reopens the game before the last decision, or up to several months back if the clock was on Play. There is no error message.
- **Fix hint:** The real fix belongs in prototypes/street-block/godot/shell.gd. Set get_tree().auto_accept_quit = false. On NOTIFICATION_WM_CLOSE_REQUEST, message the page, wait for its 'saved' reply (with a timeout of a few seconds), then quit. On the page (src/godot/bridge.ts and flushNow in src/state/store.ts), await saveGame before replying. For tab close, also keep an open IndexedDB connection in src/state/saves.ts and call t.commit() on the leaving write. That alone did not survive a whole browser quit in my test, nor a reload with the larger campaign.

### Moving the camera across town after a run of months now rebuilds blocks the whole way, with hitches of 25 to 60 ms

- **Where:** `broadway-and-wall/prototypes/street-block/godot/world.gd:7762`
- **When:** Largest town. Play about a year of months, stop the clock and let the town settle, then pan across it. Blocks whose shops changed are parked in cells_later until the camera is within 250 m (700 m once no shop has changed for 1.5 s). Each pan into an area not visited since then queues them. The 4 ms budget is only checked between steps, and one building is one step that cannot be split.
- **Player sees:** Small stutters while dragging the map or flying low after playing months. They stop once that area has been visited, and return after more months. The PC benchmark will not show it, because its camera flights run first, at month 0 (src/godot/bench.ts line 13).
- **Fix hint:** world.gd _near_shops: when nothing else is due and both the months and the camera have been still for a second or two, keep draining cells_later outward, nearest first, until it is empty. The work is then done at rest and not during the next pan. Splitting the heaviest building step would cap the worst case.

### Opening a late save shows the town's original buildings until a long queue drains, now over about 7 times as many frames

- **Where:** `broadway-and-wall/prototypes/street-block/godot/world.gd:7805`
- **When:** Open a save with hundreds of delivered buildings in the largest town. A long Skip queues many blocks the same way. The town is built from the original lots, then every changed block is queued. Nothing flushes the queue behind the loading screen, and it runs in list order, not nearest the camera first.
- **Player sees:** After loading, buildings delivered during the game, the player's own included, are missing and the originals stand in their place for roughly half a minute or more. Clicking already picks the new building, because the pick list updates at once.
- **Fix hint:** prototypes/street-block/godot/shell.gd: on the first 'dyn' after a 'city' message, call world.rebuild_due_cells(false) once. The town build has already blocked for many seconds and this adds about 3 s for a year 2 save. Otherwise have the page send the dyn items with the city message, so blocks are built right the first time. If neither, sort cells_due nearest the camera first and raise CELL_BUDGET_MS while a load is draining.

### In a marketed sale the 'accept anything over' and 'decline anything under' limits never act on the bids

- **Where:** `broadway-and-wall/src/ui/panels/file/Sale.tsx:328`
- **When:** Open your own building, Sell, leave the default 'Marketed' choice, press 'accept anything over…', then List it. Bids arrive at or above the limit. The same happens if you set the limits after listing ('Save these limits').
- **Player sees:** The button's tooltip says 'Any offer at or above this price is accepted without asking you', and the line shows 'accept from $X'. Bids above X then sit there unanswered month after month. The seller has to accept by hand, and unanswered bids are dropped once the listing is more than 14 months old. The decline limit has the same gap: its tooltip says offers under it are declined, but the monthly step that declines skips any sale with bids on it.
- **Fix hint:** Smallest fix is words: the two tooltips in src/ui/panels/file/Sale.tsx (328, 332) and the toast in src/state/store.ts setSaleInstructions ('answers buyers for you') should say that bids in a marketed sale still wait for the player. Making the engine act on bids is the alternative (see index 9). Fix 5 and 9 as one item.

### Automatic covenant payment of the full sum asked can still count as a failed cure, so the lender also traps the building's cash flow

- **Where:** `broadway-and-wall/engine-rs/src/month/playerloans.rs:230`
- **When:** Own a mortgaged building whose income cover falls under the lender's minimum at a quarterly test, with automatic cures on (the default) and enough cash. Seen on 229 Quaker Ln, Mar 2003 (month 38), in my Town game.
- **Player sees:** $161K leaves cash, and the building is still in breach. The news reads: 'Covenant breach · 229 Quaker Ln (DSCR (last 12 months) 0.73): paid $161K of principal from cash toward a $161K cure — not enough; cash flow trapped.' The desk then says the lender is taking the cash flow, the relationship drops 3 points, and the next test in June took another $178K. The month's toast showed only the cash change and an unrelated letter, not why the money went.
- **Fix hint:** engine-rs/src/month/playerloans.rs. Either have equity_cure_need size the balance from a payment one dollar lower, or use one small tolerance (for example min_dscr - 0.0005) in both the quarterly test (line 205) and the after-cure test (line 230). Add a cargo test that a fully funded cure always clears, for both loan kinds. It is a money change, so conserve before merge.

### Broker limits ('accept anything over', 'decline anything under') do nothing to the bids of a marketed sale

- **Where:** `broadway-and-wall/engine-rs/src/month/sales.rs:562`
- **When:** List a building as Marketed with either limit set, and wait for the bids. Seen on 179 Assembly St.
- **Player sees:** The tooltip says such offers are accepted or declined 'without asking you', and saving the limits says 'Your broker has your limits and answers buyers for you.' With 'decline under $765K' set, bids of $620K and $50K stayed open for months and still asked for an answer. With 'accept from $780K' saved while a $785K bid was open, the next month closed with no sale.
- **Fix hint:** Either correct the promise in Sale.tsx and store.ts (no change to repeated games), or in engine-rs/src/month/sales.rs apply_sale_instructions accept the best live bid at or over acceptAtOrAbove through the same path as acceptBid and drop bids under declineBelow. The engine route changes games that use limits, so it needs a conserve run.

### Property screen goes stale and shows zeros after Shortlist or a refused final offer; 'Replace parts when due' looks dead for the same reason

- **Where:** `broadway-and-wall/src/ui/heldGame.ts:13`
- **When:** Open a building for sale, press Shortlist (or have a best and final offer refused), then change the price. Separately: on a building you own, Building > Upkeep, tick 'Replace parts when due'.
- **Player sees:** Income, yield and lenders turn to 'NOI $0', 'no income', 'no lender will lend' and '$0 all cash', and the star does not light, until the page is reopened. The upkeep box stays unticked although the state is on, and a second click does not turn it off.
- **Fix hint:** src/ui/heldGame.ts holdingDeskSig: add g.watch?.includes(bbl), the state and offer count of this lot's entry in g.negs, and h?.autoReplace. More robust: whenever a page redraws, have it read the live game from the store and not a held prop, so no field missing from the signature can turn figures into zeros.

### The asking rent you set is never shown, and the lever cannot put it back to market

- **Where:** `broadway-and-wall/src/iface/gen/value.ts:77`
- **When:** Own a building, Occupancy > Asking rent, type 10 (or -40), press 'Set the ask', then look at the lever again.
- **Player sees:** The lever still says 'the market ask' and shows the market rent. 'Set the ask' is disabled at 0, so the change cannot be undone directly; setting 1% is the way round. On 262 Hanover Row at -40% the panel said '$8.40/sf the market ask' while the model's tooltip said 'Asking $5.04'.
- **Fix hint:** The cause is the generated wrapper, not value.ts by hand. stanceOf takes Pick<Holding,...>, so the generator does not see a Holding. Add `"value:stanceOf": { args: ["holding", "json"] }` to HAND in tools/rs-iface-gen.mjs and regenerate src/iface/gen. I called the arm with the lot number in place of the object and it answered 1.25.

### Apartment listings state more income than the building's real leases pay; income drops the month after you buy

- **Where:** `broadway-and-wall/engine-rs/src/month/leasingmonth.rs:60`
- **When:** Buy an apartment building off the market list and advance one month.
- **Player sees:** 213 Hanover Row was sold with NOI $96K marked KNOWN and showed $72K a month later. 48 Court St went from $115K to $84K, part of which was one more empty flat.
- **Fix hint:** engine-rs/src/month/leasingmonth.rs build_rent_roll: when on_roll, set res_rent_psf to the sf-weighted average of econ.flatRolls[bbl].l, the same sum households.rs uses. appraise.rs line 354 and mark.rs line 112 use the same market figure, so value and stated income should move together. That shifts apartment prices and lending across town, so measure it and run conserve. Repo memory has the owner's 2026-12-22 note to make no code change for the 'game is too easy' findings on rents and sale prices. This is a wrong disclosure and not one of those, but it touches the same numbers, so the main session should decide.

### The message after agreeing a purchase names a closing month one later than the real deadline

- **Where:** `broadway-and-wall/src/state/store.ts:822`
- **When:** Agree a price on any listing and read the message, then the contract card.
- **Player sees:** The message says 'Choose a loan and close by Apr 2000'; the card beside it says 'Close by Mar 2000'. A player who trusts the message loses the building and the deposit.
- **Fix hint:** src/state/store.ts:822, agreedLine: monthLabel(d.closeByM - 1). One line, page only.

### A purchase you do not close in time disappears and the deposit is lost with no message; Skip runs past the deadline

- **Where:** `broadway-and-wall/engine-rs/src/month/talks.rs:146`
- **When:** Agree a price, pay the deposit, do not close, and advance past the closing month (or press Skip).
- **Player sees:** 322 State St: $79,755 deposit lost and the screen said only 'Apr 2000 · cash +$470K'. Skip ('Run to the next decision') went from Apr to Jul 2002 past a Jun 2002 closing deadline on 463 Custom House St without stopping.
- **Fix hint:** engine-rs/src/attention.rs line 394: give the contract item a different key in its last month (for example contract:<lot>:last), so Skip stops and the toast names it while it can still be closed. Check first that the attention routes and nextDue.ts, which use contract:<lot>, still open the building. In src/state/store.ts advanceOne and the skip message, say when a contract expired and what deposit was lost. In agreedLine (store.ts line 822) use monthLabel(d.closeByM - 1).

### The map card's offer stays at the old asking price after the seller cuts it

- **Where:** `broadway-and-wall/src/ui/panels/AcquireDesk.tsx:938`
- **When:** Leave a listed building's map card open while months pass and the ask falls, then press Offer.
- **Player sees:** 229 Quaker Ln: the ask fell from $1.205M to $1.169M, the card still offered $1.21M, and pressing Offer agreed at $1,205,000, $36K over the ask.
- **Fix hint:** src/ui/panels/AcquireDesk.tsx OfferDesk: keep the player's own choice as number | null and show `picked ?? Math.round(price)` (the pattern ListSection uses), so an untouched offer follows the ask and a typed one stays.

### The last month or decision is lost if the page closes within a few seconds of it

- **Where:** `broadway-and-wall/src/state/store.ts:1114`
- **When:** Advance a month, then reload or close the page about 3 seconds later.
- **Player sees:** Advanced to Nov 2000, reloaded, and Continue offered Oct 2000. After about 9 seconds the month was kept.
- **Fix hint:** See finding 0: hold the window open in shell.gd until the page reports the save has landed, and keep an open database connection with t.commit() for the leaving write in src/state/saves.ts.

### With many letters for one space, the cards overlap and Decline lies under the next card's Sign

- **Where:** `broadway-and-wall/src/ui/panels/DealsPage.tsx:102`
- **When:** Have about 7 letters for the same space (I cut the ask 40% on 262 Hanover Row) and open Deals at 1600 or 1920 wide.
- **Player sees:** Figures print over each other, the last card runs out of the panel, and a click at the centre of 'Decline' lands on the next letter's 'Sign · $31K'.
- **Fix hint:** src/ui/panels/DealsPage.tsx:102: use `repeat(auto-fit, minmax(300px, 1fr))` (the width .loi-grid already uses) so the row wraps, and let .loi-grid .loi .btn-row wrap in src/index.css:2761. The Leasing page's Letters tab showed the same overlap, so check both pages.

### Vacant Land list hides the lot names when the HOT and builder bid tags show

- **Where:** `broadway-and-wall/src/ui/panels/MarketPage.tsx:1297`
- **When:** Market > On the market > Vacant Land in a recession (Jan 2003 in my game, 66 lots).
- **Player sees:** Every visible row reads 'HOT ...' with no address, so the lots cannot be told apart without opening each one. The same at 1600 and 1920 wide.
- **Fix hint:** src/ui/panels/MarketPage.tsx around line 1249 to 1310: put {rec.address} before the tags so the tags get cut and not the name. Or, for land rows, move the builder tag into one of the columns that only show dashes (NOI, cap, occupancy). The cell rule is src/ui/cleanup-market.css line 46.

### A tenant that left after the building was listed comes back when you buy it, and pays rent until its old lease ends

- **Where:** `broadway-and-wall/engine-rs/src/actions/purchase.rs:201`
- **When:** A building goes on the market with its rent roll copied onto the listing. While it is still listed, one of its tenants closes or moves out. That month's update of listed rolls (broadway-and-wall/engine-rs/src/month/listings.rs:244) only drops leases that have reached their end date. The player then buys, and the purchase hands over the listing's old copy of the roll (holding.tenants = roll). The space being turned after the tenant left is handed over as well. Reproduced on the smallest town (town seed 20261216, game seed 4159): 37 School St (1000290001) was listed in month 2, Fairley & Winslow Physicians (2,349 sf, lease to month 21) left in month 6, and the player bought in month 7.
- **Player sees:** The departed business is on the new rent roll as a paying tenant, and its lease can even be extended. In the replay the building kept both tenants' rent (about $9,700 a month of income) from month 7 to month 20, then dropped to about $2,900 when the dead lease ran out. For the first month or two the same space also counts as being turned, so 6,698 sf is let or turning in a 5,451 sf building. If the tenant moved instead of closing, it can be renting in two buildings at once.
- **Fix hint:** Fix the listing's copy, so the price shown and the deed agree: in engine-rs/src/month/listings.rs reprice_tape, also drop roll entries no longer on s.econ.streetRolls[bbl].t (match by fid and startM), or drop them where the street removes a tenant. Approach rolls (leasingmonth.rs:91, Paper::A in purchase.rs:199) are copied the same way and need the same care. This changes repeated games and money, so run conserve and test/invariants.mjs with syndicator seed 4159 and exotic seed 4106.
