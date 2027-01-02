// A player's rooftop or whole design (src/godot/masonDesign.ts) rides in BuildingDesign.kit: what the Build desk writes
// is what Godot is told, it moves nothing that is priced, and a word this game does not know draws nothing.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export * from "@/godot/masonDesign"; export {deskItem, dynItems} from "@/godot/dynItems"; export {fitFinishes, fitPlate} from "@/godot/designFit"; export {FIT, RETIRED} from "@/godot/facades.gen";', resolveDir: process.cwd() },
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  platform: "node", bundle: true, format: "esm", write: false, logLevel: "error",
});
const M = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const { FIT } = M;
const PRICED = ["form", "formRetained", "formSkin", "stack", "signature"];

// the desk names as many plans as the library draws
const rs = readFileSync(new URL("../mason/src/roofs.rs", import.meta.url), "utf8");
const drawn = Object.fromEntries([...(/PLANS: [^=]*= \[(.*)\];/.exec(rs)?.[1] ?? "").matchAll(/\("([a-z]+)", (\d+)\)/g)].map((m) => [m[1], +m[2]]));
assert.deepEqual(Object.fromEntries(M.ROOFS.map((r) => [r.key, r.plans.length])), drawn);

let n = 0;
for (const r of M.ROOFS) for (let look = 1; look <= r.plans.length; look++) {
  const was = { facade: "madison#1", roof: "terrace", crown: "spire", form: "cake", formRetained: 0.81, formSkin: 1.1, trim: 2 };
  const d = M.writeWhole(was, { key: "", shape: 1, ground: 1, finish: 1, roof: r.key + look });
  assert.deepEqual(M.masonItem(d, 20), { key: "", roof: r.key + look });
  for (const k of PRICED) assert.deepEqual(d[k], was[k], `a rooftop leaves ${k} alone`);
  assert.equal(d.roof, undefined);
  assert.equal(d.crown, undefined);
  assert.equal(M.fitFinishes(d, "office", 20, false).kit, d.kit, "the desk's own fitting keeps it");
  assert.equal(M.withoutWhole(d).kit, undefined);
  assert.equal(M.withoutWhole(d).facade, "madison#1");
  n++;
}
// the desk's height limits are the ones the town's designs are drawn to
const gd = readFileSync(new URL("../prototypes/street-block/godot/mason.gd", import.meta.url), "utf8");
const table = (name) => Object.fromEntries([...(new RegExp(`const ${name} := \\{([\\s\\S]*?)\\n\\}`).exec(gd)?.[1] ?? "").matchAll(/"([a-z_]+)": \[([^\]]+)\]/g)].map((m) => [m[1], m[2].split(",").map(Number)]));
const fits = table("FITS"), towers = table("TOWERS"), shares = table("COMMON");
assert.deepEqual(M.WHOLES.map((w) => w.key).sort(), [...Object.keys(fits), ...Object.keys(towers)].sort(), "the desk has every design and signature tower of mason.gd");
const trades = Object.fromEntries([.../"([a-z_]+)": \[([^\]]+)\]/g[Symbol.matchAll](/const SHOPS := \{([\s\S]*?)\}/.exec(gd)?.[1] ?? "")].map((m) => [m[1], m[2].split(",").map(Number)]));
assert.ok(trades.steps, "mason.gd SHOPS is read");
for (const w of M.WHOLES) {
  const { key } = w, [least, from, to, most] = w.floors;
  const tower = w.kind === "landmark";
  assert.deepEqual(tower ? towers[key]?.slice(3, 5) : fits[key]?.slice(1, 3), [least, most], `${key}: the desk and mason.gd give the same least and most floors`);
  assert.ok(!trades[key] || (trades[key].includes(w.streets[1]) && !trades[key].includes(w.streets[0])), `${key}: the desk and mason.gd SHOPS agree which street levels trade`);
  assert.ok(least <= from && from <= to && to <= most, `${key}: its best heights lie inside its limits`);
  assert.ok(FIT[w.standIn], `${key}: an older wall stands in for it`);
  // as many finishes as its materials have, none like another, and a share of the town for each
  const made = readFileSync(new URL(`../mason/mats/${key}.txt`, import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("finish")).length;
  assert.ok(tower ? made >= 1 && made <= 4 : made >= 4 && made <= 6, `${key}: ${made} finishes`);
  for (const all of [w.finishes, w.paints]) assert.deepEqual([all.length, new Set(all).size], [made, made], `${key}: ${made} different finishes`);
  assert.equal(shares[key]?.length, made, `${key}: mason.gd COMMON has a share for each of its ${made} finishes`);
  if (tower) assert.deepEqual([w.shapes, w.grounds], [[], []], `${key}: its own shape and street level`);
  else for (const three of [w.shapes, w.grounds]) assert.equal(new Set(three).size, 3, `${key}: three different choices`);
  for (const shape of [1, 2, 3]) {
    const pick = { key, shape, ground: 2, finish: w.finishes.length, roof: shape === 1 ? "" : "garden4" };
    const d = M.writeWhole({ facade: "lincoln", form: "twintowers", formRetained: 0.8, formSkin: 1.1, signature: "helix" }, pick);
    assert.deepEqual(M.readWhole(d), pick);
    assert.equal(d.facade, w.standIn);
    for (const k of PRICED) assert.equal(d[k], undefined, "a form it is not drawn in goes, and its price with it");
    assert.equal(M.fitFinishes(d, w.uses[0], from, false), d);
    // made for other uses it goes, and its rooftop stays
    const other = ["office", "multifamily", "industrial", "retail", "hotel"].find((u) => !w.uses.includes(u));
    const left = other && M.readWhole(M.fitFinishes(d, other, from, false));
    if (other) assert.deepEqual([left?.key ?? "", left?.roof ?? ""], ["", pick.roof], `${key} as ${other}`);
    assert.equal(M.fitPlate(d, []), d);
    assert.deepEqual(M.withoutWhole(d), {});
    // Godot gets it at every height it goes to; past that its rooftop alone, and the street's choice for the walls
    for (const f of [least, most]) assert.equal(M.masonItem(d, f)?.key, key);
    for (const f of [least - 1, most + 1].filter((f) => f > 0)) {
      assert.deepEqual(M.masonItem(d, f), pick.roof ? { key: "", roof: pick.roof } : undefined);
      const it = M.deskItem({ bbl: "1", use: "office", floors: f, cov: 0.8, design: d }, new Map(), 1, 0);
      assert.equal(it.design?.facade, undefined, `${key} at ${f} floors leaves the street's choice`);
    }
    n++;
  }
  // the player's own steps, and the desk's forms made of them, stay under a design with their price; a tower has only its own
  const steps = [{ floors: from - 1, insetFt: 0 }, { floors: 1, insetFt: 12 }];
  for (const own of [{ form: "custom", stack: steps, formRetained: 0.8, formSkin: 1.1 }, { form: "cake", formRetained: 0.7, formSkin: 1.2 }]) {
    const pick = { key, shape: tower ? 1 : 2, ground: 1, finish: 1, roof: "" };
    const d = M.writeWhole({ facade: "lincoln", ...own }, pick);
    assert.deepEqual(M.readWhole(d), pick);
    for (const k of PRICED) assert.deepEqual(d[k], tower ? undefined : own[k], `${key} and ${own.form}: ${k}`);
    if (tower) continue;
    assert.equal(M.fitFinishes(d, w.uses[0], from, false), d);
    assert.equal(M.masonItem(d, from)?.key, key);
    const { form, stack, formRetained, formSkin } = M.writeWhole({ ...d, form: "twintowers" }, { ...pick, key: "", roof: "garden1" });
    assert.deepEqual([form, stack, formRetained, formSkin], ["twintowers", own.stack, own.formRetained, own.formSkin], "a rooftop leaves every form alone");
    assert.equal(M.masonItem({ ...d, form: "twintowers" }, from), undefined, "two towers keep the older walls");
    assert.equal(M.fitFinishes({ ...d, form: "twintowers" }, w.uses[0], from, false).kit, undefined);
  }
}
// Every combination on a glass card reaches the finished building unchanged after a save.
// Compare the two real bridge paths, including the footprint and the player's setbacks.
const lots = new Map([["A", [[0, 0], [38, 0], [35, 30], [0, 30]]]]);
let glassCases = 0;
for (const w of M.WHOLES.filter((x) => x.kind === "glass")) {
  const floors = w.floors[1], cls = w.uses.includes("office") ? "office" : "multifamily", cov = 0.65, year = 2026;
  for (const shape of [1, 2, 3]) for (const ground of [1, 2, 3]) for (let finish = 1; finish <= w.finishes.length; finish++) {
    const shops = ground === w.streets[1];
    const use = shape === 3 ? "mixed" : cls;
    const mix = { [cls]: shops ? 0.95 : 1, retail: shops ? 0.05 : 0 };
    if (use === "mixed") {
      mix[cls] -= 0.3;
      mix[cls === "office" ? "multifamily" : "office"] = 0.3;
    }
    const steps = finish === 2 ? { form: "custom", stack: [{ floors: floors - 1, insetFt: 0 }, { floors: 1, insetFt: 8 }] } : {};
    const choice = { key: w.key, shape, ground, finish, roof: "garden4" };
    const design = M.writeWhole(steps, choice);
    const { finish: condition, ...card } = M.deskItem({ bbl: "A", use, cls, mix, floors, cov, year, shops, design }, lots, 7, 0);
    assert.deepEqual(card.mason, choice);
    assert.ok(card.fp && (!steps.stack || card.tiers?.length === 2), design.kit);
    const built = { A: { class: cls, yearBuilt: year, floors, cov, design, mix } };
    const [delivered] = M.dynItems({ month: 0, citySeed: 7, holdings: {}, built: JSON.parse(JSON.stringify(built)) }, lots);
    assert.deepEqual(delivered, card, design.kit);
    glassCases++;
  }
}
// the town gives every design to some of its buildings, and a style or a design that is gone has one that takes its place
const usual = /const USUAL := \{([\s\S]*?)\n\}/.exec(gd)?.[1] ?? "";
const given = new Set([...usual.matchAll(/"([a-z]+)": \[/g)].map((m) => m[1]));
assert.deepEqual([...given].sort(), Object.keys(fits).sort(), "mason.gd USUAL hands out every design it has, and no other");
// the colours of a skyline: what mason.gd TINT calls each finish is what the desk paints it
const tint = table("TINT"), few = Object.fromEntries([...(/const FEW := \{([^}]*)\}/.exec(gd)?.[1] ?? "").matchAll(/"([a-z]+)": (\d+)/g)].map((m) => [m[1], +m[2]]));
const lab = (p) => {
  const [r, g, b] = [1, 3, 5].map((c) => parseInt(p.slice(c, c + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116));
  return { light: 116 * y - 16, deep: Math.hypot(500 * (x - y), 200 * (y - z)), hue: ((Math.atan2(200 * (y - z), 500 * (x - y)) * 180) / Math.PI + 360) % 360 };
};
const colour = (p) => {
  const { light, deep, hue } = lab(p);
  if (deep >= 7 && hue >= 110 && hue <= 300) return 4;                                                     // blue or green
  if (deep >= 9.5 && (hue < 100 || hue > 340)) return hue >= 68 && light >= 56 ? (deep < 17 || light >= 74 ? 0 : 1) : light >= 27 ? 2 : 0; // cream, buff, red or brown
  return light >= 38 && light < 72 ? 3 : 0;                                                                // grey
};
for (const w of M.WHOLES.filter((w) => w.kind !== "landmark")) {
  assert.deepEqual(tint[w.key], w.paints.map(colour), `${w.key}: mason.gd TINT says what colour each finish is (0 cream, white or black, 1 buff, 2 red or brown, 3 grey, 4 blue or green)`);
  if (w.floors[3] >= 12) assert.ok(new Set(tint[w.key]).size > 1, `${w.key}: a tall design comes in more than one colour`);
}
for (const key of Object.keys({ ...tint, ...few })) assert.ok(fits[key], `${key} of mason.gd TINT or FEW is a design`);
assert.ok(few.banded, "mason.gd FEW is read");
const heirs = Object.fromEntries([...(/const HEIRS := \{([\s\S]*?)\}/.exec(gd)?.[1] ?? "").matchAll(/"(\w+)": "(\w+)"/g)].map((m) => [m[1], m[2]]));
assert.deepEqual(Object.keys(heirs).sort(), Object.keys(M.RETIRED).sort(), "every retired style has a design named for it");
for (const [style, key] of Object.entries(heirs)) assert.ok(fits[key], `${style} goes to a design of the game`);
for (const gone of ["vaults", "fold", "sheds"]) {
  const was = M.readWhole({ facade: "strip", kit: `mason1:${gone}:2:1:3:garden4` });
  assert.ok(M.wholeOf(was?.key), `a building saved as ${gone} stands in a design of the game`);
  assert.deepEqual([was.shape, was.ground, was.finish, was.roof], [2, 1, 3, "garden4"]);
}
// a design that has no room says what it needs, in the player's words
for (const bar of [["from", 32], ["to", 64], ["to", 0], ["width", 18], ["large", 55], ["shape", 0]]) assert.match(M.barWhy(bar), /^[A-Z][^.\u2013\u2014]+$/);
for (const kit of [undefined, "", "victorian", "mason1:", "mason1:-:1:1:1:", "mason1:-:1:1:1:helipad2", "mason1:castle:1:1:1:", "mason1:mainst:4:1:1:", "mason2:mainst:1:1:1:"])
  assert.equal(M.readWhole({ kit }), null, `${kit} is no design of this game`);
assert.equal(M.masonItem({ kit: "mason1:-:1:1:1:pool2", signature: "helix" }, 40), undefined, "a landmark keeps its own top");
console.log(`godot-mason: ok, ${n} designs and rooftops written, read back and unpriced, ${glassCases} glass previews match delivery`);
