// THE GODOT OWNED MARK (src/godot/ownedMessage.ts): {t:"owned", bbls, status} gilds every deed the
// player holds, the folded children of an assemblage with their parent, and says on the parapet
// what each deed is doing: a sale instruction (listed, not an unsolicited approach), a covenant
// sweep on senior or mezz paper (1), a workout with the lender (2), a child taking its parent's.
// With the map bar's Mine off nothing is sent. The site is joined by the engine's assembleLots.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
import { harnessEngine } from "./rs-engine.mjs";
const E = await harnessEngine();
const { makeCity, PROCEDURAL, REFERENCE_SEED } = await import(join(HERE, "../src/citygen/index.mjs"));
const OM = await (async () => {
  const out = buildSync({ entryPoints: [join(HERE, "../src/godot/ownedMessage.ts")], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, logLevel: "error" });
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
const others = bbls.filter((b) => !pair.includes(b) && parcels[b].class !== "land").slice(0, 4);
let g = E.firstListings(E.newGame(7, parcels), parcels, bbls);
g = { ...g, cash: g.cash + 80e6 };
for (const bbl of [...pair, ...others]) {
  const price = Math.round(E.landValue(parcels[bbl], g.econ) * 1.02);
  g = structuredClone(g);
  g.cash -= price;
  g.holdings[bbl] = { bbl, boughtM: 0, costBasis: price, condition: "standard", tenants: [], loan: null, assessed: price, condIdx: 0.55, svcIdx: 0.55, service: 0, stance: 0, plan: 1, cfHistory: [] };
}
E.loadTown(parcels, adjacency);
const r = E.assembleLots(g, parcels, adjacency, pair);
if (r.err) { console.error("assemble failed:", r.err); process.exit(1); }
g = structuredClone(r.s);
const parent = Object.values(g.merged)[0], child = Object.keys(g.merged)[0];
const [listedB, unsolB, sweepB, workB] = others;
g.holdings[listedB].sale = { ask: 1e6, listedM: 0 };
g.holdings[unsolB].sale = { ask: 1e6, listedM: 0, unsolicited: true };
g.holdings[sweepB].loan = { sweep: true };
g.fund = { settled: false };
g.holdings[unsolB].fundShare = 0.6; g.holdings[parent].fundOwned = true;
g.workouts = { [workB]: { stage: "notice" } };
g.holdings[parent].sale = { ask: 2e6, listedM: 0 };

const off = OM.ownedMessage(g, false);
if (off.t !== "owned" || off.bbls.length || Object.keys(off.status).length) fail("Mine off should mark nothing", off);
const m = OM.ownedMessage(g, true);
const want = new Set([...Object.keys(g.holdings), child]);
if (m.bbls.length !== want.size || !m.bbls.every((b) => want.has(b))) fail("gilt deeds", m.bbls, [...want]);
if (!m.status[listedB]?.listed) fail("a sale instruction is a listing", m.status[listedB]);
if (m.status[unsolB]?.listed) fail("an unsolicited approach is not a listing", m.status[unsolB]);
if (m.status[sweepB]?.distress !== 1) fail("a sweep is distress 1", m.status[sweepB]);
if (m.status[workB]?.distress !== 2) fail("a workout is distress 2", m.status[workB]);
if (!m.status[child]?.listed) fail("the folded child takes its parent's state", m.status[child]);
if (m.status[unsolB]?.fund !== 0.6 || m.status[child]?.fund !== 1 || m.status[listedB]?.fund) fail("the fund's share is on its deeds alone", m.status);
if (fails) process.exit(1);
console.log(`godot-owned: ${m.bbls.length} deeds gilt (child ${child} with ${parent}); listed, sweep and workout on the parapet; Mine off marks nothing`);
