// THE FIRM'S OWN SCHEME, READ ONLY (step 7 PR 7.08).
//
//   pnpm engine && node test/dev-scheme.mjs
//
// plans.ts devScheme prices, for each use in a building firm's box that the
// zoning hosts, the residual's own best scheme for that use (value.ts
// ResidualScheme.all `scheme`) on the firm's numbers, takes the best, and
// assembles vacant neighbours while each adds surplus over its expected
// price. Checks it reads only (the lot's land read and the save are
// unchanged), stays in the box, and reports agreement with the market's
// winning use.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
for (let m = 0; m < 3; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const lots = Object.keys(parcels).sort().filter((b) => {
  const rec = E.resolveRec(parcels, g, b);
  return rec?.class === "land" && rec.lotArea > 0 && !g.holdings[b] && !E.ownerOf(g, b);
}).slice(0, 40);
const firms = E.livingRivals(g).filter((r) => E.mindOf(g, r).build !== "none");
ok(firms.length > 0, `${firms.length} building firms`);
const before = JSON.stringify({ merged: g.merged, plans: g.cityPlans, jobs: g.cityJobs?.length });
const psf0 = lots.map((b) => E.landRead(E.resolveRec(parcels, g, b), g.econ).psf);
let asked = 0, found = 0, agree = 0, outBox = 0, kids = 0, otherUse = 0;
const uses = {};
for (const r of firms) {
  const box = E.mindOf(g, r).box.classes;
  for (const b of lots) {
    const rec = E.resolveRec(parcels, g, b);
    const d = E.devScheme(g, r, rec, { parcels, adjacency });
    asked++;
    if (!d) continue;
    found++;
    uses[d.use] = (uses[d.use] ?? 0) + 1;
    if (box && !box.includes(d.use)) outBox++;
    if (d.use === d.winner) agree++; else otherUse++;
    if (d.kids.length) kids++;
    if (!(d.site > 0)) outBox++;
  }
}
console.log(`      ${asked} firm-lot asks: a scheme on ${found}; the market's winning use on ${agree}, another use of the firm's box on ${otherUse}; neighbours assembled on ${kids}; uses ${JSON.stringify(uses)}`);
ok(found > 0, "some firm has a scheme on some lot");
ok(outBox === 0, "every scheme is in the firm's box and worth something to it");
ok(JSON.stringify({ merged: g.merged, plans: g.cityPlans, jobs: g.cityJobs?.length }) === before, "reads only: no merge, plan or job written");
ok(lots.every((b, i) => Object.is(E.landRead(E.resolveRec(parcels, g, b), g.econ).psf, psf0[i])), "the lots' land reads are unchanged");
process.exit(fails ? 1 : 0);
