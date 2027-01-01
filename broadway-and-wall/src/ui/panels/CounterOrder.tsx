// YOUR STANDING ORDER ON OFFERS (owner, 2026-12-31): one switch for every listing, shown wherever an offer is answered. Your broker
// puts your asking price to each bidder under it, and you see the ones that come within the range (engine: sell.rs broker_counters).
import { useStore } from "@/state/store";
import { Steps } from "./Steps";
import "./orders.css";

/** Menus, not figures the engine reads: it takes any. */
const WITHIN = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3];
export const WITHIN_FIRST = 0.1;

export function WithinSteps() {
  const o = useStore((s) => s.game!.standing);
  return <Steps name="How far under asking" value={o?.counterWithin} menu={WITHIN} show={(v) => `${Math.round(v * 100)}% of asking`} set={(v) => v && useStore.getState().standing({ ...o, counterWithin: v })} />;
}
export const setCounterOrder = (on: boolean) => useStore.getState().standing({ ...useStore.getState().game!.standing, counterWithin: on ? WITHIN_FIRST : undefined });

export function CounterOrder() {
  const on = useStore((s) => s.game!.standing?.counterWithin !== undefined);
  return (
    <div className="counter-order" title="All your listings. Buyers may raise, hold or walk.">
      <label><input type="checkbox" checked={on} onChange={() => setCounterOrder(!on)} /> Counter every offer at asking for me</label>
      {on && <span>Show me offers within <WithinSteps /></span>}
    </div>
  );
}
