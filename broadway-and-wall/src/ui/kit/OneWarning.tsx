import { Menu } from "./Menu";

export interface Warn {
  label: string; act?: () => void; id?: string;
  /** Money being lost, or a limit broken. */
  bad?: boolean;
  /** What is going on there, with nothing to do about it. */
  plain?: boolean;
}

/**
 * ONE LINE ON A ROW OR A CARD: the worst, then "+2", which lists the rest (ui-revamp/DECLUTTER.md rule 4).
 * `of` is in order, worst first; what is red comes before what is not.
 */
export function OneWarning({ of }: { of: Warn[] }) {
  if (!of.length) return null;
  const [first, ...rest] = [...of.filter((w) => w.bad), ...of.filter((w) => !w.bad)];
  return (
    <span className="one-warn">
      {first.act
        ? <button type="button" className={"tb-link one-warn-first" + (first.bad ? " neg" : first.plain ? " one-warn-plain" : "")} onClick={(e) => { e.stopPropagation(); first.act!(); }}>{first.label}</button>
        : <span className={"one-warn-first " + (first.bad ? "neg" : "dim")}>{first.label}</span>}
      {rest.length > 0 && <Menu quiet plain label={`+${rest.length}`} bad={rest[0].bad}
        items={rest.map((w, i) => ({ id: w.id ?? `${i}:${w.label}`, label: w.label, bad: w.bad, act: w.act ?? (() => {}) }))} />}
    </span>
  );
}
