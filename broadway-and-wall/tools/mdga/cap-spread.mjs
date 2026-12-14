// MDGA instrument — HOW MUCH LOWER IS A TROPHY'S CAP RATE THAN AN ORDINARY BUILDING'S?
//
// At each checkpoint year, every built street parcel's cap rate as the
// appraiser strikes it (value.ts capRateFor: the class's cap index, the fitted
// location / quality / spec slopes in econ.capFit, and the band's risk premium
// locRiskPremium), read at the building's own condition. Per class:
//   - "trophy": top 5% of the class by location (demandScore) AND in the top
//     quarter of quality (condition index) — the best buildings on the best
//     addresses;
//   - "ordinary": the middle half of location and the middle half of quality;
//   - the whole class's median, and its 5th percentile (the lowest caps).
// Also the model's own decomposition: the slopes and the band premia.
//
//   pnpm engine && node tools/mdga/cap-spread.mjs        SEED=7919 YEARS=10,20
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919);
const YEARS = (process.env.YEARS ?? "10,20").split(",").map(Number);
const K = ["office", "retail", "industrial", "multifamily"];

const q = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };
const med = (a) => q(a, 0.5);
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "  — ");

let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const last = Math.max(...YEARS) * 12;
for (let m = 1; m <= last; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (m % 12 || !YEARS.includes(m / 12)) continue;
  const e = g.econ;
  console.log(`\n=== seed ${SEED}, year ${m / 12} ===`);
  console.log("class        n   index  median   p5   trophy(n)  ordinary(n)  trophy-ordinary bp  trophy/ordinary  | slopes loc/qual/spec   band prem lo..hi");
  for (const k of K) {
    const rows = [];
    for (const b of bbls) {
      const r = E.resolveRec(parcels, g, b);
      if (!r || r.class !== k || !(r.bldgArea > 0)) continue;
      const ci = E.streetCondIdxAt(g, r);
      const cap = E.capRateFor(r, e, E.condGrade(ci), ci);
      if (!Number.isFinite(cap)) continue;
      rows.push({ loc: r.demandScore ?? 0, ci, cap });
    }
    if (!rows.length) continue;
    const locs = rows.map((x) => x.loc), cis = rows.map((x) => x.ci);
    const L95 = q(locs, 0.95), L25 = q(locs, 0.25), L75 = q(locs, 0.75);
    const Q75 = q(cis, 0.75), Q25 = q(cis, 0.25);
    const trophy = rows.filter((x) => x.loc >= L95 && x.ci >= Q75).map((x) => x.cap);
    const ord = rows.filter((x) => x.loc >= L25 && x.loc <= L75 && x.ci >= Q25 && x.ci <= Q75).map((x) => x.cap);
    const caps = rows.map((x) => x.cap);
    const T = med(trophy), O = med(ord);
    const fit = e.capFit?.[k];
    const prem = e.locRisk?.[k]?.prem?.filter((p) => p != null) ?? [];
    console.log(
      `${k.padEnd(11)} ${String(rows.length).padStart(4)}  ${f2(e.capRate?.[k])}   ${f2(med(caps))}  ${f2(q(caps, 0.05))}   ${f2(T)} (${trophy.length})   ${f2(O)} (${ord.length})      ${Number.isFinite(T - O) ? Math.round((T - O) * 100) : "—"}            ${f2(T / O)}        | ${fit ? fit.map((x) => x.toFixed(2)).join(" / ") : "none"}   ${prem.length ? f2(Math.min(...prem)) + ".." + f2(Math.max(...prem)) : "—"}`,
    );
  }
}
