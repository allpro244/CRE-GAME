// THE TOWN'S ORDINARY PIPELINE SHARE IS MEASURED, NOT JUDGED (step 7 PR 7.04).
//
//   pnpm engine && node test/pipe-share.mjs
//
// market.ts `refPipeShare(e)` = sum over classes of the stock share x
// COMPLETION_SHARE (Census COMPU5MUSA over ACS for flats; the brokers'
// deliveries over inventory for the rest) x mid(BUILD_MONTHS) / 12 [D, Little].
// It replaced REF_PIPE_SHARE = 0.045 [K]. Checks the formula on the opening
// stock, then reports what it sizes: the opening share under construction by
// class, the crew index and the contractors' markup over two years, and starts.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const pc = (x, d = 2) => `${(100 * x).toFixed(d)}%`;
const K = ["office", "retail", "multifamily", "industrial"];
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };

// the opening as a player gets it: the households, then the cranes (sim.ts firstListings)
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const e = g.econ;
const stock = K.reduce((a, k) => a + (e.stock[k] ?? 0), 0);
const { COMPLETION_SHARE, BUILD_MONTHS } = E.marketTables();
let want = 0;
for (const k of K) want += (e.stock[k] / stock) * COMPLETION_SHARE[k] * ((BUILD_MONTHS[k][0] + BUILD_MONTHS[k][1]) / 2) / 12;
const ref = E.refPipeShare(e);
ok(Math.abs(ref - want) < 1e-12, `refPipeShare ${pc(ref, 3)} is the stock-weighted completions x build time (${pc(want, 3)})`);
ok(ref > 0.015 && ref < 0.035, `refPipeShare ${pc(ref)} sits in the sourced range (1.5-3.5%; the old judgement said 4.5%)`);
const bare = E.refPipeShare({ ...e, stock: {} });
ok(bare > 0 && Number.isFinite(bare), "refPipeShare with no stock is finite (equal weights)");
console.log(`      stock mix: ${K.map((k) => `${k} ${pc(e.stock[k] / stock, 1)}`).join(", ")}`);
console.log(`      opening share under construction: ${K.map((k) => `${k} ${pc((e.pipeline?.[k] ?? 0) / Math.max(1, e.stock[k]))}`).join(", ")}; all ${pc(K.reduce((a, k) => a + (e.pipeline?.[k] ?? 0), 0) / stock)}`);
ok(K.reduce((a, k) => a + (e.pipeline?.[k] ?? 0), 0) > 0, "the town opens with frames standing");

const idx = [], mk = [], util = [];
let starts = 0;
const seen = new Set((g.cityJobs ?? []).map((j) => j.id ?? j.bbl + ":" + j.startM));
for (let m = 0; m < 24; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  idx.push(g.econ.crewIdx ?? 1); util.push(g.econ.crewUtil ?? 1);
  if (g.econ.gcs) mk.push(g.econ.gcs.idx);
  for (const j of g.cityJobs ?? []) { const id = j.id ?? j.bbl + ":" + j.startM; if (!seen.has(id)) { seen.add(id); starts++; } }
}
console.log(`      24 months: crewIdx ${q(idx, 0).toFixed(3)}-${q(idx, 1).toFixed(3)}, crewUtil p50 ${q(util, 0.5).toFixed(3)}, markup p50 ${pc(q(mk, 0.5))} p90 ${pc(q(mk, 0.9))}, ${starts} starts`);
console.log(`      month 24 share under construction: ${K.map((k) => `${k} ${pc((g.econ.pipeline?.[k] ?? 0) / Math.max(1, g.econ.stock[k]))}`).join(", ")}`);
ok(idx.every(Number.isFinite) && mk.every(Number.isFinite), "crew index and markup stay finite");
ok(starts > 0, "the town keeps starting buildings");
console.log(fails ? `${fails} FAIL` : "pipe-share: all PASS");
process.exit(fails ? 1 : 0);
