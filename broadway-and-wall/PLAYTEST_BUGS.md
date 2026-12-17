# Playtest bugs, 2026-12-17

A cloud playtest of Classic (`?godot` panels and the dev bridge to Godot), Hamlet
and Great City, about four game years with scripted play: buying, approaching an
owner, leasing, a loan and a refinance, a groundbreak, a listing, and a save and
reload. It stopped early at the owner's request; the list below is what was found
up to then.

| # | Bug | Status |
|---|-----|--------|
| 1 | Apartment card: two avg rents, flats counted as vacant | fixed, PR #1541 (merged) |
| 2 | Estate-tax news prints "0M" | fixed, PR #1545 |
| 3 | Portfolio: a ground-floor shop is "100% of rent" | fixed, PR #1546 |
| 4 | Leasing: "Exposure by industry" leaves the flats out | open: needs a decision |
| 5 | `test/leasing-page.mjs` crashed on load | harness fixed in this PR; 3 stale checks remain |
| 6 | The UI playtest bot drives the shelved `?ui=next` shell | open: plan below |
| 7 | Shelved Build desk (`?ui=next`): header profit/equity differ from the pro forma | open: shelved UI, low priority |
| 8 | Cash runs to $1 and is held there by the line, months after a fully let purchase | open: not yet traced |
| 9 | Godot: the ground of many lots changes look after a building is selected | open: check on the PC |

## 1. Apartment card: two avg rents, flats counted as vacant (fixed, #1541)

**Steps.** New game, Hamlet. Select any listed multifamily building with a shop on
the ground floor (e.g. 68 Vesey St, 77 Commerce St). The side card shows
"$16.11/sf avg rent" in its header and "rent $11.70/sf avg" two lines down; the
offer desk shows "Occupancy 100%" and "Leasing outlook: 12,709 sf vacant · 0 firms
looking for multifamily space".

**Cause.** The header reads `readMemo` (lease roll plus the flats, which are let
by occupancy, `h.occ`). The glance line (`GlanceCard.tsx`) and the leasing outlook
(`AcquireDesk.tsx`, `useVacantSf`) read `h.tenants` only, which for an apartment
house holds just the shop. The buying file (`Buy.tsx`) had already been fixed for
the same thing (playtest P4).

**Fix.** Both read the flats the way the header and the buying file do. Test
`test/glance-flats.mjs`.

## 2. Estate-tax news prints "0M" (fixed)

**Steps.** Play a town a few years; when an estate settles, City news reads
"Devereaux Holdings: the executors put the estate's tax at 0M."

**Cause.** `holderEvents.ts` (and its Rust twin `holderevents.rs`) formatted the
tax as `round(total / 1e5) / 10` + "M": no dollar sign, and anything under $50K
printed as 0.

**Fix.** Both engines use `money()`. `test/holder-events.mjs` now checks every
estate-tax line carries a dollar figure.

## 3. Portfolio: a ground-floor shop is "100% of rent" (fixed)

**Steps.** Own one apartment house with a shop under it. Portfolio, Exposure:
"Largest tenant Fairley & Larkin Clothiers · 100% of rent" and "Largest sector
apparel · 100%", in amber, while Leasing shows a $289K rent roll the shop pays
$52K of.

**Cause.** `PortfolioPage.tsx` divided by the lease roll alone; the flats' rent
was not in the denominator.

**Fix.** The flats' rent (`useRentableSf × occ × flatsRollPsf`, readMemo's read)
joins the total; flats join no tenant or sector row. Test
`test/portfolio-flats.mjs`.

## 4. Leasing: "Exposure by industry" leaves the flats out (open)

Same building: Leasing shows "Apparel and retail trade · 100%" in red.
`portfolioIndustries` (`engine/comps.ts`, Rust `actions/comps.rs`) sums
`h.tenants` only. Whether households count as an industry, or show as their own
"Residential" row, is a design call for the owner; the fix is small once decided
(both engines, plus `CityStances.tsx`, which reads the same function).

Related: Leasing's "Rent roll / yr" prices the flats at the market rent
(`useRentPsfYr`), while the property file and Portfolio use the rent in place
(`flatsRollPsf`). Two answers for the same roll; pick one.

## 5. `test/leasing-page.mjs` crashed on load (harness fixed)

`ReferenceError: location is not defined`: `src/godot/bridge.ts` reads
`location.search` at import, and the harness shims only `window` and `document`.
The banner now shims `location` too. The harness runs again, but three checks
look for the Leasing page's older layout (service and condition scores per row,
the auto-lease card, the team's scorecard), which now sits behind the Policy
tab. They need rewriting to open that tab; not done here. The harness is not in
CI, which is how it rotted unseen.

## 6. The UI playtest bot drives the shelved shell (open)

`tools/playtest.mjs` (the CDP bot) plays the `?ui=next` shell, not Classic: its
screens are "Inbox › Needs you", "Holdings", "Pipeline". Its two real failures
("bought a large commercial lot through the file", "the Build studio opens on a
lot you own") are selectors that no longer match. Plan: point its `pages` and
`studio` flows at the Classic rail (`src/ui/TopBar.tsx`) and the property file
(`src/ui/panels/file/`).

## 7. Shelved Build desk: two profits (open, low priority)

In `?ui=next` (`src/ui/next/BuildDesk.tsx`) the header said Profit $936K and
Equity $2.85M while the pro forma under it said Development profit $1.04M and
Your equity $2.81M for the same scheme. The shell is shelved; check whether the
Classic Build tab (`file/Build.tsx`) agrees before spending time here.

## 8. Cash held at $1 by the line (open, not traced)

Great City, $2.5M start: bought a $4.0M multifamily on a loan, all let. Cash went
from $909K at month 3 to exactly $1 by month 14, and from then the revolver
drew a few thousand a month to keep it there (`loc.balance` 8.6K → 17.9K by
month 17, `payingNotes: true`). Hamlet with a groundbreak on the line showed the
same $1 / $0 floor. A purchase stopped at "cash 1" may be the line's sweep
working as designed; what took $900K in eleven months was not traced before the
playtest stopped. `pnpm gate` (conserve) is green, so the dollars are booked;
the question is what they were spent on and whether the player is told.
Next step: an engine probe that prints each month's `books` lines for that run.

## 9. Godot: lot ground changes look after a selection (check on the PC)

Dev bridge, Hamlet: the first shot shows plain dark lots in the north; the shot
taken after selecting 77 Commerce St, about 15 s later, shows many of the same
lots in a checkered beige. Could be ground textures still loading (software
Vulkan is slow) or a real redraw. On the PC: start a Hamlet, wait 30 s, select
any building, and say whether the ground of lots far from it changes. If it
does, send the Godot log.

## Not bugs (checked)

- An offer accepted off-market and never closed: the contract expires, the
  deposit is forfeited and the news says so (`acquire.ts tickOne`).
- Breaking ground with $8.7K of cash: allowed because the revolver counts toward
  the equity test (`dev.ts`, "it is committed money").
- The setup seed did not reproduce a game: the seed draws the map only; the
  market is new each game, as the setup page says.

## Findings, not bugs (economy; per CLAUDE.md, not tuned)

- Hamlet: a $3.5M multifamily bought on a loan was marked $3.04M at month 13,
  $2.29M at 25, $1.88M at 37 and $1.76M at 49; the best bid at month 28 was
  $2.04M. A 50% fall in four years on a let building in an expansion is worth
  a look at what drives the mark.
- Refinancing at month 15 was refused twice: "No lender will size a loan against
  this income" (Hamlet) and "Proceeds don't cover the payoff ... $33K
  prepayment" (Great City).
