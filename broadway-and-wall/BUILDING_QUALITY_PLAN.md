# Building quality redesign — plan for the owner (2026-12-14, second pass)

Owner's ask: make building quality drastically better, intuitive, with real
causes and effects; say what exists, what is easy, what is hard, what is too
complicated, what deserves simplicity and what deserves dynamics. Not married
to the current service or capital plan.

Absorbs `archive/CAPEX_WORKS_PLAN.md`. The first pass of this plan (six parts, six
readings, weather, facade law) was cut down in this pass; the cuts and why
are in §3.

**Status (2026-12-15): all five phases built** on branch
`claude/realestate-game-claude-code-32bppd` (PR 1258). Phase 1: the score
card. Phase 2: four parts, their lives and wear, plant savings by the
mechanicals, Maintain/Defer upkeep (Reposition gone; a leaking roof wears the
rest). Phase 3: works replace a part; the ten-year schedule; "replace parts
when due". Phase 4: newer stock named on the Newness line. Phase 5: grades
by part (`s.gradesOf`, value.ts `GRADE_SHARE` 37/3/16/32/12 [S~]); the one
spec buyers and lenders read is their cost-weighted mean; the ceiling reads
the bones; each part wears, opens and prices at its own grade; the studio's
"Custom" quality picks a grade per part; a works job replaces like for like
or one grade up or down (dev.ts `partGrades`, the grade lands in
`s.gradesOf`). Five equal grades are the preset exactly: a ten-year digest
of the world is unchanged by phase 5's data (test/build-grades.mjs,
test/score-card.mjs). Firms build to presets and replace like for like.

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

## 6. The phases in detail (small PRs, each to main)

**Two rules for every engine PR (phases 2-5):**
- **The Rust port runs alongside** (RUST_PORT_PLAN.md). value.ts,
  leasing.ts and the holding tick already have Rust mirrors in
  `engine-rs/src/month/`. A TypeScript rule change to a ported piece must
  land with the matching Rust change, or the parity replays in CI fail.
  Each engine PR below names its Rust files; check the port's status first
  and avoid a piece someone is porting that week.
- **Money moves → `pnpm conserve`** (~7 min). A rule that moves numbers →
  `pnpm baseline:check` in the background and say what moved and why.

---

### Phase 1 — See it (UI only, no engine rule changes) · 2 PRs · ~1-2 days

**PR 1. The score card.**
- *What:* replace the footer line in `src/ui/panels/file/Bench.tsx` (~787,
  "Building score 98 · …") with the card from §4.1: Overall, Location ×
  weight, Building × weight, then Bones / Condition / Newness, each 0-100
  with its weight; Service on its own line ("felt at renewal, not in the
  score"). Condition is today's single number until phase 2, so the four
  part rows are not shown yet.
- *Data:* all exists: `scoreParts` (value.ts) gives overall, location,
  weight and the building parts; turn bones 0-40 → ×2.5, condition 0-35 →
  ÷0.35, newness 0-25 → ×4. A small helper `scoreCard()` in value.ts
  returns the 0-100 lines so the UI does no maths.
- *Also:* the capital plan row says "condition 63/100" from the same
  helper, so the two condition numbers match. "standing" becomes "Newness"
  with a one-line reason ("built 2004; the city's average office 1979").
- *Check:* a unit test that the lines × weights add back to the overall
  score within rounding; a screenshot of the card on one owned building.

**PR 2. Truthful works.**
- *What:* each work's blurb is computed for this building: rent change
  (`capRead` at today's and the lifted condition), opex change for systems,
  and "no gain: already near this building's ceiling" when it is. "done"
  becomes "fresh until 2041" / "due" from `PROGRAM_CYCLE_M`, and the Start
  button returns when due (Bench.tsx `WorksLever`, ParcelDesk.tsx ~1268).
- *Check:* unit test on the computed effect for a 1925 and a 2000 building
  (the earlier probe numbers: lobby +7% at 0.6, +0.4% near a 1925 ceiling).

---

### Phase 2 — Four parts · 5 PRs · ~1-2 weeks

**PR 3. The parts exist; nothing moves.**
- *What:* `Holding.parts = { roof, facade, mech, lobby }`, each
  `{ idx: 0-1, at: month installed }` (types.ts). `condIdx` becomes the
  weighted mean (roof 15 / facade 25 / mech 35 / lobby 25) and is written
  back each month, so every existing reader (rent, renewals, value, buyers,
  bands) is untouched.
- *Migration (save.ts):* a holding without parts gets all four set to its
  current `condIdx`, with install months spread back from its age, so the
  mean is exactly today's number. New buildings open with all four at
  `openingCondIdx`; a purchase derives them from the seller's condition
  (`streetCondIdxAt`) the same way. Street and firm deeds keep one number
  (decided: no parts for buildings you do not own).
- *Wear:* the monthly `condWear` (leasing.ts ~1650) is applied to each part
  equally for now, so the mean moves exactly as today.
- *Rust:* the holding tick mirror (`engine-rs/src/month/holding.rs`) and the
  state types.
- *Check:* a 20-year run reads the same condition, rent and value to the
  dollar as main (the "nothing moves" proof); `pnpm conserve`.

**PR 4. Lives, due dates, buyers.**
- *What:* each part wears on its own life (roof 25, facade 35, mech 25,
  lobby 15 y at standard spec; scaled by `specWearMult`), faster past its
  life. Lives sourced from Fannie Mae / Freddie Mac PCA useful-life tables
  [S]. Calibrate so the **average** wear across the four equals today's
  `condWear` for that class, so the city does not age faster overall; only
  the mix differs. `catchUpCapex` sums the overdue parts at their prices.
- *UI:* the four part rows appear on the card (score, age/life, due year).
- *Check:* `pnpm baseline:check` (condition and values should barely move);
  `pnpm conserve`; `pnpm mechanism --check` (lives sourced).

**PR 5. Mechanicals set operating cost.**
- *What:* replace `systemsDone ? 0.82 : 1` (value.ts `opexPsf`,
  `controllableOpexPsf`, `managedOpexPsf`; leasing.ts `stopPsfNow`) with a
  factor from the mechanicals part's score: new plant saves what the
  systems programme saved (−18% of controllable opex), old plant costs that
  much more, linear between [S~: energy and maintenance savings from plant
  replacement, to source].
- *Check:* `pnpm conserve`; baseline report on NOI.

**PR 6. Maintain / Defer.**
- *What:* `OPS_PLAN` goes from three settings to two. Maintain = today's
  Fund (same bill, `CAP_PLAN_RATE`, sourced), which slows each part's wear;
  Defer = no bill, parts wear at full rate. Reposition removed; saves on
  Reposition become Maintain. The [K] lift multipliers go: Maintain holds
  parts to their life, it does not raise them (raising is a works job).
- *Firms:* `opsPolicy` and firms' capital plans (rivals.ts
  `tickAssetManagement`, plans.ts) move to the same two settings.
- *UI:* OpsChoices.tsx and the capital plan row.
- *Check:* `pnpm conserve`; `tools/firm-variety.mjs`; mechanism count falls.

**PR 7. Leaks.**
- *What:* a roof past its life multiplies the other three parts' wear (one
  number, [S~] to source from PCA practice on water damage; else [K] stated).
  The card says "roof overdue: facade, mechanicals and lobby wearing faster".
- *Check:* a probe holding one building on Defer for 30 years with and
  without the rule; baseline report.

---

### Phase 3 — Works and the schedule · 2 PRs · ~1 week

**PR 8. A work replaces a part.**
- *What:* `PROGRAMS` becomes one job per part: Roof (new; priced per foot of
  roof = footprint, so cheap on a tower), Facade, Mechanicals (was Systems),
  Lobby. Price as today: $/sf × `costIdx` (owner: keep it simple). Finishing
  a job sets that part back to new (its ceiling by age and spec), instead of
  adding a fixed lift. One job at a time stays.
- *Effect shown before you start:* score, rent, opex and what a buyer would
  pay, from `capRead` at the new part score.
- *Firms:* `plans.ts repositionWork` prices the same four jobs.
- *Rust:* the programme tick and `repositionWork` mirrors if ported.
- *Check:* `pnpm conserve`; unit test that a job resets its part.

**PR 9. The 10-year schedule and auto-replace.**
- *What:* the capital plan row opens a table built by `capplan.ts`
  (already projects condition forward): each part's due year and its cost
  at today's index, totals by year. An "auto-replace when due" switch per
  building (off by default) starts the job the month a part is due, if the
  money is there (else a docket item).
- *Check:* the table matches a 10-year run of the same building; conserve.

---

### Phase 4 — Polish · 1 PR · ~2 days

**PR 10. Newness names its cause.**
- *What:* "Newness 56: 2 newer offices opened in this district since 2030
  (12 Pine, 40 Water)". From the stock vintage and the year's deliveries.
- *Check:* unit test on the named list.

---

### Phase 5 — Build grades per part · 4 PRs · ~2 weeks

**PR 11. Grades in the data.**
- *What:* `buildSpec` (one number) becomes five grades: bones, roof, facade,
  mech, lobby, each Value / Standard / Premium / Trophy (0.15 / 0.5 / 0.75 /
  0.95 underneath, as today). A building with one spec gets all five equal,
  so saves and the street are unchanged. Bones drives what spec drives
  today that cannot be replaced: the bones score, the condition ceiling,
  the plate. Each part's grade sets its life and its new-score.
- *Rent:* `specRentMult` reads a weighted mix of the five grades, weighted
  so all-equal reproduces today exactly.
- *Rust:* value.ts mirrors (`specRentMult`, `condCeiling`, `specWearMult`).
- *Check:* a 20-year run identical to main for unmixed buildings.

**PR 12. Pricing by part.**
- *What:* hard cost splits into structure, envelope (roof + facade),
  mechanical/electrical, interiors (lobby and common areas) by sourced
  shares [S~: RSMeans / cost-consultant splits]. Each part's cost = share ×
  its grade's cost multiplier × `costIdx`. Multipliers set so all-equal
  reproduces `specCostMult` (all Premium +16%, all Trophy +28%).
  Replacement prices use the same formula at that year's index.
- *Check:* unit test that every preset prices as today; `pnpm conserve`.

**PR 13. The build studio.**
- *What:* the four tiers stay as presets (names unchanged); "Custom" opens
  five grade pickers with the cost and rent effect of each beside it
  (`Build.tsx`, the Design panel). Defaults to the preset.
- *Check:* screenshot; a build with a mixed spec prices and delivers right.

**PR 14. Replacing at a different grade; everyone reads grades.**
- *What:* a works job defaults to like-for-like, with one optional step up
  or down. Buyers' deductions, lenders' reads and firms' plans read the
  part grades. Firms building pick presets (their character may later pick
  mixes; FIRM_CHARACTER_PLAN.md).
- *Check:* `pnpm conserve`; `tools/firm-variety.mjs`.

**Not in phase 5 until there is a source:** grade premium by location.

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
