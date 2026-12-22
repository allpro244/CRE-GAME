/**
 * THE BUILD DESK'S MEASURES, WITHOUT A MAP. What the desk asks of a lot (the forms it takes, the
 * building with the player's own steps on it, floor by floor) used to be methods on the old map's
 * 3D layer (RealCityLayer formsOn, stackOn), so the desk could measure nothing where that layer
 * was not standing: under the Godot city it was stood up headless just for this. These are those
 * methods as pure functions of the lot, line for line; the layer calls them too, so the browser
 * game and the desk give one answer (test/desk-shapes.mjs holds both to what the layer answered
 * before they moved).
 *
 * The frame is the layer's: metres east and north of the city's core (manifest.core), at the
 * core's latitude (RealCityLayer.project). A building on an assembled site stands on the whole
 * site's outline (siteRing.ts), centred on its area centroid.
 */
import { formsFor, formTiers, formMetrics, applyStack, floorSpans, schemeFootprint, CUSTOM_FORM, type StackTier } from "@/citygen/forms.mjs";
import { siteOutline, ringCentroid } from "@/map/siteRing";
import { SIGNATURE_BY_KEY, type SignatureKey } from "@/godot/signature/signature";
import { signaturePlan, type SigPlan } from "@/godot/signature/plan";
import { SIGNATURE_FORMS, formFits } from "@/godot/signature/signature";
import { unpackSky, type roofFeatures } from "@/godot/streetSky";
import { drawn, styleOf, streetFacade } from "@/godot/facades";
import { FAMILY_SPECS, VARIANTS } from "@/design/facades";
// the pattern book's elevations join the catalogue (FAMILY_SPECS) only once this has run
import "@/map/real/patternbook/register";
import type { BuildingDesign } from "@/shared/engineTypes";
import type { GeneratedCity } from "@/citygen/index.mjs";
import type { GameState } from "@/shared/engineTypes";

type P2 = [number, number];

/** The lots the desk measures on: rings in the layer's frame, the assembled sites, the town's seed. */
export interface DeskLots {
  /** a lot's outline, or the whole site's for a site's parent; null for no such lot */
  ring(bbl: string): P2[] | null;
  /** is this lot the parent of an assembled site? (its building centres on the site's area centroid) */
  site(bbl: string): boolean;
  seed: number;
}

/** The FNV hash the layer keys a lot's choices by (RealCity keyOf). */
export function keyOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** The layer's per-lot dice (RealCity hash01): looks only. */
export function hash01(n: number, seed: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function ringArea(r: P2[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/** Lots in the layer's frame (RealCityLayer lotRing, siteRing), from the lots' lon/lat rings. */
export function lotsFrom(center: P2, lotsLL: Record<string, P2[]>, merged: Record<string, string>, seed: number): DeskLots {
  const kx = 111320 * Math.cos((center[1] * Math.PI) / 180);
  const lot = (bbl: string): P2[] | null => {
    const ll = lotsLL[bbl];
    return ll && ll.length >= 3 ? ll.map(([lon, lat]) => [(lon - center[0]) * kx, (lat - center[1]) * 111320] as P2) : null;
  };
  const kids = new Map<string, string[]>();
  for (const [child, parent] of Object.entries(merged)) {
    const arr = kids.get(parent);
    if (arr) arr.push(child); else kids.set(parent, [child]);
  }
  for (const arr of kids.values()) arr.sort();
  const cache = new Map<string, P2[] | null>();
  return {
    seed,
    site: (bbl) => kids.has(bbl),
    ring(bbl) {
      const ks = kids.get(bbl);
      if (!ks?.length) return lot(bbl);
      if (cache.has(bbl)) return cache.get(bbl)!;
      const rings = [bbl, ...ks].map(lot).filter((r): r is P2[] => !!r && r.length >= 3);
      const ring = siteOutline(rings) ?? rings[0] ?? null;
      cache.set(bbl, ring);
      return ring;
    },
  };
}

/** The town's lots as the game has them now: the city's parcels, the game's sites, its seed. */
let lastKey: [unknown, unknown, unknown] | null = null, last: DeskLots | null = null;
export function deskLots(city: GeneratedCity | null | undefined, game: GameState | null | undefined): DeskLots | null {
  if (!city) return null;
  const merged = game?.merged ?? {};
  const seed = (game?.citySeed ?? 1) >>> 0;
  if (lastKey && lastKey[0] === city && lastKey[1] === merged && lastKey[2] === seed) return last;
  const core = (city.manifest as unknown as { core?: P2 }).core;
  if (!Array.isArray(core)) return null;
  // the same deeds MapView plants the 3D city with (ctx.lots: each parcel's outer ring, unclosed)
  const lots: Record<string, P2[]> = {};
  for (const f of (city.parcelFeatures as GeoJSON.FeatureCollection | undefined)?.features ?? []) {
    const bbl = f.properties?.bbl as string | undefined;
    if (!bbl || f.geometry?.type !== "Polygon") continue;
    const ring = (f.geometry as GeoJSON.Polygon).coordinates[0] as P2[];
    if (ring?.length >= 4) lots[bbl] = ring.slice(0, -1);
  }
  lastKey = [city, merged, seed];
  last = lotsFrom(core, lots, merged, seed);
  return last;
}

/** The footprint centre the layer uses: the vertex mean, or a site's area centroid. */
function centreOf(L: DeskLots, bbl: string, lot: P2[]): P2 {
  let cx = 0, cy = 0;
  for (const [x, y] of lot) { cx += x; cy += y; }
  cx /= lot.length; cy /= lot.length;
  if (L.site(bbl)) [cx, cy] = ringCentroid(lot);
  return [cx, cy];
}

export type LotForm = { key: string; name: string; blurb: string; retained: number; skin: number; plan: number[][][]; foot: number[][] };

/** The forms this lot takes at this height, measured against the plain block (the Build desk's Form row). */
export function formsOn(L: DeskLots, bbl: string, floors: number, cov: number, cls: string, year: number, savedForm?: string): LotForm[] {
  const lot = L.ring(bbl);
  if (!lot) return [];
  const footprint = schemeFootprint(lot, cov, centreOf(L, bbl, lot)) as P2[];
  const hM = Math.max(3, floors * 3.55);
  // THE PLAN FROM ABOVE, for the studio's form cards (DESIGN_PANEL_PLAN D5):
  // every tier standing at six tenths of the height, so a court, an L or two
  // towers read as what they are; a side view draws them as the block
  const r2 = (r: P2[]) => r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  type T = { ring: P2[]; base: number; top: number };
  return formsFor({ bbl, footprint, lotRing: lot, hM, year, klass: cls, floors, savedForm })
    .map((f: { key: string; name: string; blurb: string; retained: number; skin: number; tiers: T[] }) => {
      const z = hM * 0.6;
      let at = f.tiers.filter((t) => t.base <= z && t.top > z);
      if (!at.length) at = f.tiers.slice(-1);
      return { key: f.key, name: f.name, blurb: f.blurb, retained: f.retained, skin: f.skin, plan: at.map((t) => r2(t.ring)), foot: r2(footprint) };
    });
}

/** A landmark's plan read for measuring: its outline in its own frame, and its rings at any height. */
export type SigCapture = { local: P2[]; ringsAt: (z: number) => P2[][]; world: (r: P2[]) => P2[] };
export function sigCapture(plan: SigPlan): SigCapture {
  const { ops, W, U, V, cx, cy } = plan;
  const ringsAt = (z: number): P2[][] => {
    const rs: P2[][] = [];
    for (const o of ops) {
      if (o.t === "vol") { if ((o.z0 < 0.5 ? 0 : o.z0) <= z && z < o.z1) rs.push(o.r as P2[]); }
      else if (o.t === "loft" && o.log && !o.col) {
        for (let i = 0; i + 1 < o.secs.length; i++) {
          const A = o.secs[i], B = o.secs[i + 1];
          if (A.z <= z && z < B.z && B.z - A.z > 1e-6) { const f = (z - A.z) / (B.z - A.z); rs.push(A.r.map((p, j) => [p[0] + (B.r[j][0] - p[0]) * f, p[1] + (B.r[j][1] - p[1]) * f] as P2)); break; }
        }
      }
    }
    return rs;
  };
  return { local: plan.ring0.map(([x, y]) => [(x - cx) * U[0] + (y - cy) * U[1], (x - cx) * V[0] + (y - cy) * V[1]] as P2), ringsAt, world: W as (r: P2[]) => P2[] };
}

export type StackMeasureOut = {
  wFt: number; dFt: number; sf: number; hFt: number; floors: ReturnType<typeof floorSpans>;
  bad: number; metrics: { retained: number; skin: number } | null;
};

/**
 * THE BUILDING AS THE BUILD DESK DRAWS IT (StackEditor.tsx), with the
 * player's own steps on whatever it is: the plain block, a form, or a
 * landmark. Floor by floor its width, depth and plate; the first step that
 * leaves no floor (bad, -1 for none); and where it stands, the floor area
 * kept and the facade per sf for the pro forma — measured on the same
 * footprint and tiers the map draws (buildItem). A form's and the block's
 * are against the plain block; a landmark's against the same landmark
 * without steps, since a landmark is priced as the block (BuildingDesign).
 */
export function stackOn(L: DeskLots, bbl: string, floors: number, cov: number, stack: StackTier[], o: { form?: string; signature?: string; year?: number; cls?: string } = {}): StackMeasureOut | null {
  const lot = L.ring(bbl);
  if (!lot) return null;
  const footprint = schemeFootprint(lot, cov, centreOf(L, bbl, lot)) as P2[];
  const hM = Math.max(3, floors * 3.55);
  const per = (r: P2[]) => r.reduce((t, p, i) => t + Math.hypot(r[(i + 1) % r.length][0] - p[0], r[(i + 1) % r.length][1] - p[1]), 0);
  const head = (fp: P2[], spans: ReturnType<typeof floorSpans>) => {
    const base = floorSpans(fp, [{ ring: fp, base: 0, top: hM }], hM, 1)[0];
    return { wFt: base.wFt, dFt: base.dFt, sf: base.sf, hFt: hM / 0.3048, floors: spans };
  };
  const sig = o.signature ? SIGNATURE_BY_KEY.get(o.signature as SignatureKey) : undefined;
  if (sig) {
    // the landmark planned twice, with the steps and without, and read floor by floor
    // (the layer's signatureTower, dry of drawing: signaturePlan and its capture)
    const fam = sig.fams[0];
    const take = (st?: StackTier[]) => {
      const plan = signaturePlan(footprint, hM, fam, keyOf(bbl), sig.key, { seed: L.seed, dry: false, stack: st });
      return plan && !plan.dry ? sigCapture(plan) : null;
    };
    const plain = take(), steps = stack.length > 1 ? take(stack) : plain;
    const c = steps ?? plain;
    if (!c) return null;
    const spans = floorSpans(c.local, c.ringsAt, hM, floors);
    let metrics: { retained: number; skin: number } | null = null;
    if (steps && plain) {
      let a0 = 0, p0 = 0, a1 = 0, p1 = 0;
      for (let f = 0; f < floors; f++) {
        const z = ((f + 0.5) * hM) / floors;
        for (const r of plain.ringsAt(z)) { a0 += Math.abs(ringArea(r)); p0 += per(r); }
        for (const r of steps.ringsAt(z)) { a1 += Math.abs(ringArea(r)); p1 += per(r); }
      }
      metrics = a0 > 0 && a1 > 0 ? { retained: a1 / a0, skin: (p1 / a1) / (p0 / a0) } : null;
    }
    return { ...head(c.local, spans), bad: steps ? -1 : 0, metrics };
  }
  let base: { ring: P2[]; base: number; top: number }[] = [{ ring: footprint, base: 0, top: hM }];
  if (o.form && o.form !== CUSTOM_FORM) {
    const t = formTiers({ bbl, footprint, lotRing: lot, hM, year: o.year ?? 2000, klass: o.cls ?? "office", form: o.form }) as typeof base | null;
    if (!t) return null;
    base = t;
  }
  const r = stack.length > 1 ? applyStack(base, hM, stack) : { tiers: base, bad: -1 };
  const spans = floorSpans(footprint, r.tiers ?? base, hM, floors);
  const metrics = r.tiers ? formMetrics(footprint, r.tiers, hM) : null;
  return { ...head(footprint, spans), bad: r.bad, metrics };
}

/**
 * THE CORNER TOWER's footprint: a square at the ring's best corner (convex,
 * near a right angle, both fronts 8 m or more; the longest pair of fronts
 * wins, the street corner far more often than not), 0.3 m proud of both.
 */
export function turretRing(ring: P2[]): P2[] | null {
  const n = ring.length;
  let best = -1, at: { c: P2; e1: P2; e2: P2; s: number } | null = null;
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    if (l1 < 8 || l2 < 8) continue;
    const e1: P2 = [(p[0] - c[0]) / l1, (p[1] - c[1]) / l1], e2: P2 = [(q[0] - c[0]) / l2, (q[1] - c[1]) / l2];
    const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
    if (cross <= 0 || Math.abs(e1[0] * e2[0] + e1[1] * e2[1]) > 0.2) continue;
    if (l1 + l2 > best) { best = l1 + l2; at = { c, e1, e2, s: Math.max(3.6, Math.min(6.5, Math.min(l1, l2) * 0.3)) }; }
  }
  if (!at) return null;
  const { c, e1, e2, s } = at, o = 0.3;
  const sq = ([[-o, -o], [s, -o], [s, s], [-o, s]] as P2[]).map(([a, b]) => [c[0] + a * e1[0] + b * e2[0], c[1] + a * e1[1] + b * e2[1]] as P2);
  return ringArea(sq) < 0 ? sq.reverse() : sq;
}

/** Is there an elevation by this key ("brick", "brick#2")? (the layer's families answer the same) */
function familyExists(key: string): boolean {
  const [base, v] = key.split("#");
  if (!FAMILY_SPECS.some((f) => f.key === base)) return false;
  if (v === undefined) return true;
  const i = Number(v);
  return Number.isInteger(i) && i >= 1 && i <= (VARIANTS[base]?.length ?? 0);
}

/** A scheme on the desk, as MapView's designPreview hands it to the layer. */
/** Straight runs available for bays, before corner treatments or party walls. */
export function facadeRuns(lots: DeskLots | null, bbl: string, cov: number, floors: number,
  cls: string, year: number, design: BuildingDesign) {
  const lot = lots?.ring(bbl);
  if (!lot || !lots || design.signature) return undefined;
  const footprint = schemeFootprint(lot, cov, centreOf(lots, bbl, lot)) as P2[];
  const tiers = design.form && (design.formRetained ?? 1) <= 1
    ? formTiers({ bbl, footprint, lotRing: lot, hM: floors * 3.55, year, klass: cls, form: design.form, stack: design.stack })
    : null;
  const lengths = (ring: P2[]) => ring.map(([x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    return Math.hypot(x-u, y-v);
  });
  const plates = tiers?.length ? tiers.map(t => t.ring as P2[]) : [footprint];
  const ground = lengths(plates[0]);
  return { longest: Math.max(...ground), row: ground.some(n => n >= 6 && n <= 10),
    narrowestPlate: Math.min(...plates.map(r => Math.max(...lengths(r)))) };
}

export type PreviewItem = { product?: string; floors?: number; bbl: string; cls: string; heightM: number; cov?: number; year?: number; design?: BuildingDesign };

// FAC.ROOF_SPACE in metres, before world._roof_slot adds 32 cm on each side.
const roofSpace: Record<keyof typeof roofFeatures, P2> = {
  tank: [2.2, 2.2], screen: [4.5, 2.6], solar: [3.5, 2.4], terrace: [5.5, 3.7], pool: [7.8, 4.3], garden: [5, 3.5],
};

// Test the centre and each alternative on a wing, in the longest edge's
// coordinate system, exactly as the Godot roof kit does. An interior centre
// and no crossing of the box also protect against notches between corners.
function roofRestrictions(plate: P2[], fits: string[], selected?: keyof typeof roofFeatures) {
  let dx = 0, dy = 0, len = 0, cx = 0, cy = 0;
  plate.forEach(([x, y], i) => {
    const [a, b] = plate[(i + 1) % plate.length], l = Math.hypot(a - x, b - y);
    if (l > len) { len = l; dx = (a - x) / l; dy = (b - y) / l; }
    cx += x; cy += y;
  });
  if (!len) return;
  cx /= plate.length; cy /= plate.length;
  const r = plate.map(([x, y]) => [(x - cx) * dx + (y - cy) * dy, (y - cy) * dx - (x - cx) * dy]);
  function clear(x: number, y: number, w: number, h: number) {
    let inside = false;
    for (let i = 0; i < r.length; i++) {
      const [a, b] = r[i], [c, d] = r[(i + 1) % r.length];
      if ((b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b)) inside = !inside;
      // Separate the segment and rectangle along x, y or the segment normal.
      if (Math.min(a, c) > x + w || Math.max(a, c) < x - w || Math.min(b, d) > y + h || Math.max(b, d) < y - h) continue;
      if (Math.abs((x - a) * (d - b) - (y - b) * (c - a)) <= w * Math.abs(d - b) + h * Math.abs(c - a)) return false;
    }
    return inside;
  }
  for (const key of selected ? [selected] : Object.keys(roofSpace) as (keyof typeof roofFeatures)[]) {
    const [w, h] = roofSpace[key];
    if (!clear(0, 0, w + 0.32, h + 0.32) && !r.some(([x, y]) => clear(x * 0.52, y * 0.52, w + 0.32, h + 0.32)))
      fits.push("blocked:" + key);
  }
}

/**
 * WHAT THE DESK IS TOLD THIS LOT CAN TAKE (designSigFits): the landmark forms
 * that stand on its footprint at this height with the player's steps, the
 * pitched roofs (a four-sided top), the front it is drawn in (fam:), a front
 * three bays wide for a second material by the bay, a glass or masonry front,
 * a corner square enough for a tower. The layer's preview (buildItem) line
 * for line, less two notes only a built city can give: whether the street
 * would make this tower a landmark ("street:landmark", which depends on the
 * landmarks the rest of town has claimed) and the massing layout it took
 * ("layout:", decided while it is drawn).
 */
export function previewFits(L: DeskLots, it: PreviewItem, checkLandmarks = true): string[] | null {
  if (!(it.heightM > 0) || it.cls === "land") return null;
  const lot = L.ring(it.bbl);
  if (!lot) return null;
  const ring = schemeFootprint(lot, it.cov ?? 0, centreOf(L, it.bbl, lot)) as P2[];
  const h = Math.max(3, it.heightM);
  const year = it.year && it.year > 1800 ? it.year : 2000;
  const levels = Math.round(h / 3.55);
  let fam = streetFacade(it.bbl, it.cls, year, it.floors && it.floors > 0 && Math.abs(levels - it.floors) <= 1 ? it.floors : levels, it.product);
  const k = keyOf(it.bbl);
  const d = it.design;
  const formKey = d?.form && !((d.formRetained ?? 1) > 1) ? d.form : undefined;
  let variant: string | undefined;
  if (d?.facade) {
    const base = d.facade.split("#")[0];
    if (drawn(base) || familyExists(base)) { fam = base; variant = drawn(d.facade) || familyExists(d.facade) ? d.facade : base; }
  }
  const fitsNow = !checkLandmarks ? [] : SIGNATURE_FORMS.filter((f) => formFits(f, h) && !!signaturePlan(ring, h, fam, k, f.key, { seed: L.seed, variant, dry: true, stack: d?.stack })).map((f) => f.key as string);
  const tiers = formKey ? formTiers({ bbl: it.bbl, footprint: ring, lotRing: lot, hM: h, year, klass: it.cls, form: formKey, stack: d?.stack }) : null;
  // Columns and arcades recess all four sides by 3 m. Leave a usable
  // 4 m core. Measure across each edge normal, independent of lot rotation.
  const ground = tiers?.filter(t => t.base < 0.5).map(t => t.ring as P2[]) ?? [];
  if ((ground.length ? ground : [ring]).some(r => r.some(([x, y], i) => {
    const [a, b] = r[(i + 1) % r.length];
    const w = Math.hypot(a - x, b - y);
    if (w < 0.01) return false;
    const offsets = r.map(([u, v]) => ((v - y) * (a - x) - (u - x) * (b - y)) / w);
    const depth = Math.max(...offsets) - Math.min(...offsets);
    if (depth < 9.99) return true;
    // For a rectangular podium the 3 m offset has a closed-form area.
    // Godot also rejects split cores on irregular lots.
    if (r.length === 4 && Math.abs(w * depth - Math.abs(ringArea(r))) < 0.01) {
      return (w - 6) * (depth - 6) < Math.max(32, w * depth * 0.31);
    }
    return false;
  }))) fitsNow.push("base:narrow");
  // Match world.gd _highest_tier, including separate wings with equal heights.
  let highest = tiers?.at(-1);
  for (const tier of tiers ?? []) if (highest && tier.top > highest.top + 0.01) highest = tier;
  const topNow = (highest?.ring ?? ring) as P2[];
  const corners = topNow.map(([x,y], i) => {
    const [a,b] = topNow[(i+topNow.length-1)%topNow.length], [c,d] = topNow[(i+1)%topNow.length];
    const l = Math.hypot(a-x,b-y), r = Math.hypot(c-x,d-y);
    return { l, r, dot: Math.abs((a-x)*(c-x)+(b-y)*(d-y))/(l*r) };
  });
  const corner = d?.corner ?? (fam === "harbor" || fam === "parksouth" ? "round" : "square");
  const cut = (corner === "chamfer" || corner === "round") && corners.some(c => c.l >= 1 && c.r >= 1 && c.dot <= 0.5);
  const selected = d?.kit ? unpackSky(d.kit).roofFeature : undefined;
  if (checkLandmarks || selected) {
    // Match the clipped parapet, including the wider radius on Park South.
    const plate = !cut ? topNow : topNow.flatMap(([x, y], i): P2[] => {
      const { l, r, dot } = corners[i];
      if (l < 1 || r < 1 || dot > 0.5) return [[x, y]];
      const [a, b] = topNow[(i + topNow.length - 1) % topNow.length], [c, d] = topNow[(i + 1) % topNow.length];
      const park = !it.design?.corner && fam === "parksouth";
      const radius = Math.min(park ? 5.8 : 2.6, Math.min(l, r) * 0.3);
      const n = corner === "chamfer" ? 1 : park ? 8 : 4;
      return Array.from({ length: n + 1 }, (_, j): P2 => {
        const u = radius * (1 - j / n) ** 2 / l, v = radius * (j / n) ** 2 / r;
        return [x + (a - x) * u + (c - x) * v, y + (b - y) * u + (d - y) * v];
      });
    });
    roofRestrictions(plate, fitsNow, checkLandmarks ? undefined : selected);
  }
  if (topNow.length === 4 && !cut) {
    fitsNow.push("roof:gable", "roof:hip", "roof:gambrel", "roof:shed");
    if (Math.abs(ringArea(topNow)) > 120) fitsNow.push("roof:sawtooth");
  }
  fitsNow.push(`fam:${fam}`);
  const spec = FAMILY_SPECS.find((f) => f.key === fam);
  const group = drawn(fam) ? styleOf(fam)?.group : undefined;
  if (ring.some((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) >= 6; })) fitsNow.push("second:bays");
  if (group ? group === "glass" : spec?.glass) fitsNow.push("front:glass");
  if (group ? group === "street" || group === "ornament" || ["parkstone","kent","brooklyntower","rivercourt","sutton","ind1"].includes(fam) : spec?.masonry) fitsNow.push("front:masonry");
  if (corners.some(c => c.l > 6 && c.r > 6 && c.dot < 1)) fitsNow.push("corner:tower");
  return fitsNow;
}
