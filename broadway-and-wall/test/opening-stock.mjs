// node test/opening-stock.mjs — city plan 22 regression cases.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeCity, setManhattanPlat } from "../src/citygen/index.mjs";
import { settleCohorts, rentableArea, towerFloors } from "../src/citygen/stock.mjs";

const opts = { size: "hamlet", density: "metropolis", streets: "natural" };
const town = planV => makeCity("somewhere", 12007, { ...opts, planV });
const digest = parcels => createHash("sha256").update(JSON.stringify(parcels)).digest("hex");
// Hash of the entire opening tax roll recorded before the plan changed.
assert.equal(digest(town(21).parcels), "c9a0c2bf7985542a94e29e623fd1c51295ad06f2cb0c7f396219032c2b3d95b5");
const classic = makeCity("somewhere", 42, { size: "town", density: "village", planV: 21 });
assert.equal(digest(classic.parcels), "7fbb297f40fdf79f8e4d1e65388c0b087e1a89d1370929b33b5e6acf148311e7");
const a = town(22);
assert.equal(digest(a.parcels), digest(town(22).parcels));
const shed = a.parcels["1000370001"];
assert.equal(shed.address, "144 Tremont Ave");
assert.equal(shed.class, "industrial");
assert.equal(shed.floors, 1);
assert.ok(shed.corridorM < 220);
assert.equal(shed.yearBuilt, 1960);
assert.equal(Math.round(rentableArea(1282616, 38)), 1176873);

function check(city) {
  const totals = { office: 0, retail: 0, industrial: 0, multifamily: 0 };
  for (const p of Object.values(city.parcels)) {
    if (!p.bldgArea) continue;
    assert.ok(p.bldgArea <= p.lotArea * Math.max(p.farMaxComm, p.farMaxRes) + 1);
    assert.ok(p.floors > 0 && p.yearBuilt <= 2000);
    assert.ok(p.assessedTotal >= p.assessedLand);
    if (p.bldgClass === "K2") assert.ok(p.floors <= 2);
    if (p.bldgClass === "E9" || p.bldgClass === "G1") assert.ok(p.floors <= 4);
    const area = rentableArea(p.bldgArea, p.floors);
    const mix = p.mix ?? { [p.class]: 1 };
    if (mix.multifamily) assert.equal(p.unitsRes, Math.max(1, Math.round(area * mix.multifamily / 900)));
    for (const [k, share] of Object.entries(mix)) totals[k] += area * share;
  }
  const total = Object.values(totals).reduce((x,y) => x+y);
  for (const [k, sf] of Object.entries(totals)) {
    assert.equal(+(sf / total).toFixed(4), city.manifest.region.mix[k]);
  }
}
check(a);
check(makeCity("somewhere", 550991, { size: "town", density: "provincial", streets: "natural", planV: 22 }));

// Earlier employment can support later construction. Neither a peer in the
// same decade nor the proposed tower itself can create that support.
const lots = [1971, 1901, 1907].map(yearbuilt => ({
  c: [0, 0], pf: { properties: { yearbuilt, district: "port", bldgclass: "E9",
    lotarea: 10000, bldgarea: 8000, numfloors: 1, assessland: 45000, assesstot: 90000 } },
}));
const displacement = [];
settleCohorts(lots, [], lots.map(b => b.pf), (_, cost) => displacement.push(cost));
assert.equal(lots[1].access.jobs, 0);
assert.equal(lots[2].access.jobs, 0);
assert.ok(lots[0].access.industry > 0);
assert.deepEqual(displacement, [0, 0, 200000 / 30000]);
const bid = { numfloors: 50, bldgarea: 500000, bldgclass: "O4", lotarea: 15000, assessland: 450000 };
assert.ok(towerFloors(bid, 4) < 50);
assert.equal(towerFloors(bid, 4, 1000), 50);
if (process.argv.includes("--manhattan")) {
  const plat = JSON.parse(readFileSync(new URL("../src/citygen/data/manhattan-plat.json", import.meta.url)));
  setManhattanPlat(plat);
  const { parcels } = makeCity("manhattan", 42, { planV: 22, size: "59th", density: "metropolis" });
  const west = parcels["1006800001"];
  assert.ok(west.bldgArea <= west.lotArea * west.farMaxComm);
  for (const { l } of plat.blocks) for (const [, bbl, , use] of l) {
    const p = parcels[bbl];
    if (!p?.bldgArea) continue;
    if (use === "06" || use === "07") assert.equal(p.bldgClass, "E9");
    if (use === "10") assert.equal(p.bldgClass, "G1");
  }
}
console.log("Opening stock, historic employment, net inventory and legacy saves passed");
