import { useMemo } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { propertyTimeline } from "@/iface/gen/history";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/types/engine/types";
import { quarters } from "@/ui/deedMarks";
import { usd } from "@/ui/format";
import type { FileRead } from "./read";

const W = 500, H = 156, X0 = 52, X1 = 494, Y0 = 12, Y1 = 128;

/** "$2.00M" on an axis is "$2M". */
const short = (v: number) => usd(v).replace(/(\.\d*?)0+(?=[KMB]$)/, (_, d: string) => (d === "." ? "" : d));

/** THE BUILDING'S INCOME SINCE YOU HAVE HAD IT, one line, with the last tenant who left marked on it. The whole story is a click
 *  away (History.tsx, the same record). Nothing until there is more than a year to draw. */
export function NoiSince({ f, game, onOpen }: { f: FileRead; game: GameState; onOpen: () => void }) {
  const rows = quarters(f.rec, f.h);
  const events = useMemo(() => propertyTimeline(game, f.bbl), [nativeReadsVersion(), game, f.bbl]);
  if (rows.length < 5) return null;
  const m0 = rows[0][0], m1 = rows[rows.length - 1][0];
  const all = rows.map((r) => r[3]);
  const top = Math.max(0, ...all), low = Math.min(0, ...all);
  // whole steps of 1, 2 or 5, three or so of them
  const raw = (top - low || 1) / 3.2, ten = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * ten).find((k) => k >= raw)!;
  const lo = Math.floor(low / step) * step, hi = Math.max(top * 1.04, lo + step);
  const x = (m: number) => X0 + ((m - m0) / Math.max(1, m1 - m0)) * (X1 - X0);
  const y = (v: number) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - Y0);
  const high = (v: number) => y(v) < (Y0 + Y1) / 2;
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(r[0]).toFixed(1)},${y(r[3]).toFixed(1)}`).join("");
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const every = 12 * Math.max(1, Math.ceil((m1 - m0) / 12 / 5)), years: number[] = [];
  for (let m = Math.ceil(m0 / 12) * 12; m <= m1; m += every) years.push(m);
  const left = events.filter((e) => e.kind === "tenant-out" && e.party && e.m > m0 && e.m <= m1).sort((a, b) => b.m - a.m)[0];
  // (its words go where the line is not)
  const near = left && rows.reduce((a, r) => (Math.abs(r[0] - left.m) < Math.abs(a[0] - left.m) ? r : a));
  return (
    <button type="button" className="pf-since" onClick={onOpen}>
      <span className="pf-since-h">NOI since {monthLabel(m0).split(" ").pop()}</span>
      <em className="pf-sum-door">History</em>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>
        {ticks.map((v) => <g key={v}><line x1={X0} x2={X1} y1={y(v)} y2={y(v)} className={v === 0 ? "pf-since-zero" : undefined} /><text x={X0 - 8} y={y(v) + 4} textAnchor="end">{short(v)}</text></g>)}
        <path d={`${line}L${X1},${y(0).toFixed(1)}L${X0},${y(0).toFixed(1)}Z`} className="pf-since-area" />
        <path d={line} className="pf-since-line" />
        <circle cx={X1} cy={y(all[all.length - 1])} r={4} />
        {years.map((m) => <text key={m} x={x(m)} y={Y1 + 20} textAnchor={x(m) > X1 - 16 ? "end" : "middle"}>{monthLabel(m).split(" ").pop()}</text>)}
        {left && near && <g className="pf-since-left">
          <line x1={x(near[0])} x2={x(near[0])} y1={y(near[3])} y2={high(near[3]) ? Y1 - 20 : Y0 + 16} /><circle cx={x(near[0])} cy={y(near[3])} r={4} />
          <text x={x(near[0])} y={high(near[3]) ? Y1 - 8 : Y0 + 10} textAnchor={x(near[0]) > W * 0.7 ? "end" : x(near[0]) < W * 0.3 ? "start" : "middle"}>{left.party} left, {monthLabel(left.m)}</text>
        </g>}
      </svg>
    </button>
  );
}
