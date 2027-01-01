import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
/**
 * Concurrent projects one development manager carries [S~: practitioners
 * quote 2-4 live projects per development manager, from pre-development
 * through delivery (ULI / NAIOP job descriptions and development-manager
 * staffing guides); D: the middle of that range].
 */
export declare const PROJECTS_PER_PM = 3;
/**
 * WHAT ONE DEVELOPMENT MANAGER COSTS A YEAR (step 7 PR 7.16, design D6).
 * The wage: BLS Occupational Employment and Wage Statistics, May 2023,
 * 11-9021 Construction Managers, mean annual wage $116,960 [S]. The wage is
 * not the cost: BLS Employer Costs for Employee Compensation, December 2023,
 * private industry, wages and salaries were 70.3% of total compensation (the
 * rest benefits and payroll taxes) [S]. Carried in this town's money as a
 * 2023 dollar amount (holderFloor.ts statutoryDollars: real value in the
 * opening year's dollars, at the town's price level today).
 */
export declare const PM_WAGE_2023 = 116960;
export declare const PM_WAGE_YEAR = 2023;
export declare const WAGE_SHARE_OF_COMP = 0.703;
/**
 * THE DEVELOPMENT TEAM'S PAYROLL, BY THE MONTH (step 7 PR 7.16): P managers
 * at the wage over the wage share, a twelfth of a year. Charged beside the
 * office (types.ts firmOverheadAnnual) through the same overhead line, for a
 * firm (rivals.ts tickRivals, billsOf) and for the player (sim.ts
 * firmOverheadMonthly) alike. No double count: a scheme's SOFT_COST leaves
 * out the developer's fee (value.ts), so the people who run it are paid here
 * and only here.
 */
export declare function devTeamCostMonthly(s: Pick<GameState, "econ">, P: number): number;
/**
 * THE PLAYER'S DEVELOPMENT MANAGERS (7.16, parity): the same rule a firm's
 * team is staffed by, one manager per PROJECTS_PER_PM live developments
 * (ceil) [D]. A player with nothing under development employs none.
 */
export declare function playerDevManagers(s: Pick<GameState, "developments">): number;
/** A firm's development team (design D1), and what it was sized from. */
export interface DevTeam {
    /** Months a slot is held: lead to the start plus the build (D). */
    D: number;
    /** The firm's own equity in one scheme (E_proj): cost less the desk's loan, times its share of the equity. */
    E: number;
    /** Money it could put out now (positionOf deployable) and equity coming back to it within D. */
    deployable: number;
    returning: number;
    /** Schemes its money can carry: (deployable + returning) / E. Zero when no scheme on record prices E (the team is its one manager). */
    moneyCap: number;
    /** Distinct sites that passed its own test in the last twelve months, funded or not. */
    pencils12: number;
    /** Schemes its deal flow keeps in hand at once: pencils12 x D / 12. */
    pencilCap: number;
    /** Development managers (P_dev), at least one for a living development firm. */
    P: number;
    /** Schemes it can hold at once, from commitment to delivery. */
    slots: number;
    /** Schemes it holds now: its plans not yet started and its jobs not yet delivered. */
    used: number;
    /** Starts a year the team can make (N_dev). */
    N: number;
    /** Sites it can look at in a month (L_dev). */
    L: number;
    /** Where D and E came from: its own record, the town's, or the default. */
    srcD: "own" | "town" | "default";
    srcE: "own" | "town" | "opening" | "none";
}
/**
 * THE DEVELOPMENT TEAM A FIRM CAN FIELD (design D1). Every living firm whose
 * mind builds (mind.build is not "none"); undefined otherwise.
 *
 *  - D [D]: months a slot is held, lead plus build. The median of its own last
 *    three commitments; else the town's over 24 months in its box classes;
 *    else the 3 months of a land contract plus the middle of
 *    BUILD_MONTHS, over its box classes.
 *  - E [D]: (cost - the desk's sized loan) x sponsorShareOf. Of the town's jobs
 *    started in 24 months (else the opening's) that its money could pay its share
 *    of, the size half of their dollars are in or above (month/room.rs
 *    dev_team_of). A town's opening firms: the median of their own last three.
 *  - moneyCap [D]: (deployable + equity returning within D) / E; 0 when no job prices E. A seller
 *    counts net sale proceeds less the loan on jobs delivering within D; a
 *    holder counts the cash-out at its takeout, at its target leverage. Both
 *    at its share of the equity. The building's value is its cost at the
 *    yield on cost it broke ground on, over the class's cap rate.
 *  - pencils12 [D]: distinct sites in the last twelve months that passed its
 *    own test: its plans decided, its jobs started and its dev.commit rows;
 *    at least one when its last pencil (lastPencilM, funded or not) or its
 *    founding is inside the year.
 *  - P [D] = max(1, ceil(min(moneyCap, pencils12 x D / 12) / PROJECTS_PER_PM));
 *    slots = P x PROJECTS_PER_PM; N = slots x 12 / D;
 *    L = ceil(N x LOOKS_PER_CLOSE / 12) [S: GKM 2016, rivals.ts].
 */
export declare function devTeamOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): DevTeam | undefined;
/** The team as stored on the firm (Rival.devTeam). */
export type StoredDevTeam = NonNullable<Rival["devTeam"]>;
/**
 * SIZE THE TEAM AND KEEP IT (step 7 PR 7.09): at founding, each January and
 * when one of its jobs is taken out or sold — the hiring lag is the year,
 * with no constant for it. Mutates the firm; draws nothing. A firm whose mind
 * does not build has no team.
 */
export declare function sizeDevTeam(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): StoredDevTeam | undefined;
/**
 * The month's sizing for every building firm: each January, and any firm not
 * yet sized (a save from before 7.09, a firm coined since). Called once a month
 * before the firms review their sites (dev.ts tickCityGrowth).
 */
export declare function tickDevTeams(s: GameState, parcels: ParcelTable): void;
/**
 * THE TEAM A READER SEES: the stored one, or — for a firm not yet sized this
 * session (a save, a firm founded since the month began) — the same sizing
 * read off the record without storing it, so a read writes nothing.
 */
export declare function teamFor(s: GameState, r: Rival): StoredDevTeam | undefined;
/** A site passed the firm's own development test this month (funded or not): its deal flow (pencils12). Mutates the firm. */
export declare function notePencil(s: GameState, r: Rival, bbl: string): void;
/**
 * The schemes a firm's team holds in month `at` (D1: from commitment to
 * delivery): its plans not yet started and its jobs not yet delivered by
 * then. `exceptBbl` is the scheme being asked about.
 */
export declare function teamHeld(s: GameState, r: Rival, at?: number, exceptBbl?: string): number;
/**
 * PLACES FREE IN THE DEVELOPMENT TEAM in month `at` (step 7 PR 7.09): slots
 * less the schemes it holds then. A builder's land room on the tape and its
 * starts read this, as an acquisition team's deals read rivals.ts dealRoom.
 * Infinity for a firm with no team is never returned: no team, no room.
 */
export declare function devRoom(s: GameState, r: Rival, at?: number, exceptBbl?: string): number;
export declare function hasFreeSlot(s: GameState, r: Rival): boolean;
