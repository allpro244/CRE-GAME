import type { BuiltClass } from "./types";
import { type CapitalSource } from "./firmMind";
/** The kinds of money that get a seat at the opening. */
export type FirmKind = Extract<CapitalSource, "reit_listed" | "reit_nontraded" | "pension_sma" | "core_open_end" | "value_add_fund" | "cross_border" | "syndicator" | "private_operator">;
/** Who holds the rest: they stay in the owners.ts register until step 8. */
export type HolderKind = "nonprofit" | "occupier" | "individual" | "local_llc";
export type Party = FirmKind | HolderKind;
export type Shares = Record<Party, number>;
export declare const FIRM_KINDS: FirmKind[];
export declare const HOLDER_KINDS: HolderKind[];
/** Every party, in the order ties go. */
export declare const PARTIES: Party[];
/**
 * OWNER TYPE BY BUILDING SIZE, % of floorspace: REIT, corporation /
 * partnership / LLC, individual. CBECS 2018 microdata, table 4b of the
 * research note [S]. A band runs up to and includes `maxSf`, as CBECS's do
 * ("1,001 to 5,000 square feet"). Government is the rest of each row and is
 * left out: it is not investable stock.
 */
export declare const CBECS_4B: {
    maxSf: number;
    reit: number;
    corp: number;
    indiv: number;
}[];
/**
 * NONPROFIT SHARE of private investable floorspace: nonprofit / religious /
 * academic 6.8% over the 90.3% that is not government (CBECS 2018, table 1a)
 * [D] = 7.53%.
 */
export declare const NP: number;
/**
 * HOW MUCH OF ITS OWN BUILDING AN OWNER OCCUPIES, by owner type: "owner
 * occupies some space" over the type's floorspace (CBECS 2018, table 1a):
 * corporations 22.7 / 43.5, individuals 17.0 / 28.9 [D].
 */
export declare const OCC_SOME: {
    corp: number;
    indiv: number;
};
/**
 * THE CLASS FACTOR on occupancy: the class's private-owner occupied share
 * (CBECS 2018, table 4a, private column: office 45.8%, retail 41.5%,
 * warehouse 51.3%) [S] over the private aggregate [D]. CBECS counts no
 * apartments. Their tenants are households, not the owner, so multifamily
 * is taken as 0 [J]: no sourced number gives it.
 */
export declare const CLASS_OCC: Record<BuiltClass, number>;
/**
 * WHAT KIND OF REIT. Nareit, REITs by the Numbers (2026): all REITs hold
 * $4.5T gross, public REITs $2.5T [S]; Blue Vault: non-traded REITs $174.1B
 * (Sep 2025) [S~]. Private REITs are the rest [D]; they go to the
 * institutional kinds [J].
 */
export declare const REIT_SPLIT: {
    listed: number;
    nontraded: number;
    private: number;
};
/**
 * CORE FUNDS' SHARE OF INSTITUTIONAL MONEY: NCREIF ODCE $277.5B gross (4Q
 * 2025) over the NCREIF NPI universe $906B (1Q 2026) [D] = .306. The rest is
 * separate accounts (pension_sma).
 */
export declare const CORE_OF_INST: number;
/**
 * WHO OWNS WHAT, BY ASSET SIZE: MSCI RCA 2001-2023, Koijen, Shah & Van
 * Nieuwerburgh, ABFER 2025 slide 9, read off the chart to about a point
 * [S~]. Bands run up to `maxV` (exclusive) in 2012 dollars (RCA's
 * mid-sample). Columns: local and national owner-operators, users,
 * individuals, REITs, private-equity funds, institutions, foreign. Below
 * RCA's $2.5M floor the first row is carried down [J].
 */
export declare const KSV9: {
    maxV: number;
    oodl: number;
    oodn: number;
    user: number;
    indiv: number;
    reit: number;
    repe: number;
    inst: number;
    foreign: number;
}[];
/**
 * PROPERTY LESSORS PER 100,000 PEOPLE, by size of place: Census County
 * Business Patterns 2023 (employer establishments, NAICS 531110 apartments,
 * 531120 nonresidential, 531130 storage, 531190 other) and Nonemployer
 * Statistics 2023 (NES 5311), pooled over each tier's areas, on Vintage 2024
 * CBSA population [S]. `popM` is the tier's people in millions and `areas`
 * its number of places; a tier sits at its mean, popM / areas [D].
 */
export declare const CBP_TIERS: {
    tier: string;
    popM: number;
    areas: number;
    apt: number;
    nonres: number;
    storage: number;
    other: number;
    nes: number;
}[];
/**
 * SYNDICATIONS: SEC Form D 2025, new real-estate notices: 4,038 a year
 * [S]; median target $5.3M and median sold at filing $2.5M [S~]. The four
 * classes' stock (Nareit, Q2 2021, as the Real Estate Roundtable printed it
 * in 2024): multifamily 3.8, office 3.2, retail 2.9, industrial 2.4 $T [S~].
 * Nareit has put out no later total, so a 2025 flow sits over a 2021 stock.
 */
export declare const FORM_D_2025: {
    offerings: number;
    medianTargetM: number;
    medianSoldM: number;
};
export declare const FOUR_CLASS_STOCK_T: number;
/**
 * THE SYNDICATORS' SHARE OF THE STOCK: a year's raises × the years a deal is
 * held, grossed up by its debt, over the stock [D]. Hold and leverage are the
 * middle of the syndicator row in firmMind.ts CAPITAL (hold 5-7 years, ltv
 * .60-.75) [E]. With the median target: 4,038 × 6 × $5.3M / (1 - .675) /
 * $12.3T = 3.21% [S~][D]; with the median sold, 1.52% (the low end).
 *
 * A function, not a module constant: it reads firmMind.ts CAPITAL, and the
 * worker bundle's import cycle runs this module before firmMind's (a module-
 * level call threw in the playable's town worker).
 */
export declare function syndicatorShare(raiseM?: number): number;
/**
 * TOWN DOLLARS TO RCA DOLLARS: the engine's reference dollars are table
 * (2024) dollars, as value.ts reads them; RCA's bands are near 2012. CPI-U
 * annual average 229.6 (2012) over 313.7 (2024), BLS [S]: the same figures
 * value.ts uses for its table dollars (value.ts:4065).
 */
export declare const CPI_2012_PER_2024: number;
/** Investor firms per 100,000 people: CBP apartment plus nonresidential lessors (531110 + 531120) [D]. */
export declare const cbpRate: (pop: number) => number;
/**
 * THE EMPLOYER SHARE of lessor businesses: CBP 5311 over CBP 5311 plus NES
 * 5311 [D]. It splits local owner-operators into firms (employers) and
 * one-building LLCs (holders). A count share used as a value share [J].
 */
export declare function empShare(pop: number): number;
/** Nonemployer lessors this town would have (NES 5311 per head) [D]. Reported, not enforced. */
export declare const nesLessors: (pop: number) => number;
/**
 * HOW MANY INVESTOR FIRMS: CBP's count for the town, held under the street's
 * ceiling less the builders the town opens with (rivals.ts FIRM_CEILING_MAX
 * [E]; builders from dev.ts `openingBuilders`, which CBP 5311 does not count).
 */
export declare function cbpFirms(pop: number, builders0: number): number;
/** The CBECS floor-area band a building falls in. */
export declare const cbecsBand: (sf: number) => number;
/** The KSV value band, for a value in 2012 dollars. */
export declare const ksvBand: (v12: number) => number;
/** A town-dollar value in RCA's 2012 dollars. */
export declare const rcaDollars: (v: number, dollarLevel: number) => number;
/**
 * WHO OWNS THIS DEED, as shares that sum to 1. `v12` is its value in 2012
 * dollars, `emp` the town's employer share. Syndicators are 0 here: their
 * share is carved out of the private operators town-wide (`townTarget`).
 * `repe` false is the street before the opportunity funds (setup.ts FIELDS
 * "prefunds"): KSV's private-equity column is dropped and the row
 * renormalised over the rest [J].
 */
export declare function shareOf(d: {
    k: BuiltClass;
    sf: number;
    v12: number;
}, emp: number, repe?: boolean): Shares;
export interface TownDeed {
    id: string;
    k: BuiltClass;
    sf: number;
    v: number;
}
export interface ShareRow extends TownDeed {
    s: Shares;
}
export interface TownTarget {
    emp: number;
    /** The built stock, town $. */
    stock: number;
    /** The syndicators' cut of the private operators' share, the same on every deed. */
    synCut: number;
    /** Expected value per party, town $. */
    value: Shares;
    /** Expected deeds per party: the sum of its shares (what seats are apportioned on). */
    deeds: Shares;
    rows: ShareRow[];
}
/**
 * THE TOWN'S TARGET: every deed's shares, then the syndicators' slice of
 * the stock (syndicatorShare(), never more than the private operators hold)
 * carved pro rata out of the private operators on every deed. `repe` as in
 * `shareOf`.
 */
export declare function townTarget(deeds: TownDeed[], pop: number, dollarLevel: number, repe?: boolean): TownTarget;
/**
 * SEATS BY LARGEST REMAINDER (Hamilton): each key its whole quota, then one
 * more seat to the largest fractions until `n` are given. Ties go to the
 * larger weight, then in the order given.
 */
export declare function apportion<K extends string>(n: number, w: Record<K, number>): Record<K, number>;
/**
 * A DEED'S SHARES ONCE THE SEATS ARE KNOWN. A kind with no seat hands its
 * share to a seated kind of the same money (the first in FIRM_KINDS order).
 * With none, its share stays with the holders, pro rata to theirs [J].
 */
export declare function foldShares(s: Shares, seats: Partial<Record<FirmKind, number>>): Shares;
/**
 * DEAL THE DEEDS, NO DICE: two running quotas. Deeds go largest first, ties
 * by id.
 *
 * First, whether the firms hold a deed or which kind of holder does. Deeds
 * are grouped in cells (CBECS floor-area band x class) and dealt cell by
 * cell, so the firms together, and each kind of holder, end every cell within
 * one deed of their target: the firms own the big buildings the data says
 * they own.
 *
 * Then which kind of firm: the firms' deeds, town-wide, each to the seated
 * kind furthest behind on its share of the firms' part of the deed. So each
 * kind ends within one deed of its share of the town. Dealt per cell instead,
 * a kind with a seat or two is owed a part of a deed in most cells and the
 * largest kind takes what is left over: on the town, private operators held
 * 62.5% of the firms' value against a target of 45.5% (seed 7919) [J].
 *
 * Returns the party for each deed id.
 */
export declare function dealDeeds(rows: ShareRow[], seats: Partial<Record<FirmKind, number>>): Record<string, Party>;
