// MDGA instrument — BUILD, SELL IT EMPTY ON DELIVERY: does it pay?
// Each lot: a cash-paid scheme (no loan, so no interest muddies the basis),
// nothing ever leased (every letter declined, auto-lease off), listed on the
// delivery month at the file's value (quiet), the offer taken when it nears
// the ask or is about to lapse. Reports cost basis, the file's mark, and the
// price, against each other.
//   pnpm engine && node tools/mdga/empty-flip.mjs        LOTS=6 SEED=7919 USE=office START=36
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919);
const LOTS = Number(process.env.LOTS ?? 6);
const USE = process.env.USE ?? "office";
const START = Number(process.env.START ?? 36);
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;
const step = (g) => { g = E.advanceMonth(g, parcels, bbls, adjacency); if (g.gameOver) g = { ...g, gameOver: null }; g.cash = Math.max(g.cash, 1e8); return g; };

let w = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
for (let m = 0; m < START; m++) { w = E.advanceMonth(w, parcels, bbls, adjacency); if (w.gameOver) w = { ...w, gameOver: null, cash: 5e6 }; }
const cands = [];
for (const b of bbls) {
  const rec = E.resolveRec(parcels, w, b);
  if (rec?.class !== "land" || w.holdings[b] || !rec.lotArea || rec.lotArea < 4000) continue;
  if (E.zoneUseBar(rec, USE, w.econ)) continue;
  cands.push({ b, s: rec.demandScore ?? 0 });
}
cands.sort((a, b) => b.s - a.s);
// spread across the top half of the ranking, not only the best corners
const pick = [];
for (let i = 0; i < LOTS; i++) pick.push(cands[Math.floor((i * cands.length) / LOTS / 2)]);

const out = [];
for (const { b } of pick) {
  let g = structuredClone(w);
  const rec = E.resolveRec(parcels, g, b);
  const land = Math.round(E.landValue(rec, g.econ));
  g.holdings[b] = { bbl: b, costBasis: land, tenants: [], boughtM: g.month, condition: "good", loan: null, cfHistory: [], autoLease: false, stance: 0 };
  g.cash = 1e9;
  const cov = E.MAX_COVERAGE[USE] ?? 0.7;
  // the scheme the build desk likes best: the floor count with the highest
  // hurdle ratio (yield on cost against the exit yield plus the margin);
  // PENCIL=1 builds only where that clears 1, as a player reading the desk would
  const top = Math.min(20, E.maxFloorsFor(rec, cov, USE));
  let fl = 0, plan = null;
  for (let f = 2; f <= top; f++) {
    const p = E.planDevelopment(g, parcels, b, USE, f, cov, "gmp");
    if (p && !p.err && (!plan || p.hurdleRatio > plan.hurdleRatio)) { plan = p; fl = f; }
  }
  if (!plan) { console.log(b, "no plan"); continue; }
  if (process.env.PENCIL && plan.hurdleRatio < 1) { console.log(`${b} skip: best ${fl}fl hurdle ${plan.hurdleRatio.toFixed(2)}`); continue; }
  const r = E.startDevelopment(g, parcels, b, USE, fl, cov, "gmp");
  if (r.err) { console.log(b, r.err); continue; }
  g = r.s;
  const t0 = g.month;
  // the lease-up reserve (TI/LC/carry) is in the budget and the basis, but a
  // cash-paid job never draws it (dev.ts: it rides on a loan as undrawn room),
  // so the cash actually out is the basis less the reserve
  let reserve = 0;
  while (g.developments[b]) { reserve = g.developments[b].leaseUpReserve ?? 0; g = step(g); }
  const del = g.month;
  let h = g.holdings[b];
  const basis = h.costBasis - reserve;
  const file0 = E.ownedHoldingValue(g, parcels, h);
  const sf = E.resolveRec(parcels, g, b).bldgArea;
  const x = E.listForSale(g, parcels, b, Math.round(file0), "quiet");
  if (x.err) { console.log(b, x.err); continue; }
  g = x.s;
  let sold = null, best = 0;
  while (g.month < del + 12) {
    g = step(g);
    for (const l of [...g.lois].filter((l) => l.bbl === b)) g = E.respondLOI(g, parcels, l.id, "decline").s;
    for (const a of [...(g.asks ?? [])].filter((a) => a.bbl === b)) g = E.answerAsk(g, parcels, a.id, "decline").s;
    h = g.holdings[b];
    const o = h?.sale?.offer;
    if (!o) continue;
    best = Math.max(best, o.price);
    if (o.price >= 0.97 * h.sale.ask || g.month >= o.expiresM - 1 || g.month >= del + 11) {
      const occ = E.physicalOcc(E.resolveRec(parcels, g, b), h);
      const y = E.acceptSaleOffer(g, parcels, b);
      if (!y.err && !y.s.holdings[b]) { sold = { px: o.price, m: g.month, occ, from: o.from }; g = y.s; break; }
    }
  }
  const row = { b, fl, sf, buildM: del - t0, land, basis, file0, sold, best };
  out.push(row);
  console.log(`${b} ${fl}fl ${(sf / 1e3).toFixed(0)}k sf | plan YoC ${plan.yieldOnCost.toFixed(2)}% vs exit ${plan.exitCap.toFixed(2)}% (hurdle ${plan.hurdleRatio.toFixed(2)}) |`);
  console.log(`    built ${del - t0}m | land ${M(land)} cash out ${M(basis)} (+${M(reserve)} unspent reserve) (${(basis / sf).toFixed(0)}/sf) | file at delivery ${M(file0)} (${(file0 / basis).toFixed(2)}x basis) | ` +
    (sold ? `SOLD m+${sold.m - del} at ${M(sold.px)}, occ ${(sold.occ * 100).toFixed(0)}%, to ${sold.from} = ${(sold.px / basis).toFixed(2)}x basis` : `unsold, best offer ${M(best)}`));
}
const s = out.filter((r) => r.sold);
if (s.length) {
  const med = (a) => { const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  console.log(`\n${s.length}/${out.length} sold empty within a year; median price/basis ${med(s.map((r) => r.sold.px / r.basis)).toFixed(2)}x, median file/basis ${med(out.map((r) => r.file0 / r.basis)).toFixed(2)}x`);
}
