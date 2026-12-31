// CITYGEN — one generator, many cities.
//
// The rule this file exists to enforce: THE CITY HAS NO HOLES. Earlier maps
// defined each district as its own box of half-planes and hoped the boxes
// covered the land. They didn't, and every square metre they missed rendered
// as a beige void — land with no blocks, no streets, nothing.
//
// The fix is structural, not cosmetic. Districts are the LEAVES OF A BSP
// TREE: start with the whole plane, cut it with a line, cut each half again,
// and so on. Every leaf is convex (an intersection of half-planes) and the
// leaves partition the plane exactly — that is what a BSP is. Each district
// runs its own lattice across the whole plane and keeps the part inside its
// leaf. A lattice tiles the plane; the leaves tile the plane; therefore the
// clipped cells tile the plane. There is nowhere for a hole to come from.
//
// The second source of holes was obstacles. Parks and the diagonal boulevard
// used to PUSH a cell to one side of themselves, and a cell that wrapped a
// park corner had no convex answer, so a whole 200 m block got dropped. Now a
// cell is DIFFERENCED against the obstacle: for a convex obstacle with faces
// f1..fn, the pieces (outside f1), (inside f1 ∩ outside f2), ... exactly tile
// cell \ obstacle and every piece is convex. Nothing is dropped.
//
// What remains uncovered is only what should be: water, parks, and the
// boulevard — each of which draws its own surface. A rasterized coverage
// metric is computed at the end and printed, so a regression shows up as a
// number instead of as a screenshot somebody has to notice.
import { OPENING_YEAR } from "./opening.mjs";
import {
  mulberry32, makeProjection, polygonArea, ringArea, centroid,
  insetRing, insetRingPerp, clipRingHalfPlane, bboxOfRing,
  isConvex, cleanRing, splitConvex, convexHull, sharedBoundaryLength,
  longestEdgeAngle, extentAlong, pointAt,
} from "./geom.mjs";
import { buildField, traceStreets, polygonize, convexCells, simplify, natStream, ringTester } from "./natural.mjs";
import { assetClass, resolveMix, shopMix } from "./build.mjs";
import { settleCohorts, towerFloors, rentableArea } from "./stock.mjs";
import { balanceUses, recordUses } from "./demand.mjs";
import * as TM from "./maths.mjs";
import { quarterAt, centrePrice, HEIGHT_BY_LAND, HIGH_STREET_M } from "./quarters.mjs";

// --- small helpers ----------------------------------------------------------

/** A footprint's narrow width, in its own units: the short side of its minimum-area bounding rectangle (rotating calipers over the edges). */
export function narrowWidth(ring) {
  let best = Infinity, bestArea = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = TM.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, y] of ring) {
      const s = x * ux + y * uy, t = -x * uy + y * ux;
      if (s < s0) s0 = s; if (s > s1) s1 = s; if (t < t0) t0 = t; if (t > t1) t1 = t;
    }
    const area = (s1 - s0) * (t1 - t0);
    if (area < bestArea) { bestArea = area; best = Math.min(s1 - s0, t1 - t0); }
  }
  return best;
}

// A PLATE HAS TO HOLD A CORE (plan 12). A building above six storeys has a lift,
// and a lift building needs two remote stairs, the shaft and a corridor, plus a
// rentable depth either side of them. Below about ten metres across there is no
// floor left to let, which is why a 25-foot lot carries a walk-up and not a
// tower: the tall building on a narrow lot is the assembled site's job, not the
// row lot's. Above that, height is held to 4.5 times the plate's narrow side:
// the slenderness of the ordinary tall building (a 60-storey tower on a 45 m
// plate is 4.7). The pencil tower past that is a post-2005 luxury product on
// the costliest ground in the world, not the stock of a harbour city. Both
// numbers are facts about buildings, not tuning: the 10 m is the core plus a
// single-loaded floor; the 4.5 is the median slenderness of the tall building.
// The handmade Manhattan's buildings are the tax roll's own, so their limit is the
// slimmest a big frame of 2000 actually stood: the Empire State (381 m on a 57 m
// width) and the Trade Center (417 m on 63 m) are both close to 7 to 1. The roll's
// own 95th percentile past 50 floors is 9.5 (PLUTO); at that, 78 buildings pass 40
// floors instead of 63. Left at 7, the heights the owner was shown (2026-12-22).
const RECORD_SLENDER = 7;
const LIFT_MIN_PLATE_M = 10, MAX_SLENDER = 4.5, WALKUP_FLOORS = 6, STOREY_M = 3.55;
// THE STREET FLOOR TAKES THE LOT (plan 12). Coverage was drawn the same way
// for every use, 55-78% of the lot, so a downtown of shops and offices stood
// on 38% open ground: a car park's worth of bare paving behind every
// storefront. A commercial ground floor covers its lot. Zoning lets it
// (New York's commercial districts allow 100% coverage up to the first
// storey, and the rear-yard rule bites only above it), and the rent per foot
// of street floor is why it always does: what is left is a light well or a
// loading bay. Warehouses and garages cover theirs for the same reason. A
// house or an apartment building keeps the rear yard its light and air
// rules require (30 ft on a 100 ft lot, 65-75%), which the draw already
// gives. The bands are those facts; the lot's own draw places it in them.
export function streetCover(cls, coverage, lo, hi) {
  const u = Math.max(0, Math.min(1, (coverage - lo) / (hi - lo)));
  if (cls[0] === "O" || cls === "K2") return 0.86 + 0.09 * u;          // office, shop: light well or loading bay
  if (cls === "G1") return 0.90 + 0.08 * u;                             // garage: ramps inside
  if (cls === "E9" || cls[0] === "M") return 0.80 + 0.12 * u;           // warehouse, works: docks on the street side
  if (cls === "S1") return 0.78 + 0.10 * u;                             // shop under flats: full street floor, a yard above
  return coverage;                                                      // housing keeps its yard
}
// PLAN 13: A LIFT BUILDING NEEDS A LETTABLE PLATE, not just room for the lift.
// An office floor above a side core is about 8-9 m of lettable depth beside a
// 3-4 m core: 12 m across at the least, which is the 40 ft lot the side-street
// lofts and office buildings of Midtown stand on to twelve and sixteen floors.
// Flats behind a single-loaded corridor need about 11 m (the 35-40 ft lot of
// the prewar elevator apartment house). Ten metres (plan 12) let slabs stand
// on plates that hold the lift and little else. The slenderness cap below
// (MAX_SLENDER) is what stops the pencils: a 12 m plate stops near 15 floors.
// (15/12 was tried first and measured too blunt: it took the metro town's
// seven-to-nine-floor buildings from 132 to 53 and its 10-19 from 25 to 4,
// a downtown of walk-ups with almost nothing standing above them.)
const PLATE_MIN_M = { office: 12, other: 11 };
// THE LEAST OF ITS LOT A BUILDING COVERS AT GRADE (plan 14). New York has no
// lot-coverage minimum by that name, but its towers stand on bases: the
// street-wall rules of the contextual and tower-on-base districts bring the
// building out to the sidewalk, and commercial floor area has no coverage
// maximum at all, so a Manhattan lot is built over most of its area. The
// tower-in-a-plaza of the 1961 bonus is the exception, and the owner's call
// (Oct 2026) is that a thin shaft on an empty lot reads as a bug: 60%.
const MIN_COVER = 0.6;
export function plateFloors(footprint, floors, cls = "", planV = 12, slender = MAX_SLENDER) {
  if (!footprint || floors <= WALKUP_FLOORS) return floors;
  const w = narrowWidth(footprint);
  const need = planV >= 13 ? (cls[0] === "O" ? PLATE_MIN_M.office : PLATE_MIN_M.other) : LIFT_MIN_PLATE_M;
  if (w < need) return WALKUP_FLOORS;
  return Math.max(WALKUP_FLOORS, Math.min(floors, Math.floor((slender * w) / STOREY_M)));
}

// Plan 23. A local distribution shed needs an approach from a street.
// Allow a full turn for an AASHTO SU-30 single-unit truck (42 ft outside
// turning radius). This screens for local deliveries, not a tractor-trailer.
// Restrict the cut to convex geometry so a corner or notch cannot provide
// imaginary yard area or leave two disconnected halves of a building.
export function freightPlate(lot, building, street) {
  if (!isConvex(lot) || !isConvex(building)) return null;
  const court = 2 * 42 * 0.3048;
  let best = null, area = 0;
  const sign = Math.sign(ringArea(lot));
  for (let i = 0; i < lot.length; i++) {
    const a = lot[i], b = lot[(i + 1) % lot.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = TM.hypot(dx, dy);
    if (len < court) continue;
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    if (distToRing([x, y], street) > 0.35) continue; // same party-line test as the frame
    const nx = sign * dy / len, ny = -sign * dx / len;
    if (![-0.5, 0.5].every(t => inRing([x + court * (t * dx / len - nx),
                                       y + court * (t * dy / len - ny)], lot))) continue;
    const fp = clipRingHalfPlane(building, nx, ny, nx * x + ny * y - court);
    if (!fp || narrowWidth(fp) < PLATE_MIN_M.other) continue;
    const m2 = polygonArea([fp]);
    if (m2 > area) { best = fp; area = m2; }
  }
  return best;
}

const TAU_ = Math.PI * 2;

export function chaikin(ring, iterations) {
  let r = ring;
  for (let it = 0; it < iterations; it++) {
    const out = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
      out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    r = out;
  }
  return r;
}

// A coastline that isn't a hand-drawn ellipse. Each control edge is split at
// its midpoint and the midpoint pushed off the chord by a seeded amount, twice
// — the same subdivision-with-displacement that makes a fractal coast, kept
// shallow enough that the inward offset for the esplanade never folds on
// itself. Chaikin then rounds what's left, so the result reads as headlands
// and coves rather than as a polygon.
export function crinkle(ring, rand, amp) {
  let r = ring;
  for (let pass = 0; pass < 2; pass++) {
    const a = amp / (pass + 1);
    const out = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      out.push(p);
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const len = TM.hypot(dx, dy) || 1;
      if (len < 70) continue;
      const off = (rand() * 2 - 1) * Math.min(a, len * 0.22);
      out.push([p[0] + dx / 2 - (dy / len) * off, p[1] + dy / 2 + (dx / len) * off]);
    }
    r = out;
  }
  return r;
}

export function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** True when two rings share a point or one sits inside the other. */
function ringsOverlap(a, b) {
  if (!a || !b || a.length < 3 || b.length < 3) return false;
  const [ax0, ay0, ax1, ay1] = bboxOfRing(a);
  const [bx0, by0, bx1, by1] = bboxOfRing(b);
  if (ax1 < bx0 || bx1 < ax0 || ay1 < by0 || by1 < ay0) return false;
  if (inRing(centroid(a), b) || inRing(centroid(b), a)) return true;
  for (const p of a) if (inRing(p, b)) return true;
  for (const p of b) if (inRing(p, a)) return true;
  return false;
}

/** Water rings as GeoJSON holes of `outer`, opposite winding so earcut cannot span the wet. */
function waterHolesLL(outer, waters, toLL) {
  if (!outer || outer.length < 3) return [];
  const outerCcw = ringArea(outer) > 0;
  const holes = [];
  for (const w of waters) {
    if (!ringsOverlap(outer, w)) continue;
    const hole = (ringArea(w) > 0) === outerCcw ? w.slice().reverse() : w;
    holes.push([...hole.map(toLL), toLL(hole[0])]);
  }
  return holes;
}

// Exported for island.mjs, which has to ask "is this core / park / station on
// dry ground" against THE SAME inset ring the generator builds its blocks from.
// Answering it with a private copy of this would be a second opinion, and two
// answers to one question is how a station ends up in the water.
export function offsetInward(ring, d) {
  const c = centroid(ring);
  return ring.map((p, i) => {
    const a = ring[(i - 1 + ring.length) % ring.length];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = TM.hypot(dx, dy) || 1;
    let nx = -dy / len, ny = dx / len;
    if ((c[0] - p[0]) * nx + (c[1] - p[1]) * ny < 0) { nx = -nx; ny = -ny; }
    return [p[0] + nx * d, p[1] + ny * d];
  });
}

// A rotated rectangle, in metres.
export const rect = (cx, cy, w, h, deg = 0) => {
  const t = (deg * Math.PI) / 180;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([x, y]) => [x * TM.cos(t) - y * TM.sin(t) + cx, x * TM.sin(t) + y * TM.cos(t) + cy]);
};

// The half-planes of a CONVEX ring, oriented so "inside the ring" is
// `n·p <= d` for every one of them. `grow` pushes each face outward, which is
// how a park keeps a street's width of clearance around itself.
function insideFaces(ring, grow = 0) {
  const ccw = ringArea(ring) > 0;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = TM.hypot(ex, ey) || 1;
    const ox = ccw ? ey / len : -ey / len;   // outward normal
    const oy = ccw ? -ex / len : ex / len;
    return [ox, oy, a[0] * ox + a[1] * oy + grow];
  });
}

// cell \ obstacle, as convex pieces that exactly tile the difference.
// A cell that misses the obstacle comes back whole and unsplit — the overlap
// is tested first, because the decomposition below would otherwise shred a
// perfectly good block into slivers just for sitting near a park.
function subtractConvex(cell, faces, minArea) {
  let hit = cell;
  for (const [nx, ny, d] of faces) {
    hit = hit && clipRingHalfPlane(hit, nx, ny, d);
    if (!hit) return [cell];
  }
  if (polygonArea([hit]) < 1) return [cell];

  const pieces = [];
  let rest = cell;
  for (const [nx, ny, d] of faces) {
    if (!rest) break;
    const out = cleanRing(clipRingHalfPlane(rest, -nx, -ny, -d) ?? []);
    if (out && polygonArea([out]) >= minArea) pieces.push(out);
    rest = cleanRing(clipRingHalfPlane(rest, nx, ny, d) ?? []);
  }
  // whatever `rest` still holds is inside the obstacle — the park's, not ours.
  return pieces;
}

// The inset of a convex polygon, done exactly: erode it by intersecting the
// half-planes of its own edges pushed inward. This is Minkowski erosion, and
// on a convex ring the result is always convex and always right — unlike a
// mitered vertex offset, which inverts on acute corners and hands back null.
// That failure is what left whole 170 m cells with no block on them: a
// perfectly good sliver block near a park or a district seam would come back
// as bare pavement because its sharpest corner defeated the miter.
// `dOf(edgeAngle, i)` may differ per edge — that is how avenues end up wider
// than side streets.
/**
 * Shortest distance from a point to a ring's boundary. Used to ask whether a
 * lot edge lies on the block perimeter — which is the same question as "does
 * this edge face the street, or does it face the building next door".
 */
function distToRing(p, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const L2 = ex * ex + ey * ey;
    let t = L2 > 1e-12 ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = p[0] - (a[0] + ex * t), dy = p[1] - (a[1] + ey * t);
    const d = TM.hypot(dx, dy);
    if (d < best) best = d;
  }
  return best;
}

function erode(ring, dOf) {
  const ccw = ringArea(ring) > 0;
  let r = ring;
  for (let i = 0; i < ring.length && r; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = TM.hypot(ex, ey);
    if (len < 1e-9) continue;
    const ox = ccw ? ey / len : -ey / len;   // outward normal
    const oy = ccw ? -ex / len : ex / len;
    const d = typeof dOf === "function" ? dOf(TM.atan2(ey, ex), i) : dOf;
    r = clipRingHalfPlane(r, ox, oy, a[0] * ox + a[1] * oy - d);
  }
  return r ? cleanRing(r) : null;
}

/**
 * PER-EDGE INSET THAT FOLLOWS THE SHAPE (street plan 5). `erode` clips the
 * ring by one half-plane per edge, which is exact for a convex lot and
 * destructive for any other: on an L-shaped or notched lot the half-plane of
 * an edge beside the inside corner runs straight across the lot and cuts a
 * whole wing away. Real tax lots are notched all the time (Manhattan: one lot
 * in six over 5,000 sf), and that is why opening-day buildings stood in one
 * corner of their lot behind a forecourt nobody built. This moves each edge
 * in by its own setback and re-joins neighbouring edges where their offset
 * lines meet — a mitred offset, the same shape smaller. Returns null when the
 * offset is too deep for the shape (inverted, self-crossing or outside the
 * lot), and the caller falls back to `erode`.
 */
function offsetEdges(ring, dOf) {
  const n = ring.length;
  if (n < 3) return null;
  const ccw = ringArea(ring) > 0;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = TM.hypot(ex, ey);
    if (len < 1e-9) return null;
    const nx = ccw ? -ey / len : ey / len, ny = ccw ? ex / len : -ex / len;   // inward normal
    const d = typeof dOf === "function" ? dOf(TM.atan2(ey, ex), i) : dOf;
    lines.push({ p: [a[0] + nx * d, a[1] + ny * d], u: [ex / len, ey / len] });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const L0 = lines[(i + n - 1) % n], L1 = lines[i];
    const den = L0.u[0] * L1.u[1] - L0.u[1] * L1.u[0];
    if (Math.abs(den) < 1e-6) { out.push(L1.p); continue; }          // collinear edges: no corner
    const t = ((L1.p[0] - L0.p[0]) * L1.u[1] - (L1.p[1] - L0.p[1]) * L1.u[0]) / den;
    const q = [L0.p[0] + L0.u[0] * t, L0.p[1] + L0.u[1] * t];
    // a mitre past four times the setback at a needle corner is a spike
    if (TM.hypot(q[0] - ring[i][0], q[1] - ring[i][1]) > 40) return null;
    out.push(q);
  }
  const a1 = ringArea(out), a0 = ringArea(ring);
  if (Math.sign(a1) !== Math.sign(a0) || Math.abs(a1) < Math.abs(a0) * 0.05 || Math.abs(a1) > Math.abs(a0)) return null;
  for (const v of out) if (!inRing(v, ring) && distToRing(v, ring) > 0.05) return null;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const p1 = out[i], p2 = out[(i + 1) % n], p3 = out[j], p4 = out[(j + 1) % n];
    const d1 = (p4[0] - p3[0]) * (p1[1] - p3[1]) - (p4[1] - p3[1]) * (p1[0] - p3[0]);
    const d2 = (p4[0] - p3[0]) * (p2[1] - p3[1]) - (p4[1] - p3[1]) * (p2[0] - p3[0]);
    const d3 = (p2[0] - p1[0]) * (p3[1] - p1[1]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
    const d4 = (p2[0] - p1[0]) * (p4[1] - p1[1]) - (p2[1] - p1[1]) * (p4[0] - p1[0]);
    if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return null;
  }
  return out;
}

function dilateConvex(ring, d) {
  const ccw = ringArea(ring) > 0;
  const [x0, y0, x1, y1] = bboxOfRing(ring);
  const m = d + 10;
  let r = [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]];
  for (let i = 0; i < ring.length && r; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = TM.hypot(ex, ey);
    if (len < 1e-9) continue;
    const ox = ccw ? ey / len : -ey / len;
    const oy = ccw ? -ex / len : ex / len;
    r = clipRingHalfPlane(r, ox, oy, a[0] * ox + a[1] * oy + d);
  }
  return r ? cleanRing(r) : null;
}

function chamfer(ring, i, cut) {
  const n = ring.length;
  const prev = ring[(i - 1 + n) % n], cur = ring[i], nxt = ring[(i + 1) % n];
  const p1 = [cur[0] + (prev[0] - cur[0]) * cut, cur[1] + (prev[1] - cur[1]) * cut];
  const p2 = [cur[0] + (nxt[0] - cur[0]) * cut, cur[1] + (nxt[1] - cur[1]) * cut];
  return cleanRing(ring.flatMap((pt, j) => (j === i ? [p1, p2] : [pt])));
}

// --- district flavors -------------------------------------------------------
// A config names a flavor instead of restating twenty numbers. The flavor is
// the economics of the neighbourhood: how finely it plats, how much you may
// build, how much of it is still empty, and whether a tower is thinkable.
// HOW MUCH OF THE CITY IS STILL A HOLE IN THE GROUND.
//
// These were 0.52 to 0.74, which after the edge multiplier left HALF the city
// as vacant lots and the industrial fringe about three-quarters empty. That is
// not a settled harbour town of the present day, it is a frontier survey — and
// it is why whole districts read as a paved grid with a few buildings dropped
// on it however carefully the ground was shaded.
//
// A real city of this age and size runs maybe a tenth vacant, concentrated on
// the industrial edge. These sit deliberately above that, because unbuilt land
// is the game's entire surface and a player needs sites to buy — but at
// roughly a third rather than a half, which is the difference between a city
// with gaps in it and a gap with a city in it.
// Plan 10's tower roll on Manhattan's business cores (see MANHATTAN'S CORES
// ARE ASSEMBLED FOR TOWERS): the weight a big site adds, the cap, and the
// top of the tower's heat-driven height spread.
// Calibrated against MapPLUTO below Chambers Street, pre-2000 stock.
const TOWER_P_CORE_SITE = 0.16;
const TOWER_P_CORE_CAP = 0.70;
const TOWER_H_CORE = 29;
export const FLAVOR = {
  // `assemble` is how hard the twentieth century bought this district up and
  // threw the lots together. Downtown hardest, row housing barely at all.
  core:       { lot: [380, 1050, 170, 32, 7],  far: 15, vac: 0.26, towerGate: 1.0,  maxFloors: 99, assemble: 1.30, matGain: 1.00, yr: [1925, 1960, 0.30, 1960, OPENING_YEAR], massAspect: 0.88, heightSpread: 1.05 },
  old:        { lot: [320, 1050, 150, 27, 14], far: 12, vac: 0.26, towerGate: 0.5,  maxFloors: 14, assemble: 0.85, matGain: 0.72, yr: [1885, 1945, 0.70, 1950, 1990], massAspect: 0.95, heightSpread: 0.85 },
  resi:       { lot: [400, 900, 180, 26, 6],   far: 7,  vac: 0.32, towerGate: 0.03, maxFloors: 7,  assemble: 0.40, matGain: 0.26, yr: [1900, 1950, 0.60, 1955, 1995], massAspect: 1.0, heightSpread: 0.75 },
  industrial: { lot: [800, 2300, 340, 46, 5],  far: 6,  vac: 0.40, towerGate: 0.0,  maxFloors: 5,  assemble: 1.05, matGain: 0.10, yr: [1915, 1978, 1.00, 1915, 1978], massAspect: 1.38, heightSpread: 0.45 },
  modern:     { lot: [430, 1250, 195, 36, 6],  far: 13, vac: 0.42, towerGate: 0.12, maxFloors: 40, assemble: 1.00, matGain: 0.88, yr: [1972, OPENING_YEAR, 1.00, 1972, OPENING_YEAR], massAspect: 0.92, heightSpread: 1.0 },
};

// WHAT GETS BUILT WHERE.
//
// The old weights put 39% of every building in the city into offices and left
// FOURTEEN industrial buildings standing in a working port. Both are wrong in
// the same direction: this is a harbour town, not a central business district
// with a marina. A city like this is mostly places to live, with shops at the
// bottom of them, a compact office core, and a real working waterfront.
//
// Roughly where these land now: housing around three-fifths, retail a sixth,
// offices an eighth, industry a tenth. The office core is still a core — it is
// concentrated in the districts whose flavour is `core` and `modern` rather
// than smeared across the whole map.
//
// AND WITHIN A DISTRICT, THE SHOPS GO WHERE THE PEOPLE WALK PAST. This used
// to draw a class per lot i.i.d., so a district's retail landed salt-and-
// pepper: a shop in the middle of a block interior, flats holding down the
// boulevard corner. Real retail is a FRONTAGE phenomenon — it concentrates on
// the corridors and the corners, one lot deep, because a shop with no passing
// trade is a storeroom. So each lot's single draw is read against a ladder
// whose retail rung widens with frontage and whose office rung widens with
// heat, and the quiet mid-block absorbs the difference in housing — which is
// what actually fills the middle of a real block.
//
// `site.corrM` is the lot's distance to the nearest seam or boulevard
// reservation; the 45 m decay is a lot-and-a-half of Manhattan depth (100 ft
// lot = 30 m), because avenue retail is one lot deep and dead by the second.
// The corner bonus and the centering constants are calibrated on the 12-seed
// sweep so the CITYWIDE mix barely moves (resolved: retail 11.7% -> 12.6%,
// office 15.7% -> 17.0%, multifamily 30.4% -> 28.3%) while the corridor lots
// go from the citywide mix to 23.7% retail — the same shops, gathered onto
// the streets that can carry them.
function classFor(flavor, heat, rand, site) {
  // ONE draw, always. The ladder reweights this single uniform per lot;
  // adding a second draw here would reroll the whole downstream town.
  const r = rand();
  const front = site
    ? TM.exp(-(site.corrM ?? 9999) / 45) + (site.corner ? 0.35 : 0) + (site.high ? 0.35 : 0)   // (a shopping street is worth a corner)
    : 0.33; // the sweep's mean frontage score, so a siteless call is neutral
  // THE FRONTAGE BOOST IS FOR SHOPFRONTS, NOT CITY BLOCKS (plan 10). On the
  // real Manhattan plat nearly every lot is within a few metres of Broadway
  // or an avenue, so the corridor multiplier ran K2 — a one- or two-storey
  // retail building — up to 2.8x, and 40 of the 177 lots over 20,000 sf
  // below Chambers came out as single-storey shops. A site that size on a
  // real avenue is an office building or a tower with shops in its base; it
  // keeps K2 only at the ladder's own weight, unboosted.
  const mK = site?.bigSite ? 1 : Math.min(2.8, 0.30 + 2.10 * front);
  const mO = 0.70 + 0.60 * heat;
  // Widths below multipliers are exactly the old thresholds. "O*" resolves by
  // heat: a hot office lot is a newer, bigger building.
  const ladder = (entries) => {
    let boosted = 0, plain = 0;
    const scaled = entries.map(([cls, w]) => {
      const m = cls === "K2" ? mK : cls[0] === "O" ? mO : 1;
      const w2 = w * m;
      if (m === 1) plain += w2; else boosted += w2;
      return w2;
    });
    // Housing and sheds yield the ground the shops and offices claim, and
    // reclaim it where the multipliers fall under 1 — total mass stays 1
    // unless the boosted rungs alone exceed it, and then everything scales.
    const fill = plain > 0 ? Math.max(0, 1 - boosted) / plain : 1;
    const total = boosted + plain * fill;
    let acc = 0;
    const resolve = (cls) => (cls === "O*" ? (heat > 0.5 ? "O4" : "O3") : cls);
    for (let i = 0; i < entries.length; i++) {
      const cls = entries[i][0];
      const isB = cls === "K2" || cls[0] === "O";
      acc += (isB ? scaled[i] : scaled[i] * fill) / total;
      if (r < acc) return resolve(cls);
    }
    return resolve(entries[entries.length - 1][0]);
  };
  switch (flavor) {
    case "industrial":
      // A port district is sheds and yards. It was 56% sheds and then mostly
      // vacant, so almost none of them ever got built.
      return ladder([["G1", 0.06], ["E9", 0.74], ["K2", 0.08], ["D0", 0.08], ["S1", 0.04]]);
    case "modern":
      return ladder([["G1", 0.05], ["O4", 0.29], ["K2", 0.12], ["D0", 0.28], ["RM", 0.26]]);
    case "old":
      return ladder([["O3", 0.22], ["K2", 0.26], ["S1", 0.28], ["D0", 0.24]]);
    case "resi":
      return ladder([["D0", 0.64], ["S1", 0.18], ["K2", 0.10], ["RM", 0.08]]);
    default:
      // the Exchange: this is where the offices actually are
      return ladder([["G1", 0.04], ["O*", 0.48], ["RM", 0.18], ["K2", 0.16], ["D0", 0.14]]);
  }
}

// ---------------------------------------------------------------------------

// ------------------------------------------------------------ DENSITY PRESETS
//
// How big a town this is, as one dial. The same island, the same seed and the
// same streets read as a fishing village or a metropolis depending on four
// numbers: how hard dear ground raises the ORDINARY building (mat), how tall a
// tower roll comes out (tower), how often one fires (towerP), and where the
// landmark peak is capped (peakCap, in floors). Stock, jobs and demand indexes
// scale with what is standing so every preset stays a playable economy; the
// PRICE LEVEL does not self-normalise — `initEcon` reads citywide floor
// intensity off these parcels and opens wages, rents, costs and land from the
// Ahlfeldt–Pietrostefani density elasticities (see market.ts). A Metropolis
// is dearer than a Frontier town on the same island because the map is denser,
// not because a menu label said so.
// `vac` MULTIPLIES HOW MUCH OF THE TOWN IS STILL A HOLE IN THE GROUND, and it
// belongs on this ladder because in life it is the same ladder. A town that has
// not been built up yet is not merely shorter — it has gaps in it, whole
// blocks nobody has got to, and the industrial edge is half fields. A city that
// HAS been built up is tall AND full: the empty lots went first, which is why
// a mature downtown redevelops rather than infills.
//
// Modelling height without build-out would have made "less developed" mean a
// metropolis with its towers filed down — every lot still taken, nowhere to
// build, which is the opposite of a young town.
//
// The floor on this matters more than the ceiling: unbuilt land is the game's
// entire surface, so even the most built-out preset has to leave a player
// somewhere to go. Measured rather than assumed — `node test/buildout.mjs`
// prints the whole ladder and is where every number in these notes comes from.
//
// ---------------------------------------------------- `base`, AND WHY IT EXISTS
//
// `mat` was supposed to be the fabric dial and it could not reach the fabric.
// Measured across the seven presets on the standard island, the MEDIAN BUILDING
// was 3 or 4 floors at every single one of them — frontier and metropolis alike.
// The ladder moved the tallest building from 9 floors to 60 and left the
// ordinary building exactly where it was.
//
// The reason is in `blockDatum`: an ordinary building's height is 80% the
// block's datum, and the datum is `(rr(2, 4.6) + heat² · mat · …) · ambition`.
// That first term is a CONSTANT FLOOR that `mat` never multiplies. Drive `mat`
// to zero and the median block still comes out around three storeys, because
// three storeys is what the expression says a block is before dear ground adds
// anything to it. So "less built up" could only ever mean "same town, shorter
// towers", which is not what a young town is.
//
// `base` scales that floor. It is the storey count of an ORDINARY building
// before any land value premium — and in life that is genuinely a function of
// how old and how rich the town is. A frontier port is one and two storeys of
// timber and sheds. A working nineteenth-century town is three and four of
// brick. A capital's ordinary building is six or eight before you have looked
// at a tower. That is the gradient this column carries, and without it the
// bottom of the ladder was a metropolis with its towers filed down.
//
// THE DEFAULT MOVED, DELIBERATELY, AND IT IS THE OWNER'S CALL. There used to be
// a rule written here that an option must leave the default untouched. The
// owner has since asked for the opposite in as many words — "even in the lowest
// setting the game feels too built up... this should be applied to every level"
// — with the stated goal of watching a city go from nothing to big. So every
// rung moved, including `village`, and the economy was re-measured at every one
// of them rather than assumed to survive it. See test/buildout.mjs, which fails
// if any preset produces a town the engine cannot run.
export const DENSITY = {
  // THE BOTTOM OF THE LADDER: a survey and a harbour and not much else. Two
  // thirds of the plat is still grass, the ordinary building is a single storey,
  // and nothing anywhere is above four. This is the "from nothing" end.
  landing:    { mat: 0.06, base: 0.34, tower: 0.16, towerP: 0.10, peakCap: 4,  vac: 2.55 },
  // A town that has begun. Whole blocks nobody has got to, two-storey fabric,
  // and the tallest thing in it is a warehouse.
  frontier:   { mat: 0.13, base: 0.52, tower: 0.24, towerP: 0.20, peakCap: 7,  vac: 2.00 },
  village:    { mat: 0.25, base: 0.72, tower: 0.45, towerP: 0.50, peakCap: 14, vac: 1.42 },
  town1900:   { mat: 0.45, base: 0.84, tower: 0.60, towerP: 0.70, peakCap: 22, vac: 1.22 },
  provincial: { mat: 0.62, base: 0.92, tower: 0.75, towerP: 0.85, peakCap: 30, vac: 1.08 },
  harbour:    { mat: 0.80, base: 1.00, tower: 0.88, towerP: 0.90, peakCap: 40, vac: 0.92 },
  shipped:    { mat: 1.00, base: 1.06, tower: 1.00, towerP: 1.00, peakCap: 52, vac: 0.80 },
  capital:    { mat: 1.20, base: 1.16, tower: 1.12, towerP: 1.10, peakCap: 62, vac: 0.68 },
  metropolis: { mat: 1.45, base: 1.30, tower: 1.28, towerP: 1.25, peakCap: 75, vac: 0.54 },
  // low fabric with dramatic towers — the skyline of a town that boomed once
  spiky:      { mat: 0.50, base: 0.78, tower: 1.10, towerP: 1.15, peakCap: 48, vac: 1.20 },
};

export function generateCity(cfg) {
  // Which street plan the old quarters use: 1 = per-cell splitting (every
  // save made before plan 2 existed), 2 = streets first, 3 = streets first
  // with vacancy by settlement order (WHERE A YOUNG TOWN IS EMPTY), 4 = the
  // frontage plat (THE FRONTAGE PLAT; generated islands only), 5 = notched lots
  // inset along their own shape (offsetEdges). Read from the config
  // so a save rebuilds the exact town it was played in.
  const PLAN_V = cfg.planV ?? 3;
  // THE HANDMADE ISLAND (manhattanIsland.mjs): drawn streets and parks, with the
  // lots cut and the buildings dealt by the seed from the real neighbourhood's stock.
  const HAND = cfg.handmade ?? null;
  // DEFAULT IS `village`, chosen by eye from the eight-preset sweep. A low
  // fabric with almost nothing over sixty metres, so the town you are handed
  // in month 0 has somewhere to go — the skyline is something the campaign
  // BUILDS rather than something it inherits. Override per browser with
  // localStorage "bw:density".
  const DZ = DENSITY[cfg.density] ?? DENSITY.village;
  const rand = mulberry32(cfg.seed);
  const rr = (a, b) => a + (b - a) * rand();
  const pick = (arr) => arr[Math.floor(rand() * arr.length) % arr.length];
  const proj = makeProjection(cfg.center[0], cfg.center[1]);

  // A SURVEYED COAST IS NOT ROUGHENED. `cfg.plat` is a city baked from the
  // real cadastre (manhattan.mjs): its shoreline is the bulkhead line as the
  // city files it, and crinkling or rounding it would move it off the lots
  // that stand on it.
  const COAST_M = cfg.plat ? cfg.coast : chaikin(crinkle(cfg.coast, rand, cfg.coastAmp ?? 46), cfg.smooth ?? 1);
  const COAST = COAST_M.map(proj.toLL);
  const ESPLANADE_W = cfg.esplanade ?? 26;
  const innerRing = offsetInward(COAST_M, ESPLANADE_W);

  const landBox = bboxOfRing(COAST_M);

  const dist = (a, b) => TM.hypot(a[0] - b[0], a[1] - b[1]);
  const coreHeat = (p) => {
    let h = 0;
    for (const c of cfg.cores) h += c.w * TM.exp(-(TM.pow(dist(p, c.xy), 2)) / (2 * c.r * c.r));
    return Math.min(1, h);
  };
  // THE GRADIENT WAS STATISTICALLY TRUE AND VISUALLY FALSE. The only heat in
  // an ordinary building's height was the mat term, which tops out around two
  // floors at the default preset, while the heat-blind base term swings one
  // and a half floors either way on noise — so the inner-quarter/outer-quarter
  // floor ratio measured 1.8 and the eye saw one carpet from core to shore.
  // The density-ladder note above (Ahlfeldt–Pietrostefani) is the calibration
  // authority here: a real city's floor-area gradient falls roughly
  // exponentially with land value off the CBD, in the ORDINARY fabric, not
  // just in the towers. So dear ground now scales the base term too. The
  // coefficients are centred on the 12-seed sweep: citywide mean floors held
  // at 3.04 -> 3.08 (built floor area +1.3%, so the density ladder's read of
  // the town barely moves) while inner/outer went 1.82 -> 2.49 (median) —
  // the read of a town with a downtown rather than a carpet with flagpoles.
  const baseLift = (h) => 0.72 + 0.65 * h;

  // --- obstacles ------------------------------------------------------------
  // PARK FRONTAGE IS A STREET, NOT A KERB STRIP.
  //
  // The clearance the obstacle subtraction leaves is the carriageway that
  // rings the green. It used to be 6 m — the comment called that "a street's
  // width", but district streetW is 9–17 m and pushBlock still takes streetW/2
  // outside the obstacle on top. Measured on procedural islands (Hartford
  // Green, seed 3252): park corners sat ~12–13 m from the nearest lot, of
  // which only six were apron asphalt. At game pitch the turf and the vacant-
  // lot grass read as one field cutting through the road into the triangular
  // parcels at each corner of a rotated common — the "park overlaps parcels"
  // fault. Twelve metres is a modest two-lane frontage the eye can hold, and
  // the drawn green is then inset by PARK_KERB so apron asphalt shows as a
  // kerb rather than turf painted to the reservation line.
  const PARK_CLEAR = 12, PARK_KERB = 1.0, DIAG_CLEAR = 2, STREAM_CLEAR = 7;
  const PARKS_M = cfg.parks.map((p) => p.ring ?? rect(p.cx, p.cy, p.w, p.h, p.deg ?? 0));
  // Turf the map and the 3D lawn actually paint. Kept inside the reservation
  // so the apron ring reads as pavement, not as more park.
  // A surveyed park (`real`) is drawn to its own property line: the kerb is
  // already outside it, in the street cell round it, and its outline is not
  // convex, which `erode` assumes.
  const PARK_GREEN_M = PARKS_M.map((ring, i) => (cfg.parks[i]?.real ? ring : erode(ring, PARK_KERB) ?? ring));
  const DIAG_M = (cfg.diagonals ?? []).map((d) => rect(d.cx, d.cy, d.w, d.h, d.deg));
  const STREAMS_M = (cfg.streams ?? [])
    .filter((st) => st.paint === false || st.kind === "pond" || st.kind === "slip")
    .map((st) => st.ring)
    .filter((r) => r && r.length >= 3);
  // Painted ribbons, ponds and slips. The lot-cut reaches are excluded on
  // purpose: they are wider than the water on a bend (the straight cut plus
  // the chord deviation), and dashes, sidewalks and trees should answer to
  // the water that is actually painted, not to the surveyor's clearance.
  const WATER_M = (cfg.streams ?? [])
    .filter((st) => !st.cut)
    .map((st) => st.ring).filter((r) => r && r.length >= 3);
  const inWater = (p) => WATER_M.some((r) => inRing(p, r));
  // Box first: a surveyed city has a hundred-odd parks, and the street pass
  // asks this every eight metres of kerb. Same answer, a fraction of the tests.
  const PARK_BOX = PARKS_M.map(bboxOfRing);
  const inPark = (p) => PARKS_M.some((r, i) => {
    const b = PARK_BOX[i];
    return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && inRing(p, r);
  });
  /** Shortest distance from a point to a closed ring's boundary, in metres. */
  const ringDist = (p, ring) => {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], q = ring[(i + 1) % ring.length];
      const dx = q[0] - a[0], dy = q[1] - a[1];
      const l2 = dx * dx + dy * dy;
      let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      best = Math.min(best, TM.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    return best;
  };
  // Every obstacle is subtracted from any cell that meets it, so a cell never
  // has to be thrown away for touching one. The clearance the subtraction
  // leaves is the frontage road around the park — it has to be PAVED, or the
  // park comes ringed in a metre-wide moat of bare ground.
  const APRONS = [
    ...cfg.parks.map((p, i) => (p.ring
      ? (dilateConvex(PARKS_M[i], PARK_CLEAR) ?? PARKS_M[i])
      : rect(p.cx, p.cy, p.w + 2 * PARK_CLEAR, p.h + 2 * PARK_CLEAR, p.deg ?? 0))),
    ...(cfg.diagonals ?? []).map((d) => rect(d.cx, d.cy, d.w + 2 * DIAG_CLEAR, d.h + 2 * DIAG_CLEAR, d.deg)),
  ];
  // EVERY FACE HANDED TO THE SUBTRACTION IS A PIECE IT WILL CARVE. A round
  // green is a 28-36-gon and a pond is a 64-gon, and cutting cells with one
  // half-plane per vertex shredded every block around a circle into a radial
  // fan of sliver lots — the second face of the "weird thing at the creek".
  // A circle in a street grid is fronted the way Columbus Circle is: the
  // blocks around it end on a handful of TANGENT lines, and the ground
  // between tangent and curve is the circle's frontage road. So an obstacle
  // with more than ten vertices cuts as its circumscribed eight-tangent
  // polygon — the support plane of the ring in eight fixed bearings — and
  // only the PAINT keeps the full curve.
  const cutFaces = (ring, grow) => {
    if (ring.length <= 10) return insideFaces(ring, grow);
    const faces = [];
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const nx = TM.cos(a), ny = TM.sin(a);
      let d = -Infinity;
      for (const p of ring) { const s = p[0] * nx + p[1] * ny; if (s > d) d = s; }
      faces.push([nx, ny, d + grow]);
    }
    return faces;
  };
  const OBSTACLES = [
    ...PARKS_M.map((p) => ({ ring: p, faces: cutFaces(p, PARK_CLEAR) })),
    ...DIAG_M.map((p) => ({ ring: p, faces: insideFaces(p, DIAG_CLEAR) })),
    ...STREAMS_M.map((p) => ({ ring: p, faces: cutFaces(p, STREAM_CLEAR) })),
  ];

  // THE DOUBLE CHARGE, PAID ONCE. A cell that meets a diagonal is clipped at
  // the reservation's clearance line, DIAG_CLEAR outside the roadway — and
  // then pushBlock eroded it by streetW/2 on that edge as well, as if the
  // reservation were not already a street. Measured on the ground
  // (island.mjs:1800-1845, 21 streets over 8 islands): a seam declared at
  // 15.1 m delivered 35.6 m between building lines, a boulevard declared at
  // 25.5 m delivered 51.4 m, and paying the setback once is worth ~35 lots an
  // island (1297 -> 1332 over the 24-island sample). So an edge that lies ON a
  // diagonal's clearance line pays the DIAG_CLEAR kerb for its sidewalk and
  // nothing else — the street it fronts is the reservation itself.
  //
  // The same detection records WHERE the frontage is: [t0,t1] runs along each
  // diagonal's axis. The gaps between runs are the cross streets, and they are
  // where the apron paint is cut into roadway segments further down.
  const DIAG_AX = DIAG_M.map((ring, k) => {
    const d = cfg.diagonals[k];
    const t = (d.deg * Math.PI) / 180;
    const [bx0, by0, bx1, by1] = bboxOfRing(ring);
    return {
      cx: d.cx, cy: d.cy, ux: TM.cos(t), uy: TM.sin(t),
      halfU: d.w / 2 + DIAG_CLEAR, halfV: d.h / 2 + DIAG_CLEAR,
      bx0: bx0 - DIAG_CLEAR - 1, by0: by0 - DIAG_CLEAR - 1,
      bx1: bx1 + DIAG_CLEAR + 1, by1: by1 + DIAG_CLEAR + 1,
    };
  });
  const diagFrontage = DIAG_AX.map(() => []);
  // Which edges of this cell lie on a diagonal's clearance line? Exact within
  // float noise: the edge came out of clipRingHalfPlane against that very
  // line, so both endpoints satisfy it to ~1e-9 and 0.08 m is generous.
  const diagEdgesOf = (cell) => {
    let hit = null;
    for (let k = 0; k < DIAG_AX.length; k++) {
      const D = DIAG_AX[k];
      let near = false;
      for (const p of cell) {
        if (p[0] >= D.bx0 && p[0] <= D.bx1 && p[1] >= D.by0 && p[1] <= D.by1) { near = true; break; }
      }
      if (!near) continue;
      for (let e = 0; e < cell.length; e++) {
        const a = cell[e], b = cell[(e + 1) % cell.length];
        const va = (a[0] - D.cx) * -D.uy + (a[1] - D.cy) * D.ux;
        const vb = (b[0] - D.cx) * -D.uy + (b[1] - D.cy) * D.ux;
        // both endpoints on the same LONG clearance face; the short end faces
        // stay at full setback — a building closing a boulevard's vista fronts
        // an ordinary street, not the reservation.
        if (Math.abs(Math.abs(va) - D.halfV) > 0.08 || Math.abs(Math.abs(vb) - D.halfV) > 0.08) continue;
        if (va > 0 !== vb > 0) continue;
        const ua = (a[0] - D.cx) * D.ux + (a[1] - D.cy) * D.uy;
        const ub = (b[0] - D.cx) * D.ux + (b[1] - D.cy) * D.uy;
        if (Math.min(ua, ub) > D.halfU + 0.1 || Math.max(ua, ub) < -D.halfU - 0.1) continue;
        (hit ??= new Array(cell.length).fill(false))[e] = true;
        // kept per SIDE: a seam joins two grids whose cross streets almost
        // never align, so a break on one side is a T-junction — a real,
        // crosswalked crossing — even while the far side runs unbroken.
        diagFrontage[k].push([Math.min(ua, ub), Math.max(ua, ub), va > 0 ? 1 : 0]);
      }
    }
    return hit;
  };
  // THE MEDIAN. A reservation wide enough to spare ground beyond two working
  // carriageways carries a planted mall between them — Commonwealth Avenue,
  // Ocean Parkway, the whole boulevard tradition is two roadways round a
  // green spine, not one sheet of asphalt. The carriageway is 9 m (Ocean
  // Parkway's own side roadway: two moving lanes and parking) and the mall
  // takes the remainder whenever that leaves at least 4 m (Park Avenue's
  // planted median is 6). Seams never qualify — a seam is a street.
  const CARRIAGE_W = 9, MEDIAN_MIN = 4;
  // NO PLANTED MEDIAN (owner, 2026-11-30): the mall read on the map as a long
  // green strip across the whole town, so every reservation is now one paved
  // roadway; the allee falls back to the paired rows down its edges.
  const DIAG_MED = DIAG_AX.map(() => 0);
  void CARRIAGE_W; void MEDIAN_MIN;

  // --- the district partition ----------------------------------------------
  // Walk the BSP tree; every leaf carries the half-planes of the path that
  // reached it. Because each cut sends `n·p <= d` one way and `n·p >= d` the
  // other, the leaves are disjoint and their union is the whole plane.
  const leaves = [];
  (function walk(node, hp) {
    if (typeof node === "string") { leaves.push({ district: node, hp }); return; }
    const [nx, ny, d] = node.cut;
    walk(node.neg, [...hp, [nx, ny, d]]);
    walk(node.pos, [...hp, [-nx, -ny, -d]]);
  })(cfg.partition, []);

  const blocks = [];   // { ring, inset|null, district, numbered?, u?, uFifth? }
  const REJECT = {};
  const rej = (k) => { REJECT[k] = (REJECT[k] ?? 0) + 1; };

  const WARP = (() => {
    const f = Array.from({ length: 6 }, () => rr(0.0011, 0.0040));
    const p = Array.from({ length: 6 }, () => rr(0, Math.PI * 2));
    return (x, y, amp) => [
      amp * (TM.sin(x * f[0] + y * f[1] + p[0]) + 0.55 * TM.sin(y * f[2] + p[1])),
      amp * (TM.cos(y * f[3] - x * f[4] + p[2]) + 0.55 * TM.cos(x * f[5] + p[3])),
    ];
  })();

  // The shoreline, bucketed on a coarse grid so a cell only ever tests the
  // handful of segments near it rather than all six hundred.
  const SHORE_CCW = ringArea(innerRing) > 0;
  const SHORE_GRID = 120;
  const shoreBuckets = new Map();
  const skey = (gx, gy) => gx * 100000 + gy;
  for (let i = 0; i < innerRing.length; i++) {
    const a = innerRing[i], b = innerRing[(i + 1) % innerRing.length];
    const [lx, hx] = a[0] < b[0] ? [a[0], b[0]] : [b[0], a[0]];
    const [ly, hy] = a[1] < b[1] ? [a[1], b[1]] : [b[1], a[1]];
    for (let gx = Math.floor(lx / SHORE_GRID); gx <= Math.floor(hx / SHORE_GRID); gx++) {
      for (let gy = Math.floor(ly / SHORE_GRID); gy <= Math.floor(hy / SHORE_GRID); gy++) {
        const k = skey(gx, gy);
        if (!shoreBuckets.has(k)) shoreBuckets.set(k, []);
        shoreBuckets.get(k).push(i);
      }
    }
  }
  const segsCross = (p1, p2, p3, p4) => {
    const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
    return d1 > 0 !== d2 > 0 && d3 > 0 !== d4 > 0;
  };

  function clipToShore(ring, minArea) {
    // Only the shore segments that ACTUALLY RUN THROUGH THIS CELL may cut it.
    // A segment's line is infinite and a real coast is concave, so the line of
    // a segment across the bay will happily slice good dry land two hundred
    // metres inland if you let it. Requiring a genuine crossing is the whole
    // difference between a waterfront and a bare margin along it.
    const [bx0, by0, bx1, by1] = bboxOfRing(ring);
    const cand = new Set();
    for (let gx = Math.floor(bx0 / SHORE_GRID) - 1; gx <= Math.floor(bx1 / SHORE_GRID) + 1; gx++) {
      for (let gy = Math.floor(by0 / SHORE_GRID) - 1; gy <= Math.floor(by1 / SHORE_GRID) + 1; gy++) {
        for (const i of shoreBuckets.get(skey(gx, gy)) ?? []) cand.add(i);
      }
    }
    let r = ring;
    for (const i of cand) {
      if (!r) break;
      const a = innerRing[i], b = innerRing[(i + 1) % innerRing.length];
      let meets = inRing(a, ring) || inRing(b, ring);
      for (let k = 0; !meets && k < ring.length; k++) {
        meets = segsCross(a, b, ring[k], ring[(k + 1) % ring.length]);
      }
      if (!meets) continue;
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const len = TM.hypot(ex, ey) || 1;
      const ox = SHORE_CCW ? ey / len : -ey / len;   // outward (seaward)
      const oy = SHORE_CCW ? -ex / len : ex / len;
      const lim = a[0] * ox + a[1] * oy;
      r = cleanRing(clipRingHalfPlane(r, ox, oy, lim) ?? []);
      if (!r || polygonArea([r]) < minArea) return null;
    }
    return r;
  }

  // A cell, resolved into the pieces of it that are actually buildable ground.
  // Returns [] only when the cell is water, another district's, or a park.
  // KEEP is deliberately tiny. A remnant below it is smaller than a parking
  // space; anything above it is kept, and if it is too thin to carry a block
  // it still goes in as pavement. Dropping remnants is how the old generator
  // tore holes along district seams and the waterline.
  const KEEP = 40;
  function claimCell(quad, hp, minArea, landlocked = false) {
    let r = quad;
    for (const [nx, ny, d] of hp) r = r && clipRingHalfPlane(r, nx, ny, d);
    r = r && cleanRing(r);
    // no rejection tally here: every district's lattice spans the whole map,
    // so "not mine" is the normal answer, not a failure.
    if (!r || polygonArea([r]) < minArea) return [];
    // No "is this cell at sea?" pre-test. A cell that straddles a crinkled
    // shoreline can have every probe land in water and still hold real ground,
    // and throwing it out on that evidence cost the waterfront a block-deep
    // margin all the way round. The shore clip below plus the centroid test at
    // the end already decide it correctly, so let them.
    // A natural face is bounded by the shore already (`landlocked`). Cut again by the shore's edges, each run on as a
    // straight line, a block that touches the corner of a bay loses all its ground behind the far side of the bay.
    if (!landlocked) r = clipToShore(r, minArea);
    if (!r) { rej("shore"); return []; }

    let pieces = [r];
    for (const obs of OBSTACLES) {
      pieces = pieces.flatMap((pc) => subtractConvex(pc, obs.faces, minArea));
      if (!pieces.length) break;
    }
    const kept = pieces.filter((pc) => isConvex(pc) && polygonArea([pc]) >= minArea && inRing(centroid(pc), innerRing));
    if (!kept.length) rej("obstacle");
    return kept;
  }

  // Turn a claimed cell into a block. A cell too thin to carry a full setback
  // still goes in — as pavement with no block on it, which reads as a wide
  // street rather than as a hole.
  /**
   * `ways` is how a superblock gets an arterial round it and a service road
   * through it. The pieces of a split cell are eroded EDGE BY EDGE: an edge
   * that lies on the original cell's boundary is a piece of the arterial and
   * gives away half of `streetW`, and an edge that does not is an internal way
   * and gives away half of the much narrower `ways.innerW`. Without it the
   * estate paid a twenty-metre arterial on every internal line as well, which
   * took two-fifths of its ground and left it at a parcel and a half per block.
   */
  function pushBlock(cell, district, full, streetW, aveW, extra, chamferAll = 0, ways = null, halfOf = null) {
    // An edge on a diagonal's clearance line fronts that street already and
    // pays only the DIAG_CLEAR kerb — see THE DOUBLE CHARGE above.
    const diagE = diagEdgesOf(cell);
    const dEdge = (e, dflt) => (diagE && diagE[e] ? DIAG_CLEAR : dflt);
    // natural streets (natural.mjs) know each edge's street: its half-width
    let inset = (halfOf
      ? erode(cell, (_a, e) => dEdge(e, halfOf(cell, e)))
      : ways
      ? erode(cell, (_a, e) => dEdge(e, ways.onRim(e) ? streetW / 2 : ways.innerW / 2))
      : erode(cell, (_a, e) => dEdge(e, full && e % 2 === 1 ? aveW / 2 : streetW / 2)))
      ?? erode(cell, streetW / 2)
      ?? erode(cell, streetW / 3);
    // THE CHAFLÁN. Cerdà cut twenty metres off all four corners of every 113 m
    // block in the Eixample so a cart could turn and so every crossing opened
    // into a small square, and the result is the most instantly recognisable
    // street plan in Europe from the air. It is a property of the SURVEY, not
    // of the individual block, so a district that has it has it everywhere and
    // does not also take the one-corner accident below — a chamfered grid with
    // a random extra bite out of it is neither Barcelona nor anywhere else.
    if (inset && chamferAll > 0 && inset.length <= 6) {
      // Each cut turns one corner into two, so after k cuts the (k+1)th
      // original corner has slid along to index 2k. A cut that collapses the
      // ring stops the sequence rather than leaving a block chamfered on three
      // sides — half a chaflán is worse than none.
      const corners = inset.length;
      for (let k = 0; k < corners; k++) {
        const next = chamfer(inset, k * 2, chamferAll);
        if (!next || next.length !== inset.length + 1) break;
        inset = next;
      }
    } else if (inset && rand() < 0.18) {
      inset = chamfer(inset, Math.floor(rand() * inset.length), rr(0.12, 0.3)) ?? inset;
    }
    if (inset && polygonArea([inset]) < 150) inset = null;
    if (!inset) rej("no-inset");
    blocks.push({ ring: cell, inset, district, ...extra });
  }

  // --- the layout kinds -----------------------------------------------------
  //
  // WHY THERE ARE SIX OF THESE AND NOT TWO.
  //
  // For as long as there were two — a lattice and one organic blob — every
  // generated island came out the same city with different numbers: an
  // irregular quarter on the waterfront and a grid over the rest of the land,
  // with the seed moving only the pitch, the bearing and the widths inside
  // narrow bands. Wider bands would not have fixed it. What makes two real
  // cities different at street level is not the size of their blocks, it is
  // that they were laid out under different ideas about what a street is for:
  //
  //   gridiron          Philadelphia 1682, the Commissioners' Plan of 1811 —
  //                     a surveyor's instrument, sold by the lot.
  //   organic           the City of London, Boston's North End — no plan at
  //                     all, streets that are the paths people already walked.
  //   radial / baroque  Karlsruhe 1715, L'Enfant's Washington, Haussmann's
  //                     Paris — sightlines to a monument, a circus where they
  //                     meet, and blocks that widen as they go out because an
  //                     arc does.
  //   chamfered grid    Cerdà's Eixample, 1859 — 113 m blocks with 20 m cut
  //                     off every corner, on a grid that ignores the terrain.
  //   curvilinear       Olmsted's Riverside 1869 and every streetcar suburb
  //                     after it — roads that follow the contour instead of
  //                     cutting it, because the selling point was the view.
  //   superblock        the postwar estate — one arterial ring, no through
  //                     streets, and whatever informal ways the plan allowed
  //                     inside the ring.
  //
  // EVERY ONE OF THEM IS A QUAD GRID OVER A NODE FIELD, which is the whole
  // reason they can be added without reopening the hole problem this file
  // exists to close. A lattice is a grid in Cartesian (u, w); a radial plan is
  // the same grid in polar (r, theta); a garden suburb is Cartesian with the
  // lines bent by a bounded amount. In all three, four consecutive nodes bound
  // a quad, the quads tile the field exactly, the field is built to overhang
  // the island, and each of the district's leaves keeps the part that falls
  // inside it. A kind that cannot be written as such a field does not go here.
  function emitCell(quad, name, d, mine, opt, i, j) {
    /**
     * THE ESTATE'S OWN PLAN IS CUT FIRST AND CLIPPED AFTERWARDS, and the order
     * is load-bearing.
     *
     * claimCell drops a piece whose CENTROID is outside the shoreline, which is
     * the backstop that stops a block floating in a bay the shore clip could not
     * reach. On an ordinary 70 x 200 m block that costs nothing. On a 300 x 330
     * superblock it costs a hundred thousand square metres in one go, and
     * measured across sixty islands the two worst-covered — 93.1% and 94.1%
     * against a median of 98.3 — were losing four per cent of their whole land
     * area to exactly two or three of these. Splitting the grid quad into the
     * estate's slabs BEFORE claiming them means each piece is a third the size
     * and answers the shoreline question on its own, and it is also what really
     * happened: the plan was drawn over the whole site, and the part of it in
     * the water was never built.
     */
    const plan = opt.split
      ? (() => { const out = []; splitCells(quad, opt.split, opt.splitJitter ?? 12, 1500, out); return out; })()
      : [quad];
    for (const leaf of mine) {
      for (const slab of plan) {
        for (const cell of claimCell(slab, leaf.hp, KEEP)) {
          const whole = cell.length === slab.length && cell.every((p, k) => p === slab[k]);
          const ways = plan.length > 1 && opt.innerW
            ? {
              innerW: opt.innerW,
              // An edge is on the arterial when its midpoint lies on the GRID
              // QUAD's boundary — the ring road round the estate — rather than
              // on a line the split drew inside it. Half a metre of tolerance:
              // splitConvex reuses the quad's own vertices, so the only error
              // here is the arithmetic of the cut points.
              onRim: (e) => {
                const a = cell[e], b = cell[(e + 1) % cell.length];
                return distToRing([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], quad) < 0.5;
              },
            }
            : null;
          pushBlock(cell, name, whole && plan.length === 1, d.streetW, d.aveW ?? d.streetW, {
            numbered: opt.numbered ? opt.numbered(i, j) : undefined,
            u: opt.uOf ? opt.uOf(i, j) : undefined,
            uFifth: opt.uMid,
            circus: opt.circus ? 1 : undefined,
          }, opt.chamferAll ?? 0, ways);
        }
      }
    }
  }

  /**
   * A layout, emitted from its node field. `nodeAt(i, j)` returns the corner of
   * cell (i, j); indices run 0..N and 0..M inclusive, so the caller hands over
   * (N+1)x(M+1) nodes and gets N*M quads.
   */
  function emitQuads(name, d, N, M, nodeAt, opt = {}) {
    const mine = leaves.filter((l) => l.district === name);
    if (!mine.length) return;
    const node = [];
    for (let i = 0; i <= N; i++) {
      const row = [];
      for (let j = 0; j <= M; j++) row.push(nodeAt(i, j));
      node.push(row);
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const quad = cleanRing([node[i][j], node[i + 1][j], node[i + 1][j + 1], node[i][j + 1]]);
        if (!quad || quad.length !== 4 || !isConvex(quad)) { rej("degenerate"); continue; }
        emitCell(quad, name, d, mine, opt, i, j);
      }
    }
  }

  /** The district's own axes and how far the island reaches along them. */
  function frameOf(d) {
    const th = (d.bearingDeg * Math.PI) / 180;
    const A = [TM.sin(th), TM.cos(th)];
    const S = [TM.cos(th), -TM.sin(th)];
    let wMin = Infinity, wMax = -Infinity, uMin = Infinity, uMax = -Infinity;
    for (const p of COAST_M) {
      const w = p[0] * A[0] + p[1] * A[1], u = p[0] * S[0] + p[1] * S[1];
      if (w < wMin) wMin = w; if (w > wMax) wMax = w;
      if (u < uMin) uMin = u; if (u > uMax) uMax = u;
    }
    return { A, S, wMin, wMax, uMin, uMax, at: (u, w) => [u * S[0] + w * A[0], u * S[1] + w * A[1]] };
  }

  // --- lattice districts ----------------------------------------------------
  // The lattice is built ONCE per district over the whole land, then each of
  // that district's leaves keeps its share. Two leaves of the same district
  // therefore stay in register — the streets line up across the seam.
  //
  // `regular` turns off the pitch and node jitter. A paced-out colonial grid
  // wanders; a nineteenth-century engineer's grid does not, and the Eixample
  // is the extreme case — 113 m, everywhere, for a hundred and fifty blocks.
  function latticeDistrict(name, d) {
    const F = frameOf(d);
    const reg = d.regular === true;
    // pad past the coast so the lattice provably overhangs every leaf
    const wMin = F.wMin - d.stPitch * 1.5, wMax = F.wMax + d.stPitch * 1.5;
    const uMin = F.uMin - d.avePitch * 1.2, uMax = F.uMax + d.avePitch * 1.2;

    const W = [];
    for (let w = wMin; w < wMax + d.stPitch; w += d.stPitch * (reg ? 1 : rr(0.85, 1.18))) W.push(w);
    const U = [];
    for (let u = uMin; u < uMax + d.avePitch; u += d.avePitch * (reg ? 1 : rr(0.82, 1.22))) U.push(u);

    const jig = reg ? 0 : 1.8;
    const nodeAt = (i, j) => {
      const base = F.at(U[i], W[j]);
      const [dx, dy] = WARP(base[0], base[1], d.warpAmp);
      return [base[0] + dx + rr(-jig, jig), base[1] + dy + rr(-jig, jig)];
    };
    emitQuads(name, d, U.length - 1, W.length - 1, nodeAt, {
      numbered: d.numbered ? (_i, j) => j + 1 : undefined,
      uOf: (i) => (U[i] + U[i + 1]) / 2,
      uMid: (uMin + uMax) / 2,
      chamferAll: d.chamferAll ?? 0,
      split: d.superCell ? () => rr(d.superCell[0], d.superCell[1]) : undefined,
      splitJitter: d.superJitter,
      innerW: d.wayW,
    });
  }

  // --- curvilinear districts ------------------------------------------------
  //
  // The garden suburb: the same two families of lines as a lattice, bent. Each
  // avenue is displaced across the grid by e(w) and each street by d(u), so the
  // node at (i, j) is at(U[i] + e(W[j]), W[j] + d(U[i])).
  //
  // WHY THAT PARTICULAR FORM AND NOT A GENERAL WARP. Written this way, the cell
  // between four consecutive nodes has corner offsets (0,0), (du, Dd),
  // (du+De, dw+Dd), (De, dw) — a PARALLELOGRAM, whatever the displacement is
  // doing, so it is convex by construction and can never be rejected as
  // degenerate. A displacement that depended on both u and w would not be, and
  // the failures would land exactly where a curve gets interesting: as holes on
  // the tightest bends. The amplitudes are clamped below so the parallelogram
  // also never inverts (|Dd*De| < du*dw).
  function curviDistrict(name, d) {
    const F = frameOf(d);
    const wMin = F.wMin - d.stPitch * 2.2, wMax = F.wMax + d.stPitch * 2.2;
    const uMin = F.uMin - d.avePitch * 2.0, uMax = F.uMax + d.avePitch * 2.0;

    const W = [];
    for (let w = wMin; w < wMax + d.stPitch; w += d.stPitch * rr(0.9, 1.12)) W.push(w);
    const U = [];
    for (let u = uMin; u < uMax + d.avePitch; u += d.avePitch * rr(0.9, 1.12)) U.push(u);

    // Two harmonics each, so a road bends back rather than tracing one sine.
    const lamE = d.curveLen ?? 720, lamD = (d.curveLen ?? 720) * rr(1.2, 1.9);
    const phE = rr(0, TAU_), phD = rr(0, TAU_);
    // The clamp: the steepest step either displacement may take is half the
    // pitch it is stepping across, which keeps the parallelogram's cross
    // product positive with a factor of four in hand.
    const capE = (0.5 * d.avePitch * lamE) / (TAU_ * d.stPitch * 1.12);
    const capD = (0.5 * d.stPitch * lamD) / (TAU_ * d.avePitch * 1.12);
    const ampE = Math.min(d.curveAmp ?? 60, capE);
    const ampD = Math.min((d.curveAmp ?? 60) * 0.45, capD);
    const eOf = (w) => ampE * (TM.sin((TAU_ * w) / lamE + phE) + 0.34 * TM.sin((TAU_ * w) / (lamE * 0.41) + phE * 1.7));
    const dOf = (u) => ampD * (TM.cos((TAU_ * u) / lamD + phD) + 0.30 * TM.cos((TAU_ * u) / (lamD * 0.47) + phD * 2.3));

    const nodeAt = (i, j) => {
      const base = F.at(U[i] + eOf(W[j]), W[j] + dOf(U[i]));
      return [base[0] + rr(-1.4, 1.4), base[1] + rr(-1.4, 1.4)];
    };
    emitQuads(name, d, U.length - 1, W.length - 1, nodeAt, {
      uOf: (i) => (U[i] + U[i + 1]) / 2,
      uMid: (uMin + uMax) / 2,
    });
  }

  // --- radial districts -----------------------------------------------------
  //
  // Spokes from a focus and ring streets across them: Karlsruhe, L'Enfant,
  // the Étoile. The focus is a real place — a palace, a capitol, a harbour
  // mouth — so island.mjs hands one over rather than letting this invent it,
  // and when the focus is off the district's own ground what comes out is a
  // FAN converging on the water, which is the same plan seen from the side.
  //
  // THE SPOKE COUNT IS CONSTANT AND THE BLOCKS GET BIGGER OUTWARD, because
  // that is what a radial plan actually does. An arc of fixed angle is longer
  // further out, so the block on the third ring is twice the block on the
  // first — true of every radial city ever built, and the reason they all have
  // a dense middle and a coarse edge without anyone deciding it. The centre
  // disc goes down as one cell: the circus the whole plan is aimed at.
  function radialDistrict(name, d) {
    const mine = leaves.filter((l) => l.district === name);
    if (!mine.length) return;
    const F = d.focus;
    let rMax = 0;
    for (const p of COAST_M) rMax = Math.max(rMax, TM.hypot(p[0] - F[0], p[1] - F[1]));
    rMax += d.ringPitch * 2;
    // THE CIRCUS IS A RING OF BUILDINGS ROUND A ROUNDABOUT, not a disc.
    // Emitting everything inside `circusR` as one cell made a 193 m circus into
    // a single 117,000 m2 block on seed 1234567, and a block that big straddling
    // a bay has its centroid in the water — where the generator drops it, taking
    // a tenth of the district's ground with it. So the plinth in the middle is
    // the monument island, small enough to be one, and the ground between it
    // and the first ring street is the circus frontage: deep lots facing in,
    // which is what stands round the Étoile and round Karlsruhe's Schlossplatz.
    const plinth = Math.max(18, Math.min(42, (d.circusR ?? 90) * 0.22));
    const r1 = Math.max(plinth + 40, d.circusR ?? 90);
    const M = Math.max(8, Math.round(d.spokes ?? 18));
    const N = Math.max(3, 1 + Math.ceil((rMax - r1) / d.ringPitch));
    const th0 = ((d.bearingDeg ?? 0) * Math.PI) / 180;

    // The ring radii wander a little — a ring road was surveyed once and then
    // widened where the traffic was, and a set of perfectly concentric circles
    // reads as a dartboard rather than as a town.
    const R = [plinth, r1];
    for (let i = 2; i <= N; i++) R.push(R[i - 1] + d.ringPitch * rr(0.86, 1.16));
    const nodeAt = (i, j) => {
      const a = th0 + (j / M) * TAU_;
      return [F[0] + R[i] * TM.cos(a) + rr(-1.4, 1.4), F[1] + R[i] * TM.sin(a) + rr(-1.4, 1.4)];
    };
    emitQuads(name, d, N, M, nodeAt, {
      uOf: (i) => (R[i] + R[i + 1]) / 2,
      uMid: (plinth + R[N]) / 2,
    });
    // The monument island in the middle. Convex by construction (a regular
    // polygon) and the one cell in the district no lattice would ever produce.
    const island = [];
    for (let j = 0; j < M; j++) {
      const a = th0 + (j / M) * TAU_;
      island.push([F[0] + plinth * TM.cos(a), F[1] + plinth * TM.sin(a)]);
    }
    // `circus: true` — the monument island carries the monument, not tax lots.
    // The parcel loop skips it and the context pass turfs it; see THE CIRCUS
    // IS GREEN below.
    emitCell(island, name, d, mine, { uOf: () => plinth / 2, uMid: (plinth + R[N]) / 2, circus: true }, 0, 0);
  }

  // --- organic districts ----------------------------------------------------
  // The colonial quarter: recursive convex splitting from the leaf itself.
  // Splitting a convex ring by a line is an exact partition, so this fills its
  // leaf with no more gaps than the lattice does.
  function splitCells(ring, targetArea, jitterDeg, minArea, out, depth = 0) {
    const area = polygonArea([ring]);
    if (depth > 18 || area < minArea * 2 || area <= targetArea()) { out.push(ring); return; }
    const axis = longestEdgeAngle(ring);
    const across = axis + Math.PI / 2;
    const longDir = extentAlong(ring, axis).span >= extentAlong(ring, across).span ? axis : across;
    const cutDir = longDir + Math.PI / 2 + (rr(-jitterDeg, jitterDeg) * Math.PI) / 180;
    const [a, b] = splitConvex(ring, pointAt(ring, longDir, rr(0.4, 0.6)), cutDir);
    if (!a || !b || polygonArea([a]) < minArea || polygonArea([b]) < minArea) { out.push(ring); return; }
    splitCells(a, targetArea, jitterDeg, minArea, out, depth + 1);
    splitCells(b, targetArea, jitterDeg, minArea, out, depth + 1);
  }

  // STREETS FIRST, THEN BLOCKS (plan version 2). An old town is organic, but
  // its streets are not one-block stubs: a high street runs the length of the
  // quarter, the lanes off it are continuous for a few blocks, and the blocks
  // between them are rough quadrilaterals with their long side on the main
  // street. Recursive per-cell splitting (v1, kept for old saves) cut every
  // block on its own, so no street ran through a junction and the leaf edges
  // left a field of wedges and triangles.
  //
  // So: lay the long streets across the WHOLE leaf first — gently non-parallel
  // lines along its long axis, spaced about a block's depth apart — and only
  // then cut each strip crosswise at its own spacing. A long street is one
  // straight cut through every piece it crosses, so it is continuous by
  // construction; the cross streets meet it in offset T-junctions, which is
  // exactly what a London or Boston street plan does.
  function streetsFirst(seed, d, out) {
    const area = polygonArea([seed]);
    const tgt = () => rr(d.cell[0], d.cell[1]);
    if (area <= tgt() * 1.3) { out.push(seed); return; }
    // The long streets run parallel to the quarter's longest boundary street,
    // so the new lanes line up with the avenue the district fronts rather than
    // with whatever diagonal its bounding box happens to have.
    const longDir = longestEdgeAngle(seed);
    const crossDir = longDir + Math.PI / 2;
    // block depth: the short side of a 1:2 block of the target area
    const depth = Math.sqrt(((d.cell[0] + d.cell[1]) / 2) / 1.7);
    // a strip narrower than half a block's depth is a sliver, not a block
    const wide = (r) => extentAlong(r, crossDir).span >= depth * 0.55;
    const ext = extentAlong(seed, crossDir);
    let strips = [seed];
    // nearly parallel: over a long quarter even a few degrees of difference
    // between neighbours closes the strip into a wedge
    const jit = ((d.jitterDeg ?? 15) * 0.12 * Math.PI) / 180;
    for (let t = ext.lo + depth * rr(0.8, 1.2); t < ext.hi - depth * 0.6; t += depth * rr(0.85, 1.25)) {
      const pc = centroid(seed);
      const cur = pc[0] * TM.cos(crossDir) + pc[1] * TM.sin(crossDir);
      const p = [pc[0] + TM.cos(crossDir) * (t - cur), pc[1] + TM.sin(crossDir) * (t - cur)];
      const ang = longDir + rr(-jit, jit);
      const next = [];
      for (const s of strips) {
        const [a, b] = splitConvex(s, p, ang);
        if (a && b && polygonArea([a]) >= 600 && polygonArea([b]) >= 600 && wide(a) && wide(b)) next.push(a, b);
        else next.push(s);
      }
      strips = next;
    }
    // each strip cut crosswise into blocks of the target area, at its own
    // spacing and with its own small skew
    const cjit = ((d.jitterDeg ?? 15) * Math.PI) / 180;
    for (const s of strips) {
      let piece = s;
      for (let guard = 0; guard < 40 && piece; guard++) {
        const pa = polygonArea([piece]);
        const want = tgt() * 0.8;
        if (pa <= want * 1.45) { out.push(piece); piece = null; break; }
        const e = extentAlong(piece, longDir);
        const frac = Math.min(0.7, Math.max(0.04, want / pa));
        const t = e.lo + e.span * frac;
        const pc = centroid(piece);
        const cur = pc[0] * TM.cos(longDir) + pc[1] * TM.sin(longDir);
        const p = [pc[0] + TM.cos(longDir) * (t - cur), pc[1] + TM.sin(longDir) * (t - cur)];
        const [a, b] = splitConvex(piece, p, crossDir + rr(-cjit, cjit));
        if (!a || !b || polygonArea([a]) < 700 || polygonArea([b]) < 700) { out.push(piece); piece = null; break; }
        // keep the end nearer the strip's start as a block, carry on with the rest
        const ca = centroid(a), cb = centroid(b);
        const ta = ca[0] * TM.cos(longDir) + ca[1] * TM.sin(longDir);
        const tb = cb[0] * TM.cos(longDir) + cb[1] * TM.sin(longDir);
        if (ta < tb) { out.push(a); piece = b; } else { out.push(b); piece = a; }
      }
      if (piece) out.push(piece);
    }
  }

  function organicDistrict(name, d) {
    const pad = 400;
    const box = [
      [landBox[0] - pad, landBox[1] - pad], [landBox[2] + pad, landBox[1] - pad],
      [landBox[2] + pad, landBox[3] + pad], [landBox[0] - pad, landBox[3] + pad],
    ];
    for (const leaf of leaves.filter((l) => l.district === name)) {
      let seed = box;
      for (const [nx, ny, dd] of leaf.hp) seed = seed && clipRingHalfPlane(seed, nx, ny, dd);
      seed = seed && cleanRing(seed);
      if (!seed) continue;
      const cells = [];
      if (PLAN_V >= 2) streetsFirst(seed, d, cells);
      else splitCells(seed, () => rr(d.cell[0], d.cell[1]), d.jitterDeg ?? 15, 1500, cells);
      for (const c of cells) {
        for (const cell of claimCell(c, [], KEEP)) {
          let ring = cell;
          // a cut-off corner is a junction that gave way to a square; v2 keeps
          // it for one block in ten, not one in four
          if (rand() < (PLAN_V >= 2 ? 0.10 : 0.28)) ring = chamfer(ring, Math.floor(rand() * ring.length), rr(0.15, 0.32)) ?? ring;
          pushBlock(ring, name, false, d.streetW, d.streetW, {});
        }
      }
    }
  }

  // --- natural streets (natural.mjs, CITYGEN_NEXT_PLAN.md) -------------------
  //
  // One street network for the whole island, grown from the shore, the old
  // centre and the surveys, instead of one template per district. The
  // districts keep everything else they decide — flavour, lots, zoning, names —
  // and lend the field their bearing and block pitch. Its own dice salts.
  function naturalTown() {
    const S = cfg.seed >>> 0;
    const names = Object.keys(cfg.districts);
    const quarter = cfg.quarters ? quarterAt(cfg.quarters) : null;
    const leafOf = quarter ? (p) => ({ district: quarter(p) })
      : (p) => leaves.find((l) => l.hp.every(([nx, ny, d]) => nx * p[0] + ny * p[1] <= d + 1e-6));
    const pitchOf = (d) => {
      if (d.stPitch && d.avePitch) return [d.stPitch, d.avePitch];
      if (d.ringPitch) return [d.ringPitch, d.ringPitch * 1.5];
      // an organic district carries a block AREA band; a block of that area
      // at the ordinary aspect of 1.6
      const a = d.cell ? (d.cell[0] + d.cell[1]) / 2 : 9000;
      const sh = Math.sqrt(a / 1.6) + (d.streetW ?? 14);
      return [sh, sh * 1.6];
    };
    const districts = names.map((n) => {
      const d = cfg.districts[n];
      const [sp, lp] = pitchOf(d);
      return {
        name: n, bearingDeg: d.bearingDeg ?? 0, shortPitch: sp, longPitch: lp,
        old: d.flavor === "old", core: d.flavor === "core", regular: d.kind === "lattice" || d.kind === "chamfer" || d.kind === "superblock" || d.regular === true,
      };
    });
    const idx = new Map(names.map((n, i) => [n, i]));
    const pad = 200;
    const bbox = [landBox[0] - pad, landBox[1] - pad, landBox[2] + pad, landBox[3] + pad];
    // WHERE THE TOWN STARTED: the landing (makeCity, natural.mjs landingPoint)
    const founding = cfg.founding ?? cfg.cores?.[0]?.xy ?? [0, 0];
    const parkSpec = cfg.parks.map((p, i) => {
      const ring = PARKS_M[i], [x0, y0, x1, y1] = bboxOfRing(ring);
      return {
        c: centroid(ring), ang: ((p.deg ?? 0) * Math.PI) / 180,
        round: !!p.ring && p.ring.length > 10,
        dist: (q) => (inRing(q, ring) ? 0 : distToRing(q, ring)),
        // surely farther than `m`: outside the box round it by that much
        beyond: (q, m) => q[0] < x0 - m || q[0] > x1 + m || q[1] < y0 - m || q[1] > y1 + m,
      };
    });
    const creeks = (cfg.streams ?? []).filter((st) => st.kind !== "pond" && st.kind !== "slip" && !st.cut && st.ring?.length >= 3).map((st) => st.ring);
    const field = buildField({
      land: innerRing, bbox, districts,
      labelAt: (p) => { const l = leafOf(p); return l ? idx.get(l.district) : -1; },
      founding,
      // THE OLD TOWN IS A WALKING TOWN: a radius of 250-420 m — fifteen
      // minutes across on foot, the size of Boston's or New Amsterdam's first
      // century — read off the core's own reach and held to that band.
      oldR: Math.max(250, Math.min(420, 0.9 * (cfg.cores?.[0]?.r ?? 300))),
      parks: parkSpec,
      boulevards: cfg.diagonals ?? [],
      creeks,
      rand: natStream(S, 0x5a7e1d),
    });
    // a street stops at a square's frontage and at standing water
    const PARK_RES = APRONS.slice(0, cfg.parks.length);
    const STILL = (cfg.streams ?? []).filter((st) => (st.kind === "pond" || st.kind === "slip") && st.ring?.length >= 3).map((st) => st.ring);
    // (each square behind its box, a metre wide of it: a town of eighty squares asks this at every step of every street)
    const boxed = [...PARK_RES, ...STILL].map((r) => { const [x0, y0, x1, y1] = bboxOfRing(r); return { r, x0: x0 - 1, y0: y0 - 1, x1: x1 + 1, y1: y1 + 1 }; });
    const blocked = (p) => boxed.some((b) => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1 && inRing(p, b.r));
    const onLand = ringTester(innerRing);
    // fallback seeds over all the land, so no corner of it is left unreached
    const fb = [];
    for (let x = bbox[0]; x <= bbox[2]; x += 110) for (let y = bbox[1]; y <= bbox[3]; y += 110) {
      const p = [x, y];
      if (onLand(p) && !blocked(p)) fb.push({ p });
    }
    field.fallback = fb;
    const seeds = [founding, ...(cfg.cores ?? []).map((c) => c.xy)].filter((p) => inRing(p, innerRing) && !blocked(p));
    const lines = traceStreets(field, { blocked, seeds, rand: natStream(S, 0x7ace5) });
    // the graph: every street, the shore, and the frontage round each square
    const graph = lines.map((l) => ({ pts: simplify(l.pts, 0.6), cls: l.major ? "arterial" : "street" }));
    natNaming = nameStreets(lines, graph, founding, leafOf);
    graph.push({ pts: [...innerRing, innerRing[0]], cls: "shore", closed: true });
    for (const r of PARK_RES) graph.push({ pts: [...r, r[0]], cls: "park", closed: true });
    for (const r of STILL) graph.push({ pts: [...r, r[0]], cls: "park", closed: true });
    // (after the squares' own frontage, which a street along it must not rename; `closed`: it ends where it meets a street)
    if (cfg.quarters) for (const r of PARK_RES) graph.push(...squareStreets(r, lines));
    const { faces, segs } = polygonize(graph, {
      snap: 0.6, extend: (p) => 0.75 * field.sep(p, 1),
      // a face under 40% of the local block, or narrower than 30 m on average
      // (twice area over perimeter), is merged into a neighbour — a 30 m block
      // holds one row of the shallowest lot a plat sells (15 m) back to back
      small: (R, area, per) => {
        const c = centroid(R);
        return area < Math.max(1800, 0.4 * field.sep(c, 0) * field.sep(c, 1)) || (2 * area) / per < 15;
      },
    });
    // A PARTY LINE IS NOT A STREET. A face of the graph that is too concave to
    // be one convex block is cut into convex pieces (natural.mjs convexCells)
    // only because everything downstream cuts convex blocks; the cut is where
    // two pieces of ONE block meet back to back, so it pays no street. Charged
    // as a street it was a quarter of the town's roadway.
    const cells = [];
    for (const f of faces) {
      for (const cc of convexCells(f.ring, f.cls)) {
        cells.push(cc);
        cc.cls.forEach((c, i) => { if (c === null) segs.push({ a: cc.ring[i], b: cc.ring[(i + 1) % cc.ring.length], cls: "party" }); });
      }
    }
    // the street each block edge fronts, from the noded graph
    const SG = 30, sgrid = new Map();
    segs.forEach((sg, i) => {
      for (let gx = Math.floor(Math.min(sg.a[0], sg.b[0]) / SG); gx <= Math.floor(Math.max(sg.a[0], sg.b[0]) / SG); gx++) {
        for (let gy = Math.floor(Math.min(sg.a[1], sg.b[1]) / SG); gy <= Math.floor(Math.max(sg.a[1], sg.b[1]) / SG); gy++) {
          const k = gx * 100003 + gy;
          if (!sgrid.has(k)) sgrid.set(k, []);
          sgrid.get(k).push(i);
        }
      }
    });
    const clsAt = (p) => {
      const gx = Math.floor(p[0] / SG), gy = Math.floor(p[1] / SG);
      let best = 1.6, c = "street";
      for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) {
        for (const i of sgrid.get(x * 100003 + y) ?? []) {
          const sg = segs[i];
          const ex = sg.b[0] - sg.a[0], ey = sg.b[1] - sg.a[1], L2 = ex * ex + ey * ey || 1;
          let t = ((p[0] - sg.a[0]) * ex + (p[1] - sg.a[1]) * ey) / L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dd = TM.hypot(p[0] - sg.a[0] - ex * t, p[1] - sg.a[1] - ey * t);
          if (dd < best) { best = dd; c = sg.cls; }
        }
      }
      return c;
    };
    const widths = (name) => {
      const d = cfg.districts[name];
      // An estate's streetW (22-25 m) is its RING road's: in classic only the
      // superblock's rim pays it and the ways inside pay `wayW`. A natural
      // network has no rim, so its ordinary streets there take the median
      // street of the town's other districts.
      const others = Object.values(cfg.districts).filter((x) => !x.superCell).map((x) => x.streetW ?? 15).sort((a, b) => a - b);
      const sw = d.superCell && others.length ? others[Math.floor(others.length / 2)] : (d.streetW ?? 15);
      // AN ARTERIAL is the old road out of town, widened: a third again the
      // district's street, 18-30 m between building lines — calibrated on
      // the town's own avenue widths (island.mjs aveWOf, 14-34 m).
      const aw = Math.max(18, Math.min(30, Math.max(sw, d.superCell ? sw : (d.aveW ?? sw)) * 1.35));
      return { sw, aw };
    };
    if (PLAN_V >= 22) {
      // Use the noded road edges and the same building lines as the kerb cut.
      const width = new Map(names.map(n => [n, widths(n).aw]));
      for (const { a, b, cls } of segs) {
        if (cls !== "arterial") continue;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        arterialEdges.push({ line: [a, b], w: width.get(leafOf(mid)?.district) ?? 18 });
      }
    }
    for (const at of cfg.highStreets ?? []) layHighStreet(at);
    const halfOf = (name) => {
      const { sw, aw } = widths(name);
      return (cell, e) => {
        const a = cell[e], b = cell[(e + 1) % cell.length];
        const c = clsAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        return c === "party" ? 0 : c === "arterial" ? aw / 2 : sw / 2;
      };
    };
    // A NEEDLE IS NOT A BLOCK. Where two streets cross under 35 degrees the
    // block between them runs out to a point no lot can be staked on (the
    // plat's own sliver rule refuses a corner under 22 degrees, and the
    // Flatiron's 25 is the sharpest anyone built). The point is cut off square
    // by a short connector street where the block is 18 m across — one row of
    // the shallowest lot a plat sells, plus its kerb — and the tip is paved as
    // a traffic island, as every gridded city paves its acute gores.
    const TIP_DEG = 45, TIP_W = 18;
    function squareTips(cell) {
      let ring = cell;
      const tips = [];
      for (let k = 0; k < 4; k++) {
        const n = ring.length;
        let at = -1, worst = (TIP_DEG * Math.PI) / 180;
        for (let i = 0; i < n; i++) {
          const a = ring[(i + n - 1) % n], b = ring[i], c = ring[(i + 1) % n];
          const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
          const l1 = TM.hypot(v1[0], v1[1]), l2 = TM.hypot(v2[0], v2[1]);
          if (l1 < 1e-6 || l2 < 1e-6) continue;
          const ang = TM.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2))));
          if (ang < worst) { worst = ang; at = i; }
        }
        if (at < 0) break;
        const a = ring[(at + n - 1) % n], b = ring[at], c = ring[(at + 1) % n];
        const u1 = [a[0] - b[0], a[1] - b[1]], u2 = [c[0] - b[0], c[1] - b[1]];
        const L1 = TM.hypot(u1[0], u1[1]), L2 = TM.hypot(u2[0], u2[1]);
        const bis = [u1[0] / L1 + u2[0] / L2, u1[1] / L1 + u2[1] / L2];
        const bl = TM.hypot(bis[0], bis[1]);
        const dir = [bis[0] / bl, bis[1] / bl];
        const t = TIP_W / (2 * TM.tan(worst / 2));
        const lim = dir[0] * b[0] + dir[1] * b[1] + t;
        const keep = clipRingHalfPlane(ring, -dir[0], -dir[1], -lim);
        const tip = clipRingHalfPlane(ring, dir[0], dir[1], lim);
        const kc = keep && cleanRing(keep), tc = tip && cleanRing(tip);
        // nothing worth keeping behind the tip: the whole sliver is the island
        if (!kc || !tc || polygonArea([kc]) < 400) return [{ ring, gore: 1 }, ...tips];
        tips.push({ ring: tc, gore: 1 });
        ring = kc;
      }
      return [ring, ...tips];
    }
    let nCells = 0;
    // a face of the graph that is the sea or a square is not a block; asked
    // of each convex piece, since a bent face's centroid can sit outside it
    {
      for (const cc of cells) {
        const ring = cleanRing(cc.ring);
        if (!ring || !isConvex(ring)) continue;
        const c0 = centroid(ring);
        if (!inRing(c0, innerRing) || PARK_RES.some((r) => inRing(c0, r)) || STILL.some((r) => inRing(c0, r))) continue;
        // a face the streets left too big is cut by streets of its own, at
        // the block size of the ground it stands on
        const mid = centroid(ring);
        // an estate district is cut to its own slab size (island.mjs superCell)
        const sc = cfg.districts[leafOf(mid)?.district]?.superCell;
        const tgt = sc ? (sc[0] + sc[1]) / 2 : field.sep(mid, 0) * field.sep(mid, 1);
        const parts = [];
        if (polygonArea([ring]) > 1.7 * tgt) splitCells(ring, () => tgt, 6, 1500, parts);
        else parts.push(ring);
        for (const part of parts) {
          const leaf = leafOf(centroid(part));
          const name = leaf?.district ?? names[0];
          for (const cell of claimCell(part, [], KEEP, !!cfg.quarters).flatMap(squareTips)) {
            if (cell.gore) {
              // the tip a short connector cut off: a paved traffic island
              pushBlock(cell.ring, name, false, cfg.districts[name].streetW, cfg.districts[name].streetW, { gore: 1 }, 0, null, halfOf(name));
              continue;
            }
            const hOf = halfOf(name);
            pushBlock(cell, name, false, cfg.districts[name].streetW, cfg.districts[name].streetW, {}, 0, null, hOf);
            nCells++;
            // HALF A BLOCK HAS ONE ROW. A piece whose long side is a party line
            // is the front half of a block whose back half is the next piece:
            // its lots run the full depth from the street to that line, not
            // two rows back to back (which halved every lot on it).
            const b = blocks[blocks.length - 1];
            // unequal half-streets can collapse a short edge of the inset into
            // a new point: square that off too (the tip is just more roadway)
            if (b.inset) {
              const sq = squareTips(b.inset);
              if (sq[0].gore) b.gore = 1;
              else b.inset = sq[0];
            }
            const fr = b.inset && blockFrame(b.inset);
            if (fr) {
              for (let e = 0; e < cell.length; e++) {
                if (hOf(cell, e) !== 0) continue;
                const a = cell[e], q = cell[(e + 1) % cell.length];
                const L = TM.hypot(q[0] - a[0], q[1] - a[1]);
                const off = Math.abs(TM.sin(TM.atan2(q[1] - a[1], q[0] - a[0]) - fr.axis));
                if (L > 0.4 * fr.L && off < 0.42) { b.oneRow = 1; break; }
              }
            }
          }
        }
      }
    }
    naturalStats = { lines: lines.length, arterials: lines.filter((l) => l.major).length, faces: faces.length, cells: nCells };
    // a debugging hook for tools that draw the raw network (no effect on the town)
    if (globalThis.__natDebug) globalThis.__natDebug({ lines, founding, innerRing, parks: PARK_RES, field, blocks });
  }
  const arterialEdges = [];
  const highStreets = [];      // each neighbourhood's shopping street, as the pieces of avenue it runs along
  let naturalStats = null;
  let natNaming = null;

  // ONE STREET, ONE NAME, END TO END. A natural town's streets are traced
  // lines, so each is named once: the arterials — the old roads out of town —
  // take the island's avenue names, longest first; every other street takes a
  // name from the pool of the district its middle runs through, longest
  // first, and a name is never used twice in the town. Its own salt.
  /**
   * A NEIGHBOURHOOD'S SHOPPING STREET (quarters.mjs): the avenue nearest its middle, a short walk either way. From the
   * nearest piece of avenue it follows the street on from end to end, taking the piece that runs straightest ahead.
   */
  function layHighStreet(at) {
    const mid = ({ line: [a, b] }) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let e0 = null, bd = 260;
    for (const e of arterialEdges) { const d = dist(mid(e), at); if (d < bd) { bd = d; e0 = e; } }
    if (!e0) return;
    const got = new Set([e0]), from = mid(e0);
    for (const end of [0, 1]) {
      let p = e0.line[end], q = e0.line[1 - end];
      while (dist(p, from) < HIGH_STREET_M) {
        const L = dist(p, q) || 1, ux = (p[0] - q[0]) / L, uy = (p[1] - q[1]) / L;
        let next = null, best = 0.7;                 // (45 degrees and more is a turning, not the street)
        for (const e of arterialEdges) {
          if (got.has(e)) continue;
          for (const s of [0, 1]) {
            if (dist(e.line[s], p) > 0.7) continue;
            const far = e.line[1 - s], l = dist(far, p) || 1, c = ((far[0] - p[0]) * ux + (far[1] - p[1]) * uy) / l;
            if (c > best) { best = c; next = [e, far]; }
          }
        }
        if (!next) break;
        got.add(next[0]);
        q = p; p = next[1];
      }
    }
    highStreets.push([...got]);
  }
  /**
   * A SQUARE STANDS ON STREETS. The traced streets stop at a square's frontage, and one that fell between two of them met
   * none: a hole in the middle of a block, and the block, which then had no middle to stand on, was left as bare paving (up
   * to 2.8 ha of it on a town of many squares). The street along each side of such a square runs on past its corner to the
   * next street it meets, as they do at Gramercy Park or Stuyvesant Square, and the ground round it is blocks again.
   */
  function squareStreets(ring, lines) {
    const ends = lines.filter((l) => [l.pts[0], l.pts[l.pts.length - 1]].some((e) => distToRing(e, ring) < 14)).length;
    if (ends >= 2) return [];
    const n = ring.length, side = (i) => dist(ring[i], ring[(i + 1) % n]), long = 0.5 * Math.max(...ring.map((_, i) => side(i)));
    const out = [];
    for (let i = 0; i < n && n <= 10; i++) {
      if (side(i) < long) continue;
      const a = ring[i], b = ring[(i + 1) % n], L = side(i), far = [b[0] + ((b[0] - a[0]) / L) * 260, b[1] + ((b[1] - a[1]) / L) * 260];
      let at = 2;
      const meet = (p, q) => {
        const rx = far[0] - b[0], ry = far[1] - b[1], sx = q[0] - p[0], sy = q[1] - p[1], den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-9) return;
        const t = ((p[0] - b[0]) * sy - (p[1] - b[1]) * sx) / den, u = ((p[0] - b[0]) * ry - (p[1] - b[1]) * rx) / den;
        if (t > 1e-3 && t < at && u >= 0 && u <= 1) at = t;
      };
      for (const l of lines) for (let k = 1; k < l.pts.length; k++) meet(l.pts[k - 1], l.pts[k]);
      for (const r of [innerRing, ...APRONS]) if (r !== ring) for (let k = 0; k < r.length; k++) meet(r[k], r[(k + 1) % r.length]);
      if (at <= 1) { const k = at + 0.5 / 260; out.push({ pts: [b, [b[0] + (far[0] - b[0]) * k, b[1] + (far[1] - b[1]) * k]], cls: "street", closed: true }); }
    }
    return out;
  }
  /** Whether a lot fronts one: its own frontage lies on that piece of avenue. */
  function onHighStreet(p) {
    for (const st of highStreets) for (const { line: [a, b], w } of st) {
      const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
      let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (TM.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t) - w / 2 < 24) return true;
    }
    return false;
  }

  function nameStreets(lines, graph, founding, leafOf) {
    const rnd = natStream(cfg.seed >>> 0, 0x57ee7);
    const EXT = ["North", "South", "East", "West", "Upper", "Lower", "New", "Old"];
    const used = new Set();
    const take = (pools) => {
      for (const pool of pools) {
        const start = Math.floor(rnd() * pool.length);
        for (let j = 0; j < pool.length; j++) {
          const nm = pool[(start + j) % pool.length];
          if (!used.has(nm)) { used.add(nm); return nm; }
        }
      }
      for (const e of EXT) for (const pool of pools) for (const nm0 of pool) {
        const nm = `${e} ${nm0}`;
        if (!used.has(nm)) { used.add(nm); return nm; }
      }
      return null;
    };
    const allPools = Object.values(cfg.streets ?? {});
    const out = graph.map((g, i) => {
      const P = g.pts;
      // numbered from the end nearer the landing: the old town is 1
      const rev = TM.hypot(P[0][0] - founding[0], P[0][1] - founding[1]) > TM.hypot(P[P.length - 1][0] - founding[0], P[P.length - 1][1] - founding[1]);
      const pts = rev ? [...P].reverse() : P;
      const cum = [0];
      for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + TM.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      return { pts, cum, len: cum[cum.length - 1], major: lines[i].major, name: null };
    });
    const order = out.map((_, i) => i).sort((a, b) => (out[b].major - out[a].major) || (out[b].len - out[a].len));
    for (const i of order) {
      const L = out[i];
      const mid = L.pts[Math.floor(L.pts.length / 2)];
      const d = leafOf(mid)?.district;
      const pools = L.major
        ? [cfg.avenues ?? [], cfg.streets?.[d] ?? [], ...allPools]
        : [cfg.streets?.[d] ?? [], cfg.streets?.default ?? [], ...allPools];
      L.name = take(pools.filter((x) => x.length));
    }
    return indexNames(out);
  }
  /** The drawing's own streets, named. Every segment numbers on from its street's last. */
  function drawnNames(streets) {
    const run = new Map();
    return indexNames(streets.map((s) => {
      const cum = [run.get(s.name) ?? 0];
      for (let k = 1; k < s.pts.length; k++) cum.push(cum[k - 1] + TM.hypot(s.pts[k][0] - s.pts[k - 1][0], s.pts[k][1] - s.pts[k - 1][1]));
      run.set(s.name, cum[cum.length - 1]);
      return { pts: s.pts, cum, len: cum[cum.length - 1], major: s.arterial, name: s.name };
    }));
  }
  function indexNames(out) {
    // a spatial index of the named lines, for the address pass
    const G = 40, grid = new Map();
    out.forEach((L, li) => {
      for (let k = 1; k < L.pts.length; k++) {
        const a = L.pts[k - 1], b = L.pts[k];
        for (let gx = Math.floor(Math.min(a[0], b[0]) / G); gx <= Math.floor(Math.max(a[0], b[0]) / G); gx++) {
          for (let gy = Math.floor(Math.min(a[1], b[1]) / G); gy <= Math.floor(Math.max(a[1], b[1]) / G); gy++) {
            const key = gx * 100003 + gy;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(li, k);
          }
        }
      }
    });
    /** the named street nearest p within r: { L, s (m along it), side (+1 left, -1 right), d } */
    const nearest = (p, r) => {
      let best = null;
      const g = Math.ceil(r / G), cx = Math.floor(p[0] / G), cy = Math.floor(p[1] / G);
      for (let gx = cx - g; gx <= cx + g; gx++) for (let gy = cy - g; gy <= cy + g; gy++) {
        const arr = grid.get(gx * 100003 + gy);
        if (!arr) continue;
        for (let q = 0; q < arr.length; q += 2) {
          const L = out[arr[q]], k = arr[q + 1];
          if (!L.name) continue;
          const a = L.pts[k - 1], b = L.pts[k];
          const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey || 1;
          let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dd = TM.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
          if (dd < r && (!best || dd < best.d)) {
            const side = ex * (p[1] - a[1]) - ey * (p[0] - a[0]) > 0 ? 1 : -1;
            best = { L, s: L.cum[k - 1] + t * Math.sqrt(L2), side, d: dd };
          }
        }
      }
      return best;
    };
    return { lines: out, nearest, taken: new Set() };
  }
  /**
   * A natural town's address: the street the lot's front faces and a number
   * along it — rising away from the old town, two numbers for every 2.2 m of
   * frontage (a hundred to a ~110 m block, the American convention), odd on
   * the left, even on the right. The front is the lot's longest edge on the
   * block's kerb line; failing that, its nearest named street.
   */
  function natAddress(lotRing, kerb) {
    if (!natNaming) return null;
    let best = null;
    for (let i = 0; i < lotRing.length; i++) {
      const a = lotRing[i], b = lotRing[(i + 1) % lotRing.length];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (distToRing(mid, kerb) > 0.3) continue;
      const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
      const hit = natNaming.nearest(mid, 22);
      if (hit && (!best || len > best.len)) best = { ...hit, len };
    }
    const hit = best ?? natNaming.nearest(centroid(lotRing), 90);
    if (!hit) return null;
    const name = hit.L.name;
    let no = 2 * Math.floor(hit.s / 2.2) + (hit.side > 0 ? 1 : 2);
    while (natNaming.taken.has(`${no} ${name}`)) no += 2;
    natNaming.taken.add(`${no} ${name}`);
    return `${no} ${name}`;
  }


  // "chamfer" and "superblock" are the lattice with its own options set —
  // a regular grid with every corner cut, and a coarse grid whose cells are
  // split from the inside — so they fall through to the same builder. The
  // default is the lattice too, and deliberately: an unknown kind in a config
  // has to come out as a surveyed grid rather than as bare ground.
  // A SURVEYED CITY HANDS OVER ITS BLOCKS. Nothing is laid out: every block
  // is a real tax block with its real lots, and its cell is the ground out to
  // the middle of the streets round it, so the streets are the real streets.
  // Each block takes the district of the partition leaf its middle falls in,
  // which is all a district does here — it carries the flavour, the zoning
  // and the street names, not a street plan. A park's cell goes in as
  // pavement with no block on it, so the street round a square is paved.
  if (cfg.plat) {
    const leafOf = (p) => leaves.find((l) => l.hp.every(([nx, ny, d]) => nx * p[0] + ny * p[1] <= d + 1e-6));
    for (const b of cfg.plat.blocks) {
      if (HAND) {
        // the drawing names its own districts; the seed cuts the lots
        blocks.push({ ring: b.cell, inset: b.outline, district: b.district, ...(b.oneRow ? { oneRow: 1 } : {}) });
        continue;
      }
      const district = leafOf(centroid(b.outline))?.district ?? Object.keys(cfg.districts)[0];
      const grid = cfg.districts[district]?.kind !== "organic";
      blocks.push({
        ring: b.cell, inset: b.outline, district, real: b.n, realLots: b.lots,
        u: grid ? 0 : undefined, uFifth: grid ? 0 : undefined,
      });
    }
    if (HAND) natNaming = drawnNames(HAND.streets);
    for (const c of cfg.plat.parkCells ?? []) blocks.push({ ring: c, inset: null, district: Object.keys(cfg.districts)[0], u: 0 });
  }
  else if (cfg.streetPlan === "natural") naturalTown();
  else for (const [name, d] of Object.entries(cfg.districts)) {
    if (d.kind === "organic") organicDistrict(name, d);
    else if (d.kind === "curvi") curviDistrict(name, d);
    else if (d.kind === "radial") radialDistrict(name, d);
    else latticeDistrict(name, d);
  }

  // ------------------------------------------------------------ THE WEDGE RULE
  //
  // Where a diagonal or a BSP cut crosses a lattice, the straddling cells come
  // out as triangles and thin trapezoids. splitLots shreds one of those into
  // confetti, and the vacancy roll then leaves half the shreds as grass on the
  // most conspicuous corner in town. Real cities do the opposite: the wedge is
  // ONE building, built to its lines — the Flatiron, the Gooderham, every
  // "little iron" in every gridded city is exactly this remnant, and it is
  // iconic precisely because it is built rather than parcelled.
  //
  // Classified by geometry alone, before any draw, so the rule is a fact of
  // the plat and not of rand state:
  //   thin   — under 14 m across: two lots of the 25 ft standard (7.6 m) plus
  //            a party wall cannot stand back to back, so the block is one
  //            building deep whatever the subdivider wants;
  //   acute  — sharpest corner under 25 deg, the Flatiron's own apex angle;
  //   both capped at 150 m along the block — the Flatiron's block runs 87 m,
  //   and past ~150 m a thin block is a terrace that subdivides crosswise
  //   into perfectly ordinary lots, not one building;
  //   triangle — a lattice makes quads, so a small triangle IS the signature
  //            of an obstacle crossing, whatever its angles.
  //
  // A wedge nobody could STAKE does not get a building forced onto it. The
  // stake test is the surveyor's own (the thresholds the plat instrument is
  // calibrated to, from the 25 ft standard): a corner sharper than 22 deg,
  // a face under 8 m, or an aspect past 6.5. A wedge that fails it becomes a
  // GORE — the paved remnant every grid city leaves at its diagonal
  // crossings as a traffic island or a pocket plaza. Even the Flatiron's own
  // apex is 25 deg; nothing was ever built on a sharper point.
  const FLATIRON_W = 14, FLATIRON_DEG = 25, FLATIRON_LEN = 150;
  for (const b of blocks) {
    // a surveyed block is already what was built on it — see cfg.plat
    if (!b.inset || b.realLots) continue;
    const r = b.inset;
    const ax = longestEdgeAngle(r);
    const s1 = extentAlong(r, ax).span, s2 = extentAlong(r, ax + Math.PI / 2).span;
    const wid = Math.min(s1, s2), len = Math.max(s1, s2);
    let minAng = Math.PI;
    for (let i = 0; i < r.length; i++) {
      const a = r[(i - 1 + r.length) % r.length], v = r[i], c = r[(i + 1) % r.length];
      const l1 = TM.hypot(a[0] - v[0], a[1] - v[1]), l2 = TM.hypot(c[0] - v[0], c[1] - v[1]);
      if (l1 < 1e-9 || l2 < 1e-9) continue;
      const cos = ((a[0] - v[0]) * (c[0] - v[0]) + (a[1] - v[1]) * (c[1] - v[1])) / (l1 * l2);
      const angV = TM.acos(Math.max(-1, Math.min(1, cos)));
      if (angV < minAng) minAng = angV;
    }
    // NARROWER THAN ONE LOT, AT ANY LENGTH. Under the 8 m stake floor no cut
    // can ever make a lot of it, and the length cap below let a 5 m x 190 m
    // ribbon through as a single deed. It is paving, like any other gore.
    if (wid < 8) { b.gore = 1; continue; }
    const wedge = ((wid < FLATIRON_W || minAng < (FLATIRON_DEG * Math.PI) / 180) && len <= FLATIRON_LEN)
      || (r.length === 3 && polygonArea([r]) <= 900);
    if (!wedge) continue;
    const stakeable = wid >= 8 && minAng >= (22 * Math.PI) / 180 && len <= wid * 6.5;
    if (stakeable) b.flatiron = 1;
    else b.gore = 1;
  }

  // --- parcels & buildings --------------------------------------------------
  function splitLots(ring, opt, out, depth = 0) {
    const area = polygonArea([ring]);
    const axis = longestEdgeAngle(ring);
    const across = axis + Math.PI / 2;
    const spanAlong = extentAlong(ring, axis).span;
    const spanAcross = extentAlong(ring, across).span;
    // a strip past the stake aspect is cut whatever its area (see below)
    const strip = Math.max(spanAlong, spanAcross) > 6.5 * Math.min(spanAlong, spanAcross);
    if (depth > 16 || area < opt.min * 1.9 || (area <= opt.target() && !strip)) { out.push(ring); return; }
    let dir, p;
    if (spanAcross > opt.maxDepth * 1.8 && spanAcross > spanAlong * 0.55) {
      dir = axis + (rr(-3.5, 3.5) * Math.PI) / 180;
      p = pointAt(ring, across, rr(0.44, 0.56));
    } else {
      dir = across + (rr(-opt.jitter, opt.jitter) * Math.PI) / 180;
      p = pointAt(ring, axis, rr(0.36, 0.64));
    }
    let [a, b] = splitConvex(ring, p, dir);
    // A CUT MAY NOT MANUFACTURE A SLIVER. The guard here was area-only, and a
    // legal cut could still leave a child four metres wide — a strip no
    // surveyor would stake. The floor is the convention the whole block maths
    // is calibrated on: the Manhattan 25 ft lot is 7.6 m of frontage at aspect
    // 4, so no child under 8 m across and none past aspect 6.5. When the cut
    // cannot satisfy that, the parent is emitted whole — a fat lot is a site,
    // a sliver is debris.
    //
    // BUT A STRIP IS NOT A SLIVER OF ITSELF. A block already past aspect 6.5 —
    // the long thin terrace between two close parallel streets — could never
    // be cut: halving a 30:1 strip leaves two 15:1 halves, both "slivers", so
    // the whole terrace came out as ONE deed hundreds of metres long. For such
    // a parent a cut is progress when it SHORTENS the pieces — a long taper's
    // tip is a smaller copy of itself and never gets less skinny, only
    // shorter — and the recursion keeps cutting until the pieces are ordinary
    // lots or too narrow to stake. The 8 m width floor is unchanged, and a
    // strip whose one drawn cut fails tries a few fixed positions before it
    // gives up (no further draws, so the stream is the same either way).
    const parentLong = Math.max(spanAlong, spanAcross);
    const sliverChild = (r2) => {
      if (!r2 || polygonArea([r2]) < opt.min) return true;
      const ax2 = longestEdgeAngle(r2);
      const sA = extentAlong(r2, ax2).span, sB = extentAlong(r2, ax2 + Math.PI / 2).span;
      const w2 = Math.min(sA, sB), l2 = Math.max(sA, sB);
      if (w2 < 8) return true;
      return l2 > w2 * 6.5 && !(strip && l2 <= parentLong * 0.8);
    };
    if (strip && (sliverChild(a) || sliverChild(b))) {
      for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75]) {
        const [a2, b2] = splitConvex(ring, pointAt(ring, axis, f), across);
        if (!sliverChild(a2) && !sliverChild(b2)) { a = a2; b = b2; break; }
      }
    }
    if (sliverChild(a) || sliverChild(b)) { out.push(ring); return; }
    splitLots(a, opt, out, depth + 1);
    splitLots(b, opt, out, depth + 1);
  }

  // WHAT THE 70 m2 SKIP WAS LEAKING. A shred that fell under the parcel
  // loop's floor did not disappear — it stayed inside the block ring as bare
  // ground under the block fill. In life a piece like that is never left on
  // the plat at all: it is folded into the deed next door before the map is
  // filed. So any piece under 120 m2 (the confetti grain — a real burgage lot
  // bottoms out near 190 m2 at 7.6 x 25 m) or under 8 m across merges into
  // the neighbour it shares its longest boundary with. Children of splitConvex
  // share exact vertices, so adjacency is exact; a merge is taken only when
  // the union is convex — the hull of the pair adds no ground — so a merged
  // lot can never lap a third lot's land.
  /** The sharpest interior corner of a ring, in degrees (edges under 0.5 m ignored). */
  function minCornerDeg(r) {
    let m = 180;
    const n = r.length;
    for (let i = 0; i < n; i++) {
      const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
      const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
      const l1 = TM.hypot(v1x, v1y), l2 = TM.hypot(v2x, v2y);
      if (l1 < 0.5 || l2 < 0.5) continue;
      m = Math.min(m, (TM.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)))) * 180) / Math.PI);
    }
    return m;
  }
  function absorbSlivers(lots, isSliver = null) {
    const widOf = (r) => {
      const ax2 = longestEdgeAngle(r);
      return Math.min(extentAlong(r, ax2).span, extentAlong(r, ax2 + Math.PI / 2).span);
    };
    const stuck = new Set();
    for (let pass = 0; pass < 24 && lots.length > 1; pass++) {
      let i = -1;
      for (let k = 0; k < lots.length; k++) {
        if (stuck.has(lots[k])) continue;
        if (isSliver ? isSliver(lots[k]) : polygonArea([lots[k]]) < 120 || widOf(lots[k]) < 8) { i = k; break; }
      }
      if (i < 0) return;
      const r = lots[i];
      const aR = polygonArea([r]);
      const cands = [];
      for (let j = 0; j < lots.length; j++) {
        if (j === i) continue;
        const L = sharedBoundaryLength(r, lots[j], 0.05);
        if (L > 1.5) cands.push([L, j]);
      }
      cands.sort((x, y) => y[0] - x[0]);
      let done = false;
      for (const [, j] of cands) {
        const u = cleanRing(convexHull([...r, ...lots[j]]));
        if (!u) continue;
        const aJ = polygonArea([lots[j]]);
        if (Math.abs(polygonArea([u]) - (aR + aJ)) > Math.max(1.5, 0.01 * (aR + aJ))) continue;
        lots[j] = u;
        lots.splice(i, 1);
        done = true;
        break;
      }
      if (!done) stuck.add(r);
    }
  }

  // ------------------------------------------------------- THE FRONTAGE PLAT
  //
  // PLAN 4. A SURVEYOR DOES NOT HALVE A BLOCK UNTIL THE PIECES ARE SMALL ENOUGH.
  //
  // splitLots above cuts a block in two across its long axis, then each half
  // in two, until every piece falls under an area target. Halving a rectangle
  // gives pieces about as long as they are wide, and that is what the town was
  // made of: median lot aspect 1.4, more than a third of all lots within 30%
  // of square, three to five deeds a block, and — because every one of five
  // pieces touches a corner of its block — 40-60% of all lots filed as
  // corners. None of that is how land is platted. A plat is drawn from the
  // STREET: the block is split down its spine into two rows that back onto
  // each other (or onto an alley), and each row is cut into lots of one
  // frontage — 25 ft in a commercial row, 33-50 ft in housing, 75-150 ft on a
  // working wharf — each running the full depth of its row. On a long block
  // the two ends are turned to face the short street, which is why a
  // Manhattan avenue is lined with lots 100 ft deep FROM the avenue and the
  // side street with lots 100 ft deep from it.
  //
  // What that buys the game is not decoration. A 25 ft lot cannot carry a
  // tower and three of them side by side can, so ASSEMBLY becomes the
  // development decision it is in life; a corner is four lots on a block of
  // twenty, not half the town, so the corner premium means something; and a
  // shop has a frontage you can measure.
  //
  // The frontage bands are the convention, in metres: real platting widths
  // (25/33/40/50 ft lots; 100-200 ft yard frontages), floored at the 8 m the
  // sliver rule already enforces. The heavy tail — sites the twentieth century
  // bought up two, four, a dozen at a time — is the same draw lotOptOf uses,
  // applied as RUNS of adjacent lots merged on the row, which is what an
  // assembled site physically is.
  const FRONT_FLAVOR = {
    core: [8, 15.2], old: [8, 12.2], resi: [9.1, 15.2], industrial: [22, 46], modern: [15, 30],
  };
  const FRONT_WAY = {
    row: [8, 9.2], burgage: [8, 11], fine: [8, 10.7], villa: [15, 22.5], yard: [30, 60],
  };
  // PLAN 8: A NOTCH WIDER. The owner liked the row-house grain and found it a
  // shade too much: median lot 2.06:1, 7% past 4:1, the narrow conventions
  // (row, fine, core) at 2.3-2.5. So the narrowest frontage is 30 ft, not
  // 26, the row, commercial and downtown bands start at 32 ft and widen by
  // a foot or two at the top, and a lot is cut
  // no longer than 4:1 rather than 5:1. Still a 30 ft row house and a 40 ft
  // commercial lot — the grain the plat is for, one step coarser.
  if (PLAN_V >= 8) {
    Object.assign(FRONT_FLAVOR, { core: [9.8, 15.2], old: [9.1, 12.8], resi: [10.7, 15.2] });
    Object.assign(FRONT_WAY, { row: [9.8, 11.3], burgage: [9.8, 12.8], fine: [9.8, 12.8] });
  }
  const LOT_ASPECT = PLAN_V >= 8 ? 3.5 : 5;
  const FRONTAGE = cfg.frontagePlat === true && PLAN_V >= 4;
  const ALLEYS_M = [];

  /** Oriented bounding rectangle of a convex ring: the axis of its longer side. */
  function blockFrame(ring) {
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if (TM.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      const ang = TM.atan2(b[1] - a[1], b[0] - a[0]);
      const e1 = extentAlong(ring, ang), e2 = extentAlong(ring, ang + Math.PI / 2);
      const area = e1.span * e2.span;
      if (!best || area < best.area) {
        best = e1.span >= e2.span
          ? { area, axis: ang, L: e1.span, D: e2.span }
          : { area, axis: ang + Math.PI / 2, L: e2.span, D: e1.span };
      }
    }
    return best;
  }
  const widthOf = (r) => {
    const f = blockFrame(r);
    return f ? { w: f.D, l: f.L } : { w: 0, l: 0 };
  };
  /**
   * A piece a surveyor would stake: 8 m across, aspect inside 6.5, no corner
   * sharper than 22 degrees — the plat harness's sliver rule (tools/platlib),
   * read on both frames it could be measured in, so nothing this cuts is
   * a sliver by the ruler that audits it.
   */
  const stakeable = (r) => {
    if (!r || r.length < 3 || polygonArea([r]) < 120) return false;
    const { w, l } = widthOf(r);
    const ax = longestEdgeAngle(r);
    const sA = extentAlong(r, ax).span, sB = extentAlong(r, ax + Math.PI / 2).span;
    const w2 = Math.min(sA, sB), l2 = Math.max(sA, sB);
    if (Math.min(w, w2) < 8 || l > w * 6.5 || l2 > w2 * 6.5) return false;
    const n = r.length;
    for (let i = 0; i < n; i++) {
      const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
      const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
      const l1 = TM.hypot(v1x, v1y), l2b = TM.hypot(v2x, v2y);
      if (l1 < 1e-9 || l2b < 1e-9) continue;
      if ((v1x * v2x + v1y * v2y) / (l1 * l2b) > TM.cos((22 * Math.PI) / 180)) return false;
    }
    return true;
  };
  /** What is left of a row after a cut: still 8 m deep, no needle corner. */
  const rowLeft = (r, dir) => {
    if (!r || r.length < 3 || polygonArea([r]) < 120) return false;
    if (extentAlong(r, dir + Math.PI / 2).span < 8 || extentAlong(r, dir).span < 8) return false;
    const n = r.length;
    for (let i = 0; i < n; i++) {
      const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
      const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
      const l1 = TM.hypot(v1x, v1y), l2 = TM.hypot(v2x, v2y);
      if (l1 > 1e-9 && l2 > 1e-9 && (v1x * v2x + v1y * v2y) / (l1 * l2) > TM.cos((22 * Math.PI) / 180)) return false;
    }
    return true;
  };
  /** Cut `ring` at a coordinate along `dir` with a line at `cutDir`; low side first. */
  function cutAt(ring, dir, at, cutDir) {
    const e = extentAlong(ring, dir);
    if (at <= e.lo + 0.5 || at >= e.hi - 0.5) return null;
    const [a, b] = splitConvex(ring, pointAt(ring, dir, (at - e.lo) / e.span), cutDir);
    if (!a || !b) return null;
    const ca = centroid(a), cdx = TM.cos(dir), cdy = TM.sin(dir);
    return ca[0] * cdx + ca[1] * cdy < at ? [a, b] : [b, a];
  }
  /**
   * How many unit lots each site on a row takes. One per lot unless the row
   * was bought up: a pair (two 25-footers sold together from the start, the
   * commonest site on any old block), a four-to-six assembly, or most of the
   * block. Downtown hardest, as lotOptOf says — the same `assemble` weight
   * and the same heat scaling, so the tail is where it was.
   */
  function groupRun(n, d, heat, narrow, maxG = Infinity) {
    const fl = flavorOf(d);
    const k = (fl.assemble ?? 1) * (0.45 + 0.75 * Math.max(0, Math.min(1, heat)));
    const out = [];
    for (let i = 0; i < n;) {
      const u = rand();
      const m = u > 1 - 0.045 * k ? Math.round(rr(5, 13))
        : u > 1 - 0.115 * k ? Math.round(rr(2.4, 4.8))
          : narrow && u < (PLAN_V >= 8 ? 0.18 : 0.10) ? 2
            : 1;
      const g = Math.max(1, Math.min(m, maxG, n - i));
      out.push(g);
      i += g;
    }
    return out;
  }
  /**
   * Cut one strip into lots along `dir` (the frontage direction), each `unit`
   * wide, grouped by groupRun. A cut that would leave an unstakeable piece —
   * a row tapering into a chamfer, say — is skipped and its frontage joins
   * the next lot, which is what a surveyor does with a short end.
   */
  function cutRow(strip, dir, w, d, heat, out, maxSpan = Infinity) {
    const e = extentAlong(strip, dir);
    const n = Math.max(1, Math.min(Math.round(e.span / w), Math.floor(e.span / 8)));
    if (n <= 1) { out.push(strip); return; }
    const unit = e.span / n;
    // An assembled site is a site, not a terrace: nobody threw a whole
    // 200 m row of a shallow block together into one deed, and doing it here
    // would undo the strip fix splitLots carries. A run stops where its
    // frontage would pass four times its depth.
    const depth = extentAlong(strip, dir + Math.PI / 2).span;
    const groups = groupRun(n, d, heat, w < 12, Math.max(1, Math.floor(Math.min(4 * depth, maxSpan) / unit)));
    let rest = strip, at = e.lo;
    for (let g = 0; g < groups.length - 1; g++) {
      at += groups[g] * unit;
      const pc = cutAt(rest, dir, at, dir + Math.PI / 2);
      // the lot cut off must be stakeable; what is left of the row is still a
      // row (long by nature) until its last cut, so it only has to stay a row
      if (!pc || !stakeable(pc[0]) || !rowLeft(pc[1], dir)) continue;
      out.push(pc[0]);
      rest = pc[1];
    }
    // The end of a row that tapers (a block narrowing to a point between two
    // streets) can leave its last piece too long for its width; halve it while
    // halving makes stakeable lots, the way the strip fix in splitLots does.
    const halve = (r, k) => {
      if (stakeable(r) || k > 3) { out.push(r); return; }
      const e2 = extentAlong(r, dir);
      for (const f of [0.5, 0.4, 0.6]) {
        const pc = cutAt(r, dir, e2.lo + e2.span * f, dir + Math.PI / 2);
        if (pc && rowLeft(pc[0], dir) && rowLeft(pc[1], dir)) { halve(pc[0], k + 1); halve(pc[1], k + 1); return; }
      }
      // Narrower than a lot for its whole length — the thin end of a block
      // pinched between two streets. Nothing stakes on it; like the gores of
      // the wedge rule it is paved ground, not a deed.
      // (14 m: FLATIRON_W, the width under which the wedge rule says no two
      // lots stand back to back — and this one cannot even be cut across)
      if (widthOf(r).w < FLATIRON_W && widthOf(r).l > widthOf(r).w * 6.5) return;
      out.push(r);
    };
    halve(rest, 0);
  }
  /**
   * THE POINT OF A WEDGE IS PAVED. Where two streets meet at under 22 degrees
   * no lot can hold the point — every piece containing it is a needle by the
   * surveyor's own rule — and the whole-block wedge rule above already makes
   * such a block a gore. A larger block with one needle corner keeps its
   * body and loses only the point: cut square to the corner's bisector where
   * the wedge is 10 m across, and leave the tip as the paved island it is in
   * every gridded city with a diagonal through it.
   */
  function trimNeedles(ring) {
    let r = ring;
    for (let pass = 0; pass < 3 && r; pass++) {
      const n = r.length;
      let hit = -1, best = Math.PI;
      for (let i = 0; i < n; i++) {
        const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
        const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
        const l1 = TM.hypot(v1x, v1y), l2 = TM.hypot(v2x, v2y);
        if (l1 < 1e-9 || l2 < 1e-9) continue;
        const ang = TM.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2))));
        if (ang < best) { best = ang; hit = i; }
      }
      // 23, not 22: a point a hair under the stake rule must not survive on
      // rounding — the rule is 22 and the trim is what keeps every lot over it
      if (hit < 0 || best >= (23 * Math.PI) / 180) return r;
      const a = r[(hit + n - 1) % n], b = r[hit], c = r[(hit + 1) % n];
      const u1 = [a[0] - b[0], a[1] - b[1]], u2 = [c[0] - b[0], c[1] - b[1]];
      const n1 = TM.hypot(...u1), n2 = TM.hypot(...u2);
      const bis = [u1[0] / n1 + u2[0] / n2, u1[1] / n1 + u2[1] / n2];
      const bl = TM.hypot(...bis) || 1;
      const t = Math.max(6, 5 / TM.tan(best / 2));
      const p = [b[0] + (bis[0] / bl) * t, b[1] + (bis[1] / bl) * t];
      const [x, y] = splitConvex(r, p, TM.atan2(bis[1], bis[0]) + Math.PI / 2);
      if (!x || !y) return r;
      const keep = inRing(b, x) || x.some((q) => TM.hypot(q[0] - b[0], q[1] - b[1]) < 1e-6) ? y : x;
      if (polygonArea([keep]) < polygonArea([r]) * 0.5) return r;
      r = keep;
    }
    return r;
  }
  /**
   * The plat of one block, or null when the block is not a block a surveyor
   * would plat by frontage (a wedge, a shore-clipped scrap, an estate slab) —
   * those keep the old splitter, which is the right tool for an irregular
   * piece of ground.
   */
  function platBlock(ring, d, heat, oneRow = false) {
    const dist = cfg.districts[d] ?? {};
    if (dist.lotWay === "estate") return null;
    const fr = blockFrame(ring);
    if (!fr || fr.D < 8) return null;
    if (polygonArea([ring]) / fr.area < 0.55) return null;
    const band = FRONT_WAY[dist.lotWay] ?? FRONT_FLAVOR[dist.flavor] ?? FRONT_FLAVOR.core;
    const sub = suburbMult(centroid(ring), dist);
    // A suburban lot is wider, not deeper — the block sets the depth — so the
    // frontage carries the whole of the outward growth (a 70 ft front on a
    // 120 ft lot is the American house lot).
    const w0 = rr(band[0], band[1]) * sub;               // one surveyor, one frontage
    const across = fr.axis + Math.PI / 2;
    const ex = extentAlong(ring, across);
    const alleyW = dist.alley ?? 0;
    // TWO ROWS BACK TO BACK, ALWAYS, when the block can hold them. A block is
    // a row of lots facing one street backed onto a row facing the other —
    // look down on any Harlem or Brooklyn block and the line of rear yards
    // runs straight down its middle. The first cut of this only split when
    // the half-depth was 1.3x the frontage, so every block of wide frontages
    // (yards, offices, villas) came out as through-lots, one building running
    // from street to street, and a sixth of the town's lot area was cut that
    // way. 50 ft (15 m) is the shallowest lot a real plat sells; under that a
    // block is one row of through-lots, as a shallow block is in life.
    const rowD = (fr.D - alleyW) / 2;
    const spine = fr.D / 2 >= 15 && !oneRow;
    const lotD = spine ? rowD : fr.D;
    // THE CONVENTION'S AREA STILL HOLDS. A frontage is drawn, but a lot is
    // sold by the square foot, and each convention's area band (FLAVOR.lot /
    // LOTWAYS: t0..t1) is what this file's lot counts, plates and economy are
    // calibrated on. On a deep row the frontage band alone keeps the lot
    // inside it; on a shallow one — an organic quarter's small cell, a short
    // block — a surveyor widens the front rather than sell 2,000 sf scraps,
    // and a frontage that would make a lot past the band's top on a very deep
    // row is narrowed. Measured before this bound: a burgage downtown on
    // 25 m rows came out at half the convention's area and 55% more lots.
    const [t0b, t1b] = dist.lot ?? flavorOf(d).lot;
    const t0 = t0b * sub, t1 = t1b * sub;
    const wArea = Math.min(Math.max(w0, t0 / lotD), Math.max(8, t1 / lotD));
    // a lot past aspect 5 is not a lot anybody platted; widen rather than slice
    const w = Math.max(wArea, lotD / LOT_ASPECT);
    const lots = [];
    const alleys = [];
    let middle = ring;
    // THE ENDS TURN TO THE SHORT STREET on a long block with no alley — the
    // Manhattan pattern. An alley block runs its rows the whole length (the
    // Chicago pattern), because the alley has to come out at both ends.
    const capD = Math.max(18, lotD);
    if (spine && !alleyW && fr.L / fr.D >= 1.8 && fr.L - 2 * capD >= 2 * w) {
      const ea = extentAlong(ring, fr.axis);
      const c1 = cutAt(ring, fr.axis, ea.lo + capD, across);
      const c2 = c1 && cutAt(c1[1], fr.axis, ea.hi - capD, across);
      if (c1 && c2 && rowLeft(c1[0], across) && rowLeft(c2[1], across) && rowLeft(c2[0], fr.axis)) {
        // an end site stops at the spine like every other lot on the block
        cutRow(c1[0], across, w, d, heat, lots, fr.D / 2);
        cutRow(c2[1], across, w, d, heat, lots, fr.D / 2);
        middle = c2[0];
      }
    }
    const rows = [];
    if (spine) {
      // the spine sits a little off-centre about as often as not
      const mid = (ex.lo + ex.hi) / 2 + rr(-0.04, 0.04) * fr.D;
      let done = false;
      if (alleyW && (fr.D - alleyW) / 2 >= 15) {
        const a1 = cutAt(middle, across, mid - alleyW / 2, fr.axis);
        const a2 = a1 && cutAt(a1[1], across, mid + alleyW / 2, fr.axis);
        if (a1 && a2 && rowLeft(a1[0], fr.axis) && rowLeft(a2[1], fr.axis)) {
          rows.push(a1[0], a2[1]);
          alleys.push(a2[0]);
          done = true;
        }
      }
      // no room for the lane, or a taper at one end refuses the middle: the
      // spine still goes in, a little off centre if it has to
      for (const off of [0, -0.06, 0.06, -0.12, 0.12]) {
        if (done) break;
        const s1 = cutAt(middle, across, mid + off * fr.D, fr.axis);
        if (s1 && rowLeft(s1[0], fr.axis) && rowLeft(s1[1], fr.axis)) { rows.push(s1[0], s1[1]); done = true; }
      }
      if (!done) rows.push(middle);
    } else rows.push(middle);
    for (const r of rows) cutRow(r, fr.axis, w, d, heat, lots);
    return { lots, alleys };
  }
  /**
   * A HANDMADE BLOCK'S PLAT: the same two rows back to back with the ends turned
   * to the avenue, each lot as wide as a real one in that neighbourhood
   * (stock.py `front`), and the real share of the block held by lots that run
   * from street to street (`through`). `stock` is the neighbourhood's record.
   */
  const drawFrom = (q) => q[Math.floor(rand() * q.length) % q.length];
  function platHand(ring, stock, oneRow) {
    const fr = blockFrame(ring);
    if (!fr || fr.D < 8 || polygonArea([ring]) / fr.area < 0.55) return null;
    const lots = [];
    const across = fr.axis + Math.PI / 2;
    const spine = fr.D / 2 >= 15 && !oneRow;
    const endD = 100 * 0.3048;            // the avenue lot is 100 ft deep from the avenue
    const row = (strip, dir) => {
      const e = extentAlong(strip, dir);
      const depth = extentAlong(strip, dir + Math.PI / 2).span;
      let rest = strip, at = e.lo;
      for (let guard = 0; guard < 80; guard++) {
        // 8 m, the generator's stake floor, stands in for the 25 ft (7.6 m) lot
        const w = Math.max(8, depth / 6, drawFrom(stock.front));
        if (e.hi - (at + w) < Math.max(8, depth / 6)) break;
        const pc = cutAt(rest, dir, at + w, dir + Math.PI / 2);
        at += w;
        if (!pc || !stakeable(pc[0]) || !rowLeft(pc[1], dir)) continue;
        lots.push(pc[0]);
        rest = pc[1];
      }
      lots.push(rest);
    };
    if (!spine) { row(ring, fr.axis); return { lots, alleys: [] }; }
    const fine = (seg, headEnd, tailEnd) => {
      let mid = seg;
      for (const end of [headEnd ? -1 : 0, tailEnd ? 1 : 0]) {
        if (!end) continue;
        const e = extentAlong(mid, fr.axis);
        if (e.span < endD + 16) continue;
        const pc = cutAt(mid, fr.axis, end < 0 ? e.lo + endD : e.hi - endD, across);
        if (!pc) continue;
        const [cap, left] = end < 0 ? pc : [pc[1], pc[0]];
        if (!rowLeft(cap, across) || !rowLeft(left, fr.axis)) continue;
        row(cap, across);
        mid = left;
      }
      const ex = extentAlong(mid, across), m = (ex.lo + ex.hi) / 2;
      for (const off of [0, -0.06, 0.06, -0.12, 0.12]) {
        const s = cutAt(mid, across, m + off * ex.span, fr.axis);
        if (s && rowLeft(s[0], fr.axis) && rowLeft(s[1], fr.axis)) { row(s[0], fr.axis); row(s[1], fr.axis); return; }
      }
      row(mid, fr.axis);
    };
    // along the block: runs of row lots and through sites, in the real shares of frontage
    const [share, widths] = stock.through;
    const meanT = widths.reduce((a, b) => a + b, 0) / widths.length, RUN = 60;
    const pT = (share / meanT) / (share / meanT + (1 - share) / RUN);
    const e = extentAlong(ring, fr.axis);
    let rest = ring, at = e.lo;
    const segs = [];
    while (e.hi - at > 1) {
      const isT = rand() < pT;
      let w = isT ? drawFrom(widths) : rr(0.5, 1.5) * RUN;
      if (e.hi - at - w < 20) w = e.hi - at;
      const last = segs[segs.length - 1];
      if (!isT && last && !last.t) last.b = at + w; else segs.push({ t: isT, a: at, b: at + w });
      at += w;
    }
    segs.forEach((s, i) => {
      if (!rest) return;
      let piece = rest;
      if (i < segs.length - 1) {
        const pc = cutAt(rest, fr.axis, s.b, across);
        if (!pc || !rowLeft(pc[0], across) || !rowLeft(pc[1], across)) { segs[i + 1].t = segs[i + 1].t && s.t; return; }
        piece = pc[0]; rest = pc[1];
      } else rest = null;
      if (s.t && stakeable(piece)) lots.push(piece);
      else fine(piece, i === 0, i === segs.length - 1);
    });
    return { lots, alleys: [] };
  }
  /** The rank (0..1) of a standard normal draw (Abramowitz & Stegun 26.2.17). */
  const normCdf = (z) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804 * TM.exp((-z * z) / 2);
    const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
  };
  const gauss2 = () => Math.sqrt(-2 * TM.log(1 - rand())) * TM.cos(2 * Math.PI * rand());
  /** The real building, of this neighbourhood and lot size, at rank `u` of its floors: [floors, FAR x100, year, use]. */
  const recordFor = (stock, lotArea, u) => {
    let b = 0;
    while (b < HAND.bins.length && lotArea >= HAND.bins[b]) b++;
    // a size the neighbourhood has fewer than eight of reads the next size down
    while (b > 0 && stock.bins[b].length < 8) b--;
    while (stock.bins[b].length < 8 && b < stock.bins.length - 1) b++;
    const L = stock.bins[b];
    return L[Math.min(L.length - 1, Math.floor(u * L.length))];
  };
  /**
   * Which edges of a lot are its BACK LINE: interior lines running the same
   * way as its main frontage and standing well behind it. Null when the lot
   * has no back (a through-lot fronts two streets) or is a yard.
   */
  function rearYard(lotRing, party, d) {
    const dist = cfg.districts[d] ?? {};
    if (dist.flavor === "industrial" || dist.lotWay === "yard") return null;
    let fi = -1, fl = 0;
    for (let i = 0; i < lotRing.length; i++) {
      if (party[i]) continue;
      const a = lotRing[i], b = lotRing[(i + 1) % lotRing.length];
      const l = TM.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > fl) { fl = l; fi = i; }
    }
    if (fi < 0) return null;
    const fa = lotRing[fi], fb = lotRing[(fi + 1) % lotRing.length];
    const ux = (fb[0] - fa[0]) / fl, uy = (fb[1] - fa[1]) / fl;
    const depth = extentAlong(lotRing, TM.atan2(uy, ux) + Math.PI / 2).span;
    const rear = lotRing.map((a, i) => {
      if (!party[i]) return false;
      const b = lotRing[(i + 1) % lotRing.length];
      const l = TM.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-6) return false;
      const cos = Math.abs(((b[0] - a[0]) * ux + (b[1] - a[1]) * uy) / l);
      const mx = (a[0] + b[0]) / 2 - fa[0], my = (a[1] + b[1]) / 2 - fa[1];
      return cos > 0.94 && Math.abs(mx * -uy + my * ux) > depth * 0.4;
    });
    if (!rear.some(Boolean)) return null;
    // A house sets back behind a front garden about a fifth of its depth
    // (25-30 ft on a 125-150 ft suburban lot, 3 m minimum); a villa stands
    // free of its neighbours too. A row, a shopfront or an office takes the
    // street line.
    // ...AND OUT TOWARD THE EDGE A HOME STANDS FREE (2026-10-10). Where the
    // plat has grown to house-lot size (suburbMult), a residential lot is a
    // detached house on a front garden and side yards, whatever the district's
    // older convention nearer the core.
    const outer = dist.flavor === "resi" && suburbMult(centroid(lotRing), dist) >= 1.5;
    const villa = dist.lotWay === "villa" || outer;
    const house = villa || (dist.flavor === "resi" && dist.lotWay !== "row" && dist.lotWay !== "burgage" && dist.lotWay !== "fine");
    return {
      rear, depth,
      frontSB: house ? Math.max(3, Math.min(7.5, depth * 0.2)) : 0.3,
      sideSB: villa ? 1.5 : 0.12,
    };
  }
  /** A corner is where two streets meet: a block vertex that actually turns. */
  const turningCorners = (ring) => {
    const out = [];
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[(i + n - 1) % n], b = ring[i], c = ring[(i + 1) % n];
      const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
      const l1 = TM.hypot(...v1), l2 = TM.hypot(...v2);
      if (l1 < 1e-9 || l2 < 1e-9) continue;
      const ang = TM.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2))));
      if (ang <= (150 * Math.PI) / 180) out.push(b);
    }
    return out;
  };
  /**
   * The frontage a lot has on a street and the depth behind it, as the tax
   * roll files them (PLUTO's LotFront / LotDepth): the longest run of lot line
   * on the street in one direction, and area over that.
   */
  const frontageOf = (lotRing, blockRing, areaM2) => {
    const runs = [];
    for (let i = 0; i < lotRing.length; i++) {
      const a = lotRing[i], b = lotRing[(i + 1) % lotRing.length];
      const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) continue;
      if (distToRing([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], blockRing) > 0.35) continue;
      let ang = TM.atan2(b[1] - a[1], b[0] - a[0]);
      if (ang < 0) ang += Math.PI;
      if (ang >= Math.PI) ang -= Math.PI;
      const hit = runs.find((r) => Math.min(Math.abs(r.ang - ang), Math.PI - Math.abs(r.ang - ang)) < 0.21);
      if (hit) hit.len += len; else runs.push({ ang, len });
    }
    const front = runs.reduce((m, r) => Math.max(m, r.len), 0);
    return { front, depth: front > 0 ? areaM2 / front : 0 };
  };

  // (a neighbourhood of a bigger town changes what its kind of building asks, quarters.mjs)
  const PRESET = new Map(Object.entries(cfg.districts).map(([name, d]) => [name, d.fl ? { ...FLAVOR[d.flavor], ...d.fl } : FLAVOR[d.flavor] ?? FLAVOR.core]));
  const flavorOf = (name) => PRESET.get(name);
  // WHAT THE GROUND IS WORTH, a foot, and how much taller that builds (quarters.mjs, plan 25). A town no larger than the
  // standard island is priced as it always was.
  const PRICE = centrePrice(cfg.size ?? 1);
  const groundPsf = (h) => 60 + 380 * h * PRICE;
  const taller = (h, by) => (PRICE === 1 ? 1 : TM.pow(groundPsf(h) / (60 + 380 * h), by));
  const tallerFor = (name, h) => taller(h, cfg.districts[name].flavor === "resi" ? HEIGHT_BY_LAND.homes : HEIGHT_BY_LAND.work);
  // AND HOW SLIM A TOWER IS WORTH BUILDING. On the standard island a tower stops at 4.5 times its plate's narrow side
  // (MAX_SLENDER, the ordinary tall building), and that, not the price, is where most tall ones stopped in a big town too:
  // their sites are no wider. A slimmer tower gives more of each floor to its core and its frame, which dear ground pays
  // for: so the limit rises with the height the ground pays for, to the 7 the Empire State and the Trade Center stand at.
  const slimAt = (h) => (PRICE === 1 ? MAX_SLENDER : Math.min(RECORD_SLENDER, MAX_SLENDER * taller(h, HEIGHT_BY_LAND.work)));
  const PEAK_CAP = PRICE === 1 ? DZ.peakCap : Math.round(DZ.peakCap * taller(1, HEIGHT_BY_LAND.work));
  /**
   * NO LOT IN THIS CITY WAS EVER BOUGHT BY ANYBODY.
   *
   * The subdivider cut every block down until each piece fell under a target
   * drawn flat from a narrow band, so the whole city came out one size. Median
   * lot 4,672 sf, ninetieth percentile 8,352 sf, and above that essentially
   * nothing — the largest ordinary lot in New Alden was smaller than the
   * FOOTPRINT of a single real office building.
   *
   * Three things followed from that, all of which the player can feel:
   *
   * The skyline could not exist. physicalMaxFloors() reads the plate, and a
   * 3,000 sf plate caps out around twenty storeys no matter what the zoning
   * says. Every tower in the game was slender because every plate was small.
   *
   * The silhouettes could not exist either. A setback gives away width, and a
   * 16 m wide building has none to give: four steps off a 256 m2 plate leave a
   * top floor eight metres across. Wedding cakes were geometrically impossible
   * in this city, which is why none were ever drawn.
   *
   * And assemblage had nothing to point at. The player is asked to buy two
   * lots and fold them together — in a city where every big building already
   * sits on a single lot, so the mechanic has no precedent anywhere on the map
   * and reads as a rule rather than as how this place got built.
   *
   * Real cities are heavy-tailed because the twentieth century ASSEMBLED them:
   * fine nineteenth-century lots bought up in twos and fours and eights for a
   * department store, a bank, a full-block tower — hardest downtown, where the
   * land was worth the assembly cost, and barely at all on the edge, where it
   * never was. So the stop-target gets a fat right tail scaled by heat, and
   * the 25-footer survives next door to the assembled site, which is exactly
   * what a real downtown block looks like.
   */
  /**
   * A DISTRICT MAY CARRY ITS OWN LOT CONVENTION, which is the other half of the
   * same fact. The flavour says what the ground is FOR — offices, housing,
   * yards — and that is an economic statement the engine reads. How the ground
   * was CUT UP is a separate one, and it is the one you can see from the
   * pavement: a Baltimore rowhouse block is 5 m of frontage on a 30 m depth,
   * a streetcar suburb is 15 m on 35, a 1960s estate is one parcel for the
   * whole block. Two districts can be `resi` in the engine's sense and be
   * completely different places to walk down, and until this override existed
   * they could not be, because `lot` was a property of the flavour alone.
   *
   * `[t0, t1, min, maxDepth, jitter]`, exactly as FLAVOR.lot — the district's
   * entry replaces the flavour's when it is present, and nothing else about
   * the flavour moves.
   */
  const lotOptOf = (name, heat = 0, sub = 1) => {
    const fl = flavorOf(name);
    const [t0b, t1b, min, maxDepth, jitter] = cfg.districts[name]?.lot ?? fl.lot;
    const t0 = t0b * sub, t1 = t1b * sub;
    const k = (fl.assemble ?? 1) * (0.45 + 0.75 * Math.max(0, Math.min(1, heat)));
    return {
      target: () => {
        const u = rand();
        const mult =
          u > 1 - 0.045 * k ? rr(5.0, 13) :      // a full block, or most of one
          u > 1 - 0.115 * k ? rr(2.4, 4.8) :     // four or six lots thrown together
          1;                                      // never sold, never merged
        return rr(t0, t1) * mult;
      },
      min, maxDepth, jitter,
    };
  };

  // A CITY HAS MORE THAN ONE KIND OF ZONING DISTRICT.
  //
  // This only ever emitted C-2 through C-8 — commercial, everywhere, including
  // the working waterfront and the row housing. The engine reads the first
  // letter of this string to decide what may be built on a site
  // (dev.ts useForZone: "M" -> industrial, "R" -> multifamily), so BOTH of
  // those branches were unreachable and the demand fallback beneath them can
  // return office, mixed, retail or multifamily but never industrial. Measured
  // across thirty-four centuries: the city and its rivals broke ground on zero
  // industrial buildings, ever. Every shed standing in the port at year 100 was
  // one the generator placed at year zero.
  //
  // Real zoning codes name the use: M for manufacturing, R for residence, C for
  // commercial, with the number carrying the bulk allowance. Emitting the
  // letter the district actually is costs nothing and turns two dead branches
  // of the engine back on.
  // ---------------------------------------------------------------------
  // THE BULK ALLOWANCE, AND WHY IT IS NOW DERIVED FROM THE FABRIC.
  //
  // This was `flavor.far + heat² · 22`, set independently of everything that
  // decides what actually gets built. The two numbers had no relationship and
  // drifted a very long way apart. Measured on the shipped island: the MEDIAN
  // parcel was built to FAR 1.86 and zoned for FAR 16.5 — nine times what
  // stands on it — and 99% of built parcels were zoned above three times their
  // built form. For scale, New York's densest Midtown commercial districts run
  // FAR 15-21; this island was handing that allowance to its median lot.
  //
  // That is not a cosmetic mismatch, because the LAND PRICE IS A RESIDUAL and
  // the residual prices the envelope you are allowed to build, not the one that
  // is there. So the model correctly concluded that essentially every parcel in
  // the city was a teardown. Measured before this change: by year 10, 69% of
  // built parcels were worth more as bare dirt than as standing buildings, the
  // median parcel's land was 109% of its improved value, and real land went
  // from $98/sf to $1,918/sf in a decade — reaching $4,000/sf, about $175M an
  // acre, by year 20. Prime Manhattan is $1,000-2,000/sf. The residual was
  // doing correct arithmetic on a fictional envelope.
  //
  // It also could not see the build-out preset at all, so a Landing town of
  // one-storey sheds was zoned exactly like a Metropolis.
  //
  // So the allowance is anchored to the fabric the generator actually produces
  // — the same expression that sets a block's typical height, read at this
  // district's flavour and this heat — times a HEADROOM that widens toward the
  // middle of town. That headroom is the real quantity: a city zones its centre
  // for what it hopes to become and its edges for roughly what is there, and
  // the gap between the two is where redevelopment lives. Making it a gradient
  // rather than a constant is what turns "every lot is a teardown" into "some
  // lots are, and finding them is the game".
  const zoneFar = (name, heat) => {
    const fl = flavorOf(name);
    // The typical building this district puts up at this heat. Mirrors the
    // block datum below: a base storey count the preset scales, plus what dear
    // ground adds, at the mean of the `ambition` draw.
    const typFloors = ((fl.maxFloors <= 5 ? 2.0 : 3.3) * (fl.rise ?? 1) * (DZ.base ?? 1)
      + heat * heat * 7.5 * (fl.matGain ?? 1) * DZ.mat) * 1.1 * tallerFor(name, heat);
    // Coverage of an ordinary building; towers cover less and are the reason
    // the core needs headroom rather than a bigger typical.
    const typFar = Math.max(0.7, typFloors * 0.68);
    // HEADROOM DOUBLED, AND WHERE IT IS DOUBLED IS THE POINT.
    //
    // This was 2.0 at the fringe rising to ~6.5x downtown, which produced a
    // mean allowance of 8.7 FAR across the standard city — a town zoned about
    // as generously as outer Queens, everywhere, including its Wall Street.
    // Real zoning is far more lopsided than that: a downtown core carries
    // 15-25 FAR as of right (midtown Manhattan's C5-3 is 15 plus bonuses;
    // Chicago's Loop runs to 16 with premiums), while the fringe of the same
    // city stays at 2-3 and does not move for a century. The gap between the
    // two IS the redevelopment map.
    //
    // So the fringe barely moves (2.0 -> 2.4) and the core roughly doubles,
    // landing the top decile in the low-to-mid 30s where a genuine tower is
    // legal as of right. The exponent moves 2 -> 2.5 for the same reason:
    // making the gradient steeper is what keeps a doubled allowance from
    // becoming a uniform giveaway. The 38 cap is untouched and remains a guard.
    //
    // The land market was made ready for this first and deliberately, because
    // a residual that underwrites the maximum envelope by fiat would simply
    // double every prime ask overnight: see the size-aware lease-up carry in
    // value.ts (a big scheme fills at the market's pace, not its own), the
    // no-bid decay in comps.ts (silence is evidence), and the sales-comparison
    // governance in landRead. Measured after those three, doubling here moves
    // median land +9% rather than +100%.
    // AND THE CAP MUST STAY A GUARD, WHICH IS WHY THE MEAN DID NOT QUITE
    // DOUBLE. The brief was "double the average FAR limit". Three
    // parameterisations that actually reach a mean of 17-18.6 were measured,
    // and all three put 12-14% of every parcel in the city flat on the
    // ceiling — 38, then 46, then 48. That is a clamp holding up the
    // distribution rather than guarding its tail (fake number five), and it
    // flattens the top of the gradient into one number exactly where the
    // interesting variation should be. It is also past the record: the most
    // generous as-of-right envelope in the US is Hudson Yards at ~33 FAR and
    // midtown Manhattan's C5-3 at 15 before bonuses, so a CITYWIDE MEAN of 18
    // is not a dense city, it is no city that has ever existed.
    //
    // So the gradient does the work and the ceiling stays untouched. Measured
    // on seeds 0/1/2 AFTER the demand-shape overhaul (#124) that this headroom
    // reads through `heat`: mean 8.0-8.7 -> 12.2-13.3 (+52%), p90 18-21 ->
    // 33-37.5 (tower-legal as of right), fringe 2.0 -> 2.4 (which is what a
    // real fringe does over a century). Bind rate: 0.0% on all three seeds.
    //
    // IF MORE IS WANTED, the honest lever is the CAP and the argument has to be
    // about the cap: raising it is a claim about what this city's densest
    // district is, and it should move with a named precedent rather than to
    // make a mean come out right.
    const headroom = 2.4 + 9.4 * TM.pow(heat, 2.5);
    return Math.round(Math.max(2.4, Math.min(38, typFar * headroom)) * 10) / 10;
  };

  function zoningFor(name, heat) {
    const flavor = cfg.districts[name]?.flavor ?? "core";
    const far = zoneFar(name, heat);
    let z;
    if (flavor === "industrial") {
      // M1 light manufacturing, M2 general, M3 heavy — bulk rises with the FAR
      // the district actually carries.
      z = far >= 5 ? "M3" : far >= 3 ? "M2" : "M1";
    } else if (flavor === "resi") {
      z = far >= 9 ? "R8" : far >= 6 ? "R6" : "R4";
    } else {
      z = far >= 24 ? "C-8" : far >= 18 ? "C-6" : far >= 12 ? "C-5" : far >= 8 ? "C-4" : "C-2";
    }
    return { z, commfar: far, resfar: far };
  }
  function vacancyP(name, heat) {
    const edge = TM.pow(1 - heat, 1.5);
    // THE MULTIPLIER GOES OUTSIDE THE ORIGINAL CLAMP, and that ordering is the
    // whole point. Folding it inside and widening the floor from 0.2 to 0.06
    // changed the DEFAULT town — the 0.2 was binding on core and resi lots at
    // high heat (0.26 x 0.42 = 0.109), so downtown got measurably less vacant
    // for everybody, from an option nobody had switched on. Clamped first, then
    // scaled, `village` is exactly the town it has always been and every other
    // preset is a stated multiple of it.
    const base = Math.min(0.88, Math.max(0.2, flavorOf(name).vac * (0.42 + 1.05 * edge)));
    // The maturity multiplier rides the same edge gradient rather than
    // flattening it: a built-up city fills its centre first and still has gaps
    // on the industrial fringe, which is where the gaps actually are.
    return Math.min(0.88, Math.max(0.05, base * (DZ.vac ?? 1)));
  }

  const FOUNDED = cfg.cores?.[0]?.xy ?? [0, 0];
  const FOUND_MAX = (() => {
    let m = 1;
    for (const q of innerRing) m = Math.max(m, dist(FOUNDED, q));
    return m;
  })();
  const growthRing = (p) => Math.min(1, dist(p, FOUNDED) / FOUND_MAX);
  // LOTS GROW TOWARD THE EDGE (2026-10-10). A town is platted in the order it
  // grows: the founding core on narrow, deep lots a shop or a row house fills
  // (25-35 ft fronts, 2,500-5,000 sf), and each later ring on bigger ones as
  // land gets cheaper with distance — the lot-size gradient every US metro
  // shows. The median lot under a new single-family house is about 8,000-
  // 8,500 sf (Census Survey of Construction); the core conventions here run
  // 3,500-10,000 sf. So the area band and the frontage are multiplied from 1 inside 40% of the way to the shore up to 2.2 at the
  // water, smoothly: the outer ring reads as houses on yards. It follows
  // distance, not the district's name — a frontier core district runs half
  // way to the shore. Industrial keeps its yards. Read from position, no draw.
  const SUBURB_FROM = 0.30, SUBURB_GAIN = 1.8;
  const suburbMult = (p, district) => {
    if (HAND) return 1;       // no suburbs on this island: its lot sizes are the tax roll's
    const fl = district?.flavor;
    if (fl === "industrial") return 1;
    const t = Math.max(0, Math.min(1, (growthRing(p) - SUBURB_FROM) / (1 - SUBURB_FROM)));
    return 1 + SUBURB_GAIN * t * t * (3 - 2 * t);
  };
  const RING_W = 0.60;
  const pendingYears = [];
  function yearFor(name, at) {
    const [a0, a1, p, b0, b1] = flavorOf(name).yr;
    const u0 = rand();
    const mode = rand() < p;
    const rec = { name, ring: growthRing(at), u0, a0, a1, b0, b1, mode, year: 0 };
    pendingYears.push(rec);
    return rec;
  }
  function settleYears() {
    if (!pendingYears.length) return;
    const mean = pendingYears.reduce((a, r) => a + r.ring, 0) / pendingYears.length;
    for (const r of pendingYears) {
      const ring = 0.5 + (r.ring - mean);
      const u = Math.min(1, Math.max(0, r.u0 * (1 - RING_W) + ring * RING_W));
      r.year = Math.round(r.mode ? r.a0 + (r.a1 - r.a0) * u : r.b0 + (r.b1 - r.b0) * u);
      if (r.pf) r.pf.properties.yearbuilt = r.year;
      if (r.bf) r.bf.properties.cnstrct_yr = r.year;
    }
  }

  // A surveyed city names its retail spines outright — the avenues,
  // Broadway, the wide crosstown streets — as centre lines with their real
  // roadway width, and the distance is taken to the kerb, which is what the
  // distance to a boulevard's reservation edge measures on a generated town.
  const CORRIDORS_M = [...(cfg.corridors ?? []), ...arterialEdges];
  const corridorDist = (p) => {
    let best = Infinity;
    for (const r of DIAG_M) best = Math.min(best, inRing(p, r) ? 0 : distToRing(p, r));
    for (const { line, w } of CORRIDORS_M) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i], b = line[i + 1];
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const L2 = ex * ex + ey * ey;
        let t = L2 > 1e-12 ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = p[0] - a[0] - ex * t, dy = p[1] - a[1] - ey * t, reach = best + w / 2;
        if (TM.plain && dx * dx + dy * dy > reach * reach * (1 + 1e-9)) continue;   // plainly farther than the best so far
        best = Math.min(best, Math.max(0, TM.hypot(dx, dy) - w / 2));
      }
    }
    return Number.isFinite(best) ? best : 9999;
  };
  const cornerLot = (lotRing, blockRing) => lotRing !== blockRing
    && blockRing.some((v) => lotRing.some((q) => Math.abs(q[0] - v[0]) < 0.05 && Math.abs(q[1] - v[1]) < 0.05));

  const FULL = cfg.density === "metropolis";
  /**
   * THE SHOPS: what share of this building's floor is shops, drawn from the real
   * buildings of its neighbourhood, height and use that face the same kind of
   * street (stock.py `shops`): avenues and wide streets are lined with them, side
   * streets are not. Hashed off the deed, so the lots and buildings do not move.
   */
  const shopOf = (stock, rec, bbl, lotArea, lotRing, street) => {
    if (rec[3] === "K2") return 1;
    if (rec[3] === "G1") return 0;
    // the street it is filed on: the one its longest kerb faces, as an address is given
    let ave = false, front = 0;
    lotRing.forEach((a, i) => {
      const b = lotRing[(i + 1) % lotRing.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > front && distToRing(m, street) < 0.35) { front = len; ave = corridorDist(m) < 2; }
    });
    const sf = lotArea * (rec[1] / 100), n = HAND.shopSf.length + 1;
    const size = HAND.shopSf.filter((v) => sf >= v).length;
    const L = stock.shops[((ave ? n : 0) + size) * 2 + (rec[3][0] === "O" || rec[3][0] === "E" ? 1 : 0)];
    let x = 2166136261;
    for (const ch of `shop:${bbl}:${cfg.seed}`) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619); }
    x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995); x ^= x >>> 15;
    return +Math.min(1, L[Math.floor(((x >>> 0) / 4294967296) * L.length)] / 100 / rec[0]).toFixed(4);
  };
  let handHeld = 0;                 // records whose floors the plate could not carry
  const parcels = { type: "FeatureCollection", features: [] };
  const buildings = { type: "FeatureCollection", features: [] };
  const builtLots = [];   // the landmark pass picks its sites out of this
  const towerSolves = new Map();   // bbl -> the tower's footprint solve (plan 7)
  let blockNo = 1, binNo = 1000001;

  // ------------------------------------------------------ THE STREET DIRECTORY
  //
  // ONE NAME PER BLOCK WAS NOT ONE BLOCK PER NAME. Each block drew a street
  // from a 6-13 name district pool with no memory, so a district of forty
  // blocks reused every name several times over and the tax roll carried
  // ~190 colliding addresses per island — two "23 Water St" deeds in the same
  // district. Both halves of the fix are pure functions of block order and
  // the draw the block already made, so the stream sees nothing new.
  //
  // Names: the block's pick stands if the name is unfiled; otherwise the pool
  // is walked from the picked entry for the first unused name, and when the
  // pool is spent the surveyor does what surveyors did — extends it
  // ("North Water St", "Upper Bank St"). Numbers: every block face gets its
  // own century on its street — the American hundred-block convention — so a
  // number can never repeat even when a name does.
  const usedStreetNames = new Map();  // district -> Set of names already filed
  const nextNoOnStreet = new Map();   // street -> first house number not yet used
  const NAME_EXT = ["North", "South", "East", "West", "Upper", "Lower", "New", "Old"];
  const dedupStreetName = (d2, picked, pool) => {
    let used = usedStreetNames.get(d2);
    if (!used) { used = new Set(); usedStreetNames.set(d2, used); }
    let name = picked;
    if (used.has(name)) {
      const i0 = Math.max(0, pool.indexOf(picked));
      for (let j = 1; j < pool.length && used.has(name); j++) name = pool[(i0 + j) % pool.length];
      for (let e = 0; used.has(name) && e < NAME_EXT.length * pool.length; e++) {
        name = `${NAME_EXT[e % NAME_EXT.length]} ${pool[(i0 + Math.floor(e / NAME_EXT.length)) % pool.length]}`;
      }
      // Past 8x the pool the name repeats and the hundred-block numbering
      // below still keeps every address unique.
    }
    used.add(name);
    return name;
  };

  // WHERE A YOUNG TOWN IS EMPTY (plan 3). Vacancy used to be rolled lot by
  // lot against a mild edge gradient, and the young presets' multiplier
  // (2-2.5x) pushed even downtown to half empty: the gaps were salt and
  // pepper across the whole plat, the centre as holed as the outskirts. A
  // town does not fill like that. It builds out from where it was founded
  // and along its main streets; a neighbourhood platted later is emptier
  // than one platted first; and the land nobody has got to yet comes in
  // whole blocks, because a builder takes a block at a time.
  //
  // So every block gets a SETTLEMENT ORDER — distance from the founding
  // point, how hot its ground is, how far from a corridor, a later-platted
  // district's lag, a block's own luck — and a lot is vacant on a steep
  // logistic past a FRONTIER. The frontier is solved, not tuned: it is placed
  // so the town's expected vacant area equals what the old per-lot rule gave
  // the same preset, so each density rung keeps exactly the share of empty
  // ground the owner set for it and only WHERE it lies changes. Every weight
  // below is a shape parameter chosen by eye on the plat (tools/plat-svg),
  // not fitted to any economic outcome. Hashes, not rand(): the pre-pass must
  // not move the stream the lot loop draws from.
  const settleOf = new Map();
  let settleFrontier = 0;
  const SETTLE_W = 0.055;
  // INFILL: even a settled core keeps its gaps — surface car parks, a burnt
  // lot, an estate nobody has sold. American downtowns commonly carry a tenth
  // or more of their land as surface parking; 8% is the floor here, which also
  // keeps the player a handful of prime sites in the centre.
  const SETTLE_INFILL = 0.08;
  const settleP = (sc) => SETTLE_INFILL + (0.97 - SETTLE_INFILL) / (1 + TM.exp(-(sc - settleFrontier) / SETTLE_W));
  if (PLAN_V >= 3) {
    const h32 = (str) => { let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995); x ^= x >>> 15; return (x >>> 0) / 4294967296; };
    const rows = [];
    blocks.forEach((block, bi) => {
      const st = block.inset;
      if (block.circus || block.gore || !st) return;
      const area = polygonArea([st]);
      if (area < (block.flatiron ? 150 : 420)) return;
      const bc = centroid(st);
      const d = block.district;
      const h = coreHeat(bc);
      const corr = Math.min(1, corridorDist(bc) / 220);
      const lag = (h32("district:" + d + ":" + cfg.seed) - 0.5) * 0.24;      // platted earlier or later
      const luck = (h32("block:" + bi + ":" + cfg.seed) - 0.5) * 0.16;        // a builder got here, or not yet
      const flav = (flavorOf(d).vac - 0.3) * 0.8;                              // industrial and new districts emptier
      const sc = 0.45 * growthRing(bc) + 0.35 * (1 - h) + 0.12 * corr + lag + luck + flav;
      settleOf.set(block, sc);
      rows.push({ sc, area, p0: block.flatiron ? 0 : vacancyP(d, h) });
    });
    // place the frontier so the expected vacant area matches the old rule
    const want = rows.reduce((a, r) => a + r.area * r.p0, 0);
    let lo = -1, hi = 2;
    for (let it = 0; it < 50; it++) {
      settleFrontier = (lo + hi) / 2;
      const got = rows.reduce((a, r) => a + r.area * settleP(r.sc), 0);
      if (got > want) lo = settleFrontier; else hi = settleFrontier;
    }
  }

  for (const block of blocks) {
    const street = block.inset;
    // The circus plinth is monument ground and a gore is a traffic island —
    // neither is a tax lot; see THE WEDGE RULE and THE CIRCUS IS GREEN. A
    // flatiron block passes at the 150 m2 inset floor rather than 420: the
    // whole point of the wedge rule is that the remnant carries a building
    // instead of standing as unprogrammed pavement.
    if (block.circus || block.gore) continue;
    if (!street || polygonArea([street]) < (block.flatiron ? 150 : 420)) continue;
    const bc = centroid(street);
    const d = block.district;
    const heat = coreHeat(bc);
    let houseNo = Math.round(rr(1, 60));
    const streetPool = cfg.streets[d] ?? cfg.streets.default;
    const namedStreet = dedupStreetName(d, pick(streetPool), streetPool);
    // This block's base number on each street it addresses onto, allocated at
    // first use from the street's running maximum, rounded up to the next
    // hundred. Within a block `houseNo` (and the avenue sequence) only climb,
    // so (street, number) is unique on the whole plat.
    const numberBase = new Map();
    const aveSeq = new Map();
    const numberOn = (streetName, n, wantBase) => {
      let base = numberBase.get(streetName);
      if (base === undefined) {
        const next = nextNoOnStreet.get(streetName) ?? 0;
        // `wantBase` lets an avenue ask for the century its cross street
        // earns it; the running maximum still wins, so no number repeats.
        base = Math.max(wantBase ?? 0, next === 0 ? 0 : Math.ceil(next / 100) * 100);
        numberBase.set(streetName, base);
      }
      const no = base + n;
      if (no >= (nextNoOnStreet.get(streetName) ?? 0)) nextNoOnStreet.set(streetName, no + 1);
      return no;
    };
    // ------------------------------------------------------ THE CORNICE LINE
    //
    // Measured on the generated city: the mean spread of building heights
    // WITHIN a block was 7.1m against 7.9m BETWEEN blocks — a ratio of 0.90,
    // which says a block was very nearly as jumbled inside itself as the whole
    // city was across all of it. Streets do not look like that. The buildings
    // on one block went up in the same decade, under the same code, for the
    // same rents and the same tenants, and they meet the sky along a shared
    // line. That line is why a street wall reads as a WALL and not as a bar
    // chart, and it is the reason a tower is legible when one does break it.
    //
    // So height is rolled ONCE here, for the block, and each building is
    // mostly that with a little of its own on top. Towers ignore it entirely —
    // a tower that respected the cornice would not be a tower.
    //
    // The datum is not read off the value surface alone. Blocks differ because
    // they were built at different moments, for different money, by people with
    // different nerve — a block that went up in one go for a syndicate is taller
    // than the block behind it that filled in lot by lot over forty years, and
    // they can be the same distance from the same corner. `ambition` is that,
    // and it is what makes the fabric read as having a HISTORY rather than as a
    // smooth function of distance from downtown.
    const blkFl = flavorOf(d);
    // AMBITION IS A DOWNTOWN LUXURY. The draw is kept (one rr, same stream
    // position) but its spread is damped where the ground is cheap: a syndicate
    // overbuilds a corner it believes in, nobody overbuilds the fringe, and at
    // full spread the fringe noise (±47% of a 2-4.6 floor base) was drowning
    // the whole core-to-fringe gradient. The damping is centred on the draw's
    // own mean (1.10) so the fringe keeps its height and loses its jumble.
    const ambition = 1.10 + (rr(0.58, 1.62) - 1.10) * (0.55 + 0.45 * heat);
    // `DZ.base` scales the pre-premium storey count — see the note on DENSITY.
    // Without it this term was a constant, and it is 80% of what an ordinary
    // building ends up being, so no preset could make a town low. `baseLift`
    // then bends that storey count toward the core — see its note.
    const bz = DZ.base ?? 1;
    const blockDatum = Math.max(1, Math.round(
      ((blkFl.maxFloors <= 5 ? rr(1, 3) : rr(2, 4.6)) * (blkFl.rise ?? 1) * bz * baseLift(heat)
       + heat * heat * 7.5 * (blkFl.matGain ?? 1) * DZ.mat * rr(0.45, 1.05)) * ambition * tallerFor(d, heat),
    ));

    const lots = [];
    const fullBlockP = cfg.districts[d].fullBlockP ?? 0.05;
    // A flatiron takes the full-block branch WITHOUT a roll — the geometry
    // decided it in the wedge pass, before any draw, so the outcome is a fact
    // of the plat rather than of rand state.
    // ...but a full-block deed is a COMPACT block taken by one owner — the
    // department store, the estate, the bank. A terrace hundreds of metres
    // long between two close streets is not a site anybody assembles; won by
    // the same roll it became one deed 40 times longer than it is wide. The
    // roll is still drawn (same stream position); a strip past the stake
    // aspect is subdivided whatever it rolls.
    const stripBlock = (() => {
      const ax = longestEdgeAngle(street);
      const sA = extentAlong(street, ax).span, sB = extentAlong(street, ax + Math.PI / 2).span;
      return Math.max(sA, sB) > 6.5 * Math.min(sA, sB);
    })();
    const ground = FRONTAGE && !block.flatiron && !block.realLots ? trimNeedles(street) : street;
    // A WHOLE-BLOCK DEED IS A SMALL BLOCK. The department store, the bank,
    // the estate took a block — a Portland 200 x 200 ft block (3,700 m2) or
    // the like. On plan 4's real-sized blocks the same roll handed whole
    // 15,000 m2 blocks to one warehouse; past the small block the roll is
    // still drawn (same stream) and the block is platted, where the tail of
    // assembled sites still takes up to a row of it.
    const wholeOk = !FRONTAGE || polygonArea([ground]) <= 4000;
    if (block.realLots) for (const rl of block.realLots) lots.push(rl.ring);
    else if (block.flatiron) lots.push(street);
    else if (rand() < fullBlockP && !stripBlock && wholeOk) lots.push(ground);
    else {
      const pl = HAND ? platHand(ground, HAND.stock[d], block.oneRow) : FRONTAGE ? platBlock(ground, d, heat, block.oneRow) : null;
      if (pl) { lots.push(...pl.lots); ALLEYS_M.push(...pl.alleys); }
      else splitLots(ground, lotOptOf(d, heat, suburbMult(centroid(ground), cfg.districts[d] ?? {})), lots);
      absorbSlivers(lots);
      // The fallback splitter only halves, and halving a wedge leaves the
      // point on one piece; plan 8 paves that point too, as the block-level
      // trim already does (a 19.5-degree corner lot on seed 20261 otherwise).
      if (FRONTAGE && PLAN_V >= 8) for (let i = 0; i < lots.length; i++) lots[i] = trimNeedles(lots[i]);
      // NATURAL STREETS: a row cut square across a block whose end runs at a
      // slant leaves a triangle at the end of the row — a needle lot. It goes
      // to its neighbour in the row, as a surveyor would have drawn the end lot.
      if (HAND || cfg.streetPlan === "natural") absorbSlivers(lots, (r) => minCornerDeg(r) < 30);
    }

    let lotNo = 1;
    const blockZ = HAND ? gauss2() : 0;       // how tall this block runs, as a rank (stock.py `rho`)
    const blockCorners = street;
    const turns = FRONTAGE ? turningCorners(street) : null;
    for (const [li, lotRing] of lots.entries()) {
      const real = block.realLots?.[li];
      const areaM2 = polygonArea([lotRing]);
      // a surveyed lot is a deed whatever its size; only the cutter's own
      // crumbs fall under the floor
      if (areaM2 < (real ? 20 : 70)) continue;
      const lotArea = Math.round(areaM2 * 10.7639);
      const c = centroid(lotRing);
      const h = coreHeat(c);
      const zone = zoningFor(d, h);
      // Frontage facts, computed once: the class ladder reads the same corner
      // flag and corridor distance the tax record files further down.
      const corrM = Math.round(corridorDist(c));
      const high = highStreets.length > 0 && onHighStreet(c);
      // Plan 4: a corner is a lot at a vertex where the street actually turns.
      // The older test counted ANY shared block vertex, so every lot on a
      // shore-clipped block — whose kerb is a polyline of near-straight
      // vertices — filed as a corner.
      const corner = turns
        ? lots.length > 1 && turns.some((v) => lotRing.some((q) => Math.abs(q[0] - v[0]) < 0.05 && Math.abs(q[1] - v[1]) < 0.05))
        : cornerLot(lotRing, blockCorners);
      const fd = FRONTAGE ? frontageOf(lotRing, street, areaM2) : null;
      // A flatiron never rolls vacancy — the wedge is iconic exactly because
      // it is built, and a triangular grass lot on the sharpest corner in
      // town is the confetti this rule exists to retire.
      const vacant = block.flatiron ? false
        : HAND && FULL ? rand() < HAND.stock[d].vacant
        : PLAN_V >= 3 ? rand() < settleP(settleOf.get(block) ?? 0.5) : rand() < vacancyP(d, h);
      // A site assembled to Financial District scale is not a shopfront (plan 10): see classFor.
      const bigSite = PLAN_V >= 10 && !!cfg.districts[d].assembled && areaM2 / 620 >= 2;
      const drawn = vacant ? "V1" : classFor(cfg.districts[d].flavor, h, rand, { corrM, corner, bigSite, high });
      // MapPLUTO land uses 06/07 are factories and transport sites, 10
      // parking. A pier's large tax lot is not evidence of tower assembly.
      const survey = PLAN_V >= 22 && !vacant ? real?.landuse : undefined;
      const hand = HAND && !vacant
        ? recordFor(HAND.stock[d], lotArea, normCdf(Math.sqrt(HAND.rho) * blockZ + Math.sqrt(1 - HAND.rho) * gauss2())) : null;
      const deedNo = real ? Number(real.bbl) : 1000000000 + blockNo * 10000 + lotNo;
      const shop = hand ? shopOf(HAND.stock[d], hand, deedNo, lotArea, lotRing, street) : undefined;
      const cls = hand ? (hand[3] === "D0" || hand[3] === "RM" ? (shop > 0 ? "RM" : "D0") : hand[3]) : survey === "06" || survey === "07" ? "E9" : survey === "10" ? "G1" : drawn;
      // A surveyed lot keeps its own BBL — borough, block, lot, exactly as
      // the city files it — so a deed on this map is the deed in life.
      const bbl = deedNo;

      const yearRec = vacant || hand ? null : yearFor(d, c);
      const yearbuilt = hand ? hand[2] : 0;
      let floors = 0, bldgArea = 0, footprint = null, heightM = 0, isTower = false;
      if (hand) {
        // THE RECORD'S BUILDING. Its floors and floor area are the tax roll's for a
        // lot this size in this neighbourhood; a younger town (any build-out below
        // Fully built) stands proportionally lower by the preset's own base.
        // Only the plate a lift needs (plateFloors) can lower it: a record's lot
        // may have been squarer than this one.
        const young = (DZ.base ?? 1) / DENSITY.metropolis.base;
        floors = FULL ? hand[0] : Math.max(1, Math.min(DZ.peakCap, Math.round(hand[0] * young)));
        const far = (hand[1] / 100) * (floors / hand[0]);
        const party = lotRing.map((a, i) => {
          const b = lotRing[(i + 1) % lotRing.length];
          return distToRing([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], street) > 0.35;
        });
        const solve = (want) => {
          const ry = rearYard(lotRing, party, d);
          const front = party.every(Boolean);
          const cut = (dd) => erode(lotRing, (_a, i) => (ry ? (ry.rear[i] ? dd : party[i] ? ry.sideSB : ry.frontSB) : party[i] && !front ? 0.12 : dd));
          let lo = 0, hi = ry ? ry.depth * 0.92 : Math.sqrt(areaM2) * 0.6, best = cut(front ? 1.2 : 0.12);
          for (let k = 0; k < 9; k++) {
            const mid = (lo + hi) / 2, r = cut(mid), a = r ? polygonArea([r]) : 0;
            if (a > want * areaM2) { lo = mid; best = r; } else { hi = mid; if (a > 0) best = r; }
          }
          return best ?? erode(lotRing, 1.5) ?? insetRingPerp(lotRing, 1.2);
        };
        footprint = solve(Math.max(MIN_COVER, Math.min(0.95, far / floors)));
        const held = plateFloors(footprint, floors, cls, PLAN_V, RECORD_SLENDER);
        if (held < floors) { handHeld++; floors = held; }
        const realCov = footprint ? polygonArea([footprint]) / areaM2 : MIN_COVER;
        bldgArea = Math.max(1, Math.round(lotArea * Math.min(far, realCov * floors)));
        heightM = floors * 3.55 + rr(1, 4);
      } else if (!vacant) {
        const fl = flavorOf(d);
        // A TOWER GOES WHERE THE SITE IS.
        //
        // Height used to be rolled off heat alone, with a 1.2-point bonus if
        // the lot cleared 1,500 m2 — so a twenty-five-foot lot was very nearly
        // as likely to carry twenty storeys as the assembled site next door.
        // That is the density that reads as wrong: towers scattered through
        // row housing and four-storey walk-ups holding down the best corner in
        // the city. Nobody puts a tower on a site that cannot take one, and
        // everybody puts one on a site that can — which is the whole reason
        // anyone assembles land in the first place.
        const plate = areaM2 / 620;                    // 1.0 = an ordinary site
        const big = Math.max(0, Math.min(3.2, plate - 1));
        // THE FINANCIAL DISTRICT IS ASSEMBLED FOR TOWERS (plan 10). On the
        // real plat a big lot there is big because somebody assembled it to
        // build high: below Chambers, MapPLUTO's pre-2000 lots over 20,000 sf
        // stand a median 21 floors, and the 0.055 site weight gave them 6-7.
        // The weight and the cap are the ones that put the generated district
        // back on MapPLUTO's counts. Only a district flagged `assembled`
        // (manhattan.mjs) takes them: Midtown on the same core preset already
        // stands taller than the record, and generated islands' lots were cut
        // by this file rather than assembled.
        const assembled = PLAN_V >= 10 && !!cfg.districts[d].assembled;
        const towerP = assembled
          ? Math.min(TOWER_P_CORE_CAP, (h * h * 0.16 + TOWER_P_CORE_SITE * big) * fl.towerGate * DZ.towerP)
          : Math.min(0.40, (h * h * 0.16 + 0.055 * big) * fl.towerGate * DZ.towerP);
        // ------------------------------------------------------- THE MAT
        //
        // THE CITY WAS A PLATEAU. Measured across the whole heat surface, in
        // five equal bands from the coldest ground to the dearest: the median
        // building was THREE STOREYS at heat 0.07, and THREE STOREYS at heat
        // 1.00. p90 crawled from four floors to six. Only the 99th percentile
        // moved at all. So the skyline was a flat carpet of walk-ups with a
        // handful of towers standing in it like flagpoles, and the towers were
        // never the problem — the carpet was.
        //
        // What makes a downtown look like a downtown is not its tallest
        // building, it is that its ORDINARY building is eight storeys while
        // the ordinary building four blocks out is three. That gradient is
        // the whole read of a city from the air, and it is the one thing the
        // generator did not have. `mat` is it: the floor count that dear
        // ground adds to everything standing on it, before any tower rolls.
        // It is squared in heat because land value is, and it is scaled per
        // district because a dear block in a row-house neighbourhood gets
        // brownstones, not a mid-rise.
        const up = tallerFor(d, h);
        const mat = h * h * 7.5 * (fl.matGain ?? 1) * DZ.mat * up;
        const hSpread = fl.heightSpread ?? 1;
        let coverage;
        // Public/institutional campuses (08) follow the block fabric. Their
        // large parcel is a service footprint, not an assembled tower site.
        if (areaM2 > 240 && rand() < towerP && survey !== "08") {
          // An assembled core site's tower reaches further up the heat
          // (plan 10): the 23-floor top of the spread left the Financial
          // District with five buildings past fifty against MapPLUTO's
          // fifteen. Calibrated, as TOWER_P_CORE_* are.
          floors = Math.round((rr(7, 12) + h * h * rr(10, assembled ? TOWER_H_CORE : 23)) * DZ.tower * (0.86 + 0.20 * Math.min(2.4, plate)) * up);
          coverage = PLAN_V >= 14 ? rr(MIN_COVER, 0.72) : rr(0.42, 0.58);
          isTower = true;
        } else if (fl.maxFloors > 5 && rand() < 0.18 + h * 0.34) {
          floors = Math.round(rr(3, 6) * (fl.rise ?? 1) * (DZ.base ?? 1) * baseLift(h) + mat * rr(0.55, 1.25));
          floors = Math.max(1, Math.round(floors * 0.22 + blockDatum * 1.20 * 0.78 + rr(-0.7, 0.7) * hSpread));
          coverage = rr(0.55, 0.72);
          if (PLAN_V >= 12) coverage = streetCover(cls, coverage, 0.55, 0.72);
        } else {
          floors = Math.round((fl.maxFloors <= 5 ? rr(1, 3) : rr(2, 4)) * (fl.rise ?? 1) * (DZ.base ?? 1) * baseLift(h) + mat * rr(0.22, 0.78));
          floors = Math.max(1, Math.round(floors * 0.20 + blockDatum * 0.80 + rr(-0.6, 0.6) * hSpread));
          coverage = rr(0.6, 0.78);
          if (PLAN_V >= 12) coverage = streetCover(cls, coverage, 0.6, 0.78);
        }
        // Industrial yards read wide and low; office cores read narrower plates.
        const massAspect = fl.massAspect ?? 1;
        if (massAspect > 1.05) coverage = Math.min(0.88, coverage * massAspect);
        else if (massAspect < 0.95) coverage = Math.max(PLAN_V >= 14 ? MIN_COVER : 0.48, coverage * massAspect);
        // A tall building does not cover its lot the way a walk-up does: the
        // core, the light and the setback all take plate off it as it climbs.
        if (floors > 6) coverage *= Math.max(0.72, 1.0 - (floors - 6) * 0.012);
        if (PLAN_V >= 14) coverage = Math.max(MIN_COVER, coverage);
        floors = Math.min(floors, fl.maxFloors);
        // AND THE PRESET'S CEILING IS A CEILING. `peakCap` used to bind only on
        // the landmark pass, so an ordinary tower roll could sail past it: the
        // "low skyline" young town came out with an eighteen-floor building
        // against a stated cap of fourteen, and the note describing the preset
        // was wrong about the town it described. It is the town's tallest
        // building now, which is what the name says and what the menu promises
        // — and it is what makes the bottom of the ladder mean anything, since
        // "nothing above four floors" is the whole read of a place that has
        // barely been built.
        if (DZ.peakCap) floors = Math.min(floors, PEAK_CAP);
        if (cls === "G1") floors = Math.min(floors, 4);
        // SHOPS DO NOT STACK. Pure retail is one or two storeys — the second
        // floor already trades at a discount to the first and there is no
        // third. Anything taller with shops in it is a stacked building, and
        // that is a different building class entirely.
        if (cls === "K2") floors = Math.min(floors, 2);
        if (cls === "E9") floors = Math.min(floors, 4);
        floors = Math.min(floors, Math.max(1, Math.floor(Math.max(zone.commfar, zone.resfar) / coverage)));
        const side = Math.sqrt(areaM2);
        // ------------------------------------------------ THE PARTY WALL
        //
        // NOT ONE BUILDING IN THIS CITY TOUCHED ANOTHER.
        //
        // Every footprint was eroded by the SAME distance on every side, so a
        // row house pulled back from its neighbour exactly as far as it pulled
        // back from the street. Measured across three generated cities and
        // 4,684 lots: 66.9% of the average lot's perimeter abuts another lot
        // (median 72%), 50.3% of lots are midblock and 40.3% are corners — and
        // yet the minimum distance between any two buildings in New Alden was
        // 3.00 m and the median 3.51 m. A thousand freestanding boxes floating
        // inside their lots, with daylight down every party line.
        //
        // That is not a detail. It is why the city reads as a model railway
        // and not as a street: a real block is a CONTINUOUS WALL of masonry
        // with a serrated top, broken only where somebody knocked something
        // down. The buildings touch.
        //
        // So the erosion goes per-edge. An edge lying on the block perimeter
        // faces the street and keeps its setback; every interior edge is a
        // party line and gets almost nothing. The street setback is then
        // solved so the footprint still covers the SAME share of the lot it
        // did before — the shape changes, the area does not, and nothing
        // downstream of coverage moves by a square foot.
        const PARTY = 0.12;
        // plan 5: a notched lot is inset along its own shape (offsetEdges)
        //
        // AND A SETBACK TOO DEEP FOR THE SHAPE IS TOO DEEP, NOT A REASON TO
        // CLIP. Falling back to `erode` at each failed depth handed the
        // coverage solve below the very half-plane cut this exists to avoid,
        // exactly where it hurts most — a tower aims at ~45% coverage, deep
        // enough to tangle a notched lot's offset, and 130 Greenwich St came
        // out at 6% of its lot. A failed depth reads as "no building" so the
        // solve backs off to the deepest one the shape takes; `erode` is the
        // last resort only when even the party-wall depth fails.
        const notched = PLAN_V >= 6 && !isConvex(lotRing);
        const shrink = (r, dOf) => (notched ? offsetEdges(r, dOf)
          : PLAN_V >= 5 && !isConvex(r) ? offsetEdges(r, dOf) ?? erode(r, dOf) : erode(r, dOf));
        const party = [];
        for (let i = 0; i < lotRing.length; i++) {
          const a = lotRing[i], b = lotRing[(i + 1) % lotRing.length];
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          party.push(distToRing(mid, street) > 0.35);
        }
        const streetEdges = party.filter((x) => !x).length;
        // The solve, kept per building: a plan-7 tower is solved again at its
        // era's coverage once the years are settled (see THE PREWAR TOWER).
        const solveFoot = (coverage) => {
        let fp = null;
        if (streetEdges === 0) {
          // Landlocked: no frontage, so there is nothing to set back from.
          fp = shrink(lotRing, Math.max(1.2, (side * (1 - Math.sqrt(coverage))) / 2))
            ?? shrink(lotRing, 1.2) ?? erode(lotRing, 1.2) ?? insetRingPerp(lotRing, 1.2);
        } else if (FRONTAGE && rearYard(lotRing, party, d)) {
          // THE YARD GOES AT THE BACK (plan 4). The solve below found the
          // coverage by pulling the building back from the STREET — fine on a
          // squat lot, where the pull is a metre or two, but on a 25 x 100 ft
          // lot it set every row house ten metres behind the pavement with
          // the garden in front and the party walls running to the back
          // fence: a street of suburban setbacks in the middle of town. An
          // urban lot builds to the street line and keeps its open space at
          // the rear, which is what makes the block interior — the yards
          // backing onto each other or onto the alley — and the continuous
          // street wall the cornice note above is about. Housing keeps a
          // front garden in proportion to its depth; the yards are not here
          // (a working wharf is open to the street by necessity).
          const ry = rearYard(lotRing, party, d);
          const want = coverage * areaM2;
          const cut = (dd) => shrink(lotRing, (_ang, i) => (ry.rear[i] ? dd : party[i] ? ry.sideSB : ry.frontSB));
          let lo = 0, hi = ry.depth * 0.92, best = cut(0);
          for (let k = 0; k < 9; k++) {
            const mid = (lo + hi) / 2;
            const r = cut(mid);
            const a = r ? polygonArea([r]) : 0;
            if (a > want) { lo = mid; best = r; } else { hi = mid; if (a > 0) best = r; }
          }
          fp = best ?? erode(lotRing, 1.5) ?? insetRingPerp(lotRing, 1.2);
        } else {
          const want = coverage * areaM2;
          const cut = (dd) => shrink(lotRing, (_ang, i) => (party[i] ? PARTY : dd));
          let lo = 0, hi = side * 0.6, best = cut(0);
          for (let k = 0; k < 9; k++) {
            const mid = (lo + hi) / 2;
            const r = cut(mid);
            const a = r ? polygonArea([r]) : 0;
            if (a > want) { lo = mid; best = r; } else { hi = mid; if (a > 0) best = r; }
          }
          fp = best ?? erode(lotRing, 1.5) ?? insetRingPerp(lotRing, 1.2);
        }
        return fp;
        };
        footprint = solveFoot(coverage);
        if (PLAN_V >= 12) {
          const want = floors;
          floors = plateFloors(footprint, floors, cls, PLAN_V, slimAt(h));
          if (isTower && floors < want && floors <= 12) {
            // no draw: the tower's own coverage places it in its use's band
            isTower = false;
            coverage = PLAN_V >= 14 ? streetCover(cls, coverage, MIN_COVER, 0.72) : streetCover(cls, coverage, 0.42 * 0.72, 0.58);
            footprint = solveFoot(coverage);
            floors = plateFloors(footprint, Math.min(floors, Math.max(1, Math.floor(Math.max(zone.commfar, zone.resfar) / coverage))), cls, PLAN_V, slimAt(h));
          }
        }
        if (isTower && PLAN_V >= 7) towerSolves.set(bbl, { solveFoot, areaM2, lotArea, floors, zone, side, assembled: PLAN_V >= 10 && !!cfg.districts[d].assembled });
        const realCov = footprint ? polygonArea([footprint]) / areaM2 : coverage;
        bldgArea = Math.round(lotArea * realCov * floors);
        heightM = floors * 3.55 + rr(1, 4);
      }

      const landPsfBase = groundPsf(h);
      const assessland = Math.round(lotArea * landPsfBase * rr(0.85, 1.15) * 0.45);
      const bldgPsf = cls[0] === "O" ? rr(140, 280) : cls[0] === "D" ? rr(120, 230) : rr(70, 180);
      const assesstot = assessland + Math.round(bldgArea * bldgPsf * 0.45);
      const unitsres = cls[0] === "D" || cls === "S1" || cls === "RM"
        ? Math.max(1, Math.round((bldgArea * (cls === "D0" ? 0.9 : 0.45)) / 900)) : 0;

      let address;
      // The address is drawn either way, so a surveyed lot that has one
      // leaves the stream where it would have been.
      const realAddr = real?.address;
      if (block.numbered !== undefined && rand() < 0.25) {
        const ave = cfg.avenues[Math.abs(Math.round((block.u - block.uFifth) / 215)) % cfg.avenues.length];
        // An avenue number is keyed to its CROSS STREET: the block of Fifth
        // between 11th and 12th is the 1100s, on every real numbered grid.
        // The old form (houseNo*10+digit) burned ~700 numbers a block and
        // compounded to a 38,626 on a 1.3 km island; a per-block sequence
        // holds each block to one century. The digit draw keeps its stream
        // slot as the side-of-the-avenue parity.
        const seq = (aveSeq.get(ave) ?? 0) + 1;
        aveSeq.set(ave, seq);
        address = `${numberOn(ave, seq * 2 + (Math.round(rr(0, 9)) % 2), 100 * block.numbered)} ${ave}`;
      } else if (block.numbered !== undefined) {
        const n = block.numbered;
        const suf = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
        const gridSt = `${block.u < block.uFifth ? "W" : "E"} ${n}${suf} St`;
        address = `${numberOn(gridSt, houseNo)} ${gridSt}`;
      } else {
        address = `${numberOn(namedStreet, houseNo)} ${namedStreet}`;
      }
      if (realAddr) address = realAddr;
      // a natural town addresses every lot on the traced street it fronts
      if (natNaming) address = natAddress(lotRing, street) ?? address;

      parcels.features.push({
        type: "Feature",
        id: bbl,
        geometry: { type: "Polygon", coordinates: [[...lotRing.map(proj.toLL), proj.toLL(lotRing[0])]] },
        properties: {
          bbl: String(bbl),
          borough: cfg.abbr ?? "XX",
          block: String(block.real ?? blockNo), lot: String(real ? Number(real.bbl) % 10000 : lotNo),
          address,
          zonedist1: zone.z, commfar: zone.commfar, resfar: zone.resfar,
          bldgclass: cls, landuse: vacant ? "11" : cls === "G1" ? "10" : cls[0] === "O" ? "05" : "04",
          lotarea: lotArea, bldgarea: bldgArea, numfloors: floors,
          yearbuilt, assessland, assesstot, unitsres,
          cd: cfg.district, district: d,
          shorem: Math.round(distToRing(c, innerRing)),
          shoreamen: blkFl === FLAVOR.industrial ? 0 : 1,
          corridorm: corrM,
          corner: corner ? 1 : 0,
          // plan 4 only: a plan-3 campaign keeps exactly the record it had
          ...(shop !== undefined ? { shop } : {}),
          ...(FRONTAGE ? { lotfront: Math.round(fd.front * 3.28084), lotdepth: Math.round(fd.depth * 3.28084) } : {}),
        },
      });

      if (yearRec) yearRec.pf = parcels.features[parcels.features.length - 1];
      if (!vacant && footprint) {
        builtLots.push({ h, areaM2, floors, cls, lotArea, ...(high ? { high } : {}),
                         pf: parcels.features[parcels.features.length - 1],
                         street, bi: buildings.features.length, c, bbl });
        buildings.features.push({
          type: "Feature",
          id: binNo,
          geometry: { type: "Polygon", coordinates: [[...footprint.map(proj.toLL), proj.toLL(footprint[0])]] },
          properties: {
            bin: String(binNo++),
            base_bbl: String(bbl),
            heightroof: +(heightM * 3.28084).toFixed(1),
            cnstrct_yr: yearbuilt,
            groundelev: Math.round(rr(3, 20)),
          },
        });
        if (yearRec) yearRec.bf = buildings.features[buildings.features.length - 1];
      }
      houseNo += Math.round(rr(2, 8));
      lotNo++;
    }
    blockNo++;
  }

  // A trial cut asks only how many lots there are (index.mjs stretchFor).
  if (cfg.countOnly) return { lots: parcels.features.length };

  // Every lot is cut; now the years can be centred on them. See yearFor.
  settleYears();

  // ------------------------------------------------------ THE PREWAR TOWER
  //
  // Street plan 7. Every tower was drawn at 42-58% of its lot, thinned again
  // with height, whatever year it went up. That is the 1961 Zoning
  // Resolution's building — a slab standing back behind a bonus plaza — and
  // it is wrong for everything before it. A tower of 1890-1960 rose off its
  // whole lot: the 1916 resolution shaped what happened ABOVE the base (the
  // setbacks and the quarter-lot tower the massing step already draws, see
  // massing.mjs THE 1916 ENVELOPE), and before 1916 nothing shaped it at all
  // — 120 Broadway, the Equitable Building, covers its lot to the line and is
  // why the law was written. Measured on Manhattan below 14th Street before
  // this: towers of 10-19 floors on lots over 10,000 sf stood on 53% of
  // their lot at the median and 34% at the tenth percentile, so the
  // Financial District opened as towers on forecourts.
  //
  // The year is only known once every lot is cut (settleYears centres the
  // ages on the whole plat), so a tower's footprint is solved again here:
  // a prewar base covers 82-92% of its lot (light courts and a rear strip;
  // the shape-of-the-lot inset from plan 5), its floor count is held to the
  // zoning envelope at the new coverage, and its floor area, height, tax and
  // units follow. Postwar towers keep the plaza. The coverage is hashed from
  // the deed, not drawn, so nothing downstream of this moves in the stream.
  if (PLAN_V >= 7) {
    const byBbl = new Map(builtLots.map((b) => [b.bbl, b]));
    const hash = (str) => { let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995); x ^= x >>> 15; return (x >>> 0) / 4294967296; };
    for (const [bbl, t] of towerSolves) {
      const b = byBbl.get(bbl);
      if (!b) continue;
      const pp = b.pf.properties;
      if (!(pp.yearbuilt > 0) || pp.yearbuilt >= 1961) continue;
      const cov = 0.82 + 0.10 * hash(`prewar:${bbl}:${cfg.seed}`);
      const fp = t.solveFoot(cov);
      if (!fp) continue;
      const realCov = polygonArea([fp]) / t.areaM2;
      // PLAN 10: A PREWAR TOWER KEEPS ITS HEIGHT (in an `assembled`
      // district — the Financial District). Holding the floor count to
      // today's FAR at full-lot coverage cut a 30-floor tower on a FAR-15 lot
      // to 17 — but these buildings went up before FAR existed, and their
      // height was shaped by the 1916 setbacks the massing step draws, not
      // by a ratio. Floor area stays what the zoning envelope allows (the
      // base covers the lot, the setback tower above it is slimmer), so the
      // economics read the same building; only the chop goes.
      const keepHeight = t.assembled;
      let fl = keepHeight ? t.floors
        : Math.max(1, Math.min(t.floors, Math.floor(Math.max(t.zone.commfar, t.zone.resfar) / realCov)));
      if (PLAN_V >= 12) fl = plateFloors(fp, fl, pp.bldgclass ?? "", PLAN_V, slimAt(b.h));
      const bldg = keepHeight && fl === t.floors ? (pp.bldgarea || 1) : Math.round(t.lotArea * realCov * fl);
      const bldgOld = pp.bldgarea || 1;
      pp.assesstot = pp.assessland + Math.round((pp.assesstot - pp.assessland) * (bldg / bldgOld));
      if (pp.unitsres) pp.unitsres = Math.max(1, Math.round(pp.unitsres * (bldg / bldgOld)));
      pp.bldgarea = bldg;
      pp.numfloors = fl;
      b.floors = fl;
      const bf = buildings.features[b.bi];
      if (bf) {
        bf.geometry = { type: "Polygon", coordinates: [[...fp.map(proj.toLL), proj.toLL(fp[0])]] };
        bf.properties.heightroof = +((bf.properties.heightroof * fl) / t.floors).toFixed(1);
      }
    }
  }

  // --- decorative waterfront ------------------------------------------------
  //
  // ORNAMENT DRAWS FROM ITS OWN STREAM, and that is not tidiness, it is the fix
  // for a bug this block already caused once.
  //
  // Removing the harbour furniture deleted about a dozen `rand()` sites from the
  // ONE stream the whole generator shares, so every draw after it shifted — and
  // what comes after it is not ornament. `citygen.mjs` picks the PEAK LANDMARK'S
  // FLOOR COUNT at `tallest * rr(1.26, 1.46)` and its ASSESSED VALUE at
  // `bldgarea * rr(200, 340)`, on a real tax lot, further down this same
  // function. Taking some scenery off the water silently changed the tallest
  // building in every existing save and what the assessor thinks it is worth.
  //
  // `swans.ts` had already worked this out and wrote down why: "drawing from the
  // shared stream here would shift every downstream consumer of it... which
  // turns 'this build added swans' into 'this build changed everything'." Same
  // reasoning, same remedy. Decoration now has a stream of its own, derived from
  // the city seed so it is still deterministic, and nothing that can be seen but
  // not owned can move anything that can be owned. Adding or deleting a boat is
  // free from here on.
  const drand = mulberry32((cfg.seed ^ 0x5eaf00d) >>> 0);
  const drr = (a, b) => a + (b - a) * drand();
  // Everything here carries a `deco` kind so the renderer can COLOR it — a
  // navy hull, a white wheelhouse, an ochre crane — instead of the fleet of
  // uniform grey boxes the harbor used to be.
  // THE HARBOUR FURNITURE IS GONE, BY REQUEST.
  //
  // Owner: "i am really not a fan of the 'dock' / 'harbor' looking like
  // structures, we should remove them from the game."
  //
  // Emptied at the source rather than deleted emitter by emitter, because the
  // piers are the root of all of it: the sheds sit on them (`slice(0, 4)`
  // below), the piles and bollards dress their edges, the channel buoys are
  // placed seaward of their tips, and the landscape layer draws them as
  // `kind: "pier"` polygons. One empty array and every one of those loops
  // produces nothing. The ships and the quay cranes are separately sourced and
  // are switched off where they are read.
  //
  // NOTHING STRUCTURAL DEPENDS ON THEM, which is why this is safe: piers carry
  // `base_bbl: ""` and are never parcelled, no block or lot is generated on
  // one, and no demand, transit, zoning or employment term reads them. The
  // coastline is its own feature and is untouched, so the harbour is still a
  // harbour — it just has nothing industrial standing in it.
  //
  // The lighthouse stays. It is a landmark on a headland rather than a dock.
  const PIERS_M = [];
  let decoN = 1;
  function addDeco(ringM, topM, baseM = 0, kind = "shed") {
    buildings.features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...ringM.map(proj.toLL), proj.toLL(ringM[0])]] },
      properties: {
        bin: "deco" + decoN++, base_bbl: "",
        heightroof: +(topM * 3.28084).toFixed(1),
        base_ft: baseM ? +(baseM * 3.28084).toFixed(1) : 0,
        cnstrct_yr: 1990,
        deco: kind,
      },
    });
  }
  for (const br of cfg.bridges ?? []) {
    // Crossings are dry gaps the grid already paves. A 5.4 m slab from 3.1 m
    // up, sized `canal + 12`, was a floating planter the width of the race —
    // that is the brown box in the screenshot. Two parapets on the water
    // cuts are what a street crossing actually shows.
    const t = ((br.deg ?? 0) * Math.PI) / 180;
    const ux = TM.cos(t), uy = TM.sin(t);
    const along = Math.max(2, (br.w ?? 16) / 2 - 0.35);
    const h = br.h ?? 11;
    addDeco(rect(br.cx + ux * along, br.cy + uy * along, 0.5, h, br.deg), 1.05, 0, "bridgerail");
    addDeco(rect(br.cx - ux * along, br.cy - uy * along, 0.5, h, br.deg), 1.05, 0, "bridgerail");
  }
  // A breakwater is a wall in the water, not a crane. The owner rejected
  // dock toys; the harbour still needs something that makes it a harbour.
  const BREAKWATERS = (cfg.breakwaters ?? []).map(([x, y, w, h, d]) => rect(x, y, w, h, d));
  for (const ring of BREAKWATERS) {
    addDeco(ring, 4.2, 0, "bridgedeck");
  }


  // --- the lighthouse --------------------------------------------------------
  // Every harbor town has one, on the headland the chart says it should be on:
  // the seaward point of the coast furthest from the middle of town.
  const headland = (() => {
    if (cfg.lighthouse === false) return null;
    if (cfg.lighthouse) return cfg.lighthouse;
    let best = COAST_M[0], bd = 0;
    for (const p2 of COAST_M) {
      const d2 = TM.hypot(p2[0], p2[1]);
      if (d2 > bd) { bd = d2; best = p2; }
    }
    return best;
  })();
  if (headland) {
    const [lx, ly] = headland;
    const oct = [];
    for (let k = 0; k < 8; k++) {
      const a2 = (k / 8) * Math.PI * 2;
      oct.push([lx + 3.1 * TM.cos(a2), ly + 3.1 * TM.sin(a2)]);
    }
    // A TOWER TAPERS. Fifteen metres of straight octagon with a shed beside it
    // is a navigation mark; what a harbour town actually has on its headland
    // is a stone cone you can see from every deck in the roads. Six courses,
    // each a little narrower and each with its own step, then the gallery and
    // the lantern — and the keeper gets a house, because somebody lived there.
    const ring = (f) => oct.map(([x2, y2]) => [lx + (x2 - lx) * f, ly + (y2 - ly) * f]);
    const hK = drr(4.6, 5.4);
    for (let k = 0; k < 6; k++) addDeco(ring(1.34 - k * 0.13), hK * (k + 1), hK * k, "light");
    addDeco(ring(1.62), hK * 6 + 1.5, hK * 6, "lightcap");            // gallery
    addDeco(ring(0.92), hK * 6 + 4.6, hK * 6 + 1.5, "light");         // lantern room
    addDeco(ring(1.06), hK * 6 + 6.0, hK * 6 + 4.6, "lightcap");      // the roof over the lamp
    const ka = drr(0, 30);
    addDeco(rect(lx + 11, ly + 3, 11, 7, ka), 4.4, 0, "civic");       // keeper's house
    addDeco(rect(lx + 11, ly + 3, 12.2, 8.2, ka), 6.2, 4.4, "civicroof");
    addDeco(rect(lx + 3.5, ly + 3, 5.5, 4, ka), 3.0, 0, "shed");      // the oil store
  }

  // --- context --------------------------------------------------------------
  // Districts already differ in block geometry, density and building stock.
  // A small, stable material shift lets that identity survive at map scale
  // without turning neighbourhoods into a colour-coded board game.
  const districtTone = (name) => {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 5;
  };
  const drawn = blocks.filter((b) => b.inset);
  // Punch the reservation out of every cell fill. Pavement sits above the
  // park layer; a leftover sliver that still overlaps the green is the road
  // pasted across the Common. Holes keep the asphalt on the frontage.
  const pavementFeatures = blocks.map((b) => ({
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [...b.ring.map(proj.toLL), proj.toLL(b.ring[0])],
        ...waterHolesLL(b.ring, PARKS_M, proj.toLL),
      ],
    },
    properties: {
      kind: "pavement", solo: b.inset ? 0 : 1, d: b.district,
      dt: districtTone(b.district), org: b.u === undefined ? 1 : 0,
    },
  }));
  const blockFeatures = drawn.map((b) => ({
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [[...b.inset.map(proj.toLL), proj.toLL(b.inset[0])]] },
    properties: {
      kind: "block", d: b.district,
      dt: districtTone(b.district), org: b.u === undefined ? 1 : 0,
    },
  }));
  // CROSSWALKS. A striped bar across the roadway at every corner of the
  // gridded blocks — laid out from the block's own kerb, spanning the full
  // street width, so the two blocks either side of a road each paint their
  // half and the crossing meets in the middle. The colonial quarter gets
  // none: nobody ever painted those lanes.
  const crosswalkFeatures = [];
  for (const b of blocks) {
    if (b.u === undefined || !b.inset) continue;      // lattice blocks only
    const r = b.inset;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], bb = r[(i + 1) % r.length];
      const dx = bb[0] - a[0], dy = bb[1] - a[1];
      const len = TM.hypot(dx, dy);
      if (len < 26) continue;                          // too short to be a street
      const ux = dx / len, uy = dy / len;
      // outward normal: away from the block's middle
      const c = centroid(r);
      let nx = -uy, ny = ux;
      if ((a[0] - c[0]) * nx + (a[1] - c[1]) * ny < 0) { nx = -nx; ny = -ny; }
      // reach across the carriageway: the measured street (plan 12; it was a
      // fixed 9 m, short of an avenue's far kerb and past a lane's)
      const road = PLAN_V >= 12 ? Math.max(6, 2 * ringDist([(a[0] + bb[0]) / 2, (a[1] + bb[1]) / 2], b.ring)) : 9;
      for (const end of [0, 1]) {
        const t = end === 0 ? 4.2 : len - 4.2;
        const px = a[0] + ux * t, py = a[1] + uy * t;
        const halfW = 1.9;                             // half the stripe band
        const bar = [
          [px - ux * halfW, py - uy * halfW],
          [px + ux * halfW, py + uy * halfW],
          [px + ux * halfW + nx * road, py + uy * halfW + ny * road],
          [px - ux * halfW + nx * road, py - uy * halfW + ny * road],
        ];
        if (inPark(centroid(bar))) continue;
        crosswalkFeatures.push(bar);
      }
    }
  }

  const centerSeen = new Set();
  const edgeKey = (p, q) => {
    const a = `${Math.round(p[0])},${Math.round(p[1])}`;
    const b = `${Math.round(q[0])},${Math.round(q[1])}`;
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  // One dash per real carriageway. Drawing every block ring as a closed loop
  // double-paints shared edges and dashes leftover slivers around a canal —
  // the spiderweb of yellow in the street. A midpoint-only water *or park*
  // test still dashed a chord that merely nicked the creek or the Common;
  // walk the edge.
  const edgeClear = (a, c) => {
    const len = TM.hypot(c[0] - a[0], c[1] - a[1]);
    const steps = Math.max(2, Math.ceil(len / 8));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const p = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
      if (inWater(p) || inPark(p)) return false;
    }
    return true;
  };
  const centerFeatures = [];
  for (const b of blocks) {
    const r = b.ring;
    if (!r || r.length < 3) continue;
    if (Math.abs(ringArea(r)) < 380) continue;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length];
      const len = TM.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 20) continue;
      const k = edgeKey(a, c);
      if (centerSeen.has(k)) continue;
      centerSeen.add(k);
      if (!edgeClear(a, c)) continue;
      // THE MARKING FOLLOWS THE WIDTH. The cell edge is the street's middle
      // and the inset is its kerb line, so the gap between them is half the
      // carriageway-plus-footway — measured, not looked up, so it holds for
      // every layout kind and every superblock's internal way alike. A
      // nine-metre residential lane gets no paint at all, a working street a
      // dashed centre line, an avenue the double yellow.
      const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      let w = b.inset ? 2 * ringDist(mid, b.inset) : 0;
      let A = a, C = c;
      if (PLAN_V >= 12 && b.inset) {
        // PLAN 12: THE STREET IS WHERE THE STREET IS. The cell edge is a
        // street's middle only when the far side is another block paying the
        // same half-width. Two cases where it is not:
        //  - a diagonal's clearance line is the kerb of the boulevard's own
        //    carriageway, 2 m off the lot line: no street of its own, so no
        //    centre line (the boulevard carries its own, below);
        //  - a park's frontage: the cell stops PARK_CLEAR (12 m) off the park
        //    and the block pays its half street on top, so the road runs from
        //    this block's kerb line all the way to the lawn. Its middle is
        //    halfway across THAT, and its width is all of it — the centre line
        //    used to sit on the cell edge with the park side's 12 m left as
        //    unmarked asphalt.
        const L = TM.hypot(c[0] - a[0], c[1] - a[1]);
        let nx = -(c[1] - a[1]) / L, ny = (c[0] - a[0]) / L;
        if (ringDist([mid[0] + nx, mid[1] + ny], b.inset) < ringDist([mid[0] - nx, mid[1] - ny], b.inset)) { nx = -nx; ny = -ny; }
        if (DIAG_M.some((rd) => inRing([mid[0] + nx * 2.5, mid[1] + ny * 2.5], rd))) continue;
        let dPark = Infinity, pk = -1;
        for (let q = 0; q < PARKS_M.length; q++) { const dd = distToRing(mid, PARKS_M[q]); if (dd < dPark) { dPark = dd; pk = q; } }
        if (pk >= 0 && dPark < PARK_CLEAR + 1.5 && inRing([mid[0] + nx * (dPark + 1), mid[1] + ny * (dPark + 1)], PARKS_M[pk])) {
          const half = w / 2;
          const shift = (dPark - half) / 2;
          A = [a[0] + nx * shift, a[1] + ny * shift];
          C = [c[0] + nx * shift, c[1] + ny * shift];
          w = half + dPark;
        }
      }
      // a natural town's party lines (two pieces of one block) carry no street
      if (cfg.streetPlan === "natural" && w < 2) continue;
      centerFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [proj.toLL(A), proj.toLL(C)] },
        properties: {
          kind: "centerline", cls: b.u !== undefined ? "grid" : "lane",
          w: Math.round(w * 10) / 10,
          mk: w >= 21 ? 2 : w >= 13 && (b.u !== undefined || w >= 15) ? 1 : 0,
        },
      });
    }
  }
  // Sidewalks hug the block. Omit any edge that runs through the creek or
  // the green so a waterfront inset cannot throw a pale line across the
  // water, and a cell that still chords a park cannot plant a kerb on the lawn.
  const streetFeatures = [];
  /** Footway width for a half-street: a fifth of the street, 1.6-5 m. */
  const swOf = (half) => Math.max(1.6, Math.min(5, half * 0.4));
  for (const b of drawn) {
    const r = b.inset;
    if (!r || r.length < 3) continue;
    const props = {
      kind: "street", cls: b.u !== undefined ? "grid" : "lane", d: b.district,
      dt: districtTone(b.district), org: b.u === undefined ? 1 : 0,
    };
    // and, per segment, the half-street this face fronts and the footway the
    // sidewalk ring gives it — the renderer stands its trees, people, parked
    // cars and traffic against the real kerb rather than at fixed offsets
    let run = [], hw = [], sw = [];
    const flush = () => {
      if (run.length >= 2) {
        streetFeatures.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: run },
          properties: { ...props, hw, sw },
        });
      }
      run = []; hw = []; sw = [];
    };
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length];
      if (!edgeClear(a, c)) { flush(); continue; }
      if (!run.length) run.push(proj.toLL(a));
      run.push(proj.toLL(c));
      const half = b.ring ? ringDist([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], b.ring) : 6;
      hw.push(Math.round(half * 10) / 10);
      sw.push(Math.round((half > 2.6 ? swOf(half) : 0) * 10) / 10);
    }
    flush();
  }
  // THE FOOTWAY, IN METRES. The sidewalk was a screen-pixel stroke centred
  // on the lot line — half of it on the lots, its width a function of zoom
  // rather than of the street, and a three-metre lane wore the same band as
  // a thirty-metre avenue. Now it is ground: a ring outside every block's
  // kerb line, as wide as a fifth of the street it fronts (2-5 m, the range
  // a real footway runs), with a rounded kerb at each convex corner where a
  // turning radius would be. The curb is that ring's outer edge, and the
  // zebra at each gridded corner spans the carriageway the corner actually
  // faces, from kerb to centre line — each block paints its half.
  //
  // Purely the context layer: no rand() is drawn here, so parcels, lots and
  // every number the engine reads are byte-identical to before.
  const sidewalkFeatures = [];
  const curbFeatures = [];
  const zebraFeatures = [];
  const parkFootFeatures = [];
  for (const b of drawn) {
    const r = b.inset;
    const cell = b.ring;
    if (!r || r.length < 3 || !cell) continue;
    const n = r.length;
    const c0 = centroid(r);
    // per edge: outward unit normal, unit direction, half street width
    const E = [];
    for (let i = 0; i < n; i++) {
      const a = r[i], q = r[(i + 1) % n];
      const dx = q[0] - a[0], dy = q[1] - a[1];
      const L = TM.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L;
      let nx = -uy, ny = ux;
      const mx = (a[0] + q[0]) / 2, my = (a[1] + q[1]) / 2;
      if ((mx - c0[0]) * nx + (my - c0[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const half = ringDist([mx, my], cell);
      // an edge with no street in front of it (a party line inside a
      // superblock, the lot line against a park or the water) gets none
      const wet = !edgeClear(a, q) || inWater([mx + nx * (half + 1), my + ny * (half + 1)]);
      // PLAN 12: a face on a diagonal's clearance line has 2 m to that line and
      // the carriageway's kerb 1.5 m past it — a 3.5 m footway, where the
      // half-width rule (2 m: "no street") gave the boulevard's blocks none
      const onDiag = PLAN_V >= 12 && DIAG_M.some((rd) => inRing([mx + nx * (half + 2.5), my + ny * (half + 2.5)], rd));
      E.push({ ux, uy, nx, ny, L, half, sw: onDiag && !wet ? half + 1.5 : half > 2.6 && !wet ? swOf(half) : 0 });
    }
    const outer = [];
    for (let i = 0; i < n; i++) {
      const p = r[i];
      const e0 = E[(i - 1 + n) % n], e1 = E[i];
      const cross = e0.ux * e1.uy - e0.uy * e1.ux;
      if (Math.abs(cross) < 0.05) {
        // nearly straight through: one point on the mean offset
        const s = (e0.sw + e1.sw) / 2;
        outer.push([p[0] + (e0.nx + e1.nx) / 2 * s, p[1] + (e0.ny + e1.ny) / 2 * s]);
        continue;
      }
      // the corner turns outward when the next edge's normal leans along
      // the previous edge's direction
      const turnsOut = e1.nx * e0.ux + e1.ny * e0.uy > 0;
      if (turnsOut && (e0.sw > 0 || e1.sw > 0)) {
        // rounded kerb: an arc about the lot corner from one normal to the next
        const a0 = TM.atan2(e0.ny, e0.nx), a1 = TM.atan2(e1.ny, e1.nx);
        let da = a1 - a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.26));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const ang = a0 + da * t;
          const s = e0.sw + (e1.sw - e0.sw) * t;
          outer.push([p[0] + TM.cos(ang) * s, p[1] + TM.sin(ang) * s]);
        }
      } else {
        // inside corner: where the two offset kerb lines meet, capped so a
        // sharp re-entrant cannot throw a spike across the street
        const px0 = p[0] + e0.nx * e0.sw, py0 = p[1] + e0.ny * e0.sw;
        const px1 = p[0] + e1.nx * e1.sw, py1 = p[1] + e1.ny * e1.sw;
        const den = e0.ux * e1.uy - e0.uy * e1.ux;
        const t = ((px1 - px0) * e1.uy - (py1 - py0) * e1.ux) / den;
        const ix = px0 + e0.ux * t, iy = py0 + e0.uy * t;
        if (TM.hypot(ix - p[0], iy - p[1]) < 3 * Math.max(e0.sw, e1.sw, 0.5)) outer.push([ix, iy]);
        else { outer.push([px0, py0]); outer.push([px1, py1]); }
      }
    }
    if (outer.length >= 3 && E.some((e) => e.sw > 0)) {
      sidewalkFeatures.push({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [...outer.map(proj.toLL), proj.toLL(outer[0])],
            [...r.map(proj.toLL), proj.toLL(r[0])],
          ],
        },
        properties: { kind: "sidewalk", dt: districtTone(b.district), org: b.u === undefined ? 1 : 0 },
      });
      // the kerb line: only where there is a footway in front of it, so a
      // block's park side does not draw a kerb across the lawn
      let run = [];
      const flushC = () => {
        if (run.length >= 2) curbFeatures.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: run.map(proj.toLL) },
          properties: { kind: "curb" },
        });
        run = [];
      };
      for (let k = 0; k < outer.length; k++) {
        const p = outer[k], q = outer[(k + 1) % outer.length];
        const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (ringDist(m, r) < 0.8 || inPark(m) || inWater(m)) { flushC(); continue; }
        if (!run.length) run.push(p);
        run.push(q);
      }
      flushC();
    }
    // zebras: lattice blocks only — the colonial lanes were never painted
    if (b.u === undefined) continue;
    // Each corner carries TWO half-crossings: along one face's footway across
    // the street the other face fronts, and the mirror of it. The block on
    // the far side of that street paints the other half of each, so the four
    // blocks round a junction lay its four crossings complete.
    const half = (along, across, sgn, p) => {
      if (along.L < 26 || along.sw <= 0 || across.L < 18 || across.half < 5) return;
      const off = along.sw * 0.5;
      const sx = p[0] + along.nx * off, sy = p[1] + along.ny * off;
      const from = across.sw + 0.6, to = across.half - 0.25;
      if (to - from < 2) return;
      const A = [sx + sgn * along.ux * from, sy + sgn * along.uy * from];
      const B = [sx + sgn * along.ux * to, sy + sgn * along.uy * to];
      if (inPark(A) || inPark(B) || inWater(B)) return;
      zebraFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [proj.toLL(A), proj.toLL(B)] },
        properties: { kind: "zebra" },
      });
    };
    for (let i = 0; i < n; i++) {
      const e = E[i], prev = E[(i - 1 + n) % n];
      // turning outward at this corner (a real street corner, not a notch)
      if (prev.nx * e.ux + prev.ny * e.uy > -0.6) continue;
      const p = r[i];
      half(e, prev, -1, p);     // back along e's footway, across prev's street
      half(prev, e, 1, p);      // on along prev's footway, across e's street
    }
  }
  // PLAN 12: THE PARK HAS A SIDEWALK. Its lawn ran straight out onto the
  // frontage road's asphalt, kerbed by a line and nothing else. A city park is
  // walked round on a footway of its own — 4 m from the lawn's edge, kerbed at
  // the road — the way every block is; the frontage road starts at that kerb.
  // A surveyed park keeps its own property line (its kerb is already the
  // street's), and a ring the dilation cannot handle keeps the old edge.
  if (PLAN_V >= 12) {
    const PARK_SW = 4;
    cfg.parks.forEach((pk, i) => {
      if (pk.real) return;
      const green = PARK_GREEN_M[i];
      const outer = dilateConvex(PARKS_M[i], PARK_SW - PARK_KERB);
      if (!green || !outer || outer.length < 3) return;
      parkFootFeatures.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...outer.map(proj.toLL), proj.toLL(outer[0])], [...green.map(proj.toLL), proj.toLL(green[0])]] },
        properties: { kind: "sidewalk", park: 1 },
      });
      let run = [];
      const flushP = () => {
        if (run.length >= 2) curbFeatures.push({ type: "Feature", geometry: { type: "LineString", coordinates: run.map(proj.toLL) }, properties: { kind: "curb" } });
        run = [];
      };
      for (let k = 0; k < outer.length; k++) {
        const p = outer[k], q = outer[(k + 1) % outer.length];
        if (inWater([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])) { flushP(); continue; }
        if (!run.length) run.push(p);
        run.push(q);
      }
      flushP();
    });
  }
  // STREETS THAT MEET THE WATER CROSS IT. The cells tile the land straight
  // over the creek, so every cell edge — a street's middle line — that runs
  // into a channel and out the other bank is a street the river cuts. It was
  // drawn as exactly that: asphalt to the bank, water, asphalt again, and no
  // bridge, because the generator's own bridges are laid by spacing along the
  // stream rather than where the streets are. Each such crossing is emitted
  // here, bank to bank plus an abutment, with the width of the street it
  // carries, and the renderer builds the bridge on it. Context only.
  const CH_M = (cfg.streams ?? [])
    .filter((st) => !st.cut && st.paint !== false && st.kind !== "pond" && st.ring && st.ring.length >= 3)
    .map((st) => st.ring);
  const inChannel = (p) => CH_M.some((r) => inRing(p, r));
  // the clearance the lots were cut back to either side of a channel — drawn
  // as the creek's own green bank instead of left as bare paved ground
  const CUT_M = (cfg.streams ?? [])
    .filter((st) => st.cut && st.ring && st.ring.length >= 3)
    .map((st) => st.ring);
  const bankFeatures = CUT_M.map((ring) => ({
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
    properties: { kind: "bank" },
  }));
  const crossingFeatures = [];
  if (CH_M.length) {
    const seenX = new Set();
    for (const b of blocks) {
      const r = b.ring;
      if (!r || r.length < 3) continue;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], c = r[(i + 1) % r.length];
        const k = edgeKey(a, c);
        if (seenX.has(k)) continue;
        seenX.add(k);
        const len = TM.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 8) continue;
        const ux = (c[0] - a[0]) / len, uy = (c[1] - a[1]) / len;
        const steps = Math.ceil(len);
        let runStart = -1;
        for (let st = 0; st <= steps; st++) {
          const t = Math.min(len, st);
          const wet = inChannel([a[0] + ux * t, a[1] + uy * t]);
          if (wet && runStart < 0) runStart = t;
          if ((!wet || st === steps) && runStart >= 0) {
            const t0 = runStart, t1 = wet ? t : t - 1;
            runStart = -1;
            // dry on both banks, and a creek rather than a long reach along it
            if (t0 < 1 || t1 > len - 1 || t1 - t0 < 3 || t1 - t0 > 60) continue;
            const A = [a[0] + ux * (t0 - 4), a[1] + uy * (t0 - 4)];
            const B = [a[0] + ux * (t1 + 4), a[1] + uy * (t1 + 4)];
            if (inPark(A) || inPark(B)) continue;
            const half = b.inset ? ringDist([a[0] + ux * Math.max(0, t0 - 6), a[1] + uy * Math.max(0, t0 - 6)], b.inset) : 6;
            crossingFeatures.push({
              type: "Feature",
              geometry: { type: "LineString", coordinates: [proj.toLL(A), proj.toLL(B)] },
              properties: { kind: "crossing", w: Math.round(Math.max(7, Math.min(28, 2 * half)) * 10) / 10 },
            });
          }
        }
      }
    }
  }
  // PLAN 11: A STREET THAT RUNS INTO THE WATER IS CARRIED OVER IT. The lots
  // are cut back from every channel, so no cell edge spans one and the loop
  // above found no crossings at all (0 in 18 watered Metropolis islands): the
  // only bridges were the ones island.mjs stood in dry gaps by spacing, which
  // rarely met a street. Now every street that runs up to a channel is
  // followed straight across, and where the same street (or one in line with
  // it) comes down to the far bank, the two ends are joined by a crossing —
  // the bridge goes where the road actually is.
  if (PLAN_V >= 11 && CH_M.length) {
    // creeks and canals only: a harbour slip is a dock, and a street does
    // not cross a dock on a deck over the moored boats
    const RUN_M = (cfg.streams ?? [])
      .filter((st) => !st.cut && st.paint !== false && st.kind !== "pond" && st.kind !== "slip" && st.ring && st.ring.length >= 3)
      .map((st) => st.ring);
    const inRun = (p) => RUN_M.some((r) => inRing(p, r));
    const wetOrBank = (p) => inChannel(p) || CUT_M.some((r) => inRing(p, r));
    // street ends that point into the water: the end of a street-middle edge
    // whose continuation, a few metres on, is channel or its cleared bank
    const ends = [];
    const seenE = new Set();
    for (const b of blocks) {
      const r = b.ring;
      if (!r || r.length < 3 || Math.abs(ringArea(r)) < 380) continue;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], c = r[(i + 1) % r.length];
        const len = TM.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 20) continue;
        const k = edgeKey(a, c);
        if (seenE.has(k)) continue;
        seenE.add(k);
        if (!edgeClear(a, c)) continue;
        const ux = (c[0] - a[0]) / len, uy = (c[1] - a[1]) / len;
        const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const w = b.inset ? 2 * ringDist(mid, b.inset) : 12;
        for (const [p, dx, dy] of [[c, ux, uy], [a, -ux, -uy]]) {
          // the street stops at the cleared bank, which can be a block deep:
          // it points at the water if the channel lies dead ahead within 40 m
          let hit = false;
          for (let t = 2; t <= 40 && !hit; t += 2) if (inRun([p[0] + dx * t, p[1] + dy * t])) hit = true;
          if (hit) ends.push({ p, dx, dy, w });
        }
      }
    }
    const used = new Set();
    const laid = [];
    // the kerbed ground of the blocks: where a bridge must not come down
    const insets = blocks.filter((b) => b.inset && b.inset.length >= 3).map((b) => ({ r: b.inset, bb: bboxOfRing(b.inset) }));
    const onLot = (q) => insets.some(({ r, bb }) => q[0] >= bb[0] && q[0] <= bb[2] && q[1] >= bb[1] && q[1] <= bb[3] && inRing(q, r));
    for (let i = 0; i < ends.length; i++) {
      if (used.has(i)) continue;
      const e = ends[i];
      // walk across: it must reach water, and come out dry within a span a bridge can make
      let sawWater = false, out = -1, wetRun = 0;
      for (let t = 2; t <= 110; t += 1) {
        const q = [e.p[0] + e.dx * t, e.p[1] + e.dy * t];
        if (inChannel(q)) { sawWater = true; wetRun++; }
        else if (sawWater && !wetOrBank(q)) { out = t; break; }
      }
      if (out < 0) continue;
      // over the water at most about twice a wide canal's width: past that it
      // is a street meeting the channel at a glancing angle, which stops at the bank
      if (wetRun > 70) continue;
      // the far bank's street end, in line and facing back
      let best = -1, bestD = Infinity;
      for (let j = 0; j < ends.length; j++) {
        if (j === i || used.has(j)) continue;
        const f = ends[j];
        if (f.dx * e.dx + f.dy * e.dy > -0.94) continue;
        const vx = f.p[0] - e.p[0], vy = f.p[1] - e.p[1];
        const along = vx * e.dx + vy * e.dy, across = Math.abs(-vx * e.dy + vy * e.dx);
        if (along < out - 8 || along > out + 45 || across > Math.max(6, Math.min(e.w, f.w) * 0.6)) continue;
        if (across + Math.abs(along - out) < bestD) { bestD = across + Math.abs(along - out); best = j; }
      }
      let to = null, w = e.w;
      if (best >= 0) {
        const f = ends[best];
        used.add(best);
        to = f.p; w = Math.min(e.w, f.w);
      } else {
        // no street comes down to meet it: carry it over onto the far bank's
        // road (a quay street along the water) — but never onto a lot
        const land = [e.p[0] + e.dx * (out + 3), e.p[1] + e.dy * (out + 3)];
        if (onLot(land) || onLot([e.p[0] + e.dx * (out + 8), e.p[1] + e.dy * (out + 8)])) continue;
        to = land;
      }
      used.add(i);
      // a street that meets the water at a glancing angle would need a skew
      // bridge longer than the channel is wide several times over: it stops at the bank
      if (TM.hypot(to[0] - e.p[0], to[1] - e.p[1]) > 90) continue;
      if (inPark(e.p) || inPark(to)) continue;
      // one bridge to a street: two in line within a few metres are the same crossing
      const mx = (e.p[0] + to[0]) / 2, my = (e.p[1] + to[1]) / 2;
      // and no two bridges cross each other over the water
      const cross = (p1, p2, p3, p4) => {
        const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        return d(p1, p2, p3) * d(p1, p2, p4) < 0 && d(p3, p4, p1) * d(p3, p4, p2) < 0;
      };
      if (laid.some((q) => TM.hypot(q.m[0] - mx, q.m[1] - my) < 18 || cross(q.a, q.b, e.p, to))) continue;
      laid.push({ m: [mx, my], a: e.p, b: to });
      crossingFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [proj.toLL(e.p), proj.toLL(to)] },
        properties: { kind: "crossing", w: Math.round(Math.max(7, Math.min(28, w)) * 10) / 10 },
      });
    }
  }
  const shoreRoad = {
    type: "Feature",
    geometry: { type: "LineString", coordinates: [...innerRing.map(proj.toLL), proj.toLL(innerRing[0])] },
    properties: { kind: "street", cls: "shore" },
  };
  const esplanade = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [...COAST, COAST[0]],
        [...innerRing.slice().reverse().map(proj.toLL), proj.toLL(innerRing[innerRing.length - 1])],
      ],
    },
    properties: { kind: "esplanade" },
  };
  // THE BACKSTOP. Everything inside the shoreline is paved before a single
  // block is drawn on top of it. If some sliver still escapes the partition it
  // shows up as asphalt between two blocks — which is what a street looks like
  // — instead of as a patch of bare ground.
  //
  // Punch the painted water as holes. Paveland is one island-sized polygon;
  // earcut of a ring with a river-shaped notch (or a coverage gap on the bank)
  // throws a triangle across the creek — the gray fan from Midtown to the
  // water. Holes keep those triangles from spanning the wet corridor.
  const PAINTED_WATER_M = (cfg.streams ?? [])
    .filter((st) => st.paint !== false && st.ring && st.ring.length >= 3)
    .map((st) => st.ring);
  // Channels only — a mill pond overlapping the ribbon as a second hole
  // makes earcut fold the lawn. The pond is its own surface; 3D skips turf
  // whose centroid is already wet.
  const CHANNEL_M = (cfg.streams ?? [])
    .filter((st) => st.paint !== false && st.kind !== "pond" && st.ring && st.ring.length >= 3)
    .map((st) => st.ring);
  const pavelandHoles = waterHolesLL(innerRing, PAINTED_WATER_M, proj.toLL);
  const paveland = {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [...innerRing.map(proj.toLL), proj.toLL(innerRing[0])],
        ...pavelandHoles,
      ],
    },
    properties: { kind: "paveland" },
  };

  // --- parks designed like parks --------------------------------------------
  // A park is not a green rectangle with confetti on it. It has a perimeter
  // promenade with an allée of trees, cross paths that meet in the middle, a
  // lawn kept open at the centre, and — in the big ones — a pond. The trees
  // cluster in the corners and along the walks, the way planting plans
  // actually read.
  const treeFeatures = [];
  const pathFeatures = [];
  const pondFeatures = [];
  const plant = (p) => { if (p && !inWater(p)) treeFeatures.push(p); };
  const drySeg = (a, b) => {
    const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(2, Math.ceil(len / 8));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (inWater([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) return false;
    }
    return true;
  };
  const walkDry = (pts) => {
    if (!pts || pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      if (drySeg(pts[i], pts[i + 1])) pathFeatures.push([pts[i], pts[i + 1]]);
    }
  };
  let biggestPark = null, biggestA = 0;
  // Design against the painted green (inset by PARK_KERB), not the full
  // reservation — otherwise the promenade trees and corner groves sit on the
  // kerb strip the apron is supposed to show, and the turf reads past the road.
  for (let pi = 0; pi < PARKS_M.length; pi++) {
    const park = PARKS_M[pi];
    const green = PARK_GREEN_M[pi];
    const c = centroid(green);
    const areaP = polygonArea([park]);
    if (areaP > biggestA) { biggestA = areaP; biggestPark = park; }
    const flavour = cfg.parks[pi]?.flavour ?? "park";
    const walk = erode(green, 6);
    if (flavour === "cemetery") {
      // Ordered trees, one axial path, a chapel. Quiet. No pond.
      if (walk) {
        walkDry([walk[0], c]);
        walkDry([c, walk[Math.floor(walk.length / 2)]]);
      }
      const ang = ((cfg.parks[pi]?.deg ?? 0) * Math.PI) / 180;
      const ux = TM.cos(ang), uy = TM.sin(ang);
      const vx = -uy, vy = ux;
      for (let i = -4; i <= 4; i++) {
        for (let j = -3; j <= 3; j++) {
          const p = [c[0] + ux * i * 14 + vx * j * 11, c[1] + uy * i * 14 + vy * j * 11];
          if (inRing(p, green) && TM.hypot(p[0] - c[0], p[1] - c[1]) > 16) plant(p);
        }
      }
      if (!inWater(c)) {
        addDeco(rect(c[0], c[1], 10, 7, cfg.parks[pi]?.deg ?? 0), 7.2, 0, "civic");
        addDeco(rect(c[0], c[1], 11.2, 8.2, cfg.parks[pi]?.deg ?? 0), 9.4, 7.2, "civicroof");
      }
      continue;
    }
    if (flavour === "battery") {
      if (walk) walkDry([...walk, walk[0]]);
      if (!inWater(c)) {
        addDeco(rect(c[0], c[1], 2.2, 2.2, 0), 14, 0, "mast");
        addDeco(rect(c[0], c[1], 4.4, 4.4, 45), 1.2, 0, "banddeck");
      }
      const [minX, minY, maxX, maxY] = bboxOfRing(green);
      for (let x = minX; x < maxX; x += 18) {
        for (let y = minY; y < maxY; y += 18) {
          const p = [x + rr(-3, 3), y + rr(-3, 3)];
          if (!inRing(p, green)) continue;
          if (TM.hypot(p[0] - c[0], p[1] - c[1]) > Math.min(maxX - minX, maxY - minY) * 0.38 && rand() < 0.18) {
            plant(p);
          }
        }
      }
      continue;
    }
    if (flavour === "market") {
      if (walk) {
        walkDry([...walk, walk[0]]);
        walkDry([walk[0], walk[Math.floor(walk.length / 2)]]);
      }
      const ang = cfg.parks[pi]?.deg ?? 0;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.2;
        const sx = c[0] + TM.cos(a) * 16, sy = c[1] + TM.sin(a) * 16;
        if (!inRing([sx, sy], green) || inWater([sx, sy])) continue;
        addDeco(rect(sx, sy, 6.5, 4.2, ang + k * 30), 3.1, 0, "shed");
        addDeco(rect(sx, sy, 7.4, 5.0, ang + k * 30), 4.4, 3.1, "civicroof");
      }
      continue;
    }
    // the perimeter promenade, a walk in from the painted edge
    if (walk) {
      walkDry([...walk, walk[0]]);
      for (let k = 0; k < Math.min(4, walk.length); k += 1) {
        walkDry([walk[k % walk.length], c]);
      }
      // the allée: paired trees marching along the promenade
      for (let i = 0; i < walk.length; i++) {
        const a = walk[i], b = walk[(i + 1) % walk.length];
        const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 4; d < len; d += rr(8, 12)) {
          const t = d / len;
          const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
          const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
          const tIn = [px + nx * 2.5, py + ny * 2.5];
          const tOut = [px - nx * 2.5, py - ny * 2.5];
          if (inRing(tIn, green)) plant(tIn);
          if (rand() < 0.6 && inRing(tOut, green)) plant(tOut);
        }
      }
    }
    // a pond in anything big enough to hold one, offset from centre
    const [bx0, by0, bx1, by1] = bboxOfRing(green);
    const pw = bx1 - bx0, ph = by1 - by0;
    // No pond is dug in a surveyed park: its water, if it has any, is real.
    if (!cfg.parks[pi]?.real && Math.min(pw, ph) > (cfg.quarters ? 230 : 130) && !inWater([c[0] + pw * 0.14, c[1] - ph * 0.1])) {
      const rA = Math.min(pw, ph) * rr(0.16, 0.2), rB = rA * rr(0.6, 0.78), tilt = rr(0, Math.PI);
      const rel = [];
      for (let k = 0; k < 18; k++) {
        const a2 = (k / 18) * Math.PI * 2;
        const wob = 1 + 0.14 * TM.sin(a2 * 3 + tilt * 5);
        const ex = rA * TM.cos(a2) * wob, ey = rB * TM.sin(a2) * wob;
        rel.push([ex * TM.cos(tilt) - ey * TM.sin(tilt), ex * TM.sin(tilt) + ey * TM.cos(tilt)]);
      }
      const ringAt = (q) => rel.map(([ex, ey]) => [q[0] + ex, q[1] + ey]);
      // Same rr() count on every path. A pond that the race already occupies
      // is the mill pond with a triangular bite taken out of it, and a pond
      // under a boulevard is a flooded roadway — the diagonal through a big
      // park keeps its carriageway. The water yields: first to the mirrored
      // spot across the green, and if both are taken it is not dug at all.
      const clearAt = (q) => {
        const ring = ringAt(q);
        if (ring.some((p) => inWater(p)) || WATER_M.some((w) => ringsOverlap(ring, w))) return false;
        if (DIAG_M.some((dr) => ringsOverlap(ring, dilateConvex(dr, 4) ?? dr))) return false;
        return true;
      };
      const cA = [c[0] + pw * 0.14, c[1] - ph * 0.1];
      const cB = [c[0] - pw * 0.14, c[1] + ph * 0.1];
      const pc = clearAt(cA) ? cA
        : inRing(cB, green) && !inWater(cB) && clearAt(cB) ? cB : null;
      const pond = ringAt(pc ?? cA);
      const pcx = (pc ?? cA)[0], pcy = (pc ?? cA)[1];
      if (pc) pondFeatures.push(pond);
      // willows at the water's edge
      for (let k = 0; k < 18; k += 3) {
        const tw = [pond[k][0] + rr(-2, 2) + (pond[k][0] - pcx) * 0.14, pond[k][1] + rr(-2, 2) + (pond[k][1] - pcy) * 0.14];
        if (pc && inRing(tw, green)) plant(tw);
      }
    }
    // corner groves, an open lawn in the middle
    const [minX, minY, maxX, maxY] = bboxOfRing(green);
    for (let x = minX; x < maxX; x += 12) {
      for (let y = minY; y < maxY; y += 12) {
        const p = [x + rr(-4, 4), y + rr(-4, 4)];
        if (!inRing(p, green)) continue;
        if (pondFeatures.some((pd) => inRing(p, pd))) continue;
        const dc = TM.hypot(p[0] - c[0], p[1] - c[1]);
        const edge = Math.min(maxX - minX, maxY - minY) / 2;
        // dense near the corners and edges, sparse across the lawn
        const pTree = dc > edge * 0.62 ? 0.62 : dc > edge * 0.38 ? 0.26 : 0.05;
        if (rand() < pTree) plant(p);
      }
    }
  }
  // Willows on the creek. Drawn from the decoration stream so a bank of trees
  // cannot move a tax lot. Skip anything that landed in the water itself.
  for (const ring of STREAMS_M) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = TM.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      for (let d = 4; d < len; d += 9 + drand() * 7) {
        if (drand() > 0.55) continue;
        const t = d / len;
        const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
        const side = drand() < 0.5 ? 1 : -1;
        const p = [px + nx * side * (5 + drand() * 4), py + ny * side * (5 + drand() * 4)];
        if (inRing(p, innerRing) && !inWater(p)) plant(p);
      }
    }
  }
  // --- the civic buildings ---------------------------------------------------
  // A town is not only its commerce. The meeting house, the town hall and the
  // market hall are the three buildings everybody in a colonial port could
  // name, and they belong on the squares, where they cannot collide with a
  // tax lot. They also give the skyline of a low town something to be about:
  // a white spire above the roofs is worth more than another six-storey block.
  // THE TOWN HALL GOES WHERE THE LAND IS DEAREST. A city puts its seat of
  // government on its most valuable corner — that is what makes it the seat.
  // `coreHeat` IS the land-value surface the whole generator prices off, so
  // ranking the squares by the heat under them puts the hall at the centre of
  // the town's gravity and the meeting house on the next square along.
  const civicSquares = PARKS_M
    .map((ring, i) => ({ ring, i, a: polygonArea([ring]), heat: coreHeat(centroid(ring)) }))
    .filter((x) => x.a < biggestA * 0.92)   // not the principal green — that is the Common
    .sort((x, y2) => y2.heat - x.heat)      // dearest ground first
    .slice(0, 2);
  // A SURVEYED CITY HAS ITS OWN. Manhattan's City Hall is a real building on a
  // real lot; inventing a New England meeting house on Union Square, a
  // station head-house in Bryant Park or a college row in a pocket park is
  // the generated town leaking onto a real one. The same holds below.
  if (!cfg.plat) civicSquares.forEach((sq, k) => {
    const c = centroid(sq.ring);
    if (inWater(c)) return;
    const ang = cfg.districts[Object.keys(cfg.districts)[0]]?.bearingDeg ?? 0;
    if (k === 1) {
      // THE MEETING HOUSE. Nave, west tower, and a stepped spire — three
      // shrinking prisms, which is exactly how a New England steeple is built.
      addDeco(rect(c[0], c[1], 24, 12, ang), 11.5, 0, "civic");
      addDeco(rect(c[0], c[1], 25.4, 13.2, ang), 13.2, 11.5, "civicroof");
      const t2 = (ang * Math.PI) / 180;
      const tx = c[0] - 13 * TM.cos(t2), ty = c[1] - 13 * TM.sin(t2);
      addDeco(rect(tx, ty, 7.4, 7.4, ang), 26, 0, "civic");         // tower
      addDeco(rect(tx, ty, 6.4, 6.4, ang), 31.5, 26, "civic");      // belfry
      addDeco(rect(tx, ty, 4.6, 4.6, ang + 45), 37, 31.5, "civicroof");
      addDeco(rect(tx, ty, 2.9, 2.9, ang + 45), 42, 37, "civicroof");
      addDeco(rect(tx, ty, 1.3, 1.3, ang + 45), 46.5, 42, "civicroof");
    } else {
      // THE TOWN HALL. A long block with a clock tower and a cupola on top.
      addDeco(rect(c[0], c[1], 32, 16, ang), 14, 0, "civic");
      addDeco(rect(c[0], c[1], 33.4, 17.4, ang), 15.8, 14, "civicroof");
      addDeco(rect(c[0], c[1], 9.5, 9.5, ang), 29, 0, "civic");      // clock tower
      addDeco(rect(c[0], c[1], 7.8, 7.8, ang + 45), 34, 29, "civic"); // cupola
      addDeco(rect(c[0], c[1], 5.4, 5.4, ang + 45), 37.5, 34, "civicroof");
      addDeco(rect(c[0], c[1], 1.6, 1.6, ang), 41, 37.5, "civicroof");
    }
  });

  // A mill on the pond, a head-house on the green the railway already stops
  // at. Decoration stream — these sit on park/pond ground, not on tax lots,
  // so they cannot move a deed. They are why one town has a mill race and
  // another has a canal: the water is an obstacle, the building is the thing
  // you can point at.
  for (const st of cfg.streams ?? []) {
    if (st.kind !== "pond" || !st.ring || st.ring.length < 6) continue;
    const c = centroid(st.ring);
    const ang = drr(0, 360);
    const t = (ang * Math.PI) / 180;
    const mx = c[0] + TM.cos(t) * 8, my = c[1] + TM.sin(t) * 8;
    if (!inRing([mx, my], st.ring)) continue;
    addDeco(rect(mx, my, 14, 10, ang), 8.5, 0, "civic");
    addDeco(rect(mx, my, 15.2, 11.2, ang), 11.2, 8.5, "civicroof");
  }
  for (const s of cfg.plat ? [] : cfg.stations ?? []) {
    let best = null, bd = Infinity;
    for (const ring of PARKS_M) {
      const c = centroid(ring);
      const d = TM.hypot(c[0] - s.xy[0], c[1] - s.xy[1]);
      if (d < bd) { bd = d; best = { ring, c }; }
    }
    if (!best || bd > 90) continue;
    const t = 0.32;
    const x = best.c[0] * (1 - t) + s.xy[0] * t;
    const y = best.c[1] * (1 - t) + s.xy[1] * t;
    if (!inRing([x, y], best.ring) || inWater([x, y])) continue;
    // not on an ordinary green: a 16 m stone block a third of the way in sat
    // on the park's hub, through its column and across its walks
    if ((cfg.parks?.[PARKS_M.indexOf(best.ring)]?.flavour ?? "park") === "park") continue;
    const ang = cfg.districts[Object.keys(cfg.districts)[0]]?.bearingDeg ?? 0;
    addDeco(rect(x, y, 16, 10, ang), 6.4, 0, "civic");
    addDeco(rect(x, y, 17.4, 11.2, ang), 8.6, 6.4, "civicroof");
    addDeco(rect(x, y + 7, 18, 4.2, ang), 4.0, 0, "shed");
  }

  // ONE SIGNATURE LANDMARK PER TOWN — not always hall + spire + light + peak.
  // Deco only, on park / fringe ground, so lots do not move. Mill towns already
  // have a mill on the pond; they draw something else.
  if (!cfg.plat) {
    const kind = cfg.plan?.landmark ?? "church";
    const ang = cfg.districts[Object.keys(cfg.districts)[0]]?.bearingDeg ?? 0;
    const quietPark = PARKS_M
      .map((ring, i) => ({ ring, i, flavour: cfg.parks[i]?.flavour ?? "park", a: polygonArea([ring]) }))
      .filter((x) => x.flavour === "park")
      .sort((a, b) => a.a - b.a)[0];
    const indName = Object.keys(cfg.districts).find((k) => /mill|yard|wharf|dock/i.test(k))
      ?? Object.keys(cfg.districts)[Object.keys(cfg.districts).length - 1];
    const indBlocks = blocks.filter((b) => b.district === indName && b.inset);
    if (kind === "gasometer") {
      const host = indBlocks[0]?.inset ?? quietPark?.ring;
      if (host) {
        const c = centroid(host);
        const oct = (r) => Array.from({ length: 10 }, (_, k) => {
          const a = (k / 10) * Math.PI * 2;
          return [c[0] + r * TM.cos(a), c[1] + r * TM.sin(a)];
        });
        addDeco(oct(11), 22, 0, "silo");
        addDeco(oct(12), 24, 22, "siloroof");
        addDeco(rect(c[0] + 14, c[1], 8, 6, ang), 6, 0, "shed");
      }
    } else if (kind === "roundhouse" && (cfg.stations ?? []).length) {
      const st = cfg.stations[cfg.stations.length - 1];
      const c = st.xy;
      const oct = (r) => Array.from({ length: 12 }, (_, k) => {
        const a = (k / 12) * Math.PI * 2;
        return [c[0] + r * TM.cos(a), c[1] + r * TM.sin(a)];
      });
      addDeco(oct(16), 8.5, 0, "shed");
      addDeco(oct(17.5), 11, 8.5, "civicroof");
    } else if (kind === "college" && quietPark) {
      const c = centroid(quietPark.ring);
      for (let k = -1; k <= 1; k++) {
        addDeco(rect(c[0] + k * 22, c[1], 18, 10, ang), 11, 0, "civic");
        addDeco(rect(c[0] + k * 22, c[1], 19.2, 11.2, ang), 13.4, 11, "civicroof");
      }
    } else if (quietPark) {
      const c = centroid(quietPark.ring);
      addDeco(rect(c[0], c[1], 16, 9, ang), 9, 0, "civic");
      addDeco(rect(c[0], c[1], 17.2, 10.2, ang), 11, 9, "civicroof");
      addDeco(rect(c[0] - 6, c[1], 5, 5, ang), 18, 0, "civic");
      addDeco(rect(c[0] - 6, c[1], 3.2, 3.2, ang + 45), 24, 18, "civicroof");
    }
  }

  // --- THE LANDMARKS ---------------------------------------------------------
  //
  // Measured on the generated city: the tallest building beat the second
  // tallest by three per cent, and there were seven local maxima above sixty
  // per cent of the peak. That is not a skyline, it is a comb. Every real
  // town has a handful of buildings that are the answer to "which one is
  // that" from the water, and none of them are the tallest by a nose.
  //
  // The rule for each of them is the rule the real one was built by — the
  // tower goes on the most land under the dearest ground, the light goes at
  // the harbour mouth, the elevators go where the deep water meets the rail.
  // Nothing here is placed by hand, so every seed gets its own.
  if (PLAN_V < 22) {
    // THE PEAK. A real tax lot, not scenery: it has a BBL, an owner and a
    // price, and you can buy it. It is the site with the most land under the
    // dearest ground, which is how the tallest building in a city actually
    // gets chosen — and it is tallest by a third, not by three per cent,
    // because that is the difference between a landmark and a tall building.
    const site = TM.sortBy(builtLots.filter((x) => x.areaM2 > 400), (x) => -(TM.pow(x.h, 2) * Math.sqrt(x.areaM2)))[0];
    if (site) {
      const tallest = builtLots.reduce((m, x) => Math.max(m, x.floors), 0);
      // Tallest by a third, and capped: this is a harbour town with a
      // sixteen-metre median, not a financial capital. Fifty-two floors is
      // Hartford or Tulsa — a building the whole state knows — and it is the
      // right ceiling for a city this size. Above that it stops being the
      // landmark and starts being a different city.
      const want = Math.min(DZ.peakCap, Math.max(site.floors + 8, Math.round(tallest * rr(1.26, 1.46))));
      const pp = site.pf.properties;
      pp.numfloors = want;
      pp.bldgarea = Math.round((pp.bldgarea / Math.max(1, site.floors)) * want);
      pp.assesstot = pp.assessland + Math.round(pp.bldgarea * rr(200, 340) * 0.45);
      pp.landmark = "peak";
      const bf = buildings.features[site.bi];
      if (bf) {
        bf.properties.heightroof = +((want * 3.55 + rr(2, 6)) * 3.28084).toFixed(1);
        // A TOWER IS SLENDER. Left on its own plate the peak came out as a
        // fifty-storey slab the width of the block, which is a car park with
        // windows. Nobody builds that: above about thirty floors the lift
        // core, the daylight and the wind all argue for a small plate, and
        // slenderness is most of why a tall building looks tall. So the
        // footprint is pulled in toward its own centre and the lot keeps the
        // rest as its plaza — which is exactly the trade the zoning bonus
        // that produced these towers was written to buy.
        const ring = bf.geometry.coordinates[0];
        let cx = 0, cy = 0;
        for (let k = 0; k < ring.length - 1; k++) { cx += ring[k][0]; cy += ring[k][1]; }
        cx /= ring.length - 1; cy /= ring.length - 1;
        let f = want > 40 ? 0.52 : want > 28 ? 0.62 : 0.74;
        // PLAN 21: AND IT STILL COVERS ITS LOT (owner, 2026-12-11: "this
        // building takes up way too little of the land area"). The pull-in
        // above ran after the coverage floor every other building is held to
        // (MIN_COVER, the owner's call of Oct 2026: a thin shaft on an empty
        // lot reads as a bug), so the one building the whole town looks at
        // stood on 15-25% of its lot in a field of lawn: measured on a
        // generated town, a 44-floor office tower on 450 m2 of a 2,620 m2
        // lot, a 4,800 sf plate, which is a lift core with a corridor round
        // it and not an office floor. A real tall tower gets its slenderness
        // above a base that fills the lot (the massing step draws the
        // setbacks), not by leaving the lot empty. The pull-in now stops at
        // the floor; a footprint already at the floor is left where it is.
        if (PLAN_V >= 21) {
          const cov0 = polygonArea([ring.map((q) => proj.toXY(q))]) / site.areaM2;
          f = Math.min(1, Math.max(f, Math.sqrt(MIN_COVER / Math.max(cov0, 1e-6))));
        }
        bf.geometry.coordinates[0] = ring.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f]);
        pp.bldgarea = Math.round(pp.bldgarea * f * f);
        pp.assesstot = pp.assessland + Math.round(pp.bldgarea * rr(220, 360) * 0.45);
      }
    }

    const gc = cfg.cores[0]?.xy ?? [0, 0];

    // THE ELEVATORS. Where the deep water meets the rail: a head house and a
    // rank of cylinders, which the renderer draws as many-sided prisms. Grain
    // silos are the one industrial building that is taller than the district
    // around it, and a working harbour without them is a marina.
// THE GRAIN ELEVATORS GO WITH THE REST OF THE HARBOUR — see PIERS_M above.
    // These were the tallest industrial structures on the waterfront at 30-37m,
    // a rank of silos on the quay, and they are exactly the "dock-looking"
    // thing that was asked to come off.
  }


  // STREET FURNITURE. A rail runs the whole waterfront; the benches are
  // placed further down, once the promenade has been added to the walks.
  // Both are the kind of thing you only notice when it is missing — an
  // esplanade with nothing to lean on is a drawing of an esplanade.
  const benchFeatures = [];
  const railFeatures = [];
  for (let i = 0; i < innerRing.length; i++) {
    const a = innerRing[i], b = innerRing[(i + 1) % innerRing.length];
    const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = (TM.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    // innerRing came out of offsetInward, which is one output vertex per input
    // vertex, so COAST_M[i] is this vertex's own point on the shoreline. Walk
    // BOTH edges together — holding q at the segment's start vertex made the
    // rail wander back toward that corner across a long run of seawall.
    const qa = COAST_M[i % COAST_M.length], qb = COAST_M[(i + 1) % COAST_M.length];
    for (let d = 0; d < len; d += 3.2) {
      const t = d / len;
      const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
      const qx = qa[0] + (qb[0] - qa[0]) * t, qy = qa[1] + (qb[1] - qa[1]) * t;
      railFeatures.push({ p: [px * 0.45 + qx * 0.55, py * 0.45 + qy * 0.55], r: ang });
    }
  }

  // THE PROMENADE. The esplanade was a blank cream band; now a walk runs the
  // whole waterfront halfway between the shore road and the sea. Pushed onto
  // pathFeatures before the dry-land split so a creek mouth does not leave a
  // gravel line across the water.
  const promenade = innerRing.map((p, i) => {
    const q = COAST_M[i % COAST_M.length];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
  pathFeatures.push([...promenade, promenade[0]]);

  // NO WALK CROSSES OPEN WATER. The cross paths run corner-to-centre and the
  // pond is deliberately offset from centre, so one of the four always cut
  // straight through it — and now that the walks are laid as real surfaces
  // above the pond rather than as a thin line under it, the result was a
  // gravel causeway across the middle of the lake. The same pass used to
  // skip the creek: a diagonal river through the Common kept its X of
  // gravel and its trees, because only the decorative pond counted as wet.
  //
  // Split each polyline into the runs that stay on dry land, keeping the
  // original vertices so long straight walks stay long: the bench pass
  // downstream measures segment length, and a path chopped into two-metre
  // samples would never get a bench again.
  {
    const dry = (p) => !inWater(p) && !pondFeatures.some((pd) => inRing(p, pd));
    const out = [];
    for (const line of pathFeatures) {
      let run = [];
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i], b = line[i + 1];
        const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(len / 1.5));
        let prev = a, prevDry = dry(a);
        if (prevDry && !run.length) run.push(a);
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          const pDry = dry(p);
          if (pDry !== prevDry) {
            // the shoreline crossing, to within the sample step
            const edge = [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2];
            if (prevDry) { run.push(edge); if (run.length > 1) out.push(run); run = []; }
            else run = [edge];
          }
          prev = p; prevDry = pDry;
        }
        if (prevDry) run.push(b);
      }
      if (run.length > 1) out.push(run);
    }
    pathFeatures.length = 0;
    pathFeatures.push(...out);
  }

  // (no bandstand here: the renderer stands its own open one — a plinth,
  // eight iron columns and an ogee roof — on the principal green. Built from
  // stacked deco prisms it could only ever be a solid drum, which read as a
  // tower or an oil tank by the pond.)
  // Trees on the promenade's landward side — the harbor-front everybody
  // actually strolls. The walk itself was already laid (and split at creek
  // mouths) before the dry-land pass above.
  for (let i = 0; i < innerRing.length; i += 2) {
    const p = innerRing[i], q = COAST_M[i % COAST_M.length];
    if (rand() < 0.62) plant([
      p[0] * 0.7 + q[0] * 0.3 + rr(-2, 2),
      p[1] * 0.7 + q[1] * 0.3 + rr(-2, 2),
    ]);
  }

  // the boulevard's own trees, by reference, so the clean-up below can stop
  // the rows where the boulevard meets a park (WHERE A BOULEVARD MEETS A PARK)
  const alleeTrees = new Set();
  // AN ALLÉE DOWN THE BOULEVARD. The diagonal was the widest, barest strip in
  // town. Where the reservation carries a median (see THE MEDIAN above) the
  // two rows stand on the mall, which is where a boulevard's trees actually
  // grow; on a plain seam street they stay the paired rows down its edges.
  (cfg.diagonals ?? []).forEach((d, k) => {
    const t2 = (d.deg * Math.PI) / 180;
    const ux = TM.cos(t2), uy = TM.sin(t2);
    const nx2 = -uy, ny2 = ux;
    const med = DIAG_MED[k];
    const off = med ? Math.max(0.9, med / 2 - 1.8) : d.h / 2 - 2.2;
    for (let u = -d.w / 2 + 8; u < d.w / 2 - 8; u += rr(13, 18)) {
      for (const side of [-1, 1]) {
        const px = d.cx + ux * u + nx2 * side * off;
        const py = d.cy + uy * u + ny2 * side * off;
        if (inRing([px, py], innerRing)) {
          const pt = [px + rr(-1, 1), py + rr(-1, 1)];
          plant(pt);
          alleeTrees.add(pt);
        }
      }
    }
  });

  // Nothing planted may end up standing in open water. The scatter pass
  // checked, the willow pass pushed outward and trusted the arithmetic, and
  // the wobble on the pond ring meant a few of them waded in anyway.
  //
  // This runs LAST, after the promenade and the boulevard allee have had
  // their say. It used to sit up with the park scatter, which meant it
  // never saw the allee — and the diagonal cuts straight across the Common,
  // so the grandest avenue in town planted two trees in the middle of the
  // pond and left them standing there. The creek is the same class of wet
  // as the pond: a willow in the ribbon is a tree in the river.
  for (let i = treeFeatures.length - 1; i >= 0; i--) {
    const t2 = treeFeatures[i];
    const near = pondFeatures.some((pd) => {
      const pc = centroid(pd);
      // test against the pond grown by three metres — a tree on the very lip
      // of the water is a tree in the water once it has a canopy
      return inRing([pc[0] + (t2[0] - pc[0]) * 0.93, pc[1] + (t2[1] - pc[1]) * 0.93], pd);
    });
    // A boulevard's rows stop where it meets a park: none on the frontage
    // road round the green, none marching on across the lawn.
    const onParkRoad = alleeTrees.has(t2) && PARKS_M.some((r) => inRing(t2, r) || distToRing(t2, r) < PARK_CLEAR + 4);
    if (near || inWater(t2) || onParkRoad) treeFeatures.splice(i, 1);
  }

  // BENCHES, last, so the promenade counts as a walk. A bench model faces its
  // own local +Y, which is the LEFT of the direction the walk runs, so a bench
  // set down on the left-hand verge has to be spun to look back at the path —
  // otherwise half the seats in every park stare into a hedge.
  for (const line of pathFeatures) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1];
      const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 9) continue;
      const ang = (TM.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      for (let d = rr(5, 12); d < len - 4; d += rr(22, 38)) {
        const t = d / len;
        const px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
        const side = rand() < 0.5 ? 1 : -1;
        const bp = [px + nx * side * 2.6, py + ny * side * 2.6];
        if (inWater(bp)) continue;
        benchFeatures.push({
          p: bp,
          r: ang + (side > 0 ? 180 : 0),
        });
      }
    }
  }
  // And the ones that matter most: the harbour seats. These do not face the
  // walk, they face the water, because nobody sits on a waterfront bench to
  // look at the pavement behind them.
  for (let i = 0; i < innerRing.length; i += 2) {
    const p = innerRing[i], q = COAST_M[i % COAST_M.length];
    if (rand() > 0.34) continue;
    const sx = q[0] - p[0], sy = q[1] - p[1];
    const sl = TM.hypot(sx, sy) || 1;
    // local +Y must point out to sea, so the bearing is the seaward one less 90°
    benchFeatures.push({
      p: [p[0] + sx * 0.34, p[1] + sy * 0.34],
      r: (TM.atan2(sy / sl, sx / sl) * 180) / Math.PI - 90,
    });
  }

  // --- the water itself ------------------------------------------------------
  // A band of shallows follows the coast, and the waterline gets a foam
  // stroke — the two cheapest things that stop the sea reading as one flat
  // sheet of blue paint.
  const shallowsRing = offsetInward(COAST_M, -34);

  // SHORE THAT IS NOT ONE MATERIAL. Paint, not obstacles: marsh in the cove,
  // beach on the open side, seawall downtown, rock under the light.
  const harbourAt = cfg.plan?.harbour ?? [0, 0];
  const coveAt = cfg.plan?.cove ?? harbourAt;
  const headAt = cfg.plan?.headland ?? (cfg.lighthouse || null) ?? harbourAt;
  const shoreKindAt = (p) => {
    const dH = TM.hypot(p[0] - harbourAt[0], p[1] - harbourAt[1]);
    const dC = TM.hypot(p[0] - coveAt[0], p[1] - coveAt[1]);
    const dL = TM.hypot(p[0] - headAt[0], p[1] - headAt[1]);
    if (dH <= dC && dH <= dL && dH < 420) return "seawall";
    if (dC <= dH && dC <= dL && dC < 380) return "marsh";
    if (dL <= dH && dL <= dC && dL < 280) return "rock";
    return "beach";
  };
  const shoreBands = [];
  const quayLine = [];
  for (let i = 0; i < COAST_M.length; i++) {
    const a = COAST_M[i], b = COAST_M[(i + 1) % COAST_M.length];
    const kind = shoreKindAt(a);
    const midp = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = TM.hypot(dx, dy) || 1;
    let nx = dy / L, ny = -dx / L;
    const c0 = centroid(COAST_M);
    if ((midp[0] - c0[0]) * nx + (midp[1] - c0[1]) * ny > 0) { nx = -nx; ny = -ny; }
    // nx,ny now point seaward
    const inland = 6, out = kind === "marsh" ? 28 : kind === "rock" ? 14 : 8;
    const ring = [
      [a[0] - nx * inland, a[1] - ny * inland],
      [b[0] - nx * inland, b[1] - ny * inland],
      [b[0] + nx * out, b[1] + ny * out],
      [a[0] + nx * out, a[1] + ny * out],
    ];
    shoreBands.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
      properties: { kind },
    });
    if (kind === "seawall") quayLine.push(proj.toLL(a));
  }
  if (quayLine.length > 1) quayLine.push(quayLine[0]);
  const quayFeat = quayLine.length > 2 ? [{
    type: "Feature",
    geometry: { type: "LineString", coordinates: quayLine },
    properties: { kind: "quay" },
  }] : [];

  const stations = {
    type: "FeatureCollection",
    features: cfg.stations.map((s, i) => ({
      type: "Feature", id: i + 1,
      geometry: { type: "Point", coordinates: proj.toLL(s.xy) },
      properties: { stop_name: s.name, daytime_routes: s.lines, weight: s.weight },
    })),
  };

  // Plan 22 keeps the tower proposals made by the districts. Test their
  // actual footprints after the prewar solve, before assigning tenants.
  if (PLAN_V >= 22) {
    settleCohorts(builtLots, cfg.stations, parcels.features, (b, displacement) => {
      if (HAND) return;               // the record's building stands as the tax roll files it
      const p = b.pf.properties;
      const plate = p.bldgarea / p.numfloors;
      const envelope = Math.max(p.commfar, p.resfar) * p.lotarea;
      let floors = p.numfloors;
      if (towerSolves.has(b.bbl) && floors > WALKUP_FLOORS) {
        // Four floors is the low-rise hard-cost reference (land/value.rs).
        floors = towerFloors(p, 4, displacement);
      }
      // Postwar distribution needs road access, staging land and a broad
      // plate. Use the Interstate era, the existing 220 m arterial catchment
      // and land/value.rs PRODUCT_LOT_MIN_SF as distribution proxies.
      // Older freight lofts and small stacked workshops retain their form.
      if ((PLAN_V === 22 || cfg.plat) && p.bldgclass === "E9" && p.yearbuilt >= 1956 && p.corridorm <= 220
          && p.lotarea >= 43_560 * 0.5 * 0.8) floors = 1;
      const area = Math.min(Math.round(plate * floors), Math.floor(envelope));
      if (area !== p.bldgarea || floors !== p.numfloors) {
        const roof = buildings.features[b.bi].properties;
        roof.heightroof = +(roof.heightroof * floors / p.numfloors).toFixed(1);
        p.assesstot = p.assessland + Math.round((p.assesstot - p.assessland) * area / p.bldgarea);
        p.bldgarea = area;
        b.floors = p.numfloors = floors;
      }
    });
  }

  // Fit the final use, including frames reassigned by balanceUses. An
  // inherited loft or constrained workshop stays in its frame (F9). A
  // postwar distribution shed (E9) trades upper floors and yard for access.
  function finishIndustry(b) {
    const p = b.pf.properties;
    const bf = buildings.features[b.bi];
    const ring = f => f.geometry.coordinates[0].slice(0, -1).map(proj.toXY);
    const fp = p.yearbuilt >= 1956 && p.corridorm <= 220 && p.lotarea >= 43_560 * 0.5 * 0.8
      && !p.landmark && !p.reserved && freightPlate(ring(b.pf), ring(bf), b.street);
    if (!fp) { p.bldgclass = "F9"; return; }
    const area = Math.min(Math.round(p.lotarea * polygonArea([fp]) / b.areaM2),
      Math.floor(Math.max(p.commfar, p.resfar) * p.lotarea));
    bf.geometry.coordinates = [[...fp.map(proj.toLL), proj.toLL(fp[0])]];
    bf.properties.heightroof = +(bf.properties.heightroof / p.numfloors).toFixed(1);
    p.assesstot = p.assessland + Math.round((p.assesstot - p.assessland) * area / p.bldgarea);
    p.bldgarea = area;
    b.floors = p.numfloors = 1;
  }

  // PLAN 18: THE TOWN IS BUILT FOR ITS PEOPLE. Every building the massing
  // drew stands; what each one is FOR is set by the region's demand (demand.mjs).
  // Surveyed sites take their use from the earlier site pass.
  const __t0 = performance.now();
  const demandMix = HAND ? recordUses(builtLots, HAND.region) : PLAN_V >= 18 && !cfg.plat
    ? balanceUses(builtLots, { seed: cfg.seed, density: cfg.density, districts: cfg.districts, planV: PLAN_V, finishIndustry }) : null;

  const jobsByBlock = new Map();
  for (const f of parcels.features) {
    const p = f.properties;
    const L = (p.bldgclass ?? "")[0];
    let office, industrial, retail;
    if (PLAN_V >= 22) {
      if (!p.bldgarea) continue;
      const { mix } = p.shop !== undefined ? shopMix(p.bldgclass, p.shop) : resolveMix(assetClass(p.bldgclass, p.landuse, p.bldgarea),
        p.numfloors, p.unitsres, String(p.bbl), p.upper, PLAN_V);
      const area = rentableArea(p.bldgarea, p.numfloors);
      const homes = area * (mix?.multifamily ?? 0);
      if (homes) p.unitsres = Math.max(1, Math.round(homes / 900));
      else if (PLAN_V >= 23) p.unitsres = 0;
      office = area * (mix?.office ?? 0) / 230;
      industrial = L === "G" ? 0 : area * (mix?.industrial ?? 0) / 550;
      retail = area * (mix?.retail ?? 0) / 400;
    } else {
      office = L === "O" ? p.bldgarea / 230 : 0;
      industrial = (L === "E" || L === "F") ? p.bldgarea / 550 : 0;
      retail = L === "K" ? p.bldgarea / 400
        : (p.bldgclass === "RM" || p.bldgclass === "S1") ? p.bldgarea / 700 : 0;
    }
    const jobs = office + industrial + retail;
    if (!jobs) continue;
    const cur = jobsByBlock.get(p.block) ?? { jobs: 0, office: 0, industrial: 0, retail: 0, x: 0, y: 0, n: 0 };
    const ring = f.geometry.coordinates[0];
    cur.jobs += jobs;
    cur.office += office;
    cur.industrial += industrial;
    cur.retail += retail;
    cur.x += ring.reduce((s, q) => s + q[0], 0) / ring.length;
    cur.y += ring.reduce((s, q) => s + q[1], 0) / ring.length;
    cur.n++;
    jobsByBlock.set(p.block, cur);
  }
  const employment = {
    type: "FeatureCollection",
    features: [...jobsByBlock.values()].map((b, i) => ({
      type: "Feature", id: i + 1,
      geometry: { type: "Point", coordinates: [b.x / b.n, b.y / b.n] },
      properties: {
        jobs: Math.round(b.jobs),
        office: Math.round(b.office),
        industrial: Math.round(b.industrial),
        retail: Math.round(b.retail),
      },
    })),
  };

  // --------------------------------------------------- THE APRON IS A FRAME
  //
  // The apron features used to be the raw reservation polygons: every park's
  // full +PARK_CLEAR dilation — asphalt painted under the whole lawn, which is
  // how a 380 m park measured as a 112,000 m2 field of it — and every
  // diagonal's full rectangle, one bare band from coast to coast. The ground
  // the eye actually sees is the FRAME: the 12 m frontage road round the
  // green, and the roadway between its own cross streets. So that is what is
  // painted, piece by piece. The reservation geometry itself (APRONS,
  // OBSTACLES) is untouched — it still backs the obstacle subtraction and the
  // coverage metric, so no lot moves on account of the paint.
  const apronPaintM = [];
  for (const ring of PARKS_M) {
    const ccw = ringArea(ring) > 0;
    const n = ring.length;
    const outN = [];
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const L = TM.hypot(ex, ey) || 1;
      outN.push(ccw ? [ey / L, -ex / L] : [-ey / L, ex / L]);
    }
    // reach just past the kerb line so the frame meets the painted green with
    // no bare seam between them
    const IN = PARK_KERB + 0.3;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const [ox, oy] = outN[i];
      apronPaintM.push([
        [a[0] - ox * IN, a[1] - oy * IN], [b[0] - ox * IN, b[1] - oy * IN],
        [b[0] + ox * PARK_CLEAR, b[1] + oy * PARK_CLEAR], [a[0] + ox * PARK_CLEAR, a[1] + oy * PARK_CLEAR],
      ]);
      // the corner return: a miter quad filling the wedge between this edge's
      // strip and the next one's, out to the miter point (capped on the
      // sharpest park corners — the sliver past the cap is paveland anyway)
      const [ox2, oy2] = outN[(i + 1) % n];
      const mx = ox + ox2, my = oy + oy2;
      const mL = TM.hypot(mx, my);
      if (mL < 1e-6 || ox * ox2 + oy * oy2 > 0.9994) continue;
      const miter = Math.min(PARK_CLEAR * 3, (PARK_CLEAR * 2) / mL);
      apronPaintM.push([
        [b[0] - (mx / mL) * IN, b[1] - (my / mL) * IN],
        [b[0] + ox * PARK_CLEAR, b[1] + oy * PARK_CLEAR],
        [b[0] + (mx / mL) * miter, b[1] + (my / mL) * miter],
        [b[0] + ox2 * PARK_CLEAR, b[1] + oy2 * PARK_CLEAR],
      ]);
    }
  }
  // Roadway paint per diagonal, cut at its own crossings. The frontage runs
  // recorded in pushBlock say where cells actually face the reservation; a
  // break in them of 6 m or more is a cross street (the narrowest district
  // street is 9 m, organic 6.3), and past 30 m it is not a crossing but a
  // park, a creek or open ground — the stretch there stands as its own
  // segment. Each segment ends at a marked crossing: the flanking blocks'
  // own crosswalk bars reach across the carriageway at exactly these breaks.
  const medianFeaturesM = [];
  // WHERE A BOULEVARD MEETS A PARK. A diagonal's reservation is cut straight
  // across the town, and where it crossed a park its roadway and planted mall
  // were painted on through the green — a road that ran into the lawn and
  // vanished under it, an allée marching on across the grass. A boulevard
  // meets a park the way it meets a circus: at the park's own frontage road.
  // So the roadway stops at the frontage ring and the mall stops a little
  // short of it, a nose of kerb the turning traffic swings round. Paint and
  // context only; the reservation geometry and every lot are untouched.
  const parkRes = (p, extra) => PARKS_M.some((r) => inRing(p, r) || distToRing(p, r) < PARK_CLEAR + extra);
  // [u0, u1] stretches of a diagonal's centreline that lie in a park's reservation
  const parkSpans = (D, at, extra) => {
    const spans = [];
    let open = null;
    for (let u = -D.halfU; u <= D.halfU + 0.01; u += 1) {
      const hit = parkRes(at(u, 0), extra);
      if (hit && open === null) open = u;
      if (!hit && open !== null) { spans.push([open, u]); open = null; }
    }
    if (open !== null) spans.push([open, D.halfU]);
    return spans;
  };
  // what is left of [u0, u1] once the spans are taken out
  const minusSpans = (u0, u1, spans) => {
    let pieces = [[u0, u1]];
    for (const [s0, s1] of spans) {
      const next = [];
      for (const [a, b] of pieces) {
        if (s1 <= a || s0 >= b) { next.push([a, b]); continue; }
        if (s0 > a) next.push([a, s0]);
        if (s1 < b) next.push([s1, b]);
      }
      pieces = next;
    }
    return pieces.filter(([a, b]) => b - a >= 2);
  };
  DIAG_AX.forEach((D, k) => {
    const nx2 = -D.uy, ny2 = D.ux;
    const at = (u, v) => [D.cx + D.ux * u + nx2 * v, D.cy + D.uy * u + ny2 * v];
    const roadSpans = parkSpans(D, at, 0);
    const mallSpans = parkSpans(D, at, 6);
    const cutsFrom = (ivs) => {
      const runs = [];
      for (const iv of ivs.slice().sort((p, q) => p[0] - q[0])) {
        const last = runs[runs.length - 1];
        if (last && iv[0] <= last[1] + 4) last[1] = Math.max(last[1], iv[1]);
        else runs.push([iv[0], iv[1]]);
      }
      const out = [];
      let prev = -D.halfU;
      for (const [r0, r1] of runs) {
        const gap = r0 - prev;
        if (gap >= 30) out.push(prev + 3, r0 - 3);
        else if (gap >= 6) out.push((prev + r0) / 2);
        prev = Math.max(prev, r1);
      }
      if (D.halfU - prev >= 30) out.push(prev + 3);
      return out;
    };
    const dedupe = (raw) => {
      raw.sort((p, q) => p - q);
      const cuts = [-D.halfU];
      for (const c of raw) if (c - cuts[cuts.length - 1] >= 2 && D.halfU - c >= 2) cuts.push(c);
      cuts.push(D.halfU);
      return cuts;
    };
    // Carriageways break at every junction, T or crossing; the mall breaks
    // only where a street actually crosses it — where BOTH sides gap at once.
    const sideCuts = dedupe([
      ...cutsFrom(diagFrontage[k].filter((x) => x[2] === 0)),
      ...cutsFrom(diagFrontage[k].filter((x) => x[2] === 1)),
    ]);
    const med = DIAG_MED[k];
    const bands = med ? [[med / 2, D.halfV], [-D.halfV, -med / 2]] : [[-D.halfV, D.halfV]];
    for (let c = 0; c + 1 < sideCuts.length; c++) {
      const u0 = sideCuts[c], u1 = sideCuts[c + 1];
      if (u1 - u0 < 2) continue;
      for (const [a, b] of minusSpans(u0, u1, roadSpans)) {
        for (const [v0, v1] of bands) {
          apronPaintM.push([at(a, v0), at(b, v0), at(b, v1), at(a, v1)]);
          // PLAN 12: A CARRIAGEWAY IS A STREET. The boulevard's roadways were
          // asphalt with no line of their own (its one street line runs down
          // the median), so they drew unmarked and carried no traffic. Each
          // band gets a centre line between its kerbs: the median's edge, and
          // 1.5 m inside the clearance line where the blocks' footway ends.
          if (PLAN_V >= 12 && b - a >= 12) {
            const lo = Math.max(v0, -D.halfV + 1.5), hi = Math.min(v1, D.halfV - 1.5);
            const w = hi - lo, vc = (lo + hi) / 2;
            if (w >= 5) centerFeatures.push({
              type: "Feature",
              geometry: { type: "LineString", coordinates: [proj.toLL(at(a + 1, vc)), proj.toLL(at(b - 1, vc))] },
              properties: { kind: "centerline", cls: med ? "boulevard" : "seam", w: Math.round(w * 10) / 10, mk: med ? 1 : w >= 21 ? 2 : w >= 13 ? 1 : 0 },
            });
          }
        }
      }
    }
    if (med) {
      const mallCuts = dedupe(cutsFrom(diagFrontage[k]));
      for (let c = 0; c + 1 < mallCuts.length; c++) {
        const u0 = mallCuts[c], u1 = mallCuts[c + 1];
        if (u1 - u0 < 6) continue;
        for (const [a, b] of minusSpans(u0, u1, mallSpans)) {
          if (b - a < 6) continue;
          medianFeaturesM.push([at(a, -med / 2), at(b, -med / 2), at(b, med / 2), at(a, med / 2)]);
        }
      }
    }
  });
  // THE CIRCUS IS GREEN. The radial plan's monument island was a grey disc of
  // block pavement. It is the one piece of ground the whole district is aimed
  // at, and in every built example it is planted — the Étoile, the Schloss
  // garden, every Victorian circus. Turfed with the park discipline: the
  // green stands PARK_CLEAR + PARK_KERB inside the plinth ring, so the
  // circus carriageway stays asphalt and no lot comes within the same
  // clearance a park keeps. Paint and context only — the plinth cell and the
  // obstacle set are untouched.
  const CIRCUS_GREEN_M = blocks
    .filter((b) => b.circus)
    .map((b) => erode(b.ring, PARK_CLEAR + PARK_KERB))
    .filter((g) => g && polygonArea([g]) > 30);
  // SO IS THE GROUND TWO STREETS LEAVE TOO NARROW TO BUILD ON (plan 25). A town of many neighbourhoods has more places where
  // two of their streets run together, and the wedge or strip between them was bare paving. New York plants its own: the
  // Greenstreets, its traffic triangles and medians turned to lawn and trees since 1996. A tip keeps its footway round it;
  // a strip with no kerb of its own leaves a lane and a parking lane (6.5 m) on each side.
  if (cfg.quarters) for (const b of blocks) {
    if (b.circus || !(b.gore || !b.inset)) continue;
    const g = b.inset ? erode(b.inset, 2.4) : erode(b.ring, 6.5);
    if (g && polygonArea([g]) > 120) CIRCUS_GREEN_M.push(g);
  }

  const context = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...shallowsRing.map(proj.toLL), proj.toLL(shallowsRing[0])]] },
        properties: { kind: "shallows" },
      },
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[...COAST, COAST[0]]] }, properties: { kind: "land" } },
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates: [...COAST, COAST[0]] },
        properties: { kind: "coastline" },
      },
      ...shoreBands,
      ...quayFeat,
      esplanade,
      paveland,
      ...PIERS_M.map((ring) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
        properties: { kind: "pier" },
      })),
      ...BREAKWATERS.map((ring) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
        properties: { kind: "breakwater" },
      })),
      // Painted turf is the kerb-inset green, not the full reservation — see
      // PARK_KERB above. Water is a hole so the 3D lawn cannot triangulate
      // across the race (a solid plate over the channel is the "canal walls"
      // in the park).
      ...PARK_GREEN_M.map((ring, i) => ({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [...ring.map(proj.toLL), proj.toLL(ring[0])],
            ...waterHolesLL(ring, CHANNEL_M, proj.toLL),
          ],
        },
        properties: { kind: "park", flavour: cfg.parks[i]?.flavour ?? "park" },
      })),
      ...(cfg.streams ?? []).filter((st) => st.paint !== false).map((st) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...st.ring.map(proj.toLL), proj.toLL(st.ring[0])]] },
        properties: { kind: "stream", water: st.kind ?? "creek", name: st.name },
      })),
      ...(cfg.bridges ?? []).map((br) => {
        const ring = rect(br.cx, br.cy, br.w, br.h, br.deg);
        return {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
          // the span and the channel it spans, for the renderer's deck: the
          // gap is `w` long down the flow, and the creek either side of it is
          // measured off the painted ribbon, since the config does not keep it
          properties: {
            kind: "bridge", name: br.name, deg: br.deg ?? 0, w: br.w ?? 16, h: br.h ?? 11,
            // and the green corridor the lots were cut back from, which is
            // what a footbridge actually has to span from pavement to pavement
            cw: (() => {
              const t = ((br.deg ?? 0) * Math.PI) / 180;
              const ux = TM.cos(t), uy = TM.sin(t);
              const inCut = (p) => CUT_M.some((r) => inRing(p, r)) || inChannel(p);
              let lo = 0, hi = 0;
              while (lo < 60 && inCut([br.cx - uy * lo, br.cy + ux * lo])) lo += 0.5;
              while (hi < 60 && inCut([br.cx + uy * hi, br.cy - ux * hi])) hi += 0.5;
              return lo + hi;
            })(),
            rw: (() => {
              const t = ((br.deg ?? 0) * Math.PI) / 180;
              const ux = TM.cos(t), uy = TM.sin(t);
              let best = 0;
              for (const sgn of [-1, 1]) {
                for (let d = (br.w ?? 16) / 2; d < (br.w ?? 16) / 2 + 12; d += 1.5) {
                  const px = br.cx + ux * d * sgn, py = br.cy + uy * d * sgn;
                  if (!inChannel([px, py])) continue;
                  let lo = 0, hi = 0;
                  while (lo < 40 && inChannel([px - uy * lo, py + ux * lo])) lo += 0.5;
                  while (hi < 40 && inChannel([px + uy * hi, py - ux * hi])) hi += 0.5;
                  best = Math.max(best, lo + hi);
                  break;
                }
              }
              return best;
            })(),
          },
        };
      }),
      // The frontage road around each park and the roadway of each diagonal,
      // painted as frames and segments rather than as whole reservations —
      // see THE APRON IS A FRAME. Punch the race so no piece leaves a paved
      // triangle spanning the channel.
      ...apronPaintM.map((ring) => ({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [...ring.map(proj.toLL), proj.toLL(ring[0])],
            ...waterHolesLL(ring, CHANNEL_M, proj.toLL),
          ],
        },
        properties: { kind: "apron" },
      })),
      // The boulevard mall between the carriageways, with the allée standing
      // on it. Its own kind: it is planted ground inside a roadway, neither
      // apron asphalt nor a park (a park keeps PARK_CLEAR from lots; a mall
      // is nine metres from them by design).
      ...medianFeaturesM.map((ring) => ({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [...ring.map(proj.toLL), proj.toLL(ring[0])],
            ...waterHolesLL(ring, CHANNEL_M, proj.toLL),
          ],
        },
        properties: { kind: "median" },
      })),
      // THE CIRCUS IS GREEN — the radial hub's monument island, turfed.
      ...CIRCUS_GREEN_M.map((ring) => ({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [...ring.map(proj.toLL), proj.toLL(ring[0])],
            ...waterHolesLL(ring, CHANNEL_M, proj.toLL),
          ],
        },
        properties: { kind: "park", flavour: "circus" },
      })),
      // Kerb line on the painted green's outer edge. Own kind: tagging these
      // `street` put a sidewalk, a curb, dashes and a row of parked cars around
      // every park — and a kilometre-long boulevard tagged `shore` got the
      // shore-road stroke across the town. Skip the stretch that runs through
      // the race; a kerb across water is the same smear as a sidewalk.
      ...[...PARK_GREEN_M, ...CIRCUS_GREEN_M].flatMap((ring) => {
        const segs = [];
        let cur = [];
        const n = ring.length;
        for (let i = 0; i < n; i++) {
          const a = ring[i], b = ring[(i + 1) % n];
          if (drySeg(a, b)) {
            if (!cur.length) cur.push(a);
            cur.push(b);
          } else if (cur.length >= 2) {
            segs.push(cur);
            cur = [];
          } else {
            cur = [];
          }
        }
        if (cur.length >= 2) segs.push(cur);
        return segs.map((pts) => ({
          type: "Feature",
          geometry: { type: "LineString", coordinates: pts.map(proj.toLL) },
          properties: { kind: "parkkerb" },
        }));
      }),
      // A seam or boulevard is one long chord. `fits` keeps most greens off
      // those reservations; the ones that still land on one used to paint a
      // carriageway through the Common. Break the line at the turf — do not
      // recut the lots, just stop drawing asphalt on the lawn.
      ...(cfg.diagonals ?? []).flatMap((d, i) => {
        const t = (d.deg * Math.PI) / 180;
        const a = [d.cx - (d.w / 2) * TM.cos(t), d.cy - (d.w / 2) * TM.sin(t)];
        const b = [d.cx + (d.w / 2) * TM.cos(t), d.cy + (d.w / 2) * TM.sin(t)];
        const cls = i < (cfg.plan?.seams ?? 0) ? "seam" : "boulevard";
        const len = TM.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(2, Math.ceil(len / 8));
        const segs = [];
        let cur = [];
        for (let k = 0; k <= steps; k++) {
          const u = k / steps;
          const p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
          if (!inPark(p)) {
            cur.push(p);
          } else if (cur.length >= 2) {
            segs.push(cur);
            cur = [];
          } else {
            cur = [];
          }
        }
        if (cur.length >= 2) segs.push(cur);
        return segs.map((pts) => ({
          type: "Feature",
          geometry: { type: "LineString", coordinates: pts.map(proj.toLL) },
          properties: { kind: "street", cls },
        }));
      }),
      ...pavementFeatures,
      ...crosswalkFeatures.map((ring) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
        properties: { kind: "crosswalk" },
      })),
      ...blockFeatures,
      // plan 4: the back alleys, laid on the block they run through
      ...ALLEYS_M.map((ring) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
        properties: { kind: "alley" },
      })),
      ...centerFeatures,
      ...streetFeatures,
      ...sidewalkFeatures,
      ...parkFootFeatures,
      ...curbFeatures,
      ...zebraFeatures,
      ...crossingFeatures,
      ...bankFeatures,
      shoreRoad,
      ...pondFeatures.map((ring) => ({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [[...ring.map(proj.toLL), proj.toLL(ring[0])]] },
        properties: { kind: "pond" },
      })),
      ...pathFeatures.map((line) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: line.map(proj.toLL) },
        properties: { kind: "parkpath" },
      })),
      ...benchFeatures.map((b) => ({
        type: "Feature", geometry: { type: "Point", coordinates: proj.toLL(b.p) }, properties: { kind: "bench", rot: +b.r.toFixed(1) },
      })),
      ...railFeatures.map((b) => ({
        type: "Feature", geometry: { type: "Point", coordinates: proj.toLL(b.p) }, properties: { kind: "rail", rot: +b.r.toFixed(1) },
      })),
      ...treeFeatures.map((p) => ({
        type: "Feature", geometry: { type: "Point", coordinates: proj.toLL(p) }, properties: { kind: "tree" },
      })),
      ...cfg.stations.map((s) => ({
        type: "Feature", geometry: { type: "Point", coordinates: proj.toLL(s.xy) }, properties: { kind: "station", name: s.name },
      })),
      ...cfg.labels.map((l) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: proj.toLL(l.xy) },
        properties: { kind: "label", labelKind: l.labelKind, name: l.name },
      })),
    ],
  };

  const manifest = {
    source: "fictional", city: cfg.name, district: cfg.district, seed: cfg.seed, lodes: true,
    // leaf key -> display name, so a parcel's district can be printed
    districts: cfg.districtNames ?? {},
    // street plan 4: lots cut by frontage, demand read per nearest platform
    ...(FRONTAGE ? { frontagePlat: true } : {}),
    // plan 18: the island in its region, and the uses its demand set
    ...(demandMix ? { region: demandMix } : {}),
  };

  // --- coverage -------------------------------------------------------------
  // The whole point of the file, measured. Sample the buildable land on a 10 m
  // lattice; a sample is ACCOUNTED FOR if it sits in a block cell, a park, or
  // the boulevard. Anything else is bare ground the player would see as a void.
  const coverage = (() => {
    const STEP = 10;
    const [minX, minY, maxX, maxY] = bboxOfRing(innerRing);
    const GRID = 60;
    const buckets = new Map();
    const key = (gx, gy) => gx * 100000 + gy;
    for (const b of blocks) {
      const [bx0, by0, bx1, by1] = bboxOfRing(b.ring);
      for (let gx = Math.floor(bx0 / GRID); gx <= Math.floor(bx1 / GRID); gx++) {
        for (let gy = Math.floor(by0 / GRID); gy <= Math.floor(by1 / GRID); gy++) {
          const k = key(gx, gy);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(b.ring);
        }
      }
    }
    let land = 0, covered = 0;
    const voids = [];
    // inRing(p, innerRing) by row: each row's crossings once, the same
    // arithmetic, so the same answer at every sample without walking the
    // outline's every edge per sample
    const rows = new Map();
    const inInner = (x, y) => {
      let xs = rows.get(y);
      if (!xs) {
        xs = [];
        for (let i = 0, j = innerRing.length - 1; i < innerRing.length; j = i++) {
          const [xi, yi] = innerRing[i], [xj, yj] = innerRing[j];
          if (yi > y !== yj > y) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
        }
        rows.set(y, xs);
      }
      let n = 0;
      for (const c of xs) if (x < c) n++;
      return (n & 1) === 1;
    };
    for (let x = minX; x <= maxX; x += STEP) {
      for (let y = minY; y <= maxY; y += STEP) {
        const p = [x, y];
        if (!inInner(x, y)) continue;
        land++;
        const near = buckets.get(key(Math.floor(x / GRID), Math.floor(y / GRID))) ?? [];
        if (near.some((r) => inRing(p, r))) { covered++; continue; }
        if (APRONS.some((r) => inRing(p, r))) { covered++; continue; }
        if (STREAMS_M.some((r) => inRing(p, r))) { covered++; continue; }
        voids.push(p);
      }
    }
    return { pct: land ? (100 * covered) / land : 100, landM2: land * STEP * STEP, voidM2: voids.length * STEP * STEP, voids };
  })();

  const vac = parcels.features.filter((f) => !f.properties.bldgarea).length;
  const byD = {};
  for (const f of parcels.features) byD[f.properties.district] = (byD[f.properties.district] ?? 0) + 1;

  return {
    parcels, buildings, stations, employment, context, manifest,
    // THE GREEN, IN METRES, for the demand surface. `context` carries these as
    // lon/lat polygons for the map to draw; build.mjs needs the centres and
    // sizes in the same projected metres the lot centroids are in, and
    // reprojecting a drawn polygon back is a second answer to a question the
    // generator already knows.
    parks: cfg.parks.map((pk) => ({ xy: [pk.cx, pk.cy], w: pk.w, h: pk.h, name: pk.name })),
    stats: {
      lots: parcels.features.length,
      blocks: blockNo - 1,
      unbuiltPct: Math.round((100 * vac) / Math.max(1, parcels.features.length)),
      buildings: buildings.features.length,
      byDistrict: byD,
      reject: REJECT,
      ...(HAND ? { handHeld } : {}),
      coverage,
    },
  };
}
