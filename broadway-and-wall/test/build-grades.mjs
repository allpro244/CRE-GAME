// BUILT PART BY PART (BUILDING_QUALITY_PLAN.md phase 5, PRs 11-13).
//
//   pnpm engine && node test/build-grades.mjs
//
// Five equal grades price, read and deliver exactly as the one spec they
// equal; a mixed building prices between its parts, reads as their
// cost-weighted mean, and delivers with each part at its own grade's opening
// and its bones' ceiling.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } else console.log(`  ok    ${msg}`); };

const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(61882, parcels, 400_000_000), parcels, bbls);

// the arithmetic
for (const t of E.BUILD_TIERS) {
  const g = E.gradesAt(t.spec);
  check(E.specOfGrades(g) === t.spec, `${t.label}: five equal grades read as ${t.spec}`);
  check(E.gradesCostMult(g) === E.specCostMult(t.spec), `${t.label}: five equal grades cost as the preset`);
}
const mixG = { bones: 0.5, roof: 0.15, facade: 0.95, mech: 0.75, lobby: 0.95 };
const mixSpec = E.specOfGrades(mixG);
check(Math.abs(mixSpec - (0.37 * 0.5 + 0.03 * 0.15 + 0.16 * 0.95 + 0.32 * 0.75 + 0.12 * 0.95)) < 1e-12, `a mixed building reads as its cost-weighted mean: ${mixSpec.toFixed(4)}`);

for (let i = 0; i < 3; i++) g = E.advanceQuarter(g, parcels, bbls, adjacency);

// buy a lot that takes an office
let lot = null;
for (const li of [...(g.listings ?? [])].sort((a, b) => a.ask - b.ask)) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || rec.class !== "land" || li.ask > g.cash * 0.2) continue;
  const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
  if (r.err) continue;
  const p = E.planDevelopment(r.s, parcels, li.bbl, "office", 6, 0.6, "gmp");
  if (!p) continue;
  g = r.s; lot = li.bbl; break;
}
check(!!lot, `bought a lot to build on: ${lot}`);
if (!lot) process.exit(1);

// equal grades price as the preset; mixed sits between its parts
const at = (spec, grades) => E.planDevelopment(g, parcels, lot, "office", 6, 0.6, "gmp", undefined, grades ? { grades } : undefined, undefined, spec);
const p5 = at(0.5), p5g = at(0.5, E.gradesAt(0.5)), pT = at(0.95), pTg = at(0.95, E.gradesAt(0.95)), pV = at(0.15);
check(p5 && p5g && p5.hardCost === p5g.hardCost && p5.stabNoi === p5g.stabNoi, `all Standard by part = Standard: ${p5?.hardCost} ${p5g?.hardCost}`);
check(pT && pTg && pT.hardCost === pTg.hardCost && pT.stabNoi === pTg.stabNoi, `all Trophy by part = Trophy: ${pT?.hardCost} ${pTg?.hardCost}`);
const pm = at(0.5, mixG);
check(pm && pm.spec === mixSpec && pm.hardCost > pV.hardCost && pm.hardCost < pT.hardCost, `mixed prices between Value and Trophy: ${pV?.hardCost} < ${pm?.hardCost} < ${pT?.hardCost}`);
const want = Math.round(p5.hardCost * E.gradesCostMult(mixG));
check(pm && Math.abs(pm.hardCost - want) <= 2, `mixed hard cost is Standard's times the parts' multiplier: ${pm?.hardCost} vs ${want}`);

// break ground on the mixed scheme and run to delivery
const r = E.startDevelopment(g, parcels, lot, "office", 6, 0.6, "gmp", undefined, { grades: mixG }, undefined, mixSpec);
check(!r.err, `ground broken on the mixed scheme ${r.err ?? ""}`);
if (r.err) process.exit(1);
g = r.s;
check(!!g.developments[lot]?.grades, "the job carries its grades");
for (let m = 0; m < 60 && g.developments[lot]; m++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e7 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
}
check(!g.developments[lot], "delivered");
const h = g.holdings[lot];
const rec = E.resolveRec(parcels, g, lot);
check(JSON.stringify(g.gradesOf?.[lot]) === JSON.stringify(mixG), "the delivered building keeps its grades (gradesOf)");
check(rec?.grades && Math.abs(rec.buildSpec - mixSpec) < 1e-12, `it reads as their mean: ${rec?.buildSpec}`);
check(!!h?.parts && !!rec, "the delivered building is held, with a condition for each part");
if (h?.parts && rec) {
  const ceil = E.condCeiling(rec, g.month);
  check(Math.abs(ceil - E.condCeiling({ ...rec, grades: undefined, buildSpec: mixG.bones }, g.month)) < 1e-12, "its ceiling is its bones'");
  // a Value roof opens lower and goes sooner than a Trophy facade
  check(h.parts.roof < h.parts.facade, `the Value roof opened below the Trophy facade: ${h.parts.roof.toFixed(3)} < ${h.parts.facade.toFixed(3)}`);
  check(E.partLifeM("roof", E.partSpec(rec, "roof")) < E.partLifeM("roof", 0.5), "a Value roof's life is shorter");
  // a Trophy facade's job costs more than a Standard one, a Value roof's less
  const fac = E.PROGRAMS.find((p) => p.part === "facade"), roof = E.PROGRAMS.find((p) => p.part === "roof");
  check(E.programCost(rec, g, fac) > E.programCost(rec, g, fac, 0.5), "a Trophy facade costs more to replace");
  check(E.programCost(rec, g, roof) < E.programCost(rec, g, roof, 0.5), "a Value roof costs less to replace");
}

// PR 14: a part replaced one grade up, like for like by default
if (h && rec) {
  const roof = E.PROGRAMS.find((p) => p.part === "roof");
  const opts = E.partGrades(rec, "roof");
  check(opts[0].same && Math.abs(opts[0].spec - 0.15) < 1e-9 && opts.length === 2 && opts[1].spec === 0.5, `a Value roof can go back as Value or up to Standard: ${opts.map((o) => o.label).join(", ")}`);
  const bad1 = E.startPrograms(g, parcels, lot, [{ id: "roof", grade: 0.95 }]);
  check(!!bad1.err, `two grades up is refused: ${bad1.err}`);
  const want = E.programCost(rec, g, roof, 0.5);
  check(want > E.programCost(rec, g, roof), "a Standard roof costs more than a Value one");
  const fx = E.programEffect(g, rec, h, roof, 0.5);
  check(fx.partTo > E.partNew(rec, g.month, "roof"), `it lands above a new Value roof: ${fx.partTo.toFixed(3)}`);
  const cash0 = g.cash + (g.loc?.balance ? -g.loc.balance : 0);
  const st = E.startPrograms(g, parcels, lot, [{ id: "roof", grade: 0.5 }]);
  check(!st.err, `the Standard roof starts ${st.err ?? ""}`);
  if (!st.err) {
    g = st.s;
    const paid = cash0 - (g.cash + (g.loc?.balance ? -g.loc.balance : 0));
    check(Math.abs(paid - want) <= 1, `it is paid at the Standard price: ${paid} vs ${want}`);
    check(g.holdings[lot].program?.grade === 0.5, "the job carries its grade");
    for (let m = 0; m < 6 && g.holdings[lot]?.program; m++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const rec2 = E.resolveRec(parcels, g, lot);
    check(g.gradesOf?.[lot]?.roof === 0.5 && g.gradesOf[lot].facade === mixG.facade, "the roof is Standard from now on, the rest unchanged");
    check(rec2.buildSpec > mixSpec, `the building reads a little higher: ${mixSpec.toFixed(4)} -> ${rec2.buildSpec.toFixed(4)}`);
    check(E.partLifeM("roof", E.partSpec(rec2, "roof")) === E.partLifeM("roof", 0.5), "the new roof lasts as a Standard one");
    check(Math.abs(E.condCeiling(rec2, g.month) - E.condCeiling(rec, g.month)) < 1e-12, "the bones and ceiling are untouched");
    const opts2 = E.partGrades(rec2, "roof");
    check(opts2[0].label === "Standard" && opts2.length === 3, `next time: ${opts2.map((o) => o.label).join(", ")}`);
  }
}
console.log(`\nBUILD GRADES: ${bad} failures\n`);
process.exit(bad ? 1 : 0);
