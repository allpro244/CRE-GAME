// MDGA instrument — WHY DO PRIME FLATS' RENTS GROW SLOWER THAN THE CLASS?
// Each year, per flats quality band: stock (k sf), occupancy, rent swing
// (bands.rent), static premium, the band's income a foot against the class,
// the blocks' ask over market (flatBands.px), and the growth buyers remember
// (locSeen.g / locRisk.g, % a year).
//   pnpm engine && node tools/mdga/flat-bands.mjs     SEED=7919 YEARS=20
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ?? join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919), YEARS = Number(process.env.YEARS ?? 20);
const K = process.env.K ?? "multifamily";
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
for (let m = 1; m <= YEARS * 12; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (m % 12 && m !== 1) continue;
  const e = g.econ, bk = e.bands?.[K];
  if (!bk) continue;
  let inc = 0, st = 0;
  for (let b = 0; b < bk.stock.length; b++) if (bk.stock[b] > 0) { inc += bk.rent[b] * bk.occ[b]; st += bk.stock[b]; }
  const per = inc / st;
  console.log(`\n${K} seed ${SEED} month ${m}  class idx ${f(e.rentIdx?.[K] ?? e.rent?.[K] ?? NaN, 3)}`);
  console.log("  band  stock k  occ%   swing  prem   inc/class  px      L.swing  seen g%  locRisk g%");
  for (let b = 0; b < bk.stock.length; b++) {
    if (!(bk.stock[b] > 0)) continue;
    const seen = e.locSeen?.[K];
    console.log(`  ${b}     ${String(Math.round(bk.stock[b] / 1e3)).padStart(6)}  ${f(100 * bk.occ[b] / bk.stock[b], 1).padStart(5)}  ${f(bk.rent[b], 3)}  ${f(bk.prem?.[b], 2)}   ${f(bk.rent[b] * bk.occ[b] / bk.stock[b] / per, 3)}      ${f(K === "multifamily" ? e.flatBands?.px?.[b] : NaN, 3).padStart(6)}  ${f(e.locBands?.[K]?.rent?.[b], 3)}    ${f(100 * (seen?.g?.[b] ?? NaN), 2)}    ${f(100 * (e.locRisk?.[K]?.g?.[b] ?? NaN), 2)}`);
  }
}
