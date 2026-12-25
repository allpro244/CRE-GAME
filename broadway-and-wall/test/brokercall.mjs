// WHEN DOES THE PHONE FIRST RING?
//
// The owner's ruling: the first broker call must come no sooner than two years
// into the game. Nobody rings a name they have never heard, and a cold call in
// the first winter reads as the game handing you a deal rather than as the
// street noticing you exist.
//
// This MEASURES it rather than asserting the constant, because the gate is only
// half the mechanic: the drought clock (quietMs) drives the hazard, and a change
// anywhere in the inbound-channel accounting could either push the first call
// out to year six or — if the gate is ever lost in a refactor — let one through
// in month three. Both are regressions and neither shows up in a type check.
//
// Two players. One is idle: nobody has closed with him, so he may never be rung, but a call that does come must not
// come early. The other buys what is for sale and keeps it. Brokers ring buyers they have closed deals with
// (month/brokercalls.rs), so he is the one they would ring most. The owner asked for the phone to be four times quieter
// (`QUIETER` there), so it must stay quiet for him too: no more than one call a town in seven years, on average. No call
// at all is allowed, so this does not catch a phone that has stopped working.
//
//   node test/brokercall.mjs
import { harnessEngine } from "./rs-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "hamlet";   // the rule is about one player's phone, not the size of the town
const E = await harnessEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

const FLOOR = 24;      // the ruling: no call before the second anniversary
const YEARS = Number(process.env.YEARS ?? 7), SEEDS = [11, 22, 33, 44, 55, 66, 77, 88];

/** The months a broker rang one player in. */
function calls(seed, buys) {
  const parcels = structuredClone(P0), rang = [];
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls), was = new Set();
  g = { ...g, cash: buys ? 60_000_000 : 8_000_000 };
  for (let m = 0; m < YEARS * 12; m++) {
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const now = new Set(Object.entries(g.approaches).filter(([, a]) => a.inbound && a.ask).map(([b, a]) => `${b}:${a.q}`));
    for (const k of now) if (!was.has(k)) rang.push(g.month);
    was = now;
    if (!buys || Object.keys(g.holdings).length >= 8) continue;
    for (const li of g.listings) {
      const rec = E.resolveRec(parcels, g, li.bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea) continue;
      const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
      if (!r.err) { g = r.s; break; }
    }
  }
  return { rang, held: Object.keys(g.holdings).length };
}

const idle = [], buyer = [];
let rung = 0;
for (const seed of SEEDS) {
  const a = calls(seed, false), b = calls(seed, true);
  idle.push(...a.rang); buyer.push(...b.rang); rung += b.rang.length > 0;
  console.log(`seed ${String(seed).padStart(2)}: idle rung ${a.rang.length} times (months ${a.rang.join(", ") || "none"}); a buyer of ${b.held} buildings ${b.rang.length} (months ${b.rang.join(", ") || "none"})`);
}
const fails = [], early = [...idle, ...buyer].filter((m) => m < FLOOR);
if (early.length) fails.push(`${early.length} calls before month ${FLOOR} (earliest ${Math.min(...early)})`);
if (buyer.length > SEEDS.length || idle.length > SEEDS.length) fails.push(`${buyer.length} calls to a player who buys and ${idle.length} to an idle one, in ${SEEDS.length} towns and ${YEARS} years: louder than the owner asked for`);
if (fails.length) { console.log("\nFAIL: " + fails.join("; ")); process.exit(1); }
console.log(`\nPASS: no call before month ${FLOOR}, and the phone is as quiet as asked: ${buyer.length} calls to a player who buys, in ${rung} of ${SEEDS.length} towns, and ${idle.length} to the idle one.`);
