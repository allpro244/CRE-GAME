// A bank that takes a building its owner already had for sale sells it itself. The owner's listing used to stay up after
// the foreclosure: the buyer's money went to nobody, and the bank, already charged its loss, was never paid.
//
//   node test/foreclosed-owner-listing.mjs
import assert from "node:assert/strict";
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
E.checkpoint(s); s = JSON.parse(E.heldText(), reviver);
// two owners whose balloons came due unpaid long ago: one has the building up for sale already, one has not
const [a, b] = Object.values(s.streetLoans).filter((x) => x.balance > 0 && !s.listings.some((l) => l.bbl === x.bbl) && !s.holdings[x.bbl]).map((x) => x.bbl);
assert.ok(a && b, "two mortgaged buildings");
const bank = s.streetLoans[a].lender;
for (const k of [a, b]) { Object.assign(s.streetLoans[k], { balloonM: 0, arrearsMs: 60, status: "default" }); }
s.listings.push({ bbl: a, ask: 900000, listedM: s.month - 1, expiresM: s.month + 11 });
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("tickStreetLoans");
assert.ok(!String(r).startsWith("error"), r);
const g = JSON.parse(E.heldText(), reviver);
const of = (k) => g.listings.filter((l) => l.bbl === k);
check(!g.streetLoans[a] && !g.streetLoans[b] && !g.streetDeedHolder?.[a], "both are foreclosed on, and the owner's title is gone");
check(of(b).length === 1 && of(b)[0].receiverFor, "the one that was not for sale goes up for sale by its lender");
check(of(a).length === 1, "the one that was for sale is listed once");
check(of(a)[0]?.receiverFor === bank, `and by the bank that took it (${of(a)[0]?.receiverFor ?? "still its old owner"})`);
check(of(a)[0]?.reoBook > 0, "so its price goes to the bank against the loan");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
