# Firms with character, under one rulebook (2026-12-10)

**The goal.** Firms of one kind of money should differ the way real ones do, and stay smart.
COMPETITOR_AUDIT.md Q3 measured the starting point:
- the kind of money explains 91–99% of the spread in firms' numbers for the same building;
- same-kind firms correlate 0.96–1.00 across buildings and pick the same plan 94–100% of the time.

They run one calculation on the same inputs. The fix is different inputs (what a firm knows, owns,
is good at, and whose money it runs), not different formulas, styles or feuds.

**The rule for every step (PARITY_PLAN.md).**
- Each mechanic is built once, in a module both sides use.
- A firm's valuation reads it, and the player's results come out of the same code.
- Nothing goes in rivals.ts that only firms get.
- Each step adds two checks to `test/rival-parity.mjs`:
  - the same building under either owner gets the same cost, letting result and loan terms;
  - neither side reads anything the other cannot see.

**How each step is measured.** A report, not a target to tune toward.
- `node tools/firm-figures.mjs`, fed by the engine's `firm-years` program: how alike firms think, how ranks move, what became of new firms, and what a firm's returns go with. It replaces `firm-variety.mjs` and `firm-iq.mjs`, which went with the old engine.
- `node tools/town-figures.mjs --against`: sales, prices, rents, forced sales and failures in the same towns before and after.
- `pnpm conserve` after anything that moves money.

## The steps, in order

### 0. Level the information (done)
- A firm reads a player's building from the street until the player is selling it:
  `value.ts asOutsider` / `hiddenFromStreet`, used by the unsolicited caller (`actions.ts walkAwayToday`, `unsolicitedBidder`).
  - Before, one firm's number for one deed moved $456K between the deed let and the deed empty and worn, with nothing disclosed.
  - `test/rival-parity.mjs` checks the number does not move before disclosure and does after.
- `tools/firm-variety.mjs` was the yardstick then. Its baseline is in "Baseline" below; `tools/firm-figures.mjs` replaces it.
- The portfolio approach (portfolio.ts, the unsolicited call) now picks deeds by the let share the street sees and prices them deed by deed on the caller's own underwriting (`packageBids` under `asOutsider`). It used the player's true occupancy and the player's own appraisal times a drawn 1.00–1.09 (one draw removed: 143 → 142).

### 0b. A firm's pull on tenants is not its own record (done, 2026-12-11)
- `rivals.ts leaseW` was 1 / edge.leaseMonths times its staffing. The edge is letRecord.ts's record of the lettings that same draw produced: a loop with nothing under it. The player's buildings drew 1.
- Measured before the fix (4 seeds, years 5, 10, 15 and 20): the edge read exactly 1 in 14 of 16 samples. On seed 550991 at years 5 and 20, the draw ran 0.62–1.28, with no persistence (the correlation of a firm's edge five years apart was −0.00). The loop was mostly dormant, so it does not explain the variety numbers or the three high same-kind spreads in the baseline.
- Now the draw is the staffing share alone. The record is still kept and still read where a firm prices its own leasing.
- `test/rival-parity.mjs`: with every firm's record forced to half the market's months, no firm draws above 1. On the old code the highest draw was 2.00.

### 0c. In a credit squeeze a firm borrows what the desks write (done, 2026-12-11)
- `rivals.ts acquisitionLoan` and `packageFinance` took a flat 0.82 off a firm's own leverage whenever creditIdx fell under 0.8 [none sourced]. The desks already size the squeeze (`streetRefiProceeds`: the windows, the standards, their appetite), the same quote the player's loan comes from. So the squeeze was counted twice, and for firms only.
- Measured: creditIdx never fell under 0.8 in 20 years on 4 seeds (lowest 0.843, seed 4242), and the runs were identical before and after. The rule could only ever fire in a deeper crunch than these seeds produced.
- `test/rival-parity.mjs`: with credit shut, a firm's loan on a deal where its own covenant binds is the desks' quote ($267,200 both; $219,104 on the old code).

### 0d. A new firm opens with what its first building takes (2026-12)
`month/syndicators.rs`, `month/firmentry.rs`, `month/founders.rs`; tests in `engine-rs/tests/firms_that_differ.rs`.

**What was wrong.**
- A small town founded about 127 builders in 50 years. They opened with about $0.5M, 95% were gone in ten years and 26% never owned a building. They raised a year of office costs for a job that takes three.
- A city syndicator with no record opened with $30M to $68M of promised money, 43% never bought anything, and the firm was wound up after 11 months.

**What a new firm does now.**
- **A syndicator with no record raises for one building.** It finds the building for sale that looks cheapest against its own limit, and raises the price and closing costs less the loan, the work it plans, and one year of its office. If nothing for sale works, there is no firm yet.
  Source: SEC Form D filings studied by SLCG, 34,455 real estate offerings: the median offering is at most $3M, from 18 investors.
- **A builder raises enough to live until its first building opens:** the site and its share of the building, plus its office and one development manager through planning and construction.
  Source for how long firms last: BLS, 34.7% of establishments opened in 2013 were still open in 2023.
- A fund started by people leaving a firm, and a fund that buys in a crash, start as they did.

**Measured** (the build after #2062, each town with and without it, 25 years; "luck" is how often chance alone would give a change this large):

| A year | 20 small towns | The same maps, other luck | 3 Great City maps |
|---|---|---|---|
| Firms that fail | 4.5 to 3.2 (0%) | 4.4 to 3.3 (0%) | 10.2 to 8.9 (25%) |
| Firms founded | 4.8 to 3.5 (0%) | 4.6 to 3.5 (0%) | 8.8 to 7.4 (25%) |
| Buildings sold | 37.2 to 38.5 (10%) | 36.8 to 38.3 (5%) | 506 to 483 (50%) |
| Forced sales | 7.4 to 7.5 (74%) | 7.4 to 7.5 (81%) | 16.7 to 15.7 (100%) |
| Late loans | 0.44 to 0.42 (84%) | 0.41 to 0.39 (58%) | 0.72 to 0.53 (25%) |
| Price a foot | $260 to $262 (72%) | $250 to $255 (34%) | $461 to $453 (75%) |
| Largest firm's share, % | 22.9 to 21.7 (28%) | 22.3 to 20.3 (1%) | 8.1 to 9.2 (75%) |

| New firms | 10 small towns, 50 years | 3 Great City maps, 25 years |
|---|---|---|
| Builders founded, a town | 124 to 72 | 104 to 92 |
| What a builder opens with, $M of 2000 | 0.56 to 1.05 | 1.1 to 2.5 |
| Builders that never own a building, % | 25 to 13 | 19 to 11 |
| Builders gone in ten years, % | 95 to 88 | 75 to 70 |
| What a new fund firm opens with, $M | 1.8 to 0.8 | 41 to 3.1 |
| Fund firms that never own a building, % | 44 to 37 | 38 to 32 |

A new firm is no more likely to end up large, and firms of one kind still think alike (their prices correlate 0.984 before, 0.988 after). Rents, building and vacancy hardly move. With three maps 25% is the lowest "luck" can read, so the city column alone proves little.

**Still wrong.**
- No firm founded in play reaches the top five by year 25 or year 50.
- A small builder paid a whole development manager with no job under way. Fixed in 0e.
- The money behind a fund started by people leaving a firm is held to the lower quarter of what the street's firms have. No source for that.

### 0e. A new builder starts with a site it will build on, and staff when it builds (2026-12)
`month/founders.rs`, `month/firmreview.rs` (`would_sign`), `month/firmbills.rs` (`managers`), `month/room.rs` (`build_keep`); tests in `engine-rs/tests/firms_that_differ.rs`.

**Why new builders closed** (185 founders followed in three small towns over 25 years, on the build after #2069)
- 107 of them never put forward a scheme for the site they were founded for. The founding test was shorter than the one a builder puts to every site, and nobody's in particular. 106 never started a building.
- Each paid a development manager from the first day, about $94,000 a year in 2000 money, with nothing under way. Yours are paid for jobs under way.
- A purchase with no plan to build kept nothing back for a scheme already on file. Of 45 starts that still paid, 24 could not be funded.

**The rules now**
- A founder sets up only for a site the firm it is opening would sign for, on that firm's own test.
- A firm pays one development manager for every three jobs under way: one rule for you and for them. It counts a year of the next one's pay before it starts a job or signs for a site, as your Build page tells you (`hire_yr`).
- Money a scheme on file still needs is kept from every other purchase.
- The last two start when the game does: a town opens byte for byte as it did (43 maps). Opening land prices are on hold.

**Outside money was not the cause.** Firms already sign partners for each job. Tried alone (8 small towns, 20 years; 90% of new builders gone in ten years without them):
| Tried | Gone in ten years | What else |
|---|---|---|
| A developer's fee of 4% of cost, paid out of the job | 90% | no more jobs |
| Partners put in 80% of the equity for a firm with no record, not 50% | 91% | thinner firms, fewer jobs |
| A lot it already owns counts as its equity with the lender | 87% | within luck |

Don't try these again for this. The third is still a fault of its own: a scheme on file borrows against building and land (`claimjob.rs`), a lot already owned against the building alone (`ownsites.rs`), and so does yours. The law counts a borrower's land at its appraised value (12 USC 1831bb).

**Measured** (on the build after #2083, each town with and without it; "luck" as in 0d)

| 20 small towns, 50 years | Before | After | Luck |
|---|---|---|---|
| New builders gone in ten years, % | 92 | 82 | 0% |
| New builders that ever start a building, % | 43 | 59 | 0% |
| New builders founded, a town | 72 | 47 | 0% |
| Of those, last ten years, a town | 5.9 | 8.6 | 0.4% |
| New builders that end in unpaid debts, a town | 10.7 | 3.8 | 0% |
| Growth a year, all new builders, % | -11.6 | -3.8 | 0% |
| Growth a year, those that last ten years, % | -1.2 | -1.9 | 51% |
| Towns with a new firm in the top five at year 50 | 1 | 0 | 100% |

An earlier run, on other maps and the build after #2067 and without the pay counted ahead, gave 88 to 75% gone in ten years, 45 to 68% that start a building, and a new firm in the top five of 2 towns in 20.

| A year | 40 small town runs, 25 years | 3 Great City maps, 15 years |
|---|---|---|
| Firms that fail | 3.3 to 2.8 (0%) | 13.7 to 11.4 (25%) |
| Firms founded | 3.6 to 3.2 (0%) | 11.3 to 8.2 (25%) |
| Buildings started | 6.9 to 7.0 (58%) | 37.2 to 35.7 (50%) |
| Flats standing, average | +0.2% (74%) | +0.4% (25%) |
| Flats' rent | level (47%) | level (25%) |
| Price a foot | $272 to $266 (6%) | $371 to $377 (75%) |
| Land price a foot | $63 to $73 (2%) | $159 to $116 (50%) |
| Forced sales | 3.2 to 3.4 (27%) | 7.7 to 6.0 (50%) |
| Buildings sold | 32.8 to 34.1 (3%) | 410 to 397 (75%) |
| Largest firm's share, % | 23.6 to 22.4 (3%) | 8.3 to 8.4 (100%) |

One run a town, so read the smaller moves as noise (`docs/agents/checks.md`). Land rose in 19 of the 40, so a few towns make that average.

**Late loans do not rise.** One run a town read 0.30 to 0.39% of balances, "up in 25 of 40, luck 6%". Main against itself, with $1,000 moved in one firm's account, gave 0.30, 0.32 and 0.38%. With three runs a town on each side (120 a side): 0.33 to 0.32% (68%), forced listings 8.9 to 8.7 a year (44%), starts 6.7 and 6.7 (97%). None of the three rules stood out taken alone.

**Why founded firms grow slower than dealt ones** (before the change, on the build after #2067, 20 small towns, middle firm-year)
- Most are builders, and builders earn little here: 1.6% a year for those dealt at the start, against 5.0% for other firms and 6.7% for syndicators.
- They are small. A new builder's office and staff took 13.9% of its worth a year (7.0% now), against 0.3% to 0.4% for dealt firms that don't build. Dealt builders under $5M shrink too: -4.5% a year.
- 39% of a new builder's worth is bare land, which earns nothing, and it has nothing planned or under way in 61% of its years (52% now).
- It is not money borrowed: they owe less of what they own (35%) than dealt builders (43%).
- New syndicators that last earn 5.7% a year, near the 6.7% of dealt ones.

**Real life.** 65% of US workplaces opened in 2013 were gone in ten years (BLS); about 58% of real estate ones, from sites quoting BLS table 7, which could not be opened. A sponsor puts in 10% to 20% of the equity (Enterprise Community, 2021), 15% to 20% or more on a first deal (a trade glossary). A developer's fee is 3% to 5% of cost (a trade article, no survey). Nearly 80% of home builders and trade contractors are self-employed (NAHB, 2025).

**Still wrong**
- Builders that last don't grow. Why building pays them so little: `FINDINGS_BUILDERS.md`; the cures are #2091, and builders founded in play still shrink.
- 8 in 10 still close in ten years, against about 6 in life.
- No new firm rises to the top five: not one of 20 towns at year 50 on the last measure.

### 0f. A competitor pays the investors in its deals as you pay yours (2026-12, in the game)
`month/dealcash.rs`, `month/room.rs` (`still_held`), `month/investors.rs` (`firm_fund_network`), `month/firmplans.rs` (`comps_cap_fresh`); tests in `engine-rs/tests/partners_are_paid.rs`.

**A letting loan belongs to its deal** (2026-12, after #2091 and #2124 met). The part of a building loan the bank holds back for tenants and brokers was paid to the firm, while the deal's account carried only the bills. A sale then paid the partners too little by that much. The deal now keeps the loan until its letting bills use it up (`jv.letting`, `release_letting`, `of_sale`, `settle`); what is left at a sale is shared like the rest.

**The look first** (main at #2103, nobody playing, 25 years, one run a map; `firm-years`, `tools/firm-lives.mjs`)

| | 5 small towns | 2 Great City maps |
|---|---|---|
| A firm's purchases a year, and sales | 1.6, 1.1 | 4.6, 3.9 |
| Its purchases in its main district, and of its main use | 60%, 84% | 62%, 70% |
| Of year 1's five largest, still there in year 10, and year 25 | 3.8, 3.2 | 3.0, 2.5 |
| Firms founded in play among the five largest, years 5 to 25 | 0 | 0 |
| Best place of a firm founded in play, year 25 | 11th | 27th |
| Firms under $3M gone in ten years, and over $30M | 87%, 9% | 94%, 34% |

- Who leads: the REITs, pension accounts, foreign investors and private operators dealt at the start, in every decade.
- What a player sees of a firm: most lines in its log were renovations and loan paydowns. Its page leaves those out now.

**Why small firms never rise**
1. The leaders start at $45M to $200M, a new firm at about $1M, and the town's own investors are too few to close that in 25 years.
2. Sound builders lost their name. A competitor paid its own credit line out of a sale before its partners, kept their share of rent and refinancings, and struck them off when work stopped. Its partners got their money back in 40% of deals and nothing in 26%.
3. Its record counted sales alone. Yours counts what you hold and how far you have grown.
4. A new syndicator could not ask the people who know it for its next building, as you can. 1 of 31 ever raised again.

**Measured** on main at #2094, 20 small towns, 25 years, three runs each side, every firm's cash moved by $1,000 to $3,000 between runs. "Itself" is the range of main's three runs.

| | Main | Itself | With it | Luck |
|---|---|---|---|---|
| Partners who get their money back, % of deals | 39.8 | 38.7 to 41.1 | 72.4 | 0% |
| Firms of $3M to $10M gone in ten years, % | 67.9 | 63.3 to 70.4 | 53.9 | 2% |
| Firms of $10M to $30M gone in ten years, % | 43.1 | 39.8 to 48.3 | 36.5 | 2% |
| Return a year, $3M to $10M, % | 5.4 | 4.1 to 7.4 | 7.4 | 25% |
| Return a year, over $30M, % | 6.0 | 6.0 to 6.1 | 6.2 | 12% |
| Founded in play among the ten largest, year 25 | 1.20 | 1.10 to 1.25 | 1.08 | 57% |
| Founded in play among the five largest, year 25 | 0 | 0 | 0 | |
| **Largest founded firm at its best, $M** | 62 | 61 to 65 | 47 | 2% |
| **Largest firm's share of firms' space, %** | 22.1 | 21.8 to 22.3 | 24.4 | 1% |
| **Land price a foot** | $74 | 68 to 86 | $64 | 15% |
| Building price a foot | $270 | 268 to 274 | $275 | 16% |
| Rents, four uses | | | +0.5% to +1.3% | 2% to 22% |
| Buildings started a year | 6.9 | 6.8 to 7.0 | 6.8 | 39% |
| Buildings sold a year | 32.2 | 31.7 to 32.5 | 32.9 | 13% |
| Late loans, % | 0.28 | 0.27 to 0.29 | 0.36 | 15% |
| Firms that fail a year | 2.62 | 2.57 to 2.68 | 2.63 | 96% |

| Great City, 6 maps, 10 years, three runs each side | Main | Itself | With it | Luck |
|---|---|---|---|---|
| Partners who get their money back, % of deals (one run) | 22.9 | | 83.1 | 3% |
| Founded in play among the ten largest, year 10 (one run) | 0 | | 0 | |
| Largest firm's share of firms' space, % | 5.5 | 5.4 to 5.5 | 5.7 | 41% |
| Land price a foot | $141 | 130 to 157 | $140 | 94% |
| Building price a foot | $392 | 387 to 395 | $401 | 6% |
| Rents, four uses | | | -0.3% to +1.0% | 3% to 69% |
| Buildings started a year | 40.8 | 40.4 to 41.2 | 38.8 | 19% |
| Buildings sold a year | 444 | 441 to 447 | 440 | 69% |
| Late loans, % | 0.44 | 0.42 to 0.46 | 0.39 | 59% |
| Firms that fail a year | 9.7 | 9.5 to 10.0 | 10.1 | 6% |

Six maps cannot show luck under 3%.

**Still wrong**
- No small firm rises to the top. New builders were living partly on their partners' money: paid properly, they are worth less (on the first build: $31M a town in year 20, from $49M), and new syndicators, who can raise again, more ($19M, from $10M).
- The largest firm ends a little larger.
- A competitor's partners take an 8% preferred return and it keeps 20% above that, whatever its record. Yours ask 12% of a firm with no record, and you keep nothing until 15% (`BAND_HURDLES`, `BAND_PROMOTES`). That is still in its favor.
- Your deals pay you a development and a management fee once you have a record; a competitor's pay it none.
- Giving a pension account or a pooled fund a circle of its own to raise from was tried: the largest firm's share went to 26.2%. Don't.

### 0g. A firm that grows buys fewer, larger buildings and builds more (2026-12, in the game)
`month/staff.rs`, `closingcost.rs`, `napkin.rs`, `devarm.rs`, `team.rs` (`deal_price`), `room.rs` (`dev_team_of`), `payout.rs`, `firmplans.rs` (`off_grade`); tests in `engine-rs/tests/who_buys_small.rs`; the table is `tools/firm-sizes.mjs` on the lines `firm-years` writes.

**Why the richest firms owned the small buildings**
1. Buying and running a building cost a percentage of it, whatever its size, so 8,000 square feet were as good a use of a big firm's day as 80,000.
2. A firm sized its deal team on its own last purchases. One that had bought small hired for more small ones.
3. It took its deals in order of yield, and small buildings yield more.
4. Investor firms never built, however rich, and what their buildings sold for stayed in the bank.

**What does the work now.** Nothing reads a firm's size, caps what it owns or names a smallest building.
- **People and closings cost money.** Past the first few, which the owner does alone, each building takes a sixteenth of an asset manager and each closing part of a buyer's year, and every closing has a bill that does not move with the price. You pay both by the same sums, and your offer shows them.
- **A firm ranks deals and projects by the dollars they would earn it**, since each takes the same weeks of its people. It plans on the sales and jobs its money could reach.
- **It sells what it has outgrown** through the review it always had: a small building now costs a big firm more of its rent than it costs a neighbor, so the neighbor pays more than it is worth to the firm.
- **Institutions ask more of a building the further it is under Class A**, by the difference their own survey answers give.
- **A firm that could keep a development manager busy opens a development arm**, and one short of money for a project sells buildings toward it.
- **Money that has lain idle for a year goes home** to the firm's owners.

**Measured**, before → after, with nobody playing, thirty years a town:

| Years 26 to 30 | Small towns (12) | Great City (2) | World City (1) |
|---|---|---|---|
| Top 5 firms: buildings owned | 434 → 290 | 1,326 → 511 | 1,907 → 600 |
| Top 5 firms: share of the town's buildings, % | 63.8 → 43.0 | 27.2 → 10.5 | 21.5 → 6.80 |
| Most buildings one firm owns | 187 → 127 | 413 → 284 | 561 → 377 |
| Top 5 firms: median building, sf | 27,451 → 32,155 | 20,139 → 26,945 | 15,662 → 41,143 |
| Small firms: median building, sf | 9,940 → 9,023 | 15,000 → 11,200 | 9,042 → 4,900 |
| Top 5 firms: median purchase, sf | 8,732 → 11,083 | 10,111 → 12,710 | 7,342 → 23,228 |
| Top 5 firms: median purchase, $M | 2.85 → 3.46 | 2.80 → 3.39 | 1.82 → 6.02 |
| Small firms: median purchase, sf | 8,198 → 7,429 | 7,453 → 8,596 | 7,299 → 9,747 |
| Top 5 firms: share of buildings under 20,000 sf, % | 69.3 → 63.8 | 64.8 → 45.5 | 66.4 → 32.5 |
| Town: share of buildings under 20,000 sf, % | 78.7 → 78.6 | 72.3 → 69.1 | 72.9 → 71.1 |
| Buildings private owners hold, % | 22.8 → 47.1 | 26.6 → 50.5 | 25.4 → 61.9 |
| Sales a year, under 5,000 sf | 6.57 → 5.40 | 40.8 → 36.5 | 153 → 68.6 |
| Sales a year, 5,000 to 20,000 sf | 20.3 → 20.5 | 185 → 150 | 449 → 276 |
| Sales a year, 20,000 to 100,000 sf | 4.53 → 4.73 | 49.6 → 76.1 | 114 → 125 |
| Sales a year, over 100,000 sf | 0.28 → 0.18 | 3.50 → 5.80 | 2.00 → 14.4 |
| Sales a year to private owners | 0.00 → 8.68 | 0.00 → 74.9 | 0.00 → 195 |
| Top 5 firms: cash, % of what they own | 11.3 → 4.04 | 5.57 → 2.39 | 8.82 → 2.12 |
| Net assets of the largest firm, $M | 600 → 399 | 1,405 → 752 | 1,548 → 1,762 |
| Net assets of the fifth, $M | 220 → 150 | 797 → 611 | 809 → 724 |
| Top 5 firms: projects under way | 0.55 → 4.05 | 1.80 → 6.20 | 0.00 → 4.40 |
| Firms at the end | 17.2 → 15.6 | 121 → 137 | 246 → 276 |
| Firms that closed, a year | 2.26 → 2.17 | 6.37 → 7.73 | 10.6 → 13.1 |
| Firms merged or bought, a year | 0.70 → 0.40 | 1.00 → 1.00 | 1.00 → 1.00 |

Projects over $25M started in thirty years: 84 → 112 and 84 → 169 in the two Great City towns, 101 → 315 in World City, more of them in the first twenty years than the last ten.

**What got worse**
- More firms close in the big towns: 7.7 a year against 6.4 in Great City, 13.1 against 10.6 in World City. More are founded too, so there are more firms at the end.
- In World City the largest firm ends with more net assets (one town, $1,762M against $1,548M).
- Fewer buildings under 20,000 square feet sell each year in the big towns. The richest firms buy fewer of them.
- Buyers ask about a point more of income for the price (one Great City town's offices over 30 years: 7.5% before, 9.0% after). Pension and foreign money used to bid small buildings up. Small towns' prices a foot are about 5% lower and Great City's are the same.
- Small towns start fewer new builders. One saved test town that has stopped growing breaks almost no ground now, where the old rules built two or three projects a year. The big towns build more floor area than before.

**Private owners only sell (owner's rule, 2027-01-01).** As first built they also bought: with money put by from rents and sales and a bank's loan, they made a third of all purchases, and the table above has them in it. That is taken out (`tests/private_owner_money.rs` fails if one ever buys or bids). What the rest of 0g does without them, nobody playing, thirty years a town:

| Years 26 to 30 | Small towns (6): before 0g | with private buyers | now | Great City (3): before 0g | with private buyers | now |
|---|---|---|---|---|---|---|
| Top 5 firms: buildings owned | 441 | 259 | 314 | 1,397 | 382 | 677 |
| Top 5 firms: share of the town's buildings, % | 64.8 | 40.2 | 49.4 | 27.1 | 8.50 | 14.7 |
| Top 5 firms: share of the town's floor area, % | 62.6 | 48.0 | 51.5 | 24.9 | 14.3 | 18.2 |
| Most buildings one firm owns | 183 | 127 | 133 | 410 | 193 | 406 |
| Top 5 firms: median building, sf | 34,163 | 31,728 | 30,885 | 17,163 | 29,413 | 18,019 |
| Top 5 firms: median purchase, sf | 8,452 | 10,484 | 10,083 | 8,923 | 12,388 | 9,239 |
| Small firms: median purchase, sf | 8,359 | 7,071 | 6,045 | 7,135 | 7,564 | 6,184 |
| Top 5 firms: share of buildings under 20,000 sf, % | 68.3 | 68.8 | 70.5 | 68.9 | 45.0 | 57.8 |
| Buildings private owners hold, % | 23.4 | 52.1 | 23.4 | 25.4 | 60.8 | 30.8 |
| Sales a year, under 20,000 sf | 27.7 | 28.3 | 29.1 | 258 | 233 | 254 |
| Net assets of the largest firm, $M | 627 | 343 | 333 | 1,241 | 987 | 1,272 |
| Net assets of the fifth, $M | 209 | 91.4 | 129 | 786 | 601 | 608 |
| Firms at the end | 17.8 | 15.2 | 17.8 | 111 | 114 | 115 |
| Firms that closed, a year | 2.26 | 1.77 | 1.52 | 6.21 | 7.02 | 7.21 |

- About six tenths of the fall in the top five's share stays in small towns and two thirds in Great City. It comes from what people and closings cost, ranking by dollars and the development arms.
- What private buyers alone did: they held the largest holding in Great City to about 190 buildings. It is back at about 400. The firm that has it is a local operator of small buildings that never outgrows them, and in Great City about one game in two ends with such a firm among the five richest. Before 0g three or four of the five richest each had 300 to 416.

**An owner's money** (`streetloans.rs`, same test file). Its book is read again the day it sells or loses a building, so it is not paid the rent of one it has sold; it owes a sale's tax only as far as its money goes; and what its buildings don't need goes home each month.

**What buyers pay against the cost of building new**, with private owners still buying: the sale price over the land's value plus a new building of the same size, 30 years of two Great City towns and 12 of a World City. On the 5% of lots with the dearest land, pension, foreign, open-end and REIT money pays over it in 38% of its purchases (median 0.94 of it), and everyone else in 13% (0.69). On the top 1% of lots the median is 0.66: most of what stands there is old and small, and the price is mostly land. Nobody is told to overpay. It comes from the return each kind of money asks.

### 0h. Firms of one kind that differ (2026-12, in the game)
`month/mind.rs` (`keeps_yr`, `job_ltv`), `firmplans.rs` (`keep_exit`, `off_grade`), `fundlimits.rs` (`firm_deal_share`), `firmentry.rs` (`founded_ltv`); tests in `engine-rs/tests/firms_that_differ.rs`; the table is `tools/firm-traits.mjs` on the lines `firm-years` writes.

Every builder was set up with the same debt and borrowed what the bank would write, every fund could put the same quarter of itself into one deal, every institution asked the survey's average for a building under Class A, and every owner with no date to sell by was taken to keep a building twelve years. Each firm now draws its own at its founding, from the spread real ones show, and its card says so:
- **A builder's debt**: 55 to 70% of a project's cost, and it keeps to it.
- **A fund's largest deal**: 10, 20 or 25% of the fund. Nobody may go over the 25% your own fund is held to.
- **An institution's taste for lesser buildings**: from the least to the most that investors ask over a Class A return.
- **A long view**: 3 to 19 years for an owner with no date to sell by. It plans its staff and its loans on it, and counts what its next sale will cost. One that keeps a building 19 years can pay 2% more for it than one that keeps it 4.

Before and after on the same code, 30 years, nobody playing. Six small towns and three Great City ones, each on four sets of dice, the same on both sides. Every pair that was run is in the table; three more Great City towns from an earlier comparison were not run again, to save time. Measured just before #2329. What firms own is read in the last January, what they buy and close over years 26 to 30:

| | Small towns (24 pairs) | Rose in | Great City (12 pairs) | Rose in |
|---|---|---|---|---|
| Top 5 firms: buildings owned | 349 → 367 | 13 | 703 → 710 | 7 |
| Top 5 firms: share of the town's buildings, % | 56.3 → 57.9 | 13 | 15.0 → 14.5 | 6 |
| Most buildings one firm owns | 139 → 148 | 12 | 448 → 392 | 1 |
| Top 5 firms: median building, sf | 21,574 → 18,690 | 10 | 25,369 → 19,830 | 4 |
| Top 5 firms: median purchase, sf | 10,082 → 9,437 | 13 | 11,058 → 12,626 | 8 |
| Top 5 firms: share of buildings under 20,000 sf, % | 71.9 → 73.8 | 16 | 55.6 → 57.0 | 7 |
| Net assets of the top 5, $M | 1,195 → 1,375 | 20 | 4,912 → 4,940 | 6 |
| Projects firms broke ground on, a year over the thirty | 5.4 → 5.8 | 18 | 36.3 → 40.9 | 11 |
| Firms at the end | 17.7 → 17.6 | 9 | 119 → 130 | 10 |
| Firms that closed, a year | 1.58 → 1.79 | 19 | 7.22 → 6.90 | 4 |

Averaged over the last five Januaries, the top five's share moves by +2.4 points a pair in small towns (standard error 1.8, up in 14 of 24) and by -0.8 in Great City (0.9, up in 3 of 12).

Great City's most careful quarter of builders borrow 57% of a project's cost and the boldest 64%; they were all near 61%. The careful third start 1.20 projects each and the bold third 1.62.

**What got worse:** in small towns the top five end with 15% more net assets (20 of 24; Great City's with 1% more, 6 of 12) and 1.8 firms close a year against 1.6. The top five's median building is smaller in both sizes, though in no more games than chance would give. One game says little here: the same town on other dice ends with anything from 7 to 24% of its buildings in five hands.

**Tried and left out: a builder tied to one product and one finish.** Real sponsors keep to about one kind of property, but they have more than one town to find it in. Here two in three builders tied to their first product and finish had nothing to build in the years it did not pay: Great City ended with 88 firms instead of 120, and builders with three projects or more fell from 102 to 43 in eight towns.

### Not simple, so not done here (measured in COMPETITOR_AUDIT.md)
- **97% of firm refinancings land in the balloon month.** The cause is stated at rivals.ts tickMaturities: firm loans carry no prepayment terms, so an early refinance would be free. The fix is putting the product's prepayment terms on firm loans, as the player's loans already have (the lenders' step, BANKING.md).
- **The distress cadence** (rivals.ts: a cushion of 0.4% of AUM, a sale every second month in arrears, a deed in lieu every third). Replacing it needs a cash forecast of the firm's own next months.

### 1. District knowledge, for both sides
- Beliefs (beliefs.ts) are split by class and district. An owner reads exact numbers for its own buildings and districts, its broker's deals, and the lagged survey everywhere else.
- Firms value buildings with it. The player's market pages show the player's own version, built on the same sources.
- **Owner's call before it lands:** this means the player stops seeing the city's actual current record (MarketPage.tsx:795 and CompsSheet.tsx:106 chart `econ.history`).

### 2. Running costs fall with scale in a district, for both sides (done, 2026-12)
`engine-rs/src/month/manage.rs`; tests in `engine-rs/tests/firms_that_differ.rs`.

**The rule.**
- Every building still pays the market's 4% management fee. Appraisers, lenders and other buyers read that.
- An owner with many feet in one district runs them for less and keeps the difference: its G&A is lower by it. One rule for a competitor and for the player.
- A firm pays more for a building near its own, by what that building would save it. The Buy page shows the player the same saving.

**How much.** Nothing up to 93,000 feet in a district, 11% of the fee at 233,000 and 20% from 652,000.
Source: J. Goodman, Harvard JCHS W04-7 (2004), about 2,000 US apartment properties: management and administrative costs a flat by size, weighted by the National Apartment Association's survey.
- Judgement: the study is of flats on one site. Here a district's buildings share an office the same way, and shops, offices and sheds follow flats.
- Left out: the study's saving on staff who work in the building, because that is one building's staff.

**Measured** (on the build after #2062, with step 0d in both; 25 years):

| A year | 20 small towns | The same maps, other luck | 3 Great City maps |
|---|---|---|---|
| Buildings sold | 38.5 to 39.5 (27%) | 38.3 to 39.0 (29%) | 483 to 484 (100%) |
| Forced sales | 7.5 to 8.0 (22%) | 7.5 to 7.7 (51%) | 15.7 to 15.9 (100%) |
| Firms that fail | 3.2 to 3.3 (12%) | 3.3 to 3.4 (35%) | 8.9 to 9.3 (25%) |
| Late loans | 0.42 to 0.43 (98%) | 0.39 to 0.44 (49%) | 0.53 to 0.53 (100%) |
| Price a foot | $262 to $253 (15%) | $255 to $251 (40%) | $453 to $453 (100%) |
| Largest firm's share, % | 21.7 to 21.0 (34%) | 20.3 to 22.4 (1%) | 9.2 to 8.4 (50%) |

**Who gains** (20 small towns, 50 years, with and without it):

| | Without | With | Luck |
|---|---|---|---|
| Largest firm's share of net worth at year 50, % | 33.4 | 32.9 | 78% |
| Top five's share at year 50, % | 83.1 | 82.6 | 77% |
| Share held by firms founded in play at year 50, % | 2.3 | 1.5 | 10% |
| New firms gone in ten years, % | 88.1 | 89.1 | 21% |
| Largest firm's share over years 1 to 25, % (40 runs) | 21.0 | 21.7 | 5% |

- The saving itself goes only to owners past 93,000 feet in a district, so a small firm gets none of it. The largest do not run away over 50 years, and new firms do no better: they lean a little worse, within luck.
- Nothing moves clearly one way in both sets of small towns. Forced sales and failures lean up by less than half a sale and a sixth of a firm a year.
- Firms of one kind differ a little more: the kind of money explains 96.0% of the spread, from 98.0% (10 small towns), and 94.1% from 95.0% (3 cities). It is a small step: 4% of rent times a fifth is under 1% of rent.

### 3. Concentration is priced by the lenders
- Lenders size and price a loan by how concentrated the borrower's book is in that district and class. This extends the existing single-borrower limit (`singleNameCap`, `nameLimit`).
- Both sides get the same quote. A firm's valuation picks it up through its loan, with no separate firm formula.

### 4. The leasing record belongs to whoever does the letting
- letRecord.ts moves from firms to letting teams. The player's lettings are measured against the market the same way and earn the same speed and rent edge.

### 5. People are staff, from one hiring pool
- Firm principals and the player's hires come from the same pool, with the same edge from their background (class or district).
- Succession at a firm means its people leaving. Both sides can hire them.
- **Left out for now (2026-12).** A firm's traits at its founding barely go with what it earns: across 20 small towns and 3 cities, returns inside a kind spread 4 to 5 points a year, and their rank correlation is at most 0.13 with building cost, 0.12 with optimism and about 0 with letting. A shared pool would have to say how much a person's background is worth, and no source was found for that size. Without one it would be a made-up number.

### 6. One investor model
- Firm funds (rivals.ts fund fields) and the player's fund (fund.ts) use the same rules:
  - investors price the money on the track record against its target;
  - closed-end funds have deadlines;
  - open-end investors withdraw after bad years.

### 7. The public record, both ways
- A firm card shows deeds, recorded mortgages and their maturities, a fund's announced term, and the realised track record.
- Firms read exactly those facts about the player and nothing more.

## Baseline (the old engine's firm-variety.mjs at step 0)

Seeds 12007, 4242, 73303, 550991 at months 36, 120 and 240, up to 120 buildings a sample. For every living firm whose box admits the building, its own number (`firmLimit`) at the appraisal.

- **Pooled:** the kind of money explains 98% of the spread between firms (from 91% to 99% across samples).
- **Same kind of money** (137 pairs): correlation 0.99, sd ln(A/B) 0.044, and the same plan in 100% of cases.
- **Different kinds of money** (782 pairs): correlation 0.76, and the same plan in 64% of cases.
- Three samples (4242 and 12007 at month 240, 73303 at month 36) show same-kind sd near 0.21; the rest sit at 0.007–0.037. The source of those three is not yet traced; the firm's edge (`letRecord`) is the first suspect.

Every later step reports these numbers again. The target is that the same-kind correlation falls and the same-plan share falls, while bidding discipline (buys above the firm's own number, 0.1% today) and valuation error (sd 0.248 against the appraisal's 0.250) hold.

## Baseline on the Rust engine (`firm-figures.mjs`, December 2026, before step 0d)

| | Small towns | Great City |
|---|---|---|
| Spread between firms explained by the kind of money | 98.1% | 93.8% |
| Same kind: correlation of what they would pay | 0.991 | 0.993 |
| Same kind: same plan for the building | 96.5% | 98.3% |
| Years with a new largest firm | 11.4% | about 4% |
| Firms founded in play in the top five at year 25 | 0 | 0 |

**The real world, for comparison.**
- NMHC's 50 largest US apartment owners: 40 of the 2020 list were still on it in 2025, and 7 of its top 10.
- AIMCO was first in 2000, 30th in 2020 and off the list by 2025. Greystar was 8th in 2020 and first in 2024.
- These are national owners. No list of the largest owners in one small city over time was found.
