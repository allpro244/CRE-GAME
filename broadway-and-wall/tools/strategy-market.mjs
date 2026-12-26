// THE MARKET THE STRATEGIES PLAYED IN, with nobody playing (FINDINGS_STRATEGIES.md): what the same buildings are worth
// and let for, year by year. The same 200 standing buildings are read each January at one condition (standard), so the
// line is the market's, not the wear's.   node tools/strategy-market.mjs <market seed> <map seed> [size] [years]
import { rsEngine } from "../test/rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const [econ, city, size = "town", years = 20] = process.argv.slice(2);
const E = await rsEngine(), c = makeCity("somewhere", +city, { size, density: "village", streets: "natural", parks: "medium" });
const P = c.parcels, B = Object.keys(P); E.normalizeParcels(P);
let g = E.firstListings(E.newGame(+econ, P, 2_500_000, undefined, { citySize: size, cityLots: B.length }), P, B); E.loadTown(P, c.adjacency);
const med = (a) => { a = [...a].sort((x, y) => x - y); return a[a.length >> 1]; };
const all = B.filter((b) => P[b].class !== "land" && P[b].bldgArea > 1500), step = Math.max(1, Math.floor(all.length / 200)), pick = all.filter((_, i) => i % step === 0);
const read = () => {
  const out = {};
  for (const b of pick) {
    const r = P[b], cls = r.class; if (!["office", "multifamily", "retail", "industrial"].includes(cls)) continue;
    (out[cls] ??= { v: [], rent: [], cap: [] });
    out[cls].v.push(E.assetValue(r, g.econ, "standard") / r.bldgArea); out[cls].rent.push(E.marketRentPsfYr(r, g.econ, "standard")); out[cls].cap.push(E.capRateFor(r, g.econ, "standard"));
  }
  return Object.fromEntries(Object.entries(out).map(([k, x]) => [k, [med(x.v), med(x.rent), med(x.cap)].map((y) => +y.toFixed(2))]));
};
const rows = [];
for (let y = 0; y <= +years; y++) {
  rows.push({ y, cpi: +(g.econ.cpi ?? 0).toFixed(3), cost: +(g.econ.costIndex ?? 0).toFixed(3), vac: Object.fromEntries(Object.entries(g.econ.cityVac ?? {}).map(([k, v]) => [k, +v.toFixed(3)])), ...read() });
  if (y < +years) for (let m = 0; m < 12; m++) g = E.advanceMonth(g, P, B, c.adjacency);
}
console.log(JSON.stringify({ econ, city, size, rows }));
process.exit(0);
