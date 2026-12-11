// A BUILDING'S LISTING GOES WITH THE DEED (2026-12-11).
//
//   pnpm engine && node test/sale-keeps-listing.mjs
//
// The asking-rent book (Holding.ask / StreetRoll.ask) and the age of the
// space on offer (askVac / vac) are the building's, not the owner's. They
// were dropped at every sale: a purchase restarted the player's dark clock
// and opened its book at the street's asking, a sale to a firm opened the
// buyer's book fresh at the comps. Measured before: a player's office 81%
// empty asking 1.28x its market for eight months drew one tour; the month
// after the sale it was 80% let at the comps. The suites being made ready
// went the same way: 20,465 of a building's 24,079 empty feet were in the
// player's make-ready and showable the month the street took them. Checks, on
// the real paths: a purchase copies the street's book, clock and make-ready
// onto the holding; a sale to a firm puts the player's on the street's roll.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(1, E.normalizeParcels);
let fails = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) fails++; };
let g = E.firstListings(E.newGame(4243, parcels), parcels, bbls);
g = { ...g, cash: 200e6 };

// 1. A PURCHASE: an office building with space on offer and a street book
let bbl = null, before = null;
for (let m = 0; m < 36 && !bbl; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  for (const li of [...g.listings]) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || g.holdings[li.bbl] || !(E.useRentableSf(rec, "office") > 0)) continue;
    const roll = g.econ.streetRolls?.[li.bbl];
    if (!roll?.ask?.office || roll.vac?.office === undefined) continue;
    const snap = { ask: structuredClone(roll.ask.office), vac: roll.vac.office };
    const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (r.err) continue;
    g = r.s; bbl = li.bbl; before = snap;
    break;
  }
}
ok("bought an office building with space on offer", !!bbl);
if (bbl) {
  const h = g.holdings[bbl];
  ok("its asking-rent book came with the deed", h.ask?.office?.a === before.ask.a && h.ask?.office?.c === before.ask.c,
    `street ${before.ask.a} / ${before.ask.c?.toFixed(3)}, now ${h.ask?.office?.a} / ${h.ask?.office?.c?.toFixed(3)}`);
  ok("and the month its space went on offer", h.askVac?.office === before.vac, `street m${before.vac}, now m${h.askVac?.office}`);

  // 2. A SALE TO A FIRM: the player's book and clock go to the street
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  const mine = g.holdings[bbl];
  const held = { ask: mine?.ask?.office ? { ...mine.ask.office } : null, vac: mine?.askVac?.office, vsf: undefined, ready: 0, empty: 0 };
  g = E.listForSale(g, parcels, bbl, Math.round(mine.costBasis * 0.8), "marketed").s;
  let closed = false;
  for (let m = 0; m < 10 && !closed; m++) {
    const h2 = g.holdings[bbl];
    const bids = h2?.sale?.bids;
    const rivals = E.livingRivals(g).map((r) => r.name);
    const idx = bids ? bids.findIndex((b) => rivals.includes(b.name) && !b.dropped) : -1;
    if (idx >= 0) {
      const r = E.acceptBid(g, parcels, bbl, idx);
      if (!r.err && r.s.holdings[bbl]?.sale?.offer) {
        // the book the street will carry is the one last month's pass left (heldBooks)
        held.ask = g.econ.heldBooks?.[bbl]?.ask?.office ? { ...g.econ.heldBooks[bbl].ask.office } : null;
        held.vac = g.econ.heldBooks?.[bbl]?.vac?.office;
        held.vsf = g.econ.heldBooks?.[bbl]?.vsf?.office;
        held.empty = Math.round(E.useVacantSf(E.resolveRec(parcels, g, bbl), g.holdings[bbl], "office"));
        held.ready = (g.econ.heldBooks?.[bbl]?.ready ?? []).filter((x) => (x.use ?? "office") === "office" && x.readyM > g.month + 1).reduce((a, x) => a + x.sf, 0);
        const c = E.acceptSaleOffer(r.s, parcels, bbl, false);
        if (!c.err) { g = c.s; closed = true; break; }
      }
    }
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
  }
  ok("sold it to a firm", closed);
  console.log(`      at the sale: office on offer ${held.vsf ?? 0} sf since m${held.vac ?? "-"}, ${Math.round(held.ready)} sf being made ready`);
  if (closed) {
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const roll = g.econ.streetRolls?.[bbl];
    ok("the building is back on the street", !!roll);
    // the street's space on offer is the player's, less what let; the suites in make-ready are not on offer yet
    // (a suite whose make-ready ends this month, or space under the smallest lettable suite, may be on offer now)
    ok("the suites being made ready stay off the market", (roll?.vsf?.office ?? 0) <= held.empty - held.ready + 1,
      `${held.empty} sf empty at the sale, ${Math.round(held.ready)} sf of it being made ready past this month; the street offers ${roll?.vsf?.office ?? 0} sf`);
    if (held.vac !== undefined) ok("the street's clock carries on from the player's", roll?.vac?.office !== undefined && Math.abs(roll.vac.office - held.vac) < 1,
      `player's space on offer since m${held.vac}, street's since m${roll?.vac?.office}`);
    if (held.ask) {
      // one month of the street's review moves it, but it carries on from the player's book rather than opening at the comps
      const comps = E.compsFace(g.econ, E.useRentPsfYr(E.resolveRec(parcels, g, bbl), g.econ, "good", "office"), "office");
      const a = roll?.ask?.office?.a;
      ok("the street's book carries on from the player's", a !== undefined && Math.abs(Math.log(a / held.ask.a)) < 0.1,
        `player's ask ${held.ask.a}, street's next month ${a}, the comps ${comps?.toFixed(2)}`);
    } else console.log("      (the player's book had no office ask to carry)");
  }
}
process.exit(fails ? 1 : 0);
