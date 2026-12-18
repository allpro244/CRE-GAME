/**
 * A DEAL-BY-DEAL RAISE, FROM LAUNCH TO CLOSE (CAPITAL_RAISING_PLAN.md §3.3).
 *
 * The Build desk launches a raise on a planned job: offering counsel is paid
 * (sunk), the target is set, and for up to three months the sources the
 * sponsor's band opens soft-circle it (investors.ts). When the commitments
 * cover the target the job breaks ground with them; at the deadline it closes
 * small if half or more is there and the sponsor can carry the rest, and
 * fails otherwise. Nothing is drawn from the pools until the close.
 */
import type { ParcelTable } from "@/data/types";
import type { BuildingDesign, Contract, DevUse, GameState, UseMix, BtsCommitment, BuiltClass } from "./types";
import { type TakeoutKind, type DevPlan } from "./dev";
import { type PitchStyle } from "./investors";
export interface RaiseJob {
    use: DevUse;
    floors: number;
    coverage: number;
    contract: Contract;
    ltc?: number;
    custom?: {
        mix?: UseMix;
        suites?: Partial<Record<BuiltClass, number>>;
        bts?: BtsCommitment;
        groundRetail?: "auto" | "on" | "off";
        design?: BuildingDesign;
        takeout?: TakeoutKind;
        product?: import("./products").ProductKey;
    };
    lender?: string;
    spec: number;
    /** How the offering is pitched (investors.ts PITCH_MULT); conservative if absent. */
    pitch?: PitchStyle;
}
/**
 * Can this job raise `target`? The same checks the closing will run: the
 * groundbreaking itself must pass with the money in (startDevelopment on a
 * copy), and the band must open sources that could carry it.
 */
/**
 * THE SPONSOR'S OWN SHARE of a job raising `target`: the whole cash the job
 * needs from its owners (equity, points, the hedge, the change-order margin
 * and any land loan repaid at close), less what the investors bring. A raise
 * holds this much of the sponsor's money while it is open.
 */
export declare function sponsorShare(s: GameState, parcels: ParcelTable, bbl: string, job: RaiseJob, target: number): number;
export { heldByRaises } from "./investors";
/** The net IRR this job would pitch investors on the sponsor's terms today — what startDevelopment records. */
export declare function offeringPitch(s: GameState, parcels: ParcelTable, bbl: string, job: RaiseJob): number | null;
export declare function raiseQuote(s: GameState, parcels: ParcelTable, bbl: string, job: RaiseJob, target: number): {
    ok: boolean;
    why?: string;
    legal: number;
};
/** Walk away from a raise. The counsel is sunk; nobody's money moves. */
export declare function cancelRaise(s: GameState, bbl: string): {
    s: GameState;
    err?: string;
};
/**
 * THE MONTH'S RAISING. Mutates `s`. Each open raise collects a month of soft
 * circles; a full one closes now, an expired one closes small or fails.
 */
export declare function tickRaises(s: GameState, parcels: ParcelTable): void;
/**
 * CLOSE NOW, ON WHAT IS IN (owner, Oct 2026). Once half the target is
 * circled the sponsor may stop raising and break ground, carrying the rest
 * itself — what a sponsor with the cash does rather than sit out the window.
 */
export declare function closeRaiseNow(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
};
/**
 * THE OFFERING, AS THE SPONSOR WOULD SIGN IT (Build desk). What investors are
 * told they will earn — the job's own projection after this band's
 * promote, exactly what startDevelopment records as the pitch and what the
 * record will judge — how the money splits at plan and five points short,
 * what each outcome would do to the record today, and how a raise of this
 * size usually goes with the sources the band opens.
 */
export interface RaisePreview {
    years: number;
    dealIrr: number;
    /** What the offering promises (the projection × the pitch style) — the bar the record judges. */
    pitchIrr: number;
    /** What the projection itself says investors will earn. */
    expectIrr: number;
    lpMultiple: number;
    lpOut: number;
    gpOut: number;
    gpPromote: number;
    gpMultiple: number;
    miss: {
        lpIrr: number;
        lpOut: number;
        gpOut: number;
        gpMultiple: number;
    };
    stakes: {
        met: number;
        beat: number;
        miss3: number;
        miss8: number;
        lost: number;
    };
    /** Of 200 raises of this size today: the share that fill, close small, fail; months to the close. */
    odds: {
        full: number;
        small: number;
        fail: number;
        months: number;
    };
    /** How the pitch reads to investors (pitchAppeal), and the pref it is read against. */
    appeal: number;
    pref: number;
}
export declare function raisePreview(s: GameState, plan: DevPlan, landEquity: number, cashNeed: number, outside: number, pitch?: PitchStyle): RaisePreview | null;
