/**
 * THE DISTRICTS MAP (ui-revamp/MARKETS_PLAN.md, M7): every parcel in town,
 * shaded by its block's direct vacancy for one class against the town's:
 * teal tighter (2 points or more below), grey level, gold looser (2 points or
 * more above); blocks with less than 20,000 sf of the class stay faint.
 * Hover shows the block's figures; a click keeps them.
 *
 * Figures: space.ts submarkets (inventory, occupied sf, sf-weighted rent and
 * demand score, vacant lots, grouped by block with submarkets(…, "block")). The town's direct vacancy is summed
 * from the same legs, so the comparison is like for like.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { BuiltClass } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { SECTOR_LABEL } from "@/shared/market";
import type { Submarket } from "@/shared/engineTypes";
import { legVacancy, legRent, legDemand, blockKey } from "@/iface/gen/space";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";

const W = 560, H = 300, PAD = 8;
const MIN_SF = 20_000;   // below this a block's vacancy is one building's [K: display threshold]
const BAND = 0.02;       // ± 2 points of vacancy reads as level [K: display threshold]
type Tone = "tight" | "level" | "loose" | "thin";

export function DistrictMap({ k, parcels, subs }: { k: BuiltClass; parcels: ParcelTable; subs: Submarket[] }) {
  useNativeReads();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  const town = useMemo(() => {
    let sf = 0, occ = 0;
    for (const m of subs) { sf += m.legs[k].sf; occ += m.legs[k].occSf; }
    return sf > 0 ? 1 - occ / sf : 0;
  }, [nativeReadsVersion(), subs, k]);
  const byDist = useMemo(() => {
    const out = new Map<string, { m: Submarket; v: number; tone: Tone }>();
    for (const m of subs) {
      const leg = m.legs[k], v = legVacancy(leg);
      const tone: Tone = leg.sf < MIN_SF ? "thin" : v <= town - BAND ? "tight" : v >= town + BAND ? "loose" : "level";
      out.set(m.district, { m, v, tone });
    }
    return out;
  }, [nativeReadsVersion(), subs, k, town]);

  // the town's extent, north up
  const base = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const all = Object.entries(parcels);
    for (const [, r] of all) { const [x, y] = r.centroid; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const s = Math.min((W - 2 * PAD) / Math.max(1e-9, x1 - x0), (H - 2 * PAD) / Math.max(1e-9, y1 - y0));
    const ox = (W - s * (x1 - x0)) / 2, oy = (H - s * (y1 - y0)) / 2;
    return all.map(([, r]) => ({ d: blockKey(r), p: [ox + (r.centroid[0] - x0) * s, H - (oy + (r.centroid[1] - y0) * s)] as [number, number] }));
  }, [nativeReadsVersion(), parcels]);

  const theme = document.documentElement.getAttribute("data-theme") ?? "";
  const on = pick ?? hover;
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    const g = c.getContext("2d"); if (!g) return;
    const css = getComputedStyle(c);
    const ink: Record<Tone, string> = {
      tight: css.getPropertyValue("--teal").trim() || "#2f7a72",
      loose: css.getPropertyValue("--gold").trim() || "#b07f1e",
      level: css.getPropertyValue("--ink-dim").trim() || "#888",
      thin: css.getPropertyValue("--ink-dim").trim() || "#888",
    };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    for (const { d, p } of base) {
      const t = byDist.get(d)?.tone ?? "thin";
      const dark = theme === "dark" || (!theme && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
      g.globalAlpha = t === "thin" ? (dark ? 0.28 : 0.15) : t === "level" ? (dark ? 0.7 : 0.45) : dark ? 1 : 0.85;
      if (on && d !== on) g.globalAlpha *= 0.35;
      g.fillStyle = ink[t];
      g.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3);
    }
  }, [base, byDist, on, theme]);

  const near = (e: React.MouseEvent) => {
    const b = (e.target as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - b.left) * (W / b.width), y = (e.clientY - b.top) * (H / b.height);
    let best: string | null = null, bd = 100;
    for (const q of base) { const dd = (q.p[0] - x) ** 2 + (q.p[1] - y) ** 2; if (dd < bd) { bd = dd; best = q.d; } }
    return best;
  };
  const row = on ? byDist.get(on) : undefined;
  const leg = row?.m.legs[k];
  const pts = (v: number) => `${Math.abs(v * 100).toFixed(1)} pts ${v >= 0 ? "above" : "below"}`;

  return (
    <div className="dm">
      <canvas ref={ref} className="dm-map" style={{ width: "100%", maxWidth: W, aspectRatio: `${W} / ${H}` }} role="img"
        aria-label={`${SECTOR_LABEL[k]}: empty space by block, against the average of the blocks shown`}
        onMouseMove={(e) => setHover(near(e))} onMouseLeave={() => setHover(null)}
        onClick={(e) => { const d = near(e); setPick(d === pick ? null : d); }} />
      <div className="dm-side">
        <div className="mt-key">
          {SECTOR_LABEL[k]}: empty space in each block, against {(town * 100).toFixed(1)}% across the blocks shown.{" "}
          <span className="dm-sw dm-tight" />{BAND * 100} points or more below · <span className="dm-sw dm-level" />about the same · <span className="dm-sw dm-loose" />{BAND * 100} points or more above
          · faint: under {(MIN_SF).toLocaleString()} sf in the block. Click a block to keep it in view.
        </div>
        {row && leg ? (
          <div className="mq-figs dm-figs">
            <div className="mq-fig"><span className="mt-k">Block</span><span className="mq-v">{row.m.district.split("|")[1]}</span><span className="mq-sub">{row.m.name}</span>{pick && <span className="mq-sub">kept in view · click again to let go</span>}</div>
            <div className="mq-fig"><span className="mt-k">All space</span><span className="mq-v">{leg.sf >= 1e6 ? `${(leg.sf / 1e6).toFixed(2)}M sf` : leg.sf > 0 ? `${Math.round(leg.sf / 1e3)}k sf` : "none"}</span></div>
            <div className="mq-fig"><span className="mt-k">Empty</span><span className="mq-v">{leg.sf > 0 ? `${(row.v * 100).toFixed(1)}%` : "—"}</span>{leg.sf > 0 && <span className="mq-sub">{pts(row.v - town)} the average</span>}</div>
            <div className="mq-fig"><span className="mt-k">Average rent</span><span className="mq-v">{leg.sf > 0 ? `$${legRent(leg).toFixed(2)}` : "—"}</span><span className="mq-sub">a year per sf</span></div>
            <div className="mq-fig"><span className="mt-k">Demand</span><span className="mq-v">{leg.sf > 0 ? legDemand(leg).toFixed(0) : "—"}</span><span className="mq-sub">out of 100</span></div>
            <div className="mq-fig"><span className="mt-k">Vacant lots</span><span className="mq-v">{row.m.vacantLots}</span></div>
          </div>
        ) : <div className="mt-empty">Point at a block for its figures.</div>}
      </div>
    </div>
  );
}
