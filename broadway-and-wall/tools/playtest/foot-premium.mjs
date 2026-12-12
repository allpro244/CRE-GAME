// DOES A SHOP'S "ABOVE MARKET" RENT JUST TRACK ITS WALK-INS? (market-rent check,
// 2026-12-12). Tenants value a shop at market x footFactor (tenantMarket.ts
// worthOf) and the comps are normalised by it (recordLease), but the
// building's market rent every appraiser and buyer reads (value.ts
// useRentPsfYr) carries no foot factor. If that is the gap, a retail lease's
// premium over the model's market should track footFactor and its residual
// (premium / footFactor) should centre on 1 and not persist.
// Read-only. Needs deskView exported (ENGINE= a bundle with
// `export { deskView as __deskView }` appended).
//   SEED=4242 AT=36,60 ENGINE=... node tools/playtest/foot-premium.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
if (!E.__deskView) { console.error("ENGINE must export __deskView"); process.exit(1); }
const SEED = Number(process.env.SEED ?? 4242), AT = (process.env.AT ?? "36,60").split(",").map(Number);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const q = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor(p * (s.length - 1))].toFixed(3) : null; };
const corr = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; } return n > 2 ? +(sxy / Math.sqrt(sxx * syy)).toFixed(3) : null; };
const last = Math.max(...AT), resBy = {}, premBy = {};
for (let m = 1; m <= last; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (!AT.includes(m)) continue;
  const V = E.__deskView(g, parcels);
  const firmOf = new Map();
  for (const r of g.rivals ?? []) if (r.failedM === undefined) for (const b of r.bbls ?? []) firmOf.set(b, r);
  const P = [], F = [], R = [], prem = {}, res = {};
  for (const [b, roll] of Object.entries(g.econ.streetRolls ?? {})) {
    const rec = E.resolveRec(parcels, g, b);
    if (!rec || !(rec.bldgArea > 0)) continue;
    const r = firmOf.get(b);
    const grade = r ? E.assetGrade(r, rec) : E.initialCondition(rec);
    const ci = r ? E.deedCondIdx(g, r, rec) : undefined;
    const fr = V.footRel(b), ff = E.footFactor("retail", fr);
    let w = 0, wr = 0;
    for (const t of roll.t ?? []) {
      if ((t.use ?? rec.class) !== "retail" || !(t.startM >= g.month - 12) || !(t.sf > 0) || !(t.rentPsf > 0)) continue;
      const mFace = E.useRentPsfYr(rec, g.econ, grade, "retail", ci) * E.faceGrossUp(g.econ, "retail");
      if (!(mFace > 0)) continue;
      w += t.sf; wr += t.sf * (t.rentPsf / mFace);
    }
    if (!(w > 0)) continue;
    const p = wr / w;
    P.push(Math.log(p)); F.push(Math.log(ff)); R.push(p / ff);
    prem[b] = p; res[b] = p / ff;
  }
  premBy[m] = prem; resBy[m] = res;
  console.log(JSON.stringify({ seed: SEED, m, n: P.length, premium: { p10: q(P.map(Math.exp), 0.1), med: q(P.map(Math.exp), 0.5), p90: q(P.map(Math.exp), 0.9) }, footFactor: { p10: q(F.map(Math.exp), 0.1), med: q(F.map(Math.exp), 0.5), p90: q(F.map(Math.exp), 0.9) }, corrLogPremLogFF: corr(P, F), residual: { p10: q(R, 0.1), med: q(R, 0.5), p90: q(R, 0.9) } }));
}
for (let i = 0; i + 1 < AT.length; i++) {
  const a = AT[i], b = AT[i + 1];
  for (const [nm, by] of [["premium", premBy], ["residual", resBy]]) {
    const ks = Object.keys(by[a]).filter((k) => by[b][k] !== undefined);
    console.log(JSON.stringify({ seed: SEED, persistence: `${nm} ${a}->${b}`, n: ks.length, corr: corr(ks.map((k) => Math.log(by[a][k])), ks.map((k) => Math.log(by[b][k]))) }));
  }
}
