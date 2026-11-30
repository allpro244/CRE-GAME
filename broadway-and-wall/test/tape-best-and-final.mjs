// ONE BEST AND FINAL FOR EVERY MARKETED SALE (2026-11-28, playtest wave 2).
//
// Wave 1 gave the PLAYER's sales a best-and-final round with the cover rule
// (actions.ts bestAndFinal, and a player's lost final on a listing), but the
// town's own tape closed at the leader's sealed, shaded bid: a runner-up firm
// could never top the winner. One rulebook: every marketed sale now runs the
// same pure function, propmarket.ts finalRound.
//
// 1. finalRound on hand-made rooms: a lone bidder stands; two bidders, the
//    leader goes to the runner-up's walk-away and keeps the lead; a finalist
//    at walk === price stands, one with walk < price withdraws; a standing
//    bid outside the finalists is cover at its price and is not lifted; at an
//    equal number the firm leads the player; no draw.
// 2. On a month-1 seed-12007 state, every room on the tape: the price the
//    final sets is >= the sealed best, <= the winner's walk-away, and equal to
//    the sealed bid where only one firm bid.
// 3. tickListingAbsorption applies it: each contested listing put to the
//    month's round alone (so no other trade that month moves a firm's purse)
//    trades, if it trades to the round's winner, at exactly the final's price.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

function ok(label, cond) {
  if (!cond) throw new Error(`FAIL  ${label}`);
  console.log(`  OK   ${label}`);
}
const money = (n) => `$${(n / 1e6).toFixed(3)}M`;

// ---- 1. the law, on hand-made rooms ----------------------------------------
console.log("finalRound — the finalists play each other, never past their walk-aways");
{
  const X = (id, price, walk, extra = {}) => ({ id, price, walk, ...extra });
  const by = (xs) => Object.fromEntries(xs.map((x) => [x.id, x]));
  const lone = E.finalRound([X("A", 900, 1000)]);
  ok("a lone bidder has nobody to beat and stands at its bid", lone[0].price === 900 && !lone[0].dropped);
  const two = E.finalRound([X("B", 880, 950), X("A", 900, 1000)]);
  ok("two bidders: the leader goes to the runner-up's walk-away and keeps the lead",
    two[0].id === "A" && two[0].price === 950 && two[1].id === "B" && two[1].price === 950);
  const at = by(E.finalRound([X("A", 900, 1000), X("B", 880, 880)]));
  ok("a finalist at its walk-away stands (walk === price)", !at.B.dropped && at.B.price === 880 && at.A.price === 900);
  const under = by(E.finalRound([X("A", 900, 1000), X("B", 880, 870)]));
  ok("a finalist that can no longer close at its bid (walk < price) withdraws", under.B.dropped && under.A.price === 900);
  const four = by(E.finalRound([X("A", 900, 1000), X("B", 890, 940), X("C", 880, 930), X("D", 870, 2000)]));
  ok("the bid outside the top three is cover at its price, and is not lifted", four.D.price === 870 && !four.D.finalist);
  ok("...and the finalists read each other's walk-aways (A to 940, B to 940, C to 930)",
    four.A.price === 940 && four.B.price === 940 && four.C.price === 930);
  const tie = E.finalRound([X("you", 950, 950, { player: true }), X("A", 900, 950)], 2);
  ok("at an equal number the firm leads the player", tie[0].id === "A" && tie[0].price === 950 && tie[1].player);
  const open = E.finalRound([X("A", 900, 1000), X("B", 880, 960), X("C", 860, 990), X("you", 940, 940, { player: true })], 4);
  ok("an open room (every bidder a finalist): the best walk-away pays the next one (A at 990)", open[0].id === "A" && open[0].price === 990);
}

// ---- 2. the town's tape at month 1 -----------------------------------------
console.log("The tape, seed 12007 month 1: the final never sells under the sealed best or past the winner's walk-away");
const C = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(C.parcels));
let g = E.firstListings(E.newGame(12007, parcels, undefined, undefined), parcels, C.bbls);
g = E.advanceQuarter(g, parcels, C.bbls, C.adjacency);
const rngOf = (s) => JSON.stringify([s.rng, s.streams ?? null]);
const rng0 = rngOf(g);
const rooms = [];
for (const li of g.listings) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || li.halfBuilt || g.talks?.[li.bbl]?.agreed || (li.earlyUntilM !== undefined && g.month < li.earlyUntilM)) continue;
  const building = rec.class !== "land" && rec.bldgArea > 0;
  const rd = building ? E.bidRound(g, parcels, rec, li) : E.landBidRound(g, parcels, rec, li);
  if (!rd.bids.length) continue;
  const xs = rd.bids.map((b) => ({ b, price: b.bid, walk: E.walkOf(b) }));
  const fr = E.finalRound(xs, 3).filter((e) => !e.dropped);
  rooms.push({ li, rec, building, sealed: rd.bids[0].bid, n: rd.bids.length, top: fr[0] });
}
const single = rooms.filter((r) => r.n === 1), contested = rooms.filter((r) => r.n > 1);
ok(`rooms with a bid on the tape (${rooms.length}: ${single.length} single, ${contested.length} contested)`, rooms.length >= 5 && contested.length >= 2);
ok("no finalist on the tape withdraws (a firm bids at most what it can fund, so walk >= bid)", rooms.every((r) => r.top));
ok("every room: the final price >= the sealed best", rooms.every((r) => r.top.price >= r.sealed));
ok("every room: the final price <= the winner's walk-away", rooms.every((r) => r.top.price <= r.top.walk));
ok("every single-bid room closes at its sealed bid", single.every((r) => r.top.price === r.sealed));
const lifted = contested.filter((r) => r.top.price > r.sealed);
console.log(`  ..   contested rooms lifted by the final: ${lifted.length} of ${contested.length}`
  + (lifted.length ? `, by ${lifted.map((r) => `${((r.top.price / r.sealed - 1) * 100).toFixed(2)}%`).join(" ")}` : ""));
ok("reading the rooms drew nothing", rngOf(g) === rng0);

// ---- 3. tickListingAbsorption runs the same final --------------------------
console.log("tickListingAbsorption: a contested listing alone at the month's round trades at the final's price");
// (Alone, because what a firm chases depends on the whole tape (pursuits) and
// every trade that month spends a purse; the room is read on the same state
// the month's round sees.)
let traded = 0, checked = 0, liftedTrades = 0, fellThrough = 0;
// Most contested rooms clear under the seller's reserve now that every firm
// that would buy bids (propmarket.ts pursuits), and on this state none of the
// lifted ones clears: a lifted room is a close contest of firms bidding their
// own numbers, and those mostly sit under the ask. So, failing a lifted trade
// at the sellers' own reserves, the same rooms go again with the seller under
// duress (reserve 0: it takes the best bid in the room, rivals.ts
// sellerTerms "duress"), which changes no bid and lets the round clear.
for (const duress of [false, true]) {
if (duress && liftedTrades > 0) break;
for (const r0 of contested) {
  const s = structuredClone(g);
  s.listings = [{ ...structuredClone(r0.li), ...(duress ? { reserve: 0 } : {}) }];
  s.comps = [];
  const li = s.listings[0];
  const rd = r0.building ? E.bidRound(s, parcels, r0.rec, li) : E.landBidRound(s, parcels, r0.rec, li);
  if (rd.bids.length < 2) continue;
  const top = E.finalRound(rd.bids.map((b) => ({ b, price: b.bid, walk: E.walkOf(b) })), 3).filter((e) => !e.dropped)[0];
  const sealed = rd.bids[0].bid;
  E.tickListingAbsorption(s, parcels);
  checked++;
  const c = s.comps.find((x) => x.bbl === li.bbl);
  if (!c) continue;
  if (c.buyer !== top.b.r.name) { fellThrough++; console.log(`  ..   ${r0.rec.address}: the winner could not close; ${c.buyer} took it at ${money(c.price)} (next bid)`); continue; }
  traded++;
  if (c.price > sealed) liftedTrades++;
  ok(`${r0.rec.address}${duress ? " (seller under duress)" : ""}: ${c.buyer} paid ${money(c.price)} = the final (sealed ${money(sealed)}, walk-away ${money(top.walk)})`,
    c.price === top.price && c.price >= sealed && c.price <= top.walk);
}
}
console.log(`  ..   ${checked} contested listings put to the round alone; ${traded} traded to the winner (${liftedTrades} above the sealed best), ${fellThrough} fell to the next bid`);
ok("at least one contested listing traded through the round", traded >= 1);
ok("...and at least one at a price the final lifted over the sealed best", liftedTrades >= 1);
console.log("tape-best-and-final: OK");
