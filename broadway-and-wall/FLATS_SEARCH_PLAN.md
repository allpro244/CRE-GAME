# How renters find a flat: investigation and plan (2026-12-14)

Owner, 2026-12-14: *"The entirety of how apartment tenants find and lease
space needs a revamp. If you increase your street price by 5-10% everyone
leaves. If you keep at street price then it gets 100% leased instantly. Look
how the other asset classes work for tenants finding space … No dice, no
floors, no caps. Tenants looking to move should be smart and work like they do
in the real world."*

Approved by the owner 2026-12-14 ("go ahead and execute"). **The final order
at the end of this file is the plan of record**: where an earlier section
disagrees with it (the reservation "from what it has toured so far", the
old PR numbering), the final order and the review that produced it win.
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

## Review: pitfalls, and the changes they force (2026-12-14)

The owner asked what could go wrong. Each pitfall below comes with the change
it makes to the plan. The revised order is at the end.

**P1. Counting the same thing twice.** A block's market rent
(`useRentPsfYr`) is already a hedonic price: it charges for the address and
the building. If a household's worth then adds a quality term and a commute
term on top, a good block is paid for twice and every rent shifts. *Change:*
each household's terms are measured against the town's average household.
The quality fit is 1 for a household whose quality target equals the block's
score in the average. The commute is the earners' commute from this block
minus their mean commute over the listings. A block's average renter then
values it at its market rent, as now, and only the spread between households
is new.

**P2. Borrowing commercial's quality curve.** `tenantQualityTerms` (bands.ts)
uses −10% / +3% at a 30-point gap, with no source. Copying it into flats
copies an unsourced shape. *Change:* flats get their own fit, derived from
the income elasticity of housing spending (step 0 pins it). The shape is
tagged as derived or [K].

**P3. The renter's reservation, learned from a few tours, is noisy and needs
memory.** "What it has seen so far" means storing each seeker's tours across
months. *Change:* use the closed form that `stayOdds` already uses for firms.
With Gumbel tastes, the value of the best of a shortlist is a logsum,
σ·ln Σ exp(v/σ) plus a constant. It is computed over the listings that are
public this month, so it draws nothing and stores nothing. A renter
compares the flat in front of it with that number, less a month of
searching, and its months to deadline set how many more looks it has.

**P4. Redrawing a taste is a dice roll in disguise.** A seeker who tours the
same block in two months would draw two different tastes for it. *Change:*
derive the taste from the household's id and the block's lot code (a
stable hash put through the Gumbel inverse). It is the same every month and
needs no column, and it reads the same in the Rust port. Only the signed
block's taste is kept (as `tasteU` is for firms), and it is kept for the
match-persists rule at renewal.

**P5. One record stands for many households.** The register is weighted
(`wt`, `wIsland`), so one taste stands for all the households a record
carries, and a small block's leads are lumpier than real ones. *Change:*
give each whole household a record draws its own index in the hash
(id × household k × block). That costs nothing extra, because the loop
already walks the households one at a time (`for h = n …`).

**P6. The landlords' side was left out.** `priceFlats` reads guest cards with
a runner-up rule (`settleDoors`) that assumed every renter ranks flats the
same way. With tastes, the cards mean something else, and the 2026-12-12
finding (walk-ups charging 1.5x on a few rich cards) can come back. *Change,
a new PR:* street landlords price as office landlords do: the trade of rent
against months dark, on their own block's demand curve (which the logit now
gives them in closed form, `askElasticity`). The cards become evidence for
that curve, not the price. One rulebook, both sides.

**P7. Removing the moving coin can collapse turnover.** About half of renter
moves are "for family or other reasons" (`RESID_MOVE`). The register makes
some of them itself (new jobs, children, unions, splits), but "wanted a better
or cheaper place" is a taste that changes. *Change:* a household's match with
its flat drifts each year: its kept taste follows a slow random walk sized
to the share of moves the register does not explain (a taste draw, which is
allowed). Turnover near 45% a year is checked as an output, not set.

**P8. The mainland is one aggregate.** Island blocks get tastes and commutes;
the mainland stays one rent and one move cost. A household's last option is
then smoother on the island than off it. Accepted for now. Say so in the code,
and watch the island-to-mainland flows in the before/after.

**P9. Some fast filling is real.** In a market 3% vacant, a well-priced flat
leases in two to four weeks. The fix should make a block's pace depend on the
block and on the market, not make leasing slow. Judge it by the spread across
blocks and by the ask sweep, not by "it fills more slowly now".

**P10. Concessions move money.** Free weeks on a lease are a ledger change:
books, rent rolls and appraisals. That PR needs `pnpm conserve` and
`pnpm money-audit`, not just the households checks.

**P11. Speed.** Seekers stay in the pool for several months, so there are
more of them each month, and each prices a shortlist with commutes. *Change:*
compute each block's commute from each employer district once a month, not
per household. Gate PR 1 on a 10-year timing run: no more than +10% to a
month's cost, or it is reworked before it lands.

**P12. The Rust port has already ported this code.** `engine-rs/src/month/
households.rs` (2,900 lines) runs `tickHouseholdRegister` and matches the
TypeScript value for value. It includes `search_cap` and the rel ranking this
plan removes. Every PR here changes the reference the port is matched
against. *Changes:*
- Each engine PR ports its own change into `households.rs` in the same PR and
  re-runs the households replays (`tickHouseholdRegister`) on the port's
  seeds. A TypeScript-only PR would leave the port's replays failing for
  someone else to debug.
- New register state (the kept taste, a seeker's deadline) goes through
  `types.ts` so the generated Rust types follow (CI checks they agree).
- Message the port's session before PR 1. It should not be mid-change in
  `households.rs`, and the order of draws in the seekers loop changes.
- Fix the port's finding first, in its own small PR in both languages: the
  dangling `else` in `mainRoomFor`. It decides whether a mainland home is
  free, which is the renter's fallback in this plan.

### Premium, middle and value renters (owner, 2026-12-14)

The owner asked whether there will be a pool of renters who pay a real
premium for the best buildings and addresses, others who hunt for the lowest
cost, and a middle ground. There will, as an output of who the households
are. There will be no three fixed tiers: a tier table would be a game-design
choice wearing an economic label (CLAUDE.md fake four). Three things in the
plan make the spread, and the third was missing until now.

1. **What each household wants (quality).** A household's quality target
   rises with its income against the town's median (P2). The register's
   incomes are already a real spread (log-normal wages by industry, two
   earners, pensions), so the targets are spread too.
2. **What each household can pay (the landlord's screen).** `SCREEN` already
   stops a household signing for more than half its income (sourced: income
   tests of 2.5-3x rent, plus guarantors and vouchers). That bounds the value
   end from above.
3. **How much a dollar matters to each household (new).** As written, every
   household's taste is scaled by the going rent, so a household earning
   $250k and one earning $45k feel a $200 difference the same way. That is
   wrong, and it would flatten the premium pool. *Change:* the taste scale,
   in dollars, rises with the household's income. This is the logit with
   income in the price term, the standard form in housing-choice models
   (Bayer, Ferreira & McMillan 2007) [S~]. A rich household trades $200 a
   month for a better building or a shorter walk without a second thought;
   a household near its screen does not. The same income term applies to
   the address: higher earners pay more for a lot's amenities (its demand
   score), as measured in urban sorting studies (Couture, Gaubert, Handbury
   & Hurst 2019) [S~]. That is the "best location" premium, kept against
   the town average (P1) so the block's market rent is not counted twice.

What the player should see: the best block in the best location, priced 15%
over its market rent, still leases, to the top of the income range, and does
it slowly when few such households are moving. A tired block at a discount
fills with value renters. Most blocks sit in a broad middle. An upgrade pays
only if enough households who value it are looking.

How it is checked (step 0's before, step 7's after): rent paid and building
score by renter income quintile; the share of each block's leads from each
quintile; and the ask sweep run separately on the top-score and bottom-score
blocks. The quintile rows are outputs, read, never tuned toward a target.

### Real tenants with real leases: who is looking, and why (owner, 2026-12-14)

The owner asked whether renters are bound to their leases as office and
retail tenants are, while newcomers to the city are free to look at once.

**Today (read from `households.ts`):**

- **Island renters are individual households with a real lease.** Each has
  its rent and a lease end (`leaseEnd`, signed for `LEASE_M` = 12 months).
  A choice to move (renew or not, buy a home, move "for other reasons") is
  only made when the lease ends, as with office firms. In large cities a
  record can stand for two households (`wIsland` = 2).
- **Some leases end early, mostly for real causes:** an eviction after months
  of arrears, a death, a couple moving in together, the owner emptying or
  rebuilding the block. Two are coin flips: leaving town for elsewhere
  (`MOVE_RENT_M`, sourced from Census interstate moves) and a jobless
  household giving up on the town (`LEAVE_JOBLESS_M`). Either way the
  landlord collects nothing for the broken lease.
- **The households touring island flats are not on their own clocks.** The
  renters across the water are weighted samples. One record can stand for
  dozens of households (`wRegion`). Each looks at the island once a year, at
  a month set by its id, not when its own lease ends. Newcomers arriving for
  a job join that pool and wait for their slot, instead of looking on
  arrival.

**The change (folded into step 3, seekers with deadlines):**

1. **Every renter who looks has a reason and a clock.**
   - A sitting tenant, island or mainland, looks from `NOTICE_M` before its
     lease ends, until it signs. A mainland record already renews on an
     anniversary (`(month + id) % 12`); its island search uses the same
     anniversary, per household it stands for.
   - A household arriving in town for a job, a newly formed household, or a
     doubled-up household ready for its own place looks from that month,
     with no lease to wait out. Its deadline is its patience: what staying
     doubled up or in temporary housing costs it, set against the deposit it
     holds.
   - A household that wants to move mid-lease, for a job across town or a
     new child, either waits for its lease end or breaks the lease and pays
     for it (below). Whichever is cheaper for it decides.
2. **Breaking a lease costs what it costs in life.** A tenant who leaves
   early owes the rent until the flat is re-let, or a fixed early-
   termination fee, commonly two months' rent [S~: state law requires
   landlords to mitigate, i.e. re-let; typical termination clauses]. Both
   are paid to the landlord and booked, which matters to the player.
   Leaving town, eviction and death keep their own rules: an estate or an
   evicted household owes what it owes, collected as the register already
   collects arrears.
3. **The two coin flips go where the model can decide.** A jobless
   household leaves when its savings and benefits no longer cover the
   rent and the move, from its own money in the register (`bufM`, UI
   months), not at fixed odds. Leaving town for elsewhere stays an outside
   draw: the nation's moves are the boundary of the model (CLAUDE.md,
   randomness only at the boundary), sized from the Census and already
   tagged so.
4. **The mainland stays sampled.** Making every mainland household an
   individual record would multiply the register's size and cost. A weighted
   record looking once for each household it stands for, each on its own
   anniversary month, gives the island the same flow of real lease-ending
   leads. Each lead is a whole household with its own income, earners,
   employer and size. Kept as a stated simplification.

How it is checked: the share of island move-outs by reason (lease end,
break, eviction, left town, other), leads a month against lease expiries
across the water, and the months newcomers spend looking.

### The cost and hassle of moving (owner, 2026-12-14)

The owner asked whether moving costs make some renters stay put.

**Today:** yes, as one number for everyone. `MOVE_LOG` is about a month and
a half of rent: movers at ~$1,250-2,000, application fees, a deposit tied
up, days off work (sourced as [S~] in the code). A sitting tenant stays
unless the alternative beats its flat by more than that. A household across
the water comes to the island only if the flat beats the mainland by more
than that. In the plan's renewal step the same cost sits against every
street option. So stickiness exists. But a single person in a studio, a
family of five with children in school, and a retired couple of twenty
years all feel exactly the same hassle.

**The change (with step 4, renewal against the street):** the move cost
becomes each household's own, from what the register already knows about it.
Every part is a real cost, not a stickiness dial.

- **Money:** movers and supplies scale with the household's size (persons:
  adults and children in the register) [S~: AMSA local-move costs by home
  size]. Application fees and the new deposit stay the same for all.
- **Time:** days spent searching, packing and moving, valued at half the
  earners' wage (USDOT value of travel time, already used for commutes in
  `tenantMarket.ts` `COMMUTE_VOT`). A higher earner's hassle costs more
  dollars, but it is a smaller share of its rent budget.
- **Children in school:** a move that changes schools mid-year costs the
  family more. A household with school-age children (`kids`, `kOld`, `kYoung`) carries that
  cost outside the summer months, so family moves bunch in the summer, as
  they do in life [S~: Census CPS, moves by month].
- **Roots:** what a household has built where it lives (neighbours, routine,
  a short walk to work) grows with its years in the flat. This needs one new
  column, the month it moved in. The size is derived from the record:
  renters' chance of moving falls with tenure and age [S~: Census CPS /
  AHS mobility by duration of residence]. It is checked, not tuned, against
  turnover near 45% a year and retention near 50-55%.

**What this does in play:**
- A long-standing family renews through a raise that would send a young
  single renter to the block across the street.
- The landlord's renewal pricing (`renew`, priced against the cost of
  turnover) faces a roll of tenants with different stickiness. Pushing
  renewals hard keeps the sticky ones and loses the mobile ones, so a
  block's churn depends on who lives there.
- A new household from out of town or a doubled-up one has no move cost
  against the flats it tours, only the search itself. Newcomers are the
  most price-sensitive leads at any door.

## Progress

### Step 0: the "before" (2026-12-14, `origin/main` 4ad9eee)

**The ask sweep** (`CITY_SEEDS=1 SEED=s MONTHS=36 N=7 MAXK=20
PCTS=-10,-5,0,5,10,15,20 DOOR=1 node tools/flats-ask.mjs`; blocks under 20k
sf of flats bought at the opening; occupancy at months 12 / 24 / 36):

| ask | seed 0 | seed 1 |
|---|---|---|
| −10% | 100 / 100 / 100 | 100 / 100 / 100 |
| −5% | 100 / 90 / 100 | 100 / 100 / 90 |
| 0% | 100 / 100 / 100 | 100 / 100 / 100 |
| +5% | 100 / 100 / 100 | 87 / 100 / 100 |
| +10% | 83 / 67 / 33 | 62 / 37 / 25 |
| +15% | 62 / 38 / 23 | 40 / 30 / 10 |
| +20% | 64 / 55 / 45 | 100 / 75 / 50 |

The door log shows the wall directly. Seed 0's +15% block (17k sf) had
16-33 households tour it every month for three years, and not one would pay
the ask. The +20% block had 40-91 a month, and none either. Every move-in at
+10% and over was a renewal.

**The town with no player** (`CITY_SEEDS=1 SEED=s YEARS=8 node
tools/flats-search.mjs`; mean of years 4-8):

| | seed 0 | seed 1 |
|---|---|---|
| flats vacancy | 2.8% | 2.9% |
| lease ends that moved (1 − renewal conversion) | 23.8% | 24.1% |
| move-ins a year over island households (turnover) | 32.2% | 32.8% |
| move-outs that were the `RESID_MOVE` coin ("other") | 85% | 84% |
| rent index, year 8 over year 0 / pay index | 1.085 / 1.504 | 1.199 / 1.456 |

Real renters renew about 50-55% of the time and turn over about 45% a year,
so here sitting tenants stay too often. Nearly all the moves that do happen
come from the coin, not from any choice.

**Who lives where** (island renters at year 8, by income fifth):

| fifth | seed 0 income | rent/mo | rent/income | building score | seed 1 income | rent/mo | rent/income |
|---|---|---|---|---|---|---|---|
| 1 | $17.9k | $1,144 | 77% | 54.9 | $50.4k | $2,972 | 71% |
| 2 | $36.9k | $1,208 | 39% | 55.4 | $97.1k | $3,201 | 40% |
| 3 | $51.3k | $1,307 | 31% | 59.0 | $133.1k | $3,599 | 33% |
| 4 | $77.7k | $1,337 | 21% | 59.7 | $190.4k | $3,728 | 24% |
| 5 | $177.8k | $1,338 | 9% | 60.3 | $382.8k | $3,783 | 12% |

Rent barely rises with income. From the bottom fifth to the top, income
rises 10x on seed 0 and 8x on seed 1, while rent rises 17% and 27%. Every
fifth lives in the same buildings (scores within 5 points, spread ±11).
There is no premium pool and no value pool, only one pool. The bottom fifth
at 71-77% of income is renters whose pay fell after they signed (sitting
tenants are not screened again).

### Step 1: `mainRoomFor` fixed (TypeScript and Rust)

The count of mainland homes held is now the mainland renters as they stand.
The Rust replays agree (`node test/rs-step.mjs --typed <dir> --months 6
--seeds 550991 --fuzz 3 --steps tickHouseholdRegister`: 28 of 28). In the
town, years 1-3 run 1-2 points emptier while the mainland reads its true
room (seed 0: 6.6 / 6.3 / 4.3% against 5.0 / 3.9 / 5.0%). After that the
town is where it was (years 4-8: 2.8% and 2.9% vacant; rent index at year 8:
1.106 and 1.242, against 1.085 and 1.199).

### Step 2: the renter's choice (TypeScript and Rust, 2026-12-14)

**What landed** (`households.ts` seekers loop; `streetRolls.ts` tour weight
and `priceFlats`; mirrored in `engine-rs/src/month/households.rs` and
`flats.rs`):
- `searchCap` and the card cut `alt = min(budget, mktUnit * searchCap)` are
  gone.
- Each household values each block for itself (`flatValue`): its pull to the
  island (the mainland's rent and `islandPull`, less the move), scaled by the
  block's market rent over the typical flat's. A household that spends more
  on its home than the average renter (income^0.5 against the town's mean,
  `HOUSING_INC_ELAST` [S~]) values a dear building or address more, and minds
  a dollar of rent less. That gives the premium, middle and value pools as
  an output of income. Building and address enter through the block's own
  market rent per foot, which the market already prices from the building
  score and the lot.
- A taste per household per block, `gumbel(hash01(id:household:block))`, at
  the scale derived as office's (`MF_TASTE = (S/(S+1))/ε`, ε = 13 from a
  month on market) times the household's income term. Nothing is drawn.
- A household gets `NOTICE_M` looks, each a fresh shortlist. It signs the
  best flat it can have (room, and the landlord's `SCREEN`) when that beats
  its reservation: the logsum value of the looks it has left (`EULER`, no
  constant). It has no search-cost term: the month's cost had no source.
- A block's draw on movers loses its building-score term; the score now
  works through each household's valuation.
- The landlords' pricing (P6, pulled forward from step 5): see below.

**Not yet** (kept for steps 2b/4): each earner's commute from the block, the
flat's size against the household, and a block's own months dark as
evidence for its landlord (see below).

**The ask sweep** (as step 0; occupancy at months 12 / 24 / 36):

| ask | seed 0 before | seed 0 now | seed 1 before | seed 1 now |
|---|---|---|---|---|
| −10% | 100 / 100 / 100 | 91 / 100 / 100 | 100 / 100 / 100 | 100 / 100 / 100 |
| 0% | 100 / 100 / 100 | 100 / 100 / 100 | 100 / 100 / 100 | 100 / 78 / 100 |
| +5% | 100 / 100 / 100 | 100 / 100 / 100 | 87 / 100 / 100 | 100 / 100 / 100 |
| +10% | 83 / 67 / 33 | 83 / 83 / 83 | 62 / 37 / 25 | 100 / 100 / 100 |
| +15% | 62 / 38 / 23 | 100 / 92 / 100 | 40 / 30 / 10 | 100 / 100 / 75 |
| +20% | 64 / 55 / 45 | 91 / 64 / 100 | 100 / 75 / 50 | 100 / 86 / 71 |

The wall is gone. At +15 and +20% the households who tour now include some
who sign (seed 1, month 36, +20%: 84 toured, none signed that month; it
stood 71% let). The town at the market is no longer let at once: it ran
2.4-11% empty.

**Who lives where** (year 8, island renters by income fifth):

| fifth | seed 0 rent/mo | building score | seed 1 rent/mo | building score |
|---|---|---|---|---|
| 1 | $1,543 (was $1,144) | 53.4 (54.9) | $3,357 (was $2,972) | 48.0 |
| 3 | $1,807 (was $1,307) | 56.5 (59.0) | $4,132 (was $3,599) | 51.6 |
| 5 | $2,140 (was $1,338) | 63.2 (60.3) | $5,131 (was $3,783) | 56.5 |

Rent now rises with income: the top fifth pays 39% (seed 0) and 53% (seed 1)
more than the bottom, against 17% and 27% before. Households now sort by
building, 10 points apart from bottom to top (it was 5 points). The bottom
fifth's 76-84% of income is sitting tenants whose pay fell after they
signed. They are not screened again, and step 3's own-money decision is
where that belongs.

**The town** (years 4-8): vacancy 5.3% and 5.7% (was 2.8% and 3.0%); lease
ends that moved 25.0% and 25.4% (was 23.8% and 24.1%); turnover 32.7% and
34.2% (was 32.2% and 32.8%). The month's cost was no higher (1.2-1.4 s
against 1.8-1.9 s on a busier machine). Renewal and turnover hardly moved,
because steps 3-4 make those decisions.

**The landlords' pricing, and the cycle still open.** With households
valuing blocks for themselves, the old rule (jump to the ask that would
have earned most on last month's cards) swung the index 10% either side of
the mainland's rents on a two-year cycle. Read off each block's own cards,
the months to let ran long and asks fell 14% in three years at 3% vacancy.
`priceFlats` now uses the office rule (`darkCostStep`): the town's clock (a
flat's whole time empty, from last month's empty flats over the last six
months' lettings, the make-ready month included) read at the block's own
ask (ε), stepping ln((Mbest + R)/M)/ε toward the best time on the market.
Two faults were found and fixed on the way:
- A block's months dark counted from the month it first had a flat empty.
  A big block nearly always has one, so the count ran for years and every
  big block cut each month: the index fell to 0.12 in four years at 3%
  vacancy (seed 1).
- The clock read as time on the market alone fell to days in a tight town,
  and every landlord raised a fifth in a month together.

Even so, the index still cycles. A month moves it 5% at most, but it runs
from 0.9x to 2.0x its start (seed 0, eight years: 1.50, 1.58, 1.40, 2.03,
1.19 at years 4-8, with pay at 1.20-1.57) on a cycle of about 28 months,
with vacancy 2-11%. The window of lettings (1, 2 or 6 months) makes no
difference, and neither does the old card rule, which cycled as much. The
cause is a lag. Each landlord's ask is relative to the town's, so when
every landlord raises in a tight town the town's level climbs, and renters
answer a dear town only at their lease ends, so vacancy shows a rise up to
a year late. Before this step the town was smooth only because `searchCap`
held every renter to 8% over the going rent: a rail.

The fix is the renters' side, in the order already planned:
- **Step 3:** seekers who give notice and stay in the pool. Landlords then
  see the flats coming free two months ahead, rather than an average.
- **Step 4:** renewals weighed against the street. A dear block loses its
  sitting tenants to cheaper blocks on the island at every lease end, not
  only to the mainland.
- **Then** each block's own months dark comes back as evidence (built
  2026-12-31: "Each building's own lettings", at the end of this page).

Step 7's whole-town check reads the cycle's amplitude after each of these
steps.

**Checks:** Rust replays 28 of 28 (seed 550991, 6 months, fuzz 3) and 45 of
45 (seed 7919, 14 months, fuzz 2); tsc; `mechanism --check` (coins 10,
draws 139, unsourced 196, ledger 4: no count rose); rng discipline;
rng-audit; engine-rs pkg; playable rebuilt.

### Step 3a: renters answer at notice (TypeScript and Rust, 2026-12-14)

A sitting island renter now answers its renewal `NOTICE_M` (two months)
before its lease ends, as real renters do. It either signs at the offer or
gives notice. The register's new column `renew` holds the answer: the rent
it signed (> 0), −1 for notice given, or 0 for no answer yet. The choice
is the same one as before (buy, the mainland at the offer, another reason
to move), only taken earlier. The renewal it signs starts when the lease
ends, and a household that gave notice goes then.

Landlords now list the flats actually on notice. Before this, a block's
"coming free" was the town's average share of lease ends that moved
(`leaseMoveRate`, a six-month mean of last year's), so a dear town's
move-outs reached its landlords only once the flats were empty.

**The rent cycle, before → after** (rent index over its start, years 4-8;
pay index in brackets):

| | before (step 2) | after |
|---|---|---|
| seed 0 | 1.50, 1.58, 1.40, 2.03, 1.19 | 1.29, 1.30, 1.54, 1.43, 1.80 (pay 1.16-1.59) |
| seed 1 | 1.55, 1.37, 1.43, 1.80, 1.08 | 1.27, 1.34, 1.40, 1.36, 1.27 (pay 1.29-1.41) |

Month by month on seed 0, the index after the opening stays within about
10% of the mainland's rents. Before, the swing was 0.76-2.03. Seed 1 now
tracks pay. One opening swing remains on seed 0 (1.31 at month 16, 0.90
at month 33), while the town is still settling from its opening
vacancy. Vacancy runs 3.7-5.5% (seed 0) and 4.6-6.0% (seed 1) in years
4-8. Income sorting holds: the top fifth lives in buildings scoring 64.1
against 52.3 for the bottom fifth (seed 0).

**The ask sweep** (as step 0; occupancy at months 12 / 24 / 36):

| ask | seed 0 | seed 1 |
|---|---|---|
| −10% | 100 / 100 / 100 | 92 / 100 / 92 |
| 0% | 100 / 100 / 100 | 100 / 78 / 89 |
| +5% | 100 / 100 / 100 | 100 / 75 / 75 |
| +10% | 100 / 100 / 100 | 100 / 100 / 100 |
| +15% | 100 / 100 / 100 | 100 / 75 / 100 |
| +20% | 100 / 45 / 45 | 86 / 57 / 29 |

These are small blocks (5-17 flats), so one household is 6-20 points. Up to
+15%, a block keeps its premium renters. At +20% it loses half or more.

**Checks:** Rust replays 28/28 (seed 550991) and 45/45 (seed 7919, 14
months); mechanism counts unchanged; rng discipline; rng-audit; engine-rs
pkg; playable; conserve.

### Step 3b: households with no lease to wait out look at once (2026-12-14)

A household that came to the region last month looks at the island's flats
in its first month (`r.fresh`). It used to wait for its first anniversary
across the water, up to a year. A doubled-up household ready for its own
place looks every month until it has one; before, a twelfth of them looked
each month. At this step renters bound by a lease took both shortlists in
the month they moved. The dated searches below replace that shortcut.

Years 4-8, rent index (pay index in brackets):
- seed 0: 1.42, 1.26, 1.53, 1.55, 1.48 (1.26-1.63), vacancy 3.3-6.0%;
- seed 1: 1.23, 1.45, 1.52, 1.44, 1.17 (1.30-1.46), vacancy 4.1-7.7%.

Seed 0 now tracks pay. Seed 1 still dips in year 8. Income sorting holds
(building score 52.7 → 64.1 bottom to top fifth, seed 0). Rust replays
28/28 and 45/45.

### Searching the month before a move

With two months' notice, a renter who declines renewal has one full month
to look before the month the lease ends. The mainland's staggered lease
cohorts use the same timetable. In that first month the renter can see
empty flats, including those being made ready. Someone else's notice of a
later departure cannot put a flat on that list. Anyone else can still
rent a flat the household saw.

The register remembers one shortlist per represented household, under its
stable id, tenure and taste slot. Block indices refer to the register's
append-only list. Moving day checks today's openings, rent, income, commute
and mainland alternative. A lead that still beats the value of one more
search can win. Otherwise the renter searches today's listings once. A
tower opening today can enter only that last search. A month with no
listings also clears the old leads.

New arrivals and households ready to leave a shared home search immediately.
They have no earlier tour to draw on. The first month on an older save
works the same way. The pre-game settlement keeps its original searches.
Housing construction across the water, migration, tastes, the income screen
and the number of flats a building can let are unchanged.

**Replay against 2127a1890.** Twelve towns, city seeds 1000 through 1011,
game seed 777 plus 103 times the town's zero-based index. For each town,
replay from two ticks before its largest month of new rental floor area
in months 13–169. The first tick gives renters time to look. Compare
the same buildings through their first year. In separate runs, add about
10% of the rental stock on available lots at month 13 or 121. The figures
are the occupied share of the new rentable area, old rule → dated searches.

| Openings | Buildings | Rentable sq ft | Month 1 | Month 3 | Month 6 | Month 12 |
|---|---:|---:|---:|---:|---:|---:|
| Largest construction months, 12 towns | 17 | 736,325 | 25.6% → 16.1% | 59.9% → 62.3% | 85.7% → 84.6% | 96.6% → 97.4% |
| Extra supply at month 13, 12 towns | 210 | 6,261,923 | 7.6% → 5.4% | 23.0% → 22.9% | 41.3% → 42.9% | 65.5% → 67.2% |
| Extra supply at month 121, six towns with land for the wave | 52 | 1,262,014 | 11.7% → 8.2% | 33.2% → 33.5% | 59.7% → 64.1% | 86.5% → 91.5% |

The first month slows down. The gap closes by the third month. The mature
towns actually lease **more** of the new space by month 12. In those towns
(1000, 1001, 1004, 1005, 1008, 1009), compare each replay to the same town
under the same rule without the extra buildings. After a year, occupied
space across the whole city is up about 750,000 sq ft under dated searches,
against about 615,000 before. Both are well short of what the new buildings
leased. Average city vacancy is still 3.0 percentage points higher and real
rent 7.0% lower with the wave under dated searches.

The building and the whole market answer different questions. In those six
towns the new buildings leased 1.15 million sq ft. The net gain in occupied
space was 0.75 million. For the wave that opened in month 13 in the younger
towns, a year of leasing filled 4.21 million of the 6.26 million sq ft added,
while the net gain across the cities was only 1.18 million sq ft.

Track household ids, since a move between two island buildings counts as
both a move out and a move in. A year after delivery, 55% of renters in the
new buildings in the younger towns and 48% in the mature towns were already
island renters the month before delivery. Relative to the controls, the
islands in the mature towns housed 842 more
renters, counting each household by its weight. Of these, 372 came from
the difference in how many of the original renters remained and 470 from
the difference in renters outside that group. Mean mainland rental vacancy
was 7.9% with the wave and 6.8% without it.

These are paired starting states. Changing the timing of tours changes
later draws on the household stream. The later differences include the
towns' subsequent growth and construction decisions. The results support
an opening-month effect, with no evidence of a lasting cut in demand.

**Let the same towns build for five years.** New rental buildings fell from
207 to 196 and their rentable area from 3.79 to 3.20 million sq ft. Most
of the difference came in the last eleven months. Restricting both runs
to buildings with twelve months of follow-up gives 175 and 165 buildings,
2.76 and 2.73 million sq ft. The share occupied went from 21.2% to 15.1%
in month one, 49.9% to 50.6% in month three and 92.5% to 91.7% in month
twelve. With dated searches, buildings opening below 5% city vacancy were
77.4% occupied at three months. Those opening above 8% were 32.1% occupied.

**Asking a premium.** Buy the same eight apartment buildings in each of
towns 1000, 1002, 1006 and 1011 for cash, holding asking rents at market,
10% above or 20% above. After two years under dated searches, the shares
occupied were 93.4%, 71.0% and 58.8% respectively, against 93.8%, 74.2%
and 61.1% before. These buildings started with tenants in place.

### How a household compares rents across the water

The island preference is calibrated to the opening mix of renters. Changing
it for everyone reduced leasing in already weak cities. Using each renter's
last bill also treated an older, cheaper home as equivalent to a new one.

The mainland already takes bids for new homes and three groups of older
homes. The same household income and asks that determine which group a
renter would take now determine the change in mainland rent that it weighs
against island flats. If one group's rent falls by a fifth, that group's
comparable rent falls by a fifth. A longstanding difference in levels
between cheap and dear homes gives neither an advantage. The fallback for
missing income or price history is the regional rent index.

The first live month records the regional index and the four last observed
asks before bids clear. An older save starts its comparison at the prices
it has, since it has no opening observations. The construction cost floors
cannot tell us what those homes actually let for. The same comparison
applies when looking, answering a renewal and signing. The value of each
worker's crossing still uses the common regional index. Island choices
retain the employer's location, space needs, quality, moving costs and
personal preferences. The mainland has pooled capacity, with no address
or individual vacancy attached to a bid.

**Replaying the extra supply above.** The controls use dated searches
throughout. Reload the same pre-wave saves under the new rule to isolate
the change, including the first observation on an old save. Occupied
shares are weighted by the original new rentable area.

| Delivery | Month 1 | Month 3 | Month 6 | Month 12 |
|---|---:|---:|---:|---:|
| 210 buildings at month 13 | 5.4% → 4.9% | 22.9% → 21.0% | 42.9% → 38.7% | 67.2% → 64.3% |
| 52 buildings at month 121 | 8.2% → 8.6% | 33.5% → 34.9% | 64.1% → 64.6% | 91.5% → 88.7% |

At month 12, new buildings leased less in nine of twelve younger towns
and five of six mature towns. Mature towns still fill quickly in the first
half year. Against each run's own control without the wave, the gain in
occupied space across the city was 18.8% → 24.6% of the new area in young
towns and 59.4% → 57.8% in mature towns. Slower leasing in new buildings
can coexist with more occupied space in the city.

Starting instead at month zero lets the rest of the economy evolve under
the new comparison. The same extra supply exercise then produced 214
buildings in young towns (6.29 million sq ft) and 51 in mature towns
(1.25 million sq ft). By months 6 and 12 they filled 37.4% and 62.7%
in the younger towns and 50.7% and 77.4% in the mature ones. These are
different buildings and markets, so use the paired saves above to judge
the immediate effect.

### Step 3d: breaking a lease costs the rent to its end, at most two months (2026-12-14)

An island renter that leaves its flat before its lease ends now pays to
break it. That covers a household leaving the region (`MOVE_RENT_M`) and a
jobless household leaving town. It owes the rent to the lease's end, at
most `BREAK_FEE_M` = 2 months (the common US early-termination fee, and the
landlord's duty to re-let). It pays from its savings what it has; the rest
goes unpaid. In a block of the player's the fee is rent through the books:
cash and a `noi` line on the deed, settled with a fund or syndicate as rent
is. Measured: 24 months, 7 player blocks, 19 breaks, $35k. Conserve passes
(720 months). Rust replays 28/28 and 45/45.

A household that moves in with a partner still leaves its flat without the
fee. That merge runs where the month's books are not at hand, and it is a
small flow.

### Step 3c: the jobless roll — kept for now, and why

`LEAVE_JOBLESS_M` (jobless households leave the region at about 5% a year,
CPS) is still a roll. Replacing it with "leave when the money runs out" was
tried on paper and refused. With savings, insurance and the card as the
runway against the expected months to a job here, most low-income jobless
households would leave in their first month, far above the measured rate.
In life they double up with family, draw on SNAP and the card, and stay.
The real replacement is a choice between three things: staying, doubling up
here, and moving to where work is likelier, with each household's own
attachment to the place. That is a migration model in the labour market
core (REAL_ECONOMY_PLAN.md), not the flats, and it is recorded there as
open.

### Step 4: renewal against the street, and moving costs (2026-12-15)

At its notice a sitting island renter now weighs its own flat against what
the street shows it. Staying is worth its flat to it (`flatValue`, at the
renewal offer), its kept taste for the block (`tasteB`, the Gumbel it
signed on) and the move it saves. Looking is worth what its notice weeks
of shortlists would find, at this month's listings (`reserveOf`, one look
more than a seeker's). It gives notice when looking is worth more. Nothing
is drawn: the household's own numbers decide.

- **The move cost** (`moveLogOf`) is each household's own: movers by
  household size ($1,250 for one person, $250 a person more, to four; AMSA)
  and two working days for each earner at half its wage (US DOT, as the
  commute), over the lease's twelve months of rent. A family, or a
  well-paid household, moves less readily than a poor single renter, for
  the dollars that make it so in life.
- **The kept taste.** A household found in its flat with no kept taste (the
  opening's renters, an old save) is given the best of a shortlist of its
  tastes for that block, because that is how it chose it. Read as an
  average taste, the opening's renters valued their own flats below
  anything on the street, and four in five moved in the first year.
- **`RESID_MOVE` is cut to the family and other reasons** (0.24 × 0.45, CPS
  ASEC reasons for moving). The housing reasons (a better or cheaper
  flat) are now the choice above.
- **The renewal offer follows the street down.** It was held at 97% of the
  rent paid. With renters weighing the street, that floor kept sitting
  tenants a fifth over the asks after a fall, and on seed 0 three in four
  of the opening's renters left in the first year (75%; without it 40%).
  Renewal rents fell with new-lease rents in 2009-10 and 2020 (RealPage and
  Yardi trade-outs), so the offer is now the ask less what a turn costs.

**Not modelled** (no sourced magnitude yet): school-age children outside
summer, and roots growing with years in the flat. The kept taste is the
stickiness that stands for both.

**What came out** (no player; 8 years; checked, not set: about 45% turnover
and 50-55% renewal in life):

| | seed 0 | seed 1 |
|---|---|---|
| turnover a year, yrs 2-8 | 34-61% | 39-47% |
| lease ends that moved, yrs 2-8 | 23-57% | 32-42% |
| year 1 moved (the opening resorting) | 40% | 43% |
| vacancy | 5.5-10.2% | 5.5-8.8% |
| rent index yr 8 (pay) | 1.44 (1.56) | 1.39 (1.47) |
| building score, bottom → top fifth | 52.6 → 64.9 | 47.3 → 58.2 |

Seed 1 lands on the real figures. Seed 0 swings year to year with its rent
cycle (the index runs 0.90-1.53 over 60 months, on a two-year period, while
the mainland's rents rise steadily). That cycle is older than step 4. The
landlords' pricing makes it: every block steps toward the town's clock at
once, on a clock that lags by its six-month window. A shorter window (1 or
3 months) was tried and was worse. Step 5 is the fix: each block's own
evidence.

**Checks:** Rust replays 28/28 (seed 550991) and 45/45 (seed 7919, 14
months); mechanism counts unchanged (coins 10, unsourced 196); rng
discipline; rng-audit; conserve.

### Step 2b: each earner's own commute, and room for the household (2026-12-15)

**The commute.** An earner placed with one of the island's named firms (its
employer code is the firm's id, `Tenant.fid`) works in that firm's
building. That is the street roll or holding where it holds its largest
floor. From each block the earner's trip is the crow-flies distance there,
costed by `COMMUTE` as the crossing is: 1.3 km on the road per crow km,
there and back, 250 days, the car's running cost plus half the wage for
the time. A household weighs each block by its own trips over the average
renter household's trips. A block's market rent already prices the
typical trips (P1), so only the difference is the household's own. This
is computed once a month (`jobGeo`): each firm's mean distance from the
town's flats, and each block's average-household term. The cost is firms
× blocks, a few milliseconds.

**Room.** A household's need for space is its persons on the HHS poverty
guideline's scale (`POVERTY_1`, `POVERTY_ADD`, already in the file),
against the average renter's. A flat bigger than the typical one is worth
that much more to a family and less to someone alone.

No new constants. Rust replays 28/28 and 45/45.

**What it did** (no player, seeds 0 and 1). Income sorting holds:
building score 48.0 → 57.1 from the bottom fifth to the top on seed 1.
Turnover stays near the real figure on average (seed 1: 36-54%, mean 46%).
But the year-to-year swing grew. On seed 1, moves at lease end run 26-49%
in alternate years and the rent index 1.03-1.37 against pay that rises
steadily. Households that now differ in where they want to be follow the
street's asks more closely, so the landlords' rent cycle (step 4) shows
on both seeds. Step 5 is next for that reason.

### Step 5: the landlords' clock, and the two-year rent cycle (2026-12-15)

Month by month, the cycle on seeds 0 and 1 is the landlords'. Seed 1,
months 1-48, read with `scratchpad/clockmo.mjs`:
- the index rises 1.0 → 1.24 over 20 months, alongside the mainland's
  rents (1.0 → 1.25);
- it falls to 1.03 over the next 14 months, while the mainland stays at
  1.30.

Each landlord steps its ask toward a flat's best whole time empty (two
months) on the town's clock: empty flats over lettings a month. Three
faults were found and tested.

1. **A renewal started from the month it was seen, not the day the lease
   ended.** The opening's 24-month history leaves leases ending at month
   0, which the register never runs. They were renewed at month 1 to
   month 13, along with month 1's own. Every year after, 15% of the
   island's leases ended in one month and none in the month before.
   *Fixed:* a renewal runs from the old lease's end (`leaseEnd += 12`).
   The cycle did not change. The lump was a symptom, not the cause.
2. **The clock was read at today's ask.** It is six months of lettings
   made at the asks of their own months. A landlord that had raised read
   it as if measured at its new ask, so in a town letting quickly every
   block raised again each month on the same stale lettings. *Fixed:* its
   ask is set against the rents the clock was measured at (`comp`, the
   six months' lettings over today's market). Seed 1's index then rose
   0.86 → 1.04 over three years, against the mainland's 0.98 → 1.09,
   with no reversal.
3. **A full block marks its ask to the street's lettings.** Those
   lettings are biased low, because the blocks that cut let the most. In
   a tight town most blocks are full and the index drifts down. Two
   replacements were tried: stepping on the town clock (overshoot: 1.6x
   the mainland in 18 months) and keeping its ask (no better than now).
   *Kept as is,* recorded here.

Also tried and refused: counting flats on notice in the clock (they are
still lived in, so the clock read slow forever and asks fell 35% at 3%
vacancy), and a 1- or 3-month clock (noisier, no smaller cycle).

**What remains: churn alternates year by year.** Moves at lease end run
high and low in turn (seed 0: 23, 58, 25, 43, 55, 22, 62%; seed 1: 24,
42, 59, 33, 34, 53, 31, 44%). Over eight years turnover averages 46-50%
and vacancy 6-8%, as in life, but the swing is not. The leading
hypothesis is a loop through the lease's own 12-month lag:
- the renewal offer prices in the landlord's months waiting (`fm`, off
  its cards);
- a year of tight blocks gives stingy renewals, and many renters leave;
- the turnover leaves flats empty between tenants, so the next year's
  `fm` is long and renewals are generous;
- few then move, the blocks tighten, and the loop starts again.

Testing it is the first job of the renewal-offer work in step 6, where
the renewal becomes the landlord's posted choice.

**Ask sweep** (seed 1, month 36; occupancy by ask: −10%, 0, +5, +10, +15,
+20%): 100/80, 70, 75, 90, 75, 29%. Graded, with no wall.
`tools/flats-ask.mjs` confirms that no flats letter reached the player.

### Step 6: concessions as posted terms (2026-12-15)

A landlord posts its terms; a household takes them or walks. No letter,
counter or card exists for a flat (`tools/flats-ask.mjs` fails if one
reaches the player; none did in any run).

**What was built.**
- **Free weeks on a new lease, 0-12.** A lease carries its face rent
  (`rent`) and the months of it still free (`free`, a new register
  column). The household's first bills are let off until those months are
  used up. A household weighs the rent it will pay over the year,
  face x (1 - weeks/52) (`Block.let`). The landlord screens it on the face
  (`faceOf`), because that is what the lease says.
- **The renewal offer.** It is now priced off the face, never the
  first-year rent. A landlord can offer either:
  - the face less the cost of a turn (as before: a month to make ready
    plus its own months waiting, `fm`); or
  - the face itself (`Holding.flatsRenew: "ask"`).
- **Who decides.** The player sets both on the flats card (Posted terms:
  None / 2 / 4 / 6 / 8 / 12 weeks, or Office; renew under the ask or at
  it). Its ask is then the face, and households see face x (1 - weeks/52).
  A street landlord, and the player's own office when the flats are priced
  by the office, uses one rule (`freeWeeksFor`):
  - its ask still comes from its months dark (step 5);
  - where that ask is under the face rents already in the building, it
    keeps the face at the leases in place and gives the gap as free weeks.
  This is the face-rent defence landlords use in a soft market, because
  the appraisal, the comps and every renewal read the face (RealPage and
  Yardi concession surveys) [S~]. No vacancy line says "concede".
- **Books.** The rent let off is never billed. A block of the player's
  records it on its roll (`fr`, the month `frM`), and the operating
  statement takes it out of the flats' income (`freeRent` shows it).
  Mirrored in `operating_noi` (holding.rs), so the lender, the mark and
  the DSCR test read the same NOI. The conserve bot now posts four free
  weeks on any flats it owns, so the identity checks this path every run.
- **Lease term (12-15 months): not built.** The model has no season: who
  looks does not depend on the month of the year. A term that moves lease
  ends out of winter would change nothing, and an inert control is a fake.
  It becomes real when the register has a moving season.

**Measured.**
- Ask sweep with posted weeks (seed 1, 36 months; asks +0%, +10% x four,
  +20% x three; weeks 0, 0/4/8/12, 0/8/12):
  - +10% with none: 60-100% let;
  - +10% with 4-12 weeks: 75-100% let, holding the face;
  - +20% with none: emptied (14-57% let by month 36);
  - +20% with 8 or 12 weeks: 80-100% let, at a face of 1.02-1.24x the
    market.
  A concession buys the letting and keeps the face, as in life; a bare
  overask loses the building.
- Street landlords' posted weeks (seed 1, 48 months, `scratchpad/fwdist.mjs`):
  9-27% of blocks post them while rents fall (index 0.93 → 0.79), 2-3
  weeks on average; none once rents rise. The 12-week bound never bound,
  so it is a definition, not a rail.
- Town (seed 1, 8 years, no player): vacancy 5.5-8.4%; turnover 35-56%.
  Rent by income quintile runs $3,068 to $4,764 a month, and building
  score 47.8 to 57.4, so households still sort by income.
- Rust: households replays 28/28 (the 14-month replay across every step was
  stopped before it reported: run it before merging); conserve 720 months
  reconciled, exit 0; mechanism
  counts unchanged (coins 10, draws 139, unsourced 196, ledger 4).

**The churn swing, traced** (`scratchpad/churn.mjs`, per household, seed
1, 6 years). At each notice decision the share giving notice holds steady:
- households that stayed last time: 25-30%;
- households that moved last time: 35-46%;
- first decisions: 26-34%.

Recent movers are the likeliest to move again, the real direction
(duration dependence). The renewal-offer loop guessed in step 5 is
therefore not it. Two things alternate:
- "moved%" is lease ends that ended in a move. A household that finds
  its next island flat during its notice moves early and is never counted
  as a lease end, so the column reads search success as much as moves;
- the lettings and the rent index (0.93, 1.05, 0.94, 1.08 by year) carry
  step 5's ~3-year landlord cycle, which annual averages show as an
  alternation.

The open fault is the landlords' cycle, not the renters' choice.

### Step 6b: a renter tours what it can carry (2026-12-15)

The lease-risk session found a fault on main: every household toured by
listing weight, whatever its income. Households that could not pass a prime
block's income screen still wrote cards at its door, capped at their means,
and the block priced on them. On main (tools/mdga/flat-bands.mjs, seeds 7919
and 12007, 20 years) the prime band's rent swing fell to 0.46-0.67 of its
premium, and buyers priced prime flats for growth 0.6-1.7% a year under the
class. The owner chose to build their fix here, on this branch's search
(2026-12-15).

**What was built.** A household with a budget draws each shortlist only
from listings whose face passes the landlord's screen for it
(faceOf(b) <= SCREEN x pay / 12):
- the same set feeds the "flats ready now" fallback;
- the same set feeds the value of looking on (`reserveOf`, at renewal and
  in the search);
- one that can carry none tours nothing and writes no card.

Real renters filter a search by price before they tour. No constant was
added.

**Measured** (flat-bands, 20 years, swing of prime bands 8 and 7 at month
228, then buyers' remembered growth for prime, % a year):
- this branch before 6b:
  - seed 7919: 0.93 and 1.05; +0.2 to -0.2;
  - seed 12007: 0.99 and 1.03; +0.3 and +0.1.
- after 6b:
  - seed 7919: 0.94 and 1.04;
  - seed 12007: 0.96 and 1.04;
  - growth within ±0.4 either way.
  Prime is unchanged within noise.

**What it exposed: the opening's rents rest on failed matches.** At month
0 on seed 12007 the flats index opens at 26.5 against 22.2 before 6b
(+19%). It then falls 23% in fourteen months while vacancy rises from 9%
to 12%; before 6b it eased 6% and vacancy fell from 9% to 5%. Seed 7919
opens 6% higher. Taken apart, each of three realistic fixes raises the
opening on its own:
- the shortlist drawn from what a household can carry;
- the "flats ready now" fallback rebuilt per seeker, so flats let earlier
  in the month drop out (it was built once a month and went stale);
- the value of looking on, averaged over the affordable listings.

**Traced (2026-12-15): it is the landlords' cycle, not the opening.** The
opening lives 24 months of history (sim.ts `growOpeningHouseholds`). Seed
12007:
- before 6b the rents rose 20.9 → 23.9 by history month 16 and were
  falling (22.2) when the game began;
- with 6b they rose to 27.4 by month 20 and had just turned (26.5);
- in both, vacancy went 2.5% → 8% over the history.

In the game with 6b the cycle runs on: 26.5 → 20.0 (vacancy to 12%) →
28.8 (at 6-9% vacancy) → 26.0 → 30.6, about every two to three years,
fading slowly. Landlords raise at 8-9% vacancy. Step 5's rule trades rent
only against the months a flat stands empty per turn. It leaves out that a
raise also sends more sitting tenants away at renewal (they weigh the
renewal against the street, step 4), so in a churning market it keeps
raising until lettings dry up, then cuts hard. Revenue management weighs
both: the renewals a raise loses, and the exposure coming (flats on
notice). That is the fix, in `priceFlats`; the opening then starts in a
settled town instead of mid-swing.

The opening's rent level depended on households failing to find flats: a
fake prop (CLAUDE.md, "when a fix makes a headline number worse"). The
mechanism is kept on this branch pending the owner's call. The fix
belongs in how the opening sets its starting rents, as step 7 work
before #1249 merges.

This branch's search (each household values each flat itself, with a card
capped at its means) had already removed most of main's prime discount.
6b removes what remained: the cards from households that could never sign.

### Step 6c: landlords step by what is new on the clock (2026-12-15)

The owner approved changing `priceFlats` to fix the cycle traced under
6b (the lease-risk session was told first).

**Diagnosis.** The town's clock is the mean of up to six months of
lettings. Every landlord with a flat to let took the whole step it asked
for each month, so all of them re-priced together on lettings they had
already priced on. Scaling the step (a diagnostic, never committed) found
the cause, seed 12007, 72 months:
- whole step: a 2-3 year cycle, 26.5 → 20.0 → 28.8 → 26.2 → 30.0;
- half: worse, 20.9 → 34.6 with 14% vacancy;
- a quarter or a sixth: smooth.

The cycle is in the step, not the level.

**The fix.** The step is the share of the clock that is new: one month of
`seen` (1/seen). That is the clock's own window, with no constant. The
"renewals a raise loses" idea from the trace was not needed: once the
landlords stop double-counting, they stop raising into 8-9% vacancy.

**Measured** (eight years, rent index every six months):
- seed 12007: 23.1 → 24.4 → 23.7 → 25.4 → 27.6 → 29.1 → 30.8, vacancy
  4.6-8.7%;
- seed 7919: 26.7 → 28.0 → 27.1 → 30.4 → 34.2 → 37.8 → 37.0, vacancy
  3.4-9.4%, with a soft patch in years 6-7.

The opening now starts at 23.1 (12007) against 22.2 before 6b and 26.5
with 6b alone. Rust: households replays 28/28 and 45/45. Mechanism counts
unchanged. Conserve: 720 months reconciled.

Seed 1, eight years with no player (flats-search):
- rents follow pay (1.03 → 1.26, then 1.16; pay 1.43);
- vacancy 5.9-10.9%, in a slower, gentler swing;
- turnover 59-70% a year in years 3-6, averaging 54% (life: about
  45-55%). To watch in step 7.

### Step 7: the whole-town check (2026-12-15, after 6c)

Two towns, 15 years each, no player (the owner asked for fewer than ten).
- Seed 0:
  - rents 1.68x their opening, against pay at 2.04x;
  - vacancy 12-13% in years 1-2, then 5.3-9.3%.
- Seed 1:
  - rents 1.50x, against pay at 1.77x;
  - vacancy 4.9-10.9%, in gentle multi-year swings.

Income sorting holds in both. No collapse, and no two-year cycle.

Ask sweeps (`tools/flats-ask.mjs SCORE=top|bottom`, seed 1, 36 months,
asks −10% to +20%):
- no flats letter reached the player;
- no block emptied;
- in a tight town (5% vacant) even the +15-20% blocks held 86-100%,
  their sitting tenants renewing.

**Turnover is too high.** In most years 66-73% of renters move (seed 0),
and up to 72% in seed 1's busy stretches. Life is about 45-55%. Nearly all
of it is "moved for a flat it liked better". The per-household probe found
no tenure effect: a household that has stayed for years is no stickier
than a newcomer, where in life the hazard of moving falls steeply with
years in place. The likely fix is "roots" (the move-in month, staying
worth more with time in the flat), which the plan named in step 4 and was
never built. Waiting on the owner's call.

### Step 7b: the turnover was a bug, not missing roots (2026-12-15)

The owner said to add roots and bring turnover down. Measured first, the
excess was not a missing tenure effect:
- A per-path count of the renewal answers (seed 0, year 5) found that 40%
  of them were renewal offers of $0.
- A block whose guest cards showed no lead at its ask read a twelve-month
  wait (`fm`, at its LEASE_M rail).
- The renewal, the ask less a turn's cost over a year, then came to nothing.
- An offer of 0 is the register's "not yet answered", so a household that
  had chosen to stay was moved out at its lease end, as "moved for a flat it
  liked better".
- That was about a third of the island's moves.

The landlords' asks have read the town's clock since step 5, because a few
leads a month make a long wait out of a town that lets in days. The
renewals still read the cards: the same quantity with two answers.

Two changes, in TS and Rust:
- `fm` is now the clock's wait at the block's own ask
  (`streetRolls.ts` `clockWaitAt`), and the player's flats card reads the
  same.
- The renewal is the rent a month that pays as much as a turn does: a turn's
  months dark, then a lease at the ask, so face × L / (L + turn). The old
  form, face × (1 − turn/L), counted the dark months but not the lease the
  turn buys.

The same two towns as step 7 (procedural 0 and 1), 8 years, no player:

| | before | after |
|---|---|---|
| turnover a year, years 2-8 (seed 0) | 37-73% | 40-48% |
| turnover a year, years 2-8 (seed 1) | 39-70% | 35-48% |
| flats vacancy, years 2-8 (seed 0) | 5.8-11.6% | 3.9-5.2% |
| flats vacancy, years 2-8 (seed 1) | 5.9-10.1% | 4.2-6.7% |
| rents / pay at year 8 (seed 0) | 1.19 / 1.56 | 1.40 / 1.55 |
| rents / pay at year 8 (seed 1) | 1.16 / 1.43 | 1.29 / 1.49 |

- The swing between 21% and 67% a year is gone.
- Year 1 rents still dip 5-10% at the opening.

**Roots were not added.** The notice share by years in the flat (seed 1, 8
years, opening renters excluded) is 49% after one year, then 28, 25 and 22%,
and 19% at four or more years. The hazard already falls steeply with tenure,
through moving costs (`moveLogOf`) and each household's kept taste for the
place it chose. A separate roots term would need its own sourced
duration-dependence fact. Set against turnover, it would be a coefficient
tuned to an output.

Checks:
- Rust households replays: 28/28 and 45/45.
- Mechanism counts unchanged.

## The final order (plan of record, 2026-12-14)

Every point the owner and this file agreed on, by PR. Each engine PR also
ports its change into `engine-rs/src/month/households.rs` in the same PR and
re-runs the households replays (P12). Each one runs `pnpm conserve` when it
moves money, `pnpm mechanism --check` (the counts may only fall), and the ask
sweep from step 0. The checks in step 7 run after every engine PR, not only
at the end.

**0. Measurement and sources (tools only).**
- `tools/flats-ask.mjs` takes the asks from the environment (−10..+20%) and
  logs each player block's door every month: leads, signed, left by reason.
- `tools/flats-search.mjs`, a town probe with no player: flats vacancy, the
  rent index against pay, renewal conversion, turnover a year, move-outs by
  reason, how often `searchCap` binds, and rent paid and building score by
  renter income quintile.
- The "before" tables go into this file. The [S~] facts are pinned in the
  code's comments when the PR that uses them lands.

**1. `mainRoomFor`'s dangling `else` (TypeScript and Rust).** It decides
whether a mainland home is free, which is the renter's fallback.

**2. The renter's choice (removes the wall).**
- A taste per household per block, from a stable hash of the household's id,
  the household index within the record (P5) and the block's lot code, put
  through the Gumbel inverse (P4). Nothing is stored except the signed
  block's taste.
- Its scale is derived from days dark per turn through ε = 1 + N/M, as
  office's `TASTE` was, and it rises with the household's income (price
  matters less to a richer household: the premium / middle / value spread).
- The household's worth of a block, each term measured against the town's
  average household so the market rent is not counted twice (P1):
  - the building: a fit between the household's quality target (its income
    against the median) and the block's building score, with its own derived
    shape, not `tenantQualityTerms` (P2);
  - the address: the lot's demand score, valued more by higher earners;
  - the commute: each earner's distance from the block to its employer,
    from block-by-district costs computed once a month (P11);
  - the flat's size against the household's persons.
- The tour weight loses its `exp((sc − 55)/25)` score term: a block is drawn
  by the listings it shows (and how long it has stood, as now) and wins on
  the household's own valuation.
- The renter signs the best option on its shortlist if it beats the value of
  looking another month: the logsum over this month's public listings, less
  a month's search (P3). **`searchCap` is deleted**, with the card cut
  `alt = min(budget, mktUnit * searchCap)`. `SCREEN` (the landlord's income
  test) stays: it is a fact about the trade.
- Speed gate: no more than +10% on a month's cost over a 10-year run.

**3. Seekers with deadlines, and real reasons to look.**
- A sitting tenant, island or mainland, looks from `NOTICE_M` before its own
  lease ends; a mainland record looks on its own anniversary, once per
  household it stands for.
- A newcomer arriving for a job, a newly formed household and a doubled-up
  household ready for its own place look from that month.
- A seeker stays in the pool month by month until it signs or its deadline
  passes. Its reservation falls as the deadline nears. At the deadline it
  renews (if sitting), or goes across the water, or doubles up.
- A household that wants to move mid-lease waits or breaks the lease,
  whichever is cheaper for it. A break pays the landlord the rent until the
  flat is re-let or the termination fee, through the books (conserve).
- The jobless coin (`LEAVE_JOBLESS_M`) becomes a decision from the
  household's own money. Leaving town for elsewhere (`MOVE_RENT_M`) stays an
  outside draw at the model's boundary.

**4. Renewal against the street, and moving costs that are each
household's own.**
- At a lease end the household weighs its own flat (on its kept taste, no
  move) against the logsum of the island's listings less its move cost, and
  against the mainland (`stayOdds`' form; nothing drawn).
- The move cost: money by household size, time at half the earners' wage,
  school-age children outside the summer months, and roots growing with
  years in the flat (one new column, the month it moved in).
- The `RESID_MOVE` coin goes. Moves for a better or cheaper place come from
  a slow drift in the kept taste (P7); family moves from the register's own
  events. Turnover near 45% and retention near 50-55% are checked, not set.

**5. Street landlords price by the trade of rent against months dark** on
their own block's demand curve (P6). The guest cards become evidence for
that curve.

**6. Concessions** (weeks free in lease-up; the books, conserve and
money-audit), **then the flats card** (tours, what beat the block, the
expected days dark at the ask).

*Concessions, in detail (owner's question, 2026-12-14: who decides, and what
are the options?).* Today nobody decides: a flat lets at its ask with no
free months (leasing.ts writes `freeM: 0` for a 12-month flats lease), and
the flats' "concession level" is only the gap between the asks and what
signed. Commercial already has the trade's tools: free months, fit-out and
the annual bump, countered lease by lease, auto-lease caps, and a street
package `c`. For flats:
- **No letters, no negotiation (owner, 2026-12-14).** A household never
  sends an LOI, counters, or puts a card on the player's desk. The landlord
  posts its terms (the ask, any free weeks, the renewal offer, the lease
  length), and each household takes them or walks, as renters do. Office,
  retail and industrial keep their letters. Today no flats letter exists
  (every letter's use comes from `leasableUses`, which leaves flats out;
  measured: 36 months, 7 blocks of flats, 58 commercial letters, 0 for
  flats). `tools/flats-ask.mjs` fails if one ever reaches the player.
- **Who decides:** each landlord, building by building. The player sets
  them on the flats card (or leaves the leasing office on auto). Street and
  firm landlords use the same rule the auto office uses: one rulebook
  (PARITY_PLAN.md).
- **The options:**
  1. **Free weeks on a new lease** (0-12 weeks on a 12-month lease, in
     whole weeks; new households only).
  2. **The face rent itself.** A concession keeps the face, which is what
     the appraisal, the comps and next year's renewal read. A face cut
     lowers all three, for everyone. Free weeks lower only this lease's
     first months.
  3. **The renewal offer** to a sitting tenant: the increase on renewal
     (it already prices off the ask less the cost of a turn). This becomes
     the landlord's choice, with "match the ask" and "what a turn costs"
     shown.
  4. **The lease term** (12-15 months), which a landlord uses to move lease
     ends out of the winter, when fewer households look.
  Deposit and fee waivers are left out: they are a few hundred dollars
  against a move's cost, and they would add two ledger lines that move
  nothing measurable.
- **How renters see them:** a household values a flat by the rent over the
  months it expects to stay: face × (1 − free weeks / 52), and at renewal it
  compares the face it will then be asked. So free weeks buy a letting now
  and cost a jump at the first renewal, which is the real trade.
- **How a landlord chooses:** from its own months dark against the town's
  clock, the same evidence as the face (step 5). Free weeks are the cheaper
  tool when the face is what the appraisal and renewals read, and the
  costlier one when sitting tenants then leave at the renewal jump. The
  choice comes from those two costs; no rule says "concede when vacancy is
  over X".
- **Books:** a free week is rent not billed (the lease carries its free
  months as office leases do). Conserve and money-audit check it, and the
  effective index reads net of it, so `concIdx.multifamily` becomes measured
  rather than inferred.

**7. The whole-town check** (after every engine PR): ten seeds, 15 years, no
player; the ask sweep, run separately on the top-score and bottom-score
blocks; move-outs by reason; leads against lease expiries; newcomers'
months looking; the income-quintile rows; `pnpm conserve`,
`test/invariants.mjs`, `pnpm mechanism --check`, `pnpm baseline:check` with
every moved number explained.

### Revised order (superseded by the final order above)


0. Measurement and sources (tools only).
1. Fix `mainRoomFor` (TypeScript and Rust).
2. Tastes from the hash, quality and commute against the town average, the
   logsum reservation, and **`searchCap` deleted** (old PRs 1, 1b, 2, 3).
   This is the one that removes the wall, so it lands as one change.
3. Seekers with deadlines (old PR 3's month-by-month search).
4. Renewal against the street; taste drift replaces the moving coin (old 4).
5. Street landlords price by the rent-against-months-dark trade (P6).
6. Concessions (old 5), then the flats card (old 6).
7. The whole-town check (old 7), repeated after each engine PR, not only at
   the end.

## Each building's own lettings (built 2026-12-31)

The owner, on a game in its 56th year: apartment demand "just felt
relentlessly strong", and whatever is built "always gets eaten up right away".

**It was true late in a game, not early.** The owner's town, nobody playing,
with 10% more flats forced in over 12 months, against the same town without
them: two years on, rent was about 10% lower in year 20, 3% lower in year 35,
and no lower in year 56. In Austin, where homes to let grew 6 to 10% a year,
rents fell 6 to 8% a year
(https://www.realpage.com/analytics/austin-market-profile-october-2025/).

**Why.** Every landlord priced on the town's average time to let, and a full
building was put back to the street's rent each month, so every building's ask
stayed within 1% of what the rent formula gives its place and condition.
Nothing could tell a cheap building that it had a long queue, or a dear one
that nobody came. By year 56 the cheapest flats let for less than a home across
the water, and 55,000 households there wanted in (0.68 for each that rents on
the island). A new tower near that end took 248 leases in its first month.

**What was built** (`Lettings` in `households.rs`). A building keeps two counts
over the clock's six months: the lettings the town's clock looks for from its
own empty flats at its own ask, and those it signed. One with flats to let
prices on the town's time to let times the ratio of the two. A full one asks
the street's rent, and over or under it what the ratio says. How far a count is
news and how far luck is read off how widely the counts lie across the town
that month, so there is no constant to choose. A player's building let by its
leasing office does the same.

**Measured** (nobody playing):

| | Years | Queue across the water, for each island renter | Doubled up | Vacancy | Real rent a year | A year's rent change, SD |
|---|---|---|---|---|---|---|
| Owner's town, before | 56 | 0.68 | 22% | 5.6% | +0.85% | 2.2% |
| Owner's town, after | 56 | 0.15 | 12% | 5.2% | +1.30% | 2.3% |
| Four small towns, before | 40 | 0.13 to 0.44 | 4 to 11% | 5.5 to 5.8% | +0.2 to +0.6% | 2.6% |
| Four small towns, after | 40 | 0.08 to 0.14 | 4 to 9% | 5.2 to 5.4% | +0.5 to +1.0% | 2.9% |

10% more flats in 12 months, in year 56 of the owner's town:

| | Before | After |
|---|---|---|
| Most vacancy | 8.3% | 12.6% |
| Rent two years on, against no wave | 0% | -16% (11% under where it began) |
| Months a new tower of about 290 flats takes to be 85% let | 1 | 10 |
| Most flats such a tower lets in a month | 257 | 69 |

Worse than before: rents end higher over decades, and with them the owner's
town's land index (87 against 54 in year 56).

**Tried and left out:**
- A full building moving its last rent by the town's clock: the queue fell as
  much, but small towns' rents swung every three years (SD 3.4%).
- A full building going by its own count alone: calm, but vacancy in the owner's
  town averaged 7.4%.
- Drawing each building once on a renter's list, not once a flat: big towers did
  not fill in year 20.
- The mainland's supply curve over owned homes as well as let ones: owning fell
  further (33% to 22%) and its homes stood 12% empty. (The curve is gone, and its
  new homes are sold now: the next section.)

**Found on the way: land prices could run away in a town nearly built out.** The
line that prices land has five terms and started from the town's empty lots
alone. With four or five left it went through each exactly and priced the rest
of the town at thousands of times what had sold (land index 5 to 2,920 in a
year, seed 101), until a firm's sale worth quadrillions hung the month in
`duress_reserve`. Seen in two of the runs above, not in the same four towns on
main, but nothing in main prevented it. Every lot in the town now counts in that
starting line as three (`tick_land_comps`).

**Still open:**
- Owning fell from 62% to about 32% of the region's households in 56 years:
  fixed in the next section (62% after 25 years).

**How fast new buildings fill (measured 2027-01-01, nothing changed).** This
list used to say that a big tower fills faster than life, against RealPage's 10
to 11 signings a month. That is a mean over buildings of every size. The Census
follows new rentals by size (Survey of Market Absorption,
https://www.census.gov/data-tools/demo/soma/soma.html, completions 2014 to
2024). Share let, every building of 100 flats or more that opened in five towns
(20 of them) against the Census's:

| Months after opening | 3 | 6 | 9 | 12 |
|---|---|---|---|---|
| Game | 47% | 69% | 80% | 87% |
| Census | 48% | 69% | 83% | 91% |

The pace plans are made on (`lease_up_months_of`) was checked too. Over the 233
new buildings followed for 18 months it gave up 3.4 months' rent, and they gave
up 3.6 to 4.6 (by whether a flat pays from the month it is signed or the next).
Towers of 511 flats put into two towns (14) did about as planned.
- Short by half: four towers of 490 to 970 flats that opened in a town whose
  vacancy went from 8% to 14% in two years. No plan knew of that glut.
- Tried and left out: counting flats on notice as space a new building lets
  against. It planned too long in four towns of five, and the mean miss rose
  from 1.7 months to 2.0.

## Homes for the households a town gains (built 2026-12-31)

The owner: "building a lot of apartments" should push rents down and vacancy
up, and new flats "fill almost at once at full rent, however many get built".

**Why.** Households living with others for want of a home take each new flat, and
the town kept making more of them, because the region across the water did not
grow with it. Found by keeping a ledger of every home there:

1. **A home vanished whenever two owners married.** One was paid for and then was
   nowhere: 0.35 to 0.5% of the region's homes a year.
2. **No new home could be bought.** Each was let, though three in four are built
   for their owners in the US (75.5% of those finished 2000 to 2024,
   https://www.census.gov/construction/nrc/xls/comps_quarterly_cust.xlsx).
3. **Building followed the rent of the best flats against that rent at the
   opening**, so a growing town had to see it climb for ever to house anyone. A
   new game added no homes for ten years while its households grew 8%.
4. **Owners left town every month and none arrived as owners**, so owning fell
   from 62% to a third.

**What was built** (`tick_mainland`, `tick_tenure`, `unite`, `buy_on_arrival` in
`households.rs`):

- The second home goes up for sale when two owners marry.
- A finished home goes up for sale. Who pays most gets it: a household at what a
  lender lets it pay, or a landlord at what the rent is worth. Households living
  with others can buy (19% of first-time buyers came straight from relatives or
  friends, 2005 to 2014,
  https://www.nar.realtor/blogs/economists-outlook/which-buyers-live-with-friends-or-family-prior-to-purchasing).
- Builders build for the households the region gained in the past year, less the
  homes to let that stand empty beyond those between tenants (more, where fewer
  than that are empty), which is how new homes needed are counted (McCue 2024,
  https://www.jchs.harvard.edu/sites/default/files/research/files/harvard_jchs_household_projections_mccue_2024.pdf),
  and more or fewer as homes sell for more or less than they cost to build
  (`FORMULA_LEDGER.md` row 30).
- An owner who moves to the region buys on arrival with what its last home left it.

The two years lived before a game opens are as they were, so opening rents stay.

**What it does, left alone** (main at df0778d, then this):

| Town | Year | Vacancy | Rent after inflation | Own | Living with others |
|---|---|---|---|---|---|
| 2058 save | 0 | 4.8% | | 37% | 3% |
| | 10 | 6.1%, 4.7% | +14%, +20% | 34%, 36% | 3%, 3% |
| 2056 save | 0 | 5.8% | | 33% | 19% |
| | 10 | 5.4%, 4.8% | +5%, -17% | 31%, 52% | 16%, 5% |
| New game | 0 | 9.2% | | 62% | 3% |
| | 10 | 4.7%, 5.6% | +13%, -2% | 51%, 61% | 9%, 4% |
| | 25 | 5.7%, 6.8% | +27%, +20% | 44%, 62% | 13%, 5% |
| Town a (seed 101) | 15 | 5.3%, 7.2% | +7%, 0% | 57%, 63% | 4%, 4% |
| Town b (seed 4242) | 15 | 5.2%, 4.1% | -13%, -19% | 52%, 63% | 8%, 5% |

**10% more flats finished over a year** (13% in a and b, whose first ones come at
once), against the same town without them, main then this:

| Town, flats from | Peak vacancy | Rent 3 years on |
|---|---|---|
| 2056 save, year 5 | 9.7%, 15.0% | -1%, -9% (-14% after 4) |
| 2056 save, now | 7.9%, 8.0% | +2%, +2% |
| 2058 save, now | 11.3%, 11.1% | -16%, -14% |
| New game, year 0 | 13.8%, 13.6% | -15%, -10% |
| New game, year 5 | 11.6%, 7.9% | -14%, -11% |
| New game, year 15 | 11.2%, 11.7% | -15%, -15% |
| a, year 0 and 10 | 19.1% and 13.8%, 20.1% and 15.7% | -15% and -8%, -17% and -16% |
| b, year 0 and 10 | 16.6% and 14.2%, 18.1% and 16.6% | -14% and -8%, -18% and -9% |

So main already answered such a wave where few live with others ("Each
building's own lettings", above). It did not where a fifth do, and it was making
every town into that one. In a new game the answer is a little smaller than on
main: rents start lower, and the region has homes to sell.

**Living with others in life:** 3.7 in 100 US households in 2023, 3.2 to 4.2 over
2000 to 2023 (families inside another's home, Census table FG7,
https://www2.census.gov/programs-surveys/demo/tables/families/2023/cps-2023/tabfg7-all.xls).

**Checked and not a cause:** the 19,000 households a month that look at 5,500
open flats in the 2056 save and mostly cannot pay. They are the same backlog. As
the region builds, they fall to 5,000 in eight years.

**Tried and left out:**
- Building to the cube of price over cost: the 2056 save built 9% more homes in a
  year, twice what Austin permitted at its peak, and vacancy reached 16%.
- Building the nation's 0.97% a year whatever the region gained: a new game that
  grew faster had 10% living with others by year 15.
- Building for the households gained without counting empty homes: in the 2058
  save the homes to let standing empty went from 17% to 35%.
- Builders reading what the next home would fetch in place of what homes sold
  for: no better in two towns, and still 1.4 to 1.5 times cost in the 2058 save.
- Landlords selling homes nobody rents: owning in the 2058 save went from 37% to
  48% in a year and the island's vacancy to 22%.

**Still open:**
- The 2058 save opens with 17% of its homes to let standing empty, the oldest,
  at the least a landlord can ask. The builders wait for those to fill, though a
  home there sells for 1.8 times what one costs, so its homes grow 0.6% in ten
  years (6.5% on main) and its rents climb 20%, against 14%. In life such homes
  are sold to live in or torn down; here a home to let is never either.
- A 2056 save's backlog still takes the first flats: five years pass before more
  of them lower rents.
- Most homes sell at one going price, a formula of pay and mortgage rates
  (`FORMULA_LEDGER.md` row 29), and only what nobody pays that for goes to bids.
- Moving here and setting up a home do not depend on whether there is one.

### Renewals and actual moves

In `month/households.rs`, the landlord already learns from time on the
market when setting the ask. A renewal at turnover cost now concedes the
one month of physical preparation saved over the 12-month lease. Full face
rent is still the owner's choice. Free weeks still apply to new leases only.

Shopping keeps the offer open. The sign of `renew` records the decision and
its magnitude records the price. A legacy −1 notice has no price, so the
landlord quotes again at expiry. A local alternative must beat the retained
offer including the cost of moving. Unsuccessful shoppers may stay. Only a
departure frees a flat, and the random 10.8% refusal is gone.

The location premium applies to the lower of the household's current
mainland lease and the available rent for its tier. The quality adjustment
and each worker's crossing cost enter in dollars. A new town estimates its
premium from observed rents net of commuting savings. It no longer redraws
preferences to create a mainland queue. Existing saves retain their opening
estimate and individual preferences. No vacancy rate enters as a goal.

### Why the first test still filled towers quickly

With just the renewal and location changes above, two World towers filled
69.6% and 64.8% in five months. Of their tenants, 93.5% and 94.8% already
rented on the island. Renewing tenants who looked around could jump to
a much dearer building because quality and its cost both entered as logs.
At market rent the cost canceled out for an average earner. Someone with
above-average pay kept gaining from dearer finishes all the way to the
landlord's income screen.

The benefit of quality and floor area still rises with their logs. The
cost of the upgrade is now the extra dollars of market rent divided by
the typical flat's rent. At a typical flat the marginal cost is unchanged.
The premium or discount on the actual ask still enters as a log, so the
same comparison prices a tour, a counteroffer and an incumbent's renewal.

The mainland quote represents a home that household picked. It gets the
expected fit of the same shortlist an island renter starts with, the mean
of the best of six standard Gumbels, scaled by the household's existing
taste dispersion. The island keeps the actual matches. The final decision
uses the flat's own size, rent, the workers' trips and the landlord's screen.
There is no second decision for a generic flat after the renter chooses.
A household displaced from a mainland lease gets one search that month.

In the first test, newly generated towns with the extra supply reached
1.3% median vacancy after three years. Their initial island tenants had
preferences drawn as if they had never chosen a home. Many left during
the two years simulated before play. Landlords cut rents and the opening
discounts carried into play.

An existing lease is evidence about the location its renter chose. At
the start of those two years only, keep each island renter's percentile
among the preferences consistent with its lease, accounting for rent,
the mainland alternative, travel and moving. This uses the original draw.
A mainland lease gives no evidence that an island flat was on offer.
Assuming it did in a six-town comparison drove median year-three vacancy
back down to 1.8% and lowered opening rents. Mainland preferences stay
as drawn. Later renewals are open decisions on both sides.

### Repeatable comparisons

For maps 1000–1011, start from month 11, run one month, deliver empty
street apartments on available lots in one batch, and follow 36 months
including delivery. Aim for 10% extra rentable area. Run the same maps
without the addition. Repeat with newly generated towns. For World maps
1006, 1007 and 1010, deliver 8 million gross square feet at month two
as one player building. Run at market, 20% above and 10% below. These
are hypothetical deliveries to isolate leasing from construction.
Measure the added buildings by rentable area and count the households
who rented elsewhere in town before the delivery separately.

**Results.** The first test is the renewal and location pass described
above. The final pass also changes upgrade costs, comparisons with the
mainland and how the first island leases inform preferences. The saved
maps are the same files across runs. The fresh towns use the same maps
and game seeds, with each version generating its own starting economy.

| Median across fresh towns | First test | Final pass |
|---|---:|---:|
| Rentable square feet added | 461,824 | 462,233 |
| Occupancy of added buildings in month 5, 10 paired maps | 72.8% | 38.9% |
| City vacancy at delivery, 12 maps | 14.0% | 15.9% |
| City vacancy after 12 months | 11.7% | 15.3% |
| City vacancy after 36 months | 1.3% | 4.4% |
| City vacancy after 36 months without the addition | 4.1% | 3.1% |
| Change in real market rent over 36 months with the addition | −8.4% | −17.1% |
| Local switches per 100 renter-years with the addition | 13.2 | 16.3 |

Only maps with every new building still identifiable on both runs enter
the five-month comparison. The city totals include all 12. Final vacancy
ranged from 1.1% to 13.9%.
More housing coincided with larger rent cuts and more local switching.

For the same 12 older month-11 saves, adding a median 445,203 rentable
square feet gave 10.9% vacancy after 36 months, against 6.9% without the
addition. The version on main before this change gave 3.4% and 4.7%.
In those older saves the new space reached 29.3% occupancy in five months
and 69.3% in two years, previously 30.7% and 90.1%.

| World map | Saved, before | Saved, first test | Saved, final | Fresh, first test | Fresh, final |
|---|---:|---:|---:|---:|---:|
| 1006 | 47.5% | 69.6% | 10.0% | 58.2% | 8.6% |
| 1007 | 43.0% | 64.8% | 11.4% | 57.5% | 7.8% |
| 1010 | 20.0% | 18.8% | 30.1% | 37.9% | 45.4% |

These are market-priced tower occupancies five months into leasing.
Map 1010 leased faster in both cases. A low asking rent in dollars can
still attract households from other buildings.

A 20% asking premium moved the final median five-month occupancy to
2.9% in the saves and 2.3% in fresh games. At a 10% discount those figures
were 22.4% and 16.6%. Map 1010 reached 99.3% in both discounted runs.
Splitting the same 8 million gross square feet across eight buildings at
market in the saves yielded 47.4% median occupancy at month five.

Older markets can still get tight. In 12 month-119 saves with room for
a median 96,358 additional rentable square feet, the new buildings reached
42.8% median occupancy after five months and 93.5% after a year on the
11 maps with additions. Median city vacancy across all 12 was 1.6% after
three years, down from 4.1% on the earlier version of main. Real market
rent fell 9.6% in those three years. New-game initialization never runs
on an established town.
