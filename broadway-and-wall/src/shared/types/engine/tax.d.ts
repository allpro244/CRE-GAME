import { INCOME_TAX_RATE, NOL_SHELTER_CAP } from "@/shared/tax";
export { INCOME_TAX_RATE, NOL_SHELTER_CAP };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
export declare function taxAppealQuote(s: GameState, parcels: ParcelTable, bbl: string): {
    assessed: number;
    target: number;
    annualSavings: number;
    fee: number;
    months: number;
    odds: number;
    /** what you keep of it a year: less what tenants and partners get, and what an abatement already takes off */
    yours: number;
    /** the city's next reassessment, when it ends */
    untilM: number;
    /** what you keep until then if value holds, less the fee */
    worth: number;
} | null;
export declare function fileTaxAppeal(s: GameState, parcels: ParcelTable, bbl: string): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Monthly board decisions. Mutates the monthly tick's cloned state. */
export declare function tickTaxAppeals(s: GameState, parcels: ParcelTable): void;
/**
 * HOW MUCH OF THE DIRT IS IN THE PRICE — the band, not the number.
 *
 * Anchors the city is measured against (`pnpm exec node test/landshare.mjs`):
 * land is roughly 10-20% of improved value on cheap fringe industrial ground,
 * 30-50% across US metros, and 60-80% on a prime CBD corner. The floor exists
 * because there is always dirt under a building; the ceiling because a price
 * at or below the land value is a teardown, where the improvement basis is
 * nominal rather than nothing. Measured on this city, the median deed sits at
 * a land share near 0.25-0.35 — inside the band, so the clamp is a guard on
 * the tail and not the number doing the work.
 */
export declare const LAND_SHARE_MIN = 0.1;
export declare const LAND_SHARE_MAX = 0.8;
/**
 * Used only when the parcel has no land read at all — the metro-typical share.
 * [S~: Case 2007 (Lincoln Institute, "The Value of Land in the United States"):
 * land was 31% of the value of all US real estate in 2005.]
 */
export declare const LAND_SHARE_TYPICAL = 0.3;
/**
 * THE DEPRECIABLE HALF OF WHAT YOU PAID — allocated, not asserted.
 *
 * This used to be `costBasis * 0.8` on every deed in the city: a flat 80/20
 * standing in for an allocation the engine already has the parts to make. It
 * matters twice — the annual shelter and the §1250 recapture bill on the way
 * out both scale with it — so a constant here is wrong in both directions at
 * once, over-sheltering a downtown tower whose land is half the price and
 * under-sheltering a suburban shed whose land is a fifth.
 *
 * The mechanism is the one practice uses: the ASSESSMENT-RATIO METHOD. Split
 * the price you paid in the same proportion the roll splits today's value, and
 * depreciate the improvement half. The engine prices dirt per parcel already
 * (`landValue`, the residual-versus-holder read), and the denominator is the
 * same `ownedHoldingValue` mark the assessor, the lender and the header use —
 * so the split cannot disagree with the value it came from.
 *
 * The one thing this does not do that the code does: an allocation is fixed at
 * acquisition and stays fixed, and this re-reads the ratio each January
 * because a holding carries no acquisition-time land mark. The drift that
 * causes is bounded by the band and by the remaining-basis cap; what it buys
 * is that a development (cost capitalised entirely to improvements) and a
 * §1014 step-up (basis reset to market) both flow through correctly with no
 * stale figure left behind.
 */
export declare function depreciableBasis(rec: ParcelRecord, econ: Econ, costBasis: number, marketValue: number): number;
/** Straight-line life. Residential rental runs 27.5 years, everything else 39. */
export declare function deprLifeYrs(cls: string): number;
export interface TaxYear {
    /** Portfolio taxable income before any carried loss is applied. */
    taxable: number;
    /** Carried loss consumed against this year's income. */
    sheltered: number;
    /** Loss still banked after the year closes. */
    carry: number;
    /** Income the carry could not reach — the 80% cap, or no bank to draw on. */
    taxed: number;
    tax: number;
}
/**
 * THE LOSS CARRIES — one function, so the news line, the Books page and the
 * cheque cannot disagree about what was sheltered.
 *
 * January used to compute `max(0, taxable) * 0.25` and drop the negative on
 * the floor. That inverts the defining fact of the business: depreciation
 * exists to throw a paper loss against a property that pays cash, and the
 * whole value of the loss is that it does not expire with the year. A
 * development year, a lease-up year or a soft year banks the shelter and the
 * income that follows arrives already covered. Thrown away, a sheltered year
 * was silently a wasted one and the next bill came at full freight.
 */
export declare function settleIncomeTax(taxable: number, carryIn: number): TaxYear;
