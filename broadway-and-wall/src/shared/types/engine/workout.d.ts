import { NOTICE_M, FORECLOSE_M } from "@/shared/workout";
export { NOTICE_M, FORECLOSE_M };
import type { ParcelTable } from "@/data/types";
import type { GameState, Workout } from "./types";
import type { Lender } from "./lenders";
/**
 * HOW MUCH TIME AN EXTENSION ACTUALLY BUYS, in months.
 *
 * A maturity-default extension is a short-dated instrument. The desk is not
 * re-underwriting a ten-year mortgage on a borrower who has just failed to
 * repay one; it is papering twelve to twenty-four months of forbearance against
 * a fee, a rate bump and a cash sweep, and expecting to be back at this table
 * inside two years. That is what the workout desks do and it is the reason the
 * phrase for it is "extend and pretend" rather than "extend and forget".
 *
 * EXPORTED FOR THE SAME REASON `NOTICE_M` IS. The street was getting a
 * different answer: `rivals.tickMaturities` had no way to record a new maturity
 * date, so an extended firm simply fell back onto its term ladder and the next
 * test came a FULL TERM later. Measured over 965 street extensions on six
 * unplayed centuries: a mean 78.5 months and a maximum of 120 — six and a half
 * years for a one-to-two-point fee, while the news line the same branch printed
 * said "they have bought time, not a solution". At six and a half years it was
 * a solution, and the tape was simply lying. One answer, two borrowers.
 */
export declare const EXTENSION_M: [number, number];
/** A drawn extension term, in months. */
export declare function extensionMonths(s: GameState): number;
/**
 * IS THIS DESK IN A MOOD TO EXTEND ANYBODY — the borrower-independent half of
 * `workoutMood`.
 *
 * A bank with capital would far rather carry a performing loan than own a
 * building; one that is impaired has a regulator reading the same balance
 * sheet it is. That test is about the LENDER, and it is the same test whether
 * the borrower is the player or a firm on the street — so it lives here once
 * and both callers read it. `rel` is the borrower's file with the desk, which
 * only matters in the middle band where the desk is stretched but not broken.
 *
 * Measured before it had a second caller: over 24,000 lender-months the desks
 * sit below their capital target 25.4% of the time and below 0.7x target 5.5%,
 * so an extension is usually available and is not available in exactly the
 * years everybody needs one. That is the shape a refinancing cliff needs.
 */
export declare function deskWillExtend(s: GameState, lenderName: string, rel?: number, perf?: {
    noi: number;
    interest: number;
}): boolean;
/**
 * THE TERMS OF TIME, BY WHO IS SELLING IT — fee, coupon bump and paydown, as
 * shares of the balance (bump in points). Workout practice, not tuning:
 *   bank     a point to re-paper for a healthy desk, two when stretched; a
 *            default-rate bump; a few points of paydown to show good faith.
 *   life     patient on the coupon, insistent on deleveraging — a life
 *            company's problem is the LTV in its portfolio, not the yield.
 *   conduit  the special servicer's modification: fees and a paydown to the
 *            trust, a modest coupon change, no favours.
 *   fund     no paydown asked; it charges for the months instead, at fund
 *            prices.
 */
export declare const EXT_TERMS: Record<string, {
    healthy: [number, number, number];
    stretched: [number, number, number];
}>;
/**
 * HEALTHY AND STRETCHED, AGAINST THIS DESK'S OWN TARGET.
 *
 * These were absolute capital ratios — healthy above 7.5%, stretched above 5% —
 * while every other reading of a desk's health (`lenderHealth`,
 * `lenderPressure`, the appetite curve) measures it against the ratio THAT KIND
 * of institution runs at. The conduit's target is 4%, so it could never be
 * "healthy" and never extended anybody even in its best year; the life company
 * runs at 18%, so it was "healthy" at well under half its own target, when
 * `lenderHealth` was already printing "impaired — rationing hard". Two answers
 * to one question. The bands are now the ones the Banks page prints: healthy
 * is anything not yet impaired (≥ 0.7× target), stretched is anything not yet
 * undercapitalised (≥ 0.45× target). For the two banks this lands within a
 * point of the old absolute numbers (First Harbor 7.7% / 5.0%, Alden 6.7% /
 * 4.3%), which is where those numbers came from.
 */
export declare function deskCondition(l: Lender): {
    healthy: boolean;
    stretched: boolean;
};
/**
 * WHAT AN EXTENSION COSTS, as a share of the balance being extended.
 *
 * The price of time, and it is not small. A desk with capital charges a point
 * to re-paper a loan it was happy to have; a stretched one charges two, because
 * it is being asked to carry something its regulator is already asking about.
 * Both are ordinary modification fees on real term paper.
 *
 * Lifted out of `workoutMood` so the street pays the same point the player pays
 * — a firm on this street rolling a balloon at First Harbor and a player asking
 * First Harbor for six months are buying the same thing from the same desk, and
 * two numbers for it would be two answers to one question.
 */
export declare function extensionFeePct(s: GameState, lenderName: string): number;
/**
 * THE COUPON BUMP AN EXTENSION CARRIES, in points — the default-rate step
 * the desk writes into modified paper (EXT_TERMS). The player's extension
 * pays it (holdoverDecision, requestForbearance); a firm's balloon extended
 * by the same desk pays it too (rivals.ts, playtest parity 2026-12-12).
 */
export declare function extensionBumpPct(s: GameState, lenderName: string): number;
/**
 * Is this lender in a mood to work with anybody? `bbl` names the loan on the
 * table: whether the holder bought THIS paper is a fact about this note, not
 * about the desk — a fund that bought one of your loans at a discount did not
 * buy the one it wrote you at par.
 */
export declare function workoutMood(s: GameState, lenderName: string, bbl?: string): {
    willExtend: boolean;
    why: string;
    feePct: number;
    bumpPct: number;
    paydownPct: number;
    /** giving `bbl` back today: your tax on the debt cleared, what its lenders would lose, and what you would owe on the loans you guaranteed */
    handBackTax: number;
    handBackLoss: number;
    handBackOwed: number;
};
/** Open a file on a loan that has stopped working. */
export declare function openWorkout(s: GameState, bbl: string, cause: Workout["cause"], cure: number, junior?: boolean): void;
/** Pay it off and make it go away. */
/**
 * Elect, or stop electing, to keep a defaulted loan current out of the firm's
 * other income. Free to switch on — the cost is the payment, every month, and
 * it is charged in tickWorkouts where every other payment is charged.
 */
export declare function serviceWorkout(s: GameState, bbl: string, on: boolean, parcels?: ParcelTable): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * WHAT IT COSTS TO RETIRE A MATURED NOTE ON FILE — senior or junior, one
 * answer. Once filed, default interest has been running against the
 * collateral, so reinstatement is principal plus what the meter added
 * (w.accrued) plus the one point the desk has always asked to close a file
 * (the 1.01 the senior's branch carried before the junior had a balloon path:
 * reused, not a new constant).
 */
export declare function balloonCure(L: {
    balance: number;
}, w: {
    accrued?: number;
}): number;
/**
 * Can the firm write this month's coupon out of cash and the line?
 *
 * The owner's standing rule: a property in default is NOT at risk of
 * foreclosure while the sponsor can fund the monthly debt service (and, when
 * a catch-up is sitting on the file, the accumulated principal and interest).
 * Lenders trap cash and demand a cure; they do not auction a note that is
 * being paid. monthCF already books the coupon — this only asks whether the
 * cheque can clear.
 */
export declare function couponFundable(s: GameState, parcels: ParcelTable, h: {
    loan: {
        monthlyPmt: number;
    } | null;
}): boolean;
/** Cure cheque OR monthly coupon — either keeps the deed off the steps. */
export declare function canDefendWorkout(s: GameState, parcels: ParcelTable, w: Workout): boolean;
export declare function cureWorkout(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * Pull every foreclosure the firm can reinstate — or keep current — off the
 * docket BEFORE the August hammer. The county used to settle the sale in the
 * same tick the cure cheque would have cleared after NOI hit; later a
 * coupon-current file still crossed the block because only a full reinstate
 * pulled it. If the line can fund the cure OR the monthly coupon, the deed
 * stays yours.
 */
export declare function reinstateFundedForeclosures(s: GameState, parcels: ParcelTable): void;
/** Ask them to wait. */
export declare function requestForbearance(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Hand back the keys. The civilised exit, and usually the right one. */
export declare function deedInLieu(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function tickWorkouts(s: GameState, parcels: ParcelTable): void;

/** The month a default file comes to a head as things stand: the auction, the end of an extension, or the first month the lender can file (null: it waits while the payments are made). `pays`: cash and credit cover the payment. `monthly`: the payment in default, default interest included. */
export interface WorkoutHead {
    m: number | null;
    pays: boolean;
    monthly: number;
}
export declare function workoutHead(s: GameState, bbl: string): WorkoutHead | null;
