// HOW THE TOWN'S RENTERS FIND FLATS, with no player (FLATS_SEARCH_PLAN.md step 0/7).
// Each year: flats vacancy, the flats rent index against pay, lease ends and
// the share that moved (1 - renewal conversion), move-outs by reason, flats
// let a year against the island's flats (turnover), and, at the end, rent
// paid and building score by renter income quintile.
//   CITY_SEEDS=1 SEED=0 YEARS=8 node tools/flats-search.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const YEARS = +(process.env.YEARS ?? 8), seedIx = +(process.env.SEED ?? 0);
const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
let g = E.newGame(seed, parcels);
g = E.firstListings(g, parcels, bbls);
const t0 = Date.now();
const pct = (x) => (100 * x).toFixed(1);
const vac = () => 1 - (g.econ.occupied?.multifamily ?? 0) / Math.max(1, g.econ.stock?.multifamily ?? 1);
const rent0 = g.econ.rentIdx.multifamily, pay0 = g.econ.wageIdx ?? 1;
console.log(`seed ${seedIx}: flats stock ${Math.round(g.econ.stock?.multifamily ?? 0)} sf`);
console.log("year  vac%  rent/rent0  pay/pay0  leaseEnds  moved%  islandHH  movedIn/yr  turnover%  out: rent afford job buy jobloss evict other ended  ms/month");
let acc = null;
for (let y = 1; y <= YEARS; y++) {
  acc = { ends: 0, moves: 0, inn: 0, out: {}, vac: 0 };
  const ty = Date.now();
  for (let k = 0; k < 12; k++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const f = g.households?.flow ?? {};
    acc.ends += f.leaseEnds ?? 0; acc.moves += f.leaseMoves ?? 0; acc.inn += f.movedIn ?? 0;
    for (const [r, w] of Object.entries(f.out ?? {})) acc.out[r] = (acc.out[r] ?? 0) + w;
    acc.vac += vac() / 12;
  }
  const r = g.households, a = r?.a;
  let isl = 0;
  if (a) for (let i = 0; i < r.n; i++) if (a.ten[i] === 0 && a.blk[i] >= 0) isl += a.wt[i];
  const o = acc.out;
  console.log(`${String(y).padStart(4)} ${pct(acc.vac).padStart(5)}  ${(g.econ.rentIdx.multifamily / rent0).toFixed(3).padStart(10)}  ${((g.econ.wageIdx ?? 1) / pay0).toFixed(3).padStart(8)}  ${Math.round(acc.ends).toString().padStart(9)}  ${pct(acc.moves / Math.max(1, acc.ends)).padStart(6)}  ${Math.round(isl).toString().padStart(8)}  ${Math.round(acc.inn).toString().padStart(10)}  ${pct(acc.inn / Math.max(1, isl)).padStart(9)}  ` +
    ["rent", "afford", "job", "buy", "jobloss", "evict", "other", "ended"].map((k) => Math.round(o[k] ?? 0)).join(" ") + `  ${Math.round((Date.now() - ty) / 12)}`);
}
// rent paid and building score by renter income quintile (island renters, end of run)
{
  const r = g.households, a = r?.a;
  const scoreOf = new Map();
  const rows = [];
  for (let i = 0; a && i < r.n; i++) {
    if (a.ten[i] !== 0 || a.blk[i] < 0) continue;
    const bbl = r.blocks[a.blk[i]];
    let sc = scoreOf.get(bbl);
    if (sc === undefined) { const rec = E.resolveRec(parcels, g, bbl); sc = rec ? E.overallScore(rec, g.econ, "multifamily") : NaN; scoreOf.set(bbl, sc); }
    const pay = (e, w) => (e === -1 || e === -2 ? 0 : w);   // no earner, or out of work (its wage is the one it lost)
    const inc = pay(a.emp1[i], a.wage1[i]) + pay(a.emp2[i], a.wage2[i]) + pay(a.emp3[i], a.wage3[i]);
    rows.push({ inc, rent: a.rent[i], sc, w: a.wt[i] });
  }
  rows.sort((p, q) => p.inc - q.inc);
  const W = rows.reduce((t, x) => t + x.w, 0);
  console.log("income quintile  income/yr  rent/mo  rent/income%  building score (mean, sd)");
  let cum = 0, q = 0, bucket = [];
  const flush = () => {
    if (!bucket.length) return;
    const w = bucket.reduce((t, x) => t + x.w, 0);
    const m = (f) => bucket.reduce((t, x) => t + x.w * f(x), 0) / w;
    const inc = m((x) => x.inc), rent = m((x) => x.rent), sc = m((x) => x.sc), sd = Math.sqrt(Math.max(0, m((x) => (x.sc - sc) ** 2)));
    console.log(`${String(q + 1).padStart(15)}  ${Math.round(inc).toString().padStart(9)}  ${Math.round(rent).toString().padStart(7)}  ${pct((12 * rent) / Math.max(1, inc)).padStart(12)}  ${sc.toFixed(1)}, ${sd.toFixed(1)}`);
    bucket = []; q++;
  };
  for (const x of rows) { bucket.push(x); cum += x.w; if (cum >= (W * (q + 1)) / 5 - 1e-9) flush(); }
  flush();
}
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s`);
