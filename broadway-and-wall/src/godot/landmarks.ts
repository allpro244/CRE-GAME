// PROTOTYPE: the city's landmark towers for Godot (step 6). The game's own
// catalogue of signature forms (src/map/real/signature*.ts: the Gothic
// cathedral, the deco spire, the twin spires, the shard...) and its own choice
// of which towers wear them (RealCityLayer.planSignatures) are reused as they
// are: the layer is asked for each form's parts (blocks, lofted shafts,
// spires, pinnacles, masts) without drawing anything, and the parts go to
// Godot in the payload's frame (metres from `origin`, x east, y north).
import { RealCityLayer } from "@/map/real/RealCity";
import type { BuildingVolume } from "@/map/volume";

type P2 = [number, number];
export interface LandmarkPart {
  t: "vol" | "loft" | "inst";
  fam?: string; crown?: boolean; cap?: boolean; soffit?: boolean; log?: boolean; col?: number[];
  r?: number[];                       // vol: ring, flat
  z0?: number; z1?: number;
  secs?: { r: number[]; z: number }[]; // loft: sections, flat rings, same point count
  kind?: string; x?: number; y?: number; z?: number; s?: number; rot?: number; sz?: number;   // inst
}
export interface Landmark { bbl: string; key: string; fam: string; parts: LandmarkPart[] }

export function landmarks(volumes: BuildingVolume[], origin: P2, seed: number): Landmark[] {
  const layer = new RealCityLayer(volumes, origin, [], {} as never, seed >>> 0);
  // the layer's metres use 111,320 m a degree of latitude; the payload's 110,540
  const ky = 110540 / 111320;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const flat = (r: P2[]) => r.flatMap(([x, y]) => [r2(x), r2(y * ky)]);
  type Op = { t: string; r: unknown; z0?: number; z1?: number; secs?: { r: P2[]; z: number }[]; fam?: string; crown?: boolean; cap?: boolean; soffit?: boolean; log?: boolean; col?: number[]; kind?: string; u?: number; v?: number; z?: number; s?: number; sz?: number };
  return layer.godotLandmarks().map((l) => ({
    bbl: l.bbl, key: l.key, fam: l.fam,
    parts: (l.ops as Op[]).map((o): LandmarkPart => o.t === "vol"
      ? { t: "vol", fam: o.fam, crown: o.crown, r: flat(o.r as P2[]), z0: r2(o.z0!), z1: r2(o.z1!) }
      : o.t === "loft"
        ? { t: "loft", fam: o.fam, cap: o.cap, soffit: o.soffit, log: o.log, col: o.col, secs: o.secs!.map((x) => ({ r: flat(x.r), z: r2(x.z) })) }
        : { t: "inst", kind: o.kind, x: r2(o.u!), y: r2(o.v! * ky), z: r2(o.z!), s: o.s, rot: o.r as number, sz: o.sz, col: o.col }),
  }));
}
