// MDGA instrument — CAN THE ISLAND'S HOUSEHOLDS CARRY ITS PRIME FLATS?
// Each sampled year: the wage index against the flats' rent index (growth from
// month 1); the island's renters by the quality band of their block (median
// pay, median rent a month, rent over pay, share over the landlord's 50%
// screen); and, for each band's typical flat, how many renter households in
// the region (island and across the water) could pass the screen for it,
// against how many such flats there are.
//   pnpm engine && node tools/mdga/flat-incomes.mjs     SEED=7919 YEARS=1,5,10,15,20
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ?? join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919);
const YEARS = (process.env.YEARS ?? "1,5,10,15,20").split(",").map(Number);
const f = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const wq = (xs, q) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a.v - b.v); const W = s.reduce((t, x) => t + x.w, 0); let acc = 0; for (const x of s) { acc += x.w; if (acc >= q * W) return x.v; } return s[s.length - 1].v; };
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
let w0, r0;
const last = Math.max(...YEARS) * 12;
for (let m = 1; m <= last; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  const e = g.econ;
  if (m === 1) { w0 = e.wageIdx ?? 1; r0 = e.rentIdx.multifamily; }
  if (m % 12 || !YEARS.includes(m / 12)) continue;
  const r = g.households;
  const a = r?.a;
  if (!a) { console.log(`month ${m}: register packed or missing`); continue; }
  // each block's band and flat count
  const bandOf = new Map(), lets = new Map();
  r.blocks.forEach((bbl, idx) => {
    const rec = E.resolveRec(parcels, g, bbl);
    if (!rec || rec.class !== "multifamily" || !(rec.bldgArea > 0)) return;
    const sc = E.overallScore(rec, e, "multifamily", E.streetCondIdxAt(g, rec));
    bandOf.set(idx, Math.max(0, Math.min(9, Math.floor(sc / 10))));
  });
  const byBand = new Map(), renters = [];
  for (let i = 0; i < r.n; i++) {
    const t = a.ten[i], w = a.wt[i];
    if (!(w > 0)) continue;
    const pay = a.wage1[i] + a.wage2[i] + a.wage3[i];
    if (t === E.TEN_RENT || t === E.TEN_MAINLAND) renters.push({ v: pay, w });
    if (t !== E.TEN_RENT) continue;
    const b = bandOf.get(a.blk[i]);
    if (b === undefined) continue;
    const x = byBand.get(b) ?? { pay: [], rent: [], ratio: [], over: 0, W: 0 };
    x.pay.push({ v: pay, w }); x.rent.push({ v: a.rent[i], w }); x.ratio.push({ v: pay > 0 ? 12 * a.rent[i] / pay : Infinity, w });
    if (!(pay > 0) || 12 * a.rent[i] / pay > 0.5) x.over += w;
    x.W += w;
    byBand.set(b, x);
  }
  const RW = renters.reduce((t, x) => t + x.w, 0);
  console.log(`\n=== seed ${SEED} year ${m / 12}: wage index x${f((e.wageIdx ?? 1) / w0, 2)} · flats rent index x${f(e.rentIdx.multifamily / r0, 2)} · region renter households ${f(RW)} (median pay $${f(wq(renters, 0.5))}, p90 $${f(wq(renters, 0.9))}, p99 $${f(wq(renters, 0.99))})`);
  console.log("  band  island hh  med pay   med rent/mo  rent/pay  over 50%   pay to pass $  region hh who could  per flat");
  for (const b of [...byBand.keys()].sort((p, q) => p - q)) {
    const x = byBand.get(b);
    const rent = wq(x.rent, 0.5), need = 24 * rent;   // 12 x rent / 0.5
    const can = renters.reduce((t, y) => t + (y.v >= need ? y.w : 0), 0);
    console.log(`  ${b}     ${f(x.W).padStart(7)}   $${f(wq(x.pay, 0.5)).padStart(7)}  $${f(rent).padStart(6)}       ${f(100 * wq(x.ratio, 0.5), 0).padStart(3)}%     ${f(100 * x.over / x.W, 0).padStart(3)}%      $${f(need).padStart(7)}      ${f(can).padStart(7)}          ${f(can / x.W, 1)}`);
  }
}
