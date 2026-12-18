import type { GameState, Rival } from "./types";
/** "year": the firm's line on its year, each January (rivals.ts yearOnRecord) — on its own page, not the street's ticker. */
export type FirmMove = "buy" | "sell" | "build" | "open" | "plan" | "event" | "year";
export interface FirmLogEntry {
    m: number;
    firmId: string;
    kind: FirmMove;
    text: string;
    bbl?: string;
    px?: number;
}
export declare function logFirm(s: GameState, r: Rival | undefined, kind: FirmMove, text: string, bbl?: string, px?: number): void;
/** A firm's moves, newest first. */
export declare function movesOf(s: GameState, id: string, n?: number): FirmLogEntry[];
/** The whole street's moves since `fromM`, newest first (each firm's line on its year is its own, not a move). */
export declare function streetMoves(s: GameState, fromM: number, n?: number): FirmLogEntry[];
/**
 * A LINE IN THE FIRM'S CAREER (2026-10-14). The move log above is capped
 * across the whole street, so a firm's early years scroll off; the career is
 * the handful of moments that make its story — founded, its peaks, the year
 * it fell behind, the buildings it lost, who it swallowed or was swallowed
 * by, the end — kept per firm. Display only.
 */
export declare function milestone(s: GameState, r: Rival | undefined, text: string): void;
