// A town played for some months, as files for tools/frame-cost.gd and tools/check-fast-months.gd: payload.json (the city) and months.json (what the page sends
// Godot each month: dynItems.ts, lifeItems.ts). The benchmark's Great City, from broadway-and-wall/:
//   BW_SEED=20261216 BW_SIZE=giant BW_DENSITY=metropolis node --max-old-space-size=9000 prototypes/street-block/tools/town-months.mjs OUT_DIR 14
// Needs wasm-bindgen 0.2.100; the first run builds the engine (test/rs-engine.mjs).
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { rsEngine } from "../../../test/rs-engine.mjs";
import { loadCity, appWhere } from "../../../test/city.mjs";
import { makeCity, PROCEDURAL } from "../../../src/citygen/index.mjs";
const [dir = "town", months = "14"] = process.argv.slice(2);
const out = resolve(dir);
mkdirSync(out, { recursive: true });
const APP = new URL("../../..", import.meta.url).pathname;
await build({ stdin: { contents: `export { dynItems } from "@/godot/dynItems"; export { signItems, vacancyItems, marketItem, signMessage } from "@/godot/lifeItems"; export { cityPayload } from "@/godot/cityPayload";`, resolveDir: APP, loader: "ts" },
  bundle: true, platform: "node", format: "esm", outfile: out + "/page.mjs", logLevel: "warning", alias: { "@": APP + "src" }, loader: {".json":"json"},
  plugins: [{ name: "iface", setup(b) { b.onLoad({ filter: /src\/iface\/gen\/.*\.ts$/ }, (a) => {
    const t = readFileSync(a.path, "utf8"); const names = [...t.matchAll(/^export const (\w+)[^=]*=\s*via/gm)].map((m) => m[1]);
    return { contents: names.map((n) => `export const ${n} = (...a) => globalThis.__E.${n}(...a);`).join("\n"), loader: "js" }; }); } }] });
const G = await import(out + "/page.mjs");
const E = await rsEngine(); globalThis.__E = E;
const city = loadCity(0, E.normalizeParcels);
const { parcels: P, bbls: B, adjacency: A } = city;
const raw = makeCity(PROCEDURAL, city.seed, { size: process.env.BW_SIZE, density: process.env.BW_DENSITY, streets: "natural" });
const pay = G.cityPayload(raw); writeFileSync(out + "/payload.json", JSON.stringify(pay));
const lots = new Map(pay.parcels.map((p) => [p.bbl, p.ring]));
console.log(pay.source?.name, pay.parcels.length, "lots", pay.buildings.length, "volumes");
let g = E.firstListings(E.newGame(777, P, 20_000_000, { inherit: 4 }, appWhere(city)), P, B);
g = { ...g, cityIsland: city.city, citySeed: city.seed, citySize: city.size, cityStreets: "natural", cityLots: B.length };
E.loadTown(P, A);
const rows = [];
for (let m = 0; ; m++) {
  const signs = G.signItems(g), dyn = G.dynItems(g, lots);
  rows.push({ month: g.month, dyn, signs: G.signMessage(signs), market: G.marketItem(g), vacancy: G.vacancyItems(g, signs) });
  console.log("month", g.month, dyn.length, "dyn", dyn.filter((d) => d.cons).length, "sites", signs.length, "signs");
  if (m >= Number(months)) break;
  g = E.advanceMonth(g, P, B, A);
}
writeFileSync(out + "/months.json", JSON.stringify(rows));
