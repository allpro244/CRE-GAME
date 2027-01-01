// Lease commissions are a cut of today's rent. They must not be scaled by
// costIdx a second time — that double-count made late-century lease-up
// reserves larger than hard cost and blocked densify under a structural short.
//
//   pnpm engine && pnpm exec node test/lease-up-cost.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const land = bbls.find((b) => parcels[b]?.class === "land" && parcels[b]?.lotArea >= 8_000
  && (parcels[b]?.demandScore ?? 0) >= 60);
if (!land) throw new Error("need a sizeable land site");

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nLEASE-UP COST IDENTITY");
// (three openings of the town, so no one street decides it)
let lent = 0;
for (const run of [88117, 12007, 4242]) {
  const g0 = E.firstListings(E.newGame(run, parcels), parcels, bbls);
  const floors = Math.min(12, E.maxFloorsFor(parcels[land], 0.62, "office"));
  // `wages`: what labour and energy cost to run the building with, over what they cost today
  const planAt = (costIdx, rentMult, ltc, wages = 1) => {
    const g = structuredClone(g0);
    // (a job is priced off what labour and materials cost, `costInputIdx`, and the builders' own index over it, `costIdx`)
    if (!(g.econ.costInputIdx > 0) || !(g.econ.opexIdx?.labour > 0)) throw new Error("no input cost index to move");
    g.econ.costInputIdx *= costIdx / g.econ.costIdx;
    g.econ.costIdx = costIdx;
    g.econ.opexIdx.labour *= wages;
    g.econ.opexIdx.energy *= wages;
    for (const k of ["office", "retail", "multifamily", "industrial"]) {
      g.econ.rentIdx[k] *= rentMult;
      if (g.econ.effRentIdx) g.econ.effRentIdx[k] *= rentMult;
    }
    // ONE BUILDING IN EVERY JOB. Left to the desk, a shop goes on the ground floor only where it earns more than it costs,
    // so a rise in cost alone took the shop out, and a building without it lets on another clock.
    const plan = E.planDevelopment(g, parcels, land, "office", floors, 0.62, "gmp", ltc, { groundRetail: "off" });
    if (!plan) throw new Error("plans failed");
    return plan;
  };

  const lo = planAt(1.0, 1.0);
  const hiCost = planAt(8.0, 1.0);
  const hiBoth = planAt(8.0, 8.0, undefined, 8.0);

  const share = (p) => p.leaseUp / Math.max(1, p.hardCost);
  const bothRatio = hiBoth.leaseUp / Math.max(1, lo.leaseUp);

  console.log(`\n  run ${run}`);
  console.log(`  leaseUp/hard @ 1/1     ${share(lo).toFixed(2)}`);
  console.log(`  leaseUp/hard @ 8/1     ${share(hiCost).toFixed(2)}  (cost alone)`);
  console.log(`  leaseUp/hard @ 8/8     ${share(hiBoth).toFixed(2)}  (matched inflation)`);
  console.log(`  leaseUp level @ 8/8    ${bothRatio.toFixed(2)}× baseline`);

  // The fake was LC×costIdx with rent already inflated: matched 8× inflation
  // then put ~64× commissions into the reserve and lease-up/hard blew out.
  // Correct identity keeps lease-up/hard near the baseline ratio when cost and
  // rent move together; a pure cost shock may still swell the deficit.
  check(share(hiBoth) < share(lo) * 1.35,
    `matched cost+rent ×8 keeps lease-up/hard within 35% of baseline `
    + `(${share(hiBoth).toFixed(2)} vs ${share(lo).toFixed(2)})`);
  check(bothRatio > 5 && bothRatio < 12,
    `matched inflation scales lease-up roughly with the price level (got ${bothRatio.toFixed(2)}×)`);
  check(share(hiBoth) < 0.55,
    "lease-up stays a fraction of hard cost under matched inflation");

  // The deficit is the unpaid coupon, so it is what a loan adds to the lease-up
  // of the same job built on equity. A desk lends on the income, so a job whose
  // cost alone rose eightfold borrows nothing and has no deficit: the shock here
  // is one the desk still lends on, and both jobs carry the same loan.
  const deficitAt = (c, r, ltc) => planAt(c, r, ltc).leaseUp - planAt(c, r, 0).leaseUp;
  const shock = planAt(1.5, 1.0);
  if (shock.ltc > 0) {
    lent++;
    const dCost = deficitAt(1.5, 1.0, shock.ltc), dBoth = deficitAt(1.5, 8.0, shock.ltc);
    check(dCost > 0 && planAt(1.5, 8.0, shock.ltc).ltc === shock.ltc && dBoth < dCost,
      `higher rents cut the lease-up deficit versus a cost-only shock (${Math.round(dBoth).toLocaleString()} vs ${Math.round(dCost).toLocaleString()} on the same ${(shock.ltc * 100).toFixed(0)}% loan)`);
  }

  // Bundle must use TI×costIdx + LC, not (TI+LC)×costIdx, the same split as
  // leaseUpValue's vacant fill cheque. On equity the lease-up is commissions
  // (which follow the rent) and carry (which follows the cost), so a rise in rent
  // adds the same dollars whatever building costs.
  const equity = (c, r) => planAt(c, r, 0);
  const [e11, e18, e51, e58] = [equity(1, 1), equity(1, 8), equity(1.5, 1), equity(1.5, 8)];
  if (new Set([e11, e18, e51, e58].map((p) => p.leaseUpTauM)).size !== 1) throw new Error("the lease-up clock moved with the cost: the four jobs do not compare");
  const lcAt1 = e18.leaseUp - e11.leaseUp, lcAt15 = e58.leaseUp - e51.leaseUp;
  check(lcAt1 > 0 && Math.abs(lcAt15 - lcAt1) <= 4,
    `planDevelopment no longer cost-indexes commissions (rent x8 adds ${lcAt1.toLocaleString()} at cost 1, ${lcAt15.toLocaleString()} at cost 1.5)`);
}
console.log("");
check(lent > 0, `a desk still lent on the dearer job in ${lent} of 3 runs`);
// a spec shell has no fit-out in its lease-up, so the fit-out's half is read from the engine's own line
const src = readFileSync(join(HERE, "../engine-rs/src/land/mod.rs"), "utf8");
check(/open_sf \* \(ti_psf \* m\.costIdx \+ lc_psf\)/.test(src),
  "planDevelopment applies costIdx to TI only");

console.log("");
process.exit(bad ? 1 : 0);
