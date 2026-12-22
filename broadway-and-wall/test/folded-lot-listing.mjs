// A lot bought into a neighbour's site is not still for sale. A firm's assembly folds the neighbours it buys into its
// site and builds; a neighbour that was on the market when it sold stayed there, with its price, until the listing ran
// out: a lot with no land left in it (Great City, month 45: $5.6M asked for a lot under a tower's foundations), and the
// player could buy it.
//
//   node test/folded-lot-listing.mjs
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
const held = new Set(s.rivals.flatMap((r) => r.bbls));
const l = s.listings.find((x) => !x.sellerId && !x.receiverFor && !x.halfBuilt && x.expiresM > s.month + 2 && (adjacency[x.bbl] ?? []).some((b) => !held.has(b) && !s.holdings[b] && !s.listings.some((y) => y.bbl === b)));
assert.ok(l, "an owner's listing beside a lot that is not for sale");
const site = adjacency[l.bbl].find((b) => !held.has(b) && !s.holdings[b] && !s.listings.some((y) => y.bbl === b));
s.merged = { ...(s.merged ?? {}), [l.bbl]: site };
E.touched(s);
check(E.resolveRec(parcels, s, l.bbl).lotArea === 0, `the lot has no land of its own once it is part of ${site}`);
const buy = E.executePurchase({ ...s, cash: 2e7 }, parcels, l.bbl, l.ask, "cash", false, 1);
check(!!buy.err, `nobody can buy it: ${buy.err ?? `the player just paid $${Math.round(2e7 - buy.s.cash).toLocaleString("en-US")} for no land`}`);
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("repriceTape");
assert.ok(!String(r).startsWith("error"), r);
s = JSON.parse(E.heldText(), reviver);
check(!s.listings.some((x) => x.bbl === l.bbl), `and it is off the market (it asked $${l.ask.toLocaleString("en-US")})`);
check(s.listings.length > 0, "the rest of the market is still there");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
