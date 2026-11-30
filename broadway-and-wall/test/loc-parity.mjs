// ONE QUANTITY, ONE ANSWER: WHAT THE MARKET CHARGES FOR A LOCATION'S RISK
// (2026-11-29, playtest F21).
//
// Every buyer adds a location risk premium to its required yield
// (propmarket.ts dealView -> valueTo), and the appraiser adds the same premium
// to the building's cap (value.ts capRateFor) — both from one function,
// value.ts locRiskPremium. Before, the appraiser read location off the cap
// grid's slope in the address alone, and a let building's bids scattered
// around its appraisal by the premium (tools/value-parity.mjs: corr -0.76).
// This asserts the wiring cannot come apart again:
//   - the buyers' premium IS locRiskPremium, building by building;
//   - the appraiser's cap carries exactly that premium over the grid's cap;
//   - the premiums average to nothing over each class's stock (the class
//     read is the ordinary building's cap);
//   - the prints carry the premium they were struck with, so the grid is
//     fitted net of it;
//   - the band record is finite and its first year is not a guard constant
//     (no band's annual swing reads in the hundreds of points).
//
//   pnpm engine && node test/loc-parity.mjs     (~1-2 min: 36 months, seed 12007)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const K = ["office", "retail", "multifamily", "industrial"];

console.log("\nLOCATION RISK — one premium, read by every buyer and the appraiser\n");
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
check(!g.econ.locRisk || K.every((k) => !g.econ.locRisk[k]), "the opening reads no premium: nothing has been watched yet");
const MONTHS = 36;
for (let m = 0; m < MONTHS; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}
const e = g.econ;
check(K.every((k) => e.locRisk?.[k]), `by month ${g.month} every class has a table (two years of the bands' record)`);
check(K.every((k) => (e.locRisk?.[k]?.prem ?? []).every(Number.isFinite) && (e.locRisk?.[k]?.g ?? []).every(Number.isFinite)), "every band's premium and growth is finite");

// the record's annual swings: none in the hundreds of points (the 1e-6 guard
// once read 3,322 points on a thin industrial band at month 3)
let worst = 0, worstAt = "";
for (const k of K) {
  const seen = e.locSeen?.[k];
  if (!seen?.na) continue;
  const fill = 1 - Math.pow(1 - 1 / 120, seen.na);
  seen.v.forEach((v, b) => { const sg = Math.sqrt(Math.max(0, v / fill)) * 100; if (sg > worst) { worst = sg; worstAt = `${k} band ${b}`; } });
}
check(worst < 200, `the widest annual swing any band remembers is ${worst.toFixed(0)} points (${worstAt}); a symmetric growth rate cannot pass 200`);

// the premiums average to nothing over each class's stock
for (const k of K) {
  const t = e.locRisk?.[k], bk = e.bands?.[k];
  if (!t || !bk) continue;
  let w = 0, a = 0, absA = 0;
  bk.stock.forEach((st, b) => { if (st > 0) { w += st; a += st * t.prem[b]; absA += st * Math.abs(t.prem[b]); } });
  // the table is centred on the stock as it stood when it was built; the bands move within the month
  check(Math.abs(a / w) <= 0.05 * Math.max(0.2, absA / w), `${k}: stock-weighted premium ${(a / w).toFixed(3)} pt against a mean size of ${(absA / w).toFixed(2)} pt`);
}

// building by building: the buyers' premium, the appraiser's, and the function
let n = 0, offBuyer = 0, offAppr = 0, nonzero = 0;
const bare = { ...e, locRisk: undefined };
for (const bbl of bbls) {
  const rec = E.resolveRec(parcels, g, bbl);
  if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || !K.includes(rec.class)) continue;
  const cond = E.initialCondition(rec);
  const q = E.initialCondIdx(rec, g.month, cond);
  const mark = E.assetValue(rec, e, cond, q);
  if (!(mark > 0)) continue;
  const view = E.dealView(g, rec, bbl, mark, cond, q);
  if (!view) continue;
  // A listed building is read as it stands (dealView takes the listing's
  // condition over the one passed in, as the appraiser's marketAppraisal
  // does), so every term below is read at the condition the buyer saw.
  const f = E.locRiskPremium(e, rec, rec.class, view.condIdx).prem;
  n++;
  if (f !== 0) nonzero++;
  if (Math.abs(view.locPrem - f) > 1e-12) offBuyer++;
  const withP = E.capRateFor(rec, e, view.cond, view.condIdx), without = E.capRateFor(rec, bare, view.cond, view.condIdx);
  // the cap's 2-20% guard can bind on a broken input only; away from it the difference is the premium exactly
  if (withP > 2 && withP < 20 && without > 2 && without < 20 && Math.abs(withP - without - f) > 1e-9) offAppr++;
  if (n >= 400) break;
}
check(n > 100 && nonzero > n / 4, `${n} buildings read, ${nonzero} with a premium`);
check(offBuyer === 0, `the buyers' premium is locRiskPremium on every one (${offBuyer} off)`);
check(offAppr === 0, `the appraiser's cap carries exactly that premium over the grid's (${offAppr} off)`);

// the prints carry the premium they were struck with
const recent = (g.capTape ?? []).filter((p) => p.m > 26);
const withLp = recent.filter((p) => p.lp !== undefined && p.lp !== 0);
check(recent.length > 20 && withLp.length > recent.length / 4, `${withLp.length} of ${recent.length} prints since month 27 carry their premium`);

console.log(bad ? `\nloc-parity: ${bad} FAILED\n` : "\nloc-parity: OK\n");
process.exit(bad ? 1 : 0);
