// A cheap lot that does not sell gets cheaper too. The monthly 1.5% cut is quoted to the thousand, and under $33,334 the
// rounding put the whole cut back: a lot asked $33,000 for ten years.
//
// An owner that need not sell cuts so. A lender asks what the best buyer would pay instead, every month (#2053;
// test/reo-reappraised.mjs).
//
//   node test/small-ask-cut.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

// (a town with lots cheaper than the asks: in the one of 20261216 the cheapest is worth $60,937 now, so $33,000 was withdrawn)
Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261217", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

const s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
s.month = 200;
const held = new Set(s.rivals.flatMap((r) => r.bbls));
const worth = (b) => { const r = E.resolveRec(parcels, s, b); return r?.class === "land" && r.lotArea > 0 ? E.assetValue(r, s.econ, E.initialCondition(r)) : 0; };
const lots = bbls.filter((b) => !held.has(b) && !s.holdings[b] && !s.merged?.[b] && worth(b) > 0).sort((a, b) => worth(a) - worth(b)).slice(0, 2);
// the smallest lots in town, one asked under the rounding and one over it, both above the 70% floor under every ask
const asks = [33000, 400000];
assert.ok(lots.length === 2 && lots.every((b, i) => worth(b) * 0.7 < asks[i] * 0.98), `lots worth less than the asks (${lots.map(worth).map(Math.round)})`);
s.listings = lots.map((b, i) => ({ bbl: b, ask: asks[i], listedM: 180, expiresM: 206, reason: "voluntary", reserve: 1000 }));
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("repriceTape");
assert.ok(!String(r).startsWith("error"), r);
const after = JSON.parse(E.heldText(), reviver).listings, [a, b] = lots.map((x) => after.find((l) => l.bbl === x).ask);
check(a < asks[0] && a > asks[0] * 0.98, `$33,000 comes down 1.5% ($${a.toLocaleString("en-US")})`);
check(b === 394000, `and $400,000 as before, to the thousand ($${b.toLocaleString("en-US")})`);
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
