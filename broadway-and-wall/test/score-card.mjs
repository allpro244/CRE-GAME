// THE SCORE CARD ADDS UP (BUILDING_QUALITY_PLAN.md phase 1).
//
//   pnpm engine && node test/score-card.mjs
//
// Every line of the card is 0-100 beside its weight, and the lines times their
// weights must give back the overall score tenants shop on (overallScore) and
// the building score (buildingScore), within rounding. A card that did not add
// up would be a second opinion of the building.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILDING_WEIGHTS as W, PART_IDS } from "../src/shared/value.ts";
import { PROGRAMS } from "../src/shared/dev.ts";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0, n = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } };

const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(61882, parcels, 80_000_000), parcels, bbls);
for (let i = 0; i < 13; i++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
if (!g.econ.tierCtx) throw new Error("no score clock after a year");
E.reading(g, () => { for (const bbl of bbls) {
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
} });
// THE WORKS SAY WHAT THEY DO (PR 2, PR 8): a job replaces its part, so on a
// worn building every job is due and raises the part to new; on a building
// at its ceiling the part is already new and nothing is gained; a part just
// replaced is not due again until its life has run.
// The same offices on your book in each state, one state for all of them.
const offices = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b)).filter((r) => r?.class === "office" && r.bldgArea).slice(0, 200)
  .map((rec) => ({ rec, bbl: rec.bbl, fresh: E.partNew(rec, g.month) })));
const w = offices.length;
/** each office's works, when its building is as `state(office)` says */
const effects = (jobs, state) => {
  const holdings = Object.fromEntries(offices.map((o) => [o.bbl, { bbl: o.bbl, boughtM: g.month, costBasis: 0, loan: null, condition: "standard", tenants: [], cfHistory: [], programsDone: {}, ...state(o) }]));
  const book = { ...g, holdings };
  return E.reading(book, () => offices.map((o) => jobs.map((p) => E.programEffect(book, o.rec, holdings[o.bbl], p))));
};
const wornAt = (o) => Math.min(0.45, o.fresh - 0.25);
// (all four parts at that condition: since #2006 a building known only by its average reads each part at its own wear, and a
// facade, rated for 35 years against a lobby's 15, still has nine years left where the average is 0.45)
const allAt = (x) => ({ condIdx: x, parts: { roof: x, facade: x, mech: x, lobby: x } });
const worn = effects(PROGRAMS, (o) => allAt(wornAt(o))), top = effects(PROGRAMS, (o) => ({ condIdx: o.fresh }));
const replaced = PROGRAMS.map((p) => effects([p], (o) => {
  const parts = { roof: 0.45, facade: 0.45, mech: 0.45, lobby: 0.45, [p.part]: o.fresh };
  return { parts, condIdx: E.partsMean(parts) };
}));
E.reading(g, () => { for (const [i, { rec, bbl, fresh }] of offices.entries()) {
  for (const [j, p] of PROGRAMS.entries()) {
    const a = worn[i][j], b = top[i][j];
    check(a.state === "due" && Math.abs(a.partTo - fresh) < 1e-9 && a.condTo > a.condFrom && a.rentPct > 0, `${bbl} ${p.id} on a worn building: ${a.state} part ${a.partFrom.toFixed(2)}->${a.partTo.toFixed(2)} rent ${(a.rentPct * 100).toFixed(1)}%`);
    check(b.rentPct < 0.005 && b.partTo - b.partFrom < 0.005, `${bbl} ${p.id} at new still claims ${(b.rentPct * 100).toFixed(1)}%`);
    const done = replaced[j][i][0];
    check(done.state === "fresh" && done.dueM >= g.month + E.partLifeM(p.part, rec.buildSpec) - 1, `${bbl} ${p.id} just replaced reads ${done.state} due ${done.dueM}`);
    // the price: a foot of building, or of roof for the roof
    const area = p.part === "roof" ? rec.bldgArea / Math.max(1, rec.floors ?? 1) : rec.bldgArea;
    check(E.programCost(rec, g, p) === Math.round(area * p.costPsf * g.econ.costIdx), `${bbl} ${p.id} priced off the wrong feet`);
  }
  const sys = worn[i][PROGRAMS.findIndex((p) => p.id === "systems")];
  check(sys.opexPct < -0.05, `${bbl} new mechanicals cut operating cost: ${(sys.opexPct * 100).toFixed(1)}%`);
  // a buyer's catch-up: four equal parts read the same as one number
  const c1 = E.catchUpCapex(rec, 0.40, g.econ.costIdx, g.month), c4 = E.catchUpCapex(rec, 0.40, g.econ.costIdx, g.month, { roof: 0.4, facade: 0.4, mech: 0.4, lobby: 0.4 });
  check(c1 > 0 && Math.abs(c1 - c4) < 1e-6 * c1, `${bbl} catch-up by parts ${c4} against one number ${c1}`);
} });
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
// UPKEEP AND LEAKS (PR 6, PR 7): kept, a part ages at its rated life and never
// gains; deferred, it wears the full share; under a leaking roof the other
// three get no upkeep.
{
  const rec = { yearBuilt: 1960, buildSpec: 0.5, class: "office", bldgArea: 100000 };
  const m = 120, wear = E.wearOf(rec, m), ceil = E.condCeiling(rec, m);
  const dry = { roof: 0.8, facade: 0.8, mech: 0.8, lobby: 0.8 };
  const kept = { ...dry }, left = { ...dry };
  E.stepParts(rec, kept, wear, m, true, ceil); E.stepParts(rec, left, wear, m, false, ceil);
  for (const k of PART_IDS) {
    check(kept[k] < dry[k] && kept[k] >= left[k], `${k} kept ${kept[k]} deferred ${left[k]} from ${dry[k]}`);
    const rated = (E.partNew(rec, m) - E.PART_END) / E.partLifeM(k, 0.5);
    check(Math.abs((dry[k] - kept[k]) - Math.min(rated, wear * E.PART_WEAR[k])) < 1e-12, `${k} kept wears its rated pace`);
  }
  const wet = { roof: E.PART_END - 0.05, facade: 0.8, mech: 0.8, lobby: 0.8 };
  E.stepParts(rec, wet, wear, m, true, ceil);
  for (const k of ["facade", "mech", "lobby"]) check(Math.abs(wet[k] - left[k]) < 1e-12, `${k} under a leaking roof wears as if deferred`);
}
// THE SCHEDULE AND REPLACE-WHEN-DUE (PR 9): a worn building lists all four
// parts now; set to replace when due, the next month a job is under way and
// paid through the books.
{
  let buy = null;
  // (no office may be for sale in a given month)
  for (let m = 0; m < 24 && !buy; m++) {
    if (m) g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const li of g.listings ?? []) {
      const rec = E.resolveRec(parcels, g, li.bbl);
      if (!rec || rec.class !== "office" || !rec.bldgArea || li.ask > g.cash * 0.5) continue;
      const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
      if (!r.err) { buy = li.bbl; g = r.s; break; }
    }
  }
  check(!!buy, "bought nothing to test replace-when-due on");
  if (buy) {
    const rec = E.resolveRec(parcels, g, buy);
    const h = g.holdings[buy];
    h.parts = { roof: 0.40, facade: 0.40, mech: 0.40, lobby: 0.40 }; h.condIdx = 0.40;
    const sched = E.partSchedule(g, rec, h, 1e8, 10);
    for (const k of PART_IDS) check(sched.some((r) => r.part === k && r.m === g.month), `schedule lists ${k} now: ${JSON.stringify(sched.slice(0, 6))}`);
    h.autoReplace = true;
    const capex0 = g.books?.capex ?? 0, cash0 = g.cash;
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const h1 = g.holdings[buy];
    check(!!h1?.program, `replace-when-due started nothing (cash ${Math.round(g.cash)})`);
    if (h1?.program) {
      const p = PROGRAMS.find((x) => x.id === h1.program.id);
      check(p.part === "roof" || p.part === "facade" || p.part === "mech" || p.part === "lobby", `started ${h1.program.id}`);
      check(g.news.some((n) => /standing order/.test(n.text)), "no news of the automatic start");
    }
  }
}
// NEWNESS NAMES ITS CAUSE (PR 10): the newer deliveries of the same use since
// a year, newest first, not this building, not older ones, not other uses.
{
  const ks = bbls.filter((b) => parcels[b]?.class === "office").slice(0, 5);
  const fake = { ...g, built: {
    [ks[0]]: { class: "office", bldgArea: 50000, floors: 5, yearBuilt: 2031 },
    [ks[1]]: { class: "office", bldgArea: 90000, floors: 9, yearBuilt: 2034 },
    [ks[2]]: { class: "retail", bldgArea: 90000, floors: 2, yearBuilt: 2035 },
    [ks[3]]: { class: "office", bldgArea: 70000, floors: 7, yearBuilt: 2019 },
    [ks[4]]: { class: "office", bldgArea: 70000, floors: 7, yearBuilt: 2030 },
  } };
  const nw = E.newerStock(fake, parcels, E.resolveRec(parcels, fake, ks[4]), 2030);
  check(nw.n === 2 && nw.latest[0].bbl === ks[1] && nw.latest[1].bbl === ks[0] && nw.latest[0].year === 2034, `newer stock: ${JSON.stringify(nw)}`);
  check(typeof nw.latest[0].address === "string" && nw.latest[0].address.length > 0, "newer stock without an address");
}
console.log(`\nSCORE CARD: ${n} cards read, works on ${w} offices, ${bad} failures\n`);
if (!n) { console.log("  FAIL  no cards read"); process.exit(1); }
process.exit(bad ? 1 : 0);
