# One-off works revamp — plan for the owner (2026-12-14)

Owner's ask: "more control and more interesting mechanics to affect your
buildings … a range of effects, like 5-15% … maybe a price variation."

## What is there today (measured 2026-12-14)

Three buttons (dev.ts `PROGRAMS`): Lobby $14/sf 3 mo, Systems $22/sf 6 mo,
Facade $30/sf 6 mo. Each adds a fixed `PROGRAM_LIFT` (0.08 / 0.17 / 0.21) to
`condIdx`, capped at `condCeiling`; rent follows through
`CONDITION_RENT_MULT`. Systems also cuts controllable opex ×0.82.

| | blurb | what the engine does |
|---|---|---|
| Lobby | +4% rents, more LOIs | +5-8% rent, more pull (building score) |
| Systems | −15% opex | −11-14% opex **and** up to +18% rent |
| Facade | +8% rents | up to +22% rent |

Faults: the blurbs are stale; the effect collapses near the ceiling (0.4% on a
1925 building at 0.80) while the button promises the full number; "done" never
clears though `PROGRAM_CYCLE_M` lets the job come round again; the systems
opex cut never expires. The price is a flat $/sf × cost index: no bids, no
contractor, no disruption, no choice but "start".

## The design in one line

**A works job is a small construction project: you choose the scope and the
way it is run, contractors bid for it, tenants live through it, and the
result is whatever the building, the market and the crew make of it — shown
to you up front as a range, never decided by dice.**

### Why a range, and where it comes from (no dice — CLAUDE.md rule 6)

The owner asked for "5-15%". A random roll on the outcome is a fake number
here. A *range* is not: it is real uncertainty the game can compute and
resolve by mechanism. The card shows a low/likely/high band built from:

1. **Headroom** — how much of the lift the bones can take (`condCeiling`);
   known today, so it narrows the band rather than widening it.
2. **The market at completion** — the rent the better grade earns is the
   market's in 3-12 months; the band is today's rent ± the submarket's own
   recent rent drift over the job's months (`marketRentPsfYr` history).
3. **The crew** — which contractor wins and how loaded it is (below) sets the
   months, and an overrun or a failed GC changes the cost and the finish date.
4. **Disruption** — rent and renewals lost during the job (below).

What actually happens is computed month by month by those mechanisms. The
band is a forecast of the same code, the way `capplan.ts capPath` already is.

## The pieces

### 1. Scope: three levels per job (your control over the lift)
Each job gets **Patch / Standard / Full**. Patch costs ~half, lifts ~half and
holds a shorter cycle; Full costs more, lifts more and resets the job's clock
for longer. Costs per level sourced (RSMeans / BOMA capex surveys) [S~].
The lift per level is the existing `PROGRAM_LIFT` scaled; Standard is today's.

### 2. Price: put it out to bid (the price variation)
`contractors.ts` already has GCs with backlogs, bonding and `lowestBid`
markups for new builds. Works jobs go to the same tender: 2-4 bids with price
and months, each from that contractor's own book. Busy market → dear and slow;
a slump → cheap crews. That is the real reason a refit costs more in 2007 than
in 2009, and it makes **timing your capex** a decision. You may take the low
bid or a better-capitalised GC (less chance it fails mid-job — failure already
exists in contractors.ts). The job's cost goes on the GC's book, legged with
`mleg`, so money-audit sees it.

### 3. Running it: phased vs fast-track (disruption)
- **Fast-track**: shorter, but the building reads worse while scaffolding is
  up — its score (and so tenant pull and renewal odds, leasing.ts) takes a
  hit for the months, and the lobby/facade jobs block new leases on the
  affected space.
- **Phased**: ~1.5× the months, little disruption.
Mechanism, not penalty: the score already drives arrivals and renewals; this
only feeds it the building's state during works.

### 4. A wider menu (each touches a mechanism already in the engine)
| job | what it moves | engine hook |
|---|---|---|
| Lobby & amenities | building score → arrivals, renewals, rent | `overallScore` |
| Systems & HVAC | controllable opex, condition | `opexPsf` |
| Facade / envelope | condition, rent | `condIdx` |
| Roof & structure | **wear rate** for its cycle (slows decay, no rent jump) | `condWear` |
| Elevator modernisation (≥6 floors) | score in tall buildings, opex | `overallScore`, opex |
| Unit refits (flats) | rent on turnover only, unit by unit | `flatsRollPsf` |
| Spec suites (office/retail) | vacant space lets faster at a cost | absorption |
Start with the first four; the rest are later PRs.

### 5. Things wear out again
`programsDone` becomes "last done at month M, level L". The systems opex
saving fades as the plant ages across its cycle instead of lasting forever;
the card shows each job as **fresh / ageing / due** and the button returns
when due. The PCA-style "immediate needs" (`catchUpCapex`) reads the same ages.

### 6. Paying for it
Cash or the line today. Add: **capex draw on the mortgage** where the loan
book allows a holdback (BANKING.md), and the after-works appraisal feeds a
refinance (LENDER_APPRAISAL_PLAN.md). Value-add on borrowed money is the real
game here.

### 7. Parity
Firms reposition with the same menu (`plans.ts repositionWork`,
`rivals.ts repositionDeed`): same scopes, same tender, same disruption. No
player-only rule.

## The card (UI)
One row per job: state (fresh/ageing/due), the band ("rent +6% · +9% · +13%",
"opex −12%"), payback in years, and "Get bids". Bids come back next month as
a docket item: contractor, price, months, its load. Pick scope and
phased/fast-track, then start. A running job shows months left, spend to date
and the score hit.

## PRs in order (small, each to main)
1. **Truth on the card**: blurbs computed from the building (`capRead` at
   the lifted index, opex diff) instead of fixed text; "done" → due/fresh by
   `PROGRAM_CYCLE_M`. UI only. Test: unit check of the computed blurb.
2. **Systems saving fades with age** (engine; money moves → `pnpm conserve`).
3. **Scope levels** (Patch/Standard/Full) for the three jobs; firms read them.
4. **Tender**: works jobs bid by contractors.ts; price and months from bids;
   `mleg` legs; `pnpm money-audit`.
5. **Disruption**: score during works; phased vs fast-track.
6. **The band** on the card (forecast from 1-5).
7. **Roof & structure** (wear rate), then elevators, unit refits, spec suites.
8. **Capex draw on the loan** and post-works refinance.

## How we will know it works
- A probe (`tools/works-probe.mjs`, seconds): the same building, each scope
  and timing; band vs realised outcome over a 10-year run; the realised
  number must fall inside the band in most runs, or the band is lying.
- `pnpm conserve` and `pnpm money-audit` after 2, 4 and 8.
- `pnpm mechanism --check`: no new coins or unsourced constants.
- `tools/firm-variety.mjs`: firms actually use the menu and differ in it.

## Questions for the owner
1. Is "a band you can see before you start, resolved by the market and the
   crew" what you meant by 5-15%? (A dice roll on the result is ruled out by
   the no-dice rule.)
2. Contractor choice: pick from bids yourself, or a "low bid" default with an
   override?
3. Which new jobs matter most to you: roof, elevators, flat refits, spec
   suites?
