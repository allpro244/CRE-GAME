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
// (`QUIETER` there), so it must stay quiet for him too: no more than one call a town every seven years, on average. And
// quiet is not dead. Measured on these towns (2026-12-25, the month's own chance of a call that is made, added up), he
// should be rung 2.2 times in 8 towns and seven years, and 9.0 times at the old rate: none at all in seven years is
// luck one time in nine. Played for fifteen, a phone that works stays silent in all 8 about one time in 300.
//
//   node test/brokercall.mjs
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { harnessEngine, typedDir } from "./rs-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "hamlet";   // the rule is about one player's phone, not the size of the town
const E = await harnessEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

const FLOOR = 24;      // the ruling: no call before the second anniversary
const YEARS = Number(process.env.YEARS ?? 15), IDLE_YEARS = Math.min(YEARS, 7), SEEDS = [11, 22, 33, 44, 55, 66, 77, 88];

/** The months a broker rang one player in. */
function calls(seed, buys) {
  const parcels = structuredClone(P0), rang = [];
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls), was = new Set();
  g = { ...g, cash: buys ? 60_000_000 : 8_000_000 };
  for (let m = 0; m < (buys ? YEARS : IDLE_YEARS) * 12; m++) {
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

// each town in its own process, one a core
if (process.env.TOWN) {
  console.log(JSON.stringify([calls(Number(process.env.TOWN), false), calls(Number(process.env.TOWN), true)]));
  process.exit(0);
}
const idle = [], buyer = [], left = [...SEEDS], got = new Map();
let rung = 0;
const play = (seed) => new Promise((done, stop) => {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, TOWN: String(seed) }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  p.on("close", (code) => (code ? stop(new Error(`town ${seed} stopped (${code})`)) : done(JSON.parse(out.trim().split("\n").at(-1)))));
});
typedDir();
await Promise.all(Array.from({ length: Math.min(SEEDS.length, availableParallelism()) }, async () => { while (left.length) { const seed = left.shift(); got.set(seed, await play(seed)); } }));
for (const seed of SEEDS) {
  const [a, b] = got.get(seed);
  idle.push(...a.rang); buyer.push(...b.rang); rung += b.rang.length > 0;
  console.log(`seed ${String(seed).padStart(2)}: idle rung ${a.rang.length} times (months ${a.rang.join(", ") || "none"}); a buyer of ${b.held} buildings ${b.rang.length} (months ${b.rang.join(", ") || "none"})`);
}
const fails = [], early = [...idle, ...buyer].filter((m) => m < FLOOR);
if (early.length) fails.push(`${early.length} calls before month ${FLOOR} (earliest ${Math.min(...early)})`);
const most = (years) => Math.ceil((SEEDS.length * years) / 7);
if (buyer.length > most(YEARS) || idle.length > most(IDLE_YEARS)) fails.push(`${buyer.length} calls to a player who buys and ${idle.length} to an idle one, in ${SEEDS.length} towns and ${YEARS} years: louder than the owner asked for`);
if (!buyer.length) fails.push(`no broker rang a player who buys in ${SEEDS.length} towns and ${YEARS} years: the phone is dead`);
if (fails.length) { console.log("\nFAIL: " + fails.join("; ")); process.exit(1); }
console.log(`\nPASS: no call before month ${FLOOR}, and the phone is as quiet as asked: ${buyer.length} calls to a player who buys, in ${rung} of ${SEEDS.length} towns, and ${idle.length} to the idle one.`);
