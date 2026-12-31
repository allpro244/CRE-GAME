import { useMemo, useRef } from "react";
import { useNativeReads } from "@/state/nativeReads";
import { withReadStatus } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { buildDocket, type DocketItem } from "@/ui/docket/build";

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
    const { value, pending } = withReadStatus(() => buildDocket(game, parcels, snooze, notes));
    if (pending && whole.current?.seed === game.seed) return whole.current.items;
    if (!pending) whole.current = { seed: game.seed, items: value };
    return value;
  }, [reads, game, parcels, snooze, notes]);
}
