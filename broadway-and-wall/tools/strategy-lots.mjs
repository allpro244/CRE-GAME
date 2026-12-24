// WHY A BUILDER'S LAND IS CHEAP (FINDINGS_STRATEGIES.md): for lots that pencil, what the Land page's residual says against
// what the Build desk's own figures would leave for land after the same 17% margin, with the residual's cut for other lots
// that would build first (queue_factor) taken apart from the rest. Nobody plays; the lots are read at 20, 40 and 60 months.
//   node tools/strategy-lots.mjs <market seed> <map seed> [size]
import { rsEngine } from "../test/rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const [econ, city, size = "town"] = process.argv.slice(2);
const E = await rsEngine(), c = makeCity("somewhere", +city, { size, density: "village", streets: "natural", parks: "medium" }), P = c.parcels, B = Object.keys(P);
E.normalizeParcels(P);
let g = E.firstListings(E.newGame(+econ, P, 2_500_000, undefined, { citySize: size, cityLots: B.length }), P, B); E.loadTown(P, c.adjacency);
const desk = (bbl, s, floors, price) => {
  const q = E.planDevelopment(g, P, bbl, s.use, floors, s.coverage, "gmp", undefined, s.product ? { groundRetail: "auto", product: s.product } : { groundRetail: "auto" }, undefined, 0.5, price);
  if (!q || !(q.stabNoi > 0)) return null;
  const worth = q.stabNoi / (q.exitYield / 100);
  return { use: s.use, floors, left: worth / 1.17 - (q.basisTotal - price) - (q.leaseUpForgone ?? 0), basis: q.basisTotal, yoc: q.yieldOnCost, cap: q.marketCap };
};
for (let m = 1; m <= 60; m++) {
  g = E.advanceMonth(g, P, B, c.adjacency); if (m % 20) continue;
  for (const p of E.sitesThatPencil(g, P, 999).slice(0, 40)) {
    const r = E.resolveRec(P, g, p.bbl), s = E.landRead(r, g.econ).scheme; if (!s?.work) continue;
    const same = desk(p.bbl, s, s.floors, p.value); if (!same) continue;
    let best = same;
    for (const x of [s, ...(s.all ?? []).filter((x) => x.scheme && x.psf > 0).map((x) => ({ use: x.use, ...x.scheme }))])
      for (const f of new Set([x.floors, Math.ceil(x.floors / 2), 2, 1])) if (f <= x.floors) { const q = desk(p.bbl, x, f, p.value); if (q && q.left > best.left) best = q; }
    const res = p.builderPsf * r.lotArea;
    console.log(JSON.stringify({ size, econ, m, use: s.use, price: p.value, res, queue: s.work.queue, unqueued: res / s.work.queue, same: same.left, basis: same.basis, yoc: same.yoc, cap: same.cap, best: best.left, bestUse: best.use, bestBasis: best.basis }));
  }
}
process.exit(0);
