/**
 * THE LIST A BUILDING FOR SALE WAS OPENED FROM, as it stood: its rows in its own order, its filters on. Next and Previous on
 * the building go through it (click count 10). Kept for the session only.
 */
import { useStore, type PropertyTab } from "@/state/store";
import type { GameState } from "@/shared/engineTypes";

interface Row { bbl: string; listed: boolean; mine: boolean }
let rows: Row[] = [];

/** The list a building is being opened from, top to bottom. */
export function keepOrder(game: GameState, bbls: string[]): void {
  const sale = new Set(game.listings.map((l) => l.bbl));
  rows = bbls.map((bbl) => ({ bbl, listed: sale.has(bbl), mine: !!game.holdings[bbl] }));
}

/** The rows either side of `bbl`, past any bought, sold or taken off the market since; null when it did not come from a list. */
export function beside(game: GameState, bbl: string): { prev: string | null; next: string | null; at: number; of: number } | null {
  const sale = new Set(game.listings.map((l) => l.bbl));
  const live = rows.filter((r) => r.bbl === bbl || (r.mine ? !!game.holdings[r.bbl] : !game.holdings[r.bbl] && (!r.listed || sale.has(r.bbl))));
  const i = live.findIndex((r) => r.bbl === bbl);
  return i < 0 || live.length < 2 ? null : { prev: live[i - 1]?.bbl ?? null, next: live[i + 1]?.bbl ?? null, at: i + 1, of: live.length };
}

/** The building Next or Previous went to: its page opens on the desk the last one was on. */
let stepped: string | null = null;
export function step(bbl: string): void { stepped = bbl; useStore.getState().stepTo(bbl); }
/** Whether `bbl` was reached that way, asked once. */
export function byStep(bbl: string): boolean { const yes = stepped === bbl; stepped = null; return yes; }

/** Opens a building from a list of them, on the desk `tab` where the list is about one thing. */
export function openFrom(bbls: string[], bbl: string, tab?: PropertyTab): void {
  const st = useStore.getState();
  if (st.game) keepOrder(st.game, bbls);
  if (tab) { st.openProperty(bbl, tab); return; }
  st.focus(bbl);
  st.openProperty(bbl, "summary");
}
