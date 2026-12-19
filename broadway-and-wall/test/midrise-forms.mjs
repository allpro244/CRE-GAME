// Exercise the automatic slab draw separately from the Build Desk shortlist.
import assert from "node:assert/strict";
import { massingStack, tierStands } from "../src/citygen/massing.mjs";
import { formTiers } from "../src/citygen/forms.mjs";

const ring = [[0,0],[48,0],[48,26],[0,26]];
const options = { ring, hM: 31.7, year: 1985, klass: "multifamily" };
const draw = (start, share = 0.1) => k => k === 19 ? 0.99 : k === 231 ? share : k === 232 ? start : 0.25;
const profiles = new Set();
for (let i = 0; i < 10; i++) {
  const args = { ...options, u: draw(i / 10) };
  const result = massingStack(args);
  assert.deepEqual(massingStack(args), result);
  profiles.add(result.name);
  assert.equal(Math.max(...result.tiers.map(t => t.top)), options.hM);
  for (const t of result.tiers) {
    assert(tierStands(t, options.klass));
    assert(t.base >= 0 && t.top > t.base);
    for (const [x, y] of t.ring) assert(x >= -1e-6 && x <= 48.000001 && y >= -1e-6 && y <= 26.000001);
  }
}
assert(profiles.size >= 4);
for (const change of [{ klass:"industrial" }, { hM:20 }, { hM:70 }, { u:draw(0,0.9) },
  { ring:[[0,0],[32,0],[32,10],[0,10]] }]) {
  assert.equal(massingStack({ ...options, u:draw(0), ...change }), null);
}
const desk = { ...options, footprint:ring, lotRing:ring, bbl:"test" };
assert.equal(formTiers({ ...desk, form:"custom", stack:[{ floors:9, insetFt:0 }] }).length, 1);
assert.equal(massingStack({ ...options, families:["step"], u:draw(0.95) }).name,"high setback");
console.log("PASS generated mid-rises, height and footprint, plain slabs and explicit designs", [...profiles]);
