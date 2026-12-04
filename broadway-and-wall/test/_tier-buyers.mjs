// scratch: what do buyers pay for the same new building at each tier, against what the pro forma says it is worth?
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 48);
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const CACHE = `/tmp/claude-0/s/102456848665/scratchpad/state-${SEED}-${M}.json`;
let g;
if (existsSync(CACHE)) g = JSON.parse(readFileSync(CACHE, "utf8"));
else { g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
for (let m = 0; m < M; m++) { g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 }; }
writeFileSync(CACHE, JSON.stringify(g)); }
const TIERS = E.BUILD_TIERS;
const USES = { office: 8, multifamily: 6, retail: 2, industrial: 1 };
const bidder = { id: "probe", lean: 0, lease: 1, ltvCap: 0.65, eqPrem: 4, fileSpread: 0, builds: false };
for (const [use, fl] of Object.entries(USES)) {
  const acc = TIERS.map(() => ({ pf: 0, V: 0, noi: 0, rd: 0, cx: 0, lc: 0, cap: 0, n: 0 }));
  let n = 0;
  for (const b of bbls) {
    if (n >= 8) break;
    const rec0 = E.resolveRec(parcels, g, b); if (!rec0 || rec0.lotArea < 8000 || rec0.lotArea > 80000) continue;
    const ps = TIERS.map((t) => { try { return E.planDevelopment(g, parcels, b, use, fl, use === "industrial" ? 0.5 : 0.6, "gmp", undefined, undefined, undefined, t.spec); } catch { return null; } });
    if (ps.some((p) => !p || !(p.stabNoi > 0))) continue;
    if (process.env.DBG) console.log("plan ok", b, use);
    const rows = [];
    for (let i = 0; i < TIERS.length; i++) {
      const p = ps[i], t = TIERS[i];
      const h = structuredClone(g.built ?? {});
      const g2 = { ...g, built: { ...h, [b]: { class: use, bldgArea: p.sf, floors: fl, yearBuilt: 2000 + Math.floor(g.month / 12), buildSpec: t.spec, ...(p.mix ? { mix: p.mix } : {}) } } };
      const rec = E.resolveRec(parcels, g2, b);
      const q = E.openingCondIdx(t.spec);
      const pfV = p.stabNoi / ((p.exitYield ?? p.exitCap) / 100);
      const v = E.dealView(g2, rec, b, pfV, "good", q, false, true);
      if (!v) { if (process.env.DBG) console.log("no view", b, use); rows.length = 0; break; }
      const uw = E.valueTo(g2.econ, v, bidder);
      rows.push({ pf: pfV, V: uw.V, noi: p.stabNoi, rd: E.rdAt(v, 0.65), cx: v.cx, lc: v.leaseCap / Math.max(1, v.stabPre), cap: p.exitCap, cost: p.costTotal });
    }
    if (rows.length !== TIERS.length) continue;
    n++;
    rows.forEach((r, i) => { const a = acc[i]; a.pf += r.pf / rows[1].pf; a.V += r.V / rows[1].V; a.noi += r.noi / rows[1].noi; a.rd += r.rd; a.cx += r.cx; a.lc += r.lc; a.cap += r.cap; a.vc = (a.vc ?? 0) + r.V / r.cost; a.n++; });
  }
  console.log(`\n${use.toUpperCase()} (${n} lots, month ${g.month})   ratios to Standard`);
  console.log("tier        NOI    proforma value   buyer value   buyer V/cost   debt rate @65%   reserve cx   leasecap/NOI   exitCap");
  TIERS.forEach((t, i) => { const a = acc[i], k = a.n || 1; console.log(`${t.key.padEnd(10)} ${(a.noi / k).toFixed(3)}   ${(a.pf / k).toFixed(3)}            ${(a.V / k).toFixed(3)}         ${(a.vc / k).toFixed(3)}          ${(a.rd / k).toFixed(2)}%           ${(a.cx / k * 100).toFixed(3)}%      ${(a.lc / k).toFixed(3)}          ${(a.cap / k).toFixed(2)}`); });
}
