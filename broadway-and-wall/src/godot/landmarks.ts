// The older landmark towers a player can build, for Godot: the game's own catalogue of signature forms
// (src/godot/signature/: the Gothic cathedral, the deco spire, the shard...), planned without drawing
// (signature/plan.ts) and sent in the payload's frame (metres from `origin`, x east, y north). No three.js.
// A town's own towers are whole designs (prototypes/street-block/godot/mason.gd), never one of these.
import { familyFor } from "@/design/facades";
import type { SignatureKey } from "./signature/signature";
import { drawnPlan, hash01, keyOf } from "./signature/plan";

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

/**
 * A PLAYER'S LANDMARK (BuildingDesign.signature): the form they picked, planned on their footprint
 * (payload metres) to the building's height, as landmark parts for Godot (world.gd draws them in
 * place of the block). The family is the facade they chose, else the street's for its class and
 * year; the form's own steps take the player's stack where they drew one. Null where it does not fit.
 */
export function signatureParts(bbl: string, footprint: P2[], hM: number, cls: string, year: number, design: { signature?: string; facade?: string; stack?: { floors: number; insetFt: number }[] }, seed: number): Landmark | null {
  const key = design.signature as SignatureKey | undefined;
  if (!key || key === "halo" || footprint.length < 3 || !(hM > 0)) return null;
  const k = keyOf(bbl);
  const fam0 = design.facade ? design.facade.split("#")[0] : familyFor(cls, year > 1800 ? year : 2000, hM, hash01(k ^ 0x3c1f, seed), 4, 0.5);
  const p = drawnPlan(footprint, hM, fam0, k, key, { seed, variant: design.facade, stack: design.stack });
  if (!p) return null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const flat = (r: P2[]) => r.flatMap(([x, y]) => [r2(x), r2(y)]);
  return {
    bbl, key, fam: p.fam,
    parts: p.ops.map((o): LandmarkPart => o.t === "vol"
      ? { t: "vol", fam: o.fam, crown: o.crown, r: flat(p.W(o.r)), z0: r2(o.z0), z1: r2(o.z1) }
      : o.t === "loft"
        ? { t: "loft", fam: o.fam, cap: o.cap, soffit: o.soffit, log: o.log, col: o.col, secs: o.secs.map((x) => ({ r: flat(p.W(x.r)), z: r2(x.z) })) }
        : (() => { const [x, y] = p.W([[o.u, o.v]])[0]; return { t: "inst", kind: o.kind, x: r2(x), y: r2(y), z: r2(o.z), s: o.s, rot: o.r + p.bear, sz: o.sz, col: o.col }; })()),
  };
}
