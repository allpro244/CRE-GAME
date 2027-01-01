import { Menu } from "./Menu";

export interface Warn {
  label: string; act?: () => void; id?: string;
  /** Money being lost, or a limit broken. */
  bad?: boolean;
  /** It waits for the player's answer: before everything else. */
  answer?: boolean;
  /** What is going on there, with nothing to do about it. */
  plain?: boolean;
  /** Drawn as a tag of this class ("chip-distress"; "" for the plain one): the For sale list, whose tags' colours say who is
   *  selling. `tip` is what the tag means: a hover on it, and a line under it in the "+2" list. */
  chip?: string; tip?: string;
}

/**
 * ONE LINE ON A ROW OR A CARD: the worst, then "+2", which lists the rest (ui-revamp/DECLUTTER.md rule 4).
 * `of` is in order, worst first; what waits for an answer comes first, then what is red. `flat`: the rows are being picked, so
 * the one line is words and a press on it picks the row.
 */
export function OneWarning({ of, flat }: { of: Warn[]; flat?: boolean }) {
  if (!of.length) return null;
  const [first, ...rest] = [...of.filter((w) => w.answer), ...of.filter((w) => !w.answer && w.bad), ...of.filter((w) => !w.answer && !w.bad)];
  return (
    <span className="one-warn">
      {first.chip !== undefined
        ? <span className={"chip " + first.chip} title={first.tip}>{first.label}</span>
        : first.act && !flat
        ? <button type="button" className={"tb-link one-warn-first" + (first.bad ? " neg" : first.plain ? " one-warn-plain" : "")} onClick={(e) => { e.stopPropagation(); first.act!(); }}>{first.label}</button>
        : <span className={"one-warn-first " + (first.bad ? "neg" : "dim")}>{first.label}</span>}
      {rest.length > 0 && <Menu quiet plain label={`+${rest.length}`} bad={rest[0].bad}
        items={rest.map((w, i) => ({ id: w.id ?? `${i}:${w.label}`, label: w.label, note: w.tip, bad: w.bad, act: w.act ?? (() => {}) }))} />}
    </span>
  );
}
