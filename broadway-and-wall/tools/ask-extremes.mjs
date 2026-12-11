// THE ASK AT ITS ENDS. An owner may now post any ask from −100% (free) to
// +100% (double) against the market. This runs a portfolio for three years at
// −100%, and another at +100%, and fails on any NaN or infinite money — the
// fault a zero rent could reach through a division somewhere downstream.
//
//   node tools/ask-extremes.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

let bad = 0;
for (const pct of (process.env.PCTS ?? "-100,0,100").split(",").map(Number)) {
  const { parcels, bbls, adjacency, seed } = loadCity(0, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8;
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || r.class === "land" || r.class === "house") continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) g = b.s;
    if (Object.keys(g.holdings).length >= 8) break;
  }
  const held = Object.keys(g.holdings);
  // empty them, so three years of letting happen at the ask under test
  for (const bbl of held) { const h = g.holdings[bbl]; h.tenants = []; if (h.occ !== undefined) h.occ = 0; }
  for (const bbl of held) { g = E.setStance(g, bbl, E.askStanceOfPct(pct)); g = E.setAutoLease(g, parcels, bbl, true); const b = E.setBroker(g, parcels, bbl, true); if (!b.err) g = b.s; }
  const st = E.askPctOfStance(g.holdings[held[0]].stance);
  for (let m = 0; m < 36; m++) { // advanceQuarter runs one month
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    // sign every letter that comes in, so the ask reaches signed leases
    for (let k = 0; k < 20 && (g.lois ?? []).length; k++) { const r = E.respondLOI(g, parcels, 0, "accept"); if (!r || !r.s || r.err) break; g = r.s; }
  }
  const nums = [g.cash];
  let leased = 0, rent = 0;
  for (const bbl of held) {
    const h = g.holdings[bbl]; if (!h) continue;
    const rec = E.resolveRec(parcels, g, bbl);
    const v = E.ownedHoldingValue(g, parcels, h);
    nums.push(v, E.holdingNOIYr(rec, g.econ, h, g.month));
    for (const t of h.tenants) { leased += t.sf; rent += t.sf * t.rentPsf; nums.push(t.rentPsf); }
  }
  const nan = nums.filter((x) => typeof x === "number" && !Number.isFinite(x)).length;
  bad += nan;
  console.log(`ask ${pct > 0 ? "+" : ""}${pct}% (stored ${st}%): ${held.length} buildings · cash $${(g.cash / 1e6).toFixed(1)}M · ${Math.round(leased).toLocaleString()} sf let · avg rent $${leased ? (rent / leased).toFixed(2) : "—"}/sf · non-finite ${nan}`);
}
if (bad) { console.log("FAIL: non-finite money"); process.exit(1); }
console.log("ok");
