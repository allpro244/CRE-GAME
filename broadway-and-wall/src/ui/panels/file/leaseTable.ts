/**
 * WHAT HOLDS EACH PIECE OF EACH FLOOR, as the 3D views lay it on the building's walls: a row a floor, COLS columns along
 * the building. The app's own renderer has it as a list (leaseSkin; prototypes/street-block/godot/lease_skin.gd), the
 * view that stands in for it fills a texture (BuildingViewer).
 */
import { CLASS_COLOR } from "@/data/types";
import { FLAT_LET, tenantFill } from "./colors";
import type { FileRead, Lens } from "./read";

export const COLS = 256;
/** what a piece of a floor is, as both shaders read it */
export const PIECE = { none: 0, let: 1, vacant: 2, turning: 3, dead: 4, gone: 5, flatEmpty: 6 } as const;

/** Calls `put` for every stretch of every floor. A key names what holds it, as the file's rows are named (data-k). */
export function leaseRows(f: FileRead, lens: Lens, asOf: number | null,
  put: (row: number, from: number, to: number, color: string, piece: number, key: string | null) => void) {
  const byIdx = new Map(f.tenants.map((x) => [x.idx, x]));
  f.floors.forEach((fl, row) => {
    let x = 0;
    fl.segs.forEach((s, j) => {
      const c0 = Math.round(x * COLS);
      x += s.w;
      const c1 = j === fl.segs.length - 1 ? COLS : Math.round(x * COLS);
      if (c1 <= c0) return;
      if (s.kind === "tenant") {
        const t = byIdx.get(s.idx!);
        if (!t) return put(row, c0, c1, "#000000", PIECE.none, null);
        put(row, c0, c1, tenantFill(lens, t), asOf !== null && t.t.endM <= asOf ? PIECE.gone : PIECE.let, `t${s.idx}`);
      } else if (s.kind === "flats") {
        if (s.cells?.length) {
          const at = (i: number) => c0 + Math.ceil((i * (c1 - c0)) / s.cells!.length);
          s.cells.forEach((on, i) => { if (at(i + 1) > at(i)) put(row, at(i), at(i + 1), FLAT_LET, on ? PIECE.let : PIECE.flatEmpty, "flats"); });
        } else {
          const cut = c0 + Math.round((c1 - c0) * Math.max(0, Math.min(1, s.let ?? 1)));
          if (cut > c0) put(row, c0, cut, FLAT_LET, PIECE.let, "flats");
          if (c1 > cut) put(row, cut, c1, FLAT_LET, PIECE.flatEmpty, "flats");
        }
      } else {
        put(row, c0, c1, CLASS_COLOR[s.use as "office"] ?? CLASS_COLOR.office,
          s.kind === "vacant" ? PIECE.vacant : s.kind === "turning" ? PIECE.turning : PIECE.dead, `v:${s.use}`);
      }
    });
    if (!fl.segs.length) put(row, 0, COLS, "#000000", PIECE.none, null);
  });
}

/** The table for the app's renderer: [floor, from, to, colour, piece, number], and the key each number (from 1) stands for. */
export interface LeaseSkin { n: number; segs: [number, number, number, string, number, number][]; keys: string[] }
export function leaseSkin(f: FileRead, lens: Lens, asOf: number | null): LeaseSkin {
  const segs: LeaseSkin["segs"] = [], keys: string[] = [], ids = new Map<string, number>();
  leaseRows(f, lens, asOf, (row, from, to, color, piece, key) => {
    if (piece === PIECE.none) return;
    let id = key === null ? 0 : ids.get(key) ?? 0;
    if (key !== null && !id) { id = keys.push(key); ids.set(key, id); }
    const last = segs[segs.length - 1];
    if (last && last[0] === row && last[2] === from && last[3] === color && last[4] === piece && last[5] === id) last[2] = to;
    else segs.push([row, from, to, color, piece, id]);
  });
  return { n: Math.max(1, f.floors.length), segs, keys };
}
