// PLANS ON FILE ARE PUBLIC (step 7 PR 7.06).
//
//   pnpm engine && node test/filed-plans.mjs
//
// dev.ts syncFiledPlans puts the town's decided-not-started schemes on the
// month's record (econ.filed, by lead class; filedAt by lot) with planRho, the
// share of resolved plans that started over the trailing lead window, and
// market.ts forwardVacancy counts them, the asker's own lot left out.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const K = ["office", "retail", "multifamily", "industrial"];
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
for (let m = 0; m < 6; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const e = g.econ;
const plans = g.cityPlans ?? [];
const sum = {}; for (const k of K) sum[k] = 0;
for (const p of plans) sum[p.lead] += Math.max(0, p.sf ?? 0);
console.log(`      month ${g.month}: ${plans.length} plans; filed ${K.map((k) => `${k} ${Math.round(e.filed?.[k] ?? 0)}`).join(", ")}; rho ${K.map((k) => (e.planRho?.[k] ?? 1).toFixed(2)).join("/")}`);
ok(K.some((k) => (e.filed?.[k] ?? 0) > 0), "the plans are on the record");
const k = K.find((c) => (e.filed?.[c] ?? 0) > 0);
const bbl = Object.keys(e.filedAt ?? {}).find((b) => (e.filedAt[b][k] ?? 0) > 0);
const seen = E.forwardVacancy(e, k);
const blind = E.forwardVacancy({ ...e, filed: undefined }, k);
const own = E.forwardVacancy(e, k, 0, undefined, undefined, bbl);
ok(seen >= blind, `${k}: forward vacancy with the filings ${(100 * seen).toFixed(2)}% >= without ${(100 * blind).toFixed(2)}% (more supply coming)`);
ok(own >= blind - 1e-12 && own <= seen + 1e-12, `the asker's own filed lot is left out (${(100 * own).toFixed(2)}%)`);
ok(K.every((c) => { const r = e.planRho?.[c] ?? 1; return r >= 0 && r <= 1; }), "rho is a share");
process.exit(fails ? 1 : 0);
