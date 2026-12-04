// scratch: which tiers do the town's builders choose, and what does the cap grid learn?
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, process.env.BUNDLE ?? ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 120);
let g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
const t0 = Date.now();
for (let m = 0; m < M; m++) {
  g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 };
  if ((m + 1) % 24 === 0) {
    const by = {};
    for (const b in g.built ?? {}) { const r = g.built[b]; if (!r?.bldgArea || r.yearBuilt < 2000) continue; const k = `${r.class}:${E.buildTier(r.buildSpec ?? 0.5).key}`; by[k] = (by[k] ?? 0) + 1; }
    for (const j of g.cityJobs ?? []) { const k = `job:${j.use}:${E.buildTier(j.spec ?? 0.5).key}`; by[k] = (by[k] ?? 0) + 1; }
    for (const p of g.cityPlans ?? []) { const k = `plan:${p.use}:${E.buildTier(p.spec ?? 0.5).key}`; by[k] = (by[k] ?? 0) + 1; }
    console.log(`m${m + 1} ${((Date.now() - t0) / 1000).toFixed(0)}s capFit spec slope ${JSON.stringify(Object.fromEntries(Object.entries(g.econ.capFit ?? {}).map(([k, v]) => [k, +v[2].toFixed(3)])))}`);
    console.log("   ", JSON.stringify(Object.fromEntries(Object.entries(by).sort())));
  }
}
const ts = {}; for (const p of g.capTape ?? []) { const k = (p.x?.[2] ?? 0.5).toFixed(2); ts[k] = (ts[k] ?? 0) + 1; }
console.log("cap prints by spec", JSON.stringify(ts));
