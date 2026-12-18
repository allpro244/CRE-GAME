import type { Negotiation, NegOffer, PartyRef } from "./types";
/**
 * δ, ONE PRICE TICK. The least by which one bid beats another: the engine
 * settles negotiated prices to the thousand dollars (actions.ts buyListing,
 * `Math.round(x / 1000) * 1000`), so a bid one tick over another is the
 * smallest bid that is better. [D: the engine's own rounding]
 */
export declare const PRICE_TICK = 1000;
/** A price on the tick, rounded up: a seller's ask is never rounded under its own line. */
export declare const tickUp: (x: number) => number;
/** A price on the tick, rounded down: a buyer's bid is never rounded over its own line. */
export declare const tickDown: (x: number) => number;
import { partyKey, negId } from "@/shared/negotiation";
export { partyKey, negId };
/** The offer a side has standing: its last one (§39 — a counter withdraws the earlier offer). */
export declare function standing(n: Pick<Negotiation, "offers">, by: NegOffer["by"]): NegOffer | null;
/**
 * A SIDE MAKES AN OFFER. One per side per month: the round. Returns the
 * negotiation with the offer appended (the record is append-only; the last
 * offer per side is the one that stands), or the reason it cannot.
 */
export declare function postOffer(n: Negotiation, o: NegOffer): {
    ok: true;
    neg: Negotiation;
} | {
    ok: false;
    why: "closed" | "same-month" | "not-a-price";
};
/** L* = max(F, O + δ): the floor, or the best OTHER standing bid plus a tick. */
export declare function sellerWalkAway(F: number, O?: number | null): number;
/** G = max(L*, ρ): the seller does not post below its walk-away or below what it believes the market pays. */
export declare function sellerTarget(L: number, rho: number): number;
/**
 * THE SELLER'S POSTED ASK IN MONTH t: a straight line from A0 at t0 (the
 * listing's month, not the month a buyer turned up: a buyer arriving late
 * gets the ask the listing has reached) to G at T. Before t0 it is A0; from
 * T on it is G. A seller with no deadline (T = Infinity: an owner who was
 * approached) holds A0. On the tick, rounded up.
 */
export declare function askAt(A0: number, G: number, t0: number, T: number, t: number): number;
/** What a seller knows of itself. Private: none of it reaches the other side. */
export interface SellerBook {
    /** the posted opening ask, and the listing's month and the seller's deadline */
    A0: number;
    t0: number;
    T: number;
    /** its floor (holderFloor.ts, or a firm's own keep value) */
    F: number;
    /** its read of market value: the price it believes the market pays */
    rho: number;
}
/** A buyer's standing offer as the seller weighs it. */
export interface StandingBid {
    /** the negotiation it stands in */
    id: string;
    price: number;
    /** the chance this buyer fails to close if signed (memory; 0 until it has a record) */
    pFail?: number;
    /** what the seller keeps if it fails */
    deposit?: number;
    /** the seller's own standing counter to this buyer, if any: never withdrawn by a higher one */
    counter?: number | null;
    /**
     * The seller's line to THIS buyer, when it is not the book's: each buyer's
     * talk runs from the ask it met when it opened (its own t0) and from its own
     * walk-away max(F, O) when a rival's bid has gone over that ask (A0). The
     * player's talk has always run so (acquire.ts talkOn, negotiate); a firm's
     * talk on the tape runs the same (firmDeals.ts reviewTape).
     */
    line?: {
        A0: number;
        t0: number;
    };
}
export type SellerMove = {
    kind: "accept";
    id: string;
    price: number;
} | {
    kind: "counter";
    id: string;
    price: number;
    final: boolean;
};
/**
 * WHAT A BID IS WORTH TO THE SELLER: the price if it closes; if it fails,
 * the deposit kept and the building back, worth its floor F to the seller
 * (the keep-equivalent). EV(b) = (1 - p) b + p (deposit + F). With no record
 * p = 0 and a bid is worth its price. (The design writes the fallback as the
 * next ask A(t+1); a failure surfaces months later, at the close, when the
 * seller's line has moved on, so the floor is the value it is sure of. It
 * matters from PR8, when buyers have records.)
 */
export declare function bidEV(price: number, pFail: number, deposit: number, F: number): number;
/**
 * THE SELLER'S ANSWER IN MONTH t, to every buyer at once (one review a
 * month). The best bid by expected value is accepted when it reaches the
 * seller's next ask to that buyer — or, in the last month, its walk-away.
 * Every other buyer is countered with the next ask, never above the counter
 * that buyer already holds (no reneging), marked final in the last month
 * before the deadline. Past the deadline nothing is said: the talk has
 * expired and the seller keeps the building.
 *
 * Each buyer's walk-away carries the best OTHER bid (O), so the leader is
 * pushed past the second bid by a tick: an English auction's outcome, from
 * the alternating protocol.
 */
export declare function sellerAnswer(book: SellerBook, t: number, bids: StandingBid[]): {
    moves: SellerMove[];
    expired: boolean;
};
/** An owner's answer to one standing offer on a deed it has not listed. */
export type OwnerMove = {
    kind: "accept";
    id: string;
    price: number;
}
/** its ask stands; it never rises (an owner with no deadline holds A0) */
 | {
    kind: "hold";
    id: string;
    price: number;
}
/** offer mode: within one room of its floor, it names its number */
 | {
    kind: "name";
    id: string;
    price: number;
}
/** offer mode: further under, nothing said */
 | {
    kind: "decline";
    id: string;
};
/**
 * One buyer's standing offer as an approached owner weighs it. `F`, `ask`
 * and `nameAt` default to the owner's (`ownerAnswer`'s first argument); a
 * buyer whose own assemblage moves the owner's number (actions.ts
 * assemblagePressure: the holdout is buyer-specific) carries its own.
 */
export interface OwnerBid extends StandingBid {
    F?: number;
    ask?: number | null;
    nameAt?: number;
}
/**
 * THE APPROACHED OWNER'S ANSWER (the player's rule, step 5 PR10; actions.ts
 * submitBlindBid and counterOffMarket): an owner with no deadline takes the
 * best standing offer by what it is worth to it (bidEV) when that reaches its
 * floor, every other offer it holds, and `cover` — a standing offer it holds
 * but does not decide here (the player's live bid, decided on the player's
 * own path): L* = max(F, O), the protocol's walk-away with no line to concede
 * on (T = Infinity, askAt holds A0). Every other offer hears the owner's ask
 * if it quoted one; an owner taking offers names its number to an offer
 * within one room of its floor (OWNER_ROOM: the narrowest opening an owner
 * who quotes makes) and says nothing to one further under. It never walks
 * for a low offer: there is no "ends". Pure.
 */
export declare function ownerAnswer(o: {
    F: number;
    ask: number | null;
    nameAt: number;
    room: number;
    cover?: number;
}, bids: OwnerBid[]): OwnerMove[];
/**
 * BEST AND FINAL ON THE PLAYER'S OWN SALE (actions.ts bestAndFinal; it was
 * propmarket.ts finalRound, moved here unchanged in step 5 PR12b when the
 * town's tape went onto the alternating protocol). The seller tells its top
 * bidders there is a number to beat and takes one more from each. The
 * finalists play each other: each goes as far as it must to stay ahead and no
 * further, never past its own walk-away (the lower of its number and what it
 * can fund). So the finalist with the best walk-away ends at the most any
 * other bidder in the room would pay — a rival finalist's walk-away, a
 * standing bid's price (the cover) — and never under its own sealed bid; a
 * lone bidder has nobody to beat and stands (the lone-bidder bluff a seller
 * cannot run). A finalist at its walk-away stands; only one that can no
 * longer close at its own number (walk < price) withdraws. `finalists` is how
 * many the seller goes back to: the top three [K: the player's call, flagged;
 * a later PR can make it the player's input]. `player` marks a player's
 * entry: at an equal price and walk-away the firm leads. Pure: no draw, no state.
 */
export declare function deadlineRound<T extends {
    price: number;
    walk: number;
    dropped?: boolean;
    player?: boolean;
    finalist?: boolean;
}>(xs: T[], finalists?: number): T[];
/** What a firm knows of itself as a buyer. Private. */
export interface BuyerBook {
    /** its limit: the best plan's value (plans.ts firmLimit), and its read of market value (a record; the line does not read it) */
    W: number;
    rhoF: number;
    /** its opening and the month it opened, and its private horizon (its next commitment, or its fund's end) */
    b0: number;
    t0: number;
    Tb: number;
    /**
     * its final offer: what it offers at its horizon (default W). The best
     * take-it-or-leave-it offer against its read of the seller's walk-away is
     * the posted-price optimum (postedOpening; Riley & Zeckhauser 1983, Myerson
     * 1981), under W: a firm that offers W itself gives the seller all the
     * surplus. Its acceptance still reaches up to W (buyerAnswer).
     */
    top?: number;
    /** the monthly hazard that the deed is gone (tapeHazard): the class's pace, read when nobody else is in the room */
    h: number;
    /**
     * THE ROOM (2026-12-05): how many other buyers are in talks on the deed this
     * month — the count the broker gives every bidder (the desk's "firms in
     * talks", the player's talk counted), never their numbers. With a rival in
     * the room the chance the deed is still there next month is the chance
     * none of them takes the ask first (roomStill), not the class's pace.
     */
    rivals?: number;
    /**
     * ITS READ OF THE SELLER'S FLOOR (R̂, with the read's spread σ): with it,
     * waiting is worth only the chance the seller takes its next bid (a seller
     * who stands still is read as standing near its floor). Without it the
     * seller's line is public (a listing's) and the read is not needed.
     */
    seller?: {
        Rhat: number;
        sigma: number;
    };
    /**
     * THE PLACE'S OTHER USE (2026-12-05): the surplus, $, of the best pursuit
     * the firm let go this month for want of a place on its team (its own
     * pipeline). A talk whose expected gain from waiting is under it is worth
     * less than the place it holds, and the firm walks for the pursuit.
     */
    alt?: number;
    /** the seller's word is final (its own deadline): a credible floor, so a final offer under it only loses the deed */
    final?: boolean;
    /**
     * ITS READ OF THE SELLER'S LINE (2026-12-05), on a listing: where the
     * seller's asks are heading, read off the seller's own words (readLine).
     * With it, waiting is worth the best point ahead on that line, not the
     * chance the seller takes the buyer's own next bid (waitOnLine).
     */
    line?: SellerLineRead;
}
/**
 * A BUYER'S READ OF A SELLER'S LINE: its start (A0 at t0), its public last
 * month T, and the target Ĝ the buyer infers it is heading for.
 */
export interface SellerLineRead {
    A0: number;
    t0: number;
    T: number;
    G: number;
}
/**
 * READING THE SELLER FROM ITS CONCESSIONS (2026-12-05). The seller's asks
 * fall on a straight line from its opening to its target by its deadline
 * (askAt; Faratin, Sierra & Jennings 1998, β = 1), and the opening, the
 * line's start and the deadline are public (negView: A0, t0, T). One word
 * of the seller's, its counter `c` posted in month m for month m + 1, then
 * fixes the target: c = Ĝ + (A0 − Ĝ)(1 − f), f = (m + 1 − t0)/(T − t0), so
 * Ĝ = (c − A0 (1 − f)) / f [D: the line's own equation solved for its end].
 * A seller who has not moved reads as at its target (Ĝ = c: Cramton 1992,
 * delay and the size of concessions signal the seller's reservation). With
 * no word yet, `prior`: the street's record of this seller's concessions
 * (acquire.ts concessionRead). Never over the word itself, never under zero.
 * Pure.
 */
export declare function readLine(A0: number, t0: number, T: number, c: number | null, m: number, prior: number): SellerLineRead;
/** The seller's ask in month x as the buyer projects it on its read of the line, never over the word it stands on (`a`). */
export declare function lineAt(l: SellerLineRead, a: number, x: number): number;
/**
 * WHAT WAITING IS WORTH ON THE SELLER'S LINE (2026-12-05). A buyer that
 * does not take the ask today can take the seller's ask in a later month,
 * if the deed is still there: the value of waiting is the best of
 * S(k)·(W − a_k) over the months ahead to the seller's deadline, a_k the
 * projected ask (lineAt) and S(k) the chance the deed is still there in k
 * months — with rivals in the room the chance none of their numbers reaches
 * a_k (roomStill: their numbers stay where they are, so the lower the ask
 * the likelier one of them takes it), else the class's pace, e^{-hk}. Past
 * the buyer's own horizon it takes only an ask inside its final offer. The
 * optimal-stopping rule against a falling price with a hazard of losing the
 * good (the reservation-price rule of search theory: McCall 1970; for a
 * deadline, Ma & Manove 1993). It replaced κ p (W − b(t+1)) on a public
 * line, which read p = 1 — the seller taking the buyer's own next bid, a
 * bid under the seller's own line — so a buyer whose number covered the ask
 * waited for a concession the seller was not going to make. Pure.
 */
export declare function waitOnLine(bk: Pick<BuyerBook, "W" | "h" | "rivals" | "Tb" | "top" | "line">, t: number, a: number): number;
/**
 * THE FIRM'S BID IN MONTH t: a straight line from b0 at t0 to its final
 * offer at its horizon Tb (`top`, never over W), on the tick, rounded down:
 * the linear time-dependent tactic from the opening to the agent's limit by
 * its deadline (Faratin, Sierra & Jennings 1998 §4.2.1), the limit being the
 * best final offer it would make. Its patience is its horizon: a firm with
 * longer to buy concedes more slowly and keeps more of the surplus, as in
 * bargaining with deadlines (Fershtman & Seidmann 1993; Ma & Manove 1993).
 * It is no longer capped at the appraisal (2026-12-05: a firm's offers come
 * from its own underwriting and its read of the seller, never from the
 * game's mark; the cap held every firm's line at the same appraisal whatever
 * its number, so the price told nothing of the buyer). ρ_f stays on the book
 * as a record.
 */
export declare function bidAt(bk: Pick<BuyerBook, "W" | "b0" | "t0" | "Tb" | "top">, t: number): number;
/** κ = e^{-h}: the chance the deed is still there next month. */
export declare const stillThere: (h: number) => number;
/**
 * κ IN A ROOM WITH m OTHER BUYERS against an ask a: the chance none of them
 * takes it before next month. A buyer whose number clears a posted ask with
 * rivals present takes it (Riley & Zeckhauser 1983: haggling pays only
 * against a seller with no other buyer; Bulow & Klemperer 1996: one more
 * bidder is worth more to a seller than any bargaining skill), so a rival
 * takes the ask when its own number reaches it. The firm reads each rival's
 * number as its own W with the spread of two independent valuations,
 * σ√2 (VALUATION_SD each: the rival's error and its own) [D]:
 * P(a rival's number ≥ a) = Φ(ln(W/a) / σ√2), and κ = (1 − P)^m.
 */
export declare function roomStill(W: number, a: number, m: number, sigma?: number): number;
/** κ for a book against an ask a: the room's own competition when there is any, else the class's tape pace. */
export declare const keptFor: (bk: Pick<BuyerBook, "W" | "h" | "rivals">, a: number) => number;
export type BuyerMove = {
    kind: "accept";
    price: number;
} | {
    kind: "counter";
    price: number;
    final?: boolean;
} | {
    kind: "walk";
    why: "past-limit" | "pursuit";
};
/**
 * THE FIRM'S ANSWER TO AN ASK a IN MONTH t. Accept when the ask is inside
 * its next bid, or when the surplus of taking it now is at least what
 * waiting a month is worth: W - a >= κ p (W - b(t+1)), κ the chance the
 * deed is still there next month (keptFor: the room's rivals, else the
 * class's pace) and p the chance the seller takes b(t+1) then (its read of
 * the seller's floor, when it holds one; 1 on a public line).
 *
 * WHEN WAITING IS WORTH LESS THAN THE PLACE (2026-12-05): a talk holds a
 * place on the firm's team; when what waiting is worth, κ p (W - b(t+1)), is
 * under the surplus of the pursuit it let go for want of that place
 * (`alt`), it walks for that pursuit. Countering is not free to a seller
 * whose buyer has somewhere better to be.
 *
 * AT ITS HORIZON IT MAKES ITS FINAL OFFER, NOT ITS LIMIT (2026-12-05): its
 * deadline is its own and private, and on it the firm does not concede to
 * W — that would hand a seller who reads the deadline the whole surplus
 * (Raiffa 1982: a known deadline is the other side's lever; Roth, Murnighan
 * & Schoumaker 1988: agreements bunch at the deadline, and so do
 * disagreements). It takes an ask inside its final offer (`top`), or a
 * seller's final word inside W (the seller's own deadline: its word is its
 * floor, and refusing it only loses the deed); otherwise it stands at its
 * final offer, marked final. Past W it walks.
 */
export declare function buyerAnswer(bk: BuyerBook, t: number, a: number, pursuit?: boolean): BuyerMove;
/** Φ, the standard normal CDF (erf by Abramowitz & Stegun 7.1.26, |error| < 1.5e-7). */
export declare function normCdf(z: number): number;
/**
 * THE OPENING WITH NO POSTED ASK: the price that maximises the buyer's
 * expected surplus against its read of the seller's floor, believed
 * lognormal around R̂ with the spread of a firm's own valuation error
 * (VALUATION_SD): b0 = argmax_b (W - b) Φ((ln b - ln R̂) / σ), the
 * posted-price optimum (Riley & Zeckhauser 1983; Myerson 1981). Found on the
 * first-order condition (W - b) φ(z) = b σ Φ(z) by bisection in ln b; the
 * objective is log-concave, so the root is the one maximum. Below W always.
 */
export declare function postedOpening(W: number, Rhat: number, sigma?: number): number;
/**
 * h, THE MONTHLY HAZARD THAT A LISTED DEED SELLS: the class's sales a month
 * over the last twelve months, over its live listings — the inverse of
 * months of supply (NAR's months-of-supply definition) [S]. A class with no
 * sales or no listings reads the whole town's; a town with none reads zero,
 * which makes κ = 1: with no evidence the deed will go, waiting costs nothing
 * but time, and the firm concedes on its own line to its horizon.
 * (holderFloor.ts in step 5 PR2 reads the same pace; when both have landed
 * they share one function.)
 */
export declare function tapeHazard(comps: readonly {
    m: number;
    cls: string;
}[], listingClasses: readonly string[], k: string, month: number): number;
/** What either side and the screen see of a negotiation: offers, clock and state. Never `priv`. */
export interface NegView {
    id: string;
    bbl: string;
    via: Negotiation["via"];
    buyer: PartyRef;
    seller: PartyRef;
    openedM: number;
    t0: number;
    T: number;
    clock: Negotiation["clock"];
    /** the posted opening ask */
    A0: number;
    offers: NegOffer[];
    state: Negotiation["state"];
    /** the seller's standing ask and the buyer's standing offer, if any */
    ask: number | null;
    bid: number | null;
    /** months until the seller's deadline (null when it has none) */
    monthsLeft: number | null;
    /** the last seller offer was its final one */
    final: boolean;
    psa?: Negotiation["psa"];
}
/** The public face of a negotiation, built from its public fields alone. */
export declare function negView(n: Negotiation, month: number): NegView;
