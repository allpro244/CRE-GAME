/**
 * EVERY TENANT KEEPS BOOKS (2026-10-15). Hidden from the player — a landlord
 * never sees a tenant's accounts — but they are what decides whether the rent
 * gets paid.
 *
 * A tenant's business is its trade's business (market.ts FIRM_PROFILE and the
 * trade's aggregate books) with its own draw on top, fixed at signing and
 * deterministic in who the tenant is:
 *
 *   revenue      sized off the rent it agreed to: rent is a share of revenue
 *                near its trade's norm (some tenants stretch for the space)
 *   - costs      wages and everything else, moving with revenue
 *   - rent       what the lease actually charges — FIXED while revenue moves,
 *                which is the operating leverage that makes a downturn bite
 *   - interest   its own debt: a floating share at the short rate plus its
 *                credit spread, the rest fixed and rolling at the long rate
 *   = cash       which runs down when the business cannot carry its costs
 *
 * Revenue follows the tenant's headcount (`staff`) and its trade's sales per
 * worker, so a recession squeezes twice: fewer people, each selling less.
 * The credit grade at signing sets how thick the margin, how heavy the debt
 * and how deep the cash: an investment-grade tenant can ride out years that
 * end a start-up in months. Default, rent-relief letters and credit
 * migration read these books (leasing.ts).
 */
import type { Credit, Econ, Tenant } from "./types";
import { type IndustryId } from "./industries";
/**
 * A SHED TENANT KEEPS A SHED BUSINESS'S BOOKS (2026-11-10). The trade
 * profiles (market.ts FIRM_PROFILE) are the office and shop trades': a food
 * or apparel firm there is a restaurant or a clothes shop, paying ~9% of its
 * sales in rent. The street's shed firms are in those trades too — a food
 * plant, a garment works, a wholesaler — and kept the shop's books, so a shed
 * firm sold a shop's sales on its floor (revenue per foot = rent per foot over
 * the rent share), three times the rent's weight on its margin; every point
 * shed rents outran its trade's sales took ~0.1 points of margin, not ~0.03.
 * Measured, seed 11, years 3-8: shed tenants went dark at 15% of shed stock a
 * year (offices 2.7%, shops 4.7%), food plants 15%, garment works 42%; the
 * record for industrial tenants is ~1-3% (Prologis bad debt ~0.3-0.5% of
 * revenue, retention 69-87%; BDS establishment exits in manufacturing and
 * wholesale ~6-8% a year counting moves and lease-end closures).
 *
 * A shed firm's books are its industry's, renting its floor:
 *   rent share  US industrial rent 2023 (~$9.8/sf a year NNN, Cushman &
 *               Wakefield MarketBeat: $9.59 Q2 2023, +10% over the year) [S~]
 *               times the industry's feet a worker over its output a worker
 *               (industries.ts sfPerWorker, BEA output over CES heads) [D].
 *               It reproduces the BEA rent row where the floor is mostly
 *               rented — wholesale 3.2% against BEA 3.8%, trucking 3.5%
 *               against 2.3% — and gives the renter's share where plants
 *               are mostly owned (food plants 1.5% against BEA's 0.5%).
 *   margin      the industry's EBITDA over sales, US listed firms, January
 *               2026 (Damodaran, NYU Stern, margin.html) [S]: distributors
 *               11.4%, food processing 15.3%, apparel 11.5%, trucking 15.6%,
 *               transportation 9.8%. The grade still scales it (`GRADE`).
 * Leverage, floating share and spread stay the trade's (FINANCE_LIKE).
 */
export declare const SHED_RENT_PSF_2023 = 9.8;
export declare const SHED_MARGIN: Partial<Record<IndustryId, number>>;
/**
 * The margin and rent share a tenant's books are built on: its trade's
 * (FIRM_PROFILE), or on a shed floor its industry's (`shedBook`) — the one
 * the city's books hold it in, else its trade's shed industries weighted by
 * US employment (TRADE_TO_INDUSTRY).
 */
export declare function bookProfile(t: {
    sector: Tenant["sector"];
    use?: string;
    ind?: number;
}): {
    margin: number;
    rent: number;
};
export interface TenantFin {
    /** revenue at signing, $/yr, and the trade's sales per worker then */
    rev0: number;
    prod0: number;
    /** the price level when the books opened — revenue is in dollars of the day */
    cpi0?: number;
    /** the share of revenue that is neither rent nor margin (wages, goods, services) */
    otherShare: number;
    /** last year's revenue, smoothed — what the cost base was built for */
    revRef?: number;
    cash: number;
    debt: number;
    fixed: number;
    spread: number;
    float: number;
    lev: number;
    /** this month's read: EBITDA over interest, months of costs in the bank, EBITDA margin */
    cover: number;
    liqM: number;
    margin: number;
    /** the firm's own fortunes: log sales against its trade's, and the month last drawn */
    z?: number;
    zM?: number;
    /** months of fortunes drawn since the books opened (absent on an old save: a firm long in business) */
    zN?: number;
    /** the part of the firm's headcount its own fortunes hired or shed (streetRolls.ts staffMonth): its sales already carry it */
    staffZ?: number;
    /** the security deposit it has posted with its landlord: out of its cash at signing, back at a lease that ends in good standing */
    dep?: number;
    /** its bank line: the limit struck at the last annual review, the month struck, and the earnings run-rate it was struck on */
    line?: number;
    lineM?: number;
    ebRef?: number;
    /** its books are its own row of the town's economy (absent on an older save, whose books were worked backwards from its rent) */
    own?: boolean;
    /** its payroll, $/yr */
    pay?: number;
    /** what a year of its sales leaves after pay, purchases, taxes and interest, before rent (the last twelve months' mean), $/yr */
    left?: number;
}
/**
 * A FIRM'S OWN FORTUNES (2026-10-16). Two firms in one trade do not have one
 * year: one wins the big client and the other loses it. Each firm's sales run
 * on its trade's plus a persistent shock of its own — monthly persistence 0.985,
 * so a good or bad run lasts years — sized so a small unrated firm's sales
 * GROW at the dispersion small firms' do: 20-35% a year either side of its
 * trade's (Census Business Dynamics Statistics) [S]. A year's change in z
 * has a spread of Z_SIG/sqrt(1-rho^2) x sqrt(2(1-rho^12)) = 3.33 Z_SIG, so
 * 0.075 gives 25% [D]; the level then sits 0.43 either side of the trade's, a
 * 90/10 ratio of ~3 in sales per head, inside the 2-4 measured within US
 * industries (Syverson 2011, JEL) [S]. Failures come out of this and the
 * trade's year through the books; nothing is drawn at a fixed rate.
 * (Until 2026-10-29 this was 0.033, "19% either side" as a LEVEL, and the
 * draws it scaled were correlated 0.77 month to month (value.ts hashNormal,
 * unmixed), so the fortunes wandered far wider than either number said.
 * Measured on seed 550991 over ten years, firms going dark a year by grade,
 * small / mid-market / investment grade, against ~5% / ~1.5% / ~0.5%
 * (S&P long-run, SBA): correlated draws at 0.033, 7.2% / 3.8% / 2.1%;
 * independent draws at 0.033, 0.6% / 0.1% / 0.1%; at 0.075, 4.7% / 0.8% / 0.2%.)
 */
export declare const Z_RHO = 0.985;
export declare const Z_SIG = 0.075;
/**
 * ...and by covenant, because covenant is mostly size: an investment-grade
 * name sells to thousands of customers in several lines, a small unrated
 * shop to a handful. Sales volatility falls steeply with firm size (Comin &
 * Philippon 2005; Davis et al. 2006).
 */
export declare const Z_GRADE: Record<Credit, number>;
/** Months of costs a tenant keeps in cash before it pays the surplus out. */
export declare const CASH_KEEP_M = 1.5;
export declare const GRADE: Record<Credit, {
    margin: number;
    lev: number;
    cashM: number;
    spread: number;
}>;
/** The opening's rent per foot and price level, which sales per head are measured from. */
export declare function revAnchor(e: Econ): {
    cpi: number;
    rent: Partial<Record<string, number>>;
    eff?: Partial<Record<string, number>>;
    prod?: Partial<Record<string, number>>;
};
/**
 * WHAT A FIRM'S TRADE CAN PAY FOR SPACE NOW, AGAINST WHAT THE MARKET ASKS
 * (REAL_ECONOMY_PLAN 4.1, 2026-11-05). A firm values space at the market rent
 * for the address (tenantMarket.ts worthOf) — and the market rent is what firms
 * paid, so what a firm would pay rose with the rent index itself and nothing a
 * firm earned ever pushed back: shop rents climbed 90% through a run to 27%
 * vacancy (audit seed 11). What a trade can pay for space is its rent share of
 * what it sells, and what it sells per foot is the opening's (the anchor the
 * books are sized from) carried forward by the price level and the trade's own
 * sales per worker. This is that capacity over today's rent index: exactly 1
 * at the opening, under 1 once rents outrun what the trade earns, over 1 when
 * they lag it. It multiplies what the space is worth to the firm.
 */
export declare function rentCapacity(e: Econ, t: {
    sector?: Tenant["sector"];
}, k: "office" | "retail" | "industrial"): number;
/**
 * What a firm in this trade would clear if it started up here today: its
 * trade's normal margin, less what today's rent takes of a head's sales
 * beyond the trade's normal rent share. `space` is the footage per head it
 * would take at today's rent (1 at the opening's).
 */
export declare function entrantMargin(e: Econ, sector: Tenant["sector"], k: "office" | "retail" | "industrial", space: number): number;
/** Open a tenant's books if it has none (old saves, new leases). Deterministic. */
export declare function tenantFin(e: Econ, t: Tenant): TenantFin;
/**
 * One month of a tenant's business. `rentDueYr` is what the lease charges this
 * month, annualised (zero in a free-rent month).
 */
export declare function tickTenantFin(e: Econ, t: Tenant, rentDueYr: number, creditOpen: number): TenantFin;
/**
 * A TENANT FAILS WHEN ITS BOOKS DO (2026-11-11): it is out of cash after
 * drawing everything its lender will give it (tickTenantFin draws on the bank
 * when cash runs short, up to what its earnings will carry and only while
 * the credit window is open), so it cannot pay what falls due — cash-flow
 * insolvency, the test for an involuntary bankruptcy petition (US Bankruptcy
 * Code §303(h)(1): "generally not paying such debtor's debts as such debts
 * become due") [S]. It was a hazard curve on interest cover and cash
 * (FAIL_K × e^(1.1·cover stress + 2.2·cash stress)) fitted so the street
 * produced the rated default rates; now the default rate is whatever the
 * firms' own fortunes produce. What no set of accounts sees coming — fraud,
 * a founder's death — stays a hazard (BACKGROUND_FAIL), being the outside
 * world rather than a decision.
 */
export declare function tenantInsolvent(f: TenantFin): boolean;
/**
 * THE GRADE ITS BOOKS EARN (2026-11-10), the financial half of a rating. S&P
 * rates a company on its business risk and its financial risk together
 * (S&P Global Ratings, Corporate Methodology, 2013) [S]; here the business
 * half is the firm's size (tenantMarket.ts creditOfSize — the street's own
 * covenant rule) and this is the financial half, off EBITDA / interest on
 * S&P's standard-volatility ratio grid (Corporate Methodology: Ratios And
 * Adjustments, 2013): cover of about 6x and above reads "intermediate" or
 * better, under 2x "highly leveraged" [S~: the two cut-offs as recalled, not
 * re-checked against the document]. Intermediate or better carries an
 * investment-grade name (2), the bands between a mid-market one (1), highly
 * leveraged no better than small unrated (0).
 * Under a month of costs in the bank is "weak" liquidity, which S&P caps at
 * 'b-' whatever the ratios (Liquidity Descriptors For Global Corporate
 * Issuers, 2014) [S] — grade 0. A firm's grade is the lower of the two halves.
 */
export declare function finGrade(f: TenantFin): Credit;
/** 0..~3: how hard the business is squeezed — what makes a tenant write for relief. */
export declare function tenantSqueeze(f: TenantFin): number;
/** Share of a commercial class's let space by covenant: investment grade, mid, weak (sf-weighted). */
export declare const STREET_GRADE_SF: Record<Credit, number>;
export interface StreetCohort {
    t: Tenant;
    w: number;
}
/** Representative tenants per trade and covenant on the street. */
export declare const STREET_PER_COHORT = 6;
/**
 * One month of the street's tenants in class `k`. Returns the share of the
 * street's let space whose tenants failed this month (beyond the background
 * a market's ordinary churn already carries).
 */
export declare function tickStreetTenants(e: Econ, k: "office" | "retail" | "industrial", sectors: Tenant["sector"][], sectorShare: Partial<Record<string, number>>, month: number): number;
/** The background odds already carried by a market's ordinary churn. */
/** What no set of books sees coming — fraud, a death — per month, by covenant. */
export declare const BACKGROUND_FAIL: Record<Credit, number>;
