// BUILDING FORMS A PLAYER CAN CHOOSE (FORMS_PLAN.md). The game begins in 2000,
// under the 1961 Zoning Resolution and its 1987 contextual districts, so these
// are the forms that law lets a developer build: the street wall, the
// contextual base and setback, the sky-exposure-plane setbacks (the modern
// wedding cake), the courtyard and the U, the tower on a base or a podium,
// paired towers. Each is one of the city generator's own families
// (massing.mjs), so a player's building and the city's are drawn by one hand,
// and each refuses a lot it does not fit (massingStack returns null), which is
// what makes "which forms fit this lot" a real question with a real answer.
//
// The desk solves the form on the actual lot, and the same tiers give the two
// numbers the pro forma reads (one geometry, one answer):
//   retained  floor area kept against the plain extrusion at the same height
//             (a courtyard gives up its court, a setback its terraces)
//   skin      facade area per unit of floor area against the extrusion's (a
//             court or a setback adds wall; the exterior closure is about 15%
//             of a building's hard cost, RSMeans' closure share, so more wall
//             costs in proportion)
import { massingStack } from "./massing.mjs";
import { polygonArea, insetConvex, insetRingPerp, isConvex, longestEdgeAngle, extentAlong } from "./geom.mjs";

export const PLAYER_FORMS = [
  { key: "base", family: "base", name: "Tower on a base", blurb: "a full-lot base with a slimmer tower set back above it", minFloors: 10 },
  { key: "step", family: "step", name: "Contextual setback", blurb: "a street wall to the cornice line, the upper floors set back behind it", minFloors: 7 },
  { key: "cake", family: "cake", name: "Setbacks (wedding cake)", blurb: "steps back as it rises under the sky exposure plane; terraces on every step", minFloors: 10 },
  { key: "terrace", family: "terrace", name: "Penthouse terraces", blurb: "the top floors pulled in for terraced penthouses", minFloors: 7 },
  { key: "courtyard", family: "courtyard", name: "Courtyard", blurb: "wings round a garden court: light for every flat, less floor area", minFloors: 3 },
  { key: "lightcourt", family: "lightcourt", name: "U-plan (light court)", blurb: "a court open to the rear: every room on a window", minFloors: 4 },
  { key: "podium", family: "podium", name: "Podium and tower", blurb: "a retail podium to the lot line, a tower above it", minFloors: 15 },
  { key: "retail base", family: "retail base", name: "Retail base", blurb: "shops fill the lot at grade; the building above keeps its yard", minFloors: 4 },
  { key: "endtowers", family: "endtowers", name: "End towers", blurb: "a lower middle between two towers at the ends", minFloors: 8 },
  { key: "twins", family: "twins", name: "Twin towers", blurb: "two towers on a common base: the Central Park West type", minFloors: 20 },
  { key: "notch", family: "notch", name: "Notched slab", blurb: "a slab with its corners notched for more corner rooms", minFloors: 10 },
  { key: "telescope", family: "telescope", name: "Telescoping slab", blurb: "the plate steps in where the lift banks end", minFloors: 20 },
  // the rest of the generator's own families (massing.mjs), so a player can
  // build every shape the city builds. The corner campanile is left out: its
  // tower rises above the height the player chose, so it would add floors the
  // desk did not price.
  { key: "loft", family: "loft", name: "Loft step", blurb: "a full block with one shallow setback for the top floor", minFloors: 5 },
  { key: "crest", family: "crest", name: "Raised parapet", blurb: "a deco crest: one band of the roofline carried up past the rest", minFloors: 4 },
  { key: "dumbbell", family: "dumbbell", name: "Dumbbell", blurb: "full-depth ends and a waist notched in on both sides for air and light", minFloors: 4 },
  { key: "mech", family: "mech", name: "Mid-rise setback", blurb: "one setback half-way up, the upper floors a little narrower", minFloors: 8 },
  { key: "taper", family: "taper", name: "Taper", blurb: "two or three gentle setbacks near the top", minFloors: 10 },
  { key: "shifted", family: "shifted", name: "Shifted stack", blurb: "each block slides sideways off the one below: an overhang and a terrace at every stage", minFloors: 8 },
  { key: "zigzag", family: "zigzag", name: "Deco ziggurat", blurb: "setbacks off the street sides only, stepped to the sky exposure plane", minFloors: 12 },
  { key: "cruciform", family: "cruciform", name: "Cruciform tower", blurb: "a plus-shaped shaft on a low base: every office near a window", minFloors: 15 },
  { key: "ferriss", family: "ferriss", name: "Tower with wings", blurb: "a central tower carried up out of stepped wings", minFloors: 20 },
  { key: "chamfertaper", family: "chamfertaper", name: "Chamfered taper", blurb: "the corners cut back deeper at each stage, an octagon by the top", minFloors: 20 },
  { key: "twist", family: "twist", name: "Twisting tower", blurb: "every few floors turn on the ones below, so the corners spiral up", minFloors: 20 },
  { key: "quarter", family: "quarter", name: "Tower on a quarter", blurb: "the 1916 tower exemption: a slim shaft on a quarter of the plate, over a stepped base", minFloors: 25 },
  // plan shapes drawn for the player only (massing.mjs, owner 2026-12-08)
  { key: "lplan", family: "lplan", name: "L-plan", blurb: "a wing down the long side and one across an end, the open corner a yard", minFloors: 3 },
  { key: "tplan", family: "tplan", name: "T-plan", blurb: "a bar along the street and a stem running back from its middle", minFloors: 4 },
  { key: "hplan", family: "hplan", name: "H-plan", blurb: "two full-depth end wings joined by a narrower middle, a light court each side", minFloors: 4 },
  { key: "stepterrace", family: "stepterrace", name: "Terraced front", blurb: "a sheer back wall, the front stepping back every few floors with a garden on each step", minFloors: 5 },
  { key: "skislope", family: "skislope", name: "Ski slope", blurb: "the roof steps down the long way, tall at one end and low at the other", minFloors: 8 },
  { key: "pedestal", family: "pedestal", name: "On a pedestal", blurb: "the lobby storeys pulled in under the full plate, so the building hovers", minFloors: 8 },
  { key: "jenga", family: "jenga", name: "Jenga stack", blurb: "blocks of three or four floors, each slid off the one below: all cantilevers and corner balconies", minFloors: 12 },
  { key: "slabtower", family: "slabtower", name: "Slab and tower", blurb: "a long low slab with one tower carried up at an end", minFloors: 15 },
  { key: "obelisk", family: "obelisk", name: "Tapering tower", blurb: "the plate narrows a little at every stage, leaning in on all four sides", minFloors: 20 },
  { key: "hourglass", family: "hourglass", name: "Hourglass", blurb: "the plate pinches in at the middle and swells back out at the top", minFloors: 20 },
  { key: "yplan", family: "yplan", name: "Y-plan tower", blurb: "three wings off a core, 120 degrees apart, each a little lower than the last: every flat on a window, short corridors", minFloors: 15 },
  { key: "turned", family: "turned", name: "Turned tower", blurb: "a square shaft turned 45 degrees on a street-wall podium: a prow at every corner, sun on four faces", minFloors: 15 },
];

/** A stable [0,1) draw for a lot (the form's proportions), so the desk and the city solve the same building. */
function hashU(bbl, k) {
  let h = 2166136261 ^ k;
  for (let i = 0; i < bbl.length; i++) { h ^= bbl.charCodeAt(i); h = Math.imul(h, 16777619); }
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * The tiers of `form` on a lot (rings in metres, open), or null where it does
 * not fit. `footprint` is the building's ground footprint (the lot scaled by
 * coverage), `lotRing` the deed, `hM` the height.
 */
export function formTiers({ bbl, footprint, lotRing, hM, year, klass, form, stack }) {
  if (!footprint || footprint.length < 3) return null;
  if (form === CUSTOM_FORM) return stack ? stackTiers({ footprint, hM, stack }) : null;
  const f = PLAYER_FORMS.find((x) => x.key === form);
  if (!f) return null;
  const r = massingStack({ ring: footprint, lotRing, hM, year, klass, u: (k) => hashU(bbl, k), families: [f.family] });
  if (!(r && r.tiers.length >= 2)) return null;
  // the player's own steps on the form's own tiers (applyStack)
  return stack && stack.length > 1 ? applyStack(r.tiers, hM, stack)?.tiers ?? null : r.tiers;
}

const perimeter = (ring) => ring.reduce((s, p, i) => s + Math.hypot(ring[(i + 1) % ring.length][0] - p[0], ring[(i + 1) % ring.length][1] - p[1]), 0);

/** Floor area kept and facade per floor area, each against the plain extrusion of `footprint` to `hM`. */
export function formMetrics(footprint, tiers, hM) {
  const a0 = Math.abs(polygonArea([footprint]));
  const vol0 = a0 * hM, wall0 = perimeter(footprint) * hM;
  let vol = 0, wall = 0;
  for (const t of tiers) {
    const a = Math.abs(polygonArea([t.ring]));
    vol += a * (t.top - t.base);
    wall += perimeter(t.ring) * (t.top - t.base);
  }
  // wall per unit volume, as a ratio of the extrusion's
  return { retained: vol0 > 0 ? vol / vol0 : 1, skin: vol > 0 && wall0 > 0 ? (wall / vol) / (wall0 / vol0) : 1 };
}

/** The forms that fit this lot, with their measured numbers. */
export function formsFor({ bbl, footprint, lotRing, hM, year, klass, floors }) {
  const out = [];
  for (const f of PLAYER_FORMS) {
    if (floors < f.minFloors) continue;
    const tiers = formTiers({ bbl, footprint, lotRing, hM, year, klass, form: f.key });
    if (!tiers) continue;
    out.push({ ...f, tiers, ...formMetrics(footprint, tiers, hM) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// THE PLAYER'S OWN STEPS (owner, 2026-12-08: "a system in the build desk that
// shows the shape of the building and you can edit ... the floors it steps
// back, how much they step back"; then "make sure this works with the
// applicable signature buildings and all normal applicable building shapes").
// A stack is a list of tiers from the ground up, each so many floors and
// stepped back so many feet on every side from the tier below it. It is not a
// form of its own: it steps whatever the building is. On the plain block
// (form "custom") the block is stepped; on a form (a tower on a base, a
// court...) every one of the form's tiers is stepped in by the setback of the
// floors it spans; on a landmark (RealCity.signatureTower) every volume. It is
// drawn and priced on one geometry: the tiers here are what the map draws and
// what formMetrics measures for the pro forma.

/** The form key of the plain block stepped (BuildingDesign.form). */
export const CUSTOM_FORM = "custom";
const FT = 0.3048;
/**
 * The smallest floor a step may leave: two fire stairs, a lift and a lobby to
 * reach them is a core of roughly 600-900 sf (IBC 1006/1007 two exits above
 * the second storey; a single passenger lift and its lobby), and a floor that
 * is mostly core lets nothing. 1,500 sf, the usual point-tower minimum. [K]
 * A plate that was already smaller (a landmark's spire) is not held to it.
 */
export const STACK_MIN_SF = 1500;

/** The distance from p to the nearest edge of ring. */
function edgeDist(ring, p) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return best;
}
/** Whether p is inside ring (even-odd). */
function inside(ring, p) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/**
 * An inset that went past the middle of the plate comes back looking whole (a
 * rectangle moved in past half its width on both sides is a rectangle again,
 * turned through itself twice); a true inset keeps every corner inside the old
 * ring and at least most of `m` from its walls.
 */
const trueInset = (ring, out, m) => !!out && out.every((p) => inside(ring, p) && edgeDist(ring, p) >= m * 0.6);

/** A ring moved in by `m` metres on every side (exact on a convex plan; a bevel at a sharp corner). */
export function stepIn(ring, m) {
  if (m <= 0.01) return ring;
  const out = isConvex(ring) ? insetConvex(ring, m) : insetRingPerp(ring, m);
  return trueInset(ring, out, m) ? out : null;
}

/**
 * A ring moved in by `m` metres keeping its point count (a loft's sections
 * must match): each corner along its bisector by the miter, capped at 2.5 m.
 * Null where the ring turns inside out.
 */
export function miterIn(ring, m) {
  if (m <= 0.01) return ring;
  const n = ring.length, a0 = polygonArea([ring]);
  const ccw = a0 > 0;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = ring[(i - 1 + n) % n], p1 = ring[i], p2 = ring[(i + 1) % n];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1]], e2 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    // inward normals of the two edges
    const n1 = ccw ? [-e1[1] / l1, e1[0] / l1] : [e1[1] / l1, -e1[0] / l1];
    const n2 = ccw ? [-e2[1] / l2, e2[0] / l2] : [e2[1] / l2, -e2[0] / l2];
    let bx = n1[0] + n2[0], by = n1[1] + n2[1];
    const bl = Math.hypot(bx, by);
    if (bl < 1e-6) { out.push([p1[0] + n1[0] * m, p1[1] + n1[1] * m]); continue; }
    bx /= bl; by /= bl;
    const cos = bx * n1[0] + by * n1[1];
    const k = Math.min(2.5, 1 / Math.max(0.2, cos));
    out.push([p1[0] + bx * m * k, p1[1] + by * m * k]);
  }
  const a1 = polygonArea([out]);
  return Math.sign(a1) === Math.sign(a0) && Math.abs(a1) > 1e-3 && trueInset(ring, out, m) ? out : null;
}

/**
 * The stack's bands: each tier's heights (metres, floors split evenly over
 * hM) and the setback from the ground plan (metres, summed up the stack).
 */
export function stackBands(hM, stack) {
  const total = stack.reduce((s, t) => s + t.floors, 0);
  const out = [];
  let done = 0, d = 0;
  for (const t of stack) {
    if (!(t.floors > 0)) continue;
    d += Math.max(0, t.insetFt || 0) * FT;
    out.push({ z0: (hM * done) / total, z1: (hM * (done + t.floors)) / total, d });
    done += t.floors;
  }
  return out;
}

const sfOf = (r) => Math.abs(polygonArea([r])) / (FT * FT);

/**
 * A form's tiers stepped by a stack: every tier cut where a step falls, each
 * piece moved in by the setback of its band. `bad` is the first stack tier
 * that leaves a floor too small (STACK_MIN_SF; a plate already smaller is let
 * be) or swallows one, -1 where none does; `tiers` is null unless bad is -1.
 */
export function applyStack(tiers, hM, stack) {
  const bands = stackBands(hM, stack);
  const out = [];
  let bad = -1;
  bands.forEach((b, bi) => {
    for (const t of tiers) {
      const z0 = Math.max(t.base, b.z0), z1 = Math.min(t.top, b.z1);
      if (z1 - z0 < 0.05) continue;
      const ring = stepIn(t.ring, b.d);
      if (!ring || (sfOf(ring) < STACK_MIN_SF && sfOf(t.ring) >= STACK_MIN_SF) || sfOf(ring) < sfOf(t.ring) * 0.02) { if (bad < 0) bad = bi; continue; }
      out.push({ ring, base: z0, top: z1 });
    }
  });
  return { tiers: bad < 0 && out.length ? out : null, bad };
}

/** The plain block stepped (form "custom"), or null where a step leaves no floor. */
export function stackTiers({ footprint, hM, stack }) {
  if (!footprint || footprint.length < 3) return null;
  return applyStack([{ ring: footprint, base: 0, top: hM }], hM, stack).tiers;
}

/**
 * What the desk draws, floor by floor up `floors` storeys of `tiers` (any
 * massing: a form's, a stack's, a landmark's slabs): each floor's width and
 * depth (ft) across the footprint's long way, and its plate (sf). A floor
 * with two towers is as wide as the pair.
 */
export function floorSpans(footprint, tiersOrAt, hM, floors) {
  const ang = longestEdgeAngle(footprint);
  const ringsAt = typeof tiersOrAt === "function" ? tiersOrAt : (z) => tiersOrAt.filter((t) => t.base <= z && z < t.top).map((t) => t.ring);
  const out = [];
  for (let f = 0; f < floors; f++) {
    const rs = ringsAt(((f + 0.5) * hM) / floors);
    if (!rs.length) { out.push({ wFt: 0, dFt: 0, sf: 0, lo: 0 }); continue; }
    const pts = rs.flat();
    const u = extentAlong(pts, ang), v = extentAlong(pts, ang + Math.PI / 2);
    const c = extentAlong(footprint, ang);
    out.push({ wFt: u.span / FT, dFt: v.span / FT, sf: rs.reduce((s, r) => s + sfOf(r), 0), lo: (u.lo - (c.lo + c.hi) / 2) / FT });
  }
  return out;
}

/**
 * A stack held to `floors` in all: floors added or taken go on or off the
 * top tier, and a tier taken to nothing goes.
 */
export function fitStack(stack, floors) {
  const out = stack.map((t) => ({ floors: Math.max(1, Math.round(t.floors)), insetFt: Math.max(0, Math.round(t.insetFt || 0)) }));
  if (!out.length) return [{ floors, insetFt: 0 }];
  out[0].insetFt = 0;
  let total = out.reduce((s, t) => s + t.floors, 0);
  while (total > floors && out.length) {
    const top = out[out.length - 1], cut = Math.min(top.floors - (out.length > 1 ? 0 : 1), total - floors);
    top.floors -= cut; total -= cut;
    if (top.floors <= 0) out.pop();
    if (cut <= 0) break;
  }
  if (total < floors) out[out.length - 1].floors += floors - total;
  return out;
}
