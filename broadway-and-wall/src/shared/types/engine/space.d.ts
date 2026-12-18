import type { ParcelTable } from "@/data/types";
import type { BuiltClass, Econ, GameState } from "./types";
export interface SubmarketLeg {
    sf: number;
    occSf: number;
    rentSum: number;
    demandSum: number;
    lots: number;
}
export interface Submarket {
    district: string;
    /** what the district is called; the key above is what it is filed under */
    name: string;
    legs: Record<BuiltClass, SubmarketLeg>;
    totalSf: number;
    vacantLots: number;
    landSf: number;
}
/**
 * Every district's inventory, occupancy, rent and demand, class by class.
 *
 * O(parcels) — about 1,600 records, so it is cheap enough to compute on
 * render and always current, which matters more than caching would.
 */
export declare function submarkets(s: GameState, parcels: ParcelTable, bbls: string[], grain?: "district" | "block"): Submarket[];
/** A parcel's block, unique across the town: its district and its block number. */
export declare const blockKey: (rec: {
    district?: string;
    block: string;
}) => string;
export declare const legVacancy: (l: SubmarketLeg) => number;
export declare const legRent: (l: SubmarketLeg) => number;
export declare const legDemand: (l: SubmarketLeg) => number;
/**
 * What is under construction and when it lands, bucketed into forward years.
 * `years[0]` is the next twelve months.
 */
export declare function deliverySchedule(e: Econ, month: number, years?: number): Record<BuiltClass, number[]>;
/**
 * WHERE THIS LANDS IF NOBODY ELSE BREAKS GROUND.
 *
 * Roll the pipeline forward month by month, adding each cohort to stock as it
 * delivers, and letting occupancy grow at the trailing absorption rate. It is
 * deliberately naive about new starts — that is the point. The gap between
 * this line and the natural rate is the argument for or against building.
 */
export declare function projectVacancy(e: Econ, k: BuiltClass, month: number, months?: number): number[];
export type Balance = "acute shortage" | "landlord's market" | "balanced" | "tenant's market" | "glut";
/**
 * WHAT A TENANT CAN ACTUALLY GO AND LEASE, as a share of the stock — direct
 * vacancy plus everything sitting on the sublet market. This is the number a
 * broker quotes, and it is not the vacancy rate: in a bad office market a quarter of what is
 * available is somebody else's lease, and the two figures come apart by ten
 * points at exactly the moment a player most needs to know which is which.
 */
export declare function availability(e: Econ, k: BuiltClass): number;
/**
 * THE PACKAGE: the share of face the leases signing now give away in free
 * rent and allowances, 1 − effective / asking, off the town's own comps. What
 * a tenant can extract is the market's own price of slack; no vacancy norm
 * stands behind it.
 */
export declare function packageOf(e: Econ, k: BuiltClass): number;
/** Availability now less availability twelve months ago (0 before a year of record). */
export declare function availYoy(e: Econ, k: BuiltClass): number;
/** Real effective rent now against twelve months ago (0 before a year of record): the comps' net rent, deflated by the town's CPI. */
export declare function realEffRentYoy(e: Econ, k: BuiltClass): number;
/**
 * The one-word verdict, and the sentence behind it — read off what the market
 * is DOING, never off a "normal" vacancy (there is none, 2026-11-08).
 *
 * WHO HAS THE WHIP HAND IS WHO IS MOVING THE PRICE (2026-11-21). The verdict
 * read the package alone in its first band: under 2% of face given away was
 * a landlord's market whatever availability did. Shop and shed landlords
 * price by patience (tenantMarket.ts), and a patience learned from the
 * landlord's own lettings stretches with the glut, so their package hardly
 * moves: the owner's game showed shops at 10.6% vacancy, availability up
 * over the year, read "landlord's market"; and office, whose leases carry a
 * fit-out allowance in any market, read "tenant's market" at 8.7%. So the
 * verdict now reads the two things a market report watches move — real
 * effective rent over twelve months (the price, net of the package and of
 * inflation) and availability over twelve months (the quantity) — and the
 * package only for a glut. The bands are display words, stated in the
 * trade's units: a point of availability a year, 1% real rent a year (CBRE /
 * CoStar quarterly market reports call a move of that size a direction), 5%
 * real a year for a market running away; a glut is a heavy package (0.12 of
 * face; US gateway free rent alone ran 10-17 months on a ten-year lease
 * through 2020-24) with space piling up AND real rents falling. A heavy
 * package alone is not a glut: since the effective index reads what leases
 * sign at (tenantMarket.ts filteredReadOut), an office package carries its
 * fit-out allowance in any market.
 */
export declare function marketBalance(e: Econ, k: BuiltClass): {
    state: Balance;
    soft: boolean;
    pkg: number;
    availCh: number;
    rentCh: number;
    note: string;
};
/**
 * Months of standing vacant space at the current pace of absorption, plus the
 * pipeline. The single most quoted number in a real market report, and the one
 * that tells you whether a glut is a year of pain or a decade of it.
 */
export declare function monthsOfSupply(e: Econ, k: BuiltClass): number | null;
