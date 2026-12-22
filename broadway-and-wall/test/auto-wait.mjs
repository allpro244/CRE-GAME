// AUTO-LEASE READS A LETTER AS A SHARE OF THE EMPTY SPACE (playtest O1,
// 2026-12-10). The desk's wait (leasing.ts autoWaitMonths) is a gamma-Poisson
// posterior on the months the empty feet take to let; it counted every letter
// as the whole space letting, so a big empty building that drew a few small
// letters read its wait as a few months and passed letters above the market.
// Asserted on an empty office building put into the player's hands:
//   1. no letters: the wait grows with the months dark (unchanged);
//   2. a 2,000 sf letter on a big empty floor plate barely shortens it;
//   3. a letter for all the empty space shortens it exactly as before
//      ((market + dark) / 2 at the year's rate).
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let fail = 0;
const ok = (c, msg) => { console.log(`${c ? "ok  " : "FAIL"} ${msg}`); if (!c) fail++; };
const g = E.newGame(7919, parcels);
const b = bbls.find((x) => { const r = E.resolveRec(parcels, g, x); return r?.class === "office" && E.useRentableSf(r, "office") > 40000; });
const rec = E.resolveRec(parcels, g, b);
const vac = E.useRentableSf(rec, "office");
const h = { bbl: b, costBasis: 1, tenants: [], boughtM: 0, condition: "good", loan: null, cfHistory: [], autoLease: true, stance: 0, darkMs: 12 };
g.holdings = { [b]: h }; g.month = 24;
const market = E.leaseUpMonthsOf(g.econ, "office", 0, 0, E.scoreVacOf(g.econ, "office", E.overallScore(rec, g.econ, "office", h.condIdx)), false);
g.autoLeaseLog = [];
const w0 = E.autoWaitMonths(g, rec, h, "office");
ok(Math.abs(w0 - (market + 12)) < 1e-6, `no letters, 12 months dark: wait ${w0.toFixed(1)} = market ${market.toFixed(1)} + 12`);
g.autoLeaseLog = [{ m: 20, bbl: b, v: "passed", sf: 2000 }];
const w1 = E.autoWaitMonths(g, rec, h, "office");
ok(w1 > 0.9 * w0, `one 2,000 sf letter on ${Math.round(vac).toLocaleString()} sf empty: wait ${w1.toFixed(1)} (was ${(w0 / 2).toFixed(1)}, the space read as let once)`);
g.autoLeaseLog = [{ m: 20, bbl: b, v: "passed", sf: vac }];
const w2 = E.autoWaitMonths(g, rec, h, "office");
ok(Math.abs(w2 - w0 / 2) < 1e-6, `a letter for all of it: wait ${w2.toFixed(1)} = (market + dark) / 2`);
if (fail) { console.log(`${fail} FAIL`); process.exit(1); }
console.log("auto-wait: all pass");
