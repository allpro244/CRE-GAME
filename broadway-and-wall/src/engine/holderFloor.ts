/**
 * WHAT A PRIVATE HOLDER WILL SELL FOR (the competitor rebuild, step 5:
 * COMPETITORS_REBUILD_PLAN.md §14; design §3.1, "holder floor F").
 *
 * A holder sells when the money in hand after the sale is worth more to it
 * than keeping the building. Both sides of that are its own facts:
 *
 *   KEEP  K: the building's value to it in use (propmarket.ts valueTo), on
 *        its own kind of money's cost of capital (firmMind.ts CAPITAL, the
 *        same rows the firms are founded on), less the tax it would one day
 *        pay on a sale it has not made yet (the lock-in, Tdef).
 *   SELL N(P): the price, less the cost of selling (rivals.ts
 *        streetSaleCost), less the tax on the gain — the unrecaptured §1250
 *        slice at 25%, the rest at the capital-gains rate of the year, the
 *        net investment income tax from 2013 — or nothing, for a holder the
 *        code does not tax.
 *
 * Its floor is the least price at which selling beats keeping: F = N⁻¹(K −
 * Tdef). If a replacement it could exchange into is on the tape (§1031), the
 * tax need not be paid at all, and the floor is only the round trip's cost.
 * An estate has a stepped-up basis (§1014) and a tax bill with a date on it.
 *
 * Read only in this PR: nothing in the month calls it. It is what PR4 puts
 * under every holder listing in place of the tape's flat 92% of the ask
 * (propmarket.ts listingReserve). No RNG (tools/rng-discipline.mjs RNG_FREE).
 *
 * Tags: [S] a source, [D] derived from sourced values or the engine's own.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Listing, Rival } from "./types";
import { START_YEAR } from "./types";
import { valueTo, dealView, bentIndex, recoveryFloor, courtRecovery, BUY_CLOSING, type DealView } from "./propmarket";
import { capitalRow, holderPremiumPp, sourceOf, type CapitalSource } from "./firmMind";
import { assetRateOf, ownRead, streetReader } from "./plans";
import { streetSaleCost } from "./rivals";
import { depreciableBasis, deprLifeYrs } from "./tax";
import { dollarLevel, shortIndexOf } from "./market";
import { streetPrepayPenalty } from "./debt";
import { holdingsOf, type Holder } from "./owners";
import { holderAccounts, holderBidder } from "./ownership";
import { propertyTimeline } from "./history";
import { conveyedValue, conveyedDeed, ownerDisclosure } from "./leasing";
import { resolveRec, noiLines, landValue, disclosureFor } from "./value";
import { tapeHazard } from "./negotiation";
import { lockInShare, lambdaSale, estateDeathM, selfManagementPV, holderCapital } from "./holderLife";
import { deskPxOf } from "./lenders";
import { bankRatePct, liveSpread } from "./pricing";

// ------------------------------------------------------------- the calendar

/** The calendar year of a game month, with its fraction (month 0 is January of START_YEAR). */
export const yearOfMonth = (m: number) => START_YEAR + m / 12;

/**
 * CPI-U, US city average, annual averages (1982-84 = 100) [S: BLS series
 * CUUR0000SA0]. 2025 and 2026 are the latest prints and the projection
 * [S~]. It turns a statutory dollar amount of a year into real terms, and a
 * pre-game purchase into its nominal price.
 */
export const CPI_U: [number, number][] = [
  [1913, 9.9], [1920, 20.0], [1925, 17.5], [1930, 16.7], [1935, 13.7], [1940, 14.0], [1945, 18.0],
  [1950, 24.1], [1955, 26.8], [1960, 29.6], [1965, 31.5], [1970, 38.8], [1975, 53.8], [1980, 82.4],
  [1985, 107.6], [1990, 130.7], [1995, 152.4], [2000, 172.2], [2005, 195.3], [2010, 218.1], [2015, 237.0],
  [2018, 251.1], [2020, 258.8], [2021, 271.0], [2022, 292.7], [2023, 304.7], [2024, 313.7], [2025, 322.0], [2026, 330.0],
];
/** CPI-U at a (fractional) year, geometric between the table's years; flat outside it. */
export function cpiAt(y: number): number {
  if (y <= CPI_U[0][0]) return CPI_U[0][1];
  for (let i = 1; i < CPI_U.length; i++) {
    const [y1, c1] = CPI_U[i];
    if (y <= y1) {
      const [y0, c0] = CPI_U[i - 1];
      return c0 * Math.pow(c1 / c0, (y - y0) / (y1 - y0));
    }
  }
  return CPI_U[CPI_U.length - 1][1];
}
/** CPI-U at START_YEAR, read when asked (no work at module load). */
const cpiStart = () => cpiAt(START_YEAR);

/**
 * WHAT THE MARKET WAS WHEN A HOLDER OF RECORD BOUGHT. The town has no history
 * before the opening, so the price level a pre-record purchase was struck at
 * is the nation's, an exogenous input like CPI-U: the US commercial real
 * estate price index, nominal, annual average [S: Federal Reserve Financial
 * Accounts Z.1, FL075035503, FRED BOGZ1FL075035503Q, read 2026-12-10].
 */
export const CRE_PRICE: [number, number][] = [
  [1946, 12965], [1947, 15710], [1948, 17481], [1949, 17421], [1950, 17632], [1951, 19679], [1952, 20191],
  [1953, 20586], [1954, 20333], [1955, 20741], [1956, 22518], [1957, 23486], [1958, 23245], [1959, 23375],
  [1960, 23350], [1961, 23207], [1962, 23403], [1963, 23615], [1964, 23957], [1965, 24649], [1966, 25538],
  [1967, 26341], [1968, 27660], [1969, 29478], [1970, 31404], [1971, 33826], [1972, 36274], [1973, 39088],
  [1974, 44467], [1975, 49757], [1976, 52182], [1977, 56682], [1978, 62162], [1979, 69404], [1980, 75861],
  [1981, 86401], [1982, 93294], [1983, 90840], [1984, 91596], [1985, 93200], [1986, 96479], [1987, 102555],
  [1988, 106006], [1989, 108637], [1990, 107365], [1991, 102199], [1992, 91895], [1993, 86671], [1994, 88855],
  [1995, 91116], [1996, 93766], [1997, 109616], [1998, 124953], [1999, 127244], [2000, 136642],
];
/**
 * The REAL commercial property price level of a (fractional) year against
 * START_YEAR's: the index over CPI-U, each geometric between its years. 1.16
 * in 1980, 1.10 at the 1989 peak, 0.76 in the 1993 trough, 1.00 in 2000.
 * Flat outside the table, as cpiAt is: the index begins in 1946, and a
 * purchase before it is read at 1946's level [K: no series reaches further].
 */
export function realCreLevel(y: number): number {
  const nominal = (t: number): number => {
    if (t <= CRE_PRICE[0][0]) return CRE_PRICE[0][1];
    for (let i = 1; i < CRE_PRICE.length; i++) {
      const [y1, c1] = CRE_PRICE[i];
      if (t <= y1) { const [y0, c0] = CRE_PRICE[i - 1]; return c0 * Math.pow(c1 / c0, (t - y0) / (y1 - y0)); }
    }
    return CRE_PRICE[CRE_PRICE.length - 1][1];
  };
  const at = Math.max(CRE_PRICE[0][0], Math.min(y, START_YEAR));
  return (nominal(at) / cpiAt(at)) / (nominal(START_YEAR) / cpiStart());
}

/**
 * A STATUTORY DOLLAR AMOUNT IN THIS TOWN'S MONEY. The law sets it in the
 * year's dollars; this town's prices have their own path from START_YEAR
 * (market.ts dollarLevel). The amount is carried in real terms: its real
 * value in START_YEAR dollars, at this town's price level today. Amounts the
 * law indexes to inflation (the estate exclusion from 2027, §2010(c)(3) as
 * amended in 2025) are constant in real terms past the table's last year.
 */
export function statutoryDollars(amount: number, lawYear: number, s: Pick<GameState, "econ">): number {
  return amount * cpiStart() / cpiAt(lawYear) * dollarLevel(s.econ);
}

// ------------------------------------------------------------- the tax code

/**
 * Who the revenue taxes on a sale, read off what the holder is. A
 * "partnership" is a fund vehicle that pays no entity tax (§701) and decides
 * on its returns before its investors' tax; it is not exempt, its investors
 * are taxed on their own returns, which are not the fund's cost.
 */
export type TaxStatus = "individual" | "corporate" | "exempt" | "reit" | "estate" | "partnership";

/**
 * A HOLDER'S TAX STATUS, from what its register name says it is (a public
 * fact). A pension board or an endowment is exempt [S: IRC §501(a), §115];
 * an investment trust is a REIT that distributes its gains and pays no
 * entity tax on them [S: §857(b)(3)]; a life office or an insurer is a
 * corporation [S: §11, §801]; a family, a partnership and a builder's LLC
 * pass their gains to individuals [S: §701]; an estate holds on a basis
 * stepped up at death [S: §1014].
 */
export function taxStatusOf(h: Pick<Holder, "kind" | "name">): TaxStatus {
  if (h.kind === "estate") return "estate";
  if (h.kind === "institution") {
    if (/Pension|Endowment/.test(h.name)) return "exempt";
    if (/Investment Trust/.test(h.name)) return "reit";
    return "corporate";
  }
  if (h.kind === "lender") return "corporate";
  return "individual";
}

/**
 * A FIRM'S TAX STATUS, read off its kind of money (firmMind.ts CAPITAL): the
 * entity that owns the deed and what the code taxes it as on a sale.
 */
export function capitalTaxStatus(c: CapitalSource): TaxStatus {
  switch (c) {
    // A pension trust is exempt [S: IRC §501(a)]; so is an insurer's
    // separate account held for qualified plans [S: §817].
    case "pension_sma": return "exempt";
    // A REIT pays no entity tax on the gains it distributes [S: §857(b)(3)];
    // an open-end core fund holds through REITs or group trusts for its
    // tax-exempt investors [S: Rev. Rul. 81-100].
    case "core_open_end": case "reit_listed": case "reit_nontraded": return "reit";
    // A closed-end fund is a partnership: it pays no entity tax [S: §701],
    // and its investors' tax is not the fund's cost — it decides on its
    // returns before their tax.
    case "value_add_fund": case "opportunity_fund": case "land_fund": return "partnership";
    // A family's, a syndicator's, an operator's or a holding developer's LLC
    // passes its gain to people [S: §701], taxed at their rates [S: §1(h),
    // §1(h)(1)(E), §1411].
    case "family_office": case "syndicator": case "private_operator": case "developer_owner": return "individual";
    // What a merchant builder builds to sell is dealer property, ordinary
    // income [S: §1221(a)(1)], read here for a corporate builder at the
    // corporate rate [S: §11].
    case "merchant_builder": return "corporate";
    // A company owning its premises is a corporation [S: §11, §1231].
    case "owner_user": return "corporate";
    // A foreign person's gain on US real property is effectively connected
    // income, taxed as a US corporation's [S: FIRPTA, §897(a), §882]. A
    // qualified foreign pension fund is exempt from 2016 [S: §897(l), PATH
    // Act 2015]; the engine cannot yet tell one apart from a sovereign or an
    // offshore fund.
    case "cross_border": return "corporate";
  }
}

/** A firm's tax status: its mind's kind of money, or, before it has one, the kind it was founded as (firmMind.ts sourceOf). */
export function firmTaxStatus(r: Pick<Rival, "mind" | "capital">): TaxStatus {
  return capitalTaxStatus(r.mind?.capital ?? sourceOf(r));
}

/** The top capital-gains rate [S: §1(h); 20% to 5 May 2003, 15% to 2012 (JGTRRA 2003, extended), 20% from 2013 (ATRA 2012)]. */
export const capGainsRate = (y: number) => (y < 2003 + 4 / 12 ? 0.20 : y < 2013 ? 0.15 : 0.20);
/** Unrecaptured §1250 gain, the depreciation taken, at 25% [S: §1(h)(1)(E), since 1997]. */
export const RECAPTURE_RATE = 0.25;
/** Net investment income tax on an individual's gain [S: §1411, from 2013]. */
export const niitRate = (y: number) => (y >= 2013 ? 0.038 : 0);
/** The corporate rate [S: §11(b); 35% top bracket to 2017, 21% from 2018 (TCJA)]. */
export const corpRate = (y: number) => (y < 2018 ? 0.35 : 0.21);

/**
 * Tax per dollar of gain: `a1` on the slice up to the depreciation taken, `a2`
 * on the gain above it. An estate's gain is taxed at the rates people pay
 * [S: §641(a), §1(h); the net investment income tax reaches estates, §1411(a)(2)]
 * — on a basis stepped up at death (§1014), so there is little of it.
 */
export interface GainRates { a1: number; a2: number }
export function gainRates(status: TaxStatus, y: number): GainRates {
  if (status === "individual" || status === "estate") return { a1: RECAPTURE_RATE + niitRate(y), a2: capGainsRate(y) + niitRate(y) };
  if (status === "corporate") return { a1: corpRate(y), a2: corpRate(y) };
  return { a1: 0, a2: 0 };
}
/** The tax on a gain G with D of depreciation taken. */
export function taxOnGain(G: number, D: number, r: GainRates): number {
  if (!(G > 0)) return 0;
  return r.a1 * Math.min(G, D) + r.a2 * Math.max(0, G - D);
}
/** What a sale at P puts in the holder's hand: P less the cost of selling (a share c), less the tax on the gain over the adjusted basis AB. */
export function netOfSale(P: number, c: number, AB: number, D: number, r: GainRates): number {
  const x = P * (1 - c);
  return x - taxOnGain(x - AB, D, r);
}
/**
 * The price that puts N in hand: netOfSale inverted. It is piecewise linear
 * and rising (every rate is under one), so each segment inverts in closed
 * form: no gain (x ≤ AB), the recapture slice (AB < x ≤ AB + D), above it.
 */
export function priceForNet(N: number, c: number, AB: number, D: number, r: GainRates): number {
  let x: number;
  if (N <= AB) x = N;
  else if (N <= AB + (1 - r.a1) * D) x = (N - r.a1 * AB) / (1 - r.a1);
  else x = (N - r.a2 * (AB + D) + r.a1 * D) / (1 - r.a2);
  return x / (1 - c);
}

/**
 * THE ESTATE TAX: the basic exclusion and the top rate by year [S: IRC
 * §2010(c), §2001(c); 2010 at the $5M/35% election; 2026 $15M (P.L. 119-21,
 * 2025), indexed from 2027]. The tax is taken at the top rate on the estate
 * over the exclusion: exact where the top bracket starts under the
 * exclusion (2002 on), a little high for a small estate in 2000-01 [D].
 */
export const ESTATE_TAX: [number, number, number][] = [
  [2000, 675e3, 0.55], [2001, 675e3, 0.55], [2002, 1e6, 0.50], [2003, 1e6, 0.49], [2004, 1.5e6, 0.48],
  [2005, 1.5e6, 0.47], [2006, 2e6, 0.46], [2007, 2e6, 0.45], [2008, 2e6, 0.45], [2009, 3.5e6, 0.45],
  [2010, 5e6, 0.35], [2011, 5e6, 0.35], [2012, 5.12e6, 0.35], [2013, 5.25e6, 0.40], [2014, 5.34e6, 0.40],
  [2015, 5.43e6, 0.40], [2016, 5.45e6, 0.40], [2017, 5.49e6, 0.40], [2018, 11.18e6, 0.40], [2019, 11.4e6, 0.40],
  [2020, 11.58e6, 0.40], [2021, 11.7e6, 0.40], [2022, 12.06e6, 0.40], [2023, 12.92e6, 0.40], [2024, 13.61e6, 0.40],
  [2025, 13.99e6, 0.40], [2026, 15e6, 0.40],
];
/** The exclusion (in this town's dollars today) and the top rate for a death in year y. */
export function estateTaxLaw(y: number, s: Pick<GameState, "econ">): { exclusion: number; rate: number } {
  const yr = Math.floor(y);
  const row = ESTATE_TAX.find((r) => r[0] === yr) ?? (yr < ESTATE_TAX[0][0] ? ESTATE_TAX[0] : ESTATE_TAX[ESTATE_TAX.length - 1]);
  return { exclusion: statutoryDollars(row[1], row[0], s), rate: row[2] };
}
/**
 * NEW YORK'S ESTATE TAX [S: NY Tax Law §952]. The basic exclusion amount by
 * year of death (§952(c)(2)(A): $1M to 31 March 2014, then the reform's
 * steps, indexed from 2019 — NYS DTF's published amounts, taken by calendar
 * year), the rate table of §952(b), and the cliff of §952(c)(1): the credit
 * is the tax on the exclusion amount, phased out as the taxable estate runs
 * from 100% to 105% of it, so an estate past 105% pays on every dollar.
 * Before the 2014 reform the tax was the old state-death-tax-credit table
 * over the $1M filing threshold on the whole estate [S~: read here as the
 * same table with the cliff at $1M]. New York has no portability. Past 2026
 * the exclusion and the brackets are held constant in real terms, as the
 * federal exclusion is (statutoryDollars) [D].
 */
export const NY_BEA: [number, number][] = [
  [2013, 1e6], [2014, 2.0625e6], [2015, 3.125e6], [2016, 4.1875e6], [2017, 5.25e6], [2018, 5.25e6],
  [2019, 5.74e6], [2020, 5.85e6], [2021, 5.93e6], [2022, 6.11e6], [2023, 6.58e6], [2024, 6.94e6], [2025, 7.16e6], [2026, 7.35e6],
];
/** §952(b): [over, base tax, marginal rate] in the law's dollars. */
export const NY_RATES: [number, number, number][] = [
  [0, 0, 0.0306], [500e3, 15_300, 0.05], [1e6, 40_300, 0.055], [1.5e6, 67_800, 0.065], [2.1e6, 106_800, 0.08],
  [2.6e6, 146_800, 0.088], [3.1e6, 190_800, 0.096], [3.6e6, 238_800, 0.104], [4.1e6, 290_800, 0.112], [5.1e6, 402_800, 0.12],
  [6.1e6, 522_800, 0.128], [7.1e6, 650_800, 0.136], [8.1e6, 786_800, 0.144], [9.1e6, 930_800, 0.152], [10.1e6, 1_082_800, 0.16],
];
function nyTable(x: number): number {
  let row = NY_RATES[0];
  for (const r of NY_RATES) if (x > r[0]) row = r;
  return row[1] + row[2] * (x - row[0]);
}
/** New York's estate tax on a taxable estate of `GE` (this town's dollars) for a death in year y. */
export function nyEstateTax(GE: number, y: number, s: Pick<GameState, "econ">): number {
  const yr = Math.floor(y);
  const row = NY_BEA.find((r) => r[0] === yr) ?? (yr < NY_BEA[0][0] ? NY_BEA[0] : NY_BEA[NY_BEA.length - 1]);
  const k = statutoryDollars(1, row[0], s);
  const x = Math.max(0, GE) / Math.max(1e-9, k);
  const bea = row[1];
  if (x <= bea) return 0;
  const tax = nyTable(x);
  if (yr < 2014 || x >= 1.05 * bea) return tax * k;
  const credit = nyTable(bea) * (1 - (x - bea) / (0.05 * bea));
  return Math.max(0, tax - credit) * k;
}
/**
 * THE TAX ON AN ESTATE OF `GE` (this town's dollars) at a death in month
 * `diedM`: New York's first (§952), then the federal tax at the year's top
 * rate on what is left over the exclusion, the state tax deducted (§2058)
 * and a first spouse's unused exclusion added (`dsue`, §2010(c)(4)), less
 * any administration expense the estate deducts (`deduct`: a Graegin loan's
 * interest, §2053, Estate of Graegin, T.C. Memo 1988-477) [S law].
 */
export function estateTaxOn(
  GE: number, diedM: number, s: Pick<GameState, "econ">, dsue = 0, deduct = 0,
): { ny: number; federal: number; total: number; rate: number; exclusion: number } {
  const y = yearOfMonth(diedM);
  const base = Math.max(0, GE - deduct);
  const ny = nyEstateTax(base, y, s);
  const law = estateTaxLaw(y, s);
  const federal = law.rate * Math.max(0, base - ny - law.exclusion - Math.max(0, dsue));
  return { ny: Math.round(ny), federal: Math.round(federal), total: Math.round(ny + federal), rate: law.rate, exclusion: law.exclusion };
}
/**
 * THE EXECUTOR'S COMMISSION [S: NY SCPA 2307(1)]: 5% of the first $100,000
 * received and paid out, 4% of the next $200,000, 3% of the next $700,000,
 * 2.5% of the next $4M, 2% of the rest — on cash and on property the
 * executor sells, not on real property distributed in kind [S: Matter of
 * Tenney; Matter of Katz]. The schedule's dollars are the statute's, not
 * indexed, carried into this town's at the year of death [D].
 */
export const SCPA_2307: [number, number][] = [[100e3, 0.05], [200e3, 0.04], [700e3, 0.03], [4e6, 0.025], [Infinity, 0.02]];
export function scpaCommission(base: number, diedM: number, s: Pick<GameState, "econ">): number {
  const k = statutoryDollars(1, Math.min(Math.floor(yearOfMonth(diedM)), 2026), s);
  let x = Math.max(0, base) / Math.max(1e-9, k), out = 0;
  for (const [w, r] of SCPA_2307) { const b = Math.min(x, w); out += b * r; x -= b; if (x <= 0) break; }
  return Math.round(out * k);
}
/** The estate tax is due nine months after death [S: §6075(a)]; an illiquid estate may be given twelve more [S: §6161(a)(1); Treas. Reg. 20.6161-1(a)(1)]. */
export const ESTATE_DUE_M = 9;
export const ESTATE_EXTENSION_M = 12;
/** Interest on tax paid late: the federal short-term rate plus three points [S: §6621(a)(2)]. */
export const underpaymentRatePct = (s: Pick<GameState, "econ">) => shortIndexOf(s.econ) + 3;

// ---------------------------------------------------- the holder's own money

/**
 * A HOLDER AS ITS OWN BIDDER, ON THE FIRM MODEL: its kind's return (its own
 * place in the row's premium range, drawn once off its register id) carried
 * to a return on the building's own cash flows by the law the firms use
 * (plans.ts assetRateOf), and valued unlevered at that rate — how it
 * finances the building does not change what the building is worth to it.
 * Its leasing and its builder's floor are its kind's (ownership.ts
 * holderBidder); it reads no forecast of its own and makes no committee
 * error on a building it has owned for years.
 */
export function holderKeep(
  s: GameState, h: Holder, view: DealView, bbl?: string, premiumOverride?: number,
): { K: number; r: number; capital: CapitalSource; premiumPp: number; revealed: boolean } {
  const capital = holderCapital(s, h);
  const row = capitalRow(capital);
  // A premium the holder revealed by paying for this very deed (8.04) beats its founded place in the row.
  const rev = bbl !== undefined ? revealedPremium(s, h.id, bbl) : undefined;
  const premiumPp = premiumOverride ?? rev ?? holderPremiumPp(s, h.id, capital);
  // the keep revealed over the model's, where the lowest premium could not cover it (revealPremium kx)
  const kx = premiumOverride === undefined && rev !== undefined ? s.holderPrem?.[bbl!]?.kx ?? 1 : 1;
  const rA = assetRateOf(s, capital, row.basis, premiumPp, () => 0);
  const eqPrem = rA * 100 - bentIndex(s.econ.indexRate ?? 5);
  const uw = valueTo(s.econ, view, { ...holderBidder(s, h), ltvCap: 0, eqPrem, lean: 0 });
  // AN OWNER WHO MANAGES ITS OWN BUILDINGS keeps the manager's fee the
  // street's NOI pays, until it retires (step 8 8.19, holderLife.ts selfManagementPV).
  const mgmt = h.kind === "local" || h.kind === "partnership" ? noiLines(view.rec, s.econ, view.cond, false, view.condIdx).mgmt : 0;
  const self = mgmt > 0 ? selfManagementPV(s, h, mgmt, uw.r) : 0;
  return { K: uw.V * kx + self, r: uw.r, capital, premiumPp, revealed: premiumOverride === undefined && rev !== undefined };
}

// ------------------------------------------------- the premium a price reveals

/**
 * THE PREMIUM A PURCHASE REVEALS (competitor rebuild step 8, design D4, PR
 * 8.04). A holder that has just paid P for a deed, plus its closing, has
 * shown that keeping the deed is worth at least that to it: had it wanted a
 * higher return, it would not have paid the price [D: revealed preference].
 * Its required return on this deed is therefore the highest premium in its
 * kind of money's range (firmMind.ts CAPITAL) at which its keep still covers
 * what it paid: p* = max{p in [lo, hi] : K(p) ≥ P·(1 + BUY_CLOSING)}. K falls
 * as p rises, so p* is found by bisection [M: 8 halvings of a one-point
 * range is under half a basis point]. A holder whose keep at the row's
 * lowest premium still does not cover the price overpaid: it is read at the
 * lowest premium and the record says so (tools/holders-report.mjs).
 *
 * Why it matters: without it, a buyer that paid the top of the market holds
 * the deed on the founded premium of whoever the register hashes to it, and
 * its floor can sit under what it just paid; the review then relists the
 * deed months after the purchase (relisting churn). With it, the floor of a
 * deed bought within the year is never under the price paid grossed up for
 * the round trip, F ≥ P(1+c_buy)/(1−c) (test/revealed-premium.mjs).
 *
 * Keyed by deed, not holder: a deed the register hands back to a hashed
 * holder after a resale gets a fresh read at that resale (design §1.1).
 * No RNG.
 */
export interface RevealedPremium {
  holderId: string; pp: number; m: number; px: number; overpaid?: boolean; held?: boolean;
  /** where even the row's lowest premium does not cover what it paid (or holds at): the keep it revealed over its model's, K(lo)·kx = P(1 + BUY_CLOSING) (8.05) */
  kx?: number;
}
/** Bisection steps on the row's premium range [M: 2^-8 of a 1-1.5 point range]. */
const REVEAL_STEPS = 8;
export function revealPremium(s: GameState, h: Holder, bbl: string, view: DealView, px: number): RevealedPremium | null {
  if (h.kind === "lender" || !(px > 0)) return null;
  const [lo, hi] = capitalRow(holderCapital(s, h)).premium;
  const need = px * (1 + BUY_CLOSING);
  const K = (p: number) => holderKeep(s, h, view, undefined, p).K;
  let pp: number, overpaid = false;
  let kx: number | undefined;
  if (K(lo) < need) { pp = lo; overpaid = true; const k0 = K(lo); if (k0 > 0) kx = Math.round(need / k0 * 1e4) / 1e4; }
  else if (K(hi) >= need) pp = hi;
  else {
    let a = lo, b = hi; // K(a) >= need > K(b)
    for (let i = 0; i < REVEAL_STEPS; i++) { const m = (a + b) / 2; if (K(m) >= need) a = m; else b = m; }
    pp = a;
  }
  const rec: RevealedPremium = { holderId: h.id, pp: Math.round(pp * 1e4) / 1e4, m: s.month, px: Math.round(px) };
  if (overpaid) rec.overpaid = true;
  // ...and the keep it revealed is at least what it paid: a buyer that paid P
  // cannot hold the deed at less, whatever its row's model says [D: revealed
  // preference; the rest is what the model does not see — its own knowledge
  // of the block, its plans for it] (8.05).
  if (kx !== undefined && kx > 1) rec.kx = kx;
  (s.holderPrem ??= {})[bbl] = rec;
  return rec;
}
/**
 * WHAT HOLDING REVEALS (step 8 8.05). A holder found holding a deed when the
 * record begins (the opening, or the month an older save is first loaded)
 * bought it at the market at some point, and that purchase revealed what
 * every purchase does (revealPremium): its keep covers the price and its
 * closing. The price is the deed's value at the market of its in-service
 * year (realCreLevel, the US index [S]), not today's: its floor sits a round
 * trip over what it paid, F ≥ P(1 + c_buy)/(1 − c), and P differs from
 * today's value by how far the market has moved since it bought.
 * Without it the register's founded premiums put most of the opening's
 * holders a fifth under the market (their keep against the broker's value)
 * and the first year's reviews listed three deeds in four. No RNG.
 */
export function revealHolding(s: GameState, h: Holder, bbl: string, view: DealView, value: number): RevealedPremium | null {
  if (revealedPremium(s, h.id, bbl) !== undefined || !(value > 0)) return null;
  // WHAT IT PAID, IN TODAY'S MONEY (2026-12-10): a deed with no sale on the
  // record was bought in its in-service year at that year's market
  // (holderBasis), so its price in today's real terms is today's value at
  // that year's real price level (realCreLevel). The deed's own history (its
  // condition, its tenants) enters its keep and its price alike and cancels
  // in the premium; the market's level does not. A holder that bought in a
  // trough required more than today's market pays and lists when its review
  // falls; one that bought at a peak overpaid, holds at what it paid (kx),
  // and waits. It was today's value for every holder, which put every floor
  // a round trip over the market at once: no private owner listed until the
  // market moved off the opening (from about month 12).
  const bas = holderBasis(s, view.rec, bbl, h, value);
  const px = bas.boughtM === null && bas.inServiceY < START_YEAR ? value * realCreLevel(bas.inServiceY) : value;
  const r = revealPremium(s, h, bbl, view, px);
  if (r) r.held = true;
  return r;
}
/** The premium a holder revealed on a deed by buying it, or undefined (another holder's purchase, or none on record). */
export function revealedPremium(s: Pick<GameState, "holderPrem">, holderId: string, bbl: string): number | undefined {
  const r = s.holderPrem?.[bbl];
  return r && r.holderId === holderId ? r.pp : undefined;
}

// ------------------------------------------------------------- the basis

/** This town's prices against its own opening (econ.cpi, 1 at the opening): its inflation, without its units. */
const townInflation = (s: Pick<GameState, "econ">) => Math.max(1e-9, s.econ.cpi ?? 1);

/** The deed's last recorded sale (the public record): price and month, or null where it has not traded since the record began. */
export function lastSale(s: GameState, bbl: string): { price: number; m: number } | null {
  for (const ev of propertyTimeline(s, bbl)) if (ev.kind === "trade" && (ev.amount ?? 0) > 0) return { price: ev.amount!, m: ev.m };
  return null;
}

/**
 * WHAT THE HOLDER PAID AND HAS WRITTEN OFF. A deed sold since the record
 * began has its price and date on the record. One that has not was bought
 * when the holder came into town, or when the building went up if that was
 * later; its price then is today's value at that year's real price level
 * (realCreLevel: the Federal Reserve's commercial property index over CPI-U
 * [S]), carried back by CPI-U. It was today's value in real terms, on the
 * long-run finding that commercial property holds its real value (Eichholtz
 * 1997) — true of the long run, and not of the year a holder bought in: the
 * real level ran 0.76 to 1.16 of 2000's over 1946-2000. Depreciation is straight
 * line over the class's life [S: §168(c), 27.5 and 39 years] on the
 * building's share of the basis (tax.ts depreciableBasis). Capital spent
 * since is not on any record a holder files publicly and is left out.
 *
 * Today's value in real terms is today's value over this town's own
 * inflation since the opening (econ.cpi), in this town's dollars. It was
 * over dollarLevel, which also divides by the town's units against the
 * reference table (econ.priceLevel, a choice of units drawn at the
 * opening, not a price change): a town whose dollars run at 0.3 of the
 * table's carried every pre-record basis back at 3.3 times its value
 * (step 5 PR11, test/firm-tax.mjs).
 */
export function holderBasis(
  s: GameState, rec: ParcelRecord, bbl: string, h: Pick<Holder, "since"> & { id?: string }, value: number,
): { B: number; D: number; AB: number; boughtM: number | null; inServiceY: number; yearsHeld: number } {
  const y = yearOfMonth(s.month);
  const sale = lastSale(s, bbl);
  // A BASIS STEPPED UP AT A DEATH since the holder came to it (holderEvents.ts
  // stepUp, step 8 8.08: §1014, §2040(b), §743(b)): its new cost basis,
  // depreciated from the death, and the depreciation still carried on any
  // share that did not step up [D].
  const st = h.id !== undefined ? s.holderLife?.[h.id]?.stepped?.[bbl] : undefined;
  if (st && (!sale || sale.m <= st.m)) {
    const sinceY = yearOfMonth(st.m);
    const years = Math.max(0, y - sinceY);
    const dep = rec.class === "land" || !(rec.bldgArea > 0) ? 0 : depreciableBasis(rec, s.econ, st.B, value);
    const D = st.Dc + dep * Math.min(1, years / deprLifeYrs(rec.class));
    return { B: st.B, D, AB: st.B - D, boughtM: sale ? sale.m : null, inServiceY: sinceY, yearsHeld: years };
  }
  let B: number, inServiceY: number;
  if (sale) {
    B = sale.price;
    inServiceY = yearOfMonth(sale.m);
  } else {
    inServiceY = Math.min(y, Math.max(h.since || 0, rec.yearBuilt || 0));
    // bought at that year's market (realCreLevel), in that year's dollars (CPI-U)
    B = inServiceY >= START_YEAR ? value : value / townInflation(s) * realCreLevel(inServiceY) * cpiAt(inServiceY) / cpiStart();
  }
  const yearsHeld = Math.max(0, y - inServiceY);
  const dep = rec.class === "land" || !(rec.bldgArea > 0) ? 0 : depreciableBasis(rec, s.econ, B, value);
  const D = dep * Math.min(1, yearsHeld / deprLifeYrs(rec.class));
  return { B, D, AB: B - D, boughtM: sale ? sale.m : null, inServiceY, yearsHeld };
}

// ------------------------------------------------------------- the floor

export interface HolderFloor {
  holderId: string; status: TaxStatus; capital: CapitalSource;
  /** keep value, its rate, and the cost of selling as a share of price */
  K: number; r: number; c: number;
  B: number; D: number; AB: number; boughtM: number | null; yearsHeld: number;
  /** the prepayment penalty a sale now would pay on the deed's note (debt.ts streetPrepayPenalty, step 8 8.14): a cost of selling, so it is in F */
  prepay: number;
  /** the tax a sale at K would owe, the part of it a keeper expects to pay (present value), and the hazards that set it */
  taxAtK: number; Tdef: number; lambdaS: number; lambdaD: number;
  Ftax: number;
  /** the exchange floor and whether a replacement is on the tape */
  Fexch: number | null; exchange: boolean;
  estate?: EstateRead;
  F: number;
  route: "tax" | "exchange" | "exempt" | "estate";
}
export interface EstateRead {
  exitM: number; dueM: number; extended: boolean;
  taxable: number; exclusion: number; rate: number; tax: number; cash: number;
  shortfall: number; ratePct: number; monthsToSell: number; carry: number;
}

/**
 * THE HOLDER'S FLOOR ON ONE BUILDING. `view` is the deal as the street reads
 * it (propmarket.ts dealView); `book` is the holder's deeds, needed only for
 * an estate's bill (holdingsOf), and found if not given.
 */
export function holderFloor(
  s: GameState, parcels: ParcelTable, h: Holder, rec: ParcelRecord, bbl: string, view: DealView, value: number, book?: string[],
): HolderFloor | null {
  if (h.kind === "lender") return null;
  const y = yearOfMonth(s.month);
  const status = taxStatusOf(h);
  const { K, r, capital } = holderKeep(s, h, view, bbl);
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const bas = holderBasis(s, rec, bbl, h, value);
  const rates = gainRates(status, y);
  // A SALE INSIDE THE NOTE'S PREPAYMENT WINDOW PAYS ITS PENALTY (step 8
  // 8.14): a cost of selling that keeping does not pay, so the floor is
  // that much higher and a holder waits for the window to open [S: the
  // product's terms; debt.ts streetPrepayPenalty].
  const note = s.streetLoans?.[bbl];
  const pen = note && note.holderId === h.id ? streetPrepayPenalty(note, s.month, s.econ) : 0;
  const base = { holderId: h.id, status, capital, K, r, c, B: bas.B, D: bas.D, AB: bas.AB, boughtM: bas.boughtM, yearsHeld: bas.yearsHeld, prepay: pen };

  // A HOLDER THE CODE DOES NOT TAX sells when the price, net of selling, beats keeping.
  if (status === "exempt" || status === "reit" || status === "partnership") {
    const F = (K + pen) / (1 - c);
    return { ...base, taxAtK: 0, Tdef: 0, lambdaS: 0, lambdaD: 0, Ftax: F, Fexch: null, exchange: false, F, route: "exempt" };
  }

  // AN ESTATE holds on a stepped-up basis (§1014), so a sale owes about no
  // gains tax. Once its settlement has begun (owners.ts tickHolders: the
  // executors have filed) the estate tax has a date, and every month it
  // waits for a buyer past that date costs interest on what its cash cannot
  // cover. Its floor is its keep less that carry.
  if (status === "estate") {
    // the executors' clock: the dice's exit (until 8.12), else the estate's own death on its people's lives (step 8 8.10)
    const exitM = estateDeathM(s, h) ?? s.holderExit?.[h.id];
    if (exitM === undefined) {
      const F = (K + pen) / (1 - c);
      return { ...base, taxAtK: 0, Tdef: 0, lambdaS: 0, lambdaD: 0, Ftax: F, Fexch: null, exchange: false, F, route: "estate" };
    }
    const deeds = book ?? holdingsOf(s, parcels, h.id);
    const { sheet } = holderAccounts(s, parcels, h, deeds);
    const law = estateTaxLaw(yearOfMonth(exitM), s);
    const taxable = Math.max(0, sheet.assets - sheet.debt + sheet.cash);
    // the tax its executors assessed (holderEvents.ts levyEstate, 8.09), else the law on the book today
    const tax = s.holderLife?.[h.id]?.levy?.taxUsd ?? estateTaxOn(taxable, exitM, s, s.holderLife?.[h.id]?.dsue ?? 0).total;
    const shortfall = Math.max(0, tax - Math.max(0, sheet.cash));
    const extended = shortfall > 0;
    const dueM = exitM + ESTATE_DUE_M + (extended ? ESTATE_EXTENSION_M : 0);
    const classes = (s.listings ?? []).map((l) => resolveRec(parcels, s, l.bbl)?.class ?? "land");
    const hz = tapeHazard(s.comps ?? [], classes, rec.class, s.month);
    // a tape with no sales on it at all gives no pace; the executor's one extension is the clock it has
    const monthsToSell = hz > 0 ? 1 / hz : ESTATE_EXTENSION_M;
    const ratePct = underpaymentRatePct(s);
    const carry = shortfall * ratePct / 100 * monthsToSell / 12;
    const F = (Math.max(0, K - carry) + pen) / (1 - c);
    return {
      ...base, taxAtK: 0, Tdef: 0, lambdaS: 0, lambdaD: 0, Ftax: F, Fexch: null, exchange: false,
      estate: { exitM, dueM, extended, taxable, exclusion: law.exclusion, rate: law.rate, tax, cash: sheet.cash, shortfall, ratePct, monthsToSell, carry },
      F, route: "estate",
    };
  }

  // A TAXED HOLDER. The tax a sale would owe is paid if and when it sells;
  // a holder that is people may die holding it first, and then nobody pays
  // it (§1014). Present value of a tax paid at the first sale, a sale coming
  // at the hazard of a direct holder's twelve-year hold (λs = ln2/12, Ghent)
  // and the deaths read off the holder's own people (holderLife.ts
  // lockInShare, design D6, step 8 8.06), at its own rate r [D]:
  //   Tdef = Σ_k ω_k · T(K) · λs · ā_k(r + λs).
  // A holder with no lives to read (a corporate holder) pays at its sale:
  // Tdef = T(K) λs / (λs + r). λd is reported as the constant death hazard
  // that would give the same Tdef.
  const taxAtK = taxOnGain(K * (1 - c) - bas.AB, bas.D, rates);
  const lambdaS = lambdaSale();
  const share = status === "individual" ? lockInShare(s, h, r) : null;
  const Tdef = taxAtK * (share ?? lambdaS / Math.max(1e-9, lambdaS + r));
  const lambdaD = share !== null && share > 0 ? Math.max(0, lambdaS / share - lambdaS - r) : 0;
  // (the penalty is deductible against the sale's gain only as interest, at the owner's ordinary rate: read as paid from the net here) [D]
  const Ftax = priceForNet(K - Tdef, c, bas.AB, bas.D, rates) + pen / (1 - c);
  // AN EXCHANGE (§1031(a)(3): identify in 45 days, close in 180) defers the
  // whole gain into a replacement bought with all of the net proceeds [S:
  // Treas. Reg. §1.1031(k)-1, boot]. The deferred tax rides into the
  // replacement, so it is on both sides and cancels; what is left is the
  // round trip — selling here, and the closing on what it buys. It is open
  // only if the tape carries a replacement it could put the proceeds into.
  const Fexch = (K * (1 + BUY_CLOSING) + pen) / (1 - c);
  const need = Fexch * (1 - c);
  const exchange = (s.listings ?? []).some((l: Listing) => l.bbl !== bbl && l.ask >= need);
  const F = exchange ? Math.min(Ftax, Fexch) : Ftax;
  return {
    ...base, taxAtK, Tdef, lambdaS, lambdaD, Ftax, Fexch, exchange, F,
    route: exchange && Fexch < Ftax ? "exchange" : "tax",
  };
}

/**
 * A HOLDER'S READ OF ITS OWN DEED, for its keep and its floor: the deal on the
 * roll it holds (leasing.ts ownerDisclosure: the paper the deed conveys, which
 * a listing would hand the buyers), struck at its own read of what the market
 * pays (plans.ts ownRead, through the shop its id reads by: streetReader) —
 * the price only sizes the view's tax and loan. It was the class model's
 * building (nothing disclosed: today's occupancy at market rent, no leases)
 * struck at the conveyed appraisal, so a holder's keep and its read of the
 * market were two different buildings (owner, 2026-12-04: sellers decide on
 * their own read, never the appraisal). `value` is that read.
 */
export function holderView(s: GameState, rec: ParcelRecord, bbl: string, holderId?: string): { view: DealView; value: number } | null {
  const deed = conveyedDeed(s, rec, bbl, false);
  if (!(deed.value > 0)) return null;
  const own = disclosureFor(s, bbl) ? null : ownerDisclosure(s, rec, bbl, undefined, undefined, deed.vessel);
  // v0 is read for its income only (ownRead): no desk is asked (dealView noLoan)
  const v0 = dealView(s, rec, bbl, deed.value, undefined, undefined, false, false, own, true);
  if (!v0) return null;
  const read = Math.max(landValue(rec, s.econ), ownRead(s, streetReader(holderId ? `holder:${holderId}` : "street"), rec, v0));
  const view = read > 0 ? dealView(s, rec, bbl, read, undefined, undefined, false, false, own) ?? v0 : v0;
  return { view, value: read > 0 ? read : deed.value };
}

// ------------------------------------------------------------- the closing

/** What a private holder's closing owes the revenue, and why. */
export interface HolderSaleTax {
  tax: number; status: TaxStatus;
  /** "none": a holder the code does not tax; "exchange": the gain deferred into a replacement (§1031). */
  route: "none" | "tax" | "exchange" | "estate";
  /** the net of the sale over the adjusted basis, the depreciation taken, and that basis */
  gain: number; D: number; AB: number;
}

/**
 * THE TAX A PRIVATE HOLDER PAYS AT ITS CLOSING (step 5 PR11). The same law
 * its floor nets, on the same basis: the price less the cost of selling, over
 * its adjusted basis (holderBasis), the depreciation taken at the recapture
 * rate and the rest at the year's capital-gains rate (taxOnGain). Its floor
 * priced the sale on paying this; now the closing pays it.
 *
 *  - A holder the code does not tax (a pension board, an endowment, an
 *    investment trust distributing its gains) pays nothing.
 *  - A holder whose floor, at the closing, goes through an exchange (holder-
 *    Floor route "exchange": a replacement it could put the proceeds into is
 *    on the tape, §1031) pays nothing now: the deferred gain rides into the
 *    replacement [S: §1031(a), §1031(d) carryover basis].
 *  - An estate holds on a basis stepped up at death [S: §1014(a)], and its
 *    depreciation since: its gain is the sale over the deed's value at the
 *    date of death, at the rates people pay [S: §641, §1(h), §1411(a)(2)].
 *    The death is dated where the floor dates it: the month the settlement
 *    began (s.holderExit, where the floor starts the §6075 clock), or, for an
 *    estate that has not begun settling, before the record (an estate on
 *    the opening register was one on day one): its value at the record's
 *    opening, carried in real terms as holderBasis carries a pre-record
 *    purchase [D]. For a death on the record, the deed's value as read now
 *    stands for its value at the death: the settlement runs at most
 *    ESTATE_DUE_M + ESTATE_EXTENSION_M months past it, and the street marks a
 *    private deed once a year (streetLoans.ts readHolders) [D]. A deed it
 *    came to after the death is on its cost.
 *  - A lot has no floor on this model (a lot's value to its holder is the
 *    builders' residual the land tape reads), so it has no exchange route to
 *    read and its holder pays.
 *
 * `value` is the deed's value as its floor reads it (conveyedValue); where the
 * deed conveys nothing (a lot folded into a site), the register's own
 * appraisal, else the price. A lender holds no deed on the register (its
 * result on a deed is its own book's). No RNG.
 */
export function holderSaleTax(
  s: GameState, parcels: ParcelTable, h: Holder, rec: ParcelRecord, bbl: string, price: number,
): HolderSaleTax {
  const status = taxStatusOf(h);
  const none: HolderSaleTax = { tax: 0, status, route: "none", gain: 0, D: 0, AB: 0 };
  if (h.kind === "lender" || status === "exempt" || status === "reit" || status === "partnership") return none;
  const px = Math.max(0, price);
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const y = yearOfMonth(s.month);
  const rates = gainRates(status, y);
  const conveyed = conveyedValue(s, rec, bbl, false);
  const value = conveyed > 0 ? conveyed : s.streetDeedValue?.[bbl] ?? px;
  const building = rec.class !== "land" && rec.bldgArea > 0;
  if (status === "estate") {
    const deathM = estateDeathM(s, h) ?? s.holderExit?.[h.id];
    const sale = lastSale(s, bbl);
    if (!sale || sale.m < (deathM ?? 0)) {
      // stepped up: the deed's value at the death, depreciated since
      const B = deathM !== undefined ? value : value / townInflation(s);
      const years = Math.max(0, y - yearOfMonth(deathM ?? 0));
      const dep = building ? depreciableBasis(rec, s.econ, B, value) : 0;
      const D = dep * Math.min(1, years / deprLifeYrs(rec.class));
      const AB = B - D;
      const gain = px * (1 - c) - AB;
      return { tax: Math.round(taxOnGain(gain, D, rates)), status, route: "estate", gain, D, AB };
    }
  }
  // the floor at the closing: an exchange defers the whole gain
  if (building && conveyed > 0 && status !== "estate") {
    const view = dealView(s, rec, bbl, conveyed);
    const f = view ? holderFloor(s, parcels, h, rec, bbl, view, conveyed) : null;
    if (f?.route === "exchange") {
      const bas = holderBasis(s, rec, bbl, h, value);
      return { tax: 0, status, route: "exchange", gain: px * (1 - c) - bas.AB, D: bas.D, AB: bas.AB };
    }
  }
  const bas = holderBasis(s, rec, bbl, h, value);
  const gain = px * (1 - c) - bas.AB;
  return { tax: Math.round(taxOnGain(gain, bas.D, rates)), status, route: "tax", gain, D: bas.D, AB: bas.AB };
}

/**
 * A LENDER'S FLOOR, FOR ANY DEBTOR: what it recovers by taking the building
 * through the court instead (propmarket.ts recoveryFloor, the formula
 * shortSaleFloor reads for a firm's row). Undefined where the building
 * covers its loan.
 */
export function lenderFloor(s: GameState, rec: ParcelRecord, bbl: string, mark: number, noiYrPre?: number): number | undefined {
  const row = s.cityLoans?.[bbl] ?? s.streetLoans?.[bbl];
  return recoveryFloor(s, row, rec, mark, noiYrPre);
}

/**
 * WHAT A LENDER SELLING A DEED TAKES (step 5 P1: every listing stamps its
 * seller's floor). A desk clearing a loan in workout, or holding a deed it
 * took for its debt (REO), takes a price whose net beats what the court's
 * route recovers on its claim (recoveryFloor, the formula shortSaleFloor
 * reads for a firm's row) and, where the building covers the claim, the
 * claim itself grossed up for the cost of selling: the `clear` a forced
 * seller's terms read (propmarket.ts sellerTerms) [D]. `claim.ratePct` is the
 * loan's coupon; a deed held as REO has no loan left, so the desk's money is
 * priced at the coupon it lends on such paper today (deskCouponPct) [D]: what
 * it gives up by holding the building instead of the loan.
 *
 * Never over the desk's own ask [D]: a lender lists at its mark (lenders.ts
 * reoAsk) and takes it. That is what listing at a price says.
 */
export function lenderReserve(
  s: GameState, rec: ParcelRecord, bbl: string, claim: { balance: number; ratePct?: number }, mark: number, ask: number,
): number {
  if (!(claim.balance > 0) || !(mark > 0) || !(ask > 0)) return 0;
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const noi = rec.class !== "land" && rec.bldgArea > 0 ? dealView(s, rec, bbl, mark, undefined, undefined, false, false, undefined, true)?.noiPre : undefined;
  const court = recoveryFloor(s, claim, rec, mark, noi);
  const clear = Math.min(claim.balance / Math.max(0.5, 1 - c), court ?? Infinity);
  return Math.round(Math.max(0, Math.min(ask, clear)) / 1000) * 1000;
}

/** A desk's coupon today on paper of this class (pricing.ts liveSpread over the index): the rate a REO's money is priced at. */
export function deskCouponPct(s: GameState, lender: string, land: boolean): number {
  return bankRatePct(s.econ.indexRate, liveSpread(deskPxOf(s, lender), land ? "land" : "income"));
}

/** A desk holding a deed for its debt (REO): lenderReserve on the debt it took the deed for, at its own coupon today. */
export function reoReserve(s: GameState, rec: ParcelRecord, bbl: string, lender: string, owed: number, mark: number, ask: number): number {
  const land = rec.class === "land" || !(rec.bldgArea > 0);
  return lenderReserve(s, rec, bbl, { balance: owed, ratePct: deskCouponPct(s, lender, land) }, mark, ask);
}

/**
 * A PRIVATE OWNER IN DEFAULT (streetLoans.ts: a missed payment, a balloon it
 * cannot refinance). Its alternative to a sale is the court's: the lender
 * sells, takes its balance, and the owner keeps the surplus (courtRecovery).
 * So the owner takes a price whose net beats what the court would leave it,
 * and where the building no longer covers the loan its lender consents to a
 * price whose net beats its own recovery. Either way the floor is the
 * court's recovery, grossed up for the cost of selling. No new numbers.
 */
export function defaultFloor(s: GameState, row: { ratePct?: number }, rec: ParcelRecord, mark: number, noiYrPre?: number): number {
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  return Math.max(0, courtRecovery(s, row, rec, mark, noiYrPre)) / (1 - c);
}

// ------------------------------------------------------------- the card

/**
 * WHAT A BUYER CAN READ ABOUT THE SELLER (design §5): the register's name and
 * kind, the tax status its name declares, the deed's last sale and its date,
 * how long it has held, and for an estate in settlement the filing and the
 * statutory due date. Nothing private: not its keep, its floor, its cash or
 * whether its cash covers the bill.
 */
export interface SituationCard {
  name: string; kind: Holder["kind"]; status: TaxStatus;
  since: number;
  lastSale: { price: number; m: number } | null;
  yearsHeld: number;
  estate?: { filedM: number; dueM: number; extensionUpToM: number };
  listing?: { listedM: number; expiresM: number; monthsOn: number };
}
export function situationCard(s: GameState, rec: ParcelRecord, bbl: string, h: Holder): SituationCard {
  const sale = lastSale(s, bbl);
  const y = yearOfMonth(s.month);
  const inService = sale ? yearOfMonth(sale.m) : Math.min(y, Math.max(h.since || 0, rec.yearBuilt || 0));
  const card: SituationCard = {
    name: h.name, kind: h.kind, status: taxStatusOf(h), since: h.since,
    lastSale: sale, yearsHeld: Math.max(0, Math.floor(y - inService)),
  };
  const exitM = s.holderExit?.[h.id];
  if (h.kind === "estate" && exitM !== undefined) {
    card.estate = { filedM: exitM, dueM: exitM + ESTATE_DUE_M, extensionUpToM: exitM + ESTATE_DUE_M + ESTATE_EXTENSION_M };
  }
  const li = s.listings?.find((l) => l.bbl === bbl);
  if (li) card.listing = { listedM: li.listedM, expiresM: li.expiresM, monthsOn: s.month - li.listedM };
  return card;
}
