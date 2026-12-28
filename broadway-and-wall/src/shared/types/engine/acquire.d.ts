import { DEPOSIT_PCT } from "@/shared/acquire";
export { DEPOSIT_PCT };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Listing, Negotiation, PartyRef, SellerKind } from "./types";
/** The words for a kind of seller (no numbers: step 10.24b). */
export declare const sellerText: (k: SellerKind) => {
    label: string;
    blurb: string;
    holds: string;
};
/**
 * WHO HOLDS THE NINE BUILDINGS IN TEN THAT BELONG TO NOBODY YOU HAVE HEARD OF.
 *
 * A dozen named firms own a few hundred lots between them; the rest of the city
 * belongs to people with no press release, and for those the game's only answer
 * was a hash. The hash was worse than no answer, because it folded the listing
 * month in "so the same parcel keeps the same seller while it is up" — which
 * meant the owner of four lots in five CHANGED the month the building came to
 * market, and changed again if it was pulled and relisted. Who holds a building
 * is a fact about the building. The listing is something that happens to it.
 *
 * So the archetype is read off the record instead, the way a broker reads it
 * before he picks the phone up. Nobody's family owns half a million feet; a
 * building finished in the last fifteen years is still owned by whoever built
 * it; a walk-up put up in 1912 on a 2,400-foot lot is somebody's grandfather's
 * building, and whether that is the family or the family's executors is the one
 * question the hash is still good for.
 *
 * Nothing is written down — it is derived on read, so it survives a reload with
 * no save-format change — and it is read against today's calendar, so a
 * building that was still the developer's in 2000 has passed into somebody's
 * long hold by 2030. Measured across both towns that reassigns about a fifth of
 * the city over thirty years, which is roughly the turnover a real block has.
 *
 * What it costs you is nearly nothing in aggregate and a great deal per
 * building: the mean floor across every lot moves from 0.920 of the ask to
 * 0.914 in New Alden and from 0.921 to 0.916 in Kestrel Point, while the towers
 * get materially harder to buy and the old walk-ups get easier — which is the
 * entire point of knowing who you are talking to.
 */
export declare function anonymousOwner(rec: ParcelRecord | null, month: number, r: number): SellerKind;
/** Who owns this building — a fact about the building, not about the listing. */
export declare function sellerOf(s: GameState, parcels: ParcelTable, bbl: string): {
    kind: SellerKind;
    name: string;
    holderId?: string;
};
/** One month of a live negotiation. */
export declare function tickTalks(s: GameState, parcels: ParcelTable): void;
/**
 * BUYING, AS A CONVERSATION.
 *
 * The old model was a single roll. You named a price, an unseen seller rolled
 * against it, and a refusal printed a line of news and left you exactly where
 * you started — no counter, no number to read, no way to tell whether you were
 * two per cent away or forty. The most skill-intensive thing in this business
 * was a slot machine with a percentage on it.
 *
 * This is the same trade with the counterparty put back in the room. Every
 * seller has a RESERVATION: what they will actually take today, which is their
 * floor against appraisal, moved by who they are, what the market is doing,
 * and whether they are distressed. You cannot see it. What you can see is
 * their number, your number, how far apart they are, and how much patience is
 * left — which is precisely what you can see across a real table.
 *
 * Offer inside the reservation and it is done. Offer close and they come back
 * with a number of their own, and the gap narrows each round because both
 * sides are converging on a deal they both want. Offer far below it and they
 * tell you where they are and stop moving. Run out of rounds and the next word
 * is final.
 */
/**
 * How many insults the street still remembers. Three years' memory, because a
 * reputation heals the way it was earned — slowly.
 */
export declare function recentLowballs(s: GameState): number;
/**
 * WITHIN TEN PER CENT OF THE ASK IS NEVER AN INSULT. [S: the owner, on how
 * sellers take offers in practice — "you should never insult anyone by
 * offering 10% or less off their asking price, I mean in real life that
 * wouldn't be insulting" (2026-11-18).] Where offence starts below that
 * depends on who is selling and how they stand — a proud owner, a distressed
 * one, a lender, a firm whose floor a rival's bid has lifted over its own ask
 * (the reservation) — but an offer at ninety per cent of
 * the published number or better is a negotiation, whoever it is put to: the
 * published ask is the seller's own opening, and an offer that close to it is
 * an answer, not a slight.
 */
export declare const NEVER_INSULTING_SHARE = 0.9;
/** Who is selling a listed deed, as a party (its name and kind are sellerOf's). */
export declare function sellerParty(s: GameState, parcels: ParcelTable, li: Listing): PartyRef;
/** The seller's last month on the tape: a listing lives while its expiry is ahead of the month (sim.ts refreshListings). */
export declare const lastMonthOf: (s: GameState, li: Pick<Listing, "expiresM">) => number;
/**
 * THE TALKS THE SCREENS READ, written from the negotiation: your standing
 * offer and theirs, how many offers you have made, the months the seller has
 * left (its rounds), and whether its last word was its final. Mutates `s`.
 */
export declare function mirrorTalk(s: GameState, n: Negotiation, seller: {
    kind: SellerKind;
    name: string;
}, note?: string): void;
/**
 * TALKS IN FLIGHT FROM A SAVE MADE BEFORE THE PROTOCOL (design §2): each open
 * Talks becomes a negotiation with the offers it records — the listing's
 * ask, your last offer and their last counter — and the seller's line runs
 * from the higher of its ask and that counter, so nothing it said is
 * withdrawn. Idempotent. Mutates `s`.
 */
export declare function ensureNegs(s: GameState, parcels: ParcelTable): void;
/**
 * A SAVE'S TALKS, MADE WHOLE (step 5 PR12a): JSON writes Infinity as null,
 * so an approached owner's open-ended clock (T = Infinity) comes back from an
 * exported save as null, and every talk would expire at its first month. The
 * firms' cold-holder memory (`coldHolders`) went with the insult it
 * remembered: the owner prices a buyer, it does not refuse one. Idempotent;
 * saves.ts migrateSaveState calls it on every load. Mutates `s`.
 */
export declare function migrateNegs(s: GameState): void;
/**
 * WHAT THE SELLER OF A LISTING WOULD TAKE FROM YOU THIS MONTH (step 5 PR6):
 * the next ask on its line to you — the talk you have open, or a new one from
 * today's posted ask — and in its last month its walk-away max(F, O + tick).
 * The same answer negotiate gives, read without making an offer: a sealed bid
 * at the ask (actions.ts buyListing) is decided on it. `O` is the best
 * standing offer a firm in talks on the deed has made this month
 * (firmDeals.ts standingTop) unless the caller names it. Read only.
 */
export declare function sellerNeeds(s: GameState, parcels: ParcelTable, li: Listing, rec: ParcelRecord, O?: number): {
    need: number;
    final: boolean;
};
export declare function negotiate(s: GameState, parcels: ParcelTable, bbl: string, price: number, finalOffer?: boolean): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Take the number on the table: the seller's standing counter. Also a handshake, not a closing. */
export declare function acceptCounter(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** How long a contract holds while you go and find the money. */
export declare const CLOSE_WINDOW_M = 3;
/**
 * AN AGREED NUMBER OFF MARKET HOLDS AS LONG AS A CONTRACT DOES (owner,
 * 2026-12-01: "if you don't execute that deal within 3 months it should go
 * away, currently it's like you tie it up for 2 years"). The owner's number
 * stood six months from the first call, and the conversation itself never
 * ended: any approach, however old, kept the building out of the inbound
 * pitches. A number named or
 * agreed is good for the contract's own window (CLOSE_WINDOW_M) from the month
 * it was named; after that the building is anybody's again. A refusal keeps
 * its own memory (coldUntilM), which only stops you calling again.
 */
export declare function approachLive(a: {
    q: number;
    refused: boolean;
    ask?: number;
    askM?: number;
    reserve?: number;
} | undefined, month: number): boolean;
/**
 * The last month an owner's number (or an open "make me an offer") is good:
 * the one date every screen prints and the month after which sim.ts drops the
 * record. The record used to outlive the number by nine months (it lapsed at
 * q + APPROACH_LIFE_M, the number at CLOSE_WINDOW_M), so a building sat on the
 * desk showing a price whose only answer was "That price has expired" and an
 * owner you could not ring again: one quantity, two answers.
 */
export declare function approachLastM(a: {
    q: number;
    askM?: number;
}): number;
/** auction.ts exports a DEPOSIT_PCT of its own, so the engine bundle keeps neither: this one under a name of its own (tools/rs-tables.mjs). */
export declare const PSA_DEPOSIT_PCT = 0.015;
/**
 * A DEAD DEAL IS AN EXPENSE, NOT AN ACQUISITION.
 *
 * When the seller keeps the earnest money there is no cash movement left to
 * make — it went at the handshake — but the entry sitting in `bought` is now a
 * lie: the acquisitions line would carry the price of a building that never
 * arrived, and the player reading their own books would find $0.29M of
 * purchases against no deed. So it is reclassified where the business puts it,
 * under dead deal costs in firm overhead, which is what a forfeited deposit
 * actually is. Both legs net to zero, so the conservation identity does not
 * move; only the story the P&L tells does.
 */
/**
 * A CONTRACT ON A BUILDING THE SELLER CAN NO LONGER DELIVER IS VOID. Any route
 * that takes a listed building off the market while a buyer is under contract
 * on it — a civic taking, a receiver's auction, a note enforced, a portfolio
 * trade — is the seller's failure to convey, not the buyer's to fund: the
 * contract ends and the earnest money comes back (off `bought`, the line it
 * went out on). An unagreed negotiation on a building that has gone simply
 * ends. Off-market contracts have no listing to lose and are left alone.
 * Mutates `s`.
 */
export declare function reconcileContracts(s: GameState, parcels: ParcelTable): void;
/** End a negotiation or contract the seller cannot honour, refunding any earnest money. Mutates `s`. */
export declare function voidContract(s: GameState, _parcels: ParcelTable, bbl: string, why: string): void;
/** Months of contracts the street remembers (the design's trailing 60). */
export declare const PSA_TAPE_M = 60;
/**
 * Put a closed or failed contract on the street's tape (GameState.psaTape)
 * and on its buyer's record (GameState.buyerRecord). `who` is the buyer's
 * party key: "player", or "firm:<id>". Mutates `s`.
 */
export declare function notePsa(s: GameState, who: string, failed: boolean): void;
/**
 * A SELLER'S CONCESSION, ON THE STREET'S MEMORY OF IT (step 9.09): a deal
 * struck at `price` against the seller's opening ask `ask0` adds
 * ln(ask0 / price) to the seller's record (its party key: "player",
 * "firm:<id>", "holder:<id>"). Nothing for a price at or over the ask (no
 * concession) or a missing ask. Mutates `s`.
 */
export declare function noteConcession(s: GameState, seller: string, ask0: number, price: number): void;
/** Whose record a seller's concession goes on: the firm that holds the deed, else its named holder, else the street at large. */
export declare function sellerKeyOf(s: GameState, parcels: ParcelTable, bbl: string): string;
/**
 * WHAT A BUYER READS OF A SELLER'S ROOM (step 9.09): the seller's mean
 * concession ĉ = Z·c̄_seller + (1 − Z)·c̄_street, its credibility
 * Z = n / (n + k̂) with k̂ the Bühlmann-Straub constant measured across every
 * seller on the street's record (credibility.ts credibilityKSums) [S:
 * Bühlmann & Straub 1970]. `c` is undefined while the street has no
 * concession on record; Z is 0 for a seller with none of its own. Feeds only
 * the buyer's opening (its read R̂ of the floor and the spread of that read);
 * it never moves the buyer's own bound. Cached until the record next changes (noteConcession). Read only.
 */
export declare function concessionRead(s: GameState, seller: string): {
    c: number | undefined;
    Z: number;
};
/**
 * WHERE THIS SELLER IS HEADING, AS THE STREET READS IT (playtest 2026-12-07:
 * the buy file opened at the ask less 6%, a number no model chose, while every
 * seller in town countered at full ask). The same read a firm on the street
 * makes before it bids (firmDeals.ts, its read of the seller's line): the
 * seller's asks fall on a straight line from its opening to its target by its
 * deadline (negotiation.ts askAt, readLine); before the seller has said a
 * word, the target is the opening less the concession this seller (and, by
 * credibility, the street) has given off its asks before (concessionRead:
 * Bühlmann-Straub). With no concession on record anywhere, the ask itself.
 * One counter in your own talk caps the read; the seller's counters in two different
 * months, or its last month's, show its pace and fix the line. Read only.
 */
export declare function settleRead(s: GameState, parcels: ParcelTable, bbl: string): {
    /** the price the seller's line is read to reach by its last month */
    G: number;
    /** the likely range of that price: the spread of the concessions on record until the seller's pace is known, then G alone */
    lo: number;
    hi: number;
    /** there is something to read: a pace, or a range off the record that this seller is not already under */
    known: boolean;
    /** the seller's own counters show its pace, or it is in its last month */
    paced: boolean;
    A0: number;
    T: number;
    /** the concession read off the record (log of ask over price) and its credibility; undefined with no record */
    c: number | undefined;
    Z: number;
    /** the seller has spoken in your talk: G is no more than its counter */
    fromWord: boolean;
} | null;
/**
 * A BUYER'S CHANCE OF FAILING TO CLOSE, AS THE STREET READS IT (step 5 PR8;
 * design §3.7): Laplace's rule of succession with a prior of two contracts
 * centred on the street's own fail rate r̄,
 *
 *     p = (failed + 2 r̄) / (signed + 2).
 *
 * A buyer with no record reads as the street; each contract moves it toward
 * the buyer's own history. [S: Laplace's rule of succession, generalised to
 * a prior centred on the population rate.] Read only.
 */
export declare function pFail(s: GameState, who: string): number;
/**
 * HOW MUCH THE STREET WOULD RATHER DEAL WITH YOU THAN WITH THE STREET: your
 * chance of closing over the street's, capped at one. A broker deciding whose
 * afternoon gets a call, and a buyer deciding whether to take yours, both
 * read it; a buyer with no record reads as the street (one). Read only.
 */
export declare function closeOdds(s: GameState, who?: string): number;
/**
 * THE STREET'S FAIL RATE: the share of contracts signed in the trailing
 * window that failed to close; zero on a tape with none.
 */
export declare function psaFailRate(s: GameState): {
    n: number;
    failed: number;
    rate: number;
};
/**
 * The handshake. A price is a price and the building comes off everybody
 * else's tape, but nothing has moved: no deed, no cash, no loan. What you have
 * is three months and an obligation.
 */
/**
 * Put a price under contract with hard earnest money. Used by listed
 * negotiations and by an accepted blind off-market bid — same instrument.
 */
export declare function strikeDeal(next: GameState, parcels: ParcelTable, bbl: string, px: number, seller: {
    kind: SellerKind;
    name: string;
}, address: string, opts?: {
    offMarket?: boolean;
}): {
    s: GameState;
    err?: string;
};
/**
 * FUND IT. The second half of buying a building, and now a decision of its
 * own: which desk, how much leverage, and what that does to the coverage and
 * the cheque you write. The price is already settled and cannot move here.
 */
export declare function closeDeal(s: GameState, parcels: ParcelTable, bbl: string, product: string, lev: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Leave the table. */
export declare function walkAway(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    msg?: string;
};
