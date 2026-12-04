// TRADE-AREA CENTRES ARE FIRMS' PLANS (step 7 PR 7.20).
//
//   pnpm engine && node test/trade-area-firm.mjs [seed]
//
// On the region map at the opening, asks for a grocery-anchored centre (and
// failing that the grocer's own store) on farm tracts rezoned for one, until
// one starts (at the opening most do not pencil for any firm: reported). A start must be a named firm's: a living firm with retail in
// its box and a free development-team slot, holding the deed. Nothing is
// started anonymously, and a lot nobody takes is left as it was.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { makeCity, REGION } = await import(pathToFileURL(join(HERE, "..", "src", "citygen", "index.mjs")).href);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const seed = Number(process.argv[2] ?? 1);
const city = makeCity(REGION, seed);
const parcels = city.parcels, bbls = Object.keys(parcels);
E.normalizeParcels(parcels);
const g = E.firstListings(E.newGame(seed, parcels, undefined, undefined, { citySize: "region", cityLots: bbls.length }), parcels, bbls);
// the sites the trade area picks (towngrowth.ts): farm tracts the board rezones for a centre, as tickCommerce does
const lots = bbls.filter((b) => { const p = parcels[b]; return !!p.ag && !!p.tract && p.lotArea >= 200_000 && p.lotArea <= 1_500_000 && !E.ownerOf(g, b); }).slice(0, 8);
for (const b of lots) g.rezoned = { ...(g.rezoned ?? {}), [b]: { zone: "C-N", far: +Math.min(0.25, 60_000 / parcels[b].lotArea).toFixed(3), lotSf: 0, m: 0 } };
let tried = 0, started = null, anon = 0;
for (const b of lots) {
  tried++;
  const jobs0 = (g.cityJobs ?? []).length;
  const rec = parcels[b];
  let okStart = false;
  for (const [sf, product] of [[60_000, "neighborhood"], [45_000, "grocery"], [30_000, "grocery"]]) {
    const plate = Math.min(0.9, sf / Math.max(1, rec.lotArea));
    if (E.startTradeAreaBuilding(g, parcels, city.adjacency, b, "retail", 1, plate, product)) { okStart = true; break; }
  }
  const added = (g.cityJobs ?? []).slice(jobs0);
  anon += added.filter((j) => !j.firmId).length;
  if (okStart) { started = added.find((j) => j.bbl === b); break; }
  ok(added.length === 0, `${rec.address}: not taken, nothing left in the ground`);
}
console.log(`      ${tried} lot(s) asked; ${started ? `started at ${started.bbl}` : "none started"}`);
ok(anon === 0, "nothing was started anonymously");
if (started) {
  const f = g.rivals.find((r) => r.id === started.firmId);
  ok(!!f && f.failedM === undefined, `the centre is a living firm's (${f?.name})`);
  ok(f && (E.mindOf(g, f).box.classes ?? ["retail"]).includes("retail"), "the firm's box holds retail");
  ok(f && f.bbls.includes(started.bbl), "the firm holds the deed");
}
process.exit(fails ? 1 : 0);
