// WHAT CAP RATES DO BUILDINGS ACTUALLY TRADE AT, AGAINST THE CLASS CAP?
// (market-rent check, 2026-12-12). Read-only. Each building sale on the tape
// (s.comps: the going-in cap on the price paid, the roll re-assessed at it)
// beside capRateFor at the deed's grade the month it closed. Ten-year means
// would be the baseline's rule; this reads every sale in the window.
//   SEED=4242 TO=120 node tools/playtest/tape-cap.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), TO = Number(process.env.TO ?? 120), FROM = Number(process.env.FROM ?? 13);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const q = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor(p * (s.length - 1))].toFixed(3) : null; };
const rows = {};
let seen = g.comps?.length ?? 0;
for (let m = 1; m <= TO; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  const cs = g.comps ?? [];
  // comps is capped; read the ones that closed this month
  for (const c of cs) {
    if (c.m !== g.month || !(c.sf > 0) || !(c.capRate > 0) || m < FROM) continue;
    const rec = E.resolveRec(parcels, g, c.bbl);
    if (!rec) continue;
    const h = g.holdings?.[c.bbl];
    const cond = h?.condition ?? E.initialCondition(rec);
    const cls = E.capRateFor(rec, g.econ, cond);
    const k = `${c.cls}${c.distress || c.forced ? "*" : ""}`;
    (rows[k] ??= []).push({ cap: c.capRate / 100, cls: cls / 100 });
  }
}
for (const [k, a] of Object.entries(rows)) {
  console.log(JSON.stringify({ seed: SEED, cls: k, n: a.length, tapeCap: q(a.map((x) => x.cap), 0.5), classCap: q(a.map((x) => x.cls), 0.5), ratio: { p10: q(a.map((x) => x.cap / x.cls), 0.1), med: q(a.map((x) => x.cap / x.cls), 0.5), p90: q(a.map((x) => x.cap / x.cls), 0.9) } }));
}
