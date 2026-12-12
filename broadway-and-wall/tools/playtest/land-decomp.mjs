// WHAT MOVES THE MEDIAN LOT (PLAYTEST_ECONOMY.md, land). Every January, for
// every lot: landRead's pieces — the income approach (builder residual where
// ripe, else holder = option + interim use), the district's sales ratio and
// its weight, the opening seed and its weight — and the price. Prints the
// medians, so a swing in land.med can be put on the piece that swung.
//   SEED=550991 YEARS=10 node tools/playtest/land-decomp.mjs
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const SEED = Number(process.env.SEED ?? 550991), YEARS = Number(process.env.YEARS ?? 10);
const built = makeCity("somewhere", 1, {}); E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const f = (x) => (Number.isFinite(x) ? x.toFixed(2) : "—");
console.log(`seed ${SEED}: month | lots: med psf, med income, share income>0, med holder, med option, med interim, share ripe | med district sales ratio r (w) | seedW | winner shares (holder/builder/sales/texture) | cpi rate`);
for (let m = 0; m <= YEARS * 12; m++) {
  if (m % 12 === 0) {
    const rows = [];
    for (const b of bbls) {
      const r = E.resolveRec(parcels, g, b);
      if (!r?.lotArea) continue;
      const rd = E.landRead(r, g.econ);
      rows.push({ sw: rd.salesW, psf: E.landValue(r, g.econ) / r.lotArea, inc: rd.income, h: rd.holder, opt: rd.option?.psf ?? 0, int: rd.option?.interimPsf ?? NaN, ripe: rd.winner === "builder", win: rd.winner, vac: !(r.bldgArea > 0) });
    }
    const lc = Object.values(g.econ.landComps ?? {});
    const wins = {}; for (const x of rows) wins[x.win] = (wins[x.win] ?? 0) + 1 / rows.length;
    console.log(`${String(m).padStart(4)} | ${f(med(rows.map((x) => x.psf)))} ${f(med(rows.map((x) => x.inc)))} ${f(rows.filter((x) => x.inc > 0).length / rows.length)} ${f(med(rows.map((x) => x.h)))} ${f(med(rows.map((x) => x.opt)))} ${f(med(rows.map((x) => x.int)))} ${f(rows.filter((x) => x.ripe).length / rows.length)} | r ${f(med(lc.map((x) => x.r)))} (w ${f(med(lc.map((x) => x.w)))}, n dist ${lc.length}, r range ${f(Math.min(...lc.map((x) => x.r)))}-${f(Math.max(...lc.map((x) => x.r)))}) | lots with sales evidence ${f(rows.filter((x) => x.sw > 0).length / rows.length)} | seedW ${f(g.econ.landSeedW)} | ${Object.entries(wins).map(([k, v]) => `${k} ${f(v)}`).join(" ")} | ${f(g.econ.cpi)} ${f(g.econ.indexRate)} capMF ${f(g.econ.capRate.multifamily)} capOff ${f(g.econ.capRate.office)}`);
  }
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
}
