// THE GODOT SIGNS, SENT AS CHANGES (src/godot/lifeItems.ts signMessage): the page sends the whole list once,
// then only the buildings whose signs changed ({t:"signs-d"}: set, drop, and the order when it moved). This plays
// real months, applies every message the way shell.gd _signs_delta does, and checks that what Godot holds is
// exactly the page's whole list, item for item and in order; then that resetLife (a new city) sends it whole.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { buildSync } from "esbuild";
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();

const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { makeCity, PROCEDURAL, REFERENCE_SEED } = await import(join(HERE, "../src/citygen/index.mjs"));
const L = await (async () => {
  const out = buildSync({ entryPoints: [join(HERE, "../src/godot/lifeItems.ts")], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": join(HERE, "../src") }, logLevel: "error" });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
})();

const city = makeCity(PROCEDURAL, REFERENCE_SEED, {});
E.normalizeParcels(city.parcels);
const { parcels, adjacency } = city;
const bbls = Object.keys(parcels);
let fails = 0;
const fail = (...a) => { fails++; console.error("FAIL", ...a); };

// shell.gd: {t:"signs"} replaces the list; {t:"signs-d"} is _signs_delta
let held = [];
function apply(m) {
  if (m.t === "signs") { held = m.items; return; }
  const by = new Map(held.map((it) => [it.bbl, it]));
  for (const it of m.set) { if (!by.has(it.bbl)) held.push(it); by.set(it.bbl, it); }
  for (const b of m.drop) by.delete(b);
  held = m.order ? m.order.filter((b) => by.has(b)).map((b) => by.get(b)) : held.filter((it) => by.has(it.bbl)).map((it) => by.get(it.bbl));
}

const MONTHS = Number(process.env.MONTHS ?? 24);
let g = E.firstListings(E.newGame(777, parcels, 40_000_000), parcels, bbls);
let whole = 0, deltas = 0, quiet = 0, sentItems = 0, fullItems = 0;
for (let m = 0; m <= MONTHS; m++) {
  if (m > 0) { g = E.advanceMonth(g, parcels, bbls, adjacency); if (g.gameOver) g = { ...g, gameOver: null }; }
  const items = L.signItems(g);
  const msg = L.signMessage(items);
  if (!msg) quiet++;
  else {
    if (msg.t === "signs") whole++; else deltas++;
    sentItems += msg.t === "signs" ? msg.items.length : msg.set.length;
    apply(JSON.parse(JSON.stringify(msg)));
  }
  fullItems += items.length;
  if (!isDeepStrictEqual(held, JSON.parse(JSON.stringify(items)))) fail(`month ${m}: Godot holds ${held.length} items, the page has ${items.length}`);
}
if (whole !== 1) fail(`the whole list went ${whole} times (expected once)`);
if (deltas === 0) fail("no month sent a change: the test exercised nothing");

// a new city: Godot drops its signs, so the next message is the whole list
L.resetLife();
held = [];
const again = L.signMessage(L.signItems(g));
if (!again || again.t !== "signs") fail("after resetLife the signs were not sent whole");
else apply(again);
if (!isDeepStrictEqual(held, JSON.parse(JSON.stringify(L.signItems(g))))) fail("after resetLife Godot does not hold the page's list");

console.log(`godot-signs: ${MONTHS} months, whole list ${whole}x, changes ${deltas}x, nothing ${quiet}x; ${sentItems} items sent of ${fullItems} (${Math.round((100 * sentItems) / Math.max(1, fullItems))}%)`);
if (fails) { console.error(`godot-signs: ${fails} failure(s)`); process.exit(1); }
console.log("godot-signs: Godot holds exactly the page's signs every month");
