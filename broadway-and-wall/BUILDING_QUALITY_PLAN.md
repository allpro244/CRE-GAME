# Building quality redesign — plan for the owner (2026-12-14, second pass)

Owner's ask: make building quality drastically better, intuitive, with real
causes and effects; say what exists, what is easy, what is hard, what is too
complicated, what deserves simplicity and what deserves dynamics. Not married
to the current service or capital plan.

Absorbs `CAPEX_WORKS_PLAN.md`. The first pass of this plan (six parts, six
readings, weather, facade law) was cut down in this pass; the cuts and why
are in §3.

---

## 1. What exists today (read from the code, 2026-12-14)

| piece | what it does | where |
|---|---|---|
| **Overall score** | location (55-80% by use) + building score; drives tenant pull (`scoreDraw`) and the market's rent swing by score band | value.ts `overallScore`, bands.ts |
| **Building score** | bones 40 (spec) + condition 35 + newness vs the city's stock 25; letter Trophy/A/B/C by fixed cutoffs | value.ts `buildingScore` |
| **Condition** | one number `condIdx` 0-1; wears monthly by class, age and spec; capped by a ceiling that falls with age | value.ts `condWear`, `condCeiling` |
| **Spec (bones)** | 4 tiers; sets build cost, rent, opening condition, ceiling, wear speed | value.ts `BUILD_TIERS` |
| **Capital plan** | a dial: Defer / Fund / Reposition. Spends 1.2%/yr of value × 0/1/1.8, puts back 0/1.15/1.75 × the month's wear | types.ts `OPS_PLAN`, `CAP_PLAN_RATE` |
| **One-off works** | lobby / systems / facade: flat $/sf, fixed condition lift, cycle 15/25/35 y; systems also cuts opex ×0.82 forever | dev.ts `PROGRAMS` |
| **Service** | Lean / Market / Institutional; moves controllable opex; `svcIdx` drifts to its aim over ~3 years; read by renewals only | types.ts `OPS_SERVICE`, leasing.ts `renewalIntent` |
| **Renewals** | street odds at the overall score, then × service and × condition again | leasing.ts `renewalIntent` |
| **Buyers' deduction** | `catchUpCapex`: cost to bring a worn building back to standard comes off bids | dev.ts, propmarket.ts, offmarket.ts |
| **Contractors** | real GCs with backlogs, bonding, markups, failure; bid on **new builds only** | contractors.ts |
| **Gut renovation** | $/sf, building dark, only under 35% let | dev.ts |
| **Tenant fit-outs (TI)** | per lease | proforma.ts, leasing |
| **Street buildings** | one condition number per deed (`deedCond`), budgets on the whole book | types.ts, rivalLedger.ts |
| **Outside shocks** | economic level events only (an industry arrives or leaves) | swans.ts |

**Not in the game:** weather or climate, inspection laws, building codes,
energy rules, separate building parts, contractor bids on works, disruption
during works, a forward schedule of what is due.

**What is wrong today:**
- Condition is one number, so every job does the same thing in a different size.
- Condition reaches rent twice (direct multiplier and through the score) and
  renewals twice (`fCond` and through the score). Spec reaches rent twice too.
  Not yet measured whether that is double pricing.
- The capital plan dial and the works overlap: both "put condition back", one
  by a judgement multiplier ([K], no source), one by a fixed lift.
- Service is a good mechanic but invisible in the score.
- The card shows the building score, not the overall score, and two scales
  for condition.

---

## 2. The test for every piece

> **Simple where the player decides; dynamic where the world answers.**

The player should face a few clear choices, each with a visible price and a
visible effect. The richness belongs in how the world responds (markets,
contractors, tenants, buyers), because that is where the engine is already
strong and where "real cause and effect" comes from.

A piece earns complexity only if (a) the player can see why it happened,
(b) the player can do something about it, and (c) it changes a decision.

---

## 3. Sorted: easy, hard, too complicated

### Easy (reuses what exists; days, not weeks)
- **Score breakdown card**: overall = location + building (bones, condition,
  newness) and service beside it. All numbers exist. UI only.
- **Truthful work effects**: compute each job's effect for this building.
- **Four parts instead of one condition**: Roof, Facade, Mechanicals
  (HVAC, lifts, electrical), Lobby. Three map onto today's works (facade,
  systems, lobby); roof is the one new job.
  Each part is an install month plus wear; condition = their weighted mix,
  so every reader of `condIdx` keeps working.
- **Due dates**: each part's age against its life gives "due 2038".
- **Buyers' deduction from parts**: `catchUpCapex` summed from overdue parts.
- **Opex from plant age**: replace systems ×0.82-forever with plant age.

### Medium (real work, high value)
- **Knock-on wear**: an overdue shell makes interiors and plant wear faster
  (water). One multiplier on wear, visible as "shell overdue: interiors
  wearing 1.5× faster".
- **Standing names its cause**: "2 newer offices delivered in this district
  since 2030". The stock vintage already exists.

### Not doing (owner, 2026-12-14)
Contractor bids on works (price stays a set $/sf × the cost index);
changing how rent or renewals read quality; disruption while a job runs; weather; bones upgrades; parts for every street
building; six parts / six readings; facade law and code triggers; several
choices per job; the Defer / Fund / Reposition dial.

### Hard (expensive, uncertain payoff)
- **Weather against plant**: no climate model exists. Needs a seasonal
  weather shock, plant capacity by age, and a comfort model. **Drop.** Plant
  age already shows up in opex, renewals and buyers' deductions.
- **Bones upgrade** (re-skin, add lifts, raise the spec tier): touches spec,
  which feeds cost, ceiling, wear and rent. **Later, if at all.**
- **Every street building with parts**: thousands of deeds; memory and speed.
  **Street keeps one number**; parts are derived from age and that number the
  day a deed is bought. Firms' own holdings get parts (they run works).

### Too complicated for what it adds
- **Six parts and six weighted readings**: each weight is a judgement number,
  and the player cannot hold six bars in their head. Three parts, one score.
- **Facade inspection law and code triggers**: real, but they are compulsory
  chores, not decisions. **Skip** (maybe a facade inspection later as flavour).
- **Scope levels × phased/fast-track × contractor choice at once**: too many
  knobs on one button. One button: replace the part, at the set price.
- **The capital plan dial as it is**: three abstract settings with [K] spend
  and lift multipliers, overlapping the works. **Replace** (below).

---

## 4. The design

### 4.1 The score: one number tenants shop on, every line out of 100
```
Overall 81 · Class A                         what tenants shop on
  Location    84  × 70%   the address
  Building    74  × 30%
    Bones       95  × 40%   Trophy build: plates, height, structure (permanent)
    Condition   63  × 35%   the four parts below, averaged
    Newness     56  × 25%   built 2004; the city's average office is 1979

    Roof         72  (15%)   18 of 25 years, due 2038
    Facade       80  (25%)   12 of 35 years, due 2059
    Mechanicals  30  (35%)   24 of 25 years, due now ⚠
    Lobby        85  (25%)    4 of 15 years, due 2042

Service  Market · 70/100  (your current tenants feel it at renewal; not in the score)
```
- **Every line is 0-100**, and its weight is shown beside it. The arithmetic
  is today's (bones 40, condition 35, newness 25 points are the same thing
  as 0-100 × 40/35/25%), so no number in the game moves.
- **Newness** (was "standing", today's `competitiveness`): how new the
  building is against the city's average building of its type. A new one
  reads ~96, one of average age 50, one a generation older ~12. It falls as
  you age and as new buildings open; works do not change it.
- **Service is not in the score.** A tenant shopping for space cannot see how
  well you run the place; the tenants already in it can. So it stays where
  it acts today: renewals. The card says so in one line.

### 4.2 Condition: four parts, each scored 0-100
| part | life (std spec) [S~] | weight in condition [K] | what else it does |
|---|---|---|---|
| **Roof** | 25 y | 15% (tenants rarely see it) | past its life, it leaks: the other three wear faster |
| **Facade** | 35 y | 25% | the street's first look |
| **Mechanicals** (HVAC, lifts, electrical) | 25 y | 35% | operating cost rises with its age |
| **Lobby** (and common areas) | 15 y | 25% | the visitor's first look |

- Each part loses points as it ages, faster past its life and faster with
  Defer; lives scale with build quality (Value shorter, Trophy longer).
- **Condition = the weighted average of the four.** The rest of the engine
  keeps reading one condition number (`condIdx`), so rent and renewals
  are unchanged, as decided.
- **Roof and facade are condition, not bones.** Bones are what you cannot
  replace without rebuilding (floor height, plate, structure, spec). A roof
  and a facade wear out and get replaced on a cycle, which is condition.
  (A gut renovation already lifts the bones part-way, sim.ts; unchanged.)
- **Prices stay simple** (set $/sf × the cost index), one per part. Roof is
  new: priced per foot of **roof** (the footprint), so it is cheap on a
  tower and a big share on a warehouse, as in life [S~ to source].

### 4.3 Upkeep replaces the capital plan dial
Two settings, one meaning each:
- **Maintain** (default): routine upkeep, priced as today's Fund at
  `CAP_PLAN_RATE` (sourced). Parts age at their normal rate.
- **Defer**: no upkeep; parts age faster; cash today. For a flip or a
  building you will knock down.

**Reposition is removed**: putting quality back is what works are for, and
works now have due dates and visible effects. One way to do each thing.

Optional: **Auto-replace when due** (off by default): the part is replaced
the month it falls due, at the usual price.

### 4.4 Works: replace a part
Pick a part → the card shows its price and its effect on the score, rent,
opex and what a buyer would pay → start → the part is new when the job ends.

**Price stays as it is today (owner, 2026-12-14):** a set cost per square
foot for each part × the city's construction cost index (`programCost`). It
already rises in a boom and falls in a slump through the index. No bids, no
contractor choice. No dice.

### 4.5 Service: keep it, make it seen
It is already a clean decision with a real effect (renewals) and a real cost
(opex). Changes: show it in the score card; show "tenants rate it 70, moving
to 90 by 2034"; source its numbers if a source exists ([K] today).

### 4.7 Rent and renewals: unchanged (owner, 2026-12-14)
Rent already prices condition and spec once (the band swing in
`scoreRentMult` is the market's cycle by quality tier, not a second premium;
read from the code). Renewals keep reading condition as they do today. No
change to either.

### 4.6 The 10-year schedule (what the capital plan becomes on screen)
A table: each part, due year, likely cost at today's prices, and what
skipping does. Total by year. This is the reserve study, and it is computed
from the parts; no new numbers.

---

## 5. What the player manages, in the end
1. **One setting per building**: Maintain or Defer (and Service level).
2. **One action**: replace a part, when the card says it is due or when the
   market makes it pay.
3. **One reading**: the score card says what the building is, why, and what
   each fix would change.

Everything else (the cost index, knock-on wear, competitors delivering,
buyers' deductions, tenants renewing) is the world answering.

---

## 6. PRs in order (small, each to main)

**Phase 1: see it (UI only)**
1. Score card: overall, location, building (bones, condition, newness), every
   line 0-100 with its weight; service beside it.
2. Truthful work effects and due/fresh states on today's works.

**Phase 2: four parts**
3. Four parts (install month, wear) on owned holdings; `condIdx` computed
   from them; saves migrated so the score is unchanged within a point.
4. Lives by spec; due dates; buyers' deduction from parts. `pnpm conserve`.
5. Opex from plant age (removes ×0.82 forever). `pnpm conserve`.
6. Upkeep: Maintain / Defer; Reposition removed; firms moved to the same.
7. Knock-on wear from an overdue roof.

**Phase 3: works and schedule**
8. Works replace a part, priced as today; effect shown before you start.
9. 10-year schedule table; optional auto-replace.

**Phase 4: polish**
10. Newness names the buildings that lowered it.

**Phase 5: build grades per part (owner approved the idea, 2026-12-14)**
11. A grade (Value / Standard / Premium / Trophy) for **Bones** and for each of
    Roof, Facade, Mechanicals and Lobby, chosen in the build studio.
12. The four tiers stay as one-click presets with their current names (the
    owner rejected tenant-type names: which tenants pay most changes with
    the times). A preset sets all five grades; "Custom" lets you mix.
13. Replacing a part: **like-for-like by default**, or one grade up/down
    (the only way to raise a building's quality short of a gut).
14. Buyers, lenders and firms read the grades the same way (parity).

**How the pricing works, and why it stays dynamic.** Nothing about cost is
set once:
- **Each part's cost** = its share of hard cost (structure, envelope,
  mechanical/electrical, interiors; RSMeans / cost-consultant splits [S~ to
  source]) × its grade's cost multiplier × **today's construction cost
  index** (wages, materials, crew load: rises in a boom, falls in a slump).
  The same formula prices a replacement years later, at that year's index.
- **The presets cost what the tiers cost today**: the part multipliers are
  set so that "all Premium" adds up to today's Premium (+16%), "all Trophy"
  to +28%, and so on. Picking a preset changes no number in the game.
- **What a grade earns is the market's, not a fixed bonus**: a grade raises
  the part's score (and its life), the score feeds condition and the overall
  score, and rent is the market rent at that score in that month. A premium
  lobby is worth more when the city's top tier is tight and less in a glut.
- **Mixing has real trade-offs**: a cheap roof under a premium facade saves
  money now and wears the facade faster later (the leak rule); premium
  mechanicals cost more and cut operating cost for their whole life.
- **Lives scale with grade** as today's tiers do (`specWearMult`: Value
  1.2× the wear, Trophy 0.75×), now per part.

**Separate, needs a source first:** make the grade's rent premium depend on
the location, so a Trophy build on a weak corner earns less than on a prime
one (overbuilding the site). Not added until a real-world study backs it.

## 7. How we will know it works
- Targeted test per PR plus the ~35 s CI smoke.
- `pnpm conserve` on 4, 5, 6 and 8.
- `pnpm mechanism --check`: the [K] capital-plan multipliers go away, so the
  count should fall; lives and costs sourced.
- `tools/firm-variety.mjs`: firms keep buildings differently for their own
  reasons (a flipper defers, a long holder maintains).
- Playtest question: from the card alone, can you say why a building lets
  slowly and what to do about it?

## 8. Decisions for the owner
1. Four parts (Roof / Facade / Mechanicals / Lobby) and their weights?
   (owner: approved, keep this plan, 2026-12-14)
2. Remove Reposition; keep Maintain / Defer, plus optional auto-replace?
