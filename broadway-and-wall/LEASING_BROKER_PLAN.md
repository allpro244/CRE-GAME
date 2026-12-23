# Leasing broker plan: bring back the exclusive (owner, 2026-12-11)

The owner wants to be able to hire a leasing broker again: pay 6% and the
broker brings more tenants to your space.

The exclusive was removed earlier the same day (`eac6eb6`, "Remove the leasing
exclusive: it was an artificial number"). It had given a brokered building a
made-up 1.45× draw on the tour book. That was a fake number: nothing in the
simulation produced it. So the broker cannot come back as a multiplier. It
must buy something the simulation already says the player lacks. This plan
names that gap and builds the broker around it.

## What a leasing exclusive really buys

In life a landlord signs an exclusive listing agreement with a brokerage,
usually for 6–12 months, and pays commission only on leases signed. There is
no retainer. The brokerage brings two things the landlord's own staff cannot
supply in volume:

1. **Hands.** A team that runs tours, answers tenant reps, trades proposals
   and keeps several deals moving at once. One in-house leasing manager per
   building cannot do that.
2. **Reach.** Marketing, broker events and calls to every tenant rep in town,
   so the space is known to more of the firms that are looking.

The commission is the price: about 4–6% of aggregate base rent over the term
(already sourced in `leasing.ts` as `EXCLUSIVE_FEE = 0.06`). An in-house
signing costs 4% on a new lease and 2% on a renewal.

## The gap in the game today: the desk's tour slots (channel 1, build this)

The engine already caps the player's hands. In `streetRolls.ts`, inside the
loop that builds `playerCands`:

```ts
if (tours >= (vacantSf(rec, h) > rec.bldgArea * 0.5 ? 3 : 2)) continue;
```

A building with 2 open tours (3 if it is more than half empty) is **left off
every looking firm's shortlist that month**. The firm tours somewhere else.
That is a real capacity limit on in-house leasing. It is also unsourced
today, so sizing it is part of the job.

So the honest broker is **more tour slots**:

- **In-house:** the desk's slots, sourced by what one leasing manager can run
  at once (NAREIM / IREM staffing ratios, or a [K] judgement written as such).
- **Exclusive:** the brokerage team's slots. A listing team runs more tours
  at once, sized from brokerage staffing (agents on a listing team, tours an
  agent runs a week), with sources in the comment.
- **Nothing else changes.** A broker does not make the building more
  attractive, does not change the firm's choice rule (`TASTE`, logit) and
  does not change the weight in the shortlist draw. It only stops the
  building from being dropped for lack of hands.

What this means in play (an output, not a promise):

- A small building with one or two vacant suites rarely fills its slots. The
  broker buys almost nothing there, and costs 2 extra points on every lease.
  Correct: real owners of small buildings often lease in-house.
- A new tower, or a building that just lost an anchor, has many suites
  empty at once. Its slots fill, and firms tour elsewhere. The broker keeps
  it on the shortlists, so it fills faster. That is where an exclusive pays.

## Reach (channel 2, later, only if channel 1 is not enough)

Today every tenant rep knows every vacant suite in town (the shortlist draw
in `shop()` sees all of them). A real reach mechanism would make knowledge of
a vacancy spread over months after it comes on the market, faster when it is
marketed. That changes the street's leasing as well as the player's, so it
is a separate, larger PR with its own baseline run. Do not build it unless
step 0 shows the slot cap hardly ever binds.

## Rules (one rulebook for the player and the firms)

- **Hire:** per building, from the property file's leasing section or the
  Leasing page (Vacant view), or as a house policy for every building.
- **Term:** 12 months, renewable. A lease signed within 6 months after the
  term ends, with a firm the broker toured, still pays the broker (the
  standard "tail" clause; source it).
- **Fee:** 6% of aggregate base rent over the term on every new lease signed
  while the exclusive runs, in place of the in-house 4%. Renewals stay
  in-house at 2% (exclusives normally carve out existing tenants; source it).
  Paid when the lease is signed, through the ledger (`logBooks` "leasing",
  plus the brokerage's `mleg` leg), so `pnpm conserve` sees it.
- **No retainer.** The cost is that every new lease costs 2 points more,
  including leases the in-house desk would have signed anyway. That is the
  real trade-off, and it stops "always hire" from being free.
- **Firms play the same rule.** A firm whose asset managers are stretched
  (`rivals.ts` `leaseW` < 1) can hire an exclusive on the same terms, which
  lifts its buildings' slots the same way. No firm gets a different number.
- **Old saves:** `Holding.broker` is already in the type and ignored. Reuse
  it: a save that had an exclusive keeps it.

## Step 0 result (2026-12-11): the slot cap does not bind, so channel 1 buys nothing

Probe: an instrumented throwaway bundle counted (a) building-months a player
building was left off the shortlists because its tour slots were full and
(b) firms that picked a player building and were sent away in the same month
for the same reason. 4 towns (`CITY_SEEDS=1`, seeds 0-3) × 24 months, 11-12
bought buildings each (office, retail, industrial; the biggest 140k-452k sf),
every tenant removed at the start.

| player behaviour | tours | firms turned away | building-months off the list |
|---|---|---|---|
| answers every letter (signs one per tour) | 24-30 a town | **0** | **0** |
| declines every letter, space kept empty | 94 a town | **0** | **0** |
| ignores letters | 53-80 a town | 0-8 | 2-15 |

The cap only binds when the player leaves letters unanswered, and then the
fix is to answer them, not to hire a broker. Even a 452k sf tower emptied
overnight drew about one tour a month: **the limit on leasing is tenants
looking, not hands to show them.** A broker that adds hands would charge 6%
and change nothing measurable, so it is not built.

What that leaves is reach (channel 2): today every tenant rep knows every
vacant suite in town the month it comes free. A broker can only bring more
tenants if they would otherwise not have heard of the space. Building that
means making knowledge of vacancies spread over time for every building,
street and player alike, then letting marketing (a broker, or a firm's own
desk) speed it up. It is a bigger change to the whole leasing market and
needs the owner's go-ahead.

## On commissions for in-house leasing (owner, 2026-12-11)

The owner said in-house leasing should never pay commission. The in-house
staff are indeed paid through the firm's overhead (`firmOverheadAnnual`), and
no commission goes to them. The 4% (new) / 2% (renewal) charged at signing is
the **tenant's broker's** commission: in office, retail and industrial
leasing the landlord pays the tenant rep even when it leases in-house, and
almost every firm that tours here arrives through a tenant rep (the
shortlist in `streetRolls.ts` is that broker's). So realism keeps that
payment; the fix is to name it correctly in the code, the ledger and the UI
("tenant's broker" rather than an in-house commission). An exclusive would
then be 6% total, out of which the listing broker pays the tenant rep's
share.

## Steps (small PRs, in order)

0. **Measure first (probe, no PR).** For 4 seeds × 20 years, count the
   months a player building with room was dropped from shortlists because its
   slots were full, and how many firms it lost that way. Use the MDGA bots and
   a developer that delivers new towers. If the cap almost never binds, stop
   and report: the broker would buy nothing, and channel 2 is the only honest
   route.
1. **Source the desk's slots.** Replace `3 : 2` with a named constant and a
   citation. If the number moves, run the baseline paired comparison
   (`tools/baseline-paired.mjs`) and report it.
2. **The exclusive in the engine.** `Holding.broker = { fromM, untilM }`;
   slots from the brokerage team constant; the 6% fee at signing for new
   leases; the tail. Restore the store actions (`setBroker`, `setBrokerAll`)
   from `eac6eb6^` without `EXCLUSIVE_DRAW`. Tests: a test where a building at
   full slots gets toured with the broker and not without; a fee test; and
   `pnpm conserve`.
3. **The UI.** Restore the property-file lever, the Leasing page button and
   tag, the house-policy row and the letter's fee row from `eac6eb6^`. Show
   what the broker is buying, e.g. "Tours: 3 of 3 slots full. Firms were
   turned away this month: 2", so the player sees why it pays or doesn't.
4. **Firms hire too.** In `rivals.ts`, the firm with `leaseW` < 1 and empty
   space weighs the extra 2 points against the slots, by the same rule.
5. **Measure.** Paired runs on one building, with and without the broker:
   months to lease up and net effective rent after the fee. Then the 10-seed
   paired baseline. The mechanism audit must not rise.

## Done means

- You can hire a broker on any building and see the slots it adds.
- A big, empty building leases faster with a broker and costs more per lease.
- A small building gains little.
- No new multiplier, no unsourced constant, conserve passes, and the
  mechanism audit does not go up.

## Built (2026-12-11): the reach version

The owner chose reach (channel 2). What was built, in one PR:

- **The law** (`leasing.ts` `reachOf`): the share of the town's tenant reps
  who know a leg's space is on the market. It multiplies the building's
  weight in every looking firm's shortlist draw (`streetRolls.ts` `shop`, and
  `stayOdds`, the renewal read), for the street's buildings and the
  player's alike. It changes nothing about what a firm signs once shown.
  - The most a listing reaches: `LISTED_REACH` 0.95. 95% of the leading
    1000 brokerages rely on CoStar (NAREIT, quoted in D'Lima & Smith 2022) [S].
  - An exclusive reaches it the month it takes the file.
  - The owner's own desk reaches `DESK_REACH_MO` = 0.51 of the shops still in
    the dark each month. That is calibrated [D] so that over the median
    15-month spell (D'Lima & Smith, Table 1) an exclusive's reach averages
    exp(0.0667) = 1.069 times the desk's. 0.0667 is the paper's local-owner
    hazard coefficient (Table 2, column 4), which the authors read as an
    informational advantage in the search.
- **Age of the space**: `Holding.mktSince` (`ageMarketedSpace`) is kept the
  way the street keeps `vac`/`vsf`, so one rule reads both.
- **The fee** (`exclusiveFeeRate(h, loi)`): 6% on new leases in place of the
  tenant's broker's 4%; renewals stay at 2%. No retainer. The exclusive lapses
  when the building is full.
- **The UI**: the levers removed in `eac6eb6` come back. Their text now says
  what the broker buys (reach) and what it costs.

Measured (`tools/broker-draw.mjs`, 4 towns, 12 emptied buildings each,
letters declined so the space stays empty):

| window | letters in-house | with a broker | ratio |
|---|---|---|---|
| first 3 months | 21 | 24 | x1.14 (office x1.75, sheds x1.75, shops x0.77 on 10-13 letters) |
| 18 months | 210 | 220 | x1.05 |

So a broker roughly doubles the early tours on fresh space and adds about 5%
over a long vacancy, for two extra points on every new lease. That trade
pays on a big, freshly emptied building and hardly at all on a small one.

Not built yet: rival firms hiring exclusives on the same terms (parity). The
street's buildings are all let by their owners' desks today.

## Firms hire by the same rule (2026-12-11)

`exclusivePays(ageM, monthsToLet, termM)` in `leasing.ts` is the one rule:
- The months sooner a house would let the space (`exclusiveGainM`: the
  difference in expected months to let, with the hazard scaled by reach).
- Against the extra points in months of rent: (6% − 4%) × term.

A firm (`rivals.ts`) signs an exclusive on a building when any empty leg
passes, and the mandate lapses when the building fills. A street letting
under a firm's exclusive pays the house its two extra points from the firm's
cash, with a money leg. The player's lever shows the same sum for the
building's biggest empty leg.

| months on the market | 0 | 1 | 2 | 4 | 8 |
|---|---|---|---|---|---|
| months sooner with a house (12-month market) | 0.91 | 0.44 | 0.21 | 0.05 | 0.00 |

The extra points cost 0.02 × term: 0.72 months on a 3-year lease, 1.44 on
6 years and 1.92 on 8. At the market's lease terms (`LEASE_TERM_M`: office
96, retail 84, industrial 72 months) **a broker never pays on reach alone,
and in a 10-year run (seed 0) no firm hired one.** It would pay on fresh
space let for about 4 years or less (D'Lima & Smith's mean lease was 35
months). That is the honest result of the calibration: in this model a
listing house is bought for reach, and reach is worth about a month. If
brokers should matter more, the next real thing to model is what else a
house does (pricing the space, negotiating), not a bigger reach.

Not tested by a run: the street fee path (no firm hires, so it never fires).

## Paired check against main (2026-12-11)

`tools/baseline-paired.mjs`, 10 seeds × 300 months, main (2f892b3) against
this branch: no standing metric moved beyond re-roll noise. One of 52 sat at
|t| = 2.01 (land.p90 −8.7% ± 4.3%, 3 of 10 seeds up), about what 52 tests
give by chance. Office vacancy −4.8% ± 3.9% (t −1.2), office rent +1.2%
(t 0.6). The city-invariants run (HORIZON=120) fails on main and on this
branch with the same kind of violation (listings asking 40-56% under
appraisal), so that failure is older than this work.

## The broker bargains too (2026-12-23)

Owner: "fix the broker so it's worth hiring sometimes". On reach alone it never was at the market's lease terms (above).
What else a listing house does is bargain, and the sim already had the gap it closes:

- A firm opens under the rent it would settle at, by more the longer it has left to look (`hold_back`, `tour_open`).
- A street landlord signs at the settled rent (`sign_at`, `deal_eff`). The player got the low opener and had to counter,
  wait a month or two while the firm toured, and risk losing it.

**The rule** (`leasingmonth.rs`): a letter from a tour at a brokered building opens halfway from the
firm's opener to the settled rent (`brokered_hold`). The broker asks the settled rent, the firm has made its offer, and they
meet in the middle, as a firm meets the player's own counter (`tenant_answer`) and as eBay's hagglers tend to (Backus,
Blake, Larsen & Tadelis, QJE 2020) [S~]. The first version won the whole gap; the owner asked for more balance: it beat even
a player's 20% counter on 13 of 20 emptied offices. The firm's most (`resNE`) does not move, so the player can still counter for more. The letter
keeps both figures (`tourRead.bid`, `tourRead.firstBid`) and shows the difference.

**The tail** (`signing::exclusive_fee_rate`): a letter the broker brought pays the 6% even if the broker is let go before
it signs. Without it, hire, wait for the letter, fire and sign at 4% was free money.
Its limit is the letter's own life: it lapses 3 months after it arrives, and a player's one counter can hold it for a tour
of 2 months at most, so nothing is owed on a letter signed 5 months after it came. Real listing agreements write a
protection period of this kind, limited to the prospects the broker brought; the length is negotiated.

**The lever's sum** (`house_read`, `brokerRead`): the bargaining on the letters today's firms would write, plus the rent of
the months reach saves, against the two extra points on the face rent, all in $ a foot over one lease.

Not changed: rival firms (they already sign settled, so `exclusivePays` stays reach against fee for them), pre-lease
letters on a job (they open at the post less a delivery discount, with nothing held back), renewals.

A player who counters every letter well gets most of this without a broker, at the price of the wait and the risk.

### Measured (4 generated towns, up to 4 emptied buildings a use in each)

`tools/broker-gain.mjs`, a year of letters: the bargaining alone (reach not counted) against the two extra points, $ a foot over
the lease.

| use | letters | beat the extra fee on | average gain | average extra fee |
|---|---|---|---|---|
| office | 50 | 74% | 4.34 | 1.16 |
| retail | 7 | 5 of 7 | 2.33 | 2.19 |
| industrial | 10 | none | 0.16 | 0.36 |

`tools/broker-counter.mjs`, the same firm's letter with and without a broker, after commission and the rent lost while it tours.
How often signing the broker's letter beat a player with none who:

| use | signs the first offer | counters 10% higher | counters 20% higher |
|---|---|---|---|
| office | 16 of 22 | 14 of 17 | 4 of 17 |
| retail | 0 of 3 | 0 of 3 | no reading |

So a broker suits a player who does not haggle, mostly on offices; one who counters hard does better alone. Shops are close and
their samples small. Sheds' firms have a short search and little to hold back.

The lever's read said yes on an emptied office 48 times in 48, on shops 2 in 48, on sheds 0 in 48: it reads the average letter,
against signing first offers, and says so. Every building was emptied whole, so this says less about one vacant suite.
