import type { GameState } from "./types";
export type WhyActor = "tenant" | "firm" | "rival" | "bank" | "city" | "household" | "player" | "nation" | "trade";
export interface WhyEvent {
    id: number;
    /** game month */
    m: number;
    /** a dotted kind: "tenant.dark", "tenant.left", "trade.month", "nation.month"... */
    k: string;
    /** who acted, and their id where they have one (a rival id, a sector, a bbl) */
    a?: WhyActor;
    aid?: string;
    name?: string;
    /** the place it happened, for the map trace */
    bbl?: string;
    /** the facts, numbers first */
    n?: Record<string, number>;
    /** one short plain line */
    t: string;
    /** what caused it: earlier events */
    c?: number[];
}
export interface WhyLedger {
    next: number;
    ev: WhyEvent[];
    /** "trade:<sector>:<month>" etc. -> id, for events made on demand once a month */
    key: Record<string, number>;
}
/** How long the ledger remembers, and how much. Bounded so a century's save stays small. */
export declare const WHY_KEEP_MONTHS = 120;
export declare const WHY_MAX = 4000;
/** Write one event and return its id. Causes may be ids or undefined (dropped). */
export declare function why(s: GameState, e: Omit<WhyEvent, "id" | "m"> & {
    m?: number;
}, causes?: (number | undefined)[]): number;
/** An event made at most once per key (a trade's month, the nation's month). */
export declare function whyOnce(s: GameState, key: string, make: () => Omit<WhyEvent, "id" | "m">, causes?: () => (number | undefined)[]): number;
/**
 * A NAMED POINTER to the latest event behind a number on a screen ("rent:office",
 * "cap:retail", "land", "tax"): the screen asks `whyAt` for it and shows the
 * chain. Kept in the ledger's own key table, so it is trimmed with the event
 * it points at and nothing outside the ledger changes.
 */
export declare function whyMark(s: GameState, name: string, id: number | undefined): number | undefined;
/** The event a named pointer holds, while the ledger still has it. Pure. */
export declare function whyAt(s: GameState, name: string): number | undefined;
/** The newest once-a-month event under a key prefix ("industry:law"), looking back `back` months. Pure. */
export declare function whyLatest(s: GameState, prefix: string, back?: number): number | undefined;
/** Drop what is older than the window or over the cap; forget keys that point at nothing. */
export declare function trimWhy(s: GameState): void;
export declare function whyGet(s: GameState, id: number | undefined): WhyEvent | undefined;
/**
 * THE CHAIN: from an event back through its first-listed (largest) cause, at
 * most `depth` steps. The first cause is by convention the biggest one; the
 * others are there for the full tree (`whyTree`).
 */
export declare function whyChain(s: GameState, id: number | undefined, depth?: number): WhyEvent[];
/** Every cause, as a tree (for the expanded view). */
export declare function whyTree(s: GameState, id: number | undefined, depth?: number): {
    e: WhyEvent;
    c: ReturnType<typeof whyTree>;
}[];
/** The nation's month: the output gap and the policy rate, as the city felt them. */
export declare function whyNation(s: GameState): number;
/**
 * A trade's month: where its orders were heading. Since ONE ECONOMY step 2 a
 * trade is a read-out of the industries its firms are in, so it is caused by
 * the month of the industry it mostly is (economy.ts `whyIndustry`; the
 * heaviest in industries.ts TRADE_TO_INDUSTRY), and the nation's month.
 */
export declare function whyTrade(s: GameState, sector: string): number;
/**
 * A tenant's books as they stood when it decided: sales against where they
 * were when it signed, interest cover, months of cash. Caused by its
 * industry's month (economy.ts `whyIndustry`, ONE ECONOMY step 2: the firm's
 * own industry, whose demand its staff and sales follow), else its trade's
 * month — the firm's own fortunes are the rest of the story, and the numbers
 * carry them.
 */
export declare function whyTenantBooks(s: GameState, t: {
    name: string;
    sector: string;
    fid?: number;
    ind?: number;
}, fin: {
    rev0: number;
    revRef?: number;
    cover: number;
    liqM: number;
}): number;
