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
import { SIGNATURE_FORMS, SUITS, type SignatureForm } from "@/godot/signature/signature";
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
  // the highest tier: a lower wing may come last
  const top = (tiers?.length ? tiers.reduce((a, t) => t.top > a.top ? t : a).ring : footprint) as P2[];
  const roof = Math.abs(top.reduce((sum, [x, y], i) => { const [u, v] = top[(i + 1) % top.length]; return sum + x * v - u * y; }, 0)) / 2;
  return { roof: { area: roof, side: roof / Math.max(1, ...lengths(top)) }, longest: Math.max(...ground), row: ground.some(n => n >= 6 && n <= 10),
    narrowestPlate: Math.min(...plates.map(r => Math.max(...lengths(r)))) };
}

export type PreviewItem = { product?: string; floors?: number; bbl: string; cls: string; heightM: number; cov?: number; year?: number; design?: BuildingDesign };

/**
 * WHY A LANDMARK FORM IS NOT OFFERED on this footprint at this height (masonDesign.ts barWhy has the words): the lot is
 * too long or too short for it, it goes from or to so many floors here, or it has no room at all; null where it suits.
 * `stands` is the form's dry run at a number of floors. A form that is too slim at one height is too slim at any above,
 * so what is known of a lot is kept while its floors are dragged: the most that stood and the least that did not.
 */
let known: { lot: string; of: Map<string, [stood: number, fell: number]> } = { lot: "", of: new Map() };
function landmarkBar(f: SignatureForm, ring: P2[], floors: number, lot: string, stands: (floors: number) => boolean): string | null {
  const [tall, long] = SUITS[f.key] ?? [0, 99];
  // the lot's long side over its short, square to its longest edge
  let u = [1, 0], most = 0;
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > most) { most = d; u = [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; } });
  const reach = (x: number, y: number) => { const at = ring.map((p) => p[0] * x + p[1] * y); return Math.max(...at) - Math.min(...at); };
  const w = reach(u[0], u[1]), d = reach(-u[1], u[0]);
  if (Math.max(w, d) > long * Math.min(w, d) + 0.05) return "long";
  const least = Math.max(f.minFloors, Math.ceil((tall * Math.sqrt(Math.abs(ringArea(ring)))) / 3.55));
  if (known.lot !== lot) known = { lot, of: new Map() };
  const of = known.of.get(f.key) ?? [0, Infinity];
  known.of.set(f.key, of);
  const takes = (n: number) => { if (n > of[0] && n < of[1]) of[stands(n) ? 0 : 1] = n; return n <= of[0]; };
  if (!takes(least)) return f.long ? "short" : "shape";
  if (floors < least) return `from:${least}`;
  if (takes(Math.ceil(floors / 5) * 5) || takes(floors)) return null;      // (one dry run answers for five floors)
  while (of[1] - of[0] > 1) takes((of[0] + of[1]) >> 1);
  return `to:${of[0]}`;
}

/**
 * WHAT THE DESK IS TOLD THIS LOT CAN TAKE (designSigFits): the landmark forms
 * that suit its footprint at this height with the player's steps (or `no:` and
 * what is in a form's way, landmarkBar), the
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
  const floors = it.floors && it.floors > 0 ? it.floors : levels;
  const lotNow = JSON.stringify([ring, fam, variant, L.seed]);
  const fitsNow = !checkLandmarks ? [] : SIGNATURE_FORMS.map((f) => {
    const stands = (n: number, stack?: StackTier[]) => !!signaturePlan(ring, n * 3.55, fam, k, f.key, { seed: L.seed, variant, dry: true, stack });
    const bar = landmarkBar(f, ring, floors, lotNow, stands) ?? ((d?.stack?.length ?? 0) > 1 && !stands(floors, d!.stack) ? "steps" : null);
    return bar ? `no:${f.key}:${bar}` : (f.key as string);
  });
  const tiers = formKey ? formTiers({ bbl: it.bbl, footprint: ring, lotRing: lot, hM: h, year, klass: it.cls, form: formKey, stack: d?.stack }) : null;
  // columns and arcades set the ground floor back 3 m on every side, and leave it a usable room (4 m, 32 sm)
  const ground = (tiers?.filter((t) => t.base < 0.5).map((t) => t.ring as P2[]) ?? []);
  if ((ground.length ? ground : [ring]).some((r) => r.some(([x, y], i) => {
    const [a, b] = r[(i + 1) % r.length], w = Math.hypot(a - x, b - y);
    if (w < 0.01) return false;
    const off = r.map(([u, v]) => ((v - y) * (a - x) - (u - x) * (b - y)) / w), deep = Math.max(...off) - Math.min(...off);
    return deep < 9.99 || (r.length === 4 && Math.abs(w * deep - Math.abs(ringArea(r))) < 0.01 && (w - 6) * (deep - 6) < 32);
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
