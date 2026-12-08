/**
 * THE CLOCK (ui-revamp/MARKETS_PLAN.md, M2): which way each market is moving,
 * not where it stands. One dot per class:
 *   x  the 12-month change in availability (space.ts marketBalance().availCh)
 *   y  the 12-month real change in effective rent (realRentYoy)
 * Both are 12-month changes, so the dots do not jitter month to month. Up and
 * to the left is a market tightening with rents rising; down and to the right
 * is one loosening with rents falling.
 *
 * A click on a dot draws its last 36 months, with the month's black and white
 * swans and seized lending desks marked as on the net-worth chart
 * (FirmTimeline). A second click opens the market. Hover only shows figures.
 */
import { useState } from "react";
import type { BuiltClass, EconHistoryPoint, GameState } from "@/engine/types";
import { monthLabel } from "@/engine/types";
import { marketBalance } from "@/engine/space";
import { SECTOR_LABEL } from "@/engine/market";
import { realRentYoy } from "@/ui/panels/EconomyPage";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];
const W = 260, H = 164, PAD = 12;
const TRAIL_M = 36;

/** The same two 12-month changes, read off the record at month index i. */
function changesAt(h: EconHistoryPoint[], i: number, k: BuiltClass): { x: number; y: number } | null {
  const a = h[i], b = h[i - 12];
  if (!a || !b) return null;
  const av = a.avail?.[k] ?? a.vac?.[k], bv = b.avail?.[k] ?? b.vac?.[k];
  const ar = a.effRent?.[k] ?? a.rent?.[k], br = b.effRent?.[k] ?? b.rent?.[k];
  if (av === undefined || bv === undefined || !ar || !br) return null;
  return { x: (av - bv) * 100, y: ((ar / Math.max(0.01, a.cpi ?? 1)) / (br / Math.max(0.01, b.cpi ?? 1)) - 1) * 100 };
}

export function MarketClock({ game, openClass }: { game: GameState; openClass: (k: BuiltClass) => void }) {
  const [sel, setSel] = useState<BuiltClass | null>(null);
  const e = game.econ, h = e.history ?? [];
  if (h.length <= 12) {
    return (
      <div className="mt-clock">
        <div className="mt-k">The clock</div>
        <div className="mt-empty">Needs a year of record (from {monthLabel(12)}).</div>
      </div>
    );
  }
  const now = CLASSES.map((k) => ({ k, x: marketBalance(e, k).availCh * 100, y: realRentYoy(e, k) * 100 }));
  const trail = sel
    ? h.slice(-TRAIL_M).map((p, j) => ({ q: p.q, c: changesAt(h, h.length - Math.min(TRAIL_M, h.length) + j, sel) }))
      .filter((p): p is { q: number; c: { x: number; y: number } } => !!p.c)
    : [];
  // symmetric axes around no change, wide enough for every dot and the trail;
  // a floor of 1 point of availability and 2% of rent keeps a quiet market
  // from being blown up to fill the frame [K: display scale only]
  const all = [...now, ...trail.map((t) => t.c)];
  const xr = Math.max(1, ...all.map((p) => Math.abs(p.x))) * 1.15;
  const yr = Math.max(2, ...all.map((p) => Math.abs(p.y))) * 1.15;
  const px = (x: number) => W / 2 + (x / xr) * (W / 2 - PAD);
  const py = (y: number) => H / 2 - (y / yr) * (H / 2 - PAD);
  const from = trail[0]?.q ?? game.month;
  const swans = sel ? (game.swanLog ?? []).filter((s) => s.m >= from) : [];
  const seized = sel ? (game.seizures ?? []).filter((m) => m >= from) : [];
  const at = (m: number) => trail.find((t) => t.q >= m)?.c;

  return (
    <div className="mt-clock">
      <div className="mt-k" title="Each market's 12-month change in availability (across) against its 12-month real change in effective rent (up). Click a dot for its last three years; click again to open it.">
        The clock · 12-month change
      </div>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Each market's change in availability against its change in real rent, over 12 months">
        <line className="mt-axis" x1={PAD} x2={W - PAD} y1={H / 2} y2={H / 2} />
        <line className="mt-axis" x1={W / 2} x2={W / 2} y1={PAD} y2={H - PAD} />
        <text className="mt-ax-t" x={W / 2 + 4} y={PAD + 2}>rents rising</text>
        <text className="mt-ax-t" x={W / 2 + 4} y={H - PAD + 9}>rents falling</text>
        <text className="mt-ax-t" x={PAD} y={H / 2 - 4}>tightening</text>
        <text className="mt-ax-t" x={W - PAD} y={H / 2 - 4} textAnchor="end">loosening</text>
        {sel && trail.length > 1 && (
          <>
            <polyline className="mt-trail" points={trail.map((t) => `${px(t.c.x)},${py(t.c.y)}`).join(" ")} style={{ stroke: `var(--cls-${sel})` }} />
            <circle cx={px(trail[0].c.x)} cy={py(trail[0].c.y)} r={2} className="mt-trail-start" style={{ fill: `var(--cls-${sel})` }}>
              <title>{monthLabel(trail[0].q)}</title>
            </circle>
            {swans.map((s, i) => { const c = at(s.m); return c ? (
              <circle key={`s${i}`} cx={px(c.x)} cy={py(c.y)} r={3.6} className={s.dir < 0 ? "mt-swan-b" : "mt-swan-w"}>
                <title>{`${monthLabel(s.m)}: ${s.title}`}</title>
              </circle>) : null; })}
            {seized.map((m, i) => { const c = at(m); return c ? (
              <rect key={`z${i}`} x={px(c.x) - 3.2} y={py(c.y) - 3.2} width={6.4} height={6.4} className="mt-seized">
                <title>{`${monthLabel(m)}: a lending desk seized`}</title>
              </rect>) : null; })}
          </>
        )}
        {now.map((d) => {
          const b = marketBalance(e, d.k);
          const phase = e.sectorPhase?.[d.k];
          const title = `${SECTOR_LABEL[d.k]}: availability ${d.x >= 0 ? "+" : "−"}${Math.abs(d.x).toFixed(1)} pts, real effective rent ${d.y >= 0 ? "+" : "−"}${Math.abs(d.y).toFixed(1)}% over 12 months · ${b.state}`
            + (phase && phase !== "steady" ? ` · tenants ${phase === "boom" ? "expanding" : "contracting"}` : "")
            + (sel === d.k ? "\nClick again to open." : "\nClick for its last three years.");
          return (
            <g key={d.k} className={"mt-clock-dot" + (sel === d.k ? " on" : "")} style={{ cursor: "pointer" }}
              onClick={() => (sel === d.k ? openClass(d.k) : setSel(d.k))}>
              <title>{title}</title>
              <circle cx={px(d.x)} cy={py(d.y)} r={10} fill="transparent" />
              <circle cx={px(d.x)} cy={py(d.y)} r={sel === d.k ? 6 : 5} style={{ fill: `var(--cls-${d.k})` }} />
            </g>
          );
        })}
      </svg>
      <div className="mt-ch mt-clock-cap">
        {sel ? `${SECTOR_LABEL[sel]} from ${monthLabel(from)} · ● ○ swan · □ desk seized` : "Click a dot for its last three years"}
      </div>
    </div>
  );
}
