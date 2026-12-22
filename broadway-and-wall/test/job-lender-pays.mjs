// A month of building that the construction loan pays for whole does not stop because its sponsor is short of cash.
// Six of the eight stopped jobs in the news of 50-year games read "The remaining $0 call was more than the sponsor
// could fund": a firm with cash a few thousand below zero lost a job that asked it for nothing that month.
//
//   node test/job-lender-pays.mjs
import assert from "node:assert/strict";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

/** One month's funding of a live firm's job, its equity spent and its loan part drawn. */
function month({ cash, commitment }) {
  const s = E.newGame(777, parcels);
  s.month = 30;
  const r = s.rivals.find((x) => !x.failedM);
  const held = new Set(s.rivals.flatMap((x) => x.bbls));
  const bbl = bbls.find((b) => parcels[b].class === "land" && !held.has(b) && !s.holdings[b] && !s.cityJobs?.some((j) => j.bbl === b));
  assert.ok(r && bbl, "a live firm and a bare lot");
  r.bbls.push(bbl); r.cash = cash; r.debt = r.aum * 2;   // no room on its line
  s.cityJobs = [{ bbl, use: "multifamily", sf: 9000, floors: 3, startM: 20, deliverM: 40, cost: 3_000_000, spent: 1_200_000,
    equityLeft: 0, debt: 100_000, commitment, ratePct: 8, lender: "Alden Savings & Trust", firmId: r.id }];
  E.touched(s); E.checkpoint(s);
  const e = E.rs.state_step_held("fundJobs");
  assert.ok(!e.startsWith("error"), e);
  return JSON.parse(E.heldText()).cityJobs[0];
}

{
  const j = month({ cash: -20_000, commitment: 2_500_000 });
  check(!j.orphaned && j.spent > 1_200_000 && j.debt > 100_000, "the loan pays the month's work and the job goes on, its sponsor $20K overdrawn");
}
{
  const j = month({ cash: -20_000, commitment: 100_000 });
  check(j.orphaned || j.spent === 1_200_000, "with the loan fully drawn, a sponsor with no cash cannot go on");
}
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
