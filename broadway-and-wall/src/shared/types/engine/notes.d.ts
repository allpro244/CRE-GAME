import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Note, Rival } from "./types";
/** Legal, as a share of face, paid the month you file. */
export declare const FILE_COST = 0.02;
/**
 * CAN THE BORROWER MAKE YOU GO AWAY? The whole underwriting, in one number.
 *
 * Every input is on a screen the player already reads: the street table has
 * their cash, their debt and their AUM; the stress counter is visible as "they
 * are selling under pressure"; the credit index is on the Economy page. A note
 * where this is 0.55 is a bond you are buying at a discount. One where it is
 * 0.03 is a building. They sit on the same list and want opposite underwriting.
 *
 * Measured across 324 offers: p10 0.03, p50 0.34, p90 0.56 — genuinely bimodal.
 */
export declare function pCure(s: GameState, r: Rival | undefined, face: number): number;
/**
 * WHAT THE PAPER IS WORTH, as a share of face.
 *
 * A blend of the two things that can happen. If they cure you get face; if
 * they do not you get the building, at what a building looks like the day you
 * take it off a receiver. Discounted fourteen months at a distressed buyer's
 * cost of capital, because that is how long the calendar takes.
 */
export declare function noteFairPct(s: GameState, rec: ParcelRecord, r: Rival | undefined, face: number, perf: "performing" | "nonperforming"): number;
/**
 * WHAT THEY WILL TAKE FOR IT.
 *
 * Fair, moved by how badly the desk needs the money. At zero pressure the ask
 * is six per cent ABOVE fair and you should not buy; at full pressure they
 * leave twenty points on the table. That gap is the entire business, and it is
 * only open in the months when somebody else's balance sheet is on fire.
 */
export declare function noteAskPct(s: GameState, rec: ParcelRecord, r: Rival | undefined, face: number, perf: "performing" | "nonperforming", lender: string): number;
/**
 * WHAT THE PAPER IS WORTH TO ONE BUYER (2026-11-10) — the number a firm sets
 * against a desk's ask before it buys a loan. It replaced the coins that
 * decided whether a firm bought (8% a month for a loan-to-own hunter, 55% and
 * 50% at an offer's expiry, 12% for your own defaulted loan): a firm now buys
 * when the paper is worth the ask TO IT, and the seller takes the best of them.
 *
 *   NON-PERFORMING  the borrower cures (pCure, the same read the offer sheet
 *                   prints) and the buyer is paid face; or it does not, and the
 *                   buyer takes the deed, worth to it what it would bid for the
 *                   building at a sale (propmarket maxPrice), less the legal
 *                   to get there (FILE_COST). Discounted at the buyer's own
 *                   cost of capital over the fourteen months the calendar takes.
 *   PERFORMING      a bond: the coupon to maturity and the balance back,
 *                   discounted at the rate a new loan on the same building
 *                   pays today (the buyer's own debt rate on it, uw.rd) —
 *                   buying old paper below that yield is worse than lending
 *                   fresh. Never worth more than the building behind it.
 */
export declare function paperWorth(s: GameState, parcels: ParcelTable | undefined, rec: ParcelRecord, bbl: string, buyer: Rival, obligor: Rival | undefined, face: number, perf: "performing" | "nonperforming", ratePct?: number, maturityM?: number): number;
/**
 * WHO BUYS PAPER (step 10.15), one rule for every desk that sells a loan.
 *
 * A firm whose mandate buys debt (box.plans has buy_debt: the opportunity
 * fund's loan-to-own and distressed-control plan, firmMind CAPITAL) [D] buys
 * paper in default. A performing loan is a bond, not a way into a building:
 * its buyers are those same debt buyers and the pension and insurance
 * separate accounts, the street's standing holders of whole commercial
 * mortgages (life insurers hold about 15% of US commercial mortgage debt,
 * MBA quarterly CRE debt outstanding, 2023) [S~]. Either way the firm must
 * have the money (positionOf deployable ≥ the price: cash, line and callable
 * capital less its reserve and promises) and room under its own ceiling
 * (lev ≤ ltvMax) [D]. A loan-to-own buyer must also be one that would own the
 * building (boxAdmits). Which of them buys is bestPaperBuyer's: the one that
 * values the paper most.
 */
export declare function paperBuyers(s: GameState, parcels: ParcelTable, px: number, perf: "performing" | "nonperforming", obligorId?: string, rec?: ParcelRecord | null): Rival[];
/** Of the firms that would pay the ask for an offer, the one that values it most (ties: the first by id). */
export declare function bestPaperBuyer(s: GameState, parcels: ParcelTable, rec: ParcelRecord, o: {
    bbl: string;
    obligorId: string;
    face: number;
    perf: "performing" | "nonperforming";
    ratePct: number;
    maturityM: number;
}, px: number, pool: Rival[]): Rival | undefined;
export declare function tickNotes(s: GameState, parcels: ParcelTable): void;
/**
 * ONE MONTH OF OWNING PAPER, and it costs the player nothing to read.
 *
 * The coupon lands in cash. Nothing appears on screen. The only things that
 * generate a line of news are the four state changes — it stopped paying, they
 * paid you off, they handed you the keys, or the hammer fell — and each of
 * those happens once.
 */
export declare function serviceNotes(s: GameState, parcels: ParcelTable): void;
/**
 * YOU OWN IT NOW.
 *
 * Worn bones and a rent roll culled to whatever the obligor was actually
 * running the building at, because a firm that stopped paying its mortgage
 * stopped leasing a year earlier. Measured, that is 0.43x a clean comparable —
 * and from here it is an ordinary building and every other system in the game
 * takes over.
 */
export declare function takeDeed(s: GameState, parcels: ParcelTable, n: Note, how: "foreclosure" | "deed"): void;
/**
 * LOAN-TO-OWN (COMPETITORS_PLAN.md §3.1 #20). A firm that hunts distress and
 * hears about paper early does not wait for you to pass on it: it buys the
 * non-performing loan while the offer is still open, on the same terms the
 * tape is offering you, and files on the deed. You find out when the offer is
 * gone. Each such firm looks at each open offer once a month, on a hashed
 * clock (no RNG stream), and only when its book can carry the paper — the
 * test the expiry buyer below already applies.
 */
export declare function loanToOwnBids(s: GameState, parcels: ParcelTable): void;
export declare function takeRivalNotes(s: GameState, parcels: ParcelTable): void;
/**
 * A DESK BRINGS SOMETHING TO MARKET.
 *
 * One a month at most, city-wide. Measured at 31.6 offers per fifty-year run —
 * 24.4 non-performing, 7.3 performing — which is a real decision about every
 * nineteen months and never an inbox.
 */
export declare function bringPaperToMarket(s: GameState, parcels: ParcelTable): void;
export declare function buyNote(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * BE THE PATIENT LENDER, ONCE.
 *
 * The exact mirror of requestForbearance in workout.ts, from the other chair.
 * Extend them, cut the coupon, take a paydown today. If their balance sheet
 * can carry it you own a performing note at a discount basis, which is the
 * best outcome in the business. If it cannot you have learned they are
 * finished and burned eighteen months of optionality finding out.
 */
export declare function modifyNote(s: GameState, _parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** File to foreclose. Legal money out, and then you wait. */
export declare function fileOnNote(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** What a note is worth to somebody else today, and who would write the cheque. */
export declare function noteBid(s: GameState, parcels: ParcelTable, n: Note): {
    px: number;
    buyer: string | null;
};
export declare function sellNote(s: GameState, parcels: ParcelTable, id: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * THE DISCOUNTED PAYOFF.
 *
 * The same arithmetic, pointed at you. A desk that would rather have cash than
 * your building will take less than it is owed to make the problem go away —
 * and it will only do that when its own capital is the reason. This converts
 * cash into equity at a discount in exactly the month when nobody has cash,
 * which is the entire lesson of the note desk learned from the wrong end.
 *
 * It is a credit event. It is reported, and the street remembers.
 */
export declare function payoffQuote(s: GameState, parcels: ParcelTable, bbl: string): {
    px: number;
    bal: number;
    why: string;
    open: boolean;
} | null;
export declare function discountedPayoff(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * A COMPETITOR BUYS YOUR DEFAULTED LOAN — and wants the building.
 *
 * A bank holding a loan in default has two ways to be rid of it: run the
 * foreclosure itself, or sell the paper to somebody who will. The buyers of
 * defaulted commercial paper are loan-to-own funds: they price the loan off
 * the BUILDING, not the coupon, because the building is what they intend to
 * end up with. So when your loan is in a workout file and the bank has a
 * reason to sell — its own capital is under pressure, or the file has run
 * three months with no cure — a competitor that hunts distress (Distress 80+,
 * Reach 55+) can buy it.
 *
 *   THE PRICE is what the paper is worth to an owner: the building's value
 *   at a distress discount, never more than the balance — 55 to 95 cents.
 *   The bank books the difference as a loss (`chargeLenderLoss`).
 *   THE BUYER funds it like any note: a third of it equity, the rest on its
 *   line, and only if its book can carry it.
 *   AFTER: the loan's holder is that firm. It will not extend or forbear —
 *   it paid to own the building (`workoutMood`). It collects your coupon
 *   while you pay it; if you cure or refinance, it is repaid at par; a
 *   discounted payoff costs you its purchase price plus a profit; and if the
 *   July auction ends at its credit bid, the deed goes onto its book.
 *
 * Each candidate looks once a month on a hashed clock (no RNG stream). One
 * loan per firm per month.
 */
/**
 * WHAT A BANK TAKES FOR YOUR DEFAULTED LOAN: what it would recover itself —
 * the building or the balance, fourteen months out — marked down by how
 * badly it needs the capital (lenderPressure p). A bank under no pressure
 * sells only at or over its own recovery.
 */
export declare function paperAsk(bal: number, value: number, p: number): number;
export declare function tickFirmHeldLoans(s: GameState): void;
/** The firm holding this loan of yours, if a competitor bought it. */
export declare function firmHoldingYourLoan(s: GameState, bbl: string): Rival | undefined;
/**
 * A DESK SELLS YOUR LOAN.
 *
 * Called from tickNotes' sibling in the lender tick. One field changes and the
 * counterparty across the table becomes somebody else — which is the whole
 * point: a bank wants a performing loan, and a fund that bought your paper at
 * seventy cents wants your building.
 */
export declare function maybeSellYourLoan(s: GameState, parcels: ParcelTable): void;
