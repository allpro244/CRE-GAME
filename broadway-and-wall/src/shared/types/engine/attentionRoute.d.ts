/**
 * Map an attentionItems key to a page / parcel / special action.
 * Lives in engine so harnesses can assert every inbox key routes somewhere.
 */
import type { GameState } from "./types";
export type AttentionPage = "none" | "portfolio" | "deals" | "market" | "players" | "economy" | "books" | "news" | "leasing" | "debt" | "property" | "saves" | "notes" | "settings" | "primer" | "investors";
export type AttentionRoute = {
    page?: AttentionPage;
    bbl?: string;
    /** Which view of the page to land on (e.g. Players → "street"). */
    view?: string;
};
export declare function routeAttention(key: string, game: GameState | null): AttentionRoute;
