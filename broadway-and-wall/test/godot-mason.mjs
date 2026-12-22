// A player's rooftop or whole design (src/godot/masonDesign.ts) rides in BuildingDesign.kit: what the Build desk writes
// is what Godot is told, it moves nothing that is priced, and a word this game does not know draws nothing.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export * from "@/godot/masonDesign"; export {deskItem} from "@/godot/dynItems"; export {fitFinishes, fitPlate} from "@/godot/designFit";', resolveDir: process.cwd() },
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  platform: "node", bundle: true, format: "esm", write: false, logLevel: "error",
});
const M = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const PRICED = ["form", "formRetained", "formSkin", "stack", "signature"];

// the desk names as many plans as the library draws
const rs = readFileSync(new URL("../mason/src/roofs.rs", import.meta.url), "utf8");
const drawn = Object.fromEntries([...(/PLANS: [^=]*= \[(.*)\];/.exec(rs)?.[1] ?? "").matchAll(/\("([a-z]+)", (\d+)\)/g)].map((m) => [m[1], +m[2]]));
assert.deepEqual(Object.fromEntries(M.ROOFS.map((r) => [r.key, r.plans.length])), drawn);

let n = 0;
for (const r of M.ROOFS) for (let look = 1; look <= r.plans.length; look++) {
  const was = { facade: "madison#1", roof: "terrace", crown: "spire", form: "cake", formRetained: 0.81, formSkin: 1.1, trim: 2 };
  const d = M.writeWhole(was, { key: "", shape: 1, ground: 1, finish: 1, roof: r.key + look });
  assert.deepEqual(M.masonItem(d), { key: "", roof: r.key + look });
  for (const k of PRICED) assert.deepEqual(d[k], was[k], `a rooftop leaves ${k} alone`);
  assert.equal(d.roof, undefined);
  assert.equal(d.crown, undefined);
  assert.equal(M.fitFinishes(d, "office", 20, false).kit, d.kit, "the desk's own fitting keeps it");
  assert.equal(M.withoutWhole(d).kit, undefined);
  assert.equal(M.withoutWhole(d).facade, "madison#1");
  n++;
}
for (const key of Object.keys(M.STAND_INS)) for (const shape of [1, 2, 3]) {
  const w = { key, shape, ground: 2, finish: 3, roof: shape === 1 ? "" : "garden4" };
  const d = M.writeWhole({ facade: "lincoln", form: "cake", formRetained: 0.8, formSkin: 1.1, signature: "helix" }, w);
  assert.deepEqual(M.readWhole(d), w);
  assert.equal(d.facade, M.STAND_INS[key]);
  for (const k of PRICED) assert.equal(d[k], undefined, "a whole design is priced as the plain block");
  assert.equal(M.fitFinishes(d, "office", 90, false), d);
  assert.equal(M.fitPlate(d, []), d);
  assert.deepEqual(M.withoutWhole(d), {});
  n++;
}
for (const kit of [undefined, "", "victorian", "mason1:", "mason1:-:1:1:1:", "mason1:-:1:1:1:helipad2", "mason1:castle:1:1:1:", "mason1:mainst:4:1:1:", "mason2:mainst:1:1:1:"])
  assert.equal(M.readWhole({ kit }), null, `${kit} is no design of this game`);
assert.equal(M.masonItem({ kit: "mason1:-:1:1:1:pool2", signature: "helix" }), undefined, "a landmark keeps its own top");
console.log(`godot-mason: ok, ${n} designs and rooftops written, read back and unpriced`);
