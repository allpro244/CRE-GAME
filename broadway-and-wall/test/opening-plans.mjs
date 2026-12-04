// THE OPENING HAS THE LAST LEAD'S PLANS ON FILE (step 7 PR 7.05).
//
//   pnpm engine && node test/opening-plans.mjs
//
// seedOpeningPipeline seeds the schemes decided in the last lead and not yet
// started, so the first months have ground to break (before: plans went
// 4 -> 31 over the first year and flats under construction fell from 2.63%
// to 0.24% before the wave). Reports plans pending and the flats share by
// month for two years.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const plans0 = g.cityPlans ?? [];
ok(plans0.length > 0, `the town opens with ${plans0.length} plans on file`);
ok(plans0.every((p) => p.decidedM <= 0 && p.breakM >= 1), "each was decided before the opening and breaks ground after it");
const breaks = plans0.map((p) => p.breakM).sort((a, b) => a - b);
ok(breaks.length < 2 || breaks[breaks.length - 1] > breaks[0], `ground-breaks staggered over the lead (months ${breaks[0]}..${breaks[breaks.length - 1]})`);
const mf = [];
for (let m = 0; m < 24; m++) {
  const e = g.econ;
  mf.push((e.pipeline?.multifamily ?? 0) / Math.max(1, e.stock.multifamily));
  if (m % 3 === 0) console.log(`      m${m}: plans ${(g.cityPlans ?? []).length}, flats under construction ${(100 * mf[m]).toFixed(2)}% of stock`);
  g = E.advanceMonth(g, parcels, bbls, adjacency);
}
// Reported, not asserted: whether the filed plans start is the ground-break
// re-test's (SHELVE_AT today, the land contract's in 7.12), not this seed's.
console.log(`      year-1 low of flats under construction ${(100 * Math.min(...mf.slice(0, 12))).toFixed(2)}% against ${(100 * mf[0]).toFixed(2)}% at the opening`);
process.exit(fails ? 1 : 0);
