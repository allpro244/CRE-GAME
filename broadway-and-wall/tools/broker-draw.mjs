// DOES A LISTING BROKER BRING TOURS? The same emptied portfolio is run twice
// on the same city: once leased in-house, once with a leasing exclusive on
// every building (leasing.ts reachOf: an exclusive reaches every tenant rep
// at once, the owner's desk spreads the word month by month). Every letter is
// recorded and then declined, so the space stays empty and both arms are
// measured at the same vacancy. Reports new-lease letters a building-year, by
// class, and the ratio of the broker arm to the in-house arm. MONTHS=3 reads
// the first months, where the reach differs most.
//
//   CITY_SEEDS=1 SEEDS=0,1,2 MONTHS=24 node tools/broker-draw.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const MONTHS = +(process.env.MONTHS ?? 24);
const SEEDS = (process.env.SEEDS ?? "0,1").split(",").map(Number);
const N = +(process.env.N ?? 12);
const CLASSES = ["office", "retail", "industrial"];

const rows = {};
for (const seedIx of SEEDS) for (const arm of ["in-house", "broker"]) {
  const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8;
  const want = { office: 0, retail: 0, industrial: 0 };
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || !(r.class in want) || want[r.class] >= N / 3) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) { g = b.s; want[r.class]++; }
  }
  const held = Object.keys(g.holdings);
  const empty = () => { for (const bbl of held) { const h = g.holdings[bbl]; if (h) { h.tenants = []; if (h.occ !== undefined) h.occ = 0; } } };
  empty();
  if (arm === "broker") {
    const r = E.setBrokerAll(g, parcels, true);
    if (r.err) throw new Error(r.err);
    g = r.s;
  }
  for (let m = 0; m < MONTHS; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    // the exclusive lapses when a building fills; it is held empty, so re-arm it
    if (arm === "broker") for (const bbl of held) if (g.holdings[bbl]) g.holdings[bbl].broker = true;
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    for (const l of (g.lois ?? [])) {
      if (l.kind !== "new" || l.arrivedM !== g.month || !held.includes(l.bbl)) continue;
      const k = `${l.use}|${arm}`;
      (rows[k] ??= { n: 0, bm: 0 }).n++;
    }
    for (const l of [...(g.lois ?? [])]) {
      if (!held.includes(l.bbl)) continue;
      const r = E.respondLOI(g, parcels, l.id, "decline"); if (r && r.s && !r.err) g = r.s;
    }
    empty();
  }
  for (const k of CLASSES) (rows[`${k}|${arm}`] ??= { n: 0, bm: 0 }).bm += want[k] * MONTHS;
  process.stderr.write(`seed ${seedIx} ${arm} done ${JSON.stringify(want)}\n`);
}
console.log("class        in-house /bldg-yr   broker /bldg-yr   ratio");
let a = 0, b = 0;
for (const k of CLASSES) {
  const i = rows[`${k}|in-house`] ?? { n: 0, bm: 1 }, x = rows[`${k}|broker`] ?? { n: 0, bm: 1 };
  const ri = i.n / (i.bm || 1) * 12, rx = x.n / (x.bm || 1) * 12;
  a += i.n; b += x.n;
  console.log(`${k.padEnd(12)} ${String(i.n).padStart(4)} ${ri.toFixed(2).padStart(9)}    ${String(x.n).padStart(4)} ${rx.toFixed(2).padStart(9)}    ${ri > 0 ? (rx / ri).toFixed(2) : "—"}`);
}
console.log(`all          ${a} letters in-house, ${b} with a broker: x${a ? (b / a).toFixed(2) : "—"}`);
