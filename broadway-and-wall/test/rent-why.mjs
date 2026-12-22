// ASKING-RENT MOVES CARRY A CAUSAL SENTENCE.
//
// The rent is read off the leases signed, not set by an equation of vacancy, so the sentence names the move and the
// leases it was read off, and the cause ledger's event behind it names the market they signed in.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nRENT WHY\n");

let g = E.firstListings(E.newGame(77221, parcels), parcels, bbls);
let saw = null, before = 0;
for (let i = 0; i < 240 && !g.gameOver; i++) {
  before = g.econ.rentIdx.office;
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const why = g.econ.rentWhy?.office;
  if (why) { saw = why; break; }
}
check(!!saw, "office rentWhy is written after a material asking-rent move");
const now = g.econ.rentIdx.office, move = (100 * Math.abs(now / before - 1)).toFixed(1);
check(!!saw && saw.includes(`${now < before ? "fell" : "rose"} ${move}%`), `rentWhy states the direction and size of the month's move ("${saw}")`);
const leases = saw?.match(/ (\d+) leases in the last six months, (\d+)k sf, signed at \$([\d.]+) asking and \$([\d.]+) after concessions/);
check(!!leases && +leases[1] > 0 && +leases[2] > 0 && +leases[3] === +now.toFixed(2) && +leases[4] === +g.econ.effRentIdx.office.toFixed(2),
  "rentWhy names the leases the rent was read off, at the rents on the index");
const chain = E.whyChain(g, E.whyAt(g, "rent:office"));
check(chain[0]?.k === "market.rent" && chain[0].m === g.month && chain[1]?.k === "market.vacancy" && /availability [\d.]+%/.test(chain[1].t),
  `the event behind it names the dominant driver, the space on the market ("${chain[1]?.t}")`);

console.log("");
process.exit(bad ? 1 : 0);
