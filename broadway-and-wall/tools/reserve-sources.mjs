// WHERE EACH LIVE LISTING'S RESERVE COMES FROM (step 5 P1: "finish PR4's
// stamps").
//
// Every listing creator stamps `li.reserve` with its seller's own floor, and
// propmarket.ts listingReserve has no fallback left (the tape's 92% of the
// ask, 88% on a lender's sale). This counts the live listings by the source
// of their reserve, read off the listing's own fields, with the median
// reserve over ask for each, at a few months on a few seeds. The gate for
// step 5 PR12b is the first row: listings with no reserve stamped must be 0,
// and the tool exits 1 when any is found.
//
//   pnpm engine && node tools/reserve-sources.mjs
//   SEEDS=550991,12007 MONTHS=12,60,240        the defaults
//   ENGINE=/other/tree/test/.engine.mjs ...    the same on another build
//
// A measurement: it changes nothing in the game.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = process.env.ENGINE ?? join(HERE, "..", "test", ".engine.mjs");
if (!process.env.ENGINE) (await import(pathToFileURL(join(HERE, "..", "test", "fresh.mjs")).href)).assertFreshBundle();
const E = await import(pathToFileURL(ENGINE).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "..", "test", "city.mjs")).href);

const SEEDS = (process.env.SEEDS ?? "550991,12007").split(",").map(Number);
const MONTHS = (process.env.MONTHS ?? "12,60,240").split(",").map(Number).sort((a, b) => a - b);

/** The reserve's source, from the listing's own fields (the creators that write each, in the comment). */
function sourceOf(li, rec) {
  if (li.reserve === undefined) return "NONE STAMPED (old fallback)";
  const land = !rec || rec.class === "land" || !(rec.bldgArea > 0);
  if (li.holder) return "holder floor (holderFloor)";                                   // sim.ts listHolderExit, the annual review
  if (li.halfBuilt) return "receiver: the dirt (half-built)";                           // rivals.ts orphanToTape
  if (li.receiverFor || li.reason === "receiver") return li.reserve > 0 ? "lender: recovery on its claim" : "lender: takes the best bid";   // REO, receivers, workouts
  if (li.quietFrom) return "firm, quiet: its tape route's bid";                         // rivals.ts quiet distress
  if (li.sellerId) return li.reserve > 0 ? "firm terms (sellerTerms)" : "firm under duress: 0";
  if (li.reserve === 0) {
    if (li.reason === "estate" || li.reason === "voluntary") return "holder exit, no floor read: 0";   // sim.ts listHolderExit
    if (land) return "lot under duress: 0";                                             // sim.ts landSales
    return "duress, no seller named: 0";                                                // a default with no loan, creditors, a broken-up REO book
  }
  if (land && !li.distress) return "lot owner's belief";                                // sim.ts landSales
  if (li.distress) return "owner in default: the court's floor";                        // sim.ts distressList, streetLoans.ts
  return "other stamped";
}

const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let unstamped = 0;
const all = {};
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let m = 0;
  const t0 = Date.now();
  for (const until of MONTHS) {
    for (; m < until; m++) {
      if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 6e6) };
      g = E.advanceMonth(g, parcels, bbls, adjacency);
    }
    const rows = {};
    for (const li of g.listings ?? []) {
      const src = sourceOf(li, E.resolveRec(parcels, g, li.bbl));
      const r = (rows[src] ??= { n: 0, ratio: [] });
      r.n++;
      if (li.reserve !== undefined && li.ask > 0) r.ratio.push(li.reserve / li.ask);
      const a = (all[src] ??= { n: 0, ratio: [] });
      a.n++;
      if (li.reserve !== undefined && li.ask > 0) a.ratio.push(li.reserve / li.ask);
      if (li.reserve === undefined) unstamped++;
    }
    console.log(`\nseed ${seed}, month ${until} (${((Date.now() - t0) / 1000).toFixed(0)}s): ${(g.listings ?? []).length} live listings`);
    console.log(`  ${"reserve source".padEnd(40)} ${"n".padStart(5)} ${"reserve/ask".padStart(12)}`);
    for (const [k, r] of Object.entries(rows).sort((a, b) => b[1].n - a[1].n)) {
      console.log(`  ${k.padEnd(40)} ${String(r.n).padStart(5)} ${(r.ratio.length ? med(r.ratio).toFixed(2) : "-").padStart(12)}`);
    }
  }
}
console.log(`\nall seeds and months:`);
for (const [k, r] of Object.entries(all).sort((a, b) => b[1].n - a[1].n)) {
  console.log(`  ${k.padEnd(40)} ${String(r.n).padStart(5)} ${(r.ratio.length ? med(r.ratio).toFixed(2) : "-").padStart(12)}`);
}
console.log(`\nlistings with no reserve stamped: ${unstamped}${unstamped ? "  FAIL: the old fallback would price them" : "  (the gate for PR12b: 0)"}`);
process.exit(unstamped ? 1 : 0);
