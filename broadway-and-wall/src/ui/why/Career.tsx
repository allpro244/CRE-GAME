// THE CAREER ON ONE PAGE (City, Record): net worth and place among the firms over time, the years, why it moved, and every
// deal from purchase to sale. Figures are the engine's; nothing is worked out here but a difference of two of them.
import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { nwOf, standingOf } from "@/ui/derive";
import { monthLabel, START_YEAR } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { firmYear, lastYear } from "@/shared/years";
import { nth, pctSigned, usd, usdSigned } from "@/ui/format";
import { useWidth } from "@/ui/Chart";
import { Gloss } from "@/ui/Glossary";
import { Bar, careerSpan, Causes, closeOf, moved } from "./NetWorthWhy";
import { CAUSES, nwMoveOf } from "./nwMove";
import { dealsOf, type Deal } from "./deals";

type Mark = { m: number; rank: number; of: number; median: number };
/** Each December's place, and today's. */
function marksOf(game: GameState, now: { rank: number; of: number; medianRival: number } | null): Mark[] {
  const kept = (game.yearMarks ?? []).map((y) => ({ m: y.m, rank: y.rank, of: y.of, median: y.medianRival }));
  if (now && now.rank > 0 && kept.at(-1)?.m !== game.month) kept.push({ m: game.month, rank: now.rank, of: now.of, median: now.medianRival });
  return kept;
}
function ticksOf(lo: number, hi: number, want: number): number[] {
  const raw = (hi - lo) / want || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-6 * step; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

/** Net worth against the median firm, the place among them under it, and the deals under that, on one line of time. */
function Lines({ game }: { game: GameState }) {
  const parcels = useStore((s) => s.parcels)!;
  const [ref, W] = useWidth(900);
  const [hover, setHover] = useState<number | null>(null);
  const nw = useMemo(() => [...(game.nwHistory ?? []).slice(0, -1), nwOf(game, parcels)], [game, parcels]);
  const marks = marksOf(game, (game.rivals?.length ?? 0) > 0 ? standingOf(game, parcels) : null);
  const { deals } = dealsOf(game, parcels);
  const n = nw.length;
  if (n < 3) return null;
  const L = 56, R = 64, H1 = 190, H2 = 64, GAP = 26, LANE = 15;
  const lanes: { label: string; at: { m: number; t: string }[] }[] = [
    { label: "Bought", at: deals.map((d) => ({ m: d.boughtM, t: d.address })) },
    { label: "Opened", at: (game.builtRecords ?? []).map((b) => ({ m: b.openedM, t: parcels[b.bbl]?.address ?? b.bbl })) },
    { label: "Sold", at: deals.filter((d) => d.soldM !== null).map((d) => ({ m: d.soldM!, t: d.address })) },
  ].filter((l) => l.at.length);
  const top2 = 14 + H1 + GAP, lanes0 = top2 + H2 + 18, H = lanes0 + lanes.length * LANE + 20;
  const x = (m: number) => L + ((W - L - R) * m) / Math.max(1, n - 1);
  const hi = Math.max(...nw, ...marks.map((k) => k.median)) * 1.05, lo = Math.min(0, ...nw);
  const y = (v: number) => 14 + H1 * (1 - (v - lo) / (hi - lo || 1));
  const most = Math.max(2, ...marks.map((k) => k.of));
  const yr = (r: number) => top2 + (H2 * (r - 1)) / (most - 1);
  const years = Math.ceil(n / 12), stride = years <= 10 ? 1 : years <= 20 ? 2 : years <= 50 ? 5 : 10;
  const xs = Array.from({ length: Math.ceil(years / stride) }, (_, i) => i * stride * 12).filter((m) => m < n);
  const at = hover ?? n - 1, mk = [...marks].reverse().find((k) => k.m <= at);
  const line = (pts: [number, number][]) => pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
  const last = marks.at(-1);
  return (
    <div className="career-chart" ref={ref}>
      <div className="career-read">
        <b>{hover === null ? "Now" : monthLabel(at)}</b><span><i className="k-you" />Net worth {usd(nw[at])}</span>
        {mk && <span><i className="k-med" />Median competitor {usd(mk.median)}</span>}
        {mk && <span>Rank {mk.rank} of {mk.of}</span>}
      </div>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Net worth and rank, ${monthLabel(0)} to ${monthLabel(n - 1)}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left - L) / Math.max(1, W - L - R)) * (n - 1))))); }}>
        {xs.map((m) => <g key={m}><line x1={x(m)} x2={x(m)} y1={14} y2={H - 18} className="c-grid" /><text x={x(m)} y={H - 4} textAnchor="middle">{START_YEAR + m / 12}</text></g>)}
        {ticksOf(lo, hi, 4).map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 0 ? "c-zero" : "c-grid"} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{usd(v)}</text></g>)}
        <polyline className="c-med" points={line(marks.map((k) => [x(k.m), y(k.median)]))} />
        <polyline className="c-you" points={line(nw.map((v, i) => [x(i), y(v)]))} />
        <text x={L - 8} y={yr(1) + 4} textAnchor="end">1st</text><text x={L - 8} y={yr(most) + 4} textAnchor="end">{nth(most)}</text>
        <line x1={L} x2={W - R} y1={yr(1)} y2={yr(1)} className="c-grid" /><line x1={L} x2={W - R} y1={yr(most)} y2={yr(most)} className="c-grid" />
        <polyline className="c-med" points={line(marks.map((k) => [x(k.m), yr(k.of)]))} />
        <polyline className="c-you" points={line(marks.map((k) => [x(k.m), yr(k.rank)]))} />
        {marks.map((k) => <circle key={k.m} cx={x(k.m)} cy={yr(k.rank)} r={2.5} className="c-dot"><title>{`${monthLabel(k.m)}: ${k.rank} of ${k.of}`}</title></circle>)}
        <text x={W - R + 8} y={y(nw[n - 1]) + 4} className="c-end">{usd(nw[n - 1])}</text>
        {last && <text x={W - R + 8} y={yr(last.rank) + 4} className="c-end">{nth(last.rank)}</text>}
        {lanes.map((l, i) => (
          <g key={l.label}>
            <text x={L - 8} y={lanes0 + i * LANE + 9} textAnchor="end">{l.label}</text>
            {l.at.map((e, k) => <rect key={k} x={x(e.m) - 1.5} y={lanes0 + i * LANE} width={3} height={LANE - 5} className="c-ev"><title>{`${l.label} ${e.t}, ${monthLabel(e.m)}`}</title></rect>)}
          </g>
        ))}
        {hover !== null && <><line x1={x(at)} x2={x(at)} y1={14} y2={H - 18} className="c-at" /><circle cx={x(at)} cy={y(nw[at])} r={3.5} className="c-dot" /></>}
      </svg>
    </div>
  );
}

/** Each year's change, January to January as its review tells it, and a click from there. */
function Years({ game }: { game: GameState }) {
  const [all, setAll] = useState(false);
  const parcels = useStore((s) => s.parcels)!, today = standingOf(game, parcels);
  const rows = Array.from({ length: Math.max(0, lastYear(game) + 1) }, (_, y) => firmYear(game, y, today)).filter((r) => r !== null).map((r) => ({ y: r.y, nw: r.nw1, rank: r.rank1, of: r.of, d: r.nw1 - r.nw0 })).reverse();
  if (!rows.length) return null;
  const most = Math.max(...rows.map((r) => Math.abs(r.d))), shown = all ? rows : rows.slice(0, 10);
  return (
    <table className="tb why-tb career-years">
      <thead><tr><th>Year</th><th>Change</th><th className="n" /><th className="n">Net worth</th><th className="n">Rank</th></tr></thead>
      <tbody>
        {shown.map((r) => (
          <tr key={r.y}>
            <td><button type="button" className="tb-link" onClick={() => useStore.getState().openYearReview(r.y)}>{START_YEAR + r.y}</button></td>
            <td><Bar v={r.d} most={most} /></td>
            <td className={"n" + (r.d < 0 ? " neg" : "")}>{usdSigned(r.d)}</td><td className="n">{usd(r.nw)}</td><td className="n">{r.rank} of {r.of}</td>
          </tr>
        ))}
        {rows.length > shown.length && <tr><td colSpan={5}><button type="button" className="linkish" onClick={() => setAll(true)}>Show {rows.length - shown.length} earlier</button></td></tr>}
      </tbody>
    </table>
  );
}

/** What made one deal: its causes in the record, where they are this deal's alone and all of it. */
function MadeOf({ d, game }: { d: Deal; game: GameState }) {
  const parcels = useStore((s) => s.parcels)!;
  const sp = careerSpan(game), m = nwMoveOf(game, parcels, sp.from, sp.to), on = m?.deeds.find((x) => x.bbl === d.bbl);
  const times = dealsOf(game, parcels).deals.filter((x) => x.bbl === d.bbl).length + (game.exits ?? []).filter((e) => e.bbl === d.bbl && !e.equityIn).length;
  if (!on || times !== 1 || Math.abs(on.sum - d.made) > 50) return <tr className="why-part"><td colSpan={8} className="dim">Not split: bought before the record, or more than once</td></tr>;
  return <>{on.by.map((v, i) => ({ v, i })).filter((r) => r.v).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).map((r) => (
    <tr key={r.i} className="why-part"><td>{CAUSES[r.i].label}</td><td colSpan={3} /><td /><td className={"n" + (r.v < 0 ? " neg" : "")}>{moved(r.v)}</td><td colSpan={2} /></tr>
  ))}</>;
}
const SIDE = 4;
/** Best to worst. With more than it holds, the two ends show and the middle is behind a click. */
function Deals({ game }: { game: GameState }) {
  const parcels = useStore((s) => s.parcels)!;
  const { deals, unknown } = dealsOf(game, parcels);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (!deals.length) return null;
  const cut = !all && deals.length > SIDE * 2 + 1, most = Math.max(...deals.map((d) => Math.abs(d.made)));
  const row = (d: Deal) => {
    const on = open === d.key;
    return [
      <tr key={d.key} className={on ? "on" : undefined}>
        <td><button type="button" className={"why-open" + (on ? " on" : "")} aria-expanded={on} onClick={() => setOpen(on ? null : d.key)}>{d.address}</button></td>
        <td className="n">{monthLabel(d.boughtM)}</td>
        <td className="n">{d.soldM === null ? <button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(d.bbl, "summary")}>Yours</button> : monthLabel(d.soldM)}
          {d.taken && <div className="why-sub neg">Taken by {d.taken}</div>}</td>
        <td className="n">{usd(d.equityIn)}</td>
        <td><Bar v={d.made} most={most} /></td>
        <td className={"n" + (d.made < 0 ? " neg" : "")}><b>{usdSigned(d.made)}</b></td>
        <td className="n">{d.multiple.toFixed(2)}x</td>
        <td className={"n" + ((d.irr ?? 0) < 0 ? " neg" : "")}>{d.irr === null ? "" : pctSigned(d.irr)}</td>
      </tr>,
      on && <MadeOf key={`${d.key}-of`} d={d} game={game} />,
    ];
  };
  return (
    <div className="page-section">
      <div className="page-section-head">Deals, best to worst</div>
      <table className="tb why-tb career-deals">
        <thead><tr><th>Property</th><th className="n">Bought</th><th className="n">Sold</th><th className="n">Equity in</th><th /><th className="n">Made</th><th className="n"><Gloss term="equity multiple">Multiple</Gloss></th><th className="n"><Gloss term="IRR" /></th></tr></thead>
        <tbody>
          {(cut ? deals.slice(0, SIDE) : deals).map(row)}
          {cut && <tr><td colSpan={8}><button type="button" className="linkish" onClick={() => setAll(true)}>Show {deals.length - SIDE * 2} between</button></td></tr>}
          {cut && deals.slice(-SIDE).map(row)}
        </tbody>
      </table>
      <div className="hint">Before income tax. Unsold at appraised value.{unknown.length > 0 && ` ${unknown.length} sale${unknown.length === 1 ? "" : "s"} without a full record left out.`}</div>
    </div>
  );
}

export default function Career() {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const sp = careerSpan(game), m = game.month > 0 ? nwMoveOf(game, parcels, sp.from, sp.to) : null;
  return (
    <div className="career">
      <div className="page-section">
        <div className="page-section-head">Net worth</div>
        <Lines game={game} />
      </div>
      <div className="career-cols">
        {m && <div className="page-section"><div className="page-section-head">What made it</div><Causes m={m} start={closeOf(m.from)} end="Now" /></div>}
        <div className="page-section"><div className="page-section-head">Year by year</div><Years game={game} /></div>
      </div>
      <Deals game={game} />
    </div>
  );
}
