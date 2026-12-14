# Lease-up risk: an empty building is not a let one (plan and findings, 2026-12-14)

Owner, 2026-12-14: *"You can pretty much build any office building then sell
at a profit once it's delivered even if it's 0% occupied."* And: *"Isn't there
a risk that should be associated with buying a vacant building? What if you
can't lease it up? What if rents fall? And a fully built, leased office
building … shouldn't there be a good premium put on that?"* And: *"There's
lots of different points of view with different buyers, and therefore it
creates a very dynamic market."*

## What was measured

`tools/mdga/empty-flip.mjs` builds an office on a lot (cash, no loan), never
lets a foot (every letter declined), lists it the month it is delivered and
takes the offer near the ask or before it lapses.

| when | lots | sold empty within a year | price / cash cost (median) | best |
|---|---|---|---|---|
| year 3, seeds 7919 / 12007 (12 floors, not screened) | 4 | 4 | 0.70x | 0.97x |
| year 3 and 10, only schemes the desk clears | 30 | — | no office scheme cleared its hurdle (best 0.85) | — |
| year 20, seed 7919 (best floors, not screened) | 6 | 6 | 1.00x | **1.30x** (hurdle 0.81) |
| year 20, seed 12007 | 6 | 5 | 0.72x | **1.34x** (hurdle 0.92) |

So the flip is not every building, but it is real on the good lots once the
town has grown: an office that does not clear its own development hurdle
sold empty for a third more than it cost, in 17 months. The buyers of the
empty buildings were Garrison Mutual Life, Ovington Mutual Life and Harbour
Employees' Pension Fund — core money — and private operators.

`tools/mdga/lease-risk.mjs` reads the engine's own 20-year history:

| class | income a foot, annual swing (seed 7919 / 12007) | RISK_PRICE x swing, pts | months to let (mean) | realised / forecast | commission to let, share of value |
|---|---|---|---|---|---|
| office | 7.0% / 10.6% | 2.8 / 4.2 | 15 / 17 | 0.98 / 0.82 | 4.0% / 3.6% |
| retail | 6.2% / 5.1% | 2.5 / 2.0 | 5 / 7 | 0.96 / 0.93 | 3.3% / 3.1% |
| industrial | 4.4% / 6.3% | 1.8 / 2.5 | 3 / 5 | 0.97 / 0.92 | 2.6% / 2.4% |
| flats | 5.4% / 16.5% | 2.2 / 6.6 | 2 / 4 | 0.96 / 0.89 | — |

## Why it happens: three faults, each one quantity with two answers

1. **Nobody pays to let the empty space.** The developer's pro forma
   reserves the commission on every open foot (proforma.ts lcPsf), but once
   the building stands every bidder (propmarket.ts valueTo), every firm's
   plan (plans.ts streamOf) and the appraiser's ordinary mark
   (value.ts termAndReversionParts) charged only the rent lost while it lets.
   The first lease-up mark (leaseUpMarkAt) charged a typed fit-out sheet the
   pro forma had already retired as paying the fit-out twice.
2. **Core money buys empty buildings at core returns.** pension_sma,
   core_open_end, reit_nontraded and cross_border carry `lease_up_hold` in
   their buy box, so an empty building drew a pension fund's 2.5-3.5 point
   premium. A core fund's mandate is let property: NCREIF's NFI-ODCE
   inclusion test requires at least 75% of a fund's gross assets in direct
   properties that are at least 75% leased [S: NCREIF Fund Index — Open End
   Diversified Core Equity, inclusion criteria]. An empty building is
   value-add business, priced at value-add returns.
3. **Signed income and hoped-for income carry one risk.** Every reader
   discounts a nine-year lease and an empty floor at the same yield. A
   lease's rent does not move with the market for its term; the market's
   does, by the swing above. The roll-quality spread retired on 2026-11-28
   (value.ts holdingValueParts) was the wrong answer to this — unsourced
   constants on one side of the market — but the question was right.

## The design: what buyers differ on stays, what they all miss is added

Buyers already disagree, and should: their money (firmMind.ts CAPITAL, 14
rows, each with a sourced required return), their rent forecasts (beliefs.ts,
from their own broker's comps; extrapolators and contrarians), their leasing
records (letRecord.ts: a team that lets faster or dearer underwrites the
vacancy that way), and whether they want to occupy (owner_user). None of that
changes. An empty office should draw value-add and opportunity money,
occupiers, and the firms whose own record says they let well — and the most
optimistic of them often wins, which is the winner's curse a real market has.
What they all miss is the same three things, and those are fixed once, as
one law each, shared by every reader (bidders, firms, appraiser, developer).

### PR 1 — the commission to let empty space (this PR)
- proforma.ts `letCommissionPsf`: EXCLUSIVE_FEE on the face rent over the
  market's lease term (the pro forma's own lcPsf, now one function).
- value.ts `letGapCommission`: that, on the gap's feet at the rent the gap is
  valued at. Read by dealView (`fill`), valueTo (deducted when there is
  vacancy), plans.ts streamOf (up front, in proportion to the rent the plan
  lets at), termAndReversionParts and leaseUpMarkAt (replacing the typed
  $32/$22/$5/$7 fit-out and 4.5% x six years).
- Rust: value.rs `let_commission_psf` / `let_gap_commission`, dealview.rs
  `fill`, firmplans.rs stream_of, appraise.rs term_and_reversion; the
  dealViewAll replay compares `fill`.

### PR 2 — core money buys let buildings
- plans.ts buildingGate: a core capital source (pension_sma, core_open_end,
  reit_nontraded, cross_border) has no hold or lease-up plan on a building it
  does not own that is less than 75% leased (NFI-ODCE's stabilised test,
  applied deal by deal). An owner still values what it holds.
- Rust: firmplans.rs building_gate.

### PR 3 — signed income at a lower rate than market income
- The class's income record: econ keeps an exponential memory of the
  annual change in each class's income a foot (effective rent x occupancy),
  the same estimator tickLocBeliefs runs per band, at class level.
- One law, priced at RISK_PRICE (value.ts, sourced: NCREIF's Sharpe ratio):
  contract rent for a lease's remaining term is discounted at the building's
  yield less RISK_PRICE x the class's income swing; everything else (the
  reversion, the empty space) at a yield set so the ORDINARY building — its
  class's stabilised occupancy, leases spread evenly over their term — is
  unchanged. The cap index is struck on ordinary buildings, so the premium
  centres on them, as the location premium does (locRiskTable).
- Measured effect (lease-risk.mjs, both seeds): a building let whole on ten
  years +3% to +8% (office +5% / +7.5%), on three years -0.5% to -1.5%, an
  empty building -1% to -3% before the commission and the mandate.
- Readers: valueTo and plans.ts (the lease leg, rollDurations, gets the
  contract rate), termAndReversionParts (the appraiser, one law), and the
  developer's exit (proforma.ts), so a pre-let or build-to-suit scheme
  pencils better than a spec one, as in life.
- Not in it: a premium on the lease-up clock itself. The first cut (the
  "+clock risk" column in lease-risk.mjs) charged it on the whole building
  forever and is wrong; realised against forecast the clock ran 0.82-0.98x
  with a log spread of 0.13-0.47, and if it is priced it belongs on the
  lease-up years only. Measure again after PR 3.

## Rust

Every function above is already ported (dealview.rs, firmplans.rs, value.rs,
appraise.rs). Each PR changes the TypeScript and the Rust together and proves
them by replay (test/rs-step.mjs on the readers: dealViewAll, valueToAll,
appraiseAll, markAll, planIncome, planUse, holderViewAll, holderFloorAll,
bidAll, tapeAll), as RUST_PORT_PLAN.md's rules require. The port session was
told which files before the work started.

## How to know it worked

- `tools/mdga/empty-flip.mjs` at year 20 on both seeds: the empty flip on a
  scheme that does not clear its hurdle should not clear its cost after
  selling costs; the buyers should be value-add, opportunity, occupier money.
- `tools/exploit-bots.mjs` and `tools/buyer-variety.mjs`: the spread of
  bids on empty buildings should stay wide (different money, records, views).
- `pnpm conserve`, `pnpm mechanism`, and the Rust replays.
