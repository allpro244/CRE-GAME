// THE OTHER FIRMS ON THE STREET.
//
// Until now the market was a statistical process. Listings appeared from
// nowhere, an anonymous city built itself, and invisible buyers took deals out
// from under you with a line of news that said "another buyer". There was
// nobody to lose a deal TO, nobody whose overreach caused the crash, and
// nobody who wanted your corner because it finished their assemblage.
//
// So: five or six named firms with balance sheets. They own real parcels. They
// work the same tape you do, and their appetite is their dry powder times the
// credit window — which means in a boom you are bidding against people with
// too much money, and in a crunch you are the only bid in the room. They lever
// up when money is cheap because that is what wins in the short run, and the
// ones who levered hardest are the ones whose portfolios hit the tape at
// sixty cents when the window shuts.
//
// What is deliberately NOT modelled: rent rolls, per-asset loans and tenants
// for each firm. A rival carries an aggregate balance sheet and a list of what
// it owns. That is enough to compete, to fail, and to be read — and it keeps
// the save file the size of a save file.
//
// DEVELOPMENT IS MODELLED, because leaving it out made a liar of this file.
// Three of these firms are called developers and the style table said "buys
// dirt and puts buildings on it; the city's growth is partly theirs" — and
// then they only ever bought. Nobody could beat you to a site, no competitor's
// tower ever rose across the street and emptied your building, and no
// half-finished job ever came to market because its sponsor could not roll the
// construction loan, which is the best deal in the business. A developer here
// now claims jobs out of the city's own pipeline: buys the dirt, writes the
// equity, carries the loan through the cycle, and either owns a building at
// the end of it or hands a frame to a receiver.
import { capitalRow, ensureMinds, founding, mindOf, sourceOf, deedEndM, deedHeldM, fundVintageM, horizonOf, refreshHorizon, type CapitalSource } from "./firmMind";
import { listWindDownPackage } from "./portfoliosale";
import { apportion, cbpFirms, CLASS_OCC, dealDeeds, FIRM_KINDS, townTarget, type FirmKind, type TownDeed, type TownTarget } from "./composition";
import { firmLimit, builderMargin, planValues, repositionWork } from "./plans";
import { drawRivalRaise, poolLeft, investorPool, PITCH_MULT, INVESTOR_TYPES, openSources, pitchAppeal, commitDealPartners, networkAfterDeal, type InvestorSource } from "./investors";
import { FIELDS, fieldRoster, rivalCapitalMult, type RivalCapital } from "./setup";
import { transferTaxRate } from "./citygov";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Condition, DevUse, FounderBid, GameState, Holding, Listing, Rival, RivalStyle } from "./types";
import { firmOverheadAnnual, monthLabel, START_YEAR, mleg, rk, moneyProbe, memoCheck, sameKey, planSpec } from "./types";
/** The memo check (types.ts memoCheck), for the harness (test/memo-purity.mjs MEMO_CHECK). */
export { memoCheck };
import { ownerSells, noteRegisterBuy } from "./streetLoans";
import { isCivicLand } from "./demand";
import { dollarLevel, rng, newsChance, rrange, retireStock, CITY_STOCK, underwrittenGrowthPct, cycleDown, type RngChannel } from "./market";
import { mergedTouched, DEV_MARGIN, capRateFor, holdingValue, assetValue, demandLinear, initialCondition, inPlace, landRead, landValue, noiAfterTaxYr, occupancy, resolveRec, worthTheCall, rentableFromSpec, ownerAskPsf, condWear, capPlanBillMo, condCeiling, condGrade, initialCondIdx, marketAppraisal } from "./value";
import type { DevPlan } from "./dev";
import { lpNetIrr } from "./waterfall";
import { BAND_TERMS, bandIdx, floorBand, inheritRecord, rivalBand, rivalScaleMult, scoreOf, type Band } from "./reputation";
import { builderTarget, openingTrade, cityCoverage, cityInfillCap, devMix, dominantOf, MAX_FLOORS_BY_USE, underwriteDevelopment, noteRecordPlan, ownerRedevelopment, openConstructionDesks, planReuseAt, reuseZoneBar, projectedDevIrr, equityStretch } from "./dev";
import { CONSTRUCTION_LENDER, cashInterestMonthly, chargeLenderLoss, creditLenderRecovery, lenderByName, lenderPressure, reoAsk } from "./lenders";
import { streetRefiProceeds, stabViewFor, streetInputs } from "./debt";
import { LOC_LTV } from "./credit";
import { stampApproach, conveyedValue, conveyedDeed, renewalIntent } from "./leasing";
import { deskWillExtend, extensionFeePct, extensionMonths, NOTICE_M, FORECLOSE_M } from "./workout";
import { recordComp } from "./comps";
import { programmeSf, queueSupplyProject, rescheduleSupplyProject, stallSupplyProject } from "./supply";
import { recordPropertyEvent, noteTenantMove } from "./history";
import { sizeAreaScale } from "./cityscale";
import { money } from "./money";
import { FUND_EXTENSION_M, FUND_INVEST_M, FUND_MGMT_FEE, FUND_PREF, FUND_PROMOTE, FUND_LP_REVIEW_M, deploymentPace, lpWouldEndPace } from "./fund";
import { observe, yearOfWatching } from "./competitorReads";
import { logFirm, milestone } from "./firmLog";
import { developmentProForma, marketConstructionQuote, underwritingEcon, constructionRatePct } from "./proforma";
import { hasFreeSlot, teamFor, devRoom, sizeDevTeam, notePencil, devTeamCostMonthly } from "./devTeam";
import { shortSaleFloor, dealView, sellerTerms, bidRound, forcedSalePrice, foreclosureSale, bankerHoldValue, holdValueFor, entrantBankerView, landBidRound, listingReserve, impliedCap, BUY_CLOSING, schemeUpkeep } from "./propmarket";
import { why } from "./why";
import { beliefOf, PREMARKET_M } from "./beliefs";
import { LAND_SHARE_TYPICAL, INCOME_TAX_RATE, depreciableBasis, deprLifeYrs } from "./tax";
import { firmTaxStatus, gainRates, lastSale, taxOnGain, yearOfMonth } from "./holderFloor";
const CLASS_NOUN: Record<string, string> = { office: "office", multifamily: "apartments", retail: "retail", industrial: "industrial", land: "a site" };
import { reviewThesis, thesisFit, thesisLabel } from "./strategy";
import { SURNAMES as OWNER_SURNAMES } from "./owners";
import { deskRoom, deskWithRoom, lineBankOf, lineDeskInputs, loanBookTouched, renewRow, streetLoanCost, addToLine, amortizeRows, drawLine as lineDraw, dropDeed, markPayments, monthlyService, originateRow, payDown, rowOn, rowsOf, saleRelief, settleSale, fileSpreadAdj as fileSpread, syncDebt } from "./rivalDebt";
import {
  paramsFrom, siteFit, misreadPp, drawSheet, profilesForStyle, hash01, GRADE_NUM,
  PROFILE_OF, PROFILES, inv as invTrait, LEVERAGE_RANGE, sheetFromStyle, classTrait, nearestProfile,
  type Params, type StyleRow, type Profile, type ProfileId, type Sheet,
} from "./competitorTraits";

// Ashport is an old port town; its money has old-port-town names.
// A DOZEN FIRMS, NOT SIX. Six was enough to have somebody to lose a deal to;
// it was not enough for the street to have a texture — for there to be two old
// families who never sell and three levered shops racing each other into the
// same peak.
//
// NOBODY STARTS BIGGER THAN YOU BY MUCH. These ran to eighteen million against
// your six, which meant the largest firms opened the century with three times
// your buying power and never gave it back — you were not competing with them
// so much as watching them. Four to ten million now: some start behind you,
// the biggest starts at ten, and what they end up owning they earned inside
// the sim rather than at character creation.
//
// THIRTY-FIVE OF THEM, AND THE SIZE DISTRIBUTION IS THE POINT. A real property
// market is not a dozen equals; it is a power law. A handful of shops own most
// of what matters, a middle tier trades constantly, and a long tail of family
// holdings sit on four buildings and a parking lot and will not sell to anyone
// at any price. Twelve firms produced a market where every bid you lost, you
// lost to somebody you already knew; thirty-five produces one where the corner
// you want is quietly owned by a name you have never heard of, and where a
// self-inflicted glut has thirty-four other balance sheets to travel through
// before it comes back to yours.
//
// The cap stays at ten million. Nobody starts meaningfully bigger than you —
// what the big ones end up owning, they earn inside the sim.
const FIRMS: { name: string; style: RivalStyle; equity: number; ltv: number; profile?: ProfileId }[] = [
  // --- the establishment: patient money, low leverage, never a forced seller
  { name: "Calloway & Reed", style: "family", equity: 7_000_000, ltv: 0.32 },
  { name: "Harbor Point Partners", style: "core", equity: 9_000_000, ltv: 0.52 },
  { name: "Wentworth Trust", style: "family", equity: 10_000_000, ltv: 0.41 },
  { name: "Granite Mutual", style: "reit", equity: 10_000_000, ltv: 0.44 },
  { name: "Thorne & Boyle", style: "family", equity: 6_000_000, ltv: 0.28 },
  { name: "Wrenfield Brothers", style: "family", equity: 5_000_000, ltv: 0.35 },
  { name: "Ashcombe Estate Co.", style: "foreign", equity: 6_800_000, ltv: 0.26 },
  { name: "The Delancey Trust", style: "core", equity: 9_500_000, ltv: 0.38 },
  // --- the middle: the firms you will actually bid against, week in week out
  { name: "Meridian Yield Group", style: "pe", equity: 5_500_000, ltv: 0.71 },
  { name: "Alden Development Co.", style: "developer", equity: 8_000_000, ltv: 0.66 },
  { name: "Kestrel Capital", style: "opportunistic", equity: 4_000_000, ltv: 0.78 },
  { name: "Longwharf Realty", style: "merchant", equity: 6_500_000, ltv: 0.69 },
  { name: "Pell Street Holdings", style: "opportunistic", equity: 4_500_000, ltv: 0.82 },
  { name: "Tidewater Development", style: "developer", equity: 8_500_000, ltv: 0.72 },
  { name: "Barrowgate Realty", style: "reit", equity: 7_200_000, ltv: 0.55 },
  { name: "Fairlead Capital", style: "pe", equity: 5_200_000, ltv: 0.74 },
  { name: "Stonecutter Partners", style: "merchant", equity: 7_400_000, ltv: 0.70 },
  { name: "Mercer & Vane", style: "core", equity: 6_600_000, ltv: 0.49 },
  { name: "Rookery Investments", style: "vulture", equity: 4_800_000, ltv: 0.80 },
  { name: "Hollis Yard Group", style: "developer", equity: 5_800_000, ltv: 0.75 },
  { name: "Kingsbridge Realty", style: "core", equity: 8_200_000, ltv: 0.46 },
  { name: "Almond Court Capital", style: "opportunistic", equity: 3_800_000, ltv: 0.83 },
  // --- the tail: small, local, stubborn, and almost impossible to buy out
  { name: "Vasilis Brothers", style: "slumlord", equity: 3_200_000, ltv: 0.30 },
  { name: "O'Hare & Daughters", style: "family", equity: 2_800_000, ltv: 0.24 },
  { name: "Castellane Holdings", style: "owneruser", equity: 3_600_000, ltv: 0.33 },
  { name: "Brannock Property Co.", style: "slumlord", equity: 2_600_000, ltv: 0.22 },
  { name: "Ninth Ward Realty", style: "vulture", equity: 2_900_000, ltv: 0.79 },
  { name: "Tallow Lane Partners", style: "pe", equity: 3_100_000, ltv: 0.77 },
  { name: "Ferro Construction Co.", style: "merchant", equity: 3_400_000, ltv: 0.76 },
  { name: "Wexler Building Co.", style: "developer", equity: 4_100_000, ltv: 0.73 },
  { name: "Prosper Ridge Group", style: "reit", equity: 4_400_000, ltv: 0.51 },
  { name: "Anwar Estates", style: "owneruser", equity: 3_000_000, ltv: 0.27 },
  { name: "Chandler & Roe", style: "opportunistic", equity: 3_500_000, ltv: 0.81 },
  { name: "Marlowe Kimball", style: "foreign", equity: 5_000_000, ltv: 0.47 },
  { name: "Sixpenny Holdings", style: "family", equity: 2_500_000, ltv: 0.20 },
  // --- THE BUYERS OF FLATS AND OFFICES (owner, 2026-11-20: "add firms that
  // buy flats and offices"). Apartments and offices are the two largest
  // shares of investment sales — about 32% and 24% of US deal volume in 2019
  // (MSCI Real Capital Analytics, year-end 2019) [S~] — and the roster above
  // could seat a specialist in either only through its three REIT chairs and
  // one family chair. Measured before these ten (three towns, every flats and
  // office building asked at its appraisal, years 2 / 6 / 10): nine to twelve
  // bidders in most years, two or three in the thin ones, and a best bid of
  // 0.07-0.41 of the appraisal on offices in two of nine town-years.
  //
  // Each names its profile, so the seat is what the name says. Their equity
  // is the same stated calibration as the rest of the field [K]: inside the
  // 2.5-10M band, institutions near the top of it and operators near the
  // bottom. Their leverage is what such houses carry: listed REITs about half
  // their book and a third of their market value in debt (Nareit T-Tracker),
  // insurers' and pension core funds a quarter to two fifths (NCREIF ODCE
  // leverage 22-27%), local apartment operators higher [S~] — each under its
  // style's ceiling below.
  //
  // They sit at the END of the list so the thirty-five above take the draws
  // they always took; ten more firms still deal a different town.
  { name: "Lanternhouse Residential Trust", style: "reit", equity: 7_000_000, ltv: 0.48, profile: "residentialReit" },
  { name: "Exchange Place Properties", style: "reit", equity: 8_000_000, ltv: 0.45, profile: "officeReit" },
  { name: "Garrison Mutual Life", style: "core", equity: 9_000_000, ltv: 0.35, profile: "core" },
  { name: "Harbour Employees' Pension Fund", style: "core", equity: 7_500_000, ltv: 0.27, profile: "core" },
  { name: "Beacon Net Lease", style: "core", equity: 5_600_000, ltv: 0.50, profile: "netLease" },
  { name: "Counting House Trust", style: "reit", equity: 4_800_000, ltv: 0.50, profile: "industrialReit" },
  { name: "Quayside Apartment Co.", style: "reit", equity: 4_600_000, ltv: 0.52, profile: "residentialReit" },
  { name: "Hartwell Assurance Co.", style: "owneruser", equity: 3_800_000, ltv: 0.30, profile: "ownerUser" },
  { name: "Mulberry Street Associates", style: "family", equity: 3_000_000, ltv: 0.45, profile: "neighbourhood" },
  { name: "Dovecote Properties", style: "family", equity: 2_700_000, ltv: 0.40, profile: "neighbourhood" },
];

// What each kind of firm is FOR. These are the only behavioural differences,
// and every one of them is a real distinction between real shops.
const STYLE: Record<RivalStyle, StyleRow & {
  appetite: number;       // how often they are in the market at all
  procyclical: number;    // how much the credit window moves that appetite
  maxLtv: number;         // where they stop, or refuse to
  classes: string[] | null;
  patience: number;       // how far above appraisal they will chase a deal
  /**
   * TARGET HOLD, IN MONTHS, and 0 means forever. This is the field that makes
   * a personality a personality rather than a leverage setting: a merchant
   * builder and a family office can want the same building for opposite
   * reasons and be on opposite sides of the trade three years later.
   */
  holdM: number;
  /**
   * WHICH WAY THE CREDIT WINDOW MOVES THEM. Almost everyone buys more when
   * money is cheap. A vulture buys when it is gone, and a family office quietly
   * buys the things nobody else can finance. Negative inverts `procyclical`.
   */
  contra: number;
  /** how far they will chase a DISTRESSED listing specifically */
  distressBias: number;
}> = {
  // Family money holds for a generation, not forever — estate planning, divorce, and
  // rebalancing put deeds on the tape. holdM: 0 used to mean "never sells",
  // and the century tape implied an 84-year average hold.
  family:        { appetite: 0.30, procyclical: 0.5, maxLtv: 0.50, classes: null, patience: 1.02, holdM: 300, contra: 0.25, distressBias: 1.1 },
  // institutional money: steady, disciplined, buys stabilised income — in
  // every major class. Industrial is the largest single property type in the
  // core funds' own index, with apartments, office and retail behind it
  // [S: NCREIF Fund Index ODCE property-type weights, 2023: industrial ~34%,
  // apartments ~29%, office ~18%, retail ~10%]. Office and flats only left
  // every let industrial building and shop to developers at their 10-14%
  // yields (F21, 2026-11-29: no core, REIT or foreign firm could enter the
  // room, so the best bid on a fully let building was ~60% of its appraisal).
  core:          { appetite: 0.75, procyclical: 1.0, maxLtv: 0.65, classes: ["office", "multifamily", "industrial", "retail"], patience: 1.06, holdM: 168, contra: 0, distressBias: 0.7 },
  // the ones who win the last three years of every cycle and lose the next one
  opportunistic: { appetite: 1.25, procyclical: 1.9, maxLtv: 0.88, classes: null, patience: 1.16, holdM: 72, contra: 0, distressBias: 1.4 },
  // buys dirt and puts buildings on it; the city's growth is partly theirs
  developer:     { appetite: 0.85, procyclical: 1.5, maxLtv: 0.78, classes: ["land", "industrial", "retail"], patience: 1.10, holdM: 120, contra: 0, distressBias: 0.9 },

  // --- and the seven the street was missing ---------------------------------

  // MERCHANT BUILDER. Builds to sell — the fee is in the delivery, not the
  // hold, and a merchant who is still holding a building at year four has made
  // a mistake and knows it. Buys land, almost nothing else.
  // holdM trimmed from 42→36 / 60→48 so the tape is not an 84-year average hold.
  merchant:      { appetite: 0.55, procyclical: 1.7, maxLtv: 0.80, classes: ["land"], patience: 1.08, holdM: 36, contra: 0, distressBias: 0.6 },
  // LOCAL PRIVATE EQUITY, on an IRR clock. Buy something tired, fix it, exit by
  // year five, because an IRR is a function of TIME and the fund has a life.
  // The clock is the whole personality: they will sell a good building into a
  // bad market because the deadline does not care what the market is doing.
  pe:            { appetite: 1.05, procyclical: 1.4, maxLtv: 0.75, classes: null, patience: 1.12, holdM: 48, contra: 0, distressBias: 1.2 },
  // LISTED REIT. Has to keep paying the dividend, which means it is never
  // out of the market and never truly patient — it must keep the yield up and
  // it cannot cut distributions without being punished for it.
  // [S: Nareit sector classification: industrial, retail, residential and office REITs; industrial is among the largest listed sectors]
  reit:          { appetite: 0.95, procyclical: 1.1, maxLtv: 0.58, classes: ["office", "retail", "multifamily", "industrial"], patience: 1.05, holdM: 240, contra: 0, distressBias: 0.8 },
  // VULTURE. Dormant in a boom and ravenous in a bust — the only firm on this
  // street whose appetite RISES as credit closes, which is what makes a
  // receiver's book contested even in the worst year.
  // contra was -1.6: the sign every reader (`+ contra × (1 − ci)`) takes as
  // "buys less when credit shuts". A vulture is the other way round.
  vulture:       { appetite: 0.65, procyclical: 0.4, maxLtv: 0.60, classes: null, patience: 1.03, holdM: 96, contra: 1.6, distressBias: 2.6 },
  // OWNER-OCCUPIER. A company buying its own premises. It does not price the
  // building off a cap rate and it never sells, so every deed it takes leaves
  // the market permanently — which is exactly what a corporate headquarters
  // purchase does to a submarket's available stock.
  owneruser:     { appetite: 0.35, procyclical: 0.7, maxLtv: 0.55, classes: ["office", "industrial"], patience: 1.20, holdM: 0, contra: 0.2, distressBias: 0.5 },
  // Offshore capital repatriates on a long clock — not never.
  // [S: AFIRE International Investor Survey: industrial and multifamily the most-favoured US types for cross-border capital]
  foreign:       { appetite: 0.50, procyclical: 1.3, maxLtv: 0.35, classes: ["office", "multifamily", "industrial"], patience: 1.28, holdM: 216, contra: 0, distressBias: 0.4 },
  // THE MILKER. Buys the worst stock at the worst prices and spends nothing on
  // it, which works for years and then does not. When the milking stops they
  // dump — a twelve-year hold, not a forever husk.
  slumlord:      { appetite: 0.70, procyclical: 0.9, maxLtv: 0.72, classes: ["multifamily", "retail", "industrial"], patience: 0.96, holdM: 144, contra: 0.3, distressBias: 1.8 },
};

/** The style table, for modules that need to read a firm's temperament. */
export const STYLE_OF = (k: RivalStyle) => BASE[k];

const RATE_SPREAD = 1.9;   // what a firm of this size pays over the index

// HOW MUCH OF THE BOOK IS ACTUALLY AMORTISING.
//
// Every firm used to pay down a thirtieth of its entire book every year, which
// at eighty per cent leverage is 2.7% of gross asset value a year on top of
// interest — enough on its own to make a levered shop structurally cash-flow
// negative. Measured consequence: opportunistic firms lived 5.3 years and
// developers 8.0, the street ran 0.61 living opportunistic shops and 0.77
// developers against three of each at the start, and the entire rival news
// feed became a rolling obituary.
//
// Family capital pays its buildings off, because that is what family capital
// is for. A core fund amortises most of its book. An opportunistic shop and a
// developer buy on interest-only paper, because the business plan is an exit
// in five years and nobody amortises through a hold they intend to sell out of.
const AMORT_SHARE: Record<RivalStyle, number> = {
  family: 1, core: 0.85, opportunistic: 0.25, developer: 0.35,
  // A merchant builder and a private-equity fund both intend to be gone before
  // the first principal payment matters. A REIT amortises because its lenders
  // and its rating make it. An owner-user pays its building off like a mortgage
  // on a house. Offshore capital barely borrows. A slumlord services what it
  // must and no more.
  merchant: 0.15, pe: 0.20, reit: 0.75, vulture: 0.45,
  owneruser: 1, foreign: 0.90, slumlord: 0.30,
};

// ---------------------------------------------------------------- building
//
// How much of the city's own pipeline each kind of firm is willing to own.
// A developer is in the business; an opportunistic shop builds when the money
// is free and regrets it; core and family capital does not take construction
// risk, because that is the entire point of core and family capital.
/**
 * WHAT PROFIT EACH FIRM NEEDS BEFORE IT BUILDS (2026-10-09). Every city
 * builder used to need the merchant's 17% margin on value (`DEV_MARGIN`), so
 * a young town where a building is worth roughly what it costs — yield on
 * cost at the exit cap, measured on a Landing town at year one — saw nothing
 * built for years while a player building to hold did fine. Real builders
 * differ: an owner-user or a family landlord builds to hold and needs little
 * more than the building being worth its cost; a core fund or REIT a thin
 * spread; a merchant builder or developer the 15-20% the trade quotes; a
 * PE or opportunity fund more; a vulture builds only at a discount. Each
 * firm draws its own number inside its style's band, fixed by its id.
 */
const MARGIN_BAND: Record<RivalStyle, [number, number]> = {
  owneruser: [0.00, 0.05], family: [0.00, 0.06], foreign: [0.03, 0.08],
  core: [0.04, 0.10], reit: [0.06, 0.12], slumlord: [0.10, 0.20],
  developer: [0.12, 0.20], merchant: [0.15, 0.22],
  opportunistic: [0.18, 0.28], pe: [0.18, 0.25], vulture: [0.25, 0.35],
};
/**
 * A BUILDER THAT HOLDS UNDERWRITES A SPREAD, NOT A FLAT MARGIN (REAL_ECONOMY_PLAN
 * 3.1, 2026-11-05). Core funds, REITs, offshore money and family offices that
 * build to own do not need a merchant's profit on sale, but they do need the
 * building's yield on cost to beat what they could buy the same income for:
 * a development spread over the market cap rate, about 100-200bp in REIT and
 * institutional practice (REIT investor presentations; Green Street; NAREIT
 * T-Tracker development yields against implied caps) [S]. As a margin on value
 * that is spread / cap — about 15-30% at a 6-7% cap, not the 0-12% these
 * styles carried — and it rises when caps fall, which is when building to hold
 * is least worth the risk. An owner-user builds for its own use and keeps its
 * band; merchants, developers and opportunity money keep the trade's.
 */
const SPREAD_BAND: Partial<Record<RivalStyle, [number, number]>> = {
  family: [0.0075, 0.0150], foreign: [0.0100, 0.0150], core: [0.0100, 0.0150], reit: [0.0125, 0.0200],
};
/** The market cap rate a builder reads its spread against, decimal: the class's, or the classes' mean. */
export function capForSpread(e: { capRate?: Partial<Record<string, number>> }, cls?: string): number {
  const c = cls ? e.capRate?.[cls] : undefined;
  if (c && c > 0) return c / 100;
  const v = Object.values(e.capRate ?? {}).filter((x): x is number => typeof x === "number" && x > 0);
  return v.length ? v.reduce((a, x) => a + x, 0) / v.length / 100 : 0.065;
}
//
// AN IDLE BUILDER DOES NOT LOWER ITS HURDLE (REAL_ECONOMY_PLAN 3.1,
// 2026-11-05). This eroded the margin with the months since the firm's last
// start, to 40% of its own number after about three years idle, so a firm that
// had never built (lastBuildM undefined: idle = the town's age) bid land and
// tore down buildings at under half the margin its trade quotes — every
// land bid, the street's hurdle (streetMargin takes the minimum) and the owner
// redevelopment bar read it. It was set so idle firms would build, an outcome
// (CLAUDE.md fake 1). What idleness costs a builder is the overhead it carries
// on its own books while nothing is on the ground; it is not a reason a deal
// needs to earn less. The margin sits on top of the exit cap, which already
// tracks the policy rate — so every firm's hurdle rises and falls with rates.
// `month` is kept so callers need not change.
export function firmMargin(r: { id: string; style: RivalStyle; lastBuildM?: number }, _month?: number, exitCap?: number): number {
  let h = 2166136261;
  for (let i = 0; i < r.id.length; i++) h = Math.imul(h ^ r.id.charCodeAt(i), 16777619);
  const u = (h >>> 0) / 4294967296;
  const sp = SPREAD_BAND[r.style];
  if (sp && exitCap && exitCap > 0) return (sp[0] + (sp[1] - sp[0]) * u) / exitCap;
  const [lo, hi] = MARGIN_BAND[r.style] ?? [DEV_MARGIN, DEV_MARGIN];
  return lo + (hi - lo) * u;
}
/** The plan's hurdle at a given margin: yield on cost over exit yield x (1 + margin). */
export function hurdleAt(plan: { yieldOnCost: number; exitCap: number }, margin: number): number {
  return plan.yieldOnCost / Math.max(1e-6, plan.exitCap * (1 + margin));
}
/** The most lenient margin among firms that build — what the street will accept. */
export function streetMargin(s: GameState): number {
  let m = DEV_MARGIN;
  for (const r of livingRivals(s)) if (buildAppetite(r) > 0) m = Math.min(m, firmMargin(r, s.month, capForSpread(s.econ)));
  return m;
}

// ---------------------------------------------------------------- who builds when
//
// EVERY FIRM ASKED ONE QUESTION AT ONE MOMENT (2026-10-10). The margin was
// already each firm's own, but the rest of the decision was the street's: one
// lender desk set everybody's leverage, so a family office that pays cash
// stopped the day the banks stopped quoting, and every firm read today's rent
// the same way. The street turned on and off as one. Real builders differ in
// the two things that set WHEN they build, not only how much margin they ask:
//
// 1. HOW MUCH THEY BORROW. A merchant builder runs a construction loan at
//    60-75% of cost (bank construction LTC); a REIT builds off a balance sheet
//    carried at 35-45% debt to assets (Nareit); an open-end core fund runs
//    ~20-30% (NCREIF ODCE); a family office or an owner-user builds largely
//    with its own money. A firm that does not need the construction desk can
//    break ground when the desk is shut — a credit crunch, when crews are idle
//    and nobody else is building — and is the one counter-cyclical builder a
//    real town has. The leverage below is each style's ceiling: a firm takes
//    the lesser of it and what the desk will lend.
const BUILD_LTC_CAP: Record<RivalStyle, number> = {
  family: 0.25, owneruser: 0.35, core: 0.30, reit: 0.40, foreign: 0.40,
  slumlord: 0.60, developer: 0.65, merchant: 0.70, opportunistic: 0.65, pe: 0.65, vulture: 0.50,
};
export function buildLtcCap(style: RivalStyle): number { return BUILD_LTC_CAP[style] ?? 0.65; }
/**
 * BUILDS WITHOUT THE CONSTRUCTION DESK (step 7 PR 7.10, design D5): a firm
 * whose mandate builds and whose capital runs unlevered at the bottom of its
 * range (its capital row's ltv[0] = 0: a family office) can break ground
 * when the desk will not lend — if what it can deploy covers the whole
 * equity, which the caller asks. It was a style's leverage under OWN_MONEY_LTC
 * (40%, unsourced).
 */
export function buildsWithoutBank(s: GameState, r: Rival): boolean {
  const m = mindOf(s, r);
  return m.build !== "none" && capitalRow(m.capital).ltv[0] === 0;
}
//
// 2. WHAT THEY BELIEVE RENT WILL DO. Surveys of buyers and of developers find
//    expectations that extrapolate recent growth (Case, Shiller & Thompson
//    2012; Glaeser & Nathanson 2017), and the boom-bust in investment that
//    follows when builders extrapolate demand and neglect each other's supply
//    (Greenwood & Hanson 2015, ship building; the same shape in office
//    starts). Others build against the cycle: a vulture buys and builds when
//    rent is below its long-run level and expects it back. Each firm carries
//    one lean, fixed at founding: +1 carries the rent growth it has SEEN
//    (beliefs.ts: its broker's comps, its own rolls and a survey two quarters
//    old, remembered with half the weight on the last year) through
//    delivery; -1 expects the gap to the ten-year average
//    to close at the speed rent gaps close (REVERT_PER_YR below). Zero reads today's rent as the desk does. The style
//    tilts the draw — merchant builders extrapolate, vultures and patient
//    family money lean the other way — and the rest is the firm. Shape
//    parameters, stated as such.
const OUTLOOK_TILT: Partial<Record<RivalStyle, number>> = {
  merchant: 0.35, developer: 0.25, opportunistic: 0.2, pe: 0.1,
  family: -0.2, core: -0.1, vulture: -0.5,
};
/**
 * HOW FAST A RENT GAP CLOSES, share of the gap a year. [S~] The rent-gap
 * coefficient of the office rental-adjustment equation %dR = a(v* - v) +
 * b(R* - R): b = 0.112 (Sydney, Hendershott 1996), 0.139 (Sydney re-estimated)
 * and 0.201 (London, Hendershott, Lizieri & Matysiak 1999) — Hendershott &
 * MacGregor, "Estimation of the Rental Adjustment Process", ERES 2001,
 * Table 1. 0.20 is the top of that range (London, the deepest market). It
 * was 0.25, credited to Wheaton & Torto, which could not be found there.
 */
const REVERT_PER_YR = 0.20;
function idHash(id: string, salt: string): number {
  let h = 2166136261;
  const str = id + salt;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
/** -1 contrarian .. +1 extrapolator. Fixed by the firm's id; no rng draw. */
export function firmOutlook(r: { id: string; style: RivalStyle }): number {
  const lean = (OUTLOOK_TILT[r.style] ?? 0) + (idHash(r.id, ":outlook") - 0.5) * 1.2;
  return Math.max(-1, Math.min(1, lean));
}
/** What a builder with this lean thinks rent at stabilisation will be, as a multiple of today's. */
export function outlookMult(s: GameState, r: { id: string; style: RivalStyle }, use: DevUse, months: number): number {
  return leanMult(s, firmOutlook(r), use, months, r);
}
/**
 * The momentum and level read through the builder's OWN forecast (beliefs.ts:
 * its broker's comps, its rolls, a survey two quarters old) — not the town's
 * true rent history. The anonymous trade reads the survey alone.
 */
function leanMult(s: GameState, lean: number, use: DevUse, months: number, who: { id: string } | null): number {
  if (lean === 0) return 1;
  const k: BuiltClass = use === "mixed" ? "multifamily" : use;
  const { g, dev } = beliefOf(s, who, k);
  // Delivery plus the first year let.
  const H = Math.max(1, months / 12 + 1);
  const m = lean > 0
    ? Math.pow(1 + lean * g, H)
    : 1 + (-lean) * (1 / (1 + dev) - 1) * (1 - Math.pow(1 - REVERT_PER_YR, H));
  return Math.max(0.7, Math.min(1.4, m));
}
/** What the start test reads of a plan: its yield on cost against its exit, its schedule, size and tax, and what keeping it costs (dev.ts DevPlan). */
export type StartPlan = Pick<DevPlan, "yieldOnCost" | "exitCap" | "months" | "sf" | "taxLoadPct" | "upkeep">;
/** The firm's own hurdle on a plan: its margin, its idle hunger, and (unless asked not to) its read of rent. */
export function firmHurdle(s: GameState, r: Rival, plan: StartPlan, use: DevUse, withOutlook = true,
  /** The market's equity stretch, when the caller has read it already (a screen reads it with dev.ts equityStretchPeek). */
  stretchIn?: number): number {
  // A firm that builds on the desk's money needs its margin on more equity when
  // the desks write less (dev.ts equityStretch); a firm that builds on its own
  // money does not.
  const stretch = buildsWithoutBank(s, r) ? 1 : stretchIn ?? equityStretch(s);
  // A plan's exitCap is a percent (the tax-loaded exit yield, dev.ts
  // planDevelopment); firmMargin reads a holder's spread against a decimal
  // cap, as every other caller passes it (capForSpread; land bid at
  // exitYieldPct / 100). Passed as a percent, a 100-200bp spread over a 7.5
  // "cap" read as a 0.1-0.3% margin, and every family, core, REIT and
  // offshore builder in town broke ground at no margin at all (seed 12007,
  // month 120: 228 of 334 vacant lots "built" by the street on today's rent
  // where the trade margin passed 4).
  // THE MARGIN IS THE FIRM'S OWN (plans.ts builderMargin, competitor rebuild
  // step 4): the return its money needs over the months it is out, built and
  // let, on what the building fetches if it sells it or is worth to it if it
  // keeps it — the same margin it bids land at, so a builder does not buy
  // dirt on one number and break ground on another.
  const M = builderMargin(s, r, {
    use, years: plan.months / 12, exitYield: plan.exitCap / 100, tax: plan.taxLoadPct / 100,
    // a plan carried in a save from before the scheme's upkeep was read keeps nothing beyond its tax
    upkeep: plan.upkeep ?? { leaseShare: 0, load: 0, locG: 0 },
  });
  return hurdleAt(plan, M * stretch) * (withOutlook ? outlookMult(s, r, use, plan.months) : 1);
}
/**
 * A FIRM THAT BUILDS TO HOLD BUILDS WHAT IT WOULD HOLD (2026-11-30). A thin
 * margin is a holder's reason to build: an owner-user puts up its own
 * premises at 0-5% (MARGIN_BAND) because it occupies them, a core fund or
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
export function buildsUse(r: Rival, use: DevUse): boolean {
  const k = use === "mixed" ? "multifamily" : use;
  // An owner-user's premises are the classes a company occupies (its style
  // row: office and industrial), whatever its trait sheet lets it BUY -- a
  // sheet's class list is a buying mandate and usually carries land, which
  // is how it gets a site for its own building, not a licence to put up flats.
  if (r.style === "owneruser") return !!BASE.owneruser.classes?.includes(k);
  const cl = paramsOf(r).classes;
  if (!cl || cl.includes("land")) return true;
  return cl.includes(k);
}
/** Whether this firm would break ground on the plan — financed its own way. */
export function firmWouldBuild(s: GameState, r: Rival, plan: StartPlan, use: DevUse, financeable: boolean): boolean {
  // The firm's own Build number (its sheet), not its style's: a core fund
  // whose sheet says it builds is a builder.
  if (!(buildAppetite(r) > 0)) return false;
  if (!financeable && !buildsWithoutBank(s, r)) return false;
  if (!buildsUse(r, use)) return false;
  return firmHurdle(s, r, plan, use) >= 1;
}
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
export function streetHurdle(s: GameState, parcels: ParcelTable, plan: StartPlan, use: DevUse, financeable: boolean, withOutlook = true): number {
  return streetRead(s, parcels, plan, use, financeable, withOutlook).h;
}
/**
 * `streetHurdle`, and WHO reads it best: a named firm, or null for the
 * anonymous merchants. One loop, so the city's start test and the Build desk's
 * "would anyone in town build this" (dev.ts townBuilderRead) are one number.
 * `stretch` is the market's equity stretch when the caller has read it
 * already; a screen must pass dev.ts equityStretchPeek, which writes nothing.
 */
export function streetRead(
  s: GameState, parcels: ParcelTable, plan: StartPlan, use: DevUse, financeable: boolean,
  withOutlook = true, stretch?: number,
): { h: number; who: string | null } {
  let best = -Infinity;
  let who: string | null = null;
  for (const r of livingRivals(s)) {
    if (!(buildAppetite(r) > 0)) continue;
    if (!financeable && !buildsWithoutBank(s, r)) continue;
    if (!buildsUse(r, use)) continue;
    // ONLY BUILDERS WHO CAN TAKE A JOB THIS MONTH (2026-10-10). This read
    // every living firm's margin, including firms at their live-job limit,
    // in arrears or out of cash. A site cleared on their numbers, nobody
    // could claim it, and the start unwound — up to 158 of 221 attempts in
    // a decade on one Frontier town, each a month's start slot spent. claimJob
    // still runs every other test (size fit, cash for the cheque, appetite).
    if (r.stressMs || !(r.cash > 0)) continue;
    if (!canCarryAnother(s, parcels, r)) continue;
    if (!hasFreeSlot(s, r)) continue;
    const h = firmHurdle(s, r, plan, use, withOutlook, stretch);
    if (h > best) who = r.name;
    best = Math.max(best, h);
  }
  return { h: best, who };
}
/** Whether any living firm can build without the construction desk. */
export function streetHasOwnMoney(s: GameState): boolean {
  return livingRivals(s).some((r) => buildAppetite(r) > 0 && buildsWithoutBank(s, r));
}

const BUILD_APPETITE: Record<RivalStyle, number> = {
  // Named builders have to actually build. Appetite used to leave the street
  // claiming ~3% of city jobs — noise, not "the rest" the docstring promised.
  // Family landlords build to hold — the walk-ups that fill a young town.
  developer: 1.15, opportunistic: 0.45, core: 0.08, family: 0.25,
  // A merchant builder is MORE of a builder than a developer is — building is
  // the entire business and the hold is an accident. Everybody else has a
  // reason not to take construction risk, and the reason differs.
  merchant: 1.35, pe: 0.50, reit: 0.14, vulture: 0.06,
  owneruser: 0.22, foreign: 0, slumlord: 0,
};
/**
 * The parcel graph, handed over by the sim at the top of each month (sim.ts
 * tickMonth, setRivalAdjacency). It used to be handed over by
 * tickRivalAssembly, which runs AFTER tickRivals: so the first month of every
 * game, and the first month after every Continue, read no graph at all, while
 * the same month played straight through read last month's — a reloaded save
 * diverged from the saved game in its first month (test/region-reload.mjs).
 */
let ADJ: Record<string, string[]> | null = null;
export function setRivalAdjacency(adjacency: Record<string, string[]> | null): void { ADJ = adjacency; }

/** Does this lot touch dirt the firm already owns — a lot, or a site it has assembled? */
function adjoinsOwnDirt(s: GameState, parcels: ParcelTable, r: Rival, bbl: string): boolean {
  if (!ADJ) return false;
  for (const n of ADJ[bbl] ?? []) {
    const root = s.merged?.[n] ?? n;
    if (root === bbl || !r.bbls.includes(root)) continue;
    if (resolveRec(parcels, s, root)?.class === "land") return true;
  }
  return false;
}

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
export function tickRivalAssembly(s: GameState, parcels: ParcelTable, adjacency: Record<string, string[]> | null) {
  ADJ = adjacency;
  if (!adjacency || s.month % 3 !== 1) return;
  const kids = new Map<string, string[]>();
  for (const [c, p] of Object.entries(s.merged ?? {})) { const k = kids.get(p) ?? []; k.push(c); kids.set(p, k); }
  const busy = new Set((s.cityJobs ?? []).map((j) => j.bbl));
  const listed = new Set(s.listings.map((l) => l.bbl));
  for (const r of livingRivals(s)) {
    // a firm whose mind builds assembles its own lots (step 7 PR 7.15: mind.build, not the style's appetite)
    if (mindOf(s, r).build === "none" || r.stressMs) continue;
    const dirt = r.bbls.filter((b) => {
      if (busy.has(b) || listed.has(b) || s.holdings[b] || s.developments[b] || s.merged?.[b] || s.cityLoans?.[b]) return false;
      const rec = resolveRec(parcels, s, b);
      return !!rec && rec.class === "land" && rec.lotArea > 0;
    });
    if (dirt.length < 2) continue;
    const pool = new Set(dirt);
    const seen = new Set<string>();
    for (const start of dirt) {
      if (seen.has(start)) continue;
      const comp = [start];
      seen.add(start);
      for (let i = 0; i < comp.length; i++) {
        for (const d of [comp[i], ...(kids.get(comp[i]) ?? [])]) {
          for (const n of adjacency[d] ?? []) {
            const root = s.merged?.[n] ?? n;
            if (pool.has(root) && !seen.has(root)) { seen.add(root); comp.push(root); }
          }
        }
      }
      if (comp.length < 2) continue;
      const apart = comp.reduce((a, b) => a + landValue(resolveRec(parcels, s, b)!, s.econ), 0);
      const bySize = comp.map((b) => ({ b, area: resolveRec(parcels, s, b)!.lotArea })).sort((a, b) => b.area - a.area || (a.b < b.b ? -1 : 1));
      const parent = bySize[0].b;
      const children = bySize.slice(1).map((x) => x.b);
      const deeds = comp.reduce((a, b) => a + 1 + (kids.get(b)?.length ?? 0), 0);
      const cost = Math.round((45_000 + 30_000 * deeds) * s.econ.costIdx);
      if (r.cash < cost) continue;
      const before = { ...(s.merged ?? {}) };
      s.merged ??= {};
      for (const c of children) {
        s.merged[c] = parent;
        for (const k of kids.get(c) ?? []) s.merged[k] = parent;
        mergedTouched();
      }
      const site = resolveRec(parcels, s, parent)!;
      // Dirt prices close to additively (measured: a merged site at 99.6% of
      // its lots apart), so "worth more" would never be met; the builder folds
      // when the site holds its value, within the filing's own cost.
      if (landValue(site, s.econ) < apart * 0.98) { s.merged = before; continue; }
      r.cash -= cost;
      mleg(s, rk(r), "cash", -cost, "assembly", "x:costs");
      r.bbls = r.bbls.filter((b) => !children.includes(b));
      for (const c of children) {
        forgetDeed(r, c);
        const k = kids.get(parent) ?? [];
        k.push(c, ...(kids.get(c) ?? []));
        kids.set(parent, k);
        kids.delete(c);
        pool.delete(c);
      }
      logFirm(s, r, "plan", `assembled ${deeds} lots at ${site.address} into one site of ${Math.round(site.lotArea).toLocaleString()} sf`, parent);
      if (stakeIn(s, parcels, site, r.id) || deeds >= 4) {
        s.news.unshift({
          q: s.month, kind: "info",
          text: `${r.name} assembled ${deeds} lots at ${site.address} into one ${Math.round(site.lotArea).toLocaleString()} sf site.`,
        });
      }
    }
  }
}

/**
 * A FIRM'S SMALLEST CHEQUE (owner, Oct 2026: "more rivals should develop high
 * quality buildings instead of acquiring a ton of them"). An investment
 * committee has a minimum deal size, and it grows with the fund: a platform
 * with $400M of equity does not underwrite a $900K walk-up, because the work
 * of closing it is the same as the work of closing a $20M tower and it moves
 * nothing. The deal-count capacity below counted deals, not dollars, so the
 * biggest firms filled their eight a year with whatever was on the tape and
 * held a hundred small buildings by mid-century while the player, building a
 * few good ones, held five. The ticket is a share of the firm's own equity, by
 * style: institutions and offshore money the largest, family offices and
 * small landlords the smallest, owner-users none (they buy premises, not a
 * portfolio). A small firm's ticket is under any building in town, so the
 * young firms still buy what young firms buy.
 */
const TICKET_PCT: Record<RivalStyle, number> = {
  core: 0.02, reit: 0.02, foreign: 0.025, pe: 0.015,
  opportunistic: 0.01, developer: 0.01, merchant: 0.01,
  vulture: 0.006, family: 0.006, slumlord: 0.004, owneruser: 0,
};
export function minTicket(r: Rival): number {
  const eq = Math.max(0, (r.aum ?? 0) - r.debt + r.cash);
  return (TICKET_PCT[r.style] ?? 0) * eq;
}

// ---------------------------------------------------------------- deal equity
//
// A DEAL-BY-DEAL SPONSOR SYNDICATES EACH JOB. That sentence was already in
// this file (RECALL: "a merchant builder syndicates each job and dissolves it
// at the sale") and nothing acted on it: a merchant builder or a developer
// had to write every dollar of a job's equity out of its own operating
// account. Measured, 6 seeds x 100 years, no player: the three opening
// merchants sold their opening books down on the hold clock by year five,
// could not fund a single city job (claimJob's median day-one cheque $6.0M
// against a median builder account of $1.3M, tools/claim-gates.mjs) and were
// wound up as empty books inside the first decade — the one style whose whole
// business is building, extinct before the town had built anything.
//
// So a merchant builder and a developer raise each job's equity from outside
// investors and write the co-invest themselves. Ten per cent is the standard
// sponsor co-invest in a development joint venture (the "90/10 JV"; 5-10% is
// the range institutional LPs require of a developer partner). The investors
// are paid at the sale through the same pref and promote the player's own
// vehicle runs on (FUND_PREF, FUND_PROMOTE, fund.ts): capital back with the
// pref first, then the excess split with the sponsor taking the promote. The
// firm owns and runs the building in between, which is what the operating
// partner in a JV does. Fund vehicles (pe, opportunistic, the institutions)
// raised their equity at the fund level and use their own account.
//
// What is NOT modelled: the investors' share of operating cash flow between
// delivery and sale. A merchant holds 18-42 months (MERCHANT_MIN_LEASE_M,
// MERCHANT_MAX_HOLD_M), mostly in lease-up; the whole of that cash stays with
// the sponsor, which overstates it by the investors' share of a thin number.
/** [S~: an operating partner's share of JV equity is typically 5-10% (90/10 or 95/5 splits; JD Supra, "Real estate joint ventures: marriage of equity and expertise"; Lightstone, GP co-investment glossary).] */
export const SPONSOR_COINVEST = 0.10;
const SYNDICATES: Partial<Record<RivalStyle, boolean>> = { merchant: true, developer: true };
/** The share of a job's equity cheque the firm writes itself (1 = all of it). */
export function sponsorShare(style: RivalStyle): number {
  return SYNDICATES[style] ? SPONSOR_COINVEST : 1;
}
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
export function sponsorShareOf(s: GameState, r: Rival): number {
  if (!SYNDICATES[r.style]) return 1;
  if (!s.rivalDealTerms) return SPONSOR_COINVEST;
  const per = BAND_TERMS[rivalBand(s, r)].perOwn;
  return per > 0 ? 1 / (1 + per) : 1;
}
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
export interface JvDeal { g: number; g0: number; lp: number; pitch: number; sources: { id: InvestorSource; left: number }[]; short?: boolean }
/**
 * THE OFFERING. The job's own projection — the same one the player's
 * groundbreaking is judged on (dev.ts projectedDevIrr) — put to the deal's
 * investors net of the sponsor's promote (waterfall.ts lpNetIrr), on the
 * terms jvLpTake pays: the pref, then the excess less the promote. Pitched
 * the way most sponsors pitch, and the player's default: conservatively
 * (investors.ts PITCH_MULT).
 */
export function dealPitch(plan: DevPlan): number {
  return lpNetIrr(projectedDevIrr(plan), Math.max(1, plan.months + 12) / 12, [FUND_PREF], [FUND_PROMOTE]) * PITCH_MULT.conservative;
}
/**
 * THE FIRM'S OWN NETWORK, on the player's rule (syndicate.ts ffNetwork):
 * people who know the founders have money on the founders' scale, so it
 * opens at the firm's first equity on its race chart (the founding scale
 * reputation.ts reads too; its equity today before its first year-end), is
 * not refilled by the clock, grows by what its deals paid it and loses 70%
 * of who lost (investors.ts networkAfterDeal). [D: parity]
 */
function firmNetworkCap(r: Rival): number {
  return r.ffNet?.cap ?? Math.round(Math.max(0, r.eqHist?.length ? r.eqHist[0][1] : (r.aum ?? 0) - r.debt + r.cash));
}
/** What the firm's network has not already signed for in its live deals (syndicate.ts ffAvailable). */
function firmFfLeft(r: Rival): number {
  let tied = 0;
  for (const jv of Object.values(r.jvs ?? {})) tied += jv.src?.ff ?? 0;
  return Math.max(0, firmNetworkCap(r) - tied);
}
/** The deal this firm's investors would sign on `equity` of cash equity today, read only. */
export function dealPartners(s: GameState, r: Rival, equity: number, pitch: number): JvDeal {
  const g0 = sponsorShareOf(s, r);
  const none: JvDeal = { g: 1, g0, lp: 0, pitch, sources: [] };
  if (g0 >= 1 || !(equity > 0)) return none;
  const band = rivalBand(s, r);
  if (!(pitchAppeal(pitch, FUND_PREF, band) > 0)) return none;
  const sources = openSources(s, band, firmFfLeft(r), rivalScaleMult(s, r));
  let room = 0;
  for (const x of sources) room += Math.floor(x.left);
  const want = Math.round(equity * (1 - g0));
  const lp = Math.max(0, Math.min(want, room));
  if (!(lp > 0)) return { ...none, short: true };
  return { g: lp === want ? g0 : 1 - lp / equity, g0, lp, pitch, sources, ...(lp < want ? { short: true } : {}) };
}
/** A start no firm could fund because the deal's investors were not there: counted on the year's pool (investorPool.held). */
export function poolHeld(s: GameState): void {
  const p = investorPool(s);
  p.held = (p.held ?? 0) + 1;
}
/**
 * FORM THE DEAL: the investors sign `deal.lp` at the formation, booked once
 * against this year's pool (investors.ts commitDealPartners). The sponsor's
 * own dirt (or the building it is replacing) is its in-kind contribution. A
 * deed the firm already has partners in takes the new commitment into the
 * same deal, on the terms they signed. Mutates `s`.
 */
function formJv(s: GameState, r: Rival, bbl: string, inKind: number, deal: JvDeal): void {
  const open = r.jvs?.[bbl];
  // A deal signed before the commitment was recorded keeps its old terms.
  if (!(deal.lp > 0) || (open && open.committed === undefined)) return;
  r.ffNet ??= { cap: firmNetworkCap(r) };
  const src = commitDealPartners(s, deal.sources, deal.lp);
  if (open) {
    open.committed = (open.committed ?? 0) + deal.lp;
    for (const [k, v] of Object.entries(src)) if (v) (open.src ??= {})[k as InvestorSource] = (open.src?.[k as InvestorSource] ?? 0) + v;
    return;
  }
  (r.jvs ??= {})[bbl] = { lp: 0, gp: Math.max(0, Math.round(inKind)), m: s.month, g: deal.g, pitch: deal.pitch, committed: deal.lp, src };
}
/**
 * What the deal's investors write of a cheque the firm is about to pay on
 * this job: their share, called on what they signed for and no further — an
 * overrun past their commitment is the sponsor's, as it is the player's
 * (syndicate.ts: the sponsor guarantees completion). A deal formed before
 * the commitment was recorded keeps its old terms (uncapped).
 */
function jvCall(r: Rival, bbl: string, cheque: number): number {
  const jv = r.jvs?.[bbl];
  if (!jv || !(cheque > 0)) return 0;
  const g = jv.g ?? SPONSOR_COINVEST;
  if (g >= 1) return 0;
  const lp = Math.round(cheque * (1 - g));
  return jv.committed === undefined ? lp : Math.max(0, Math.min(lp, jv.committed - jv.lp));
}
/** The deal investors pay their call on an equity cheque the firm is about to pay on this job. Returns what came in. */
function jvFund(s: GameState, r: Rival, bbl: string, cheque: number): number {
  const lp = jvCall(r, bbl, cheque);
  if (!(lp > 0)) return 0;
  const jv = r.jvs![bbl];
  jv.mw = jv.lp + lp > 0 ? ((jv.mw ?? jv.m) * jv.lp + s.month * lp) / (jv.lp + lp) : s.month;
  jv.lp += lp;
  jv.gp += cheque - lp;
  r.cash += lp;
  mleg(s, rk(r), "cash", lp, "jvPartners", "x:lp");
  return lp;
}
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
export function noteRealised(s: GameState, r: Rival, jv: { lp: number; gp: number; m: number; mw?: number; pitch?: number; committed?: number; src?: Partial<Record<InvestorSource, number>> } | undefined, price: number, lpOut: number, lost = false): void {
  const rows = (r.realised ??= []);
  if (jv && jv.lp > 0) {
    const mult = lost ? 0 : Math.max(0, lpOut) / jv.lp;
    // The firm's own network takes the deal's end on the player's rule.
    if (jv.src?.ff && jv.committed) r.ffNet = { cap: networkAfterDeal(firmNetworkCap(r), jv.src.ff / jv.committed, jv.lp, lost ? 0 : Math.max(0, lpOut)) };
    // Their realised IRR: one cheque at the money-weighted month in, one out today.
    const yrs = Math.max(1, s.month - (jv.mw ?? jv.m)) / 12;
    const irr = mult > 0 ? Math.pow(mult, 1 / yrs) - 1 : -1;
    rows.push({ m: s.month, eq: Math.round(jv.lp + jv.gp), mult: Math.round(mult * 100) / 100, lp: true, irr: Math.round(irr * 1000) / 1000, ...(jv.pitch !== undefined ? { pitch: Math.round(jv.pitch * 1000) / 1000 } : {}) });
  } else {
    const eq = Math.round(Math.max(0, price) * (1 - Math.max(0, Math.min(0.95, r.targetLtv))));
    if (!(eq > 0)) return;
    if (lost) rows.push({ m: s.month, eq, mult: 0 });
    else if (r.stressMs) rows.push({ m: s.month, eq, forced: true });
    else rows.push({ m: s.month, eq });
  }
  while (rows.length && s.month - rows[0].m > 360) rows.shift();
}
/**
 * A DEED LOST TO ITS LENDER (a handback, a foreclosure, a note's receiver), on
 * the firm's record at 0x, sized at what the debt was written against. Call it
 * before the deed's papers are forgotten.
 */
export function noteLost(s: GameState, r: Rival, bbl: string): void {
  const loan = s.cityLoans?.[bbl];
  const debt = loan && loan.obligorId === r.id ? loan.balance : 0;
  const value = debt / Math.max(0.05, Math.min(0.95, r.targetLtv));
  noteRealised(s, r, r.jvs?.[bbl], value, 0, true);
}
/** The deal investors' interest in a deed, removed — read it before the deed moves. */
function takeJv(r: Rival, bbl: string): NonNullable<Rival["jvs"]>[string] | undefined {
  const jv = r.jvs?.[bbl];
  if (jv) delete r.jvs![bbl];
  return jv;
}
/**
 * WHAT THE DEAL INVESTORS TAKE OUT OF A SALE that nets the partnership `net`
 * (price less the debt retired and the tax): their capital and the pref
 * first, pro rata with the sponsor's; above that, their share of the excess
 * after the sponsor's promote. Nothing when the sale nets nothing — equity
 * is last in line.
 */
export function jvLpTake(jv: { lp: number; gp: number; m: number } | undefined, net: number, month: number): number {
  if (!jv || !(net > 0)) return 0;
  const paidIn = jv.lp + jv.gp;
  if (!(paidIn > 0)) return 0;
  const lpFrac = jv.lp / paidIn;
  const pref = paidIn * Math.pow(1 + FUND_PREF, Math.max(0, month - jv.m) / 12);
  if (net <= pref) return Math.round(net * lpFrac);
  return Math.round(pref * lpFrac + (net - pref) * lpFrac * (1 - FUND_PROMOTE));
}

/**
 * WHAT A FIRM HAS ALREADY PROMISED ITS LIVE JOBS — the equity still to be paid
 * in on frames it has started (2026-10-12).
 *
 * This replaced a flat count of concurrent jobs per style (three for a
 * developer, one for a family office, whatever its size). A real developer
 * runs as many projects as its equity and its lenders will carry — a large
 * shop dozens, a small one one — and nobody waits in a queue for permission.
 * The count was standing in for a balance-sheet test the cheque checks did
 * not make: they asked whether the firm could write the NEXT job's first
 * draw, not whether that cash was already spoken for. So the test is now the
 * real one: what the firm has, net of what it owes the frames it has going.
 */
function committedEquity(s: GameState, r: Rival): number {
  let owed = 0;
  for (const j of s.cityJobs ?? []) {
    if (j.firmId === r.id && !j.orphaned) owed += Math.max(0, j.equityLeft ?? 0);
  }
  return owed;
}
/** Cash the firm can put into a new job: what it holds, less what its live jobs still need. */
export function freeCash(s: GameState, parcels: ParcelTable, r: Rival): number {
  // ...and the equity for any closing it has signed for (contractedEquity).
  return r.cash - committedEquity(s, r) - contractedEquity(s, parcels, r);
}
/** Whether the firm's balance sheet can take another frame at all. */
export function canCarryAnother(s: GameState, parcels: ParcelTable, r: Rival): boolean {
  return freeCash(s, parcels, r) + (r.uncalled ?? 0) > 0;
}

/**
 * ONE DEED, ONE OWNER.
 *
 * Every path that hands a parcel to a firm goes through here, because the ones
 * that did not each grew their own way of putting the same building on two
 * balance sheets — a receiver still listing a site the buyer had already
 * taken, a rescued frame added to the taker while the dead sponsor kept it.
 * Strip it from whoever has it, pay them if there is a price, then record it.
 */
export function transferDeed(s: GameState, bbl: string, to: Rival, price: number, deal = true, rec?: ParcelRecord | null) {
  // THE HOLD CLOCK GOES WITH A COMPANY (`deal` false, no price): see below.
  let since: number | undefined;
  for (const r of s.rivals ?? []) {
    if (r === to || !r.bbls.includes(bbl)) continue;
    if (!deal && price <= 0) since ??= r.heldSince?.[bbl] ?? r.bornM;
    // A deed that moves at a price is a sale like any other (firmSells: the
    // gain taxed, the loan paid, the costs and the partners settled).
    if (price > 0) { firmSells(s, r, bbl, price, rk(to), rec); continue; }
    r.bbls = r.bbls.filter((b) => b !== bbl);
    takeJv(r, bbl);
    // The paper goes with the deed. Leaving a stale extension record behind
    // meant that if the same firm ever bought the same corner back, its first
    // month of ownership arrived with an expired forbearance already on file.
    forgetDeed(r, bbl);
    // A deed that moves for nothing still takes its loan off the old owner's
    // record (rivalDebt.settleSale) — the debt it secured stays owed, on the line.
    settleSale(s, r, bbl, 0);
  }
  const arrived = !to.bbls.includes(bbl);
  if (arrived) to.bbls.push(bbl);
  // A deed that comes with a company (a merger, a take-private, a family's
  // split: `deal` false) is not its acquisition team's deal: one corporate
  // transaction, not a building's diligence and closing. Start the log
  // before the hold clock is stamped, or the fallback (dealLog) reads the
  // deed back in from heldSince.
  if (!deal) to.deals ??= dealLog(to);
  // WHEN THE DEED ARRIVED. A hold period is the difference between a family
  // office and a private-equity fund, and it cannot be modelled without
  // knowing how long each building has actually been owned.
  //
  // ...AND A DEED THAT COMES WITH A COMPANY WAS NOT BOUGHT TODAY (2026-11-30).
  // A merger, a take-private or an heirs' split moves the entity, not the
  // building: no deed is recorded, the property keeps its inside basis (the
  // absorbed firm's basis is carried over, corporate.ts absorb) and with it
  // its holding period — a tacked holding period for property received in a
  // carryover-basis transfer [S: 26 U.S.C. §1223(2)]. Stamping today made
  // every such deed read as a fresh acquisition: a raider's desk read busy
  // (takeprivate.ts, a deed in the last twelve months), a thesis read as
  // having bought (strategy.ts boughtSince), a fund-life or hold-period sale
  // clock restarted, a retiring family read as still buying
  // (tickRivalRetirements). The deal log already left these out (`deal`);
  // the clock now agrees. A deed the old owner never dated carries the date
  // its hold clock read (the firm's founding, as every reader falls back).
  (to.heldSince ??= {})[bbl] = since ?? s.month;
  // A deal for its team only if the deed came from somebody else: its own
  // building opening (jobDelivered) is not one.
  if (arrived && deal) noteDeal(to, bbl, s.month);
}

/**
 * IS THIS ABOUT THE PLAYER AT ALL?
 *
 * The rule actions.ts settled on for ordinary trades, applied to the two other
 * routine things a named firm does on the front page. A tape print is not news
 * — measured over twenty-five years, "Sold: X went to a 1031 buyer at $Y" was
 * the single most common line in the paper, and burying the sector turn and the
 * bank failure under it is the whole defect. Two things make a routine event
 * worth telling a principal about:
 *
 *   YOU HAVE A STAKE. It is on your block or in your submarket, so the price it
 *   sets is the comp your own building gets marked against and the space it
 *   opens is the space your tenant is about to tour.
 *
 *   YOU KNOW THEM. You have traded with, been beaten by, or insulted this firm,
 *   so what they are doing with their book is information about a counterparty
 *   rather than about a stranger.
 *
 * Everything else already goes where it belongs: a sale reaches the comps tape
 * through `recordComp`, and delivered square feet reach the market through the
 * cohort pipeline whether or not anybody reads about it.
 */
function stakeIn(s: GameState, parcels: ParcelTable, rec: ParcelRecord, firmId?: string): boolean {
  if (firmId && s.street?.[firmId]) return true;
  for (const b of Object.keys(s.holdings)) {
    const mine = resolveRec(parcels, s, b);
    if (mine && (mine.block === rec.block || mine.district === rec.district)) return true;
  }
  return false;
}

/**
 * WHAT THE CORPORATE LINE WOULD ADVANCE TOWARD A CHEQUE OF `need`.
 *
 * A firm on this street already draws its line for the equity in an
 * acquisition when the operating account is thin (`rivalBuys`) and for a
 * balloon (`tickMaturities`). A groundbreak's first equity draw is the same
 * kind of cheque written by the same treasurer, and it was the one place the
 * line was not asked: `claimJob` and `startOwnJob` tested the operating
 * account alone. Measured over 40 years of seed 7777 (tools/claim-gates.mjs):
 * of the 307 firm-job pairs that failed on cash, the firm's own line — the
 * covenant room `lineRoom` sizes at the income desks and the land loan — would
 * have covered 170. One firm, one balance sheet, one funding rule.
 */
function lineDrawFor(s: GameState, parcels: ParcelTable, r: Rival, need: number): number {
  if (r.cash >= need) return 0;
  let aum = r.aum, noiYr = r.markNoi, landV = r.markLand;
  if (aum === undefined || noiYr === undefined || landV === undefined) {
    const m = markRival(s, parcels, r);
    aum = m.aum; noiYr = m.noiYr; landV = m.landV;
  }
  const room = Math.max(0, lineRoom(s, r, aum, noiYr, landV));
  return Math.max(0, Math.min(room, need - r.cash));
}
/** Book a line draw: an outstanding balance at the firm's bank (rivalDebt.drawLine). */
function drawLine(s: GameState, r: Rival, draw: number) {
  lineDraw(s, r, draw);
}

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
export function claimJob(
  s: GameState, parcels: ParcelTable, bbl: string,
  use: DevUse, sf: number, floors: number, deliverM: number,
  // WHETHER THIS CORNER IS NEXT DOOR TO SOMETHING YOU OWN. Computed at the
  // call site, where the adjacency table is already in scope.
  nearPlayer: boolean,
  underwriting: DevPlan | undefined,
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
  held?: { pool: boolean },
  /**
   * The deposit `only` already paid the lot's holder under its land contract
   * (dev.ts developerLook, step 7 PR 7.12): credited against the price at the
   * closing, so only the rest is paid now.
   */
  deposit = 0,
): Rival | null {
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return null;
  const shared = underwriting
    ? { plan: underwriting, clears: underwriting.ltcMax > 0 }
    : underwriteDevelopment(s, parcels, bbl, use, floors, cityCoverage(use));
  // Whether the margin is enough, and whether the job needs the bank at all,
  // is each firm's own (`firmWouldBuild`), checked runner by runner below. A
  // plan the construction desk will not lend on can still go to a firm that
  // builds with its own money.
  if (!shared?.plan) return null;
  const plan = shared.plan;
  const financeable = plan.ltcMax > 0 && plan.commitment > 0;
  const cost = plan.costTotal;
  const land = plan.landBasis;
  const ltc = plan.ltc;
  // LOAN-TO-COST MEANS COST, AND COST INCLUDES THE SITE.
  //
  // This required the dirt to be bought outright, in cash, on top of the equity
  // slice of the build — `cost * (1 - ltc) + land`. No construction lender
  // works that way and no developer would survive one that did. A construction
  // facility is sized against TOTAL project cost, land included; the sponsor
  // puts up its share of the whole and the loan advances against the rest, with
  // the site counted into the basis at what was paid for it.
  //
  // The old form was not a small conservatism, it was the reason the street
  // does not build. Measured over two towns and thirty years, named firms broke
  // ground on 9 of 307 jobs — 2.9% — while `claimJob`'s own docstring says the
  // split should be "most construction... done by people you have never heard
  // of, and the rest... by the four names you compete with every month". 2.9%
  // is not the rest, it is noise. The arithmetic: the city breaks ground on
  // sites whose median land is $8.5M, and the median firm holds $0.8M of cash.
  // Requiring all of the first from all of the second failed by an order of
  // magnitude, every time, for fifty years.
  // Sponsor equity against TOTAL project cost (land + hard). Day-one is a
  // first equity draw of that total — not "100% of the dirt PLUS 85% of
  // equity", which double-counted the site and left named firms at ~3% of
  // groundbreaks against median land of several million.
  const projectCost = cost + land;
  // Each firm borrows the lesser of what the desk will lend and its mind's
  // ceiling (mind.ltvMax, step 7 PR 7.10, design D5); nothing at all when the
  // desk is shut. It was the style's BUILD_LTC_CAP.
  const ltcOf = (r: Rival) => financeable ? Math.min(ltc, mindOf(s, r).ltvMax) : 0;
  const equityOf = (r: Rival) => Math.round(projectCost * (1 - ltcOf(r)));
  // EQUITY FIRST (design D5): the site is paid at the closing out of the
  // equity, and the rest of the equity goes in as the work does (fundJobs
  // draws equityLeft before the loan). It was a 40% first draw [K].
  const fromOwner0 = !s.holdings[bbl] && !ownerOf(s, bbl) && s.streetDeedHolder?.[bbl] !== undefined;
  const siteOwed = fromOwner0 ? Math.max(0, Math.round(land - deposit)) : 0;
  const dayOneOf = (r: Rival) => Math.min(equityOf(r), siteOwed);
  // THE DEAL'S INVESTORS, read once per firm (dealPartners): who signs, and
  // the firm's own share of each cheque when they do not sign for all of it.
  let pitch: number | undefined;
  const deals = new Map<string, JvDeal>();
  const dealOf = (r: Rival): JvDeal => {
    let d = deals.get(r.id);
    if (!d) { d = dealPartners(s, r, equityOf(r), pitch ??= dealPitch(plan)); deals.set(r.id, d); }
    return d;
  };
  let poolBound = false;

  const runners = [only].filter((r) => {
    // THE SCHEME HOLDS A PLACE IN ITS DEVELOPMENT TEAM from the commitment
    // (step 7 PR 7.10): a firm with a team is not held to a jobs cap besides
    // (paramsOf jobs); one without keeps its sheet's Capacity.
    if (!teamFor(s, r) && r.sheet && (s.cityJobs ?? []).filter((j) => j.firmId === r.id && !j.orphaned).length >= paramsOf(r).jobs) return false;
    // ...AND BUYS THE SITE WITH A FREE PLACE IN ITS TEAM, as it buys a lot on
    // the tape (propmarket.ts landBidRound): seed 12007, months 1-120, the
    // player idle, O'Hare & Daughters (two deals a year) took a third site
    // in twelve months this way at month 84.
    if (!r.bbls.includes(bbl) && dealRoom(s, r, bbl) <= 0) return false;
    // A JOB HAS TO FIT THE FIRM (design D5): its own share of the equity
    // within what it can deploy (positionOf: its cash and line less its
    // reserve and what it owes its live jobs), and the closing's cheque in
    // its account or on its line now. It was aum x 0.9 + cash x 5 and a
    // $400K / 4%-of-cash cushion [K]; the reserve is the firm's own.
    const deployable = positionOf(s, parcels, r).deployable;
    const fits = (g: number) => {
      if (equityOf(r) * g > deployable) return false;
      const need = Math.round(dayOneOf(r) * g);
      return freeCash(s, parcels, r) + lineDrawFor(s, parcels, r, need) >= need;
    };
    const deal = dealOf(r);
    const funded = fits(deal.g);
    // ...and a firm that would carry it on its band's terms, but whose
    // investors were not there to be had this year, is held by the pool.
    if (!funded && !(deal.short && fits(deal.g0))) return false;
    // THE SITE HAS TO SUIT THE BUILDER: a trophy builder does not put a
    // warehouse on the fringe because the city's pipeline offered one.
    const suit = r.sheet ? Math.min(1.6, fitOf(s, parcels, r, { ...rec, class: use === "mixed" ? "retail" : use } as ParcelRecord)) : 1;
    if (suit <= 0) return false;
    if (!funded) { poolBound = true; return false; }
    return true;
  });
  if (!runners.length) { if (poolBound && held) held.pool = true; return null; }

  // NO CONTEST FOR THE SITE (step 7 PR 7.13). The firm that decided the
  // scheme takes it if its balance sheet carries it. (From 2026-11-06 every
  // builder that cleared its own bar bid and the best read took the site,
  // against the anonymous merchants' bar; before that, a coin.)
  const best = only;

  // A groundbreak says what a builder builds, and how big.
  observe(s, best, sheetOf(best), ["build", "scale", "quality"], 0.08);
  const dayOneEquity = dayOneOf(best);
  const bestLtc = ltcOf(best);
  const bestDeal = dealOf(best);
  drawLine(s, best, lineDrawFor(s, parcels, best, Math.round(dayOneEquity * bestDeal.g)));
  // THE SITE IS BOUGHT AT THE CLOSING (2026-11-30). A site a private owner
  // holds (the deed register) is paid for on the day the firm takes it: the
  // land is the job's first draw, not a slice of every month's work, and the
  // owner is paid it (streetLoans.ts ownerSells: its note paid off out of the
  // price). Before this the land went out with the job's spending to the
  // builders ("x:build") and the register settled the owner at its appraisal
  // from nobody ("x:unrecorded:firm", $17.9M a seed over ten years,
  // test/money-audit.mjs): one sale, two halves that never met.
  const fromOwner = fromOwner0;
  const site = siteOwed;
  const siteFromCheque = Math.min(site, dayOneEquity);
  {
    // The deal's investors sign for their share of the job's equity, and
    // write their share of the firm's day-one cheque (jvFund) out of it.
    formJv(s, best, bbl, 0, bestDeal);
    const cash0 = best.cash;
    best.cash -= dayOneEquity - jvFund(s, best, bbl, dayOneEquity);
    mleg(s, rk(best), "cash", -(dayOneEquity - siteFromCheque), "build", "x:build");
    noteDeployed(best, cash0 - best.cash);
  }
  best.basis = Math.round((best.basis ?? 0) + land);
  transferDeed(s, bbl, best, land, true, resolveRec(parcels, s, bbl));
  const job = (s.cityJobs ?? []).find((j) => j.bbl === bbl);
  if (job) {
    job.firmId = best.id;
    best.lastBuildM = s.month;
    logFirm(s, best, "build", `Took the site at ${rec.address} and broke ground: ${floors} floors of ${use}`, bbl, projectCost);
    job.cost = projectCost;
    // Day-one equity is in. Remaining work draws the construction facility —
    // leaving a multi-million equityLeft balance orphaned every claimed job
    // once sponsor cash ran dry before the loan ever advanced (debt stayed 0).
    job.spent = dayOneEquity;
    job.debt = 0;
    if (bestLtc < ltc) {
      // BUILT WITH ITS OWN MONEY, OR MOSTLY. The firm pays its equity as the
      // work goes in and borrows only its own style's share — none at all
      // when it went ahead with the desk shut.
      job.equityLeft = Math.max(0, equityOf(best) - dayOneEquity);
      job.commitment = Math.round(projectCost * bestLtc * 1.12);
      job.ratePct = bestLtc > 0 ? plan.ratePct : 0;
      job.lender = bestLtc > 0 ? plan.lender : undefined;
    } else {
      // THE BANK LENDS ITS ADVANCE, NOT THE SPONSOR'S EQUITY (2026-11-18). The
      // facility was the whole unpaid balance — everything past the first
      // draw of equity (40% of it) — so the desk funded the other 60% of the
      // sponsor's equity on top of its own advance: a scheme the desk would
      // lend 13% of cost on was handed a commitment of ~73%, and developers
      // built office into a 22%-vacant market on almost none of their own
      // money (seed 12007: 70-85% of cost committed at 17-22% vacancy). The
      // commitment is the desk's advance (ltc of the project) plus the thin
      // interest reserve that keeps capitalised interest from orphaning a
      // nearly finished frame; the sponsor pays the rest of its equity as the
      // work goes in (fundJobs draws equityLeft before the loan).
      job.equityLeft = Math.max(0, equityOf(best) - dayOneEquity);
      job.commitment = Math.round(projectCost * ltc * 1.12);
      job.ratePct = plan.ratePct;
      job.lender = plan.lender;
    }
  }
  if (fromOwner) {
    // THE REST OF THE SITE, past the day-one cheque, is paid at the closing
    // the way every later draw is paid (fundJobs): the sponsor's equity first,
    // its partners' share alongside, then the construction desk's advance,
    // and anything neither covers out of the sponsor's own account. What is
    // paid now is not paid again on the schedule (job.spent).
    const rest = job ? site - siteFromCheque : 0;
    let fromEquity = 0, lent = 0, own = 0;
    if (rest > 0 && job) {
      const g = best.jvs?.[bbl] ? (best.jvs[bbl].g ?? SPONSOR_COINVEST) : 1;
      fromEquity = Math.min(rest, Math.max(0, job.equityLeft ?? 0), Math.max(0, best.cash) / Math.max(g, 1e-9));
      const room = Math.max(0, Math.max(job.debt ?? 0, job.commitment ?? 0) - (job.debt ?? 0));
      lent = job.lender ? Math.min(rest - fromEquity, room) : 0;
      own = rest - fromEquity - lent;
      const cash0 = best.cash;
      best.cash -= fromEquity + own - (best.jvs?.[bbl] && fromEquity > 0 ? jvFund(s, best, bbl, fromEquity) : 0);
      noteDeployed(best, cash0 - best.cash);
      job.equityLeft = Math.max(0, (job.equityLeft ?? 0) - fromEquity - own);
      if (lent > 0) {
        job.debt = (job.debt ?? 0) + lent;
        mleg(s, rk(best), "debt", lent, "constructionDraw", `bank:${job.lender}`);
        syncDebt(s, best);
      }
      job.spent = (job.spent ?? 0) + rest;
    }
    const paid = siteFromCheque + fromEquity + own;
    const to = ownerSells(s, parcels, bbl, paid + lent, rk(best), lent > 0 ? { cp: `bank:${job!.lender}`, amt: lent } : undefined);
    mleg(s, rk(best), "cash", -paid, "purchase", to);
  }
  poachForBuildToSuit(s, parcels, best, rec, use === "mixed" ? "retail" : use, sf, deliverM);
  if (nearPlayer) s.news.unshift({
    q: s.month, kind: "event",
    text: `${best.name} broke ground at ${rec.address} — ${(sf / 1000).toFixed(0)}k sf of ${use}, ${money(cost)}, `
      + `due ${START_YEAR + Math.floor(deliverM / 12)}. Adjacent to your building: new competing supply.`,
  });
  return best;
}

/**
 * The money going into every job the street has under way: equity first, then
 * the bank, interest capitalised into the balance. It is on their balance
 * sheet from the day the hole is dug, which is why a firm that started three
 * towers at the peak is carrying three towers' worth of debt against three
 * pieces of dirt when the market turns.
 */
function monthJobSpend(
  j: { cost?: number; spent?: number; startM: number; deliverM: number },
  month: number,
): number {
  // Gap to the S-curve target — not a raw monthly increment. Prefunding day-one
  // equity (spent > 0 at groundbreak) used to leave the curve still demanding
  // 100% of cost on top, so commitment filled, debt stopped, and every claimed
  // job orphaned with the facility "fully drawn".
  const span = Math.max(1, j.deliverM - j.startM);
  const t1 = Math.min(1, (month - j.startM + 1) / span);
  const curve = (t: number) => t * t * (3 - 2 * t);
  const target = Math.round((j.cost ?? 0) * curve(t1));
  return Math.max(0, target - (j.spent ?? 0));
}

/** True when a thin pool should kill the job rather than slip the schedule. */
function anonShouldOrphan(s: GameState, j: NonNullable<GameState["cityJobs"]>[number]): boolean {
  const progress = (j.spent ?? 0) / Math.max(1, j.cost ?? 1);
  // Only greenfield work with almost nothing spent orphans into a standing
  // skeleton, and only when credit is already frightened; a frame already in
  // the air gets finished.
  return progress < 0.12 && (s.econ.creditIdx ?? 1) < 0.70;
}

/** Orphan the frame and stall economic delivery in the same month — stock must not land while the map job dies. */
/**
 * A SPONSOR SHORT OF A DRAW GETS TIME TO CURE ONLY WHILE IT IS CURING
 * (2026-12-01). A firm that could not meet a draw (or the facility's interest)
 * slipped the job a month and tried again, with nothing to say when that ends:
 * a firm with no money coming kept its crane up for years, the delivery a month
 * ahead of the calendar every month (owner: "at the start of the game there's
 * some properties that are already in construction that never complete";
 * measured in the browser, 3 of 21 opening jobs still standing at month 36,
 * one begun at month -7 then due at month 44). A construction lender gives a
 * borrower that is getting there time and calls the loan on one that is not:
 * the slip stands while the firm's cash is above where it stood at its first
 * missed payment, and otherwise the sponsor stops work and the receiver takes
 * the frame (`orphanCityJob`; the frame is listed and the firms that can
 * finish it bid, `frameBid`) [D: the firm's own cash path; no constant].
 */
function cureOrStop(j: NonNullable<GameState["cityJobs"]>[number], r: Rival, month: number): boolean {
  // measured from the FIRST missed payment, so a month's swing in the firm's
  // cash does not call the loan on a sponsor that is getting there
  if (j.slipCash === undefined) { j.slipCash = r.cash; j.slipM = month; return true; }
  // ...AND FOR THE CURE PERIOD, NOT FOR EVER (2026-12-02). A lender lets a
  // sponsor catch up a missed draw while it is catching up, but on the same
  // calendar as any missed payment (workout.ts NOTICE_M, the cure period):
  // a sponsor that has not met a draw in that time has not cured. With no
  // clock, a firm whose cash stayed over its first-miss balance slipped its
  // job a month at a time indefinitely — seed 12007 on a generated town:
  // Quinlan & Partners' flats, $5.1M of $12.6M spent at month 6 and not a
  // dollar more, still 'under construction' with a crane up at month 174.
  return r.cash > j.slipCash && month - (j.slipM ?? month) < NOTICE_M;
}

function orphanCityJob(s: GameState, j: NonNullable<GameState["cityJobs"]>[number]) {
  j.orphaned = true;
  // A frame the sponsor walked away from is a total loss to the deal's
  // investors: their equity is in the ground and the receiver takes the site.
  if (j.firmId) {
    const r = (s.rivals ?? []).find((x) => x.id === j.firmId);
    if (r) {
      const jv = r.jvs?.[j.bbl];
      if (jv) noteRealised(s, r, jv, 0, 0, true);
      takeJv(r, j.bbl);
    }
  }
  if (j.bbl) stallSupplyProject(s, j.bbl);
}

/**
 * Anonymous city jobs: the sponsor's equity first, then the construction
 * loan, interest capitalised while the commitment has room.
 *
 * NO CITY POOL (2026-10-13). This drew every call from a citywide fund that
 * refilled at $90 per employed resident a month, floored at $8M and at
 * 20,000 jobs — numbers with no source, both floors binding in every month
 * measured, and the fund itself never short (it grew $99M -> $361M over 40
 * years on the small map). Merchant equity is raised per deal from national
 * money, not rationed by a town budget. What does stop a frame is real: a
 * greenfield job with almost nothing spent, past its loan commitment, in a
 * frightened credit window, is walked away from rather than funded out of
 * the sponsor's pocket. Everything else pays its own way.
 */
function fundAnonymousCityJob(s: GameState, j: NonNullable<GameState["cityJobs"]>[number]) {
  // Legacy unstamped jobs keep the old free path so old saves do not mass-orphan.
  if (!(j.cost ?? 0)) return;
  const spend = monthJobSpend(j, s.month);
  if (spend <= 0) return;
  const fromEquity = Math.min(spend, Math.max(0, j.equityLeft ?? 0));
  const afterEquity = spend - fromEquity;
  const commitment = Math.max(j.debt ?? 0, j.commitment ?? (j.cost ?? 0));
  const debtRoom = Math.max(0, commitment - (j.debt ?? 0));
  const fromDebt = Math.min(afterEquity, debtRoom);
  const overrun = afterEquity - fromDebt;
  if (overrun > 0 && anonShouldOrphan(s, j)) {
    orphanCityJob(s, j);
    s.news.unshift({
      q: s.month, kind: "event",
      text: `Merchant builders stopped work on a construction job: loan fully drawn, ${money(overrun)} more due, `
        + `no new equity available in this credit market.`,
    });
    return;
  }
  j.equityLeft = Math.max(0, (j.equityLeft ?? 0) - fromEquity);
  j.debt = (j.debt ?? 0) + fromDebt;
  j.spent = (j.spent ?? 0) + spend;
  const cap = Math.round(((j.debt ?? 0) * (j.ratePct ?? 8)) / 100 / 12);
  if (cap > 0) {
    const room = Math.max(0, commitment - (j.debt ?? 0));
    j.debt = (j.debt ?? 0) + Math.min(cap, room);
  }
}

export function fundJobs(s: GameState) {
  // Near-delivery anonymous work takes the pool before greenfield claims can
  // starve it — otherwise a wave of starts orphans the frames closest to
  // adding stock, which is the opposite of how a thin capital pool behaves.
  const ordered = [...(s.cityJobs ?? [])].sort((a, b) => {
    const ap = (a.spent ?? 0) / Math.max(1, a.cost ?? 1);
    const bp = (b.spent ?? 0) / Math.max(1, b.cost ?? 1);
    return bp - ap;
  });
  for (const j of ordered) {
    if (j.orphaned) continue;
    if (!j.firmId) {
      fundAnonymousCityJob(s, j);
      continue;
    }
    const r = s.rivals.find((x) => x.id === j.firmId);
    if (!r || r.failedM !== undefined) { orphanCityJob(s, j); continue; }
    const spend = monthJobSpend(j, s.month);

    // THEIR BANK FAILED TOO. No draws, so the month's work in place comes out
    // of the sponsor's own account, and the receiver's interest comes out of
    // it as well instead of capitalising. A firm with a balance sheet carries
    // the job to the finish; a firm without one leaves a frame standing on the
    // corner, and orphanToTape puts that frame in front of the player at land
    // plus a fraction of the sunk cost. This is why a seizure is the best
    // buying window in the game — it is not a bonus, it is somebody's job.
    if (j.repudiatedM !== undefined) {
      const carry = Math.round(((j.debt ?? 0) * (j.ratePct ?? 8)) / 100 / 12);
      const partnersIn = jvCall(r, j.bbl, spend + carry);
      if (r.cash + partnersIn < spend + carry) {
        orphanCityJob(s, j);
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${r.name} stopped work: construction lender seized, no refinance available, `
            + `cash exhausted. Project stalled.`,
        });
        continue;
      }
      const cash0 = r.cash;
      if (partnersIn > 0) jvFund(s, r, j.bbl, spend + carry);
      r.cash -= spend + carry;
      mleg(s, rk(r), "cash", -spend, "build", "x:build");
      mleg(s, rk(r), "cash", -carry, "interest", "x:receiver");
      noteDeployed(r, cash0 - r.cash);
      j.equityLeft = Math.max(0, (j.equityLeft ?? 0) - spend);
      j.spent = (j.spent ?? 0) + spend;

      // And the same way out the player has: another desk, once the paperwork
      // is done, and only if its advance rate on the whole cost clears what is
      // already owed to the receiver.
      if (s.month >= (j.replaceM ?? 0)) {
        const span = Math.max(1, j.deliverM - j.startM);
        const t1 = Math.min(1, (s.month - j.startM + 1) / span);
        const progress = t1 * t1 * (3 - 2 * t1);
        const toComplete = Math.max(0, (j.cost ?? 0) * (1 - progress));
        const equityLeft = Math.max(0, j.equityLeft ?? 0);
        const desk = openConstructionDesks(s)
          .filter((d) => d.name !== (j.lender ?? CONSTRUCTION_LENDER))
          .find((d) => {
            const gross = d.cap * (j.cost ?? 0);
            const newMoney = gross - (j.debt ?? 0);
            return newMoney > 0 && newMoney + equityLeft + Math.max(0, r.cash) >= toComplete;
          });
        if (desk) {
          j.lender = desk.name;
          // The new desk prices the loan on its own book, like any
          // construction loan it writes (proforma.ts constructionRatePct).
          // It was the index + 2.6 + a 0.6 "receiver's premium", both
          // unsourced; the desk's loss experience on construction paper is
          // already in its live spread.
          j.ratePct = constructionRatePct(s.econ, desk.name);
          delete j.repudiatedM;
          delete j.replaceM;
        }
      }
      continue;
    }

    if (spend > 0) {
      const fromEquity = Math.min(spend, Math.max(0, j.equityLeft ?? 0));
      const afterEquity = spend - fromEquity;
      const commitment = Math.max(j.debt ?? 0, j.commitment ?? (j.cost ?? 0));
      const debtRoom = Math.max(0, commitment - (j.debt ?? 0));
      const fromDebt = Math.min(afterEquity, debtRoom);
      const capitalCall = afterEquity - fromDebt;
      const cashNeed = fromEquity + capitalCall;
      // A syndicated job's investors meet their share of every call, up to
      // what they signed for (jvCall).
      const partnersIn = jvCall(r, j.bbl, cashNeed);
      if (r.cash + partnersIn < cashNeed) {
        // Prefer a month of schedule slip over a standing skeleton when the
        // sponsor is only short this draw — orphans were eating most named
        // starts before they could deliver.
        if ((j.spent ?? 0) > (j.cost ?? 0) * 0.15 && cureOrStop(j, r, s.month)) {
          j.deliverM = (j.deliverM ?? s.month) + 1;
          if (j.bbl) rescheduleSupplyProject(s, j.bbl, j.deliverM);
          continue;
        }
        orphanCityJob(s, j);
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${r.name} has stopped work with the construction facility fully drawn. `
            + `The remaining ${money(cashNeed)} call was more than the sponsor could fund.`,
        });
        continue;
      }
      const cash0 = r.cash;
      if (partnersIn > 0) jvFund(s, r, j.bbl, cashNeed);
      r.cash -= cashNeed;
      mleg(s, rk(r), "cash", -cashNeed, "build", "x:build");
      noteDeployed(r, cash0 - r.cash);
      j.equityLeft = Math.max(0, (j.equityLeft ?? 0) - fromEquity);
      j.debt = (j.debt ?? 0) + fromDebt;
      mleg(s, rk(r), "debt", fromDebt, "constructionDraw", `bank:${j.lender ?? "?"}`);
      syncDebt(s, r);
      j.spent = (j.spent ?? 0) + spend;
      delete j.slipCash; delete j.slipM;
    }
    // capitalised, the way construction interest actually works
    const cap = Math.round(((j.debt ?? 0) * (j.ratePct ?? 8)) / 100 / 12);
    if (cap > 0) {
      const commitment = Math.max(j.debt ?? 0, j.commitment ?? (j.cost ?? 0));
      const capitalised = Math.min(cap, Math.max(0, commitment - (j.debt ?? 0)));
      const cashInterest = cap - capitalised;
      if (cashInterest > r.cash && !cureOrStop(j, r, s.month)) {
        orphanCityJob(s, j);
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${r.name} has stopped work: it could not carry the construction loan's interest, and its lender has called the loan.`,
        });
        continue;
      }
      if (cashInterest > r.cash) {
        // Capitalise the coupon into the facility and slip — same survival
        // path anonymous jobs get when the city pool is thin for a month.
        j.debt = (j.debt ?? 0) + cap;
        mleg(s, rk(r), "debt", cap, "interestCapitalised", `bank:${j.lender ?? "?"}`);
        syncDebt(s, r);
        j.deliverM = (j.deliverM ?? s.month) + 1;
        if (j.bbl) rescheduleSupplyProject(s, j.bbl, j.deliverM);
        continue;
      }
      j.debt = (j.debt ?? 0) + capitalised;
      mleg(s, rk(r), "debt", capitalised, "interestCapitalised", `bank:${j.lender ?? "?"}`);
      syncDebt(s, r);
      r.cash -= cashInterest;
      mleg(s, rk(r), "cash", -cashInterest, "interest", `bank:${j.lender ?? "?"}`);
    }
  }
}

/**
 * SOMEBODY LENT THEM THAT MONEY.
 *
 * A firm on this street dies two ways and the news says so both times — "the
 * debt outlived the portfolio", "the buildings go to the lenders" — and until
 * now not one dollar of it reached a lender's balance sheet. Thirty-two of
 * fifty firms failed across a fifty-year run and the two bank desks' worst
 * delinquency in the whole century was 4.89%, against a market whose office
 * vacancy peaked at 28.9%. Their capital never came within a point of their
 * target, so no bank could ever fail, so every consequence hanging off a bank
 * failure — the insured deposits, the receiver's dividend, the repudiated
 * construction commitments — was machinery that could not engage.
 *
 * That is the whole 1990 mechanism and it was open at one end. Developers go
 * under; the banks that financed them eat it; enough of that and the bank goes
 * under too. This closes it.
 *
 * WHOSE LOSS IT IS. Every loan names its desk — a job carries the lender
 * that wrote it, the line its bank, each deed's mortgage the desk on the
 * record — and the estate pays them in the order a receiver does: each
 * building to its own loans, the rest to the recourse creditors (see below).
 */
function chargeSponsorFailure(s: GameState, parcels: ParcelTable, r: Rival): { desk: string; owed: number } {
  const none = { desk: "", owed: Math.max(0, r.debt) };
  if (r.debt <= 0) return none;
  // THE ESTATE PAYS IN ORDER (2026-11-06). Each building is sold into the
  // market that killed the borrower — what the street would bid for it as a
  // distress sale today (propmarket.ts forcedSalePrice): a receiver sells
  // into the room, where the firm on its way down weighed its own sales on
  // the route they would take (duressOffer) — and the proceeds go first to the
  // loans secured on it: the mortgage on the deed and any construction loan
  // on the site, pro rata between them. The street's mortgages are
  // non-recourse (deedInLieu): what a building is short by is its lender's
  // loss and no claim on the estate. A land loan is recourse, and so is a
  // construction loan (completion and repayment guaranty). What is left — the
  // cash and every building's surplus over its own loans — is the pool the
  // recourse creditors share pro rata: the line, those deficiencies, and any
  // term debt the record does not tie to a deed.
  //
  // This replaced one loss, debt less everything recovered, split across the
  // desks by exposure: a desk whose mortgage its building fully covered paid
  // for the hole in the unsecured line, and one firm's surplus building
  // covered another lender's short one.
  const sale = new Map<string, number>();
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    sale.set(bbl, forcedSalePrice(s, parcels, rec, bbl, assetValue(rec, s.econ, assetGrade(r, rec))));
  }
  // (each claim keeps the record it is: the loan the charge-off writes down)
  type Claim = { lender: string; amt: number; recourse: boolean; bbl?: string; share: number; paid: number; on?: { debt?: number } | { balance: number } | "line" };
  const claims: Claim[] = [];
  for (const j of s.cityJobs ?? []) {
    if (j.firmId !== r.id || !((j.debt ?? 0) > 0)) continue;
    claims.push({ lender: j.lender ?? CONSTRUCTION_LENDER, amt: j.debt!, recourse: true, bbl: j.bbl, share: 1, paid: 0, on: j });
  }
  // The line is its bank's loss, like any other loan, and it is unsecured.
  if ((r.lineBal ?? 0) > 0 && r.lineBank) claims.push({ lender: r.lineBank, amt: r.lineBal!, recourse: true, share: 1, paid: 0, on: "line" });
  // THE TERM DEBT LANDS ON WHOEVER HOLDS IT. The mortgage record (ledger.ts)
  // names a desk on every one of this firm's financed deeds. A syndicated
  // row's out-of-town participants take their share (no desk here).
  for (const x of Object.values(s.cityLoans ?? {})) {
    if (x.obligorId !== r.id || !(x.balance > 0) || x.heldBy) continue;
    claims.push({ lender: x.lender, amt: x.balance, recourse: x.klass === "land", bbl: x.bbl, share: x.share ?? 1, paid: 0, on: x });
  }
  // Debt the record does not tie to a deed or a desk (a line with no bank
  // named): unsecured, and spread over the live desks by book share, because
  // nothing says whose it is.
  const live = (s.lenders ?? []).filter((l) => l.failedM === undefined);
  const residual = r.debt - claims.reduce((a, c) => a + c.amt, 0);
  const books = live.reduce((a, l) => a + Math.max(0, l.book), 0);
  if (residual > 1 && books > 0) for (const l of live) {
    if (l.book > 0) claims.push({ lender: l.name, amt: residual * l.book / books, recourse: true, share: 1, paid: 0 });
  }
  // 1. Each building pays its own loans.
  let pool = Math.max(0, r.cash);
  for (const [bbl, px] of sale) {
    const on = claims.filter((c) => c.bbl === bbl);
    const owedOn = on.reduce((a, c) => a + c.amt, 0);
    const paid = Math.min(owedOn, Math.max(0, px));
    for (const c of on) c.paid += owedOn > 0 ? paid * c.amt / owedOn : 0;
    pool += Math.max(0, px) - paid;
  }
  // 2. The rest of the estate goes to the recourse claims, pro rata.
  const shortRecourse = claims.reduce((a, c) => a + (c.recourse ? c.amt - c.paid : 0), 0);
  const ratio = shortRecourse > 0 ? Math.min(1, pool / shortRecourse) : 0;
  for (const c of claims) if (c.recourse) c.paid += (c.amt - c.paid) * ratio;

  const lossBy: Record<string, number> = {};
  for (const c of claims) {
    const short = Math.max(0, c.amt - c.paid);
    if (!(short > 0)) continue;
    lossBy[c.lender] = (lossBy[c.lender] ?? 0) + short * c.share;
    if (c.share < 1) lossBy["(participants out of town)"] = (lossBy["(participants out of town)"] ?? 0) + short * (1 - c.share);
  }
  const loss = Math.round(Object.values(lossBy).reduce((a, x) => a + x, 0));
  if (loss <= 0) return none;

  // THE CHARGE-OFF WRITES THE LOAN DOWN (2026-11-30). What a desk charges off
  // leaves its book: the record keeps only what the estate is expected to
  // pay on it, and what the receiver's sales bring above that comes back to
  // the desks that took the losses (settleEstate). The loans used to stay on
  // the record at par after the charge, so a receiver sale that cleared a
  // mortgage repaid in full a loss already taken, and one that fell short
  // charged its shortfall a second time (rivalDebt.settleSale).
  for (const c of claims) {
    const short = Math.round(Math.max(0, c.amt - c.paid));
    if (!(short > 0) || !c.on) continue;
    if (c.on === "line") {
      const cut = Math.min(short, r.lineBal ?? 0);
      r.lineBal = (r.lineBal ?? 0) - cut;
      mleg(s, rk(r), "line", -cut, "chargedOff", `bank:${c.lender}`);
      mleg(s, rk(r), "debt", -cut, "chargedOff", `bank:${c.lender}`);
    } else if ("balance" in c.on) {
      const x = c.on, cut = Math.min(short, x.balance);
      x.balance -= cut;
      mleg(s, rk(r), "debt", -cut, "chargedOff", `bank:${c.lender}`);
      if (!(x.balance > 0)) { delete s.cityLoans![c.bbl!]; loanBookTouched(); }
      else loanBookTouched();
    } else {
      const j = c.on, cut = Math.min(short, j.debt ?? 0);
      j.debt = (j.debt ?? 0) - cut;
      mleg(s, rk(r), "debt", -cut, "chargedOff", `bank:${c.lender}`);
    }
  }
  syncDebt(s, r);

  let worst = { name: "", amt: 0 };
  const estate = (r.estate ??= {});
  for (const [name, amt] of Object.entries(lossBy)) {
    const share = Math.round(amt);
    if (share <= 0) continue;
    chargeLenderLoss(s, name, share, { borrower: r.name, id: r.id, cls: "income", how: "firm failed" });
    estate[name] = (estate[name] ?? 0) + share;
    if (share > worst.amt) worst = { name, amt: share };
  }
  // Only when it is big enough to be a story. A desk taking a hole worth more
  // than a twentieth of its book is news in this town.
  const wl = live.find((l) => l.name === worst.name);
  if (wl && worst.amt > wl.book * 0.02) {
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `${worst.name} has the largest exposure to the ${r.name} failure: about `
        + `$${(worst.amt / 1e6).toFixed(1)}M of a $${(loss / 1e6).toFixed(1)}M loss.`,
    });
  }
  // WHOSE PROBLEM THE BOOK IS NOW. The desk with the largest exposure is the
  // one that leads the workout and puts the relationship out as one ticket —
  // see the receiver's package in tickRivals.
  return { desk: worst.name, owed: Math.max(0, r.debt) };
}

/**
 * THE ESTATE PAYS OUT IN ORDER (2026-11-30). A failed firm's receiver sells
 * its buildings (the receiver listings, the courthouse steps, a stalled
 * frame's rescue) and every sale's proceeds land in the firm's account after
 * the loan on the deed is paid (firmSells). That account is the estate's, and
 * it pays, every month it holds money:
 *   1. the recourse debt still on the record — the line, at what the
 *      charge-off left of it (and a land loan's shortfall, which settleSale
 *      moves onto the line);
 *   2. the creditors who took losses when the firm failed, pro rata to what
 *      each charged off, up to that (r.estate): a recovery to its capital;
 *   3. once the book is sold, nothing is left to build and every creditor
 *      is whole, its partners.
 * Before this the money stayed on a firm that no longer existed ("money on
 * the dead", test/money-audit.mjs) while the desks kept the losses charged
 * against the same collateral.
 */
function settleEstate(s: GameState, r: Rival): void {
  if (!(r.cash > 0)) return;
  if ((r.lineBal ?? 0) > 0) {
    const fromLine = Math.min(r.cash, r.lineBal!);
    r.lineBal = r.lineBal! - fromLine;
    r.cash -= fromLine;
    mleg(s, rk(r), "line", -fromLine, "repay", `bank:${r.lineBank ?? "?"}`);
    mleg(s, rk(r), "cash", -fromLine, "repay", `bank:${r.lineBank ?? "?"}`);
    syncDebt(s, r);
  }
  const owed = Object.entries(r.estate ?? {}).filter(([, v]) => v > 0);
  const total = owed.reduce((a, [, v]) => a + v, 0);
  if (total > 0 && r.cash > 0) {
    const pay = Math.min(r.cash, total);
    for (const [name, v] of owed) {
      const amt = Math.round(pay * v / total);
      if (!(amt > 0)) continue;
      // a desk in town books it; the syndicated shares are paid out of town
      if (!creditLenderRecovery(s, name, amt, rk(r))) mleg(s, rk(r), "cash", -amt, "estate", "x:participants");
      else mleg(s, rk(r), "cash", -amt, "estate", `bank:${name}`);
      r.estate![name] = v - amt;
      r.cash -= amt;
    }
  }
  const creditorsWhole = !Object.values(r.estate ?? {}).some((v) => v > 0.5);
  const building = (s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
  if (r.cash > 0 && creditorsWhole && !r.bbls.length && !building && !(r.debt > 0)) returnCapital(s, r);
}

/**
 * The building opens and it is theirs. Called from the city's delivery loop so
 * there is exactly one place in the codebase where a building comes into
 * existence and exactly one place where its square feet enter the market.
 */
export function jobDelivered(s: GameState, parcels: ParcelTable, bbl: string, firmId: string, cost: number) {
  const r = s.rivals.find((x) => x.id === firmId);
  if (!r) return;
  transferDeed(s, bbl, r, 0);
  r.basis = Math.round((r.basis ?? 0) + cost);
  // THE TAKEOUT. The construction facility is repaid by a permanent mortgage
  // on the finished building — and with it any land loan the site carried —
  // written by whichever desk will take it today (rivalDebt.originateRow).
  const job = (s.cityJobs ?? []).find((j) => j.bbl === bbl && j.firmId === firmId);
  const cdebt = Math.round(job?.debt ?? 0);
  if (job && cdebt > 0) {
    job.debt = 0;
    const rec0 = resolveRec(parcels, s, bbl);
    const v0 = rec0 ? assetValue(rec0, s.econ, initialCondition(rec0)) : cost;
    const noi0 = rec0 ? noiAfterTaxYr(rec0, s.econ, initialCondition(rec0), v0) : 0;
    originateRow(s, r, bbl, cdebt, Math.max(v0, cost), noi0, { klass: rec0?.class, condition: rec0 ? initialCondition(rec0) : undefined });
  }
  (r.deliveredM ??= {})[bbl] = s.month;
  // the takeout closed: equity came back, and the team is sized again on it (step 7 PR 7.09)
  sizeDevTeam(s, parcels, r);
  const rec = resolveRec(parcels, s, bbl);
  logFirm(s, r, "open", `Opened ${rec?.address ?? bbl}${rec && rec.bldgArea ? ` — ${Math.round(rec.bldgArea / 1000)}k sf of ${CLASS_NOUN[rec.class] ?? rec.class}` : ""}`, bbl, cost);
  // A ROUTINE OPENING IS NOT NEWS. "It is competing with you tomorrow" is only
  // true if it is anywhere near you — see stakeIn. The square feet reach the
  // market either way, through the delivery cohort.
  // (Printed on a 70% coin among those until 2026-11-10; the stake is the test.)
  if (rec && stakeIn(s, parcels, rec, firmId)) {
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${r.name} delivered ${rec.address}. Vacant; new competing supply.`,
    });
  }
}

/**
 * THE FRAME NOBODY OWNS.
 *
 * A sponsor that dies mid-job leaves a part-built building standing on a site
 * the receiver has to clear. It goes to the tape at the land value plus a
 * fraction of what has been sunk — never all of it, because a stranger's
 * half-finished building is worth less than the money that went into it, and
 * because whoever buys it inherits a design they did not draw. This is the
 * best deal in development and the game could not previously produce one.
 */
/**
 * WHAT A BUILDER WOULD PAY FOR SOMEBODY ELSE'S HALF-BUILT FRAME: the finished
 * building as the street values it (the same pro forma every scheme runs, at
 * the job's own use, floors and plate, as if vacant) at this firm's own margin
 * (firmMargin), less what it still costs to finish. Zero when finishing it
 * does not pay.
 */
function frameBid(s: GameState, r: Rival, j: NonNullable<GameState["cityJobs"]>[number], rec: ParcelRecord): number {
  // Finishing a frame is building it: a firm bids only for one it would put up
  // itself (buildsUse), at the margin it builds that use at.
  if (!buildsUse(r, j.use as DevUse)) return 0;
  const floors = Math.max(1, j.floors || 1);
  const pf = developmentProForma(rec, s.econ, {
    use: j.use as DevUse, floors, coverage: Math.min(1, j.sf / Math.max(1, rec.lotArea * floors)),
    contract: "gmp", spec: j.spec ?? 0.5, asIfVacant: true,
    uw: underwritingEcon(s.econ), quote: (mix, preReserve) => marketConstructionQuote(s.econ, mix, preReserve),
  });
  if (!pf || !(pf.exitYieldPct > 0)) return 0;
  const value = pf.stabNoi / (pf.exitYieldPct / 100);
  const toFinish = Math.max(0, (j.cost ?? 0) - (j.spent ?? 0));
  // the months left to build (its share of the cost still to spend), at the firm's own margin
  const left = Math.max(0, j.deliverM - s.month);
  const M = builderMargin(s, r, {
    use: j.use as DevUse, years: left / 12, exitYield: pf.exitYieldPct / 100,
    tax: (pf.exitYieldPct - pf.exitCap) / 100, upkeep: schemeUpkeep(s.econ, pf.asBuilt, pf.stabNoi, s.month),
  });
  // and the rent it gives up while the finished building lets (proforma.ts leaseUpForgone), as every scheme is costed
  return Math.max(0, value / (1 + M) - toFinish - pf.leaseUpForgone);
}

function orphanToTape(s: GameState, parcels: ParcelTable) {
  for (const j of s.cityJobs ?? []) {
    if (!j.orphaned) continue;
    // A frame that did not sell goes back on the tape, cheaper. Standing steel
    // rusts and a stalled site is a story everybody in town knows — leaving it
    // listed once and then forever invisible meant an unsold frame simply
    // haunted the map for the rest of the century.
    if (j.listedM !== undefined && s.month - j.listedM < 24) continue;
    const rec = resolveRec(parcels, s, j.bbl);
    if (!rec || s.holdings[j.bbl] || s.listings.some((l) => l.bbl === j.bbl)) continue;
    const sunk = j.spent ?? 0;
    const progress = Math.min(0.95, sunk / Math.max(1, j.cost ?? 1));
    // THE RECEIVER ASKS WHAT THE BUILDERS WOULD PAY FOR THE FRAME (FORMULA_LEDGER
    // #25): each builder's number is the finished building's value at its own
    // margin less the cost to complete (frameBid); the receiver asks what the
    // room would pay — the second-best number, the best where only one would
    // bid — and never less than the dirt. It was the land plus the sunk cost
    // times a random 45-70% band, staled over 90 months. Sunk cost is sunk:
    // what the steel is worth is what it saves the next builder.
    void rrange(s, 0.45, 0.7, "rivals");   // the old band's draw, kept so the stream does not re-roll
    const bids = livingRivals(s).filter((r) => r.id !== j.firmId && !r.stressMs && mindOf(s, r).build !== "none")
      .map((r) => frameBid(s, r, j, rec)).filter((b) => b > 0).sort((a, b) => b - a);
    const ask = Math.round(Math.max(landValue(rec, s.econ), bids[1] ?? bids[0] ?? 0) / 1000) * 1000;
    if (ask <= 0) continue;
    const relist = j.listedM !== undefined;
    j.listedM = s.month;
    // THE RECEIVER'S LISTING RUNS A LISTING TERM (step 6.09): it is an
    // ordinary brokerage engagement, LISTING_TERM_M, not a random 8-16 months.
    // A frame that does not sell comes back after 24 months (above), cheaper.
    void rrange(s, 8, 16, "rivals");   // the old term's draw, kept so the stream does not re-roll
    s.listings.push({
      bbl: j.bbl, ask, listedM: s.month, expiresM: s.month + LISTING_TERM_M, distress: true,
      halfBuilt: { use: j.use, sf: j.sf, floors: j.floors, progress, costToComplete: Math.max(0, (j.cost ?? 0) - sunk) },
    });
    s.news.unshift({
      q: s.month, kind: "event",
      text: relist
        ? `Stalled project relisted · ${rec.address} · ${money(ask)}. No buyer last time.`
        : `Receiver sale · ${rec.address} · ${(progress * 100).toFixed(0)}% complete, `
          + `${money(ask)} for the site and frame.`,
    });
  }
}

/**
 * WHO ELSE IS IN THIS TOWN, and it should not be the same answer every time.
 *
 * FIRMS is the population of operators this city could have produced. It used
 * to be the roster, entire and identical in every game: the same thirty-five
 * names with the same capital and the same leverage, which is why a hundred
 * years later the same family office had won. Measured over twenty-two
 * unplayed centuries, Wentworth Trust finished first in eleven of them and
 * every single winner was one of five family offices — not an emergent dynasty
 * so much as the same race run twenty-two times.
 *
 * A city has the firms it happens to have. Some never got founded, some raised
 * more than others, and the one that ends up owning the place is not
 * determined on day one. So each game draws its own field: most of the
 * population turns up, a handful do not, and what they came to the table with
 * varies the way real capital raises vary.
 *
 * The bands are deliberately narrow on leverage and wide on equity. How much a
 * firm raised is a fact about its investors; how much it is willing to borrow
 * is a fact about its character, and character is what STYLE already encodes.
 */
/**
 * WHAT THE COMPETITORS OPEN WITH, BEFORE THE TOWN IS DRAWN — for the setup
 * page, so a bankroll can be chosen against something. The real cheques are
 * drawn when the town is cut (`rosterFor`: each roster firm's equity times
 * 0.55–1.75, times the island's area), so this is the honest range for that
 * draw, the typical firm (the roster's median at the middle of the draw), and
 * roughly where a given bankroll would open on the league table.
 */
export function competitorOpeningRange(citySize: string, field?: Parameters<typeof fieldRoster>[0], capital?: RivalCapital): {
  lo: number; hi: number; typical: number; firms: number; rankOf: (cash: number) => number;
} {
  const area = sizeAreaScale({ citySize }) * rivalCapitalMult(capital);
  const pool = fieldRoster(field, FIRMS);
  const eq = pool.map((f) => f.equity * area).sort((a, b) => a - b);
  const round = (v: number) => Math.round(v / 100_000) * 100_000;
  return {
    lo: round(eq[0] * 0.55),
    hi: round(eq[eq.length - 1] * 1.75),
    typical: round(eq[Math.floor(eq.length / 2)] * 1.15),
    // about 14% of the roster never gets off the ground in a given town
    firms: Math.round(pool.length * 0.86),
    rankOf: (cash) => Math.round(eq.filter((v) => v * 1.15 > cash).length * 0.86) + 1,
  };
}

function rosterFor(s: GameState): typeof FIRMS {
  // Powder scales with the map's land area (k²). Same RNG draws as before —
  // only the multiply after the raise changes — so Hamlet / Great City do not
  // re-roll the field, they resize the cheques against a bigger or smaller pond.
  // ...and by how much the town's incumbents raised (the setup page's choice).
  // `land` is the map alone: it sets how MANY firms; `area` sets their cheques.
  const land = sizeAreaScale(s);
  const area = land * rivalCapitalMult(s.setup?.rivalCapital);
  const out: typeof FIRMS = [];
  // WHO OWNS THIS TOWN, if the setup page said (setup.ts FIELDS). The default
  // field is the whole roster and takes exactly the draws it always took; a
  // narrower field is a different set of incumbents drawn the same way, and
  // its "too thin" floor below scales with it so the same share of the roster
  // has to survive the draw.
  const pool = fieldRoster(s.setup?.field, FIRMS);
  const floor = Math.round(22 * pool.length / FIRMS.length);
  for (const f of pool) {
    // A quarter of the field, at most, never got off the ground in this city.
    if (rng(s, "rivals") < 0.14) continue;
    // ITS BOOK IS ITS BOOK (FORMULA_LEDGER #21). The roster's equity is
    // what each house raised from the town's savers and institutions before
    // the game — a stated calibration of the field, sized to this island —
    // and its leverage the house's own. It was that times a 0.55-1.75 draw,
    // and the leverage ±6 points of noise.
    out.push({
      ...f,
      equity: Math.round(f.equity * area / 100_000) * 100_000,
    });
  }
  // A town with four landlords is not a market. If the draw thinned the field
  // too far, take the population as it stands — still sized to this island.
  const field = out.length >= floor ? out : pool.map((f) => ({
    ...f,
    equity: Math.round(f.equity * area / 100_000) * 100_000,
  }));
  // A BIGGER ISLAND HAS MORE LANDLORDS, NOT RICHER ONES ONLY (2026-10-10).
  // The roster was ~30 firms on every map and only their cheques scaled. Deal
  // flow — what a firm count answers to (DEPLOY_YR) — goes with the stock,
  // so a Metro or Giant map opens with more shops: the field times the
  // square root of the area, the rest of the gap left for entry to fill as
  // the tape shows it. Maps at or under the standard city draw nothing here
  // and open exactly as they did.
  if (land > 1) {
    const extra = Math.round(field.length * (Math.sqrt(land) - 1));
    const used = new Set(field.map((f) => f.name));
    for (let i = 0; i < extra; i++) {
      const fresh = NEW_FIRMS.filter((f) => !used.has(f.name));
      const f = fresh.length ? fresh[Math.floor(rng(s, "rivals") * fresh.length)] : coinFirm(s, used, "rivals");
      if (!f) break;
      used.add(f.name);
      // A bigger island's extra houses are young ones: each opened with
      // what a first-time sponsor raises from the town's money (firstCloseOf)
      // at the leverage its style's cap allows, under the 0.9 every new
      // firm's target takes (maybeNewFirm).
      field.push({
        name: f.name, style: f.style,
        equity: Math.round(firstCloseOf(s) / 100_000) * 100_000,
        // (the firm reseeds it at its own place in its kind's range: initRivals, foundingLtv)
        ltv: +(STYLE[f.style].maxLtv * 0.9).toFixed(3),
      });
    }
  }
  return field;
}

export function initRivals(s: GameState, parcels: ParcelTable, bbls: string[]): Rival[] {
  if (s.setup?.sourcedOpening) return dealtRivals(s, parcels, bbls);
  const out: Rival[] = [];
  // The built stock that isn't yours has to belong to SOMEBODY. Handing a
  // slice of it to named firms costs nothing on the map and means the town has
  // owners you can go and talk to.
  const built = bbls.filter((b) => {
    const r = parcels[b];
    return r && r.class !== "land" && r.bldgArea > 0;
  });
  // Vacant dirt for the land bank. A developer who opens fully invested in
  // standing buildings never builds — measured: zero vacant lots on every
  // builder-style firm at month zero, and ~1.3 named deliveries per city in
  // fifty years. The land bank is not decoration; it is how they break ground.
  const vacant = bbls.filter((b) => {
    const r = parcels[b];
    return r && (r.class === "land" || !r.bldgArea) && (r.lotArea ?? 0) >= 2500 && !isCivicLand(s, b);
  });
  const taken = new Set<string>();
  const roster = rosterFor(s);
  const cast = castRoster(s, roster);
  roster.forEach((f, i) => {
    const r: Rival = {
      id: `r${i}`, name: f.name, style: f.style,
      // The reserve comes OUT of what they raised, it is not conjured on top
      // of it. A firm holding back a tenth of its fund has a tenth less to buy
      // with, exactly like you do.
      cash: 0, bbls: [], debt: 0, targetLtv: f.ltv, bornM: 0, basis: 0,
    };
    seatProfile(s, r, cast[i]);
    // ITS LEVERAGE IS ITS OWN PLACE IN ITS KIND OF MONEY'S RANGE (step 6.13,
    // D11; foundingLtv), not the roster's hand-dealt figure: Harbor Point
    // Partners, a core fund, was dealt 0.52 against an open-end core fund's
    // 35% ceiling. The opening book is levered at it (openingLoan below).
    r.targetLtv = foundingLtv(s, r);
    // Its leverage appetite covers the book it opens with: a firm seeded at
    // its own covenant would breach on the first mark.
    r.sheet!.leverage = Math.max(r.sheet!.leverage, invTrait(Math.min(0.95, r.targetLtv + 0.06), LEVERAGE_RANGE[0], LEVERAGE_RANGE[1]));
    const builder = paramsOf(r).build >= 0.9;
    // Builders keep serious dry powder. A land bank without cash cannot break
    // ground — measured after the first land-bank pass: firms held 7–14 lots
    // and $1–4M, and still almost never started.
    const reserveShare = builder
      ? rrange(s, 0.34, 0.48, "rivals")
      : rrange(s, 0.06, 0.16, "rivals");
    r.cash = Math.round(f.equity * reserveShare);
    let spend = f.equity - r.cash;

    // LAND BANK FIRST for shops that build — a few sites, not the whole fund.
    // Cap lots so dirt does not immobilise the equity needed to verticalize.
    // A LAND BANKER'S BOOK IS THE DIRT: most of its fund, a dozen lots.
    const banker = landBanker(r);
    if (builder || banker || r.style === "merchant" || r.style === "developer") {
      const landBudget = Math.round(spend * (banker ? 0.85 : f.style === "merchant" ? 0.40 : 0.22));
      const maxLots = banker ? 12 : f.style === "merchant" ? 4 : 3;
      let landSpend = 0;
      let lots = 0;
      let landGuard = 0;
      // Fit taken so far toward the next lot (see the opening book below).
      let landFit = 0;
      while (landSpend < landBudget && lots < maxLots && landGuard++ < 800) {
        const bbl = vacant[Math.floor(rng(s, "rivals") * vacant.length)];
        if (!bbl || taken.has(bbl)) continue;
        const rec = parcels[bbl];
        // Its dirt is where its buildings will go: a trophy builder's land
        // bank is downtown, an industrial developer's is on the edge.
        // It takes a lot when the fit of the sites it has walked adds up to a
        // whole one (same rate as the old fit/1.4 coin, decided on its fit).
        if (r.sheet) {
          landFit += Math.min(1, fitOf(s, parcels, r, rec) / 1.4);
          if (landFit < 1) continue;
          landFit -= 1;
        }
        const v = landValue(rec, s.econ);
        if (v <= 0 || v > landBudget - landSpend + spend * 0.05) continue;
        // Prefer sites a first equity draw can actually verticalize.
        if (!banker && v > r.cash * 1.8) continue;
        if (v > spend - landSpend) continue;
        taken.add(bbl);
        r.bbls.push(bbl);
        r.basis = Math.round((r.basis ?? 0) + v);
        landSpend += v;
        lots++;
      }
      spend -= landSpend;
    }

    // buy income product until the remaining deployable equity is spent
    let guard = 0;
    // THE FIT IT HAS WALKED PAST. Each building it looks at adds its fit
    // (fitOf / 1.4, the share the opening book always took); it buys when
    // that reaches a whole building. The book takes the rate the fit coin
    // took, decided by the firm's own read of the street instead of a die.
    let bookFit = 0;
    let firstLoanM = Infinity;
    while (spend > 0 && guard++ < 3000) {
      const bbl = built[Math.floor(rng(s, "rivals") * built.length)];
      if (!bbl || taken.has(bbl)) continue;
      const rec = parcels[bbl];
      const v = assetValue(rec, s.econ, initialCondition(rec));
      if (v <= 0) continue;
      // THE OPENING BOOK LOOKS LIKE THE FIRM: what it owns on day one is drawn
      // through the same fit it will buy with, so the map shows a trophy
      // owner downtown and a slumlord on the fringe from the first month.
      bookFit += Math.min(1, fitOf(s, parcels, r, rec) / 1.4);
      if (bookFit < 1) continue;
      bookFit -= 1;
      const { debt: sized, noi } = openingLoan(s, rec, v, r.targetLtv);
      const equityIn = v - sized;
      if (equityIn > spend) { if (spend < f.equity * 0.08) break; else continue; }
      taken.add(bbl);
      r.bbls.push(bbl);
      // A REAL MORTGAGE, ALREADY PART-WAY THROUGH ITS TERM, at the desk that
      // would write it — the opening record is the town's existing paper.
      const row = originateRow(s, r, bbl, sized, v, noi, { klass: rec.class, condition: initialCondition(rec), opening: true, backdate: true });
      if (row) firstLoanM = Math.min(firstLoanM, row.originM);
      r.basis = Math.round((r.basis ?? 0) + v);
      spend -= equityIn;
    }
    // THE OPENING FUND'S VINTAGE (step 6.05, D2). A closed-end fund on the
    // opening street did not close the day you arrived: its book is part-way
    // through its loans (backdated above), and a fund's first mortgage is
    // written no earlier than the fund that signs it, so it closed no later
    // than its oldest loan [D]. Every deed it opens with is that fund's. One
    // with no loans has no such date, and reads as opened today (bornM).
    if (Number.isFinite(firstLoanM) && capitalRow(sourceOf(r)).life) {
      r.deedFundM = {};
      for (const b of r.bbls) r.deedFundM[b] = firstLoanM;
    }
    // WHAT IT RAISED AND DID NOT DEPLOY IS IN THE ACCOUNT. It used to vanish:
    // a firm whose sheet would not buy what the opening draw offered (an
    // ONLY-land banker shown buildings) opened with its fund spent on nothing.
    if (spend > 0) r.cash += Math.round(spend);
    r.home = homeDistrict(parcels, r) ?? r.home;
    out.push(r);
  });
  return out;
}

/**
 * THE OPENING BOOK'S DEBT IS SIZED BY THE TOWN'S OWN DESKS, not asserted.
 *
 * This wrote `v * f.ltv` on every building — the whole street at its
 * maximum leverage on day zero, against loans no lender ever tested.
 * Measured over ten towns: 59 firms died inside five game-years and
 * every one was an opening-roster firm (33 in year one alone; zero
 * later-raised funds died young). A town that supported thirty firms
 * yesterday does not bury a third of them the year you arrive — those
 * books were fabricated insolvent, and the wave of failures every new
 * game opened with was the init, not the market.
 *
 * `streetRefiProceeds` is the same advance/coverage/debt-yield walk the
 * street already uses for its refis and purchases. Seeding through it
 * means an incumbent's paper is paper this town's banks would actually
 * write at today's rates — a dear-money era seeds a lightly levered
 * street, which is who survives a dear-money era. The house's ltv is
 * still the cap; coverage is now the floor under it. Same fix the
 * player's side got in "devPencils must read what the desk reads".
 * Returns the loan and the building's NOI (never below zero).
 */
function openingLoan(s: GameState, rec: ParcelRecord, v: number, ltv: number): { debt: number; noi: number } {
  const noi = Math.max(0, noiAfterTaxYr(rec, s.econ, initialCondition(rec), v));
  // AND STRESS-TESTED, the way a bank sizes a loan it will hold through a
  // cycle: debt service at the street coupon plus 200bp, on a thirty-year
  // schedule, covered 1.25x. The opening book is the town's existing paper
  // and has to have survived the rates it was written in — measured, most
  // firm deaths clustered in the first seven years of a town that opened
  // into rising rates, on paper sized to the opening month's coupon alone.
  const stressK = (() => { const i = (s.econ.indexRate + RATE_SPREAD + 2) / 100 / 12; return (i / (1 - Math.pow(1 + i, -360))) * 12; })();
  const debt = Math.min(
    Math.round(v * ltv),
    streetRefiProceeds(s, v, noi, ltv).principal,
    Math.round(noi / (1.25 * stressK)),
  );
  return { debt, noi };
}

/**
 * WHO OWNS THE TOWN, DEALT FROM THE DATA (step 2b of the competitor rebuild;
 * setup.ts `sourcedOpening`). How many property firms a town this size has
 * and what kind of money each runs on are not drawn: the count is Census
 * CBP's lessors per head, and each built deed's owner is dealt from what
 * kinds of owner hold buildings of its size and value (composition.ts, every
 * table sourced there). The firms' seats go to the kinds by largest
 * remainder, the deeds by running quotas, and no dice are thrown. Deeds
 * dealt to the holders stay with the owners' register (owners.ts).
 *
 * Builders are not seated here: they are the town's existing trade
 * (dev.ts builderTarget), and CBP's lessors do not count them. A firm opens
 * with its book, the debt the desks would write on it at its kind's own
 * leverage, and a cash reserve; no land and no undrawn commitments.
 */
function dealtRivals(s: GameState, parcels: ParcelTable, bbls: string[]): Rival[] {
  const deeds: TownDeed[] = [];
  for (const b of bbls) {
    const rec = parcels[b];
    if (!rec || !(rec.class in CLASS_OCC) || !(rec.bldgArea > 0)) continue;
    const v = assetValue(rec, s.econ, initialCondition(rec));
    if (v > 0) deeds.push({ id: b, k: rec.class as BuiltClass, sf: rec.bldgArea, v });
  }
  // the field the setup chose drops kinds of money (setup.ts FIELDS)
  const drop = FIELDS.find((f) => f.id === s.setup?.field)?.drop ?? [];
  const pop = s.econ.population ?? 0;
  const target = townTarget(deeds, pop, dollarLevel(s.econ), !drop.includes("value_add_fund"));
  // the builders hold seats on the street too (firmCeiling), once they are firms
  const builders0 = s.builderFirms ? builderTarget(openingTrade(s.econ)) : 0;
  const seats = apportion(cbpFirms(pop, builders0),
    Object.fromEntries(FIRM_KINDS.map((k) => [k, drop.includes(k) ? 0 : target.deeds[k]])) as Record<FirmKind, number>);
  const party = dealDeeds(target.rows, seats);
  if (openingProbe.on) openingProbe.last = { target, seats, party, builders0 };

  // THE SEATS, kind by kind: each a name, a profile, its kind's leverage and its book.
  const out: Rival[] = [];
  const used = new Set<string>();
  for (const kind of FIRM_KINDS) {
    const n = seats[kind];
    if (!n) continue;
    const mine = target.rows.filter((row) => party[row.id] === kind)
      .sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // a REIT's sector, and a private operator's line, by the value of each class the kind was dealt
    const byClass = { office: 0, retail: 0, multifamily: 0, industrial: 0 } as Record<BuiltClass, number>;
    for (const row of mine) byClass[row.k] += row.v;
    const perClass = apportion(n, byClass);
    const sectors = (Object.keys(perClass) as BuiltClass[]).flatMap((k) => Array<BuiltClass>(perClass[k]).fill(k));
    const names = kindNames(s, kind, n, used);
    const cast = new Map<ProfileId, number>();
    const firms: Rival[] = [];
    for (let i = 0; i < n; i++) {
      const r: Rival = { id: `r${out.length + i}`, name: names[i], style: "core", capital: kind, cash: 0, bbls: [], debt: 0, targetLtv: 0, bornM: 0, basis: 0 };
      seatProfile(s, r, PROFILE_OF[castProfile(s, r, kind, sectors[i], cast)]);
      if (kind === "reit_listed" || kind === "reit_nontraded") r.classes = [sectors[i]];
      // its leverage: its own place in its kind's range, as its mind reads it (firmMind.ts foundMind)
      r.targetLtv = foundingLtv(s, r);
      // ...and its appetite covers the book it opens with, as on today's opening (initRivals)
      r.sheet!.leverage = Math.max(r.sheet!.leverage, invTrait(Math.min(0.95, r.targetLtv + 0.06), LEVERAGE_RANGE[0], LEVERAGE_RANGE[1]));
      firms.push(r);
    }
    // THE BOOKS. The kind's deeds go largest first, each to the firm that
    // wants it most (fitOf) among those whose mandate takes the class: an
    // empty seat first, so every firm opens with a building and the largest
    // go one to a firm; then a firm with room for it (half the deed or more
    // left of an even share of the kind's value); failing both, the firm with
    // the most room left.
    const each = mine.reduce((a, row) => a + row.v, 0) / n;
    const left = new Map(firms.map((r) => [r, each]));
    for (const row of mine) {
      const rec = parcels[row.id]!;
      const pick = (ok: (r: Rival) => boolean) => {
        let best: Rival | undefined, fit = -Infinity;
        for (const r of firms) {
          const cl = r.classes ?? paramsOf(r).classes;
          if ((cl && !cl.includes(row.k)) || !ok(r)) continue;
          const f = fitOf(s, parcels, r, rec);
          if (f > fit) { fit = f; best = r; }
        }
        return best;
      };
      let best = pick((r) => !r.bbls.length) ?? pick((r) => left.get(r)! >= row.v / 2);
      if (!best) for (const r of firms) if (!best || left.get(r)! > left.get(best)!) best = r;
      best!.bbls.push(row.id);
      left.set(best!, left.get(best!)! - row.v);
    }
    out.push(...firms);
  }
  const mult = rivalCapitalMult(s.setup?.rivalCapital);
  for (const r of out) {
    let equity = 0;
    for (const bbl of r.bbls) {
      const rec = parcels[bbl]!;
      const v = assetValue(rec, s.econ, initialCondition(rec));
      const { debt, noi } = openingLoan(s, rec, v, r.targetLtv);
      originateRow(s, r, bbl, debt, v, noi, { klass: rec.class, condition: initialCondition(rec), opening: true, backdate: true });
      r.basis = Math.round((r.basis ?? 0) + v);
      equity += v - debt;
    }
    // ITS DRY POWDER: its own place under the share at which a firm raises
    // again (SUCCESSOR_DRY_SHARE), scaled by how much the town's incumbents
    // raised (the setup's choice; it moves the cash, never who owns what).
    r.cash = Math.round(equity * founding(s, r.id, "dry") * SUCCESSOR_DRY_SHARE * mult);
    r.home = homeDistrict(parcels, r) ?? r.home;
  }
  return out;
}

/**
 * WHAT THE DEALT OPENING AIMED AT, for the harnesses (test/dealt-opening.mjs):
 * the target, the seats and each deed's party, as the opening read them. Off
 * in the game; one branch on a flag, like the money probe.
 */
export const openingProbe: { on: boolean; last?: { target: TownTarget; seats: Record<FirmKind, number>; party: Record<string, string>; builders0: number } } = { on: false };

const REIT_PROFILE: Record<BuiltClass, ProfileId> = { office: "officeReit", retail: "retailReit", multifamily: "residentialReit", industrial: "industrialReit" };
const OPERATOR_PROFILE: Record<BuiltClass, ProfileId> = { multifamily: "neighbourhood", retail: "highStreet", office: "netLease", industrial: "netLease" };
const CORE_PROFILES: ProfileId[] = ["core", "netLease", "highStreet", "contrarian"];

/**
 * THE PROFILE A KIND OF MONEY IS CAST AS (step 2b, design (d)). A REIT is its
 * sector's REIT; a pension account is core; an open-end fund takes the core
 * fund's shapes in turn, the least used first; value-add funds and
 * syndicators buy to reposition; foreign money buys trophies; a private
 * operator runs its line (flats as a neighbourhood operator, shops on the
 * high street, offices and sheds on net lease). Never a slumlord.
 */
function castProfile(s: GameState, r: Rival, kind: FirmKind, sector: BuiltClass, used: Map<ProfileId, number>): ProfileId {
  switch (kind) {
    case "reit_listed": case "reit_nontraded": return REIT_PROFILE[sector];
    case "pension_sma": return "core";
    case "core_open_end": {
      const least = Math.min(...CORE_PROFILES.map((p) => used.get(p) ?? 0));
      const ties = CORE_PROFILES.filter((p) => (used.get(p) ?? 0) === least);
      const p = ties[Math.floor(founding(s, r.id, "cast") * ties.length)];
      used.set(p, least + 1);
      return p;
    }
    case "value_add_fund": case "syndicator": return "valueAdd";
    case "cross_border": return "foreignTrophy";
    case "private_operator": return OPERATOR_PROFILE[sector];
  }
}

/** A pension account or an insurer's is named as one (firmMind.ts SMA_NAME reads these). */
const PENSION_HOUSES = ["Mutual Life", "Employees' Pension Fund", "Assurance"];
/** A REIT is a trust by law (26 U.S.C. 856), and is named as one. */
const REIT_HOUSES = ["Realty Trust", "Property Trust", "Income Trust"];

/**
 * THE NAMES A KIND OF MONEY OPENS UNDER: the roster's houses of that kind
 * (FIRMS), then the spare list's (NEW_FIRMS), each in this town's own order;
 * then names coined from the town's surnames.
 */
function kindNames(s: GameState, kind: FirmKind, n: number, used: Set<string>): string[] {
  const ofKind = (xs: { name: string; style: RivalStyle; profile?: ProfileId }[]) => xs
    .filter((f) => !used.has(f.name) && sourceOf(f) === kind).map((f) => f.name)
    .sort((a, b) => founding(s, a, "seat") - founding(s, b, "seat"));
  const names = [...ofKind(FIRMS), ...ofKind(NEW_FIRMS)].slice(0, n);
  names.forEach((x) => used.add(x));
  for (let i = names.length; i < n; i++) {
    const pool = namePool();
    const forms = kind === "pension_sma" ? PENSION_HOUSES : kind.startsWith("reit") ? REIT_HOUSES : HOUSES.filter((h) => h !== "Development Co.");
    const lead = pool[Math.floor(founding(s, `${kind}:${i}`, "lead") * pool.length)];
    const at = Math.floor(founding(s, `${kind}:${i}`, "house") * forms.length);
    const name = spareFirmName(used, lead, [...forms.slice(at), ...forms.slice(0, at)]) ?? spareFirmName(used) ?? `${lead} ${i}`;
    used.add(name);
    names.push(name);
  }
  return names;
}

/**
 * ITS LEVERAGE APPETITE COVERS THE BOOK IT OPENS WITH, AS MARKED. The opening
 * book is bought at value and marked through occupancy and condition on the
 * town's settled demand, which reads a little lower — so the floor is taken
 * off that mark, with a five-point cushion, not off the price. A firm seeded
 * at its own covenant would be a forced seller in month one, and that would
 * be the init talking, not the market. A rule the book already breaks goes.
 * Called once by `newGame`, after the map has reconciled its demand.
 */
export function settleOpeningLeverage(s: GameState, parcels: ParcelTable) {
  // Every feud needs somebody on the other side: the nearest firm of the same
  // style, or failing that any other, by hash.
  for (const r of s.rivals ?? []) {
    if (!r.quirks?.includes("feuding") || r.feud) continue;
    const others = (s.rivals ?? []).filter((x) => x !== r);
    const same = others.filter((x) => x.style === r.style);
    const pool = same.length ? same : others;
    if (pool.length) r.feud = pool[Math.floor(hash01(`${s.seed}:feud:${r.id}`) * pool.length)].id;
  }
  for (const r of s.rivals ?? []) {
    if (!r.sheet || !r.bbls.length) continue;
    const m = markRival(s, parcels, r);
    const ltv = m.aum > 0 ? r.debt / m.aum : 0;
    if (ltv + 0.05 > 0.5) r.rules = (r.rules ?? []).filter((x) => x !== "neverAbove50");
    r.sheet.leverage = Math.max(r.sheet.leverage, invTrait(Math.min(0.95, ltv + 0.05), LEVERAGE_RANGE[0], LEVERAGE_RANGE[1]) + 1);
    // Every firm opens the game with a plan.
    const pr = paramsOf(r);
    reviewThesis(s, parcels, r, { maxLtv: ltvCeiling(s, r), lev: ltv, classes: pr.classes, builds: pr.build > 0 });
    r.rateYr = s.econ.indexRate;
  }
}

/** The district a firm's book is thickest in — its home turf. */
function homeDistrict(parcels: ParcelTable, r: Rival): string | undefined {
  const c = new Map<string, number>();
  for (const b of r.bbls) { const d = parcels[b]?.district; if (d) c.set(d, (c.get(d) ?? 0) + 1); }
  let best: string | undefined, n = 0;
  for (const [d, k] of c) if (k > n) { n = k; best = d; }
  return best;
}

/** How a firm's stewardship reads, in words, for the balance sheet. */
export function rivalCondition(r: Rival): Condition {
  const c = r.condIdx ?? 0.8;
  return c > 0.78 ? "good" : c > 0.52 ? "standard" : "worn";
}

const GRADES: Condition[] = ["worn", "standard", "good"];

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
export function assetGrade(r: Rival, rec: ParcelRecord): Condition {
  // A BUILDING IT REPOSITIONED carries the condition the work left it in,
  // worn and kept up with the book since (step 6.19, r.cond); the notch below
  // is for the rest of the book.
  const own = r.cond?.[rec.bbl];
  if (own) return own.grade;
  const base = initialCondition(rec);
  const c = r.condIdx ?? 0.8;
  // RECENTRED ON WHAT THE INDEX ACTUALLY DOES. Measured over a hundred and
  // fifty firm-years: condIdx runs p25 0.73, p50 0.80, p75 0.89. Against the
  // old cuts a good operator's notch fired on 39% of the street's stock and a
  // bad one's on 0.2% — so "they let their buildings go" was a grade nobody
  // could reach, and the street was marked up on average. On the quartiles it
  // is a real spread: about a quarter of the city's firm-owned stock run down,
  // about a quarter kept properly, the rest exactly its age.
  const notch = c > 0.88 ? 1 : c > 0.70 ? 0 : -1;
  const i = Math.max(0, Math.min(2, GRADES.indexOf(base) + notch));
  return GRADES[i];
}

/**
 * THE CONDITION INDEX OF ONE OF ITS BUILDINGS, as its owner reads it (step
 * 6.19): a repositioned building's own (r.cond: what the work left, moved
 * since with the book's wear and upkeep), else the building's age read at the
 * grade the firm's care gives it (initialCondIdx, as dealView reads a
 * building whose grade is known) [D].
 */
export function deedCondIdx(s: GameState, r: Rival, rec: ParcelRecord): number {
  const own = r.cond?.[rec.bbl];
  if (own) return condNow(s, r, rec, own);
  return initialCondIdx(rec, s.month, assetGrade(r, rec));
}
function condNow(s: GameState, r: Rival, rec: ParcelRecord, own: { q: number; c0: number }): number {
  return Math.max(0.20, Math.min(condCeiling(rec, s.month), own.q + (r.condIdx ?? own.c0) - own.c0));
}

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
export function gradeOf(s: GameState, rec: ParcelRecord): Condition {
  const r = ownerOf(s, rec.bbl);
  return r && r.failedM === undefined ? assetGrade(r, rec) : initialCondition(rec);
}

/**
 * THE LEDGER BETWEEN YOU AND ONE FIRM, created on first contact.
 *
 * Every path that changes what a firm thinks of you goes through here, because
 * there are only three things that ever happen between two principals: you
 * traded, they beat you, or you insulted them.
 */
/**
 * WHAT THIS FIRM HOLDS AGAINST YOU (COMPETITORS_PLAN.md §5) — positive is a
 * grudge, negative is goodwill. Beats count double, insults once, closed deals
 * pay some of it back. It fades with time, slower for a firm with a long
 * memory (Grudge memory), and a firm with a short one barely keeps score.
 */
export function grudgeOf(s: GameState, r: Rival): number {
  const t = s.street?.[r.id];
  if (!t) return 0;
  const memory = sheetOf(r).grudge;
  const raw = (t.beats * 2 + t.insults) * (memory / 50) - t.deals * 1.5;
  const fade = Math.exp(-Math.max(0, s.month - t.lastM) / (12 + memory * 0.6));
  return raw * fade;
}

/** A grudge deep enough that the firm will not sell to you at all (the earned rule). */
export const NEVER_SELLS_TO_YOU = 6;

export function tie(s: GameState, firmId: string) {
  // Dealing with a firm is how you learn its price and its leverage.
  const who = (s.rivals ?? []).find((x) => x.id === firmId);
  if (who) observe(s, who, sheetOf(who), ["discipline", "leverage", "grudge"], 0.15);
  s.street = s.street ?? {};
  s.street[firmId] = s.street[firmId] ?? { deals: 0, beats: 0, insults: 0, lastM: s.month };
  s.street[firmId].lastM = s.month;
  return s.street[firmId];
}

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
export function markRival(s: GameState, parcels: ParcelTable, r: Rival): { aum: number; noiYr: number; ltv: number; landV: number; byBbl: Record<string, { v: number; noi: number }> } {
  let aum = 0, noi = 0, landV = 0;
  // Each building's own mark, for the loan on it (the maturity, the payment test).
  const byBbl: Record<string, { v: number; noi: number }> = {};
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const a = markAsset(s, r, rec);
    byBbl[bbl] = { v: a.v, noi: a.noi };
    aum += a.v;
    noi += a.noi;
    // HOW MUCH OF THE BOOK IS DIRT. Carried out separately because a lender
    // does not advance against a vacant lot on an income test — see lineRoom,
    // where mixing the two made a developer's land bank look like an
    // income-property book that had stopped covering its debt service.
    if (rec.class === "land" || !rec.bldgArea) landV += a.v;
  }
  return { aum, noiYr: noi, landV, ltv: aum > 0 ? r.debt / aum : r.debt > 0 ? 9 : 0, byBbl };
}

/**
 * ONE BUILDING OUT OF A FIRM'S BOOK, marked the way the book is marked.
 *
 * Lifted out of `markRival` unchanged, because the refinancing cliff below has
 * to size a loan against a SINGLE asset and a second expression for "what is
 * this building of theirs worth and what does it earn" would be the same
 * quantity with two answers — the exact fault this file already documents in
 * `debtReleasedOnSale`. The sum of these over `r.bbls` is `markRival`, by
 * construction rather than by agreement.
 */
/**
 * THE APPRAISAL A FIRM'S BOOK CARRIES IS THE TOWN'S APPRAISAL (2026-11-20).
 *
 * A building on the tape, a building the player owns and the number every
 * bidder is asked against are all `holdingValue` on the roll the deed conveys
 * (leasing.ts conveyedValue). A firm's own book was `assetValue` — the same
 * building through a second formula, which reads a let building 3-17% lower
 * and an empty one at a tenth to a half. Measured on the firms' own buildings
 * (seed 12007, month 24), book over appraisal, median: full flats 0.83, part-
 * let flats 0.70, empty shops 0.29, empty sheds 0.55, empty offices 0.55.
 * A firm buys at about the appraisal (the street's best bid is 0.87-0.95 of
 * it), so each purchase was written down the month it closed: a 28,900 sf
 * block of flats bought at $6.4M sat in the buyer's book at $3.2M against a
 * $4.5M loan. Leverage, the corporate line and the plan to pay debt down all
 * read that book, so by month 12 fifteen of forty-two firms had stopped
 * buying to delever from losses nobody else in town could see.
 *
 * One building, one appraisal: the conveyed value at the grade this firm
 * keeps it. Dirt has no roll and stays on `assetValue` (which is landValue).
 */
function bookAppraisal(s: GameState, rec: ParcelRecord, cond: Condition): number {
  if (rec.class === "land" || !rec.bldgArea) return assetValue(rec, s.econ, cond);
  return conveyedValue(s, rec, rec.bbl, false, cond);
}

export function markAsset(s: GameState, r: Rival, rec: ParcelRecord, fresh = false): { v: number; noi: number; occ?: number } {
  const cond = assetGrade(r, rec);
  // The book carries its last appraisal (appraiseBooks), not a monthly mark to
  // market; a deal orders a new one (`fresh`), as a lender does.
  const held = r.marks?.[rec.bbl];
  const v = !fresh && held && held.k === markKey(rec, cond) ? held.v : bookAppraisal(s, rec, cond);
  if (rec.class === "land" || !rec.bldgArea) return { v, noi: noiAfterTaxYr(rec, s.econ, cond, v) };
  // Start with THIS building's modeled occupancy, then carry only the firm's
  // portfolio-wide operating delta onto it. A weak location stays weak even
  // when the rest of the book is full; a good operator can still outperform
  // the market by a few points across the portfolio.
  // A BUILDING ON THE STREET HAS ITS OWN ROLL (streetRolls.ts): the value
  // and the income above already read the tenants actually in it, and the
  // firm's leasing shows up as who signs where. Nothing to carry on top.
  if (s.econ.streetRolls?.[rec.bbl]) return { v, noi: noiAfterTaxYr(rec, s.econ, cond, v), occ: occupancy(rec, s.econ) };
  const bookMkt = Math.max(0.35, r.mktOcc ?? 0.88);
  const localMkt = Math.max(0.20, occupancy(rec, s.econ));
  const actual = Math.max(0.15, Math.min(0.995, localMkt + (r.occ ?? bookMkt) - bookMkt));
  const ratio = Math.max(0.35, Math.min(1.2, actual / localMkt));
  return {
    v: v * (0.42 + 0.58 * ratio),
    noi: noiAfterTaxYr(rec, s.econ, cond, v) * ratio,
    occ: actual,
  };
}

// How hard each kind of firm works its buildings. An institution runs a
// leasing team and a capital plan; a levered opportunistic shop defers the
// roof because the roof is not in this year's model.
export const CARE: Record<RivalStyle, { lease: number; capex: number }> = {
  family:        { lease: 0.9,  capex: 1.15 },
  core:          { lease: 1.15, capex: 1.2 },
  opportunistic: { lease: 0.85, capex: 0.45 },
  developer:     { lease: 1.0,  capex: 0.8 },
  // A merchant builder's buildings are new, so there is nothing to spend on
  // yet. A private-equity fund spends HARD for three years and then stops,
  // because the capital plan is the business plan and it ends at the exit — it
  // is modelled here as high capex and hard leasing. A REIT keeps its assets
  // institutional because that is what the analysts look at. An owner-user
  // maintains its own house. A slumlord spends nothing at all, and its
  // buildings are where the city's obsolescence goes to live.
  merchant:      { lease: 1.0,  capex: 0.9 },
  pe:            { lease: 1.25, capex: 1.1 },
  reit:          { lease: 1.1,  capex: 1.15 },
  vulture:       { lease: 0.95, capex: 0.6 },
  owneruser:     { lease: 1.3,  capex: 1.05 },
  foreign:       { lease: 0.8,  capex: 0.95 },
  slumlord:      { lease: 0.7,  capex: 0.10 },
};

/**
 * MINIMUM SPREAD OVER THE STREET COUPON (index + RATE_SPREAD), in percentage
 * points. Closers used to fight over every ask by appetite alone — junk and
 * prime at the same weight. Core/family need a real spread; vultures and
 * distress buyers will cross below the coupon for a cheap ticket.
 *
 * THE SPREAD IS THE ONE THE FUND WAS RAISED ON: going-in yield plus the rent
 * growth the market underwrites (`underwrittenGrowthPct`), over the coupon —
 * the same number `firmEntryPitch` sells to the LPs. It used to be the
 * going-in yield alone, and on today's cap-rate level that is positive in
 * about 40% of months, so a family office needing +1.40 on it bought in
 * well under one month in ten. Measured, 6 seeds x 100 years, no player:
 * 94 of the 145 opening-roster firms that were wound up with an empty book
 * had not bought a single building all century (median 111 months since
 * their last purchase); they sold down on the hold clock and could not
 * reinvest, so the street's commonest death was a committee refusing every
 * building a pension fund would have bought. The hurdles themselves are the
 * styles' preferences and did not move; what they are measured against did.
 */
const YIELD_OVER_COUPON: Record<RivalStyle, number> = {
  family: 1.40, core: 1.10, reit: 0.95, foreign: 0.85, owneruser: 0.40,
  pe: 0.70, opportunistic: 0.45, developer: 0.50, merchant: 0.30,
  slumlord: 1.60, vulture: -0.80,
};

/**
 * THE STYLE ROWS, WHOLE. Every table above is keyed on the style; a firm's
 * parameters are one row of each. Built once — the bit-identical path hands
 * back exactly these objects.
 */
const BASE: Record<RivalStyle, Params> = Object.fromEntries(
  (Object.keys(STYLE) as RivalStyle[]).map((k) => [k, {
    ...STYLE[k],
    care: CARE[k],
    build: BUILD_APPETITE[k],
    // The legacy roster's job cap is its financial capacity (`canCarryAnother`);
    // the count only binds a firm with a sheet, through its Capacity trait.
    jobs: 99,
    hurdle: YIELD_OVER_COUPON[k] ?? 0.8,
  }]),
) as Record<RivalStyle, Params>;

/** The legacy row for a style — what a firm with no sheet acts on. */
export const styleParams = (style: RivalStyle): Params => BASE[style];

/**
 * WHAT THIS FIRM ACTS ON. A firm with a trait sheet (COMPETITORS_PLAN.md §2)
 * reads every parameter through it; a firm without one reads its style row,
 * unchanged. Every decision site in this file goes through here.
 */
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
export const ltvCeiling = (s: Pick<GameState, "seed" | "month">, r: Rival): number => mindOf(s, r).ltvMax;
export const ltvAim = (s: Pick<GameState, "seed" | "month">, r: Rival): number => mindOf(s, r).ltvTarget;
/**
 * THE LEVERAGE A FIRM PUTS ON A DEAL: its mandate's target (step 6.13). A
 * fund levers each acquisition to its target and runs the book under its cap
 * [S~: fund documents state a target and a maximum loan-to-value; managers
 * finance deals at the target]. It was min(target, style maxLtv less a
 * Discipline cushion), on a target seeded at 0.9 x the style's cap.
 */
export function dealLtvCap(s: Pick<GameState, "seed" | "month">, r: Rival): number {
  return Math.max(0, Math.min(ltvAim(s, r), ltvCeiling(s, r)));
}
/**
 * WHERE A NEW FIRM'S LEVERAGE STARTS (step 6.13, D11): its own place in its
 * kind of money's range, the founding draw its mind reads (firmMind.ts
 * foundMind: hashed, no stream). It was 0.9 x its style's cap, so a core
 * fund opened at 0.585 against an open-end core fund's 35% ceiling.
 */
export function foundingLtv(s: Pick<GameState, "seed">, r: Rival): number {
  const ltv = capitalRow(sourceOf(r)).ltv;
  return +(ltv[0] + (ltv[1] - ltv[0]) * founding(s, r.id, "ltv")).toFixed(3);
}
export function paramsOf(r: Rival): Params {
  return paramsFrom(r.sheet, r.rules, BASE[r.style]);
}

/**
 * WHERE A FIRM'S BOOK SITS, by district and block — read once a month per
 * firm, because every listing on the tape asks it of every firm.
 */
const bookIndex = new WeakMap<Rival, { m: number; n: number; byDistrict: Map<string, number>; blocks: Set<string> }>();
function bookOf(s: GameState, parcels: ParcelTable, r: Rival) {
  const hit = bookIndex.get(r);
  if (hit && hit.m === s.month && hit.n === r.bbls.length) return hit;
  const byDistrict = new Map<string, number>();
  const blocks = new Set<string>();
  for (const b of r.bbls) {
    const rec = parcels[b];
    if (!rec) continue;
    byDistrict.set(rec.district, (byDistrict.get(rec.district) ?? 0) + 1);
    if (rec.block) blocks.add(rec.block);
  }
  const out = { m: s.month, n: r.bbls.length, byDistrict, blocks };
  bookIndex.set(r, out);
  return out;
}

/**
 * HOW MUCH THIS FIRM WANTS THIS SITE (COMPETITORS_PLAN.md §2) — 1 for a firm
 * with no sheet, so the legacy roster behaves exactly as it did.
 */
export function fitOf(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, distress = false): number {
  if (!r.sheet) return 1;
  const book = bookOf(s, parcels, r);
  const land = rec.class === "land" || !rec.bldgArea;
  // FEUDING (a quirk): it bids where the firm it is fighting already owns.
  const foe = r.feud ? (s.rivals ?? []).find((x) => x.id === r.feud && x.failedM === undefined) : undefined;
  const feud = foe && bookOf(s, parcels, foe).byDistrict.has(rec.district) ? 1.25 : 1;
  // COPYCAT (a quirk): capital follows visible success. A copycat leans into
  // the districts where your book is — two or more of your buildings, in a
  // year your net worth rose — because that is where somebody is making money.
  const copy = r.quirks?.includes("copycat") && playerHotDistricts(s, parcels).has(rec.district) ? 1.3 : 1;
  // THE PLAN (strategy.ts): focus on its thesis's class and district, the
  // block an assembler is buying toward, or nothing while it pays down debt.
  const plan = thesisFit(r, { cls: land ? "land" : rec.class, district: rec.district, block: rec.block, distress });
  return plan * feud * copy * siteFit(r.sheet, r.rules, r.quirks, {
    cls: land ? "land" : rec.class,
    loc: Math.max(0, Math.min(1, demandLinear(rec.demandScore) / 100)),
    sf: land ? rec.lotArea : rec.bldgArea,
    grade: land ? undefined : GRADE_NUM[gradeOf(s, rec)],
    corner: !!rec.corner,
    districtShare: r.bbls.length ? (book.byDistrict.get(rec.district) ?? 0) / r.bbls.length : 0,
    ownBlock: !!rec.block && book.blocks.has(rec.block),
    distress,
    landmark: s.landmarks?.[rec.bbl] !== undefined,
    emptyBook: r.bbls.length === 0,
    home: !!r.home && rec.district === r.home,
  });
}

/**
 * THE SHEET A VIEWER READS. A firm with a stored sheet shows it; a legacy firm
 * shows the numbers its style row actually acts on (`sheetFromStyle`). Display
 * only — behaviour reads `paramsOf`, so showing a number cannot move anything.
 */
export function sheetOf(r: Rival): Sheet {
  return r.sheet ?? sheetFromStyle(BASE[r.style]);
}

/**
 * WHEN THE NEXT BALLOON ON THIS BUILDING LANDS — the same clock
 * `tickMaturities` runs: extended paper on its own date, everything else on
 * the term ladder from when the deed arrived. For foreshadowing only.
 */
export function nextBalloonM(s: GameState, r: Rival, bbl: string): number | undefined {
  const ext = extendedTo(r, bbl);
  if (ext !== undefined) return ext;
  return rowOn(s, r, bbl)?.maturityM;
}

/**
 * WHAT ITS FILE DOES TO ITS COUPON (quirks). A firm known for paying late is
 * priced as the risk it is — half a point wider. A firm that has banked with
 * one desk for decades gets the relationship price, fifteen basis points
 * inside: the Access a long file buys (ATTR_CONTRACT.md), not a gift.
 */
export function spreadAdj(r: Rival): number {
  return fileSpread(r);
}

/**
 * DRIFT (COMPETITORS_PLAN.md §4). A firm is changed by what happens to it. A
 * year that took a third of its equity makes it lever less, panic sooner and
 * pay less; a year that grew it by two-fifths makes it bolder. Bounded at a
 * dozen points a trait a year. When the numbers drift far enough that another
 * profile reads them better, the market notices.
 */
function driftYear(s: GameState, r: Rival) {
  const h = r.eqHist ?? [];
  if (!r.sheet || h.length < 2) return;
  const e0 = h[h.length - 2][1], e1 = h[h.length - 1][1];
  if (!(e0 > 0)) return;
  const ch = e1 / e0 - 1;
  const move = (d: Partial<Record<keyof Sheet, number>>) => {
    for (const [k, v] of Object.entries(d)) {
      const key = k as keyof Sheet;
      r.sheet![key] = Math.max(1, Math.min(100, r.sheet![key] + v!));
    }
  };
  const before = nearestProfile(r.sheet).label;
  // LESSONS FROM WHAT ACTUALLY HAPPENED. Drift used to read one number — the
  // year's equity change — and nudge the same traits whatever caused it. A
  // firm learns from the cause: a squeeze it walked into on borrowed money
  // makes it lever less and think harder; a year made on distress makes it
  // hunt distress; a building that paid off makes it build. Each lesson goes
  // on its record, so its character has a history you can read.
  const y = START_YEAR + Math.floor(s.month / 12) - 1;
  const lev = (r.aum ?? 0) > 0 ? r.debt / r.aum! : 0;
  const learn = (text: string) => { (r.lessons ??= []).push({ y, text }); if (r.lessons.length > 6) r.lessons.shift(); logFirm(s, r, "event", text); };
  const delivered = Object.values(r.deliveredM ?? {}).some((m) => m > s.month - 12);
  const burned = (r.yrStressMax ?? 0) >= 3 || ch < -0.25;
  const distressYear = (r.yrDistressBuys ?? 0) >= 2;
  r.yrStressMax = 0; r.yrDistressBuys = 0;
  if (burned && (r.sheet.leverage >= 55 || lev > 0.65)) {
    move({ leverage: -10, discipline: 8, panic: -4 });
    learn(`Burned by leverage in ${y} — has run lighter since`);
  } else if (ch > 0.25 && distressYear) {
    move({ distress: 8, cycle: -4 });
    learn(`Made its year on distress in ${y} — hunts it harder now`);
  } else if (ch > 0.2 && delivered) {
    move({ build: 6, capacity: 2 });
    learn(`A building it put up in ${y} paid off — it builds more`);
  } else if (ch < -0.33) {
    move({ leverage: -12, panic: -8, discipline: 8, cycle: -6 });
    learn(`Lost a third of its equity in ${y}`);
  } else if (ch > 0.4) {
    move({ leverage: 5, scale: 5, discipline: -5, capacity: 4 });
    learn(`Had the year of its life in ${y} — and is acting like it`);
  } else return;
  const after = nearestProfile(r.sheet).label;
  if (after !== before) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: ch < 0
        ? `${r.name} lost a third of its equity last year; now classed as a ${after.toLowerCase()}.`
        : `${r.name} had a record year; now classed as a ${after.toLowerCase()}.`,
    });
  }
}

/**
 * Districts where you hold two or more buildings and your net worth rose last
 * year. Read once a month: the key carries the month, as the month's other
 * views do, because a Year click ticks one state object month after month
 * (sim.ts advanceUntilAttention) and a key of the object alone kept the first
 * month's districts for the whole run.
 */
const hotCache = new WeakMap<GameState, { m: number; out: Set<string> }>();
/**
 * Drop the firms' per-state reads as the month ends (sim.ts tickMonth).
 * Both are built by the first bid of the month and the tick goes on changing
 * what they read: your holdings (a forced sale, a foreclosure) under
 * `hotCache`, and a firm's deeds under `bookIndex`, whose count guard misses
 * a month that bought one and sold one.
 * Left on the returned state they answer the bid reads after the month (fitOf
 * inside bidRound: an offer for your deed, an owner's call) in the instance
 * that ran the month only; a fresh instance reads the month as it ended.
 * The firms' positions (positionOf) start afresh here too: this is the month's
 * close, the one point after which they may be remembered.
 */
export function forgetRivalViews(s: GameState): void {
  hotCache.delete(s);
  LINE_ROOM.delete(s);
  POSITION.set(s, { m: s.month, by: new Map() });
  for (const r of s.rivals ?? []) bookIndex.delete(r);
}
function playerHotDistricts(s: GameState, parcels: ParcelTable): Set<string> {
  const hit = hotCache.get(s);
  if (hit && hit.m === s.month) return hit.out;
  const out = new Set<string>();
  const marks = (s.yearMarks ?? []).filter((m) => m.y >= -1);
  const rising = marks.length >= 2 && marks[marks.length - 1].nw > marks[marks.length - 2].nw;
  if (rising) {
    const n = new Map<string, number>();
    for (const b of Object.keys(s.holdings)) {
      const d = parcels[b]?.district;
      if (d) n.set(d, (n.get(d) ?? 0) + 1);
    }
    for (const [d, k] of n) if (k >= 2) out.add(d);
  }
  hotCache.set(s, { m: s.month, out });
  return out;
}

/**
 * BUILD-TO-SUIT TAKES A TENANT FROM SOMEBODY (COMPETITORS_PLAN.md §3.1 #8).
 * A build-to-suit shop breaks ground with the lease already signed, and the
 * tenant who signed it is usually leaving a building in town — sometimes
 * yours. When one of these firms starts a job, the largest tenant of yours in
 * that use whose lease runs out around delivery (from six months before to a
 * year and a half after) has committed to the new building: it will not
 * renew, and the notice will say where it is going — if its own renewal read
 * (leasing.ts renewalIntent: your operations, the plant, its trade, its fit,
 * the street's offers) says it is likelier to go than to stay. That was a
 * hashed coin, half the time, whoever the tenant and whatever its building.
 * A tenant already leaving or already committed is skipped.
 */
export function poachForBuildToSuit(
  s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, use: string, sf: number, deliverM: number,
) {
  const bts = r.profile === "bts" || (!!r.sheet && r.sheet.reach >= 80 && r.sheet.build >= 70);
  if (!bts) return;
  let pick: { t: NonNullable<GameState["holdings"][string]["tenants"]>[number]; addr: string } | null = null;
  for (const h of Object.values(s.holdings)) {
    const hr = parcels[h.bbl];
    if (!hr) continue;
    for (const t of h.tenants ?? []) {
      if ((t.use ?? hr.class) !== use || t.nonRenewM !== undefined || t.leavingFor) continue;
      if (t.endM < deliverM - 6 || t.endM > deliverM + 18 || t.sf < 4000 || t.sf > sf * 1.1) continue;
      if (pick && t.sf <= pick.t.sf) continue;
      // It signs only if it would rather leave you than renew.
      if (renewalIntent(s, hr, h, t, parcels).p >= 0.5) continue;
      pick = { t, addr: hr.address ?? h.bbl };
    }
  }
  if (!pick) return;
  pick.t.leavingFor = `they have signed for ${r.name}'s new building at ${rec.address ?? rec.bbl}`;
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${pick.t.name} has signed with ${r.name} for a build-to-suit at ${rec.address ?? rec.bbl}. `
      + `Their lease at ${pick.addr} expires ${monthLabel(pick.t.endM)}; they will not renew.`,
  });
}

/**
 * THE FAMILY KEEPS THE BUILDINGS (COMPETITORS_PLAN.md §5a, the bridge). An
 * old, patient, lightly-levered firm that has stopped buying is a family
 * office in all but name. Some of them stop pretending: the firm is wound up,
 * the paper is paid off out of its own cash, and the deeds stay with the
 * family — a holder now, with a name everybody knows, that sells on life
 * events and never bids again. This keeps the register alive across a
 * century; without it the private stock only ever shrinks into the firms.
 *
 * Gates, all of them facts about the firm: twenty years old, a sheet that
 * holds (90+) at low capacity (35 or under), nothing bought in ten years,
 * no live job, no arrears, and cash enough to clear every dollar it owes.
 * Once a year. It was a hashed one-in-seven on top of those (2026-11-10): a
 * firm in that position has nothing left to do as a firm — no buying, no
 * building, no debt it cannot clear — so it winds up the first year it is
 * there, on its own books rather than a die.
 */
export function tickRivalRetirements(s: GameState, _parcels: ParcelTable) {
  if (s.month % 12 !== 9) return;
  for (const r of livingRivals(s)) {
    const sh = r.sheet;
    if (!sh || r.stressMs || !r.bbls.length) continue;
    if (sh.hold < 90 || sh.capacity > 35 || s.month - (r.bornM ?? 0) < 240) continue;
    const lastBuy = Math.max(-1, ...Object.values(r.heldSince ?? {}));
    if (s.month - lastBuy < 120) continue;
    if ((s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned)) continue;
    if (r.debt > r.cash) continue;
    if (s.listings.some((l) => l.sellerId === r.id)) continue;
    const id = `x${r.id}`;
    const base = r.name.replace(/\s+(Co\.|Partners|Holdings|Capital|Group|Realty|Trust|Investments|Estate Co\.|Property Co\.|Development Co\.)$/i, "");
    const holder = {
      id, name: `${base} Family Holdings`, kind: "local" as const,
      tier: r.bbls.length >= 4 ? "major" as const : "middle" as const,
      since: START_YEAR + Math.floor(Math.max(0, r.bornM ?? 0) / 12),
      note: `Operated as ${r.name} until ${START_YEAR + Math.floor(s.month / 12)}; wound up and kept the buildings. Family office; does not bid.`,
    };
    (s.retiredHolders ??= []).push(holder);
    for (const b of r.bbls) {
      (s.deedHolder ??= {})[b] = { id, m: s.month };
      forgetDeed(r, b);
    }
    const n = r.bbls.length;
    mleg(s, rk(r), "cash", -r.debt, "repay", "bank:*");
    r.cash -= r.debt;
    r.distributed = (r.distributed ?? 0) + Math.max(0, r.cash);
    for (const x of rowsOf(s, r)) delete s.cityLoans![x.bbl];
    loanBookTouched();
    mleg(s, rk(r), "line", -(r.lineBal ?? 0), "repay", `bank:${r.lineBank ?? "?"}`);
    r.lineBal = 0;
    mleg(s, rk(r), "cash", -r.cash, "windUp", "x:lp");
    mleg(s, rk(r), "uncalled", -(r.uncalled ?? 0), "release", "x:lp");
    r.debt = 0; r.cash = 0; r.bbls = []; r.uncalled = 0; r.aum = 0;
    r.heldSince = {};
    r.failedM = s.month;
    r.endReason = "retired";
    r.retiredM = s.month;
    r.epilogueM = -1;
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${r.name} has wound itself up. Debt repaid; the family keeps all ${n} building${n === 1 ? "" : "s"} as ${holder.name}, `
        + `a long-term holder that no longer bids.`,
    });
  }
}

/** Deeds this firm took in the last twelve months — the capacity test. */
export function boughtLastYear(r: Rival, month: number): number {
  let n = 0;
  for (const m of Object.values(r.heldSince ?? {})) if (month - m < 12) n++;
  return n;
}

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
export function dealRoom(s: GameState, r: Rival, exceptBbl?: string, inHand?: Map<string, number>): number {
  if (!r.sheet) return builderRoom(s, r, exceptBbl, inHand);
  return Math.max(0, roomAt(s, r, exceptBbl === undefined ? s.month : closesAt(s, exceptBbl), exceptBbl, inHand));
}
/**
 * A FIRM WITH NO ACQUISITION SHEET — the town's builders — IS HELD TO ITS
 * DEVELOPMENT TEAM (step 7 PR 7.09): a deed it buys is a site its people
 * work from the contract to the delivery, so its room is the places free in
 * that team (devTeam.ts devRoom, read in the month the deal would close)
 * less the deals it has in hand. It was Infinity: a builder's tape buys were
 * held only by its cash. A sheetless firm whose mind does not build is held
 * to nothing, as before.
 */
function builderRoom(s: GameState, r: Rival, exceptBbl?: string, inHand?: Map<string, number>): number {
  if (!teamFor(s, r)) return Infinity;
  const at = exceptBbl === undefined ? s.month : closesAt(s, exceptBbl);
  const held = inHand ? inHand.get(r.id) ?? 0 : dealsInHand(s, r, exceptBbl).length;
  return Math.max(0, devRoom(s, r, at, exceptBbl) - held);
}
/** dealRoom's count in month `at`, unclamped. */
function roomAt(s: GameState, r: Rival, at: number, exceptBbl?: string, inHand?: Map<string, number>): number {
  const t = teamLoad(s, r, exceptBbl, at, inHand);
  return Math.min(t.n - t.yr, t.slots - t.recent);
}

/**
 * WHAT THE ACQUISITION TEAM HAS ON in month `at` (dealRoom, packageRoom):
 * its year's count `n` (the whole closings its team can do in a year,
 * Rival.team N, step 6.08), the deals it works at once (`slots`, a quarter of a
 * year's), the deeds it took in the twelve months to `at` (`yr`) and the
 * deeds still in its hands then (`recent`): a single deal for DEAL_WORK_M
 * from its deed, a package's deeds until its work is done (notePackage).
 *
 * ...AND EVERY DEAL IT HAS IN HAND (2026-11-30, dealsInHand). A signed deal
 * is the team's from the signature: the diligence and the closing are the
 * work. Counted only once the deed was stamped, a contract left its slot
 * free until the round, so a firm that signed at its number on a listing
 * (actions.ts buyListing, li.final) or under contract on your building
 * (acceptBid, sale.offer.contract) could fill the slot on the tape in
 * between and close one deal over its quarter — and the closing paths
 * (rivalBuys' named buyer, rivalCanClose) did not ask. A live bid or
 * standing offer holds its place as it holds its cheque (contractedEquity).
 * Each is in hand in every month until it closes, so it counts in `yr` and
 * `recent` whatever `at` is; `exceptBbl` is the deed being asked about.
 */
function teamLoad(s: GameState, r: Rival, exceptBbl?: string, at = s.month, inHandBy?: Map<string, number>): { n: number; slots: number; yr: number; recent: number } {
  // A deal is closed or not: N is the team's rate (6.5 a professional), its
  // year's count the whole closings inside it [M].
  const staff = staffOf(s, r), n = Math.floor(staff.N);
  let yr = 0, recent = 0;
  for (const d of dealLog(r)) {
    if (at - d.m < 12) yr++;
    if (at < d.to) recent++;
  }
  const inHand = inHandBy ? inHandBy.get(r.id) ?? 0 : dealsInHand(s, r, exceptBbl).length;
  // the harness's check: the room's count is this firm's own (types.ts memoCheck)
  if (inHandBy && memoCheck.on && inHand !== dealsInHand(s, r, exceptBbl).length) {
    throw new Error(`MEMO_CHECK inHandCounts ${r.id} month ${s.month}: room counted ${inHand}, the firm's own ${dealsInHand(s, r, exceptBbl).length}`);
  }
  return { n, slots: staff.slots, yr: yr + inHand, recent: recent + inHand };
}
/**
 * The places that free up in the firm's team between now and the month a
 * deal on `bbl` would close (closesAt): deals it has held that roll out of
 * its year or its quarter by then. The month's tape assignment (propmarket.ts
 * pursuits) counts its room at the month's start; a deed that closes later
 * has that room and these places too.
 */
export function roomFreedByClose(s: GameState, r: Rival, bbl: string): number {
  if (!r.sheet) {
    if (!teamFor(s, r)) return 0;
    const at = closesAt(s, bbl);
    return at > s.month ? Math.max(0, devRoom(s, r, at, bbl) - devRoom(s, r, s.month, bbl)) : 0;
  }
  const at = closesAt(s, bbl);
  return at > s.month ? Math.max(0, roomAt(s, r, at, bbl) - roomAt(s, r, s.month, bbl)) : 0;
}
/**
 * THE DEALS A FIRM HAS IN HAND, other than the one on `exceptBbl`: its
 * standing offer, live bid or signed contract on each of your buildings (at
 * the highest of its numbers there), and each number of its that beat your
 * best and final on a listing, which closes at the month's round. Each holds
 * the cheque its closing will write (contractedEquity) and a place in the
 * firm's team (teamLoad) until it closes or lapses.
 */
function dealsInHand(s: GameState, r: Rival, exceptBbl?: string): { bbl: string; price: number }[] {
  const out: { bbl: string; price: number }[] = [];
  for (const h of Object.values(s.holdings ?? {})) {
    if (h.bbl === exceptBbl) continue;
    const price = handPrice(h, r.id);
    if (price > 0) out.push({ bbl: h.bbl, price });
  }
  for (const li of s.listings ?? []) {
    const f = li.final;
    if (!f || f.firmId !== r.id || !finalInHand(s, li, exceptBbl)) continue;
    out.push({ bbl: li.bbl, price: f.px! });
  }
  return out;
}
/** A firm's highest live number on one of your buildings: its standing offer, live bid or signed contract (0 for none). */
function handPrice(h: Holding, id: string): number {
  const o = h.sale?.offer;
  let price = o && o.firmId === id ? o.price : 0;
  for (const b of h.sale?.bids ?? []) if (!b.dropped && b.firmId === id) price = Math.max(price, b.price);
  return price;
}
/** A number that beat your best and final on a listing, still to close at the month's round (other than on `exceptBbl`). */
function finalInHand(s: GameState, li: Listing, exceptBbl?: string): boolean {
  const f = li.final;
  return !!f && f.px !== undefined && f.lost !== undefined && li.bbl !== exceptBbl && !(f.m < s.month - 1);
}
/**
 * EVERY FIRM'S DEALS IN HAND AT ONCE (competitor rebuild step 6.01, perf):
 * dealsInHand's count for each firm, other than on `exceptBbl`, off one walk
 * of your desks and the tape. A round asks every firm in town for its team's
 * room (propmarket.ts bidRound, landBidRound), and each ask walked both
 * again. Each count is the one dealsInHand gives (the same two tests), while
 * nothing between the walk and the asks writes a bid, an offer or a final.
 */
export function inHandCounts(s: GameState, exceptBbl?: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string) => out.set(id, (out.get(id) ?? 0) + 1);
  for (const h of Object.values(s.holdings ?? {})) {
    if (h.bbl === exceptBbl) continue;
    const ids = new Set<string>();
    if (h.sale?.offer?.firmId !== undefined) ids.add(h.sale.offer.firmId);
    for (const b of h.sale?.bids ?? []) if (!b.dropped && b.firmId !== undefined) ids.add(b.firmId);
    for (const id of ids) if (handPrice(h, id) > 0) add(id);
  }
  for (const li of s.listings ?? []) {
    const id = li.final?.firmId;
    if (id !== undefined && finalInHand(s, li, exceptBbl)) add(id);
  }
  return out;
}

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
export function packageRoom(s: GameState, r: Rival, k: number): boolean {
  if (!r.sheet) return builderRoom(s, r) >= k;
  const t = teamLoad(s, r);
  return t.n - t.yr >= k && t.slots - t.recent >= 1;
}

/** A package's deeds stay in the team's hands until it has worked them all, `slots` at a time over DEAL_WORK_M each (packageRoom). Mutates the firm. */
export function notePackage(s: GameState, r: Rival, bbls: string[], month: number): void {
  if (!r.sheet || !bbls.length) return;
  const to = month + DEAL_WORK_M * Math.ceil(bbls.length / staffOf(s, r).slots);
  for (const d of (r.deals ??= dealLog(r))) if (d.m === month && bbls.includes(d.bbl)) d.to = to;
}

/** Closings a year one acquisitions professional carries [S~: practitioners quote 5-8 closings a year per acquisitions professional; D: the middle of that range]. */
export const CLOSES_PER_PRO = 6.5;
/**
 * Opportunities looked at for each one closed [S: Gompers, Kaplan &
 * Mukharlyamov, "What do private equity firms say they do?", JFE 2016;
 * NBER w21133, Table 19, Deal Funnel: of every 100 opportunities considered
 * the average firm closes 6.1 (median 4.0)]. Private equity, not real
 * estate. Cross-check: practitioners quote 150-200 deals underwritten a year
 * per acquisitions professional [S~]; here it is 6.5 x 16.4 = 107.
 */
export const LOOKS_PER_CLOSE = 100 / 6.1;
/** Properties one asset manager runs [S~: NAREIM / Ferguson Partners 2026 GMS, median 16 properties per asset manager, up from 13 in 2024, read through a secondary summary; INREV 2021 gives 9-14]. Report only: it binds nothing. */
export const ASSETS_PER_AM = 16;
/** Years a direct owner with no planned exit holds a deed [S: RCA via Ghent, JFE 2021: a 12-year median hold for direct investors against 6 for funds; firmMind.ts CAPITAL cites the same]. Evergreen rows have no hold of their own (hold: null). */
export const DIRECT_HOLD_Y = 12;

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
  /** Asset managers (P_am). Report only. */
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
 * else its smallest ticket, each net of its target leverage. Sales: its book
 * over its hold, or over the years its fund has left.
 *
 * The engine staffs a sheeted firm with it (sizeTeam, step 6.08): its N
 * and slots are the team's room (teamLoad). Builders keep their own rules
 * until step 7.
 */
export function teamOf(s: GameState, r: Rival): Team {
  const m = mindOf(s, r);
  const holdY = m.holdYears ?? DIRECT_HOLD_Y;
  const aum = r.aum ?? 0, n = r.bbls.length, h = m.horizon, investEndM = rivalPeriodEndM(s, r);
  const equityYr = h.kind !== "closed_end" ? Math.max(0, aum - r.debt) / holdY + dealCallable(s, r)
    : investEndM !== undefined && r.fundSize ? Math.max(0, r.fundSize - (r.fundDeployed ?? 0)) / Math.max(1, (investEndM - s.month) / 12)
    : 0;
  const keep = 1 - m.ltvTarget, since = s.month - 24;
  const median = (a: number[]) => { a.sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : 0; };
  const recent = (s.comps ?? []).filter((c) => c.m >= since && c.price > 0);
  let dealEquity = median(recent.filter((c) => c.buyer === r.name).map((c) => c.price)) * keep;
  if (!(dealEquity > 0) && n > 0) dealEquity = (aum / n) * keep;
  if (!(dealEquity > 0)) {
    const inBox = recent.filter((c) => c.cls === "land" ? m.box.land !== "never" : !m.box.classes || m.box.classes.includes(c.cls as BuiltClass));
    dealEquity = median((inBox.length ? inBox : recent).map((c) => c.price)) * keep;
  }
  if (!(dealEquity > 0)) dealEquity = minTicket(r) * keep;
  // A closed-end firm sells each deed by its own fund's end (deedEndM): a
  // successor fund's clock does not move the old fund's buildings.
  let sellsYr = n / holdY;
  if (h.kind === "closed_end") { sellsYr = 0; for (const b of r.bbls) sellsYr += 1 / Math.max(1, ((deedEndM(s, r, b) ?? h.endM) - s.month) / 12); }
  const planned = (dealEquity > 0 ? equityYr / dealEquity : 0) + sellsYr;
  const acq = Math.max(1, Math.ceil(planned / CLOSES_PER_PRO));
  const N = acq * CLOSES_PER_PRO;
  return {
    holdY, equityYr, dealEquity, sellsYr, planned, acq, N,
    slots: Math.ceil(N * DEAL_WORK_M / 12),
    L: Math.ceil(N * LOOKS_PER_CLOSE / 12),
    am: Math.ceil(n / ASSETS_PER_AM),
  };
}

/** The team a firm has (Rival.team). */
export type Staff = NonNullable<Rival["team"]>;
const staffFrom = (s: GameState, t: Team): Staff => ({ acq: t.acq, N: t.N, slots: t.slots, L: t.L, sizedM: s.month });
/**
 * STAFF THE FIRM TO ITS PLAN (step 6.08): its team becomes what teamOf says
 * the plan needs now. At founding, each January and at a fund close
 * (ensureTeams, closeSponsorFund); between those the team it has is the one
 * it hired, so a firm that grows mid-year stretches its people until
 * January: the hiring lag, with no constant for it [D: firms set headcount
 * in the annual budget, S~]. Mutates the firm.
 */
export function sizeTeam(s: GameState, r: Rival): Staff {
  return (r.team = staffFrom(s, teamOf(s, r)));
}
/**
 * THE TEAM A FIRM HAS: as staffed (Rival.team), else, for a firm not yet
 * staffed (founded since its month's tick, or from a save before 6.08), the
 * one its plan calls for now. Pure: a read never staffs it, so what a card
 * shows cannot change what the month does.
 */
export function staffOf(s: GameState, r: Rival): Staff {
  return r.team ?? staffFrom(s, teamOf(s, r));
}
/**
 * EVERY SHEETED FIRM STAFFED: one with no team yet (founded this month, or a
 * save from before 6.08), and every one in January (month 0 is January).
 * On the book's latest mark (r.aum: the month's tick, or firstListings'
 * opening marks), so the team is sized on what the book is worth. Builders without a sheet keep
 * their own rules until step 7. Mutates the firms.
 */
export function ensureTeams(s: GameState): void {
  const jan = s.month % 12 === 0;
  for (const r of livingRivals(s)) {
    if (!r.sheet) continue;
    if (!r.team || (jan && r.team.sizedM !== s.month)) sizeTeam(s, r);
  }
}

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
export function noteDeal(r: Rival, bbl: string, month: number): void {
  // ...once. Every path stamps heldSince before it calls here, so a firm's
  // first deal, read off heldSince (dealLog, no log yet), was already in the
  // log it started from and went in twice: a two-a-year firm's first deed
  // took its whole year.
  const log = dealLog(r).filter((d) => (month - d.m < 12 || month < d.to) && !(d.bbl === bbl && d.m === month));
  log.push({ m: month, to: month + DEAL_WORK_M, bbl });
  r.deals = log;
}
/** The firm's deal log; a firm from a save before it existed starts from the deeds it holds (heldSince), each a single deal. */
function dealLog(r: Rival): NonNullable<Rival["deals"]> {
  if (r.deals) return r.deals;
  return Object.entries(r.heldSince ?? {}).map(([bbl, m]) => ({ m, to: m + DEAL_WORK_M, bbl }));
}
/** Months an acquisition takes from an accepted letter of intent to the deed: a 30-60 day due-diligence period and a ~30 day closing [S~: standard commercial PSA terms]. */
export const DEAL_WORK_M = 3;
/** Months from your taking a bid on a marketed sale to the closing (actions.ts acceptBid): the contract's due diligence and closing, inside DEAL_WORK_M [S~: standard commercial PSA terms]. */
export const CONTRACT_CLOSE_M = 2;
/**
 * THE MONTH A DEAL ON THIS DEED WOULD CLOSE: a signed contract on the date it
 * names; a bid on a marketed campaign of yours (a call for offers, or its bid
 * list) CONTRACT_CLOSE_M after you take it; anything else — the tape's round,
 * an offer you accept, an approach — this month.
 */
export function closesAt(s: GameState, bbl: string): number {
  const sale = s.holdings?.[bbl]?.sale;
  if (!sale) return s.month;
  if (sale.offer) return sale.offer.contract ? sale.offer.expiresM : s.month;
  return sale.bids !== undefined || sale.callM !== undefined ? s.month + CONTRACT_CLOSE_M : s.month;
}

/**
 * A FIRM DRAWN FROM A PROFILE. Hash-only (no RNG stream), so adding a
 * profile cannot re-roll anything else. The firm keeps the legacy style its
 * profile runs on — syndication, merchant exits, the league table's style word.
 */
export function seatProfile(s: GameState, r: Rival, profile: Profile, parent?: Sheet) {
  const { sheet, rules, quirks } = drawSheet(profile, `${s.seed}:${r.id}:${r.name}`, parent);
  r.profile = profile.id;
  r.style = profile.style;
  r.sheet = sheet;
  r.rules = rules;
  r.quirks = quirks;
}

/**
 * THE OPENING CAST. Each roster firm draws a profile that runs on its legacy
 * style, so "Alden Development Co." is still a builder — but which builder
 * (trophy, industrial edge, rental, placemaker...) is the town's. Then the
 * city check (§3.2): enough builders, holders, distress buyers and a land
 * banker for the market to clear. That is about the city's mix, not about
 * rigging any one firm.
 */
function castRoster(s: GameState, roster: { name: string; style: RivalStyle; profile?: ProfileId }[]): Profile[] {
  // THE FIELD THE SETUP CHOSE IS RESPECTED: a town "before the opportunity
  // funds" has no PE, opportunistic or vulture money at the start, so the
  // city check may only add profiles whose style the field still allows.
  const allowed = new Set(fieldRoster(s.setup?.field, FIRMS).map((f) => f.style));
  const used = new Map<ProfileId, number>();
  const pick = roster.map((f, i) => {
    // a house that names its profile is that profile (FIRMS, the last ten)
    if (f.profile) { used.set(f.profile, (used.get(f.profile) ?? 0) + 1); return PROFILE_OF[f.profile]; }
    const pool = profilesForStyle(f.style);
    // least-used first, then by hash, so most profiles appear once
    const ranked = pool
      .map((p) => ({ p, k: (used.get(p.id) ?? 0) + hash01(`${s.seed}:cast:${i}:${p.id}`) * 0.9 }))
      .sort((a, b) => a.k - b.k);
    const p = ranked[0]?.p ?? PROFILE_OF.core;
    used.set(p.id, (used.get(p.id) ?? 0) + 1);
    return p;
  });
  const need: { test: (p: Profile) => boolean; n: number; give: ProfileId[] }[] = [
    { test: (p) => (p.centre.build ?? 50) >= 70, n: 4, give: ["trophy", "industrialEdge", "rentalBuilder", "merchant"] },
    { test: (p) => (p.centre.hold ?? 50) >= 80, n: 4, give: ["core", "dynasty", "netLease", "contrarian"] },
    { test: (p) => (p.centre.distress ?? 50) >= 80, n: 2, give: ["vulture", "loanToOwn"] },
    { test: (p) => p.id === "landBanker", n: 1, give: ["landBanker"] },
  ];
  for (const rule0 of need) {
    const rule = { ...rule0, give: rule0.give.filter((id) => allowed.has(PROFILE_OF[id].style)) };
    if (!rule.give.length) continue;
    let have = pick.filter(rule.test).length;
    for (let g = 0; have < rule.n && g < rule.give.length * 3; g++) {
      // replace the most-duplicated profile that is not itself protected
      const counts = new Map<ProfileId, number>();
      for (const p of pick) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
      let at = -1, worst = 0;
      pick.forEach((p, i) => {
        if (need.some((r2) => r2.test(p)) || roster[i].profile) return;
        const c = counts.get(p.id) ?? 0;
        if (c > worst) { worst = c; at = i; }
      });
      if (at < 0) break;
      pick[at] = PROFILE_OF[rule.give[g % rule.give.length]];
      have++;
    }
  }
  return pick;
}

/**
 * A YEAR IN THE LIFE OF A PORTFOLIO.
 *
 * Occupancy walks toward what the market is doing, but never arrives cleanly:
 * a firm can lose an anchor in a good year or fill a building in a bad one.
 * Condition decays every month and only stops decaying if somebody writes a
 * cheque — which is a real decision with a real cost, and the firms that skip
 * it are marked down for it exactly the way the player is.
 */
function tickAssetManagement(s: GameState, parcels: ParcelTable, r: Rival) {
  if (!r.bbls.length) { r.occ = undefined; return; }
  const care = paramsOf(r).care;
  // WHAT THEIR BUILDINGS ACTUALLY HOLD (streetRolls.ts), against where the
  // market alone would put the same buildings. The book's occupancy was a
  // number walked toward the market with a random anchor loss at a fixed
  // hazard; it is now the tenants in their buildings, and an anchor walks
  // when an anchor tenant's own books fail or its lease runs out.
  const noRoll = { ...s.econ, streetRolls: undefined, flatRolls: undefined } as typeof s.econ;
  let mkt = 0, act = 0, n = 0, bookSf = 0;
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    mkt += occupancy(rec, noRoll); act += occupancy(rec, s.econ); n++;
    bookSf += rec.bldgArea;
  }
  if (!n) { r.occ = undefined; return; }
  r.mktOcc = mkt / n;
  r.occ = act / n;
  // A BOOK BIGGER THAN THE FIRM CAN RUN. Capacity is people as well as
  // deals: past `manageable` buildings (6 + 0.4 x Capacity — 26 at 50, 42 at
  // 90) its leasing desk falls behind, and the street's tenants feel it as a
  // weaker draw to its buildings (streetRolls.ts reads `leaseW`).
  const manageable = r.sheet ? 6 + 0.4 * r.sheet.capacity : Infinity;
  const stretched = Math.min(0.08, 0.005 * Math.max(0, r.bbls.length - manageable));
  const lagNow = (r.mktOcc ?? 0) - (r.occ ?? 0);
  const pushing = lagNow > 0.03 && !r.stressMs && (r.aum ?? 0) > 0 && r.cash > 0;
  r.leaseW = (0.85 + 0.3 * (care.lease ?? 0.5)) * (1 - 6 * stretched) * (pushing ? 1 + 0.35 * care.lease * Math.min(1.5, lagNow / 0.06) : 1);
  // AN ANCHOR WALKS — a real one now: the biggest of their tenants who went
  // dark or moved out this month (streetRolls.ts streetFailed), if it held a
  // real share of the building.
  {
    const own = new Set(r.bbls);
    let big: { bbl: string; name: string; sf: number; why?: string; whyId?: number } | null = null;
    for (let i = (s.econ.streetFailed?.length ?? 0) - 1; i >= 0; i--) {
      const f = s.econ.streetFailed![i];
      if (f.m < s.month) break;
      if (!own.has(f.bbl)) continue;
      const rec = resolveRec(parcels, s, f.bbl);
      if (!rec || f.sf < Math.max(8000, 0.2 * (rec.bldgArea || 0))) continue;
      if (!big || f.sf > big.sf) big = f;
    }
    if (big) {
      noteTenantMove(s, { kind: "walk", who: r.name, sf: Math.round(big.sf), pts: +(100 * big.sf / Math.max(1, bookSf)).toFixed(1) });
      if (newsChance(s, "tenant:" + r.id, 0.35)) {
        const rec = resolveRec(parcels, s, big.bbl);
        s.news.unshift({
          q: s.month, kind: "event", ...(big.whyId ? { why: big.whyId } : {}),
          text: `${big.name} ${big.why === "left" ? "is moving out of" : "has gone dark at"} ${rec?.address ?? "one of their buildings"}, handing ${r.name} back ${Math.round(big.sf / 1000)}k sf. Portfolio occupancy ${(Math.max(0, r.occ) * 100).toFixed(0)}%.`,
        });
      }
    }
  }

  const aum = r.aum ?? 0;
  // LEASING BEFORE BRICKS when the book is behind the market. Capex alone
  // could not fill empty floors — Wrenfield's century tutorial was a giant
  // that sat dark. A firm that is short of tenants spends on leasing first.
  // The spend behind the leasing push above (`leaseW`): brokers' fees, a
  // marketing budget, the free months that win the tenant.
  const lag = (r.mktOcc ?? 0) - (r.occ ?? 0);
  if (lag > 0.03 && !r.stressMs && aum > 0) {
    const leaseSpend = Math.round((0.0018 * aum * care.lease * Math.min(1.2, lag / 0.08)) / 12);
    if (leaseSpend > 0 && r.cash > leaseSpend * 4) { r.cash -= leaseSpend; mleg(s, rk(r), "cash", -leaseSpend, "leasing", "x:brokers"); }
  }
  // THE BRICKS: THE CAPITAL PLAN IT BID WITH (competitor rebuild step 6.18).
  // Every building wears at the player's rate (value.ts condWear: its class,
  // its age, how well it was built) and the plan that holds the line costs
  // CAP_PLAN_RATE of its value a year scaled by that wear (capPlanBillMo,
  // which is the `cx` upkeepOf deducts when a firm prices a building to buy:
  // one rulebook, so it spends what it underwrote). The firm's book carries
  // one condition, so the wear and the ceiling are its buildings', weighted by
  // value. Funded, the plan lifts the book by the Fund plan's multiple of the
  // wear (OPS_PLAN), as it does a player's building; it is the first line cut
  // when neither the account nor the line can pay this month's bill (the
  // player's rule, leasing.ts), and only then. It was a firm-wide 0.0024 a
  // month, 0.003 of AUM a year times a style's CARE.capex, a 0.0026 lift and
  // a six-months-of-bill cash test [none sourced].
  if (r.condIdx === undefined) r.condIdx = 0.72;
  const fund = planSpec(1);
  let wV = 0, wear = 0, ceil = 0, bill = 0;
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const v = Math.max(0, markAsset(s, r, rec).v);
    const w = condWear(rec, s.month);
    bill += capPlanBillMo(v, w, fund.mult);
    wV += v; wear += v * w; ceil += v * condCeiling(rec, s.month);
  }
  if (wV > 0) {
    wear /= wV; ceil /= wV;
    r.condIdx -= wear;
    const draw = bill > 0 ? lineDrawFor(s, parcels, r, bill) : 0;
    if (bill > 0 && r.cash + draw >= bill) {
      drawLine(s, r, draw);
      r.cash -= bill;
      mleg(s, rk(r), "cash", -bill, "capex", "x:contractors");
      r.capexYr = (r.capexYr ?? 0) + bill;
      r.condIdx += wear * fund.lift;
    }
    r.condIdx = Math.max(0.20, Math.min(ceil, r.condIdx));
  }
  if (s.month % 12 === 0) r.capexYr = 0;
  // REPOSITIONING DONE (step 6.19): the work it commissioned delivers its
  // condition the month it completes (as a player's programme does, dev.ts
  // tickPrograms), and from then the building wears and is kept up with the
  // book; each repositioned building's grade is read afresh.
  if (r.works) {
    for (const bbl of Object.keys(r.works)) {
      const w = r.works[bbl];
      if (s.month < w.doneM) continue;
      delete r.works[bbl];
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || !r.bbls.includes(bbl)) continue;
      const q = Math.min(condCeiling(rec, s.month), w.q);
      (r.cond ??= {})[bbl] = { grade: condGrade(q), m: s.month, q, c0: r.condIdx ?? 0.72 };
      logFirm(s, r, "build", `Finished repositioning ${rec.address}: now ${condGrade(q)}`, bbl, w.cost);
    }
  }
  if (r.cond) {
    for (const bbl of Object.keys(r.cond)) {
      const rec = resolveRec(parcels, s, bbl);
      if (!rec) { delete r.cond[bbl]; continue; }
      const g = condGrade(condNow(s, r, rec, r.cond[bbl]));
      // the notch's floor: a run-down building reads worn, as the notch reads it (GRADES)
      r.cond[bbl].grade = g === "obsolete" ? "worn" : g;
    }
  }
}

/**
 * WHO IS PAID FOR A DEED: the firm that owns it, the player, a receiver
 * selling a desk's repossession, or ("x:owner") a private owner, whom the
 * caller settles with streetLoans.ts ownerSells.
 */
function sellerKey(s: GameState, bbl: string, seller: Rival | null): string {
  if (seller) return rk(seller);
  if (s.holdings[bbl]) return "player";
  if (s.listings.some((l) => l.bbl === bbl && l.receiverFor)) return "x:receiver";
  return "x:owner";
}
function deedOwnerKey(s: GameState, bbl: string): string {
  const r = (s.rivals ?? []).find((x) => x.bbls.includes(bbl));
  return sellerKey(s, bbl, r ?? null);
}

/**
 * A FIRM THAT WINDS UP HANDS BACK WHAT IT HAS (2026-11-30). Both wind-up
 * paths told the tape "the partners closed the office" / "remaining capital
 * returned to partners" and then left the account and the commitment line on
 * a firm that no longer exists: money no one could ever spend again, and an
 * LP commitment still open against a vehicle that had closed. test/money-audit
 * .mjs found $3.5M of cash and $5.1M of commitments stranded on the three
 * firms that wound up in seeds 11 and 22's first ten years (the conserve
 * bot playing). A closed partnership distributes its
 * remaining cash to its partners and its undrawn commitments lapse (a fund's
 * LPA: commitments terminate at dissolution). An overdraft is not cash to hand
 * back and stays as it was.
 */
function returnCapital(s: GameState, r: Rival): void {
  if (r.cash > 0) {
    mleg(s, rk(r), "cash", -r.cash, "windUp", "x:lp");
    r.distributed = (r.distributed ?? 0) + r.cash;
    r.cash = 0;
  }
  if ((r.uncalled ?? 0) > 0) {
    mleg(s, rk(r), "uncalled", -r.uncalled!, "release", "x:lp");
    r.uncalled = 0;
  }
}

/** Firms still standing. */
export function livingRivals(s: GameState): Rival[] {
  return (s.rivals ?? []).filter((r) => r.failedM === undefined);
}

/**
 * HOW MANY FIRMS THE STREET CARRIES (owner, 2026-12-01: "the firm count
 * multiplies a lot and it gets slower and slower ... dampen it drastically
 * and cap it at 100-150 depending on the size of the town"). A GAME-DESIGN
 * CEILING, stated as one: every living firm prices every listing every
 * month, so the street's size is the month's cost. It scales with the town:
 * 100 firms on the town's opening floor area, rising with the built stock to
 * 150. Entry of every kind (a first close, a spinout, a land fund, foreign
 * money, a new builder's shop, an heir who runs the book, a family split)
 * waits for a seat, and a firm that fails or retires frees one.
 */
export const FIRM_CEILING_MIN = 100;
export const FIRM_CEILING_MAX = 150;
function builtStockSf(s: GameState): number {
  const st = s.econ.stock as Record<string, number> | undefined;
  let t = 0;
  if (st) for (const k of ["office", "retail", "multifamily", "industrial"]) t += Math.max(0, st[k] ?? 0);
  return t;
}
export function firmCeiling(s: GameState): number {
  const now = builtStockSf(s);
  if (!(s.firmStock0 && s.firmStock0 > 0) && now > 0) s.firmStock0 = now;
  const grow = s.firmStock0 && s.firmStock0 > 0 ? now / s.firmStock0 : 1;
  return Math.max(FIRM_CEILING_MIN, Math.min(FIRM_CEILING_MAX, Math.round(FIRM_CEILING_MIN * grow)));
}
/** Seats open on the street for a new firm (firmCeiling less the firms living). */
export function firmSeats(s: GameState): number {
  let live = 0;
  for (const r of s.rivals ?? []) if (r.failedM === undefined && r.retiredM === undefined) live++;
  return firmCeiling(s) - live;
}

export const MERCHANT_MIN_LEASE_M = 18;
export const MERCHANT_MAX_HOLD_M = 42;
export function merchantExitReady(r: Rival, bbl: string, month: number): boolean {
  const sells = r.sheet ? !!r.rules?.includes("alwaysSellsAtDelivery") : r.style === "merchant";
  if (!sells || r.deliveredM?.[bbl] === undefined) return false;
  const held = month - (r.deliveredM[bbl] ?? month);
  return held >= MERCHANT_MIN_LEASE_M
    && ((r.occ ?? 0) >= 0.80 || held >= MERCHANT_MAX_HOLD_M);
}

/**
 * How much competing money is in the room for a deal today.
 *
 * 1 is a normal market. Above 1 you are bidding against people with more dry
 * powder than ideas; below 1 the phone has stopped ringing for everyone and a
 * disciplined buyer gets to name their price. This is the number that makes
 * waiting for the bottom a skill rather than a formality.
 */
export function marketAppetite(s: GameState): number {
  const ci = Math.max(0.4, Math.min(1.25, s.econ.creditIdx ?? 1));
  let a = 0, n = 0;
  for (const r of livingRivals(s)) {
    // How hard the street bids for BUILDINGS: the town's builders
    // (GameState.builderFirms) bid for dirt through their own schemes.
    if (r.builderProf) continue;
    const st = paramsOf(r);
    // a firm with no dry powder is not a bidder, however loudly it talks
    const dry = Math.max(0, Math.min(1.5, r.cash / Math.max(1, 0.04 * Math.max(1, r.aum ?? r.debt))));
    a += st.appetite * Math.max(0.05, 1 + st.procyclical * (ci - 1) + st.contra * (1 - ci))
      * Math.min(1.15, 0.2 + dry);
    n++;
  }
  if (!n) return Math.max(0.25, ci);
  // normalised so a full street at a normal credit window reads 1.0 — the
  // number is meant to be compared to one, not to itself
  return Math.max(0.2, a / n / NEUTRAL_APPETITE);
}

// The reference a healthy street reads against, measured from play rather
// than derived: six firms at a normal credit window with normal dry powder.
// Getting this wrong is not cosmetic — appetite scales how fast listings are
// absorbed, and a number that sits below one all century means every building
// lingers on the tape and stale-reprices downward, which is a standing gift to
// whoever buys the most. It cost the audit its entire risk frontier once.
const NEUTRAL_APPETITE = 0.43;

/** The firm that owns this parcel, if any. */
export function ownerOf(s: GameState, bbl: string): Rival | null {
  // The first firm whose book lists the deed — answered off an index of every
  // book, rebuilt whenever any book or the roster is not the one it was built
  // from. Books change by push or by replacement (never by writing a slot), so
  // a book that is the same array at the same length lists the same deeds.
  const rs = s.rivals ?? [];
  let ix = OWNER_IX;
  if (!ix || !ownerIxValid(ix, rs)) ix = OWNER_IX = buildOwnerIx(rs);
  return ix.map.get(bbl) ?? null;
}
type OwnerIx = { roster: Rival[]; rivals: Rival[]; books: string[][]; lens: number[]; map: Map<string, Rival> };
let OWNER_IX: OwnerIx | null = null;
function ownerIxValid(ix: OwnerIx, rs: Rival[]): boolean {
  if (ix.roster !== rs || ix.rivals.length !== rs.length) return false;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    if (r !== ix.rivals[i] || r.bbls !== ix.books[i] || r.bbls.length !== ix.lens[i]) return false;
  }
  return true;
}
function buildOwnerIx(rs: Rival[]): OwnerIx {
  const map = new Map<string, Rival>();
  for (const r of rs) for (const b of r.bbls) if (!map.has(b)) map.set(b, r);
  return { roster: rs, rivals: [...rs], books: rs.map((r) => r.bbls), lens: rs.map((r) => r.bbls.length), map };
}

/**
 * One month of the competition.
 *
 * Order matters and mirrors the real thing: mark the book, service the debt,
 * then decide whether you are a buyer or a seller — and if the answer is
 * neither because the bank is calling, you are a forced seller and the whole
 * market finds out.
 */
// Money that comes back. A firm that fails is replaced, because the buildings
// are still there and somebody always raises a fund to buy them — a city that
// loses three shops over a century and never gains one is not a city, it is a
// slow liquidation.
const NEW_FIRMS: { name: string; style: RivalStyle }[] = [
  { name: "Northgate Partners", style: "opportunistic" },
  { name: "Sable & Hale", style: "core" },
  { name: "Drydock Holdings", style: "merchant" },
  { name: "Ostrander Group", style: "vulture" },
  { name: "Bellweather Estates", style: "family" },
  { name: "Quarry Lane Capital", style: "reit" },
  { name: "Alden Municipal Pension", style: "core" },
  { name: "Fen & Marrow", style: "pe" },
  { name: "Corbin Whitlock", style: "opportunistic" },
  { name: "Saltmarsh Trust", style: "slumlord" },
  { name: "Ironbound Development", style: "developer" },
  { name: "Halyard Investors", style: "foreign" },
  { name: "Verity Street Capital", style: "pe" },
  { name: "Merrow & Sons", style: "family" },
  { name: "Pilotage Partners", style: "merchant" },
  { name: "Consolidated Wharf Co.", style: "core" },
  { name: "Redgrave Capital", style: "vulture" },
  { name: "Bexley Holdings", style: "reit" },
  { name: "Talbot Row Partners", style: "merchant" },
  { name: "Nakamura Realty", style: "owneruser" },
  { name: "Cormorant Bay Group", style: "opportunistic" },
  { name: "Fielding & Crane", style: "core" },
  { name: "Osgood Property Trust", style: "foreign" },
  { name: "Ravensworth Development", style: "developer" },
  { name: "Beaumont Ledger Co.", style: "slumlord" },
  { name: "Halloran Brothers", style: "pe" },
  { name: "Windlass Partners", style: "family" },
  { name: "Cheswick Estates", style: "developer" },
  { name: "Portland Row Capital", style: "core" },
  { name: "Ilyushin Development", style: "merchant" },
  { name: "Fairweather & Co.", style: "reit" },
  { name: "Sanderling Trust", style: "owneruser" },
  { name: "Okonkwo Holdings", style: "vulture" },
  { name: "Bridgewright Partners", style: "developer" },
];
// AND THE TOWN DOES NOT RUN OUT OF NAMES.
//
// `NEW_FIRMS` is thirty-four of them, which is a supply and therefore a rail.
// Measured over three unplayed centuries: 60.3 firms had ever existed by year
// 100 against a stock of about sixty-four, so the last two decades of a long
// career were entered by nobody — not because the market was crowded but
// because the game had run out of nouns, and no amount of opportunity could
// have brought a fund in. When the written list is spent the town coins one,
// the way a town does. The style is drawn from the same mix `NEW_FIRMS` already
// encodes rather than from a second table, so the composition of new capital is
// one distribution and not two.
const SURNAMES = [
  "Ashby", "Beckwith", "Coyne", "Dunmore", "Everleigh", "Fenwick", "Garrity",
  "Haverford", "Ingersoll", "Jessup", "Kilbride", "Lanterman", "Moresby",
  "Norrington", "Ovington", "Prentiss", "Quimby", "Rothwell", "Selkirk",
  "Thackeray", "Underhill", "Vance", "Wardlow", "Yarrow", "Ziegler",
];
const HOUSES = [
  "Partners", "Capital", "Holdings", "& Sons", "Realty",
  "Development Co.", "Trust", "Investors", "Property Group", "& Co.",
];

// Its draws are on the stream the caller names: "roster" for a firm entering
// the town (maybeNewFirm), "rivals" for the opening town's extra houses.
function coinFirm(s: GameState, used: Set<string>, ch: RngChannel): { name: string; style: RivalStyle } | null {
  for (let i = 0; i < 40; i++) {
    const name = `${SURNAMES[Math.floor(rng(s, ch) * SURNAMES.length)]} ${HOUSES[Math.floor(rng(s, ch) * HOUSES.length)]}`;
    if (used.has(name)) continue;
    return { name, style: NEW_FIRMS[Math.floor(rng(s, ch) * NEW_FIRMS.length)].style };
  }
  const name = spareFirmName(used);
  return name ? { name, style: NEW_FIRMS[Math.floor(rng(s, ch) * NEW_FIRMS.length)].style } : null;
}

/**
 * WHEN THE STREET HAS USED THE OBVIOUS NAMES (2026-10-13). 26 surnames x 10
 * forms ran out over a century and spinouts came out "Hollis Capital 692".
 * Only reached once the seeded draw comes up empty, and it draws nothing, so
 * no stream moves: both surname tables with every form, then two founders.
 */
let NAME_POOL: string[] | null = null;   // lazy: owners.ts imports this module
const namePool = () => (NAME_POOL ??= [...new Set([...SURNAMES, ...OWNER_SURNAMES])]);
function spareFirmName(used: Set<string>, lead?: string, houses = HOUSES): string | null {
  const pool = namePool();
  const heads = lead ? [lead] : pool;
  for (const a of heads) for (const h of houses) { const n = `${a} ${h}`; if (!used.has(n)) return n; }
  for (const a of heads) for (const b of pool) {
    if (a === b) continue;
    const n = `${a} & ${b}`; if (!used.has(n)) return n;
    const m = `${a} ${b} ${HOUSES[(a.length + b.length) % HOUSES.length]}`; if (!used.has(m)) return m;
  }
  return null;
}

// HOW LONG A FIRST FUND TAKES TO RAISE, and that is ALL it is.
//
// Twelve to eighteen months from "there is money to be made in this town" to a
// first close is what a first-time sponsor actually experiences: the meetings,
// the consultant, the legal, the first anchor. That is a fact about
// fundraising, and it belongs in a monthly hazard as a DENOMINATOR OF ONE — if
// the conditions for raising a fund hold every month, a fund arrives about
// every fourteen months.
//
// It used to be doing a second job, and the second job was a fake. The hazard
// read `spread / marketAppetite / RAISE_M`, in which the numerator is a number
// of PERCENTAGE POINTS: a spread of 1.2pp and an appetite of 1.2 produced "1.0
// units of opportunity", and dividing points by months to get a probability is
// a scale choice wearing a fact's label. RAISE_M was the only thing setting how
// big the answer was, and nothing in the expression could ever say no.
//
// Everything above the divide is a probability now. See maybeNewFirm.
//
// [S~] Preqin Real Estate Spotlight, August 2015 (via Hedgeweek, 12 Aug 2015):
// the average closed-end real estate fund took 14.2 months to reach a final
// close in 2010, rising to 19.5 months in 2014 and 19.8 in 2015 to date; the
// top ten managers since 2013, 14.7 months. Fourteen sits at the fast end.
export const RAISE_M = 14;

// WHAT A FULL-STRENGTH LEVERAGE STORY LOOKS LIKE IN THIS TOWN.
//
// The pitch is "buildings return more than the money costs", and how good that
// pitch is has to be expressed as a fraction of as-good-as-it-gets rather than
// as raw percentage points. It is anchored on the distribution of the spread
// itself: the ninetieth percentile of the months in which it is positive, the
// number above which a sponsor is not pitching harder, he is pitching the same
// thing to people who already said yes. A shape parameter, stated as such.
//
// THE SPREAD IS TOTAL RETURN OVER THE COUPON, and the percentile had to be
// re-read when it became so. It used to be the going-in cap over the coupon,
// anchored at 1.7 on a measurement that said that spread was positive in
// 59.4% of months (p50 +1.20). The cap block in market.ts has been re-levelled
// since (it now capitalises against the index less expected inflation), and
// nobody came back to this number. Re-measured, 6 seeds x 100 years, no
// player, before this change: going-in cap over the coupon was positive in
// 35.8% (PR #164) and 41.3% (PR #165) of months, median -0.48 and -0.33 — the
// leverage term was ZERO most months and the street could not raise a fund in
// the median year of the century. That is not what the business does: the
// biggest raising years on record (2005-07) were raised at going-in yields at
// or under the mortgage coupon, on the rent growth. A fund is sold on an IRR,
// and an unlevered IRR is the going-in yield plus the growth underwritten
// (`underwrittenGrowthPct`, the same growth the cap-rate target already
// capitalises); it is positive leverage when that beats the coupon. The same
// six centuries read that spread positive in 95.2% of months, p50 +1.98, and
// p90 of the positive months +3.53 (+3.39 on #164). 3.5 is that percentile.
const SPREAD_FULL = 3.5;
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
const DISTRESS_PITCH = 0.3;

// HOW MUCH PRODUCT ONE SHOP NEEDS A YEAR TO BE A SHOP.
//
// A closed-end fund has a three-to-five year investment period and ends its
// life owning something like eight to twelve buildings. That is two
// acquisitions a year, and it is a fact about how funds are structured rather
// than a number chosen here: a sponsor who cannot deploy at that rate does not
// finish the fund, does not earn the promote, and does not raise a second one —
// and his investors work that out before the first one closes.
const DEPLOY_YR = 2;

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
 *   THIN      — is anybody bidding. `marketAppetite` normalised so an ordinary
 *               market reads 1.0; measured p10 0.79, p50 1.27, p90 1.68, so
 *               this runs about 0.6 in a hot market and 1.3 in a dead one. A
 *               thin market both makes the pitch and makes it true. The 1.5
 *               ceiling on it is a guard and not a rail — appetite would have
 *               to fall below 0.67 to touch it and its measured tenth
 *               percentile is 0.79.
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
 * same going-in test (see YIELD_OVER_COUPON). With the pitch, the committee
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
export function firmEntryPitch(s: GameState): {
  leverage: number; product: number; thin: number; pitch: number; traded: number; firms: number; slots: number;
  /** The coupon is over the total return: only distress capital raises (DISTRESS_PITCH). */
  distress: boolean;
} {
  const c = s.econ.capRate;
  const cap = (c.office + c.retail + c.multifamily + c.industrial) / 4;
  // Total return — going-in yield plus underwritten growth — over the coupon.
  // See SPREAD_FULL for why the going-in yield alone was the wrong pitch.
  const spread = cap + underwrittenGrowthPct(s.econ) - (s.econ.indexRate + RATE_SPREAD);
  const leverage = spread <= 0 ? 0 : Math.min(1, spread / SPREAD_FULL);
  // Shut to levered money, the window is distress capital's (DISTRESS_PITCH).
  const distress = !(leverage > 0);
  let traded = 0;
  for (const m of Object.values(s.lastTradeM ?? {})) if (s.month - m < 12) traded++;
  for (const j of s.cityJobs ?? []) if (s.month - j.startM < 12) traded++;
  // The town's builders (GameState.builderFirms) are not funds chasing the
  // tape's deals: they work their own schemes. Counted here they halved the
  // product term and shut fund entry — measured, a 30-year seed went from 9
  // first closes to 2 when the builders became firms.
  const firms = livingRivals(s).filter((r) => !r.builderProf).length;
  const product = Math.min(1, traded / Math.max(1, firms) / DEPLOY_YR);
  const thin = Math.min(1.5, 1 / Math.max(0.2, marketAppetite(s)));
  const pitch = Math.min(1, (distress ? DISTRESS_PITCH : leverage) * product * thin);
  // How many shops the tape carries that the town does not have: the year's
  // product at DEPLOY_YR a shop, less the shops standing.
  const slots = Math.max(0, traded / DEPLOY_YR - firms);
  return { leverage, product, thin, pitch, traded, firms, slots, distress };
}

function styleFromFounderRole(role: FounderBid["role"]): RivalStyle {
  if (role === "construction") return "developer";
  if (role === "leasing") return "opportunistic";
  return "pe";
}

function firmNameFromFounder(s: GameState, stem: string, used: Set<string>): string {
  const last = stem.trim().split(/\s+/).pop() || "Spinout";
  for (const house of HOUSES) {
    const name = `${last} ${house}`;
    if (!used.has(name)) return name;
  }
  // Fallback coins through the same surname table so we never stall. Who is
  // founded draws on "roster" (market.ts RNG_CHANNELS).
  for (let i = 0; i < 20; i++) {
    const name = `${last} ${HOUSES[Math.floor(rng(s, "roster") * HOUSES.length)]}`;
    if (!used.has(name)) return name;
  }
  return spareFirmName(used, last) ?? `${last} Capital ${s.month}`;
}

/**
 * THE TEAM THAT LEAVES. The commonest spinout in this business: the
 * acquisitions team of a shop that has done well for a decade decides the
 * next fund should carry its own name. There are no people in this game, so
 * the departure is a firm event — a team, a new name, and a parent it knows. About one such departure per
 * thriving firm per twenty years; the raise still has to clear firmEntryPitch
 * and the product term, so a crowded street refuses them like anybody else.
 *
 * Seed-hashed, no rivals-stream draws — the rivals and people streams are
 * untouched and every seed-pinned number reproduces.
 */
function spinHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const SPIN_LASTS = ["Fenn", "Aldous", "Marek", "Trask", "Odell", "Bryce", "Hollis", "Ingram", "Wexler", "Danforth"];

function tickRivalSpinouts(s: GameState) {
  if (s.month % 12 !== 0 || s.month < 120) return;
  const yr = Math.floor(s.month / 12);
  for (const r of s.rivals ?? []) {
    if (r.failedM !== undefined || r.stressMs) continue;
    if (s.month - (r.bornM ?? 0) < 120 || r.bbls.length < 4) continue;
    if ((s.founderBids ?? []).some((b) => b.fromFirmId === r.id)) continue;
    const k = `spin:${s.seed}:${r.id}:${yr}`;
    if (spinHash(k) >= 0.05) continue;
    const stem = SPIN_LASTS[Math.floor(spinHash(k + ":l") * SPIN_LASTS.length)];
    (s.founderBids ??= []).push({
      readyM: s.month + 3 + Math.floor(spinHash(k + ":w") * 7),
      stem,
      role: "pm",
      fromFirmId: r.id,
      fromFirmName: r.name,
    });
    s.news.unshift({
      q: s.month, kind: "info",
      text: `${r.name}'s acquisitions team is leaving after ${(Math.round((s.month - (r.bornM ?? 0)) / 12))} years to raise its own fund.`,
    });
  }
}

// ONE SPONSOR AT A TIME WAS A QUEUE THE BUSINESS DOES NOT HAVE (2026-10-10).
// The hazard was pitch / RAISE_M: at most one first close every fourteen
// months however many shops the tape could carry. Measured over a century on
// a Frontier town, no player: the tape traded 27-47 deeds and starts a year —
// product for 14-23 shops at DEPLOY_YR — while the street fell from 28 firms
// to 6-9 and stayed there for fifty years, product saturated (1.0) in every
// sampled year from year 30 on. Firms failing were not being replaced. Every
// open slot is somebody pitching LPs at the same time, so the hazard is the
// pitch times the slots open, each at the fourteen-month raise — still zero
// on an empty tape, a shut credit market or a crowded street, and still
// lagging a bust, because the leverage term closes in one.
/**
 * THE SHARE OF A YEAR'S REAL-ESTATE CAPITAL A FIRST-TIME SPONSOR RAISES:
 * first-time funds took about 6% of the capital closed-end real-estate funds
 * raised in a typical year (Preqin, 2015-2023: 4-10%, falling in tight years).
 * Calibration. [S]
 */
const FIRST_TIME_SHARE = 0.06;

/** What a first-time sponsor raises this year from the sources open to it: FIRST_TIME_SHARE of their year's money. */
export function firstCloseOf(s: GameState, ids: string[] = ["local", "family"]): number {
  const p = investorPool(s);
  return FIRST_TIME_SHARE * ids.reduce((a, id) => a + Math.max(0, p.cap[id] ?? 0), 0);
}

/** What first-time sponsors have raised this calendar year (step 7 PR 7.17). */
export function firstClosedThisYear(s: GameState): number {
  const y = Math.floor(s.month / 12);
  return s.firstCloseYr && s.firstCloseYr.y === y ? s.firstCloseYr.amt : 0;
}
/** A first close was raised: it counts against the year's first-time money (firstCloseOf). Mutates the state. */
export function noteFirstClose(s: GameState, amt: number): void {
  const y = Math.floor(s.month / 12);
  s.firstCloseYr = { y, amt: firstClosedThisYear(s) + Math.max(0, amt) };
}

/** A firm's net equity: its book at the mark less its debt, plus its cash. */
const eqOf = (r: Rival) => (r.aum ?? 0) - r.debt + r.cash;

/**
 * HOW A DOLLAR DID WITH THIS FIRM: its net equity's growth a year over the
 * last five years of its race chart (eqHist, year-end), or over what it has
 * if two years or more. Undefined for a firm with less record than that.
 */
export function fiveYearReturn(s: GameState, r: Rival): number | undefined {
  const h = r.eqHist ?? [];
  if (!h.length) return undefined;
  const yrNow = s.month / 12;
  const then = h.find((p) => yrNow - p[0] <= 5.01) ?? h[0];
  const yrs = yrNow - then[0];
  const now = eqOf(r);
  if (yrs < 2 || !(then[1] > 0) || !(now > 0)) return undefined;
  return Math.pow(now / then[1], 1 / yrs) - 1;
}

/** The street's median five-year return, over the living firms with a record. */
function streetFiveYearReturn(s: GameState): number | undefined {
  const xs = livingRivals(s).map((r) => fiveYearReturn(s, r)).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  return xs.length ? xs[Math.floor(xs.length / 2)] : undefined;
}

/** The lower quartile of the living firms' net equity: where a new firm enters (the owner's rule). */
function streetQuartileEquity(s: GameState): number | undefined {
  const xs = livingRivals(s).map(eqOf).filter((x) => x > 0).sort((a, b) => a - b);
  return xs.length >= 4 ? xs[Math.floor(xs.length / 4)] : undefined;
}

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
 * opens, and sized by the last fund and the record since — how a dollar grew
 * with the firm against the street over five years, the same term a spinout's
 * first close carries — no larger than what the pools have left. A raise too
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
function maybeSuccessorFunds(s: GameState, parcels: ParcelTable) {
  const { product, pitch } = firmEntryPitch(s);
  if (!(product > 0 && pitch > 0)) {
    // A RAISE IN FLIGHT DIES WITH THE WINDOW, as a first close's does
    // (maybeNewFirm): the LPs who were leaning in when buildings out-earned
    // the money do not close once they stop doing so.
    for (const r of livingRivals(s)) {
      if (!r.fundRaise) continue;
      delete r.fundRaise;
      s.news.unshift({ q: s.month, kind: "event", text: `${r.name} has shelved its fund raise: the street is not backing real estate funds right now.` });
    }
    return;
  }
  const street = streetFiveYearReturn(s);
  const raising = (r: Rival) => !(r.builderProf || r.wave || r.stressMs || r.failedM !== undefined);
  const pool = investorPool(s);
  for (const r of livingRivals(s)) {
    // A SPONSOR'S FUND ON THE ROAD closes when its time is up (below).
    if (r.fundRaise) {
      if (s.month - r.fundRaise.m >= RAISE_M) closeSponsorFund(s, r, raising(r));
      continue;
    }
    if (!raising(r)) continue;
    const eq = eqOf(r);
    if (!(eq > 0)) continue;
    const dry = Math.max(0, freeCash(s, parcels, r)) + Math.max(0, r.uncalled ?? 0);
    // A CLOSED-END SPONSOR GOES BACK ON THE ROAD IN TIME (step 6.21): when its
    // powder is down to the successor clause's share, or RAISE_M before its
    // investment period ends, so the next fund closes as this one stops
    // investing [D: RAISE_M, the months a raise takes (S~ Preqin); the LPA's
    // successor-fund clause allows a raise once the period has ended].
    const hz = horizonOf(s, r);
    const late = hz.kind === "closed_end" && s.month >= hz.investEndM - RAISE_M;
    if (!late && dry >= SUCCESSOR_DRY_SHARE * (eq + Math.max(0, r.uncalled ?? 0))) continue;
    // keyed on the money the firm is (its mind's capital)
    const own = OWN_POOLS[mindOf(s, r).capital] ?? [];
    const band = rivalBand(s, r);
    const ids = INVESTOR_TYPES.filter((t) => bandIdx(band) >= bandIdx(t.band) && !own.includes(t.id)).map((t) => t.id);
    // A FIRM THAT IS THE MONEY takes this year's allocation from every pool
    // open to it — its own whatever its band, and what its band opens — in
    // proportion to the stock it manages, paid in (see above).
    if (own.length) {
      if (r.ownYr === pool.yr) continue;
      const stock = poolStock(s, parcels, pool);
      const built = Math.max(0, (r.aum ?? 0) - (r.markLand ?? 0));
      let take = 0;
      for (const id of [...own, ...ids]) {
        const amt = Math.round(stock > 0 ? Math.min(Math.max(0, pool.cap[id] ?? 0) * built / stock, poolLeft(s, id)) : 0);
        if (!(amt > 0)) continue;
        drawRivalRaise(s, amt, [id]);
        take += amt;
      }
      r.ownYr = pool.yr;
      if (!(take > 0)) continue;
      r.cash += take;
      mleg(s, rk(r), "cash", take, "raise", "x:lp");
      const what = r.style === "reit" ? `completed a share offering of ${money(take)}`
        : r.style === "core" ? `took in ${money(take)} of new commitments`
        : `drew ${money(take)} more from the family`;
      milestone(s, r, `Raised ${money(take)} (${r.style === "reit" ? "share offering" : r.style === "core" ? "new commitments" : "the family"})`);
      s.news.unshift({ q: s.month, kind: "event", text: `${r.name} ${what}.` });
      continue;
    }
    // A SPONSOR'S FUND, on the ladder. It goes on the road (2026-11-30); it
    // does not close the month the trigger trips.
    //
    // NOT UNTIL THE LAST ONE IS LARGELY SPENT. The trigger above reads the
    // whole firm; the LPA's successor-fund clause reads the fund: no new fund
    // until the current one has invested or reserved 70-80% of its
    // commitments or its investment period has ended [S: ILPA Principles 3.0
    // (2019); Proskauer, "Successor Funds" (2021)] — the same 25% the trigger
    // uses, read off the fund's own ledger (fundDeployed), and the same
    // period its own agreement writes (the mind's investEndM, ended early by
    // its LPs' review, rivalPeriodOpen). A firm with no ledger — the opening
    // roster, mid-life and fully invested — has only the firm's own test.
    if (!late && r.uncalled !== undefined && r.fundDeployed !== undefined && (r.fundSize ?? 0) > 0
      && rivalPeriodOpen(s, r) && r.fundDeployed < (1 - SUCCESSOR_DRY_SHARE) * r.fundSize!) continue;
    if (!ids.length) continue;
    const bandAvail = ids.reduce((a, id) => a + poolLeft(s, id), 0);
    const prior = r.fundSize ?? eq;
    const rec = fiveYearReturn(s, r);
    const w = rec !== undefined && street !== undefined ? Math.pow((1 + rec) / (1 + street), 5) : 1;
    const want = Math.round(prior * w);
    // The LPs it would pitch have to be there to pitch (a raise too small to
    // be a fund is not a raise: the founders' quarter-of-a-close rule).
    if (!(want > 0) || Math.min(want, bandAvail) < 0.25 * prior) continue;
    // ON THE ROAD FOR AS LONG AS A FUND TAKES TO RAISE: RAISE_M, the time a
    // first close takes (maybeNewFirm) [S~: Preqin, closed-end real estate
    // funds 14.2-19.8 months to a final close, 2010-2015]. Measured before
    // (seed 12007, months 1-120, the player idle): a sponsor whose dry powder
    // fell under the trigger closed a fund that same month, so the raise was
    // as fast as the deals that spent it — Chandler & Roe closed funds at
    // months 52 and 63, Stonecutter at 24 and 36, Ferro at 49 and 62; 21
    // sponsor closes, $195M. After: 12, $151M, the closest pair 16 months
    // apart (a $2.5M fund 75% invested in its first deal, which the clause
    // allows).
    r.fundRaise = { m: s.month, target: want };
    s.news.unshift({ q: s.month, kind: "event", text: `${r.name} is on the road raising its Fund ${(r.funds ?? 1) + 1}, a ${money(want)} target.` });
  }
}

/**
 * A SUCCESSOR FUND'S CLOCK STARTS TODAY (closeSponsorFund; step 6.05, D1 and
 * D2). The old fund keeps its buildings and its date: every deed the firm
 * holds now was bought by the fund it ran until today and is sold by that
 * fund's end, not the new one's, so each is pinned at the old vintage (a deed
 * already pinned, an older fund's or the opening book's, keeps its pin). The
 * firm's mind then reads the new fund's clock (firmMind.ts horizonOf) for
 * what it buys from here. Mutates the firm.
 */
export function startFundClock(s: GameState, r: Rival): void {
  if (capitalRow(mindOf(s, r).capital).life) {
    const old = fundVintageM(s, r);
    for (const b of r.bbls) (r.deedFundM ??= {})[b] ??= old;
  }
  r.fundM = s.month;
  refreshHorizon(s, r);
}

/**
 * A SPONSOR'S FUND COMES OFF THE ROAD (maybeSuccessorFunds): RAISE_M months
 * after launch it closes at what the pools its band opens hold now, up to the
 * target — nothing is drawn from them before the close, as with a
 * deal-by-deal raise (raise.ts) — or it fails: the sponsor is in trouble
 * (`ok` false: its LPs do not close into a stressed firm), or the money left
 * is under a quarter of the last fund (the founders' rule).
 */
function closeSponsorFund(s: GameState, r: Rival, ok: boolean) {
  const target = r.fundRaise!.target;
  delete r.fundRaise;
  const ids = INVESTOR_TYPES.filter((t) => bandIdx(rivalBand(s, r)) >= bandIdx(t.band)).map((t) => t.id);
  const prior = r.fundSize ?? Math.max(0, eqOf(r));
  const equity = ok ? Math.round(Math.min(target, ids.reduce((a, id) => a + poolLeft(s, id), 0))) : 0;
  if (!(equity > 0) || equity < 0.25 * prior) {
    s.news.unshift({ q: s.month, kind: "event", text: `${r.name} came off the road without a fund: ${ok ? "its investors had committed elsewhere" : "its investors would not close into a firm in trouble"}.` });
    return;
  }
  drawRivalRaise(s, equity, ids);
  // Commitments, not cash: the reserve is held back for follow-ons, the
  // middle of the 30-50% practice the founders' first close draws from.
  const uncalled = Math.round(equity * SUCCESSOR_RESERVE);
  r.cash += equity - uncalled;
  mleg(s, rk(r), "cash", equity - uncalled, "raise", "x:lp");
  mleg(s, rk(r), "uncalled", uncalled, "commit", "x:lp");
  r.uncalled = Math.max(0, r.uncalled ?? 0) + uncalled;
  r.fundSize = equity;
  startFundClock(s, r);
  // A new fund, a new ledger and a new investment period for its LPs to review.
  r.fundDeployed = 0;
  delete r.fundEndM;
  r.funds = (r.funds ?? 1) + 1;
  // A new fund staffs to its own plan (step 6.08): the money to put out is the new fund's.
  if (r.sheet) sizeTeam(s, r);
  milestone(s, r, `Closed Fund ${r.funds} at ${money(equity)}`);
  s.news.unshift({ q: s.month, kind: "event", text: `${r.name} closed its Fund ${r.funds} at ${money(equity)}.` });
}
/**
 * THE TOWN'S BUILT STOCK AT ITS APPRAISAL: every income deed in the city at
 * the value the deed conveys (leasing.ts conveyedValue — the appraisal a
 * firm's own book carries, bookAppraisal), struck once a pool year, as the
 * books are appraised once a year (appraiseBooks). The market a year's
 * institutional allocation is spread over (maybeSuccessorFunds). Mutates the
 * year's pool (caches the figure on it).
 */
function poolStock(s: GameState, parcels: ParcelTable, pool: NonNullable<GameState["investorPool"]>): number {
  if (pool.stock !== undefined) return pool.stock;
  let v = 0;
  for (const bbl in parcels) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    v += Math.max(0, conveyedValue(s, rec, bbl));
  }
  pool.stock = Math.round(v);
  return pool.stock;
}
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
export const OWN_POOLS: Partial<Record<CapitalSource, OwnPool[]>> = {
  pension_sma: ["pension", "endowment"], core_open_end: ["pension", "endowment"], reit_listed: ["pension", "endowment"],
  reit_nontraded: ["local"], family_office: ["family"],
};
/** Dry powder under this share of the firm's capital opens a successor fund: the LPA successor-fund clause, 70-75% invested [S: ILPA Principles 3.0 (2019); see maybeSuccessorFunds]. */
export const SUCCESSOR_DRY_SHARE = 0.25;
/** Share of a fund's commitments held back uncalled: a successor's, a first close's (maybeNewFirm), a land fund's and a capital wave's (step 6.21). [S: 30-50% reserve practice for closed-end vehicles; the midpoint.] */
const SUCCESSOR_RESERVE = 0.40;

/** The median loan-to-value the living firms of a style carry, if three or more of them hold buildings. */
function peerLtv(s: GameState, style: RivalStyle): number | undefined {
  const xs = livingRivals(s).filter((r) => r.style === style && (r.aum ?? 0) > 0).map((r) => r.debt / (r.aum ?? 1)).sort((a, b) => a - b);
  return xs.length >= 3 ? xs[Math.floor(xs.length / 2)] : undefined;
}

function maybeNewFirm(s: GameState) {
  // no seat on the street (firmCeiling): nothing raises, nothing accrues
  if (firmSeats(s) <= 0) { s.entryProgress = 0; return; }
  const { leverage, product, pitch, slots, distress } = firmEntryPitch(s);
  // Open to levered funds — founders' spinouts and anonymous raises alike —
  // or, with the coupon over the return, to distress capital only.
  const streetOpen = leverage > 0 && product > 0 && pitch > 0;
  const distressOpen = distress && product > 0 && pitch > 0;

  // Genealogy proposes first. A ready founder bid takes this month's raise
  // slot — anonymous capital only enters when nobody is waiting to spin out.
  const bids = s.founderBids ?? [];
  const readyIdx = bids.findIndex((b) => b.readyM <= s.month);
  let founder = readyIdx >= 0 ? bids[readyIdx] : null;
  /** Open-market months a ready founder keeps pitching before the street closes. */
  const FOUNDER_WINDOW_M = 18;

  // The window counts months the street would take a raise, not calendar months
  // queued through a credit crunch — otherwise every spinout dies the first
  // month leverage turns positive.
  if (founder && streetOpen) founder.openMs = (founder.openMs ?? 0) + 1;

  // A pitch in flight dies with the window: the LPs who were leaning in when
  // buildings out-earned the money do not close once they stop doing so.
  if (!streetOpen && !distressOpen) { s.entryProgress = 0; return; }
  // A spinout is a levered fund: it waits out a distress window (its pitching
  // clock above only runs while the street is open to it).
  if (!streetOpen) founder = null;

  // FIRM ENTRY READS THE POOL (CAPITAL_RAISING_PLAN.md §0.5 5.5), on for new
  // games (`poolEntry`; the setup can turn it off). Measured, it slows entry
  // in 22-55% of months on City and damps the boom-era surge of new firms
  // (one seed's 42 living firms became 20): easy money in a boom builds
  // firms, and a finite pool is what stops a boom compounding on itself —
  // the owner's call, Oct 2026 ("it should dampen booms"). A first close is raised from the city's
  // local and family-office money (investors.ts); when this year's has mostly
  // gone — to firms already raised, or to the player — fewer first closes
  // clear, in proportion to what is left against a typical raise. With money
  // to spare the factor is 1 and entry accrues at the full hazard.
  const poolOn = !!s.poolEntry;
  // A SPINOUT RAISES ON ITS TEAM'S RECORD (reputation.ts inheritRecord;
  // GameState.rivalReputation). A new name is Unknown and raises as every new
  // name does. A team carrying a record its investors can read raises a larger
  // first close — +15% a band above Unknown, a shape parameter — and from
  // Institutional the endowments take its meeting too, from Blue-chip the
  // pensions (investors.ts, the same bands that open them to the player).
  const parentEarly = founder && s.rivalReputation ? (s.rivals ?? []).find((x) => x.id === founder.fromFirmId) : undefined;
  const heritage = parentEarly ? inheritRecord(s, parentEarly) : [];
  const raiseBand: Band = heritage.length ? floorBand(scoreOf(heritage.map((h) => ({ ...h, kind: "derived" as const, label: "" })), s.month)) : "Unknown";
  const raiseIds: ("local" | "family" | "endowment" | "pension")[] = ["local", "family"];
  if (bandIdx(raiseBand) >= bandIdx("Institutional")) raiseIds.push("endowment");
  if (bandIdx(raiseBand) >= bandIdx("Blue-chip")) raiseIds.push("pension");
  const poolAvail = poolOn ? raiseIds.reduce((a, id) => a + poolLeft(s, id), 0) : Infinity;
  const typicalRaise = firstCloseOf(s, raiseIds);
  const poolFactor = poolOn ? Math.min(1, poolAvail / Math.max(1, typicalRaise)) : 1;
  if (poolFactor < 1) s.poolBindMs = (s.poolBindMs ?? 0) + 1;
  // THE RAISE ACCRUES, IT IS NOT ROLLED. This was a die against the monthly
  // hazard below. The same hazard is now the month's expected progress of the
  // sponsors pitching — the pitch, the slots the tape carries, the
  // fourteen-month raise and what the pool has left — and a fund closes when
  // that progress reaches one. Same rate in expectation; decided by the
  // market's own numbers, not by dice.
  s.entryProgress = (s.entryProgress ?? 0) + Math.min(1, pitch * Math.max(1, slots) / RAISE_M) * poolFactor;
  if (s.entryProgress < 1) {
    // Not this month. Founders keep the slot and try again. Only the window
    // expiring sends them elsewhere.
    if (founder && (founder.openMs ?? 0) >= FOUNDER_WINDOW_M) {
      s.founderBids = bids.filter((_, i) => i !== readyIdx);
      s.news.unshift({
        q: s.month, kind: "info",
        text: `The team leaving ${founder.fromFirmName} could not raise — `
          + `no first close; the spinout is off.`,
      });
    }
    return;
  }
  s.entryProgress -= 1;

  const used = new Set((s.rivals ?? []).map((r) => r.name));
  let name: string;
  let style: RivalStyle;
  let spawnedFrom: Rival["spawnedFrom"] | undefined;

  if (founder) {
    s.founderBids = bids.filter((_, i) => i !== readyIdx);
    name = firmNameFromFounder(s, founder.stem ?? founder.name ?? "", used);
    style = styleFromFounderRole(founder.role);
    spawnedFrom = {
      firmId: founder.fromFirmId,
      firmName: founder.fromFirmName,
    };
  } else {
    // Which name enters draws on "roster", so a change in how firms behave
    // does not change who is founded (market.ts RNG_CHANNELS).
    const pool = NEW_FIRMS.filter((f) => !used.has(f.name));
    const f = pool.length ? pool[Math.floor(rng(s, "roster") * pool.length)] : coinFirm(s, used, "roster");
    if (!f) return;
    name = f.name;
    style = f.style;
  }

  // A NEW FUND IS A NEW FUND. This used to scale the raise by aggregate street
  // AUM — "sized to the era" — which sounds right and is not: once the twelve
  // incumbents crossed half a billion between them, every firm founded after
  // that came out of the gate at up to $15M, above the cap the whole roster is
  // built to. A firm's first close is set by what a first-time sponsor can
  // raise, not by how rich the people who started forty years earlier have
  // become. They compound their way up like everybody else.
  // Same band as before, then × island area — a Great City first close is not
  // a Hamlet first close. No extra rivals-stream draws. `style` is set for both
  // genealogy spinouts and anonymous raises.
  // WHO RAISES IN THIS MARKET (COMPETITORS_PLAN.md §3.2). Hot money in a
  // boom, vultures and contrarians when credit has shut, anybody between.
  // Hash-picked, so the rivals stream draws exactly what it always did.
  const ciNow = s.econ.creditIdx ?? 1;
  const parentFirm = founder ? (s.rivals ?? []).find((x) => x.id === founder.fromFirmId) : undefined;
  const pool: ProfileId[] = founder ? ["spinout"]
    // A distress window (DISTRESS_PITCH) is raised by money that buys at a
    // discount and needs no positive leverage — not the converters and
    // value-add shops a merely tight credit window also brings.
    : distress ? ["vulture", "contrarian", "loanToOwn"]
    : ciNow < 0.85 ? ["vulture", "contrarian", "loanToOwn", "valueAdd", "converter"]
      : ciNow > 1.05 ? ["flipper", "merchant", "valueAdd", "ego", "industrialEdge", "rentalBuilder"]
        : PROFILES.filter((p) => p.id !== "spinout").map((p) => p.id);
  const profile = PROFILE_OF[pool[Math.floor(hash01(`${s.seed}:raise:${s.month}:${name}`) * pool.length)]];
  if (!founder) style = profile.style;
  // WHAT IT RAISES IS WHAT SAVERS GIVE IT (FORMULA_LEDGER #21). The first
  // close was a draw of $4-10M a fund. Now it is the share of this year's
  // real-estate money — the town's savers over their goals and the
  // institutions its record opens (investors.ts) — that a first-time sponsor
  // wins (FIRST_TIME_SHARE), times how a dollar grew with its team over five
  // years against the street (a spinout carries its parent's record; a new
  // name has none and raises the first-timers' share). No more than the city
  // has left to give, and — the owner's rule — a new firm enters small, low
  // on the list: never above the street's lower quartile.
  const rec = parentFirm ? fiveYearReturn(s, parentFirm) : undefined;
  const street = streetFiveYearReturn(s);
  const w = rec !== undefined && street !== undefined ? Math.pow((1 + rec) / (1 + street), 5) : 1;
  const lowQ = streetQuartileEquity(s);
  const equity = Math.round(Math.min(typicalRaise * w, poolOn ? Math.max(poolAvail, 0) : Infinity, lowQ ?? Infinity));
  // A first close too small to be a firm is not a first close.
  if (!(equity >= 0.25 * typicalRaise) || !(equity > 0)) return;
  // Its investors' money comes out of the city's pool (investors.ts): the
  // player raises from what the rivals leave — and the local part out of
  // the savers' own accounts.
  const from = drawRivalRaise(s, equity, raiseIds);
  if (!founder) noteFirstClose(s, equity);
  // ITS LEVERAGE IS WHAT ITS PEERS CARRY: the median loan-to-value of the
  // living firms of its style (a draw of 68-88% of the style's cap before),
  // under the profile's ceiling below.
  const ltv = peerLtv(s, style) ?? STYLE[style].maxLtv;
  /**
   * A FIRST CLOSE IS COMMITMENTS, NOT CASH. The LPs sign for the fund; the
   * GP calls it as it deploys, and what has not been called yet is the
   * youngest firm's whole protection — a two-year-old fund has MORE dry
   * powder than a twenty-year-old one, not none.
   *
   * `pnpm mortality` measured the opposite in this engine: 55% of all firm
   * deaths were firms under five years old (hazard 3.74/100 firm-years
   * against 0.21-0.69 for every mature bucket), and the mechanism was that
   * `recallable()` read only recalled DISTRIBUTIONS — a well that is bone
   * dry until a firm is old enough to have distributed. The median arrears
   * episode that cured belonged to a 26.6-year-old firm; the median one that
   * killed, to a 2.0-year-old. Age was the whole difference, and the model
   * had the capital structure of a young fund exactly backwards.
   *
   * The reserve share is practice: closed-end vehicles hold back 30-50% of
   * commitments for follow-ons and contingencies, and every fund here holds
   * back the middle of it (SUCCESSOR_RESERVE, step 6.21; it was a draw). It
   * can only fall — capital calls burn it and nothing refills it. When it is gone the firm is exactly where every firm
   * was before this existed.
   */
  // the successor's share held back (SUCCESSOR_RESERVE, step 6.21); the old
  // draw is kept so the stream does not re-roll
  void rrange(s, 0.30, 0.50, "rivals");
  const uncalled = Math.round(equity * SUCCESSOR_RESERVE);
  // Cash is what has been CALLED. Uncalled is the reserve the LPs signed for —
  // it becomes cash only through callCapital. Handing both as spendable money
  // made every new fund 30–50% overcapitalised on day one.
  const id = `r${s.rivals.length}`;
  s.rivals.push({
    id, name, style,
    cash: equity - uncalled, debt: 0, bbls: [], targetLtv: +ltv.toFixed(2), bornM: s.month,
    uncalled, fundSize: equity, fundDeployed: 0,
    spawnedFrom,
  });
  {
    const born = s.rivals[s.rivals.length - 1];
    mleg(s, rk(born), "cash", born.cash, "raise", "x:lp");
    mleg(s, rk(born), "uncalled", born.uncalled ?? 0, "commit", "x:lp");
    milestone(s, born, `Founded${parentFirm ? ` by partners out of ${parentFirm.name}` : ""}, with ${money(equity)} raised`);
    seatProfile(s, born, profile, parentFirm?.sheet);
    if (founder) born.style = style;
    born.home = parentFirm?.home;
    if (heritage.length) born.heritage = heritage;
    // A spinout knows its parent's book and bids against it (§3.1, #28).
    if (parentFirm) { born.feud = parentFirm.id; if (!born.quirks?.includes("feuding")) (born.quirks ??= []).push("feuding"); }
    // its own place in its kind of money's range (step 6.13, D11), not its peers' median under 0.9 x its style's cap
    born.targetLtv = foundingLtv(s, born);
    const inst = equity - (from.local ?? 0);
    const savers = Math.round(from.savers);
    why(s, {
      k: "firm.founded", a: "rival", aid: id, name,
      n: { equity, local: Math.round(from.local ?? 0), savers, institutions: Math.round(inst), ...(rec !== undefined ? { ret5: +rec.toFixed(4) } : {}), ...(street !== undefined ? { street5: +street.toFixed(4) } : {}) },
      t: `${name} raised ${money(equity)}`
        + (savers > 0 ? ` from ${savers.toLocaleString()} local savers${inst > 0 ? ` and ${money(inst)} from institutions` : ""}` : " from institutions")
        + (rec !== undefined
          ? `: its team's 5-year return ${Math.round(rec * 100)}% a year against the street's ${Math.round((street ?? 0) * 100)}%`
          : ": a first fund, no record — the first-timers' share of the year's money"),
    });
  }
  s.news.unshift({
    q: s.month, kind: "event",
    text: founder
      ? `${name} has raised $${(equity / 1e6).toFixed(0)}M, spinning out of ${founder.fromFirmName}. `
        + `New buyer in the market.`
      : `${name} has raised $${(equity / 1e6).toFixed(0)}M to buy buildings. New buyer in the market.`,
  });
}

// ---------------------------------------------------------------- foreign money

/** Funds raised abroad when a capital wave finds the town. */
const FOREIGN_FUNDS = [
  "Marunouchi Estates America", "Rhein-Atlantik Immobilien", "Nordvik Pension Property", "Gulf Crescent Holdings",
  "Han River Realty", "Tasman Property Trust", "Lusitania Capital", "Kaimon Realty USA", "Zurichsee Real Estate",
  "Pearl Delta Investments",
];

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
function tickForeignMoney(s: GameState) {
  const w = s.econ.capWave;
  if (!w || w.share === undefined) return;
  if ((w.phase === "out" || w.phase === "fade") && !w.home) {
    w.home = true;
    for (const r of livingRivals(s)) if (r.wave) r.homeBy = s.month;
    return;
  }
  if (w.phase !== "in" && w.phase !== "hold") return;
  if (w.money === undefined) {
    const aum = livingRivals(s).reduce((a, r) => a + Math.max(0, r.aum ?? 0), 0);
    w.money = Math.round(w.share * aum);
    w.raised = 0;
  }
  if (firmSeats(s) <= 0) return;
  const left = w.money - (w.raised ?? 0);
  const close = Math.round((4_000_000 + 6_000_000 * hash01(`${s.seed}:foreign:${s.month}`)) * sizeAreaScale(s) * (s.econ.cpi ?? 1));
  if (left < 0.25 * close) return;
  const used = new Set((s.rivals ?? []).map((r) => r.name));
  const free = FOREIGN_FUNDS.filter((n) => !used.has(n));
  if (!free.length) return;
  const name = free[Math.floor(hash01(`${s.seed}:foreignname:${s.month}`) * free.length)];
  const equity = Math.min(left, close);
  w.raised = (w.raised ?? 0) + equity;
  const uncalled = Math.round(equity * SUCCESSOR_RESERVE);
  const id = `r${s.rivals.length}`;
  s.rivals.push({ id, name, style: "foreign", cash: equity - uncalled, debt: 0, bbls: [], targetLtv: 0, bornM: s.month, uncalled, wave: true });
  const born = s.rivals[s.rivals.length - 1];
  mleg(s, rk(born), "cash", born.cash, "raise", "x:lp");
  mleg(s, rk(born), "uncalled", uncalled, "commit", "x:lp");
  const pool = profilesForStyle("foreign");
  seatProfile(s, born, pool[Math.floor(hash01(`${s.seed}:foreignprofile:${s.month}`) * pool.length)] ?? PROFILE_OF.foreignTrophy);
  born.targetLtv = foundingLtv(s, born);   // step 6.13, D11
  milestone(s, born, `Raised abroad in the capital wave, with ${money(equity)}`);
  why(s, {
    k: "firm.founded", a: "rival", aid: id, name,
    n: { equity, waveMoney: w.money, raised: w.raised },
    t: `${name} raised ${money(equity)} abroad to buy here · ${money(w.raised)} of the wave's ${money(w.money)} now in town`,
  });
  s.news.unshift({ q: s.month, kind: "event", text: `${name} has raised ${money(equity)} abroad to buy in this town. New buyer in the market.` });
}

// ---------------------------------------------------------------- land funds

/** Names for the town's land funds: patient money that buys dirt and waits for the builders. */
const LAND_FUNDS = [
  "Fallow Ground Partners", "Kettle Pond Land Co.", "Ashgrove Land Trust", "Meridale Acreage Fund",
  "Copperbeech Land Partners", "Stillwater Holdings", "Long Field Capital", "Greyhollow Land Co.",
];

/**
 * A LAND FUND IS RAISED WHEN THERE IS DIRT FOR SALE UNDER WHAT A HOLDER WOULD
 * PAY (FORMULA_LEDGER #24). The town's builders buy only lots they can build
 * on now; most dirt does not pencil today, and the buyer of it in every real
 * market is patient money — land funds and speculators who buy to sell to the
 * builder who comes later (Titman 1985; Capozza & Helsley 1990, the option to
 * wait). One of them opens with the town (castRoster). More come when the tape
 * shows lots listed below what a land fund would hold them at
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
function maybeLandFund(s: GameState, parcels: ParcelTable) {
  if (firmSeats(s) <= 0) return;
  if (s.month % RAISE_M !== RAISE_M - 1) return;
  const bv = entrantBankerView();
  let pipeline = 0, lots = 0;
  for (const li of s.listings ?? []) {
    if (li.distress || li.halfBuilt || (li.reason && li.reason !== "voluntary") || s.holdings[li.bbl]) continue;
    const rec = resolveRec(parcels, s, li.bbl);
    if (!rec || (rec.class !== "land" && rec.bldgArea > 0)) continue;
    const floor = listingReserve(li);
    if (!(floor > 0)) continue;
    if (holdValueFor(s, bv, rec) >= floor * (1 + BUY_CLOSING)) { pipeline += floor; lots++; }
  }
  // ...AND THE DIRT ITS OWNERS WOULD SELL IF ASKED. A sponsor's market study
  // walks the town, not only the tape: a private owner's lot (not a firm's,
  // not yours, not the city's) whose owner's own reservation — the appraisal
  // or what it believes, the higher (sim.ts landSales) — a land fund would
  // clear. Those owners get the call once a fund exists (landFundBid).
  const listed = new Set((s.listings ?? []).map((l) => l.bbl));
  const jobs = new Set((s.cityJobs ?? []).map((j) => j.bbl));
  for (const bbl of Object.keys(parcels)) {
    if (listed.has(bbl) || jobs.has(bbl) || s.holdings[bbl] || ownerOf(s, bbl) || s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class !== "land" || !(rec.lotArea > 0) || rec.ag || rec.homeLot || rec.tract) continue;
    const reservation = Math.max(landValue(rec, s.econ), ownerAskPsf(rec, s.econ) * rec.lotArea);
    if (!(reservation > 0)) continue;
    if (holdValueFor(s, bv, rec) >= reservation * (1 + BUY_CLOSING)) { pipeline += reservation; lots++; }
  }
  if (lots < 2) return;
  const banks = livingRivals(s).filter((r) => landBanker(r) && !(paramsOf(r).build > 0));
  const dry = banks.reduce((a, r) => a + Math.max(0, r.cash - contractedEquity(s, parcels, r)), 0);
  const unfunded = pipeline - dry;
  // A first close, like any new firm's: the first-timers' share of the
  // year's local and family money (firstCloseOf; FORMULA_LEDGER #21).
  const raiseIds: ("local" | "family")[] = ["local", "family"];
  const smallClose = firstCloseOf(s, raiseIds);
  if (!(smallClose > 0) || unfunded < 0.25 * smallClose) return;
  const poolAvail = s.poolEntry ? raiseIds.reduce((a, id) => a + poolLeft(s, id), 0) : Infinity;
  const equity = Math.round(Math.min(unfunded, smallClose, poolAvail, streetQuartileEquity(s) ?? Infinity));
  if (!(equity >= 0.25 * smallClose)) return;
  const used = new Set((s.rivals ?? []).map((r) => r.name));
  const free = LAND_FUNDS.filter((n) => !used.has(n));
  const name = free.length ? free[Math.floor(hash01(`${s.seed}:landfundname:${s.month}`) * free.length)] : null;
  if (!name) return;
  const from = drawRivalRaise(s, equity, raiseIds);
  noteFirstClose(s, equity);
  const uncalled = Math.round(equity * SUCCESSOR_RESERVE);
  const id = `r${s.rivals.length}`;
  s.rivals.push({ id, name, style: "pe", cash: equity - uncalled, debt: 0, bbls: [], targetLtv: 0, bornM: s.month, uncalled });
  const born = s.rivals[s.rivals.length - 1];
  mleg(s, rk(born), "cash", born.cash, "raise", "x:lp");
  mleg(s, rk(born), "uncalled", uncalled, "commit", "x:lp");
  seatProfile(s, born, PROFILE_OF.landBanker);
  born.targetLtv = foundingLtv(s, born);   // step 6.13, D11
  milestone(s, born, `Founded as a land fund, with ${money(equity)} raised`);
  why(s, {
    k: "firm.founded", a: "rival", aid: id, name,
    n: { equity, lots, pipeline: Math.round(pipeline), dry: Math.round(dry), local: Math.round(from.local ?? 0), savers: Math.round(from.savers) },
    t: `${name} raised ${money(equity)}${from.savers >= 1 ? ` (${money(from.local ?? 0)} of it from ${Math.round(from.savers).toLocaleString()} local savers)` : ""} to bank land: ${lots} lots listed under what a holder would pay, more than the land funds in town could buy`,
  });
  s.news.unshift({
    q: s.month, kind: "event",
    text: `${name} has raised ${money(equity)} to buy land and hold it for the builders. New buyer of dirt.`,
  });
}

/**
 * THE MOST ANY LAND FUND IN TOWN WOULD PAY FOR THIS LOT, among the funds with
 * money to spend: the call an owner of unripe dirt gets (sim.ts landSales).
 */
export function landFundBid(s: GameState, parcels: ParcelTable, rec: ParcelRecord): number {
  let best = 0;
  for (const r of livingRivals(s)) {
    if (!landBanker(r) || paramsOf(r).build > 0 || r.stressMs) continue;
    if (!(r.cash - contractedEquity(s, parcels, r) > 0)) continue;
    best = Math.max(best, bankerHoldValue(s, r, rec));
  }
  return best;
}

/**
 * THE SHARE OF AN AGGREGATE BASIS THAT ONE BUILDING OF n REPRESENTS.
 *
 * A rival's basis is aggregate — see the header — so the basis in any one
 * building is estimated by its share of the book. It is written down once
 * because THREE places need it and they were not agreeing: `gainsTax` divides
 * by `r.bbls.length`, the rival `deedInLieu` divides by `r.bbls.length + 1`
 * because it has already stripped the deed, and `marketAssetToRaise` did not
 * ask at all. The convention is the one `deedInLieu` reconstructs and the only
 * one that means anything: the building is one of the n the firm owns WHILE IT
 * STILL OWNS IT. Callers must therefore ask before the deed moves, which is
 * what `rivalBuys` and `sellToOutsider` now do.
 */
function basisShare(r: Rival): number {
  const basis = r.basis ?? 0;
  return Math.min(basis, basis / Math.max(1, r.bbls.length));
}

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
export function gainsTaxOn(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, price: number): number {
  const rates = gainRates(firmTaxStatus(r), yearOfMonth(s.month));
  if (!(rates.a1 > 0) && !(rates.a2 > 0)) return 0;
  const cost = basisShare(r);
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const x = Math.max(0, price) * (1 - c);
  let D = 0;
  if (rec && rec.class !== "land" && rec.bldgArea > 0 && cost > 0) {
    const sale = lastSale(s, bbl);
    const fromM = sale ? sale.m : (r.mind?.foundedM ?? r.bornM ?? 0);
    const years = Math.max(0, (s.month - fromM) / 12);
    D = depreciableBasis(rec, s.econ, cost, Math.max(0, price)) * Math.min(1, years / deprLifeYrs(rec.class));
  }
  return Math.round(taxOnGain(x - (cost - D), D, rates));
}

/**
 * TAX ON A GAIN, the way the player pays it — and charged.
 *
 * The street used to compound capital gains tax-free for a hundred years while
 * the player paid on every disposal. Charged at what `gainsTaxOn` predicts, to
 * the dollar: the decision and the settlement read one number.
 * Call it BEFORE the deed comes off `r.bbls`; see basisShare.
 */
export function gainsTax(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, price: number): number {
  const share = basisShare(r);
  const tax = gainsTaxOn(s, r, bbl, rec, price);
  r.basis = Math.max(0, Math.round((r.basis ?? 0) - share));
  r.taxPaid = (r.taxPaid ?? 0) + tax;
  return tax;
}

/**
 * A DEVELOPER PICKS UP SOMEBODY ELSE'S FRAME.
 *
 * You are not the only person in town who reads the receiver's list. A stalled
 * building that sits long enough gets taken out by a firm with the balance
 * sheet to finish it — which is what stops the map filling with permanent
 * monuments to dead sponsors, and what makes the good ones worth moving on.
 * They pay for the site and the steel and inherit the bill for the rest.
 */
// EVERY STALLED FRAME IS ON THE RECEIVER'S LIST, EVERY MONTH (2026-12-01).
// This took one frame a month, drawn at random, and only while its listing
// was live and some firm met the listing's ask in full: a frame whose listing
// had lapsed, or that nobody would pay the ask for, stood for the rest of the
// game (owner: "half the town is littered with stalled construction sites").
// Each frame is offered to the town's builders every month; a firm meeting
// the ask takes it at the ask, and once the frame has sat a year unsold the
// receiver takes the best bid there is, as a receiver's sale clears at what
// the market pays [D: the bids are the firms' own numbers, frameBid].
function rescueOrphan(s: GameState, parcels: ParcelTable) {
  const stalled = (s.cityJobs ?? []).filter((j) => j.orphaned && j.listedM !== undefined && s.month - j.listedM >= 6);
  for (const j of stalled) rescueOne(s, parcels, j);
}
function rescueOne(s: GameState, parcels: ParcelTable, j: NonNullable<GameState["cityJobs"]>[number]) {
  if (s.holdings[j.bbl] || !j.orphaned) return;
  const listing = s.listings.find((l) => l.bbl === j.bbl);
  const ask = listing?.ask ?? 0;
  const toFinish = Math.max(0, (j.cost ?? 0) - (j.spent ?? 0));
  const recJ = resolveRec(parcels, s, j.bbl);
  if (!recJ) return;
  const longUnsold = s.month - (j.listedM ?? s.month) >= 12;
  // WHO TAKES IT IS WHO VALUES IT MOST (2026-11-10). This was the first
  // builder down the roster to win a coin (10% x its build appetite x the
  // credit index) among those whose number covered the price. The frame is
  // listed at the room's second-best number (orphanToTape); it goes to the
  // builder whose own number for it is highest — the finished building at its
  // margin less the cost to finish (frameBid) — among those with the money to
  // close and carry the restart. Credit reaches it through that margin and
  // the cash test, not a dial.
  let taker: Rival | undefined, top = 0;
  for (const r of livingRivals(s)) {
    // a firm whose mind builds can take on a frame (step 7 PR 7.15: mind.build, not a 0.3 appetite)
    if (r.id === j.firmId || mindOf(s, r).build === "none") continue;
    // NOBODY BUYS WHAT IT ALREADY OWNS. A firm that took the sponsor's book in
    // a merger (corporate.ts) holds the frame's deed while the stalled job
    // still names the old sponsor; as the taker it paid itself for its own
    // deed (test/money-audit seed 11, months 48 and 63: $0.39M and $1.38M
    // that netted against nobody). The deed's holder is the seller here.
    if (r.bbls.includes(j.bbl)) continue;
    // A frame is a deed like any other: the taker needs a free place in its
    // acquisition team (dealRoom), as every other closing path asks.
    if (dealRoom(s, r, j.bbl) <= 0) continue;
    const bid = frameBid(s, r, j, recJ);
    if (!(bid > 0) || !(r.cash > bid + toFinish * 0.4 + 2_000_000 * (s.econ.cpi ?? 1))) continue;
    if (bid > top) { taker = r; top = bid; }
  }
  if (!taker) return;
  // at the ask when a builder meets it; the best bid once it has sat a year (or has no live listing)
  if (ask > 0 && top < ask && !longUnsold) return;
  // A FRAME ITS TAKER ALREADY HOLDS: it bought the deed off the receiver's
  // list (a distress sale), and the job stayed orphaned under the dead
  // sponsor. It paid for the site and the steel at that sale; it restarts
  // what it owns. It used to pay the price again, to itself: transferDeed
  // skips the buyer, so the cash left its account and reached nobody
  // (test/money-audit.mjs NETTING, seed 11: rival:r13~rival:r13, $1,206,000
  // on the step 5 PR10 tree, $444,000 on PR11's).
  const owns = taker.bbls.includes(j.bbl);
  const price = owns ? 0 : Math.round((ask > 0 && top >= ask ? ask : top) / 1000) * 1000;
  if (!owns && !(price > 0)) return;
  if (!owns) {
    let payTo = deedOwnerKey(s, j.bbl);
    if (payTo === "x:owner") payTo = ownerSells(s, parcels, j.bbl, price, rk(taker));
    mleg(s, rk(taker), "cash", -price, "purchase", payTo);
    taker.cash -= price;
    noteDeployed(taker, price);
    taker.basis = Math.round((taker.basis ?? 0) + price);
    transferDeed(s, j.bbl, taker, price, true, recJ);
  }
  const was = (s.rivals ?? []).find((x) => x.id === j.firmId);
  j.orphaned = false;
  if (was) mleg(s, rk(was), "debt", -(j.debt ?? 0), "assumed", rk(taker));
  mleg(s, rk(taker), "debt", j.debt ?? 0, "assumed", was ? rk(was) : "x:orphan");
  j.firmId = taker.id;
  // The construction loan is the job's and stays with it, with its desk: the
  // taker inherits the bill, the walked-away sponsor is relieved of it.
  if (was && was.failedM === undefined) syncDebt(s, was);
  syncDebt(s, taker);
  j.equityLeft = Math.round(toFinish * 0.45);
  j.cost = (j.spent ?? 0) + toFinish;
  // the job's desk reprices the loan for the new sponsor on its own book (proforma.ts constructionRatePct)
  j.ratePct = constructionRatePct(s.econ, j.lender);
  // a restart is slow: new drawings, new contractor, a site that has weathered
  j.deliverM = s.month + Math.max(6, Math.round((j.deliverM - j.startM) * 0.5));
  s.listings = s.listings.filter((l) => l.bbl !== j.bbl);
  const rec = resolveRec(parcels, s, j.bbl);
  s.news.unshift({
    q: s.month, kind: "event",
    text: (owns ? `${taker.name} restarted the stalled project it holds at ${rec?.address ?? j.bbl}. `
      : `${taker.name} bought the stalled project at ${rec?.address ?? j.bbl} for ${money(price)}. `)
      + `Construction resumes.`,
  });
}

/**
 * THE OWNER'S REVIEW OF ITS OWN SITES (competitor rebuild step 6.16).
 *
 * A firm's lots, and the buildings it could clear for the lot's scheme, go in
 * front of its committee on the annual business plan, as every deed does
 * [S~: an owner's annual hold/sell business plan]: SITE_REVIEW_M after it
 * arrived or was last reviewed, ceil(n/12) a month so an opening book is not
 * reviewed all in one month, and at once when the land market's scheme for a
 * lot changes (landRead: a new use, height or product is a new question).
 * Each is asked the one question the player's own pro forma asks, on the
 * plan library's numbers (plans.ts), with no die:
 *  - B, the lot's scheme built at the firm's own margin (buildPlan over
 *    schemeOnSite; on a building, net of clearing it and the demolition);
 *  - W, the lot held for a builder (holdValueFor waitOnly: Titman 1985);
 *  - S, what selling it now would put in the account: on a lot the top bid
 *    of a raw land round (landBidRound), on a building its appraisal (the
 *    broker's opinion of value), each net of the cost of selling and the tax;
 *  - K, keeping a building as it stands (its best other plan).
 * It starts iff B >= max(W, S, K), a construction desk will finance the
 * scheme and has room for the name
 * (deskWithRoom) and the sponsor's equity fits what it can deploy
 * (positionOf). Candidates rank by B's surplus over the best alternative per
 * dollar of the firm's equity. It lists a lot iff S > max(B, W), whoever the
 * owner, for one listing term.
 *
 * A building whose best plan is converting the shell to flats (step 6.17)
 * starts the same way, when its mandate converts, the zoning lets it become
 * housing and it beats selling and keeping: the conversion is one of the
 * firm's plans, not a once-a-year look at offices under two-thirds let (the
 * month % 12 == 3 clock, the 0.66 occupancy and the sheet gate are gone).
 *
 * Since step 7 PR 7.15 it starts as many as its development team has places
 * for (devTeam.ts devRoom), for every mind that builds. REMOVED: one start a
 * firm a month and a sheeted firm's jobs cap; the six draws on "starts", the monthly
 * start hazard (0.055 on dirt, 0.12 on a teardown, times style build, the
 * credit index and the scheme's appetite), the concentration fade
 * 1/(1+(share/0.15)^2) — its brake is now the desk's single-name limit and the
 * jobs cap, measured — the site noise, the redevelopment pick, the drawn use
 * and size, and the inline 1.08 x floor area, aum x 0.9 + cash x 5 and $400K /
 * 3% of cash reserve (positionOf's reserve is the firm's own); the land
 * bankers' monthly sale tick with its land >= 70 gate and one lot a month.
 */
const SITE_REVIEW_M = 12; // [S~] the annual business plan
/** The land market's scheme for a lot, as a key: a change is a review event. */
function siteKey(s: GameState, rec: ParcelRecord): string {
  const sc = landRead(rec, s.econ).scheme;
  return sc && sc.psf > 0 ? `${sc.use}|${sc.floors}|${sc.product ?? ""}` : "-";
}
interface SiteStart { bbl: string; rec: ParcelRecord; use: DevUse; plan: DevPlan; redev: boolean; reuse: boolean; rank: number }
function reviewOwnSites(s: GameState, parcels: ParcelTable, r: Rival) {
  if (!r.bbls.length) return;
  const m = mindOf(s, r);
  const busy = new Set((s.cityJobs ?? []).map((j) => j.bbl));
  const listed = new Set(s.listings.map((l) => l.bbl));
  const clears = m.box.plans.includes("redevelop") || m.box.plans.includes("convert");
  // a mandate that repositions reviews every building it owns for it (step 6.19)
  const repos = m.box.plans.includes("reposition");
  type Item = { bbl: string; rec: ParcelRecord; land: boolean; last: number; ev: boolean; key?: string };
  const queue: Item[] = [];
  for (const bbl of r.bbls) {
    if (busy.has(bbl) || listed.has(bbl) || s.developments[bbl] || s.holdings[bbl] || r.works?.[bbl]) continue;
    // a lot folded into somebody's assembled site has no ground of its own: the site is built as one, by its builder
    if (s.merged?.[bbl]) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || !(rec.lotArea > 0)) continue;
    const land = rec.class === "land" || !(rec.bldgArea > 0);
    if (!land && (s.cityGroundLeases?.[bbl] || !(repos || (clears && s.landmarks?.[bbl] === undefined)))) continue;
    const last = r.lastReviewM?.[bbl] ?? r.heldSince?.[bbl] ?? r.bornM ?? 0;
    const key = land ? siteKey(s, rec) : undefined;
    const ev = land && r.siteScheme?.[bbl] !== undefined && r.siteScheme[bbl] !== key;
    if (!ev && s.month - last < SITE_REVIEW_M) continue;
    queue.push({ bbl, rec, land, last, ev, key });
  }
  if (!queue.length) return;
  const nOwn = r.bbls.length;
  const events = queue.filter((q) => q.ev).length;
  queue.sort((a, b) => (a.ev === b.ev ? a.last - b.last || (a.bbl < b.bbl ? -1 : a.bbl > b.bbl ? 1 : 0) : a.ev ? -1 : 1));
  const take = queue.slice(0, events + Math.ceil(nOwn / SITE_REVIEW_M));
  const sells = !r.stressMs && !r.rules?.includes("neverSells");
  const starts: SiteStart[] = [];
  const reposQ: { bbl: string; rec: ParcelRecord; q: number; spend: number; months: number; rank: number }[] = [];
  const was: Record<string, number | undefined> = {};
  for (const it of take) {
    const { bbl, rec } = it;
    was[bbl] = r.lastReviewM?.[bbl];
    (r.lastReviewM ??= {})[bbl] = s.month;
    if (it.key !== undefined) (r.siteScheme ??= {})[bbl] = it.key;
    const own = { owner: true, heldM: deedHeldM(s, r, bbl), endM: deedEndM(s, r, bbl) };
    // a building is valued as it stands in this firm's hands: its grade and
    // condition (deedCondIdx), so work already done is not priced again
    const grade = it.land ? undefined : assetGrade(r, rec);
    const view = it.land ? null : dealView(s, rec, bbl, marketAppraisal(s, rec, bbl, grade, parcels), grade, deedCondIdx(s, r, rec));
    const pv = planValues(s, parcels, r, rec, view, own);
    const net = (px: number) => px - streetSaleCost(px, s) - gainsTaxOn(s, r, bbl, rec, px);
    if (it.land) {
      const B = pv.find((p) => p.plan === "redevelop")?.value ?? 0;
      const W = Math.max(0, bankerHoldValue(s, r, rec, true));
      const keep = Math.max(B, W);
      let S = 0, top = 0;
      if (sells) {
        const round = landBidRound(s, parcels, rec, { bbl, ask: Math.max(1, keep) }, true);
        top = round.bids[0]?.bid ?? 0;
        S = top > 0 ? net(top) : 0;
      }
      if (sells && S > keep) {
        const reserve = Math.round((keep + gainsTaxOn(s, r, bbl, rec, keep) + streetSaleCost(keep, s)) / 1000) * 1000;
        const ask = Math.round(top / 1000) * 1000;
        const whyId = why(s, {
          k: "market.list", a: "rival", aid: r.id, name: r.name, bbl,
          n: { ask, reserve, wait: Math.round(W), build: Math.round(B), top: Math.round(top) },
          t: `${r.name} lists ${rec.address}: a buyer would pay ${money(top)}, more than the ${money(keep)} it is worth to them ${B >= W ? "built on" : "held"}`,
        });
        s.listings.push({
          bbl, ask, reserve, whyId,
          listedM: s.month, expiresM: s.month + LISTING_TERM_M,
          sellerId: r.id, reason: "voluntary",
        });
        listed.add(bbl);
        continue;
      }
      if (!(B > 0) || B < Math.max(W, S)) continue;
      const hbu = landRead(rec, s.econ).scheme;
      if (!hbu || !(hbu.psf > 0)) continue;
      // DIRT BOUGHT ON THE RESIDUAL IS BUILT ON THE RESIDUAL'S SCHEME: use,
      // floors, plate and product from landRead, inside what the plate can
      // physically carry (cityInfillCap) and the use's height cap.
      const use = hbu.use as DevUse;
      let floors = hbu.floors;
      const infill = cityInfillCap(s, parcels, rec, dominantOf(devMix(use)));
      if (floors > infill) floors = infill;
      const cap = MAX_FLOORS_BY_USE[use];
      if (cap !== undefined && floors > cap) floors = cap;
      // THE SCHEME UNDERWRITES when a construction desk will write it: the
      // firm's own test is B at its own margin against waiting and selling,
      // above. The desk's pro forma at the market's required yield is not a
      // second test of the same question (it refused four of five lots the
      // firm's own numbers built, seed 7777, two years): a developer that owns
      // its dirt builds at its own hurdle, as ownerRedevelopment does.
      const uw = underwriteDevelopment(s, parcels, bbl, use, floors, hbu.coverage, undefined, 0.5, undefined, hbu.product);
      if (!uw?.financeable) continue;
      const eq = uw.plan.equity * sponsorShareOf(s, r);
      starts.push({ bbl, rec, use, plan: uw.plan, redev: false, reuse: false, rank: (B - Math.max(W, S)) / Math.max(1, eq) });
      continue;
    }
    const best = pv[0];
    if (!best || (best.plan !== "redevelop" && best.plan !== "convert" && best.plan !== "reposition")) continue;
    // a landmark or a clearing the mandate does not do is not cleared
    if (best.plan !== "reposition" && (!clears || s.landmarks?.[bbl] !== undefined)) continue;
    const K = pv[1]?.value ?? 0;
    const mark = markAsset(s, r, rec).v;
    const S = net(mark);
    if (best.value < Math.max(K, S)) continue;
    if (best.plan === "reposition") {
      // REPOSITIONING (step 6.19): the plan it priced, commissioned — the
      // catch-up and the programmes, paid to the contractors, the grade
      // arriving when the work is done (tickAssetManagement)
      if (!view) continue;
      const w = repositionWork(s, rec, view.condIdx, view.catchUp);
      if (!(w.spend > 0)) continue;
      reposQ.push({ bbl, rec, ...w, rank: (best.value - Math.max(K, S)) / Math.max(1, w.spend) });
      continue;
    }
    if (best.plan === "convert") {
      // CONVERSION (step 6.17): the shell turned into flats on the desk the
      // player's reuse uses, with the shell at its mark as the opportunity
      // cost, where the zoning lets it become housing.
      if (reuseZoneBar(s, parcels, bbl, "multifamily")) continue;
      const plan = planReuseAt(s, parcels, bbl, mark, "multifamily");
      if (!plan) continue;
      const eq = plan.equity * sponsorShareOf(s, r);
      starts.push({ bbl, rec, use: "multifamily", plan, redev: true, reuse: true, rank: (best.value - Math.max(K, S)) / Math.max(1, eq) });
      continue;
    }
    const o = ownerRedevelopment(s, parcels, r, bbl, rec);
    if (!o) continue;
    const eq = o.plan.equity * sponsorShareOf(s, r);
    starts.push({ bbl, rec, use: o.use, plan: o.plan, redev: true, reuse: false, rank: (best.value - Math.max(K, S)) / Math.max(1, eq) });
  }
  // REPOSITIONS, best surplus per dollar of work first, each while the firm
  // can fund it: the cheque within what it can deploy (positionOf) and the
  // account and line able to pay it now. Not a construction job: no desk, no
  // jobs cap. One it cannot fund waits for next month's committee.
  reposQ.sort((a, b) => b.rank - a.rank || (a.bbl < b.bbl ? -1 : 1));
  for (const x of reposQ) {
    const back = () => { if (was[x.bbl] === undefined) delete r.lastReviewM![x.bbl]; else r.lastReviewM![x.bbl] = was[x.bbl]!; };
    if (x.spend > positionOf(s, parcels, r).deployable) { back(); continue; }
    const draw = lineDrawFor(s, parcels, r, x.spend);
    if (r.cash + draw < x.spend) { back(); continue; }
    drawLine(s, r, draw);
    const cost = Math.round(x.spend);
    r.cash -= cost;
    mleg(s, rk(r), "cash", -cost, "capex", "x:contractors");
    r.capexYr = (r.capexYr ?? 0) + cost;
    (r.works ??= {})[x.bbl] = { q: x.q, doneM: s.month + Math.max(1, x.months), cost };
    logFirm(s, r, "build", `Repositioning ${x.rec.address}: ${money(cost)} of work, done ${monthLabel(s.month + Math.max(1, x.months))}`, x.bbl, cost);
  }
  if (!starts.length) return;
  starts.sort((a, b) => b.rank - a.rank || (a.bbl < b.bbl ? -1 : 1));
  // a start it decided on and could not make waits for next month's committee, first in line
  const wait = (x: SiteStart) => {
    if (was[x.bbl] === undefined) delete r.lastReviewM![x.bbl];
    else r.lastReviewM![x.bbl] = was[x.bbl]!;
  };
  // EVERY BUILDING FIRM STARTS BY ITS TEAM (step 7 PR 7.15): as many as its
  // development team has places for (devTeam.ts devRoom), best first, each
  // while it can fund it. It was one start a firm a month and a sheeted
  // firm's jobs cap (paramsOf jobs); a firm whose mind does not build has no
  // team and starts nothing.
  for (const x of starts) {
    // a scheme that beat waiting and selling is in its deal flow, started or not (devTeam.ts pencils12)
    notePencil(s, r, x.bbl);
    if (devRoom(s, r) <= 0) { wait(x); continue; }
    const plan = x.plan;
    // ...its construction lender has a house limit on one name, like every acquisition desk
    if (plan.commitment > 0 && !deskWithRoom(s, r.id, plan.commitment)) { wait(x); continue; }
    // the firm's own share of the equity, with its deal investors signing what
    // they will (dealPartners); a scheme they cannot sign for this year waits
    const deal = dealPartners(s, r, plan.equity, dealPitch(plan));
    const share = deal.g;
    if (plan.equity * share > positionOf(s, parcels, r).deployable) { wait(x); continue; }
    // the first equity draw is due at groundbreak (breakGround); the line covers a thin account
    const need = Math.round(plan.equity * 0.40 * share);
    const draw = lineDrawFor(s, parcels, r, need);
    if (r.cash + draw < need) {
      if (deal.short) { const n0 = Math.round(plan.equity * 0.40 * deal.g0); if (r.cash + lineDrawFor(s, parcels, r, n0) >= n0) poolHeld(s); }
      wait(x); continue;
    }
    drawLine(s, r, draw);
    breakGround(s, parcels, r, x.bbl, x.rec, x.use, plan, x.redev, x.reuse, deal);
    if (x.reuse) observe(s, r, sheetOf(r), ["renovation", "office"], 0.15);
  }
}

/**
 * THE GROUNDBREAK ITSELF, once a firm has decided. Lifted out of
 * `startOwnJob` unchanged so a firm run by an outside AI breaks ground
 * through exactly the same lines — the demolition, the job on the city's
 * books, the delivery queue, the order book netted — rather than a parallel
 * copy. Draws nothing from the RNG.
 */
export function breakGround(
  s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord,
  use: DevUse, plan: DevPlan, redev: boolean,
  /** A conversion of the standing shell (COMPETITORS_PLAN.md #9), not a teardown. */
  reuse = false,
  /** The deal's investors as the firm read them deciding (dealPartners); read here when absent. */
  deal?: JvDeal,
): void {
  const sf = plan.sf;
  const floors = plan.floors;
  const cost = plan.costTotal;
  logFirm(s, r, "build", `Broke ground at ${rec.address}: ${floors} floors of ${use}${reuse ? " (a conversion)" : redev ? " (a teardown)" : ""}`, bbl, cost);
  const dayOneNeed = Math.round(plan.equity * 0.40);
  const lead = dominantOf(devMix(use));
  const months = plan.months;
  const deliverM = s.month + months;
  if (!s.cityJobs) s.cityJobs = [];
  const oldSf = redev ? rec.bldgArea : 0;
  if (redev) {
    // Clear the standing improvement off the map and stock before replacement
    // — same as tickTeardowns; the firm funds the job through cost/equity.
    const oldCls = rec.class as BuiltClass;
    s.built[bbl] = { class: "land" as unknown as BuiltClass, bldgArea: 0, floors: 0, yearBuilt: 0 };
    if ((CITY_STOCK as Record<string, number>)[oldCls] !== undefined) {
      retireStock(s.econ, rec);
    }
    // The plot reads as a site while the job runs either way — the old use's
    // stock is gone and the new one has not delivered, and the mark values
    // what is there. A conversion keeps its shell, so it is not a demolition.
    if (!reuse) s.demolished = (s.demolished ?? 0) + 1;
    recordPropertyEvent(s, bbl, {
      kind: reuse ? "converted" : "demolished",
      sf: oldSf,
      use: oldCls,
      outcome: reuse ? `${r.name} is converting it to ${use}` : `${r.name} cleared for denser ${use}`,
    });
  }
  // A NAMED FIRM BUILDS THE SAME BUILDING THE CITY DOES — shops at grade where
  // the street carries them. Settled here and carried on the job so the
  // pipeline below and the delivery record cannot disagree.
  const prog = plan.mix;
  // First equity draw at groundbreak; the facility carries the rest. Funding
  // the entire sponsor equity out of monthly cash calls is what stalled land-
  // bank jobs with debt still at zero.
  const dayOne = dayOneNeed;
  // The deal's investors sign for their share of the job's equity and write
  // their share of the cheque; the sponsor's own dirt (or the building it is
  // replacing) is its in-kind contribution.
  formJv(s, r, bbl, plan.landBasis, deal ?? dealPartners(s, r, plan.equity, dealPitch(plan)));
  jvFund(s, r, bbl, dayOne);
  r.cash -= dayOne;
  mleg(s, rk(r), "cash", -dayOne, "build", "x:build");
  s.cityJobs.push({
    bbl, use, sf, floors, startM: s.month, deliverM, mix: prog,
    firmId: r.id, cost, spent: dayOne,
    // the desk's advance plus its interest reserve; the rest of the equity is
    // the firm's, drawn as the work goes in (see claimJob)
    equityLeft: Math.max(0, Math.round(plan.equity) - dayOne), debt: 0,
    commitment: Math.round(cost * Math.max(0, plan.ltc) * 1.12),
    ratePct: plan.ratePct,
    lender: plan.lender,
    ...(plan.product ? { product: plan.product.key, ...(plan.product.draw !== undefined ? { draw: plan.product.draw } : {}) } : {}),
  });
  noteRecordPlan(s, parcels, bbl, lead, sf, floors, r.name);
  // Into the one delivery queue the day the hole is dug, exactly like the city.
  const rivalProgramme = programmeSf(rentableFromSpec(sf, floors), prog);
  queueSupplyProject(s, {
    bbl,
    source: "rival",
    deliverM,
    sfByUse: rivalProgramme,
  });
  poachForBuildToSuit(s, parcels, r, rec, lead, sf, deliverM);
  s.news.unshift({
    q: s.month, kind: "event",
    text: reuse
      ? `${r.name} is converting ${rec.address} — ${(oldSf / 1000).toFixed(0)}k sf of obsolete ${rec.class} to ${(sf / 1000).toFixed(0)}k sf of ${use}.`
      : redev
      ? `${r.name} is tearing down ${rec.address} for ${(sf / 1000).toFixed(0)}k sf of ${use} `
        + `(was ${(oldSf / 1000).toFixed(0)}k).`
      : `${r.name} is building on their own land at ${rec.address} — ${(sf / 1000).toFixed(0)}k sf of ${use}, `
        + `$${(cost / 1e6).toFixed(1)}M.`,
  });
}

// ---------------------------------------------------------------- the cliff
//
// A NON-RECOURSE MORTGAGE DOES NOT ACCELERATE BECAUSE A VALUER MARKED THE
// BUILDING DOWN.
//
// What this file used to do instead: `stressed = ltvNow > maxLtv + 0.05`, and
// thirty months later the firm was dead. That is a mark-to-market solvency
// test, and no commercial mortgage in the world contains one. A borrower who
// makes every payment on time does not default because an appraiser's opinion
// of the collateral changed, and a lender who accelerated on that basis would
// be sued and would lose. Measured on the old test over four fifty-year runs:
// 89 of 162 firms died, the median one aged 13.8 years, and the constant cohort
// of the dying was HEALTHY five years out at 0.39 leverage with nine buildings
// and money in the bank. What killed them was the city's own repricing — a
// fixed basket of the same buildings at the same grade fell 44% across the same
// window, which is the market, not the borrower.
//
// Leverage still has to bite, or the whole business becomes safe. It bites in
// life at the REFINANCING CLIFF, which is a DATE and not a running appraisal:
// the balloon lands, the new loan is sized against today's value and today's
// lender appetite, and a sponsor who cannot cover the gap between the old
// balance and the new proceeds has to find the difference or give the building
// up. CLAUDE.md names it in the list of things that make this business hard.
//
// WHAT MATURITY MACHINERY THE STREET HAD: none. `r.debt` is a single number
// with an amortisation share and no term at all, so nothing on this street has
// ever come due. This is the smallest honest version of one.

// THE LADDER IS DERIVED, NOT STORED, and this is the reason why.
//
// A rival deliberately carries no per-asset loan record — see the header of
// this file — and inventing one would mean two numbers that both claim to be
// what the firm owes. But an origination date is already known: `heldSince`
// records the month each deed arrived, and a mortgage is written at the
// closing. So a firm's balloons are its acquisition dates plus a term, which
// gives a real, staggered ladder for nothing and cannot drift away from the
// book.
//
// The three desks that write term paper on standing income property in this
// town are the hometown bank, the regional and the conduit; the terms come
// from their own sheets rather than being restated here. Which of the three
// wrote any particular file is not recorded anywhere in this engine, so it is
// drawn deterministically per building — stable across a save, staggered
// across a book, and honest about being an allocation rather than a fact.
function hash32(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * WHEN THE EXTENDED PAPER ON THIS BUILDING COMES BACK.
 *
 * An extension has to be REMEMBERED or it buys a full term instead of two
 * years — that is the whole of F2 — and remembering it needs one number per
 * building on the firm. That number lives in `Rival.extendedTo`, keyed by BBL.
 *
 * IT USED TO LIVE INSIDE `heldSince` UNDER AN `ext|` PREFIX, and the note in
 * types.ts records what that cost: the sweep test scanned the map for any
 * prefixed key, and a record for a building the firm had since sold went on
 * suppressing its distributions with nothing behind it. Both halves of that
 * are fixed — the record has its own map, and the reader below derives the
 * sweep from what the firm actually OWNS, so a record that outlives its
 * building cannot be load-bearing even if some path forgets to clear it.
 *
 * The record also carries the "nobody extends twice" rule the player already
 * lives under (`workout.requestForbearance`: asks >= 1): once an entry exists
 * for a building it is never cleared while the paper is outstanding, so the
 * desk that already extended is not asked again. It is cleared when the balloon
 * is finally resolved — paid, called, or handed back — because that is new
 * paper and a new file.
 */
const extendedTo = (r: Rival, bbl: string): number | undefined => r.extendedTo?.[bbl];
const setExtended = (r: Rival, bbl: string, m: number) => { (r.extendedTo ??= {})[bbl] = m; };
const clearExtended = (r: Rival, bbl: string) => { if (r.extendedTo) delete r.extendedTo[bbl]; if (r.balloonSale) delete r.balloonSale[bbl]; };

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
export function forgetDeed(r: Rival, bbl: string) {
  // A deed that leaves without a sale paying the investors (foreclosure, a
  // deed in lieu, a receiver) takes their equity with it. The sale paths
  // settle them first — see takeJv.
  if (r.jvs) delete r.jvs[bbl];
  if (r.heldSince) delete r.heldSince[bbl];
  if (r.extendedTo) delete r.extendedTo[bbl];
  if (r.deliveredM) delete r.deliveredM[bbl];
  if (r.deedFundM) delete r.deedFundM[bbl];
  if (r.lastReviewM) delete r.lastReviewM[bbl];
  if (r.siteScheme) delete r.siteScheme[bbl];
  if (r.cond) delete r.cond[bbl];
  if (r.works) delete r.works[bbl];
}

/**
 * A PLAYER DEED EXTINGUISHES EVERY STREET CLAIM.
 *
 * Legitimate settlement code pays the actual seller before calling this. This
 * is the title-office backstop: if an earlier path left a stale duplicate in a
 * second rival's book, recording the player's deed removes that impossible
 * claim rather than letting two firms finance and sell the same property.
 */
export function clearRivalClaims(s: GameState, bbl: string): void {
  for (const r of s.rivals ?? []) {
    if (!r.bbls.includes(bbl)) continue;
    r.bbls = r.bbls.filter((b) => b !== bbl);
    forgetDeed(r, bbl);
  }
}

/**
 * IS THIS FIRM'S CASH FLOW SWEPT — derived from the book, not from the file
 * drawer. A desk that re-papers a maturity takes the cash flow with it and the
 * borrower stops paying his partners until the file is closed; the question is
 * therefore whether any building the firm STILL OWNS is under extended paper.
 * Asking the record map instead let a ghost freeze a firm's distributions for
 * the rest of the century.
 */
function sweptNow(r: Rival): boolean {
  if (!r.extendedTo) return false;
  for (const bbl of r.bbls) if (r.extendedTo[bbl] !== undefined) return true;
  return false;
}

/**
 * ...AND THE DRAWER IS TIDIED ANYWAY, because a map that only grows is a save
 * file that only grows, and because a firm that owes nothing has no outstanding
 * paper by definition — no balloon will ever come back to close those files, so
 * nothing else would.
 */
function pruneExtensions(r: Rival) {
  if (!r.extendedTo) return;
  if (r.debt <= 0) { delete r.extendedTo; return; }
  const own = new Set(r.bbls);
  for (const bbl of Object.keys(r.extendedTo)) if (!own.has(bbl)) delete r.extendedTo[bbl];
  if (!Object.keys(r.extendedTo).length) delete r.extendedTo;
}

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
export function lineRoom(s: GameState, r: Rival, aum: number, noiYr: number, landV: number): number {
  // the opening's desks read their whole book (rivalDebt.ts deskRoom): asked fresh
  if (s.month === 0) return lineRoomNow(s, r, aum, noiYr, landV);
  // the key is written into one scratch list and copied only when it is kept
  const k = LINE_KEY;
  k.length = 0;
  k.push(s.month, aum, noiYr, landV, ltvCeiling(s, r), r.cash, r.debt);
  lineDeskInputs(s, r, k);
  streetInputs(s, k);
  let mm = LINE_ROOM.get(s);
  if (!mm) LINE_ROOM.set(s, (mm = new Map()));
  const hit = mm.get(r.id);
  if (hit && sameKey(hit.k, k)) {
    memoCheck.hits++;
    if (memoCheck.on) {
      // worked out again with no memo under it either (types.ts memoCheck.fresh)
      memoCheck.fresh = true;
      let v: number;
      try { v = lineRoomNow(s, r, aum, noiYr, landV); } finally { memoCheck.fresh = false; }
      if (!Object.is(v, hit.v)) {
        // which key missed an input: this one, or the street quote's under it
        const game = lineRoomNow(s, r, aum, noiYr, landV);
        throw new Error(`MEMO_CHECK lineRoom ${r.id} month ${s.month}: remembered ${hit.v}, worked out ${v}${Object.is(game, hit.v) ? " (the street's quote memo gave the remembered one)" : ""}`);
      }
    }
    return hit.v;
  }
  memoCheck.misses++;
  const key = k.slice();
  const v = lineRoomNow(s, r, aum, noiYr, landV);
  mm.set(r.id, { k: key, v });
  return v;
}
/**
 * THE LINE'S ROOM, REMEMBERED FOR THE MONTH ON EVERYTHING IT READS
 * (competitor rebuild step 6.01, perf). Every bid round asks every firm in the
 * room for its line (propmarket.ts affordable), and the answer moves only when
 * the firm's books, its bank or the street's terms do: the asking was 7.7% of
 * a month (COMPETITORS_STEP6_FIRM_MONTH.md section 0), and 90% of the asks
 * have a key seen before that month (seeds 550991 and 12007, months 1-36:
 * 327,716 of 363,672). The key is every number the arithmetic below reads:
 * the call's own, the firm's cash and debt, its covenant (paramsOf), its
 * bank's reads (rivalDebt.ts lineDeskInputs) and the street's (debt.ts
 * streetInputs). A firm whose key moved is asked fresh. Dropped as the month closes
 * (forgetRivalViews). test/memo-purity.mjs MEMO_CHECK=1 works every hit out
 * again, the street's quotes too, and fails on any difference (types.ts
 * memoCheck).
 */
const LINE_ROOM = new WeakMap<GameState, Map<string, { k: unknown[]; v: number }>>();
const LINE_KEY: unknown[] = [];
function lineRoomNow(s: GameState, r: Rival, aum: number, noiYr: number, landV: number): number {
  // the walls are its mandate's ceiling (step 6.13): the LPA's cap, with no cushion under it
  const ceiling = ltvCeiling(s, r);
  // GROSS ASSETS THE PLAYER'S WAY (credit.ts lineBase): the book at its mark,
  // plus construction in progress at money sunk — the work in place on the
  // firm's own jobs, whose construction balances are already in r.debt
  // (rivalDebt.ts syncDebt) while the site is marked as dirt — plus cash net
  // of what is drawn on the line.
  let wip = 0;
  for (const j of s.cityJobs ?? []) if (j.firmId === r.id) wip += Math.max(0, j.spent ?? 0);
  const gav = aum + wip + Math.max(0, r.cash - (r.lineBal ?? 0));
  const covenant = Math.round(Math.min(ceiling * aum, LOC_LTV * gav));
  // A BORROWING BASE ADVANCES AGAINST EACH KIND OF COLLATERAL ON ITS OWN
  // TERMS. Asking the income desks to underwrite a book with a land bank in it
  // charges the dirt with a coverage test it can never pass and reads the whole
  // firm as insolvent: measured before this split, 26 of 28 developers on the
  // street died across six unplayed centuries, because a developer's book is
  // exactly the book this gets wrong. So the income property is sized at the
  // income desks and the dirt at the land loan — half leverage, short, recourse
  // — which is the same two-way split `streetRefiProceeds` already makes when
  // it is handed a site.
  const income = Math.max(0, aum - landV);
  const market = streetRefiProceeds(s, income, noiYr, ceiling).principal
    + (landV > 0 ? streetRefiProceeds(s, landV, 0, ceiling).principal : 0);
  // ...AND THE BANK BEHIND THE LINE HAS A LEGAL LENDING LIMIT (2026-11-06).
  // A revolver is a loan to one borrower like any other, so it counts toward
  // the bank's single-name limit (nameLimit: 15% of capital for a bank). The
  // line used to be sized on the firm's covenants alone and the bank's
  // capital never entered it: measured (seed 22, year 53), Ashcombe Estate
  // owed First Harbor $416.5M on its line against $170.5M of bank capital,
  // and its failure took the bank down with two other firms behind it.
  const bank = lineBankOf(s, r);
  const bankRoom = bank ? Math.max(0, deskRoom(s, bank, r.id)) : 0;
  return Math.min(Math.min(covenant, market) - r.debt, bankRoom);
}

/** What the investor base could be asked for today — WITHOUT asking. */
function recallable(r: Rival): number {
  // Uncalled commitments first — money the LPs already signed for. Recalled
  // distributions second, at the style's clause. The opening roster carries no
  // uncalled tranche (their vehicles are fully invested; that is what makes
  // them the incumbents), so for them this is exactly the old expression.
  // ...but only RECENT distributions. A recallable-distribution clause reaches
  // back over a window (typically the last two to three years of returned
  // capital), not over every dollar the vehicle has ever paid out: measured,
  // small firms carried $15-27M of lifetime distributions against $1-3M of
  // equity, a recall well several times the firm, and capital calls cured
  // 60-75% of every month in arrears. `distRecent` decays with a two-year
  // memory; old saves start with none.
  return Math.floor((r.uncalled ?? 0) + Math.max(0, Math.min(r.distributed ?? 0, r.distRecent ?? 0)) * RECALL[r.style]);
}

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
function deskFor(s: GameState, r: Rival, bbl: string): string {
  const row = rowOn(s, r, bbl);
  if (row && !row.heldBy) return row.lender;
  const live = (s.lenders ?? []).filter((l) => l.failedM === undefined);
  if (!live.length) return CONSTRUCTION_LENDER;
  const books = live.reduce((a, l) => a + l.book, 0);
  if (books <= 0) return live[0].name;
  let t = ((hash32(r.id + "@" + bbl) % 100_000) / 100_000) * books;
  for (const l of live) { t -= l.book; if (t <= 0) return l.name; }
  return live[live.length - 1].name;
}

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
export function receiverDeskFor(s: GameState, parcels: ParcelTable, r: Rival): { desk: string; owed: number } {
  const by: Record<string, number> = {};
  let book = 0, best = "", bestV = -1;
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const v = assetValue(rec, s.econ, initialCondition(rec));
    by[deskFor(s, r, bbl)] = (by[deskFor(s, r, bbl)] ?? 0) + v;
    book += v;
  }
  for (const [name, v] of Object.entries(by)) if (v > bestV) { bestV = v; best = name; }
  return { desk: best, owed: Math.max(0, r.debt) };
}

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
 * The share is a fact about the VEHICLE, not a dial. At the top are the ones
 * with a standing pool and a partnership agreement that lets them recall it —
 * committed funds and family capital. At the bottom are the ones with no
 * vehicle at all: a merchant builder syndicates each job and dissolves it at
 * the sale, so there is no fund to call.
 *
 * Uncalled commitments live on `Rival.uncalled` and are drawn through
 * `callCapital` before recalled distributions.
 */
const RECALL: Record<RivalStyle, number> = {
  // it is their own money and always was; the point of the vehicle is to never
  // be a forced seller
  family: 1.0, owneruser: 1.0,
  // offshore capital defending a trophy: it comes, and it comes slowly
  foreign: 0.9,
  // closed-end funds with the recall clause written into the LPA
  opportunistic: 0.8, pe: 0.8, vulture: 0.75,
  // an open-ended institutional vehicle goes back to a board, which protects an
  // existing position but wants a paper on it first
  core: 0.7,
  // a listed company issues equity, which it can always do, never wants to, and
  // is punished for
  reit: 0.6,
  // a deal-by-deal sponsor rings the investors who happen to be in THAT deal,
  // and there is no fund behind them
  developer: 0.45,
  // built to sell: the investors were cashed out at the last delivery and the
  // partnership was wound up with them
  merchant: 0.25,
  // the partners are the principal and his brother-in-law
  slumlord: 0.2,
};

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
function callCapital(s: GameState, r: Rival, want: number): number {
  if (want <= 0) return 0;
  const got = Math.min(Math.round(want), recallable(r));
  if (got < 100_000) return 0;   // nobody convenes a partnership for pocket money
  r.cash += got;
  mleg(s, rk(r), "cash", got, "call", "x:lp");
  // UNCALLED COMMITMENTS GO FIRST — calling capital the LPs signed for is a
  // capital call; clawing back money already distributed is a lawyer's letter,
  // and no GP sends the letter while the commitment line is open.
  const fromUncalled = Math.min(got, r.uncalled ?? 0);
  if (fromUncalled > 0) { mleg(s, rk(r), "uncalled", Math.round((r.uncalled ?? 0) - fromUncalled) - (r.uncalled ?? 0), "call", "x:lp"); r.uncalled = Math.round((r.uncalled ?? 0) - fromUncalled); }
  const rest = got - fromUncalled;
  // The clawback goes back where it came from. `distributed` becomes cash NET
  // returned to the partners, which is what it should always have meant, and
  // the well cannot be drawn twice.
  if (rest > 0) {
    r.distributed = Math.round((r.distributed ?? 0) - rest);
    r.distRecent = Math.max(0, Math.round((r.distRecent ?? 0) - rest));
  }
  return got;
}

/**
 * SELL THE ONE THAT COVERS THE HOLE, not a building drawn out of a hat.
 *
 * The old stress path picked `r.bbls[floor(rng * length)]` — a random asset,
 * every other month, at a receiver's discount, forever. A sponsor working out
 * of trouble does the opposite: he sells the SMALLEST thing that raises what
 * he needs, because everything he sells is a building he wanted to keep and
 * the core of the book is the reason the vehicle exists. Only when nothing on
 * the list covers it does he put up the biggest one.
 *
 * The price band is unchanged — a seller with a deadline gets a seller's price
 * — because the fault here was never what these buildings fetched, it was
 * which one went and how often.
 *
 * AND WHAT "RAISES WHAT HE NEEDS" MEANS IS WHAT THE CLOSING PAYS.
 *
 * The decision used to read `price * (1 - leverage)` and the settlement paid
 * `price - debt released - capital gains tax`, and the comment above the line
 * claimed the two agreed. They did not: over 1,385 forced sales across six
 * unplayed centuries the decision underwrote $5,092.8M of proceeds against
 * $3,385.3M actually received — 50% high, the whole difference being the tax —
 * and 224 of the 843 sales that were chosen BECAUSE they covered the hole
 * settled short of it, so the firm sold a building it wanted to keep and was
 * still short the following month. There is now one expression for what a
 * disposal nets and both ends read it.
 *
 * A CONSEQUENCE WORTH SAYING OUT LOUD: at high leverage and a low basis the
 * answer is NEGATIVE. Eighty cents of the price goes to the lender and a
 * quarter of the gain goes to the revenue, and the sponsor writes a cheque at
 * his own closing. That is a real position — it is why over-levered owners of
 * long-held property are frozen rather than merely poor — and a sale that
 * raises nothing is not a way out of a cash squeeze, so this refuses to make
 * it. The ladder above then does the thing that IS available: hand the keys
 * back, which costs no cash and takes the loan with it.
 */

/**
 * A SHORT SALE, WITH THE LENDER'S CONSENT (owner, 2026-12-01: "finish the
 * short sales"). A firm whose building no longer covers its loan cannot raise
 * cash by selling it, but it can stop the bleeding: the sale retires the loan,
 * its interest and the building's running loss, and on non-recourse paper the
 * shortfall is the lender's (rivalDebt.ts settleSale). The lender consents
 * when the room pays more than it would net by foreclosing (propmarket.ts
 * shortSaleFloor) — so the deed goes on the tape at that floor, marked as the
 * motivated sale it is. Returns whether it listed. `only` restricts it to one
 * deed (a balloon that has come due).
 */
function listShortSale(s: GameState, parcels: ParcelTable, r: Rival, only?: string): boolean {
  let pick: { bbl: string; rec: ParcelRecord; v: number; floor: number; carry: number } | null = null;
  for (const bbl of only ? [only] : r.bbls) {
    if (s.holdings[bbl] || s.listings.some((l) => l.bbl === bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const row = rowOn(s, r, bbl);
    if (!row) continue;
    const { v, noi } = markAsset(s, r, rec, true);
    const floor = shortSaleFloor(s, r, rec, bbl, v, noi);
    if (floor === undefined) continue;
    // the room must clear the lender's floor, or the lender forecloses instead
    if (forcedSalePrice(s, parcels, rec, bbl, v) < floor) continue;
    // the building that bleeds most: its income less the interest on its loan
    const carry = noi - row.balance * (row.ratePct ?? 0) / 100;
    if (!pick || carry < pick.carry) pick = { bbl, rec, v, floor, carry };
  }
  if (!pick) return false;
  const round = (x: number) => Math.round(Math.max(0, x) / 1000) * 1000;
  s.listings.push({
    bbl: pick.bbl, ask: round(Math.max(pick.floor, pick.v)), reserve: round(pick.floor),
    listedM: s.month, expiresM: s.month + 8, sellerId: r.id, reason: "deleverage", distress: true,
  });
  s.news.unshift({
    q: s.month, kind: "deal", bbl: pick.bbl,
    text: `${r.name} lists ${pick.rec.address} as a short sale — the loan is more than the building is worth, and its lender will take ${money(round(pick.floor))} rather than foreclose.`,
  });
  return true;
}

export function marketAssetToRaise(s: GameState, parcels: ParcelTable, r: Rival, need: number): boolean {
  // Selling under duress gives away how much pain the firm will take.
  observe(s, r, sheetOf(r), ["panic"], 0.5);
  // No local leverage figure here on purpose: the debt a sale retires is
  // `debtReleasedOnSale`'s answer and nobody else's. A second copy is how the
  // decision and the closing came to disagree on 134 of 135 sales.
  let pick: { bbl: string; rec: ParcelRecord; o: DuressOffer; net: number } | null = null;
  let biggest: { bbl: string; rec: ParcelRecord; o: DuressOffer; net: number } | null = null;
  const weighed: { bbl: string; rec: ParcelRecord; o: DuressOffer; net: number }[] | undefined = duressProbe.weighed ? [] : undefined;
  for (const bbl of r.bbls) {
    if (s.holdings[bbl] || s.listings.some((l) => l.bbl === bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    // What the sale actually puts in the account: the price, less the debt it
    // retires, less the tax on the gain. Both legs CALL the functions the
    // closing calls rather than restating them.
    //
    // The debt leg was `px * (1 - lev)`, which re-derives what
    // `debtReleasedOnSale` decides and gets it wrong twice: it drops that
    // function's `Math.min(r.debt, ...)` cap, so a firm whose debt is smaller
    // than its implied share appears to net less than it will, and it reads a
    // `lev` that is already months stale by settlement. Measured over 135
    // forced sales, 134 of them disagreed with the closing by more than $1,000
    // and the sponsor UNDER-wrote disposals by 56% — so `sell.net <= 0` refused
    // sales that would in fact have covered the hole and the ladder fell
    // through to handing back keys.
    //
    // This is the third kind of fake number twice over: one quantity with two
    // answers, and a header claiming "there is now one expression for what a
    // disposal nets and both ends read it" while two expressions stood. The
    // agreement it reported (+0.01% over 291 sales) was the formula compared
    // against itself — a test that cannot fail.
    //
    // AND THE PRICE IS THE ONE THE LISTING WILL ASK (2026-12-04): the sale on
    // the route it would really take (duressOffer) — the call at its private
    // ask, the room's bid, or the tape at the deed's value when nobody bids —
    // and the listing below is put up on that same offer. It read the room's
    // bid alone, which is 0 when the town's other buyers are under stress
    // themselves, so every sale netted less than nothing and was refused
    // while the call that listUnderDuress would have made was never asked.
    const o = duressOffer(s, parcels, r, bbl, rec);
    const net = disposalNet(s, r, bbl, rec, o.price);
    weighed?.push({ bbl, rec, o, net });
    if (!biggest || net > biggest.net) biggest = { bbl, rec, o, net };
    if (net >= need && (!pick || net < pick.net)) pick = { bbl, rec, o, net };
  }
  const sell = pick ?? biggest;
  // A closing the sponsor has to fund is not a source of cash. See the header.
  const listed = !!sell && sell.net > 0;
  if (weighed) duressProbe.weighed?.(r, weighed, listed ? sell!.bbl : undefined);
  if (!listed) return false;
  listUnderDuress(s, parcels, r, sell!.bbl, sell!.rec, sell!.o);
  return true;
}

/**
 * WHETHER A FIRM UNDER PRESSURE RINGS YOU FIRST, AND AT WHAT. listUnderDuress
 * acts on this and test/competitors.mjs checks it, so the decision and the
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
  why?: "no standing" | "insulted" | "never sells to you" | "the room pays more" | "brokers off";
  /** the route the sale takes: it rings you ("call"), lists at the room's bid ("room"), or, nobody bidding, lists at the deed's value ("tape") */
  route: "call" | "room" | "tape";
  /** what the sale would fetch on that route, which is what its listing asks: quietAsk, the room's bid, or the deed's value */
  price: number;
}
export function duressOffer(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord): DuressOffer {
  // the deed that conveys is the canonical record, not the firm's copy of it
  const sellRec = resolveRec(parcels, s, bbl) ?? rec;
  const deed = conveyedDeed(s, sellRec, bbl, true, assetGrade(r, sellRec));
  // priced on the deed as disclosed, which is what the buyer's appraisal
  // reads (asIfOwned over the listing's roll): the pricing vessel's space
  // blocks are not part of the disclosure, and they alone put it 16% over
  const v = holdingValue(sellRec, s.econ, { ...deed.vessel, blocks: undefined } as typeof deed.vessel, s.month);
  const t = s.street?.[r.id];
  const credible = Object.keys(s.holdings).length > 0 || !!t?.deals;
  const heard = forcedSalePrice(s, parcels, sellRec, bbl, v);
  const lev = (r.aum ?? 0) > 0 ? r.debt / r.aum! : 1;
  const desperate = Math.max(0, Math.min(1, (r.stressMs ?? 0) / 8 + Math.max(0, lev - ltvCeiling(s, r)) * 2));
  const quietAsk = Math.round(v * (0.95 - 0.20 * desperate) / 1000) * 1000;
  const why: DuressOffer["why"] = !credible ? "no standing"
    : t?.insults ? "insulted"
    : r.rules?.includes("neverSellsToPlayer") ? "never sells to you"
    : !(quietAsk >= heard) ? "the room pays more"
    : s.brokersOff ? "brokers off"
    : undefined;
  const rings = why === undefined;
  const route: DuressOffer["route"] = rings ? "call" : heard > 0 ? "room" : "tape";
  const price = rings ? quietAsk : Math.round((heard > 0 ? heard : v) / 1000) * 1000;
  return { rec: sellRec, deed, v, heard, desperate, quietAsk, credible, rings, ...(why ? { why } : {}), route, price };
}

/**
 * TEST HOOKS (test/competitors.mjs, test/empty-room.mjs): each ring decision
 * as listUnderDuress took it, with the listing it put up (`seen`), and each
 * building marketAssetToRaise weighed, with the offer and what the sale would
 * net (`weighed`, and the one it listed), so a check reads the decision the
 * firm acted on rather than re-deriving it after the month has moved on. Off
 * in the game: one branch on each, and they touch no number the game reads.
 */
export const duressProbe: {
  seen?: (r: Rival, o: DuressOffer, li: Listing) => void;
  weighed?: (r: Rival, c: { bbl: string; rec: ParcelRecord; o: DuressOffer; net: number }[], listed?: string) => void;
} = {};

/**
 * WHAT SELLING THE BUILDING WOULD LEAVE TO PAY ITS LOAN: the price on the
 * route the sale would take (duressOffer) less the cost of selling
 * (streetSaleCost). A loan at or over it is under water (deedInLieu).
 */
export function routeSaleNet(o: Pick<DuressOffer, "price">, s: GameState): number {
  return o.price - streetSaleCost(o.price, s);
}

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
export function duressReserve(s: GameState, r: Rival, bbl: string, price: number, rec?: ParcelRecord | null): number {
  let hi = Math.ceil(Math.max(0, price) / 1000);
  if (!(disposalNet(s, r, bbl, rec, hi * 1000) > 0)) return hi * 1000;
  // what a sale nets rises with its price (disposalNet: nothing until the
  // debt it retires is paid, then the price less the tax and the selling
  // cost), so the least price that nets cash is found by halving
  let lo = 0;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (disposalNet(s, r, bbl, rec, mid * 1000) > 0) hi = mid; else lo = mid;
  }
  return hi * 1000;
}

/** Put one named building on the tape at a motivated seller's price — or ring you with it first (duressOffer). `o` is the offer a caller already weighed the sale on. */
export function listUnderDuress(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, rec: ParcelRecord, o: DuressOffer = duressOffer(s, parcels, r, bbl, rec)) {
  const { deed, v, desperate } = o;
  const sell = { bbl, rec: o.rec };
  const disclosed = { cond: deed.vessel.condition, condIdx: deed.vessel.condIdx, roll: deed.vessel.tenants, resRentPsf: deed.vessel.resRentPsf,
    ...(deed.vessel.occ !== undefined ? { occ: deed.vessel.occ } : {}) };
  // THE LEAST IT TAKES IS WHAT RAISES IT CASH (duressReserve): the sale was
  // weighed at `o.price`, and a bid under this floor would have it fund its
  // own closing. On the call the tape's own floor on the ask (listingReserve)
  // stands unless this is higher.
  const floor = duressReserve(s, r, bbl, o.price, rec);
  if (o.rings) {
    const ask = o.price;
    r.dumped = (r.dumped ?? 0) + 1;
    const li: Listing = {
      bbl: sell.bbl, ask, listedM: s.month, expiresM: s.month + 8, distress: true, sellerId: r.id, ...disclosed,
      askFactor: 0.95 - 0.20 * desperate,
      earlyUntilM: s.month + 2, quietFrom: r.name,
      ...(floor > listingReserve({ ask, distress: true }) ? { reserve: floor } : {}),
    };
    s.listings.push(li);
    duressProbe.seen?.(r, o, li);
    logFirm(s, r, "event", `Under pressure — offered ${sell.rec.address} to you privately`, sell.bbl, ask);
    s.news.unshift({
      q: s.month, kind: "deal", bbl: sell.bbl,
      text: `Off-market offer · ${sell.rec.address} · ${r.name} · ${money(ask)}, `
        + `${Math.round((1 - ask / Math.max(1, v)) * 100)}% under appraisal. `
        + `Exclusive for two months. `
        + (desperate > 0.6 ? `Seller is distressed.` : `Seller needs liquidity.`),
    });
    return true;
  }
  // PRICED TO MOVE: at what its broker says the room would pay today (the
  // best named bid on a distress listing — propmarket.ts forcedSalePrice), or
  // at the deed's appraisal when nobody would bid (duressOffer's price on the
  // "room" or "tape" route); and it takes any bid that raises it cash — at or
  // over `floor` (duressReserve). It took any bid at all (reserve 0).
  const px = o.price;
  r.dumped = (r.dumped ?? 0) + 1;
  // The deed stays with them until somebody buys it — a firm selling under
  // pressure is still the owner, and that is the whole point of the trade.
  const li: Listing = { bbl: sell.bbl, ask: px, reserve: floor, listedM: s.month, expiresM: s.month + 8, distress: true, sellerId: r.id, ...disclosed };
  s.listings.push(li);
  duressProbe.seen?.(r, o, li);
  logFirm(s, r, "event", `Short of cash — listed ${sell.rec.address} under appraisal`, sell.bbl, px);
  // A FIRM SELLING UNDER PRESSURE IS ALWAYS RECORDED, AND INTERRUPTS WHEN IT IS
  // ABOUT YOU. This had no gate at all — every distress listing in the city
  // filed as an `event`, 0.81 a year, most of them buildings the player had
  // never looked at. The trade still goes on the tape, because a receiver's
  // book is exactly where the buying is; it goes to the badge when the firm is
  // one you have dealt with, or the building is on a block you own on.
  const yourStreet = Object.keys(s.holdings).some((b) => parcels[b]?.block === sell.rec.block);
  const known = !!s.street?.[r.id]?.deals;
  s.news.unshift({
    q: s.month, kind: (yourStreet || known) ? "event" : "info",
    text: (r.dumped ?? 1) <= 1
      ? `Listed · ${sell.rec.address} · ${r.name} · ${money(px)}, ${Math.round((1 - px / Math.max(1, v)) * 100)}% under appraisal. Seller short of cash.`
      : `Listed · ${sell.rec.address} · ${r.name} · ${money(px)}. Their ${r.dumped === 2 ? "second" : r.dumped === 3 ? "third" : `${r.dumped}th`} forced listing this cycle.`,
  });
}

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
function reoWindow(s: GameState, lender: string): number {
  void rrange(s, 6, 12, "rivals");   // the old window's draw, kept so the stream does not re-roll
  return reoTerm(s, lender);
}
/** The REO window itself, with no draw: a listing term, stretched by how little the desk is pressed (reoWindow; the receiver's pace, step 6.23). */
function reoTerm(s: GameState, lender: string): number {
  return Math.round(LISTING_TERM_M * (2 - lenderPressure(lenderByName(s, lender))));
}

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
function deedInLieu(s: GameState, parcels: ParcelTable, r: Rival, why: string, only?: string): boolean {
  let worst: { bbl: string; rec: ParcelRecord; v: number; ratio: number } | null = null;
  let fore: { bbl: string; rec: ParcelRecord; v: number; ratio: number; cov: number } | null = null;
  // A MATURITY DEFAULT HANDS BACK THE BUILDING THAT DEFAULTED. The desk that
  // will not renew a loan takes THAT deed; giving it the firm's least-liked
  // building instead left the matured note outstanding and handed an unrelated
  // lender a building it never asked for. `only` names it; a firm-wide
  // squeeze (no single loan at issue) still picks the weakest.
  for (const bbl of only ? [only] : r.bbls) {
    if (s.holdings[bbl]) continue;
    // NOT A BUILDING ITS OWNER IS SELLING (2026-12-04). Its sale pays the loan
    // (the listing's reserve clears it: duressReserve, sellerTerms) or its
    // lender agreed to take less (listShortSale), so the desk waits for the
    // marketing period, as the desk on a balloon does (tickMaturities). The
    // squeeze took it anyway and pulled the listing: on seed 12007, 15 of the
    // 19 buildings a firm had just rung you with went to the foreclosure rung
    // below inside their two-month window. A listing runs out (expiresM), and
    // a maturity default (`only`) still takes the deed whose loan came due.
    if (!only && s.listings.some((l) => l.bbl === bbl && l.sellerId === r.id)) continue;
    // Only a building with a mortgage on it can be handed to a lender.
    const row = rowOn(s, r, bbl);
    if (!row || row.heldBy || !(row.balance > 0)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const { v, noi } = markAsset(s, r, rec, true);   // a deal: a fresh appraisal
    if (v <= 0) continue;
    // ONLY A BUILDING UNDER WATER GOES BACK. A squeezed sponsor hands the keys
    // over on a loan a forced sale would not cover; on one it would, the sale
    // is worth more to him than the keys (in a foreclosure the surplus is the
    // borrower's anyway), and that building is marketAssetToRaise's job. The
    // squeeze path used to hand back the building the desks liked least
    // whether or not it had equity in it — 20 of 27 handbacks in a thirty-
    // year playthrough read "the $0 it is short is the bank's problem".
    // WHAT A SALE WOULD FETCH IS THE SALE ON ITS ROUTE (2026-12-04,
    // duressOffer): the room's bid, the call to a buyer it can name, or the
    // tape at the deed's value — less the cost of selling, which is what is
    // left to pay the loan (routeSaleNet). It read the room's bid alone, and
    // an empty room is 0: seed 12007's squeeze handed back 127 buildings in 24
    // months whose loans were a median 50% of the deed's value.
    const ratio = streetRefiProceeds(s, v, noi, ltvCeiling(s, r)).principal / v;
    if (!only && row.balance < routeSaleNet(duressOffer(s, parcels, r, bbl, rec), s)) {
      // Not under water: kept as the foreclosure candidate (below).
      const cov = noi / Math.max(1, row.balance);
      if (!fore || cov < fore.cov) fore = { bbl, rec, v, ratio, cov };
      continue;
    }
    if (!worst || ratio < worst.ratio) worst = { bbl, rec, v, ratio };
  }
  // THE LOAN IN DEFAULT IS FORECLOSED, NOT THE FIRM (2026-10-14). A building
  // with equity in it is not handed back — and a forced sale that nets no cash
  // after the corporate line takes its share is refused (marketAssetToRaise)
  // — so a firm at 60-78% loan-to-value fell between the two and held
  // everything until the whole book went to one desk fourteen months later.
  // Measured: 2-10 rival distressed listings in sixty years against hundreds
  // of receiver sales. That is not what default looks like: the lender on
  // the note that is not being paid forecloses on THAT building; it is sold
  // at the courthouse at a distressed price, the debt is paid out of the
  // proceeds and the surplus goes to the borrower (UCC/state foreclosure
  // law — the surplus belongs to the owner). One building at a time, the
  // weakest coverage first, and the rest of the book lives or dies on its own.
  let surplus = 0;
  if (!worst && fore && !only) {
    worst = fore;
    surplus = 1;
  }
  if (!worst) return false;
  const desk = deskFor(s, r, worst.bbl);
  noteLost(s, r, worst.bbl);
  const loanWhy = s.cityLoans?.[worst.bbl]?.whyId;   // the default behind it, for the cause ledger
  const held = s.cityLoans?.[worst.bbl]?.share ?? 1;  // a syndicated row: the desk's own share of the loss
  const owed = dropDeed(s, r, worst.bbl, "handedBack");
  logFirm(s, r, "event", `Handed ${worst.rec.address} back to ${desk}`, worst.bbl, owed);
  milestone(s, r, surplus ? `Lost ${worst.rec.address} to foreclosure (${desk})` : `Handed ${worst.rec.address} back to ${desk}`);

  r.bbls = r.bbls.filter((b) => b !== worst!.bbl);
  forgetDeed(r, worst.bbl);
  // The book shrinks with it. Basis is aggregate, so it comes off by the share
  // this building was — the same estimate `gainsTax` makes on a sale.
  const basis = r.basis ?? 0;
  r.basis = Math.max(0, Math.round(basis - basis / Math.max(1, r.bbls.length + 1)));
  s.listings = s.listings.filter((l) => l.bbl !== worst!.bbl);
  // What the desk asks for it, and it is a fact about the DESK. See reoAsk: a
  // bank with capital markets it and wants the mark; one with a regulator in
  // the building wants the loan off the books at whatever it is carried at.
  // The desk marks what it repossessed — the deed as it conveys, distressed
  // (see the duress sale above) — not the firm's class-model book.
  const deedV = conveyedValue(s, worst.rec, worst.bbl, true, assetGrade(r, worst.rec));
  const ask = reoAsk(s, deedV, owed, desk);
  const loanBasis = Math.min(deedV, Math.max(0, owed));
  // The courthouse price, and the borrower's surplus over the debt: only a
  // third party's bid over the desk's credit bid leaves one (propmarket.ts
  // foreclosureSale — the same function the player's foreclosures run).
  if (surplus) {
    const sale = foreclosureSale(s, parcels, worst.rec, worst.bbl, deedV, Math.max(0, owed));
    surplus = sale.bid ? Math.max(0, Math.round(sale.px - Math.max(0, owed))) : 0;
    r.cash += surplus;
    mleg(s, rk(r), "cash", surplus, "foreclosureSurplus", "x:market");
  }
  s.listings.push({
    bbl: worst.bbl, ask, listedM: s.month,
    expiresM: s.month + reoWindow(s, desk), distress: true, receiverFor: desk, reason: "receiver",
    loanBasis, mark: Math.round(deedV), reoBook: ask, reoLoss: Math.max(0, owed - ask), reoShare: held,
  });
  chargeLenderLoss(s, desk, Math.max(0, owed - ask) * held, { borrower: r.name, id: r.id, bbl: worst.bbl, cls: worst.rec.class === "land" ? "land" : "income", how: "foreclosure", why: loanWhy });
  const off = Math.max(0, 1 - ask / Math.max(1, deedV));
  s.news.unshift({
    q: s.month, kind: "warn",
    text: (surplus > 0
      ? `${desk} foreclosed on ${r.name}'s ${worst.rec.address}. ${why} Debt repaid from the foreclosure sale; `
        + `${money(surplus)} surplus to the borrower. `
      : `${r.name} handed ${worst.rec.address} back to ${desk}. ${why} `
      + `Non-recourse: the ${money(Math.max(0, owed - ask))} shortfall is the lender's loss. `)
      + (off > 0.06
        ? `${desk} listed it at ${money(ask)}, ${(off * 100).toFixed(0)}% under the mark (priced to the loan). `
        : `${desk} listed it at ${money(ask)}, near value. `)
      + `${r.name} still owns ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"}.`,
  });
  recordPropertyEvent(s, worst.bbl, {
    kind: "default",
    party: `${r.name} / ${desk}`,
    amount: owed,
    outcome: surplus > 0 ? `foreclosed; ${desk} took title, surplus to the borrower` : `deed in lieu; ${desk} took title`,
  });
  return true;
}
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
function tickMaturities(s: GameState, parcels: ParcelTable, r: Rival, aum: number, noiYr: number, landV: number) {
  if (aum <= 0 || !r.bbls.length) return;
  // EACH LOAN ON ITS OWN DATE. The balloon is the row's maturity — the term
  // the desk that wrote it agreed — or, on extended paper, the date the desk
  // re-papered it to. It used to be a hashed term on a ladder from when the
  // deed arrived, sized as the book's leverage times the building.
  for (const x of rowsOf(s, r)) {
    // Paper that left the banks matures on its holder's terms (notes.ts).
    if (x.heldBy) continue;
    const bbl = x.bbl;
    if (!r.bbls.includes(bbl)) continue;
    const ext = extendedTo(r, bbl);
    if (ext !== undefined) {
      if (s.month < ext) continue;                // inside the forbearance
    } else if (s.month < x.maturityM) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const { v, noi } = markAsset(s, r, rec, true);   // a deal: a fresh appraisal
    const due = x.balance;
    if (due <= 0) continue;
    // sized at its mandate's ceiling (step 6.13: mind.ltvMax)
    const refi = streetRefiProceeds(s, v, noi, ltvCeiling(s, r));
    const gap = due - refi.principal;
    const renew = () => {
      const fee = renewRow(s, r, bbl, v, noi, { condition: assetGrade(r, rec) });
      // The table's costs come out of the account; on a dry account they are
      // added to the note, which is what a desk does when the borrower has no cash.
      if (r.cash >= fee) { r.cash -= fee; mleg(s, rk(r), "cash", -fee, "loanFee", `bank:${rowOn(s, r, bbl)?.lender ?? "?"}`); }
      else { const row = rowOn(s, r, bbl); if (row) { row.balance += fee; mleg(s, rk(r), "debt", fee, "feeCapitalised", `bank:${row.lender}`); } syncDebt(s, r); }
      clearExtended(r, bbl);
    };
    // Renewed at today's terms, and nobody hears about it. If this was
    // extended paper the file closes with it.
    //
    // AND A FIRM THAT LEVERS RE-LEVERS AT RENEWAL (step 6.13). The balloon
    // is when a sponsor takes its gains out of a building without selling it:
    // the new note is sized on today's value up to its mandate's target
    // (mind.ltvTarget), never over what the desk's refinance raises, and the
    // whole book stays under that target. It takes the cash out only when
    // that pays [D]:
    //  - POSITIVE LEVERAGE: the new coupon is under the building's yield
    //    (NOI / value), so the borrowed money earns more than it costs [S:
    //    the textbook test, Geltner & Miller, Commercial Real Estate Analysis
    //    and Investments, ch. 13];
    //  - THE GAIN COVERS THE TABLE: what the spread earns on the cash over the
    //    new note's term beats what taking it costs at the table (points, the
    //    renewal fee, a floating note's cap: streetLoanCost).
    // A mandate with no leverage target (pension separate accounts at 0, a
    // family at its own) rolls what it owes. No early refinancing: a rival's
    // loan has no prepayment terms, so a refinance before the balloon would be
    // free and churn (it waits for prepay terms on rival rows, the lenders'
    // step). This replaces the style's cashOut, a Discipline cushion and a
    // $250K floor.
    if (gap <= 0) {
      renew();
      if (rec.class !== "land" && rec.bldgArea > 0 && v > 0) {
        const aim = ltvAim(s, r);
        const head = Math.round(Math.min(aim * v, refi.principal) - due);
        const bookRoom = Math.round(aim * aum - (r.debt ?? 0));
        const take = Math.min(head, bookRoom);
        const now = rowOn(s, r, bbl);
        const termY = now ? Math.max(0, now.maturityM - s.month) / 12 : 0;
        const spread = noi / v - (now?.ratePct ?? Infinity) / 100;
        if (take > 0 && now && spread > 0 && spread * take * termY > streetLoanCost(now, take, now.balance + take) && deskWithRoom(s, r.id, take)) {
          const row = originateRow(s, r, bbl, take, v, noi, { klass: rec.class, condition: assetGrade(r, rec) });
          if (row) {
            const cost = streetLoanCost(row, take, row.balance);
            r.cash += take - cost;
            mleg(s, rk(r), "cash", take, "draw", `bank:${row.lender}`);
            mleg(s, rk(r), "cash", -cost, "loanFee", `bank:${row.lender}`);
          }
        }
      }
      continue;
    }

    // 1. WRITE THE CHEQUE. A balloon is paid before a reserve is kept.
    if (r.cash >= gap) { r.cash -= gap; mleg(s, rk(r), "cash", -gap, "repay", `bank:${x.lender}`); x.balance -= gap; syncDebt(s, r); renew(); continue; }

    // 2. DRAW THE LINE. A corporate facility against the whole book is not the
    //    same money as a mortgage against one building: the desk that would not
    //    write the balloon is underwriting THAT asset's coverage, and the line
    //    is underwritten on the firm's leverage. A sponsor with covenant room
    //    left draws it and re-papers the shortfall, because the alternatives on
    //    this list all cost him something and this one costs him headroom.
    //
    //    The gap moves from the mortgage to the line — the same total owed,
    //    now at the line's floating coupon, which is dearer — and the rest of
    //    the balloon renews. The firm's cash is deliberately left alone,
    //    because a sponsor plugs a maturity out of the facility rather than
    //    running the operating account to zero and missing a payment next
    //    month. See `lineRoom` for the two walls.
    const room = lineRoom(s, r, aum, noiYr, landV);
    // What has to be found. `r.cash` and not `max(0, r.cash)`: an account that is
    // already overdrawn needs the overdraft covered too, and reading it as zero
    // meant a capital call sized to the balloon alone left the firm short by the
    // arrears it already had.
    const short = gap - r.cash;
    if (room >= gap) {
      x.balance -= gap;
      addToLine(s, r, gap);
      r.revolver = (r.revolver ?? 0) + gap;
      renew();
      continue;
    }

    // 3. ASK THE DESK. A bank with capital would far rather carry a performing
    //    loan than own a building; one that is impaired has a regulator
    //    reading the same balance sheet it is. That test is `deskWillExtend`
    //    and it is the same test the player's forbearance request runs.
    //
    //    ONCE PER BUILDING, which is the rule the player already lives under —
    //    `requestForbearance` refuses a second ask on the same file, because
    //    nobody extends twice. `ext !== undefined` means this paper has already
    //    been re-papered once and the desk is out of patience.
    const desk = deskFor(s, r, bbl);
    if (ext === undefined && deskWillExtend(s, desk, 20, { noi, interest: due * x.ratePct / 100 })) {
      // Modification paper is not free, and the point the desk charges is the
      // point it charges the player — `extensionFeePct`, one answer for both
      // borrowers. It is capitalised, which is what a desk does when the
      // borrower plainly has no cash, and it is why an extended loan comes back
      // bigger than it went in.
      mleg(s, rk(r), "debt", Math.round(x.balance + due * extensionFeePct(s, desk)) - x.balance, "feeCapitalised", `bank:${x.lender}`);
      x.balance = Math.round(x.balance + due * extensionFeePct(s, desk));
      const until = s.month + extensionMonths(s);
      x.maturityM = until;
      syncDebt(s, r);
      setExtended(r, bbl, until);
      // AND IT DOES NOT ALSO FORCE A FIRE SALE. This branch used to call
      // `marketAssetToRaise` on the spot — a distress listing, at a receiver's
      // discount, in the same tick as the extension that made it unnecessary,
      // on a firm that in 629 of 965 cases had cash in the bank and was not in
      // arrears at all. It was also the only path that could reach a firm with
      // positive cash, and `r.dumped` is only reset in the stressed arm, so the
      // counter ran to 22 on a healthy shop and the tape announced "their 22nd
      // building on the tape this stretch" about a firm that was not in one.
      // What an extension buys is TIME, and what a sponsor does with time is
      // sweep the cash flow — see the distribution test in tickRivals, which
      // stops paying the partners while any paper of theirs is extended.
      if (newsChance(s, "refi:" + r.id, 0.25)) {
        s.news.unshift({
          q: s.month, kind: "event",
          text: `Refinance short · ${rec.address} · ${r.name}: ${desk} sized ${money(refi.principal)} vs ${money(due)} outstanding `
            + `(${refi.binding} binding). Extended to ${monthLabel(until)} with a cash sweep. `
            + `${money(gap)} gap remains.`,
        });
      }
      continue;
    }

    // 4. RING THE INVESTORS — and only for money that closes the gap. A
    //    protective call is the one rescue a vehicle gets and it is recallable
    //    once; see callCapital for what drawing it into a hole it cannot fill
    //    was costing.
    if (recallable(r) >= short) {
      const got = callCapital(s, r, short);
      if (got > 0 && r.cash >= gap) {
        r.cash -= gap;
        mleg(s, rk(r), "cash", -gap, "repay", `bank:${x.lender}`);
        x.balance -= gap;
        syncDebt(s, r);
        renew();
        if (newsChance(s, "balloon:" + bbl, 0.4)) {
          s.news.unshift({
            q: s.month, kind: "event",
            text: `Capital call · ${r.name} · ${money(got)} from partners to repay the balloon on ${rec.address}.`,
          });
        }
        continue;
      }
    }

    // 5. SELL IT, if there is equity in it. A sponsor only hands back a
    //    building that is worth less than its loan — that is the whole option
    //    non-recourse buys. One worth more is sold, the loan is paid off at
    //    the closing and the sponsor keeps the difference, and the desk gives
    //    a covered loan the months a sale takes (a holdover pending sale is
    //    the commonest maturity workout there is). Without this rung the
    //    street handed lenders buildings with equity in them — "the $0 it is
    //    short is the bank's problem" — dozens a month in a credit crunch.
    //
    //    ...AND A DESK'S EXTENSION RUNNING OUT IS STILL A BUILDING WITH EQUITY IN IT (2026-11-07). The rung read
    //    `ext === undefined` for "not yet listed", but `ext` is also set by the desk's one extension (rung 3), so a
    //    firm whose extension expired went straight to the hand-back: in a credit crunch 19-42 extended loans a
    //    seed, and the hand-backs that followed were at LTV 0.26-0.97 — the firm's equity given to its lender.
    //    The sale holdover is tracked on its own (`balloonSale`).
    const onTape = s.listings.some((l) => l.bbl === bbl);
    const held = r.balloonSale?.[bbl];
    if (onTape && (held !== undefined ? s.month < held + 8 : ext === undefined || s.month < ext + 8)) continue;   // on the market; the desk waits
    //    What the sale nets is the sale on the route it would take (duressOffer,
    //    the price its listing asks), not the room's bid alone: an empty room
    //    is not a building worth nothing (2026-12-04, marketAssetToRaise).
    const offer = !onTape && held === undefined ? duressOffer(s, parcels, r, bbl, rec) : undefined;
    if (offer && disposalNet(s, r, bbl, rec, offer.price) > 0) {
      listUnderDuress(s, parcels, r, bbl, rec, offer);
      setExtended(r, bbl, s.month + 6);
      (r.balloonSale ??= {})[bbl] = s.month;
      continue;
    }
    // 5b. ...OR SHORT-SELL IT, where there is no equity but the room still
    //     beats what the lender would net from the keys (listShortSale).
    if (!onTape && held === undefined && listShortSale(s, parcels, r, bbl)) {
      setExtended(r, bbl, s.month + 6);
      (r.balloonSale ??= {})[bbl] = s.month;
      continue;
    }

    // 6. HAND IT BACK. No buyer needed, no cash needed, and the shortfall is
    //    the bank's — which is what non-recourse means.
    clearExtended(r, bbl);
    deedInLieu(s, parcels, r,
      `Balloon due, no full refinance: ${money(refi.principal)} available vs ${money(due)} outstanding.`, bbl);
    return;   // one workout at a time; the rest of the ladder is next month's problem
  }
}

/** What an appraisal was struck on: a different building (bought, delivered, razed, regraded) needs a new one. */
function markKey(rec: ParcelRecord, cond: Condition): string {
  return `${rec.class}|${rec.bldgArea}|${cond}`;
}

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
function appraiseBooks(s: GameState, parcels: ParcelTable) {
  const jan = s.month % 12 === 0;
  for (const r of s.rivals ?? []) {
    const held = new Set(r.bbls);
    const out: NonNullable<Rival["marks"]> = {};
    for (const bbl of r.bbls) {
      const rec = resolveRec(parcels, s, bbl);
      if (!rec) continue;
      const cond = assetGrade(r, rec);
      const k = markKey(rec, cond);
      const was = r.marks?.[bbl];
      out[bbl] = !jan && was && was.k === k ? was : { v: bookAppraisal(s, rec, cond), m: s.month, k };
    }
    if (r.marks) for (const b of Object.keys(r.marks)) if (!held.has(b)) delete r.marks[b];
    r.marks = out;
  }
}

export function tickRivals(s: GameState, parcels: ParcelTable) {
  if (!s.rivals?.length) return;
  tickRivalSpinouts(s);
  maybeNewFirm(s);
  maybeSuccessorFunds(s, parcels);
  maybeLandFund(s, parcels);
  tickForeignMoney(s);
  // every firm that came in this month (or from an older save) is founded with a mind (firmMind.ts; no RNG)
  ensureMinds(s);
  appraiseBooks(s, parcels);
  // ...and staffed: new firms, old saves, and everyone in January (step 6.08)
  ensureTeams(s);
  // fundJobs runs earlier in tickMonth — before tickEcon settles deliveries —
  // so schedule slips and orphans are visible to the space market. Cash draws
  // already landed; the solvency test below reads the same balances.
  orphanToTape(s, parcels);
  rescueOrphan(s, parcels);

  // WHAT EACH FIRM KEEPS BACK THIS MONTH, struck once for all of them on the
  // month as it opens (reserveOf, step 6.20), so no firm's bids read another's
  // reserve before or after that firm's own month by the order of the loop.
  for (const r of livingRivals(s)) noteReserve(s, r, billsOf(s, parcels, r).reserve);

  for (const r of s.rivals) {
    // THE WORKOUT. A failed firm does not evaporate — a receiver holds the
    // book and sells it down over years, because dumping a hundred buildings
    // into one month would clear at nothing and everybody knows it. Releasing
    // them a couple at a time is both what happens and what keeps a failure
    // from handing the whole market a year of free money: the first version of
    // this listed the entire portfolio at once, and the resulting flood of
    // sixty-cent buildings made the most reckless strategy in the audit the
    // best one again.
    if (r.failedM !== undefined) {
      // THE NAME OUTLIVES THE FIRM. A receivership ends a balance sheet, not a
      // family — the people who ran the shop are still in town, still known,
      // and in every real market the interesting second act is the same one:
      // a few years later the name turns up at the courthouse steps, bidding
      // small, with whoever still trusts them. One line, once, years out —
      // the street remembering — and it is how a demoted operator reads as a
      // person rather than a deleted row. It is told the month the receiver's
      // book empties (step 6.23): the workout is over and the partners are
      // free to bid again. It was 24 + a draw of up to 48 months after the
      // failure. (A save that drew its month keeps it.)
      if (r.epilogueM === undefined && !r.bbls.length) r.epilogueM = s.month;
      if (s.month === r.epilogueM) {
        s.news.unshift({
          q: s.month, kind: "info",
          text: `Former partners of ${r.name} (wound up ${START_YEAR + Math.floor(r.failedM / 12)}) `
            + `are bidding at foreclosure auctions, small and all cash.`,
        });
      }
      settleEstate(s, r);
      if (!r.bbls.length) continue;
      // WHAT THE RECEIVER IS CARRYING IT AT. The desks took the whole book
      // against what was still owed, so the basis in any one building is its
      // share of that debt by value — the same allocation `chargeSponsorFailure`
      // uses to decide whose loss it was, because it is the same question.
      let book = 0;
      for (const b of r.bbls) {
        const rr = resolveRec(parcels, s, b);
        if (rr) book += assetValue(rr, s.econ, initialCondition(rr));
      }
      // THE RECEIVER'S PACE (step 6.23): each desk holding the dead firm's
      // paper sells its share of the book over its REO window (reoTerm: a
      // listing term, longer the less pressed the desk is), ceil(n / window)
      // deeds a month, and the ones that cost most to carry go first: the
      // lowest income on their value [D]. It was one or two a month, picked
      // by the dice.
      // n is the desk's whole share of the book; the k it releases are the
      // ones not already on the market or in a package.
      const byDesk = new Map<string, { n: number; free: { bbl: string; y: number }[] }>();
      const onTape = new Set(s.listings.map((l) => l.bbl));
      for (const b of r.bbls) {
        const desk = deskFor(s, r, b);
        let d = byDesk.get(desk);
        if (!d) byDesk.set(desk, (d = { n: 0, free: [] }));
        d.n++;
        if (onTape.has(b) || s.holdings[b] || (s.portfolios ?? []).some((pf) => pf.bbls.includes(b))) continue;
        const rr = resolveRec(parcels, s, b);
        if (!rr) continue;
        const mk = markAsset(s, r, rr);
        d.free.push({ bbl: b, y: mk.v > 0 ? mk.noi / mk.v : 0 });
      }
      const order: string[] = [];
      for (const desk of [...byDesk.keys()].sort()) {
        const d = byDesk.get(desk)!;
        d.free.sort((a, b) => a.y - b.y || (a.bbl < b.bbl ? -1 : 1));
        const k = Math.ceil(d.n / Math.max(1, reoTerm(s, desk)));
        for (const x of d.free.slice(0, k)) order.push(x.bbl);
      }
      for (const bbl of order) {
        // A building already inside a receiver's package is not also on the
        // tape on its own.
        if ((s.portfolios ?? []).some((pf) => pf.bbls.includes(bbl))) continue;
        // KEEP THE DEED UNTIL IT CLOSES. This stripped the building out of the
        // firm's book one line BEFORE pushing the listing, so ownerOf returned
        // null and the negotiation fell through to an anonymous hash. Measured:
        // of 348 distress listings a run, five carried a name. The two moments
        // a rival is most interesting — under duress, and dead — were the exact
        // two where the game took their name off the ticket.
        if (s.holdings[bbl] || s.listings.some((l) => l.bbl === bbl)) continue;
        const rec = resolveRec(parcels, s, bbl);
        if (!rec) continue;
        // The receiver sells the deed as it conveys — nobody has run the plant,
        // so the building's own age grade, distressed (conveyedValue).
        const v = conveyedValue(s, rec, bbl, true);
        // AND THE PRICE IS THE DESK'S, NOT A BAND. What a receiver asks is what
        // clears the balance sheet of the bank behind it, and how badly it needs
        // to clear is `lenderPressure` — see reoAsk. A flush desk holding a dead
        // firm's building markets it properly and there is no bargain in it; an
        // impaired one puts it out at the loan, which is where the best buying
        // in this business has always come from.
        const desk = deskFor(s, r, bbl);
        // The loan is allocated across the book on the same class value the
        // book was summed on; only the price is the deed's.
        const basis = book > 0 ? Math.round(r.debt * (assetValue(rec, s.econ, initialCondition(rec)) / book)) : r.debt;
        const loanBasis = Math.min(v, Math.max(0, basis));
        s.listings.push({
          bbl, ask: reoAsk(s, v, basis, desk),
          listedM: s.month, expiresM: s.month + reoWindow(s, desk), distress: true,
          sellerId: r.id, receiverFor: r.name,
          reason: "receiver",
          loanBasis, mark: Math.round(v),
        });
      }
      continue;
    }
    tickAssetManagement(s, parcels, r);
    // BUILD, OR SELL THE DIRT: the owner's review of its own sites (step 6.16).
    reviewOwnSites(s, parcels, r);
    const { aum, noiYr, landV, byBbl } = markRival(s, parcels, r);
    r.aum = Math.round(aum);
    // A CONTRARIAN WATCHES THE WINDOW EVERY MONTH, not on the annual review:
    // the moment credit shuts is the moment it has been waiting for, and the
    // moment it reopens is the moment to stop (strategy.ts).
    if (r.sheet && r.sheet.cycle < 35 && s.month % 12 !== 0) {
      const ciNow = s.econ.creditIdx ?? 1;
      const k = r.thesis?.kind;
      if ((ciNow < 0.92 && k !== "contrarian" && k !== "deleverage") || (ciNow >= 1 && k === "contrarian")) {
        const pr = paramsOf(r);
        const line = reviewThesis(s, parcels, r, { maxLtv: ltvCeiling(s, r), lev: aum > 0 ? r.debt / aum : 0, classes: pr.classes, builds: pr.build > 0 });
        if (line) s.news.unshift({ q: s.month, kind: "info", text: line });
        if (r.thesis && r.thesis.fromM === s.month) logFirm(s, r, "plan", `New plan: ${thesisLabel(r.thesis)}`);
      }
    }
    // Absorption / rivalBuys used to call markRival again for every bidder on
    // every trade the same month — a second full walk of the street's book.
    // Publish the mark here; buyers read it off the firm.
    r.markNoi = noiYr;
    r.markLand = landV;

    // --- the money -------------------------------------------------------
    // NOI in, interest and amortisation out — each mortgage at the coupon its
    // desk wrote, the line at its floating rate (rivalDebt.monthlyService). A
    // firm this size amortises on a thirty-year schedule; nobody gets pure
    // interest-only forever. Construction interest is capitalised into the
    // job (fundJobs) and is not charged here a second time.
    const svc = monthlyService(s, r, AMORT_SHARE[r.style]);
    const interest = svc.interest;
    const amort = svc.amort;
    // Their dry powder sits in the same bank yours does, on the same terms:
    // an operating account inside the insurance limit at the bank's deposit
    // rate, the rest in Treasury bills through a money fund
    // (cashInterestMonthly, the function the player's tick books by) — one
    // deposit desk for the whole street, so a rate era the player can ride is
    // an era the street rides too. This paid the bill rate on the whole
    // balance, operating account and all: a better deal than the player got.
    const onDeposit = r.cash > 0 ? cashInterestMonthly(s, r.cash) : 0;
    {
      const moved = Math.round(noiYr / 12 - interest - amort + onDeposit);
      r.cash += moved;
      if (moneyProbe.on) {
        mleg(s, rk(r), "cash", -interest, "interest", "bank:*");
        mleg(s, rk(r), "cash", -amort, "amort", "bank:*");
        mleg(s, rk(r), "cash", onDeposit, "depositInterest", "x:treasury");
        mleg(s, rk(r), "cash", noiYr / 12, "noi", "x:tenants");   // the statement's own line, not a residual
      }
    }
    amortizeRows(s, r, AMORT_SHARE[r.style]);

    // THE SAME OVERHEAD THE PLAYER CARRIES. Asset management, accounting,
    // audit, legal, somebody to answer the phone. It is not billable to a
    // building and it never goes away, and the street was not paying it —
    // which over a century is most of the reason their books outran yours.
    // Identical formula to the player's (types.ts firmOverheadAnnual): a small
    // fixed base plus ~28bps of gross asset value a year, sub-linear because
    // the tenth building is cheaper to run than the first.
    // AND WHETHER OR NOT IT OWNS ANYTHING. This was gated on holding a
    // building, so an empty firm paid no overhead and compounded its cash at
    // the bill rate. The player's overhead was un-gated for exactly this
    // reason (sim.ts, where the tick charges it: a firm that sold its book
    // and sat on the cash paid nothing, measured at $6M to $9.9M over fifty
    // years); an office with no buildings in it is a cost, not a strategy.
    // A wound-up firm has already left this loop, so a receiver pays nothing;
    // an empty live firm pays it through its two-year wind-down, and a builder
    // between schemes through the fifteen years it waits for a site — both are
    // offices with people in them.
    // ...AND ITS DEVELOPMENT TEAM'S PAYROLL (step 7 PR 7.16, devTeam.ts
    // devTeamCostMonthly): a team staffed for a boom is paid through the bust.
    const gaMo = Math.round(firmOverheadAnnual(s.econ.costIdx, aum) / 12) + devTeamCostMonthly(s, r.devTeam?.P ?? 0);
    // AN EMPTY OFFICE THAT CANNOT PAY ITS RENT CLOSES; it does not go into
    // arrears. With the gate gone, a debt-free firm with nothing on the book
    // and no scheme under way (a builder between sites, mostly) ran its
    // account below zero on the office alone and was then walked through the
    // DEBT-arrears calendar below: "fell behind on its debt", a sponsor
    // failure charge, and a news line about buildings handed back that it
    // never owned — with no creditor anywhere (reviewer's probe, seed 11, 180
    // months: 3 such firms, 31 months in "arrears"; HEAD had none). Nobody
    // lends a shop with no assets and no project the money to keep paying for
    // a desk: the partners close it, the way the solvent-husk rule at the foot
    // of this loop closes a firm. A firm with uncalled commitments still has
    // partners to call and takes the ordinary path.
    if (!r.bbls.length && (r.debt ?? 0) <= 0 && !(r.stressMs) && !((r.uncalled ?? 0) > 0) && r.cash < gaMo
      && !(s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned)) {
      returnCapital(s, r);
      r.failedM = s.month;
      r.endReason = "woundUp";
      milestone(s, r, "Closed its office: nothing on the book, no scheme under way, and not enough in the account to keep paying for it");
      s.news.unshift({
        q: s.month, kind: "event",
        text: `${r.name} has wound up. Nothing on the book and no scheme under way; the partners closed the office.`,
      });
      continue;
    }
    r.cash -= gaMo;
    mleg(s, rk(r), "cash", -gaMo, "ga", "x:overhead");

    // AND THE SAME TAX. Once a year, on income after interest and
    // depreciation, at the rate the player pays (rivalTaxable).
    if (s.month > 0 && s.month % 12 === 0) {
      // THE RACE CHART'S POINT, and a year of watching them. Display only.
      (r.eqHist ??= []).push([s.month / 12, Math.round(aum - r.debt + r.cash)]);
      {
        const eqNow = aum - r.debt + r.cash;
        if (eqNow > 0 && eqNow > (r.peakEq ?? 0) * 1.25) {
          if (r.peakEq) milestone(s, r, `A new high: worth ${money(eqNow)}, ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"}`);
          r.peakEq = eqNow;
        }
      }
      if (r.eqHist.length > 150) r.eqHist.shift();
      yearOfWatching(s, r, sheetOf(r));
      driftYear(s, r);
      // THE PLAN, reviewed once a year (strategy.ts).
      {
        const pr = paramsOf(r);
        const line = reviewThesis(s, parcels, r, {
          maxLtv: ltvCeiling(s, r), lev: aum > 0 ? r.debt / aum : 0, classes: pr.classes, builds: pr.build > 0,
        });
        if (line) s.news.unshift({ q: s.month, kind: "info", text: line });
        if (r.thesis && r.thesis.fromM === s.month) logFirm(s, r, "plan", `New plan: ${thesisLabel(r.thesis)}`);
      }
      r.rateYr = s.econ.indexRate;
      const taxable = rivalTaxable(r, aum, noiYr, interest, onDeposit, gaMo);
      if (taxable > 0) {
        const tax = Math.round(taxable * INCOME_TAX_RATE);
        r.cash -= tax;
        mleg(s, rk(r), "cash", -tax, "tax", "x:tax");
        r.taxPaid = (r.taxPaid ?? 0) + tax;
      }
    }

    // --- the refinancing cliff -------------------------------------------
    // Before anything is paid out, because a balloon landing this month is a
    // call on this month's cash and the partners are behind the bank.
    tickMaturities(s, parcels, r, aum, noiYr, landV);
    // The maturities are where a file gets closed; this closes the ones no
    // maturity will ever reach, because the building left or the debt did.
    pruneExtensions(r);
    // A BOOK WITH NO DEEDS HAS NO SECURED DEBT. What is left on `r.debt` once
    // the last building has gone is the gap between the leverage-share proxy
    // `debtReleasedOnSale` retires and what the mortgage on that building
    // actually was, plus whatever was drawn on the corporate line — unsecured
    // paper with nothing behind it, and no lender leaves an unsecured balance
    // outstanding against a shell. It is called and repaid out of the account.
    //
    // Measured before this (seed 22, no player, 38 years): 13 of 25 "live"
    // firms held no building and still owed $1k-$501k, mostly under $100k.
    // Amortising that crumb on a thirty-year schedule kept `debt > 0` forever,
    // so the husk retirement below (which needs a clear balance) never started
    // its clock — `emptyMs` was 0 on every one of them — and each sat with its
    // cash distributed down to the $2M working-reserve floor. By year 27 they
    // WERE the median firm, and the street's median equity read $2.00-2.02M
    // for the last twelve years of the run: a statistic measuring a floor.
    //
    // A firm still building (a live, un-orphaned job) is exempt: its debt is
    // a construction facility secured on the site. A firm that cannot cover
    // the call keeps the remainder and goes onto the ordinary arrears
    // calendar below, which winds it up and charges the lender its loss.
    // That calendar counts this month itself (calledShort / cash < 0), so the
    // call here does not start the clock as well (settleEmptyBook).
    settleEmptyBook(s, r, false);
    // Leverage as it stands after the maturities, which is what everything
    // below has to read — a firm that just paid down a balloon or handed a
    // building back is not the firm `markRival` marked at the top of the tick.
    let lev = aum > 0 ? r.debt / aum : r.debt > 0 ? 9 : 0;

    // DISTRIBUTIONS. Every firm here answers to somebody — partners, a family,
    // a pension board — and none of them let a hundred years of free cash flow
    // sit in a bank account. A shop holds a working reserve and sends the rest
    // out the door, and that is why dry powder is a real constraint on a real
    // firm rather than an ever-growing number. Without it these balance sheets
    // compounded into tens of billions of idle cash, which made every firm
    // unkillable and every bidding war a foregone conclusion.
    // WHAT IT KEEPS BACK IS WHAT ITS YEAR'S BILLS NEED (step 6.20): the
    // reserve its own sources and uses call for (billsOf), read again here
    // after its obligations for its own payout (its bids keep the month's
    // opening read, reserveOf). This replaces a
    // style's working reserve ($2M floor, 4.5-16% of AUM, a $30-45M ceiling)
    // and a contrarian's boom multiple [none sourced].
    const bills = billsOf(s, parcels, r);
    const reserve = bills.reserve;
    const building = (s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
    // EXTENDED PAPER IS SWEPT PAPER, and it is swept here. The player's own
    // forbearance sets `loan.sweep = true` and the phrase in that news line is
    // the same phrase: a desk that re-papers a maturity it was not repaid takes
    // the cash flow with it, and the borrower stops paying his partners until
    // the file is closed. Without it an extension was time for nothing — the
    // firm went on distributing 35% of its surplus every month it was in
    // forbearance, which is not something a workout desk has ever allowed.
    const swept = sweptNow(r);
    // A FUND IN ITS INVESTMENT PERIOD RECYCLES; IT DOES NOT HAND THE MONEY
    // BACK. Same LPA the player's own vehicle runs on (fund.ts,
    // scheduledDistribution; its period is the mind's, rivalPeriodOpen): capital called for deals
    // stays in the vehicle until the investment period closes. This used to
    // send 35% of a new fund's called capital above the $2M floor back to its
    // LPs every month from the month it closed — the first close was gone
    // before the fund had seen a listing, and because a distribution counted
    // as "deployed", the empty-book clock below wound it up two years later.
    // Measured, 6 seeds x 100 years: 72 of the 106 entrants wound up as husks
    // had never held a deed, and 105 of the 106 had "distributed". Only
    // vehicles raised on this street carry `uncalled`; the opening roster are
    // established operators whose current fund is already mid-life.
    // THE LPs' ANNUAL REVIEW, ON THE PLAYER'S RULEBOOK (fund.ts
    // FUND_LP_REVIEW_M; PARITY_PLAN.md §3: a fund's terms are one rulebook).
    // A competitor's fund raises from the same investor pools as the
    // player's (investors.ts drawRivalRaise), on the same LPA, and its LPs
    // hold the same no-fault right to end an investment period that is not
    // putting the money to work: once a year, a full review cycle behind an
    // even pace on the fund's own ledger (fundDeployed) and the period ends.
    // From then the fund calls no commitments for new deals (dealCallable),
    // distributes its surplus (below) and is no longer pressed to deploy
    // (deployRamp). A fund that owns nothing and builds nothing has its
    // commitments released, and the husk wind-up below returns the rest.
    // A fund with buildings keeps its uncalled for what it owns (rescues,
    // calls for its jobs), as the player's does. A fund closed before the
    // ledger existed (fundDeployed unset) cannot say what it deployed and is
    // not reviewed, as an old save's player fund is not.
    // The period is the closed-end mind's (investEndM, step 6.07); evergreen
    // money has none to end and is not reviewed (rivalPeriodOpen).
    const hz = horizonOf(s, r);
    if (hz.kind === "closed_end" && r.uncalled !== undefined && r.fundEndM === undefined && r.fundDeployed !== undefined && (r.fundSize ?? 0) > 0) {
      const f0 = hz.vintageM;
      const age = s.month - f0;
      if (age > 0 && age % FUND_LP_REVIEW_M === 0 && lpWouldEndPace(f0, hz.investEndM, r.fundSize!, r.fundDeployed, s.month)) {
        r.fundEndM = s.month;
        const empty = !r.bbls.length && !(s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
        if (empty) { mleg(s, rk(r), "uncalled", -(r.uncalled ?? 0), "release", "x:lp"); r.uncalled = 0; }
        milestone(s, r, `Its LPs ended the investment period: ${money(r.fundDeployed)} of a ${money(r.fundSize!)} fund invested in ${age} months`
          + (empty ? "; commitments released" : ""));
      }
    }
    const investing = rivalPeriodOpen(s, r);
    if (r.distRecent) r.distRecent = Math.round(r.distRecent * Math.exp(-1 / 24));
    // MONEY PUT UP FOR A DEAL IS NOT SURPLUS (2026-11-30). The cheques its
    // live bids and signed contracts hold (contractedEquity) stay in the
    // account until they close or lapse, as the equity for its live jobs does
    // (`building`): paying them out left bids standing on money that was gone.
    //
    // THE SURPLUS PAYS DOWN, THEN GOES WHERE ITS MANDATE SENDS IT (step 6.20).
    //  - Over its leverage target (mind.ltvTarget), the surplus first pays the
    //    debt down to the target (rivalDebt.ts payDown) [D].
    //  - Then, at the quarter's end (month 0 is January), by its money:
    //    a REIT pays out 90% of its taxable income [S: IRC §857(a)(1)]; an
    //    open-end core fund or a pension's separate account pays the
    //    quarter's income return, net of the reserve [S~: NCREIF ODCE funds
    //    distribute their income quarterly]; a syndicator pays its LPs the
    //    quarter's cash flow the same way [S~: syndication operating
    //    agreements, quarterly distributions of available cash]; a closed-end
    //    fund recycles in its investment period and pays out all of its
    //    surplus after it [S~: ILPA Model LPA, distributions of proceeds after
    //    the investment period]. A family, a private operator, an owner-user,
    //    a developer, a merchant builder and cross-border money retain theirs
    //    to put to work.
    // The gates stay: nothing goes out while it builds, while its lender
    // sweeps, or while it is behind. This replaces a tenth of the surplus a
    // month for every firm [none sourced].
    const committedEq = contractedEquity(s, parcels, r);
    let surplus = r.cash - reserve - committedEq;
    if (surplus > 0 && !r.stressMs && r.debt > 0 && aum > 0 && lev > ltvAim(s, r)) {
      const paid = payDown(s, r, Math.min(surplus, Math.ceil(r.debt - ltvAim(s, r) * aum)));
      if (paid > 0) {
        r.cash -= paid;
        mleg(s, rk(r), "cash", -paid, "repay", "bank:*");
        surplus -= paid;
        lev = r.debt / aum;
      }
    }
    if (s.month % 3 === 2 && !r.stressMs && !building && !swept) {
      const cap = mindOf(s, r).capital;
      let out = 0;
      if (cap === "reit_listed" || cap === "reit_nontraded") {
        // the statute's payout is owed whatever the reserve: what the account holds beyond its live cheques
        out = Math.min(Math.max(0, r.cash - committedEq), 0.90 * Math.max(0, bills.taxable) / 4);
      } else if (cap === "core_open_end" || cap === "pension_sma" || cap === "syndicator") {
        out = Math.min(surplus, 3 * Math.max(0, bills.incomeMo));
      } else if (hz.kind === "closed_end") {
        out = investing ? 0 : surplus;
      }
      out = Math.round(out);
      if (out > 0) {
        r.cash -= out;
        mleg(s, rk(r), "cash", -out, "distribution", "x:lp");
        r.distributed = (r.distributed ?? 0) + out;
        r.distRecent = (r.distRecent ?? 0) + out;
      }
    }

    // --- the overreach ---------------------------------------------------
    // Cheap money is a temptation and it is taken at the balloon: a firm that
    // levers re-levers when its paper matures (tickMaturities), on a desk that
    // will write it. That is where the boom's extra debt comes from now; the
    // monthly coin that used to take it at random is gone.

    // --- taking profits --------------------------------------------------
    // Nobody accumulates for a hundred years without ever selling. A firm
    // trims into strength — it is where their returns are realised, it is what
    // their investors are waiting for, and it is why there is anything on the
    // tape in a good market at all. Without it the street simply ate the city.
    // THE CLOCK, and it is the loudest personality difference on this street.
    //
    // Trimming into strength is what every firm does. What a fund with a life
    // does INSTEAD is sell because the fund is five years old, and it will do
    // that into a bad market, at a bad price, because an internal rate of
    // return is a function of TIME and the deadline does not care what the
    // market is doing. A merchant builder is the same story on a shorter fuse:
    // the fee was in the delivery and a building he still owns at year four is
    // a mistake. That is what puts good assets on the tape in a downturn, and
    // it is why the patient money on the other side of these tables — the
    // family office, the owner-user, the offshore buyer, none of whom have a
    // clock at all — ends up owning the best of this city.
    const stH = paramsOf(r);
    let forcedBbl = null;
    // A FUND WITH A TERM SELLS AGAINST ITS TERM, NOT A BIRTHDAY (step 6.11).
    // A closed-end fund holds each deed to the end of its fund's term and
    // then sells it, paced by its team, before the extensions run out; money
    // called home (a capital wave turning, tickForeignMoney) sells against
    // that deadline the same way (windDown). Neither runs on the style's
    // hold clock below any more, and neither waits on the can-wait clock:
    // the extension is in the fund's own number now. The deeds it reviews
    // are its alone this month: no other sale path below touches them.
    const windsDown = mindOf(s, r).horizon.kind === "closed_end" || r.homeBy !== undefined;
    const wound = windsDown && !r.stressMs ? windDown(s, parcels, r) : new Set<string>();
    // A BALLOON IT CANNOT MEET (step 6.12): a deed whose loan falls due within
    // REFI_LEAD_M, where a refinance would leave a gap the firm cannot find,
    // is reviewed every month against the balloon, and sold ahead of it when
    // the market covers keeping or no sale's time is left (maturityWindow).
    // Those deeds join `wound`: theirs alone this month, as a fund's at term.
    // The ladder at the balloon itself (tickMaturities above) is unchanged.
    if (!r.stressMs) maturityWindow(s, parcels, r, wound);
    if (stH.holdM > 0 && !windsDown && !r.stressMs) {
      let oldest = -1;
      for (const bbl of r.bbls) {
        // TWO ANSWERS TO ONE QUESTION, and it is deliberate that only one of
        // them is being fixed here. `originM` dates an undated opening-roster
        // deed by spreading it back across the loan term; this reads `bornM`.
        // Both are guesses at a history the game does not model, and they do
        // not agree. Measured before leaving it: firm listings by year run
        // 2/16/17/64/42/87/62/89 over the first eight years with no spike where
        // the opening book crosses its hold clock, because this path lists one
        // building per firm per month and self-limits. Undated MID-GAME deeds
        // were the real fault — a courthouse purchase read as owned since the
        // firm opened — and those are dated at the source now.
        const since = r.heldSince?.[bbl] ?? r.bornM ?? 0;
        const held = s.month - since;
        const delivered = r.deliveredM?.[bbl];
        // Merchant-built product is sold when it has seasoned and the book is
        // stabilised, not on an arbitrary birthday. Eighteen months is the
        // minimum marketing/lease-up proof; 42 months remains the fund's hard
        // deadline if occupancy never reaches 80%. Acquired assets and every
        // other style keep their ordinary hold clocks.
        const mandateReady = r.style === "merchant" && delivered !== undefined
          ? merchantExitReady(r, bbl, s.month)
          : held >= stH.holdM;
        if (mandateReady && held > oldest && !wound.has(bbl) && !s.holdings[bbl] && !s.listings.some((l) => l.bbl === bbl)) {
          oldest = held; forcedBbl = bbl;
        }
      }
    }
    // RECYCLING. A firm that has outgrown its oldest small buildings sells
    // them to fund what it does now — the non-core disposal every grown
    // platform runs. Twice a year, the smallest seasoned deed under a third of
    // its ticket goes to the tape, so a big book concentrates into its best
    // buildings rather than carrying the tail it bought when it was small.
    let recycle = false;
    if (!forcedBbl && !r.stressMs && s.month % 6 === 0) {
      const floor = minTicket(r) / 3;
      let smallest = Infinity;
      for (const bbl of r.bbls) {
        const v = byBbl[bbl]?.v ?? 0;
        const held = s.month - (r.heldSince?.[bbl] ?? r.bornM ?? 0);
        if (v <= 0 || v >= floor || held < 24 || v >= smallest) continue;
        if (wound.has(bbl) || s.holdings[bbl] || s.listings.some((l) => l.bbl === bbl)) continue;
        if (s.developments?.[bbl] || (s.cityJobs ?? []).some((j) => j.bbl === bbl)) continue;
        smallest = v; forcedBbl = bbl; recycle = true;
      }
    }
    // A SELLER WHO CAN WAIT, WAITS (2026-11-06). A fund at the end of its
    // hold and a platform tidying its tail are not compelled the way a
    // covenant breach or a receiver is: a fund's agreement allows extensions
    // (typically two of a year, with the investors' consent, and GPs used
    // them across 2009-12 rather than sell into the hole), and a non-core
    // disposal is discretionary. So when the room's best bid is worse than
    // three in four of the class's recent deals — its cap over this
    // building's own appraised cap wider than the tape's upper-quartile
    // spread over its median (capRead p75 - med) — the sale waits: a style's
    // hold clock for up to FUND_EXTENSION_M from when the sale first fell
    // due, a non-core sale for as long as it takes. A merchant repaying its
    // construction loan, a covenant, a receiver: those still sell. A fund
    // with a term and money called home no longer come through here (step
    // 6.11): their extension is in their own number (windDown). What is left
    // here serves only the hold clocks and recycling step 6.10 replaces.
    // Without this a credit crunch moved deal volume +5% (it collapsed
    // 70-80% in 2008-09), because forced sellers were most of the tape and
    // none of them could wait.
    //
    // A MERCHANT WITH NOTHING TO REPAY CAN WAIT TOO (2026-11-30). What
    // compels a merchant builder is its construction loan; one whose cash
    // covers the loan on the building (or that has none) is selling because
    // that is its business, not because a lender is at the door, and it
    // markets the building or holds it and collects the rent — it does not
    // take a purse. Its mandate's hold limit is a fund's deadline, so it
    // waits as a fund at term does (FUND_EXTENSION_M), no longer. Sold as if compelled, with a reserve that only cleared
    // its loan, seed 12007's tape printed a merchant's new 5,600 sf block of
    // flats (no debt, $819K cash) at $12,000 against an index of $963K, and
    // another's new 21,200 sf block at $1.37M against $4.01M (months 24-25).
    const payoff = forcedBbl ? rowOn(s, r, forcedBbl)?.balance ?? 0 : 0;
    const merchantFree = r.style === "merchant" && r.cash >= payoff;
    // When this sale first fell due: the can-wait clock below.
    let dueFrom = s.month;
    if (forcedBbl && (recycle || r.style !== "merchant" || merchantFree)) {
      const rec = resolveRec(parcels, s, forcedBbl);
      const due = (r.mandateDueM ??= {});
      const firstDue = due[forcedBbl] ??= s.month;
      dueFrom = firstDue;
      const canWait = recycle || s.month - firstDue < FUND_EXTENSION_M;
      if (rec && canWait && rec.class !== "land" && rec.bldgArea > 0) {
        const k = rec.class as BuiltClass;
        const read = s.econ.capRead?.[k];
        const ask = Math.max(1, conveyedValue(s, rec, forcedBbl, false, assetGrade(r, rec)));
        const best = bidRound(s, parcels, rec, { bbl: forcedBbl, ask }).bids[0]?.bid ?? 0;
        const cond = assetGrade(r, rec);
        const cBid = best > 0 ? impliedCap(s, rec, forcedBbl, best, cond, undefined, parcels) : null;
        const cHere = capRateFor(rec, s.econ, cond);
        if (read && read.p75 > read.med && (cBid === null || cBid - cHere > read.p75 - read.med)) forcedBbl = null;
      }
      if (forcedBbl) delete due[forcedBbl];
    }
    if (forcedBbl) {
      const rec = resolveRec(parcels, s, forcedBbl);
      if (rec) {
        // HOW LONG THE LISTING RUNS (step 6.09). A sale against a deadline is
        // listed to that deadline: the can-wait clock's own end, the month the
        // sale first fell due plus the fund's extension (FUND_EXTENSION_M: two
        // one-year extensions, ILPA / Preqin terms); never less than a sale takes from
        // the decision to the deed (execSellM [D]), so a deed listed on the
        // last day of its extension still gets one marketing period. A non-core
        // disposal has no deadline: it is discretionary (above), so it runs one
        // listing term (LISTING_TERM_M). Both were a random 9-16 months.
        const listExpiresM = recycle ? s.month + LISTING_TERM_M : Math.max(dueFrom + FUND_EXTENSION_M, s.month + execSellM());
        // The roll this deed conveys, at this firm's operating grade — the
        // same quantity the tape's own asks use. See conveyedValue.
        const v = conveyedValue(s, rec, forcedBbl, false, assetGrade(r, rec));
        // QUIET TREATY. Patient capital and offshore money often sell without
        // ever hitting the tape — the century report found 0/57k deeds flagged
        // off-market while the weighting branch sat dead. About two in five
        // mandate exits for those styles close privately to another firm.
        const quietStyle = r.style === "family" || r.style === "foreign" || r.style === "core";
        // A SELLER AGAINST A DEADLINE must sell, but not for less than clears
        // the loan on the building (propmarket.ts sellerTerms).
        const terms = sellerTerms(s, parcels, r, rec, forcedBbl, v, "forced", assetGrade(r, rec));
        const whyId = why(s, {
          k: "market.list", a: "rival", aid: r.id, name: r.name, bbl: forcedBbl,
          n: { ask: terms.ask, heldM: s.month - (r.heldSince?.[forcedBbl] ?? r.bornM ?? 0) },
          t: `${r.name} must sell ${rec.address}: ${recycle ? "non-core, too small for its book" : r.style === "merchant" ? "a merchant builder's exit" : `fund life — held ${Math.round((s.month - (r.heldSince?.[forcedBbl] ?? r.bornM ?? 0)) / 12)} years`}`,
        });
        // THE QUIET TREATY: one buyer, rung privately — the firm whose own
        // number is highest — and the two split the difference between the
        // seller's reservation and that number (a bargain struck by two
        // sides who both know it is a deal). It was taken on a 40% coin by
        // the quiet styles. The seller now prices the choice (2026-11-10): an
        // open sale to the same room goes at about the second-best number
        // (an English auction's price, never under its reserve), so it rings
        // the top buyer when the split is worth at least that — the privacy
        // costs it nothing — and lists when competition would pay more.
        let quiet: { price: number; top: (ReturnType<typeof bidRound>)["bids"][number] } | null = null;
        if (quietStyle) {
          // the seller's own reservation is the floor a firm short of its number must fund (bidRound)
          const round = bidRound(s, parcels, rec, { bbl: forcedBbl, ask: Math.max(1, v), reserve: terms.reserve });
          const [top, second] = [...round.bids].sort((a, b) => b.max - a.max);
          const price = top && top.max >= terms.reserve ? Math.round((terms.reserve + top.max) / 2 / 1000) * 1000 : 0;
          if (price > 0 && price >= Math.max(terms.reserve, second?.max ?? 0)) quiet = { price, top };
        }
        if (quiet) {
          const buyer = rivalBuys(s, parcels, rec, quiet.price, quiet.top.r, undefined, true);
          if (buyer) {
            // A private sale near you is news whenever it happens (stakeIn); it was a 25% coin.
            if (stakeIn(s, parcels, rec, r.id)) {
              s.news.unshift({
                q: s.month, kind: "deal",
                text: `${r.name} sold ${rec.address} quietly to ${buyer.name} — never listed.`,
              });
            }
          } else {
            // Nobody would take it privately; fall through to the open tape.
            void rrange(s, 9, 16, "rivals");   // the old term's draw, kept so the stream does not re-roll
            s.listings.push({
              bbl: forcedBbl,
              ask: terms.ask, reserve: terms.reserve, whyId,
              listedM: s.month, expiresM: listExpiresM,
              sellerId: r.id,
              reason: recycle ? "non-core" : "fund-life",
            });
          }
        } else {
          // A seller against a deadline does not get to hold out for a number.
          void rrange(s, 9, 16, "rivals");   // the old term's draw, kept so the stream does not re-roll
          s.listings.push({
            bbl: forcedBbl,
            ask: terms.ask, reserve: terms.reserve, whyId,
            listedM: s.month, expiresM: listExpiresM,
            sellerId: r.id,
            reason: recycle ? "non-core" : r.style === "merchant" ? "merchant" : "fund-life",
          });
          // AND A ROUTINE LISTING IS NOT NEWS EITHER. A fund reaching the end of
          // its hold and putting a building up is the most ordinary thing on this
          // street; it was running at 3.1 items a year, every one of them about a
          // corner the player had never looked at. Same rule as the trades — see
          // stakeIn. The listing itself still appears on the tape, which is where
          // a buyer looks for buildings.
          // (It was printed on a 30% coin among those; the stake is the test.)
          if (stakeIn(s, parcels, rec, r.id)) {
            s.news.unshift({
              q: s.month, kind: "deal",
              text: `${r.name} has put ${rec.address} on the market. `
                + (r.style === "merchant"
                  ? "Merchant builder exit."
                  : `Fund-life sale after ${Math.round((s.month - (r.heldSince?.[forcedBbl] ?? 0)) / 12)} years`
                    + `${cycleDown(s.econ) > 0.5 ? ", into a weak market" : ""}.`),
            });
          }
        }
      }
    }
    // --- the hold/sell review (PARITY_PLAN.md P2, 2026-11-06) --------------
    //
    // A FIRM SELLS WHEN SELLING IS WORTH MORE THAN KEEPING. This used to be a
    // coin: `rng < trimBase`, a base hazard scaled by the cycle's heat, the
    // firm's Hold and Discipline numbers, a soft book and its plan — a
    // building went to the tape because a die said so, and the weakest ticket
    // was the one that went. The player decides by looking at what a building
    // would fetch against what it is worth to them. So does every firm now.
    //
    // Each building is reviewed once a year, in its own month (an asset
    // manager's annual hold/sell analysis; the month is fixed per firm and
    // deed, never drawn). The firm reads what the building would fetch — the
    // appraisal the tape supports (`conveyedValue`), the same broker's opinion
    // the player is shown — against its own reservation (`sellerTerms`: what
    // the building is worth to it to keep, on its own capital and beliefs,
    // plus the tax a sale crystallises and the cost of selling). When the
    // market covers that, it lists; whether it trades is the month's bid round.
    // Selling into strength is no longer a coefficient: in a hot market the
    // bidders' numbers rise past the holder's, and the holder sells.
    //
    // THE MANDATE'S LEVERAGE TEST, AT THE QUARTER'S END (step 6.13). A fund's
    // documents cap its leverage (mind.ltvMax) and the manager reports against
    // the cap quarterly [S~: LPA and fund-guideline leverage limits are tested
    // on the quarterly valuation]. A book over it is cured, not fire-sold:
    //  1. the surplus pays debt down first: cash beyond what the year's
    //     obligations need (positionOf's reserve) goes to the dearest debt
    //     (rivalDebt.ts payDown);
    //  2. then it lists, on VOLUNTARY terms (what keeping each is worth to it),
    //     the deeds that cost it least to sell — (keep reserve - broker's
    //     value) over the net proceeds, as a fund at term ranks them
    //     (windDown) — until the book after those sales is back at its target
    //     (mind.ltvTarget) [D].
    // Forced terms come only from the lender: the ladder at a balloon
    // (tickMaturities), a balloon it cannot meet (maturityWindow), arrears.
    // A breach of the mandate is a matter between the manager and its
    // investors, who want it cured at a full price. This replaces a cushion
    // under the style's cap scaled by Discipline (and doubled when rates
    // rose), the thesis's deleverage, and a "compelled" seller over the
    // style's cap who sold on forced terms.
    const toSell: string[] = [];
    if (!r.stressMs && !r.rules?.includes("neverSells")) {
      const ceiling = ltvCeiling(s, r), aim = ltvAim(s, r);
      if (s.month % 3 === 2 && lev > ceiling && aum > 0) {
        const surplus = Math.floor(r.cash - positionOf(s, parcels, r).reserve);
        if (surplus > 0 && r.debt > 0) {
          const paid = payDown(s, r, Math.min(surplus, r.debt));
          if (paid > 0) { r.cash -= paid; mleg(s, rk(r), "cash", -paid, "repay", "bank:*"); }
        }
        // what the book is after the sales already on the market
        let debtAfter = r.debt, aumAfter = aum;
        for (const l of s.listings) {
          if (l.sellerId !== r.id) continue;
          debtAfter -= rowOn(s, r, l.bbl)?.balance ?? 0;
          aumAfter -= Math.max(0, l.ask);
        }
        const cands: { b: string; v: number; cost: number }[] = [];
        if (aumAfter > 0 && debtAfter / aumAfter > aim) {
          for (const b of r.bbls) {
            if (wound.has(b) || s.holdings[b] || s.listings.some((l) => l.bbl === b)) continue;
            if (s.developments?.[b] || (s.cityJobs ?? []).some((j) => j.bbl === b)) continue;
            const recB = resolveRec(parcels, s, b);
            if (!recB || recB.class === "land" || !recB.bldgArea) continue;
            const vB = conveyedValue(s, recB, b, false, assetGrade(r, recB));
            if (!(vB > 0)) continue;
            const keep = sellerTerms(s, parcels, r, recB, b, vB, "voluntary", assetGrade(r, recB));
            const proceeds = vB - streetSaleCost(vB, s) - (rowOn(s, r, b)?.balance ?? 0);
            cands.push({ b, v: vB, cost: (keep.reserve - vB) / Math.max(1, proceeds) });
          }
          cands.sort((x, y) => x.cost - y.cost || (x.b < y.b ? -1 : x.b > y.b ? 1 : 0));
        }
        for (const c of cands) {
          if (!(aumAfter > 0 && debtAfter / aumAfter > aim)) break;
          toSell.push(c.b);
          debtAfter -= rowOn(s, r, c.b)?.balance ?? 0;
          aumAfter -= c.v;
        }
      }
      for (const b of r.bbls) {
        // A firm harvesting its book (strategy.ts) reviews every quarter: it
        // has decided to realise, and is marketing rather than waiting.
        const every = r.thesis?.kind === "harvest" ? 3 : 12;
        if (Math.floor(hash01(`${r.id}:review:${b}`) * every) !== s.month % every) continue;
        // a deed past its fund's term, or ahead of a balloon it cannot meet,
        // is reviewed every month (windDown, maturityWindow)
        if (wound.has(b) || toSell.includes(b) || s.holdings[b] || s.listings.some((l) => l.bbl === b)) continue;
        if (s.month - (r.heldSince?.[b] ?? r.bornM ?? 0) < 12) continue;
        const recB = resolveRec(parcels, s, b);
        if (!recB || recB.class === "land" || !recB.bldgArea) continue;
        if (s.developments?.[b] || (s.cityJobs ?? []).some((j) => j.bbl === b)) continue;
        const vB = conveyedValue(s, recB, b, false, assetGrade(r, recB));
        const keep = sellerTerms(s, parcels, r, recB, b, vB, "voluntary", assetGrade(r, recB));
        if (vB > 0 && keep.reserve <= vB) toSell.push(b);
      }
    }
    for (const bbl of toSell) {
      const rec = resolveRec(parcels, s, bbl);
      if (rec && !s.holdings[bbl] && !s.listings.some((l) => l.bbl === bbl)) {
        const v = conveyedValue(s, rec, bbl, false, assetGrade(r, rec));
        // EVERY SALE HERE IS ON VOLUNTARY TERMS: what the building is worth to
        // it to keep, as any willing seller's reservation is — a review's sale
        // and a mandate's cure alike (step 6.13; forced terms are the lender's,
        // tickMaturities and maturityWindow). Pricing a seller under no
        // lender's compulsion as forced let a lone buyer take a building at a
        // quarter of its appraisal and printed it as a voluntary sale
        // (SHOCK_TESTS_PLAN.md finding 1).
        const terms = sellerTerms(s, parcels, r, rec, bbl, v, "voluntary", assetGrade(r, rec));
        // THE CORNER COMES BACK. If this is a building they took out from
        // under a live negotiation of yours, it does not hit the tape — they
        // ring you first, because a firm that knows you wanted it once knows
        // you are the shortest route to a clean close. This is the whole payoff
        // of losing a deal to somebody with a name.
        const beat = (s.beaten ?? []).find((b) => b.bbl === bbl && b.firmId === r.id);
        if (beat && !s.approaches[bbl]) {
          const ask = Math.max(terms.ask, Math.round(v / 1000) * 1000);
          // THE SAME RULE THE BROKER'S PHONE OBEYS. This channel always prices
          // over appraisal — that is what the grudge is worth to them — so it
          // is exactly the one the owner's rule is about: never pitch a
          // principal above appraisal on an ordinary yield. If the number does
          // not stand up against the tape they still sell it, they just sell it
          // the ordinary way instead of ringing you first. See `worthTheCall`.
          //
          // Stamped before it is judged, for the reason written out in
          // tickBrokerCalls: the gate reads the disclosed roll, and judging
          // before stamping would underwrite the class model and then hand the
          // player the real one.
          s.approaches[bbl] = stampApproach(s, rec, { q: s.month, refused: false, ask, inbound: true });
          if (!worthTheCall(s, parcels, rec, bbl, ask, v)) { delete s.approaches[bbl]; continue; }
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `${r.name} offers you ${rec.address} (they outbid you in ${monthLabel(beat.m)}). `
              + `Paid ${money(beat.theirs)}; asking ${money(ask)}. First look before the tape.`,
          });
          continue;
        }
        // a willing seller asks a willing seller's price — and puts their name
        // on the listing, the same as a fund-life exit does. It runs one
        // listing term (LISTING_TERM_M, step 6.09; it was a random 6-12
        // months), and a voluntary seller withdraws it sooner when a round
        // fails with the ask already at its reserve (actions.ts
        // tickListingAbsorption: the market has answered).
        void rrange(s, 6, 12, "rivals");   // the old term's draw, kept so the stream does not re-roll
        s.listings.push({
          bbl, ask: terms.ask, reserve: terms.reserve,
          listedM: s.month, expiresM: s.month + LISTING_TERM_M,
          sellerId: r.id,
          reason: "voluntary",
        });
      }
    }

    // --- trouble ---------------------------------------------------------
    // ONE WAY TO DIE, AND IT IS THE ONLY ONE A LENDER CAN ACT ON: they stopped
    // paying. The mark-to-market test that used to sit here — `ltvNow >
    // maxLtv + 0.05` for thirty months and the firm was struck off — is not a
    // term in any mortgage. A borrower current on debt service does not
    // default because a valuer revised an opinion, and the measurement said
    // that is exactly what was happening: the dying cohort was at 0.39
    // leverage with money in the bank five years out and was killed by a 44%
    // fall in the whole city's marks. See the block above `TERM_DESKS`.
    //
    // What is left is the honest test and it is severe enough on its own: NOI
    // does not cover interest, the line has no room left on it, and nobody
    // will put more equity in. That is a firm that cannot pay, and the clock
    // that runs on it is the same statute and the same court calendar the
    // player's own default runs on — NOTICE_M to cure, FORECLOSE_M once they
    // have filed. There is not one foreclosure calendar for you and a
    // different invented one for them.
    // AND A FIRM WITH NOTHING LEFT TO SELL GOES ON THE SAME CLOCK, NOT OFF A
    // CLIFF.
    //
    // This used to strike a firm off the month its book emptied and its debt
    // exceeded its cash — no notice period, no cure, no missed payment. It was
    // written to close a real hole (a bookless firm escaped the old stress test
    // forever, because that test only ran while there were buildings to sell),
    // and it closed it by inventing a second way to die that the paragraph
    // above says does not exist.
    //
    // Measured, 6 seeds x 100 years with the world kept alive: 135 deaths, 75
    // through the notice-and-foreclose calendar and 60 — 44% — through that
    // line. THIRTY-THREE of those 60 had `stressMs === 0`: they had never
    // missed a payment. The route was direct, because deed-in-lieu fires while
    // a firm is current: 357 of 505 handbacks happened with cash at or above
    // zero, 105 of them on a firm holding exactly one building. Give the last
    // building back at a balloon and this line struck you off the same month.
    //
    // Swapping "your LTV got high" for "your book got small" is not what was
    // asked for, and the old test at least gave thirty months.
    //
    // A borrower with no collateral and money still owed is not dead. He is
    // unsecured, and unsecured debt is collected on a calendar: the same
    // NOTICE_M to cure and FORECLOSE_M to file that everyone else gets. With no
    // buildings there is no NOI, so interest and amortisation drain the account
    // every month (see the debt service above, which is charged whether or not
    // anything is standing) — the clock still runs out, and quickly. It is now
    // legible as a wind-up rather than a disappearance.
    // THE REVOLVER.
    //
    // A cash shortfall is not a failure while there is room on the book, and
    // no firm in this business has ever sold a building at sixty-eight cents
    // because it was forty thousand dollars short in March. It draws on its
    // line, up to its own covenant, and it deals with the problem when the
    // problem is a real one.
    //
    // Without this the stress path fired on `cash < 0` while a firm's LTV was
    // FALLING — a shop amortising itself into a squeeze was marked distressed,
    // fire-sold for thirty months and died solvent. Measured: twelve firms
    // failed per fifty-year run and the two styles that actually compete with
    // the player were extinct nine years in ten.
    //
    // AND THE ROOM IS `lineRoom`, which is now the same question asked in the
    // same place the balloon ladder asks it — two walls, the firm's covenant
    // and what the market will advance against the book's own income. It used
    // to be the covenant alone, which is a borrowing capacity read out of a
    // personality table with no lender in the room; a firm whose income has
    // stopped covering its debt service cannot draw a line either.
    if (r.cash < 0 && r.bbls.length) {
      const room = lineRoom(s, r, aum, noiYr, landV);
      const draw = Math.min(Math.max(0, room), Math.round(-r.cash + aum * 0.004));
      if (draw > 0) drawLine(s, r, draw);
    }
    // WHICH LOANS WENT UNPAID (rivalDebt.markPayments): what the account is
    // short after the line falls on the buildings that carry themselves least.
    r.yrStressMax = Math.max(r.yrStressMax ?? 0, r.stressMs ?? 0);
    markPayments(s, r, Math.max(0, -r.cash), svc.byRow,
      (b) => byBbl[b]?.noi ?? 0, (b) => extendedTo(r, b) !== undefined);
    // A NEGATIVE BALANCE AFTER THE LINE IS A MISSED PAYMENT. Not a mark, not a
    // covenant — money that was owed this month and did not go out. That is
    // the only thing that starts a clock in this business.
    //
    // AND SO IS A CALLED LOAN THE ACCOUNT COULD NOT CLEAR. When the last
    // building goes, the lender calls what is left (settleEmptyBook) and the
    // account is swept to zero against it. A balance of exactly zero with the
    // call still unpaid read here as "current", reset the arrears clock to
    // nothing, and gave an insolvent shell a fresh calendar: measured, a firm
    // six months in arrears sold its last deed, kept $590K owed with no cash
    // and no income, and sat on the street at negative equity with its clock
    // at zero (test/rival-husks.mjs, seed 22, month 81). The call is a
    // payment demanded and not made; the clock keeps running.
    const calledShort = !r.bbls.length && r.debt > 0 && r.cash <= 0
      && !(s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
    if (r.cash < 0 || calledShort) {
      r.stressMs = (r.stressMs ?? 0) + 1;
      if (r.stressMs === 1) milestone(s, r, `Fell behind on its debt with ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"} on the book`);
      // 0. THE DEEP-POCKETED BACKER (a quirk, hidden until used): a parent
      //    company or an old fortune behind the firm commits fresh equity once,
      //    the first time it misses a payment. It arrives as commitment the
      //    firm can call, through the same well as its LPs — not as cash from
      //    nowhere — and it is used up.
      if (r.quirks?.includes("backer") && r.backerUsedM === undefined) {
        r.backerUsedM = s.month;
        mleg(s, rk(r), "uncalled", Math.round(Math.max(aum * 0.08, -r.cash * 2)), "commit", "x:backer");
        r.uncalled = (r.uncalled ?? 0) + Math.round(Math.max(aum * 0.08, -r.cash * 2));
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${r.name} missed a payment — and somebody behind it wrote a cheque. A silent backer committed fresh equity.`,
        });
      }
      // 1. RING THE INVESTORS FIRST, because a protective call is cheaper than
      //    anything else on this list and it is what actually happens. A
      //    sponsor with a record to trade on covers the arrears and a month or
      //    two of running, and does not sell a building over a bad quarter.
      //    AND ONLY FOR MONEY THAT CURES THE ARREARS. The well is recallable
      //    once; a call that leaves the borrower still short has bought a month
      //    of nothing and spent the only rescue the vehicle had. So the test is
      //    the shortfall itself — cover the missed payment or do not convene.
      const need = -r.cash + Math.round(aum * 0.004);
      const got = recallable(r) >= -r.cash ? callCapital(s, r, need) : 0;
      if (got > 0 && r.cash >= 0 && newsChance(s, "call:" + r.id, 0.2)) {
        s.news.unshift({
          q: s.month, kind: "event",
          text: `Capital call · ${r.name} · ${money(got)} from partners; no forced sale.`,
        });
      }
      // 2. SELL SOMETHING. The one that covers the hole, not one drawn out of a
      //    hat — see marketAssetToRaise for what the old random pick cost.
      if (r.cash < 0 && r.stressMs % 2 === 0 && r.bbls.length) {
        // and where no sale raises cash, shed the building that bleeds most as a short sale
        if (!marketAssetToRaise(s, parcels, r, need)) listShortSale(s, parcels, r);
      }
      // 3. HAND ONE BACK once the desks have filed. This is the move that stops
      //    the spiral: a forced sale at seventy-eight cents retires debt at par
      //    against a book marked at a hundred, so every one of them RAISED
      //    leverage and cut the income that was servicing it — the firm could
      //    only ever accelerate. Giving the keys back removes the asset AND the
      //    loan AND the interest on it in one move, and on non-recourse paper
      //    the shortfall stops being the borrower's problem at the door.
      //    Each note in default is its own lender's case, so after notice one
      //    goes every quarter, not just twice (2026-10-14).
      if (r.stressMs >= NOTICE_M && (r.stressMs - NOTICE_M) % 3 === 0 && r.bbls.length) {
        deedInLieu(s, parcels, r, `They have missed ${r.stressMs} months of debt service and could not cure.`);
      }
      // 4. AND WHEN THE CALENDAR RUNS OUT, the desks stop taking assets one at
      //    a time and take the relationship. Same clock as the player's.
      if (r.stressMs > NOTICE_M + FORECLOSE_M) {
        r.failedM = s.month;
        r.endReason = "failed";
        milestone(s, r, `Went under — ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"} to the lenders`);
        chargeSponsorFailure(s, parcels, r);
        s.news.unshift({
          q: s.month, kind: "warn",
          text: r.bbls.length
            ? `${r.name} is finished — ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"} go to the lenders. `
              + `No payment in ${r.stressMs} months; partners stopped answering; no extension. Receiver sales to follow.`
            : `${r.name} is wound up. Last building handed back earlier; `
              + `${r.stressMs} months in arrears, no collateral left for the receiver.`,
        });
      }
    } else if (r.stressMs || r.dumped) {
      // THE STRETCH IS OVER, so the count of buildings dumped in it goes back
      // to zero. This used to be reachable only through `r.stressMs` being
      // truthy, which cannot happen for a firm that never went into arrears —
      // and the extension branch above could put a solvent firm's building on
      // the tape, so `dumped` ran to 22 on a shop with money in the bank and
      // the news line called it "their 22nd building on the tape this stretch".
      // The branch that did that is gone; this is the belt to its braces.
      if ((r.stressMs ?? 0) > 1) milestone(s, r, `Caught up on its debt after ${r.stressMs} months behind`);
      r.stressMs = 0;
      r.dumped = 0;
    }

    // SOLVENT HUSKS RETIRE. A firm that has sold its last building, cleared
    // its debt, and is not in arrears used to sit on the leaderboard forever —
    // 52% of "alive" firms at year 100 in the century report. Failure only
    // ran through the notice calendar; solvent emptiness fell between both
    // tests. Give them two years to redeploy (or burn remaining dry powder),
    // then wind the vehicle up. New funds start empty: they are exempt until
    // they have either held a deed or exhausted their uncalled capital.
    // A BUILDER BETWEEN SCHEMES IS NOT A HUSK: a merchant sells what it built
    // and waits for the next site. Its exit is its own team's record (step 7
    // PR 7.17, dev.ts tickBuilderFirms): at the January sizing, a year of
    // looks with no pencil and nothing on its books winds it up; and an
    // office it cannot pay for closes it above. (The fifteen-year timer went.)
    if (r.builderProf && r.failedM === undefined && r.bbls.length === 0) {
      r.emptyMs = 0;
    } else if (r.failedM === undefined && r.bbls.length === 0 && (r.debt ?? 0) <= 0 && (r.cash ?? 0) >= 0 && !(r.stressMs)) {
      const everDeployed = (r.basis ?? 0) > 0 || (r.distributed ?? 0) > 0 || (r.aum ?? 0) > 0;
      // Dry powder is what it may still call for a deal (dealCallable): none
      // left, or its investment period over. An empty firm has no building
      // to call follow-ons for, so commitments it can no longer call for a
      // purchase are not powder. Reading only the uncalled balance, a blind
      // pool that never bought kept its clock at 0 for ever on a crumb of
      // commitments: seed 22, months 113-192, Ravensworth Development (a REIT
      // born at month 85) with $255 uncalled, and on the capital2 merge
      // Moresby & Co. (born 71) with $11,544 from month 100 to the end.
      const dryPowderGone = dealCallable(s, r) <= 0 && (s.month - (r.fundM ?? r.bornM ?? 0)) > 36;
      if (everDeployed || dryPowderGone) {
        r.emptyMs = (r.emptyMs ?? 0) + 1;
        if (r.emptyMs > 24) {
          returnCapital(s, r);
          r.failedM = s.month;
          r.endReason = "woundUp";
          s.news.unshift({
            q: s.month, kind: "event",
            text: `${r.name} has wound up. Last building sold, debt clear; `
              + `remaining capital returned to partners.`,
          });
        }
      } else {
        r.emptyMs = 0;
      }
    } else if (r.bbls.length > 0) {
      r.emptyMs = 0;
    }
  }
}

/**
 * Somebody else takes the deal. Called from listing absorption so the buyer
 * has a name — losing a building to Kestrel Capital twice in a year is
 * information, and "another buyer" was not.
 *
 * Returns the firm that bought it, or null if the money in the room today
 * could not close.
 */
/**
 * HOW MANY FIRMS COULD ACTUALLY CLOSE THIS, AT THIS PRICE, TODAY.
 *
 * Not how many would like to — how many pass the same two tests the player
 * passes: the equity is in the account with a working reserve left over, and
 * the debt is lendable against the book they already carry. This is the depth
 * of the bid, and it is the number that decides whether a discount survives
 * contact with the market.
 */
export function qualifiedBuyers(s: GameState, rec: ParcelRecord, price: number): number {
  const seller = ownerOf(s, rec.bbl);
  const ci = Math.max(0.4, Math.min(1.25, s.econ.creditIdx ?? 1));
  const loan = acquisitionLoan(s, rec, price);
  let n = 0;
  for (const r of livingRivals(s)) {
    if (r === seller) continue;
    const st = paramsOf(r);
    if (st.classes && !st.classes.includes(rec.class)) continue;
    const equity = price - loan(r, ci);
    if (r.cash < equity + Math.max(500_000 * dollarLevel(s.econ), r.cash * 0.05)) continue;
    const aumAfter = (r.aum ?? 0) + price;
    const debtAfter = r.debt + (price - equity);
    if (aumAfter > 0 && debtAfter / aumAfter > ltvCeiling(s, r)) continue;
    n++;
  }
  return n;
}

/**
 * WHAT A DESK WILL ACTUALLY LEND THIS FIRM AGAINST THIS BUILDING, TODAY.
 *
 * The street used to borrow `price * min(targetLtv, maxLtv)` — a number out of
 * its own personality table, with no lender in the room at all. The player has
 * never been able to do that: every acquisition loan is sized on the advance
 * rate AND on coverage AND on debt yield, at a named desk with its own capital,
 * and is routinely smaller than the LTV alone would suggest. So an opportunistic
 * shop wrote itself 88% of the price of a building yielding 6.8% while paying
 * the index plus 190bps — debt service of about 7% of the asset against income
 * of 6.8%, structurally negative from the day of the closing, on paper no desk
 * in this engine would have written for anybody. That is not a risk appetite,
 * it is a credit market that only exists for one of the two borrowers, and it
 * is most of why the styles with committed rescue capital were the ones dying.
 *
 * The income underwritten is `inPlace`: the disclosed rent roll where the
 * building came to market with one, which is the same number the player's own
 * lender reads off the same offering memorandum. Measured across 7,284
 * rival-held buildings, the class model's estimate of a building's income runs
 * 45% above what a roll on it actually produces — 84.4% occupancy against
 * 72.6% — so underwriting the estimate is underwriting income nobody collects.
 *
 * Returned as a closure because the price and the roll are properties of the
 * DEAL and want computing once, while the covenant is a property of the FIRM.
 */
function acquisitionLoan(s: GameState, rec: ParcelRecord, price: number): (r: Rival, ci: number) => number {
  const noi = inPlace(rec, s, rec.bbl, price).noi;
  // THE SAME STAB VIEW THE PLAYER'S BRIDGE DESK READS. Without it Cordage
  // sized the street on in-place income alone and a lease-up was unfinanceable
  // for everyone but the player — see streetRefiProceeds. Grade is the
  // building's own condition (no firm owns it yet).
  const stab = stabViewFor(rec, s.econ, initialCondition(rec), price);
  // SPEED (2026-11-12): the loan depends on the firm only through its cap, and
  // the street's firms share a handful of caps; each is sized once.
  const byCap = new Map<number, number>();
  return (r, ci) => {
    // In a shut credit market the loan is smaller, so the cheque is bigger —
    // which is exactly why a downturn is when a disciplined buyer with cash
    // gets to name their price.
    // (the leverage the firm puts on a deal: dealLtvCap)
    const cap = dealLtvCap(s, r) * (ci < 0.8 ? 0.82 : 1);
    let p = byCap.get(cap);
    if (p === undefined) { p = streetRefiProceeds(s, price, noi, cap, stab).principal; byCap.set(cap, p); }
    return Math.min(price, p);
  };
}

/**
 * THE MOST A FIRM WOULD PAY FOR A DEED NOBODY HAS LISTED: its best plan's
 * value (plans.ts) — a building at its appraisal, a lot built on or banked.
 * Zero when its mandate has no plan for it.
 */
export function firmMaxPrice(s: GameState, r: Rival, rec: ParcelRecord, parcels?: ParcelTable): number {
  // its best plan for the deed, at its appraisal (plans.ts firmLimit): the
  // same number it would bid in a sale's room
  return firmLimit(s, parcels, r, rec)?.max ?? 0;
}
/**
 * THE FUND PUT `amt` OF ITS OWN EQUITY TO WORK (Rival.fundDeployed). Written
 * at each place a raised vehicle's money goes into a building: a purchase's
 * equity and closing, a portfolio or a package, a company taken private (net
 * of the cash it came with), a frame, an auction lot, a note bought into its
 * deed, a job's day-one equity and its later draws. A firm from the opening roster (no `uncalled`)
 * keeps no ledger. Mutates `r`.
 */
export function noteDeployed(r: Rival, amt: number): void {
  if (r.uncalled === undefined || !(amt > 0)) return;
  r.fundDeployed = Math.round((r.fundDeployed ?? 0) + amt);
}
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
export function rivalPeriodOpen(s: GameState, r: Rival): boolean {
  if (r.uncalled === undefined || r.fundEndM !== undefined) return false;
  const h = horizonOf(s, r);
  return s.month < (h.kind === "closed_end" ? h.investEndM : fundVintageM(s, r) + FUND_INVEST_M);
}
/**
 * The month a closed-end fund's investment period ends, while one runs
 * (rivalPeriodOpen): its mind's investEndM (step 6.07). None for evergreen
 * money (no period), once it is over, or once its LPs have ended it. The
 * card's date, the team's pace and the LPs' pressure read this (positionOf,
 * teamOf, deployRamp), so they say what the engine does.
 */
export function rivalPeriodEndM(s: GameState, r: Rival): number | undefined {
  if (!rivalPeriodOpen(s, r)) return undefined;
  const h = horizonOf(s, r);
  return h.kind === "closed_end" ? h.investEndM : undefined;
}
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
export function deployRamp(s: GameState, r: Rival): number {
  const end = rivalPeriodEndM(s, r);
  if (end === undefined || r.fundDeployed === undefined || !((r.fundSize ?? 0) > 0)) return 0;
  const f0 = fundVintageM(s, r);
  const { nextReviewM } = deploymentPace(f0, end, r.fundSize!, r.fundDeployed, s.month);
  if (!lpWouldEndPace(f0, end, r.fundSize!, r.fundDeployed, nextReviewM)) return 0;
  return Math.max(0, 1 - (nextReviewM - s.month) / FUND_LP_REVIEW_M);
}
/**
 * How much less a fund behind its pace asks of a deal, in points: the
 * management fee it earns on each dollar it invests (FUND_MGMT_FEE, 1.25%
 * a year, on invested capital once the period closes) — the most a sponsor
 * can give up and still be paid to deploy — scaled by the deadline (its LPs'
 * next review, deployRamp).
 */
export function deployDiscountPp(s: GameState, r: Rival): number {
  return 100 * FUND_MGMT_FEE * deployRamp(s, r);
}
/** How much harder a fund behind its pace hunts: up to three times its ordinary calls at its LPs' next review (deployRamp). Shape, stated. */
export function deployPressure(s: GameState, r: Rival): number {
  return 1 + 2 * deployRamp(s, r);
}
/** A firm whose sheet buys dirt to hold for the town to grow into. */
export const landBanker = (r: Rival) => !!r.sheet && r.sheet.land >= 70;
/** How hard a firm hunts, and how the credit window moves it — for the off-market desk. */
export function styleHunt(r: Rival): { appetite: number; procyclical: number; contra: number } {
  const st = paramsOf(r);
  return { appetite: st.appetite, procyclical: st.procyclical, contra: st.contra };
}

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
export function dealCallable(s: GameState, r: Rival): number {
  if (r.uncalled === undefined || !(r.uncalled > 0)) return 0;
  return rivalPeriodOpen(s, r) ? r.uncalled : 0;
}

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
export function callForShort(s: GameState, r: Rival, short: number): number {
  if (!(short > 0)) return 0;
  const c = Math.min(dealCallable(s, r), Math.max(short, 100_000));
  return c >= 100_000 ? c : 0;
}

/** The credit market's reading the closing desks lend on, inside the band they lend over. */
function closingCi(s: GameState): number {
  return Math.max(0.4, Math.min(1.25, s.econ.creditIdx ?? 1));
}
/** WHAT A CLOSING TAKES FROM THE BUYER'S OWN MONEY: the price the loan does not cover, and the closing costs (BUY_CLOSING). */
function closingCheque(price: number, debt: number): number {
  return price - debt + Math.round(price * BUY_CLOSING);
}
/**
 * The cheque this firm would write to close on this deed at this price, on
 * the loan the desks would write it at the closing (acquisitionLoan): what a
 * deal it has bid or signed for holds of its money until it closes
 * (contractedEquity). A deed the town can no longer resolve gets no loan.
 */
function contractCheque(s: GameState, parcels: ParcelTable, r: Rival, bbl: string, price: number): number {
  const rec = resolveRec(parcels, s, bbl);
  return closingCheque(price, rec ? acquisitionLoan(s, rec, price)(r, closingCi(s)) : 0);
}

/**
 * The money a closing needs, and where it comes from. `held`: the cheques
 * the firm's other bids and contracts hold (contractedEquity) — the call and
 * the line draw are sized for what the account cannot pay once they are set
 * aside, so a test of `cash - held + call + draw >= need` is the firm's whole
 * purse against all of its deals. The closing itself passes none: it pays
 * from the account it has, and the held deal draws when it closes.
 */
function closingFinance(s: GameState, parcels: ParcelTable, r: Rival, price: number, debt: number, held = 0) {
  const closing = Math.round(price * BUY_CLOSING);
  const equity = price - debt;
  const reserve = reserveOf(s, parcels, r);
  // Prefer this month's tickRivals mark. Remaking the whole book here was
  // the cost of every contested sale and the main spike inside a Year click.
  let aum = r.aum, noiYr = r.markNoi, landV = r.markLand;
  if (aum === undefined || noiYr === undefined || landV === undefined) {
    const m = markRival(s, parcels, r);
    aum = m.aum; noiYr = m.noiYr; landV = m.landV;
  }
  const room = Math.max(0, lineRoom(s, r, aum, noiYr, landV));
  const need = closingCheque(price, debt) + reserve;
  // the LPs' money first (a capital call, at least a partnership's minimum), then the corporate line
  const free = r.cash - held;
  const short = Math.max(0, need - free);
  const call = callForShort(s, r, short);
  return { debt, equity, reserve, closing, need, call, draw: Math.max(0, Math.min(room, need - free - call)), aum };
}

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
export function rivalCanClose(
  s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, price: number, distress = false,
): boolean {
  if (r.failedM !== undefined || r.stressMs) return false;
  if (ownerOf(s, rec.bbl) === r) return false;
  if (r.sheet && fitOf(s, parcels, r, rec, distress) <= 0) return false;
  // a free place in its acquisition team, as rivalBuys asks at the closing
  if (dealRoom(s, r, rec.bbl) <= 0) return false;
  const held = contractedEquity(s, parcels, r, rec.bbl);
  const fin = closingFinance(s, parcels, r, price, acquisitionLoan(s, rec, price)(r, closingCi(s)), held);
  return r.cash - held + fin.call + fin.draw >= fin.need;
}

/**
 * THE DEBT AND EQUITY ON ONE CHEQUE FOR A WHOLE BOOK. The debt is what a desk
 * would underwrite against the package's own in-place income at this firm's
 * leverage, not a personality LTV — the same hole acquisitionLoan closed for
 * single assets.
 */
export function packageFinance(s: GameState, parcels: ParcelTable, r: Rival, bbls: string[], price: number) {
  const ci = Math.max(0.4, Math.min(1.25, s.econ.creditIdx ?? 1));
  let noi = 0;
  for (const b of bbls) {
    const rec = resolveRec(parcels, s, b);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    noi += Math.max(0, inPlace(rec, s, b, price / Math.max(1, bbls.length)).noi);
  }
  const cap = dealLtvCap(s, r) * (ci < 0.8 ? 0.82 : 1);
  const debt = Math.min(price, streetRefiProceeds(s, price, noi, cap).principal);
  return { debt, equity: price - debt };
}

/**
 * MONEY ALREADY SPOKEN FOR. A firm that has signed a contract on one of your
 * buildings has its equity for that closing earmarked: it does not spend it on
 * the tape in the meantime and then find it cannot close (bid-counter caught
 * exactly that — a signed buyer bought three offices in the month before its
 * closing and walked). The equity and closing costs on every live contract it
 * holds, other than the deed being asked about.
 */
export function contractedEquity(s: GameState, parcels: ParcelTable, r: Rival, exceptBbl?: string): number {
  let held = 0;
  for (const d of dealsInHand(s, r, exceptBbl)) {
    // A STANDING OFFER IS MONEY SPOKEN FOR, not only a signed contract. A buyer
    // that has put a number to the player earmarks the equity for it — it shows
    // proof of funds with the offer — and does not spend the same cheque on
    // another building that month. Counting only signed contracts let a firm's
    // offer sit on the player's desk while its cash went elsewhere, so the
    // player accepted and the firm withdrew at signing (test/sale-instructions,
    // once signing re-checked the bidder's funds).
    //
    // SO IS A LIVE BID ON YOUR MARKETED SALE (2026-11-29). A bid on the list
    // on your desk comes with the same proof of funds, and the bidder holds the
    // allocation until you answer or the list goes stale. Without it a firm bid
    // on your building and spent the same cash on the tape that month: seed
    // 4242 (test/visible-buyers), once the REITs could raise (OWN_POOLS), the
    // one bidder on a $489K block of flats bid $497K, bought four apartment
    // buildings on the tape the same month, and withdrew when you took its bid.
    //
    // SO IS THE NUMBER THAT BEAT YOUR BEST AND FINAL on a listing (actions.ts
    // buyListing, 2026-11-29): the firm signed at it, and it closes at the
    // month's round, so the equity is held until then.
    //
    // WHAT THE CLOSING WILL TAKE (2026-11-30): the cheque on the loan the
    // desks would write this firm at the closing (contractCheque, the
    // closing's own sizing), not the price at the firm's target leverage. The
    // target is a ceiling the loan rarely reaches on a let building — a desk
    // sizes it on the income (acquisitionLoan) — so holding price x (1 -
    // targetLtv) left most of the cheque free to spend on the tape. Seed
    // 12007, 18 let buildings marketed at month 6 and each live bid checked
    // monthly for a year: 180 of 761 bid-months came from a firm that could
    // no longer fund the closing it had bid for.
    held += contractCheque(s, parcels, r, d.bbl, d.price);
  }
  // AND AN INDICATION ON YOUR PORTFOLIO (2026-12-03). A firm that indicates
  // on a book you are selling shows the same proof of funds for the whole
  // book — the equity its closing would take (packageCanClose) — and holds it
  // until the indication lapses. Without it, seed 4242 (test/visible-buyers):
  // Halvorsen Development Group indicated $2.88M on a nine-building book,
  // spent the cash on the tape the same month, and could not close when the
  // player took its number.
  const ps = s.portfolioSale;
  const pb = ps?.bids?.find((b) => b.firmId === r.id && s.month <= b.expiresM);
  if (ps && pb) {
    const live = ps.bbls.filter((b) => s.holdings[b] && b !== exceptBbl);
    if (live.length) held += packageFinance(s, parcels, r, live, pb.price).equity;
  }
  return held;
}

// ------------------------------------------------------- the firm's position

/**
 * Months a sale takes from the decision to the deed [D: the memorandum's
 * premarketing (beliefs.ts PREMARKET_M) + one absorption round + the contract
 * to the closing (CONTRACT_CLOSE_M): 1 + 1 + 2 = 4]. A function, not a
 * constant: beliefs.ts reaches this file through value.ts and fund.ts, so
 * when a page loads beliefs first, PREMARKET_M is not yet set while this
 * file runs (the bundle would read it as undefined, and 4 as NaN).
 */
export const execSellM = (): number => PREMARKET_M + 1 + CONTRACT_CLOSE_M;
/** Months before a balloon that a borrower works on its refinancing [S~: practitioners plan a refinancing 12-18 months before maturity]. It marks the balloons whose gap the position shows, and opens the maturity window (maturityWindow, step 6.12). */
export const REFI_LEAD_M = 12;
/** Months a voluntary listing runs before it is withdrawn [S~: an exclusive listing agreement runs 6-12 months]. Read (step 6.09) by a firm's voluntary listings and land-bank lots, the receiver's stalled frame (orphanToTape), a non-core disposal, and a lender's REO window (reoWindow). */
export const LISTING_TERM_M = 6;

/** The income tax base a firm pays on each January (tickRivals): income after interest and depreciation, interest on its cash, less the office. Depreciation is estimated off the book rather than tracked per building — improvements are roughly seven tenths of value over a blended life. Monthly figures in, a year's base out. */
function rivalTaxable(r: Rival, aum: number, noiYr: number, interest: number, onDeposit: number, gaMo: number): number {
  // THE SAME BASE AS THE PLAYER'S: interest on cash is ordinary income and the
  // office is deductible, as on the player's return (sim.ts: depositInterestYr
  // joins the base, last year's G&A comes off). The street's base left both
  // out, so its idle cash compounded untaxed. Both are this month's figures
  // annualised, the same snapshot the NOI and interest terms already use.
  const depr = (r.basis ?? aum) * 0.7 / 33;
  return noiYr - interest * 12 - depr + onDeposit * 12 - gaMo * 12;
}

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
function windDown(s: GameState, parcels: ParcelTable, r: Rival): Set<string> {
  const wound = new Set<string>();
  type Due = { bbl: string; rec: ParcelRecord; hardM: number; v: number; grade: Condition; keep?: { reserve: number; ask: number }; cost: number; li?: Listing };
  const kept: Due[] = [], listed: Due[] = [];
  for (const bbl of r.bbls) {
    const endM = Math.min(r.homeBy ?? Infinity, deedEndM(s, r, bbl) ?? Infinity);
    if (!(s.month >= endM) || s.holdings[bbl]) continue;
    if ((s.portfolios ?? []).some((p) => p.bbls.includes(bbl))) { wound.add(bbl); continue; }
    // a building it is still putting up is sold when it is up
    if (s.developments?.[bbl] || (s.cityJobs ?? []).some((j) => j.bbl === bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const li = s.listings.find((l) => l.bbl === bbl);
    if (li && li.sellerId !== r.id) continue;
    wound.add(bbl);
    const grade = assetGrade(r, rec);
    const hardM = endM + FUND_EXTENSION_M;
    const v = conveyedValue(s, rec, bbl, false, grade);
    if (li) { listed.push({ bbl, rec, hardM, v, grade, cost: 0, li }); continue; }
    // its number for keeping it: income to the hard end, then a forced sale
    // (dirt's own plan, the option to wait for a builder, already ends in
    // the builder's residual a forced sale of a lot fetches)
    const built = rec.class !== "land" && rec.bldgArea > 0;
    const exitPx = built ? forcedSalePrice(s, parcels, rec, bbl, Math.max(1, v)) : undefined;
    const keep = sellerTerms(s, parcels, r, rec, bbl, v, "voluntary", grade, { income: true, endM: hardM, exitPx });
    const proceeds = v - streetSaleCost(v, s) - (rowOn(s, r, bbl)?.balance ?? 0);
    kept.push({ bbl, rec, hardM, v, grade, keep, cost: (keep.reserve - v) / Math.max(1, proceeds) });
  }
  if (!(kept.length + listed.length)) return wound;
  // k = 1 is the last to go: the deed that costs most to sell now; the deeds
  // already on the market are being sold first
  kept.sort((a, b) => b.cost - a.cost || (a.bbl < b.bbl ? -1 : a.bbl > b.bbl ? 1 : 0));
  listed.sort((a, b) => (a.bbl < b.bbl ? -1 : a.bbl > b.bbl ? 1 : 0));
  const order = [...kept, ...listed];
  const slots = Math.max(1, staffOf(s, r).slots), sell = execSellM();
  const slack = (k: number) => order[k - 1].hardM - s.month - (sell + DEAL_WORK_M * Math.floor((k - 1) / slots));
  const called = r.homeBy !== undefined;
  // ONE TICKET FOR WHAT IS LEFT
  if (order.length >= 4 && slack(4) <= 0 && s.month < order[3].hardM) {
    const take = order.filter((d) => !s.talks?.[d.bbl]);
    const hardM = Math.min(...take.map((d) => d.hardM));
    if (listWindDownPackage(s, parcels, r, take.map((d) => d.bbl), Math.max(hardM, s.month + sell), called)) {
      const out = new Set(take.map((d) => d.bbl));
      s.listings = s.listings.filter((l) => !(l.sellerId === r.id && out.has(l.bbl)));
      return wound;
    }
  }
  const heldY = (bbl: string) => Math.round((s.month - (r.heldSince?.[bbl] ?? r.bornM ?? 0)) / 12);
  order.forEach((d, i) => {
    const expiresM = Math.max(d.hardM, s.month + sell);
    if (slack(i + 1) > 0) {
      // the extension is used while keeping is worth more than selling
      if (!d.li && d.keep && d.v > 0 && d.keep.reserve <= d.v) {
        s.listings.push({
          bbl: d.bbl, ask: d.keep.ask, reserve: d.keep.reserve,
          listedM: s.month, expiresM, sellerId: r.id, reason: "fund-life",
        });
      }
      return;
    }
    // ITS SLACK IS GONE: it sells for anything that clears its loan
    const forced = sellerTerms(s, parcels, r, d.rec, d.bbl, d.v, "forced", d.grade);
    if (d.li) {
      const at = s.listings.indexOf(d.li);
      if (at >= 0 && (d.li.reserve === undefined || d.li.reserve > forced.reserve || d.li.reason !== "fund-life")) {
        s.listings[at] = { ...d.li, reserve: forced.reserve, ask: Math.min(d.li.ask, forced.ask), expiresM: Math.max(d.li.expiresM, expiresM), reason: "fund-life" };
      }
      return;
    }
    const whyId = why(s, {
      k: "market.list", a: "rival", aid: r.id, name: r.name, bbl: d.bbl,
      n: { ask: forced.ask, heldM: s.month - (r.heldSince?.[d.bbl] ?? r.bornM ?? 0) },
      t: `${r.name} must sell ${d.rec.address}: ${called ? "its investors have called their money home" : `fund life — held ${heldY(d.bbl)} years`}`,
    });
    s.listings.push({
      bbl: d.bbl, ask: forced.ask, reserve: forced.reserve, whyId,
      listedM: s.month, expiresM, sellerId: r.id, reason: "fund-life",
    });
    // A routine listing is news only where you have a stake (stakeIn).
    if (stakeIn(s, parcels, d.rec, r.id)) {
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `${r.name} has put ${d.rec.address} on the market. `
          + (called ? "Its investors have called their money home." : `Fund-life sale after ${heldY(d.bbl)} years${cycleDown(s.econ) > 0.5 ? ", into a weak market" : ""}.`),
      });
    }
  });
  return wound;
}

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
export function maturityWindow(s: GameState, parcels: ParcelTable, r: Rival, own: Set<string>): void {
  // The balloons inside the window, each on its own date as the ladder reads
  // it: a row its desk re-papered falls due when the extension ends. Paper
  // that left the banks matures on its holder's terms (notes.ts), and a sale
  // the ladder already ordered (rung 5, balloonSale) is that sale's business.
  type Due = { bbl: string; hardM: number; gap: number };
  const dues: Due[] = [];
  for (const x of rowsOf(s, r)) {
    if (!(x.balance > 0) || x.heldBy || own.has(x.bbl) || !r.bbls.includes(x.bbl)) continue;
    const hardM = extendedTo(r, x.bbl) ?? x.maturityM;
    if (hardM <= s.month || hardM - s.month > REFI_LEAD_M || r.balloonSale?.[x.bbl] !== undefined) continue;
    const rec = resolveRec(parcels, s, x.bbl);
    if (!rec) continue;
    const { v, noi } = markAsset(s, r, rec, true);   // the lender's fresh appraisal, as positionOf reads it
    const gap = x.balance - streetRefiProceeds(s, v, noi, mindOf(s, r).ltvMax).principal;
    if (gap > 0) dues.push({ bbl: x.bbl, hardM, gap });
  }
  if (!dues.length) return;
  const pos = positionOf(s, parcels, r);
  let allGaps = 0;
  for (const d of pos.deadlines) if (d.kind === "maturity") allGaps += d.gap ?? 0;
  const reserveEx = Math.max(0, pos.uses12 - allGaps - pos.noi12);
  const avail = pos.cash + pos.line + recallable(r) - pos.committed - reserveEx;
  dues.sort((a, b) => a.hardM - b.hardM || (a.bbl < b.bbl ? -1 : a.bbl > b.bbl ? 1 : 0));
  let covered = 0;
  const sell = execSellM();
  for (const d of dues) {
    if (covered + d.gap <= avail) { covered += d.gap; continue; }
    const { bbl, hardM } = d;
    if (s.holdings[bbl] || (s.portfolios ?? []).some((p) => p.bbls.includes(bbl))) continue;
    // a building it is still putting up is its construction desk's business
    if (s.developments?.[bbl] || (s.cityJobs ?? []).some((j) => j.bbl === bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const li = s.listings.find((l) => l.bbl === bbl);
    if (li && li.sellerId !== r.id) continue;
    own.add(bbl);
    const expiresM = hardM - CONTRACT_CLOSE_M;
    if (expiresM <= s.month) continue;
    const grade = assetGrade(r, rec);
    const v = conveyedValue(s, rec, bbl, false, grade);
    const forced = sellerTerms(s, parcels, r, rec, bbl, v, "forced", grade);
    const heldM = s.month - (r.heldSince?.[bbl] ?? r.bornM ?? 0);
    const list = (ask: number, reserve: number, t: string) => {
      const whyId = why(s, { k: "market.list", a: "rival", aid: r.id, name: r.name, bbl, n: { ask, heldM, gap: Math.round(d.gap) }, t });
      s.listings.push({ bbl, ask, reserve, whyId, listedM: s.month, expiresM, sellerId: r.id, reason: "maturity" });
      // A routine listing is news only where you have a stake (stakeIn).
      if (stakeIn(s, parcels, rec, r.id)) {
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `${r.name} has put ${rec.address} on the market ahead of its loan's maturity in ${monthLabel(hardM)}: a refinance would leave ${money(d.gap)} it cannot find.`,
        });
      }
    };
    if (hardM - s.month - sell > 0) {
      // A SALE'S TIME IS LEFT: it sells only where the market covers keeping it to the balloon
      if (li || r.rules?.includes("neverSells") || !(v > 0) || forced.reserve > v) continue;
      const built = rec.class !== "land" && rec.bldgArea > 0;
      let exitPx: number | undefined;
      if (built) {
        const view = dealView(s, rec, bbl, Math.max(1, v), grade);
        exitPx = Math.max(forcedSalePrice(s, parcels, rec, bbl, Math.max(1, v)), shortSaleFloor(s, r, rec, bbl, v, view?.noiPre) ?? 0);
      }
      const keep = sellerTerms(s, parcels, r, rec, bbl, v, "voluntary", grade, { income: true, endM: hardM, exitPx });
      if (keep.reserve > v) continue;
      list(keep.ask, keep.reserve, `${r.name} is selling ${rec.address} ahead of its loan's maturity in ${monthLabel(hardM)}: a refinance would leave ${money(d.gap)} it cannot find`);
      continue;
    }
    // NO SALE'S TIME IS LEFT: it sells for anything that clears its loan
    if (li) {
      // a listing of its own drops to forced terms in place (a seller under duress keeps its own)
      const at = s.listings.indexOf(li);
      if (at >= 0 && !li.distress && (li.reserve === undefined || li.reserve > forced.reserve || li.reason !== "maturity")) {
        s.listings[at] = { ...li, reserve: Math.min(li.reserve ?? forced.reserve, forced.reserve), ask: Math.min(li.ask, forced.ask), expiresM, reason: "maturity" };
      }
      continue;
    }
    list(forced.ask, forced.reserve, `${r.name} must sell ${rec.address}: its loan matures ${monthLabel(hardM)} and a refinance would leave ${money(d.gap)} it cannot find`);
  }
}

/** A date the firm must meet, and the months it has to spare. */
export interface Deadline {
  kind: "invest_end" | "fund_end" | "maturity" | "leverage" | "called_home";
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
  maturing: { n: number; balance: number; firstM?: number };
  /** Deals its team can still take on now (Infinity for a firm the old roster held to no count). */
  teamRoom: number;
  /** The largest share of its book in one district, and the district. */
  topDistrict?: { key: string; share: number };
  /** Its book by class, deeds. */
  book: Partial<Record<BuiltClass | "land", number>>;
  /** Months to the end of the investment period (the engine's, rivalPeriodEndM: 0 once it cannot call) and of the fund (its mind's horizon), for closed-end vehicles. */
  clock?: { investLeftM: number; lifeLeftM: number };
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
 * THE FIRMS' POSITIONS ON A CLOSED MONTH, REMEMBERED (positionOf). A position
 * reads far more than a key could hold (the firm's money and loans, its bank,
 * its contracts and jobs, the town's sales, its deeds' records), so it is not
 * keyed on what it reads: it is a snapshot, taken only where nothing writes.
 * The month's close sets it up (forgetRivalViews, tickMonth's last act), and
 * it answers only while the state is still that month and the parcel table
 * the same. The tick writes the state in place, but it moves the month first
 * (sim.ts tickMonth), so every read inside a month is worked out fresh; and a
 * closed month is not written again (the next month runs on a clone or moves
 * the month first, and an action between months works on a clone). A state
 * no month has closed on (a clone, a loaded save) is read fresh every time.
 * The step-6 PR that reads positions inside the firm's month takes its own
 * snapshot there, at one fixed point.
 */
const POSITION = new WeakMap<GameState, { m: number; parcels?: ParcelTable; by: Map<Rival, FirmPosition> }>();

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
function billsOf(s: GameState, parcels: ParcelTable | null, r: Rival) {
  const m = mindOf(s, r);
  const aum = r.aum ?? 0, noi12 = r.markNoi ?? 0;
  const gapOf = new Map<object, number>();
  let gaps = 0;
  for (const x of rowsOf(s, r)) {
    if (!(x.balance > 0) || !r.bbls.includes(x.bbl)) continue;
    const hardM = extendedTo(r, x.bbl) ?? x.maturityM;
    const rec = parcels && hardM - s.month <= REFI_LEAD_M ? resolveRec(parcels, s, x.bbl) : null;
    if (!rec) continue;
    const { v, noi } = markAsset(s, r, rec, true);   // the lender's fresh appraisal
    const gap = Math.max(0, x.balance - streetRefiProceeds(s, v, noi, m.ltvMax).principal);
    gaps += gap;
    gapOf.set(x, gap);
  }
  const svc = monthlyService(s, r, AMORT_SHARE[r.style], false);
  const gaMo = Math.round(firmOverheadAnnual(s.econ.costIdx, aum) / 12) + devTeamCostMonthly(s, r.devTeam?.P ?? 0);
  const taxable = rivalTaxable(r, aum, noi12, svc.interest, r.cash > 0 ? cashInterestMonthly(s, r.cash) : 0, gaMo);
  const uses12 = 12 * (svc.interest + svc.amort + gaMo) + (taxable > 0 ? Math.round(taxable * INCOME_TAX_RATE) : 0) + committedEquity(s, r) + gaps;
  return { noi12, uses12, reserve: Math.max(0, uses12 - noi12), taxable, incomeMo: noi12 / 12 - svc.interest - gaMo, gapOf };
}

/**
 * WHAT A FIRM KEEPS BACK (step 6.20): the reserve its year's bills call for
 * (billsOf), read once in its month at one fixed point — the opening of
 * tickRivals' firm loop, for every living firm (noteReserve) — and
 * remembered for the month, so every bid and closing keeps the same money
 * back whatever the order of the loop. On a state the month has not run on
 * (a clone, a save), it is read fresh. It replaces bidRound's
 * max($500K, 5% of cash), closingFinance's and the land round's.
 */
const RESERVE = new WeakMap<GameState, { m: number; by: Map<Rival, number> }>();
export function reserveOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): number {
  const memo = RESERVE.get(s);
  if (memo && memo.m === s.month) { const v = memo.by.get(r); if (v !== undefined) return v; }
  const pm = POSITION.get(s);
  if (pm && pm.m === s.month && pm.parcels === parcels) { const p = pm.by.get(r); if (p) return p.reserve; }
  return billsOf(s, parcels ?? null, r).reserve;
}
function noteReserve(s: GameState, r: Rival, v: number): void {
  let memo = RESERVE.get(s);
  if (!memo || memo.m !== s.month) RESERVE.set(s, (memo = { m: s.month, by: new Map() }));
  memo.by.set(r, v);
}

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
export function positionOf(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): FirmPosition {
  const memo = POSITION.get(s);
  if (!parcels || !memo || memo.m !== s.month) return readPosition(s, parcels ?? null, r);
  if (memo.parcels !== parcels) { memo.parcels = parcels; memo.by.clear(); }
  let p = memo.by.get(r);
  if (!p) memo.by.set(r, (p = readPosition(s, parcels, r)));
  return p;
}

function readPosition(s: GameState, parcels: ParcelTable | null, r: Rival): FirmPosition {
  const m = mindOf(s, r);
  const h = m.horizon;
  const aum = r.aum ?? 0, n = r.bbls.length;
  // the deadlines pace sales at the deals the team it has works at once (staffOf, step 6.08)
  const team = teamOf(s, r), staff = staffOf(s, r), sell = execSellM();
  const deadlines: Deadline[] = [];
  const due = (kind: Deadline["kind"], hardM: number, exec: number, more?: Partial<Deadline>) =>
    deadlines.push({ kind, hardM, exec, slack: hardM - s.month - exec, ...more });
  // Each balloon on its own date (tickMaturities: the row's maturity, or the
  // date its desk extended it to), and what a refinance at the mind's ceiling
  // would leave to pay on those inside the window.
  const bills = billsOf(s, parcels, r);
  const { noi12, uses12, reserve } = bills;
  let maturingN = 0, maturingBal = 0, firstM: number | undefined;
  for (const x of rowsOf(s, r)) {
    if (!(x.balance > 0)) continue;
    if (x.maturityM - s.month <= 24) {
      maturingN++; maturingBal += x.balance;
      firstM = firstM === undefined ? x.maturityM : Math.min(firstM, x.maturityM);
    }
    if (!r.bbls.includes(x.bbl)) continue;
    const hardM = extendedTo(r, x.bbl) ?? x.maturityM;
    const gap = bills.gapOf.get(x);
    if (gap === undefined) { due("maturity", hardM, sell, { bbl: x.bbl }); continue; }
    due("maturity", hardM, sell, { bbl: x.bbl, gap });
  }
  // The investment period the engine runs (rivalPeriodEndM: the mind's
  // investEndM, step 6.07), so the date agrees with what it can call.
  const investEndM = rivalPeriodEndM(s, r);
  if (h.kind === "closed_end" && investEndM !== undefined) due("invest_end", investEndM, DEAL_WORK_M);
  // A whole book to sell: the last deed goes `slots` deals behind the first.
  const sellAll = sell + DEAL_WORK_M * Math.floor((n - 1) / Math.max(1, staff.slots));
  if (h.kind === "closed_end" && n) {
    // Each fund's deeds, its date after the extensions (FUND_EXTENSION_M), in
    // the order they fall due; the k-th deed in the queue sells `slots` deals
    // at a time behind the first.
    const ends = new Map<number, number>();
    for (const b of r.bbls) { const e = (deedEndM(s, r, b) ?? h.endM) + FUND_EXTENSION_M; ends.set(e, (ends.get(e) ?? 0) + 1); }
    let k = 0;
    for (const e of [...ends.keys()].sort((a, b) => a - b)) {
      const nf = ends.get(e)!;
      k += nf;
      due("fund_end", e, sell + DEAL_WORK_M * Math.floor((k - 1) / Math.max(1, staff.slots)), { n: nf });
    }
  }
    // money called home has the extension a fund at term has (windDown, step 6.11)
  if (r.homeBy !== undefined && n) due("called_home", r.homeBy + FUND_EXTENSION_M, sellAll, { n });
  const lev = aum > 0 ? r.debt / aum : r.debt > 0 ? Infinity : 0;
  // Over its mandate's ceiling: tested at the quarter's end (month 0 is January).
  if (lev > m.ltvMax) due("leverage", s.month + 2 - (s.month % 3), 0);
  deadlines.sort((a, b) => a.slack - b.slack || a.hardM - b.hardM);
  // THE YEAR'S BILLS, as tickRivals pays them: the debt at the rates the month
  // set, the office, January's tax, the equity its own jobs still need, and
  // the balloons above (REFI_LEAD_M is the same twelve months).
  const line = parcels ? Math.max(0, lineRoom(s, r, aum, noi12, r.markLand ?? 0)) : 0;
  const committed = parcels ? contractedEquity(s, parcels, r) : 0;
  const uncalled = dealCallable(s, r);
  const book: FirmPosition["book"] = {};
  const byD = new Map<string, number>();
  for (const b of r.bbls) {
    const rec = parcels?.[b];
    if (!rec) continue;
    const k = rec.class === "land" || !rec.bldgArea ? "land" : (rec.class as BuiltClass);
    book[k] = (book[k] ?? 0) + 1;
    if (rec.district) byD.set(rec.district, (byD.get(rec.district) ?? 0) + 1);
  }
  let topDistrict: FirmPosition["topDistrict"];
  for (const [key, c] of byD) if (!topDistrict || c > topDistrict.share) topDistrict = { key, share: c };
  if (topDistrict) topDistrict.share = topDistrict.share / Math.max(1, n);
  return {
    cash: r.cash, line, committed, uncalled, debt: r.debt,
    maturing: { n: maturingN, balance: maturingBal, firstM },
    teamRoom: dealRoom(s, r),
    topDistrict, book,
    clock: h.kind === "closed_end" ? { investLeftM: investEndM === undefined ? 0 : investEndM - s.month, lifeLeftM: h.endM - s.month } : undefined,
    noi12, uses12, reserve,
    deployable: Math.max(0, r.cash + line + uncalled - committed - reserve),
    lev, ltvTarget: m.ltvTarget, ltvMax: m.ltvMax,
    deadlines, team, staff,
  };
}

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
export function conveyForeclosed(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, sale: { px: number; bid: boolean; winner?: Rival },
  who: { seller: string; creditors: string; cond?: Condition; mark: number; reo?: { lender: string; loanBasis: number; reoLoss: number; share?: number } },
): string | null {
  const { seller: sellerName, mark, reo } = who;
  s.listings = s.listings.filter((l) => l.bbl !== rec.bbl);
  const listing = (ask: number, extra: Partial<Listing> = {}): Listing => ({ bbl: rec.bbl, ask, listedM: s.month, expiresM: s.month + 12, distress: true, ...extra });
  if (sale.bid) {
    const li = listing(sale.px);
    s.listings.push(li);
    const keen = (r: Rival) => (r.sheet ? r.sheet.distress : 50) * Math.max(0, r.cash);
    let took = sale.winner ? rivalBuys(s, parcels, rec, sale.px, sale.winner, sellerName) : null;
    if (!took) {
      const able = rivalsWhoCanClose(s, parcels, rec, sale.px).sort((a, b) => keen(b) - keen(a))[0];
      took = able ? rivalBuys(s, parcels, rec, sale.px, able, sellerName) : null;
    }
    if (took) { s.listings = s.listings.filter((l) => l !== li); return took.name; }
    recordComp(s, parcels, rec, sale.px, who.creditors, sellerName, true, who.cond);
    return null;
  }
  s.listings.push(listing(reoAsk(s, mark, reo?.loanBasis ?? 0, reo?.lender ?? ""), reo ? {
    receiverFor: reo.lender, reason: "receiver", loanBasis: Math.round(reo.loanBasis), mark: Math.round(mark),
    reoBook: Math.round(sale.px), reoLoss: Math.max(0, Math.round(reo.reoLoss)),
    ...(reo.share !== undefined && reo.share < 1 ? { reoShare: Math.max(0, reo.share) } : {}),
  } : {}));
  return null;
}

/** Every firm on the street that could close on this building at this price. */
export function rivalsWhoCanClose(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number, distress = false,
): Rival[] {
  return livingRivals(s).filter((r) => rivalCanClose(s, parcels, r, rec, price, distress));
}

export function rivalBuys(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number,
  // THE FIRM THAT BID IS THE FIRM THAT BUYS. When the player takes a named
  // firm's bid, that firm takes the deed — if it can still close. The
  // appetite draw below is for the tape, where nobody has bid yet.
  prefer?: Rival, sellerName?: string,
  /** Struck on a call to an owner who had not listed — the deed history says so. */
  offMarket?: boolean,
  /** Who is paid, when the seller's deed has already left its book (test/money-audit.mjs's counterparty; nothing else reads it). */
  payee?: string,
  /** Closing a contract this firm signed (the player's sale, actions.ts acceptSaleOffer): its team place was taken at signing. */
  signed = false,
): Rival | null {
  // A listing may already belong to somebody — a firm selling out of a
  // position, or a receiver clearing a failed one. Whoever holds the deed is
  // the seller, and they are obviously not also the buyer.
  const seller = ownerOf(s, rec.bbl);
  // THEY BUY WITH THEIR OWN MONEY, AND ONLY WHAT A LENDER WOULD FUND.
  //
  // The cash test was already here — a firm without the equity does not close.
  // What was missing is the other half of every real acquisition: the debt has
  // to be lendable. A firm already at its covenant cannot put another loan on
  // top just because it happens to have cash in the account, and no firm gets
  // a construction-era loan out of a shut credit market. Both are checks the
  // player has to pass on every deal; the street passes them now too.
  //
  // AND THE CORPORATE LINE, which is this street's facility. A firm with
  // covenant room and a thin operating account used to lose every contested
  // bid while the player could pledge the book and close. They draw the line
  // for the equity cheque the same way they already draw it for a balloon.
  const ci = closingCi(s);
  const loan = acquisitionLoan(s, rec, price);
  const closing = Math.round(price * BUY_CLOSING);
  const drawFor = (r: Rival, held = 0) => closingFinance(s, parcels, r, price, loan(r, ci), held);
  // A firm that bid closes on its own cheque: the yield hurdle and the
  // committee's appetite were passed when it bid. What it cannot skip is the
  // money — a bidder who cannot fund the close does not close, and the deed
  // goes to the anonymous market rather than to some other firm that never
  // bid (the first cut fell through to the appetite draw and handed Anwar
  // Estates' winning bid to Pell Street Holdings).
  if (prefer) {
    if (prefer === seller || prefer.stressMs) return null;
    // A hard rule is not waived because the firm was asked: an ONLY-office
    // shop does not close on a warehouse whoever rang it.
    if (prefer.sheet && fitOf(s, parcels, prefer, rec, !!s.listings.find((l) => l.bbl === rec.bbl)?.distress) <= 0) return null;
    // ...nor its acquisition team's capacity (dealRoom): a firm that bid, was
    // rung or signed still needs a free place in its team to close. This
    // path skipped it, and the firms an owner's call reached (offmarket.ts)
    // closed past it: seed 12007, months 1-60, the player idle, 7 of 45
    // off-market deeds took a firm over its quarter's count and 7 over its
    // year's — Harbor Point (seven a year, two at once) its third deal in
    // three months at month 3, Beacon Net Lease (two a year) its third in
    // twelve at month 7.
    // ...EXCEPT THE DEAL IT HAS SIGNED (2026-12-01). A signed contract holds
    // its place in the team from the day it is signed (teamLoad counts it in
    // hand), and its room was tested then, at its closing month
    // (rivalCanClose). Closing it is not a new deal: re-testing at an early
    // close read today's room with the firm's other live bids in it and
    // refused a contract it had already made room for (visible-buyers, seed
    // 4242: Barrowgate Realty signed, then "could not close").
    if (!signed && dealRoom(s, prefer, rec.bbl) <= 0) return null;
    // ...nor the cheques its other deals hold (contractedEquity), as the
    // firms on the tape below and rivalCanClose are held to (one test of the
    // firm's purse). The named buyer's test read the whole account: seed
    // 12007, Kingsbridge Realty had signed at $378K for 37 South Hartwell St
    // ($212K of its money held for it) and an owner's call the next month
    // (offmarket.ts callOwner) passed it on a $1.031M building with $188K of
    // cash and a $671K line draw, the held cheque read as free. Held, the
    // same deal needs an $882K draw. The closing's draw itself is still sized
    // on the account (closingFinance): the room this test keeps is what the
    // held deal draws when it closes.
    const held = contractedEquity(s, parcels, prefer, rec.bbl);
    const fin0 = drawFor(prefer, held);
    if (prefer.cash - held + fin0.call + fin0.draw < fin0.need) return null;
  }
  const candidates = prefer ? [prefer] : livingRivals(s).filter((r) => {
    if (r === seller || r.homeBy !== undefined) return false;
    const st = paramsOf(r);
    if (st.classes && !st.classes.includes(rec.class)) return false;
    // CAPACITY: a small shop digests two deals a year, a platform eight.
    if (dealRoom(s, r, rec.bbl) <= 0) return false;
    // ...AND NOT BELOW ITS TICKET. A lot is sized by the job it carries: the
    // dirt is the land share of value the rest of the engine uses (tax.ts
    // LAND_SHARE_TYPICAL, Case 2007: land 31% of US real estate value), read
    // here at call time. It was a separate 0.2 — one quantity, two answers.
    // A lot that grows a site the builder already holds is bought for the site.
    if ((rec.class === "land" ? price / LAND_SHARE_TYPICAL : price) < minTicket(r)
      && !(rec.class === "land" && paramsOf(r).build > 0 && adjoinsOwnDirt(s, parcels, r, rec.bbl))) return false;
    const held = contractedEquity(s, parcels, r);
    const { debt, need, draw, call, aum } = drawFor(r, held);
    if (r.cash - held + call + draw < need) return false;
    const aumAfter = aum + price;
    const debtAfter = r.debt + debt + draw;
    // NO BUY PAST ITS MANDATE'S CEILING (step 6.13: mind.ltvMax, the LPA's
    // cap), and no debt-financed buy at all while the book is over it.
    if (aumAfter > 0 && debtAfter / aumAfter > ltvCeiling(s, r)) return false;
    if (debt + draw > 0 && aum > 0 && r.debt / aum > ltvCeiling(s, r)) return false;
    // NO DESK, NO DEAL (2026-10-13). Every lender caps what it holds against
    // one name (`singleNameCap`: a bank's house limit inside the legal
    // lending limit, 12 CFR 32). pickDesk wrote the loan regardless when every
    // desk was full, so one sponsor could lever without end — a playthrough
    // ended with one firm holding 65% of the street's buildings. A sponsor no
    // desk will take more of does not get a term sheet, and does not bid.
    if (debt > 0 && !deskWithRoom(s, r.id, debt)) return false;
    return true;
  });
  if (!candidates.length) return null;
  // WHO ACTUALLY WANTS IT — appetite and cycle still matter, but closers used
  // to fight over junk and prime at the same weight. Going-in yield vs the
  // street coupon, and where the building sits on the demand map, now decide
  // who raises their hand. `contra` / `distressBias` keep their jobs.
  const shut = 1 - (s.econ.creditIdx ?? 1);
  const isDistress = !!s.listings.find((l) => l.bbl === rec.bbl)?.distress;
  const goingInNoi = inPlace(rec, s, rec.bbl, price).noi;
  const goingInYld = price > 0 ? goingInNoi / price : 0;
  const coupon = (s.econ.indexRate + RATE_SPREAD) / 100;
  // The committee reads the return the fund was raised on — going-in yield
  // plus underwritten growth, over the coupon — not the going-in yield alone.
  // See YIELD_OVER_COUPON.
  const spreadPp = (goingInYld - coupon) * 100 + underwrittenGrowthPct(s.econ);
  const loc = Math.max(0, Math.min(1, demandLinear(rec.demandScore) / 100));
  // DIRT IS BOUGHT ON THE RESIDUAL, NOT ON ITS YIELD.
  //
  // A vacant lot has no income, so the committee above read its spread as the
  // whole coupon below zero and refused every lot that was not a distress
  // sale. Measured, 6 seeds x 100 years, no player: merchant builders — a
  // style that buys only land — bought 0 lots in six centuries, developers 3,
  // and firms that build broke ground on their own dirt once. A builder does
  // not ask what dirt yields; it asks what the building it can put there
  // supports after cost and margin, which is the land residual. So a firm
  // that builds (BUILD_APPETITE > 0) prices a lot on the residual's own
  // scheme (`landRead`: highest and best use, the zoning `zonePermits` hosts,
  // the use's MAX_COVERAGE plate, the lot's height cap) planned at THIS price
  // on the same desk every autonomous start uses (`underwriteDevelopment`:
  // the construction desks' own terms, the trade's margin in the required
  // yield). It clears when the scheme clears at the price, i.e. when the ask
  // is at or under what the building supports. Its fit is the yield-on-cost
  // cushion over the required yield, in the same points the yield committee
  // reads. A firm that does not build keeps the yield test and still only
  // takes dirt in distress.
  const land = rec.class === "land" && rec.lotArea > 0;
  let dirt: { clears: boolean; cushionPp: number } | null | undefined;
  const dirtCase = () => {
    if (dirt !== undefined) return dirt;
    const sc = landRead(rec, s.econ).scheme;
    const uw = sc && sc.psf > 0
      ? underwriteDevelopment(s, parcels, rec.bbl, sc.use, sc.floors, sc.coverage, price, 0.5, undefined, sc.product)
      : null;
    dirt = uw ? { clears: uw.clears, cushionPp: uw.plan.yieldOnCost - uw.plan.requiredYield } : null;
    return dirt;
  };
  let best = candidates[0], bestW = -Infinity;
  if (prefer) bestW = 1;
  // ONE OWNER DOES NOT BUY THE WHOLE TOWN (2026-10-14). Measured, the largest
  // firm held 32-45% of all the street's equity at its peak and the top five
  // 66-79% by year sixty, while the lower half shrank in real terms. Real
  // metros do not concentrate like that: the largest office owners in
  // Manhattan hold single-digit shares of the inventory, and institutional
  // capital runs under single-market concentration limits — a firm whose
  // book is already mostly one city sends the next dollar to another one. So
  // a firm's appetite here fades with its share of the street's book:
  // halved at 15%, a fifth at 30%. A shape parameter for a mandate limit.
  // Tightening it to 8% moved nothing (top five 70-77% either way): what is
  // left is the size distribution itself, and firm sizes are Zipf-like
  // (Axtell 2001, Science) — with ~30 firms Zipf alone puts the largest at
  // ~25% and the top five at ~57% of the total.
  const streetAum = livingRivals(s).reduce((a, x) => a + Math.max(0, x.aum ?? 0), 0);
  const incomeView = !land && rec.bldgArea > 0 && !prefer ? dealView(s, rec, rec.bbl, price) : null;
  for (const r of prefer ? [] : candidates) {
    const st = paramsOf(r);
    const builds = land && paramsOf(r).build > 0;
    const banks = land && !builds && landBanker(r);
    // A CONTRARIAN TAKES THINNER SPREADS WHEN THE WINDOW HAS SHUT — buying
    // what nobody else can finance is its whole strategy (up to ~1.4 points
    // at Cycle 0 in a credit crunch).
    const contrarianBid = Math.max(0, st.contra) * shut * 2;
    const need = builds ? 0 : paramsOf(r).hurdle - deployDiscountPp(s, r) - contrarianBid;
    // WHAT AND WHERE (COMPETITORS_PLAN.md §2): 1 for a firm with no sheet.
    const fit = fitOf(s, parcels, r, rec, isDistress);
    if (fit <= 0) continue;
    // A FIRM THAT DOES NOT DO DISTRESS DOES NOT TOUCH IT (Distress under 25):
    // its committee will not buy somebody else's failure, at any price.
    if (isDistress && r.sheet && r.sheet.distress < 25) continue;
    // A sloppy committee misreads the yield, consistently, by firm and month.
    // ITS OWN STREETS IT READS WELL (Home turf): in its home district the
    // committee's error shrinks by up to four fifths, because it knows what the
    // building next door actually lets for.
    const local = r.sheet && r.home === rec.district ? 1 - 0.8 * r.sheet.homeTurf / 100 : 1;
    let fitPp = spreadPp + (r.sheet ? misreadPp(r.sheet, `${r.id}:${rec.bbl}:${s.month}`) * local : 0);
    if (builds) {
      const d = dirtCase();
      if (!d?.clears && !isDistress) continue;
      fitPp = d ? d.cushionPp : 0;
    } else if (banks) {
      // The banker's test is its own price for the dirt, not a building.
      const mp = firmMaxPrice(s, r, rec, parcels);
      if (!(mp > 0) || (price > mp && !isDistress)) continue;
      fitPp = need + 0.5 * (mp / Math.max(1, price) - 1) * 10;
    } else if (incomeView) {
      // ITS OWN NUMBER (propmarket.ts): the firm's underwriting of this
      // building on its own capital. Ordinary stock over that number is not a
      // deal for this committee; distress still clears under it.
      const mp = firmLimit(s, parcels, r, rec, incomeView)?.max ?? 0;
      if (!isDistress && mp < price) continue;
      fitPp = need + 10 * (mp / Math.max(1, price) - 1);
    } else if (!isDistress && spreadPp + 0.15 < need) {
      // Soft refuse: dirt bought to hold, below the style's hurdle.
      continue;
    }
    const cyc = 1 + st.procyclical * ((s.econ.creditIdx ?? 1) - 1) + st.contra * shut;
    const yieldFit = Math.max(0.15, 0.55 + (fitPp - need) * 0.18);
    // A firm with a sheet reads location through its own Prime/Edge appetite
    // inside `fit`; the legacy roster keeps the shared pull toward demand.
    const locFit = r.sheet ? fit : 0.55 + 0.90 * loc;
    // A GRUDGE (§5): a firm that holds one leans into a listing you are
    // already talking about — inside its own price discipline, never past it.
    const spite = s.talks?.[rec.bbl] && r.sheet ? 1 + Math.min(1, Math.max(0, grudgeOf(s, r)) * 0.12) : 1;
    const share = streetAum > 0 ? Math.max(0, r.aum ?? 0) / streetAum : 0;
    const mandate = 1 / (1 + (share / 0.15) ** 2);
    // THE LOT NEXT DOOR IS WORTH MORE TO THE BUILDER WHO OWNS THIS ONE.
    const assembling = builds && adjoinsOwnDirt(s, parcels, r, rec.bbl) ? 1.8 : 1;
    const w = st.appetite * Math.max(0.05, cyc) * spite * deployPressure(s, r) * mandate * assembling
      // squared: a vulture is not a little keener on a receiver's ticket, it
      // is the room's first call (Distress 90: ~5x a firm at 30).
      * (isDistress ? st.distressBias * st.distressBias : 1)
      * yieldFit * locFit
      * (0.65 + rng(s, "rivals") * 0.7);
    if (w > bestW) { bestW = w; best = r; }
  }
  // Every closer soft-refused the yield — leave it on the tape.
  if (!Number.isFinite(bestW) || bestW === -Infinity) return null;
  // EVERY PRINT IS EVIDENCE. The tape shows what they bought and where.
  {
    const won = prefer ?? best;
    // WHAT THEY JUST DID, IN A LINE. Three closings in a month is a firm
    // acting on a plan, and the news says which one (once a year a firm).
    won.buysM = won.buysM?.m === s.month ? { m: s.month, n: won.buysM.n + 1 } : { m: s.month, n: 1 };
    if (isDistress) won.yrDistressBuys = (won.yrDistressBuys ?? 0) + 1;
    if (won.buysM.n === 3 && (won.spreeY ?? -1) !== Math.floor(s.month / 12)) {
      won.spreeY = Math.floor(s.month / 12);
      const ciNow = s.econ.creditIdx ?? 1;
      const t = won.thesis;
      const what = t?.cls ? (t.cls === "multifamily" ? "apartment buildings" : `${t.cls} buildings`) : "buildings";
      const text = won.sheet && won.sheet.cycle < 35 && ciNow < 0.92
        ? `${won.name} bought three ${what} this month with credit tight, after holding cash through the boom.`
        : t?.kind === "distress"
          ? `${won.name} bought three receiver listings this month.`
          : t?.kind === "assemble"
            ? `${won.name} bought three more lots around its block this month (assemblage).`
            : `${won.name} closed on three ${what} this month${t?.districtName ? ` — ${t.districtName} again` : ""}. ${t ? "On strategy." : ""}`;
      s.news.unshift({ q: s.month, kind: "info", text: text.trim() });
    }
    const loc = demandLinear(rec.demandScore) >= 50 ? "prime" : "edge";
    observe(s, won, sheetOf(won), [classTrait(rec.class === "land" || !rec.bldgArea ? "land" : rec.class), loc, "scale"], 0.05);
    if (isDistress) observe(s, won, sheetOf(won), ["distress"], 0.08);
  }
  // A PRIVATE OWNER IS PAID AT THE CLOSING (streetLoans.ts ownerSells): the
  // price reaches its account and its note is paid off out of it.
  let payeeKey = payee ?? sellerKey(s, rec.bbl, seller);
  if (payeeKey === "x:owner") payeeKey = ownerSells(s, parcels, rec.bbl, price, rk(best));
  if (seller) {
    // The tax is struck while the building is still one of theirs — see
    // basisShare. Taking the deed off first made the remaining book one
    // building smaller and the estimated basis in the building that just sold
    // correspondingly larger, so the street was under-taxed on every disposal
    // by exactly the amount that made the decision and the settlement disagree.
    firmSells(s, seller, rec.bbl, price, rk(best), rec);
  }
  const fin = drawFor(best);
  // The corporate line funds any equity the operating account cannot cover —
  // same instrument they already draw at a balloon. Closing costs sit in
  // `closing` above.
  if (fin.call > 0) callCapital(s, best, fin.call);
  if (fin.draw > 0) drawLine(s, best, fin.draw);
  best.cash -= fin.equity + closing;
  if (moneyProbe.on) {
    mleg(s, rk(best), "cash", -price, "purchase", payeeKey);
    mleg(s, rk(best), "cash", -closing, "closing", "x:costs");
  }
  noteDeployed(best, fin.equity + closing);
  // THE ACQUISITION MORTGAGE, written by the desk that will take it
  // (rivalDebt.originateRow) — sized above on the deal's own income.
  if (fin.debt > 0) {
    const row = originateRow(s, best, rec.bbl, fin.debt, price, goingInNoi, {
      klass: rec.class, condition: initialCondition(rec),
      stab: stabViewFor(rec, s.econ, initialCondition(rec), price),
    });
    mleg(s, rk(best), "cash", fin.debt, "draw", `bank:${row?.lender ?? "NONE"}`);
    // ...and pays for it at the table, as the player does (points, a cap).
    if (row) { const cost = streetLoanCost(row, fin.debt); best.cash -= cost; mleg(s, rk(best), "cash", -cost, "loanFee", `bank:${row.lender}`); }
  }
  // ITS BASIS IN THE BUILDING IS WHAT IT PAID FOR IT, borrowed money and
  // all (cost basis, IRC s.1012; a mortgage is part of cost — Crane v.
  // Commissioner, 331 U.S. 1). This added the equity alone, while the opening
  // book, a delivered job and a bought frame each add the whole cost — so a
  // firm selling a building it had bought at the same price was taxed a
  // quarter of the mortgage as a gain (`gainsTaxOn`). Measured: the street's
  // basis fell from $184M to $97M over three years while its deeds went from
  // 203 to 363 (seed 12007); two apartment owners with $0.6M and $1.7M a year
  // of income had paid $17M and $33M of tax by year nine and failed (31337).
  best.basis = Math.round((best.basis ?? 0) + price + closing);
  best.aum = Math.round((best.aum ?? 0) + price);
  // WHAT IT BOUGHT THE BUILDING FOR, read before the deed is its own: its
  // best plan as a buyer (plans.ts), the number it bid on. A price set by a
  // teardown, a conversion or a company's own use is not a cap print
  // (propmarket.ts printTrade, INCOME_PLANS).
  const intent = rec.class !== "land" && rec.bldgArea > 0 ? firmLimit(s, parcels, best, rec)?.plan.plan : undefined;
  transferDeed(s, rec.bbl, best, 0);   // the seller was already paid above
  const wasDistress = !!s.listings.find((l) => l.bbl === rec.bbl)?.distress;
  recordComp(s, parcels, rec, price, best.name, seller?.name ?? sellerName ?? "a private owner",
    wasDistress, seller ? assetGrade(seller, rec) : undefined, offMarket, intent);
  {
    const what = rec.class === "land" || !rec.bldgArea ? "a site" : CLASS_NOUN[rec.class] ?? rec.class;
    const how = wasDistress ? " — a distress sale" : offMarket ? " — never listed" : "";
    logFirm(s, best, "buy", `Bought ${rec.address} (${what}) from ${seller?.name ?? sellerName ?? "a private owner"}${how}`, rec.bbl, price);
    if (seller) logFirm(s, seller, "sell", `Sold ${rec.address} to ${best.name}`, rec.bbl, price);
  }
  return best;
}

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
export function firmSells(
  s: GameState, seller: Rival, bbl: string, price: number, buyer = "x:market", rec?: ParcelRecord | null,
): number {
  const tax = gainsTax(s, seller, bbl, rec, price);
  // a building it put up, sold: its equity is back and the team is sized on it (step 7 PR 7.09)
  const ownBuild = seller.deliveredM?.[bbl] !== undefined;
  seller.bbls = seller.bbls.filter((b) => b !== bbl);
  const jv = takeJv(seller, bbl);
  forgetDeed(seller, bbl);
  const desk = moneyProbe.on ? s.cityLoans?.[bbl]?.lender ?? seller.lineBank : undefined;
  const relief = settleSale(s, seller, bbl, price);
  const costs = streetSaleCost(price, s);
  const net = price - relief - tax - costs;
  const partnersOut = jvLpTake(jv, net, s.month);
  seller.cash += net - partnersOut;
  // sold to the private market: the register's new holder pays this price
  if (buyer.startsWith("x:")) noteRegisterBuy(s, bbl, price, rk(seller));
  if (moneyProbe.on) {
    const k = rk(seller);
    mleg(s, k, "cash", price, "sale", buyer);
    mleg(s, k, "cash", -relief, "repay", `bank:${desk ?? "?"}`);
    mleg(s, k, "cash", -tax, "tax", "x:tax");
    mleg(s, k, "cash", -costs, "saleCosts", "x:costs");
    mleg(s, k, "cash", -partnersOut, "jvPartners", "x:lp");
  }
  noteRealised(s, seller, jv, price, partnersOut);
  settleEmptyBook(s, seller);
  // a receiver's sale: the estate pays its creditors out of it at the closing
  if (seller.failedM !== undefined) settleEstate(s, seller);
  else if (ownBuild) sizeDevTeam(s, null, seller);
  return net - partnersOut;
}

export function sellToOutsider(s: GameState, bbl: string, price: number, rec?: ParcelRecord | null): boolean {
  const seller = (s.rivals ?? []).find((r) => r.bbls.includes(bbl));
  if (!seller) return false;
  firmSells(s, seller, bbl, price, "x:outside", rec);
  logFirm(s, seller, "sell", `Sold a building to money from out of town`, bbl, price);
  return true;
}

/**
 * AN EMPTY BOOK HAS NO SECURED DEBT. Once the last deed has gone, whatever is
 * left on `r.debt` is unsecured — the gap between the leverage-share proxy
 * `debtReleasedOnSale` retires and what the mortgage on that building really
 * was, plus anything drawn on the corporate line — and no lender leaves an
 * unsecured balance outstanding against a shell. It is called and repaid out
 * of the account. A firm still building (a live, un-orphaned job) is exempt:
 * its debt is a construction facility secured on the site. What the account
 * cannot cover stays owed, and the arrears calendar in `tickRivals` winds the
 * firm up and charges the lender the loss.
 *
 * Run at the sale that empties the book and again every month in the tick,
 * which catches the deed-in-lieu, receiver and every other path a last
 * building leaves by. See test/rival-husks.mjs for the before and after.
 */
function settleEmptyBook(s: GameState, r: Rival, startClock = true) {
  if (r.bbls.length || !(r.debt > 0 || r.cash < 0)) return;
  if ((s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned)) return;
  if (r.cash > 0) { const paid = payDown(s, r, r.cash); r.cash -= paid; mleg(s, rk(r), "cash", -paid, "repay", "bank:*"); }
  // A CALL THE ACCOUNT COULD NOT CLEAR IS A MISSED PAYMENT, THIS MONTH. After
  // a sale (firmSells) the arrears check in tickRivals may already have run
  // for the month (it reads a firm with sale proceeds in the bank as
  // current), so the clock starts here, where the payment was demanded and
  // not made — not a month later.
  //
  // NOT FROM INSIDE THE FIRM'S OWN TICK (2026-11-28). There the arrears check
  // runs later in the same pass and counts this month itself (calledShort /
  // cash < 0), so starting the clock here as well counted the first month
  // twice: stressMs read 2 after one missed month, and an empty shell was
  // wound up a month before every other defaulter (in month 20, against the
  // 21st that `stressMs > NOTICE_M + FORECLOSE_M` gives a firm that defaults
  // with buildings on its book; test/rival-husks.mjs). The tick passes
  // startClock = false.
  //
  // ...AND SO IS AN OVERDRAWN ACCOUNT (2026-10-09). A last sale can clear the
  // loan and still leave the firm short — the payoff and the costs of the
  // sale came to more than the cash it had — and that shortfall is owed to
  // somebody this month just as a called balance is. Measured: Fairlead
  // Capital, seed 22, month 108, sold its last deed and sat at -$430K cash,
  // no debt, arrears clock at zero (test/rival-husks.mjs).
  if (startClock && (r.debt > 0 || r.cash < 0)) r.stressMs = Math.max(1, r.stressMs ?? 0);
}

/**
 * WHAT A SALE PAYS OFF is the loan that was on the building — the row on the
 * record — and then the line out of what is left (rivalDebt.saleRelief). It
 * used to be a leverage-share proxy (`price × the book's LTV`), because the
 * firm carried one debt number and no loan on any building.
 */
/** What a rival will take for a building of theirs, and why. */
export function rivalAsk(s: GameState, parcels: ParcelTable, r: Rival, bbl: string): { ask: number; note: string } {
  const rec = resolveRec(parcels, s, bbl);
  const v = rec ? conveyedValue(s, rec, bbl, false, assetGrade(r, rec)) : 0;
  const { ltv } = markRival(s, parcels, r);
  // AND THEY QUOTE YOU, NOT A STRANGER. A principal who has closed with you
  // twice prices the certainty of closing with you a third time; one you have
  // insulted prices the memory of it; and one who took a corner out from under
  // you knows exactly how badly you wanted that block.
  const t = s.street?.[r.id];
  const known = t ? Math.min(0.05, 0.018 * t.deals) - Math.min(0.06, 0.03 * t.insults) : 0;
  // THEIR NUMBER, FROM THEIR OWN SITUATION (propmarket.ts sellerTerms): a firm
  // in arrears takes what clears its loan; anybody else what the building is
  // worth to it to keep, plus the tax a sale crystallises and the cost of
  // selling, at its own patience. The asks used to be the appraisal times a
  // random band per style (FORMULA_LEDGER.md #21).
  if (!rec) return { ask: 0, note: `${r.name}: no deed to quote.` };
  if (r.stressMs && r.stressMs > 4) {
    const t = sellerTerms(s, parcels, r, rec, bbl, v, "duress", assetGrade(r, rec));
    return { ask: Math.round(Math.max(t.reserve, Math.min(t.ask, t.inUse)) * (1 - known) / 1000) * 1000, note: `${r.name} needs liquidity; priced to clear its loan.` };
  }
  const terms = sellerTerms(s, parcels, r, rec, bbl, v, "voluntary", assetGrade(r, rec));
  // A FIRM THAT DOES NOT NEED TO SELL prices like it: the old families, and
  // anybody whose sheet holds for a generation or carries NEVER sells.
  const patientHolder = r.sheet ? (r.sheet.hold >= 90 || !!r.rules?.includes("neverSells")) : r.style === "family";
  if (ltv < ltvAim(s, r) && patientHolder) {
    return { ask: terms.ask, note: `${r.name}: family-held for two generations, no need to sell.` };
  }
  // A patient seller lists high and waits (a quirk).
  const patientQ = r.quirks?.includes("patientSeller") ? 1.08 : 1;
  return {
    ask: Math.round(Math.max(terms.reserve, terms.ask * (1 - known) * patientQ) / 1000) * 1000,
    note: (t?.deals ?? 0) >= 2
      ? `${r.name}: ${t!.deals === 2 ? "two" : `${t!.deals}`} prior deals with you; friendlier price.`
      : (t?.insults ?? 0) > 0
        ? `${r.name}: priced up after your last lowball.`
        : `${r.name}: will trade at the right price.`,
  };
}

/**
 * WHAT A SALE AT `px` PUTS IN THE FIRM'S ACCOUNT: the price, less the debt it
 * retires, the tax, and the deal investors' take where the deed was
 * syndicated. The one expression the disposal decision and every settlement
 * (rivalBuys, sellToOutsider) read.
 */
/**
 * A SELLER ON THE STREET PAYS WHAT THE PLAYER PAYS TO SELL: the sell-side
 * brokerage, the transfer tax, and legal, title and diligence — the same
 * rates as actions.ts (SALE_BROKERAGE, TRANSFER_TAX, SALE_FRICTION), about
 * 3.3% of the price. Rivals used to keep the whole price.
 */
const STREET_SALE_COST = 0.015 + 0.012;
export function streetSaleCost(price: number, s?: GameState): number {
  return Math.round(Math.max(0, price) * (STREET_SALE_COST + transferTaxRate(s)));
}

export function disposalNet(s: GameState, r: Rival, bbl: string, rec: ParcelRecord | null | undefined, px: number): number {
  const gross = px - saleRelief(s, r, bbl, px) - gainsTaxOn(s, r, bbl, rec, px) - streetSaleCost(px, s);
  return gross - jvLpTake(r.jvs?.[bbl], gross, s.month);
}

/** The build appetite of a style (0 = never takes construction risk). */
export function buildAppetite(r: Rival): number { return paramsOf(r).build; }


/** What a firm on this street pays on its debt, % a year: the index plus the street spread. */
export const streetDebtRatePct = (s: GameState) => s.econ.indexRate + RATE_SPREAD;
/** A style's hold clock in months (0 = none). */
export const holdClockM = (r: Rival) => paramsOf(r).holdM;
