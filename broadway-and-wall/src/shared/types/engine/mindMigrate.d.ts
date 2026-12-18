import type { GameState } from "./types";
import { type CapitalSource } from "./firmMind";
/**
 * THE ELEVEN STYLE WORDS a firm was cast under before step 10 — kept only as
 * the key LEGACY_STYLE reads an old save (and the opening roster's rows) by.
 * No live record carries one (step 10.26).
 */
export type LegacyStyle = "core" | "opportunistic" | "developer" | "family" | "merchant" | "pe" | "reit" | "vulture" | "owneruser" | "foreign" | "slumlord";
/** The capital an old record reads as, from the raw save (its profile, then its style). */
export declare function legacySource(raw: {
    profile?: unknown;
    style?: unknown;
    name?: unknown;
}): CapitalSource;
/**
 * RE-PAPER THE FIRMS WHOSE RECORD CONTRADICTS THEIR MONEY. Touches only a
 * firm with no mind or a v1 mind; a builder firm (builderProf) is a building
 * company, not a kind of money, and is skipped. The prior is kept whenever
 * every fact admits it, whatever its leverage (the opening core FIRMS rows
 * run 0.46-0.52 against the core fund's 0.35 ceiling and stay core: over-band
 * leverage is the deleverage review's business, not a different kind of
 * money). Returns the firms it re-papered.
 */
export declare function migrateFirmMinds(s: GameState): {
    id: string;
    from: CapitalSource;
    to: CapitalSource;
    why: string;
}[];
