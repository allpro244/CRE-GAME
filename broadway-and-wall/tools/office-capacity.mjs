// WHY OFFICE FIRMS CAN PAY LESS THAN THE OFFICE MARKET: rentCapacity (tenantBooks.ts)
// is r0 x (cpi/cpi0) x (prod/p0) / idx, so it falls when the effective rent index
// outruns prices times the trade's sales per worker. Year by year, per class:
// the real effective rent index against the opening, each trade's real sales a
// head against the opening, the capacity, and the class's vacancy.
//   CITY_SEEDS=1 SEED=0 YEARS=30 node tools/office-capacity.mjs
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const YEARS = +(process.env.YEARS ?? 30), seedIx = +(process.env.SEED ?? 0);
const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
let g = E.newGame(seed, parcels);
g = E.firstListings(g, parcels, bbls);
const SECT = { office: ["finance", "law", "tech", "media", "insurance", "design"], retail: ["apparel", "food", "medical"], industrial: ["logistics", "apparel", "food"] };
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : " -  ");
const line = () => {
  const e = g.econ, A = E.revAnchor(e), cpiR = (e.cpi ?? 1) / A.cpi;
  const parts = [];
  for (const k of ["office", "retail", "industrial"]) {
    const idx = e.effRentIdx?.[k] ?? e.rentIdx?.[k], r0 = A.eff?.[k] ?? A.rent[k];
    const realRent = idx / r0 / cpiR;
    const prods = SECT[k].map((sc) => { const b = e.firmBooks?.[sc]; const p0 = A.prod?.[sc]; return b && p0 ? (b.sales / Math.max(1e-6, b.emp)) / p0 : NaN; });
    const caps = SECT[k].map((sc) => E.rentCapacity(e, { sector: sc }, k));
    const ok = (a) => a.filter(Number.isFinite);
    const mean = (a) => ok(a).reduce((x, y) => x + y, 0) / Math.max(1, ok(a).length);
    parts.push(`${k.slice(0, 3)} rent/r0 real ${f2(realRent)} asking/eff ${f2((e.rentIdx?.[k] ?? NaN) / idx)} prod ${f2(mean(prods))} cap ${f2(mean(caps))} vac ${f2((e.cityVac?.[k] ?? NaN) * 100)}%`);
  }
  if (g.month % 60 === 0 && SECT.office.length) parts.push("\n      office trades prod/p0: " + SECT.office.map((sc) => { const b = g.econ.firmBooks?.[sc], p0 = E.revAnchor(g.econ).prod?.[sc]; return `${sc} ${f2(b && p0 ? (b.sales / b.emp) / p0 : NaN)} emp ${b ? Math.round(b.emp) : "-"}`; }).join(", "));
  console.log(`y${String(g.month / 12).padStart(2)} cpi ${f2(cpiR)} | ` + parts.join(" | "));
};
for (let m = 0; m <= YEARS * 12; m++) {
  if (m % 12 === 0) line();
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
}
