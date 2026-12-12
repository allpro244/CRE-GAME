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
   every lease-up, whatever the block's size, place or ask. It was the
   Census's measured absorption (an outcome of demand) used as a ceiling on
   demand. Removed for the player and the street alike (PR 5 below).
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
   which is the flats' own).
5. **No leasing-office pace** (engine, 2026-12-11). A block signs what it has
   ready to show (a flat freed this month is made ready first) to the
   households who tour and will pay the ask; the 8%-of-the-block-or-two-flats
   pace is gone from the households' lettings, the player's and the
   street's. It remains only in the scaffold the street runs before the
   households first choose (the opening's grown street, an old save's first
   months: streetRolls `MF_LEASEUP`, leasing.ts `MF_LEASEUP_MAX`). Measured:

   | seed 7919 | with the pace | without |
   |---|---|---|
   | player's 10-flat block, first months | 2 signed a month, full month 5 | 6 of 41 leads signed month 1, full month 2 |
   | player's 56-flat block | 4 a month at most while leads waited | 0-5 a month: whoever would pay the ask |
   | island flats vacancy, years 1-10 (no player) | 3.3-8.8%, mean 5.4% | 3.5-5.5%, mean 4.4% |
   | flats rent index, mean of years 1-10 | 29.69 | 28.49 (-4%) |
   | street blocks delivered (7), let at 3 / 6 months, p10 | 43% / 86% | 50% / 100% |

   The pace had been holding flats empty while households wanted them; the
   swings in vacancy (and the rent the landlords read off a shortage at the
   door) were partly its doing.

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

- **C. Renters toured buildings, not listings, and paid any premium their
  list allowed** (addressed 2026-12-12, `households.ts`). A block was on a
  shortlist by its appeal alone, so a walk-up with one flat free was toured as
  often as a block with a hundred, and a renter who saw no other free flat
  signed up to its budget. Now each block is drawn per flat it lists, and a
  renter neither signs nor tells a landlord it would pay more than the going
  rate (`flatComps`) plus a month's rent of searching. Measured (seeds 0-3,
  months 24-60, the player holding only blocks under 20k sf): asking 50% over
  market went from 1.09x the income at market to 0.35x; the street's asks over
  their market rent, by block size, went from 0.43-1.23 to 0.98-1.03 (seeds
  0-1, month 48), so `useRentPsfYr` is what flats let for at any size (A, B).
  No player, 15 years: flats vacancy 2.5-3.3% (was 3-7.5%); the real rent
  index dips 5-15% in the first three years, then recovers (0.96 and 1.10 at
  year 15, seeds 0-1).

## How it is checked

- `/tmp` probe re-run: whole flats every month; with no pace (PR 5) the
  small block fills as fast as its leads sign, the big one at the rate
  households will pay its ask.
- `pnpm conserve`, `test/invariants.mjs` (120 months).
