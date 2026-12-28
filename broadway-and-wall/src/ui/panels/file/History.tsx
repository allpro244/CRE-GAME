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
import { SETBACK_WORD, setbackLine } from "./Build";
import { quarters, returnsSoFar } from "@/ui/deedMarks";
import type { PropertyEvent } from "@/shared/engineTypes";
import { usd } from "@/ui/format";
import type { FileRead } from "./read";
import { Gloss } from "@/ui/Glossary";
import { useNativeReads } from "@/state/nativeReads";

type Metric = "noi" | "occ" | "rent";
const METRICS: { key: Metric; label: string; i: number; fmt: (v: number) => string }[] = [
  { key: "noi", label: "NOI", i: 3, fmt: (v) => usd(v) },
  { key: "occ", label: "Occupancy", i: 1, fmt: (v) => `${(v / 10).toFixed(0)}%` },
  { key: "rent", label: "In-place rent", i: 2, fmt: (v) => `$${(v / 100).toFixed(2)}` },
];
const KIND: Record<string, { c: string; w: string }> = {
  trade: { c: "pf-ev-trade", w: "Sale" }, "build-start": { c: "pf-ev-build", w: "Construction start" }, delivered: { c: "pf-ev-build", w: "Completion" },
  converted: { c: "pf-ev-build", w: "Conversion" }, "major-lease": { c: "pf-ev-lease", w: "Major lease" }, planning: { c: "pf-ev-plan", w: "Planning" },
  demolished: { c: "pf-ev-bad", w: "Demolished" }, default: { c: "pf-ev-bad", w: "Default" },
  replaced: { c: "pf-ev-build", w: "Replacement" }, "tenant-out": { c: "pf-ev-bad", w: "Move-out" },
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
  const [metric, setMetric] = useState<Metric>("noi");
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
        {pt ? <><b>{monthLabel(pt[0])}</b> NOI <b>{usd(pt[3])}</b>, occupancy <b>{(pt[1] / 10).toFixed(0)}%</b>, rent <b>${(pt[2] / 100).toFixed(2)}/sf</b></>
          : ev ? <><b>{monthLabel(ev.m)}</b> {describePropertyEvent(ev).title}, {describePropertyEvent(ev).detail}</>
          : rows.length < 2 ? "No quarterly history yet." : null}
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="pf-story-svg" onPointerMove={onMove} onPointerLeave={() => setAt(null)} role="img" aria-label={`${M.label} since ${monthLabel(m0)}`}>
        <rect x={x(h.boughtM)} y={Y0 - 10} width={Math.max(0, X1 - x(h.boughtM))} height={Y1 - Y0 + 10} className="pf-story-own" />
        <text x={x(h.boughtM) + 4} y={Y0 - 1} className="pf-st-note">Acquired {monthLabel(h.boughtM)}</text>
        {ticks.map((t) => <g key={t}><line x1={X0} x2={X1} y1={y(t)} y2={y(t)} className="pf-story-grid" /><text x={X0 - 6} y={y(t) + 4} textAnchor="end" className="pf-st-note">{M.fmt(t)}</text></g>)}
        {years.map((m) => <text key={m} x={x(m)} y={Y1 + 16} textAnchor="middle" className="pf-st-note">{monthLabel(m).split(" ").pop()}</text>)}
        {area && <path d={area} className="pf-story-area" />}
        {rows.length > 1 && <path d={line} className="pf-story-line" />}
        {rows.length === 1 && <circle cx={x(rows[0][0])} cy={y(rows[0][M.i])} r={4} className="pf-story-dot" />}
        {pt && <><line x1={x(pt[0])} x2={x(pt[0])} y1={Y0} y2={LANE + 10} className="pf-story-cross" /><circle cx={x(pt[0])} cy={y(pt[M.i])} r={4.5} className="pf-story-dot" /></>}
        {/* the lane of events */}
        <line x1={X0} x2={X1} y1={LANE} y2={LANE} className="pf-story-grid" />
        <text x={X0 - 6} y={LANE + 4} textAnchor="end" className="pf-st-note">Events</text>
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
        <text x={X1} y={LANE + 30} textAnchor="end" className="pf-st-note">{monthLabel(game.month)}</text>
      </svg>
      <div className="pf-story-bar">
        <div className="pf-seg-ctl" role="tablist" aria-label="Metric">
          {METRICS.map((k) => <button key={k.key} type="button" role="tab" aria-selected={metric === k.key} className={"pf-seg-btn" + (metric === k.key ? " on" : "")} onClick={() => setMetric(k.key)}>{k.label}</button>)}
        </div>
        <div className="pf-legend">
          {[...new Set(events.map((e) => (KIND[e.kind] ?? KIND.planning).c))].map((c) => (
            <span key={c}><i className={"pf-ev-key " + c} />{[...new Set(events.map((e) => KIND[e.kind] ?? KIND.planning).filter((k) => k.c === c).map((k) => k.w))].join(", ")}</span>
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
  const built = (game.builtRecords ?? []).filter((r) => r.bbl === bbl && r.setbackLog?.length).reverse();
  const rows = quarters(f.rec, h);
  const first = rows[0], last = rows[rows.length - 1];
  const yrs = first && last ? Math.max(0.25, (last[0] - first[0]) / 12) : 0;
  const dRent = first && last && first[2] > 0 ? last[2] / first[2] - 1 : null;
  return (
    <div className="pf-bench">
      {ret ? (
        <table className="tb"><tbody>
          <tr><td><Gloss term="equity multiple">Equity multiple</Gloss></td><td className={"n" + (ret.multiple < 1 ? " pf-bad" : "")}><b>{ret.multiple.toFixed(2)}x</b></td></tr>
          <tr><td><Gloss term="IRR" /></td><td className={"n" + ((ret.irr ?? 0) < 0 ? " pf-bad" : "")}>{ret.irr !== null ? `${ret.irr <= -0.0005 ? "−" : ""}${Math.abs(ret.irr * 100).toFixed(1)}%` : ret.years < 1 ? "After 1 yr" : "None"}</td></tr>
          <tr><td>Held</td><td className="n">{ret.years.toFixed(1)} yr</td></tr>
          <tr><td>Equity invested</td><td className="n">{usd(ret.equityIn)}</td></tr>
          <tr><td>Cash returned</td><td className="n">{usd(ret.cashBack)}</td></tr>
          <tr><td>Equity today, before sale costs</td><td className="n">{usd(ret.equityNow)}</td></tr>
        </tbody></table>
      ) : <div className="pf-lever-text pf-dim">No returns on record: bought in a package, held by a fund, or bought before records began.</div>}
      {first && last && rows.length > 1 && (
        <table className="tb">
          <thead><tr><th>Quarterly</th><th className="n">{monthLabel(first[0])}</th><th className="n">{monthLabel(last[0])}</th></tr></thead>
          <tbody>
            <tr><td>Occupancy</td><td className="n">{(first[1] / 10).toFixed(0)}%</td><td className={"n" + (last[1] < first[1] - 50 ? " pf-bad" : last[1] > first[1] + 20 ? " pf-good" : "")}>{(last[1] / 10).toFixed(0)}%</td></tr>
            <tr><td>In-place rent/sf</td><td className="n">${(first[2] / 100).toFixed(2)}</td><td className="n">${(last[2] / 100).toFixed(2)}</td></tr>
            {dRent !== null && <tr><td>Rent growth</td><td className="n" colSpan={2}>{(dRent * 100).toFixed(0)}%, {((Math.pow(1 + dRent, 1 / yrs) - 1) * 100).toFixed(1)}%/yr</td></tr>}
            <tr><td>NOI</td><td className="n">{usd(first[3])}</td><td className={"n " + (last[3] < first[3] ? "pf-bad" : "pf-good")}>{usd(last[3])}</td></tr>
          </tbody>
        </table>
      )}
      <div className="pf-sub-h">Events</div>
      {events.length === 0 && <div className="pf-lever-text pf-dim">None on record.</div>}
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
      {built.map((r) => (
        <div key={r.openedM}>
          <div className="pf-sub-h">Construction to {monthLabel(r.openedM)}</div>
          <div className="pf-evs">
            {r.setbackLog!.map((x, i) => (
              <div key={i} className="pf-evrow">
                <i className="pf-ev-key pf-ev-bad" />
                <span><b>{SETBACK_WORD[x.kind]}</b><em>{setbackLine(x)}</em></span>
                <span className="pf-mono pf-dim">{monthLabel(x.m)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
