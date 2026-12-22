# Checks left to repair

Written 2026-12-22, when this work was stopped part way. This branch holds all the ported checks; the ones that were green and that a reviewer found as strict as the original went to main from `claude/checks-ported-green`.

- Failures are from GitHub run 50963448946, on main as of #1815. Main has moved since: merge it in first.
- Nobody has yet decided whether a red below is an outdated check or a real bug, unless it says so.
- The last three commits (firms, loans, economy) are part-finished repairs. None has been proven.
- "Weaker" means a reviewer compared it with the original (`git show 4091c039d:broadway-and-wall/test/<name>`) and found it tests less. Put that right before it goes back into a suite.

## Red

### `test/advance.mjs`
- the advance says how it was worked out: "lends up to 69% of value on apartments here, 3 points less for repairs, 4 points more for your history with them"
- buyQuote.ltvCap 79.0% is the desk's advance today 79.0% (lends up to 79% of value on apartments here)
- the desk's advice: "Cheapest loan that repays the old one: Alden Savings & Trust at 6.11%, fees included. Cordage Debt Partners offers $1.5M more, but it is a bridge loan: 3.97 points a year more on the whole loan, all due in 3 ye
- All three are reworded messages. New wordings are on this branch, not run.
- Weaker, line 170: was: The life company's share of the tape was pooled over ten game seeds, with the comment "TEN TOWNS, NOT THREE" because three towns swung from 8% to 12% on a re-roll. Sample guard: more than 25 listings. Now: Three seeds (12007, 11, 4242). The floor stays at 4%. The sample guard is raised to 288 listings, the size of the old ten-town sample. Fix: Use five or six seeds, or read one date per seed on more seeds. That keeps more markets and leaves room above the 288 guard.
- Weaker, line 150: was: The regional's share of the opening tape: four towns by three game seeds, twelve markets, floor 25%. Now: Four towns by one seed (550991), floor 25%, with a new guard of at least 133 listings. Fix: Give each town its own seed at least, so the four samples do not share one market. That costs no extra run time.

### `test/appraisal.mjs`
- 153 motivated sellers ask at or under it: p50 1.03 p90 1.66
- a month on, 216.6% of the gap between in-place rents and their mark turned, about a twelfth

### `test/approach-floor.mjs`
- every firm-held deed answers (37/40)

### `test/attention-load.mjs`
- more than 35% of months interrupted for a five-building book
- more than eight new decisions landed in one month

### `test/attention.mjs`
- negative-cash stop explains the lender-seizure timeline
- The message was reworded. A new wording for the check is on this branch, not run.

### `test/bid-counter.mjs`
- the sale closes at the countered price (exit none)

### `test/brokercall.mjs`
- only 0/10 rang at all inside 84 months — the phone is dead

### `test/demise.mjs`
- tower lease-up deal count 20–40 — 19 deals in 5.3y
- lease-up in 2.5–5 years — 5.3y, occ 82%

### `test/economy.mjs`
- the register's earners in each industry never exceed its heads, and fall short by no more than 8% of them (JOLTS-like openings; at most 39.9%), to within half its heaviest household's weight, every month
- the books open on the town's jobs: 43344 against 41987 (construction at what the town buys of it)
- a customer closing costs its named supplier that share of its fortune, and the cause ledger says whom it lost
- a plant's slump empties its own floor most: its gap peaks highest (by more than twice the seeds' SE), and industrial is the first class a point over its twin on most seeds
- ...the exporters' floor leads the shops (offices, on this map): emptier than the shops by a year and a half, by more than twice the seeds' SE
- a factory closing takes trade from the shops around it, beyond the rest of the town's (on the mean over seeds, over twice its SE)

### `test/firm-mind.mjs`
- rs-engine: state_hold: error: typed: missing field `net` at line 1 column 13165
- The hand-made tenants lack `net`. Fixed on this branch, not run to the end.
- Weaker, line 315: was: A probe saw every listing listUnderDuress made inside the real month, from every caller. Now: E.duressRound(g) runs only market_asset_to_raise, on a copy of each month for firms with negative cash (test/qa/firms.rs:167). Fix: Also check the listings the real month puts up through the maturity route, or add a second case in duressRound that drives maturities.rs:432.
- Weaker, line 387: was: A probe reported the offer listUnderDuress itself had seen, compared with the expected one. Now: The adapter (test/qa/firms.rs:216) works out the offer with the same reader, hands it to list_under_duress and returns it, so took.quietAsk === o.quietAsk and took.heard === o.heard compare the reader with itself. Fix: Drop the `took` terms so the line does not claim more than it tests.
- Weaker, line 138: was: Hand-written tenants without a `net` field were accepted by the TypeScript engine. Now: poachForBuildToSuit stops the whole test with `state_hold: missing field net` (tenants written at :124 and :132). Fix: Add net: false to both tenants. An untracked copy, test/zz-firm-mind.mjs, already does this, so another agent seems to be on it.

### `test/firm-position.mjs`
- another parcel table is another read
- Weaker, line 109: was: hashOf(g, P) === before after positionOf had read every firm on the live state object, plus a twin town nobody read (compared near :133). A read that wrote to the state failed. Now: Same line, but the reads run on Rust's held copy and never touch the JS object g, so the hash is always equal. The JS g is sent to Rust again before the next month, so anything a read wrote there is thrown away and the twin matches too. Fix: Compare Rust's own state text before and after the reads inside one hold: const t = E.heldText(); read all firms; check(E.heldText() === t). test/holder-floor.mjs:136 and test/dev-team.mjs:48-74 already do this.
- Weaker, line 122: was: positionOf given a second parcel table (one building half the size) had to give another noi12. Now: Same assertion, but the parcels argument is only a flag in src/iface/gen/rivals.ts:14, so `half` never reaches Rust and noi12 cannot change. The 04:34 log shows FAIL 'another parcel table is another read'. Fix: Load the other table into Rust first (E.loadTown or reloadTown with `half`), read, then load the first table back. Do not delete the assertion.

### `test/firm-record.mjs`
- seed 11 m4 Jablonski Construction: a living firm with no record
- seed 11 m4 Castellano & Partners: a living firm with no record
- seed 11 m5 Grimaldi Builders: a living firm with no record
- seed 11 m5 Valentine Construction: a living firm with no record
- seed 11 m6 Kowalczyk Building Co.: a living firm with no record
- seed 11 m10 reviewTape Beckwith Trust: record flows 100000, investors 200000
- Weaker, line 43: was: Record flows compared with the money probe's cash legs, within $1 per firm per month. Now: `deal = sum(legs('cash','call','jvShare'))` also picks up the capital-call leg that tools/qa-postings.mjs:22 now posts. The same call is counted again by the derived `call` at :51, and both are added at :56. Fix: Use the journal's call leg directly and delete the derived `call` (closer to the original), or leave call_capital's leg out of `deal`. Do not widen the $1 tolerance.
- Weaker, line 92: was: Each month, the sum of take-over ends had to equal the price that left the RAIDER's cash (takeoverPrice legs), within $1. Now: end.v is compared with the target's own change in `distributed`, here and in the built case at :71-:73. takeovers.rs writes both numbers from the same q.ask (:102 for distributed). Fix: Compare with the raider's own leg, already posted at tools/qa-postings.mjs:53 (cash, takeoverPrice, x:investors, -q.ask), in both the monthly loop and the built case.
- Weaker, line 131: was: A takenPrivate end had to equal what the terminal legs paid out at the closing, within $1. Now: end.v is compared with the cash the firm held BEFORE the offer was made. The log shows FAIL 'Calloway Builders: taken private at 57974, held 12902'. Fix: Compare with the cash leg the closing itself posts for the firm. If it still differs, trace the 45,072 as a possible real bug.

### `test/firm-tax.mjs`
- rs-engine: state_hold: error: typed: missing field `__ta` at line 1 column 176196
- Its copy of the state breaks the typed columns. `structuredClone` is on this branch, not run to the end.
- Weaker, line 37: was: clone = JSON.parse(JSON.stringify(x)) was good enough for the TypeScript engine. Now: The same clone breaks the state's typed columns, and the test stops at :135 with `state_hold: missing field __ta`. Fix: Use structuredClone. Then look into the exempt-holder failure as a possible real engine bug instead of adjusting the test.

### `test/glut.mjs`
- a deep glut (35% forward) pencils under half a tight market (0.543 vs 0.962)
- Its reader, `dev_pencils_ordinary`, left the engine in #1841, so it cannot build on current main.

### `test/holder-events.mjs`
- QA read failed: holderBasis parcel 1000060005
- [cause]: RuntimeError: unreachable

### `test/holder-floor.mjs`
- an individual in 2020: 28.8% on the recapture slice, 23.8% above it
- a corporation pays its rate on all of it; an exempt holder nothing
- tax on a gain: none on a loss; the recapture slice first, then the rest
- QA read failed: taxStatusOf parcel
- [cause]: RuntimeError: unreachable

### `test/holder-lives.mjs`
- invalid Rust observation survival

### `test/households.mjs`
- the register's rows in use take 1357 KB of a save (7965 households)
- Weaker, line 110: was: registerPyramid(a), a separate reader (households.ts:5576), placed every person by age, oAge, kOld and kYoung; its sum was checked against lab.persons within 1e-6. Now: kids + work + old from E.registerLabour is checked against persons from the same E.registerLabour call, within 1e-6. Each group must also be above 0. Fix: Build the 0-100 age pyramid in the test from the g.households.a columns (wt, age, adults, kids, partner, oAge, kOld, kYoung), as the old reader did, and compare its sum with lab.persons.
- Weaker, line 155: was: The register as the engine's packSaveState wrote it into a save had to stay under 1200 KB. Now: The limit is still 1200 KB, but it measures a base64 packing the test makes itself (lines 142-146). The game no longer writes that format; it saves whole typed columns. Fix: Measure what is really saved, v8.serialize(a.households), and ask the owner for a limit on that. Or state it plainly as a tripwire on the number of households.

### `test/industrial-exit.mjs`
- Had not finished when stopped.

### `test/jv-pool.mjs`
- firms' deals draw the town's money
- Weaker, line 27: was: An untouched game had to show firms' deals drawing the town's money (assertion now at :63). Now: Every second firm opens with its own network set to zero, to force deals onto the town's pool. The assertion itself is unchanged, and a new one was added at :62. Fix: Remove the setup line, leave the check red and report it to the owner with these numbers. If the spent-network case is wanted, add it as a separate block.

### `test/land-approach.mjs`
- 1432 disagreements — the owner has two numbers

### `test/late-densify.mjs`
- Had not finished when stopped.

### `test/lease-outlook.mjs`
- Failed on a clash between two harness answers, since fixed. Not run again on GitHub.
- Weaker, line 27: was: Ran on the standard town, where 15 of 18 firms looking fitted the space (old engine log), so the 'need at least half its space' filter (REQ_FIT 0.5) really removed firms. Now: BW_SIZE defaults to hamlet. The log reads 'fit 9 vs 9 of 9': every firm looking fits. Fix: Go back to a town size where some firms do not fit, or fail when `fitN === look.firms`. Make line 92 strict (`small.fit < o.fit`).

### `test/lease-shape.mjs`
- Failed on a clash between two harness answers, since fixed. Not run again on GitHub.
- Weaker, line 109: was: Read the source: the street's two signings must both call leaseShape (at least 2 calls) and must hold no formula of their own. Now: For each street lease, leaseShape is called with an effective rent worked out from that same lease's own face rent and free months, and the result is compared with that lease. Fix: Keep the played year as the ceiling check, and also read engine-rs/src/month/streetmonth.rs for `tm::lease_shape` at the renewal (about line 729) and the signing (about line 806), as tour-bargain.mjs does for deal_eff.

### `test/mezz-cure.mjs`
- news says the mezz was retired
- The message was reworded. New wording is on this branch, not run.

### `test/offmarket.mjs`
- a core/REIT firm puts a number on one

### `test/one-suite-leg.mjs`
- Failed on a clash between two harness answers, since fixed. Not run again on GitHub.
- Weaker, line 68: was: One walk-up is built with one shop at grade, and THAT shop must let within 48 months (`i < 48`, `signedAt !== null`). Now: SHOPS = 8 (line 33). The check passes as soon as ANY one of the eight shops lets, within 49 loop months (line 55). Lots listed for sale are now also skipped. Fix: Keep the eight shops but require a stated share of them to let (or restore the one-shop rule). If it is then red, leave it red and report it as a possible real leasing bug: small shops almost never draw a letter.

### `test/playtest.mjs`
- Had not finished when stopped.

### `test/playthrough.mjs`
- open: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.6245=NaN; g.hous
- after buy 1002780010: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.
- after buy 1002880010: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.
- after approaches: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.6245
- after loc: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.6245=NaN; g
- after holding desks: NaN/Inf g.households.a.bufM.5476=NaN; g.households.a.bufM.5484=NaN; g.households.a.bufM.5684=NaN; g.households.a.bufM.5685=NaN; g.households.a.bufM.5694=NaN; g.households.a.bufM.5784=NaN; g.households.a.bufM.6
- The NaN cells are in the opening state. Find out what an unused row holds before calling it a bug.

### `test/quiet-clock.mjs`
- and says who renews it: "300 Jarvis St: loan due Nov 2000, in 10 months. It renews on its own with Ashford Life & Annuity at about 6.81"
- month 2: closed on the contract date with no click
- the tape says so
- the proceeds arrived (77K on a 2323K sale)
- through the ledger (`sold` booked)

### `test/rate-stress.mjs`
- Had not finished when stopped.

### `test/refi-bind.mjs`
- Failed on a clash between two harness answers, since fixed. Not run again on GitHub.
- The names of the limits changed in #1799. New names are on this branch, not run.
- Weaker, line 105: was: A quote bound by the "advance rate" and written under 90% of the stated advance must give a reason. In the loans-group run (logs/loans/refi-bind.log) 18 quotes had that binding. Now: The line is unchanged, but the engine no longer returns "advance rate" on this card. Commit 92612b790 (#1799) renamed the bindings in engine-rs/src/actions/quotes.rs:51-52 to "value", "income", "value once let" and so on. The newer log (logs/checks-port-3/refi-bind.log) shows only "binds value" and "binds income", so the condition is never true. Fix: Line 105: test q.binding === "value". Line 96: skip "value once let". Line 102: match /% less/. Also fail when a binding name is not in the known list, so the next rename turns red instead of silent.

### `test/rent-anchor.mjs`
- Had not finished when stopped.

### `test/rent-chart.mjs`
- seed 550991 normal dial 0.23 vac 4.3% 40 letters — A quote/asking 1.259 (band 0.85..1.06)
- seed 550991 glut dial 0.30 vac 13.6% 69 letters — A quote/asking 1.287 (band 0.85..1.06)
- seed 12007 normal dial 0.18 vac 5.0% 28 letters — A quote/asking 1.096 (band 0.85..1.06)
- seed 12007 glut dial 0.34 vac 19.1% 34 letters — A quote/asking 1.325 (band 0.85..1.06)
- seed 12007 glut dial 0.34 vac 19.1% 34 letters — B net effective/effective 0.837 (band 0.85..1.15)
- seed 11 normal dial 0.23 vac 4.4% 26 letters — A quote/asking 1.199 (band 0.85..1.06)

### `test/rival-husks.mjs`
- no empty-book firm sits at negative equity outside arrears (1 firm-months)
- Weaker, line 78: was: A firm stripped of its buildings and unable to pay its line had to be wound up within 24 months. Now: The setup also zeroes q.aum and q.markLand, so the firm's old book value is gone too. Fix: Keep the line, but report the flaw to the owner, and add a case without the zeroed mark if the owner agrees such a firm should not raise money.

### `test/sale-instructions.mjs`
- E: seed 11, the $2.710M offer from Meridian Yield Group (its limit $2.710M, ask $3.100M) can be taken the month it lands (Meridian Yield Group cannot fund the close at $2.71M any more.)
- E: seed 7919, the $2.522M offer from Beaumont Ledger Co. (its limit $2.545M, ask $3.622M) can be taken the month it lands (Beaumont Ledger Co. cannot fund the close at $2.52M any more.)

### `test/sale-keeps-listing.mjs`
- a sale with suites still being made ready
- Weaker, line 92: was: On every sale to a firm: the street's office space on offer a month later is at most the player's empty space less what is in make-ready, plus 1 sf Now: Asserted only when held.ready > 0. A sale with nothing in make-ready no longer checks how much space the street offers. Fix: Move the vsf assertion out of the if so it runs on every sale taken, and keep the separate 'readied > 0' line. Search more buildings or months for a sale with make-ready.

### `test/seller-stats.mjs`
- tape has a voluntary building winnable under its ask
- Weaker, line 70: was: const YEARS = 30; the distress-against-voluntary median was read over 5 seeds x 30 years Now: const YEARS = Number(process.env.YEARS ?? 5); the same median is read over 5 seeds x 5 years. No workflow, package script or suites.json entry sets YEARS for this check, so 30 years never runs. Fix: Keep 5 years for local runs if needed, but run it with YEARS=30 in the nightly (or make 30 the default) and state the span in the file header. The stricter 'at least 10 distressed listings' line can stay.
- Weaker, line 39: was: The sample listing was any voluntary building winnable under its ask. With no named holder on it, only the cold-holder case was skipped and the rest ran. Now: The listing must also have a named holder (E.holderOf), looked for only at month 24 of seed 550991. If none is found, line 44 exits with 1. Fix: Search on for the case (more months, then more seeds) until a voluntary listing of a named holder is winnable under its ask. Fail only if none turns up, and do not exit before the second part.

### `test/setup.mjs`
- no cash was spent: $2.52M = $2.50M + $0.01M of tenant deposits held
- Weaker, line 35: was: `YEARS ?? 20`: the default setup must play the same as no setup for 20 years on two seeds, on the standard town. Now: `YEARS ?? 2`, on the smaller 'town' map (line 23). package.json runs `node test/setup.mjs` with no YEARS set, so 2 years is all that ever runs. Fix: Set YEARS=20 in the nightly entry, or put the default back to 20 now that whole years play inside Rust.
- Weaker, line 78: was: First-year policy moves were counted over all 40 openings (each played 12 months). Now: `if (i > 16) continue`: only the first 16 openings are played; the other 24 count only for the opening spread. Runs on the hamlet map (line 70). Fix: Play all 40 again, at least in the nightly run. The hamlet map is cheap.

### `test/small-lot-rungs.mjs`
- on 381 of them the tape's builder bids less than the desk's low-rise scheme can pay
- Tests the FAR limits, which are being taken out. A comparison on the land builder's own terms is on this branch, not run.

### `test/succession.mjs`
- TypeError: Cannot read properties of undefined (reading 'id')
- Weaker, line 37: was: E.eqOf(r) took one argument. Now: The adapter is eqOf:(g, r) (test/qa/firms.mjs:36), so E.eqOf(r) throws `Cannot read properties of undefined (reading 'id')` in setup. Lines 75, 76, 83, 102 and 105 make the same call. Fix: Pass the state, E.eqOf(g, r), at all six places.

### `test/supply-answers.mjs`
- Had not finished when stopped.

### `test/take-private.mjs`
- new mortgages $0.00M as quoted ($0.00M)
- equity cheque $0.20M under the real estate price $0.20M

### `test/town-mix.mjs`
- town: 15 firms: reit_listed 3, pension_sma 2, core_open_end 1, value_add_fund 1, syndicator 2, private_operator 6 (design: 15, the same)
- rs-engine: competitorOpeningTable: no Rust answer (no wrapper in src/iface/gen, none in rs-engine.mjs EXTRA, no constant in src/shared or engine-rs/src)
- Expect it red afterwards for a known bug: the opening-firms table (TODO.md).
- Weaker, line 166: was: The setup-page table was read in the test and all the setup-page and register assertions after it ran. Now: It calls E.competitorOpeningTable, which the harness cannot answer: no wrapper and no EXTRA entry in rs-engine.mjs. The script crashes at line 170 with 'no Rust answer'. Fix: Add competitorOpeningTable to EXTRA in test/rs-engine.mjs. Rust already answers it (engine-rs/src/actions/opening.rs:46), as the setup page itself uses.

### `test/vac-tape.mjs`
- the office tape was read in a town whose jobs grew a tenth (0/3 seeds)

### `test/vacant-lease.mjs`
- Failed on a clash between two harness answers, since fixed. Not run again on GitHub.
- Weaker, line 106: was: One 12,600 sf one-suite fringe office must draw a tour letter within 36 months. Now: N = 8 such offices (line 42), and a letter on any one of them passes (lines 98-106). Months are now whole street months instead of tickLeasing alone. Fix: Keep line 95 as the guard for the old bug. At line 106 either ask a stated share of the eight buildings, or tell the owner the one-building question was replaced and why.

### `tools/exploit-bots.mjs`
- QA read failed: capitalTable parcel
- Weaker, line 70: was: E.capitalRow(ROW).ltv was a plain table read that needed no game, so the bots ran. Now: E.capitalRow goes through qa_read, which needs a held state. At line 70 no game exists yet. The 04:15 log stops there with 'QA read failed: funds.capitalRow parcel private_operator', cause 'no state held'. The same call path is still in HEAD (test/qa/funds.mjs:14, test/qa.rs:40); I read this, I did not rerun it. Fix: Work out LTV after the first opening() and E.hold of a game, or let the table reads in qa.rs answer without a held state. Then run it once and read the partner-flow count it now prints.

## Green, but not to be trusted yet

### `test/buildout.mjs`
- Line 34: was: `MONTHS ?? 120`: the economy of an almost empty town had to run ten years. Now: `MONTHS ?? 3`. The 120-month run is only a comment in the header (line 4). Fix: Set MONTHS=120 in the nightly entry, or restore the default.

### `test/capital-plan-cash.mjs`
- Line 67: was: With $100 of cash and nothing drawn on the credit line, the capital plan had to be cut. This passed on TypeScript. Now: The credit line is also drawn to its limit first, and the hand-written loan at :40 got its missing fields. Fix: Keep the new setup, and once run the old one on Rust with only the loan fields completed, printing the line's limit, to rule out an engine difference.

### `test/continue-path.mjs`
- Line 51: was: Preparing (loading) a save had to move an old single variance filing into the book of filings. Now: The check asks for that move after the first month played, not on load. Fix: Tell the owner in the PR. Also check that the filing shows on screen between loading and the first month, since the page may only read varianceApps.

### `test/covenant.mjs`
- Line 44: was: N = 4 towns, HZ = 420 months, default town size. Now: N = 2 towns, HZ = 120 months, BW_SIZE hamlet. A guard was added: fail if the rich firm never broke a covenant. Fix: Keep the short run as the default and run N=4 HZ=420 at the original town size on a slower schedule, or tell the owner the span was cut for time.

### `test/credibility.mjs`
- Line 21: was: The engine's own between-group variance `a` had to be 23/3, and 0 when groups do not differ (:28). Now: Rust returns only v and k (beliefs.rs:58), and the adapter makes up a as v / k (test/qa/firms.mjs:76). Fix: Return `a` from the Rust adapter if beliefs.rs can expose it. Otherwise delete the made-up `a` and its two assertions, and keep v, k and Z.

### `test/deedledger.mjs`
- Line 67: was: The list of allowed untagged cash went by the function that booked it. For `sold`, the REO surplus was allowed only from `paySurplus`, so a sale that forgot its deed failed under its own function name. Now: The list goes by month entry. `sold` is allowed untagged from all of `tickAuction`, `tickPortfolios` and `tickSales` (lines 67-69). The reasons given for `tickAuction` and `tickSales` are wrong. `settle_reo_surplus` is reached only from the `reviewTape` entry (month/reviewtape.rs:70 and :582, through tapetalk.rs:240) and from `tickPortfolios` (month/portfolios.rs:274). Fix: Remove `tickAuction` and `tickSales` from `sold`, and add `reviewTape`. For `reviewTape` and `tickPortfolios`, accept the loose amount only when it matches the surplus news line for a deed the player no longer holds, or have the QA step report `pay_surplus` payments to the player.
- Line 115: was: For each of noi, leasing, capex and dev, the total over the whole run could differ from the books by at most $1. Now: Each row (one action or one month entry) may be off by $1 plus $1 per exit, all categories netted together. The remainder is thrown away by `return`: it is not added up or reported. Fix: Keep a running sum before the return (`probe.loose += loose`) and fail when its absolute value exceeds $1 plus $1 per exit over the run. Ledger entries are rounded to the cent, so the per-row allowance can also be a few cents instead of $1.
- Line 432: was: `books` came from the state and `probe.tot` from the engine's own record of dollars tagged to deeds, so the comparison was books against tags. Now: `probe.tot[k]` is the sum of the changes in the books themselves (line 110, `probe.tot[k] += d[k]`). Line 432 therefore compares the books with the books. The same holds for line 450 (untagged is subtracted from `tot` and added back), line 451, line 442 and line 198 (`post` never writes a PURE category into `untagged`). Fix: Have the QA step report tagged dollars by category (read at `tag_deed`) and compare those with the books. If that is not wanted, delete the dead lines and say that `post()` is the check.
- Line 425: was: Leasing accrued at exits came from the engine's `accrueToDeed` record and was compared with what `leasingPayables` still owed. Now: `probe.accrued` and `probe.accruedPaid` are the rises and falls of the accrued rows in `leasingPayables` (qa/credit.rs `deed_mark`, `owed`). `stillOwed` is the sum of the same rows at the end. Both sides read the same field. Fix: Compare with the `leasing` dollars `tag_deed` put on the deed at its exit, or remove the line and note that `post()` covers it.
- Line 52: was: Three seeds (550991, 12007, 73303) on the standard city, thirty years each. Now: Two seeds (12007, 73303) on a hamlet (line 49). Seed 550991 is dropped, and no reason is given in the file or the commit message. Fix: Restore the third seed or pick one where the bot opens a facility, and add `facN` and `pooledExits` to the list at line 512 so the check fails when that case is not exercised.

### `test/empty-room.mjs`
- Line 115: was: The engine's own probe reported what marketAssetToRaise weighed and what listUnderDuress saw. Both had to match the listing's ask and the earlier offer. Now: raise() (:87) works out `weighed` itself with E.duressOffer, the same reader that gave `before`, so w.o.price === before.price compares a value with itself. The two probe comparisons (x.seen) are gone, here and at :129. Fix: Return the offer market_asset_to_raise actually chose from the Rust adapter and compare that. Otherwise drop the self-comparison and reword the title.

### `test/firm-capital.mjs`
- Line 53: was: E.fieldRoster('standard', roster).length === roster.length: today's street keeps every firm of the roster. Now: Only that some value-add OR opportunity fund and a syndicator exist. Line 54 compares the other kinds between two streets, so a kind dropped from both goes unseen. Fix: Also assert that the engine's drop list for 'standard' is empty (FIELD_DROP, month/tables.rs:676), or that each roster kind appears on the standard street. At least require value_add_fund AND opportunity_fund.
- Line 35: was: Pushing a class onto the mind's list must not change the firm's own list (shared array in the TypeScript engine). Now: Same line, but the mind now arrives from Rust as fresh JSON, so it can never share the array. Fix: Delete the assertion and its push, with the reason in the PR.

### `test/fund-clock.mjs`
- Line 85: was: Each deed keeps its old fund's vintage month (deedVintageM) through the successor's close. Now: Each deed keeps its old fund's end month (deedEndM). The adapter turns a missing answer into undefined (test/qa/funds.mjs:21), so undefined === undefined would pass. Fix: Add Number.isFinite(v) to the condition.

### `test/fund-end.mjs`
- Line 96: was: The fund at its hard end had to list a package in the street as it stood. Now: The player is given $1 trillion cash, so there is always a buyer who could close the package. The same is done at :126. Fix: Fine as a test of the terms. Tell the owner that in the untouched test town no firm could close a fund's package.

### `test/holder-ids.mjs`
- Line 52: was: holderExit, holderRel and holderPend were also checked to come back to their own holder. On the old engine holderExit had 2 of 2 records; the other two had none. Now: Only holderCash, holderLife and holderAlloc are checked against the register, along with the deed, loan, premium, works, listing, talk and cause-ledger records. Fix: Add "holderExit" to the list on line 52. Check holderRel and holderPend for unknown ids without requiring them to be non-empty.

### `test/listing-terms.mjs`
- Line 79: was: by.frame.every(...) and, on line 78, by.deadline.every(...) with no count required. On the old engine both lists were empty (0 deadline, 0 frames). Now: Unchanged by the port. The last Rust log shows 3 deadline sales and 0 frames, so 'every receiver's frame runs LISTING_TERM_M' passes on an empty list. Fix: Require by.frame.length > 0 and by.deadline.length > 0, and run on until a frame is listed, or place one by hand.

### `test/one-envelope.mjs`
- Green, but it tests the FAR and height limits, which are being taken out.

### `test/ownership.mjs`
- Line 264: was: The ten-year and twenty-year sections played the full city (1,412 lots) on two seeds: 77009 for 120 months, 77007 for 240 months. Now: Both read one hamlet game (437 deeds), seed 77009, played 120 months and then 120 more. Seed 77007 is gone. Fix: Fail or play on until at least one firm has failed since the opening, or restore seed 77007 as a second hamlet game.

### `test/property-market.mjs`
- Line 63: was: The number compared was the engine's own maxPrice (propmarket.ts:562): shut.max < open.max * 0.97. Now: Same 0.97 bar, but max is worked out in the test adapter (test/qa/market.rs:24) as u.v/(1+BUY_CLOSING+LOAN_POINTS*u.w). Rust has no max_price. The engine's real bid limit, firmplans::firm_limit, was added on line 64 with only its direction checked. Fix: Tell the owner that the engine's own limit falls 2.3%, not 3%. Either apply the 3% bar to firm_limit and leave it red, or have the owner agree what the bar should measure.

### `test/refi-strong.mjs`
- Line 149: was: A quote capped by the lender's name limit is recognised by /single-name room/ in bindingWhy and accepted as honest sizing. Now: Same regex, but the engine now writes "lends one borrower only so much, and $X is what is left for you" (engine-rs/src/month/playerquote.rs:213, changed in #1799). sizedToRoom is always false. Fix: Match /one borrower only so much/, or compare the principal with E.concentrationRoom(g, product, class).capRoom so wording does not matter.
- Line 114: was: Ten seeds of stabilised buildings, minimum 5 buildings. The old engine read 37. Now: Five seeds, same minimum of 5. The last run read 19. Fix: Restore the ten seeds, or raise the minimum from 5 to about 15 so the sample cannot shrink unnoticed.

### `test/rival-loans.mjs`
- Line 21: was: Two seeds, 30 years each, on the standard city. Now: Two seeds, 12 years each, on a hamlet (line 18). Fix: Keep YEARS=30 for the nightly run and 12 for a quick pass, or count the mergers and takeovers seen and fail when there are none.

### `test/rival-smart.mjs`
- Line 62: was: An opportunity_fund with more than two buildings had to exist, and its leverage was checked. Now: A value_add_fund also counts, so the check can pass with no opportunity fund watched. The branch that passed when the firm had left the street is gone, which is stricter. Fix: Print each watched firm's kind and require at least one opportunity_fund, choosing a seed that has one if this seed does not.
- Line 98: was: rivalBuys with no preferred buyer: the street chose who bought at each price, and disciplined firms had to win more often at the high yield. Now: E.wouldBuy asks each core firm on its own as the preferred buyer (test/qa/firms.rs:195 passes Some(i)). Fix: Add one call with no preferred buyer at each price and check the kind of firm that wins.
- Line 112: was: 180 months played. Zero voluntary listings counted as a pass. Now: 60 months played, and voluntary > 0 is required (:121). Fix: Acceptable for speed if the PR says so. Otherwise run 180 months in the nightly.

### `test/station.mjs`
- Line 88: was: The 40-year life of civic works was tested on a separate campaign, seed 4242, on the standard town. Now: The control game of part 1 (seed 7777, now on the smaller 'town' map) is played on to 40 years instead. Fix: Fine for a daily run. For the nightly, run it on the standard size, or also assert that at least one work was shelved and one was funded.

### `test/unzoned.mjs`
- Green, but it tests the FAR and height limits, which are being taken out.

## In the harness

### `test/qa/credit.rs`
- Line 96: was: The engine counted a drift whenever a firm's debt and the sum of its loans, line and jobs differed by more than $1 at `tickLedger`. Now: Drift is inferred from what the tick moved: the change in the line plus the change on mortgages that still exist after the tick (`rows1`). A mortgage the tick wiped out completely is in `rows` but not in `rows1`, so it is not counted. Fix: Measure the gap before the tick, as the engine does: for each living firm, `round(debt - (line + its mortgages on deeds it still owns + its jobs))`, counted when above $1. Or also count rows that vanished while the firm still owns the deed.

### `test/qa/economy.rs`
- Line 32: was: islandRenterHouseholds was the engine's own count of let flats, compared with the register's renters (3% limit, households.mjs:67 and 78). Now: The adapter adds up occ / block_unit_sf over flatRolls itself. The engine's own count is households::raw_blocks (households.rs:2158). The copy uses the engine's flat size and refuses a state where the player holds buildings. Fix: Have the reader call raw_blocks and add up its units.

### `test/qa/null-town.mjs`
- Line 33: was: Each market check played its own town on every run. Now: The empty town's monthly rows are kept on disk, keyed by the engine wasm, this file, the seed and the parcels. The rows also come from adapters (E.residenceVac in qa-engine.mjs, E.availability), and those files are not in the key. Fix: Add qa-engine.mjs, rs-engine.mjs and the test/qa/*.mjs files to the digest on line 33.

### `test/qa/town.rs`
- Line 84: was: glut.mjs line 33 called devPencils(econ, 'office') with the old defaults: the developer's own site (at='dev', ninth-decile rent) WITH the lease-up cost (old value.ts:1685). Now: The reader answers with open_econ::dev_pencils_ordinary: the average address, WITHOUT lease-up. Fix: Ask the glut question of the pro forma the engine really uses for a site (planDevelopment, with lease-up), keeping the 'under half' limit. If that is not possible, delete this one assertion with that reason. Rename the reader so it does not claim to be devPencils.
- Line 79: was: one-envelope.mjs line 40 asked cityInfillCap, the one height rule the builder's search itself used. Now: Rust has no such shared rule. The reader writes it out again: physical_max_floors(lotArea*0.62, front, depth). The engine has its own inline copies in devfeas.rs:80, groundbreak.rs:136 and ownsites.rs:154. Fix: Make one shared Rust function used by the three callers and this reader (no change in numbers), or compare with the floors the engine's own builder search returns for the lot.

### `test/rs-engine.mjs`
- Line 73: was: vacant-lease.mjs called the engine's own staleDiscount(0), (24) and (120). Now: The harness answers staleDiscount from a JavaScript copy of the formula (PURE.staleDiscount). vacant-lease.mjs lines 32-37 test that copy. Line 129 also builds the 'cut book' ask from it (managed * staleDiscount(120)), and line 132 then asserts that ask is under 0.82 of managed. The copy was already in the harness before this branch, but these checks now rest on it. Fix: Add a `staleDiscount` reader in test/qa/leasing.rs that calls flats::stale_discount, answer it from test/qa/leasing.mjs, and remove it from PURE. zoneUseBar at line 75 is a constant null in the same place.
