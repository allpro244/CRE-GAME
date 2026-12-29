import { FUND_MGMT_FEE, FUND_PREF, FUND_PROMOTE, FUND_LP_REVIEW_M, FUND_BORROW_CAP } from "@/shared/fund";
export { FUND_MGMT_FEE, FUND_PREF, FUND_PROMOTE, FUND_LP_REVIEW_M, FUND_BORROW_CAP };
/**
 * THE FUND — LP capital that is not yours.
 *
 * Second cash account: `s.fund.cash` is vehicle cash; `s.cash` remains GP
 * liquidity. The promote is a transfer between them (combined Δcash = 0), so
 * conserve on (cash + fund.cash) stays honest. See PRINCIPAL_CALLS.md #4 and
 * HANDOFF_PRINCIPAL.md §7.
 *
 * Calibrated industry constants (cited):
 *   pref 8% — typical closed-end CRE preferred return
 *   promote 20% — standard promote over pref
 *   investment period 5y / life 10y — common closed-end shape
 */
import type { GameState } from "./types";
/** Investment period (months) of the player's own LPA. Shape: typical closed-end CRE. Competitors' closed-end funds run their mind's period instead (CAPITAL row life[0] [S], rivals.ts rivalPeriodOpen, step 6.07). */
export declare const FUND_INVEST_M = 60;
/** Fund life (months). [S~: closed-end real estate funds usually run about ten years (Altus Group, "How are real estate funds structured"); IREI sponsor report 2026 puts wind-down at 5-12 years.] */
export declare const FUND_LIFE_M = 120;
/** GP co-invest as share of commitments: 3.5% average across 1,503 private-equity funds (UNC Institute for Private Capital, "Do GP Commitments Matter?") [S~: private equity, no real-estate-specific figure found; 2-5% practice]. */
export declare const FUND_GP_COINVEST = 0.03;
/**
 * HOW FAR THE FUND HAS PUT ITS MONEY TO WORK, as the LPs read it at a review.
 * `deployed` is the equity the vehicle has written into buildings — purchase
 * and construction cheques, recycled proceeds included — off its own ledger:
 * the purchase and day-one build flows, plus the construction draws that
 * settle through the deed ledger (`deedInvested`). Without those a job's
 * draws after day one — about 45% of its equity (dev.ts equityAtClose) — read
 * as not invested, and a fund building out its commitments looked idle.
 * `behindM` is how many months the fund trails an even pace through its
 * investment period: the period is, by definition, the window to commit the
 * fund, so an even pace is the least it can ask [M]. Real pacing is faster —
 * about a quarter of commitments called in year one and half by year two
 * (Takahashi & Alexander, Yale, 2002) — so this reads lenient. The period is
 * this fund's own (`investEndM` − `raisedM`), meaningful until a vote moves
 * `investEndM`. Pure: the desk and the engine read one answer.
 */
export declare function fundDeployment(f: PlayerFund, month: number): {
    deployed: number;
    behindM: number;
    nextReviewM: number;
};
/**
 * THE PACE ARITHMETIC, for any closed-end vehicle — the player's fund and a
 * competitor's (one rulebook, PARITY_PLAN.md §3: the same LPs on the same
 * LPA). `behindM`: months behind an even pace through the period
 * [raisedM, investEndM) at `deployed` of `size`; `nextReviewM`: the next
 * annual review after `month`. Pure.
 */
export declare function deploymentPace(raisedM: number, investEndM: number, size: number, deployed: number, month: number): {
    behindM: number;
    nextReviewM: number;
};
/** Would the LPs end a period running at this pace at a review in `month`? A full review cycle behind (lpWouldEndPeriod), inside the period. Pure. */
export declare function lpWouldEndPace(raisedM: number, investEndM: number, size: number, deployed: number, month: number): boolean;
/**
 * WOULD THE LPs VOTE THE INVESTMENT PERIOD OFF AT THIS REVIEW? A full review
 * cycle behind an even pace — the fund has not reached where an even pace
 * would have put it at the LPs' LAST meeting — so the review threshold is the
 * review cadence itself, not a tuned margin. In year one that is a fund that
 * has bought nothing; by year two, under a fifth of a five-year fund. Only a
 * fund still inside its period, with its own ledger (an old save without
 * `flows` cannot say what it deployed), and not already voted.
 */
export declare function lpWouldEndPeriod(f: PlayerFund, month: number): boolean;
/** The most the vehicle may owe its GP, interest included — FUND_BORROW_CAP of commitments. Pure: the desk, the docket and the engine read one answer. */
export declare function fundAdvanceCap(f: Pick<PlayerFund, "size">): number;
/** What the GP may still advance before the vehicle reaches its cap. */
export declare function fundAdvanceRoom(f: Pick<PlayerFund, "size" | "gpAdvance">): number;
/**
 * A DISCRETIONARY ACTION CANNOT TAKE THE VEHICLE PAST ITS CAP. The LPA forbids
 * the GP to lend the fund more than FUND_BORROW_CAP, so a refinance with a
 * paydown, a payoff, a renovation or a groundbreak on a fund deed that would
 * need a GP advance beyond it is refused. Obligatory bills — debt service, a
 * balloon, a cure, a deposit handed back — are not refused; they take the
 * vehicle to default at the next close. Null when `after` is within the cap or
 * the advance did not rise.
 */
export declare function advanceCapRefusal(before: GameState, after: GameState): string | null;
/** An action's result, refused when it would take the vehicle past its cap (advanceCapRefusal). */
export declare function withinAdvanceCap<R extends {
    s: GameState;
    err?: string;
}>(before: GameState, r: R): R;
export interface PlayerFund {
    /** Vintage month. */
    raisedM: number;
    /** Total LP + GP commitments. */
    size: number;
    /** Still uncalled. */
    uncalled: number;
    /** Vehicle cash — second account. */
    cash: number;
    /** Cumulative capital called (LP + GP). */
    called: number;
    /** Cumulative distributions to all partners (ex-promote). */
    distributed: number;
    /** Promote paid to GP to date. */
    promotePaid: number;
    /** Pref accrued unpaid (simplified). */
    prefAccrued: number;
    /** Contributed capital already returned, LP and GP alike. Promote waits for all of it. */
    capReturned?: number;
    /** Sponsor portion of capReturned. Further calls are entirely LP money. */
    gpCapReturned?: number;
    /** Sponsor portion of unpaid preferred return, accrued on outstanding principal. */
    gpPrefAccrued?: number;
    /** Outside investor receipts, including distributions in kind. */
    lpDistributed?: number;
    investEndM: number;
    lifeEndM: number;
    pref: number;
    promote: number;
    gpCommit: number;
    /** The friends-and-family share of LP commitments: tied up in the vehicle until it settles (syndicate.ts ffAvailable). */
    ffCommit?: number;
    /**
     * Every call and payout, by month: `amt` above zero was called, below zero paid out; `you` is your part of it, the
     * promote included; `bbl` the building it was called for. A save from before it was kept starts it at its next move.
     */
    moves?: { m: number; amt: number; you?: number; bbl?: string }[];
    /** Life settled — remaining cash distributed, outcome recorded. */
    settled?: boolean;
    /** True when LPs did not get their capital back. Blocks the next raise. */
    failed?: boolean;
    /**
     * THE EXTENSION. A fund whose life ends with buildings still in it does not
     * vanish on the date: LPAs grant the GP extensions to sell out (two one-year
     * extensions is the market norm). Until this month the vehicle keeps
     * operating and selling; at it, whatever is left is bought in by the sponsor
     * at NAV (see windDownFund in sim.ts).
     */
    extendedTo?: number;
    /**
     * GP ADVANCES OUTSTANDING, interest included. What the sponsor paid for the
     * vehicle's buildings when the vehicle had neither cash nor commitments left
     * to call — an LPA lets the GP advance to protect an investment, and repays
     * it ahead of any distribution. The sponsor's receivable, the vehicle's
     * liability. It bears interest at the sponsor's own line rate (credit.ts
     * locRate), accrued monthly into the balance (tickFund): the price of the
     * money the sponsor puts up, which is its cost of funds. LPAs price a
     * partner's advance at an arm's-length bank rate or the GP's cost of funds
     * [S: Wells Real Estate Fund XII/XIII LP, S-11 (1999): partner loans at a
     * rate no higher than unrelated banks charge for comparable loans; LPA
     * clause sampled by Law Insider, "Loans to the Partnership": the greater of
     * the GP's actual cost of funds or WSJ prime + 200 bp, reset monthly]. It
     * was carried at cost with no interest, which handed the sponsor's money to
     * the LPs and hid what a levered vehicle cost to run (F19, 2026-11-27: a
     * $1.45M advance on a $2.5M fund, free). A rival's vehicle covers the same
     * hole from its own line (rivals.ts), priced by the same arithmetic
     * (rivalDebt.ts lineRatePct), so one rule. See settleVehicleDeedFlow and
     * vehiclePay in types.ts.
     */
    gpAdvance?: number;
    /** Raised under the limits, the promote's give back and the rising cost of kept deals. Unset on older funds, which keep their terms. */
    terms?: number;
    /** You lend the fund what it is short each month. Unset or false, its bills go unpaid. */
    lend?: boolean;
    /** The month its unpaid bills began; at 90 days its investors remove you. */
    shortM?: number;
    /** Promote you gave back at its end, to investors short of their money and preferred return. */
    gaveBack?: number;
    /** The part of `gpAdvance` that is interest accrued and not yet paid — repaid first (types.ts repayAdvance). */
    advInterest?: number;
    /** Interest ever accrued on GP advances, paid or not — the vehicle's cost of the sponsor's money. */
    advInterestTotal?: number;
    /**
     * The month the LPs voted to end the investment period because the fund
     * was not investing (tickFund, FUND_LP_REVIEW_M). Unset while the period
     * runs its course.
     */
    lpEndedM?: number;
    /**
     * The month the vehicle DEFAULTED: its GP advance passed the LPA's borrowing
     * cap (FUND_BORROW_CAP) with no cash and nothing left to call. The LPs
     * removed the GP and wound the fund up; it settles failed (settleFund).
     * Unset on every fund that did not default (and on old saves: one already
     * past the cap defaults at its first close, announced).
     */
    defaultM?: number;
    /**
     * Equity the vehicle put into its buildings through the deed ledger rather
     * than its own purchase and build flows: a job's construction draws after
     * the day-one cheque, and any purchase consideration settled through the
     * sponsor's account (types.ts settleVehicleDeedFlow). Those reach `flows`
     * as "works" and "acquired" only for what its own cash paid, so `fundDeployment` reads
     * them here. Zero at the raise; unset only on a save from before it was kept.
     */
    deedInvested?: number;
    /**
     * THE LEDGER CANNOT SAY WHAT THIS FUND DEPLOYED: a fund saved before
     * `deedInvested` (or before `flows`) that had already put money out. Its
     * construction draws after each day-one cheque went unrecorded, and a
     * finished job leaves no record to rebuild them from, so `fundDeployment`
     * would read a building fund as idle and the LPs' review would end a period
     * that was on pace. Set once by save.ts; the review then leaves that fund
     * alone (an unmeasurable pace is not a slow one). A fund that had deployed
     * nothing is measurable, zero, and keeps its review.
     */
    deployUnmeasured?: boolean;
    /** Last month the vehicle made a scheduled distribution. */
    lastDistM?: number;
    /**
     * Deeds that went to the LPs' liquidating trust in kind at the wind-down —
     * the sponsor could not buy them in. A fund that ends that way was not
     * "raised and returned", whatever its DPI reads.
     */
    inKind?: number;
    /**
     * THE VEHICLE'S OWN LEDGER (2026-10, CAPITAL_RAISING_PLAN.md §0.5). Every
     * dollar into or out of `cash`, by kind, written by `moveFundCash` at the
     * one place each movement happens. `invariants.ts` holds `cash` to the sum:
     * a write that bypasses it is money in the vehicle nobody can account for.
     * Absent on saves written before it; the check skips those.
     */
    flows?: Partial<Record<import("./types").FundFlowKind, number>>;
    /**
     * THE RIGHT-PURSE IDENTITY. `deedTagged` is every owner-side dollar booked
     * against a live fund deed (`logBooks`, signed: + into the owner, − out);
     * `deedSettled` is what the vehicle actually settled for those bookings
     * (`vehicleCollect` / `vehicleReimburse`, GP advances included) and the
     * `purchase` / `sale` flows callers moved directly. They must agree: a
     * fund deed's money landing in the sponsor's account, or the sponsor paying
     * the LPs' bills, shows up as the gap.
     */
    deedTagged?: number;
    deedSettled?: number;
    /** The management fee the LPA signed (a year, FUND_MGMT_FEE at the raise), and what it has paid the sponsor. */
    mgmtFee?: number;
    feesPaid?: number;
}
/**
 * THE SPONSOR'S NOTE ON THE LIQUIDATING TRUST. What the waterfall paid the
 * GP out of an in-kind distribution — the advance (senior), the co-invest's
 * pro-rata share and any promote — is a claim on the trust, not cash: the
 * trust pays it as it sells the buildings. Carried at face in net worth
 * (the trust's assets were marked at NAV the day it was formed) and paid in
 * equal monthly instalments over TRUST_NOTE_M months — a stated
 * simplification of a trust's sell-down, not a calibrated schedule.
 */
export interface TrustNote {
    balance: number;
    monthly: number;
    fromM: number;
}
export declare const TRUST_NOTE_M = 12;
/** Two one-year extensions — the common LPA term for a closed-end real estate fund. */
export declare const FUND_EXTENSION_M = 24;
/** Live vehicle still inside its life (not yet settled). */
export declare function fundIsLive(s: GameState): boolean;
/**
 * THE FUND'S SHARE OF THIS PURCHASE, 0-1: your pick on the deal, or the default,
 * the fund when its cash and uncalled money cover the equity under the largest
 * loan in town, and you when they do not. 0 when no fund is buying.
 */
export declare function fundSplitOf(s: GameState, parcels: ParcelTable, bbl: string, price: number): number;
/**
 * THE CHEQUES A SPLIT PURCHASE WRITES. `equity` is the closing equity; the
 * fund's part comes from its cash and then a call on uncalled commitments,
 * the sponsor's from its cash and line (credit.ts fundableNow — the caller
 * passes it). Each source is refused only when it cannot fund its own part.
 */
export declare function splitCheques(s: GameState, equity: number, split: number, sponsorCanRaise: number, bbl?: string): {
    fundPart: number;
    fromFundCash: number;
    fundCall: number;
    sponsorPart: number;
    fundShort: boolean;
    sponsorShort: boolean;
    entitled: number;
    /** Why the fund's limits keep it from paying for all of it, and the most it may pay. */
    limit?: string | null;
    room?: number | null;
    /** Points off your record with investors for this split. */
    kept: number;
};
/**
 * THE FUND'S FIRST CALL ON A DEAL — the share of a purchase's equity an LP
 * would say was the fund's. A closed-end real-estate fund's LPA gives the
 * vehicle every deal inside its investment mandate while it is investing;
 * the GP may invest its own money in such a deal only alongside the fund,
 * pari passu, and only in what the fund cannot take [S: ILPA Principles 3.0
 * (2019), §2 "Conflicts of interest" — allocation of investment
 * opportunities and GP co-investment disclosed and made pari passu; standard
 * LPA allocation clause, e.g. the ILPA Model LPA (2020) §7.4 "Allocation of
 * investment opportunities"]. The game's fund has no narrower strategy
 * field, so its mandate is every deed the purchase screen would let it fund
 * — any class, any size it can pay for — and its entitlement is the whole
 * deal, less only what its cash and uncalled commitments cannot cover. No
 * negotiated co-invest carve-out is sourced well enough to use, so none is
 * assumed: the GP's commitment already sits inside the fund (gpCommit).
 */
export declare function fundEntitlement(s: GameState, equity: number): number;
/**
 * THE LPs SEE THE ALLOCATION. A purchase in the fund's investment period
 * that gave the vehicle less than its entitlement (fundEntitlement) is a
 * conflict of interest on the record: never a refusal — the GP is free to
 * buy — but a consequence (reputation.ts reads `s.fundConflicts`). Mutates `s`.
 * `entitled` is read before the closing moved any money (fundEntitlement).
 * Returns whether a conflict was recorded.
 */
export declare function recordAllocation(s: GameState, bbl: string, address: string, equity: number, fundShare: number, entitled: number): boolean;
/** The Funds page's numbers: each limit (what, used, most), the promote you would give back today, the bills it has not paid, and in its last two years what buying each building takes. */
export interface FundState {
    limits?: ["deal" | "jobs" | "land" | "loans", number, number][] | null;
    /** What its investors would still be paid if it were wound up today, any promote you would owe back included. */
    lpNow: number;
    giveBack: number;
    unpaid: number;
    end: { bbl: string; price: number; debt: number; equity: number; cost: number; tax: number; why?: string | null;
        /** Only an offer to buyers stands in the way (`why`); `offeredM`: the month the one under way counts. */
        offer?: boolean; offeredM?: number | null }[];
}
export declare function fundState(s: GameState): FundState | null;
/** Whether you lend the fund what it is short, from now on. Yes also pays the bills it has not. */
export declare function lendToFund(s: GameState, on: boolean): { s: GameState; err?: string };
/** A fund job sold as it stands. */
export declare function stopFundJob(s: GameState, bbl: string): { s: GameState; err?: string };
/** You buy a fund building at its appraisal, once a broker has offered it and nobody bid more. */
export declare function buyFromFund(s: GameState, bbl: string): { s: GameState; err?: string };
/** Purchases may draw vehicle cash during the investment period. */
export declare function fundCanBuy(s: GameState): boolean;
/**
 * THE SUCCESSOR-FUND CLAUSE, read on the player's live vehicle — the same
 * clause every competitor's fund signs (rivals.ts maybeSuccessorFunds): no
 * new fund until the current one has invested 75% of its commitments
 * (1 − SUCCESSOR_DRY_SHARE) or its investment period has ended
 * [S: ILPA Principles 3.0 (2019); Proskauer, "Successor Funds" (2021)].
 * `deployed` is the fund's own ledger (fundDeployment), as a rival's is its
 * `fundDeployed`. A fund whose deployment the ledger cannot say
 * (deployUnmeasured) is held to its period. Returns the refusal, or null when
 * the clause lets a successor go on the road. Pure.
 */
export declare function successorBar(f: PlayerFund, month: number): string | null;
/**
 * Can the street back a first/next fund? Earned, never a menu — standing,
 * phase, and a minimum track record of realised exits. A yes sends the fund
 * ON THE ROAD (raiseFund); it closes RAISE_M months later (tickFundRaise).
 */
export declare function fundRaiseQuote(s: GameState, want?: number): {
    ok: boolean;
    /** The target quoted: `want`, held between `least` and `most`; without one, `most`. */
    size: number;
    reason: string;
    /** The terms it would close on: your own money in, the lawyers paid today, who would back it, months to raise, to buy and to run, and the part called at closing. */
    own: number;
    legal: number;
    who: string[];
    /** What each kind of investor would commit today; with your own part on top they come to `most`. */
    backs: [string, number][];
    /** The largest fund investors would back, the smallest that can close, and the largest your cash covers today. */
    most: number;
    least: number;
    covers: number;
    /** Your reputation, which decides who backs you. */
    band: string;
    raiseM: number;
    buyM: number;
    lifeM: number;
    firstCall: number;
};
/**
 * PUT A FUND ON THE ROAD — one rulebook with a competitor's successor fund
 * (rivals.ts maybeSuccessorFunds). Fund counsel (the LPA, the offering
 * memorandum) is paid now: it is the work that goes on the road. Nothing is
 * committed until the close (tickFundRaise), RAISE_M months on, the time a
 * closed-end real estate fund takes to reach a final close [S~: Preqin Real
 * Estate Spotlight, Aug 2015: 14.2-19.8 months, 2010-2015]. Before
 * (2026-11-30) the player's fund closed the day it was pressed, at the size
 * quoted that day, while every competitor's sponsor spent RAISE_M months on
 * the road and closed at what the pools held then.
 */
export declare function raiseFund(s: GameState, want?: number): {
    s: GameState;
    err?: string;
};
/**
 * THE ROAD, a month at a time (sim.ts, beside tickFund). A raise in flight
 * dies with the window, as a competitor's does (maybeSuccessorFunds): the
 * LPs who leaned in while buildings out-earned the money do not close once
 * they stop doing so. RAISE_M months after launch it closes (closeFundRaise)
 * at what the open sources hold then, up to the target, or comes off the
 * road without a fund when that is under a quarter of the last fund (the
 * founders' quarter-of-a-close rule rivals.ts closeSponsorFund applies; the
 * target itself for a first fund). THE ENGINE HOLDS ONE PLAYER VEHICLE: a
 * close that falls due while the predecessor is still unwound waits for it
 * to settle (open issue: a second concurrent vehicle needs the vehicles.ts
 * data-model migration). Mutates `s`.
 */
export declare function tickFundRaise(s: GameState): void;
/** Call more LP capital into the vehicle. */
export declare function callFundCapital(s: GameState, amount: number): {
    s: GameState;
    err?: string;
};
/**
 * THE WATERFALL, IN THE ORDER EVERY LPA WRITES IT: the pref, then the capital
 * back, and only then the promote on what is left. Pure — what an `amount`
 * would pay each side today, given the fund's state.
 *
 * This used to take the promote on everything after the pref, the LPs' own
 * returned capital included: a fund that sold its first building at cost paid
 * the sponsor 20% of the investors' money back to them. The GP's co-invest is
 * capital like any other and takes its pro-rata share of every tier below the
 * promote.
 */
export declare function waterfall(f: PlayerFund, amount: number): {
    pref: number;
    capital: number;
    split: number;
    promote: number;
    toGpCoinvest: number;
    toLp: number;
};
/**
 * THE SPONSOR'S SHARE OF THE VEHICLE'S CAPITAL — its co-invest over all the
 * capital called. Residual profits use this fraction. Principal and pref
 * follow the individual unpaid balances. A pass-through vehicle allocates
 * its taxable income and gains to the sponsor at the same fraction (the
 * LPs' shares are taxed on their own returns, off this book).
 */
export declare function gpCapitalShare(f: PlayerFund | undefined): number;
/**
 * Distribute through the waterfall. Mutates `s` in place. Returns LP dollars
 * booked to `lpDistributed`; the promote and the co-invest's share move from
 * the vehicle to GP cash, which is a transfer inside the firm.
 */
export declare function applyDistribute(s: GameState, amount: number): number;
/**
 * AN IN-KIND DISTRIBUTION, THROUGH THE WATERFALL. `nav` is the equity of the
 * deeds the LPs' liquidating trust just took. The GP advance comes back first
 * (it was a loan to the vehicle, not capital in it); the rest runs the
 * waterfall exactly as cash would — pref, capital, then the promote, which a
 * trust that does not clear the pref and the capital simply never reaches.
 * The GP's legs (advance, co-invest share, promote) become a note on the
 * trust; the LPs' legs are booked as distributed. No cash moves here, so
 * nothing is booked to the ledger — the note pays in cash later
 * (`tickTrustNote`). An advance larger than the trust is written off.
 * Mutates `s`.
 */
export declare function distributeInKind(s: GameState, nav: number): {
    advance: number;
    coinvest: number;
    promote: number;
    writtenOff: number;
    total: number;
};
/**
 * THE TRUST PAYS ITS NOTE as it sells. Cash in from outside the firm —
 * the trust's sale proceeds — booked to `sold` (it is real estate sold, by
 * the trust, for the sponsor's account). Mutates `s`.
 */
export declare function tickTrustNote(s: GameState): void;
/**
 * WHAT THE GP OWNS OF THE FUND TODAY: what the co-invest and the promote would
 * take if the vehicle were wound up at `nav` — the waterfall, applied to the
 * whole of it. This, not the buildings at 100%, is the sponsor's net worth in
 * a vehicle that is mostly other people's money.
 */
export declare function gpInterestInFund(f: PlayerFund | undefined, nav: number): number;
/** The floor under the vehicle's reserve — the same $250K float as `LOC_CASH_RESERVE` in credit.ts. */
export declare const FUND_RESERVE_FLOOR = 250000;
/**
 * THE VEHICLE'S WORKING-CAPITAL RESERVE. What a distribution leaves behind so
 * the fund can pay its own buildings' bills without a call: six months of debt
 * service on its deeds, never under the $250K float — the sponsor treasury's
 * own rule (`operatingReserve`, credit.ts) applied to the other purse. Nothing
 * once the vehicle owns nothing.
 */
export declare function fundReserve(s: GameState): number;
/** What the fund's management fee pays you this month. 0 with no live fund. */
export declare function fundFeeMonthly(s: GameState): number;
/**
 * SCHEDULED DISTRIBUTIONS. A closed-end LPA recycles proceeds only during the
 * investment period; after it, the GP distributes sale proceeds and excess
 * operating cash, quarterly being the ordinary cadence. This was manual only,
 * so a vehicle past its investment period sat on its sale proceeds for years
 * while the pref accrued on capital that had already come home. Mutates `s`.
 * Returns the dollars sent through the waterfall (0 when nothing was due).
 */
export declare function scheduledDistribution(s: GameState): number;
/**
 * Distribute to LPs from fund cash. Pref first, then promote crystallises to
 * GP cash on profits over pref.
 */
export declare function distributeFund(s: GameState, amount: number): {
    s: GameState;
    err?: string;
};
/** Charge equity from the vehicle. Mutates `s`. */
export declare function chargeFundEquity(s: GameState, amount: number): {
    err?: string;
};
/** Sale / operating proceeds into the vehicle. Mutates `s`. */
export declare function creditFundCash(s: GameState, amount: number, kind?: import("./types").FundFlowKind): void;
/**
 * Monthly pref accrual, the GP advance's interest, the management fee and the
 * LPs' annual review; at life end, settle remaining cash and record whether
 * LPs got their capital back. A failed vehicle is the second death — you
 * survive, and nobody will back you again.
 */
export declare function tickFund(s: GameState): void;
/** Wind the vehicle: distribute remaining cash, stamp success or the second death. */
export declare function settleFund(s: GameState): void;
/** Combined liquidity for conserve — GP cash + vehicle cash. */
export declare function totalLiquidity(s: GameState): number;
