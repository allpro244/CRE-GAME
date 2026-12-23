import { OUT_OF_TOWN } from "@/shared/contractors";
export { OUT_OF_TOWN };
import type { BuiltClass, Econ, GameState } from "./types";
export declare const OHP = 0.12, BID_SLOPE = 0.35, BID_SD = 0.06;
/** Head-office overhead (general and administrative) on what a contractor bills: CFMA's annual survey, ~3-4% of revenue [S] (not a job's general conditions, which RSMeans puts at 5-15% of cost and which sit in the bid). */
export declare const OVERHEAD = 0.035;
/** Net margin on repair and service work [S: CFMA, GC net margins 2-3%]. */
export declare const MAINT_NET = 0.02;
export declare const CAPITAL_YEARS = 0.1;
/** How fast the index follows its winning bids: an eight-month memory [K]. */
export declare const INDEX_RHO = 0.12;
/** Crews a contractor's share drifts toward its share of the work over, months [K: crews follow the order book over about three years]. */
export declare const SHARE_TAU_M = 36;
/** A failed contractor's crews: half find another contractor, half leave the trade (US construction lost ~30% of its workforce 2006-11) [K]. */
export declare const CREW_LEAVE = 0.5;
/** How many general contractors a town like this carries, and the most a newcomer starts with. */
export declare const N_GC = 5, ENTRANT_SHARE = 0.08;
/**
 * BONDING CAPACITY. A public or institutional job needs a performance bond,
 * and a surety writes a contractor about 10-20x its working capital in total
 * backlog [S: surety underwriting practice]; 25x here counts its net worth
 * beyond working capital. A contractor whose book would pass that does not
 * bid, which is what stops one firm taking the town's whole order book, and
 * what a loss-making year costs it beyond the loss.
 */
export declare const BOND_MULT = 25;
/**
 * THE OUT-OF-TOWN BUILDER (2026-12-09). The town's own contractors were the
 * only bidders, so a job they were too booked for had no other price: each
 * bid climbs BID_SLOPE for every unit its book runs past its crews, without
 * limit. Measured on the reference town (seed 12007, eight years): a 26,000
 * sf job bid about at the index, 130,000 sf 23-41% over direct cost, 260,000
 * sf (half the town's whole construction workforce) 34-62%; a 38,600 sf
 * office in a browser game's second month drew a lowest bid of 44%. BID_SLOPE
 * was calibrated on bids 10-15% under cost in a lull and 15-30% over in a
 * boom; 44-62% is the line run past everything it was fitted to.
 *
 * What bounds it in life is that the trade is not closed. A regional or
 * national builder will take a job the locals cannot staff: it brings its
 * crews and pays them to live away from home. Its price does not depend on
 * how booked this town is; it is the same direct cost, the same overhead and
 * profit, plus the travel:
 *
 *   TRAVEL = labour's share of hard cost x per diem / a day's loaded pay
 *          = 0.45 x $178 / (8 h x $50.92) = 0.197
 *
 *   0.45    on-site labour's share of hard cost: the cost index's own
 *           LABOUR_SHARE (market.ts; RSMeans / BLS construction cost shares) [S]
 *   $178    the federal standard per diem for a day away, lodging $110 and
 *           meals $68 (GSA, FY2025 and FY2026 standard CONUS rate); private
 *           contractors pay travelling craft $125-180 a day [S]
 *   $50.92  an hour of construction labour to its employer, wages $35.47 and
 *           benefits $15.45 (BLS Employer Costs for Employee Compensation,
 *           construction, December 2025) [S]
 *
 * A ratio of two prices of the same year, so it holds in any year's dollars.
 * The builder bids every tender, the reference one included, with the same
 * estimating error as anybody (BID_SD), and wins when the lowest local bid is
 * above its own: about 32% over direct cost, just past the top of what the
 * local bids were calibrated on. Its crews are not the town's, so a job it
 * builds loads no local contractor's book and no local crew (dev.ts jobLoad),
 * its margin is earned outside the town (no book here, like the nation's
 * other firms), and it does not fail on this town's cycle. It is not in
 * `firms`; a job it holds carries OUT_OF_TOWN as its contractor.
 */
/** A day away, in days of a site worker's loaded pay: the $178 per diem over 8 h at $50.92 (above) [S]. */
export declare const PER_DIEM_DAY: number;
export declare const TRAVEL: number;
/**
 * ...AND ITS SITE TEAM (2026-12-09). The crews are in proportion to the work;
 * the people who run a site are not. A superintendent, a project manager and
 * the site office are a job's general conditions, which run 5-15% of cost
 * (RSMeans, as OVERHEAD above) [S]: on a typical job, the midpoint. Brought
 * from out of town they live away at the same per diem (their pay taken as a
 * site worker's, which understates nothing the per diem does not) [D]. That
 * is a sum per job, not per foot, so as a markup it is this over the job's
 * load in typical jobs: 4.4% on a typical job, 17% on a 6,500 sf one. The
 * out-of-town builder was taking small jobs whenever the town was booked, at
 * the price of a large one; a national builder does not mobilise a site team
 * for a corner shop, and this is why.
 */
export declare const SITE_TEAM_TRAVEL: number;
export declare const OUT_OF_TOWN_NAME = "Continental Builders (out of town)";
/** Who holds a job, by the id on it: one of the town's contractors, or the out-of-town builder. Null for a contractor since gone (the job is out to tender). */
export declare function contractorName(e: Econ, gc: number | undefined): string | null;
/** The floor area of a typical job (dev.ts TYPICAL_SF): one crew-load. */
export declare const GC_JOB_SF = 26000;
/** A typical job's months in the ground (BUILD_MONTHS, stock-weighted). */
export declare const JOB_MONTHS = 24;
export declare const NAMES: string[];
export interface Contractor {
    id: number;
    name: string;
    /** its share of the region's construction workforce */
    share: number;
    /** capital, in the town's dollars */
    cash: number;
    foundedM: number;
    failedM?: number;
    /** jobs won, ever */
    won: number;
}
export interface ContractorBook {
    firms: Contractor[];
    /** the index's markup: the average winning bid over direct cost, smoothed */
    idx: number;
    seq: number;
    /** months since the last entrant, so a crowd does not arrive at once */
    lastEntryM: number;
    /** crews that left the trade with a failure this month (read by tickCrews) */
    crewLoss: number;
    /** the contractors have their capital: struck as the book opens, the month the region's crews are first counted (contractors.rs strike_book) */
    funded?: boolean;
    /** this month's winning bids, for the page and probes */
    last?: {
        m: number;
        bids: {
            who: string;
            gc: string;
            markup: number;
            sf: number;
        }[];
    };
    /** contracts signed at a groundbreak since the last month's index was struck (signContract): they are winning bids too, and the index counts them */
    signed?: {
        who: string;
        gc: string;
        markup: number;
        sf: number;
        w: number;
    }[];
}
/** A job's own tender, quoted: who would win it today and at what markup over direct cost, and that price against the cost index a plan is otherwise priced at. */
export interface TenderQuote {
    gc: number;
    name: string;
    markup: number;
    ratio: number;
}
/**
 * THE PRICE A JOB WOULD BE LET AT TODAY (2026-12-09). A developer has the
 * contractor's number before the loan closes: the drawings go out to tender,
 * the bids come back, and the budget and the loan are struck on the one that
 * won. The plan used to be priced at the INDEX, the town's average winning
 * bid, and the contract was then let at this job's own bid a month after
 * ground broke; the difference landed as a change order. The same quantity
 * with two answers (CLAUDE.md, fake number three), and not a small one: a
 * contractor's markup rises with how far the job overbooks its crews, so a
 * job larger than the town usually builds is let well above the average.
 * Measured on two seeds over twenty years (254 awards): under 40,000 sf the
 * contract landed 14% under to 15% over the plan (median 1% under); over
 * 40,000 sf, a median 11% over and up to 27%; a 16-floor office the player
 * drew was let $6.24M over a $23.5M plan, $5.19M of it onto equity.
 *
 * This is that tender, run on the day's books without awarding anything: the
 * same bid function, the same contractors, the same key (so a job that breaks
 * ground the month it is priced signs at exactly this number, signContract).
 * `ratio` is the bid against the index the cost index already carries: a
 * plan's hard cost times it is direct cost times one plus this job's bid.
 * Reads only. Null before the contractors have a book (the opening month),
 * where a plan is priced at the index as before.
 */
export declare function tenderQuote(s: GameState, bbl: string, sf: number): TenderQuote | null;
/**
 * A STALLED FRAME, RE-LET (2026-12-09). Whoever takes over a job a sponsor
 * could not finish re-lets what is left to build: the dead sponsor's cost to
 * complete was priced at its own contractor's bid (`wasBid`), and the work
 * left goes out to tender again today, at this job's own bid. The hard share
 * of the cost to complete is repriced by the ratio of the two; the takeover's
 * budget and loan are struck on that, and the job signs at the new bid. It
 * used to start at the dead sponsor's number and be let a month later, the
 * difference landing as a change order. A frame whose contractor is not on
 * record (a save from before this) is repriced against the index, which is
 * what the award did.
 */
export declare function takeoverPrice(s: GameState, bbl: string, sf: number, costToComplete: number, wasBid: number | undefined): {
    cost: number;
    bid?: {
        gc: number;
        name: string;
        markup: number;
    };
};
/**
 * THE CONTRACT IS SIGNED AT THE GROUNDBREAK, at the bid the plan was priced
 * on (tenderQuote, carried on the plan). The job has its contractor and its
 * price from day one, so the month's tender passes it by and no award moves
 * its budget; the index still counts the bid (`signed`). A job with no quote
 * on its plan (a takeover of a stalled frame, a save from before this) is
 * tendered in the month's tick as it always was.
 */
export declare function signContract(s: GameState, job: {
    bbl: string;
    sf: number;
    gc?: number;
    gcBid?: number;
}, bid: {
    gc: number;
    markup: number;
} | undefined, who: "player" | "firm"): void;
/**
 * THE MONTH: tender what broke ground, the index (the month's winning bids and
 * a typical job at the bid it is expected to draw), the contractors' books,
 * failures and entrants. The cost index is the input index times one plus the
 * index's markup (econ.rs build_cost).
 */
export declare function tickContractors(s: GameState): void;
/**
 * THE TENDER A TYPICAL BUILDER EXPECTS, BY THE JOB'S SIZE (2026-12-11).
 *
 * The land market's residual prices what a typical builder can pay for the
 * dirt, and it priced the hard cost at the cost index: the town's average
 * winning bid. But the bid a job is let at is not the average one. Part of
 * it is the builder's season (each bidder's estimate of this site's drawings,
 * BID_SD, keyed on the site and its season: value.ts siteSeason), which is
 * the builder's and stays on the job. Part of it is not: a contractor's
 * markup rises with how far the job overbooks its crews, and a 50,000 sf job
 * overbooks them twice as far as a 25,000 sf one for whoever builds it.
 * Measured (tools/tender-size.mjs, seeds 550991, 12007 and 11 at months 24,
 * 72, 144 and 216, 400 sites a size): see the table in the PR and in the
 * tool's header.
 *
 * So the residual prices each scheme at the tender its size is expected to
 * draw: the expected LOWEST bid over every bidder's estimate error, each
 * local contractor bidding from its own book (and only those whose bonding
 * the job fits), the out-of-town builder at its own price. One bid function,
 * the same as tenderQuote; only the estimate errors are integrated out
 * instead of read for one site. Struck once a month as the month closes
 * (sim.ts tickMonth, strikeExpectedTenders), on the books the desk quotes
 * against until the next month: struck at the contractors' own tick it missed
 * the month's groundbreaks and crew queue, and sat 3-5% off the desk's
 * tenders at every size in some months (seeds 550991 m216, 12007 m72). At
 * EXP_LOADS job sizes, read by interpolation (expectedTenderRatio), so the
 * residual's hot path reads an array and not the contractors' books.
 *
 * E[min_i X_i] for independent X_i ~ N(a_i, BID_SD^2) is
 * lo + integral from lo of prod_i (1 - Phi((x - a_i)/BID_SD)) dx, with lo far
 * enough under the lowest mean that the survival is 1 there [D].
 */
/** The job sizes the expected tender is struck at, in typical jobs (GC_JOB_SF): 1,300 to 520,000 sf. */
export declare const EXP_LOADS: number[];
/** Strike the month's expected tenders onto the economy (`econ.tenderExp`); nothing before the contractors have a book. */
export declare function strikeExpectedTenders(s: GameState): void;
/**
 * The hard cost a typical builder expects a job of `gsf` gross feet to be let
 * at, against the cost index (`econ.costIdx`, which carries the town's average
 * winning bid): 1 before the contractors have a book. Linear in the log of
 * the size between the struck sizes, flat past the ends.
 */
export declare function expectedTenderRatio(e: Econ, gsf: number): number;
/** The trades' month as a cause: how booked they are and the index markup. */
export declare function whyTrades(s: GameState): number;
/** For pages and probes. */
export declare function contractorsOf(e: Econ): Contractor[];
export declare const GC_BUILT: readonly BuiltClass[];
