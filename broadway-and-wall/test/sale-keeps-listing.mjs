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
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(1, E.normalizeParcels);
let fails = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) fails++; };
let g, mine, bought = 0, sold = 0, clocks = 0, readied = 0;
// (games until both kinds of sale have been seen: how many offices with space come up for sale is each town's luck)
for (const seed of [4243, 11, 12007, 550991]) {
if (clocks && readied) break;
g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
g = { ...g, cash: 200e6 };
console.log(`      seed ${seed}`);

// 1. A PURCHASE: office buildings with space on offer and a street book
mine = [];
for (let m = 0; m < 24 && mine.length < 6; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  const offered = E.reading(g, () => g.listings.filter((li) => {
    const roll = g.econ.streetRolls?.[li.bbl];
    if (!roll?.ask?.office || roll.vac?.office === undefined || g.holdings[li.bbl]) return false;
    const rec = E.resolveRec(parcels, g, li.bbl);
    return rec && rec.class !== "land" && E.useRentableSf(rec, "office") > 0;
  }));
  for (const li of offered) {
    if (mine.length >= 6) break;
    const roll = g.econ.streetRolls[li.bbl];
    const snap = { ask: structuredClone(roll.ask.office), vac: roll.vac.office };
    const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (r.err) continue;
    g = r.s; mine.push({ bbl: li.bbl, before: snap, h: structuredClone(g.holdings[li.bbl]) });
  }
}
bought += mine.length;
for (const { before, h } of mine) {
  ok("its asking-rent book came with the deed", h.ask?.office?.a === before.ask.a && h.ask?.office?.c === before.ask.c,
    `street ${before.ask.a} / ${before.ask.c?.toFixed(3)}, now ${h.ask?.office?.a} / ${h.ask?.office?.c?.toFixed(3)}`);
  ok("and the month its space went on offer", h.askVac?.office === before.vac, `street m${before.vac}, now m${h.askVac?.office}`);
}

// 2. A SALE TO A FIRM: the player's book and clock go to the street
g = E.advanceQuarter(g, parcels, bbls, adjacency);
const offer = () => { for (const { bbl } of mine) if (g.holdings[bbl] && !g.holdings[bbl].sale) g = E.listForSale(g, parcels, bbl, Math.round(g.holdings[bbl].costBasis * 0.8), "marketed").s; };

/** The building sold today to a firm that bids for it, or null: what the player's book held, and the town a month on. */
function sellTo(bbl) {
  // a bid off the campaign's list, or the offer a firm puts in once the call has passed
  const sale = g.holdings[bbl]?.sale;
  const rivals = E.livingRivals(g).map((r) => r.name);
  const idx = sale?.bids ? sale.bids.findIndex((b) => rivals.includes(b.name) && !b.dropped) : -1;
  if (idx < 0 && !rivals.includes(sale?.offer?.from)) return null;
  const r = idx >= 0 ? E.acceptBid(g, parcels, bbl, idx) : { s: g };
  if (r.err || !r.s.holdings[bbl]?.sale?.offer) return null;
  const c = E.acceptSaleOffer(r.s, parcels, bbl, false);
  if (c.err) return null;
  // the book the street will carry is the one last month's pass left (heldBooks)
  const book = g.econ.heldBooks?.[bbl];
  return {
    ask: book?.ask?.office, vac: book?.vac?.office, vsf: book?.vsf?.office ?? 0,
    empty: Math.round(E.useVacantSf(E.resolveRec(parcels, g, bbl), g.holdings[bbl], "office")),
    ready: (book?.ready ?? []).filter((x) => (x.use ?? "office") === "office" && x.readyM > g.month + 1).reduce((a, x) => a + x.sf, 0),
    after: () => E.advanceQuarter(c.s, parcels, bbls, adjacency),
  };
}

for (let m = 0; m < 24 && !(clocks && readied); m++) {
  offer();
  for (const { bbl } of mine) {
    const held = sellTo(bbl);
    if (!held) continue;
    // space coming on offer next month starts its own clock, so the clock is read on a sale where none does
    const still = held.vac !== undefined && held.empty - held.ready - held.vsf <= 1;
    if (!(still && !clocks) && !(held.ready > 0 && !readied)) continue;
    sold++;
    console.log(`      ${bbl} sold in m${g.month}: office on offer ${held.vsf} sf since m${held.vac ?? "-"}, ${Math.round(held.ready)} sf being made ready`);
    const a = held.after(), roll = a.econ.streetRolls?.[bbl];
    ok("the building is back on the street", !!roll);
    if (held.ready > 0) {
      readied++;
      // the street's space on offer is the player's, less what let; the suites in make-ready are not on offer yet
      // (a suite whose make-ready ends this month, or space under the smallest lettable suite, may be on offer now)
      ok("the suites being made ready stay off the market", (roll?.vsf?.office ?? 0) <= held.empty - held.ready + 1,
        `${held.empty} sf empty at the sale, ${Math.round(held.ready)} sf of it being made ready past this month; the street offers ${roll?.vsf?.office ?? 0} sf`);
    }
    if (still) {
      clocks++;
      ok("the street's clock carries on from the player's", roll?.vac?.office !== undefined && Math.abs(roll.vac.office - held.vac) < 1,
        `player's space on offer since m${held.vac}, street's since m${roll?.vac?.office}`);
    }
    // one month of the street's review moves it, but it carries on from the player's book rather than opening at the comps
    const comps = E.compsFace(a.econ, E.useRentPsfYr(E.resolveRec(parcels, a, bbl), a.econ, "good", "office"), "office");
    const px = roll?.ask?.office?.a;
    ok("the street's book carries on from the player's", px !== undefined && held.ask && Math.abs(Math.log(px / held.ask.a)) < 0.1,
      `player's ask ${held.ask?.a}, street's next month ${px}, the comps ${comps?.toFixed(2)}`);
  }
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
}
}
ok("bought office buildings with space on offer", bought > 0, `${bought}`);
ok("sold to a firm", sold > 0, `${sold}`);
ok("a sale with the player's space on offer and none joining it", clocks > 0);
ok("a sale with suites still being made ready", readied > 0);
process.exit(fails ? 1 : 0);
