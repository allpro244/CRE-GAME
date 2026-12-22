import { useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { isIronman } from "@/shared/setup";

/**
 * A GAME ABOUT TO BE REPLACED. A new game or a loaded save takes over the automatic save, and with it the only copy of a
 * game that was never saved under a name. `leave(then)` runs `then` at once when nothing is lost, and asks first when
 * something is; `card` is the question.
 */
export function useLeaveGame(): [leave: (then: () => void) => void, card: ReactNode] {
  const live = useStore((s) => s.game);
  const auto = useStore((s) => s.autoSave);
  const slots = useStore((s) => s.slots);
  const [then, setThen] = useState<(() => void) | null>(null);
  const at = live ? { seed: live.seed, month: live.month, cash: live.cash, over: !!live.gameOver, ironman: isIronman(live) } : auto;
  // the cash too: a save from earlier this month does not hold what was bought since
  const lost = !!at && !at.over && !slots.some((m) => m.seed === at.seed && m.month === at.month && m.cash === at.cash);
  const leave = (go: () => void) => { if (lost) setThen(() => go); else go(); };
  if (!then || !at) return [leave, null];

  const date = monthLabel(at.month);
  let name = `Game ${date}`;
  for (let n = 2; slots.some((m) => m.slot === name); n++) name = `Game ${date} (${n})`;
  const st = useStore.getState();
  const go = () => { setThen(null); then(); };
  return [leave, (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-label="Your current game is not saved">
        <div className="modal-kicker">Before you go on</div>
        <div className="modal-title">Your current game is not saved</div>
        <div className="modal-sub">
          {at.ironman ? `Your Ironman game (${date}) has only one save, and it will be lost.`
            : `Your current game (${date}) is not saved under a name and will be lost. "Save it first" keeps it as ${name}.`}
        </div>
        <div className="modal-actions">
          {!at.ironman && <button type="button" className="btn btn-buy" onClick={async () => { if (await (live ? st.saveTo(name) : st.keepAutoAs(name))) go(); }}>Save it first</button>}
          <button type="button" className="btn btn-sell" onClick={go}>Go on</button>
          <button type="button" className="btn" data-esc onClick={() => setThen(null)}>Cancel</button>
        </div>
      </div>
    </div>
  )];
}
