// A buyer gets the tenants who are there at the closing. A listing kept the roll of the day it was listed: a tenant that
// left before the sale came back with the deed and paid rent until its old lease ended, on space already being turned.
//
//   node test/sold-roll.mjs
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

let s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
for (let m = 0; m < 2; m++) s = E.advanceMonth(s, parcels, bbls, adjacency);
E.checkpoint(s);
const text = E.heldText(), read = () => JSON.parse(text, reviver);
let sold = 0, back = [], month = [];
for (const li of read().listings.filter((l) => l.roll?.length)) {
  const g = read(), street = g.econ.streetRolls?.[li.bbl];
  if (!street?.t.length) continue;
  g.cash = 5e8;
  const [gone] = street.t.splice(0, 1);
  const r = E.buyListing(g, parcels, li.bbl, "cash", 1, li.ask * 2);
  const h = r.err ? null : r.s.holdings[li.bbl];
  if (h) {
    sold++;
    if (h.tenants.some((t) => t.fid === gone.fid && t.startM === gone.startM) || h.tenants.length > street.t.length) back.push(li.bbl);
  }
  if (month.length < 3) {
    const n = E.advanceMonth(g, parcels, bbls, adjacency).listings.find((l) => l.bbl === li.bbl);
    month.push(!n || !n.roll.some((t) => t.fid === gone.fid && t.startM === gone.startM));
  }
  if (sold >= 8) break;
}
check(sold >= 3, `${sold} let buildings bought after a tenant left them`);
check(!back.length, `the tenant that left is not on the buyer's roll${back.length ? `: ${back.join(" ")}` : ""}`);
check(month.length > 0 && month.every(Boolean), "and is off the listing by the next month");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
