/**
 * WHAT STANDS EITHER SIDE, IN THE DRAWING (Build.tsx Section): the line through the lot's middle, along its street front,
 * drawn on past the lot. Every lot it crosses stands there as tall as its building is, to the drawing's own scale, a gap
 * is a street or an empty lot, and left and right are as the large view beside it has them (Godot says which way the lot
 * looks). Real buildings only: what is still going up is not there yet.
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import type { GameState } from "@/shared/types/engine/types";
import type { ParcelTable } from "@/data/types";
import { looksOf, onLooks } from "@/godot/bridge";
import { siteDeeds } from "@/iface/gen/actions";
import { resolveRec } from "@/iface/gen/value";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { devUseLabel } from "@/ui/panels/shared";
import { centroids, ringIndex, type FC, type LL } from "./Site";

/** The drawing's own measures: its height, the ground line, the middle of the lot and half its width, and the least it is wide. */
export const H = 380, G = 340, CX = 320, HALF = 150;
export const VX = 150, VW = 420;

/** The drawing as wide as the room it is given, its scale kept: [the left edge, the width]. `on`: it is on the page. */
export function useSpan(svg: RefObject<Element | null>, on: boolean): [number, number] {
  const [vw, setVw] = useState(VW);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const see = () => { const r = el.getBoundingClientRect(); if (r.height > 0) setVw(Math.max(VW, Math.round((H * r.width) / r.height))); };
    const watch = new ResizeObserver(see);
    watch.observe(el);
    see();
    return () => watch.disconnect();
  }, [svg, on]);
  // (the room to the right of the lot is its handles')
  return [CX + Math.max(VX + VW - CX, vw / 2) - vw, vw];
}

/** A lot on the line: where it begins and ends, in half widths of this lot from its middle. */
interface Cut { bbl: string; a: number; b: number }
export interface Beside extends Cut { floors: number; name: string }

export function useBeside(game: GameState, parcels: ParcelTable, bbl: string, front?: number, depth?: number): Beside[] {
  const city = useStore((s) => s.city);
  const looks = useSyncExternalStore(onLooks, () => looksOf(bbl));
  const deeds = siteDeeds(game, bbl), own = deeds.join(",");
  const cuts = useMemo((): Cut[] => {
    const fc = city?.parcelFeatures as FC | undefined;
    const ix = fc && ringIndex(fc), mine = own.split(",").flatMap((d) => ix?.get(d) ?? []);
    if (!fc || !ix || !mine.length) return [];
    const [lon, lat] = mine[0][0], kx = Math.cos((lat * Math.PI) / 180) * 111_320, ky = 110_540;
    const xy = ([x, y]: LL): LL => [(x - lon) * kx, (y - lat) * ky];
    const site = mine.map((r) => r.map(xy));
    /** the site between two lines across `u` */
    const span = (u: LL) => { const t = site.flat().map((p) => p[0] * u[0] + p[1] * u[1]); return [Math.min(...t), Math.max(...t)]; };
    let u: LL | null = looks ? [-looks[1], looks[0]] : null;
    if (!u) {
      // (until Godot has said: the side of its tightest box that is as long as its front)
      let least = Infinity;
      for (const r of site) for (let i = 1; i < r.length; i++) {
        const dx = r[i][0] - r[i - 1][0], dy = r[i][1] - r[i - 1][1], l = Math.hypot(dx, dy);
        if (l < 1) continue;
        const e: LL = [dx / l, dy / l], n: LL = [-e[1], e[0]], [a, b] = span(e), [c, d] = span(n);
        if ((b - a) * (d - c) >= least - 0.01) continue;
        least = (b - a) * (d - c);
        u = front && depth && Math.abs((b - a) - (d - c)) > 1 && (b - a > d - c) !== (front > depth) ? n : e;
      }
      if (!u) return [];
    }
    const w: LL = [-u[1], u[0]], [a, b] = span(u), [c, d] = span(w), mid = (a + b) / 2, half = (b - a) / 2, line = (c + d) / 2;
    if (!(half > 0)) return [];
    /** where the line crosses a lot, along it */
    const cross = (r: LL[]): number[] => r.flatMap((p0, i) => {
      const p1 = r[(i + 1) % r.length], s0 = p0[0] * w[0] + p0[1] * w[1] - line, s1 = p1[0] * w[0] + p1[1] * w[1] - line;
      if (s0 < 0 === s1 < 0) return [];
      const k = s0 / (s0 - s1);
      return [(p0[0] * u[0] + p0[1] * u[1]) * (1 - k) + (p1[0] * u[0] + p1[1] * u[1]) * k];
    });
    // (a lot with slanted sides is drawn at its full width: its neighbours begin at the edge of the drawing's lot)
    const here = site.flatMap(cross), from = Math.min(mid, ...here), to = Math.max(mid, ...here);
    const at = (t: number) => (t < mid ? Math.min(-1, -1 + (t - from) / half) : Math.max(1, 1 + (t - to) / half));
    const far = half * 5, out: Cut[] = [];
    for (const [lot, c0] of centroids(fc, ix)) {
      const p = xy(c0);
      if (Math.abs(p[0] * u[0] + p[1] * u[1] - mid) > far + 150 || Math.abs(p[0] * w[0] + p[1] * w[1] - line) > 200 || own.split(",").includes(lot)) continue;
      for (const ring of ix.get(lot)!) {
        const hit = cross(ring.map(xy));
        if (hit.length < 2) continue;
        const a = at(Math.min(...hit)), b = at(Math.max(...hit));
        if (b > -5 && a < 5 && b - a > 0.02) out.push({ bbl: lot, a, b });
      }
    }
    return out;
  }, [city, own, looks, front, depth]);
  return useMemo(() => cuts.flatMap((c) => {
    const rec = resolveRec(parcels, game, game.merged?.[c.bbl] ?? c.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || !(rec.floors > 0)) return [];
    // (as the scheme is drawn: as wide a share of the lot as the building covers)
    const mid = (c.a + c.b) / 2, w = ((c.b - c.a) / 2) * Math.max(0.3, Math.min(1, rec.bldgArea / rec.floors / Math.max(1, rec.lotArea)));
    const what = devUseLabel(rec.class as never);
    return [{ bbl: c.bbl, a: mid - w, b: mid + w, floors: Math.round(rec.floors), name: `${rec.address} · ${Math.round(rec.floors)} floor${rec.floors >= 1.5 ? "s" : ""}${what ? ` · ${what.toLowerCase()}` : ""}` }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [nativeReadsVersion(), cuts, parcels, game.merged, game.built, game.month]);
}

/** Them, in grey, storey by storey, with how many floors each has. */
export function Neighbours({ beside, per, left, width }: { beside: Beside[]; per: number; left: number; width: number }) {
  return (
    <g className="pf-st-street">
      {beside.map((n) => {
        const x0 = Math.max(left, CX + n.a * HALF), x1 = Math.min(left + width, CX + n.b * HALF), w = x1 - x0;
        if (w < 3) return null;
        const top = G - n.floors * per, at = Math.max(top, 0);
        let lines = "";
        if (per > 5) for (let f = 1; f < n.floors && G - f * per > 0; f++) lines += `M${x0.toFixed(1)} ${(G - f * per).toFixed(1)}h${w.toFixed(1)}`;
        return (
          <g key={n.bbl + n.a}>
            <title>{n.name}</title>
            <rect x={x0} y={at} width={w} height={G - at} />
            {lines && <path d={lines} />}
            {w > 54 && <text x={(x0 + x1) / 2} y={at > 18 ? at - 6 : 15} textAnchor="middle">{n.floors} {n.floors === 1 ? "floor" : "floors"}</text>}
          </g>
        );
      })}
    </g>
  );
}
