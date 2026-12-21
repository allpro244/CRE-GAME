// A building that did not open is not space the town has. A city job due this month is counted into the town's stock when
// the month opens; where its sponsor then stops or fails before the month is out, the job stands unfinished and its space
// comes back out of stock and onto the delivery list, stalled. (The player's own late jobs always did; a firm's stayed
// counted, and vanished from the list of what is being built.)
//
//   node test/city-job-slips.mjs
import assert from "node:assert/strict";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const step = (s, name) => {
  E.touched(s); E.checkpoint(s);
  const r = E.rs.state_step_held(name);
  assert.ok(!r.startsWith("error"), r);
  return JSON.parse(E.heldText());
};

/** A firm's job due this month, its space already counted by the month's opening; `then` is what happens to it. */
function month(then) {
  let s = E.newGame(777, parcels);
  s.month = 30;
  const r = s.rivals.find((x) => !x.failedM), held = new Set(s.rivals.flatMap((x) => x.bbls));
  const bbl = bbls.find((b) => parcels[b].class === "land" && !held.has(b) && !s.holdings[b] && !s.cityJobs?.some((j) => j.bbl === b));
  assert.ok(r && bbl, "a live firm and a bare lot");
  r.bbls.push(bbl);
  s.cityJobs = [{ bbl, use: "industrial", sf: 10_000, floors: 1, startM: 18, deliverM: 30, mix: { industrial: 1 }, cost: 1e6, spent: 1e6, equityLeft: 0, debt: 0, commitment: 6e5, ratePct: 8, lender: "Alden Savings & Trust", firmId: r.id }];
  s.econ.deliveryQueue = [{ id: `city:${bbl}:18`, bbl, source: "city", startM: 18, deliverM: 30, sfByUse: { industrial: 8500 }, status: "active", broke: true }];
  s = step(s, "settleSupplyDeliveries");
  assert.ok(!s.econ.deliveryQueue.some((p) => p.bbl === bbl), "the month's opening took the job off the list");
  const stock = s.econ.stock.industrial;
  then(s, bbl);
  s = step(s, "clawbackSlippedDeliveries");
  return { row: s.econ.deliveryQueue.find((p) => p.bbl === bbl), out: stock - s.econ.stock.industrial };
}

{
  const { row, out } = month((s) => { s.cityJobs[0].orphaned = true; });
  check(row?.status === "stalled", "a job whose sponsor stopped in the month it was due is back on the list, stalled");
  check(out > 0 && Math.abs(out - Object.values(row?.sfByUse ?? { x: 0 }).reduce((a, x) => a + x, 0)) < 1, `and its ${Math.round(out).toLocaleString("en-US")} sf is out of the town's stock`);
}
{
  const { row, out } = month((s) => { s.cityJobs[0].deliverM = 31; });
  check(row?.status === "active" && row.deliverM === 31 && out > 0, "a job that slipped a month is back on the list at its new date");
}
{
  const { row, out } = month((s) => { s.cityJobs = []; });
  check(!row && out === 0, "a job that opened stays counted");
}
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
