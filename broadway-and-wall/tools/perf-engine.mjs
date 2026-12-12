// ENGINE MS PER MONTH OVER A LONG RUN, in node (no page, no map).
//
//   pnpm engine && node tools/perf-engine.mjs [--years 22] [--save dir]
//   BW_SIZE=giant node tools/perf-engine.mjs    the largest map, opened as the game opens it
//   WHERE=0 ...                                the old harness path (no map size passed; test/city.mjs appWhere)
//
// Prints the mean ms per month for each game year. With --save, writes the
// state at the start of year 2 and year 20 (v8 serialized) so a profile can be
// taken on each: node --cpu-prof tools/perf-engine.mjs --from dir/y20.bin --years 1
import { readFileSync, writeFileSync } from "node:fs";
import { serialize, deserialize } from "node:v8";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = join(dirname(fileURLToPath(import.meta.url)), "..", "test");
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity, appWhere } = await import(join(HERE, "city.mjs"));
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const YEARS = Number(flag("years", 22)), SAVE = flag("save", ""), FROM = flag("from", "");
// --helpers N: the month as the sim worker runs it — N helper threads pricing land
// (tools/month-helpers.mjs), the state handed over and ticked in place; the same months
const HELPERS = Number(flag("helpers", 0));
const helpers = HELPERS > 0 ? await (await import("./month-helpers.mjs")).monthHelpers(join(HERE, ".engine.mjs"), HELPERS) : null;
const c = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = c;
let g = FROM ? deserialize(readFileSync(FROM)) : E.firstListings(E.newGame(550991, parcels, undefined, undefined, appWhere(c)), parcels, bbls);
const m0 = g.month;
for (let y = 0; y < YEARS; y++) {
  const yr = Math.floor((g.month) / 12);
  if (SAVE && (g.month === 12 || g.month === 19 * 12)) writeFileSync(join(SAVE, `y${g.month / 12 + 1}.bin`), serialize(g));
  const t = performance.now();
  for (let m = 0; m < 12; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    g = helpers ? await E.advanceMonthWith(g, parcels, bbls, adjacency, helpers, true) : E.advanceMonth(g, parcels, bbls, adjacency);
  }
  const ms = (performance.now() - t) / 12;
  console.log(`year ${String(yr + 1).padStart(2)}  ${ms.toFixed(0).padStart(5)} ms/month  firms ${(g.rivals ?? []).filter((r) => r.failedM === undefined).length}/${(g.rivals ?? []).length}  built ${Object.keys(g.built ?? {}).length}`);
}
void m0;
helpers?.close();
