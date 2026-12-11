/**
 * A JOB SITE, BY STAGE (the map's construction sites).
 *
 * The engine keeps a start month and a delivery month for a job and no count
 * of floors poured, so everything here is read off one number: the share of
 * the schedule behind it (0 at the groundbreak, 1 on delivery day). A real
 * job does not rise in a straight line over its schedule: the hole and the
 * foundations take the first months, the frame tops out a good while before
 * opening, and the last stretch is cladding and the fit-out inside a building
 * that already stands at full height. These shares are a shape set by eye
 * against ordinary mid- and high-rise schedules, not measurements.
 *
 * Looks only: nothing in this file is read by the engine.
 */

/** How the building is framed, read off its use and height. */
export type Structure = "wood" | "steel" | "concrete";

export interface SiteStage {
  /** the hole is open: no frame yet */
  dig: boolean;
  /** the foundations are being poured (the end of the dig) */
  pour: boolean;
  /** floors of frame standing (slabs poured or decks laid) */
  frame: number;
  /** floors closed in, with the building's own skin */
  clad: number;
  /** the frame has reached its full height */
  toppedOut: boolean;
  /** the week of the topping-out: a tree and a flag on the roof */
  toppingOut: boolean;
  /** a tower crane is on site */
  crane: boolean;
  /** a construction hoist runs up the face */
  hoist: boolean;
  /** the covered walkway over the sidewalk */
  shed: boolean;
  /** the plywood fence round the lot */
  fence: boolean;
}

/** End of the dig, and of the foundations, as shares of the schedule. */
export const DIG_END = 0.1, POUR_END = 0.16;
/** The frame tops out here; the skin closes at CLAD_END. */
export const TOP_OUT = 0.64, CLAD_END = 0.9;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * What stands on the site at share `t` of the schedule, for a building of
 * `floors`. A stopped site keeps what it had and loses the crane and hoist.
 */
export function siteStage(t: number, floors: number, stopped = false): SiteStage {
  t = clamp01(t);
  const n = Math.max(1, Math.round(floors));
  const dig = t < POUR_END;
  const pour = t >= DIG_END && t < POUR_END;
  const frame = dig ? 0 : Math.max(1, Math.min(n, Math.ceil(n * (t - POUR_END) / (TOP_OUT - POUR_END))));
  // THE SKIN FOLLOWS THE FRAME UP, a few floors under the open top (owner,
  // 2026-12-11): curtain wall and cladding go on from the floors below while
  // the slabs above are still being poured. Once the frame tops out the skin
  // climbs the last few floors and closes the building by CLAD_END.
  const lag = n <= 5 ? 1 : n <= 12 ? 2 : 3;
  const clad = t >= CLAD_END ? n
    : frame < n ? Math.max(0, frame - lag)
    : Math.min(n, n - lag + Math.ceil(lag * clamp01((t - TOP_OUT) / (CLAD_END - TOP_OUT))));
  const toppedOut = frame >= n;
  return {
    dig, pour, frame, clad, toppedOut,
    toppingOut: toppedOut && t < TOP_OUT + 0.07,
    // the crane comes down once the frame is up and the heavy lifts are done
    crane: !stopped && t >= 0.03 && t < TOP_OUT + 0.12,
    hoist: !stopped && !dig && frame >= 3 && t < 0.94,
    shed: !dig && t < 0.95,
    fence: t < 0.97,
  };
}

/**
 * How a building of this use and height is framed: low housing goes up in
 * timber (stick frame), offices and sheds in steel, apartment and hotel
 * towers in poured concrete.
 */
export function structureOf(cls: string, floors: number): Structure {
  const housing = cls === "multifamily" || cls === "house" || cls === "mixed" || cls === "retail";
  if (housing && floors <= 5) return "wood";
  if (cls === "office" || cls === "industrial") return "steel";
  return "concrete";
}

type P2 = [number, number];

/**
 * WHERE THE CRANES STAND. A tower crane on a tight city lot stands inside
 * the footprint and climbs with the building (the floors are left open round
 * its mast), placed off the core toward the long side so its hook reaches
 * the street where the trucks unload. A big floor plate gets two, at either
 * end. Each crane's jib is long enough to reach the far corner of the plate.
 */
export function cranePlaces(ring: P2[], cx: number, cy: number): { x: number; y: number; reach: number }[] {
  if (ring.length < 3) return [];
  let li = 0, lmax = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L > lmax) { lmax = L; li = i; }
  }
  const a = ring[li], b = ring[(li + 1) % ring.length];
  let span = 0;
  for (const p of ring) span = Math.max(span, Math.hypot(p[0] - cx, p[1] - cy));
  const two = lmax > 75 && span > 45;
  const at = (s: number): P2 => {
    // a point on the long side, then 60% of the way back from it to the centre
    const ex = a[0] + (b[0] - a[0]) * s, ey = a[1] + (b[1] - a[1]) * s;
    return [ex + (cx - ex) * 0.6, ey + (cy - ey) * 0.6];
  };
  const spots: P2[] = two ? [at(0.22), at(0.78)] : [at(0.5)];
  return spots.map(([x, y]) => {
    let far = 0;
    for (const p of ring) far = Math.max(far, Math.hypot(p[0] - x, p[1] - y));
    // two cranes split the plate between them
    const reach = Math.max(18, Math.min(55, (two ? far * 0.62 : far) + 5));
    return { x, y, reach };
  });
}

/** Tower-crane liveries: the yellow most fleets paint, a red, and a white. */
export const CRANE_COLOURS: number[][] = [[0.85, 0.66, 0.13], [0.85, 0.66, 0.13], [0.72, 0.17, 0.12], [0.9, 0.9, 0.86]];
/** Fence paint: raw plywood, the developer's green, a deep blue, a grey. */
export const FENCE_COLOURS: number[][] = [[0.79, 0.64, 0.42], [0.79, 0.64, 0.42], [0.2, 0.36, 0.26], [0.16, 0.24, 0.4], [0.55, 0.56, 0.55]];

/** Is the point inside the ring? (even-odd) */
export function inRing(x: number, y: number, r: P2[]): boolean {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi) ins = !ins;
  }
  return ins;
}

/** Distance from a point to the ring's outline. */
export function distToRing(x: number, y: number, r: P2[]): number {
  let d = Infinity;
  for (let i = 0; i < r.length; i++) {
    const [ax, ay] = r[i], [bx, by] = r[(i + 1) % r.length];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return d;
}

/**
 * Lines across the ring at right angles to (ux, uy), every `step` metres,
 * each cut to the ring: the beams of an open steel floor.
 */
export function chords(r: P2[], ux: number, uy: number, step: number): [P2, P2][] {
  const vx = -uy, vy = ux;   // along the chord
  let lo = Infinity, hi = -Infinity;
  for (const [x, y] of r) { const s = x * ux + y * uy; lo = Math.min(lo, s); hi = Math.max(hi, s); }
  const out: [P2, P2][] = [];
  for (let s = lo + step / 2; s < hi; s += step) {
    const ts: number[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const sa = a[0] * ux + a[1] * uy - s, sb = b[0] * ux + b[1] * uy - s;
      if ((sa < 0) === (sb < 0)) continue;
      const f = sa / (sa - sb);
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      ts.push(x * vx + y * vy);
    }
    ts.sort((p, q) => p - q);
    for (let i = 0; i + 1 < ts.length; i += 2) {
      const p0: P2 = [ux * s + vx * ts[i], uy * s + vy * ts[i]], p1: P2 = [ux * s + vx * ts[i + 1], uy * s + vy * ts[i + 1]];
      out.push([p0, p1]);
    }
  }
  return out;
}

/**
 * THE YARD: places on the lot but off the building's footprint where the site
 * office, the toilets, the skip and the stock can stand, each with the angle
 * of the lot line beside it. Tried at each corner of the lot, pulled in toward
 * the middle, and kept only where there is room clear of the footprint.
 */
export function yardSpots(lot: P2[], foot: P2[], clear = 3.5): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  const tryAt = (x: number, y: number, r: number) => {
    if (!inRing(x, y, lot) || inRing(x, y, foot) || distToRing(x, y, foot) < clear || distToRing(x, y, lot) < 1.6) return;
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 8)) return;
    out.push({ x, y, r });
  };
  for (let i = 0; i < lot.length; i++) {
    const a = lot[i], b = lot[(i + 1) % lot.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    // along the lot line, 3 m in from it (inward for a counter-clockwise lot)
    for (const s of [0.2, 0.5, 0.8]) {
      const px = a[0] + ux * L * s - uy * 3.2, py = a[1] + uy * L * s + ux * 3.2;
      const inward = inRing(px, py, lot) ? 1 : -1;
      const qx = a[0] + ux * L * s - uy * 3.2 * inward, qy = a[1] + uy * L * s + ux * 3.2 * inward;
      tryAt(qx, qy, Math.atan2(uy, ux));
    }
  }
  return out;
}
