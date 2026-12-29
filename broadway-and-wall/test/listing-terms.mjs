// LISTING TERMS (step 6.09): how long a listing runs is a term, not a die.
//
//   pnpm engine && node test/listing-terms.mjs
//
//   1. a firm's lot whose ask already stands at its reserve is withdrawn when
//      a round fails (the market has answered). A building's owner asks its
//      broker before it lists, so its ask at the reserve runs to its term
//      (#2024), as a compelled one (fund life) does;
//   2. over a short town, every firm listing placed carries its term: a
//      voluntary one LISTING_TERM_M, a sale against a deadline at least the
//      months a sale takes (execSellM), a receiver's frame LISTING_TERM_M.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

const g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
console.log("the floor test");
{
  const at = { sellerId: "x", reason: "voluntary", reserve: 1_234_400, ask: 1_234_400 };
  ok(E.voluntaryAtReserve(at), "ask equal to the reserve is at the floor");
  ok(E.voluntaryAtReserve({ ...at, ask: 1_234_000 }), "the reserve rounded down to the $1,000 is at the floor");
  ok(E.voluntaryAtReserve({ ...at, reserve: 1_234_600, ask: 1_235_000 }), "the reserve rounded up to the $1,000 is at the floor");
  ok(!E.voluntaryAtReserve({ ...at, ask: 1_300_000 }), "an ask above the floor is not");
  ok(!E.voluntaryAtReserve({ ...at, reason: "fund-life" }), "a fund-life listing is not voluntary");
  ok(!E.voluntaryAtReserve({ ...at, sellerId: undefined }), "anonymous tape inventory is not a firm's voluntary listing");
}

console.log("a round that fails at the reserve");
{
  const rec = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b))
    .find((r) => r && r.bldgArea > 8000 && r.class !== "land" && !E.isCivicLand(g, r.bbl) && !g.holdings[r.bbl]
      && !g.listings.some((l) => l.bbl === r.bbl)));
  const v = E.assetValue(rec, g.econ, E.gradeOf(g, rec));
  // a floor nobody on the street meets: ten times the building
  const reserve = Math.round(10 * v / 1000) * 1000;
  const lot = E.reading(g, () => bbls.map((b) => E.resolveRec(parcels, g, b))
    .find((r) => r && r.class === "land" && r.lotArea > 1500 && !E.isCivicLand(g, r.bbl) && !g.holdings[r.bbl] && !g.listings.some((l) => l.bbl === r.bbl)));
  const base = { bbl: rec.bbl, listedM: g.month - 3, expiresM: g.month + 6, sellerId: "nobody", reserve };
  const run = (li) => {
    const s = structuredClone(g);
    s.listings = [...s.listings.filter((l) => l.bbl !== li.bbl), { ...li }];
    E.tickListingAbsorption(s, parcels);
    return s.listings.find((l) => l.bbl === li.bbl);
  };
  ok(!run({ ...base, bbl: lot.bbl, ask: 1e9, reserve: 1e9, reason: "voluntary" }), "a lot, voluntary, ask at the reserve: withdrawn");
  ok(!!run({ ...base, ask: reserve, reason: "voluntary" }), "a building, voluntary, ask at the reserve: runs to its term");
  ok(!!run({ ...base, ask: reserve, reason: "fund-life" }), "fund life, ask at the reserve: runs to its term");
  ok(!!run({ ...base, ask: 2 * reserve, reason: "voluntary" }), "voluntary, ask above the reserve: stays");
  ok(!!run({ ...base, ask: reserve, reason: "voluntary", listedM: g.month }), "voluntary, still premarketing: stays");
}

console.log("the terms a short town writes");
{
  const MONTHS = Number(process.env.MONTHS ?? 18);
  // (seed 4242: on 12007 no fund came to its end with a building left to sell in twenty years, 2026-12-29)
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  const seen = new Set();
  const by = { voluntary: [], deadline: [], frame: [], reo: [], fund: [] };
  // (and on until each kind has been listed: a half-built frame comes up only when a builder has failed)
  for (let m = 0; m < MONTHS || (m < 180 && (!by.frame.length || !by.deadline.length)); m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const l of g.listings) {
      const key = `${l.bbl}:${l.listedM}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (l.listedM !== g.month - 1 && l.listedM !== g.month) continue;
      const life = l.expiresM - l.listedM;
      // (a frame a bank took at the auction is the bank's own sale, 8 to 14 months, auction.rs; and a fund near its end lists for
      // what is left of its life, firmops.rs on_seller_clock)
      if (l.halfBuilt && l.reoBook) by.reo.push(life);
      else if (l.clock) by.fund.push(life);
      else if (l.halfBuilt) by.frame.push(life);
      else if (l.sellerId && l.reason === "voluntary") by.voluntary.push(life);
      else if (l.sellerId && (l.reason === "fund-life" || l.reason === "merchant")) by.deadline.push(life);
    }
  }
  console.log(`    placed: ${by.voluntary.length} voluntary, ${by.deadline.length} against a deadline, ${by.frame.length} frames`);
  ok(by.voluntary.length > 0, "the town placed voluntary firm listings");
  ok(by.voluntary.every((x) => x === E.LISTING_TERM_M), `every voluntary listing runs LISTING_TERM_M (${E.LISTING_TERM_M})`);
  ok(by.deadline.length > 0 && by.deadline.every((x) => x >= E.execSellM()), `every sale against a deadline runs at least execSellM (${E.execSellM()})`);
  ok(by.frame.length > 0 && by.frame.every((x) => x === E.LISTING_TERM_M), "every receiver's frame runs LISTING_TERM_M");
  ok(by.reo.every((x) => x >= 8 && x <= 14) && by.fund.every((x) => x >= 1 && x < E.LISTING_TERM_M), `a bank's frame runs 8 to 14 months (${by.reo.length}), and a listing against its fund's end is shorter than the term (${by.fund.length})`);
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
