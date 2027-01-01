import { askAgain, reopensM } from "@/shared/acquire";
import { startTransition } from "react";
import { recapBuyout } from "@/iface/gen/recap";
import { cancelRaise, closeRaiseNow } from "@/iface/gen/raise";
import { create, type StateCreator } from "zustand";
import type { Adjacency, DataManifest, ParcelTable } from "@/data/types";
import type { AutoCaps } from "@/shared/types/engine/leasing";
import type { Alert, Tenant } from "@/shared/types/engine/types";
import type { GameState, Contract, DevUse, UseMix, BuiltClass, BtsCommitment, DevDraft, SaleInstructions, BuildingDesign } from "@/shared/engineTypes";
import { portfolioMonthlyCF, hangUpOnCall, monthCashBit } from "@/iface/gen/sim";
import { fitsTown, openingState, rebuildTown } from "@/state/townIdentity";
import { dropNativeMonth, nativeLaneTown, nativeRestoreCuts } from "@/state/nativeMonth";
import { nativeEngine } from "@/godot/engineClient";
import { MILESTONES } from "@/shared/sim";
import { letterSigned } from "@/state/leaseNews";
import { marketTurn, monthLines, newDeliveries, newExits, newsLine, saidLines, type NewsRow } from "@/state/monthNews";
import { cityDeliveriesThisMonth } from "@/iface/gen/cycleDigest";
import { deliveryWorthCeremony } from "@/iface/gen/deliveryNotice";
import { newLook } from "@/ui/look";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { routeAttention } from "@/ui/attentionRoute";
import { openViewOn } from "@/ui/deskView";
import { buyListing, buyOffMarket, submitBlindBid, approachOwner, counterOffMarket, listForSale, delist, acceptSaleOffer, declineSaleOffer, setSaleInstructions, counterSale, counterBid, counterAll, repriceListing, startRenovation, setBroker, setBrokerAll, assembleLots, offerGroundLease, pullGroundOffer, bestAndFinal, acceptBid } from "@/iface/gen/actions";
import type { BuyProduct } from "@/shared/types/engine/actions";
import { negotiate, acceptCounter, walkAway, closeDeal } from "@/iface/gen/acquire";
import { respondLOI, answerAsk, loiNeedsPrincipal, buildSpecSuites, blendExtend, buyOutTenants, setLeasingHold, setMinLeaseSf, setMinLeaseSfAll, setAutoLease, setAutoCaps, setBuildingAutoCaps, depositsHeld } from "@/iface/gen/leasing";
import type { LOIAction } from "@/shared/types/engine/leasing";
import { cureWorkout, requestForbearance, deedInLieu, serviceWorkout } from "@/iface/gen/workout";
import { fileTaxAppeal } from "@/iface/gen/tax";
import { buyNote, modifyNote, fileOnNote, sellNote, discountedPayoff } from "@/iface/gen/notes";
import { fundPrivateAsk, declinePrivateAsk, acceptPrivateBorrowQuote, declinePrivateBorrowQuote } from "@/iface/gen/privateCredit";
import { listPortfolio, repricePortfolio, counterPortfolio, acceptPortfolioBid, delistPortfolio, setPortfolioInstructions, counterAllPortfolio, portfolioBestAndFinal, declinePortfolioBid } from "@/iface/gen/portfolio";
import { buyPortfolio, offerStreetBook, acceptStreetBook } from "@/iface/gen/portfoliosale";
import { offerTakePrivate } from "@/iface/gen/takeprivate";
import { contestLandmark } from "@/iface/gen/zoning";
import { refinance, buyRateCap, payOffLoan, payOffMezz, paydownLoan, placeMezz } from "@/iface/gen/debt";
import { sellLandLeaseBack, buyLandBack } from "@/iface/gen/leasehold";
import { buyOutPartner } from "@/iface/gen/jv";
import { drawLoc, locLimit, locRate, repayLoc } from "@/iface/gen/credit";
import { openFacility, refinanceFacility, repayFacility, releaseFromFacility } from "@/iface/gen/facility";
import { raiseFund, callFundCapital, distributeFund, lendToFund, stopFundJob, buyFromFund } from "@/iface/gen/fund";
import { clearBuildToSuit, proposeBuildToSuit, startDevelopment, startPrograms, setStance, setFlatsPricing, setFlatsTerms, setOps, setStanding, setOpsPolicy, clearAndBuild, clearAndConvert, clearAndDemolish } from "@/iface/gen/dev";
import type { StandingOrders } from "@/shared/types/engine/dev";
import { netWorth, resolveRec, ownedHoldingValue } from "@/iface/gen/value";
import { lastReadings, nwOf, standingOf } from "@/ui/derive";
import { CAUSES, nwMoveOf } from "@/ui/why/nwMove";
import { usd as usdShort, usdExact as usdFull, usdSigned, pctSigned } from "@/ui/format";
import { placeName } from "@/ui/placeName";
import { periodRecap, firmTier } from "@/iface/gen/standing";
import { goalDef, newGoal, goalProgress } from "@/iface/gen/goals";
import type { GoalId } from "@/shared/types/engine/goals";
import { isLive } from "@/shared/goals";
import { firmYear, grew, lastYear, yearsAtRank } from "@/shared/years";
import type { GameSetup } from "@/shared/engineTypes";
import { isIronman } from "@/shared/setup";
import { prepareResume } from "@/state/nativeLoad";
import { newsWaiting, putAway, withoutNewsAway } from "@/state/newsAway";
import { loadSave, saveGame as writeSave, listSaves, deleteSave, keepTownBeside, hasCuts, peekSave, saveRecord, type SaveMeta, type SaveTown } from "@/state/saves";
import { keepOf, keepTown, lotsChanged, sameLots, townOf, type TownKeep } from "@/state/townKeep";
import { REGION_SAVE_REFUSAL, versionRefusal } from "@/shared/save";
import { autosaveEvery } from "@/state/autosave";
import { currentCity, currentSeed, setSeed, rerollCity, setCity, currentSize, setSize, currentDev, setDev, currentCash0, setCash0 } from "@/state/city";
import { cityList, cityName, CITY_PLAN, type GeneratedCity } from "@/citygen/index.mjs";
import { siteGeometry, applySplitFeatures } from "@/shared/lotsplitGeom";
import { cutTownAhead, cutTownOffThread, townAhead } from "@/state/townClient";
import { cityUp, offerCity, riseNow, setRise } from "@/state/cityRise";
import { nativeNewGame, nativeNewGameOn, setupRead } from "@/state/nativeNewGame";
import type { TownRequest } from "@/state/townWorker";
import { dropNativeGuess, monthOffThread, primeAhead, spanOffThread } from "@/state/simClient";
import { BENCH, benchRunSeed } from "@/godot/bench";
import { actionWaiting, runAction as dispatchAction, runEach, sayUnanswered, type Each } from "@/state/nativeActions";
import { holdReadsForMonth, pendingNativeReads, settleReads } from "@/state/nativeReads";
import { withReadStatus } from "@/iface/runtime";
import { landRun, POOL } from "@/state/moneyAhead";
import type { MoneyCard, MonthNote } from "@/state/moneyCards";

export type DesignCamOp = "left" | "right" | "up" | "down" | "in" | "out" | "reset";
export type Lens = "none" | "value" | "land" | "demand" | "owners" | "sites" | "demandSites" | "leases" | "vacancy" | "pencils" | "listings";
/** Map emphasis filter — dims non-matching massing; never hides the city. */
export type MapFilter = "all" | "owned" | "construction" | "firm";
export type GraphicsQuality = "low" | "medium" | "high" | "max" | "extreme" | "ultra";
export const renderScales = [0, 85, 100, 125, 150, 200] as const;
/** "photo" is the city's look (New or Before, godot/photo_look.gd), the rest are effects that cost frame rate. */
export const graphicsEffects = ["photo", "shadows", "ao", "ssr", "gi", "fog", "exposure", "glow", "grade"] as const;
export type GraphicsOverrides = {
  scale: typeof renderScales[number]; // 0 follows the preset
  aa: "auto" | "fsr2" | "fxaa" | "off";
  sharpness: "auto" | "off" | "soft" | "strong";
  disabled: (typeof graphicsEffects[number])[];
};
const presetDefaults: GraphicsOverrides = { scale: 0, aa: "auto", sharpness: "auto", disabled: [] };
/** What choosing a preset puts back: everything but the city's look, which is a taste and not a speed. */
const presetKeepsLook = (v: GraphicsOverrides): GraphicsOverrides =>
  v.disabled.includes("photo") ? { ...presetDefaults, disabled: ["photo"] } : presetDefaults;
function readGraphicsOverrides(): GraphicsOverrides {
  try {
    const v = JSON.parse(localStorage.getItem("bw:graphics-overrides") ?? "{}");
    return {
      scale: renderScales.includes(v.scale) ? v.scale : 0,
      aa: v.aa === "fxaa" || v.aa === "off" || (v.aa === "fsr2" && v.scale === 100) ? v.aa : "auto",
      sharpness: ["soft", "off", "strong"].includes(v.sharpness) ? v.sharpness : "auto",
      disabled: graphicsEffects.filter((id) => Array.isArray(v.disabled) && v.disabled.includes(id)),
    };
  } catch { return presetDefaults; }
}
/** The desktop app's window (Settings, Display; src/godot/bridge.ts sends it to Godot's shell.gd set_display). */
export type DisplayMode = "windowed" | "fullscreen";
/** A scheme being designed: drawn finished, on its lot, in the 3D city. */
export interface DesignPreview {
  product?: string;
  spec?: number; grades?: import("@/data/types").BuildGrades;
  bbl: string; use: DevUse; floors: number; cov: number; design: BuildingDesign;
  /** what the engine will record at delivery: the class the mix makes it, ground-floor trade, the year it completes */
  cls?: string; shops?: boolean; year?: number;
  /** the building that stands there now, as the city draws it: the rest of the scheme is not read */
  stands?: boolean;
}
export type LoiDraft = { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number };
/** The desks on a property's full page. Mirrors ui/panels/shared PropTab. */
export type PropertyTab = "summary" | "leasing" | "money" | "ops" | "deal" | "build" | "history" | "ask" | "works" | "paydown";

export type Page = "none" | "portfolio" | "deals" | "market" | "buildings" | "players" | "economy" | "books" | "news" | "leasing" | "debt" | "investors" | "property" | "saves" | "notes" | "settings" | "primer" | "firm" | "rankings" | "banks" | "industries" | "land" | "brokers" | "orders";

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
  /** What else its town is cut from, where the save's record says (state/saves.ts SaveTown). */
  town?: SaveTown;
  /** The run plays under ironman save rules (engine/setup.ts). */
  ironman?: boolean;
  /** The game has ended: nothing to go on with, only its result to read. */
  over?: boolean;
  /** The game itself, as the engine held it when the page died (state/pageBack.ts): the slot is not read. */
  state?: GameState;
  /** The player was told that its city came out another way, and opens it so. */
  anyway?: boolean;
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
  demandTransit: boolean;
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
  toast: {
    text: string; kind: "ok" | "err" | "critical"; at: number; attnKey?: string;
    /** Why the clock stopped. `bare`: the same without the reason, for when a card on the screen already gives it. */
    stop?: boolean; bare?: string;
    /** The line still up is of a game just left. */
    alone?: boolean;
  } | null;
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
  /** The ids of the alerts put away (state/newsAway.ts). */
  newsAway: number[];
  markCardSeen: (key: string) => void;
  fps: number;
  /** How long the last month took, start to on-screen, ms (the performance panel). */
  lastMonthMs: number;
  loadError: string | null;
  /** boot → menu → generating → playing. See Phase. */
  phase: Phase;
  /** The campaign the start screen can go back to, or null if there is none. */
  resume: Resume | null;
  /** A save whose city did not come out as it was: the start screen asks before it opens. The counts, where the save kept its lots. */
  townOdd: { run: Resume; changed?: number; of?: number; yours?: number } | null;
  /** The town being generated right now, so the screen can say what it is doing. */
  building: string | null;
  /** Select it; from anywhere but the map itself the camera goes there too (owner). */
  select: (bbl: string | null) => void;
  hover: (bbl: string | null) => void;
  /** Select it AND take the camera there. */
  focus: (bbl: string, closePanel?: boolean) => void;
  /** The next building of a list in the place of this one: Back still goes to the list. */
  stepTo: (bbl: string) => void;
  /** Route an attentionItems key to the right desk / parcel. */
  openAttention: (key: string) => void;
  /** Prior game snapshot for cycle digest deltas (UI only, not saved). */
  prevForDigest: GameState | null;
  /** What happened to the player's money, waiting to be read (state/moneyCards.ts), and the month's own lines for Open items. */
  moneyCards: MoneyCard[];
  monthNotes: MonthNote[];
  /** The month's news, on the card in the corner (LeaseToasts.tsx): it leaves by itself and wants nothing. */
  monthNews: { m: number; rows: NewsRow[] } | null;
  /** What the months you just played did to your cash, over the figure for a moment (TopBar.tsx). */
  cashStep: { text: string; up: boolean; at: number } | null;
  dismissMoneyCard: (key: string) => void;
  /** Non-blocking delivery ceremony payload. */
  deliveryCeremony: {
    bbl: string; address: string; use: string; sf: number; floors?: number; value?: number; rival?: boolean;
    /** Who built it, when that was not you. */
    builder?: string;
    /** Your own delivery: the all-in basis the holding now carries, and the lease-up read. */
    basis?: number; monthsToLet?: number | null; letPct?: number;
  } | null;
  /** More of your own buildings that opened, behind that one. */
  deliveriesWaiting: NonNullable<AppState["deliveryCeremony"]>[];
  dismissDeliveryCeremony: () => void;
  /** The year whose review card is up, if any (UI only). See standing.ts. */
  yearReviewY: number | null;
  /** The year card is drawn only when asked for — a December no longer stops the clock. */
  yearReviewOpen: boolean;
  /** What the lease you just signed cost you, for its card in the corner (LeaseToasts.tsx). */
  leaseNote: { m: number; bbl: string; name: string; text: string } | null;
  openYearReview: (y?: number) => void;
  dismissYearReview: () => void;
  /** Milestones reached in the last advance, for the banner (UI only). */
  milestoneFlash: string[] | null;
  /** The run's goal was just met or missed (UI only). */
  goalCard: "done" | "failed" | null;
  /** Sales closed and not yet read, oldest first: the index into game.exits, and the cash it put in the account (UI only). */
  exitCards: { i: number; cash?: number; fund?: boolean }[];
  /** Your fund just closed its raise (UI only). */
  fundCard: boolean;
  dismissExitCard: () => void;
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
  /** The page a property file was opened from: the rail lights its desk (playtest P1: a buy file opened from Market lit Portfolio). */
  fileFrom: Page | null;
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
  setBuyBox: (b: import("@/shared/types/engine/buybox").BuyBox | undefined, was?: import("@/shared/types/engine/buybox").BuyBox) => void;
  /** Take on a new goal mid-run; a decided one moves to the record. */
  setGoal: (id: GoalId | null) => Promise<void>;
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
  counterOff: (bbl: string, px?: number) => Promise<void>;
  buy: (bbl: string, product: BuyProduct, lev?: number, bid?: number) => void;
  buyOff: (bbl: string, product: BuyProduct, lev?: number, bid?: number) => void;
  /** Blind off-market bid — a number only; financing comes after they take it. */
  bidBlind: (bbl: string, bid: number) => Promise<void>;
  approach: (bbl: string) => Promise<void>;
  /** One letter to the owner of every shortlisted property that is not for sale and has not answered you. */
  writeOwners: () => Promise<void>;
  respondLoi: (id: number, action: LOIAction, fund?: boolean, counter?: { rentPsf?: number; tiPsf?: number; freeM?: number; bumpPct?: number; termM?: number; bestFinal?: boolean }) => Promise<{ ok: boolean; msg: string }>;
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
  /** The names on the map (neighbourhoods, parks, stations, civic buildings): on unless switched off on the map's bar. */
  placeNames: boolean;
  setPlaceNames: (v: boolean) => void;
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
  /** The Saves page offers testing money (Settings, off unless switched on). */
  testMoney: boolean;
  setTestMoney: (v: boolean) => void;
  /** The performance box (ui/PerfPanel.tsx) has its button on the screen (Settings, off unless switched on). */
  perfOn: boolean;
  setPerfOn: (v: boolean) => void;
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
  graphicsOverrides: GraphicsOverrides;
  setGraphicsOverrides: (v: GraphicsOverrides) => void;
  setGraphics: (q: GraphicsQuality) => void;
  display: DisplayMode;
  setDisplay: (d: DisplayMode) => void;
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
  /** The open business page lies over the letter it was opened from (biz.css), not under it. */
  bizOver: boolean;
  openBiz: (fid: number | null, over?: boolean) => void;
  /** The industry the Markets → Industries view is showing its supply chain for. */
  industryFocus: string | null;
  /** Counts the picks, so the view brings an industry to hand even when it was the last one picked. */
  industryPicks: number;
  openIndustry: (id: string | null) => void;
  /**
   * MARK THE OLDEST INTERRUPTION READ.
   *
   * The engine pushes onto `game.alerts` and the modal shows the oldest one not put away: there is exactly one on
   * screen. What is put away is noted beside the game (state/newsAway.ts), which stays the same game to the engine.
   *
   * It goes through the store rather than `useStore.setState` at the call site
   * because dismissing has to STICK: a save is written without it, so a card read does not come back with a load.
   */
  /** Put away the alert on screen (`id`: the first one, noted at the click). */
  dismissAlert: (id?: number) => void;
  /** Alerts that do not take the screen pass as a line in the toast lane; the ones that `stays` names are kept, the ones
   *  that `quiet` names go without a word. */
  passAlerts: (stays: (a: Alert) => boolean, quiet?: (a: Alert) => boolean) => void;
  /**
   * HANG UP ON ONE OFF-MARKET FILE. See `hangUpOnCall` in engine/sim.ts for
   * what it does to the record and, more to the point, what it refuses to do.
   */
  hangUpCall: (bbl: string) => void;
  /** true: the loan closed. */
  refi: (bbl: string, product: string, lev?: number) => Promise<boolean>;
  /** Cordage mezz behind a bank senior — Phase C private-credit stack. */
  placeMezz: (bbl: string) => void;
  /** Retire a mortgage with cash (and the line if needed) — balance + prepay penalty. */
  payOffLoan: (bbl: string) => void;
  payOffMezz: (bbl: string) => void;
  /** true: it was paid. */
  paydownLoan: (bbl: string, amount: number) => Promise<boolean>;
  sellLandLeaseBack: (bbl: string) => void;
  buyOutPartner: (bbl: string) => void;
  buyLandBack: (bbl: string) => void;
  recapBuyout: (bbl: string) => void;
  cancelRaise: (bbl: string) => void;
  closeRaiseNow: (bbl: string) => void;
  develop: (bbl: string, use: DevUse, floors: number, coverage: number, contract: Contract, ltcWanted?: number, custom?: { mix?: UseMix; suites?: Partial<Record<BuiltClass, number>>; bts?: BtsCommitment; groundRetail?: "auto" | "on" | "off"; design?: BuildingDesign; takeout?: "float" | "cap" | "fixed"; syndicate?: { outside: number }; product?: import("@/shared/types/engine/products").ProductKey; grades?: import("@/data/types").BuildGrades }, lender?: string, spec?: number, /** the building there is cleared and demolished first */ clear?: boolean) => void;
  /** The scheme on the Build desk, drawn on its lot in the 3D city while you design it. */
  designPreview: DesignPreview | null;
  /** The landmark forms the previewed lot can hold, as the 3D city drew it (null until it has). */
  designSigFits: string[] | null;
  setDesignPreview: (p: DesignPreview | null) => void;
  /** The tier picked in the step editor, as fractions of its height, lit in the desk's 3D model. */
  designTier: { f0: number; f1: number } | null;
  setDesignTier: (t: { f0: number; f1: number } | null) => void;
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
  /** What you picked on each property you are buying. Kept while the game is open, never saved. */
  buyDraft: Record<string, BuyDraft>;
  setBuyDraft: (bbl: string, patch: BuyDraft) => void;
  proposeBts: (bbl: string, use: DevUse, floors: number, coverage: number, termY?: number) => void;
  clearBts: (bbl: string) => void;
  convertUse: (bbl: string, target: "multifamily" | "mixed", mix?: UseMix) => void;
  offer: (bbl: string, price: number, finalOffer?: boolean) => void;
  closeDeal: (bbl: string, product: string, lev: number) => void;
  acceptCounter: (bbl: string) => void;
  walkAway: (bbl: string) => void;
  raze: (bbl: string) => void;
  program: (bbl: string, jobs: { id: string; grade?: number }[]) => void;
  stance: (bbl: string, v: number, use?: BuiltClass) => void;
  flatsPricing: (bbl: string, mode: "office" | "set") => void;
  flatsTerms: (bbl: string, t: { freeW?: number | null; renew?: "turn" | "ask" }) => void;
  /** The standing orders, whole: a field left out is off. */
  standing: (o: StandingOrders) => void;
  ops: (bbl: string, v: { service?: -1 | 0 | 1; plan?: 0 | 1; autoReplace?: boolean }) => void;
  opsPolicy: (v: { service: -1 | 0 | 1; plan: 0 | 1; stance?: number }, exceptions?: boolean) => void;
  /** The portfolio policy as picked on its page and not applied yet. */
  policyDraft: NonNullable<GameState["opsPolicy"]> | null;
  brokerAll: (on: boolean) => void;
  /** A setting kept in the campaign itself (the clock's stop rule, brokers' calls). */
  changeGame: (patch: Partial<GameState>) => void;
  listSale: (bbl: string, ask: number, mode?: "quiet" | "marketed", instructions?: SaleInstructions) => void;
  /** Many at once: each marketed at the price given with it, or, with none, taken off the market. */
  listEach: (rows: { bbl: string; ask: number }[]) => Promise<void>;
  delistEach: (bbls: string[]) => Promise<void>;
  /** Standing instructions to the listing broker; null withdraws them. */
  setSaleInstructions: (bbl: string, instructions: SaleInstructions | null) => void;
  runBestAndFinal: (bbl: string) => void;
  /** `name`: the bidder the screen showed — taken even if the list re-ranked under the click. */
  /** True when the sale is under contract; a buyer can still withdraw or cut its price as you accept. */
  takeBid: (bbl: string, index: number, name?: string) => Promise<boolean>;
  /** Hire an attorney for `spend` against a historic landmark of yours, or one about to be voted on. */
  contestLandmark: (bbl: string, spend: number) => void;
  appealTax: (bbl: string) => void;
  prebuild: (bbl: string, use: string, sf: number) => void;
  /** `who`: the lease the screen showed there (leaseKey), noted at the click. */
  extendLease: (bbl: string, idx: number, who?: string) => void;
  cureDefault: (bbl: string) => void;
  serviceWorkout: (bbl: string, on: boolean) => void;
  sellPortfolio: (bbls: string[], ask: number, mode?: "marketed" | "quiet", instructions?: import("@/shared/types/engine/types").SaleInstructions) => void;
  /** Your broker's limits on the package for sale; null withdraws them. */
  setPackageInstructions: (instructions: import("@/shared/types/engine/types").SaleInstructions | null) => void;
  /** One price to every bidder for the package that can still be countered. */
  counterPackageAll: (price: number) => void;
  packageBestAndFinal: () => void;
  repricePortfolioSale: (ask: number) => void;
  /** `who` is the bidder, by name: a place in the list may be someone else's by the time it is answered. */
  counterPortfolioBid: (price: number, who: string) => void;
  acceptPortfolio: (who: string) => void;
  /** Turns down the one buyer of a package offered off market; the next has its turn. */
  declinePortfolioBid: (who: string) => void;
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
  payOffAtDiscount: (bbl: string) => void;
  handBackKeys: (bbl: string) => void;
  buyOutLeases: (bbl: string, keepLeasing?: boolean) => void;
  holdLeasing: (bbl: string, on: boolean) => void;
  /** Auto-lease: the deed answers its own letters by its rent stance. A list sets many at once. */
  autoLease: (bbl: string | string[], on: boolean) => void;
  /** Auto-lease concession caps, firm-wide (months of rent per year of term; undefined lifts one). */
  autoCaps: (caps: AutoCaps, was?: AutoCaps) => void;
  /** One building's auto-lease caps; undefined falls back to the firm's. */
  buildingAutoCaps: (bbl: string, caps: AutoCaps, was?: AutoCaps) => void;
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
  assemble: (bbls: string[], opts?: { payoff?: boolean; clear?: boolean }) => void;
  groundLease: (bbl: string, years: number, review?: import("@/shared/types/engine/types").GroundReview) => void;
  pullGroundOffer: (bbl: string) => void;
  delistSale: (bbl: string) => void;
  acceptOffer: (bbl: string) => void;
  declineOffer: (bbl: string) => void;
  /** The firm buying it has failed: the dead offer goes and the listing stands. */
  dropFailedBuyer: (bbl: string) => void;
  counterSale: (bbl: string, price: number) => void;
  /** `who`: the bidder the screen showed there, noted at the click. */
  counterBid: (bbl: string, index: number, price: number, who?: string) => void;
  /** One price to every bidder who can still be countered this month. */
  counterAll: (bbl: string, price: number) => void;
  reprice: (bbl: string, ask: number) => void;
  renovate: (bbl: string) => void;
  broker: (bbl: string, on: boolean) => void;
  rateCap: (bbl: string) => void;
  /** `counter`: opens the counter's sliders, not the letter as it stands. */
  setLoiFocus: (id: number | null, counter?: boolean) => void;
  loiFocusId: number | null;
  loiFocusCounter: boolean;
  /** Counters being written, by letter: kept until the tenant has one, or the letter ends. */
  loiDrafts: Record<number, LoiDraft>;
  keepLoiDraft: (id: number, draft: LoiDraft | null) => void;
  /** Paper a cross-collateralised facility over a pool of buildings. */
  openFacility: (bbls: string[], productId: string, lev: number) => void;
  /** Pay the facility down out of cash. */
  /** Re-quote the pool at today's rates and values and pay off the old paper. */
  refiFacility: (productId: string, lev?: number) => void;
  repayFacility: (amount: number, useLine?: boolean) => void;
  /** Buy one deed back out of the pool at the release price. */
  releaseFacility: (bbl: string) => void;
  /** Close a player fund vintage (earned — never a menu size). */
  /** `size`: the target, up to what investors would back; none: all of it. */
  raiseFund: (size?: number) => void;
  callFundCapital: (amount: number) => void;
  distributeFund: (amount: number) => void;
  /** Whether you lend the fund what it is short; yes pays the bills it has not. */
  lendToFund: (on: boolean) => void;
  stopFundJob: (bbl: string) => void;
  buyFromFund: (bbl: string) => void;
  /** Who pays on this deal: the fund's share of its equity, 0-1 (fund.ts fundSplitOf). */
  setFundPick: (bbl: string, split: number) => void;
  drawCredit: (amt: number) => void;
  repayCredit: (amt: number) => void;
  /** Cut a brand new town on this island at this size and build-out, and play it. */
  startRun: (island: string, size: string, dev: string, cash0?: number, setup?: Partial<GameSetup>, seed?: number) => Promise<void>;
  /** Rebuild the town in a named save and pick the campaign back up. */
  continueRun: (requested?: Resume) => Promise<void>;
  /** From the start menu: open a named save, rebuilding its town (the Continue path, for any slot). */
  openSlot: (slot: string) => Promise<void>;
  newRun: () => void;
  /** The menu (Escape, ui/GameMenu.tsx). */
  menuOpen: boolean;
  setMenuOpen: (v: boolean) => void;
  /** The automatic save, written now and waited for: before the title page or Quit. False, and the reason said, when it fails. */
  saveToLeave: () => Promise<boolean>;
  devGrant: () => void;
  /** False when nothing was written (the player has been told why). */
  saveTo: (slot: string) => Promise<boolean>;
  loadFrom: (slot: string) => Promise<void>;
  dropSave: (slot: string) => Promise<void>;
  slots: SaveMeta[];
  refreshSlots: () => Promise<void>;
  /** The automatic save as the disk holds it: the game a new one would overwrite. */
  autoSave: SaveMeta | null;
  /** That automatic save, copied under a name before a new game takes its place. */
  keepAutoAs: (slot: string) => Promise<boolean>;
}

/**
 * A YEAR CLOSED DURING THIS ADVANCE: put its review up. A skip across several
 * years shows the last one; the earlier ones are on the Record.
 */
const tierFlashed = new Map<number, number>();
/**
 * Do cards open by themselves? With Offer cards off the goal, the sale and the finished building do not come up on
 * their own. The cards do not look at the switch, so one the player clicks for always opens.
 */
/** The live fund owned some of this building: its sale card shows what a payout would pay. */
const sharedWithFund = (g: GameState, bbl: string): boolean => !!g.fund && !g.fund.settled && (!!g.holdings[bbl]?.fundOwned || (g.holdings[bbl]?.fundShare ?? 0) > 0);
/** The engine's refusal of a sale whose buyer has not the money (sales.rs accept_sale_offer). */
const BUYER_BROKE = /can no longer pay|cannot buy it at/;
const cardsOpen = () => !useStore.getState().popupsOff;
/** What the clock need not stop for (attention.rs stop_rule `seen`): the cards put off, and the cards for ground leases signed where you muted them. */
export const clockSeen = (st: Pick<AppState, "cardSeen" | "alertsOff" | "mutedAlerts">): string[] => (st.alertsOff || st.mutedAlerts.includes("ground") ? [...st.cardSeen, "muted:ground"] : st.cardSeen);
/** The months to the January that measures the goal you picked: no run goes past it. None without a goal. */
const toReview = (g: GameState): number | undefined => (isLive(g.goal) ? 12 - (g.month % 12) : undefined);
const REVIEW_STOP = "Stopped for the annual review.";
/** The goal chosen on the start screen, applied when the town is built. */
export const pendingGoal: { id: GoalId | null } = { id: null };
/**
 * What was already said, and what the month being left had on it. The engine holds one state, and the month after may
 * land before its answers do, so this is kept here rather than asked of the month before.
 */
const said: { seed?: number; year: number; tier: number } = { year: -1, tier: -1 };
/** The cards and lines a month brought, each run once its answers are in (tellMonth). */
type Told = (() => void)[];
function yearTold(prev: GameState, next: GameState, set: (partial: Partial<AppState>) => void): Told {
  const out: Told = [];
  const y = lastYear(next), before = said.year, table = useStore.getState().parcels;
  // THE YEAR IS TOLD IN JANUARY, once its appraisals are in: told in December it said the year had gained what the next
  // line said it had lost. Without a goal it is a line of the month's news that a click opens, since a card holds Play
  // until it is dismissed. A GOAL YOU PICKED IS MEASURED EVERY JANUARY: with one the card opens by itself, behind any
  // card that wants an answer first (App.tsx, hud.css), and stays until it is closed.
  if (table && y > before) {
    const today = standingOf(next, table), r = firmYear(next, y, today), open = isLive(prev.goal) && cardsOpen();
    out.push(() => { said.year = y; if (r) { set({ yearReviewY: y, yearReviewOpen: false }); if (open) set({ yearReviewOpen: true }); } });
    if (r && !open) {
      const same = yearsAtRank(next, y, today), aim = isLive(next.goal) ? goalProgress(next, table) : null;
      const values = nwMoveOf(next, table, r.from, r.to)?.by[CAUSES.findIndex((c) => c.k === "values")];
      const sub = `Net worth ${usdShort(r.nw1)}, ${pctSigned(grew(r.nw0, r.nw1))}. Rank ${r.rank1} of ${r.of}${same > 1 ? `, same for ${same} yr` : ""}.${r.nw1 > 0 ? ` Cash ${Math.round((next.cash / r.nw1) * 100)}% of net worth.` : ""}${values && Math.abs(values) >= 1000 ? ` Property values ${usdSigned(values)}.` : ""}${aim ? ` Goal: ${aim.text}.` : ""}`;
      out.push(() => { if (!useStore.getState().yearReviewOpen) tellNews([{ key: `year:${y}`, title: `${START_YEAR + y} annual review`, sub, year: true }]); });
    }
  }
  // A milestone is a moment, not a line on the tape.
  const got = MILESTONES.filter((m) => next.milestones?.[m.id] !== undefined && prev.milestones?.[m.id] === undefined).map((m) => m.label);
  // A STEP UP THE STANDING LADDER, when it happens rather than at December.
  // The tier reads reputation and lender relationships, which wander, so it
  // only flashes a tier the firm has never stood at on any year mark before —
  // a wobble back up to where it already was is not news.
  const t0 = said.tier, t1 = firmTier(next);
  const bestMarked = Math.max(-1, ...(prev.yearMarks ?? []).map((m) => m.tier ?? -1));
  // ...and never twice in a session for the same run: a tier wobbling across
  // a line inside one year flashed on every crossing.
  const flashed = tierFlashed.get(next.seed) ?? -1;
  const up = t0 >= 0 && t1.tier > t0 && t1.tier > bestMarked && t1.tier > flashed;
  if (up) got.push(`Reputation: ${t1.label}`);
  out.push(() => {
    said.tier = t1.tier;
    if (up) tierFlashed.set(next.seed, t1.tier);
    if (got.length) set({ milestoneFlash: got });
  });
  // THE RUN'S GOAL, DECIDED BY THE ENGINE in the month it was met or due (engine-rs month/towngoals.rs judge), which may
  // be some way back in a run of months.
  const g = next.goal;
  if (isLive(prev.goal) && g && (g.doneM !== undefined || g.failedM !== undefined) && g.setM === prev.goal.setM) {
    const verdict = g.doneM !== undefined ? "done" as const : "failed" as const, name = g.label ?? goalDef(g.id).label;
    out.push(() => { if (cardsOpen()) set({ goalCard: verdict }); else tellNews([{ key: `goal:${g.setM}`, title: `Goal ${verdict === "done" ? "met" : "missed"}: ${name}`, attnKey: "goal" }]); });
  }
  return out;
}

/**
 * THE CARDS THAT WAIT FOR NOTHING. A sale that closed inside the month gets the same card as one closed by hand, and a
 * fund that closed its raise gets its own. Both are read off the two states alone, so they go up as the month lands: held
 * back for the engine's answers like the rest, they were lost when T was pressed again first.
 */
function landed(prev: GameState, next: GameState): void {
  if (next.spectator || !cardsOpen()) return;
  const cards = newExits(prev, next).map((i) => ({ i, fund: sharedWithFund(prev, next.exits[i].bbl) }));
  const fund = !!next.fund && !next.fund.settled && next.fund.raisedM !== prev.fund?.raisedM && next.fund.raisedM > prev.month;
  if (cards.length || fund) useStore.setState((st) => ({ exitCards: [...st.exitCards, ...cards], ...(fund ? { fundCard: true } : {}) }));
}

function deliveryTold(prev: GameState, next: GameState, parcels: ParcelTable | null): Told {
  const player = newDeliveries(prev, next);
  const rival = cityDeliveriesThisMonth(prev, next);
  // THE CARD IS FOR THE SKYLINE: yours or the street's, only one of the five
  // largest buildings on the map takes the screen (deliveryNotice.ts, a
  // deliberate call in f4214ba). Your own smaller job still gets its moment
  // on the corner card, with the one fact the card would have led with, what
  // it is worth against what it cost, rather than a bare address.
  const candidates = [...player, ...rival].filter((b) => parcels && deliveryWorthCeremony(next, parcels, b));
  const mine = candidates.filter((b) => player.includes(b));
  // in the new look its own card says all of this (FrontPage.tsx BuildingOpened), and with those off a green line does
  const { alertsOff, mutedAlerts } = useStore.getState();
  const told = (b: string) => newLook() && !alertsOff && !mutedAlerts.includes("delivered") && !!next.alerts?.some((a) => a.kind === "delivered" && a.bbl === b);
  // each of yours has a card, one behind the other; of the street's, only the first, and only with none of yours
  const cards = (mine.length ? (newLook() ? [] : mine) : candidates.slice(0, 1)).map((b) => ceremonyOf(next, parcels, b, player.includes(b)));
  const late = newLook();
  const small = player.filter((b) => (late ? !told(b) : !mine.includes(b))).flatMap((own) => {
    const oh = next.holdings[own];
    if (!oh || !parcels) return [];
    return [{ key: `built:${own}`, built: true, bbl: own, title: resolveRec(parcels, next, own)?.address ?? own, sub: `Appraised ${usdShort(ownedHoldingValue(next, parcels, oh))}, cost ${usdShort(oh.costBasis)}` }];
  });
  const out: Told = [];
  if (cards.length && cardsOpen()) out.push(() => useStore.setState((st) => {
    const all = [...(st.deliveryCeremony ? [st.deliveryCeremony, ...st.deliveriesWaiting] : []), ...cards];
    return { deliveryCeremony: all[0], deliveriesWaiting: all.slice(1) };
  }));
  // (one with a card in the middle of the screen is told there and nowhere else)
  const rows: NewsRow[] = [...small, ...(cardsOpen() || late ? [] : mine.map((b) => ({ key: `built:${b}`, built: true, bbl: b, title: (parcels && resolveRec(parcels, next, b)?.address) || "Your building" })))];
  if (rows.length) out.push(() => tellNews(rows));
  return out;
}
/** What the card for a finished building says. */
export function ceremonyOf(next: GameState, parcels: ParcelTable | null, bbl: string, mine: boolean): NonNullable<AppState["deliveryCeremony"]> {
  const rec = parcels ? resolveRec(parcels, next, bbl) : null;
  const built = next.built?.[bbl];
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
  return {
    bbl,
    address: rec?.address ?? bbl,
    use: built?.class ?? rec?.class ?? "building",
    sf: built?.bldgArea ?? rec?.bldgArea ?? 0,
    floors: built?.floors ?? rec?.floors,
    rival: !mine,
    builder: mine ? undefined : next.rivals.find((r) => r.name === (next.propertyLog?.[bbl] ?? []).filter((e) => e.kind === "delivered").pop()?.party)?.name,
    value, basis, monthsToLet, letPct,
  };
}

/**
 * WHAT THE MONTH BROUGHT, SAID ONCE ITS ANSWERS ARE IN. The engine answers a moment after it is asked, and all of this
 * was read in the same breath as the month landed: the month's own message, the year's review, a goal met and what a
 * year did were made from empty answers, and never appeared. `line` makes the toast from what is new on the list.
 * A decision made before the answers land is read with them.
 *
 * A FURTHER MONTH TAKES OVER, AND SAYS WHAT IS STILL UNSAID: `unsaid` is the state the last month said was compared up to,
 * and the next one that gets to speak compares with that, not with the month just left (a building that opened, a
 * milestone and a fund's end went missing between two quick presses of T).
 */
let unsaid: GameState | null = null;
/** Whether a month on screen has landed and not been spoken of yet. */
const stillUnsaid = (g: GameState): boolean => !!unsaid && unsaid.seed === g.seed && unsaid.month < g.month;
async function tellMonth(prev: GameState, next: GameState, line: (g: GameState) => (() => void) | null): Promise<void> {
  const parcels = useStore.getState().parcels;
  if (next.spectator || !parcels) return;
  const set = (partial: Partial<AppState>) => useStore.setState(partial);
  const from = stillUnsaid(prev) ? unsaid! : prev;
  unsaid = from;
  const live = () => { const st = useStore.getState(); return st.game?.month === next.month && st.game.seed === next.seed && st.prevForDigest === prev; };
  const told = await settleReads(() => {
    const g = useStore.getState().game!, first = line(g);
    return [() => { unsaid = null; }, ...deliveryTold(from, g, parcels), ...yearTold(from, g, set), ...(first ? [first] : [])];
  }, live);
  told?.forEach((f) => f());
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

/**
 * WHAT "SINCE LAST MONTH" COMPARES WITH, asked while the month being left is still the one the engine holds (while
 * the next is being played, so nothing waits on it). The engine holds one state: asked later, these reads are
 * refused and come back as zero, which the net worth card and the credit line then printed as this month's change.
 */
function keepLastMonth(game: GameState, parcels: ParcelTable): void {
  if (game.spectator) return;
  nwOf(game, parcels); locLimit(game, parcels); depositsHeld(game); firmTier(game);
  for (const h of Object.values(game.holdings)) ownedHoldingValue(game, parcels, h);
  if (said.seed !== game.seed) Object.assign(said, { seed: game.seed, year: lastYear(game), tier: -1 });
  const tier = withReadStatus(() => firmTier(game).tier);
  if (stillUnsaid(game)) return;   // what this month brought is still to be said: it is not yet old news
  if (!tier.pending) said.tier = tier.value;
}

let monthInFlight: Promise<void> | null = null;
let monthAgain: { quiet?: boolean } | null = null;

/**
 * ONE MONTH: the tick in the engine, then the cards and the toast here. A
 * decision made while it was out belongs to the month on screen: it is let in
 * first (letIn), and the month is closed again from the campaign with it in,
 * never from a state already moved past.
 */
async function advanceOne(opts?: { quiet?: boolean }): Promise<void> {
  const st = useStore.getState();
  const { parcels, adjacency } = st;
  let game = st.game, bbls = st.bbls;
  if (!game || !parcels || game.gameOver) return;
  let ticked: GameState;
  for (;;) {
    tickStart();
    try {
      const playing = monthOffThread(game, parcels, bbls, adjacency, holdReadsForMonth);
      keepLastMonth(game, parcels);
      ticked = await playing;
    } finally {
      tickEnd();
    }
    // (lots this month cut are whole again before a decision goes in on the month before it)
    const uncut = (waiting.length > 0 || useStore.getState().game !== game) && dropNativeMonth(ticked);
    if (uncut) { useStore.setState({ bbls: [...bbls] }); bbls = useStore.getState().bbls; }
    await letIn();
    const now = useStore.getState().game;
    if (now === game && !uncut) break;
    // the desk moved underneath the tick: a new campaign, a load, or a decision
    if (!now || now.gameOver || useStore.getState().parcels !== parcels || now.month !== game.month) { dropNativeGuess(); return; }
    game = now;
  }
  const set = (partial: Partial<AppState>) => useStore.setState(partial);
  const cash0 = game.cash;
  // A spectator's principal can die; nobody is at the desk, the match goes on.
  const next = game.spectator && ticked.gameOver ? { ...ticked, gameOver: null } : ticked;
  landRun(next.month, undefined);
  set({ game: next, prevForDigest: game });
  landed(game, next);
  void persist(next);
  // WHAT THE MONTH BROUGHT GOES WHERE IT IS LOOKED FOR (owner, 2026-12-31): the cash over the figure on the bar, what wants an answer at
  // the head of Open items, and the rest on a card in the corner. All of it used to be one line in the middle of the map.
  void tellMonth(game, next, (g) => {
    const cash = opts?.quiet ? null : cashStepOf(next.cash - cash0);
    return () => { if (cash) useStore.setState({ cashStep: cash }); tellOwn(game, g); };
  });
}

function toast(text: string, kind: "ok" | "err" | "critical" = "ok", attnKey?: string, stop?: boolean, bare?: string) {
  // the engine's own sentences still join two halves with a long dash; the house writes a comma
  useStore.setState({ toast: { text: text.replace(/ [\u2013\u2014] /g, ", "), kind, at: Date.now(), attnKey, stop, bare } });
}

/** News of the month on screen, joined to what its card has already. */
export function tellNews(rows: readonly NewsRow[]): void {
  const m = useStore.getState().game?.month;
  if (m === undefined || !rows.length) return;
  useStore.setState((st) => {
    const has = st.monthNews?.m === m ? st.monthNews.rows : [];
    return { monthNews: { m, rows: [...has, ...rows.filter((r) => !has.some((x) => x.key === r.key))] } };
  });
}
/** The lines kept for this month, and the town's market turning since `from`. */
function tellOwn(from: GameState, g: GameState): void {
  const own = [...monthLines()];
  tellNews([...own, ...marketTurn(from, g).map(newsLine)]);
  saidLines(own);
}
/** The words beside Cash, or null for a move too small to say (sim.rs month_cash_bit). */
function cashStepOf(d: number): AppState["cashStep"] {
  const text = monthCashBit(d).replace(" · ", "");
  return text ? { text, up: d > 0, at: Date.now() } : null;
}

// WHAT AN ORDER DID, IN ONE LINE: read from the game before it (a) and after it (b), never from the engine's words.
const addressOf = (bbl: string) => placeName(useStore.getState().parcels?.[bbl]?.address, bbl);
/** The backup buyer that has become the offer, in the words after "declined." */
const nextInLine = (g: GameState, bbl: string): string => { const o = g.holdings[bbl]?.sale?.offer; return o ? ` Next: ${usdShort(o.price)} from ${o.from ?? "the backup"}.` : ""; };
/** Your cash across an order. The engine pays the line of credit down out of idle cash in the same step: added back. */
const cashMoved = (a: GameState, b: GameState) => b.cash - a.cash + ((a.loc?.balance ?? 0) - (b.loc?.balance ?? 0));
/** The same for the purse that pays for this building: the fund's, when the fund owns it. A call that tops the purse up,
 *  your loan to it and a payout in the same step are how it paid, not what: taken back out. */
const moved = (a: GameState, b: GameState, bbl?: string) => {
  if (!bbl || !a.holdings[bbl]?.fundOwned) return cashMoved(a, b);
  const d = (f: (x: NonNullable<GameState["fund"]>) => number | undefined) => ((b.fund && f(b.fund)) ?? 0) - ((a.fund && f(a.fund)) ?? 0);
  return d((f) => f.cash) - d((f) => f.flows?.call) - d((f) => f.flows?.dist) - d((f) => f.gpAdvance);
};
/** " You received $1.2M." or " You paid $1.2M.", or the fund did. */
function moneyMoved(a: GameState, b: GameState, bbl?: string): string {
  const x = moved(a, b, bbl);
  return Math.abs(x) < 1 ? "" : ` ${bbl && a.holdings[bbl]?.fundOwned ? "The fund" : "You"} ${x > 0 ? "received" : "paid"} ${usdShort(Math.abs(x))}.`;
}
/** An owner who ended the talks, and when they will talk again. Null while they still talk. */
function ownerShut(s: GameState, bbl: string): string | null {
  const a = s.approaches[bbl];
  return a?.refused ? askAgain(a) : null;
}
/**
 * What you picked while buying a property. The price and its "best and final" tick belong to one moment of the talks (`at`),
 * the loan to one price agreed or named (`loanAt`): past it they are not read. Never a quoted rate, only the choice.
 */
export interface BuyDraft {
  at?: string; bid?: number; /** the asking price it was set against */ ask?: number; isFinal?: boolean;
  loanAt?: string; product?: string; lev?: number;
  /** the building tried on the lot; its floors once the engine has sized it */
  design?: { use: DevUse; floors?: number; cov?: number };
}
/** The lot is yours, or empty: the building you tried on it opens on the Build desk, and the rest is forgotten. */
function deedIsYours(bbl: string): void {
  const st = useStore.getState(), d = st.buyDraft[bbl];
  if (!d || !st.game?.holdings[bbl]) return;
  const { [bbl]: _drop, ...rest } = st.buyDraft;
  useStore.setState({ buyDraft: rest });
  if (d.design?.floors && d.design.cov) st.setDevDraft(bbl, { use: d.design.use, floors: d.design.floors, cov: d.design.cov });
}
/** A price agreed: what it took from you and by when the rest is due. */
const agreedLine = (d: import("@/shared/types/engine/types").Talks) =>
  `Agreed at ${usdShort(d.agreedPrice ?? d.theirPrice)}.${d.deposit ? ` ${usdShort(d.deposit)} deposit paid${!d.fundDeposit ? "" : d.fundDeposit >= d.deposit ? " by the fund" : `, ${usdShort(d.fundDeposit)} of it by the fund`}.` : ""} Choose financing and close${d.closeByM ? ` by ${monthLabel(d.closeByM - 1)}` : ""}.`;
/** Shortlisted properties whose owner you could write to today: not yours, not for sale, no answer on file that still holds. */
export const lettersTo = (s: GameState) => (s.watch ?? []).filter((b) => !s.holdings[b] && !s.approaches[b]?.left && !(s.approaches[b] && s.month < reopensM(s.approaches[b])) && !s.talks?.[b] && !s.listings.some((l) => l.bbl === b));
/** What an owner you rang said to your price. */
function ownerAnswered(s: GameState, bbl: string, bid?: number) {
  const shut = ownerShut(s, bbl), deal = s.talks?.[bbl], ask = s.approaches[bbl]?.ask;
  const no = `The owner declined ${bid ? usdShort(bid) : "your offer"}`;
  if (shut !== null) toast(s.approaches[bbl]?.say ? `${no}.${s.approaches[bbl]?.no ?`${s.approaches[bbl]!.wants ? ` “${s.approaches[bbl]!.wants}”` : ""} They will read one more offer.` : ""}` : `The owner ended talks. ${shut}`, "err");
  else if (s.holdings[bbl]) toast(`Closed on ${addressOf(bbl)}.`);
  else if (deal?.agreed) toast(agreedLine(deal));
  else toast(ask ? `${no} and wants ${usdShort(ask)}.` : `${no}.${s.approaches[bbl]?.wants ? ` “${s.approaches[bbl]!.wants}”` : ""}`);
}
/** The bids on your building still standing, as a sentence. */
function bidsLeft(s: GameState, bbl: string, besides?: string): string {
  const n = s.holdings[bbl]?.sale?.bids?.filter((b) => !b.dropped && b.name !== besides).length ?? 0;
  return n === 0 ? "No other bids. Still listed." : `${n} other bid${n === 1 ? "" : "s"} open.`;
}

sayUnanswered(() => toast("That did not go through. Try again.", "err"));

/**
 * Why a year or a skip stopped. A loss coming is on the desk list and the red banner in full already: the line only
 * says where. Anything else is told here.
 */
function stopLine(r: { s: GameState; months: number; reason: string | null; key?: string; critical?: boolean }): string {
  const after = `Stopped after ${r.months} mo: `;
  if (!r.critical) return `${after}${(r.reason ?? "").replace(/\.$/, "")}.`;
  const bbl = r.key ? routeAttention(r.key, r.s).bbl : undefined;
  return after + (bbl && useStore.getState().parcels?.[bbl] ? `${(r.reason ?? `action needed at ${addressOf(bbl)}`).split(". ")[0].replace(/\.$/, "")}.` : "see At risk.");
}
/** What a multi-month run did, as a tail for its toast. Empty when nothing did. */
function recapBit(a: GameState, b: GameState): string {
  const r = periodRecap(a, b);
  if (r.months <= 1) return "";
  const bits: string[] = [];
  bits.push(`Net worth ${usdSigned(r.nw1 - r.nw0)}`);
  if (r.leases) bits.push(`${r.leases} new lease${r.leases === 1 ? "" : "s"}`);
  if (r.bought) bits.push(`${r.bought} bought`);
  if (r.sold) bits.push(`${r.sold} sold`);
  if (r.delivered) bits.push(`${r.delivered} delivered`);
  return ` ${bits.join(", ")}.`;
}

/** A game kept under a name, and said so; or why it was not. */
async function writeNamed(slot: string, game: GameState, town?: TownKeep): Promise<boolean> {
  try {
    await saveGame(slot, game, false, town);
  } catch (e) {
    toast(`Not saved: ${saveErrText(e)}.`, "err");
    return false;
  }
  await useStore.getState().refreshSlots();
  const date = monthLabel(game.month);
  toast(`Saved as ${slot}${slot.includes(date) ? "" : `, ${date}`}.`);
  return true;
}

/** The live crash-protection slot and legacy auto-slot names. */
export function isAutoSlot(slot: string): boolean {
  return slot === "auto" || slot.startsWith("auto@") || slot.startsWith("Auto · ");
}
/** A save as a sentence names it: a yearly copy's slot is a code. */
const slotName = (slot: string) => (isAutoSlot(slot) ? "the automatic save" : slot);

// Set across a reload to say "this reload is finishing a load, do not stop at
// the menu". Session-scoped on purpose: it must not survive the tab.
const RESUME_FLAG = "bw:resume";
/** Named slot to finish loading after a town rebuild reload. */
const RESUME_SLOT = "bw:resumeSlot";

/** What the town is called, for the screen that has not built it yet: a drawn island takes its name from the seed. */
function islandName(id: string, seed?: number): string {
  return (seed ? cityName(id, seed) : "") || (cityList().find((c) => c.id === id)?.name ?? id);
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
/**
 * A LOADED SAVE'S CUT LOTS INTO THE PAGE'S TABLE (sim.ts restoreCuts, by the native engine: state/nativeMonth.ts
 * nativeRestoreCuts). With no native engine nothing is cut, and a save with split lots will not fit the town.
 */
async function cutsHere(s: GameState, parcels: ParcelTable, bbls: string[] = []): Promise<string[]> {
  if (!nativeEngine.ready()) return [];
  try { return await nativeRestoreCuts(s, parcels, bbls, (c, a, b, n, read) => nativeEngine.call(c, a, b, n, read)); }
  catch (e) { console.warn("The native engine could not cut the save's lots:", String((e as Error)?.message ?? e)); return []; }
}
const townAsked = (island: string, seed: number, size: string, dev: string, plan?: number, parks?: string, streets?: string, maths?: Uint8Array): TownRequest =>
  ({ island, seed, size, dev, plan, parks: parks === "medium" ? undefined : parks, streets: streets === "natural" ? streets : undefined, maths });
async function buildTown(island: string, seed: number, size: string, dev: string, plan?: number, deal?: TownRequest["deal"], parks?: string, streets?: string, maths?: Uint8Array) {
  const req = townAsked(island, seed, size, dev, plan, parks, streets, maths);
  // the town in the worker (normalised there, in place: the table is built.parcels); the opening market is dealt by
  // the desktop's native engine (state/nativeNewGame.ts), the only engine there is
  const { built } = await cutTownOffThread(req);
  const parcels = built.parcels as ParcelTable;
  setRise({ cut: true });
  if (!deal) return { built, parcels, game: undefined };
  if (!nativeNewGameOn()) throw new Error("no engine: a new game is dealt by the desktop app's native engine");
  // the engine deals the opening while Godot puts the town up: neither needs the other until both are done
  const dealing = nativeNewGame(parcels, built.adjacency as Adjacency, deal.runSeed, deal.money, deal.setup, { citySize: size, cityLots: Object.keys(parcels).length });
  offerCity(built);
  const game = await dealing;
  if (!game) throw new Error("the native engine could not deal the game");
  return { built, parcels, game };
}
/** The game goes on the page behind the start screen, so whoever draws the town hears of its empty shops and its sites
 *  before it stands; then play begins, on a town that is up. */
async function enterTown(game: GameState, built: GeneratedCity): Promise<void> {
  keepTown(game, keepOf(built));   // (every save of it from here on says what its lots are)
  if (riseNow().dealt !== undefined) setRise({ dealt: 1 });
  const parcels = built.parcels as ParcelTable;
  // one change, not two: a save's split lots are drawn into the city before anyone is sent it
  useStore.setState({
    parcels, bbls: Object.keys(parcels), adjacency: built.adjacency as Adjacency, manifest: built.manifest as DataManifest, city: built,
    game, newsAway: [], yearReviewY: null,
  });
  await cityUp();
  useStore.setState({ phase: "playing", building: null });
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
const IRONMAN_MSG = "Ironman games have one save, and decisions are final.";
export const rewindPrefix = (seed: number) => `Auto · rewind ${seed} · `;
const rewoundYears = new Set<string>();
async function writeRewind(game: GameState) {
  if (game.gameOver || isIronman(game)) return;   // ironman keeps one save and no past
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
/** The state the writer is putting on disk, a piece at a time (state/saves.ts). */
let writingGame: GameState | null = null;
// The writer: one write at a time, newest last, so an older write can never
// land on 'auto' after a newer one. Settles when nothing is left to write.
let writeChain: Promise<void> = Promise.resolve();
let writing = false;
/**
 * Ownership. A campaign closed or reloaded (cancelPersist) bumps the
 * generation, and nothing queued under the old one is written or reported.
 */
let generation = 0;
function noteAutosave(month: number | null, err: string | null) {
  const was = useStore.getState().autosave;
  useStore.setState({ autosave: { month: month ?? was.month, err } });
  // Say it once when it starts failing, not on every month it goes on failing.
  if (err && !was.err) toast(`Autosave failed: ${err}. Nothing since ${was.month !== null ? monthLabel(was.month) : "the start"} is saved. Free disk space, then save under a name.`, "err");
}
const saveErrText = (e: unknown): string => {
  const name = (e as { name?: string } | null)?.name;
  if (name === "QuotaExceededError") return "no disk space";
  if (typeof indexedDB === "undefined") return "storage is unavailable";
  return String((e as { message?: string } | null)?.message ?? e ?? "unknown error");
};
/** A save: the game without the news put away. */
const saveGame: typeof writeSave = (slot, g, ...how) => writeSave(slot, withoutNewsAway(g, useStore.getState().newsAway), ...how);
function runWriter() {
  if (writing) return;
  writing = true;
  writeChain = (async () => {
    while (queuedGame) {
      const g = queuedGame, gen = generation;
      queuedGame = null;
      writingGame = g;
      try {
        const cost = await saveGame(AUTO_SLOT, g);
        lastWriteMs = cost.syncMs;
        if (gen === generation) noteAutosave(g.month, null);
      } catch (e) {
        // (dropped for the write as the page was left: flushNow reports that one)
        if (gen === generation && writingGame === g) noteAutosave(null, saveErrText(e));
      }
      writingGame = null;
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
  // queued now, where flushNow finds it, and written once the page has a moment
  queuedGame = g;
  if (typeof requestIdleCallback === "function") requestIdleCallback(runWriter, { timeout: 3000 });
  else setTimeout(runWriter, 0);
}
/** The clock has stopped with a state still unwritten: write it once things are quiet. */
function persistWhenStill() {
  if (pendingGame && persistTimer === null && !clockRunning()) persistTimer = setTimeout(flushPersist, SAVE_QUIET_MS);
}
function cancelPersist() {
  generation++;
  pendingGame = null;
  queuedGame = writingGame = null;
  savedMonth = -1;
  useStore.setState({ autosave: { month: null, err: null } });
  if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
}
/** Leaving the page: write the newest state not on disk yet now, whole, not after an idle callback that may never come. */
function flushNow() {
  const g = pendingGame ?? queuedGame ?? writingGame, gen = generation;
  if (!g) return;
  pendingGame = queuedGame = writingGame = null;
  if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
  savedMonth = g.month;
  savedWall = performance.now();
  void saveGame(AUTO_SLOT, g, true).then(() => { if (gen === generation) noteAutosave(g.month, null); },
    (e) => { if (gen === generation) noteAutosave(null, saveErrText(e)); });
}
if (typeof window !== "undefined") {
  // Hiding the tab comes before closing it and, on a phone, is often the last
  // event a page gets; pagehide alone could not finish a multi-second write.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushNow(); });
  window.addEventListener("pagehide", flushNow);
}

// ---- NO DECISION IS LOST TO THE CLOCK --------------------------------------
//
// A month closes in the engine, from the state it was sent, and takes a second
// or more in the largest city; a decision takes the engine a moment too. One of
// them has the campaign at a time, and a click never has to be made again:
//
// - A decision clicked while a MONTH is out belongs to the month on screen. It
//   goes in as that month stands, and the month is closed again with it in
//   (advanceOne). A change the page makes itself (a star, a draft on the Build
//   desk) shows at once; one the engine answers goes in when the month is back.
// - A decision clicked while ANOTHER DECISION is being answered waits for it,
//   then is made on the campaign as that one left it. So does a month.
// - A YEAR or a SKIP is many months with none of them on screen to decide in: a
//   decision clicked in one is refused, and the player is told why.
//
// It is done here, in one place, so that every action keeps to it without
// anyone remembering to. An action that has to wait is stopped where it writes
// or asks the engine, before its toast and its save, and run again from its top
// when its turn comes, so it reads the campaign as it then is.
let ticks = 0;
let actionDepth = 0;
const HELD = { held: true };
/** Thrown by an action that got no answer, or whose campaign was replaced (a load, a new game) meanwhile. */
const GONE = { gone: true };
const HOLD_MSG = "The clock is still running. Try again when it stops.";
/** What a held action returns, for the few actions that return something. */
const HELD_RETURN: Partial<Record<keyof AppState, unknown>> = { respondLoi: { ok: false, msg: HOLD_MSG } };

/** True while a month, a year or a skip is out in the sim worker. */
export const simBusy = () => ticks > 0;
function tickStart() {
  if (++ticks === 1) useStore.setState({ ticking: true });
}
function tickEnd() {
  ticks = Math.max(0, ticks - 1);
  if (ticks === 0) {
    useStore.setState({ ticking: false });
    if (waiting.length) void letIn();
  }
}

/** The decisions the engine is answering: each until its action has put the answer in the store. */
const deciding = new Set<Promise<unknown>>();
/** The decisions clicked meanwhile, in the order they were clicked. */
const waiting: { again: () => unknown; done: (r: unknown) => void; fail: (e: unknown) => void }[] = [];
/** The waiting ones going in, one after another. */
let letting: Promise<void> | null = null;
/** Counts every decision sent to the engine or stopped to wait: an action that moves it is one. */
let decisions = 0;
/** Stop the action here: it waits its turn (holdWhileTicking `held`). */
function stop(): never { decisions++; throw HELD; }
/** The decisions clicked and not yet answered, by what was clicked. */
const asked = new Map<string, unknown>();
const clickKey = (k: string, args: unknown[]): string => {
  try { return `${k}${JSON.stringify(args)}`; } catch { return k; }   // (a handler handed the click's own event)
};
function taken(k: string, args: unknown[], r: unknown): unknown {
  if (!(r instanceof Promise)) return r;
  const key = clickKey(k, args), p = r.finally(() => { asked.delete(key); });
  asked.set(key, p);
  onDecision(p);
  return p;
}
/**
 * WHAT A CLICK MEANT BY WHAT WAS ON SCREEN. A decision that waits behind another is made on the campaign that one left:
 * a place in a list may be someone else's by then, and a set of settings sent whole would undo the one just made. These
 * add who, or what the settings were, at the click.
 */
const AT_CLICK: Partial<Record<keyof AppState, (g: GameState, a: unknown[]) => unknown[]>> = {
  extendLease: (g, [bbl, idx]) => [bbl, idx, leaseKey(g.holdings[bbl as string]?.tenants[idx as number])],
  counterBid: (g, [bbl, i, price]) => [bbl, i, price, g.holdings[bbl as string]?.sale?.bids?.[i as number]?.name],
  autoCaps: (g, [caps]) => [caps, g.autoCaps],
  buildingAutoCaps: (g, [bbl, caps]) => [bbl, caps, g.holdings[bbl as string]?.autoCaps],
  setBuyBox: (g, [b]) => [b, g.buyBox],
  dismissAlert: (g) => [newsWaiting(g, useStore.getState().newsAway)[0]?.id],
};
const leaseKey = (t: Tenant | undefined): string | undefined => t && `${t.fid ?? t.name}|${t.sf}|${t.startM}|${t.endM}`;
const MOVED_MSG = "Those terms just changed. Review them and try again.";
/** Settings sent whole, `was` on screen when they were clicked, as they stand now: only what the click changed moves. */
function onto<T extends object>(now: T | undefined, was: T | undefined, next: T): T {
  if (now === was) return next;
  const out = { ...now } as Record<string, unknown>, a = (was ?? {}) as Record<string, unknown>, b = next as Record<string, unknown>;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  return out as T;
}
let onDecision: (over: Promise<unknown>) => void = () => {};
/** Told of each decision as it is clicked, with the promise of its end (ui/going.ts). */
export function tellDecisions(f: (over: Promise<unknown>) => void): void { onDecision = f; }
function letIn(): Promise<void> {
  if (letting) return letting;
  return letting = (async () => {
    await null;   // (so `letting` is set before the end of this clears it)
    while (waiting.length && !ticks && !deciding.size && !useStore.getState().advancing) {
      const w = waiting.shift()!;
      try { w.done(await w.again()); } catch (e) { w.fail(e); }
      await Promise.all(deciding);
    }
    letting = null;
  })();
}
/** Every decision clicked so far is in the campaign: the clock starts from there. */
async function decided(): Promise<void> {
  while ((deciding.size || waiting.length) && !ticks && !useStore.getState().advancing) {
    await Promise.all(deciding);
    await letIn();
  }
}
/** The month that is out, and every decision clicked so far, are in the campaign (not a year or a skip: `simBusy`). */
async function settled(): Promise<void> {
  while (!useStore.getState().advancing && (monthInFlight || (!ticks && (deciding.size || waiting.length)))) {
    if (monthInFlight) await monthInFlight; else await decided();
  }
}
/** A save is being opened (loadFrom): the campaign on screen is about to go, so nothing is decided or played on it. */
let opening = false;
/** A saved game is being put in place: nothing in it has just happened. */
export const openingSave = () => opening;
const OPENING_MSG = "A save is opening. Try again once it loads.";

// Stopped before the engine is asked: a month it is playing would be lost with
// the decision, and a second decision would be made on a state about to go.
// (A decision's own second question, asked after a wait, is not a new click.)
function askEngine(): void {
  if (opening || useStore.getState().advancing || ticks > 0 || (actionDepth > 0 && deciding.size > 0)) stop();
  decisions++;
}
const runAction: typeof dispatchAction = (fn, args, parcels, adjacency) => {
  askEngine();
  return dispatchAction(fn, args, parcels, adjacency);
};

function holdWhileTicking(config: StateCreator<AppState>): StateCreator<AppState> {
  return (set, get, api) => {
    const raw = set as (p: unknown, replace?: boolean) => void;
    const notice = () => {
      const playing = !!get().autoplay && !opening, msg = opening ? OPENING_MSG : HOLD_MSG;
      raw({
        ...(playing ? { autoplay: 0 } : {}),
        toast: { text: playing ? `Clock paused. ${msg}` : msg, kind: "err", at: Date.now() },
      });
    };
    const guarded = ((partial: unknown, replace?: boolean) => {
      const next = typeof partial === "function" ? (partial as (s: AppState) => Partial<AppState>)(get()) : partial as Partial<AppState>;
      const was = get().game;
      if (next && typeof next === "object" && "game" in next && next.game !== was) {
        // a click that changes the campaign on screen, not one that brings another (a load, a new game)
        const click = actionDepth > 0 && !!was && next.game?.econ === was.econ;
        if (ticks > 0 && (!click || get().advancing)) {
          if (actionDepth > 0) stop();
          notice();
          return;
        }
        if (click && (opening || deciding.size > 0)) stop();
      }
      raw(next, replace);
    }) as typeof set;
    api.setState = guarded;
    const state = config(guarded, get, api);
    for (const k of Object.keys(state) as (keyof AppState)[]) {
      const fn = state[k];
      if (typeof fn !== "function") continue;
      // `turn`: a decision that waited, run again. It cannot be made to wait twice.
      const run = (args: unknown[], turn: boolean): unknown => {
        const held = (): unknown => {
          if (turn || opening || get().advancing) { notice(); return HELD_RETURN[k]; }
          return new Promise((done, fail) => {
            waiting.push({ again: () => run(args, true), done, fail });
            void letIn();
          });
        };
        const before = decisions, outer = actionDepth === 0;
        let r: unknown;
        actionDepth++;
        try {
          r = (fn as (...a: unknown[]) => unknown)(...args);
        } catch (e) {
          // only the outermost action answers; one called from another stops it too
          if (e !== HELD || !outer) throw e;
          return turn ? held() : taken(k, args, held());
        } finally {
          actionDepth--;
        }
        if (!(r instanceof Promise)) return r;
        if (outer && decisions !== before) {
          const mine = r.then(() => {}, () => {}).then(() => { deciding.delete(mine); if (waiting.length) void letIn(); });
          deciding.add(mine);
        }
        const p = r.catch((e: unknown) => { if (e === GONE) return HELD_RETURN[k]; if (e !== HELD) throw e; return held(); });
        return outer && !turn && decisions !== before ? taken(k, args, p) : p;
      };
      (state as unknown as Record<string, unknown>)[k] = (...given: unknown[]) => {
        const game = get().game, args = game ? AT_CLICK[k]?.(game, given) ?? given : given;
        // the same click again, before its answer is on screen, is the same decision
        const same = actionDepth === 0 && asked.size > 0 ? asked.get(clickKey(k, args)) : undefined;
        return same ?? run(args, false);
      };
    }
    return state;
  };
}

/** An action on the native engine (runAction), awaited: the desktop answers by message. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function runNow<R>(fn: (...a: any[]) => R, args: unknown[]): Promise<R> {
  const { game, parcels, adjacency } = useStore.getState();
  return answerOn(game, runAction(fn, args, parcels as never, adjacency as never));
}
/** One order for many buildings (`rest`: each one's arguments after the game), sent to the engine and answered as one. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function runForEach(fn: (...a: any[]) => unknown, rest: unknown[][]): Promise<Each> {
  const { game, parcels, adjacency } = useStore.getState();
  if (!rest.length) return { s: game!, said: [] };
  askEngine();
  return answerOn(game, runEach(fn, game!, rest, parcels as never, adjacency as never));
}
async function answerOn<R>(game: GameState | null, asked: R | Promise<R | null>): Promise<R> {
  const r = asked instanceof Promise ? await asked : asked;
  // (null: no answer, and the player has been told: nativeActions.ts)
  if (r === null || useStore.getState().game !== game) throw GONE;
  return r;
}

/** The same for an order that answers with the game itself. A refusal ({ s, err }) must never be taken for the game: every screen went blank. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function gameAfter(fn: (...a: any[]) => GameState, args: unknown[]): Promise<GameState | null> {
  const next = await runNow(fn, args) as GameState | { s: unknown; err: unknown };
  if (!("s" in next && "err" in next)) return next as GameState;
  toast(String(next.err), "err");
  return null;
}

/** What a game has told and shown and the save does not hold: none of it is true of another game opened over it. */
const NOTHING_SAID = {
  navBack: [], pageJump: null, propertyTab: null, fileFrom: null, loiFocusId: null, autoplay: 0,
  exitCards: [], fundCard: false, deliveryCeremony: null, deliveriesWaiting: [], moneyCards: [], monthNotes: [], monthNews: null, cashStep: null, leaseNote: null,
  milestoneFlash: null, goalCard: null, yearReviewY: null, yearReviewOpen: false,
} satisfies Partial<AppState>;
let mapOnlyBeforePhoto = false;
export const useStore = create<AppState>(holdWhileTicking((set, get) => ({
  parcels: null,
  bbls: [],
  adjacency: null,
  manifest: null,
  city: null,
  game: null,
  selectedBBL: null,
  policyDraft: null,
  hoveredBBL: null,
  flyTo: null,
  fitBook: 0,
  mapFilter: "all",
  lens: "none",
  demandTransit: true,
  page: "none",
  pageJump: null,
  propertyTab: null,
  fileFrom: null,
  navBack: [],
  paletteOpen: false,
  docketSnooze: {},
  cardSeen: [],
  newsAway: [],
  advancing: false,
  ticking: false,
  prevForDigest: null,
  moneyCards: [],
  leaseNote: null,
  monthNotes: [], monthNews: null, cashStep: null,
  dismissMoneyCard: (key) => set((st) => ({ moneyCards: st.moneyCards.filter((c) => c.key !== key) })),
  deliveryCeremony: null,
  deliveriesWaiting: [],
  loiFocusId: null, loiFocusCounter: false, loiDrafts: {},
  // popups2: a fresh key, so a pop-up switch turned off in an older build starts on again (owner: on by default)
  popupsOff: typeof localStorage !== "undefined" && localStorage.getItem("bw:popups2") === "off",
  // letters as pop-ups by default (owner, 2026-12-12: "keep letters as pop ups"); the docket carries them too
  hoverCard: (() => { try { return localStorage.getItem("bw:hovercard") !== "off"; } catch { return true; } })(),
  ownedMark: (() => { try { return localStorage.getItem("bw:owned-mark") !== "off"; } catch { return true; } })(),
  placeNames: (() => { try { return localStorage.getItem("bw:place-names") !== "off"; } catch { return true; } })(),
  diorama: (() => { try { return localStorage.getItem("bw:look") !== "classic"; } catch { return true; } })(),
  alertsOff: typeof localStorage !== "undefined" && localStorage.getItem("bw:alerts") === "off",
  mutedAlerts: (() => { try { const v = JSON.parse(localStorage.getItem("bw:alerts-muted") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x !== "swan" && x !== "fed") : []; } catch { return []; } })(),
  testMoney: typeof localStorage !== "undefined" && localStorage.getItem("bw:test-money") === "on",
  perfOn: typeof localStorage !== "undefined" && (localStorage.getItem("bw:perf") ?? localStorage.getItem("bw:perf-panel")) === "on",
  fpsOn: typeof localStorage !== "undefined" && localStorage.getItem("bw:fps") === "on",
  // THE GRAPHICS DIAL. An old "prefer smoother frames" on reads as Medium.
  graphics: (() => {
    try {
      const g = localStorage.getItem("bw:graphics");
      if (g === "low" || g === "medium" || g === "high" || g === "max" || g === "extreme" || g === "ultra") return g;
      return localStorage.getItem("bw:prefer-fps") === "on" ? "medium" : "high";
    } catch { return "high"; }
  })() as GraphicsQuality,
  graphicsOverrides: readGraphicsOverrides(),
  display: (() => {
    try {
      const d = localStorage.getItem("bw:display");
      if (d === "windowed") return d;
      // "borderless" and "exclusive" were the two old fullscreens (removed 2026-12-17): both mean fullscreen now
      if (d === "fullscreen" || d === "borderless" || d === "exclusive") return "fullscreen";
    } catch { /* private mode */ }
    return "windowed";
  })() as DisplayMode,
  preferFps: (() => {
    try {
      const g = localStorage.getItem("bw:graphics");
      return g ? g === "low" || g === "medium" : localStorage.getItem("bw:prefer-fps") === "on";
    } catch { return false; }
  })(),
  designPreview: null,
  designSigFits: null,
  setDesignPreview: (p) => set(p ? { designPreview: p } : { designPreview: p, designSigFits: null }),
  designTier: null,
  setDesignTier: (t) => set({ designTier: t }),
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
  townOdd: null,
  building: null,
  slots: [],
  autoSave: null,
  select: (bbl0) => {
    // Keep the map click snappy: close overlays immediately, paint the heavy
    // parcel desk as a transition so React can yield to the pointer first.
    const st = get();
    // A folded deed of an assemblage IS the site: clicking any part of the
    // building (or the dirt) opens the site's desk, not a dead-end page that
    // says "this lot is part of a site".
    const bbl = bbl0 ? (st.game?.merged?.[bbl0] ?? bbl0) : bbl0;
    const page = bbl && st.page !== "property" ? "none" as const : st.page;
    const nav = pushNav(st, page, bbl);
    if (bbl !== st.selectedBBL) {
      startTransition(() => set({ selectedBBL: bbl, page, ...(nav ?? {}) }));
    } else {
      set({ selectedBBL: bbl, page, ...(nav ?? {}) });
    }
  },
  hover: (bbl) => {
    if (bbl === get().hoveredBBL) return;
    set({ hoveredBBL: bbl });
  },
  // Reading about a building and finding it are two different things, and a
  // list of addresses in a panel is not a place. Every row that names a
  // property can put the camera on it.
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
  stepTo: (bbl) => startTransition(() => set((st) => ({ selectedBBL: bbl, flyTo: { bbl, n: (st.flyTo?.n ?? 0) + 1 } }))),
  openAttention: async (key) => {
    // a loan about to fail a test opens at its loan, and a contract in its last month at its closing
    const [kind0, bbl0] = key.split(":");
    if (bbl0 === POOL && kind0.startsWith("loan-")) { get().setPage("debt", "Portfolio facility"); return; }
    if (kind0 === "loan-test" || kind0 === "loan-last" || kind0 === "loan-paid") { get().openProperty(bbl0, "money"); return; }
    if (kind0 === "contract-last" || kind0 === "contract-lost") { get().openProperty(bbl0, "summary"); return; }
    // (a broker's first look is one building: open it, not the list it will join)
    if (kind0 === "early-look" || kind0 === "firm-offer") { get().openProperty(bbl0, "summary"); return; }
    if (kind0 === "parts-due") { get().openProperty(bbl0, "works"); return; }
    // (a signed contract opens where it is closed)
    if (kind0 === "contract" || kind0 === "contract-tenant") { get().openProperty(bbl0, "summary"); return; }
    if (kind0 === "take-private") { get().openFirm(bbl0); return; }
    if (kind0 === "appraisals") { get().setPage("books", "Net worth change"); return; }
    if (kind0 === "goal") { const g = get().game?.goal; if (g) set({ goalCard: g.doneM !== undefined ? "done" : "failed" }); return; }
    if (kind0 === "record") { get().setPage("investors", "Reputation"); return; }
    // (news of a competitor opens that firm's page; "you" on top opens the table)
    if (kind0 === "rival-gone" || kind0 === "rival-behind" || kind0 === "rival-first") { if (bbl0 === "you") { openViewOn("players", "street"); get().setPage("players"); } else get().openFirm(bbl0); return; }
    const on = get().game;
    const route = await settleReads(() => routeAttention(key, on), () => get().game === on);
    if (!route) return;
    const st0 = get();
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
    // A letter, a bid or a contract opens on its own card, and a loan warning at the section that holds the loan.
    const [kind, id] = key.split(":");
    if (kind === "loi" && Number(id)) set({ loiFocusId: Number(id), loiFocusCounter: false });
    const pageJump = route.page === "deals" ? key : route.page !== "debt" ? null : kind === "line-over" || kind === "cash-runway" ? "Line of credit"
      : kind.startsWith("facility") ? "Portfolio facility" : route.bbl ? "Loan by loan" : null;
    // Opening a desk leaves map-only — the skyline mode is for watching, not answering.
    if (route.page) {
      try { localStorage.setItem("bw:map-only", "off"); } catch { /* */ }
      startTransition(() => set({ page: route.page!, pageJump, mapOnly: false }));
    }
  },
  dismissDeliveryCeremony: () => set((st) => ({ deliveryCeremony: st.deliveriesWaiting[0] ?? null, deliveriesWaiting: st.deliveriesWaiting.slice(1) })),
  yearReviewY: null,
  yearReviewOpen: false,
  openYearReview: (y) => set((st) => (y !== undefined ? { yearReviewY: y, yearReviewOpen: true } : st.yearReviewY !== null ? { yearReviewOpen: true } : {})),
  dismissYearReview: () => set({ yearReviewY: null, yearReviewOpen: false }),
  milestoneFlash: null,
  goalCard: null,
  exitCards: [],
  fundCard: false,
  dismissExitCard: () => set((st) => ({ exitCards: st.exitCards.slice(1) })),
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
      // a file opened from another file keeps where the first came from
      fileFrom: st.page === "property" ? st.fileFrom : st.page === "none" ? null : st.page,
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
  setGoal: async (id) => {
    const { game } = get();
    if (!game) return;
    if (game.setup?.sandbox) { toast("Sandbox games have no goals.", "err"); return; }
    if (game.spectator) return;
    // (asked and used in one breath it was the empty answer: another goal, due in month 0, and failed at once)
    const goal = id && await settleReads(() => newGoal(id, game.month, game), () => get().game === game);
    if (id && !goal) { toast("This goal is not open any more.", "err"); return; }
    const next = { ...game, ...(goal ? { goal } : {}) };
    if (!goal) delete next.goal;
    // one given up goes on the record too, unless it was picked this month
    const old = game.goal && isLive(game.goal) ? (game.goal.setM < game.month ? { ...game.goal, droppedM: game.month } : undefined) : game.goal;
    if (old) next.pastGoals = [...(game.pastGoals ?? []), old];
    set({ game: next, goalCard: null });
    void persist(next);
  },
  setBuyBox: (b, was) => {
    const { game } = get();
    if (!game) return;
    const next = { ...game, buyBox: b && onto(game.buyBox, was, b) };
    if (!b) delete next.buyBox;
    set({ game: next });
    void persist(next);
  },
  changeGame: (patch) => {
    const { game } = get();
    if (game) set({ game: { ...game, ...patch } });
  },
  toggleWatch: (bbl) => {
    const { game } = get();
    if (!game) return;
    const w = game.watch ?? [];
    const on = w.includes(bbl);
    const next = { ...game, watch: on ? w.filter((b) => b !== bbl) : [...w, bbl] };
    set({ game: next });
    toast(on ? `${addressOf(bbl)} removed from shortlist.` : `${addressOf(bbl)} added to shortlist.${game.listings.some((l) => l.bbl === bbl) ? "" : " You are notified if it lists."}`);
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
      const was = new Set((get().game?.lois ?? []).filter((l) => l.awaitM === undefined).map((l) => l.id));
      try {
        await decided();
        if (get().advancing) return;
        if (opening) { if (!opts?.quiet) toast(OPENING_MSG, "err"); return; }
        await advanceOne(opts);
      } catch (error) {
        console.error("Advance failed", error);
        monthAgain = null;
        set({ autoplay: 0 });
        toast("Advance failed. The previous month is still open.", "err");
      } finally {
        monthInFlight = null;
        set({ lastMonthMs: Math.round(performance.now() - t0) });
      }
      // A LETTER STOPS THE GAME (owner, 2026-12-12). A month held over from a
      // second Space would run straight past a letter that arrived in this one;
      // the card is up, so the held month is dropped. Auto-lease buildings
      // answer their own letters and do not stop it (loiNeedsPrincipal).
      const g1 = get().game;
      const letterIn = !!g1 && !g1.spectator && g1.lois.some((l) => !was.has(l.id) && l.awaitM === undefined && loiNeedsPrincipal(g1, l));
      const again = letterIn ? null : monthAgain;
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
      await settled();
      const { game, parcels, bbls, adjacency, advancing } = get();
      if (!game || !parcels || game.gameOver || advancing) return;
      if (opening) { toast(OPENING_MSG, "err"); return; }
      if (actionWaiting()) { toast("Your last action is still going through. Try again.", "err"); return; }
      set({ advancing: true });
      tickStart();
      try {
        let r: Awaited<ReturnType<typeof spanOffThread>>;
        try {
          await pendingNativeReads();
          const playing = spanOffThread(game, parcels, bbls, adjacency, toReview(game) ?? 12, clockSeen(get()));
          keepLastMonth(game, parcels);
          r = await playing;
        } catch (error) {
          console.error("Advance failed", error);
          toast(`Advance failed. Still ${monthLabel(game.month)}.`, "err");
          return;
        } finally {
          tickEnd();
        }
        // The async tick yields between months. If the player acted while it
        // was yielding, the store now holds a different state descended from
        // the same starting snapshot. Never overwrite that real action with
        // the simulated branch; discard the advance instead.
        if (get().game !== game) {
          toast("Year not played: you made a change while it ran. Try again.", "err");
          return;
        }
        landRun(r.s.month, r.money);
        set({ game: r.s, prevForDigest: game });
        landed(game, r.s);
        void persist(r.s);
        if (r.s.spectator) toast("Advanced to " + monthLabel(r.s.month) + ".");
        void tellMonth(game, r.s, (g) => {
          const did = recapBit(game, g), cash = cashStepOf(g.cash - game.cash);
          const text = `${r.reason ? stopLine(r) : isLive(game.goal) ? REVIEW_STOP : "Advanced 1 yr."}${did}`;
          return () => {
            toast(text, r.critical ? "critical" : "ok", r.reason ? r.key : undefined, true, r.reason ? `Stopped after ${r.months} mo.${did}` : undefined);
            if (cash) useStore.setState({ cashStep: cash });
            tellOwn(game, g);
          };
        });
      } finally {
        set({ advancing: false });
      }
    })();
  },

  // Skip ahead until the game needs a decision (up to 3 years).
  advanceUntil: () => {
    void (async () => {
      // a single month already out lands first; the span starts from it
      await settled();
      const { game, parcels, bbls, adjacency, advancing } = get();
      if (!game || !parcels || game.gameOver || advancing) return;
      if (opening) { toast(OPENING_MSG, "err"); return; }
      if (actionWaiting()) { toast("Your last action is still going through. Try again.", "err"); return; }
      set({ advancing: true });
      tickStart();
      try {
        let r: Awaited<ReturnType<typeof spanOffThread>>;
        try {
          await pendingNativeReads();
          // A GOAL YOU PICKED IS MEASURED EVERY JANUARY: with one, the run ends there and its review opens (yearTold). Without one
          // a January has nothing to decide, and the run goes on (test/quiet-clock.mjs).
          const playing = spanOffThread(game, parcels, bbls, adjacency, toReview(game) ?? 36, clockSeen(get()));
          keepLastMonth(game, parcels);
          r = await playing;
        } catch (error) {
          console.error("Advance failed", error);
          toast(`Advance failed. Still ${monthLabel(game.month)}.`, "err");
          return;
        } finally {
          tickEnd();
        }
        if (get().game !== game) {
          toast("Skip not played: you made a change while it ran. Try again.", "err");
          return;
        }
        landRun(r.s.month, r.money);
        set({ game: r.s, prevForDigest: game });
        landed(game, r.s);
        void persist(r.s);
        if (r.s.spectator) toast("Advanced to " + monthLabel(r.s.month) + ".");
        void tellMonth(game, r.s, (g) => {
          const did = recapBit(game, g), cash = cashStepOf(g.cash - game.cash);
          const text = `${r.reason ? stopLine(r) : isLive(game.goal) ? REVIEW_STOP : "Advanced 3 yr, nothing new needs an answer."}${did}`;
          return () => {
            toast(text, r.critical ? "critical" : "ok", r.reason ? r.key : undefined, true, r.reason ? `Stopped after ${r.months} mo.${did}` : undefined);
            if (cash) useStore.setState({ cashStep: cash });
            tellOwn(game, g);
          };
        });
      } finally {
        set({ advancing: false });
      }
    })();
  },

  counterOff: async (bbl, px) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = await runNow(counterOffMarket, [game, parcels, adjacency, bbl, px]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const shut = ownerShut(r.s, bbl);
    if (shut !== null) toast(`The owner ended talks. ${shut}`, "err");
    else {
      const was = game.approaches[bbl]?.ask ?? 0, ask = r.s.approaches[bbl]?.ask ?? was;
      toast(ask >= was ? `The owner will not go below ${usdShort(was)}.` : px !== undefined && ask <= px + 500
        ? `The owner accepts ${usdShort(ask)}.` : `The owner came down to ${usdShort(ask)}, best and final.`);
    }
    void persist(r.s);
  },

  buy: async (bbl, product, lev, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyListing, [game, parcels, bbl, product, lev, bid]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // A lowball can update the tape (news, a pulled listing) without a deed.
    // Do not congratulate the player for a closing that did not happen.
    toast(
      r.msg ?? `Closed on ${addressOf(bbl)}.`,
      r.refused ? "err" : "ok",
    );
    void persist(r.s);
    deedIsYours(bbl);
  },

  buyOff: async (bbl, product, lev, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyOffMarket, [game, parcels, bbl, product, lev, bid]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    ownerAnswered(r.s, bbl, bid);
    void persist(r.s);
    deedIsYours(bbl);
  },

  bidBlind: async (bbl, bid) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(submitBlindBid, [game, parcels, bbl, bid]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    ownerAnswered(r.s, bbl, bid);
    void persist(r.s);
  },

  approach: async (bbl) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = await runNow(approachOwner, [game, parcels, adjacency, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // Match the panel: a "make me an offer" conversation has no ask on the
    // record. The old toast always said "They named a number" on any get-through,
    // so the next line of UI ("no asking price") looked like a bug.
    const ask = r.s.approaches[bbl]?.ask;
    const toastMsg = r.refused
      ? `“${r.s.approaches[bbl]?.say ?? "I'm not selling."}”`
      : r.blind || ask === undefined
        ? "The owner is open to offers."
        : r.s.approaches[bbl]?.no ? `“${r.s.approaches[bbl]!.say}” It would take ${usdShort(ask)}.` : `The owner wants ${usdShort(ask)}.`;
    toast(toastMsg, r.refused ? "err" : "ok");
    void persist(r.s);
  },

  writeOwners: async () => {
    const { game: from, parcels, adjacency } = get();
    if (!from || !parcels || !adjacency) return;
    let game: GameState = from;
    let sent = 0, no = 0, asks = 0;
    for (const bbl of lettersTo(from)) {
      const r: ReturnType<typeof approachOwner> = await runNow(approachOwner, [game, parcels, adjacency, bbl]);
      if (r.err) continue;
      game = r.s; sent++;
      if (r.refused) no++; else if (r.s.approaches[bbl]?.ask !== undefined) asks++;
    }
    if (!sent) { toast("No owner on your shortlist would take a letter this month.", "err"); return; }
    set({ game });
    toast(`You wrote to ${sent} owner${sent === 1 ? "" : "s"}. ${asks} named a price, ${sent - asks - no} will read an offer, ${no} said no.`);
    void persist(game);
  },

  // RETURNS WHAT HAPPENED, because the caller needs to say it.
  //
  // The tenant answers a counter in the same tick — took it, came back once
  // more, or walked — and the only place that answer appeared was a toast. So
  // the card you were working in closed and you had to go and find a small
  // notification somewhere else to learn the outcome of the thing you had just
  // clicked. The toast stays for every other caller; the modal now reads the
  // result and shows it in place.
  respondLoi: async (id, action, fund, counter) => {
    const { game, parcels } = get();
    if (!game || !parcels) return { ok: false, msg: "" };
    const r = await runNow(respondLOI, [game, parcels, id, action, fund, counter]);
    // An error can still carry a new state — a counter the tenant took but you
    // could not fund kills the deal, and that has to stick.
    if (r.err) { toast(r.err, "err"); if (r.s !== game) { set({ game: r.s }); void persist(r.s); } return { ok: false, msg: r.err }; }
    const loi = game.lois.find((l) => l.id === id);
    // A LEASE IS TOLD IN ONE PLACE: its card in the corner, with what it cost you, and not the line in the middle too
    const signed = !!loi && letterSigned(game, r.s, loi), drew = (r.s.loc?.balance ?? 0) - (game.loc?.balance ?? 0);
    set({ game: r.s, leaseNote: signed ? { m: r.s.month, bbl: loi.bbl, name: loi.name, text: `${moneyMoved(game, r.s, loi.bbl)}${drew >= 1 ? ` Drew ${usdShort(drew)} on the credit line.` : ""}`.trim() } : null });
    if (signed) { /* (LeaseToasts.tsx) */ }
    else if (action === "decline" && loi) toast(`Declined ${loi.name} at ${addressOf(loi.bbl)}.`);
    else if (r.msg) toast(r.msg + moneyMoved(game, r.s, loi?.bbl));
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
  setPlaceNames: (v) => {
    try { localStorage.setItem("bw:place-names", v ? "on" : "off"); } catch { /* private mode */ }
    set({ placeNames: v });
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

  setTestMoney: (v) => {
    try { localStorage.setItem("bw:test-money", v ? "on" : "off"); } catch { /* private mode */ }
    set({ testMoney: v });
  },

  setPerfOn: (v) => {
    try { localStorage.setItem("bw:perf", v ? "on" : "off"); } catch { /* private mode */ }
    set({ perfOn: v });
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
    const graphicsOverrides = presetKeepsLook(get().graphicsOverrides);
    try {
      localStorage.setItem("bw:graphics-overrides", JSON.stringify(graphicsOverrides));
      localStorage.setItem("bw:graphics", q);
    } catch { /* private mode */ }
    set({ graphics: q, graphicsOverrides, preferFps: q === "low" || q === "medium" });
  },
  setGraphicsOverrides: (graphicsOverrides) => {
    try { localStorage.setItem("bw:graphics-overrides", JSON.stringify(graphicsOverrides)); } catch { /* private mode */ }
    set({ graphicsOverrides });
  },
  setDisplay: (d) => {
    try { localStorage.setItem("bw:display", d); } catch { /* private mode */ }
    set({ display: d });
  },


  setMapOnly: (v) => {
    try { localStorage.setItem("bw:map-only", v ? "on" : "off"); } catch { /* private mode */ }
    set({ mapOnly: v, ...(v ? { page: "none" as Page } : {}) });
  },

  setPhotoFrame: (v) => {
    // the map is shown bare for the photo, and put back as it was after
    if (v && !get().photoFrame) mapOnlyBeforePhoto = get().mapOnly;
    set(v ? { photoFrame: true, page: "none" as Page, mapOnly: true } : { photoFrame: false, mapOnly: mapOnlyBeforePhoto });
  },

  setMapFilter: (f) => set({ mapFilter: f }),

  bizFocus: null,
  bizOver: false,
  // a business opened from a page that lies over a letter lies over it too
  openBiz: (fid, over) => set((s) => ({ bizFocus: fid, bizOver: fid !== null && (over ?? (s.bizFocus !== null && s.bizOver)) })),
  industryFocus: null,
  industryPicks: 0,
  openIndustry: (id) => {
    set({ industryFocus: id, industryPicks: get().industryPicks + 1, bizFocus: null });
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

  dismissAlert: (id) => {
    const { game, newsAway } = get();
    if (id === undefined || !newsWaiting(game, newsAway).some((a) => a.id === id)) return;
    set({ newsAway: putAway(newsAway, [id]) });
    void persist(game!);
  },

  passAlerts: (stays, quiet) => {
    const { game, newsAway } = get();
    const pass = newsWaiting(game, newsAway).filter((a) => !stays(a));
    if (!pass.length) return;
    const told = quiet ? pass.filter((a) => !quiet(a)) : pass;
    set({
      newsAway: putAway(newsAway, pass.map((a) => a.id)),
      ...(told.length ? { toast: { text: told.map((a) => a.title).join(". "), kind: "ok" as const, at: Date.now() } } : {}),
    });
  },

  hangUpCall: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(hangUpOnCall, [game, bbl]);
    if (!next) return;
    // Nothing to hang up on: a stale click on a file that lapsed between the
    // render and the press. Say nothing rather than toast a lie.
    if (next === game) return;
    set({ game: next });
    toast("Declined. You can still approach the owner.");
    void persist(next);
  },

  answerAsk: async (id, action) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(answerAsk, [game, parcels, id, action]);
    if (r.err) { toast(r.err, "err"); if (r.s !== game) { set({ game: r.s }); void persist(r.s); } return; }
    set({ game: r.s });
    if (r.msg) toast(r.msg + moneyMoved(game, r.s, game.asks?.find((a) => a.id === id)?.bbl));
    void persist(r.s);
  },

  refi: async (bbl, product, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return false;
    const r = await runNow(refinance, [game, parcels, bbl, product, lev]);
    if (r.err) { toast(r.err, "err"); return false; }
    set({ game: r.s });
    const l = r.s.holdings[bbl]?.loan;
    const h0 = game.holdings[bbl], did = h0?.loan || h0?.mezz ? "Refinanced" : "Borrowed";
    toast(l ? `${did} at ${l.ratePct.toFixed(2)}%.${moneyMoved(game, r.s, bbl)} Due ${monthLabel(l.maturityM)}.` : `${did}.`);
    void persist(r.s);
    return true;
  },
  placeMezz: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(placeMezz, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const l = r.s.holdings[bbl]?.mezz;
    toast(l ? `Mezzanine loan closed.${moneyMoved(game, r.s, bbl)} Debt service ${usdShort(l.monthlyPmt)}/mo, due ${monthLabel(l.maturityM)}.` : "Mezzanine loan closed.");
    void persist(r.s);
  },

  buyOutPartner: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyOutPartner, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? `Partner bought out at ${addressOf(bbl)}.`);
    void persist(r.s);
  },

  sellLandLeaseBack: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(sellLandLeaseBack, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Land sold. You keep the building on a ground lease.");
    void persist(r.s);
  },

  buyLandBack: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyLandBack, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Land bought back.");
    void persist(r.s);
  },

  paydownLoan: async (bbl, amount) => {
    const { game, parcels } = get();
    if (!game || !parcels) return false;
    const r = await runNow(paydownLoan, [game, parcels, bbl, amount]);
    if (r.err) { toast(r.err, "err"); return false; }
    set({ game: r.s });
    const l = r.s.holdings[bbl]?.loan;
    toast(l ? `Paid ${usdShort(Math.abs(moved(game, r.s, bbl)))}. Balance ${usdShort(l.balance)}, debt service ${usdShort(l.monthlyPmt)}/mo.` : r.msg ?? "Loan repaid.");
    void persist(r.s);
    return true;
  },

  payOffLoan: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(payOffLoan, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Loan on ${addressOf(bbl)} repaid for ${usdShort(Math.abs(moved(game, r.s, bbl)))}.`);
    void persist(r.s);
  },

  payOffMezz: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(payOffMezz, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Mezzanine loan on ${addressOf(bbl)} repaid for ${usdShort(Math.abs(moved(game, r.s, bbl)))}.`);
    void persist(r.s);
  },

  recapBuyout: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(recapBuyout, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Investors bought out.");
    void persist(r.s);
  },
  cancelRaise: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(cancelRaise, [game, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Raise canceled at ${addressOf(bbl)}. Legal costs are not refunded.`);
    void persist(r.s);
  },
  closeRaiseNow: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(closeRaiseNow, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Raise closed. Construction started at ${addressOf(bbl)}.${moneyMoved(game, r.s)}`);
    void persist(r.s);
  },
  develop: async (bbl, use, floors, coverage, contract, ltcWanted, custom, lender, spec = 0.5, clear = false) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(clear ? clearAndBuild : startDevelopment, [game, parcels, bbl, use, floors, coverage, contract, ltcWanted, custom, lender, spec]);
    if (r.err) { toast(r.err, "err"); return; }
    const h = r.s.holdings[bbl];
    if (h?.devDraft) {
      const { devDraft: _drop, ...rest } = h;
      r.s = { ...r.s, holdings: { ...r.s.holdings, [bbl]: rest } };
    }
    // the scheme on the desk is now a crane on the lot: take the preview down
    set({ game: r.s, designPreview: null, designPeek: false, designSpin: false });
    const job = r.s.developments[bbl];
    get().focus(bbl, true);      // back to the city, where the work begins
    toast(`Construction started at ${addressOf(bbl)}.${moneyMoved(game, r.s, bbl)}${job ? ` Completes ${monthLabel(job.deliverM)}.` : ""}`);
    void persist(r.s);
  },

  buyDraft: {},
  setBuyDraft: (bbl, patch) => set((st) => ({ buyDraft: { ...st.buyDraft, [bbl]: { ...st.buyDraft[bbl], ...patch } } })),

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

  proposeBts: async (bbl, use, floors, coverage, termY) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(proposeBuildToSuit, [game, parcels, bbl, use, floors, coverage, termY]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Marketing for a build-to-suit tenant.");
    void persist(r.s);
  },

  clearBts: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const hadTerms = !!game.btsProspects?.[bbl];
    const next = await gameAfter(clearBuildToSuit, [game, bbl]);
    if (!next) return;
    set({ game: next });
    toast(hadTerms ? "Build-to-suit commitment dropped. No tenant is signed." : "Build-to-suit marketing stopped.");
    void persist(next);
  },

  convertUse: async (bbl, target, mix) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(clearAndConvert, [game, parcels, bbl, target, mix]);
    if (r.err) { toast(r.err, "err"); return; }
    const h = r.s.holdings[bbl];
    if (h?.devDraft) {
      const { devDraft: _drop, ...rest } = h;
      r.s = { ...r.s, holdings: { ...r.s.holdings, [bbl]: rest } };
    }
    set({ game: r.s });
    const job = r.s.developments[bbl];
    toast(`Conversion started at ${addressOf(bbl)}.${moneyMoved(game, r.s, bbl)}${job ? ` Completes ${monthLabel(job.deliverM)}.` : ""}`);
    void persist(r.s);
  },

  // Buying is a conversation now: the same call opens it and answers their
  // counter, which is why there is one action and not three. It never asks for
  // a lender — agreeing a price and funding the purchase are separate acts.
  offer: async (bbl, price, finalOffer) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(negotiate, [game, parcels, bbl, price, finalOffer]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    const deal = r.s.talks?.[bbl];
    if (deal?.agreed) toast(agreedLine(deal));
    else if (!deal) toast(`The seller of ${addressOf(bbl)} ended talks.`, "err");
    // (the one answer without a price in it: a last month's refusal)
    else if (r.msg) toast(!/\d/.test(r.msg) && deal.theirPrice <= price ? `The seller will take ${usdFull(deal.theirPrice)}. Accept to sign.` : !/\d/.test(r.msg) ? `The seller declined ${usdFull(price)} and wants ${usdFull(deal.theirPrice)}.` : deal.final ? `The seller's best and final: ${usdFull(deal.theirPrice)}.` : `The seller countered at ${usdFull(deal.theirPrice)}.`);
  },

  closeDeal: async (bbl, product, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(closeDeal, [game, parcels, bbl, product, lev]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    const paid = game.talks?.[bbl]?.agreedPrice;
    toast(`Closed on ${addressOf(bbl)}${paid ? ` at ${usdShort(paid)}` : ""}.`);
    deedIsYours(bbl);
  },

  acceptCounter: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(acceptCounter, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    const deal = r.s.talks?.[bbl];
    if (deal?.agreed) toast(agreedLine(deal));
    else if (r.msg) toast(r.msg);
  },

  walkAway: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(walkAway, [game, parcels, bbl]);
    set({ game: r.s }); void persist(r.s);
    const left = game.talks?.[bbl];
    if (left?.agreed && left.deposit) toast(`Purchase canceled. The seller keeps your ${usdShort(left.deposit)} deposit.`, "err");
    else toast("Talks ended. Nothing is owed.");
  },
  raze: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(clearAndDemolish, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${addressOf(bbl)} demolished.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
    deedIsYours(bbl);
  },

  program: async (bbl, jobs) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(startPrograms, [game, parcels, bbl, jobs]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Work started at ${addressOf(bbl)}.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
  },

  stance: async (bbl, v, use) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setStance, [game, bbl, v, use]);
    if (!next) return;
    set({ game: next });
    void persist(next);
  },

  flatsPricing: async (bbl, mode) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setFlatsPricing, [game, bbl, mode]);
    if (!next) return;
    set({ game: next });
    void persist(next);
  },

  flatsTerms: async (bbl, t) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setFlatsTerms, [game, bbl, t]);
    if (!next) return;
    set({ game: next });
    void persist(next);
  },

  ops: async (bbl, v) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setOps, [game, bbl, v]);
    if (!next) return;
    set({ game: next });
    void persist(next);
  },

  standing: async (o) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setStanding, [game, o]);
    if (!next) return;
    set({ game: next });
    if (o.counterWithin !== undefined && game.standing?.counterWithin === undefined) toast(`Your broker counters every offer at asking. You see offers within ${Math.round(o.counterWithin * 100)}%.`);
    void persist(next);
  },

  brokerAll: async (on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(setBrokerAll, [game, parcels, on]);
    if (r.err) { toast(r.err, "err"); return; }
    const next = r.s;
    set({ game: next });
    const n = Object.keys(next.holdings).filter((b) => !!next.holdings[b].broker !== !!game.holdings[b]?.broker).length;
    const at = `${n} building${n === 1 ? "" : "s"}`;
    toast(!n && r.msg ? r.msg : on ? `Leasing brokers hired at ${at}. Commission due on each signed lease.` : `Leasing brokers dropped at ${at}.`);
    void persist(next);
  },

  opsPolicy: async (v, exceptions = false) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setOpsPolicy, [game, v, true, exceptions]);
    if (!next) return;
    set({ game: next, policyDraft: null });
    toast(exceptions ? "Applied to every building you own or buy." : "Applied to buildings on standard and those you buy.");
    void persist(next);
  },

  listSale: async (bbl, ask, mode = "quiet", instructions) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(listForSale, [game, parcels, bbl, ask, mode, instructions]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${addressOf(bbl)} listed at ${usdShort(ask)}.`);
    void persist(r.s);
  },

  listEach: async (rows) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const { s: next, said } = await runForEach(listForSale, rows.map(({ bbl, ask }) => [parcels, bbl, ask, "marketed"]));
    const no = said.findIndex((r) => r.err), done = said.filter((r) => !r.err).length;
    const why = no < 0 ? "" : `${addressOf(rows[no].bbl)}: ${said[no].err}`;
    if (done) set({ game: next });
    const left = rows.length - done;
    toast(`${done} building${done === 1 ? "" : "s"} listed at appraised value.${left ? ` ${left} not listed. ${why}` : ""}`, done ? "ok" : "err");
    if (done) void persist(next);
  },
  delistEach: async (bbls) => {
    const { game } = get();
    if (!game) return;
    const { s: next } = await runForEach(delist, bbls.map((bbl) => [bbl]));
    if (next === game) return;
    set({ game: next });
    toast(`${bbls.length} building${bbls.length === 1 ? "" : "s"} taken off the market.`);
    void persist(next);
  },

  setSaleInstructions: async (bbl, instructions) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(setSaleInstructions, [game, bbl, instructions]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.holdings[bbl]?.sale?.instructions ? "Broker instructions set. Your broker answers bids within them." : "Broker instructions cleared. Every bid comes to you.");
    void persist(r.s);
  },

  runBestAndFinal: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(bestAndFinal, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const live = r.s.holdings[bbl]?.sale?.bids?.filter((b) => !b.dropped) ?? [];
    if (live.length) toast(`Final bids are in. Best ${usdShort(live[0].price)} from ${live[0].name}.`);
    else toast("Every bidder withdrew. Still listed.", "err");
    void persist(r.s);
  },

  takeBid: async (bbl, index, name) => {
    const { game, parcels } = get();
    if (!game || !parcels) return false;
    const r = await runNow(acceptBid, [game, parcels, bbl, index, name]);
    if (r.err) { toast(r.err, "err"); return false; }
    set({ game: r.s });
    const o = r.s.holdings[bbl]?.sale?.offer;
    if (o?.contract) toast(`Contract signed with ${o.from} at ${usdShort(o.price)}. Closes ${monthLabel(o.expiresM)}.`);
    else toast(`${r.msg ?? `${name ?? "The buyer"} withdrew.`} ${bidsLeft(r.s, bbl, name)}`, "err");
    void persist(r.s);
    return !!o?.contract;
  },


  prebuild: async (bbl, use, sf) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buildSpecSuites, [game, parcels, bbl, use as never, sf]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Work started on pre-built suites at ${addressOf(bbl)}.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
  },

  extendLease: async (bbl, idx, who) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const roll = game.holdings[bbl]?.tenants ?? [];
    const at = who === undefined || leaseKey(roll[idx]) === who ? idx : roll.findIndex((t) => leaseKey(t) === who);
    if (at < 0) { toast(MOVED_MSG, "err"); return; }
    const r = await runNow(blendExtend, [game, parcels, bbl, at]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const was = roll[at], now = r.s.holdings[bbl]?.tenants[at];
    toast(was && now && was.name === now.name ? `${now.name} extended to ${monthLabel(now.endM)}.${moneyMoved(game, r.s, bbl)}` : "Lease extended.");
    void persist(r.s);
  },

  // The workout desk. Three ways off the table that you choose; the fourth
  // happens to you if you choose none of them.
  // THE BUNDLE. One process, many deeds — see engine/portfolio.ts.
  sellPortfolio: async (bbls, ask, mode, instructions) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(listPortfolio, [game, parcels, bbls, ask, mode, instructions]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${bbls.length} buildings ${mode === "quiet" ? "offered off market" : "listed"} as a package at ${usdShort(ask)}.`);
    void persist(r.s);
  },

  repricePortfolioSale: async (ask) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(repricePortfolio, [game, ask]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`The package is now listed at ${usdShort(ask)}.`);
    void persist(r.s);
  },

  setPackageInstructions: async (instructions) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(setPortfolioInstructions, [game, instructions]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.portfolioSale?.instructions ? "Broker limits set on the package." : "Broker limits removed from the package.");
    void persist(r.s);
  },

  counterPackageAll: async (price) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(counterAllPortfolio, [game, price]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "", r.s.portfolioSale?.bids.length ? undefined : "err");
    void persist(r.s);
  },

  packageBestAndFinal: async () => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(portfolioBestAndFinal, [game, parcels]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "", r.s.portfolioSale?.bids.length ? undefined : "err");
    void persist(r.s);
  },

  counterPortfolioBid: async (price, who) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(counterPortfolio, [game, price, who]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const of = (g: GameState) => g.portfolioSale?.bids?.find((b) => b.name === who);
    const was = of(game), now = of(r.s);
    if (!now) toast(`${who} withdrew. Package still listed.`, "err");
    else if (was && now.price > was.price) toast(`${who} raised to ${usdShort(now.price)}, best and final.`);
    else toast(`${who} holds at ${usdShort(now.price)}.`);
    void persist(r.s);
  },

  acceptPortfolio: async (who) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(acceptPortfolioBid, [game, parcels, who]);
    // a buyer that cannot close takes its bid with it: the state changed though nothing sold
    if (r.err) { toast(r.err, "err"); if (r.s && r.s !== game) { set({ game: r.s }); void persist(r.s); } return; }
    set({ game: r.s });
    toast(r.msg ?? "Package under contract.");
    void persist(r.s);
  },

  declinePortfolioBid: async (who) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(declinePortfolioBid, [game, who]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${who} declined. Still for sale.`);
    void persist(r.s);
  },

  pullPortfolio: async () => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(delistPortfolio, [game]);
    if (!next) return;
    set({ game: next });
    toast("Package delisted.");
    void persist(next);
  },

  // Elect to carry a defaulted loan out of the rest of the book. See
  // engine/workout.ts — the money is charged in tickWorkouts, not here.
  serviceWorkout: async (bbl, on) => {
    const { game, parcels } = get();
    if (!game) return;
    const r = await runNow(serviceWorkout, [game, bbl, on, parcels ?? undefined]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(on ? "Default payments started. Foreclosure is on hold while you pay." : "Default payments stopped. The foreclosure clock is running.", on ? "ok" : "err");
    void persist(r.s);
  },

  cureDefault: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(cureWorkout, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const l = r.s.holdings[bbl]?.loan;
    toast(`Paid ${usdShort(Math.abs(moved(game, r.s, bbl)))}. ${l ? "The default is cured." : `The loan on ${addressOf(bbl)} is repaid.`}`);
    void persist(r.s);
  },

  askForbearance: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(requestForbearance, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const was = game.workouts?.[bbl]?.junior ? "mezz" as const : "loan" as const;
    const a = game.holdings[bbl]?.[was], b = r.s.holdings[bbl]?.[was];
    if (a && b && (b.extensions ?? 0) > (a.extensions ?? 0)) {
      const down = Math.max(0, a.balance - b.balance), fee = Math.max(0, -moved(game, r.s, bbl) - down);
      toast(`Extended to ${monthLabel(b.maturityM)} at ${b.ratePct.toFixed(2)}%. ${usdShort(fee)} fee, ${usdShort(down)} paid down. Cash sweep on.`);
    } else toast("The lender declined. You can ask once per default.", "err");
    void persist(r.s);
  },

  // THE NOTE DESK. Buying is a decision; servicing is not, and there is
  // deliberately no action here for it — the coupon arrives in tickNotes.
  takeNote: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyNote, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(`Loan bought.${moneyMoved(game, r.s)}`); void persist(r.s);
  },
  restructureNote: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(modifyNote, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); const n = r.s.notes?.find((x) => x.id === id);
    toast(`Loan restructured.${moneyMoved(game, r.s)}${n ? ` Its rate is now ${n.ratePct.toFixed(2)}%, due ${monthLabel(n.maturityM)}.` : ""}`); void persist(r.s);
  },
  fileNote: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(fileOnNote, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); const n = r.s.notes?.find((x) => x.id === id);
    toast(`Foreclosure started${n ? ` on ${n.address}` : ""}.${moneyMoved(game, r.s)}${n?.saleM ? ` Auction ${monthLabel(n.saleM)}.` : ""}`); void persist(r.s);
  },
  offloadNote: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(sellNote, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(`Loan sold.${moneyMoved(game, r.s)}`); void persist(r.s);
  },
  fundPrivateAsk: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(fundPrivateAsk, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(`Loan made.${moneyMoved(game, r.s)}`); void persist(r.s);
  },
  declinePrivateAsk: async (id) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(declinePrivateAsk, [game, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast("Loan request declined."); void persist(r.s);
  },
  acceptPrivateBorrowQuote: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(acceptPrivateBorrowQuote, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(r.msg ?? `Loan signed.${moneyMoved(game, r.s)}`); void persist(r.s);
  },
  declinePrivateBorrowQuote: async (id) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(declinePrivateBorrowQuote, [game, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast("Loan offer declined."); void persist(r.s);
  },
  // A RECEIVER'S BOOK — or a fund winding down. Lives on Marketplace; the
  // engine always put packages on game.portfolios, but nothing ever called
  // buyPortfolio from the UI, so the seizure alert had nowhere to go.
  buyStreetBook: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyPortfolio, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s, page: "portfolio" });
    toast(`Package bought.${moneyMoved(game, r.s)}`);
    void persist(r.s);
  },
  offerStreetBook: async (id, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(offerStreetBook, [game, parcels, id, price]);
    if (r.err) { toast(r.err, "err"); return; }
    const book = (r.s.portfolios ?? []).find((x) => x.id === id);
    if (book) {
      set({ game: r.s });
      toast(book.talks ? `The seller wants ${usdShort(book.talks.theirPrice)}${book.talks.final ? ", best and final" : ""}.` : r.msg ?? "The seller declined your offer.");
    } else {
      set({ game: r.s, page: "portfolio" });
      toast(`Package bought.${moneyMoved(game, r.s)}`);
    }
    void persist(r.s);
  },
  takePrivate: async (firmId, price, financing) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(offerTakePrivate, [game, parcels, firmId, price, financing]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Done.", r.refused ? "err" : "ok");
    void persist(r.s);
  },
  acceptStreetBook: async (id) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(acceptStreetBook, [game, parcels, id]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s, page: "portfolio" });
    toast(`Package bought.${moneyMoved(game, r.s)}`);
    void persist(r.s);
  },
  payOffAtDiscount: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(discountedPayoff, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); toast(`The lender accepted ${usdShort(Math.abs(moved(game, r.s, bbl)))} as full payoff at ${addressOf(bbl)}.`); void persist(r.s);
  },

  handBackKeys: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(deedInLieu, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Deed to ${addressOf(bbl)} returned to the lender. The debt is cleared.`);
    void persist(r.s);
  },

  // Clear a building of its tenants, at a price. The only way to a demolition
  // that does not take a decade.
  buyOutLeases: async (bbl, keepLeasing = false) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyOutTenants, [game, parcels, bbl, keepLeasing]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`All leases at ${addressOf(bbl)} terminated.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
  },

  autoLease: async (bbl, on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const { s: next } = await runForEach(setAutoLease, (Array.isArray(bbl) ? bbl : [bbl]).map((b) => [parcels, b, on]));
    if (next === game) return;
    set({ game: next });
    // Switching it on answers the letters already waiting there, and signing them costs money: say so.
    const answered = game.lois.length - next.lois.length, paid = game.cash - next.cash;
    toast(!on ? "Auto-lease off. New LOIs come to you."
      : answered > 0 ? `Auto-lease on. ${answered} waiting LOI${answered === 1 ? "" : "s"} answered${paid > 0 ? `, ${usdShort(paid)} paid` : ""}.`
      : "Auto-lease on, within your rent and TI limits.");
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
      ? "Automatic paydown on. A covenant breach is paid down from cash."
      : "Automatic paydown off. A covenant breach starts a cash sweep until you pay down, and a default after 2 yr.");
    void persist(next);
  },

  autoCaps: async (caps, was) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const next = await gameAfter(setAutoCaps, [game, parcels, onto(game.autoCaps, was, caps)]);
    if (!next || next === game) return;
    set({ game: next });
    void persist(next);
  },

  buildingAutoCaps: async (bbl, caps, was) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const next = await gameAfter(setBuildingAutoCaps, [game, parcels, bbl, onto(game.holdings[bbl]?.autoCaps, was, caps)]);
    if (!next || next === game) return;
    set({ game: next });
    void persist(next);
  },

  minLease: async (bbl, sf) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setMinLeaseSf, [game, bbl, sf]);
    if (!next || next === game) return;
    set({ game: next });
    void persist(next);
  },

  minLeaseAll: async (sf) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setMinLeaseSfAll, [game, sf]);
    if (!next) return;
    set({ game: next });
    void persist(next);
    toast(sf > 0
      ? `Minimum lease ${Math.round(sf).toLocaleString("en-US")} sf at every building you own or buy.`
      : "No minimum lease size at any building.");
  },

  holdLeasing: async (bbl, on) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(setLeasingHold, [game, bbl, on]);
    if (!next) return;
    set({ game: next });
    toast(on ? `Leasing stopped at ${addressOf(bbl)}. Tenants leave as leases expire.` : `Leasing resumed at ${addressOf(bbl)}.`);
    void persist(next);
  },


  contestLandmark: async (bbl, spend) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(contestLandmark, [game, parcels, bbl, spend]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Attorney hired.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
  },

  appealTax: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(fileTaxAppeal, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const due = r.s.holdings[bbl]?.taxAppeal?.decideM;
    toast(`Property tax appeal filed.${moneyMoved(game, r.s, bbl)}${due ? ` Decision ${monthLabel(due)}.` : ""}`);
    void persist(r.s);
  },

  setDepositBank: (id) => {
    const { game } = get();
    if (!game) return;
    const l = game.lenders?.find((x) => x.id === id);
    if (!l || l.failedM !== undefined || l.kind === "conduit") { toast("That lender does not take deposits.", "err"); return; }
    const next = { ...game, bankId: id };
    set({ game: next });
    toast(`Cash now held at ${l.name}.`);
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
  assemble: async (bbls, opts) => {
    const { game, parcels, adjacency } = get();
    if (!game || !parcels || !adjacency) return;
    const r = await runNow(assembleLots, [game, parcels, adjacency, bbls, opts]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Lots assembled into one site.");
    void persist(r.s);
  },

  groundLease: async (bbl, years, review = "fixed") => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(offerGroundLease, [game, parcels, bbl, years, review]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${addressOf(bbl)} offered on a ${Math.round(years)} yr ground lease.`);
    void persist(r.s);
  },

  pullGroundOffer: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(pullGroundOffer, [game, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.msg ?? "Ground lease offer withdrawn.");
    void persist(r.s);
  },

  delistSale: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(delist, [game, bbl]);
    if (!next) return;
    set({ game: next });
    toast(`${addressOf(bbl)} delisted.`);
    void persist(next);
  },

  acceptOffer: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(acceptSaleOffer, [game, parcels, bbl]);
    // A BUYER THAT CANNOT PAY HAS NO OFFER (sales.rs accept_sale_offer): it stayed up with Accept on it, and each press brought
    // the same refusal and the same card back
    if (r.err && BUYER_BROKE.test(r.err)) {
      toast(`${r.err} The offer is off.`, "err");
      // (never awaited: it is a decision of its own, which waits for this one to end. Waited for, each held the other, and nothing
      // could be decided nor a month played until the game was opened again. test/one-decision.mjs)
      if (get().game === game) void get().dropFailedBuyer(bbl);
      return;
    }
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // signed today, paid for when the buyer is ready to close (sales.rs sign_offer)
    const o = r.s.holdings[bbl]?.sale?.offer;
    if (o?.contract) { toast(`Contract signed with ${o.from} at ${usdShort(o.price)}. Closes ${monthLabel(o.expiresM)}.`); void persist(r.s); return; }
    const n = r.s.exits?.length ?? 0;
    // The close sweeps idle cash against a drawn line, so the account's move
    // understates the proceeds by the paydown — added back. A vehicle deed's
    // proceeds land in the fund, not the account: no row.
    // A co-owned deed's account move is the sponsor's share — shown as is.
    const fundDeed = !!game.holdings[bbl]?.fundOwned;
    const paydown = (game.loc?.balance ?? 0) - (r.s.loc?.balance ?? 0);
    const sold = n > (game.exits?.length ?? 0) ? r.s.exits[n - 1] : null;
    const cash = r.s.cash - game.cash + paydown;
    if (sold && cardsOpen()) set((st) => ({ exitCards: [...st.exitCards, { i: n - 1, cash: fundDeed ? undefined : cash, fund: sharedWithFund(game, bbl) }] }));
    const opened = (r.s.exchanges?.length ?? 0) > (game.exchanges?.length ?? 0);
    toast(`${sold ? `Sold for ${usdShort(sold.price)}.` : "Sold."}${fundDeed ? " Proceeds went to the fund." : cash < 0 ? ` You paid ${usdShort(-cash)} to clear its loan and costs.` : ` ${usdShort(cash)} added to cash.`}${
      opened ? " 1031 exchange open. Deadline on Portfolio." : ""}`);
    void persist(r.s);
  },

  counterBid: async (bbl, index, price, who) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const bids = game.holdings[bbl]?.sale?.bids ?? [];
    const at = who === undefined || bids[index]?.name === who ? index : bids.findIndex((b) => b.name === who);
    if (at < 0) { toast(MOVED_MSG, "err"); return; }
    const r = await runNow(counterBid, [game, parcels, bbl, at, price]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    const b = bids[at];
    if (b && r.s.holdings[bbl]?.sale?.bids?.find((x) => x.name === b.name)?.dropped) toast(`${b.name} withdrew. ${bidsLeft(r.s, bbl)}`, "err");
    else if (r.msg) toast(r.msg);
  },

  counterAll: async (bbl, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(counterAll, [game, parcels, bbl, price]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    toast(r.msg ?? "", r.s.holdings[bbl]?.sale?.bids?.some((b) => !b.dropped) ? undefined : "err");
  },

  reprice: async (bbl, ask) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(repriceListing, [game, parcels, bbl, ask]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    toast(`${addressOf(bbl)} is now listed at ${usdShort(ask)}.`);
  },

  counterSale: async (bbl, price) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(counterSale, [game, parcels, bbl, price]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s }); void persist(r.s);
    if (!r.s.holdings[bbl]?.sale?.offer) toast(`The buyer withdrew from ${addressOf(bbl)}.${r.s.holdings[bbl]?.sale ? " Still listed." : ""}`, "err");
    else if (r.msg) toast(r.msg);
  },

  declineOffer: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(declineSaleOffer, [game, bbl]);
    if (!next) return;
    set({ game: next });
    toast(`Offer for ${addressOf(bbl)} declined.${nextInLine(next, bbl) || `${game.holdings[bbl]?.sale?.offer?.cover ? " The backup has gone too." : ""}${next.holdings[bbl]?.sale ? " Still listed." : ""}`}`);
    void persist(next);
  },

  dropFailedBuyer: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const next = await gameAfter(declineSaleOffer, [game, bbl]);
    if (!next) return;
    set({ game: next });
    const sale = next.holdings[bbl]?.sale;
    if (sale && !sale.unsolicited) toast(`${addressOf(bbl)} is back on the market at ${usdShort(sale.ask)}.${nextInLine(next, bbl)}`);
    void persist(next);
  },

  renovate: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(startRenovation, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Renovation started at ${addressOf(bbl)}.${moneyMoved(game, r.s, bbl)}`);
    void persist(r.s);
  },

  broker: async (bbl, on) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(setBroker, [game, parcels, bbl, on]);
    if (r.err) { toast(r.err, "err"); return; }
    const next = r.s;
    set({ game: next });
    toast(on ? `Leasing broker hired at ${addressOf(bbl)}. Commission due on each signed lease.` : `Leasing broker dropped at ${addressOf(bbl)}.`);
    void persist(next);
  },

  rateCap: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(buyRateCap, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const c = r.s.holdings[bbl]?.loan?.cap;
    toast(`Rate cap bought for ${usdShort(Math.abs(moved(game, r.s, bbl)))}.${c ? ` SOFR capped at ${c.strike.toFixed(2)}% until ${monthLabel(c.expiresM)}.` : ""}`);
    void persist(r.s);
  },

  openFacility: async (bbls, productId, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(openFacility, [game, parcels, bbls, productId, lev]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Portfolio facility signed.${moneyMoved(game, r.s)}${r.s.facility ? ` ${r.s.facility.ratePct.toFixed(2)}%, due ${monthLabel(r.s.facility.maturityM)}.` : ""}`);
    void persist(r.s);
  },

  refiFacility: async (productId, lev) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(refinanceFacility, [game, parcels, productId, lev]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Portfolio facility refinanced${r.s.facility ? ` at ${r.s.facility.ratePct.toFixed(2)}%` : ""}.${moneyMoved(game, r.s)}${r.s.facility ? ` Due ${monthLabel(r.s.facility.maturityM)}.` : ""}`);
    void persist(r.s);
  },

  repayFacility: async (amount, useLine = false) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(repayFacility, [game, amount, parcels, useLine]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.facility ? `Paid ${usdShort(-cashMoved(game, r.s))}. Balance ${usdShort(r.s.facility.balance)}.` : "Portfolio facility repaid.");
    void persist(r.s);
  },

  releaseFacility: async (bbl) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(releaseFromFacility, [game, parcels, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`${addressOf(bbl)} released for ${usdShort(-cashMoved(game, r.s))}.${r.s.facility ? "" : " The portfolio facility is repaid."}`);
    void persist(r.s);
  },

  raiseFund: async (size) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(raiseFund, [game, size]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Raising a ${usdShort(r.s.fundRaise?.target ?? 0)} fund.${moneyMoved(game, r.s)}`);
    void persist(r.s);
  },

  callFundCapital: async (amount) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(callFundCapital, [game, amount]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Called ${usdShort(amount)} into the fund.${moneyMoved(game, r.s)}`);
    void persist(r.s);
  },

  distributeFund: async (amount) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(distributeFund, [game, amount]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    // (what left the fund: its record of payouts leaves your promote out)
    const out = (game.fund?.cash ?? 0) - (r.s.fund?.cash ?? 0), yours = cashMoved(game, r.s);
    toast(`Distributed ${usdShort(out)}: ${usdShort(yours)} to you, ${usdShort(Math.max(0, out - yours))} to investors.`);
    void persist(r.s);
  },

  lendToFund: async (on) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(lendToFund, [game, on]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const lent = -cashMoved(game, r.s);
    if (lent >= 1) toast(`Lent the fund ${usdShort(lent)}.`);
    void persist(r.s);
  },
  stopFundJob: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(stopFundJob, [game, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.news[0]?.text ?? "Job stopped.");
    void persist(r.s);
  },
  buyFromFund: async (bbl) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(buyFromFund, [game, bbl]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(r.s.news[0]?.text ?? "Bought from the fund.");
    void persist(r.s);
  },

  setFundPick: (bbl, split) => {
    const { game } = get();
    if (!game) return;
    const v = Math.max(0, Math.min(1, Math.round(split * 100) / 100));
    const next = { ...game, fundPicks: { ...game.fundPicks, [bbl]: v } };
    set({ game: next });
    void persist(next);
  },

  setLoiFocus: (id, counter = false) => set({ loiFocusId: id, loiFocusCounter: counter }),
  keepLoiDraft: (id, draft) => set((st) => ({ loiDrafts: Object.fromEntries([...Object.entries(st.loiDrafts).filter(([k]) => Number(k) !== id && st.game?.lois.some((l) => l.id === Number(k) && !l.countered)), ...(draft ? [[id, draft] as const] : [])]) })),

  drawCredit: async (amt) => {
    const { game, parcels } = get();
    if (!game || !parcels) return;
    const r = await runNow(drawLoc, [game, parcels, amt]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    const rate = await settleReads(() => locRate(r.s), () => get().game === r.s);
    toast(`Drew ${usdShort((r.s.loc?.balance ?? 0) - (game.loc?.balance ?? 0))}${rate ? ` at ${rate.toFixed(2)}%` : ""}. Excess cash repays it at month end.`);
    void persist(r.s);
  },

  repayCredit: async (amt) => {
    const { game } = get();
    if (!game) return;
    const r = await runNow(repayLoc, [game, amt]);
    if (r.err) { toast(r.err, "err"); return; }
    set({ game: r.s });
    toast(`Paid ${usdShort((game.loc?.balance ?? 0) - (r.s.loc?.balance ?? 0))} on the line of credit. Balance ${usdShort(r.s.loc?.balance ?? 0)}.`);
    void persist(r.s);
  },

  keepAutoAs: async (slot) => {
    const g = await loadSave(AUTO_SLOT);
    return !!g && await writeNamed(slot, g.state, g.town);
  },

  refreshSlots: async () => {
    const all = await listSaves();
    set({ slots: all.filter((m) => !isAutoSlot(m.slot)).sort((a, b) => b.savedAt - a.savedAt), autoSave: all.find((m) => m.slot === AUTO_SLOT) ?? null });
  },

  saveTo: async (slot) => {
    if (!get().game) return false;
    if (isIronman(get().game)) { toast(IRONMAN_MSG, "err"); return false; }
    // A save taken while the month is out would be the month before. (While another opens, it is the one on screen.)
    if (!opening) await settled();
    const { game } = get();
    if (!game) return false;
    if (isAutoSlot(slot)) { toast("That name is reserved. Choose another.", "err"); return false; }
    if (simBusy()) { toast(HOLD_MSG, "err"); return false; }
    // Save the same immutable snapshot as autosave. Re-publishing a stamped
    // copy after IndexedDB commits would also roll back any intervening action.
    return writeNamed(slot, game);
  },

  loadFrom: async (slot) => {
    if (isIronman(get().game)) { toast(IRONMAN_MSG, "err"); return; }
    // a month or a decision already out lands first, in the campaign it was made in
    await settled();
    if (simBusy()) { toast(HOLD_MSG, "err"); return; }
    if (opening) return;
    opening = true;
    try {
      const { parcels } = get();
      // A SAVE CARRIES ITS OWN TOWN.
      //
      // Rebuild the town it was played in when the seed (or island) does not
      // match what is live, by the same reload as Continue. Its record
      // says which town that is: the save is read once, by whichever opens it.
      const peek = await peekSave(slot), of = (await saveRecord(slot))?.town, game = get().game;
      if (!peek || !parcels) { toast("That save could not be opened.", "err"); return; }
      if (of?.island === "region") { toast(REGION_SAVE_REFUSAL, "err"); return; }
      const old = of && versionRefusal(of.v);
      if (old) { toast(`That save cannot be opened: ${old}.`, "err"); return; }
      const hereSeed = game?.citySeed ?? currentSeed(), hereIsland = game?.cityIsland ?? currentCity();
      if (of && (
        of.seed !== hereSeed >>> 0
        || (of.island ?? currentCity()) !== hereIsland
        || of.size !== game?.citySize
        || of.dev !== game?.cityDev
        // A missing plan needs independent recovery, even on the same seed.
        || of.plan === undefined || of.plan !== game?.cityPlan
        // and so is the same seed with more or fewer parks
        || (of.parks ?? "medium") !== (game?.cityParks ?? "medium")
        // and the same seed under the other street generator
        || (of.streets ?? "classic") !== (game?.cityStreets ?? "classic")
        // and the live table holds this game's cut lots (splits):
        // loaded over it, a save from earlier in the run would walk lots its splits have not
        // cut yet, and in another order. A rebuilt town has exactly the save's.
        || of.cuts || hasCuts(game)
        // and the town on screen is not lot for lot the one the save kept
        || (game && !sameLots(peek.town, townOf(game)))
      )) {
        // (a new page would start the benchmark over, on top of its results)
        if (BENCH) { toast("That save needs its city built again.", "err"); return; }
        toast(`Loading ${slotName(slot)}. Rebuilding its city first.`);
        try {
          sessionStorage.setItem(RESUME_FLAG, "1");
          sessionStorage.setItem(RESUME_SLOT, slot);
        } catch { /* private mode: the menu, with Continue offered */ }
        location.reload();
        return;
      }
      const raw = (await loadSave(slot))?.state;
      if (!raw) { toast("That save could not be opened.", "err"); return; }
      const prepared = await prepareResume(raw);
      if (!prepared.ok) {
        toast(prepared.reason === REGION_SAVE_REFUSAL ? prepared.reason : `That save cannot be opened: ${prepared.reason}.`, "err");
        return;
      }
      const saved = prepared.state;
      if (!fitsTown(saved, parcels)) { toast("That save is from another city and cannot be loaded here.", "err"); return; }
      // The digest snapshot belongs to the campaign that was live before the
      // load — a waterfall diffed across two campaigns would be fiction. The
      // docket snoozes go with it: they are absolute months, and a snooze set
      // at month 100 would sit on a loaded month-50 save for four game years.
      lastReadings.clear();
      set({ game: saved, selectedBBL: null, policyDraft: null, page: "none", prevForDigest: null, docketSnooze: {}, cardSeen: [], newsAway: [], loiDrafts: {}, ...NOTHING_SAID });
      unsaid = null;
      saidLines(monthLines());
      tierFlashed.clear();
      said.seed = undefined;   // (an earlier month of the same game: its years are told again)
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
      set({ toast: { text: `Loaded ${slotName(slot)}, ${monthLabel(saved.month)}.`, kind: "ok", at: Date.now(), alone: true } });
    } finally { opening = false; }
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
    if (isIronman(game)) { toast(IRONMAN_MSG, "err"); return; }
    const g: GameState = { ...game, cash: game.cash + 100_000_000 };
    g.news = [{ q: g.month, kind: "info", text: "Test money: $100.0M added to cash from the Saves page." }, ...g.news];
    set({ game: g });
    void persist(g);
    toast("$100M of test money added to cash.");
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
  menuOpen: false,
  setMenuOpen: (menuOpen) => set(menuOpen ? { menuOpen, autoplay: 0 } : { menuOpen }),
  saveToLeave: async () => {
    if (!get().game) return true;
    if (persistTimer !== null) { clearTimeout(persistTimer); persistTimer = null; }
    pendingGame = queuedGame = null;
    await writeChain;
    try { await saveGame(AUTO_SLOT, get().game!, true); return true; }
    catch (e) { toast(`Not saved: ${saveErrText(e)}. Save under a name, or try again.`, "err"); set({ menuOpen: false }); return false; }
  },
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
    // EVERY NEW GAME STARTS WITH THE CARDS ON (owner, Oct 2026): a switch
    // turned off in a past campaign, or a kind muted there, does not follow
    // the player into the next town.
    try { localStorage.setItem("bw:alerts", "on"); localStorage.setItem("bw:alerts-muted", "[]"); } catch { /* private mode */ }
    setRise(null);
    setRise({ dealt: 0 });
    set({ phase: "generating", building: islandName(island, seedIn), loadError: null, alertsOff: false, mutedAlerts: [] });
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
      if (!setup.firmName && nativeEngine.ready()) setup.firmName = (await setupRead<{ name: string }>("generateFirmName", [seed])).name;
      // (the PC benchmark pins it, so its months are the same months every run: src/godot/bench.ts)
      const runSeed = benchRunSeed() ?? ((crypto.getRandomValues(new Uint32Array(1))[0] || 1) >>> 0);
      // the town and its opening market, dealt together off the page's thread
      const parks = setupIn?.parks && setupIn.parks !== "medium" ? setupIn.parks : undefined;
      // every new town is Natural (owner, 2026-11-12); a written or fixed island ignores it
      const streets = setupIn?.streets === "classic" ? undefined : "natural" as const;
      const { built, parcels, game: dealt } = await buildTown(island, seed, size, dev, undefined, { runSeed, money, setup }, parks, streets);
      const opening = openingState(dealt!, {
        cityIsland: island, citySeed: seed, citySize: size, cityDev: dev, cityPlan: CITY_PLAN,
        cityParks: parks ?? "medium", cityStreets: streets ?? "classic", cityLots: Object.keys(parcels).length,
      });
      const g = pendingGoal.id ? { ...opening, goal: newGoal(pendingGoal.id, opening.month, opening) } : opening;
      await enterTown(g, built);
      set({ resume: null });
      persist(g);
    } catch (e) {
      set({ phase: "menu", building: null });
      console.error("the city could not be drawn", e);
      get().setLoadError(`The city could not be drawn. Try again, or start another city. If it happens again, report this: ${(e as Error).message}`);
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
    if (!r) { toast("That save could not be opened.", "err"); return; }
    await get().continueRun(r);
  },

  continueRun: async (requested) => {
    const r = requested ?? get().resume;
    if (!r) return;
    setRise(null);
    set({ phase: "generating", building: islandName(r.island, r.seed), loadError: null, townOdd: null });
    cutFor(r);   // (cut by now, where the menu offered this game)
    const run = ++runs;
    await painted();
    try {
      // (a game handed over by the engine has its town in its last save)
      const read = await loadSave(r.slot), raw = r.state ?? read?.state;
      const keep = !r.state || read?.state.seed === r.state.seed ? read?.town : undefined;
      // Godot puts the town up while the engine opens the save: the town is known, unless the game has cut its lots or it
      // came out another way
      if (raw && !hasCuts(raw)) void townAhead()?.then(({ built }) => {
        if (run === runs && get().phase === "generating" && built?.lotPrints && keep && !lotsChanged(keep.lots, built.lotPrints, Object.keys(built.parcels))) offerCity(built);
      });
      const prepared = r.state ? { ok: true as const, state: r.state } : raw ? await prepareResume(raw) : null;
      if (!prepared?.ok) {
        set({ phase: "menu", building: null });
        toast(!prepared || prepared.ok ? "That save could not be opened." : prepared.reason === REGION_SAVE_REFUSAL ? prepared.reason : `That save cannot be opened: ${prepared.reason}.`, "err");
        return;
      }
      const rebuilt = await rebuildTown(prepared.state,
        async (plan, parks, streets, maths) => {
          const town = await buildTown(r.island, r.seed, r.size, r.dev, plan, undefined, parks, streets, maths);
          return { ...town, prints: town.built.lotPrints };
        },
        async table => {
          await nativeLaneTown(table, null, 0, (c, a, b, n) => nativeEngine.call(c, a, b, n));
          return setupRead<GameState["econ"]["baseStock"]>("stockFromParcels", []);
        }, keep);
      if (!rebuilt) {
        set({ phase: "menu", building: null });
        toast("The streets in that save could not be rebuilt. Try an earlier save of the same game.", "err");
        return;
      }
      const { game: saved, town: { built, parcels }, odd } = rebuilt;
      // THE CUT LOTS FIRST (engine/sim.ts restoreCuts): a save holds split lots that the
      // generator does not cut, and its listings and deeds name them. Asked before they were
      // put back, the gate below would refuse a campaign with a split lot on the tape.
      // In the order they were cut, because that order is the order the engine walks the town.
      await cutsHere(saved, parcels);
      // A save only fits if every deed in it exists in THIS town. It should,
      // because the town was rebuilt from the save's own three fields — this
      // catches a generator change that moved the lot lines under an old
      // campaign, which is the one case where continuing would hand back a
      // portfolio of parcels that are not there.
      if (!fitsTown(saved, parcels)) {
        set({ phase: "menu", building: null });
        toast("The city in that save no longer matches this version, so the game cannot be continued.", "err");
        return;
      }
      // The deeds are there, but the city is not the one the save was played in: said before play, never after.
      if (odd && !r.anyway) {
        set({ phase: "menu", building: null, townOdd: { run: r, changed: odd.changed?.length, of: odd.of,
          yours: odd.changed?.filter((b) => saved.holdings[b]).length } });
        return;
      }
      setCity(r.island);
      setSeed(r.seed, r.island);
      setSize(r.size, r.island);
      setDev(r.dev, r.island);
      await enterTown(saved, built);
      if (r.state) persist(saved);
      const town = keepOf(built);
      if (!keep && !odd && town) void keepTownBeside(saved, town).catch(() => {});
    } catch (e) {
      set({ phase: "menu", building: null });
      console.error("the city could not be drawn", e);
      get().setLoadError(`The city could not be drawn. Try again, or start another city. If it happens again, report this: ${(e as Error).message}`);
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
async function resumeFromSlot(slot: string): Promise<Resume | null> {
  // its town and month as the saves list has them, with the save unread: the load itself reads it, once
  const m = await saveRecord(slot), t = m?.town;
  return m && t ? {
    slot, island: t.island ?? currentCity(), seed: t.seed, size: t.size ?? currentSize(), dev: t.dev ?? currentDev(),
    month: m.month, cash: m.cash, savedAt: m.savedAt, town: t,
    ...(m.ironman ? { ironman: true } : {}), ...(m.over ? { over: true } : {}),
  } : null;
}
/** The games gone on with so far: what one of them started is not for the next. */
let runs = 0;
/** The town of a save the player may go on with is cut while they read the menu (townClient.ts). */
const cutFor = (r: Resume | null) => cutTownAhead(r?.town ? townAsked(r.island, r.seed, r.size, r.dev, r.town.plan ?? 1, r.town.parks, r.town.streets) : null);
/** What Continue asks for, to go on with `g`. */
export function resumeOf(g: GameState, slot: string): Resume | null {
  if (typeof g !== "object" || g.citySeed === undefined) return null;
  return {
    slot,
    island: g.cityIsland ?? currentCity(),
    seed: g.citySeed! >>> 0,
    size: g.citySize ?? currentSize(),
    dev: g.cityDev ?? currentDev(),
    month: g.month,
    cash: g.cash,
    savedAt: Date.now(),
    ...(isIronman(g) ? { ironman: true } : {}),
    ...(g.gameOver ? { over: true } : {}),
  };
}

export async function bootMenu() {
  let resume: Resume | null = null;
  // A save store that will not open is a reason to offer a new town, never a
  // reason to sit on "looking for a game in progress" forever. Private-mode
  // browsers land here.
  try {
    const metas = await listSaves();
    // Newest state first: usually the debounced autosave, but a named snapshot
    // written later is equally valid. Continue means "where I last left off", so
    // a game that has ended comes after every one that has not, and a yearly
    // copy is not a game of its own.
    const latest = metas.filter((m) => !m.slot.startsWith("Auto · "))
      .sort((a, b) => Number(!!a.over) - Number(!!b.over) || b.savedAt - a.savedAt);
    for (const m of latest) {
      const r = await resumeFromSlot(m.slot);
      if (!r) continue;
      resume = r;
      break;
    }
  } catch { /* no save store: there is nothing to continue, and that is fine */ }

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
  // (with a save already asked for, nothing is cut for another)
  if (!asked) cutFor(resume);
  useStore.setState({ resume, phase: "menu" });
  if (asked && askedSlot) {
    const r = await resumeFromSlot(askedSlot);
    if (r) {
      await useStore.getState().continueRun(r);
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
  dropNativeGuess(st.game, st.parcels);   // (a Month click lands on a state the engine is playing on from already)
  if (aheadTimer !== null) clearTimeout(aheadTimer);
  aheadTimer = setTimeout(() => {
    aheadTimer = null;
    const now = useStore.getState();
    if (!now.game || !now.parcels || now.game.gameOver || simBusy()) return;
    primeAhead(now.game, now.parcels, now.adjacency, clockSeen(now));
  }, 300);
});

// LOTS SPLIT MID-GAME (engine/lotsplit.ts). A recorded split's lots are already in the page's parcel table and
// BBL list (the native month copies them in: state/nativeMonth.ts adoptCuts); here its rings replace the parent's
// on the map — cut from the parent's ring by the recipe's lines, in the order recorded — and the map is
// handed the new city. Per split, once; a reload redraws them all.
let bblsSeen = -1;
useStore.subscribe((st) => {
  const g = st.game, parcels = st.parcels, city = st.city as (GeneratedCity & { splitsDrawn?: number[] }) | null;
  if (!g?.splits?.length || !parcels || !city) return;
  const added = st.bbls.length !== bblsSeen;
  bblsSeen = st.bbls.length;
  const drawn = new Set(city.splitsDrawn ?? []);
  const todo = g.splits.filter((sp) => sp.done && !drawn.has(sp.id));
  if (!todo.length) { if (added) useStore.setState({ bbls: [...st.bbls] }); return; }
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

// another game, or an earlier month of this one: what was picked in the last one does not carry over
useStore.subscribe((st, was) => {
  if (st.game !== was.game && was.game && (st.game?.seed !== was.game.seed || st.game.month < was.game.month) && Object.keys(st.buyDraft).length) useStore.setState({ buyDraft: {} });
});
