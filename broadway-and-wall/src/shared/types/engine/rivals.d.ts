import { RAISE_M } from "@/shared/rivals";
export { RAISE_M };
import { type CapitalSource, type FirmMind } from "./firmMind";
import { type FirmKind, type TownTarget } from "./composition";
import { type InvestorSource } from "./investors";
import { type FieldChoice, type RivalCapital } from "./setup";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Condition, DevUse, GameState, Listing, Rival, DeedResult } from "./types";
import { type LegacyStyle } from "./mindMigrate";
import { memoCheck } from "./types";
/** The memo check (types.ts memoCheck), for the harness (test/memo-purity.mjs MEMO_CHECK). */
export { memoCheck };
import type { DevPlan } from "./dev";
import { conveyedDeed } from "./leasing";
import { openingRank } from "@/shared/rivals";
export { openingRank };
export declare const FIRMS: {
    name: string;
    style: LegacyStyle;
    equity: number;
    ltv: number;
    profile?: string;
}[];
export declare const RATE_SPREAD = 1.9;
/** The market cap rate a builder reads its spread against, decimal: the class's, or the classes' mean. */
export declare function capForSpread(e: {
    capRate?: Partial<Record<string, number>>;
}, cls?: string): number;
/** The plan's hurdle at a given margin: yield on cost over exit yield x (1 + margin). */
export declare function hurdleAt(plan: {
    yieldOnCost: number;
    exitCap: number;
}, margin: number): number;
/**
 * BUILDS WITHOUT THE CONSTRUCTION DESK (step 7 PR 7.10, design D5): a firm
 * whose mandate builds and whose capital runs unlevered at the bottom of its
 * range (its capital row's ltv[0] = 0: a family office) can break ground
 * when the desk will not lend — if what it can deploy covers the whole
 * equity, which the caller asks. It was a style's leverage under OWN_MONEY_LTC
 * (40%, unsourced).
 */
export declare function buildsWithoutBank(s: GameState, r: Rival): boolean;
/** -1 contrarian .. +1 extrapolator: the firm's mind (step 10.14a). */
export declare function firmOutlook(s: Pick<GameState, "seed" | "month">, r: Rival): number;
/** What a builder with this lean thinks rent at stabilisation will be, as a multiple of today's. */
export declare function outlookMult(s: GameState, r: Rival, use: DevUse, months: number): number;
/** What the start test reads of a plan: its yield on cost against its exit, its schedule, size and tax, and what keeping it costs (dev.ts DevPlan). */
export type StartPlan = Pick<DevPlan, "yieldOnCost" | "exitCap" | "months" | "sf" | "taxLoadPct" | "upkeep">;
/** The firm's own hurdle on a plan: its margin, its idle hunger, and (unless asked not to) its read of rent. */
export declare function firmHurdle(s: GameState, r: Rival, plan: StartPlan, use: DevUse, withOutlook?: boolean, 
/** The market's equity stretch, when the caller has read it already (a screen reads it with dev.ts equityStretchPeek). */
stretchIn?: number): number;
/**
 * A FIRM THAT BUILDS TO HOLD BUILDS WHAT IT WOULD HOLD (2026-11-30). A thin
 * margin is a holder's reason to build: an owner-user puts up its own
 * premises at 0-5% (the old MARGIN_BAND) because it occupies them, a core fund or
 * REIT at a spread over the cap because it keeps the income. Neither is a
 * reason to put up a building of a kind it would never buy: an owner-user's
 * mandate is office and industrial (BASE), and streetRead let it read every
 * vacant lot's flats scheme at its own-premises margin -- seed 12007, month
 * 120, one owner-user at 1.6% was the best builder in town on 159 of 347
 * vacant lots on today's rent; at month 12, 42 of 398, of which 32 were not
 * office or industrial. A firm
 * whose mandate buys land (a merchant builder, a developer) or names no
 * classes builds any use; one whose mandate lists only standing classes
 * builds those. Mixed use leads with its flats, as the lean reads it.
 */
export declare function boxBuilds(s: Pick<GameState, "seed" | "month">, r: Rival, use: DevUse): boolean;
/** Whether this firm would break ground on the plan — financed its own way. */
export declare function firmWouldBuild(s: GameState, r: Rival, plan: StartPlan, use: DevUse, financeable: boolean): boolean;
/**
 * The street's pencil on a plan: the best hurdle any builder in town with a
 * free place in its development team reads on it, each with its own margin,
 * outlook and money (step 7 PR 7.13: the anonymous merchants' read at the
 * trade margin, anonHurdle, is gone with the anonymous trade). -Infinity when
 * no builder here could take it. Replaces one margin applied to everybody
 * (`streetMargin`).
 *
 * `withOutlook = false` is the desk's read — every builder's own margin and
 * money, today's rent for all of them — and it is what the ORDER BOOK sizes
 * against (`refreshDevelopmentFeasibility`). The first cut sized the book on
 * the most optimistic builder's read, so optimism set how MUCH the town
 * built and not only who moved first: one 100-year Frontier run took flats
 * stock 70% higher in a decade and flats vacancy to 42%. Beliefs decide which
 * site clears this month and who builds it; demand decides the quantity.
 */
export declare function streetHurdle(s: GameState, parcels: ParcelTable, plan: StartPlan, use: DevUse, financeable: boolean, withOutlook?: boolean): number;
/**
 * `streetHurdle`, and WHO reads it best: a named firm, or null for the
 * anonymous merchants. One loop, so the city's start test and the Build desk's
 * "would anyone in town build this" (dev.ts townBuilderRead) are one number.
 * `stretch` is the market's equity stretch when the caller has read it
 * already; a screen must pass dev.ts equityStretchPeek, which writes nothing.
 */
export declare function streetRead(s: GameState, parcels: ParcelTable, plan: StartPlan, use: DevUse, financeable: boolean, withOutlook?: boolean, stretch?: number): {
    h: number;
    who: string | null;
};
/** Whether any living firm can build without the construction desk. */
export declare function streetHasOwnMoney(s: GameState): boolean;
export declare function setRivalAdjacency(adjacency: Record<string, string[]> | null): void;
/**
 * THE STREET ASSEMBLES TOO (owner, Oct 2026: "I definitely do want rivals to
 * have the ability to assemble lots"). A builder that owns two or more lots of
 * dirt that touch folds them into one site — the same survey, title and
 * counsel the player pays (actions.ts mergeCost) — when the site holds the
 * value of its lots apart: a bigger plate carries one taller, better building
 * instead of several small ones. The folded lots
 * leave the firm's deed list and live on the parent (`s.merged`), so every
 * path that moves a rival's deed — a sale, a seizure, a receiver, a failure —
 * moves the whole site by moving its parent. Quarterly, builders only, empty
 * dirt only (a lot with a building, a job, a listing or a land loan on it is
 * not folded).
 */
export declare function tickRivalAssembly(s: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null): void;
/**
 * A FIRM'S SMALLEST CHEQUE, FROM ITS TEAM (step 10.09; owner, Oct 2026: "more
 * rivals should develop high quality buildings instead of acquiring a ton of
 * them"). An investment committee will not spend a close on a deal that moves
 * nothing: the work of closing a $900K walk-up is the work of closing a $20M
 * tower. What "nothing" is follows from the firm's own plan, not a share by
 * style: the equity it can deploy (positionOf) spread over the closes its team
 * can still make before that money must be out [D]. A closed-end fund in its
 * investment period plans its team's closes a year (staffOf N) over the years
 * left to the period's end; an evergreen vehicle plans them over its hold
 * (mind.holdYears, else DIRECT_HOLD_Y). Never over the team's concurrent deal
 * slots (those are deals at once, not a count). An owner-user buys premises,
 * not a portfolio: no ticket. The price ticket is that equity grossed up by the
 * mind's target leverage (the cheque is equity; the tape shows prices).
 */
export declare function minEquity(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): number;
/** The smallest price a firm will close on: minEquity grossed up by its target leverage. */
export declare function ticketOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): number;
/** Run `fn` with each firm's ticket read once (TICKET_MEMO). Only for passes that write no books. */
export declare function withTicketMemo<T>(fn: () => T): T;
/** [S~: an operating partner's share of JV equity is typically 5-10% (90/10 or 95/5 splits; JD Supra, "Real estate joint ventures: marriage of equity and expertise"; Lightstone, GP co-investment glossary).] */
export declare const SPONSOR_COINVEST = 0.1;
/**
 * WHOSE MONEY IS RAISED DEAL BY DEAL (step 10.08a): the kinds of money with no
 * standing pool of their own, whose investors come in one deal at a time and
 * are paid out at its sale. That is a merchant builder's and a developer's
 * joint venture per job, and a syndicator's one-building partnership, which
 * is what a syndicator is (firmMind.ts CAPITAL: "deal-by-deal money raised
 * from private LPs"). Every other kind raised its equity before the deal — a
 * fund's commitments, a REIT's shares, a pension's or a family's own balance
 * sheet, an operator's or an occupier's own account — and writes the whole
 * cheque from it. [D: each CAPITAL row's vehicle definition; these are the
 * rows of the `deal` pool, step 10.07.] It was a style table (merchant,
 * developer) and now reads the firm's kind of money, so a syndicator raises
 * on its deals too.
 */
/** The firm raises each deal's equity from that deal's own investors: its money is pooled deal by deal (firmMind.ts CapitalPool). */
export declare const raisesByDeal: (r: Rival) => boolean;
/**
 * THE SHARE A FIRM WRITES ITSELF ON ITS NEXT DEAL, ON ITS RECORD (§3.4,
 * "rival ratings gate rival raising"; GameState.rivalReputation). The deal's
 * investors sign the same terms table the player raises on (reputation.ts
 * BAND_TERMS): at most `perOwn` dollars of theirs per dollar of the
 * sponsor's. The 90/10 above is $9 per $1 — the Institutional row; a builder
 * the street reads as Unknown raises $1 per $1, one that is Questioned fifty
 * cents, and a Toxic one nothing. Off, every deal-by-deal builder raises
 * 90/10 as before.
 *
 * ON BY DEFAULT since Oct 2026 (owner: "shouldn't this be a default, almost
 * not even an option? If we are going for realism"); GameState.rivalDealTerms
 * stays a setup choice that can be turned off. Measured on the
 * baseline's seeds against 90/10 for everybody: city floor area −4.0%,
 * median land −15.5%, employment −3.7%, vacancy up in office, retail and
 * apartments — most builders the street ranks sit at Unknown or below, so a
 * capital-starved street builds and bids less, and the simulated economy
 * shrinks with it. Realistic, and a different city; the owner chooses.
 * Re-measured with the town's builders as firms (Oct 2026): floor area −7%
 * against 90/10, employment −3% — still a smaller city, still a choice.
 */
export declare function sponsorShareOf(s: GameState, r: Rival): number;
/**
 * THE DEAL'S INVESTORS, BEFORE THE FIRM SIGNS (COMPETITORS step 7 D7). A
 * firm's development partners are the town's investors, the same people the
 * player raises from: they sign at the formation out of the sources the
 * firm's band opens (investors.ts openSources — its own network first, then
 * each pool its band reaches, at its own scale), and what one sponsor takes
 * the next cannot. Before 7.11 they wrote their share of every cheque out of
 * money that never ran out.
 *
 * THE GATE IS THE PLAYER'S OWN (raise.ts raiseQuote): investors put nothing
 * into an offering that projects a loss (pitchAppeal > 0 at the pref the
 * deal's terms sign them at). Past that, the deal takes what the sources
 * have, up to the band's terms (sponsorShareOf), and the sponsor writes the
 * rest — the player's maxOutside. `g` is the sponsor's share of each cheque
 * that leaves (1: no partners), `g0` the band's, `lp` the commitment.
 */
export interface JvDeal {
    g: number;
    g0: number;
    lp: number;
    pitch: number;
    sources: {
        id: InvestorSource;
        left: number;
    }[];
    short?: boolean;
}
/**
 * THE OFFERING. The job's own projection — the same one the player's
 * groundbreaking is judged on (dev.ts projectedDevIrr) — put to the deal's
 * investors net of the sponsor's promote (waterfall.ts lpNetIrr), on the
 * terms jvLpTake pays: the pref, then the excess less the promote. Pitched
 * the way most sponsors pitch, and the player's default: conservatively
 * (investors.ts PITCH_MULT).
 */
export declare function dealPitch(plan: DevPlan): number;
/** The deal this firm's investors would sign on `equity` of cash equity today, read only. */
export declare function dealPartners(s: GameState, r: Rival, equity: number, pitch: number): JvDeal;
/** A start no firm could fund because the deal's investors were not there: counted on the year's pool (investorPool.held). */
export declare function poolHeld(s: GameState): void;
/**
 * FORM THE DEAL: the investors sign `deal.lp` at the formation, booked once
 * against this year's pool (investors.ts commitDealPartners). The sponsor's
 * own dirt (or the building it is replacing) is its in-kind contribution. A
 * deed the firm already has partners in takes the new commitment into the
 * same deal, on the terms they signed. Mutates `s`.
 */
export declare function formJv(s: GameState, r: Rival, bbl: string, inKind: number, deal: JvDeal): void;
/**
 * A DEAL REALISED, ON THE FIRM'S RECORD (Rival.realised; reputation.ts).
 *
 * The record carries what the street can actually see. A syndicated deed is
 * judged on what its deal investors got back — their take over what they paid
 * in, a real number. A deed lost to its lender is a loss of the deal, 0x. A
 * deed sold on the firm's own money has no per-building cost on file (the
 * book's basis is aggregate, and buildings differ tenfold in size: reading a
 * deed's share of it as its cost put 70% of the street's sales under 1x,
 * measured, and was noise), so it is judged on what investors read off it
 * instead — a sale on the firm's own schedule, or a sale made while the firm
 * was in trouble (`forced`). Its size is the equity it carried at the sale,
 * the price at the firm's target leverage; that is an estimate, and only its
 * cube root is read.
 */
export declare function noteRealised(s: GameState, r: Rival, jv: {
    lp: number;
    gp: number;
    m: number;
    mw?: number;
    pitch?: number;
    committed?: number;
    src?: Partial<Record<InvestorSource, number>>;
} | undefined, price: number, lpOut: number, lost?: boolean, deed?: DeedResult): void;
/**
 * A DEED LOST TO ITS LENDER (a handback, a foreclosure, a note's receiver), on
 * the firm's record at 0x, sized at what the debt was written against. Call it
 * before the deed's papers are forgotten.
 */
export declare function noteLost(s: GameState, r: Rival, bbl: string): void;
/**
 * WHAT THE DEAL INVESTORS TAKE OUT OF A SALE that nets the partnership `net`
 * (price less the debt retired and the tax): their capital and the pref
 * first, pro rata with the sponsor's; above that, their share of the excess
 * after the sponsor's promote. Nothing when the sale nets nothing — equity
 * is last in line.
 */
export declare function jvLpTake(jv: {
    lp: number;
    gp: number;
    m: number;
} | undefined, net: number, month: number): number;
/** Cash the firm can put into a new job: what it holds, less what its live jobs still need. */
export declare function freeCash(s: GameState, parcels: ParcelTable, r: Rival): number;
/** Whether the firm's balance sheet can take another frame at all. */
export declare function canCarryAnother(s: GameState, parcels: ParcelTable, r: Rival): boolean;
/**
 * ONE DEED, ONE OWNER.
 *
 * Every path that hands a parcel to a firm goes through here, because the ones
 * that did not each grew their own way of putting the same building on two
 * balance sheets — a receiver still listing a site the buyer had already
 * taken, a rescued frame added to the taker while the dead sponsor kept it.
 * Strip it from whoever has it, pay them if there is a price, then record it.
 */
export declare function transferDeed(s: GameState, bbl: string, to: Rival, price: number, deal?: boolean, rec?: ParcelRecord | null): void;
/**
 * SOMEBODY ON THE STREET TAKES THE SITE.
 *
 * Called from the city's growth loop the moment a job is conceived. A firm
 * with the appetite, the dry powder and a reason to like the corner buys the
 * dirt and puts its name on the job; if nobody bites, the anonymous city
 * builds it exactly as before. That is the honest split — most construction in
 * any city is done by people you have never heard of, and the rest is done by
 * the four names you compete with every month.
 *
 * Returns the claiming firm, or null.
 */
export declare function claimJob(s: GameState, parcels: ParcelTable, bbl: string, use: DevUse, sf: number, floors: number, deliverM: number, nearPlayer: boolean, underwriting: DevPlan | undefined, 
/**
 * THE FIRM THAT DECIDED THIS SCHEME (step 7 PR 7.13: the only claimant) (dev.ts developerLook, with
 * GameState.builderFirms): it has already run the scheme against its own
 * bar, so there is no contest and no coin — only whether its balance sheet
 * can carry it, the same tests every firm passes. The groundbreaking news is
 * the caller's, with the market's context.
 */
only: Rival, 
/**
 * Set when no firm took the job and one would have, with the band's terms
 * from its deal investors, but the town's money and its own network could
 * not sign them (COMPETITORS step 7 D7): the caller holds the start on the
 * pool and may note it as an opening.
 */
held?: {
    pool: boolean;
}, 
/**
 * The deposit `only` already paid the lot's holder under its land contract
 * (dev.ts developerLook, step 7 PR 7.12): credited against the price at the
 * closing, so only the rest is paid now.
 */
deposit?: number): Rival | null;
export declare function fundJobs(s: GameState, parcels?: ParcelTable): void;
/**
 * The building opens and it is theirs. Called from the city's delivery loop so
 * there is exactly one place in the codebase where a building comes into
 * existence and exactly one place where its square feet enter the market.
 */
export declare function jobDelivered(s: GameState, parcels: ParcelTable, bbl: string, firmId: string, cost: number): void;
export declare function orphanToTape(s: GameState, parcels: ParcelTable): void;
/** What the setup page and the street table call each kind of money (firmMind CapitalSource), plural. */
export declare const FIRM_KIND_LABEL: Record<CapitalSource, string>;
/** ...and one of them. */
export declare const FIRM_KIND_ONE: Record<CapitalSource, string>;
/**
 * WHAT THE COMPETITORS OPEN WITH, BEFORE THE TOWN IS DRAWN — for the setup
 * page, so a bankroll can be chosen against something (step 2b PR5).
 *
 * It reads the opening initRivals deals, as tools/town-mix.mjs --write
 * measured it per map size on its fixture town (src/data/openingFirms.json):
 * the CBP count of firms, the seats per kind of money and each kind's share
 * of the firms' value, and each kind's book less its kind's middle leverage
 * (CAPITAL ltv) [D]. The town itself is drawn at Break ground, so these are
 * the sizes' measured openings, not this town's.
 *
 * What a firm brings is that equity plus its dry powder: its own place in
 * 0..SUCCESSOR_DRY_SHARE of its equity, times the setup's rivals' money
 * (initRivals) [D]. So `lo` is the smallest kind's equity with no powder,
 * `hi` the largest with all of it, and the typical firm and the rank use the
 * middle place, half the share [M]. The rivals' money moves only the powder:
 * how many firms there are and who owns what are the data's.
 *
 * A size the table does not name (a written-down city) reads the
 * measured size nearest it in area (cityscale sizeAreaScale, compared in logs).
 */
export declare function competitorOpeningTable(citySize: string, field?: FieldChoice, capital?: RivalCapital): {
    lo: number;
    hi: number;
    typical: number;
    firms: number;
    mix: {
        kind: FirmKind;
        label: string;
        seats: number;
        pct: number;
    }[];
    firmShare: number;
    /** each opening firm's typical stake (its equity and half its powder), ascending: what `openingRank` counts against */
    rankBy: number[];
};
/** competitorOpeningTable with `rankOf` (the setup screen's), read off the table's ranked stakes. */
export declare function competitorOpeningRange(citySize: string, field?: FieldChoice, capital?: RivalCapital): {
    lo: number;
    hi: number;
    typical: number;
    firms: number;
    rankOf: (cash: number) => number;
    mix: {
        kind: FirmKind;
        label: string;
        seats: number;
        pct: number;
    }[];
    firmShare: number;
};
/**
 * WHO OWNS THE TOWN, DEALT FROM THE DATA (step 2b of the competitor rebuild).
 * How many property firms a town this size has
 * and what kind of money each runs on are not drawn: the count is Census
 * CBP's lessors per head, and each built deed's owner is dealt from what
 * kinds of owner hold buildings of its size and value (composition.ts, every
 * table sourced there). The firms' seats go to the kinds by largest
 * remainder, the deeds by running quotas, and no dice are thrown. Deeds
 * dealt to the holders stay with the owners' register (owners.ts).
 *
 * Builders are not seated here: they are the town's existing trade
 * (dev.ts openingBuilders), and CBP's lessors do not count them. A firm opens
 * with its book, the debt the desks would write on it at its kind's own
 * leverage, and a cash reserve; no land and no undrawn commitments.
 */
export declare function initRivals(s: GameState, parcels: ParcelTable, bbls: string[]): Rival[];
/**
 * WHAT THE DEALT OPENING AIMED AT, for the harnesses (test/dealt-opening.mjs):
 * the target, the seats and each deed's party, as the opening read them. Off
 * in the game; one branch on a flag, like the money probe.
 */
export declare const openingProbe: {
    on: boolean;
    last?: {
        target: TownTarget;
        seats: Record<FirmKind, number>;
        party: Record<string, string>;
        builders0: number;
    };
};
/** A pension account or an insurer's is named as one (firmMind.ts SMA_NAME reads these). */
export declare const PENSION_HOUSES: string[];
/** A REIT is a trust by law (26 U.S.C. 856), and is named as one. */
export declare const REIT_HOUSES: string[];
/**
 * THE OPENING BOOK'S RATE: each firm that opens with buildings carries the
 * index the town opened on. (Its leverage appetite used to be lifted here to
 * cover its marked book — a trait-sheet number, gone with the sheet in step
 * 10.25: the leverage a firm aims at and may carry is its mandate's,
 * mind.ltvTarget and ltvMax.) Called once by `newGame`.
 */
export declare function settleOpeningRates(s: GameState): void;
/**
 * THE OPENING BOOKS, STRUCK ON THE SETTLED TOWN (2026-12-10). initRivals
 * writes each firm's opening mortgages before the street has been surveyed:
 * the cap rates are still the appraiser's provisional guess (CAP_BASE), and
 * the land level and the demand map have not been reconciled. The surveys
 * then move every building's value, and the firm's book is marked on the
 * settled one (bookAppraisal), so the loan and the book were two answers for
 * the same building. Measured at newGame, seeds 77003 / 12007 / 550991: the
 * value the loans were sized on was 0.83 / 1.15 / 1.32 of the book's mark,
 * and opening leverage read 39.1% / 46.3% / 51.9% of the book against
 * targets of 47.4% / 48.3% / 47.6%: a firm's leverage was whatever the
 * provisional cap rate happened to miss by.
 *
 * Here, once the surveys have settled (sim.ts newGame), every opening loan is
 * resized on the appraisal the firm's book carries, at the grade it keeps the
 * building (assetGrade), by the same desk's test (openingLoan); its basis and
 * its dry powder follow. The desk, the coupon and the vintage stay as
 * written. The surveys themselves read the provisional books (a firm's ticket
 * reads its position): the survey prices what the street would pay, and the
 * books are struck on what it found.
 */
export declare function restrikeOpeningBooks(s: GameState, parcels: ParcelTable): void;
/** How a firm's stewardship reads, in words, for the balance sheet. */
export declare function rivalCondition(r: Rival): Condition;
/**
 * WHAT A FIRM'S CARE DOES TO A BUILDING IT OWNS — which is move it a notch,
 * not replace its history.
 *
 * Reading a firm's stewardship as the building's condition outright meant a
 * disciplined core fund's 1904 warehouse appraised as new construction: twenty
 * per cent more rent and twenty per cent more value on every asset the moment
 * the firm bought it, which made well-run money unbeatable at the bid. A good
 * operator lifts a tired building one grade. A bad one runs a good building
 * down one. Neither of them changes when it was built.
 */
export declare function assetGrade(r: Rival, rec: ParcelRecord): Condition;
/**
 * THE CONDITION INDEX OF ONE OF ITS BUILDINGS, as its owner reads it (step
 * 6.19): a repositioned building's own (r.cond: what the work left, moved
 * since with the book's wear and upkeep), else the building's age read at the
 * grade the firm's care gives it (initialCondIdx, as dealView reads a
 * building whose grade is known) [D].
 */
export declare function deedCondIdx(s: GameState, r: Rival, rec: ParcelRecord): number;
/**
 * WHAT GRADE THIS BUILDING IS ACTUALLY IN TODAY.
 *
 * Its year, moved one notch by whoever has been running it. This is the only
 * honest answer to "what condition is it in", and until now the game asked a
 * different question — `initialCondition(rec)`, which is a pure function of
 * yearBuilt — at every price it quoted: the tape's ask, the broker's whisper,
 * the lender's underwriting, and the deed itself. So a levered shop could
 * defer the roof for twenty years, the street table could print "worn · $0 of
 * capital spent this year" beside its name, and the building still sold at,
 * and arrived as, exactly what its birth year said. One grade is worth about a
 * third of the value of a building. That is not a detail to leave on the floor.
 *
 * A dead firm's book is the receiver's problem and reverts to the building's
 * own age — nobody has been running it at all.
 */
/**
 * THE CONDITION A DEED CONVEYS AT ITS SALE, as an index: what was disclosed to
 * the buyer (the listing's memorandum or an owner's paper: value.ts
 * disclosureFor), else what its owner kept it in — a firm's (deedCondIdx), the
 * player's holding's, or the street's record (streetCondition) [D].
 */
export declare function conveyedCondIdx(s: GameState, rec: ParcelRecord): number;
/**
 * THE BUYER TAKES THE BUILDING IN THE CONDITION IT WAS SOLD IN (2026-12-05):
 * the conveyed index (conveyedCondIdx), held to the building's ceiling, as
 * the buyer's own record of the deed, moved from here by its upkeep (condNow).
 * `q0` is read before the deed leaves its seller (the seller's record goes with
 * it). Every path a firm takes a standing building by — a purchase, a closing
 * under a build contract, a merger, a take-private — writes it, so no buyer
 * reads a building a notch better or worse the day it lands.
 */
export declare function takeConveyedCond(s: GameState, buyer: Rival, rec: ParcelRecord, q0: number | undefined): void;
export declare function gradeOf(s: GameState, rec: ParcelRecord): Condition;
/**
 * THE LEDGER BETWEEN YOU AND ONE FIRM, created on first contact: deals done,
 * deeds it beat you to, numbers it took as an insult. History the player can
 * read (step 9.09): it moves no price and refuses no door. A counterparty's
 * memory that does move something is its closing record (acquire.ts pFail)
 * and its concessions (acquire.ts concessionRead), the same for everyone.
 */
export declare function tie(s: GameState, firmId: string): import("./types").StreetTie;
/**
 * Gross asset value, annual NOI and leverage, marked today — through the
 * firm's own occupancy and the state of its buildings.
 *
 * Occupancy scales income one-for-one and value rather less, because a buyer
 * pays for the stabilised story as well as the rent that is arriving. That
 * split is the whole reason a half-empty building is worth more than half a
 * full one, and why a firm can be losing money and still look solvent for a
 * while — right up until the lender marks it.
 */
export declare function markRival(s: GameState, parcels: ParcelTable, r: Rival): {
    aum: number;
    noiYr: number;
    cashYr: number;
    ltv: number;
    landV: number;
    byBbl: Record<string, {
        v: number;
        noi: number;
        cash: number;
    }>;
};
/** Work in place on the firm's own jobs, at cost (markRival's construction in progress). */
export declare function wipOf(s: Pick<GameState, "cityJobs">, r: Rival): number;
/**
 * THE FIRMS' WINDOW OF THE MONTH (perf, 2026-12-07): from the firms' own month
 * (tickRivals) to their desks' calls (tickOffTape), each firm's mark of a deed
 * is asked again and again — every read of its position (positionOf: the
 * lender's fresh appraisal of each balloon), every bid round's ticket, the
 * asset manager's month — on the same state of the street. Inside the window
 * a mark is remembered, keyed on every input it reads off the firm and the
 * deed (the record, its grade and index, the mark the book holds, the firm's
 * occupancy), and read fresh outside it. The street's markets (econ, the
 * rolls) are the month's: the harness's check (types.ts memoCheck) works
 * every hit out again and throws on any difference.
 */
type MarkOut = {
    v: number;
    noi: number;
    occ?: number;
    cash?: number;
};
/** Run the firms' window of the month (sim.ts tickMonth) with its marks remembered (FIRM_WINDOW). */
export declare function withFirmWindow<T>(s: GameState, fn: () => T): T;
export declare function markAsset(s: GameState, r: Rival, rec: ParcelRecord, fresh?: boolean): MarkOut;
/**
 * THE LEVERAGE ITS MANDATE ALLOWS AND AIMS AT (step 6.13): its kind of
 * money's ceiling (mind.ltvMax, the CAPITAL rows' top [S: NCREIF/ODCE
 * leverage limits, REIT and fund LPA caps, firmMind.ts]) and its own target
 * in the row (mind.ltvTarget). Every firm-debt read goes through these: the
 * covenant a deal is tested against, the line's wall, the refinance's
 * sizing, the quarter's mandate test. The style's maxLtv and the cushion a
 * Discipline number kept under it are gone: an LPA states its leverage cap
 * and its target, not a cushion under the cap.
 */
export declare const ltvCeiling: (s: Pick<GameState, "seed" | "month">, r: Rival) => number;
export declare const ltvAim: (s: Pick<GameState, "seed" | "month">, r: Rival) => number;
/**
 * THE LEVERAGE A FIRM PUTS ON A DEAL: its mandate's target (step 6.13). A
 * fund levers each acquisition to its target and runs the book under its cap
 * [S~: fund documents state a target and a maximum loan-to-value; managers
 * finance deals at the target]. It was min(target, style maxLtv less a
 * Discipline cushion), on a target seeded at 0.9 x the style's cap.
 */
export declare function dealLtvCap(s: Pick<GameState, "seed" | "month">, r: Rival): number;
/**
 * WHERE A NEW FIRM'S LEVERAGE STARTS (step 6.13, D11): its own place in its
 * kind of money's range, the founding draw its mind reads (firmMind.ts
 * foundMind: hashed, no stream). It was 0.9 x its style's cap, so a core
 * fund opened at 0.585 against an open-end core fund's 35% ceiling.
 */
export declare function foundingLtv(s: Pick<GameState, "seed">, r: Rival): number;
/**
 * The same place, by a firm's id and kind of money before its record exists
 * (the opening, maybeNewFirm, tickForeignMoney): its kind's CAPITAL ltv range
 * (firmMind.ts, each row sourced there) at its founding hash. No draw.
 */
export declare function foundedLtv(s: Pick<GameState, "seed">, id: string, kind: CapitalSource): number;
export declare function bookOf(s: GameState, parcels: ParcelTable, r: Rival): {
    m: number;
    n: number;
    bbls: string[];
    byDistrict: Map<string, number>;
    blocks: Set<string>;
};
/**
 * WHEN THE NEXT BALLOON ON THIS BUILDING LANDS — the same clock
 * `tickMaturities` runs: extended paper on its own date, everything else on
 * the term ladder from when the deed arrived. For foreshadowing only.
 */
export declare function nextBalloonM(s: GameState, r: Rival, bbl: string): number | undefined;
/**
 * WHAT ITS RECORD DOES TO ITS COUPON, points (negative is inside the sheet):
 * the expected-loss price of its credit record against the book's, the law
 * the player's quote reads (rivalDebt.ts recordSpreadOf, debt.ts
 * recordSpread; competitor rebuild step 9.08b). It used to be two quirks — a
 * "late payer" half a point wide for life, a "loyal" firm fifteen basis
 * points inside — whatever the firm had actually done.
 */
export declare function spreadAdj(s: GameState, r: Rival): number;
/**
 * Drop the firms' per-state reads as the month ends (sim.ts tickMonth).
 * They are built by the first bid of the month and the tick goes on changing
 * what they read: a firm's deeds under `bookIndex`, whose count guard misses
 * a month that bought one and sold one.
 * Left on the returned state they answer the bid reads after the month (the
 * book inside bidRound: an offer for your deed, an owner's call) in the instance
 * that ran the month only; a fresh instance reads the month as it ended.
 * The firms' positions (positionOf) start afresh here too: this is the month's
 * close, the one point after which they may be remembered.
 */
export declare function forgetRivalViews(s: GameState): void;
/**
 * BUILD-TO-SUIT TAKES A TENANT FROM SOMEBODY (COMPETITORS_PLAN.md §3.1 #8).
 * A build-to-suit shop breaks ground with the lease already signed, and the
 * tenant who signed it is usually leaving a building in town — sometimes
 * yours. When one of these firms starts a job, the largest tenant of yours in
 * that use whose lease runs out around delivery (from six months before to a
 * year and a half after) has committed to the new building: it will not
 * renew, and the notice will say where it is going — if its own renewal read
 * (leasing.ts renewalIntent: its space with you against what the street has to
 * let) says it is likelier to go than to stay, or it has no room to grow
 * where it is and the new building has. That was a
 * hashed coin, half the time, whoever the tenant and whatever its building.
 * A tenant already leaving or already committed is skipped.
 */
export declare function poachForBuildToSuit(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, use: string, sf: number, deliverM: number): void;
/**
 * THE FAMILY KEEPS THE BUILDINGS (COMPETITORS_PLAN.md §5a, the bridge). A
 * family, private operator or holding developer whose founders have all
 * retired, and whose heirs will not carry the business on (corporate.ts
 * succession, the heirs' case), can stop being a firm and keep the
 * buildings: the firm is wound up, the paper is paid off out of its own
 * cash, and the deeds stay with the family — a holder now, with a name
 * everybody knows, that sells on life events and never bids again. This
 * keeps the register alive across a century; without it the private stock
 * only ever shrinks into the firms.
 *
 * It can only when it owes nothing it cannot clear: no live job, no arrears,
 * nothing listed, and cash enough for every dollar it owes (`canRetireInKind`).
 * It used to be a September sweep over the firm's sheet (hold 90+, capacity
 * 35 or under, twenty years old, nothing bought in ten); since competitor
 * rebuild step 9.10 the event is the people's (the succession case), and the
 * sheet is not read. Returns false when it cannot.
 */
export declare function canRetireInKind(s: GameState, r: Rival): boolean;
export declare function retireInKind(s: GameState, r: Rival): boolean;
/** Deeds this firm took in the last twelve months — the capacity test. */
export declare function boughtLastYear(r: Rival, month: number): number;
/**
 * HOW MANY MORE DEALS THE FIRM CAN TAKE ON NOW (2026-11-29, F21 capital).
 * Its year's count (then competitorTraits.ts dealsPerYear, a style's count;
 * since step 6.08 the closings its own team can do, Rival.team) was the only test, on
 * a rolling twelve months, and a deal closed the month it was won — so a
 * team that digests six deals a year could close five in a quarter and then
 * sit out the rest of the year. Measured (seed 12007, the player idle,
 * months 1-36): 15 of 28 core, REIT, family and foreign firms took more than
 * a quarter of their year's count inside some three months — Barrowgate
 * (six a year) five in months 1-3 and its sixth in month 4, then nothing to
 * month 13; Kingsbridge (seven) five in months 7-9; Mercer & Vane (seven)
 * five in months 2-4 — and by month 12 five of eight core firms were out of
 * every room on their count, the player's sales included.
 *
 * A deal is a quarter of an acquisition team's time: a purchase contract
 * runs a due-diligence period of 30-60 days and closes about 30 days after,
 * 60-120 days from an accepted letter of intent to the deed [S~: standard
 * commercial PSA terms; DEAL_WORK_M]. So a firm that digests N deals a year
 * works on about N/4 at a time — never fewer than one — and takes no more in
 * any three months than that; its year's count still holds. Infinity for a
 * firm the rounds hold to no count (no sheet).
 *
 * A DEAL SIGNED AND NOT YET CLOSED IS IN THE TEAM'S HANDS (2026-11-30). A
 * contract on one of your buildings closes two months after you take the bid
 * (actions.ts acceptBid), and a number that beat your best and final closes
 * at the month's round: the team is working both, so each takes a place as a
 * deal it has closed would, until it closes. Without it a firm that signed
 * with you could go on buying on the tape to its full count in the meantime
 * and close with you over it, once the rooms let a firm bid on everything it
 * would buy (propmarket.ts pursuits). The same contracts contractedEquity
 * holds the money for, other than `exceptBbl` (the deed being asked about,
 * whose own contract is the deal in question).
 *
 * THE ROOM IS READ AT THE CLOSING (2026-11-30). A team's place is taken when
 * the deed comes in, so the question for a deal on `exceptBbl` is whether
 * the team has a place in the month it would close (closesAt): on the tape,
 * this month's round; on your marketed sale, two months after you take the
 * bid. It was read this month for both, so a core firm that had used its
 * quarter would not bid on your sale although the deal closed after a deal
 * of its quarter had rolled out of it — and once you signed, the same firm
 * was asked again at the closing on the closing's own month. One rule for
 * the bid, the signature and the closing.
 *
 * A LIVE BID OR OFFER ON YOUR DESK HOLDS ITS PLACE TOO (2026-11-30), as it
 * holds its cheque (contractedEquity): one set of deals in hand, dealsInHand,
 * for the money and the team. Counting only signed contracts, a firm bid on
 * your building with its last place, filled that place on the tape the next
 * month, and stood on a bid it could not close: seed 4242, 13 let buildings
 * marketed at month 6 and each live bid checked monthly for a year, 210 of
 * 558 bid-months came from a firm with no place left for the deal.
 *
 * `inHand`: every firm's deals in hand other than on `exceptBbl`
 * (inHandCounts), from a caller asking a whole room at once.
 */
export declare function dealRoom(s: GameState, r: Rival, exceptBbl?: string, inHand?: Map<string, number>): number;
/**
 * WHAT IS LEFT OF THE FIRM'S YEAR, at its own pace (firmDeals.ts chaseEnds):
 * the deals its team can still close in the rolling year (its count less the
 * deeds it took in the twelve months before this one) and its closing rate N
 * a year. Null for
 * a firm held to no sheet (a builder: its development team sets its pace).
 * Private: the player sees a firm's closings on the tape, not its count. Read only.
 */
export declare function yearLeft(s: GameState, r: Rival): {
    left: number;
    N: number;
} | null;
/**
 * EVERY FIRM'S DEALS IN HAND AT ONCE (competitor rebuild step 6.01, perf):
 * dealsInHand's count for each firm, other than on `exceptBbl`, off one walk
 * of your desks. A round asks every firm in town for its team's
 * room (propmarket.ts bidRound, landBidRound), and each ask walked both
 * again. Each count is the one dealsInHand gives (the same two tests), while
 * nothing between the walk and the asks writes a bid or an offer.
 */
export declare function inHandCounts(s: GameState, exceptBbl?: string): Map<string, number>;
/**
 * CAN THE TEAM TAKE ON A PACKAGE OF `k` DEEDS NOW (2026-11-30). A portfolio
 * is one transaction — one letter, one contract, one committee — but its
 * diligence is every building's: title, survey, environmental, condition and
 * the leases, repeated for each asset [S~: AZ Big Media, "A due diligence
 * checklist for commercial real estate portfolio acquisitions"; Akin Gump,
 * portfolio-sale issues on top of a single-asset sale's], and each deed is a
 * closing. So it needs one free slot to start, and room in the year's count
 * for all k deeds; the team then works the k buildings at its own pace,
 * `slots` at a time (notePackage), and starts nothing else meanwhile — the
 * longer underwriting a portfolio takes, paid in the team's time. Portfolio
 * buyers were held to nothing: measured (seed 12007, months 1-120, the
 * player idle) Ferro Construction, a seven-a-year merchant builder, took 4,
 * 8, 5, 7 and 8 deeds in packages at months 49, 75, 85, 87 and 107 — twelve
 * in one quarter — and Harbour Employees' Pension, four a year, eight in
 * month 96.
 */
export declare function packageRoom(s: GameState, r: Rival, k: number): boolean;
/** A package's deeds stay in the team's hands until it has worked them all, `slots` at a time over DEAL_WORK_M each (packageRoom). Mutates the firm. */
export declare function notePackage(s: GameState, r: Rival, bbls: string[], month: number): void;
/** Closings a year one acquisitions professional carries [S~: practitioners quote 5-8 closings a year per acquisitions professional; D: the middle of that range]. */
export declare const CLOSES_PER_PRO = 6.5;
/**
 * Opportunities looked at for each one closed [S: Gompers, Kaplan &
 * Mukharlyamov, "What do private equity firms say they do?", JFE 2016;
 * NBER w21133, Table 19, Deal Funnel: of every 100 opportunities considered
 * the average firm closes 6.1 (median 4.0)]. Private equity, not real
 * estate. Cross-check: practitioners quote 150-200 deals underwritten a year
 * per acquisitions professional [S~]; here it is 6.5 x 16.4 = 107.
 */
export declare const LOOKS_PER_CLOSE: number;
/**
 * Of the opportunities a team looks at, the share it makes an offer on [S:
 * Gompers, Kaplan & Mukharlyamov, JFE 2016; NBER w21133, Table 19, Deal
 * Funnel, mean row "Offer term sheet / negotiate detailed terms": 22.5 of
 * every 100 opportunities considered (median 19.0); "Sign LOI" 13.6, "Close"
 * 6.1]. So a team makes 22.5 / 6.1 = 3.7 offers for every deal it closes.
 * Private equity, not real estate, as LOOKS_PER_CLOSE. Sizes the talks a
 * team can carry at once (firmDeals.ts talkRoom).
 */
export declare const OFFERS_PER_LOOK: number;
/** Properties one asset manager runs [S~: NAREIM / Ferguson Partners 2026 GMS, median 16 properties per asset manager, up from 13 in 2024, read through a secondary summary; INREV 2021 gives 9-14]. Sizes the team's asset managers (teamOf) and, through them, how many buildings its leasing desk runs at full pace (tickAssetManagement, step 10.20). */
export declare const ASSETS_PER_AM = 16;
/** Years a direct owner with no planned exit holds a deed [S: RCA via Ghent, JFE 2021: a 12-year median hold for direct investors against 6 for funds; firmMind.ts CAPITAL cites the same]. Evergreen rows have no hold of their own (hold: null). */
export declare const DIRECT_HOLD_Y = 12;
/** Export-only, for the Rust port's tables (tools/rs-tables.mjs): holderLife.ts exports a DIRECT_HOLD_Y of its own. */
export declare const TEAM_K: {
    DIRECT_HOLD_Y: number;
};
/** The team a firm's plan needs (teamOf). */
export interface Team {
    /** Years it means to hold a deed: its mind's hold, or a direct owner's (DIRECT_HOLD_Y). */
    holdY: number;
    /** Equity it means to put out in a year. */
    equityYr: number;
    /** The equity in one of its deals. */
    dealEquity: number;
    /** Deeds it means to sell in a year. */
    sellsYr: number;
    /** Closings a year its plan needs: buys and sales. */
    planned: number;
    /** Acquisitions professionals (P_acq). */
    acq: number;
    /** Closings a year the team can do (N). */
    N: number;
    /** Deals it works at once: a quarter of a year's, as teamLoad reckons it. */
    slots: number;
    /** Opportunities it can look at in a month (L). */
    L: number;
    /** Asset managers (P_am): the buildings it runs at full pace are am x ASSETS_PER_AM (step 10.20). */
    am: number;
}
/**
 * THE TEAM A FIRM'S PLAN NEEDS (step 6; COMPETITORS_REBUILD_PLAN.md §16: "a
 * firm's people can underwrite only so many deals"). Not a draw and not a
 * style's count: the closings its money and its holds call for, staffed at
 * the sourced rates above [D].
 *
 * Money to put out in a year: a closed-end fund in its investment period
 * (the engine's: rivalPeriodEndM) spreads what it has not yet invested over
 * the years left, and has none once the period is over or its LPs ended it
 * (follow-ons go through reviews), or when no fund size is on record (an
 * opening fund, fully invested). Any other firm turns
 * its book's equity over once a hold, plus what its partners can still be
 * called for. One deal's equity: its own closes of the last two years, else
 * an average deed of its book, else a typical sale in its classes in town,
 * else one professional's share of its year of equity (equityYr / CLOSES_PER_PRO), net of its target leverage. Sales: its book
 * over its hold, or over the years its fund has left.
 *
 * The engine staffs a sheeted firm with it (sizeTeam, step 6.08): its N
 * and slots are the team's room (teamLoad). Builders keep their own rules
 * until step 7.
 */
export declare function teamOf(s: GameState, r: Rival): Team;
/** The team a firm has (Rival.team). */
export type Staff = NonNullable<Rival["team"]>;
/**
 * STAFF THE FIRM TO ITS PLAN (step 6.08): its team becomes what teamOf says
 * the plan needs now. At founding, each January and at a fund close
 * (ensureTeams, closeSponsorFund); between those the team it has is the one
 * it hired, so a firm that grows mid-year stretches its people until
 * January: the hiring lag, with no constant for it [D: firms set headcount
 * in the annual budget, S~]. Mutates the firm.
 */
export declare function sizeTeam(s: GameState, r: Rival): Staff;
/**
 * THE TEAM A FIRM HAS: as staffed (Rival.team), else, for a firm not yet
 * staffed (founded since its month's tick, or from a save before 6.08), the
 * one its plan calls for now. Pure: a read never staffs it, so what a card
 * shows cannot change what the month does.
 */
export declare function staffOf(s: GameState, r: Rival): Staff;
/**
 * EVERY SHEETED FIRM STAFFED: one with no team yet (founded this month, or a
 * save from before 6.08), and every one in January (month 0 is January).
 * On the book's latest mark (r.aum: the month's tick, or firstListings'
 * opening marks), so the team is sized on what the book is worth. Builders without a sheet keep
 * their own rules until step 7. Mutates the firms.
 */
export declare function ensureTeams(s: GameState): void;
/**
 * WHAT THE TEAM DID, NOT WHAT THE FIRM STILL HOLDS (2026-11-30). teamLoad
 * read the deeds in `heldSince`, which a sale forgets (forgetDeed), so a
 * firm that bought and sold within the year had its place back: seed 12007,
 * the player idle, Harbour Employees' Pension (four a year, one at a time)
 * bought off-market at month 29, the deed was gone by month 31, and it
 * bought on the tape at 31 and again at 34 and 37 — four deals in nine
 * months and five in twelve. Every deed a firm takes is logged here, at
 * the one line each path stamps its arrival, and kept for a year.
 * Mutates the firm.
 */
export declare function noteDeal(r: Rival, bbl: string, month: number): void;
/** Months an acquisition takes from an accepted letter of intent to the deed: a 30-60 day due-diligence period and a ~30 day closing [S~: standard commercial PSA terms]. */
export declare const DEAL_WORK_M = 3;
/** Months from your taking a bid on a marketed sale to the closing (actions.ts acceptBid): the contract's due diligence and closing, inside DEAL_WORK_M [S~: standard commercial PSA terms]. */
export declare const CONTRACT_CLOSE_M = 2;
/**
 * THE MONTH A DEAL ON THIS DEED WOULD CLOSE: a signed contract on the date it
 * names; a bid on a marketed campaign of yours (a call for offers, or its bid
 * list) CONTRACT_CLOSE_M after you take it; anything else — the tape's round,
 * an offer you accept, an approach — this month.
 */
export declare function closesAt(s: GameState, bbl: string): number;
/**
 * A YEAR IN THE LIFE OF A PORTFOLIO.
 *
 * Occupancy walks toward what the market is doing, but never arrives cleanly:
 * a firm can lose an anchor in a good year or fill a building in a bad one.
 * Condition decays every month and only stops decaying if somebody writes a
 * cheque — which is a real decision with a real cost, and the firms that skip
 * it are marked down for it exactly the way the player is.
 */
export declare function tickAssetManagement(s: GameState, parcels: ParcelTable, r: Rival): void;
/**
 * IS THIS EMPTY VEHICLE OVER (step 9.03)? See the wind-up in tickRivals. A
 * closed-end vehicle: its investment period has ended (investEndM, a
 * fundEndM its LPs or a key-person event set, or a run-off), no successor
 * fund is on the road, and no scheme of its own is under way. An evergreen
 * one: a whole review cycle (SITE_REVIEW_M [S~], reused) empty, with no deal
 * taken in it and no scheme under way. The caller has checked the book is empty.
 *
 * DEPLOYMENT, NOT BIDDING (2026-12-10, playtest O5). The evergreen clock used
 * to be held open by any bid in the cycle (r.lastBidM), so a vehicle whose
 * bids never won was immortal: seed 7919 had Brannock Property Co. sitting
 * on $25.8M for 95 empty months with no deal, and two others like it. The
 * investors of an open-ended vehicle judge the manager on capital put to
 * work: an offer a seller did not take deploys nothing, and a manager that
 * has not invested in a review cycle meets redemption requests [S~: INREV
 * Guidelines / NCREIF ODCE fund terms: quarterly redemption at NAV, the
 * manager's annual plan reviewed against deployment]. A deed it wins arrives
 * the month it is taken (transferDeed), so a deal under way already reads here.
 */
export declare function vehicleOver(s: GameState, r: Rival): boolean;
/** Firms still standing. */
export declare function livingRivals(s: GameState): Rival[];
/**
 * HOW MANY FIRMS THE STREET CARRIES (owner, 2026-12-01: "the firm count
 * multiplies a lot and it gets slower and slower ... dampen it drastically
 * and cap it at 100-150 depending on the size of the town"). A GAME-DESIGN
 * CEILING, stated as one: every living firm prices every listing every
 * month, so the street's size is the month's cost. It scales with the town:
 * the street it opened with (at least 100) on the town's opening floor area,
 * rising with the built stock to 150. Entry of every kind (a first close, a spinout, a land fund, foreign
 * money, a new builder's shop, an heir who runs the book, a family split)
 * waits for a seat, and a firm that fails or retires frees one.
 */
export declare const FIRM_CEILING_MIN = 100;
export declare const FIRM_CEILING_MAX = 150;
export declare function firmCeiling(s: GameState): number;
/** Seats open on the street for a new firm (firmCeiling less the firms living). */
export declare function firmSeats(s: GameState): number;
/** The firms and builders living on the street, counted once when the opening is set (sim.ts firstListings). */
export declare function noteFirmLive0(s: GameState): void;
/**
 * SEATS FOR A DOMESTIC INVESTOR (step 2b PR4): how many more of the town's
 * building lessors can set up before the town holds as many as Census CBP
 * counts for a town of its population now (composition.ts cbpFirms, NAICS
 * 531110 + 531120 per head [S]), and never past the street's ceiling less
 * the builders living (firmCeiling). The opening seats exactly that count
 * (initRivals); a first close, a spinout, an heir who runs the book and a
 * family that splits take a seat only when one is free, so the tape sets the
 * pace of entry and the count is the town's. Counted against it: the living
 * firms that are neither builders (CBP counts them under construction, NAICS
 * 236) nor land funds (lessors of other real estate, NAICS 531190) nor the
 * foreign wave's funds (managed from abroad, no establishment in the town),
 * which keep the street's ceiling only (firmSeats). No draw.
 */
export declare function investorSeats(s: GameState): number;
/**
 * How much competing money is in the room for a deal today.
 *
 * 1 is a normal market. Above 1 you are bidding against people with more dry
 * powder than ideas; below 1 the phone has stopped ringing for everyone and a
 * disciplined buyer gets to name their price. This is the number that makes
 * waiting for the bottom a skill rather than a formality.
 *
 * THE STREET'S DRY POWDER OVER ITS OWN NORMAL (step 10.10). The month's close
 * records the street's dry-powder ratio (recordDryPowder): what the firms
 * could put into a deal now, over that plus what they already have invested
 * [D: Preqin's convention, AUM = dry powder + unrealised value, the ratio the
 * industry reads as "money waiting to be spent"]. Appetite is the latest
 * ratio over the median of every month recorded since the game began (an
 * expanding median, so a long boom does not become the new normal and a
 * crisis is read against the whole record, not the last year). A street with
 * no record yet, a new game or a save from before this record, reads 1.
 * Nothing here is a style's temper or a calibrated reference: the old
 * expression (each style's appetite and its tilt to the credit window, over a
 * NEUTRAL_APPETITE of 0.43 measured from play) is gone; the credit window
 * reaches the number through what the firms can actually deploy (their line
 * room and reserve, positionOf).
 */
export declare function marketAppetite(s: GameState): number;
/**
 * THE MONTH'S DRY-POWDER RATIO (step 10.10), recorded once at the month's
 * close (sim.ts tickMonth, after the views are forgotten, so each firm's
 * position is the remembered one of the closed month): over the living firms
 * that bid for buildings (the town's builders work their own schemes),
 * Σ deployable / Σ (deployable + invested equity), invested equity being the
 * book's mark less its debt [D: Preqin dry powder / AUM]. An empty street has
 * no money in the room: it records 0. Kept in the save, so a resumed game
 * reads against the same record [K: a market's sense of normal does not reset
 * when someone reloads].
 */
export declare function recordDryPowder(s: GameState, parcels: ParcelTable): void;
/** The firm that owns this parcel, if any. */
export declare function ownerOf(s: GameState, bbl: string): Rival | null;
/**
 * One month of the competition.
 *
 * Order matters and mirrors the real thing: mark the book, service the debt,
 * then decide whether you are a buyer or a seller — and if the answer is
 * neither because the bank is calling, you are a forced seller and the whole
 * market finds out.
 */
export declare const NEW_FIRMS: {
    name: string;
    style: LegacyStyle;
}[];
export declare const HOUSES: string[];
export declare const namePool: () => string[];
export declare const SPREAD_FULL = 3.5;
/**
 * DISTRESS CAPITAL RAISES WHEN LEVERAGE DOES NOT (Oct 2026). With the coupon
 * over the total return no levered fund can pitch, and the entry hazard was
 * zero — for years at a time in a high-rate world (163 of 360 months on one
 * seed, 6 new firms in thirty years against 20+ in calm ones). But the funds
 * that raise in exactly those years are the ones that do not need positive
 * leverage: vulture, contrarian and loan-to-own money that buys at a discount
 * (the RTC-era opportunity funds of 1990-95, the distressed raises of 2009).
 * They pitch at this share of a full window. Shape parameter, stated as such.
 * Measured on twelve seeds: new firms in thirty years went from 2-25 to 6-25
 * (4242, shut 176 months: 2 -> 15; the calm seeds unchanged, draw for draw).
 * The money is real, so the towns it reaches build more: on the five seeds
 * it touched, jobs +6% and office rent +7% on the 12-seed paired baseline.
 */
export declare const DISTRESS_PITCH = 0.3;
export declare const DEPLOY_YR = 2;
/**
 * NEW CAPITAL ENTERS BECAUSE THERE IS MONEY TO BE MADE — AND STOPS WHEN THERE
 * IS NOTHING TO BUY.
 *
 * The old rule was a floor and a window: refill only while fewer than 24 firms
 * are standing, at 4.5% a month, and only when the credit index is above 0.88.
 * Both halves were backwards. The floor is a rail holding the model up — a firm
 * count is an OUTPUT of how good this business is, not an input — and the
 * credit gate shut the door in precisely the years a first fund gets raised.
 * Nobody raised a real estate fund in 1988. Everybody raised one in 1992.
 *
 * WHAT REPLACED IT WAS RIGHT ABOUT THE PITCH AND WRONG ABOUT THE CEILING, and
 * the comment that used to sit here asserted a plateau that had been measured
 * on a frozen world. Re-run alive, six unplayed centuries: living firms go
 * 32.3 · 31.2 · 30.5 · 30.7 · 28.2 · 30.5 · 28.3 · 32.2 · 33.3 · 35.2 by decade
 * — flatter than the frozen run made it look, but drifting UP by about three
 * firms a century with nothing in the rule capable of saying no. The mechanism
 * the old comment credited cannot say no either: capital arriving compresses
 * cap rates, but `marketAppetite` is a MEAN over firms — it is how hard the
 * AVERAGE firm is leaning in — so twice as many bidders with the same
 * temperament reads to it as exactly the same market. The number of shops in
 * the room does not appear in the expression at all.
 *
 * SO WHAT DOES LIMIT HOW MANY FIRMS A CITY THIS SIZE CARRIES? Not capital and
 * not spread. PRODUCT. Measured over 300 firm-years of three unplayed
 * centuries: the town turns over 7 to 21 buildings a year, with no trend across
 * a hundred years, while the number of firms drifts from 31 to 42 — so deal
 * flow per firm falls from 0.58 to 0.43 a year and the correlation between firm
 * count and deals per firm is −0.29. A shop on this street buys HALF A BUILDING
 * A YEAR. That is the ceiling, it is nameable, and it is the one a real market
 * runs into: you cannot raise a fund into a town where forty other people are
 * already fighting over fifteen trades, because the pitch meeting ends at "and
 * what exactly are you going to buy".
 *
 * The three terms below are therefore all fractions of one, they multiply, and
 * the clock is the clock:
 *
 *   LEVERAGE  — is the total return (going-in yield plus underwritten rent
 *               growth) above the coupon, and by how much of as good as it
 *               gets. Against the coupon rather than the mortgage
 *               constant because a first fund buys interest-only; see debt.ts.
 *   PRODUCT   — is there anything to deploy into, against what a fund needs to
 *               deploy. This is the term that closes behind the fund that
 *               raised on it, and it is monotone in firm count by construction.
 *   THIN      — is anybody bidding. `marketAppetite` reads 1.0 at the
 *               street's median dry powder (step 10.10; the p10 0.79, p50
 *               1.27, p90 1.68 measured here were of the old style-temper
 *               expression). A thin market both makes the pitch and makes it
 *               true. The 1.5 ceiling on it is a guard: appetite has to fall
 *               below 0.67 of the street's normal dry powder to touch it.
 *
 * The old expression carried a `Math.min(0.5, ...)` on the answer, which is
 * what a rail looks like: a hazard that has to be clamped is a hazard nobody
 * can read. Three fractions of one and a fourteen-month clock cannot exceed
 * 1/14, so there is nothing left to clamp.
 *
 * WHAT IT PRODUCES, six unplayed centuries, world kept alive: living firms go
 * 27.7 · 23.3 · 21.0 · 21.0 · 19.8 · 17.7 · 17.3 · 17.3 · 17.7 · 18.2 by decade
 * and 38.3 have ever existed by year 100. It converges — the last five decades
 * sit inside a firm of each other — and it converges because the product term
 * is monotone in the count and nothing else in the rule is. The counterfactual
 * says which term is doing it: with `product` forced to 1 and everything else
 * unchanged the street runs 27.8 · 29.3 · 28.5 · 28.3 · 27.5 · 25.5 · 26.0 ·
 * 27.5 · 27.0 · 26.0 and 49.3 firms have ever existed. So this town carries
 * about eighteen shops, the number is an OUTPUT of how many trades a year there
 * are to go round, and it is not a floor, a cap or a target.
 *
 * THAT MEASUREMENT DID NOT SURVIVE THE CAP-RATE RE-LEVEL, and nothing noticed
 * until `pnpm firms` failed on PR #165. Re-run on #164 and #165 (6 seeds x 100
 * years, no player): 29.7 · 27.0 · 21.3 · 12.5 · 10.0 · 8.7 · 7.8 · 5.8 · 6.0 ·
 * 5.0 and 29.7 · 27.0 · 21.0 · 13.0 · 11.2 · 9.5 · 6.5 · 5.0 · 3.8 · 3.3. The
 * leverage term read ZERO in 59% of months, because the going-in cap had
 * fallen under the coupon in most of them (see SPREAD_FULL), and three
 * quarters of all exits were empty-book wind-ups: entrants that handed their
 * first close back before buying anything, and incumbents that sold down on
 * the hold clock and whose committees then refused every building on the
 * same going-in test (the committee's spread is its mind's premiumPp). With the pitch, the committee
 * and the investment period each reading what the business reads, same six
 * seeds: 29.7 · 28.0 · 25.2 · 18.2 · 14.5 · 13.8 · 12.8 · 10.3 · 10.3 · 12.0,
 * no seed under 8 after year 30. Entry still answers to product: this is the
 * street thinning from an opening roster the town's deal flow never carried
 * to the dozen or so it does, not a floor.
 */
/**
 * Entry pitch — leverage × product × thin, as a monthly hazard against RAISE_M.
 * Exported so `pnpm firms` can assert the raise is still able to say no.
 */
export declare function firmEntryPitch(s: GameState): {
    leverage: number;
    product: number;
    thin: number;
    pitch: number;
    traded: number;
    firms: number;
    slots: number;
    /** The coupon is over the total return: only distress capital raises (DISTRESS_PITCH). */
    distress: boolean;
};
/**
 * THE PEOPLE WHO LEAVE (competitor rebuild step 9.11). The commonest spinout
 * in this business is a partner who goes to raise a fund in their own name.
 * It used to be a hashed one-in-twenty a year for any firm ten years old with
 * four buildings; now it is a person, on one of two events:
 *
 *  (A) BLOCKED: at its fund's close (closeSponsorFund) the second principal
 *      leaves when there is no seat to rise to while the new fund invests
 *      (the lead does not reach RETIRE_AGE before its investment period
 *      ends), the firm's record beats the street's (a record worth carrying:
 *      where the fund-growth law gives growth above the pools'), they have
 *      two years in the seat (the least record r is read on), and the
 *      first-close law on that record gives at least a quarter of a typical
 *      first close (the founders' quarter rule). One per close.
 *  (B) THE PARENT ENDS: on a failure, a wind-up, an absorption or a sale,
 *      each principal under RETIRE_AGE with two years in the seat whose
 *      money-weighted return over that tenure matched the street's over the
 *      same window goes out to raise on it.
 *
 * Either way the person goes onto `founderBids` and still waits for the
 * month's entry progress and a seat on the street (maybeNewFirm, firmSeats):
 * a crowded street refuses them like anybody else. They take their name (the
 * firm is the surname and a house word), the parent's outlook and forecast
 * record (their training), and 1/people of its record and lender file [D].
 * No RNG; no feud.
 */
/** Months in the seat before a principal has a record of their own: the two years r is read on (fundSize.ts) [D]. */
export declare const MIN_TENURE_M = 24;
/**
 * (B) THE PARENT HAS ENDED (call after its record closes, or before a sale
 * reopens it): each principal who qualifies goes out to raise.
 */
export declare function spinOnEnd(s: GameState, r: Rival): void;
/**
 * THE SHARE OF A YEAR'S REAL-ESTATE CAPITAL A FIRST-TIME SPONSOR RAISES:
 * first-time funds took about 6% of the capital closed-end real-estate funds
 * raised in a typical year (Preqin, 2015-2023: 4-10%, falling in tight years).
 * Calibration. [S]
 */
export declare const FIRST_TIME_SHARE = 0.06;
/** What a first-time sponsor raises this year from the sources open to it: FIRST_TIME_SHARE of their year's money. */
export declare function firstCloseOf(s: GameState, ids?: string[]): number;
/** What first-time sponsors have raised this calendar year (step 7 PR 7.17). */
export declare function firstClosedThisYear(s: GameState): number;
/** A first close was raised: it counts against the year's first-time money (firstCloseOf). Mutates the state. */
export declare function noteFirstClose(s: GameState, amt: number): void;
/** A firm's net equity: its book at the mark less its debt, plus its cash. */
export declare const eqOf: (r: Rival) => number;
/**
 * A SUCCESSOR FUND. Firms raised once, at founding, and never again — so the
 * year's investor money went mostly unused (~$40M of pool at month 0, ~$200M
 * by month 48) while the street's buyers sat on almost no cash. A living
 * sponsor raises its next fund once the current one is mostly invested: the
 * standard LPA successor-fund clause bars a new fund until about 70-75% of
 * commitments are invested or reserved [S: ILPA Principles 3.0 (2019),
 * successor-fund restriction; Proskauer, "Successor Funds" (2021): 70-80%
 * typical], so the trigger is dry powder (free cash plus uncalled) under a
 * quarter of the capital in the firm.
 *
 * ONE RULEBOOK with the player's fund (fund.ts fundRaiseQuote): only while the
 * street takes a raise (firmEntryPitch), only from the pools the firm's band
 * opens, and sized by the last fund and the record since — how a dollar did
 * with the firm's partners against the street since its last close, five
 * years at most, on the fund-growth law a spinout's first close also reads
 * (fundSize.ts) — no larger than what the pools have left. A raise too
 * small to be a fund is not a raise (the founders' quarter-of-a-close rule).
 *
 * A FIRM RAISES FROM THE MONEY IT IS (2026-11-28, playtest wave 2). The band
 * ladder is how a sponsor sells a fund to outside LPs on its record. It is the
 * wrong test for a life company's general account, a pension plan, an
 * open-end core fund's institutions, a listed REIT's follow-on or a family's
 * own money: those firms ARE the "Large pensions, insurers..." / "Endowments
 * and smaller pensions" / "Family offices" money (OWN_POOLS). Gated by the
 * band, every core, family and REIT firm of seed 12007 was rated Unknown or
 * Emerging — Unknown opens nothing, Emerging only the savers' local pool, $2
 * in years 0-1 — so none raised a dollar after spending its opening cash in
 * months 0-4, the pensions' and endowments' $53M a year went unraised through
 * month 24, and by month 8 every one of them sat at its cash reserve: the
 * tape's rooms held no cheap-capital bid, and developers and vultures won them
 * at 9.9-12.3% caps against a 7.3-9.5% market (the playtest's F21: six bids on
 * a let building 29% under its appraisal at 13-14% caps). The same firms given
 * cash bid 6.7-7.9%. Their own pools open whatever the band. A GP sponsor
 * (pe, opp, vulture, merchant, developer, slumlord, foreign, owner-user)
 * keeps the ladder, and so does the player, whose own circle is friends and
 * family.
 *
 * THEIR OWN MONEY IS THE ALLOCATION TO THE STOCK THEY MANAGE, NOT A FUND
 * (2026-11-29, F21 capital). The own pools were shared pro rata to the equity
 * of the claimant firms alone, and drawn as a successor fund the size of the
 * firm. So the handful of named core, REIT and family firms, holding 5-11% of
 * the town's built stock, took the whole city's pension, endowment and family
 * allocation every year — in month 1, because the opening's 6-16% dry powder
 * is under the 25% trigger: seed 12007, month 1, pension $26.0M of $26.0M
 * drawn, core equity +$12M (+19%) in one month. Every such raise opened a
 * closed-end investment period (fundM, uncalled), and a fund in its period
 * recycles rather than distributes (tickRivals), so firms that raised every
 * year never paid out income again. Measured (seed 12007, the player idle): core
 * books $81M -> $121M at month 6, $224M at month 24, $948M at month 120; family
 * $46M -> $821M; core cash $13M -> $194M; by month 58 the cheap-capital firms
 * sat on $15-80M of cash and commitments each, out of the player's room on
 * deal count. A pension fund grows its real-estate book by the allocation
 * to it, at a few per cent a year, not by doubling it.
 *
 * So: a manager's share of the year's allocation follows the AUM it manages
 * over the market the allocation is spread over — its built book over the
 * town's built stock, both at the appraisal a deed conveys (poolStock). That
 * reads, at seed 12007's opening, (26.0 + 20.8) / 2,538 = 1.8% of AUM a year
 * for a core fund or REIT, about 3% of its equity — the range the
 * institutions show [S~: NCREIF ODCE net contributions, 2010-2022, a few per
 * cent of NAV a year, negative in 2023; Nareit, US REIT secondary equity
 * offerings ~$25-45B a year against a $1.0-1.4T equity market cap, ~3%]. It
 * is paid in, not committed: an open-end fund's contribution, a REIT's
 * follow-on and a family's money go into the account and open no closed-end
 * investment period, so the firm keeps distributing as an open-end fund, a
 * REIT and a family do [S: a REIT must distribute 90% of its taxable income,
 * IRC §857(a); ODCE funds distribute their income return quarterly]. Drawn at
 * most once a pool year (ownYr), and only while the firm is short of powder
 * (the same 25% trigger).
 *
 * ...AND SO IS WHATEVER ELSE ITS NAME OPENS. What its band opened beyond its
 * own pools was raised as a sponsor's closed-end fund, sized at the firm's
 * whole equity (prior = fundSize ?? eq) and re-raised as soon as it was 75%
 * invested, each one reopening an investment period. With the own pools
 * fixed (above) that ladder was the whole of the street's remaining pump
 * (seed 12007, the player idle): Wentworth Trust, a family house, closed
 * $11.1M funds from the savers' pool at months 1, 12 and 22; Harbor Point, a
 * core fund, $10.7M at months 1 and 24; core equity still went $64M -> $603M
 * in ten years (25% a year) with $158M of cash and $123M uncalled at month
 * 120, family $36M -> $256M. A family office does not sell vintages to the
 * town's savers, and the outside money an open-end fund or a REIT takes —
 * a feeder, a non-traded share class — is perpetual equity, not a fund with
 * an investment period [S~: NAREIT on non-traded REITs; ODCE fund terms]. So
 * a firm that IS money draws every pool open to it the same way, its share
 * of each by the stock it manages, paid in; the closed-end fund on the
 * ladder is a GP sponsor's and the player's.
 */
export declare function maybeSuccessorFunds(s: GameState, parcels: ParcelTable): void;
/**
 * A SUCCESSOR FUND'S CLOCK STARTS TODAY (closeSponsorFund; step 6.05, D1 and
 * D2). The old fund keeps its buildings and its date: every deed the firm
 * holds now was bought by the fund it ran until today and is sold by that
 * fund's end, not the new one's, so each is pinned at the old vintage (a deed
 * already pinned, an older fund's or the opening book's, keeps its pin). The
 * firm's mind then reads the new fund's clock (firmMind.ts horizonOf) for
 * what it buys from here. Mutates the firm.
 */
export declare function startFundClock(s: GameState, r: Rival): void;
/** The investor types whose own capital a firm of this kind manages (maybeSuccessorFunds). */
type OwnPool = Exclude<InvestorSource, "ff">;
/**
 * WHOSE MONEY A FIRM IS: the investor types whose own capital this kind of
 * firm manages, open to it whatever its band. A sponsor sells a fund to
 * outside LPs on its record (the band ladder); a life company, a pension plan
 * or an open-end core fund is that institutional money, a listed REIT sells
 * its shares mostly to institutions, a family office invests the family's.
 * A non-traded REIT sells its shares to individuals through broker-dealers,
 * not to pensions or endowments, so its own pool is the town's individual
 * investors ("local"); the opening dealt from the data seats one (step 2b).
 * Keyed on the firm's kind of money (firmMind.ts sourceOf).
 * [D: investors.ts INVESTOR_TYPES labels; the roster's own descriptions,
 * rivals.ts FIRMS; S~: the NCREIF ODCE funds' investors are pension plans,
 * insurers and endowments; Nareit: listed REIT shares are mostly held by
 * institutions; S: Koijen, Shah and Van Nieuwerburgh, The Commercial Real
 * Estate Ecosystem (CEPR DP 20053, 2025), class non-traded REITs with
 * high-net-worth individuals as individual money; S: FINRA Rule 2310,
 * direct participation programs, governs their sale to retail customers
 * through broker-dealers; S~: Blue Vault's non-traded REIT sales data is
 * retail broker-dealer and adviser channels]
 */
export declare const OWN_POOLS: Partial<Record<CapitalSource, OwnPool[]>>;
/** Dry powder under this share of the firm's capital opens a successor fund: the LPA successor-fund clause, 70-75% invested [S: ILPA Principles 3.0 (2019); see maybeSuccessorFunds]. */
export declare const SUCCESSOR_DRY_SHARE = 0.25;
/** Share of a fund's commitments held back uncalled: a successor's, a first close's (maybeNewFirm), a land fund's and a capital wave's (step 6.21). [S: 30-50% reserve practice for closed-end vehicles; the midpoint.] */
export declare const SUCCESSOR_RESERVE = 0.4;
export declare function maybeNewFirm(s: GameState): void;
/** Funds raised abroad when a capital wave finds the town. */
export declare const FOREIGN_FUNDS: string[];
/**
 * THE CAPITAL WAVE IS MONEY, WITH NAMES (FORMULA_LEDGER #26). The swan
 * (blackswans.ts) is the world's: investors abroad decide to buy this town,
 * bringing a share of its book. It reached prices as a shift in EVERY bidder's
 * equity target — the family office down the street suddenly wanting a point
 * less — which is not what happened in 1986-91: the locals wanted what they
 * always wanted and were outbid. Now the money arrives as funds raised abroad:
 * one a month while the wave is coming in or holding, each a first close the
 * size any new fund raises (the owner's rule: cash, no buildings), until the
 * swan's share is raised. They are foreign-money profiles, whose equity target
 * (EQUITY_PREMIUM.foreign, 4.5 points) is the one offshore money really
 * accepts, so they win what they bid on and the cap reads off their prints.
 * When the wave turns their investors call it home: every one of their deeds
 * goes to the tape against that deadline, paced as a fund at term (windDown).
 * Its own money, not the city's pool.
 */
export declare function tickForeignMoney(s: GameState): void;
/** Names for the town's land funds: patient money that buys dirt and waits for the builders. */
export declare const LAND_FUNDS: string[];
/**
 * A LAND FUND IS RAISED WHEN THERE IS DIRT FOR SALE UNDER WHAT A HOLDER WOULD
 * PAY (FORMULA_LEDGER #24). The town's builders buy only lots they can build
 * on now; most dirt does not pencil today, and the buyer of it in every real
 * market is patient money — land funds and speculators who buy to sell to the
 * builder who comes later (Titman 1985; Capozza & Helsley 1990, the option to
 * wait). None opens with the town: the opening seats the building lessors
 * Census CBP counts (initRivals), and until a land fund is raised the land
 * survey asks the one that would be (propmarket.ts landSurveyPrints). They
 * come when the tape shows lots listed below what a land fund would hold them at
 * (holdValueFor, at a land fund's equity target and no lean) and the funds
 * already here cannot pay for them: that pipeline is what a first-time
 * sponsor raises against.
 *
 * A NEW FIRM ENTERS SMALL (owner's rule): cash and no buildings, its first
 * close the smaller of the pipeline it saw and the bottom of the street's
 * first-close band (maybeNewFirm's $4M at the opening's dollars, scaled to the
 * island) — never more than the city's pool has left. It raises on the same
 * raise as any first close (RAISE_M): a sponsor's study is read once every
 * RAISE_M months, the time a raise takes, instead of a hashed 1-in-RAISE_M
 * coin each month. Hash draws: the rivals stream is untouched unless a fund
 * is raised.
 */
export declare function maybeLandFund(s: GameState, parcels: ParcelTable): void;
/**
 * THE MOST ANY LAND FUND IN TOWN WOULD PAY FOR THIS LOT, among the funds with
 * money to spend: the call an owner of unripe dirt gets (sim.ts landSales).
 */
export declare function landFundBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord): number;
/**
 * WHAT THE REVENUE WOULD TAKE ON THIS SALE, without taking it.
 *
 * The pure half of `gainsTax`. It exists because a sponsor deciding WHICH
 * building to sell has to know what the closing actually puts in the account,
 * and the decision had been reading a different number from the settlement.
 * Measured over 1,385 forced sales on six unplayed centuries: the decision
 * believed it would net $5,092.8M and the settlements paid $3,385.3M, the
 * $1,684.1M difference being exactly this tax — the modelled proceeds were 50%
 * high, and 224 of the 843 sales that "covered the hole" settled short of it.
 * That is one quantity with two answers, and this is the one answer.
 *
 * THE LAW A PRIVATE HOLDER SELLS UNDER (step 5 PR11; holderFloor.ts). It was a
 * flat 25% of the price over the building's share of the book, whoever the
 * firm was. Now the firm is taxed as what it is (holderFloor.ts
 * firmTaxStatus, read off its kind of money): a pension account, a REIT and a
 * closed-end fund pay nothing at the entity; a family's or an operator's LLC
 * passes the gain to people, the depreciation it took at the recapture rate
 * and the rest at the year's capital-gains rate, with the net investment
 * income tax from 2013; a corporation pays its rate on all of it (35% to
 * 2017, 21% from 2018). The gain is the price less the cost of selling
 * (streetSaleCost) over the ADJUSTED basis: the building's share of the book
 * (basisShare — the book is aggregate) less the depreciation taken on it,
 * straight line on the building's share of that cost (tax.ts
 * depreciableBasis) over the class's life [S: §168(c)], for the years since
 * the deed last traded on the record (holderFloor.ts lastSale), or since the
 * firm was founded if it never has. A deed with no record has no building to
 * depreciate. No RNG.
 */
export declare function gainsTaxOn(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, price: number): number;
/**
 * TAX ON A GAIN, the way the player pays it — and charged.
 *
 * The street used to compound capital gains tax-free for a hundred years while
 * the player paid on every disposal. Charged at what `gainsTaxOn` predicts, to
 * the dollar: the decision and the settlement read one number.
 * Call it BEFORE the deed comes off `r.bbls`; see basisShare.
 */
export declare function gainsTax(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, price: number): number;
/**
 * A DEVELOPER PICKS UP SOMEBODY ELSE'S FRAME.
 *
 * You are not the only person in town who reads the receiver's list. A stalled
 * building that sits long enough gets taken out by a firm with the balance
 * sheet to finish it — which is what stops the map filling with permanent
 * monuments to dead sponsors, and what makes the good ones worth moving on.
 * They pay for the site and the steel and inherit the bill for the rest.
 */
export declare function rescueOrphan(s: GameState, parcels: ParcelTable): void;
export declare function reviewOwnSites(s: GameState, parcels: ParcelTable, r: Rival): void;
/**
 * THE GROUNDBREAK ITSELF, once a firm has decided. Lifted out of
 * `startOwnJob` unchanged so a firm run by an outside AI breaks ground
 * through exactly the same lines — the demolition, the job on the city's
 * books, the delivery queue, the order book netted — rather than a parallel
 * copy. Draws nothing from the RNG.
 */
export declare function breakGround(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord, use: DevUse, plan: DevPlan, redev: boolean, 
/** A conversion of the standing shell (COMPETITORS_PLAN.md #9), not a teardown. */
reuse?: boolean, 
/** The deal's investors as the firm read them deciding (dealPartners); read here when absent. */
deal?: JvDeal): void;
/**
 * THE PAPER GOES WITH THE DEED — the one place that says so, called by every
 * path that takes a building off a firm.
 *
 * Eight sites remove a BBL from a rival: a sale to the player, a sale to
 * another firm, a sale to Hartford, a deed in lieu, a note holder taking title,
 * four auction outcomes, and a portfolio trade. Three of them cleared the
 * firm's per-BBL records and five did not, which is how a firm ended up with
 * eleven files open on buildings it did not own. Chasing the five would have
 * left the ninth to be written wrong later; this is the call all of them make
 * now.
 */
export declare function forgetDeed(r: Rival, bbl: string, s?: GameState): void;
/**
 * A PLAYER DEED EXTINGUISHES EVERY STREET CLAIM.
 *
 * Legitimate settlement code pays the actual seller before calling this. This
 * is the title-office backstop: if an earlier path left a stale duplicate in a
 * second rival's book, recording the player's deed removes that impossible
 * claim rather than letting two firms finance and sell the same property.
 */
export declare function clearRivalClaims(s: GameState, bbl: string): void;
/**
 * ...AND THE DRAWER IS TIDIED ANYWAY, because a map that only grows is a save
 * file that only grows, and because a firm that owes nothing has no outstanding
 * paper by definition — no balloon will ever come back to close those files, so
 * nothing else would.
 */
export declare function pruneExtensions(r: Rival): void;
/**
 * ROOM LEFT ON THE FIRM'S OWN LINE — what it can still borrow against the book.
 *
 * A rival carries one debt number, so its revolver and its mortgages are the
 * same balance sheet seen from two sides; what a line draw actually buys is not
 * cheaper money but the fact that the firm did not have to do something worse.
 * Written down once because the balloon ladder and the cash-shortfall path were
 * both asking the question and only one of them was answering it.
 *
 * THREE WALLS, AND A BORROWER STOPS AT THE NEAREST. The first is the firm's
 * own target: its style's maximum leverage, less two points, because touching
 * a covenant is a default and nobody draws to it. The second is the BANK's
 * covenant, the same one the player's line obeys (credit.ts LOC_LTV, lineSizing):
 * total debt within 60% of gross asset value, the total-leverage covenant
 * public REITs' credit facilities "overwhelmingly" carry (Goodwin 2025) [S],
 * with gross assets counted the player's way — the book at its mark, work in
 * place on its own jobs, and cash that is not drawn on the line. This used to
 * be the firm's own target alone,
 * so a merchant builder (0.80) or an opportunity fund (0.88) drew its line to
 * leverage no bank writes a revolver to: measured at month 60 on seed 12007,
 * 10 of 65 firms had line room past 60% of their book plus free cash ($4.48M
 * of borrowing capacity the player could not have had on the same balance
 * sheet; 19 firms and $25.96M against the book alone).
 * One rulebook (PARITY_PLAN.md): the firm may stop short
 * of the bank's ceiling — its own target is still its own — but it cannot
 * borrow past it. The third is the credit market
 * — `streetRefiProceeds` applied to the whole book, which is the same advance
 * rate, coverage and debt-yield walk the balloon itself has to pass. A firm
 * whose income has stopped covering its debt service cannot borrow more against
 * that income however much headroom its LTV shows, and leaving that test out
 * would repeat the fault `acquisitionLoan` documents two hundred lines down:
 * a borrowing capacity read out of a personality table with no lender in the
 * room.
 *
 * WHAT IS NOT MODELLED: a revolver is dearer than a mortgage, and this engine
 * prices all of a firm's debt at one spread (RATE_SPREAD). A firm running on
 * its line therefore pays less carry here than it would in life. Fixing that
 * needs a second rate on `Rival`, which is a field this change does not own.
 * And the player's room under the covenant is scaled by the bank's cut for
 * the credit cycle, the sponsor's standing and the bank's appetite (credit.ts
 * lineSizing `k`), where the street's availability leg is the market walk
 * above: the ceiling is one rule, the availability under it is still sized
 * two ways (BANKING.md, rival per-loan debt handoff).
 */
export declare function lineRoom(s: GameState, r: Rival, aum: number, noiYr: number, landV: number): number;
/** What the investor base could be asked for today — WITHOUT asking. */
export declare function recallable(s: GameState, r: Rival): number;
/**
 * WHICH DESK HOLDS THE PAPER ON ONE OF THEIR BUILDINGS.
 *
 * The engine does not know, and says so — the same admission
 * `chargeSponsorFailure` already makes about a dead firm's term debt, and
 * allocated by the same rule so there is one story about whose paper this is:
 * a bigger book holds more of this town's mortgages. Deterministic per
 * building so the desk that grants an extension is the desk that eats the loss
 * if the extension is refused.
 */
export declare function deskFor(s: GameState, r: Rival, bbl: string): string;
/**
 * WHICH DESK LEADS THE WORKOUT ON A DEAD FIRM'S BOOK.
 *
 * The one holding the largest piece of it, by the same per-building allocation
 * `deskFor` makes everywhere else — a bigger book holds more of this town's
 * paper — so the bank that ends up a landlord is the bank that lent the most.
 * Exported for `portfoliosale.tickPortfolios`, which is where a receiver puts a
 * whole relationship out as one ticket. It is exported in that direction and
 * not the other because rivals.ts must not import portfoliosale.ts: that file
 * already imports this one, and a cycle between them is a temporal-dead-zone
 * bug waiting for the first module-scope const either of them adds.
 */
export declare function receiverDeskFor(s: GameState, parcels: ParcelTable, r: Rival): {
    desk: string;
    owed: number;
};
/**
 * RESCUE EQUITY, AND WHY IT IS RECALLED DISTRIBUTIONS.
 *
 * A capital call is the single most common outcome of a real workout and this
 * street had no way to make one. It is also the thing that separates patient
 * old money from a merchant builder: when the balloon lands, a family office
 * writes a cheque and a builder who was paid out at his last delivery has
 * nobody left to ring.
 *
 * The well is what the vehicle has already returned to its investors, because
 * that is what an investor base will fund a protective call out of. It is not
 * a metaphor — RECALLABLE DISTRIBUTIONS are a standing provision in nearly
 * every limited partnership agreement in this business, normally capped at
 * something near 100% of what has been distributed during the investment
 * period, and this is exactly that clause. It needs no new bookkeeping because
 * `distributed` is already tracked, and it is self-limiting by construction: a
 * sponsor who has never returned a dollar cannot raise a rescue round, which
 * is true and is why the youngest, most levered shops should be the ones that
 * die rather than the ones that get bailed out.
 *
 * The share is a fact about the VEHICLE, not a dial (step 10.07: it reads the
 * firm's kind of money, firmMind.ts CapitalPool) [D]:
 *   · principal and single-investor money recalls all of it: it is the
 *     principal's own money, or one investor's mandate, and always was;
 *   · a pooled vehicle recalls only while it is a closed-end fund inside its
 *     investment period — that is when the LPA's recycling and recall clause
 *     runs [S~: ILPA Model LPA (2020), "Recallable Distributions", limited to
 *     the investment period]; an open-end fund or a listed company redeems
 *     or issues shares, it does not recall what it paid out, and a closed-end
 *     fund past its period has nothing it may recall;
 *   · deal-by-deal money recalls nothing: each deal's investors were paid out
 *     at its sale and the partnership wound up with them.
 *
 * Uncalled commitments live on `Rival.uncalled` and are drawn through
 * `callCapital` before recalled distributions.
 */
export declare function recallShare(s: GameState, r: Rival): number;
/**
 * Ring the investors. Returns what actually arrived.
 *
 * A SPONSOR DOES NOT CALL MONEY HE KNOWS WILL NOT CLOSE THE GAP. The well is
 * finite and it is recallable ONCE; drawing half of it, failing anyway and
 * handing the building back burns the only rescue the vehicle had. Measured
 * over 128 balloon capital calls on six unplayed centuries, 53 of them — 41% —
 * were exactly that: money out of the partners' pockets, the gap still open, a
 * deed in lieu the same month, and a well that could no longer be drawn when it
 * would have mattered. The sufficiency test therefore lives at the CALL SITES,
 * against `recallable` above, and this function only moves money once the
 * decision has been taken.
 */
export declare function callCapital(s: GameState, r: Rival, want: number): number;
export declare function marketAssetToRaise(s: GameState, parcels: ParcelTable, r: Rival, need: number): boolean;
/**
 * WHETHER A FIRM UNDER PRESSURE RINGS YOU FIRST, AND AT WHAT. listUnderDuress
 * acts on this and test/firm-mind.mjs checks it, so the decision and the
 * check of it are one function, not two copies of a formula.
 *
 * PRICED ON THE DEED THAT CONVEYS, not the firm's class-model mark. The
 * duress discount is off what a buyer gets — this roll, this grade, less the
 * distress notch (conveyedValue) — and the class mark ran up to 2.6x the
 * market appraisal on an emptied building, so a "motivated" seller asked
 * over the tape (test/appraisal.mjs; the voluntary listing made this move
 * long ago, HANDOFF 0f).
 * ...AND ON THE ROLL THAT CONVEYS. The deed's value rests on a drawn rent
 * roll; pricing on one draw and stamping the listing with another (sim.ts
 * stampListing at month end) gave the buyer a different building from the
 * one priced: a "motivated" quiet sale asked 105% of the deed it handed
 * over. The vessel the ask is struck on is the roll the listing carries.
 *
 * THE QUIET CALL FIRST. A sponsor with a few weeks of road left would rather
 * sell to one buyer it can name than put "motivated" on the tape and have
 * every vulture in town price its failure. If you are a buyer it can name —
 * you own buildings here, or you have traded with it — it rings you before
 * the listing goes up, and you alone can take it for two months. How much it
 * gives away is how desperate it is: months in arrears and how far over its
 * own covenant it is take the price from 95 cents of the deed to 75. A firm
 * you insulted is not calling you at all.
 * WHETHER IT RINGS IS ITS OWN SUM (2026-11-10): it was a coin, 25-70% by
 * the firm's Secrecy. The firm's broker tells it what the room would pay
 * on the tape today (propmarket.ts forcedSalePrice: the best named bid, or
 * nothing); it rings you when what it would ask you privately is at least
 * that — when the room would pay more, it lists.
 *
 * AND WHAT THE SALE WOULD FETCH IS THE PRICE ON THE ROUTE IT TAKES
 * (2026-12-04). An empty room today is not a building worth nothing. The
 * route is the call when it rings you (its private ask), the room when the
 * room pays more (its bid), and otherwise the tape at the deed's own value,
 * where it takes any bid; `price` is what that listing asks. Every decision a
 * firm takes on what selling the building would bring reads this one number:
 * whether a sale raises cash (marketAssetToRaise, a balloon's sale rung) and
 * whether the building is under water (deedInLieu). They read the room's bid
 * alone, which is 0 when every firm that could bid is under stress itself
 * (propmarket.ts bidRound): on seed 12007's squeeze (38 of 40 firms stressed
 * at once) every sale was refused as raising nothing — 0 forced sales and 0
 * calls in 24 months, where the call would have netted $222K-1.52M (p10-p90)
 * after the loan and the cost of selling — and 127 buildings with loans at a
 * median 50% of the deed's value (p10-p90 26-71%) were handed back as if they
 * were under water. Now it rings you 19 times, and 11 go back with the keys,
 * each at 73-88% of the deed: over what the call would net.
 *
 * Reads the state and writes none: the roll is drawn on the deed's private
 * stream (leasing.ts conveyedDeed) and the room is asked, not sold to.
 */
export interface DuressOffer {
    /** the record that conveys, and the deed as it conveys (roll, grade, condition) */
    rec: ParcelRecord;
    deed: ReturnType<typeof conveyedDeed>;
    /** the deed's value as disclosed: what the buyer's appraisal reads */
    v: number;
    /** what the room would pay on the tape today (forcedSalePrice): the best named bid, at most v; 0 when nobody bids */
    heard: number;
    /** 0-1: months under stress and how far over its own covenant */
    desperate: number;
    /** what it would ask you privately: 95 cents of the deed, down to 75 as it gets desperate */
    quietAsk: number;
    /** you are a buyer it can name: you own a building here, or have dealt with it */
    credible: boolean;
    rings: boolean;
    /** the gate that kept it from ringing you; absent when it rings */
    why?: "no standing" | "the room pays more" | "brokers off";
    /** the route the sale takes: it rings you ("call"), lists at the room's bid ("room"), or, nobody bidding, lists at the deed's value ("tape") */
    route: "call" | "room" | "tape";
    /** what the sale would fetch on that route, which is what its listing asks: quietAsk, the room's bid, or the deed's value */
    price: number;
}
export declare function duressOffer(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord, opinion?: boolean): DuressOffer;
/**
 * TEST HOOKS (test/firm-mind.mjs, test/empty-room.mjs): each ring decision
 * as listUnderDuress took it, with the listing it put up (`seen`), and each
 * building marketAssetToRaise weighed, with the offer and what the sale would
 * net (`weighed`, and the one it listed), so a check reads the decision the
 * firm acted on rather than re-deriving it after the month has moved on. Off
 * in the game: one branch on each, and they touch no number the game reads.
 */
export declare const duressProbe: {
    seen?: (r: Rival, o: DuressOffer, li: Listing) => void;
    weighed?: (r: Rival, c: {
        bbl: string;
        rec: ParcelRecord;
        o: DuressOffer;
        net: number;
    }[], listed?: string) => void;
};
/**
 * WHAT SELLING THE BUILDING WOULD LEAVE TO PAY ITS LOAN: the price on the
 * route the sale would take (duressOffer) less the cost of selling
 * (streetSaleCost). A loan at or over it is under water (deedInLieu).
 */
export declare function routeSaleNet(o: Pick<DuressOffer, "price">, s: GameState): number;
/**
 * THE LEAST A SALE UNDER DURESS TAKES (2026-12-04): the lowest price, in
 * thousands, at which the sale nets the firm more than nothing (disposalNet:
 * the mortgage, the line, the tax and the cost of selling all paid). A firm
 * lists a building to raise cash only when the sale on its route nets some
 * (marketAssetToRaise, a balloon's sale rung), and the listing then took any
 * bid (reserve 0), so a bid that came in once the room woke up closed under
 * the price the sale was weighed at and the firm funded its own closing:
 * seed 550991, firm-only, a tape listing at $4.559M sold for $2.181M, the
 * line took everything over the mortgage, and the firm paid the selling cost
 * and the tax out of an account already short. Under this floor no bid
 * closes; over it the firm still takes any bid. It also keeps the mortgage
 * whole: under the payoff no sale closes without the lender's consent, which
 * is listShortSale's route. [D: disposalNet solved for its zero; no new
 * number.] `price` nets cash (the callers' guard); where it does not, the
 * floor is the price itself.
 */
export declare function duressReserve(s: GameState, r: Rival, bbl: string, price: number, rec?: ParcelRecord | null): number;
/** Put one named building on the tape at a motivated seller's price — or ring you with it first (duressOffer). `o` is the offer a caller already weighed the sale on. */
export declare function listUnderDuress(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord, o?: DuressOffer): true | undefined;
/**
 * WHAT A LENDER ASKS FOR A BUILDING IT DID NOT WANT.
 *
 * A bank holding real estate owned is not a seller at market; it is a seller at
 * whatever clears its balance sheet, and how badly it needs to clear depends on
 * its capital position. That is the whole of it, and every term in it is a
 * number this engine already has rather than a haircut chosen here.
 *
 * The two ends are both real prices:
 *
 *   A FLUSH DESK ASKS THE MARKET. It can afford to hire a broker, run a proper
 *   marketing period and wait for the right buyer, so what it wants is the
 *   building's mark. `lenderHealth` calls this one "flush and looking for
 *   paper"; `deskWillExtend` says the same thing as a boolean.
 *
 *   AN IMPAIRED DESK ASKS THE LOAN BASIS. Not a cent less and not a cent more:
 *   selling at the carrying value is the number that makes the charge-off go
 *   away, and its regulator is reading the same page. Where the loan is
 *   underwater the basis is above the market and it takes the market anyway,
 *   because it needs the asset gone more than it needs the number — so the ask
 *   is bounded by the mark either way.
 *
 * `lenderPressure` interpolates: 0 at 1.15x the desk's own capital target, 1 at
 * 0.30x, and it sits below target 25.4% of the time and below 0.7x 5.5% (the
 * measurement is in lenders.ts). So the discount a buyer gets is
 * `pressure x (mark - basis)` and it is ZERO from a healthy bank — which is why
 * the buying window opens when the banks are broken and not before, and why the
 * fattest discounts come off the books of desks that foreclosed a CONSERVATIVE
 * borrower, whose loan basis was low to begin with.
 *
 * There is no floor and no invented band. The previous version asked
 * `mark x rrange(0.72, 0.88)` regardless of who was holding it, which is a
 * constant chosen to make a distress sale look like a distress sale.
 *
 * Measured over 317 receiver listings on three unplayed centuries: the discount
 * off the mark runs p50 0.0%, p90 11.9%, maximum 30.0%, and 66% of them carry
 * no discount at all because the desk behind them was fine. `lenderPressure` is
 * above zero 32.9% of lender-months and pinned at 1 in its top decile, so the
 * window is real, it is not always open, and it is widest in exactly the years
 * the whole street is failing. That is the shape a buying opportunity should
 * have: it is not a bonus, it is somebody's bank in trouble.
 */
/** How long a desk gives it. A bank with capital markets it properly; one with
 *  the examiners in the building wants it off the books this quarter.
 *
 *  Step 6.09: a healthy desk gives its broker two listing terms, a desk with
 *  the examiners in one: LISTING_TERM_M x (2 - pressure) [D: the listing term,
 *  scaled by the desk's own pressure read; 12 months at none, 6 at full]. It
 *  was a random 6-12 months plus up to 6. */
export declare function reoTerm(s: GameState, lender: string): number;
/**
 * HAND ONE BACK.
 *
 * The civilised exit, and the one thing a sponsor can always do that a forced
 * sale cannot: it needs no buyer, no marketing period and no cash. The keys go
 * to the desk that holds the paper, the loan goes with them, and because the
 * debt is non-recourse whatever the building is short by is the LENDER'S loss
 * — which is the entire economic content of non-recourse and was previously
 * something only the player could do (workout.deedInLieu).
 *
 * WHICH BUILDING: the one the market likes least. A sponsor keeps what he can
 * refinance and gives away what he cannot, so the choice is made on the ratio
 * of what a desk will lend against the asset today to what the asset is
 * marked at — the same `streetRefiProceeds` that decides the maturity itself,
 * asked of every building on the list.
 *
 * The building goes on the tape as the bank's, not the firm's: no `sellerId`,
 * because the firm no longer owns it and negotiating with them for it would be
 * negotiating with somebody who has nothing to sell.
 */
declare function deedInLieu(s: GameState, parcels: ParcelTable, r: Rival, why: string, only?: string): boolean;
/** The firm's hand-back, for the harnesses (test/empty-room.mjs): workout.ts's `deedInLieu` is the player's. */
export { deedInLieu as firmDeedInLieu };
/**
 * THE BALLOONS THAT LAND THIS MONTH.
 *
 * Every building whose paper comes due gets sized again from scratch, at the
 * same three desks and on the same three tests the player's own balloon walks
 * — `streetRefiProceeds`, which is `quote` with the two tests that are facts
 * about the PLAYER lifted off. So when a bank is impaired the street cannot
 * refinance either, which is the entire reason the banks were given books.
 *
 * The gap between what is owed and what the market will write is real money
 * and it is due now. AND THE ORDER IS THE ORDER A SPONSOR ACTUALLY WORKS IT:
 * pay it out of cash, draw the corporate line, ask the desk to extend, ring the
 * investors, hand it back. Only the last of those loses a building, and none of
 * them is a failure — a firm that shrinks at a maturity is a firm that survived
 * one.
 *
 * THE LINE COMES BEFORE THE PHONE CALL, and it did not. The balloon was tested
 * against cash on hand alone, so a firm with room on its own covenant walked
 * the whole ladder — fee, capital call, keys — with the money sitting there
 * undrawn. Measured over 2,375 balloon gaps on six unplayed centuries: 515 of
 * them, 21.7%, reached the extension-or-worse rungs with enough covenant room
 * to have covered the gap outright. Nobody hands a building back while their
 * revolver is undrawn.
 *
 * AND MOST OF THAT ROOM TURNED OUT NOT TO BE THERE. Re-measured with `lineRoom`
 * asking the second question as well — what a desk would actually advance
 * against the book's own income — 17.7% of gaps still show covenant room and
 * only 3.0% clear both walls and get covered by the line. The other four fifths
 * are firms whose LTV looked fine and whose income had stopped supporting more
 * debt, which is the condition a revolver is supposed to detect and the reason
 * this rung is a real rung rather than a free pass.
 */
export declare function tickMaturities(s: GameState, parcels: ParcelTable, r: Rival, aum: number, noiYr: number, landV: number): void;
/**
 * THE BOOKS ARE APPRAISED ONCE A YEAR (owner, Oct 2026: "everything can be
 * reappraised January 1st along with rival firms"). A private owner's
 * portfolio is valued by an annual appraisal, and its lender reads that value
 * until the next one or until a deal orders a new one (the open-end funds of
 * the NCREIF index appraise quarterly; the owner-operators and closed-end
 * books this street is made of, yearly). So a firm's book, its leverage and
 * its loan tests move in January steps and lag a turning market, which is the
 * appraisal lag real books have. Struck here, inside the tick only, so a
 * screen that reads a firm's book never changes it.
 *
 * It was also the single largest repeat in the month: every firm marked every
 * building every month (about a tenth of the tick).
 */
export declare function appraiseBooks(s: GameState, parcels: ParcelTable): void;
/** The deeds in quiet talks with a buyer (step 5 PR12c). */
export declare function quietTalkBbls(s: GameState): Set<string>;
/** A quiet sale near you is news whenever it happens (stakeIn). Mutates `s`. */
export declare function quietSoldNews(s: GameState, parcels: ParcelTable, seller: Rival, rec: ParcelRecord, buyer: Rival): void;
/** The own-book review's cadence: the annual business plan [S~]. */
export declare const OWN_REVIEW_M = 12;
/**
 * REIT SAFE HARBOUR (step 6.10): a REIT that sells a property it has held
 * under two years risks the prohibited-transactions tax, 100% of the net gain
 * [S: IRC §857(b)(6)(A); the safe harbour of §857(b)(6)(C)-(D) needs at least
 * two years held]. gainsTaxOn charges it.
 */
export declare const REIT_SAFE_HARBOUR_M = 24;
/**
 * WHEN A DEED WAS LAST BEFORE THE COMMITTEE (step 6.10): its last review, or
 * the month it was bought, or — for an opening deed with no purchase on
 * record — the month its loan was written, or the firm's founding. Shared by
 * the site review (reviewOwnSites) and the own-book review.
 */
export declare function reviewSince(s: GameState, r: Rival, bbl: string): number;
/**
 * A BUILD-TO-SELL MIND'S DEED IS AN EVENT (step 6.10) once in each state, not
 * every month after: when it has been delivered and is let (no space unlet
 * beyond what the market keeps empty — dealView's letting gap — so the
 * lease-up plan has nothing left to do) and it has not been reviewed since
 * delivery; or when it has been held its planned hold (mind.holdYears) and
 * not reviewed since. Replaces merchantExitReady's 18 and 42 months.
 */
export declare function sellerEvent(s: GameState, parcels: ParcelTable, r: Rival, m: FirmMind, rec: ParcelRecord, bbl: string): boolean;
/**
 * A WILLING SELLER'S TERMS (step 6.10): its reserve is what keeping is worth
 * to it plus the tax and the cost of the sale (sellerTerms, voluntary), and
 * its ask is its own read of what the market pays (plans.ts ownRead: its
 * income on the roll at its own cap read and comps), never under the reserve
 * (owner, 2026-12-04: asks from the seller's own situation, not the
 * appraisal; the broker's opinion of value only seeds the view). The trait
 * sheet's patience over the reserve is no longer the ask; the seller's line
 * from the ask down to its floor is the negotiation's (step 5).
 */
export declare function voluntaryTerms(s: GameState, parcels: ParcelTable | undefined, r: Rival, rec: ParcelRecord, bbl: string, bov: number): {
    reserve: number;
    ask: number;
};
/**
 * AT THE OPENING THE FIRMS' REVIEWS HAVE A PAST (2026-12-10), as the private
 * owners' do (sim.ts refreshListings). A firm puts ceil(n/12) of its book
 * before its committee a month, oldest first (tickRivals, the own-book
 * review), and a deed whose turn fell in the LISTING_TERM_M − 1 months before
 * the opening was reviewed then: if the firm's own read of what the market
 * pays beat what keeping is worth to it, it listed, and it is on the tape on
 * its listing agreement, dated the month it listed. Its review is stamped
 * that month, so the monthly cycle carries on where it left off. Before this
 * the cycle began in month 1, and the opening tape carried no firm's sale:
 * seed 12007, 128 of the firms' 215 buildings pass the sale test on day one,
 * and 38-66 were listed from month 3 on.
 *
 * Read at the opening's state (the record has no earlier market). A
 * quiet-capital firm takes the review's own route (QUIET_CAPITAL): a buyer in
 * the room whose number clears its reserve took the deed into private talks,
 * which are not on the tape; with none it listed. No RNG.
 */
export declare function openingFirmReviews(s: GameState, parcels: ParcelTable): number;
/** A willing seller's listing: its terms, its name, one listing term (LISTING_TERM_M, step 6.09) on its seller's line. Mutates `s`. */
export declare function listVoluntary(s: GameState, r: Rival, bbl: string, terms: {
    reserve: number;
    ask: number;
}, whyId?: number): void;
/**
 * A FORCED EXIT GOES TO THE OPEN TAPE: the seller's terms read in the month
 * it lists (propmarket.ts sellerTerms: never for less than clears the loan),
 * on a listing term the broker's contract sets. `news`: a routine listing is
 * news only where you have a stake (stakeIn); a quiet talk that fell through
 * is not announced. Mutates `s`.
 */
export declare function listForcedExit(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, bbl: string, reason: Listing["reason"], whyId: number | undefined, news: boolean, terms0?: {
    ask: number;
    reserve: number;
}, expiresM?: number): void;
/**
 * A LIVING FIRM'S MONEY FOR THE MONTH (tickRivals, after its own reviews): its
 * book marked and its record closed for the month, rent in, debt service and
 * deposit interest on the account, each deed's month on its ledger, and its
 * rows amortised. What the rest of its month reads comes back.
 */
export declare function rivalMoneyMonth(s: GameState, parcels: ParcelTable, r: Rival): {
    aum: number;
    noiYr: number;
    landV: number;
    interest: number;
    onDeposit: number;
    svc: {
        interest: number;
        amort: number;
        byRow: Record<string, number>;
    };
    byBbl: Record<string, {
        v: number;
        noi: number;
        cash: number;
    }>;
};
/**
 * THE FIRM'S PAYOUT, after its balloons (tickRivals): an empty book's debt
 * settled, the LPs' annual review of a fund's pace, and the surplus paid down
 * and distributed as its mandate sends it. Returns the book's leverage after
 * it, which the rest of the firm's month reads. Pulled out of tickRivals as it
 * was, for the Rust port's replay (RUST_PORT_PLAN.md). Mutates `s`.
 */
export declare function rivalPayoutMonth(s: GameState, parcels: ParcelTable, r: Rival, aum: number): number;
/**
 * THE FIRM IN ARREARS (tickRivals, the end of a firm's month): an overdrawn
 * account drawn on the line, the month's payments marked, the arrears clock,
 * a capital call, a sale or a short sale to raise cash, the keys handed back,
 * the failure; and an empty book's clock and its wind-up. Pulled out of
 * tickRivals as it was, for the Rust port's replay (RUST_PORT_PLAN.md). `m` is
 * the firm's money month (rivalMoneyMonth). Mutates `s`.
 */
export declare function rivalStressMonth(s: GameState, parcels: ParcelTable, r: Rival, m: ReturnType<typeof rivalMoneyMonth>): void;
/**
 * A FAILED FIRM'S MONTH (tickRivals): its record closed, the epilogue told,
 * the estate paid out, and the receiver's releases (each desk's share of the
 * book over its REO window, the dearest to carry first). Pulled out of
 * tickRivals as it was, for the Rust port's replay (RUST_PORT_PLAN.md).
 * Mutates `s`.
 */
export declare function deadFirmMonth(s: GameState, parcels: ParcelTable, r: Rival): void;
/**
 * A LIVING FIRM'S OFFICE AND ITS TAX (tickRivals, after its money): false when
 * the empty office could not pay its rent and the firm wound up.
 */
export declare function rivalOfficeMonth(s: GameState, r: Rival, aum: number, noiYr: number, interest: number, onDeposit: number): boolean;
export declare function tickRivals(s: GameState, parcels: ParcelTable): void;
/**
 * THE MOST A FIRM WOULD PAY FOR A DEED NOBODY HAS LISTED: its best plan's
 * value (plans.ts) — a building at its appraisal, a lot built on or banked.
 * Zero when its mandate has no plan for it.
 */
export declare function firmMaxPrice(s: GameState, r: Rival, rec: ParcelRecord, parcels?: ParcelTable): number;
/**
 * THE FUND PUT `amt` OF ITS OWN EQUITY TO WORK (Rival.fundDeployed). Written
 * at each place a raised vehicle's money goes into a building: a purchase's
 * equity and closing, a portfolio or a package, a company taken private (net
 * of the cash it came with), a frame, an auction lot, a note bought into its
 * deed, a job's day-one equity and its later draws. A firm from the opening roster (no `uncalled`)
 * keeps no ledger. Mutates `r`.
 */
export declare function noteDeployed(r: Rival, amt: number): void;
/**
 * IS THE FUND'S INVESTMENT PERIOD STILL OPEN? A vehicle raised on this street
 * (`uncalled` set), not voted off by its LPs (fundEndM, the review in
 * tickRivals), and inside its period: for closed-end money, its mind's
 * investEndM — the fund's vintage plus life[0] years of its CAPITAL row
 * (firmMind.ts horizonOf) [S: the row's sources; ILPA Model LPA (2020),
 * "Investment Period": the term the agreement writes] (step 6.07). It used to
 * be FUND_INVEST_M (fund.ts, 60 months, a shape), which stays the player's
 * own LPA term. One predicate for the three things the period governs: what
 * it may call for a deal (dealCallable), that it recycles rather than
 * distributes (tickRivals), and the pressure to deploy (deployRamp, closed-end
 * only). The opening roster's funds are mid-life and fully invested: never
 * open.
 *
 * EVERGREEN MONEY HAS NO PERIOD CLOCK: no investment period in its agreement,
 * so no LP review of a period, no date and no pace pressure (rivalPeriodEndM,
 * deployRamp). What the engine still bounds is the window a raised evergreen
 * vehicle may call its first close's commitments for deals and holds back its
 * called cash: FUND_INVEST_M from its latest raise, the player's LPA term
 * ([K], kept as it was). Open-ended, a blind pool that never buys would never
 * run out of powder (the husk rule's dealCallable, settled 2026-11) and,
 * distributing from its first month, a new vehicle would hand its first close
 * back before it saw a listing (the 72-of-106 husks, tickRivals). Steps 6.20
 * (distribution by mandate) and 6.21 (the uncalled share by capital) replace
 * that window.
 */
export declare function rivalPeriodOpen(s: GameState, r: Rival): boolean;
/**
 * The month a closed-end fund's investment period ends, while one runs
 * (rivalPeriodOpen): its mind's investEndM (step 6.07). None for evergreen
 * money (no period), once it is over, or once its LPs have ended it. The
 * card's date, the team's pace and the LPs' pressure read this (positionOf,
 * teamOf, deployRamp), so they say what the engine does.
 */
export declare function rivalPeriodEndM(s: GameState, r: Rival): number | undefined;
/**
 * DRY POWDER BURNS A HOLE — on the fund's own terms (2026-11-06). A fund
 * that has not put its money to work is paid to deploy it: the sponsor's fee
 * and its promote are earned on capital invested. The deadline it faces is
 * its LPs' next review (fund.ts FUND_LP_REVIEW_M, the review in tickRivals):
 * a full cycle behind an even pace there, and the period ends — no more
 * calls for deals. So the committee bends as that review nears: `deployRamp`
 * is the share of the current review cycle elapsed, 0 just after a review
 * and 1 at the next, for a fund that would lose that review at today's pace
 * (fundDeployed), and 0 for one that would not — whether or not its book is
 * empty, since the LPs read the pace, not the deed count. Nothing once the
 * period is closed, and nothing for evergreen money, which has no period for
 * its LPs to end (rivalPeriodEndM).
 *
 * This was the share of the five-year period spent with an empty book. With
 * the LPs' review in force no empty-book fund outlives its first review, so
 * that clock could never pass 0.2 and RING_RAMP (portfolio.ts) — "past half
 * the time to its deadline" — would never be reached. Before that it
 * replaced 1 + min(2, (age - 6) / 24), which sat at its cap in 71.5% of
 * calls (rail audit #9). Returns 0 for a firm that was never a raised fund,
 * or whose fund closed before the ledger existed.
 */
export declare function deployRamp(s: GameState, r: Rival): number;
/**
 * How much less a fund behind its pace asks of a deal, in points: the
 * management fee it earns on each dollar it invests (FUND_MGMT_FEE, 1.25%
 * a year, on invested capital once the period closes) — the most a sponsor
 * can give up and still be paid to deploy — scaled by the deadline (its LPs'
 * next review, deployRamp).
 */
export declare function deployDiscountPp(s: GameState, r: Rival): number;
/** A firm whose sheet buys dirt to hold for the town to grow into. */
/**
 * A LAND BANKER IS A FIRM WHOSE MANDATE BANKS DIRT FOR THE BUILDERS: its box
 * takes land "to_bank" (the land_fund row, firmMind CAPITAL) [D]. It used to
 * be read off a drawn sheet (land ≥ 70); it is now the mandate it raised on.
 */
export declare const landBanker: (s: Pick<GameState, "seed" | "month">, r: Rival) => boolean;
/** A firm that builds: its mandate has a build mode (firmMind CAPITAL `build`) [D]. */
export declare const buildsByMandate: (s: Pick<GameState, "seed" | "month">, r: Rival) => boolean;
/**
 * WHAT A FIRM NEEDS AT THE TABLE, AND WHERE IT COMES FROM. The equity over
 * the acquisition loan, a reserve, and the 2% closing; the corporate line
 * covers what the operating account cannot. One answer for every path that
 * asks whether a firm can close — `rivalBuys` and `rivalCanClose` both read it.
 */
/**
 * WHAT A FUND MAY CALL FOR A NEW DEAL: its uncalled commitments, while its
 * investment period runs (rivalPeriodOpen: the mind's investEndM). A closed-end
 * fund calls capital to close each acquisition — that is what the commitments
 * are for — and what is uncalled when the period closes is gone. It was never
 * called for a purchase, only for a development's capital call or a rescue,
 * so a fund that had just closed held its reserve idle: measured, the street
 * carried $190M uncalled at year 10 against $250M of cash.
 */
export declare function dealCallable(s: GameState, r: Rival): number;
/**
 * THE CAPITAL CALL THAT COVERS A SHORTFALL. A partnership calls in amounts of
 * at least $100K (callCapital: nobody convenes a partnership for pocket money),
 * so a gap smaller than that is met by calling the minimum, and the excess sits
 * in the firm's account. Refusing to call at all (the old `c0 >= 100_000 ? c0
 * : 0`) left a fund with $912K uncalled unable to close a $36K gap: its bid
 * stood on the list (affordable counts the whole uncalled), and it withdrew at
 * signing (seed 4242, test/visible-buyers). Zero when nothing is short or the
 * fund can no longer call the minimum.
 */
export declare function callForShort(s: GameState, r: Rival, short: number): number;
/**
 * FUND A CHEQUE THE OPERATING ACCOUNT CANNOT COVER, the way a closing does
 * (closingFinance): the partners' money first (a capital call), then the
 * corporate line. Moves only what is short; returns what it raised. A company
 * bought whole (takeprivate.ts tickRivalTakeovers) is paid this way.
 */
export declare function fundCheque(s: GameState, parcels: ParcelTable, r: Rival, need: number): number;
/**
 * CAN THIS FIRM CLOSE ON THIS BUILDING AT THIS PRICE — the same test
 * `rivalBuys` puts a named bidder through at the closing: alive, not in
 * trouble, not the seller, the building inside its rules, and the equity in
 * the account or on the line. Reads no dice and moves nothing, so a bid list
 * can ask it of every firm on the street before anybody bids.
 *
 * EVERY BUYER IS SOMEBODY ON THE STREET. Bids, approaches, portfolio
 * indications and fire-sale buyers used to come from lists of strings ("a
 * family office", "Kestrel Core Fund") — counterparties with no balance sheet,
 * paying with money that did not exist and taking deeds into books nobody
 * could see. Only firms that pass this test bid now; when none does, nobody
 * bids, which is what a thin market is.
 */
export declare function rivalCanClose(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, price: number, _distress?: boolean, 
/** a signed contract: the buyer is bound (its deposit is down), so only the cheque is re-checked at the table, not its plan's value */
bound?: boolean): boolean;
/**
 * A FIRM'S MANDATE HAS A PLAN FOR THE DEED WORTH AT LEAST `price` (step 6.15):
 * its best plan's value (plans.ts firmLimit), on the deal as it is offered —
 * the same number its bid on the tape comes from. Replaces the trait sheet's
 * fit at the closing gates (rivalCanClose, rivalBuys' named buyer).
 */
export declare function hasPlanAt(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, price: number): boolean;
/**
 * THE DEBT AND EQUITY ON ONE CHEQUE FOR A WHOLE BOOK. The debt is what a desk
 * would underwrite against the package's own in-place income at this firm's
 * leverage, not a personality LTV — the same hole acquisitionLoan closed for
 * single assets.
 */
export declare function packageFinance(s: GameState, parcels: ParcelTable, r: Rival, bbls: string[], price: number): {
    debt: number;
    equity: number;
};
/**
 * MONEY ALREADY SPOKEN FOR. A firm that has signed a contract on one of your
 * buildings has its equity for that closing earmarked: it does not spend it on
 * the tape in the meantime and then find it cannot close (bid-counter caught
 * exactly that — a signed buyer bought three offices in the month before its
 * closing and walked). The equity and closing costs on every live contract it
 * holds, other than the deed being asked about.
 */
export declare function contractedEquity(s: GameState, parcels: ParcelTable, r: Rival, exceptBbl?: string): number;
/**
 * Months a sale takes from the decision to the deed [D: the memorandum's
 * premarketing (beliefs.ts PREMARKET_M) + one absorption round + the contract
 * to the closing (CONTRACT_CLOSE_M): 1 + 1 + 2 = 4]. A function, not a
 * constant: beliefs.ts reaches this file through value.ts and fund.ts, so
 * when a page loads beliefs first, PREMARKET_M is not yet set while this
 * file runs (the bundle would read it as undefined, and 4 as NaN).
 */
export declare const execSellM: () => number;
/** Months before a balloon that a borrower works on its refinancing [S~: practitioners plan a refinancing 12-18 months before maturity]. It marks the balloons whose gap the position shows, and opens the maturity window (maturityWindow, step 6.12). */
export declare const REFI_LEAD_M = 12;
/** Months a voluntary listing runs before it is withdrawn [S~: an exclusive listing agreement runs 6-12 months; the shorter end is the term a seller signs first]. Read by the register holders' listings (sim.ts, step 8 8.02) and (step 6.09) by a firm's voluntary listings and land-bank lots, the receiver's stalled frame (orphanToTape), a non-core disposal, and a lender's REO window (reoTerm). */
export declare const LISTING_TERM_M = 6;
/**
 * A FUND AT THE END OF ITS TERM (step 6.11; COMPETITORS_STEP6 design §4.1
 * fund_end and §6.5 "Pressure sales"). A closed-end fund holds each deed to
 * the end of its fund's term (firmMind.ts deedEndM) and has its extensions,
 * FUND_EXTENSION_M, to sell out: hardM = term's end + FUND_EXTENSION_M [S:
 * two one-year extensions, ILPA / Preqin fund terms]. Money called home runs
 * the same clock from the month its investors called it [D: the extension a
 * closed-end fund's investors grant for an orderly sale; 6.09 already ran
 * its listings to homeBy + FUND_EXTENSION_M].
 *
 * From its term's end each deed is reviewed every month:
 *  - WHAT KEEPING IT IS WORTH NOW: its income until the hard end, and then
 *    the sale it cannot put off, at what a forced seller fetches today
 *    (plans.ts PlanOpts exitPx, propmarket.ts forcedSalePrice; only the
 *    income plans: an extension is for an orderly sale, not a new project
 *    [S~: ILPA Model LPA, extensions for the orderly liquidation of the
 *    remaining investments]). The keep reserve on that is sellerTerms'
 *    voluntary one, against the broker's opinion of value (conveyedValue)
 *    on the same gross basis.
 *  - THE ORDER IT SELLS IN [D]: the deeds left are ranked by what selling
 *    now costs the fund, (keep reserve - BOV) over the net proceeds, and the
 *    cheapest goes first; deeds it already has on the market are being sold
 *    now, ahead of all of them. The k-th from the last must be listed by
 *    hardM - (execSellM + DEAL_WORK_M x floor((k - 1) / slots)): the last
 *    `slots` deeds need one sale's time, each batch before them one deal's
 *    work more (teamOf: the deals its team works at once).
 *  - WHAT IT DOES: a deed whose slack is gone lists on forced terms
 *    (sellerTerms "forced": anything that clears its loan), to the hard end;
 *    one already listed on its keep terms drops to them. A deed with slack
 *    left lists, on its keep terms, when the market covers keeping it: the
 *    extension is used only while keeping is worth more than selling.
 *  - FOUR OR MORE DEEDS LEFT when the fourth from the last must list, before
 *    the hard end: the book goes out as one package (portfoliosale.ts
 *    listWindDownPackage), its listings withdrawn into it. Once a package
 *    has run to the hard end unsold, the fund sells deed by deed.
 * Every listing here says why (reason "fund-life"): a fund at the end of its
 * life is a motivated seller, and the tape files its prints as such.
 *
 * Returns every deed past its term (packaged, listed or kept), which no
 * other sale path touches this month. No draw.
 */
/**
 * A WHOLE BOOK UNDER A DEADLINE that is not a fund's term: money called home
 * (homeBy; its hard date is homeBy + FUND_EXTENSION_M, the extension a
 * fund's investors grant for an orderly sale) or heirs selling up (sellByM,
 * corporate.ts heirsSellByM: the estate's own hard date, under review from
 * the month they decided). `fromM` is when its deeds come under review,
 * `hardM` when the last must be gone. Step 6.22.
 */
export declare function exitClock(r: Rival): {
    fromM: number;
    hardM: number;
} | undefined;
/** Whether a firm is selling its whole book against a deadline and buying nothing (exitClock). */
export declare const exiting: (r: Rival) => boolean;
export declare function windDown(s: GameState, parcels: ParcelTable, r: Rival): Set<string>;
/**
 * A BALLOON IT CANNOT REFINANCE OR PAY (step 6.12; COMPETITORS_STEP6 design
 * §4.1 maturity and §6.5 "Maturity"). From REFI_LEAD_M before a loan falls
 * due [S~: a borrower plans its refinancing 12-18 months out], the firm reads
 * what a refinance at its mandate's ceiling would raise on a fresh appraisal
 * (streetRefiProceeds at mind.ltvMax, the lender's own sizing; positionOf's
 * gap) against what it owes. Taking its balloons in date order, a gap it can
 * still find the money for is covered; one that runs past it makes the deed
 * a review event. The money is what the ladder at maturity would reach for
 * — cash, the line, the capital its partners can be called for
 * (recallable) — less the equity promised to deals and what the year's other
 * bills need (positionOf's reserve without these balloons) [D].
 *
 * Each such deed is reviewed every month until the balloon:
 *  - WHAT KEEPING IT IS WORTH NOW: its income to the balloon, then the sale
 *    the balloon forces, at the duress outcome — what a forced seller
 *    fetches today (forcedSalePrice), and on a loan the building no longer
 *    covers never less than what its lender recovers instead
 *    (shortSaleFloor: the short sale it would consent to, or the court's
 *    sale). Income plans only: a programme needs money it does not have. The
 *    keep reserve on that is sellerTerms' voluntary one, against the
 *    broker's opinion of value (conveyedValue), the same gross basis.
 *  - WHAT IT DOES: while a sale's time is left before the balloon (slack =
 *    maturity - month - execSellM > 0) it lists on those keep terms where
 *    the market covers keeping; once it is not, on forced terms (anything
 *    that clears its loan, or what its lender takes in a short sale), and a
 *    listing of its own already up drops to them in place.
 *  - EVERY SUCH LISTING EXPIRES CONTRACT_CLOSE_M BEFORE THE BALLOON, so a
 *    contract signed in its last round closes before the loan is due [D].
 *    One still unsold then is withdrawn and the ladder at maturity
 *    (tickMaturities) runs as it always has. Where no round is left before
 *    that (expiry this month or earlier) the deed is the ladder's alone.
 *  - A LISTING ON KEEP TERMS STAYS UP for its term if the gap later closes:
 *    a seller that has signed a broker's exclusive does not pull it month to
 *    month, and the firm would only list again as the money moved.
 * Reason "maturity": a seller under compulsion, and the tape files its
 * prints as such. Adds every event deed to `own`: no other sale path touches
 * it this month. No draw.
 */
export declare function maturityWindow(s: GameState, parcels: ParcelTable, r: Rival, own: Set<string>): void;
/** A date the firm must meet, and the months it has to spare. */
export interface Deadline {
    kind: "invest_end" | "fund_end" | "maturity" | "leverage" | "called_home" | "heirs";
    /** The deed a balloon is on. */
    bbl?: string;
    /** The last month: the investment period's end, the fund's end after its extensions, a balloon, the quarter's leverage test, the month its investors called it home plus the extension a fund at term has. */
    hardM: number;
    /** Months the work takes: a purchase (DEAL_WORK_M), a sale (execSellM), a book sold `slots` deals at a time. */
    exec: number;
    /** hardM - month - exec: at zero or less the work is due now. */
    slack: number;
    /** Deeds still to sell (fund_end, called_home). */
    n?: number;
    /** A balloon inside REFI_LEAD_M: what a refinance at the mind's ceiling would leave to pay. */
    gap?: number;
    /** The month the fund that ends was raised (fund_end). */
    fundM?: number;
}
export interface FirmPosition {
    cash: number;
    /** What it could still draw on its corporate line. */
    line: number;
    /** Equity already promised to deals under contract. */
    committed: number;
    /** Capital its investors have promised and it can still call for a deal. */
    uncalled: number;
    debt: number;
    /** Loans maturing in the next two years: how many and how much. */
    maturing: {
        n: number;
        balance: number;
        firstM?: number;
    };
    /** Deals its team can still take on now (Infinity for a firm the old roster held to no count). */
    teamRoom: number;
    /** The largest share of its book in one district, and the district. */
    topDistrict?: {
        key: string;
        share: number;
    };
    /** Its book by class, deeds. */
    book: Partial<Record<BuiltClass | "land", number>>;
    /** Months to the end of the investment period (the engine's, rivalPeriodEndM: 0 once it cannot call) and of the fund (its mind's horizon), for closed-end vehicles. */
    clock?: {
        investLeftM: number;
        lifeLeftM: number;
    };
    /** Its book's income for a year, as last marked (markRival). */
    noi12: number;
    /** What it must pay in the next twelve months: debt service, the office, January's tax, equity owed its own jobs, and balloons a refinance would not cover. */
    uses12: number;
    /** What it keeps back: what the year's bills need beyond the year's income [D; cross-check S~: rating agencies' twelve-month liquidity sources and uses]. */
    reserve: number;
    /** What it could put into a deal now: cash, line and callable capital, less what is promised and the reserve [D]. */
    deployable: number;
    /** Its debt over its book, and its mind's target and ceiling (firmMind.ts CAPITAL rows). */
    lev: number;
    ltvTarget: number;
    ltvMax: number;
    /** Its dates, the tightest first. */
    deadlines: Deadline[];
    /** The team its plan needs (teamOf). */
    team: Team;
    /** The team it has (Rival.team, staffOf): what binds its deals. */
    staff: Staff;
}
/**
 * THE YEAR'S BILLS AND THE RESERVE THEY CALL FOR (positionOf; step 6.20). The
 * debt at the rates the month set, the office, January's tax, the equity its
 * own jobs still need, and what a refinance at the mandate's ceiling would
 * leave to pay on the balloons inside REFI_LEAD_M (the lender's fresh
 * appraisal); less the year's income: reserve = max(0, uses12 - noi12) [D;
 * S~: a rating agency's twelve-month liquidity sources and uses]. `gapOf` is
 * each balloon's shortfall, by row. `taxable` is the year's taxable income
 * at this month's rates (rivalTaxable, January's base), `incomeMo` its cash
 * income after interest and the office.
 */
export declare function billsOf(s: GameState, parcels: ParcelTable | null, r: Rival): {
    noi12: number;
    uses12: number;
    reserve: number;
    taxable: number;
    incomeMo: number;
    gapOf: Map<object, number>;
};
/**
 * WHAT A FIRM KEEPS BACK (step 6.20): the reserve its year's bills call for
 * (billsOf), read once in its month at one fixed point — the opening of
 * tickRivals' firm loop, for every living firm (noteReserve) — and
 * remembered for the month, so every bid and closing keeps the same money
 * back whatever the order of the loop. On a state the month has not run on
 * (a clone, a save), it is read fresh. It replaces bidRound's
 * max($500K, 5% of cash), closingFinance's and the land round's.
 */
export declare function reserveOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): number;
/**
 * WHERE A FIRM STANDS (COMPETITORS_REBUILD_PLAN.md §5: "ranks options ...
 * against its position: cash and line, capacity, deadlines"). Its money, what
 * it must keep back, what it could deploy, its leverage against its mandate,
 * its dates and the slack on each, and its team. One function for the card
 * and, from later steps, for the firm's month. Read only: it writes nothing,
 * and nothing in the engine reads it yet. Remembered only on a closed month
 * (POSITION).
 *
 * The fund's end is a date for each fund the firm still holds deeds of: each
 * deed is its own fund's (firmMind.ts deedEndM, step 6.05), so a successor
 * fund does not move the old fund's date. The team sells `slots` at a time,
 * the earliest-due deeds first, and each fund's date is read at its last deed
 * in that queue. Which deed goes first inside a fund waits for the plan
 * values of a review (step 6.11); the last one's slack does not.
 */
/** Drop a firm's position from this month's memo (a firm re-founded mid-month: holderEvents.ts seatHeirFirm). */
export declare function forgetPosition(s: GameState, r: Rival): void;
export declare function positionOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): FirmPosition;
/**
 * WHO TAKES A FORECLOSED DEED (2026-11-28). After a foreclosure sale
 * (propmarket.ts foreclosureSale) the deed goes where the sale sent it:
 *  - a third party's winning bid: that firm buys it (rivalBuys), or, should
 *    it fail to close after all, the firm keenest on distress among those who
 *    can pay the price; the print is a distress sale (the listing it closes
 *    out of says so). If none can, the creditors hold it and list it at that
 *    price, as they always did;
 *  - a credit bid: the creditor holds title. A mortgagee holds it as REO
 *    (receiverFor, booked at its credit bid, so lenders.ts settleReoSale trues
 *    the charge-off up when it sells; `share` is the part of that bid that was
 *    its own debt, when other creditors' claims rode on it); judgment creditors with no mortgage
 *    list it too. No comp: nothing traded at arm's length.
 * Returns the buying firm's name, or null when the creditors hold the deed.
 * The player's deed must already be off the player's book (ownerOf).
 */
export declare function conveyForeclosed(s: GameState, parcels: ParcelTable, rec: ParcelRecord, sale: {
    px: number;
    bid: boolean;
    winner?: Rival;
}, who: {
    seller: string;
    creditors: string;
    cond?: Condition;
    mark: number;
    reo?: {
        lender: string;
        loanBasis: number;
        reoLoss: number;
        share?: number;
    };
}): string | null;
/** Every firm on the street that could close on this building at this price. */
export declare function rivalsWhoCanClose(s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, distress?: boolean): Rival[];
export declare function rivalBuys(s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, prefer?: Rival, sellerName?: string, 
/** Struck on a call to an owner who had not listed — the deed history says so. */
offMarket?: boolean, 
/** Who is paid, when the seller's deed has already left its book (test/money-audit.mjs's counterparty; nothing else reads it). */
payee?: string, 
/** Closing a contract this firm signed (the player's sale, actions.ts acceptSaleOffer): its team place was taken at signing. */
signed?: boolean): Rival | null;
/**
 * A BUILDING SOLD TO SOMEBODY WE DO NOT MODEL IS STILL SOLD.
 *
 * When a listing is absorbed and no modelled firm wants it, the buyer is an
 * out-of-town name and the trade goes on the comps sheet. It did not, until
 * now, come off the seller. The rival kept the deed, kept collecting the rent,
 * and re-listed the same building a few months later — so 20 Sloop Alley
 * "sold" eighty-three times in one century while Tidewater Development owned it
 * from the first month to the last. Eighty-three prints of a sale that never
 * happened, on a comps sheet that sets land value for the whole district.
 *
 * The seller side is the same accounting `rivalBuys` already does for a firm
 * selling to another firm: the deed goes, the debt against it is retired out of
 * the proceeds, the gain is taxed, and what is left is cash. The only
 * difference is that the buyer has no balance sheet here, because the buyer is
 * an insurance company in Hartford and we do not model Hartford. `aum` is not
 * adjusted because `tickRivals` re-marks it from the portfolio every month.
 *
 * Returns whether a modelled firm actually lost a building — false means the
 * listing was the street's own and no deed had to move.
 */
/**
 * A FIRM SELLS A DEED — ONE SETTLEMENT FOR EVERY BUYER (PARITY_PLAN.md P1).
 * Whoever buys (the player, another firm, money from out of town, a builder
 * taking the dirt), the seller's side of the closing is the same: the gain is
 * taxed while the deed is still on its book (basisShare), the deed and its JV
 * leave the book, the mortgage is paid out of the price and then the line
 * (settleSale), the seller pays its own selling costs, its deal investors take
 * their share, and a book left empty has its unsecured remainder called. There
 * were four copies of this and they had drifted: the player's purchase left the
 * seller's JV record behind and never settled an empty book, and a deed moved
 * at a price through transferDeed paid no gains tax. Returns the seller's cash
 * from the sale.
 */
export declare function firmSells(s: GameState, seller: Rival, bbl: string, price: number, buyer?: string, rec?: ParcelRecord | null): number;
export declare function sellToOutsider(s: GameState, bbl: string, price: number, rec?: ParcelRecord | null): boolean;
/**
 * WHAT A SALE PAYS OFF is the loan that was on the building — the row on the
 * record — and then the line out of what is left (rivalDebt.saleRelief). It
 * used to be a leverage-share proxy (`price × the book's LTV`), because the
 * firm carried one debt number and no loan on any building.
 */
/** What a rival will take for a building of theirs, and why. */
export declare function rivalAsk(s: GameState, parcels: ParcelTable, r: Rival, bbl: string): {
    ask: number;
    note: string;
};
export declare function streetSaleCost(price: number, s?: GameState): number;
export declare function disposalNet(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, px: number): number;
/** Whether the firm's mandate takes construction risk at all (mind.build, the CAPITAL row; step 10.14b). */
export declare function buildsAtAll(s: Pick<GameState, "seed" | "month">, r: Rival): boolean;
/** What a firm on this street pays on its debt, % a year: the index plus the street spread. */
export declare const streetDebtRatePct: (s: GameState) => number;
/**
 * A FIRM'S HOLD CLOCK in months, from its mind (step 10.08b): a closed-end
 * fund's clock is its fund's end (firmMind.ts horizon, deedEndM; the wind-down
 * reads that), so it has none here; everyone else holds a building its
 * mandate's planned hold (mind.holdYears, the CAPITAL row's band [S] at the
 * firm's own place in it), and a mandate with no planned exit (null) has no
 * clock (0). It was the trait sheet's Hold mapped to 12-300 months.
 */
export declare function plannedHoldM(s: Pick<GameState, "seed" | "month">, r: Rival): number;
