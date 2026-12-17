// newGame + advanceMonth — the pure heart of the game. No DOM, no store:
// (state, parcels) in, state out. The UI is a lens on this.
//
// Historical name `advanceQuarter` is kept as an alias: the tick has always
// been monthly; the name was a lie that trained the wrong instinct.
import { ensureMinds } from "./firmMind";
import { ensureHolderLives, holderBasisMonth, holderKeepPlan } from "./holderLife";
import { distressTally } from "./history";
import { stampBands } from "./bands";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { BuiltClass, Econ, Exit, GameState, Listing } from "./types";
import { DEFAULT_START_CASH, CENTURY_MONTHS, firmOverheadAnnual, cloneState, logBooks, logPrincipal, monthLabel, closeDeedLedger, sweepDeedLedgers, poolDeedLedger, moveDeposit, moveFundCash, vehiclePay, moneyProbe, coShareOn, mleg } from "./types";
import { initEcon, initStreams, newsChance, tickEcon, stockFromParcels, RENT_BASE, restampOpeningHistory } from "./market";
import { leaveDeedCond, ownedHoldingValue, ownedHoldingNoiYr, ownedMonthlyNoi, portfolioMark, operatingStatement, physicalOcc, resolveRec, resolveRecBare, condCeiling, cityLoanScale, useRentableSf, overallScore, N_BANDS, isRevaluation, annualAppraisals, netWorth, landRead, landValue, refreshLandQueue, ownerAskPsf, forgetSkyline, tickApprLag, assessedValue, disclosureFor, landPsfNow, seedLandPrices, landMarketCopy } from "./value";
import { engineSwitch } from "./engineSwitch";
import { recordComp, tickLandComps } from "./comps";
import { tickPlanning } from "./zoning";
import { tickSplits, materializeSplits, materializeSplit } from "./lotsplit";
import { tickHouseholdRegister } from "./households";
import { tickFirms, tickEconomy, economyToEngine, migrateEconomy } from "./economy";
import { syncStreetRolls, tickStreetRolls, tickStreetFlats, forgetStreetViews } from "./streetRolls";
import { noteStreetSubjectRents } from "./subjectRent";
import { initialCondIdx as initialCondIdxV, condIdxForGrade as condIdxForGradeV, useRentPsfYr as useRentPsfYrV } from "./value";
import { forgetLocCtx } from "./tenantMarket";
import { settleLeasingPayables, settleDeedPayablesAtExit, tickLeasing, depositsOn, stampListing, conveyedValue, ownerDisclosure, loiSigningCash, exclusiveFeeRate, loiNeedsPrincipal, vacantSf, vehicleSigns, vehiclePurse, forgetNamesInUse, withConveyedMemo } from "./leasing";
import { tickSales, tickBrokerCalls, tickGroundLeases, saleTaxQuote, transferGroundLeaseOffBook, exchangeTaxAtRisk } from "./actions";
import { tickLeaseholds } from "./leasehold";
import { stampYearMark, recordMarks } from "./standing";
import { splitMonthCf } from "./jv";
import { tickTalks, reconcileContracts, approachLive, approachLastM } from "./acquire";
import { tickLoan, productById, loanLender, stackPayoff, balloonLadder, drawLeaseUpReserve, leaseUpRoom, BALLOON_NOTICE_M, COVENANT_TRAIL_M } from "./debt";
import { markSponsor } from "./sponsor";
import { tickLoc, coverCashShortfall, locAvailable, locRate, fundableNow, fundCashNeed, parkedOnLine, monthlyDebtService, operatingReserve, locMemoOf } from "./credit";
import { releaseCost, tickFacility, FACILITY_CURE_M } from "./facility";
import { tickHolders, holderOf, registerMix, HOLDER_IDS_V } from "./owners";
import { migrateHolderIds } from "./holderIds";
import { holderFloor, defaultFloor, lenderReserve, holderView, revealHolding } from "./holderFloor";
import { reoAsk, initLenders, publishOpeningPrices, tickLenders, chargeLenderLoss, cashInterestMonthly } from "./lenders";
import { refreshDevelopmentFeasibility, tickDevelopments, tickPrograms, tickAutoReplace, finishRenovation, tickCityGrowth, tickConstructionLeasing, tickBuildToSuit, seedOpeningPipeline, syncFiledPlans } from "./dev";
import { devTeamCostMonthly, playerDevManagers } from "./devTeam";
import { rebalanceSales } from "./holderAlloc";
import { tickHolderLives, eventReviews } from "./holderEvents";
import { tickFund, tickFundRaise, settleFund, gpCapitalShare, applyDistribute, distributeInKind, tickTrustNote, TRUST_NOTE_M, fundReserve, fundDeployment, lpWouldEndPeriod, fundAdvanceCap, fundAdvanceRoom } from "./fund";
import { inBuyBox } from "./buybox";
import { maybeStampYearEndBalance, stampPnlDeed, stampPnlMonth, closePnlDepreciation } from "./books";
import { tickDemand, isCivicLand, reconcileDemand } from "./demand";
import { tickBeliefs } from "./beliefs";
import { tickForecasts } from "./forecastRecord";
import { tickLetEdges } from "./letRecord";
import { tickCorporate } from "./corporate";
import { repositionWork, sellerReadOf } from "./plans";
import { markRival, initRivals, tickRivals, tickRivalAssembly, setRivalAdjacency, fundJobs, gradeOf, ownerOf, settleOpeningRates, restrikeOpeningBooks, conveyForeclosed, landFundBid, forgetRivalViews, recordDryPowder, noteFirmLive0, ensureTeams, openingFirmReviews, reoTerm, LISTING_TERM_M, CONTRACT_CLOSE_M, withFirmWindow } from "./rivals";
import { loanBookTouched, syncDebt } from "./rivalDebt";
import { openingCapSurvey, openingLandSurvey, tickBrokerSurvey, tickLandSurvey, anchoredAsk, forcedSaleAsk, foreclosureSale, BUY_CLOSING, dealView } from "./propmarket";
import { tickStreetLoans, retireFoldedLoans, maturityReviews } from "./streetLoans";
import { generateFirmName, tickFirm, firmShort } from "./firm";
import { tickWorkouts, couponFundable, NOTICE_M } from "./workout";
import { tickPortfolios } from "./portfoliosale";
import { tickTakePrivateApproach, tickRivalTakeovers, poss } from "./takeprivate";
import { onSellerClock, tickOffTape, reviewTape } from "./firmDeals";
import { tickLedger } from "./ledger";
import { tickNotes, maybeSellYourLoan, tickFirmHeldLoans } from "./notes";
import { tickPrivateCredit, tickPrivateBorrow } from "./privateCredit";
import { tickAuction } from "./auction";
import { tickPortfolio } from "./portfolio";
import { reconcileSupplyQueue, clawbackSlippedDeliveries, stallSupplyProject } from "./supply";
import { depreciableBasis, deprLifeYrs, settleIncomeTax, tickTaxAppeals } from "./tax";
import { maybeEarlyLook, tickEarlyLooks } from "./broker";
import { money } from "./money";
import { tickBlackSwans } from "./blackswans";
import { tickCityGov } from "./citygov";
import { tickOilPrice, tickOpexInputs } from "./inputs";
import { normalizeSetup, inheritPortfolio, shortFirmName, SANDBOX_CASH, type GameSetup } from "./setup";
import { purseOf, partnerShare, routeProceeds, taxShare } from "./vehicles";
import { settleSyndications, reviewSyndications } from "./syndicate";
import { tickRaises } from "./raise";
import { updateReputation } from "./reputation";
import { strikeExpectedTenders } from "./contractors";


/**
 * HOW LONG AN OFF-MARKET CONVERSATION STAYS ON THE BOOKS.
 *
 * Twelve months, and this is the ONLY place it is written down. The sweep in
 * `advanceMonth` below reads it; so does the countdown the panel prints on a
 * broker's call. It used to be a literal `12` here and a second literal `12` in
 * the parcel panel, which is one quantity with two answers waiting to happen —
 * the row would have gone on counting down to a date the engine had stopped
 * using the moment anybody touched either number.
 *
 * The figure itself is the shelf life of an owner's willingness to talk, not of
 * their price: the ask is repriced or withdrawn much sooner (see the sweep —
 * six months on the number, and immediately if the ground under it moves). A
 * year is how long a principal stays warm to a buyer they have already spoken
 * to before the conversation has to start again from a cold call.
 *
 * It now bounds only a REFUSAL's record. An open number lapses on its own
 * window (acquire.ts approachLastM) and the sweep drops it then; keeping it
 * the full year left a dead price on the desk for nine months.
 */
export const APPROACH_LIFE_M = 12;

/**
 * HANG UP ON ONE FILE, without hanging up on the street.
 *
 * "Stop calling me" is a switch on the whole channel — `brokersOff` silences
 * every phone in town — and "Not now" does nothing to the file at all. Neither
 * of those is the ordinary move, which is telling a broker that THIS building
 * is not for you and to ring again with the next one. Without it the only way
 * to clear a call you have already decided against was to wait out the year, so
 * the page carried dead rows and `attentionItems` kept stopping auto-advance on
 * a decision the player had made months earlier.
 *
 * This is exactly the transition the clock performs — the same `delete` the
 * lapse sweep does, up to twelve months early — which is why it needs no new
 * state and no new field. Three things it deliberately does NOT do:
 *
 *   - It does not set `refused`. That flag means the OWNER turned YOU away, and
 *     `acquire.ts` reads it as such. Writing it from a hang-up would put a
 *     refusal on a conversation the owner never had.
 *   - It does not touch `soured` or `insultedUntilM`, the two things that
 *     actually damage a relationship. It cannot: `tickBrokerCalls` skips any
 *     parcel that already carries an approach record, so a building the phone
 *     rings about has no prior memory on it to lose.
 *   - It does not reach past inbound calls. A number YOU went and asked for is
 *     yours to keep until it lapses; there is no broker on the other end of it
 *     to hang up on.
 *
 * The broker may ring about the same building again afterwards, on the same
 * hazard as any other parcel, because the record that was suppressing that is
 * the record you just closed. That is the honest consequence of an early lapse
 * and not a leak: it is what a natural lapse does too.
 */
export function hangUpOnCall(s: GameState, bbl: string): GameState {
  const a = s.approaches[bbl];
  if (!a || !a.inbound || a.refused || !a.ask) return s;
  const next = { ...s, approaches: { ...s.approaches } };
  delete next.approaches[bbl];
  return next;
}

/**
 * EACH STEP OF A NEW GAME, NAMED (RUST_PORT_PLAN.md group (c), creation). In
 * the game the hook is off and the step runs as written. test/rs-newgame.mjs
 * turns it on to see the state before and after each step and replay the
 * step in Rust (engine-rs creation/). The name is the step's in engine-rs.
 */
export const newGameStepHook: { on: null | ((name: string, s: GameState, run: () => void) => void) } = { on: null };

/**
 * A NEW FIRM. `cash0` is the opening bankroll the player chose on the start
 * screen — see START_CASH_CHOICES. It defaults so every existing caller,
 * harness and probe keeps working unchanged.
 */
export function newGame(
  seed: number,
  parcels?: ParcelTable,
  cash0: number = DEFAULT_START_CASH,
  /**
   * THE SETUP PAGE'S WORLD (setup.ts). Absent means "no setup was asked
   * for"; DEFAULT_SETUP is bit-identical to it apart from the recorded
   * `s.setup` itself — test/setup.mjs holds that with a state hash.
   */
  setupIn?: Partial<GameSetup>,
  /**
   * The map's size preset and lot count, set before the rivals are dealt so
   * `sizeAreaScale` sees the real market (2026-10-13). The app used to set
   * these on the state AFTER newGame, so a Great City opened with a
   * standard island's roster and the opening text called it the standard
   * island. Harnesses pass nothing and keep the unscaled opening.
   */
  where?: { citySize?: string; cityLots?: number },
): GameState {
  const setup = setupIn ? normalizeSetup(setupIn) : undefined;
  if (setup?.sandbox) cash0 = SANDBOX_CASH;
  const s: GameState = {
    v: 40,
    seed,
    holderIds: HOLDER_IDS_V,
    rng: seed,
    streams: initStreams(seed),
    month: 0,
    cash: cash0,
    econ: null as never,
    holdings: {},
    listings: [],
    lois: [],
    nextLoiId: 1,
    approaches: {},
    developments: {},
    built: {},
    cityBuilt: [],
    landAdj: {},
    blockD: {},
    blockA: {},
    blockE: {},
    blockJ: {},
    lines: [],
    sponsor: { events: [] },
    rivals: [],
    lenderRel: {},
    // Sized to the town they lend to — see initLenders. A newGame with no
    // parcels (a few harnesses) falls back to the reference island.
    lenders: initLenders(parcels ? stockFromParcels(parcels) : undefined),
    // A NAME, NOT A PRONOUN. Generated from the seed so it is stable across
    // reloads of the same run, and editable from the Books page.
    firm: { ...generateFirmName(seed), foundedM: 0, epithets: [] },
    delivered: 0,
    workouts: {},
    notes: [],
    noteOffers: [],
    nextNoteId: 1,
    rivalNotes: [],
    totalLots: parcels ? Object.keys(parcels).length : 0,
    builtAtStart: parcels ? Object.values(parcels).filter((p) => p.class !== "land").length : 0,
    exchanges: [],
    taxesPaid: 0,
    loc: { balance: 0, drawnTotal: 0, interestPaid: 0 },
    books: [],
    nwHistory: [cash0],
    exits: [],
    milestones: {},
    news: [],
    gameOver: null,
    insolventMs: 0,
    underwaterMs: 0,
  };
  const step = (name: string, run: () => void) => { if (newGameStepHook.on) newGameStepHook.on(name, s, run); else run(); };
  // Before the economy, because initEcon reads the era and the credit
  // position off it, and initRivals reads the field.
  if (setup) s.setup = setup;
  if (where?.citySize) s.citySize = where.citySize as GameState["citySize"];
  if (where?.cityLots) s.cityLots = where.cityLots;
  if (setup?.firmName) { s.firm = { ...s.firm!, name: setup.firmName, short: shortFirmName(setup.firmName) }; }
  if (setup?.clock === "everything" || setup?.clock === "opportunities") s.clockStops = setup.clock;
  if (setup?.brokerStops === "never") s.brokerStops = "never";
  // One capital market (rivals.ts): on unless the setup turned it off.
  if (setup?.poolEntry !== false) s.poolEntry = true;
  if (setup?.rivalReputation !== false) s.rivalReputation = true;
  if (setup?.rivalDealTerms !== false) s.rivalDealTerms = true;
  // Every builder is a firm (step 7 PR 7.13: the anonymous trade and the old
  // register are gone, so the setup no longer turns it off).
  s.builderFirms = true;
  s.econ = initEcon(s, parcels);
  // (the state as opened: the literal, the setup's flags and the economy; engine-rs creation open_game)
  step("openGame", () => {});
  // ...and the banks are sized in this town's own dollars, which the opening
  // only knows once the economy has drawn its price level.
  step("initLenders", () => { if (parcels) s.lenders = initLenders(stockFromParcels(parcels), s.econ.priceLevel ?? 1); });
  // ...and every desk publishes its price before anybody asks it for one:
  // the opening's own deals (rivals' books, the opening leverage, the first
  // pro formas) are priced off the desks' costs, not off a rate card.
  step("publishOpeningPrices", () => publishOpeningPrices(s));
  step("initRivals", () => { if (parcels) s.rivals = initRivals(s, parcels, Object.keys(parcels)); });
  step("ensureMinds", () => ensureMinds(s));
  // ...and every holder's people are known alive from today (holderLife.ts; read only in 8.03).
  step("ensureHolderLives", () => ensureHolderLives(s));
  // Cap rates open where the street's own bidders say (propmarket.ts).
  step("openingCapSurvey", () => { if (parcels) openingCapSurvey(s, parcels); });
  // ...and so does the land level (the first survey used to arrive six
  // months in and halve the town's dirt on the way to it).
  step("openingLandSurvey", () => { if (parcels) openingLandSurvey(s, parcels); });
  // Make the map agree with itself before anybody looks at it: what is BUILT
  // on a block is part of what makes that block valuable, and the generator's
  // gravity score did not know that. See reconcileDemand.
  step("reconcileDemand", () => { if (parcels) reconcileDemand(s, parcels); });
  step("settleOpeningRates", () => { if (parcels) settleOpeningRates(s); });
  // ...and the firms' opening mortgages are struck on the values the surveys settled (rivals.ts restrikeOpeningBooks).
  step("restrikeOpeningBooks", () => { if (parcels) restrikeOpeningBooks(s, parcels); });
  // Month 0 on the record is the opening as settled, not the provisional levels the surveys replaced.
  step("restampOpeningHistory", () => restampOpeningHistory(s.econ));
  // The family's buildings, if any, after the rivals have taken theirs.
  step("inheritPortfolio", () => {
    if (parcels && setup?.inherit) {
      inheritPortfolio(s, parcels);
      s.nwHistory = [netWorth(s, parcels)];
    }
  });
  step("openingNews", () => openingNews(s, cash0, parcels));
  return s;
}

/** newGame's two opening lines: the bankroll and the town, then what money costs. */
export function openingNews(s: GameState, cash0: number, parcels?: ParcelTable): void {
  // THE FIRST SENTENCE OF THE CAMPAIGN, AND IT HAS TO BE TRUE OF THIS CAMPAIGN.
  // It used to be a fixed string: "You arrive with $6M... Half this town is
  // still empty lots." Both halves were wrong. The bankroll is a choice of
  // $1M / $2.5M / $5M and there has been no $6M for some time, so the very
  // first thing a player read contradicted the button they had just pressed.
  // And "half" is right at no preset on the build-out ladder — it runs from
  // 69% empty at Landing to 14% at Metropolis. Both numbers are read off the
  // state now.
  const emptyPct = (() => {
    if (!parcels) return null;
    let vacant = 0, n = 0;
    for (const bbl of Object.keys(parcels)) {
      const rec = parcels[bbl];
      if (!rec) continue;
      n++;
      if (rec.class === "land" || !(rec.floors > 0)) vacant++;
    }
    return n ? Math.round((vacant / n) * 100) : null;
  })();
  const howEmpty = emptyPct === null ? "A good deal of this town is still empty lots"
    : emptyPct >= 60 ? `Nearly ${emptyPct}% of the lots here are still empty`
    : emptyPct >= 30 ? `${emptyPct}% of this town is still empty lots`
    : `Only ${emptyPct}% of it is still empty lots`;
  const sizeLabel = s.citySize === "hamlet" ? "a Hamlet"
    : s.citySize === "town" ? "a Town"
    : s.citySize === "metro" ? "a Metropolis"
    : s.citySize === "giant" ? "a Great City"
    : "the City";
  s.news.push({
    q: 0,
    kind: "info",
    text: `${monthLabel(0)}. You arrive with $${(cash0 / 1e6).toFixed(2).replace(/\.00$/, "")}M and a hundred years in ${sizeLabel}. `
      + `${howEmpty} — the city will fill in around you, with or without your name on it. `
      + (s.citySize === "hamlet" || s.citySize === "town"
        ? "This pond is small enough that one firm can matter."
        : s.citySize === "metro" || s.citySize === "giant"
          ? "Same cheque, deeper pond — competitors and bank holds are sized to the map."
          : "The standard island: banks and competitors sized to what stands here."),
  });
  // WHERE THE MONEY STANDS, SAID OUT LOUD. The pre-history (regime.ts) can
  // open the game at a 15% loan rate under a calendar that says January 2000,
  // and the player is owed the sentence. The facts only — what money costs
  // and how open the desks are; what the history behind it was is for the
  // player to read off the tape (owner, Oct 2026: no hint of it).
  s.news.push({
    q: 0,
    kind: "info",
    text: `Money opens at ${s.econ.indexRate.toFixed(2)}% with the credit window ${Math.round((s.econ.creditIdx ?? 1) * 100)}% open.`,
  });
}

// Rotating for-sale stock: mostly assets a $6–50M buyer can reach, with the
// occasional trophy so the skyline stays aspirational. Some sellers are
// MOTIVATED — estates, margin calls, partnership blowups — and price to move.
// That's where a sharp buyer makes their money.
/**
 * A NAMED HOLDER LEAVING THE MARKET, listed on the seller's own terms.
 *
 * `tickHolders` decides WHO is selling and why; this prices it, because there
 * is one place in this engine that knows how to write an ask and it is the
 * function below. An estate and a split partnership want it done and take the
 * distress mark; a fund with a committee and a builder recycling do not have to
 * and will not.
 */
/**
 * A PRIVATE HOLDER'S FLOOR ON A BUILDING IT LISTS, as the whole-dollar
 * reserve the tape holds it to (holderFloor.ts). Buildings only: a lot's
 * value to its holder is the builder's residual the land tape reads.
 */
/**
 * A HOLDER ASKS FROM ITS OWN READ (owner, 2026-12-04: sellers' asks from
 * their own situation, not the appraisal). Its own read decides whether it
 * lists and sizes the floor's tax (refreshListings); the ask is its own
 * read of what the market pays (plans.ts sellerReadOf: the
 * income on the roll it has just disclosed, at the cap its survey, its shop's
 * deals and its own trades say), anchored on what it paid (anchoredAsk: loss
 * aversion, Genesove & Mayer 2001), never under its reserve. Buildings only.
 */
function holderAsk(s: GameState, parcels: ParcelTable, rec: ParcelRecord, li: Listing): void {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return;
  const read = sellerReadOf(s, parcels, rec, li.bbl, li.ask, li.holder);
  if (read > 0) li.ask = Math.max(Math.round(anchoredAsk(s, rec, read) / 1000) * 1000, li.reserve ?? 0);
}

function holderFloorOn(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, value: number, book?: string[],
  view?: ReturnType<typeof dealView>,
): { reserve: number; holder: string; dueM?: number } | null {
  if (rec.class === "land" || !(rec.bldgArea > 0) || !(value > 0)) return null;
  const h = holderOf(s, parcels, bbl);
  if (!h || h.kind === "lender") return null;
  // on the roll it holds (leasing.ts ownerDisclosure), as its read is
  // the holder's keep reads it with no loan (holderKeep: ltvCap 0), so no desk is asked (dealView noLoan)
  const v = view ?? dealView(s, rec, bbl, value, undefined, undefined, false, false, disclosureFor(s, bbl) ? null : ownerDisclosure(s, rec, bbl), true);
  if (!v) return null;
  const f = holderFloor(s, parcels, h, rec, bbl, v, value, book);
  // an estate settling has a due date (step 5 12e: the seller's clock, firmDeals.ts sellerDeadline)
  return f ? { reserve: Math.round(f.F / 1000) * 1000, holder: h.id, ...(f.estate ? { dueM: f.estate.dueM } : {}) } : null;
}

export function listHolderExit(s: GameState, parcels: ParcelTable) {
  // THE HOLDERS' PEOPLE FIRST (step 8, holderEvents.ts): the month's deaths
  // on the register, applied by the law the holding is in — an estate
  // distributing, heirs buying each other out, a partnership paying a late
  // partner's estate. Idempotent in a month, so the opening's back-dated
  // turns apply nothing twice. These listings are new supply, not the dice's,
  // so they carry no keeper draw.
  const events = tickHolderLives(s, parcels);
  const groups = new Map<string, string[]>();
  for (const ev of events) {
    const g = groups.get(ev.reason) ?? [];
    g.push(ev.bbl); groups.set(ev.reason, g);
  }
  for (const ev of events) listRegisterDeed(s, parcels, ev.bbl, ev.distress, ev.reason, groups.get(ev.reason)!);
  // An older save's pending exit rumours, on their month (owners.ts
  // tickHolders; the exit dice went in step 8 8.12). Only a holder whose
  // register kind IS an estate may stamp reason:"estate"; voluntary is the
  // honest residual.
  const { bbls, distress, kind } = tickHolders(s, parcels);
  for (const bbl of bbls) listRegisterDeed(s, parcels, bbl, distress, kind === "estate" ? "estate" : "voluntary", bbls);
}

/** One deed of a register holder's sale, listed on the seller's terms (listHolderExit). */
function listRegisterDeed(
  s: GameState, parcels: ParcelTable, bbl: string, distress: boolean, reason: Listing["reason"], bbls: string[],
) {
  if (s.listings.some((l) => l.bbl === bbl) || s.holdings[bbl] || isCivicLand(s, bbl)) return;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return;
  // THE ROLL THE DEED CONVEYS, not the class model's opinion of a building
  // like this one. See conveyedValue — the ask was flat at 0.99x appraisal
  // whether the building was a tenth let or fully let.
  const value = conveyedValue(s, rec, bbl, distress);
  if (value <= 0) return;
  // An estate or split partnership prices to move (what the street would bid
  // today); any other holder asks its anchor (propmarket.ts). FORMULA_LEDGER
  // #23. The old bands' void econ draw went in step 8 8.01's one re-roll.
  const heard = distress ? forcedSaleAsk(s, parcels, rec, bbl, value) : 0;
  const ask = Math.round((distress ? (heard > 0 ? heard : value) : anchoredAsk(s, rec, value)) / 1000) * 1000;
  // ...NOT UNDER ITS OWN FLOOR (step 5, holderFloor.ts): what keeping it
  // is worth to this holder, its tax and, for an estate, the bill's carry.
  // An exit is a decision to sell at the market, not at any price: a book
  // the street will not pay the floor for stays with its heirs or partners.
  const fl = holderFloorOn(s, parcels, rec, bbl, value, bbls);
  // ITS TERM IS THE LISTING AGREEMENT'S (step 8 8.02): LISTING_TERM_M, not a
  // 6-12 month roll.
  const listing: Listing = {
    bbl, ask: fl ? Math.max(ask, fl.reserve) : ask, listedM: s.month,
    expiresM: s.month + LISTING_TERM_M,
    distress: distress || undefined,
    reason,
    ...(fl ? { reserve: fl.reserve, holder: fl.holder } : { reserve: 0 }),
  };
  onSellerClock(s, listing, fl?.dueM);
  if (rec.class !== "land" && rec.bldgArea > 0) stampListing(s, rec, listing);
  if (!distress) holderAsk(s, parcels, rec, listing);
  s.listings.push(listing);
  // An estate or a partnership selling out hires a shop like any other
  // owner, so its mandate lands on a broker's desk and a buyer the shop
  // knows hears first — the same as the tape's other anonymous listings
  // (refreshListings). Without it, once holder exits filled most of the tape
  // the refill below rarely ran and first looks all but vanished (buybox:
  // none in twenty years for a firm three fees deep with every shop).
  maybeEarlyLook(s, listing, rec.address);
}

/**
 * THE TAPE AS IT STANDS, RE-READ EACH MONTH (refreshListings): what is on it
 * before anybody new comes to market.
 */
export function repriceTape(s: GameState, parcels: ParcelTable) {
  const ASK_FLOOR = 0.70;
  // STALE LISTINGS REPRICE DOWN — TO A FLOOR, NOT TO ZERO.
  //
  // A monthly 1.5% cut compounded for the life of a listing, and the market
  // underneath it kept moving, so an ask set at 72% of appraisal in a soft year
  // could be a fraction of appraisal by the time anybody looked at it. Nobody
  // sells a building at a tenth of what it is worth because it has been on the
  // market a while — they take it off the market, or they hold.
  //
  // The floor is 70% of TODAY'S appraisal, which is the bottom of what a real
  // discount looks like: a motivated seller, a receiver clearing a book, an
  // estate that wants it done. Below that is not a bargain, it is a bug.
  // EVERY BUILDING ON THE TAPE CARRIES ITS ROLL, whichever door it came in
  // through. Eight places push a listing — the courthouse, the package desk,
  // and five in rivals.ts where a firm sells, is squeezed, or dies — and only
  // this one used to write a roll, so a building that reached the market via a
  // rival's distress arrived with no disclosed tenancy and the panel showed a
  // market estimate the deed did not honour. Measured at 36 of 200 purchases
  // disagreeing on NOI. Stamping here catches all of them the tick after they
  // appear, and costs nothing: the roll is deterministic per building and
  // drawn from a private stream. See stampListing.
  // A LOT SOMEBODY HAS BROKEN GROUND ON COMES OFF THE TAPE (2026-11-19). No
  // new listing is written on a lot with a live city job (`blocked`, below;
  // `landSales`), but a lot listed BEFORE its job started stayed listed: it
  // negotiated to an agreed price and then refused at the closing table
  // ("Crane on site", actions.ts) — 39 times in one 25-year playthrough, one
  // lot still on the tape with its building ten months from delivery. The
  // builder bought the dirt; the listing is over. (A stalled job a receiver
  // is selling half-built is `orphaned` and keeps its own listing.)
  {
    const live = new Set((s.cityJobs ?? []).filter((j) => !j.orphaned).map((j) => j.bbl));
    if (live.size && s.listings.some((l) => live.has(l.bbl) && !l.halfBuilt)) s.listings = s.listings.filter((l) => !live.has(l.bbl) || l.halfBuilt);
  }
  for (const li of s.listings) {
    // A DISCLOSED ROLL AGES WITH THE CALENDAR. It was stamped once and never
    // looked at again, so a lease that ended while the building sat on the
    // tape was still printed — and valued, and ranked top of every yield sort —
    // until the buyer closed and the tenant was already gone (measured: 94%
    // let on the tape, 39% the month after closing, mark −41%). A lease past
    // its end leaves the roll the month it ends, as it would on your own book.
    if (li.roll) {
      if (li.roll.some((t) => t.endM < s.month)) li.roll = li.roll.filter((t) => t.endM >= s.month);
      continue;
    }
    const r = resolveRec(parcels, s, li.bbl);
    if (r) stampListing(s, r, li, li.sellerId ? gradeOf(s, r) : undefined);
  }
  // ...AND A SELLER WHOSE BUILDING HAS APPRECIATED TAKES IT OFF THE MARKET.
  //
  // The cut above only ever ratchets DOWN. An ask is priced the month it is
  // written and then trimmed 1.5% every month it does not sell, with no
  // reference to what the building is doing meanwhile — so in a market whose
  // values are rising the gap opens until the 70% floor catches it, and the
  // tape fills up with buildings sitting at the floor. Measured after the
  // zoning wire started upzoning into shortages and values began moving
  // faster: the median listing asked 0.75x appraisal, and `pnpm stress
  // --only=29` found the consequence — buy at the ask, mark at the appraisal,
  // and you are half a million dollars richer, every time, forever. That is a
  // money pump, and the only reason it is not infinite is the size of the tape.
  //
  // This engine already knows the answer, in the other half of the same
  // mechanic: an off-market quote is DELETED when the ground moves under it
  // (see the approaches block below, and its note that otherwise the ask could
  // drift to a fraction of the appraisal beside it). A seller reads the news.
  // If the market has run away from the number they wrote, they do not honour
  // it out of politeness — they withdraw, and if they still want out they come
  // back at today's price, which refreshListings gives them.
  //
  // Distress is the exception and keeps the floor: a receiver clearing a book
  // or an estate that wants it done really will take 70 cents, and that is the
  // bargain the player is supposed to be hunting for.
  const WITHDRAW_AT = 0.85;
  const withdrawn: string[] = [];
  for (const li of s.listings) {
    const rec = resolveRec(parcels, s, li.bbl);
    // Struck on the same quantity the ask itself is struck on, so the floor and
    // the withdraw test cannot drift away from the number they are guarding.
    const v = rec ? conveyedValue(s, rec, li.bbl, !!li.distress) : 0;
    const floor = v * ASK_FLOOR;
    // a motivated seller's ask is struck now, on the closing appraisal (see Listing.askFactor)
    if (li.askFactor && li.listedM === s.month && v > 0) li.ask = Math.round((v * li.askFactor) / 1000) * 1000;
    if (s.month - li.listedM >= 4) li.ask = Math.round(li.ask * 0.985 / 1000) * 1000;
    // Nor from under a buyer across the table: a seller in a live negotiation
    // has a number in play and does not pull the listing mid-conversation —
    // the talk's own staleness clock (acquire.ts tickTalks) ends it instead.
    if (v > 0 && !li.distress && li.ask < v * WITHDRAW_AT && !s.talks?.[li.bbl]) {
      withdrawn.push(li.bbl);
      continue;
    }
    if (floor > 0 && li.ask < floor) li.ask = Math.round(floor / 1000) * 1000;
    // A HOLDER RE-READS ITS FLOOR EVERY MONTH (holderFloor.ts): its keep
    // moves with the market and an estate's carry with the tape's pace.
    if (li.holder && rec && v > 0) {
      const fl = holderFloorOn(s, parcels, rec, li.bbl, v);
      if (fl && fl.holder === li.holder) li.reserve = fl.reserve;
    }
    // ...and a named seller never asks under its own reservation (propmarket.ts).
    if (li.reserve !== undefined && li.ask < li.reserve) li.ask = li.reserve;
  }
  if (withdrawn.length) {
    const pulled = new Set(withdrawn);
    for (const l of s.listings) if (pulled.has(l.bbl)) (s.withdrawn ??= {})[l.bbl] = { m: s.month, ask: l.ask };
    s.listings = s.listings.filter((l) => !pulled.has(l.bbl));
  }
  // A listing you are under contract on — or still negotiating over — does
  // not lapse out from under you. The contract (and the negotiation) has its
  // own clock; this one stops while it runs. Letting it lapse while a counter
  // was on the table let the buyer accept that counter the next morning and
  // go under contract on a building that was no longer for sale.
  // A DESK'S REPOSSESSION THAT RAN OUT UNSOLD IS STILL THE DESK'S (2026-12-10).
  // The REO is held on nothing but its listing (rivals.ts, dev.ts: receiverFor),
  // so a lapse deleted the bank's title with it: the deed became an off-market
  // lead with no owner, and the next buyer paid nobody ("x:owner", money-audit
  // seed 22 m90 — Cordage Debt Partners' REO listed m78, lapsed m89, bought m90).
  // A bank keeps unsold REO on its books and puts it back with a broker, so
  // the listing is renewed for the desk's own term at the ask it had reached.
  for (const l of s.listings) {
    if (l.receiverFor && l.expiresM <= s.month && !s.holdings[l.bbl] && !isCivicLand(s, l.bbl)) l.expiresM = s.month + reoTerm(s, l.receiverFor);
  }
  s.listings = s.listings.filter((l) => {
    const keep = (l.expiresM > s.month || s.talks?.[l.bbl]) && !s.holdings[l.bbl] && !isCivicLand(s, l.bbl);
    // a listing that ran out unsold is an off-market lead for a year (offmarket.ts, step 6.14)
    if (!keep && !s.holdings[l.bbl] && l.expiresM <= s.month) (s.withdrawn ??= {})[l.bbl] = { m: s.month, ask: l.ask };
    return keep;
  });
}

/**
 * THE DEFAULTS' LISTINGS (refreshListings): a firm's loan past its cure
 * period sold by its lender, a private owner in default selling ahead of the
 * court.
 */
export function listDefaults(s: GameState, parcels: ParcelTable) {
  // the tape's distress floor (repriceTape's ASK_FLOOR, as refreshListings held it for both)
  const ASK_FLOOR = 0.70;
  const listed = new Set(s.listings.map((l) => l.bbl));
  const distressList = (bbl: string, rec: ParcelRecord, value: number, lender?: string, balance?: number) => {
    let ask: number;
    let loanBasis: number | undefined;
    let receiverFor: string | undefined;
    let reason: Listing["reason"] | undefined;
    let reserve: number;
    if (lender && balance !== undefined) {
      // A lender clearing troubled paper prices at loan basis, not appraisal.
      loanBasis = Math.min(value, Math.max(0, balance));
      ask = reoAsk(s, value, balance, lender);
      receiverFor = lender;
      reason = "receiver";
      // ITS FLOOR IS ITS RECOVERY ON THE LOAN (holderFloor.ts lenderReserve):
      // the court's route on the row's own balance and coupon, or the balance
      // made whole where the building covers it (step 5 P1).
      reserve = lenderReserve(s, rec, bbl, s.cityLoans?.[bbl] ?? { balance }, value, ask);
    } else {
      // AN OWNER WHO HAS RUN OUT OF ROAD prices to move: at what its broker
      // hears the street values it at today (propmarket.ts forcedSaleAsk), or
      // the appraisal when nobody would.
      //
      // ...AND NOT UNDER THE TAPE'S DISTRESS FLOOR IN ITS FIRST MONTH
      // (2026-11-29). Every other forced seller on the tape is held to
      // ASK_FLOOR the month it lists — listHolderExit and the balloon and
      // break-up listings (streetLoans.ts, portfoliosale.ts) all reach the
      // floor loop above before the month's sales — but this listing is
      // written after that loop, so for one month it stood at the lone bid
      // and sold there, printing a comp the refresh would have lifted to 70
      // cents a month later (invariants seed 4000, m22: a lot appraised at
      // $90K listed at $41K, a land banker's bid, 55% under). An owner one
      // payment behind is not compelled to take 45 cents; if nobody pays 70,
      // the lender's notice and foreclosure calendar (streetLoans.ts) clears
      // the deed at the room's bid, which is where a fire-sale price belongs.
      const heard = forcedSaleAsk(s, parcels, rec, bbl, value);
      ask = Math.round(Math.max(heard > 0 ? heard : value, value * ASK_FLOOR) / 1000) * 1000;
      // ITS FLOOR IS THE COURT'S (holderFloor.ts defaultFloor): what the
      // lender's sale would leave it, or its lender would recover.
      // A lot has no income over the court's calendar (courtRecovery reads
      // none for land), so the same floor serves it (step 5 P1).
      const loan = s.streetLoans?.[bbl];
      const building = rec.class !== "land" && rec.bldgArea > 0;
      if (loan) {
        reserve = Math.round(defaultFloor(s, loan, rec, value, building ? dealView(s, rec, bbl, value, undefined, undefined, false, false, undefined, true)?.noiPre : undefined) / 1000) * 1000;
        ask = Math.max(ask, reserve);
      } else reserve = 0;   // no loan behind the default: it takes the room's bid
    }
    // The listing agreement's term (step 8 8.02).
    const listing: Listing = {
      bbl, ask, listedM: s.month,
      expiresM: s.month + LISTING_TERM_M,
      distress: true, reason, receiverFor, loanBasis, reserve,
    };
    if (rec.class !== "land" && rec.bldgArea > 0) stampListing(s, rec, listing);
    s.listings.push(listing);
    listed.add(bbl);
    maybeEarlyLook(s, listing, rec.address);
    if (newsChance(s, "motivated:" + bbl, 0.6)) {
      // THE DISCOUNT AS IT IS (playtest 2026-12-07: "well under appraisal" was
      // printed on a lot listed 2.4% under, and on asks lifted to the seller's
      // reserve above it). The ask against the appraisal it was struck from.
      const gap = value > 0 ? (ask - value) / value : 0;
      const vs = Math.abs(gap) < 0.005 ? "at appraisal" : `${Math.round(Math.abs(gap) * 100)}% ${gap < 0 ? "under" : "over"} appraisal (${money(value)})`;
      s.news.unshift({ q: s.month, kind: "event", text: `Motivated seller: ${rec.address} listed at ${money(ask)}, ${vs}.` });
    }
  };
  const blocked = (bbl: string) =>
    listed.has(bbl) || !!s.holdings[bbl] || !!s.merged?.[bbl] || !!s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)
    // A LOT WITH A CRANE ON IT IS NOT FOR SALE AS DIRT: a live city job is
    // somebody's construction site (half-built receiver sales carry their own path).
    || (s.cityJobs ?? []).some((j) => j.bbl === bbl && !j.orphaned);
  // THE DEFAULTS. A firm's loan in workout (rivalDebt markPayments) past the
  // cure period (NOTICE_M months unpaid, workout.ts — before that the firm may
  // still cure, refinance or sell it itself) is sold by its lender at what
  // clears the paper (reoAsk); a
  // private owner whose mortgage is in default (streetLoans.ts payMonth)
  // lists to get out before the desk forecloses. A note somebody bought off
  // the desk (heldBy) is its new holder's to work, not the tape's.
  for (const bbl in s.cityLoans ?? {}) {
    const cl = s.cityLoans![bbl];
    if (cl.status !== "workout" || (cl.arrearsMs ?? 0) < NOTICE_M || cl.heldBy || blocked(bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const value = conveyedValue(s, rec, bbl, true);
    if (value > 0) distressList(bbl, rec, value, cl.lender, cl.balance);
  }
  for (const bbl in s.streetLoans ?? {}) {
    if (s.streetLoans![bbl].status !== "default" || blocked(bbl) || ownerOf(s, bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const value = conveyedValue(s, rec, bbl, true);
    if (value > 0) distressList(bbl, rec, value);
  }
}

/**
 * THE OWNERS' REVIEWS (refreshListings): the maturity window's sales ahead of
 * the balloon, the holders' works delivered, what holdings reveal, and each
 * private owner's review of its buildings.
 */
export function listReviews(s: GameState, parcels: ParcelTable, bbls: string[], opening: boolean) {
  const listed = new Set(s.listings.map((l) => l.bbl));
  const blocked = (bbl: string) =>
    listed.has(bbl) || !!s.holdings[bbl] || !!s.merged?.[bbl] || !!s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)
    // A LOT WITH A CRANE ON IT IS NOT FOR SALE AS DIRT: a live city job is
    // somebody's construction site (half-built receiver sales carry their own path).
    || (s.cityJobs ?? []).some((j) => j.bbl === bbl && !j.orphaned);
  // THE MATURITY WINDOW (step 8 8.13, streetLoans.ts maturityReviews): a
  // year before its balloon the owner reads its takeout. A gap it can fund
  // is a review of the deed, below; one it cannot leaves it a default's
  // outcome, so it sells ahead of the balloon, on its own terms while it
  // still can: at what its broker hears, not under what the court would
  // leave it (defaultFloor), and the listing runs until the contract must
  // be signed to close by the balloon (CONTRACT_CLOSE_M before it).
  const mat = maturityReviews(s, parcels);
  for (const x of mat.duress) {
    if (blocked(x.bbl) || ownerOf(s, x.bbl)) continue;
    const rec = resolveRec(parcels, s, x.bbl);
    if (!rec) continue;
    const value = conveyedValue(s, rec, x.bbl, true);
    if (!(value > 0)) continue;
    const heard = forcedSaleAsk(s, parcels, rec, x.bbl, value);
    const built = rec.class !== "land" && rec.bldgArea > 0;
    // (a lot earns nothing over the court's calendar: courtRecovery reads no income for land; step 5 P1)
    const reserve = Math.round(defaultFloor(s, x, rec, value, built ? dealView(s, rec, x.bbl, value, undefined, undefined, false, false, undefined, true)?.noiPre : undefined) / 1000) * 1000;
    const ask = Math.round(Math.max(heard > 0 ? heard : value, reserve) / 1000) * 1000;
    const listing: Listing = {
      bbl: x.bbl, ask, listedM: s.month,
      expiresM: Math.max(s.month + 1, x.maturityM - CONTRACT_CLOSE_M),
      distress: true, reason: "maturity", holder: x.holderId, reserve,
    };
    if (built) stampListing(s, rec, listing);
    s.listings.push(listing);
    listed.add(x.bbl);
    maybeEarlyLook(s, listing, rec.address);
    s.news.unshift({ q: s.month, kind: "event", bbl: x.bbl, text: `${x.holder} has put ${rec.address} up for sale ahead of its balloon with ${x.lender}: no desk will refinance what it owes.` });
  }
  // THE ANNUAL REVIEW ON THE OWNER'S OWN CALENDAR (step 8 8.05, design D5).
  // Each private owner reviews a building once a year, on the anniversary of
  // its basis month — the month it last traded, else the month its holder's
  // basis was set (deedBasisMonth) — once it has held it a year [S law: §1222's
  // one-year holding period; the annual tax-bill and budget cycle an owner
  // reviews a holding on]. It replaced a hash of the parcel (the turn) and a
  // 34-155-month hashed hold clock. An event on the holder (holderEvents.ts:
  // a death in the family, an LLC member's) or its maturity window
  // (streetLoans.ts maturityReviews) calls a review now, whatever the date.
  const evReview = eventReviews(s, parcels);
  // A HOLDER'S WORKS DELIVER the month they are done (8.20): the deed's
  // condition is the work's from then, on the street's record.
  for (const bbl in s.deedWorks ?? {}) {
    const w = s.deedWorks![bbl];
    if (s.month < w.doneM) continue;
    delete s.deedWorks![bbl];
    const rec = resolveRec(parcels, s, bbl);
    if (rec) (s.deedCond ??= {})[bbl] = { q: Math.min(condCeiling(rec, s.month), w.q), m: s.month };
  }
  // ONCE, BEFORE THE FIRST REVIEW: what each private holder's holding of a
  // building reveals about its premium (holderFloor.ts revealHolding).
  if (s.holdRevealM === undefined) {
    s.holdRevealM = s.month;
    for (const bbl of bbls) {
      if (s.holdings[bbl] || ownerOf(s, bbl)) continue;
      const h = holderOf(s, parcels, bbl);
      if (!h || h.kind === "lender") continue;
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const hv = holderView(s, rec, bbl, h.id);
      if (hv) revealHolding(s, h, bbl, hv.view, hv.value);
    }
  }
  for (const bbl of bbls) {
    const ev = evReview.has(bbl) || mat.review.has(bbl);
    if (blocked(bbl)) continue;
    // AT THE OPENING THE REVIEWS HAVE A PAST: a review that fell in the
    // LISTING_TERM_M − 1 months before the opening listed then, and is
    // still on the tape on its listing agreement (replaces the 8.02 loop of
    // back-dated exits for the reviews; the exits' own replay is above).
    let age = 0;
    if (!ev) {
      const basisM = deedBasisMonth(s, parcels, bbl);
      if (basisM === null) continue;
      age = mod12(s.month - basisM);
      if (age !== 0 && !(opening && age < LISTING_TERM_M)) continue;
      // ...and only once it has held the deed a year (§1222)
      if (s.month - age - basisM < 12) continue;
    }
    // A named firm's building goes to market through its own disposals (rivals.ts).
    const holder = holderOf(s, parcels, bbl);
    if (!holder || holder.kind === "lender") continue;
    // an event's own reason, where it is not a death's: a retirement (8.19), a divorce (8.21)
    const life = s.holderLife?.[holder.id];
    const reason: Listing["reason"] = ev && life?.reviewM === s.month && life.reviewWhy ? life.reviewWhy : "review";
    const rec = resolveRec(parcels, s, bbl);
    // Buildings only: vacant land comes to market at its own review (landSales, below).
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    // ITS OWN READ OF WHAT THE MARKET PAYS (2026-12-05; plans.ts sellerReadOf: the income on the roll the
    // deed conveys, at the cap its survey, its shop's deals and its own trades say), struck on the roll the
    // deed conveys (conveyedValue sizes the read's loan and tax, nothing else). It was the appraisal itself:
    // an owner that does not believe the market pays its floor does not list, whatever the appraiser says.
    const conveyed = conveyedValue(s, rec, bbl, false);
    if (conveyed <= 0) continue;
    const value = sellerReadOf(s, parcels, rec, bbl, conveyed, holder.id) || conveyed;
    // IT LISTS WHEN THE BROKER'S NUMBER CLEARS ITS RESERVE (step 5 L*,
    // holderFloor.ts; step 6 6.10 "BOV ≥ reserve, no canvass"): the least
    // price whose money in hand — after the cost of selling and the tax the
    // sale crystallises — beats keeping the building on its own mind, or that
    // an exchange into a replacement on the tape makes worth it. No bid round
    // is run: an owner does not canvass the street before it hires a broker;
    // the street meets the listing at the next review of the tape. (A review
    // has no outside offer in hand, so the reserve is the floor, L* = F.)
    const fl = holderFloorOn(s, parcels, rec, bbl, value);
    if (!fl || value < fl.reserve) {
      // ...AND AN OWNER THAT KEEPS IT DECIDES WHAT TO DO WITH IT (8.20)
      if (age === 0) holderWorks(s, parcels, holder, rec, bbl, value);
      continue;
    }
    // THE ASK is the seller's anchor (anchoredAsk, propmarket.ts: loss
    // aversion on what it paid — Genesove & Mayer), never under its reserve.
    // It runs the listing agreement's term (step 8 8.02) from the month the
    // review fell; one that runs out unsold is a lead (s.withdrawn, 6.14).
    const listedM = s.month - age;
    const ask = Math.round(anchoredAsk(s, rec, value) / 1000) * 1000;
    const listing: Listing = {
      bbl, ask: Math.max(ask, fl.reserve), listedM, reserve: fl.reserve, holder: fl.holder,
      expiresM: listedM + LISTING_TERM_M,
      reason,
    };
    onSellerClock(s, listing, fl.dueM);
    stampListing(s, rec, listing);
    holderAsk(s, parcels, rec, listing);
    s.listings.push(listing);
    listed.add(bbl);
    // A shop that knows you rings before the tape prints. Seed-hashed, no draw.
    maybeEarlyLook(s, listing, rec.address);
  }
}

/** THE DENOMINATOR EFFECT'S SALES (refreshListings; holderAlloc.ts rebalanceSales), the month's. */
export function listRebalance(s: GameState, parcels: ParcelTable, bbls: string[]) {
  const listed = new Set(s.listings.map((l) => l.bbl));
  const blocked = (bbl: string) =>
    listed.has(bbl) || !!s.holdings[bbl] || !!s.merged?.[bbl] || !!s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)
    || (s.cityJobs ?? []).some((j) => j.bbl === bbl && !j.orphaned);
  for (const { bbl, holder } of rebalanceSales(s, parcels, bbls)) {
    if (blocked(bbl)) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const conveyed = conveyedValue(s, rec, bbl, false);
    if (!(conveyed > 0)) continue;
    // its own read, as at a review (above)
    const value = sellerReadOf(s, parcels, rec, bbl, conveyed, holder) || conveyed;
    const fl = holderFloorOn(s, parcels, rec, bbl, value);
    const reserve = Math.round(Math.min(fl?.reserve ?? value, value) / 1000) * 1000;
    const ask = Math.round(anchoredAsk(s, rec, value) / 1000) * 1000;
    const listing: Listing = {
      bbl, ask: Math.max(ask, reserve), listedM: s.month, reserve, holder,
      expiresM: s.month + LISTING_TERM_M, reason: "rebalance",
    };
    stampListing(s, rec, listing);
    holderAsk(s, parcels, rec, listing);
    s.listings.push(listing);
    listed.add(bbl);
    maybeEarlyLook(s, listing, rec.address);
  }
}

export function refreshListings(s: GameState, parcels: ParcelTable, bbls: string[], opening = false) {
  // The register's own life runs first, so a book that came to market this
  // month is on the tape the player reads this month. (The opening's replay of
  // the register's past is not the month's step.)
  // (the month's refreshListings runs whole in Rust, sim.ts viaRs "refreshListings"; its six steps are proved one by one in test/rs-step.mjs)
  listHolderExit(s, parcels);
  // AT THE OPENING THE TAPE HAS A PAST (2026-11-18). Holders leave the market
  // at their own pace — estates, partnerships splitting (holderEvents.ts; the
  // exit dice went in step 8 8.12) — and what they list stays on the tape for a
  // listing agreement's term (LISTING_TERM_M). A tape opened in its first month carried
  // one month of those exits and nothing older, so some towns opened with not
  // one building for sale (seed 550991: 33 listings, every one a lot) where a
  // month or three on they carried 13-36. The opening runs the same register
  // for the months a listing lives, each listing dated the month it came up.
  if (opening) {
    for (let age = 1; age < LISTING_TERM_M; age++) {
      const before = new Set(s.listings.map((l) => l.bbl));
      listHolderExit(s, parcels);
      for (const l of s.listings) if (!before.has(l.bbl)) { l.listedM -= age; l.expiresM -= age; }
    }
  }
  repriceTape(s, parcels);
  // OWNERS DECIDE WHAT COMES TO MARKET (2026-11-11, REAL_ECONOMY_PLAN phase 3).
  //
  // The tape used to be a quota: a target count from the cycle and the credit
  // window, topped up by drawing random parcels, with distress on a coin read
  // off the same cycle. Nobody had decided to sell any of it. Now the supply
  // is the owners' own decisions:
  //
  //   A DEFAULT. A building whose loan has gone unpaid is sold by its owner or
  //   its lender (below) — the only source of distress on this tape.
  //
  //   A REVIEW. Every private owner looks at each of its buildings once a year,
  //   on its basis month's anniversary once held a year (step 8 8.05), and
  //   lists when its broker's opinion of value clears its reserve
  //   (holderFloor.ts): the building's value to it in use on its own kind of
  //   money's rate, the cost of selling and the tax a sale would crystallise,
  //   or the round trip of an exchange. Owners with a lower cost of capital
  //   than the street, or a gain they would pay tax on, hold.
  //
  // The register's events (estates, buyouts, windups: listHolderExit) stay.
  listDefaults(s, parcels);
  // (the opening's reviews have a past, so they are not the month's step)
  listReviews(s, parcels, bbls, opening);
  // THE DENOMINATOR EFFECT (step 8 8.24, holderAlloc.ts): an institution
  // whose real estate has run over its policy range lists the excess. A
  // seller that must cut its allocation takes the broker's value, not its
  // own keep: its reserve is the lesser of its floor and the value [D].
  if (!opening) listRebalance(s, parcels, bbls);
  // (every listing on the tape: what the steps above listed)
  landSales(s, parcels, bbls, new Set(s.listings.map((l) => l.bbl)));
}

/**
 * THE LAND TAPE (MDGA phase 3).
 *
 * The tape above draws parcels uniformly, so the vacant land it offered was
 * mostly the outskirts — ~85% of the city's vacant lots, where a building is
 * worth 0.4x its cost — and the handful of lots a builder could use almost
 * never came up. Measured over fifty years: 0-5 vacant lots listed at any
 * time, and the tape thinnest in a recession, which is exactly when the
 * distress asks a developer lives on appear. Two things real land markets do
 * that this one did not:
 *
 * LAND TRADES WHEN IT RIPENS. An owner of dirt that a builder (or a land
 * fund) can now pay for — the residual has overtaken the holder's option and
 * the comp floor — lists it at its review. The review is the owner's own:
 * once a year, on the anniversary of the month its basis was set (its
 * purchase, or the death that stepped it up), once held a year (§1222) —
 * step 8 8.17, design D17, as the buildings' review (D5).
 *
 * DISTRESSED LAND COMES FROM THE DEBT AND THE DEAD, NOT A DIE (8.17). The
 * slump hazard (0.4-0.6% of lots a month by phase, listed at a drawn
 * 0.72-0.90x) is gone: lots a lender forecloses, a balloon no desk will
 * refinance (streetLoans.ts maturityReviews) and an estate's sales
 * (holderEvents.ts) list on their own dates and terms. The "land" channel
 * has no consumers left.
 */
/**
 * A KEEPER'S WORKS (step 8 8.20, design D20). An owner whose review keeps a
 * building that has worn below standard (gradeOf worn or obsolete — the
 * plant a property condition assessment flags) asks what its best plan for
 * it is on its own mind (holderLife.ts holderKeepPlan, plans.ts through the
 * holder adapter); where that is to reposition it, it commissions the work
 * planValues priced: the deferred maintenance, then each programme the plant
 * can take, at the programmes' own costs (plans.ts repositionWork, dev.ts
 * programCost), one after another. Its proprietors put the money in (it
 * keeps no war chest: 8.07's sweep) and the contractors are paid; the
 * condition is the work's when it is done (s.deedCond), and it ages from
 * there. A firm's own works are rivals.ts's (step 6.19); the record is the
 * deed's, so it goes with a sale either way. No RNG.
 */
function holderWorks(s: GameState, parcels: ParcelTable, h: { id: string; name: string }, rec: ParcelRecord, bbl: string, value: number) {
  if (s.deedWorks?.[bbl]) return;
  const g = gradeOf(s, rec);
  if (g !== "worn" && g !== "obsolete") return;
  const view = dealView(s, rec, bbl, value, g);
  if (!view) return;
  const holder = holderOf(s, parcels, bbl);
  if (!holder || holder.id !== h.id) return;
  const best = holderKeepPlan(s, parcels, holder, rec, view, bbl);
  if (!best || best.plan !== "reposition") return;
  const w = repositionWork(s, rec, view.condIdx, view.catchUp);
  const spend = Math.round(w.spend);
  if (!(spend > 0) || !(w.q > view.condIdx)) return;
  const k = `holder:${h.id}`;
  mleg(s, k, "cash", spend, "ownerFunds", "x:proprietors");
  mleg(s, k, "cash", -spend, "capex", "x:contractors");
  (s.deedWorks ??= {})[bbl] = { q: w.q, doneM: s.month + Math.max(1, w.months), cost: spend, holderId: h.id };
  s.news.unshift({ q: s.month, kind: "info", bbl, text: `${h.name} is repositioning ${rec.address}: ${money(spend)} of work, done in ${Math.max(1, w.months)} months.` });
}

/**
 * WHEN AN OWNER REVIEWS A DEED (a lot, 8.17; a building, 8.05): the anniversary of its basis month — the
 * month it last traded, else the month its holder's basis was set
 * (holderLife.ts livesOf basis.m) [S law: §1222's one-year holding period
 * and the annual tax-bill cycle an owner reviews a holding on]. The holder's
 * basis is read once and kept, keyed by everything that can change it (a
 * trade, a pin to a retired firm's family, a sale's salt, a new generation,
 * the lives' anchor), so it is the same on a loaded game as on the one that
 * was saved, and a pure function of the state (the Rust port's replays read
 * states whose anchor differs within one process).
 */
// Kept per parcel table (2026-12-15): two towns share seeds, deed ids and holder ids, and a key with no town in it
// served the second town the first one's months (a hamlet then a city on one seed in one process: a city opening
// with four buildings on its tape that it would not have listed alone, and two it would; test/rs-newgame.mjs).
const DEED_BASIS = new WeakMap<ParcelTable, Map<string, { hid: string; gen: number; m: number }>>();
function deedBasisMonth(s: GameState, parcels: ParcelTable, bbl: string): number | null {
  const traded = s.lastTradeM?.[bbl];
  if (traded !== undefined) return traded;
  const key = `${s.seed}|${s.lifeAnchorM ?? ""}|${bbl}|${s.deedSalt?.[bbl] ?? ""}|${s.deedHolder?.[bbl]?.id ?? ""}`;
  let memo = DEED_BASIS.get(parcels);
  if (!memo) DEED_BASIS.set(parcels, memo = new Map());
  const got = memo.get(key);
  if (got && (s.holderLife?.[got.hid]?.gen ?? 0) === got.gen) return got.m;
  const h = holderOf(s, parcels, bbl);
  if (!h) return null;
  const m = holderBasisMonth(s, h, bbl);
  if (memo.size > 200_000) memo.clear();
  memo.set(key, { hid: h.id, gen: s.holderLife?.[h.id]?.gen ?? 0, m });
  return m;
}
const mod12 = (x: number) => ((x % 12) + 12) % 12;
export function landSales(s: GameState, parcels: ParcelTable, bbls: string[], listed: Set<string>) {
  // WHICH LOTS ARE VACANT asks only what stands on each (the bare record, value.ts
  // resolveRecBare) and whether a live job is on it (a set, built once: nothing in this
  // walk starts or ends a job). It used to resolve every deed in full and scan every
  // job for each: on a grown region, thousands of lots times hundreds of jobs a month.
  // The few lots read or listed below are resolved in full when they are.
  const vacant: { bbl: string; rec: ParcelRecord }[] = [];
  const jobs = new Set((s.cityJobs ?? []).filter((j) => !j.orphaned).map((j) => j.bbl));
  for (const bbl of bbls) {
    if (listed.has(bbl) || s.holdings[bbl] || s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)) continue;
    if (jobs.has(bbl)) continue;
    // A FIRM'S DIRT IS NOT A PRIVATE OWNER'S TO SELL. These listings are
    // anonymous private sellers; a lot in a named firm's book goes to market
    // through that firm's own disposals (rivals.ts), or not at all. Listing it
    // here put one deed on two balance sheets the moment anyone bought it
    // (invariants, syndicator seed 4000, month 63).
    if (ownerOf(s, bbl)) continue;
    const traded = s.lastTradeM?.[bbl];
    if (traded !== undefined && s.month - traded < 24) continue;
    const rec = resolveRecBare(parcels, s, bbl);
    if (!rec || rec.class !== "land" || !(rec.lotArea > 0)) continue;
    vacant.push({ bbl, rec });
  }
  if (!vacant.length) return;
  const full = (v: { bbl: string }) => resolveRec(parcels, s, v.bbl)!;
  const put = (bbl: string, rec: ParcelRecord) => {
    // A PUBLIC LISTING IS PRICED OFF COMPS, AND THE OWNER'S BELIEF IS A FLOOR.
    // A broker strikes the ask from comparable sales; what the owner believes
    // the dirt is worth (`ownerAskPsf`) is the reservation they will not sell
    // under. An owner who overvalues lists high and sits unsold — which is how
    // a land bust goes quiet instead of printing at cents. One who undervalues
    // does not give the lot away on the open market: competing bidders see the
    // listing and bid it to the comps. The owner's private misread pays a
    // developer only in a direct approach (`planDevelopment`'s land basis),
    // where one buyer meets one seller (Garmaise & Moskowitz 2004).
    // Ask = max(comps value, belief) (step 8 8.17): the broker's 0.97-1.08
    // draw around it is gone [D].
    const belief = ownerAskPsf(rec, s.econ) * rec.lotArea;
    const value = Math.max(landValue(rec, s.econ), belief);
    if (!(value > 0)) return;
    const ask = Math.round(value / 1000) * 1000;
    s.listings.push({
      bbl, ask, listedM: s.month,
      // the listing agreement's term (step 8 8.02), not a drawn life
      expiresM: s.month + LISTING_TERM_M,
      // ...AND THE RESERVATION IS STAMPED, or it is not one. Without it the
      // floor was 92% of the CURRENT ask, which the haggle walks down 5% a
      // round toward the one bid in the room: owners under no compulsion sold
      // lots at 1-9% of appraisal to a builder bidding its thin residual, and
      // those prints took the land level from 1.12 to 0.10 in four years
      // (seed 4). An owner who will not get its number lets the listing lapse.
      reserve: Math.round(belief / 1000) * 1000,
    });
    listed.add(bbl);
  };
  // ripe dirt finds its builder
  for (const v of vacant) {
    // Each owner reviews its dirt once a year, on its basis month's
    // anniversary (deedBasisMonth; it was a hash of the parcel, and before
    // that a 1-in-12 draw every month).
    const basisM = deedBasisMonth(s, parcels, v.bbl);
    if (basisM === null || mod12(s.month - basisM) !== 0) continue;
    const rec = full(v);
    const read = landRead(rec, s.econ);
    // ...OR A LAND FUND WANTS IT. Dirt nobody can build on today has buyers
    // too: the funds that hold lots for the builders who come later
    // (rivals.ts landFundBid — their own discounted residuals). An owner whose
    // reservation such a fund would clear gets the same call a ripe lot's
    // owner does, and the lot goes to market where every fund and builder can
    // bid it — which is what puts a sale of unripe dirt on the land tape.
    const ripe = read.builder > 0 && read.winner === "builder";
    if (!ripe) {
      const reservation = Math.max(landValue(rec, s.econ), ownerAskPsf(rec, s.econ) * rec.lotArea);
      if (!(reservation > 0) || landFundBid(s, parcels, rec) < reservation * (1 + BUY_CLOSING)) continue;
    }
    // A buyer clears its number at the review: it lists (the 25% coin is gone).
    put(v.bbl, rec);
  }
}

/**
 * PUT THE CUT LOTS BACK: every recorded split into the parcel table and the BBL list, in place, IN THE ORDER
 * THEY WERE CUT (s.cutOrder). Idempotent and a pure function of the state.
 *
 * The order is the point. The BBL list is the order every loop in the engine
 * walks the town, and for a BBL past 2^32 (all cut lots) the parcel table's
 * own key order is its insertion order too. A live game appends each plat's
 * lots the month its streets finish; the per-kind materializers walk their
 * records in the order they were FILED. (Measured on the 100-year runs of the
 * removed region map: a reload that rebuilt the same parcels in a different
 * order diverged within twelve months.) Saves from before the log replay by
 * kind, as before.
 */
/**
 * A LOAD PATH'S CUTS (the page's load, a save resumed, the worker's table): by the Rust engine where one is installed
 * (engineSwitch.cuts: Rust's table is the table of record and this one is filled from it), else by `restoreCuts`.
 */
export function restoreCutsHere(s: GameState, parcels: ParcelTable, bbls?: string[]): string[] {
  return engineSwitch.cuts ? engineSwitch.cuts(s, parcels, bbls) : restoreCuts(s, parcels, bbls);
}
export function restoreCuts(s: GameState, parcels: ParcelTable, bbls?: string[]): string[] {
  const added: string[] = [];
  if (s.cutOrder?.length) {
    const splits = new Map((s.splits ?? []).map((sp) => [String(sp.id), sp]));
    for (const c of s.cutOrder) {
      const k = c.slice(2);
      if (c[0] === "s") materializeSplit(parcels, bbls, splits.get(k), added);
    }
  }
  if (s.splits) added.push(...materializeSplits(s, parcels, bbls));
  return added;
}

/**
 * One month, mutating `s` in place. The public `advanceMonth` clones first;
 * `advanceUntilAttention` clones once and then ticks many months on the copy
 * — otherwise a year click paid for twelve deep-clones of a growing save, which
 * is most of why advancing decades felt like the UI had locked up.
 */
function tickMonth(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null,
): void {
  const steps = tickMonthSteps(s, parcels, bbls, adjacency);
  // no helpers: every read is struck where it is asked (in Rust when the
  // switch is on: value.ts landPsfNow; pricing the whole town at the pause,
  // as the helpers do, measured slower on one thread, 2026-12-12)
  for (let r = steps.next(); !r.done; r = steps.next()) { /* the firms' pause: nothing to hand off */ }
}

/**
 * CORES BESIDE THE MONTH'S OWN (option 2 step 1, ENGINE_SPEED_OPTIONS.md).
 * The engine never talks to a worker: whoever runs the month hands it this,
 * and the month asks it for work whose answer it would otherwise compute
 * itself, the same numbers either way. `n` helpers; `landPrices` prices a
 * shard of lots on a copy of the land market (value.ts landPricesFor) and
 * resolves null if the helper cannot answer (the lots are then priced when
 * read, as without helpers). state/simWorker.ts is the browser's;
 * tools/month-helpers.mjs is the harnesses'.
 */
export type MonthHelpers = {
  n: number;
  landPrices(i: number, recs: ParcelRecord[], econ: Econ): Promise<Float64Array | null>;
};

/**
 * The firms' turn opens on a market that holds still until its first deal:
 * the town's lots are priced on it, a shard to each helper and one here, while
 * the helpers work, and the helpers' prices go into the memo (value.ts
 * seedLandPrices). Without helpers this is never called.
 */
async function priceTownOnHelpers(s: GameState, parcels: ParcelTable, bbls: string[], h: MonthHelpers): Promise<void> {
  const k = h.n + 1;
  const shards: ParcelRecord[][] = Array.from({ length: k }, () => []);
  for (let i = 0; i < bbls.length; i++) {
    const rec = resolveRec(parcels, s, bbls[i]);
    if (rec) shards[i % k].push(rec);
  }
  const market = landMarketCopy(s.econ);
  const asks = shards.slice(1).map((recs, i) => h.landPrices(i, recs, market).catch(() => null));
  // this thread's shard, priced in place while the helpers work (in Rust when it is on)
  if (engineSwitch.landPrices) seedLandPrices(shards[0], s.econ, engineSwitch.landPrices(shards[0], s.econ));
  else for (const rec of shards[0]) landPsfNow(rec, s.econ);
  const got = await Promise.all(asks);
  for (let i = 0; i < got.length; i++) {
    const psf = got[i];
    if (psf && psf.length === shards[i + 1].length) { seedLandPrices(shards[i + 1], s.econ, psf); helperShards.answered++; }
  }
}
/** Shards the helpers have answered in this thread (display and checks only: state/simWorker.ts reports it). */
export const helperShards = { answered: 0 };

// The 1031 clock: at the close of the window, whatever gain the replacement
// bought did not cover is boot, and its share of the deferred tax is due —
// all of it when nothing was bought (actions.ts applyExchangeReplacement).
export function closeExchanges(s: GameState): void {
  for (const ex of (s.exchanges ?? []).filter((e) => s.month > e.deadlineM)) {
    const recognised = Math.max(0, ex.rolledGain - (ex.rolled ?? 0));
    const tax = exchangeTaxAtRisk(ex);
    if (tax > 0) {
      s.cash -= tax;
      s.taxesPaid = (s.taxesPaid ?? 0) + tax;
      logBooks(s, "taxes", tax);
    }
    const sale = ex.what ? ` (${ex.what})` : "";
    s.news.unshift({
      q: s.month, kind: "warn",
      text: (ex.replaced ?? 0) > 0
        ? `1031 window closed${sale} · ${money(ex.replaced ?? 0)} replaced of ${money(ex.minPrice)} · `
          + `${money(recognised)} of gain recognised as boot · ${money(tax)} tax due.`
        : `1031 window expired${sale} · nothing bought · ${money(tax)} deferred capital-gains tax now due.`,
    });
  }
  if (s.exchanges?.length) s.exchanges = s.exchanges.filter((e) => s.month <= e.deadlineM);
}

/** The firm's own month: its overhead, the mid-year notice of a plan unfunded, and what its cash costs or earns. */
export function chargeFirmMonth(s: GameState, parcels: ParcelTable): void {
  // --- the firm's own overhead ----------------------------------------------
  // Every cost in this game so far has been charged to a building. Real
  // operators also carry themselves: asset management, accounting, audit,
  // legal, the insurance programme, someone to answer the phone. It is not
  // billable to a property and it does not scale one-for-one with the
  // portfolio — the tenth building is cheaper to run than the first — but it
  // never goes away, and it is why an owner of two hundred assets does not
  // simply earn a hundred times the owner of two.
  //
  // Without it a century of accumulation was a free escalator; the sub-linear
  // exponent is what keeps scale worth having while still costing something.
  {
    // Charged against what you are RESPONSIBLE for, not how many doors you
    // have: a firm running fifty million needs one analyst, a firm running
    // five billion needs a department, and the second is cheaper per dollar.
    // A per-asset charge looked reasonable and was not — it billed a small
    // operator more overhead than their building earned in NOI.
    // AND IT IS CHARGED WHETHER OR NOT YOU OWN ANYTHING. This was gated on
    // holding something, so a firm that sold its book and sat on the cash paid
    // no overhead at all and compounded at the deposit rate for as long as it
    // liked — measured at $6M to $9.9M over fifty years with nothing deducted.
    // The fixed base is small and it never goes away, which is the point: an
    // office with no buildings in it is a cost, not a strategy.
    {
      // Last month's GAV (stamped at the portfolioMark below). Re-appraising
      // the book here AND again for net worth was two full walks per tick —
      // twelve redundant appraisals on every Year click. Month-one / old saves
      // with no stamp fall back to a single mark.
      // A SPECTATOR HAS NO OFFICE (2026-10-10). Nobody is at the desk in a
      // spectator run, and the firm it opened with is a placeholder; charging
      // it overhead for a century put every year-100 screen at "insolvent",
      // twenty-odd million in the red, for a firm nobody ran.
      const ga = s.spectator ? 0 : firmOverheadMonthly(s, parcels);
      s.cash -= ga;
      if (ga) logBooks(s, "ga", ga);
    }
  }

  // THE PLAN THAT IS NOT BEING FUNDED. The capital plan stops on its own when
  // the money is short, which is correct and is also the least visible thing in
  // the game: buildings quietly start sliding and nothing says why. Once a year,
  // and only when it is really happening.
  if (s.month % 12 === 6) {
    const cut = Object.values(s.holdings).filter((h) => h.planCutM !== undefined && s.month - h.planCutM <= 12).length;
    if (cut > 0) {
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Capital plan unfunded on ${cut} building${cut > 1 ? "s" : ""} this year. Deferred maintenance: those buildings age faster.`,
      });
    }
  }

  // Idle balances sit in a bank account and earn what a bank account earns.
  //
  // THE SWEEP RATE READS THE POLICY RATE — see sweepApy in types.ts. The flat
  // one per cent it replaces was a balance decision wearing a monetary label
  // (CLAUDE.md fake #4): deposits that ignore the rate the whole engine prices
  // debt off. Booked to its own line rather than into NOI, because bank
  // interest is not property income — and it joins January's taxable base
  // below, because money-fund interest is ordinary income in life too.
  // THE OPERATING ACCOUNT EARNS THE DEPOSIT RATE, the swept balance the bill
  // rate less the money fund's fee (cashInterestMonthly in lenders.ts, the one
  // rule every competitor's idle cash also earns by) — and only the first is
  // the bank's risk.
  // AN OVERDRAWN BALANCE IS BORROWED MONEY (2026-10-14). Negative cash paid
  // nothing, so a firm could run underwater for months on what was in effect
  // a free unsecured loan from its creditors. Whoever is carrying that hole
  // charges for it, at the price of unsecured paper — the short index plus
  // six points, about where a business overdraft sits over prime.
  if (s.cash < 0 && !s.setup?.sandbox) {
    const od = Math.round(-s.cash * ((s.econ.shortIndex ?? s.econ.indexRate) + 6) / 100 / 12);
    if (od > 0) { s.cash -= od; logBooks(s, "debtSvc", od); }
  }
  if (s.cash > 0) {
    const interest = Math.round(cashInterestMonthly(s, s.cash));
    if (interest > 0) {
      s.cash += interest; logBooks(s, "interest", interest);
      s.depositInterestYr = (s.depositInterestYr ?? 0) + interest;
    }
  }
}

/** Stale off-market asks lapse, on time and on price. */
export function expireApproaches(s: GameState, parcels: ParcelTable): void {
  // EXPIRE STALE OFF-MARKET ASKS — on time, and on price.
  //
  // A number holds for six months and the record for twelve. What it does not
  // do is survive the ground underneath it being repriced: an owner who quoted
  // you a figure and then watched their district get upzoned reads the news
  // like everybody else, and the old number is gone. Without this the quote was
  // a free option on a rezoning, and the ask could drift to a fraction of the
  // appraisal beside it — which is exactly what it looked like from the panel.
  for (const [bbl, a] of Object.entries(s.approaches)) {
    if (s.month > a.q + APPROACH_LIFE_M) { delete s.approaches[bbl]; continue; }
    // A NUMBER THAT HAS LAPSED IS NOT A CONVERSATION. Once the window on an
    // ask or an open bid request closes (approachLive) nothing in the engine
    // will close on it: buyOffMarket and counterOffMarket answer "That price
    // has expired", and approachOwner refused a fresh call because a record
    // was still there. The owner's number is gone; so is the record, and the
    // phone works again. Only a refusal keeps a memory past its window, and it
    // keeps it on its own clock (coldUntilM).
    if (!a.refused && !approachLive(a, s.month)) { delete s.approaches[bbl]; continue; }
    if (a.refused || !a.ask) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    // STRUCK ON WHAT THE DEED CONVEYS, like everything else that guards an
    // ask. This read `assetValue` — the class model — while the invariant and
    // the listing floor both read `conveyedValue`, the roll the deed actually
    // hands over. A building whose roll came in far ABOVE its model slipped
    // the withdraw test on the model's low number and then sat as a stale
    // quote at half its real appraisal: the same quantity with two different
    // answers, which is fake number three. One quantity now, everywhere.
    const v = conveyedValue(s, rec, bbl);
    if (v > 0 && a.ask < v * 0.85) {
      delete s.approaches[bbl];
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${rec.address}: owner withdrew their asking price (market moved).`,
      });
    }
  }
}

/** January: the desks' loan scale, the assessor's roll on the firm's deeds, and last year's income tax. */
export function yearEndTax(s: GameState, parcels: ParcelTable): void {
  // ...and the desks re-read what a building in this town is worth
  s.loanScale = cityLoanScale(s, parcels);
  let taxable = 0;
  // THE VEHICLE'S INCOME IS NOT THE SPONSOR'S — AND NOT THE VEHICLE'S TO
  // PAY TAX ON. A real estate fund is a partnership: it files a return and
  // pays nothing, and each partner is taxed on its allocated share. A fund
  // deed's NOI, interest and depreciation are struck on their own line and
  // the sponsor carries its co-invest share of the result into its own
  // return (a loss nets against its other income, as a K-1 loss does). The
  // LPs' shares are taxed on the LPs' returns, off this book. The promote is
  // taxed when it is paid (fund.ts applyDistribute).
  const liveFund = s.fund && !s.fund.settled ? s.fund : undefined;
  let fundTaxable = 0;
  let firmDepr = 0;
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    // THE TOWN REVALUES ON A CYCLE, NOT EVERY JANUARY (value.ts
    // REVAL_YEARS, CGS §12-62(b)). Between revaluations the roll value
    // stands where the last one left it: in a rising market the bill trails
    // the price, in a falling one it sits on a value that no longer exists
    // until the next revaluation — or until the owner files and wins
    // (tax.ts). A revaluation re-marks to the appraisal in BOTH directions:
    // Connecticut lets a town phase in increases but not decreases (CGS
    // §12-62c), and no phase-in is modelled. This used to close 32% of the
    // gap up and 9% down every January — a ratchet with no statute behind
    // either number. The city's own grand list follows the same schedule
    // (citygov.ts), as does every other deed in town.
    // ...AND THE COUNTY'S VALUE IS ITS OWN (owner, 2026-12-02: "the county
    // should appraise things differently for property tax purposes"). An
    // assessor values by mass appraisal: the market rent, vacancy and
    // expenses typical of the building's class, location and condition,
    // capitalised — not the owner's own leases, their terms and their
    // reversion, which is the lender's and the buyer's appraisal
    // (ownedHoldingValue). The street's buildings were already assessed so
    // (value.ts annualAppraisals, the assessment roll); the player's were
    // taxed on their appraisal [S: IAAO Standard on Mass Appraisal of Real
    // Property 2017, the income approach on market (economic) rent]. A
    // leased fee keeps its appraisal: the county assesses the fee.
    const v = h.groundLeased ? ownedHoldingValue(s, parcels, h) : assessedValue(s, rec, h.condition, h.condIdx);
    h.assessed = isRevaluation(s.month) ? Math.round(v) : (h.assessed ?? h.costBasis);
    // taxable income: NOI less interest less straight-line depreciation on
    // the improvement half of the basis.
    // Taxable income includes the ground coupon on a leased fee — same deed
    // NOI the header and the debt page use. Vacant freehold dirt still has
    // no taxable NOI here (carry is not income).
    const noi = ownedHoldingNoiYr(s, parcels, h);
    // The junior coupon is interest too — mezz is deductible like the senior.
    const interest = (h.loan ? (h.loan.balance * h.loan.ratePct) / 100 : 0)
      + (h.mezz && h.mezz.balance > 0 ? (h.mezz.balance * h.mezz.ratePct) / 100 : 0);
    // Straight-line over the statutory life, on the IMPROVEMENTS only —
    // land is never depreciable. Residential rental property runs 27.5
    // years and everything else 39, which is why an apartment building
    // shelters materially more income than an office block of the same
    // price, and why the recapture bill on the way out is larger too.
    //
    // The improvement share is ALLOCATED, not assumed — see depreciableBasis
    // in tax.ts. It was a flat 80% of basis on every deed, which over-
    // sheltered a downtown tower standing on half its own price and under-
    // sheltered a shed on cheap ground. `v` is reused as the denominator so
    // the split reads the same mark the assessment two lines above does.
    const improvements = depreciableBasis(rec, s.econ, h.costBasis, v);
    const life = deprLifeYrs(rec.class);
    const deprCapacity = improvements - (h.deprTaken ?? 0);
    const depr = Math.max(0, Math.min(improvements / life, deprCapacity));
    h.deprTaken = (h.deprTaken ?? 0) + depr;
    h.deprYr = Math.round(depr);
    const inFund = purseOf(s, h) === "fund";
    if (!inFund) firmDepr += depr;
    // A partnership passes its income through: on a JV deed the owner is
    // taxed on their share (depreciation already runs on their basis alone).
    if (inFund) { fundTaxable += noi - interest - depr; continue; }
    // A DEED THE FUND CO-OWNS passes its income through both ways: the
    // vehicle's share to the fund's partners (the sponsor's co-invest share
    // of it below), the rest straight to the sponsor.
    const co = coShareOn(s, h);
    if (co > 0) {
      fundTaxable += (noi - interest - depr) * co;
      taxable += (noi - interest - depr) * (1 - co);
      continue;
    }
    // A syndicated deed's basis is the whole deal's, so its depreciation
    // passes through at the sponsor's share like the income does.
    if (s.syndications?.[h.bbl]) { taxable += (noi - interest - depr) * taxShare(s, h); continue; }
    taxable += (noi - interest) * (1 - partnerShare(s, h)) - depr; // losses net against gains across the portfolio
  }
  if (liveFund) taxable += fundTaxable * gpCapitalShare(liveFund);
  // THE FIRM'S OWN COSTS ARE DEDUCTIBLE. Overhead (last year's G&A), the
  // pooled facility's interest (its deeds carry no loan of their own) and
  // the revolver's were never taken off, so a firm running a facility, a
  // line or an office was taxed on income it had spent.
  {
    const lastYr = s.month / 12 - 1;
    const ga = (s.books ?? []).find((b) => b.yr === lastYr)?.ga ?? 0;
    const facInt = s.facility && s.facility.balance > 0 ? (s.facility.balance * s.facility.ratePct) / 100 : 0;
    const locInt = (s.loc?.balance ?? 0) > 0 ? ((s.loc!.balance) * locRate(s)) / 100 : 0;
    taxable -= ga + facInt + locInt;
  }
  // Carried interest received this year — the sponsor's own income.
  taxable += s.promoteIncomeYr ?? 0;
  s.promoteIncomeYr = 0;
  // Fees from the sponsor's own syndicates — earned income (syndicate.ts).
  taxable += s.feeIncomeYr ?? 0;
  s.feeIncomeYr = 0;
  // Deposit interest is ordinary income — the money fund sends a 1099. It
  // was invisible to the taxman when the deposit paid a flat 1%; now that
  // the sweep reads the policy rate, the after-tax yield is the honest one:
  // T-bills at 8% net 6% while a building's paper losses shelter its cash.
  taxable += s.depositInterestYr ?? 0;
  s.depositInterestYr = 0;
  // THE LOSS CARRIES. Netting happens in settleIncomeTax so the cheque, the
  // news line and the Books page are one answer — see tax.ts for the 80%
  // §172(a) cap and why there is no expiry.
  closePnlDepreciation(s, s.month / 12 - 1, firmDepr);
  const yr = settleIncomeTax(taxable, s.taxLossCarry ?? 0);
  const priorCarry = Math.max(0, s.taxLossCarry ?? 0);
  s.taxLossCarry = yr.carry;
  const M = (n: number) => n >= 1e6 ? `${money(n)}` : `$${Math.round(n / 1000)}K`;
  if (yr.tax > 1000) {
    s.cash -= yr.tax;
    s.taxesPaid = (s.taxesPaid ?? 0) + yr.tax;
    logBooks(s, "taxes", yr.tax);
    // A shelter the player cannot see is a shelter they will not plan
    // around, so the line says what the carry did and what is left of it.
    const shel = yr.sheltered > 1000
      ? ` ${M(yr.sheltered)} of carried-forward loss went against it`
        + (yr.carry > 1000 ? `, ${M(yr.carry)} still banked.` : `, and the bank is now empty.`)
      : yr.carry > 1000
        ? ` ${M(yr.carry)} of loss stays banked — a carryforward reaches only 80% of a year's income.`
        : "";
    s.news.unshift({
      q: s.month, kind: "info",
      text: `Tax season: ${M(yr.tax)} due on last year's income (after interest, overhead and depreciation).${shel}`,
    });
  } else if (yr.carry > priorCarry + 100_000) {
    // A sheltered year used to pass in silence, which is how a player learns
    // nothing from the best tax outcome the business offers.
    s.news.unshift({
      q: s.month, kind: "info",
      text: `Tax season: no income tax due — depreciation and interest produced a taxable loss. `
        + `${M(yr.carry - priorCarry)} banked against future income; ${M(yr.carry)} carried forward in all.`,
    });
  }
}

/** The month's mark: GAV for next month's overhead, the net worth on the record (portfolioMark). */
export function markMonth(s: GameState, parcels: ParcelTable): number {
  const { nw, gav } = portfolioMark(s, parcels);
  s.prevGav = Math.round(gav);
  s.nwHistory.push(Math.round(nw));
  return nw;
}

/** How long since anybody was at the door, and the century passed. */
export function quietDeskAndCentury(s: GameState): void {
  // THE QUIET DESK — how long since anybody was at the door.
  //
  // Measured over six fifty-year runs of competent play: 69.8% of months had
  // NOTHING new arrive, the first decade ran at 87%, and the longest silence
  // was 41 consecutive months. The cause is structural and it is one sentence:
  // every inbound channel in this engine is gated on the SIZE of your book.
  // LOIs need vacancy you own, offers need buildings you own, balloons need
  // loans you took. A player with two buildings gets two buildings' worth of
  // post, forever, and the front of the game is a solitaire played against a
  // listings tape that never talks back.
  //
  // So one channel gets gated on the opposite — see tickBrokerCalls. This is
  // what it reads. It counts a letter, an offer, a bid list, an off-market
  // call and a live negotiation, and nothing else: a covenant breach is a
  // condition of your own balance sheet, not a person with a file waiting for
  // an answer, and a broker deciding whose afternoon is free does not consult
  // your loan documents.
  {
    // A LETTER GOES STALE. The tour puts one to three letters on the desk at
    // once and they sit there until they expire, so counting every standing
    // letter made the desk read as busy for the whole time a single unanswered
    // choice was open — and the floor below, which exists precisely to break a
    // drought, switched itself off for the duration. Somebody at the door is
    // somebody who arrived recently. After that they are furniture.
    const atDoor = s.lois.filter((l) => s.month - (l.arrivedM ?? s.month) <= 1).length
      + Object.values(s.holdings).filter((h) => h.sale?.offer || h.sale?.bids?.length).length
      + Object.values(s.approaches).filter((a) => a.inbound && !a.refused && a.ask).length
      + Object.keys(s.talks ?? {}).length;
    s.quietMs = atDoor ? 0 : (s.quietMs ?? 0) + 1;
  }

  // The century is a marker you pass, not the end of the game. It used to set
  // gameOver and stop the run cold.
  if (!s.milestones.century && s.month >= CENTURY_MONTHS) {
    s.milestones.century = s.month;
    const built = Math.round((100 * (s.builtAtStart + Object.keys(s.built).length)) / Math.max(1, s.totalLots));
    // WHAT IT WAS WHEN YOU GOT HERE, read off the town rather than asserted.
    // This said "two-fifths empty lots" as a fixed phrase, which was true of
    // one preset on a ladder that now runs from 69% empty to 14%. Same fault as
    // the opening news item, one line apart in the same file.
    const empty0 = Math.round(100 * (1 - s.builtAtStart / Math.max(1, s.totalLots)));
    s.news.unshift({
      q: s.month, kind: "event",
      text: `◆ 100 years. Vacant lots then: ${empty0}%; built today: ${built}%; your buildings: ${Object.keys(s.holdings).length}.`,
    });
  }
}

/** The month's news trimmed, and deeds that left the book take what was tied to them: a leased fee, an assembled site's lots, a workout file, the deed's ledger. */
export function closeDeedsMonth(s: GameState): void {
  if (s.news.length > 120) s.news.length = 120;

  // A deed that left the book takes its leased fee with it — the lease
  // continues off-book, it does not evaporate. A creditor can seize land out
  // from under a lease at any point in the month; the ledger agrees by month-end.
  for (const bbl of Object.keys(s.groundLeases ?? {})) {
    if (!s.holdings[bbl]) transferGroundLeaseOffBook(s, bbl);
  }
  // AN ASSEMBLED SITE STAYS ONE SITE WHOEVER OWNS IT. A player's site keeps
  // its lots as deeds (actions.ts assembleLots); a firm's or the street's has
  // absorbed them. A site goes as a whole, by any door — a sale, a seizure, a
  // receiver: a lot of yours left behind under a site you no longer hold
  // leaves your book with it, deposits and all. The lots never fall back out:
  // a building, if one stands, stands across all of them.
  for (const [child, parent] of Object.entries(s.merged ?? {})) {
    if (s.holdings[parent] || !s.holdings[child]) continue;
    moveDeposit(s, s.holdings[child], -depositsOn(s.holdings[child]));
    delete s.holdings[child];
  }
  // The same for a workout file. A deed that left the book by any route takes
  // its default with it — a file on a building you no longer own would
  // otherwise sit there and eventually foreclose on somebody else's property.
  for (const bbl of Object.keys(s.workouts ?? {})) {
    if (!s.holdings[bbl]?.loan && !(s.holdings[bbl]?.mezz?.balance)) delete s.workouts![bbl];
  }
  // ...and its equity ledger. An exit closes its own; this catches the routes
  // that take a deed with no exit record (a receiver selling a crossed pool).
  sweepDeedLedgers(s);
}

/** The insolvency clock: the months underwater, the creditors' seizures from six months, the end at two years (not in a sandbox). */
export function insolvencyMonth(s: GameState, parcels: ParcelTable): void {
  // insolvency: after six months underwater the creditors don't end you — they
  // start taking things. One asset a month, sold at a distressed bid, until the
  // balance is square. You only lose when the line is exhausted and there is
  // nothing left to take.
  // EIGHT YEARS IN A ROW, NOT EIGHT YEARS IN TOTAL. This counted every
  // negative month of the whole run and never reset, so a firm that had been
  // briefly overdrawn a few times over decades was ended while solvent
  // (measured: a $17.7M net worth firm, run over at month 235).
  if (s.cash >= 0) s.underwaterMs = 0;
  // SANDBOX: no creditors, no seizures, no end (setup.ts). The run is flagged
  // and kept out of run records, goals and milestones, so nothing it does is
  // scored against a run that played the real thing.
  if (s.cash < 0 && !s.setup?.sandbox) {
    s.insolventMs++;
    s.underwaterMs = (s.underwaterMs ?? 0) + 1;
    // THE SAME CLOCK THE STREET RUNS ON (2026-10-14). The player had a year
    // before anything was seized and eight years before the run ended; a firm
    // on the street hands back its first building at six months and is
    // finished at fourteen. Creditors do not wait longer for one borrower than
    // for another: seizures from six months, the end at two years.
    if (s.insolventMs === 3) {
      s.news.unshift({ q: s.month, kind: "warn", text: "Cash negative for three months. Creditors begin seizing assets in three more." });
    }
    if ((s.underwaterMs ?? 0) >= 24) {
      s.gameOver = {
        // IT IS CASH, NOT NET WORTH (2026-11-12): the clock counts months the
        // firm could not pay its bills. A firm can hold buildings marked well
        // above their debt and still be here — illiquid, its seized buildings
        // sold at distressed bids that barely clear their loans. The message
        // said "negative net worth", and a playthrough ended with $3.6M of it.
        cause: "Insolvency: two years unable to pay your bills (cash below zero) — creditors took over. Game over.",
      };
      s.news.unshift({ q: s.month, kind: "warn", text: "Game over: two years with cash below zero — your creditors foreclosed, whatever the buildings are marked at." });
    } else if (s.insolventMs >= 6) {
      // Last draw before the bailiff — if the line still covers the hole,
      // there is nothing to seize.
      viaRs("coverCashShortfall", s, () => coverCashShortfall(s, parcels));
      if (s.cash >= 0) {
        s.insolventMs = 0;
      } else {
      // A FILE ON THE DESK OUTRANKS THE BAILIFF.
      //
      // This seizure path predates the workout desk and ran alongside it: a
      // building could be three months into a foreclosure you were actively
      // negotiating and get taken by the general creditors instead, deleting
      // the file mid-conversation. Anything already in workout is spoken for —
      // that lender has a lien and a process, and the unsecured creditors
      // queue behind both. A note whose monthly coupon the firm can still
      // fund (cash or line) is also off-limits — that is a performing debt,
      // not salvage for the general creditors.
      const seizable = (filedToo: boolean) => Object.values(s.holdings)
        .filter((h) => !s.developments[h.bbl] && (filedToo || !s.workouts?.[h.bbl])
          && !(h.loan && couponFundable(s, parcels, h)));
      let owned = seizable(false);
      // THE RUN DOES NOT END WITH EQUITY ON THE BOOK. A twelve-year campaign
      // in the playable ended on "the creditors took everything, and it
      // wasn't enough" with one building still owned — $3.14M of appraisal
      // against the paper, $887K of net worth printed on the same card —
      // because that building had a covenant file open and the file kept it
      // off this list while the line sat over-advanced. A file outranks the
      // bailiff for as long as there is anything else to take or any line to
      // draw. When there is neither, the bankruptcy sale runs the filed
      // building through the same waterfall — the mortgagee's lien is paid off
      // the top and its file closes with the deed — and the surplus clears
      // the hole. Only a book with nothing saleable at all ends the run.
      if (!owned.length && locAvailable(s, parcels) <= 0 && fundableNow(s, parcels) <= 0) owned = seizable(true);
      if (owned.length) {
        // creditors take the most valuable thing you own — of what is yours
        // alone first. A syndicated deed is the deal's, not the sponsor's:
        // its creditors can reach the sponsor's interest in it, not the
        // investors' building, so it is the last thing they go after.
        const mine = owned.filter((h) => !s.syndications?.[h.bbl]);
        let pick = (mine.length ? mine : owned)[0], pickV = -Infinity;
        for (const h of (mine.length ? mine : owned)) {
          const rec = resolveRec(parcels, s, h.bbl);
          const v = rec ? ownedHoldingValue(s, parcels, h) : 0;
          if (v > pickV) { pickV = v; pick = h; }
        }
        const rec = resolveRec(parcels, s, pick.bbl)!;
        // Creditors liquidating a distressed borrower get the distressed bid,
        // not a polite 15% off — and every seizure goes on the sponsor's record.
        // On a syndicated deed it is not a fire sale: the investors replace
        // their sponsor as manager and take out its interest at the
        // appraisal, less the costs of the change (3%), and the deal's
        // waterfall pays them their share first. The sponsor's creditors get
        // what the sponsor's interest was worth.
        const gpOut = !!s.syndications?.[pick.bbl];
        // Senior + mezz — same stack as a voluntary sale. Leaving mezz off
        // the waterfall paid the sponsor Cordage's junior in cash.
        const stack = stackPayoff(pick, s.month, s.econ);
        const lien = stack.balance;
        const breakFee = stack.penalty;
        // Facility collateral used to walk off at seizure with only the
        // mortgage waterfall — facility loans clear the deed mortgage, so lien
        // was $0 and tickFacility then silently dropped the BBL. Same money
        // pump a voluntary sale pays releaseCost to stop.
        const release = releaseCost(s, parcels, pick.bbl);
        // Otherwise the creditors sell it to the room (foreclosureSale), and
        // they CREDIT-BID WHAT THEY ARE OWED (2026-11-28): the mortgage, its
        // break cost, the facility's release price and the judgments behind
        // the hole in the account, grossed up for the sale's costs (the net is
        // linear in the price, so one quote gives the share exactly). A third
        // party takes the deed only by bidding more; otherwise the creditors
        // take it for their claim (or for its value, if that is less) and the
        // borrower sees no surplus. It used to be paid the full mark in cash
        // whenever the room was empty — more than a room with a bid paid.
        const netShare = saleTaxQuote(pick, 1_000_000, s).net / 1_000_000;
        const claim = Math.ceil((lien + breakFee + release + Math.max(0, -s.cash)) / Math.max(1e-6, netShare));
        const sale = gpOut ? null : foreclosureSale(s, parcels, rec, pick.bbl, pickV, claim);
        const gross = sale ? sale.px : Math.round(pickV * 0.97);
        // A SEIZURE IS STILL A SALE, AND A SALE HAS A WATERFALL.
        //
        // The whole gross used to land in the account. Measured on a
        // free-and-clear $15.50M building with the clock at twelve months, that
        // moved the balance from -$5.00M to +$8.03M in a single tick — 84.1% of
        // appraisal, in cash, for a deed the creditors had just carried off,
        // with no commission, no transfer stamps, no legal and no tax on the
        // gain. It made the exit you did not choose cheaper than the one you
        // did, and on an unlevered building it read to the player exactly as it
        // was: the game taking the property and paying appraisal for it.
        //
        // The order is the real one. The referee, the broker and the county are
        // paid off the top, the mortgage is a lien and takes what is left
        // before anybody else, and only the surplus after all of that reaches
        // the borrower — which on anything levered is nothing. What the sale
        // does not cover does not evaporate either: it is the lender's loss on
        // non-recourse paper and yours on paper you signed for.
        const { net, tax } = saleTaxQuote(pick, gross, s);
        // A JV partner takes its share of any surplus that reaches the owners.
        const shortfall = Math.max(0, lien + breakFee - net);
        // THE MORTGAGE'S SHORTFALL IS SETTLED ONCE, BELOW, BY WHOEVER OWES IT
        // (2026-11-17). The owners' share was net - lien - fee - release, which
        // on an underwater building is the shortfall with a minus sign — and
        // it was added to cash. A non-recourse borrower paid the whole hole
        // while the lender charged the same dollars off, and a recourse
        // borrower paid it twice (test/seizure-shortfall.mjs; a playtest's
        // $646K non-recourse note took cash from -$29K to -$604K). The lien
        // takes what the sale nets and no more; the rest is the recourse
        // charge or the lender's loss.
        const secured = !!(pick.loan || pick.mezz);
        const rpB = routeProceeds(s, pick, net - lien - breakFee + (secured ? shortfall : 0) - release);
        const toBorrower = rpB.toSponsor + rpB.toVehicle;
        // toBorrower can go negative when the release premium exceeds net —
        // same as acceptSaleOffer: the lien settles even if cash deepens.
        s.cash += toBorrower;
        if (toBorrower >= 0) logBooks(s, "sold", toBorrower, pick.bbl);
        else logBooks(s, "debtSvc", -toBorrower, pick.bbl);
        // A forced disposition is a taxable one. The bill on a gain you never
        // saw in cash is the thing that finishes a distressed sponsor, and it
        // is the reason handing back the keys beats being levied.
        // A vehicle deed's gain passes through: the sponsor pays its
        // co-invest share, the vehicle pays nothing (sponsorsSaleTax).
        const owed = purseOf(s, pick) === "fund" || coShareOn(s, pick) > 0 ? Math.round(tax * taxShare(s, pick)) : tax;
        if (owed > 0) {
          s.cash -= owed;
          s.taxesPaid = (s.taxesPaid ?? 0) + owed;
          logBooks(s, "taxes", owed);
        }
        // who holds the mortgage — and the deed, if it takes it by credit bid
        const mortgagee = pick.loan ? (pick.loan.holder ?? productById(pick.loan.product).lender)
          : pick.mezz ? (pick.mezz.holder ?? "Cordage Debt Partners") : undefined;
        let seniorCharged = 0, youPay = 0;
        if (shortfall > 0 && (pick.loan || pick.mezz)) {
          // THE JUNIOR TAKES THE FIRST LOSS (auction.ts, the July sale, the
          // same waterfall). The net pays the senior's claim — its balance and
          // break cost — first and the junior's after it, so the hole is the
          // mezz's up to its whole claim and only the rest is the senior's.
          // This charged the senior first ("senior eats first; Cordage takes
          // what's left"), so the bank wrote off a loss its mezz was there to
          // absorb. A guarantee follows the note it was given on: a recourse
          // senior makes the firm pay the senior's deficiency, not the mezz's.
          const seniorClaim = pick.loan ? stack.seniorBal + stack.seniorPenalty : 0;
          const mezzHole = Math.min(shortfall, Math.max(0, lien + breakFee - seniorClaim));
          const seniorHole = shortfall - mezzHole;
          youPay = (seniorHole > 0 && pick.loan?.recourse ? seniorHole : 0) + (mezzHole > 0 && pick.mezz?.recourse ? mezzHole : 0);
          if (youPay > 0) { s.cash -= youPay; logBooks(s, "debtSvc", youPay, pick.bbl); }
          if (seniorHole > 0 && pick.loan && !pick.loan.recourse) {
            chargeLenderLoss(s, pick.loan.holder ?? productById(pick.loan.product).lender, seniorHole, { borrower: "You", id: "player", bbl: pick.bbl, cls: "income", how: "forced sale" });
            seniorCharged = seniorHole;
          }
          if (mezzHole > 0 && !pick.mezz?.recourse) {
            chargeLenderLoss(s, pick.mezz?.holder ?? "Cordage Debt Partners", mezzHole, { borrower: "You", id: "player", bbl: pick.bbl, cls: "junior", how: "forced sale" });
          }
        }
        if (release > 0 && s.facility) {
          s.facility.balance = Math.max(0, s.facility.balance - release);
          s.facility.bbls = s.facility.bbls.filter((b) => b !== pick.bbl);
          if (s.facility.balance <= 0) delete s.facility;
        }
        {
          const ex: Exit = { bbl: pick.bbl, address: rec.address, boughtM: pick.boughtM, soldM: s.month, price: gross, basis: pick.costBasis, gain: gross - pick.costBasis, forced: true };
          settleDeedPayablesAtExit(s, parcels, pick.bbl, pick);
          closeDeedLedger(s, ex);
          s.exits.push(ex);
        }
        if (s.groundLeases?.[pick.bbl]) transferGroundLeaseOffBook(s, pick.bbl);
        moveDeposit(s, s.holdings[pick.bbl], -depositsOn(s.holdings[pick.bbl]));   // the deposits go with the deed
        s.lastTradeM = s.lastTradeM ?? {};
        s.lastTradeM[pick.bbl] = s.month;
        leaveDeedCond(s, pick.bbl);
        delete s.holdings[pick.bbl];
        if (s.workouts?.[pick.bbl]) delete s.workouts[pick.bbl];
        // THE FIRE-SALE BUYER IS A FIRM ON THE STREET. "A distressed buyer"
        // paid for the deed and took it into no book at all. A third party's
        // winning bid: that firm takes it (or the keenest firm on distress that
        // can pay the price). A credit bid: the creditors hold the deed — the
        // mortgagee as its REO, booked at its bid — and list it; no comp, as
        // nothing traded at arm's length (rivals.ts conveyForeclosed).
        //
        // THE MORTGAGEE'S SHARE OF THE CREDIT BID. The creditors' bid is the
        // whole claim — the mortgage, and behind it the facility's release and
        // the judgments behind the hole in the account — but the mortgagee lent
        // only its own part. Its REO is booked at the bid and it carries the
        // share of it that was its own debt (reoShare, lenders.ts
        // settleReoSale), so a resale under the bid is not charged to the bank
        // for dollars the judgment creditors were owed.
        let fireBuyer: string | null = null;
        if (sale) {
          const ownClaim = pick.loan ? stack.seniorBal + stack.seniorPenalty : lien + breakFee;
          const share = net > 0 ? Math.min(1, Math.max(0, ownClaim) / net) : 1;
          fireBuyer = conveyForeclosed(s, parcels, rec, sale, {
            seller: firmShort(s), creditors: "your creditors", cond: pick.condition, mark: pickV,
            reo: lien > 0 && mortgagee ? { lender: mortgagee, loanBasis: Math.min(Math.round(pickV), lien), reoLoss: seniorCharged, share } : undefined,
          });
        } else {
          recordComp(s, parcels, rec, gross, "the deal's investors", firmShort(s), true, pick.condition);
        }
        markSponsor(s, youPay > 0 ? "deficiency" : "seized", rec.address, youPay > 0 ? youPay : shortfall);
        s.lois = s.lois.filter((l) => l.bbl !== pick.bbl);
        // A seizure can leave cash still short while the revolver still has
        // room (the sale waterfall took the deed; the line was never asked).
        // Draw before the next month's clock reads the balance.
        viaRs("coverCashShortfall", s, () => coverCashShortfall(s, parcels));
        s.news.unshift({
          q: s.month, kind: "warn",
          text: (gpOut
            ? `Your creditors took your interest in ${rec.address}. Investors replaced you as manager and took the building at ${money(gross)} (appraisal less transfer costs; their share first). `
            : sale && !sale.bid
              ? `The creditors took ${rec.address} by credit bid at ${money(gross)}${lien > 0 && mortgagee ? ` (${mortgagee} holds it)` : ""} — `
                + (claim < pickV ? `what they were owed, ${(100 * (1 - gross / Math.max(1, pickV))).toFixed(0)}% under the mark` : `its value; they were owed ${money(claim)}`)
                + `; nobody in the room bid more. `
              : `The creditors took ${rec.address} — sold ${fireBuyer ? `to ${fireBuyer} ` : "on credit and listed for the street "}at ${money(gross)}, ${(100 * (1 - gross / Math.max(1, pickV))).toFixed(0)}% under the mark. `)
            + (lien > 0 || release > 0
              ? shortfall > 0
                ? `Did not cover the ${money(lien)} mortgage${youPay > 0 ? `; recourse shortfall ${money(youPay)} of ${money(shortfall)} charged to you` : `; ${pick.loan?.recourse || pick.mezz?.recourse ? "your guarantee was not called (the hole sat in the note you did not sign for)" : "non-recourse"}, the lenders wrote off ${money(shortfall)}`}. `
                : `Liens of $${(((lien + release) / 1e6)).toFixed(2)}M repaid; surplus to you ${money(Math.max(0, toBorrower))}. `
              : `Net to you ${money(Math.max(0, toBorrower))} after sale costs${owed > 0 ? ` and ${money(owed)} tax on the gain` : ``}. `)
            + `${s.cash < 0 ? "Cash still negative." : "Cash back to positive."}`,
        });
        s.insolventMs = s.cash < 0 ? 6 : 0;
      } else if (locAvailable(s, parcels) > 0 || fundableNow(s, parcels) > 0) {
        // Book empty of seizable deeds (everything in workout / development /
        // coupon-current) but liquidity remains — keep the run alive.
        viaRs("coverCashShortfall", s, () => coverCashShortfall(s, parcels));
        if (s.cash >= 0) s.insolventMs = 0;
      } else if (Object.values(s.developments).some((d) => s.holdings[d.bbl])) {
        // A JOB IN THE GROUND IS STILL AN ASSET. The run used to end here with
        // a half-built building on the book — net worth positive, "the
        // creditors took everything" — because the bailiff could not reach a
        // job. The receiver takes the site and the frame, pays off the
        // construction lender from what a stranger will give for them (the
        // land and about half of what was sunk, as a rival's stalled frame
        // goes to the tape: rivals.ts orphanToTape), and puts it on the tape
        // for someone else to finish. A syndicated job lost this way broke
        // its completion guarantee (syndicate.ts closeSyndication).
        const d = Object.values(s.developments).filter((x) => s.holdings[x.bbl])
          .sort((a, b) => (b.equitySpent + b.drawn) - (a.equitySpent + a.drawn))[0];
        const { address, sunk, gross, surplus, shortfall } = receiverTakesJob(s, parcels, d);
        markSponsor(s, "seized", address, shortfall);
        viaRs("coverCashShortfall", s, () => coverCashShortfall(s, parcels));
        s.news.unshift({
          q: s.month, kind: "warn",
          text: `Receiver took your project at ${address}: site and frame ${Math.round(100 * sunk / Math.max(1, d.costTotal))}% built, valued at ${money(gross)}. `
            + (surplus > 0 ? `Surplus after the construction lender: ${money(surplus)}. ` : `Did not cover the construction loan. `)
            + `${s.cash < 0 ? "Cash still negative." : "Cash back to positive."}`,
        });
        s.insolventMs = s.cash < 0 ? 6 : 0;
      } else {
        s.gameOver = {
          cause: "Insolvency: creditors seized all assets and debts remain. Game over.",
        };
        s.news.unshift({ q: s.month, kind: "warn", text: "Game over: creditors seized all assets." });
      }
      } // cash still negative after the last draw
    }
  } else {
    s.insolventMs = 0;
  }
}

/** Liquidity, not solvency: twice a year, cash and line too thin to sign the leases waiting on empty floors. */
export function liquidityNotice(s: GameState, parcels: ParcelTable): void {
  // Liquidity, not solvency: cash positive but too thin to sign the leases
  // waiting on empty floors — the trap that kills unlevered buy-and-hold.
  if (s.cash >= 0 && !s.gameOver) {
    const liquid = s.cash + locAvailable(s, parcels);
    let emptySf = 0;
    for (const h of Object.values(s.holdings)) {
      if (s.developments[h.bbl]) continue;
      const rec = resolveRec(parcels, s, h.bbl);
      if (!rec || rec.class === "land") continue;
      emptySf += vacantSf(rec, h);
    }
    if (emptySf > 8000 && liquid < Math.max(400_000, emptySf * 0.35) && s.month % 6 === 0) {
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${(emptySf / 1000).toFixed(0)}k sf vacant vs ${liquid >= 1e6 ? `${money(liquid)}` : `$${(liquid / 1000).toFixed(0)}k`} of cash and line. TI and commissions are due at signing.`,
      });
    }
  }
}

/**
 * EACH MONTH STEP THAT HAS A RUST PORT, NAMED (RUST_PORT_PLAN.md phase 3). In
 * the game the hook is off and the step runs as written. test/rs-shadow.mjs
 * turns it on to run every such step in Rust too, on the state the step
 * really meets in the month, and to say at which step the two first differ.
 * The name is the step's in engine-rs (month/mod.rs).
 */
export const monthStepHook: { on: null | ((name: string, s: GameState, run: () => unknown, args?: () => unknown) => unknown) } = { on: null };
/** `args`: what a step is handed besides the state (a deed, its month's income), asked for only while the hook is on. */
function viaRs<T>(name: string, s: GameState, run: () => T, args?: () => unknown): T {
  // THE STREET'S VIEWS LIVE FOR ONE STEP (TS_RETIRE_PLAN.md, 2026-12-17), as engine-rs scopes them (DeskViews, made
  // per step): a view built by an earlier step of the month and reused by a later one read the half-finished month's
  // street, so the same state gave two answers (seed 12007 m72 annualAppraisals: a renewal's odds 0.7467 against a
  // fresh read's 0.7487).
  // The firms' location context likewise (tenantMarket.ts locCtx; seed 22 m156, a renewal's odds).
  forgetStreetViews(s);
  forgetLocCtx(s);
  return monthStepHook.on ? (monthStepHook.on(name, s, run, args) as T) : run();
}

/**
 * THE PLAYER'S DEEDS, ONE MONTH: each building's income, its loans (tickLoan), the books, the lease-up reserve, a
 * partner's share, the quarter's report on the asset, and the month's cash into the account. One step of the month
 * (RUST_PORT_PLAN.md: every block of tickMonthSteps a named step).
 */
export function holdingsMonth(s: GameState, parcels: ParcelTable): void {
  // holdings: collect NOI, run the debt stack, finish renovations
  let monthCF = 0;
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    if (h.renovatingUntilM !== undefined && s.month >= h.renovatingUntilM) finishRenovation(s, h, rec);
    // Deed NOI — building roll OR the absolutely-net ground coupon. holdingNOIYr
    // is correctly zero on a leased fee (opex sits with the lessee); cash still
    // arrives as ground rent and every CF / DSCR figure has to see it.
    const noiQ = ownedMonthlyNoi(s, parcels, h);
    // The covenant's trailing twelve months (Holding.noi12): this month's NOI
    // goes on before the loan is tested, so a quarter-end test reads the
    // quarter that just closed.
    (h.noi12 ??= []).push(Math.round(noiQ));
    if (h.noi12.length > COVENANT_TRAIL_M) h.noi12.shift();
    // `swept.principal` is the part of debtCash that was a cash-sweep
    // prepayment: the same dollars leave the deed (cf below is unchanged, so a
    // JV split and a vehicle's settlement move exactly what they did), but
    // they are principal repaid, not debt service (types.ts logPrincipal).
    const swept = { principal: 0 };
    const debtCash = tickLoan(s, parcels, rec, h, noiQ, swept); // may refi, sweep, or force a sale
    logBooks(s, "noi", noiQ, h.bbl);
    // The income statement's revenue line, off the same operating statement
    // the quarterly report below reads (a leased fee's revenue is its coupon).
    stampPnlDeed(s, h, noiQ, h.groundLeased ? null : (operatingStatement(rec, s.econ, h, s.month).egi ?? 0));
    logBooks(s, "debtSvc", debtCash - swept.principal, h.bbl);
    logPrincipal(s, -swept.principal, h.bbl);
    if (!s.holdings[h.bbl]) continue; // forced sale removed it
    let cf = noiQ - debtCash;
    h.cfHistory.push(Math.round(cf));
    if (h.cfHistory.length > 40) h.cfHistory.shift();
    // A NEW BUILDING THAT CANNOT CARRY ITS LOAN DRAWS ITS LEASE-UP RESERVE
    // (Loan.leaseUpRoom) — the deficit line a construction budget finances,
    // advanced by the lender rather than paid from the firm's account. The
    // reserve closes once the last shell floor is let and the building covers
    // its debt: what was never drawn is never borrowed.
    if (h.loan?.leaseUpRoom) {
      if (cf < 0) cf += drawLeaseUpReserve(s, h, -cf, false);
      else if (!h.shellSf) {
        const left = h.loan.leaseUpRoom;
        delete h.loan.leaseUpRoom;
        s.news.unshift({
          q: s.month, kind: "info",
          text: `Lease-up reserve closed · ${rec.address}: leased and covering debt service. ${money(left)} undrawn.`,
        });
      }
    }
    // Vehicle deeds keep their cash in the vehicle — promote needs a
    // counterparty, and GP liquidity is not LP capital. The two `logBooks`
    // lines above already settled this month's NOI into `fund.cash` and the
    // debt service out of it (see settleVehicleDeedFlow in types.ts), so the
    // net arrives in the operating account here only to be matched by what
    // they moved. A month whose debt service outruns the NOI is the vehicle's
    // to fund — its cash, then a capital call — never silently the sponsor's.
    monthCF += splitMonthCf(s, h, cf);   // a JV partner takes (or funds) its share

    // THE QUARTERLY REPORT ON ONE ASSET. See Holding.hist — the three lines an
    // owner watches, stamped at the same moment the month's NOI is booked so
    // the history and the cheque can never disagree. Rent is the in-place
    // average over LET space, not over the building, because a half-empty
    // tower at $40 is a $40 building with a leasing problem, not a $20 one.
    // Ground-leased fees stamp the coupon (no roll of yours) so the chart does
    // not read as a permanently empty building.
    if (s.month % 3 === 0 && (rec.bldgArea > 0 || h.groundLeased)) {
      const occNow = h.groundLeased ? 1 : physicalOcc(rec, h);
      const os = h.groundLeased ? null : operatingStatement(rec, s.econ, h, s.month);
      const letSf = occNow * rec.bldgArea;
      // Contract rent on LET space — include free-rent concessions. Dividing
      // only collecting base rent by physical occupancy made a newly signed
      // abated lease look like the building had let at $0/sf.
      const rentPsf = h.groundLeased
        ? 0
        : (letSf > 0 && os ? (os.baseRent + os.freeRent) / letSf : 0);
      (h.hist ??= []).push([
        s.month,
        Math.round(occNow * 1000),
        Math.round(rentPsf * 100),
        Math.round(noiQ * 12),
      ]);
      // 100 years of quarters. Past that the early rows go, which is the right
      // end to lose: nobody underwrites off the first decade of a century-old
      // hold, and the alternative is a save that grows without limit.
      if (h.hist.length > 400) h.hist.shift();
    }
  }
  s.cash += monthCF;

}

/**
 * AFTER THE DEEDS: the facility's month, the line covering a negative account, and the one notice that the line is
 * paying the notes. `drawnAtOpen` is what the line had drawn as the month opened.
 */
export function debtClaims(s: GameState, parcels: ParcelTable, drawnAtOpen: number): void {
  // THE FACILITY, AFTER THE BUILDINGS AND BEFORE THE OVERHEAD.
  //
  // It runs here rather than inside the loop above because it is not a fact
  // about any one building: one payment, one covenant test struck on the whole
  // pool, one cure. It takes its own cash — the same way `tickLoan` does — and
  // reports what it took as debt service (the scheduled payment and renewal
  // fees) so the ledger carries it on the same line as every other loan's.
  // Its principal beyond the schedule — a cure, the sweep, a payoff — it books
  // itself as principal repaid (logPrincipal).
  {
    const facCash = viaRs("tickFacility", s, () => tickFacility(s, parcels));
    if (facCash !== 0) logBooks(s, "debtSvc", facCash);
  }

  // DEBT HAS FIRST CLAIM ON LIQUIDITY. Cover a negative balance from the line
  // before the workout desk looks at anybody, then let that desk auto-cure any
  // file the firm can fund. Order matters: NOI → debt → line → workouts.
  coverCashShortfall(s, parcels);
  // ONE NOTICE, NOT A MONTHLY ALARM. A firm that runs its operating account dry
  // and lets the revolver carry the notes is not missing payments, and should
  // not be told it is — but it should be told once that it is now borrowing at
  // index+400 to make them. Any draw this month counts: once the account is
  // overdrawn the first cheque of the month draws for the whole hole, so by
  // the time the notes fall due the line has usually already been used.
  if (s.loc) {
    const lineDrew = (s.loc.drawnTotal ?? 0) - drawnAtOpen;
    if (lineDrew > 0 && monthlyDebtService(s) > 0) {
      if (!s.loc.payingNotes) {
        s.loc.payingNotes = true;
        s.news.unshift({
          q: s.month, kind: "info",
          text: `Operating cash exhausted. Your line of credit drew $${Math.round(lineDrew / 1000).toLocaleString()}K `
            + `to keep notes current; it will keep paying while it has room, at ${locRate(s).toFixed(2)}%.`,
        });
      }
    } else if (s.loc.payingNotes && s.cash > 0) {
      delete s.loc.payingNotes;
    }
  }
}
/**
 * WHERE THE MONTH IS STILL TYPESCRIPT (RUST_PORT_PLAN.md phase 2: the state lives in Rust between ported steps).
 * A month driven by Rust keeps the state in Rust across consecutive viaRs steps and hands it back only where
 * TypeScript runs: inside viaTs, and between monthMark(s, "ts") and monthMark(s, "rs"). So every line of the
 * month that reads or writes the state outside a viaRs step must sit in one of those, or it reads a stale
 * state (test/rs-gaps.mjs fails on a change between two steps that no mark covers). When a stretch is ported,
 * its viaTs becomes a viaRs and its marks go.
 */
export const monthMarkHook: {
  ts: null | ((name: string, s: GameState, run: () => unknown) => unknown);
  mark: null | ((s: GameState, at: "rs" | "ts") => void);
} = { ts: null, mark: null };
export function viaTs<T>(name: string, s: GameState, run: () => T): T {
  return monthMarkHook.ts ? (monthMarkHook.ts(name, s, run) as T) : run();
}
function monthMark(s: GameState, at: "rs" | "ts"): void { monthMarkHook.mark?.(s, at); }

/** One month on `s` in place, pausing where helpers can take work: once, as the firms' turn opens. */
function* tickMonthSteps(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null,
): Generator<"firms", void, void> {
  if (s.gameOver) return;
  // what the line had drawn as the month opened (read before the set-up, which does not touch the line)
  const drawnAtOpen = s.loc?.drawnTotal ?? 0;
  // ...and the month this is, as the month's own conditions read it (the quarter, the year's end): the turn below is
  // `s.month++`, so this is `s.month` from there on. A local, because a month held in Rust (rsDrive) turns in Rust
  // and keeps the state there for the rest of the month (no TypeScript stretch at the firms' turn): TypeScript's copy
  // would still read the month before, and run the quarter's steps a month late.
  const month = s.month + 1;
  // THE MONTH'S SET-UP IS THE MONTH'S (the Rust runner's, month/runner.rs): from here the state can stay in Rust.
  // freshMonthViews and setRivalAdjacency are TypeScript's module memory (Rust keeps no view across months and
  // holds its own adjacency); a driver that runs them in Rust runs their TypeScript side too (rsDrive.ts sideOf).
  monthMark(s, "rs");
  viaRs("freshMonthViews", s, () => freshMonthViews(s));
  // a save's recorded splits are lots before anything reads the table (lotsplit.ts)
  viaRs("restoreCuts", s, () => { restoreCuts(s, parcels, bbls); });
  viaRs("setRivalAdjacency", s, () => setRivalAdjacency(adjacency));
  // a save from before the 68 industries reopens its books on them (economy.ts)
  viaRs("migrateEconomy", s, () => migrateEconomy(s));
  // the month turns (the Rust month's first line; the save fix-ups above change nothing in a game that is current)
  viaRs("monthOpens", s, () => { s.month++; });

  // ONE SETTLEMENT MOMENT. Physical funding can slip or orphan a job this
  // month; those mutations used to land AFTER settleSupplyDeliveries inside
  // tickEcon, so stock could gain square feet the map never opened.
  //
  // fundJobs draws no rng — only cash and schedule — so moving it ahead of
  // tickEcon does not re-roll the century. Reconcile after it so stalled /
  // slipped dates are what the economy settles.
  viaRs("reconcileSupplyQueue", s, () => reconcileSupplyQueue(s, parcels));
  viaRs("fundJobs", s, () => fundJobs(s, parcels));
  viaRs("reconcileSupplyQueue", s, () => reconcileSupplyQueue(s, parcels));
  viaRs("refreshDevelopmentFeasibility", s, () => refreshDevelopmentFeasibility(s, parcels, bbls));
  viaRs("refreshLandQueue", s, () => refreshLandQueue(s, parcels, bbls));
  viaRs("playerSpace", s, () => { s.econ.playerNow = playerSpace(s, parcels); });
  // The street's tenants: who is where, and who failed (streetRolls.ts).
  viaRs("syncStreetRolls", s, () => syncStreetRolls(s, parcels, bbls));
  viaRs("tickStreetRolls", s, () => tickStreetRolls(s, parcels));
  // ...and each new lease is evidence on its building's own rent (subjectRent.ts):
  // read against the market the letting read for it (streetRolls.ts bld).
  viaRs("noteStreetSubjectRents", s, () => {
    const owned = new Set<string>();
    for (const r of s.rivals ?? []) for (const b of r.bbls) owned.add(b);
    noteStreetSubjectRents(s, (b) => resolveRec(parcels, s, b), (rec, b, k) => {
      const cond = gradeOf(s, rec);
      const ci = owned.has(b) ? initialCondIdxV(rec, s.month, cond) : condIdxForGradeV({ month: s.month, deedCond: s.deedCond }, rec, cond);
      return useRentPsfYrV(rec, s.econ, cond, k, ci);
    });
  });
  viaRs("tickEcon", s, () => tickEcon(s));
  // The plans on file, as this month's public record shows them (step 7 PR 7.06).
  viaRs("syncFiledPlans", s, () => syncFiledPlans(s));
  // The nation's oil, priced for everything live that reads it (inputs.ts).
  viaRs("tickOilPrice", s, () => tickOilPrice(s));
  // ...and what a building costs to run: labour, energy, insurance (inputs.ts).
  viaRs("tickOpexInputs", s, () => tickOpexInputs(s));
  // ...and the town's renters move, to the households the city houses.
  viaRs("tickStreetFlats", s, () => tickStreetFlats(s, parcels));
  // ...the city's firms set their heads (economy.ts, the labour demand), the
  // household register follows the flats and fills those jobs (households.ts),
  // and the firms' books are kept (economy.ts), each on its own stream. The
  // engine reads them next month: the town's jobs, people and the demand for
  // space are theirs (ONE_ECONOMY_PLAN.md step 2).
  viaRs("tickEconFirms", s, () => tickFirms(s));
  viaRs("tickHouseholdRegister", s, () => tickHouseholdRegister(s, parcels));
  viaRs("tickEconomy", s, () => tickEconomy(s));
  // ...and what the engine reads of them next month (ONE_ECONOMY_PLAN.md step 2).
  viaRs("economyToEngine", s, () => economyToEngine(s));
  // The neighbourhood settles before anyone acts on it: last month's
  // deliveries and lettings are now standing, so the city, the tenants and
  // the appraisers all read the same block this month.
  viaRs("tickDemand", s, () => tickDemand(s, parcels));
  // ...and the appraisers carry their opinions forward by what the year's sales say (value.ts tickApprLag).
  viaRs("tickApprLag", s, () => tickApprLag(s));
  // ...and every firm revises what it believes from what it has seen this quarter (beliefs.ts).
  viaRs("tickBeliefs", s, () => tickBeliefs(s, parcels));
  // ...and scores the growth it forecast a year ago, its own against the street's (forecastRecord.ts; read only).
  viaRs("tickForecasts", s, () => tickForecasts(s, parcels));
  // ...and its leasing edge from its own lettings against everyone's (letRecord.ts, step 9.07).
  viaRs("tickLetEdges", s, () => tickLetEdges(s));
  viaRs("tickFund", s, () => tickFund(s));
  viaRs("windDownFund", s, () => windDownFund(s, parcels));
  // A raise on the road closes once its time is up and the last vehicle is wound up (fund.ts).
  viaRs("tickFundRaise", s, () => tickFundRaise(s));
  viaRs("tickTrustNote", s, () => tickTrustNote(s));
  // The private owners pay their mortgages, or do not, before the desks
  // close the month's books (streetLoans.ts).
  viaRs("tickStreetLoans", s, () => tickStreetLoans(s, parcels));
  viaRs("tickLenders", s, () => tickLenders(s));
  // Workouts run AFTER the holdings debt pass below: equity cures and this
  // month's NOI have to land before the desk decides whether to file. Running
  // them first was how a funded firm watched a foreclosure notice print in the
  // same month the cure cheque would have cleared.
  viaRs("tickPortfolio", s, () => tickPortfolio(s, parcels));
  viaRs("tickFirm", s, () => tickFirm(s, parcels));
  // the firms' turn opens: helpers, if any, price the town's lots on this market (they seed TypeScript's land memo
  // and write nothing to the state)
  // (it reads nothing of the state and writes none of it: a caller with helpers reads the state for them in
  // viaTs, tickMonthWith; a month held in Rust has no TypeScript stretch here)
  yield "firms";
  // the firms' window: their marks remembered while they work (rivals.ts withFirmWindow, leasing.ts
  // withConveyedMemo). Both are caches checked against a fresh read (types.ts memoCheck), so a step run in Rust,
  // which reads fresh, gives the same numbers: the window is TypeScript's speed, not a stretch of the month.
  withFirmWindow(s, () => withConveyedMemo(s, () => {
    viaRs("tickRivals", s, () => tickRivals(s, parcels));
    viaRs("tickRivalAssembly", s, () => tickRivalAssembly(s, parcels, adjacency));
    viaRs("tickRivalTakeovers", s, () => tickRivalTakeovers(s, parcels));
    viaRs("tickCorporate", s, () => tickCorporate(s, parcels));
    viaRs("tickOffTape", s, () => tickOffTape(s, parcels, adjacency ?? {})); // and their desks ring the owners who have not listed (firmDeals.ts)
  }));
  // The mortgage record reconciles against the street the moment the street
  // has finished moving, so the statement the note desk sells out of below is
  // never a month stale.
  viaRs("tickLedger", s, () => tickLedger(s, parcels));
  // The county's calendar: notices of sale on the street, the July docket,
  // and the August hammer. It reads the street the banks have just had, and
  // it must settle BEFORE the note desk services anything it just resolved.
  viaRs("tickAuction", s, () => tickAuction(s, parcels));
  // Private credit asks spawn from the same stress the banks just revealed;
  // funding writes Notes that tickNotes will service. Phase B borrow quotes
  // read the same month — banks that just refused a takeout.
  viaRs("tickPrivateCredit", s, () => tickPrivateCredit(s, parcels));
  viaRs("tickPrivateBorrow", s, () => tickPrivateBorrow(s, parcels));
  // The paper desk reads the month the banks and the street have just had:
  // whose capital ratio broke, who stopped leasing, whose building sold out
  // from under whose mortgage. It cannot run before either of them.
  viaRs("tickNotes", s, () => tickNotes(s, parcels));
  viaRs("maybeSellYourLoan", s, () => maybeSellYourLoan(s, parcels));
  viaRs("tickFirmHeldLoans", s, () => tickFirmHeldLoans(s));
  viaRs("tickPlanning", s, () => tickPlanning(s, parcels, bbls));
  // lot splits already filed in an older save finish here (lotsplit.ts); new ones are no longer filed
  // (a split writes the parcel table, which is outside the state: test/rs-drive.mjs carries Rust's splits into it)
  viaRs("tickSplits", s, () => tickSplits(s, parcels, bbls));
  // The rare thing that dates a city (blackswans.ts) — before the builders
  // look, so a district that burned this month is dirt they can see.
  viaRs("tickBlackSwans", s, () => tickBlackSwans(s, parcels, bbls, adjacency));
  // City Hall: the budget, the bonds, the mayor — after the swans have reset
  // the month's job and migration pulls it adds to (citygov.ts).
  viaRs("tickCityGov", s, () => tickCityGov(s));
  viaRs("tickCityGrowth", s, () => tickCityGrowth(s, parcels, bbls, adjacency));
  viaRs("tickDevelopments", s, () => tickDevelopments(s, parcels));
  // Player site-risk can slip a job after econ settled it. Put the SF back
  // into the queue and out of stock — same identity as city funding slips.
  viaRs("clawbackSlippedDeliveries", s, () => clawbackSlippedDeliveries(s));
  viaRs("tickConstructionLeasing", s, () => tickConstructionLeasing(s, parcels));
  if (!s.stockVintage || month % 12 === 0) viaRs("stampStockVintage", s, () => stampStockVintage(s, parcels));
  // January (and the first month played): the year's appraisals and the assessment roll
  if (!s.econ.assessRoll || month % 12 === 0) viaRs("annualAppraisals", s, () => annualAppraisals(s, parcels));
  if (!s.econ.bandStamp || month % 12 === 0) viaRs("stampBands", s, () => stampBands(s, parcels));
  // A FORECLOSURE WAVE IS NEWS (2026-10-15). One handback is a line on the
  // tape; a quarter in which the desks take back a run of buildings is the
  // story of the year, and it was arriving as the same one-line items.
  viaRs("distressWaveNews", s, () => distressWaveNews(s));
  viaRs("tickPrograms", s, () => tickPrograms(s, parcels));
  viaRs("tickAutoReplace", s, () => tickAutoReplace(s, parcels));
  viaRs("tickLeasing", s, () => tickLeasing(s, parcels));
  viaRs("tickGroundLeases", s, () => tickGroundLeases(s, parcels));
  viaRs("tickLeaseholds", s, () => tickLeaseholds(s, parcels));
  viaRs("tickBuildToSuit", s, () => tickBuildToSuit(s, parcels));
  viaRs("tickSales", s, () => tickSales(s, parcels, adjacency));
  // The dirt reprices off what the dirt has been fetching — after the month's
  // trades have printed, so a quarter's marks read that quarter's sales.
  viaRs("tickLandComps", s, () => tickLandComps(s, parcels));
  viaRs("tickBrokerCalls", s, () => tickBrokerCalls(s, parcels, bbls));
  // other buyers work the tape too (actions.ts tickListingAbsorption, its two steps)
  viaRs("tickEarlyLooks", s, () => tickEarlyLooks(s));
  viaRs("reviewTape", s, () => reviewTape(s, parcels));
  viaRs("tickBrokerSurvey", s, () => tickBrokerSurvey(s, parcels));     // every class, each quarter: the brokers' indications
  viaRs("tickLandSurvey", s, () => tickLandSurvey(s, parcels));       // ...and so does dirt
  viaRs("tickPortfolios", s, () => tickPortfolios(s, parcels));        // and the package market, where books trade whole
  viaRs("tickTakePrivateApproach", s, () => tickTakePrivateApproach(s, parcels)); // and a board that wants out rings the buyers who could close
  viaRs("tickTalks", s, () => tickTalks(s, parcels)); // a negotiation left open goes stale

  viaRs("closeExchanges", s, () => closeExchanges(s));

  // holdings: collect NOI, run the debt stack, finish renovations (holdingsMonth)
  // (In Rust each of these two is handed the line's memo, credit.ts locMemoOf, and hands back the one it leaves.)
  viaRs("holdingsMonth", s, () => { holdingsMonth(s, parcels); return locMemoOf(s); }, () => ({ locMemo: locMemoOf(s) }));

  // the facility, the line covering the account, and the line's one notice (debtClaims)
  viaRs("debtClaims", s, () => { debtClaims(s, parcels, drawnAtOpen); return locMemoOf(s); }, () => ({ drawnAtOpen, locMemo: locMemoOf(s) }));
  viaRs("tickWorkouts", s, () => tickWorkouts(s, parcels));

  viaRs("chargeFirmMonth", s, () => chargeFirmMonth(s, parcels));

  viaRs("expireApproaches", s, () => expireApproaches(s, parcels));

  // January: the assessor and the taxman make their rounds
  if (month % 12 === 0 && month > 0) viaRs("yearEndTax", s, () => yearEndTax(s, parcels));
  // Appeal decisions follow the annual roll so a successful challenge is not
  // immediately partly undone by the same January reassessment.
  viaRs("tickTaxAppeals", s, () => tickTaxAppeals(s, parcels));

  // THE LINE BEFORE THE BAILIFF.
  //
  // G&A and January tax can leave cash briefly negative with undrawn revolver
  // capacity still on the desk. This used to run the insolvency clock first and
  // only then call tickLoc — so a firm that covered every month-end from the
  // line still racked up twelve "insolvent" months, lost buildings to seizure,
  // and could end the run while credit remained. Real sponsors draw the
  // revolver before they are insolvent; the month has to do the same.
  viaRs("tickLoc", s, () => tickLoc(s, parcels));   // interest, sweeps, over-advance call, and the safety draw
  // Brokers owed a commission from a lease signed short are paid the first
  // month the account or the line can cover it.
  viaRs("settleLeasingPayables", s, () => settleLeasingPayables(s, parcels));

  viaRs("insolvencyMonth", s, () => insolvencyMonth(s, parcels));
  viaRs("liquidityNotice", s, () => liquidityNotice(s, parcels));

  // The month's settlement with every syndicate's investors (syndicate.ts):
  // after every flow the month booked to their deeds, before it is marked.
  // Deal-by-deal raises circle, close or fail (raise.ts) — before the month
  // settles, so a raise that closed today settles with everything else.
  viaRs("tickRaises", s, () => tickRaises(s, parcels));
  viaRs("settleSyndications", s, () => settleSyndications(s, parcels));
  // The quarterly investor read (reputation.ts): the record, the street's
  // ranking, and the band the next raise is priced in.
  if (month % 3 === 0) {
    viaRs("reviewSyndications", s, () => reviewSyndications(s, parcels));
    viaRs("updateReputation", s, () => updateReputation(s, recordMarks(s, parcels)));
  }
  // the record book — one appraisal for NW history, milestones, and next month's overhead base
  const nw = viaRs("markMonth", s, () => markMonth(s, parcels));
  // DECEMBER CLOSE. The live sheet is always "today"; this freezes the same
  // marks at year-end so Books can reopen last December without a second model.
  viaRs("maybeStampYearEndBalance", s, () => maybeStampYearEndBalance(s, parcels));
  viaRs("stampPnlMonth", s, () => stampPnlMonth(s));
  viaRs("checkMilestones", s, () => checkMilestones(s, nw));
  // ...and where that left you on the street, kept for the year's review.
  viaRs("stampYearMark", s, () => stampYearMark(s, parcels, nw));

  viaRs("quietDeskAndCentury", s, () => quietDeskAndCentury(s));

  viaRs("refreshListings", s, () => withConveyedMemo(s, () => refreshListings(s, parcels, bbls)));
  // Any route that took a listing out from under a live contract this month
  // voids it and returns the earnest money (acquire.ts reconcileContracts).
  viaRs("reconcileContracts", s, () => reconcileContracts(s, parcels));
  viaRs("closeDeedsMonth", s, () => closeDeedsMonth(s));

  // PHYSICAL AND ECONOMIC AGREE AT THE MONTH BOUNDARY.
  //
  // Reconcile already runs at the top of the tick so deliveries do not land
  // from ghost jobs. Paths mid-month can still drop a cityJob (or take over a
  // frame into developments) without cancelling the matching deliveryQueue
  // row; invariants checked at month-end then see an orphan that the next
  // month's opening reconcile would have cleared. Mid-month rival exits made
  // that race load-bearing. Close it here so the month that ends is the
  // month the gate reads.
  viaRs("reconcileSupplyQueue", s, () => reconcileSupplyQueue(s, parcels));
  // a lot folded into a site after the loan desks' tick: its owner's note was paid at that sale
  viaRs("retireFoldedLoans", s, () => retireFoldedLoans(s, parcels));
  // the tender a typical builder expects by the job's size, on the books as the month closes (the land residual's hard cost)
  viaRs("strikeExpectedTenders", s, () => strikeExpectedTenders(s));
  // THE MONTH CLOSES THE SAME WAY HOWEVER MANY MONTHS ARE RUN. Both used to
  // sit in advanceMonth only, so a Year or Skip click (advanceUntilAttention,
  // which ticks one copy in place month after month) closed its months
  // without them and played a different month than twelve Month clicks.
  forgetMonthViews(s);
  // The street's dry powder as the month closed (marketAppetite reads it all next month).
  viaRs("recordDryPowder", s, () => recordDryPowder(s, parcels));
  monthMark(s, "ts");
}

export function advanceMonth(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null = null,
): GameState {
  if (prev.gameOver) return prev;
  const s: GameState = cloneState(prev);
  if (moneyProbe.on) moneyProbe.onMonth?.(s);   // test/money-audit.mjs only
  // THE PROLOGUE IS THE MONTH'S (the Rust runner's first entries, month/runner.rs, When::Prologue): from here the
  // state can stay in Rust to the month's end
  monthMark(s, "rs");
  // an older save's register ids, split by tier once (holderIds.ts)
  viaRs("migrateHolderIds", s, () => migrateHolderIds(s, parcels));
  // an older save's register mix, frozen at the economy it was loaded at (8.23)
  viaRs("registerMix", s, () => { s.registerMix ??= registerMix(s, parcels); });
  tickMonth(s, parcels, bbls, adjacency);
  return s;
}

/** One month as `tickMonth`, with helpers: the same state, byte for byte (test/helpers-determinism.mjs). */
async function tickMonthWith(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, h: MonthHelpers | null,
): Promise<void> {
  const steps = tickMonthSteps(s, parcels, bbls, adjacency);
  for (let r = steps.next(); !r.done; r = steps.next()) {
    if (r.value !== "firms") continue;
    // THE HELPERS WARM TYPESCRIPT'S LAND MEMO, AND CHANGE NO NUMBER (test/helpers-determinism.mjs). A month held in
    // Rust (rsDrive's mark hook) prices in Rust, which never reads that memo: it skips them, and the state stays held.
    // Otherwise they read the state as the firms' turn opens (resolveRec and the market, synchronously, before the
    // first await), inside viaTs, the stretch where TypeScript holds it.
    if (h && h.n > 0 && !monthMarkHook.mark) await viaTs("firmsYield", s, () => priceTownOnHelpers(s, parcels, bbls, h));
  }
}

/**
 * THE MONTH IN THE NATIVE ENGINE (RUST_PORT_PLAN.md phase 6; engine/nativeMonth.ts): the page's part of a month the
 * desktop app's native engine runs. The whole month is Rust now (runner.rs MONTH: the prologue, the set-up, every
 * step), so the page keeps only its own module memory: `openMonthNative` points the firms' views at the town's
 * adjacency (setRivalAdjacency, as the month's set-up does in TypeScript), and `closeMonthNative` drops the month's
 * views on the state that comes back. Null: the game is over and the month does not run.
 */
export function openMonthNative(prev: GameState, adjacency: Record<string, string[]> | null): GameState | null {
  if (prev.gameOver) return null;
  setRivalAdjacency(adjacency);
  return prev;
}
export function closeMonthNative(s: GameState): void { forgetMonthViews(s); }

/**
 * `advanceMonth` with helpers (MonthHelpers): the same month. `owned`: the
 * caller hands the state over and never reads it again (the sim worker's copy,
 * fresh off postMessage), so the month runs on it in place instead of on a
 * copy of it — the copy is ~3.5% of a late giant month and changes no number,
 * as a run of months on one copy (advanceUntilAttention) shows.
 */
export async function advanceMonthWith(
  prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, h: MonthHelpers | null,
  owned = false,
): Promise<GameState> {
  if (prev.gameOver) return prev;
  const s: GameState = owned ? prev : cloneState(prev);
  migrateHolderIds(s, parcels);
  if (moneyProbe.on) moneyProbe.onMonth?.(s);
  s.registerMix ??= registerMix(s, parcels);
  await tickMonthWith(s, parcels, bbls, adjacency, h);
  return s;
}

/**
 * A READ AFTER THE MONTH SEES THE MONTH AS IT ENDED (2026-11-28). The street,
 * location, pursuit and firm-book views (and, since step 6.01 of the
 * competitor rebuild, the firms' line room and the plan library's conversion
 * schemes) are memos keyed on the state object, and the tick (like the
 * opening) mutates that one object in place, so a view
 * first built partway through is a view of the half-finished month. Left on
 * the returned state, it answered every later read in the instance that ran
 * the month and in no other: a fresh instance (the page's thread, a reloaded
 * save) built it from the finished state, and the two marked the same deed
 * differently (seed 12007: after the parcel table was threaded, 32 of 196
 * reads still differed after a tick; test/memo-purity.mjs). Dropped as the
 * month closes (tickMonth's last line), the next read rebuilds them from the
 * finished state. Within the month nothing changes, and the next tick starts
 * on a clone (advanceMonth), a new key with no entries, or, in a run of
 * months on one copy (advanceUntilAttention), on a month the views are
 * already keyed against.
 */
function forgetMonthViews(s: GameState): void {
  forgetStreetViews(s);
  forgetLocCtx(s);
  forgetRivalViews(s);
}

/**
 * A MONTH STARTS WITH NO VIEWS (competitor rebuild step 6.01). A Month click
 * ticks a fresh copy of the state, so nothing kept on the last copy reaches
 * the new month; a Year or Skip click (advanceUntilAttention) ticks one copy
 * in place, where a view built after the last month closed (the stop rule
 * reads the town) or kept on the copy for longer than its month would. Two
 * were: the names firms in town go by (leasing.ts namesInUse, kept on the
 * economy and only ever added to, so a span still counted the names of firms
 * that had left: seed 12007, month 10, a new firm took another name than
 * ten Month clicks gave it) and the blocks' skyline (value.ts corniceDatum,
 * the first month's for the whole span). On a fresh copy each drop finds
 * nothing, so a Month click is unchanged (test/span-months.mjs).
 */
export function freshMonthViews(s: GameState): void {
  forgetMonthMemory(s);
  // ...and last month's noted reserves (GameState.monthReserve), which a copy never carries (types.ts cloneStateRaw).
  // They are read only in their own month (rivals.ts reserveOf), so no number moves; but a month run in place (the
  // sim worker's `owned` copy, a span) kept the key where the last month wrote it, and a copy writes it anew at the
  // end, so the two states differed in key order, which a save and the determinism hash both see
  // (test/helpers-determinism.mjs, "in place", from month 2).
  delete s.monthReserve;
}
/** freshMonthViews' module memory alone (no value of the state): what a driver that runs the step in Rust still drops here (rsDrive.ts). */
export function forgetMonthMemory(s: GameState): void {
  forgetMonthViews(s);
  forgetNamesInUse(s);
  forgetSkyline(s);
}

// ---- milestones: the century needs chapter markers -------------------------
export const MILESTONES: { id: string; label: string; test: (s: GameState, nw: number) => boolean }[] = [
  { id: "deed1", label: "First deed recorded", test: (s) => Object.keys(s.holdings).length + s.exits.length >= 1 },
  { id: "lease1", label: "First lease signed", test: (s) => Object.values(s.holdings).some((h) => h.tenants.some((t) => t.startM > h.boughtM)) },
  // YOUR delivery, counted where deliver() counts it. `built` also records
  // every demolition in town (a lot set back to land), the city's and the
  // rivals' included, so "anything in built the city did not build" fired on
  // somebody else's wrecking ball — measured on two first years in eight.
  { id: "tower1", label: "First development delivered", test: (s) => (s.delivered ?? 0) >= 1 },
  { id: "exit1", label: "First profitable exit", test: (s) => s.exits.some((e) => !e.forced && e.gain > 0) },
  // An exit whose own equity ledger (s.deedCf, closed into the Exit) earned a
  // fifth a year — the sponsor's number, levered and before tax.
  { id: "irr20", label: "An exit at a 20% IRR", test: (s) => s.exits.some((e) => !e.forced && (e.irr ?? -1) >= 0.2) },
  { id: "nw25", label: "Net worth $25M", test: (_s, nw) => nw >= 25e6 },
  { id: "nw100", label: "Net worth $100M", test: (_s, nw) => nw >= 100e6 },
  { id: "fund1", label: "A fund raised and returned", test: (s) => !!(s.fund?.settled && !s.fund.failed && !s.fund.inKind) || (s.fundsRaised ?? 0) >= 2 },
  { id: "nw500", label: "Net worth $500M", test: (_s, nw) => nw >= 500e6 },
  { id: "street1", label: "Top of the league", test: (s) => (s.yearMarks ?? []).some((m) => m.y >= 0 && m.rank === 1) },
  { id: "nw1b", label: "The billion-dollar book", test: (_s, nw) => nw >= 1e9 },
  { id: "ten", label: "Ten buildings under management", test: (s) => Object.keys(s.holdings).length >= 10 },
  { id: "twentyfive", label: "A quarter-hundred holdings", test: (s) => Object.keys(s.holdings).length >= 25 },
  { id: "half", label: "Fifty years in town", test: (s) => s.month >= 600 },
  // PAST THE HALF CENTURY.
  //
  // The ladder used to stop here: eleven rungs, the last of them at month 600,
  // in a campaign that starts in January 2000 and has no end date. Everything
  // after year fifty was unmarked — which is a strange thing to do to the back
  // half of a hundred-year game and a stranger one when the game does not stop
  // at a hundred either.
  //
  // These are deliberately not all about the number at the bottom of the page.
  // A big book is one way to matter; owning a recognisable share of the city,
  // or having built a quarter-hundred of the buildings standing in it, is
  // another, and it is the one a hundred-year town would actually remember.
  { id: "nw5b", label: "Five billion under management", test: (_s, nw) => nw >= 5e9 },
  { id: "fifty", label: "Fifty buildings under management", test: (s) => Object.keys(s.holdings).length >= 50 },
  { id: "hundred", label: "A hundred deeds recorded", test: (s) => Object.keys(s.holdings).length + s.exits.length >= 100 },
  { id: "builder", label: "Twenty-five buildings of your own making", test: (s) => (s.delivered ?? 0) >= 25 },
  { id: "share", label: "A twentieth of the city's built stock", test: (s) =>
      Object.keys(s.holdings).length >= Math.max(12, 0.05 * (s.builtAtStart + Object.keys(s.built).length)) },
  { id: "diamond", label: "Seventy-five years in town", test: (s) => s.month >= 900 },
  { id: "sesqui", label: "A hundred and fifty years in town", test: (s) => s.month >= 1800 },
  { id: "bicent", label: "Two centuries in town", test: (s) => s.month >= 2400 },
];

export function checkMilestones(s: GameState, nw: number) {
  if (s.setup?.sandbox) return;   // a sandbox run scores nothing
  for (const m of MILESTONES) {
    if (s.milestones[m.id] === undefined && m.test(s, nw)) {
      s.milestones[m.id] = s.month;
      s.news.unshift({ q: s.month, kind: "event", text: `◆ Milestone: ${m.label}.` });
    }
  }
}

/**
 * YOUR BOOK, NOT THE CITY'S CYCLE.
 *
 * Market phase is a city fact. A firm can drown in an expansion — measured in
 * playthroughs as hundreds of months labelled boom while the LOC ate the
 * firm. The HUD must not rename the cycle; it must say the book is in trouble
 * next to it.
 */
export function firmBookStress(s: GameState): { label: string; bad: boolean; title: string } {
  const workouts = Object.keys(s.workouts ?? {}).length;
  if ((s.insolventMs ?? 0) > 0) {
    return {
      label: "insolvent",
      bad: true,
      title: `Insolvency month ${s.insolventMs} of 6 — the city cycle is still ${s.econ.phase}; your book is not.`,
    };
  }
  if (workouts > 0) {
    return {
      label: workouts === 1 ? "workout" : `${workouts} workouts`,
      bad: true,
      title: `${workouts} deed${workouts === 1 ? "" : "s"} in workout. City phase: ${s.econ.phase}.`,
    };
  }
  if ((s.locOverMs ?? 0) >= 3) {
    return {
      label: "over line",
      bad: true,
      title: `Credit line over-advanced ${s.locOverMs} months; default risk. City phase: ${s.econ.phase}.`,
    };
  }
  if ((s.locOverMs ?? 0) > 0) {
    return {
      label: "watch",
      bad: true,
      title: `Credit line over-advanced. Pay it down before it becomes a default. City phase: ${s.econ.phase}.`,
    };
  }
  if (s.cash < 0) {
    return {
      label: "short",
      bad: true,
      title: `Cash is negative — the insolvency clock starts if the line cannot cover it. City phase: ${s.econ.phase}.`,
    };
  }
  const monthlyDebt = Object.values(s.holdings).reduce(
    (a, h) => purseOf(s, h) === "fund" ? a : a + (h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0), 0,
  )
    + (s.facility?.monthlyPmt ?? 0)
    + ((s.loc?.balance ?? 0) * ((s.econ.indexRate ?? 0) + 4)) / 100 / 12;
  if (monthlyDebt > 0 && s.cash < monthlyDebt * 3) {
    return {
      label: "thin cash",
      bad: true,
      title: `Cash covers less than three months of debt service. City phase: ${s.econ.phase}.`,
    };
  }
  return {
    label: "steady",
    bad: false,
    title: `All loans current. City cycle: ${s.econ.phase} (market, not your firm).`,
  };
}

// ---- attention: what needs the player right now ----------------------------
// Auto-advance stops when a NEW item appears on this list.
/**
 * Address for a player-facing sentence. Inbox / Skip-stop copy used to print
 * the parcel id (`0000010001`) on bids, workouts, capital calls and lease
 * notices — a file number, not a building. Keys still carry the bbl; only the
 * label the principal reads goes through here. `parcels` is optional so a
 * harness that only cares about keys can keep calling with state alone.
 */
function parcelAddr(s: GameState, bbl: string, parcels?: ParcelTable | null): string {
  if (parcels) {
    const rec = resolveRec(parcels, s, bbl);
    if (rec?.address) return rec.address;
  }
  return bbl;
}

/**
 * Cash movement on the Advance toast. The printed grain is $0.01M; a $1k
 * cutoff still rounded to "−$0.00M" for any quiet month that moved $1k–$5k.
 */
export function monthCashBit(dCash: number): string {
  if (!Number.isFinite(dCash)) return "";
  const absM = Math.abs(dCash) / 1e6;
  if (absM < 0.01) return "";
  // Same grain as every other figure on screen: "$25K", not "$0.03M".
  const amt = absM < 1 ? `$${Math.round(Math.abs(dCash) / 1000)}K` : `$${absM.toFixed(2)}M`;
  return dCash > 0 ? ` · +${amt}` : ` · −${amt}`;
}

/**
 * An item the principal has to look at. `lastM`, when set, is the LAST MONTH
 * THE PLAYER CAN STILL ACT on it — a letter lapses the month its `expiresM`
 * arrives, an offer is good through its `expiresM`. Items with a deadline stop
 * Year / Skip in that month rather than the month they arrive; see
 * `shouldStopFor`.
 */
export type AttentionItem = {
  key: string; label: string; lastM?: number;
  /** Worth seeing on the docket, but not a decision: never stops the clock. */
  soft?: boolean;
  /**
   * SOMETHING YOU OWN IS BEING TAKEN. A lender has filed or wants a cure, a
   * payment is missed, a balloon is close with no takeout, the facility is
   * called, the account is under water. These stop the clock in every mode,
   * sort first, and get their own alarm in the UI — a foreclosure must never
   * read like a broker's call.
   */
  critical?: boolean;
};

export function attentionItems(s: GameState, parcels?: ParcelTable | null): AttentionItem[] {
  const out: AttentionItem[] = [];
  const addr = (bbl: string) => parcelAddr(s, bbl, parcels);
  // YOUR BANK FAILED WITH YOUR MONEY IN IT. The single largest one-day loss a
  // cash-rich firm can take arrived as a line of news; it stops the clock now,
  // once, keyed on the seizure, with what is frozen and what is expected back.
  for (const r of s.receivership ?? []) {
    if (r.seizedM === undefined || s.month - r.seizedM > 1) continue;
    const m = (v: number) => `$${(v / 1e6).toFixed(1)}M`;
    out.push({
      critical: true,
      key: `bank-seized:${r.from}:${r.seizedM}`,
      label: `${r.from} has failed: ${m(r.amount + (r.lost ?? 0))} over the insurance limit is frozen. `
        + `The receiver expects to return ${m(r.amount)} by ${monthLabel(r.payM)}; ${m(r.lost ?? 0)} is lost`,
    });
  }
  // Only letters the owner still answers — auto-lease works the rest of its
  // buildings' letters and refers only a major lease.
  for (const l of s.lois) {
    if (!loiNeedsPrincipal(s, l)) continue;
    // "Answer by" is the last month the letter is still on the desk: the
    // tick into expiresM drops it (leasing.ts), so expiresM itself is a month
    // too late — the docket said "by Feb" over a letter gone in February.
    const label = l.kind === "expansion"
      ? `${l.name} wants to expand — answer by ${monthLabel(l.expiresM - 1)}`
      : l.kind === "renewal"
        ? `Renewal from ${l.name} — answer by ${monthLabel(l.expiresM - 1)}`
        : l.kind === "prelease"
          ? `Pre-lease offer from ${l.name} (building under construction) — answer by ${monthLabel(l.expiresM - 1)}`
          : `LOI from ${l.name} — answer by ${monthLabel(l.expiresM - 1)}`;
    out.push({ key: `loi:${l.id}`, label, lastM: l.expiresM - 1 });
  }
  // Tenant-relief letters expire in three months and a lapse is a refusal.
  // They are on the docket so they are seen; each letter gets its own key
  // because several tenants can ask together.
  for (const a of s.asks ?? []) {
    if (s.holdings[a.bbl]?.groundLeased) continue;
    const label = a.kind === "giveback"
      ? `${a.name} wants to hand space back — answer by ${monthLabel(a.expiresM - 1)}`
      : `${a.name} is asking for rent relief — answer by ${monthLabel(a.expiresM - 1)}`;
    // On the docket, never a stop (the owner's call): a relief or give-back
    // letter is the tenant's problem arriving at your desk, and the clock
    // halting for every one of them was the interruption, not the decision.
    // Unanswered, it lapses as a refusal — the Leasing desk's relief rule
    // answers them automatically for a player who would rather not read them.
    out.push({ soft: true, key: `tenant-ask:${a.id}`, label, lastM: a.expiresM - 1 });
  }
  // A building the player starred reaching the tape: they asked to be told,
  // so Yr / Skip / Play stop on it like any other thing that needs them. The
  // key carries the listing month, so a relist is news again.
  for (const li of s.listings ?? []) {
    if (!s.watch?.includes(li.bbl)) continue;
    // one row per building: a starred bank-owned listing says both in this one
    out.push({
      key: `watch:${li.bbl}:${li.listedM}`,
      label: li.reason === "receiver"
        ? `★ ${addr(li.bbl)} listed — bank-owned at ${money(li.ask)}${li.receiverFor ? ` (${li.receiverFor})` : ""}`
        : `★ ${addr(li.bbl)} listed`,
    });
  }
  // THE FUND'S WINDOW IS CLOSING WITH MONEY UNSPENT. After the investment
  // period a vehicle cannot start anything new, and committed capital that was
  // never put to work earns its LPs nothing. Told at a year, six months, three
  // and one; the six-month notice stops the clock once, the rest are docket lines.
  {
    const f = s.fund;
    if (f && !f.settled && s.month <= f.investEndM) {
      const left = f.investEndM - s.month;
      const idle = Math.max(0, f.cash) + Math.max(0, f.uncalled);
      if ([12, 6, 3, 1].includes(left) && f.size > 0 && idle > 0.25 * f.size) {
        out.push({
          soft: left !== 6,
          key: `fund-idle:${f.raisedM}:${left}`,
          label: `Your fund has ${money(idle)} (${Math.round((idle / f.size) * 100)}%) not yet invested — `
            + `${left} month${left === 1 ? "" : "s"} left in its investment period`,
          lastM: f.investEndM,
        });
      }
    }
  }
  // THE LPs WILL VOTE AT THEIR NEXT REVIEW (fund.ts FUND_LP_REVIEW_M). If the
  // fund would still be a full review cycle behind an even pace when the LPs
  // meet, buying nothing more, they end its investment period. On the docket
  // from three months out; it stops the clock in the last month a deal can
  // still change the vote.
  {
    const f = s.fund;
    if (f && !f.settled) {
      const d = fundDeployment(f, s.month);
      const left = d.nextReviewM - s.month;
      if (left > 0 && left <= 3 && lpWouldEndPeriod(f, d.nextReviewM)) {
        out.push({
          key: `fund-review:${f.raisedM}:${d.nextReviewM}`,
          label: `Your LPs review the fund in ${monthLabel(d.nextReviewM)}: ${money(d.deployed)} of ${money(f.size)} invested, `
            + `${Math.round(fundDeployment(f, d.nextReviewM).behindM)} months behind an even pace by then — they will end its investment period unless it buys`,
          lastM: d.nextReviewM - 1,
        });
      }
    }
  }
  // THE FUND OWES YOU, AND THE LPA CAPS IT (fund.ts FUND_BORROW_CAP). On the
  // docket while there is an advance; it stops the clock once the room left
  // under the cap is less than one month of the fund deeds' debt service —
  // the bill that would carry it over, a computed horizon rather than a tuned
  // threshold. Past the cap the fund defaults at the month's close.
  {
    const f = s.fund;
    const adv = f && !f.settled ? (f.gpAdvance ?? 0) : 0;
    if (f && adv > 0) {
      const cap = fundAdvanceCap(f), room = fundAdvanceRoom(f);
      let pmt = 0;
      for (const h of Object.values(s.holdings)) { const sh = h.fundOwned ? 1 : coShareOn(s, h); if (sh > 0) pmt += sh * ((h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0)); }
      out.push({
        soft: room >= pmt,
        key: `fund-advance:${f.raisedM}`,
        label: `Your fund owes you ${money(adv)} in GP advances of the ${money(cap)} its LPA allows — `
          + (room >= pmt
            ? `${money(room)} of room left; past it the fund defaults and its LPs take the buildings`
            : `less than a month of its debt service (${money(pmt)}) left; sell a fund building or the fund defaults`),
      });
    }
  }
  // A BANK HAS PUT A BUILDING OUT. The month a desk lists what it took back,
  // the docket says so — on the docket, never a stop (an opportunity), so a
  // player with every card off still sees it in Next due and on Marketplace.
  for (const li of s.listings ?? []) {
    if (li.reason !== "receiver" || li.listedM !== s.month || s.holdings[li.bbl] || s.watch?.includes(li.bbl)) continue;
    const off = li.mark && li.mark > 0 ? Math.round((1 - li.ask / li.mark) * 100) : 0;
    out.push({
      soft: true,
      key: `reo:${li.bbl}:${li.listedM}`,
      label: `Bank-owned: ${addr(li.bbl)} for sale at ${money(li.ask)}${off >= 3 ? `, ${off}% under the mark` : ""}`
        + `${li.receiverFor ? ` (${li.receiverFor})` : ""}`,
    });
  }
  // YOUR BUILDING IS FINISHED. Years of construction end in one month, and
  // the lease-up starts the same day: the empty building costs its tax,
  // opex and debt service from here, and the leasing desk is where the
  // player has to be. It stops the clock — Play, Yr and Skip alike — in the
  // month the keys are handed over, and in no other.
  for (const h of Object.values(s.holdings)) {
    if (h.deliveredM !== s.month || s.merged?.[h.bbl]) continue;
    const b = s.built?.[h.bbl];
    out.push({
      key: `delivered:${h.bbl}:${h.deliveredM}`,
      label: `${addr(h.bbl)} delivered${b ? ` — ${Math.round(b.bldgArea / 1000)}k sf, ${b.floors} floors` : ""}. Time to lease it up`,
    });
  }
  for (const b of s.portfolioSale?.bids ?? []) {
    out.push({ key: `portfolio-bid:${b.name}:${b.price}`, label: `${b.name} bid on your portfolio` });
  }
  // A WINDOW YOU COULD NOT USE IS NOT A DECISION. Broker first looks and
  // off-market files stopped the clock 30-40 times a run — 15 from one broker —
  // most on buildings the firm could not have closed. They stop it now only
  // when the equity a typical 65% loan would leave (plus closing) is within
  // what the firm can fund today, and never when the player has said so. The
  // Marketplace still shows every one.
  let purse: number | null = null;
  const canClose = (ask: number, bbl?: string) => {
    if (s.brokerStops === "never") return false;
    if (!parcels) return true;
    // Outside the player's own buy box it is not a decision either.
    if (bbl && !inBuyBox(s, parcels, bbl, ask)) return false;
    purse ??= fundableNow(s, parcels);
    return purse >= ask * (1 - TYPICAL_LTV) + ask * 0.02;
  };
  for (const [bbl, a] of Object.entries(s.approaches)) {
    // Marketplace already lists live broker calls. Stopping Skip every month
    // a file sits on the phone is noise — stop only when the conversation is
    // about to lapse and a decision is actually required.
    if (a.inbound && !a.refused && a.ask && canClose(a.ask, bbl)) {
      const left = approachLastM(a) - s.month;
      if (left <= 1) {
        out.push({
          key: `broker:${bbl}:${a.q}`,
          lastM: approachLastM(a),
          label: left <= 0
            ? "A broker's off-market file is lapsing this month"
            : `A broker's off-market file lapses in ${left} month${left === 1 ? "" : "s"}`,
        });
      }
    }
  }
  // A first look is a private window on a listing. Marketplace already shows
  // the chip; stop Skip only when the window is about to lapse — same rule as
  // an off-market broker file sitting on the phone.
  for (const li of s.listings) {
    if (li.earlyUntilM === undefined || s.month >= li.earlyUntilM) continue;
    const left = li.earlyUntilM - s.month;
    if (left > 2 || !canClose(li.ask, li.bbl)) continue;
    const shop = s.brokerRel?.[li.via ?? ""]?.name ?? "A house broker";
    out.push({
      key: `early-look:${li.bbl}:${li.listedM}`,
      lastM: li.earlyUntilM - 1,
      label: left <= 1
        ? `${shop}'s first look lapses this month`
        : `${shop}'s first look lapses in ${left} months`,
    });
  }
  const swept: string[] = [];
  for (const h of Object.values(s.holdings)) {
    // A papered contract closes itself (applySaleInstructions): on the
    // docket, not a stop — unless it was held for the owner's signature.
    if (h.sale?.offer?.contract && !h.sale.offer.held) {
      out.push({ soft: true, key: `contract-close:${h.bbl}:${h.sale.offer.price}`, label: `${addr(h.bbl)} under contract at ${money(h.sale.offer.price)} — closes ${monthLabel(h.sale.offer.expiresM)}` });
    } else if (h.sale?.offer) out.push({ key: `offer:${h.bbl}:${h.sale.offer.price}`, label: `Offer in hand — good until ${monthLabel(h.sale.offer.expiresM)}`, lastM: h.sale.offer.expiresM });
    // A marketed bid list is the same kind of decision as a quiet offer — it
    // expires, and Year/Skip used to run straight past it because only
    // `sale.offer` was on this list.
    if (h.sale?.bids?.length) {
      const top = h.sale.bids[0];
      out.push({
        key: `sale-bids:${h.bbl}:${top.name}:${top.price}:${h.sale.bids.length}`,
        label: `${h.sale.bids.length} bid${h.sale.bids.length === 1 ? "" : "s"} on ${addr(h.bbl)} — best ${top.name}`,
      });
    }
    // Lease rolls, renewals and capital-plan alarms are landlord business —
    // not the fee owner's when a ground lessee runs the building. Debt on the
    // leased fee still belongs to you and must keep stopping Skip below.
    if (!h.groundLeased) {
      for (const t of h.tenants) {
        // A NOTICE WITH NOTHING TO DECIDE STOPS NOTHING. The tenant has
        // already declined; the decision it leaves — re-letting the suite —
        // arrives as the six-month roll below once the space is marketable.
        // It rides on the docket instead of stopping the clock.
        if (t.nonRenewM === s.month) {
          out.push({
            soft: true,
            key: `nonrenew:${h.bbl}:${t.name}:${t.startM}:${t.nonRenewM}`,
            label: `${t.name} will leave ${addr(h.bbl)} in six months — ${t.nonRenewWhy ?? "renewal declined"}`,
          });
        }
        // Near-term rolls without a live LOI or non-renewal notice still need a
        // principal's eyes — otherwise Year runs past empty space forming.
        const moLeft = t.endM - s.month;
        if (moLeft > 0 && moLeft <= 6 && t.nonRenewM === undefined) {
          const covered = (s.lois ?? []).some((l) =>
            l.bbl === h.bbl && (l.kind === "renewal" ? l.tenantIdx !== undefined && h.tenants[l.tenantIdx]?.name === t.name : false));
          if (!covered) {
            out.push({
              // on auto-lease the roll is answered when the letters come; it
              // rides on the docket rather than stopping the clock
              ...(h.autoLease ? { soft: true } : {}),
              key: `lease-roll:${h.bbl}:${t.name}:${t.endM}`,
              label: `${t.name} lease ends ${monthLabel(t.endM)} — ${moLeft} month${moLeft === 1 ? "" : "s"}`,
            });
          }
        }
      }
      // ONCE PER STRETCH. planCutM is re-stamped every month the plan goes
      // unfunded, and keying the stop on it stopped the clock twelve times a
      // year for the same condition (38–79 stops in a stressed run). The key
      // is the stretch's first month; the notice stays on the desk while it lasts.
      if (h.planCutM === s.month) {
        out.push({
          key: `capital-plan:${h.bbl}:${h.planCutSinceM ?? h.planCutM}`,
          // NAME THE CONDITION THAT ACTUALLY FIRED. The plan now funds off cash
          // OR the undrawn line, so `planCutM` is set when both are gone — and
          // a notice that says "from cash" sends the player to look for cash
          // when the real answer is that there is no liquidity anywhere.
          label: `${addr(h.bbl)} capital plan could not be funded — no cash and no room on the line, so condition will deteriorate`,
        });
      }
    }
    // A YEAR, NOT A QUARTER. Three months' notice on a balloon is not notice —
    // it is barely time to get an appraisal, let alone market a building. Real
    // lenders send a maturity letter six to twelve months out and real
    // borrowers start working the refinancing a year ahead, because selling an
    // income building takes six to nine months from decision to deed. The date
    // has been known since the day the loan closed; there is no reason to sit
    // on it.
    //
    // A BALLOON THAT WILL ROLL ON ITS OWN IS NOT A DECISION. At maturity the
    // tick renews a performing loan with the cheapest desk that sizes the
    // whole balance (debt.ts, the ladder) — the standing instruction every
    // treasurer gives. Measured over a fifty-year $1M playthrough: 942
    // refinancings and 224 clock stops, almost all of them loans any desk
    // would have rolled. So the notice still sits on the docket, saying who
    // will renew it and at what, but it stops the clock only when today's
    // market would NOT renew the whole balance — the one case where doing
    // nothing costs a cheque or a workout. The forecast is in the key, so a
    // loan that stops clearing between notice and maturity stops the clock
    // the month it flips.
    if (h.loan && h.loan.maturityM - s.month <= BALLOON_NOTICE_M && h.loan.maturityM > s.month) {
      const mo = h.loan.maturityM - s.month;
      const rec = parcels ? resolveRec(parcels, s, h.bbl) : null;
      const roll = rec && parcels && !s.workouts?.[h.bbl]
        ? balloonLadder(s, parcels, h, rec, h.loan.balance)
        : null;
      const due = `${addr(h.bbl)}: balloon due ${monthLabel(h.loan.maturityM)} — ${mo} month${mo === 1 ? "" : "s"}`;
      // THE STANDING INSTRUCTION'S ONE CONDITION (GameState.debtPolicy): a
      // roll that clears but reprices the coupon past the treasury's limit is
      // a decision after all. The jump is in the key, so it stops once per
      // notice band, not every month.
      const maxJump = s.debtPolicy?.rollMaxJumpBp;
      const jumpBp = roll?.clears ? Math.round((roll.qd.ratePct - h.loan.ratePct) * 100) : 0;
      if (roll?.clears && maxJump !== undefined && jumpBp > maxJump) {
        out.push({
          key: `balloon:${h.bbl}:${mo > 6 ? "far" : "near"}:jump`,
          label: `${due}. It would renew with ${roll.product.lender} at ~${roll.qd.ratePct.toFixed(2)}% — `
            + `${jumpBp}bp over today's coupon, past your ${maxJump}bp limit`,
        });
      } else
      out.push(roll?.clears
        ? {
          soft: true,
          key: `balloon:${h.bbl}:${mo > 6 ? "far" : "near"}:rolls`,
          label: `${due}. Renews on its own with ${roll.product.lender} at ~${roll.qd.ratePct.toFixed(2)}% unless you refinance or sell`,
        }
        : {
          critical: mo <= 6 || undefined,
          key: `balloon:${h.bbl}:${mo > 6 ? "far" : "near"}:gap`,
          // named: three buildings maturing together were three identical rows
          label: roll
            ? `${due}. Today's market renews ${money(roll.qd.principal)} of ${money(h.loan.balance)} — act before it comes due`
            : due,
        });
    }
    if (h.loan?.sweep) swept.push(h.bbl);
    // MISSED PAYMENTS, FROM THE FIRST ONE. The arrears clock runs three months
    // before a lender opens a file and nothing on this list said so until the
    // file existed — so auto-advance walked straight through the only part of
    // that road the owner could still do something about. The counter is in the
    // key on purpose: it stops the clock once a month while the loan is short,
    // and stops nothing once the payment is made.
    if ((h.loan?.arrearsMs ?? 0) > 0) {
      const ms = h.loan!.arrearsMs!;
      out.push({
        critical: true,
        key: `arrears:${h.bbl}:${ms}`,
        label: `${addr(h.bbl)} has missed ${ms} payment${ms === 1 ? "" : "s"} — `
          + `${loanLender(h.loan!)} files at three`,
      });
    }
    // THE JUNIOR HAS A CLOCK TOO. Mezz misses and its balloon used to reach the
    // player only as a news line the month the file opened.
    if (h.mezz && h.mezz.balance > 0 && !s.workouts?.[h.bbl]) {
      const m = h.mezz;
      const holder = m.holder ?? "Cordage Debt Partners";
      if ((m.arrearsMs ?? 0) > 0) {
        out.push({
          critical: true,
          key: `mezz-arrears:${h.bbl}:${m.arrearsMs}`,
          label: `${addr(h.bbl)} mezz has missed ${m.arrearsMs} coupon${m.arrearsMs === 1 ? "" : "s"} — ${holder} files at three`,
        });
      }
      const mo = m.maturityM - s.month;
      if (mo > 0 && mo <= 12) {
        const covered = (parcels ? fundableNow(s, parcels) : s.cash) >= m.balance;
        out.push({
          // Retired from liquidity at maturity when the firm can: then it is a notice.
          soft: covered,
          key: `mezz-balloon:${h.bbl}:${covered ? "paid" : "short"}`,
          label: `${addr(h.bbl)}: mezz balloon due ${monthLabel(m.maturityM)} — ${money(m.balance)} to ${holder}`
            + (covered ? ", retired from cash" : " and you cannot clear it today"),
          lastM: m.maturityM,
        });
      }
    }
    // A TENANT THAT FILED AND WENT DARK: on the docket, never a stop (owner,
    // Oct 2026: "when you have 300 tenants you really don't care"). The
    // consequences that matter — a sweep, arrears, thin cash — stop on their own.
    if (h.wentDark && h.wentDark.q === s.month) {
      const d = h.wentDark;
      out.push({
        soft: true,
        key: `tenant-dark:${h.bbl}:${s.month}`,
        label: `${d.name} filed and went dark at ${addr(h.bbl)} — ${Math.round(d.sf / 1000)}k sf, `
          + `${Math.round(d.share * 100)}% of the building, back mid-lease`,
      });
    }
    // A BALLOON THAT RENEWED. New lender, new coupon, new term on the largest
    // liability against a building — announced once, in the month it happened.
    if (h.loan && (h.loan as { renewedM?: number }).renewedM === s.month) {
      // Already done, nothing to decide: on the docket, not a stop.
      out.push({
        soft: true,
        key: `renewed:${h.bbl}:${s.month}`,
        label: `${addr(h.bbl)} balloon renewed with ${loanLender(h.loan)} at `
          + `${h.loan.ratePct.toFixed(2)}% — matures ${monthLabel(h.loan.maturityM)}`,
      });
    }
  }
  // SWEEPS FOLD INTO ONE LINE. A covenant sweep is a standing condition, not
  // an event: one row per swept deed sat on the docket for years (1,454 rows
  // seen at 65 stops in a fifty-year run) after the principal had already
  // decided to ride them out. The key is the NEWEST sweep (fewest months in
  // breach), so a new breach stops the clock once and a cleared one only
  // shortens the line.
  if (swept.length) {
    swept.sort();
    const newest = swept.reduce((a, b) =>
      (s.holdings[b].loan?.breachMs ?? 0) < (s.holdings[a].loan?.breachMs ?? 0) ? b : a);
    out.push({
      key: `sweep:${newest}`,
      label: swept.length === 1
        ? `${addr(swept[0])}: covenant breach — cash flow swept`
        : `${swept.length} buildings in covenant breach, cash flow swept: ${swept.slice(0, 4).map(addr).join(", ")}${swept.length > 4 ? ` and ${swept.length - 4} more` : ""}`,
    });
  }
  // A portfolio facility is one loan against many deeds, so it never appears
  // in the holding loop above. Its balloon and covenant sweep are at least as
  // dangerous as a single-asset loan and must stop Skip on the same notice.
  if (s.facility) {
    const mo = s.facility.maturityM - s.month;
    if (mo <= 12 && mo > 0) {
      out.push({
        critical: mo <= 6 || undefined,
        key: `facility-balloon:${mo > 6 ? "far" : "near"}`,
        label: `${s.facility.lender} facility due ${monthLabel(s.facility.maturityM)} — ${mo} month${mo === 1 ? "" : "s"}`,
      });
    }
    if (s.facility.sweep || s.facility.breachedSince !== undefined) {
      out.push({
        key: "facility-sweep",
        label: `${s.facility.lender} facility covenant breach — every building's cash flow swept into principal`,
      });
    }
    // THE POOL IS SHORT ON ITS COUPON. Same clock as a single loan and a great
    // deal worse at the end of it, and it was invisible for its first two months.
    if ((s.facility.arrearsMs ?? 0) > 0) {
      const ms = s.facility.arrearsMs!;
      out.push({
        critical: true,
        key: `facility-arrears:${ms}`,
        label: `${s.facility.lender} facility payment short ${ms} month${ms === 1 ? "" : "s"} — `
          + `${s.facility.bbls.length} buildings pledged`,
      });
    }
    // THE MATURITY HAS BEEN CALLED and the cure window is running. Keyed on the
    // month it was called, so it stops the clock once and then lets the player
    // work — the countdown is in the label, not in the key.
    if (s.facility.noticedM !== undefined) {
      const left = Math.max(0, FACILITY_CURE_M - (s.month - s.facility.noticedM));
      out.push({
        critical: true,
        key: `facility-called:${s.facility.noticedM}`,
        label: `${s.facility.lender} has called the facility's maturity — ${left} month${left === 1 ? "" : "s"} to `
          + `refinance or pay down $${(s.facility.balance / 1e6).toFixed(1)}M before a receiver takes all `
          + `${s.facility.bbls.length} buildings`,
      });
    }
    // ACCELERATED, AND THE RECEIVER'S CALENDAR IS RUNNING. There was no inbox
    // row for this at all — the single most expensive event in the game had one
    // line of news behind it and three silent months. Keyed on `accelM` rather
    // than the month so it stops the clock ONCE; the label carries the countdown.
    if (s.facility.accelM !== undefined) {
      const left = Math.max(0, 3 - (s.month - s.facility.accelM));
      out.push({
        critical: true,
        key: `facility-accel:${s.facility.accelM}`,
        label: left <= 0
          ? `${s.facility.lender} has accelerated — the receiver is selling all ${s.facility.bbls.length} buildings now`
          : `${s.facility.lender} has accelerated the facility — a receiver sells all ${s.facility.bbls.length} `
            + `buildings in ${left} month${left === 1 ? "" : "s"} unless $${(s.facility.balance / 1e6).toFixed(1)}M is repaid or another desk refinances it`,
      });
    }
    // …and the pool renewing is news the docket should carry too.
    if ((s.facility as { renewedM?: number }).renewedM === s.month) {
      out.push({
        key: `facility-renewed:${s.month}`,
        label: `${s.facility.lender} renewed the facility at ${s.facility.ratePct.toFixed(2)}% — `
          + `matures ${monthLabel(s.facility.maturityM)}`,
      });
    }
  }
  for (const d of Object.values(s.developments ?? {})) {
    if (d.lastCapitalCallM === s.month && (d.lastCapitalCall ?? 0) > 0) {
      const n = d.lastCapitalCall ?? 0;
      out.push({
        key: `capital-call:${d.bbl}:${d.lastCapitalCallM}`,
        // No source claim. A capital call debits the account whatever is in it
        // and month-end `coverCashShortfall` draws the line for the remainder,
        // so "funded from cash" was true only when cash happened to cover it.
        // The amount and the address are the notice.
        label: `${addr(d.bbl)} construction capital call — ${n >= 1_000_000
          ? `$${(n / 1_000_000).toFixed(2)}M`
          : `$${Math.round(n / 1000)}K`} drawn down`,
      });
    }
  }
  // A FILE IS OPEN AND THE CLOCK IS RUNNING. Nothing in this list said so,
  // which meant auto-advance would run straight past a foreclosure and the
  // only trace was one line of news six months earlier.
  for (const w of Object.values(s.workouts ?? {})) {
    const left = Math.max(0, (w.saleM ?? w.decideM) - s.month);
    out.push({
      // Kept current by the owner, the file is managed, not an alarm.
      critical: w.stage === "foreclosure" || !w.servicing || undefined,
      key: `workout:${w.bbl}:${w.stage}${w.servicing ? ":paying" : ""}`,
      label: w.stage === "foreclosure"
        ? `FORECLOSURE — ${w.lender} has filed on ${addr(w.bbl)}; it is sold at auction in ${left} month${left === 1 ? "" : "s"}`
        : w.servicing
        ? `${addr(w.bbl)}: keeping it current, ${w.servicedMs ?? 0} months paid`
        : `DEFAULT — ${w.lender} wants ${Math.round(w.cure / 1000)}K on ${addr(w.bbl)} or files in ${left} month${left === 1 ? "" : "s"}`,
    });
  }
  // A counter on the table is the definition of something needing you — and an
  // unfunded contract is the same thing with a deadline attached.
  // Every conversation gets its own line. Four deals on the table is four
  // things needing you, and rolling them into one would hide the whole point
  // of being allowed to run four.
  for (const t of Object.values(s.talks ?? {})) {
    const idleM = Math.max(0, s.month - (t.openedM ?? s.month));
    const idle =
      idleM <= 0 ? "opened this month"
        : idleM === 1 ? "1 month on the table"
          : `${idleM} months on the table`;
    out.push(t.agreed
      ? {
        key: `contract:${t.bbl}`,
        label: `${addr(t.bbl)}: under contract at ${money((t.agreedPrice ?? t.theirPrice))} — fund it by ${monthLabel((t.closeByM ?? s.month + 1) - 1)} (${idle})`,
      }
      : {
        key: `talks:${t.bbl}:${t.theirPrice}`,
        label: `${addr(t.bbl)}: ${t.sellerName} is at ${money(t.theirPrice)}${t.final ? " — their final word" : ""} · ${idle}`,
      });
  }
  for (const ex of s.exchanges ?? []) {
    if (ex.deadlineM - s.month > 2) continue;
    out.push({ key: `exchange:${ex.deadlineM}:${ex.what ?? ""}`, label: `1031 clock${ex.what ? ` (${ex.what})` : ""}: buy ${money(Math.max(0, ex.minPrice - (ex.replaced ?? 0)))} by ${monthLabel(ex.deadlineM)} or ${money(exchangeTaxAtRisk(ex))} of tax is due` });
  }
  for (const o of s.noteOffers ?? []) {
    // Somebody else's paper is an opportunity, not an obligation: it stops a
    // Year click in the month before the window closes, not the month it opens.
    out.push({ key: `note:${o.id}`, label: `${o.lender} is selling the ${o.address} loan — ${(100 * o.askPct).toFixed(0)} cents`, lastM: o.expiresM - 1 });
  }
  // Private-credit asks lapse in two months — same Stop-on-new as bank paper.
  for (const a of s.privateAsks ?? []) {
    out.push({
      key: `private-ask:${a.id}`,
      label: `${a.rivalName} wants ${a.ratePct.toFixed(1)}% private money on ${a.address} — answer by ${monthLabel(a.expiresM)}`,
      lastM: a.expiresM - 1,
    });
  }
  for (const q of s.privateBorrowQuotes ?? []) {
    out.push({
      key: `private-borrow:${q.id}`,
      label: `${q.lenderName} will lend on ${q.address} at ${q.ratePct.toFixed(1)}% — answer by ${monthLabel(q.expiresM)}`,
      lastM: q.expiresM - 1,
    });
  }
  // Receiver books and fund wind-downs — buyable on Marketplace. Without this
  // Skip runs past the best buying window in the game while rivals clear them.
  for (const p of s.portfolios ?? []) {
    if (p.player) continue;
    const who = p.sellerLender ?? "A seller";
    const disc = p.gross > 0 ? ((1 - p.ask / p.gross) * 100).toFixed(0) : "0";
    out.push({
      key: `street-book:${p.id}`,
      label: p.reo
        ? `${who} has ${p.bbls.length} buildings in receivership at $${(p.ask / 1e6).toFixed(1)}M (${disc}% back) — Marketplace`
        : `${p.bbls.length}-building package at $${(p.ask / 1e6).toFixed(1)}M on Marketplace`,
    });
  }
  // A BOARD THAT HAS COME TO YOU. Good for four months, then the banker rings
  // somebody else; the key carries the month it arrived so it stops once.
  {
    const o = s.takePrivate?.offer;
    if (o && s.month <= o.expiresM) {
      out.push({
        key: `take-private:${o.firmId}:${o.m}`,
        label: `${poss(o.name)} board wants to sell you the company — about $${(o.ask / 1e6).toFixed(1)}M, answer by ${monthLabel(o.expiresM)}`,
        lastM: o.expiresM,
      });
    }
  }
  // A note tells you it has stopped paying ONCE. The key carries the month it
  // told you, so it can never stop the clock a second time.
  for (const n of s.notes ?? []) {
    if (n.perf === "nonperforming" && n.filedM === undefined && n.toldM !== undefined) {
      out.push({ key: `npl:${n.id}:${n.toldM}`, label: `${n.obligor} has stopped paying on ${n.address}` });
    }
  }
  if ((s.locOverMs ?? 0) > 0) {
    out.push({ key: "line-over", label: "Credit line is over-advanced — the lender requires a paydown" });
  }
  if (s.cash < 0) {
    const ms = s.insolventMs ?? 0;
    out.push({
      critical: true,
      key: "cash",
      label: ms > 0
        ? `Cash is negative — insolvency month ${ms} of 6 before lender seizure`
        : "Cash is negative — the insolvency clock has started",
    });
  } else {
    // Forward runway: cash still positive but less than three months of
    // contractual debt service. Waiting for cash < 0 is waiting for the clock.
    const monthlyDebt = Object.values(s.holdings).reduce(
      // A fund deed's debt is paid from the fund's purse, not the sponsor's.
      (a, h) => purseOf(s, h) === "fund" ? a : a + (h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0), 0,
    )
      // Use the contractual facility coupon, not an IO proxy off balance×rate —
      // post-IO amortizing paper is larger, and the runway warning was quiet
      // while the real cheque would drain the account in under three months.
      + (s.facility?.monthlyPmt ?? 0)
      + ((s.loc?.balance ?? 0) * ((s.econ.indexRate ?? 0) + 4)) / 100 / 12;
    // Surplus cash pays the line down after debt service, so the firm's own
    // cash parked there is runway too — the line hands it straight back.
    const parked = parcels ? Math.min(parkedOnLine(s), locAvailable(s, parcels)) : parkedOnLine(s);
    if (monthlyDebt > 0 && s.cash + parked < monthlyDebt * 3) {
      out.push({
        key: "cash-runway",
        label: parked > 0
          ? `Cash and the cash parked on the line cover less than three months of debt service`
          : `Cash covers less than three months of debt service`,
      });
    }
  }
  // Open LOI signing costs vs the firm's operating reserve.
  // A fund deed's letters are the vehicle's cheque, tested against the
  // vehicle's reserve — not the GP's account.
  {
    let committed = 0, vehicle = 0;
    for (const l of s.lois ?? []) {
      const c = loiSigningCash(l, exclusiveFeeRate(s.holdings[l.bbl], l));
      if (vehicleSigns(s, s.holdings[l.bbl])) vehicle += c;
      else committed += Math.max(0, c - leaseUpRoom(s.holdings[l.bbl]));
    }
    if (vehicle > 0 && vehiclePurse(s) - vehicle < fundReserve(s)) {
      out.push({
        key: "ti-book-fund",
        label: `Open lease signing costs ${money(vehicle)} on the fund's buildings would breach the fund's reserve`,
      });
    }
    // The firm's own cash swept onto the line counts: redrawing it borrows nothing.
    const parkedCash = parcels ? Math.min(parkedOnLine(s), locAvailable(s, parcels)) : 0;
    if (committed > 0 && s.cash + parkedCash - committed < operatingReserve(s)) {
      const n = committed >= 1_000_000
        ? `$${(committed / 1_000_000).toFixed(2)}M`
        : `$${Math.round(committed / 1000)}K`;
      // A SUMMARY OF LETTERS ALREADY ON THE DESK IS NOT A SECOND DECISION.
      // Every letter it counts either needs the owner (and stopped the
      // clock on its own) or is auto-lease's, which passes anything the cash
      // and the line cannot fund. It stays on the docket as a warning; it
      // stopped the clock 23 times in a fifty-year replay for nothing new.
      out.push({
        soft: true,
        key: "ti-book",
        label: `Open lease signing costs ${n} would breach the cash reserve`,
      });
    }
  }
  // Milestones stay in the news tape; they are not decisions that should stop Skip.
  if (s.gameOver) out.push({ key: "over", label: "The run is over" });
  // What is being taken from you reads first, everywhere this list is read.
  return [...out.filter((a) => a.critical), ...out.filter((a) => !a.critical)];
}

/**
 * WHEN A MULTI-MONTH ADVANCE STOPS.
 *
 * It used to stop the month anything new arrived. A renewal letter answerable
 * for six months stopped the Year click the month it landed, so a one-building
 * book ran 5, 7 and 1 months on three clicks and the letters were answered
 * one at a time instead of together. And an item already on the desk when the
 * player clicked never stopped the run at all — a letter could lapse in the
 * middle of the year without the game saying a word.
 *
 * Now an item with a deadline stops the run in its LAST month to act, whether
 * it was on the desk at the start or arrived during the run (unless it was
 * already in that last month when the player clicked — they chose to let it
 * go). An item with no deadline — arrears, a covenant sweep, a balloon notice,
 * a bid list — still stops the run the month it first appears.
 */
/**
 * THE RECEIVER TAKES A JOB IN THE GROUND. The site and the frame go for what
 * a stranger will give for them — the land and about half of what was sunk,
 * as a rival's stalled frame goes to the tape (rivals.ts orphanToTape) — less
 * 5% of sale costs; the construction lender is paid from that, or charges the
 * shortfall off; the job is orphaned to the tape for someone else to finish,
 * and the deed leaves the book with its deposits. A surplus reaches the
 * owner's side through the deed ledger: on a fund deed that settles into the
 * vehicle (types.ts settleVehicleDeedFlow → vehicleCollect, which repays any
 * GP advance first). The mutation only; the caller says why it happened (the
 * sponsor's insolvency, or a defaulted fund's wind-down) and marks the record.
 */
function receiverTakesJob(s: GameState, parcels: ParcelTable, d: GameState["developments"][string]): { address: string; sunk: number; gross: number; surplus: number; shortfall: number } {
  const h = s.holdings[d.bbl];
  const rec = resolveRec(parcels, s, d.bbl)!;
  const sunk = Math.max(0, Math.round(d.equitySpent + d.drawn));
  const gross = Math.round(landValue(rec, s.econ) + sunk * 0.55);
  const net = Math.round(gross * 0.95);
  const lien = Math.round(d.loanBalance + (h.loan?.balance ?? 0));
  const surplus = Math.max(0, net - lien), shortfall = Math.max(0, lien - net);
  s.cash += surplus;
  if (surplus > 0) logBooks(s, "sold", surplus, d.bbl);
  if (shortfall > 0) chargeLenderLoss(s, d.lender ?? "the construction lender", shortfall, { borrower: "You", id: "player", bbl: d.bbl, cls: "construction", how: "forced sale" });
  (s.cityJobs ??= []).push({ bbl: d.bbl, use: d.use, sf: d.sf, floors: d.floors ?? 1, startM: d.startM, deliverM: d.deliverM, cost: Math.round(d.costTotal), spent: sunk, orphaned: true });
  stallSupplyProject(s, d.bbl);
  {
    const ex: Exit = { bbl: d.bbl, address: rec.address, boughtM: h.boughtM, soldM: s.month, price: gross, basis: h.costBasis, gain: gross - h.costBasis, forced: true };
    settleDeedPayablesAtExit(s, parcels, d.bbl, h);
    closeDeedLedger(s, ex);
    s.exits.push(ex);
  }
  moveDeposit(s, h, -depositsOn(h));
  delete s.developments[d.bbl];
  leaveDeedCond(s, d.bbl);
  delete s.holdings[d.bbl];
  if (s.workouts?.[d.bbl]) delete s.workouts[d.bbl];
  return { address: rec.address, sunk, gross, surplus, shortfall };
}

/**
 * THE END OF THE EXTENSION. Whatever the vehicle still owns is bought in by
 * the sponsor at NAV — the building's mark less its debt, the same equity
 * portfolioMark counts — which is what a GP-led continuation is: the LPs are
 * cashed out at a value, not handed a building. The price goes into the
 * vehicle and out through the waterfall, so the sponsor's net worth moves by
 * exactly the share of the LPs' capital it had not earned, not by the whole of
 * the LPs' buildings (the fault this closes: settlement used to leave the
 * vehicle's deeds on the sponsor's books at 100% and pay the LPs from cash
 * alone — measured $5.00M → $10.72M of sponsor net worth in one month).
 *
 * A deed the sponsor cannot pay for, from cash and the line, goes to a
 * liquidating trust in kind: the LPs take it with its mortgage, it leaves the
 * book, and the GP's promote on it is waived — which is how a sponsor who
 * cannot finish closes a fund.
 */
export function windDownFund(s: GameState, parcels: ParcelTable) {
  const f = s.fund;
  if (!f || f.settled || f.extendedTo === undefined || s.month < f.extendedTo) return;
  // A DEFAULTED FUND (fund.ts tickFund: its GP advance passed the LPA's cap)
  // is wound up by its LPs, not continued by the GP they removed.
  const defaulted = f.defaultM !== undefined;
  // NOBODY LIQUIDATES A HALF-BUILT BUILDING. A NAV for a job in the ground is
  // its land mark plus money sunk, not a price anyone pays, and a deed in kind
  // would leave the job behind with no owner. The LPs wait for delivery —
  // what any LPA's extension clause is for — and the wind-down runs then.
  // A defaulted fund cannot wait: every month of construction equity it owes
  // would be one more GP advance past the cap. Its jobs go to the receiver,
  // the path a job takes from an insolvent sponsor; a surplus over the
  // construction loan settles into the vehicle (and repays the advance first).
  let receivered = 0, receiverSurplus = 0;
  if (defaulted) {
    for (const d of Object.values(s.developments ?? {})) {
      if (!s.holdings[d.bbl]?.fundOwned) continue;
      const r = receiverTakesJob(s, parcels, d);
      receivered++;
      receiverSurplus += r.surplus;
    }
  }
  const deeds = Object.values(s.holdings).filter((h) => h.fundOwned);
  if (deeds.some((h) => s.developments?.[h.bbl])) return;
  // Deeds the fund CO-OWNS wait for delivery the same way, unless the LPs
  // removed the GP: then the fund's share of a job goes in kind (below).
  const coDeeds = Object.values(s.holdings).filter((h) => coShareOn(s, h) > 0);
  if (!defaulted && coDeeds.some((h) => s.developments?.[h.bbl])) return;
  let boughtIn = 0, inKind = 0, paidTotal = 0, trustNav = 0;
  // THE FUND'S SHARE OF A CO-OWNED DEED settles as a fund deed does, applied
  // to the share: the sponsor buys it in at the appraisal (its share of the
  // equity at the mark, through the waterfall below), and when it cannot pay
  // — or the share is underwater, or the GP was removed — the share goes in
  // kind to the LPs' liquidating trust, which holds it as a passive partner in
  // the building (a JV interest: pro rata on the cash, consent on the big
  // decisions, bought out at its share of equity — jv.ts). The deed itself
  // never leaves the sponsor, who owns the rest of it.
  for (const h of coDeeds) {
    const share = coShareOn(s, h);
    const value = ownedHoldingValue(s, parcels, h);
    const eq = value - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
    const price = Math.max(0, Math.round(eq * share));
    const paid = !defaulted && price > 0 ? fundCashNeed(s, parcels, price, { allowLoc: true }) : 0;
    delete h.fundShare;
    poolDeedLedger(s, h.bbl);
    if (price > 0 && paid >= price) {
      moveFundCash(f, paid, "buyIn");
      paidTotal += paid;
      boughtIn++;
      continue;
    }
    s.cash += paid;
    trustNav += price;
    inKind++;
    // The trust's interest is a JV partner's: the sponsor's basis and the
    // depreciation it took are its own share's from here (jv.ts sellStake).
    h.costBasis = Math.round(h.costBasis * (1 - share));
    if (h.deprTaken) h.deprTaken = Math.round(h.deprTaken * (1 - share));
    h.jv = { partner: "Your fund's liquidating trust", share, sinceM: s.month, price };
  }
  for (const h of deeds) {
    const rec = resolveRec(parcels, s, h.bbl);
    const value = ownedHoldingValue(s, parcels, h);
    const eq = value - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
    const price = Math.max(0, Math.round(eq));
    // AN UNDERWATER DEED IS NEVER BOUGHT IN. At a price of zero the sponsor
    // would take on the whole negative equity the waterfall had been passing
    // mostly to the LPs — the same one-month jump this function exists to
    // stop, downward. It goes in kind to the LPs' trust with its mortgage.
    // A removed GP runs no continuation: a defaulted fund's deeds all go in
    // kind, and the sponsor's cash and line are not drawn for them.
    const paid = !defaulted && price > 0 ? fundCashNeed(s, parcels, price, { allowLoc: true }) : 0;
    if (price > 0 && paid >= price) {
      moveFundCash(f, paid, "buyIn");
      // The tenants' deposits come across with the deed: the vehicle held
      // them, the sponsor owes them from here on. What the vehicle cannot hand
      // over from its cash it owes the sponsor (vehiclePay: a call, then a GP
      // advance repaid ahead of the waterfall below) — never an overdraft.
      const dep = depositsOn(h);
      s.cash += dep;
      vehiclePay(s, dep, "deposit");
      paidTotal += paid;
      delete h.fundOwned;
      // The vehicle's cash and the sponsor's now share one deed: its equity
      // ledger no longer measures one owner's money, so it reports nothing.
      poolDeedLedger(s, h.bbl);
      boughtIn++;
      continue;
    }
    // Could not pay in full (or underwater): the partial cheque goes back,
    // the deed goes in kind. Its ledger never books the NAV the LPs take,
    // so it reports nothing rather than a near-zero multiple.
    // The deed's equity goes into the trust; the trust is distributed
    // through the waterfall below, not booked to the LPs whole.
    s.cash += paid;
    trustNav += price;
    inKind++;
    s.exits.push({ bbl: h.bbl, address: rec?.address ?? h.bbl, boughtM: h.boughtM, soldM: s.month, price: Math.round(value), basis: h.costBasis, gain: Math.round(value - h.costBasis), forced: true });
    poolDeedLedger(s, h.bbl);
    settleDeedPayablesAtExit(s, parcels, h.bbl, h);
    closeDeedLedger(s, s.exits[s.exits.length - 1]);
    if (s.groundLeases?.[h.bbl]) transferGroundLeaseOffBook(s, h.bbl);
    moveDeposit(s, h, -depositsOn(h));   // the deposits go with the deed, out of the vehicle that held them
    s.lastTradeM = s.lastTradeM ?? {};
    s.lastTradeM[h.bbl] = s.month;
    leaveDeedCond(s, h.bbl);
    delete s.holdings[h.bbl];
    if (s.workouts?.[h.bbl]) delete s.workouts[h.bbl];
    s.lois = s.lois.filter((l) => l.bbl !== h.bbl);
  }
  // THE VEHICLE'S CASH FIRST (the GP advance comes back out of it ahead of
  // any distribution), THEN THE TRUST. An in-kind distribution is a
  // distribution: it runs through the same waterfall a cash one does. It used
  // to book the whole of the deeds' equity to the LPs — the GP's advance and
  // its co-invest share included — and the sponsor's claims on the vehicle
  // simply vanished (measured: $3.37M advance + $0.57M co-invest, NW $2.87M →
  // −$1.16M in one month, and the LPs "returned 1.05x" on the GP's money).
  if (f.cash > 0) applyDistribute(s, f.cash);
  // A defaulted fund settles its GP's claim on the trust even when the trust
  // is empty: an advance no NAV covers is written off here, not left owing.
  const toGp = inKind || defaulted ? distributeInKind(s, trustNav) : null;
  if (inKind) f.inKind = (f.inKind ?? 0) + inKind;
  if (defaulted) {
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Your defaulted fund is wound up by its LPs. `
        + (receivered ? `${receivered} job${receivered === 1 ? "" : "s"} in the ground went to the receiver${receiverSurplus > 0 ? ` (${money(receiverSurplus)} over the construction loans, to the vehicle)` : ""}. ` : "")
        + (inKind ? `${inKind} building${inKind === 1 ? "" : "s"} went in kind to the LPs' liquidating trust with their mortgages. ` : "")
        + (toGp && toGp.total > 0
          ? `Your trust share: ${money(toGp.advance)} of GP advances (senior), ${money(toGp.coinvest)} co-invest; paid as a note over ${TRUST_NOTE_M} months. `
          : "")
        + (toGp && toGp.writtenOff > 0 ? `${money(toGp.writtenOff)} of GP advances written off.` : ""),
    });
  } else if (boughtIn + inKind > 0) {
    s.news.unshift({
      q: s.month, kind: inKind ? "warn" : "deal",
      text: `Fund extension expired. ${boughtIn ? `You bought ${boughtIn} building${boughtIn === 1 ? "" : "s"} at NAV for ${money(paidTotal)}, through the waterfall.` : ""}`
        + `${inKind ? ` ${inKind} distributed in kind to the LPs' liquidating trust with their mortgages.` : ""}`
        + (toGp && toGp.total > 0
          ? ` Your trust share: ${money(toGp.advance)} GP advances (senior), ${money(toGp.coinvest)} co-invest`
            + `${toGp.promote > 0 ? `, ${money(toGp.promote)} promote` : ""}; paid as a note over ${TRUST_NOTE_M} months.`
          : "")
        + (toGp && toGp.writtenOff > 0 ? ` ${money(toGp.writtenOff)} of GP advances written off.` : ""),
    });
  }
  settleFund(s);
}

/**
 * A typical first-mortgage advance on stabilised product, for "could you close
 * this" screens only. [S~: ACLI life-company originations averaged 63% LTV
 * over 2007-2023 (58.7% in 2023), via NFG's 2026 commercial-mortgage paper.]
 */
const TYPICAL_LTV = 0.65;

/** Exported for the UI's continuous play, which must stop on exactly what Yr / Skip stop on. */
/**
 * The attention keys that are someone OFFERING the firm something rather
 * than something the firm already owns coming due. See stopRule.
 */
export const OPPORTUNITY_KEYS = new Set([
  "watch", "portfolio-bid", "broker", "early-look", "offer", "sale-bids", "talks", "note", "private-ask", "street-book",
  "take-private", "auction", "private-borrow", "reo",
]);

/**
 * Whether things OFFERED to the firm may stop the clock or take the screen:
 * only when the player chose "Opportunities too" or "Everything". By default
 * a broker's call, a first look, another firm's repossessed book, a board
 * that wants to sell, the county docket — all wait on the docket.
 */
/**
 * AN ANSWER TO SOMETHING YOU STARTED IS NOT AN OPPORTUNITY. A bid on a deed
 * you listed, or on a book you put up, is the reply the firm asked for and
 * lapses if unread — the default clock stops for it, as Settings promise.
 * An unsolicited approach on a deed you never listed still waits on Deals.
 */
function answersYourListing(s: GameState, key: string): boolean {
  const [head, bbl] = key.split(":");
  if (head === "portfolio-bid") return !!s.portfolioSale;
  if (head !== "offer" && head !== "sale-bids") return false;
  const sale = s.holdings[bbl]?.sale;
  return !!sale && !sale.unsolicited;
}

export function opportunitiesStop(s: GameState): boolean {
  return s.clockStops === "everything" || s.clockStops === "opportunities";
}

/**
 * THE STOP RULE AS DATA (RUST_PORT_PLAN phase 5): everything the rule keeps from the month the run began, so the
 * rule can be saved, handed across, and evaluated by Rust (engine-rs attention.rs `stop_at`) as well as here.
 */
export interface StopRuleData {
  /** The cards already seen and put off (absent: none given). */
  seen?: string[];
  /** The docket's keys when the run began. */
  before: string[];
  /** The dated items already due when the run began. */
  dueAtStart: string[];
  /** GameState.clockStops when the run began. */
  mode?: GameState["clockStops"];
  /** The alerts that stop the clock (a swan, the Fed, `Alert.stops`) already raised when the run began. */
  swansBefore: number[];
}
/** A swan, the central bank, or a ground tenant's default or a failed bank holding your money (`Alert.stops`). */
const alertStops = (a: { kind: string; stops?: boolean }) => a.kind === "swan" || a.kind === "fed" || !!a.stops;

export function stopRuleData(s: GameState, parcels: ParcelTable, seen?: ReadonlySet<string> | readonly string[]): StopRuleData {
  const start = attentionItems(s, parcels);
  return {
    ...(seen ? { seen: [...seen] } : {}),
    before: start.map((a) => a.key),
    dueAtStart: start.filter((a) => a.lastM !== undefined && s.month >= a.lastM).map((a) => a.key),
    ...(s.clockStops !== undefined ? { mode: s.clockStops } : {}),
    swansBefore: (s.alerts ?? []).filter(alertStops).map((a) => a.id),
  };
}

/**
 * What stops the run in the month `cur` reached, on the rule's data.
 *
 * WHAT STOPS THE CLOCK (GameState.clockStops). Absent (and the retired
 * "money") is the standard rule: only items where not answering costs the
 * firm something it already has — a balloon, a sweep, a lapsing tenant, a
 * capital call, a workout. The opportunities (a listing, a first look, a
 * broker's call, a bid, a book for sale, a loan for sale) wait on the
 * docket; missing one costs nothing you own, and stopping for them buried
 * the stops that did. "opportunities" lets those stop it too; "everything"
 * adds the soft notices. A critical item stops it in every mode.
 */
export function stopAt(rule: StopRuleData, cur: GameState, parcels: ParcelTable): AttentionItem | undefined {
  const seenSet = rule.seen ? new Set(rule.seen) : null;
  const before = new Set(rule.before);
  const dueAtStart = new Set(rule.dueAtStart);
  const mode = rule.mode;
  const counts = (a: AttentionItem, st: GameState) => a.critical ? true
    : seenSet?.has(a.key) ? false
    : mode === "everything" ? true
    : mode === "opportunities" ? !a.soft
    : !a.soft && (!OPPORTUNITY_KEYS.has(a.key.split(":")[0]) || answersYourListing(st, a.key));
  // Critical first: if a foreclosure and a broker's call land the same month,
  // the stop names the foreclosure.
  // A SWAN STOPS THE CLOCK, IN EVERY MODE (owner, Oct 2026: "I missed a
  // black swan"). The level event the city will date itself by used to stop
  // nothing — the stop rule reads the docket and swans are alerts, so a Year
  // click ran on eleven months past one. Any swan raised during the run ends
  // it that month, whatever the clock or card settings.
  // ...and so does the central bank: a rate decision or a new chair (owner,
  // Oct 2026, "changes to the fed stop the game as well").
  // A ground tenant's default or the failure of a bank holding your debt or
  // deposits (`Alert.stops`) is the firm's own money: it stops the clock the
  // way a docket item does, in every mode but after the swan and the Fed.
  const swansBefore = new Set(rule.swansBefore);
  const fresh = (cur.alerts ?? []).filter((a) => alertStops(a) && !swansBefore.has(a.id));
  const swan = fresh.find((a) => a.kind === "swan" || a.kind === "fed") ?? fresh[0];
  if (swan) return {
    key: `${swan.kind}:${swan.id}`,
    label: swan.kind !== "swan" ? swan.title : `${swan.tone === "good" ? "A white swan" : "A black swan"} — ${swan.title}`,
    critical: swan.kind === "swan" && swan.tone !== "good",
  };
  // A LETTER STOPS THE CLOCK THE MONTH IT ARRIVES (owner, 2026-12-12: "every
  // LOI is a pop up card and stops the game unless you're on autoleasing").
  // A dated item otherwise stops only on its last month, so a letter used to
  // wait out most of its fuse inside a Year click. attentionItems lists only
  // the letters the owner answers (loiNeedsPrincipal): auto-lease ones do not
  // stop it. A letter put off with "Decide later" stops it again on its last month.
  const due = attentionItems(cur, parcels).filter((a) => counts(a, cur) && (a.lastM !== undefined
    ? (cur.month >= a.lastM && !dueAtStart.has(a.key)) || (a.key.startsWith("loi:") && !before.has(a.key))
    : !before.has(a.key)));
  return due.find((a) => a.critical) ?? due[0];
}

/**
 * `seen`: attention keys the player has already been shown on a card and put
 * off ("Not now" on a tenant's letter). The card was the interruption; the
 * clock does not stop a second time for the same letter at its deadline. The
 * item stays on the docket, in Next due and on the map. Critical items stop
 * regardless. (The rule is data, `stopRuleData`; this is it evaluated by `stopAt`.)
 */
export function stopRule(s: GameState, parcels: ParcelTable, seen?: ReadonlySet<string> | readonly string[]): (cur: GameState) => AttentionItem | undefined {
  const rule = stopRuleData(s, parcels, seen);
  return (cur) => stopAt(rule, cur, parcels);
}

// Run up to `cap` months, stopping when something needs the player.
// Returns the state plus why it stopped — the UI toasts the reason.
//
// ONE CLONE for the whole run. Re-cloning every month was correct and also
// twelve times the structuredClone cost on every Year click; a thirty-year
// skip paid for 360 deep copies of the save. The tick mutates the copy; the
// caller's state is untouched until they adopt the returned one.
export function advanceUntilAttention(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  seen?: readonly string[],
): { s: GameState; months: number; reason: string | null; key?: string; critical?: boolean } {
  if (s.gameOver || cap <= 0) return { s, months: 0, reason: null };
  const stop = stopRule(s, parcels, seen);
  const cur = cloneState(s);
  for (let i = 1; i <= cap; i++) {
    tickMonth(cur, parcels, bbls, adjacency);
    const fresh = stop(cur);
    if (fresh) return { s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical };
    if (cur.gameOver) return { s: cur, months: i, reason: null };
  }
  return { s: cur, months: cap, reason: null };
}

/**
 * Same as `advanceUntilAttention`, but yields to the browser between months so
 * a Year / Skip click cannot freeze the tab for the whole run. Harnesses keep
 * using the sync form.
 */
/** `advanceUntilAttention` with helpers (MonthHelpers): the same months, the same stop. `owned` as advanceMonthWith. */
export async function advanceUntilAttentionWith(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  seen: readonly string[] | undefined, h: MonthHelpers | null, owned = false,
): Promise<{ s: GameState; months: number; reason: string | null; key?: string; critical?: boolean }> {
  if (s.gameOver || cap <= 0) return { s, months: 0, reason: null };
  const stop = stopRule(s, parcels, seen);
  const cur = owned ? s : cloneState(s);
  for (let i = 1; i <= cap; i++) {
    await tickMonthWith(cur, parcels, bbls, adjacency, h);
    const fresh = stop(cur);
    if (fresh) return { s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical };
    if (cur.gameOver) return { s: cur, months: i, reason: null };
  }
  return { s: cur, months: cap, reason: null };
}

export async function advanceUntilAttentionAsync(
  s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number,
  yieldEvery = 1,
): Promise<{ s: GameState; months: number; reason: string | null; key?: string; critical?: boolean }> {
  if (s.gameOver || cap <= 0) return { s, months: 0, reason: null };
  const stop = stopRule(s, parcels);
  const cur = cloneState(s);
  for (let i = 1; i <= cap; i++) {
    tickMonth(cur, parcels, bbls, adjacency);
    const fresh = stop(cur);
    if (fresh) return { s: cur, months: i, reason: fresh.label, key: fresh.key, critical: fresh.critical };
    if (cur.gameOver) return { s: cur, months: i, reason: null };
    if (yieldEvery > 0 && i % yieldEvery === 0 && i < cap) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  return { s: cur, months: cap, reason: null };
}

/**
 * PROPERTY CASH FLOW / MONTH — deeds only.
 *
 * Ground rent on a leased fee is deed income (see `ownedMonthlyNoi`). Mortgages
 * on those deeds are deducted. Construction interest, the portfolio facility
 * and the revolver are firm capital costs and live in `portfolioMonthlyCF`.
 */
export function portfolioPropertyMonthlyCF(s: GameState, parcels: ParcelTable): number {
  let cf = 0;
  for (const h of Object.values(s.holdings)) {
    if (!resolveRec(parcels, s, h.bbl)) continue;
    cf += ownedMonthlyNoi(s, parcels, h) - (h.loan?.monthlyPmt ?? 0) - (h.mezz?.monthlyPmt ?? 0);
  }
  return cf;
}

/**
 * FIRM CASH FLOW / MONTH — property CF less construction interest, facility
 * and the revolver. The header annualises this. Name used to say "quarterly";
 * the tick has always been monthly.
 */
/**
 * THE OFFICE, BY THE MONTH: a fixed base plus ~30bps of gross asset value. The
 * one number `advanceMonth` charges as G&A and the top bar subtracts — see the
 * long note where the tick charges it.
 */
export function firmOverheadMonthly(s: GameState, parcels: ParcelTable): number {
  // Last month's GAV (stamped at the portfolioMark in the tick). Month-one /
  // old saves with no stamp fall back to a single mark.
  const gav = s.prevGav ?? portfolioMark(s, parcels).gav;
  // ~28bps of gross asset value a year at scale, over a small fixed base —
  // the one formula (types.ts firmOverheadAnnual) competitors are charged in
  // their own tick (rivals.ts), so the league table measures both sides one way.
  // ...plus its development managers, one per PROJECTS_PER_PM live
  // developments, at the same payroll a firm's team costs (step 7 PR 7.16,
  // devTeam.ts): one rulebook for the office and for the people who build.
  return Math.round(firmOverheadAnnual(s.econ.costIdx, gav) / 12) + devTeamCostMonthly(s, playerDevManagers(s));
}

export function portfolioMonthlyCF(s: GameState, parcels: ParcelTable): number {
  let cf = portfolioPropertyMonthlyCF(s, parcels);
  for (const d of Object.values(s.developments ?? {})) {
    cf -= (d.loanBalance * d.ratePct) / 100 / 12; // construction interest
  }
  // ...and the facility, which is one payment against many buildings and
  // therefore belongs to none of their rows. See engine/facility.ts.
  if (s.facility) cf -= s.facility.monthlyPmt;
  // THE LINE IS DEBT, AND ITS INTEREST IS DEBT SERVICE.
  //
  // This walked every mortgage and every construction facility and then
  // stopped, so the one borrowing that is easiest to run up and hardest to see
  // — the revolver — was the one piece of interest the headline cash flow
  // pretended did not exist. A player sitting on a drawn line was shown a
  // cash flow that could not be reconciled with the money leaving the account,
  // and the gap grew precisely as the line got fuller, which is exactly when
  // it matters. Same rate `tickCredit` charges, same monthly convention.
  if (s.loc && s.loc.balance > 0) cf -= (s.loc.balance * locRate(s)) / 100 / 12;
  return cf;
}

/** @deprecated Name lied — returns a monthly figure. Prefer `portfolioMonthlyCF`. */
export const portfolioQuarterlyCF = portfolioMonthlyCF;

/** @deprecated Name lied — the tick is monthly. Prefer `advanceMonth`. */
export const advanceQuarter = advanceMonth;

export function firstListings(s: GameState, parcels: ParcelTable, bbls: string[]): GameState {
  const next = cloneState(s);
  const step = (name: string, run: () => void) => { if (newGameStepHook.on) newGameStepHook.on(name, next, run); else run(); };
  step("migrateHolderIds", () => migrateHolderIds(next, parcels));
  // The register's mix of holder kinds, read at the opening's economy and
  // kept (owners.ts registerMix, step 8 8.23).
  step("registerMix", () => { next.registerMix ??= registerMix(next, parcels); });
  // The desks' minimum cheques are written for the buildings in THIS town.
  step("cityLoanScale", () => { next.loanScale = cityLoanScale(next, parcels); });
  // The street's firms and households, grown before the first listing is
  // written, so the tape discloses the tenants who are actually there.
  step("playerSpace", () => { next.econ.playerNow ??= playerSpace(next, parcels); });
  step("syncStreetRolls", () => syncStreetRolls(next, parcels, bbls));
  step("growOpeningHouseholds", () => growOpeningHouseholds(next, parcels));
  // THE CRANES AFTER THE HOUSEHOLDS (2026-12-02), and before the tape, so the
  // tape does not offer a lot with a frame on it. The opening's starts were
  // decided on the flats' rent the opening solved from the builders' cost,
  // before the households had found the rent they pay (6-25% under it in the
  // large towns, growOpeningHouseholds): every builder underwrote a rent that
  // was not there, and the large towns opened with 5-7% of their flats in the
  // air (US: ~3% in an ordinary year, ~5% at the 2023 peak) and 25-45
  // deliveries in the first year. Decided on the rent the households found,
  // the same pro formas start 0.5-2.6% (RENT_COLLAPSE_HANDOFF.md, round 3).
  step("seedOpeningPipeline", () => seedOpeningPipeline(next, parcels, bbls));
  // The street as it opens, builders and all: the base of its firm ceiling (rivals.ts firmCeiling).
  step("noteFirmLive0", () => noteFirmLive0(next));
  // THE FIRMS' BOOKS ARE MARKED BEFORE THE OPENING TAPE IS WRITTEN
  // (2026-11-20). A firm bids only inside its own leverage limit, struck on
  // the mark of its book (propmarket.ts bidRound: debt over `aum`), and its
  // corporate line is sized on the same marks (rivals.ts lineRoom). They
  // were first written by the first month's tick, so at the opening every
  // firm with a mortgage read as over its limit on a book worth nothing and
  // did not bid (see refreshListings, the annual review). The same mark the
  // first tick writes, written first.
  step("markOpeningBooks", () => {
    for (const r of next.rivals ?? []) {
      if (r.failedM !== undefined || !r.bbls?.length) continue;
      const mk = markRival(next, parcels, r);
      r.aum = Math.round(mk.aum); r.markNoi = mk.noiYr; r.markLand = mk.landV;
      // ...AND ITS OPENING PAPER IS PAPER ON THE BUILDING AS IT STANDS. The
      // opening mortgage was sized on the building's value before the street's
      // tenants were grown (rivals.ts initRivals: the house's own loan-to-value
      // of `v`); the mark above reads the tenants who are actually there. One
      // building, two values: a house handed an office building the rolls left
      // empty opened owing several times its mark (seed 12007: a firm at 3.9
      // times its book on day one, another at 1.14) — a book fabricated
      // insolvent, which initRivals says an opening book must not be. The
      // house's loan-to-value, on the mark: what it owes over that, it never
      // borrowed.
      let trimmed = false;
      for (const bbl of r.bbls) {
        const row = next.cityLoans?.[bbl];
        const v = mk.byBbl[bbl]?.v;
        if (!row || row.obligorId !== r.id || v === undefined) continue;
        const cap = Math.max(0, Math.round(v * r.targetLtv));
        if (row.balance <= cap) continue;
        if (cap > 0) { row.balance = cap; row.origValue = Math.round(v); } else delete next.cityLoans![bbl];
        trimmed = true;
      }
      if (trimmed) { loanBookTouched(); syncDebt(next, r); }
    }
    // ...and every firm staffed on its marked book, its founding team (rivals.ts ensureTeams, step 6.08)
  });
  step("ensureTeams", () => ensureTeams(next));
  // ...and the firms' own-book reviews that fell before the opening are on the tape (rivals.ts openingFirmReviews)
  step("openingFirmReviews", () => { openingFirmReviews(next, parcels); });
  step("refreshListingsOpening", () => refreshListings(next, parcels, bbls, true));
  // the opening is built in place like a month, and read like one after it
  forgetMonthViews(next);
  return next;
}

export type { ParcelRecord };

/**
 * THE OPENING'S FLATS ARE LET BY ITS HOUSEHOLDS (RENT_COLLAPSE_HANDOFF.md,
 * finding 4). The street's firms live twelve years before the game
 * (streetRolls.ts growOpeningStreet), so offices, shops and sheds open on the
 * rents their own leases signed. The flats did not: the household register
 * was first seeded in the game's first month, on the flats' rent the opening
 * solved from the builders' cost (market.ts, the opening q), and the island's
 * renters given whatever incomes made that rent 30% of their pay. The region's
 * other renters, drawn round the town's pay, could not replace them at it as
 * they moved out: in every large town the flats lost 15-26% of their rent in
 * the first year with no new supply and steady population (giant-3: 4.5% ->
 * 13.6% vacant, $20.5 -> $15.1).
 *
 * It was not that rent's level alone. The register opened on households no
 * month had touched: renters who had not yet bought at today's prices, renters
 * paying half their pay on savings that could not carry it, all deciding in
 * the first months what a settled town spreads over years. Measured, metro-0,
 * months 1-8: purchases 100 a month against ~30 settled, evictions 40-60
 * against ~15 — and the landlords, pricing on their own cards, cut 20% into
 * the vacancy that left.
 *
 * So the households live the last OPENING_FLAT_M months before the game too:
 * the firms open their books on the opening's jobs, the register follows the
 * flats and fills those jobs, and each block's landlord prices on its own
 * guest cards, as every month after. The rest of the economy is held still,
 * as it is for the street's history — the firms' heads and books too
 * (tickFirms after the first month, tickEconomy, economyToEngine):
 * kept, they moved the town's pay 20% in two years of a history that is
 * meant to stand still (metro-0: wage index 0.78 against 0.64), and the
 * flats' rents rode it. OPENING_FLAT_M is two of the flats' twelve-month
 * leases: every flat let on the first day was let in it, through the
 * landlord's screen, at a rent its landlord found. [D: the flats' own lease
 * term; not tuned.] Measured (tools/rent-collapse.mjs): the flats open
 * 6-25% under the solved rent (the most in the largest towns) and hold
 * there, where they lost 12-23% in the first eighteen months.
 */
const OPENING_FLAT_M = 24;
function growOpeningHouseholds(s: GameState, parcels: ParcelTable): void {
  const e = s.econ;
  if (!e.flatRolls) return;
  const m0 = s.month, em0 = e.m;
  const before = e.rentIdx.multifamily;
  try {
    for (let i = 0; i < OPENING_FLAT_M; i++) {
      s.month = m0 - OPENING_FLAT_M + i;
      e.m = s.month;
      tickStreetFlats(s, parcels);
      // the firms open their books once and their heads then stand: the
      // households fill the opening's jobs (a firm ticked each month grew
      // its heads 3% in a history that holds the town's jobs still, and the
      // books opened 28% short of hands in an industry: test/economy.mjs)
      const cur = s.economy?.cur;
      if (!cur) tickFirms(s);
      else s.economy!.cur = { ...cur, m: s.month };
      tickHouseholdRegister(s, parcels);
      forgetMonthViews(s);
    }
  } finally {
    s.month = m0;
    e.m = em0;
  }
  // What the flats signed before the game is history, not this month's comps
  // (as the street's: growOpeningStreet).
  e.deals = undefined;
  const r = s.households;
  if (r) r.flow = { movedOut: 0, movedIn: 0, evictions: 0, foreclosures: 0, spend: 0, income: 0 };
  // ...and the flats open on the rent their landlords found: every reference
  // the opening struck at the solved rent is struck again at it (the street's
  // commercial indices are restated the same way at the end of its history).
  const face = e.rentIdx.multifamily, eff = e.effRentIdx?.multifamily ?? face;
  for (const ref of [e.rentAnchor, e.rentExp]) if (ref) ref.multifamily = face;
  for (const ref of [e.effAnchor, e.inPlaceReal]) if (ref) ref.multifamily = eff;
  if (r) r.rent0 = eff;
  if (e.col0 !== undefined && e.priceLevel && before > 0) e.col0 = +(e.col0 + 0.33 * (face - before) / (RENT_BASE.multifamily * e.priceLevel)).toFixed(4);
  // ...on the occupancy the households left
  let occ = 0;
  for (const f of Object.values(e.flatRolls)) occ += f.occ;
  occ += e.playerNow?.occ?.multifamily ?? 0;
  const stock = e.stock?.multifamily ?? 0;
  if (stock > 0 && e.occupied && e.cityVac) {
    e.occupied.multifamily = Math.min(stock, occ);
    e.cityVac.multifamily = Math.max(0, 1 - e.occupied.multifamily / stock);
    if (e.pool) e.pool.multifamily = e.occupied.multifamily;
  }
}

/**
 * THE CITY'S STOCK BY VINTAGE, once a year: the sf-weighted mean year built
 * of every standing building, per use, with the deliveries on `s.built`
 * read over the static table. What the building score's competitiveness is
 * measured against — Class A is relative, and a new tower next door moves
 * everybody else down. BUILD_CLASS_PLAN.md.
 */
export function stampStockVintage(s: GameState, parcels: ParcelTable) {
  const sum: Partial<Record<BuiltClass, number>> = {}, w: Partial<Record<BuiltClass, number>> = {};
  for (const bbl in parcels) {
    const r = (s.built?.[bbl] as { class?: string; bldgArea?: number; yearBuilt?: number } | undefined) ?? parcels[bbl];
    if (!r || r.class === "land" || !r.bldgArea || !r.yearBuilt) continue;
    const c = r.class as BuiltClass;
    sum[c] = (sum[c] ?? 0) + r.yearBuilt * r.bldgArea;
    w[c] = (w[c] ?? 0) + r.bldgArea;
  }
  const out: Partial<Record<BuiltClass, number>> = {};
  for (const c in w) out[c as BuiltClass] = +((sum[c as BuiltClass] ?? 0) / (w[c as BuiltClass] || 1)).toFixed(1);
  s.stockVintage = out;
}

/** A FORECLOSURE WAVE IS NEWS (2026-10-15): a quarter in which the desks take back a run of buildings is said once (the month's step, sim.ts). Mutates `s`. */
export function distressWaveNews(s: GameState): void {
  monthMark(s, "ts");
  if (s.month % 3 === 0) {
    const q3 = distressTally(s, 3);
    const quiet = s.month - (s.distressWaveM ?? -999) >= 12;
    if (q3.defaults >= 5 && quiet) {
      s.distressWaveM = s.month;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `A foreclosure wave: ${q3.defaults} buildings went back to their lenders this quarter`
          + `${q3.firms ? `, ${q3.firms} firm${q3.firms === 1 ? "" : "s"} went under` : ""}${q3.banks ? ` and ${q3.banks} bank${q3.banks === 1 ? "" : "s"} closed` : ""}.`
          + ` Receiver sales ahead; see the distress board.`,
      });
    }
  }
  monthMark(s, "rs");
}

/**
 * THE PLAYER'S TENANTS ARE THE CITY'S TENANTS (2026-10-14). The city's
 * occupied space is one finite pool of space users per class, and the
 * player's buildings are part of the stock it fills — but the player's
 * tenants lived in a second ledger: a signing only dented the looking pool,
 * the dent refilled in six to nine months, and after two years the player's
 * leasing sat ON TOP of the city's occupancy instead of being taken from it.
 * Measured: 138k sf of office signed by the player took 9.6k sf from the
 * street; flats, pre-lets and build-to-suit anchors took nothing at all; and
 * the city model went on counting the player's empty floors as let at the
 * market rate. So each month the player's actual occupied space by class —
 * named suites, and the flats' occupancy — is counted here, and tickEcon
 * moves the city total by its change and keeps the street out of the
 * player's empty floors. A tenant who signs with the player is one the
 * street does not get; one who leaves is a searcher again.
 */
export function playerSpace(s: GameState, parcels: ParcelTable): NonNullable<GameState["econ"]["playerNow"]> {
  const occ: Record<BuiltClass, number> = { office: 0, retail: 0, multifamily: 0, industrial: 0 };
  const sf: Record<BuiltClass, number> = { office: 0, retail: 0, multifamily: 0, industrial: 0 };
  // ...and by quality score (TENANT_TIERS_PLAN.md), so the tenants moving up
  // or down the scale see the street's empty floors and yours together.
  const z = () => ({ sf: new Array(N_BANDS).fill(0) as number[], occ: new Array(N_BANDS).fill(0) as number[] });
  const band: Record<BuiltClass, { sf: number[]; occ: number[] }> = { office: z(), retail: z(), multifamily: z(), industrial: z() };
  for (const h of Object.values(s.holdings)) {
    if (s.developments[h.bbl]) continue;
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec || !(rec.bldgArea > 0)) continue;
    const bOf = (k: BuiltClass) => Math.min(N_BANDS - 1, Math.floor(overallScore(rec, s.econ, k, h.condIdx) / 10));
    for (const k of ["office", "retail", "multifamily", "industrial"] as BuiltClass[]) {
      const r = useRentableSf(rec, k);
      if (!(r > 0)) continue;
      const bi = bOf(k);
      sf[k] += r; band[k].sf[bi] += r;
      if (k === "multifamily") { const o = r * Math.max(0, Math.min(1, h.occ ?? 0)); occ[k] += o; band[k].occ[bi] += o; }
    }
    for (const t of h.tenants) {
      const k = (t.use ?? rec.class) as BuiltClass;
      if (k === "multifamily" || !(k in occ)) continue;
      occ[k] += Math.max(0, t.sf); band[k].occ[bOf(k)] += Math.max(0, t.sf);
    }
  }
  return { occ, sf, band };
}
