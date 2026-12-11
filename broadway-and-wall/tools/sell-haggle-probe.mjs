// HOW FAR CAN A SELLER PUSH ITS BUYERS? (owner, 2026-12-11: "the most they
// negotiate is like 1-2%"). Read only. For each seed: buy the first building
// listed, hold it 3 months, list it marketed at its appraisal, wait for the
// bid list. Then, from that same list, four sellers (price as a share of the
// ask; months to the price in brackets):
//   take     takes the top bid as it lands;
//   b&f      calls best and final, takes the top;
//   counter  each month counters every live bidder at UP over its standing
//            number (never under the ask), for MONTHS months; best number;
//   push     each month counters the top bidder at UP over its number; best.
// And each bidder's walk-away over its bid ("room") as the list lands.
//
//   pnpm engine && SEEDS=4242,1717 node tools/sell-haggle-probe.mjs
//   ENGINE=path/to/.engine.mjs measures another build.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? resolve(process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "4242,1717,9001,777,31337").split(",").map(Number);
const UP = Number(process.env.UP ?? 0.05), MONTHS = Number(process.env.MONTHS ?? 6);
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const key = (b) => b.firmId ?? b.name;
const live = (g, bbl) => (g.holdings[bbl]?.sale?.bids ?? []).filter((b) => !b.dropped);
const topOf = (g, bbl) => Math.max(0, ...live(g, bbl).map((b) => b.price));

function haggle(g, bbl, ask, who) {
  let best = topOf(g, bbl), at = 0;
  for (let m = 0; m < MONTHS; m++) {
    const ks = live(g, bbl).sort((a, b) => b.price - a.price).map(key);
    for (const k of who === "top" ? ks.slice(0, 1) : ks) {
      const list = g.holdings[bbl]?.sale?.bids ?? [];
      const i = list.findIndex((b) => key(b) === k);
      if (i < 0 || list[i].dropped) continue;
      const r = E.counterBid(g, parcels, bbl, i, Math.max(ask, Math.round(list[i].price * (1 + UP))));
      if (!r.err) g = r.s;
    }
    const t = topOf(g, bbl);
    if (t > best) { best = t; at = m; }
    if (!g.holdings[bbl]?.sale?.bids) break;
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (!g.holdings[bbl]?.sale?.bids) break;
  }
  return { best, at };
}

for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 60_000_000), parcels, bbls);
  let bbl = null;
  for (let m = 0; m < 12 && !bbl; m++) {
    if (m) g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const li of g.listings) {
      const r = E.resolveRec(parcels, g, li.bbl);
      if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
      const b = E.buyListing(g, parcels, li.bbl, "cash");
      if (b.err) continue;
      g = b.s; bbl = li.bbl; break;
    }
  }
  if (!bbl) { console.log(`seed ${seed}: bought nothing`); continue; }
  for (let i = 0; i < 3; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const rec = E.resolveRec(parcels, g, bbl);
  const ask = Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec)));
  const L = E.listForSale(g, parcels, bbl, ask, "marketed");
  if (L.err) { console.log(`seed ${seed}: ${L.err}`); continue; }
  g = L.s;
  for (let i = 0; i < 12 && !g.holdings[bbl]?.sale?.bids; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  const bids0 = live(g, bbl);
  if (!bids0.length) { console.log(`seed ${seed}: no bids`); continue; }
  const take = topOf(g, bbl);
  const baf = E.bestAndFinal(g, parcels, bbl);
  const bafTop = topOf(baf.s, bbl);
  const all = haggle(g, bbl, ask, "all"), push = haggle(g, bbl, ask, "top");
  console.log(`seed ${seed} · ${rec.class} · ${bids0.length} bids · take ${pct(take / ask)} · b&f ${pct(bafTop / ask)} · counter ${pct(all.best / ask)} [${all.at}] · push ${pct(push.best / ask)} [${push.at}]`);
  console.log(`   room over each bid: ${bids0.map((b) => pct((b.max ?? b.price) / b.price - 1)).join(" ")}`);
}
