import type { Econ } from "./types";
/** US median household income, 2023 (Census, Income in the United States P60-282: $80,610). wageIdx 1.0 is this. */
export declare const HH_INCOME_REF = 80610;
/**
 * The spread of household income: lognormal, sigma from the US Gini of 0.485
 * (Census 2023): sigma = sqrt(2) * PhiInv((G + 1) / 2) = 0.92.
 */
export declare const INCOME_SIGMA = 0.92;
/** The front-end ratio a conventional lender qualifies a buyer at: 28% of gross income to principal, interest, tax and insurance (Fannie Mae / FHA guideline). */
export declare const DTI = 0.28;
/** Down payment: 10%, about the median for all buyers (NAR Profile of Home Buyers and Sellers 2024: 9% first-time, 23% repeat). */
export declare const DOWN = 0.1;
/**
 * Property tax and homeowner's insurance, a year, as a share of the price.
 * [S: ATTOM 2024 average effective property-tax rate 0.86% (NAHB, 2024 ACS:
 * 0.89%); Freddie Mac 2023 average insurance premium $4.90 per $1,000 of home
 * value, 0.49% — together ~1.4%. Was 0.015 (an assumed 1.0% + 0.5%), lowered
 * to the sources.]
 */
export declare const TAX_INS = 0.014;
/**
 * The 30-year mortgage over the loan index (a ten-year yield) — the same 1.7
 * points the households' block uses (market.ts tickHouseholds). [S: Freddie Mac
 * PMMS over the 10-year Treasury averaged 1.72 points 2005-2019, and ~1.7 since
 * the end of the Great Recession (First American analysis).]
 */
export declare const MORTGAGE_SPREAD = 0.017;
/**
 * THE REFERENCE NEW HOUSE, 2024: Census New Residential Sales median sales
 * price of a new single-family house $420,000; median floor area of new
 * single-family houses about 2,200 sf (Census Characteristics of New
 * Housing); Freddie Mac PMMS 30-year average 6.72%; and the median lot of a
 * new house sold, about 7,500 sf (same survey, rounded).
 */
export declare const REF_HOME: {
    readonly price: 420000;
    readonly sf: 2200;
    readonly rate: 0.0672;
    readonly lotSf: 7500;
};
/**
 * WHERE THE MONEY IN A NEW HOUSE GOES — NAHB, Cost of Constructing a Home 2024
 * (shares of the sales price): construction 64.4%, finished lot 13.7%,
 * financing 1.9%, overhead and general expenses 5.2%, marketing 1.3%, sales
 * commission 3.3%, builder's profit 11.0%. Construction there includes the
 * permit, the inspections, the architecture and engineering and the water and
 * sewer taps — the soft costs of the house itself.
 */
export declare const NAHB: {
    readonly construction: 0.644;
    readonly lot: 0.137;
    readonly financing: 0.019;
    readonly overhead: 0.052;
    readonly marketing: 0.013;
    readonly commission: 0.033;
    readonly profit: 0.11;
};
/** Average household size, 2024 (Census CPS): 2.51. Households = population / this. */
export declare const HH_SIZE = 2.51;
/**
 * The cost of distance. Each extra kilometre between the plat and the town's
 * edge is two more kilometres a working day (1.3 on the road for each one as
 * the crow flies) for 1.25 commuters a household, 250 days a year: driving at
 * about 19 cents a km (AAA 2024, fuel, tyres and upkeep, ~30 cents a mile)
 * and time at 50 km/h valued at half the wage (US DOT value-of-travel-time
 * guidance, personal local travel). Capitalised into the price at the
 * buyer's cost of carrying it (Alonso-Muth: the house next to the job costs
 * what the commute saves).
 */
export declare const COMMUTE: {
    km: number;
    perKm: number;
    kmh: number;
    vot: number;
};
export declare const mortgageRate: (e: Pick<Econ, "indexRate">) => number;
/** Monthly principal, interest, tax and insurance per dollar of price. */
export declare const paymentPerDollar: (rate: number) => number;
/** The price a household earning `income` qualifies for at `rate`. */
export declare const qualifyingPrice: (income: number, rate: number) => number;
/** The income it takes to buy at `price`. */
export declare const incomeToBuy: (price: number, rate: number) => number;
/** The town's median household income, this month, in its own dollars. */
export declare const medianIncome: (e: Pick<Econ, "wageIdx">) => number;
/** Share of the town's households who could buy at `price` at `rate`. */
export declare function affordShare(price: number, rate: number, income: number): number;
/**
 * THE NEW-HOUSE BUYER. Nationally, the household that qualifies for the
 * median new house at the 2024 rate earns 1.58x the median household — about
 * the 69th percentile, which is where new-house buyers sit (NAHB and the AHS
 * put recent new-home buyers' median income near $120-130k). Derived from the
 * facts above, not typed in.
 */
export declare const NEW_BUYER_MULT: number;
/** At the reference, the share of households who could buy the median new house (~31%; NAHB's "priced out" series puts it at 25-30%). */
export declare const AFFORD_REF: number;
/**
 * WHAT THE STANDARD NEW HOUSE AT THE TOWN'S EDGE IS WORTH, $/sf: the price
 * its buyer (NEW_BUYER_MULT x the median household) qualifies for at today's
 * mortgage rate, over its 2,200 sf.
 */
export declare function fundamentalHomePsf(e: Pick<Econ, "wageIdx" | "indexRate">): number;
