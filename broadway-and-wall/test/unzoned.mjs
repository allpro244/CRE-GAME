// NO ZONING (owner, 2026-12-22: "I want height restrictions out of the game, and the only restrictions to be based off
// physics and cost"). Any use on any lot, no limit on floor area, and nobody to ask. What bounds a building is the edge of
// what has really been built (land/value.rs physical_max_floors) and, long before it, its cost.
//   pnpm zoning
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const USES = ["office", "retail", "multifamily", "industrial"];
let barred = 0, drawn = 0, lots = 0, held = 0, worst = "";
for (const b of bbls) {
  const r = parcels[b];
  if (!r || !(r.lotArea > 0)) continue;
  lots++;
  // the desk draws any use on any lot with room for the smallest building (a sample: one lot in twenty)
  if (lots % 20 === 0 && r.lotArea >= 5000) for (const u of USES) { drawn++; if (!E.planDevelopment(g, parcels, b, u, 1, 0.5)) barred++; }
  // the old limit was the plat's floor area to the lot: 0.8 of the lot covered must stand well past it on any
  // lot that is not a strip (24 times as tall as wide holds a lot 20 feet deep to 34 floors)
  const old = Math.max(r.farMaxComm, r.farMaxRes, 2);
  if (r.lotArea > 3000 && Math.min(r.lotFront, r.lotDepth) >= 40 && 0.8 * E.maxFloorsFor(r, 0.8, "office") <= old) { held++; worst = `${b}: ${E.maxFloorsFor(r, 0.8, "office")} floors, old limit ${old}`; }
}
ok("every use is permitted on every lot", drawn > 0 && barred === 0, `${drawn} plans drawn, ${barred} refused`);
ok("no lot is held to its old floor area", held === 0, held ? worst : `${lots} lots`);

// a big lot's best building is far below what could stand on it: cost is the limit
E.reading(g, () => {
  let best = 0, could = 0, n = 0;
  for (const b of bbls) { const r = E.resolveRec(parcels, g, b); if (!r || !(r.lotArea > 3000)) continue; n++; best = Math.max(best, E.maxBuildable(r).floors); could = Math.max(could, E.maxFloorsFor(r, 0.8, "office")); }
  ok("cost stops a building before physics does", best > 0 && best < could, `best ${best} floors, could stand ${could}, ${n} lots`);
});

for (let m = 0; m < 120; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}
const rezNews = (g.news ?? []).filter((n) => /upzoned|downzoned|rezoned|mapped for manufacturing/i.test(n.text)).length;
ok("ten years pass with no rezoning news", rezNews === 0, `${rezNews} items`);

console.log(fails ? `\n${fails} FAILED` : "\nall clear");
process.exit(fails ? 1 : 0);
