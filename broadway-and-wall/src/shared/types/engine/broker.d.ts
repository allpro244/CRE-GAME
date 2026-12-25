import { EARLY_FEES, EARLY_WINDOW_M } from "@/shared/broker";
export { EARLY_FEES, EARLY_WINDOW_M };
import type { GameState, Listing } from "./types";
/** The three shops in this campaign's town, stable for its whole life. */
export declare function houseBrokerName(s: GameState, i: number): string;
/** Which shop has this owner's ear. Stable per parcel per campaign. */
export declare function brokerIdFor(s: GameState, bbl: string): string;
/** A closing paid a fee through this parcel's shop. Called from executePurchase. */
export declare function creditBrokerFee(s: GameState, bbl: string): void;
/** The live score a shop holds you at: fees earned, halved once you have been quiet long enough to be a story about the past. */
export declare function brokerScore(s: GameState, id: string): number;
/** The classes of building the shop has a record of you on, and the odds it rings you first about the next one it lists. */
export declare function brokerLooks(s: GameState, id: string): {
    class: string;
    odds: number;
}[];
/**
 * A fresh mandate just landed on a shop's desk. If the shop knows you well
 * enough, you hear about it before the tape does: the listing exists, priced,
 * but for EARLY_WINDOW_M months nobody else in town can take it. Roughly half
 * of a known shop's mandates come to you first — the other half go to the
 * other name they like, which is how it feels from the buyer's chair.
 */
export declare function maybeEarlyLook(s: GameState, li: Listing, address: string): void;
/**
 * The month a private window closes with nothing to show for it, the shop
 * thinks of you less often for that class of building. Called once a month before absorption reopens the building to the
 * town. An early look you acted on — a live conversation, a contract, a deed —
 * raises them; none is a mark against you.
 */
export declare function tickEarlyLooks(s: GameState): void;
