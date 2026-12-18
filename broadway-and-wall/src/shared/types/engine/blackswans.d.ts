import type { ParcelTable } from "@/data/types";
import type { Econ, GameState, Sector } from "./types";
export declare function setSwanDraws(on: boolean): void;
export declare function tickBlackSwans(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null): void;
export type NatSwanKind = "pandemic" | "war" | "foreign" | "techboom" | "tradewar";
export interface NatSwan {
    kind: NatSwanKind;
    m0: number;
    /** 0.25..1: a 1957 to a 2020, a Gulf to a Korea */
    sev: number;
    /** months it runs at full force (a war's length, a trade war's, a boom's) */
    len: number;
    title: string;
    why?: number;
    /** a tech boom: growth a year over trend, whether it breaks, how far and how fast */
    rate?: number;
    bust?: boolean;
    fall?: number;
    bustM?: number;
    peak?: number;
    /** a trade war: the tariff on covered imports, times the share covered */
    tariff?: number;
}
/** What the national swans do this month, as levels (log points or shares of output), read by market.ts next month. */
export interface NatSwanHooks {
    /** households' spending, log */
    c: number;
    /** the capital firms plan for, log */
    k: number;
    /** the world's output gap the city's exports sell into */
    f: number;
    /** the dollar's real level, log (+ dear) */
    q: number;
    /** government spending, share of output */
    g: number;
    /** export demand beyond the world's income (tariff retaliation, a boom's services), log */
    x: number;
    /** corporate credit spread, fraction */
    sp: number;
    /** oil's real premium, log */
    oil: number;
    /** the price-level push from oil and tariffs, log, and the annualised inflation it adds this month */
    p: number;
    infl: number;
}
/**
 * AN ANCHOR EMPLOYER CHOOSES ON COST (ONE_ECONOMY_PLAN.md §5, grown swans).
 *
 * The campus was a hazard: one in two hundred a year, a dice roll on whether
 * it walked. Now a firm decides. A large employer siting a headquarters or a
 * research campus runs a search and puts a handful of cities on a shortlist;
 * this city reaches one at `ANCHOR_SHORTLIST_HAZ` a year [K: scale — HQ-scale
 * relocations are about 1% of large firms a year (Strauss-Kahn & Vives 2009:
 * ~5% of US headquarters in five years), a town this size is on few lists].
 * Among `FINALISTS` (five: site-selection shortlists run three to five;
 * Amazon's HQ2 had twenty) it wins with logit odds on its cost against
 * theirs: the town's pay and business rent against the nation (cityLogCost,
 * the same read that brakes its growth) plus its taxes against the opening
 * (citygov.ts), the rivals drawn from the spread of US metro business costs
 * (`PEER_SD`, about 10%: BEA regional price parities and QCEW average pay
 * across metros). `COST_BETA` = 8 per log point [K]: a city 10% cheaper than
 * the field is about twice as likely to be picked, the order of the
 * location-cost elasticities in Bartik (1991).
 *
 * Between the announcement and the groundbreak the city can lose it: if its
 * costs have risen past the margin it won by, or City Hall turned against the
 * package (a populist mayor elected in the interval: Long Island City, 2019),
 * or the city is under a control board and cannot pay what it promised.
 *
 * And one that came reviews the choice when its lease is up, ten to fifteen
 * years on: it leaves if the city has grown dearer than when it chose, by
 * more than the cost of moving (`MOVE_HURDLE`, a quarter of a log point: a
 * headquarters move costs about a year or two of the savings it buys) — with
 * the same logit odds, so about one in eight leave at an unchanged cost,
 * which is Strauss-Kahn & Vives' 5% in five years over a twelve-year lease.
 */
export interface Anchor {
    id: number;
    name: string;
    sector: Sector;
    pole: number;
    /** "coming" until it breaks ground, "here" while it hires and after, "leaving" while it goes */
    state: "coming" | "here" | "leaving";
    m0: number;
    /** share of the city's jobs it brings, and the location jump at its centre */
    gain: number;
    jump: number;
    /** months of hiring (or of leaving) still to land, and the monthly pull */
    leftM: number;
    pullM: number;
    /** the city's cost (log, against the nation, taxes in) when it chose */
    costAt: number;
    breakM?: number;
    reviewM?: number;
    platformAt?: string;
    bbl?: string;
    why?: number;
}
/**
 * The city's cost to an employer, in log points: pay and rent against the
 * nation (market.ts cityLogCost) plus City Hall's taxes against the opening —
 * the payroll tax on the wage bill, the property tax on the rent.
 */
export declare function anchorCost(e: Econ): {
    total: number;
    wage: number;
    rent: number;
    tax: number;
    agglom: number;
};
/** Fire one on demand — tests and probes only; the game never calls this. */
export declare function forceBlackSwan(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, kind: "embargo" | "arrivals" | "wave" | "panic" | "campus" | "anchor" | NatSwanKind, sev?: number): void;
