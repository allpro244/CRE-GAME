// WHERE THE PLAYER IS while walking (ui/WalkMap.tsx draws it): the town's plan, kept from what Godot was sent, and the
// place Godot says they stand.   Godot -> page  {t:"walkAt",x,y,yaw,label} (metres east, north; radians left of north)
import type { CityPayload } from "./cityPayload";

export interface Street { name: string; x: number; y: number; angle: number; lots: number }
export interface Town {
  /** west, south, east, north, metres */
  box: [number, number, number, number];
  land: number[][][]; blocks: number[][][]; parks: number[][][]; water: number[][][];
  lots: Map<string, { ring: [number, number][]; built: boolean }>;
  streets: Street[];
}
export interface Place { x: number; y: number; yaw: number; label: string }

let town: Town | null = null;
let place: Place = { x: 0, y: 0, yaw: 0, label: "" };
const subs = new Set<() => void>();
export const where = {
  town: () => town,
  get: () => place,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  /** Draw again: what is on the map changed, not the place. */
  touch: () => subs.forEach((f) => f()),
};
export function stoodAt(m: Partial<Place>) {
  place = { x: m.x ?? place.x, y: m.y ?? place.y, yaw: m.yaw ?? place.yaw, label: m.label ?? place.label };
  subs.forEach((f) => f());
}

export function keepTown(c: CityPayload) {
  const of = (...kinds: string[]) => kinds.flatMap((k) => (c.ground[k] ?? []).map((g) => g.r));
  const land = of("land", "pier");
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const r of land) for (let i = 0; i < r[0].length; i += 2) {
    w = Math.min(w, r[0][i]); e = Math.max(e, r[0][i]); s = Math.min(s, r[0][i + 1]); n = Math.max(n, r[0][i + 1]);
  }
  town = {
    box: [w, s, e, n], land, blocks: of("block"), parks: of("park"), water: of("stream", "pond"),
    lots: new Map(c.parcels.map((p) => [p.bbl, { ring: p.ring, built: p.cls !== "land" }])),
    streets: streetNames(c),
  };
}

/** One name for each street, on the street itself: the piece of it nearest the middle of its addresses. */
export function streetNames(c: Pick<CityPayload, "parcels" | "lines">): Street[] {
  const at = new Map<string, { x: number; y: number }[]>();
  for (const p of c.parcels) {
    const name = p.address.replace(/^\d+\S*\s+/, "");
    if (!name || name === p.address) continue;
    const n = p.ring.length;
    const spots = at.get(name) ?? [];
    spots.push({ x: p.ring.reduce((a, q) => a + q[0], 0) / n, y: p.ring.reduce((a, q) => a + q[1], 0) / n });
    at.set(name, spots);
  }
  const pieces: [number, number, number, number][] = [];
  for (const k of Object.keys(c.lines)) if (k.startsWith("centerline")) for (const l of c.lines[k])
    for (let i = 1; i < l.length; i++) pieces.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]]);
  const out: Street[] = [];
  for (const [name, spots] of at) {
    const mx = spots.reduce((a, q) => a + q.x, 0) / spots.length, my = spots.reduce((a, q) => a + q.y, 0) / spots.length;
    const near = spots.reduce((a, q) => (Math.hypot(q.x - mx, q.y - my) < Math.hypot(a.x - mx, a.y - my) ? q : a));
    let best = 90, hit: Street | null = null;
    for (const [ax, ay, bx, by] of pieces) {
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 15) continue;
      const x = (ax + bx) / 2, y = (ay + by) / 2;
      // (of the streets round a corner lot, the one the addresses run along)
      let off = 0;
      for (const q of spots) off += Math.abs((q.x - ax) * (by - ay) - (q.y - ay) * (bx - ax)) / l;
      const d = Math.hypot(x - near.x, y - near.y) + (off / spots.length) * 0.5;
      if (d < best) { best = d; hit = { name, x, y, angle: Math.atan2(by - ay, bx - ax), lots: spots.length }; }
    }
    if (hit) out.push(hit);
  }
  return out.sort((a, b) => b.lots - a.lots);
}
