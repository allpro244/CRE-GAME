// LOAN-TO-VALUE AT WRITING AND LATER (PLAYTEST_ECONOMY.md, finding 3). Every
// YEAR_STEP years: senior street loans (s.cityLoans) written in the last
// twelve months, their balance over the value the desk lent against
// (`origValue`) and that value over the building's value today (assetValue);
// and the whole book's balance over origValue and over today's value, by age.
//   SEED=4242 YEARS=20 node tools/playtest/ltv-origin.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 4242), YEARS = Number(process.env.YEARS ?? 20), STEP = Number(process.env.YEAR_STEP ?? 5);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const f = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const q = (a) => `p10 ${f(pct(a, 0.1))} med ${f(pct(a, 0.5))} p90 ${f(pct(a, 0.9))} (n ${a.length})`;
function report() {
  const rows = Object.values(g.cityLoans ?? {});
  const now = (x) => { const r = E.resolveRec(parcels, g, x.bbl); return r && r.bldgArea > 0 ? E.assetValue(r, g.econ, "good") : NaN; };
  const fresh = rows.filter((x) => x.originM > g.month - 12);
  console.log(`month ${g.month} (seed ${SEED}): ${rows.length} street loans, ${fresh.length} written in the last 12m | rate ${f(g.econ.indexRate)} unemp ${f(g.econ.unemployment)}`);
  console.log(`  written last 12m: balance / origValue ${q(fresh.map((x) => x.balance / x.origValue))} | origValue / value today ${q(fresh.map((x) => x.origValue / now(x)))}`);
  console.log(`  whole book: balance / origValue ${q(rows.map((x) => x.balance / x.origValue))} | balance / value today ${q(rows.map((x) => x.balance / now(x)))} | loan age yrs ${q(rows.map((x) => (g.month - x.originM) / 12))}`);
  const firms = g.rivals ?? [];
  console.log(`  firms' debt / their own AUM mark: ${q(firms.map((r) => r.debt / Math.max(1, r.aum ?? 0)).filter((v) => v > 0))} | firms' targetLtv ${q(firms.map((r) => r.targetLtv))}`);
}
for (let m = 1; m <= YEARS * 12; m++) {
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  if (m % (STEP * 12) === 0 || m === 12) report();
}
