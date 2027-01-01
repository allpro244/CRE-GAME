// EVERY BUILDING FILLS ITS LOT (owner, 31 December 2026: "fix buildings not taking up their entire (or as much as they can)
// plot of land particularly when the game starts"). The town's plan gives a building the share of its lot that its floor area
// needs, 60 to 95%, and what was left lay as bare paving behind it, in every block. Here a building that stands is drawn out
// to the lines of its lot, once, as the town is packed for Godot: walls, party walls, yards, boards and clicks all follow.
//
// Looks only. The records, the floor area, the money and the town itself (`buildings3d`) stay as they are, and saved games get
// it too, for the town is packed again on every load. The Build desk still prices the coverage the player chose.
import { distToRing, inRing, offsetEdges } from "@/citygen/geom.mjs";
import { MAX_COVERAGE, MIN_COVERAGE } from "@/shared/proforma";
import type { BuiltClass } from "@/shared/engineTypes";
import type { CityPayload } from "./cityPayload";

type P = [number, number];
/** A wall this near its line stands on it already and does not move; the others end so far inside it. Metres. */
const ON_LINE = 0.6, IN = 0.15;
/** What stays open: the garden of a low house, where there is room for one, and as much of it; the court of a shed of one
 *  floor that a truck can turn in. */
const GARDEN = 4.5, GARDEN_MOST = 7, COURT = 12;
/** How far an old wall may stick out of the new outline before the building is better left as it was. */
const OUT = 0.35;

const area = (r: P[]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const r2 = (v: number) => Math.round(v * 100) / 100;

/** How far in from `p` along `n` the first wall is. */
function gap(p: P, n: P, walls: P[][]): number {
  let best = Infinity;
  for (const r of walls) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], ex = b[0] - a[0], ey = b[1] - a[1];
    const den = n[0] * ey - n[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, u = ((a[0] - p[0]) * n[1] - (a[1] - p[1]) * n[0]) / den;
    if (t > -0.3 && u > -1e-6 && u < 1 + 1e-6) best = Math.min(best, Math.max(0, t));
  }
  return best;
}

export interface Kept { house?: boolean; court?: boolean; street?: (mid: P, out: P) => boolean }

/** The outline of a building that fills its lot, or null where it had better stay as it is. `walls` is where it stands now. */
export function fillLot(lot0: P[], walls: P[][], kept: Kept = {}): P[] | null {
  const lot = area(lot0) < 0 ? [...lot0].reverse() : lot0;
  const sides = lot.map((a, i) => {
    const b = lot[(i + 1) % lot.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: P = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const g = Math.min(...[0.2, 0.5, 0.8].map((t) => gap([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n, walls)));
    return { l, n, g, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as P };
  });
  const inset = sides.map(({ g, n, mid }) => g <= ON_LINE ? Math.max(0.02, g)
    : kept.house && g >= GARDEN && g < Infinity && kept.street?.(mid, [-n[0], -n[1]]) ? Math.min(g, GARDEN_MOST) : IN);
  if (kept.court) {
    const yard = sides.map((s, i) => [s.g >= COURT && s.g < 60 ? s.l * s.g : 0, i]).reduce((a, b) => (b[0] > a[0] ? b : a));
    if (yard[0] > 0) inset[yard[1]] = sides[yard[1]].g;
  }
  const ring = offsetEdges(lot, (_, i) => inset[i]) ?? offsetEdges(lot, IN);
  if (!ring) return null;
  if (walls.flat().some((p) => !inRing(p, ring) && distToRing(p, ring) > OUT)) return null;
  return ring.map(([x, y]) => [r2(x), r2(y)] as P);
}

/** Every standing building of the town, out to the lines of its lot. `was` is the outline it had, which still chooses how it
 *  looks (mason.gd plan), so a building keeps its design. One that has several blocks on the ground (wings round a court)
 *  keeps those for the old walls, and `fill` is the one block a design makes of them (mason.gd _ground). */
export function fillTown(town: Pick<CityPayload, "parcels" | "buildings">): void {
  const on = new Map<string, CityPayload["buildings"]>();
  for (const b of town.buildings) if (b.bbl && !b.deco && b.base < 0.5) (on.get(b.bbl) ?? on.set(b.bbl, []).get(b.bbl)!).push(b);
  // (which lots lie where, to tell a street side from a neighbour's)
  const CELL = 60, cells = new Map<string, { ring: P[]; bbl: string }[]>();
  for (const p of town.parcels) {
    const xs = p.ring.map((q) => q[0]), ys = p.ring.map((q) => q[1]);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) for (let j = Math.floor(Math.min(...ys) / CELL); j <= Math.floor(Math.max(...ys) / CELL); j++) {
      const k = `${i},${j}`;
      (cells.get(k) ?? cells.set(k, []).get(k)!).push(p as { ring: P[]; bbl: string });
    }
  }
  for (const p of town.parcels) {
    const all = on.get(p.bbl);
    // (a planned shop or shed has its car park and its yard in its plan)
    if (!all || p.product) continue;
    const low = all[0].floors <= 3;
    const ring = fillLot(p.ring as P[], all.map((b) => b.ring as P[]), {
      house: low && p.cls === "multifamily", court: all[0].floors === 1 && p.cls === "industrial",
      street: ([x, y], [u, v]) => { const q: P = [x + u * 1.2, y + v * 1.2]; return !(cells.get(`${Math.floor(q[0] / CELL)},${Math.floor(q[1] / CELL)}`) ?? []).some((o) => o.bbl !== p.bbl && inRing(q, o.ring)); },
    });
    if (!ring) continue;
    if (all.length === 1) { all[0].was = all[0].ring; all[0].ring = ring; }
    else for (const b of all) b.fill = ring;
  }
}

/** How much of its lot a building of the game is drawn on: all of it at the widest its uses may be built, less in proportion
 *  where the player chose less, and all of it for a competitor's, which says nothing (undefined here and there: all). One with
 *  its own plan (`product`) keeps to the coverage of that. */
export function drawnShare(cov: number | undefined, cls: string, mix?: Partial<Record<BuiltClass, number>>, product?: unknown): number | undefined {
  if (cov === undefined || product) return undefined;
  // (one plate runs the full height, so uses stacked together have the narrowest of them all, as at the desk: maxCoverageFor)
  const stacked = cls === "mixed" || Object.values(mix ?? {}).filter((s) => (s ?? 0) > 0.001).length > 1;
  const widest = stacked ? Math.min(...Object.values(MAX_COVERAGE)) : MAX_COVERAGE[cls as BuiltClass] ?? 0.8;
  const share = Math.max(MIN_COVERAGE, cov) / widest;
  return share > 0.995 ? undefined : Math.round(share * 1000) / 1000;
}

/** A lot drawn in evenly all round until it covers this share of itself. */
export function standOn(lot: P[], share = 1): P[] {
  const all = Math.abs(area(lot));
  let ring = offsetEdges(lot, IN) ?? lot, lo = IN, hi = Math.sqrt(all) / 2;
  if (share <= 0.995) for (let i = 0; i < 24; i++) {
    const d = (lo + hi) / 2, r = offsetEdges(lot, d);
    if (r && Math.abs(area(r)) >= share * all) { ring = r; lo = d; } else hi = d;
  }
  return ring.map(([x, y]) => [r2(x), r2(y)] as P);
}
