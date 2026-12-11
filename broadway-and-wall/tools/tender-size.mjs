// THE TENDER AGAINST THE JOB'S SIZE (2026-12-11).
//
// What a job is let at against the cost index (contractors.ts tenderQuote:
// `ratio`), by the job's size, at several seeds and dates. Each size is
// quoted on 400 site keys, so each bidder's estimate error (BID_SD, keyed on
// the site and its season) is sampled 400 times: the mean is the systematic
// part (each contractor's markup on how far the job overbooks its crews, the
// out-of-town builder's price, the index's lag), the sd the estimate error.
// Beside it, `exp`: the expected tender the land residual prices
// (contractors.ts expectedTenderRatio, the same bids with the errors
// integrated out). `out` is the share of sites the out-of-town builder wins.
//
//   pnpm engine && node tools/tender-size.mjs            # seeds 550991,12007,11 at months 24,72,144,216
//   SEEDS=550991 MONTHS=72 node tools/tender-size.mjs
//
// Measured on main at 2f892b3e (before the residual read it), ratio mean±sd:
//
//   seed   month  3k sf        26k sf       52k sf       130k sf      260k sf
//   550991   72   0.985±.037   1.091±.043   1.156±.055   1.249±.048   1.262±.058
//   550991  144   0.904±.035   0.991±.034   1.079±.050   1.206±.046   1.244±.058
//   12007   144   0.971±.034   1.031±.033   1.084±.033   1.186±.051   1.184±.053
//   12007   216   0.886±.036   0.939±.035   0.984±.035   1.095±.038   1.188±.053
//   11      144   0.997±.035   1.044±.036   1.083±.038   1.141±.044   1.152±.051
//   11      216   0.907±.034   0.954±.034   0.997±.034   1.083±.039   1.109±.047
//
// Within one month the mean climbs 15-35% from the smallest job to the
// largest; the estimate error is ±3-6%. In a month the locals cannot bond
// (seed 12007 m24) every size goes out of town, and the small jobs most dear
// (the site team's travel over a small job: 1.41 at 3k sf).
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const T = join(dirname(fileURLToPath(import.meta.url)), "..", "test");
const { assertFreshBundle } = await import(join(T, "fresh.mjs"));
assertFreshBundle();
const E = await import(join(T, ".engine.mjs"));
const { loadCity } = await import(join(T, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "550991,12007,11").split(",").map(Number);
const MONTHS = (process.env.MONTHS ?? "24,72,144,216").split(",").map(Number);
const SIZES = [3000, 6500, 13000, 26000, 52000, 78000, 130000, 260000];
const K = 400;
let worst = 0;
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let m = 0;
  for (const M of MONTHS) {
    while (m < M) { if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; g = E.advanceMonth(g, parcels, bbls, adjacency); m++; }
    const B = g.econ.gcs;
    console.log(`seed ${seed} m${M}  index ${(B.idx * 100).toFixed(1)}% over direct cost`);
    for (const sf of SIZES) {
      let sum = 0, sq = 0, n = 0, out = 0;
      for (let k = 0; k < K; k++) {
        const q = E.tenderQuote(g, `size-probe-${k}`, sf);
        if (!q) continue;
        sum += q.ratio; sq += q.ratio ** 2; n++; if (q.gc === -1) out++;
      }
      const mu = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mu * mu));
      const ex = E.expectedTenderRatio(g.econ, sf);
      worst = Math.max(worst, Math.abs(ex - mu));
      console.log(`  ${String(sf).padStart(7)} sf  tender ${mu.toFixed(3)} ± ${sd.toFixed(3)}  exp ${ex.toFixed(3)}  out ${Math.round(100 * out / n)}%`);
    }
  }
}
console.log(`\nworst |exp - sampled mean| ${worst.toFixed(3)} (the sampled mean's own error is about sd/20)`);
