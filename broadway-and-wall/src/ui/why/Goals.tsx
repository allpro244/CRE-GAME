// THE FIRM'S GOAL: how far along it is, what is still short, and the ones to pick from. On the Record, in the year's review
// and on the card that says a goal was met or missed. Every figure is the engine's (goalProgress, goalsOpen).
import { useState } from "react";
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { goalDef, goalProgress, goalsOpen } from "@/iface/gen/goals";
import type { Goal } from "@/shared/types/engine/goals";
import { isLive } from "@/shared/goals";
import { monthLabel } from "@/shared/types";
import { placeName } from "@/ui/placeName";

/** What a goal is called: as the town named it, or the standard list's name. */
export const goalLabel = (g: Goal): string => g.label ?? goalDef(g.id).label;
export const goalDetail = (g: Goal): string => g.detail ?? goalDef(g.id).detail;

/** The goals open today, the town's own first and the rest behind a click. */
export function GoalPick({ picked, first = Infinity }: { picked?: () => void; /** How many before "Show more". */ first?: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels);
  const [all, setAll] = useState(false);
  const open = goalsOpen(game, parcels);
  if (!open.length) return null;
  const own = open.filter((d) => TOWN.has(d.id)), rows = all ? open : (own.length ? own : open).slice(0, first);
  return (
    <table className="tb goal-pick">
      <thead><tr><th>Open goals</th><th className="n">Time</th><th /></tr></thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.id}>
            <td><b>{d.label}</b><div className="why-sub">{d.detail}</div></td>
            <td className="n">{d.years} yr</td>
            <td className="n"><button type="button" className="btn btn-sm" aria-label={`Pick goal: ${d.label}`} onClick={() => { void useStore.getState().setGoal(d.id); picked?.(); }}>Pick</button></td>
          </tr>
        ))}
        {rows.length < open.length && <tr><td colSpan={3}><button type="button" className="linkish" onClick={() => setAll(true)}>Show {open.length - rows.length} more</button></td></tr>}
      </tbody>
    </table>
  );
}
/** Drawn from this town (engine-rs month/towngoals.rs). */
const TOWN = new Set<string>(["firm", "double", "beat", "space", "block"]);
const LEFT = 6;

/** The goal held: where it stands, how long is left, and the lots still to buy. */
export function GoalNow({ leave, offer }: { leave?: () => void; /** One out of reach is offered another here (the Record has its own buttons). */ offer?: boolean }) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels);
  const [change, setChange] = useState(false);
  const g = game.goal, p = goalProgress(game, parcels);
  if (!g || !p) return null;
  const left = p.left ?? [];
  return (
    <div className="goal-now">
      <div><b>{goalLabel(g)}</b></div>
      <div className="goal-line"><span>{p.text}</span><span>By {monthLabel(g.deadlineM)}</span></div>
      <div className="goal-bar"><span style={{ width: `${Math.floor(p.share * 100)}%` }} /></div>
      {p.pace && <div className={"goal-pace" + (p.out ? " neg" : "")}>{p.pace}</div>}
      {left.length > 0 && (
        <div className="goal-left">To buy: {left.slice(0, LEFT).map((b, i) => (
          <span key={b}>{i > 0 && ", "}<button type="button" className="tb-link" onClick={() => { useStore.getState().openProperty(b, "summary"); leave?.(); }}>{placeName(parcels?.[b]?.address, b)}</button></span>
        ))}{left.length > LEFT && `, ${left.length - LEFT} more`}</div>
      )}
      {offer && p.out && <div className="btn-row"><button type="button" className="btn btn-sm" aria-expanded={change} onClick={() => setChange(!change)}>Change goal</button></div>}
      {offer && p.out && change && <GoalPick picked={() => setChange(false)} />}
    </div>
  );
}

const resultOf = (g: Goal): string => g.doneM !== undefined ? `Met ${monthLabel(g.doneM)}` : g.failedM !== undefined ? `Missed ${monthLabel(g.failedM)}` : g.droppedM !== undefined ? `Dropped ${monthLabel(g.droppedM)}` : "";

/** The Record's block: the goal held, or the ones to pick from, and those behind you. */
export default function Goals() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const [change, setChange] = useState(false);
  if (game.setup?.sandbox || game.spectator) return null;
  const live = isLive(game.goal);
  const past = [...(game.pastGoals ?? []), ...(game.goal && !live ? [game.goal] : [])].reverse();
  return (
    <div className="page-section goals">
      <div className="page-section-head">Goal</div>
      {live && <GoalNow />}
      {live && (
        <div className="btn-row">
          <button type="button" className="btn btn-sm" aria-expanded={change} onClick={() => setChange(!change)}>Change goal</button>
          <button type="button" className="btn btn-sm" onClick={() => { void useStore.getState().setGoal(null); setChange(false); }}>Drop goal</button>
        </div>
      )}
      {(!live || change) && <GoalPick picked={() => setChange(false)} />}
      {past.length > 0 && (
        <table className="tb goal-past">
          <thead><tr><th>Past goals</th><th className="n">Picked</th><th className="n">Result</th></tr></thead>
          <tbody>{past.map((g, i) => <tr key={i}><td>{goalLabel(g)}<div className="why-sub">{goalDetail(g)}</div></td><td className="n">{monthLabel(g.setM)}</td><td className="n">{resultOf(g)}{g.result && <div className="why-sub">{g.result}</div>}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}
