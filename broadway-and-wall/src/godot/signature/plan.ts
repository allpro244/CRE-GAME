// THE LANDMARK FORMS, PLANNED (no three.js). The parts a signature form is built from on a lot:
// blocks, lofted shafts, spires, pinnacles, masts, in the form's own frame (u along the lot's long
// way, v across, metres from the plan's centre) with W taking them to the lot's metres. Moved out
// of RealCity.signatureTower (src/map/real) so the Godot city (src/godot/landmarks.ts) can build
// the city's landmarks without the old map; RealCity calls this and draws what it returns, as it
// always did. The code below is RealCity's, line for line: `this.families[fam].floorH` reads the
// family's spec (FAMILY_SPECS and its VARIANTS), `this.seed` is a parameter, and the base it
// adds under a form that leaves the lot open is reported (sigBase) for the caller's feature log.
import { drawn } from "../facades";
import { STACK_MIN_SF, stackBands, miterIn, type StackTier } from "@/citygen/forms.mjs";
import { FAMILY_SPECS, VARIANTS } from "@/design/facades";
import { MORE_FORMS, SIGNATURE_BY_KEY, ellipse, rect, chamfered, star8, roundTri, turn, type SignatureKey } from "./signature";
import type { P2 } from "./signature-plans";

export function hash01(n: number, seed: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
export function keyOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function ringArea(r: P2[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
const PolyGrid = {
  inRing(r: P2[], x: number, y: number) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-15) + xi) inside = !inside;
    }
    return inside;
  },
};
// the trim's linear colour (RealCity TRIM_LIN: THREE.Color(0xd8d0be), sRGB to linear), so the
// landmark metals below come out the same vertex colours the old map wrote
const srgbLin = (c: number) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
const TRIM_LIN = [0xd8, 0xd0, 0xbe].map((v) => srgbLin(v / 255));
/** A landmark's metal, as trim vertex colours: brushed stainless steel for a spire, weathered copper for a pyramid roof. */
export const SIG_STEEL = [0.80, 0.82, 0.86].map((c, i) => c / TRIM_LIN[i]);
export const SIG_COPPER = [0.30, 0.52, 0.44].map((c, i) => c / TRIM_LIN[i]);
export const SIG_GOLD = [0.86, 0.66, 0.26].map((c, i) => c / TRIM_LIN[i]);
export const SIG_BRONZE = [0.36, 0.26, 0.16].map((c, i) => c / TRIM_LIN[i]);
export const SIG_WHITE = [0.92, 0.92, 0.9].map((c, i) => c / TRIM_LIN[i]);

/** A family's floor height (RealCity makeFamilies: the spec's, a variant's own where it sets one); null for no such family. */
export function floorHOf(fam: string): number | null {
  const [base, v] = fam.split("@")[0].split("#");
  const spec = FAMILY_SPECS.find((f) => f.key === base);
  if (!spec) return null;
  if (v === undefined) return spec.floorH;
  const variant = (VARIANTS[base] ?? [])[Number(v) - 1] as { floorH?: number } | undefined;
  if (!variant) return null;
  return variant.floorH ?? spec.floorH;
}

/** The most parts a form may have (the cathedral, the twin spires and the bundled tubes come to a few hundred). */
export const MAX_OPS = 4000;
const TOO_MANY = new Error("signature form: too many parts");

export type SigSec = { r: P2[]; z: number };
export type SigOp = { t: "vol"; r: P2[]; z0: number; z1: number; fam: string; crown: boolean; plant: boolean }
  | { t: "loft"; secs: SigSec[]; fam: string; cap: boolean; log: boolean; col?: number[]; soffit?: boolean }
  | { t: "inst"; kind: string; u: number; v: number; z: number; s: number; r: number; sz?: number; col?: number[] };
export interface SigPlan {
  dry: boolean;
  ops: SigOp[];
  /** the form's frame (u, v) to the lot's metres */
  W: (r: P2[]) => P2[];
  bear: number; fam: string; U: number[]; V: number[]; cx: number; cy: number;
  /** the lot as the plan read it (counter-clockwise) */
  ring0: P2[];
  /** a base was built under a form that left the lot open */
  sigBase: boolean;
}

/**
 * A LANDMARK, PLANNED. The form stands on the largest footprint-centred plan the lot holds,
 * squared to its longest side; every plan is checked to lie inside the footprint, and a form that
 * does not fit returns null (dry: check only, without the base). The whole height is the form's.
 */
export function signaturePlan(ring0: P2[], H: number, fam0: string, k: number, key: SignatureKey,
  o: { seed: number; variant?: string; dry?: boolean; stack?: StackTier[]; maxOps?: number }): SigPlan | null {
  const { seed, variant, dry = false, stack, maxOps = MAX_OPS } = o;
    const form = SIGNATURE_BY_KEY.get(key);
    if (!form || ring0.length < 3 || H < 20) return null;
    if (ringArea(ring0) < 0) ring0 = ring0.slice().reverse();
    // The AREA centroid for a non-convex site: a vertex average drifts toward
    // whichever side of an assembled site has the most corners.
    let cx = 0, cy = 0;
    {
      let a2 = 0;
      for (let i = 0; i < ring0.length; i++) {
        const [x0, y0] = ring0[i], [x1, y1] = ring0[(i + 1) % ring0.length];
        const c = x0 * y1 - x1 * y0;
        a2 += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
      }
      if (Math.abs(a2) > 1e-6) { cx /= 3 * a2; cy /= 3 * a2; } else { cx = 0; cy = 0; for (const [x, y] of ring0) { cx += x / ring0.length; cy += y / ring0.length; } }
    }
    if (!PolyGrid.inRing(ring0, cx, cy)) return null;
    // A NON-CONVEX SITE IS MEASURED ON ITS REAL EDGES (owner, Oct 2026: "choosing
    // a landmark tower doesn't work"). Reach used to be read off each edge's
    // infinite line, which is exact on a convex lot and wrong on an assembled
    // L or T: the line through an inside corner passes beside the centre, the
    // reach came out near nothing and every form was refused. Distances are to
    // the segments, and reach along an axis is a ray cast to the boundary.
    const segDist = (a: P2, b: P2) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const s = L2 > 0 ? Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / L2)) : 0;
      return Math.hypot(cx - (a[0] + s * dx), cy - (a[1] + s * dy));
    };
    const ray = (ux: number, uy: number) => {
      let best = Infinity;
      for (let i = 0; i < ring0.length; i++) {
        const a = ring0[i], b = ring0[(i + 1) % ring0.length];
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const qx = a[0] - cx, qy = a[1] - cy;
        const tt = (qx * ey - qy * ex) / den, s = (qx * uy - qy * ux) / den;
        if (tt > 1e-6 && s >= 0 && s <= 1) best = Math.min(best, tt);
      }
      return best;
    };
    const convex = (() => {
      let sgn = 0;
      for (let i = 0; i < ring0.length; i++) {
        const a = ring0[i], b = ring0[(i + 1) % ring0.length], c = ring0[(i + 2) % ring0.length];
        const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(z) < 1e-6) continue;
        if (sgn === 0) sgn = Math.sign(z); else if (Math.sign(z) !== sgn) return null;
      }
      return true;
    })();
    // A convex lot keeps the centre it always had, so every tower already in town is drawn as before.
    if (convex) { cx = 0; cy = 0; for (const [x, y] of ring0) { cx += x / ring0.length; cy += y / ring0.length; } }
    let li = 0, ll = -1;
    for (let i = 0; i < ring0.length; i++) { const a = ring0[i], b = ring0[(i + 1) % ring0.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > ll) { ll = L; li = i; } }
    let bear = Math.atan2(ring0[(li + 1) % ring0.length][1] - ring0[li][1], ring0[(li + 1) % ring0.length][0] - ring0[li][0]);
    let U = [Math.cos(bear), Math.sin(bear)], V = [-Math.sin(bear), Math.cos(bear)];
    // the footprint's reach from its centre along u and v, and the circle it holds
    let A = Infinity, B = Infinity, R = Infinity;
    for (let i = 0; i < ring0.length; i++) {
      const a = ring0[i], b = ring0[(i + 1) % ring0.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.5) continue;
      const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
      const d = (a[0] - cx) * n[0] + (a[1] - cy) * n[1];
      R = Math.min(R, d);
      const nu = Math.abs(n[0] * U[0] + n[1] * U[1]), nv = Math.abs(n[0] * V[0] + n[1] * V[1]);
      if (nu > 0.5) A = Math.min(A, d / nu);
      if (nv > 0.5) B = Math.min(B, d / nv);
    }
    if (!convex) {
      R = Infinity;
      for (let i = 0; i < ring0.length; i++) R = Math.min(R, segDist(ring0[i], ring0[(i + 1) % ring0.length]));
      A = Math.min(ray(U[0], U[1]), ray(-U[0], -U[1]));
      B = Math.min(ray(V[0], V[1]), ray(-V[0], -V[1]));
    }
    if (!isFinite(A)) A = R;
    if (!isFinite(B)) B = R;
    // u is the long way: a lot whose longest edge is a corner cut turns the frame
    if (A < B) { const s = A; A = B; B = s; bear += Math.PI / 2; U = [Math.cos(bear), Math.sin(bear)]; V = [-Math.sin(bear), Math.cos(bear)]; }
    if (!(R >= 4.5)) return null;
    if (form.long && A < form.long * B) return null;
    // an irregular lot does not hold its full reach at every corner: the
    // form is tried at its full size, then smaller, until it stands inside
    const A0 = A, B0 = B, R0 = R;
    for (const M of [0.95, 0.86, 0.77, 0.68]) {
      A = A0 * M; B = B0 * M; R = R0 * M;
      if (R < 3) return null;
      const W = (r: P2[]) => r.map(([u, v]) => [cx + U[0] * u + V[0] * v, cy + U[1] * u + V[1] * v] as P2);
      // the family: the building's own where the form wears it (or the player chose it), else the form's
      const selected = variant && drawn(variant) ? variant : fam0;
      const fam = variant || form.fams.includes(fam0) ? selected : form.fams[Math.floor(hash01(k ^ 0x51c, seed) * form.fams.length)];
      // Preserve the saved structural module when only the finish changes.
      // New desktop-only families use the same module as the delivered wall.
      const fh0 = variant ? (floorHOf(fam0) ?? (drawn(selected) ? 3.55 : null)) : floorHOf(fam);
      if (fh0 === null) return null;
      const fh = fh0;
      // A FORM MUST END. The stacked forms (jenga, pencil, the later ones) step up a floor or a
      // few at a time; with no floor height they never rise and never stop.
      if (!(fh >= 2)) return null;
      const zL = Math.max(6, Math.min(9, fh * 2));
      const h = (n: number) => hash01(k ^ n, seed);
      type Sec = { r: P2[]; z: number };
      type Op = { t: "vol"; r: P2[]; z0: number; z1: number; fam: string; crown: boolean; plant: boolean }
        | { t: "loft"; secs: Sec[]; fam: string; cap: boolean; log: boolean; col?: number[]; soffit?: boolean }
        | { t: "inst"; kind: string; u: number; v: number; z: number; s: number; r: number; sz?: number; col?: number[] };
      const ops: Op[] = [];
      let sigBase = false;
      // ...and none may run away: a form that wants more parts than any real tower has (MAX_OPS)
      // is a form that does not fit here, not a reason to grow the list until the array overflows
      // ("RangeError: Invalid array length", seen once on a metropolis lot seeded 1)
      const push0 = ops.push.bind(ops);
      ops.push = (...xs: Op[]) => { if (ops.length + xs.length > maxOps) throw TOO_MANY; return push0(...xs); };
      const vol = (r: P2[], z0: number, z1: number, crown = false, plant = false, f = fam) => { if (z1 - z0 > 0.3) ops.push({ t: "vol", r, z0, z1, fam: f, crown, plant }); };
      const loft = (secs: Sec[], cap = true, f = fam, col?: number[]) => ops.push({ t: "loft", secs, fam: f, cap, log: true, col });
      const inst = (kind: string, u: number, v: number, z: number, s: number, r = 0, sz?: number, col?: number[]) => ops.push({ t: "inst", kind, u, v, z, s, r, sz, col });
      /** a mast of len metres (the mast prop is 28 m at scale 1) */
      const mast = (z: number, len: number, s = 0.7, u = 0, v = 0) => inst("mast", u, v, z, s, 0, len / (28 * s));
      /** a tapering spire of n sides, in steel (or copper) */
      const spire = (z0: number, z1: number, r0: number, n = 8, col = SIG_STEEL) =>
        ops.push({ t: "loft", secs: [{ r: ellipse(n, r0, r0, Math.PI / n), z: z0 }, { r: ellipse(n, 0.04, 0.04, Math.PI / n), z: z1 }], fam, cap: false, log: true, col });
      const sq = Math.min(A, B);
      const turnDir = h(0x7f2) < 0.5 ? -1 : 1;

      try {
      switch (key) {
        case "cathedral": {
          // a full-lot base, a slimmer shaft with pinnacles at every corner, a
          // lantern, and a steep copper pyramid: the 1913 cathedral of commerce
          const a = Math.min(A, B * 1.5), b = B, s = Math.min(a, b) * 0.62;
          const z1 = H * 0.58, z2 = H * 0.84, z3 = H * 0.89;
          vol(rect(a, b), 0, z1, true);
          vol(rect(s, s), z1, z2, true);
          for (const [u, v] of rect(a * 0.96, b * 0.96)) inst("pinnacle", u, v, z1, 1.5);
          for (const [u, v] of rect(s * 0.94, s * 0.94)) inst("pinnacle", u, v, z2, 1.3);
          const lan = chamfered(s * 0.8, s * 0.8, s * 0.3);
          vol(lan, z2, z3, true);
          loft([{ r: lan, z: z3 }, { r: turn(lan, 0, 0.02), z: H }], false, fam, SIG_COPPER);
          mast(H, 6, 0.3);
          break;
        }
        case "sunburst": {
          // setbacks, then a crown of narrowing rings each set with pinnacles,
          // then a needle of stainless steel: the deco crown of 1930
          const a = Math.min(A, B * 1.4), b = B, s = Math.min(a, b) * 0.62;
          vol(rect(a, b), 0, H * 0.5, true);
          vol(chamfered(a * 0.8, b * 0.8, 2), H * 0.5, H * 0.64, true);
          vol(chamfered(s, s, s * 0.25), H * 0.64, H * 0.76, true);
          const n = 5, dz = (H * 0.1) / n;
          let prev = chamfered(s, s, s * 0.25);
          for (let j = 0; j < n; j++) {
            const r = s * (0.86 - 0.13 * j), z = H * 0.76 + j * dz;
            const ring = chamfered(r, r, r * 0.4);
            vol(ring, z, z + dz, true);
            if (j % 2 === 0) for (const [u, v] of prev) inst("pinnacle", u * 0.94, v * 0.94, z, 0.55);
            prev = ring;
          }
          spire(H * 0.86, H, s * 0.26, 8);
          break;
        }
        case "halo": {
          // Retired form. Preserve only the floor plates for old design measurements.
          const z1 = H * 0.9, r = R;
          vol(ellipse(36, r, r), 0, z1);
          vol(ellipse(36, r * 0.62, r * 0.62), z1, H, true, false, "silverglass");
          break;
        }
        case "prisms": {
          // a square cut corner to corner into four triangular shafts, each
          // stopping at its own height under a slope that rises to the centre
          const s = sq, c = rect(s, s);
          vol(rect(s, s), 0, zL);
          const fr = [1, 0.84, 0.68, 0.52];
          const off = Math.floor(h(0x9b1) * 4);
          for (let q = 0; q < 4; q++) {
            const hq = H * fr[(q + off) % 4], slope = Math.min(hq * 0.22, s * 0.9);
            const tri: P2[] = [[0, 0], c[q], c[(q + 1) % 4]];
            vol(tri, zL, hq - slope);
            loft([{ r: tri, z: hq - slope }, { r: [[0, 0], [0, 0], [0, 0]], z: hq }], false);
          }
          mast(H, Math.max(10, H * 0.08), 0.5, s * 0.08, s * 0.08);
          mast(H, Math.max(10, H * 0.08), 0.5, -s * 0.08, -s * 0.08);
          break;
        }
        case "crystal": {
          // a hexagon whose corners turn alternately as it rises, so every face
          // folds into two facets; it closes in a crystal leaning to one side
          const n = 6, m = 7, z1 = H * 0.84, base = ellipse(n, R, R);
          vol(base, 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) {
            const tt = i / m;
            secs.push({ z: zL + (z1 - zL) * tt, r: base.map((_, j) => { const a = (j / n) * Math.PI * 2 + (j % 2 ? 0.2 : -0.2) * tt, rr = R * (1 - 0.28 * tt); return [Math.cos(a) * rr, Math.sin(a) * rr] as P2; }) });
          }
          const ax: P2 = [R * 0.22 * turnDir, 0];
          secs.push({ z: H, r: base.map(() => ax) });
          loft(secs, false);
          break;
        }
        case "gate": {
          // two slabs, and across their tops a bridge of sky lobbies: the
          // tower as a gateway
          const a = A, b = B * 0.92, sw = a * 0.34, zt = H * 0.8;
          vol(rect(sw, b, -(a - sw)), 0, zt);
          vol(rect(sw, b, a - sw), 0, zt);
          vol(rect(a / 2, b, -a / 2), zt, H, true, true);
          vol(rect(a / 2, b, a / 2), zt, H, true, true);
          ops.push({ t: "loft", secs: [{ r: rect(a - 2 * sw, b, 0), z: zt }, { r: rect(a - 2 * sw, b, 0), z: zt + 0.01 }], fam, cap: false, log: false, soffit: true });
          break;
        }
        case "petronas": {
          // two star-plan towers, each stepping in four times to a pinnacle
          // and a mast, and a two-storey skybridge between them
          const rT = Math.min(B, A / 2) * 0.98, c = A - rT;
          const tiers: [number, number, number][] = [[0, 0.6, 1], [0.6, 0.7, 0.9], [0.7, 0.78, 0.8], [0.78, 0.84, 0.7], [0.84, 0.88, 0.58]];
          for (const sgn of [-1, 1]) {
            for (const [a0, a1, f] of tiers) vol(turn(star8(rT * f), Math.PI / 8, 1, sgn * c, 0), H * a0, H * a1, true);
            ops.push({ t: "loft", secs: [{ r: turn(ellipse(12, rT * 0.4, rT * 0.4), 0, 1, sgn * c, 0), z: H * 0.88 }, { r: turn(ellipse(12, rT * 0.08, rT * 0.08), 0, 1, sgn * c, 0), z: H * 0.95 }], fam, cap: false, log: true, col: SIG_STEEL });
            mast(H * 0.95, H * 0.05, 0.6, sgn * c, 0);
          }
          const zb = H * 0.42, gap = 2 * c - 2 * rT * 0.82;
          if (gap > 2) {
            const br = rect(gap / 2 + 0.5, 2.6);
            ops.push({ t: "loft", secs: [{ r: br, z: zb }, { r: br, z: zb + fh * 2 }], fam, cap: true, log: false, soffit: true });
          }
          break;
        }
        case "bullet": {
          // round, swelling to its widest a third of the way up, then closing
          // in an unbroken curve to a point: the diagrid bullet of 2004
          const prof = (tt: number) => tt < 0.36 ? 0.8 + 0.2 * Math.sin((tt / 0.36) * Math.PI / 2) : Math.sqrt(Math.max(0, 1 - ((tt - 0.36) / 0.64) ** 2));
          const c = (r: number) => ellipse(32, r, r);
          vol(c(R * 0.8), 0, zL);
          const secs: Sec[] = [{ r: c(R * 0.8), z: zL }];
          for (const tt of [0.14, 0.22, 0.3, 0.38, 0.48, 0.58, 0.67, 0.75, 0.82, 0.88, 0.93, 0.97, 1]) if (tt * H > zL + 1) secs.push({ r: c(R * Math.max(0.03, prof(tt))), z: tt * H });
          loft(secs, false);
          break;
        }
        case "torso": {
          // blocks of six floors, each turned on the one below, a quarter-turn
          // top to bottom, with a dark recessed floor between them
          const a = R * 0.6;
          const plan: P2[] = [[-a, -a], [a, -a], [a * 1.3, 0], [a, a], [-a, a]];
          const n = Math.max(6, Math.min(10, Math.round(H / (6 * fh)))), segH = H / n;
          for (let i = 0; i < n; i++) {
            const ang = (turnDir * (Math.PI / 2) * i) / (n - 1);
            const z0 = i * segH, z1 = (i + 1) * segH - (i < n - 1 ? fh * 0.8 : 0);
            vol(turn(plan, ang), z0, z1, true, i === n - 1);
            if (i < n - 1) vol(turn(plan, ang, 0.78), z1, (i + 1) * segH, false, false, "blackglass");
          }
          break;
        }
        case "shard": {
          // eight glass facets, each leaning in at its own rate, so the top
          // splinters open; blades of glass stand on the broken top
          const a = Math.min(A, B * 1.3), b = B;
          const base: P2[] = [[-a, -b], [0, -b], [a, -b], [a, 0], [a, b], [0, b], [-a, b], [-a, 0]];
          const e = base.map((_, j) => 0.06 + 0.2 * h(0x5a0 + j));
          const zT = H * 0.95;
          vol(base, 0, zL);
          const secs: Sec[] = [];
          for (const tt of [0, 0.25, 0.5, 0.7, 0.85, 1]) {
            const z = zL + (zT - zL) * tt;
            secs.push({ z, r: base.map(([u, v], j) => { const f = 1 - (1 - e[j]) * Math.pow(tt, 0.9 + 0.25 * h(0x5b0 + j)); return [u * f, v * f] as P2; }) });
          }
          loft(secs, true);
          const top = secs[secs.length - 1].r;
          top.forEach(([u, v], j) => { if (j % 2 === 0 || h(0x5c0 + j) < 0.5) inst("fin", u * 0.9, v * 0.9, zT, 1.4, Math.atan2(v, u) + Math.PI / 2, (H - zT) / 1.4 + 4 + 10 * h(0x5d0 + j)); });
          break;
        }
        case "helix": {
          // a rounded triangle turned a third of a turn on its way up and
          // tapering as it goes; a glass lantern on top
          const P = roundTri(36, R), m = 14, total = turnDir * (1.6 + 0.5 * h(0x7f1));
          vol(P, 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) { const tt = i / m; secs.push({ z: zL + (H - zL) * tt, r: turn(P, total * tt, 1 - 0.36 * tt) }); }
          loft(secs, true);
          vol(turn(P, total, 0.4), H, H + fh * 1.5, true, false, "silverglass");
          break;
        }
        case "walkie": {
          // the long faces lean OUT as it rises — more floor up where the rent
          // is — and the roof is a glass sky garden
          const a = A * 0.92, b0 = B * 0.6, b1 = B, m = 10;
          vol(rect(a, b0), 0, zL);
          const secs: Sec[] = [];
          for (let i = 0; i <= m; i++) { const tt = i / m; secs.push({ z: zL + (H - zL) * tt, r: rect(a, b0 + (b1 - b0) * Math.pow(tt, 1.6)) }); }
          loft(secs, true);
          vol(rect(a * 0.9, b1 * 0.82), H, H + fh * 2, true, false, "silverglass");
          break;
        }
        case "jenga": {
          // a plain shaft for a third of its height, then boxes of four floors
          // each pushed off the one below, cantilevered over the street
          const a = A * 0.82, b = B * 0.82, zS = H * 0.3, bh = fh * 4;
          vol(rect(a, b), 0, zS, true);
          let z = zS, i = 0;
          while (z < H - 0.5) {
            const z1 = H - z < bh * 1.5 ? H : z + bh;
            const sc = 0.9 + 0.1 * h(0x3e0 + i);
            vol(rect(a * sc, b * sc, (h(0x3a0 + i) - 0.5) * 0.3 * A, (h(0x3c0 + i) - 0.5) * 0.3 * B), z, z1, true, z1 >= H);
            z = z1; i++;
          }
          break;
        }
        case "pencil": {
          // as slender as the lot and the engineers allow, with an open plant
          // floor every dozen storeys for the wind to pass through
          const s = Math.min(sq, Math.max(H / 24, 9)), segH = 12 * fh;
          let z = 0;
          while (z < H - 0.5) {
            const z1 = H - z < segH * 1.4 ? H : z + segH;
            vol(rect(s, s), z, z1, true, z1 >= H);
            if (z1 >= H) break;
            vol(rect(s * 0.9, s * 0.9), z1, z1 + fh, false, false, "blackglass");
            z = z1 + fh;
          }
          break;
        }
        default: {
          // a later form (signature-more-*.ts), described in the same kit
          MORE_FORMS.get(key)?.build({
            A, B, R, sq, H, zL, fh, turnDir, fam, h, vol,
            loft: (secs, cap = true, f = fam, col) => loft(secs, cap, f, col),
            bridge: (r, z0, z1) => ops.push({ t: "loft", secs: [{ r, z: z0 }, { r, z: z1 }], fam, cap: true, log: false, soffit: true }),
            inst: (kind, u, v, z, s, r = 0, sz, col) => inst(kind, u, v, z, s, r, sz, col),
            mast,
            spire: (z0, z1, r0, n = 8, col = SIG_STEEL, u = 0, v = 0) =>
              ops.push({ t: "loft", secs: [{ r: turn(ellipse(n, r0, r0, Math.PI / n), 0, 1, u, v), z: z0 }, { r: turn(ellipse(n, 0.04, 0.04, Math.PI / n), 0, 1, u, v), z: z1 }], fam, cap: false, log: true, col }),
            STEEL: SIG_STEEL, COPPER: SIG_COPPER, GOLD: SIG_GOLD, BRONZE: SIG_BRONZE, WHITE: SIG_WHITE,
          });
        }
      }
      } catch (e) {
        if (e === TOO_MANY) return null;
        throw e;
      }
      if (!ops.length) return null;
      // nothing may stand outside its own footprint
      const lot = ring0.map(([x, y]) => [cx + (x - cx) * 1.03, cy + (y - cy) * 1.03] as P2);
      const inside = (r: P2[]) => W(r).every(([x, y]) => PolyGrid.inRing(lot, x, y));
      const outside = (list: Op[]) => list.some((o) => o.t === "vol" ? !inside(o.r) : o.t === "loft" && o.log && !o.secs.every((s) => inside(s.r)));
      // A LANDMARK TAKES THE SHAPE OF ITS LOT (owner, 2026-12-08: "a lot of
      // the signature buildings look weird on a lot of parcels, they get
      // skinny and odd looking"; then "the base takes up a lot more than the
      // building"). Most forms are drawn on a square of the lot's narrow
      // reach or the circle it holds, so on a long or odd lot the tower was a
      // thin square in the middle of a podium. The plan is now warped out
      // from the centre toward the lot's own edge in every direction: along
      // each bearing the plan's widest reach goes to the lot's, so the ground
      // floor follows the deed's real outline and every tier above keeps its
      // proportion to the one below. A round
      // plan takes less of the warp so a drum still reads as a drum. Where
      // the warp will not stand inside the lot, the plan is stretched along
      // the lot's two axes instead.
      let mu = 0, mv = 0;
      const extent = () => {
        mu = 0; mv = 0;
        for (const o of ops) {
          const rs = o.t === "vol" ? [o.r] : o.t === "loft" && o.log ? o.secs.map((x) => x.r) : [];
          for (const r of rs) for (const [u, v] of r) { mu = Math.max(mu, Math.abs(u)); mv = Math.max(mv, Math.abs(v)); }
        }
      };
      extent();
      const local = ring0.map(([x, y]) => [(x - cx) * U[0] + (y - cy) * U[1], (x - cx) * V[0] + (y - cy) * V[1]] as P2);
      /** distance from the centre along (dx, dy) to ring r's edge: the nearest crossing, or the farthest */
      const hit = (r: P2[], dx: number, dy: number, far: boolean) => {
        let best = far ? -Infinity : Infinity;
        for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length];
          const ex = b[0] - a[0], ey = b[1] - a[1];
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const tt = (a[0] * ey - a[1] * ex) / den, s = (a[0] * dy - a[1] * dx) / den;
          if (tt > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9) best = far ? Math.max(best, tt) : Math.min(best, tt);
        }
        return best;
      };
      const grounds: P2[][] = [];
      for (const o of ops) {
        if (o.t === "vol" && o.z0 < 0.5) grounds.push(o.r);
        else if (o.t === "loft" && o.log && o.secs[0].z < 0.5) grounds.push(o.secs[0].r);
      }
      // the reach is read off the hull of the whole plan at every height, so
      // a cluster (twin towers, a ring of drums, a crescent) spreads out over
      // the lot as one group, and a plan that swells above its foot (a
      // bullet, a twist) swells only to the lot line
      const hull = (() => {
        const pts = ops.flatMap((o) => o.t === "vol" ? o.r : o.t === "loft" && o.log ? o.secs.flatMap((x) => x.r) : []).slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        if (pts.length < 3) return [] as P2[];
        const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        const lo: P2[] = [], up: P2[] = [];
        for (const q of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
        for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
        return lo.slice(0, -1).concat(up.slice(0, -1));
      })();
      let warped = false;
      if (mu > 0.5 && mv > 0.5 && hull.length >= 3 && PolyGrid.inRing(hull, 0, 0)) {
        const nv = Math.max(...grounds.map((g) => g.length));
        const round = nv >= 14;
        // THE WARP IS LINEAR IN EACH SECTOR, so every wall stays straight and
        // nothing hung on a wall (a balcony, a planter, a pinnacle) ends up
        // inside it. The sectors are bounded by rays from the centre through
        // the lot's corners, the feet of its edges, the plan's own corners,
        // and fill-ins so none is wider than 45 degrees; along each ray the
        // plan's reach goes to the lot's, and between two rays the map is
        // the one linear map that does both. Every edge is cut where it
        // crosses a ray, so it can bend there with the lot.
        const TAU = Math.PI * 2;
        const angs: number[] = [];
        const ang = (u: number, v: number) => { const t = Math.atan2(v, u); return t < 0 ? t + TAU : t; };
        for (let i = 0; i < local.length; i++) {
          const a = local[i], b = local[(i + 1) % local.length];
          angs.push(ang(a[0], a[1]));
          const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
          if (L2 > 1) { const t = -(a[0] * ex + a[1] * ey) / L2; if (t > 0.05 && t < 0.95) angs.push(ang(a[0] + t * ex, a[1] + t * ey)); }
        }
        for (let i = 0; i < hull.length; i++) {
          const p0 = hull[(i + hull.length - 1) % hull.length], p1 = hull[i], p2 = hull[(i + 1) % hull.length];
          const t1 = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), t2 = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
          let dt = Math.abs(t2 - t1); if (dt > Math.PI) dt = TAU - dt;
          if (dt > 0.2) angs.push(ang(p1[0], p1[1]));
        }
        angs.sort((x, y) => x - y);
        const rays: number[] = [];
        for (const t of angs) if (!rays.length || t - rays[rays.length - 1] > 0.035) rays.push(t);
        if (rays.length && rays[0] + TAU - rays[rays.length - 1] < 0.035) rays.pop();
        if (!rays.length) rays.push(0);
        for (let i = 0; i < rays.length; i++) {
          const t0 = rays[i], t1 = i + 1 < rays.length ? rays[i + 1] : rays[0] + TAU;
          const n = Math.ceil((t1 - t0) / (Math.PI / 4));
          for (let j = 1; j < n; j++) rays.push((t0 + ((t1 - t0) * j) / n) % TAU);
        }
        rays.sort((x, y) => x - y);
        const dirs = rays.map((t) => [Math.cos(t), Math.sin(t)] as P2);
        const ratio = dirs.map(([dx, dy]) => {
          const fr = hit(hull, dx, dy, true), lr = hit(local, dx, dy, false);
          return fr > 0.5 && isFinite(lr) ? Math.max(0.6, Math.min(2.5, (0.97 * lr) / fr)) : 1;
        });
        const sector = (u: number, v: number) => {
          const t = ang(u, v);
          let i = rays.length - 1;
          for (let j = 0; j < rays.length; j++) if (rays[j] <= t) i = j;
          return i;
        };
        /** the cuts: where the rays cross an edge */
        const cuts = (a: P2, b: P2) => {
          const out: number[] = [];
          const ex = b[0] - a[0], ey = b[1] - a[1];
          if (Math.hypot(ex, ey) < 1.5) return out;
          for (const [wx, wy] of dirs) {
            const den = wx * ey - wy * ex;
            if (Math.abs(den) < 1e-9) continue;
            const tt = (a[0] * ey - a[1] * ex) / den, s = (a[0] * wy - a[1] * wx) / den;
            if (tt > 0 && s > 0.03 && s < 0.97) out.push(s);
          }
          return out.sort((x, y) => x - y);
        };
        const lerp = (a: P2, b: P2, s: number): P2 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
        const dense = (r: P2[]) => {
          const out: P2[] = [];
          for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; out.push(a); for (const s of cuts(a, b)) out.push(lerp(a, b, s)); }
          return out;
        };
        /** a loft's sections cut at the same places, read off its foot, so every ring keeps one count */
        const denseSecs = (secs: Sec[]) => {
          const f = secs[0].r, per = f.map((a, i) => cuts(a, f[(i + 1) % f.length]));
          return secs.map((x) => {
            const out: P2[] = [];
            for (let i = 0; i < x.r.length; i++) { const a = x.r[i], b = x.r[(i + 1) % x.r.length]; out.push(a); for (const s of per[i] ?? []) out.push(lerp(a, b, s)); }
            return { r: out, z: x.z };
          });
        };
        /** p in its sector as a*d0 + b*d1, each ray scaled by its ratio (blended by al) */
        const map = (u: number, v: number, al: number): P2 => {
          if (Math.hypot(u, v) < 1e-6) return [u, v];
          const i = sector(u, v), j = (i + 1) % rays.length;
          const d0 = dirs[i], d1 = dirs[j];
          const det = d0[0] * d1[1] - d0[1] * d1[0];
          if (Math.abs(det) < 1e-9) { const g = 1 + (ratio[i] - 1) * al; return [u * g, v * g]; }
          const a = (u * d1[1] - v * d1[0]) / det, b = (d0[0] * v - d0[1] * u) / det;
          const g0 = 1 + (ratio[i] - 1) * al, g1 = 1 + (ratio[j] - 1) * al;
          return [a * g0 * d0[0] + b * g1 * d1[0], a * g0 * d0[1] + b * g1 * d1[1]];
        };
        const base: Op[] = ops.map((o) => o.t === "vol" ? { ...o, r: dense(o.r) } : o.t === "loft" ? { ...o, secs: denseSecs(o.secs) } : o);
        for (const al of round ? [0.85, 0.7, 0.55, 0.4, 0.25] : [1, 0.85, 0.7, 0.55, 0.4, 0.25]) {
          const wp = (r: P2[]) => r.map(([u, v]) => map(u, v, al));
          const wide: Op[] = base.map((o) => {
            if (o.t === "vol") return { ...o, r: wp(o.r) };
            if (o.t === "loft") return { ...o, secs: o.secs.map((x) => ({ r: wp(x.r), z: x.z })) };
            const [u, v] = map(o.u, o.v, al);
            return { ...o, u, v };
          });
          if (!outside(wide)) { ops.length = 0; ops.push(...wide); warped = true; break; }
        }
      }
      if (!warped && mu > 0.5 && mv > 0.5) {
        const su0 = Math.max(1, Math.min(2, (A * 0.97) / mu)), sv0 = Math.max(1, Math.min(2, (B * 0.97) / mv));
        // the most stretch that stands inside: a square form's corners leave a
        // cut-cornered lot before its sides reach the lot's reach
        for (const f of [1, 0.75, 0.5, 0.25]) {
          const su = 1 + (su0 - 1) * f, sv = 1 + (sv0 - 1) * f;
          if (su < 1.02 && sv < 1.02) break;
          const st = (r: P2[]) => r.map(([u, v]) => [u * su, v * sv] as P2);
          const wide: Op[] = ops.map((o) => o.t === "vol" ? { ...o, r: st(o.r) }
            : o.t === "loft" ? { ...o, secs: o.secs.map((x) => ({ r: st(x.r), z: x.z })) }
            : { ...o, u: o.u * su, v: o.v * sv });
          if (!outside(wide)) { ops.length = 0; ops.push(...wide); break; }
        }
      }
      extent();
      // NO PENCILS: a landmark more than nine times as tall as it is wide is
      // the super-slender class (CTBUH: 1:10 and over), an engineering
      // exception and not a shape a lot this size takes. Refused, so the
      // desk greys it and the city picks another form.
      if (H / (2 * Math.min(mu, mv)) > 9) return null;
      // THE PLAYER'S OWN STEPS ON A LANDMARK (BuildingDesign.stack; owner,
      // 2026-12-08: "make sure this works with the applicable signature
      // buildings"). Every volume is cut where a step falls and each piece
      // moved in by the setback of its band; a taper gets two sections at
      // each step line, so the step is a ledge in its skin; a pinnacle or a
      // mast comes in with its floor. A step that would leave a usable floor
      // smaller than a core (STACK_MIN_SF) is refused, and so is the form
      // with it: the desk greys the landmark for these steps.
      if (stack && stack.length > 1) {
        const bands = stackBands(H, stack);
        const bandAt = (z: number) => bands.find((b) => z < b.z1 - 1e-6) ?? bands[bands.length - 1];
        const sfm = (r: P2[]) => Math.abs(ringArea(r)) / 0.092903;
        // a plate keeps its point count; a small or decorative ring shrinks toward its centre instead
        const shrink = (r: P2[], d: number) => {
          let qx = 0, qy = 0;
          for (const [x, y] of r) { qx += x / r.length; qy += y / r.length; }
          return r.map(([x, y]) => { const l = Math.hypot(x - qx, y - qy); const kk = l > 1e-6 ? Math.max(0.1, 1 - d / l) : 1; return [qx + (x - qx) * kk, qy + (y - qy) * kk] as P2; });
        };
        const pull = (r: P2[], d: number, plate: boolean): P2[] | null => {
          if (d <= 0.01) return r;
          if (!plate) return shrink(r, d);
          const q = miterIn(r, d);
          const big = sfm(r) >= STACK_MIN_SF;
          if (q && (!big || sfm(q) >= STACK_MIN_SF)) return q;
          return big ? null : shrink(r, d);
        };
        const lerpR = (a: P2[], b: P2[], f: number) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * f, p[1] + (b[i][1] - p[1]) * f] as P2);
        const out: Op[] = [];
        let ok = true;
        for (const o of ops) {
          if (!ok) break;
          if (o.t === "vol") {
            for (const b of bands) {
              const z0 = Math.max(o.z0, b.z0), z1 = Math.min(o.z1, b.z1);
              if (z1 - z0 < 0.05) continue;
              const r = pull(o.r, b.d, true);
              if (!r) { ok = false; break; }
              const last = z1 >= o.z1 - 1e-6;
              out.push({ ...o, r, z0: o.z0 >= z0 - 1e-6 ? o.z0 : z0, z1, crown: o.crown && last, plant: o.plant && last });
            }
          } else if (o.t === "loft") {
            const plate = o.log && !o.col;
            const secs: Sec[] = [];
            const n = o.secs.length;
            for (let i = 0; i < n; i++) {
              const A = o.secs[i];
              const bA = bandAt(i === n - 1 ? A.z - 1e-3 : A.z + 1e-3);
              const rA = pull(A.r, bA.d, plate);
              if (!rA) { ok = false; break; }
              secs.push({ r: rA, z: A.z });
              if (i === n - 1) break;
              const B = o.secs[i + 1];
              for (const b of bands) {
                if (b.z1 <= A.z + 1e-3 || b.z1 >= B.z - 1e-3) continue;
                // the step line inside this span: the lower band's ring, then the upper's
                const mid = lerpR(A.r, B.r, (b.z1 - A.z) / (B.z - A.z));
                const up = bandAt(b.z1 + 1e-3);
                const lo = pull(mid, b.d, plate), hi = pull(mid, up.d, plate);
                if (!lo || !hi) { ok = false; break; }
                secs.push({ r: lo, z: b.z1 }, { r: hi, z: b.z1 });
              }
              if (!ok) break;
            }
            if (ok) out.push({ ...o, secs });
          } else {
            const d = bandAt(o.z).d, l = Math.hypot(o.u, o.v), kk = l > 1e-6 ? Math.max(0.1, 1 - d / l) : 1;
            out.push({ ...o, u: o.u * kk, v: o.v * kk });
          }
        }
        if (!ok) return null;
        ops.length = 0; ops.push(...out);
      }
      if (outside(ops)) continue;
      if (dry) return { dry: true, ops, W, bear, fam, U, V, cx, cy, ring0, sigBase: false };
      // A LANDMARK STANDS ON ITS LOT, NOT IN THE MIDDLE OF IT (owner,
      // 2026-12-04: "almost all signature towers take up a tiny portion of the
      // land"). A round, star or Y plan is cut to the circle the lot holds, so
      // on a long lot it covered a third of the ground and the rest was bare
      // paving. The deed's floor area is the engine's, and its ground floor
      // covers what the engine says it covers (the footprint handed in here):
      // the real towers of these shapes stand on a base built out to the
      // street wall. Where the form's own foot leaves more than a fifth of the
      // footprint open, the footprint is built as a base of a few storeys and
      // the form rises out of it.
      {
        let foot = 0;
        for (const o of ops) {
          if (o.t === "vol" && o.z0 < 0.5) foot += Math.abs(ringArea(o.r));
          else if (o.t === "loft" && o.log && o.secs[0].z < 0.5) foot += Math.abs(ringArea(o.secs[0].r));
        }
        if (foot < 0.8 * Math.abs(ringArea(ring0))) {
          const zPod = Math.min(H * 0.15, Math.max(zL, fh * 3));
          ops.unshift({ t: "vol", r: local, z0: 0, z1: zPod, fam, crown: true, plant: false });
          sigBase = true;
        }
      }
      return { dry: false, ops, W, bear, fam, U, V, cx, cy, ring0, sigBase };
    }
    return null;
}
