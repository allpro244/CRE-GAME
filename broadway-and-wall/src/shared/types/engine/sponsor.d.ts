import type { GameState } from "./types";
/** For the Rust port (tools/rs-tables.mjs). */
export declare const SPONSOR_MEMORY_M = 120;
/**
 * What the desk thinks of you.
 *
 * Non-recourse debt is not a free option, and treating it as one was the
 * single largest untruth left in this game. A sponsor who hands back keys does
 * lose only the asset — that much is right — but they do not walk into the
 * next credit committee unrecognised. The institutional bid disappears, the
 * spread widens, the advance rate comes down, and it stays that way for years.
 * Over a century that is the difference between leverage being a tool and
 * leverage being strictly dominant.
 *
 * Marks decay linearly to nothing over ten years, and a recourse deficiency —
 * where you personally failed to pay — weighs nearly twice a clean handback.
 */
export declare function sponsorStanding(s: GameState): {
    mark: number;
    spreadAdd: number;
    advanceCut: number;
    institutional: boolean;
    label: string;
};
/** Record a black mark, and say so out loud. */
export declare function markSponsor(s: GameState, kind: "forced" | "deficiency" | "seized" | "dpo", address: string, amount?: number): void;
