/**
 * When a building opening is worth interrupting the player.
 *
 * The city delivers a hundred-odd buildings a century. A popup on every one
 * is noise. A principal is told when something MASSIVE tops out — one of the
 * five largest buildings on the whole map by floor area, any asset class,
 * yours or anyone's — measured against the rest of the standing city, not
 * against the handful of jobs already in `s.built`. Smaller deliveries still
 * land in the news, the digest and the firm timeline.
 *
 * Compared to the rest, not including itself: otherwise a new building is
 * already in the distribution it is being ranked against.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** How many of the city's largest buildings earn the popup. */
export declare const DELIVERY_CEREMONY_TOP_N = 5;
export declare function deliveryWorthCeremony(game: GameState, parcels: ParcelTable, bbl: string): boolean;
