// Yearly trace of flats and office rents and vacancy, wages, jobs, households, for A/B runs of two engine builds.
// Copy test/.engine.mjs aside per build, then: ENG=/path/engA.mjs SEED=12007 YEARS=10 TAG=A node tools/probes/rentvac-ab.mjs
// Bypasses test/fresh.mjs on purpose (it reads a saved bundle): build each bundle from the source you mean to test.
import { pathToFileURL } from "node:url";
const ROOT = new URL("../../test/", import.meta.url).pathname;
const E = await import(pathToFileURL(process.env.ENG).href);
const { loadCity } = await import(pathToFileURL(ROOT + "city.mjs").href);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const seed = +process.env.SEED, YEARS = +(process.env.YEARS ?? 10);
const parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls), p = parcels;
const step = () => { const r = E.advanceMonth(g, p, bbls, adjacency); g = r.game ?? r.state ?? r; if (r.parcels) p = r.parcels; if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; };
const snap = () => { const e = g.econ, st = E.mainlandStats(g) ?? {}; return { mf: e.rentIdx.multifamily, off: e.rentIdx.office, w: e.wageIdx, jobs: e.jobs, hh: st.households, isl: st.islandRenters, own: st.owners, dbl: st.doubledUp, mfS: e.stock?.multifamily, offS: e.stock?.office, cpi: e.cpi }; };
step(); step();
let prev = snap(); const rows = [];
let offVsum = 0, n = 0;
for (let m = 3; m <= YEARS * 12; m++) {
  step(); offVsum += E.availability(g.econ, "office"); n++;
  if (m % 12) continue;
  const s = snap(), e = g.econ;
  rows.push({ y: m / 12, mfG: s.mf / prev.mf - 1, offG: s.off / prev.off - 1, mfV: E.availability(e, "multifamily"), offV: E.availability(e, "office"), wG: s.w / prev.w - 1, jobsG: s.jobs / prev.jobs - 1, hh: s.hh, isl: s.isl, own: s.own, dbl: s.dbl, mfSG: s.mfS / prev.mfS - 1, offSG: s.offS / prev.offS - 1 });
  prev = s;
}
const f = (x, d = 1) => (x * 100).toFixed(d).padStart(6);
console.log(`seed ${seed}  ${process.env.TAG ?? ""}`);
console.log("  y   mfG   mfV   offG  offV    wG  jobsG  mfSG  offSG    isl    own    dbl");
for (const r of rows) console.log(`${String(r.y).padStart(3)} ${f(r.mfG)}${f(r.mfV)}${f(r.offG)}${f(r.offV)}${f(r.wG)}${f(r.jobsG)}${f(r.mfSG)}${f(r.offSG)} ${String(Math.round(r.isl)).padStart(6)} ${String(Math.round(r.own)).padStart(6)} ${String(Math.round(r.dbl)).padStart(6)}`);
const later = rows.filter((r) => r.y >= 2);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
console.log(`SUMMARY seed=${seed} ${process.env.TAG ?? ""} offVmean=${f(offVsum / n)} offVmax=${f(Math.max(...later.map((r) => r.offV)))} mfMax=${f(Math.max(...later.map((r) => Math.abs(r.mfG))))} mfSD=${f(sd(later.map((r) => r.mfG)))} offMax=${f(Math.max(...later.map((r) => Math.abs(r.offG))))} offSD=${f(sd(later.map((r) => r.offG)))} mfVmean=${f(mean(rows.map((r) => r.mfV)))}`);
