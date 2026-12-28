import type { ReactNode } from "react";
import "./plain.css";

export interface KeyFigure {
  label: string;
  /** Short form ("$9.8K"); `exact` is on hover. */
  value: ReactNode; exact?: string;
  /** One short line under it, at most. */
  note?: ReactNode;
  /** bad: money being lost or a limit broken. warn: close to it. Anything else is plain. */
  tone?: "bad" | "warn" | false;
  onClick?: () => void;
}

/** THE TOP OF A PAGE (ui-revamp/DECLUTTER.md rule 1): at most four figures, large. A fifth is not drawn: choose. */
export function KeyFigures({ items }: { items: (KeyFigure | null | undefined | false)[] }) {
  const four = items.filter((x): x is KeyFigure => !!x).slice(0, 4);
  return (
    <div className="keyfigs">
      {four.map((f) => {
        const in_ = <>
          <span className="keyfig-label">{f.label}</span>
          <span className={"keyfig-value" + (f.tone === "bad" ? " neg" : f.tone === "warn" ? " warn" : "")}>{f.value}</span>
          {f.note && <span className="keyfig-note">{f.note}</span>}
        </>;
        return f.onClick
          ? <button key={f.label} type="button" className="keyfig keyfig-go" title={f.exact} onClick={f.onClick}>{in_}</button>
          : <div key={f.label} className="keyfig" title={f.exact}>{in_}</div>;
      })}
    </div>
  );
}
