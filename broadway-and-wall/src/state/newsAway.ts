/**
 * NEWS PUT AWAY IS KEPT BY THE PAGE, NOT TAKEN OUT OF THE GAME. The engine raises an alert and never looks at it again: no
 * month reads one, and the clock's stop rule passes over those raised before it ran. But a game changed in any way is
 * another game to the engine, so a card closed cost the months played ahead and every answer that came with the month.
 * The ids put away wait in the store (`newsAway`) until a save, which leaves those alerts out.
 */
import type { GameState } from "@/shared/types/engine/types";

type Alert = NonNullable<GameState["alerts"]>[number];
const NONE: Alert[] = [];
/** The alerts the player has not put away, oldest first. */
export const newsWaiting = (g: GameState | null | undefined, away: readonly number[]): Alert[] =>
  !g?.alerts?.length ? NONE : away.length ? g.alerts.filter((a) => !away.includes(a.id)) : g.alerts;
/** The list with `ids` put away too. The engine keeps the last 8 alerts, so the oldest ids can go. */
export const putAway = (away: readonly number[], ids: readonly number[]): number[] => [...away, ...ids].slice(-64);
/** The game as a save keeps it: without the news put away. */
export const withoutNewsAway = (g: GameState, away: readonly number[]): GameState => {
  const left = newsWaiting(g, away);
  return left.length === (g.alerts?.length ?? 0) ? g : { ...g, alerts: left };
};
