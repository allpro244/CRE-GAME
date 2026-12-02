# Handoff — rents by asset class collapse in unrealistic ways

**Owner, 2026-12-02:** *"I noticed that some rents for asset classes drop
drastically in unrealistic ways. Can you do 5 50-year runs, track each asset
class's rent and vacancy, and figure out what's going on?"*

Read `CLAUDE.md` first. Realism outranks everything, and no number may be
tuned to make a chart look right. The job is to **find the mechanism** that
makes a rent fall, then decide whether that fall is real or a fault. Fix it
only if it is a fault, and fix it upstream.

## The case in hand

The owner played one game to about year 22 in a large city (~370,000 people).
Their screenshot of the apartment market showed:

| | Value |
|---|---|
| Asking rent | about $6/sf |
| Effective rent | about $2/sf |
| Cap rate | 2.05% |
| Vacancy | 10.4% |
| Leases coming due | 53 buildings, 1.1M sf |
| Retail vacancy | 25% |

**Their save is lost.** In two smaller towns over 22 years, I (the previous
agent) did not reproduce it: apartment rents ended 2.1–2.4× the opening
rent, with vacancy near 5%.

Three things in that screenshot are suspicious on their face:
- **Effective rent at a third of asking.** Concessions that large do not
  happen in life outside a crisis. Suspects: free months now sit outside the
  term (PR #902), the renewal free-rent share, and TI amortized into effective
  rent.
- **A 2% cap rate next to collapsing rents.** Prices did not follow income
  down, or the cap is computed on a different rent than the one shown.
- **Retail at 25% vacancy**, at the same time.

## The task

1. **Five 50-year runs, nobody playing.**
   - Use five different seeds.
   - Use at least one LARGE city if a generator setting gives one. The owner's
     city was big, and the small test town may never reach the state that
     breaks.
   - Use `loadCity` in `test/city.mjs` and check whether it takes a size or
     city index. A city near 370k people is the target.
   - Resurrect on game over: `if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }`.
   - A run with no player is ~600 months at ~1 s a month, so ~10 min each.
     Run them in parallel in the background.
2. **Record monthly, for each class** (office, retail, multifamily,
   industrial):
   - The rent index: `g.econ.rentIdx[k]`.
   - City vacancy: `g.econ.cityVac[k]`.
   - Cap rate: `g.econ.capRate[k]`.
   - Stock: `g.econ.stock[k]`.
   - The policy rate and economic phase: `g.econ.indexRate`, `g.econ.phase`.
   - Employment: `g.econ.employIdx`.
   - **The rents actually signed:** asking, net effective, free months and TI
     on new leases and renewals that month. Read them from the lease and comp
     records (`g.comps`; the `autoSign`/lease news in `leasing.ts`;
     `streetRolls.ts` for street renewals).
   - The index and the signed rents can disagree. If they do, that is a
     finding in itself.
   - `test/stats.mjs` already reads most of these, so copy its loop.
3. **Find every drop.**
   - A drop is a fall of more than 25% in a class's real rent within 3 years,
     or effective rent under half of asking.
   - For each drop, write down what happened in the 24 months before it:
     - stock delivered;
     - jobs and employment;
     - rate moves;
     - foreclosures and short sales;
     - which firms were cutting rents;
     - concession sizes.
4. **Trace the cause to the code.**
   - Rents are set and moved in `src/engine/tenantMarket.ts` (`leaseShape`,
     `reviewAskByPatience`), `leasing.ts` (letters, counters, `rentForNE`),
     `streetRolls.ts` (street renewals) and `value.ts` (`marketRentPsfYr`).
   - Demand is in `households.ts` (apartments: renters vs owners, `own`,
     `ownTaste`, move rates) and the employment model.
   - Supply is `dev.ts` (builders) and `rivals.ts`.
   - Classify each drop:
     - **Real.** A supply glut or a demand shock that the agents produced
       honestly. Not a bug: say so with the numbers.
     - **Mechanism fault.** Example: a feedback loop where a lower asking rent
       lowers the comps, which lowers the next ask, with no floor from
       holding costs or owners' reservation rents.
     - **Bookkeeping fault.** Example: effective rent computed wrongly, the
       free months counted twice, or the index and the signed rents diverging.
5. **Write up findings** in this file under a new "Findings" heading, then fix
   each real fault in its own small PR. Re-run the five seeds after each fix
   and show before and after.

## Leads I would check first

- **Effective vs asking.**
  - Free rent now sits outside the term (PR #902): a 5-year lease with 5 free
    months is 65 months. Check that net effective divides by the right number
    of months and does not count the free months twice.
  - Check renewal concessions (`renewalRefreshShare`) on top of that.
- **Apartment demand.**
  - Ownership vs renting (`households.ts`, OWN_RHO = 0.8, MOVE_OWN_M /
    MOVE_RENT_M) changed recently.
  - If households drift into owning over decades, rental demand falls while
    the stock is still there.
  - Track the renter share over the 50 years.
- **Comps feedback.** Listings now carry `compsPackage`
  (`reviewAskByPatience`, version F). Asks follow the comps, so check whether
  asks can follow the comps down with nothing stopping them.
- **Opening rents.** I checked whether the city starts above market and found
  it did not, but only for year one. Re-check it on a large city.
- **Builders keep delivering into a glut.** Check whether developers
  underwrite on today's rent or on a stale one.

## Rules

- Start from the latest `origin/main`:
  `git fetch origin main && git rev-list --count HEAD..origin/main` must be 0.
  Then run `pnpm engine` before any probe.
- No tuning:
  - Never add a floor, cap or multiplier to hold rents up.
  - If a floor exists in life (an owner will not lease below operating cost
    plus the vacancy carry), model that owner's decision.
- Put the probe in `tools/` (e.g. `tools/rent-collapse.mjs`) so it can be
  re-run. Print one compact table per class per seed: year, rent, vacancy,
  cap, stock, signed NER/asking.
- Land small PRs to main. Run `node test/conserve.mjs` on anything that moves
  money, and `node test/realism.mjs`.
- After each landed fix, rebuild the playable (`pnpm -s package:playable`) and
  send the owner `playable/broadway-and-wall.html`. Talk plainly and briefly.
