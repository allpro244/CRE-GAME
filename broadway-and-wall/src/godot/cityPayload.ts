// PROTOTYPE (claude/street-block-prototype): the city as Godot builds it.
//
// Godot assembles the whole 3D city at run time from this, so any town the
// game makes (classic or natural streets, any size, any seed) is drawn, and a
// city that grows is redrawn. Frame: metres, x east, y north, origin at the
// mean of the lot centroids (the same frame as prototypes/street-block's
// city.json, which this replaces). Ground polygons arrive triangulated, because
// Godot's own triangulator cannot cut holes.
import { ShapeUtils, Vector2 } from "three";
import type { GeneratedCity } from "@/citygen/index.mjs";

type LL = [number, number];
type Feature = { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } };

/** A ground polygon: flat rings [x,y,x,y...] (outer first, then holes) and triangle indices into them, concatenated. */
export interface GroundPoly { r: number[][]; t: number[] }

export interface CityPayload {
  source: { name: string; seed: number; origin: LL; extent: number[] };
  parcels: { bbl: string; block: string; address: string; cls: string; district: string; landPsf: number; demand: number; assessed: number; lotArea: number; floors: number; year: number; ring: LL[] }[];
  buildings: { bbl: string; cls: string; year: number; floors: number; base: number; height: number; tone: number; roof: number; deco: string; ring: LL[] }[];
  ground: Record<string, GroundPoly[]>;
  lines: Record<string, LL[][]>;
  points: Record<string, LL[]>;
  labels: { kind: string; name: string; at: LL }[];
}

const POLY = new Set(["land", "shallows", "beach", "seawall", "rock", "marsh", "esplanade", "paveland", "park", "stream", "apron", "pavement", "crosswalk", "alley", "sidewalk", "block", "pier", "water"]);
const LINE = new Set(["centerline", "zebra", "curb", "parkpath", "quay", "parkkerb"]);

export function cityPayload(c: GeneratedCity): CityPayload {
  const parcels = (Array.isArray(c.parcels) ? c.parcels : Object.values(c.parcels)) as unknown as { bbl: string | number; centroid: LL; address: string; class: string; districtName: string; landPsf: number; demandScore: number; assessedTotal: number; lotArea: number; floors: number; yearBuilt: number }[];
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
      lotArea: p.lotArea, floors: p.floors, year: p.yearBuilt,
      ring: ring((pf.get(String(p.bbl))!.geometry.coordinates as LL[][])[0]),
    })),
    buildings: [],
    ground: {},
    lines: {},
    points: {},
    labels: [],
  };
  for (const v of c.buildings3d as { b: string; c: string; y: number; t: number; f: number; z0: number; z1: number; d: number; k?: number; x?: number; dk?: string; r: LL[] }[]) {
    if (!v.r?.length || !(v.z1 > v.z0) || v.k) continue;
    out.buildings.push({ bbl: v.b, cls: v.c, year: v.y, floors: v.f, base: r2(v.z0), height: r2(v.z1), tone: v.t ?? 0, roof: v.x ? 1 : 0, deco: v.d ? (v.dk ?? "box") : "", ring: ring(v.r) });
  }
  for (const f of (c.context as { features: Feature[] }).features) {
    const k = String(f.properties.kind), g = f.geometry;
    if (g.type === "Polygon" && POLY.has(k)) {
      const rings = (g.coordinates as LL[][]).map(ring).filter((r) => r.length >= 3);
      if (!rings.length) continue;
      const shape = rings.map((r) => r.map(([x, y]) => new Vector2(x, y)));
      // triangulateShape wants the outer ring counter-clockwise and the holes clockwise
      if (ShapeUtils.isClockWise(shape[0])) { shape[0].reverse(); rings[0].reverse(); }
      for (let i = 1; i < shape.length; i++) if (!ShapeUtils.isClockWise(shape[i])) { shape[i].reverse(); rings[i].reverse(); }
      const tris = ShapeUtils.triangulateShape(shape[0], shape.slice(1));
      (out.ground[k] ??= []).push({ r: rings.map((r) => r.flat()), t: tris.flat() });
    } else if (g.type === "LineString" && LINE.has(k)) {
      (out.lines[k === "centerline" ? `centerline${f.properties.mk ?? 0}` : k] ??= []).push((g.coordinates as LL[]).map(P));
    } else if (g.type === "Point" && k === "label") {
      out.labels.push({ kind: String(f.properties.labelKind), name: String(f.properties.name), at: P(g.coordinates as LL) });
    } else if (g.type === "Point") {
      (out.points[k] ??= []).push(P(g.coordinates as LL));
    }
  }
  const xs = out.parcels.flatMap((p) => p.ring.map((q) => q[0])), ys = out.parcels.flatMap((p) => p.ring.map((q) => q[1]));
  out.source.extent = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => Math.round(v));
  return out;
}
