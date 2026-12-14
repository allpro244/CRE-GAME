# How renters find a flat: investigation and plan (2026-12-14)

Owner, 2026-12-14: *"The entirety of how apartment tenants find and lease
space needs a revamp. If you increase your street price by 5-10% everyone
leaves. If you keep at street price then it gets 100% leased instantly. Look
how the other asset classes work for tenants finding space … No dice, no
floors, no caps. Tenants looking to move should be smart and work like they do
in the real world."*

This is a plan for the owner to approve. No engine code has changed yet.
It continues `FLATS_LEASING_PLAN.md`, which moved the player's flats onto the
household register (2026-12-11/12).

## What was measured

`tools/flats-ask.mjs` was run with the asks changed to 0/+5/+10/+15% (and −5%).
It used small blocks bought at the opening, held 24 months, on seeds 0 and 1.
The asks are over the block's mark (`flatsMarkPsf`). "occ" is the block's
leased share.

| seed 0, city flat vacancy 3-9% | m0 | m6 | m12 | m18 | m24 |
|---|---|---|---|---|---|
| +0%, 13k sf | 45% | 100% | 100% | 91% | 100% |
| +5%, 14k sf | 100% | 90% | 100% | 100% | 100% |
| +10%, 17k sf | 100% | 93% | 80% | 60% | **53%** |
| +10%, 15k sf | 100% | 100% | 91% | 82% | 73% |
| +15%, 9k sf | 100% | 63% | 63% | 63% | **13%** |
| +15%, 9k sf | 100% | 100% | 88% | 88% | 63% |

Seed 1 tells the same story. Blocks at −5% to +5% stay at 85-100%. A
289k sf block at +10% went from 97% to 39% in two years. A 12k sf block at
+10% held at 80%.

So the owner's report holds, with one correction. Raising the ask does not
empty a block at once. It **stops it from ever signing a new household**, and
the block then drains at the turnover rate. A block at the mark fills on the
first tours. Between those two outcomes there is almost no middle ground.

## Why: five faults in the renter's search (`households.ts`, the seekers loop)

1. **A hard cap on what any renter will pay: `searchCap`.**
   `searchCap = goingRel * (1 + 1/LEASE_M)`: the street's comps plus one
   month's rent (+8.3%). A flat priced above that is never signed, whoever
   tours it (`val(x) <= searchCap`). The guest cards are cut to the same line
   (`alt = min(budget, mktUnit * searchCap)`).
   This is the wall the owner hit. A block at +10% sits past it for every
   household in the region, so its new lettings drop to zero, not just fall.
   It was added 2026-12-12 (finding C) to stop walk-ups charging 1.5x on a
   few rich cards. That fault was real, but the fix was a cap. The owner's
   rule rules out caps, and this one binds in normal play (CLAUDE.md fake
   five).

2. **Every renter ranks the flats the same way.** A renter signs "the best
   value on its list", meaning the lowest `rel` (ask over the block's market
   rent). There is no taste per flat. The only taste a household has is for
   the island against the mainland (`a.taste`, `LOC_SIGMA`). Two flats with
   the same rel are the same to everyone, and one 1% cheaper beats the other
   for everyone who sees both. That is Bertrand competition. Demand for one
   block is then a step at the going rate, not a curve. Office, retail and
   industrial do not work this way: each firm draws a Gumbel taste for each
   building it tours (`tenantMarket.ts` `TASTE`). Its scale is taken from two
   published facts (months of supply, and the Wheaton-Torto rent
   adjustment). The result is an elasticity near 4.5 for office, so a post
   10% too high loses about 36% of its lettings, not all of them.

3. **Where you live does not matter, except island against mainland.** A
   firm values a building by its address's market rent, its fit, and its
   distance from its people and partners (`worthOf`, `placeCost`). A
   household values a block only by its rel. Its commute is counted once, for
   the island as a whole (`commuteSaving`), not from this block to the
   earner's employer. Households already carry their employer (`emp1..3` are
   firm ids), and firms have positions (`ctx.pts`), so the real reason two
   blocks differ for one household is already in the data and unused.

4. **A renter's search is one look a year, with no deadline.** Each household
   across the water tours once a year, phased by its id. If its shortlist
   has nothing at or under `searchCap`, it `break`s and goes home for twelve
   months. Real renters search when a lease is ending. They have a notice
   date, keep looking week by week, and lower their standards as the date
   gets close (sequential search with a deadline). Commercial already models
   this: a firm has a search clock (`searchMonths`, `holdBack`, `patience`),
   so a firm with time opens low and a firm out of time takes what is there.
   Flats have none of it (`holdBack`: "a class with no months-on-market
   figure — flats — holds nothing back").

5. **A sitting renter's choice to renew ignores the street next door.** At a
   lease end a household compares the renewal rent only with the mainland
   (`wantsIsland(renew, MOVE_LOG)`). It never asks "is the block across the
   street cheaper for a flat I like as much?" Firms do ask this: a sitting
   firm weighs its own suite, on the taste it signed with, against every
   option its broker could show it, less the cost of the move
   (`stayOdds`, `offerForPlayer` with `sitting`). Also, whether a household
   moves "for family or other reasons" is decided by a coin
   (`R.u() < RESID_MOVE`), which is a dice roll inside the model.

Two smaller faults that follow from these:

- **Instant fill at the mark.** In a market 3-5% vacant, every renter whose
  lease is ending is at a door, and they all rank flats identically. So the
  cheapest-relative listings fill on the first tours, and a block at the mark
  is never worse than its neighbours. A real block at market in a tight
  market also leases fast. What is unreal is that the speed does not depend
  on the block at all: its location for the people touring, its finish, its
  size of flat.
- **Lease-up has no concessions.** A real new block offers a month or two
  free and lowers the free rent as it fills. Commercial has the package
  (`compsPackage`, free rent and fit-out moving before the face). Flats have
  only a face.

## What real renters do (the rules to build)

[S~] marks published figures that need a source pinned in the comment when
the code is written (step 0 below).

- **They search when they have to, against a deadline.** About 45% of renter
  households move each year (NMHC; Census AHS, already used for
  `RESID_MOVE`). Most give 30-60 days' notice and search in the 4-8 weeks
  before their lease ends [S~: NAA/NMHC renter preferences surveys; Zillow
  Consumer Housing Trends, renters' median search ~1 month]. A renter who has
  not found a flat by the deadline renews month to month, doubles up, or
  takes the best thing left.
- **They tour a handful of places and choose among them on more than
  price:** commute to work, the building, the flat, the street. Those
  differences between households are why two blocks at the same rent let at
  different speeds [S~: hedonic rent studies; the spread of rents on like
  flats in one market].
- **They know the going rate only roughly,** from listings and their own
  tours. They do not know each block's "market rent".
- **They take a flat when it beats what another week of looking is likely to
  bring,** less the cost of looking. This is the reservation rule of
  sequential search (McCall 1970; Stigler 1961). It is not a cap. It falls
  as the deadline nears and rises with what the renter has seen.
- **Sitting tenants rarely leave over a small raise.** Moving costs about a
  month and a half of rent (`MOVE_LOG`, already sourced), and they like the
  flat they chose. Retention on renewal offers runs ~50-55% [S~: NMHC /
  RealPage renewal conversion]. A tenant leaves when the market shows them
  something better by more than the move.
- **Landlords trade rent against time dark.** A flat asked 10% over the
  market does not stand empty forever. It waits longer, for the renter who
  values it most. Typical days vacant per turn run 30-45 including make-ready
  [S~: RealPage / Yardi Matrix days vacant], which with ~12-month leases
  gives an implied elasticity of renter demand per block (as office's ε was
  derived in `tenantMarket.ts`) of roughly 1 + 12 / (months dark) ≈ 10-15.
  At ε ≈ 12, a block 10% over market gets about 30% of the signings it would
  get at market (e^(−1.2)). That is fewer, not none. This is an output to
  check, not a target to tune to.

## The plan, as PRs (each small, each measured)

**0. Measurement first (tools only).** Extend `tools/flats-ask.mjs` to log
each player block's door every month: leads, cards over and under the ask,
signed, left (by reason). Also count how often `searchCap` binds, both city
wide and at the player's doors. Pin the [S~] sources above: days vacant per
turn, renewal conversion, and the search window. Write the "before" table
(asks −10..+20% in 5-point steps, seeds 0-3, 36 months) into this file.

**1. A taste per household per listing (engine, one rulebook).** When a
household tours a block it draws a Gumbel taste for it, in rent dollars at
scale `TASTE.multifamily × the going rent`. This is random utility, which is
allowed (CLAUDE.md: agents' own taste draws). Office does the same. The scale
is derived as office's was, from days dark per turn (step 0) through
ε = 1 + N/M, so that σ = (S/(S+1))/ε with the shortlist S. It is checked
against a second fact: renewal conversion of ~50-55%. A household keeps its
taste for the block it signs (the match persists, as `Tenant.tasteU`), and
that is what it weighs at renewal (PR 4). The choice becomes: sign the option
with the highest `worth − rent + taste`. The `rel` ranking goes. Street and
player blocks are treated the same.

**1b. What the block is worth to this household: its quality and its
address (engine; added 2026-12-14 after the owner asked).** Today both count
only indirectly. The block's market rent (`useRentPsfYr`) already prices its
score: the lot's demand (`locScoreOf`) and the building (bones, condition,
newness, letter: `buildingScoreOf`). But a renter judges only ask over that
market rent. So a fine block at market is no better a deal than a tired one
at market, and every household values quality at exactly the engine's
price. The score's other effect is how often a block is toured
(`exp((sc − 55)/25)` in `heldFlatsDoor` and the street's roll weight). That
weight is unsourced and makes a high score fill faster by fiat.

Firms already have the missing piece. Each firm shops for its own quality,
and a building is worth `mkt × fit(firm's quality, building score)` to it
(`worthOf`, `tenantQualityTerms`). Flats get the same rule:

- **The address** stays in the block's market rent (lot demand, as now),
  plus what only this household knows: its earners' commutes (PR 2).
- **The building** is a fit term against the quality the household shops
  for. That quality comes from its income against the town's median, because
  richer households spend more on housing quality [S~: income elasticity of
  housing demand, ~0.5-0.8; Harvard JCHS rent-burden data by income]. A
  household earning twice the median values a new, well-kept block over a
  tired one by more than the market's average buyer does. A household at the
  median values it less, and takes the tired block if it is cheaper. That
  sorting by income is what makes class A and class C flats different
  markets.
- **The tour weight** loses its score term. A renter's search filters by
  rent band and area, as listing sites do, so a block is shortlisted in
  proportion to its listings among those in the household's rent range and
  reach. It wins on the household's own valuation once toured, not on a
  constant.

So a better building, or a better-placed one, can ask more and still lease.
It leases to the households who value it, which is the reason a player
upgrades a block.

**2. Where the block is, for this household (engine).** Each earner's commute
from the block to its employer's position (`placeCost`'s distance and hour
cost, the same function firms use) enters the household's worth of the
block. The island-wide `commuteSaving` stays for the island-or-mainland
choice. Unit size is a fit term: a household's persons against the block's
flat size, from the register's own household size. Nothing new is invented
here; the inputs are in the data.

**3. A search with a deadline, and a reservation rule instead of the cap
(engine).** A household starts looking `NOTICE_M` before its lease ends (or
when it decides to move: a new job, a new household, a doubled-up household
ready for its own place). It stays a seeker month by month (`since`, as firm
seekers have) until it signs or its deadline passes. Each month it tours a
shortlist and signs the best option if that beats its reservation: the value
it expects from one more month of looking, less the month's cost (time, and
rent on the old place past its notice). It reads that expectation from what
it has toured so far. With no months left, it signs the best it has seen or
falls back (renew month to month if it was sitting; across the water or
doubled up if not). **`searchCap` is deleted**, and so is the card cut
`alt = min(budget, mktUnit * searchCap)`. Finding C's fault (walk-ups
charging 1.5x) is handled by the competition itself: a renter facing a dear
walk-up and a fair block next door, with time left, keeps looking.

**4. Renewal against the street (engine).** At a lease end the sitting
household weighs its own flat at the renewal offer (its taste from signing,
no move cost) against the expected best of a shortlist of island listings
(less `MOVE_LOG`) and against the mainland. This uses the same logit-in-
expectation as `stayOdds` for firms, so it draws nothing. The
`R.u() < RESID_MOVE` coin is replaced: life-event moves (a new job across
town, a birth) come from the register's own events (job changes, kids,
unions and splits are already there). The 0.23 share is kept only as a check
on the output.

**5. Landlords answer with packages, not just faces (engine + UI).** A
block's landlord may offer weeks free on a new lease, moving the package
before the face, as `compsPackage` does for commercial. The household weighs
the effective rent. The player's flats card offers the same lever. This is
what a real lease-up does.

**6. The flats card shows the search (UI).** This month's tours, how the
leads valued the block against the alternatives they saw, the asks at which
they walked, and the expected days dark at the current ask. Today's card
shows "would pay your ask"; the new card shows "would pay, and here is what
beat you".

**7. Check the whole town (measurement, no code).** Ten seeds, 15 years with
no player: flats vacancy, the rent index against pay, renewal conversion,
days dark per turn. Then the player's ask sweep again. Also run
`pnpm conserve`, `test/invariants.mjs`, `pnpm mechanism --check` (the count
must fall: the `searchCap` cap and the `RESID_MOVE` coin go), and
`pnpm baseline:check`, with every moved number explained.

## What should come out (outputs to check, not targets)

- At the mark, a block leases at the market's pace for its place and flat:
  fast in a tight market, slower in a soft one. Two blocks at the same ask
  differ.
- At +5-10% over the mark, it still signs, more slowly, to the renters who
  value it most. Sitting tenants mostly renew. Occupancy settles lower, and
  the rent-times-occupancy trade is a real choice for the player.
- At +30-50%, it fills only very slowly, and the cards show why.
- No line in the renter's code where a price over some number means "never".

## Risks

- **Speed.** Per-household tastes and commutes add work to the seekers loop,
  which already runs every month. Draw the taste only for blocks toured, and
  reuse `placeCost`'s cached positions. Measure with `tools/start-probe.mjs`
  and a 10-year run before and after PR 1.
- **The Rust port** (`RUST_PORT_PLAN.md`) is porting `households.ts`. These
  PRs change the kernel it is matching, so land them as one sequence and tell
  the port's session.
- **Rents may move.** Finding C showed the rent index is sensitive to how
  renters bid. Expect `baseline:check` to move the flats rows. Keep the
  mechanism, and explain each move in the commit (CLAUDE.md "When a fix makes
  a headline number worse").
