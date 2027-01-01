import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, SellerKind } from "./types";
export type HolderTier = "major" | "middle" | "small";
export interface Holder {
    id: string;
    name: string;
    /** How they behave at the table — the same SellerKind the negotiation already reads. */
    kind: SellerKind;
    tier: HolderTier;
    /** The decade the family, fund or partnership got into this town. */
    since: number;
    /** One line a broker would tell you in the car on the way over. */
    note: string;
}
export declare const SURNAMES: string[];
/**
 * The mix, read once for a game: at the opening's economy (frozen in
 * s.registerMix at firstListings, sim.ts), else at the state's own economy,
 * else (a bare state) on RCA's first value band and the national employer
 * share [J]. No RNG.
 */
export declare function registerMix(s: Pick<GameState, "registerMix"> & {
    econ?: GameState["econ"];
}, parcels: ParcelTable): Record<string, number[]>;
/**
 * A REGISTER HOLDER'S ID: its tier's letter and its place in the tier. The
 * major tier is "M" and the middle "m" (small "s"): the ids were once the
 * tier's first letter, so major holder i and middle holder i were both m{i}
 * and every store keyed by holder id (holderLife, holderCash, street loans,
 * holderRel...) mixed two owners (found 2026-12-13 by the Rust port's replay
 * on seed 12007). holderIds.ts migrates a save from before. A retired firm's
 * family is "x{id}" (rivals.ts), never one of these.
 */
export declare const HOLDER_PREFIX: Record<HolderTier, string>;
export declare const holderIdOf: (tier: HolderTier, i: number) => string;
/** The scheme a state's holder ids are in (s.holderIds): 2 since the tiers' prefixes were made distinct. */
export declare const HOLDER_IDS_V = 2;
/**
 * The register, built from the deed table. Pure, deterministic in (parcels,
 * seed) and therefore identical on every load of the same town.
 */
export declare function buildRegister(parcels: ParcelTable, seed: number, mix?: Record<string, number[]>): Holder[];
export declare function register(s: GameState, parcels: ParcelTable): Holder[];
/**
 * WHO HOLDS THIS DEED. Null for a lot the player or a named firm owns, and for
 * land the city has taken — a park site belongs to the public and is not for
 * sale by anybody.
 *
 * DIRT USED TO RETURN NULL TOO, and that was the last anonymous corner of the
 * map. The reasoning was that "dirt is held by somebody waiting for something,
 * and the game already says so without needing a family attached to it" — but
 * a player looking at a vacant lot got an archetype and no name, no book and
 * no way to find out who else that person owns, which is precisely the fact
 * that decides whether the site next door can ever be assembled. A land bank
 * is not anonymous in any real town; it is the most talked-about holding on
 * the block, because everybody knows who is sitting on it and roughly what
 * they are waiting for.
 *
 * INSTITUTIONS ARE FILTERED OUT OF THE DIRT POOL, which is the one real
 * difference between holding a building and holding a site. A life company
 * does not carry non-earning land in a portfolio it has to report a yield on;
 * families, partnerships and builders do, and between them they are who owns
 * the vacant frontage in every city that has any.
 *
 * While a lender, a trust or a receiver is selling it (engine-rs month/owners.rs
 * named_on) it is theirs: kind "lender", and no private owner is named.
 */
export declare function holderOf(s: GameState, parcels: ParcelTable, bbl: string): Holder | null;
/**
 * THE REGISTER HOLDER A DEED'S DRAW NAMES, whoever holds it today: holderOf
 * without its checks (a firm, the player, the city, a retired family's pin).
 * holderIds.ts reads it to tell which tier an old save's holder was.
 */
export declare function drawnHolder(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string): Holder | null;
/** Everything a holder owns today, which is a fact about the deed table. */
export declare function holdingsOf(s: GameState, parcels: ParcelTable, id: string): string[];
export interface HolderRel {
    /** They will not take your call until this month. Set by an offence. */
    coldUntilM?: number;
    /** How many times you have insulted them. It does not reset. */
    offences?: number;
    /** Deals actually closed with this holder. The other half of a relationship. */
    deals?: number;
    /** The month of the last thing that happened between you, for the panel. */
    lastM?: number;
}
export declare function relOf(s: GameState, id: string): HolderRel;
export interface HolderTemper {
    memory: number;
    attachment: number;
}
export declare const KIND_TEMPER: Record<SellerKind, HolderTemper>;
export declare function holderTemper(h: Pick<Holder, "kind">): HolderTemper;
/** Shared copy for every acquire door that reads holder memory. */
export declare function coldRefuseMsg(held: Holder): string;
/** Named holder of this deed who is refusing you today, or null. */
export declare function coldOnDeed(s: GameState, parcels: ParcelTable, bbl: string): Holder | null;
/**
 * Hang up every open conversation with this holder across their book.
 *
 * An insult on one corner used to leave live asks and open talks on their
 * other deeds — so you could still buyOffMarket / acceptCounter elsewhere
 * while the register said they would not take your call. A family that has
 * just been lowballed does not carefully keep that opinion filed under one
 * address. Signed contracts (`talks.agreed`) stand; everything else dies.
 */
export declare function hangUpWithHolder(s: GameState, parcels: ParcelTable, id: string): void;
/**
 * AN OFFENCE AGAINST A HOLDER IS AN OFFENCE AGAINST EVERY DEED THEY OWN.
 *
 * This is the whole point of the register. `shutDoor` in actions.ts closes one
 * conversation about one building; a family that has just been lowballed does
 * not carefully keep that opinion filed under the address. The cold period runs
 * on the HOLDER, every approach to any of their buildings reads it, and it
 * hardens with repetition — the second insult costs half again as long as the
 * first, because by then they have a view about you rather than about an offer.
 *
 * Pass `parcels` so the hang-up reaches every live conversation in their book;
 * tests that only assert the cold clock may omit it.
 */
export declare function offend(s: GameState, id: string, months: number, parcels?: ParcelTable): void;
/** ...and a deal closed is the other half. A holder who has sold to you before
 *  answers the phone, which is most of what a track record is worth in this
 *  business. */
export declare function credit(s: GameState, id: string): void;
/**
 * HOW A HOLDER FEELS ABOUT YOU, as a multiplier on their willingness to talk.
 * Above 1 means harder. A history of clean closings is worth about as much as
 * a single insult costs, which is the honest exchange rate: it takes several
 * good deals to undo one bad conversation and everybody in the business knows
 * it.
 */
export declare function relMult(s: GameState, id: string): number;
/** Are they refusing to take your call at all today? */
export declare function isCold(s: GameState, id: string): boolean;
/** One line for the panel: where you stand with these people. */
export declare function standingWith(s: GameState, id: string): string;
/**
 * One month of the register's own exits, which `refreshListings` lists on
 * the seller's terms. Only the pending rumours of an older save are left
 * here (one a month, as they were); the holders' events are holderEvents.ts
 * tickHolderLives. No RNG.
 */
export declare function tickHolders(s: GameState, parcels: ParcelTable): {
    bbls: string[];
    distress: boolean;
    kind?: string;
};
