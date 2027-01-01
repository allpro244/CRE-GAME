import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { overPage } from "@/ui/kit/overPage";
import "./plain.css";

/**
 * RIGHT CLICK A HEADING TO FILTER ITS COLUMN (owner, 2027-01-01: "right click and add filters to any of these, less or more than").
 * A number takes "at least" and "at most", both counted in; words take a part of the word. Each filter set is a tag over the
 * table, and pressing the tag takes it off.
 *   const hf = useHeadFilter(cols, get, set);   <th {...hf.th("cap")}>…</th>   {hf.tags}{hf.card}
 */
export interface HeadRange { lo: number | null; hi: number | null; has?: string }
export const NO_RANGE: HeadRange = { lo: null, hi: null };
export interface HeadCol {
  id: string; label: string;
  /** What stands before or after a figure of it. */
  unit?: "$" | "%";
  /** A plain number: a year has no comma. */
  plain?: boolean;
  /** Words, not a number. */
  text?: boolean;
  /** One of a few: the list the card shows in place of boxes. */
  pick?: { all: string; of: string[]; now: string | null; set: (v: string | null) => void };
}
export const rangeOn = (r: HeadRange | undefined): boolean => !!r && (r.lo !== null || r.hi !== null || !!r.has?.trim());
/** Does a row's figure fall in the range? A row with no figure falls in none. */
export const inRange = (v: number | string | null, r: HeadRange): boolean =>
  typeof v === "string" ? v.toLowerCase().includes((r.has ?? "").trim().toLowerCase())
    : v !== null && (r.lo === null || v >= r.lo) && (r.hi === null || v <= r.hi);

/** "2.5M", "750k", "$1,200,000", "6.5%", "-3" → the number; blank or words → null. */
export function parseFigure(t: string): number | null {
  const m = t.trim().replace(/[$,%\s]/g, "").replace(/^[−–]/, "-").match(/^(-?[0-9]*\.?[0-9]+)([kmb])?$/i);
  if (!m) return null;
  const k = (m[2] ?? "").toLowerCase();
  return parseFloat(m[1]) * (k === "b" ? 1e9 : k === "m" ? 1e6 : k === "k" ? 1e3 : 1);
}
/** A figure as its box and its tag print it. */
function figure(v: number, c: HeadCol): string {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  const n = c.plain ? String(a) : c.unit === "$" && a >= 1e6 ? `${+(a / 1e6).toFixed(2)}M` : c.unit === "$" && a >= 1e4 ? `${+(a / 1e3).toFixed(1)}K` : a.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${sign}${c.unit === "$" ? "$" : ""}${n}${c.unit === "%" ? "%" : ""}`;
}
/** "Cap rate 6% and up", "Built 1950 to 1990", "Occupancy up to 90%". */
export function rangeWords(c: HeadCol, r: HeadRange): string {
  if (r.has?.trim()) return `${c.label} has “${r.has.trim()}”`;
  if (r.lo !== null && r.hi !== null) return `${c.label} ${figure(r.lo, c)} to ${figure(r.hi, c)}`;
  return r.lo !== null ? `${c.label} ${figure(r.lo, c)} and up` : `${c.label} up to ${figure(r.hi!, c)}`;
}

const TELL = "Right click to filter";

/** `tags`: the part of each range that no other control on the page already shows. */
export function useHeadFilter(cols: readonly HeadCol[], get: (id: string) => HeadRange, set: (id: string, r: HeadRange) => void, tagged: (id: string) => HeadRange = get) {
  const [at, setAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const col = at && cols.find((c) => c.id === at.id);
  const on = (c: HeadCol) => (c.pick ? c.pick.now !== null : rangeOn(get(c.id)));
  /** The heading's own props: its right click, its hover with how to filter it, and its mark while it filters. */
  const th = (id: string, tip?: string) => {
    const c = cols.find((x) => x.id === id);
    if (!c) return { title: tip };
    return {
      title: tip ? `${tip}${/[.!?]$/.test(tip) ? "" : "."} ${TELL}` : TELL, "data-head": id, "data-filtered": on(c) || undefined,
      onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setAt({ id, x: e.clientX, y: e.clientY }); },
    };
  };
  const tags = cols.filter((c) => !c.pick && rangeOn(tagged(c.id))).map((c) => {
    const r = tagged(c.id), whole = get(c.id);
    return (
      <button key={c.id} type="button" className="head-tag" title="Remove filter"
        onClick={() => set(c.id, { lo: r.lo !== null ? null : whole.lo, hi: r.hi !== null ? null : whole.hi })}>{rangeWords(c, r)} <span aria-hidden="true">×</span></button>
    );
  });
  const card = at && col ? <HeadCard key={at.id} col={col} x={at.x} y={at.y} now={get(at.id)} set={(r) => set(at.id, r)} close={() => setAt(null)} /> : null;
  return { th, tags: tags.length ? <div className="head-tags">{tags}</div> : null, card, n: cols.filter((c) => !c.pick && rangeOn(get(c.id))).length };
}

function HeadCard({ col, x, y, now, set, close }: { col: HeadCol; x: number; y: number; now: HeadRange; set: (r: HeadRange) => void; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const say = (v: number | null) => (v === null ? "" : figure(v, col));
  const [lo, setLo] = useState(() => say(now.lo)), [hi, setHi] = useState(() => say(now.hi)), [has, setHas] = useState(now.has ?? "");
  const shut = useRef(close), gone = useRef(0); shut.current = close;
  useEffect(() => {
    window.clearTimeout(gone.current);
    if (box.current) box.current.style.display = "";
    box.current?.querySelector<HTMLElement>("input, button")?.focus();
    const off = (e: Event) => { if (!box.current?.contains(e.target as Node)) shut.current(); };
    // (a right click on another heading opens that one's)
    document.addEventListener("mousedown", off);
    document.addEventListener("scroll", sit, true);
    const key = (e: KeyboardEvent) => {
      // Escape closes the card, not the page behind it
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); shut.current(); }
    };
    window.addEventListener("keydown", key, true);
    const el = box.current;
    return () => {
      document.removeEventListener("mousedown", off); document.removeEventListener("scroll", sit, true); window.removeEventListener("keydown", key, true);
      // the page was put away under it (a page out of sight is kept, and draws nothing new): the card goes with it
      if (el) el.style.display = "none";
      gone.current = window.setTimeout(() => shut.current());
    };
  }, []);
  // under its heading, which moves as the filter's tag comes and goes over the table; where the click was if the heading is gone
  const sit = () => {
    const el = box.current, h = [...document.querySelectorAll<HTMLElement>(`th[data-head="${col.id}"]`)].find((e) => e.offsetParent)?.getBoundingClientRect();
    if (!el) return;
    el.style.left = `${Math.max(8, Math.min(h ? h.right - el.offsetWidth : x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(h ? h.bottom + 2 : y + 4, window.innerHeight - el.offsetHeight - 8))}px`;
  };
  useLayoutEffect(sit);
  const field = (label: string, v: string, type: (t: string) => void, hint: string) => (
    <label className="head-field"><span>{label}</span>
      <input className={"input" + (col.text ? "" : " mono")} value={v} placeholder={hint} aria-label={`${col.label} ${label.toLowerCase()}`}
        onChange={(e) => type(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") close(); }} /></label>
  );
  // filtered as it is typed: a box that says nothing yet filters nothing
  const give = (a: string, b: string) => set({ lo: parseFigure(a), hi: parseFigure(b) });
  const hint = `Any${col.unit === "%" ? " %" : col.unit === "$" ? " $" : ""}`;
  return overPage(
    <div className="row-menu-list head-card" role="dialog" aria-label={`Filter ${col.label}`} ref={box}>
      {col.pick ? [null, ...col.pick.of].map((v) => (
        <button key={v ?? ""} type="button" className={"row-menu-item" + (v === col.pick!.now ? " row-menu-on" : "")} aria-pressed={v === col.pick!.now}
          onClick={() => { col.pick!.set(v); close(); }}>{v ?? col.pick!.all}</button>
      )) : <>
        <b className="head-card-name">{col.label}</b>
        {col.text ? field("Contains", has, (t) => { setHas(t); set({ ...NO_RANGE, has: t }); }, "Any")
          : <>
            {field("At least", lo, (t) => { setLo(t); give(t, hi); }, hint)}
            {field("At most", hi, (t) => { setHi(t); give(lo, t); }, hint)}
          </>}
        <button type="button" className="row-menu-item" disabled={!rangeOn(now)} onClick={() => { set(NO_RANGE); close(); }}>Clear filter</button>
      </>}
    </div>);
}
