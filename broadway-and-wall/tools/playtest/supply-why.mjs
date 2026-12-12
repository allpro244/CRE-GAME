// WHY NOTHING IS BUILT (PLAYTEST_ECONOMY.md, supply). Runs one town to month
// AT, then for every vacant lot reads the residual: the best scheme's use,
// its value and cost a foot, the builder's bid against the land's price, and
// what each use's best scheme would leave for land. Also counts the firms
// with a development team and the sites they found that pencilled.
//   SEED=550991 AT=240 node tools/playtest/supply-why.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 550991), AT = Number(process.env.AT ?? 240);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");
function report() {
  const e = g.econ;
  const rows = [];
  let built = 0, landLots = 0;
  for (const b of bbls) {
    const r = E.resolveRec(parcels, g, b);
    if (!r?.lotArea) continue;
    if (r.bldgArea > 0) { built++; continue; }
    landLots++;
    const rd = E.landRead(r, e);
    rows.push({ use: rd.scheme?.use ?? "none", v: rd.scheme?.valuePsf, c: rd.scheme?.costPsf, builder: rd.builder, psf: rd.psf, opt: rd.option, win: rd.winner, far: r.farMaxComm ?? r.farMaxRes, zone: r.zoneDist });
  }
  const byUse = {}; for (const x of rows) byUse[x.use] = (byUse[x.use] ?? 0) + 1;
  const byOptUse = {}; for (const x of rows) byOptUse[x.opt?.use ?? "none"] = (byOptUse[x.opt?.use ?? "none"] ?? 0) + 1;
  const zones = {}; for (const x of rows) zones[x.zone] = (zones[x.zone] ?? 0) + 1;
  const ratio = rows.filter((x) => x.c > 0).map((x) => x.v / x.c);
  const vk = rows.filter((x) => x.opt?.k > 0).map((x) => x.opt.v / x.opt.k);
  const vstar = rows.filter((x) => x.opt?.k > 0).map((x) => x.opt.vStar / x.opt.k);
  console.log(`month ${g.month}: lots built ${built}, vacant ${landLots} | vacant lots whose residual is positive, by use: ${JSON.stringify(byUse)} | option's use: ${JSON.stringify(byOptUse)}`);
  console.log(`  zones of vacant lots: ${JSON.stringify(zones)}`);
  console.log(`  best scheme value/cost (built foot): p10 ${f(pct(ratio, 0.1))} med ${f(pct(ratio, 0.5))} p90 ${f(pct(ratio, 0.9))} (n ${ratio.length})`);
  console.log(`  option V/K: p10 ${f(pct(vk, 0.1))} med ${f(pct(vk, 0.5))} p90 ${f(pct(vk, 0.9))} | trigger V*/K med ${f(pct(vstar, 0.5))} | sigma ${JSON.stringify(e.landSigma)} | share at/over trigger ${f(rows.filter((x) => x.opt?.exercise).length / Math.max(1, rows.length))}`);
  console.log(`  builder bid / land price: share >= 1 ${f(rows.filter((x) => x.builder >= x.psf && x.builder > 0).length / Math.max(1, rows.length))} | med builder ${f(pct(rows.map((x) => x.builder), 0.5))} vs med price ${f(pct(rows.map((x) => x.psf), 0.5))}`);
  const firms = g.rivals ?? [];
  const devs = firms.filter((r) => r.pencils !== undefined || r.canvass !== undefined);
  console.log(`  firms ${firms.length}, with a development canvass ${devs.length}, sites pencilled in last 12m ${firms.reduce((a, r) => a + (r.pencils ?? []).filter((p) => p.m > g.month - 12).length, 0)} | builders ${(g.builderFirms ?? []).length} | live jobs ${(g.cityJobs ?? []).length} | caps ${Object.entries(e.capRate).map(([k, v]) => k.slice(0, 3) + " " + f(v, 1)).join(" ")} rate ${f(e.indexRate)} | vac ${Object.entries(e.cityVac).map(([k, v]) => k.slice(0, 3) + " " + f(v * 100, 1)).join(" ")}`);
}
for (let m = 0; m <= AT; m++) {
  if (m % 120 === 0 && m > 0) report();
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}
