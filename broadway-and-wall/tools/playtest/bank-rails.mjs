// HOW OFTEN EACH DESK'S APPETITE RESTS ON ITS 1.15 CAP (lenders.ts), and what
// each desk's watch list, margin and capital ratio read when it does. Monthly
// over YEARS; prints the share of live desk-months at the cap, by desk kind,
// and the credit window's range.
//   SEED=550991 YEARS=20 node tools/playtest/bank-rails.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 550991), YEARS = Number(process.env.YEARS ?? 20);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const acc = {};
let ciMin = 9, ciMax = 0;
for (let m = 0; m < YEARS * 12; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  ciMin = Math.min(ciMin, g.econ.creditIdx); ciMax = Math.max(ciMax, g.econ.creditIdx);
  for (const l of g.lenders ?? []) {
    if (l.failedM !== undefined) continue;
    const a = (acc[l.kind] ??= { n: 0, cap: 0, sumApp: 0, low: 0 });
    a.n++; a.sumApp += l.appetite; if (l.appetite >= 1.1499) a.cap++; if (l.appetite < 0.75) a.low++;
  }
}
console.log(`seed ${SEED} ${YEARS}y: creditIdx ${ciMin.toFixed(3)}-${ciMax.toFixed(3)} | ` + Object.entries(acc).map(([k, a]) => `${k}: at 1.15 cap ${(100 * a.cap / a.n).toFixed(0)}% of months, mean ${(a.sumApp / a.n).toFixed(3)}, <0.75 ${(100 * a.low / a.n).toFixed(0)}%`).join(" | "));
