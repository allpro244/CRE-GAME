// WHAT A HOUSE COSTS, AND WHO CAN CARRY ONE: the household income spread,
// the mortgage arithmetic and the standard new house's fundamental price,
// read by the households register (households.ts) and City Hall's roll
// (citygov.ts). (The homebuilders' lot residual that used to live here served
// the removed region map's plats.)
//
// Everything here is pure: econ in, numbers out.
//
// THE MONEY. The town's dollars (`priceLevel`) reach every line the same way
// the rest of the engine's do: household income through `wageIdx` (1.0 at the
// reference table), construction through `costIdx`, the mortgage through the
// loan index. So a town where pay runs ahead of building costs, or rates are
// low, is one where houses pencil; a cheap-money-dear-rates town is one where
// they do not. Nobody chose which kind this seed is.
import type { Econ } from "./types";

// ---------------------------------------------------------------- the facts [S]
/** US median household income, 2023 (Census, Income in the United States P60-282: $80,610). wageIdx 1.0 is this. */
export const HH_INCOME_REF = 80_610;
/**
 * The spread of household income: lognormal, sigma from the US Gini of 0.485
 * (Census 2023): sigma = sqrt(2) * PhiInv((G + 1) / 2) = 0.92.
 */
export const INCOME_SIGMA = 0.92;
/** The front-end ratio a conventional lender qualifies a buyer at: 28% of gross income to principal, interest, tax and insurance (Fannie Mae / FHA guideline). */
export const DTI = 0.28;
/** Down payment: 10%, about the median for all buyers (NAR Profile of Home Buyers and Sellers 2024: 9% first-time, 23% repeat). */
export const DOWN = 0.10;
/**
 * Property tax and homeowner's insurance, a year, as a share of the price.
 * [S: ATTOM 2024 average effective property-tax rate 0.86% (NAHB, 2024 ACS:
 * 0.89%); Freddie Mac 2023 average insurance premium $4.90 per $1,000 of home
 * value, 0.49% — together ~1.4%. Was 0.015 (an assumed 1.0% + 0.5%), lowered
 * to the sources.]
 */
export const TAX_INS = 0.014;
/**
 * The 30-year mortgage over the loan index (a ten-year yield) — the same 1.7
 * points the households' block uses (market.ts tickHouseholds). [S: Freddie Mac
 * PMMS over the 10-year Treasury averaged 1.72 points 2005-2019, and ~1.7 since
 * the end of the Great Recession (First American analysis).]
 */
export const MORTGAGE_SPREAD = 0.017;
/**
 * THE REFERENCE NEW HOUSE, 2024: Census New Residential Sales median sales
 * price of a new single-family house $420,000; median floor area of new
 * single-family houses about 2,200 sf (Census Characteristics of New
 * Housing); Freddie Mac PMMS 30-year average 6.72%; and the median lot of a
 * new house sold, about 7,500 sf (same survey, rounded).
 */
export const REF_HOME = { price: 420_000, sf: 2_200, rate: 0.0672, lotSf: 7_500 } as const;
/**
 * WHERE THE MONEY IN A NEW HOUSE GOES — NAHB, Cost of Constructing a Home 2024
 * (shares of the sales price): construction 64.4%, finished lot 13.7%,
 * financing 1.9%, overhead and general expenses 5.2%, marketing 1.3%, sales
 * commission 3.3%, builder's profit 11.0%. Construction there includes the
 * permit, the inspections, the architecture and engineering and the water and
 * sewer taps — the soft costs of the house itself.
 */
export const NAHB = { construction: 0.644, lot: 0.137, financing: 0.019, overhead: 0.052, marketing: 0.013, commission: 0.033, profit: 0.110 } as const;
/** Average household size, 2024 (Census CPS): 2.51. Households = population / this. */
export const HH_SIZE = 2.51;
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
export const COMMUTE = { km: 2 * 1.3 * 1.25 * 250, perKm: 0.19, kmh: 50, vot: 0.5 };

// ---------------------------------------------------------------- mortgage arithmetic
export const mortgageRate = (e: Pick<Econ, "indexRate">): number => (e.indexRate ?? 5.4) / 100 + MORTGAGE_SPREAD;
const amort = (rate: number) => { const m = rate / 12; return m / (1 - Math.pow(1 + m, -360)); };
/** Monthly principal, interest, tax and insurance per dollar of price. */
export const paymentPerDollar = (rate: number) => (1 - DOWN) * amort(rate) + TAX_INS / 12;
/** The price a household earning `income` qualifies for at `rate`. */
export const qualifyingPrice = (income: number, rate: number) => (income * DTI) / 12 / paymentPerDollar(rate);
/** The income it takes to buy at `price`. */
export const incomeToBuy = (price: number, rate: number) => (price * paymentPerDollar(rate) * 12) / DTI;
/** The town's median household income, this month, in its own dollars. */
export const medianIncome = (e: Pick<Econ, "wageIdx">) => HH_INCOME_REF * (e.wageIdx ?? 1);

const erf = (x: number) => {
  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};
const normCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
/** Share of the town's households who could buy at `price` at `rate`. */
export function affordShare(price: number, rate: number, income: number): number {
  if (!(price > 0) || !(income > 0)) return 0;
  return 1 - normCdf(Math.log(incomeToBuy(price, rate) / income) / INCOME_SIGMA);
}
/**
 * THE NEW-HOUSE BUYER. Nationally, the household that qualifies for the
 * median new house at the 2024 rate earns 1.58x the median household — about
 * the 69th percentile, which is where new-house buyers sit (NAHB and the AHS
 * put recent new-home buyers' median income near $120-130k). Derived from the
 * facts above, not typed in.
 */
export const NEW_BUYER_MULT = incomeToBuy(REF_HOME.price, REF_HOME.rate) / HH_INCOME_REF;
/** At the reference, the share of households who could buy the median new house (~31%; NAHB's "priced out" series puts it at 25-30%). */
export const AFFORD_REF = affordShare(REF_HOME.price, REF_HOME.rate, HH_INCOME_REF);

/**
 * WHAT THE STANDARD NEW HOUSE AT THE TOWN'S EDGE IS WORTH, $/sf: the price
 * its buyer (NEW_BUYER_MULT x the median household) qualifies for at today's
 * mortgage rate, over its 2,200 sf.
 */
export function fundamentalHomePsf(e: Pick<Econ, "wageIdx" | "indexRate">): number {
  return qualifyingPrice(NEW_BUYER_MULT * medianIncome(e), mortgageRate(e)) / REF_HOME.sf;
}
