/**
 * WHAT CHANGED BETWEEN TWO STATES OF ONE GAME, however many months apart they are, read off the states alone. Two quick
 * presses of T put two months between what was last said and what is on screen, and a reading of the last month only lost
 * a sale and a finished building that way.
 */
import type { GameState } from "@/shared/engineTypes";

/** The sales closed since `a`, by their place in `b.exits`. One forced on you has its own card (moneyCards.ts `taken`). */
export const newExits = (a: Pick<GameState, "exits">, b: Pick<GameState, "exits">): number[] =>
  (b.exits ?? []).flatMap((e, i) => (i >= (a.exits?.length ?? 0) && !e.forced ? [i] : []));

/** Your buildings that opened since `a`. */
export const newDeliveries = (a: Pick<GameState, "month" | "developments">, b: Pick<GameState, "month" | "holdings">): string[] =>
  Object.keys(a.developments ?? {}).filter((bbl) => { const m = b.holdings[bbl]?.deliveredM; return m !== undefined && m > a.month && m <= b.month; });

/** The town's market turning since `a`, as the top bar names it (first time player 22: it went from expansion to recession in three months with no word). */
export const marketTurn = (a: Pick<GameState, "econ">, b: Pick<GameState, "econ">): string[] =>
  a.econ.phase !== b.econ.phase ? [b.econ.phase === "peak" ? "City jobs now at a peak" : `City jobs now in ${b.econ.phase}`] : [];

/** Lines for the month's message that no list on the state would raise, kept until a message has carried them (store.ts tellMonth). */
let lines: string[] = [];
export const monthLines = (): readonly string[] => lines;
export const addLines = (more: readonly string[]): void => { if (more.length) lines = [...lines, ...more]; };
export const saidLines = (said: readonly string[]): void => { lines = lines.filter((x) => !said.includes(x)); };
