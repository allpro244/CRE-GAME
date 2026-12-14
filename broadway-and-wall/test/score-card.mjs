// THE SCORE CARD ADDS UP (BUILDING_QUALITY_PLAN.md phase 1).
//
//   pnpm engine && node test/score-card.mjs
//
// Every line of the card is 0-100 beside its weight, and the lines times their
// weights must give back the overall score tenants shop on (overallScore) and
// the building score (buildingScore), within rounding. A card that did not add
// up would be a second opinion of the building.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0, n = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } };

const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(61882, parcels, 80_000_000), parcels, bbls);
for (let i = 0; i < 13; i++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
if (!g.econ.tierCtx) throw new Error("no score clock after a year");
const W = E.BUILDING_WEIGHTS;
for (const bbl of bbls) {
  const rec = E.resolveRec(parcels, g, bbl);
  if (!rec || rec.class === "land" || !rec.bldgArea) continue;
  for (const idx of [undefined, 0.3, 0.62, 0.95]) {
    const c = E.scoreCard(rec, g.econ, undefined, idx);
    const b = c.building;
    if (!b) continue;
    n++;
    for (const [k, v] of Object.entries({ loc: c.location, bones: b.bones, cond: b.condition, new: b.newness })) check(v >= 0 && v <= 100, `${bbl} ${k} ${v} outside 0-100`);
    const bsum = b.bones * W.bones + b.condition * W.condition + b.newness * W.newness;
    check(Math.abs(bsum - b.score) <= 1.5, `${bbl} building lines give ${bsum.toFixed(1)}, score ${b.score}`);
    const osum = c.location * c.locWeight + b.score * (1 - c.locWeight);
    check(Math.abs(osum - c.overall) <= 1.5, `${bbl} overall lines give ${osum.toFixed(1)}, score ${c.overall}`);
  }
  if (n > 4000) break;
}
// THE WORKS SAY WHAT THEY DO (phase 1, PR 2): the effect is the engine's own,
// so a worn building gains, one at its ceiling gains next to nothing, and a
// job done this year reads "fresh" until its cycle comes round.
let w = 0;
for (const bbl of bbls) {
  const rec = E.resolveRec(parcels, g, bbl);
  if (!rec || rec.class !== "office" || !rec.bldgArea) continue;
  const ceil = E.condCeiling(rec, g.month);
  const worn = { bbl, tenants: [], condIdx: Math.min(0.45, ceil - 0.25) };
  const top = { bbl, tenants: [], condIdx: ceil };
  for (const p of E.PROGRAMS) {
    const a = E.programEffect(g, rec, worn, p), b = E.programEffect(g, rec, top, p);
    check(a.state === "due" && a.rentPct > 0.03, `${bbl} ${p.id} on a worn building: ${a.state} ${(a.rentPct * 100).toFixed(1)}%`);
    check(b.rentPct < 0.005, `${bbl} ${p.id} at its ceiling still claims ${(b.rentPct * 100).toFixed(1)}%`);
    const done = E.programEffect(g, rec, { ...worn, programsDone: { [p.id]: g.month - 1 } }, p);
    check(done.state === "fresh" && done.dueM > g.month, `${bbl} ${p.id} done last month reads ${done.state}`);
    const old = E.programEffect(g, rec, { ...worn, programsDone: { [p.id]: g.month - 1000 } }, p);
    check(old.state === "due", `${bbl} ${p.id} done 83 years ago reads ${old.state}`);
  }
  const sys = E.programEffect(g, rec, worn, E.PROGRAMS.find((p) => p.id === "systems"));
  check(sys.opexPct < -0.005, `${bbl} systems cuts operating cost: ${(sys.opexPct * 100).toFixed(1)}%`);
  if (++w >= 200) break;
}
check(w > 0, "no office to test the works on");

// NEW PLANT SAVES, AND THE SAVING FADES (phase 2, PR 5): none without the
// systems job; all of it on new mechanicals; none at the end of their life.
{
  const rec = { buildSpec: 0.5 };
  const open = E.openingCondIdx(0.5);
  const done = { programsDone: { systems: 1 } };
  check(E.plantSave(rec, { parts: { roof: 0.9, facade: 0.9, mech: open, lobby: 0.9 } }) === 0, "plant saving without the systems job");
  check(E.plantSave(rec, { ...done, parts: { roof: 0.9, facade: 0.9, mech: open, lobby: 0.9 } }) === 1, "new plant saves all of it");
  const mid = E.plantSave(rec, { ...done, parts: { roof: 0.9, facade: 0.9, mech: (open + E.PART_END) / 2, lobby: 0.9 } });
  check(Math.abs(mid - 0.5) < 1e-9, `half-way plant saves half: ${mid}`);
  check(E.plantSave(rec, { ...done, parts: { roof: 0.9, facade: 0.9, mech: E.PART_END - 0.1, lobby: 0.9 } }) === 0, "plant past its life saves nothing");
}
console.log(`\nSCORE CARD: ${n} cards read, works on ${w} offices, ${bad} failures\n`);
if (!n) { console.log("  FAIL  no cards read"); process.exit(1); }
process.exit(bad ? 1 : 0);
