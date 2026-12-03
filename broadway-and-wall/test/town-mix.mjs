// WHO OWNS THE TOWN: src/engine/composition.ts holds the numbers of the step-2b
// design (COMPETITORS_REBUILD_PLAN.md §9).
//
//   - the CBP rate and the firm count at the five map sizes (populations and
//     opening builders as measured on seed 7919, city 0, the app's opening),
//     and the count rising with population;
//   - the employer share of the smallest tier and the syndicators' share;
//   - every deed's shares sum to 1, before and after the seats fold them;
//   - largest-remainder seats sum to the count;
//   - the running quota keeps every party within one deed of its target in
//     every cell, and the deal does not depend on the order deeds come in.
//
//   pnpm engine && node test/town-mix.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity } = await import("./city.mjs");

let fail = 0;
const check = (ok, msg) => { console.log(`${ok ? "  ok  " : "  FAIL"}  ${msg}`); if (!ok) fail++; };
const near1 = (s) => Math.abs(Object.values(s).reduce((a, x) => a + x, 0) - 1) < 1e-12;

// ---- the count: [population, builders at the opening, CBP rate, N uncapped, N]
const SIZES = {
  hamlet: [25063, 10, "24.80", 6, 6], town: [56820, 21, "26.08", 15, 15], city: [94181, 35, "30.99", 29, 29],
  metro: [204749, 60, "27.09", 55, 55], giant: [401757, 60, "27.21", 109, 90],
};
for (const [size, [pop, b0, rate, ncbp, n]] of Object.entries(SIZES)) {
  check(E.cbpRate(pop).toFixed(2) === rate, `${size}: CBP rate ${E.cbpRate(pop).toFixed(2)} per 100k (design ${rate})`);
  const free = Math.round(E.cbpRate(pop) * pop / 1e5);
  check(free === ncbp && E.cbpFirms(pop, b0) === n, `${size}: CBP count ${free}, ${E.cbpFirms(pop, b0)} under the ceiling less ${b0} builders (design ${ncbp} -> ${n})`);
}
let prev = 0, rising = true;
for (let pop = 5e3; pop < 2e7; pop *= 1.01) { const x = E.cbpRate(pop) * pop; if (x < prev) rising = false; prev = x; }
check(rising, "the firm count rises with population (5k to 20M)");
check((100 * E.empShare(20_000)).toFixed(2) === "7.44", `employer share, micropolitan: ${(100 * E.empShare(20_000)).toFixed(2)}% (design 7.44%)`);
check((100 * E.SYNDICATOR_SHARE).toFixed(2) === "3.21", `syndicators' share of the stock: ${(100 * E.SYNDICATOR_SHARE).toFixed(2)}% (design 3.21%; low end ${(100 * E.syndicatorShare(E.FORM_D_2025.medianSoldM)).toFixed(2)}%)`);

// ---- shares on a grid: every band, class, value band and employer share
let gridOk = true, cells = 0;
for (const b of E.CBECS_4B) for (const k of Object.keys(E.CLASS_OCC)) for (const v of E.KSV9) for (const emp of [0, 0.0744, 0.5, 1]) {
  const sf = Math.min(b.maxSf - 1, 2e6), v12 = Math.min(v.maxV - 1, 1e9);
  const s = E.shareOf({ k, sf, v12 }, emp);
  if (!near1(s) || Object.values(s).some((x) => !(x >= 0))) gridOk = false;
  cells++;
}
check(gridOk, `shares sum to 1 and none is negative on ${cells} grid cells`);

// ---- a real town: the app's opening on the town map
process.env.BW_SIZE = "town";
const c = loadCity(0, E.normalizeParcels);
const g = E.newGame(7919, c.parcels, undefined, undefined, { citySize: "town", cityLots: c.bbls.length });
const deeds = [];
for (const b of c.bbls) {
  const rec = c.parcels[b];
  if (!rec || !(rec.class in E.CLASS_OCC) || !(rec.bldgArea > 0)) continue;
  const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
  if (v > 0) deeds.push({ id: b, k: rec.class, sf: rec.bldgArea, v });
}
const T = E.townTarget(deeds, g.econ.population, E.dollarLevel(g.econ));
check(T.rows.every((r) => near1(r.s)), `town: every deed's shares sum to 1 (${T.rows.length} deeds)`);
const firm = E.FIRM_KINDS.reduce((a, k) => a + T.value[k], 0);
check(Math.abs(T.value.syndicator - E.SYNDICATOR_SHARE * T.stock) < 1e-6 * T.stock,
  `town: syndicators hold ${(100 * T.value.syndicator / T.stock).toFixed(2)}% of the stock (firms ${(100 * firm / T.stock).toFixed(1)}%)`);

const w = Object.fromEntries(E.FIRM_KINDS.map((k) => [k, T.deeds[k]]));
let sums = true;
for (let n = 0; n <= 150; n++) { const s = E.apportion(n, w); if (Object.values(s).reduce((a, x) => a + x, 0) !== n) sums = false; }
check(sums, "largest-remainder seats sum to the count, for 0 to 150 seats");
const N = E.cbpFirms(g.econ.population, E.builderTarget(E.openingTrade(g.econ)));
const seats = E.apportion(N, w);
console.log(`        town: ${N} firms: ${E.FIRM_KINDS.filter((k) => seats[k]).map((k) => `${k} ${seats[k]}`).join(", ")}`);
check(T.rows.every((r) => near1(E.foldShares(r.s, seats))), "town: shares still sum to 1 once unseated kinds fold");

// ---- the deal: within one deed of target, per party, per cell, at every step
const dealt = E.dealDeeds(T.rows, seats);
check(T.rows.every((r) => dealt[r.id]), "every deed is dealt");
const byCell = new Map();
for (const r of T.rows) { const key = `${E.cbecsBand(r.sf)}:${r.k}`; (byCell.get(key) ?? byCell.set(key, []).get(key)).push(r); }
let worst = 0, quotaOk = true;
for (const cell of byCell.values()) {
  cell.sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const top = cell[0].v, exp = {}, got = {};
  for (const r of cell) {
    const s = E.foldShares(r.s, seats);
    got[dealt[r.id]] = (got[dealt[r.id]] ?? 0) + r.v;
    for (const p of E.PARTIES) {
      exp[p] = (exp[p] ?? 0) + r.v * s[p];
      const off = Math.abs((got[p] ?? 0) - exp[p]) / top;
      worst = Math.max(worst, off);
      if (off > 1) quotaOk = false;
    }
  }
}
check(quotaOk, `the running quota: every party within one deed of its target in each of ${byCell.size} cells (worst ${worst.toFixed(2)} of the cell's largest deed)`);
const again = E.dealDeeds([...T.rows].reverse(), seats);
check(T.rows.every((r) => again[r.id] === dealt[r.id]), "the deal does not depend on the order the deeds come in");
check(!E.FIRM_KINDS.some((k) => !seats[k] && Object.values(dealt).includes(k)), "no deed goes to a kind without a seat");

console.log(fail ? `\ntown-mix: ${fail} FAILED` : "\ntown-mix: ok");
process.exit(fail ? 1 : 0);
