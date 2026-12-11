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
