/**
 * THE BUY BOX — a sponsor's standing acquisition criteria, the thing every
 * acquisitions desk hands its brokers: which product, at what going-in yield,
 * up to what ticket. Brokers rang with first looks on anything, and each one
 * stopped the clock as it lapsed (30–40 stops a run, 15 from one shop). With a
 * box set, only a first look inside it is a decision; the rest wait on the tape.
 *
 * The yield read is the tape's own: in-place NOI off the disclosed roll over
 * the ask (inPlace), the same figure the Marketplace sorts on.
 */
import type { ParcelTable } from "@/data/types";
import type { ParcelRecord } from "@/data/types";
import type { GameState, BuiltClass, Econ } from "./types";
/**
 * DOES THE DIRT PENCIL — the ask plus closing set against the trade's own
 * residual (landRead's best: what the best building started now leaves for the
 * lot after cost, carry and margin at today's rents). One answer, read by the buy box and by the
 * Marketplace's PENCILS chip alike.
 */
export declare function landPencils(rec: ParcelRecord, econ: Econ, ask: number): {
    pencils: boolean;
    builderPsf: number;
    askPsf: number;
};
export interface BuyBox {
    /** Product types wanted; empty or absent means any. */
    uses?: BuiltClass[];
    /** Minimum going-in yield on the ask, %. */
    minCap?: number;
    /** Largest ticket, $. */
    maxAsk?: number;
    /** Land, but only a lot whose ask plus closing is inside a builder's residual. */
    land?: boolean;
}
export declare function buyBoxSet(b: BuyBox | undefined): boolean;
/** Does this listing sit inside the box? True when no box is set. */
export declare function inBuyBox(s: GameState, parcels: ParcelTable, bbl: string, ask: number): boolean;
/**
 * A BUY BOX WRITTEN FROM THE BOOK YOU ALREADY BOUGHT. Brokers' first looks
 * stop the clock as they lapse when no box is set — 124 of them in a fifty-
 * year playthrough, nearly all on product the player never bought. Nobody
 * should have to invent criteria from a blank form to stop that; the book is
 * the criteria. Product types are the ones held; the ticket is half again the
 * largest basis; the yield floor is the lower quartile of what the book earns
 * on what was paid for it, less a point (a box is a net, not a target).
 * Null with fewer than two income deeds — two is the least that says "this is
 * what I buy".
 */
export declare function suggestBuyBox(s: GameState, parcels: ParcelTable): BuyBox | null;
export interface PencilSite {
    bbl: string;
    address: string;
    lotArea: number;
    /** The builder's scheme the land is priced on. */
    use: BuiltClass;
    floors: number;
    /** What the dirt trades at today, all of it — the parcel card's number. */
    value: number;
    /** $/sf of land a builder can pay, which on these lots is also the price. */
    builderPsf: number;
}
/**
 * THE LAND BROKER'S SITE LIST — vacant lots nobody is marketing where the
 * builder's residual sets the price: dirt that pencils for a developer who can
 * buy it at what it trades for. Each lot's parcel card already says so; this is
 * that answer for the whole town at once, which is what a developer pays a land
 * broker for. Measured on the reference city: 14-26 such lots stand at any time
 * against 440 vacant, and in 40 years the open tape carried almost none of them
 * (the best land listing planned at 1.01x), so without this a developer's only
 * way to find a site was to click lots one at a time.
 *
 * It says nothing the cards do not: the owner's number is still the owner's,
 * and most of them want more than the residual (approachOwner).
 */
/**
 * IS THIS LOT A SITE ANYBODY COULD BUY AND BUILD ON? Not a lot you own, not a
 * job under way, a ground lease, a landmark, civic land or a merged lot. One
 * rule for the engine's site list and the Sites header that counts it
 * (playtest I3: the header counted 348 "vacant" lots the list never could).
 */
export declare function isOpenSite(s: GameState, parcels: ParcelTable, bbl: string, building?: Set<string>): boolean;
export declare function sitesThatPencil(s: GameState, parcels: ParcelTable, limit?: number): PencilSite[];
