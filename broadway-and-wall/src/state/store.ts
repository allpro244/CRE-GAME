import { useNext } from "@/ui/next/nextStore";
import { startTransition } from "react";
import { recapBuyout } from "@/engine/recap";
import { cancelRaise, closeRaiseNow } from "@/engine/raise";
import { create, type StateCreator } from "zustand";
import type { Adjacency, DataManifest, ParcelTable } from "@/data/types";
import type { GameState, Contract, DevUse, UseMix, BuiltClass, BtsCommitment, DevDraft, SaleInstructions, BuildingDesign } from "@/engine/types";
import { attentionItems, portfolioMonthlyCF, hangUpOnCall, monthCashBit, MILESTONES, restoreCuts } from "@/engine/sim";
import { deliveriesThisMonth, cityDeliveriesThisMonth } from "@/engine/cycleDigest";
import { deliveryWorthCeremony } from "@/engine/deliveryNotice";
import { monthLabel, START_YEAR } from "@/engine/types";
import { routeAttention } from "@/ui/attentionRoute";
import { openViewOn } from "@/ui/deskView";
import { buyListing, buyOffMarket, submitBlindBid, approachOwner, counterOffMarket, listForSale, delist, acceptSaleOffer, declineSaleOffer, setSaleInstructions, counterSale, counterBid, repriceListing, startRenovation,  setBroker, setBrokerAll, assembleLots, offerGroundLease, pullGroundOffer, bestAndFinal, acceptBid, type BuyProduct } from "@/engine/actions";
import { negotiate, acceptCounter, walkAway, closeDeal } from "@/engine/acquire";
import {
  respondLOI, answerAsk, buildSpecSuites, blendExtend, buyOutTenants, setLeasingHold, setMinLeaseSf, setMinLeaseSfAll, setAutoLease, setAutoTiCap, setAutoConcessions, setAutoRentFloor, workLeasingDesk,
  patchPlanRow, setPlanAuthority as writePlanAuthority, patchPlanOptions, setPrincipalSigns as writePrincipalSigns, clearTrayAgainstPlan, type LOIAction,
} from "@/engine/leasing";
import { cureWorkout, requestForbearance, deedInLieu, serviceWorkout } from "@/engine/workout";
import { fileTaxAppeal } from "@/engine/tax";
import { buyNote, modifyNote, fileOnNote, sellNote, discountedPayoff } from "@/engine/notes";
import {
  fundPrivateAsk, declinePrivateAsk,
  acceptPrivateBorrowQuote, declinePrivateBorrowQuote,
} from "@/engine/privateCredit";
import { registerAuctionBids } from "@/engine/auction";
import { listPortfolio, repricePortfolio, counterPortfolio, acceptPortfolioBid, delistPortfolio } from "@/engine/portfolio";
import { buyPortfolio, offerStreetBook, acceptStreetBook } from "@/engine/portfoliosale";
import { offerTakePrivate } from "@/engine/takeprivate";
import { fileVariance } from "@/engine/zoning";
import { refinance, buyRateCap, payOffLoan, paydownLoan, placeMezz } from "@/engine/debt";
import { sellLandLeaseBack, buyLandBack } from "@/engine/leasehold";
import { sellStake, buyOutPartner, fundTakesSiteShare } from "@/engine/jv";
import { drawLoc, repayLoc } from "@/engine/credit";
import { openFacility, refinanceFacility, repayFacility, releaseFromFacility } from "@/engine/facility";
import { raiseFund, callFundCapital, distributeFund, fundSplitOf } from "@/engine/fund";
import { clearBuildToSuit, proposeBuildToSuit, startAdaptiveReuse, startDevelopment, startProgram, setStance, setOps, setOpsPolicy, demolish } from "@/engine/dev";
import { netWorth, resolveRec, ownedHoldingValue } from "@/engine/value";
import { usd as usdShort, usdSigned } from "@/ui/format";
import { periodRecap, firmTier, yearReview } from "@/engine/standing";
import { generateFirmName } from "@/engine/firm";
import { newGoal, goalVerdict, type GoalId } from "@/engine/goals";
import type { GameSetup } from "@/engine/setup";
import { loadGame, saveGame, listSaves, deleteSave, clearAllSaves, prepareSaveForResume, type SaveMeta } from "@/engine/save";
import { autosaveEvery } from "@/state/autosave";
import { currentCity, currentSeed, setSeed, rerollCity, setCity, currentSize, setSize, currentDev, setDev, currentCash0, setCash0 } from "@/state/city";
import { cityList, CITY_PLAN, REGION, platTractLots, platTractDesign, platDesignLL, designSummary, type GeneratedCity } from "@/citygen/index.mjs";
import { designRecipe, designAt, tractYield, fileDesignedRezoning as fileDesignedRezoningE, startDesignedPlat } from "@/engine/platdesign";
import type { PlatDesign } from "@/engine/types";
import { lotBbl, fileEntitlement, startPlat, isIndustrialLot } from "@/engine/landdev";
import { roadFeatures } from "@/engine/roads";
import { siteGeometry, applySplitFeatures } from "@/engine/lotsplitGeom";
import { acceptLotOffer, declineLotOffer, listLotsToBuilders, delistLots as delistPlatLots } from "@/engine/homes";
import { cutTownOffThread } from "@/state/townClient";
import type { TownRequest } from "@/state/townWorker";
import { monthOffThread, primeAhead, spanOffThread } from "@/state/simClient";

export type DesignCamOp = "left" | "right" | "up" | "down" | "in" | "out" | "reset";
export type Lens = "none" | "land" | "demand" | "owners" | "zoning" | "leases" | "vacancy" | "pencils" | "listings";
/** Map emphasis filter — dims non-matching massing; never hides the city. */
export type MapFilter = "all" | "owned" | "construction" | "firm";
export type GraphicsQuality = "low" | "medium" | "high" | "max" | "extreme";
/** A scheme being designed: drawn finished, on its lot, in the 3D city. */
export interface DesignPreview {
  bbl: string; use: DevUse; floors: number; cov: number; design: BuildingDesign;
  /** what the engine will record at delivery: the class the mix makes it, ground-floor trade, the year it completes */
  cls?: string; shops?: boolean; year?: number;
}
/** The desks on a property's full page. Mirrors ui/panels/shared PropTab. */
export type PropertyTab = "summary" | "leasing" | "money" | "ops" | "deal" | "build" | "history";

export type Page = "none" | "portfolio" | "deals" | "market" | "buildings" | "players" | "economy" | "books" | "news" | "leasing" | "debt" | "investors" | "property" | "saves" | "notes" | "settings" | "primer" | "firm" | "rankings" | "banks" | "industries" | "land" | "brokers";

/**
 * WHERE THE APP IS, and the reason this type exists at all.
 *
 * There was no start screen: mount generated a town and the player was in it
 * before they had chosen anything. `boot` is the IndexedDB read that finds out
 * whether there is a campaign to come back to, `menu` is the start screen,
 * `generating` is the half-second to a second and a half `makeCity` spends
 * holding the main thread, and only `playing` means a city and a game exist.
 */
export type Phase = "boot" | "menu" | "generating" | "playing";

/**
 * The campaign the start screen offers to continue — the newest autosave or
 * named snapshot. The save carries island/seed/size/build-out so Continue rebuilds
 * the right town even when this browser last chose a different one.
 */
export interface Resume {
  slot: string;
  island: string;
  seed: number;
  size: string;
  dev: string;
  month: number;
  cash: number;
  savedAt: number;
}

interface AppState {
  parcels: ParcelTable | null;
  bbls: string[];
  adjacency: Adjacency | null;
  manifest: DataManifest | null;
  /** The town this run is played on, generated from (island, seed). */
  city: GeneratedCity | null;
  game: GameState | null;
  selectedBBL: string | null;
  hoveredBBL: string | null;
  // A standing request to put the camera on a parcel. The counter is what makes
  // it fire — asking twice for the same building has to move the map twice, and
  // a bare bbl compares equal to itself.
  flyTo: { bbl: string; n: number } | null;
  /**
   * Fit the camera to the player's book. Counter-fired like `flyTo` so repeat
   * clicks still move the map.
   */
  fitBook: number;
  lens: Lens;
  mapFilter: MapFilter;
  setMapFilter: (f: MapFilter) => void;
  page: Page;
  /**
   * WHERE YOU WERE, so a detour is not a loss of place.
   *
   * Going to draw on the line, check a comp, or read the debt book in the
   * middle of a decision used to cost the player their spot: they came back
   * to the map and had to find the building again. This is the trail of
   * (page, deed) they can walk back up. View state only — which room you
   * were standing in is not a fact about the campaign, so it is never saved.
   *
   * Capped, and it never records standing still: only a move that actually
   * changes the room or the deed pushes a step.
   */
  navBack: { page: Page; bbl: string | null }[];
  /** Step back to the previous room and deed. No-op with nowhere to go. */
  goBack: () => void;
  /** `attnKey`: an attentionItems key — clicking the toast opens it via openAttention. */
  toast: { text: string; kind: "ok" | "err" | "critical"; at: number; attnKey?: string; yearReview?: boolean } | null;
  /** Command palette (Cmd/Ctrl-K). View flag only — never part of the save. */
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  /**
   * Docket items the player pushed to later, keyed by item key → game month
   * they come back. Session-scoped view state: a snooze is "not this sitting",
   * not a fact about the campaign, so it does not persist.
   */
  docketSnooze: Record<string, number>;
  snoozeDocket: (key: string, untilMonth: number) => void;
  /**
   * Attention keys the player has already been shown on a card and put off
   * ("Not now" on a tenant's letter). Play / Yr / Skip do not stop a second
   * time for them at their deadline — see `stopRule`. Session-scoped, like
   * the snoozes.
   */
  cardSeen: string[];
  markCardSeen: (key: string) => void;
  /**
   * The July docket, opened deliberately rather than thrown at you. Purely a
   * view flag — it is not part of the save, because whether a panel happens to
   * be open is not a fact about the campaign.
   */
  auctionOpen: boolean;
  fps: number;
  /** How long the last month took, start to on-screen, ms (the performance panel). */
  lastMonthMs: number;
  loadError: string | null;
  /** boot → menu → generating → playing. See Phase. */
  phase: Phase;
  /** The campaign the start screen can go back to, or null if there is none. */
  resume: Resume | null;
  /** The town being generated right now, so the screen can say what it is doing. */
  building: string | null;
  setData: (d: { parcels: ParcelTable; adjacency: Adjacency; manifest: DataManifest; city?: GeneratedCity }) => void;
  /** Select it; from anywhere but the map itself the camera goes there too (owner). */
  select: (bbl: string | null, fromMap?: boolean) => void;
  hover: (bbl: string | null) => void;
  /** Select it AND take the camera there. */
  focus: (bbl: string, closePanel?: boolean) => void;
  /** Route an attentionItems key to the right desk / parcel. */
  openAttention: (key: string) => void;
  /** Prior game snapshot for cycle digest deltas (UI only, not saved). */
  prevForDigest: GameState | null;
  /** Non-blocking delivery ceremony payload. */
  deliveryCeremony: {
    bbl: string; address: string; use: string; sf: number; value?: number; rival?: boolean;
    /** Your own delivery: the all-in basis the holding now carries, and the lease-up read. */
    basis?: number; monthsToLet?: number | null; letPct?: number;
  } | null;
  dismissDeliveryCeremony: () => void;
  /** The year whose review card is up, if any (UI only). See standing.ts. */
  yearReviewY: number | null;
  /** The year card is drawn only when asked for — a December no longer stops the clock. */
  yearReviewOpen: boolean;
  openYearReview: () => void;
  dismissYearReview: () => void;
  /** Milestones reached in the last advance, for the banner (UI only). */
  milestoneFlash: string[] | null;
  /** The run's goal was just met or missed (UI only). */
  goalCard: "done" | "failed" | null;
  /** A sale just closed — the index into game.exits, and the cash it put in the account (UI only). */
  exitCard: { i: number; cash?: number } | null;
  dismissExitCard: () => void;
  setAuctionOpen: (v: boolean) => void;
  setLens: (l: Lens) => void;
  /**
   * Open a desk. `jump` names a section on that page ("Loan by loan") — the
   * page's section rail scrolls to it once the room has painted, then clears
   * it. View state only, like `page` itself.
   */
  setPage: (p: Page, jump?: string) => void;
  /** The section a desk should scroll to on open, or null. Consumed by the page rail. */
  pageJump: string | null;
  /**
   * WHICH TAB THE PROPERTY PAGE SHOULD OPEN ON. The map card asks for the
   * build desk or the money desk by name; the page reads this once, lands on
   * that tab and clears it, so the next open of a different deed starts at
   * the overview as before.
   */
  propertyTab: PropertyTab | null;
  /** Select a deed and open its full page on the named desk. */
  openProperty: (bbl: string, tab: PropertyTab) => void;
  setFps: (fps: number) => void;
  setLoadError: (e: string) => void;
  /** One month. `quiet` skips the month-close toast — continuous play would stack twelve of them a minute. */
  /** Close one month. Resolves once the new month is on the store. */
  advance: (opts?: { quiet?: boolean }) => Promise<void>;
  /** Continuous play: 0 off, 1 about a month a second, 2 fast. Pauses itself on anything Yr would stop on. */
  autoplay: 0 | 1 | 2;
  setAutoplay: (v: 0 | 1 | 2) => void;
  /**
   * THE LAST AUTOSAVE, as the top bar reports it: the game month of the last
   * write to `auto` that completed, and the error of the last one that did
   * not (null once a later write lands). A failed write used to vanish into a
   * `catch {}` and the player found out on reload (playtest 2026-12-07).
   */
  autosave: { month: number | null; err: string | null };
  /** Standing acquisition criteria: what a broker's first look must match to stop the clock. */
  setBuyBox: (b: import("@/engine/buybox").BuyBox | undefined) => void;
  /** Take on a new goal mid-run; a decided one moves to the record. */
  setGoal: (id: GoalId) => void;
  /** Star / unstar a building to follow: the docket says when it lists. */
  toggleWatch: (bbl: string) => void;
  advanceYear: () => void;
  advanceUntil: () => void;
  /** True while Year / Skip is ticking months — advance buttons disable. */
  advancing: boolean;
  /**
   * True while any month (one, a year, a skip) is out in the sim worker.
   * Until it lands, nothing may change the campaign: see holdWhileTicking.
   */
  ticking: boolean;
  counterOff: (bbl: string, px?: number) => void;
  buy: (bbl: string, product: BuyProduct, lev?: number, bid?: number) => void;
  buyOff: (bbl: string, product: BuyProduct, lev?: number, bid?: number) => void;
  /** Blind off-market bid — a number only; financing comes after they take it. */
  bidBlind: (bbl: string, bid: number) => void;
  approach: (bbl: string) => void;
  respondLoi: (id: number, action: LOIAction, fund?: boolean, counter?: { rentPsf?: number; tiPsf?: number; freeM?: number; bumpPct?: number; termM?: number; bestFinal?: boolean }) => { ok: boolean; msg: string };
  /** Run every letter on your desk against your own terms in one pass. */
  clearTray: (skip?: number[]) => void;
  /** Answer a tenant's mid-lease relief letter. */
  answerAsk: (id: number, action: "grant" | "decline") => void;
  /**
   * THE MASTER SWITCH FOR POP-UP CARDS. Every decision the cards carry also
   * lives on a page (letters on the Deals desk, offers on the portfolio, the docket
   * on Marketplace), so turning the cards off loses nothing but the
   * interruption — which is the point when you are simulating twenty years.
   * UI preference, not save state: it persists in localStorage, not the file.
   */
  popupsOff: boolean;
  setPopupsOff: (v: boolean) => void;
  /** The hover card on the map (a building's numbers under the pointer). A browser preference, on by default. */
  hoverCard: boolean;
  setHoverCard: (v: boolean) => void;
  /** The gold mark on the buildings you own (roof gilt, parapet and pin): on unless switched off on the map's bar. */
  ownedMark: boolean;
  setOwnedMark: (v: boolean) => void;
  /**
   * The region map's edge (Settings -> Display). Off (the default) the map is the window it always was, the
   * sea at its edge. On, the country round it is drawn: farms, quarries, the airport, the yards. Looks only.
   */
  regionCountry: boolean;
  setRegionCountry: (v: boolean) => void;
  /** The city's look (Settings -> Display): a toy diorama or the classic grade. Looks only. */
  diorama: boolean;
  setDiorama: (v: boolean) => void;
  /**
   * SILENCE EVERYTHING, INCLUDING THE FAILURES.
   *
   * `popupsOff` covers the DECISION cards. This covers the alert cards on top
   * of them — a bank going down, a swan, a book taken back — which were exempt
   * because they had no page to live on. They do now: `raiseAlert` files every
   * one of them in the news feed as it fires, so this loses the interruption
   * and not the event. Off by default: a player who has not asked for silence
   * should still be stopped by a bank failure.
   * UI preference, not save state.
   */
  alertsOff: boolean;
  setAlertsOff: (v: boolean) => void;
  /**
   * ONE KIND AT A TIME (owner, Oct 2026). Rather than silence every card
   * because one kind is tedious, a card can be told "don't stop me for these":
   * that kind passes as a line in the toast lane and in the news. A swan can
   * never be muted. Cleared with the master switch at every new game.
   */
  mutedAlerts: string[];
  muteAlertKind: (kind: string, on: boolean) => void;
  /**
   * THE FRAME COUNTER IS A QA INSTRUMENT AND IT WAS ALWAYS ON SCREEN.
   * It sat in the top-right corner of a shipped game reading "4 fps" at people
   * who had not asked. Off by default now, with a switch in Settings for when
   * somebody actually wants it. UI preference, not save state.
   */
  fpsOn: boolean;
  setFpsOn: (v: boolean) => void;
  /**
   * PREFER SMOOTHER FRAMES ON WEAK GPUS.
   * Off by default: a capable machine keeps native pixel density and 4× MSAA,
   * same as before this dial existed. On, it caps DPR, drops MSAA to 2×, and
   * reuses the harbour reflection a frame more often. Skyline, facades,
   * economy and sim depth are untouched — fill-rate only. UI preference, not
   * save state.
   */
  preferFps: boolean;
  /** Graphics quality (Settings -> Display). preferFps is derived: anything below High. */
  graphics: GraphicsQuality;
  setGraphics: (q: GraphicsQuality) => void;
  setPreferFps: (v: boolean) => void;
  /**
   * The real-geometry city renderer (map/real/RealCity.ts) instead of the
   * classic shader-facade one. A preview, off by default; a preference of
   * this browser, not save state. Flipping it rebuilds the map view.
   */
  /**
   * Map-only mode — hide firm page sheets so the skyline is the desk.
   * HUD, inbox, digest and decision cards stay. UI preference, not save state.
   */
  mapOnly: boolean;
  setMapOnly: (v: boolean) => void;
  /**
   * Photo frame — hide chrome for a clean skyline still. Escape or P exits.
   * UI preference only; not saved with the campaign.
   */
  photoFrame: boolean;
  setPhotoFrame: (v: boolean) => void;
  /** Request MapView to fit the holdings bounding box. */
  showBookOnMap: () => void;
  /** The competitor the map is showing on its own (mapFilter "firm"). */
  mapFirm?: string;
  /** Close the desk and show one competitor's buildings on the map, everything else dimmed. */
  showFirmOnMap: (id: string) => void;
  /** The rival whose own page the Players view is showing (null: the list). */
  firmFocus: string | null;
  openFirm: (id: string | null) => void;
  /** The business (a tenant's firm id, economy.ts) whose books sheet is open over the page; null: closed. */
  bizFocus: number | null;
  openBiz: (fid: number | null) => void;
  /** The industry the Markets → Industries view is showing its supply chain for. */
  industryFocus: string | null;
  openIndustry: (id: string | null) => void;
  /**
   * MARK THE OLDEST INTERRUPTION READ.
   *
   * The engine pushes onto `game.alerts` and the UI drains it one at a time —
   * the whole of the contract, from this side. It is a `shift`, not a filter by
   * id, because the modal shows the oldest and there is exactly one on screen:
   * anything cleverer would be a second opinion about which alert the player is
   * looking at, and the two could disagree.
   *
   * It goes through the store rather than `useStore.setState` at the call site
   * because dismissing has to STICK — an alert read and then reloaded past is a
   * bank failure the player is never told about again.
   */
  dismissAlert: () => void;
  /**
   * HANG UP ON ONE OFF-MARKET FILE. See `hangUpOnCall` in engine/sim.ts for
   * what it does to the record and, more to the point, what it refuses to do.
   */
  hangUpCall: (bbl: string) => void;
  refi: (bbl: string, product: string, lev?: number) => void;
  /** Cordage mezz behind a bank senior — Phase C private-credit stack. */
  placeMezz: (bbl: string) => void;
  /** Retire a mortgage with cash (and the line if needed) — balance + prepay penalty. */
  payOffLoan: (bbl: string) => void;
  paydownLoan: (bbl: string, amount: number) => void;
  sellLandLeaseBack: (bbl: string) => void;
  sellStake: (bbl: string, share: number) => void;
  buyOutPartner: (bbl: string) => void;
  buyLandBack: (bbl: string) => void;
  recapBuyout: (bbl: string) => void;
  cancelRaise: (bbl: string) => void;
  closeRaiseNow: (bbl: string) => void;
  develop: (bbl: string, use: DevUse, floors: number, coverage: number, contract: Contract, ltcWanted?: number, custom?: { mix?: UseMix; suites?: Partial<Record<BuiltClass, number>>; bts?: BtsCommitment; groundRetail?: "auto" | "on" | "off"; design?: BuildingDesign; takeout?: "float" | "cap" | "fixed"; syndicate?: { outside: number }; product?: import("@/engine/products").ProductKey }, lender?: string, spec?: number) => void;
  /** The scheme on the Build desk, drawn on its lot in the 3D city while you design it. */
  designPreview: DesignPreview | null;
  /** The landmark forms the previewed lot can hold, as the 3D city drew it (null until it has). */
  designSigFits: string[] | null;
  setDesignPreview: (p: DesignPreview | null) => void;
  /** Stepped out of the Build desk to look at the scheme on the map (DesignPeekBar). */
  designPeek: boolean;
  setDesignPeek: (v: boolean) => void;
  /** A camera move for the scheme viewer: orbit, tilt, zoom or reset around the lot (MapView carries it out). */
  designCam: { op: DesignCamOp; n: number } | null;
  designCamGo: (op: DesignCamOp) => void;
  /** Turntable: the camera circles the scheme until stopped. */
  designSpin: boolean;
  /** Designing on the map: a drag turns the camera round the scheme (true) or pans the map (false). */
  designOrbit: boolean;
  setDesignOrbit: (v: boolean) => void;
  setDesignSpin: (v: boolean) => void;
  /** Persist an in-progress development scheme so leaving the lot does not wipe it. Pass null to clear. */
  setDevDraft: (bbl: string, draft: Partial<DevDraft> | null) => void;
  proposeBts: (bbl: string, use: DevUse, floors: number, coverage: number, termY?: number) => void;
  clearBts: (bbl: string) => void;
  convertUse: (bbl: string, target: "multifamily" | "mixed", mix?: UseMix) => void;
  offer: (bbl: string, price: number, finalOffer?: boolean) => void;
  closeDeal: (bbl: string, product: string, lev: number) => void;
  acceptCounter: (bbl: string) => void;
  walkAway: (bbl: string) => void;
  raze: (bbl: string) => void;
  program: (bbl: string, id: string) => void;
  stance: (bbl: string, v: number, use?: BuiltClass) => void;
  ops: (bbl: string, v: { service?: -1 | 0 | 1; plan?: 0 | 1 | 2 }) => void;
  opsPolicy: (v: { service: -1 | 0 | 1; plan: 0 | 1 | 2; stance?: number }) => void;
  brokerAll: (on: boolean) => void;
  listSale: (bbl: string, ask: number, mode?: "quiet" | "marketed", instructions?: SaleInstructions) => void;
  /** Standing instructions to the listing broker; null withdraws them. */
  setSaleInstructions: (bbl: string, instructions: SaleInstructions | null) => void;
  runBestAndFinal: (bbl: string) => void;
  /** `name`: the bidder the screen showed — taken even if the list re-ranked under the click. */
  takeBid: (bbl: string, index: number, name?: string) => void;
  applyVariance: (bbl: string, targetFar?: number) => void;
  /** Region map: ask the board to rezone a farm tract you own for lots of `lotSf` (engine/landdev.ts). */
  fileRezoning: (bbl: string, lotSf: number) => void;
  /** Region map: build the streets on a rezoned tract and cut it into lots. */
  buildPlat: (bbl: string) => void;
  /** Region map, the design desk (engine/platdesign.ts): file the rezoning with a drawn plat; build its streets, with `lev` of the A&D loan the desk offers. */
  fileDesignedRezoning: (bbl: string, design: PlatDesign) => void;
  buildDesignedPlat: (bbl: string, design: PlatDesign, lev: number) => void;
  /** Region map, Phase 3 (engine/homes.ts): list your lots on the plat `parent` to the homebuilders at `askPsf`, as a takedown or whole. */
  listLots: (parent: string, askPsf: number, bulk: boolean) => void;
  delistLots: (parent: string) => void;
  /** Take, or turn down, a homebuilder's offer for your lots on a plat. */
  takeLotOffer: (parent: string) => void;
  refuseLotOffer: (parent: string) => void;
  appealTax: (bbl: string) => void;
  prebuild: (bbl: string, use: string, sf: number) => void;
  extendLease: (bbl: string, idx: number) => void;
  cureDefault: (bbl: string) => void;
  serviceWorkout: (bbl: string, on: boolean) => void;
  sellPortfolio: (bbls: string[], ask: number) => void;
  repricePortfolioSale: (ask: number) => void;
  counterPortfolioBid: (price: number) => void;
  acceptPortfolio: (exchange?: boolean) => void;
  pullPortfolio: () => void;
  askForbearance: (bbl: string) => void;
  takeNote: (id: string) => void;
  restructureNote: (id: string) => void;
  fileNote: (id: string) => void;
  offloadNote: (id: string) => void;
  fundPrivateAsk: (id: string) => void;
  declinePrivateAsk: (id: string) => void;
  acceptPrivateBorrowQuote: (id: string) => void;
  declinePrivateBorrowQuote: (id: string) => void;
  /** Buy a street / REO book off Marketplace — see engine/portfoliosale.buyPortfolio. */
  buyStreetBook: (id: string) => void;
  /** Name a price on a street / REO book. At or above reservation, it closes. */
  offerStreetBook: (id: string, price: number) => void;
  /** Take the receiver's last number. */
  acceptStreetBook: (id: string) => void;
  /** Offer for a whole rival firm — see engine/takeprivate.offerTakePrivate. */
  takePrivate: (firmId: string, price: number, financing: "cash" | "debt") => void;
  bidAuction: (bids: Record<string, number>) => void;
  payOffAtDiscount: (bbl: string) => void;
  handBackKeys: (bbl: string) => void;
  buyOutLeases: (bbl: string) => void;
  holdLeasing: (bbl: string, on: boolean) => void;
  /** Auto-lease: the deed answers its own letters by its rent stance. A list sets many at once. */
  autoLease: (bbl: string | string[], on: boolean) => void;
  /** Auto-lease fit-out cap, today's $/sf per lease year; undefined lifts it. */
  autoTiCap: (bbl: string, psfYr: number | undefined) => void;
  autoConcessions: (c: import("@/engine/types").AutoConcessions) => void;
  /** Auto-lease never signs under market rent, firm-wide. */
  autoRentFloor: (on: boolean) => void;
  /** Buildings you buy from here close on auto-lease (on) or off it. */
  autoLeaseNew: (on: boolean) => void;
  setNoUnsolicited: (on: boolean) => void;
  /** Covenant cures: true = the firm pays a broken covenant down out of cash by itself (the default); false = it asks nothing and pays nothing, you decide. */
  setAutoCure: (on: boolean) => void;
  /** The smallest new tenancy you will sign at this deed; 0 clears it. */
  minLease: (bbl: string, sf: number) => void;
  /** The same minimum new lease on every building, and the house default for new ones. */
  minLeaseAll: (sf: number) => void;
  /** Bank with this desk: the operating account moves there (free; deposits are not a loan). */
  setDepositBank: (id: string) => void;
  /** Cash management: sweep idle cash into Treasury bills, and the operating balance kept at the bank. */
  setCashMgmt: (p: { sweep?: boolean; keep?: number }) => void;
  setDebtPolicy: (p: { rollMaxJumpBp?: number }) => void;
  /** Fold contiguous owned lots into one site; `payoff` retires the loans on them at the filing. */
  assemble: (bbls: string[], opts?: { payoff?: boolean }) => void;
  groundLease: (bbl: string, years: number, review?: import("@/engine/types").GroundReview) => void;
  pullGroundOffer: (bbl: string) => void;
  delistSale: (bbl: string) => void;
  acceptOffer: (bbl: string, exchange?: boolean) => void;
  declineOffer: (bbl: string) => void;
  counterSale: (bbl: string, price: number) => void;
  counterBid: (bbl: string, index: number, price: number) => void;
  reprice: (bbl: string, ask: number) => void;
  renovate: (bbl: string) => void;
  broker: (bbl: string, on: boolean) => void;
  rateCap: (bbl: string) => void;
  setAgent: (on: boolean) => void;
  setRenewalMgmt: (on: boolean) => void;
  /** Auto-sign at or above this share of market (net effective). */
  /**
   * Signing authority by size: the desk may sign a letter this big or smaller,
   * anything larger comes to you. 0 clears the limit.
   */
  setDeskMaxSf: (sf: number) => void;
  /** Take the pen back entirely — no delegation signs anything. */
  setSignOwnAll: (on: boolean) => void;
  setPlanRow: (key: import("@/engine/types").BuiltClass | { bbl: string }, patch: Partial<import("@/engine/types").PlanRow>) => void;
  setPlanAuthority: (n: number) => void;
  /** Sheet-wide options: revolver authority for fit-out, tour rule. */
  setPlanOptions: (patch: Partial<Pick<import("@/engine/types").LeasingPlan, "lineForFitOut" | "tourRule" | "reliefRule">>) => void;
  /** "I sign here" on one building. */
  setPrincipalSigns: (bbl: string, on: boolean) => void;
  setLoiFocus: (id: number | null) => void;
  loiFocusId: number | null;
  /** Paper a cross-collateralised facility over a pool of buildings. */
  openFacility: (bbls: string[], productId: string, lev: number) => void;
  /** Pay the facility down out of cash. */
  /** Re-quote the pool at today's rates and values and pay off the old paper. */
  refiFacility: (productId: string, lev?: number) => void;
  repayFacility: (amount: number, useLine?: boolean) => void;
  /** Buy one deed back out of the pool at the release price. */
  releaseFacility: (bbl: string) => void;
  /** Close a player fund vintage (earned — never a menu size). */
  raiseFund: () => void;
  callFundCapital: (amount: number) => void;
  distributeFund: (amount: number) => void;
  /** When true, purchases draw equity from the live fund in its invest period. */
  /** The fund's share of the next purchase's equity, 0-1 (fund.ts fundSplitOf). */
  setFundSplit: (split: number) => void;
  drawCredit: (amt: number) => void;
  repayCredit: (amt: number) => void;
  /** Cut a brand new town on this island at this size and build-out, and play it. */
  startRun: (island: string, size: string, dev: string, cash0?: number, setup?: Partial<GameSetup>, seed?: number) => Promise<void>;
  /** Rebuild the town in a named save and pick the campaign back up. */
  continueRun: () => Promise<void>;
  /** From the start menu: open a named save, rebuilding its town (the Continue path, for any slot). */
  openSlot: (slot: string) => Promise<void>;
  newRun: () => void;
  devGrant: () => void;
  saveTo: (slot: string) => Promise<void>;
  loadFrom: (slot: string) => Promise<void>;
  dropSave: (slot: string) => Promise<void>;
  slots: SaveMeta[];
  refreshSlots: () => Promise<void>;
}

/**
 * A DECEMBER CLOSED DURING THIS ADVANCE — put the year's review up. A skip
 * across several years shows the last one; the earlier ones are on Books.
 */
const tierFlashed = new Map<number, number>();
/** The goal chosen on the start screen, applied when the town is built. */
export const pendingGoal: { id: GoalId | null } = { id: null };
function queueYearReview(prev: GameState, next: GameState, set: (partial: Partial<AppState>) => void) {
  const before = prev.yearMarks?.at(-1)?.y ?? -1;
  const last = next.yearMarks?.at(-1);
  // THE YEAR CLOSES WITHOUT STOPPING THE CLOCK. The review used to open as a
  // card over the map, and a card holds Play until it is dismissed — every
  // December. It is a line in the toast lane now; a click opens the card.
  if (last && last.y >= 0 && last.y > before) {
    set({ yearReviewY: last.y, yearReviewOpen: false });
    const r = yearReview(next, last.y, MILESTONES, START_YEAR);
    // after this tick, so the advance's own month-close toast does not land
    // on the same render and swallow it
    if (r) setTimeout(() => useStore.setState({
      toast: { text: `${r.year} in review: ${r.verdict}`, kind: "ok", at: Date.now(), yearReview: true },
    }), 60);
  }
  // A milestone is a moment, not a line on the tape.
  const got = MILESTONES.filter((m) => next.milestones?.[m.id] !== undefined && prev.milestones?.[m.id] === undefined).map((m) => m.label);
  // A STEP UP THE STANDING LADDER, when it happens rather than at December.
  // The tier reads reputation and lender relationships, which wander, so it
  // only flashes a tier the firm has never stood at on any year mark before —
  // a wobble back up to where it already was is not news.
  const t0 = firmTier(prev), t1 = firmTier(next);
  const bestMarked = Math.max(-1, ...(prev.yearMarks ?? []).map((m) => m.tier ?? -1));
  // ...and never twice in a session for the same run: a tier wobbling across
  // a line inside one year flashed on every crossing.
  const flashed = tierFlashed.get(next.seed) ?? -1;
  if (t1.tier > t0.tier && t1.tier > bestMarked && t1.tier > flashed) {
    got.push(`Standing: ${t1.label}`);
    tierFlashed.set(next.seed, t1.tier);
  }
  if (got.length) set({ milestoneFlash: got });
  // THE RUN'S GOAL: met, or out of time. Stamped on the state that is about
  // to be persisted, so it is decided once.
  const verdict = goalVerdict(next, useStore.getState().parcels);
  if (verdict && next.goal) {
    next.goal = verdict === "done" ? { ...next.goal, doneM: next.month } : { ...next.goal, failedM: next.month };
    set({ goalCard: verdict });
  }
  // A sale that closed inside an advance (an accepted bid settling, an
  // exchange completing) gets the same card as one closed by hand.
  const e0 = prev.exits?.length ?? 0, e1 = next.exits?.length ?? 0;
  if (e1 > e0 && !next.exits[e1 - 1].forced) set({ exitCard: { i: e1 - 1 } });
}

function queueDeliveryCeremony(
  prev: GameState,
  next: GameState,
  parcels: ParcelTable | null,
  set: (partial: Partial<AppState>) => void,
) {
  const player = deliveriesThisMonth(prev, next);
  const rival = cityDeliveriesThisMonth(prev, next);
  // THE CARD IS FOR THE SKYLINE: yours or the street's, only one of the five
  // largest buildings on the map takes the screen (deliveryNotice.ts, a
  // deliberate call in f4214ba). Your own smaller job still gets its moment
  // in the toast lane — with the one fact the card would have led with, what
  // it is worth against what it cost, rather than a bare address.
  const candidates = [...player, ...rival].filter((b) => parcels && deliveryWorthCeremony(next, parcels, b));
  const bbl = candidates[0];
  if (!bbl) {
    const own = player[0];
    const oh = own ? next.holdings[own] : undefined;
    if (own && oh && parcels) {
      const v = ownedHoldingValue(next, parcels, oh);
      const addr = resolveRec(parcels, next, own)?.address ?? own;
      toast(`◆ Delivered — ${addr}: worth ${usdShort(v)} against ${usdShort(oh.costBasis)} all-in.`, "ok");
    }
    return;
  }
  const rec = parcels ? resolveRec(parcels, next, bbl) : null;
  const built = next.built?.[bbl];
  const mine = player.includes(bbl);
  const h = next.holdings[bbl];
  // The same marks every other desk reads: ownedHoldingValue is the
  // Portfolio's value, costBasis is the all-in the holding now carries (land
  // plus the job).
  let value: number | undefined, basis: number | undefined, monthsToLet: number | null | undefined, letPct: number | undefined;
  if (mine && h && parcels && rec) {
    value = ownedHoldingValue(next, parcels, h);
    basis = h.costBasis;
    // No lease-up forecast: tenants come when firms choose the building (streetRolls.ts shop).
    const let_ = h.tenants.reduce((a, t) => a + t.sf, 0);
    letPct = rec.bldgArea > 0 ? Math.min(1, let_ / rec.bldgArea) : undefined;
  }
  set({
    deliveryCeremony: {
      bbl,
      address: rec?.address ?? bbl,
      use: built?.class ?? rec?.class ?? "building",
      sf: built?.bldgArea ?? rec?.bldgArea ?? 0,
      rival: !mine,
      value, basis, monthsToLet, letPct,
    },
  });
  if (player.includes(bbl)) {
    toast(`◆ Delivered — ${rec?.address ?? bbl}.`, "ok");
  }
}

/**
 * How far back the trail goes. Deep enough to cover a real detour — the map,
 * a building, its debt, a comp, back — and short enough that it is a way home
 * rather than a second history of the campaign.
 */
const NAV_MAX = 24;

/**
 * Record where the player is standing, if the move actually goes somewhere.
 * Returns the partial to merge, or null when there is nothing to remember:
 * re-selecting the same deed, or re-opening the room you are already in, is
 * standing still, and a Back button that walks through repeats of one place
 * is worse than none.
 */
function pushNav(
  st: { page: Page; selectedBBL: string | null; navBack: { page: Page; bbl: string | null }[] },
  nextPage: Page,
  nextBbl: string | null,
): { navBack: { page: Page; bbl: string | null }[] } | null {
  if (st.page === nextPage && st.selectedBBL === nextBbl) return null;
  const top = st.navBack[st.navBack.length - 1];
  if (top && top.page === st.page && top.bbl === st.selectedBBL) return null;
  const navBack = [...st.navBack, { page: st.page, bbl: st.selectedBBL }];
  if (navBack.length > NAV_MAX) navBack.shift();
  return { navBack };
}

let monthInFlight: Promise<void> | null = null;
let monthAgain: { quiet?: boolean } | null = null;

/**
 * ONE MONTH: the tick in the sim worker, then the cards and the toast here.
 * While the month is out the store holds every change to the campaign
 * (holdWhileTicking), so the state it lands on is the state it was sent. The
 * loop below is the net under that: if the desk did move anyway, the month is
 * closed again from what is there, never from a state already moved past.
 */
async function advanceOne(opts?: { quiet?: boolean }): Promise<void> {
  const st = useStore.getState();
  const { parcels, bbls, adjacency } = st;
  let game = st.game;
  if (!game || !parcels || game.gameOver) return;
  let ticked: GameState;
  for (;;) {
    tickStart();
    try {
      ticked = await monthOffThread(game, parcels, bbls, adjacency);
    } finally {
      tickEnd();
    }
    const now = useStore.getState().game;
    if (now === game) break;
    // the desk moved underneath the tick: a new campaign, a load, or a decision
    if (!now || now.gameOver || useStore.getState().parcels !== parcels || now.month !== game.month) return;
    game = now;
  }
  const set = (partial: Partial<AppState>) => useStore.setState(partial);
  const cash0 = game.cash;
  // A spectator's principal can die; nobody is at the desk, the match goes on.
  const next = game.spectator && ticked.gameOver ? { ...ticked, gameOver: null } : ticked;
  set({ game: next, prevForDigest: game });
  // A spectator is not at the desk: no cards about the player's own firm.
  if (!next.spectator) queueDeliveryCeremony(game, next, parcels, set);
  if (!next.spectator) queueYearReview(game, next, set);
  // Month-close feedback: the single-month Advance used to be silent, so
  // Yr/Skip felt like the only clock that answered. Stamp the new month,
  // cash movement, and the first thing waiting — short enough to read once.
  const dCash = next.cash - cash0;
  // Only what is NEW this month. The first standing item used to ride every
  // month's toast — a covenant sweep announced three months running, a note
  // sale four — while the docket already holds it. The clock's own stop
  // rule keys on new items the same way.
  // (Continuous play is quiet and skips the toast, so it skips the walk too.)
  const before = opts?.quiet ? null : new Set(attentionItems(game, parcels).map((a) => a.key));
  const attn = before ? attentionItems(next, parcels).find((a) => !before.has(a.key)) : undefined;
  // A QUIET MONTH ANSWERS IN THE HUD, NOT THE TOAST LANE. Measured over an
  // eight-year run, most month-close toasts read only "Feb 2000": a
  // notification whose whole content is the date the top bar already shows.
  // The date tile flashes on every turn now (TopBar), so the toast is kept
  // for months that carry news — cash that moved, or something waiting.
  const cashBit = monthCashBit(dCash);
  if (!opts?.quiet && (cashBit || attn)) toast(`${monthLabel(next.month)}${cashBit}${attn ? ` · ${attn.label}` : ""}`, "ok", attn?.key);
  void persist(next);
}

function toast(text: string, kind: "ok" | "err" | "critical" = "ok", attnKey?: string) {
  useStore.setState({ toast: { text, kind, at: Date.now(), attnKey } });
}

/** What a multi-month run did, as a tail for its toast. Empty when nothing did. */
function recapBit(a: GameState, b: GameState): string {
  const r = periodRecap(a, b);
  if (r.months <= 1) return "";
  const bits: string[] = [];
  bits.push(`net worth ${usdSigned(r.nw1 - r.nw0)}`);
  if (r.leases) bits.push(`${r.leases} lease${r.leases === 1 ? "" : "s"} signed`);
  if (r.bought) bits.push(`${r.bought} bought`);
  if (r.sold) bits.push(`${r.sold} sold`);
  if (r.delivered) bits.push(`${r.delivered} delivered`);
  return ` — ${bits.join(" · ")}`;
}

/** The live crash-protection slot and legacy auto-slot names. */
function isAutoSlot(slot: string): boolean {
  return slot === "auto" || slot.startsWith("auto@") || slot.startsWith("Auto · ");
}

// Set across a reload to say "this reload is finishing a load, do not stop at
// the menu". Session-scoped on purpose: it must not survive the tab.
const RESUME_FLAG = "bw:resume";
/** Named slot to finish loading after a town rebuild reload. */
const RESUME_SLOT = "bw:resumeSlot";

/** What the islands are called, for the screen that has not built one yet. */
function islandName(id: string): string {
  return cityList().find((c) => c.id === id)?.name ?? id;
}

/**
 * A FRAME ON THE SCREEN BEFORE THE MAIN THREAD GOES AWAY.
 *
 * `makeCity` is synchronous and holds the main thread for the whole build —
 * measured in a headless Chromium on this machine: 120ms for a Hamlet (378
 * lots), 265ms for the standard City (1,421 lots), 979ms for a Great City
 * (5,791 lots), and the game and the map that follow it push a Great City to
 * about six seconds end to end. Calling it in the same task as the click that
 * asked for it means the button never repaints and the player is looking at a
 * page that is, as far as they can tell, broken. Two animation frames put the
 * "laying out the streets" state through layout and paint; the timeout hands
 * the frame to the compositor before the generator takes the thread. Verified
 * by screencast: seven composited frames of the waiting screen, its bar still
 * sweeping, across the 1.1s the generator was holding the thread.
 */
function painted(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
}

/**
 * BUILD THE TOWN, WITHOUT PUBLISHING IT.
 *
 * Handing the parcel table to the store is a separate act because a continue
 * has to test the save against the town BEFORE the map mounts on it — a map
 * built for a town the campaign does not fit is a worse failure than a refusal.
 *
 * Off the page's thread (state/townWorker.ts), and with the opening market
 * dealt there too when `deal` asks for it: on a big map the two together held
 * the page for tens of seconds.
 */
async function buildTown(island: string, seed: number, size: string, dev: string, plan?: number, deal?: TownRequest["deal"], parks?: string, streets?: string) {
  const { built, game } = await cutTownOffThread({ island, seed, size, dev, plan, deal, parks: parks === "medium" ? undefined : parks, streets: streets === "natural" ? streets : undefined });
  // normalised in the worker, in place: the table is built.parcels
  return { built, parcels: built.parcels as ParcelTable, game };
}
/**
 * AUTOSAVE WITHOUT PUTTING INDEXEDDB BACK ON THE CLICK PATH.
 *
 * The original autosave cloned the entire campaign into IDB after every click
 * and was removed because that synchronous structured-clone work was a visible
 * share of interaction latency. Removing it fixed a symptom by making a
 * hundred-year campaign depend on the player remembering to name a slot.
 *
 * Mutations now coalesce for 1.5 seconds, then write during browser idle time.
 * A sequence token prevents an older queued write from landing after a newer
 * one. Named slots remain deliberate snapshots; `auto` is crash protection and
 * the campaign Continue opens when it is newest.
 */
const AUTO_SLOT = "auto";

/**
 * REWIND POINTS. The one autosave is overwritten every month, so the run that
 * died of a balloon in 2031 could only be reloaded AT its death — "Load an
 * earlier save" found the corpse. The first autosave of each calendar year is
 * also kept, the last REWIND_KEEP of them, under a slot named for this run's
 * seed so a new run in the same town cannot pick up another run's past.
 * Hidden from the named-saves list (isAutoSlot); offered on the game-over card
 * and, mid-game, under "Yearly autosaves" on the Saves page (MiscPages YearlySaves).
 */
const REWIND_KEEP = 5;
export const rewindPrefix = (seed: number) => `Auto · rewind ${seed} · `;
const rewoundYears = new Set<string>();
async function writeRewind(game: GameState) {
  if (game.gameOver) return;
  const pre = rewindPrefix(game.seed);
  const key = pre + (START_YEAR + Math.floor(game.month / 12));
  if (rewoundYears.has(key)) return;
  rewoundYears.add(key);
  const all = await listSaves();
  // The first autosave of the year stands: a later session mid-year must not
  // overwrite January with June. (A reload onto an earlier branch clears the
  // future points in loadFrom.)
  if (all.some((m) => m.slot === key)) return;
  await saveGame(key, game);
  const mine = all.filter((m) => m.slot.startsWith(pre)).sort((a, b) => b.month - a.month);
  const stale = [
    ...mine.slice(REWIND_KEEP - 1),
    // another run's rewind points: only that run's game-over could use them
    ...all.filter((m) => m.slot.startsWith("Auto · rewind ") && !m.slot.startsWith(pre)),
  ];
  for (const m of stale) await deleteSave(m.slot);
}
let persistTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * WHEN THE CAMPAIGN IS WRITTEN (owner, 2026-12-02: autosaving every 1.5 s is
 * ridiculous). The whole campaign is copied into IndexedDB on each write.
 *
 * When the clock is still, a change is written SAVE_QUIET_MS after the first
 * one (a later change only replaces what will be written), so a decision is
 * on disk a few seconds after it is taken.
 *
 * While the clock runs (Play, or a month or year out in the worker) the
 * campaign is written every `autosaveEvery()` game months — no longer once a
 * game year. Once a year lost up to 11 months to a closed tab, and a write
 * that never settled lost everything after it (playtest 2026-12-07: played to
 * Jul 2009, reopened at May 2007). The interval is DERIVED, not chosen: the
 * page pays a write's synchronous part (packing and the structured clone
 * IndexedDB's put takes) on its own thread, and that share of the player's
 * time is held to AUTOSAVE_SHARE (state/autosave.ts). With the write's measured cost W and the
 * measured wall time of one month under the running clock M, the interval is
 * ceil(W / (AUTOSAVE_SHARE · M)) months, never more than a year (the old
 * cadence, the worst case) and never less than one. Both W and M are measured
 * in the player's own browser, on their own campaign, every write.
 *
 * Writes never queue up behind each other: one is on disk at a time, and a
 * newer state that arrives meanwhile replaces whatever was waiting, so a slow
 * disk costs freshness, never a backlog. Hiding or closing the tab writes
 * whatever is pending (visibilitychange / pagehide below), and the rewind
 * points still take the first save of each calendar year.
 */
const SAVE_QUIET_MS = 5000;
/** The last write's synchronous cost on the page, ms (saveGame's SaveCost.syncMs); unknown until one lands. */
let lastWriteMs: number | null = null;
/** The game month and the wall clock of the last state handed to the writer. */
let savedMonth = -1;
let savedWall = 0;
const clockRunning = () => simBusy() || !!useStore.getState().autoplay || !!useStore.getState().advancing;
function persist(game: GameState) {
  pendingGame = game;
  if (clockRunning()) {
    if (savedMonth < 0 || game.month < savedMonth) { flushPersist(); return; }
    const months = game.month - savedMonth;
    if (months <= 0) return;
    const msPerMonth = (performance.now() - savedWall) / months;
    if (months >= autosaveEvery(lastWriteMs, msPerMonth)) flushPersist();
    return;
  }
  if (persistTimer !== null) return;
  persistTimer = setTimeout(flushPersist, SAVE_QUIET_MS);
}
let pendingGame: GameState | null = null;
/** The newest state waiting for the writer; a newer one replaces it. */
let queuedGame: GameState | null = null;
// The writer: one write at a time, newest last, so an older write can never
// land on 'auto' after a newer one. Settles when nothing is left to write.
let writeChain: Promise<void> = Promise.resolve();
let writing = false;
/**
 * Order and ownership. Every hand-off to the writer takes a sequence number,
 * and one that arrives after a newer one (an idle callback that fired after
 * the tab-hide flush) is dropped; a campaign closed or reloaded (cancelPersist)
 * bumps the generation, and nothing queued under the old one is written or
 * reported.
 */
let flushSeq = 0;
let queuedSeq = 0;
let generation = 0;
function queueWrite(g: GameState, seq: number, gen: number) {
  if (gen !== generation || seq < queuedSeq) return;
  queuedSeq = seq;
  queuedGame = g;
  runWriter();
}
function noteAutosave(month: number | null, err: string | null) {
  const was = useStore.getState().autosave;
  useStore.setState({ autosave: { month: month ?? was.month, err } });
  // Say it once when it starts failing, not on every month it goes on failing.
  if (err && !was.err) toast(`Autosave failed: ${err}. Play since ${was.month !== null ? monthLabel(was.month) : "the start"} is not on disk — save to a named slot or free browser storage.`, "err");
}
const saveErrText = (e: unknown): string => {
  const name = (e as { name?: string } | null)?.name;
  if (name === "QuotaExceededError") return "the browser is out of storage for this site";
  if (typeof indexedDB === "undefined") return "this browser keeps no saves here (private mode?)";
  return String((e as { message?: string } | null)?.message ?? e ?? "unknown error");
};
function runWriter() {
  if (writing) return;
  writing = true;
  writeChain = (async () => {
    while (queuedGame) {
      const g = queuedGame, gen = generation;
      queuedGame = null;
      try {
        const cost = await saveGame(AUTO_SLOT, g);
        lastWriteMs = cost.syncMs;
        if (gen === generation) noteAutosave(g.month, null);
      } catch (e) {
        if (gen === generation) noteAutosave(null, saveErrText(e));
      }
      try { await writeRewind(g); } catch { /* a missing rewind point is not worth an error: 'auto' above reports a failing disk */ }
    }
    writing = false;
  })();
}
function flushPersist() {
  if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
  const g = pendingGame;
  pendingGame = null;
  if (!g) return;
  savedMonth = g.month;
  savedWall = performance.now();
  const seq = ++flushSeq, gen = generation;
  const write = () => queueWrite(g, seq, gen);
  if (typeof requestIdleCallback === "function") requestIdleCallback(write, { timeout: 3000 });
  else setTimeout(write, 0);
}
/** The clock has stopped with a state still unwritten: write it once things are quiet. */
function persistWhenStill() {
  if (pendingGame && persistTimer === null && !clockRunning()) persistTimer = setTimeout(flushPersist, SAVE_QUIET_MS);
}
function cancelPersist() {
  generation++;
  pendingGame = null;
  queuedGame = null;
  savedMonth = -1;
  useStore.setState({ autosave: { month: null, err: null } });
  if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
}
/** Leaving the page: write what is pending now, not after an idle callback that may never come. */
function flushNow() {
  const g = pendingGame;
  if (!g) return;
  pendingGame = null;
  if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
  savedMonth = g.month;
  savedWall = performance.now();
  queueWrite(g, ++flushSeq, generation);
}
if (typeof window !== "undefined") {
  // Hiding the tab comes before closing it and, on a phone, is often the last
  // event a page gets; pagehide alone could not finish a multi-second write.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushNow(); });
  window.addEventListener("pagehide", flushNow);
}

// ---- THE DESK WAITS FOR THE MONTH ------------------------------------------
//
// A month closes in the sim worker (state/simClient.ts) and takes about half a
// second on a grown City, a year five or six. The map keeps drawing and the
// player can look at anything meanwhile. What they cannot do is CHANGE the
// campaign: the worker is closing the month from the state it was sent, and a
// decision taken on the page during that time is a decision on a state that
// is about to be replaced. (The old answer re-ran the month from the decision,
// or for a year threw the whole year away.)
//
// So the store refuses any write of `game` while a month is out, except the
// month's own landing, which happens after the count drops. The rule is
// applied at the store, not button by button, so a new action is covered
// without anyone remembering to. An action that tries is stopped where it
// writes — before its toast and its save — and the player is told why; if
// Play is running, the clock pauses so the next click lands.
let ticks = 0;
let actionDepth = 0;
const HELD = { held: true };
const HOLD_MSG = "The month is still closing. Try again when it lands.";
/** What a held action returns, for the few actions that return something. */
const HELD_RETURN: Partial<Record<keyof AppState, unknown>> = { respondLoi: { ok: false, msg: HOLD_MSG } };

/** True while a month, a year or a skip is out in the sim worker. */
export const simBusy = () => ticks > 0;
function tickStart() {
  if (++ticks === 1) useStore.setState({ ticking: true });
}
function tickEnd() {
  ticks = Math.max(0, ticks - 1);
  if (ticks === 0) useStore.setState({ ticking: false });
}

function holdWhileTicking(config: StateCreator<AppState>): StateCreator<AppState> {
  return (set, get, api) => {
    const raw = set as (p: unknown, replace?: boolean) => void;
    const notice = () => {
      const playing = !!get().autoplay;
      raw({
        ...(playing ? { autoplay: 0 } : {}),
        toast: { text: playing ? `Clock paused. ${HOLD_MSG}` : HOLD_MSG, kind: "err", at: Date.now() },
      });
    };
    const guarded = ((partial: unknown, replace?: boolean) => {
      const next = typeof partial === "function" ? (partial as (s: AppState) => Partial<AppState>)(get()) : partial as Partial<AppState>;
      if (ticks > 0 && next && typeof next === "object" && "game" in next && next.game !== get().game) {
        // inside an action: stop it here, before whatever it does next
        if (actionDepth > 0) throw HELD;
        notice();
        return;
      }
      raw(next, replace);
    }) as typeof set;
    api.setState = guarded;
    const state = config(guarded, get, api);
    const held = (k: keyof AppState) => { notice(); return HELD_RETURN[k]; };
    for (const k of Object.keys(state) as (keyof AppState)[]) {
      const fn = state[k];
      if (typeof fn !== "function") continue;
      (state as unknown as Record<string, unknown>)[k] = (...args: unknown[]) => {
        let r: unknown;
        actionDepth++;
        try {
          r = (fn as (...a: unknown[]) => unknown)(...args);
        } catch (e) {
          // only the outermost action answers; one called from another stops it too
          if (e !== HELD || actionDepth > 1) throw e;
          r = held(k);
        } finally {
          actionDepth--;
        }
        return r instanceof Promise ? r.catch((e: unknown) => { if (e !== HELD) throw e; return held(k); }) : r;
      };
    }
    return state;
  };
}

export const useStore = create<AppState>(holdWhileTicking((set, get) => ({
  parcels: null,
  bbls: [],
  adjacency: null,
  manifest: null,
  city: null,
  game: null,
  selectedBBL: null,
  hoveredBBL: null,
  flyTo: null,
  fitBook: 0,
  mapFilter: "all",
  lens: "none",
  page: "none",
  pageJump: null,
  propertyTab: null,
  navBack: [],
  paletteOpen: false,
  docketSnooze: {},
  cardSeen: [],
  advancing: false,
  ticking: false,
  prevForDigest: null,
  deliveryCeremony: null,
  auctionOpen: false,
  loiFocusId: null,
  // popups2: a fresh key, so a pop-up switch turned off in an older build starts on again (owner: on by default)
  popupsOff: typeof localStorage !== "undefined" && localStorage.getItem("bw:popups2") === "off",
  hoverCard: (() => { try { return localStorage.getItem("bw:hovercard") !== "off"; } catch { return true; } })(),
  ownedMark: (() => { try { return localStorage.getItem("bw:owned-mark") !== "off"; } catch { return true; } })(),
  regionCountry: (() => { try { return localStorage.getItem("bw:region-country") === "on"; } catch { return false; } })(),
  diorama: (() => { try { return localStorage.getItem("bw:look") !== "classic"; } catch { return true; } })(),
  alertsOff: typeof localStorage !== "undefined" && localStorage.getItem("bw:alerts") === "off",
  mutedAlerts: (() => { try { const v = JSON.parse(localStorage.getItem("bw:alerts-muted") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x !== "swan" && x !== "fed") : []; } catch { return []; } })(),
  fpsOn: typeof localStorage !== "undefined" && localStorage.getItem("bw:fps") === "on",
  // THE GRAPHICS DIAL. An old "prefer smoother frames" on reads as Medium.
  graphics: (() => {
    try {
      const g = localStorage.getItem("bw:graphics");
      if (g === "low" || g === "medium" || g === "high" || g === "max" || g === "extreme") return g;
      return localStorage.getItem("bw:prefer-fps") === "on" ? "medium" : "high";
    } catch { return "high"; }
  })() as GraphicsQuality,
  preferFps: (() => {
    try {
      const g = localStorage.getItem("bw:graphics");
      return g ? g === "low" || g === "medium" : localStorage.getItem("bw:prefer-fps") === "on";
    } catch { return false; }
  })(),
  designPreview: null,
  designSigFits: null,
  setDesignPreview: (p) => set(p ? { designPreview: p } : { designPreview: p, designSigFits: null }),
  designPeek: false,
  setDesignPeek: (v) => set(v ? { designPeek: true } : { designPeek: false, designSpin: false }),
  designCam: null,
  designCamGo: (op) => set((st) => ({ designCam: { op, n: (st.designCam?.n ?? 0) + 1 } })),
  designSpin: false,
  setDesignSpin: (v) => set({ designSpin: v }),
  designOrbit: true,
  setDesignOrbit: (v) => set({ designOrbit: v }),
  mapOnly: typeof localStorage !== "undefined" && localStorage.getItem("bw:map-only") === "on",
  photoFrame: false,
  toast: null,
  fps: 0,
  lastMonthMs: 0,
  loadError: null,
  phase: "boot",
  resume: null,
  building: null,
  slots: [],
  setData: (d) => set({ ...d, bbls: Object.keys(d.parcels) }),
  select: (bbl0, fromMap = false) => {
    // Keep the map click snappy: close overlays immediately, paint the heavy
    // parcel desk as a transition so React can yield to the pointer first.
    const st = get();
    // A folded deed of an assemblage IS the site: clicking any part of the
    // building (or the dirt) opens the site's desk, not a dead-end page that
    // says "this lot is part of a site".
    const bbl = bbl0 ? (st.game?.merged?.[bbl0] ?? bbl0) : bbl0;
    const page = bbl && st.page !== "property" ? "none" as const : st.page;
    const nav = pushNav(st, page, bbl);
    // a click on a building in any list puts the camera on it; a click on the map already is there
    // (the new shell only: the classic interface keeps its own behaviour — owner)
    const fly = bbl && !fromMap && useNext.getState().uiShell === "next" ? { flyTo: { bbl, n: (st.flyTo?.n ?? 0) + 1 } } : {};
    if (bbl !== st.selectedBBL) {
      startTransition(() => set({ selectedBBL: bbl, page, ...fly, ...(nav ?? {}) }));
    } else {
      set({ selectedBBL: bbl, page, ...fly, ...(nav ?? {}) });
    }
  },
  hover: (bbl) => {
    if (bbl === get().hoveredBBL) return;
    set({ hoveredBBL: bbl });
  },
  // Reading about a building and finding it are two different things, and a
  // list of addresses in a panel is not a place. Every row that names a
  // property can put the camera on it.
  setAuctionOpen: (v) => set({ auctionOpen: v }),
  setPaletteOpen: (v) => set({ paletteOpen: v }),
  snoozeDocket: (key, untilMonth) => set((st) => ({
    docketSnooze: { ...st.docketSnooze, [key]: untilMonth },
  })),
  markCardSeen: (key) => set((st) => (st.cardSeen.includes(key) ? {} : { cardSeen: [...st.cardSeen.slice(-199), key] })),
  focus: (bbl0, closePanel = false) => set((st) => {
    const bbl = st.game?.merged?.[bbl0] ?? bbl0;
    return {
    selectedBBL: bbl,
    flyTo: { bbl, n: (st.flyTo?.n ?? 0) + 1 },
    ...(closePanel ? { page: "none" as Page } : {}),
    ...(pushNav(st, closePanel ? "none" : st.page, bbl) ?? {}),
    };
  }),
  openAttention: (key) => {
    const st0 = get();
    const route = routeAttention(key, st0.game);
    if (route.view && route.page) openViewOn(route.page, route.view);
    // One entry for the whole jump, recorded before anything moves: a notice
    // that changes both the deed and the room is still one move away from where
    // the player was standing.
    const nav = pushNav(st0, route.page ?? st0.page, route.bbl ?? st0.selectedBBL);
    if (route.bbl) {
      set((st) => ({
        selectedBBL: route.bbl!,
        flyTo: { bbl: route.bbl!, n: (st.flyTo?.n ?? 0) + 1 },
        ...(nav ?? {}),
      }));
    } else if (nav) {
      set(nav);
    }
    if (route.auction) set({ auctionOpen: true });
    // Opening a desk leaves map-only — the skyline mode is for watching, not answering.
    if (route.page) {
      try { localStorage.setItem("bw:map-only", "off"); } catch { /* */ }
      startTransition(() => set({ page: route.page!, mapOnly: false }));
    }
  },
  dismissDeliveryCeremony: () => set({ deliveryCeremony: null }),
  yearReviewY: null,
  yearReviewOpen: false,
  openYearReview: () => set((st) => (st.yearReviewY !== null ? { yearReviewOpen: true } : {})),
  dismissYearReview: () => set({ yearReviewY: null, yearReviewOpen: false }),
  milestoneFlash: null,
  goalCard: null,
  exitCard: null,
  dismissExitCard: () => set({ exitCard: null }),
  setLens: (lens) => set({ lens }),
  setPage: (page, jump) => {
    // Heavy pages (Books, Debt, Market) mount big trees — yield so the nav
    // highlight paints before the page body. Opening a desk leaves map-only.
    const st = get();
    const nav = pushNav(st, page, st.selectedBBL);
    const pageJump = page !== "none" && jump ? jump : null;
    if (st.firmFocus) set({ firmFocus: null });
    if (page !== "none" && st.mapOnly) {
      try { localStorage.setItem("bw:map-only", "off"); } catch { /* */ }
      startTransition(() => set({ page, pageJump, mapOnly: false, ...(nav ?? {}) }));
      return;
    }
    startTransition(() => set({ page, pageJump, ...(nav ?? {}) }));
  },
  openProperty: (bbl0, tab) => {
    const st = get();
    // A folded lot of an assemblage IS its site, as on a map click (select):
    // a list, link or docket row naming the old lot used to open a 0 sf page.
    const bbl = st.game?.merged?.[bbl0] ?? bbl0;
    const nav = pushNav(st, "property", bbl);
    if (st.mapOnly) {
      try { localStorage.setItem("bw:map-only", "off"); } catch { /* */ }
    }
    startTransition(() => set({
      selectedBBL: bbl, propertyTab: tab, page: "property", pageJump: null, mapOnly: false, ...(nav ?? {}),
    }));
  },
  // Going to the Debt desk to draw on the line should not cost you the deal you
  // were reading. Back restores the room AND the deed together; the camera is
  // left alone because the map never moved to get here.
  goBack: () => {
    const st = get();
    if (st.navBack.length === 0) return;
    const navBack = st.navBack.slice();
    const prev = navBack.pop()!;
    const leavingMapOnly = prev.page !== "none" && st.mapOnly;
    if (leavingMapOnly) {
      try { localStorage.setItem("bw:map-only", "off"); } catch { /* */ }
    }
    startTransition(() => set({
      page: prev.page,
      selectedBBL: prev.bbl,
      navBack,
      ...(leavingMapOnly ? { mapOnly: false } : {}),
    }));
  },
  setFps: (fps) => set({ fps }),
  setLoadError: (loadError) => set({ loadError }),

  autoplay: 0,
  setAutoplay: (autoplay) => set({ autoplay }),
  autosave: { month: null, err: null },
  setGoal: (id) => {
    const { game } = get();
    if (!game) return;
    if (game.setup?.sandbox) { toast("A sandbox run is not scored — goals are for runs played on the real terms.", "err"); return; }
    const next = { ...game, goal: newGoal(id, game.month, game) };
    const old = game.goal;
    if (old && (old.doneM !== undefined || old.failedM !== undefined)) next.pastGoals = [...(game.pastGoals ?? []), old];
    set({ game: next, goalCard: null });
    void persist(next);
  },
  setBuyBox: (b) => {
    const { game } = get();
    if (!game) return;
    const next = { ...game, buyBox: b };
    if (!b) delete next.buyBox;
    set({ game: next });
    void persist(next);
  },
  toggleWatch: (bbl) => {
    const { game } = get();
    if (!game) return;
    const w = game.watch ?? [];
    const on = w.includes(bbl);
    const next = { ...game, watch: on ? w.filter((b) => b !== bbl) : [...w, bbl] };
    set({ game: next });
    toast(on ? "No longer watching." : "Watching — the desk will say when it comes to market.");
    void persist(next);
  },
  advance: (opts) => {
    const { game, parcels, advancing } = get();
    if (!game || !parcels || game.gameOver || advancing) return Promise.resolve();
    // ONE MONTH IN FLIGHT. The tick runs in the sim worker now, so a second
    // Space while it is out is held as one more month rather than dropped —
    // and only one, so letting go of a held key does not leave a queue of
    // months still turning over.
    if (monthInFlight) { monthAgain = opts ?? {}; return monthInFlight; }
    monthInFlight = (async () => {
      const t0 = performance.now();
      try {
        await advanceOne(opts);
      } finally {
        monthInFlight = null;
        set({ lastMonthMs: Math.round(performance.now() - t0) });
      }
      const again = monthAgain;
      monthAgain = null;
      if (again) await get().advance(again);
    })();
    return monthInFlight;
  },

  // A year in one click — but stop early the moment something new needs you.
  // Ticks yield between months so the tab stays responsive (the sync form used
  // to freeze the UI for the whole run once the street's book got large).
  advanceYear: () => {
    void (async () => {
      // a single month already out lands first; the span starts from it
      if (monthInFlight && !get().advancing) await monthInFlight;
      const { game, parcels, bbls, adjacency, advancing } = get();
      if (!game || !parcels || game.gameOver || advancing) return;
      set({ advancing: true });
      tickStart();
      try {
        let r: Awaited<ReturnType<typeof spanOffThread>>;
        try {
          r = await spanOffThread(game, parcels, bbls, adjacency, 12, get().cardSeen);
        } finally {
          tickEnd();
        }
        // The async tick yields between months. If the player acted while it
        // was yielding, the store now holds a different state descended from
        // the same starting snapshot. Never overwrite that real action with
        // the simulated branch; discard the advance instead.
        if (get().game !== game) {
          toast("Year advance stopped because you made another decision.");
          return;
        }
        set({ game: r.s, prevForDigest: game });
        // A spectator is not at the desk: no cards about the player's own firm.
        if (!r.s.spectator) queueDeliveryCeremony(game, r.s, parcels, set);
        if (!r.s.spectator) queueYearReview(game, r.s, set);
        toast(`${r.reason ? `Stopped after ${r.months} mo: ${r.reason}` : "A year passes."}${recapBit(game, r.s)}`, r.critical ? "critical" : "ok", r.reason ? r.key : undefined);
        void persist(r.s);
      } finally {
        set({ advancing: false });
      }
    })();
  },

  // Skip ahead until the game needs a decision (up to 3 years).
  advanceUntil: () => {
    void (async () => {
      // a single month already out lands first; the span starts from it
      if (monthInFlight && !get().advancing) await monthInFlight;
      const { game, parcels, bbls, adjacency, advancing } = get();
      if (!game || !parcels || game.gameOver || advancing) return;
      set({ advancing: true });
      tickStart();
      try {
        let r: Awaited<ReturnType<typeof spanOffThread>>;
        try {
          r = await spanOffThread(game, parcels, bbls, adjacency, 36, get().cardSeen);
        } finally {
          tickEnd();
        }
        if (get().game !== game) {
          toast("Skip stopped because you made another decision.");
          return;
        }
        set({ game: r.s, prevForDigest: game });
        // A spectator is not at the desk: no cards about the player's own firm.
        if (!r.s.spectator) queueDeliveryCeremony(game, r.s, parcels, set);
        if (!r.s.spectator) queueYearReview(game, r.s, set);
        toast(`${r.reason ? `${r.months} mo later: ${r.reason}` : "Three quiet years. The town hums along."}${recapBit(game, r.s)}`, r.critical ? "critical" : "ok", r.reason ? r.key : undefined);
        void persist(r.s);
      } finally {
        set({ advancing: false });
      }
    })();
  },

  counterOff: (bbl, px) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = counterOffMarket(game, parcels, adjacency, bbl, px);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    if (r.msg) toast(r.msg);
    void persist(r.s);
  },

  buy: (bbl, product, lev, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyListing(game, parcels, bbl, product, lev, bid);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // A lowball can update the tape (news, a pulled listing) without a deed.
    // Do not congratulate the player for a closing that did not happen.
    toast(
      r.msg ?? "Deed recorded. The block knows your name now.",
      r.refused ? "err" : "ok",
    );
    void persist(r.s);
  },

  buyOff: (bbl, product, lev, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyOffMarket(game, parcels, bbl, product, lev, bid);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Off-market. Nobody saw it trade.");
    void persist(r.s);
  },

  bidBlind: (bbl, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = submitBlindBid(game, parcels, bbl, bid);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Bid in.");
    void persist(r.s);
  },

  approach: (bbl) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = approachOwner(game, parcels, adjacency, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // Match the panel: a "make me an offer" conversation has no ask on the
    // record. The old toast always said "They named a number" on any get-through,
    // so the next line of UI ("no asking price") looked like a bug.
    const ap = r.s.approaches[bbl];
    const toastMsg = r.refused
      ? "The owner isn't selling."
      : r.blind || ap?.ask === undefined
        ? "They took the call — make them an offer."
        : "They named a number.";
    toast(toastMsg, r.refused ? "err" : "ok");
    void persist(r.s);
  },

  // RETURNS WHAT HAPPENED, because the caller needs to say it.
  //
  // The tenant answers a counter in the same tick — took it, came back once
  // more, or walked — and the only place that answer appeared was a toast. So
  // the card you were working in closed and you had to go and find a small
  // notification somewhere else to learn the outcome of the thing you had just
  // clicked. The toast stays for every other caller; the modal now reads the
  // result and shows it in place.
  clearTray: (skip) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = clearTrayAgainstPlan(game, parcels, skip ?? []);
    set({ game: r.s });
    const bits = [
      r.signed ? `${r.signed} signed` : "",
      r.countered ? `${r.countered} countered` : "",
      r.walked ? `${r.walked} walked` : "",
      r.passed ? `${r.passed} passed` : "",
    ].filter(Boolean);
    toast(`Tray cleared against your terms — ${bits.join(", ") || "nothing moved"}.${r.left ? ` ${r.left} still on your desk, each with its reason.` : ""}`);
    void persist(r.s);
  },
  respondLoi: (id, action, fund, counter) => {
    const { game, parcels } = get();
    if (!game || !parcels) return { ok: false, msg: "" };
    const r = respondLOI(game, parcels, id, action, fund, counter);
    // An error can still carry a new state — a counter the tenant took but you
    // could not fund kills the deal, and that has to stick.
    if (r.err) { toast(r.err, "err"); if (r.s !== game) { set({ game: r.s }); void persist(r.s); } return { ok: false, msg: r.err }; }
    set({ game: r.s });
    if (r.msg) toast(r.msg);
    void persist(r.s);
    return { ok: true, msg: r.msg };
  },

  setHoverCard: (v) => {
    try { localStorage.setItem("bw:hovercard", v ? "on" : "off"); } catch { /* private mode */ }
    set({ hoverCard: v });
  },
  setOwnedMark: (v) => {
    try { localStorage.setItem("bw:owned-mark", v ? "on" : "off"); } catch { /* private mode */ }
    set({ ownedMark: v });
  },
  setRegionCountry: (v) => {
    try { localStorage.setItem("bw:region-country", v ? "on" : "off"); } catch { /* private mode */ }
    set({ regionCountry: v });
  },
  setDiorama: (v) => {
    try { localStorage.setItem("bw:look", v ? "diorama" : "classic"); } catch { /* private mode */ }
    set({ diorama: v });
  },
  setPopupsOff: (v) => {
    try { localStorage.setItem("bw:popups2", v ? "off" : "on"); } catch { /* private mode */ }
    set({ popupsOff: v });
  },

  setAlertsOff: (v) => {
    try { localStorage.setItem("bw:alerts", v ? "off" : "on"); } catch { /* private mode */ }
    set({ alertsOff: v });
  },
  muteAlertKind: (kind, on) => {
    if (kind === "swan" || kind === "fed") return;
    const next = on ? [...new Set([...get().mutedAlerts, kind])] : get().mutedAlerts.filter((k) => k !== kind);
    try { localStorage.setItem("bw:alerts-muted", JSON.stringify(next)); } catch { /* private mode */ }
    set({ mutedAlerts: next });
  },

  setFpsOn: (v) => {
    try { localStorage.setItem("bw:fps", v ? "on" : "off"); } catch { /* private mode */ }
    set({ fpsOn: v });
  },

  setPreferFps: (v) => {
    try { localStorage.setItem("bw:prefer-fps", v ? "on" : "off"); } catch { /* private mode */ }
    set({ preferFps: v });
  },
  setGraphics: (q) => {
    try { localStorage.setItem("bw:graphics", q); } catch { /* private mode */ }
    set({ graphics: q, preferFps: q === "low" || q === "medium" });
  },


  setMapOnly: (v) => {
    try { localStorage.setItem("bw:map-only", v ? "on" : "off"); } catch { /* private mode */ }
    set({ mapOnly: v, ...(v ? { page: "none" as Page } : {}) });
  },

  setPhotoFrame: (v) => {
    set({
      photoFrame: v,
      ...(v ? { page: "none" as Page, mapOnly: true } : {}),
    });
  },

  setMapFilter: (f) => set({ mapFilter: f }),

  bizFocus: null,
  openBiz: (fid) => set({ bizFocus: fid }),
  industryFocus: null,
  openIndustry: (id) => {
    set({ industryFocus: id, bizFocus: null });
    if (id) get().setPage("industries");
  },

  firmFocus: null,
  openFirm: (id) => {
    // any other road to Players opens the list (setPage clears the focus)
    if (id) get().setPage("players");
    set({ firmFocus: id });
  },
  showFirmOnMap: (id) => {
    const st = get();
    set({
      page: "none" as Page,
      lens: "owners" as Lens,
      mapFilter: "firm" as MapFilter,
      mapFirm: id,
      mapOnly: true,
      fitBook: st.fitBook + 1,
    });
  },

  showBookOnMap: () => {
    const st = get();
    set({
      page: "none" as Page,
      lens: "owners" as Lens,
      mapFilter: "owned" as MapFilter,
      mapOnly: true,
      fitBook: st.fitBook + 1,
    });
    try { localStorage.setItem("bw:map-only", "on"); } catch { /* */ }
  },

  dismissAlert: () => {
    const { game } = get();
    if (!game?.alerts?.length) return;
    const next = { ...game, alerts: game.alerts.slice(1) };
    set({ game: next });
    void persist(next);
  },

  hangUpCall: (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = hangUpOnCall(game, bbl);
    // Nothing to hang up on — a stale click on a file that lapsed between the
    // render and the press. Say nothing rather than toast a lie.
    if (next === game) return;
    set({ game: next });
    toast("Told them it is not for you. The phone still works.");
    void persist(next);
  },

  answerAsk: (id, action) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = answerAsk(game, parcels, id, action);
    if (r.err) { toast(r.err, "err"); if (r.s !== game) { set({ game: r.s }); void persist(r.s); } return; }
    set({ game: r.s });
    if (r.msg) toast(r.msg);
    void persist(r.s);
  },

  refi: (bbl, product, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = refinance(game, parcels, bbl, product, lev);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Repriced. New paper, new clock.");
    void persist(r.s);
  },
  placeMezz: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = placeMezz(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Mezz closed.");
    void persist(r.s);
  },

  sellStake: (bbl, share) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = sellStake(game, parcels, bbl, share);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Stake sold.");
    void persist(r.s);
  },

  buyOutPartner: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyOutPartner(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "All yours again.");
    void persist(r.s);
  },

  sellLandLeaseBack: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = sellLandLeaseBack(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Land sold.");
    void persist(r.s);
  },

  buyLandBack: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyLandBack(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Freehold again.");
    void persist(r.s);
  },

  paydownLoan: (bbl, amount) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = paydownLoan(game, parcels, bbl, amount);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Paid down.");
    void persist(r.s);
  },

  payOffLoan: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = payOffLoan(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Paid off.");
    void persist(r.s);
  },

  recapBuyout: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = recapBuyout(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Bought out.");
    void persist(r.s);
  },
  cancelRaise: (bbl) => {
    const { game } = get();
    if (!game) return;
    const r = cancelRaise(game, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    void persist(r.s);
  },
  closeRaiseNow: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = closeRaiseNow(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Raise closed. Ground broken.");
    void persist(r.s);
  },
  develop: (bbl, use, floors, coverage, contract, ltcWanted, custom, lender, spec = 0.5) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    // THE SPLIT ON A JOB (coinvest): on a lot the sponsor owns alone, a fund
    // share set on the desk is the vehicle buying into the site at the mark
    // first (jv.ts fundTakesSiteShare); the job then settles by share. Both
    // steps or neither.
    let base = game;
    const split = fundSplitOf(game);
    const h0 = game.holdings[bbl];
    if (split > 0 && h0 && !h0.fundOwned && !h0.fundShare && !h0.jv && !game.syndications?.[bbl] && !(custom?.syndicate?.outside)) {
      const t = fundTakesSiteShare(game, parcels, bbl, split);
      if (t.err) { toast(t.err, "err"); return; }
      base = t.s;
    }
    const r = startDevelopment(base, parcels, bbl, use, floors, coverage, contract, ltcWanted, custom, lender, spec);
    if (r.err) { toast(r.err, "err"); return; }
    const h = r.s.holdings[bbl];
    if (h?.devDraft) {
      const { devDraft: _drop, ...rest } = h;
      r.s = { ...r.s, holdings: { ...r.s.holdings, [bbl]: rest } };
    }
    // the scheme on the desk is now a crane on the lot: take the preview down
    set({ game: r.s, designPreview: null, designPeek: false, designSpin: false });
    toast("Ground broken. Watch it rise.");
    void persist(r.s);
  },

  setDevDraft: (bbl, draft) => {
    const { game } = get();
    if (!game) return;
    const h = game.holdings[bbl];
    if (!h) return;
    let nextH: typeof h;
    if (draft === null) {
      if (!h.devDraft) return;
      const { devDraft: _drop, ...rest } = h;
      nextH = rest;
    } else {
      nextH = {
        ...h,
        devDraft: {
          tab: "programme",
          use: "office",
          cov: 0.6,
          floors: 8,
          contract: "gmp",
          ltcWant: 1,
          bank: h.devDraft?.bank ?? "",
          spec: 0.5,
          split: { retail: 15, office: 45, multifamily: 40 },
          ...h.devDraft,
          ...draft,
        },
      };
    }
    const next = { ...game, holdings: { ...game.holdings, [bbl]: nextH } };
    set({ game: next });
    void persist(next);
  },

  proposeBts: (bbl, use, floors, coverage, termY) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = proposeBuildToSuit(game, parcels, bbl, use, floors, coverage, termY);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Listed for build-to-suit.");
    void persist(r.s);
  },

  clearBts: (bbl) => {
    const { game } = get();
    if (!game) return;
    const hadTerms = !!game.btsProspects?.[bbl];
    const next = clearBuildToSuit(game, bbl);
    set({ game: next });
    toast(hadTerms ? "Back on spec — the commitment is gone." : "BTS listing pulled.");
    void persist(next);
  },

  convertUse: (bbl, target, mix) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = startAdaptiveReuse(game, parcels, bbl, target, mix);
    if (r.err) { toast(r.err, "err"); return; }
    const h = r.s.holdings[bbl];
    if (h?.devDraft) {
      const { devDraft: _drop, ...rest } = h;
      r.s = { ...r.s, holdings: { ...r.s.holdings, [bbl]: rest } };
    }
    set({ game: r.s });
    toast(r.msg ?? "Conversion started.");
    void persist(r.s);
  },

  // Buying is a conversation now: the same call opens it and answers their
  // counter, which is why there is one action and not three. It never asks for
  // a lender — agreeing a price and funding the purchase are separate acts.
  offer: (bbl, price, finalOffer) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = negotiate(game, parcels, bbl, price, finalOffer);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },

  closeDeal: (bbl, product, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = closeDeal(game, parcels, bbl, product, lev);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    toast(r.msg ?? "Closed. The deed is yours.");
  },

  acceptCounter: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptCounter(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },

  walkAway: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = walkAway(game, parcels, bbl);
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },
  raze: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = demolish(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Down it comes.");
    void persist(r.s);
  },

  program: (bbl, id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = startProgram(game, parcels, bbl, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Program funded.");
    void persist(r.s);
  },

  stance: (bbl, v, use) => {
    const { game } = get();
    if (!game) return;
    const next = setStance(game, bbl, v, use);
    set({ game: next });
    void persist(next);
  },

  ops: (bbl, v) => {
    const { game } = get();
    if (!game) return;
    const next = setOps(game, bbl, v);
    set({ game: next });
    void persist(next);
  },

  brokerAll: (on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = setBrokerAll(game, parcels, on);
    if (r.err) { toast(r.err, "err"); return; }
    let next = r.s;
    if (on && !next.agent) {
      next = structuredClone(next);
      workLeasingDesk(next, parcels);
    }
    set({ game: next });
    if (r.msg) toast(r.msg);
    else toast(on ? "Exclusives across the book." : "Exclusives ended.");
    void persist(next);
  },

  opsPolicy: (v) => {
    const { game } = get();
    if (!game) return;
    const next = setOpsPolicy(game, v);
    set({ game: next });
    toast("House policy set.");
    void persist(next);
  },

  listSale: (bbl, ask, mode = "quiet", instructions) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = listForSale(game, parcels, bbl, ask, mode, instructions);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(mode === "marketed" ? "Campaign under way. Offers are due on the date." : "On the market. Now we wait.");
    void persist(r.s);
  },

  setSaleInstructions: (bbl, instructions) => {
    const { game } = get();
    if (!game) return;
    const r = setSaleInstructions(game, bbl, instructions);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.holdings[bbl]?.sale?.instructions ? "The broker has your numbers." : "Instructions withdrawn — every call comes to you.");
    void persist(r.s);
  },

  runBestAndFinal: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = bestAndFinal(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Bids refreshed.");
    void persist(r.s);
  },

  takeBid: (bbl, index, name) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptBid(game, parcels, bbl, index, name);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Under contract.", r.msg === "They retraded you." ? "err" : undefined);
    void persist(r.s);
  },


  prebuild: (bbl, use, sf) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buildSpecSuites(game, parcels, bbl, use as never, sf);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Pre-build under way.");
    void persist(r.s);
  },

  extendLease: (bbl, idx) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = blendExtend(game, parcels, bbl, idx);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Extended.");
    void persist(r.s);
  },

  // The workout desk. Three ways off the table that you choose; the fourth
  // happens to you if you choose none of them.
  // THE BUNDLE. One process, many deeds — see engine/portfolio.ts.
  sellPortfolio: (bbls, ask) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = listPortfolio(game, parcels, bbls, ask);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "In the market.");
    void persist(r.s);
  },

  repricePortfolioSale: (ask) => {
    const { game } = get();
    if (!game) return;
    const r = repricePortfolio(game, ask);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Repriced.");
    void persist(r.s);
  },

  counterPortfolioBid: (price) => {
    const { game } = get();
    if (!game) return;
    const r = counterPortfolio(game, price);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Answered.");
    void persist(r.s);
  },

  acceptPortfolio: (exchange) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptPortfolioBid(game, parcels, exchange);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Closed.");
    void persist(r.s);
  },

  pullPortfolio: () => {
    const { game } = get();
    if (!game) return;
    const next = delistPortfolio(game);
    set({ game: next });
    toast("Pulled from the market.");
    void persist(next);
  },

  // Elect to carry a defaulted loan out of the rest of the book. See
  // engine/workout.ts — the money is charged in tickWorkouts, not here.
  serviceWorkout: (bbl, on) => {
    const { game, parcels } = get();
    if (!game) return;
    const r = serviceWorkout(game, bbl, on, parcels ?? undefined);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Done.");
    void persist(r.s);
  },

  cureDefault: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = cureWorkout(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Cured.");
    void persist(r.s);
  },

  askForbearance: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = requestForbearance(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Asked.");
    void persist(r.s);
  },

  // THE NOTE DESK. Buying is a decision; servicing is not, and there is
  // deliberately no action here for it — the coupon arrives in tickNotes.
  takeNote: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyNote(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Bought."); void persist(r.s);
  },
  restructureNote: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = modifyNote(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Restructured."); void persist(r.s);
  },
  fileNote: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = fileOnNote(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Filed."); void persist(r.s);
  },
  offloadNote: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = sellNote(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Sold."); void persist(r.s);
  },
  fundPrivateAsk: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = fundPrivateAsk(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Funded."); void persist(r.s);
  },
  declinePrivateAsk: (id) => {
    const { game } = get();
    if (!game) return;
    const r = declinePrivateAsk(game, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Passed."); void persist(r.s);
  },
  acceptPrivateBorrowQuote: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptPrivateBorrowQuote(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Borrowed."); void persist(r.s);
  },
  declinePrivateBorrowQuote: (id) => {
    const { game } = get();
    if (!game) return;
    const r = declinePrivateBorrowQuote(game, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Passed."); void persist(r.s);
  },
  // A RECEIVER'S BOOK — or a fund winding down. Lives on Marketplace; the
  // engine always put packages on game.portfolios, but nothing ever called
  // buyPortfolio from the UI, so the seizure alert had nowhere to go.
  buyStreetBook: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyPortfolio(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s, page: "portfolio" });
    toast(r.msg ?? "Bought the book.");
    void persist(r.s);
  },
  offerStreetBook: (id, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = offerStreetBook(game, parcels, id, price);
    if (r.err) { toast(r.err, "err"); return; }
    if ((r.s.portfolios ?? []).some((x) => x.id === id)) {
      set({ game: r.s });
      toast(r.msg ?? "They came back.");
    } else {
      set({ game: r.s, page: "portfolio" });
      toast(r.msg ?? "Bought the book.");
    }
    void persist(r.s);
  },
  takePrivate: (firmId, price, financing) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = offerTakePrivate(game, parcels, firmId, price, financing);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Done.", r.refused ? "err" : "ok");
    void persist(r.s);
  },
  acceptStreetBook: (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptStreetBook(game, parcels, id);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s, page: "portfolio" });
    toast(r.msg ?? "Bought the book.");
    void persist(r.s);
  },
  // THE JULY AUCTION. One call, replacing whatever bids were down; ten per
  // cent leaves the account today and the hammer settles the rest next tick.
  bidAuction: (bids) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = registerAuctionBids(game, parcels, bids);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Registered."); void persist(r.s);
  },
  payOffAtDiscount: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = discountedPayoff(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? "Paid off."); void persist(r.s);
  },

  handBackKeys: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = deedInLieu(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Keys handed over.", "err");
    void persist(r.s);
  },

  // Clear a building of its tenants, at a price. The only way to a demolition
  // that does not take a decade.
  buyOutLeases: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyOutTenants(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Empty.");
    void persist(r.s);
  },

  autoLease: (bbl, on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    let next = game;
    for (const b of Array.isArray(bbl) ? bbl : [bbl]) next = setAutoLease(next, parcels, b, on);
    if (next === game) return;
    set({ game: next });
    toast(on
      ? "Auto-lease on. Letters there are answered by the rent posture and the team's concession limit — nothing will pop up."
      : "Auto-lease off. Those letters come to you again.");
    void persist(next);
  },

  autoLeaseNew: (on) => {
    const { game } = get();
    if (!game || game.autoLeaseNew === on) return;
    const next: GameState = { ...game, autoLeaseNew: on };
    set({ game: next });
    void persist(next);
  },

  setNoUnsolicited: (on) => {
    const { game } = get();
    if (!game || !!game.noUnsolicited === on) return;
    const next: GameState = { ...game, noUnsolicited: on };
    set({ game: next });
    void persist(next);
  },

  setAutoCure: (on) => {
    const { game } = get();
    if (!game || !game.noAutoCure === on) return;
    const next: GameState = { ...game, noAutoCure: !on };
    set({ game: next });
    toast(on
      ? "Covenant cures on: when a loan's covenant breaks, the firm pays it down out of cash by itself."
      : "Covenant cures off: a broken covenant stays broken until you pay the loan down. The lender traps that building's cash flow; after two years the file goes to the workout desk.");
    void persist(next);
  },

  autoRentFloor: (on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const next = setAutoRentFloor(game, parcels, on);
    if (next === game) return;
    set({ game: next });
    toast(on
      ? "Auto-lease will not sign under market rent. Lowballs are countered up to it; tenants who won't pay it are passed."
      : "Market-rent floor off. Each building's Fill / Market / Push decides the rent again.");
    void persist(next);
  },

  autoConcessions: (c) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const next = setAutoConcessions(game, parcels, c);
    if (next === game) return;
    set({ game: next });
    void persist(next);
  },

  autoTiCap: (bbl, psfYr) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const next = setAutoTiCap(game, parcels, bbl, psfYr);
    if (next === game) return;
    set({ game: next });
    void persist(next);
  },

  minLease: (bbl, sf) => {
    const { game } = get();
    if (!game) return;
    const next = setMinLeaseSf(game, bbl, sf);
    if (next === game) return;
    set({ game: next });
    void persist(next);
  },

  minLeaseAll: (sf) => {
    const { game } = get();
    if (!game) return;
    const next = setMinLeaseSfAll(game, sf);
    set({ game: next });
    void persist(next);
    toast(sf > 0
      ? `Minimum new lease set to ${Math.round(sf).toLocaleString("en-US")} sf on every building — and on any you add.`
      : "Minimum new lease cleared on every building.", "ok");
  },

  holdLeasing: (bbl, on) => {
    const { game } = get();
    if (!game) return;
    const next = setLeasingHold(game, bbl, on);
    set({ game: next });
    toast(on ? "Letting stopped. The roll runs off from here." : "Letting resumed.");
    void persist(next);
  },


  // THE CLASSIC STEPS FILE THE DESK'S DEFAULT PLAT (engine/platdesign.ts tractYield): one plat
  // and one lot count, whichever button the player pressed.
  // (an industrial park, acre lots and up, keeps citygen's spine-road plat: the house desk does not cut one)
  fileRezoning: (bbl, lotSf) => {
    if (!isIndustrialLot(lotSf)) { get().fileDesignedRezoning(bbl, designAt(lotSf)); return; }
    const { game, parcels } = get();
    const rec = parcels?.[bbl];
    if (!game || !parcels || !rec?.tract) return;
    const r = fileEntitlement(game, parcels, bbl, lotSf, tractYield(rec, lotSf).n);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Filed.");
    void persist(r.s);
  },

  buildPlat: (bbl) => {
    const { game, parcels } = get();
    const rec = parcels?.[bbl], rz = game?.rezoned?.[bbl];
    if (!game || !parcels || !rec?.tract || !rz) return;
    if (!isIndustrialLot(rz.lotSf)) { get().buildDesignedPlat(bbl, rz.design ?? designAt(rz.lotSf), 0); return; }
    const r = startPlat(game, parcels, bbl, tractYield(rec, rz.lotSf).lots);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Under way.");
    void persist(r.s);
  },

  fileDesignedRezoning: (bbl, design) => {
    const { game, parcels } = get();
    const rec = parcels?.[bbl];
    if (!game || !parcels || !rec?.tract) return;
    const geo = designSummary(platTractDesign(rec.tract, designRecipe(design, rec.buildableSf ?? rec.lotArea)));
    const r = fileDesignedRezoningE(game, parcels, bbl, design, geo);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Filed.");
    void persist(r.s);
  },

  buildDesignedPlat: (bbl, design, lev) => {
    const { game, parcels } = get();
    const rec = parcels?.[bbl];
    if (!game || !parcels || !rec?.tract) return;
    const geo = designSummary(platTractDesign(rec.tract, designRecipe(design, rec.buildableSf ?? rec.lotArea)));
    const r = startDesignedPlat(game, parcels, bbl, design, geo, lev);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Under way.");
    void persist(r.s);
  },

  listLots: (parent, askPsf, bulk) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = listLotsToBuilders(game, parcels, parent, askPsf, bulk);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Listed.");
    void persist(r.s);
  },

  delistLots: (parent) => {
    const { game } = get();
    if (!game) return;
    const next = delistPlatLots(game, parent);
    set({ game: next });
    void persist(next);
  },

  takeLotOffer: (parent) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptLotOffer(game, parcels, parent);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Signed.");
    void persist(r.s);
  },

  refuseLotOffer: (parent) => {
    const { game } = get();
    if (!game) return;
    const next = declineLotOffer(game, parent);
    set({ game: next });
    void persist(next);
  },

  applyVariance: (bbl, targetFar) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = fileVariance(game, parcels, bbl, targetFar);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Filed.");
    void persist(r.s);
  },

  appealTax: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = fileTaxAppeal(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Assessment appealed.");
    void persist(r.s);
  },

  setDepositBank: (id) => {
    const { game } = get();
    if (!game) return;
    const l = game.lenders?.find((x) => x.id === id);
    if (!l || l.failedM !== undefined || l.kind === "conduit") { toast("That desk does not take deposits.", "err"); return; }
    const next = { ...game, bankId: id };
    set({ game: next });
    toast(`The firm banks with ${l.name} now.`);
    void persist(next);
  },
  setCashMgmt: (p) => {
    const { game } = get();
    if (!game) return;
    const next = { ...game, cashMgmt: { ...(game.cashMgmt ?? {}), ...p } };
    set({ game: next });
    void persist(next);
  },
  setDebtPolicy: (p) => {
    const { game } = get();
    if (!game) return;
    const next = { ...game, debtPolicy: { ...(game.debtPolicy ?? {}), ...p } };
    set({ game: next });
    void persist(next);
  },
  assemble: (bbls, opts) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = assembleLots(game, parcels, adjacency, bbls, opts);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Assembled.");
    void persist(r.s);
  },

  groundLease: (bbl, years, review = "fixed") => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = offerGroundLease(game, parcels, bbl, years, review);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Offered.");
    void persist(r.s);
  },

  pullGroundOffer: (bbl) => {
    const { game } = get();
    if (!game) return;
    const r = pullGroundOffer(game, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Offer withdrawn.");
    void persist(r.s);
  },

  delistSale: (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = delist(game, bbl);
    set({ game: next });
    toast("Pulled from the market.");
    void persist(next);
  },

  acceptOffer: (bbl, exchange) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = acceptSaleOffer(game, parcels, bbl, exchange);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const n = r.s.exits?.length ?? 0;
    // An exchange parks the proceeds with the intermediary, so the account's
    // movement is not the sale's cash — the card leaves that row off.
    // The close sweeps idle cash against a drawn line, so the account's move
    // understates the proceeds by the paydown — added back. A vehicle deed's
    // proceeds land in the fund, not the account: no row.
    // A co-owned deed's account move is the sponsor's share — shown as is.
    const fundDeed = !!game.holdings[bbl]?.fundOwned;
    const paydown = (game.loc?.balance ?? 0) - (r.s.loc?.balance ?? 0);
    if (n > (game.exits?.length ?? 0)) set({ exitCard: { i: n - 1, cash: exchange || fundDeed ? undefined : r.s.cash - game.cash + paydown } });
    toast(exchange ? "Closed — the 1031 clock is running." : "Closed. Cash is position.");
    void persist(r.s);
  },

  counterBid: (bbl, index, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = counterBid(game, parcels, bbl, index, price);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },

  reprice: (bbl, ask) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = repriceListing(game, parcels, bbl, ask);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },

  counterSale: (bbl, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = counterSale(game, parcels, bbl, price);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (r.msg) toast(r.msg);
  },

  declineOffer: (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = declineSaleOffer(game, bbl);
    set({ game: next });
    toast("Passed. The ask stands.");
    void persist(next);
  },

  renovate: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = startRenovation(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Crews mobilized.");
    void persist(r.s);
  },

  broker: (bbl, on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = setBroker(game, parcels, bbl, on);
    if (r.err) { toast(r.err, "err"); return; }
    let next = r.s;
    // Hiring clears live letters the same month — otherwise the exclusive is
    // on the building and the popups still fire until the next tick.
    if (on && !next.agent) {
      next = structuredClone(next);
      workLeasingDesk(next, parcels);
    }
    set({ game: next });
    toast(on ? "Exclusive signed — they work that building quietly inside your mandate." : "Broker dismissed.");
    void persist(next);
  },

  rateCap: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = buyRateCap(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Capped. Sleep better.");
    void persist(r.s);
  },

  setRenewalMgmt: (on) => {
    const { game, parcels } = get();
    if (!game) return;
    let next: GameState = { ...game, renewalMgmt: on };
    if (on && parcels && !next.agent) {
      next = structuredClone(next);
      workLeasingDesk(next, parcels);
    }
    set({ game: next });
    toast(on
      ? "Management has the renewals. 2% of lease value on what they sign; new leases still come to you."
      : "You're handling your own renewals again.");
    void persist(next);
  },

  openFacility: (bbls, productId, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = openFacility(game, parcels, bbls, productId, lev);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("The facility is papered.");
    void persist(r.s);
  },

  refiFacility: (productId, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = refinanceFacility(game, parcels, productId, lev);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "The pool is refinanced.");
    void persist(r.s);
  },

  repayFacility: (amount, useLine = false) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = repayFacility(game, amount, parcels, useLine);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    void persist(r.s);
  },

  releaseFacility: (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = releaseFromFacility(game, parcels, bbl);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    void persist(r.s);
  },

  raiseFund: () => {
    const { game } = get();
    if (!game) return;
    const r = raiseFund(game);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Fund on the road — a $${((r.s.fundRaise?.target ?? 0) / 1e6).toFixed(0)}M target.`);
    void persist(r.s);
  },

  callFundCapital: (amount) => {
    const { game } = get();
    if (!game) return;
    const r = callFundCapital(game, amount);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Called $${(amount / 1e6).toFixed(2)}M into the vehicle.`);
    void persist(r.s);
  },

  distributeFund: (amount) => {
    const { game } = get();
    if (!game) return;
    const r = distributeFund(game, amount);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Distribution struck.");
    void persist(r.s);
  },

  setFundSplit: (split) => {
    const { game } = get();
    if (!game) return;
    const v = Math.max(0, Math.min(1, Math.round(split * 100) / 100));
    const next = { ...game, fundSplit: v };
    delete next.fundPay;
    set({ game: next });
    void persist(next);
  },

  setDeskMaxSf: (sf) => {
    const { game } = get();
    if (!game) return;
    // Zero means "no limit" rather than "nobody may sign anything" — the
    // second reading is what setSignOwnAll is for, and a dial that silently
    // became a master switch at one end would be two controls in one.
    const lim = sf > 0 ? Math.round(sf) : undefined;
    const next = { ...game, deskMaxSf: lim };
    set({ game: next });
    void persist(next);
  },
  setSignOwnAll: (on) => {
    const { game } = get();
    if (!game) return;
    const next = { ...game, signOwnAll: on || undefined };
    set({ game: next });
    void persist(next);
  },
  setPlanRow: (key, patch) => {
    const { game } = get();
    if (!game) return;
    const next = structuredClone(game);
    patchPlanRow(next, key, patch);
    set({ game: next });
    void persist(next);
  },
  setPlanAuthority: (n) => {
    const { game } = get();
    if (!game) return;
    const next = structuredClone(game);
    writePlanAuthority(next, n);
    set({ game: next });
    void persist(next);
  },
  setPlanOptions: (patch) => {
    const { game } = get();
    if (!game) return;
    const next = structuredClone(game);
    patchPlanOptions(next, patch);
    set({ game: next });
    void persist(next);
  },
  setPrincipalSigns: (bbl, on) => {
    const { game } = get();
    if (!game) return;
    const next = structuredClone(game);
    writePrincipalSigns(next, bbl, on);
    set({ game: next });
    toast(on ? "You sign every letter on this building — the desk leaves it to you." : "The desk works this building again.");
    void persist(next);
  },
  setLoiFocus: (id) => set({ loiFocusId: id }),

  setAgent: (on) => {
    const { game, parcels } = get();
    if (!game) return;
    // Hiring used to flip a flag and leave every live letter on the interrupt
    // stack until the next month tick — so "hand it to the agent" still meant
    // working the whole desk yourself for the rest of the month.
    let next: GameState = { ...game, agent: on };
    if (on) {
      if (parcels) {
        next = structuredClone(next);
        workLeasingDesk(next, parcels);
        const referred = next.lois.filter((l) => l.referred).length;
        const tally = next.deskMonth?.m === next.month ? next.deskMonth : null;
        toast(referred
          ? `Your agent has the book — ${referred} letter${referred === 1 ? "" : "s"} referred back; the rest are signed or passed. Routine LOIs no longer interrupt.`
          : tally
            ? `Your agent has the book — ${tally.signed} signed, ${tally.passed} passed this month. Routine LOIs no longer interrupt.`
            : "Your agent has the book. They work the posted plan — 6% on what they sign. Routine LOIs no longer interrupt.");
      }
    } else {
      toast("You're handling leasing yourself again.");
    }
    set({ game: next });
    void persist(next);
  },

  drawCredit: (amt) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = drawLoc(game, parcels, amt);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Drawn. The meter is running.");
    void persist(r.s);
  },

  repayCredit: (amt) => {
    const { game } = get();
    if (!game) return;
    const r = repayLoc(game, amt);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast("Paid down.");
    void persist(r.s);
  },

  refreshSlots: async () => {
    const all = await listSaves();
    set({ slots: all.filter((m) => !isAutoSlot(m.slot)).sort((a, b) => b.savedAt - a.savedAt) });
  },

  saveTo: async (slot) => {
    const { game } = get();
    if (!game) return;
    // a save taken while the month is out would be the month before; and its
    // stamp is a write the hold would refuse after the file was already written
    if (simBusy()) { toast(HOLD_MSG, "err"); return; }
    // Stamp the island so Continue / a later load can rebuild the right coast.
    const stamped: GameState = {
      ...game,
      cityIsland: game.cityIsland ?? currentCity(),
      citySeed: game.citySeed ?? currentSeed(),
      citySize: game.citySize ?? currentSize(),
      cityDev: game.cityDev ?? currentDev(),
    };
    await saveGame(slot, stamped);
    set({ game: stamped });
    await get().refreshSlots();
    toast(`Saved to “${slot}”.`);
  },

  loadFrom: async (slot) => {
    const hasCuts = (g: GameState | null | undefined) => !!g && (!!g.cutOrder?.length
      || Object.values(g.plats ?? {}).some((p) => p.done) || (g.splits ?? []).some((sp) => sp.done)
      || Object.keys(g.growth?.unpacked ?? {}).length > 0);
    const { parcels } = get();
    if (simBusy()) { toast(HOLD_MSG, "err"); return; }
    const raw = await loadGame(slot);
    if (!raw || !parcels) { toast("That save wouldn't open.", "err"); return; }
    const prepared = prepareSaveForResume(raw);
    if (!prepared.ok) { toast(`That save can't be opened — ${prepared.reason}.`, "err"); return; }
    const saved = prepared.state;

    // A SAVE CARRIES ITS OWN TOWN.
    //
    // Rebuild the town it was played in when the seed (or island) does not
    // match what is live — same reload choreography as Continue.
    const savedSeed = saved.citySeed;
    const savedIsland = saved.cityIsland ?? currentCity();
    const here = get().game?.citySeed ?? currentSeed();
    const hereIsland = currentCity();
    if (
      (savedSeed !== undefined && savedSeed !== here)
      || savedIsland !== hereIsland
      // the same seed cut with a different street plan is a different town
      || (saved.cityPlan ?? 1) !== (get().game?.cityPlan ?? 1)
      // and so is the same seed with more or fewer parks
      || (saved.cityParks ?? "medium") !== (get().game?.cityParks ?? "medium")
      // and the same seed under the other street generator
      || (saved.cityStreets ?? "classic") !== (get().game?.cityStreets ?? "classic")
      // and the live table holds this game's cut lots (plats, splits, unpacked houses):
      // loaded over it, a save from earlier in the run would walk lots its plats have not
      // cut yet, and in another order. A rebuilt town has exactly the save's.
      || hasCuts(saved) || hasCuts(get().game)
    ) {
      toast(`Loading "${slot}" — rebuilding the town it was played in.`);
      try {
        sessionStorage.setItem(RESUME_FLAG, "1");
        sessionStorage.setItem(RESUME_SLOT, slot);
      } catch { /* private mode: the menu, with Continue offered */ }
      location.reload();
      return;
    }
    // Legacy saves with no seed fall back to the old fit test. BBL ids repeat
    // across seeds, so this is a weak check and only a fallback — a foreign
    // save with two holdings can pass it.
    if (savedSeed === undefined) {
      // a land developer's finished plats are deeds: put their lots in the table before asking (engine/landdev.ts)
      restoreCuts(saved, parcels);
      const fits = Object.keys(saved.holdings).every((b) => parcels[b])
        && saved.listings.every((l) => parcels[l.bbl]);
      if (!fits) { toast("That save was made on a different city — it can't be loaded here.", "err"); return; }
    }
    // The digest snapshot belongs to the campaign that was live before the
    // load — a waterfall diffed across two campaigns would be fiction. The
    // docket snoozes go with it: they are absolute months, and a snooze set
    // at month 100 would sit on a loaded month-50 save for four game years.
    set({ game: saved, selectedBBL: null, page: "none", prevForDigest: null, docketSnooze: {}, cardSeen: [] });
    // THE BRANCH NOT TAKEN. Rewind points later than the month just loaded
    // belong to a run that no longer exists; the next game-over card must not
    // offer them. The years from here on are re-stamped as this branch plays.
    cancelPersist();
    rewoundYears.clear();
    void (async () => {
      const pre = rewindPrefix(saved.seed);
      for (const m of await listSaves()) {
        if (m.slot.startsWith(pre) && m.month > saved.month) await deleteSave(m.slot);
      }
    })().catch(() => {});
    toast(`Loaded “${slot}”.`);
  },

  dropSave: async (slot) => {
    await deleteSave(slot);
    await get().refreshSlots();
    toast("Save deleted.");
  },

  // Testing money. Not a game mechanic — a debug lever, and it says so.
  devGrant: () => {
    const { game } = get();
    if (!game) return;
    const g: GameState = { ...game, cash: game.cash + 100_000_000 };
    g.news = [{ q: g.month, kind: "info", text: "DEV: $100.0M of testing capital wired in. This never happens in the real game." }, ...g.news];
    set({ game: g });
    void persist(g);
    toast("+$100M (testing).");
  },

  /**
   * A NEW RUN IS A NEW TOWN.
   *
   * It used to reroll the market on the same fixed map: the same blocks, the
   * same lot lines, the same buildings in the same places, so by the third
   * campaign you knew which corner was the good corner before you had bought
   * anything. Now the island stays and everything on it is re-cut — new
   * blocks, new parcels, new building stock, new vacant ground.
   *
   * Which island, how big and how built up are asked on the start screen now,
   * so this no longer takes them: it ends the campaign and goes back there.
   * Named saves are left alone — erase those on the Saves page if you mean to.
   */
  newRun: () => {
    // Reload rather than swapping the city under a live map. The map's init
    // effect builds its sources, its skyline and its opening camera from the
    // city it mounted with, and a game that is already running has a parcel
    // table, an adjacency graph and twenty years of state hanging off it. A
    // reload with no city to build is instant — the generation happens when
    // the player presses Break ground, not on the way to the menu.
    // Do not offer the campaign the player just chose to end as Continue.
    // Drop anything queued for the autosave first — the pagehide flush would
    // otherwise write the campaign just ended back into 'auto'.
    cancelPersist();
    void writeChain.finally(() => deleteSave(AUTO_SLOT)).finally(() => location.reload());
  },

  /**
   * BREAK GROUND. The town does not exist until this runs.
   *
   * Everything that identifies a town is settled first — island, size,
   * build-out, then the seed, in that order, because `rerollCity` and
   * `setSize` both key off the current island and rolling a seed on the wrong
   * one leaves the pair (island, seed) pointing at a town nobody asked for.
   */
  startRun: async (island, size, dev, cash0, setupIn, seedIn) => {
    // the region map is not playable (state/city.ts)
    if (island === REGION) { toast("The region map is not playable.", "err"); return; }
    // EVERY NEW GAME STARTS WITH THE CARDS ON (owner, Oct 2026): a switch
    // turned off in a past campaign, or a kind muted there, does not follow
    // the player into the next town.
    try { localStorage.setItem("bw:alerts", "on"); localStorage.setItem("bw:alerts-muted", "[]"); } catch { /* private mode */ }
    set({ phase: "generating", building: islandName(island), loadError: null, alertsOff: false, mutedAlerts: [] });
    await painted();
    try {
      setCity(island);
      setSize(size, island);
      // The opening bankroll is settled here with the rest of the town's
      // identity, before anything is generated — see START_CASH_CHOICES.
      const money = cash0 ?? currentCash0();
      setCash0(money);
      setDev(dev, island);
      // A SEED FROM THE SETUP PAGE replays or shares a world: the same seed on
      // the same island, size and build-out is the same town and the same
      // draws. Absent, a fresh one is rolled exactly as before.
      const seed = seedIn && seedIn >>> 0 ? seedIn >>> 0 : rerollCity();
      if (seedIn && seedIn >>> 0) setSeed(seed, island);
      // THE SETUP IS RECORDED ON THE SAVE, including the parts the store
      // applies itself (town, cash, goal), so Saves and the run record can say
      // which world this was. A default setup is bit-identical to none.
      const sandbox = !!setupIn?.sandbox;
      if (sandbox) pendingGoal.id = null;   // a sandbox is not scored
      const setup: Partial<GameSetup> = {
        ...(setupIn ?? {}), island, size, dev, cash0: money, goal: pendingGoal.id,
      };
      // THE TOWN AND THE ECONOMY ARE DEALT SEPARATELY. The seed above deals
      // the map; the run's own seed — which the era, the credit climate and
      // every market draw read — is fresh every game, so a shared or
      // replayed seed is the same town in a world nobody has seen (owner,
      // Oct 2026: the economy random every single time). The firm keeps the
      // name the setup page showed for this seed.
      if (!setup.firmName) setup.firmName = generateFirmName(seed).name;
      const runSeed = (crypto.getRandomValues(new Uint32Array(1))[0] || 1) >>> 0;
      // the town and its opening market, dealt together off the page's thread
      const parks = setupIn?.parks && setupIn.parks !== "medium" ? setupIn.parks : undefined;
      // every new town is Natural (owner, 2026-11-12); a written or fixed island ignores it
      const streets = setupIn?.streets === "classic" ? undefined : "natural" as const;
      const { built, parcels, game: dealt } = await buildTown(island, seed, size, dev, undefined, { runSeed, money, setup }, parks, streets);
      get().setData({
        parcels,
        adjacency: built.adjacency as Adjacency,
        manifest: built.manifest as DataManifest,
        city: built,
      });
      const g = dealt!;
      g.cityIsland = island;
      g.citySeed = seed;
      g.citySize = size;
      g.cityDev = dev;
      g.cityPlan = CITY_PLAN;
      if (parks) g.cityParks = parks;
      if (streets) g.cityStreets = streets;
      // HOW BIG THIS MARKET IS, counted rather than declared. A generated island
      // announces its scale through the size preset it was cut at; a
      // written-down city has no preset to read, so the economy sizes rivals
      // and lender hold caps off the plat itself. See engine/cityscale.ts.
      g.cityLots = Object.keys(parcels).length;
      if (pendingGoal.id) g.goal = newGoal(pendingGoal.id, g.month, g);
      // A NEW FIRM LEASES BY HAND until it says otherwise (owner, 2026-12-01:
      // "don't automatically start the game on autoleasing"). It was on by
      // default after a buy-and-hold playthrough lost stabilised buildings to
      // unanswered renewals (Oct 2026); Leasing → "New buildings join
      // auto-lease" turns it on, and any deed can be put on it.
      g.autoLeaseNew = false;
      set({ game: g, phase: "playing", building: null, resume: null, yearReviewY: null });
      persist(g);
    } catch (e) {
      set({ phase: "menu", building: null });
      get().setLoadError(`The city would not build (${(e as Error).message}). This is a bug — please report it.`);
    }
  },

  /**
   * PICK IT BACK UP. The save carries its own town, so this rebuilds from the
   * save's (island, seed, size, build-out) and not from whatever this browser
   * last chose — the two disagree the moment you start a run on the other
   * island and then come back.
   */
  openSlot: async (slot) => {
    const r = await resumeFromSlot(slot);
    if (!r) { toast("That save wouldn't open.", "err"); return; }
    set({ resume: r });
    await get().continueRun();
  },

  continueRun: async () => {
    const r = get().resume;
    if (!r) return;
    set({ phase: "generating", building: islandName(r.island), loadError: null });
    await painted();
    try {
      const raw = await loadGame(r.slot);
      const prepared = raw ? prepareSaveForResume(raw) : null;
      if (!prepared?.ok) {
        set({ phase: "menu", building: null, resume: null });
        toast("That campaign is from an older build and can't be opened.", "err");
        return;
      }
      const saved = prepared.state;
      setCity(r.island);
      setSeed(r.seed, r.island);
      setSize(r.size, r.island);
      setDev(r.dev);
      // an old save is a plan-1 town: rebuild the streets it was played on
      const { built, parcels } = await buildTown(r.island, r.seed, r.size, r.dev, saved.cityPlan ?? 1, undefined, saved.cityParks, saved.cityStreets);
      // THE CUT LOTS FIRST (engine/sim.ts restoreCuts): a region save holds plat lots, split
      // lots and unpacked houses that the generator does not cut, and its listings and deeds
      // name them. Asked before they were put back, the gate below refused every region
      // campaign with a lot on the tape (test/region-longrun.mjs: seeds 1 and 2 at year 25).
      // In the order they were cut, because that order is the order the engine walks the town.
      restoreCuts(saved, parcels);
      // A save only fits if every deed in it exists in THIS town. It should,
      // because the town was rebuilt from the save's own three fields — this
      // catches a generator change that moved the lot lines under an old
      // campaign, which is the one case where continuing would hand back a
      // portfolio of parcels that are not there.
      const fits = Object.keys(saved.holdings).every((b) => parcels[b])
        && saved.listings.every((l) => parcels[l.bbl]);
      if (!fits) {
        set({ phase: "menu", building: null, resume: null });
        toast("That campaign's town no longer builds the same way — it can't be continued.", "err");
        return;
      }
      get().setData({
        parcels,
        adjacency: built.adjacency as Adjacency,
        manifest: built.manifest as DataManifest,
        city: built,
      });
      set({ game: saved, phase: "playing", building: null, yearReviewY: null });
    } catch (e) {
      set({ phase: "menu", building: null });
      get().setLoadError(`The city would not build (${(e as Error).message}). This is a bug — please report it.`);
    }
  },
})));

// handle for automated playtests and screenshots, same as window.__map
(window as unknown as { __store?: typeof useStore }).__store = useStore;


export function derivedNetWorth(): number {
  const { game, parcels } = useStore.getState();
  if (!game || !parcels) return 0;
  return netWorth(game, parcels);
}

export function derivedQuarterCF(): number {
  const { game, parcels } = useStore.getState();
  if (!game || !parcels) return 0;
  return portfolioMonthlyCF(game, parcels);
}

export async function fetchGzJson(url: string) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${url.split("/").pop()} ${r.status}`);
  const buf = await r.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Response(buf).body!.pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }
  // some hosts transparently decode .gz via Content-Encoding — already JSON
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * BOOT TO A MENU, NOT INTO A TOWN.
 *
 * Booting costs one IndexedDB read and generates nothing. Continue is offered
 * from the newest autosave or named snapshot.
 */
const SAVE_GEN_KEY = "bw:saveGen";

/**
 * EACH PLAYABLE BUILD RETIRES THE PREVIOUS CAMPAIGN.
 *
 * `pnpm package` writes `build.json` with a fresh `saveGen`. Same origin
 * (localhost from the launcher) would otherwise keep IndexedDB saves from the
 * last zip under different rules. When the stamp changes, wipe every slot once
 * and remember the new stamp. Dev servers with no `build.json` leave saves alone.
 */
async function retireSavesIfNewBuild(): Promise<void> {
  try {
    const r = await fetch(new URL("build.json", document.baseURI), { cache: "no-store" });
    if (!r.ok) return;
    const body = (await r.json()) as { saveGen?: string };
    if (!body.saveGen) return;
    let prev: string | null = null;
    try { prev = localStorage.getItem(SAVE_GEN_KEY); } catch { /* private mode */ }
    if (prev === body.saveGen) return;
    await clearAllSaves();
    try { localStorage.setItem(SAVE_GEN_KEY, body.saveGen); } catch { /* private mode */ }
  } catch {
    /* no stamp or no IDB: keep whatever is there */
  }
}

async function resumeFromSlot(slot: string): Promise<Resume | null> {
  const raw = await loadGame(slot);
  if (!raw) return null;
  const prepared = prepareSaveForResume(raw);
  if (!prepared.ok) return null;
  const g = prepared.state;
  return {
    slot,
    island: g.cityIsland ?? currentCity(),
    seed: g.citySeed! >>> 0,
    size: g.citySize ?? currentSize(),
    dev: g.cityDev ?? currentDev(),
    month: g.month,
    cash: g.cash,
    savedAt: Date.now(),
  };
}

export async function bootMenu() {
  await retireSavesIfNewBuild();

  let resume: Resume | null = null;
  // A save store that will not open is a reason to offer a new town, never a
  // reason to sit on "looking for a game in progress" forever. Private-mode
  // browsers land here.
  try {
    const metas = await listSaves();
    // Newest state first: usually the debounced autosave, but a named snapshot
    // written later is equally valid. Continue means "where I last left off."
    const latest = metas.sort((a, b) => b.savedAt - a.savedAt);
    for (const m of latest) {
      const r = await resumeFromSlot(m.slot);
      if (!r) continue;
      resume = { ...r, savedAt: m.savedAt };
      break;
    }
  } catch { /* no save store: there is nothing to continue, and that is fine */ }
  useStore.setState({ resume, phase: "menu" });

  // LOADING A NAMED SAVE FROM ANOTHER TOWN COMES BACK THROUGH HERE.
  // `loadFrom` stashes the slot and reloads so the town can rebuild cleanly.
  let asked = false;
  let askedSlot: string | null = null;
  try {
    asked = sessionStorage.getItem(RESUME_FLAG) === "1";
    askedSlot = sessionStorage.getItem(RESUME_SLOT);
    if (asked) sessionStorage.removeItem(RESUME_FLAG);
    if (askedSlot) sessionStorage.removeItem(RESUME_SLOT);
  } catch { /* private mode: the menu is the honest place to land */ }
  if (asked && askedSlot) {
    const r = await resumeFromSlot(askedSlot);
    if (r) {
      useStore.setState({ resume: r });
      await useStore.getState().continueRun();
    }
  } else if (asked && resume) {
    await useStore.getState().continueRun();
  }
}

// THE NEXT MONTH, CLOSED WHILE THE PLAYER READS (state/simClient.ts). A moment
// after the campaign stops changing — the month landed, its cards and saves
// settled, or the player's last decision went in — the second worker starts on
// the month after it. Advance on that same state is then instant; any change
// to `game` drops the guess and primes again from the new state.
useStore.subscribe((st, prev) => {
  if (st.autoplay !== prev.autoplay || st.advancing !== prev.advancing || st.ticking !== prev.ticking) persistWhenStill();
});

let aheadTimer: ReturnType<typeof setTimeout> | null = null;
useStore.subscribe((st, prev) => {
  if (st.game === prev.game && st.parcels === prev.parcels) return;
  if (aheadTimer !== null) clearTimeout(aheadTimer);
  aheadTimer = setTimeout(() => {
    aheadTimer = null;
    const now = useStore.getState();
    if (!now.game || !now.parcels || now.game.gameOver || simBusy()) return;
    primeAhead(now.game, now.parcels, now.bbls, now.adjacency);
  }, 300);
});

// LOTS CUT MID-GAME (engine/landdev.ts). When a plat finishes, the engine puts its lots in the
// worker's parcel table; this puts them in the page's, draws them and their streets on the map, and
// hands the map the new city. Per plat, once: a reload, whose
// table already holds the lots, still gets them drawn. The city remembers which plats it has drawn.
useStore.subscribe((st) => {
  const g = st.game, parcels = st.parcels, city = st.city as (GeneratedCity & { platsDrawn?: string[] }) | null;
  if (!g?.plats || !parcels || !city) return;
  const added = restoreCuts(g, parcels, st.bbls);
  const drawn = new Set(city.platsDrawn ?? []);
  const todo = Object.values(g.plats).filter((pl) => pl.done && !drawn.has(pl.parent) && parcels[pl.parent]?.tract);
  if (!todo.length) { if (added.length) useStore.setState({ bbls: [...st.bbls] }); return; }
  const fc = city.parcelFeatures as GeoJSON.FeatureCollection, ctx = city.context as GeoJSON.FeatureCollection;
  const retired = new Set(Object.keys(g.platted ?? {}));
  const feats = fc.features.filter((f) => !retired.has(String(f.properties?.bbl)));
  const roads: GeoJSON.Feature[] = [];
  const vols: unknown[] = [];
  for (const plat of todo) {
    const parent: import("@/data/types").ParcelRecord = parcels[plat.parent];
    // A DESIGNED PLAT is redrawn from its design (engine/platdesign.ts, citygen platDesignLL): the same
    // lots, and what its amenities put on the ground — the association's parks as park ground with trees,
    // the pond, the trail, the clubhouse as a small volume — for the map
    const designed = plat.template === "design" && plat.design
      ? platDesignLL(parent.tract!, designRecipe(plat.design, parent.buildableSf ?? parent.lotArea)) : null;
    const geo = designed ?? platTractLots(parent.tract!, plat.lotSf);
    if (designed) {
      const ring = (r: [number, number][]) => [[...r, r[0]]];
      const byAmen = new Map<number, [number, number][][]>();
      for (const pk of designed.parks) {
        roads.push({ type: "Feature", geometry: { type: "Polygon", coordinates: ring(pk.ring) }, properties: { kind: "park" } });
        const k = pk.amen < 0 ? 0 : pk.amen + 1;
        (byAmen.get(k) ?? byAmen.set(k, []).get(k)!).push(pk.ring);
      }
      for (const [k, rings] of byAmen) {
        const bbl = String(6e9 + (parent.tract!.id % 1e5) * 1e4 + 9000 + k), rec = parcels[bbl];
        if (rec) feats.push({ type: "Feature", id: Number(bbl), geometry: { type: "MultiPolygon", coordinates: rings.map(ring) }, properties: { bbl, address: rec.address, class: rec.class, zone: rec.zoneDist, landpsf: 0 } });
      }
      if (designed.pond.length) roads.push({ type: "Feature", geometry: { type: "Polygon", coordinates: ring(designed.pond) }, properties: { kind: "pond" } });
      for (const b of designed.bulbs) roads.push({ type: "Feature", geometry: { type: "Polygon", coordinates: ring(b) }, properties: { kind: "pavement" } });
      for (const t of designed.trails) roads.push({ type: "Feature", geometry: { type: "LineString", coordinates: t }, properties: { kind: "parkpath" } });
      for (const t of designed.trees) roads.push({ type: "Feature", geometry: { type: "Point", coordinates: t }, properties: { kind: "tree" } });
      const yr = START_YEAR + Math.floor(g.month / 12);
      designed.volumes.forEach((v) => vols.push({ b: String(6e9 + (parent.tract!.id % 1e5) * 1e4 + 9000 + v.amen + 1), c: "retail", y: yr, z0: 0, z1: v.h, r: v.ring, t: 1 }));
    }
    geo.lots.forEach((l, i) => {
      const bbl = lotBbl(parent, i + 1), rec = parcels[bbl];
      if (!rec) return;
      feats.push({ type: "Feature", id: Number(bbl), geometry: { type: "Polygon", coordinates: [[...l.ring, l.ring[0]]] }, properties: { bbl, address: rec.address, class: rec.class, demand: rec.demandScore, landpsf: rec.landPsf, zone: rec.zoneDist } });
    });
    // the local streets: a 9 m carriageway (the region's local street) and its centreline
    for (const line of geo.streets) {
      roads.push({ type: "Feature", geometry: { type: "LineString", coordinates: line }, properties: { kind: "centerline", w: 9, mk: 0, cls: "local" } });
      for (let k = 0; k + 1 < line.length; k++) {
        const a = line[k], b = line[k + 1];
        const kx = 111320 * Math.cos((a[1] * Math.PI) / 180), ky = 111320;
        const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, L = Math.hypot(dx, dy) || 1;
        const ox = ((-dy / L) * 4.5) / kx, oy = ((dx / L) * 4.5) / ky;
        const ring: [number, number][] = [[a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], [b[0] - ox, b[1] - oy], [a[0] - ox, a[1] - oy]];
        roads.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] }, properties: { kind: "pavement" } });
      }
    }
  }
  useStore.setState({
    city: {
      ...city, platsDrawn: [...drawn, ...todo.map((pl) => pl.parent)], parcelFeatures: { ...fc, features: feats }, context: { ...ctx, features: [...ctx.features, ...roads] },
      ...(vols.length ? { buildings3d: [...((city as unknown as { buildings3d: unknown[] }).buildings3d ?? []), ...vols] } : {}),
    } as GeneratedCity,
    bbls: [...st.bbls],
  });
});

// LOTS SPLIT MID-GAME (engine/lotsplit.ts). A recorded split's lots go into the page's parcel table and
// BBL list (the worker's own table did this at the top of the month), its rings replace the parent's
// on the map — cut from the parent's ring by the recipe's lines, in the order recorded — and the map is
// handed the new city. Per split, once; a reload redraws them all.
useStore.subscribe((st) => {
  const g = st.game, parcels = st.parcels, city = st.city as (GeneratedCity & { splitsDrawn?: number[] }) | null;
  if (!g?.splits?.length || !parcels || !city) return;
  const added = restoreCuts(g, parcels, st.bbls);
  const drawn = new Set(city.splitsDrawn ?? []);
  const todo = g.splits.filter((sp) => sp.done && !drawn.has(sp.id));
  if (!todo.length) { if (added.length) useStore.setState({ bbls: [...st.bbls] }); return; }
  const fc = city.parcelFeatures as GeoJSON.FeatureCollection;
  const props = (b: string) => {
    const r = parcels[b];
    return r ? { bbl: b, address: r.address, class: r.class, demand: r.demandScore, landpsf: r.landPsf, zone: r.zoneDist } : null;
  };
  type FC = Parameters<typeof siteGeometry>[0];
  const feats = applySplitFeatures(fc.features as unknown as FC["features"], todo, props, city.context as FC) as unknown as GeoJSON.Feature[];
  useStore.setState({
    city: { ...city, splitsDrawn: [...drawn, ...todo.map((x) => x.id)], parcelFeatures: { ...fc, features: feats } } as GeneratedCity,
    bbls: [...st.bbls],
  });
});

// ROADS BUILT MID-GAME (engine/roads.ts, the region's growth): a widened arterial or a freeway segment
// the state opened is drawn as a carriageway and its centreline, once, and the new city goes to the map,
// the same way a plat's streets do. The city remembers what it drew.
useStore.subscribe((st) => {
  const g = st.game, city = st.city as (GeneratedCity & { roadsDrawn?: string[] }) | null;
  if (!g?.growth?.roads?.opened.length || !city) return;
  const drawn = new Set(city.roadsDrawn ?? []);
  const todo = roadFeatures(g).filter((r) => !drawn.has(`${r.kind}:${r.id}`));
  if (!todo.length) return;
  const ctx = city.context as GeoJSON.FeatureCollection;
  const add: GeoJSON.Feature[] = [];
  for (const r of todo) {
    add.push({ type: "Feature", geometry: { type: "LineString", coordinates: r.pts }, properties: { kind: "centerline", w: r.w, mk: 0, cls: r.cls, built: r.m } });
    for (let k = 0; k + 1 < r.pts.length; k++) {
      const a = r.pts[k], b = r.pts[k + 1];
      const kx = 111320 * Math.cos((a[1] * Math.PI) / 180), ky = 111320;
      const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, L = Math.hypot(dx, dy) || 1;
      const ox = ((-dy / L) * r.w / 2) / kx, oy = ((dx / L) * r.w / 2) / ky;
      const ring: [number, number][] = [[a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], [b[0] - ox, b[1] - oy], [a[0] - ox, a[1] - oy]];
      add.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] }, properties: { kind: "pavement" } });
    }
  }
  useStore.setState({
    city: { ...city, roadsDrawn: [...drawn, ...todo.map((r) => `${r.kind}:${r.id}`)], context: { ...ctx, features: [...ctx.features, ...add] } } as GeneratedCity,
  });
});
