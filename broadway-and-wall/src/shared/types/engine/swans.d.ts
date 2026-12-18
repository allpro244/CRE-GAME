import type { BuiltClass, Econ, GameState, Sector } from "./types";
/** What share of the player's rent roll is let to this trade — the only number
 *  in the alert that is about them rather than about the city. */
export declare function exposureToTrade(s: GameState, k: Sector): number;
/**
 * One month of the tails. Called at the very top of `tickEcon`, before the
 * industry clock and before the demand block, so every reader downstream sees
 * the same level for the month.
 */
/** Swans disabled until the revamp (owner, 2026-10-13). */
export declare const SWANS_OFF = true;
export declare function tickSwans(s: GameState): void;
/**
 * WHAT A LEVEL EVENT DOES TO DEMAND FOR A KIND OF SPACE.
 *
 * Two independent things multiply here and they are different in kind. The USE
 * level is a statement about the space itself — how much office this city wants
 * per office job. The TRADE level is a statement about who is here to want it,
 * averaged over the trades that actually occupy this class, because a class's
 * tenancy is drawn from exactly that list in leasing.ts and nothing there
 * weights one above another.
 *
 * Multifamily has no trades in it and gets 1.0 from that half, on purpose: a
 * trade leaving town reaches housing through jobs and then through people, and
 * routing it through a rent roll as well would be counting it twice. Retail is
 * the same argument at 32% rather than at 100% — see TRADE_WEIGHT, which is the
 * fix for the one measured fault this file had.
 */
export declare function swanClassLevel(e: Econ, k: BuiltClass): number;
/**
 * THE ADJUSTMENT, in `industryMom`'s own units, to be added to the cycle
 * rather than to replace it. Zero when a trade's level is standing still —
 * which is the point. See REF_TAU_M and WAVE_GAIN above for the derivation
 * and for why the distress ends but the level does not.
 */
export declare function swanTradeWave(e: Econ, k: Sector): number;
