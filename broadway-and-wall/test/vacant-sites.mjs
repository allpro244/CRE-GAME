import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));
const bundle = buildSync({
  stdin: { contents: 'export * from "@/map/siteLens"; export { lensData } from "@/godot/lensItems";', resolveDir: src },
  bundle: true, platform: "node", format: "esm", alias: { "@": src }, write: false,
});
const { lensActive, toggleLens, lensData } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

for (const [first, second] of [["sites","demand"], ["demand","sites"]]) {
  const both = toggleLens(toggleLens("none", first), second);
  assert.equal(both, "demandSites");
  assert.ok(lensActive(both, first) && lensActive(both, second));
  assert.equal(toggleLens(both, first), second);
  assert.equal(toggleLens(second, second), "none");
  assert.equal(toggleLens(both, "vacancy"), "vacancy");
}
const lot = { class: "land", bldgArea: 0, demandScore: 20, block: "a" };
const office = { class: "office", bldgArea: 5000, demandScore: 80, block: "b" };
const parcels = { empty: lot, standing: office, cleared: office, delivered: lot, child: lot, job: lot, rival: lot };
const state = {
  built: { cleared: { bldgArea: 0 }, delivered: { bldgArea: 3000 } },
  merged: { child: "standing" }, developments: { job: { bbl: "job" } }, cityJobs: [{ bbl: "rival" }],
};
const solo = lensData(state, parcels, "sites");
assert.deepEqual(solo.ramp, ["#0ab69c", "#ffffff"]);
assert.equal(solo.alpha, 1);
assert.deepEqual(solo.vals, { empty: 0, standing: 1, cleared: 0, delivered: 1, child: 1, job: 1, rival: 1 });
const combined = lensData(state, parcels, "demandSites");
const demand = lensData(state, parcels, "demand");
assert.deepEqual(combined.sites, solo.vals);
assert.deepEqual(combined.siteRamp, solo.ramp);
assert.equal(demand.siteRamp, undefined);
assert.deepEqual(combined.vals, demand.vals);
assert.deepEqual(combined.ramp, demand.ramp);
assert.equal(demand.sites, undefined);
assert.equal(lensData(state, parcels, "none"), null);
console.log("PASS vacant sites, merged lots, site changes and independent demand toggles");
