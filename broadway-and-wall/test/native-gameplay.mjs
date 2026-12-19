// Run with node test/native-gameplay.mjs. The interface must render safely before
// native answers arrive. A miss must never pick up another parcel's financials.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../src/", import.meta.url));
process.env.BW_NATIVE_READS = "1";
const result = buildSync({
  stdin: { contents: `
    export * from "@/iface/runtime";
    export { resolveRec, inPlace } from "@/iface/gen/value";
    export { nextCovenantTestMonth } from "@/shared/debt";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
});
const api = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
for (let m = 0; m < 1200; ++m) {
  const test = api.nextCovenantTestMonth(m);
  assert(test >= m && test <= m + 2 && [2, 5, 8, 11].includes(test % 12));
}
const town = { A: { bbl: "A" }, B: { bbl: "B" } };
const game = { month: 0 };
const lane = { town: async () => {}, held: () => game };
const fill = () => api.nativeReadsFill(game, town, null, async (op, name, args) => {
  const [bbl] = JSON.parse(args);
  const answer = name === "resolveRec" ? town[bbl] : { noi: bbl === "A" ? 18000 : 42000 };
  return "{}\u0001" + JSON.stringify(answer);
}, lane);
api.nativeReadsTown(town, null, () => 0);
for (const bbl of ["A", "B"]) {
  assert.equal(api.resolveRec(town, game, bbl), null);
  await fill();
  const rec = api.resolveRec(town, game, bbl);
  assert.equal(rec.bbl, bbl);
  assert.equal(api.inPlace(rec, game, bbl, 123000).noi, 0);
  await fill();
  assert.equal(api.inPlace(rec, game, bbl, 123000).noi, bbl === "A" ? 18000 : 42000);
}
const other = { ...town };
api.nativeReadsTown(other, null, () => 0);
assert.equal(api.resolveRec(other, { month: 0 }, "A"), null);
console.log("PASS 1,200 covenant dates, distinct listing records and NOI, town reset");
