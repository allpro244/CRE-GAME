// WHAT SIZES A STREET LOAN (PLAYTEST_ECONOMY.md, finding 3). At each sample
// month, for every building a firm owns: what the street's desks would lend
// on it today at a 75% covenant (debt.ts streetRefiProceeds, the same call
// rivals.ts acquisitionLoan makes), as a share of the value, and which test
// binds — advance rate, coverage, debt yield, the desk's risk model, stab.
//   SEED=4242 AT=60,120,240 node tools/playtest/sizing-why.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "60,120,240").split(",").map(Number);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const f = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const last = Math.max(...AT);
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const why = {}, adv = [], yld = [];
  for (const r of g.rivals ?? []) for (const b of r.bbls ?? []) {
    const rec = E.resolveRec(parcels, g, b);
    if (!rec || !(rec.bldgArea > 0)) continue;
    const v = E.assetValue(rec, g.econ, "good");
    const noi = E.inPlace(rec, g, b, v).noi;
    const stab = E.stabViewFor(rec, g.econ, E.initialCondition(rec), v);
    const q = E.streetRefiProceeds(g, v, noi, 0.75, stab);
    why[q.binding] = (why[q.binding] ?? 0) + 1;
    adv.push(q.principal / v); yld.push(noi / v);
  }
  const n = adv.length;
  console.log(`month ${m} seed ${SEED}: ${n} firm buildings | loan / value p10 ${f(pct(adv, 0.1))} med ${f(pct(adv, 0.5))} p90 ${f(pct(adv, 0.9))} | in-place NOI / value med ${f(pct(yld, 0.5))} | binding: ${Object.entries(why).map(([k, c]) => `${k} ${(100 * c / n).toFixed(0)}%`).join(", ")} | creditIdx ${f(g.econ.creditIdx)} mean ${f(g.econ.creditIdxMean)} standards ${f(E.underwritingStandards(g))} bankApp ${f(g.bankApp)} rate ${f(g.econ.indexRate)}`);
}
