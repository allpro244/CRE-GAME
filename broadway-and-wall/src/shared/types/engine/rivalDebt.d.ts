import type { CityLoan, CreditRecord, GameState, Rival } from "./types";
import { noteCompetition, type StabView } from "./debt";
import type { Lender } from "./lenders";
/**
 * ITS FILE WITH THE DESKS (competitor rebuild step 9.08a): the player's file,
 * kept the player's way. It used to be two quirks drawn at founding — a "late
 * payer" half a point wider on every loan it ever took, a "loyal" firm fifteen
 * basis points inside — a label where a record belongs. Now a firm earns its
 * file at each desk on the events the player's is moved by, by the same
 * amounts (debt.ts bumpLenderRel's callers). The file earns the desk's
 * patience with an extension; the price is the firm's credit record, priced
 * the way the player's is (debt.ts recordSpread, step 9.08b).
 */
export declare function rivalRelOf(r: Rival, lender: string): number;
/** Move the firm's file at one desk (debt.ts bumpFile, the player's arithmetic). */
export declare function bumpRivalRel(r: Rival, lender: string | undefined, amt: number): void;
/**
 * WHAT ITS RECORD DOES TO ITS COUPON, points (+ wider than the sheet, −
 * inside it): the expected-loss price of its loans that defaulted against
 * the book's (debt.ts recordSpread, step 9.08b), the same at every desk and
 * the same law as the player's. A firm that has never borrowed pays the sheet.
 */
export declare function recordSpreadOf(s: GameState, r: Rival): number;
export declare function loanBookTouched(): void;
/** This firm's mortgages on the record, in record order (a fresh array the caller may sort). */
export declare function rowsOf(s: GameState, r: Rival): CityLoan[];
/** The mortgage on one of this firm's deeds, if it has one. */
export declare function rowOn(s: GameState, r: Rival, bbl: string): CityLoan | undefined;
export declare function termDebtOf(s: GameState, r: Rival): number;
export declare function jobDebtOf(s: GameState, r: Rival): number;
/** r.debt is the sum of what the firm actually owes. Call after any change to a row, the line, or a job. */
export declare function syncDebt(s: GameState, r: Rival): void;
export declare function withLoanIndex<T>(s: GameState, fn: () => T): T;
/**
 * A PASS THAT WRITES NO LOAN AT ALL (perf, 2026-12-07): the month's review of
 * the tape builds every listing's room (firmDeals.ts reviewTape A) before any
 * deal closes, and each room summed the whole record again. Inside this the
 * record is summed once and every bid round reads that sum. The harness's
 * check (types.ts memoCheck) sums it again at each round and throws if it moved.
 */
export declare function withLoanIndexHeld<T>(s: GameState, fn: () => T): T;
/** Some live desk would take `amount` more against this name. */
/** `opening`: the desks' room as the opening books it (`deskRoom` opening: three quarters of the book less what is on the record), for a deal struck before the first month has run — which month 0 always is (`atOpening`). */
export declare function deskWithRoom(s: GameState, obligorId: string, amount: number, opening?: boolean): boolean;
export declare function deskRoom(s: GameState, l: Lender, obligorId: string, opening?: boolean): number;
export { noteCompetition };
export interface Origination {
    lender: string;
    ratePct: number;
    termM: number;
    product: string;
}
/**
 * EVERY DESK'S QUOTE ON THIS BUILDING TODAY — what a borrower who is not the
 * player gets when it rings round: each open sheet's coupon and the most it
 * will write, the cheapest a year first (allInCostPct: the coupon with the
 * points and a floater's rate cap in). The player's own desk shows the same quotes
 * (debt.ts `quote`); the street and the private owners shop off this list.
 */
export declare function deskQuotes(s: GameState, value: number, noiYr: number, o?: {
    klass?: string;
    stab?: StabView;
    condition?: string;
}): (Origination & {
    principal: number;
})[];
/** What one borrower asks the town's desks for (shopLoan). */
export interface LoanAsk {
    value: number;
    noiYr: number;
    amount: number;
    klass?: string;
    stab?: StabView;
    condition?: string;
    /** What each desk still has room to lend THIS borrower; omitted, room is not asked. */
    room?: (lender: string) => number;
    /** The borrower's own coupon on a sheet (its file, paying for the risk it takes); omitted, the sheet's. */
    price?: (q: Origination & {
        principal: number;
    }) => number;
}
/** One desk's offer on the ask: its coupon to this borrower, the most it writes, its room, and whether it writes the whole amount. */
export interface Offer extends Origination {
    principal: number;
    room: number;
    writes: boolean;
}
/**
 * ONE SHOP FOR EVERY BORROWER WHO IS NOT THE PLAYER (BANKING_COMPETITION_PLAN.md
 * step 3). The borrower rings round every open sheet (deskQuotes); each desk
 * offers its coupon to this borrower and the most it will write, and says
 * whether it has the room. `writers` are the offers that would fund the whole
 * amount with room for it, the cheapest a year first; `best` is the first; `runnerUp` is
 * the cheapest writer from ANOTHER desk — the term sheet the borrower takes
 * back to the favourite. Firms (pickDesk) and private owners (streetLoans.ts)
 * shop here; how each borrower chooses among the offers is still its own
 * (step 3 keeps every decision as it was — the state hash says so).
 */
export declare function shopLoan(s: GameState, ask: LoanAsk): {
    offers: Offer[];
    writers: Offer[];
    best?: Offer;
    runnerUp?: Offer;
};
/**
 * WHO WRITES THIS LOAN. Every desk whose sheet is open and whose quote would
 * fund `amount` against this building, the cheapest a year first, among those
 * with room for this borrower. If nobody quotes the full amount (the amount
 * was sized at the street's own covenant and a desk with room sizes tighter),
 * the desk that quotes the most writes it. If no desk has room for it, it goes
 * to whichever has the most — a syndicate, which is what `placeLoan` did.
 */
export declare function pickDesk(s: GameState, obligorId: string, amount: number, value: number, noiYr: number, o?: {
    klass?: string;
    stab?: StabView;
    condition?: string;
    opening?: boolean;
    seed?: string;
    credit?: CreditRecord;
    record?: boolean;
}): Origination;
/**
 * A MORTGAGE ON THIS DEED. A deed carries one first mortgage: borrowing more
 * against a building that already has one is a refinancing — the old loan is
 * taken out, and the whole balance goes onto the new desk's paper at today's
 * coupon and a fresh term. `backdate` places an opening loan part-way through
 * its term, because the town did not take out all its mortgages the day you
 * arrived.
 */
export declare function originateRow(s: GameState, r: Rival, bbl: string, amount: number, value: number, noiYr: number, o?: {
    klass?: string;
    stab?: StabView;
    condition?: string;
    opening?: boolean;
    backdate?: boolean;
}): CityLoan | null;
/**
 * WHAT A STREET LOAN COSTS AT THE TABLE, the player's own closing costs: the
 * desk's points on what is borrowed, the rate cap no desk writes a floater
 * without, and on a refinance the 1% fee on the whole new balance. Rivals'
 * acquisitions and cash-outs used to close free while the player paid all of
 * it on the same desks (renewRow already charged it).
 */
export declare function streetLoanCost(row: CityLoan, borrowed: number, refiBalance?: number): number;
/**
 * WHAT A NEW LOAN WILL COST AT THE TABLE, asked before it is written: the
 * desk originateRow would put it with (pickDesk, on the same reads) and that
 * desk's points and cap (streetLoanCost). Reads the books, writes nothing. A
 * firm's closing pays it out of the account (rivals.ts rivalBuys), so a test
 * of whether the firm can close counts it (rivals.ts closingFinance).
 */
export declare function originationCost(s: GameState, r: Rival, bbl: string, borrowed: number, value: number, noiYr: number, o?: {
    klass?: string;
    stab?: StabView;
    condition?: string;
}): number;
/**
 * A BALLOON RENEWED. The outstanding balance goes onto whichever desk clears
 * it cheapest today — the way the player's balloon rolls (balloonLadder) —
 * at today's coupon and a fresh term, and the borrower pays what a renewal
 * costs at the table: the 1% fee, the new desk's points and, on floating
 * paper, a rate cap. Returns that fee; the caller pays it.
 */
export declare function renewRow(s: GameState, r: Rival, bbl: string, value: number, noiYr: number, o?: {
    stab?: StabView;
    condition?: string;
}): number;
/** The bank that writes this firm's line: the bank holding the most of its mortgages, else the town's biggest. */
export declare function lineBankOf(s: GameState, r: Rival): Lender | undefined;
/**
 * WHAT THE LINE'S BANK READS ABOUT THIS FIRM, BY VALUE (competitor rebuild
 * step 6.01), pushed onto `out` for a memo of the line's room (rivals.ts
 * lineRoom). Which bank (lineBankOf): the pinned bank and the drawn line, the
 * firm's mortgages by desk, every bank's kind, state and book. That bank's
 * room for it after the opening (deskRoom): its capital and book, and this
 * firm's exposure to it — its mortgages (lender, balance, share, whether sold
 * on), its line as the town's list of firms holds it, and its construction
 * loans (lender and debt; and the work in place, which lineRoom reads too).
 * The record's revision (LOAN_REV) too; it does not move when a balance
 * does, which is why the balances are in the key. Not the desk's whole book:
 * deskRoom reads that only at the opening, which lineRoom does not remember.
 */
export declare function lineDeskInputs(s: GameState, r: Rival, out: unknown[]): void;
/** The line's coupon: the short index plus the line spread at its bank's appetite — the player's `locRate` arithmetic. */
export declare function lineRatePct(s: GameState, r: Rival): number;
/** Draw the line: cash in, balance up, at the firm's bank. */
export declare function drawLine(s: GameState, r: Rival, draw: number): void;
/**
 * Debt that lands on the firm with no cash and no deed behind it — a
 * capitalised fee, a deficiency after a short sale, a note bought on margin.
 * It is owed on the corporate line, which is where a bank puts it.
 */
export declare function addToLine(s: GameState, r: Rival, amt: number): void;
/**
 * PAY DOWN `amt` OF DEBT (the caller moves the cash). The line first — it is
 * the dearest money and a revolver is meant to be repaid — then the
 * mortgages, dearest coupon first. Returns what was repaid.
 */
export declare function payDown(s: GameState, r: Rival, amt: number): number;
/** The deed leaves with its loan (a foreclosure, the keys, a deed through the paper). Returns what the row was. */
export declare function dropDeed(s: GameState, r: Rival | undefined, bbl: string, why?: string): number;
/**
 * WHAT A SALE AT `price` RETIRES, without retiring it: the mortgage on the
 * building, and the line out of whatever is left. Read by the disposal
 * decision and by every settlement, so the two cannot disagree.
 */
export declare function saleRelief(s: GameState, r: Rival, bbl: string, price: number, keep?: number): number;
/**
 * THE CLOSING TABLE. The mortgage on the building is paid off out of the
 * price; if the price does not cover it the shortfall is still owed (bank
 * paper is recourse) and moves to the line. What is left pays the line down.
 * Returns the debt retired out of the proceeds — the seller's cash is
 * `price − relief`.
 */
export declare function settleSale(s: GameState, r: Rival, bbl: string, price: number, keep?: number): number;
/**
 * A PACKAGE BOUGHT ON ONE CHEQUE is still mortgaged deed by deed: the debt is
 * spread across the buildings by value and each piece is written by the desk
 * that will take it.
 */
export declare function financePackage(s: GameState, r: Rival, total: number, items: {
    bbl: string;
    v: number;
    noi: number;
    klass?: string;
    condition?: string;
}[]): void;
/** One firm takes another's book: every mortgage, the line and the jobs move with the deeds. */
export declare function assumeBook(s: GameState, from: Rival, to: Rival): void;
/** Construction balance moving with a job to a new sponsor is the job's business; both sponsors re-read it. */
export declare function resyncAll(s: GameState): void;
/**
 * ONE MONTH OF DEBT SERVICE. Each mortgage at its own coupon, amortising on
 * its own product's schedule (rowPrincipal: interest-only through the
 * product's IO period, then the level payment over what is left of its
 * amortisation — the player's rule, amortize.ts recastPayment); the line at
 * its floating coupon, interest only. Construction interest is not here: it is
 * capitalised into the job (rivals.ts fundJobs), and charging it again on the
 * firm's account counted it twice. Returns what was owed by loan, for the
 * payment test.
 */
/**
 * FLOATING PAPER FLOATS (2026-10-15). The street's floaters — bank five-years,
 * bridges, construction takeouts — were charged the coupon they were written
 * at for their whole term, so a firm on floating debt paid 7% through a 20%
 * index and never missed a payment: measured, delinquency on the desks ran to
 * 14-30% in a glut while not one firm fell behind. The player's floater has
 * always reset every month off the short index, through its cap until the cap
 * runs out (debt.ts). The street's does the same now. A row written before
 * this carries no margin: it is read off its current coupon the first time,
 * uncapped.
 */
export declare function repriceFloating(s: GameState, r: Rival): void;
/** The month's interest and principal on the firm's debt. `reprice` false reads the rows at the rates the month's tick set, and writes nothing (a read off the card). */
/**
 * THIS MONTH'S PRINCIPAL ON ONE ROW, BY ITS PRODUCT'S SCHEDULE (step 10.06).
 * A firm's mortgage is a desk's product like the player's (rows carry
 * `product` and `originM`), so it amortises the way the player's does:
 * nothing until `originM + ioM`, then the level annuity over the
 * amortisation remaining since origination, never under a year (amortize.ts
 * recastPayment; debt.ts PRODUCTS carry each desk's ioM and amortYears [S]).
 * Principal is the level payment less the month's interest. One rulebook for
 * firm and player: the style table that set a share of a thirty-year straight
 * line (family 1, merchant 0.15, ...) is gone.
 */
export declare function rowPrincipal(x: CityLoan, month: number, ratePct: number): number;
export declare function monthlyService(s: GameState, r: Rival, reprice?: boolean): {
    interest: number;
    amort: number;
    byRow: Record<string, number>;
};
/** Book the scheduled principal: each row comes down by its own product's schedule. */
export declare function amortizeRows(s: GameState, r: Rival): void;
/**
 * STATUS FROM PAYMENTS. A firm that cannot meet the month's service does not
 * miss every loan it has: it pays the buildings that pay for themselves and
 * stops feeding the ones that do not. The shortfall falls on the rows whose
 * own income covers least of their own service, worst first, until the
 * unpaid service covers the shortfall; those rows are in arrears and every
 * other row is paid. A missed payment is a default the month it is missed —
 * the rule the player's loans are counted under (loanbook.ts) — and a row
 * whose building no longer covers its coupon, or that is living on an
 * extension, is on watch.
 */
export declare function markPayments(s: GameState, r: Rival, shortfall: number, byRow: Record<string, number>, noiOf: (bbl: string) => number, extended: (bbl: string) => boolean): void;
