// BW-C01. Count the opening leases independently of the regional demand model.
// Plan 22 has a large unrepresented office and retail market on seed 289,
// while seed 42 has all inventory on the map apart from whole-foot rounding.
import assert from "node:assert/strict";
import { CITY_PLAN, makeCity } from "../src/citygen/index.mjs";
import { rentableArea } from "../src/citygen/stock.mjs";
import { harnessEngine } from "./rs-engine.mjs";

const E = await harnessEngine();
function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
}
function verifyMarket({month, econ: e}) {
  const h = e.history.at(-1);
  assert.equal(h.q, month);
  for (const k of ["office", "retail", "industrial", "multifamily"]) {
    const direct = 1 - e.occupied[k] / e.stock[k];
    assert.ok(direct >= 0 && direct <= 1);
    near(e.cityVac[k], direct, 1e-10, k + " direct");
    near(h.vac[k], direct, 0.000051, k + " vacancy history");
    near(h.avail[k], direct + (e.sublet?.[k] ?? 0) / e.stock[k], 0.000051, k + " availability history");
    near(h.occupied[k], e.occupied[k], 0.51, k + " occupied history");
    near(h.stock[k], e.stock[k], 0.51, k + " stock history");
  }
}
for (const planV of new Set([22, CITY_PLAN])) {
  for (const [seed, density] of [[289, "landing"], [42, "metropolis"]]) {
    const {parcels, adjacency} = makeCity("somewhere", seed, {planV, size:"hamlet", density, streets:"natural"});
    const keys = Object.keys(parcels);
    E.normalizeParcels(parcels);
    E.loadTown(parcels, adjacency);
    const before = E.newGame(12345, parcels, 2500000, undefined, {citySize:"hamlet", cityLots:keys.length});
    const opened = E.firstListings(before, parcels, keys);
    const e = opened.econ;
    assert.equal(Object.keys(opened.holdings).length, 0);
    assert.equal(e.history.length, 1);
    verifyMarket(opened);
    for (const k of ["office", "retail"]) {
      let mapped = 0, signed = 0;
      for (const [id, p] of Object.entries(parcels)) {
        const cap = rentableArea(p.bldgArea, p.floors) * (p.mix?.[k] ?? Number(p.class === k));
        mapped += cap;
        const tenants = e.streetRolls[id]?.t ?? [];
        const leased = tenants.reduce((a, t) => a + ((t.use ?? "office") === k ? t.sf : 0), 0);
        signed += Math.min(cap, leased);
      }
      const off = Math.max(0, e.stock[k] - mapped);
      if (planV === 22) assert.ok(seed === 289 ? off > 10000 : off < 1, k + " fixture coverage");
      const offLet = off * before.econ.occupied[k] / before.econ.stock[k];
      near(e.offMap[k].occ, offLet, 0.01, k + " off-map leases");
      near(e.occupied[k], Math.min(e.stock[k], signed + offLet), 0.01, k + " regional leases");
    }
    const next = E.advanceMonth(E.restoreCheckpoint(E.checkpoint(opened)), parcels, keys, adjacency);
    assert.equal(next.month, 1);
    assert.deepEqual(next.econ.history[0], e.history[0]);
    verifyMarket(next);
    console.log("PASS opening and month 1", planV, seed, density, e.cityVac.office, e.cityVac.retail);
  }
}
