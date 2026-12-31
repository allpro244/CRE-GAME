import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, Credit, Econ, GameState, Tenant } from "./types";
export type Comm = "office" | "retail" | "industrial";
/**
 * A FIRM'S HEADS (FORMULA_LEDGER #10): the floor it needs in reference feet
 * (streetRolls.ts `firmHc`: what it took at signing, moved by its staff since)
 * over the feet a worker of its industry takes on its class's floor
 * (industries.ts `sfMix` on market.ts SF_PER_JOB). Its need is those heads
 * times those feet — the same number read the other way. economy.ts and
 * streetRolls.ts read these heads.
 */
export declare function tenantHeads(t: Tenant): number;
export declare const COMM_USES: Comm[];
/**
 * WHAT A MOVE COSTS THE TENANT, $/sf in 2024 money (times the town's cost
 * index), all in: the move itself, cabling, IT and furniture ($15-35/sf in
 * the JLL and Cushman & Wakefield relocation guides, 2019-2024), the new
 * fit-out the landlord's allowance does not cover (office fit-outs run
 * $100-200/sf against allowances of $50-120, CBRE fit-out cost guides), and
 * the weeks of disruption. A shop adds fixtures and the sales lost while it
 * reopens; a shed is racking, power and equipment [S~: the middles of those
 * ranges, summed].
 *
 * Office, summed again (2026-11-10): the move, cabling, IT and furniture
 * $25 (the middle of $15-35) plus the fit-out the allowance does not cover
 * $65 (the middle of $100-200 less the middle of $50-120) is $90; it read
 * $50, which is not the sum of those middles. The weeks of disruption are
 * still left out. At the town's opening face (~$20 office, 2024 money) that
 * is about four and a half years' rent; at a prime CBD's $40-60 the "one to
 * two years' rent" brokers quote [S~].
 */
export declare const MOVE_PSF: Record<Comm, number>;
/** Buildings on a tenant broker's shortlist: a tour book runs five to eight (CBRE / JLL tenant-rep practice) [K]. */
export declare const SHORTLIST = 6;
/**
 * THE REASONS A FIRM MOVES THAT ARE NOT IN ITS BOOKS — a merger, a new partner
 * who hates the commute, a landlord it has fallen out with — as a taste for
 * each building, Gumbel-distributed with this scale against the building's
 * rent (the logit of discrete-choice location models). It sets two things at
 * once, and is calibrated against both (2026-11-09):
 *
 *   HOW HARD A BUILDING'S LETTINGS ANSWER ITS POST. A building chosen with
 *   odds P answers its post with elasticity (post / scale)·(1 - P), about
 *   (1/TASTE)·6/7 with a shortlist of six and the firm's own suite, plus the
 *   broker's tour-book weight (KEEN_POW, zero for office) (`askElasticity`). The record puts the office figure near 4.5, from two
 *   independent facts: (a) US office space on the market takes ~20-25 months
 *   to absorb at ~11% vacancy (CBRE / CoStar availability over trailing
 *   net absorption, 2010s; Cushman & Wakefield months of supply) [S~], and a
 *   landlord trading rent against months dark lets at N/(ε-1) months with
 *   N = 84 (`bestMonthsToLet`), so ε = 1 + 84/22 ≈ 4.8; (b) the Wheaton-Torto
 *   rent adjustment, real office rent growth falling 2-3% a year for each
 *   point of vacancy (Wheaton & Torto 1988; Hendershott 1996) [S], which with
 *   the landlord's step ln(Mbest/M)/ε and M rising with vacancy gives ε ≈ 4-5 (REAL_ECONOMY_PLAN, "Office rents and vacancy", step 9a take 2).
 *   So office TASTE = (6/7)/4.5 ≈ 0.19. It was 0.10, fitted to renewals
 *   alone, which with the broker's price cube (KEEN_POW 3) gave ε ≈ 11.6 —
 *   measured 6-10 in an ask test — 2.5 times the record.
 *
 *   HOW OFTEN A FIRM RENEWS IN PLACE, with moving costs as above and ordinary
 *   landlords: about 55% of expiring office space, 65% of shops and 75% of
 *   sheds (CBRE and JLL lease-expiry studies; Prologis retention) [S~],
 *   measured in test/tenantmarket.mjs. Renewals answer the taste's scale
 *   against the move (a larger scale, more firms find a reason to go). At
 *   0.10 office renewed 78% of expiring space in the test, over the studies'
 *   55%; at 0.19 it renews 65% — the two facts agree in direction, and the
 *   elasticity is the one that sets the number.
 *
 * Shops and sheds keep their renewal fits and the broker's cube (no
 * months-of-supply fact is read for them here) [K: shape parameter, fitted to
 * the facts stated above, not to a vacancy].
 */
export declare const TASTE: Record<Comm, number>;
export declare function searchMonths(k: Comm): number;
/**
 * HOW A BROKER'S TOUR BOOK ANSWERS A POST: a building is drawn onto the
 * shortlist with weight (market rent / post)^KEEN_POW (streetRolls.ts shop).
 * For shops and sheds the cube of the old stale-space weight, unsourced [K];
 * for office nothing — the firm weighs price once, in its own choice (TASTE,
 * where the office figure is calibrated with this at zero).
 */
export declare const KEEN_POW: Record<Comm, number>;
/**
 * HOW A BUILDING'S LETTINGS ANSWER ITS POST, as an elasticity: the tour book
 * (KEEN_POW) and, once toured, the firm's logit choice among the shortlist
 * and its own suite — its taste for each is Gumbel with scale TASTE x the
 * going rent for the address (`ref`: for office the going post, `goingRent`;
 * for shops and sheds the market rent), so a building chosen with odds P
 * answers its post with elasticity (post / scale)·(1 - P), at
 * P = 1 / (SHORTLIST + 1) [D: the engine's own choice rule, nothing fitted
 * here].
 */
export declare function askElasticity(k: Comm, post: number, ref: number): number;
/**
 * THE GOING RENT A FIRM'S TASTE IS SCALED BY, $/sf/yr: the address's market
 * rent times `going`, the town's posts over market rents (streetRolls.ts
 * marketView, office; 1 for shops and sheds).
 *
 * Office TASTE is calibrated as a share of what the firm is shown — the posts
 * — so that ε = (1/TASTE)·6/7 ≈ 4.5 for a building posting at the going rate.
 * Scaled by the market rent alone, which is read from the comps (signed
 * rents, below the posts: a signing lands between the landlord's reservation
 * and its post, `bargain`), the realised ε was (post/mkt)·4.5 = 5.9-6.5 with
 * posts 1.3-1.45 times the comps (seeds 11, 33, 2026-11-10), the best months
 * to let 13-16 not 24, and every office book cut 4-8% a year for as long as
 * it took the comps to follow it down — which they do, since the comps are
 * the posts' own bargains. Office real rent drifted down for a century.
 * Scaled by the going post, a building at the town's rate reads the
 * calibrated ε whatever the bargain takes off it, and the trade answers only
 * months against M* [D].
 */
export declare function goingRent(k: Comm, mkt: number, going?: number): number;
/**
 * THE TRADE'S STEP IS TAKEN WHOLE, OVER THE YEAR AN OPINION OF RENT TAKES TO
 * REFRESH (COMPS_M) (2026-11-19). It was multiplied by 0.378, read as "rents
 * close 0.378 of the gap to equilibrium a year" from Englund, Gunnelin,
 * Hendershott & Söderberg 2005 (NBER WP 11345, Table 5, basic model). That
 * table's rent equation (their 10') has two separate terms:
 *     dlnR = ... − 1.9742·v(t−1) − 0.3780·ε(t−1) ...
 * rent falls 1.97% a year for each point of last year's vacancy, AND closes
 * 0.378 of ε, the gap between rent and its long-run equilibrium level (their
 * equation 5, on employment and stock). The trade's step is the vacancy term
 * — months to let are the vacancy over the lettings — not ε, so the 0.378
 * damped the wrong quantity: the vacancy response came out a fifth of the
 * table's own. Measured, seeds 31337 / 12007 / 4000, years 1-16, real
 * effective office rent a year against last year's vacancy:
 *     with 0.378   −0.43% a point; −5.8% a year at 22-35% vacancy
 *     without      −1.08% a point; −13.1% a year at 22-40% vacancy
 * against −1.97 (Englund), −2 to −3 (Wheaton & Torto 1988) and −18.6% a year
 * in Houston 1983-87 (CUT_DEEP). With the damping a glut kept rents over
 * what a new building needs for a decade, the developers kept building into
 * it (seed 4000: 5% of the office stock committed a year at 19-23% vacancy,
 * years 4-7) and vacancy stood over 20% for 12-15 years; without it the same
 * towns are back to 11-12% in 8-10, inside the paper's "5-10 years for the
 * market to adjust to a shock". The other way too: under 5% vacancy rents
 * now rise 13% a year real where they rose 4%, and a town that opens tight
 * builds a bigger first wave (seed 31337: stock +42% by year 12, was +33%).
 * The 0.378 on ε has no counterpart here: no agent computes a long-run
 * equilibrium rent.
 */
/** The months to let at which a cut gains in months dark what it gives up in rent: N / (ε - 1). */
export declare function bestMonthsToLet(eps: number, termM?: number): number;
/**
 * THIS POST'S MONTHS TO LET, from the market's. The market's clock
 * (`monthsToLet`: the town's vacant feet over its lettings) is the clock of a
 * building posting what the town posts (`ref`, the going rent). A post above
 * it is shortlisted less (KEEN_POW) and, once toured, chosen less by the
 * firm's logit (TASTE, SHORTLIST), so its months to let are the market's times
 * exp of the same choice `askElasticity` differentiates: d ln M / d ln post
 * is ε exactly. No new constant: the shape is the tenant's choice rule.
 */
export declare function postMonthsToLet(k: Comm, post: number, ref: number, monthsToLet: number): number;
/**
 * The log step that would bring a post's months to let to the best:
 * ln(Mbest / M) / ε, with M THIS POST's months to let (postMonthsToLet).
 *
 * IT READ THE MARKET'S CLOCK AS THE POST'S (fixed 2026-12-10, playtest O1).
 * The step then did not depend on where the post sat against the town's (only
 * ε moved, and that never turns it round), so whenever the town let faster
 * than the best months every book with space kept raising, however far over
 * the going rent it already was: a ratchet with no level. Street books let in
 * a couple of months and were reset by their lettings; a new 12-floor office
 * (seed 7919, delivered m46, 48K sf) is dark for years, and its post went
 * 1.00x to 1.37x its market in eight months while the street's books with
 * space sat at 1.08-1.19x, it drew no tour for six months, and it was 45% let
 * after three years while its appraisal (fair share at the market's clock)
 * marked it near full. Read at its own post, a book over the going rent lets
 * slower than the market and the step turns down, so each book heads for the
 * level at which its own months to let are the best (about 8% over the going
 * rent at a 16-month market), and the town's level still moves with the
 * market's clock as before.
 */
export declare function darkCostStep(k: Comm, post: number, ref: number, monthsToLet: number, darkM?: number): number;
/** A landlord's book on one kind of space in one building. */
export interface LandlordAsk {
    /** asking (face) rent, $/sf/yr */
    a: number;
    /** the package it posts: free rent and fit-out as a share of the face over the term */
    c: number;
    /** months it expects a vacancy to take to let, learned from its lettings (shops and sheds; office reads the market's clock) */
    t: number;
    /** month the ask was last reviewed */
    m: number;
}
/** The town's package now, from the comps: what separates face from effective. */
export declare function compsPackage(e: Econ, k: Comm): number;
/** What the comps say this building's space rents for, face: the read-out market rent times the face-over-effective of the read-out. */
export declare function compsFace(e: Econ, mkt: number, k: Comm): number;
/** A landlord's book, opened at the comps when it has none (or a fresh opening). */
export declare function askOf(book: Partial<Record<Comm, LandlordAsk>>, k: Comm, e: Econ, mkt: number, _vacNow: number, m: number): LandlordAsk;
/**
 * What the landlord posts, effective: the face less the package. A sitting
 * tenant is offered the same face a new one would be — its landlord's ask.
 *
 * It was offered the face no higher than the comps, "renewal at market". But
 * the comps are the leases that signed on space that was empty, and in a tight
 * market there is little of that: the market for a full building is what its
 * landlord can get, and the tenant's say in it is its options — the runner-up
 * on its broker's shortlist and the cost of moving (`bargain`). Capped at the
 * comps, a full building's ask, which passes its costs through and rises when
 * a tenant has nowhere else to go, never reached a renewal, and the comps
 * themselves were the only way a renewal could move (measured: office rents
 * -24% and sheds -29% against the old rule at LOWER vacancy, 6.9% and 7.0%).
 * A landlord that asks more than its tenant's options are worth loses the
 * tenant at the roll, which is the discipline the cap was standing in for.
 */
export declare function postedEff(L: LandlordAsk, _e: Econ, _k: Comm, _mkt: number, _sitting: boolean): number;
/**
 * ONE MONTH OF A LANDLORD'S BOOK on one kind of space: its costs passed
 * through (the town's CPI over the year — the others' posts it prices
 * against move with it), the month-dark trade (above) and, for space it has
 * to let, its own evidence against the comps.
 *
 * `monthsToLet` is the market's clock (proforma.ts leaseUpMonthsOf for a
 * standing building: space on offer over lettings a month). `going` is the
 * town's posts over market rents (`goingRent`), which the tenants' taste and
 * so the trade's ε are scaled by.
 */
export declare function reviewAsk(L: LandlordAsk, e: Econ, k: Comm, mkt: number, opts: {
    m: number;
    monthsToLet: number;
    darkM?: number;
    stressed: boolean;
    infl12: number;
    holdFace?: boolean;
    going?: number;
}): void;
/**
 * The landlord learns from a letting: let faster than the market's months to
 * let say space takes at fair share, it gave too much (the package back
 * first, then the face up), in proportion to the share of what it had to let
 * that went (`share`: 1 when the letting fills it, or when a sitting tenant
 * with nowhere else to go renews). Its yardstick was its own learned patience
 * floored at an ordinary market's months on market (MONTHS_ON_MARKET, the last
 * norm, deleted 2026-11-09); it is now the market's clock.
 */
export declare function noteLetting(L: LandlordAsk, k: Comm, tom: number, share: number, _monthsToLet: number, holdFace?: boolean): void;
/**
 * WHAT THE LANDLORD WILL GO TO for a tenant with somewhere else to go: the
 * rent r now that is worth as much to it as waiting W months for a tenant at
 * its post p — W the months to let (the market's clock for office, its own
 * learned patience for shops and sheds; plus the make-ready when the tenant
 * would leave a suite it is sitting in) — and less again when it needs the
 * cash.
 *
 * THE SUITE RE-LETS EITHER WAY (2026-12-08). Signing now moves the whole
 * cycle of lettings forward by W months; it does not save the next vacancy,
 * which comes when this lease ends whoever signs it. So with V the worth of
 * the suite empty at the post, V = δ^W (p·A_N + δ^N V), and signing r now
 * is worth r·A_N + δ^N V; equal at
 *     r = p · δ^W (1 - δ^N) / (1 - δ^(N+W)),
 * N the term, A_N its annuity, δ the month's discount at the class's cap
 * rate (a level rent discounted at the cap rate is a growing one at the cap
 * rate plus growth, the appraisal's own identity: value.ts termAndReversion,
 * r = yAll + growth). Undiscounted it is p·N/(N+W), the share of the cycle a
 * suite earns that the pricing rule above already reads. It was
 * p·(1 - W/N) floored at 0.4: the vacancy charged against this lease alone,
 * as if the suite stood empty for good after it. That is close on a long
 * lease and far too low on a short one — a 3-year lease with 18 months to
 * let came to 0.50 of the post against 0.66 here, and the floor bound at
 * W >= 0.6 N. [D: a definition; the cap rate is the engine's own.]
 */
export declare function reservation(L: LandlordAsk, k: Comm, post: number, termM: number, sitting: boolean, stressed: boolean, monthsToLet: number, e: Pick<Econ, "capRate">): number;
/** A point in metres (local projection of a parcel's centroid). */
export declare function posOf(rec: Pick<ParcelRecord, "centroid">): [number, number] | null;
/**
 * EACH FIRM'S PLACES THAT MATTER, this month: the buildings of the firms it
 * trades with by name (economy.ts links), the homes of its people who live on
 * the island (the household register), and — for a firm with fewer named
 * relationships than usual — the centre of its industry's customers. Each
 * point carries the hours a year a metre of distance to it costs the firm.
 */
export interface LocCtx {
    m: number;
    /** fid -> [x, y, hoursPerMetreYr, kind(0 link,1 worker,2 customers)] flattened */
    pts: Map<number, number[]>;
    /** each housed firm's position */
    at: Map<number, [number, number]>;
    /** each firm's industry */
    ind: Map<number, number>;
}
/** Drop the month's location context as the month ends (sim.ts tickMonth; see locCtx). */
export declare function forgetLocCtx(s: GameState): void;
/**
 * The month's location context, built once a month per state. `memo` false
 * builds it without leaving it behind — for a read that must change nothing
 * (a valuation), since which moment of the month the context is first built
 * at is otherwise part of what the month does. It does NOT refuse a context
 * already left: a `memo` false read inside the tick reuses the one the
 * month's own builders (tickFirms, the leasing desk's view) wrote earlier in
 * that month. That context is of the half-finished month, so it is dropped
 * as the month closes (sim.ts tickMonth, forgetLocCtx), and a read after the
 * month builds it from the month as it ended, as a fresh instance does.
 */
export declare function locCtx(s: GameState, recOf: (bbl: string) => ParcelRecord | null | undefined, memo?: boolean): LocCtx;
/** A firm's cost of an hour of its people's time: its payroll over its heads (its own books), else its trade's share of sales at the town's reference. */
export declare function hourCost(t: Tenant): number;
/** Hours-weighted distance cost a year ($) of a firm at a point; and the mean metres to its named partners / customers' centre (for the record). */
export declare function placeCost(pts: number[] | undefined, p: [number, number] | null, hour: number): {
    cost: number;
    dLink: number;
    dWork: number;
};
/** One option on a firm's shortlist, valued per foot a year. */
export interface Option {
    bbl: string;
    /** feet it would take here */
    take: number;
    /** the building's market rent (effective, read-out), and a shop's walk-ins on it (`footFactor`) */
    mkt: number;
    ff: number;
    /** the landlord's ask (face), what it posts after its package (effective), and what it would go to */
    ask: number;
    post: number;
    res: number;
    /** what the space is worth to this firm, $/sf/yr, before rent */
    worth: number;
    /** moving cost, $/sf/yr over the term */
    move: number;
    /** worth less the posted rent less moving, plus the firm's taste for it: what the firm ranks on */
    joint: number;
    /** metres to its partners / its people from here */
    dLink: number;
    dWork: number;
    /** the current building (a renewal) */
    stay?: boolean;
    /** one of the player's buildings: the firm tours it and the player's desk decides (leasing.ts) */
    player?: boolean;
    /** the firm's standard Gumbel taste for this option (TASTE scales it) */
    u?: number;
    /**
     * THE PARTS OF `worth` AND `joint` (the player's options only, for the
     * letter's tourRead): its trade's capacity (rentCapacity), its quality fit
     * (bands.ts), its people's and partners' time per foot (placeCost), the
     * running costs here against the town's typical (`exp`, + is cheaper here)
     * and its taste in $/sf (TASTE x going x u). worth = mkt x cap x fit x ff - dist.
     */
    parts?: {
        cap: number;
        fit: number;
        dist: number;
        exp: number;
        taste: number;
    };
}
/** A Gumbel draw (the logit taste). */
export declare function gumbel(u: number): number;
/**
 * WHAT A BUILDING IS WORTH TO A FIRM, $/sf/yr: its market rent (the read-out
 * of what deals sign at, for its address, plate, quality and condition) times
 * how well it fits the quality this firm shops for (bands.ts: a firm
 * stretching up offers under, one settling down pays over), plus — for a shop
 * — how the people within a walk of it now compare with the town's (the trips
 * that make a shop's sales: streetRolls CATCHMENT), less what being there
 * costs it in its people's and partners' time.
 */
export declare function worthOf(t: Tenant, k: Comm, mkt: number, sc: number, take: number, distCostYr: number, footRel?: number, capacity?: number): number;
/**
 * A SHOP'S WALK-INS against what its address's rent already charges for, as a
 * multiple of what the space is worth: half the trade is the walking
 * catchment (streetRolls.ts CATCHMENT), so sales — and what a shop can pay —
 * move with the square root of its walk-ins [K: the same elasticity]. Read
 * the same way when a comp is normalised (`recordLease`), so a good corner's
 * rent is the corner's, not the town's.
 */
export declare function footFactor(k: Comm, footRel?: number): number;
/**
 * Moving cost, $/sf/yr over the term. An office firm pays its move up front
 * and has the term to earn it back, so it spreads the cost as a loan would:
 * the level payment at what it borrows at (its books' rate, tenantBooks.ts
 * `fin.fixed`: the long rate plus its trade's and grade's spread; with no
 * books yet, the long rate) [D: the annuity, no new number]. Spread without
 * interest it read 30-60% light over the 7-14-year office terms. Shops and
 * sheds keep the straight line until their move costs are re-read.
 */
export declare function moveCostPsfYr(e: Econ, k: Comm, termM: number, firm?: Tenant): number;
/**
 * THE BARGAIN. The firm takes the building it ranks first, at its posted
 * rent — unless the runner-up's landlord is hungrier: the firm can walk to
 * the runner-up and have it go to its own reservation, so the chosen landlord
 * must leave the firm at least as well off as that, and the two split what is
 * left (a Nash bargain with an outside option). So a firm with a close second
 * at a landlord that needs the tenant more gets the rent cut; a firm with
 * nowhere else to go pays what is posted. Never under the chosen landlord's
 * own reservation, never over its post.
 */
export declare function bargain(best: DealSide, second: DealSide | undefined): number;
/** What `bargain` and `dealEff` read off an option: the landlord's post and reservation, effective, and the firm's surplus there at the post. */
export type DealSide = Pick<Option, "post" | "joint" | "res">;
/**
 * THE MOST A FIRM PAYS FOR THE SPACE IT CHOSE, effective $/sf a year: the rent
 * at which it is as well off as at its runner-up gone to that landlord's
 * reservation (`bargain`'s ceiling), or, with no runner-up, as with no space
 * this month (its surplus at zero: post + joint). A firm writing a letter on
 * the player's suite holds this as its reservation (leasing.ts resNE).
 */
export declare function firmWalkAway(best: DealSide, second: DealSide | undefined): number;
/**
 * WHERE A FIRM SIGNS WITH THE LANDLORD IT CHOSE, effective $/sf a year: the
 * bargain between its first choice and its runner-up, never above the most it
 * would pay there (post + joint, its surplus at zero), nor below what that
 * landlord will take (`res`). The street signs here (streetRolls.ts, an
 * uncontested suite) and a letter on the player's suite opens here
 * (leasing.ts, a tour carries the firm's option and its runner-up).
 */
export declare function dealEff(best: DealSide, second: DealSide | undefined): number;
/**
 * THE MOST A FIRM WILL OFFER FOR AN OPTION when other firms want the same
 * space: the rent at which it is no better off here than at its runner-up at
 * the runner-up's post — or, with no runner-up worth having, than with no
 * space this month (it keeps looking: worth 0 to it) — so its ceiling is the
 * post plus how much more it likes this suite than its next-best thing. Never
 * under what it would bargain to anyway (`bargain`). The counterpart of
 * `bargain`'s outside option, from the tenant's side; nothing new is assumed.
 */
export declare function bidCeiling(best: Option, alt: Option | undefined, offer: number): number;
/**
 * COMPETING PROPOSALS. Several firms that toured the same space each put in a
 * proposal; the landlord takes the best and runs a "best and final" round, so
 * the firm it signs pays what it bargained (`offer`) or, when it beat a firm
 * the landlord had to turn away, enough to beat that firm's best — never more
 * than its own ceiling. That is an English auction's price: the winner pays
 * the loser's ceiling (Vickrey 1961; in leasing, the "multiple offers" market
 * brokers report in tight markets, where face rents rise and concessions
 * burn off — CBRE / JLL / Cushman tenant-rep commentary 2021-22 on industrial
 * and 2014-15 on Manhattan retail).
 */
export declare function contestPrice(offer: number, ceiling: number, turnedDown: number): number;
/**
 * THE LANDLORD LEARNS FROM THE OFFERS IT TURNED DOWN. A landlord that had to
 * turn firms away has seen what its space fetches: the deal it just signed,
 * which beat them. When that is above what it posts, its next suite is posted
 * there — the package taken back first (a landlord with several proposals
 * stops offering free rent and fit-out), then the face raised to it. This is
 * the price the contest set, not a step: no gain is chosen. In the opening's
 * years the face holds, as in `noteLetting`.
 */
export declare function noteContest(L: LandlordAsk, cleared: number, holdFace?: boolean): void;
/**
 * THE MOST FREE RENT A LEASE CARRIES, months per year of term. Free rent is
 * the part of a package a landlord gives as months without rent; past a
 * point it stops giving months and takes the face down instead (a tenant's
 * lender, the landlord's lender and the next buyer all read the face, and a
 * lease that pays nothing for a third of its term is not one a landlord
 * writes). The glut convention is about a month per lease year, rising to a
 * month and a half at the worst:
 *   office      1.6 [S~: test/concessions.mjs A1 glut band 1.0-1.6 (CBRE /
 *               Cushman / JLL 2005-19 averages); NGKF "State of US Office
 *               Leasing Concessions" 0.43 months/yr in 2008 rising to 0.75
 *               in 2016 on 5yr+ class A; CBRE new-office free rent averaged
 *               9.6 months in 2023, the record, about 1.0-1.3 a year on its
 *               7-10-year terms; PKG_MAX's own source, 15-20 months on a
 *               ten-year lease in a glut]
 *   industrial  1.0 [S~: Avison Young Chicago industrial, free rent ~6.9% of
 *               term near the pre-COVID peak (~0.83 months/yr); Atlanta
 *               brokers 1-3 months on 5-7-year deals in a tenant's market
 *               (Bisnow 2025)]
 *   retail      1.0 [S~: no retail-specific survey found; the industrial
 *               figure is reused by reference — a small-bay shop lease and a
 *               shed lease are both landlord-shell net deals]
 * Slack enters through the deal, not here: how deep the package is comes
 * from the landlord's months dark (`reviewAsk`) and the bargain between its
 * reservation and its post. This is only the split of that package between
 * months and face. A ceiling indexed to the concession dial was rejected: the
 * dial is read off comps whose face this rule sets, which is circular.
 */
export declare const FREE_MAX_YR: Record<Comm, number>;
/** The most free months a lease of `termM` months carries (FREE_MAX_YR, whole months); Infinity for a use with no ceiling (flats are not leased this way). */
export declare function freeCeilM(termM: number, k: string): number;
/**
 * A LEASE'S SHAPE: the face and the free months that take a face rent to the
 * effective rent the deal struck, over its term. The landlord writes its face
 * (`face0`, its post, or the deal's own rent where that is above it) and the
 * gap to what the tenant pays effective (`eff`, plus the fit-out it is given,
 * `tiPerYr` $/sf a year) is the package. The package goes on as free months
 * up to the ceiling (FREE_MAX_YR); past it, the free months stop at the
 * ceiling and the face comes down until the lease nets the same effective
 * rent: face × (1 - free/term) = eff + tiPerYr. So the money over the term
 * is the deal's, only its timing moves. A package inside the ceiling is the
 * old rule exactly (free months the rounded share of the term). One rule for
 * the street's signings, its renewals, and the player's letters (letterTerms).
 * It was all free months, bounded only by the term: a 45-month office letter
 * at half the post carried 29 months free, and street office leases a median
 * 3.0 months a year (25% of term), twice the glut band.
 */
/**
 * ...A RENEWAL'S FREE RENT IS A FRACTION OF A NEW LEASE'S (owner, 2026-12-02:
 * "concessions on renewal in regards to TI and free rent should be much less
 * than a new direct lease"). A new tenant's free months pay for the months it
 * holds a lease on space it is moving into and fitting out; a sitting tenant
 * moves nothing and fits out only what it refreshes. So a renewal's ceiling is
 * the new lease's times the share of a fit-out the renewal refreshes
 * (`freeShare`: leasing.ts renewalRefreshShare, 0.15 for a recent fit-out
 * rising to 0.5 at a decade, the same share its allowance takes), and the rest
 * of the package comes off the face. 1 for a new lease.
 */
export declare function leaseShape(face0: number, eff: number, tiPerYr: number, termM: number, k: string, freeShare?: number): {
    face: number;
    freeM: number;
};
/**
 * THE SHARE OF A LEASE'S MONTHS THAT PAY RENT. Free rent runs before the term
 * and lengthens the lease (owner, 2026-12-01, PR #902: a five-year lease with
 * five months free runs 65 months and pays 60), so a face rent nets
 * face x term / (term + free) over the lease. Every effective rent reads this
 * one share; they all still read the old 1 - free / term (the free months
 * inside the term), which netted the landlord more than the deal it priced
 * and put the comps under what was signed (RENT_COLLAPSE_HANDOFF.md).
 * [D: a definition.]
 */
export declare function paidShare(termM: number, freeM: number): number;
/**
 * A LEASE SIGNED, AS A COMP: its face and effective rent in index dollars (its
 * rent over its building's market rent, times the effective index the month it
 * signed), its building's quality band and the band's swing then, and its feet.
 */
export interface Comp {
    m: number;
    f: number;
    e: number;
    b: number;
    nb: number;
    sf: number;
    r?: 1; /** its address's band (`locScoreOf` / 10), for the location swing (bands.ts) */
    lb?: number;
    /** The log of its place's worth over the use's average place, where the use's climb is read (bands.rs `read_climb`). */
    g?: number;
}
/** How far back a signed lease counts as a comp, months. [K: judgement, no source found — no published standard look-back for commercial lease comps was found.] */
export declare const COMP_WINDOW_M = 6;
/** COMP_WINDOW_M under a name of its own: plans.ts exports another, and the bundle (tools/rs-tables.mjs) keeps neither. */
export declare const RENT_COMP_WINDOW_M = 6;
/** Record a commercial lease (the street's, a renewal, or the player's). */
export declare function recordLease(e: Econ, k: BuiltClass, m: number, face: number, eff: number, mkt: number, sf: number, band: number, bandRent: number, renewal?: boolean, locBand?: number): void;
/**
 * THE TOWN'S RENT, READ OFF ITS LEASES: the asking (face) and effective rent
 * indices are the square-foot-weighted means of the comps of the last six
 * months, each normalised to an ordinary building (its address, plate,
 * quality and condition taken out). The concession level is what separates
 * them. Null when nothing has signed in the window — the index then stands.
 */
export declare function readOut(e: Econ, k: Comm, m: number): {
    face: number;
    eff: number;
    conc: number;
    sf: number;
    n: number;
} | null;
/** New leases in the window below which renewals count in the read-out too [K]. */
export declare const MIN_NEW = 3;
/**
 * THE MONTH'S RENT, READ THE WAY AN APPRAISER READS A THIN MARKET (2026-11-12).
 * `readOut` replaced the index with the six-month mean of the comps, each
 * stated against the index the day it signed — so one window's error became
 * the next window's yardstick and compounded like a random walk, and a market
 * with few, large leases was the mean of a handful: office had 18 new leases
 * in six months, the largest 23% of the feet and the top three 49%, their
 * rents 28% apart, and its effective rent swung 19-25% a year over 50 years
 * (retail, 57 leases, 3-6%). A filtered estimate instead (the cap read's own
 * method, propmarket.ts capIndex): each month's signings move the index by
 * how much evidence they are — the gain K = P / (P + R/n), with R the
 * comps' own dispersion (measured, the window's log spread), n the month's
 * leases, and P the index's uncertainty, which grows between deals by the
 * rent's own month of variance. Few noisy deals move it a little; many
 * consistent ones move it most of the way. Every lease counts once, as one
 * deal. Returns null when nothing signed this month (the index stands).
 */
export declare function filteredReadOut(e: Econ, k: Comm, m: number): {
    face: number;
    eff: number;
    conc: number;
    sf: number;
    n: number;
} | null;
/**
 * A month of the effective rent's own variance, in logs: annual effective-rent
 * growth on US commercial space runs a standard deviation of ~6% a year
 * [S~: CBRE / CoStar effective-rent series, 2000-2024; NCREIF NOI growth
 * ~5-7%] — the prior on how far the market can move between deals.
 */
export declare const RENT_Q: number;
/**
 * EACH QUALITY BAND'S RENT, FILTERED (2026-12-04): `filteredReadOut`'s method
 * one level down. A band's swing (`prev`, what it stands at) moves toward
 * what this month's new leases in the band signed at — the swing taken back
 * out (`nb`), over the effective index — by the gain K = P / (P + R/n): R
 * the class's comps' own log dispersion over the window, n the band's
 * leases this month, P the band read's uncertainty, which grows between
 * deals by the rent's month of variance (RENT_Q). Renewals count only where
 * the band had no new lease. Undefined for a band with no deal this month:
 * it keeps its swing. No new parameter — the class read's R and Q.
 */
export declare function filteredBandReadOut(e: Econ, k: Comm, m: number, nBands: number, prev: number[], opt?: {
    key?: (c: Comp) => number | undefined;
    off?: (c: Comp) => number;
    P?: "bP" | "lP";
}): (number | undefined)[];
/**
 * EACH QUALITY BAND'S RENT AGAINST THE CLASS, read off the same comps: a band
 * with deals reads what they signed at with the band's own swing taken back
 * out (`nb`), over the effective index. Bands without a deal in the window
 * keep what they had.
 */
export declare function bandReadOut(e: Econ, k: Comm, nBands: number): (number | undefined)[];
/**
 * A FIRM'S COVENANT IS MOSTLY ITS SIZE. An investment-grade name sells to
 * thousands of customers in several lines; a small unrated shop to a handful
 * (tenantBooks.ts Z_GRADE: sales volatility falls steeply with size — Comin &
 * Philippon 2005; Davis et al. 2006). On the street the largest firms hold
 * about 30% of a class's let space as investment-grade names, the next 45% are
 * mid-market and the smallest 25% weak (tenantBooks.ts STREET_GRADE_SF). So a
 * firm's grade is where its floor sits in the class's requirement
 * distribution (plates.ts SIZE_DIST, log-normal): above the size whose
 * larger firms hold 30% of the feet it is a grade-2 name, above the size
 * whose larger firms hold 75% a grade-1 [D: ln x = mu + sigma (sigma + z),
 * z = 0.524 and -0.674]. This replaced a draw on the building's score.
 */
export declare function creditOfSize(k: Comm, sf: number): Credit;
declare const fmtPct: (x: number) => string;
/** "moved to 40 Water St · rent −18% · 600 m closer to clients" */
export declare function movedLine(to: string, rentCh: number, dLinkOld: number, dLinkNew: number, dWorkOld: number, dWorkNew: number): string;
export { fmtPct };
