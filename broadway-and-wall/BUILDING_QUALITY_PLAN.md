# Building quality redesign — plan for the owner (2026-12-14)

Owner's ask: "improve this system drastically, make it intuitive, make it have
real causes and effects … how would it be reflected in the real world? What's
the best way to design this system?"

This plan covers the building score, condition, the capital plan and one-off
works as **one system**. It absorbs `CAPEX_WORKS_PLAN.md` (bids, scope levels,
disruption, ranges), which becomes its phase 4.

---

## 1. How the real world does it

Nobody in real estate holds a single "condition" number. Three documents run
the business, and the game should run on the same three:

1. **The property condition assessment (PCA, ASTM E2018).** Every buyer's
   lender orders one. An engineer walks the building system by system (roof,
   envelope, HVAC, electrical, plumbing, elevators, life safety, common
   areas, interiors) and writes for each: **age, expected useful life,
   remaining life, condition, and the cost to fix**, split into *immediate*,
   *short-term* and a *10-12 year reserve table*. Useful-life tables (Fannie
   Mae / Freddie Mac PCA guides, BOMA, RSMeans) give the lives, for example
   roof 20-25 y, chiller 20-25 y, boiler 25-35 y, elevator controls 20-25 y,
   facade sealants 15-20 y, masonry 50+ y, lobby finishes 10-15 y [S~].
2. **The reserve study / capital plan.** The owner's 10-year schedule: what is
   due when, what it costs, how much to set aside each year. Lenders require
   replacement reserves (flats: at least $250/unit/yr, already in
   value.ts:4291; commercial: about $0.15-0.35/sf/yr) [S~].
3. **The broker's building class (BOMA's A/B/C).** Class is **relative to the
   market**, not absolute. It weighs location, the space itself (floor plate,
   ceiling height, column spacing, light), systems, finishes, amenities,
   management and age against the competing stock. A 1985 Class A tower
   becomes Class B when better buildings open, without anything breaking.

**Real causes and effects** the game can model, all physical, no dice:

| cause | effect in life |
|---|---|
| A component passes its useful life | It works worse (a chiller loses capacity, a roof leaks) and costs more to run and patch |
| A roof or facade is left too long | Water damages interiors: the cost spreads to other systems |
| An old plant meets a hot summer | Space runs warm; tenants complain; renewals suffer |
| Facade inspection law (e.g. 5-yearly) | An unsafe facade means a sidewalk shed for months: the building looks worse and the repair is compulsory |
| A big renovation | Triggers code upgrades (sprinklers, accessibility, energy): scope creeps by law |
| New buildings deliver nearby | Your building slides down the class ladder (functional obsolescence) |
| The work itself | Scaffolding, noise and shutdowns during the job: lettings slow, some tenants leave |
| Energy rules / tenant mandates | Old inefficient buildings pay fines or lose tenants with green mandates |
| A buyer's PCA | Every immediate and short-term need comes off the price, dollar for dollar or worse |

---

## 2. What the game does today, and where it falls short

(Measured and read 2026-12-14; value.ts 2677-2860, dev.ts 3615-3745.)

- **Overall score** = location × weight (office 70%) + building × the rest.
  It drives the tenants who come (`scoreDraw`) and the market's rent swing for
  buildings at that score (`scoreRentMult`).
- **Building score** = bones 40 (spec × 40) + condition 35 (one `condIdx`)
  + newness against the city's stock 25.
- **Rent** also multiplies in condition (`condMultAt`) and spec
  (`specRentMult`) **directly**, so condition and spec each reach rent along
  two paths. Not yet measured whether that is double pricing.
- **Condition is one number.** Every job raises it; jobs differ only in size.
- **Service** (`svcIdx`) is seen by tenants but is not in the score.
- **The card** shows the building score (98) and "condition 35/35" next to
  "condition 100 of 100". No overall score, no location, no reasons.

What it cannot express: *which* part of the building is tired, *why* rent is
lower, *what happens if you wait*, or *what a job will change*.

---

## 3. The design

### 3.1 The building is made of parts (components)

Each building gets six component groups. Each part has an **install month**
and a **useful life**, and its condition is computed from its age, its
spec and the wear the capital plan has (or has not) paid for. No new random
numbers: everything comes from age, spec, use and money spent.

| part | what it is | life (std spec) [S~] | what it moves |
|---|---|---|---|
| **Structure & space** ("bones") | frame, floor-to-floor height, plate, column grid, windows | permanent (100 y+) | space quality: rent, which tenants can use it |
| **Envelope** | facade, windows' seals, roof | roof 25 y, facade 35 y | appearance; protects every other part (leaks) |
| **Plant** | HVAC, boilers/chiller, electrical | 25 y | comfort, reliability, operating cost, energy |
| **Vertical transport** | lifts (≥ 4 floors only) | 25 y | waiting times, tall buildings only |
| **Common areas** | lobby, corridors, restrooms, amenities | 15 y | first impression: tenant pull |
| **Tenant space** | fit-outs, suite by suite | 10-15 y, reset at each new lease (TI) | lets faster, affects rent per lease |

Spec sets each part's life and quality ceiling: a Value roof lasts ~20 years
and a Trophy one ~30 (matching `specWearMult` today). Age past useful life
makes the part go off faster.

**Knock-on damage, the key cause and effect:** an envelope past its life
speeds the wear on plant, common areas and tenant space (water gets in). That
is how deferred maintenance compounds in life, and it replaces a flat "worn"
penalty with a chain the player can see.

### 3.2 What the tenant sees: five readings, one score

Tenants (and brokers) do not see components. They see readings. Each reading
is 0-100, derived from the parts, and is labelled in plain words:

| reading | made of | how a broker says it |
|---|---|---|
| **Location** | the lot's demand (retail: foot traffic) | "the address" |
| **Space** | bones: plate, height, grid, light | "the floors work" |
| **Systems** | plant + lifts: comfort, reliability | "the building works" |
| **Presentation** | envelope look + common areas | "first impression" |
| **Service** | management (`svcIdx`, exists) | "the landlord" |

and **Standing**: how the building compares with the competing stock in
its use and submarket (today's 25-point newness, widened to compare readings,
not just age). Standing is what makes the class letter relative, as BOMA's is.

**Overall score = weighted sum of the five readings + standing.** The weights
are per use (offices care about systems and lifts; flats about presentation
and service; industrial about space; retail about location) and are set from
hedonic rent studies, cited, not tuned. Location keeps its large share.

**The letter** (Trophy / A / B / C) is read from where the building ranks
among its competitors, not from a fixed cutoff, so it slides as the city
builds.

### 3.3 Money follows the score, along ONE path

Rule: **every rent, draw and value effect of quality goes through the overall
score.** The direct `condMultAt` and `specRentMult` multipliers are removed or
folded in, so nothing is priced twice. Before this lands we measure
the double counting today (a probe holding everything else fixed). The rent
premium per score point is calibrated to the class spreads already cited in
value.ts (Class A over B ~25% raw, 10-20% holding location fixed).

Effects by reading (all mechanisms that exist or are small additions):

| reading | rent | tenant pull | renewals | opex | value |
|---|---|---|---|---|---|
| Space | ✓ | ✓ (which tenants fit) | | | ✓ |
| Systems | ✓ | ✓ | ✓ (complaints) | ✓ (old plant costs more) | ✓ |
| Presentation | ✓ | ✓✓ | | | ✓ |
| Service | ✓ | ✓ | ✓✓ | ✓ (cost of service) | |
| Standing | ✓ | ✓ | | | ✓ (cap rate) |

Plus three money effects outside the score, each real:
- **Buyers' PCA**: `catchUpCapex` becomes the sum of overdue and near-due
  parts. A buyer deducts it. Selling a tired building costs you.
- **Lenders' reserves**: a loan requires a monthly reserve sized to the
  reserve table; the funds are yours but locked.
- **Operating cost**: old plant costs more to run and patch, by its age, not
  a fixed ×0.82.

### 3.4 Events with real causes (no dice on the outcome)

- **Weather**: an outside-world hot or cold spell (exogenous draw, allowed,
  sized from climate data) meets each building's plant **capacity**, which
  falls with age. A shortfall is computed, not rolled: space runs warm, the
  Systems reading drops for the season, and renewals due then feel it.
  (swans.ts holds outside shocks; weather may need adding.)
- **Facade inspection**: every five years by law. An envelope past a set
  condition fails: a sidewalk shed goes up (Presentation drops) until the
  repair is done, and the repair is compulsory within a deadline.
- **Code trigger**: a job above a share of the building's value requires
  sprinklers, accessibility and energy upgrades: the bid shows it.
- **Water damage**: an envelope past its life spreads wear (3.1).
- **Obsolescence**: new deliveries in your submarket lower your Standing:
  the card names the building that did it.

### 3.5 The player's controls

1. **The capital plan becomes the reserve study.** A 10-year table, part by
   part: year due, cost, and what slips if you skip it. The plan level
   (Defer / Fund / Reposition, today's OPS_PLAN) decides how much of the
   table is paid automatically, at what scope.
2. **Works on a part** (from `CAPEX_WORKS_PLAN.md`): pick a part, a scope
   (Patch / Replace / Upgrade), get contractor bids (contractors.ts), choose
   phased or fast-track, see the effect band on each reading and on rent,
   opex and value, then start.
3. **Upgrade the bones (rare, big):** a repositioning that re-skins, adds lifts
   or raises the space spec one tier. Costly, long, triggers code work. The
   only way to change spec short of a rebuild.
4. **Service level** (exists) feeds the Service reading.
5. **Fit-out policy:** spec suites on vacant space, or TI per lease.

### 3.6 The card (intuitive by design)

```
Overall 81  · Class A (3rd of 14 offices in Midtown)
 Location     ████████░░ 84   the address
 Space        ███████░░░ 72   Trophy bones, 22k sf plates
 Systems      █████░░░░░ 55   chiller 24 of 25 yrs ⚠
 Presentation ████████░░ 80   lobby redone 2031
 Service      ███████░░░ 70   standard
 Standing     ██████░░░░ 63   2 newer towers since 2030

Parts  (age / life · condition · due · cost)
 Roof        18/25  ●●●○  2038  $1.2M   [Work]
 Facade      30/35  ●●○○  2035  $4.0M   [Work]  inspection 2036
 Plant       24/25  ●○○○  now   $3.1M   [Work]  heat risk this summer
 Lifts       12/25  ●●●●  2047  $2.2M
 Lobby        4/15  ●●●●  2042  $0.9M
```

Every row explains itself and says what it moves. Hovering a work shows the
readings it changes ("Plant: Systems 55 → 82, opex −$0.40/sf, rent +4-7%").
One unit everywhere: readings and parts are 0-100; no "35/35".

---

## 4. Parity, speed, saves

- **Firms run the same parts and readings** (`plans.ts repositionWork`,
  `rivals.ts repositionDeed`, street holders' `deedCond`). Street buildings
  carry install months too; no player-only rule.
- **Speed:** a part is an install month and a spent-wear number (two numbers,
  six parts). Readings are computed on read and memoised by month, like
  `buildingScoreOf`. The probe `tools/start-probe.mjs` and a 20-year
  timing run before and after; budget: no measurable slowdown per month.
- **Rust port:** pure functions on plain data, so it ports cleanly
  (RUST_PORT_PLAN.md).
- **Old saves:** each part's age is set from the building's age and its
  `condIdx` (a worn building gets older parts), so a save opens with the same
  overall score within a point.

---

## 5. PRs in order (small, each to main)

**Phase 1: see it (UI only, no engine change)**
1. Score breakdown card: overall, location, building and its three parts,
   one unit, with plain-word reasons. Fix "100/100 vs 35/35".
2. Truthful work blurbs and due/fresh states (CAPEX_WORKS_PLAN PR 1).

**Phase 2: measure before rebuilding**
3. Probe: does rent price condition and spec twice? (`tools/score-paths.mjs`,
   seconds). Report to the owner, then decide 3.3.
4. Probe: weights of each reading against rent in the city's own stock.

**Phase 3: the parts**
5. Data: parts with install months, saves migrated; condIdx computed from
   parts (no behaviour change yet: same number, new source).
6. Wear per part by life and spec; knock-on water damage.
7. Readings (Space, Systems, Presentation, Service, Standing) and the new
   overall score; one rent path (3.3). `pnpm baseline:check` report.
8. Opex from plant age (replaces systems ×0.82). `pnpm conserve`.
9. PCA from parts: buyers' deduction, lenders' reserves. `pnpm conserve`,
   `pnpm money-audit`.

**Phase 4: control (the works plan)**
10. Works per part, scope levels, contractor bids, phased / fast-track,
    effect bands. `mleg` legs.
11. Capital plan as the reserve study table.
12. Bones upgrade (repositioning) with code triggers.

**Phase 5: events**
13. Facade inspection and sidewalk shed.
14. Weather against plant capacity (needs an outside-world weather shock).
15. Obsolescence named on the card.

## 6. How we will know it works

- Each PR: targeted test plus the ~35 s CI smoke.
- `pnpm conserve` / `pnpm money-audit` on every money PR (8, 9, 10).
- `pnpm mechanism --check`: no new coins; every life and cost sourced.
- `pnpm baseline:check` on 7: rents, vacancy and values move only where
  intended, and each move is explained.
- `tools/firm-variety.mjs`: firms differ in how they keep buildings
  (a value fund defers; a core fund funds), each by its own reasoning.
- A playtest question list for the owner: can you tell, from the card alone,
  why a building lets slowly and what to do about it?

## 7. Decisions for the owner

1. Six parts, or fewer (merge lifts into plant; tenant space later)?
2. One rent path through the score (3.3): approve the measurement first?
3. Facade inspection law and code triggers: in, or too much detail?
4. Weather against plant: in phase 5, or drop?
