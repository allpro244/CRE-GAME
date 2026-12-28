import { BANDS } from "@/shared/reputation";
export { BANDS };
/**
 * INVESTOR REPUTATION — how the people who write equity cheques read a
 * sponsor (CAPITAL_RAISING_PLAN.md §3.4).
 *
 * Two linked numbers per firm:
 *   - a TRACK-RECORD SCORE, −100..+100, the evidence from the firm's own
 *     realised record, judged against what it promised. The player starts
 *     at 0.
 *   - an INVESTOR RANK, the score's place among every living firm. Strict:
 *     exactly one #1, no ties. Investor confidence is a relative good —
 *     each year's money goes to whoever looks best against everyone else
 *     asking (fundraising concentration in private real estate is
 *     well documented; PERE / Preqin fundraising league tables).
 * The band investors act on is the lower of the rank's band and the score's
 * floor band, so the best of a weak field does not unlock pensions.
 *
 * A READOUT OF FACTS, NOT XP. Nothing grants reputation; it is recomputed
 * from the ledger. Scope is investors only: lenders (sponsor.ts), sellers'
 * memory of lowballs and brokers' goodwill are untouched and do not read it.
 *
 * Every number below that is not a citation is a STARTING DESIGN for the
 * owner's intent ("really hard to raise money at the beginning … screwing up
 * has a big impact"), labelled as a shape parameter, to be measured.
 */
import type { GameState, Rival } from "./types";
export type Band = "Toxic" | "Questioned" | "Unknown" | "Emerging" | "Proven" | "Institutional" | "Blue-chip";
export declare const bandIdx: (b: Band) => number;
/** The reference deal: ~$2M of equity in opening-year dollars, carried at inflation. Shape parameter. */
export declare const REF_EQUITY = 2000000;
/** Shrinkage on positive evidence: shrink(x) = x·N/(N+K). Shape parameter. */
export declare const SHRINK_K = 4;
/** An own-money deal's evidence counts at 90% of an investor deal's. Shape parameter. */
export declare const OWN_WEIGHT = 0.9;
/** One piece of evidence on a firm's record. */
export interface Evidence {
    /** Month the result was realised. */
    m: number;
    /** Signed evidence after fault, size, alignment and own-money weights. */
    ev: number;
    /** The points it puts on the score today, faded and weighed: these add up to the score. */
    now: number;
    /** A loss: the month it is off the record. Not there for a building you still hold, whose mark is read each quarter. */
    offM?: number;
    /** Size weight (for experience N); 0 for a credit event. */
    size: number;
    kind: "own" | "investor" | "credit" | "derived" | "warning" | "misconduct" | "fund";
    label: string;
    /** A broken guarantee or the like: fades over 20 years, and keeps the firm Toxic while it lives. */
    misconduct?: boolean;
    /** The building of yours it is about, where you still hold it. */
    bbl?: string;
}
/**
 * THE OUTCOME TABLE (§3.4): investors' actual IRR against the pitch, and their
 * multiple. Making money is not enough — delivering less than promised
 * counts against the sponsor. Rates are fractions (0.12 = 12%).
 */
export declare function outcomeEvidence(actual: number | null | undefined, pitch: number | null | undefined, multiple: number): number;
/**
 * OWN MONEY ON ITS MULTIPLE. Nobody was pitched, so there is no promise to
 * beat — but the deeds show what was paid and what it is worth, and a firm
 * that tripled its equity has shown more than one that got its money back
 * with a little on top. A loss reads off the outcome table as before.
 */
export declare function ownMoneyEvidence(multiple: number): number;
/**
 * HELD, AT THE MARK (owner, Oct 2026: "the highest returns by net worth,
 * never selling, and still a tiny investor reputation"). A track record in
 * the business carries unrealised deals at their appraised value, discounted
 * because a mark is not a sale. A deed held two years or more counts at 60%
 * of what the same multiple would earn realised, a loss as well as a gain
 * (both are estimates), weighed against the whole book; within 10% of cost a
 * mark is noise and counts for nothing. It is dated today and
 * so does not fade while the deed is held; once sold, the exit replaces it.
 */
export declare const UNREALISED_WEIGHT = 0.6;
/** A deal's size weight: (equity ÷ reference)^(1/3) — diminishing returns, so one mega-deal cannot swamp a record. */
export declare function sizeWeight(equity: number, level?: number): number;
/** The player's realised record, as evidence. */
export declare function playerEvidence(s: GameState): Evidence[];
/**
 * A RIVAL'S RECORD (§3.4 "Rivals": same formula, same record).
 *   - PREHISTORY, derived. A firm on the opening roster raised its equity
 *     from investors before the game began, and that capital is the evidence
 *     of a record: 2·log2(equity ÷ reference deal) realised deals, at most
 *     10, dated back from month 0 at three-year intervals, each sized at 15%
 *     of the firm's opening equity and taken as a promise met. $4M of equity
 *     implies 2; $16M, 6; $64M or more, 10. (Shape parameters; the way
 *     regime.ts runs a prehistory for the economy.) It fades like any record
 *     once the firm stops realising deals.
 *   - IN THE GAME, observed. Every deed that left the book is a row on
 *     `Rival.realised` (rivals.ts noteRealised), through the same outcome
 *     table, size, fault and concentration rules as the player's exits:
 *       a syndicated deed on its deal investors' realised IRR against the
 *       net IRR the offering pitched them (rivals.ts jvFund — the job's
 *       projection after the promote, the player's own rule), and on their
 *       multiple; a deal raised before pitches were recorded is judged on the
 *       money alone, as a player deal with no recorded plan is;
 *       a deed lost to its lender at 0x;
 *       an own-money sale, whose multiple nobody outside the firm can see,
 *       as a promise met when the firm sold on its own schedule and as the
 *       table's "missed the plan" row (−8) when it sold in trouble — it sold
 *       on its lender's schedule, not its own.
 *   - A firm in stress (six or more months in trouble) carries a live miss,
 *     −15, halved when the whole city fell with it.
 * It replaced a tenure stand-in (one promise met every three years alive),
 * which credited a firm for existing while the player was credited only for
 * what it sold: a $2.5M start that compounded to $43M over fifty years with
 * a 2.18x deal on its record still ranked 20th of 21 (career bot, seed 9702).
 * Measured and printed by test/reputation.mjs.
 */
export declare function rivalEvidence(s: GameState, r: Rival): Evidence[];
/**
 * A SPINOUT CARRIES PART OF THE TEAM'S RECORD (§3.4 "Rivals"): investors
 * credit the people who did the deals, and the people leaving were `share`
 * of the team that made the record — one of the parent's principals, 1/people
 * (competitor rebuild step 9.11) [D]; it was a flat 0.4, a shape parameter at
 * the middle of a "third to a half" range. Dated as it was so it fades on the
 * same clock. None of the parent's losses or marks.
 */
export declare function inheritRecord(s: GameState, parent: Rival, share: number): {
    m: number;
    ev: number;
    size: number;
}[];
/**
 * WHAT ONE MORE INVESTOR DEAL WOULD DO TO THE RECORD, today, by outcome —
 * the same weights playerEvidence gives a realised syndicate: size on a kept
 * promise, the concentration floor of ×1 on a broken one, ×0.85 when the
 * sponsor's own money is in at 10% or more, and the own-money blend. For the
 * Build desk, so the sponsor sees what it is staking before it pitches.
 */
export declare function dealStakes(s: GameState, equity: number, outsideShare: number): {
    met: number;
    beat: number;
    miss3: number;
    miss8: number;
    lost: number;
};
/** Score a record at month `now`: shrink(positive) + negative, with fading. */
export declare function scoreOf(ev: Evidence[], now: number): {
    score: number;
    n: number;
    deals: number;
    investorDeals: number;
    misconduct: boolean;
};
/** The highest band a score and record allow, before rank (§3.4, floors). */
export declare function floorBand(sc: {
    score: number;
    n: number;
    deals: number;
    investorDeals: number;
    misconduct?: boolean;
}, fund?: boolean): Band;
/** The band a rank holds among `of` firms: top 5% (at least #1), next 10%, 20%, 27%, bottom 38%. */
export declare function rankBand(rank: number, of: number): Band;
/**
 * WHAT THE NEXT BAND NEEDS, against what the record has today — the floors
 * (floorBand) and the rank cut (rankBand) as checklist rows, for the
 * Investors page. Misconduct is its own row: nothing else counts while it lives.
 */
export declare function nextBandNeeds(s: GameState): {
    next: Band;
    rows: {
        label: string;
        have: string;
        need: string;
        ok: boolean;
    }[];
} | null;
export interface FirmStanding {
    id: string;
    name: string;
    score: number;
    n: number;
    rank: number;
    band: Band;
    sizeRank: number;
    eq: number;
}
/**
 * SCALE OPENS DOORS (owner, Oct 2026). Money follows the biggest names:
 * fundraising concentrates in the largest managers, who also draw on capital
 * from well beyond their own city. A firm's place on the street BY EQUITY
 * multiplies what investors put in per dollar of its own, how fast they
 * commit, and how much out-of-town money it can reach — 1x at the median
 * firm, rising to 2x at the top. Read from the quarterly ranking.
 */
export declare function scaleMult(s: GameState): number;
/** The same reach for a rival, off its own place by equity at the last quarterly ranking (1 before it is ranked: a new name is small). */
export declare function rivalScaleMult(s: GameState, r: Rival): number;
/**
 * THE STREET'S RANKING. Every living firm, scored and placed. Ties break
 * deterministically — score, then experience, then age, then id — so no RNG
 * stream is drawn and the economy's random draws never move.
 */
export declare function rankStreet(s: GameState): FirmStanding[];
/** What the player's record and rank say today, with the breakdown. */
export interface Reputation {
    score: number;
    n: number;
    deals: number;
    rank: number;
    of: number;
    /** 100 = #1, 0 = last. */
    percentile: number;
    /** The band computed today (before the stability rule). */
    bandNow: Band;
    /** The band investors act on (after the stability rule). */
    band: Band;
    evidence: Evidence[];
    /** Below Unknown: when the losses have faded enough for the next band as things stand, and what one more profitable deal of your usual size adds. */
    mend: {
        fades: {
            m: number;
            band: Band;
        } | null;
        deal: {
            equity: number;
            by: number;
        } | null;
    } | null;
}
/** The score today and with this building sold for its money (before tax), the band investors would act on then, and the next multiple a sale counts for more at, with the score there. */
export declare function recordAfterSale(s: GameState, bbl: string, equityIn: number, equityOut: number): {
    score: number;
    after: number;
    band: Band;
    next: {
        mult: number;
        after: number;
    } | null;
} | null;
export declare function reputationNow(s: GameState): Reputation;
/**
 * THE QUARTERLY READ (investor-reporting cadence). Mutates `s.reputation`.
 * Downgrades are immediate; an upgrade needs two consecutive quarters at the
 * new band, so one quarter's noise does not flip it.
 */
export declare function updateReputation(s: GameState, held?: {
    bbl: string;
    equityIn: number;
    multiple: number;
    years: number;
}[]): void;
/**
 * HOW INVESTORS READ A RIVAL when it raises: its band at the last quarterly
 * ranking (updateReputation), or — for a firm founded since — the floor its
 * own record allows, which is Unknown for a new name and more for a spinout
 * carrying its team's record. Rank is not recomputed here: it draws nothing
 * and is cheap, but the street's order is a quarterly read like the player's.
 */
export declare function rivalBand(s: GameState, r: Rival): Band;
/**
 * WHAT INVESTORS WILL SIGN, BY BAND (§3.4, the band table). `perOwn` is the
 * most outside equity per $1 of the sponsor's; `hurdles`/`promotes` the
 * waterfall (`promotes[k]` applies above `hurdles[k]`); `devFee` and `amFee`
 * the fees the sponsor may charge (§4.1, read by the fee step); `investor` who
 * writes the cheque. Starting design values from the plan's table, which
 * cites small-sponsor syndication and institutional JV practice; not tuned.
 */
export interface BandTerms {
    perOwn: number;
    hurdles: number[];
    promotes: number[];
    devFee: number;
    amFee: number;
    investor: string;
    guarantee: boolean;
}
export declare const BAND_TERMS: Record<Band, BandTerms>;
/** The terms the player raises on today. */
export interface PlayerTerms extends BandTerms {
    band: Band;
    /** What a firm of your size draws from a pool, over what a middling one does (investors.rs scale_at). */
    reach: number;
}
export declare function playerTerms(s: GameState): PlayerTerms;
/** The waterfall in a line: "9% pref · 20% to you above 12% · 30% above 18%". */
export declare function termsLine(t: {
    hurdles: number[];
    promotes: number[];
}): string;
