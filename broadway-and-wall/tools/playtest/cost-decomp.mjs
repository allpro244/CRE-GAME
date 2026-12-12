// WHY BUILDING GETS DEARER (PLAYTEST_ECONOMY.md, construction cost). Monthly
// for YEARS: the cost index split into its inputs (costInputIdx: materials at
// national CPI x oil, labour at the town's wage less trades productivity) and
// the contractors' markup (gcs.idx), against national CPI and wages, plus
// the share of the town under construction and crew utilisation.
//   SEED=550991 YEARS=15 node tools/playtest/cost-decomp.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 550991), YEARS = Number(process.env.YEARS ?? 15);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const f = (x, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const e0 = { ...g.econ };
console.log(`seed ${SEED}: yr | costIdx/natCpi  inputs/natCpi  markup  | wage/natCpi  natCpi  cpi  oilLn | crewUtil crewIdx | starts sf`);
for (let m = 0; m <= YEARS * 12; m++) {
  const e = g.econ;
  if (m % 12 === 0) {
    const nc = e.natCpi ?? e.cpi;
    console.log(`${String(m / 12).padStart(3)} | ${f(e.costIdx / nc)} ${f(e.costInputIdx / nc)} ${f(e.gcs?.idx)} | ${f(e.wageIdx / nc)} ${f(nc)} ${f(e.cpi)} ${f(e.oilLn)} | ${f(e.crewUtil)} ${f(e.crewIdx)} | ${Math.round(Object.values(e.starts ?? {}).reduce((a, b) => a + b, 0))}`);
  }
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}
