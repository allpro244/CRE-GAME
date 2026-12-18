import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
/** How far a district's envelope can be moved, either way, over a century. */
export declare const FAR_FLOOR = 0.72;
/** District envelope can reach ~gen cap as the city densifies — was 2.6× (~year 50 plateau). */
export declare const FAR_CEIL = 3.8;
/**
 * NOTHING TO DO HERE. Use is unzoned (value.ts zonePermits); density is not —
 * every lot carries an FAR limit. District rezoning is not modelled (it was
 * the removed region map's plan commission); the walk, the manufacturing map
 * and its reverse that lived here are gone. This no-op stays because the
 * planning tick below calls it. resolveRec still applies an old save's
 * `zoneAdj` and `zoneUse`.
 */
export declare function tickZoning(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * Lawyers, an architect, an expediter, and a year of hearings. It scales
 * with what is at stake, because so do the objectors. One figure for every
 * land-use hearing the city holds: a variance before the board, and a
 * landmark designation contested before the commission.
 */
export declare function hearingCounsel(s: GameState, land: number): number;
/** What it costs to try, how long the board takes, and what counsel reads the board's findings to be today (varianceFindings). */
export declare function varianceQuote(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number): {
    findings: {
        need: boolean;
        grantTo: number;
        grant: number;
        areaFar: number;
        areaBuiltFar: number;
        areaZonedFar: number;
        character: boolean;
        priorUnused: boolean;
        granted: boolean;
        why: VarianceWhy;
    };
    cost: number;
    months: number;
    grant: number;
    envFar: number;
    targetFar: number;
    currentFar: number;
    minFar: number;
    maxFar: number;
} | null;
/**
 * WHETHER A GRANT WOULD CHANGE WHAT ANYONE BUILDS HERE (playtest F17,
 * 2026-11-27). The desk offered a variance on every owned lot, including a
 * building using 18% of a 31-FAR envelope whose builder's residual was the same
 * $24/sf of lot at three times that envelope, against $1,012/sf of lot for
 * what stands (seed 12007, month 0, 1 Concord Ave) — a fee for an entitlement
 * nobody would use. At month 0 no lot of that seed gains from one at 1.5x or
 * 3x (0 of 400 built, 0 of 417 vacant): the best schemes are held to a few
 * storeys by the skyline (value.ts residualCore, heightCapFloors) far under
 * envelopes of 2-37 FAR. Where the envelope does bind, it says so.
 * This is a read, not a rule: the player may still file.
 *
 * A grant adds something TODAY only if, at the envelope asked for, a builder
 * would pay more for the site than it is worth now — as dirt (the builder's
 * residual at the envelope it has) or with what stands on it (the appraisal
 * per foot of lot, the same comparison the property file's rebuild card makes,
 * ParcelDesk). No threshold. The builder's residual, not the reconciled land
 * price: the price also weighs comps and the opening seed per unit of usable
 * envelope, so it is not a read of what the extra FAR would let someone build.
 */
export declare function varianceUse(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number): {
    builtFar: number;
    usableNow: number;
    usableAt: number;
    residualNowPsf: number;
    residualAtPsf: number;
    standingPsf: number;
    dirt: boolean;
    adds: boolean;
} | null;
/** Why the board decided as it did (varianceFindings). */
export type VarianceWhy = "granted" | "need" | "neighbourhood" | "prior" | "nil";
/**
 * THE BOARD DECIDES ON FINDINGS (2026-11-28, playtest wave 2). The verdict
 * was a coin, `rng(s) < odds`, with odds a shape — 0.30 plus the street's
 * demand, times exp(-1.1) per unit of ask over a third, times exp(-0.55) per
 * FAR already won — drawn on the economy's own random stream, so a planning
 * hearing moved the macro path. The same application on the same record went
 * true/false/true/true/false/false under six stream states (seed 12007).
 * A board of standards and appeals is quasi-judicial: it grants a variance
 * when the applicant proves the statutory findings, and denies it otherwise
 * [S: NYC Zoning Resolution §72-21, findings (a)-(e); NY Town Law §267-b and
 * Village Law §7-712-b(3), the area-variance balancing test]. Everything those
 * findings ask is already in the model, so the board computes them:
 *  - need (a, b): without relief no reasonable return — at the envelope asked
 *    for a builder would pay more for the site than it is worth now
 *    (varianceUse);
 *  - character (c): the relief would not alter the neighbourhood — the area
 *    within a few streets already carries the density, built or zoned as of
 *    right (findingsOf);
 *  - not self-created (d): no relief already won here and left unbuilt;
 *  - minimum relief (e): the board grants what the best scheme at the asked
 *    envelope builds, which may be less than the ask.
 * Politics is not modelled here, and on purpose: the political channel is the
 * plan commission's district rezoning (not modelled on the island), not the
 * quasi-judicial board. No residual draw remains — nothing the board weighs is
 * something the model must leave to chance. Counsel's read at filing is the
 * same computation on today's record; the hearing recomputes it on the record
 * as heard.
 */
export declare function varianceFindings(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number): {
    need: boolean;
    grantTo: number;
    grant: number;
    areaFar: number;
    areaBuiltFar: number;
    areaZonedFar: number;
    character: boolean;
    priorUnused: boolean;
    granted: boolean;
    why: VarianceWhy;
} | null;
/**
 * THE CHANCE THE BOARD GRANTS IT, IN PER CENT (owner, 2026-12-13: "a
 * probability of getting a zoning approved").
 *
 * The board draws nothing: it decides on its findings, on the record as it
 * stands on the day it sits (varianceFindings). So the chance is not a coin
 * the engine flips but counsel's uncertainty about that record. Of the four
 * findings, only need and minimum relief move with the market — whether a
 * builder would pay more for the site at the envelope asked for than at the
 * one it has, and what the best scheme there builds, both come out of a pro
 * forma whose rents will not be today's by the hearing. Character (what is
 * built and zoned around) and prior relief (what is won here and unbuilt)
 * are taken as they stand today: nothing in the model forecasts a
 * neighbour's building or a rezoning.
 *
 * So the chance is the share of the markets the board may sit in where it
 * grants. The market is the scheme's class's values over the wait, lognormal
 * with the volatility and drift a lending desk reads for that class (debt.ts
 * deskRiskView: the local tape weighted against the national record,
 * including the single property's own risk), carried as a factor on the
 * scheme's rents with today's cap rates. The grant is decided at each point
 * of that distribution by the same findings the board uses; where the
 * verdict changes between two points, the crossing is found by bisection, and
 * the granted stretches are integrated under the normal curve exactly. No
 * threshold, no constant but the grid's resolution [M: numerical method].
 *
 * A read, not a draw: the board at the hearing still decides on findings,
 * and the economy's stream is never touched.
 */
export declare function approvalChance(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number, monthsLeft?: number): {
    pct: number;
    months: number;
    sigma: number;
    use: "house" | import("./types").BuiltClass;
    today: boolean;
} | null;
/** Counsel's read in a line (the desk, the news). */
export declare function findingsLine(f: {
    why: VarianceWhy;
    grant: number;
    grantTo: number;
    areaFar: number;
    areaBuiltFar: number;
    areaZonedFar: number;
}): string;
export declare function fileVariance(s: GameState, parcels: ParcelTable, bbl: string, targetFar?: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** The hardship test on one building today: its net operating income against six per cent of its assessed value. */
export declare function landmarkHardship(s: GameState, parcels: ParcelTable, bbl: string): {
    noi: number;
    assessed: number;
    needed: number;
    hardship: boolean;
    counsel: number;
} | null;
/** The player contests a calendared building of theirs: counsel is paid now, and the vote reads the hardship test when it sits. */
export declare function contestLandmark(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
export declare function tickPlanning(s: GameState, parcels: ParcelTable, bbls: string[]): void;
