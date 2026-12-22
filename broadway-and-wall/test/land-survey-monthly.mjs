// THE LAND SURVEY IS READ ROUND THE YEAR, NOT IN ONE DAY.
//
//   node test/land-survey-monthly.mjs
//
// The whole 24-lot panel was surveyed in one month a year, and the appraisers
// took the year's evidence in one step: over fifty years in four towns the
// land level stood exactly still in 72-82% of months and every lot in town
// repriced at once in the month after the survey, by as much as x2.17. The
// panel is now read two lots a month at the same weight.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {harnessEngine} from "./rs-engine.mjs";
const E = await harnessEngine();
const { makeCity } = await import(join(HERE, "..", "src", "citygen", "index.mjs"));

let bad = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? "OK  " : "FAIL"}  ${msg}`); if (!cond) bad++; };
console.log("\nTHE LAND SURVEY, ROUND THE YEAR\n");

// Two towns: in one every lot draws a bid; in the other the land market is quiet and most lots draw none. A lot
// nobody bids on is censored, so a year in which fewer than half the panel draws a bid prints nothing (#653).
for (const [SEED, lively] of [[3, true], [99, false]]) {
  console.log(`town ${SEED}, ${lively ? "a lively" : "a quiet"} land market`);
  const parcels = E.normalizeParcels(makeCity("somewhere", SEED, { size: "city" }).parcels);
  const bbls = Object.keys(parcels);
  let g = E.firstListings(E.newGame(SEED, parcels, 2_500_000, undefined, { citySize: "city", cityLots: bbls.length }), parcels, bbls);
  const idx = [g.econ.landIdx], read = [];
  for (let m = 0; m < 36; m++) {
    g = E.advanceQuarter(g, parcels, bbls);
    idx.push(g.econ.landIdx);
    const [at, tried, drew] = g.econ.landSurveyTally?.at(-1) ?? [];
    read.push({ m: g.month, tried: at === g.month ? tried : 0, drew: at === g.month ? drew : 0,
      printed: (g.landTape ?? []).filter((p) => p.kind === "s" && p.m === g.month).length });
  }
  ok(read.every((r) => r.tried === 2), "the panel is read two lots a month, every month");
  // the rule, month by month, once a full year of reads stands behind it
  const wrong = read.filter((r, i) => {
    if (i < 11) return false;
    const yr = read.slice(i - 11, i + 1), tried = yr.reduce((a, x) => a + x.tried, 0), drew = yr.reduce((a, x) => a + x.drew, 0);
    return r.printed !== (2 * drew < tried ? 0 : r.drew);
  });
  ok(!wrong.length, `each month prints every lot that drew a bid, or nothing in a year when under half did (${wrong.length} months broke it)`);
  const last = read.slice(-12), drew = last.reduce((a, r) => a + r.drew, 0);
  ok(lively ? drew >= 18 : drew < 12, `the town is what this check needs: ${drew} of the last year's 24 lots drew a bid`);
  const months = last.filter((r) => r.printed).length;
  if (lively) ok(months >= 9, `the last year's survey indications arrived in ${months} different months (one, before)`);
  const perYear = (g.landTape ?? []).filter((p) => p.kind === "s" && p.m > g.month - 12).reduce((a, p) => a + p.w, 0);
  ok((!lively || perYear > 0) && perYear <= 12 + 1e-9, `the year's survey evidence is no more than the panel's 24 lots at half weight (${perYear.toFixed(1)} of 12)`);
  let worst = 0;
  for (let i = 13; i < idx.length; i++) worst = Math.max(worst, Math.abs(Math.log(idx[i] / idx[i - 1])));
  ok(worst < Math.log(1.25), `no month in years 2-3 moves the town's land level by a quarter (largest x${Math.exp(worst).toFixed(2)})`);
}
console.log(bad ? `\nland-survey-monthly: ${bad} FAILED\n` : "\nland-survey-monthly: ok\n");
process.exit(bad ? 1 : 0);
