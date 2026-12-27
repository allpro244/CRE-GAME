# Randomness & rails audit — 2026-11-20

The owner's rule (2026-11-20): *"no artificial numbers, no dice rolls, no caps,
no rails… a perfectly real simulation."* The standard is in `CLAUDE.md`
("Randomness: only at the boundary of the model").

Read-only auditors went over every random draw and every bound on an economic
quantity in `src/engine/`. They sorted each into EXOGENOUS (a genuine outside
shock: keep, and source it), PHYSICAL (a definition), GUARD (never binds), or
FAKE (a roll deciding what the model can compute, or a load-bearing bound,
asserted level or tuned constant). The first pass read a month-old checkout.
A second pass re-verified every row against **main at c75ef8b (#838)**. Full
tables, with file:line, status, reason and proposed mechanism, are in
`docs/randomness-audit/`.

| Table | Files | Open FAKE rows | Fixed on main since the first pass |
|---|---|---|---|
| `market.md` | market, regime, demand, absorption, growth, towngrowth, bands | 17 | 22 rows |
| `dev.md` | dev, value, landdev, zoning, plates, homes, roads, tax, platdesign, mix, comps | 30 | 13 rows |
| `leasing.md` | actions, leasing, streetRolls, notes, auction, offmarket, owners, tenantMarket | 61 | 40 rows |
| `rivals.md` | rivals, sim, blackswans, swans, privateCredit, lenders, debt, credit, portfolio(sale), investors, competitorTraits, workout, sponsor | 31 | 18 rows |
| `propmarket-economy.md` | propmarket, economy, households, plus draws and main bounds in 15 other files | 33 | (first pass) |
| `finance-and-rest.md` | proforma, facility, fund, streetLoans, reputation, syndicate, raise, waterfall, rivalDebt, amortize, pricing, space, jv, leasehold, industries, industryData, peers, supply, loanbook, products, buybox, capplan, books, standing, plus every remaining engine file | 22 | (first pass, main at 07ddca62) |

Counts are table rows, and one row can cover several lines. The auditors read
code; they did not run it. "Binds" means the code's comments or arithmetic
say so, until `tools/rails.mjs` measures it.

**Coverage.** Every `src/engine/*.ts` file is now in at least one table's
scope. `finance-and-rest.md` covers the finance files and the rest, and lists
the readout, plumbing and geometry files it read and found to hold no draws and
no load-bearing economic bounds. tenantBooks.ts's ~37 bounds (leasing.md rated
only its draws) were not read line by line.

## Fixed in this PR

- **Opening dearness** (`market.ts` `initEcon`). The seeded dearness draw
  (σ 0.20) and the per-class opening-q draw (σ 0.15) are gone. The opening
  Tobin's q is the town's own: `openingTobinQ`, from its vacant-land share.
  It is calibrated to Glaeser–Gyourko–Saks 2005 and Saiz 2010: q ≈ 1 where
  land is plentiful, about 1.8 at Metropolis build-out. q is struck at
  long-run cap rates, and the history's actual rates then move values, not
  rents. The price level (units only) stays a draw, `openingPriceLevel`.
  The change also stops the solver reading its own rent moves as developer
  momentum against a stale `rentExp`.

## Fixed: tenants answer from a stored reservation (queue items 3 and 4, in part)

- **Counters, walks and counter-backs** (`leasing.ts` `tenantAnswer`). Each
  letter stores the tenant's reservation (`LOI.resNE`), drawn once with the
  firm from its own options (`offerForPlayer`'s `res`). A counter is taken
  when it clears it, countered back once at the middle of the positions or
  the reservation, and walked when the tenant has nothing left to give. The
  logit, the walk slope and the counter-back die are gone, and with them
  `TENANT_SWITCH`, `RENEWAL_STICK` and `tenantIndifferenceMult`.
- **TI and free rent** (`letterTerms`, `fitOutPsf`). New, expansion and
  renewal letters: allowance = the fit-out the space needs (the band's middle,
  shell or refresh), free months = the rest of the package by the street's
  `freeMonthsFor`. Expansion rent comes from the firm's own options; renewal
  rent splits the tenant's stay surplus (Nash) instead of a credit discount,
  a trade multiplier on rails and a 0.6 floor; the renewal bump die is gone.
- **Whether a tenant renews** (Rust, 2026-12-22): fixed. The roll and
  `renewalIntent`'s six factors and clamp are gone. The tenant compares its
  space with its broker's shortlist, as the street's firms do
  (`renewal_for_player`), and service is priced into what the space is worth
  to it at what it costs to give (`service_worth_psf`).
- **What a tenant weighs** (2026-12-25). An office move costs its removal and the
  years of the old fit-out it throws away, not its whole bill on the first lease
  (#2032). A growing tenant of the player's may take all the empty floor beside it;
  `supportable_occ` had kept up to 30% of an address empty there, in the player's
  buildings alone (#2035).
- **Companies under 2,000 feet** (2026-12-25, #2018). The floor every new company
  was founded at is gone where a small place stands empty: their sizes are the
  Census's own from there up.
- **Not fixed, unsourced:** `RENT_Q`, how far a month's rent is taken to drift,
  which sets how much the rent index moves; `RAISE`, the 6% a landlord adds to its
  ask at each letting at its price (`tenantmkt.rs`).

## Fixed: owners and bidders price from one valuation dispersion (queue items 5 and 10, in part)

- **One sourced number.** `VALUATION_SD` (competitorTraits.ts) = 6%, the
  measured dispersion of independent valuations of one property (Crosby,
  Lavers & Murdoch 1998; IPF/MSCI valuation-versus-price reports).
- **Sealed-bid shading** (`propmarket.ts` SHADE) is the first-price
  equilibrium for that dispersion, sqrt(3) x 6% / n: 0.104 for a lone bidder,
  where it was 0.10 asserted.
- **A committee's valuation error** (`misreadShare`) is a share of value with
  that standard deviation at middling underwriting, not +/-1.5 points of yield
  (about +/-25% of value). rivals.ts (another owner) still reads `misreadPp`.
- **Off-market owners** (`actions.ts`). An owner that quotes stores its floor
  (`Approach.reserve`) and opens over it by OWNER_ROOM = sqrt(3) x 6% (the
  seller's best posted price over a buyer spread by that dispersion), wider
  for a stale valuation. A bid or counter at or over the floor is taken;
  within a room under it the owner holds or comes back once at the middle;
  further under, it ends talks. The blind bid draws the number within a room
  and ends past two rooms or on the third bid. The four rolls are gone; the
  panel's odds (`counterTakeOdds`) are now the player's own uncertainty about
  the owner's room.

## Already fixed on main (found by the first pass, gone by the second)

- the 45% city-vacancy cap;
- construction starts as a share of stock × a die;
- the monthly land-index formula and its die;
- monthly rent and cap dice where the tape was thin;
- the street-lease rent noise;
- `bumpLand`'s ratchet;
- listed sellers' acceptance, now a floor plus a rival-bid test instead of a
  re-rolled probability;
- bank closure, now a regulatory rule instead of a roll;
- rival default losses, now settled loan by loan at a market forced-sale
  price.

## The pattern that remains

The model often already computes the answer, then decides the outcome with a
roll that ignores it:

- **Tenants:** counters, walks and renewals are each a fresh probability.
- **Off-market owners:** accept, counter and blind-bid by roll against a
  reserve that is already computed.
- **The player's letters:** TI and free rent are dice, while the street solves
  the same quantities from net effective rent (one quantity, two answers).

The fix each time: draw the private value once (*who* the counterparty is is
EXOGENOUS), then make the outcome a comparison against it.

## Fix queue (highest value first; one PR each)

Each PR must re-run `pnpm conserve` and `pnpm baseline:check`, compare against
a control on main, and say in the commit why the standing numbers moved.

1. ~~**Land price is a label.**~~ Fixed (the "Land:" PR, 2026-11-20). The
   texture floor is gone: a vacant lot's price is the income approach (the
   builder's residual where it would build now; otherwise the holder's
   option, struck net of the tax the wait costs, plus the car park it earns
   until then) reconciled with the district's comparable land sales per foot
   of zoned envelope (`comps.ts` tickLandComps → `econ.landComps`), weighted
   by credibility (`LAND_CREDIBILITY`). The generator's stamp only seeds the
   opening as one district's worth of comps that ages out. `holderCapitulation`,
   the district `landAdj` pull and its [0.25, 4] clamp, and the variance
   x1.22 are removed; `queueFactor`'s take-up counts the stock wearing out
   (occupied / 55 years), so a town with no net take-up no longer zeroes.
2. **Rivals: one cash pot and firm-wide death.** On a 20-month arrears clock
   every building goes back to the lenders (`rivals.ts` ~5011–5022,
   5554–5612). Opening firms have no uncalled capital and 6–16% cash (~1694).
   The reserve and payout constants are tuned (~5102, 5147). → Asset-level
   non-recourse SPVs, real commitments and reserves.
3. **TI and free rent on the player's letters are dice** (`leasing.ts`
   ~2433, 2443, 2028, 2162). → The street's net-effective rule, one answer.
4. ~~**Tenant acceptance and renewal rolls.**~~ Fixed: a stored reservation
   rent and a comparison (see above).
5. **Off-market owner rolls** (`actions.ts` ~2244–2258, 2327, 2407–2423).
6. **Opening vacancy × d(0.88, 1.12), pinned 2–40%** (`regime.ts` ~211). The
   exact example in CLAUDE.md.
7. **The credit index's 0.4 floor plus a ±1.2-point monthly die**
   (`market.ts` ~1790).
8. **The looking-pool cap with a 25% bleed deletes excess demand**
   (`market.ts` ~4479). It is the first suspect for apartment rents doubling
   in real terms in every playthrough seed.
9. **Town-centre drift and noise picked for when the centre shows**
   (`demand.ts` ~163–261); the ±16 cap binds in long games.
10. **Households and firm-credit fakes** (`propmarket-economy.md`):
    - the job-fill rate is held fixed because the elastic version "ran away"
      (`households.ts` ~447);
    - the renewal rent floor of rent × 0.97 (~3755);
    - an in-migration form with a min(1) cap (~3144);
    - the firm credit gate is shut below a credit index of 0.5 (`economy.ts`
      ~1464);
    - an unsourced 10% shade on every sealed bid (`propmarket.ts` ~118);
    - a ±1.5pp valuation error in every bid (~307).
11. **Smaller items:**
    - the exit valves and build-to-suit arrivals on fixed asserted schedules;
    - the private-rescue arrears reduced by two months by assertion
      (`privateCredit.ts` ~342);
    - the 2.50 cap on `devPencils` that the opening solve skips on
      (dense-town flats).

12. **Finance and pro forma fakes** (`finance-and-rest.md`):
    - the land carry rate is an unsourced 12% under every land residual
      (`proforma.ts` ~880). It belongs with item 1;
    - new-build TI and commissions are fixed sheets, and fit-out may be charged
      twice on an already-effective rent (`proforma.ts` ~1152, 1161);
    - a private holder's cash is capped at asserted months of CFADS, which
      times most of the town's mortgage defaults (`ownership.ts` ~433, enforced
      at `streetLoans.ts` ~358);
    - the reputation machine is a hand-scored record, a forced grading curve
      and a scale multiplier, and it sets every firm's outside equity
      (`reputation.ts` ~61, 426-452, 518, 640);
    - the lease-up deficit integrates an asserted power curve against an
      exponential clock (`proforma.ts` ~887);
    - the ground-floor retail gate (`proforma.ts` ~525, 573);
    - a fixed rate-cap premium (`amortize.ts` ~65);
    - the opening mortgage book is backdated at today's coupon
      (`streetLoans.ts` ~131, `rivalDebt.ts` ~406);
    - the balloon extension rule (`streetLoans.ts` ~428);
    - the developer's belief clamps (`proforma.ts` ~776, 803).

## Keep (EXOGENOUS) — needs sourcing, not removal

National rate and inflation shocks, industry fortunes, black swans, which
firm or tenant turns up, and a firm's luck. Each should cite the real-world
distribution it is sized from. Several do not yet; see the EXOGENOUS rows in
each table.
