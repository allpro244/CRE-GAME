// THE GODOT DYN ITEMS CARRY THE PLAYER'S DESIGN (src/godot/dynItems.ts): a delivered building the
// player designed goes to Godot with the facade, roof and crown they named, shops at grade, the
// opening bunting for three months, and the form solved with the Build desk's own measure
// (citygen/forms.mjs schemeFootprint + formTiers): the tiers must be the desk's, stand from the
// ground to the building's full height, and the custom stack's steps must step in. A building with
// no design and a rival's job go as before.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
import { harnessEngine } from "./rs-engine.mjs";
const E = await harnessEngine();
const F = await import(join(HERE, "../src/citygen/forms.mjs"));
const { makeCity, PROCEDURAL, REFERENCE_SEED } = await import(join(HERE, "../src/citygen/index.mjs"));
const DI = await (async () => {
  const out = buildSync({ entryPoints: [join(HERE, "../src/godot/dynItems.ts")], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, logLevel: "error" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
})();

const city = makeCity(PROCEDURAL, REFERENCE_SEED, {});
E.normalizeParcels(city.parcels);
const { parcels } = city;
const bbls = Object.keys(parcels);
let fails = 0;
const fail = (...a) => { fails++; console.error("FAIL", ...a); };

const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const [A, B, C] = bbls.filter((b) => parcels[b].lotArea > 8000).slice(0, 3);
const lots = new Map([[A, sq(0, 0, 40)], [B, sq(100, 0, 36)], [C, sq(200, 0, 30)]]);
let g = E.firstListings(E.newGame(7, parcels), parcels, bbls);
g = structuredClone(g);
const stack = [{ floors: 8, insetFt: 0 }, { floors: 6, insetFt: 8 }, { floors: 4, insetFt: 8 }];
g.built = { ...(g.built ?? {}),
  [A]: { class: "office", bldgArea: 200000, floors: 18, yearBuilt: 2026, cov: 0.8, mix: { office: 1, retail: 0, multifamily: 0 }, design: { facade: "blueglass", crown: "spire", form: "custom", stack, trim: 2 } },
  [B]: { class: "mixed", bldgArea: 90000, floors: 10, yearBuilt: 2026, cov: 0.85, mix: { office: 0, retail: 0.15, multifamily: 0.85 }, design: { facade: "brick#key", crown: "none" } },
  [C]: { class: "multifamily", bldgArea: 30000, floors: 5, yearBuilt: 2026 },
};
g.holdings[A] = { bbl: A, deliveredM: g.month - 1 };
g.holdings[B] = { bbl: B, deliveredM: g.month - 9 };

const items = DI.dynItems(g, lots);
const a = items.find((i) => i.bbl === A), b = items.find((i) => i.bbl === B), c = items.find((i) => i.bbl === C);
if (!a || !b || !c) { console.error("missing items"); process.exit(1); }
if (a.design?.facade !== "blueglass" || a.design?.crown !== "spire" || a.design?.trim !== 2 || Object.keys(a.design).length !== 3) fail("Expected exactly the chosen facade, crown and trim (DynDesign, #1646)", a.design);
if (!a.fresh) fail("delivered last month: bunting");
if (b.fresh) fail("delivered nine months ago: no bunting");
if (a.shops !== false || b.shops !== true) fail("shops follow the retail share", a.shops, b.shops);
const want = F.formTiers({ bbl: A, footprint: F.schemeFootprint(lots.get(A), 0.8), lotRing: lots.get(A), hM: 18 * 3.55, year: 2026, klass: "office", form: "custom", stack });
if (!a.tiers || a.tiers.length !== want.length) fail("A's tiers should be the desk's", a.tiers?.length, want?.length);
else {
  if (Math.abs(a.tiers[0].base) > 0.01 || Math.abs(a.tiers.at(-1).top - 18 * 3.55) > 0.05) fail("the tiers stand from the ground to the full height", a.tiers[0].base, a.tiers.at(-1).top);
  const area = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
  for (let k = 1; k < a.tiers.length; k++) if (!(area(a.tiers[k].ring) < area(a.tiers[k - 1].ring) - 1)) fail("each step of the stack steps in", k);
  if (!a.fp || a.fp.length < 3) fail("the footprint goes with the tiers");
}
if (b.tiers) fail("B names no form: no tiers", b.tiers);
if (c.design || c.tiers || c.fresh || "shops" in c) fail("a building with no design and no mix goes as before", c);
if (fails) process.exit(1);
console.log(`godot-dyn: the design goes with the delivered building (facade, crown, shops, bunting); a custom stack of ${a.tiers.length} tiers solved as the desk solves it; an undesigned building unchanged`);
