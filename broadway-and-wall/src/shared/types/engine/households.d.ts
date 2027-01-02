import type { ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
import { type FlatRoll } from "./streetRolls";
import { type SpendCategory } from "./industries";
/** Tenure. [M: codes, not quantities — labels in a typed array.] */
export declare const TEN_RENT = 0;
export declare const TEN_OWN = 1;
export declare const TEN_DOUBLED = 2;
export declare const TEN_MAINLAND = 3;
/** An earner slot's employer. A firm's id (`Tenant.fid`) is >= 0. [M: codes, not quantities — negative sentinels below every firm id.] */
export declare const EMP_NONE = -1;
export declare const EMP_UNEMP = -2;
export declare const EMP_OTHER = -3;
export declare const EMP_RETIRED = -4;
/** An off-map firm of the books (economy.ts ids -1, -2, ...) is employer EMP_OFF + id: -17, -18, ... [M: a code offset, not a quantity.] */
export declare const EMP_OFF = -16;
/** Working for one of the city's firms (named or off-map). */
export declare const isPlaced: (x: number) => boolean;
/** In work: placed, or not yet placed. */
export declare const isWorking: (x: number) => boolean;
/** An earner slot's industry before it has one. [M: a sentinel code — the largest Uint8.] */
export declare const IND_NONE = 255;
/** The region's sample: about 2,000 households, each standing for its share of the rest. */
export declare const REGION_N = 2000;
/** Over this many agents in all, the island's renters are kept two to an agent. [K: judgement, no source found — a compute budget, not a fact about the world.] */
export declare const MAX_AGENTS = 10000;
/**
 * ...AND THE RATE FALLS WHEN THE OPENINGS DO (2026-10-30). A jobless worker's
 * odds of a job in a month follow the openings per jobless worker, θ = V/U,
 * through a matching function: f = UE_RATE x (θ / θ_ref)^MATCH_ETA, with
 * MATCH_ETA about 0.3 (Shimer 2005, AER: 0.28 on CPS flows and the help-
 * wanted index; Petrongolo & Pissarides 2001, JEL, survey 0.3-0.5) [S], and
 * θ_ref the town's own long-run labour-market tightness, learned over twenty
 * years (THETA_MEMORY_RATE) — the long-run mean the finding rate is
 * calibrated at, as Shimer calibrates his. Before this the rate was 0.25
 * whenever there was an opening at all, so a town whose firms cut their heads
 * only took the openings away from the households that would have moved in:
 * measured (seed 550991, 30 years), the labour force fell 0.7% per point of
 * the nation's unemployment rise and the town's own rate rose 0.12 points.
 */
export declare const MATCH_ETA = 0.3;
/**
 * AN OPENING TAKES ABOUT A MONTH TO FILL (2026-11-07). JOLTS counts the
 * positions open on the last business day of the month and every hire made
 * in it; their ratio is the rate an opening is filled at, q: hires over
 * openings, 1.107 a month over 2001-2019 (FRED JTSHIL / JTSJOL, the sums of
 * the monthly levels; 1.28 in 2001-07, 0.87 in 2015-19) [S] — a mean vacancy
 * duration of about 0.9 of a month.
 *
 * The month here is one step: an opening open as the month's search begins
 * is filled in it with odds p, and what is left is the month-end stock, so
 * hires over the month-end openings is p / (1 - p) — set equal to q,
 * p = q / (1 + q) = 0.525. Every hire draws on it, the jobless, the workers
 * moving up, and the households moving in, so the openings left at the
 * month's end are JOLTS's openings, like for like. Before this the month's
 * matching filled whatever the searchers could reach: measured (seed 11, 30
 * years), the openings left at a month's end ran 0.35-0.5% of positions
 * after year 15 against JOLTS's 3.13% (FRED JTSJOR, 2001-2019), and the
 * town's V/U ran 0.05 against the nation's 0.49 (JTSJOL over UNEMPLOY).
 *
 * q is held at its 2001-2019 mean. In the record it falls as the market
 * tightens, with θ^(MATCH_ETA - 1) on the same matching function as the
 * finding rate (2001-07 to 2015-19: V/U 0.52 -> 0.90, q 1.28 -> 0.87, which
 * -0.7 predicts). Tried with this change (2026-11-07), not kept: against
 * the town's own twenty-year normal (the
 * finding rate's `thetaRef`) it ran away, the normal starting from the old
 * near-empty openings; against the record's (both rates anchored at the
 * nation's V/U, 0.49 over 2001-19 or 0.90 over 2015-19) the town's
 * unemployment and growth were set by a migration side that does not answer
 * openings — 8.4% and growing 1.0%/yr on one anchor, 4.9% and shrinking on
 * the other (seed 11, 60 years). The elastic q waits on that.
 */
export declare const Q_FILL = 1.107;
/** What pay buys here against elsewhere (MOVE_ELAST above), from the engine's own indices. */
export declare function realPayRel(e: Econ): number;
/**
 * What living here pays against elsewhere: real pay, times what the city's
 * services and payroll tax are worth to a household against the opening's
 * (citygov.ts SERVICE_WTP, `e.fiscalRel` — Tiebout: better services draw,
 * cuts and higher taxes push out). The odds of staying and of coming
 * (MOVE_ELAST) are read off this.
 */
export declare function hereRel(e: Econ): number;
/**
 * A job seeker's odds of work here against elsewhere: the town's employed
 * share of its labour force over the nation's (last month's published rates,
 * as a mover reads them). Harris & Todaro (1970): a mover without a job
 * weighs a place's pay by the chance of getting it.
 */
export declare function workOdds(e: Econ): number;
/**
 * THE NATION'S LABOUR-MARKET TIGHTNESS, V/U: JOLTS's openings rate (NAT_OPEN_RATE,
 * of positions) restated over the unemployed at the nation's current rate.
 * At the 2001-19 means it is about 0.5 (JTSJOL / UNEMPLOY 0.49) [S].
 */
export declare function thetaNat(e: Econ): number;
/** Cash pay a year in an industry at the town's wage index: BEA compensation per worker x the cash share (industries.ts PAY_SPLIT; economy.ts pays the same). */
export declare function industryCashPay(ind: number, wageIdx: number): number;
/** Unemployment insurance: about 45% of the lost wage for 26 weeks (US DOL, average replacement rate). [S] */
declare const UI_REPLACE = 0.45, UI_MONTHS = 6;
/** The chance a person of this age dies this month. */
export declare function deathM(age: number): number;
/**
 * BIRTHS per 1,000 women a year by the mother's age, 15-19 .. 45+ (CDC NVSS,
 * Births: Final Data for 2023 — total fertility 1.62) [S]. A household's woman
 * of childbearing age is its head's age (a householder and partner are within
 * a couple of years of each other, Census); a couple's household has one, a
 * householder without a partner half of one (about half of one-adult households are a
 * woman's, CPS); each other adult is half a woman at the other adults' age
 * (a grown daughter or a relative: about one birth in eight is to a mother
 * living in her parents' home, Census CPS), her child one of the household's. [S~]
 */
export declare const ASFR: number[];
/**
 * AVERAGE TAX RATES BY INCOME QUINTILE — CBO, The Distribution of Household
 * Income 2019: federal (income, payroll, excise) 0.6 / 6.9 / 13.0 / 17.4 /
 * 25.7%, plus about 4% of state and local income and sales taxes (ITEP) — read
 * at each quintile's midpoint of the lognormal income spread. [S]
 */
declare const TAX_RATES: number[];
/**
 * The state-and-local income and sales tax inside every TAX_RATES row (ITEP, above): the part the town's government collects.
 * ITEP, Who Pays? 7th ed. (January 2024), U.S. average: state and local
 * sales & excise plus income taxes are 6.8 / 7.1 / 7.2 / 7.0% of income for
 * the four lower quintiles and 6.3 / 5.5 / 5.1% for the next 15% / next 4% /
 * top 1% (property taxes excluded) — about 7% [S]. It read 4%.
 */
declare const STATE_LOCAL_TAX = 0.07;
/** [M: standard normal quantiles at 10/30/50/70/90% — the midpoints of the income quintiles.] */
declare const TAX_Z: number[];
export declare const SPEND_CATS: SpendCategory[];
declare const FIELDS: {
    readonly id: Uint32ArrayConstructor;
    readonly wt: Float32ArrayConstructor;
    readonly age: Uint8ArrayConstructor;
    readonly adults: Uint8ArrayConstructor;
    readonly kids: Uint8ArrayConstructor;
    readonly ten: Uint8ArrayConstructor;
    readonly blk: Int32ArrayConstructor;
    readonly rent: Float32ArrayConstructor;
    readonly leaseEnd: Int32ArrayConstructor;
    readonly emp1: Int32ArrayConstructor;
    readonly wage1: Float32ArrayConstructor;
    readonly un1: Uint16ArrayConstructor;
    readonly emp2: Int32ArrayConstructor;
    readonly wage2: Float32ArrayConstructor;
    readonly un2: Uint16ArrayConstructor;
    readonly sav: Float32ArrayConstructor;
    readonly debt: Float32ArrayConstructor;
    readonly debtRate: Float32ArrayConstructor;
    readonly mort: Float32ArrayConstructor;
    readonly mortRate: Float32ArrayConstructor;
    readonly mortPmt: Float32ArrayConstructor;
    readonly hval: Float32ArrayConstructor;
    readonly arrears: Uint8ArrayConstructor;
    readonly credit: Uint8ArrayConstructor;
    readonly clean: Uint8ArrayConstructor;
    readonly yperm: Float32ArrayConstructor;
    readonly ind1: Uint8ArrayConstructor;
    readonly ind2: Uint8ArrayConstructor;
    readonly emp3: Int32ArrayConstructor;
    readonly wage3: Float32ArrayConstructor;
    readonly un3: Uint16ArrayConstructor;
    readonly ind3: Uint8ArrayConstructor;
    readonly taste: Float32ArrayConstructor;
    readonly owed: Float32ArrayConstructor;
    readonly kOld: Uint8ArrayConstructor;
    readonly kYoung: Uint8ArrayConstructor;
    readonly partner: Uint8ArrayConstructor;
    readonly oAge: Uint8ArrayConstructor;
    readonly bufM: Float32ArrayConstructor;
    readonly disp: Uint8ArrayConstructor;
    readonly own: Float32ArrayConstructor;
    /** Monthly renewal quote. Positive accepts, negative keeps the offer open during tours.
     * Zero is undecided. Older saves used -1 for a notice without a stored price. */
    readonly renew: Float32ArrayConstructor;
    readonly tasteB: Float32ArrayConstructor;
    readonly free: Float32ArrayConstructor;
};
type FieldName = keyof typeof FIELDS;
export type HouseholdArrays = {
    [K in FieldName]: InstanceType<(typeof FIELDS)[K]>;
};
export interface HouseholdFlows {
    /** Households (weighted) that left an island flat this month: moved, evicted, dissolved. */
    movedOut: number;
    movedIn: number;
    evictions: number;
    foreclosures: number;
    /** of the evictions, island renters', and households with nobody in work */
    evictIsland?: number;
    evictJobless?: number;
    /** Weighted spending and net income, a month — what stage 2 hands the shops. */
    spend: number;
    income: number;
    /** Households (weighted) that came to the region for work, and that left it out of work (stage 1b). */
    arrived?: number;
    left?: number;
    /** Households (weighted) that bought a home, and that sold and went back to renting (step 2). */
    bought?: number;
    sold?: number;
    /**
     * HOUSEHOLDS STAGE 2. Why island renter households left their flats this
     * month (weighted; MOVE_REASONS), the island leases that ended and how many
     * of them ended in a move, the households grown children formed, and the
     * owners who moved and bought again.
     */
    out?: Record<MoveReason, number>;
    leaseEnds?: number;
    leaseMoves?: number;
    formed?: number;
    rebought?: number;
    /** WORKERS (step 3): earners hired (from out of work or arriving), who quit for a better job, and who were laid off (weighted). */
    hires?: number;
    quits?: number;
    layoffs?: number;
    /** Positions filled this month by anyone — the jobless, a worker moving up, a household moving in (weighted): JOLTS's hires (Q_FILL). */
    filled?: number;
    /** LIFE (stage 4): people born and died, households that moved in together and couples that parted (weighted). */
    births?: number;
    deaths?: number;
    unions?: number;
    splits?: number;
    /** What Washington paid the households this month by their means: SNAP and the EITC (weighted; `fedTransfers`). */
    transfers?: number;
    /** SPENDING BY CATEGORY (stage 5): what the households spent this month on each (weighted; sums to `spend`). */
    spendCat?: Record<SpendCategory, number>;
}
/** Why a household left its island flat. */
export declare const MOVE_REASONS: readonly ["rent", "afford", "job", "buy", "jobloss", "evict", "other", "ended"];
export type MoveReason = (typeof MOVE_REASONS)[number];
/** One recent buyer, for the builders' sales (homeprice.ts salesPace): its month, gross pay a year and weight. */
export interface HomeBuyer {
    m: number;
    inc: number;
    w: number;
}
export interface HouseholdRegister {
    v: 1;
    /** Agents in use, the arrays' capacity, and the next id to issue. */
    n: number;
    cap: number;
    nextId: number;
    /** Weight of an island renter agent (1, or 2 in a town too big to hold one for one) and of a regional agent. */
    wIsland: number;
    wRegion: number;
    /** The indices last month, so incomes, rents and house values move with the town. */
    wageRef: number;
    costRef: number;
    homeRef: number;
    /** each industry's posted pay last month (economy.ts), what its earners' pay is indexed by */
    payRef?: number[];
    /** households a town that pays more than its prices has drawn, short of a whole one of the region's weight (MOVE_ELAST) */
    drawAcc?: number;
    /** ids of the households that came to the region last month: each looks at the island's flats in its first month, not on a lease's anniversary (FLATS_SEARCH_PLAN step 3) */
    fresh?: number[];
    /** Last month's search for this month's move. Each represented household's shortlist holds indices into blocks. */
    tours?: { id: number; within: boolean; blocks: number[][] }[];
    /** The island renters' median income over the town's median, fixed at the opening. */
    renterInc: number;
    /** The flats' effective rent index and the wage index at the opening: the engine's own burden is 30% moved by their ratio. */
    rent0: number;
    wage0: number;
    /** A mainland flat's rent, a month, today: indexed by construction cost (the mainland's rent anchor, market.ts `locEff`). */
    mainRent: number;
    /** Regional rent index for the same homes, used to value commute savings. */
    mainLike?: number;
    /** Regional rent index followed by the four mainland asking rents when first observed. */
    mainTierBase?: number[];
    /**
     * THE MAINLAND'S RENTAL MARKET (REAL_ECONOMY_PLAN 5c, 2a; `tickMainland`):
     * its homes (weighted households' worth), the opening's homes, going rent,
     * flats' cap rate and cost index then,
     * the renters there last month, its landlords' pricing state, the homes its
     * builders have started and when they finish, and this month's guest cards
     * (log of each looking household's budget over the going rent) and the
     * weight that signed. Absent until the first month a save runs it.
     */
    mk?: {
        homes: number;
        homes0: number;
        ask0: number;
        cap0: number;
        cost0: number;
        occ: number;
        roll: FlatRoll;
        pipe: {
            m: number;
            n: number;
        }[];
        cards: number[];
        signed: number;
        ask12?: number[];
        turn?: number[];
        idle?: number;
        homesB?: number;
        askB?: number;
        askB0?: number;
        /** what a starter home sold for over the past year, what one costs to build (land and the builder's margin with it), and the one over the other */
        homeValue?: number;
        homeCost?: number;
        pencil?: number;
        /** the two years before the opening alone (`opening_starts`), and saves from before 2026-12-31: what the builders went by */
        pencil0?: number;
        homesB0?: number;
        /** of the homes for sale (`resale`), those just built */
        fresh?: number;
        /** the past twelve months, this one last: the homes sold, their prices over the cost of building them, summed, and the households off the island (`tick_mainland`) */
        sold?: {
            w: number;
            x: number;
            hh: number;
        }[];
        /** movers with a job offer turned away for want of a home, still looking: their month, weight and bid (`tickMainland` ladder) */
        queue?: {
            m: number;
            w: number;
            bid: number;
        }[];
        /** the older stock in vintage tiers, newest first (OLDER_TIERS): homes, going rent and opening rent of each */
        hB?: number[];
        aB?: number[];
        aB0?: number[];
    };
    /** Each island block of flats an agent can point at (bbl), append-only. */
    blocks: string[];
    /** Each street block's flat size: [sf, month read, month last seen] (see blockUnitSf). */
    unitMemo?: Record<string, number[]>;
    /** The month's flows. */
    flow: HouseholdFlows;
    /**
     * TENURE (step 2): renters' monthly hazard of buying at the opening — solved
     * so the opening's owners are a steady state (`tickTenure`) — the own-or-rent
     * cost the opening chose at (log), and the plats' houses already sold.
     */
    hBuy0?: number;
    tenRef?: number;
    homesSeen?: number;
    /**
     * HOUSEHOLDS STAGE 2: the centre of the households' taste for owning
     * (`ownMu`) and for the island (`locMu`), each estimated once from the opening's
     * books (the opening's steady state); the households that want an island
     * flat this month (weighted: the flats' demand); the share of ending island
     * leases that end in a move, and the island renters' move-out rate a year,
     * each rolled over six months (the street's renewals and the player's flats
     * read them); the last twelve months' home buyers.
     */
    ownMu?: number;
    locMu?: number;
    islandWant?: number;
    /** Homes for sale in the region, households' worth: the ones owners left (sold up, died out, moved in with a partner) and new ones (`mk.fresh`), not yet bought (`tickTenure`). */
    resale?: number;
    /** the households across the water that wanted an island flat last month and found none empty (the street's waiting list) */
    unmet?: number;
    leaseMoveRate?: number;
    moveOutYr?: number;
    buyers?: HomeBuyer[];
    /** WORKERS (step 3): each firm's heads last month (employer code -> heads), and this month's layoff events by firm (code -> why id). */
    firmHc?: Record<number, number>;
    layoffWhy?: Record<number, number>;
    /** Each industry's openings still unfilled at the end of last month's matching: what a household may move to the region for. */
    vacLeft?: number[];
    /** the vacancies the town's firms posted this month (search and matching, matchJobs) */
    vacPosted?: number;
    /** The town's normal labour-market tightness (last month's month-end openings per jobless at the month's matching), learned over twenty years (MATCH_ETA). */
    thetaRef?: number;
    /** Set once `thetaRef` reads the month-end openings (JOLTS's count; matchJobs 3b): a register saved before learned it on the openings at the search. */
    thetaJolts?: 1;
    /** Last month's openings per jobless worker at the matching (SEP_ETA). */
    theta?: number;
    /** The nation's consumption mood (market.ts dem.cMood) the register opened in: its households' spending moves with the mood against it. */
    mood0?: number;
    /** The region's households (weighted) last month. */
    hhRef?: number;
    /** The region's renters' shelter index, chained, the last thirteen months (`shelterRead`), and the island flats' rent index last month. */
    shelterIdx?: number[];
    mfRef?: number;
    mainRefS?: number;
    /** This month's move-outs from the player's blocks: the cause-ledger event per block (bbl -> why id). */
    flatWhy?: Record<string, number>;
    /** THE HOUSEHOLDS' YEAR (stage 5), rolled for the cause ledger: spending by category, net income, layoffs, the jobless rate and the wage index; the month each category's fall was last written. */
    yr?: {
        cat: Partial<Record<SpendCategory, number>>;
        income: number;
        layoffs: number;
        unemp: number;
        wage?: number;
        hh?: number;
        noted: Partial<Record<SpendCategory, number>>;
    };
    /** The arrays (in memory), or their base64 (in a save). */
    a?: HouseholdArrays;
    packed?: Partial<Record<FieldName, string>>;
}
/** The stream's step, exported for the harness that holds it equal to market.ts mulberry32Step. */
export declare function householdStreamStep(st: number): number;
export declare const ageBand: (age: number) => 1 | 0 | 5 | 2 | 3 | 4;
/** The average tax rate on a household's gross income, interpolated across the quintiles. */
export declare function taxRate(gross: number, e: Econ): number;
/** The island's renter households as the engine's flats count them: every block's let feet over its flat size. Pure. */
export declare function islandRenterHouseholds(s: GameState, parcels: ParcelTable): number;
/**
 * THE OPENING. The island's renters one for one, block by block, at the rent
 * each block's leases carry; their incomes lognormal at INCOME_SIGMA round a
 * median set so the median household pays HH_RENT_SHARE0 of its income in
 * rent (the one level the engine's flats branch is built on). The region's
 * other households: the sample of REGION_N at the town's median income and
 * the same spread; the richest by a noisy rank own, enough of them that the
 * region's ownership rate is the nation's; the rest rent across the water.
 */
export declare function seedHouseholdRegister(s: GameState, parcels: ParcelTable): HouseholdRegister;
/**
 * ONE MONTH FOR EVERY HOUSEHOLD. In order: pay moves with the town's wage
 * index, rents across the water with construction cost, houses with the new-
 * house market; jobs are lost at the CPS separation rate (and with the firm,
 * when a firm closes); then the month's labour market against the firms'
 * heads (`matchJobs`; before the firm books open, the old rule: jobs found
 * at the rate that holds the register's jobless share at the town's); then
 * income less tax, the rent or mortgage, the card, spending on the
 * buffer-stock rule, a shortfall borrowed up to the card limit and what is
 * left unpaid counted as arrears; evictions and foreclosures; birthdays,
 * births, children leaving, households ending. Last, the island's blocks:
 * leases end in a move or a renewal, and each block's households are brought
 * to the flats its roll says are let.
 */
export declare function tickHouseholdRegister(s: GameState, parcels: ParcelTable): void;
export declare const CAT_WORD: Record<SpendCategory, string>;
/**
 * THE HOUSEHOLDS' MONTH IN ONE CATEGORY, on demand (why.ts): what they spent
 * on it against the past year, their income, the layoffs and the jobless rate
 * — what an industry's month cites when its household sales moved most
 * (economy.ts `whyIndustry`). Caused by the month's largest layoffs, else the
 * town's month.
 */
export declare function whyHouseholdSpend(s: GameState, c: SpendCategory): number | undefined;
/** What the register adds up to, weighted. Pure. */
export declare function householdStats(s: GameState): {
    agents: number;
    wIsland: number;
    wRegion: number;
    households: number;
    persons: number;
    islandRenters: number;
    mainlandRenters: number;
    owners: number;
    doubledUp: number;
    unemployment: number;
    /** earners in work (weighted): once the firm books open, the firms' heads */
    employed: number;
    laborForce: number;
    medianBurden: number;
    costBurdened: number;
    arrearsRate: number;
    debtShare: number;
    savP10: number;
    savP50: number;
    savP90: number;
    savMonthsP50: number;
    debtP50: number;
    debtP90: number;
    medianIncome: number;
    /** the engine's households: the region's people over the average household (homeprice HH_SIZE) */
    engineHouseholds: number;
    /** the engine's burden: the opening's HH_RENT_SHARE0 moved by the flats' effective rent over the wage index since */
    engineBurden: number;
    flow: {
        /** Households (weighted) that left an island flat this month: moved, evicted, dissolved. */
        movedOut: number;
        movedIn: number;
        evictions: number;
        foreclosures: number;
        /** of the evictions, island renters', and households with nobody in work */
        evictIsland?: number;
        evictJobless?: number;
        /** Weighted spending and net income, a month — what stage 2 hands the shops. */
        spend: number;
        income: number;
        /** Households (weighted) that came to the region for work, and that left it out of work (stage 1b). */
        arrived?: number;
        left?: number;
        /** Households (weighted) that bought a home, and that sold and went back to renting (step 2). */
        bought?: number;
        sold?: number;
        /**
         * HOUSEHOLDS STAGE 2. Why island renter households left their flats this
         * month (weighted; MOVE_REASONS), the island leases that ended and how many
         * of them ended in a move, the households grown children formed, and the
         * owners who moved and bought again.
         */
        out?: Record<MoveReason, number>;
        leaseEnds?: number;
        leaseMoves?: number;
        formed?: number;
        rebought?: number;
        /** WORKERS (step 3): earners hired (from out of work or arriving), who quit for a better job, and who were laid off (weighted). */
        hires?: number;
        quits?: number;
        layoffs?: number;
        /** Positions filled this month by anyone — the jobless, a worker moving up, a household moving in (weighted): JOLTS's hires (Q_FILL). */
        filled?: number;
        /** LIFE (stage 4): people born and died, households that moved in together and couples that parted (weighted). */
        births?: number;
        deaths?: number;
        unions?: number;
        splits?: number;
        /** What Washington paid the households this month by their means: SNAP and the EITC (weighted; `fedTransfers`). */
        transfers?: number;
        /** SPENDING BY CATEGORY (stage 5): what the households spent this month on each (weighted; sums to `spend`). */
        spendCat?: Record<SpendCategory, number>;
    };
} | null;
/**
 * PAY IN DOLLARS (Markets page): the average salary of everyone in work, a
 * year, and the median household's income (wages, pensions, unemployment
 * pay), read off the register in today's dollars. Pure.
 */
export declare function payInDollars(s: GameState): {
    avgSalary: number;
    medianHhIncome: number;
    meanHhIncome: number;
    earners: number;
} | null;
/**
 * THE MAINLAND AT A GLANCE (Markets page): its homes and how full they are,
 * the going rent and what it was a year ago, what its builders have under way
 * and the sum they build on (`tickMainland` keeps it), and who lives where,
 * with the mainland renters' median rent burden. Pure, read off the register.
 */
export declare function mainlandStats(s: GameState): {
    homes: number;
    homesStd: number;
    homesOlder: number;
    occupied: number;
    idle: number;
    vacancy: number;
    rent: number;
    rentOlder: number;
    rentTiers: number[];
    homesTiers: number[];
    rentYearAgo: number;
    rentOpen: number;
    building: number;
    due12: number;
    forSale: number;
    homeValue: number | undefined;
    homeCost: number | undefined;
    pencil: number | undefined;
    households: number;
    islandRenters: number;
    mainlandRenters: number;
    owners: number;
    doubledUp: number;
    doubledReady: number;
    medianBurden: number;
    /** the share of mainland renters paying over 30% of income in rent (HUD's cost-burdened line) */
    overBurden: number;
    islandBurden: number;
    islandOverBurden: number;
    /** the average share: all renters' rent over all their income (the aggregate ratio, which a household with no income cannot run to infinity) */
    avgBurden: number;
    islandAvgBurden: number;
    flow: {
        arrived: number;
        left: number;
        formed: number;
        bought: number;
        evictions: number;
        foreclosures: number;
    };
} | null;
/**
 * THE REGISTER'S MONTH IN MONEY, weighted, read off its state after the tick:
 * what its households earn (pay, pensions, unemployment insurance), pay in
 * tax, pay for their homes (rent; a mortgage's principal and interest; the
 * owner's property tax and insurance, TAX_INS) and spend on everything else
 * (`flow.spend`). The economy's ledger (economy.ts) books these; nothing here
 * writes. Pure.
 */
export declare function householdMoney(s: GameState): {
    wages: number;
    pensions: number;
    ui: number;
    tax: number;
    taxLocal: number;
    rent: number;
    mortgage: number;
    propertyTax: number;
    homeInsurance: number;
    spend: number;
    households: number;
    persons: number;
    ownerValue: number;
    /** the month's spending by category (stage 5): the sum of what each household spent on each */
    spendCat: Record<SpendCategory, number>;
    /** what Washington paid them by their means this month (SNAP, the EITC) */
    transfers: number;
} | null;
/**
 * WHAT THE TOWN'S SAVERS HAVE TO INVEST (FORMULA_LEDGER #21): each
 * household's savings over its goal — the buffer it keeps (bufferMonths of
 * its income) and, for a renter that plans to buy, the down payment it is
 * saving for (the same target its spending rule holds, above). What is over
 * the goal is money the household does not need to keep liquid; it is what a
 * saver can commit to a fund. Weighted dollars, and the households (weighted)
 * that have any. Pure.
 */
export declare function investableSurplus(s: GameState): {
    dollars: number;
    savers: number;
} | null;
/**
 * SAVERS COMMIT `amount` TO A FUND: each saver puts in up to its allocation
 * (`alloc`, investors.ts reAllocation) of what it holds over its goal, the largest surpluses first — a
 * private fund is sold to the people with money to spare, not a dollar from
 * every account. The money leaves those households' savings, so what a firm
 * raises locally is money that was in the town's accounts and is not there to
 * spend or to raise twice. Returns the dollars taken and the households
 * (weighted) that put money in. Mutates `s.households`.
 */
export declare function commitSavings(s: GameState, amount: number, alloc?: number): {
    taken: number;
    savers: number;
};
/**
 * EACH INDUSTRY'S PAYROLL, AS ITS EARNERS ARE PAID: the register's working
 * earners' pay a month (cash, weighted) and their number, by the industry
 * of the firm they work for. economy.ts pays its firms' wages out of exactly
 * this, so the firms' payroll and the households' wages are one number.
 * Earners not yet placed with a firm (the register before the books open)
 * are not in it. Pure.
 */
export interface RegisterLabour {
    /** earners in work (placed with a firm, or arrived with work not yet placed), out of work, and both */
    employed: number;
    unemployed: number;
    lf: number;
    persons: number;
    households: number;
    /** children; adults in households headed under 65; adults in households headed 65 and over */
    ages: {
        kids: number;
        work: number;
        old: number;
    };
    /** renter households: on the island, and across the water; owners; doubled up */
    islandRenters: number;
    mainlandRenters: number;
    owners: number;
    doubled: number;
    /** the people and children in the island's flats (the island renters' households) */
    islandPersons: number;
    islandKids: number;
}
/**
 * THE REGISTER'S PEOPLE AND ITS LABOUR FORCE, weighted (step 2): what the
 * engine's labour block reads as the town's employment, unemployment,
 * participation, population and age mix (economy.ts `economyToEngine`).
 * One pass, no sorting. Pure.
 */
export declare function registerLabour(s: GameState): RegisterLabour | null;
/**
 * THE REGISTER'S PEOPLE BY AGE (households stage 4), weighted, one entry a
 * year of age to 100+: each householder and partner at the householder's age,
 * other adults at their eldest's, the children spread evenly from the
 * youngest to the oldest. Pure.
 */
export declare function registerPyramid(s: GameState): number[] | null;
export declare function registerPayroll(s: GameState): {
    wages: Float64Array;
    earners: Float64Array;
} | null;
/** The register as a save carries it: the first `n` of each array as base64, nothing else changed. */
export declare function packHouseholds(r: HouseholdRegister): HouseholdRegister;
export declare function unpackHouseholds(r: HouseholdRegister): void;
/** A state ready for a save: the register packed, nothing else touched (a shallow copy). */
export declare function packHouseholdsForSave<T extends {
    households?: HouseholdRegister;
}>(state: T): T;
export { UI_REPLACE, UI_MONTHS, STATE_LOCAL_TAX, TAX_Z, TAX_RATES };
