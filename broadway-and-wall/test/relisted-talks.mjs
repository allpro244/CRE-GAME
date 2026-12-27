// A building listed again starts its talks afresh. A rival's talks on the old listing used to stay open after it ran
// out and the building was relisted: in the Great City one offer stood open thirteen months past its own deadline.
//
//   node test/relisted-talks.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

const on = (g, b) => Object.values(g.negs ?? {}).filter((n) => n.bbl === b && n.via === "listing" && n.buyer.k === "firm" && n.state === "open");
// the first of these games, from its eighth month, with two listings a rival is talking on
let s, old, live;
for (const seed of [777, 11, 12007, 550991]) {
  s = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  for (let m = 0; m < 24 && !live; m++) {
    s = E.advanceMonth(s, parcels, bbls, adjacency);
    if (m < 7) continue;
    E.checkpoint(s); s = JSON.parse(E.heldText(), reviver);
    [old, live] = s.listings.filter((l) => on(s, l.bbl).length);
  }
  if (live) { console.log(`      seed ${seed}, month ${s.month}`); break; }
}
assert.ok(old && live, "two listings with a rival at the table");
// the first ran out and was listed again this month; its buyers have no money left to go on or walk away with
old.listedM = s.month; old.expiresM = s.month + 12;
const talks = on(s, old.bbl).map((n) => n.id), kept = on(s, live.bbl).map((n) => n.id);
for (const id of talks) Object.assign(s.negs[id], { openedM: s.month - 6, t0: s.month - 6, T: s.month - 1 });
const buyers = new Set(talks.map((id) => s.negs[id].buyer.id));
for (const r of s.rivals) if (buyers.has(r.id)) Object.assign(r, { cash: 0, uncalled: 0 });
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("reviewTape");
assert.ok(!String(r).startsWith("error"), r);
const g = JSON.parse(E.heldText(), reviver);
const stale = talks.filter((id) => g.negs?.[id]?.state === "open" && g.negs[id].t0 < s.month);
check(!stale.length, `no talk from the listing that ran out is still open (${stale.length} of ${talks.length} are)`);
check(kept.some((id) => g.negs?.[id]), "talks on a listing that still runs go on");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
