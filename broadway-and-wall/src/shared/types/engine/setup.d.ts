import { RIVAL_CAPITAL, DEFAULT_SETUP, SANDBOX_CASH, CASH_MIN, CASH_MAX, FIELDS, HOME_OPTIONS, CLOCK_OPTIONS, describeSetup } from "@/shared/setup";
export { RIVAL_CAPITAL, DEFAULT_SETUP, SANDBOX_CASH, CASH_MIN, CASH_MAX, FIELDS, HOME_OPTIONS, CLOCK_OPTIONS, describeSetup };
/**
 * THE WORLD YOU ARE DEALT, CHOSEN RATHER THAN ROLLED.
 *
 * The setup page asks about the PLAYER — the firm, the money, the family
 * book — and about which generation of capital owns the town. It never asks
 * about the economy: the economy is simulated (regime.ts runs the national
 * model for decades before month one) and the player meets it on the tape.
 * Owner, Oct 2026: "I don't want presets ... or eras in general. I want a
 * simulated economy." Every option is a state the engine already models,
 * never a multiplier — CLAUDE.md, "DIFFICULTY IS AN OUTPUT, NOT A DIAL".
 *
 * THE DEFAULT IS TODAY'S GAME, EXACTLY. `DEFAULT_SETUP` takes the same draws
 * in the same order as a newGame with no setup at all; test/setup.mjs proves
 * it with a state hash over two seeds and twenty years.
 *
 * WHAT WAS ASKED FOR AND IS NOT HERE, and why, so nobody adds it as a dial:
 *
 *  - SHOCK FREQUENCY. swans.ts has two hazards (TRADE_HAZARD_YR 1/22,
 *    USE_HAZARD_YR 1/30), and both are calibrations to the historical count
 *    of level events per city per century. They are not a menu of real
 *    regimes; a "calm decades" setting would be the same constant turned
 *    down. The real spread — some careers see one level event, some nine —
 *    is already in the draw, and the seed is what deals it.
 *  - ZONING REGIME. zoning.ts has one rezoning process (a base rate scaled by
 *    scarcity) and one variance desk. There is no permissive/restrictive pair
 *    of real regimes to choose between, and inventing one means two new
 *    unmeasured constants.
 *  - ANYTHING ABOUT THE ECONOMY: era, rates, credit climate, cycle phase.
 *    These are outputs of the pre-history (regime.ts), not inputs.
 *  - RIVAL COUNT as a free number. How many firms a town supports is an
 *    output — rivals are raised and fail over the run (rivals.ts). What can
 *    honestly be chosen is WHICH GENERATION of capital owns the town on day
 *    one; see FIELDS.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { sourceOf } from "./firmMind";
export type FieldChoice = "standard" | "prefunds";
export type HomeChoice = "any" | "core" | "middle" | "edge";
export interface GameSetup {
    v: 1;
    field: FieldChoice;
    /** 0 = start from nothing; 2-4 = a small family portfolio. */
    inherit: 0 | 2 | 3 | 4;
    /** Where the family's buildings are, by location tier. Only read with inherit. */
    home: HomeChoice;
    firmName?: string;
    /** Unlimited capital, no bankruptcy, no records, no goals, no milestones. */
    sandbox: boolean;
    /**
     * IRONMAN: one save, written by the game. No named saves, no loading an
     * earlier one, no yearly rewind points, no export and no testing money.
     * A decision stands. It changes the save rules, never the world: the
     * economy and the town are dealt exactly as in any other run.
     */
    ironman?: boolean;
    island?: string;
    size?: string;
    dev?: string;
    cash0?: number;
    goal?: string | null;
    clock?: "decisions" | "opportunities" | "everything";
    /** "never" keeps broker first looks off the clock (GameState.brokerStops). */
    brokerStops?: "affordable" | "never";
    /** Rival firm entry waits on the city's investor pool (GameState.poolEntry). On unless turned off. */
    poolEntry?: boolean;
    /** Rivals raise on their investor record (GameState.rivalReputation). On unless turned off. */
    rivalReputation?: boolean;
    /** Deal-by-deal rivals raise each job on their band's terms (GameState.rivalDealTerms). On unless turned off (owner, Oct 2026: a realistic street is the default). */
    rivalDealTerms?: boolean;
    /** Ignored since step 7 PR 7.13: the town's builders are always competitor firms (GameState.builderFirms). Kept so old setups still parse. */
    builderFirms?: boolean;
    spectator?: boolean;
    /** How much the town's competitors raised before you arrived (RIVAL_CAPITAL). Absent = medium. */
    rivalCapital?: RivalCapital;
    /** How much of the town is park (citygen PARK_AMOUNTS). Absent = the usual. The store applies it. */
    parks?: "low" | "medium" | "high";
    /** Which street generator cuts the town (citygen STREET_PLANS). Absent = classic. The store applies it. */
    streets?: "classic" | "natural";
}
/**
 * HOW MUCH THE COMPETITORS START WITH. Which town you play in: one whose
 * incumbents keep a sliver of cash beside their books, or one full of dry
 * powder. It scales each opening firm's cash reserve (rivals.ts initRivals:
 * its own place under SUCCESSOR_DRY_SHARE of its equity, times this) and
 * nothing else. It scales dry powder, not who owns what: how many firms the
 * town has, their kinds and their books come from the ownership data
 * (composition.ts), and funds raised later are raised from the market as it is.
 * The multipliers are the setup's range, a judgement [K].
 */
export type RivalCapital = "vlow" | "low" | "medium" | "high" | "vhigh";
export declare const rivalCapitalMult: (c?: RivalCapital) => number;
export declare function fieldRoster<T extends Parameters<typeof sourceOf>[0]>(field: FieldChoice | undefined, firms: T[]): T[];
export declare function normalizeSetup(p: Partial<GameSetup> | undefined): GameSetup;
/** What the paper calls the firm in a headline: the name less its corporate suffix. */
export declare function shortFirmName(name: string): string;
/** True when nothing on this setup moves the world off the standard draw. */
export declare function isDefaultWorld(s: GameSetup | undefined): boolean;
/**
 * THE FAMILY'S BUILDINGS COME IN AS AN OPENING EQUITY POSITION, IN KIND.
 *
 * No cash moves, so nothing is booked to `bought`: the family contributes
 * deeds, not dollars, and `pnpm conserve`'s identity (Dcash against the
 * ledger) is untouched by construction. Two things that ARE money are booked
 * the way every closing books them:
 *   - tenant deposits come across with the roll through genRentRoll →
 *     moveDeposit, cash in and liability up, which the identity counts;
 *   - the loan is real paper on a real desk (originate), sized by the desk's
 *     own tests at the transfer, and serviced from month one.
 * The deed ledger opens with the contributed equity (appraisal less loan) as
 * the equity in, dated month zero, so returns-to-date and the exit IRR read a
 * real basis. Tax basis is the appraisal: an inherited deed takes a stepped-up
 * basis at fair market value (IRC §1014).
 *
 * Buildings are picked deterministically off the seed (not off `s.rng`), from
 * built stock no rival owns, so the rest of the world's draws do not move.
 */
export declare function inheritPortfolio(s: GameState, parcels: ParcelTable): string[];
/** True when this run plays under ironman save rules. */
export declare const isIronman: (g: {
    setup?: Partial<GameSetup> | null;
} | null | undefined) => boolean;
