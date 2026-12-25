// RENT ANCHOR — ECONOMY.md §F #1 / #3 / soft-market escalator.
//
//   1. Shortage pressure must not be a constant tax while vacancy is pinned
//      on the frictional rail (gap cannot move).
//   3. tightEma must not mint a Manhattan premium from supply failure
//      (rail-bound with no unpinned availability signal).
//   Soft: asking must not compound with CPI/cycle while availability is soft
//      — real rents climb in firm markets, not on empty floors.
//
//   node test/rent-anchor.mjs
import { nullTown } from "./qa/null-town.mjs";

const SEEDS = (process.env.SEEDS ?? "550991,12007,73303,11,22,7").split(",").map(Number);
const HZ = Number(process.env.HZ ?? 1200);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};
const med = (a) => {
  const b = [...a].filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y);
  return b.length ? b[Math.floor((b.length - 1) / 2)] : NaN;
};

console.log("\nRENT ANCHOR — pinned shortage is not earned Manhattan scarcity\n");

const rows = [];
for (const seed of SEEDS) {
  const { tables: { OPENING_VAC, RENT_BASE }, rows: town } = await nullTown(seed, HZ);
  const nat = OPENING_VAC.office;
  const open = town[0], end = town[HZ];
  const r0 = open.rentIdx.office;
  const c0 = open.cpi;
  const w0 = open.wageIdx;
  let pin = 0, sumTE = 0, pinTE = 0, pinN = 0, maxTE = 0;
  let softN = 0, softNom = 0, softReal = 0;
  let pinNom = 0, pinReal = 0;
  let railN = 0, railReal = 0;
  const cost0 = open.costIdx;
  const cpi0 = open.cpi;
  for (let m = 1; m <= HZ; m++) {
    const rBefore = town[m - 1].rentIdx.office;
    const cBefore = town[m - 1].cpi;
    const e = town[m];
    const avail = (e.cityVac.office ?? 0) + e.subletOffice / Math.max(1, e.stock.office);
    const gap = avail - nat;
    const vac = e.cityVac.office ?? 0;
    const fr = e.residenceVac.office;
    const pinned = vac <= fr + 1e-6;
    const railBound = vac <= fr + 0.012;
    const te = 0;   // tightEma retired 2026-11-07
    sumTE += te;
    maxTE = Math.max(maxTE, te);
    const dNom = Math.log(e.rentIdx.office / Math.max(1e-9, rBefore));
    const dReal = Math.log((e.rentIdx.office / e.cpi) / Math.max(1e-9, rBefore / cBefore));
    if (pinned) {
      pin++;
      pinTE += te;
      pinN++;
      pinNom += dNom;
      pinReal += dReal;
    }
    if (railBound) {
      railN++;
      railReal += dReal;
    }
    // Soft-month growth: accumulate log returns while gap > 0 after the tick.
    if (gap > 0) {
      softN++;
      softNom += dNom;
      softReal += dReal;
    }
  }
  const yrs = HZ / 12;
  const realC = Math.pow((end.rentIdx.office / end.cpi) / (r0 / c0), 1 / yrs) - 1;
  const wageC = Math.pow(end.wageIdx / w0, 1 / yrs) - 1;
  const rentLessWage = (Math.pow(end.rentIdx.office / r0, 1 / yrs) - 1) - wageC;
  const rti = (end.rentIdx.office / RENT_BASE.office) / end.wageIdx;
  // Annualize soft-month log returns (softN months → per-year rate).
  const softNomYr = softN > 24 ? Math.expm1(softNom * (12 / softN)) : 0;
  const softRealYr = softN > 24 ? Math.expm1(softReal * (12 / softN)) : 0;
  const pinRealYr = pinN > 24 ? Math.expm1(pinReal * (12 / pinN)) : 0;
  const pinNomYr = pinN > 24 ? Math.expm1(pinNom * (12 / pinN)) : 0;
  const railRealYr = railN > 24 ? Math.expm1(railReal * (12 / railN)) : 0;
  const costRealC = Math.pow((end.costIdx / end.cpi) / (cost0 / cpi0), 1 / yrs) - 1;
  rows.push({
    seed, realC, rentLessWage, rti, pinPct: pin / HZ,
    avgTE: sumTE / HZ, avgTEpin: pinN ? pinTE / pinN : 0, maxTE,
    softPct: softN / HZ, softNomYr, softRealYr, pinRealYr, pinNomYr,
    railRealYr, costRealC,
  });
  console.log(
    `  seed ${seed}: real ${(realC * 100).toFixed(2)}%/yr  rent−wage ${(rentLessWage * 100).toFixed(2)}pp  `
    + `RTI ${rti.toFixed(2)}x  TEpin ${(pinN ? pinTE / pinN : 0).toFixed(3)}  `
    + `maxTE ${maxTE.toFixed(3)}  pin ${(pin / HZ * 100).toFixed(0)}%  `
    + `pinReal ${(pinRealYr * 100).toFixed(2)}%/yr  railReal ${(railRealYr * 100).toFixed(2)}%/yr  `
    + `costReal ${(costRealC * 100).toFixed(2)}%/yr  `
    + `soft ${(softN / HZ * 100).toFixed(0)}%  softReal ${(softRealYr * 100).toFixed(2)}%/yr`,
  );
}

const medReal = med(rows.map((r) => r.realC));
const medRlw = med(rows.map((r) => r.rentLessWage));
const medRti = med(rows.map((r) => r.rti));
const medTEpin = med(rows.map((r) => r.avgTEpin));
const medTE = med(rows.map((r) => r.avgTE));
const medMaxTE = med(rows.map((r) => r.maxTE));
const medSoftReal = med(rows.map((r) => r.softRealYr));
const medPinReal = med(rows.map((r) => r.pinRealYr));
const medRailReal = med(rows.map((r) => r.railRealYr));
const medCostReal = med(rows.map((r) => r.costRealC));

// Before rail fix: avgTEpin sat ABOVE avgTE, maxTE ~0.53, RTI ~1.13x.
// Before soft-escalator mute: real office ~1.43%/yr with soft months still
// compounding nominally near CPI.
// Before on-rail scarcity mute: pin-month real ~+1.2%/yr from st×level.
// Before firm-near mute: vac∈(friction, friction+2pp) printed +4–5%/yr real.
// (check 3, tightEma, retired 2026-11-07 with the field: it read a "normal" vacancy and nothing in the engine used it)
check(medRti <= 1.15,
  `median rent-to-income ${medRti.toFixed(2)}x (need ≤ 1.15)`);
check(medRti >= 0.45,
  `median rent-to-income ${medRti.toFixed(2)}x (need ≥ 0.45 — soft/rail mute must not death-spiral asking)`);
const minRti = Math.min(...rows.map((r) => r.rti));
check(minRti >= 0.35,
  `worst-seed rent-to-income ${minRti.toFixed(2)}x (need ≥ 0.35)`);
check(medRlw <= 0.0035,
  `median rent−wage ${(medRlw * 100).toFixed(2)}pp/yr (need ≤ 0.35)`);
// Long-run US CRE real rent is roughly flat to +1%/yr (CBRE/NCREIF).
// Saturated / near-saturated availability must not mint real escalators.
check(medPinReal <= 0.0035,
  `median REAL office rent while pinned ${(medPinReal * 100).toFixed(2)}%/yr (need ≤ +0.35 — rail is saturated availability)`);
check(medRailReal <= 0.005,
  `median REAL office rent on/near rail ${(medRailReal * 100).toFixed(2)}%/yr (need ≤ +0.50 — was +4–5% in the firm-near band)`);
// CBRE/NCREIF long-run band is roughly flat to +1%/yr. Pre-fix medians
// sat ~1.3–1.5%/yr with rail-minted real; post firm-near mute ~0.85%.
check(medReal >= -0.010 && medReal <= 0.010,
  `median real office rent ${(medReal * 100).toFixed(2)}%/yr (need −1.0…+1.0)`);
check(medCostReal <= 0.006,
  `median real construction cost ${(medCostReal * 100).toFixed(2)}%/yr (need ≤ +0.60 — not a century boom vs CPI)`);
check(medSoftReal <= 0.0015,
  `median REAL office rent while soft ${(medSoftReal * 100).toFixed(2)}%/yr (need ≤ +0.15 — empty floors do not earn real growth)`);
// (a cap of 0.80%/yr on the NOMINAL rent stood here. "Soft" is over the opening's vacancy, once some months and now 93-100%
// of a century, with prices up 2% a year: it asked for a real rent falling 1.3% a year for a hundred years, against the
// check above that real rents hold within 1%. The real line over this one is what it was for: no rent escalates by itself.)

if (bad) {
  console.error(`\n${bad} check(s) failed\n`);
  process.exit(1);
}
console.log("\nAll rent-anchor checks passed.\n");
