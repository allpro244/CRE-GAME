# Every confirmed finding, with steps, seeds and fix

Part of `broadway-and-wall/FINDINGS_MANY_PLAYERS.md`. Find one with `grep -n -A 16 "^## KEY$"`. Tested at `9f7c0cb`; line numbers are from that commit.

Seeds read `size/map seed/market seed`. "Script" means a check run straight on the engine. "The p05 save" means that player's own game, whose seeds head its diary. A save is kept only for the worst bugs and exploits: `gunzip` it, then load it.

## APPROVAL-DATES
**Before the city answers, the Build desk's opening and lease up dates leave out the 19 months of approval**
- Type bug. Hurt 4, often 5, job medium, checker's confidence high.
- Hit by: developer, bad player, forecasts, realism, words and layout (p05-7, p11-8, p23-2, p18-3, p19-4)
- What happens: The title says 'opens 2001', the Pro forma says Construction 14 mo, Apr 2001, Lease-up Dec 2004, while the same page says 'City approval 19 mo, answer Sep 2001'. After filing the dates do not move. They should be Nov 2002 and Jul 2006. The dates come right once the city has answered. The figures ignore the wait too: costs are today's, land carry covers only the building months, and the forecast of coming supply starts from today, while competitors' plans count the 19 months. The $26K a year of staff is only a note, not in the profit.
- Should happen: Dates and land carry should start after the city's answer: open about Sep 2017.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 145 North Exchange Pl, Jul 2014; 765 North Exchange Pl, Jan 2000
- Steps: Buy any vacant lot, open the Build desk, open Pro forma, and compare the Done column with the text under File plans.
- How it was checked: Fresh Town 50801/70801, bought 310 Slipway Rd, Feb 2000, Design building, Mixed-Use, 3 floors, Use market figures, Pro forma. Filed the plans and read it again. Read how the plan is asked for, and compared plans with 0 and 19 months of lead on 236 Post Office Sq.
- Seeds: town/50801/70801: built Apr 2001, city answers Sep 2001, same before and after filing
- Code, on purpose or not: Not on purpose. The approval rule itself is (FINDINGS_BUILDERS.md:140). StageTable is given from={game.month} at src/ui/panels/file/Build.tsx:1240; scheme.ts never sends leadM, which the engine accepts (engine-rs/src/actions/dev.rs:630) and competitors use (engine-rs/src/month/firmreview.rs:312).
- Fix: In src/ui/panels/file/Build.tsx pass from={max(this month, plansAt(...).at)} to StageTable, add a 'City approval' row, and use the same month in the 'opens' title. Send leadM = months still to wait in the custom options of deskScheme (src/ui/kit/scheme.ts), and carry the land over those months.
- Evidence: [picture](shots/approval-dates.webp), [save](saves/approval-dates.bwsave.json.gz)

## APPRAISAL-GAP-a
**Best bids come in about 7 to 23% under appraisal, and the likely bid is shown only after you buy**
- Type missing. Hurt 4, often 5, job small, checker's confidence high.
- Hit by: fixer, dealmaker, forecasts (p08-2, p06-4, p18-6)
- What happens: The typical best bid was 77, 82, 93, 80, 77, 79, 83 and 86% of the appraisal across the 8 runs (about 430 sales). So the usual gap is 7 to 23%, not always 30%, and roughly one sale in ten reaches the appraisal. Buildings bought at the ask typically drew best bids about 20% under what I had just paid. The game already works out a likely best bid before purchase (typically 72 to 79% of appraisal) but the deal page of a listed building shows only the appraisal and 'vs appraisal'.
- Should happen: The deal page should show the broker's estimate of the best bid before I sign, beside the appraisal. A dealmaker's one question is what he can sell it for.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Any listed building. Dates 2001 to 2011, mostly apartments and shops
- Steps: Load jul06, open 599 Federal St from Market and look for any resale figure. Buy it, open the sale page and read "Best bid, broker's estimate".
- How it was checked: Fresh Town game, map 50901, market 70901, Jan 2000. Opened 302 Coenties Slip: ask $2.63M, appraisal $3.48M, page says 24.3% under appraisal. No resale or best bid figure on the deal page or in Facts. Bought it and opened Sell: best bid estimate $2.74M, usual range $2.45M to $3.02M. Listed it at $3.48M: no bids by the offer date. Then by script bought at the ask and relisted at the appraisal on 8 runs over 7 seeds, and compared the best bid with the appraisal.
- Seeds: town/50901/70901: page, 302 Coenties Slip, estimate 21% under appraisal, no bids at appraisal; hamlet/50902/70902: best bid 77% of appraisal; hamlet/50903/70903: 82%; hamlet/50904/70904: 93%; town/50905/70905: 80%; hamlet/50906/70906: 77%; hamlet/50931/70931: 79%; hamlet/50932/70932: 83%
- Code, on purpose or not: src/ui/panels/PropertyOverview.tsx:149-190 (KeyFigureStrip) already works out the best bid for buildings you do not own, but listed buildings now open in file/Buy.tsx, which lacks it. TODO.md:375 and :577 list the appraisal gap as partly open. FINDINGS_FIRST_TIME_PLAYER.md:142 says the player is not told; fixed on the Sell panel only.
- Fix: In src/ui/panels/file/Buy.tsx add the two rows Sale.tsx already has (Best bid, broker's estimate, and Usual range of best bids) to the price table, using streetBestBid and bestBidRange. Fix BESTBID first so the figure can be trusted.
- Evidence: [picture](shots/appraisal-gap-a.webp)

## LOAN-MIN
**The loan page at purchase never shows the lender's minimum DSCR, its test date or the prepayment penalty**
- Type missing. Hurt 4, often 5, job small, checker's confidence high.
- Hit by: heavy borrower, first ten minutes, recession (p13-1, p20-6, p04-7)
- What happens: The purchase page prints recourse and the LTV covenant only. It omits the DSCR minimum, first test date and prepayment, though the refinance form shows them. In some towns most debt fund loans start below their own minimum with no warning (8 of 13, 11 of 11, 8 of 11), in others none (0 of 11, 0 of 14). 10 yr fixed loans carry a day-one payoff penalty of 11.7% to 18.5% of the loan, also unsaid. When DSCR limits the loan size, the page does show that sizing minimum.
- Should happen: The minimum and the first test date should be on the loan page beside the DSCR, before you sign.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Great City, map 42313, market 72313, 237 Church St, Jan to Mar 2000. Also 295 Exchange Pl (Town, map 42013) and 55 Front St (Hamlet, map 42213).
- Steps: Load t4_start, open 237 Church St, press Offer, read the whole loan panel, press Close, then 1 yr.
- How it was checked: Fresh Town 50101/70101, $20M, Jan 2000, 256 Broad St $1.82M with Cordage $1.59M: page says DSCR 1.03x, non-recourse, LTV covenant 92%, matures Jan 2003. Right after Close the building says Min 0.90x. Fresh Town 50104/70104, $5M, 98 Lexington: Cordage preselected at 0.80x, page silent; after Close: 'DSCR below minimum. 0.80x, min 0.90x. First test Mar 2001.' Script on more towns counted Cordage loans whose page DSCR was already under the signed minimum, and read 10 yr fixed penalties on closing day.
- Seeds: town/50101/70101: page silent, 0 of 11 below minimum, penalty 15.6 to 18.5%; town/50102/70102: 8 of 13 below minimum, penalty 14.1%; town/50103/70103: 0 of 14; town/50104/70104: page silent, one bought at 0.80x against 0.90x (script timed out); town/50105/70105: 11 of 11, penalty 14.9 to 16.5%; town/50106/70106: 8 of 11, penalty 11.7 to 11.8%
- Code, on purpose or not: nothing found. src/ui/panels/purchaseTerms.ts:86-91 loanFacts prints only recourse and LTV; src/ui/panels/RefiDesk.tsx:306-311 prints all of them.
- Fix: In src/ui/panels/purchaseTerms.ts loanFacts, add the DSCR covenant with its first test (coverageTestWords in src/shared/debt.ts) and prepayment (prepayWords in RefiDesk.tsx). Turn DSCR red when it is under the minimum.
- Evidence: [picture](shots/loan-min.webp)

## LISTING-LOAN
**A listing often shows only the dearest loan, at a loss, while cheaper loans would earn**
- Type confusing. Hurt 4, often 5, job small, checker's confidence high.
- Hit by: words and layout (p23-1)
- What happens: On 30% to 95% of opening listings the one loan shown is not the cheapest available. On 8 to 27 listings per town it is shown at a loss while another loan would earn. Median rate gap 1.1 to 1.5 points (4.2 in one town). It happens when no loan is picked as usual, so the table falls back to the least cash loan, normally the debt fund. The contract page lists every loan and usually opens on All cash in that case.
- Should happen: The listing should show the loan the contract page will pick, or the best two or three, and obey the fund's loan limit.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Town, map 42023, market 72023. Market, For sale, any building. 200 India Row Jan 2001, 264 Bridge St Feb 2001 and Apr 2002.
- Steps: Load 04-feb2001 or 07-fund. Market, For sale, All types, open 264 Bridge St and scroll to Financing. Press Offer at the asking price and compare the list of lenders.
- How it was checked: Fresh Town 50104/70104: 34 Vance St $4.455M shows only Cordage 6.65%, cash flow -$23K, plus All cash; its contract page then lists 12 loans from 5.28%. 98 Lexington shows only Cordage, -$19K, while First Harbor 5.35% gives +$35K. 256 Broad (50101) shows only Cordage 7.38% while First Harbor 6.32% was on offer. 134 Bridge St showed two loans correctly. Script counted opening listings in 5 towns at $2.5M and $20M.
- Seeds: town/50101/70101: 17 of 57 at $2.5M, 27 of 57 at $20M; town/50102/70102: 34 of 40, 38 of 40; town/50103/70103: 34 of 53, 36 of 53; town/50104/70104: 17 of 43, 25 of 43, seen on the page; town/50105/70105: 19 of 31, 23 of 31
- Code, on purpose or not: src/ui/panels/file/Buy.tsx builds the table from the usual loan or else the least equity loan (about 528-572). The page does not say other loans exist.
- Fix: In src/ui/panels/file/Buy.tsx, always include the lowest all-in rate loan in the listing's Financing table beside the least cash loan, with a count of other lenders.
- Evidence: [picture](shots/listing-loan.webp)

## SKIP
**Next decision runs one to three years past lapsing tenant requests, big notices and recessions**
- Type boring. Hurt 4, often 4, job small, checker's confidence high.
- Hit by: newcomer, careful landlord, lazy player, recession, boredom (p01-7, p03-6, p10-4, p10-7, p20-4, p24-6)
- What happens: With 4 buildings and auto-lease on, the longest presses were 24 to 36 months in every seed, and 12 to 36 months took up much of the ten years. With auto-lease off the longest were 12 to 18 months, with 19 to 25 presses in 8 years. With it off, 30 of 31 tenant requests with an answer date lapsed inside a press. About 21 of 28 recession starts were passed without a stop. Corrections: the 36 month limit does have a message, 'Advanced 3 yr. Net worth +$301K', but it does not say why it stopped or that a building emptied. Loans that renew themselves pass on purpose. A loan test forecast to cost real cash now does stop it. The stop text of Next decision also leaves out 'Market now in recession', which 1 yr does say.
- Should happen: It should stop when an open item runs out, and before the date of a loan test that is forecast to fail.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Jan 2001 to Mar 2003, setting "Clock stops for: What you own", which is the default
- Steps: Load yr1_dscr, close the card and press Next decision.
- How it was checked: Page: Town 50517/70517, 4 buildings, auto-lease on, one press in Feb 2000 landed in Feb 2003 (36 months). In the same run 113 Milk St went from 100% to 33% let. Page: Town 50501/70501, a rent cut request with an answer date of Apr 2000 lapsed inside a Feb to Aug 2000 press, and the next press ran 18 months. Page: player save yr1_dscr repeated, Jan 2001 to Mar 2003, 26 months. Harness on default clock, 6 seeds with auto-lease on (10 years) and 5 seeds with it off (8 years).
- Seeds: town 50517/70517 auto on: 36 months on the page, 36 in harness; hamlet 50511/70511 auto on: longest 26, 15, 14, 12; auto off: 16, 14, 13; hamlet 50516/70516 auto on: longest 36, 20, 17, 14, 13; auto off: 12, 11, 10; hamlet 50520/70520 auto on: longest 29, 15, 12, 12; auto off: 17, 12, 11; town 50512/70512 auto on: longest 24, 19, 18, 17, 16; town 50513/70513 auto on: longest 27, 19, 13; auto off: 18, 11, 10; town 50517/70517 auto off: longest 13, 11, 7
- Code, on purpose or not: Partly on purpose. test/attention.mjs says a relief letter is soft and never stops the clock; test/quiet-clock.mjs: 'the clock stops for decisions, not for notices'. But the setting reads 'Loans, leases and bills that need an answer' (GameSetup.tsx:58-62), and a relief request needs an answer by a date.
- Fix: In engine-rs/src/attention.rs make the tenant request item (about line 165) stop the clock in its last month to answer, and stop once each January with the annual review. In store.ts advanceUntil (line 1886) add the marketTurn words that 1 yr already uses.
- Evidence: [picture](shots/skip.webp)

## FAILED
**Firms that closed debt free, paid out, merged or retired are all shown as "Failed"**
- Type bug. Hurt 4, often 4, job small, checker's confidence high.
- Hit by: raider, recession, rival watcher, boredom (p21-2, p20-8, p09-6, p24-11)
- What happens: Fresh game: Delaney Holdings reads "Failed Jul 2001" with $28.43M distributed, no debt and Recent activity None. Its stored reason is wound up. Kestrel Investors, merged into another firm, also reads "Failed Sep 2001". The Distress panel the same day says Firms failed 0. In 8 seeds only 8 of about 158 ended firms really failed; the rest wound up, merged or retired. On player saves 14 of 175 and 7 of 103 really failed. The open item "Pelletier Property Group closed" has no detail line (it had paid out $12.4M), and clicking it opens Deals, which has nothing about the firm. The page should say Closed, Merged into X, Retired or Failed, with the amount paid out.
- Should happen: "Closed Oct 2003, paid investors $48.59M", with the last deals still listed. Keep Failed for firms like Tallow Lane in Feb 2021, which really went under.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Oct 2001, Oct 2003, Apr 2007. City, Competitors, firm page
- Steps: Load dec2003 save, open City, Competitors, find Northcote Capital. Compare with Distress, Firms failed.
- How it was checked: Played a fresh Great City to Jan 2002 on the page and opened ended firms. Ran 8 harness games and compared each ended firm's stored reason with the page label. Also loaded p24 jan2002, played to Sep 2002 and clicked the "Pelletier Property Group closed" item.
- Seeds: Great City/51011/71011 (page): 4 of 4 firms opened were wrongly Failed; town/51001/71001: 11 ended, 0 failed; town/51002/71002: 41 ended, 3 failed; city/51003/71003: 11 ended, 0 failed; town/51004/71004: 38 ended, 0 failed; hamlet/51005/71005: 18 ended, 0 failed; town/51006/71006: 19 ended, 1 failed; hamlet/51007/71007: 4 ended, 4 failed; town/51008/71008: 21 ended, 0 failed
- Code, on purpose or not: Not on purpose. src/ui/panels/StreetDesk.tsx:385-391 prints Failed for any end month and ignores endReason, while engine-rs/src/month/opening.rs:64 counts only real failures. rival-gone has no route in engine-rs/src/actions/street.rs, so it falls to the default, Deals.
- Fix: In statusOf (src/ui/panels/StreetDesk.tsx) use endReason: Closed, Merged into X, Retired or Failed, and add the amount paid out. Give rival-gone items the same reason and a route to the firm's page in route_attention (engine-rs/src/actions/street.rs).
- Evidence: [picture](shots/failed.webp)

## NO-LEAVING-NEWS
**Big tenants give notice or sign elsewhere without a stop, and empty space drops off Open items**
- Type missing. Hurt 4, often 4, job medium, checker's confidence high.
- Hit by: real estate pro, careful landlord, boredom (p02-7, p03-7, p24-1, p24-2)
- What happens: Three true parts. 1) A tenant can sign for a rival's new building years ahead and you are not told: at 1295 Stone St tenants with 71% of the space had signed elsewhere (leases to Sep 2017 and Feb 2021). Open items, To do and the rent roll at the top said nothing; only the expiry list lower down says 'leaving'. 2) Notice from a tenant with 25% or more of a building (over 10 cases) never stopped the clock by itself; it is a row for one month. 3) A tenant that left has a row for two months, then the empty space has none. Corrections: a leaving or bankruptcy is listed in its month, and a bankruptcy does stop the clock when the tenant paid 10% or more of all your rent (about 14 of 21 stopped).
- Should happen: A landlord hears first and can fight for the tenant. This is the news to stop the game for.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 1295 Stone St 2013 to 2015, 901 Broad St Jan 2003
- Steps: Load irongate2015, open 1295 Stone St, read To do, then scroll to Lease expirations.
- How it was checked: Loaded irongate2015 (Oct 2015) and read 1295 Stone St. Replayed nov2003 and dec2004. Own game, Hamlet 50511/70511: Driftwood Pet Supply, 82% of 179 Exchange Pl at $197K a year, gave notice in May 2008; Next decision ran Feb to Nov 2008 past it and showed only 'left 179 Exchange Pl' once it was gone. Harness: 5 seeds, 8 to 10 years each.
- Seeds: hamlet 50511/70511: 82% tenant's notice passed, 79% tenant's notice passed in the auto-lease off run; hamlet 50520/70520: two big notices, 57% and 81%, neither stopped it; town 50513/70513: three big notices, none stopped it for that reason; town 50517/70517: five or more, plus 90% of 165 Prescott St ($178K a year) in the auto-lease off run; hamlet 50516/70516: 0 of 3 bankruptcies stopped it with auto-lease on
- Code, on purpose or not: The quiet rows are deliberate (attention.rs about line 355; test/quiet-clock.mjs: stops for decisions, not notices). The signed elsewhere news is written with no building attached (month/claimjob.rs:131-135, bbl None), so it can never reach Open items; that looks like an oversight.
- Fix: In engine-rs/src/attention.rs stop the clock when a tenant with 25% or more of a building gives notice (nonRenewM) or signs elsewhere (leavingFor). Mark such tenants 'leaving' in the rent roll. In src/ui docket/build.ts keep one row per building with a large empty commercial space until it is let or snoozed.
- Evidence: [picture](shots/no-leaving-news.webp)

## NO-APPROVAL-NEWS
**City approval of your plans never stops the clock and Portfolio still says Draft plan**
- Type missing. Hurt 4, often 4, job small, checker's confidence high.
- Hit by: developer, forecasts (p05-1, p18-4)
- What happens: Approval is written only as a news line. The clock stopped for 0 of 10 approvals and none became a lasting open item. 4 of 10 showed in Open items for that one month; the other 6 were crowded out because only the town's top 4 news lines are looked at. Ten months after approval Portfolio still said 'Draft plan' and the lot page To do said only 'Build, Vacant lot, Design building'. So 'never said' is a little strong, but nobody using Next decision will see it.
- Should happen: Approval is the moment a developer waits for. It should stop the clock and ask: break ground, change the design, or hold.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. Great City, map 41005, market 71005. Aug 2001, Apr 2002, Aug 2006, May 2010, Sep 2011, Feb 2016. Portfolio.
- Steps: Buy a lot, press File plans, press Advance past the answer month. Watch the messages, Open items and Portfolio. Or load the saved game from Aug 2001.
- How it was checked: Page: Town 50501/70501, bought 200 Jarvis St in Jan 2000, designed a shop, filed plans ('City answers Aug 2001'). Next decision ran Aug 2000 to Feb 2002, past the answer. In Jun 2002, ten months after approval, I read Portfolio, the lot page and Open items. Harness: 10 filed plans in 4 other seeds.
- Seeds: town 50501/70501: page, passed silently; hamlet 50511/70511: 1 of 1 shown for its month; town 50512/70512: 0 of 3 shown; town 50513/70513: 1 of 3 shown; city 50514/70514: 2 of 3 shown
- Code, on purpose or not: Not on purpose. engine-rs/tests/one_rule_for_approvals.rs demands the news line so that someone 'said the city had answered', so it was meant to be told. The line is in devplan.rs:323-328; nothing in attention.rs.
- Fix: Add an item 'Plans approved at X, you can break ground' in engine-rs/src/attention.rs attention_items that stops the clock in its month and stays until ground is broken. In PortfolioPage.tsx (about 529-531) take the label from plansAt() in ui/kit/scheme.ts: in review, then approved.
- Evidence: [picture](shots/no-approval-news.webp)

## WORKS-GAIN
**Gain after cost on replacements never shows up in Value: the appraisal rises by about the bill and no more**
- Type confusing. Hurt 4, often 4, job medium, checker's confidence high.
- Hit by: careful landlord (p03-4)
- What happens: After one year Value had risen by about what was spent, so the net gain was near nothing for nearly every building. Added up over the 33: about $13.2M spent, $15.7M of further gain promised, about none delivered. Example: apartments of 1917 at $2.67M, spent $288K, promised $603K, net -$176K after a year and -$332K after four. A few did gain later. The reason is that the appraisal already counts work that pays as done less its bill, while the page compares with the building left as it is. The owner's own test found the promise holds against that second yardstick over four years, so it is not false, but it is not what net worth will do, and the page never says so. Year 2 to 4 figures are noisy.
- Should happen: The gain shown should be close to what the next appraisals add, or say it only arrives when leases turn over and how many years that takes.
- First seen: careful landlord, New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003. 416 and 515 The Parade, Building, Capital replacements, Mar 2008 to Jan 2010
- Steps: Load mar2008, note the gain on the lobby at 416 The Parade, advance to Jan 2010 with no work, then load jan2010 (work done) and compare Value.
- How it was checked: Script on 6 fresh towns: bought let buildings, ran the same town twice, once untouched and once doing on one building only the parts the page says will gain. Compared the Value the player sees plus the building's cash, 1 to 4 years on, against the sum of gains promised. 33 buildings.
- Seeds: town/50701/70701: 8 buildings, promised $2,325K, net after 1 yr -$670K (one lost a tenant, -$905K; the other seven +$235K); town/50702/70702: 4 buildings, promised $1,340K, net -$39K; town/50703/70703: 2 buildings, promised $836K, net -$5K; town/50704/70704: 6 buildings, promised $9,418K, net +$768K; town/50705/70705: 7 buildings, promised $1,507K, net -$111K; town/50706/70706: 6 buildings, promised about $253K, net about -$33K
- Code, on purpose or not: FINDINGS_RENOVATIONS.md section 1 and 4 state 'An appraisal hides it, and that is not cured', and KNOWN lists 'the seller gets the gain'. That is about value; no document or panel tells the player the green figure will not appear in Value. Sum: engine-rs/src/month/renovation.rs:80-109; label src/ui/format.ts:98.
- Fix: In Bench.tsx WorksLever (and ParcelDesk.tsx) say what the figure is measured against, and add the change to expect in the next appraisal, which is about nil after the bill where the appraisal already carries the 'Replacements that pay for themselves' line. Changing the appraisal itself is the owner's open decision.
- Evidence: [picture](shots/works-gain.webp)

## WORKS-LOSS-a
**Parts past due notice and To do line give one cost and never say which jobs pay and which lose**
- Type confusing. Hurt 3, often 5, job small, checker's confidence high.
- Hit by: newcomer, first ten minutes, boredom (p13-2, p01-1, p24-8)
- What happens: Neither line says whether the work pays, though the page one click further knows. Most due parts pay by the page's figure: 168 of 186 in five towns. The wrong impression is therefore usually 'this is a bill' when it is a gain. Telling the player to do losing work is rarer, but in one town 14 of 49 due parts lost money, $2.66M of the $7.80M bill. The gain figure is itself overstated (see WORKS-GAIN), so it should be put right before it is shown in more places.
- Should happen: To do should say whether the job pays, and should not offer an appeal that cannot earn back its fee.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Town, map 42013, market 72013, 295 Exchange Pl, Jan 2000 and Jan 2001. Town, map 42113, market 72113, 54 Jarvis St, Jan 2001.
- Steps: Load t1_closed, read To do, press View parts. Then load t1_jan2001 for the tax appeal.
- How it was checked: Fresh Town, map 50701, market 70701, $20M, 4 inherited buildings, Jan 2000. Open items: 'Parts past due at 4 buildings, $454K to replace'. To do at 103 Federal St: 'Lobby due now, $38K.' Behind View parts: 'Gain after cost $334K'. Jul 2002: notice at $522K; 403 Vesey St To do 'Lobby due now, $66K', View parts says gain $514K. Then a script bought every listed building in 5 towns and split the parts due into gaining and losing by the page's own figure.
- Seeds: town/50701/70701: 22 parts due, 22 gain, 0 lose; town/50702/70702: 49 due, 35 gain, 14 lose ($2.66M of $7.80M); town/50703/70703: 47 due, 45 gain, 2 lose; town/50704/70704: 30 due, 29 gain, 1 loses; town/50705/70705: 38 due, 37 gain, 1 loses
- Code, on purpose or not: Nothing found that says the result is left out on purpose. The lines are built at src/ui/panels/file/read.ts:678 and src/ui/docket/build.ts:421, and engine-rs/src/attention.rs:354 for one building; none reads the 'left' figure.
- Fix: In read.ts (the 'cond' item) and build.ts (parts-fold), add the result from programEffect(...).left, for example 'Lobby due now, $66K, gain after cost $514K', and split the notice into parts that pay and parts that do not. Do it after WORKS-GAIN.
- Evidence: [picture](shots/works-loss-a.webp)

## ASK-MOON
**Countering a renewal with the highest rent possible almost never loses the tenant**
- Type exploit. Hurt 3, often 5, job medium, checker's confidence high.
- Hit by: breaker, leasing (p16-7, p22-6)
- What happens: Of 186 extreme counters on renewals, 47 were accepted at once, 102 came back with a final offer and 37 went to look elsewhere; 9 (about 5%) were lost. The final offer was not always better: in one seed 7 of 15 finals had a slightly lower rent, traded for a larger yearly raise. Page: Pennington Sensors went from $8.47 to $9.13 with bigger raises; Ropewalk Hearing Center from $20.94 to $20.53 with bigger raises, so the same net value. New tenants do walk more often. Countering a renewal at the top is close to free, though the card warns 'They may send a final offer or walk'.
- Should happen: A counter far over market should risk losing the tenant, so that a sensible counter is the better choice. The card says 'They may send a final offer or walk'.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. All buildings, Feb 2000 to Apr 2006
- Steps: Load saves/m7_fairley_card. Decide later, Leasing, LOIs, Counter, push rent to the top, Send counter. Try the same on any renewal.
- How it was checked: Pushed every slider to its worst for the tenant on every renewal letter in 6 fresh games of 84 months, and on two renewals on the page.
- Seeds: hamlet/50422/70422, town/50423/70423, hamlet/50424/70424, town/50425/70425, hamlet/50426/70426: 158 counters, 43 accepted at once, 4 lost; town/50427/70427: 28 counters, 4 accepted at once, 5 lost; town/50401/70401: page, final better than the first offer; town/50433/70433: page, final of equal net value
- Code, on purpose or not: engine-rs/src/month/respond.rs:52-58 tenant_answer: a tenant walks at once only from a best-and-final; ~303-321 a touring tenant may leave. No note says extreme asks should be free
- Fix: In tenant_answer (engine-rs/src/month/respond.rs:52), give a counter far above the tenant's limit a real chance of sending the tenant to tour or away, growing with the gap
- Evidence: [picture](shots/ask-moon.webp)

## CLOSEMARK
**After one low offer, the 'Est. close' mark shows almost exactly the least the seller will take**
- Type exploit. Hurt 3, often 5, job small, checker's confidence high.
- Hit by: dealmaker (p08-3)
- What happens: Before any offer the mark is a fair guess, mostly within about 15%. After one counter it is typically within 1% of the true target (dead on for most). Offering the mark and leaving it standing bought 37 of 44 and 45 of 56 buildings, typically a month later, while 5% under it bought 2 of 44 and 17 of 56. So one low offer reveals the price and haggling is solved. The seller often comes down to it only near the end of its listing, so bidding the mark the next month is often answered with a higher price.
- Should happen: Finding the seller's bottom price is the game in haggling. It should be a wide range, or something I learn from the owner's words and situation.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Every listed building, all years
- Steps: Load feb00, open each open deal, type the Est. close figure as the counter, advance one month.
- How it was checked: Town 50901/70901: 95 Mill St, ask $2.407M. Offered $2.10M, the seller countered $2.337M and the page put 'Est. close' at $2.20M. The engine's real target was $2,195,760. Then script on 7 seeds: mark against the true target before and after one offer, and on 2 more seeds offered the mark and left it standing.
- Seeds: town/50901/70901: mark $2.20M, true $2,195,760; hamlet/50901/70901: after one counter 0.97 to 1.002 of true; hamlet/50902/70902: 0.92 to 1.002; hamlet/50903/70903: typical 1.00, 0.85 to 1.005; hamlet/50904/70904: 0.99; hamlet/50906/70906: 1.00; town/50905/70905: 1.00; hamlet/50921/70921: mark bought 37 of 44, 5% under 2 of 44; hamlet/50922/70922: 45 of 56, 5% under 17 of 56
- Code, on purpose or not: src/ui/panels/file/Buy.tsx:787, comment 'WHERE THE SELLER IS READ TO SETTLE', and engine-rs/src/actions/acquire.rs:13-27 (settle_read): the mark is meant to be shown. Nothing says it should be exact.
- Fix: In settle_read (engine-rs/src/actions/acquire.rs:13-27) keep an error after the first counter and narrow it with each further one, and draw the mark in Buy.tsx as a range.
- Evidence: [picture](shots/closemark.webp)

## COST-BASIS
**Replaced parts are left out of Cost and of History, so gains, and the taxable gain on sale, are overstated**
- Type bug. Hurt 3, often 5, job medium, checker's confidence high.
- Hit by: fixer (p06-2)
- What happens: Cost never moves for a replaced part, though it does for a full renovation, a conversion and a new building. At 193 Highland Ave I paid $725K plus $84K of parts and sold for $730K: the game's record is a gain of $4,350, while equity multiple is 0.94x. It is worse than reported: the same figure sets the taxable gain, and replacements are not in the yearly tax sum either, so money spent on parts never lowers any tax. The part of the 0.91x at 510 State St not due to the lobby is leasing and selling cost.
- Should happen: Cost should include the parts I paid for, as it already does for conversions, and History should list each job with its price.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. May 2011, 510 State St sold card. Sep 2010, 270 Spring St and 263 Falby Ave, Value card and History
- Steps: Buy an empty building, note Cost on the Value card, replace the lobby, let it finish, look at Cost again: it has not moved. Sell it and compare Gain with Equity multiple.
- How it was checked: Fresh Town, map 50701, market 70701: Cost at 37 Front St was $641K, paid $55K for a lobby, four months later the lobby was in and Cost still read $641K, +0%. History, Events: 'None on record.' Script on 6 fresh towns: buy, replace parts, sell. Looked at the player's sold card for 510 State St.
- Seeds: town/50701/70701: 169 Assembly St, $87K of parts, cost unchanged at $364K; town/50702/70702: 298 Vesey St, $860K of parts, cost unchanged at $6.66M; town/50703/70703: 193 Highland Ave, $84K of parts, shown gain $4,350 at 0.94x; town/50704/70704: 15 Dock Sq, $2.83M of parts, cost unchanged at $32.3M; town/50705/70705: 297 Drydock Ave, $105K of parts, cost unchanged at $780K; town/50706/70706: 84 Merrow St, $263K of parts, cost unchanged at $945K
- Code, on purpose or not: engine-rs/src/month/devmonth.rs:667 books the part as 'capex' and never adds to costBasis; devmonth.rs:691 does add a full renovation. engine-rs/src/month/monthclose.rs:192 taxable income leaves capex out. ExitsRecord.tsx says gross gain is before selling costs, but nothing about repairs.
- Fix: Add the paid price to h.costBasis when a part is started, in devmonth.rs tick_auto_replace and in the start_program path in actions/dev.rs, as finish_renovation does, and record one property event for each job. It changes tax and depreciation, so it needs money tests.
- Evidence: [picture](shots/cost-basis.webp)

## WORKS-HIDDEN-a
**Before buying, a page with the rent roll open shows one lump for repairs, not what each part costs or earns**
- Type missing. Hurt 3, often 5, job medium, checker's confidence high.
- Hit by: fixer (p06-1)
- What happens: The buyer sees the total due now, the total due in two years, the names, and the appraiser's deduction. The split by part, the rent each adds, the gain or loss and the conversion study appear only once the deed is owned. So 'nothing is shown' is too strong, but a fix-up or a conversion cannot be worked out before the bid.
- Should happen: Once the owner opens the rent roll, a buyer should see the same parts table and conversion study, read only. Any real buyer does this sum before the bid.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. Town, map 41006, market 71006. Seen on every building from Jan 2000 to Aug 2013. Building page, before and after buying
- Steps: Open any off market building, press Approach owner, look for part costs or Convert: neither is there. Buy it, press View parts and Convert: both are there. Or load jan2005 or aug2013 in my saves folder.
- How it was checked: Fresh Town, map 50701, market 70701, May 2000, opened 19 Church St, for sale with its rent roll. It shows 'Replacements due now $155K, Roof, systems, lobby' and the appraisal line 'Replacements that pay for themselves -$196K'. Searched the whole page text and its buttons (Facts, History, Map): no cost for each part, no rent gained, no Convert.
- Seeds: town/50701/70701: 19 Church St, as above; layout claim, no more seeds needed
- Code, on purpose or not: No note says it is hidden on purpose. The table is in src/ui/panels/file/Buy.tsx:471-494, which already builds the building as it would convey. The conversion plan refuses any building not owned: engine-rs/src/actions/dev.rs:517-519, 'You do not own this building.'
- Fix: In Buy.tsx list the parts one by one with programEffect on the as-if-owned building, read only. The conversion study before purchase is a further step: planAdaptiveReuse needs an as-if-owned path.
- Evidence: [picture](shots/works-hidden-a.webp)

## EXTEND
**Tenants paying far over market always sign a long early extension at close to their old rent**
- Type exploit. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: real estate pro, careful landlord, leasing, boredom (p02-1, p03-2, p24-3, p22-1, p22-7, p22-11)
- What happens: There are no odds and no refusal; only lack of cash stops it. It costs 2% of the rent and the tenant gives up at most 12% of its rent. The more a tenant overpays, the longer the added term (2 to 8 years). For tenants more than 30% over market, the extended rent was 1.16 to 1.31 times market at the median by town, against 1.07 to 1.23 when the same kind of tenant wrote a normal renewal. So the gain is real, about 10 points at the median and far more in rare cases like Chapel Street. In fresh towns only about 2 to 7% of quotes were that far over market. Limits: it works only from about 9 months to 6 years before the lease ends. The trick of cutting the asking rent to get a longer term is half true: the term grew from 3 to 5 years for all, but rent also fell (for example $29.26 to $26.41) unless the tenant was more than 15% over market. The page shows the cost and the rent given up, never the gain over market.
- Should happen: A tenant paying 89% over market with 19 months left waits, or asks for a big cut. Some tenants should refuse, some should counter, and the rent should land near market.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. Great City, map 41002, market 71002, 1329 Stone St in Jan 2003, and every building after that
- Steps: Load loanfail2003, open Leasing, Expiring, and press Extend early on Nightjar Patent Law.
- How it was checked: Fresh town (map 50301, market 70301, $20M, 7 buildings): Leasing, Expiring, Extend early on three tenants (Cobblestone $14K, Dunmore $3,621, Sycamore Grill $12K). All three signed in one click. Loaded the p19 save of Feb 2005: Chapel Street Payroll Software, 8,523 sf at $26.20, 122% over market, was offered 7 more years at $23.06 for $39K, about 95% over market, with a live button. By script in 6 more towns I took every quote and compared it with normal renewal letters. I also set asking rents down 30% on the fresh game and read the quotes again.
- Seeds: town/50301/70301: 3 of 3 clicks signed; town/70311: 11 quotes over 30% above market, new rent 1.24x market median, 1.31x most; town/70312: 11 quotes, 1.17x, 1.22x most; town/70313: 19 quotes, 1.31x, 1.66x most; town/70314: 10 quotes, 1.19x, 1.26x most; town/70315: 3 quotes, 1.16x, 1.19x most; town/70316: 24 quotes, 1.20x, 1.31x most; p19 feb2005 save: Chapel Street about 1.95x market for 7 more years
- Code, on purpose or not: engine-rs/src/actions/leasing.rs:191-232 is a fixed formula with no test of the tenant's other choices. Normal renewals do weigh other buildings (month/streetmonth.rs:2344). src/ui/panels/file/read.ts:204-205 shows only the rent given up. No document defends the difference.
- Fix: In blend_extend_quote (engine-rs/src/actions/leasing.rs) cap the new rent at what the tenant would accept in a renewal, using the same comparison as renewal_for_player, and make the added term shorter, not longer, the more it overpays. Show the gain over market in src/ui/panels/file/read.ts.
- Evidence: [picture](shots/extend.webp)

## BACKUP
**Declining an offer, or a counter that fails, also throws away the backup buyer shown beside it**
- Type bug. Hurt 4, often 3, job small, checker's confidence high.
- Hit by: heavy borrower, dealmaker, bad player (p08-9, p04-9, p11-12)
- What happens: Declining lost the backup every time, 43 of 43. When a counter made the buyer walk the backup went too. The backup is sometimes the higher bid ($3,635K offered with $3,909K behind it), yet there is no way to take it: only the lower one has an Accept button. In p04's save the lost buyer came back two months later at $758K, so the loss may be only time. A 10% counter did not make the buyer walk in 37 tries, so that part is uncommon.
- Should happen: If the first buyer walks, the backup should be there to take. That is what a backup is for.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 142 Beacon Ave Aug 2010, 566 Ferry Slip Aug 2002
- Steps: Load aug02, open Deals, Your sales, 566 Ferry Slip, counter $2.85M and read the bids. The 2010 case has no save from before the counter.
- How it was checked: Loaded p04's aug2011 save on the page. 64 Larkin St: $702K offered by Fitzhugh & Co., 'backup $731K from Fitzhugh Capital'. Clicked Decline: the row now reads 'No offers'. By engine on p08's aug02 save, 566 Ferry Slip ($2.70M, backup $2.60M): countering at $2.75M or $2.85M made the buyer walk and left nobody. Script on 4 seeds.
- Seeds: hamlet/50902/70902: backup lost 13 of 13; hamlet/50903/70903: 6 of 6; town/50905/70905: 19 of 19, backup higher in 5 listed cases, up to 8%; hamlet/50906/70906: 5 of 5; p04 aug2011: repeated on the page; p08 aug02: repeated
- Code, on purpose or not: engine-rs/src/month/sales.rs:830 (decline_sale_offer) and actions/sell.rs:172 (counter_sale) clear the whole offer with the backup inside it. Nothing says this is meant.
- Fix: In decline_sale_offer (engine-rs/src/month/sales.rs:830) and on a walk in counter_sale (actions/sell.rs:172), move the backup up to be the standing offer. Also put the higher of the two first.
- Evidence: [picture](shots/backup.webp)

## BESTBID-a
**The broker's best bid can be wildly wrong, even 'No buyers now' on a building that then draws bids**
- Type bug. Hurt 4, often 3, job small, checker's confidence high.
- Hit by: very rich player, forecasts, realism (p12-3, p18-5, p19-7)
- What happens: The typical estimate is about right (best bid 100 to 107% of it), so 'always too high' is wrong. On three seeds with 220 sales 56% landed within 10%. But it fails badly both ways. It was over the best bid by more than 10% on 13, 14 and 22% of sales. It said 'No buyers now' on 5 of 11 sales in one seed and 4 of 83 in another, all of which drew bids. 147 Ordway St reads 'No buyers now' and then drew $858K on a $932K value; 210 Federal St drew $1,223K. In p12's save 435 Grand Ave shows $1.48M against an appraisal of $25.4M and drew $25.2M the next month. In p19's save 240 North Meeting St keeps showing $4.6M beside real bids of $2.4M to $2.7M.
- Should happen: The estimate should be near what comes in, or say that few buyers can afford the building right now.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, Mar 2041, 435 Grand Ave > Sell
- Steps: Load p12-rich/saves/mar2041.bwsave.json, close the offer card, open Portfolio > 435 Grand Ave > Sell and read the estimate. List at $25.40M and advance one month.
- How it was checked: Script: read the estimate just before listing at the appraisal, then compared it with the best bid that came, on 7 seeds. Loaded players' saves p12 mar2041 and p19 jan2005. Opened a generated save (hamlet 50931/70931, Jan 2001) on the page at 147 Ordway St.
- Seeds: hamlet/50902/70902: 69% within 10%, 13% too high; hamlet/50931/70931: 53% within 10%, 14% too high, 5% 'No buyers now' yet bids; hamlet/50932/70932: 46% within 10%, 22% too high; hamlet/50904/70904: 'No buyers now' on 5 of 11 that then drew bids; town/50905/70905: 132 Jarvis St and 409 Federal St read $0, best bids $214K and $3,095K; hamlet/50906/70906: typical 100%; p12 mar2041 and p19 jan2005: repeated
- Code, on purpose or not: src/ui/panels/file/Sale.tsx:377 says 'half of these reads were within 9% of it'. TODO.md:212 and :578 list estimates far under the bids as known. The over-estimate and 'No buyers now' cases are not mentioned.
- Fix: In street_best_bid (engine-rs/src/actions/street.rs:218-230) pass floor Some(0.0) as building_opinion does. Without it a firm that cannot fund 92% of the ask counts as no bid at all (purse_floor, month/bidround.rs:45). Also skip firms that cannot pay, as room_for_your_sale does (month/sales.rs:200), and once real bids are in show those and not the estimate.
- Evidence: [picture](shots/bestbid-a.webp), [save](saves/bestbid-a.bwsave.json.gz)

## FUND-DIES
**A fund raise that fails at closing just vanishes: no card, no message on any page, and credit is not used**
- Type bug. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: fund manager, bad player, very rich player (p07-2, p11-6, p12-6)
- What happens: The open item does warn before the date and names the shortfall, so the player is not blind beforehand. After it fails nothing on the page says so or why, and the lawyers' fee is gone. The closing test looks at cash only: a player $2K to $4K short with nearly $0.5M of unused credit loses the fund, though a signing bill may be drawn on the line.
- Should happen: A card: 'Fund III failed. Investors withdrew because your record is Toxic. $716K of legal costs lost.' While the raise runs, it should also warn when the record puts it at risk.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Oct 2014, Capital, Investors, Funds
- Steps: Load saves/sep2014.bwsave.json, look at Capital, Investors, Next fund, then press Advance 1 mo and look again.
- How it was checked: Page, fresh hamlet, map 50601, market 70601, $1M. Paid $10K in Jan 2000 for a $1.00M fund, then bought two buildings. In Feb 2001 a red open item said 'Fund closes Mar 2001. Up to $30K of your own cash due, $4,495 short. Without it there is no fund', with about $483K of credit unused. After the advance to Mar 2001 (cash $28K, credit $488K) the raise was gone: no card, no toast, no open item, only an empty raise form. The saved game held the line 'Your fund did not close. You had to put in $30K of your own cash and had $26K'. Harness on 50602/70602 with cash set to $20K gave the same. I also loaded the player's sep2014 save on the page and advanced a month: a $71.60M raise ended with 'You came off the road without a fund: $0 against a $71.60M target' only in the hidden news.
- Seeds: hamlet/50601/70601 (page): fund lost, cash $2K to $4K short, $488K credit unused, no message; hamlet/50602/70602 (harness, cash set to $20K): fund lost, news line only; player save p07 sep2014 (page): $71.60M raise lost, no message
- Code, on purpose or not: engine-rs/src/month/fundraise.rs close_fund_raise writes only a Warn news line and tests s.cash alone. src/ui/docket/build.ts about 505-540 drops news not about a building you own; src/state/store.ts about 700-711 makes a card only for a fund that did close. Nothing found saying silence is meant.
- Fix: In src/state/store.ts, function landed, make a card when a raise ends with no new fund, using the reason the engine already writes. In engine-rs/src/month/fundraise.rs close_fund_raise, let the player's commitment draw on available credit, as signing costs do.
- Evidence: [picture](shots/fund-dies.webp), [save](saves/fund-dies.bwsave.json.gz)

## RENEWAL-HALF
**A renewal card does not say the tenant is giving back part of its space**
- Type confusing. Hurt 4, often 3, job small, checker's confidence high.
- Hit by: real estate pro, realism, boredom (p02-6, p24-4, p19-8)
- What happens: The card shows the new size alone, with no mention of the current size or the space handed back. The only hint is 'Leased after' as a share of the building in the Deals list. It happened in 25 of 281 renewal letters (9%); by town, those tenants kept 53 to 77% of their space at the median. The current rent is shown beside the new rent, so the missing current size is easy to overlook.
- Should happen: The space given back is the biggest fact in the letter and should come first.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 901 Broad St, May 2006 and Nov 2007
- Steps: Load giveback2006 and read the card that is up.
- How it was checked: Loaded giveback2006 and read the Old Pier renewal card: it shows 5,779 sf and the rent change only. The tenant had 11,013 sf. The Tern renewal in the nov2003 save is the same: 4,689 sf shown, 6,984 sf held. By script I counted renewal letters for less than 95% of the current space in 6 towns.
- Seeds: town/70311: 6 of 81 letters; town/70312: 6 of 57; town/70313: 4 of 40; town/70314: 5 of 35; town/70315: 2 of 39; town/70316: 2 of 29; giveback2006 save: 11,013 sf to 5,779 sf, not said
- Code, on purpose or not: src/ui/panels/DealsPage.tsx:183 compares rent only; src/ui/panels/modals.tsx:776 likewise. Nothing found that says it is meant.
- Fix: In LoiCard (src/ui/panels/DealsPage.tsx:183) and the renewal card in src/ui/panels/modals.tsx add 'Current space 11,013 sf, gives back 5,234 sf' when the letter is for less space.
- Evidence: [picture](shots/renewal-half.webp)

## ADVICE-USE-a
**Best size can name a small losing or weak building where flats would make many times more**
- Type bug. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: developer, very rich player (p12-1, p05-9)
- What happens: Best size, the Scheme column and Best use rank uses by what a builder would pay for the land, after a discount for waiting behind other lots of the same use. An owner who builds now does not wait. In fresh towns this changes the named use on 0 to 10% of lots that have a Best size, with a median loss of about $54K to $258K and at worst about $2M; in the late save it hid $14M. Separately, in 10 to 50% of advised lots a taller or other scheme made at least 25% more dollars, mostly because the advice prefers the best margin on land, which is a fair rule but is not stated. On most lots the use named is right.
- Should happen: Best size, the Build page and the list of buildings to replace should name the use and height that make the most money by the Build desk's own figures.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, Jun 2043, 236 Post Office Sq and 65 Caulkers Ln, also Market > Land. Seen in Jan 2035 at 2 Post Office Sq.
- Steps: Load p12-rich/saves/jun2043-lot.bwsave.json. Portfolio > 236 Post Office Sq, read Best size. Click Design building > Apartments and read Profit, empty. For the other building load jun2043.bwsave.json, open 65 Caulkers Ln and click Convert.
- How it was checked: Loaded p12 jun2043-lot. The lot page for 236 Post Office Sq says Best size 16,000 GSF, Office, 4 floors. The Build desk on the same lot in the same month gives 17 floors of flats, cost $20.14M, Profit empty $14.09M. Read the engine's sums: flats bid less for the land only because their land value is multiplied by 0.25 for the queue of other flats lots; without it flats would be worth $751 a sf of lot against $194 for the office. Then compared the advice with other schemes on up to 60 vacant lots a town (3 seeds), and counted lots where the queue alone changes the use (3 seeds).
- Seeds: town/50802/70802: year 0, 21 of 221 lots (10%) name another use only because of the queue; year 5, 10 of 131 (8%); town/50805/70805: year 0, 5 of 62 (8%); year 5, 0 of 38; town/50806/70806: 0 of 23 at year 0, 0 of 16 at year 5; town/50803/70803: another use beats the advice on both margin and dollars on 1 of 58 lots at year 0, 11 of 55 at year 5, 0 of 54 at year 10; town/50804/70804: 1 of 36 at year 0, 3 of 14 at year 5, 0 of 10 at year 10; p12 save jun2043-lot: office 4 floors named, flats 17 floors make $14.09M empty
- Code, on purpose or not: The queue is meant for pricing land (engine-rs/src/land/value.rs:502 queue_factor, LAND_VALUE_FINDINGS.md:46 says it can take 1% to 80% and swings). max_buildable (engine-rs/src/month/screens.rs:233) reuses it as advice. The page only says 'at today's rents and costs'.
- Fix: For the advice only, choose the scheme from residual_scheme's list (all) by its value before queue_factor. Change max_buildable in engine-rs/src/month/screens.rs and the scheme landRead hands the panels; leave land prices as they are.
- Evidence: [picture](shots/advice-use-a.webp)

## FUND-WINDUP
**A fund that ends any amount under 1.00x is marked as a forced sale and lender's loss, even with no loans**
- Type bug. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: fund manager, breaker (p07-3, p07-9, p16-9)
- What happens: Every fund ending below 1.00x got 'Forced sale: fund wind-down', typed 'Loan or fund default', 30 points off, shown as 'lender's loss', and dearer, smaller loans for 10 years, with no lender involved. The smallest case lost investors $15K on a 0.99x fund: score fell from -11.2 to -53.4, Toxic, so no investor backs another fund, and friends' money was cut from $5M to $3.63M. The same loss counts up to three times: each building sold, the fund, and the forced sale. The loan cost of the mark is modest: 0.02 to 0.32 points of rate and 2% to 6% less loan. A 1.53x fund got no mark.
- Should happen: No lender lost a dollar. The loss belongs to the investors. It should not be called forced, a default or a lender's loss, and it should not raise the price of my loans.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Oct 2014 onward, City, Record, History, and Capital, Investors, Score history
- Steps: Load saves/sep2014.bwsave.json, press Advance 1 mo, open City, Record, and scroll to History, 2014. Or load apr2015.
- How it was checked: Ran a first fund with no loans on any building to its end on six hamlets and a town, then compared the score and real loan quotes with and without the mark. Loaded the 50606 result on the page and read City, Record, History and the Score history.
- Seeds: hamlet/50602/70602: 0.59x, score -100; Harbor loan 9.33% vs 9.04% without the mark, $652K vs $667K; hamlet/50603/70603: 0.95x, -9.8 to -54.9, Toxic; 9.40% vs 9.18%, $476K vs $504K; hamlet/50604/70604: 0.96x, -28.1 to -87.9, Toxic; 8.07% vs 7.95%, $201K vs $213K; hamlet/50605/70605: 0.97x, -1.1 to -71.1, Toxic; 6.51% vs 6.19%; hamlet/50606/70606: 0.99x, $15K lost, -11.2 to -53.4, Toxic; about +0.02 points, $131K vs $139K; hamlet/50607/70607: 1.53x, no mark; town/50608/70608: 0.76x, -26.1 to -74.8, Toxic; 9.92% vs 9.78%, $667K vs $707K
- Code, on purpose or not: engine-rs/src/month/fund.rs settle_fund (446-507) calls mark_sponsor (438) whenever investors lost anything or the fund defaulted, always as kind 'forced'. A penalty for losing investors' money is meant (CAPITAL_RAISING_PLAN.md about 435-475); nothing found that means a lender's loss or a default on a fund without debt.
- Fix: In engine-rs/src/month/fund.rs settle_fund, call mark_sponsor only when the fund defaulted, not when lp_gain is below zero. The fund's own line in the score already punishes the loss.
- Evidence: [picture](shots/fund-windup.webp), [save](saves/fund-windup.bwsave.json.gz)

## MEZZ
**Mezzanine on a building just bought ignores the price paid, so debt can pass the price and cash comes back**
- Type exploit. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: heavy borrower, money exploits (p04-2, p14-1, p14-4)
- What happens: Debt above the price paid is the exception: 5 of 152 buildings, worst 108%, mostly ones bought well under appraisal. The common case is debt at about 88 to 97% of price. On 142 of 152 buildings income did not cover the two loans together. The percentage promised and the one shown after signing differ by up to 20 points, because the promise uses the day's appraisal and the page then uses cost. The panel does show the cash flow turning negative ('$124K/yr to -$114K/yr') before you borrow. It should be sized on the lower of price and appraisal while the building is newly bought, and show one LTV.
- Should happen: Total debt should stop at 92% of the lower of price and lender's appraisal, and the percentage promised should be the percentage shown after signing.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Jan 2000, 407 Federal St; Aug 2000, 287 Grand Ave
- Steps: Load fed407, open 407 Federal St, Manage debt, Mezzanine, keep the maximum, Borrow. Compare the debt bar before and after. Load before287 for the second case.
- How it was checked: Fresh Town, map 50201, market 70201, played on the page. 264 Milk St was asking $3.11M, 16% under its appraisal. Bought it with a $1.28M First Harbor fixed loan, then borrowed the most mezzanine in the same month. The panel promised combined LTV '41% to 91%'. After Borrow the same panel read 109% LTV and negative equity $290K. Debt was $3.40M on a $3.11M price; cash was $2.69M against $2.50M at the start of the game. A script then did the same on every listing that would take it in 6 fresh markets.
- Seeds: town/50201/70201: 23 buildings, 3 over price, 21 not covered, worst 108%; page run 109% LTV; town/50201/70202: 38 buildings, 1 over price, 37 not covered; hamlet/50202/70203: 10 buildings, 0 over, 9 not covered, worst 97%; hamlet/50202/70204: 6 buildings, 0 over, 6 not covered, worst 97%; town/50203/70205: 29 buildings, 0 over, 28 not covered, worst 96%; town/50203/70206: 46 buildings, 1 over, 41 not covered, worst 108%
- Code, on purpose or not: actions/debt.rs:399 mezz_quote sizes on live_holding_value with the comment 'new money: the day's appraisal' and has no income test. month/refi.rs collateral_for caps new purchases at cost for ordinary lenders and leaves junior debt out on purpose. Nothing found that accepts debt over the price, and the player is not told.
- Fix: In engine-rs/src/actions/debt.rs mezz_quote, use the lower of cost and the day's appraisal while the building is newly bought (the cost cap refinancing already has), and work out ltvCombined on the value the page shows. An income floor for the two loans together would be a separate rule change.
- Evidence: [picture](shots/mezz.webp), [save](saves/mezz.bwsave.json.gz)

## TAXLOSS
**Losses on sales never reduce tax: a year that lost $502K still paid $152K of income tax**
- Type bug. Hurt 4, often 3, job medium, checker's confidence high.
- Hit by: heavy borrower, bad player (p11-2, p04-8)
- What happens: Two rules cause it. Income tax is worked out on rent, interest, overhead and depreciation only, so a loss on a sale neither lowers it nor is carried forward. And tax on a winning sale is taken sale by sale with nothing taken off for losing sales: that is the $24K in the first player's 2012 and the $154K in the second's 2004. The tax row is by the year paid, so part of a loss year's tax can fairly belong to the year before; the $152K does not. Handed-back buildings are not taxed at all, so the second player's guess about forgiven debt is wrong. A net loss on sales should lower the year's taxable income or be carried forward.
- Should happen: The Primer says "25% of the year's taxable income. Past losses offset up to 80% of it". A year with a loss should owe nothing.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, year 2012, Capital, Books, Income statement
- Steps: Load p11-badplayer/saves/end2013save.bwsave.json, then Capital, Books, Income statement.
- How it was checked: Script on 5 fresh markets: an all-cash firm bought 8 buildings, sold them at a loss in 2002, and ran past the January tax. Loaded town 50201, market 70201 on the page: the income statement for 2002 shows loss on sales ($1.09M) and income before tax ($502K), then taxes of ($152K) in Jan 2003 and no tax loss carryforward. I also read both players' saves by year.
- Seeds: town/50201/70201: net loss on sales $1.09M, $152K tax the next January, carryforward $0; seen on the page; town/50201/70202: loss $2.36M, tax $59K, carryforward $0; hamlet/50202/70203: loss $1.35M, tax $88K, carryforward $0; hamlet/50202/70204: loss $0.87M, tax $99K, carryforward $0; town/50203/70205: loss $1.10M, tax $44K, carryforward $0
- Code, on purpose or not: month/monthclose.rs:186 taxable income has no gain or loss on sales in it; month/sale.rs:146 sale_tax_quote taxes each gain and gives nothing for a loss. No document found that defends it. The Primer (MiscPages.tsx:40) says past losses offset up to 80% of income and does not say losses on sales are left out.
- Fix: Keep the year's losses on sales, take them off that year's gains and taxable income in engine-rs/src/month/monthclose.rs year_end_tax, and carry the rest in taxLossCarry. If it is meant to stay, say so in the Primer's tax lines.
- Evidence: [picture](shots/taxloss.webp), [save](saves/taxloss.bwsave.json.gz)

## FLATS-ASK
**Asking 20% more for apartments makes renewing households pay far less than market**
- Type bug. Hurt 4, often 3, job small, checker's confidence high.
- Hit by: breaker (p16-1)
- What happens: With the default renewal setting, 'Face rent less turnover cost', the offer to a sitting household falls as the asking rent rises, because a high ask means a long expected wait for a new tenant and that wait is taken off. On the page, in-place rent at 303 Post Office Sq went from $17.60 to $9.47 per sf against a $20.07 market, seven households paid $5.74 to $8.18, and occupancy fell to 67%. By script, leases under 60% of market: none of 117 at the normal ask, 6 of 107 at 10% over, 62 of 94 at 20% over. The page never shows the renewal rent this gives. Choosing 'Full face rent' avoids it: 0 of 9 under 60%, though occupancy was 63%.
- Should happen: A higher asking rent should make some tenants pay more and others leave. A renewal should never be far below both the old rent and the market rent.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. Hamlet, map 42016, market 72016, 57 Bank St, Apr to Nov 2000 and on to May 2001
- Steps: Load saves/m3. Leasing, Policy, press +5% six times, Apply to all, advance 7 months, open 57 Bank St: 91% let but $7.42/sf and NOI $31K, down from $65K at purchase. saves/m10_flats30 is that result; saves/m16_zero_rent has the zero rents.
- How it was checked: On the page in my own town game, set 303 Post Office Sq apartments to 20% over and played from Feb 2000 to Jun 2001. By script, 5 fresh hamlet seeds, 14 months, asking rent at 0, 10 and 20% over (30% on three seeds). One run with the renewal setting changed to full face rent.
- Seeds: town/50401/70401: page, 20% over, in-place $17.60 to $9.47; hamlet/50441/70441: under 60% of market 0/23 at normal, 12/19 at 20% over; hamlet/50442/70442: 0/27, then 15/22; hamlet/50443/70443: 0/28, then 17/21; hamlet/50444/70444: 0/15, then 6/12; full face rent 0/9; hamlet/50445/70445: 0/28, then 12/20
- Code, on purpose or not: Discounting by turnover cost is on purpose (engine-rs/src/month/households.rs:2591 renewal_offer; control in src/ui/panels/file/PropertyFile.tsx:1128-1137), but nothing says an offer should fall far below both the rent paid and the market
- Fix: In renewal_offer (engine-rs/src/month/households.rs:2591), never offer less than the lower of the rent now paid and the market rent; show the resulting renewal rent beside the setting
- Evidence: [picture](shots/flats-ask.webp), [save](saves/flats-ask.bwsave.json.gz)

## TAKEOVER-PRICE-a
**A firm one month late on its loans often sells for 5% of its asking price, and nothing says so**
- Type exploit. Hurt 4, often 3, job small, checker's confidence high.
- Hit by: raider (p09-2)
- What happens: Worse than reported. The card says the asking price is accepted and a lower offer may be refused. The board takes anything above a hidden floor, which for a firm in default assumes a forced sale. Quayside Apartment Co. was 1 month late with $7.20M of buildings and $4.29M of debt, ask $2.91M: it took 5%. Hollister (ask $1.23M), Brannigan ($0.91M), Petrakis ($0.63M) and Grimaldi ($1.44M) also took 5%. Larger ones had floors of 54 to 77%. Healthy firms hold near 97% of net worth. A wrong guess ends talks for 1 to 2 years, with no counter offer.
- Should happen: The price or the wording should show the firm's trouble, and a refusal should teach you something. Now you either overpay badly or guess once every two years.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Apr 2003 and Sep 2005 in the main game, Feb 2004 in the side test. City, Competitors, firm page, Take private
- Steps: Load saves/apr03.bwsave.json. Open Fairlead Capital, Take private, type 1000000, Calculate terms, Offer, Send offer: accepted. Load saves/alt0204.bwsave.json and offer Pemberly Property Trust 4600000: refused.
- How it was checked: Offered 5, 25, 50, 75 and 90% of the asking price to firms in default in 6 seeds, restoring the game each time, and compared the hidden floor with the ask.
- Seeds: hamlet/51007/71007: 5 firms took 5%, one had a 66% floor; town/51002/71002: 1 took 5%, others 22 to 70% floors; town/51006/71006: floors 23 to 77%; town/51004/71004: 1 took 5%, others 42 to 76%; hamlet/51009/71009: floors 21, 76 and 93%; hamlet/51010/71010: 1 took 5%, one 57%
- Code, on purpose or not: The floor is deliberate per the comment in engine-rs/src/month/takeprivate.rs, take_private_quote (keep = reserve less debt plus cash, never under $1). The engine also writes askWhy and situationWhy (engine-rs/src/actions/takeprivate.rs, quote_json) but src/ui/panels/TakePrivateDesk.tsx never shows them.
- Fix: In take_private_quote keep the floor at no less than about half of net worth when net worth is positive, and have offer_take_private answer a low offer with the board's price. Show askWhy on the card.
- Evidence: [picture](shots/takeover-price-a.webp)

## LEASEUP
**The desk's lease up time is far too long for most small shops and sheds, and does not separate good from bad**
- Type unrealistic. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: real estate pro, developer, very rich player, forecasts, realism (p05-8, p02-10, p12-10, p18-9, p19-9)
- What happens: Small shops and sheds that fill do so far sooner than forecast: sheds 89 months forecast, 2 real; 69, 4 real; shops 81 forecast, 11 real; 37, 12; 35, 2; 39, 1. Shops on map 50801 were forecast at 75 to 176 months and four of seven were 90% let in 9 to 38. But two small sheds (150 and 35 months forecast) never let a foot in 33 and 58 months. Offices are mixed: 111 forecast, 34 real; 86 forecast, 2 real; five others were not 90% let after about 3 years. Flats are fair to somewhat long: 11 to 34 months forecast, 3 to 16 real. I did not see towers forecast too short in fresh games; p12's two towers opened four months apart and competed with each other.
- Should happen: Forecasts for small buildings should be close to what happens, so that uses can be compared.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 82 North Ropewalk 2006, 1099 Mill St 2003, 605 Highland Ave Jan 2013
- Steps: Load 2006-02-before-approval or 2013-01, note the study's months to 95%, then advance and compare.
- How it was checked: Script: built shops, sheds, offices and flats on fresh towns with auto-lease on, and compared the desk's months to 95% (as the page shows it) with the month each building was 90% let. Four towns with mixed buildings, and four towns with 7 shops each on good lots.
- Seeds: town/50802/70802: shops 24 forecast, 24 real and 34, 12; office 111, 34; flats 11, 5 and 15, 14; shed 150, nothing let after 33; town/50804/70804: shed 69, 4; shops 37, 12 twice; flats 22, 3; both offices not 90% let after 33; town/50805/70805: shed 89, 2; shops 35, 2 and 37, 2; flats 34, 14, then 15, 12, then 17, 9; both offices not 90% let; town/50806/70806: shops 39, 1 and 81, 11; office 86, 2; flats 13, 16 and 15, 6; shed 35, nothing let after 58; town/50801/70801: seven shops forecast 75 to 176, four 90% let after 9, 14, 27 and 30, one after 38, two not
- Code, on purpose or not: engine-rs/src/land/value.rs:829 lease_up_months divides all the empty space in town, plus yours, by the space let a month, then the page triples it (src/ui/panels/file/Stages.tsx:16). It does not look at who would fit this building. It is a market average, and the page calls it 'Market'.
- Fix: In lease_up_months (engine-rs/src/land/value.rs) work out the wait from this building's share of tours, or from tenants now looking that fit its size, and show a range instead of one figure. Lenders, land prices and competitors use the same clock, so it needs measuring.
- Evidence: [picture](shots/leaseup.webp)

## LOAN-FIGS
**DSCR and LTV for one loan differ between pages because the labels do not say which sum is used**
- Type confusing. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: newcomer, heavy borrower, lazy player, first ten minutes (p01-3, p04-6, p10-6, p13-4)
- What happens: The sums are each defensible but unlabelled. (1) 336 Federal: tile 1.88x is the last 12 months, the card's 1.09x is a forecast for the Dec 2001 test, under the title 'Loan failing its test' 11 months early. (2) Portfolio, 337 Federal: 1.89x beside cash flow -$8,419/mo and red '0.79x on current NOI, min 1.12x'. (3) 234 Church: To do says about $234K paydown in Dec 2002, Debt says '$27K to cure' and that a sweep starts, although automatic paydown is on. (4) 393 Washington: 1.19x on the loan page, 0.48x after closing, because free rent is left out. (5) 98 Lexington: LTV 84% on the page (on price), 86% on the building; 256 Broad matched at 88%.
- Should happen: One figure, or both with labels. I could not tell whether my loan was safe.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. 336 Federal St Jan 2001, 139 Calvert St Jun 2005, 91 Calvert St Jul 2005
- Steps: Load yr1_dscr, read the card, then open 336 Federal and read the Debt tile and the Debt section.
- How it was checked: Loaded saves and read the same building in each place. p01 336 Federal; p04 Aug 2007 Portfolio; p10 Jan 2002 234 Church; p24 May 2007 393 Washington before and after closing. Fresh towns 50101 and 50104 for LTV at purchase and after.
- Seeds: town/50104/70104: LTV 84% on the page, 86% after; town/50101/70101: LTV 88% both; player saves p01, p04, p10, p24: figures differ as described
- Code, on purpose or not: No note that the player is told. src/ui/panels/MoneyCards.tsx:54 uses the failing title for any test ahead; src/ui/panels/PortfolioPage.tsx:521 prints the current NOI figure; src/ui/panels/file/Debt.tsx:123-170 ignores automatic paydown. KNOWN.md already covers forecasts 6+ months ahead being rough.
- Fix: Label the DSCR tile and Portfolio column 'last 12 mo'. In src/ui/panels/MoneyCards.tsx call it 'Loan forecast to fail its test' until the test month. In src/ui/panels/file/Debt.tsx covenantRead, say the automatic paydown will pay when it is on.
- Evidence: [picture](shots/loan-figs.webp)

## ECONWORD
**"Expansion" and "peak" follow past town jobs, not property, and nothing on screen says so**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: newcomer, recession (p20-1, p01-9)
- What happens: The word comes only from the town's job count, months late. p20 Jan 2005 said "peak" with jobs flat, cap rates up 50 to 189 bps and rent over cap rate 14% to 25% below its 5 year high. p20 May 2000 said "expansion" after jobs fell from 68,220 to 66,514 in 4 months. Fresh town 51103 said "peak" in Jan 2001 with jobs down 1.2%. A "peak" with prices falling hard is not common: 9 of 115 such months, on 2 of 6 seeds. The news text at a peak says "pricing at cycle highs", which can be false.
- Should happen: The one word always on screen should turn when jobs, rents and prices turn. A player who trusts it borrows at exactly the wrong time.
- First seen: recession, Radfield Roads, Town, map seed 42020, market seed 72020. Town, map seed 42020, market seed 72020, Mar to Jul 2000 and Dec 2004 to Oct 2006, top bar and City, Markets
- Steps: Load jan2005b. Read 'peak' in the top bar, then open City, Markets, Today and Economy and compare the changes over a year. Load may2000-expansion and do the same for jobs and unemployment.
- How it was checked: Loaded p20 jan2005b and may2000-expansion. Started town 51103/71103 and ran to Jan 2001. Looked in the hover, Primer and Glossary for a meaning. Node run on 6 seeds for 36 to 60 months counting peak or expansion months in which rent over cap rate was down 10% or more on the year.
- Seeds: hamlet/51121/71121: 0 of 12 months; hamlet/51122/71122: 1 of 48; town/51123/71123: 0 of 4; hamlet/51124/71124: none to count; hamlet/51125/71125: 8 of 27; town/51126/71126: 0 of 24; town/51103/71103: peak with jobs -1.2%
- Code, on purpose or not: engine-rs/src/month/market.rs:170-243 dates the phase from payroll jobs on purpose, with delays (CYCLE_WIN_M 5, CYCLE_PHASE_MIN_M 6, month/tables.rs:34-35). Not explained to the player.
- Fix: src/ui/TopBar.tsx: label it "jobs: peak" and say in the hover that it dates the town's jobs; drop "pricing at cycle highs" from engine-rs/src/month/market.rs derive_phase()
- Evidence: [picture](shots/econword.webp)

## ADVICE-USE-b
**A lot for sale shows only the game's one scheme; you cannot try your own design before buying**
- Type missing. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: developer (p05-9)
- What happens: The page of a lot for sale gives Best size, Residual land value, Scheme and a stage table for that one scheme at your price. It has no button to try another use or height. The full desk opens only once you own the lot.
- Should happen: Suggest the scheme that earns most, and let me draw on a lot before I pay for it, as a developer does.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. Market, Land, and any lot card; Jan 2000 and May to Jul 2014
- Steps: Open a lot marked Retail in the Land list, note the scheme, buy it, open the Build desk, choose Apartments, then press Use market figures.
- How it was checked: Fresh Town 50801/70801, Jan and Mar 2000. Opened 310 Slipway Rd, 432 Exchange Pl and 360 Trinity Pl from Market, For sale, and read the controls. Bought 310 Slipway: Design building appeared only after closing.
- Seeds: town/50801/70801: three lots opened, no design button on any
- Code, on purpose or not: nothing found that says it is meant; lotPlan in src/ui/panels/file/Stages.tsx prices only the best scheme
- Fix: Add 'Try a design' to the lot table in src/ui/panels/file/Buy.tsx that opens the Build desk read only (no filing, no groundbreaking) with the land at the price typed.
- Evidence: [picture](shots/advice-use-b.webp)

## BESTFINAL
**A buyer's 'Best and final' does not end talks: the seller just counters, or reopens next month**
- Type bug. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: dealmaker (p08-7)
- What happens: Once talks are under way, a final offer is treated as an ordinary one: talks stayed open 77 to 93% of the time on 6 seeds. A final sent as the first offer does say 'Final offer refused. Talks over', yet in all 160 cases I could make a new offer the next month. So the box carries no risk, against what the page says.
- Should happen: A final offer should be taken or refused for good. That is the strongest card a buyer has.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 103 Quimby St Feb 2000 and 104 Spring St Apr 2006
- Steps: Load feb00, open 103 Quimby St from Market, type 880000, tick the box, click Counter $880,000.
- How it was checked: Town 50901/70901, 95 Mill St, Feb 2000. The seller was at $2.267M. Ticked 'Best and final. A refusal ends talks.', the button read 'Counter at $2.10M, final', clicked it. Answer: 'The seller countered at $2,267,000', talks still open, tick gone, next offer Mar 2000. Then script on 6 seeds.
- Seeds: town/50901/70901: page, talks stayed open; hamlet/50901/70901: open 81% of 21, reopened 22 of 22; hamlet/50902/70902: open 86% of 35, reopened 37 of 37; hamlet/50903/70903: 77% of 30, 32 of 32; hamlet/50904/70904: 91% of 22, 20 of 20; hamlet/50906/70906: 86% of 22, 20 of 20; town/50905/70905: 93% of 28, 29 of 29
- Code, on purpose or not: src/ui/panels/file/Buy.tsx:950 'Best and final. A refusal ends talks.' and AcquireDesk.tsx:1165 say the opposite. In negotiate (engine-rs/src/actions/buy.rs) a seller who already named a price this month answers 'Their price this month is X' without looking at the final flag.
- Fix: In negotiate (engine-rs/src/actions/buy.rs) check the final flag before the 'Their price this month' answer: accept or end the talks. In talk_on do not reopen talks that ended on a final offer until the building is listed again.
- Evidence: [picture](shots/bestfinal.webp)

## BROKER-UNDONE
**Hire for all leasing brokers falls back to 0 within a month, and nothing says so**
- Type bug. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: lazy player (p10-5)
- What happens: The broker is dropped from any building with 500 sf or less empty at the month's end. In a nearly full portfolio that is every building, so the button does nothing lasting. When space later falls empty, no broker is there and nobody tells you. Dropping a broker from a full building is sensible and costs nothing. The trouble is that the button sits among lasting policies and its count silently resets.
- Should happen: A button beside the other lasting policies should last, or say that it covers only today's empty space.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Feb 2000 and Sep to Oct 2017; Leasing, Policy
- Steps: Load sep2017. Leasing, Policy, Hire for all. Advance 1 month and read the Leasing brokers row.
- How it was checked: Page: Town 50501/70501. Leasing, Policy, Hire for all: the row read '4 of 4'. Advanced one month: '0 of 4', with no message. Found the cause in the code.
- Seeds: town 50501/70501: 4 of 4 to 0 of 4 in one month
- Code, on purpose or not: The drop is coded with no note (leasingmonth.rs:477). A comment in HousePolicyDesk.tsx (84-103) calls hiring for all 'a standing decision about how the book is run', so the code goes against its own aim.
- Fix: Make it a lasting firm setting: in engine-rs month/leasingmonth.rs near line 477, hire a broker again when space falls empty if the setting is on. Cheaper: rename the button in HousePolicyDesk.tsx to 'Hire for empty space now'.
- Evidence: [picture](shots/broker-undone.webp)

## DEAD-FUNDS-a
**Closed end funds keep buying after their buying period, and some after the fund has ended**
- Type unrealistic. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: rival watcher (p21-1)
- What happens: In five Great City saves, funds bought 48 to 131 buildings after their buying period, and 8 to 49 after the fund's own end date. Of the late buys later resold, 43 of 53 in those saves went at a loss. Tallow Lane Partners, whose fund ended in 2010, paid $1.97M for 314 Church St in May 2017 and sold it for $1.04M two months later. Verity Street paid $18.35M and got $11.40M five months later. In small towns it is mostly buying after the buying period; buying after the fund's end is rarer.
- Should happen: Once the investment period is over a fund only finishes and sells what it holds, pays out and closes.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Great City, map 42021, market 72021, May 2011 to Dec 2018. City, Competitors, Tallow Lane Partners and Fairlead Capital
- Steps: Load dec2014 save, open City, Competitors, Tallow Lane Partners, Mandate and finances. Read Deadline and Recent activity. Advance to Dec 2018 and look at the History of 314 Church St.
- How it was checked: Counted purchases dated after the end of buying and after the fund's end in 12 player saves and 8 harness seeds, and what the resold ones fetched. Looked at the history of 314 Church St.
- Seeds: Great City saves p02, p05, p07, p09, p21: 45, 79, 48, 102, 131 late buys; 13, 21, 8, 42, 49 after fund end; town/51001/71001: 11 after the buying period; town/51002/71002: 61, 8 after fund end; city/51003/71003: 12; town/51004/71004: 22; hamlet/51005/71005: 3; town/51006/71006: 28; hamlet/51007/71007: 0; town/51008/71008: 14
- Code, on purpose or not: engine-rs/src/month/bidder.rs:25-33 (period_open) and room.rs:321 only stop calling new money. Nothing stops purchases from cash or credit. No comment defends it.
- Fix: Where a firm's buying room is worked out (engine-rs/src/month/bidder.rs and room.rs), return zero for a closed end fund once period_open is false, so spare cash pays debt and investors instead.
- Evidence: [picture](shots/dead-funds-a.webp)

## DECLINE-COST
**When a tenant leaves at lease end you pay a large make-ready bill that no screen names**
- Type missing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: bad player (p11-5)
- What happens: The bill is about $3.90 per sf in 2000 money plus the cost of rejoining space, taken from cash in the month the lease ends. It falls due whenever a tenant leaves at lease end, not only after Decline. The Decline button and the card do not mention it, the move-out notice does not mention it, and the news line that does is ranked so low that it is normally not shown. Books shows the sum under a general heading by building. Mine was $95K against total cash of $9.3M; for a small player it can use up the cash.
- Should happen: The renewal card should show the bill for letting the tenant go, and the month it lands should name it.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, Jul 2002, 35 Trinity Pl, 2,112 sf
- Steps: Load p11-badplayer/saves/jul2002capex.bwsave.json, Capital, Books, Month, open the TI, LC and capex row. Then look for a reason on the building's History.
- How it was checked: Fresh town, Feb 2000: declined Quintanilla's renewal (14,453 sf). In Apr 2000 the notice read 'cash -$31K'. The engine's own news line said $95K make-ready, one month until it can be leased. I searched the text of the page that month and found no 'make-ready' anywhere. Loaded jul2002capex and opened Capital, Books: the charge is shown only as TI, LC and capex, 35 Trinity Pl, $17,920.
- Seeds: town/50301/70301: $95K on 14,453 sf, not named on the page; jul2002capex save: $17,920 shown only as TI, LC and capex
- Code, on purpose or not: The charge itself is meant: engine-rs/src/month/leasingmonth.rs about 385-460. The line is written but src/ui/docket/build.ts:502-540 keeps only the top 4 news lines with this kind last. Glossary.tsx:111 only defines the word.
- Fix: Add 'If it leaves: about $95K make-ready in Apr 2000' to renewal cards (LoiCard in src/ui/panels/DealsPage.tsx and src/ui/panels/modals.tsx), and add the sum to the move-out notice in src/ui/docket/build.ts.
- Evidence: [picture](shots/decline-cost.webp)

## FUND-NEXT
**The game sells you a second fund with a closing date it cannot meet until the first fund is wound up**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: fund manager (p07-1)
- What happens: The form gives a firm closing date before payment. Only after payment does the page add 'once the current fund is wound up'. The second fund then waits 3 to 43 months past its date in my runs. It does close the month the old fund ends, so the fee is not lost and a player who winds up on time loses little. On the player's sep2014 save the wait ran past a losing wind-up and the $71.60M raise was lost.
- Should happen: Either Fund III closes on its date beside a fund that is 75% invested, which is how real managers work and what the 75% rule promises, or the terms say before payment that the old fund must be wound up first.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Great City, seeds 41007 and 71007, Jul 2012 to Sep 2014, Capital, Investors, Next fund
- Steps: Load saves/jul2012.bwsave.json, open Capital, Investors, read the Fund III terms, press Raise, then read the Raising table. Or load nov2013 to see the date already passed.
- How it was checked: Page, fresh town 50608/70608, Fund I 95% invested. In Jul 2001 the raise form said 'Closes Sep 2002, 14 mo' with nothing about winding up. After paying $21K the row became 'Sep 2002, once the current fund is wound up'. In Nov 2002 it was still raising. Harness on the same save: it closed Apr 2006, the month Fund I ended. Two more hamlets repeated it.
- Seeds: town/50608/70608: due Sep 2002, closed Apr 2006, 43 months late; hamlet/50604/70604: due Jul 2005, closed Apr 2006, 9 months late; hamlet/50607/70607: due May 2005, closed Aug 2005, 3 months late; hamlet/50603/70603: no second raise reached, no test; hamlet/50605/70605: no second raise reached, no test; hamlet/50606/70606: no second raise reached, no test
- Code, on purpose or not: Listed as a bug by the owner's own documents: broadway-and-wall/FUND_SYSTEM_PLAN.md:21 'It cannot close until the first fund is settled, and nothing says so'; CAPITAL_RAISING_PLAN.md:1101-1102, 1494 and 1687 plan overlapping funds. Code: engine-rs/src/month/fundraise.rs tick_fund_raise returns early while a fund is unsettled.
- Fix: Smallest: in src/ui/panels/FundDesk.tsx RaiseTerms, add ', once the current fund is wound up' to the Closes row before payment, as roadRow does after it. The real cure is to let the second fund close and run beside the first (fundraise.rs tick_fund_raise), which is a large job.
- Evidence: [picture](shots/fund-next.webp)

## FUND-WARN
**Selling a fund building never shows its equity multiple or what the sale does to your investor record**
- Type missing. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: fund manager (p07-5)
- What happens: My own building shows 'Equity multiple at that bid 0.81x' and 'Investor record at that bid -3.4 points, stays Unknown'. The fund's building shows neither, nor the matching rows under Proceeds, although its sale does go on the score. It does show price, costs and what the fund, the investors and I would get. Portfolio returns also leave fund buildings out, and say so.
- Should happen: The same two lines on fund buildings, on the sale page and on the bid card, since these are the sales investors care about most.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Jul 2012 (page), Mar to Sep 2014 (sales), any fund building's Value page and Capital, Investors, Reputation
- Steps: Load saves/jul2012.bwsave.json, open Portfolio, 1075 Trinity Pl, Value. Compare with any building you own alone.
- How it was checked: Page, fresh town 50608/70608, Mar 2003. Opened the Value page of my own 54 Sailmakers Row and of Fund I's 494 Liberty St and compared the rows.
- Seeds: town/50608/70608 (page): own building warns, fund building does not; hamlet/50606/70606 (page): sold fund buildings are listed in Score history
- Code, on purpose or not: src/ui/soldAt.ts 7-20 returns nothing for a building shared with a fund, which hides both rows in src/ui/panels/file/Sale.tsx. The score does count fund buildings: engine-rs/src/month/reputation.rs player_evidence.
- Fix: In src/ui/soldAt.ts, work out the multiple for a fund building on the same figures the engine records at the sale, so recordRow in src/ui/panels/file/Sale.tsx can show it.
- Evidence: [picture](shots/fund-warn.webp)

## MARKETBOX
**After a "1 yr" jump the Market box labels many months of change as "1 mo"**
- Type bug. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: newcomer (p01-8)
- What happens: The box said "Base rate 3.91%, -47 bps in 1 mo". That was the move over 5 months, from 4.38%; the true last month was -12 bps. The cap rate and vacancy columns are also headed "1 mo" over the whole jump. On p01 a 13 month run showed "-54 bps in 1 mo". Pressing Advance one month at a time gives correct figures.
- Should happen: The label should name the real span, or the figures should be for the last month.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Map view, Market box, Mar 2003 and Feb 2018
- Steps: Load mar2003_jump and read the box, or press Next decision and let it run more than a month.
- How it was checked: Town 51101/71101: pressed 1 yr in May 2000; it ran 5 months to Oct 2000. Compared the box with the rate history. Seen again on p01 after a 13 month run.
- Seeds: town/51101/71101: 5 months shown as 1; p01 jan2017_end save: 13 months shown as 1
- Code, on purpose or not: src/ui/CycleDigest.tsx:65-82 has "1 mo" fixed in the text but compares with the state before the whole jump (src/state/store.ts:878). Nothing says it is meant.
- Fix: src/ui/CycleDigest.tsx: print the number of months between the two states instead of "1 mo"
- Evidence: [picture](shots/marketbox.webp)

## NAMES-b
**Refinance says "Max LTV 89%: lends up to 99% of value", and counts loans as lenders**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: words and layout (p23-8)
- What happens: Cordage reads "Max LTV 89%: lends up to 99% of value on apartments, 3 points less for repairs": 99 less 3 is 96, not 89. First Harbor reads "Max LTV 79%: lends up to 89%". The loan program's own cap makes up the difference but is never named. Beside them the LTV column shows 52%, which is explained: "Limited by NOI". "3 of 15 lenders quoting" counts loan products: the 3 shown come from 2 lenders.
- Should happen: One limit for this building, and a reason if it is lower.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Capital, Debt, Refinance on 405 Milk St, Jan 2001.
- Steps: Load 03-jan2001. Capital, Debt, Refinance beside 405 Milk St.
- How it was checked: Town 51101/71101, Oct 2000: Capital, Debt, Refinance on 237 Alddonway.
- Seeds: town/51101/71101: 89% against 99%, 79% against 89%
- Code, on purpose or not: engine-rs/src/month/playerquote.rs stated_ltv_why() prints the lender's uncapped figure; src/ui RefiDesk.tsx:212 counts products.
- Fix: engine-rs/src/month/playerquote.rs stated_ltv_why(): when the program cap decides, say so and drop the 99%; RefiDesk.tsx l.212: say "loans", not "lenders"
- Evidence: [picture](shots/names-b.webp)

## NO-MEMORY
**A firm's page does not show your offers, refusals or talks with it**
- Type missing. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: rival watcher (p21-8)
- What happens: Osgood asked $2.02M, I countered $1.77M, it said $1.89M final. Its page still reads "With you: None". The list holds only sales between you, bids where one beat the other, and its building starts on your blocks. The stronger claim, that firms have no memory, is wrong: owners you offend stay closed to you, for longer each time. The page simply does not say so.
- Should happen: "With you" lists offers, refusals and loans too, and the owner mentions the last talk and price.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Jan 2000, Jul 2004, Dec 2022
- Steps: Open 184 South Pearl St, Approach owner, counter at minus 12%. Then open Osgood Property Trust and read With you.
- How it was checked: On a fresh Great City I approached Osgood on 686 North Post Office Sq, countered, got its final price, then opened its page. Read the code for the With you list.
- Seeds: Great City/51011/71011: three rounds of talks, page says None
- Code, on purpose or not: src/shared/firmStory.ts, withYou, lists only those three kinds. The hidden memory is coldUntilM in engine-rs/src/actions/offmarket.rs.
- Fix: Record approaches, refusals, takeover offers and loans in the game log, and show them in withYou, with "Not talking to you until <month>" when it applies.
- Evidence: [picture](shots/no-memory.webp)

## PRESELECT-a
**The loan page can open on the dearest loan, at a loss, with no reason, when a cheaper one also closes**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: newcomer (p01-5)
- What happens: Own cash is tried first, so the debt fund is picked if it is the only loan cash alone can close. In 7 towns, 47 of 77 purchases opened on a losing loan while a closable one showed a gain. The gain is smaller than it looks when it needs the credit line: at 98 Lexington, line interest of about $37K turns +$35K into about -$2K, still about $17K better than Cordage. The page gives no reason for its choice.
- Should happen: The loan already chosen should be a sensible one, or the page should say why it was picked.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Jan 2006, 356 Federal St, closing page
- Steps: Agree a price on an apartment building of about $2.5M with little cash, open the closing page and compare the chosen loan with the rest.
- How it was checked: Fresh Town 50104/70104, $5M, after buying 34 Vance for cash: 98 Lexington opens on Cordage, 7.88% all in, cash flow -$19K. First Harbor at 5.78% all in shows +$35K and closes with $450K cash plus $507K of the $2.29M credit line. Script repeated it on 7 towns with one building owned and little cash.
- Seeds: town/50101/70101: 6 of 9; town/50102/70102: 13 of 14; town/50103/70103: 6 of 6; town/50104/70104: 5 of 14, seen on the page; town/50105/70105: 10 of 12; town/50106/70106: 7 of 14; town/50107/70107: 1 of 1 (count is of closable purchases)
- Code, on purpose or not: The rule is deliberate in src/ui/afford.ts purchaseQuotes (own cash, then cash plus line, then best), but the page never tells the player.
- Fix: In src/ui/afford.ts purchaseQuotes, compare yearly cost including line interest before choosing, or print the reason beside the picked loan, such as 'Only loan your cash covers'.
- Evidence: [picture](shots/preselect-a.webp)

## RELIEF-FEE-b
**A tenant's request for relief shows no sign of how likely it is to fail and no link to its accounts**
- Type missing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: leasing (p22-5)
- What happens: The card shows the rent cut, the extension, the rent lost, the deadline and 'If declined: pays the full rent. Default risk stays'. It gives no size for that risk, no sales, cash or credit grade, and no Financials button, which the letter cards do have. The only link is 'Open building'. The choice between losing rent and risking a failure is therefore made blind on that card.
- Should happen: The request should show how close the tenant is to failing, as the LOI card does.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. Deals, Tenant requests, 2001 to 2003
- Steps: Open Deals when a tenant asks for relief. Compare with any LOI card.
- How it was checked: Read the request cards on the Deals page in two saves, and the code that draws them.
- Seeds: player's save sep2002: Abruzzo Shades and Blinds and Pennington Propeller cards; save hawthorn_gone_mar2003: Snowdrop Fund Managers card
- Code, on purpose or not: nothing found. src/ui/panels/DealsPage.tsx ~740-775
- Fix: In the request card (src/ui/panels/DealsPage.tsx ~740), add the credit grade and the same Financials button the letter card has
- Evidence: [picture](shots/relief-fee-b.webp)

## RELIEF-REFUSED
**Auto-lease grants or refuses tenants' rent cuts for you, and no setting or total says so**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: lazy player (p10-3)
- What happens: It refuses and it also grants. 84 requests were answered in 6 seeds: 56 granted and 28 refused. 27 came from tenants with over half of a building, though the policy page says 'renewals over half of one come to you'. 50 of 84 never showed in Open items; the others showed for one month. One grant cut a tenant paying 21% of all rent from $21.81 to $18.54 a foot. Neither Leasing Policy nor Standing orders mentions rent relief, and 'Last 12 mo' read 'none' in the very month a cut had been granted.
- Should happen: Either say on the policy page that relief requests are answered for you, or bring the large ones to you as renewals over half a building already are.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Oct 2017, 26 Beacon Ave; Leasing, Policy
- Steps: Load sep2017 and advance 1 month: nothing shows. Load it again, set auto-lease All buildings to Off, advance 1 month and open Deals: the request is there.
- How it was checked: Page: Hamlet 50521/70521, auto-lease on for 8 buildings. Apr to May 2000: Vandenberg Veneer asked for a cut from $5.30 to $4.50 a foot and it was granted in the same month. I read Open items, Leasing Policy and Standing orders. Harness: 6 seeds, 10 years, auto-lease on.
- Seeds: hamlet 50521/70521: 19 answered, 14 granted, 11 never listed; hamlet 50516/70516: 10 answered, 9 granted, 4 never listed; hamlet 50522/70522: 21 answered, 10 granted, 13 never listed; hamlet 50511/70511: 16 answered, 11 granted, 6 never listed; town 50512/70512: 8 answered, 6 granted, 8 never listed; town 50517/70517: 10 answered, 6 granted, 8 never listed
- Code, on purpose or not: Answering for you is coded on purpose (autolease.rs 576-596), but nothing tells the player. The log used for the last 12 months line has no entry for it.
- Fix: In engine-rs autolease.rs (576-596) leave the request for the player when the tenant has over half of the building, as renewals already do, and call log_auto for the rest. In HousePolicyDesk.tsx add 'Rent relief: N granted, N declined' to the last 12 months line.
- Evidence: [picture](shots/relief-refused.webp)

## RENEWAL-DAY
**A renewal's new rent, free months and smaller space start the day you sign, not when the old lease ends**
- Type bug. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: real estate pro (p02-5)
- What happens: True, and it cuts both ways: rises also start early. Old Pier's old lease had six months left, worth about $238K at the old rent, and signing ended it that day. The new term is also counted from the signing month. The card gives the new end date and the free months but never says the old lease stops now. The new terms should start when the old lease ends.
- Should happen: The old rent and size run to the old expiry, then the new terms start.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 901 Broad St, May 2006
- Steps: Load giveback2006, press Decide later, note Old Pier on Leasing, Rent roll, then sign its letter on Deals and look at the rent roll again.
- How it was checked: Fresh town, Feb 2000: signed Quintanilla Bus Works, $9.91 with its lease running to Apr 2000. The rent became $10.84 with the free month starting at once. Loaded giveback2006: Old Pier Public Broadcasting had 11,013 sf at $43.22 to Nov 2006. After Sign in May 2006 the rent roll showed 5,779 sf at $29.71 at once, free to Jul 2006.
- Seeds: town/50301/70301: rent rose at once, two months early; giveback2006 save: rent and space fell at once, six months early
- Code, on purpose or not: engine-rs/src/month/signing.rs:427-490 (renewal branch of sign_loi) sets rent, space, end month and free months from the current month. No comment or document defends it.
- Fix: In sign_loi (engine-rs/src/month/signing.rs, renewal branch) store the new rent, space, term and free months and apply them in the month the old lease ends. If that is too much, at least write 'Starts now, ends the current lease' on the card.
- Evidence: [picture](shots/renewal-day.webp)

## SHED-LAND
**Land per buildable sf for sheds counts lots priced for other uses, and land rose 1.8 to 7 times in 6 years**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: realism (p19-5)
- What happens: Two things. (1) The column takes every lot where a shed would fit, at that lot's own price, even if it is priced for flats or offices. Land that is really shed land costs $3 to $15 a buildable sf against a finished shed worth $66 to $173. When no lot is best for a shed the column misleads badly: $164 and $130 on one map where a shed is worth $75 to $81. So shed land does not cost four times the shed. (2) Land does climb fast: 1.8 to 2 times in six years in four towns and 7 times in the fifth, and in p19's Great City 4.9 times while office cap rates rose and few lots were worth building on.
- Should happen: Land is worth what is left after building. In the whole 2002 to 2007 boom the US land index rose about 130%. See https://www.federalreserve.gov/pubs/feds/2010/201016/index.html
- First seen: realism, Salfield Ferry, Great City, map seed 42019, market seed 72019. Great City, map 42019, market 72019, Jan 2002 to Jan 2006, City, Markets, Land and Industrial
- Steps: Load p19-realism/saves/jan2006.bwsave.json, City, Markets, Land. For the shed figures load y2.bwsave.json from the same folder and open Industrial.
- How it was checked: Loaded p19's jan2006: index 486, Industrial $150, 4 of 1,199 lots viable. Read how the column is worked out. In five fresh towns read the index and the shed column at years 0, 2 and 6, beside the same figure for lots where a shed is the best use.
- Seeds: town/50801/70801: index 176 at year 6; shed column $13, true shed land $11; town/50802/70802: index 199; column $107 at year 0 with no shed lot, $17 against $5 at year 6; town/50803/70803: index 698; column $19 against $15; town/50804/70804: index 184; column $7 against $4; town/50805/70805: index 188; column $164 at year 0 and $130 at year 6 with no shed lot
- Code, on purpose or not: src/ui/panels/markets/vacantLots.ts says the figure is 'a vacant lot's own price over the floor area the class's best scheme reaches on it', but the page does not. The early climb is partly known: LAND_VALUE_FINDINGS.md:217 'land that opens cheap', and opening land prices are on hold.
- Fix: In read() of src/ui/panels/markets/vacantLots.ts add a lot's price only to the use that is its best scheme (lot.scheme.use), and show nothing where there is none. The fast rise of land belongs with the opening price work already on hold.
- Evidence: [picture](shots/shed-land.webp)

## SLIDER
**Moving the asking rent slider does not update how many tenants would sign until you press Set**
- Type confusing. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: forecasts (p18-11)
- What happens: The asking price, net effective rent, distance from market and yearly rent all follow the slider. The two lines that matter for the choice do not. With $5.99 chosen, the panel still said 'under 1 would sign' and '$5.46/sf too expensive ... your asking rent needs $6.76'. After Set it said '~8 would sign' and the warning went. Nothing says those lines describe the old rent. You can set, read and set again, so it costs time rather than money.
- Should happen: The forecast should follow the slider, since it is what you use to choose the rent.
- First seen: forecasts, Stanwich, Town, map seed 42018, market seed 72018. 56 Granby St, vacant shed, 2003. Same control on any vacant space.
- Steps: Load saves/nov2008.bwsave.json, open 37 Sailmakers Row, Occupancy, Asking rent, type -40 and press Tab. Read 'would sign' before and after Set asking rent.
- How it was checked: In my own town game, 2 Mill St had been empty 11 months. Typed 30% under in the asking rent box, read the panel, then pressed Set asking rent and read it again.
- Seeds: town/50401/70401, Jun 2001, 2 Mill St: under 1 before Set, about 8 after
- Code, on purpose or not: nothing found. AskLever in Bench.tsx (~195-305) prints the outlook from the saved building figures, not from the draft
- Fix: In AskLever (Bench.tsx), work out the outlook for the draft rent, or hide those lines while the draft differs from the saved rent
- Evidence: [picture](shots/slider.webp)

## TAKEOVER-BLOCK
**One building under construction makes a whole firm, however large, impossible to buy**
- Type unrealistic. Hurt 3, often 4, job medium, checker's confidence high.
- Hit by: raider (p09-1)
- What happens: True, and the card gives the reason. Any live job blocks the sale: Iverson Properties, 85 properties, was not available, and so was Iverson & Partners, net worth $169M, in Jun 2007. Of 138 half yearly looks at a firm in default, 42 were blocked this way, 36 had no equity and 55 were for sale. Wrong part of the claim: jobs marked "Stopped, builder gone" do not block. Iverson & Partners had 3 of those, but its 6 live jobs were the block.
- Should happen: A failing builder is the natural prey for a raider. The buyer should be able to take it over by paying off or guaranteeing the few construction loans.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Dec 2002, Jan 2005, Sep 2005, Jun 2007, Dec 2008. City, Competitors, Iverson & Partners, Take private
- Steps: Load saves/jun07.bwsave.json. City, Competitors, type Iverson & Partners, open it, scroll to Take private and Under construction.
- How it was checked: Opened Iverson Properties on a fresh Great City page, looked at Iverson & Partners in the p09 save, and counted blocked firms at half yearly looks in 7 seeds.
- Seeds: Great City/51011/71011: Iverson Properties, 85 properties, blocked; town/51002/71002: 15 of 44 looks at firms in default blocked; city/51003/71003: 0 of 6; town/51004/71004: 22 of 44; hamlet/51005/71005: 0 of 3; town/51006/71006: 2 of 22; hamlet/51007/71007: 1 of 16; town/51008/71008: 2 of 3
- Code, on purpose or not: The rule is on purpose and stated to the player: engine-rs/src/month/takeprivate.rs, blocked and not_for_sale, skip stopped (orphaned) jobs. It hurts because builders, the firms most often in trouble, nearly always have a job running.
- Fix: In blocked (engine-rs/src/month/takeprivate.rs) let the buyer take over live jobs with their construction loans, or pay those loans off at closing. At least show the month the last job ends.
- Evidence: [picture](shots/takeover-block.webp)

## TEST-DATE
**Capital gives the wrong date for a loan's DSCR test and says no paydown is needed below the minimum**
- Type bug. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: words and layout (p23-3)
- What happens: A DSCR row shows the first test of any kind, often the monthly LTV test, not the DSCR test. In 83 of 335 DSCR rows read (25%) the month was wrong, by two months in the examples printed and by 10 months in the player's save. 'None' means the forecast expects the test to pass, but it sits beside a red figure below the minimum and disagrees with the building page.
- Should happen: Both pages should give the same December date, and a loan at 1.07x against 1.11x should not read as needing nothing.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Capital, Debt, table 'Loan near its limit'. 467 Milk St Jan 2000 and Jan 2001, 267 Mill St Jan 2002.
- Steps: Load 03-jan2001. Open Capital, Debt and scroll to 'Loan near its limit'. Then Portfolio, 467 Milk St and read the To do list.
- How it was checked: p23 save Jan 2001: 467 Milk St reads DSCR, Feb 2001, 1.07x, Min 1.11x, None; the building says tested each December and about $16K paydown. Fresh Town 50104/70104, Feb 2000: Capital says 98 Lexington DSCR next test Jan 2001, 0.81x, Min 0.90x, paydown None; the building says 'First test Mar 2001'. Script compared the row's month with the real DSCR test month over 36 months in 5 hamlets.
- Seeds: town/50104/70104: Jan 2001 on Capital, Mar 2001 on the building; hamlet/50101/70101: 8 of 28 rows wrong; hamlet/50102/70102: 29 of 126; hamlet/50103/70103: 17 of 27; hamlet/50104/70104: 10 of 80; hamlet/50105/70105: 19 of 74
- Code, on purpose or not: nothing found. src/ui/debtAhead.ts nearLimits (107-131) uses firstM, which engine-rs/src/month/loantest.rs:59 defines as the first test of any kind.
- Fix: In src/ui/debtAhead.ts nearLimits, use nextCovenantTestMonth for DSCR rows, and write 'None, forecast to pass' when the forecast clears it.
- Evidence: [picture](shots/test-date.webp)

## WATCHLIST-a
**Firms to watch lists the biggest firms and almost never one that is in trouble**
- Type confusing. Hurt 3, often 4, job small, checker's confidence high.
- Hit by: raider (p09-7)
- What happens: At 138 looks at firms in default, the list held the firm 16 times. Ten of those were in one tiny hamlet with few firms. Elsewhere it was 6 of 122. In a fresh Great City all six entries were Steady or Raising, mostly noted as one of the biggest firms, though no firm was in default that month. In Dec 2002 of p09, Szabo, 66 buildings and 2 months behind, is shown just above in the Distress table but not in the list. So firms already in default are shown on the page; the ones about to break are not.
- Should happen: A raider wants the firms about to break: no cash, failed tests, loans due that they cannot refinance. The game already knows all this and prints it on each firm's own page.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Dec 2002. City, Competitors, foot of the page
- Steps: Load saves/dec02.bwsave.json. City, Competitors, open Distress and Firms to watch at the foot of the page.
- How it was checked: Compared the Firms to watch list with the firms in default every half year in 7 seeds, read the list in a fresh Great City in Jan 2002, and looked at p09's Dec 2002 screenshot.
- Seeds: town/51002/71002: 2 of 44; city/51003/71003: 0 of 6; town/51004/71004: 3 of 44; hamlet/51005/71005: 0 of 3; town/51006/71006: 1 of 22; hamlet/51007/71007: 10 of 16; town/51008/71008: 0 of 3
- Code, on purpose or not: engine-rs/src/actions/storyline.rs:47-113 picks nemesis, neighbour, high flyer, circling and upstart, then the biggest firms. There is no role for a firm in trouble.
- Fix: In headliners (engine-rs/src/actions/storyline.rs) add a trouble role for up to three places: failed loan test in the last 6 months, or cash under 3 months of debt payments, with that as the note.
- Evidence: [picture](shots/watchlist-a.webp)

## SEIZE-a
**Creditors take your most valuable building over a small hole and sell it for just the debt on it**
- Type unrealistic. Hurt 5, often 2, job medium, checker's confidence high.
- Hit by: bad player (p11-1)
- What happens: The creditors take the building with the highest value, whatever is owed on it, as the Primer says. When nobody outbids the lender, or an outside buyer needs only to beat the debt, it goes for the debt plus your overdraft. Nine of the 10 buildings went under value, at 56 to 84% in eight of them and 98% in the ninth; one fetched 107%. Cash was still below zero after 6 of the 10. A hole of $5K to $25K typically cost $130K to $410K of net worth. The amount asked for leaves out the tax on the sale and other bills, which is why the hole is often not closed. If the lender kept the building and later resold it for more, part came back ($47K in one case). A seizure should pay the creditors or not happen.
- Should happen: Creditors owed $2,499 should take something that pays them, or nothing. A seizure that leaves the owner owing more helps nobody.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, Nov 2002 and May 2012, card "Taken by your creditors"
- Steps: Load p11-badplayer/saves/beforecreditors.bwsave.json, close the cards, press Advance once. For 2012, load end2013save.bwsave.json, press "Restart from Mar 2012" on the Game over screen and advance two months.
- How it was checked: Script on 6 fresh markets: bought 6 buildings with loans, held 18 months, then put cash about $25K below zero with the creditors' clock run down, and recorded what was taken. Loaded one of these on the page (hamlet 50202, market 70204, Jan 2002) and pressed Advance. The card read: 256 Vesey St, sold at $389K, loans $367K, tax and selling costs -$20K, left to you $2,260, cash -$8,383. The building was valued at $630K. The same save showed net worth down $267K that month.
- Seeds: town/50201/70201: 292 Gantry at 98% of value, cash -$25K to -$6K; 193 Assembly at 84%, cash to $67K; town/50201/70202: 99 Tremont at 83%, cash -$25K to -$10K, net worth -$412K; 113 Ropewalk at 61%, cash -$10K to -$9K, net worth -$319K; hamlet/50202/70203: 212 Ordway at 76%, cash to $0; another seizure in a longer run fetched 107%; hamlet/50202/70204: 226 Norbury at 82%, cash -$25K to -$8K; 256 Vesey at 62%, cash unchanged at -$8K; town/50203/70205: 29 Fenwick at 84%, cash to $0; town/50203/70206: 127 Fenwick at 56%, cash -$25K to -$5K; 312 Granby at 73%, cash -$5K to -$4K
- Code, on purpose or not: month/insolvency.rs:160 'The creditors take the most valuable seizable asset' and MiscPages.tsx:27 in the Primer say most valuable first, so the order is meant and stated. Nothing found that accepts taking a building that leaves nothing. The claim at insolvency.rs:180 counts loans, fees and the overdraft, not the tax.
- Fix: In engine-rs/src/month/insolvency.rs seize_one, pick the building that leaves the most after its loans, tax and costs, skip any that would leave nothing unless none is better, and add the tax to the claim. Change the Primer line in src/ui/panels/MiscPages.tsx to match.
- Evidence: [picture](shots/seize-a.webp), [save](saves/seize-a.bwsave.json.gz)

## SEIZE-FREE
**Creditors can take a debt-free building for the size of your overdraft, 1% to 4% of its appraisal**
- Type bug. Hurt 5, often 2, job medium, checker's confidence high.
- Hit by: money exploits (p14-3)
- What happens: At the sale the creditors bid only what they are owed. If one buyer turns up it pays the second highest bid or that small claim, whichever is more; if none does, the creditors keep the building. So with two or more bidders a seizure brings 40% to 87% of appraisal, and with one or none it brings about the overdraft. Example: 87 Federal St, let, appraised $1.40M, broker's best bid $1.12M, was taken at $23K and put back on the market by the creditors at $1.40M the same month, with nothing more for the owner. It is not only empty buildings. They also always take the most valuable building, however small the debt. A forced sale should bring something like the 60% to 80% it brings when two firms bid, or the owner should get the surplus when the creditors resell.
- Should happen: A forced sale should fetch perhaps half to three quarters of value, clear the overdraft and leave the rest with the owner.
- First seen: money exploits, Vanemouth, Town, map seed 42014, market seed 72014. Same game, Jun 2007 and May 2008, cash below zero for 6 months
- Steps: Load m99.bwsave.json (Apr 2008), Advance 1 month, read 'Taken by your creditors, 238 Kendrick St'. Or load m85.bwsave.json and Advance 4 months for 131 Commerce St.
- How it was checked: Page: loaded m99 (Apr 2008, cash minus $20K), closed the cards, pressed Advance. Card: 'Taken by your creditors, 238 Kendrick St, Sold at $37K, Left to you $36K'. Appraisal was $1.01M with no loan; net worth fell $985K. News: '96% under appraisal'. An earlier one in the same save, 164 Packet St, went 90% under. Script on 6 fresh towns: bought ordinary listings for cash, once let and once emptied, set cash to minus $20K with the credit line drawn and five months below zero, then ran one month. 34 seizures: 11 under 25% of appraisal, 8 of those at 1% to 4%, the rest 40% to 87%.
- Seeds: town/51213/71213: 7 seizures, 4 at 1% to 2%, others 49%, 63%, 63%; town/51215/71215 (month 60): 6 seizures, 4 at 2% to 4%, one 19%, one 48%; hamlet/51211/71211: 7 seizures, 21% to 59%, two under 25%; town/51212/71212: 6 seizures, 72% to 83%; hamlet/51218/71218 (month 60): 6 seizures, 62% to 87%; town/51214/71214 (month 48): 2 seizures, both 64%; player save m99: 238 Kendrick St at 4%, repeated on the page
- Code, on purpose or not: The credit bid is meant (engine-rs/src/month/maturities.rs:74-84) and its own comment cites a rule crediting the borrower with fair value, but seize_one in engine-rs/src/month/insolvency.rs does not apply that to an owner with no loan. The Primer (src/ui/panels/MiscPages.tsx:27) says creditors take the most valuable building first from month 6; it does not say the price can be 1% of value.
- Fix: In foreclosure_sale (engine-rs/src/month/maturities.rs), when the claim is far below the appraisal, set the floor at a forced sale share of the appraisal instead of the claim. Or in seize_one (engine-rs/src/month/insolvency.rs) pay the owner what the creditors' resale brings above their claim, as is already done for a lender's resale.
- Evidence: [picture](shots/seize-free.webp), [save](saves/seize-free.bwsave.json.gz)

## TWO-LETTERS
**When a tenant leaves, open renewal letters point at the wrong tenant: doubles, dead buttons, wrong lease rewritten**
- Type bug. Hurt 5, often 2, job medium, checker's confidence high.
- Hit by: forecasts (p18-8, p18-7). Includes SAME-TENANT, the same fault
- What happens: A renewal letter stores the tenant's position on the rent roll, and that number is never updated when another tenant leaves. The tenant then gets a second renewal letter. Signing the older one did one of three things: failed with 'lost the space', rewrote another tenant's lease (Quill Home Loans' letter rewrote Lantern Advertising's lease; Harborline's rewrote Gullwing Equity's; Sundstrom's rewrote Abruzzo Podiatry's), or made a second lease for the same firm. It needs a tenant to leave while a letter is open, so it is rare: 3 doubled letters in about 63 renewal letters when answering late.
- Should happen: One lease should have one renewal offer, and signing it should work.
- First seen: forecasts, Stanwich, Town, map seed 42018, market seed 72018. 303 Granby St, Sep 2004
- Steps: Load saves/sep2004.bwsave.json, open Leasing, LOIs, press 'Sign, $2,559' on Ledger.
- How it was checked: Loaded the player's save and pressed the second Sign: toast 'Ledger Natural Foods lost the space', both letters stay. Then, in fresh hamlet games by script, had a tenant higher on the rent roll leave while a renewal letter below it was open. A second letter for the same tenant appeared in 6 of 7 seeds. Signing the older letter was also tried. Then played on normally but answered letters late in 4 more seeds.
- Seeds: hamlet/50451/70451: forced, doubled, wrong tenant's lease rewritten; hamlet/50452/70452: forced, doubled, wrong tenant's lease rewritten; hamlet/50453/70453: forced, doubled, 'lost the space'; hamlet/50472/70472: forced, doubled, 'lost the space'; hamlet/50473/70473: forced, doubled, second lease for the same firm; hamlet/50474/70474: forced, 2 doubled, one wrong lease rewritten, one 'lost the space'; hamlet/50475/70475: no case could be set up; hamlet/50461/70461: ordinary late play, 1 of 36; hamlet/50462/70462: ordinary late play, 0 of 1; hamlet/50463/70463: ordinary late play, 1 of 21; hamlet/50464/70464: ordinary late play, 1 of 5
- Code, on purpose or not: nothing found. engine-rs/src/month/leasingmonth.rs ~730-740 skips a tenant only if a letter has its present position; engine-rs/src/month/signing.rs:399 trusts the stored position
- Fix: Find the tenant by its own id (fid plus startM) instead of its position, in sign_loi (engine-rs/src/month/signing.rs:399) and in the renewal loop of engine-rs/src/month/leasingmonth.rs; or renumber open letters whenever a tenant is removed
- Evidence: [picture](shots/two-letters.webp), [save](saves/two-letters.bwsave.json.gz)

## BOOKS-b
**"Sales against appraisal" shows a loss on a building you only just bought**
- Type confusing. Hurt 2, often 5, job small, checker's confidence high.
- Hit by: first ten minutes, breaker (p13-5, p16-12)
- What happens: The one-off costs of a purchase, such as closing costs and the interest rate cap, land under "Sales against appraisal". 73 Commerce St shows -$14,522 and 2 State St -$7,617, both with "Properties sold 0". The amounts are real; the name is wrong.
- Should happen: The cost of the rate cap should sit with "Interest and loan fees" for that building.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Great City, map 42313, market 72313, year 2000. Town, map 42113, market 72113, year 2000.
- Steps: Load t2_sep2001, Capital, Books, Year, back to 2000, open "Sales against appraisal".
- How it was checked: Town 51101/71101: bought 73 Commerce St in Feb 2000 with a floating loan. Town 51103/71103: bought 2 State St the same way. Opened Capital, Books.
- Seeds: town/51101/71101: -$14,522, none sold; town/51103/71103: -$7,617, none sold
- Code, on purpose or not: engine-rs/src/month/nwwhy.rs split() puts purchases and sales in one DEALS line; label in src/ui/why/nwMove.ts CAUSES.
- Fix: src/ui/why/nwMove.ts CAUSES: rename the line to "Purchases and sales against appraisal"
- Evidence: [picture](shots/books-b.webp)

## GHOST
**A tenant that has signed at a rival's new building can still be extended, or asks for its old space again**
- Type bug. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: real estate pro, careful landlord (p02-2, p03-3)
- What happens: Both halves are true. When a rival's new building wins a tenant, only a note with the building's name is put on the tenant. No space is held there and the tenant is not bound. So the player can extend it like anyone else, and if it does leave it goes back to the pool of firms looking for space and may write for the space it just left. The Extend card gives no warning that the tenant has signed elsewhere. It should either be gone for good or not be reported as signed.
- Should happen: A tenant with a signed lease elsewhere should not extend at all, or only for the few months until the new building is ready. The new landlord would not wait three more years.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 1295 Stone St, Oct 2015
- Steps: Load irongate2015 and open 1295 Stone St to see the changed line. Nakagawa Legal in the same building is still untouched: it has signed at 1361 School St for Sep 2017 and still shows an Extend early button.
- How it was checked: Loaded irongate2015: Nakagawa Legal is reported as signed at Meridian Yield Group's new building. Extend early was live; I clicked and its lease went from Sep 2017 to Sep 2020 for $72K, and the building page then still said it vacates in Sep 2020 for that building. Loaded nov2020: Weir Norland left in Aug 2020 'signed at Mendel Construction's new building', and three months later had a letter in for the same 4,005 sf at $16.62. By script I looked every half year in 6 towns for extension quotes on tenants already signed elsewhere.
- Seeds: town/70311: 6 sightings; town/70312: 9; town/70313: 0; town/70314: 3; town/70315: 5; town/70316: 6; irongate2015 save: extended to 2020; nov2020 save: came back for the same space
- Code, on purpose or not: engine-rs/src/month/claimjob.rs:109-134 (poach_for_build_to_suit) sets only leavingFor; blend_extend in actions/leasing.rs:191-232 never checks it. Nothing found that says this is meant.
- Fix: In blend_extend_quote (engine-rs/src/actions/leasing.rs) return nothing when leavingFor, nonRenewM or next is set. In poach_for_build_to_suit (month/claimjob.rs) hold real space for the tenant through Tenant.next, as sign_ahead does, so it moves in and does not go back to looking.
- Evidence: [picture](shots/ghost.webp)

## OVERASK-a
**Estate sales tagged 'Motivated seller' ask 14 to 54% over appraisal**
- Type unrealistic. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: real estate pro, recession (p02-11, p20-7)
- What happens: Estates are the problem, not motivated sellers in general. 16 estate listings on 5 seeds asked a typical 14, 35, 34, 54 and 36% over appraisal. In p02's Oct 2006 save 8 estate buildings ask 41 to 68% over; in p20's Aug 2007 save 6 ask 16 to 55% over. In nearly every case the ask sits at the estate's own lowest price, so it can barely move. On the page 187 Concord Ave (Isherwood Estate) asks $9.31M against an appraisal of $6.21M to $7.01M and reads 'Motivated seller'.
- Should happen: Motivated means the price is moving down. A tag that sits on the dearest listings teaches a new player the wrong thing and wastes an expert's time.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. Market, For sale, Nov 2006 and Jan 2013
- Steps: Load motivated2006, open Market, For sale, and press Distressed.
- How it was checked: Script on fresh seeds: compared every forced listing's first ask with its appraisal, by reason. Also read the players' saves motivated2006 and aug2007. Loaded a generated save (hamlet 50931/70931, Mar 2009) on the page and opened 187 Concord Ave.
- Seeds: hamlet/50902/70902: 5 estates, typical +14%; hamlet/50931/70931: 3, +35%; hamlet/50932/70932: 1, +34%; hamlet/50911/70911: 4, +54%; town/50905/70905: 3, +36%; p02 motivated2006: 8 estates +41 to +68%; p20 aug2007: 6 estates +16 to +55%
- Code, on purpose or not: engine-rs/src/month/listings.rs:242 sets the ask to the higher of the broker's price and the owner's lowest price. listings.rs:1262 gives other forced sellers a must-sell floor but leaves estates out by name. Nothing explains why an estate counts as motivated.
- Fix: In engine-rs/src/month/listings.rs price an estate from what the market pays, with the same must-sell floor other forced sellers get (line 1262), or do not mark estate listings as distress so the page stops saying 'Motivated seller'.
- Evidence: [picture](shots/overask-a.webp)

## AUTOPAY-GAP
**Automatic payment set to 'Pay it' lets a loan default over a 2% gap in value with $17.8M available**
- Type confusing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: lazy player (p10-2)
- What happens: The rule is real and any gap sets it off. 11 loans in 5 of 6 markets went into default at maturity with the cash in hand; 3 of them were 1.8 to 2.9% over value, the rest 10 to 48%. The default page and the lender's notice explain it ('Your debt is more than the building is worth, so nothing is paid unless you pay it'), and the loan can still be paid or extended after. The setting itself, where a player switches it on and trusts it, leaves the exception out. The same building page also showed 90% LTV and $199K of equity on the lender's appraisal while saying the debt was more than the building is worth.
- Should happen: A gap of 0.3% should not trigger a default. The setting should state this exception where it is switched on.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Mar to Jun 2003, 52 Vesey St and Capital, Debt
- Steps: Load jun2003. Open Capital and read Automatic payments, then press Open building beside 52 Vesey St.
- How it was checked: Script on 6 fresh markets: 8 three-year Cordage loans each, $13M to $19M of cash, automatic payment left on. Loaded hamlet 50202, market 70203 on the page (Jan 2003). 24 Long Wharf Rd: owed $1.81M, appraised $1.78M, equity -$32K, in default, cash and credit $17.82M. The Automatic payments setting read only 'Pays the full cure from cash, plus the line for a default. Pays nothing if that is not enough.'
- Seeds: town/50201/70201: 1 default, gap 9.8%; town/50201/70202: 2, gaps 2.1% and 18%; hamlet/50202/70203: 3, gaps 1.8%, 2.9% and 47%; seen on the page; hamlet/50202/70204: 2, gaps 24% and 48%; town/50203/70205: 3, gaps 11%, 16% and 20%; town/50203/70206: 0 of 8
- Code, on purpose or not: month/playerloans.rs:499 over_worth explains the rule: such a payment costs more than it leaves you, so it is left to the player. The rule is meant; the setting's words at src/ui/panels/DebtPage.tsx:631 do not mention it.
- Fix: Add to the setting's text in src/ui/panels/DebtPage.tsx:631: 'Pays nothing on a building worth less than its debt.' A margin of about 10% in playerloans.rs over_worth would be a second, separate change.
- Evidence: [picture](shots/autopay-gap.webp)

## BOOKS-d
**Net worth ignores a signed sale price, so closing a sale books a loss already known**
- Type unrealistic. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: fund manager (p07-11)
- What happens: A building under a signed contract keeps its appraisal and is appraised afresh in January as if not sold. In 18 of 21 contracts the January figure was above the agreed price, and the gap was booked as a loss at closing. In only 4 of the 21 did January actually raise the value; mostly it fell but stayed too high. My sellers took low bids, so the sizes ($47K to $1.02M per building, selling costs included) are larger than careful play would give. In p07 net worth fell $3.22M in the month.
- Should happen: Once a price is signed, that price less costs is the value. No surprise gain in January and no surprise loss in February.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Jan to Feb 2008, Net worth popover. Buildings 753 Mill St, 318 Langworth Ave, 997 Cortland St, 681 Assembly St
- Steps: Load saves/feb2008.bwsave.json and click Net worth at the top.
- How it was checked: Loaded p07 feb2008: "Sales against appraisal" -$2,700,546 in one month. Then a Node run on 5 fresh games: listed buildings at 95% of value, took the best bid in Dec 2000, and compared the January appraisal with the contract price.
- Seeds: town/51151/71151: 2 of 3 above contract price; hamlet/51152/71152: 3 of 4; town/51153/71153: 4 of 4; hamlet/51154/71154: 3 of 4; town/51155/71155: 6 of 6
- Code, on purpose or not: engine-rs/src/month/apprmonth.rs annual_appraisals and credit.rs owned_holding_value never look at a contract price; no comment gives a reason. That appraisals move only in January is known.
- Fix: engine-rs/src/month/credit.rs owned_holding_value(): value a building under a signed contract at no more than its contract price
- Evidence: [picture](shots/books-d.webp)

## CASHBAR-a
**One construction or works payment is averaged and shown as a monthly cash drain that will empty the credit line**
- Type bug. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: very rich player (p12-11)
- What happens: Rent IS counted, so the claim that it is ignored is wrong. The fault is that a one-off cheque is averaged over 3 months and then projected. On fresh games it said 4, 9, 11, 17 and 21 months left at $36K to $89K a month. After the works were paid, 4 of the 5 were earning money each month and the line was flat or being paid down; the fifth lost about $3K a month. It should project only costs that repeat.
- Should happen: The bar should count rent coming in and compare only what is left to pay, or not appear while the firm earns more than it spends.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, Jun 2043, Map
- Steps: Load p12-rich/saves/jun2043-ground.bwsave.json, open the Map and read the red bar, then compare Cash flow in the top bar.
- How it was checked: Loaded p12 jun2043-ground: the item said "$33.21M left on it, about 12 months at $2.66M/mo" while the top bar showed $8.00M/yr of cash flow. Books: one $8.35M construction payment in Jun 2043, none in the two months before; without it the 3 month average is slightly positive. Then a Node run on 5 fresh games: bought 1 to 3 buildings for cash, set cash to $2,000 by hand so the line was in use, and paid for one round of works ($130K to $270K). The item appeared the next month on all 5.
- Seeds: town/51141/71141: $643K, about 11 months at $54K/mo; later loses about $3K/mo; hamlet/51142/71142: about 21 months at $38K/mo; later earns $3.9K/mo; town/51143/71143: about 4 months at $89K/mo; later earns $0.3K/mo; hamlet/51144/71144: about 9 months at $36K/mo; later earns $2.6K/mo; hamlet/51145/71145: about 17 months at $49K/mo; later earns $5.8K/mo; p12 jun2043-ground: 12 months at $2.66M/mo, one-off $8.35M
- Code, on purpose or not: engine-rs/src/attention.rs:120 on_the_line() averages the last 3 months including dev and capex; text at l.610-622. Nothing says one-off payments are meant to be projected.
- Fix: engine-rs/src/attention.rs on_the_line(): leave dev and one-off capex out of the average, and list payments already committed separately
- Evidence: [picture](shots/cashbar-a.webp)

## CASHBAR-b
**Top bar cash flow subtracts construction loan interest that the loan's own reserve is paying**
- Type bug. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: developer (p05-10)
- What happens: While a construction loan is drawn, the bar takes off its full interest although no cash leaves the firm (the reserve pays it and it is added to the loan). On p05 that is about $7.5M of the $8.7M gap. On fresh games the interest wrongly taken off reached $58K to $232K a year for 10 to 13 months, enough to turn the bar red while the firm was gaining cash on 4 of 5. Part of each gap is something else, mainly interest earned on cash (see CASHBAR-c).
- Should happen: The bar should show what leaves my account. Interest paid by the construction reserve does not.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. Jan 2013, top bar, and Capital, Books, Cash flow, 2012
- Steps: Load 2013-01, compare the top bar with Capital, Books, Cash flow.
- How it was checked: Loaded p05 2013-01: bar -$15.03M/yr. Books for Jan 2013: cash flow after debt -$526K for the month, about -$6.3M/yr. The construction loan is $110.5M at 6.83%, about $7.5M/yr, drawn from its interest reserve ($7.1M of $14.8M used). Then ran 5 fresh games with a small apartment project on a construction loan and compared the bar's figure with the month's books.
- Seeds: town/51116/71116: bar -$152K/yr, books +$212K, loan interest $110K; hamlet/51111/71111: -$168K, +$139K, $95K; town/51112/71112: -$127K, -$34K, $58K; hamlet/51113/71113: -$345K, +$44K, $232K; town/51114/71114: -$305K, +$103K, $173K; hamlet/51115/71115: no lot could be built on, no result
- Code, on purpose or not: engine-rs/src/month/summary.rs:61 portfolio_monthly_cf subtracts loanBalance times rate; engine-rs/src/month/devmonth.rs:215-221 pays the same interest from the reserve. TopBar.tsx:544 hover does not mention it.
- Fix: engine-rs/src/month/summary.rs portfolio_monthly_cf(): skip a construction loan's interest while its interest reserve still has money
- Evidence: [picture](shots/cashbar-b.webp)

## CASHBAR-d
**Paying down the credit line sets off a low cash warning while $2.4M of credit is free**
- Type bug. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: newcomer (p01-2)
- What happens: The month end sweep moves spare cash onto the line and keeps only one month of debt service, but the warning wants 3 months. Cash parked on the line counts only up to what is still owed there, so the more you repay the less counts. Result: cash $30K, $324K just paid down, $35K still drawn, $2.43M of credit free, and the game stops with "Cash, including cash parked on the line of credit, covers less than 3 months of debt service" plus a red "thin cash" label. The label ignores parked cash and free credit altogether.
- Should happen: Cash moved onto the line should count, as the sentence itself says it does, or the game should keep three months of payments in cash before repaying the line.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Same game, Feb 2018, top bar and Open items
- Steps: Load jan2017_end, press Next decision once. It stops in Feb 2018 with this message.
- How it was checked: Loaded p01 jan2017_end and pressed Next decision. It stopped in Feb 2018 after 13 months. Read the cause in code. Not repeated on a fresh game.
- Seeds: p01 jan2017_end save, to Feb 2018: warned with $2.43M of credit free
- Code, on purpose or not: engine-rs/src/month/loc.rs sweep_loc_idle_cash keeps one month; attention.rs:625-631 wants three; actions/deskreads.rs about l.61 thin cash looks at cash only. Nothing says the clash is meant.
- Fix: engine-rs/src/attention.rs l.625 and actions/deskreads.rs firm_book_stress(): count the line's available credit as cover, or have loc.rs keep 3 months instead of 1
- Evidence: [picture](shots/cashbar-d.webp)

## FROZEN-BID-a
**A bid on your marketed building is never raised when it renews, even if the firm would now pay more**
- Type unrealistic. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: dealmaker (p08-8)
- What happens: Of 107 renewals 0 went up, 31 were cut and 76 stayed the same. In 65 of those 76 the firm's own limit was at least 5% above its bid, typically 9 to 15% above. The bidder does look at the building again, but uses the answer only to cut. It should let a firm raise too, at least after the building has filled up. A counter or a best and final does bring some of it out.
- Should happen: Bidders should look again when the building fills up, and a buyer willing to pay $1.90M should not sit at $1.47M for a year.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 601 Ferry Slip, Jul 2011 to Jan 2014; also 279 Foundry St 2013 and 566 Ferry Slip 2002
- Steps: Load jul12, open 601 Ferry Slip, Review bids. Compare with feb12. Then cut the ask and advance.
- How it was checked: Loaded p08's feb12 and jul12 saves: Vance Trust's bid on 601 Ferry Slip is $1,472,000 in both, while its own limit is $1,830,000 and then $1,735,000. Script on 4 fresh seeds: left every bid unanswered and compared price and limit at each renewal.
- Seeds: hamlet/50961/70961: 29 renewals, 0 up, 16 of 18 unchanged had 5% or more room; hamlet/50962/70962: 22, 0 up, 16 of 18; hamlet/50963/70963: 39, 0 up, 20 of 25; hamlet/50964/70964: 17, 0 up, 13 of 15; p08 feb12 and jul12: $1,472,000 both times
- Code, on purpose or not: engine-rs/src/month/sales.rs:550 (renew_bids): the comment says a bidder 'renews, comes down to what the building is worth to it now, or withdraws'. Going up is not mentioned; only the hidden limit is raised.
- Fix: In renew_bids (engine-rs/src/month/sales.rs:550) when the firm's limit has risen since its bid, raise the bid by the same share, with a note giving the reason.
- Evidence: no picture, figures above

## IDLE-SAFE
**In a small town, holding five buildings and doing nothing gives a slow, uneventful climb**
- Type boring. Hurt 3, often 3, job small, checker's confidence medium.
- Hit by: lazy player (p10-11)
- What happens: True in hamlets, not everywhere. All 5 hamlets ended ahead: $5M became $7.5M to $12.9M in 24 years, about 2% to 4% a year, so it is safe but a poor return. Rank moved by at most 5 places after year 6. Idle cash was 47% to 58% of net worth in 3 of 5 and 13% to 28% in the other 2. Only 6 to 16 letters needed an answer in 24 years. But the one town run went bust in Feb 2021 after living with almost no cash, so doing nothing is not always safe. The dull part stands; 'nothing mattered' does not.
- Should happen: The yearly review should give a passive player a reason to act.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, 2006 to 2024; City, Record and the annual review message
- Steps: Load mar2013 and keep pressing Next decision with the first button.
- How it was checked: Harness: $5M start, bought 4 or 5 let buildings in 2000 with loans, auto-lease on, accepted every letter sent to me, did nothing else for 24 years. 5 hamlets and 1 town. Not played on the page.
- Seeds: hamlet 50541/70541: $7.46M, 57% cash, rank 9 of 18 to 7 of 9; hamlet 50542/70542: $11.60M, 58% cash, rank 7 of 14 to 6 of 7; hamlet 50543/70543: $12.75M, 28% cash, rank 8 of 22 to 7 of 10; hamlet 50544/70544: $12.88M, 13% cash, rank 15 of 29 to 10 of 15; hamlet 50545/70545: $12.94M, 47% cash, rank 6 of 15 to 6 of 13; town 50546/70546: game over Feb 2021
- Code, on purpose or not: Partly known. A reminder of idle cash was taken out on purpose in the 2026-11 clean-up (FINDINGS_NEWCOMER.md:68), and KNOWN.md lists the lack of late goals.
- Fix: Make the annual review a stop once a year and add two facts to its line: rank and for how many years it has not moved, and idle cash as a share of net worth. This is the same change as the yearly stop under SKIP.
- Evidence: no picture, figures above

## LOAN-SWAP
**The debt fund's quote prints a minimum DSCR at closing of 1.00x that it does not apply**
- Type confusing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: timing exploits, recession (p15-1, p20-9). Includes REFI-APPRAISAL-b, the same fault
- What happens: True. In 202 script refinances of half-emptied buildings, 198 closed under the printed 1.00x and 194 were already below the new loan's own 0.90x covenant on day one. The first test is about 14 months away, so the swap puts off a paydown (about $526K here) for a year. In many cases it also pays out cash, though not all: some cost $85K to $525K to close. The price is real: 8.55% plus 2 points, and later a cash sweep. The lender is meant to lend on future rent, so the clear fault is that the page prints a closing minimum that nobody holds and never says the loan rests on future leasing.
- Should happen: A lender should not close a loan under its own closing minimum. Either it lends less, or it holds back cash until the space is let.
- First seen: timing exploits, Pemberton Trust (firm) on Presdale Neck. Random city, Town, Young town, map seed 42015, market seed 72015. Town, map 42015, market 72015, Oct 2004, 28 Vesey St, Debt, Refinance
- Steps: Load oct04.bwsave.json. Portfolio, 28 Vesey St, Open debt, Refinance, choose Cordage Debt Partners 3 yr floating, press Refinance, net $149K. Look at the Debt panel, then advance three months.
- How it was checked: Loaded oct04, 28 Vesey St, Debt, Refinance, Cordage. The quote said 'DSCR, leases in place 0.73x to 0.66x' and 'DSCR at closing min 1.00x'. Pressed Refinance: 'You received $149K'. The page then said 'DSCR below minimum. Cash sweep starts at the Dec 2005 test', $391K to cure. Fresh town 51219: 43 State St, fully let, closed with Cordage at 0.97x under the same printed 1.00x. Script on 6 fresh maps: bought buildings with a bank loan, removed half the tenants, refinanced with Cordage.
- Seeds: town/51212/71212: 41 of 41 closed under 1.00x; town/51213/71213: 27 of 27; town/51214/71214: 23 of 24; town/51215/71215: 32 of 34; town/51216/71216: 14 of 15; city/51217/71217: 61 of 61; town/51219/71219: page, 43 State St closed at 0.97x; player save oct04: repeated exactly, $149K received
- Code, on purpose or not: Lending on the plan is meant: engine-rs/src/month/quote.rs:465-485 explains it, and engine-rs/src/month/playerquote.rs (size_rest_full, by_dscr) skips the coverage test for this lender. The page still prints 'DSCR at closing min 1.00x' (src/ui/panels/file/Debt.tsx:346).
- Fix: For a bridge loan, replace the 'DSCR at closing' row in src/ui/panels/file/Debt.tsx:346 and src/ui/panels/RefiDesk.tsx:306 with one saying it is sized on rent once let, and warn beside the button when the new loan starts below its own covenant. To close the gap, hold back the cash paid out until the space is let.
- Evidence: [picture](shots/loan-swap.webp)

## LOWDEBT-b
**In Great Cities some listed companies end up with a few lots and most of their worth in cash**
- Type unrealistic. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: rival watcher (p21-6)
- What happens: Exchange Place Properties, the former number one, owned 7 lots with $264.91M of cash, NOI of minus $11.01M, 3% debt against a 39% target, 1 acquisitions person, and $853K paid out in 25 years. Its own cash was a quarter of net worth; other listed firms were worse. Five of the seven Great City saves from 2006 or later had 2 to 7 listed firms that were over half cash, for example Pemberly Realty Trust with 8 properties and $129.8M. Correction: most of those had paid out millions, so "pays nothing" fits only this firm. In towns it was 3 firms in all. Big firms sitting on cash is already known; the new part is that they stop owning buildings.
- Should happen: A landlord company buys buildings with its cash, or pays it out. It does not raise more shares to sit on lots.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, 2007 to 2024. City, Competitors, Exchange Place Properties
- Steps: Load dec2024 save, open Exchange Place Properties, Mandate and finances.
- How it was checked: Looked at Exchange Place Properties in Dec 2024 and counted listed firms with more than half their net worth in cash in 22 player saves.
- Seeds: Great City saves p02 4 of 11, p05 3 of 14, p07 2 of 13, p09 7 of 14, p19 7 of 22, p21 1 of 15 listed firms over half cash; town saves p08, p20, p24: 1 each; other town and hamlet saves: 0
- Code, on purpose or not: Nothing found that intends it. Buying staff are set from planned closes in engine-rs/src/month/team.rs:46-100, so a firm that stops buying keeps one person.
- Fix: In team_of (engine-rs/src/month/team.rs) size buying staff to idle cash for listed firms, and in payout.rs pay out cash above about two years of bills.
- Evidence: [picture](shots/lowdebt-b.webp)

## NO-SUBFAIL-NEWS
**A subcontractor failure is listed for one month only and usually does not stop the clock**
- Type missing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: developer (p05-2)
- What happens: 'Not announced' is wrong: 9 of 9 setbacks had a clear Open items row in the month they happened. What is true: the row is gone the next month, 0 of 9 stopped the clock, and a player who pressed Next decision is never told. It stops only when the overrun is more than 5% of cash. The higher cost and later opening then have to be found on the site page.
- Should happen: The biggest setback of the game should be a card, with a choice if possible.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 533 Highland Ave, Oct 2011; 1149 School St, Nov 2013
- Steps: Load 2012-01-tight, open Portfolio, then 533 Highland Ave, and read Delays and change orders. Compare with Open items.
- How it was checked: Page: Town 50512/70512, Apr 2002. Advance one month: Open items read '50 Milk St: subcontractor failed, $347K to replace it, $72K over the contingency and yours to pay. Opens 3 months later, Sep 2003'. Reloaded and pressed Next decision instead: it ran 12 months to Apr 2003 and stopped for a finished building, with no word of the failure. Harness: 9 setbacks in 2 towns.
- Seeds: town 50512/70512: 3 setbacks, all listed one month, 0 stops; town 50513/70513: 6 setbacks, all listed one month, 0 stops; hamlet 50511/70511: none happened
- Code, on purpose or not: The threshold is deliberate: attention.rs 509-518 makes it soft unless the overrun is over 5% of cash. Losing the row after one month is not discussed anywhere.
- Fix: In engine-rs/src/attention.rs (509-518) stop the clock whenever the contingency is overrun or the opening moves by 3 months or more, and keep the row for a few months or until snoozed.
- Evidence: [picture](shots/no-subfail-news.webp)

## RECORD-SITE
**A building site held 2 years is scored as a big loss because the money spent building is left out**
- Type bug. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: words and layout (p23-4)
- What happens: Page, Jan 2002, 90 State St: Score history says '0.51x if sold today, counts while under 0.90x', -2.0 points, while the Portfolio page says 0.99x for the same site on the same day. By its own rule it should not count. Across six maps the score read 0.01x to 0.51x while the Portfolio figure was 0.76x to 0.99x, costing 2 to 11 points, and one town firm fell to Questioned. It only starts 2 years after buying the lot, and corrects itself at the first quarter after opening.
- Should happen: Reputation should use the same value as the Portfolio page, or not score a project until it opens.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Capital, Investors, Score history. 248 Concord Ave, Jan 2002 to Feb 2003.
- Steps: Load 06-jan2002. Capital, Investors, scroll to Score history. Then Portfolio, Returns to date, 248 Concord Ave.
- How it was checked: Fresh games: bought a lot, started a building later and read the score each quarter past the second year. Compared the score's multiple with the Portfolio page's, on six maps. Loaded 50602 on the page.
- Seeds: hamlet/50601/70601: 0.12 to 0.17x vs 0.76 to 0.83x, -2.2 to -2.7 points; hamlet/50602/70602: 0.37 to 0.51x vs 0.96 to 0.99x, -2.0 to -6.4; hamlet/50603/70603: 0.03 to 0.06x vs 0.92 to 0.95x, -2.9 to -4.1; hamlet/50604/70604: 0.08 to 0.12x vs 0.87 to 0.95x, -2.1 to -2.9; town/50608/70608: 0.01 to 0.02x vs 0.97 to 0.98x, -3.1 to -4.4; town/50609/70609: 0.02 to 0.04x vs 0.90 to 0.94x, -3.9 to -11.2, fell to Questioned
- Code, on purpose or not: engine-rs/src/month/reputation.rs returns_to_date counts the money spent on the job as equity in but not in today's value; src/ui/deedMarks.ts:135 returnsSoFar adds it (moneyInJob). Nothing found saying it is meant.
- Fix: In engine-rs/src/month/reputation.rs returns_to_date, add the money spent on the running job to equity_now, as returnsSoFar in src/ui/deedMarks.ts does.
- Evidence: [picture](shots/record-site.webp)

## RENEW-CASH
**The cash a loan renewal is said to need can jump tenfold as it nears, with no range or warning**
- Type confusing. Hurt 3, often 3, job medium, checker's confidence medium.
- Hit by: forecasts (p18-10)
- What happens: The figure assumes today's rents and rates and the page says so, once, above the table. Between 36 months and 1 month out, some loans barely moved ($63K throughout, $74K to $16K) and others jumped: $82K to $872K on $1.94M owed, $35K to $474K on $821K, $45K to $182K on $1.02M, $41K to $202K on $933K. It also swings the other way ($671K at 30 months, $4K at 6). It is known before the last month in most cases, but one exact figure gives no hint of the spread.
- Should happen: Some movement is fair, but the player needs a range to set money aside. One firm figure that swings from $15K to $392K cannot be planned on.
- First seen: forecasts, Stanwich, Town, map seed 42018, market seed 72018. Capital, Debt, Next 3 years, and Open items, 2000 to 2010
- Steps: Load saves/sep2008.bwsave.json, Capital, Debt, read 303 Granby St 'You pay $15K'. Press Next decision to Jan 2010 and compare the short figures.
- How it was checked: p18 saves: 303 Granby, due Jan 2010, 'You pay' $15K in Sep 2008, Nov 2008 and May 2009 (8 months out). The later jump to $109K and $392K short and the real cost of about $245K are the player's figures. Script: 4 or 3 debt fund loans in each of 5 hamlets, reading 'You pay' at 36, 24, 12, 6, 3 and 1 months before maturity. I did not compare the last forecast with the actual closing.
- Seeds: hamlet/50101/70101: 350 Liberty $63K, $247K, $325K, $490K, then $34K; hamlet/50102/70102: 198 Union $82K at 36 and 24 months, $872K at 1; hamlet/50103/70103: 63 The Parade $35K to $474K; all 4 loans rose at least threefold; hamlet/50104/70104: 204 State $81K, $668K, then $4K; hamlet/50105/70105: 1 Bell Alley $55K, $362K, then $24K
- Code, on purpose or not: The page says 'At today's rents and rates' above Next 3 years on Capital. Nothing found about showing a range.
- Fix: In the 'Loan due' table on src/ui/panels/DebtPage.tsx, add what you pay if the value falls 15%, computed beside shortOf in src/ui/debtAhead.ts.
- Evidence: [picture](shots/renew-cash.webp), [save](saves/renew-cash.bwsave.json.gz)

## RIVAL-NEWS-b
**A firm in trouble offers you a building, but Open items calls it only 'A broker's first look'**
- Type confusing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: raider (p09-9)
- What happens: Open items said only 'A broker's first look at 137 Cooper Ln ends next month': no seller, no price, no reason. In the same month Market, Brokers said 'Off market offers, 0. None this month.' All 26 such offers in 6 seeds had the same wording. Correction: open the building and it does say 'Motivated seller', 'Seller: Ingersoll Investors' and 'exclusive 2 mo'. So the facts are there, but one click away behind a line that gives no reason to click.
- Should happen: A rival calling you because it needs cash is the best hook in the game for this kind of player. It should say so.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Jul 2005. Open items, and Market, Brokers
- Steps: Load saves/jan05.bwsave.json, advance to Jul 2005, read Open items, then Market, Brokers, then Engstrom Development Group, Recent activity.
- How it was checked: Page: Hamlet 50522/70522, Sep to Oct 2005. Ingersoll Investors, under pressure, offered me 137 Cooper Ln. I read Open items, then Market, Brokers, then the building page. Harness: 6 seeds, 15 years.
- Seeds: hamlet 50522/70522: 3 offers, 3 say 'A broker'; town 50512/70512: 13 offers, 13 say 'A broker'; town 50517/70517: 10 offers, 10 say 'A broker'; hamlet 50521, 50516 and 50511: no offers
- Code, on purpose or not: Looks like an oversight. The engine writes a full line, 'Off-market offer, firm, price, percent under appraisal, distressed seller' (maturities.rs about 115-131), but attention.rs (about 318) uses the broker's name or 'A broker' and never the firm in quietFrom.
- Fix: In engine-rs/src/attention.rs (first look item, about 318), when the listing has quietFrom, write 'Ingersoll Investors, under pressure, offers you 137 Cooper Ln for $X until Nov 2005'. List it under Off market offers on Market, Brokers too.
- Evidence: [picture](shots/rival-news-b.webp)

## SITE-AS-LAND
**A half built building counts as bare land in a takeover but at cost on the balance sheet**
- Type bug. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: raider (p09-4)
- What happens: Lowenthal Construction, Jan 2005: balance sheet net worth $1.56M, and further down the same page net worth minus $956K. Its site at 443 North Mill St was about 63% through its schedule, with a $3.45M budget and $1.50M borrowed, and was valued as land at $609K. The firm was in default, yet its history that month reads "A new high: worth $1.56M". The card only says the balance sheet uses averages, so the two differ. Engstrom was the same, plus $724K against minus $1.02M. It turned up in 6 of 8 seeds, 32 cases.
- Should happen: A shop that is 89% built is worth more than its lot. One page should give one net worth, and a firm eight months in default should not celebrate a new high.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Jan 2005 and Sep 2005. City, Competitors, Lowenthal Construction and Engstrom Development Group
- Steps: Load saves/jan05.bwsave.json. Open Lowenthal Construction, then Mandate and finances, then Take private, and compare the two net worth figures. Load saves/sep05.bwsave.json and open Engstrom Development Group.
- How it was checked: Recomputed Lowenthal and Engstrom in p09's jan05 save, looked at that page, and searched 8 seeds for firms with positive net worth on one sum and negative on the other.
- Seeds: town/51001/71001: 0; town/51002/71002: 7 cases; city/51003/71003: 6; town/51004/71004: 5; hamlet/51005/71005: 2; town/51006/71006: 11; hamlet/51007/71007: 0; town/51008/71008: 1
- Code, on purpose or not: The card note covers averages only, not building work. engine-rs/src/month/takeprivate.rs (conveyed_deed) values the lot as land. The January milestone in engine-rs/src/month/firmend.rs does not check for default.
- Fix: In take_private_quote value a running job at land plus work done, as the balance sheet does, and skip the "A new high" line in firmend.rs while the firm is in default.
- Evidence: [picture](shots/site-as-land.webp)

## STANDING
**Standing order to replace parts stops at one dear part and never does the cheap ones behind it**
- Type bug. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: lazy player (p10-1)
- What happens: As reported. The engine takes the single part longest past due and, if it is over the limit, does nothing for that building, every month. Each building where a dear part comes first is frozen. The Open items notice leaves out parts under the limit because it assumes the order will do them, so the stuck cheap parts are not even counted there. The order's row says only 'None'.
- Should happen: A part under the limit should be replaced when due even if another part in the building is over the limit. The order's row should say what it skipped and why.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Mar 2010 to Oct 2024, 539 Park Ave, 234 Church St, 52 Vesey St; Portfolio, Standing orders
- Steps: Load oct2024. Open 539 Park Ave, Score, Capital replacements: roof due now at $38K. Open Portfolio, Standing orders: the order is on at $100K. Advance a few months: no roof is done. Set the cost to Any cost and advance: the lobby goes first, then systems, then the roof.
- How it was checked: Loaded oct2024: order On, up to $100K, last 12 months 'None', last part replaced Jan 2016, $6.67M cash, while 539 Park Ave has a roof due now at $38K with 'Gain after cost $36K' beside systems at $242K and a lobby at $154K. Then a script held 8 bought buildings under an order limited to $60K for 2 or 3 years in fresh games and listed parts under the limit still due.
- Seeds: hamlet/50701/70701, limit $60K, 3 yr: 4 of 8 buildings stuck, e.g. 134 The Boulevard roof $32K; town/50701/70701, 2 yr: 2 of 8 stuck, e.g. 113 Falworth Ave roof $17K; town/50708/70708, 3 yr: 1 of 8 stuck, 1446 Union St roof $52K; town/50702, 50703, 50704, 50706, 50707, 50709: none stuck at the end; town/50705/70705: 1 cheap part due but not blocked
- Code, on purpose or not: engine-rs/src/month/devmonth.rs:648-664: picks 'best' by oldest due date, then 'if !own && !replaces(s, cost) { continue; }'. parts_past_due (devmonth.rs:622) hides parts under the limit. The page says 'one a building at a time' but nothing about a dear part blocking the rest.
- Fix: In devmonth.rs tick_auto_replace, skip a part whose part_cost is over the limit inside the loop that picks 'best', so the oldest part within the limit is chosen. Say on OrdersPage.tsx how many parts were skipped as over the limit.
- Evidence: [picture](shots/standing.webp)

## VALUE-LIST-a
**All buildings: Value is a guess shown as fact and jumps when you see the rent roll**
- Type confusing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: fixer (p06-8)
- What happens: Where the owner showed the rent roll, the value changed in the same month: 166 State St $5.04M to $7.28M (+44%), 302 State St $2.74M to $3.38M (+23%). The two owners who did not show it (185 Jarvis St, 156 Stone St) did not change. Occupancy, rent and NOI carry a ~ until then; Value and $/sf do not, though they rest on the same guess.
- Should happen: A guess should look like a guess. A buyer who picks from this list by price per foot is misled.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. Market, All buildings, Jul 2009. Also Jan 2000 and Jan 2009
- Steps: Open Market, All buildings, sort by occupancy, note Value for an empty building with ~0%, approach its owner, go back to the list.
- How it was checked: Town 51101/71101, Oct 2000: noted values in Market, All buildings, approached 4 owners, read the list again in the same month.
- Seeds: town/51101/71101: +44% and +23% on the 2 opened, 0 on the 2 not opened
- Code, on purpose or not: src/ui/panels/MarketPage.tsx:196-230 BuildingDatabase puts ~ on occupancy, rent and NOI, not on Value or $/sf. Hiding the roll is meant; the missing mark is not explained.
- Fix: src/ui/panels/MarketPage.tsx BuildingDatabase: put ~ on Value and $/sf wherever NOI has one
- Evidence: [picture](shots/value-list-a.webp)

## WATCHLIST-b
**A firm can read Healthy within months of a default while it has almost no cash**
- Type confusing. Hurt 3, often 3, job small, checker's confidence high.
- Hit by: raider (p09-8)
- What happens: The word looks only at whether payments are late this month, at debt against the limit, and at leasing. Cash and failed loan tests are ignored. Firms read Healthy within 6 months of default 99 times across 8 seeds, for example Pendleton Building Co. with $3K of cash and Engstrom with $6K.
- Should happen: The Situation word is what a raider looks for first. It should reflect cash and debt service, not only whether payments are late this month.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Apr 2003. City, Competitors, Szabo Development Group, Take private
- Steps: Load saves/apr03.bwsave.json. Open Szabo Development Group, Mandate and finances, then Take private, and compare Situation with Cash and Cash flow after debt service.
- How it was checked: Read the rule for the Situation word and counted firms that read Healthy within 6 months of being in default in 8 seeds.
- Seeds: town/51001/71001: 1; town/51002/71002: 24; city/51003/71003: 8; town/51004/71004: 43; hamlet/51005/71005: 7; town/51006/71006: 11; hamlet/51007/71007: 1; town/51008/71008: 4
- Code, on purpose or not: engine-rs/src/month/takeprivate.rs:33-50, situation_of: in default only if payments are late, under pressure only above 92% of the debt limit or 8 points under market leasing.
- Fix: In situation_of return Under pressure when cash is under 3 months of the yearly shortfall, or a loan test failed in the last 6 months and cash is low.
- Evidence: no picture, figures above

## WORKS-HIDDEN-b
**The conversion study is blank while the building has a loan or is over 20% let**
- Type missing. Hurt 3, often 3, job medium, checker's confidence high.
- Hit by: fixer (p06-6)
- What happens: As reported. The player must repay the loan and buy out leases before seeing one conversion figure, while the tear-down option on the same page is priced with those very costs in it.
- Should happen: The study should always show, with the loan payoff and buyouts as cost lines and only the final button shut, just as the rebuild table does.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. 3 Church St, Jan 2007 and Aug 2013; 277 Falby Ave, Jan 2005; 311 Harbour Ave, Jan 2000
- Steps: Own any warehouse with a loan or more than 20% let, open it, press Convert, choose Apartments.
- How it was checked: Fresh Town, map 50701, market 70701, 37 Front St (loan of $224K, 75.8% let). Pressed Convert, Apartments. Page: 'Pay off the loan on this building first.' and 'Empty the building first. It is 75.8% leased, max 20% to convert.' No budget, rent or profit for the conversion. Under it the new building table is full, with lease buyouts $86K and the loan payoff $231K as cost lines.
- Seeds: town/50701/70701: 37 Front St, blank; layout claim, no more seeds needed
- Code, on purpose or not: src/ui/panels/file/Build.tsx:2103-2106: the plan is asked for only when the building is eligible. The comment at engine-rs/src/actions/dev.rs:515 says both bars are listed whole 'so nobody pays off a loan to find the next bar', but that is about bars, not the study.
- Fix: In Build.tsx ConvertBench ask for the plan when the only bars are 'loan', 'let', 'facility' or 'sale', add loan payoff and lease buyouts to the cost as the new building table does, and keep the button shut. planAdaptiveReuse in dev.rs may need to accept those bars.
- Evidence: [picture](shots/works-hidden-b.webp)

## PARKING
**Some lots are priced as if their car park earned nothing, so a $5K lot can take about $53K a year**
- Type exploit. Hurt 4, often 2, job medium, checker's confidence high.
- Hit by: developer, bad player (p05-6, p11-4)
- What happens: A lot marked ready to build is priced on what a builder would pay and its car park is dropped, even when the car park alone is worth far more. This is separate from the known low opening prices. In fresh games 0 to 21 lots a map are priced under a third of their car park's worth at the start, and almost none two years later. Few are for sale at once: one each on two of three city maps, the best asking $5K for a lot taking about $53K a year before tax. In the fresh towns and hamlets none was for sale at under half. Most lots earn nothing from parking. The buying page never shows parking income.
- Should happen: Parking should earn a few percent of the land's worth, and paving should cost something.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. Jan 2000, Merchants Row and Mill St
- Steps: New game with these seeds, buy the cheapest vacant lots in Jan 2000, open the lot and read NOI.
- How it was checked: Loaded p05's 2000-01-parking and read the price of 765 North Exchange Pl: cost $18K, net parking $99K a year, car park worth $148 a sf of lot, yet the land is read at about $2 a sf. Read why. Then counted such lots in fresh hamlets, towns and cities, and opened lots for sale on the page to see whether parking income is shown.
- Seeds: city/50804/70804: 37 lots earn, 21 priced under a third of the car park's worth; 394 Franklin Ave asks $5K, about $53K a year; city/50803/70803: 35 earn, 2 under a third; 390 State St asks $51K, about $11K a year; city/50802/70802: 23 earn, none under a third; town/50801/70801: 28 earn, 4 under a third; town/50804/70804: 13 earn, 3; towns 50803, 50805, 50806: none; hamlet/50803/70803: 21 earn, 8 under a third; hamlet/50801: 1 of 8; hamlet/50802: 0 of 7
- Code, on purpose or not: Not on purpose: engine-rs/src/land/mod.rs land_read_whole sets 'holder = if ripe { 0.0 }' and 'income = if ripe { max(builder, opt_psf) }', which leaves out interim_psf. LAND_VALUE_FINDINGS.md:48 lists car parks being 100% full or empty as a known fault, not this.
- Fix: In land_read_whole (engine-rs/src/land/mod.rs) never let income fall below interim_psf, ripe or not. Also print 'Parking income' in the lot table of src/ui/panels/file/Buy.tsx.
- Evidence: [picture](shots/parking.webp)

## PRESELECT-b
**Closing with the credit line can leave it over its limit, and the page does not warn first**
- Type missing. Hurt 4, often 2, job medium, checker's confidence high.
- Hit by: newcomer, boredom (p01-6, p24-5)
- What happens: The new mortgage cuts the line's limit in the same step that draws it. In 7 towns 8 of 89 purchases that drew on the line ended over the new limit, by $41K to $1.48M. Uncommon, but the page never shows the limit after closing.
- Should happen: The closing page should show the limit after closing and take the line's interest off the cash flow.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Jan 2006, 356 Federal St
- Steps: Load jan2006_line, close with the line paying the equity, then read Cash and the line on Capital.
- How it was checked: p24 May 2007 save: agreed 393 Washington at $9.47M with Meridian. The page says only 'Cash $1.95M, credit line $1.13M at 8.08%'. After Close: cash $0, '$1.13M drawn, $1.06M over limit'. Script closed purchases that drew on the line in 7 towns.
- Seeds: town/50101/70101: 3 of 19, worst $751K over; town/50102/70102: 0 of 15; town/50103/70103: no purchases drew on the line; town/50104/70104: 3 of 24, worst $771K; town/50105/70105: 1 of 7, $387K; town/50106/70106: 2 of 10, worst $1.48M; town/50107/70107: 1 of 14, $41K
- Code, on purpose or not: nothing found that tells the player. The limit rule is engine-rs/src/month/credit.rs:255 line_sizing; the hint is src/ui/panels/shared.tsx:383 LocSplitHint.
- Fix: In src/ui/panels/shared.tsx LocSplitHint, add the limit after closing in red when the draw exceeds it, taken from the engine's line_sizing with the new loan included.
- Evidence: [picture](shots/preselect-b.webp)

## APPRAISAL-GAP-b
**A firm's 'Net to its owners, sold individually' counts appraisals, not what bidders would pay**
- Type confusing. Hurt 4, often 2, job medium, checker's confidence medium.
- Hit by: raider (p09-3)
- What happens: The figure is each building's appraisal less a normal selling cost, less debt, plus cash. The broker's best bids for the same buildings added up to a typical 80, 80, 82 and 75% of the appraisals, and to under 90% for 95 of 124 firms. Example, Garrison Mutual Life in 50952: appraised $14.47M, best bids $9.62M, page's net $12.14M. The worst cases, with bids near $0, are partly the BESTBID fault, so trust the typical figure and not the extremes.
- Should happen: 'Net to its owners, sold individually' should be near what the parts would fetch. That line is what a raider decides on.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Apr 2000 to Oct 2005. City, Competitors, firm page, Take private, table of buildings
- Steps: Load saves/mar00.bwsave.json and advance one month, or start with these seeds. Buy Devereaux Investors, list 993 Post Office Sq and read the bids in May and June 2000.
- How it was checked: Read how the take-private figure is made, then by script on 4 fresh hamlets (months 4, 40 and 90 where reached) added up the broker's best bid for every building of 124 firms and compared it with their appraisals. I did not carry a takeover through on the page.
- Seeds: hamlet/50951/70951: 34 firms, typical 80%, 26 under 90%; hamlet/50952/70952: 17 firms, 80%, 12 under 90%; hamlet/50953/70953: 40 firms, 82%, 29 under 90%; hamlet/50954/70954: 33 firms, 75%, 28 under 90%
- Code, on purpose or not: engine-rs/src/month/takeprivate.rs:135 adds the appraisal less street_sale_cost. Nothing says it is meant to ignore bids.
- Fix: In take_private_quote (engine-rs/src/month/takeprivate.rs:135) build 'apart' from the broker's best bid per building once BESTBID is fixed, or show that bid beside Value in TakePrivateDesk.tsx.
- Evidence: no picture, figures above

## COUNTER-GONE
**Countering a second bidder can make the first one's awaited answer vanish without any result**
- Type bug. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: leasing (p22-8)
- What happens: Countering one bidder shortens the deadline of the other bidders for that space to next month, even one whose reply to your counter is due later. Hawthorn's card then read 'Answer by Feb 2003' beside 'Reply in Mar 2003'. In March it was gone: the month's message names Sundstrom and Saltmarsh as lapsed but not Hawthorn. Letters are dropped for age before due answers are given. The same silent loss turned up 5 times in my script games.
- Should happen: The player should be told that Hawthorn walked or took other space.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 94 Market St, Feb to Mar 2003
- Steps: Load feb2003b.bwsave.json (Hawthorn already countered), advance one month, look at Leasing, LOIs and at Deals, Counter results.
- How it was checked: Loaded the player's save and advanced: with no other action Hawthorn answered and was listed, so the claim as written did not repeat. Then countered Saltmarsh for the same space first, as the player's diary shows, and advanced. Searched 84-month script games for answers that never came.
- Seeds: player's save, plain advance: answer arrived; player's save, second bidder countered: Hawthorn vanished with no news; town/50423/70423: 3 silent cases; town/50435/70435: 1 silent case; hamlet/50426/70426: 1 silent case
- Code, on purpose or not: Shortening rivals' deadlines is on purpose (engine-rs/src/month/respond.rs ~210), but it makes no exception for a bidder already considering your counter; engine-rs/src/month/leasingmonth.rs ~246-262 drops old letters first
- Fix: In tick_leasing (engine-rs/src/month/leasingmonth.rs ~246), give due answers before dropping expired letters, and in engine-rs/src/month/respond.rs ~210 do not shorten a letter already awaiting an answer
- Evidence: [picture](shots/counter-gone.webp), [save](saves/counter-gone.bwsave.json.gz)

## CREDIT-A-a
**A shop with no cash, big losses and negative net worth is still rated credit A on the buy page**
- Type bug. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: real estate pro (p02-3)
- What happens: True, and the rule itself would call Gaslight a C. In buildings the player does not own, the letter is set at signing and renewal and then left alone for years. In the player's own buildings it is reset each lease anniversary. In 5 fresh towns 17 of 161 A tenants (11%) would be C today on the game's rule, and 6 (4%) had under a month of cash and were losing money. So a clear case like Gaslight is rare, but a stale letter is not. A buyer who relies on the letter can overpay.
- Should happen: A tenant that is out of cash and losing 15% of sales should be a C or worse, and the price should show that the rent may stop.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 1740 Church St, Dec 2013, Market, For sale
- Steps: Load gaslight2013, open 1740 Church St from Market, For sale, then click Gaslight Cleaners in the rent roll.
- How it was checked: Loaded gaslight2013 and opened Gaslight Cleaners: credit A, EBITDA -$548K, cash -$15K, net worth -$84K, rent $101.15 against $32.98 market. By script I regraded every tenant in 5 fresh towns after 5 years on the game's own credit rule.
- Seeds: town/50341/70341: 4 of 29 A tenants should be C; town/50342/70342: 7 of 33; town/50343/70343: 1 of 38; town/50344/70344: 1 of 31; town/50345/70345: 4 of 30; gaslight2013 save: 11 of 282
- Code, on purpose or not: engine-rs/src/month/streetmonth.rs:986-995 resets it only on renewal; leasingmonth.rs about 630-638 does it yearly for the player; the rule is fin_grade in leasereads.rs:147. Nothing found that says the difference is meant.
- Fix: In engine-rs/src/month/streetmonth.rs reset each tenant's credit with fin_grade on its lease anniversary, as leasingmonth.rs already does for the player's tenants.
- Evidence: [picture](shots/credit-a-a.webp)

## CURE-a
**'Cure $138K' on a matured loan does not end the default, and the Cure button keeps the old price**
- Type confusing. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: breaker (p16-6)
- What happens: The $138K cures the covenant breach only, not the unpaid balloon, and the form uses the same word for both. It did end the cash sweep. After the payment the cure amount stays at $1.81M though $1.66M is owed. By the code, pressing Cure recalculates first, so the player would not be overcharged, but the button stays off until cash covers the old figure.
- Should happen: While the balance itself is due, the box should say that a paydown fixes only the loan test, not the default. The cure amount should fall as soon as I pay.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. 179 Pearl St, Aug 2003
- Steps: Load saves/m43. Open 179 Pearl St, Debt, Pay down, press 'Pay down, $140K', then look at the Loan default box.
- How it was checked: p16 m43 save, Aug 2003, 179 Pearl St: matured Jan 2003, in default, cure amount $1.81M. Pay down says '$138K to cure' and 'Cures the breach'. Paid $140K: balance $1.66M, LTV 92%, but still 'Loan default' and still 'Cure amount $1.81M' (stored 1,812,775), cash $130K.
- Seeds: player save p16 m43: seen; not repeated in a fresh game
- Code, on purpose or not: nothing found. src/ui/panels/file/Debt.tsx:583 and :238 print the words; engine-rs/src/month/playerworkout.rs:474-484 refreshes the amount only when Cure is pressed.
- Fix: Call refresh_cure_amount after a paydown in the engine. In src/ui/panels/file/Debt.tsx, say 'Ends the cash sweep. The loan stays past due' when the loan has matured.
- Evidence: [picture](shots/cure-a.webp)

## DOUBLECLICK
**A double click on Borrow can take a second loan at another bank, with full recourse**
- Type bug. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: breaker (p16-3)
- What happens: True where a second lender will refinance at once. After the loan closes, the form stays open, goes back to the cheapest lender and puts a live Refinance button in the same place, with no confirmation. It can happen when you did not take the cheapest lender: in 58 of 242 script cases a second click would have closed another loan. Where only one lender quotes, the button is off and nothing happens. A first loan on a debt-free building is wrongly called 'Refinanced'.
- Should happen: One press, one loan. Selling a building asks for confirmation; borrowing does not.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. 251 Lexington Ave, Aug 2000
- Steps: Load saves/m7_fairley_card. Open 251 Lexington Ave, Debt, Borrow, choose Cordage, Max, then double click 'Borrow, net $642K'.
- How it was checked: Loaded m7_fairley_card, 251 Lexington Ave, Debt, Borrow, Cordage, Max, and gave 'Borrow, net $642K' one real double click. Two messages: 'Refinanced at 7.68%. You received $642K' and 'Refinanced at 6.13%. You received $137K'. The loan is now First Harbor, $831,417, full recourse, and net worth went to $4.60M. Fresh town 51219 (43 State St, no debt): two double clicks did no harm, since only one lender quoted and the button came back off, but the first loan was also announced as 'Refinanced'. Script on 3 fresh towns: took each loan other than the cheapest, then checked whether the button that replaces it would close another loan paying cash.
- Seeds: player save m7_fairley_card (hamlet/42016/72016): repeated exactly, $831K at First Harbor; town/51219/71219: page, two double clicks, no harm, one lender only; town/51212/71212: 26 of 107 loans open to a second click; town/51213/71213: 24 of 73; town/51214/71214: 8 of 62
- Code, on purpose or not: nothing found
- Fix: Close the loan section when refi succeeds (RefiLever in src/ui/panels/file/Debt.tsx), or keep its button off until the player picks a lender again. In refi in src/state/store.ts say 'Borrowed' when the building had no loan before.
- Evidence: [picture](shots/doubleclick.webp), [save](saves/doubleclick.bwsave.json.gz)

## FACILITY
**Banks that decline you on your credit record still lend on the same buildings as a portfolio facility**
- Type exploit. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: heavy borrower (p04-1)
- What happens: With 3 hand-backs on record, single loans came from Cordage only (2 of 5 markets) or from nobody (3 of 5), while 9 or 10 facility loans from the ordinary banks and insurers stayed open and one was signed every time, from $0.87M to $13.0M. The facility does charge for the record (about 1 point more, and a smaller share of value), but the refusal never reaches it. It should refuse the same lenders the page says are closed.
- Should happen: The facility should apply the same credit record check as a single loan. With an impaired record only the bridge lender should quote.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Jan 2013, Capital, Debt, Portfolio facility
- Steps: Load jan2013b. Capital, Debt, Credit record: read the line. Open 95 School St, Manage debt, Refinance, Show 14 declined. Then Capital, Debt, Choose buildings: nine loan offers from the same banks. Pick Meridian, Borrow.
- How it was checked: Fresh Town, map 50201, market 70202. A script on the same engine bought buildings, ran the firm out of money so loans really defaulted, and gave back 3 deeds. I then loaded that game on the real page (Jun 2000). Capital, Credit record said 'Permanent loans closed to you. Bridge, mezzanine and land loans remain open.' 271 Cathedral Ave, Borrow, Show 14 declined: the banks said 'Declined on your credit record (impaired)' and only Cordage quoted. Then Portfolio facility with 4 buildings: Meridian offered $2.31M at 6.49%, 10 yr fixed, no recourse, and it closed ('Portfolio facility signed. You received $2.26M'). A script repeated the check on 5 markets with three hand-backs written into the record.
- Seeds: town/50201/70201: single loans none, 9 facility offers, signed First Harbor $1.34M; town/50201/70202: single Cordage only, 9 facility offers, signed Bowline $10.66M; also seen and signed on the page with real hand-backs; hamlet/50202/70203: single none, 10 facility offers, signed First Harbor $0.87M; hamlet/50202/70204: single none, 9 facility offers, signed First Harbor $0.96M; town/50203/70205: single Cordage only, 9 facility offers, signed Ashford $13.0M, no recourse
- Code, on purpose or not: Nothing says it is meant. playerquote.rs:101 product_open is the refusal; actions/quotes.rs:83 uses it for single loans; month/facility.rs facility_quotes checks only window_open, never product_open. The page's own line says permanent loans are closed.
- Fix: In engine-rs/src/month/facility.rs facility_quotes, set open = product_open(s, &pr) && window_open(s, &pr), and give the 'Declined on your credit record' words as the reason. Check the automatic renewal of an existing facility, which reads the same quotes.
- Evidence: [picture](shots/facility.webp), [save](saves/facility.bwsave.json.gz)

## LENDER-LOT
**A lender's lot is cut 1.5% a month with no floor, so it can ask far under its debt and its worth**
- Type exploit. Hurt 4, often 2, job medium, checker's confidence high.
- Hit by: developer (p05-5)
- What happens: True in the save: about 6% of its appraisal and 38% of the debt. The ask falls each month it goes unsold and is not raised when the land becomes worth much more. In fresh towns it happens on 1 to 13 lots in 12 years, and most of those are worth under $60K. A few matter: a lot appraised at $503K asked $1K, one at $383K asked $67K against $316K of debt, one at $2.29M asked $1.04M. A $100M gain is a freak case. Land values that swing many fold feed it.
- Should happen: A receiver should ask at least the debt when the lot is worth six times that, and rivals should bid.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 533 Highland Ave, 12,965 sf lot, Sep 2008
- Steps: Load 2008-09-highland and open the lot in the for sale list.
- How it was checked: Loaded p05's 2008-09-highland: 533 Highland Ave asks $6.68M, debt $17.46M, engine value $111.73M, on the market since Aug 2003, 61 months. Read how the ask moves. Followed every lender lot in five fresh towns for 12 years.
- Seeds: town/50801/70801: 13 lender lots, 9 under half of appraisal, 4 under the debt while worth more than it; town/50802/70802: 7 lots, 3 under half, 2 under the debt; town/50803/70803: 1 lot, asks $150K, debt $181K, appraised $207K; town/50804/70804: 3 lots, 1 under half: asks $1.04M, appraised $2.29M; town/50805/70805: 3 lots, 2 under half, 1 under the debt, all tiny
- Code, on purpose or not: engine-rs/src/month/listings.rs:394 cuts every unsold ask with cut_ask; line 396 withdraws a cheap listing only when the seller is not distressed. The lender's reserve is never more than the ask (engine-rs/src/month/holderbooks.rs:91). KNOWN.md covers sellers giving lots away, not a lender asking under its debt.
- Fix: In reprice_tape (engine-rs/src/month/listings.rs) re-mark a lender's lot once a year with reo_ask on today's value, and let no cut go below the smaller of the debt and today's value less selling costs.
- Evidence: [picture](shots/lender-lot.webp)

## NO-BTS-NEWS
**A build to suit tenant signs with a start deadline and no message, open item or stop**
- Type missing. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: developer (p05-3)
- What happens: Signing is a news line only. 11 of 12 signings never reached the screen, 1 showed for one month, none became an open item and none stopped the clock. There is no reminder of the deadline. In my runs no shell was started, and the tenants walked when the date passed, also without a message. The deadline can be read only at the lot itself.
- Should happen: A signed anchor tenant is news and has a deadline. It should be a card and a dated open item.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 887 Bay Ave, Sep 2005
- Steps: Load 2005-07, advance to Oct 2005, read the messages and Open items, then open the lot's Build desk.
- How it was checked: Page: Town 50513/70513, Feb to Mar 2000. Heron Exhaust Systems signed for 6,100 sf at 3 The Parade, with ground to be broken by Oct 2002. The screen showed Open items 0 and no message. Portfolio still said 'Build-to-suit talks'. Harness: 12 signings in 3 towns.
- Seeds: town 50513/70513: 4 signings, 0 stops; town 50517/70517: 3 signings, 0 stops; town 50518/70518: 5 signings, 0 stops; hamlet 50511, hamlet 50516, town 50512: no signings
- Code, on purpose or not: Nothing found that says it should be quiet.
- Fix: Add a dated item in engine-rs/src/attention.rs: 'Break ground at 3 The Parade by Oct 2002 or Heron Exhaust Systems leaves'. It should stop the clock on signing and again about 6 months before the date. Change the PortfolioPage.tsx label to 'Build-to-suit signed'.
- Evidence: [picture](shots/no-bts-news.webp)

## POOL-LOAN
**The lender table for one loan on many buildings hides how little some lenders will lend**
- Type confusing. Hurt 4, often 2, job small, checker's confidence high.
- Hit by: very rich player (p12-12)
- What happens: The table shows Max LTV, not the loan amount. In 6 towns 5 to 7 of 9 lenders quoting would lend under 60% of the LTV shown. In 5 of 6 the lowest rate lender showed 85% and lent 4% to 5%. The figures do appear after picking a lender, below the table: 'Max loan $7.69M, set by Lender's limit for one borrower' and 'Cash due' in red. The default pick is the one leaving most cash and says so. Borrow then acts at once if cash and line cover the cash due. The player's $54.44M loss is their report, not repeated by me.
- Should happen: The table should show the most each lender will lend, and a loan that costs you cash should ask first.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, Jan 2035, Portfolio > Select buildings > Borrow on them together
- Steps: Load late/town-71012-rich-y35.json, open Portfolio > Select buildings, choose the buildings with small Cordage loans, click Borrow on them together and look at Ashford's row. The result of the click is in p12-rich/saves/facility-misclick.bwsave.json.
- How it was checked: Loaded the Jan 2035 Town 41012/71012 save, Portfolio, Select buildings, all, Borrow on them together, removed the vacant lot: 145 buildings worth $473.72M. The table shows rate, points and Max LTV. Ashford shows 5.07% and 75%; picking it gives a maximum of $7.69M (2% LTV) and cash due $161.23M, with the button off. I did not press Borrow; I read in code that it has no question. Script priced a 10 building pool in 6 fresh towns.
- Seeds: town/50101/70101: 5 of 9 short; lowest rate shows 85%, lends 4%, you pay $24.54M; town/50102/70102: 5 of 9; 85%, lends 4%, you pay $13.69M; town/50103/70103: 5 of 9; 85%, lends 5%, you pay $9.15M; town/50104/70104: 5 of 9; 85%, lends 4%, you pay $24.22M; town/50105/70105: 7 of 9; 69%, lends 48%, you get $1.28M; town/50106/70106: 5 of 9; 85%, lends 5%, you pay $29.67M
- Code, on purpose or not: nothing found on leaving out the amount. src/ui/panels/DebtPage.tsx:108-134 PoolQuotes prints x.advance only; its Borrow button calls openFacility directly.
- Fix: In src/ui/panels/DebtPage.tsx PoolQuotes, add a 'Max loan' column (x.base) and cash to you or due (x.netToYou). Name the button 'Borrow $7.69M, pay $54.44M' when cash is due.
- Evidence: [picture](shots/pool-loan.webp)

## VALUE-MOVE-a
**A fully let building lost a third of its value in one January and the game says only "Market"**
- Type missing. Hurt 4, often 2, job medium, checker's confidence medium.
- Hit by: real estate pro (p02-12)
- What happens: Bought for $5.40M in Nov 2006. The January 2008 appraisal took it from $5.81M to $3.81M: market -$1.98M, leases +$24K, condition -$38K. It is 100% let with NOI down only from $447K to $435K. The new value is an 11.4% cap against a 6.71% market cap. Equity shows $0 and the multiple 0.14x. The player sees only "Market", and your own building's Facts has no table of how the appraisal was reached. Whether the drop is a fault in the value or a real move I could not settle.
- Should happen: If an appraisal moves by a third I need the same table a listing gets. It can fail a loan test.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 69 Franklin Ave, Jan 2008 and Jan 2009
- Steps: Load franklin2008, open 69 Franklin Ave, then Value, Facts and History.
- How it was checked: Loaded p02 franklin2008, 69 Franklin Ave. Read its pages, Books and the engine's own record of the change. A Node replay timed out, so I did not find the cause and have no fresh seed.
- Seeds: p02 franklin2008 save: -$1.98M marked "Market"
- Code, on purpose or not: Appraisals moving only in January is known. The table exists for buildings you do not own (PropertyOverview.tsx marketValueBridge). Nothing says why it is left out for yours.
- Fix: src/ui/panels/PropertyOverview.tsx: show the appraisal table on your own building's Facts too, and split "Market" into rent and cap rate
- Evidence: [picture](shots/value-move-a.webp)

## NEWSHOPS-b
**New tenants ask for a rent cut a month or two after signing, and the $8,000 fee usually beats the cut**
- Type unrealistic. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: careful landlord, bad player, boredom (p03-1, p11-7, p24-10)
- What happens: 48 of 145 requests (33%) came within 12 months of the lease start, many in months 1 to 4, and 6 came during free rent. The card asks $8,000 in legal cost to grant a cut worth $3,240 a year; the fee was more than a year of the cut in 112 of 145 cases (77%). Granting did not visibly help: 14 of 29 granted tenants were gone within 24 months against 14 of 33 declined, too few to prove it has no effect. The card says only 'Default risk stays' with no odds or months of cash, so there is nothing to weigh.
- Should happen: Some startups should fail, spread over years. A tenant should not ask for less rent on a lease it wrote a month ago and has not started paying. Relief should clearly improve the odds, and the card should give them.
- First seen: careful landlord, New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003. Town, map 41003, market 71003, 515 The Parade, Jul 2015 to Nov 2019
- Steps: Load jun2018, open Deals, press Grant relief $8,000 for Brickyard Tacos, advance to Dec 2018, open 515 The Parade, History. Then do it again and decline.
- How it was checked: Loaded feb2006: Mayhew Upholstery signed in Dec 2005 and asked in Jan 2006 to go from $16.24 to $14.62. I read its card. By script in 6 towns I logged 145 rent relief requests, granted some, declined others, and followed each tenant for 24 months.
- Seeds: 6 towns (70311 to 70316): 145 requests, 48 within a year of signing; town/70321: requests at months 1, 1, 2, 2, 3 after signing; town/70323: at 1, 1, 2, 3; town/70326: at 3, 4, 11, 26; city/70361: 10 of 15 within four months; city/70362: 12 of 21 within four months; city/70363: 8 of 10 within four months
- Code, on purpose or not: The one request per 48 months rule is meant (leasingmonth.rs about 555-625), but there is no least age. The fee is max($8,000, 1% of rent) in engine-rs/src/month/autolease.rs:362-436. src/ui/panels/DealsPage.tsx:762 holds the wording.
- Fix: In the relief block of engine-rs/src/month/leasingmonth.rs (about 555-625) allow no request in the first 12 months. In answer_ask (month/autolease.rs) scale the fee to the rent. Put the tenant's months of cash on the card in src/ui/panels/DealsPage.tsx.
- Evidence: [picture](shots/newshops-b.webp)

## RELIEF-FEE-a
**Granting rent relief costs at least $8,000 in legal fees, usually more than a year of the relief itself**
- Type unrealistic. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: bad player, leasing, boredom (p22-4, p11-7, p24-10)
- What happens: The legal fee is $8,000 or 1% of a year's rent, whichever is more. All 163 requests in my games were at the $8,000 floor. In 97 of 131 relief requests that was more than a full year of the rent cut asked for. Page: Abruzzo Shades and Blinds asks for $1,356 a year less, and granting it costs $8,000. The fee is plainly printed on the button. It seldom passed a year's whole rent.
- Should happen: The cost should fit the lease, so that helping a small tenant can sometimes be right.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 19 Cooperage Rd, Jun 2001, and about eleven later requests
- Steps: Own small sheds, wait for 'wants a rent cut', open Deals, Tenant requests.
- How it was checked: Loaded a save with two open requests and read the Deals page. By script listed every tenant request in 12 games of 84 months.
- Seeds: player's save sep2002: $1,356 a year against $8,000; 12 script games hamlet/town, maps 50422-50427 and 50432-50437: 97 of 131 relief requests; city/50481/70481: 3 of 4
- Code, on purpose or not: A flat minimum is written into the rule, engine-rs/src/autolease.rs:384 and :419, and shown on the button (src/ui/panels/DealsPage.tsx:536); nothing explains the size against small tenants
- Fix: Lower the floor for small leases in engine-rs/src/autolease.rs:384 and :419, for example to one month's rent with a low minimum, and match askLegal in src/ui/panels/DealsPage.tsx:536
- Evidence: [picture](shots/relief-fee-a.webp)

## FOUNDER
**After a change of boss the page names the new boss as founder; builders show absurd staff numbers**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: raider, rival watcher (p21-7, p09-10)
- What happens: Iverson Properties reads "Founded Before 2000, Kofi Ferreira" and lists him as founder, while its History says founded by Priya Iverson. The same page shows 554 acquisitions staff, 3,601 purchases a year and 901 deals at once, with office costs of $295K a year. Leaders had changed in 3 to 14 firms in each seed. Builders' top staff count was 1 to 149 in my seeds, so the hundreds are Great City cases but tens are common. The staff number is display only for builders: it is not paid for.
- Should happen: The founder stays the founder. Add a line "Run by Henrik Castillo since 2016".
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Dec 2024. City, Competitors, Lindqvist Development Group
- Steps: Load dec2024 save, open Lindqvist Development Group and compare Founded with History. Load jun2000 save and look at the same page.
- How it was checked: Opened Iverson Properties on a fresh Great City page in Jan 2002, counted changed leaders and builders' staff in 8 seeds and in player saves.
- Seeds: Great City/51011/71011: 554 staff, wrong founder; town/51001/71001: lead changed in 8 firms, top staff 19; town/51002/71002: 11, 149; city/51003/71003: 11, 59; town/51004/71004: 14, 30; hamlet/51005/71005: 7, 10; town/51006/71006: 8, 21; hamlet/51007/71007: 3, 1; town/51008/71008: 4, 50
- Code, on purpose or not: src/ui/panels/CompetitorCards.tsx uses the first person listed, though the engine stores the real founder for builders. engine-rs/src/month/team.rs ensure_teams skips builders, so their staff is recomputed each month from tiny lot prices.
- Fix: In CompetitorCards.tsx use the stored founder on the Founded line, and title a successor managing partner. Hide the acquisitions staff rows for builders, or cap them in team_of.
- Evidence: [picture](shots/founder.webp)

## OWNER-SAYS-a
**An owner says 'Call me in Feb 2001' but the page will not let you ask until Mar 2001 or much later**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: fixer, dealmaker (p08-6, p06-3)
- What happens: Every refusal shuts the button for 12 months, whatever date the owner gives. In three seeds 103 refusals gave a date, and 55 of those dates came before the button returned, often by months: 23 Cortland St said May 2001 and opened Mar 2002; 232 Cortland St said Feb 2005 and opened Jan 2006. Both dates stand side by side in one message.
- Should happen: The reason should match the facts beside it, and the owner's date and the date I may call again should be the same.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 232 Exchange Pl and 121 Federal St, Jun 2007
- Steps: Load jun07, Market, All buildings, Industrial, open 232 Exchange Pl, click Approach owner.
- How it was checked: Town 50901/70901, Mar 2000: approached 355 Exchange Pl and 7 Beaver St. Both said 'We only just bought it. Call me in Feb 2001', and the page said 'Ask again from Mar 2001' with the button off. Then script on 3 seeds at two dates each.
- Seeds: town/50901/70901: page, Feb 2001 against Mar 2001; hamlet/50907/70907: 11 of 17, later 6 of 13 dates before the button returns; hamlet/50908/70908: 11 of 19, 7 of 12; hamlet/50909/70909: 15 of 24, 6 of 18 (counts given as dates before the button returns, of dates given)
- Code, on purpose or not: engine-rs/src/actions/offmarket.rs always sets the wait to NO_M (12 months) and keeps the owner's own date apart. Buy.tsx:158 and :1050 and ParcelDesk.tsx:1084 print the 12-month one. Nothing says they should differ.
- Fix: In engine-rs/src/actions/offmarket.rs, when the owner names a date, set coldUntilM to that date and not month + 12.
- Evidence: [picture](shots/owner-says-a.webp)

## WORKS-LOSS-b
**Tax appeals are offered that cost more than they can save even if won**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: newcomer, first ten minutes (p01-10, p13-2)
- What happens: Of 170 January offers, 136 (80%) cost more than even a certain win would return before the next reassessment, and 154 (91%) cost more than odds times savings. The fee is never under $7,500 and the typical saving was $1,600 to $6,400 a year. The Books table shows neither the odds nor when the saving ends; the To do line gives odds as a reason but not the end date. My sum gives the owner the whole saving, so it is kind to the appeal where tenants repay the tax.
- Should happen: An action that cannot pay should not be put in front of the player.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Capital, Books, Property tax appeals, Apr 2014
- Steps: Portfolio, scroll to the appeals line, View appeals.
- How it was checked: Fresh Town, map 50701, market 70701, Jul 2002: Portfolio said 'Property tax appeals open on 2 buildings, saving up to $5,424/yr'. The Books table offered 37 Front St, saving $636 a year for $7,500. Assessments are set again every 5 years (Jan 2005), so a certain win returns about $1.5K at most. A script then held 16 buildings in each of 5 towns for 4 years and priced each offered appeal every January: saving a year times the years left after the decision.
- Seeds: town/50701/70701: 42 offers, 35 lose even if won, 39 lose on the odds; town/50702/70702: 32 offers, 26 and 32; town/50703/70703: 37 offers, 30 and 33; town/50704/70704: 33 offers, 19 and 24; town/50705/70705: 26 offers, 26 and 26
- Code, on purpose or not: engine-rs/src/actions/filings.rs:20-32 offers an appeal wherever the assessment is 5% over value, with fee = max(7500, 35% of a year's saving). engine-rs/src/month/tables.rs:396 REVAL_YEARS = 5. Nothing found on offering ones that cannot pay.
- Fix: In filings.rs tax_appeal_quote return None when odds x annual saving x years left after the decision, counting only tax the owner bears, is under the fee. Add odds and the end date of the saving to the table in BooksPage.tsx.
- Evidence: [picture](shots/works-loss-b.webp)

## ASK-TWICE
**The letter card's 'asking' rent is not the asking rent shown on the building page**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: leasing (p22-2)
- What happens: A discount is not taken off twice. The two screens start from different figures: the building page uses that building's own posted rent, the letter card a town figure, and each applies your setting once. At 183 Cortland St the page asks $24.24, while the card calls $17.60 '21% under asking', which means about $22.28, 8% lower. They differ even with no discount: by seed, the page's ask runs about 11% under to 10% over the card's for shops, and 6 to 20% over for industrial.
- Should happen: Card and building page should show the same asking rent, and an offer at the asking rent should read 0%.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 84 Church St, Mar 2000, and 158 Church St, Sep 2002
- Steps: Load sep2002.bwsave.json. Open the Abruzzo Shades and Blinds expansion LOI, Counter, click 'asking': $4.35. Then open 158 Church St, Occupancy, Asking rent: $4.88.
- How it was checked: Set 183 Cortland St to 30% over on the page and compared the building page with the renewal letter. By script compared the two figures in 12 games. Checked in code whether a discount is taken off twice.
- Seeds: town/50401/70401: $24.24 on the page, about $22.28 on the card; 12 script games, maps 50422-50427 and 50432-50437: gap present in each; city/50481/70481: shops 10%, industrial 6%
- Code, on purpose or not: nothing found. LoiNegotiate.tsx uses marketRentFor(..., 'face') for 'vs asking'; the building page uses currentAskPsfYr
- Fix: In LoiNegotiate.tsx (the 'vs asking' text and the asking mark) and the 'Rent vs asking' line, use currentAskPsfYr for the building and use
- Evidence: [picture](shots/ask-twice.webp)

## BANKFILTER
**The market filters 'With bank loan' and 'With any loan' always keep the same buildings**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: first ten minutes (p13-3)
- What happens: The two counts matched in every reading. 'With bank loan' includes buildings only the debt fund makes affordable: up to 6 of 10 kept in a hamlet and up to 9 in a town at $2.5M. Example: hamlet 50101, 158 Union St $4.19M needs $1.53M with the best bank loan, the firm has $1.00M, and the debt fund needs $809K.
- Should happen: It should keep only buildings where a bank loan leaves you enough cash to close.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Hamlet, map 42213, market 72213, Jan 2000. Great City, map 42313, market 72313, Jan 2000.
- Steps: Load t3_start, Market, More filters, With bank loan. Open 201 Kendrick St and read Financing.
- How it was checked: Fresh Town 50104/70104, Feb 2000, Market, More filters: 'With bank loan' 43 of 54, 'With any loan' 43 of 54, 'All cash' 30 of 54. Tooltip: 'Equity needed with the cheapest loan'. Script counted both filters in 6 hamlets at $1M and 5 towns at $2.5M and $20M, months 0 and 12.
- Seeds: town/50104/70104: 43 and 43 of 54 on the page; hamlet/50101/70101: 3 of 8 kept only by the debt fund; hamlet/50102/70102: 1 of 4; hamlet/50103/70103: 1 of 13; hamlet/50104/70104: 6 of 10; hamlet/50105/70105: 1 of 5; hamlet/50106/70106: 1 of 5
- Code, on purpose or not: src/ui/panels/MarketPage.tsx:982-1001 means them to differ (the second tooltip says 'Includes bridge loans'), but the bank filter falls back to the best loan of any kind.
- Fix: In src/ui/panels/MarketPage.tsx (982-1001), make 'With bank loan' use the least equity among loans that are not the bridge product, or drop one of the two buttons.
- Evidence: [picture](shots/bankfilter.webp)

## CASHBAR-c
**Top bar cash flow leaves out interest earned on cash, and its hover does not say so**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: first ten minutes (p13-6)
- What happens: Interest on cash is real income in Books but is not in the bar's cash flow. In the $2.5M game Books for the year to May 2000 show NOI +$21,254, interest earned +$19,176, G&A -$18,453 and loan interest and fees -$13,681: the firm takes in cash while the bar shows a red loss. It matters most to a new player who still holds most of the starting cash. The hover lists what is left out (TI, LC, upkeep, capex, tax) but not interest earned.
- Should happen: The bar should count interest earned, or say that it leaves it out.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Town, map 42013, market 72013, Jan 2000 to Jan 2001
- Steps: Load t1_closed, advance 3 months, compare the top bar with Capital, Books.
- How it was checked: Town 51101/71101, $20M: in Apr 2000 the bar read $438K/yr while Books showed $165K of interest earned in the first months. Town 51103/71103, $2.5M: bought one small warehouse; in May 2000 the bar read -$11K/yr in red.
- Seeds: town/51101/71101: bar $438K/yr, interest $165K left out; town/51103/71103: bar -$11K/yr, interest $19K left out; town/51103/71103 at start, nothing owned: -$54K/yr
- Code, on purpose or not: TopBar.tsx:544 hover: "NOI less debt service and G&A..., this month x 12. Before TI, LC, upkeep, capex and tax". Interest earned is not mentioned.
- Fix: engine-rs/src/month/summary.rs: add last month's interest earned to the bar's figure, or at least name it in the TopBar.tsx hover
- Evidence: [picture](shots/cashbar-c.webp)

## COUNTER-FINAL
**A modest counter on a renewal often returns a final offer at exactly the rent first offered**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: boredom (p24-7)
- What happens: Not always. Of 120 renewals countered at 8% more and answered at once, 59 were accepted, 42 came back final at exactly the first rent and 19 came back higher. So about a third get the same number, and nothing tells you the first offer was already the tenant's limit. In the seeds where I compared new tenants' finals, every one was higher. On the page a stronger counter did move Pennington Sensors from $8.47 to $9.13. The suggested counter being well above the market face rent is by design: it aims for market after free months and works.
- Should happen: A tenant who stays at the table should move part of the way at least sometimes, and the button the game suggests should be a sensible ask.
- First seen: boredom, Bramdale Haven, Town, map seed 42024, market seed 72024. 12 School St, 20 Liberty Ave, 8 School St, Jan 2003 to Dec 2004
- Steps: Load jan2003.bwsave.json, open the Fenwick Podiatry renewal, Counter, set about $13, Send counter. Results stay on Deals.
- How it was checked: Countered every letter at 8% more rent, nothing else changed, in 6 fresh games of 84 months. Also countered on the page.
- Seeds: hamlet/50432/70432: 11 of 13 finals unchanged; town/50433/70433: 5 of 6; hamlet/50434/70434: 4 of 7; town/50435/70435: 4 of 7; hamlet/50436/70436: 8 of 17; town/50437/70437: 10 of 11
- Code, on purpose or not: engine-rs/src/month/respond.rs:52-58: the final is the midpoint, held to the tenant's limit, so it equals the first offer when that was the limit. LoiNegotiate.tsx ~195 marketCounter explains the suggested counter
- Fix: On the final offer card (src/ui/panels/modals.tsx), when the rent equals the first offer, say plainly that this is the most the tenant can pay
- Evidence: [picture](shots/counter-final.webp)

## EFFECTIVE-RENT
**Effective rent shows above asking rent with "-4.0% concessions" when rents are falling**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: lazy player (p10-9)
- What happens: May 2000: asking $27.10, effective $28.19, "-4.0% concessions". Jan 2001: $26.44, $26.63, "-0.7%". It happened on 6 of 6 seeds, in 127 of 288 months, by up to 3.6%. The effective figure averages six months of deals, so it lags when asking rents fall. The gap is small, but a negative concession makes no sense.
- Should happen: Rent after concessions cannot be above the asking rent, least of all in a tenant's market with 11.5% vacant.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Jan to Sep 2002; City, Markets, Apartments
- Steps: Load jan2002. City, Markets, Apartments, read the first two rows and the first chart.
- How it was checked: Town 51103/71103: opened City, Markets, Apartments in May 2000 and Jan 2001. Node run on 6 more seeds, 36 to 60 months, counting months with effective apartment rent above asking.
- Seeds: hamlet/51121/71121: 18 of 36 months, max 3.6%; hamlet/51122/71122: 8 of 60, 1.7%; town/51123/71123: 30 of 36, 2.2%; hamlet/51124/71124: 37 of 60, 2.9%; hamlet/51125/71125: 7 of 60, 2.6%; town/51126/71126: 27 of 36, 1.2%; town/51103/71103 on the page: -4.0%
- Code, on purpose or not: engine-rs/src/month/flats.rs about l.166-186 averages six months of deals on purpose; MarketTab.tsx:229 prints 1 less effective over asking with no floor at 0.
- Fix: engine-rs/src/month/flats.rs: apply the average concession to today's asking rent, so effective cannot exceed asking; MarketTab.tsx l.229: never print a negative concession
- Evidence: [picture](shots/effective-rent.webp)

## ESC
**Escape in the Facts drawer of a building you do not own closes the whole page**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: first ten minutes (p13-12)
- What happens: One press closed the drawer and the page and left me on the map. On your own buildings the code closes only the drawer. The building stays selected on the map, so getting back takes one click.
- Should happen: Esc should close only the drawer, as its cross does.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Hamlet, map 42213, market 72213, 55 Front St, and Town, map 42013, market 72013, 295 Exchange Pl, Jan 2000
- Steps: Market, open any listing, Facts, press Esc once.
- How it was checked: Town 51101/71101: opened 376 Packet St from the list, opened Facts and pressed Escape once. Checked the code for your own buildings.
- Seeds: town/51101/71101: page closed on one Escape
- Code, on purpose or not: src/ui/panels/file/Buy.tsx has no Escape handler for its drawer, so src/ui/RightPanel.tsx:79 closes the page; PropertyFile.tsx:258 handles it properly.
- Fix: src/ui/panels/file/Buy.tsx: copy the Escape handler from PropertyFile.tsx l.258
- Evidence: [picture](shots/esc.webp)

## EXT-LOWER
**Extend early cuts rents already below market, while the page says below-market rent stays**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: breaker (p16-11)
- What happens: The panel says 'Above-market rent comes down; below-market rent stays'. At 187 Stone St the market is $11.49, two tenants pay $11.26 (2% below) and both extensions cut them to $11.13. The rule leaves a rent alone only when it is more than 8% under market; from 92% to 102% it takes off up to 2.5%. By script, 90 of 306 quotes for rents below the shown market were cuts. The loss is small: $1,735 and $672 in all here, and shown before you press.
- Should happen: $17.96 is below $18.38, so by the rule on the page it should stay at $17.96.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. 324 and 352 Lexington Ave, Jun 2002
- Steps: Load saves/m29, open 324 Lexington Ave, Rent vs market, Extend early.
- How it was checked: In my own town game bought 187 Stone St and opened Rent vs market, Extend early. By script read every early-extension quote in 12 games.
- Seeds: town/50401/70401: page, 187 Stone St, $11.26 to $11.13 at a market of $11.49, both tenants; 6 games hamlet/town, maps 50422-50427: 55 of 179 cut; 6 games hamlet/town, maps 50432-50437: 35 of 127 cut; city/50481/70481: 3 of 5 cut
- Code, on purpose or not: The 92% line is written into the rule, engine-rs/src/actions/leasing.rs:197-206, but the player's text says something else
- Fix: In blend_extend_quote (engine-rs/src/actions/leasing.rs:197), keep the rent whenever it is at or below market; or change the sentence to say rents more than 8% below market stay
- Evidence: [picture](shots/ext-lower.webp)

## NAMES-a
**The same thing goes by several names: worn parts, buying criteria and the 10-yr rate**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: words and layout (p23-9)
- What happens: Worn parts have five names: "Parts past due", "Parts due", "Replace parts", "Capital replacements" and "Replacements due now". An open item offers "Set buy box", but the Brokers tab calls it "Buying criteria" and never says "buy box". The top bar's "10-yr" is "Base rate" in the Market box and City page.
- Should happen: One name for each thing on every page.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Map, Market, Portfolio, building pages and listings, all through the game.
- Steps: Load 05-aug2001, Map, scroll Open items to 'Set buy box' and click it. Then look for 'buy box' under Market, Brokers.
- How it was checked: Read the names on the page in town 51101/71101 and Great City 51104/71104, then in code.
- Seeds: town/51101/71101: seen; greatcity/51104/71104: Brokers tab says Buying criteria
- Code, on purpose or not: src/ui/docket/build.ts:421, 572; read.ts:677; Bench.tsx:901; Buy.tsx:493. Nothing explains the differences.
- Fix: Use one name each: "Parts due", "Buying criteria" and "10-yr", in build.ts, read.ts, Bench.tsx, Buy.tsx, CycleDigest.tsx and the City page
- Evidence: [picture](shots/names-a.webp)

## NARROW-b
**The "List at" button on the sale page sits on top of the rows behind it**
- Type ugly. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: words and layout (p23-6)
- What happens: The button stays fixed to the bottom of the card and covers table rows as they pass under it, at both sizes, not only on small screens. The rows can be read by scrolling on.
- Should happen: The button should have its own space below the figures.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Any owned building, Value card, Sell, at 1280x720.
- Steps: Window 1280x720. Open an owned building, click the Value card, then scroll down a little.
- How it was checked: Town 51101/71101: opened the sale page of 73 Commerce St at 1280x720 and at 1600x900.
- Seeds: town/51101/71101: seen at 1280x720 and 1600x900
- Code, on purpose or not: The stylesheet under src/ui/panels/file (l.1198, .pf-sale .pf-lever-acts) makes it stick on purpose; the overlap is a side effect.
- Fix: the .pf-sale .pf-lever-acts:has(> .btn-sell) rule in src/ui/panels/file: give the bar a full width solid background and room below the table
- Evidence: [picture](shots/narrow-b.webp)

## NARROW-d
**At 1600x900 the Market card can cover the left end of the map toolbar**
- Type ugly. Hurt 2, often 4, job small, checker's confidence medium.
- Hit by: newcomer (p01-12)
- What happens: With a building selected the toolbar is squeezed between the two side panels, wraps to two rows, and the open Market card covers its left end. With no building selected the toolbar is centred and clear of the card. Closing either card fixes it.
- Should happen: Neither should hide the other.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Map view, Feb 2018, window 1600 by 900
- Steps: Press Next decision with several open items, then look at the bottom left.
- How it was checked: Town 51101/71101: Oct 2000 map view at 1600x900 with the Market card open and a building card on the right.
- Seeds: town/51101/71101: covered with a building selected; p01 and p07 saves, nothing selected: clear
- Code, on purpose or not: nothing found
- Fix: the left panel's stylesheet: end the card stack above the toolbar's height
- Evidence: [picture](shots/narrow-d.webp)

## OFFER-17-a
**A lease offer at your own asking rent can be shown as up to 17% over asking**
- Type bug. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: fixer (p06-9)
- What happens: The card compares with a market asking figure for the building, not the rent posted on the space. The two differ by 5% or more on 62 of 93 letters. Of 32 letters at exactly the posted rent, 17 would show as 5% or more away. The size varies (typical gap -3% to +14%); 17% is not fixed. The error also moves the 'asking' mark on the counter slider.
- Should happen: It should say at asking. As shown it looks like I set the rent 17% too low.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. 68 Union St, Mar 2002; 41 Federal St, Oct 2002. Lease offer card
- Steps: Load mar2002_loi from my saves folder, read the asking rent for 68 Union St, open the lease offer and compare.
- How it was checked: Loaded mar2002_loi: 68 Union St asks $4.02/sf in To do and on the asking rent page; the offer is $4.02 and its Terms say 'Rent vs asking +17%'. Script on 5 fresh towns, 16 buildings held 4 years: compared each offer with the rent posted on the space and with the figure the card calls asking.
- Seeds: town/50701/70701: 10 letters, 5 off by 5% or more; 3 at own ask, 0 shown wrong; town/50702/70702: 18 letters, 15 off; 6 at own ask, 5 wrong; town/50703/70703: 36 letters, 28 off; 11 at own ask, 8 wrong; town/50704/70704: 11 letters, 5 off; 6 at own ask, 2 wrong; town/50705/70705: 18 letters, 9 off; 6 at own ask, 2 wrong
- Code, on purpose or not: src/ui/panels/LoiNegotiate.tsx:584 prints loi.rentPsf / market, where market is marketRentFor(..., 'face') (engine holding.rs:150). The posted rent is currentAskPsfYr (engine-rs/src/month/leasereads.rs:166), which reads the space's own ask. The code comment calls it 'the market's asking rent', the label says only 'asking'.
- Fix: In LoiNegotiate.tsx use currentAskPsfYr for the 'Rent vs asking' row, the slider words and its 'asking' mark; or relabel them 'vs market asking'.
- Evidence: [picture](shots/offer-17-a.webp)

## RECORD-STEPS-a
**A sale's score jumps at hidden multiples: 0.97x costs 27 points, 1.01x earns 7, and 1.15x earns no more**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: fund manager (p07-7)
- What happens: At $11.4M the sale is 0.97x and -27.0 points; at $11.7M it is 1.01x and +7.4. At $12.6M, 1.15x, it is still +7.4, and at 2.41x only +10.3. The steps sit at 0.4, 0.7, 0.9, 1.0, 1.6 and 2.5 times and are flat between. On a young record the jump at 1.00x is much smaller, 2 to 6 points. The page does show the points for the price you type on your own buildings, so careful players can find the edge, but nothing says where the steps are.
- Should happen: A little more money should be a little better, and 2.82x should clearly beat 1.06x. If there are steps, the page should name them.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Apr 2006 and Aug 2007, sale page of 753 Mill St, 997 Cortland St, 1143 Federal St, 318 Langworth Ave
- Steps: Load saves/aug2007.bwsave.json, open Portfolio, 753 Mill St, Value, type 11400000 then 11700000 as the asking price and read the Investor record row under Proceeds.
- How it was checked: Page, player's aug2007 save, 753 Mill St: typed asking prices and read the Investor record row under Proceeds. Harness on five fresh maps at 0.39, 0.41, 0.71, 0.91, 1.01, 1.61 and 2.51 times equity.
- Seeds: hamlet/50601/70601: -13.5, -10.1, -6.7, -4.5, +1.1, +1.6, +2.1; hamlet/50602/70602: -10.7, -8.0, -5.3, -3.6, +0.8, +1.3, +1.7; hamlet/50603/70603: -4.0, -3.0, -2.0, -1.3, +0.6, +1.0, +1.3; hamlet/50604/70604: -8.2, -6.2, -4.1, -2.7, +0.6, +1.0, +1.3; town/50609/70609: -5.3, -4.0, -2.6, -1.8, +0.8, +1.2, +1.7; player save p07 aug2007 (page): 0.97x -27.0, 1.01x +7.4, 1.15x +7.4, 2.41x +10.3
- Code, on purpose or not: The steps are meant: engine-rs/src/month/room.rs 25-46 and the evidence table in CAPITAL_RAISING_PLAN.md about 435-475. Nothing found on the page that tells the player.
- Fix: In src/ui/panels/file/Sale.tsx recordRow, name the next step, for example 'Counts as a loss under 1.00x'. Smoothing own_money_evidence and outcome_evidence in engine-rs/src/month/room.rs is the fuller cure.
- Evidence: [picture](shots/record-steps-a.webp)

## RENEWAL-BUMP
**A renewed lease's yearly raise comes on the old lease's anniversary, often within months of signing**
- Type bug. Hurt 2, often 4, job medium, checker's confidence high.
- Hit by: breaker (p16-10)
- What happens: Renewing sets a new rent and end date but keeps the old start date, and raises are counted from that. In the save Stonebridge's rent went from $31.49 to $33.06, a 5% raise, the month after the counter was agreed. In my 22 timed renewals the first raise came after 2 to 12 months, only one at 12. About 1 in 4 renewal letters is within 3 months of the old anniversary. It favours the landlord, and the card does not give the date of the first raise.
- Should happen: The first increase should come 12 months after the new rent starts.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. 2 Bank St, Feb to Mar 2000
- Steps: Load saves/m1_after_counter, note $31.49 at 2 Bank St, advance one month and open the tenant.
- How it was checked: Loaded the player's save and advanced a month. By script signed renewals in 5 fresh hamlets and timed the first raise. Counted months to the old anniversary for 337 renewal letters.
- Seeds: player's save m1_after_counter: $31.49 to $33.06 in one month; hamlet/50491/70491: 8, 2, 3 months; hamlet/50492/70492: 3, 3, 9, 8 months; hamlet/50493/70493: 3, 6, 6 months; hamlet/50494/70494: 5, 10, 3, 2 months; hamlet/50495/70495: 7, 3, 9, 10, 12, 6, 4, 10, 5 months
- Code, on purpose or not: nothing found. engine-rs/src/month/signing.rs ~415-425 leaves startM as it was; engine-rs/src/month/leasingmonth.rs ~625-634 raises rent when months since startM divide by 12
- Fix: Store the renewal month in sign_loi (engine-rs/src/month/signing.rs ~415) and count the yearly raise from it in engine-rs/src/month/leasingmonth.rs ~625
- Evidence: no picture, figures above

## RIVAL-FLIP-a
**The firm that just sold you a building often bids to buy it back, at 20 to 30% less**
- Type unrealistic. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: dealmaker (p08-1)
- What happens: The seller was among the bidders in 17 to 56% of quick resales on the seeds with a fair number of sales, typically at 68 to 79% of the price it had just been paid. It is odd to see, but gives no profit.
- Should happen: A named rival who would pay $862K should push the price up or win it before I can take it at $625K. A firm that just sold a building should not bid on it for a good while.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Town, 41008/71008. 104 Spring St May and Jun 2006, 397 Union St Aug to Oct 2005, 599 Federal St Jul to Oct 2006, 262 Commonwealth Ave Aug and Sep 2007
- Steps: Load may06, open Deals, 104 Spring St, note Other buyers, accept $625,000, close all cash, list at $1.00M, advance one month and read the bid. For the seller who bids, load oct06 and open the bids on 599 Federal St.
- How it was checked: Script on 8 seeds: bought from firms, relisted within a month or two and checked who bid. Loaded p08's oct06 save: Vance Trust, which had sold 599 Federal St for $1.86M the month before, bids $1,751,000 for it, and $1,804,000 when asked for its best and final.
- Seeds: hamlet/50902/70902: 22% of 32; hamlet/50903/70903: 40% of 65, at 79% of the price; town/50905/70905: 22% of 45, at 79%; hamlet/50906/70906: 56% of 34, at 68%; hamlet/50931/70931: 32% of 65, at 73%; hamlet/50932/70932: 47% of 55, at 79%; hamlet/50904/70904: 1 of 10; p08 oct06: repeated
- Code, on purpose or not: Nothing found. room_for_your_sale (engine-rs/src/month/sales.rs:200) leaves out only the present owner.
- Fix: In room_for_your_sale (engine-rs/src/month/sales.rs:200) leave out a firm that sold this building in the last 24 months.
- Evidence: no picture, figures above

## RIVAL-NEWS-a
**The competitor construction card does not name the builder, and rivals' troubles are not told**
- Type missing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: rival watcher (p21-3)
- What happens: 'In silence' is too strong. The game does tell you when a firm you have dealt with closes ('Grantham Investors closed'), when a rival breaks ground on your block, and when there is a new largest firm; I saw all three on the page. True: the construction card has no builder's name, and nothing tells you that a firm is behind on its loans or has a new leader. That is only on the firm's own page. 17 to 28 firms closed per 15 year game, most of them firms you never dealt with.
- Should happen: One plain line when a big firm, a firm I dealt with, or a neighbour defaults, closes, changes leader or sells a landmark, and the owner's name on the construction card.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, all years. Card seen Mar 2016
- Steps: Load dec2015 save and advance 3 months for the card. Load dec2020 save or play to Feb 2021 and see that Tallow Lane's end raises nothing.
- How it was checked: Page: loaded the player's Dec 2014 save, played to Dec 2016 and read the card 'Construction complete, competitor, 5235 Old Court St, Industrial, 309,700 sf'. In my own games I read the messages about rivals. Harness: 6 seeds counted firms that closed or fell 3 months behind.
- Seeds: hamlet 50521/70521: 25 firms closed, 5 three months behind; hamlet 50516/70516: 18 closed, 5 behind; hamlet 50522/70522: 17 closed, 2 behind; hamlet 50511/70511: 28 closed, 2 behind; town 50512/70512: 25 closed, 29 behind; town 50517/70517: 27 closed, 13 behind
- Code, on purpose or not: Limiting news to rivals that touch you is on purpose (src/shared/firmStory.ts 66-83), and the town news page was removed on the owner's word, 2026-12-12 (BooksPage.tsx about 184). Nothing found on leaving the builder off the card.
- Fix: Print the owner's name on the card in DeliveryCeremony.tsx (36-39). In rivalNews in src/shared/firmStory.ts add one case: a firm you have dealt with has fallen behind on its loans.
- Evidence: [picture](shots/rival-news-a.webp)

## SEED-WEALTH
**The same town opens 2 to 3.5 times dearer or cheaper by hidden chance, with the same starting cash**
- Type confusing. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: realism (p19-6)
- What happens: Each game draws a price level at random. Over 22 seeds opening office rent ran from $13 to $51, and 2.5 to 3.5 times apart on one map. The player's five times was the highest of eight seeds against one of the lowest. Rents, building costs, asking prices and pay move together, so the town itself works the same, but starting cash does not move with them: $20M buys far more in a cheap draw, and buildings under $2M were 47 of 49 listings in one game and 22 of 68 in another. The game never says so before you start, and 'Cost of living vs US' read +43% in both the cheap and the dear game.
- Should happen: US average pay in 2000 was $32,155 (https://www.ssa.gov/oact/COLA/awiseries.html). Manhattan offices asked $60.78 in 2001 (https://globest.com/2001/05/14/manhattan-asking-rents-hold-firm). A town of 47,000 people should not ask $96.
- First seen: realism, Salfield Ferry, Great City, map seed 42019, market seed 72019. Town, New Sedgworth, map 42119, markets 72119, 72019 and 1 to 6, Jan 2000
- Steps: New game, Town, Standard, $20M, seed 42119, market seed 72119. Open City, Markets, Today, then Economy. Repeat with market seed 72019.
- How it was checked: Page: new Town, map 51220, $20M, twice. Market 71221: office rent $13.08, apartments $10.98, office building cost $81/sf, average pay $18,205, rank 1 of 28. Market 71227: $32.87, $26.98, $197/sf, $44,714, rank 4 of 28. Both pages say 'Cost of living vs US +43%'. The setup page says only 'The economy differs every game.' Script: 22 market seeds on two maps. Looked at the player's picture with $96.31.
- Seeds: town/51220/71221: office $13.08, price level 0.26, 47 of 49 listed buildings under $2M; town/51220/71227: office $32.87, price level 0.63, 25 of 61 under $2M; town/51220/71220 to 71231 (12 markets): office $13.08 to $33.02; town/51212/71201 to 71210 (10 markets): office $14.31 to $50.55
- Code, on purpose or not: The random level is on purpose: opening_price_level in engine-rs/src/creation/econ.rs:114-118, and FINDINGS_NUMBER_MISMATCHES.md:96 says every game draws its own. Only the Rankings page hints at it ('not this game's prices', src/ui/panels/RankingsPage.tsx:66). Nothing found on starting cash. Opening rents as such are on hold by the owner.
- Fix: Smallest: a line on the first City, Markets page, and in the Primer, saying prices in this game are so many times the usual level. Or multiply starting cash by the drawn level over 0.45 when the game is made, and say so on the setup page.
- Evidence: [picture](shots/seed-wealth.webp)

## TIES
**After best and final, the top two bids match to the dollar in about half of all rounds**
- Type unrealistic. Hurt 2, often 4, job small, checker's confidence high.
- Hit by: dealmaker (p08-5)
- What happens: The top two tied exactly in 58, 62, 39, 70, 55 and 40% of rounds, against 0 to 11% before the round. The winner's price is set at exactly the runner-up's limit. It costs the seller nothing much, but looks false.
- Should happen: Two firms with different plans and loans land on different figures. An exact tie now and then is fine.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Any building with two or more bids, 2000 to 2008
- Steps: Load oct06, open the bids on 599 Federal St, choose best and final.
- How it was checked: Script on 7 seeds: asked for best and final on my own sales with two or more bids. On the page, hamlet 50902/70902, May 2000, 227 State St: bids $6,096,000 and $6,043,000. Clicked 'Best and final, top 3'. Both became $6,231,000.
- Seeds: hamlet/50902/70902: 58% of 38; hamlet/50903/70903: 62% of 37; town/50905/70905: 39% of 38; hamlet/50906/70906: 70% of 27; hamlet/50931/70931: 55% of 55; hamlet/50932/70932: 40% of 45; hamlet/50904/70904: 0 of 1
- Code, on purpose or not: engine-rs/src/month/negotiation.rs:191 (deadline_round): each finalist goes to the lower of its own limit and the best other finalist's limit. Stopping at the runner-up's limit is meant; an exact tie is not mentioned.
- Fix: In deadline_round (engine-rs/src/month/negotiation.rs:191) let the bidder with the highest limit go one price tick over the runner-up's limit when its own limit allows.
- Evidence: [picture](shots/ties.webp)

## LOT-PRICE
**Press List straight after typing a high price and it lists at a hidden cap, about twice your cost**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: bad player, money exploits (p11-11, p14-8)
- What happens: The cap is twice the carried value, which is your cost until the first January appraisal, or 1.3 times income value if higher. The page does say 'Max $X', but only once the box loses focus. If you go straight from typing to List, the button shows the old price and the lot is listed at the cap with no notice. A bargain cannot be offered at its real worth until January, even when the page shows a much higher land value or lender's appraisal. The engine itself has no such cap.
- Should happen: The owner may ask what they like. If there is a limit, the page should state it before listing, and the button should show the price that will be used.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, May and Sep 2004, 417 State St, Sell
- Steps: Load p11-badplayer/saves/sep2004lot.bwsave.json, open 417 State St, Value, type 150000, press the List button.
- How it was checked: Fresh Town 50801/70801, 310 Slipway Rd, cost $66K. Sell, typed 500000: the button still said 'List at $65K'. Pressed it: listed at $133K, '+100% vs cost'. On 236 Post Office Sq typed 9000000 and pressed Tab instead: the box changed to $2,589,448 and 'Max $2.59M' appeared under it.
- Seeds: town/50801/70801: typed $500K, button said $65K, listed at $133K; p12 save jun2043-lot: typed $9M and Tab, 'Max $2.59M' shown
- Code, on purpose or not: src/ui/panels/file/Sale.tsx:134 'a typed price past either end is pulled back to it, so say so' shows the note is meant; the direct click misses it. Cap at Sale.tsx:364. list_for_sale in engine-rs/src/actions/sell.rs:129 takes any price above zero.
- Fix: In src/ui/panels/file/Sale.tsx update the price and the Max note as you type in PriceInput, and set hi from the highest of carried value, today's land value and the lender's appraisal, times two.
- Evidence: [picture](shots/lot-price.webp)

## NEWSHOPS-a
**New shops that fail young nearly all fail in month 6 or 7, because none is allowed to fail sooner**
- Type unrealistic. Hurt 3, often 2, job medium, checker's confidence medium.
- Hit by: careful landlord, realism (p03-1, p19-2)
- What happens: The timing is real but the scale is exaggerated. In towns 4 of 70 new shop leases failed in months 6 to 7 and 6 of 65 within a year. In cities 8 of 114 failed in months 6 to 7, all of them under 3,000 sf (8 of 57, 14%). Almost no first-year failure came in any other month, because the code lets no tenant go in its first six months, so weak shops all fall at once. Most new shops survive the year. It can be far worse in one weak building: 240 North Meeting St lost shop after shop with 24 to 36 months left on the leases. At 515 The Parade my rerun signed 2 new shops and both failed later, at 18 and 30 months.
- Should happen: Some startups should fail, spread over years. A tenant should not ask for less rent on a lease it wrote a month ago and has not started paying. Relief should clearly improve the odds, and the card should give them.
- First seen: careful landlord, New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003. Town, map 41003, market 71003, 515 The Parade, Jul 2015 to Nov 2019
- Steps: Load jun2018, open Deals, press Grant relief $8,000 for Brickyard Tacos, advance to Dec 2018, open 515 The Parade, History. Then do it again and decline.
- How it was checked: By script I relet empty shops in 6 towns and 3 cities and followed each new lease. I also opened the history of 240 North Meeting St in the p19 save, and reran 515 The Parade from a p03 save.
- Seeds: town/70321: 1 of 21 failed in months 6 to 7; town/70322: 0 of 7; town/70323: 2 of 15; town/70324: 1 of 8; town/70325: 0 of 11; town/70326: 0 of 8; city/50361/70361: 1 of 32; city/50362/70362: 6 of 51; city/50363/70363: 1 of 31; p03 save, 515 The Parade: failed at 18 and 30 months
- Code, on purpose or not: engine-rs/src/month/leasingmonth.rs about line 497 says none is let go in its first six months. So the grace period is meant, but the bunching it causes hurts the player and is explained nowhere.
- Fix: In the failure check in engine-rs/src/month/leasingmonth.rs (about line 497) replace the flat six-month rule with opening cash that differs by firm, so failures spread over the first two years, and show months of cash on a new shop's letter.
- Evidence: [picture](shots/newshops-a.webp)

## PASTDUE-a
**The 3 year loan forecast says no loans are due while loans past due are owed now**
- Type confusing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: heavy borrower, breaker (p04-10, p16-5)
- What happens: Loans in default are left out of the forecast table and its cash at end, by $9.09M in one save and $1.79M in the other. The page does name the defaulted buildings at the top ('in default. Settle by Jul 2003'), so the player is not blind, but the table gives a false total and does not say what it omits.
- Should happen: The money you already owe should be the first row.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, May 2003, Capital, Debt, Next 3 years
- Steps: Load may2003, open Capital, Debt and read the first row of the forecast.
- How it was checked: p04 May 2003 save, Capital: year to May 2004 'Loans due: None', cash at end $434K, while 210 Bridge $4.28M and 242 Bridge $4.81M matured Jan 2003 and are in default. p16 Jul 2004 save: year to Jul 2005 'None', $89K, while 179 Pearl $1.79M is in default with settlement due Aug 2004.
- Seeds: player save p04 May 2003: None, $9.09M past due; player save p16 Jul 2004: None, $1.79M in default; not repeated in a fresh game
- Code, on purpose or not: src/ui/debtAhead.ts about line 82 skips loans in workout on purpose ('the lender's terms, not a renewal'). The page never says so.
- Fix: In src/ui/debtAhead.ts loansDue, add loans in default as a first row 'In default, due now' with the cure amount, or print 'Leaves out $9.09M in default' under the table.
- Evidence: [picture](shots/pastdue-a.webp)

## RIVAL-DEADLINE
**Countering one bidder cuts the other bidders' deadline to this month, with no warning**
- Type confusing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: careful landlord, leasing (p03-12, p22-9)
- What happens: True, only for letters that want the same space. The others must be answered this month, while the countered tenant answers next month or later, so the player has to give up the sure letters before knowing the answer. The rule makes sense as a trade-off, but the counter form does not mention it. Afterwards a card does open for the others marked 'last month to answer', so it is not wholly silent, but by then the counter cannot be taken back.
- Should happen: Fine as a rule, because a rival should not wait forever, but the counter box should warn me first.
- First seen: careful landlord, New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003. 129 Bank St, Deals page, Aug 2015, Dec 2012 and Feb 2013
- Steps: Load aug2015, open Deals, press Counter on Tamarack Trailer Rental, ask about $6.58, send, then read Signal Hill's date.
- How it was checked: Loaded feb2003 (p22) with three letters for the same space. Countered Hawthorn Van Lines. Sundstrom and Saltmarsh went from Apr 2003 to Feb 2003 at once. Hawthorn's answer was due in Mar 2003. I read the counter form before sending and the card that opened after.
- Seeds: feb2003 save: two rivals cut from Apr to Feb 2003, reply due Mar 2003
- Code, on purpose or not: The rule is meant: engine-rs/src/month/respond.rs:231-240 shortens the other letters of the same tour. src/ui/panels/LoiNegotiate.tsx does not say so.
- Fix: In src/ui/panels/LoiNegotiate.tsx add 'Sundstrom and Saltmarsh will then need an answer this month' when other letters share the same tour.
- Evidence: [picture](shots/rival-deadline.webp)

## SCORE100
**Firms tie at 100.0 and are ranked by a rule the page never gives, which can hold you a tier down**
- Type confusing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: fund manager, very rich player (p07-10, p12-7)
- What happens: Feb 2048: score 100.0, all other needs met, yet 'City rank #5 by record, #3 or better' keeps the firm at Proven. Ranks 1 to 4 also show 100.0. Ties go to experience, deals weighted by size: 308, 253, 202 and 189 against the player's 100. The page shows your own experience but not theirs, nor that it settles the rank. It is not strictly impossible: more or larger deals raise experience, and being #3 by size also counts; the player reached Institutional that way in Sep 2036. But the experience gap grew over the years. Score history shows the ten worst items when anything hurts, so beside a 100.0 it lists only losses, with no way to see the wins.
- Should happen: The page should say what lifts the rank once the score is full, and show the biggest rows first.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Feb 2008, and Aug 2011 to Feb 2012, Capital, Investors, Reputation
- Steps: Load saves/feb2012.bwsave.json, open Capital, Investors, Reputation.
- How it was checked: Loaded the player's feb2048 save on the page and read Reputation. Harness read the hidden order on six of that player's saves, and counted firms at 100 every 5 years in five fresh games.
- Seeds: player save p12 feb2048 (page): 100.0, 5th of 15, held at Proven; player saves p12 Jan 2036 to Jan 2050: 7 or more firms at 100 each time; hamlet/50602/70602: 0 at year 5, 2 of 10 at year 10, 2 of 9 at year 15; hamlet/50603/70603: 0 at year 5, 2 of 17 at year 10, 2 of 12 at year 15; town/50608/70608: 0 at year 5, 2 of 19 at year 10; town/50609/70609: 0 at years 5 and 10; town/50610/70610: 0 at year 5, 2 of 24 at year 10
- Code, on purpose or not: Strict ranking with no shared places is deliberate: CAPITAL_RAISING_PLAN.md 696-715. Tie order is in engine-rs/src/month/reputation.rs rank_street. The page does not state it. The ten-row cut is in src/ui/panels/SyndicateDesk.tsx.
- Fix: In src/ui/panels/SyndicateDesk.tsx, add an Experience column to Top investor records with 'Equal scores rank by experience', and show the largest wins or a Show all button in Score history.
- Evidence: [picture](shots/score100.webp)

## AUCTION-BILL
**A foreclosed building sold for more than its loan still bills you, and the card never says why**
- Type confusing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: heavy borrower (p04-5)
- What happens: All 8 recourse auctions billed the owner, $5K to $61K, with a sale price above the loan shown on every one and an appraisal above the loan on every one. The lender bids exactly the loan plus unpaid interest (or less when it is short of capital), then selling costs are taken off that bid, so there is always a shortfall and your guarantee pays it. The card shows the loan without the unpaid interest and has no line for interest, selling costs, deposits or bills; the creditors' card does have 'Tax and selling costs'. Not all is lost: when the bank later resells for more, a surplus can reach you ($98K two months later on 193 Assembly, $9K in another town), but the card does not say that either. The creditor seizures in this report belong under SEIZE-a.
- Should happen: The card should list selling costs, default charges and tax. A creditor who seizes a building to be paid should not take one that leaves you with less cash.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Aug 2009, 8 Pearl St; Nov and Dec 2004 in life 1, 249 Dock Sq and 141 Spring St
- Steps: Load nov2004 and advance three months, reading each card. For 8 Pearl, load aug2009 and read the first line of Open items.
- How it was checked: Script on 4 fresh markets: bought with full recourse bank loans, stopped paying, and let the lender auction. On the page (town 50201, market 70201, Jul to Aug 2002) I advanced into one. The card read: 'Foreclosed, 193 Assembly St. Sold at $247K. Loans on it $222K. Cost to you $12K.' The building was appraised at $449K.
- Seeds: town/50201/70201: 3 auctions, billed $12K, $5K and $61K; first one seen on the page; town/50201/70202: 2 auctions, billed $20K and $26K; hamlet/50202/70203: 1 auction, billed $10K; hamlet/50202/70204: 2 auctions, billed $13K and $8K
- Code, on purpose or not: month/auction.rs:246-265 computes it so; nothing found that defends charging selling costs on the lender's own bid. MoneyCards.tsx:71 works out the gap only for creditors' sales, so the foreclosure card's figures do not add up.
- Fix: Smallest: in src/ui/panels/MoneyCards.tsx show rows for unpaid interest and for selling costs and bills on a foreclosure too, and say a resale surplus may follow. Better: in engine-rs/src/month/auction.rs do not charge selling costs when the lender takes the deed on its own bid.
- Evidence: [picture](shots/auction-bill.webp)

## BOOKS-a
**Buying with your fund books its half of the price as a gain on "Sales against appraisal"**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: numbers (p17-1)
- What happens: On all 6 the line "Sales against appraisal" showed a gain of about half the price although nothing was sold, and the fund line showed about the same amount as a loss. The total net worth is right; only the two lines are wrong. A $4.69M purchase shows +$2.39M and -$2.39M.
- Should happen: A joint purchase should add about nothing to either row. Sales against appraisal should list only buildings that were sold.
- First seen: numbers, Pembwell Ferry (Town, Young town), map seed 42017, market seed 72017. Town, map 42017, market 72017, Sep and Oct 2002. Capital, Books, Net worth change, and City, Record, What made it
- Steps: Load saves/oct2002.bwsave.json. Capital, Books, Year, By cause. Then City, Record, open 'Sales against appraisal'. Fresh game: close a fund, buy with Who pays set to 'Both, same terms', advance one month, open Books.
- How it was checked: Node run on 6 fresh games: raised a fund, made one joint purchase, sold nothing, read that month's net worth split.
- Seeds: town/51102/71102: price $1.629M, +$823,408 / -$830,790; hamlet/51104/71104: $4.593M, +$2,316,061 / -$2,342,430; town/51103/71103: $2.814M, +$1,414,545 / -$1,435,140; town/51105/71105: $4.692M, +$2,386,817 / -$2,392,920; hamlet/51106/71106: $1.168M, +$595,680 / -$595,680; hamlet/51107/71107: $2.112M, +$1,075,292 / -$1,077,120
- Code, on purpose or not: engine-rs/src/month/nwwhy.rs split(): the DEALS line is the full value less only your own cash. No comment says the partner's half belongs there.
- Fix: engine-rs/src/month/nwwhy.rs split(): take the partner's share of the price off the DEALS line for a deed bought jointly
- Evidence: no picture, figures above

## BOOKS-e
**Lost purchase deposits are counted as G&A and have no line anywhere in Books**
- Type missing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: breaker (p16-12)
- What happens: G&A shows -$224,756, about $214K of it lost deposits. No line in the net worth change, income statement or cash flow says a deposit was lost. G&A is the biggest loss of the year and looks like staff cost.
- Should happen: Lost deposits should have their own line, and nothing should sit under Sales when nothing was sold.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. Capital, Books, Net worth change, Aug 2000
- Steps: Load saves/m7_mess, open Capital, Books, Year, By cause, and open 'Sales against appraisal'.
- How it was checked: Town 51101/71101: signed 3 purchases, let all 3 lapse and lost deposits of $145K, $25K and $44K, $214K in all. Read the net worth change, income statement and cash flow in Apr 2000.
- Seeds: town/51101/71101: $214K lost, G&A -$224,756
- Code, on purpose or not: engine-rs/src/month/nwwhy.rs adds forfeited deposits to the OVERHEAD line; nothing on the page says so.
- Fix: engine-rs/src/month/nwwhy.rs split() and src/ui/why/nwMove.ts CAUSES: give lost deposits their own line
- Evidence: [picture](shots/books-e.webp)

## CARDS-a
**A big, thinly funded firm gets one card per failing loan, up to 15 in a row**
- Type boring. Hurt 3, often 2, job medium, checker's confidence high.
- Hit by: very rich player (p12-9)
- What happens: True for a firm with many loans and little cash: about 34 loan test cards in 21 months, and 13 to 15 cards at some stops. A card comes only when the paydown is over 5% of cash, so a firm with plenty of cash sees few. 'Turn off automatic paydown' on the card replaces the paydown with a cash sweep on every loan. For leases, auto-lease sends you every renewal over half of a building with no lowest rent, so a tiny lease can stop a very large firm. I read that rule on the page and in the code but did not replay a $318M firm.
- Should happen: One card a month that lists all the loans that failed, and a dollar limit below which leases sign themselves.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, 2035 to 2039, worst in Dec 2038
- Steps: Load p12-rich/saves/feb2038-rothwell.bwsave.json and play to Dec 2038 with the thin cash the purchase leaves.
- How it was checked: Page: my own Town 50530/70530 game with 31 buildings, 31 loans and thin cash. In Feb 2001 I had to close 9 loan test cards in a row ('8 more waiting'). Counted cards at each stop over months 6 to 27. Read the lease rule on the policy page and in the code.
- Seeds: town 50530/70530: 9 cards in a row in Feb 2001, up to 15 later
- Code, on purpose or not: One card per loan is how moneyCards.ts is built; nothing found that defends many at once. The lease rule is stated on the policy page.
- Fix: In moneyCards.ts testCards, when two or more loans fail in the same month, make one card with a row per loan and a link to Capital, Debt. In is_major_lease skip leases under a small share of the firm's yearly rent.
- Evidence: [picture](shots/cards-a.webp)

## FORECLOSE-DATE
**The red line says a lender forecloses within 1 month, for many months, while the building says up to a year**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: heavy borrower (p04-4)
- What happens: After a loan matures unpaid, the lender does not file while payments are made, up to 12 months past maturity. The line first says 6 months, then 'within 1 month' for 7 months running in all 5 hamlets, and only then does the lender extend (3 of 5) or file (2 of 5). It is true only if the next payment is missed.
- Should happen: The warning should give the date the lender can really act, Jan 2015 here.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Jul to Sep 2014, map and Open items; also Jan 2003 and Jan 2007, 407 Federal St
- Steps: Load jan2014 (it is dated Jul 2014). Read the red bar on the map, advance one month twice, read it again, then open 337 Federal St.
- How it was checked: p04 save, Jul 2014, 337 Federal St: red line '$2.42M due on 337 Federal St within 1 month, or it forecloses', while the card on the same screen says extend or file by Jan 2015. Advanced to Oct 2014: no filing, and the date moved one month each month. Script: 5 fresh hamlets, a Cordage loan forced to mature in month 2, renewal and automatic payment off.
- Seeds: hamlet/50101/70101: 7 months of 'within 1 month', then extended; hamlet/50102/70102: 7 months, filed month 14; hamlet/50103/70103: 7 months, then extended; hamlet/50104/70104: 7 months, then extended; hamlet/50105/70105: 7 months, filed month 14
- Code, on purpose or not: The grace is on purpose: src/ui/panels/PropertyDesks.tsx:244 says no filing while debt service is paid. The warning in engine-rs/src/attention.rs:535-542 contradicts it, because engine-rs/src/month/playerworkout.rs:405-428 pushes the date on monthly.
- Fix: In engine-rs/src/attention.rs:535-542, for a matured loan whose payments are being met, count to 12 months past maturity and say 'or if a payment is missed'.
- Evidence: [picture](shots/foreclose-date.webp)

## FUND-SHARE
**You must have cash for the whole signing bill on a building the fund half owns, though the fund then pays its share**
- Type bug. Hurt 3, often 2, job medium, checker's confidence high.
- Hit by: fund manager (p07-4)
- What happens: Accepting is refused although each side can pay its own part. Example: $32K bill, my 45% about $15K, my cash $19K, fund cash $97K: 'Signing costs $32K. You are $14K short'. With more cash the same letter signs and the fund pays 55%. The page greys out Sign and shows the full bill with no word that the fund pays part. If credit is available, the lease signs but more of the line is drawn than needed: $14K drawn, and I ended the signing with $2,447 more cash than before. So it only blocks a player with little cash and no credit.
- Should happen: The card should ask me for my 45% and the fund for its 55%. The closing page promises 'Every later cost and dollar splits'. I had about $388K to use in June, more than the $257K I really owed.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Feb to Jun 2010, 1075 Trinity Pl, lease card and Deals page
- Steps: Load saves/feb2010.bwsave.json, open Deals, find Seawall Student Loan, compare the fund's cash with the 'Short' line. Or load jun2010 and try to sign.
- How it was checked: Harness: raised a fund, bought buildings 55% fund and 45% me, waited for a letter with a signing bill, then set my cash to 1.3 times my own share, the fund's cash to 3 times the bill and my credit fully drawn. Tried to accept, then tried again with enough cash. Loaded the 50602 case on the page. The cash and credit were set by hand; the letters were the game's own.
- Seeds: hamlet/50602/70602: $32,430 bill, my share $14,593, cash $18,971, refused; hamlet/50603/70603: $22,990 bill, my share $10,345, cash $13,449, refused; hamlet/50605/70605: $16,221 bill, my share $7,299, cash $9,489, refused; hamlet/50606/70606: $32,298 bill, my share $14,534, cash $18,894, refused; hamlet/50607/70607: $15,429 bill, my share $6,943, cash $9,026, refused; hamlet/50604/70604: no usable letter; town/50608/70608: no usable letter
- Code, on purpose or not: engine-rs/src/month/respond.rs sign (about 118-150) tests the whole cost and ignores fund::co_share_on; src/ui/panels/LoiNegotiate.tsx signingFunds (about 92) tests fundOwned only. Nothing found saying it is meant.
- Fix: In engine-rs/src/month/respond.rs sign, take the fund's share (fund::co_share_on) off the cost when the fund's cash covers it, then test the player's part. Do the same in signingFunds in src/ui/panels/LoiNegotiate.tsx and show the split.
- Evidence: [picture](shots/fund-share.webp)

## LANDSALE
**A few buildings can be bought and their land sold the same day for more than the whole price paid**
- Type exploit. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: money exploits (p14-2)
- What happens: True, but rare on ordinary listings: 7 of 513 town and city listings paid back more than their cost, none of 30 in a hamlet. The land buyer pays full land value whatever you just paid for the whole property and whether or not rent covers the ground rent (4% to 5% of the price, up 2% a year). It is not lasting free money: after 3 to 4 years 495 Highland was $301K behind on cash and 317 Tremont had fallen from $584K ahead to $200K. Only a building bought far under its land value stayed well ahead: 294 Harbour Ave cost $338K, its land netted $1.70M, still $1.22M ahead after 4 years. The one-click gain in net worth is partly false, because a building still held at cost keeps at least 10% of its cost after the land is sold, even when nothing is left in it.
- Should happen: A land buyer should look at the price just paid for the whole property, as the mortgage lenders do, and check that rent can cover the ground rent.
- First seen: money exploits, Vanemouth, Town, map seed 42014, market seed 72014. Same game, Sep 2001 to Jan 2003, sale of land on the Site or Value panel, buyer Harrow Ground Trust
- Steps: Load m20_milk.bwsave.json, open 222 Milk St, sell the land, confirm. Then buy small industrial buildings at asking whose land value is above the price and repeat.
- How it was checked: Fresh town 51212/71212 on the page. Bought 495 Highland Ave at its $2.23M asking price ($2.27M all in, cash), then Value, Land sale-leaseback, Sell land. Land price $2.53M, net $2.40M after costs and tax, closed at once with no confirmation. I kept the building with NOI of $9,318, and net worth rose from $20.09M to $20.45M in one click. Script on 7 fresh maps checked every building listed over 12 to 30 months, and held three such deals for 3 to 4 years.
- Seeds: town/51212/71212: 2 of 110 listings pay back more than cost (net $2.31M on $2.26M; $1.89M on $1.79M); town/51213/71213: 0 of 81; town/51214/71214: 1 of 66 (paid $338K, land net $1.70M); town/51215/71215: 3 of 87; town/51216/71216: 0 of 59; city/51217/71217: 1 of 110; hamlet/51211/71211: 0 of 30
- Code, on purpose or not: The deal is meant to be neutral in value before costs (comments in engine-rs/src/month/appraise.rs above leasehold_ground_pv, and test/leasehold.mjs). Nothing found about a price paid far below the land value. Sellers giving property away cheaply is already known.
- Fix: In leasehold_quote (engine-rs/src/actions/leasehold.rs), for the first 6 months cap the land price at the land's share of the price paid, as lenders already do on cost, and drop the 0.9 cap in land_part so that the building's value after the sale is not held up at 10% of cost.
- Evidence: [picture](shots/landsale.webp), [save](saves/landsale.bwsave.json.gz)

## LEASEHOLD
**Leaseholds: value stops at $0, some that earn show $0, cannot be listed, and show a cap rate before ground rent**
- Type bug. Hurt 3, often 2, job medium, checker's confidence high.
- Hit by: money exploits (p14-5, p14-6, p14-7, p14-10)
- What happens: All four parts are real. (1) A leasehold's value stops at $0, so ground rent above what the building can earn never counts against net worth: at 294 Harbour Ave net worth stood $1.39M up on the day and fell only as the rent was paid. (2) A leasehold with rent coming in can be appraised at $0 and then shows a cap rate in the millions. This needs land worth more than the building, so it is uncommon: none of 13 fresh leaseholds were at $0 after a year. (3) At $0 no price above $0 can be typed, so it cannot be listed. (4) The sale panel and Deals work out cap rate and NOI without the ground rent: 60.60% shown where the true figure is about 4%.
- Should happen: A leasehold that loses money should count as a minus, or the land sale screen should say what the rent costs over time and what the building will be worth after.
- First seen: money exploits, Vanemouth, Town, map seed 42014, market seed 72014. Same game, second line, Sep 2001 to Jul 2003, 222 Milk St, header net worth
- Steps: Load b39.bwsave.json, open 222 Milk St, compare Value $0, NOI minus $175K and Ground lease $232K a year.
- How it was checked: Loaded m48 on the page. 31 State St: NOI $59K, Value $0, '5934862.2% cap', 'Range None to None'. 11 Norbury St: NOI $36K, Value $0, '3643536.6% cap'. The engine shows four earning leaseholds at $0 there. 595 Vanemouth Ave ($0, unlisted): typed 100000 as the price, the box went back to $0 with 'Max $0', and 'List at $0' answered 'Enter a valid price.' Fresh town 51212: after selling the land under 495 Highland Ave I listed it at $225K. Deals said 'cap rate 60.60%, market 6.80%' and the Value panel said NOI $136K, while the building's own page said NOI $9,318 and 4.1%. Script: fresh leaseholds checked after 13 months.
- Seeds: town/51212/71212: page, cap rate 60.60% shown where 4.1% is true; 4 leaseholds after 13 months, none at $0; town/51213/71213: 7 leaseholds, none at $0 after 13 or 73 months; town/51214/71214: 294 Harbour Ave at $0 from its first January while losing $92K a year; another leasehold fine; town/51216/71216: 1 leasehold, not at $0; player save m48: 14 leaseholds, 6 at $0, 4 of them earning $2K to $59K
- Code, on purpose or not: The floor at zero is written in the code (engine-rs/src/actions/leasehold.rs:68-69), with nothing said to the player. Nothing found for the cap rate or the price box; as_if_owned_json in engine-rs/src/month/screens.rs:23-38 leaves the ground rent out.
- Fix: Add the ground rent to as_if_owned_json (engine-rs/src/month/screens.rs:23), which feeds capAt in src/ui/panels/file/Sale.tsx and the Deals page. In PropertyFile.tsx:681 print no cap rate when the value is near zero. In PriceStep (Sale.tsx:360) give the price box a top other than $0. Then value a leasehold at no less than the income left on its signed leases, and show ground rent above the building's income as a debt in net worth.
- Evidence: [picture](shots/leasehold.webp), [save](saves/leasehold.bwsave.json.gz)

## LOW-OFFERS
**A few renewals come in at half the market rent, with no reason and the wrong main button**
- Type confusing. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: leasing (p22-10)
- What happens: New tenants never offered 40% or more under market: 0 of 182 letters. Renewals did in 13 of 337 (4%). Page: Ropewalk Hearing Center pays $42.44, near the $43.76 market, and offered $20.94, 54% under. The card gives no reason, and its highlighted button is 'Change asking rent', although the asking rent was untouched and at market. The likely reason in the code is that the offer is capped at what the space is worth to that business.
- Should happen: A tenant that cannot pay near the going rent should not send an LOI, or the card should say why it is so low.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 459 Vesey St, Nov 2002; 458 Post Office Sq, Feb 2001; 158 Church St, May 2003
- Steps: Load nov2002.bwsave.json and open the LOI.
- How it was checked: Compared 519 letters with market in 12 fresh games of 84 months. Then started a fresh town game on the page, bought 121 Church St and advanced one month.
- Seeds: town/50433/70433: page, $42.44 to $20.94; also Laurel Distribution $10.01 to $0.69 by script; 12 script games, hamlet and town, maps 50422-50427 and 50432-50437: new 0 of 182, renewals 13 of 337; city/50481/70481, 14 months: 1 of 5 renewals, 48% under
- Code, on purpose or not: The low offer is a rule: engine-rs/src/streetmonth.rs ~2344 renewal_for_player offers the lower of the posted rent and the worth to the tenant. The button follows any far-under rent: src/ui/panels/modals.tsx:768-813
- Fix: In src/ui/panels/modals.tsx ~803, make 'Change asking rent' the main button only when askLow is true, and add a line giving the tenant's reason, such as the most this space is worth to them
- Evidence: [picture](shots/low-offers.webp)

## NEW-OLD-PARTS
**Some new buildings by competitors carry the worn condition of the building they replaced**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: real estate pro (p02-4)
- What happens: As reported, and not tied to default. When a firm buys a building its condition is recorded; if the firm then rebuilds there, that record is not cleared, so the new building opens with it. Found in every one of 5 towns, 14 of 425 new buildings, about one in 30. Examples: 45 Cortland St, opened 2004, condition 0.32 out of 1 in 2007; 135 Trinity Pl, opened 2009, 0.27 in 2012. A buyer is asked for repairs on a new building and it is priced and let as worn.
- Should happen: A new building starts with new parts. My own warehouse, built on a vacant lot in 2011, was 90/100.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 62 State Ave, Dec 2013, bought from Szabo & Partners, a builder in default
- Steps: Load shop2013, open 62 State Ave, then View parts. Then open History.
- How it was checked: Loaded shop2013: 62 State Ave, Built 2013, Condition 28/100, worn, roof, systems and lobby due now ($276K). Then a script ran 5 fresh towns for 14 years and checked every firm's building opened since 2000 and not over 3 years old for a condition record older than its opening.
- Seeds: town/50701/70701: 109 new, 3 with the old record, 7 on cleared sites; town/50702/70702: 37 new, 2; town/50703/70703: 67 new, 1; town/50704/70704: 60 new, 4; town/50705/70705: 152 new, 4; hamlet/50701/70701, 12 yr: 30 new, 0
- Code, on purpose or not: No sign it is meant. engine-rs/src/month/buying.rs:63 writes the record, engine-rs/src/month/mark.rs:33 reads it, and engine-rs/src/month/deliveries.rs:63 notes the opening without clearing it.
- Fix: In engine-rs/src/month/deliveries.rs, where deliveredM is set, remove the lot from the firm's 'cond' map (and any running 'works').
- Evidence: [picture](shots/new-old-parts.webp)

## OWN-MARKET
**With a raised asking rent, the letter card calls your own price 'market'**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: breaker (p16-2)
- What happens: One card gives two answers. Fairley, Lindqvist & Co.'s renewal reads '18% under market net effective ($17.57)' and, in red below, 'Rent 72% below market for the full term', with 'Change asking rent' as the main button. The second line compares with market rent multiplied by the owner's own raised ask. The building page's rent tile uses the true market. It shows only when the offer is over 40% under that raised figure, so it takes a large raise: at 30% over in my own game the card read '21% vs asking', with no false warning.
- Should happen: Market should mean the same thing everywhere: what others charge, not what I ask. The card should have said about 15 to 18% below market.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. 57 Bank St and 179 Pearl St, Aug 2000
- Steps: Load saves/m7_fairley_card and read the Fairley, Lindqvist renewal card, then open 57 Bank St, look at Rent vs market, and compare it with Facts and tax.
- How it was checked: Loaded the other player's save with the Fairley card and read it. Read the code. In my own game set 183 Cortland St to 30% over and read the open renewal there.
- Seeds: player's save m7_fairley_card: 18% and 72% on one card; town/50401/70401 at 30% over: threshold not reached, no false warning
- Code, on purpose or not: nothing found that wants it. src/ui/panels/modals.tsx:768 uses the face figure, which includes the owner's setting (queries.rs:268); src/ui/panels/file/read.ts:326 uses the true market for the tile
- Fix: In src/ui/panels/modals.tsx:768, test and print farUnder against the same market net effective figure the card already shows
- Evidence: [picture](shots/own-market.webp)

## REFI-APPRAISAL-a
**Refinancing in the lender's yearly appraisal month keeps the old value, so a new loan can start in breach**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: recession (p20-5)
- What happens: If the refinance falls in the same month as the lender's yearly reappraisal, every 12 months from the old closing, the new loan is judged on the old appraisal. It happened 19 of 19 times at month 12 and never at month 13. 131 Merrow St (50101) started at 96.0% against a 92% maximum. When values have fallen the same bug helps the player. The covenant is not tested in the first year.
- Should happen: The lender should test the loan against the appraisal it was just lent on.
- First seen: recession, Radfield Roads, Town, map seed 42020, market seed 72020. Same game, Jan 2002 to Feb 2003, 471 Stone St, Capital, Loans
- Steps: Load jan2002-before-refi, refinance 471 Stone with Cordage at the maximum, then read the lender's appraisal in Capital.
- How it was checked: p20 Jan 2002 save: 471 Stone refinance form says 'New appraisal $5.52M', Cordage lent $4.61M (84%). After closing the loan reads 'Lender's appraisal $4.73M', LTV 98%, max 92%. Script refinanced buildings in 4 fresh hamlets at month 12 and at month 13.
- Seeds: hamlet/50101/70101: 5 of 5 at month 12, 0 at month 13; hamlet/50102/70102: 4 of 4, 0; hamlet/50103/70103: 5 of 5, 0; hamlet/50104/70104: 5 of 5, 0
- Code, on purpose or not: nothing found. engine-rs/src/month/playerloans.rs:183-224 uses the new appraisal only if the old one is strictly older than the new loan, so a tie keeps the old one.
- Fix: On refinance, set the holding's apprV and apprM to the new loan's appraisal, or clear them, so lender_value in engine-rs/src/month/playerloans.rs reads the new value.
- Evidence: [picture](shots/refi-appraisal-a.webp)

## SALEPAGE-b
**Package sale cap rate multiplies one month's free rent by 12, so it reads far too low**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: dealmaker (p08-11)
- What happens: p08 shows "Cap rate 5.57%, market 8.02%" in red; $16K of free rent this month is taken off as $189K a year, and without it the cap is about 8.2%. On fresh games free rent worth $3K to $21K in all left the price unchanged but cut the shown cap by 1.1 to 3.9 points. The single building sale page uses rent under contract and does not do this.
- Should happen: It should show about 8.2%, or say that free rent is taken off.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Portfolio, Package, Aug and Sep 2002
- Steps: Load pkg, Portfolio, Select all owned, Package. Compare Cap rate with total NOI over the price.
- How it was checked: Loaded p08 pkg: 5 buildings, likely price $6.89M. Node run on 5 fresh games: priced a package, then gave one lease 2 months of free rent and priced it again.
- Seeds: hamlet/51161/71161: 9.12% to 7.32%; hamlet/51162/71162: 9.90% to 8.54%; town/51163/71163: 4.40% to 3.27%; hamlet/51164/71164: 7.59% to 4.57%; hamlet/51165/71165 (one building only): 8.30% to 4.39%
- Code, on purpose or not: engine-rs/src/month/portfolio.rs:132 noi_at() uses this month's free rent times 12; Sale.tsx capAt uses contract NOI. Nothing explains the difference.
- Fix: engine-rs/src/month/portfolio.rs noi_at(): use contract_noi_yr, as the single building page does
- Evidence: [picture](shots/salepage-b.webp)

## STALE-ASK
**A listed building can fill up and be worth far more while its ask stays put or keeps falling**
- Type exploit. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: dealmaker (p08-4)
- What happens: When a listed building lets up, the ask usually goes on falling about 3% a step while the appraisal rises. 3 Milk St went from empty to full, appraisal up 28%, ask down 4%, leaving it 10% under appraisal. 13 Mill St went from empty to full, appraisal $688K to $3,397K, ask $2,154K to $2,088K. It is not every time: 136 Harbour Ave raised its ask 24% as it filled. Most cases are small gains of 5 to 15%; the big bargains are rare.
- Should happen: An owner who has just signed a tenant would raise the price or take the building off the market.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 104 Spring St, May 2006
- Steps: Load apr06, offer $560,000 on 104 Spring St, advance one month, open the deal and accept $625,000.
- How it was checked: Script on 7 seeds: followed listings whose occupancy rose by over 25 points and compared ask and appraisal month to month. Read the rule that sets the ask.
- Seeds: hamlet/50902/70902: 13 Mill St, appraisal x4.9, ask down 3%; hamlet/50903/70903: 284 Assembly St let 0 to 72%, ask $832K to $799K; hamlet/50911/70911: 6 of 7 cases ask fell 3 to 5% as appraisal rose 6 to 28%; hamlet/50913/70913: 72 Exchange Pl appraisal +17%, ask -2%; town/50905/70905: 413 Post Office Sq let 79 to 100%, ask $1,194K to $1,139K
- Code, on purpose or not: engine-rs/src/month/listings.rs:399 says so: an appraisal that has gone up 'holds the ask of an owner on its plan where it stands: it does not raise it'. The player is never told and can profit from it.
- Fix: In the listing review in engine-rs/src/month/listings.rs (around line 399) price the plan again when a lease has been signed since the last ask and the appraisal is up by more than about 10%.
- Evidence: no picture, figures above

## TAKEOVER-PRICE-c
**"Left after closing" can read minus $60M on a firm purchase that then goes through**
- Type bug. Hurt 3, often 2, job small, checker's confidence high.
- Hit by: very rich player (p12-8)
- What happens: Rothwell Capital, $352.78M: needed $245.93M, available $185.66M, box shows minus $60.27M, yet Buy firm is allowed. After closing, cash is about $0 and $112.2M is drawn on the credit line, because the bought buildings raise the credit limit. On a fresh game, Wexley & Co. showed $12.07M left. Cash was $12.07M as shown, plus $3.54M of new credit the box did not mention.
- Should happen: The box should show the real figure after closing, with the extra credit the new buildings bring, and say when you will be left with $1.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, Feb 2038, City > Competitors > Firms for sale > Rothwell Capital
- Steps: Load p12-rich/saves/feb2038.bwsave.json, open Rothwell Capital, click Calculate terms, Buy for $352.78M, read the box, then click Buy firm.
- How it was checked: Reproduced the Rothwell purchase in the engine from p12's feb2038 save, looked at that player's screenshot, and bought Wexley & Co. on a fresh page.
- Seeds: town/41012 save feb2038-rothwell: minus $60.27M shown, purchase allowed; Great City/51011/71011: Wexley shown $12.07M, true $15.61M with new credit
- Code, on purpose or not: Nothing found that explains it to the player. src/ui/panels/TakePrivateDesk.tsx, BuyFirmConfirm, prints purse less need and ignores the credit the bought buildings add.
- Fix: In BuyFirmConfirm show cash after closing, credit line drawn and credit left, using the limit after the purchase.
- Evidence: [picture](shots/takeover-price-c.webp)

## WALKAWAY-a
**Hand back buildings and the same lender lends again next month; the debt cleared is never taxed**
- Type exploit. Hurt 3, often 2, job medium, checker's confidence high.
- Hit by: recession (p20-2)
- What happens: In all 4 markets where buildings went back, Cordage signed a new loan the next month, 8 to 13 points of price smaller and 0.2 to 1.6 points dearer than before. So there is a price: each hand-back stays on record 10 years and fades, and three close the ordinary banks. But the lender that took the loss has no memory of its own beyond a cut in relationship score, and its row still advertises 89%. On the player's save the two debts were $1.44M above the buildings' tax cost, and no tax was charged; a sale at that price would have been taxed. The $209K cost is simply the equity left, which is how a loan without recourse should work.
- Should happen: Losing two buildings should cost more than a rounding error. The lender that lost the money should refuse me for years, and forgiven debt should have a tax effect or a line saying why not.
- First seen: recession, Radfield Roads, Town, map seed 42020, market seed 72020. Same game, Jan 2002 to Oct 2005, 471 Stone St and 248 Tremont Ave, Capital, Lenders
- Steps: Load jan2002-before-refi, refinance with Cordage at the maximum, play to Jan 2005 and give deeds in lieu of foreclosure. Or load jan2005-keysback, play on, and read Cordage's row in Capital, Lenders.
- How it was checked: Page: fresh Town, map 50201, market 70202, two loans in default to Cordage. Gave back 113 Ropewalk and 92 Exchange Pl, advanced one month, opened Capital, Lenders: Cordage read max LTV 89%, Lending 'Yes', 'Solid'. A script on 5 markets bought and refinanced with Cordage, stopped paying, handed back what defaulted and asked Cordage for a new loan the next month. I also gave back the two buildings in the second player's Jan 2005 save.
- Seeds: town/50201/70201: 2 back, Cordage 89% at 8.66% before, 76% at 9.63% a month after, signed $703K; town/50201/70202: 2 back, 89% at 6.69% before, 79% at 6.86% after, signed $302K; page run also open next month; hamlet/50202/70203: 1 back, 85% at 6.26% before, 77% at 7.88% after, signed $2.24M; hamlet/50202/70204: 2 back, 79% at 8.36% before, 70% at 8.98% after, signed $194K; town/50203/70205: no loan defaulted, so no test
- Code, on purpose or not: month/playerworkout.rs:535 deed_in_lieu records the event and cuts the relationship by 12 and 8; no tax is worked out. LENDING_REALISM_STUDY.md:110 notes one hand-back costs 0.25 to 0.6 points as a fact. Nothing found that says the same lender should lend again at once or that the tax is waived, and the page does not mention tax.
- Fix: Have product_open in engine-rs/src/month/playerquote.rs refuse a lender that lost money on you for some years (the event must record the lender). In playerworkout.rs deed_in_lieu, tax the debt above the building's tax cost as a sale at that price, and say so in the confirm box in PropertyDesks.tsx.
- Evidence: [picture](shots/walkaway-a.webp)

## BOOKS-c
**Books show a "Your fund" loss from the first day, before any fund exists**
- Type bug. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: words and layout (p23-11)
- What happens: On day one Books say NOI +$4,017 and "Your fund" -$4,017, net $0. There is no fund. The line stays in the 2000 list all year. It needs inherited buildings: the game that began with none did not show it. Small sum, but it is the first thing on the page.
- Should happen: A new game should have no fund line.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Capital, Books, Net worth change, Jan 2000. City, Record, What made it, Jan 2001.
- Steps: New game with 4 inherited buildings. Open Capital, Books before moving a month.
- How it was checked: Town 51101/71101, $20M, 4 inherited buildings: opened Capital, Books in Jan 2000 before advancing, and again in Apr 2000.
- Seeds: town/51101/71101, 4 inherited: -$4,017; town/51103/71103, none inherited: no such line
- Code, on purpose or not: engine-rs/src/month/nwwhy.rs: the FUND line is whatever is left over after the others, so opening month rent that was never paid in lands there.
- Fix: engine-rs/src/month/nwwhy.rs split(): book no NOI in the opening month, and leave the fund line at 0 when there is no fund
- Evidence: [picture](shots/books-c.webp)

## FUND-FNF
**Friends' money paid back still counts as 'In your deals' until the whole fund is wound up**
- Type bug. Hurt 2, often 3, job medium, checker's confidence high.
- Hit by: fund manager (p07-6)
- What happens: After $4.95M went back to them, the page still says 'In your deals $4.95M, Available $53K'. It frees only when the fund settles, back to $5.00M. The player's save shows $9,000 available and says 'They have more in January', which is false for friends' money: three Januaries passed and nothing came free. Competitors get the same money back as it is repaid. The harm is limited while only one fund can run at a time, but it caps the next raise and the page's figure is wrong.
- Should happen: Money paid back should be free to raise again, and the sentence should give the real reason.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Jan 2002 to Jul 2008, Capital, Investors, Next fund and Friends and family money
- Steps: Load saves/jan2003b.bwsave.json (it is January) or saves/feb2008.bwsave.json, open Capital, Investors, read Next fund, then scroll to the bottom.
- How it was checked: Page, fresh hamlet 50602/70602, $5M start: called the whole fund and distributed $5.10M the same month, $4.95M of it to investors. Read Friends and family money. Harness repeated it on five maps and followed it to the next January and to the wind-up. Loaded the player's feb2008 save.
- Seeds: hamlet/50602/70602: $53K of $5M free after payback and next January, $5.00M at wind-up; hamlet/50603/70603: same; hamlet/50604/70604: same; town/50609/70609: same; town/50610/70610: same; player save p07 feb2008 (page): $9.99M in deals, $9,000 available
- Code, on purpose or not: engine-rs/src/month/fundraise.rs ff_available counts the full commitment until the fund is settled; engine-rs/src/month/investors.rs in_funds frees a competitor's as it is repaid. The January sentence is in engine-rs/src/actions/fund.rs fund_raise_quote. CAPITAL_RAISING_PLAN.md says the network grows as you return money to it.
- Fix: In engine-rs/src/month/fundraise.rs ff_available, take capital already returned off the commitment, as investors.rs in_funds does for competitors. In actions/fund.rs fund_raise_quote, drop 'They have more in January' when the shortage is friends' money.
- Evidence: [picture](shots/fund-fnf.webp)

## FUND-QUIET
**The card that ends your fund leaves out its multiple, yearly return, fees and your promote**
- Type missing. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: fund manager (p07-12)
- What happens: The card gives size $3.00M, called $934K, paid back to all owners $1.43M and to investors $1.29M. It does not give the 1.53x multiple, the yearly return, the fees or the $44K promote earned, which are the results of five years' work. By the code, a yearly vote that passes writes nothing; I did not watch for this on the page. While a fund runs, the Funds page shows its return, multiple, fees, promote, pace and next vote date, and a finished fund keeps its paid-out multiple (DPI) there, so the gap is the ending, not the whole life.
- Should happen: A short yearly note with the fund's return, what investors think of it and whether they would come back, and an end card with the multiple, yearly return, fees and promote.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. 2000 to 2001, 2008 to 2009, 2012 to 2014, and the end cards in Jun 2009 and Oct 2014
- Steps: Load saves/sep2014.bwsave.json, press Advance 1 mo and read the card.
- How it was checked: Page, fresh hamlet 50607/70607: ran a fund to its end in Aug 2005 and read the card. Read the code for the yearly vote, and the Funds page for what can be looked up.
- Seeds: hamlet/50607/70607 (page): 1.53x fund, card shows no multiple, return, fees or promote
- Code, on purpose or not: Card rows are in src/ui/panels/MoneyCards.tsx about 92-101. engine-rs/src/month/fund.rs tick_fund writes nothing for a passed vote. Nothing found saying it is meant.
- Fix: In src/ui/panels/MoneyCards.tsx, add multiple, yearly return, fees and promote rows to the fund end card. Check first that the settled fund still holds the return and fees.
- Evidence: [picture](shots/fund-quiet.webp)

## HISTORY
**The firm's History lists deals and milestones but not lost tenants or loan paydowns**
- Type missing. Hurt 2, often 3, job small, checker's confidence medium.
- Hit by: lazy player (p10-8)
- What happens: The firm's History holds the founding, purchases, sales, building work, lender marks, milestones and market shocks. Loan tests, automatic paydowns, renewed loans and big tenants lost are never in it, so a player who only holds buildings sees blank decades. It is minor: the same page has net worth and rank for every year, and each building has a full log of tenants.
- Should happen: The history should hold the events that hurt or changed the firm, so someone who skipped years can see what happened.
- First seen: lazy player, Quinford Reach, Hamlet, map seed 41010, market seed 71010. Hamlet, map 41010, market 71010, Oct 2024; City, Record, History
- Steps: Load oct2024. City, Record, scroll to History.
- How it was checked: Page: opened the player's Oct 2024 save, City, Record: nothing between Feb 2002 and Oct 2024. Then my own Town 50517/70517 game, Feb 2003: History held the founding, 4 purchases and one milestone. In those 3 years 113 Milk St had fallen from 100% to 33% let, which only that building's own History showed. Read the code for what is listed.
- Seeds: town 50517/70517: 3 years, 1 milestone and 4 purchases only; player's hamlet 41010/71010 save: blank Feb 2002 to Oct 2024
- Code, on purpose or not: Nothing found that says why these are left out (FirmTimeline.tsx).
- Fix: In FirmTimeline.tsx add lines from the building logs for a tenant over 10% of rent leaving or failing, and for each loan paydown or default.
- Evidence: no picture, figures above

## LENDER-NOTES-b
**A lender with a loan for sale is listed as "Not selling" just below**
- Type confusing. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: words and layout (p23-10)
- What happens: Alden Savings & Trust offers its loan on 212 Court St for $2.19M with a Buy button. Under "Likely sellers" on the same page Alden reads pressure 0, "Not selling", as do all the other lenders in view. The column means a forced sale: the note says Alden "does not have to sell". The words still contradict the offer above.
- Should happen: The lender with a loan up for sale should say so, and a list of likely sellers with none in it should say 'None'.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Market, Loans, Aug 2001.
- Steps: Load 05-aug2001, open Market, then Loans.
- How it was checked: Loaded p23 05-aug2001 and opened Market, Loans.
- Seeds: p23 05-aug2001 save: Alden selling and "Not selling"
- Code, on purpose or not: src/ui/panels/NotesPage.tsx:142 shows only the outlook for forced sales; the page does not say so.
- Fix: src/ui/panels/NotesPage.tsx l.142: say "No forced sales", and "1 for sale now" where a loan is offered
- Evidence: [picture](shots/lender-notes-b.webp)

## LOWDEBT-a
**In a Great City about four in ten low debt firms carry far more debt than their target**
- Type unrealistic. Hurt 2, often 3, job medium, checker's confidence medium.
- Hit by: rival watcher (p21-5)
- What happens: Osgood Property Trust in Dec 2024: loan to value 25% against a 9% target, cash $0, NOI $168.55M a year, no distributions ever. It is inside its own printed 50% maximum. In six Great City saves 29 of 69 low debt firms were more than 10 points over target, about half of them with $0 cash. In towns and hamlets it almost never happened, and in my own seeds the median was usually near target. So it is true of Great Cities, not of every game or every firm.
- Should happen: A 9% target firm sits near 9%, keeps some cash, and pays its investors something once it earns $70M a year.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, every year. City, Competitors, Osgood Property Trust, Mandate and finances
- Steps: Load dec2024 save, open Osgood Property Trust, Mandate and finances. Compare Strategy with LTV, Cash and Distributions to date.
- How it was checked: Compared debt with target for every firm with a target of 20% or less in the player saves and my seeds, and looked at Osgood in Dec 2024.
- Seeds: Great City saves p02 3 of 8, p05 3 of 7, p07 7 of 16, p09 6 of 15, p19 7 of 17, p21 3 of 15 over target; town and hamlet saves: about 0, except p22 2 of 2; city/51003/71003: median 17% against a 2% target; town/51006/71006: median 18% against 11%
- Code, on purpose or not: Partly the rules: purchases may borrow up to the maximum, and only spare cash above the reserve pays debt down. engine-rs/src/month/payout.rs gives this kind of firm (cross border) no distributions (_ => 0.0).
- Fix: Size purchase borrowing to the target, not the maximum, in engine-rs/src/month/room.rs, and give cross border and family firms a yearly payout in payout.rs.
- Evidence: [picture](shots/lowdebt-a.webp)

## NARROW-a
**At 1280x720 the Leasing Vacant list can run past its frame, and tab counts do not match lists**
- Type ugly. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: words and layout (p23-5)
- What happens: On p23 the Vacant rows and the Hire broker button run outside the frame. In my game, with shorter rows, the table fitted, so it depends on what the rows hold. The counts are off in both: p23 "Vacant 5" lists 9 rows and "Expiring 1" counts 12 months over a 3 year list; mine said "Vacant 2" over 6 rows, 4 of them with 0 sf empty.
- Should happen: The table should fit its frame and the number on the tab should be the number of rows it opens.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Leasing, Vacant and Expiring, Oct 2002. The counts were also wrong in Jan 2000. At 1920x1080 the table fits.
- Steps: Load 09-oct2002, set the window to 1280x720, open Leasing, click Vacant, then Expiring.
- How it was checked: Loaded p23 09-oct2002 at 1280x720 and opened Leasing, Vacant and Expiring. Did the same in my town 51101/71101.
- Seeds: p23 09-oct2002 save: overflows; town/51101/71101: fits; counts wrong
- Code, on purpose or not: src/ui/panels/LeasingPage.tsx:163-164 counts buildings with empty space, but the list shows every building. Nothing found that explains it.
- Fix: src/ui/panels/LeasingPage.tsx: list only buildings with empty space, make the count and list cover the same period, and let the table scroll sideways
- Evidence: [picture](shots/narrow-a.webp)

## NARROW-e
**On a building's refinance card the declined lenders table is cut off at 1600x900**
- Type ugly. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: heavy borrower (p04-12)
- What happens: The table runs past the card: "Points" is cut to "Poi" and the reasons for refusal stop mid sentence ("On-time payments"). The reason is what the player opened the list for. The same table under Capital, Debt wraps properly.
- Should happen: The reason should wrap inside the box, as this is where a borrower in trouble learns what to do.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Jan 2013, 95 School St, Manage debt, Refinance
- Steps: Load jan2013b, open 95 School St, Manage debt, Refinance, Show 14 declined.
- How it was checked: Loaded p04 jan2013b, 95 School St, opened refinance and Show declined at 1600x900. Compared with Capital, Debt, Refinance in my own game.
- Seeds: p04 jan2013b save: cut off; town/51101/71101, Capital, Debt: wraps properly
- Code, on purpose or not: nothing found
- Fix: the building page's refinance table: let the reason column wrap, as RefiDesk.tsx does under Capital
- Evidence: [picture](shots/narrow-e.webp)

## OVERASK-c
**Owners in loan trouble refuse, or name a price typically 20 to 60% over appraisal**
- Type unrealistic. Hurt 2, often 3, job medium, checker's confidence medium.
- Hit by: recession (p20-7)
- What happens: Of about 330 approaches 10 to 63% were refused, depending on the seed. Of about 170 that named a price, the typical one was 20, 26, 49, 53, 26, 25 and 60% over appraisal. Some do sell cheap: the lowest tenth ran from 63% under to 7% over. Example: 48 Norbury St owes $523K, appraised $1,334K, asks $2,039K. A borrower on watch who owes little has no need to sell, so part of this is fair. The AT RISK list gives no hint of it.
- Should happen: Trouble should make a price fall. A seller tagged MOTIVATED should start near the appraisal and cut the price as months pass.
- First seen: recession, Radfield Roads, Town, map seed 42020, market seed 72020. Same game, Dec 2002 and Aug 2007, Market, For sale, Distressed
- Steps: Load aug2007, open Market, Distressed and read the 'vs appraisal' column. Load dec2002 and ask the owner of 190 Commonwealth Ave for a price.
- How it was checked: Script on 7 seeds: approached unlisted owners whose loans were in trouble (watch or workout) and compared the price named with the appraisal.
- Seeds: hamlet/50902/70902: 47 asked, 53% refused, typical +20%; hamlet/50903/70903: 26, 38%, +26%; hamlet/50904/70904: 10, 10%, +49%; hamlet/50906/70906: 52, 54%, +53%; town/50905/70905: 58, 33%, +26%; hamlet/50911/70911: 64, 63%, +25%; hamlet/50913/70913: 76, 54%, +60%
- Code, on purpose or not: The owner's own words give the reason ('It was worth more a while back, and it will be again. That's my price.'), from engine-rs/src/month/stance.rs. Nothing found that says a loan in trouble should leave the price unchanged.
- Fix: In engine-rs/src/month/stance.rs let the price an owner names fall toward the loan balance or the broker's price once its loan is in workout or near its due date.
- Evidence: no picture, figures above

## RECORD-STEPS-b
**Investors ignore how your running fund is doing until it is wound up**
- Type unrealistic. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: fund manager (p07-8)
- What happens: Fund I shows 0.90x and -5.3% a year, yet the score is 0.4 and has no fund line. In the harness the score and the $2.10M offer for the next fund were the same whether the running fund was worth $0.04M or $4.89M on $2.43M called. Buildings sold by the fund do count, and so do your own buildings held 2 years or more, so only unsold fund buildings go unseen. The page does not say this.
- Should happen: The first thing an investor asks is how the present fund is doing. A good one should help the record and a losing one should shrink or stop the next raise before it is sold.
- First seen: fund manager, Langworth Neck (Great City, young town), firm Fundmanager Partners. Map seed 41007, market seed 71007. Jan 2004 to Jan 2006, then Feb to Jul 2012, Capital, Investors
- Steps: Load saves/jan2006.bwsave.json and saves/feb2012.bwsave.json. On each, open Capital, Investors and compare the fund's IRR and TVPI with the Score.
- How it was checked: Page, fresh town 50608/70608, Mar 2003: compared the Funds table with Reputation. Harness on three maps: changed a running fund by hand to be almost worthless, or twice as rich, went past the next quarter and read the score and the offer for the next fund.
- Seeds: hamlet/50604/70604: fund worth $2.44M, $0.04M or $4.89M: score -1.5 and $2.10M offer each time; hamlet/50607/70607: $1.38M, $0.01M or $2.32M: score 0.3 and $2.10M each time; town/50608/70608: $2.91M, $0.01M or $5.73M: score 0 and $2.10M each time
- Code, on purpose or not: Partly meant: FUND_SYSTEM_PLAN.md:152 'They judge record and size only', and CAPITAL_RAISING_PLAN.md about 555 says marked holdings don't count. But the game does mark the player's own held buildings, and the page never tells the player. engine-rs/src/month/reputation.rs player_evidence reads finished funds only.
- Fix: Smallest: a line in the Reputation part of src/ui/panels/SyndicateDesk.tsx saying a running fund counts when it is wound up. The fuller cure is one marked line for the live fund in reputation.rs player_evidence.
- Evidence: [picture](shots/record-steps-b.webp)

## SLIDER-STEP
**The counter's rent slider moves in 25 cent steps and starts off the tenant's offer, coarse for cheap space**
- Type confusing. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: leasing (p22-12)
- What happens: The rent slider moves by $0.25. On an $8.47 offer it sits at $8.41. On a $3.35 offer the choices are $3.46, $3.71 and $3.96; asking for $4 gives $3.96. That is about 7% a step at $3.35 and 3% at $8.47, but only about 1% at $20. There is no box to type an exact rent.
- Should happen: I should be able to ask 3 to 5% more on any building.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 19 Cooperage Rd, Feb 2002
- Steps: Counter any shed renewal near $3/sf and move the rent slider one step.
- How it was checked: Opened counters on the page at rents of $8.47 and $3.35 and moved or typed the rent.
- Seeds: town/50401/70401: $8.47 offer, slider at $8.41; player's save, Saltmarsh at 94 Market St: $3.35 offer, steps $3.46, $3.71, $3.96
- Code, on purpose or not: LoiNegotiate.tsx:287 sets step 0.25 for every rent; no reason given
- Fix: In LoiNegotiate.tsx:287, use a step of about 1% of the offer (at least 1 cent), start the scale so the offer falls on a step, and let the rent be typed
- Evidence: no picture, figures above

## START-HERE-b
**Start here says buy 3 yr or more of lease left, but the list cannot filter on it**
- Type missing. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: first ten minutes (p13-9)
- What happens: The filters are type, price, min cap, affordable, area and min GSF. None covers lease years, though the first advice in the game asks for them. The list does have a WALT column, and only 27 buildings were for sale, so a player can read it by eye. It matters more in a Great City, which had 421 listings.
- Should happen: The page should let you ask for what Start here tells you to buy.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Great City, map 42313, market 72313, Jan 2000, Market, For sale
- Steps: Load t4_start, Market, More filters.
- How it was checked: Town 51103/71103: opened Market, For sale, More filters and read every control.
- Seeds: town/51103/71103: 27 listed, no lease filter; greatcity/51104/71104: 421 listed, not checked for the filter
- Code, on purpose or not: nothing found
- Fix: src/ui/panels/MarketPage.tsx More filters: add a "Min WALT" choice
- Evidence: [picture](shots/start-here-b.webp)

## TAKEOVER-PRICE-b
**Nobody ever bids against you for a whole firm, even one offered at a deep discount**
- Type missing. Hurt 2, often 3, job medium, checker's confidence high.
- Hit by: raider (p09-5)
- What happens: True in code: the only answers are accept or refuse, and no other buyer is ever compared with your offer. This overlaps the known point that no competitor buys a whole firm. It matters more here because of the hidden low floor for firms in default.
- Should happen: Buying a whole company should be the biggest fight in the game: at least one rival bidder now and then, and a healthy owner who wants more than net worth.
- First seen: raider, New Mardale, Great City, map seed 41009, market seed 71009. Great City, map 41009, market 71009, Jan and Apr 2000, Apr 2003. City, Competitors, Firms for sale
- Steps: New game with these seeds. City, Competitors, Firms for sale, Vance Realty Trust, Take private, Calculate terms, Buy for $9.87M, Buy firm.
- How it was checked: Read the offer path and the monthly take-private code, and watched for any other bidder while testing offers in 6 seeds.
- Seeds: town/51002, 51004, 51006 and hamlet/51007, 51009, 51010: no rival bid on any offer
- Code, on purpose or not: No comment found on rival bidders. engine-rs/src/actions/takeprivate.rs, offer_take_private, has no rival bid.
- Fix: In offer_take_private, let one competitor with enough cash and credit top an offer that is well under net worth, once.
- Evidence: [picture](shots/takeover-price-b.webp)

## VALUE-LIST-b
**A building's Facts drawer gives a second NOI, cap rate and appraisal that differ from its page**
- Type confusing. Hurt 2, often 3, job small, checker's confidence high.
- Hit by: first ten minutes (p13-7)
- What happens: Page: NOI $888K, 9.21% cap, appraisal $11.48M, 16.0% below. Facts: NOI $861K, 8.9% cap, "Appraised value $11.64M" and, lower in the same drawer, $11.48M, 17% below. Taxes are $161K in one place and $133K in the other: one uses the seller's tax bill, the other the bill after a sale. The gaps are small, 1% to 3%, but nothing says why there are two.
- Should happen: One building, one month, one appraisal and one going-in cap rate.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Great City, map 42313, market 72313, 237 Church St. Town, map 42013, market 72013, 295 Exchange Pl. Both Jan 2000.
- Steps: Load t4_start, open 237 Church St, press Facts, compare Valuation and Income with the page behind.
- How it was checked: Town 51101/71101: opened 49 Jarvis St, a listed building, then its Facts drawer.
- Seeds: town/51101/71101, 49 Jarvis St: $888K and $861K; $11.48M and $11.64M
- Code, on purpose or not: src/ui/panels/PropertyOverview.tsx:555-585 ValuationSection uses the seller's taxes beside a total worked out on the buyer's. No note on the page.
- Fix: src/ui/panels/PropertyOverview.tsx ValuationSection: use the same after-sale tax and NOI as the offer page
- Evidence: [picture](shots/value-list-b.webp)

## WORKS-LINES
**A part's gain changes when another part is started, sometimes from loss to gain, and nothing says why**
- Type confusing. Hurt 2, often 3, job medium, checker's confidence high.
- Hit by: fixer (p06-5)
- What happens: Each part is priced on the building as it will be after work under way, so starting one lifts the others, typically by $4K to $12K. In 84 of 2,112 pairs (4%) the sign flips. The sum is consistent, since parts are worth more together, and the player's hand sums matched the appraisal. The fault is only that the page does not say it, nor show the parts that pay together.
- Should happen: One part should not flip from loss to gain because of the order you click, and the row that says parts pay for themselves should hold only parts that do.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. 41 Federal St, Sep 2002; 263 Falby Ave, Jul 2007; also 401 Assembly St, 1 Anchor Ln and 510 State St. View parts and the appraisal table
- Steps: Load sep2002 from my saves folder, open 41 Federal St, View parts, read Systems, start the lobby, read Systems again.
- How it was checked: Fresh Town, map 50701, market 70701, 37 Front St, Jan 2000: Systems 'Gain after cost $31K', Roof $31K, Facade loss $60K. Started the lobby: Systems $57K, Roof $40K, Facade loss $49K, with the same costs and the same rent gains. Script: every pair of parts on all listed buildings in 5 towns.
- Seeds: town/50701/70701: 23 flips in 444 pairs; town/50702/70702: 7 in 348; town/50703/70703: 5 in 312; town/50704/70704: 30 in 516; town/50705/70705: 19 in 492
- Code, on purpose or not: engine-rs/src/actions/dev.rs:1224-1226 prices each job with those under way counted. engine-rs/src/month/dealview.rs:85-130 (works_on) picks the best set of parts for the appraisal. Neither is told to the player.
- Fix: In Bench.tsx WorksLever add a line under the parts with the best set, its cost and its gain, from works_worth in dealview.rs, and mark which parts are in it.
- Evidence: [picture](shots/works-lines.webp)

## ASK-SPIKE
**Raising all asking rents for one month lifts some renewal letters; a big rise loses others**
- Type exploit. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: timing exploits (p15-2)
- What happens: Half true. A renewal letter is written against that month's asking rent and keeps its terms after the ask is put back. On the fresh game Amara's Deli went from $17.58 to $22.85, but Mayhew moved only from $10.37 to $10.46, Quintanilla did not move, and Lightfoot and Tannery gave notice instead of writing. Over 6 towns (68 letters) a 10% rise lifted total rent in every town, by 0.1 to 5.8%, and lost 1 letter. A 30% rise gave -12.5% to +10.1% and lost 7 letters. A 50% rise gave -9.9% to +12.8% and lost 8. So the claim that full buildings lose nothing by it is wrong at 30% or more. What is left is a small, almost free gain at about 10%, for changing the ask each month and changing it back.
- Should happen: see the fix
- First seen: timing exploits, Pemberton Trust (firm) on Presdale Neck. Random city, Town, Young town, map seed 42015, market seed 72015. 
- Steps: 
- How it was checked: Fresh town: from the same save advanced one month at market and again at 30% over. By script in 6 towns I set asking rents 10%, 30% and 50% up for the month letters were written, and compared total rent if all were signed.
- Seeds: town/50301/70301, +30%: one large rise, two tenants gave notice instead; town/50331/70331: +10% gives +5.8%, +30% gives +10.1%, +50% gives +12.8%; town/50332/70332: +2.6%, -12.5%, -8.6%; town/50333/70333: +0.1%, -5.5%, -9.9%; town/50334/70334: +4.2%, +2.6%, +7.2%; town/50335/70335: +2.6%, +4.0%, +5.1%; town/50336/70336: +3.0%, +2.8%, +0.8%
- Code, on purpose or not: Judging a renewal against the posted ask is meant: engine-rs/src/month/streetmonth.rs:2337-2344 and ECONOMY.md about 3614. That a one-month ask sets the letter for good is not discussed.
- Fix: In renewal_case and letter_post (engine-rs/src/month/leasedesk.rs:374-398) use the average ask of the last six months instead of this month's.
- Evidence: [picture](shots/ask-spike.webp)

## CREDITOR-CLOCK
**One month with cash at zero or above restarts the creditors' six-month countdown**
- Type exploit. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: bad player (p11-10)
- What happens: True and exact: the count goes to 0 in any month that ends with cash at zero or more, even $71, and the 24-month limit that ends the game is reset the same way. In all 5 fresh markets the count never passed 4 while cash touched positive every fifth month, and nothing was taken. In the fifth market the months at the end stayed below zero and creditors then took all 3 buildings. It does not stop lenders: missed loan payments still open default files on their own clock, so it delays creditors rather than saving a firm.
- Should happen: One month at $71 with payments missed is not a recovery. The clock should run on, or pause, until the firm is really clear.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, Feb to Nov 2011
- Steps: Load p11-badplayer/saves/feb2011.bwsave.json, decline or postpone every card, advance nine months and read the open items.
- How it was checked: Replayed the player's Feb 2011 save by script: cash $127 in May and $71 in Sep each put the count back to 0, and the first seizure came in Mar 2012. Then 5 fresh markets where cash sat about $400K below zero and was above zero one month in five. No page run of my own for this one.
- Seeds: town/50201/70201: count 1 to 4, then 0, three times over, nothing taken; town/50201/70202: same, nothing taken; hamlet/50202/70203: same, nothing taken; hamlet/50202/70204: same, nothing taken; town/50203/70205: same until cash stayed below zero 6 months, then 3 taken
- Code, on purpose or not: month/insolvency.rs insolvency_month sets both counts to 0 when cash is at or above zero. The Primer says 'From month 6' and '24 months in a row', which hints at a straight run but never says one good month restarts the six. No document found that defends or rejects it.
- Fix: In engine-rs/src/month/insolvency.rs insolvency_month, lower insolventMs by one in a month at or above zero instead of setting it to 0. Or say in the Primer that one month above zero restarts the count.
- Evidence: no picture, figures above, [save](saves/creditor-clock.bwsave.json.gz)

## DEAD-FUNDS-c
**A firm with no buildings and in default is still shown raising tens of millions**
- Type confusing. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: rival watcher (p21-9)
- What happens: Tallow Lane, no assets, minus $66K of cash, 7 months in default and with a fund that ended in 2010, shows "Raising $88.36M, since May 2019". The money cannot arrive: a raise cannot close while the firm is in default, and one in default cannot start one. So it is a stale line rather than free money. It is rare in small towns: 12 firm months across 8 seeds. Funds past their end can start a raise, which is the odder part.
- Should happen: A firm in default or with a fund past its last extension cannot start raising.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Dec 2019 and Jun 2020. City, Competitors, Tallow Lane Partners
- Steps: Load dec2019-tallow-broke save, open Tallow Lane Partners.
- How it was checked: Looked at Tallow Lane Partners in Dec 2019, read the raise rules and counted firm months that were both in default and raising in 8 seeds.
- Seeds: Great City/42021 save dec2019: Tallow Lane, in default 7 mo, raising $88.36M; town/51002/71002: 9 firm months; hamlet/51005/71005: 1; hamlet/51007/71007: 2; town/51001, 51004, 51006, 51008 and city/51003: 0
- Code, on purpose or not: engine-rs/src/month/firmentry.rs, maybe_successor_funds, blocks starting and closing a raise in default but does not cancel one under way and never checks for an ended fund. CompetitorCards.tsx prints the line regardless.
- Fix: In maybe_successor_funds cancel a running raise when the firm goes into default, and start none once a fund is past its last extension.
- Evidence: [picture](shots/dead-funds-c.webp)

## DEAR-LOANS
**Pension funds and insurers with unused bank credit ask you for small loans at 11 to 13%**
- Type unrealistic. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: rival watcher (p21-12)
- What happens: Beckwith Mutual Life asked for $475K at 12.98% with about $7.2M of unused credit; Braddock Employees' Pension Fund asked for $600K at 10.95% with $18.7M. In my seeds such asks came up in 2 of 8: 6 of 15 requests in one town (Garrison, $325K at 12.68% with a $1.06M line) and 11 of 16 in one hamlet, where most had little unused credit. So it is real but depends on the game.
- Should happen: Institutions borrow from banks or insurers. Requests to a small private lender come from small builders and owners in need, as with Lindqvist Building Co. in Jul 2015.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Jun 2000. Market, Loans, Loan requests
- Steps: Load jun2000 save, open Market, Loans.
- How it was checked: Looked at p21's Jun 2000 loan requests, checked those borrowers' unused credit, and listed every request by borrower type in 8 seeds.
- Seeds: Great City/42021 save jun2000: 2 of 2 requests; town/51004/71004: 6 of 15; hamlet/51007/71007: 11 of 16; town/51001, 51002, 51006, 51008, city/51003, hamlet/51005: none
- Code, on purpose or not: engine-rs/src/month/privatecredit.rs, rival_needs_private (about lines 80-107): any firm short of cash may ask. It never checks unused credit or the kind of firm.
- Fix: In rival_needs_private return false when the firm's unused credit covers the loan it wants.
- Evidence: [picture](shots/dear-loans.webp)

## EMPTY-ADVICE-a
**An empty floor worth $0.00/sf to tenants still gets the advice to lower the rent**
- Type confusing. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: fixer (p06-7)
- What happens: True that the worth stays $0.00 whatever the rent, so the sentence gives no usable cause. 'Changes nothing' is too strong: expected takers rose from 0.1 to 0.2 at 20% off and 0.5 at 40% off. In fresh towns 9 of 65 'too expensive' readings had a worth of $0.00. In a separate look at 11 vacant spaces, 8 got the advice and for 7 of those a 40% cut would have brought at least a likely tenant, so the advice is usually fair.
- Should happen: If the floor is wrong for the tenants looking, say what is wrong, such as size or type, and offer a cure like pre built suites or a broker. Do not advise a rent cut that cannot help.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. 311 Harbour Ave, Feb 2001 to Aug 2002, Leasing. Also a small strip at 401 Assembly St, Aug 2002
- Steps: Load apr2001 from my saves folder, open 311 Harbour Ave, Leasing, set the office to 20% and then 40% under and press Set asking rent each time.
- How it was checked: Loaded apr2001, 311 Harbour Ave, Asking rent: '17 tenants seeking office, 3 fit, under 1 would sign. $13.10/sf too expensive: worth $0.00/sf to the typical tenant, your asking rent needs $13.08. Lower the rent or offer free months.' Read the same figures at market, 20% off and 40% off by script. Then 16 buildings held 4 years in each of 5 fresh towns, vacant space read twice a year.
- Seeds: town/50701/70701: 0 of 12 'too expensive' readings at $0.00; town/50702/70702: 1 of 6; town/50703/70703: 1 of 24; town/50704/70704: 4 of 13; town/50705/70705: 3 of 10
- Code, on purpose or not: src/ui/panels/file/read.ts:115-126 outlookWhy always ends 'Lower the rent or offer free months.' with no case for a worth of zero.
- Fix: In read.ts outlookWhy, when worth is about zero, say that the tenants who fit get no value from this location or space at any rent, name what drives it, and drop the rent advice.
- Evidence: [picture](shots/empty-advice-a.webp)

## FUND-DEFAULT
**Friends and family offer their full money for a new fund while your loans are in default**
- Type unrealistic. Hurt 2, often 2, job medium, checker's confidence high.
- Hit by: bad player (p11-9)
- What happens: With 1 of 4 or even 3 of 4 loans in default the offer was the full $1.00M, the same as on day one, in 5 of 6 games, and the page shows 'Firm: 3 defaults' beside a $1.00M raise and $1.00M available. In the town game the fund closed with 2 loans still in default. A default is not free: once it costs a lender money or a building is lost the score falls, and three of the six firms were Toxic by the time I last read them, with no fund. A Questioned firm is also offered friends' money uncut, by the code; I did not run that case.
- Should happen: A bad record should shrink the offer, and nobody should back a new fund while a mortgage is in default.
- First seen: bad player, Harrport, Hamlet, map seed 41011, market seed 71011. Hamlet, map 41011, market 71011, Jul 2007, Capital, Investors
- Steps: Load p11-badplayer/saves/jan2007.bwsave.json and open Capital, Investors.
- How it was checked: Harness, six fresh games with $1M: bought 2 to 4 buildings with loans, then ran out of cash (set by hand) until a loan went into default, gave the firm $60K and asked for a fund. Loaded the town case on the page. The player's jan2007 save: score -6.1, a $1.00M fund within reach, refused then only for lack of cash.
- Seeds: hamlet/50602/70602: 1 of 4 loans in default, full $1.00M offered, fund closed after the default had ended; hamlet/50603/70603: 1 of 2 in default, full $1.00M offered, run stopped before closing; hamlet/50604/70604: 1 of 4 in default, full $1.00M offered, later Toxic and no fund; hamlet/50605/70605: 1 of 2 in default, full $1.00M offered, later Toxic and no fund; hamlet/50606/70606: default came later, already Toxic at -59.1, no offer; town/50608/70608: 3 of 4 in default, full $1.00M offered, closed with 2 still in default
- Code, on purpose or not: Friends' money for a weak record is meant (CAPITAL_RAISING_PLAN.md band table: Questioned gets it only from people made whole before, at $0.50 per $1). Nothing found that means a loan in default is ignored: engine-rs/src/actions/fund.rs fund_raise_quote has no such test, and investors.rs open_sources leaves friends open and uncut at Questioned.
- Fix: In engine-rs/src/actions/fund.rs fund_raise_quote, refuse while any of the firm's loans is in default and say so, with the same test at closing in fundraise.rs close_fund_raise.
- Evidence: [picture](shots/fund-default.webp), [save](saves/fund-default.bwsave.json.gz)

## LENDER-NOTES-a
**Lending standards shows a note up to two years old, written as if it were happening now**
- Type confusing. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: recession (p20-10)
- What happens: In Jan 2006 it reads "Tight, unchanged from a year ago", then "Apr 2004: Cordage Debt Partners is making smaller loans: 50.3% of its loans are at risk". The table below says Cordage has been lending again since Feb 2005. The note does carry its date and does explain when standards tightened, so it is stale rather than false.
- Should happen: The headline should agree with the table under it.
- First seen: recession, Radfield Roads, Town, map seed 42020, market seed 72020. Same game, Oct 2005, Capital, Lenders
- Steps: Load jan2005-keysback, advance to Oct 2005, open Capital, Lenders, and compare the headline with Cordage's row.
- How it was checked: Loaded p20 jan2006 and opened Capital, Lenders.
- Seeds: p20 jan2006 save: a 21 month old note in the present tense
- Code, on purpose or not: src/ui/panels/CreditView.tsx WHY_M = 24 keeps a note for 24 months on purpose; engine-rs creditnews.rs:223 writes it in the present tense.
- Fix: src/ui/panels/CreditView.tsx: drop the note once the lender it names is lending again, or show only its newest cause
- Evidence: [picture](shots/lender-notes-a.webp)

## OFFER-17-b
**A page says a space cannot be let, yet the appraisal adds a large sum for letting it**
- Type bug. Hurt 2, often 2, job medium, checker's confidence medium.
- Hit by: fixer (p06-10)
- What happens: Occupancy of leasable space at 100% is meant and named on the building's own page. The fault is that the appraisal still counts the strand as space to be let: +$154K on a $560K building, for 1,630 sf the page calls unleasable. On the page before buying nothing explains why one place says 100% and another 80%.
- Should happen: Either the 2,000 sf can be let, so occupancy is about 64%, or it cannot, so the appraisal should add nothing for letting it.
- First seen: fixer, Falby Point, Town, map seed 41006, market seed 71006. 139 Assembly St, Jan 2000, building page before buying
- Steps: New Town game, map 41006, market 71006. Open 139 Assembly St in Jan 2000 and approach the owner.
- How it was checked: Fresh Town, map 50701, market 70701, May 2000, 19 Church St for sale at $563K. One page: Occupancy 100%, Vacant None, Unleasable remnant 1,630 sf, a rent roll row 'Vacant 1,630 $4.39 Market', and in the appraisal '80% leased, stabilized 96%' and 'Lease-up of vacant space +$154K' (less $18K profit). The For sale list says 80%.
- Seeds: town/50701/70701: 19 Church St, 1,630 sf, +$154K; town/41006/71006: 139 Assembly St, 2,000 sf, +$399K (player's report, not repeated by me); not counted on more seeds
- Code, on purpose or not: src/ui/panels/shared.tsx:52-79 explains two occupancy figures on purpose, the second being 'the appraiser's figure'. engine-rs/src/month/appraise.rs lease_up_mark fills the whole gap with a lease and has no smallest-suite test (min_lettable_sf is in month/street.rs:155).
- Fix: In appraise.rs lease_up_mark leave out a gap under min_lettable_sf until a neighbouring lease ends. It moves sale prices a little, so it needs a market test. At least add 'of leasable space' to Occupancy in Buy.tsx.
- Evidence: [picture](shots/offer-17-b.webp)

## OWNER-SAYS-b
**Private owners say 'We only just bought it' about buildings the page says they have held 16 to 38 years**
- Type bug. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: dealmaker (p08-6)
- What happens: It repeats, but it is not common: none in Mar 2000, then 2, 4 and 2 of 110 private owners in May 2003. In all 8 cases the page's figure was over 3 years, those I printed 16 to 38. Example: 96 Liberty St, 'We only just bought it. Call me in Sep 2004', page Held 38 yr. For firms it did not repeat: 0 of 64 were contradicted.
- Should happen: The reason should match the facts beside it, and the owner's date and the date I may call again should be the same.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. 232 Exchange Pl and 121 Federal St, Jun 2007
- Steps: Load jun07, Market, All buildings, Industrial, open 232 Exchange Pl, click Approach owner.
- How it was checked: Loaded p08's jun07 save: 232 Exchange Pl and 121 Federal St, both Cavanagh Partners, refuse with 'We only just bought it. Call me in Mar 2009' while the owner card gives 32 and 33 years held. Then script on 3 fresh seeds asking 110 private owners in Mar 2000 and in May 2003.
- Seeds: hamlet/50901/70901: May 2003, 2 of 110, both contradicted; hamlet/50902/70902: 4 of 110, all contradicted; hamlet/50903/70903: 2 of 110, both contradicted; p08 jun07: both buildings repeated
- Code, on purpose or not: engine-rs/src/month/stance.rs:192 refuses when the holding is under 36 months, using holder_basis_month (month/holderlife.rs:282). The page's 'Held' comes from situationCard (actions/street.rs), which falls back to an older date when no sale is on record. The two use different dates.
- Fix: Make situationCard (engine-rs/src/actions/street.rs) work out yearsHeld from holder_basis_month, the same date stance.rs uses. If the date came from an inheritance or a change of partners, use another reason than 'just bought'.
- Evidence: no picture, figures above

## PASTDUE-b
**A cash sweep caused by loan to value is explained in To do with a DSCR that passes**
- Type bug. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: heavy borrower (p04-11)
- What happens: The To do line always quotes DSCR, even when LTV is the test that failed. Here 1.99x against 0.90x passes easily; the breach is 97% against 92%. The correct figure is in the Debt section on the same page.
- Should happen: Name the test that failed: LTV 97%, max 92%.
- First seen: heavy borrower, Wendmarsh Head, Town, map seed 41004, market seed 71004. Town, map 41004, market 71004, Jan 2003, 242 Bridge St, To do
- Steps: Load jan2003, open 242 Bridge St, read To do.
- How it was checked: p04 Jan 2003 save, 242 Bridge St: To do says 'Cash sweep. DSCR, trailing 12 mo 1.99x, min 0.90x'. The building's tile shows LTV 97%, and its Debt section shows the 92% maximum exceeded.
- Seeds: player save p04 Jan 2003: seen; not repeated in a fresh game
- Code, on purpose or not: nothing found. src/ui/panels/file/read.ts:561-563 always uses the DSCR text.
- Fix: In src/ui/panels/file/read.ts:561-563, print the LTV and its maximum when LTV is the breached test.
- Evidence: [picture](shots/pastdue-b.webp)

## TWO-RANKS-b
**Loan test lines can fill most of a big firm's Recent activity, one line per loan**
- Type confusing. Hurt 2, often 2, job small, checker's confidence high.
- Hit by: rival watcher (p21-11)
- What happens: Rosewood in Dec 2022 shows seven failed loan tests and one sale, all the same month, with no address in the text. It is less common than reported. In 28 saves, half or more of a firm's lines were loan tests for only 5 firm pages, all in Great Cities and mostly in December. On a normal month most firms show none or one.
- Should happen: One line, "Failed 7 loan tests this month", and room for the deals that show who the firm is.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, Dec 2022. City, Competitors, Rosewood Investors
- Steps: Open Rosewood Investors at any year end after 2015.
- How it was checked: Looked at Rosewood Investors, Dec 2022, and counted loan test lines among the eight shown for every live firm in 28 saves.
- Seeds: Great City/42021 save dec2014: 1 firm with 4 of 8; dec2024: 1 firm with 5 of 8; dec2021: most was 3 of 8; Great City/41009 save dec08: 2 firms, 5 and 4 of 8; dec14: 1 firm with 4 of 8; town and hamlet saves: 0 firms
- Code, on purpose or not: src/ui/panels/CompetitorCards.tsx, FirmMoves: the ROUTINE filter drops renovation and paydown lines but not loan tests.
- Fix: In FirmMoves fold one month's loan tests into one line, "Failed 7 loan tests".
- Evidence: [picture](shots/two-ranks-b.webp)

## VALUE-MOVE-b
**One building shows two very different land values, $3,064 and $4,998 per sf**
- Type confusing. Hurt 2, often 2, job small, checker's confidence medium.
- Hit by: real estate pro (p02-8)
- What happens: The page gives the building a value of $25.65M and a land value of $27.98M, $3,064 per sf. The map card says "Worth rebuilding, residual land value $4,998/sf", about $45.6M on its 9,132 sf lot. Nearby land sold for $11 to $1,823 per sf. The two figures answer different questions, what the land would sell for and what a rebuild could pay, but the labels do not say so. That land prices are far off is already known.
- Should happen: A property is worth at least its land less the cost of clearing it, or the page says why not (leases in the way, demolition). Two land values for one lot need different names.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. 1295 Stone St, Sep 2010 and Nov 2013
- Steps: Load landvalue2010, open 1295 Stone St, press Site & assembly, and compare with the city panel on the map.
- How it was checked: Loaded p02 landvalue2010, 1295 Stone St, and compared the building page with the map card. No fresh seed.
- Seeds: p02 landvalue2010 save: $3,064/sf and $4,998/sf
- Code, on purpose or not: MapHud.tsx:228 prints the rebuild figure; no note links it to the page's land value.
- Fix: src/ui MapHud.tsx l.228: say "a rebuild could pay up to $4,998/sf for the land"
- Evidence: [picture](shots/value-move-b.webp)

## TWO-RANKS-a
**The firm page gives last January's rank with no date, beside a live count in the top bar**
- Type confusing. Hurt 1, often 4, job small, checker's confidence high.
- Hit by: rival watcher (p21-10)
- What happens: Dec 2002: top bar 124 of 126, firm page 9 of 142. Fresh game, Jul 2002: the firm page says 7 of 113 while 112 firms including you were live. The cause is now proved: the firm page uses the January record, the top bar and table use today's firms. The gap is small early in the year and grows as firms close.
- Should happen: One count, or a date beside the older one.
- First seen: rival watcher, Harrwick Haven, Great City, map seed 42021, market seed 72021. Same game, every year. Top bar against City, Competitors, any firm page
- Steps: Load dec2002 save, open Osgood Property Trust, compare Rank by net worth with Rank in the top bar.
- How it was checked: Compared the counts on a fresh page in Jan and Jul 2002, looked at p21's Dec 2002 screenshot and read both rank sums.
- Seeds: Great City/51011/71011: 113 against 115 in Jan 2002, 113 against 112 in Jul 2002; Great City/42021 save dec2002: 142 against 126
- Code, on purpose or not: src/shared/firmStory.ts, rankAt, reads the January history; src/ui/panels/CompetitorCards.tsx shows it with no date.
- Fix: In FirmNow (CompetitorCards.tsx) use the live rank the table uses, and keep the January figure only for the past comparison.
- Evidence: [picture](shots/two-ranks-a.webp)

## LOTS-COMPANY
**A company offer counts bare lots as buildings, quotes an old price and opens the list, not the firm**
- Type confusing. Hurt 3, often 1, job small, checker's confidence high.
- Hit by: dealmaker, boredom (p08-12, p24-9)
- What happens: Nov 2003: "Prosper Ridge Group's board will sell you the company, 7 buildings, for about $8.83M". The firm owns 1 building and 6 lots, and $7.51M of its worth is cash. Clicking opens the list of competitors, where a line says $9.17M with a Review button that does open the firm. The $8.83M is the price from four months earlier, 4% low. Copperbeech, "7 buildings, for about $235K", owns 7 lots. Pages of firms with no buildings still show a Building condition. Offers come at most once every 3 years.
- Should happen: The notice should say 7 lots. A whole company with seven buildings at $235K is the offer a dealmaker dreams of.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Home page, Open items, Oct 2009
- Steps: Load oct09, read Open items on the home page, click the notice, then Review.
- How it was checked: Loaded p24's nov2003 save, read the open item, clicked it, pressed Review and read the firm's page. Checked the oct09 offer in p08's save.
- Seeds: town save p24 nov2003: 1 building and 6 lots called 7 buildings, $8.83M against $9.17M; town save p08 oct09: 7 lots called 7 buildings
- Code, on purpose or not: engine-rs/src/attention.rs:592 counts all lots and uses the price from the month of the offer; src/ui/docket/build.ts:262 repeats it. engine-rs/src/actions/street.rs:118 routes it to the list.
- Fix: In attention.rs count buildings and lots apart and quote today's price. In route_attention send take-private to that firm's page. Hide Building condition in StreetDesk.tsx when there are no buildings.
- Evidence: [picture](shots/lots-company.webp)

## OVERLET
**A letter still offers 4,559 sf when only 2,106 sf is left, and signs for the smaller space without saying so**
- Type bug. Hurt 3, often 1, job small, checker's confidence high.
- Hit by: careful landlord (p03-10)
- What happens: True. The card keeps the size, total rent and cost from the day it was written, although another lease has since used the space. On signing, the lease is cut to what is left. The message gives the new cost and the news gives 2,106 sf, but nothing says it is less than the letter. The rival letter for 2,000 sf is withdrawn, so the comparison the player made was between wrong figures. It is rare.
- Should happen: The card should show the space really left, with its true rent and cost, or the tenant should withdraw.
- First seen: careful landlord, New Ellley (firm Larkin Trust), Town, map seed 41003, market seed 71003. 129 Bank St, Deals page, Nov 2015
- Steps: Load nov2015, open Deals, compare the two letters for 129 Bank St, sign Satterfield, open the rent roll.
- How it was checked: Loaded nov2015 at 129 Bank St. Satterfield's card said 4,559 sf, total rent $97K, Sign $18K. I signed. The rent roll got 2,106 sf and I paid $8,110. By script I looked for the same case in 6 towns.
- Seeds: town/70312: 2 chances, happened both times; town/70311, 70313, 70314, 70315, 70316: no chance arose; nov2015 save: 4,559 sf offered, 2,106 sf signed
- Code, on purpose or not: Cutting to the space left is done at signing in engine-rs/src/month/signing.rs (sign_loi). Nothing found that says the card should keep the old figure.
- Fix: In sign_loi (engine-rs/src/month/signing.rs), after a lease takes space, cut every other open letter in that building to the space left, or withdraw it, and mark it changed.
- Evidence: [picture](shots/overlet.webp)

## STALE-SALE
**A buyer that cannot pay on a signed contract walks free, and the card looks like a new offer**
- Type confusing. Hurt 3, often 1, job small, checker's confidence high.
- Hit by: developer (p05-11)
- What happens: On the closing month the game tries to close. If the buyer cannot raise the money it holds the contract one more month and shows a plain Offer card with Accept, Counter and Decline and no word that this was the signed deal. News does say 'Sale held ... Ashcombe Estate Co. cannot buy it at $45.86M: it cannot raise the money. Sign by Jun 2004.' If it still cannot pay, the deal ends and you get nothing, though you would lose your own deposit as a buyer. It is rare: 1 of 28 signed sales, and I did not read that one's reason. The same hold is used when closing would leave you short of cash.
- Should happen: A signed contract should close or fail on its date. If the buyer fails I should keep the deposit, as they keep mine.
- First seen: developer, Kirkmere Landing, Great City, map seed 41005, market seed 71005. 157 North Market St, Mar to May 2004
- Steps: Load 2004-01, list 157 North Market St, sign the best bid and advance to the closing month.
- How it was checked: Read the news in p05's 2004-05-after save, looked at the card, and read the closing code. Then sold 28 buildings by accepting the best bid in four fresh towns and watched each contract to its closing date.
- Seeds: town/50802/70802: 1 of 7 signed sales held at closing (50 Ferry Slip, Jessamine Holdings, $5.96M); town/50804/70804: 0 of 7; town/50805/70805: 0 of 8; town/50806/70806: 0 of 6
- Code, on purpose or not: The hold is meant (engine-rs/src/month/sales.rs:843 apply_sale_instructions, held at 865 to 872). No buyer's deposit exists on your sales. KNOWN.md says a deposit and offer system is waiting, and that a failed buyer keeps its good record.
- Fix: When sale.offer.held is set, title the card 'Closing failed' with the reason from the Sale held news, and offer 'Give them a month' or 'Relist'. A deposit paid by the buyer belongs with the waiting offer system.
- Evidence: [picture](shots/stale-sale.webp)

## NARROW-c
**Open items shows about three entries on a small screen and does not say how many are below**
- Type ugly. Hurt 1, often 3, job small, checker's confidence high.
- Hit by: words and layout (p23-7)
- What happens: The card says "Open items 8" and shows 3 dated items; the rest fade out at the bottom. The fade and the total do hint at more, and the card scrolls, so nothing is lost. There is no "5 more" line. At 1600x900 p07 showed about 6 of 11.
- Should happen: The box should use the free height, or say how many more there are.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. Map view, Open items, 1280x720, Aug 2001 and Jan 2002.
- Steps: Load 05-aug2001, window 1280x720, click Map.
- How it was checked: Loaded p23 at 1280x720 and looked at the map view. Also seen at 1600x900 on p01 and p07.
- Seeds: p23 save at 1280x720: 3 of 8 shown; p07 feb2008 save at 1600x900: about 6 of 11
- Code, on purpose or not: The fade is a deliberate hint; no comment found on a count.
- Fix: src/ui/docket/Docket.tsx: add an "N more" line at the fade
- Evidence: [picture](shots/narrow-c.webp)

## SALEPAGE-a
**Opened in the month you buy, the sale page shows the wrong equity, a 0.00x multiple and an investor hit**
- Type bug. Hurt 2, often 1, job small, checker's confidence medium.
- Hit by: dealmaker, money exploits (p08-10, p14-11)
- What happens: The building card says Equity $2.37M; the sale page says Equity invested $179K, multiple 0.00x, and Investor record -3.3, or -9.7 at the best bid. The equity put in is counted wrongly in the month of purchase. I did not check that the investor hit is really applied if you sell that month. Few players sell a building in the month they buy it.
- Should happen: Equity invested should be the cash I just paid.
- First seen: dealmaker, Quinholm Head (Quayle & Co.), size Town, map seed 41008, market seed 71008. Any building, sale page, month of purchase
- Steps: Load mar00b, buy 338 Bank St all cash and open its Value page the same month.
- How it was checked: Town 51101/71101: bought 73 Commerce St in Feb 2000 and opened its sale page in the same month.
- Seeds: town/51101/71101, 73 Commerce St: $179K shown against $2.37M
- Code, on purpose or not: src/ui/soldAt.ts, deedMarks.ts returnsSoFar and Sale.tsx:312-315, 404. Nothing found to say it is meant.
- Fix: src/ui/deedMarks.ts returnsSoFar: count the purchase cash as equity in the month of purchase
- Evidence: [picture](shots/salepage-a.webp)

## BESTBID-b
**A buyer can cut an accepted bid by any amount; one cut 61%, but large cuts are very rare**
- Type unrealistic. Hurt 2, often 1, job small, checker's confidence medium.
- Hit by: very rich player (p12-5)
- What happens: The one 61% cut is real, and nothing in the code limits the size. It is very rare: the typical cut was 0, and the largest tenth began at 0 to 4.5%. I saw none over 15% in the first 173 sales, where I checked the largest.
- Should happen: A buyer may shave a few percent after inspection. A cut of 61% inside a month should end the deal, not turn into a new price.
- First seen: very rich player, New Marridge (Town), firm Underhill & Co., map seed 41012, market seed 71012. Town, map seed 41012, market seed 71012, May 2037, 32 Quimby St
- Steps: Load p12-rich/saves/may2037-retrade.bwsave.json and read the Reduced offer card for 32 Quimby St.
- How it was checked: Loaded p12's save may2037-retrade, which keeps the refused cut to $674K on a building valued at $1.75M. By script accepted the best bid on about 490 of my own sales over 8 runs and looked at the next answer.
- Seeds: hamlet/50902/70902: none over 15% in 60; hamlet/50903/70903: about 0 in 96; hamlet/50906/70906: largest tenth from 4.5%; town/50905/70905: 0; hamlet/50931/70931: 0; hamlet/50932/70932: 0; p12 may2037: $674K recorded
- Code, on purpose or not: engine-rs/src/month/sales.rs:337 (answer_to_yes) sets no limit, while the comment at :295 speaks of buyers asking for 5 to 10% off.
- Fix: In answer_to_yes (engine-rs/src/month/sales.rs:337) have the buyer walk away when its new price is more than about 15% under the agreed one.
- Evidence: no picture, figures above

## CREDIT-A-b
**A failing firm's asking price can come to more than the listed prices of everything it owns**
- Type confusing. Hurt 2, often 1, job small, checker's confidence medium.
- Hit by: real estate pro (p02-9)
- What happens: Szabo asks $2.25M and owes $2.62M, so buying it costs about $4.89M, while its two properties are listed for $4.45M together. In 3 towns the firm was dearer than its listed parts in 7 of 15 readings, by 1 to 21%, and cheaper in the other 8. Only one of those 15 readings was a distressed firm, so this is not special to failing firms. The $2.25M is an opening price and the board may take less, but the page only says a lower offer may be refused. The page does show both figures, and it explains why the $1.54M balance sheet net worth differs. It never compares the total cost with the listed prices.
- Should happen: One price, one NOI and one value per building. A firm in default should sell for less than its parts, or nobody would ever buy it.
- First seen: real estate pro, Port Glenddon (Harlan Realty), Great City, map seed 41002, market seed 71002. City, Competitors, Szabo & Partners, Nov 2013
- Steps: Load szabo2013, open City, Competitors, Review, then Take private. Then open 62 State Ave from its Recent activity.
- How it was checked: Loaded szabo2013 and opened Take private for Szabo & Partners, in default with everything for sale. By script in 3 fresh towns I took each small firm with all its properties listed, and compared the firm's price plus debt less cash with the sum of those listed prices.
- Seeds: town/50351/70351: 4 of 8 readings dearer than the parts; town/50352/70352: 2 of 3; town/50353/70353: 1 of 4; szabo2013 save: about $4.89M against $4.45M
- Code, on purpose or not: Opening at appraised value less debt is meant: engine-rs/src/month/takeprivate.rs:100-156 says so, and accepts less, down to a hidden floor. The player is not told how the total compares with the listings.
- Fix: In the ask in engine-rs/src/month/takeprivate.rs value any property already listed at no more than its listed price, and show 'Total cost with debt $4.89M, listed separately $4.45M' in the Take private panel.
- Evidence: [picture](shots/credit-a-b.webp)

## OPPOSITE
**A tenant asking for lower rent can at the same time ask to take more space**
- Type unrealistic. Hurt 2, often 1, job small, checker's confidence high.
- Hit by: leasing (p22-3)
- What happens: In the save, Abruzzo Shades and Blinds asks to pay $3.69 instead of $4.34 for its space at 158 Church St because it is struggling, and has an open letter to rent 2,000 sf more there. That pairing is rare: none in 163 requests in my own games. What is common is that the building page still offers an ordinary early extension for a tenant with an open request: true for all 163. I did not test whether the request stays open after extending.
- Should happen: A tenant asking for relief or handing space back should not also expand or extend, and an open request should close when the lease changes.
- First seen: leasing, Chadham Sound (Town), map seed 42022, market seed 72022. 158 Church St, Sep 2002; 11 North Anchor Ln, Jul 2002; 84 Church St, Jul 2003
- Steps: Load sep2002.bwsave.json, sign Abruzzo's LOI on Leasing, LOIs, then open Deals, Tenant requests.
- How it was checked: Loaded the player's save and read Deals and Leasing. By script, for every tenant request in 12 games, checked whether an early extension or an expansion letter was open for the same tenant.
- Seeds: player's save sep2002: relief request and expansion letter together; 12 script games hamlet/town, maps 50422-50427 and 50432-50437: 0 of 163 with expansion, 163 of 163 with early extension open; city/50481/70481: 0 of 4 and 4 of 4
- Code, on purpose or not: nothing found. engine-rs/src/month/leasingmonth.rs ~590-650 does not check for an open request before an expansion letter; engine-rs/src/actions/leasing.rs:197 does not check either
- Fix: In engine-rs/src/month/leasingmonth.rs ~650, skip the expansion letter while the tenant has an open request, and skip the request while an expansion letter is open
- Evidence: [picture](shots/opposite.webp)

## SAVENAME
**A very long save name pushes all Load and Delete buttons off the page; small windows cut boxes off**
- Type ugly. Hurt 2, often 1, job small, checker's confidence high.
- Hit by: breaker (p16-4, p16-8)
- What happens: Both parts are true. By the measured widths a name needs roughly 110 letters without a space to hide the buttons at 1600 wide, so it happens by accident almost never, but then every named save is out of the mouse's reach. The cut-off boxes show at 900x600; the buttons still work and the player found them fine at 1100x700 and 1280x720. The game window opens at 1280x720 and I found no minimum size set.
- Should happen: A name should be cut or wrapped, and the buttons always reachable.
- First seen: breaker, Ashley Bight, Hamlet (286 lots), map seed 42016, market seed 72016. Saves page, May 2001
- Steps: Saves, type 400 letters with no spaces as the name, press Save, look for any Load button on a named save.
- How it was checked: Page at 1600x900: saved under 400 letters with no spaces. Every Load button moved to x = 3,605 on a 1,600 wide page that does not scroll sideways, and the 'Saved' message ran across the whole screen. At 900x600 a real mouse click on Load failed; I got out only by putting keyboard focus on the button and pressing Enter. A 40 letter name fitted. At 900x600 I also pressed Load with unsaved changes: the box read 'urrent game is not saved' and 'ntinuing deletes it', its left edge and part of 'Save and continue' behind the left menu, and the Play button covered the cash flow figure.
- Seeds: town/42014 save, 1600x900: 400 letters, buttons at x = 3,605; 40 letters fine; town/51219/71219, 900x600: box cut off behind the left menu
- Code, on purpose or not: nothing found; the name box has no length limit (src/ui/panels/MiscPages.tsx:404-408)
- Fix: Add maxLength of about 40 to the save name box in src/ui/panels/MiscPages.tsx:404, let long words wrap in the name column, and draw the confirmation boxes above the left menu.
- Evidence: [picture](shots/savename.webp)

## COUNTER-LOW-a
**On lots priced under about $10K, offering the full ask can be answered with a higher price**
- Type bug. Hurt 1, often 2, job small, checker's confidence high.
- Hit by: newcomer (p01-4)
- What happens: The counter is rounded up to the next $1,000. For asks of $1K to $10K, 63 of 147, 60 of 117 and 1 of 6 full-price offers were countered higher, typically 1 to 3% higher. The smallest are silly: 87 Dock Sq asks $539 and counters $1,000; 170 Norbury St asks $1,018 and counters $2,000. From $100K up it never happened (0 of 119) unless a rival had bid. The money is tiny.
- Should happen: An offer at the asking price should be accepted, and no counter should be above the asking price.
- First seen: newcomer, Port Kirkfield (firm Jessup Properties), Town, map seed 41001, market seed 71001. Jan 2004, 556 The Boulevard, 238 Fenwick St, 179 Everett St
- Steps: Load jan2004_counter and look at the answer, or find a lot asking under about $5,000 and offer the asking price.
- How it was checked: Script on 3 seeds: every three months offered exactly the ask on listings under $500K, leaving out cases where a rival had bid the ask or more.
- Seeds: hamlet/50904/70904: 63 of 147 at $1K to $10K; hamlet/50941/70941: 60 of 117; hamlet/50942/70942: 1 of 6, and 4 of 100 at $10K to $100K
- Code, on purpose or not: engine-rs/src/actions/buy.rs (negotiate) rounds the seller's price up to the $1,000 step. Nothing says it may pass the ask.
- Fix: In negotiate (engine-rs/src/actions/buy.rs) accept any offer at or above the ask when no rival has bid more, and never let rounding push the counter over the ask.
- Evidence: no picture, figures above

## CURE-b
**Mezzanine loans say interest only until a date years after they mature**
- Type bug. Hurt 1, often 2, job small, checker's confidence medium.
- Hit by: money exploits (p14-12)
- What happens: Three mezzanine rows show an interest only end 3 years after maturity. The loan is interest only for its whole life, so the date is meaningless. A label error; no money is wrong. The balance against balloon part was not repeated.
- Should happen: Interest only should end no later than the loan does, and both places should show the same sum due at the end.
- First seen: money exploits, Vanemouth, Town, map seed 42014, market seed 72014. Same game, Jan 2005, Capital, Debt, Loans table; 281 Liberty Ave, Debt
- Steps: Load m60.bwsave.json, open Capital, Debt, read the Mezzanine rows under Loans.
- How it was checked: p14 m60 save, Jan 2005, Capital loans table: 'IO to May 2010' on a mezzanine that matures May 2007, 'IO to Sep 2011' on one maturing Sep 2008, 'IO to Apr 2010' on one maturing Apr 2007. I also read 281 Liberty 'Loan matures Apr 2010, $5.99M balance' but did not re-read the balloon figure the player compared it with.
- Seeds: player save p14 m60: 3 rows seen; not repeated in a fresh game
- Code, on purpose or not: nothing found
- Fix: In the loans table on src/ui/panels/DebtPage.tsx, print 'IO' alone when the interest only end is at or after maturity.
- Evidence: no picture, figures above

## INHERITED-a
**Setup says each inherited building has a loan of about 35%, but some have less or none**
- Type confusing. Hurt 1, often 2, job small, checker's confidence high.
- Hit by: words and layout (p23-12)
- What happens: Setup: "In addition to cash. Each has a loan of about 35% of value." On arrival 82 Bank St had no loan, 237 Alddonway 16%, and 8 Norbury St and 143 Prescott St 35%. In all $1.05M is owed on $5.14M, 20%. Less debt than promised, so it does the player no harm. One game tried.
- Should happen: The line should match what you get.
- First seen: words and layout, Firm Plainword on Yarridge Island. Town, map seed 42023, market seed 72023. New game page, and Portfolio in Jan 2000 before the first month.
- Steps: New game, Town, seed 42023, $20M, 4 buildings. Read the line, start, open Portfolio and Capital, Books.
- How it was checked: Started town 51101/71101 with 4 inherited buildings and read each loan on arrival.
- Seeds: town/51101/71101: 0%, 16%, 35%, 35%
- Code, on purpose or not: engine-rs/src/creation/inherit.rs aims for 0.35 but the loan must fit a lender's limits, so it can be smaller or missing; src/ui/GameSetup.tsx:284 says "Each".
- Fix: src/ui/GameSetup.tsx l.284: "Loans up to 35% of value. Some have none."
- Evidence: [picture](shots/inherited-a.webp)

## DROP-BROKER
**Dropping the broker on signing day cuts the commission on a pre-lease from 6% to 4%**
- Type exploit. Hurt 1, often 1, job small, checker's confidence high.
- Hit by: timing exploits (p15-3)
- What happens: True only for pre-leases in buildings still going up. The saving is one third of the commission, $23K to $15K here, not the whole commission: the tenant's own broker still gets 4%. Hiring again is free. For ordinary letters in finished buildings the code still charges 6% on a letter the broker brought after the broker is dropped, so the trick should not work there; I read that in the code and did not try it on the page.
- Should happen: see the fix
- First seen: timing exploits, Pemberton Trust (firm) on Presdale Neck. Random city, Town, Young town, map seed 42015, market seed 72015. 
- Steps: 
- How it was checked: Loaded lb: Dario's Deli pre-lease at 1 Ropewalk showed $53K due at opening. Leasing, Policy, Drop all, same month: the card showed $45K. Read the fee code for ordinary letters.
- Seeds: lb save: $53K before, $45K after Drop all in the same month
- Code, on purpose or not: engine-rs/src/month/signing.rs:99-107 (exclusive_fee_rate) means to stop this, charging 6% 'whether or not it still holds the building'. Pre-lease letters lack the mark it looks for (devlease.rs:388-401), so they slip through.
- Fix: When a pre-lease letter is written in engine-rs/src/month/devlease.rs, mark it as brought by the broker if one is hired, so exclusive_fee_rate (month/signing.rs) keeps the 6%.
- Evidence: [picture](shots/drop-broker.webp)

## FIRM-OFFER
**An offer for a firm below its spare cash is blocked with a message about a building, not the price**
- Type confusing. Hurt 1, often 1, job small, checker's confidence high.
- Hit by: money exploits (p14-9)
- What happens: Half true. The page does not let you press Offer: the button is already off once the terms are worked out, and no offer is sent. What is wrong is the reason given. When the price plus the firm's debt is no more than its cash, the page names one building and says 'Enter a positive purchase price', and shows $0 needed, instead of saying the offer is below the firm's own cash.
- Should happen: The board should simply refuse, or the page should say before the click that an offer below the firm's cash is not possible.
- First seen: money exploits, Vanemouth, Town, map seed 42014, market seed 72014. Same game, Jan 2005, City, Competitors, Firms for sale, Beaumont Ledger Co.
- Steps: Load m60f.bwsave.json, open Beaumont Ledger Co. in Firms for sale, type 39650000, Calculate terms, Offer.
- How it was checked: Fresh town 51219/71219, City, Competitors, Firms for sale, Vasilis Brothers (asks $15.97M, debt $3.63M, cash $9.12M). Typed $5,000,000 and pressed Calculate terms. The page showed 'Price, plus debt, less cash $0', 'Premium over value less debt minus 160.2%', 'Cash and credit needed $0' and, beside a greyed Offer button, '342 Drydock Ave could not be transferred (Enter a positive purchase price.). Nothing has closed.' Looked at the player's own picture: the Offer button is grey there too.
- Seeds: town/51219/71219: Vasilis Brothers at $5.00M, button off, same message
- Code, on purpose or not: Blocking is meant (src/ui/panels/TakePrivateDesk.tsx turns the button off when the terms are blocked). The words come from engine-rs/src/actions/takeprivate.rs:115 wrapped round engine-rs/src/actions/purchase.rs:48.
- Fix: In engine-rs/src/actions/takeprivate.rs, when price plus debt less cash is zero or less, stop with 'Below its cash of $9.12M less debt. Offer more than $5.49M.' before trying to transfer any building.
- Evidence: [picture](shots/firm-offer.webp)

## INHERITED-b
**A big listing promises savings "with your others" in a district where you own nothing**
- Type confusing. Hurt 1, often 1, job small, checker's confidence high.
- Hit by: first ten minutes (p13-11)
- What happens: The page says "Management saved $6,093/yr, off G&A, with your others in The Change" while the firm owns nothing. By the code the saving is really paid: it comes from size over about 93,100 rentable sf in a district, and one big building passes that alone. Only the words are wrong. It needs a very large building, so it is rare outside big cities.
- Should happen: The row should appear only when you already own something in that district.
- First seen: first ten minutes, Four starts. 1) Port Grancott, Town, map 42013, market 72013. Great City, map 42313, market 72313, 237 Church St, Jan 2000
- Steps: Load t4_start, Market, open 237 Church St, read the rows under Added G&A.
- How it was checked: Great City 51104/71104, $20M, no buildings owned: opened 1371 Harbour Ave (217,279 GSF, $18.04M). Node run on 6 hamlet and town seeds looked for the same line with nothing owned and found none.
- Seeds: greatcity/51104/71104: shown with 0 buildings owned; hamlet and town/51121 to 51126: none seen
- Code, on purpose or not: engine-rs/src/month/monthclose.rs ga_saved_yr and manage.rs kept(): the saving goes by floor area in a district, not by number of buildings. Buy.tsx:497 always adds "with your others in".
- Fix: src/ui/panels/file/Buy.tsx l.497: say "Off G&A, for size in {district}" when you own nothing there
- Evidence: [picture](shots/inherited-b.webp)
