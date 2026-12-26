import { useMemo } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { closingCheck } from "@/iface/gen/actions";
import { nativeReadsVersion } from "@/iface/runtime";

/**
 * WHAT THIS BUTTON WILL DO, before it is pressed: the engine runs the same closing on a copy (closingcheck.rs) and says why it
 * would be refused, or the loan it signs. `args` are the action's own, after (game, parcels); null asks nothing.
 */
export function useClosingCheck(game: GameState | null, parcels: ParcelTable | null, action: Parameters<typeof closingCheck>[2], args: readonly unknown[] | null): ReturnType<typeof closingCheck> {
  const text = args && JSON.stringify(args);
  return useMemo(() => (text && game && parcels ? closingCheck(game, parcels, action, text) : { err: null }), [nativeReadsVersion(), game, parcels, action, text]);
}
