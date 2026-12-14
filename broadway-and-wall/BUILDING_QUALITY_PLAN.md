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
  standing) and service beside it. All numbers exist. UI only.
- **Truthful work effects**: compute each job's effect for this building.
- **Three parts instead of one condition**: Shell (roof + facade), Plant
  (HVAC, lifts, electrical), Interiors (lobby, common areas). They map
  one-to-one onto today's three works, so the works menu already exists.
  Each part is an install month plus wear; condition = their weighted mix,
  so every reader of `condIdx` keeps working.
- **Due dates**: each part's age against its life gives "due 2038".
- **Buyers' deduction from parts**: `catchUpCapex` summed from overdue parts.
- **Opex from plant age**: replace systems ×0.82-forever with plant age.

### Medium (real work, high value)
- **Contractor bids on works**: contractors.ts already bids new builds;
  extend it to works. This is the **price variation** the owner asked for,
  and it is real: busy markets are dear and slow, slumps are cheap.
- **Knock-on wear**: an overdue shell makes interiors and plant wear faster
  (water). One multiplier on wear, visible as "shell overdue: interiors
  wearing 1.5× faster".
- **Disruption during works**: the building's score is read lower while the
  job runs (tenant pull and renewals already read the score).
- **Standing names its cause**: "2 newer offices delivered in this district
  since 2030". The stock vintage already exists.
- **One path to rent**: measure the double count first, then route condition
  and spec only through the score (or only directly). Risky because it moves
  every value in the city; `pnpm baseline:check` will show how much.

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
  knobs on one button. Keep **bids** (pick one) and **phased by default**;
  a "rush it" option only if it proves wanted.
- **The capital plan dial as it is**: three abstract settings with [K] spend
  and lift multipliers, overlapping the works. **Replace** (below).

---

## 4. The design

### 4.1 The score: one number, explained
```
Overall 81 · Class A
  Location   84   the address (70% of an office's score)
  Building   74   Trophy bones 38/40 · condition 22/35 · standing 14/25
  Service    Market, tenants rate it 70
```
Same formula as today. Location and building are shown with their weights,
one scale (0-100 per line, points out of the part's share), no "100/100 vs
35/35". The letter stays on the score.

### 4.2 Condition: three parts the player can see
| part | life (std spec) [S~] | what it moves | today's work |
|---|---|---|---|
| **Shell** (roof, facade) | 30 y | look; protects the rest | Facade |
| **Plant** (HVAC, lifts, electrical) | 25 y | comfort → renewals; opex | Systems |
| **Interiors** (lobby, common areas) | 15 y | first impression → tenant pull | Lobby |

Lives scale with spec (Value shorter, Trophy longer, as `specWearMult` does
now). Lives from Fannie Mae / Freddie Mac PCA useful-life tables and BOMA
[S~]. Condition = the three parts' weighted mix (weights per use, sourced
where possible), so the rest of the engine still reads one `condIdx`.

### 4.3 Upkeep replaces the capital plan dial
Two settings, one meaning each:
- **Maintain** (default): routine upkeep, priced as today's Fund at
  `CAP_PLAN_RATE` (sourced). Parts age at their normal rate.
- **Defer**: no upkeep; parts age faster; cash today. For a flip or a
  building you will knock down.

**Reposition is removed**: putting quality back is what works are for, and
works now have bids, due dates and visible effects. One way to do each thing.

Optional: **Auto-replace when due** (on by default for a hands-off player):
the part is replaced at the low bid the month it falls due.

### 4.4 Works: replace a part
Pick a part → bids come back next month (contractor, price, months, how busy
they are) → pick one → the job runs, the score reads lower while it does →
the part is new. The card shows, before you start, the effect on the score,
on rent ("+6% to +10%", the range is the market's drift over the job's
months and the contractor's months), on opex and on what a buyer would pay.
The cost range is the bids. No dice.

### 4.5 Service: keep it, make it seen
It is already a clean decision with a real effect (renewals) and a real cost
(opex). Changes: show it in the score card; show "tenants rate it 70, moving
to 90 by 2034"; source its numbers if a source exists ([K] today).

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

Everything else (contractor prices, knock-on wear, competitors delivering,
buyers' deductions, tenants renewing) is the world answering.

---

## 6. PRs in order (small, each to main)

**Phase 1: see it (UI only)**
1. Score card: overall, location, building parts, service; one scale.
2. Truthful work effects and due/fresh states on today's three works.

**Phase 2: measure**
3. Probe: is condition / spec priced twice in rent and renewals? Report, then
   decide the one-path change.

**Phase 3: three parts**
4. Parts data (install month, wear) on owned holdings; `condIdx` computed
   from them; saves migrated so the score is unchanged within a point.
5. Lives by spec; due dates; buyers' deduction from parts. `pnpm conserve`.
6. Opex from plant age (removes ×0.82 forever). `pnpm conserve`.
7. Upkeep: Maintain / Defer; Reposition removed; firms moved to the same.
8. Knock-on wear from an overdue shell.

**Phase 4: works with bids**
9. Contractor bids on works (contractors.ts), `mleg` legs, `pnpm money-audit`.
10. Disruption while a job runs; effect range on the card.
11. 10-year schedule table; optional auto-replace.

**Phase 5: polish**
12. Standing names the buildings that lowered it.
13. One rent path (if phase 2 says so); `pnpm baseline:check`, explained.

## 7. How we will know it works
- Targeted test per PR plus the ~35 s CI smoke.
- `pnpm conserve` and `pnpm money-audit` on 5, 6, 9.
- `pnpm mechanism --check`: the [K] capital-plan multipliers go away, so the
  count should fall; lives and costs sourced.
- `tools/firm-variety.mjs`: firms keep buildings differently for their own
  reasons (a flipper defers, a long holder maintains).
- Playtest question: from the card alone, can you say why a building lets
  slowly and what to do about it?

## 8. Decisions for the owner
1. Three parts (Shell / Plant / Interiors)? 
2. Remove Reposition; keep Maintain / Defer, plus auto-replace?
3. Weather, facade law, code triggers and bones upgrades dropped for now?
4. Measure the double count before touching how rent reads quality?
