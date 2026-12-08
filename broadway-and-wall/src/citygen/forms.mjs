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
//
// EVERY FORM STANDS ON THE SCHEME'S FOOTPRINT, so `retained` is never above 1.
// The footprint is the coverage the scheme is zoned, priced and built on, and
// that limit holds at grade as on every floor above it (proforma.ts
// MAX_COVERAGE: one plate carried the full height, the limit the land
// residual reads too). See onFootprint for the two families that broke it.
import { massingStack, tierStands } from "./massing.mjs";
import { polygonArea, centroid, insetConvex, insetRingPerp, isConvex, longestEdgeAngle, extentAlong } from "./geom.mjs";

export const PLAYER_FORMS = [
  { key: "base", family: "base", name: "Tower on a base", blurb: "a base on the whole footprint with a slimmer tower set back above it", minFloors: 10 },
  { key: "step", family: "step", name: "Contextual setback", blurb: "a street wall to the cornice line, the upper floors set back behind it", minFloors: 7 },
  { key: "cake", family: "cake", name: "Setbacks (wedding cake)", blurb: "steps back as it rises under the sky exposure plane; terraces on every step", minFloors: 10 },
  { key: "terrace", family: "terrace", name: "Penthouse terraces", blurb: "the top floors pulled in for terraced penthouses", minFloors: 7 },
  { key: "courtyard", family: "courtyard", name: "Courtyard", blurb: "wings round a garden court: light for every flat, less floor area", minFloors: 3 },
  { key: "lightcourt", family: "lightcourt", name: "U-plan (light court)", blurb: "a court open to the rear: every room on a window", minFloors: 4 },
  { key: "podium", family: "podium", name: "Podium and tower", blurb: "a podium on the whole footprint, the tower set back above it", minFloors: 15 },
  { key: "retail base", family: "retail base", name: "Retail base", blurb: "a shop base on the whole footprint; the floors above set back from it", minFloors: 4 },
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
 * THE SCHEME'S FOOTPRINT ON ITS LOT: the deed's outline drawn in about
 * `centre` (the average corner where none is given) until it covers `cov` of
 * the lot, which is the coverage the pro forma prices; area goes as the
 * square. One construction for the building on the map (RealCity buildItem),
 * the desk's measure of it (formsOn, stackOn) and the test that holds the two
 * to the zoning outline (test/build-studio.mjs). Never quite the whole lot,
 * and 0.82 across where no coverage is given.
 */
export function schemeFootprint(lot, cov, centre) {
  let cx = 0, cy = 0;
  if (centre) [cx, cy] = centre;
  else { for (const [x, y] of lot) { cx += x; cy += y; } cx /= lot.length; cy /= lot.length; }
  const B = cov > 0 ? Math.min(0.97, Math.sqrt(cov)) : 0.82;
  return lot.map(([x, y]) => [cx + (x - cx) * B, cy + (y - cy) * B]);
}

const areaOf = (r) => Math.abs(polygonArea([r]));

/**
 * THE TWO FAMILIES THAT OVERSAIL THE FOOTPRINT. In the generated city a
 * retail base or a podium runs out toward the lot line under a building that
 * stands on the footprint (massing.mjs). A player's scheme cannot: its
 * footprint is the coverage it bought, and the coverage limit holds at grade
 * (see the head of this file). Drawn the city's way, the base was floor area
 * on the map that the pro forma did not build, let or charge for, and it
 * measured `retained` above 1, which the engine clamped back to the block.
 * Measured 2026-12-08 on the reference town's 381 vacant lots, every use and
 * height the desk allows: all 10,527 offers of these two forms, of 62,666
 * form offers in all, up to 1.75 (the base counted twice where the building
 * passes through it).
 *
 * So a player's base stands on the footprint, and the floors above it keep
 * the share of it that the city's own building of the family keeps of its
 * base on this lot (footprint to base, by area): the same composition, drawn
 * at the size the coverage allows. The base is as high as the city draws it.
 * The floors above are the footprint moved in on every side (stepIn) until
 * they keep that share. Null where the city's base is no wider than its
 * building, where the setback would be under a foot (a ledge, not a form),
 * or where the floors above are not a floor anybody builds (STACK_MIN_SF,
 * massing.mjs tierStands).
 */
const OVERSAIL = new Set(["retail base", "podium"]);
function onFootprint(city, footprint, hM, klass) {
  const base = city.tiers[0];
  const a = areaOf(footprint), keep = a * (a / areaOf(base.ring));
  if (!(keep < a) || hM - base.top < 0.6) return null;
  // the deepest setback that still keeps the share (area falls as the ring moves in)
  let lo = 0, hi = Math.sqrt(a) / 2, upper = null;
  for (let i = 0; i < 16; i++) {
    const m = (lo + hi) / 2, r = stepIn(footprint, m);
    if (r && areaOf(r) >= keep) { lo = m; upper = r; } else hi = m;
  }
  if (!upper || lo < FT || sfOf(upper) < STACK_MIN_SF) return null;
  const tiers = [{ ring: footprint, base: 0, top: base.top }, { ring: upper, base: base.top, top: hM }];
  return tiers.every((t) => tierStands(t, klass)) ? tiers : null;
}

/**
 * EVERY STOREY STANDS ON THE FOOTPRINT. A few of the city's families move a
 * plate off the one below it (the shifted stack and the jenga stack slide
 * theirs, the twisting tower turns its), and an inset of a lot with a
 * re-entrant corner can bevel a hand's width outward. In the city that is a
 * building leaning over its own yard. On a player's scheme the plate left the
 * coverage it was sold, and often the lot: measured 2026-12-08 on the
 * reference town's 381 vacant lots, 6,071 of 56,740 form offers had a storey
 * outside the footprint and 1,781 one past the lot line (the twisting tower
 * by up to 10.9 m, over the neighbour).
 *
 * A tier that leaves the footprint is slid back onto it, which is as far as
 * the footprint lets a plate slide; one too big to stand on it however it is
 * placed (a plate turned across an oblong lot) is drawn smaller about its own
 * middle until it does, which is the plate that can turn there. The form is
 * refused where that leaves a floor nobody builds (STACK_MIN_SF, massing.mjs
 * tierStands). Corners are tested, which is the whole answer on a convex
 * footprint; 5 cm of slack is the arithmetic's.
 */
const ON_M = 0.05;
const stands = (footprint, ring) => ring.every((p) => inside(footprint, p) || edgeDist(footprint, p) <= ON_M);
/** The nearest point of ring's outline to p. */
function nearestOn(ring, p) {
  let best = null, bd = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}
/** ring slid the least way that puts every corner on the footprint, or null where no slide does. */
function slidOn(footprint, ring) {
  let r = ring;
  for (let i = 0; i < 24; i++) {
    let worst = null, wd = ON_M * 0.5;
    for (const p of r) {
      if (inside(footprint, p)) continue;
      const q = nearestOn(footprint, p), d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d > wd) { wd = d; worst = [q[0] - p[0], q[1] - p[1]]; }
    }
    if (!worst) return r;
    r = r.map(([x, y]) => [x + worst[0], y + worst[1]]);
  }
  return stands(footprint, r) ? r : null;
}
function heldIn(tiers, footprint, klass) {
  if (tiers.every((t) => t.ring === footprint || stands(footprint, t.ring))) return tiers;
  const out = [];
  for (const t of tiers) {
    if (t.ring === footprint || stands(footprint, t.ring)) { out.push(t); continue; }
    let ring = slidOn(footprint, t.ring);
    if (!ring) {
      // too big to stand here: smaller about its own middle (put on the footprint first), the largest that does
      const [mx, my] = centroid(t.ring);
      const c = inside(footprint, [mx, my]) ? [mx, my] : centroid(footprint);
      const at = (k) => t.ring.map(([x, y]) => [c[0] + (x - mx) * k, c[1] + (y - my) * k]);
      let lo = 0, hi = 1;
      for (let i = 0; i < 14; i++) { const k = (lo + hi) / 2; if (slidOn(footprint, at(k))) lo = k; else hi = k; }
      ring = lo > 0 ? slidOn(footprint, at(lo)) : null;
    }
    if (!ring || (sfOf(ring) < STACK_MIN_SF && sfOf(t.ring) >= STACK_MIN_SF)) return null;
    const held = { ...t, ring };
    if (!tierStands(held, klass)) return null;
    out.push(held);
  }
  return out;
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
  const tiers = OVERSAIL.has(f.family) ? onFootprint(r, footprint, hM, klass) : heldIn(r.tiers, footprint, klass);
  if (!tiers) return null;
  // the player's own steps on the form's own tiers (applyStack)
  return stack && stack.length > 1 ? applyStack(tiers, hM, stack)?.tiers ?? null : tiers;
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
