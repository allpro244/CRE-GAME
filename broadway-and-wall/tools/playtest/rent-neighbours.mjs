// IS A BUILDING'S OWN RENT SHARED WITH ITS NEIGHBOURS? (2026-12-12; firms'
// own views of market rent). Read-only. After TO months, each building's own
// read (econ.subjRent, subjectRent.ts: its premium over the model in logs)
// grouped by block and by district, per class: the share of the spread that
// is between groups (an intraclass correlation, one-way ANOVA estimator). A
// share near 0 means a neighbour's leases say nothing about this building
// beyond what the model already prices; a real share means an owner who lets
// space nearby knows something an outsider does not.
//   SEED=4242 TO=120 ENGINE=... node tools/playtest/rent-neighbours.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), TO = Number(process.env.TO ?? 120);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
for (let m = 1; m <= TO; m++) { g = E.advanceQuarter(g, parcels, bbls, adjacency); if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; }
const icc = (groups) => {
  const gs = groups.filter((a) => a.length > 0);
  const N = gs.reduce((s, a) => s + a.length, 0), k = gs.length;
  if (k < 3 || N - k < 3) return null;
  const all = gs.flat(), mu = all.reduce((s, x) => s + x, 0) / N;
  let ssb = 0, ssw = 0;
  for (const a of gs) { const m = a.reduce((s, x) => s + x, 0) / a.length; ssb += a.length * (m - mu) ** 2; for (const x of a) ssw += (x - m) ** 2; }
  const msb = ssb / (k - 1), msw = ssw / (N - k);
  const n0 = (N - gs.reduce((s, a) => s + a.length * a.length, 0) / N) / (k - 1);
  return { groups: k, n: N, icc: +((msb - msw) / (msb + (n0 - 1) * msw)).toFixed(3) };
};
const rows = {};
for (const [b, r] of Object.entries(g.econ.subjRent ?? {})) {
  const rec = E.resolveRec(parcels, g, b);
  if (!rec) continue;
  for (const [k, v] of Object.entries(r)) (rows[k] ??= []).push({ y: v.y, d: rec.district, bl: rec.block });
}
for (const [k, a] of Object.entries(rows)) {
  const by = (f) => { const m = new Map(); for (const x of a) { const key = f(x); if (!m.has(key)) m.set(key, []); m.get(key).push(x.y); } return [...m.values()]; };
  console.log(JSON.stringify({ seed: SEED, m: TO, k, buildings: a.length, district: icc(by((x) => x.d)), block: icc(by((x) => x.d + "|" + x.bl)) }));
}
