# Quality of life: 45 jobs from six hunts (29 December 2026)

The owner asked for six hunts: every "no", every wait, clicks, interruptions, a five second test of each page, and whether the game says why a figure moved. Seven hunters looked, a judge tried to refute each find by reading the code. Nothing here was built by the judge: if the code or the page says otherwise, trust that and say so in the pull request.

Each worker takes one list below, in its order. The rules are in `../many-players/fix/WORKER_RULES.md` (checks, queue, house rules), except: no `Package:` and `Keys:` lines, write `Jobs: 5, 34` instead.

## Q1: Buying, clearing, joining, building

### Job 2. What you picked while buying is kept (worth 5 of 5, small)

Now the price you typed, the loan you chose and the building you tried are gone if you look elsewhere; then they are there when you come back.

- **Build:** Add one session map in src/state/store.ts, buyDraft[bbl] = {bid, isFinal, product, lev, design}. In src/ui/panels/file/Buy.tsx read and write it in place of the local state at 352 (bid), about 1100 (isFinal), 1306 and 1307 (product, levSet) and LandTable 'mine' at about 616. Clear the price and tick when the offer is sent or the listing ends, and the rest when the deal closes or dies. When a lot closes and a design was tried, call setDevDraft(bbl, {use, floors}) so the Build desk opens on it.
- **Where:** src/ui/panels/file/Buy.tsx:352,616,634,1100,1306; src/state/store.ts (setDevDraft, new map)
- **Watch out:** If the kept lender no longer quotes, fall back to the first quote and say which loan is now picked. Never keep a quoted rate, only the choice. Clear the map when another game is loaded.

### Job 5. Clear and demolish, or convert, in one press (worth 5 of 5, medium)

Now you pay the loan, buy out the tenants, then come back to demolish; then one button does all three and shows the whole bill.

- **Build:** New helper clear_building(s, bbl) in engine-rs/src/actions/dev.rs: pay off the loan and any mezzanine through the debt.rs actions, release the building from a portfolio loan (or repay_facility when only two are left in it), and call buy_out only when more than 20% is leased. New actions clearAndDemolish and clearAndConvert run it, then demolish_uncapped or start_adaptive_reuse; any Err restores the state. The bill comes from clearingOf in src/ui/rebuild.ts. file/read.ts whyNoRaze (about 728) keeps only real bars. Bench.tsx (537, 576): 'Clear and demolish, $X' with loan, release, buyouts, deposits and demolition under it. file/Build.tsx ConvertBench (2061, 2108): drop the loan, facility and let lines from reuse_whys; button 'Convert, $X today'.
- **Where:** engine-rs/src/actions/dev.rs:262-300,509-533; engine-rs/src/actions/debt.rs; src/ui/rebuild.ts; src/ui/panels/file/read.ts:728; src/ui/panels/file/Bench.tsx:537,576; src/ui/panels/file/Build.tsx:2061,2108
- **Watch out:** Same charges as doing it by hand: early repayment penalty, credit advance cap, deposits returned, no buyout at 20% or less. Landmarks, fund deeds and a trust's part keep their bars. The block for listed buildings belongs to another worker: agree on it first. One pnpm conserve.

### Job 10. The shortlist keeps every building you starred (worth 4 of 5, small)

Now a starred building not for sale vanishes from the shortlist, and owners who said no are never asked again; then all are listed, with one button to write to the owners who can be asked.

- **Build:** src/ui/panels/MarketPage.tsx:990: count and list every watched bbl, off market ones as rows without a price. Put the star on All buildings rows (about 236) and off market Land rows. Show 'Write to N owners' in the Shortlist, using the button already in the page. src/state/store.ts:941 lettersTo: skip an approached owner only until the askAgain month. src/ui/panels/DealsPage.tsx:561 to 566: show 'Ask again from Feb 2001' using askAgain(a) from ownerShut.
- **Where:** src/ui/panels/MarketPage.tsx:236,990; src/state/store.ts:941; src/ui/panels/DealsPage.tsx:545-575
- **Watch out:** Asking again must use the engine's own date, so no early second draw of an owner's answer.

### Job 21. The asking price is always taken (worth 3 of 5, small)

Now an owner or board you offended refuses even its full price; then full price always buys, and only lower offers wait.

- **Build:** engine-rs/src/actions/buy.rs negotiate (21, 130) and actions/buying.rs:41: run the cold_on_deed refusal only when the price is under the ask. src/ui/panels/file/Buy.tsx (154, phase 'cold'): show the 'Asking price only' view that already serves a refused final offer. engine-rs/src/actions/takeprivate.rs 288 to 305 and month/takeprivate.rs 234 and 257: apply the cooling wait only to offers below the board's ask, and keep the button 'Buy at $84M'.
- **Where:** engine-rs/src/actions/buy.rs:21,130; engine-rs/src/actions/buying.rs:41; src/ui/panels/file/Buy.tsx:154; engine-rs/src/actions/takeprivate.rs:288-305; engine-rs/src/month/takeprivate.rs:234,257
- **Watch out:** The wait must stay for lower offers, or cheap offers could be used to find the lowest price an owner takes. Don't show that lowest price.

### Job 34. Join lots with a building on them (worth 4 of 5, medium)

Now your own building next door can't be picked, only read about; then you tick it and the bill includes clearing it.

- **Build:** After 'Clear and demolish in one press'. src/ui/panels/PropertyDesks.tsx:66 useAssembleCandidates: make built lots of yours pickable, reading 'Office, $X to clear' from clearingOf. file/Site.tsx:470: selfBlocked no longer counts a standing building. engine-rs/src/actions/assembly.rs assemble_blocker (113): in place of refusing a building, run clear_building and the demolition for each, then join. One confirm names every building that comes down.
- **Where:** src/ui/panels/PropertyDesks.tsx:66; src/ui/panels/file/Site.tsx:470; engine-rs/src/actions/assembly.rs:113
- **Watch out:** Joining lots has not been tested by anyone (TODO.md): play it once in the game. Landmarks stay barred. If demolition takes months, the joining must follow the same time.

### Job 43. Plan a new building before the old one is gone (worth 4 of 5, large)

Now you must demolish before you can even see what a new building would earn; then the Build desk opens on a standing building and one button demolishes and breaks ground.

- **Build:** After 'Clear and demolish in one press'. src/ui/panels/file/Build.tsx studioFits (141) and 1966: allow a standing building you own that is not a landmark. The sums use plan.demo, which plan_development already prices, plus clearingOf. engine-rs/src/actions/dev.rs:800: in place of 'Demolish the existing building first.', run clear_building and the demolition, then start the development in the same action. Button: 'Demolish and break ground, $X today'.
- **Where:** src/ui/panels/file/Build.tsx:141,1966; engine-rs/src/actions/dev.rs:800; src/ui/rebuild.ts
- **Watch out:** Don't charge demolition twice, in the plan and in the clearing. The construction lender must see the old loan as repaid. If demolition takes a month by hand, it takes a month here. Planning without building can land first by itself.

### Job 46. Ground lease and land sale deal with the loan themselves (worth 2 of 5, medium)

Now a loan or another offer blocks leasing or selling your land; then the button repays the loan and swaps the offer.

- **Build:** engine-rs/src/actions/groundlease.rs offer (46 to 70): use clear_building's loan and release steps in the same press, 'Repay $X and offer the ground', and end an open build to suit offer in place of refusing. actions/dev.rs propose_build_to_suit (384): the same in reverse. file/Site.tsx:596 GroundLever: 'Offer ground lease, ends build to suit'. actions/leasehold.rs 30 and 83: when to_owner < 0, take the shortfall from cash and credit; file/Sale.tsx:733: 'Sell land, pay $1.2M'.
- **Where:** engine-rs/src/actions/groundlease.rs:46-70; engine-rs/src/actions/dev.rs:384; engine-rs/src/actions/leasehold.rs:30,83; src/ui/panels/file/Site.tsx:596; src/ui/panels/file/Sale.tsx:733
- **Watch out:** Repaying at offer time is simpler than at signing, but costs the player if no tenant comes: the button must say so. A signed tenant still binds. Do it after the clearing helper exists.

## Q2: Renovating, parts, rents

### Job 1. Renovate a let building in one press (worth 5 of 5, small, changes months)

Now a building over 35% leased refuses a full renovation, a lobby job blocks it, and leasing stays off afterwards; then one button buys the tenants out, starts the work and turns leasing back on when it ends.

- **Build:** 1) engine-rs/src/actions/renovation.rs:32: delete the 35% leased test. funding() already charges vacant_possession_cost and deposits, and start already clears the leases. 2) Same file :34: delete the h.program bar; on start set h.program = None. 3) month/devmonth.rs finish_renovation (about 691): set h.leasingHold = None, as the finished development at about 522 does. 4) actions/leasing.rs buy_out (about 306): take a flag for keep leasing, and set leasingHold only when the player chose to stop. 5) src/ui/panels/file/Bench.tsx GutLever (756 to 772): drop tooFull; the button reads 'Buy out 6 tenants and renovate, $4.2M, 14 mo' with one confirm that also says 'Ends the lobby job' when one runs. EmptyLever (505 to 600): two buttons, 'Buy out and keep leasing' and 'Buy out and stop leasing'. 6) ParcelDesk.tsx:1254 uses the same button and words. 7) file/read.ts about 685: the 'Leasing on hold' row's button becomes 'Resume leasing' and does it.
- **Where:** engine-rs/src/actions/renovation.rs:32,34; engine-rs/src/month/devmonth.rs:691; engine-rs/src/actions/leasing.rs:306; src/ui/panels/file/Bench.tsx:505-600,756-772; src/ui/panels/ParcelDesk.tsx:1254; src/ui/panels/file/read.ts:685
- **Watch out:** The renovation price skips tenants in default (holding.rs:326) while buy_out (leasing.rs:277) may not: make both count the same tenants. Money already spent on the ended part job is lost, so the confirm must say so. Check that finish_renovation is shared with competitors before calling the towns unchanged.

### Job 33. Replace several parts at once (worth 4 of 5, medium, changes months)

Now the page says replace four parts together, then allows one at a time; then one button, 'Replace 4 parts, $289K, 6 mo', runs them side by side.

- **Build:** engine-rs/src/state types: add an optional list of running parts beside Holding.program (HoldingProgram {id, untilM, grade}), reading an old single job as a list of one. actions/dev.rs start_program_uncapped (357): refuse only when that same part is running, and take several ids in one call. month/devmonth.rs tick_programs finishes each when due. Every reader of h.program counts the list: buying.rs:48, dealview.rs:440, appraise.rs:349 to 356, renovation.rs:98, devmonth.rs 621, 655 and 683, dev.rs 1183 and 1392, holding.rs:64. src/ui/panels/file/Bench.tsx WorksLever (705, 738): tick boxes and one button.
- **Where:** engine-rs/src/actions/dev.rs:357; engine-rs/src/month/devmonth.rs:615-683; engine-rs/src/month/tables.rs:416; src/ui/panels/file/Bench.tsx:705,738
- **Watch out:** Each part keeps its full price: no discount for doing them together. Decide whether two jobs disturb tenants twice or once, and use the figure the engine already has. Competitors and the standing order follow the same rule. FINDINGS_RENOVATIONS.md section 4 item 3 asks for this.

### Job 7. Portfolio policy leaves your exceptions alone (worth 4 of 5, small)

Now changing all asking rents wipes the buildings you set by hand; then the button says 'Apply to 11 on standard', with 'Include 2 exceptions' beside it.

- **Build:** engine-rs/src/actions/dev.rs set_ops_policy (226 to 245): take an 'include exceptions' flag; without it change only holdings whose service, plan and stance equal the old house policy. src/ui/panels/HousePolicyDesk.tsx:81: main button 'Apply to N on standard', second button 'Include M exceptions' only when M > 0. Hold the unsent svc, pln and stn in the store, not in the component.
- **Where:** engine-rs/src/actions/dev.rs:226-245; src/ui/panels/HousePolicyDesk.tsx:81
- **Watch out:** Compare against the policy before it is overwritten. Compare each of the three settings on its own, so a building that differs only in rent still takes the new service level.

### Job 17. Appeal a tax bill whenever it is too high (worth 3 of 5, small)

Now the appeal button is off when cash is low, and for 3 years after an appeal with a false reason; then it works on cash and credit any time the bill is over 5% too high.

- **Build:** src/ui/panels/file/Bench.tsx TaxLever (798 to 803), PropertyFile.tsx (886 to 894) and PropertyPage.tsx (149): test cash plus available credit, as fileTaxAppeal does, and show the shortage only when both fall short. engine-rs/src/actions/filings.rs:12 and 27: remove COOLDOWN_M. Show 'Assessed at or below market value' only when that is true. Remove 'If denied, no refiling for 3 yr.'
- **Where:** src/ui/panels/file/Bench.tsx:798-803; src/ui/panels/file/PropertyFile.tsx:886; src/ui/panels/PropertyPage.tsx:149; engine-rs/src/actions/filings.rs:12,27
- **Watch out:** No free money: the fee stays, a win only brings the bill down to value, and there is no luck to draw again. The 'odds' field must not be shown as a chance.

### Job 39. The parts standing order covers fund buildings (worth 3 of 5, small, changes months)

Now the order to replace worn parts skips every building your fund owns; then it covers them, paid from the fund's money.

- **Build:** engine-rs/src/month/devmonth.rs:656 and by_hand (about 615): stop skipping fund deeds when the fund's cash and uncalled capital cover the part; pay it the way a part started by hand on a fund building is paid. Leave out buildings with a trust as partner. src/ui/panels/file/Bench.tsx:684 and src/ui/panels/OrdersPage.tsx:78: drop fund buildings from the 'by hand' count.
- **Where:** engine-rs/src/month/devmonth.rs:615,656; src/ui/panels/file/Bench.tsx:684; src/ui/panels/OrdersPage.tsx:78
- **Watch out:** It must never use the player's own cash. Months change only for a player with a fund and the order on.

### Job 44. No gap between extending and renewing a lease (worth 2 of 5, small)

Now nothing can be done with a lease between month 9 and month 6; then you can extend until the renewal starts.

- **Build:** engine-rs/src/actions/leasing.rs blend_extend_quote (205): change left_m <= 9.0 to left_m <= 6.0, and the NO_EXTENSION words (191). src/ui/panels/file/Bench.tsx:890: 'Available with 6 mo to 6 yr left'.
- **Where:** engine-rs/src/actions/leasing.rs:191,205; src/ui/panels/file/Bench.tsx:890; engine-rs/src/month/leasingmonth.rs:780
- **Watch out:** The month the renewal starts must offer only one of the two. Use one shared constant for the 6.

## Q3: Loans, funds, credit

### Job 23. Refinance at the same balance, and pay down from any loan row (worth 3 of 5, small)

Now refinancing opens at the biggest loan and paying down is buried; then there is a 'Same balance, $414K' mark, Pay down in the row menus, and a box to type the amount.

- **Build:** src/ui/panels/file/Debt.tsx:356 and src/ui/panels/RefiDesk.tsx:322: add the mark 'Same balance, $414K' beside 50%, 80% and Max, set to today's balance and hidden when the lender won't go that high. Add 'Pay down' to row Actions in PortfolioPage.tsx and DebtPage.tsx, opening the building's Pay down part. Put a typed amount box beside the paydown AmountSlider.
- **Where:** src/ui/panels/file/Debt.tsx:292,356; src/ui/panels/RefiDesk.tsx:322; src/ui/panels/PortfolioPage.tsx; src/ui/panels/DebtPage.tsx
- **Watch out:** Same balance still costs fees in cash: the sum must show them.

### Job 15. A loan that renews by itself is not an alarm (worth 4 of 5, small)

Now a red mark stands on Capital for a loan that renews itself; then it says 'Renews at 7.33%, $43K' and red means you must act.

- **Build:** src/ui/desks.ts:170 dueSoon: count only loans whose attention row is ':gap' or ':jump', not ':rolls'. src/ui/panels/file/Debt.tsx:554: beside the maturity date show 'Renews at 7.33%, $43K' from the same ':rolls' row, red only when it won't renew. Debt.tsx 548 to 554: the 'Lender's test, 12 mo' figure becomes 'NOI can fall 37%', with '1.83x, min 1.15x' as its note. Fold the balance chart shut when the balance hardly changes.
- **Where:** src/ui/desks.ts:170; src/ui/panels/file/Debt.tsx:548-554; engine-rs/src/attention.rs:479-506
- **Watch out:** A loan that renews but needs cash must keep the red mark. Read the rate from the engine's own renewal terms, don't work it out in the panel.

### Job 18. No more 'Cure, $0' button (worth 3 of 5, small)

Now a default notice offers 'Cure, $0', which does nothing; then it says the loan passes and the file closes after 2 good quarters.

- **Build:** src/ui/panels/modals.tsx:180 to 184: use the test PropertyDesks.tsx has (passes = w.cause === 'covenant' && w.cure <= 0). When it passes, hide Cure, say 'The loan passes. The file closes after 2 good quarters.', and leave it out of the cards that stop the clock.
- **Where:** src/ui/panels/modals.tsx:180-184; src/ui/panels/PropertyDesks.tsx:219
- **Watch out:** Share the one test instead of writing it twice. The first notice of a default must still stop the clock.

### Job 22. Add to a portfolio loan, or pay it all off, where you are (worth 3 of 5, small)

Now the Portfolio page says 'You already have a portfolio facility' and the last two buildings have a dead release button; then you can add the ticked buildings, or repay the loan and free both.

- **Build:** src/ui/panels/PortfolioPage.tsx:444 and 461: with a loan open, show 'Add to portfolio loan', which calls DebtPage openPool (73) with the ticked and present buildings and opens 'Refinance and change buildings' (735). One ticked building is enough. src/ui/panels/file/Debt.tsx FacilityLever (496 to 504): at two buildings replace Release with 'Repay the whole loan, $8.4M, and free both', calling repay_facility (engine-rs/src/actions/debt.rs:780), with one confirm.
- **Where:** src/ui/panels/PortfolioPage.tsx:444,461; src/ui/panels/DebtPage.tsx:73,235,735; src/ui/panels/file/Debt.tsx:496-504
- **Watch out:** Show the early repayment penalty in the button's sum. A live portfolio loan has not been seen on screen by anyone (TODO.md): look at it once.

### Job 28. The credit line says what set its limit (worth 3 of 5, small)

Now your credit shrinks 27% and the page names two tests, not which one; then it names the one, with its sum and last year's limit.

- **Build:** engine-rs/src/month/credit.rs line_sizing (276 to 295): split the 'coverage' answer into 'cash flow' and 'property equity' by which side of max(free / (1.25 * rate), equity / 3) won, and return both amounts. src/ui/panels/CreditLineDesk.tsx:110: 'Limit set by' names that one test with its sum, then 'was $3.56M a year ago', from the limit saved each January.
- **Where:** engine-rs/src/month/credit.rs:276-295; src/ui/panels/CreditLineDesk.tsx:110
- **Watch out:** Change words and answers only, never the limit. If no past limit is saved, add one January figure and show nothing until it exists.

### Job 35. A failed loan test may draw on your credit line (worth 4 of 5, medium, changes months)

Now a failed test ignores your credit and money drawn early is swept back; then the automatic paydown uses cash and then credit, and the card says how much of each.

- **Build:** engine-rs/src/month/playerloans.rs:370 and 374: pass true for the credit line in fundable_on and pay_on. src/state/moneyAhead.ts loanTests: allowLoc true, so the warning counts the same money. Card line: '$32K cash, $16K credit line'. src/ui/docket/build.ts:335: drop the advice to draw on the line by hand.
- **Where:** engine-rs/src/month/playerloans.rs:370,374; src/state/moneyAhead.ts; src/ui/docket/build.ts:335; engine-rs/src/month/loc.rs:38
- **Watch out:** The switch that turns off automatic paydown must stop this too. A draw raises debt, so the line's own test may tighten next month: measure how many saved games end better and worse. One pnpm conserve.

### Job 31. A rescue loan offer stays while you need it (worth 3 of 5, small, changes months)

Now the only offer to save a building lapses, then none comes for a year; then it stays open on the same terms until the loan is repaid.

- **Build:** engine-rs/src/month/privatecredit.rs tick_private_borrow (268 on, lapse at 278): do not expire a quote while the building still meets the need test that brought it and the lender can still fund it. End it when the loan is repaid, the building is sold or the lender can't pay. Keep the 12 month wait only after the player declines (435). src/ui/panels/file/Debt.tsx:476: replace the expiry month with 'Open while the loan is due'.
- **Where:** engine-rs/src/month/privatecredit.rs:24,27,268-279,435; src/ui/panels/file/Debt.tsx:476
- **Watch out:** Rate and points are drawn by chance: never draw them again for the same need. Hold the lender's money aside, or test it again at signing.

### Job 36. The fund page says what you owe and what comes next (worth 3 of 5, medium)

Now the fund's vote date and your own cash share are hidden, and buying from an ending fund is blocked by an unseen step; then all three are on the page, with a button for the step.

- **Build:** src/ui/panels/FundDesk.tsx: top figures show 'Yearly vote, Jun 2002' with '3 mo behind' in red under it, in place of 'Until you earn promote'. While raising show 'Your share, up to $30K, you have $26K' from the same read Open items uses. Lines 62 to 66 and 258: when from_fund (actions/fund.rs:192) refuses for lack of an offer to buyers, the button is 'Offer to buyers first', which lists the building with a broker at its appraisal; when note_offered (sales.rs:646) is met it becomes 'Buy, $5.2M'. actions/fund.rs raise_fund news: with a live fund say 'Closes when Fund 1 ends', not a month.
- **Where:** src/ui/panels/FundDesk.tsx:62-66,258; engine-rs/src/actions/fund.rs:33,103,192; engine-rs/src/month/sales.rs:646; engine-rs/src/month/fundraise.rs:138
- **Watch out:** The offer to buyers is a real rule that protects investors: keep its time and price. Two funds side by side is a bigger job (TODO.md, #2135) and is not part of this. The terms already say the next fund waits.

## Q4: The clock, cards, bids, notices

### Job 4. One card for all bids, one press to sign (worth 5 of 5, medium)

Now eight buildings with bids throw eight cards and an accept asks twice; then one card lists them all with Accept on each row, a Counter button, and one press signs.

- **Build:** src/ui/panels/modals.tsx. When two or more buildings have unseen bids, draw one table (address, best bid, against asking, you net, Accept) with one 'Decide later'. bidsKey (644) becomes bidder names, the highest best price seen, and ':last' in the month a bid expires, so a lower price or a month passing doesn't bring it back; the package key pKey gets the same rule. On the single full card (648 to 705) name the button 'Sign contract at $2.13M', put 'closes in 2 months' and the 'prices it again today' warning (when pricedM is set) on that card, and skip SaleAcceptConfirm from there. Keep SaleAcceptConfirm for Accept in lists. Add 'Counter at $X' using counterFrom, as Sale.tsx:463 does.
- **Where:** src/ui/panels/modals.tsx:640-705; src/ui/panels/SaleConfirm.tsx:76; src/ui/panels/file/Sale.tsx:463
- **Watch out:** Other work is changing bid dates: merge main first. A bid about to expire must still come back once. Accept in the table must still show the second card, since costs are not on that row.

### Job 3. A contract tells you when the building changes (worth 5 of 5, small)

Now a building under contract can lose its main tenant and nothing says so, and three closings open three cards; then the clock stops when a tenant leaves, and one card lists every closing with income then and now.

- **Build:** Save noi and occ on the talk when a price is agreed (engine-rs/src/actions/buy.rs, the Talks record). engine-rs/src/attention.rs contract row (about 689): add NOI and occupancy when agreed and today, and a new hard key contract-tenant:<bbl>:<tenant> the month a tenant leaves or gives notice there. src/state/moneyCards.ts:111: collect the 'last' contracts into one card, as paids and tests already are. src/ui/panels/MoneyCards.tsx about 46: one row a contract with price, deposit, NOI then and now, and its own Choose financing.
- **Where:** engine-rs/src/attention.rs:689; src/state/moneyCards.ts:111; src/ui/panels/MoneyCards.tsx:46; engine-rs/src/actions/buy.rs
- **Watch out:** Old saves have no figures from the agreement: leave out the 'then' column. The deposit rule stays as it is; this shows the change, it doesn't free the player from the contract.

### Job 6. Loan trouble is said once, and never missed in the last month (worth 4 of 5, small)

Now the same loan test card returns for a dollar more, yet $917K can go without a stop; then it speaks again only when a quarter worse, and always once in the last month.

- **Build:** src/state/moneyAhead.ts: in worthSaying (58) and testNews (144) call it worse only when need is over 1.25 times the amount last told; keep the first telling as it is. At 143 also say the last month when t.need > 0.25 * t.have, not only when short. engine-rs/src/attention.rs balloon rows (479 to 506): give ':gap' the 'last' stage at 1 month or less that ':jump' has, and name the building and loan in the stop's message. attention.rs 190 to 196: a hand back request stays soft in its last month when the tenant can pay full rent, and its lapse line says 'Request to hand space back', not 'Rent relief request' (leasingmonth.rs 272 to 289).
- **Where:** src/state/moneyAhead.ts:58,143,144; engine-rs/src/attention.rs:190-196,479-506; engine-rs/src/month/leasingmonth.rs:272-289
- **Watch out:** Loan tests are told from TypeScript only, so there is one place to change. If the hand back stop remains where refusing may lose the tenant, use the strained test the engine already keeps, not a new one.

### Job 19. One departing tenant, one stop, one row (worth 3 of 5, small)

Now the clock stops twice for one tenant leaving and lists it twice; then it stops once, with Hire broker on the row.

- **Build:** engine-rs/src/attention.rs (415 to 440): use one key per tenant and lease end for leaving: and nonrenew:, so only the first stops. Give that row 'Hire broker' when no broker is on the space. src/ui/docket/build.ts:473 to 491: drop the roll-cluster row when every lease in it has its own row. build.ts:97 and 281 to 296: after its first month move sweep: to Notices, with 'Pay $48K to end it, or 2 good quarters', one row a loan.
- **Where:** engine-rs/src/attention.rs:415-440; src/ui/docket/build.ts:97,281-296,473-491
- **Watch out:** A tenant with leases ending on different dates needs a stop for each. Attention keys are saved in games: an old key must not stop the clock again after loading.

### Job 20. A package bid you never asked for locks nothing (worth 3 of 5, small)

Now an unasked bid can lock six of your buildings and stop the clock; then you carry on, and acting on one of them declines the bid.

- **Build:** engine-rs/src/actions/portfolio.rs package_bar (37): when the package is unsolicited, end the bid with a news line and allow the action; list_portfolio does the same in place of refusing. Reads that disable buttons on package_bar skip unsolicited ones, and those buttons say 'declines Harbor's bid'. engine-rs/src/attention.rs:901 answers_your_listing: portfolio-bid returns true only when the package is not unsolicited. portfolio.rs 111, 116, 120: name the building in each refusal; PortfolioPage.tsx offers 'List the other 6, without 12 Pine St'.
- **Where:** engine-rs/src/actions/portfolio.rs:37,99,111-120; engine-rs/src/attention.rs:901; src/ui/panels/PortfolioPage.tsx:420
- **Watch out:** A signed package contract still binds. Declining this way must have the same effect as the Decline button, so it can't bring a fresh bid sooner.

### Job 8. Change a price where the unsold listings are (worth 4 of 5, small)

Now you see the bids in Deals but must open each building to change its price; then each row has Change price, nearest to asking first.

- **Build:** src/ui/panels/DealsPage.tsx sales table (460 to 475): add a 'Change price' button opening the small price box the Sell desk uses, in place. Sort rows by best bid over asking, highest first, then rows with no bids by months for sale. Make the percent bold and move the cap rate text to the hover. Add 'Change price' to row Actions in src/ui/panels/PortfolioPage.tsx for listed buildings.
- **Where:** src/ui/panels/DealsPage.tsx:460-475; src/ui/panels/PortfolioPage.tsx (row Actions)
- **Watch out:** Use the same engine action as the Sell desk, so the same limits apply. Keep row order still while a price box is open.

### Job 9. Notices open the right desk, with Next and Previous (worth 4 of 5, small)

Now 'parts due' opens the first building on its front page and strands you; then it opens on Parts due with Next through the rest.

- **Build:** src/ui/docket/Docket.tsx:87 openFrom: pass the notice's own desk (store openAttention already opens 'works' for parts-due) and its list of buildings. src/ui/listOrder.ts beside(): keep holdings when the list was set by a notice or the Portfolio chip. Move the stepper from file/Buy.tsx:232 into the page head so your own buildings show it too. src/ui/panels/MarketPage.tsx:237: call keepOrder with the All buildings order; Compare (about 1054) keeps the compared list.
- **Where:** src/ui/docket/Docket.tsx:87; src/ui/listOrder.ts; src/ui/panels/file/Buy.tsx:232; src/ui/panels/MarketPage.tsx:237,1054
- **Watch out:** Next must keep the same desk open. Buildings sold since the notice must be skipped.

### Job 24. Open LOI shows the offer, and your counter is kept (worth 3 of 5, small)

Now Open LOI lands in five sliders with Sign off the screen, and a counter you were writing is lost; then you see Sign, Counter and Decline first, and your counter waits for you.

- **Build:** PropertyFile.tsx:966 and 1026, LeasingPage.tsx:261 and read.ts:639: open the offer in its plain view. src/ui/panels/LoiNegotiate.tsx:274 to 278: hold the counter's terms in a store map by LOI id, cleared when it is sent or the LOI ends, and show sliders only after Counter. src/ui/panels/DealsPage.tsx:616: go back to the last tab unless a notice asked for another.
- **Where:** src/ui/panels/LoiNegotiate.tsx:274-278; src/ui/panels/DealsPage.tsx:616; src/ui/panels/file/PropertyFile.tsx:966,1026; src/ui/panels/LeasingPage.tsx:261
- **Watch out:** If the tenant changes its terms while a counter waits, show the new terms beside the kept ones.

### Job 26. Needs attention means it needs you (worth 3 of 5, small)

Now Needs attention picks out all 13 of your buildings and hides a waiting offer behind '+5'; then it counts only what needs an answer, loses money or fails a test, answers first.

- **Build:** src/ui/panels/PortfolioPage.tsx:235 and 395: count a building when it has an open attention row that asks for an answer, r.cf < 0, or a failed test (testNote with a fail). Leave out passing tests, loans that renew by themselves, and plain notices. Line under the address (about 494 to 514): put rows needing an answer first and drop a passing test. src/ui/docket/Docket.tsx measure() (54 to 62) and 218: the 'N more below' count includes folded rows, and one click shows all.
- **Where:** src/ui/panels/PortfolioPage.tsx:235,395,494-514; src/ui/docket/Docket.tsx:54-62,218
- **Watch out:** Do this after the bids and renewal items, since both change which rows ask for an answer.

## Q5: A building's page and the buying page

### Job 13. The Sell desk works at the price you should expect (worth 4 of 5, small)

Now 'Selling is $196K ahead' is worked at your hoped price; then it uses the best bid, or the broker's estimate, and says which.

- **Build:** src/ui/panels/file/Sale.tsx about 285 to 303: call holdVsSell at the best live bid if there is one, else at useBestBid(...), else at the price in the box. Closed row: 'Hold is $700K ahead at $3.56M'. Work the 'What you keep' line at the same figure, with the asking price's sum inside the open row. On the price bar mark 'Broker expects $1.59M' in place of the Appraisal mark when that sits on top of Asking.
- **Where:** src/ui/panels/file/Sale.tsx:285-345
- **Watch out:** When the player drags the price, the row must still say what price it uses. The Sell desk is on the owner's mockup list (sell-desk-idea.png, #2214): check that work first. Read in code, not seen on screen by me.

### Job 16. Build desk says your own money first, and where it comes from (worth 4 of 5, small)

Now the $2.46M you must put in is the smallest figure, with '$4.7M left' beside $2.35M cash; then it comes first and reads '$2.35M cash, $111K from your line'.

- **Build:** src/ui/panels/file/Build.tsx ResultStrip (about 1430 to 1460): put Equity first in pf-strip-figs. Its note is '$X cash, $Y from your line' when d.need.whole is over game.cash, else '$Z cash left'; keep the short and fund cases. The Use line shows the design's real shares, 'Shops 62%, apartments 38%', rounded so they add to 100. Show the 'if empty' profit only when it differs from the leased one by more than 5%.
- **Where:** src/ui/panels/file/Build.tsx:1430-1460
- **Watch out:** 'Profit $564K leased, $565K if empty' looks wrong: find what 'if empty' measures before hiding it, it may be a real fault.

### Job 12. Income and occupancy charts end at today (worth 4 of 5, small)

Now the card says $86K and the chart under it ends at $173K; then the line's last dot is the figure in the card.

- **Build:** src/ui/panels/file/Income.tsx: append one point for game.month to the NOI line (41) and to OccHistory, using the same NOI and occupancy the page's tiles show, unless hist already ends this month. occRange (57 to 62): include today's occupancy and return 'N% at each quarter end' in place of 'N% throughout'. For flats add 'Units empty 1 of 12' to the table at the top.
- **Where:** src/ui/panels/file/Income.tsx:20-72
- **Watch out:** Check that history and the tile use the same NOI (cash or contract). If they don't, a new jump at the end would be false: chart the tile's kind.

### Job 32. Why a building's value changed, where the value is (worth 4 of 5, medium)

Now a $654K fall is explained four clicks deep and the parts don't add up; then the Value desk's first row says '−$654K, market −$986K' with last year's figure beside each step.

- **Build:** First, small: in src/ui/panels/file/Sale.tsx add the OwnAppraisal block (PropertyFile.tsx:1438) as the first closed row of the Value desk, 'Jan 2001 appraisal, −$654K, market −$986K'. Second: engine-rs/src/month/apprmonth.rs why_moved (28 to 42) saves last January's rent, cap rate and recent sales figures with the appraisal and splits 'Market' into those three, with the rest under 'Other'. PropertyOverview.tsx 565 to 595 shows 'was' beside each line of 'At today's market'.
- **Where:** src/ui/panels/file/Sale.tsx; src/ui/panels/file/PropertyFile.tsx:1438; src/ui/panels/PropertyOverview.tsx:565-595; engine-rs/src/month/apprmonth.rs:28-42
- **Watch out:** Today 'Market' is everything other than leases and condition, so the split must add up exactly to the change. New saved fields must be optional for old saves.

### Job 14. January says one thing, with January's figures (worth 4 of 5, small)

Now January sends three messages and the review note shows +3.0% while its page says +7.7%; then one message, with the same figures as the page.

- **Build:** src/state/store.ts yearTold (665 to 681): work out standingOf(next) and firmYear inside the pushed callback, after the month's answers are in, not when the list is built. src/state/moneyCards.ts:302 and 311 to 314: drop the two timed appraisal messages and add 'Appraisals +$1.2M' to the review line. Skip the estimate message when it was already said this year.
- **Where:** src/state/store.ts:663-681,789-802; src/state/moneyCards.ts:302,311-314; src/shared/years.ts:33
- **Watch out:** The reason I give for the wrong figures (worked out before the answers land) comes from reading the code: confirm it with one January. The clock's stop decision must not wait on it.

### Job 29. An owner who said no, said once (worth 3 of 5, small)

Now the page says 'Ask again from Sep 2005' in red, then takes offers with a price already filled in that won't work; then it says it once and leaves the box empty.

- **Build:** src/ui/panels/file/Buy.tsx, off market view: drop the 'Ask again from' sentence from the red box and keep it once under the Offer button. When the owner's words say the price must be far over the usual, leave the price box empty and the button reading 'Offer'.
- **Where:** src/ui/panels/file/Buy.tsx (off market owner, picture 11.png)
- **Watch out:** Never fill in a price likely to work: that gives away the owner's number.

### Job 40. An open building page stops flashing zeros (worth 3 of 5, medium)

Now the page reads 'Score 0/100' and '$0.00' for half a second after each month; then last month's figures stay until the new ones arrive.

- **Build:** src/iface/runtime.ts:1070 to 1085: when a read misses, look up the latest answer kept for the same read on the same building (key without the month and changed arguments) and return it with stale: true, as the line above already does for an exact key. PropertyFile.tsx:1194 keeps drawing while the answer is stale.
- **Where:** src/iface/runtime.ts:1070-1085; src/ui/panels/file/PropertyFile.tsx:1194
- **Watch out:** The code warns against ever using another building's answer: match the building exactly and test switching quickly between two. Buttons that spend money must wait for a fresh answer.

## Q6: City, Market, Competitors, small pages

### Job 25. Your own listings stop crowding the buying list (worth 3 of 5, small)

Now 11 of the first 18 rows for sale are your own; then yours come last, all shaded the same, and Market stays lit in the menu.

- **Build:** src/ui/panels/MarketPage.tsx (1289 to 1303): sort 'mine' rows after the others under a row 'Your listings, 11' that folds shut. src/ui/system/components.css:237: give row-me and row-mine the same weight as the even row rule, by adding '.app .tbl tbody tr.row-me:nth-child(n) td' and the row-mine twin at line 240. MarketPage.tsx 143 and 390: call openProperty (store.ts:1719) with Market as the source in place of setPage('property').
- **Where:** src/ui/panels/MarketPage.tsx:143,390,1289-1303; src/ui/system/components.css:237-240; src/state/store.ts:1719
- **Watch out:** A comment in the code says your own rows are there on purpose, so fold them, don't delete them. The count should say what can be bought, 'For sale 22'.

### Job 37. The city's market pages agree with each other (worth 3 of 5, medium)

Now offices are an 'acute shortage' with 15.5% to let, and Today says no lots for shops while Land lists one; then the pages use the same figures and plain dollars.

- **Build:** engine-rs/src/month/econ.rs market_balance (756 to 764): say 'acute shortage' only when availability is also under the class's normal level, else 'landlord's market'. src/ui/panels/markets/SinceAndAct.tsx:174: count lots from the same list the Land page shows, and give the gain as '$96/sf', not bps, here and in the Today table. SinceAndAct.tsx rollAhead (140 to 152): measure each lease against the rent for its own use (t.use), as the Leasing page does. markets/vacantLots.ts (36 to 66): beside 'Land, per buildable sf' show last January's middle price of the same lots.
- **Where:** engine-rs/src/month/econ.rs:756-764; src/ui/panels/markets/SinceAndAct.tsx:140-152,174; src/ui/panels/markets/vacantLots.ts:36-66; src/ui/panels/markets/Land.tsx
- **Watch out:** market_balance is read only by a query, so the towns don't change. Use the normal vacancy the engine already holds, not a new number. Opening land prices are on hold: change what is shown, not the prices.

### Job 27. Lots show the money to be made (worth 3 of 5, small)

Now lots are ranked by '2.27x' and the price bar stops at $121K; then the column says '+$135K', and the bar runs to the $241K a builder can pay.

- **Build:** src/ui/panels/MarketPage.tsx, land table: replace the Residual/asking column with 'Gain', residual less asking, as 'Your buildings to replace' does, sorted highest first; keep the ratio in the hover. src/ui/panels/file/Buy.tsx, lot price bar: set its end to the larger of today's end and the residual, and mark it 'Worth to a builder $241K'.
- **Where:** src/ui/panels/MarketPage.tsx (land table); src/ui/panels/file/Buy.tsx (price bar)
- **Watch out:** Judged from the hunter's pictures 10 and 17 and their answers, I did not open the lines. Lots with no stated price have no gain: list them last.

### Job 38. Every city figure has its reason beside it (worth 3 of 5, medium)

Now jobs, rents, vacancy, cap rates and the base rate move with no reason on their page; then each has the Drivers link that Land has, with the same job count.

- **Build:** src/ui/panels/markets class pages and Capital markets: put WhyButton beside asking rent (rentWhy), availability (vacWhy), cap rate (capWhy) and base rate (rateWhy), all ready in src/ui/whyLinks.ts. src/ui/panels/EconomyPage.tsx:101: the same for Jobs and Unemployment, using why_town's entry; at 111 show the industries that moved most. engine-rs/src/month/why_econ.rs why_town: use the page's filled jobs and this month's rate. engine-rs/src/month/econ.rs 884 to 912: explain the land move over the year the page shows, name builders' bidding first when it moved most, and quote rent for the use most lots are priced on.
- **Where:** src/ui/whyLinks.ts; src/ui/panels/EconomyPage.tsx:101,111; src/ui/panels/markets/; engine-rs/src/month/why_econ.rs; engine-rs/src/month/econ.rs:884-912
- **Watch out:** The links are the small, safe half: land them first. The land words change saved text only, not prices. I read the land reason in code; the two job counts are from the hunter's play.

### Job 42. One figure for one thing (worth 3 of 5, small)

Now the same listing shows 5.91% on one page and 5.48% on another, and one lender has two 'Max LTV'; then each has one figure, or a label that says why it differs.

- **Build:** src/ui/panels/DealsPage.tsx askCap (412 to 419) and MarketPage.tsx 895 to 897: use one shared function, the income a buyer works from with taxes reset at the ask (inPlace), on both. src/ui/panels/BanksDesk.tsx 24 to 28 and 88: show the lender's limit after its own cut, the figure the chart uses. src/ui/panels/file/PropertyFile.tsx:1308: label 'Lender's figure $4.19M, moves part way to the appraisal each year'.
- **Where:** src/ui/panels/DealsPage.tsx:412; src/ui/panels/MarketPage.tsx:895; src/ui/panels/BanksDesk.tsx:24-28,88; src/ui/panels/file/PropertyFile.tsx:1308
- **Watch out:** DealsPage says it uses contract income on purpose, not this month's cheque. If free rent is the difference, settle which one bidders use in the engine and put that on both.

### Job 30. Empty space and loans due are in plain sight (worth 3 of 5, small)

Now you must subtract to find the empty space, and loans due sit under nine lenders; then the bar shows '4,392 sf empty', and loans due come first.

- **Build:** src/ui/panels/file/PropertyFile.tsx, Leasing desk: make the 'Leased 9,312 of 13,704 sf' row a bar with the empty part labelled '4,392 sf empty', and drop '1, 2,568 sf' beside Vacant blocks. Capital, Lenders page (the page that mounts src/ui/panels/BanksDesk.tsx): move 'Loans due within 2 years' above the lender table.
- **Where:** src/ui/panels/file/PropertyFile.tsx (Leasing desk); src/ui/panels/BanksDesk.tsx and the Lenders page that holds it
- **Watch out:** Judged from pictures 04 and 18, not from the lines. Space let but not yet begun is not empty: give it its own shade.

### Job 41. Rank counts a firm's own money, not its investors' (worth 3 of 5, medium)

Now a competitor passes you by raising a fund, though investors' money is left out of yours; then theirs is left out too.

- **Build:** engine-rs: where rivalEquity (iface/gen/standing) and street_board (month/monthclose.rs about 551) work out aum less debt plus cash, take off the part of the firm's fund that belongs to its investors, as portfolio_mark_seen does for the player (monthclose.rs 236 to 291). src/ui/panels/streetRank.ts and the competitors table then follow. Show 'investors' money' as its own column.
- **Where:** engine-rs/src/month/monthclose.rs:236-291,551; src/ui/panels/streetRank.ts; the rivalEquity read
- **Watch out:** eqHist is read by town logic (rivalsmonth, investors, cityjobs, corporate): leave it alone and change only rank and display, or the towns move. Year marks and goals use rank, so old years need a note. Check first that each firm's record says how much is investors' money; I did not find it.

### Job 45. Small display faults (worth 2 of 5, small)

Now −26.7% and +36.5% look alike, a chart cuts off its dollar signs and an empty lot says 'Open building'; then each reads right.

- **Build:** Leasing rent roll: colour the 'vs market' column as 'vs appraisal' in Market is. src/ui/why/Career.tsx:49: L = 72; break the median line in a month when the number of firms changes. FundDesk.tsx:303: shade the pressed Yes or No. Owner lines: no second full stop after 'Co.'. file/Debt.tsx 548 to 554: line the figures up at the top. GlanceCard.tsx:153: 'Open lot' for land. file/Sale.tsx:318: the row says costs but the picture shows what you keep; check which and name it.
- **Where:** src/ui/panels/LeasingPage.tsx; src/ui/why/Career.tsx:49; src/ui/panels/FundDesk.tsx:303; src/ui/panels/GlanceCard.tsx:153; src/ui/panels/file/Sale.tsx:318; src/ui/panels/file/Debt.tsx:548
- **Watch out:** In code the Sale.tsx row adds up costs, loan and tax, so its name may be right already. Leave the Perf button: the owner may use it.

## Waits for the owner

### Job 11. Inherited buildings start at their true value

Now the buildings you inherit open 28% under the game's own appraisal and jump a year later; then the right figure stands from day one.

It raises the net worth and the credit a player starts with, and "too easy" is on hold.

- **Build:** engine-rs/src/creation/inherit.rs:117 to 122: replace owned_holding_value_from_rec, which hands back the rough cost set at line 109 because yrApprY is none (credit.rs:220), with live_holding_value. Use that figure for the appraisal, the assessed value and the first message.
- **Where:** engine-rs/src/creation/inherit.rs:109-122; engine-rs/src/month/credit.rs:220
- **Watch out:** Opening net worth, the family loan, the credit line, property tax and rank move with it. Measure all five over several towns, and tell the owner the new opening net worth, since 'too easy' is on hold. Don't change the cost basis for tax without a look.

## Looked at and left as it is

- Already done on main in #2212: a package now stays for sale until it is sold or withdrawn. I checked the code.
- Loans on packages would make cut price packages easier to buy, and 'the game is too easy' is on hold. Each building can already take a loan after closing.
- Seldom met, needs a new saved field, and saves one visit when the work ends.
- Buying out only the tenant who pays least would earn money for little under today's buyout price. It needs a new price rule, not a button.
- A real rule set on purpose: the code says lending to firms is paid from cash, never from the credit line. Borrowing to lend is not a needless block.
- Rare: it needs open talks on one building of a firm at the moment you buy the whole firm. Ending the talks is one press.
- The owner ruled in October 2026 that central bank cards always stop, and the code notes it.
- The rule is deliberate: it was added after the only tenant of a building was let go unseen. A size floor would bring that back.
- Seen once, costs one press, and other bidders are a real reason to answer again.
- The finder could not tell whether the figure is wrong, and the answer sheet says $51K is right as labelled.
- The two rents measure different things, going asking rent and the rent for that space. Opening rents are on hold, and nothing shows a fault.
