// FIRM HEALTH, NO PLAYER: firms failed, firms alive, equity, starts and the
// market (vacancy, rent, cap rate by class, ten-year means), over YEARS.
// Run once per engine bundle and compare (paired by seed).
//
//   BUNDLE=/path/to/.engine.mjs SEED_LIST=11,22 YEARS=15 node tools/playtest/firm-health-probe.mjs > out.json
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(process.env.BUNDLE ?? join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const CITY = loadCity(0, E.normalizeParcels);
const seeds = (process.env.SEED_LIST ?? "11").split(",").map(Number);
const YEARS = +(process.env.YEARS ?? 15);
const CL = ["office", "retail", "industrial", "multifamily"];
const out = [];
for (const ms of seeds) {
  const P = structuredClone(CITY.parcels);
  let g = E.firstListings(E.newGame(ms, P), P, CITY.bbls);
  const acc = { vac: {}, rent: {}, cap: {}, n: 0 };
  const jobs0 = new Set();
  let starts = 0;
  for (let m = 0; m < YEARS * 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    g = E.advanceQuarter(g, P, CITY.bbls, CITY.adjacency);
    for (const j of g.cityJobs ?? []) if (j.firmId && !jobs0.has(j.bbl + ":" + j.startM)) { jobs0.add(j.bbl + ":" + j.startM); starts++; }
    if (m >= (YEARS - 10) * 12) {
      acc.n++;
      for (const k of CL) {
        acc.vac[k] = (acc.vac[k] ?? 0) + (g.econ.vac?.[k] ?? 0);
        acc.rent[k] = (acc.rent[k] ?? 0) + (g.econ.rent?.[k] ?? 0);
        acc.cap[k] = (acc.cap[k] ?? 0) + (g.econ.capRate?.[k] ?? 0);
      }
    }
  }
  const rv = g.rivals ?? [];
  const alive = rv.filter((r) => r.failedM === undefined);
  const r = {
    seed: ms, firms: rv.length, alive: alive.length, failed: rv.length - alive.length, starts,
    equity: Math.round(alive.reduce((a, r) => a + (r.aum ?? 0) - r.debt + r.cash, 0)),
    debt: Math.round(alive.reduce((a, r) => a + r.debt, 0)),
  };
  for (const k of CL) {
    r["vac_" + k] = +(acc.vac[k] / acc.n).toFixed(4);
    r["rent_" + k] = +(acc.rent[k] / acc.n).toFixed(2);
    r["cap_" + k] = +(acc.cap[k] / acc.n).toFixed(4);
  }
  out.push(r);
  process.stderr.write(JSON.stringify(r) + "\n");
}
console.log(JSON.stringify(out));
