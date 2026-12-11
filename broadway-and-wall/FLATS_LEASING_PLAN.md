# The player's flats, let by households (2026-12-11)

Owner, 2026-12-11: *"when you build a small apt building tenants will lease
150 sqft at a time … for MF, it feels like it lacks a lot of depth."*

## What was measured (before)

Two apartment buildings built on seed 7919 and followed 30 months from
delivery (probe: a lot at the 20th and 80th percentile, 4 and 9 floors).

| | 10-flat block | 54-flat block |
|---|---|---|
| month-to-month change, stabilised | +2 sf, +12 sf, −6 sf | +104 sf, −59 sf, −190 sf |
| flats "let" at month 30 | 9.69 (shown as 10/10) | 51.51 (shown as 52/54) |
| lease-up pace | 8.0% a month, every month | 8.0% a month, every month |

Four faults, in order of weight:

1. **Occupancy was a fraction of feet, not leases.** `leasing.ts` moved
   `h.occ` each month by a share of the city's movers in square feet. The
   panel rounded it to whole flats; the books billed the fraction.
2. **Two rulebooks.** Every street block's flats were already let by the
   household register (`households.ts`, stage 2): households tour, sign a
   year's lease at the block's ask, renew or leave at its end for their own
   reasons, and the landlord prices on its guest cards. The player's blocks
   were outside it; the register added and dropped households at random to
   match the formula (PARITY_PLAN.md).
3. **The lease-up pace was a rail.** `MF_LEASEUP_MAX` bound every month of
   every lease-up, whatever the block's size, place or ask. (The street's
   leasing-office pace, `max(8% of the block, 2 flats)`, now applies to the
   player's blocks too. It still binds in a small block's first months when
   leads are plentiful, and is counted here as an open rail: see 4.)
4. **No leases.** Move-outs were 45% a year of whoever was in, from the month
   after delivery, so a renter who signed a twelve-month lease could leave in
   month two; no lease ends, no renewals, nothing for the panel to show.

Also found: a building delivered here kept the lot's assessor flat count
(none on a vacant lot, the old building's on a rebuilt one), and the panel
counted flats against a 900-ft demise while the households counted against
that assessor count — two flat counts for one building.

## The plan, as PRs

1. **The households let the player's flats** (engine). A block of the
   player's is a door in the register like any street block: same draw on
   movers, same leasing-office pace, same tour/sign/renew/leave rules; the
   player's ask is its own (`flatsMarkPsf`). `Holding.flats` keeps the leases
   and the month's door (leads, would-pay-the-ask, signed, left, the leasing
   office's read `px`, the wait `fm`); `h.occ` and `h.resRentPsf` are written
   from the leases, so the books bill whole flats at the rents signed. A cut
   made elsewhere (buyout, foreclosure roll) sends that many households away.
   One flat count: the drawn count on a delivered building
   (`resolveBase`), the households' flat everywhere (`avgUnitSf`,
   `flatCount`). The old aggregate runs only in a month the register did
   not let.
2. **The flats card shows the leases** (UI). The rent roll by lease cohort
   (flats, rent, when it ends), the next twelve months of expiries, this
   month's door (toured / would pay your ask / signed / left and why), and
   the leasing office's read of the ask.
3. **The ask, priced as every other landlord prices — as an option**
   (engine + UI). The street's landlords ask what their own guest cards say
   (`priceFlats`); the player's "market" ask is the engine's rent formula.
   The flats card now offers both: "Hold the market rent" (the default) and
   "Price from the cards", the player's ask on top of either
   (`Holding.flatsPricing`, `flatsAskPsf`). Measured, seed 7919, 30 months:

   | | hold the market rent | price from the cards |
   |---|---|---|
   | 56-flat block, full by | ~month 24-27, at $31-36/sf | month 18, at $17-26/sf |
   | 10-flat block, months 21-30 | 9-10 of 10 let | 7-8 of 10 let; office asks ~$43 on a ~$30 market, 0 of 7-18 leads a month willing |

   Not the default because of the second row (finding B below).
4. **Later, not in this pass:** the unit mix (studios to three-beds, each its
   own rent and its own households); concessions in lease-up (weeks free, as
   the commercial side writes them); bad debt from the register's arrears
   on the player's own households; the owner's care (`leaseW` for firms) as a
   leasing staff the player hires; one flat count for the street too
   (`flatUnitSf` still reads the assessor's count on standing buildings,
   which is the flats' own); the leasing office's pace (`MF_LEASEUP`, street
   and player alike) as tours a leasing staff can give, not a share of the
   block.

## Findings this work turned up (not fixed here)

- **A. The engine's flats rent runs over what households pay.** On the
  56-flat build the cards put the block at $17-26/sf while `useRentPsfYr`
  read $31-37. The books mark the player's roll, and the appraisals value
  it, against the engine's number. One of the two is wrong (CLAUDE.md fake
  three). Start at `useRentPsfYr` for multifamily against `e.deals`.
- **B. A small block's landlord prices on a few rich cards.** `priceFlats`
  pools six months of cards; after a full spell (where `settleDoors` makes
  the leads bid, runner-up auction) a ten-flat block reads two or three
  high budgets as a rate, asks them, and holds the ask while every later
  lead is under it. The street's small blocks run on this today.

## How it is checked

- `/tmp` probe re-run: whole flats every month; small block fills 2 a month
  (the office's pace, `max(8% of the block, 2 flats)`), 56-flat block leases
  up over ~27 months on the leads that come, signing 0-4 a month.
- `pnpm conserve`, `test/invariants.mjs` (120 months).
