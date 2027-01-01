// The city's landmark towers for Godot: the game's own catalogue of signature forms
// (src/godot/signature/: the Gothic cathedral, the deco spire, the twin spires, the shard...)
// and the old map's own choice of which towers wear them (RealCity planSignatures, ported here
// line for line), planned without drawing (signature/plan.ts) and sent in the payload's frame
// (metres from `origin`, x east, y north). No three.js: the old map is not needed to build them.
import { familyFor } from "@/design/facades";
import type { BuildingVolume } from "@/map/volume";
import { SIGNATURE_SLOTS, SIGNATURE_MIN_H, RETIRED_FORMS, formInEra, formFits, type SignatureKey } from "./signature/signature";
import { signaturePlan, drawnPlan, hash01, keyOf } from "./signature/plan";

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

const ringArea = (r: P2[]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/** `filled`: the outlines (payload metres) of the towers drawn out to their lots (fillLots.ts). A tower takes its form by the
 *  ground its plan gave it, as it always did, and stands on all of its lot. */
export function landmarks(volumes: BuildingVolume[], origin: P2, seed0: number, filled?: Map<string, P2[]>): Landmark[] {
  const seed = seed0 >>> 0;
  // the old map's metres (RealCity project: 111,320 m a degree both ways); the payload's use 110,540 north
  const kx = 111320 * Math.cos((origin[1] * Math.PI) / 180);
  const project = ([lon, lat]: P2): P2 => [(lon - origin[0]) * kx, (lat - origin[1]) * 111320];
  const nbOf = (ring: P2[]) => {
    let cx = 0, cy = 0;
    for (const [x, y] of ring) { cx += x / ring.length; cy += y / ring.length; }
    return hash01((Math.floor(cx / 380) * 7919) ^ (Math.floor(cy / 380) * 104729) ^ 0x6e62, seed);
  };
  const topZ = new Map<string, number>();
  for (const v of volumes) if (v.b && !v.k) topZ.set(v.b, Math.max(topZ.get(v.b) ?? 0, v.z1));
  // WHICH OF THE GENERATED STOCK ARE LANDMARKS (RealCity planSignatures): the towers from
  // SIGNATURE_MIN_H up, tallest first: the tallest in town always is one, the rest three in five,
  // each taking a form its own year was building and its footprint can hold, none taken twice
  const claims = new Set<SignatureKey>();
  const base = new Map<string, BuildingVolume>();
  for (const v of volumes) {
    if (!v.b || v.k || v.d || v.z0 > 0.5 || v.r.length < 3) continue;
    if ((topZ.get(v.b) ?? 0) < SIGNATURE_MIN_H) continue;
    const cur = base.get(v.b);
    if (!cur || Math.abs(ringArea(v.r as P2[])) > Math.abs(ringArea(cur.r as P2[]))) base.set(v.b, v);
  }
  const cands = [...base.entries()].map(([b, v]) => ({ b, v, top: topZ.get(b) ?? v.z1 })).sort((x, y) => y.top - x.top || (x.b < y.b ? -1 : 1));
  const plan = new Map<string, { key: SignatureKey; base: BuildingVolume }>();
  cands.forEach(({ b, v, top }, i) => {
    const k = keyOf(b);
    if (i > 0 && hash01(k ^ 0x5160, seed) > 0.6) return;
    const ring = (v.r as P2[]).map(project);
    const fam = familyFor(v.c, v.y || 1950, top, hash01(k ^ 0x3c1f, seed), v.t ?? 4, nbOf(ring));
    // (RealCity chooseSignature) a stable shuffle by deed, so the same tower takes the same form on every reload
    const forms = SIGNATURE_SLOTS.filter((f) => formInEra(f, v.y || 1950) && formFits(f, top) && !claims.has(f.key));
    const order = forms.map((f, j) => ({ f, r: hash01(k ^ (0x51a0 + j * 31), seed) })).sort((a, c) => a.r - c.r);
    let key: SignatureKey | null = null;
    for (const { f } of order) if (signaturePlan(ring, top, fam, k, f.key, { seed, dry: true })) { key = f.key; break; }
    if (!key) return;
    claims.add(key);
    // Reserve the old draw, but let Godot render the property's normal volumes.
    if (key === "halo" || RETIRED_FORMS[key]) return;
    plan.set(b, { key, base: v });
  });
  // each landmark's parts (RealCity godotLandmarks), in the payload's frame
  const ky = 110540 / 111320;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const flat = (r: P2[]) => r.flatMap(([x, y]) => [r2(x), r2(y * ky)]);
  const out: Landmark[] = [];
  for (const [bbl, sig] of plan) {
    const v = sig.base;
    const ring = (v.r as P2[]).map(project);
    const k = keyOf(bbl), top = topZ.get(bbl) ?? v.z1;
    const fam0 = familyFor(v.c, v.y || 1950, top, hash01(k ^ 0x3c1f, seed), v.t ?? 4, nbOf(ring));
    const wide = filled?.get(bbl)?.map(([x, y]): P2 => [x, y / ky]);
    const p = (wide && signaturePlan(wide, top, fam0, k, sig.key, { seed })) ?? signaturePlan(ring, top, fam0, k, sig.key, { seed });
    if (!p) continue;
    out.push({
      bbl, key: sig.key, fam: p.fam,
      parts: p.ops.map((o): LandmarkPart => o.t === "vol"
        ? { t: "vol", fam: o.fam, crown: o.crown, r: flat(p.W(o.r)), z0: r2(o.z0), z1: r2(o.z1) }
        : o.t === "loft"
          ? { t: "loft", fam: o.fam, cap: o.cap, soffit: o.soffit, log: o.log, col: o.col, secs: o.secs.map((x) => ({ r: flat(p.W(x.r)), z: r2(x.z) })) }
          : (() => { const [x, y] = p.W([[o.u, o.v]])[0]; return { t: "inst", kind: o.kind, x: r2(x), y: r2(y * ky), z: r2(o.z), s: o.s, rot: o.r + p.bear, sz: o.sz, col: o.col }; })()),
    });
  }
  return out;
}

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
