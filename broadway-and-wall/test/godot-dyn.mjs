// THE GODOT DYN ITEMS CARRY THE PLAYER'S DESIGN (src/godot/dynItems.ts): a delivered building the
// player designed goes to Godot with the facade, roof and crown they named, shops at grade, the
// opening bunting for three months, and the form solved with the Build desk's own measure
// (citygen/forms.mjs formTiers): the tiers must be the desk's, stand from the
// ground to the building's full height, and the custom stack's steps must step in. A building with
// no design and a rival's job go as before. A converted building goes as it was before its conversion.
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
const [A, B, C, D, F1, J, R, G] = bbls.filter((b) => parcels[b].lotArea > 8000).slice(0, 8);
const lots = new Map([[A, sq(0, 0, 40)], [B, sq(100, 0, 36)], [C, sq(200, 0, 30)], [D, sq(300, 0, 30)], [F1, sq(400, 0, 30)], [G, sq(500, 0, 40)]]);
let g = E.firstListings(E.newGame(7, parcels), parcels, bbls);
g = structuredClone(g);
const stack = [{ floors: 8, insetFt: 0 }, { floors: 6, insetFt: 8 }, { floors: 4, insetFt: 8 }];
g.built = { ...(g.built ?? {}),
  [A]: { class: "office", bldgArea: 200000, floors: 18, yearBuilt: 2026, cov: 0.8, mix: { office: 1, retail: 0, multifamily: 0 }, design: { facade: "blueglass", crown: "spire", form: "custom", stack, trim: 2 } },
  [B]: { class: "mixed", bldgArea: 90000, floors: 10, yearBuilt: 2026, cov: 0.85, mix: { office: 0, retail: 0.15, multifamily: 0.85 }, design: { facade: "brick#key", crown: "none" } },
  [C]: { class: "multifamily", bldgArea: 30000, floors: 5, yearBuilt: 2026 },
  // a whole design (godot/masonDesign.ts), and one that does not go to its building's height
  [D]: { class: "retail", bldgArea: 12000, floors: 2, yearBuilt: 2026, cov: 0.8, design: { facade: "strip", kit: "mason1:mainst:2:1:3:pool2" } },
  // and one in the player's own steps, which Godot draws it in
  [G]: { class: "office", bldgArea: 200000, floors: 18, yearBuilt: 2026, cov: 0.8, design: { facade: "avenue", kit: "mason1:steelskin:1:1:2:", form: "custom", stack } },
  [F1]: { class: "office", bldgArea: 90000, floors: 12, yearBuilt: 2026, cov: 0.8, design: { facade: "strip", kit: "mason1:mainst:2:1:3:" } },
};
// a job of the player's and one of a rival's, each with homes over shops
const mix = { office: 0, multifamily: 0.8, retail: 0.2 }, job = { use: "mixed", mix, floors: 5, startM: g.month - 1, deliverM: g.month + 9 };
g.developments = { [J]: { ...job, bbl: J, coverage: 0.8, spec: 1 } };
g.cityJobs = [{ ...job, bbl: R, use: "multifamily", mix: { multifamily: 1 } }];
g.holdings[A] = { bbl: A, deliveredM: g.month - 1 };
g.holdings[B] = { bbl: B, deliveredM: g.month - 9 };

// A SITE IS DRAWN AS A SITE UNTIL IT OPENS (the owner's report, 2026-12-31: a building that looked complete on vacant land):
// a job in its last month, one stopped for years and taken up again, one still stopped, and one you took over half built
{
  const m = 200, at = (o, dev) => DI.dynItems({ ...g, month: m, built: {}, developments: dev ? { [J]: { ...job, bbl: J, coverage: 0.8, ...o } } : {}, cityJobs: dev ? [] : [{ ...job, bbl: J, ...o }] }, lots).find((i) => i.bbl === J).prog;
  if (!(at({ startM: m - 20, deliverM: m + 1 }) < 0.95)) fail("a job in its last month is drawn finished");
  // a conversion's building stands on the map all along, so no page may call its lot vacant land
  if (DI.jobSite({ cityJobs: [{ bbl: J, shell: null }] }, J) !== "Building being converted" || DI.jobSite({ cityJobs: [{ bbl: J }] }, J) !== "Building site" || DI.jobSite({}, J) !== null) fail("a lot with a job on it is not vacant land");
  const again = at({ startM: 100, idleM: 90, deliverM: m + 12, firmId: "x" });
  if (!(again > 0.4 && again < 0.6)) fail("a job idle for 90 months and restarted should be half built", again);
  const stopped = at({ startM: 0, deliverM: 24, orphaned: true, cost: 100, spent: 50 });
  if (!(Math.abs(stopped - 0.5) < 0.01)) fail("half its money is in it: half built, however long ago it stopped", stopped);
  const taken = at({ startM: m, deliverM: m + 10, builtM: 10 }, true);
  if (!(taken >= 0.5 && taken < 0.6)) fail("a half built job you take over is drawn half built", taken);
}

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
// every building stands on all of its lot at the widest its use may be built, on less in proportion where the player chose less
{
  const area = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
  const covers = area(a.fp) / area(lots.get(A));
  if (!(covers > 0.93 && covers <= 1)) fail("an office at 80% of its lot, the most there is, fills it", covers);
  const as = (more) => DI.dynItems({ ...g, holdings: {}, developments: {}, cityJobs: [], built: { [B]: { ...g.built[B], ...more } } }, lots)[0].fill;
  for (const [cls, cov, fill] of [["office", 0.8, undefined], ["office", 0.6, 0.75], ["multifamily", 0.7, undefined], ["multifamily", 0.6, 0.857], ["office", undefined, undefined]]) {
    const got = as({ class: cls, cov, mix: { [cls]: 1 }, product: undefined });
    if (got !== fill) fail(`${cls} at ${cov} stands on`, got, "not", fill);
  }
  if (as({ class: "retail", cov: 0.3, mix: { retail: 1 }, product: "strip" }) !== undefined) fail("a strip of shops keeps its car park");
}
if (c.design || c.tiers || c.fresh || "shops" in c) fail("a building with no design and no mix goes as before", c);
const own = items.find((i) => i.bbl === G);
if (own.mason?.key !== "steelskin") fail("a design stays on the player's own steps", own.mason);
if (JSON.stringify(own.tiers?.map((t) => t.inset)) !== "[0,2.44,4.88]") fail("each step says how far in it stands, for the design to stand in", own.tiers);
const w = items.find((i) => i.bbl === D), tall = items.find((i) => i.bbl === F1);
if (JSON.stringify(w?.mason) !== JSON.stringify({ key: "mainst", shape: 2, ground: 1, finish: 3, roof: "pool2" }) || w.design?.facade !== "strip" || !w.fp) fail("a whole design goes as it was chosen, with its footprint", w);
if (tall?.mason || tall?.design?.facade) fail("a design that does not go to this height leaves the street's choice", tall);
// a site goes up as the building it opens as (devmonth.rs dominant_of; deliveries.rs builds from the same mix)
const mine = items.find((i) => i.bbl === J), theirs = items.find((i) => i.bbl === R);
if (!mine?.cons || mine.cls !== "multifamily" || mine.shops !== true) fail("a mixed job goes as its main use, with its shops", mine);
if (!theirs?.cons || theirs.cls !== "multifamily" || theirs.shops !== false) fail("a rival's job goes as its main use, without shops", theirs);
// a conversion works inside a building that stands: during the works and after them Godot gets the item it had before, in
// a design that is not offered for homes too, and none for one of the town's own (shell: null), which it draws itself
const shop = { ...g.built[D], net: 9000, product: "strip", design: { facade: "flex", kit: "mason1:saw:1:2:3:" } }, land = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 };
const homes = { class: "multifamily", bldgArea: 9000, floors: 1, yearBuilt: 2040, cov: 0.5, mix: { multifamily: 1 } };
const works = { ...job, bbl: D, use: "multifamily", mix: { multifamily: 1 }, mode: "reuse", coverage: 0.5, spec: 1 };
const drawn = (more) => DI.dynItems({ ...g, holdings: {}, developments: {}, cityJobs: [], built: {}, ...more }, lots).filter((i) => i.bbl === D);
const stood = JSON.stringify(drawn({ built: { [D]: shop } }));
if (JSON.parse(stood)[0]?.mason?.key !== "saw") fail("the shops stand in their design before the conversion", stood);
for (const [when, own, none] of [
  ["during the player's works", { built: { [D]: shop }, developments: { [D]: { ...works, shell: shop } } }, { developments: { [D]: { ...works, shell: null } } }],
  ["during a firm's works", { built: { [D]: land }, cityJobs: [{ ...works, shell: shop }] }, { built: { [D]: land }, cityJobs: [{ ...works, shell: null }] }],
  ["after them", { built: { [D]: { ...homes, shell: shop } } }, { built: { [D]: { ...homes, shell: null } } }],
]) {
  if (JSON.stringify(drawn(own)) !== stood) fail(`a converted building is drawn as it was, ${when}`, drawn(own), stood);
  if (drawn(none).length) fail(`one of the town's own is left to Godot, ${when}`, drawn(none));
}
if (fails) process.exit(1);
console.log(`godot-dyn: the design goes with the delivered building (facade, crown, shops, bunting); a custom stack of ${a.tiers.length} tiers solved as the desk solves it; an undesigned building unchanged; a converted building stands as it was`);
