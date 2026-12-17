// A Great City x Metropolis state for the native bench (CPU_USE_REPORT.md): plays months in TypeScript, prints each
// month's time, and writes state.json, parcels.json and adjacency.json into $OUT/g<month> at each month asked.
//   mkdir -p out/g12 && OUT=out BW_SIZE=giant BW_DENSITY=metropolis node --max-old-space-size=8000 tools/native-bench/dump-giant.mjs 12
import { writeFileSync } from "node:fs";
const R = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");
const E = await import(R + "/test/.engine.mjs");
const { loadCity, appWhere } = await import(R + "/test/city.mjs");
const { replacer } = await import(R + "/test/rs-action/common.mjs");
const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
console.log("lots", bbls.length, "size", city.size);
const stops = process.argv.slice(2).map(Number);
let g = E.firstListings(E.newGame(777, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
const last = Math.max(...stops);
for (let m = 1; m <= last; m++) {
  const t = performance.now(); g = E.advanceMonth(g, parcels, bbls, adjacency);
  const ms = performance.now() - t; if (g.gameOver) g = { ...g, gameOver: null };
  console.log("month", m, Math.round(ms), "ms", "firms", (g.rivals ?? []).length, "listings", g.listings.length);
  if (stops.includes(m)) {
    const d = `${process.env.OUT}/g${m}`;
    writeFileSync(`${d}/state.json`, JSON.stringify(g, replacer)); writeFileSync(`${d}/parcels.json`, JSON.stringify(parcels)); writeFileSync(`${d}/adjacency.json`, JSON.stringify(adjacency ?? null));
    console.log("dumped", d);
  }
}
