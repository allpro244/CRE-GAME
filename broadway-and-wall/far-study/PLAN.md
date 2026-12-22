# Removing FAR and height limits: the plan after review (2026-12-22)

The owner wants FAR and height limits out, with height decided by physics and cost only. This page is the plan as corrected
by two reviewers. Where it differs from `proposal.md`, this page wins. Nothing here is in the game. This folder lives on the
coordinating branch, which is never merged.

| File | What it holds |
|---|---|
| `engine-map.md` | every place in the engine that reads FAR, floors or coverage |
| `town-screens-saves.md` | the same for the town generator, the screens and saves |
| `real-world-costs.md` | sourced costs of height, with links and strength |
| `scratch-copy-test.md` | first measurements (A today, B FAR off, C honest height cost) |
| `proposal.md` | the first plan, with file and line lists. Its Part 1 is NOT to be quoted: see the corrections below |
| `refute-completeness.md`, `refute-economics.md` | the two reviews |
| `scratch-engine.patch`, `scripts/` | the measuring code, against commit ffd532a4a: `src/bin/farstudy.rs` and switchable rules |

## What is established
- At opening rents legal FAR stops the best scheme on 0 of 1,412 lots (small town) and 0 of 6,212 (largest city).
- In a strong boom it would matter: with rents tripled it would bind on 34% to 65% of lots under the new height costs.
- With today's costs and no limits, towers run to 443 floors at tripled rents, because cost per foot goes flat at 60 floors.
- With height costed, cost is what stops nearly every building. Slenderness is a small second.

Opening land, starting price estimate held at today's level, all rows on one basis:

| Change from today | Six small towns | Largest city |
|---|---|---|
| FAR off, nothing else (two towns measured) | 0% | 0% |
| Full plan | -0.5% to +22.8% | +1% |
| Full plan, rents doubled | -14.7% to +2.4% | -8% to about +30%, by flats cost curve |

## What is not established (do not claim either way)
- Whether towers get taller. Largest city, tallest start, today against plan: 22 and 46 floors on seed 777, 55 and 32 on 4242.
- Whether big offices sit emptier. 88% against 69% full on seed 777, 81% against 92% on seed 4242.
- Whether land rises or falls in a boom.

## Must be settled first (evidence, no game change)
1. **The starting land price.** When cost rules change, the town's opening price index jumps in every town tried: +24% to +74%
   in small towns, +39% in the largest city, which then opened with land 40% dearer. It is the median of at most 24 sampled
   lots (month/surveys.rs, `LAND_SURVEY_LOTS`; creation/surveys_open.rs). A general fault, not a big city one.
2. **Office cost by height.** The plan used an elasticity of 0.26 from 9 to 60 floors. The same paper's model uses 0.5, and
   Ahlfeldt & McMillen give 0.541 for tall US commercial, about 0.45 per gross foot. At 0.26 office towers of 18 to 75 floors
   are CHEAPER per foot than today. Settle it on evidence, never on which one fills offices.
3. **Flats cost by height.** 0.56 or 0.42 turns doubled-rent land in the largest city from -8% to +14%. Use one consistent
   pair of cost and lost space; the two sources disagree on whether flats lose more or less space than offices.
4. **Rent by floor for flats.** The source is condo sale prices inside tall towers, not rents. Do not apply it below the heights
   it was measured at, and do not lower rents on standing walk-ups.
5. **Wood, podium and concrete steps** (land/value.rs `construction_type_mult`: up to 3 floors, up to 7, above). This is a building
   code height rule still in the game: 79% of best flats schemes land on exactly 3 or 7 floors. Price each frame by what it
   costs and can carry.
6. **Build time from 8 to 32 floors.** The tower line comes from towers of 33 to 110 floors. Use it only there.
7. **Every lot assumes it can fill its own building** at opening: the queue of competing schemes needs 12 months of history.

## Build order (each its own PR; all but the first change results)
| Step | What | Must be true to merge |
|---|---|---|
| 1 | One copy of each height, core and build-time rule | regress fingerprints identical |
| 2 | Try every sensible height, not 1, 2, 4, 8, 14 and the top; share it with the Build desk's best starts | same height as trying every floor, at 1x, 2x, 3x rents |
| 3 | Fix the starting land price (item 1) | changing cost rules no longer moves it by itself |
| 4 | Height costs what it costs (items 2 to 6). Drop the 0.72 rentable floor in both copies | every added floor costs more than the last; no lease larger than its building after loading an old save |
| 5 | A scheme's own space lowers the rent it assumes | forecast rent and fill against what each building got; fullness is only an alarm |
| 6 | Daylight decides how much of a lot a building covers | the firm's plate equals the land price's plate on every lot (`DevScheme` must carry coverage) |
| 7 | The limits come off, in one PR | one land price per lot for kernel, firm, desk and ground lease; landmarks unchanged |
| 8 | Clear out variances and FAR from the code and screens | an old save with a pending hearing loads and plays |
| 9 | New towns drawn without FAR | older towns rebuild exactly as before |
| 10 | Very tall towers in Godot: camera and shadows above about 84 floors | staged at 90, 120 and 140 floors |

Corrections the reviewers proved from source, to carry into those steps:
- Step 4: the saved rentable area needs a real field (a rule version per building and per job). `stock.mjs` needs the new core in
  the same step under a new town plan number, or the gate's opening-vacancy check splits.
- Step 7 must also close pending hearings, remove "FAR limit" and "Seek more FAR" from the Build desk, stop the site filters
  that pick by unused FAR, open the desk on the best scheme instead of 0.6 of the tallest, and take ground lease build
  months from the scheme.
- Step 7, old saves: one town-wide factor moves the starting estimate by -22% to +81% by lot. It has to be per lot, or the old
  function kept for old saves.
- Step 8 must keep `landmarkHardship` (actions/zoning.rs:92): the landmark contest reads it.
- Step 9 needs a district character to replace the zone letter made from FAR.
- Shops and sheds stay at 2 floors until upper floor rents and ramp costs are sourced. That is a limit left standing: say so.

## The owner's decisions
- Landmark buildings stay protected (2026-12-22, after hearing how the rule works: "That's fine you can keep that in"). It is a
  stated exception to physics and cost only.
- Pending: whether to build in this order.
