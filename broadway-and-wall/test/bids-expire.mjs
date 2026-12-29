// A BID IS GOOD TO ITS DATE. The bids on a marketed building used to stand word for word for over a year while the
// owner said nothing, so a listing was a free option on a rising market. A bid now stands two months, as every other
// offer does; then the bidder prices the building again: it renews, cuts, or withdraws (month/sales.rs renew_bids).
//
//   RS_TYPED=<dir> node test/bids-expire.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const seen = { stale: 0, over: 0, up: 0, renewed: 0, cut: 0, withdrew: 0, emptied: 0, lost: 0, back: 0, quiet: 0, listings: 0, longest: 0 };

for (const [run, city] of [[12007, 7], [4242, 11], [31337, 23]]) {
  const built = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const P = built.parcels, bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 20_000_000), P, bbls);
  for (const li of [...g.listings].filter((l) => P[l.bbl]?.bldgArea > 0 && l.ask < 3e6).sort((a, b) => b.ask - a.ask).slice(0, 4)) {
    const b = E.buyListing(g, P, li.bbl, "cash");
    if (!b.err) g = b.s;
  }
  for (let m = 0; m < 26; m++) {
    if (m === 2) for (const h of Object.values(g.holdings)) {
      const L = E.listForSale(g, P, h.bbl, Math.round(E.ownedHoldingValue(g, P, h)), "marketed");
      if (!L.err) { g = L.s; seen.listings++; }
    }
    const was = new Map(Object.values(g.holdings).map((h) => [h.bbl, h.sale]));
    g = E.advanceMonth(g, P, bbls, built.adjacency);
    for (const [bbl, old] of was) {
      const now = g.holdings[bbl]?.sale;
      const due = (old?.bids ?? []).filter((b) => !b.dropped && g.month > b.expiresM);
      if (due.length && !now) seen.lost++;
      if (due.length && now && !now.bids) seen.emptied++;
      if (old && !old.bids && now?.bids) seen.back++;
      if (old && now && now.mode !== "marketed") seen.quiet++;
      for (const b of now?.bids ?? []) {
        if (b.dropped) { if (due.some((x) => x.name === b.name)) seen.withdrew++; continue; }
        if (!(b.expiresM >= g.month)) seen.stale++;
        seen.longest = Math.max(seen.longest, g.month - b.atM);
        const x = due.find((y) => y.name === b.name);
        if (!x) continue;
        if (b.price > x.price && !(b.max > x.max)) seen.up++;
        if (b.price > b.max) seen.over++;
        if (b.price < x.price) seen.cut++; else seen.renewed++;
      }
    }
  }
}
console.log("  ", JSON.stringify(seen));
check(seen.listings >= 6, `buildings listed (${seen.listings})`);
check(seen.stale === 0, "no bid stands past its date");
check(seen.over === 0, "a renewed bid is no more than the bidder would pay that day");
check(seen.up === 0, "a bid nobody countered rises only where the building is worth more to its bidder");
check(seen.renewed > 0 && seen.cut + seen.withdrew + seen.emptied > 0, "bids renew, and bids come down or go");
check(seen.lost === 0 && seen.quiet === 0, "the building stays listed with its broker when its bids are gone");
console.log(bad ? `\nbids-expire: ${bad} failed` : "\nbids-expire: ok");
process.exit(bad ? 1 : 0);
