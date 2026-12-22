// LATER LANDMARK FORMS, A: the pre-1990 skyline. More shapes a city's
// skyline is read from, from the Gothic crown to Glass Gothic, each described in the FormKit RealCity.signatureTower hands it
// (u along the lot's long side, v across, metres, z up from the street).
// A row without a build is a retired form (signature.ts RETIRED_FORMS).

import type { MoreForm, FormKit } from "./signature";
import { ellipse, rect, chamfered, turn, type P2 } from "./signature-plans";

// ---- plan helpers of this file ----

/** Scale a plan about its own centroid (not the lot's centre). */
function shrink(r: P2[], f: number): P2[] {
  let cu = 0, cv = 0;
  for (const [u, v] of r) { cu += u / r.length; cv += v / r.length; }
  return r.map(([u, v]) => [cu + (u - cu) * f, cv + (v - cv) * f] as P2);
}

/** A rectangle with its four corners notched square by c: the re-entrant corners of a deco shaft. 12 points. */
function notched(a: number, b: number, c: number): P2[] {
  c = Math.min(c, a * 0.4, b * 0.4);
  return [[-a + c, -b], [a - c, -b], [a - c, -b + c], [a, -b + c], [a, b - c], [a - c, b - c],
    [a - c, b], [-a + c, b], [-a + c, b - c], [-a, b - c], [-a, -b + c], [-a + c, -b + c]];
}

/** A square of half-side s whose faces are folded into k pointed glass bays each, d deep. */
function pleated(s: number, d: number, k: number): P2[] {
  const out: P2[] = [];
  const i0 = s - d;
  // four sides, counter-clockwise from the -v face; on each, a base point then a tip
  const sides: [P2, P2, P2][] = [[[-i0, -i0], [1, 0], [0, -1]], [[i0, -i0], [0, 1], [1, 0]], [[i0, i0], [-1, 0], [0, 1]], [[-i0, i0], [0, -1], [-1, 0]]];
  for (const [o, t, n] of sides) {
    for (let j = 0; j < k; j++) {
      const f0 = (j / k) * 2 * i0, f1 = ((j + 0.5) / k) * 2 * i0;
      out.push([o[0] + t[0] * f0, o[1] + t[1] * f0]);
      out.push([o[0] + t[0] * f1 + n[0] * d, o[1] + t[1] * f1 + n[1] * d]);
    }
  }
  return out;
}

/** A pyramid (or cone) on plan r from z0 to a point at z1, in the form's cladding or in metal. */
function pyramid(k: FormKit, r: P2[], z0: number, z1: number, col?: number[], fam?: string) {
  k.loft([{ r, z: z0 }, { r: shrink(r, 0.02), z: z1 }], false, fam ?? k.fam, col);
}

/** A colonnade: n piers per side round a square of half-side s (or a circle of radius s), from z0 to z1. */
function colonnade(k: FormKit, s: number, z0: number, z1: number, round = false, du = 0, dv = 0) {
  const sp = 2.8;
  if (round) {
    const n = Math.max(8, Math.round((2 * Math.PI * s) / sp));
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; k.inst("crownpier", du + Math.cos(a) * s, dv + Math.sin(a) * s, z0, 1, a + Math.PI / 2, z1 - z0); }
    return;
  }
  const n = Math.max(2, Math.round((2 * s) / sp));
  const c = rect(s, s, du, dv);
  for (let q = 0; q < 4; q++) {
    const a = c[q], b = c[(q + 1) % 4], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let j = 0; j < n; j++) k.inst("crownpier", a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n, z0, 1, ang, z1 - z0);
  }
}

export const MORE_FORMS_A: MoreForm[] = [
  { form: { key: "flatiron", name: "Flatiron wedge", blurb: "A limestone wedge to a rounded prow where two avenues meet, a deep cornice", from: 1902, until: 1930, minFloors: 18, fams: ["terracotta", "stone", "buff"] } },
  {
    // THE GOTHIC CROWN. A plain shaft, and on it an octagonal lantern held by
    // flying buttresses sprung from piers at the corners, every pier a
    // pinnacle: the 1925 Tribune Tower, Rouen's butter tower on Michigan Avenue.
    form: { key: "buttress", name: "Gothic crown", blurb: "An octagonal lantern held up by flying buttresses and a ring of pinnacles", from: 1922, until: 1935, minFloors: 30, fams: ["stone", "terracotta", "gothic"] },
    build(k) {
      const { H } = k;
      const a = Math.min(k.A, k.B * 1.3), b = k.B, s = Math.min(k.sq * 0.8, Math.max(10, H / 8.5));
      const zb = H * 0.16, zc = H * 0.72;
      k.vol(rect(a, b), 0, zb, true);
      k.vol(rect(s, s), zb, zc, true);
      // corner piers rising past the shaft, each ending in a pinnacle
      const p = s * 0.12, zp = zc + H * 0.11;
      for (const [u, v] of rect(s - p, s - p)) { k.vol(rect(p, p, u, v), zc, zp, true); k.inst("pinnacle", u, v, zp, Math.max(0.8, p / 1.4)); }
      // the octagon, twice, and a little stone spirelet
      const r = s * 0.62, oct = chamfered(r, r, r * 0.42), z1 = zc + H * 0.15, z2 = z1 + H * 0.06;
      k.vol(oct, zc, z1, true);
      for (const [u, v] of oct) k.inst("pinnacle", u * 0.95, v * 0.95, z1, 0.8);
      k.vol(turn(oct, 0, 0.72), z1, z2, true);
      k.vol(turn(oct, 0, 0.42), z2, H * 0.96, true);
      pyramid(k, turn(oct, 0, 0.42), H * 0.96, H);
      // the flying buttresses: one from each pier, one from each face, to the octagon
      const w = Math.max(0.7, s * 0.05), m = r - (r * 0.42) / 2;
      for (const [su, sv] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        k.loft([{ r: rect(w, w, su * (s - p * 1.6), sv * (s - p * 1.6)), z: zc + H * 0.07 }, { r: rect(w, w, su * (m + w), sv * (m + w)), z: zc + H * 0.12 }], true);
      }
      for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        k.loft([{ r: rect(w, w * 1.6, nu * s * 0.94, nv * s * 0.94), z: zc + 0.6 }, { r: rect(w, w * 1.6, nu * (r + w), nv * (r + w)), z: zc + H * 0.08 }], true);
      }
    },
  },
  {
    // THE ZIGGURAT. The 1916 zoning envelope taken literally: setback after
    // setback, each a few floors, until the tower is a stepped mountain with a
    // small temple on the summit — Bank of Manhattan's neighbours, 1 Wall's.
    form: { key: "ziggurat", name: "Ziggurat", blurb: "A stepped mountain of deco setbacks with a little temple on the summit", from: 1924, until: 1940, minFloors: 25, fams: ["deco", "decobrick", "stone"] },
    build(k) {
      const { H } = k;
      const a = Math.min(k.A, k.B * 1.5), b = k.B;
      const n = 7 + Math.floor(k.h(0xa11) * 3), z0 = H * 0.3, zT = H * 0.84;
      k.vol(rect(a, b), 0, z0, true);
      let fa = 1, fb = 1;
      for (let i = 1; i <= n; i++) {
        fa = 1 - (0.72 * i) / n; fb = 1 - (0.6 * i) / n;
        k.vol(rect(a * fa, b * fb), z0 + ((zT - z0) * (i - 1)) / n, z0 + ((zT - z0) * i) / n, true);
      }
      // the temple: a cella behind a colonnade, an entablature, a gilt roof
      const st = Math.min(a * fa, b * fb) * 0.8, zE = H * 0.93;
      k.vol(rect(st * 0.66, st * 0.66), zT, zE, false);
      colonnade(k, st * 0.94, zT, zE);
      k.vol(rect(st, st), zE, zE + 1.4, true);
      k.loft([{ r: rect(st, st), z: zE + 1.4 }, { r: rect(st * 0.12, st * 0.12), z: H }], false, k.fam, k.GOLD);
    },
  },
  {
    // THE MOORING MAST. A full-lot base, a setback, a notched shaft rising in
    // shallow steps, and on top a drum of glass and aluminium meant for
    // dirigibles, an antenna above it: the 1931 Empire State Building.
    form: { key: "mooring", name: "Mooring mast", blurb: "A notched limestone shaft stepping in to a glass mast drum and an antenna", from: 1930, until: 1940, minFloors: 60, fams: ["deco", "stone", "decobrick"] },
    build(k) {
      const { H } = k;
      const a0 = Math.min(k.A, k.B * 1.6), b0 = k.B;
      const sa = Math.min(a0 * 0.66, Math.max(12, H / 9)), sb = Math.min(b0 * 0.7, sa * 0.78), c = Math.min(sa, sb) * 0.16;
      k.vol(rect(a0, b0), 0, H * 0.055, true);
      k.vol(notched(Math.min(a0 * 0.86, sa * 1.35), Math.min(b0 * 0.84, sb * 1.35), c * 1.4), H * 0.055, H * 0.18, true);
      k.vol(notched(sa, sb, c), H * 0.18, H * 0.68, true);
      k.vol(notched(sa * 0.84, sb * 0.84, c * 0.8), H * 0.68, H * 0.76, true);
      k.vol(notched(sa * 0.66, sb * 0.66, c * 0.6), H * 0.76, H * 0.81, true);
      const rm = Math.min(sa, sb) * 0.38;
      k.vol(chamfered(rm * 1.25, rm * 1.25, rm * 0.5), H * 0.81, H * 0.84, true);
      // the mast drum: glass and metal, buttressed by four fins, a domed cap
      const d = chamfered(rm, rm, rm * 0.42);
      k.loft([{ r: d, z: H * 0.84 }, { r: turn(d, 0, 0.86), z: H * 0.95 }], false, "silverglass");
      for (let i = 0; i < 4; i++) {
        const t = Math.PI / 4 + (i * Math.PI) / 2, rr = rm * 0.9;
        k.inst("fin", Math.cos(t) * rr, Math.sin(t) * rr, H * 0.84, 1.3, t + Math.PI / 2, (H * 0.115) / 1.3);
      }
      k.loft([{ r: turn(d, 0, 0.86), z: H * 0.95 }, { r: turn(d, 0, 0.7), z: H * 0.98 }, { r: turn(d, 0, 0.3), z: H }], false, k.fam, k.STEEL);
      k.mast(H, Math.max(16, H * 0.14), 0.55);
    },
  },
  { form: { key: "slabsetback", name: "Setback slab", blurb: "A thin limestone blade, sheer on its long faces, its narrow ends stepping back", from: 1932, until: 1950, minFloors: 40, fams: ["deco", "stone", "decobrick"] } },
  {
    // THE CHÂTEAU. A stone tower under a steep copper hipped roof, round
    // turrets with conical caps at its corners, a flèche on the ridge: the
    // railway hotel and the insurance tower of the Château style, 1910s.
    form: { key: "chateautower", name: "Château tower", blurb: "A stone tower under a steep copper roof, conical turrets at its corners", from: 1910, until: 1940, minFloors: 20, fams: ["stone", "romanesque", "brick"] },
    build(k) {
      const { H } = k;
      const a = Math.min(k.A * 0.97, k.B * 1.35, Math.max(H * 0.3, 14)), b = Math.min(k.B * 0.97, a);
      const rh = Math.min(H * 0.28, b * 2.2), zE = H - rh;
      k.vol(rect(a, b), 0, zE, true);
      // the hipped roof, ridge along the long way
      const ra = Math.max(0.6, a - b * 0.92);
      k.loft([{ r: rect(a, b), z: zE }, { r: rect(ra, 0.25), z: H }], true, k.fam, k.COPPER);
      // four corner turrets rising through the eaves, their cones well above
      const rt = Math.min(b * 0.24, Math.max(3, H / 26));
      const zt = zE + rh * 0.3;
      for (const [u, v] of rect(a - rt * 0.9, b - rt * 0.9)) {
        k.vol(ellipse(14, rt, rt, 0).map(([x, y]) => [x + u, y + v] as P2), zE * 0.62, zt, true);
        k.spire(zt, zt + rt * 3.6, rt * 1.08, 14, k.COPPER, u, v);
      }
      // a dormered gable on each long face, and a copper flèche on the ridge
      for (const sv of [-1, 1]) {
        const g = rect(b * 0.35, b * 0.3, 0, sv * (b - b * 0.3));
        k.vol(g, zE, zE + rh * 0.35, false);
        k.loft([{ r: g, z: zE + rh * 0.35 }, { r: rect(0.25, b * 0.3, 0, sv * (b - b * 0.3)), z: zE + rh * 0.62 }], true, k.fam, k.COPPER);
      }
      k.spire(H - 0.5, H + rh * 0.4, Math.max(0.8, b * 0.06), 6, k.COPPER);
    },
  },
  { form: { key: "twinslabs", name: "Twin squares", blurb: "Two identical square shafts on a windswept plaza, an antenna on one", from: 1968, until: 1980, minFloors: 60, long: 1.6, fams: ["fins", "silverglass", "precast"] } },
  { form: { key: "xbraced", name: "Tapering X-braced tower", blurb: "A dark tapering shaft crossed by giant X-braces, twin masts on the roof", from: 1965, until: 1985, minFloors: 60, fams: ["blackglass", "bronze", "metalpanel"] } },
  {
    // BUNDLED TUBES. Nine square tubes bundled three by three, dropping away
    // one or two at a time so the tower steps in plan as it rises, dark
    // mechanical belts and twin masts: SOM's 1974 Sears Tower.
    form: { key: "bundle", name: "Bundled tubes", blurb: "Nine black tubes bundled together, stopping at different heights, twin masts", from: 1970, until: 1990, minFloors: 60, fams: ["blackglass", "bronze", "glass"] },
    build(k) {
      const { H } = k;
      const S = Math.min(k.sq * 0.95, Math.max(H / 9.5, 15)), e = S / 3;
      // the real tower's pattern: two full, three to 90 floors, two to 66, two to 50
      const F = [[0.46, 0.61, 0.83], [0.83, 1, 1], [0.61, 0.83, 0.46]];
      const rot = Math.floor(k.h(0xb0d) * 4) * (Math.PI / 2);
      const belts = [0.3, 0.6];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const top = H * F[j][k.turnDir > 0 ? i : 2 - i];
        const c = rect(e, e, (i - 1) * 2 * e, (j - 1) * 2 * e), r = turn(c, rot);
        let z = 0;
        for (const bf of belts) {
          const zb = H * bf;
          if (top < zb + k.fh * 4) break;
          k.vol(r, z, zb, false);
          k.vol(r, zb, zb + k.fh * 1.5, false, false, k.fam === "blackglass" ? "bronze" : "blackglass");
          z = zb + k.fh * 1.5;
        }
        k.vol(r, z, top, true, top < H);
        if (top >= H) {
          const [mu, mv] = turn([[(i - 1) * 2 * e, (j - 1) * 2 * e]], rot)[0];
          k.mast(H, H * 0.2, 0.8, mu, mv);
        }
      }
    },
  },
  {
    // GLASS GOTHIC. A tower of dark mirror glass folded into pointed bays,
    // stepping back twice, every step bristling with small glass spires, a
    // pleated glass spire at the top: Johnson & Burgee's 1984 PPG Place.
    form: { key: "glassgothic", name: "Glass Gothic", blurb: "A castle of dark mirror glass, folded into bays and bristling with glass spires", from: 1982, until: 1995, minFloors: 30, fams: ["blackglass", "silverglass", "glass"] },
    build(k) {
      const { H } = k;
      const s = Math.min(k.sq * 0.95, Math.max(H / 7.5, 14)), d = s * 0.12;
      const kk = Math.max(3, Math.round((2 * s) / 9));
      const tiers: [number, number, number, number][] = [[1, kk, 0, 0.62], [0.72, Math.max(2, kk - 1), 0.62, 0.78], [0.46, 2, 0.78, 0.9]];
      const ph = Math.max(4, k.fh * 2);
      for (const [f, n, z0, z1] of tiers) {
        const r = pleated(s * f, d * f, n);
        k.vol(r, z0 * H, z1 * H, true);
        // a small glass spire on every bay point of the step
        const pw = Math.max(0.6, d * f * 0.45);
        r.forEach(([u, v], j) => { if (j % 2) pyramid(k, rect(pw, pw, u * 0.94, v * 0.94), z1 * H, z1 * H + ph * (0.8 + 0.6 * f)); });
      }
      // four corner turrets on the first step, each a glass spire
      const ti = s - d, tw = s * 0.11;
      for (const [u, v] of rect(ti - tw, ti - tw)) {
        k.vol(rect(tw, tw, u, v), H * 0.62, H * 0.69, true);
        pyramid(k, rect(tw, tw, u, v), H * 0.69, H * 0.69 + tw * 3.4);
      }
      const top = pleated(s * 0.46, d * 0.46, 2);
      k.loft([{ r: top, z: H * 0.9 }, { r: turn(top, 0, 0.03), z: H }], false);
    },
  },
];
