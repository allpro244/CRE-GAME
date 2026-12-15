/**
 * NEIGHBOURHOOD SEAMS FOR THE GODOT CITY (SWAP_PLAN.md: "dashed district seams under any lens").
 *
 * The same derivation as the browser map's hoodBoundaries (src/map/MapView.tsx, kept frozen there):
 * the generator draws no district boundary, but every pavement cell carries its district, and
 * two cells facing each other across a seam were cut by the same half-plane, so their edges are
 * collinear. Overlapping collinear edges owned by DIFFERENT districts are the seams. Here the
 * rings are already in the payload's metres, so no degrees-to-metres step.
 */
type XY = [number, number];

/** Seam segments [x0, y0, x1, y1] in the payload's metres. */
export function seamsOf(cells: { d: string; r: XY[] }[]): number[][] {
  type Seg = { ux: number; uy: number; c: number; t0: number; t1: number; d: string };
  const segs: Seg[] = [];
  for (const { d, r } of cells) {
    for (let i = 0; i < r.length; i++) {
      const [px, py] = r[i], [qx, qy] = r[(i + 1) % r.length];
      let ux = qx - px, uy = qy - py;
      const len = Math.hypot(ux, uy);
      if (len < 6) continue;                       // a sliver cannot carry a seam
      ux /= len; uy /= len;
      if (uy < 0 || (Math.abs(uy) < 1e-9 && ux < 0)) { ux = -ux; uy = -uy; }
      const ta = ux * px + uy * py, tb = ux * qx + uy * qy;
      segs.push({ ux, uy, c: -uy * px + ux * py, t0: Math.min(ta, tb), t1: Math.max(ta, tb), d });
    }
  }
  const out: number[][] = [];
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j];
      if (a.d === b.d) continue;                                  // same neighbourhood
      if (Math.abs(a.ux * b.uy - a.uy * b.ux) > 0.002) continue;  // not parallel
      if (Math.abs(a.c - b.c) > 0.9) continue;                    // parallel, another street
      const lo = Math.max(a.t0, b.t0), hi = Math.min(a.t1, b.t1);
      if (hi - lo < 8) continue;                                  // corners touching
      const pt = (t: number) => [-a.uy * a.c + a.ux * t, a.ux * a.c + a.uy * t];
      const r2 = (v: number) => Math.round(v * 100) / 100;
      out.push([...pt(lo), ...pt(hi)].map(r2));
    }
  }
  return out;
}
