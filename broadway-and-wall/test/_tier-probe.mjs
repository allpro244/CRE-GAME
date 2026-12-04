// scratch: four build tiers x four asset classes, same lots, same month.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 48);
let g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
const t0 = Date.now();
for (let m = 0; m < M; m++) { g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 }; }
console.error(`advanced ${M} m in ${((Date.now()-t0)/1000).toFixed(0)} s`);
g.cash = 5e9;
const TIERS = E.BUILD_TIERS;
const USES = { office: 8, multifamily: 6, retail: 2, industrial: 1 };
const out = {};
for (const [use, fl] of Object.entries(USES)) {
  const rows = { value: [], standard: [], premium: [], trophy: [] };
  let n = 0;
  for (const b of bbls) {
    if (n >= 10) break;
    const rec = E.resolveRec(parcels, g, b); if (!rec || rec.lotArea < 8000 || rec.lotArea > 80000) continue;
    if (!E.zonePermits?.(rec, use) && E.zonePermits) continue;
    const ps = TIERS.map((t) => { try { return E.planDevelopment(g, parcels, b, use, fl, use === "industrial" ? 0.5 : 0.6, "gmp", undefined, undefined, undefined, t.spec); } catch (e) { return null; } });
    if (ps.some((p) => !p || !p.noiLines || !(p.stabNoi > 0))) continue;
    n++;
    ps.forEach((p, i) => {
      const asBuilt = { ...rec, class: use, bldgArea: p.sf, floors: fl, yearBuilt: 2000 + Math.floor(g.month / 12), buildSpec: TIERS[i].spec };
      const idx = E.openingCondIdx(TIERS[i].spec);
      const sc = E.overallScore(asBuilt, g.econ, use, idx);
      const bs = E.buildingScore(asBuilt, { condIdx: idx }, { month: g.month, stockVintage: g.stockVintage });
      const L = p.noiLines;
      rows[TIERS[i].key].push({ b, cost: p.costTotal, hard: p.hardCost, noi: p.stabNoi, rentPsf: L.gpr / L.rentable, occ: 1 - L.vacancy / L.gpr,
        yoc: p.yieldOnCost, req: p.requiredYield, hr: p.hurdleRatio, exitCap: p.exitCap, leaseUp: p.leaseUp, score: sc, bscore: bs.score, grade: bs.grade,
        tierVac: E.scoreVacOf(g.econ, use, sc), cap: E.capRateFor(asBuilt, g.econ, "good", idx) });
    });
  }
  out[use] = rows;
}
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / Math.max(1, a.length);
for (const [use, rows] of Object.entries(out)) {
  const st = rows.standard;
  console.log(`\n${use.toUpperCase()}  (${st.length} lots, month ${g.month}, seed ${SEED})`);
  console.log("tier       cost/Std  hard/Std  rent/Std  occ    NOI/Std  YoC%   req%   hurdle  exitCap  capRateFor  bldgScore grade  overall  tierVac  leaseUp/Std  value/cost");
  for (const k of ["value", "standard", "premium", "trophy"]) {
    const r = rows[k];
    const rel = (f) => (r.reduce((s, x, i) => s + x[f] / st[i][f], 0) / r.length).toFixed(3);
    const vc = (r.reduce((s, x) => s + (x.noi / (x.exitCap / 100)) / x.cost, 0) / r.length).toFixed(3);
    console.log(`${k.padEnd(10)} ${rel("cost")}     ${rel("hard")}     ${rel("rentPsf")}     ${mean(r, "occ").toFixed(3)}  ${rel("noi")}    ${mean(r, "yoc").toFixed(2)}  ${mean(r, "req").toFixed(2)}  ${mean(r, "hr").toFixed(3)}   ${mean(r, "exitCap").toFixed(2)}     ${mean(r, "cap").toFixed(3)}       ${mean(r, "bscore").toFixed(0).padStart(3)}  ${r[0]?.grade.padEnd(6)}  ${mean(r, "score").toFixed(1)}    ${mean(r, "tierVac").toFixed(3)}    ${rel("leaseUp")}        ${vc}`);
  }
}
