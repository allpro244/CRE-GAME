// THE FORECAST RECORD (competitor rebuild step 9, PR 9.04; design step9-final
// §4.1). Each quarter every living firm writes, for each class it holds, its
// raw own view of real rent growth (cls + 2·tilt) and the street's (cls), and
// a year later scores both against what the class did (forecastRecord.ts).
// From 9.05 the firm's own tilt is weighted by it (forecastLambda, Bates &
// Granger with a two-observation prior): λ stays inside (0, 2) and is 1
// before a firm's first scored year.
//
// Checks: the pending list stays within 4 quarters × the classes held; no
// pending forecast is older than a year; scored weights stay under 1/ALPHA;
// every error sum is finite and non-negative. Reports per-firm MSE, own
// against street, and the cross-sectional SD of the firms' stated forecasts
// (growthBelief) against the 0.3-1.7 pp band in plans.ts FORECAST_SD_G.
//
//   pnpm engine && node test/forecast-record.mjs
//   SEED=... MONTHS=...      defaults: seed 11, 30 months
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = +(process.env.SEED ?? 11);
const MONTHS = +(process.env.MONTHS ?? 30);
const K = ["office", "retail", "multifamily", "industrial"];   // types.ts BUILT_CLASSES, in its order (the fc class index)
const NMAX = 1 / E.BELIEF_ALPHA;
// a firm's mean squared errors in a class, own and street (null before its first scored year), for the report
const forecastMse = (r, k) => { const t = r.fc?.e?.[k]; return t && t[2] > 0 ? { own: t[0] / t[2], st: t[1] / t[2] } : null; };

let fails = 0;
const fail = (msg) => { if (fails++ < 20) console.log("FAIL " + msg); };
const sd = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const q = (xs, p) => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN; };
const t0 = Date.now();
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const sds = Object.fromEntries(K.map((k) => [k, []]));
let written = 0, scoredFirms = 0;
for (let i = 0; i < MONTHS; i++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.month % 3 !== 0) continue;
  const live = (g.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
  for (const r of live) {
    const p = r.fc?.p ?? [];
    if (p.length % 5) fail(`${r.id} pending length ${p.length}`);
    const classes = new Set();
    for (let j = 0; j < p.length; j += 5) {
      classes.add(p[j + 1]);
      if (p[j] <= g.month - E.FORECAST_H_M) fail(`${r.id} m${g.month}: pending forecast from m${p[j]} past its year`);
      if (![p[j + 2], p[j + 3], p[j + 4]].every(Number.isFinite)) fail(`${r.id} non-finite pending ${p.slice(j, j + 5)}`);
      if (p[j] === g.month) written++;
    }
    if (p.length / 5 > 4 * Math.max(1, classes.size)) fail(`${r.id} m${g.month}: ${p.length / 5} pending for ${classes.size} classes`);
    for (const k of K) {
      const t = r.fc?.e?.[k];
      if (!t) continue;
      if (!(t[0] >= 0 && t[1] >= 0 && t[2] > 0 && t[2] <= NMAX + 1e-9)) fail(`${r.id} ${k} sums ${t}`);
    }
    for (const k of K) {
      const lam = E.forecastLambda(r, k);
      if (!r.fc?.e?.[k] ? lam !== 1 : !(lam > 0 && lam < 2)) fail(`${r.id} ${k} lambda ${lam}`);
    }
  }
  // the spread of what the firms say (their stated belief, optimism and guard included)
  E.reading(g, () => {
    for (const k of K) {
      const xs = live.map((r) => E.growthBelief(g, r, E.mindOf(g, r), k, 0)).filter(Number.isFinite);
      if (xs.length >= 5) sds[k].push(sd(xs) * 100);
    }
  });
}
const live = (g.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
console.log(`seed ${SEED}, ${MONTHS} months to m${g.month}: ${live.length} living firms, ${written} forecasts written (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
for (const k of K) {
  const rows = live.map((r) => forecastMse(r, k)).filter(Boolean);
  scoredFirms += rows.length;
  const rel = rows.map((x) => x.own / Math.max(1e-12, x.st));
  const beat = rows.filter((x) => x.own < x.st).length;
  const lams = live.filter((r) => r.fc?.e?.[k]).map((r) => E.forecastLambda(r, k));
  console.log(`  ${k.padEnd(12)} scored firms ${String(rows.length).padStart(3)}  RMSE own p50 ${(Math.sqrt(q(rows.map((x) => x.own), 0.5)) * 100).toFixed(2)} pp, street ${(Math.sqrt(q(rows.map((x) => x.st), 0.5)) * 100).toFixed(2)} pp  MSE own/street p10/p50/p90 ${[0.1, 0.5, 0.9].map((p) => q(rel, p).toFixed(2)).join("/")}  own beat street ${beat}/${rows.length}  λ p10/p50/p90 ${[0.1, 0.5, 0.9].map((p) => q(lams, p).toFixed(2)).join("/")}  stated SD p50 ${q(sds[k], 0.5).toFixed(2)} pp (band 0.3-1.7)`);
}
if (MONTHS >= 15 && !scoredFirms) fail("no firm had a scored year");
if (!written) fail("no forecast written");
console.log(fails ? `${fails} failure(s)` : "forecast record ok");
process.exit(fails ? 1 : 0);
