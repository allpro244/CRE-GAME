// Run with node test/godot-architecture.mjs. No engine or network required.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const src = fileURLToPath(new URL("../src", import.meta.url));
const code = buildSync({
  stdin: { contents: `export * from "@/godot/facades";
    export { FIT } from "@/godot/facades.gen";
    export { facadeRuns, lotsFrom } from "@/map/deskShapes";
    export { deskFacades } from "@/map/real/deskFacades";`, resolveDir: src },
  alias: { "@": src }, platform: "node", bundle: true, write: false, format: "esm",
});
const model = await import("data:text/javascript;base64," + Buffer.from(code.outputFiles[0].text).toString("base64"));
const { FIT, FACADE_STYLES, deskFacades, streetFacade, facadeRuns, lotsFrom, shapeAdvice } = model;

for (const f of FACADE_STYLES) {
  const [low, first, last, high, start, end] = FIT[f.key];
  assert(low <= first && first <= last && last <= high && start <= end, f.key);
  for (const {key} of f.variants) assert(deskFacades.has(key), key);
}
assert(!deskFacades.has("deck"));
for (const [use, product, family] of [["industrial", "bulk", "distribution"], ["industrial", "shallowbay", "flex"], ["retail", "neighborhood", "strip"]]) {
  assert.equal(streetFacade("A", use, 2026, 1, product), family);
}
for (let i = 0; i < 64; i++) {
  const lot = String(1000300000+i);
  for (const [use, n] of [["multifamily", 5], ["retail", 2], ["office", 40], ["industrial", 4]]) {
    const key = streetFacade(lot, use, 1978, n);
    const [low,,,high,,,uses] = FIT[key];
    assert(uses.includes(use) && n >= low && n <= high, key);
    assert.equal(streetFacade(lot, use, 1978, n), key);
  }
}
for (const [use, year, floors, expected] of [
  ["retail", 1940, 2, "streamline"], ["retail", 1900, 3, "queenanne"],
  ["multifamily", 1965, 10, "lincoln"], ["multifamily", 1965, 10, "breuer"],
]) {
  const choices = Array.from({length: 256}, (_, i) => streetFacade(String(1000300000+i), use, year, floors));
  assert(choices.includes(expected), expected);
}
const site = (w,d) => lotsFrom([0,0], { A: [[0,0],[w,0],[w,d],[0,d]].map(([x,y])=>[x/111320,y/111320]) }, {}, 1);
const run = (w,d) => facadeRuns(site(w,d), "A", 1, 3, "multifamily", 1900, {});
assert.equal(shapeAdvice("italianate",run(8,23)), undefined);
assert(shapeAdvice("italianate",run(30,23)));
assert(shapeAdvice("distribution",run(9,11)));
assert(shapeAdvice("prism",run(7,8)));
console.log("PASS facade painters, fit intervals, named products and frontage advice");
