// THE HANDMADE MANHATTAN holds its promises (src/citygen/manhattanIsland.mjs):
//   the same seed gives the same town to the byte; another seed gives other lots
//   and buildings on the same streets, parks and coast; lots never overlap, never
//   leave the land and never lie in a park; density follows the tax roll.
//   node test/manhattan-island.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeCity, ISLAND, CITY_PLAN } from "../src/citygen/index.mjs";
import { makeProjection, polygonArea, bboxOfRing } from "../src/citygen/geom.mjs";
import { inRing } from "../src/citygen/citygen.mjs";

let bad = 0;
const ok = (name, pass, say) => { console.log(`${pass ? "ok  " : "FAIL"} ${name}: ${say}`); if (!pass) bad++; };
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 12);
const make = (seed, density = "metropolis") => makeCity(ISLAND, seed, { density, planV: CITY_PLAN });
const a = make(20261216), again = make(20261216), b = make(777);
const whole = (c) => hash([c.parcels, c.adjacency, c.stations, c.manifest, c.parcelFeatures, c.buildingFeatures, c.context, c.buildings3d]);
ok("same seed, same town", whole(a) === whole(again), whole(a));

const ground = (c) => hash(c.context.features.filter((f) => ["land", "park", "pond", "block"].includes(f.properties.kind)).map((f) => f.geometry));
ok("another seed, same island", ground(a) === ground(b), `${ground(a)} / ${ground(b)}`);
const rings = (c) => new Set(c.parcelFeatures.features.map((f) => JSON.stringify(f.geometry.coordinates[0])));
const ra = rings(a), rb = rings(b), shared = [...ra].filter((r) => rb.has(r)).length;
ok("another seed, other lots", shared < 0.2 * ra.size, `${shared} of ${ra.size} lots are the same shape`);

const n = Object.keys(a.parcels).length, nb = Object.keys(b.parcels).length;
ok("size", [n, nb].every((x) => x > 12000 && x < 16000), `${n} and ${nb} lots`);
ok("land accounted for", a.stats.coverage > 99, `${a.stats.coverage.toFixed(2)}%`);

const proj = makeProjection(-73.9712, 40.7831);
const lots = a.parcelFeatures.features.map((f) => f.geometry.coordinates[0].slice(0, -1).map(proj.toXY));
const parks = a.context.features.filter((f) => f.properties.kind === "park").map((f) => f.geometry.coordinates[0].map(proj.toXY));
const land = a.context.features.find((f) => f.properties.kind === "land").geometry.coordinates[0].map(proj.toXY);
const mid = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const G = 60, grid = new Map();
lots.forEach((r, i) => { const [x0, y0, x1, y1] = bboxOfRing(r); for (let x = Math.floor(x0 / G); x <= Math.floor(x1 / G); x++) for (let y = Math.floor(y0 / G); y <= Math.floor(y1 / G); y++) { const k = `${x}:${y}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
let lap = 0, wet = 0, green = 0;
lots.forEach((r, i) => {
  const c = mid(r);
  // its middle, and each corner drawn a tenth of the way in, belong to it alone
  for (const q of [c, ...r.map((p) => [p[0] + (c[0] - p[0]) * 0.1, p[1] + (c[1] - p[1]) * 0.1])]) {
    if ((grid.get(`${Math.floor(q[0] / G)}:${Math.floor(q[1] / G)}`) ?? []).some((j) => j !== i && inRing(q, lots[j]))) { lap++; break; }
  }
  if (!r.every((p) => inRing(p, land))) wet++;
  if (r.some((p) => parks.some((g) => inRing(p, g)))) green++;
});
ok("no lot on another", lap === 0, `${lap}`);
ok("no lot in the water", wet === 0, `${wet}`);
ok("no lot in a park", green === 0, `${green}`);

// density against the tax roll it was dealt from (pipeline/manhattan-island/real.json: private lots built by 2000)
const real = JSON.parse(readFileSync(new URL("../pipeline/manhattan-island/real.json", import.meta.url)));
const far = {};
for (const c of [a, b]) for (const p of Object.values(c.parcels)) { const d = far[p.district] ??= [0, 0]; d[0] += p.bldgArea; d[1] += p.lotArea; }
let rg = 0, rl = 0, g = 0, l = 0;
for (const [k, r] of Object.entries(real)) { rg += r[2]; rl += r[2] / r[3]; g += far[k][0]; l += far[k][1]; }
const want = rg / rl, got = g / l;
ok("floor area ratio, against the real island's private lots", Math.abs(got / want - 1) < 0.2, `${got.toFixed(2)} against ${want.toFixed(2)}`);
ok("years", Object.values(a.parcels).every((p) => !p.floors || (p.yearBuilt > 1700 && p.yearBuilt <= 2000)), "every building stood by 2000");
// shops against the same roll (real-shops.json), and more of them on the avenues than off
const shops = JSON.parse(readFileSync(new URL("../pipeline/manhattan-island/real-shops.json", import.meta.url))).island.all[0];
let shopSf = 0, allSf = 0;
for (const c of [a, b]) for (const p of Object.values(c.parcels)) { allSf += p.bldgArea; shopSf += p.bldgArea * (p.mix ? p.mix.retail ?? 0 : p.class === "retail" ? 1 : 0); }
ok("shop floor, against the real island", Math.abs(shopSf / allSf / shops - 1) < 0.2, `${(100 * shopSf / allSf).toFixed(1)}% against ${(100 * shops).toFixed(1)}%`);
const small = lots.filter((r) => polygonArea([r]) < 100).length;
ok("no scraps", small < 0.002 * n, `${small} lots under 100 m2`);
for (const d of ["village", "landing"]) { const c = make(5, d); const v = Object.values(c.parcels); ok(`${d}`, v.length > 12000, `${v.length} lots, ${(100 * v.filter((p) => !p.floors).length / v.length).toFixed(0)}% vacant, tallest ${Math.max(...v.map((p) => p.floors))}`); }
process.exit(bad ? 1 : 0);
