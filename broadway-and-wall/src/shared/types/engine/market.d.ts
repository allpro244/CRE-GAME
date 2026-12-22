import { LEASE_TERM_M, SECTORS, INDUSTRY_LABEL, CITY_STOCK, SECTOR_LABEL } from "@/shared/market";
export { LEASE_TERM_M, SECTORS, INDUSTRY_LABEL, CITY_STOCK, SECTOR_LABEL };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Econ, GameState, MarketPhase, NewsItem, Sector } from "./types";
import { shortIndexFor } from "./regime";
/** Construction materials' real price per log point of real oil (see the cost index) [D]. */
export declare const MATERIALS_OIL = 0.15;
export declare function mulberry32Step(a: number): {
    state: number;
    value: number;
};
/**
 * Named channels for the economic RNG. Cosmetics already use `newsChance`
 * (a separate hash stream). These isolate the load-bearing subsystems from
 * each other so editing how often leasing draws does not reshuffle rival
 * acquisitions and look like a catastrophic rent crash in the baseline.
 *
 * `econ` is the default and mirrors `s.rng` for save/harness compatibility.
 */
export type RngChannel = "econ" | "leasing" | "rivals" | "sales" | "dev" | "lenders" | "owners" | "indust" | "exit" | "land" | "nation" | "shock" | "capital" | "homes" | "growth" | "citygov" | "roster" | "starts" | "calls" | "reach" | "holders";
/**
 * THE RENT GROWTH A BUYER UNDERWRITES, in percentage points a year.
 *
 * The contractual bump (a 2% annual step is the standard commercial lease
 * escalator, and it is why US rents did not fall through 2010-15 at 1.5%
 * inflation) or expected inflation when that runs higher. It is one number
 * with two readers: the cap-rate target capitalises against the index less
 * the expected inflation above the bump (see the cap block in tickEcon), and
 * a sponsor's pitch adds the same growth to the going-in yield to get the
 * total return it raises on (rivals.ts, firmEntryPitch). Two answers to what
 * a buyer expects the rent to do would be fake #3.
 */
export declare const CONTRACT_BUMP_PCT = 2;
/** Expected inflation above the bump, in points — zero at or under target. */
export declare function inflationOverBumpPct(e: {
    nat?: {
        inflExp?: number;
    };
}): number;
export declare function underwrittenGrowthPct(e: {
    nat?: {
        inflExp?: number;
    };
}): number;
/**
 * THE STREAMS A NEW GAME SEEDS. The last four split the firms' draws by what
 * they decide (competitor rebuild, step 6 PR 6.03), so a change to how a firm
 * behaves no longer re-rolls who exists or which private holders sell:
 *
 *  - "roster": who is founded — which name enters, the name a spinout or the
 *    town coins, the style a coined firm takes (rivals.ts maybeNewFirm,
 *    coinFirm, firmNameFromFounder). The opening town's own picks stay on
 *    "rivals".
 *  - "starts": a firm's own groundbreak (rivals.ts startOwnJob, which since step 6.16
 *    decides starts without a draw), and the
 *    builder trade's draws in dev.ts (step 7 PR 7.01): which builder a job
 *    goes to (pickBuilderFirm, pickBuilder), the teardown survey
 *    (tickTeardowns), a look's lots and outlook (developerLook,
 *    drawDeveloper), the groundbreak's duration roll (breakCityGround) and
 *    the opening's backdated looks (seedOpeningPipeline). "dev" keeps only
 *    the player's own construction draws (tickDevelopments: cost drift,
 *    overruns, delays), so the town's building no longer re-rolls the
 *    player's job and the player's job no longer re-rolls the town's.
 *  - "calls": a private owner's answer to a firm's off-market call, and the
 *    years an insulted owner will not take that firm's call again
 *    (offmarket.ts). It was "owners", which also decides which holders list
 *    (sim.ts tickHolders), so every change in how many calls firms made
 *    re-rolled which holders sold.
 *  - "reach": which door a firm's desk knocks on (offmarket.ts).
 *  - "holders" (step 8, 8.01): the private register holders' exit dice and
 *    listing terms, moved here so step 8's holder rules re-rolled that
 *    stream alone. Since 8.12 nothing draws on it (the dice are gone); it
 *    stays in the list so a save's streams keep one shape.
 */
export declare const RNG_CHANNELS: RngChannel[];
/**
 * A channel's opening state: the campaign seed hashed with the channel's name
 * (FNV-1a). initStreams seeds every channel this way, and a save written
 * before a channel existed is given it the same way on load (save.ts) and at
 * its first draw (`rng`) — never from another stream's state, which would make
 * the new channel replay that stream's numbers.
 */
export declare function channelSeed(seed: number, ch: string): number;
/**
 * Seed every channel `initStreams` seeds that a save's streams lack, from the
 * campaign seed. A save with no streams keeps its single `s.rng` walk.
 */
export declare function ensureStreams(s: {
    seed?: number;
    streams?: Partial<Record<string, number>>;
}): void;
/** Seed independent streams from the campaign seed. Called from newGame. */
export declare function initStreams(seed: number): Record<RngChannel, number>;
/**
 * Draw from a named stream. Old saves without `streams` keep the single
 * `s.rng` walk — one quantity, no silent re-roll of a mid-campaign save.
 * New games initialize streams in `newGame`; pass a channel when the draw
 * belongs to a subsystem that should not reshuffle the others.
 */
export declare function rng(s: GameState, channel?: RngChannel): number;
export declare const rrange: (s: GameState, a: number, b: number, channel?: RngChannel) => number;
/**
 * A DRAW THAT DECIDES ONLY WHAT GETS PRINTED — ON ITS OWN STREAM.
 *
 * News sites were calling `rng(s)` to decide whether to file a line. That is
 * the SAME stream that decides which building sells, whose loan is called and
 * where the crane goes, so a cosmetic decision consumed an economic draw and
 * every later month in the run shifted. Measured: deleting ONE `rng(s) < 0.30`
 * on a teardown notice moved 16 of the 31 numbers in BASELINE.json, none of it
 * because the economy had changed. That makes every news change unverifiable —
 * the baseline can no longer tell "you altered the city" from "you moved the
 * dice" — and it silently couples the newspaper to the market.
 *
 * This is the same fix, and the same reason, as the decoration stream in
 * citygen: removing pier furniture there shifted a landmark's height and an
 * assessed value, because scenery was drawing from the stream the tax roll
 * reads.
 *
 * Stateless and deterministic: hashed off the seed, the month and a caller's
 * key, touching `s.rng` not at all. The key must carry whatever makes the
 * decision distinct — a bbl, a firm id — or two questions in the same month
 * get the same answer.
 */
export declare function newsChance(s: GameState, key: string, p: number): boolean;
declare module "./types" {
    interface Econ {
        /** SF under lease and on the sublet market, by class. Counted inside
         *  `occupied`, counted again in availability — that double life is the
         *  whole point of it. */
        sublet?: Record<BuiltClass, number>;
    }
}
/** How fast unwanted space reaches the market, and leaves it again, in months.
 *  San Francisco's sublease inventory did the bulk of its 2020 move in four
 *  quarters and drained on a similar clock after 2023; nine months puts ~74%
 *  of the move inside a year, which is that. */
export declare const SUBLET_TAU = 9;
/** Of the space a tenant no longer wants, the share it can actually MARKET.
 *  This is a physical question about demising, not a preference. An office
 *  floor is separable and the sublet market is the deepest there is. A
 *  warehouse sublets whole or by bay — Amazon marketed something like 10M sf
 *  of it in 2022 — but a small one cannot be cut up. A shop is format- and
 *  location-specific and needs a landlord's consent, so assignments happen and
 *  they happen slowly. There is NO sublet market in flats worth modelling: the
 *  fast quantity response in housing is households doubling up, and that is a
 *  DEMAND response, which is where it now sits — see AFFORD_ROLL, where
 *  housing finally reprices at its own one-year lease term instead of an
 *  office's eight. */
export declare const DEMISABLE: Record<BuiltClass, number>;
/** A GUARD, NOT A MECHANISM: the most sublet inventory any market has been
 *  observed to carry, as a share of leased space. San Francisco's 2023 peak was
 *  about a tenth of inventory and it is the deepest office sublet market on
 *  record; industrial and retail have never come near it. How often this binds
 *  is measured and reported — if it ever becomes load-bearing it is hiding a
 *  fault rather than guarding against one. */
export declare const SUBLET_MAX: Record<BuiltClass, number>;
/** HOW FAST A TENANT'S FOOTPRINT CAN REPRICE — one over the lease term in
 *  months, because that is the rate at which leases actually come up. The old
 *  0.010 was right, and it is kept: an eight-year office term rolls about 1% a
 *  month. What was wrong is that it was applied to all four classes, which is a
 *  number measured in one place asserted everywhere. Retail and industrial run
 *  five to ten year terms. AN APARTMENT LEASE IS TWELVE MONTHS — a housing
 *  market reprices its entire footprint eight times faster than an office
 *  market, and this model had it eight times too slow. */
/** MONTHS FOR NEW DEMAND TO BECOME A SEARCH. A firm decides it needs more
 *  floor on a planning cycle — budget, headcount plan, broker — about three
 *  quarters for an office, two for a shop or a shed operator. A household
 *  that arrives in town is looking the same month and has signed inside two.
 *  Shape parameters, from the length of the process; stated, not fitted. */
export declare const DEMAND_FORM_M: Record<BuiltClass, number>;
/** MONTHS TO MOVE IN once searching: office tour-to-occupancy including
 *  fit-out ~6 months, a shop ~4, a shed ~3, a flat ~6 weeks.
 *  [K: a judgement from the length of the process, no source found.] */
export declare const MOVE_IN_M: Record<BuiltClass, number>;
/** MONTHS TO MOVE OUT once space is surplus. Commercial tenants leave at
 *  lease expiry (subletting meanwhile) or by failing; the 2009 record puts a
 *  year's office give-back near 0.35 of the payroll drop, a ~24-month time
 *  constant. Shops and sheds run shorter terms; a renter gives notice. */
export declare const MOVE_OUT_M: Record<BuiltClass, number>;
/** The share of a class's leases that roll in a month: what the in-place rent moves at. [D: 1 / LEASE_TERM_M] */
export declare const LEASE_ROLL: Record<BuiltClass, number>;
/** HOW MUCH SPACE A SECTOR'S CYCLE ACTUALLY MOVES. Demand for space is
 *  headcount times feet per head, so this multiplier is sized to the
 *  EMPLOYMENT swing it stands for. Measured, `sectorMom` runs about -0.0117 to
 *  +0.0131, so at the old 11 the sector clock ALONE swung demand for space 27%
 *  peak to trough — against office's long-run 11.5 points, a swing that big
 *  is not an input to the cycle, it is the cycle. Real sector employment
 *  cycles are far smaller: US financial-activities employment fell about 8%
 *  peak to trough over 2008-10, information about 10% over 2001-03, and most
 *  sectors less. At 4 the demand swing is about 10%, which is that. */
/** The share of income renters spend on rent (ACS): the level the household register's opening incomes are solved to. */
export declare const HH_RENT_SHARE0 = 0.3;
/** Online selling (see ONLINE in the secular block). */
/** A lender's memory of an ordinary year: a decade [K: the SLOOS asks relative to recent experience; ten years is a judgement of how long a loan officer remembers]. */
export declare const CREDIT_MEMORY_M = 120;
export declare const ONLINE_0 = 0.02;
/**
 * HOW MUCH OF A SHOP'S SALES CAN GO ONLINE AT ALL (2026-11-26; it was 0.4,
 * set by a playthrough). Where online buying has run longest it has stopped
 * rising: the UK's online share of all retail sales held at 27-29% from 2022
 * to 2026 after a lockdown peak of 37.8% (ONS J4MC) and China's share of
 * physical goods at 26-28% 2022-25 (NBS) [S]. So the share runs toward 0.28.
 * Food sells online at about 0.4 of the rate other goods do: UK food stores
 * ~9-10.5% against non-food ~25% (ONS KQ77/KQ78, 2023-26) [S]. The two
 * reaches follow from those and the households' own basket (groceries' share
 * of shop spending, industries.ts ONLINE_GROCERY_W): ~34% for goods, ~14% for
 * groceries.
 */
export declare const ONLINE_REACH = 0.28;
export declare const ONLINE_REACH_BY: {
    goods: number;
    groceries: number;
};
/** Logit points per log point of technology: 11% of shop sales online at year 20 of central technology growth (techLn 0.1975), as the US in 2019 (Census quarterly e-commerce) [D: solved against that anchor and ONLINE_REACH]. */
export declare const ONLINE_TECH = 10.785;
/**
 * HOW HARD A SHOP'S RENT PUSHES BUYING ONLINE, logit points per log point of a
 * shop's real rent over a shed's (2026-11-26; it was 1.5 [K]). Rent is a small
 * part of what a shop charges: lease and rental payments are 1.42% of US
 * retail sales (Census ARTS 2022, Detailed Operating Expenses / sales) [S],
 * so a log point of shop rent moves its prices about 0.014 log points. Buying
 * online answers the store's price with an elasticity of about 1.5 (Amazon
 * purchases -1.2 to -1.4 to sales tax, Baugh, Ben-David & Park, NBER w20052;
 * eBay about -2, Einav, Knoepfle, Levin & Sundaresan 2014 AER) [S]. In the
 * logit below that is 1.5 / (1 - s) per log point of price — s the online
 * share, under a fifth for most of a century, so about 1.6 [D] — times 0.0142.
 * At 1.5 a shop's rent drove the online shift some 65 times harder than the
 * evidence: the high street's rent could empty it on its own.
 */
export declare const ONLINE_COST: number;
export declare const ONLINE_SHED = 0.8;
export declare const MANUF_FX = 0.1;
/** Flats per adult: the national headship trend, a year. Households over the
 *  civilian noninstitutional population 16+ went from 0.4815 in 1980 to 0.4961
 *  in 2019, +0.076%/yr (Census CPS/HVS households, FRED TTLHH; BLS CPS
 *  population, FRED CNP16OV, annual average) [S]; 2000-2019 gives 0.038%/yr,
 *  1980-2000 0.113%/yr. It read 0.0015, twice the longest window (2026-11-11). */
export declare const HEADSHIP_TREND = 0.0008;
/** Headship's response to local job growth over the nation's.
 *  [K: judgement, no source found.] */
export declare const HEADSHIP_JOBS = 0.5;
export declare const NAT_JOB_TREND = 0.003;
/**
 * [K: relative cyclicality by trade is a judgement.]
 * [S≠ BLS CES via FRED, 1990-2019: SD of the 12-month log change in payroll
 * employment, scaled so the ten trades average the same 1.115 as here —
 * tech 2.71 (CES6054150001 computer systems design), media 1.51 (USINFO),
 * finance 1.04 (CES5552200001+CES5552300001), apparel 0.83 (USTRADE),
 * design 1.45 (CES6054130001), logistics 1.19 (CES4300000001), food 0.68
 * (CES7072000001), law 0.63 (CES6054110001), medical 0.36 (CES6562000001),
 * insurance 0.75 (CES5552400001). The order mostly agrees; finance, apparel
 * and insurance are off by a third or more. Employment volatility, not sales
 * volatility, and the trade-to-series mapping is a choice. To reconcile.]
 */
export declare const INDUSTRY_VOL: Record<Sector, number>;
/**
 * How much trouble an industry is in, 0 (fine) to 1 (falling apart). Read by
 * tenant default, by renewal, and by what a lender will lend against a rent
 * roll that depends on it.
 */
export declare function industryStress(e: Econ, k: Sector): number;
/** …and how hard it is hiring, which is who walks through the door. */
export declare function industryPull(e: Econ, k: Sector): number;
export declare const PHASE_CFG: Record<MarketPhase, {
    rateGap: number;
    rentDrift: number;
    devDrift: number;
    nextM: [number, number];
    next: MarketPhase;
}>;
/** The short index, for a save that predates it. */
export { shortIndexFor };
export declare function shortIndexOf(e: {
    shortIndex?: number;
    indexRate: number;
    creditIdx?: number;
    nat?: {
        policy?: number;
    };
}): number;
/**
 * DOES A GROUNDBREAK PENCIL TODAY, AND HOW COMFORTABLY? 0 = nothing gets
 * built, 1 = an ordinary market, above 1 = everything pencils.
 *
 * This exists because the cost of capital reached exactly ONE of the three
 * parties that put up buildings in this city. The anonymous quota read the
 * hurdle; the thirty-five named firms and the city's own infill did not, and
 * both of them kept breaking ground at the same rate when the price of money
 * doubled. The audit measured the consequence and could not have been clearer
 * about it: spike the policy rate three hundred basis points and hold it, and
 * office STOCK came back a dead wire — starts fell, and the buildings went up
 * anyway, because most of the cranes in town belonged to somebody who had
 * never heard of the rate. Same for a thirty per cent rise in hard costs.
 *
 * One pro forma, read by everyone who can dig a hole. That is the whole fix.
 */
/**
 * HOW FAR A DEVELOPER EXTRAPOLATES THE LAST GOOD YEAR, as a fraction added to
 * the rent they underwrite. Exported because a harness that re-derives it is a
 * second model of it, and this repo has spent a day removing those.
 *
 * `rentExp` is an adaptive lagging belief (a 21-month EMA of the rent index);
 * the gap between it and today's rent is the momentum being extrapolated. Every
 * real overbuild is built out of that gap: three good years become a pro forma,
 * the pro forma becomes a crane, and the crane opens into the glut those pro
 * formas created.
 *
 * NOTE that this deliberately DISAGREES with the land residual, which
 * underwrites `rentExp` itself rather than extrapolating past it. That is not
 * an inconsistency, it is two institutions: a developer chases the trend, and
 * an appraiser prices off closed comparables. Appraisal-based indices are
 * famously smoother than transaction-based ones for exactly this reason. The
 * two were previously written as reciprocal expressions of the same two
 * variables with no comment saying why they pointed opposite ways, which is how
 * a deliberate divergence gets mistaken for a bug.
 */
export declare function developerOptimism(e: Econ, k: BuiltClass): number;
import { devPencils } from "./value";
export { devPencils };
export declare const CAP_BASE: {
    readonly office: 8.5;
    readonly retail: 7;
    readonly multifamily: 5.6;
    readonly industrial: 7;
};
/**
 * THE CAPITULATION CLOCK (no-normal-vacancy step 8, 2026-11-08): months the
 * package the class's leases sign at — the share of face given away in free
 * rent and allowances, 1 − effective / asking, off the comps — has sat at the
 * deepest it has reached this episode. A landlord who has handed out the most
 * it has handed out and is still handing it out has capitulated; when the
 * package eases off that by `PKG_EASE` the episode is over and the clock
 * starts again from where the package stands. A market giving nothing away
 * has no clock.
 *
 * This replaced `vacOverM`/`vacWorst`: months vacancy had sat over a
 * "natural" vacancy and the worst gap over it — a yardstick no market
 * publishes. Read by the demolition valves (dev.ts).
 */
export declare function tickCapitulation(e: Econ, k: BuiltClass): void;
/**
 * How far the package must ease off its deepest before the episode counts as
 * over: three months' free rent on a ten-year lease (3/120 of the effective
 * rent), about the smallest move in a package the brokers' quarterly reports
 * call a turn (CBRE / JLL concession surveys quote free rent in months on a
 * ten-year deal). [K: a stated shape parameter, not tuned.]
 */
export declare const PKG_EASE = 0.025;
/**
 * THE MARKET'S INVENTORY IS THE CITY'S INVENTORY.
 *
 * Walk the parcels and add up what is actually standing, class by class. Every
 * city ships its own building stock, so this also stops all six of them
 * sharing one set of hard-coded totals — Sable Harbor has a working port and
 * Kestrel Point does not, and their industrial markets should not be identical.
 *
 * A FLOOR, and an honest reason for it. The parcels are the buildings you can
 * BUY — one island — but the market for the space is regional: industrial
 * tenants in a harbour town take sheds on the mainland too. New Alden maps
 * only 0.58M sf of industrial, which is about ten warehouses, and without a
 * floor a single delivery moved citywide industrial vacancy seventeen points
 * and pinned it on the frictional clamp. The floor is what stops a class that
 * is thin ON THIS MAP from behaving like a market with ten buildings in it.
 */
export declare function stockFromParcels(parcels: ParcelTable): Record<BuiltClass, number>;
/**
 * WHAT A SQUARE FOOT RENTS FOR IN THE NATION, $/sf/yr, each class on the basis
 * its leases are written on (value.ts LEASE_BASIS): office full-service gross,
 * shops and sheds triple-net, flats gross. The location multiplier
 * (`locationRentMult` in value.ts) takes a building from its class's ordinary
 * address to its own; density (`densityPriceScales`) and the price level
 * (`openingPriceLevel`) scale the table to a town.
 *
 * It is the NATIONAL reference, and is read as one: the firm books price a
 * head's space at it (economy.ts), households compare the town's flats with
 * it (peers.ts), business rent against the nation's (market.ts), the opening
 * cost of living. The town's own opening rents are not this table — they are
 * solved from what it costs to build (initEcon, the q solve) — so the table
 * fixes no ranking between the classes.
 *
 * [S] US averages (owner-supplied reference, 2026-11-21):
 *   office       $28.67 full service (national average asking)
 *   retail       $24.12 NNN (national average asking)
 *   industrial   $8.81 NNN (national average asking)
 *   multifamily  $18.55 gross: Apartments.com national average $1,076/month
 *                for 696 sf (x12 / 696); RentHop listings agree ($20/sf a
 *                one-bed, $17/sf a two-bed).
 * Ratios to office: retail 0.84, flats 0.65, sheds 0.31.
 *
 * It was 35.50 / 26.00 / 30.22 / 8.50, a Providence-style secondary market
 * for office and flats ($30.22 = $2.52/sf/month) set beside national figures
 * for shops and sheds: office 24% and flats 63% over the national averages.
 */
export declare const RENT_BASE: {
    readonly office: 28.67;
    readonly retail: 24.12;
    readonly multifamily: 18.55;
    readonly industrial: 8.81;
};
/**
 * HOW FAR A NET-EFFECTIVE DEAL SITS UNDER THE FACE RENT, per unit of the
 * concession dial. The effective index is asking x (1 - CONC_DEPTH x concIdx).
 *
 * This was 0.14, and 0.14 was not measured against anything — the leasing desk
 * writes its own free-rent and fit-out package on every letter (leasing.ts:
 * `freeM`, `tiPsf`, both driven by the SAME dial), and that package, not a
 * constant, is what a deal actually nets. Measured over four seeds x 15 years,
 * tight markets and a 35%-of-stock glut, 779 deal-months and ~1,400 signed
 * letters, the realised straight-line net effective of signed leases runs, as
 * a discount to the face quote:
 *
 *   median depth by dial   0.06 at conc<0.15   0.18 at 0.35-0.60
 *                          0.24 at 0.60-0.85   0.29 at conc>0.85
 *   deal-weighted fit      depth = 0.075 + 0.212 x conc
 *   through the origin     depth = 0.302 x conc
 *
 * 0.30 is the through-origin fit: it lands the saturated glut on the nose
 * (0.287 against a measured 0.288) and errs by 3pp of rent in a squeeze, where
 * the measured depth is 0.06 and the index says 0.03. That is the right place
 * to spend the error. An intercept would fit the squeeze better and would also
 * mark every asset in the city down 6% in a boom for something that is deal
 * dispersion — growth tenants bidding over the quote, stale space signing
 * under it — rather than a concession the market is granting.
 *
 * A 30% net-effective gap at a saturated dial is not extreme: US office gluts
 * take free rent from ~6 months to 15-20 on a ten-year lease and TI from ~$60
 * to $100-150/sf, which is where the trade quotes 30-40% off face. See the
 * sources in test/glut.mjs.
 *
 * Anything that moves the package in leasing.ts moves this number. `pnpm
 * rent-chart` measures it and fails when the two drift apart.
 * [K: test/glut.mjs names no source for the glut figures above; a judgement.]
 */
export declare const CONC_DEPTH = 0.3;
/**
 * WHERE A TOWN'S MARKETS OPEN: availability by class as US markets have run it
 * over the long run (CBRE / CoStar national series: office ~11.5%, shops
 * ~8.5%, flats ~4.5%, sheds ~7%) [S]. An INITIAL CONDITION — the opening's
 * occupied stock and the pre-game history's starting point. Nothing reads it
 * after the opening as a cause, and nothing compares a market with it: since ONE
 * ECONOMY step 4 office, shop and shed rents are the leases landlords and
 * firms sign (tenantMarket.ts), and since FORMULA_LEDGER #4/#5 the flats' are
 * what each block's landlord asks from its own lettings (streetRolls.ts
 * `tickStreetFlats`). This was NATURAL_VAC, the rate every rent in the town
 * was pulled toward, and the flats' MF_NATURAL_VAC.
 */
export declare const OPENING_VAC: {
    readonly office: 0.115;
    readonly retail: 0.085;
    readonly multifamily: 0.045;
    readonly industrial: 0.07;
};
/** The opening state for a class whose measured vacancy is not yet on the record (an initial condition, never a yardstick). */
export declare function openingVac(k: BuiltClass): number;
/** Filled payrolls, trailing twelve months, as a growth rate. */
/**
 * TODAY'S DOLLARS against the opening's (2026-10-13): the seed's opening price
 * level times the town's CPI since. Fixed-dollar floors written in opening
 * money ($500K reserves, $2M lines) bound in every month of play and meant
 * a sixtieth as much by year 100; scaled by this they stay the same real
 * amount.
 */
export declare function dollarLevel(e: Econ): number;
export declare function payrollGrowth12(e: Econ): number;
/** Local unemployment over the town's own natural rate (the matching steady state). */
export declare function labourSlack(e: Econ): number;
/** How far national unemployment has risen over the last year — the national credit signal. */
export declare function natUnempRise12(e: Econ): number;
/** 0..1: payrolls growing at 1.2%/yr or more reads as a full boom. */
export declare function cycleHot(e: Econ): number;
/**
 * 0..1: how much of a downturn this is — payrolls shrinking (1.5%/yr is a full
 * recession) or labour slack lingering (3 points over natural is a recession
 * trough), whichever is worse. A recovery with slack still reads partly down.
 */
export declare function cycleDown(e: Econ): number;
/**
 * VACANCY AT DELIVERY — what a building started today leases into: today's
 * vacancy, plus everything already in the ground, plus `extraSf` (the
 * developer's own building), less what the market absorbs meanwhile (the
 * tenant base's trend growth over a typical 18-month build). A developer's market study counts the competing pipeline and the
 * project itself; so does every reader of this — the class pencil, the site
 * pro forma and the land residual (2026-10-12).
 */
export declare function forwardVacancy(e: Econ, k: BuiltClass, extraSf?: number, monthsAhead?: number, 
/**
 * A developer's own market study (beliefs.ts): the vacancy it believes the
 * class runs at and the demand growth it has seen, a share a month, in place
 * of the true figures it could not know. The stock and the pipeline are
 * public (the assessor's roll, the permits) and stay the town's.
 */
view?: {
    vac: number;
    dg: number;
}, 
/** The asker's own lot: its own filed scheme is `extraSf`, not somebody else's plan. */
ownBbl?: string): number;
/**
 * WHAT THE COMPS DID OVER THE LAST YEAR: the log change in the effective rent
 * the town's leases signed at, twelve months on twelve (the history's
 * `effRent`). What a market study reads when it asks where rent is heading —
 * a trend, not a rule. This replaced `rentDriftAt`, the city's rent equation
 * read at a forecast vacancy, which no rent follows any more (ONE ECONOMY
 * step 4: rents are the leases).
 */
export declare function rentTrend12(e: Econ, k: BuiltClass): number;
/**
 * MONTHS A SUITE SITS BETWEEN TENANTS IN AN ORDINARY MARKET. Same clock the
 * player's make-ready uses in leasing.ts — a shop relets faster than a floor,
 * a shed faster than either. The city stock sits on this clock too, or
 * frictional vacancy is a clamp in one place and a residence time in the
 * other.
 *
 * FLATS WERE ON THE SHOPS' CLOCK (2026-10-10): three and a half months dark
 * between households. An apartment turns in about a month — RealPage's "days
 * vacant" runs ~25-40 through the cycle — with a make-ready of one to two
 * weeks. The three and a half months had been standing in for the turnover
 * this model did not have (see TURNOVER_YR): 12.5% of flats turning a year
 * at 3.5 months and 47% at one month both print ~3.7-3.9% frictional, which
 * is why the error never showed in the vacancy.
 */
export declare function reletMonths(k: BuiltClass): number;
/**
 * THE PART OF A TURN NO QUEUE OF TENANTS CAN SHORTEN — make-ready: paint and
 * clean a flat (one to two weeks), demise and fit out an office floor for
 * the next tenant even when the lease is signed before the last one leaves
 * (~10 weeks for a second-generation suite), re-rack and repair a shed, refit
 * a shop. Months. The rest of `reletMonths` is search, and search is what a
 * tight market shortens.
 * Flats: "many companies in the industry use seven (7) working days as an
 * average guideline to turn an apartment home", with five and three expected
 * (National Apartment Association, "Apartment Turnover", 2025) [S~]: seven
 * working days is ~10 calendar days, 0.33 months; it read 0.4 (2026-11-11).
 * Office, shop and shed: [K: judgement, no source found.]
 */
export declare const MAKE_READY_M: Record<BuiltClass, number>;
/**
 * HOW LONG SPACE HANDED BACK IS OFF THE MARKET, whoever owns it (2026-12-11):
 * the make-ready alone, in whole months (at least one). The rest of a turn is
 * search, and search is the tour book's (streetRolls.ts `shop`): the months a
 * suite waits for a firm to choose it. The street's turn was
 * reletMonths x 0.5; the player's was reletMonths x reletLag (make-ready plus
 * the market's search) x a draw of 0.7-1.4, or 6 months x 0.8-1.5 on a
 * failure — 3 to 12 months for an office suite against the street's 3, and
 * the search counted twice. One rule now, no draw [D: MAKE_READY_M].
 */
export declare function makeReadyMonths(k: BuiltClass): number;
/** Ordinary commercial term. Sector exit rolls on it. [D: LEASE_TERM_M.office / 12] */
export declare const LEASE_TERM_YR = 8;
/**
 * THE SHARE OF OCCUPIED SPACE WHOSE TENANT LEAVES IN A YEAR — the flow that
 * makes frictional vacancy. Commercial space rolls when its lease expires
 * (one eighth a year on an eight-year term) and only the tenants who do not
 * renew leave it dark: office renewal runs about 55% of expiring space (CBRE
 * and JLL lease-expiry studies), shops about 65%, and logistics retention
 * about 75% (Prologis has reported 70-80% for two decades). Flats are let for
 * a year and about 47% of households move out of their unit each year (NMHC /
 * RealPage resident turnover, 2015-2023 range 44-52%).
 *
 * This was every expiry treated as a move-out, at one eighth a year for every
 * class — flats included — which overstated commercial frictional vacancy by
 * the renewal rate and understated flats' turnover four-fold.
 */
export declare const TURNOVER_YR: Record<BuiltClass, number>;
/**
 * ...AND, ONCE THE TOWN HAS A RECORD, WHAT ITS OWN TENANTS DID (2026-10-16):
 * the share of let space the street's firms and households actually handed
 * back over the last two years (streetRolls `turnMeas`) — failures, moves
 * and non-renewals as they happened — rather than the national renewal
 * studies above, which are where a town starts.
 */
export declare function turnoverYr(e: Econ | undefined, k: BuiltClass): number;
/**
 * Space that is standing but not yet a suite: new deliveries in lease-up.
 * One function so the pool cap, the occupancy cap and a demolition all
 * read the same remaining capacity.
 */
export declare function darkSfOf(e: Econ, k: BuiltClass): number;
export declare function housableStock(e: Econ, k: BuiltClass): number;
/**
 * Vacant sf from ordinary turnover × the time a turned suite is dark. Not a
 * floor under vacancy: the flow of tenants leaving times how long their space
 * waits, which is how frictional vacancy is defined. Scales with the occupied
 * book, because only occupied space can roll.
 */
export declare function betweenTenantsSf(occupied: number, k: BuiltClass, e?: Econ): number;
/**
 * HOW LONG A TURNED SUITE WAITS DEPENDS ON WHO IS LOOKING FOR IT (2026-10-10),
 * as a multiple of an ordinary turn.
 *
 * A suite is dark for its make-ready (MAKE_READY_M), which nothing shortens,
 * and then until a tenant takes it. That second part is search, and search is
 * a matching process: the rate at which a vacancy meets a tenant rises with
 * the number of tenants looking per vacancy, with an elasticity of about 0.5
 * (Petrongolo & Pissarides 2001, constant returns; Wheaton 1990 for office).
 * Its length is set by how many tenants are looking per vacant foot, never by
 * how that compares with some usual vacancy (owner, 2026-11-07: there is no
 * vacancy norm).
 *
 * Searchers are the tenants who are moving this month plus demand the city
 * is not housing (the looking pool above occupied space); vacancies are the
 * space not occupied. So a queue of tenants shortens every turn toward its
 * make-ready, and a glut stretches it.
 *
 * This replaces an availability rule shared with the player's leasing desk,
 * which bounded a turn at 0.7 of ordinary however long the queue — a fixed
 * floor one level down. Here the floor is the make-ready itself, a physical
 * time: turnover x make-ready reads ~1.6% for flats, ~1.2% offices, ~0.5%
 * shops and ~0.2% sheds at an infinite queue, against record lows near 2%
 * for apartments, 1-3% for primary office in 2000 and 0.6-1% for industrial
 * (Inland Empire, 2022). Rent rations the queue long before then.
 *
 * THE MATCHING EFFICIENCY, `SEARCH_AT_PARITY` [K]: the months a vacant suite
 * waits for a tenant when one searcher is looking per vacant foot (search
 * months = SEARCH_AT_PARITY x theta^-0.5). There is no clean US measurement
 * of a commercial-space matching efficiency (Wheaton 1990 and the
 * search literature estimate the elasticity, not the level), so it is a
 * stated shape parameter, calibrated once so a game opens with the relet
 * times it opened with before (2026-11-07): each class's search part of
 * `reletMonths` at the opening's searchers per vacancy (national turnover,
 * TURNOVER_YR, over the opening availability, OPENING_VAC). After the
 * opening the wait reads only who is actually looking: the street's measured
 * turnover and the unhoused queue, over the space actually empty.
 *
 * The glut side is bounded at twice the ordinary search (`reletMonths` less
 * make-ready) — the old rule's ceiling; past it a suite is simply vacant,
 * which the vacancy already says.
 */
export declare const SEARCH_AT_PARITY: Record<BuiltClass, number>;
export declare function reletLag(e: Econ | undefined, k: BuiltClass): number;
/**
 * How empty the city is when every suite that can be let, is. Dark new
 * floor plus turnover still in re-let — the floor every "is this class
 * pinned?" test reads (the rent mute in the market tick, the redevelopers'
 * shortage tests in dev.ts). Those tests used to read `frictionFloor`, a
 * share of a vacancy norm, retired 2026-11-07: there is no such norm,
 * only the space a market's own movers keep dark.
 */
export declare function residenceVac(e: Econ, k: BuiltClass): number;
/**
 * TENANTS ACTUALLY IN SEARCH, by Little's law: the tenants leaving space a
 * month (the street's measured turnover, `turnoverYr`) times how long a move
 * takes (`reletMonths` x today's `reletLag`). Every suite in re-let was
 * handed back by a tenant who is, for that turn, looking — so this is the
 * between-tenants book read from the tenants' side, the same flow and the
 * same clock. The looking pool's room above housable space (the "search
 * fringe") is this, not a quarter of a vacancy norm (retired 2026-11-07).
 */
export declare function tenantsInSearchSf(e: Econ, k: BuiltClass): number;
/**
 * NAMED TENANTS TOUCH THE CITY POOL. Micro lease events used to live in a
 * separate universe from `econ.pool` / absorption — a 20k sf default on your
 * floor never showed up in the city looking queue. Material signed changes
 * (±2,000 sf) adjust the pool: space freed becomes searchers (briefly); space
 * taken comes out of the looking book. Occupied still walks via absorb.
 */
export declare function noteTenantSfChange(s: GameState, use: BuiltClass, deltaSf: number): void;
/**
 * THE BUILDING TRADES, as a share of a city's payroll.
 *
 * Construction is about 5% of employment in a city of this kind and it is the
 * most cyclical 5% there is — it roughly halves in a real bust and it is the
 * first thing to come back. `refPipeShare` is the pipeline this town runs at
 * in an ordinary year, measured as square feet under construction over square
 * feet standing; it is the point where the employment term is exactly neutral,
 * so it moves nothing about the existing calibration and only prices the swing.
 * (BLS CES via FRED USCONS / PAYEMS: construction 7.49M of 150.9M nonfarm
 * jobs in 2019 = 4.97%; 5.14% in 2000 and in 2023) [S]; it read 4.8%
 */
export declare const CONSTRUCTION_JOB_SHARE = 0.05;
/**
 * THE SHARE OF A TOWN'S FLOOR AREA UNDER CONSTRUCTION IN AN ORDINARY YEAR,
 * FROM WHAT THE COUNTRY DELIVERS (step 7 PR 7.04, 2026-12-04).
 *
 * This was `REF_PIPE_SHARE = 0.045`, a judgement: "roughly 1.8% of stock
 * delivered a year against a two-and-a-half year build" [K], and the 1.8%
 * carried no source anywhere. Both halves of that product are measured, and
 * per class: the share of the standing stock delivered in a year, times how
 * long a building of that class takes to build (`BUILD_MONTHS` below, Census
 * SOC). Little's law: what is in the air = arrivals a year x years in the air
 * [D]. So it is a property of THIS town's stock mix, not one figure:
 *
 *   refPipeShare(e) = sum over k of (stock_k / stock) x COMPLETION_SHARE_k x mid(BUILD_MONTHS_k) / 12
 *
 * It sizes the town's ordinary crew count (`crewCapacity` in dev.ts), and so
 * the crew index, the contractors' markup over it and the opening's frames.
 * (The trades' employment term no longer reads it: its pivot is full
 * employment by construction; see the cost block in `tickMarket`.)
 */
/**
 * Share of the standing stock DELIVERED in a year, by class, mean 2000-2024.
 *
 * - multifamily [S]: Census New Residential Construction, units completed in
 *   buildings of 5+ units (FRED COMPU5MUSA, annual average of the SAAR),
 *   2000-2024 mean 296k units a year (149k in 2011 to 590k in 2024), over the
 *   ACS 5+ unit stock (B25024: about 22M units in 2005, 25M in 2019, 27M in
 *   2023; about 24M over the window) = 1.23% a year.
 * - office [S~]: CBRE and REIS (Moody's) US office completions as a share of
 *   tracked inventory: about 2.5-3% at the 2000-01 peak, under 0.5% in
 *   2011-13 and 2024, about 1% through 2014-2023; about 1.2% over 2000-2024.
 * - retail [S~]: CoStar / ICSC US retail deliveries over inventory: about 2%
 *   a year through 2000-2007, 0.3-0.6% from 2010 on; about 1.0% over the
 *   window.
 * - industrial [S~]: CBRE / Cushman & Wakefield / Prologis US industrial
 *   completions over inventory: about 1-1.5% a year through the 2000s and
 *   2010s, 2.5-3% in 2021-23; about 1.5% over 2000-2024.
 *
 * Measured from these, the ordinary share under construction lands at about
 * 2.0-2.5% of stock, depending on the mix (flats 2.5%, office 2.1%, sheds
 * 2.0%, shops 1.9%); the old [K] said 4.5%. The model's own long-run median
 * pipeline share, measured in 2026-10 over 6 seeds x 50 years, was 1.75%.
 */
export declare const COMPLETION_SHARE: Record<BuiltClass, number>;
/** The town's ordinary share of stock under construction [D, Little's law]
 *  from COMPLETION_SHARE and BUILD_MONTHS, weighted by its own stock. Read
 *  when called (market.ts and dev.ts import each other; see turnover.ts). */
export declare function refPipeShare(e?: {
    stock?: Partial<Record<BuiltClass, number>>;
}): number;
export declare const BUILD_MONTHS: {
    readonly office: readonly [12, 30];
    readonly retail: readonly [18, 28];
    readonly multifamily: readonly [15, 34];
    readonly industrial: readonly [12, 20];
};
export declare const ENTITLE_MONTHS: readonly [10, 24];
/** Loan documents, final permits and mobilization after approvals are in hand. */
export declare const CONSTRUCTION_CLOSE_M = 2;
/**
 * MONTHS FROM A DEVELOPER'S COMMITMENT TO THE START ON SITE (step 7 PR 7.19,
 * design D11): the mean planning time (ENTITLE_MONTHS, [S] Oliner/FRB and
 * Fairfax County) plus the construction close after approvals [D], the same
 * for every class because the municipality, not the use, sets it: 17 + 2 =
 * 19 months. It was a shape parameter [K] (office 15, flats and shops 9, a
 * shed 6). The site is bought in the first three of them and held through
 * the rest (engine-rs/src/month/landclose.rs). A study reads to its delivery date, the lead plus the build
 * (7.07). The player's own starts do not take it (PARITY_PLAN.md, 7.19).
 */
export declare const PLAN_LEAD_ALL_M: number;
export declare const PLAN_LEAD_M: Record<BuiltClass, number>;
/**
 * HOW MANY PEOPLE WORK IN THIS TOWN, from the buildings that are standing.
 *
 * Square feet per worker, and these are the SAME ratios `contribution()` in
 * demand.ts uses — deliberately, because two files disagreeing about how many
 * desks fit in an office building is the third kind of fake number and this
 * game has been bitten by it before. An office floor is 230 sf a head, a shed
 * is 550, a shop is 420. Flats employ nobody; they house people, and people
 * arrive here through the labour force rather than through the roof.
 * [S≠ EIA CBECS 2012 Table B2: office buildings average 473 sf of floor
 * per worker (median 600), mercantile 1,243 (median 1,200); CBECS 2018
 * distribution centres 2,004. Those are gross building area per worker, the
 * code's are tighter; to reconcile. demand.ts carries the same ratios.]
 * Office on an occupier's count instead of a building's: CoreNet Global's
 * February 2012 survey of corporate real estate managers put space per
 * office worker at 225 sf in 2010 and 176 sf in 2012 (FMLink, "CoreNet
 * Global research: office space per worker to drop to 100 sq.ft. or below",
 * March 2012), so office's 230 sits at the 2010 figure; shops and sheds
 * still have no occupier-count source.
 */
export declare const SF_PER_JOB: Record<BuiltClass, number>;
/** Share of the population in the labour force. See the note at the unemployment term.
 *  BLS CPS labour force 163.5M over Census resident population 330.5M = 49.5%
 *  in 2019; 50.5% in 2000 (FRED CLF16OV / POPTHM) [S]. It read 0.58, which no
 *  year of the record gives, so the opening town had a sixth fewer residents
 *  for its jobs than an American town does (2026-11-10). */
export declare const PARTICIPATION = 0.5;
/** The opening rate for a save made before the town drew its opening year
 *  (opening.ts): 2000's, BLS UNRATE annual average 4.0% (FRED UNRATE) [S]. A
 *  new game opens on the year it draws. */
export declare const OPENING_UNEMP = 0.04;
/** The nation's natural rate — the Phillips curve's u* in tickNation, and the pivot for national pay —
 *  for a save made before the opening year was drawn: 2000's, CBO's
 *  noncyclical rate 5.07-5.12% by quarter (FRED NROU) [S]. A new game reads
 *  its opening year's (`nat.uStar`, opening.ts). */
export declare const NAT_U_STAR = 0.051;
/** How far below zero the price level can fall a year, asymptotically (pay is not cut). [K: judgement, no source found] */
export declare const DEFLATION_FLOOR = 0.02;
/** Credit gap built per month per point of real money under neutral (share of GDP). [K: judgement, no source found] */
export declare const CRED_PER_EASY_PT = 0.0008;
/** ...per unit of the lenders' window over normal, and per unit of output over potential. */
export declare const CRED_PER_WINDOW = 0.004, CRED_PER_GAP = 0.03;
/** Written down per month per two points of unemployment over natural-plus-one (defaults). [K: judgement, no source found] */
export declare const CRED_RECESSION_WRITEOFF = 0.001;
/** Months for the trend to catch up with the stock (a decade, as the BIS one-sided filter). */
export declare const CRED_TREND_M = 120;
/** A fall of this much off the output peak is a contraction (2001's was ~0.3%). */
export declare const REC_DROP = 0.006;
/** Share of corporate debt that floats, and the fixed ladder's average life in months. */
export declare const CORP_FLOAT = 0.35, CORP_LADDER_M = 72;
/**
 * CREDIT SPREADS WIDEN IN A SLUMP (2026-11-07). What companies pay over
 * Treasuries rises with unemployment: Moody's Baa over the 10-year Treasury
 * is 2.16 + 0.24 x (unemployment - CBO's natural rate) points, monthly,
 * 1986-2019 (FRED BAA10Y, UNRATE, NROU; 0.23 over 1990-2019, 0.21 through
 * 2024; corr 0.50) [S]. Baa is the median rating of the corporate book. The
 * spread on new borrowing — the floating legs and the debt rolled this month
 * — moves 0.0024 per point of unemployment above or below the average rate of
 * the same years, 5.86% (FRED UNRATE mean 1986-2019) [S]: the base spreads
 * (2% floating, 1.5% fixed) are the book's average, which is the spread at
 * the sample's average unemployment, not at the natural rate (the gap
 * averaged +0.69 points; read against NAT_U_STAR the engine's spreads ran
 * 0.3 points over their mean for a century). Before this the spread
 * was constant (shortRate + 2%, long + 1.5%), so the cost of capital carried
 * none of the financial accelerator the record shows (Gilchrist & Zakrajsek
 * 2012, AER: credit spreads lead and amplify the cycle).
 */
export declare const SPREAD_U = 0.24, SPREAD_U_MEAN = 0.0586;
/**
 * WHAT A NEW FIXED-RATE CORPORATE BOND PAYS OVER THE TEN-YEAR TODAY, in
 * points: the book's 1.5 base (Baa, the median rating) moved by national
 * unemployment and any national swan — the spread the corporate ladder below
 * rolls into. One quantity, read by the corporate sector's cost of debt and
 * by the insurers' mortgage desks (lenders.ts deskPricing).
 */
export declare function corpSpreadNew(e: {
    nat?: {
        unemp?: number;
    };
    natSw?: {
        sp?: number;
    };
}): number;
/**
 * Okun's coefficient: points of output per point of unemployment. 1.2 is the
 * recession-era ratio (1990-92: CBO gap +0.6 to -2.6, unemployment +2.6).
 */
export declare const OKUN = 1.2;
/**
 * Unemployment closes this share of its gap to Okun's level a month — faster up
 * than down. The dynamic Okun's law puts the lag weights at 0.245/0.133/0.116
 * at quarters 0/1/2 (Ball, Leigh & Loungani 2017, JMCB, Table 2, US 1948-2011),
 * a mean lag of 0.74 quarter, 2.2 months: a monthly partial adjustment of
 * 1/(1 + 2.2) = 0.31 rising. The 0.8 down/up ratio is the existing shape. At
 * 0.15/0.12 unemployment trailed the gap by five months against one to three.
 */
export declare const U_UP_SPEED = 0.31, U_DOWN_SPEED = 0.25;
/**
 * THE TOWN'S OPENING SIZE, derived rather than declared.
 *
 * `jobs0` is the stock over the ratios above. `pop0` is what a town with that
 * many jobs has to contain for its own opening unemployment rate to be true:
 * jobs / (1 - u) is the labour force, and the labour force over participation
 * is the population. Feed it the standard island's stock and it returns very
 * nearly the 132,000 / 240,000 the constants used to assert, because that pair
 * WAS this arithmetic — done once, by hand, for one island size, and then left
 * behind when the map became a choice.
 */
export declare function citySize(stock: Record<BuiltClass, number>, uOpen?: number): {
    jobs0: number;
    pop0: number;
};
/**
 * THE REGION THE ISLAND SITS IN (city plan 18). A town generated from demand
 * (citygen demand.mjs) carries the island's share of its region's residents;
 * the region's people are then the island's opening residents — its occupied
 * flats at SF_PER_HOME a home and PEOPLE_PER_HOME a household — over that
 * share, and its jobs are what that many people hold at the opening's
 * participation and unemployment. The island's named firms hold the jobs on
 * its floors and the off-map sample the mainland's (economy.ts
 * `openingOffMap`). A town without the record (plan 17 and before) is sized
 * from its floors alone, as `citySize` always did; the island's own jobs are
 * the floor under the region's either way — a region cannot employ fewer
 * than work on the island.
 */
export declare function regionSize(stock: Record<BuiltClass, number>, parcels: ParcelTable | undefined, uOpen?: number): {
    jobs0: number;
    pop0: number;
};
/**
 * HOW BUILT-UP THE MAP IS, as floor area over lot area.
 *
 * Vacant lots count in the denominator with zero building, so a Frontier town
 * (half the plat still dirt) reads lower than a Metropolis on the same island
 * even before anyone looks at tower heights. This is the morphological density
 * the space market was not reading — stock, jobs and population all scale with
 * the build-out ladder, but demand indexes them to their own opening values, so
 * the LEVEL of rents and wages never moved. Measured at seed 20261 on New
 * Alden: Landing ~0.26, Frontier ~0.65, Young town ~1.25, Metropolis ~3.34.
 */
export declare function cityFloorIntensity(parcels: ParcelTable): number;
/**
 * OPENING PRICE LEVEL FROM MAP DENSITY — not a build-out dial.
 *
 * Ahlfeldt & Pietrostefani, "The economic effects of density: a synthesis"
 * (Journal of Urban Economics, 2019), Table 6 recommended elasticities for
 * high-income cities: wages 0.04, rents 0.15, with respect to a log-point of
 * density. Construction-cost elasticity in that paper (0.55) bundles a
 * STRUCTURE effect (taller buildings cost more per sf) that this engine
 * already prices through `heightPremium` in value.ts — applying it again on
 * `costIdx` would double-count. Local construction wages track the urban wage
 * premium, so cost opens with the wage scale.
 *
 * The reference intensity is the fabric `RENT_BASE` was written for: a harbour
 * young-town on the standard island (~1.25 citywide FAR including vacant
 * lots). Intensity 1 leaves every index at 1; denser maps open dearer, emptier
 * ones cheaper. Land opens at the same residual-shaped target the monthly
 * landIdx tracker chases, so dirt is not a year behind the rents that price it.
 */
export declare const REF_CITY_FAR = 1.25;
export declare const DENSITY_WAGE_ELAST = 0.04;
export declare const DENSITY_RENT_ELAST = 0.15;
export declare function densityPriceScales(cityFar: number): {
    intensity: number;
    wage: number;
    rent: number;
    cost: number;
    land: number;
};
/**
 * HOW MUCH PRIMARY-MARKET RENT MACHINERY THIS FABRIC HAS EARNED.
 *
 * Morphological intensity (`cityFloorIntensity / REF_CITY_FAR`): Landing ~0.25,
 * Village ~1, Metropolis ~2.5–3. Secondary harbour towns are the rule of thumb
 * for procedural islands; only dense fabric should fully earn the chronic
 * tightness premium and the on-rail scarcity level tax that price a primary
 * CBD. A mid-rung town can still boom and pin vacancy — it must not mint
 * Midtown rent-to-wage from "can't build" alone (ECONOMY.md §F).
 *
 * Returns 0.30..1.00. Not a difficulty dial: it is the same density signal
 * already used to open wages and rents, read again where century compounding
 * used to erase the secondary/primary distinction.
 */
export declare function cityClassFactor(intensity: number): number;
/**
 * HOW DEAR A TOWN OPENS: ITS LAND SCARCITY (2026-11-20).
 *
 * Tobin's q of new building at the opening, from the share of the town's lot
 * area that is still vacant. Where buildable land is plentiful, supply is
 * elastic and prices sit at construction cost (q ≈ 1); where the town is
 * built out, new space is scarce and prices rise above cost. Glaeser, Gyourko
 * & Saks, "Why Is Manhattan So Expensive?" (2005): price/cost near 1 in
 * elastic US markets, about 2 in Manhattan; Saiz (2010, QJE): supply
 * elasticity falls as developable land runs out.
 *
 *   ln q = Q_ELAST · ln(Q_V0 / vacantShare)
 *
 * Both are SHAPE PARAMETERS, calibrated to those two anchors, not tuned to any
 * outcome in this game: Q_V0 = 0.45 is the vacant share at which supply is
 * taken as unconstrained (the Frontier preset, "over half the lots empty"),
 * and Q_ELAST = 0.42 puts a Metropolis-level build-out (11% vacant) at q ≈ 1.8.
 * No parcels (a bare test state) opens at q = 1.
 *
 * The q is struck at the long-run cap rates (CAP_BASE). The opening's actual
 * cap rates come from the national history (regime.ts) and move VALUES, not
 * rents: a town that opens with the policy rate at 10% has the same rents as
 * one at 5%, and nothing pencils in it — 1981, not a dial. Measured on the
 * standard island at CAP_BASE: Landing 0.88, Frontier 0.98, Young town 1.13,
 * Provincial 1.28, Capital 1.69, Metropolis 1.82, every class.
 */
export declare const Q_V0 = 0.45;
export declare const Q_ELAST = 0.42;
export declare function vacantLandShare(parcels: ParcelTable): number;
export declare function openingTobinQ(parcels?: ParcelTable): number;
/**
 * What a dollar buys in this town: the units its money is counted in. Median
 * 0.45 of the reference table; sigma 0.35 is a shape parameter for the
 * cross-town spread (owner, 2026-10-12). Rents, construction, operating cost
 * and pay all scale by it.
 */
export declare function openingPriceLevel(seed: number): number;
export declare function initEcon(s: GameState, parcels?: ParcelTable): Econ;
export declare function pushNewsPublic(s: GameState, kind: NewsItem["kind"], text: string, why?: number): void;
export declare const RUMORS: Record<MarketPhase, string[]>;
/**
 * CAPITAL AVAILABILITY, ONE MONTH — shared by tickEcon and the pre-history
 * (regime.ts), so the credit window the player opens into is the one this
 * equation left behind, lag and all.
 */
export declare function stepCredit(s: GameState): void;
/**
 * THE CREDIT WINDOW'S SCALE. Every reader of `creditIdx` (terms, spreads,
 * rivals, the city's munis) reads it on one scale: 1 an ordinary year, and
 * CREDIT_SHUT the window when no desk is lending at all — the bottom of
 * 2008-09. Since 2026-10-28 the live window is the desks' capital-weighted
 * appetite on that scale (lenders.ts tickLenders), and the pre-history's
 * (stepCredit) is a loan-officer line on the signals the desks would read.
 * So CREDIT_SHUT is the zero of lending, a definition, not a rail: appetite
 * cannot be negative. (Measured 2026-11-20: neither window has sat on it in
 * 40 national histories x 100 years.)
 */
export declare const CREDIT_SHUT = 0.4;
/** The window for a lending appetite (0 nobody lending, 1 an ordinary year). */
export declare function windowOfAppetite(app: number): number;
/** ...and the appetite a window stands for: the share of an ordinary year's lending on offer (never below zero). */
export declare function appetiteOfWindow(creditIdx: number): number;
/** The committee's calendar, month-of-year 0-indexed: Jan, Mar, Apr, Jun,
 *  Jul, Sep, Oct, Dec — eight scheduled meetings about six weeks apart, as the
 *  Federal Reserve's FOMC calendars (2024: Jan, Mar, Apr-May, Jun, Jul, Sep,
 *  Nov, Dec; 2025: Jan, Mar, May, Jun, Jul, Sep, Oct, Dec) [S]. */
export declare const FOMC: number[];
/** The maturity the loan index is a yield on: the ten-year, the benchmark
 *  fixed commercial mortgages price over — 120 months by definition [D]. */
export declare const INDEX_HORIZON_M = 120;
/**
 * How fast the rule's prescription returns to its long-run level, per month.
 * MEASURED, not tuned: the least-squares fit of rho^h to the autocorrelation
 * of (ruleRate - long-run level) at every horizon from 1 to 120 months, in
 * the model's own national economy (40 seeds x 50 years, national block
 * alone; it does not read the index, so the fit is not circular). Measured
 * autocorrelation 0.86 at a year, 0.46 at three, ~0 by seven-and-a-half —
 * a business cycle. The market knows how persistent this economy's cycles
 * are because it has lived through them: model-consistent expectations, not
 * a chosen speed.
 */
export declare const RULE_GAP_RHO = 0.9;
/** A departure from the rule's monthly persistence: 0.91 a quarter (see expectedPolicyAvg). */
export declare const RULE_DEV_RHO: number;
/**
 * WHAT THE BOND MARKET THINKS POLICY WILL AVERAGE over the index's life.
 *
 * It runs the committee forward with the committee's own decision rule
 * (`bankStep`, on the real meeting calendar, from the real starting rate):
 * the rule's prescription decays toward its long-run level at the economy's
 * measured persistence, and the bank walks toward it a meeting at a time,
 * under fiscal pressure for as long as the pressure has left to run.
 *
 * The long-run level is r* plus the inflation the market expects in the long
 * run — which is the bank's target only as far as the bank is believed. A
 * bank with no credibility left is expected to let today's inflation become
 * the trend, and the long end prices that in before the short end moves:
 * the bond vigilante, as a mechanism.
 *
 * Simplification, stated: the market expects the Volcker pace only while the
 * bank is still more than three points behind its own rule.
 */
export declare function expectedPolicyAvg(n: NonNullable<Econ["nat"]>, want: number, restoring: boolean, month: number): number;
/**
 * THE TERM PREMIUM'S LEVEL — what holding a ten-year bond instead of rolling
 * cash is paid, which is mostly a price on not knowing what inflation will be.
 * So it reads the bank's credibility. CALIBRATED against the Adrian-Crump-
 * Moench ten-year premium at its two ends: about zero under a fully believed
 * bank (2010s average; credibility 0.99 here) and about four points at the
 * top of the Great Inflation (1981; credibility on its 0.10 floor here). The
 * line through those two points is 4.4 x (1 - credibility) - 0.05.
 *
 * Plus the credit term this line always had: when the window is frightened
 * the premium a LOAN index carries widens even while policy is being cut.
 */
export declare function termPremBase(credibility: number, creditIdx: number, inflExp?: number, target?: number): number;
/**
 * THE NATION, ONE MONTH. Lifted out of tickEcon whole so the same equations
 * can run the economy's history before the player arrives (regime.ts
 * `simulateHistory`) — there is one macro model, not a model and a table of
 * openings. Reads the city only through `e.unemployment` and `e.creditIdx`.
 */
export declare const CHAIR_NAMES: string[];
/** How a chair reads to the market, from their resolve. */
export declare function chairStance(resolve: number): "hawk" | "centrist" | "dove";
/** Elasticity of the price fundamental to the user cost (~7% off per mortgage point near 6%). */
export declare const HPI_UC_ELAST = 0.5;
/** Months for prices to close their gap to the fundamental. [K: judgement, no source found] */
export declare const HPI_CHASE_M = 30;
/**
 * THE NATION'S SPENDING (2026-10-16). Output is what the country buys, built
 * up from who buys it — not a fitted autoregression with demand noise on top.
 *
 *   consumption  households spend out of their income, smoothed toward what
 *                they think they earn over a couple of years (permanent
 *                income), plus their housing wealth (~4c a year per dollar,
 *                Case-Quigley-Shiller), less when real rates are high, more
 *                when a refinancing wave frees cash, and less when the job
 *                market turns (precautionary saving: rising unemployment is
 *                the best predictor of a consumer pull-back). Taxes come out
 *                and unemployment insurance goes in, so the government
 *                cushions every slump automatically.
 *   investment   firms hold a stock of capital sized to the output they
 *                expect, at the cost of carrying it — the long rate they
 *                borrow at, less inflation, plus wear (Jorgenson's user cost)
 *                — and close the gap over a few years; credit conditions,
 *                the banks' margin and a panic move what they can finance.
 *                Because investment answers the CHANGE in expected output,
 *                a slowdown cuts it hard (the accelerator).
 *   inventories  firms keep about six weeks of sales on hand; when sales fall
 *                the shelves are over-full and orders are cut below sales
 *                until they clear (the inventory cycle — most of the swing in
 *                a mild recession).
 *   housing      home building follows home prices against their trend and
 *                the mortgage rate against what borrowers are used to.
 *   government   spends a steady share, plus what politics adds (a fiscal
 *                expansion under pressure on the bank) and what it does when
 *                the bank is stuck at zero.
 *   the world    exports ride the rest of the world's cycle — the one part of
 *                demand that IS outside the model, and so the one that is drawn.
 *   imports      a share of everything bought leaks abroad.
 *
 * Shares of output at rest are the US's (BEA NIPA, 1990-2019): consumption 68%,
 * business investment 14%, residential 4%, government 17%, net exports -3%.
 * The cycle comes out of the stocks — capital, inventories, what households
 * think they earn — answering each other, not out of a lag polynomial.
 */
/** The rest of the world (see THE WORLD IS AN ECONOMY TOO in tickDemand). */
export declare const ROW: {
    /** its gap's persistence, monthly; output per unit of its real rate gap, a month; its shocks */
    RHO: number;
    RATE: number;
    SIG: number;
    /** its central bank: real rate per unit of gap, months to get there */
    POL: number;
    POL_M: number;
    /** log exchange rate per unit of real-rate differential; months to get there */
    UIP: number;
    Q_M: number;
    /** export income and price elasticities; import price elasticity */
    X_INC: number;
    X_PRICE: number;
    M_PRICE: number;
};
export declare const DEM: {
    C0: number;
    I0: number;
    IH0: number;
    G0: number;
    IMP: number;
    TAX: number;
    /** transfers per unit of unemployment over natural (UI, SNAP, Medicaid: ~0.4% of output a point) */
    TR_U: number;
    /** depreciation and potential growth, a year */
    DELTA: number;
    GROW: number;
    /** months for consumption to follow its target; for perceived income to follow income */
    TAU_C: number;
    YP_M: number;
    /**
     * share of spending that follows this year's income rather than what
     * households expect to earn (hand-to-mouth). Set so a one-off dollar of
     * income is half spent within a year — the measured first-year MPC, ~0.5
     * (Fagereng, Holm & Natvik 2021, AEJ:Macro, Norwegian lottery winners;
     * Jappelli & Pistaferri 2014 average 0.48) [S]: C0/(1-TAX) x [λ + (1-λ) x
     * 0.224] = 0.5, where 0.224 is the part of a one-off dollar that enters
     * perceived income within 12 months at YP_M = 48, gives λ = 0.42 — inside
     * Campbell & Mankiw's (1989) estimate of about one half [S]. It was 0.2,
     * citing Campbell-Mankiw as "0.2-0.3", which is not what they found; the
     * engine spent a third of a one-off dollar in its first year.
     */
    C_NOW: number;
    /**
     * months over which firms read the output they plan for; to close a
     * capital gap; for an investment plan to become spending.
     * I_LAG is time to build: a project's spending is put in place evenly over
     * about four quarters (Kydland & Prescott 1982, Econometrica), so a dollar
     * planned is spent on average two quarters later — six months [S].
     * TAU_K: plants close about 15% of the gap between the capital they want
     * and the capital they have in a year (Caballero, Engel & Haltiwanger
     * 1995, BPEA, US manufacturing equipment, λ = 0.15 annual; Caballero &
     * Engel 2003, NBER w9898, Table 7, show the faster speeds that linear
     * aggregate regressions return are biased up by 80% or more) [S]. A gap
     * closing at 15% a year has a mean lag of 1/-ln(0.85) = 74 months, six of
     * which are the time to build above: TAU_K = 68. It was 40 (no source),
     * which made business investment swing 4.9 times output (HP 1600) against
     * about 3 on the record (King & Rebelo 1999) and turned every investment
     * boom into its own bust two years on.
     */
    YE_M: number;
    TAU_K: number;
    I_LAG: number;
    /**
     * how far the output firms plan capital for follows recent output rather
     * than the trend: one for one. Desired capital moves with output — the
     * capital-output ratio is stationary (BEA Fixed Assets; Jorgenson 1963, the
     * flexible accelerator) — and CFOs' expectations extrapolate recent growth
     * rather than revert to trend (Gennaioli, Ma & Shleifer 2016, NBER Macro
     * Annual) [S]. It was 0.3 ("plans are mostly trend", no figure), which
     * left business investment flat or falling while output rose.
     */
    YE_W: number;
    /**
     * wage share per unit of unemployment under natural, months to get there,
     * capital wanted per unit of wage share. PROF is 0: the profit squeeze was
     * an unsourced tuned value ("three-quarters as hard") that took ~1.25% off
     * desired capital per point of gap within 18 months, cancelling the
     * accelerator; its timing also runs against the record, where the labour
     * share is countercyclical and profits lead (Rios-Rull & Santaeulalia-
     * Llopis 2010, JME). The wage share is kept; nothing reads it into capital
     * until a sourced, correctly timed squeeze exists.
     */
    WS_U: number;
    WS_M: number;
    PROF: number;
    /** user-cost elasticity of capital (Chirinko 1993: 0.25-0.5) */
    SIGMA_K: number;
    /**
     * consumption per point of real rate over neutral: the elasticity of
     * intertemporal substitution, 0.3-0.4 for asset holders once publication bias
     * is corrected and about 0 in macro data, above 0.8 rejected (Havranek 2015,
     * JEEA 13(6), 2,735 estimates), times about a year of expected real-rate
     * duration (a shape choice). It was 0.6, the top of an uncorrected range.
     */
    C_RATE: number;
    /** months over which households read the real rate */
    RR_M: number;
    /** consumption pulled back per point of unemployment rise over six months */
    PREC: number;
    /** inventory to annual sales (~6 weeks), months to restock */
    NU: number;
    TAU_N: number;
    /** months for home building to follow; starts per unit of mortgage rate over what borrowers are used to (a 3-point jump takes 30-50% off starts) */
    IH_M: number;
    IH_RATE: number;
    /** consumer and business confidence: monthly shock to the log of what households spend and firms plan */
    CONF_SIG: number;
    INV_SIG: number;
    CONF_RHO: number;
    /** spending out of new borrowing (the credit impulse, ~0.2 of it in total: Biggs, Mayer & Pick 2010) */
    CRED_C: number;
    CRED_I: number;
    /** capital wanted per unit of the lenders' window off normal (financing constraints) */
    WIN_K: number;
};
/** The output gap production follows demand one for one up to, and the ceiling it bends to (CBO potential output: peacetime peak +6.1%, 1966). */
export declare const CAPACITY_LINEAR = 0.03, CAPACITY_CEILING = 0.06;
/**
 * THE FLATS' COMPS: every flat let or renewed in the last six months — its
 * rent over the block's market rent the month it signed (`c`, log) — from
 * which the flats' effective rent is read (streetRolls.ts `tickStreetFlats`).
 * (Offices, shops and sheds are comps in tenantMarket.ts recordLease.)
 *
 * SIX MONTHS MEANS SIX MONTHS (2026-11-17). The list was also cut to its last
 * 400 lettings, and a town lets about 400 flats a month: the "six months" was
 * one month, and the effective index — the rent every builder underwrites a
 * block of flats at — swung with whichever blocks let that month. One new
 * block letting up at a deep concession moved it 15-20% and back (seed 31337,
 * months 180-190: 31.8, 31.0, 29.5, 30.4, 24.1, 29.9, 26.0, 24.5, 32.0 with the
 * asking index at 29.5-33.1), and the land option magnified that four- to
 * fivefold into lots repricing 40% a month. The cap was a guard on memory;
 * the letting-by-letting list is now kept as a month's sum per kind (new
 * letting or renewal): the same feet-weighted reads, in fourteen rows, with
 * the whole window in them. Each row carries `c` as the log of rent over the
 * index level 1 (`i` = 1), so `dealRelNow` restates it against today's index
 * exactly as it did each letting, and `n` the lettings it holds.
 */
export declare function recordDeal(e: Econ, k: BuiltClass, m: number, rel: number, sf: number, renewal?: boolean): void;
/**
 * THE PRICE LEVEL A RENT IS RE-MARKED TO: the published index for the
 * trailing year, less shelter (a rent marked to a price level that contains
 * it indexes itself), as a lease's CPI clause reads it; expected inflation
 * before there is a year of record.
 */
export declare function priceLevel12(e: Econ): number;
/** Of the nation's drawn shocks, the share that are supply shocks; the other 0.30 were the wars' finance, now drawn as THE WAR (blackswans.ts). [K: judgement, no source found] */
export declare const SUPPLY_SHARE = 0.7;
/** The spread of individual annual wage changes, ~6 points (CPS; Daly, Hobijn & Lucking 2012) [S]. */
export declare const WAGE_CHANGE_SD = 0.06;
/** Months from a policy move to its peak effect on prices (Havranek & Rusnak 2013 meta-analysis) [S]. */
export declare const EASE_LAG_M = 29;
export declare function tickNation(s: GameState): void;
/**
 * THE WORKERS THOSE TRENDS WERE HIRING HAVE STOPPED ARRIVING (2026-10-28).
 *
 * The 1990-2019 payroll trends above carry the labour force growth of their
 * years: the US civilian labour force grew about 0.9% a year over 1990-2019
 * (BLS CPS, 125.8M to 163.5M), the tail of the baby boom and of women joining
 * the workforce. That supply is spent. CBO's long-term outlook (2024) has the
 * potential labour force growing about 0.3-0.4% a year over 2024-54, as the
 * boomers retire and fertility sits under replacement. A trade cannot grow its
 * payroll at 1990s rates on 2030s labour supply, so each trade's national
 * trend centres half a point under its 1990-2019 rate: the trades keep their
 * order (tech and medical up, apparel and media down), the nation's payrolls
 * grow at what its people allow.
 *
 * Measured before this (4 region towns x 100 years): jobs grew 2.3-3.2x, and
 * of forty decades four shrank — every trade compounding a labour supply that
 * no longer exists, so nearly every decade brought the town another tenth of
 * its size in new demand.
 */
export declare const LABOUR_FORCE_SLOWDOWN = 0.005;
/**
 * EACH TRADE KEEPS BOOKS (2026-10-15).
 *
 * A trade in town is the sum of its firms, and it now carries their accounts
 * in aggregate — an income statement and a balance sheet, in real terms, with
 * the opening month's sales as 1:
 *
 *   sales              what it sells: national cycle, trend, shocks, money
 *   - wages            staff x what local pay costs against national pay
 *   - rent             staff x what its space costs against the opening
 *   - other costs      materials, services, upkeep — scale with sales
 *   = EBITDA
 *   - interest         debt x the rate the trade's debt actually carries:
 *                      a floating share reprices each month off the short
 *                      rate; the rest is fixed and rolls over a five-year
 *                      ladder at the long rate of the day
 *   - tax
 *   = cash flow        into cash; surplus cash is paid out; debt is drawn
 *                      when the lenders' window is open and repaid when not
 *
 * Staff follow sales, are trimmed when margins thin and cut hard when cash
 * runs short; firms whose interest cover collapses fail — their jobs go and
 * their debt is written off — and new firms enter as margins recover. So the
 * same rise in rates hits a thin-margin, floating-rate, levered trade (apparel,
 * logistics) through its interest bill and its customers, and barely touches a
 * cash-rich one (law): the difference is in the books, not in a table of
 * sensitivities.
 *
 * Profiles are rounded US industry figures — payroll and occupancy as a share
 * of revenue (BLS / Census Economic Census), EBITDA margins and net debt to
 * EBITDA (Damodaran industry data, 2000-2024 averages), floating share from
 * bank-loan vs bond mix. `rateDem` is how much the trade's own CUSTOMERS
 * borrow to buy from it, per point of real money over neutral, on top of the
 * national cycle: architects sell to builders, freight to inventory.
 */
export interface FirmProfile {
    wage: number;
    rent: number;
    margin: number;
    lev: number;
    float: number;
    spread: number;
    rateDem: number;
    space: Partial<Record<BuiltClass, number>>;
}
export declare const FIRM_PROFILE: Record<Sector, FirmProfile>;
/** The interest cover a lender underwrites new debt to. New-issue M&A
 *  leveraged loans carried a record 4x interest cover in 2021, "almost a full
 *  turn above 2019 levels" — about 3x (S&P Global Market Intelligence / LCD,
 *  "In blockbuster year for M&A, leverage ratios match record high", January
 *  2022) [S~: 3x is the 2019 level, the low end of 3-4x]. */
export declare const LENDER_COVER = 3;
/**
 * THE MOST A LENDER WILL WRITE A FIRM TODAY: its trade's normal leverage on
 * its earnings, held to the interest cover lenders underwrite to — with both
 * terms tightened by the lenders' appetite (`appetiteOfWindow`: 1 an ordinary
 * year). Tightening is what the Fed's loan-officer survey says it is: lower
 * maximum size and stricter covenants on every loan, not a door that shuts
 * (SLOOS, terms on C&I loans). Applied to both terms, the cap moves in
 * proportion to the appetite [shape stated, not fitted], so a firm far under
 * its own limit — strong cover, light debt — still borrows in a crunch, and
 * one at its limit does not.
 */
export declare function lenderDebtCap(lev: number, rate: number, ebitdaYr: number, appetite: number): number;
/**
 * A TOWN'S SHARE OF EACH NATIONAL TRADE WANDERS, FOR DECADES (2026-10-15).
 * Every town grew each trade at the nation's own trend, so sixty-year job
 * growth ran 1.16x-1.79x across seeds — 0.25-1%/yr — and no town ever shrank.
 * Metros spread far wider: state employment growth differs by about 1%/yr
 * over forty-year spans and the gaps last (Blanchard & Katz 1992), and the
 * spread comes from what a place makes — Detroit's cars, Pittsburgh's steel,
 * Manhattan's garment trade (-20% city jobs 1969-77) against Seattle's
 * software. Each trade's local trend now carries its own mean-reverting
 * offset: stationary spread 2%/yr, twenty-year memory. Shape parameters,
 * stated; the cost brake (`locationCost`) still answers a town that grows
 * dear or cheap. (Since step 2, each INDUSTRY's share of the nation's demand
 * for it carries them; since FORMULA_LEDGER #9 that share is the orders the
 * town's firms win on their own unit cost: economy.ts `tickExports`. The
 * per-industry fortune walk, FORTUNE_SD over FORTUNE_TAU_M, went with it.)
 */
/** Labour-augmenting technology: stationary spread of its growth, a year, and its memory. */
export declare const TFP_SD = 0.005;
export declare const TFP_TAU_M = 240;
/** Capital's share of output (BLS multifactor productivity accounts). */
export declare const CAPITAL_SHARE = 0.33;
/** Each trade's national trend: spread around its 1990-2019 mean, and its memory. */
export declare const NAT_TREND_SD = 0.008;
export declare const NAT_TREND_TAU_M = 360;
/** Points of a trade's sales per point of the national output gap, before its cycle beta. [K: judgement, no source found] */
export declare const NAT_SALES_PER_GAP = 1.25;
/**
 * `industryMom`'s readers (tenant staffing, default stress, renewals, the
 * comps tape) were calibrated in "boom units", where 0.016 x vol was a trade
 * in full boom. A boom here is excess hiring of about 0.4% a month, so the
 * conversion is 4. Units, not a dial: change the readers and this goes.
 * [D: 0.016 / 0.004]
 */
export declare const MOM_UNITS = 4;
export declare const AGGLOM = 0.04;
export declare const WAGE_CURVE = -0.1;
export declare const WAGE_GAP_HALF_M = 24;
export declare const WAGE_SHARE = 0.85;
/**
 * THE REGION AND THE ISLAND (2026-10-10). The town's population is a region:
 * it is derived from the island's jobs (citySize), and most of it lives on the
 * mainland the island anchors — at the opening about one resident in six
 * lives on the map. This is who does: occupied flats, at the generator's own
 * 900 sf a home of rentable space (`unitsres` in citygen), times 2.51 people a
 * household (US Census 2020). Commuters are the island's jobs less the
 * residents who hold them.
 */
export declare const SF_PER_HOME = 900;
export declare const PEOPLE_PER_HOME = 2.51;
export declare function islandResidents(e: Econ): {
    residents: number;
    homes: number;
    commuters: number;
};
/**
 * WHAT THIS TOWN COSTS AN EMPLOYER AGAINST THE NATION, in log points against
 * its own opening: pay against national pay (WAGE_SHARE of the bill), rent on
 * offices and sheds against the opening's (the rest), less what its size adds
 * to output (AGGLOM). An anchor employer choosing the city reads it (blackswans.ts).
 */
export declare function locationCost(e: Econ): number;
/**
 * THE TRADES, READ OFF THE INDUSTRIES (2026-10-28, ONE ECONOMY step 2). Each
 * trade's employment and real sales against the opening are its industries'
 * (economy.ts `economyToEngine`, by the heads the trade's own firms had in
 * each), written into `firmBooks` and `indIdx` for everything that reads a
 * trade — the street's firms' sales per head, a starting firm's margin, the
 * renewal term — and its momentum is its growth against its own five-year
 * trend, in the units its readers were calibrated in (MOM_UNITS). The
 * cycle's index is the town's payroll against the first filled one, and the
 * phase is dated off it. Before the books open (the opening months) the
 * opening's trades stand.
 */
export declare function tickIndustryCycle(s: GameState): void;
/**
 * THE PHASE IS DATED, NOT SCHEDULED. Read off the city's payrolls the way
 * the NBER dates a cycle: after the fact, from the LEVEL of the data, with a
 * turning point confirmed only once the series has had time to prove it.
 *
 * HOW IT USED TO FLICKER (2026-11-24). The old rule labelled months by
 * six-month annualised payroll GROWTH against fixed cut-offs (under -0.5% a
 * recession, over +0.2% a recovery, three-month dwell). Those suit a nation
 * whose trend is ~1.5% a year. These towns' payrolls run -12% to +6% over
 * thirty years, so ordinary wobbles crossed both cut-offs: measured on four
 * towns x 30 years (main 1efddff), the label changed 16 times a decade and
 * called 43% of months recession, in recessions averaging 8.6 months
 * (NBER, 1945-2020: a peak and a trough every ~6 years). Nothing priced off
 * the label any more (constructionLtc reads the credit index, not this), but
 * the paper printed it and the street's rumours were drawn from it.
 *
 * NOW, in the Bry-Boschan (1971) form the NBER's own monthly dating follows:
 *  - a PEAK is the highest payroll since the last trough, and the phase reads
 *    "peak" once that high has stood CYCLE_WIN_M months without being beaten;
 *  - a RECESSION is called when payrolls have fallen RECESSION_DEPTH below
 *    that peak and the fall has run at least CYCLE_PHASE_MIN_M months;
 *  - its TROUGH is the lowest payroll since, confirmed once it has stood
 *    CYCLE_WIN_M months; the town is then in "recovery" until it regains the
 *    peak it fell from, and the next peak is measured from the trough, so a
 *    town that never regains an old high can still have a new cycle;
 *  - a DEPRESSION is a recession that has taken more than a tenth off the
 *    peak and run eighteen months (unchanged; see below).
 * Measured with these definitions on the same four towns' stored payrolls:
 * 9.3 label changes a decade, 20% of months in recession, mean 10.2 months.
 * The remaining frequency is the towns' own: payrolls with almost no trend
 * fall 1.4% from a high more often than a growing nation's do.
 */
export declare function derivePhase(s: GameState): void;
/** How long a turning point must stand before it is dated: Bry & Boschan's
 *  (1971) monthly window, the rule the NBER's dating follows. [S] */
export declare const CYCLE_WIN_M = 5;
/** The shortest a contraction can be: Bry & Boschan's (1971) minimum phase;
 *  the NBER's 1980 recession ran exactly six months (Jan-Jul). [S] */
export declare const CYCLE_PHASE_MIN_M = 6;
/** How far payrolls must fall from the peak before the fall is a recession:
 *  the 1980 recession, short and shallow, cut US nonfarm payrolls 1.4% (BLS,
 *  Monthly Labor Review, Aug 1982), and the NBER called it one. [S] */
export declare const RECESSION_DEPTH = 0.014;
export declare function tickEcon(s: GameState): void;
/** Add real square feet to the citywide stock — a delivered building is supply. */
/**
 * Add or REMOVE square feet from the citywide inventory.
 *
 * The clamp was on the DELTA — `+ Math.max(0, sf)` — so every negative was
 * silently discarded, and there is exactly one caller that passes a negative:
 * the wrecking ball. Every building this city has ever torn down came off the
 * map and stayed in the economy's inventory forever. Measured over fifty
 * years, three seeds: 170 to 190 demolitions apiece, not one of them reducing
 * stock by a foot, and the economy finishing with 13-14% more space than is
 * standing on the map — multifamily worst at +24 to +31%, and industrial
 * pinned at its 1.2M floor from month zero while the real thing decayed to
 * 0.85M, a 42% overstatement.
 *
 * It is not a cosmetic number. `cityVac = 1 - occupied / stock` — the
 * denominator of citywide vacancy, which sets rent, which sets value, which
 * sets what pencils and what gets built. Phantom stock reads as slack, and
 * slack suppresses rent, so this was a downward bias on the entire rent
 * surface that grew for the length of the run.
 *
 * The clamp belongs on the RESULT, which is surely what was meant: a class can
 * be demolished down toward nothing, and it cannot go negative.
 */
export declare function addStock(e: Econ, k: keyof typeof CITY_STOCK, sf: number): void;
/**
 * A STANDING BUILDING LEAVES THE STOCK USE BY USE (2026-11-10): each leg's
 * rentable feet off its own class, which is how the map counts it
 * (value.ts `useRentableSf`) and how deliveries are booked (supply.ts
 * `programmeSf`). Demolitions, teardowns and fires took the whole building
 * off its filing class, so a tower's ground-floor shops stayed on the shops'
 * ledger for good and the office ledger lost them twice: the shops' stock ran
 * 3% above the map in fifteen years (seed 11), a sliver no tenant could take.
 * A building of one use is unchanged.
 */
export declare function retireStock(e: Econ, rec: ParcelRecord): void;
/**
 * SEEKERS PER VACANT FOOT: the feet the town's looking firms want of a class
 * (every firm in `e.seekers`, housed or not) over the feet standing empty
 * where they look (the street's rentable less let; the city's housable less
 * occupied before the street has a count). Tight market: many seekers per
 * empty foot, so a suite is shown to several at once. Glut: one party turns
 * up, if any. It used to be vacancy compared with a "normal" vacancy,
 * (norm / vacancy)^0.9 — retired 2026-11-07: there is no vacancy norm,
 * only who is looking and what is empty.
 */
export declare function seekersPerVacantSf(e: Econ, use: BuiltClass): number;
/**
 * HOW MUCH THIS TOWN'S PROPERTY VALUES MOVE, by class: the standard deviation
 * of the twelve-month change in log value, value read as effective rent over
 * the cap rate, over every month of the trailing ten years (overlapping
 * twelve-month windows). Not set: measured, so a town whose rents swing has
 * land that carries more option value, and a calm one less. Undefined until
 * there are two years of the town's own record — no record, no measurement.
 */
export declare const VOL_WINDOW_M = 120;
export declare const VOL_MIN_M = 24;
/**
 * THE TOWN'S OPENING IS NOT MARKET HISTORY (2026-11-12). The game opens on
 * initialised rents and caps, and the first two years are those settling
 * onto what the agents will pay — flats' asking rents halved and recovered
 * inside eighteen months on the standard city. Read as volatility, that put
 * every apartment loan at the 20% floor: a desk believed a single building
 * swings 50% a year. A lender's real record is decades long (the national
 * prior stands in for it), so the tape is read from month 24 on [K: the
 * settling time measured on seed 7919].
 */
export declare const VOL_OPENING_M = 24;
/** `mean`: the trailing mean of the same twelve-month log changes instead — the class's measured drift, what a lender extrapolates (debt.ts deskAdvance). */
export declare function measurePropertyVol(e: Econ, mean?: boolean): Record<BuiltClass, number> | undefined;
/**
 * THE OPENING PRINT IS TAKEN AFTER THE OPENING SURVEYS (playtest 2026-12-09).
 * initEcon records month 0 before newGame runs the street's cap and land
 * surveys (propmarket.ts openingCapSurvey, openingLandSurvey), which move the
 * land index and the office cap. The month-0 row kept the provisional formula
 * level: measured on three seeds, landIdx 2.29 / 2.33 / 2.28 at month 0 against
 * 0.91 / 0.44 / 0.46 a month later, capOffice 8.5 against 7.1 / 10.1. Every
 * "since the start" land figure read -60% to -80% from the first month, and
 * the land desks' volatility read (debt.ts landRiskRead) counted that phantom
 * fall as a real year from month 36 to month ~131. newGame calls this once
 * the opening is settled, so month 0 records the town that actually opened.
 */
export declare function restampOpeningHistory(e: Econ): void;
