// Export the WHOLE city from the game's own generator, in local metres, for the
// whole-city engine test: every lot (with the values the map colours by), every
// building, and the ground the map draws (land, parks, sidewalks, crossings,
// centre lines, trees, stations, labels).
// ground.<polygon kind> is a list of polygons, each a list of rings: [outer, hole, hole...].
// Frame: metres, x east, y north, origin at the mean of the lot centroids.
// Usage: node export-city.mjs [seed] > city.json
import { makeCity } from "../../../src/citygen/index.mjs";
const seed = Number(process.argv[2] ?? 12345);
const c = makeCity("somewhere", seed);
const parcels = Array.isArray(c.parcels) ? c.parcels : Object.values(c.parcels);
let lo = 0, la = 0;
for (const p of parcels) { lo += p.centroid[0]; la += p.centroid[1]; }
lo /= parcels.length; la /= parcels.length;
const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110540;
const P = ([x, y]) => [+((x - lo) * kx).toFixed(2), +((y - la) * ky).toFixed(2)];
const ring = r => { const p = r.map(P); const a = p[0], b = p[p.length - 1]; if (a[0] === b[0] && a[1] === b[1]) p.pop(); return p; };
const pf = new Map(c.parcelFeatures.features.map(f => [String(f.properties.bbl), f]));
const out = {
  source: { city: "somewhere", seed, name: c.name, origin: [lo, la] },
  parcels: parcels.filter(p => pf.has(String(p.bbl))).map(p => ({
    bbl: String(p.bbl), block: String(p.bbl).slice(0, 6), address: p.address, cls: p.class,
    district: p.districtName, landPsf: p.landPsf, demand: p.demandScore, assessed: p.assessedTotal,
    lotArea: p.lotArea, floors: p.floors, year: p.yearBuilt,
    ring: ring(pf.get(String(p.bbl)).geometry.coordinates[0]),
  })),
  buildings: c.buildings3d.map(b => ({ bbl: b.b, cls: b.c, year: b.y, floors: b.f, base: b.z0, height: b.z1, ring: ring(b.r) })),
  ground: {},
  points: {},
  labels: [],
};
const KEEP_POLY = new Set(["land", "shallows", "beach", "seawall", "rock", "marsh", "esplanade", "paveland", "park", "stream", "apron", "pavement", "crosswalk", "alley", "sidewalk", "block"]);
const KEEP_LINE = new Set(["centerline", "zebra", "curb", "parkpath", "quay", "parkkerb"]);
for (const f of c.context.features) {
  const k = f.properties.kind, g = f.geometry;
  // polygons keep their holes: a sidewalk is a ring round its block, a street surface has the blocks cut out
  if (g.type === "Polygon" && KEEP_POLY.has(k)) (out.ground[k] ??= []).push(g.coordinates.map(ring));
  else if (g.type === "LineString" && KEEP_LINE.has(k)) (out.ground[k === "centerline" ? `centerline${f.properties.mk ?? 0}` : k] ??= []).push(g.coordinates.map(P));
  else if (g.type === "Point" && k === "label") out.labels.push({ kind: f.properties.labelKind, name: f.properties.name, at: P(g.coordinates) });
  else if (g.type === "Point") (out.points[k] ??= []).push(P(g.coordinates));
}
const xs = out.parcels.flatMap(p => p.ring.map(q => q[0])), ys = out.parcels.flatMap(p => p.ring.map(q => q[1]));
out.source.extent = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(v => Math.round(v));
console.log(JSON.stringify(out));
