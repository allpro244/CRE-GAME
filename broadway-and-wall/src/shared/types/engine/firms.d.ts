import type { GameState, Rival } from "./types";
/** The player's firm id. */
export declare const PLAYER = "player";
export type FirmId = string;
/** Every firm in business: the player first, then each living competitor. */
export declare function firmIds(s: GameState): FirmId[];
/** A competitor's record, or undefined for the player or an unknown id. */
export declare function rivalOf(s: GameState, id: FirmId): Rival | undefined;
/** The firm that owns a deed, or null when no firm does (a private holder, the city, nobody). */
export declare function ownerFirm(s: GameState, bbl: string): FirmId | null;
/** A firm's cash on hand. */
export declare function firmCash(s: GameState, id: FirmId): number;
/** The deeds a firm holds. */
export declare function firmDeeds(s: GameState, id: FirmId): string[];
/** A firm's name as the street knows it. */
export declare function firmLabel(s: GameState, id: FirmId): string;
