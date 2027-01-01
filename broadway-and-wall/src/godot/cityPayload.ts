// PROTOTYPE (claude/street-block-prototype): the city as Godot builds it.
//
// Godot assembles the whole 3D city at run time from this, so any town the
// game makes (classic or natural streets, any size, any seed) is drawn, and a
// city that grows is redrawn. Frame: metres, x east, y north, origin at the
// mean of the lot centroids (the same frame as prototypes/street-block's
// city.json, which this replaces). Ground polygons arrive triangulated, because
// Godot's own triangulator cannot cut holes.
import earcut from "earcut";
import type { GeneratedCity } from "@/citygen/index.mjs";
import { transitNetwork } from "@/map/transit";
import { fillTown } from "./fillLots";
import { seamsOf } from "./seams";
import { siteDetails } from "./siteDetails";

type LL = [number, number];
type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };

/** A ground polygon: flat rings [x,y,x,y...] (outer first, then holes) and triangle indices into them, concatenated. */
/** A ground polygon: rings (flat x,y), triangles; d = the district's tone 0-4 where the generator gives one (footways pave by it). */

export interface GroundPoly { r: number[][]; t: number[]; d?: number; flavour?: string }

// a ring's signed area, as three's ShapeUtils.area: positive when counter-clockwise
function signedArea(r: [number, number][]): number {
  let a = 0;
  for (let p = r.length - 1, q = 0; q < r.length; p = q++) a += r[p][0] * r[q][1] - r[q][0] * r[p][1];
  return a * 0.5;
}

export interface CityPayload {
  source: { name: string; seed: number; origin: LL; extent: number[] };
  parcels: { bbl: string; block: string; address: string; cls: string; district: string; landPsf: number; demand: number; assessed: number; lotArea: number; floors: number; year: number; product?: string; stalls?: number; ring: LL[] }[];
  /** `was`: the outline the town's plan gave it, where it was drawn out to its lot; `fill`: its lot, for one of several blocks (fillLots.ts) */
  buildings: { bbl: string; cls: string; year: number; floors: number; base: number; height: number; tone: number; roof: number; deco: string; ring: LL[]; was?: LL[]; fill?: LL[] }[];
  ground: Record<string, GroundPoly[]>;
  lines: Record<string, LL[][]>;
  /** lines' widths in metres, parallel to lines[k] (centre lines: the carriageway; crossings: the deck) */
  linew: Record<string, number[]>;
  /** Point features; bench and rail carry a third number, their bearing in degrees (counter-clockwise from east). */
  points: Record<string, number[][]>;
  /** Street faces: a block's lot line, and per segment the half-street it fronts (hw) and its footway (sw), metres. */
  faces: { p: LL[]; hw: number[]; sw: number[] }[];
  labels: { kind: string; name: string; at: LL }[];
  /** District seams [x0, y0, x1, y1] (seams.ts): dashed under the market lenses. */
  seams: number[][];
  transit: ReturnType<typeof transitNetwork>;
}

const POLY = new Set(["land", "shallows", "beach", "seawall", "rock", "marsh", "esplanade", "paveland", "park", "stream", "apron", "pavement", "crosswalk", "alley", "sidewalk", "block", "pier", "water", "median", "pond"]);
const LINE = new Set(["centerline", "zebra", "curb", "parkpath", "quay", "parkkerb", "crossing"]);

export function cityPayload(c: GeneratedCity): CityPayload {
  const parcels = (Array.isArray(c.parcels) ? c.parcels : Object.values(c.parcels)) as unknown as { bbl: string | number; centroid: LL; address: string; class: string; districtName: string; landPsf: number; demandScore: number; assessedTotal: number; lotArea: number; floors: number; yearBuilt: number; product?: string; bldgArea?: number }[];
  let lo = 0, la = 0;
  for (const p of parcels) { lo += p.centroid[0]; la += p.centroid[1]; }
  lo /= parcels.length; la /= parcels.length;
  const kx = 111320 * Math.cos(la * Math.PI / 180), ky = 110540;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const P = ([x, y]: LL): LL => [r2((x - lo) * kx), r2((y - la) * ky)];
  const ring = (r: LL[]): LL[] => {
    const p = r.map(P);
    const a = p[0], b = p[p.length - 1];
    if (p.length > 1 && a[0] === b[0] && a[1] === b[1]) p.pop();
    return p;
  };
  const pf = new Map(((c.parcelFeatures as { features: Feature[] }).features).map((f) => [String(f.properties.bbl), f]));
  const out: CityPayload = {
    source: { name: c.name, seed: c.seed, origin: [lo, la], extent: [] },
    parcels: parcels.filter((p) => pf.has(String(p.bbl))).map((p) => ({
      bbl: String(p.bbl), block: String(p.bbl).slice(0, 6), address: p.address, cls: p.class,
      district: p.districtName, landPsf: p.landPsf, demand: p.demandScore, assessed: p.assessedTotal,
      lotArea: p.lotArea, floors: p.floors, year: p.yearBuilt, ...siteDetails(p),
      ring: ring((pf.get(String(p.bbl))!.geometry.coordinates as LL[][])[0]),
    })),
    buildings: [],
    ground: {},
    lines: {},
    linew: {},
    points: {},
    faces: [],
    labels: [],
    seams: [],
    transit: transitNetwork(c.stations, P),
  };
  const cells: { d: string; r: LL[] }[] = [];
  for (const v of c.buildings3d as { b: string; c: string; y: number; t: number; f: number; z0: number; z1: number; d: number; k?: number; x?: number; dk?: string; r: LL[] }[]) {
    if (!v.r?.length || !(v.z1 > v.z0) || v.k) continue;
    out.buildings.push({ bbl: v.b, cls: v.c, year: v.y, floors: v.f, base: r2(v.z0), height: r2(v.z1), tone: v.t ?? 0, roof: v.x ? 1 : 0, deco: v.d ? (v.dk ?? "box") : "", ring: ring(v.r) });
  }
  fillTown(out);
  for (const f of (c.context as { features: Feature[] }).features) {
    const k = String(f.properties.kind), g = f.geometry;
    if (g.type === "Polygon" && k === "pavement" && f.properties.d) cells.push({ d: String(f.properties.d), r: ring((g.coordinates as LL[][])[0]) });
    if (g.type === "Polygon" && POLY.has(k)) {
      const rings = (g.coordinates as LL[][]).map(ring).filter((r) => r.length >= 3);
      if (!rings.length) continue;
      // the outer ring counter-clockwise and the holes clockwise, then earcut: exactly what
      // three's ShapeUtils.triangulateShape did (it drops a repeated closing point from each
      // ring before counting the hole offsets), without three
      if (signedArea(rings[0]) < 0) rings[0].reverse();
      for (let i = 1; i < rings.length; i++) if (signedArea(rings[i]) >= 0) rings[i].reverse();
      const flat: number[] = [], holes: number[] = [];
      rings.forEach((r, i) => {
        const n = r.length > 2 && r[r.length - 1][0] === r[0][0] && r[r.length - 1][1] === r[0][1] ? r.length - 1 : r.length;
        if (i > 0) holes.push(flat.length / 2);
        for (let j = 0; j < n; j++) flat.push(r[j][0], r[j][1]);
      });
      const gp: GroundPoly = { r: rings.map((r) => r.flat()), t: earcut(flat, holes) };
      if (typeof f.properties.dt === "number") gp.d = f.properties.dt;
      if (k === "park" && typeof f.properties.flavour === "string") gp.flavour = f.properties.flavour;
      (out.ground[k] ??= []).push(gp);
    } else if (g.type === "LineString" && LINE.has(k)) {
      const key = k === "centerline" ? `centerline${f.properties.mk ?? 0}` : k;
      (out.lines[key] ??= []).push((g.coordinates as LL[]).map(P));
      if (k === "centerline" || k === "crossing") (out.linew[key] ??= []).push(Number(f.properties.w ?? 0));
    } else if (g.type === "LineString" && k === "street" && Array.isArray(f.properties.hw)) {
      out.faces.push({ p: (g.coordinates as LL[]).map(P), hw: f.properties.hw as number[], sw: f.properties.sw as number[] });
    } else if (g.type === "Point" && k === "label") {
      out.labels.push({ kind: String(f.properties.labelKind), name: String(f.properties.name), at: P(g.coordinates as LL) });
    } else if (g.type === "Point") {
      const rot = f.properties.rot;
      (out.points[k] ??= []).push(typeof rot === "number" ? [...P(g.coordinates as LL), rot] : P(g.coordinates as LL));
    }
  }
  const xs = out.parcels.flatMap((p) => p.ring.map((q) => q[0])), ys = out.parcels.flatMap((p) => p.ring.map((q) => q[1]));
  out.seams = seamsOf(cells);
  out.source.extent = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v));
  return out;
}
