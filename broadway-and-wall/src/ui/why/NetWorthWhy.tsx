// WHY NET WORTH MOVED, over a month, a year or the whole career: one table of causes that add up to the change, each
// opening to the buildings behind it. Every figure is the engine's (nwMove.ts); this draws them.
import { useMemo, useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { monthLabel, START_YEAR } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import type { NwMove } from "@/shared/types/engine/standing";
import { usd, usdExact, usdSigned } from "@/ui/format";
import { CAUSES, nwMoveOf, OF_VALUES, ON_DEEDS, recordFrom } from "./nwMove";
import "./why.css";

/** Every dollar, with its sign: these are read to add up. */
export const moved = (n: number): string => (n > 0 ? "+\u2060" : "") + usdExact(n);
const cls = (n: number) => "n" + (n < 0 ? " neg" : "");

/** A figure's size and direction against the largest in its table. */
export function Bar({ v, most }: { v: number; most: number }) {
  const w = most > 0 ? Math.max(1, (Math.abs(v) / most) * 50) : 0;
  return <span className="why-bar" aria-hidden="true"><i className={v < 0 ? "dn" : "up"} style={v < 0 ? { right: "50%", width: `${w}%` } : { left: "50%", width: `${w}%` }} /></span>;
}

type Line = { key: string; label: string; v: number; bbl?: string; sub?: string };
/** What a cause is made of: the buildings with a part in it, the largest first, and the firm's own line. */
function partsOf(m: NwMove, i: number, own: string): Line[] {
  const rows: Line[] = i < ON_DEEDS ? m.deeds.filter((d) => d.by[i]).map((d) => ({
    key: d.bbl, bbl: d.held ? d.bbl : undefined, label: d.address, v: d.by[i],
    sub: CAUSES[i].k === "values" ? d.of.map((x, k) => (x ? `${OF_VALUES[k]} ${moved(x)}` : "")).filter(Boolean).join(", ") : undefined,
  })) : [];
  if (m.firm[i] && rows.length) rows.push({ key: "firm", label: own, v: m.firm[i] });
  return rows.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
}
/** The firm's own part of a cause that buildings have too. */
const OWN: Partial<Record<string, string>> = { loans: "Line of credit and facility" };

function Parts({ rows, first = 6 }: { rows: Line[]; first?: number }) {
  const [all, setAll] = useState(false);
  const shown = all || rows.length <= first + 1 ? rows : rows.slice(0, first);
  const rest = rows.slice(shown.length);
  return (
    <>
      {shown.map((r) => (
        <tr key={r.key} className="why-part">
          <td>{r.bbl ? <button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(r.bbl!, "summary")}>{r.label}</button> : r.label}
            {r.sub && <div className="why-sub">{r.sub}</div>}</td>
          <td />
          <td className={cls(r.v)}>{moved(r.v)}</td>
        </tr>
      ))}
      {rest.length > 0 && (
        <tr className="why-part">
          <td><button type="button" className="linkish" onClick={() => setAll(true)}>Show {rest.length} more</button></td>
          <td />
          <td className={cls(rest.reduce((n, r) => n + r.v, 0))}>{moved(rest.reduce((n, r) => n + r.v, 0))}</td>
        </tr>
      )}
    </>
  );
}

const MAIN = 5;
/** The causes, the largest first, between the two net worths they explain. */
export function Causes({ m, start, end, compact }: { m: NwMove; start: string; end: string; compact?: boolean }) {
  const [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false);
  const every = CAUSES.map((c, i) => ({ ...c, i, v: m.by[i] })).filter((r) => r.v !== 0).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  // (on the year's card: the largest, in short figures, and the rest as one line that opens)
  const rows = compact && !all && every.length > MAIN + 1 ? every.slice(0, MAIN) : every, rest = every.slice(rows.length);
  const most = Math.max(0, ...rows.map((r) => Math.abs(r.v))), left = rest.reduce((n, r) => n + r.v, 0);
  const say = compact ? usdSigned : moved, whole = compact ? usd : usdExact;
  return (
    <table className={"tb why-tb" + (compact ? " why-compact" : "")}>
      <thead><tr><th>{start}</th><th /><th className="n" title={usdExact(m.nw0)}>{whole(m.nw0)}</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const parts = partsOf(m, r.i, OWN[r.k] ?? "Firm"), on = open === r.k;
          return [
            <tr key={r.k} className={on ? "on" : undefined}>
              <td>{parts.length ? <button type="button" className={"why-open" + (on ? " on" : "")} aria-expanded={on} onClick={() => setOpen(on ? null : r.k)}>{r.label}</button> : <span className="why-flat">{r.label}</span>}</td>
              <td><Bar v={r.v} most={most} /></td>
              <td className={cls(r.v)} title={moved(r.v)}>{say(r.v)}</td>
            </tr>,
            on && <Parts key={`${r.k}-parts`} rows={parts} />,
          ];
        })}
        {rest.length > 0 && <tr><td><button type="button" className="linkish" onClick={() => setAll(true)}>{rest.length} smaller</button></td><td /><td className={cls(left)} title={moved(left)}>{say(left)}</td></tr>}
        {!rows.length && <tr><td className="dim">No change</td><td /><td /></tr>}
      </tbody>
      <tfoot><tr><td>{end}</td><td className={"why-change " + cls(m.nw1 - m.nw0)}>{say(m.nw1 - m.nw0)}</td><td className="n" title={usdExact(m.nw1)}>{whole(m.nw1)}</td></tr></tfoot>
    </table>
  );
}

/** By building: what each brought in all, and from what. */
export function ByBuilding({ m, first = 10 }: { m: NwMove; first?: number }) {
  const [all, setAll] = useState(false);
  const cols = CAUSES.slice(0, ON_DEEDS).map((c, i) => ({ ...c, i })).filter((c) => m.deeds.some((d) => d.by[c.i]));
  const rows = [...m.deeds].sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum));
  const shown = all || rows.length <= first + 1 ? rows : rows.slice(0, first), rest = rows.slice(shown.length);
  const sum = (of: typeof rows, i?: number) => of.reduce((n, d) => n + (i === undefined ? d.sum : d.by[i]), 0);
  const firm = m.nw1 - m.nw0 - sum(rows);
  return (
    <table className="tb why-by">
      <thead><tr><th>Property</th>{cols.map((c) => <th key={c.k} className="n">{c.label}</th>)}<th className="n">Total</th></tr></thead>
      <tbody>
        {shown.map((d) => (
          <tr key={d.bbl}>
            <td>{d.held ? <button type="button" className="tb-link" onClick={() => useStore.getState().openProperty(d.bbl, "summary")}>{d.address}</button> : <>{d.address} <span className="dim">sold</span></>}</td>
            {cols.map((c) => <td key={c.k} className={cls(d.by[c.i])}>{d.by[c.i] ? moved(d.by[c.i]) : ""}</td>)}
            <td className={cls(d.sum)}><b>{moved(d.sum)}</b></td>
          </tr>
        ))}
        {rest.length > 0 && (
          <tr><td><button type="button" className="linkish" onClick={() => setAll(true)}>Show {rest.length} more</button></td>
            {cols.map((c) => <td key={c.k} className={cls(sum(rest, c.i))}>{sum(rest, c.i) ? moved(sum(rest, c.i)) : ""}</td>)}
            <td className={cls(sum(rest))}><b>{moved(sum(rest))}</b></td></tr>
        )}
        <tr><td>Firm, not tied to a building</td>{cols.map((c) => <td key={c.k} />)}<td className={cls(firm)}><b>{moved(firm)}</b></td></tr>
      </tbody>
      <tfoot><tr><td>Net worth, change</td>{cols.map((c) => <td key={c.k} />)}<td className={cls(m.nw1 - m.nw0)}>{moved(m.nw1 - m.nw0)}</td></tr></tfoot>
    </table>
  );
}

export type Span = { from: number; to: number; start: string; end: string; name: string };
export const closeOf = (m: number): string => (m <= 0 ? "Start" : `${monthLabel(m)} close`);
/** The change since the last month's close, as the top bar has it. */
export const monthSpan = (g: GameState): Span => ({ from: g.month - 1, to: g.month, start: closeOf(g.month - 1), end: "Now", name: monthLabel(g.month) });
export function yearSpan(g: GameState, y: number): Span {
  const from = y === 0 ? 0 : y * 12 - 1, to = Math.min(g.month, y * 12 + 11), now = to === g.month;
  return { from, to, start: closeOf(from), end: now ? "Now" : closeOf(to), name: String(START_YEAR + y) };
}
export const careerSpan = (g: GameState): Span => ({ from: recordFrom(g) ?? 0, to: g.month, start: closeOf(recordFrom(g) ?? 0), end: "Now", name: `Since ${monthLabel(recordFrom(g) ?? 0)}` });

const None = () => <div className="dim">Starts at the next month's close</div>;

/** The top bar's card: this month, the largest causes first. */
export function NetWorthCard() {
  useNativeReads();
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels);
  if (!game || !parcels) return null;
  const sp = game.month > 0 ? monthSpan(game) : careerSpan(game), m = nwMoveOf(game, parcels, sp.from, sp.to);
  return (
    <div>
      <div className="tb-h wf-title">Net worth change, {sp.name}</div>
      {m ? <Causes m={m} start={sp.start} end={sp.end} compact /> : <None />}
      <button type="button" className="linkish why-more" onClick={() => useStore.getState().setPage("books", "Net worth change")}>Year and career</button>
    </div>
  );
}

/** The whole of it, on Books: a month, any year, or the career, by cause or by building. */
export default function NetWorthWhy() {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const [mode, setMode] = useState<"month" | "year" | "career">("year");
  const [by, setBy] = useState<"cause" | "building">("cause");
  const thisYear = Math.floor(game.month / 12), firstYear = Math.floor(((recordFrom(game) ?? 0) + (recordFrom(game) ? 1 : 0)) / 12);
  const [year, setYear] = useState(thisYear);
  const y = Math.max(firstYear, Math.min(thisYear, year));
  const sp = useMemo(() => (mode === "month" && game.month > 0 ? monthSpan(game) : mode === "career" ? careerSpan(game) : yearSpan(game, y)), [game, mode, y]);
  const m = nwMoveOf(game, parcels, sp.from, sp.to);
  // what net worth did before the record began, on a save older than it
  const before = m && mode === "career" && m.from > 0 ? m.nw0 - (game.nwHistory?.[0] ?? m.nw0) : 0;
  const tab = (k: typeof mode, label: string) => <button type="button" className={"btn btn-sm" + (mode === k ? " btn-on" : "")} aria-pressed={mode === k} onClick={() => setMode(k)}>{label}</button>;
  return (
    <section className="page-section why">
      <div className="page-section-head">Net worth change</div>
      <div className="why-pick">
        <span className="seg" role="group" aria-label="Period">{tab("month", "Month")}{tab("year", "Year")}{tab("career", "Career")}</span>
        {mode === "year" && (
          <span className="why-year">
            <button type="button" className="btn btn-sm" aria-label="Year before" disabled={y <= firstYear} title={y <= firstYear ? "First year kept" : undefined} onClick={() => setYear(y - 1)}>‹</button>
            <b>{START_YEAR + y}</b>
            <button type="button" className="btn btn-sm" aria-label="Year after" disabled={y >= thisYear} title={y >= thisYear ? "This year" : undefined} onClick={() => setYear(y + 1)}>›</button>
          </span>
        )}
        <span className="seg why-right" role="group" aria-label="Show">
          {(["cause", "building"] as const).map((k) => <button key={k} type="button" className={"btn btn-sm" + (by === k ? " btn-on" : "")} aria-pressed={by === k} onClick={() => setBy(k)}>{k === "cause" ? "By cause" : "By building"}</button>)}
        </span>
      </div>
      {!m ? <None /> : by === "cause" ? <Causes m={m} start={closeOf(m.from)} end={sp.end} key={sp.name} /> : <ByBuilding m={m} key={sp.name} />}
      {before !== 0 && <div className="hint">{moved(before)} before {monthLabel(m!.from)} is not split.</div>}
    </section>
  );
}
