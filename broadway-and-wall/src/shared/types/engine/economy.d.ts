import { REV_RING } from "@/shared/economy";
export { REV_RING };
import type { GameState, Sector, Tenant } from "./types";
import { type BuyerType } from "./industries";
import { type Ledger } from "./sfc";
import { F64, reviveEconomy } from "@/shared/economyCols";
/** Off-map firms kept per industry: the sample each industry's off-map employment is shared over. [K] (precision, not a fact) */
export declare const OFF_PER = 6;
/**
 * The off-map sample's fortunes. A named firm reads its tenant books' own
 * draw (tenantBooks.ts Z_SIG, a single firm's). An off-map "firm" is a sixth
 * of an industry's off-map employment — many firms — so its fortune is their
 * average and far narrower than one firm's; since sales are shared against
 * each group's own mean (tickEconomy, step 6), this only moves sales between
 * the six, never between the map and the rest of the industry. [K] precision,
 * not a fact: the tenant books' persistence, at the older single-firm step.
 */
declare const Z_RHO = 0.985, Z_SIG = 0.033;
/** Months of costs a firm keeps in cash; surplus over it paid out at 15% a month (tenantBooks.ts CASH_KEEP_M; JPMorgan Chase Institute 2016). [S] */
declare const CASH_KEEP_M = 1.5, PAYOUT_M = 0.15;
/** Debt moves toward what a lender would write over three years (market.ts tickFirmBook, tenantBooks.ts). [K] */
declare const DEBT_ADJ_M = 36;
declare const NO_SEC = 255;
/** The firms, one column per field (F64, src/shared/economyCols.ts); firm n is ledger slot n. */
type F64Name = typeof F64[number];
export type FirmColumns = {
    [K in F64Name]: Float64Array;
} & {
    /** A named firm's id (Tenant.fid, >= 0), or an off-map firm's (< 0). */
    id: Float64Array;
    /** Index into INDUSTRY_IDS. */
    ind: Uint8Array;
    /** The engine trade it was drawn from (index into SECTORS; 255 for none). */
    sec: Uint8Array;
    /** The month its books opened. */
    openM: Float64Array;
};
export interface EconomyMonth {
    m: number;
    /** Final demand, a month: households (non-housing), government, building projects, exports. */
    C: number;
    G: number;
    P: number;
    X: number;
    /** The register's wages, and the cash wages the firms' books paid. */
    hhWagesRegister: number;
    hhWagesFirms: number;
    /** Output by industry, its buyers [households, firms, government, construction, exports], heads (engine) and the heads the output implies. */
    x: number[];
    buy: number[][];
    heads: number[];
    namedHeads: number[];
    impliedHeads: number[];
    /** A local trade's sales over its orders this month: below 1 when its staff could not make them all (`tickEconomy`). */
    served?: number[];
    /** The ledger's identity residual and the market clearing account after the month. */
    ledgerSum: number;
    ledgerGross: number;
    market: number;
    iters: number;
    /** Each industry's employment (what its firms staff to: `staff`), the town's jobs as the engine read them, and the register's earners by industry. */
    engHeads?: number[];
    jobsEngine?: number;
    regEarners?: number[];
    /** Health care bought for the register's people by employers' insurance and by Washington, a month. */
    health?: {
        employers: number;
        federal: number;
    };
    /** What construction was bought for, a month. */
    con?: ConstructionDemand;
    /** The nation's oil price, $ a barrel, and its real level against the opening. */
    oil?: number;
    oilReal?: number;
}
export interface EconomyState {
    v: 1;
    openM: number;
    /** Firms in use = L.slot.n. */
    f: FirmColumns;
    nextOff: number;
    L: Ledger;
    /** Calibration, at the opening. */
    w0: number;
    lnY0: number;
    manuf0: number;
    /** Local purchase coefficient by commodity: the share of the town's use of it bought from the town's own firms. */
    rpc: number[];
    /** Exports a month at the opening, and the signal each moves with. */
    X0: number[];
    sig0: number[];
    /** Output per worker of the trades behind each industry at the opening (exports are priced at unit labour cost: pay over it). */
    prod0: number[];
    /** Engine trades behind each industry's exports: heads at the opening. */
    sigW: Partial<Record<Sector, number>>[];
    last: EconomyMonth | null;
    /** The nation's technology level at the opening (market.ts nat.techLn): off-map exports are priced at unit labour cost against it. */
    tech0?: number;
    /** This month's labour demand (tickFirms, read by the household register): heads by industry, the named firms' part, and the engine's way of sizing them. */
    cur?: {
        m: number;
        heads: number[];
        named: number[];
        eng: number[];
    };
    /** The public payroll and the register's people at the opening: government heads follow the people (demandHeads). */
    gov0?: number;
    persons0?: number;
    /** The oil price (tickOil): its real log level, the nation's prices at the opening, and $ a barrel. */
    lnOil?: number;
    natCpi0?: number;
    oil?: number;
    /** A national swan's level on each industry's exports, log (blackswans.ts swanSec, shared over the trade's industries). */
    swanInd?: number[];
    /** Each industry's employment: what its firms staff to, moving toward the heads its output needs (`staff`); last month's; the opening's. */
    emp?: number[];
    empPrev?: number[];
    emp0?: number[];
    /** Exports at the opening in heads (dollars over output per head): what the nation's demand index multiplies. */
    XJ0?: number[];
    /**
     * What the nation buys (`tickExports`): its employment in each industry, log
     * against the opening, and that industry's national trend now; the town's
     * share of it, log against the opening — the sum of its firms' orders; the
     * national output gap at the opening; the level the black swans have moved
     * the town's employers by (log).
     */
    lnNat?: number[];
    natTr?: number[];
    lnShare?: number[];
    gap0?: number;
    swanLn?: number;
    /** Each industry's trend run so far (log, the sum of `natTr` a month), and the log of the nation's mix at those runs (sum over industries of its opening share times exp(run)): its shares of the labour force (`tickExports`). */
    natX?: number[];
    natZ?: number;
    /** What the town's firms in each industry would win of a tender, quality and price, when their orders were first booked (`tickExports`); the orders they held after last month's tender. */
    xa0?: number[];
    xoTot?: number[];
    /** Each local trade's share of the town's orders it served last month: custom lost to out-of-town suppliers returns at the re-tender pace (step 4). */
    servedM?: number[];
    /** The labour force, last thirteen months (tickExports: new firms where the workers are). */
    lfPast?: number[];
    /** The island's share of each industry at the opening: its named firms' heads over its heads. */
    sigma?: number[];
    /** Output at the opening (the trades' sales read-out). */
    x0?: number[];
    /**
     * The past year, rolled (a twelve-month moving average, updated in
     * `tickEconomy`): each industry's employment, exports, what households and
     * other firms bought of it, the town's share of the nation's demand (log),
     * and the town's heads and household spending — what the cause ledger's
     * "since a year ago" reads (why.ts). Records; nothing decides on it.
     */
    ema?: {
        emp: number[];
        X: number[];
        hh: number[];
        firms: number[];
        share: number[];
        heads: number;
        C: number;
    };
    /** The last 13 months by industry, oldest first, for the screens: output, heads, exports, EBITDA margin. Read by nothing in the world. */
    ih?: {
        m: number;
        x: number[];
        heads: number[];
        ex: number[];
        mg: number[];
    }[];
    /**
     * NAMED LINKS BETWEEN FIRMS (step 2d, `tickLinks`): supplier and customer
     * firm ids, the supplier's industry, the month it was signed and the month
     * it is next up for renewal, and last month's flow ($ a month). Typed
     * columns, about 17 bytes a link in a save (`reviveLinks` mends a JSON
     * copy). Read by nothing in the world but the fortunes they move (`linkDz`,
     * delivered a month on through economyToEngine).
     */
    lk?: Links;
    /** Each firm's latest loss of a customer that mattered: the cause ledger's event, the month, its share of sales. */
    lkLoss?: Record<string, {
        id: number;
        m: number;
        share: number;
    }>;
    /** This month's moves in a firm's fortune from links won and lost (log), for its tenant books next month. */
    linkDz?: Record<string, number>;
    /** What the town's firms posted this month (`postPayAndPrices`), and the last 13 months of the town's posted pay. */
    posted?: Posted;
    wageHist?: number[];
    /** Each industry's heads in town when its unit cost was first read: what agglomeration is measured against (`unitCoster`). */
    aggH0?: number[];
}
export { reviveEconomy };
/**
 * THE FIRM COLUMNS AS A SAVE CARRIES THEM: only the rows in use. The columns
 * run at the slot ledger's capacity, which doubles as firms open (sfc.ts
 * ensureSlots), so up to half of every column is rows no firm has — measured
 * on a year-1 Great City (tools/save-size.mjs): 4,049 firms in 8,192 rows,
 * 1.0 of the save's 12 MB. A row past L.slot.n is never read: addFirm writes
 * every column of the row it opens, and growCols itself keeps only the first
 * n. `regrowEconomy` puts the capacity back on load. Pure: the live state is
 * not touched.
 */
export declare function packEconomyForSave(E: EconomyState): EconomyState;
/** A loaded economy's firm columns back at the slot ledger's capacity (the inverse of packEconomyForSave). */
export declare function regrowEconomy(E: EconomyState): void;
/** The stream's step, for the harness that holds it equal to market.ts mulberry32Step. */
export declare function economyStreamStep(st: number): number;
/**
 * THE NATION'S DEMAND FOR THE TOWN'S EXPORTS, a month on (step 2). Each
 * industry's national employment is the nation's labour force (growing at
 * industries.ts NAT_LABOUR_FORCE_GROWTH, CBO) times the industry's share of it.
 * The shares move by the industries' trends against one another: each trend
 * centres on its 1990-2019 CES rate (industries.ts NAT_TREND) and wanders round
 * it with a generation's memory (market.ts NAT_TREND_SD, NAT_TREND_TAU_M —
 * manufacturing grew for a century and shrank for half of one); an industry's
 * share is its opening share (NAT_EMP_SHARE) times exp of its trend run so far,
 * over the same sum across industries, so care and tech gain on apparel while
 * the nation's total stays what its people allow. That is the rest of the
 * world, an input. The black swans' level events (an anchor's
 * campus, a broke city's layoffs) move it too. Draws on the economy's stream
 * only.
 *
 * THE TOWN'S SHARE OF IT IS THE ORDERS ITS FIRMS WIN (FORMULA_LEDGER #9).
 * This was an equation: a random walk of "fortune" per industry plus a pull
 * of 4% a year of the town's log cost gap (LOCATION_PULL). Now each firm holds
 * its own national orders (`xo`, a share of its industry's opening exports)
 * and wins or loses them on its quality-adjusted price — the price it posts
 * from its unit cost (its pay, the rent on its lease and its inputs,
 * `postPayAndPrices`) and its quality (`q`, `tickQuality`). National buyers
 * re-tender a contract when it ends, a 1/TENDER_M share of their orders a
 * month (the contracts' own terms, 24-48 months, `tickLinks`); a firm wins
 * its capacity's share of what is tendered times its quality, times its price
 * to the power -SUBST_ELAST of its industry (industries.ts: steel is bought on
 * price, a lawyer on quality) — a CES demand among suppliers of one product
 * with quality as the demand shifter (Armington 1969; Khandelwal 2010; Hallak
 * & Schott 2011) — over what the same sum was when the books opened (`xa0`),
 * so the town opens on its own share. When a firm closes, its customers
 * re-tender its orders to the nation, and the town keeps of them only its
 * share of the nation's capacity; the town's new firms win orders as new
 * firms do everywhere (`tenderOrders`). The town's share is the sum of its
 * firms' orders.
 */
/**
 * WHAT NEW FIRMS WIN, a year, as a share of what their industry already sells:
 * US job creation by establishment births, 2010-2019 mean 4.16% of employment
 * a year (deaths 3.73%) — Census Business Dynamics Statistics, bds2022.csv,
 * `job_creation_rate_births` [S]. Establishment births, not firm startups: a
 * new office of an insurer from out of town wins its orders the same way. New
 * firms start where their industry already is (Glaeser & Kerr 2009: entry
 * scales with the local industry's size), so the town's entrants win at the
 * nation's rate times what its industry holds.
 */
declare const ENTRY_YR = 0.0416;
/**
 * ...AND MORE OF THEM WHERE THE WORKERS ARE (2026-11-07). New firms start where
 * labour is arriving: across US states 1979-2007, a point of labour-supply growth
 * over the nation's (instrumented on 20-year-lagged births and historical
 * migration) raised the startup rate 1.19 points (Karahan, Pugsley & Sahin,
 * "Demographic Origins of the Startup Deficit", NY Fed SR 888 / AER 2024, §4).
 * That is a share of FIRMS; a startup employs less than the average firm, and
 * births' job creation runs 0.424 of their entry rate (Census BDS 2010-19:
 * 4.16% against establishment entry 9.81%), so a point of excess labour-force
 * growth adds about half a point a year to what new firms win [S].
 *
 * Until this, entry was the nation's rate whatever came to town, so every job
 * was the export base times the local multiplier and a bigger labour force
 * added none: in the arrivals shock (+30% people) hiring absorbed 14-26% of
 * the new labour force and 87-106% of the rest left again; with the base
 * grown alongside, jobs +25% and unemployment back to the control's within
 * three years (twin probes, seed 22).
 */
declare const ENTRY_PER_LS: number;
/**
 * ...AND WHAT CLOSING FIRMS LOSE, for the firms the town's books do not name.
 * A named firm's closure is the street's (its orders leave with it, above);
 * the off-map sample stands for the rest of the industry, whose firms close
 * as firms do everywhere: US job destruction by establishment deaths,
 * 2010-2019 mean 3.73% of employment a year (Census BDS, bds2022.csv,
 * `job_destruction_rate_deaths`) [S]. Without it the sample's industries
 * gained entrants and lost no one, and their share of the nation's orders
 * crept up (measured: the town's jobs +1.7 to +4.5% at year 10).
 */
declare const EXIT_YR = 0.0373;
/** Contracts between firms run 24-48 months (`tickLinks`, TERM): the first month and the span of the draw. */
declare const TERM_LO = 24, TERM_SPAN = 25;
declare const TENDER_M: number;
export interface ConstructionDemand {
    /** New commercial building (the pipeline), repairs to let commercial floors, to let flats, to owner-occupied homes, public works — a month. */
    pipeline: number;
    repairCommercial: number;
    repairFlats: number;
    repairOwners: number;
    publicWorks: number;
}
/**
 * THE MONTH'S FIRST HALF, before the household register (sim.ts): firms that
 * closed or left the engine's sight close their books, new ones open theirs,
 * the nation's demand for the town's exports moves (`tickExports`), and every
 * industry's employment is set (`staff`) — the labour demand the register's
 * earners are matched to. Writes `s.economy` and `s.streams.economy` only.
 * Opens the books the month after the register is seeded.
 */
export declare function tickFirms(s: GameState): void;
export interface Links {
    s: Int32Array;
    c: Int32Array;
    j: Uint8Array;
    m0: Int16Array;
    ren: Int16Array;
    f: Float32Array;
}
/** Each named firm's name now, by firm id: the street's rolls, the player's buildings, the firms looking. */
/** Each named firm's name by its id (households.ts reads it for the workers it lays off). */
export declare function firmNamesOf(s: GameState): Map<number, string>;
/**
 * WHO SELLS TO WHOM, BY NAME (ONE_ECONOMY_PLAN step 2d). Each named firm keeps
 * a few real suppliers — "Ashe & Porter audits Ridgeway Machinery" — and buys
 * the rest of each input through its industry's pool, split by the IO table.
 *
 *   LINKS_PER_FIRM   suppliers a firm keeps by name: 3, so with the links it
 *                    holds as a supplier a firm has about six named
 *                    relationships [K: the plan's "about 5"; US firms in
 *                    Compustat report 2-4 major customers each — Atalay et
 *                    al. 2011, "Network structure of production", PNAS].
 *   LINK_SHARE       of what a firm buys of an industry from town, the share
 *                    its named suppliers in it take: half [K]. A single
 *                    customer is capped at CUSTOMER_CAP of a supplier's sales:
 *                    a supplier's largest customer averages about a fifth of
 *                    its sales among firms that report one (Patatoukas 2012,
 *                    "Customer-base concentration", Accounting Review) [S~].
 *   TERM             contracts run 24-48 months [K: B2B service agreements of
 *                    two to four years]; at renewal the customer re-tenders
 *                    and moves with SWITCH_P [K], more when its supplier is
 *                    short of cash (less than a month of costs) — a supplier
 *                    in trouble is a supplier that may not deliver.
 * A supplier is chosen among the island's named firms in the industry the
 * customer buys from, in proportion to what the customer buys of each
 * industry from town (IO_A x the local purchase coefficient), then to the
 * supplier's size, its cash (reliability), its quality and its price against
 * its industry's average to the power -SUBST_ELAST (industries.ts). Not yet
 * read: distance (the books do not hold where a firm is).
 *
 * WHAT A LINK DOES. Winning or losing a named customer moves the supplier's
 * own fortune (its tenant books' z, tenantBooks.ts) by the share of its sales
 * the customer was: the dollars come from or go to its industry's other firms
 * — the customer's business does not vanish when it moves, it goes to a rival.
 * When a customer closes, its industry's other firms take its work and buy
 * through the pool; its suppliers lose what it bought of them. That is the
 * shock travelling along the link, and the cause ledger says so: "Harlan
 * Works lost Ridgeway Machinery (14% of sales)".
 */
declare const LINKS_PER_FIRM = 3, LINK_SHARE = 0.5, CUSTOMER_CAP = 0.25, SWITCH_P = 0.15, SWITCH_DISTRESS = 0.35;
/** A firm's named customers and suppliers, biggest first: who, the dollars a month, and the share of the supplier's sales. Pure. */
export declare function firmLinks(s: GameState, fid: number): {
    customers: {
        fid: number;
        name: string;
        flow: number;
        share: number;
        since: number;
    }[];
    suppliers: {
        fid: number;
        name: string;
        flow: number;
        share: number;
        since: number;
        industry: string;
    }[];
};
/** The cause ledger's event for a firm's latest loss of a customer worth 5% of its sales or more, in the last two years. */
export declare function whyFirmLoss(s: GameState, fid: number): number | undefined;
/**
 * THE MONTH'S MONEY, after the household register has been matched to the
 * heads (sim.ts). Reads the world; writes `s.economy` only. A month whose
 * first half did not run (no books yet) does nothing.
 */
export declare function tickEconomy(s: GameState): void;
/**
 * THE MONTH, AS THE ENGINE WILL READ IT: written into `s.econ.eco` after the
 * household register has filled the heads and the books are kept (sim.ts),
 * read by the engine the month after (market.ts, streetRolls.ts) — the data a
 * statistician has. Before the books open it carries the register alone.
 *
 *   the register   earners in work (the town's jobs), the labour force, the
 *                  jobless rate, people, households, the age mix, renters;
 *   the floor      what each class's tenants need: every industry's heads on
 *                  the floor it rents — not at home, not in a building of
 *                  its own (industries.ts OFF_FLOOR, REMOTE) — at its feet a
 *                  worker (industries.ts sfPerWorker);
 *   the industries each one's employment, a month ago, and the heads the
 *                  island's named firms form toward: its share of the
 *                  industry at the opening (`sigma`);
 *   the trades     each engine trade's employment and real sales against the
 *                  opening, its industries' by the heads it had in each — the
 *                  read-out that replaces the trades' own books.
 */
export declare function economyToEngine(s: GameState): void;
/**
 * A SAVE FROM BEFORE STEP 2b (24 industries). Its books are closed and reopen
 * on the 68 this month, as at an opening (the firms already exist: their cash
 * is the bank's deposits), sized on the town as it now stands; every earner's,
 * tenant's and street firm's industry is renumbered to its old industry's
 * largest successor (industries.ts OLD24_TO_68); and each class's demand
 * driver carries on from where it stood rather than restarting at one.
 * Called first thing in the month (sim.ts), before the street reads it.
 */
export declare function migrateEconomy(s: GameState): void;
/**
 * FIRMS SET THEIR OWN PAY AND PRICES (ONE_ECONOMY_PLAN §6c-D; FORMULA_LEDGER
 * #15). The town's wage index and the local part of its price level used to be
 * set from the top — pay closing toward national pay x local prices over
 * national x a wage curve x a size term, and local prices moving with local
 * pay. Now each firm decides, every month, from its own books and its own
 * labour market, and the town's numbers are what they sum to:
 *
 * PAY. Every firm grants what every employer in the country grants (the
 * nation's pay path: expectations, productivity, the nation's slack — market.ts
 * `natWageIdx`), and moves its own premium over it toward what it takes to
 * hire here:
 *   - the town's slack: the register's unemployment against the nation's, at
 *     the wage curve's elasticity, -0.10 (Blanchflower & Oswald 1994) [S];
 *   - its industry's openings: the heads its industry staffs to that the
 *     register has not filled: the bargained premium on the market's
 *     tightness (COST_PER_HIRE_M; the Nash wage, below);
 *   - its own ability to pay: rent sharing, RENT_SHARE of its margin over its
 *     industry's (Card, Cardoso, Heining & Kline 2018: an elasticity of pay to
 *     a firm's surplus of 0.05-0.15) [S~];
 * closing half the gap in WAGE_GAP_HALF_M, as before. Nominal pay is not cut:
 * a cut the firm could not make is owed and worked off by thinner raises
 * (Card & Hyslop; the engine's old `wageDebt`, now each firm's own). The
 * town's wage index is the heads-weighted average of what its firms post; each
 * industry's average carries its earners' pay in the register (households.ts).
 * Gone with the old formula: local prices in pay (a cheaper town no longer
 * pays less because its flats are cheap — it pays less only if its workers
 * are easier to hire) and the size term.
 *
 * PRICES. A firm's price against the nation's for its industry follows its
 * unit cost (`unitCoster`) — its pay against the nation's, at its industry's labour
 * share (BEA compensation per $ of output); the rent on its lease per head
 * against what the nation's rents would charge it, at the share of output
 * that rent is at the nation's rents; its inputs, bought at national prices,
 * cost what they cost the nation — and the demand it faces, its industry's orders against the heads
 * it has (PRICE_DEMAND [K]: a tenth of a log point per log point of excess
 * demand). Sticky: a firm reprices in a given month with odds 1/PRICE_DUR_M,
 * nine months on average (Nakamura & Steinsson 2008: median 8-11 months
 * between regular price changes) [S]; a new firm posts its first price at
 * once. What it posts is what it wins national orders on (`tickExports`).
 * The town's local prices are the
 * household-spending-weighted average of its industries'; market.ts reads
 * them into the CPI at the share of the household basket bought in town.
 */
declare const RENT_SHARE = 0.06, PRICE_DUR_M = 9, PRICE_DEMAND = 0.1;
/**
 * WHAT A HIRE COSTS, in months of the new hire's pay: recruiting and training,
 * 0.5-1 month in the surveys (Manning 2011, Handbook of Labor Economics 4B,
 * Table 2: Oi, Brown et al. 55-118% of monthly pay, Dube et al. 72%) [S]; the
 * middle is taken. With the filling rate (Q_FILL) it is the vacancy's monthly
 * cost over pay, c/w = COST_PER_HIRE_M x Q_FILL, the Nash wage's tightness
 * term (`postPayAndPrices`).
 */
declare const COST_PER_HIRE_M = 0.75;
/**
 * THE NATION'S OPENINGS RATE: JOLTS total nonfarm job openings over openings
 * plus employment, 2001-2019 mean 3.13% (FRED JTSJOR, monthly) [S]. The pay
 * an industry posts and what its staff can make are both read against the
 * nation's: output per head (opw) is national output over national filled
 * employment, so it already carries the nation's openings, and the nation's
 * pay is set at the nation's openings. With openings counted as JOLTS counts
 * them (households.ts Q_FILL), reading them against zero paid every industry a
 * permanent premium of half a point per point x 3.1% over the nation and cut every local
 * trade's capacity by its openings — custom the nation's firms never lose.
 */
export declare const NAT_OPEN_RATE = 0.0313;
export interface Posted {
    m: number;
    wage: number;
    payIdx: number[];
    /** each industry's job value against the nation's: the marginal surplus of a hire, J/J_nat (households.ts matchJobs) */
    jr?: number[];
    /** each industry's staffed share of the heads it staffs toward, last month: what it can deliver of a tender (`tenderOrders`) */
    fill?: number[];
    priceRel: number;
    localShare: number;
    openings: number;
    unemp: number;
    natW: number;
    wage12?: number;
}
/**
 * A FIRM'S QUALITY (`q`, log, against its kind's): one attribute, made of what
 * the firm has, not drawn. Its target is the firm's own productivity — its
 * fortune (tenant books' z; an off-map firm's draw) against its group's mean,
 * as luck is relative in the sales (`tickEconomy`) — plus the skill of its
 * staff, read off what it pays against its industry's average posted pay
 * (pay premia track worker skill: Abowd, Kramarz & Margolis 1999) [K: the
 * two log terms added one for one]. Quality is a stock kept up by spending:
 * a firm with a month's costs in cash invests and closes on its target at
 * the depreciation rate of firm-specific intangibles, 40% a year (Corrado,
 * Hulten & Sichel 2009, organisational capital) [S]; a firm short of cash
 * does not, and its quality wears away at that rate. A new firm opens at its
 * target. Quality is against its kind's, so each industry's is read about its
 * heads-weighted mean: a firm that stops investing falls behind its rivals,
 * and the town's share of the nation moves on its prices (the opening's
 * spread of quality is in `xa0`). Read by the national tender (`tenderOrders`) and the named links
 * (`tickLinks`).
 */
declare const Q_DEP: number;
/**
 * A FIRM'S UNIT COST AGAINST THE NATION'S FOR ITS INDUSTRY (`postPayAndPrices`):
 * its pay against the nation's at its industry's labour share; the rent on its
 * lease per head (an off-map firm's, the market's) against what the nation's
 * rents would charge the same head, over output per head at the nation's pay;
 * its inputs, bought at national prices, the nation's.
 */
/** Productivity's elasticity to own-industry employment in the town (localisation economies) [S~, see `unitCoster`]. */
declare const AGGLOM_ELAST = 0.04;
/**
 * WHAT THE NATION BOUGHT OF AN INDUSTRY this month against its past year:
 * the exports, the town's share of the nation's demand for it (the orders its
 * firms won and lost on their unit cost, `tickExports`), the industry's
 * national trend.
 * Caused by the nation's month.
 */
export declare function whyExports(s: GameState, i: number): number | undefined;
/**
 * THE TOWN'S MONTH: its firms' heads and its households' spending against the
 * past year, and the jobless rate. Caused by the export industries whose sales
 * out of town moved most (largest first) — the base the rest of the town lives
 * on — and the nation.
 */
export declare function whyTown(s: GameState): number | undefined;
/**
 * AN INDUSTRY'S MONTH: its employment against the past year, and who bought
 * less or more of it — the nation (exports), other firms (orders through the
 * input-output table), households. Its first cause is the channel that moved
 * most: the nation's month (what it bought), else the town's month
 * (`whyTown`: its payrolls and its spending, caused by the export
 * industries that moved them).
 */
export declare function whyIndustry(s: GameState, i: number): number | undefined;
/** A named firm's industry: the one it was formed in, else the one the books put it in. Pure. */
export declare function industryOfFirm(s: GameState, t: {
    fid?: number;
    ind?: number;
}): number | undefined;
/** A street firm that went dark: its books, which cite its industry's month (why.ts `whyTenantBooks`). */
export declare function whyFirmDark(s: GameState, t: Tenant, fin: {
    rev0: number;
    revRef?: number;
    cover: number;
    liqM: number;
}, bbl: string): number;
/** One firm's books, laid out: revenue by buyer, inputs by IO row (local and imported), costs, cash, debt, equity. Pure. */
export declare function firmBooks(s: GameState, id: number): {
    id: number;
    industry: "retail" | "insurance" | "apparel" | "food" | "construction" | "farms" | "forestry" | "oilgas" | "mining" | "miningsup" | "utilities" | "wood" | "minerals" | "primetals" | "fabmetal" | "machinery" | "electronics" | "electrical" | "vehicles" | "aerospace" | "furniture" | "miscmfg" | "textiles" | "paper" | "printing" | "petroleum" | "chemicals" | "plastics" | "wholesale" | "autodealers" | "grocers" | "genmerch" | "air" | "rail" | "water" | "trucking" | "transit" | "pipelines" | "transportsup" | "warehousing" | "publishing" | "film" | "telecom" | "data" | "banks" | "securities" | "realestate" | "rental" | "legal" | "compdesign" | "professional" | "hq" | "admin" | "waste" | "education" | "ambulatory" | "hospitals" | "nursing" | "social" | "arts" | "recreation" | "hotels" | "restaurants" | "otherservices" | "fedDefense" | "fedCivil" | "slGov" | "slEnt";
    label: string;
    heads: number;
    revenue: number;
    revenueBy: Record<BuyerType, number>;
    inputsBy: {
        [k: string]: {
            local: number;
            imported: number;
        };
    };
    wages: number;
    inputs: number;
    rent: number;
    prodTax: number;
    interest: number;
    incomeTax: number;
    ebitda: number;
    margin: number;
    payout: number;
    cash: number;
    debt: number;
    equity: number;
} | null;
/**
 * THE TOWN'S MULTIPLIERS, from its leakages. A dollar more of exports, in
 * this month's export mix, through the local input-output table (type I),
 * and with households closed (type II): each dollar of output pays its
 * industry's compensation share, of which PAY_SPLIT.cash reaches a household,
 * less its tax rate; households spend their marginal dollar at the register's
 * own propensity (spending over net income) on this month's basket, bought
 * locally at the local purchase coefficients. Output and jobs per export job.
 */
export declare function economyMultipliers(s: GameState): {
    outputI: number;
    outputII: number;
    jobsII: number;
    exportShare: number;
} | null;
/** Each industry's read-out: engine heads, the heads its output implies, EBITDA margin against the BEA's. Pure. */
export declare function economyByIndustry(s: GameState): {
    id: "retail" | "insurance" | "apparel" | "food" | "construction" | "farms" | "forestry" | "oilgas" | "mining" | "miningsup" | "utilities" | "wood" | "minerals" | "primetals" | "fabmetal" | "machinery" | "electronics" | "electrical" | "vehicles" | "aerospace" | "furniture" | "miscmfg" | "textiles" | "paper" | "printing" | "petroleum" | "chemicals" | "plastics" | "wholesale" | "autodealers" | "grocers" | "genmerch" | "air" | "rail" | "water" | "trucking" | "transit" | "pipelines" | "transportsup" | "warehousing" | "publishing" | "film" | "telecom" | "data" | "banks" | "securities" | "realestate" | "rental" | "legal" | "compdesign" | "professional" | "hq" | "admin" | "waste" | "education" | "ambulatory" | "hospitals" | "nursing" | "social" | "arts" | "recreation" | "hotels" | "restaurants" | "otherservices" | "fedDefense" | "fedCivil" | "slGov" | "slEnt";
    label: string;
    heads: number;
    namedHeads: number;
    impliedHeads: number;
    namedFirms: number;
    firms: number;
    output: number;
    exports: number;
    exportShare: number;
    margin: number;
    marginBEA: number;
    rpc: number;
    /** the engine's way of sizing it, and the register's earners in it */
    engHeads: number;
    regEarners: number;
    /** its oil and refined-fuel bill per dollar of output at today's real oil price (BEA 2023 coefficient x the real price against the opening) — read, not yet paid */
    oilBill: number;
}[] | null;
export { PAYOUT_M, DEBT_ADJ_M, TENDER_M, LINK_SHARE, CUSTOMER_CAP, RENT_SHARE, PRICE_DUR_M, PRICE_DEMAND, COST_PER_HIRE_M, Q_DEP, AGGLOM_ELAST, CASH_KEEP_M as ECON_CASH_KEEP_M, ENTRY_YR, ENTRY_PER_LS, EXIT_YR, TERM_LO as LINK_TERM_LO, TERM_SPAN as LINK_TERM_SPAN, LINKS_PER_FIRM, SWITCH_P, SWITCH_DISTRESS, NO_SEC, Z_RHO as OFF_Z_RHO, Z_SIG as OFF_Z_SIG };
