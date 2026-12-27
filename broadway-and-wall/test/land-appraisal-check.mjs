// A LOT IS PRICED OFF SALES OF LOTS LIKE IT, AND IT EARNS WHAT ITS FILE SAYS.
//
//   pnpm engine && node test/land-appraisal-check.mjs
//
// Playtest 2026-12-07 (Great City · Frontier): a lot bought for $77K carried
// $127K-$154K on the books and sold for $42K; another's appraisal read $76/sf
// beside a builder's bid of $20/sf. The land read prices a lot by reconciling
// its income approach (the builder's residual, or the car park and the option
// to build) with the district's comparable land sales — and the sales were
// read per foot of zoned envelope, so the few lots that sold (the ones a
// builder could use) set the price of every lot in the district, whatever it
// could carry. Measured (seed 20051, Great City / Frontier, years 1-6): by
// year four nearly every vacant lot was priced off the sales, at a median
// 2.6-3.0x the most the keenest firm in its own land room would pay.
//
// 1. The comps desk reads a land print as its price over the sold lot's own
//    income approach, and carries that ratio to a lot through the lot's own
//    income approach: three sales of the district's best lot at 1.10x its
//    income approach price a poor lot in the same district at 1.10x ITS
//    income approach, not at the best lot's price per buildable foot.
//    That is the day a game opens. From the first month played the sales are read across the town
//    (month/apprmonth.rs read_sales; engine-rs/tests/land_sales_read.rs).
// 2. A vacant lot's year is one statement: what holdingNOIYr books monthly
//    for an owned lot is lotStatementYr's car park less its carry, and the
//    property file shows that statement, not "earns nothing".
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { makeCity } = await import(join(HERE, "..", "src", "citygen", "index.mjs"));

let bad = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? "OK  " : "FAIL"}  ${msg}`); if (!cond) bad++; };
console.log("\nTHE LAND READ, AGAINST SALES OF LOTS LIKE IT\n");

const SEED = Number(process.env.SEED ?? 20051);
const parcels = E.normalizeParcels(makeCity("somewhere", SEED, { size: "city", density: "frontier" }).parcels);
const bbls = Object.keys(parcels);
const g = E.firstListings(E.newGame(SEED, parcels, 1_000_000, undefined, { citySize: "city", cityLots: bbls.length }), parcels, bbls);
const urbanVacant = (s) => bbls.map((b) => E.resolveRec(parcels, s, b))
  .filter((r) => r && (r.class === "land" || !(r.bldgArea > 0)) && r.lotArea > 0 && !s.holdings?.[r.bbl]);

// ---- 1. the comps carry a ratio, through each lot's own income approach
{
  const s = structuredClone(g);
  // no sales yet, and none of the bids the street made for empty lots at the opening: the three sales below are all there is
  s.comps = []; s.landTape = [];
  // the district with the widest spread of income approach per foot of land among its vacant lots
  const byD = new Map();
  E.reading(s, () => {
    for (const rec of urbanVacant(s)) {
      const inc = E.landRead(rec, s.econ).income;
      if (!(inc > 0)) continue;
      const d = rec.district ?? "—";
      if (!byD.has(d)) byD.set(d, []);
      byD.get(d).push({ rec, inc, perEnv: inc });
    }
  });
  let best = null;
  for (const xs of byD.values()) {
    if (xs.length < 2) continue;
    xs.sort((a, b) => a.perEnv - b.perEnv);
    const spread = xs[xs.length - 1].perEnv / xs[0].perEnv;
    if (!best || spread > best.spread) best = { hi: xs[xs.length - 1], lo: xs[0], spread };
  }
  ok(!!best && best.spread > 2, `a district whose lots differ in what they can carry (best lot's income approach per foot of land ${best?.spread.toFixed(1)}x the poorest's)`);
  if (best) {
    const R = 1.1;
    for (let i = 0; i < 3; i++) E.recordComp(s, parcels, best.hi.rec, R * best.hi.inc * best.hi.rec.lotArea, "test buyer", "test seller");
    E.tickLandComps(s);
    const lo = E.landRead(best.lo.rec, s.econ);
    const ratio = lo.sales / lo.income;
    console.log(`     poor lot: income approach $${lo.income.toFixed(2)}/sf, sales read $${(lo.sales ?? 0).toFixed(2)}/sf (${ratio.toFixed(2)}x); price $${lo.psf.toFixed(2)}/sf`);
    ok(Math.abs(ratio / R - 1) < 0.01, `three sales of the district's best lot at ${R}x its income approach read the poor lot at ${R}x its own (${ratio.toFixed(2)}x)`);
    const hi = E.landRead(best.hi.rec, s.econ);
    ok(Math.abs(hi.sales / hi.income / R - 1) < 0.01, `and the lot that sold at ${R}x its own (${(hi.sales / hi.income).toFixed(2)}x)`);
  }
}

// ---- 2. the lot's year: one statement
{
  const lots = urbanVacant(g).slice(0, 200);
  let same = 0, park = 0;
  // the same town with those lots on the player's book
  const own = structuredClone(g);
  for (const { bbl } of lots) own.holdings[bbl] = { bbl, boughtM: g.month, costBasis: 1, loan: null, condition: "standard", tenants: [], cfHistory: [], programsDone: {} };
  E.reading(own, () => {
    for (const rec of lots) {
      const st = E.lotStatementYr(rec, own.econ);
      if (Math.abs(E.holdingNOIYr(rec, own.econ, own.holdings[rec.bbl], own.month) - st.noi) < 1e-6) same++;
      if (st.park > 0) park++;
    }
  });
  ok(lots.length > 0 && same === lots.length, `holdingNOIYr books a lot's car park less its carry, line for line (${same} lots)`);
  console.log(`     ${park} of ${lots.length} lots earn car park takings`);
  const file = readFileSync(join(HERE, "..", "src", "ui", "panels", "file", "PropertyFile.tsx"), "utf8");
  ok(!/earns nothing until/.test(file) && /lotStatementYr/.test(file), "the property file shows the lot's statement, not \"earns nothing\"");
}

console.log(bad ? `\nland-appraisal-check: ${bad} FAILED\n` : "\nland-appraisal-check: ok\n");
process.exit(bad ? 1 : 0);
