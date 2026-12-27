// A distressed deed under renovation was still advertised at its pre-work
// price and grade through the month of delivery (474 Vesey, market 4000).
import assert from "node:assert/strict";
import {qaEngine} from "./qa-engine.mjs";
import {loadCity} from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await qaEngine();
const {parcels, bbls, adjacency} = loadCity(0, E.normalizeParcels, 22); // Original deed and condition
E.loadTown(parcels, adjacency);
const s = E.firstListings(E.newGame(4000, parcels), parcels, bbls);
const bbl = "1000230012";
assert.equal(parcels[bbl].class, "industrial");
s.listings = s.listings.filter(l => l.bbl !== bbl);
s.listings.push({bbl, ask: 40000, listedM: -3, expiresM: 3, distress: true, roll: [],
  cond: "obsolete", condIdx: 0.327, reserve: 22000});
// (an empty building: a listing's roll is read off the street's each month)
if (s.econ.streetRolls?.[bbl]) s.econ.streetRolls[bbl].t = [];
s.deedWorks ??= {};
s.deedWorks[bbl] = {q: 0.8226, doneM: s.month, cost: 251519, holderId: "m6"};
E.touched(s);
E.checkpoint(s);
function reprice() {
  const result = E.rs.state_step_held("repriceTape");
  assert.ok(!result.startsWith("error"), result);
  return JSON.parse(E.heldText());
}
const after = reprice();
const li = after.listings.find(l => l.bbl === bbl);
assert.ok(li);
assert.equal(after.deedWorks?.[bbl], undefined);
assert.equal(after.deedCond[bbl].m, s.month);
assert.equal(li.condIdx, after.deedCond[bbl].q - 0.10);
assert.notEqual(li.cond, "obsolete");
assert.deepEqual(li.roll, []);
assert.equal(li.listedM, -3);
const value = E.qaRead("conveyed", bbl, true);
assert.ok(value * 0.70 > 40500, "fixture must demand a price correction");
// (an owner that must sell asks the best a buyer in town would bid, called again every month, and no more than the appraisal:
// #2053, listings.rs come_down. It used to ask 70% of the appraisal, which this went on expecting.)
const heard = E.qaRead("selling.forcedAsk", bbl, value);
assert.ok(heard > 0 && heard <= value, `the best bid, ${heard}, on ${value}`);
assert.equal(li.ask, Math.round(heard / 1000) * 1000);
assert.ok(li.ask >= li.reserve);
assert.deepEqual(reprice().listings.find(l => l.bbl === bbl), li);
console.log("PASS delivered listing repriced once", li.ask, li.cond, value);

// Both inputs can change residual land value sharply at month-end. Neither
// may be revised between listing refresh and the player seeing the quote.
const steps = JSON.parse(E.rs.month_table()).map(([name]) => name);
const tape = steps.indexOf("refreshListings");
assert.ok(tape > 0);
for (const input of ["strikeExpectedTenders", "reconcileSupplyQueue"]) {
  assert.ok(steps.lastIndexOf(input) > steps.indexOf("holdingsMonth") && steps.lastIndexOf(input) < tape, input);
}
