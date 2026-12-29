// BEST AND FINAL, AND A TYPO IS NOT AN OFFER (playtest 2026-11-27, F13 and F3).
//
// F13. An offer at the ask that a firm on the street outbid was refused with
// "the ask stands" and no number. Since step 5 PR12b the firms are in talks
// with the seller, each with a standing offer; an offer under the best of
// them hears the seller's number (at least that offer and a tick) and how
// many firms have offers in (since 2026-12-05 the broker says offers exist,
// not what they are: NAR SoP 1-15), and the seller's number takes it. One offer a month.
//
// F3. A bid of zero, a negative, NaN or Infinity fell through to the insult
// branch and the seller pulled the listing (or printed "$— of equity").
// Every offer path now answers "Name a real number." and touches nothing.
//
// No draw anywhere in it: every answer is read off the round.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

function ok(label, cond) {
  if (!cond) throw new Error(`FAIL  ${label}`);
  console.log(`  OK   ${label}`);
}
const money = (n) => `$${(n / 1e6).toFixed(3)}M`;

const C = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(C.parcels));
let g = E.firstListings(E.newGame(12007, parcels, undefined, undefined), parcels, C.bbls);
g = E.advanceQuarter(g, parcels, C.bbls, C.adjacency);
g = { ...g, cash: g.cash + 20e6 };          // headroom: the test is the seller's answer, not the purse
const rngOf = (s) => JSON.stringify([s.rng, s.streams ?? null]);
const rng0 = rngOf(g);
if (typeof g.rng !== "number") throw new Error("FAIL  the rng state is where this test reads it");
const isBuilding = (bbl) => { const r = E.resolveRec(parcels, g, bbl); return !!r && r.class !== "land" && r.bldgArea > 0; };

// ---- F3: typo bids on every offer path -------------------------------------
console.log("F3 — a typo is not an offer");
const li0 = g.listings.find((l) => isBuilding(l.bbl) && !l.halfBuilt);
ok("a building on the tape to bid on", !!li0);
for (const b of [-1e6, 0, NaN, Infinity, -Infinity]) {
  const x = E.buyListing(g, parcels, li0.bbl, "cash", 1, b);
  ok(`buyListing ${b}: "Name a real number.", listing up, nothing moved`,
    x.err === "Name a real number." && x.s === g && g.listings.some((l) => l.bbl === li0.bbl));
}
// a real number nowhere near theirs is refused, not an insult: the listing
// stays and the seller says what it would take (step 5 PR6)
{
  const x = E.buyListing(g, parcels, li0.bbl, "cash", 1, 1);
  ok("a $1 bid is refused; the listing stays and the seller names its number",
    !x.err && x.refused && x.s.listings.some((l) => l.bbl === li0.bbl) && /would take/.test(x.msg ?? "") && x.s.rng === g.rng);
}
// off-market: an owner with an ask, a counter, and the player's own sale's offer and bid list
{
  const bbl = Object.keys(parcels).find((b) => isBuilding(b) && !g.listings.some((l) => l.bbl === b) && !g.holdings[b]
    && !E.coldOnDeed(g, parcels, b));
  const s1 = structuredClone(g);
  s1.approaches[bbl] = { q: s1.month, refused: false, ask: 1_000_000 };
  for (const b of [NaN, 0, -5]) {
    const x = E.buyOffMarket(s1, parcels, bbl, "cash", 1, b);
    ok(`buyOffMarket ${b}: "Name a real number."`, x.err === "Name a real number." && x.s === s1);
    const y = E.counterOffMarket(s1, parcels, C.adjacency, bbl, b);
    ok(`counterOffMarket ${b}: "Name a real number."`, y.err === "Name a real number." && y.s === s1 && !s1.approaches[bbl].countered);
  }
  // a building of your own on the market with an offer and a bid list
  const mine = g.listings.find((l) => isBuilding(l.bbl) && !l.halfBuilt && l.bbl !== li0.bbl);
  const bought = E.executePurchase(structuredClone(g), parcels, mine.bbl, mine.ask, "cash", false, 1);
  ok("bought a building to sell", !bought.err && !!bought.s.holdings[mine.bbl]);
  const s2 = bought.s;
  s2.holdings[mine.bbl].sale = {
    ask: mine.ask, listedM: s2.month, mode: "marketed",
    offer: { price: Math.round(mine.ask * 0.9), expiresM: s2.month + 2, from: "a firm" },
    bids: [{ name: "a firm", price: Math.round(mine.ask * 0.9), credibility: 0.8, note: "" }],
  };
  for (const b of [NaN, 0, -1]) {
    const x = E.counterSale(s2, parcels, mine.bbl, b);
    ok(`counterSale ${b}: "Enter a valid price."`, x.err === "Enter a valid price." && x.s === s2);
    const y = E.counterBid(s2, parcels, mine.bbl, 0, b);
    ok(`counterBid ${b}: "Enter a valid price."`, y.err === "Enter a valid price." && y.s === s2 && !s2.holdings[mine.bbl].sale.bids[0].countered);
  }
}

// ---- F13: the street's standing offers (step 5 PR12b) ----------------------
console.log("F13 — an offer under a firm's standing offer hears the seller's number");
// The firms bid on the tape in talks of their own (firmDeals.ts reviewTape):
// the best standing offer this month is O, and an offer must beat it by a
// tick wherever it binds (acquire.ts sellerNeeds). There is no best and final
// on a listing any more and nothing is written to Listing.final.
let found = 0;
let G = g;
for (let k = 0; k < 6 && found < 3; k++) {
if (k) G = { ...E.advanceQuarter(G, parcels, C.bbls, C.adjacency), cash: G.cash };
const rngG = rngOf(G);
for (const li of G.listings) {
  const rec = E.resolveRec(parcels, G, li.bbl);
  if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || li.halfBuilt || G.talks?.[li.bbl]) continue;
  const top = E.standingTop(G, li.bbl);
  if (!(top.price >= li.ask)) continue;
  const at = `${parcels[li.bbl].address} (ask ${money(li.ask)}, best standing ${money(top.price)})`;
  const need = E.sellerNeeds(G, parcels, li, rec, top.price).need;
  ok(`${at}: the seller's number to you beats the street's by a tick (${money(need)})`, need >= top.price + E.PRICE_TICK);
  const first = E.buyListing(G, parcels, li.bbl, "cash", 1);
  // the broker says other offers exist, not what they are (2026-12-05: NAR
  // Standards of Practice 1-15; actions.ts buyListing, firmDeals.ts streetView)
  ok(`${at}: an offer at the ask is refused with the seller's number and the count of offers in, not their prices`,
    first.refused && /would take/.test(first.msg ?? "") && new RegExp(`${top.n} firms? ha(s an offer|ve offers) in`).test(first.msg ?? "")
    && !/stands at/.test(first.msg ?? "")
    && first.s.listings.find((l) => l.bbl === li.bbl)?.final === undefined);
  const again = E.buyListing(first.s, parcels, li.bbl, "cash", 1, need);
  ok(`${at}: a second number the same month gets the guard`, /has your offer for this month/.test(again.err ?? ""));
  const win = E.buyListing(G, parcels, li.bbl, "cash", 1, need);
  ok(`${at}: the seller's number takes it`, !win.err && !win.refused && !!win.s.holdings[li.bbl]);
  ok(`${at}: no draw in any of it`, [first, again, win].every((x) => rngOf(x.s) === rngG));
  if (++found >= 3) break;
}
}
ok(`found listings where a firm stands at or over the ask (${found})`, found >= 1);

// ---- the seller's best and final on your own sale: the competition sets the lift
console.log("Best and final on your own sale — each finalist goes as far as the room forces, no further");
{
  // the first building on the tape the player's purse can buy for cash (the
  // tape's first building can be past it: seed 12007's is a $58M tower)
  let mine = null, bought = null;
  for (const l of g.listings) {
    if (!isBuilding(l.bbl) || l.halfBuilt) continue;
    const b = E.executePurchase(structuredClone(g), parcels, l.bbl, l.ask, "cash", false, 1);
    if (!b.err) { mine = l; bought = b; break; }
  }
  if (!bought) throw new Error("FAIL  setup: a building on the tape the player can buy for cash");
  const base = bought.s;
  // bids with no firm on record keep the walk-away they carry (walkAwayToday: null)
  const run = (bids) => {
    const s = structuredClone(base);
    s.holdings[mine.bbl].sale = { ask: mine.ask, listedM: s.month, mode: "marketed", bids: structuredClone(bids) };
    const r = E.bestAndFinal(s, parcels, mine.bbl);
    if (r.err) throw new Error(r.err);
    return { bids: r.s.holdings[mine.bbl].sale.bids, rng: rngOf(r.s) };
  };
  const B = (name, price, max) => ({ name, price, max, credibility: 0.8, note: "" });
  const lone = run([B("A", 900_000, 1_000_000)]);
  ok("a lone bidder has nobody to beat and stands at its bid", lone.bids[0].price === 900_000 && !lone.bids[0].dropped);
  const two = run([B("A", 900_000, 1_000_000), B("B", 880_000, 950_000)]);
  ok("two finalists: the leader goes a tick over the runner-up's walk-away, so they never tie; the runner-up to its own",
    two.bids[0].name === "A" && two.bids[0].price === 950_000 + E.PRICE_TICK && two.bids[1].name === "B" && two.bids[1].price === 950_000);
  const four = run([B("A", 900_000, 1_000_000), B("D", 890_000, 890_000), B("B", 880_000, 950_000), B("C", 850_000, 870_000)]);
  const by = Object.fromEntries(four.bids.map((b) => [b.name, b]));
  // A finalist at its walk-away STANDS on its number (2026-11-28): a bidder
  // whose numbers still close at its bid says "that was our best" and stays
  // in; only one that can no longer close at it withdraws. (ec472132 had it
  // walk, which no real bidder does, and which on the town's tape — now on
  // the same law, negotiation.ts deadlineRound — would drop the leader in 5 of
  // 14 contested rooms at seed 12007 month 8 and lower the price.)
  ok("a finalist already at its walk-away stands at it; the rest go to what the room forces",
    !by.D.dropped && by.D.price === 890_000 && by.A.price === 950_000 + E.PRICE_TICK && by.B.price === 950_000 && four.bids[0].name === "A" && !by.C.dropped);
  ok("a non-finalist's standing bid stays as it was", by.C.price === 850_000);
  const shut = run([B("A", 900_000, 1_000_000), B("B", 880_000, 880_000)]);
  ok("the runner-up stands at its walk-away; the leader has nobody above it and stands", shut.bids[0].name === "A" && shut.bids[0].price === 900_000
    && !shut.bids[1].dropped && shut.bids[1].price === 880_000);
  // one that can no longer close at its own bid (walk-away under it) withdraws
  const gone = run([B("A", 900_000, 1_000_000), B("B", 880_000, 870_000)]);
  ok("a finalist whose walk-away is under its bid withdraws; the leader stands", gone.bids[0].name === "A" && gone.bids[0].price === 900_000
    && gone.bids.find((b) => b.name === "B").dropped);
}
console.log("best-and-final: OK");
