import type { ParcelTable, ParcelRecord } from "@/data/types";
import type { BuiltClass, Econ, GameState, Holding, Tenant } from "./types";
import { type LandlordAsk } from "./tenantMarket";
export interface StreetRoll {
    t: Tenant[];
    /** Month each use's empty space came on the market, if it has any. */
    vac?: Partial<Record<BuiltClass, number>>;
    /** The feet of each use on the market when its age (`vac`) was last brought up to date. */
    vsf?: Partial<Record<BuiltClass, number>>;
    /** Space handed back and being made ready — not yet showable. */
    ready?: {
        use: BuiltClass;
        sf: number;
        readyM: number;
    }[];
    /** The landlord's asking rent and what it has learned, by use (tenantMarket.ts). */
    ask?: Partial<Record<Comm, LandlordAsk>>;
    /** A listing exclusive its owner (a firm) has signed: the space reaches every shop at once (leasing.ts reachOf), and each new letting pays the house its points (rivals.ts tickFirmBrokers). */
    broker?: true;
}
type Comm = "office" | "retail" | "industrial";
/** A firm looking for space. Housed movers stay in their roll (`from`) until they sign. */
export interface Seeker {
    fid: number;
    use: Comm;
    /** sf it wants */
    want: number;
    since: number;
    why: "new" | "grow" | "move" | "trade";
    /** the street building it holds over in while it looks */
    from?: string;
    /** an unhoused firm: the firm itself */
    t?: Tenant;
    /** the month a player's building last toured it — it is in talks there */
    tourM?: number;
    /** the player's building it left, if it came from one */
    fromPlayer?: string;
    /** what it paid where it was, for the line its move writes */
    was?: {
        rent: number;
    };
    /** the cause-ledger event of its going to market */
    whyId?: number;
    /** a sitting firm that outgrew its suite mid-lease and went looking (it can give up and stay) */
    midLease?: boolean;
}
/** Of the sheds' leases that end, the share whose tenants relocate within the region rather than renew. */
export declare const SHED_MOVE = 0.3;
/**
 * WHICH WORK A NEW FIRM IS FORMED FOR (ONE ECONOMY step 2): an industry with
 * room on this floor, by the size of its gap, and a trade on the street that
 * does that work (industries.ts TRADE_TO_INDUSTRY, by US employment); any
 * office trade for a headquarters (a shed mover: by the off-map firms' heads).
 * With no gap anywhere (the opening's fill,
 * a region with no off-map heads), the trade the street would have drawn. Two draws
 * either way.
 */
export declare function formFor(s: GameState, k: Comm, gap: Float64Array): {
    sector: Tenant["sector"];
    ind?: number;
};
/** The space this firm needs now: its heads, at its industry's feet a worker (tenantMarket.ts `tenantHeads`) — the floor it signed for, moved by its staff since. */
export declare function firmNeed(s: GameState, t: Tenant): number;
/**
 * ONE MONTH OF A FIRM'S HEADCOUNT — THE SAME RULE IN EVERY BUILDING
 * (2026-12-08). The street's firms (tickFirms below) and the player's tenants
 * (leasing.ts) staff by this one rule. The player's tenants had their own:
 * staff x (1 + 1.6 x the trade's momentum + a draw of +-0.4%) a month, held
 * in [0.4, 2.6]. Momentum is a growth-against-trend clock in units of its
 * own, up to 5% a month, so a firm in the player's building swung three to
 * four times its industry's employment: measured, seed 11, logistics tenants
 * -42% with the industry -14% over eight years, apparel -37% against -10% at
 * year four, law +36% against +9%. Sales follow staff (tenantBooks.ts), so a
 * trade that softened a little failed the player's tenants while the same
 * firms across the street hardly noticed. `c` is the building's walking
 * catchment's share of the town (shops only); returns the firm's change in
 * its own fortune this month, which the street's month averages by trade.
 *
 * How a firm's staff answers its own run of sales (`fz` below): heads move by
 * exp(0.7 x its sales surprise against its trade's) — the same 0.7 in the
 * trade's mean (`dzBar`, tickFirms), or the luck does not net out.
 * LUCK NETS OUT IN HEADS, NOT IN LOGS (2026-12-11). The trade's mean surprise
 * (`dzBar`) was the heads-weighted mean of the surprises, so the luck summed
 * to zero in logs; but heads move by exp() of it, and the mean of exp(x) over
 * an x with mean zero is over one (Jensen). Every month the town's firms
 * hired about a quarter of the surprises' variance more heads than their
 * trades employ. Measured, town 0 seed 31: in the opening's twelve years,
 * an economy held still, office staff rose 13% and office occupancy ran
 * from its 95.3% target to 97.9%, so the game opened on 2.1% office vacancy
 * and office rents rose for a decade while the space worked off. `dzBar` is
 * now the surprise at which the heads-weighted mean of exp(0.7 x)
 * is one: what one firm wins from its rivals, another loses, in heads.
 */
export declare function staffMonth(s: GameState, t: Tenant, k: BuiltClass, c?: number, indOf?: Map<number, number>): number;
export declare function catchShareOf(s: GameState, parcels: ParcelTable, bbl: string): number | undefined;
/** Buildings join and leave the street. */
export declare function syncStreetRolls(s: GameState, parcels: ParcelTable, bbls: string[]): void;
/**
 * The town's firms live a month — see the head of this file. Run before the
 * city's space market (market.ts reads `streetSpace`).
 */
export declare function tickStreetRolls(s: GameState, parcels: ParcelTable): void;
/**
 * WHAT A FIRM TOURING ONE OF THE PLAYER'S FLOORS OFFERS (ONE ECONOMY step 4).
 * The firm weighs the player's space against its broker's shortlist on the
 * street — what each is worth to it (tenantMarket.ts worthOf: the market rent
 * for the address, its fit with the quality the firm shops for, its distance
 * from the firm's partners and people, a shop's walk-ins) and what each
 * landlord posts. It offers the player's posted rent when the player's space
 * is the better deal, and otherwise the most it can pay and still do as well
 * as on the street — where the runner-up's landlord would go to its own
 * reservation. A firm with nowhere else to go offers the posted rent.
 *
 * `postEff` is what the player posts, effective (face less the market's
 * package); returns the offer over it (at most 1), and the street building it
 * was weighed against. This replaced a coin flip: three letters in ten offered
 * 68-86% of the ask and the rest 90-110%, whoever the tenant was.
 */
/**
 * HOW MUCH OF THE GAP A FIRM HOLDS BACK IN ITS FIRST LETTER (see
 * offerForPlayer): its time in hand P — a sitting tenant's months to its lease
 * end, a firm looking an ordinary search (searchMonths) less the months it has
 * looked — against a search's months M, as P / (P + M). One rule for every
 * letter: a tour's (leasing.ts, tourOpen), a renewal's and an expansion's.
 */
export declare function holdBack(s: GameState, firm: Tenant, k: Comm, sitting: boolean): {
    patience: number;
    share: number;
};
export declare function offerForPlayer(s: GameState, parcels: ParcelTable, firm: Tenant, use: BuiltClass, sf: number, rec: ParcelRecord, score: number, mktHere: number, postEff: number, termM: number, sitting?: boolean): {
    bid: number;
    alt?: string;
    res?: number;
    patienceM?: number;
};
/**
 * THE ODDS A FIRM STAYS IN ONE OF THE PLAYER'S BUILDINGS AT ITS LEASE'S END,
 * from the same comparison a street firm makes when it shops its renewal
 * (`tickFirms`): the space it sits in at what the player posts, against every
 * street building its broker could show it — each at what its landlord posts,
 * what it is worth to this firm (its address, its fit, its distance from the
 * firm's partners and people, a shop's walk-ins) and the cost of the move.
 *
 * In expectation, so that it draws nothing: the firm's taste for each
 * building is the same Gumbel the street draws (TASTE), which makes the
 * choice a logit, and the broker's shortlist of SHORTLIST is each building's
 * chance of being on it (its weight in the draw, `shop`). So the odds are
 * 1 / (1 + Σ_j π_j exp((V_j - V_stay) / σ)), with V the firm's worth less the
 * posted rent less the move and σ the taste's scale at its own address.
 *
 * Reads the street as it stands and writes nothing: no landlord's book is
 * opened (a building without one posts the comps), and the location context is
 * built for this read alone. Read by `renewalIntent`, which a valuation calls.
 */
export declare function stayOdds(s: GameState, parcels: ParcelTable, firm: Tenant, use: BuiltClass, sf: number, rec: ParcelRecord, score: number, mktHere: number, postEff: number, termM: number): StayOdds;
/**
 * THE MONTH'S VIEWS DIE WITH THE MONTH (2026-11-28). STAY_VIEW and DESK_VIEW
 * are keyed on the state object, and the tick mutates that one object in
 * place for the whole month (sim.ts tickMonth). A view first built by a
 * read partway through the tick (a loan test, the net-worth history) is a
 * view of the half-finished month, and it stayed on the returned state: every
 * read after the month in the instance that ran it reused it, while a fresh
 * instance (the page's thread, a reloaded save) built it from the month as it
 * ended — seed 12007, m4, one deed marked $4,929,162 against $4,929,140
 * (test/memo-purity.mjs). They are dropped as the month closes (sim.ts
 * tickMonth). This cannot change a tick: the next one starts a new month on a
 * clone (a new key) or on the same copy, where a view keyed to the old month
 * is rebuilt anyway.
 */
export declare function forgetStreetViews(s: GameState): void;
/** The odds a firm stays, and the street building it would most likely go to (its bbl and address). */
export interface StayOdds {
    p: number;
    alt?: string;
    altAt?: string;
}
/** The firms in town looking for space of this use right now, and the feet they need between them. */
export declare function lookingFor(s: GameState, use: BuiltClass): {
    firms: number;
    sf: number;
};
/** Who of the firms looking could take one of the player's empty legs, and why the rest do not (`leaseOutlook`). */
export interface LeaseOutlook {
    /** every firm in town looking for this kind of space (`lookingFor`) */
    looking: number;
    /** of them, the ones whose need this space can hold: what the broker shows them (`shop`, REQ_FIT) */
    fit: number;
    /** of those, how many would sign here rather than nothing at the least this landlord takes: the sum of each firm's chance over its taste */
    would: number;
    /** medians over the firms that fit, $/sf/yr: what the space is worth to them, the least you take, their move, the bills over the town's typical */
    worth: number;
    res: number;
    move: number;
    bills: number;
    /** median of what the firm's trade can pay against the market rent (tenantBooks.ts rentCapacity), and the market rent here */
    capacity: number;
    mkt: number;
}
/**
 * WHY NOBODY TOURS (playtest 2026-12-07). The lever read "134 firms looking
 * for retail" over a new shop that drew no tour in 26 months: the count was
 * every firm in town looking, whatever its size and whatever the space was
 * worth to it. A firm tours the player's space only when its broker shows it
 * (its need fits: `shop`'s REQ_FIT) and it would rather sign there, at the
 * least this landlord's book takes (its reservation), than sign nothing — the
 * participation test `shop` applies to the player's space and the street's
 * alike. This reads that test for every firm looking, with the same numbers
 * `shop` uses (worthOf, the move, the bills against the town's, the book's
 * reservation), so the screen says how many could take the space and what
 * stands between them and it. The firm's own taste is not known until it
 * tours, so each firm counts its chance over the logit taste `shop` draws
 * (standard Gumbel, TASTE): P(u >= -surplus / (TASTE * rent)) = 1 - exp(-exp(surplus / (TASTE * rent))) [D: the
 * Gumbel tail, no new number]. Reads only; draws nothing.
 */
export declare function leaseOutlook(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass): LeaseOutlook | null;
/** The firm a player's-desk tour is for (it chose the building: shop → e.playerTours): in talks there from now. */
export declare function seekerFirm(s: GameState, fid: number, want: number): {
    firm: Tenant;
    want: number;
} | null;
/** A firm pulled for a tour that never happened (the suite would not demise for it) is free to look again. */
export declare function releaseSeeker(s: GameState, fid: number | undefined): void;
/**
 * A firm from the pool has signed at one of the player's buildings: it leaves
 * the pool, and the street suite it held over in. Returns what it carries —
 * its books and its people.
 */
export declare function seekerSigned(s: GameState, fid: number): Partial<Tenant> | null;
/** A tenant leaving one of the player's buildings, on its own feet, goes looking. */
export declare function playerTenantLeft(s: GameState, t: Tenant, bbl: string, whyId?: number): void;
/**
 * A block of flats' roll: what is let, and the leases that let it — cohorts of
 * flats signed the same month at the same rent ($/sf/yr), each on a one-year
 * lease. `occ` is always the sum of the leases.
 */
/** A block's let flats: their feet, the month it fell vacant, its leases, and its asking rent this month ($/sf a year, for the households choosing where to live). */
export interface FlatRoll {
    occ: number;
    vac?: number;
    l?: {
        sf: number;
        rent: number;
        endM: number;
    }[];
    mkt?: number;
    /** the weeks of free rent it posts on a new lease (`freeWeeksFor`; a player's block: the owner's choice), and the rent its households were let off this month, $ (`frM`: that month) */
    fw?: number;
    fr?: number;
    frM?: number;
    /** the block's draw on movers (score, staleness, its owner's care) and its month's letting limit, sf (households.ts reads them) */
    w?: number;
    lim?: number;
    ask?: number;
    /** its landlord's ask over the flats' market rent for the block (log), set on its own guest cards (`priceFlats`) */
    px?: number;
    /** the leads that toured its listed flats last month (0 when it marked to the street's comps instead) */
    ld?: number;
    /** the landlord's earlier months of cards, compressed: the rent index then, how many came, their budgets' quantiles (`priceFlats`) */
    cq?: {
        i: number;
        n: number;
        q: number[];
    }[];
    /** the months a flat it lets out waits for a signer at its ask, on its own cards (0 when it has nothing listed) */
    fm?: number;
}
/**
 * HOW LONG A FLAT IS ON THE MARKET BEFORE IT LETS, months: about a month
 * (Zillow Observed Rental Days on Market, ~30 days in the 2020s; RealPage and
 * Yardi Matrix days vacant per turn, 30-40 with the make-ready) [S~]. A
 * block's lettings then answer its ask with MF_EPS = 1 + LEASE_M / that
 * (a landlord trading rent against months dark lets at LEASE_M / (eps - 1)
 * months, tenantMarket.ts `bestMonthsToLet`), and that is the months each
 * landlord steers its ask toward (MF_BEST_M). households.ts sizes the
 * renters' taste from the same eps. [D]
 */
export declare const MF_MONTHS_ON_MARKET = 1;
export declare const MF_EPS: number;
/**
 * FREE WEEKS ON A NEW LEASE (FLATS_SEARCH_PLAN.md step 6). A landlord's ask
 * (`priceFlats`) is what a new household pays over its first year. When that
 * falls below the rent its sitting tenants pay (the roll's face, in place),
 * it can post the lower rent as a lower face, which every renewal and every
 * appraisal then reads, or hold the face and give the difference as weeks
 * free on the first year, which only the new lease reads. Landlords in a soft
 * market hold the face and concede (RealPage and Yardi concession surveys:
 * "a month free" is the common unit, two months the deep end) [S~], so it
 * holds the face at what is in place and gives the gap in whole weeks, to
 * FREE_WEEKS_MAX; past that the face itself falls. The cost comes due at the
 * first renewal: the household is then offered the face, and weighs it
 * against the street (households.ts). Nothing when the ask is at or over the
 * face in place: there is no face to protect. [D: the gap; the option set's
 * bound is the owner's (2026-12-14: 0-12 weeks).]
 */
export declare const FREE_WEEKS_MAX = 12;
export declare function freeWeeksFor(askPsf: number, inPlacePsf: number | undefined): number;
/** A roll's face rent in place, $/sf/yr: its leases by their feet (undefined with none). */
export declare function inPlacePsf(l: {
    sf: number;
    rent: number;
}[] | undefined): number | undefined;
export declare function priceFlats(roll: FlatRoll, cards: number[] | undefined, free: number, comp: number | undefined, idxNow?: number, clock?: number, readyM?: number, fresh?: number): void;
/**
 * HOW LONG A FLAT WAITS AT A GIVEN ASK, on a block's own cards (the months a
 * flat it lets out stands empty before a lead who would pay `x` — log, over
 * the block's market rent — signs). `priceFlats` reads this at the ask it
 * chooses; a landlord who sets its own ask (the player) waits at that one.
 * Read after `priceFlats` has filed this month's cards. LEASE_M when nobody
 * at that rent came.
 */
/** The months a flat stands empty past its make-ready at ask `x` (log, over the going rents `comp`), read off the town's clock as `priceFlats` steps on it. */
export declare function clockWaitAt(clock: number, readyM: number, x: number, comp: number | undefined): number;
export declare function flatWaitAt(roll: FlatRoll, free: number, x: number, idxNow?: number): number;
/** The street's comps for a flat: the log of what new lettings signed at over their blocks' market rents, over the last six months, by their feet (undefined when none let). */
export declare function flatComps(e: Econ, m: number): number | undefined;
/**
 * A BLOCK OF THE PLAYER'S, AS THE HOUSEHOLDS SEE IT (2026-12-11): the same
 * door a street block shows them — its draw on movers (its score, how long
 * it has stood empty), its leasing office's pace and its market rent — with
 * the player's own ask on it (value.ts `flatsAskPsf`: its leasing office's
 * read of the cards, or the market for the block, times the ask the player set). "Stop letting"
 * (`leasingHold`) signs nobody. The owner's care is the street's default
 * (1): the player's leasing effort on flats is its ask, nothing else yet.
 */
export declare function heldFlatsDoor(s: GameState, rec: ParcelRecord, h: Holding, cap: number, _unit: number): {
    w: number;
    lim: number;
    ask: number;
    mkt: number;
};
/**
 * A month of moves in the street's blocks of flats, to the town's housed
 * households (market.ts `occupied.multifamily`, less the player's). Run after
 * the city's space market.
 */
export declare function tickStreetFlats(s: GameState, parcels: ParcelTable, housed?: number): void;
/** A flat's size in this block: its residential feet over its units (households.ts reads the same). */
export declare function flatUnitSf(rec: ParcelRecord, cap: number): number;
/**
 * EACH MONTH OF THE OPENING STREET, NAMED (RUST_PORT_PLAN.md group (c)). In the game the hook is off. A harness
 * turns it on to replay each grown month in Rust on the state the month met (test/rs-newgame.mjs RS_STREET=1), with
 * the opening's reference demand and the housed households the month reads.
 */
export declare const openingStreetHook: {
    on: null | ((name: string, s: GameState, run: () => void, ref: Partial<Record<Comm, number>>, housed: number) => void);
};
export {};
