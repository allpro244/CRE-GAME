/**
 * THE STORY OF THE BUILDING. What opens from "History": the old History drawer
 * (the track record charts and the deed's timeline), on the page.
 *
 * The stage draws one line at a time (NOI, occupancy or in-place rent) across
 * every quarter you have held it, the months you have owned it shaded, and
 * underneath, on the same clock, a lane of everything that happened to the
 * deed: trades, ground broken, the building opened, big leases, planning
 * decisions, defaults. Point anywhere on the line for that quarter's three
 * numbers; point at an event, or at its row in the card, and the two light
 * together.
 *
 * The card beside it: what the deed has returned (the exit card's own
 * returnsToDate: equity in, cash back, equity now at the mark, multiple, IRR),
 * what has changed since you bought it, and the events as a list.
 *
 * Every figure is the engine's own record: h.hist (stamped each quarter),
 * propertyTimeline, returnsToDate.
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { createContext, useContext, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { GameState } from "@/shared/types/engine/types";
import { monthLabel } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { propertyTimeline, describePropertyEvent } from "@/iface/gen/history";
import { quarters, returnsSoFar } from "@/ui/deedMarks";
import type { PropertyEvent } from "@/shared/engineTypes";
import { usd } from "@/ui/format";
import type { FileRead } from "./read";
import { Effect } from "./Bench";
import { useNativeReads } from "@/state/nativeReads";

type Metric = "noi" | "occ" | "rent";
const METRICS: { key: Metric; label: string; i: number; fmt: (v: number) => string }[] = [
  { key: "noi", label: "NOI", i: 3, fmt: (v) => usd(v) },
  { key: "occ", label: "Occupancy", i: 1, fmt: (v) => `${(v / 10).toFixed(0)}%` },
  { key: "rent", label: "Rent paid", i: 2, fmt: (v) => `$${(v / 100).toFixed(2)}` },
];
const KIND: Record<string, { c: string; w: string }> = {
  trade: { c: "pf-ev-trade", w: "Bought or sold" }, "build-start": { c: "pf-ev-build", w: "Work started" }, delivered: { c: "pf-ev-build", w: "Opened" },
  converted: { c: "pf-ev-build", w: "Conversion" }, "major-lease": { c: "pf-ev-lease", w: "Big lease" }, planning: { c: "pf-ev-plan", w: "Planning" },
  demolished: { c: "pf-ev-bad", w: "Demolished" }, default: { c: "pf-ev-bad", w: "Default" },
  "tenant-out": { c: "pf-ev-bad", w: "Tenant left" },
};

/** Which event is lit: shared by the stage and the card. */
export const HistCtx = createContext<{ sel: number | null; setSel: (i: number | null) => void } | null>(null);
export function useHistSel() {
  const [sel, setSel] = useState<number | null>(null);
  return useMemo(() => ({ sel, setSel }), [nativeReadsVersion(), sel]);
}

export function HistoryStage({ f, game }: { f: FileRead; game: GameState }) {
  useNativeReads();
  const ctx = useContext(HistCtx);
  const { h, bbl } = f;
  const rows = quarters(f.rec, h);
  const events = useMemo(() => propertyTimeline(game, bbl), [nativeReadsVersion(), game, bbl]);
  const [metric, setMetric] = useState<Metric>(f.built ? "noi" : "noi");
  const [at, setAt] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const W = 640, H = 300, X0 = 56, X1 = 624, Y0 = 26, Y1 = 214, LANE = 252;
  const m0 = Math.min(h.boughtM, rows[0]?.[0] ?? h.boughtM, ...events.map((e) => e.m));
  const m1 = Math.max(game.month, m0 + 3);
  const x = (m: number) => X0 + ((m - m0) / Math.max(1, m1 - m0)) * (X1 - X0);
  const M = METRICS.find((k) => k.key === metric)!;
  const vals = rows.map((r) => r[M.i]);
  const vmin = Math.min(0, ...vals), vmax = Math.max(0, ...vals);
  const pad = (vmax - vmin) * 0.08 || 1;
  const lo = vmin < 0 ? vmin - pad : 0, hi = vmax > 0 ? vmax + pad : vmin < 0 ? 0 : 1;
  const y = (v: number) => Y1 - ((v - lo) / Math.max(1, hi - lo)) * (Y1 - Y0);
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(r[0]).toFixed(1)},${y(r[M.i]).toFixed(1)}`).join(" ");
  const area = rows.length > 1 && vmin >= 0 ? `${line} L${x(rows[rows.length - 1][0]).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)} L${x(rows[0][0]).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)} Z` : "";
  const ticks = [...new Set([lo, (lo + hi) / 2, hi].map((v) => Math.round(v)))];
  // years along the bottom
  const years: number[] = [];
  for (let m = Math.ceil(m0 / 12) * 12; m <= m1; m += 12 * Math.max(1, Math.ceil((m1 - m0) / 12 / 8))) years.push(m);
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || !rows.length) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < rows.length; i++) if (Math.abs(x(rows[i][0]) - px) < Math.abs(x(rows[best][0]) - px)) best = i;
    setAt(best);
  };
  const pt = at !== null ? rows[at] : null;
  const ev = ctx?.sel != null ? events[ctx.sel] : null;
  return (
    <div className="pf-story">
      <div className="pf-story-read">
        {pt ? <><b>{monthLabel(pt[0])}</b> · NOI <b>{usd(pt[3])}</b> · occupancy <b>{(pt[1] / 10).toFixed(0)}%</b> · rent <b>${(pt[2] / 100).toFixed(2)}/sf</b></>
          : ev ? <><b>{monthLabel(ev.m)}</b> · {describePropertyEvent(ev).title} · {describePropertyEvent(ev).detail}</>
          : rows.length < 2 ? <>Recorded each quarter from {monthLabel(h.boughtM)}: not enough yet to draw.</>
          : <>Point at the line for a quarter, or at an event below.</>}
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="pf-story-svg" onPointerMove={onMove} onPointerLeave={() => setAt(null)} role="img" aria-label={`${M.label} since ${monthLabel(m0)}`}>
        <rect x={x(h.boughtM)} y={Y0 - 10} width={Math.max(0, X1 - x(h.boughtM))} height={Y1 - Y0 + 10} className="pf-story-own" />
        <text x={x(h.boughtM) + 4} y={Y0 - 1} className="pf-st-note">yours since {monthLabel(h.boughtM)}</text>
        {ticks.map((t) => <g key={t}><line x1={X0} x2={X1} y1={y(t)} y2={y(t)} className="pf-story-grid" /><text x={X0 - 6} y={y(t) + 4} textAnchor="end" className="pf-st-note">{M.fmt(t)}</text></g>)}
        {years.map((m) => <text key={m} x={x(m)} y={Y1 + 16} textAnchor="middle" className="pf-st-note">{monthLabel(m).split(" ").pop()}</text>)}
        {area && <path d={area} className="pf-story-area" />}
        {rows.length > 1 && <path d={line} className="pf-story-line" />}
        {rows.length === 1 && <circle cx={x(rows[0][0])} cy={y(rows[0][M.i])} r={4} className="pf-story-dot" />}
        {pt && <><line x1={x(pt[0])} x2={x(pt[0])} y1={Y0} y2={LANE + 10} className="pf-story-cross" /><circle cx={x(pt[0])} cy={y(pt[M.i])} r={4.5} className="pf-story-dot" /></>}
        {/* the lane of events */}
        <line x1={X0} x2={X1} y1={LANE} y2={LANE} className="pf-story-grid" />
        <text x={X0 - 6} y={LANE + 4} textAnchor="end" className="pf-st-note">events</text>
        {events.map((e, i) => {
          const k = KIND[e.kind] ?? KIND.planning;
          const on = ctx?.sel === i;
          return (
            <g key={i} className={"pf-ev " + k.c + (on ? " on" : "")} onPointerEnter={() => ctx?.setSel(i)} onPointerLeave={() => ctx?.setSel(null)}>
              {on && <line x1={x(e.m)} x2={x(e.m)} y1={Y0} y2={LANE} className="pf-story-cross" />}
              <circle cx={x(e.m)} cy={LANE} r={on ? 8 : 6} />
              <circle cx={x(e.m)} cy={LANE} r={12} className="pf-st-hit" />
            </g>
          );
        })}
        <text x={X1} y={LANE + 30} textAnchor="end" className="pf-st-note">now · {monthLabel(game.month)}</text>
      </svg>
      <div className="pf-story-bar">
        <div className="pf-seg-ctl" role="tablist" aria-label="Draw">
          {METRICS.map((k) => <button key={k.key} type="button" role="tab" aria-selected={metric === k.key} className={"pf-seg-btn" + (metric === k.key ? " on" : "")} onClick={() => setMetric(k.key)}>{k.label}</button>)}
        </div>
        <div className="pf-legend">
          {[...new Set(events.map((e) => (KIND[e.kind] ?? KIND.planning).c))].map((c) => (
            <span key={c}><i className={"pf-ev-key " + c} />{[...new Set(events.map((e) => KIND[e.kind] ?? KIND.planning).filter((k) => k.c === c).map((k) => k.w))].join(" · ")}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HistoryBench({ f, game, parcels }: { f: FileRead; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const ctx = useContext(HistCtx);
  const { h, bbl } = f;
  const events = useMemo(() => propertyTimeline(game, bbl), [nativeReadsVersion(), game, bbl]);
  const ret = useMemo(() => returnsSoFar(game, parcels).find((r) => r.bbl === bbl) ?? null, [nativeReadsVersion(), game, parcels, bbl]);
  const rows = quarters(f.rec, h);
  const first = rows[0], last = rows[rows.length - 1];
  const yrs = first && last ? Math.max(0.25, (last[0] - first[0]) / 12) : 0;
  const dRent = first && last && first[2] > 0 ? last[2] / first[2] - 1 : null;
  return (
    <div className="pf-bench">
      {ret ? (
        <div className="pf-ret">
          <div className="pf-ret-top">
            <div title="Money back, plus what your share is worth today, for each dollar put in."><span>Multiple</span><b className={ret.multiple < 1 ? "pf-bad" : ""}>{ret.multiple.toFixed(2)}×</b></div>
            <div title="The return a year (IRR), counting when each dollar went in and came out."><span>A year</span><b className={(ret.irr ?? 0) < 0 ? "pf-bad" : ""}>{ret.irr !== null ? `${ret.irr <= -0.0005 ? "−" : ""}${Math.abs(ret.irr * 100).toFixed(1)}%` : "after a year"}</b></div>
            <div><span>Owned</span><b>{ret.years.toFixed(1)} yrs</b></div>
          </div>
          {/* what went in against what has come back and what is still in it */}
          <div className="pf-ret-bars" title="The cash you put in, against the cash it has paid you plus what your share is worth today, before selling costs.">
            <div><span>In</span><p><i className="pf-ret-in" style={{ width: `${(ret.equityIn / Math.max(ret.equityIn, ret.cashBack + ret.equityNow, 1)) * 80}%` }} /><em>{usd(ret.equityIn)}</em></p></div>
            <div><span>Out</span><p>
              {ret.cashBack > 0 && <i className="pf-ret-back" style={{ width: `${(ret.cashBack / Math.max(ret.equityIn, ret.cashBack + ret.equityNow, 1)) * 80}%` }} />}
              <i className="pf-ret-now" style={{ width: `${(ret.equityNow / Math.max(ret.equityIn, ret.cashBack + ret.equityNow, 1)) * 80}%` }} />
              <em>{ret.cashBack > 0 ? `${usd(ret.cashBack)} + ` : ""}{usd(ret.equityNow)}</em></p></div>
          </div>
          <div className="pf-stack-key"><span><i className="pf-ret-in" />Cash in</span><span><i className="pf-ret-back" />Cash back</span><span><i className="pf-ret-now" />Your equity today</span></div>
        </div>
      ) : <div className="pf-lever-text pf-dim">This building has no record of its own: it was bought in a package, belongs to a fund, or was bought before records began.</div>}
      {first && last && rows.length > 1 && (
        <Effect rows={[
          { k: "Occupancy", a: `${(first[1] / 10).toFixed(0)}%`, b: `${(last[1] / 10).toFixed(0)}%`, tone: last[1] < first[1] - 50 ? "bad" : last[1] > first[1] + 20 ? "good" : undefined },
          { k: "Rent paid, $/sf", a: `$${(first[2] / 100).toFixed(2)}`, b: `$${(last[2] / 100).toFixed(2)}`, title: dRent !== null ? `${(dRent * 100).toFixed(0)}% in all, ${((Math.pow(1 + dRent, 1 / yrs) - 1) * 100).toFixed(1)}% a year` : undefined },
          { k: "NOI", a: usd(first[3]), b: usd(last[3]), tone: last[3] < first[3] ? "bad" : "good" },
        ]} note={`From ${monthLabel(first[0])} to ${monthLabel(last[0])}, recorded each quarter.`} />
      )}
      <div className="pf-sub-h">What happened here</div>
      {events.length === 0 && <div className="pf-lever-text pf-dim">Nothing on record yet.</div>}
      <div className="pf-evs">
        {events.map((e: PropertyEvent, i) => {
          const r = describePropertyEvent(e);
          const k = KIND[e.kind] ?? KIND.planning;
          return (
            <div key={i} className={"pf-evrow" + (ctx?.sel === i ? " on" : "")} onPointerEnter={() => ctx?.setSel(i)} onPointerLeave={() => ctx?.setSel(null)}>
              <i className={"pf-ev-key " + k.c} />
              <span><b>{r.title}</b><em>{r.detail}</em></span>
              <span className="pf-mono pf-dim">{r.when}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
