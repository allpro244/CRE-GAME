// THE GODOT SELECTION MESSAGE (src/godot/selMessage.ts): the page tells Godot the selected lot,
// the whole assembled site and the lots touching it ({t:"sel", bbl, site, nbrs}; lot_marks.gd
// draws them gold and teal). Two adjacent lots are owned and assembled with the engine's own
// assembleLots; selecting either deed must send both as the site, and the neighbours must be the
// lots touching any deed, never a deed of the site, with no repeats. No selection sends nothing.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
import { harnessEngine } from "./rs-engine.mjs";
const E = await harnessEngine();
const { makeCity, PROCEDURAL, REFERENCE_SEED } = await import(join(HERE, "../src/citygen/index.mjs"));
process.env.BW_IFACE = "rs";
const SM = await (async () => {
  const out = buildSync({ stdin: {
    contents: 'export {selMessage} from "@/godot/selMessage"; export {install,ifaceState,ifaceTotals} from "@/iface/runtime";',
    resolveDir: HERE, loader:"ts"
  }, bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, loader: { ".css": "empty" }, logLevel: "error" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
})();

const city = makeCity(PROCEDURAL, REFERENCE_SEED, {});
E.normalizeParcels(city.parcels);
const { parcels, adjacency } = city;
const bbls = Object.keys(parcels);
let fails = 0;
const fail = (...a) => { fails++; console.error("FAIL", ...a); };

let pair = null;
for (const a of bbls) {
  if (parcels[a].class !== "land" || parcels[a].lotArea < 2000) continue;
  const b = (adjacency[a] ?? []).find((n) => parcels[n]?.class === "land" && parcels[n].lotArea >= 2000);
  if (b) { pair = [a, b]; break; }
}
if (!pair) { console.error("no adjacent vacant pair"); process.exit(1); }
let g = E.firstListings(E.newGame(7, parcels), parcels, bbls);
g = { ...g, cash: g.cash + 50e6 };
for (const bbl of pair) {
  const price = Math.round(E.landValue(parcels[bbl], g.econ) * 1.02);
  g = structuredClone(g);
  g.cash -= price;
  g.holdings[bbl] = { bbl, boughtM: 0, costBasis: price, condition: "standard", tenants: [], loan: null, assessed: price, condIdx: 0.55, svcIdx: 0.55, service: 0, stance: 0, plan: 1, cfHistory: [] };
}
E.loadTown(parcels, adjacency);
const r = E.assembleLots(g, parcels, adjacency, pair);
if (r.err) { console.error("assemble failed:", r.err); process.exit(1); }
g = r.s;

SM.install(E.rs,{parcels:()=>parcels,adjacency:()=>adjacency,cuts:()=>g.cutOrder?.length??0});
SM.ifaceState(g);
const none = SM.selMessage(g, adjacency, null);
if (none.bbl !== null || none.site.length || none.nbrs.length) fail("no selection should send an empty site", none);

const touching = new Set(pair.flatMap((d) => adjacency[d] ?? []).filter((n) => !pair.includes(n)));
for (const pick of pair) {
  const m = SM.selMessage(g, adjacency, pick);
  if (m.t !== "sel" || m.bbl !== pick) fail("bbl", pick, m);
  if (m.site.length !== 2 || !pair.every((d) => m.site.includes(d))) fail("site should be both deeds", pick, m.site);
  if (m.nbrs.some((n) => pair.includes(n))) fail("a deed of the site listed as a neighbour", m.nbrs);
  if (new Set(m.nbrs).size !== m.nbrs.length) fail("repeated neighbour", m.nbrs);
  if (m.nbrs.length !== touching.size || !m.nbrs.every((n) => touching.has(n))) fail("neighbours should be the lots touching either deed", m.nbrs, [...touching]);
}
// an ordinary lot: itself, and its own neighbours
const lone = bbls.find((b) => !pair.includes(b) && !(adjacency[b] ?? []).some((n) => pair.includes(n)) && (adjacency[b] ?? []).length);
const m1 = SM.selMessage(g, adjacency, lone);
if (m1.site.length !== 1 || m1.site[0] !== lone || m1.nbrs.length !== new Set(adjacency[lone]).size) fail("lone lot", lone, m1);

if (fails) process.exit(1);
console.log(`godot-sel: site ${pair.join("+")} sends both deeds and ${touching.size} neighbour(s); a lone lot sends itself; no selection sends nothing`);
