// A firm that fails leaves no bill behind that a save would lose. The commission on its last lease stayed noted against
// it for good, and a save does not keep those notes: in the Great City, four years after a 72-building firm went under, the reopened
// game no longer matched the one that was saved.
//
//   node test/failed-firm-bills.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

const s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
s.month = 20;
const [dead, live] = s.rivals.filter((r) => r.bbls.length);
assert.ok(dead && live, "two firms");
Object.assign(dead, { failedM: 19, endReason: "failed" });
s.rivalOpex = { [dead.id]: { capex: 0, leasing: 789475 }, [live.id]: { capex: 0, leasing: 5000 } };
E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("deadFirms");
assert.ok(!String(r).startsWith("error"), r);
const g = JSON.parse(E.heldText(), reviver);
check(!g.rivalOpex?.[dead.id], "the failed firm's last commission is not carried on");
check(g.rivalOpex?.[live.id]?.leasing === 5000, "a firm still in business keeps its own for its month");
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
