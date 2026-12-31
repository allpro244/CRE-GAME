/**
 * THE CHARTS OF ONE MARKET THAT NEED NO HISTORY (owner, 2026-12-29: "more graphs, less words"): the space as one bar, and
 * bars with their figure at the end. A new game has them from its first month. Drawn in the page, not in SVG, so their text
 * is the page's text. A part's fill says what it is with the colour taken away: solid, hatched, empty.
 */
import type { CSSProperties, ReactNode } from "react";

export type Fill = "solid" | "hatch" | "empty" | "cost" | "land";
export interface Part { label: string; v: number; text: string; fill: Fill; tip?: string }

/** Parts that add up to less than 1 fill only that much of their bar (the CSS rule for flex-grow): a 25% loan was drawn at 6%. */
const grow = (v: number) => v * 1000;

/** One framed chart: its name, and the chart. */
export function ChartBox({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <section className="mc-box"><h3 className="mc-title">{title}</h3>{children}</section>;
}

/** A whole and its parts: one bar, and a line for each part under it. */
export function ShareBar({ parts }: { parts: Part[] }) {
  return (
    <>
      <div className="mc-bar mc-share">
        {parts.filter((p) => p.v > 0).map((p) => <span key={p.label} className={`mc-fill mc-${p.fill}`} style={{ flexGrow: grow(p.v) }} title={p.tip ?? `${p.label} ${p.text}`} />)}
      </div>
      <ul className="mc-key">
        {parts.map((p) => <li key={p.label} title={p.tip}><i className={`mc-swatch mc-${p.fill}`} />{p.label}<b>{p.text}</b></li>)}
      </ul>
    </>
  );
}

/** Bars from one baseline, each with its figure at the end; a bar can be made of parts. */
export function Bars({ rows, many, wide }: {
  /** `color`: the row's own, where the bars are not all one market's. */
  rows: { label: ReactNode; text: string; parts: Part[]; tip?: string; color?: string }[];
  /** More than five: thinner bars. */
  many?: boolean;
  /** Room for a name: a use, or a lender. */
  wide?: "use" | "lender";
}) {
  const sum = (ps: Part[]) => ps.reduce((a, p) => a + Math.max(0, p.v), 0);
  const top = Math.max(1e-9, ...rows.map((r) => sum(r.parts)));
  return (
    <div className={"mc-bars" + (many ? " mc-many" : "") + (wide ? ` mc-for-${wide}` : "")}>
      {rows.map((r, i) => (
        <div key={i} className="mc-row" title={r.tip} style={r.color ? { "--mc": r.color } as CSSProperties : undefined}>
          <span className="mc-name">{r.label}</span>
          <span className="mc-track">
            <span className="mc-bar" style={{ width: `${(sum(r.parts) / top) * 100}%` }}>
              {r.parts.filter((p) => p.v > 0).map((p) => <span key={p.label} className={`mc-fill mc-${p.fill}`} style={{ flexGrow: grow(p.v) }} title={p.tip ?? `${p.label} ${p.text}`} />)}
            </span>
          </span>
          <b className="mc-value">{r.text}</b>
        </div>
      ))}
    </div>
  );
}

/** What the parts of a bar are, where two or more are drawn. */
export function PartKey({ parts }: { parts: Part[] }) {
  return <ul className="mc-key mc-key-line">{parts.map((p) => <li key={p.label}><i className={`mc-swatch mc-${p.fill}`} />{p.label} <b>{p.text}</b></li>)}</ul>;
}
