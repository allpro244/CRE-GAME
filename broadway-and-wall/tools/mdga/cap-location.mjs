// MDGA instrument — WHY DOES A PRIME ADDRESS NOT COMPRESS ITS CAP RATE?
//
// Per class and location quintile (the record's demand, value.ts demandLinear):
//   prints  the street's own cap prints (capTape) of the last ten years:
//           median raw cap, and the same with the band's risk premium (lp) out
//   land    land's share of the building's value (landValue / assetValue)
//   cx      the capital plan the buyers charge, a share of value (upkeepOf)
//   g, prem the band's growth and risk premium (locRiskPremium)
//   rent    the median face rent $/sf (apprRentPsfYr, the class's own use)
//   cap     the appraiser's cap (capRateFor) at standard condition
//   value/repl  value against the cost to build it again (dev.ts replacementCost)
//
//   pnpm engine && node tools/mdga/cap-location.mjs        SEED=7919 YEARS=10,20
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919);
const YEARS = (process.env.YEARS ?? "10,20").split(",").map(Number);
const K = ["office", "retail", "industrial", "multifamily"];
const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");

let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const last = Math.max(...YEARS) * 12;
for (let m = 1; m <= last; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (m % 12 || !YEARS.includes(m / 12)) continue;
  const e = g.econ;
  const tape = (g.capTape ?? e.capTape ?? []).filter((p) => p.m > m - 120);
  console.log(`\n=== seed ${SEED}, year ${m / 12}  (prints in the last 10 years: ${tape.length}) ===`);
  for (const k of K) {
    const rows = [];
    for (const b of bbls) {
      const r = E.resolveRec(parcels, g, b);
      if (!r || r.class !== k || !(r.bldgArea > 0)) continue;
      const loc = Math.max(0, Math.min(1, E.demandLinear(r.demandScore) / 100));
      const val = E.assetValue(r, e, "standard");
      const land = E.landValue(r, e);
      const { cx } = E.upkeepOf(r, e, "standard", undefined, m, true);
      const lr = E.locRiskPremium(e, r, k);
      const rent = E.apprRentPsfYr(r, e, "standard", k === "multifamily" ? "multifamily" : k);
      const rc = E.replacementCost(r, e);
      rows.push({ loc, vrc: rc > 0 ? val / rc : NaN, ls: val > 0 ? land / val : NaN, cx, g: lr.g, prem: lr.prem, rent, cap: E.capRateFor(r, e, "standard") });
    }
    if (!rows.length) continue;
    const locs = rows.map((x) => x.loc).sort((a, b) => a - b);
    const cut = [0.2, 0.4, 0.6, 0.8].map((p) => locs[Math.floor(p * (locs.length - 1))]);
    const qOf = (l) => cut.filter((c) => l > c).length;
    console.log(`${k}  (fit loc/qual/spec ${e.capFit?.[k]?.map((x) => x.toFixed(3)).join(" / ") ?? "none"})`);
    console.log("  quintile  loc     n  print cap (n)  less lp   land share  cx %val  band g %  prem pts  rent $/sf  appraiser cap  value/repl");
    for (let qi = 0; qi < 5; qi++) {
      const rr = rows.filter((x) => qOf(x.loc) === qi);
      const pp = tape.filter((p) => p.k === k && p.kind !== "s" && qOf(p.x[0]) === qi);
      console.log(`  ${qi + 1}         ${f(med(rr.map((x) => x.loc)))}  ${String(rr.length).padStart(4)}  ${f(med(pp.map((p) => p.c)))} (${pp.length})`.padEnd(48) +
        `${f(med(pp.map((p) => p.c - (p.lp ?? 0))))}    ${f(med(rr.map((x) => x.ls)))}       ${f(100 * med(rr.map((x) => x.cx)))}    ${f(100 * med(rr.map((x) => x.g)))}     ${f(med(rr.map((x) => x.prem)))}      ${f(med(rr.map((x) => x.rent)), 1)}      ${f(med(rr.map((x) => x.cap)))}         ${f(med(rr.map((x) => x.vrc)))}`);
    }
  }
}
