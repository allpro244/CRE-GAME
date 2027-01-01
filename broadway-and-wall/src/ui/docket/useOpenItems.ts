import { useMemo, useRef } from "react";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { buildDocket, type DocketItem } from "@/ui/docket/build";

/** The last list made and what it was made from: the top bar and the map's panel both show it, and each made its own. */
let last: { from: readonly unknown[]; made: { value: DocketItem[]; pending: boolean } } | null = null;
function listed(...of: Parameters<typeof buildDocket>): { value: DocketItem[]; pending: boolean } {
  const from = [nativeReadsVersion(), ...of];
  if (!last || from.some((x, i) => !Object.is(x, last!.from[i]))) last = { from, made: withReadStatus(() => buildDocket(...of)) };
  return last.made;
}

/**
 * THE LIST OF OPEN ITEMS, one answer for the map's panel and the top bar's button. A month's figures come in a moment
 * after it lands, and a list made without them left out the loans at risk: the red head went and came back with every
 * month. Until they are in, the last whole list of the same game stands.
 */
export function useOpenItems(): DocketItem[] {
  const reads = useNativeReads();
  const game = useStore((s) => s.game), parcels = useStore((s) => s.parcels);
  const snooze = useStore((s) => s.docketSnooze), notes = useStore((s) => s.monthNotes);
  const whole = useRef<{ seed: number; items: DocketItem[] } | null>(null);
  return useMemo(() => {
    if (!game || game.gameOver || game.spectator) { whole.current = null; return []; }
    const { value, pending } = listed(game, parcels, snooze, notes);
    if (pending && whole.current?.seed === game.seed) return whole.current.items;
    if (!pending) whole.current = { seed: game.seed, items: value };
    return value;
  }, [reads, game, parcels, snooze, notes]);
}
