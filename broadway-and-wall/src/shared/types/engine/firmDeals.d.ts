import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Listing, Negotiation, NegOffer, Rival } from "./types";
import { type BuyerBook, type StandingBid, type SellerLineRead } from "./negotiation";
import { type Bid } from "./propmarket";
/**
 * HOW LONG A FIRM CHASES ONE DEAL — its private horizon Tb (the competitor
 * rebuild, step 5 §3.6). A closed-end fund buys only until its investment
 * period ends (firmMind Horizon investEndM). Every firm plans its buying by
 * the year — its acquisitions team is held to a year's count of deals
 * (rivals.ts dealsPerYear / Rival.team) — and a deal it chases is one of the
 * deals left in that count.
 *
 * ITS OWN DEPLOYMENT CALENDAR, NOT A PUBLIC YEAR (2026-12-05). The horizon
 * was its first number plus twelve months for every firm: public and
 * identical, so a seller could wait for it to the month and collect the
 * firm's limit (red team: the ratchet bot). Now it is the months its team's
 * year has left at its own pace: the deals left in its rolling count over its
 * closing rate, 12 × left / N (rivals.ts yearLeft) [D: the time its team
 * takes to close what its count still allows; a firm with one deal left of
 * six will have filled that place from its pipeline within two months, so a
 * talk that runs longer is replanned against the next year's count]. It is
 * re-read every month from the firm's own book (its closings and the deals in
 * hand), so it moves as the firm deals elsewhere, and it is private: the
 * player sees a firm's closings on the tape, not its count. At least a month
 * (a talk is answered once a month), never past CHASE_M (the period of the
 * count). A firm held to no sheet (a builder, its development team's pace)
 * keeps the year.
 */
export declare const CHASE_M = 12;
export declare function chaseHorizon(s: GameState, r: Rival): number;
export declare function chaseEnds(s: GameState, r: Rival, t0: number): number;
/**
 * HOW MANY TALKS A FIRM'S TEAM CAN CARRY AT ONCE (2026-12-04). Every firm in
 * the room of a listing opened a talk on it and kept it to its horizon, so a
 * one-professional firm (6.5 closes a year, two deals at once) held 130-250
 * open negotiations, nearly every listing in town, and the town 2,300-3,500
 * at once on 110-160 listings (seed 7777, months 1-24): fifteen firms in
 * talks on each listing, against the 6.5 bids a marketed property draws
 * (propmarket.ts, Kallberg, Liu & Nowak [S~]).
 *
 * A team makes an offer on OFFERS_PER_LOOK of the L opportunities it looks at
 * in a month [S: GKM 2016 Table 19], and keeps a talk open at most until its
 * horizon, CHASE_M months from its first number (chaseEnds) [D]. By Little's
 * law the talks it carries are the offers it starts a month times the months
 * each runs, so at most ceil(L x OFFERS_PER_LOOK x CHASE_M): 25 for a
 * one-professional team (L = 9) [D]. A team carrying more would be making
 * more offers per close than the funnel says, or holding them past its year.
 * Over it, the firm keeps the pursuits that rank first (tapePursuits) and
 * walks from the rest for them ("pursuit", the design's named walk, step 5
 * §3.6), free to resume one on its own line when it ranks back in.
 * A firm buying for its development team (a builder) reads that team's looks
 * (devTeam.ts teamFor); a builder with none is held to nothing, as dealRoom
 * holds it. Pure.
 */
export declare function talkRoom(s: GameState, r: Rival): number;
/**
 * THE SELLER'S OWN CLOCK (step 5 12e). A listing's term is the broker's
 * contract (sim.ts LISTING_LIFE_M, rivals.ts 6-16 months): exogenous, kept.
 * Two sellers have a date of their own that comes first, and the talk's T is
 * the earlier of the two, so its line reaches the seller's floor by then:
 *  - an estate whose settlement has begun owes its estate tax at the due
 *    date: ESTATE_DUE_M after the death, twelve more where the executor is
 *    granted an extension for an illiquid estate [S: §6075(a), §6161(a)(1)].
 *    holderFloor reads that date (its `estate.dueM`); the caller passes it.
 *  - a closed-end fund sells by the end of its life (firmMind Horizon
 *    endM) and, past it, by the end of its LPA's two one-year extensions
 *    (FUND_EXTENSION_M [S per fund.ts], after which the book goes as one
 *    package, portfoliosale.ts) [D].
 * A date already behind the month is no clock any more (the tax is late and
 * its interest is in the estate's floor; a fund past its extensions winds
 * down as a package): the listing keeps its term [K]. Receivers run their
 * own (reoTerm, the court's calendar). No RNG.
 */
export declare function sellerDeadline(s: GameState, li: Listing, estateDueM?: number): {
    m: number;
    clock: "estate" | "fund";
} | null;
/** A creator's listing on its seller's clock: `expiresM` clamped to T + 1 (T its last month), the clock named. Mutates and returns `li`. */
export declare function onSellerClock<L extends Listing>(s: GameState, li: L, estateDueM?: number): L;
/** h by class for the whole tape, in one pass over the listings (negotiation.ts tapeHazard). */
export declare function classHazards(s: GameState, parcels: ParcelTable): (cls: string) => number;
/** h, the monthly hazard a deed of this class sells on today's tape (negotiation.ts tapeHazard). */
export declare function classHazard(s: GameState, parcels: ParcelTable, cls: string): number;
/** A firm's walk-away: the lower of its own number and what it can fund, on the tick rounded down (a buyer's number is never rounded over its line). */
export declare const firmW: (b: {
    max: number;
    afford?: number;
}) => number;
/**
 * THE FIRM'S BOOK. Its horizon is its own Tb, but never past the seller's
 * public last month T: after it the deed is not for sale on these terms
 * [D: Tb_eff = min(Tb, T)].
 */
export declare function firmBook(a: {
    W: number;
    rhoF: number;
    b0: number;
    t0: number;
    Tb: number;
    T: number;
    h: number;
    top?: number;
    rivals?: number;
    final?: boolean;
    line?: SellerLineRead;
}): BuyerBook;
export type FirmMove = {
    kind: "offer";
    price: number;
    accept: boolean;
} | {
    kind: "walk";
    why: "past-limit" | "pursuit";
};
/**
 * THE FIRM'S MOVE IN MONTH t against the seller's standing ask `a` (null: an
 * owner taking offers, with no ask). With no ask it offers its opening in
 * its first month and its line's next point after (bidAt t+1, as a counter
 * is). Against an ask it answers on buyerAnswer: it takes the ask, or
 * counters on its line. Bids never fall: a counter is never under the offer
 * it already has standing, unless its own number has fallen under that offer
 * (then it re-trades at its number). Past its limit at its horizon it walks — unless
 * this is the seller's last month, where walking would only withdraw an
 * offer the seller may still take at max(F, O): it stands at its final offer.
 */
export declare function firmMove(bk: BuyerBook, t: number, a: number | null, standingBid: number | null, T: number, rival?: {
    sealed: number;
    W: number;
}): FirmMove;
/**
 * A SIDE'S STANDING OFFER IN A FIRM'S TALK: it replaces that side's last one
 * (§39: a counter withdraws the earlier offer, so a firm's talk keeps one
 * offer a side). One per side per month, as postOffer. Mutates `n`.
 */
export declare function postStanding(n: Negotiation, o: NegOffer): boolean;
/** One firm's accepted deal awaiting the settle: its surplus (W - price) and the equity it takes. */
export interface Accept {
    firmId: string;
    key: string;
    price: number;
    surplus: number;
    equity: number;
}
/**
 * WHICH ACCEPTED DEALS A FIRM CARRIES. Each firm keeps its accepts by
 * surplus (then key) while it has team places (`k`, rivals.ts dealRoom) and
 * equity (`eq`, propmarket.ts equityRoom) for them; an accept it cannot carry
 * is a walk for a pursuit with more surplus (design §3.6). The seller of a
 * dropped deal answers again without that firm (`rerun`), which can accept
 * another firm, and the pass repeats. The excluded set only grows, so it
 * ends, and the result does not depend on the order of the accepts: the
 * deferred-acceptance property of Gale & Shapley (1962), sellers proposing
 * to firms that hold their best (the settle that replaces propmarket.ts
 * settleRooms in 12b). `capOf` reads a firm's caps; the caller reads each
 * firm's once per settle, before any closing.
 */
export declare function settle(acc: Accept[], capOf: (firmId: string) => {
    k: number;
    eq: number;
}, rerun: (key: string, out: Set<string>) => Accept | null): {
    kept: Accept[];
    dropped: Accept[];
};
/**
 * TEST-ONLY: a reader of each firm talk as it is let go, with the private
 * reads of its last month (tools/firm-iq.mjs: a talk that ends is pruned in
 * the month it ends, so without this the audit saw only the month before).
 * Off unless a harness sets `on`; it reads and never writes the run.
 */
export declare const talkProbe: {
    on?: (n: Negotiation, m: number) => void;
};
/**
 * A firm's talks that are over are let go; an approach ends with its talk
 * (its door is on the firm). A firm that walked from a listing keeps its talk
 * while the same listing lives: past its limit it is out for the listing's
 * life, and one that walked for a pursuit resumes on the same line (as the
 * player's, acquire.ts pruneNegs) — so a walk is not a way to reset a line.
 * Mutates `s`.
 */
export declare function pruneFirmNegs(s: GameState): void;
/**
 * A FIRM'S LIMIT ON A DEED TODAY (plans.ts firmLimit, as its desk reads it)
 * and the equity its plan needs kept past the closing: a plan to clear and
 * build stands only if the firm can put up the scheme's equity after the
 * price (plans.ts fundablePlan), and that equity is not money for the price
 * (buildEquityOf) — the rule its bids in a round are made on (propmarket.ts
 * bidRound, landBidRound), so its walk-away in a talk is the same number.
 */
export declare function limitToday(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord): {
    max: number;
    keep: number;
};
/** W today: the firm's limit on the deed (limitToday) and what it can fund at it (affordable), keeping its scheme's equity. */
export declare function walkToday(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, bbl: string, lim: {
    max: number;
    keep?: number;
}, ref: number): number;
/**
 * THE FIRM DEALS THAT ARE NOT ON THE TAPE, month t (step 5 PR12a; sim.ts,
 * before the player's sale and the tape, so cash and places a firm spends
 * here are already spent there — order, not a draw):
 *  1. each open approach, the firm's side (serviceApproach), in id order;
 *  2. the desks' new calls (offmarket.ts deskCalls, then openApproach);
 *  3. each owner answers the offers on its deed (negotiation.ts ownerAnswer),
 *     with the player's live bid as cover;
 *  4. the accepts are settled against each firm's places and equity, and
 *     closed in deed order (rivals.ts rivalBuys). An accept the firm cannot
 *     close after all (a covenant or desk test the cheque does not see) is
 *     void, not a failed contract — nothing was signed: that firm is out of
 *     the deed this month, its talk stays open, the owner answers again;
 *  5. a deed not sold hears the owner's word: its ask stands, or a firm
 *     within a room of its floor hears its number (the window restarts).
 * Mutates `s`.
 */
export declare function tickOffTape(s: GameState, parcels: ParcelTable, adjacency: Adjacency): void;
/**
 * THE STREET'S STANDING OFFERS ON A LISTING THIS MONTH, as the seller weighs
 * them (step 5 PR12b): each firm in talks with an offer made at this month's
 * review, with its own record (pFail) and earnest money. What the player's
 * number is weighed against (acquire.ts negotiate, sellerNeeds). Read only.
 */
export declare function firmOffersOn(s: GameState, bbl: string): StandingBid[];
/** The best standing offer a firm has made on the deed this month (O), which firm, and how many firms are in talks. Read only. */
export declare function standingTop(s: GameState, bbl: string): {
    price: number;
    firmId?: string;
    n: number;
};
/**
 * WHAT THE PLAYER SEES OF THE STREET ON A DEED (the offer desk's competition
 * row): each firm in talks — its name, whether it has an offer standing this
 * month, how long it has been in talks, and the state of its talk, with the
 * public reason when it walked. NOT what it offered (2026-12-05): a listing
 * broker may tell a buyer that other offers exist, not their terms (NAR Code
 * of Ethics, Standard of Practice 1-15), and the firms are told no more of
 * yours (reviewTape: they count the room). The amounts were on the desk, and
 * a player bought what a firm stood a few points under at the ask and sold
 * it to that firm (red team: the frontRun bot). Never its walk-away or its
 * horizon (priv). Read only.
 */
export declare function streetView(s: GameState, bbl: string): {
    firms: {
        id: string;
        name: string;
        offer: boolean;
        sinceM: number;
        state: Negotiation["state"];
        why?: Negotiation["why"];
    }[];
    offers: number;
};
/**
 * THE MONTH'S REVIEW OF THE TAPE (step 5 PR12b; replaces the sealed round and
 * the best and final, actions.ts tickListingAbsorption). Every firm that would
 * and could buy a listing (propmarket.ts bidRound / landBidRound: its mandate,
 * its limit, its cheque) is in talks with the seller, as far as its team can
 * carry talks (talkRoom: it keeps its best-ranked pursuits, tapePursuits, and
 * walks from the rest for them), on the one rulebook the player's talk runs on:
 *  A. each firm moves on its own line (firmMove): it takes the seller's
 *     standing ask when its line reaches it, or stands at its line's next
 *     point; bids never fall; past its horizon (its planning year, never past
 *     the seller's last month) with the ask over its walk-away it walks. A
 *     firm out of the room this month (no plan, no money, no place) makes no
 *     offer: a seller holds a buyer to proof of funds each month [D].
 *  B. each seller answers every standing offer at once (negotiation.ts
 *     sellerAnswer) — the firms' and the player's, each on its own line, each
 *     weighed by its buyer's record: it takes the best when it reaches that
 *     buyer's next ask, or in its last month its walk-away max(F, O); it
 *     counters the rest.
 *  C. the accepts are settled across listings: a firm keeps those its places
 *     and equity carry, by surplus; the rest are walks for a pursuit with more
 *     surplus, and those sellers answer again without it (settle).
 *  D. the deals close in deed order (rivals.ts rivalBuys; the player's by a
 *     contract with earnest money, acquire.ts strikeDeal). Where a firm falls
 *     out, here or in C, the seller answers again and takes the next in line,
 *     the player among them.
 *  E. every counter is posted; an unsold listing's offers go on the cap tape
 *     as evidence of what the street pays.
 * There is no sealed round, no shade lift, no best-and-final call and no ask
 * cut on a failed round: firms reach their line's top by their horizon or the
 * seller's last month, so deals bunching at the deadline is emergent. Draws
 * nothing, but for a half-built lot, which keeps its old path (rivalBuys with
 * no named buyer). Mutates `s`.
 */
export declare function reviewTape(s: GameState, parcels: ParcelTable): void;
/**
 * WHAT A PLACE ON THE FIRM'S TEAM IS WORTH ELSEWHERE (2026-12-05): the
 * surplus, $, of the best pursuit on the tape it let go at the last review
 * for want of a place (tapePursuits), while that review is this month's or
 * last month's; undefined when it let none go (a place with no other use).
 * What a stalled talk is weighed against (negotiation.ts buyerAnswer `alt`).
 * Read only.
 */
export declare function forgoneOf(s: GameState, r: Rival): number | undefined;
/**
 * A FORCED SELLER RINGS ONE BUYER PRIVATELY (step 5 PR12c; rivals.ts, the
 * quiet treaty). The seller is a firm that must sell — a fund at the end of
 * its life, a non-core disposal, money called home — and the buyer the firm
 * whose own number for the deed is highest. They negotiate on the one
 * rulebook:
 *  - the seller's floor F is what the open tape would fetch, max(its reserve,
 *    the second firm's number): it does not sell privately under its outside
 *    option [K: full information, as the route test; step 6.10]; its line
 *    runs from its ask (A0) to max(F, its read of value) by its deadline T
 *    (rivals.ts: the fund's extension, a year for a non-core sale, this
 *    month when the wait is over);
 *  - the buyer's walk-away is its number and its cheque (firmW), its read
 *    the appraisal, its opening the posted-price optimum against the lower of
 *    the ask and that read (PR9 quietOffer), its horizon its planning year
 *    but never past T; nobody else is offered the deed before T, so h = 0 [D].
 * This month: the buyer moves, the seller answers. An accept closes now
 * (rivals.ts rivalBuys, the named buyer). A counter opens the talk, which
 * tickOffTape services monthly beside the approaches. A walk, or a last
 * month with no deal, falls through to the open tape. Mutates `s`.
 */
export declare function openQuiet(s: GameState, parcels: ParcelTable, seller: Rival, rec: ParcelRecord, bbl: string, a: {
    F: number;
    A0: number;
    T: number;
    top: Bid;
    reason: Listing["reason"];
    whyId?: number;
}): {
    kind: "sold";
    buyer: Rival;
    price: number;
} | {
    kind: "open";
} | {
    kind: "fell";
};
