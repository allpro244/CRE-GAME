import type { GameState } from "./types";
/**
 * THE NATION'S OIL PRICE, a month on (industries.ts OIL_*). Its real level
 * runs toward OIL_PER_SHOCK x the supply shock in force (market.ts — a shock
 * under fiscal pressure is demand and moves no oil, as the engine's own
 * output block reads it), fast on the way up and back with a three-year
 * half-life. On top of that sits whatever premium a national swan carries
 * this month (a war's: blackswans.ts natSw.oil), which comes and goes with
 * the war itself — 1990's doubled in three months and was gone in six. The
 * dollar price is that times the nation's prices since the opening.
 * Deterministic; draws nothing.
 */
export declare function tickOilPrice(s: GameState): void;
/** Real oil against the opening (1 = the opening's price in its own dollars). */
export declare function oilReal(e: {
    oilLn?: number;
} | undefined): number;
/**
 * A month of the operating-cost inputs: labour with the town's wage, energy
 * with the nation's prices and oil, the insurance market's capital and price.
 * Each component starts equal to the cost index, so a building costs what it
 * did to run on the day this began (inputs read after the cost index moves).
 */
export declare function tickOpexInputs(s: GameState): void;
