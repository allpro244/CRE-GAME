// A LOT'S OWNER ASKS WHAT A BUILDER COULD PAY. Lots came to market at the appraisal, which follows the sales by a year,
// or at the owner's guess at it: in three towns over six years 99 of 861 were asked at under two thirds of what a builder
// could pay that day, some at under a third, and buying lots to sell on beat holding buildings. Whoever sells one, its
// broker now asks no less than that, or than the second-keenest buyer would pay (month/bidround.rs lot_opinion). The
// least the owner takes stays its own.
//
//   RS_TYPED=<dir> node test/lot-asks.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
let lots = 0, cheap = 0, far = 0, over = 0, sold = 0;
for (const [run, city] of [[12007, 7], [4242, 11], [31337, 23]]) {
  const { parcels: P, adjacency: adj } = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 5_000_000), P, bbls);
  E.loadTown(P, adj);
  const seen = new Set();
  for (let m = 0; m <= 36; m++) {
    for (const l of g.listings) {
      const rec = E.resolveRec(P, g, l.bbl), key = l.bbl + "|" + l.listedM;
      if (!rec || rec.class !== "land" || l.halfBuilt || seen.has(key)) continue;
      seen.add(key);
      // (one listed before the game opened is a few months into its price cuts)
      if (l.listedM !== g.month) continue;
      const pays = (E.landRead(rec, g.econ).builder ?? 0) * rec.lotArea;
      lots++;
      if (l.ask < pays - 1000) cheap++;
      if (l.ask < pays / 1.5) far++;
      if (l.reserve !== undefined && l.reserve > l.ask + 1) over++;
    }
    g = E.advanceMonth(g, P, bbls, adj);
  }
  sold += Object.values(g.lastTradeM ?? {}).filter((at) => at > 0).length;
}
check(lots >= 100, `${lots} lots came to market in three towns over three years`);
check(cheap === 0, `none is asked at under what a builder could pay for it that day (${cheap} are, ${far} at under two thirds)`);
check(over === 0, `none asks less than its owner would take (${over} do)`);
check(sold > 0, `lots and buildings still change hands (${sold} deeds)`);
console.log(bad ? `\nlot-asks: ${bad} failed` : "\nlot-asks: ok");
process.exit(bad ? 1 : 0);
