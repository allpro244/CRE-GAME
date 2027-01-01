/**
 * THE BUYING FILE: what opens for a building or a lot you do not own
 * (owner, 2026-12-03). The property file's mirror for the other side of the
 * table. Houses keep the classic page.
 *
 * One decision, the bid (ui-revamp/DECLUTTER.md):
 *   - left: four figures (what it costs, what it earns), the price line, the
 *     ways to pay, and what could go wrong. Under them, one line each until
 *     opened: rents, appraisal, parts, the buildings you own;
 *   - right: the talks or the contract with the one action to take now, the
 *     financing once a price is on the table, the seller, and the rent roll.
 *
 *   - under both, on a building for sale: the building itself, its leases,
 *     income and place, as on a page of your own (owner, 2026-12-31). An owner
 *     you write to has shown nothing, so its page stops at the offer.
 *
 * No IRR: the engine does not compute one for a
 * building you do not own, so the page does not invent one.
 *
 * Display only. Every figure is the engine's, every action the store's (the
 * same ones AcquireDesk.tsx and ParcelDesk.tsx call), so nothing here can
 * disagree with another screen. The seller's reserve in a blind conversation
 * is never shown in any form (types.ts Approach.reserve).
 */
import { createPortal } from "react-dom";
import { BuildingPicture, hasBuilding } from "@/ui/kit/BuildingPicture";
import { useNewLook } from "@/ui/look";
import { askAgain, finalRefused, reopensM } from "@/shared/acquire";
import { LOAN_MOVES, LoanSince } from "@/ui/panels/LoanSince";
import Slider from "@/ui/Slider";
import { offerMarks, overUnder, vsAsk } from "@/ui/advisor";
import { useClosingCheck } from "@/ui/closingCheck";
import { walkTo } from "@/ui/WalkDrop";
import { GODOT } from "@/godot/bridge";
import Fold from "@/ui/Fold";
import { KeyFigures, type KeyFigure } from "@/ui/kit/KeyFigures";
import { Menu } from "@/ui/kit/Menu";
import { ColumnsMenu, useColumns, type Choice } from "@/ui/kit/Columns";
import { nativeReadsVersion, withReadStatus } from "@/iface/runtime";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { overPage } from "@/ui/kit/overPage";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, BuiltClass, Approach, DevUse, Talks } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelTable, ParcelRecord } from "@/data/types";
import { openForTyping } from "@/ui/selectAll";
import { cityAppraisal, resolveRec, marketValueBridge, capRateFor, capPlanBillMo, condWear, remainingAbatement, inPlace, appraise, ownedHoldingValue, ownedHoldingNoiYr } from "@/iface/gen/value";
import type { ValueBridge } from "@/shared/types/engine/value";
import { maxBuildable, planDevelopment, replacementCost, takeoverEquityNeed, tierProfit } from "@/iface/gen/dev";
import { BuyScore } from "./BuyScore";
import { ListedBuilding } from "./PropertyFile";
import { landSaleComps } from "./comps";
import { LandComps } from "./LandComps";
import { jobSite, othersAtWork } from "@/shared/cityJobs";
import { OthersJob } from "./OthersJob";
import { gradeOf, ownerOf } from "@/iface/gen/rivals";
import { sellerOf, lastMonthOf, approachLive, approachLastM, settleRead } from "@/iface/gen/acquire";
type SettleRead = ReturnType<typeof settleRead>;
import { negId } from "@/shared/negotiation";
import { labelOf } from "@/iface/gen/storyline";
import { streetView } from "@/iface/gen/firmDeals";
import { situationCard } from "@/iface/gen/holderFloor";
import { holdersUnderPressure } from "@/iface/gen/holderLife";
import { WHY_SELL } from "@/ui/panels/OwnersDesk";
import { ownerAt } from "@/iface/gen/ownership";
import { coldOnDeed, coldRefuseMsg, holderOf } from "@/iface/gen/owners";
import { assemblagePressure, buyQuote } from "@/iface/gen/actions";
import { onIncome } from "@/iface/gen/debt";
import { PRODUCTS } from "@/shared/debt";
import { partSchedule } from "@/iface/gen/capplan";
import { PART_LABEL } from "@/shared/value";
import { stayingPower, lenderByName } from "@/iface/gen/lenders";
import { spendable, locDrawFor } from "@/iface/gen/credit";
import { SMALL_LOAN, cashToClose, closeShort, closeShortLine, lineInterestYr, pickBuyProduct, whyThisLoan, yourDeposit } from "@/ui/afford";
import {
  closingLines, covenantTest, depositAt, depositShortLine, fixed, loanFacts, loanLimitLine, loanTerm, loanWords,
  noLoanLine, otherFirmsLine, purchaseFunding, purchaseOffers, refusalReason,
  overWords,
} from "@/ui/panels/purchaseTerms";
import { CancelPurchaseButton, LeaveTalks } from "@/ui/panels/SaleConfirm";
import { Gloss } from "@/ui/Glossary";
import { fundSplitOf } from "@/iface/gen/fund";
import { fundName } from "@/ui/kit/Owner";
import { leaseOutlook, lookingFor } from "@/iface/gen/streetRolls";
import { planSpec } from "@/iface/gen/types";
import { gaAddedYr, gaSavedYr, nextBuildingStaffYr, nextClosingStaff } from "@/iface/gen/sim";
import { outlookLine } from "./read";
import { useVacantSf, renewalIntent, minLettableSf } from "@/iface/gen/leasing";
import { rentableSf, useRentableSf, flatsRollPsf, flatsMarkPsf, landRead, lotStatementYr, siteAtWork } from "@/iface/gen/value";
import { schemeLabel } from "@/ui/panels/SiteFinder";
import { streetBestBid } from "@/iface/gen/propmarket";
import { buildNow, payNow } from "@/ui/kit/scheme";
import { HistoricBanner, historicWord } from "@/ui/kit/Historic";
import { districtLabel, isMixedUse, mixName, uses as usesOf } from "@/iface/gen/mix";
import { describePropertyEvent, propertyTimeline } from "@/iface/gen/history";
import { capFirst, usd, usdExact, sf } from "@/ui/format";
import { blindBidPrice, parsePriceInput, nicePriceStep } from "@/ui/priceBounds";
import { openViewOn } from "@/ui/deskView";
import { Beside } from "./Beside";
import { lotPlan, StageTable } from "./Stages";
import { DESK_USES, coverFor, legalUses, mixFor, topFloors } from "@/ui/kit/scheme";
import { bestFloors } from "@/iface/gen/proforma";
import { CONSTRUCTION_LENDER } from "@/shared/types";
import { useSettled } from "@/ui/useSettled";
import { FundChoice, OfferPayer, closeWords, fundRefusal } from "@/ui/panels/FundSplit";
import { fundLoanRoom, loanWithin } from "@/ui/fundLoans";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy, loanLead } from "@/ui/whyLinks";
import { worthToday } from "@/ui/panels/broker";
import { bankSale, LocSplitHint, occRead, sinceAppraised, useLabel } from "@/ui/panels/shared";
import { bridgeLine, leaseRentVsMarket } from "@/ui/panels/ValueBridge";
import { DisclosedRoll, rollWords } from "@/ui/panels/AcquireDesk";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { PropertyMemo } from "@/ui/panels/PropertyOverview";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { AssetHistory } from "@/ui/panels/PropertyDesks";
import { SiteCtx, useSiteSel, SiteStage, SiteLensCtl } from "./Site";
import "./file.css";
import { useNativeReads } from "@/state/nativeReads";
import { Mark } from "@/ui/kit/Mark";

const pc = (x: number, d = 2) => `${fixed(x * 100, d)}%`;
const signedPc = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
const usdSigned = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x))}`;
/** Dollars and cents a foot, the minus before the dollar sign. */
const psf = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}/sf`;
const vs = (a: number, b: number) => (!(b > 0) ? "" : Math.abs(a / b - 1) < 0.0005 ? "0.0%" : signedPc(a / b - 1));
/** The last month a price agreed today can be closed in (three months, counting this one). */
const closeByFrom = (month: number) => monthLabel(month + 2);

/** A year's rent on the disclosed roll, flats and leases together. */
function rollRentYr(rec: ParcelRecord, econ: GameState["econ"], roll: NonNullable<ReturnType<typeof inPlace>["h"]>): number {
  const leases = (roll.tenants ?? []).reduce((a, t) => a + t.sf * t.rentPsf, 0);
  const flatsSf = useRentableSf(rec, "multifamily") * (roll.occ ?? 0);
  return leases + (flatsSf > 0 ? flatsSf * flatsRollPsf(rec, econ, roll) : 0);
}

// ---------------------------------------------------------------- the state

/** Where this deed stands with you: the one thing the steps rail and the card follow. */
type Phase =
  | { k: "cold"; msg: string; px: number }         // an owner you fell out with: this price or nothing
  | { k: "listed" }                                  // on the market, nothing said yet
  | { k: "talks"; t: Talks }                         // a listed building, in talks
  | { k: "contract"; t: Talks }                      // a price agreed: fund it
  | { k: "named"; a: Approach; last: number }                      // off-market, they named a number
  | { k: "blind"; a: Approach; last: number }                      // off-market, "make me an offer"
  | { k: "checking" }
  | { k: "blindCold"; a: Approach }                  // the blind conversation went cold
  | { k: "refused"; a: Approach; reopenM: number }
  | { k: "unlisted" };

// Rust dates an offer from the month the price was named, or the
// original call. Bid history and the owner's rent roll don't change the
// window. Request this month's window while the player is reading the file.
function offerWindow(month: number, a?: Approach) {
  const clock = { q: a?.askM ?? a?.q ?? month, refused: false };
  return { live: approachLive(clock, month), last: approachLastM(clock) };
}

function phaseOf(game: GameState, parcels: ParcelTable, bbl: string, listed: boolean): Phase {
  const t = game.talks?.[bbl];
  if (t?.agreed) return { k: "contract", t };
  const appr = game.approaches[bbl];
  if (listed) {
    const cold = coldOnDeed(game, parcels, bbl);
    // (its counter, where another offer took that over what it asks)
    if (cold) return { k: "cold", msg: coldRefuseMsg(cold), px: Math.max(game.listings.find((l) => l.bbl === bbl)!.ask, t?.theirPrice ?? 0) };
    return t ? { k: "talks", t } : { k: "listed" };
  }
  // A LAPSED NUMBER IS NOT A NUMBER. The engine drops the record the month
  // after its window (sim.ts sweep), and until then a named ask past
  // approachLastM is answered "That price has expired" by every button the
  // named card would draw, so it reads as lapsed, with a fresh call on offer.
  const terms = offerWindow(game.month, appr?.refused ? undefined : appr);
  if (appr && !appr.refused) {
    // The native read returns false while waiting. A real window ends
    // after month zero, so wait for its date before calling it expired.
    if (!terms.last) return { k: "checking" };
    if (!terms.live) return { k: "blindCold", a: appr };
    if (appr.ask !== undefined) return { k: "named", a: appr, last: terms.last };
    return { k: "blind", a: appr, last: terms.last };
  }
  if (appr && appr.refused) {
    // the door's own clock when the refusal recorded one (offmarket.rs approach_owner)
    const reopenM = reopensM(appr);
    return { k: "refused", a: appr, reopenM };
  }
  return { k: "unlisted" };
}

/** Whether these talks have only the seller's price left in them: it named its last one, or you have made this last month's offer. */
const talksDone = (t: { final?: boolean; maxRounds: number; round: number }, offeredThisMonth: boolean): boolean => !!t.final || (t.maxRounds - t.round <= 0 && offeredThisMonth);
/** The one price left to take, where you have no offer left to make: the whole page is read at it. */
function onlyPrice(game: GameState, bbl: string, phase: Phase, listing: GameState["listings"][number] | undefined): number | null {
  if (phase.k === "named") return phase.a.countered ? phase.a.ask! : null;
  if (phase.k === "cold") return phase.px;
  if (phase.k === "listed") return listing && finalRefused(game, listing) ? listing.ask : null;
  if (phase.k !== "talks") return null;
  const offered = !!game.negs?.[negId(bbl, { k: "player" })]?.offers.some((o) => o.by === "buyer" && o.m === game.month);
  return talksDone(phase.t, offered) ? phase.t.theirPrice : null;
}

/** The conversation a bid of yours can go to: an owner who asked for one, or who said no and still reads offers. */
const bidOnOf = (phase: Phase): Approach | null =>
  phase.k === "blind" ? phase.a : phase.k === "refused" && !phase.a.left && phase.a.no && phase.a.reserve !== undefined ? phase.a : null;

// ---------------------------------------------------------------- the file

export function BuyFile({ bbl }: { bbl: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const adjacency = useStore((s) => s.adjacency);
  const rec = useMemo(() => resolveRec(parcels, game, bbl), [nativeReadsVersion(), parcels, game, bbl]);
  const siteSel = useSiteSel();
  const [drawer, setDrawer] = useState<"memo" | "history" | null>(null);
  if (!rec) return <div className="hint">Nothing to show for this lot.</div>;
  const built = rec.class !== "land" && rec.bldgArea > 0;
  const listing = game.listings.find((l) => l.bbl === bbl);
  const phase = phaseOf(game, parcels, bbl, !!listing);
  // somebody is building here: there is nothing to buy until it opens (offmarket.rs approach_owner)
  const building = !listing && phase.k !== "contract" && othersAtWork(game, bbl);
  return (
    <SiteCtx.Provider value={siteSel}>
      <div className="pf pf-buy">
        <BuyHeader rec={rec} bbl={bbl} game={game} phase={phase} listed={!!listing} onDrawer={setDrawer} />
        {built && <HistoricBanner bbl={bbl} game={game} parcels={parcels} />}
        {building ? <div className="pf-main"><div className="pf-card pf-buy-col">
          <OthersJob game={game} bbl={bbl} />
        </div></div> : <BuyBody key={bbl} rec={rec} bbl={bbl} game={game} parcels={parcels} built={built} phase={phase}
          adjacency={adjacency} />}
        {drawer && <BuyDrawer bbl={bbl} built={built} game={game} tab={drawer} onTab={setDrawer} onClose={() => setDrawer(null)} />}
      </div>
    </SiteCtx.Provider>
  );
}

function BuyHeader({ rec, bbl, game, phase, listed, onDrawer }: {
  rec: ParcelRecord; bbl: string; game: GameState; phase: Phase; listed: boolean; onDrawer: (t: "memo" | "history") => void;
}) {
  useNativeReads();
  const late = useNewLook();
  // the building's picture stands in the page's head, which is not there yet when this draws first
  const [head, setHead] = useState<HTMLElement | null>(null);
  useEffect(() => setHead(document.getElementById("page-tools")), []);
  const watching = !!game.watch?.includes(bbl);
  const facts: string[] = [];
  const job = (game.cityJobs ?? []).find((j) => j.bbl === bbl);
  if (rec.class !== "land" && rec.bldgArea > 0) {
    facts.push(capFirst(isMixedUse(rec) ? mixName(rec) : useLabel(rec)), `${rec.floors} floor${rec.floors === 1 ? "" : "s"}`, `${Math.round(rec.bldgArea).toLocaleString()} GSF`, `Built ${rec.yearBuilt}`);
  } else facts.push(jobSite(game, bbl) ?? "Land", `${sf(rec.lotArea)} lot`);
  facts.push(districtLabel(rec));
  const listing = game.listings.find((l) => l.bbl === bbl);
  const status = phase.k === "contract" ? "Under contract" : listed ? "For sale" : job && !job.orphaned ? (job.shell !== undefined ? "Under conversion" : "Under construction") : "Off market";
  return (
    <div className="pf-id">
      <div className="pf-id-facts">
        <span className="pf-fact pf-strong">{status}</span>
        {listing?.distress && <span className="pf-fact pf-warn">{listing.reason === "maturity" ? "Seller's loan is due" : "Motivated seller"}</span>}
        {historicWord(game, bbl) && <span className="pf-fact pf-warn pf-strong">{historicWord(game, bbl)}</span>}
        {facts.map((x, i) => <span key={i} className="pf-fact">{x}</span>)}
      </div>
      {(hasBuilding(rec) || listing?.halfBuilt) && head && createPortal(<BuildingPicture bbl={bbl} w={108} h={72} />, head)}
      <div className="pf-id-btns">
        <Beside game={game} bbl={bbl} />
        {late && <button type="button" className="btn btn-sm" onClick={() => useStore.getState().focus(bbl, true)}>Map</button>}
        <button type="button" className={"btn btn-sm" + (watching ? " btn-on" : "")} aria-pressed={watching}
          onClick={() => useStore.getState().toggleWatch(bbl)}>{watching ? "Shortlisted" : "Shortlist"}</button>
        <Menu label="More" items={[
          { label: "Facts", act: () => onDrawer("memo") },
          { label: "History", act: () => onDrawer("history") },
          ...(late ? [] : [{ label: "Show on map", act: () => useStore.getState().focus(bbl, true) }]),
          ...(GODOT ? [{ label: "Street view", act: () => walkTo(bbl) }] : []),
        ]} />
      </div>
    </div>
  );
}

/** The price the page reads at: the number on the table, else the appraisal's centre. */
function anchorOf(phase: Phase, listingAsk: number | undefined, apMidV: number): number {
  if (phase.k === "contract") return phase.t.agreedPrice ?? phase.t.theirPrice;
  if (phase.k === "named") return phase.a.ask!;
  if (listingAsk !== undefined) return listingAsk;
  return apMidV;
}

/** The owner's name opens its page: a firm's own, or its row among the private owners. */
function OwnerName({ seller, game, bbl, privateId }: { seller: Seller; game: GameState; bbl: string; privateId?: boolean }) {
  useNativeReads();
  const firm = ownerOf(game, bbl);
  if (firm && firm.failedM === undefined) return <button type="button" className="pf-owner-link" onClick={() => useStore.getState().openFirm(firm.id)}><Mark kind="firm" name={seller.name} />{seller.name}</button>;
  if (privateId) return <button type="button" className="pf-owner-link" onClick={() => { openViewOn("players", "owners"); useStore.getState().setPage("players"); }}>{capFirst(seller.name)}</button>;
  return <>{capFirst(seller.name)}</>;
}

function BuyBody({ rec, bbl, game, parcels, built, phase, adjacency }: {
  rec: ParcelRecord; bbl: string; game: GameState; parcels: ParcelTable; built: boolean; phase: Phase;
  adjacency: ReturnType<typeof useStore.getState>["adjacency"];
}) {
  useNativeReads();
  const listing = game.listings.find((l) => l.bbl === bbl);
  const memo = useMemo(() => readMemo(game, parcels, rec, bbl), [nativeReadsVersion(), game, parcels, rec, bbl]);
  const value = memo.value;
  // A new disclosure can change the appraisal. Never enable a blind bid
  // using the previous valuation while this one is still in flight.
  const ap = { ...appraise(bbl, value), m: cityAppraisal(game, bbl).m, pending: memo.appraisalPending };
  const anchor = anchorOf(phase, listing?.ask, ap.mid);
  const grade = gradeOf(game, rec);
  const br = useMemo(() => (built ? marketValueBridge(game, rec, bbl, grade, parcels) : null), [nativeReadsVersion(), game, rec, bbl, grade, parcels, built]);
  const seller = sellerOf(game, parcels, bbl);
  // YOUR PRICE. One number for the whole page: the handle, the futures, the
  // scatter and the offer button all read it. It follows the conversation:
  // each time a round lands it starts from what you last said.
  const talks = phase.k === "talks" ? phase.t : null;
  const settle = useMemo(() => (listing && phase.k !== "contract" ? settleRead(game, parcels, bbl) : null), [nativeReadsVersion(), game, parcels, bbl, listing, phase.k]);
  // an owner who is not selling still reads an offer
  const bidOn = bidOnOf(phase);
  const blindMode = !!bidOn;
  // Some buildings are appraised at $0. A blind bid still needs a line to drag
  // on: what the nearest lot sold for a foot, over this lot.
  const { value: today, pending: todayPending } = useMemo(() => withReadStatus(() => (blindMode ? appraise(bbl, worthToday(game, parcels, bbl)).mid : 0)), [nativeReadsVersion(), blindMode, game, parcels, bbl]);
  const blindBasis = useMemo(() => (!blindMode ? 0 : today > 0 ? today
    : Math.max(50_000, (landSaleComps(game, parcels, bbl, 1)[0]?.psf ?? 0) * rec.lotArea)),
  [nativeReadsVersion(), blindMode, today, game, parcels, bbl, rec.lotArea]);
  const namedMode = phase.k === "named";
  const start = talks ? Math.round(talks.yourPrice)
    : blindMode ? Math.round(blindBasis / 1000) * 1000
    // AT THE ASK (playtest 2026-12-07: it opened at the ask less 6%, or 12% for
    // a distressed seller — numbers no model chose — while every seller in town
    // countered at full ask). Where the seller is read to settle is the tick on
    // the line (acquire.ts settleRead); the price is yours to move.
    : namedMode ? Math.round(anchor)
    : listing ? Math.round(listing.ask)
    : Math.round(anchor);
  // Kept if you look elsewhere, until the talks move on. A price typed over an ask that has come down since is not kept: it would overpay.
  const draft = useStore((s) => s.buyDraft[bbl]), at = `${phase.k}:${listing?.listedM ?? ""}:${talks ? `${talks.round}:${talks.yourPrice}` : ""}`;
  const mine = draft?.at === at ? draft : undefined;
  const bid = mine?.bid === undefined || (listing && mine.ask !== listing.ask && mine.bid > listing.ask) ? null : mine.bid;
  const setBid = (v: number) => useStore.getState().setBuyDraft(bbl, { at, bid: v, ask: listing?.ask, isFinal: mine?.isFinal });
  const setIsFinal = (v: boolean) => useStore.getState().setBuyDraft(bbl, { at, bid: mine?.bid, ask: mine?.ask, isFinal: v });
  // the conversation so far, as the engine records it (negotiation.ts)
  const neg = game.negs?.[negId(bbl, { k: "player" })];
  const trail = talks && neg ? neg.offers.map((o) => ({ by: o.by, price: o.price })) : [];
  // THE HANDLE'S REACH, by the conversation it is in:
  //  - a listing: around the ask (priceBounds' rule: an offer lives around the ask);
  //  - a named ask: the one counter, 70-98% of it (counterOffMarket's range);
  //  - blind: 0.5x to 4x what it is worth today, the same for every parcel, so where it
  //    stops says nothing about where this owner is.
  //    and on a lot up to what a builder can pay for it;
  const builder = useMemo(() => (built || blindMode || listing?.halfBuilt ? 0 : Math.max(0, payNow(landRead(rec, game.econ)) * rec.lotArea)), [nativeReadsVersion(), built, blindMode, listing, rec, game.econ]);
  const only = onlyPrice(game, bbl, phase, listing);
  const range = only !== null ? { lo: only, hi: only } : blindMode ? { lo: blindBidPrice(blindBasis * 0.5), hi: blindBidPrice(blindBasis * 4) }
    : namedMode ? { lo: anchor * 0.7, hi: anchor * 0.98 }
    : phase.k === "contract" ? { lo: anchor, hi: anchor }
    : { lo: ap.lo > 0 ? Math.min(anchor * 0.6, ap.lo * 0.9) : anchor * 0.6, hi: Math.max(anchor * 1.12, ap.hi * 1.05, builder) };
  const step = blindMode ? 1000 : nicePriceStep(anchor);
  const priceReady = phase.k === "contract" || only !== null || (range.hi > range.lo && !(blindMode && todayPending) && !(ap.pending && (blindMode || !(ap.mid > 0))));
  // an owner who is not selling: no price is named for you (the usual one is refused, and what it would take is its to say)
  const blank = phase.k === "refused" && blindMode && bid === null;
  const px = phase.k === "contract" ? anchor : Math.max(range.lo, Math.min(range.hi, bid ?? start));

  const ip = useMemo(() => inPlace(rec, game, bbl, px), [nativeReadsVersion(), rec, game, bbl, px]);
  // a building begun and not finished: the residual is the bare lot's. The appraisal counts what stands (orphans.rs with_frame)
  const half = !built && !!listing?.halfBuilt;
  const mktCap = built ? capRateFor(rec, game.econ, ip.h?.condition ?? grade, ip.h?.condIdx) : 0;

  // a listed seller's books are every buyer's to read: the whole building is under the offer, at the price the hand let go of
  const open = built && !!listing && ip.disclosed, settled = useSettled(px);
  const shown = useMemo(() => (open ? inPlace(rec, game, bbl, settled).h : null), [nativeReadsVersion(), open, rec, game, bbl, settled]);
  const score = built && <BuyScore rec={rec} game={game} condIdx={memo.condIdx} h={memo.disclosed ? ip.h : null} />;
  // beside the offer; under the figures where the closing, with its lenders, already fills that side
  const closing = phase.k === "contract" || phase.k === "named";
  const risks = built && <BuiltTable memo={memo} ip={ip} rec={rec} px={px} resaleAt={ap.mid} contract={phase.k === "contract"} blank={blank} />;
  // YOUR PRICE BESIDE THE BUTTON THAT SENDS IT, set the way the map card sets it (owner: "the same options to easily counter/select your
  // offer price on the property open page as we do on the side tab"). The ruler moves with it, and leaves its own box out.
  const dial = only === null && priceReady && (phase.k === "listed" || phase.k === "talks" || phase.k === "blind" || (phase.k === "named" && !phase.a.countered))
    ? <Slider gap={7} label={phase.k === "talks" || phase.k === "named" ? "Your counter" : phase.k === "blind" ? "Your bid" : "Your offer"} editable="price" value={px} onChange={setBid} format={usd}
        min={Math.ceil(range.lo / step) * step} max={Math.floor(Math.max(px, builder > 0 ? Math.min(range.hi, anchor * 1.12) : range.hi) / step) * step} step={step} typedMin={range.lo} typedMax={range.hi}
        marks={blindMode ? [{ at: Math.round(ap.mid), label: "appraisal" }] : offerMarks(listing?.ask ?? anchor, talks)}
        hint={blindMode ? undefined : listing ? capFirst(vsAsk(px, listing.ask)) : `${capFirst(overUnder(px, anchor))} the owner's price`} />
    : null;
  const line = <PriceLine boxed={!dial}
            lo={range.lo} hi={range.hi} step={step} value={px} onChange={setBid} locked={phase.k === "contract" || only !== null || phase.k === "checking" || phase.k === "cold" || (phase.k === "refused" && !bidOn) || phase.k === "blindCold"}
            ap={ap} apLabel={`Appraisal, ${monthLabel(ap.m)}`}
            ask={phase.k === "contract" ? null : listing ? listing.ask : namedMode ? anchor : null}
            askLabel={namedMode ? "Owner" : "Asking"}
            their={talks ? talks.theirPrice : null} trail={trail} loanBasis={listing?.loanBasis} settle={settle}
            blind={blindMode} blank={blank} lastBid={bidOn?.lastBid} builder={builder}
          />;
  return (
    <>
    <div className="pf-main">
      <div className="pf-card pf-buy-col">
        {priceReady && <Money game={game} parcels={parcels} bbl={bbl} px={px} noi={built ? ip.noi : null} ap={ap} mktCap={mktCap} blank={blank}
          contract={phase.k === "contract"} rec={rec} half={half}
          note={phase.k === "listed" || phase.k === "talks" || !!bidOn ? LOAN_MOVES : undefined}>
          {phase.k !== "contract" && line}
        </Money>}
        {!priceReady && <div className="pf-dim" role="status">{ap.pending ? "Loading appraisal" : "Appraised at $0. No asking price."}</div>}
        {closing && risks}
        <div className="folds">
          {(priceReady || (built && br)) && <Fold line id="buy:appraisal" title="Price and appraisal" summary={ap.mid > 0 ? `${usd(ap.mid)}, ${monthLabel(ap.m)}` : "None"}>
            {/* the price is agreed: the line has nothing left to move */}
            {phase.k === "contract" && line}
            {priceReady && <PriceTable rec={rec} game={game} built={built} px={px} ap={ap} mktCap={mktCap} noi={ip.noi}
              label={phase.k === "contract" ? "Contract" : only !== null ? (talks ? "Seller" : namedMode ? "Owner" : "Asking") : blindMode ? "Your bid" : "Your price"} ask={phase.k === "contract" || only !== null ? null : talks ? talks.theirPrice : listing ? listing.ask : namedMode ? anchor : null} askLabel={talks ? "Seller" : namedMode ? "Owner" : "Asking"} />}
            {built && <Estimated rec={rec} game={game} bbl={bbl} known={memo.disclosed} />}
            {built && br && <AppraisalTable br={br} mixed={isMixedUse(rec)} rentVs={memo.roll ? leaseRentVsMarket(game.econ, rec, memo.roll) : null} />}
          </Fold>}
          {!built && <Fold line id="buy:land-sales" title="Land sales nearby"><LandComps game={game} parcels={parcels} bbl={bbl} /></Fold>}
          {built && <OwnedTable game={game} parcels={parcels} rec={rec} px={px} noi={ip.noi} />}
          {!built && <Fold line id="buy:block" title="Block">
            <div className="pf-stage-bar"><span className="tb-h">Block</span><SiteLensCtl /></div>
            <SiteStage bbl={bbl} game={game} parcels={parcels} mine={false} />
          </Fold>}
        </div>
      </div>
      <div className="pf-side-col">
        <div className="pf-card pf-buy-col">
          <Notices bbl={bbl} game={game} parcels={parcels} listing={listing} phase={phase} />
          <div className="pf-buy-act">
            <Act bbl={bbl} game={game} parcels={parcels} phase={phase} px={px} listing={listing} adjacency={adjacency} ap={ap} blank={blank} isFinal={!!mine?.isFinal} setIsFinal={setIsFinal} dial={dial} />
          </div>
          {!closing && risks}
          <div className="folds">
            {!built && !half && <LandTable rec={rec} game={game} parcels={parcels} px={px} />}
            <SellerTable bbl={bbl} game={game} parcels={parcels} rec={rec} seller={seller} listing={listing} />
            {built && ip.disclosed && !open && <RollBlock bbl={bbl} rec={rec} ip={ip} px={px} />}
          </div>
        </div>
        {!shown && score}
      </div>
    </div>
    {shown && <ListedBuilding rec={rec} h={shown} game={game} parcels={parcels}>{score}</ListedBuilding>}
    </>
  );
}

// ---------------------------------------------------------------- the tables

type Ap = { lo: number; mid: number; hi: number; /** the month it was struck */ m: number; pending: boolean };
type Seller = ReturnType<typeof sellerOf>;

/** Your price against the seller's and the appraisal. */
function PriceTable({ rec, game, built, px, ap, mktCap, noi, label, ask, askLabel }: {
  rec: ParcelRecord; game: GameState; built: boolean; px: number; ap: Ap; mktCap: number; noi: number; label: string; ask: number | null; askLabel: string;
}) {
  useNativeReads();
  const area = Math.max(1, built ? rec.bldgArea : rec.lotArea);
  // the income at each price: a sale resets the property tax to what was paid
  const noiAt = (p: number) => (p === px ? noi : inPlace(rec, game, rec.bbl, p).noi);
  const cap = (p: number) => { const n = noiAt(p); return p > 0 && n > 0 ? pc(n / p) : "None"; };
  const apprK = `Appraisal, ${monthLabel(ap.m)}`, since = ap.mid > 0 ? sinceAppraised(game, rec, rec.bbl) : null;
  const cols: { k: string; p: number }[] = [{ k: label, p: px }, ...(ask !== null ? [{ k: askLabel, p: ask }] : []), ...(ap.mid > 0 ? [{ k: apprK, p: ap.mid }] : [])];
  return (<>
    <table className="tb">
      <thead><tr><th />{cols.map((c) => <th key={c.k} className="n">{c.k}</th>)}{built && <th className="n">Market</th>}</tr></thead>
      <tbody>
        <tr><td>Price</td>{cols.map((c) => <td key={c.k} className="n"><b>{usd(c.p)}</b></td>)}{built && <td />}</tr>
        <tr><td>{built ? "Price/GSF" : "Price/sf land"}</td>{cols.map((c) => <td key={c.k} className="n">${c.p / area < 100 ? (c.p / area).toFixed(2) : Math.round(c.p / area).toLocaleString("en-US")}</td>)}{built && <td />}</tr>
        {built && <tr><td><Gloss term="going-in cap">Going-in cap</Gloss></td>{cols.map((c) => <td key={c.k} className="n">{cap(c.p)}</td>)}<td className="n">{mktCap.toFixed(2)}%</td></tr>}
        {ap.mid > 0 && <tr><td>vs appraisal</td>{cols.map((c) => <td key={c.k} className="n">{c.k === apprK ? "" : vs(c.p, ap.mid)}</td>)}{built && <td />}</tr>}
        {ap.mid > 0 && <tr><td>Appraisal range</td><td className="n" colSpan={cols.length}>{usd(ap.lo)} to {usd(ap.hi)}</td>{built && <td />}</tr>}
      </tbody>
    </table>
    {since && <div className="pf-buy-small">{since}</div>}
  </>);
}

/** Until the owner opens the books a lender's appraisal is a guess; once they are open, what the income was taken to be. */
function Estimated({ rec, game, bbl, known }: { rec: ParcelRecord; game: GameState; bbl: string; known: boolean }) {
  useNativeReads();
  if (!known) return <div className="pf-buy-small">Appraised on market rents and occupancy. A lender appraises it again on the rent roll.</div>;
  const est = game.approaches[bbl]?.est;
  if (!est) return null;
  // (both at the same price: a sale resets the property tax)
  const noi = inPlace(rec, game, bbl, est.v).noi;
  return Math.abs(noi - est.noi) >= 1000 ? <div className="pf-buy-small">NOI was estimated at {usd(est.noi)}, {usd(noi)} on the roll.</div> : null;
}

/** WHAT COULD GO WRONG AND WHAT THE INCOME LEAVES OUT, always in sight; the rest of the building against its market is one line
 *  until opened. Occupancy, then a row for each thing that costs the buyer money; no row is in both. */
function BuiltTable({ memo, ip, rec, px, resaleAt, contract, blank }: { contract: boolean; blank: boolean; memo: ReturnType<typeof readMemo>; ip: ReturnType<typeof inPlace>; rec: ParcelRecord; px: number; /** the appraisal a resale is asked at */ resaleAt: number }) {
  useNativeReads();
  const game = useHeldGame(memo.bbl);
  const known = memo.disclosed;
  const parcels = useStore((s) => s.parcels);
  // THE COMMERCIAL ROLL AND THE FLATS, APART (playtest M6). One blended
  // "+3% vs market" hid a grocer 26% over market inside a block of flats
  // at market. Each against its own market, effective (marketRentFor).
  const roll = memo.roll;
  const split = useMemo(() => {
    if (!roll || !parcels) return null;
    const resLet = useRentableSf(rec, "multifamily") * (roll.occ ?? 0);
    const paid = resLet > 0 ? flatsRollPsf(rec, game.econ, roll) : 0, mark = resLet > 0 ? flatsMarkPsf(rec, game.econ, roll) : 0;
    const comm = leaseRentVsMarket(game.econ, rec, roll);
    const cSf = (roll.tenants ?? []).reduce((a, t) => a + t.sf, 0);
    const cPaid = cSf > 0 ? (roll.tenants ?? []).reduce((a, t) => a + t.sf * t.rentPsf, 0) / cSf : 0;
    return { flats: mark > 0 ? { paid, mark } : null, comm: comm !== null && cPaid > 0 ? { paid: cPaid, mark: cPaid / (1 + comm) } : null };
  }, [nativeReadsVersion(), roll, parcels, game.econ, rec]);
  // A LEASE WORTH MORE THAN A TENTH OF THE RENT THAT ENDS WITHIN THREE
  // MONTHS (playtest M6): the buyer is buying that renewal. Its odds are the
  // owned file's own (renewalIntent), read on the seller's disclosed roll.
  const total = roll ? rollRentYr(rec, game.econ, roll) : 0;
  const ending = useMemo(() => {
    if (!roll || !parcels || !known || !(total > 0)) return [];
    return (roll.tenants ?? [])
      .filter((t) => t.sf * t.rentPsf > 0.1 * total && t.endM - game.month <= 3 && t.endM >= game.month)
      .map((t) => ({ t, share: t.sf * t.rentPsf / total, p: renewalIntent(game, rec, roll, t, parcels).p }));
  }, [nativeReadsVersion(), roll, parcels, known, game, rec, total]);
  const yearShare = known && total > 0 ? (roll?.tenants ?? []).filter((t) => t.endM - game.month <= 12).reduce((a, t) => a + t.sf * t.rentPsf, 0) / total : 0;
  // EMPTY SPACE, BY LEG. Shops and offices are empty where no lease covers
  // them (useVacantSf); flats are let by occupancy, not by lease, so their
  // empty share is the roll's own `occ`. Space under the smallest suite or
  // unit a use lets (minLettableSf) is a remnant, not space to let.
  let vac = 0, remnant = 0, remnantTo = Infinity, comm: BuiltClass | null = null;
  if (ip.h) for (const u of usesOf(rec)) {
    const v = u === "multifamily" ? useRentableSf(rec, u) * Math.max(0, 1 - (ip.h.occ ?? 0)) : useVacantSf(rec, ip.h, u, game.month);
    if (v < minLettableSf(rec, u)) {
      remnant += v;
      // let with the space beside it, once that lease ends: the wait the appraisal counts too (value.rs strand_wait_months)
      if (v >= 1 && u !== "multifamily") for (const t of ip.h.tenants) if ((t.use ?? rec.class) === u) remnantTo = Math.min(remnantTo, t.endM);
      continue;
    }
    vac += v;
    if (u !== "multifamily" && !comm) comm = u;
  }
  const look = comm ? lookingFor(game, comm) : null;
  // who could take it and who would, by the engine's own read of the space as it would convey (streetRolls.ts leaseOutlook)
  const at = useSettled(px), outlook = useMemo(() => (comm && parcels ? leaseOutlook(game, parcels, memo.bbl, comm, at) : null), [nativeReadsVersion(), game, parcels, memo.bbl, comm, at]);
  const emptyFrom = comm ? game.econ.streetRolls?.[memo.bbl]?.vac?.[comm] : undefined;
  const saved = useMemo(() => (parcels ? gaSavedYr(game, parcels, memo.bbl) : 0), [nativeReadsVersion(), game, parcels, memo.bbl]);
  // (the saving goes by floor area in the district, so one big building earns some of it alone: manage.rs)
  const othersHere = useMemo(() => !!parcels && Object.keys(game.holdings).some((b) => { const r = resolveRec(parcels, game, b); return b !== memo.bbl && !!r && r.class !== "land" && r.bldgArea > 0 && r.district === rec.district; }),
    [nativeReadsVersion(), game, parcels, memo.bbl, rec.district]);
  const emptyM = emptyFrom !== undefined ? Math.round(game.month - emptyFrom) : 0;
  // PARTS PAST THEIR LIFE, at what the building's own page will ask to replace them (capplan.ts partSchedule, this month)
  const parts = ip.h ? partSchedule(game, rec, ip.h, 0, 2) : [], due = parts.filter((r) => r.m <= game.month);
  // and those that wear out in the two years after: a lobby due now was $61K, and its roof and systems $129K more five months on
  const soon = parts.filter((r) => r.m > game.month), partWords = (x: typeof parts) => capFirst(x.map((r) => (PART_LABEL[r.part] ?? r.label).toLowerCase()).join(", "));
  // the upkeep your firm pays from the month after closing, as the building's own page has it (Bench.tsx planYr)
  const upkeep = ip.h ? capPlanBillMo(replacementCost(rec, game.econ), condWear(rec, game.month), planSpec(ip.h.plan).mult) * 12 : 0;
  // months a lease already gave away: the NOI above counts them as paid
  const free = ip.h ? remainingAbatement(ip.h, game.month) : 0, freeTo = Math.max(0, ...(ip.h?.tenants ?? []).map((t) => t.freeUntilM ?? 0));
  // what it could be sold on for, asked at the appraisal, as the Sell page reads it once it is yours (sales.rs resale_bid_today)
  const resale = useMemo(() => (parcels && resaleAt > 0 ? streetBestBid(game, parcels, rec, { bbl: rec.bbl, ask: resaleAt }) : null), [nativeReadsVersion(), game, parcels, rec, resaleAt]);
  // (with no bid to expect, the most any firm would offer)
  const near = useMemo(() => (parcels && resale === 0 ? streetBestBid(game, parcels, rec, { bbl: rec.bbl, ask: resaleAt, near: true }) : 0), [nativeReadsVersion(), game, parcels, rec, resaleAt, resale]);
  // the asset manager's part is the same for a building of any size, and none for your first few (staff.rs)
  const people = useMemo(() => (parcels && ip.h ? { yr: nextBuildingStaffYr(game, parcels), closing: nextClosingStaff(game, parcels) } : { yr: 0, closing: 0 }), [nativeReadsVersion(), game, parcels, !!ip.h]);
  const ga = ip.h && px > 0 ? gaAddedYr(px) + people.yr : 0;
  const risks: ReactNode[] = [], rest: ReactNode[] = [];
  const risk = (k: string, v: ReactNode, note: ReactNode, tone = "pf-bad", indent = false) =>
    risks.push(<tr key={k}><td className={indent ? "i" : undefined}>{k}</td><td className={"n " + tone}>{v}</td><td className="n">{note}</td></tr>);
  const rent = (k: string, paid: number, mark: number) => {
    if (paid / mark > 1.1) risk(`${k} over market`, signedPc(paid / mark - 1, 0), `$${paid.toFixed(2)}/sf, market $${mark.toFixed(2)}`);
    else rest.push(<tr key={k}><td>{k}</td><td className="n">${paid.toFixed(2)}/sf</td><td className="n">${mark.toFixed(2)}/sf</td><td className="n">{signedPc(paid / mark - 1, 0)}</td></tr>);
  };
  const occK = roll && occRead(rec, roll).remainderSf >= 0.005 * rentableSf(rec) ? "Occupancy, leasable space" : "Occupancy";
  if (!known) risk("Rent roll", "Not disclosed", "Income and occupancy are estimates", "pf-warn");
  risk(occK, pc(memo.occ, 0), memo.waltYrs !== null && yearShare < 0.01 ? <><Gloss term="WALT" /> {memo.waltYrs.toFixed(1)} yr</> : "", memo.occ < 0.75 ? "pf-bad" : "");
  if (split?.comm) rent(split.flats ? "Commercial rent" : "Rent", split.comm.paid, split.comm.mark);
  if (split?.flats) rent(split.comm ? "Apartment rent" : "Rent", split.flats.paid, split.flats.mark);
  if (!split?.comm && !split?.flats) {
    if (memo.inPlaceRent !== null && memo.marketOnLet) rent("Rent", memo.inPlaceRent, memo.marketOnLet);
    else rest.push(<tr key="rent"><td>Rent</td><td className="n">{known ? "None" : "Not disclosed"}</td><td className="n">{psf(memo.marketRent)}</td><td /></tr>);
  }
  if (yearShare >= 0.01) risk("Expiring in 12 mo", `${Math.round(yearShare * 100)}% of rent`, memo.waltYrs !== null ? <><Gloss term="WALT" /> {memo.waltYrs.toFixed(1)} yr</> : "");
  for (const e of ending) risk(e.t.name, `${Math.round(e.share * 100)}%, ${monthLabel(e.t.endM)}`, `${Math.round(e.p * 100)}% renewal odds`, "pf-bad", true);
  if (ip.h && vac > 0.5) risk("Vacant", `${sf(Math.round(vac))}${emptyM > 0 ? `, ${emptyM} mo` : ""}`, look && look.firms > 0 ? (outlook ? outlookLine(outlook, comm!) : `${look.firms} tenant${look.firms === 1 ? "" : "s"} seeking ${comm}`) : look ? `No ${comm} tenants looking` : "", "pf-warn");
  if (remnant >= 1 && vac <= 0.5) rest.push(<tr key="remnant"><td>Unleasable remnant</td><td className="n">{sf(Math.round(remnant))}</td><td className="n" colSpan={2}>{Number.isFinite(remnantTo) ? `Leases with the space beside it, likely by ${monthLabel(Math.max(game.month, remnantTo))}` : ""}</td></tr>);
  if (free > 0) risk("Free rent left", usd(free), `To ${monthLabel(freeTo)}, not yet taken off NOI`);
  if (due.length > 0) risk("Parts due", usd(due.reduce((a, r) => a + r.cost, 0)), partWords(due));
  if (soon.length > 0) risk(due.length ? "More due within 2 yr" : "Due within 2 yr", usd(soon.reduce((a, r) => a + r.cost, 0)), `${partWords(soon)}, from ${monthLabel(soon[0].m)}`, "pf-warn");
  if (resale !== null) risk("If you sold it now", resale > 0 ? usd(resale) : "No bid today", resale > 0 && !blank ? `Broker's estimate, ${vs(resale, px)} vs your price` : near > 0 ? `Most any firm would offer: ${usd(near)}` : "Broker's estimate", resale < px * 0.95 ? "pf-warn" : "");
  if (upkeep + ga > 0) risk("Not in NOI", `${usd(upkeep + ga)}/yr`, [upkeep > 0 && `Upkeep ${usd(upkeep)}`, ga > 0 && `your staff ${usd(ga)}`].filter(Boolean).join(", "), "");
  if (people.closing > 0) risk("Buying staff", usd(people.closing), "This purchase, past the first 6 in 12 mo", "");
  if (saved > 0) rest.push(<tr key="saved"><td>Management saved</td><td className="n">{usd(saved)}/yr</td><td className="n" colSpan={2}>{othersHere ? "Off G&A, with your others in" : "Off G&A, for its size in"} {rec.districtName ?? "the district"}</td></tr>);
  return (<>
    {risks.length > 0 && <table className="tb buy-risks"><thead><tr><th>{contract ? "Before you close" : "Before you bid"}</th><th /><th /></tr></thead><tbody>{risks}</tbody></table>}
    {rest.length > 0 && <Fold line id="buy:rents" title={known ? "Rents" : "Rents, estimated"} summary="In place against market">
      <table className="tb"><thead><tr><th /><th className="n">In place</th><th className="n">Market</th><th className="n">Spread</th></tr></thead><tbody>{rest}</tbody></table>
    </Fold>}
  </>);
}

function LandTable({ rec, game, parcels, px }: { rec: ParcelRecord; game: GameState; parcels: ParcelTable; px: number }) {
  useNativeReads();
  const most = maxBuildable(rec);
  // the same land residual the Market's Land table reads (landRead)
  const read = landRead(rec, game.econ);
  const pay = payNow(read) * rec.lotArea, best = buildNow(read);
  // what the lot earns while it is only a lot, as the Income page of your own lots says it
  const lot = lotStatementYr(rec, game.econ, siteAtWork(game, rec.bbl));
  // YOUR OWN SCHEME, BEFORE YOU PAY FOR THE LOT: the same plan the Build desk prices once you own it, with the land at the price typed.
  // It opens on the building that pays now, or on the best size where none pays.
  const legal = legalUses(rec, game.econ);
  // Kept if you look elsewhere, and the Build desk opens on it once the lot is yours (store.ts deedIsYours).
  const mine = useStore((s) => s.buyDraft[rec.bbl]?.design);
  const setMine = (design: { use: DevUse; floors?: number; cov?: number } | undefined) => useStore.getState().setBuyDraft(rec.bbl, { design });
  const use = mine?.use ?? (best?.use as DevUse | undefined) ?? legal[0] ?? "office", top = topFloors(rec, use);
  const floors = Math.max(1, Math.min(top, (mine ? mine.floors : best?.floors) ?? bestFloors(rec, use) ?? 1));
  const own = !best || use !== best.use || floors !== best.floors;
  // the use and the height settle as one scheme, and the figures name the scheme they were priced on
  const at = useSettled(px), scheme = useSettled(DESK_USES.indexOf(use) * 1000 + floors);
  const drawnUse = DESK_USES[Math.floor(scheme / 1000)] ?? use, drawn = scheme % 1000;
  const { value: plan, placeholder: pricing } = useMemo(() => withReadStatus(() => (!best || drawnUse !== best.use || drawn !== best.floors
    ? planDevelopment(game, parcels, rec.bbl, drawnUse, drawn, coverFor(rec, drawnUse, drawn), "gmp", undefined, { groundRetail: "auto", mix: mixFor(drawnUse, drawn) }, CONSTRUCTION_LENDER, 0.5, at)
    : lotPlan(game, parcels, rec, at))), [nativeReadsVersion(), game, parcels, rec, at, best?.use, best?.floors, drawnUse, drawn]);
  // (its size, once the engine has answered with one)
  useEffect(() => {
    if (mine && plan && !pricing && drawnUse === use && drawn === floors && (mine.floors !== floors || mine.cov === undefined)) setMine({ use, floors, cov: coverFor(rec, use, floors) });
  });
  const worth = plan && plan.exitYield > 0 ? plan.stabNoi / (plan.exitYield / 100) : 0, profit = plan && plan.exitYield > 0 ? tierProfit(plan) : null;
  return (<>
    <table className="tb"><thead><tr><th>Before you bid</th><th /></tr></thead><tbody>
      {lot.park > 0 && <tr><td>Parking income</td><td className="n">{usd(lot.park)}/yr</td></tr>}
      <tr><td>Tax and insurance</td><td className="n">−{usd(lot.carry)}/yr</td></tr>
      <tr><td>Best size</td><td className="n">{most.gsf > 0 ? `${Math.round(most.gsf).toLocaleString()} GSF, ${most.floors} floor${most.floors === 1 ? "" : "s"}` : "None"}</td></tr>
      {pay > 0 && best && read.scheme && read.scheme.use !== best.use && <tr><td title="Other lots like this one would be built first, so land sells for less than the best building could pay">Land priced as</td><td className="n">{capFirst(schemeLabel(read.scheme.use, read.scheme.floors))}</td></tr>}
    </tbody></table>
    {legal.length > 0 && most.gsf > 0 && <Fold line id="buy:design" title="Try a design"
      summary={!plan || profit === null ? (pricing ? "Pricing" : "") : <>{capFirst(schemeLabel(drawnUse, drawn))}, {profit < 0 ? <span className="pf-bad">loses {usd(-profit)}</span> : `profit ${usd(profit)} after every cost`}</>}><div className="pf-try">
      <div className="tb-h">Use and floors{own && best && <button type="button" className="tb-link" onClick={() => setMine(undefined)}>Reset</button>}</div>
      <div className="seg" role="group" aria-label="Use">{legal.map((u) => (
        <button key={u} type="button" className={"seg-btn" + (u === use ? " on" : "")} aria-pressed={u === use} onClick={() => setMine({ use: u })}>{capFirst(u === "multifamily" ? "apartments" : u === "mixed" ? "mixed use" : u)}</button>
      ))}</div>
      {top > 1 && <div className="pf-fin-lev"><span>Floors</span>
        <input className="pf-range" type="range" min={1} max={top} step={1} value={floors} aria-label="Floors" onChange={(e) => setMine({ use, floors: Number(e.target.value) })} /><b>{floors}</b></div>}
      {plan ? <>
        <table className="tb"><tbody>
          <tr><td>Building</td><td className="n">{Math.round(plan.sf).toLocaleString()} GSF, {drawn} floor{drawn === 1 ? "" : "s"}, standard quality</td></tr>
          <tr><td>Value when leased</td><td className="n">{usd(worth)}</td></tr>
          <tr><td>Profit after every cost</td><td className={"n" + ((profit ?? 0) < 0 ? " pf-bad" : "")}><b>{profit !== null ? usd(profit) : "None"}</b></td></tr>
          <tr><td><Gloss term="yield on cost">Yield on cost</Gloss></td><td className="n">{plan.yieldOnCost.toFixed(2)}%</td></tr>
        </tbody></table>
        <StageTable p={plan} />
      </> : <div className="pf-dim">{pricing ? "Pricing" : "Nothing can be built here as drawn."}</div>}
    </div></Fold>}
  </>);
}

/** What the loan table can show besides the lender and the cash to close. */
const LOAN_COLS: readonly Choice[] = [{ id: "rate", label: "Rate" }, { id: "ds", label: "Debt service", off: true }, { id: "cf", label: "Cash flow/yr" }];

/** THE FOUR FIGURES OF THE DECISION, the price line under them (`children`), then the ways to pay. Under contract the closing
 *  beside it says what is due, by the loan picked there. */
function Money(p: {
  game: GameState; parcels: ParcelTable; bbl: string; px: number; noi: number | null; ap: Ap; mktCap: number; contract: boolean; /** no price named yet: worked at what it is worth */ blank: boolean;
  rec: ParcelRecord; half: boolean; note?: string; children: ReactNode;
}) {
  useNativeReads();
  const { px, noi, ap, rec } = p;
  const land = noi === null && !p.half ? landRead(rec, p.game.econ) : null;
  const pay = land ? payNow(land) * rec.lotArea : 0, best = land && buildNow(land);
  const price = { label: p.blank ? "Market value" : "Price", value: usd(px), exact: usdExact(px), note: ap.mid > 0 && !p.blank ? `${vs(px, ap.mid)} vs appraisal` : undefined };
  const earns = noi !== null
    ? { label: "NOI", value: usd(noi), exact: usdExact(noi), tone: noi < 0 && "bad" as const, note: noi > 0 && px > 0 ? `${pc(noi / px)} cap, market ${p.mktCap.toFixed(2)}%` : `Market cap ${p.mktCap.toFixed(2)}%` }
    : land && { label: "Residual land value", value: usd(Math.max(0, pay)), tone: pay <= 0 && "bad" as const, note: pay > 0 && best ? capFirst(schemeLabel(best.use, best.floors)) : "Not worth building" };
  if (p.contract) return <><KeyFigures items={[price, earns]} />{p.children}</>;
  return <Ways {...p} price={price} earns={earns} />;
}

/** What each way of paying takes from cash and the line, and what is left (afford.ts cashToClose, locDrawFor: cash first, then the line). */
function Ways({ game: shown, parcels, bbl, px, noi, note, children, price, earns }: {
  game: GameState; parcels: ParcelTable; bbl: string; px: number; noi: number | null; note?: string; children: ReactNode; price: KeyFigure; earns: KeyFigure | false | null;
}) {
  useNativeReads();
  // who pays is picked on the store's game, and this page redraws only when its building changes
  const game = useStore((s) => s.game) ?? shown;
  const ctc = useMemo(() => cashToClose(game, parcels, bbl, px), [nativeReadsVersion(), game, parcels, bbl, px]);
  const sp = spendable(game, parcels);
  // cash under zero has to be raised first, before a dollar of it can close anything
  const below = Math.max(0, -game.cash);
  const levered = ctc.usual ?? ctc.loan;
  const cheapId = ctc.cheapId !== (ctc.usualId ?? ctc.loanId) ? ctc.cheapId : null;
  const least = ctc.loan !== null && levered !== null && ctc.loan < levered - 1000 ? ctc.loan : null;
  // THE LOAN'S COST BEFORE THE DEPOSIT: the payment and the first year, by the closing's own sum (purchaseOffers)
  const { quoteOf, select } = purchaseOffers((id, leverage) => buyQuote(game, parcels, bbl, px, id, leverage));
  // (the loan the contract page will open on: no larger than the fund's limit leaves)
  const room = fundLoanRoom(game, parcels, bbl, px);
  const way = (k: string | null, all: number, id: string | null): Way => {
    const x = id ? select(id, loanWithin(quoteOf(id).principal, room)) : null, ds = x?.annualDs ?? 0, need = x ? x.selected.equity : all;
    return { id, k, need, terms: x?.prodDef ? loanTerm(x.prodDef) : null, rate: x ? x.selected.ratePct : null, ds, cf: noi === null ? null : noi - ds };
  };
  const ways = [
    ...(levered !== null ? [ctc.usual !== null ? way(ctc.usualLender, levered, ctc.usualId) : way(ctc.lender, levered, ctc.loanId)] : []),
    ...(cheapId ? [way(PRODUCTS.find((p) => p.id === cheapId)!.lender, 0, cheapId)] : []),
    ...(least !== null && ctc.loanId !== cheapId ? [way(ctc.lender, least, ctc.loanId)] : []),
    way("All cash", ctc.cash, null),
  ];
  // two loans of one length from one lender: what tells them apart is how fast they are paid down
  for (const w of ways) if (w.id && ways.some((o) => o !== w && o.k === w.k && o.terms === w.terms)) w.amort = `${PRODUCTS.find((p) => p.id === w.id)!.amortYears} yr amort`;
  // the listing used to show the one loan with the least cash, often the dearest, as if no other lender had quoted
  const others = ctc.offers - new Set([ctc.usualId ?? ctc.loanId, cheapId, least !== null ? ctc.loanId : null].filter(Boolean)).size;
  const split = fundSplitOf(game, parcels, bbl, px);
  const picked = useColumns("buy-loans", noi === null ? LOAN_COLS.filter((c) => c.id !== "cf") : LOAN_COLS);
  // with no lender to compare there is nothing to put in the loans' own columns
  const cols = { ...picked, has: (id: string) => picked.has(id) && (id === "cf" || ways.some((w) => w.id)) };
  const rows = ways.map((w) => {
    const d = locDrawFor(game, parcels, w.need);
    return { w: split > 0 || w.cf === null ? w : { ...w, cf: w.cf - lineInterestYr(game, parcels, w.need) }, d, short: d.short > 0 ? d.short + below : 0 };
  });
  // (drawn only when a way to pay takes from it: the line itself is in the foot)
  const loans = ways.some((w) => w.id);
  const line = rows.some((r) => r.d.draw > 0), first = rows[0], n = (cols.has("rate") ? 1 : 0) + (cols.has("ds") ? 1 : 0) + (cols.has("cf") && noi !== null ? 1 : 0);
  // what the first way is short of: yours, or the fund's part of it and yours (as each table under it says)
  const part = Math.round(first.w.need * Math.min(1, split));
  const lacks = split <= 0 ? first.short : Math.max(0, part - Math.max(0, game.fund?.cash ?? 0) - Math.max(0, game.fund?.uncalled ?? 0)) + (split < 1 ? Math.max(0, first.w.need - part - sp.total) : 0);
  return (<>
    <KeyFigures items={[price,
      { label: "Cash to close", value: usd(first.w.need), exact: usdExact(first.w.need), tone: lacks > 0 && "bad", note: lacks > 0 ? `${usd(lacks)} short` : split >= 1 ? `${fundName(game)} pays` : split > 0 ? `Shared with ${fundName(game)}` : first.w.id ? `With ${first.w.k}` : first.w.k },
      earns,
      first.w.cf !== null && { label: "Cash flow", value: `${usd(first.w.cf)}/yr`, exact: usdExact(first.w.cf), tone: first.w.cf < 0 && "bad", note: first.w.id ? "After debt service" : "No loan" }]} />
    {children}
    <div>
      <div className="buy-fin-head"><span className="tb-h">Financing</span>{loans && <ColumnsMenu of={cols} />}</div>
      {split > 0 ? <FundCashTable game={game} parcels={parcels} ways={ways} split={split} others={others} cols={cols} n={n} /> : <table className="tb">
        <thead><tr><th>Lender</th><LoanHeads cols={cols} built={noi !== null} /><th className="n">Cash to close</th>{line && <th className="n">Credit line</th>}<th className="n">Cash after</th></tr></thead>
        <tbody>
          {rows.map(({ w, d, short }) => (
            <tr key={w.id ?? "cash"}><td>{w.k}</td><LoanCells w={w} cols={cols} /><td className="n"><b>{usd(w.need)}</b></td>{line && <td className="n">{d.draw > 0 ? <>{usd(d.draw)}<div className="pf-dim">at {d.rate.toFixed(2)}%</div></> : "$0"}</td>}
              <td className={"n" + (short > 0 ? " pf-bad" : "")}>{short > 0 ? <>{usd(short)}<div>short</div></> : usd(sp.cash - d.cash)}</td></tr>
          ))}
          {levered === null && <tr><td colSpan={7}>No lender will quote.</td></tr>}
          <OtherLoans n={others} />
        </tbody>
        <tfoot><tr><td colSpan={n + 1}>Available{sp.line > 0 ? `, ${usd(sp.line)} of it credit` : ""}</td><td className="n">{usd(sp.total)}</td>{line && <td />}<td className={"n" + (below > 0 ? " pf-bad" : "")}>{below > 0 ? `${usd(game.cash)} cash` : ""}</td></tr></tfoot>
      </table>}
    </div>
    {note && loans && <div className="pf-buy-small">{note}</div>}
  </>);
}

/** The loans on offer that the table leaves out: all of them are on the contract page. */
const OtherLoans = ({ n }: { n: number }) => (n > 0 ? <tr><td colSpan={7} className="pf-dim">{n} more loan{n === 1 ? "" : "s"} to choose from at closing</td></tr> : null);

/** One way to pay for it: the cheque, and what the loan behind it costs a year. */
interface Way { id: string | null; k: string | null; need: number; terms: string | null; rate: number | null; ds: number; cf: number | null; amort?: string }
type Has = { has: (id: string) => boolean };
const LoanHeads = ({ built, cols }: { built: boolean; cols: Has }) => <>{cols.has("rate") && <th className="n">Rate</th>}{cols.has("ds") && <th className="n">Debt service</th>}{built && cols.has("cf") && <th className="n">Cash flow/yr</th>}</>;
const LoanCells = ({ w, cols }: { w: Way; cols: Has }) => <>
  {cols.has("rate") && <td className="n">{w.rate !== null && <>{w.rate.toFixed(2)}%<div className="pf-dim">{w.terms}{w.amort && `, ${w.amort}`}</div></>}</td>}
  {cols.has("ds") && <td className="n">{w.ds > 0 ? usd(w.ds) : ""}</td>}
  {w.cf !== null && cols.has("cf") && <td className={"n" + (w.cf < 0 ? " pf-bad" : "")}>{usd(w.cf)}</td>}
</>;

/** The same with the fund paying some of it: its part from its cash, then its investors; yours from your cash, then the line. */
function FundCashTable({ game, parcels, ways, split, others, cols, n }: { game: GameState; parcels: ParcelTable; ways: Way[]; split: number; others: number; cols: Has; n: number }) {
  const f = game.fund!, cash = Math.max(0, f.cash), uncalled = Math.max(0, f.uncalled), sp = spendable(game, parcels), both = split < 1;
  const below = Math.max(0, -game.cash);
  return (
    <table className="tb">
      <thead><tr><th>Lender</th><LoanHeads cols={cols} built={ways[0].cf !== null} /><th className="n">Cash to close</th><th className="n">{fundName(game)} pays</th>{both && <th className="n">You pay</th>}</tr></thead>
      <tbody>
        {ways.map((w) => {
          const part = split >= 1 ? w.need : Math.round(w.need * split), own = w.need - part;
          const left = cash + uncalled - part, mine = sp.total - own;
          return (
            <tr key={w.id ?? "cash"}><td>{w.k}</td><LoanCells w={w} cols={cols} /><td className="n"><b>{usd(w.need)}</b></td><td className="n">{usd(part)}<div className={left < 0 ? "pf-bad" : "pf-dim"}>{left < 0 ? `${usd(-left)} short` : `${usd(left)} left`}</div></td>
              {both && <td className="n">{usd(own)}<div className={mine < 0 ? "pf-bad" : "pf-dim"}>{mine < 0 ? `${usd(below - mine)} short` : `${usd(mine)} left`}</div></td>}</tr>
          );
        })}
        <OtherLoans n={others} />
      </tbody>
      <tfoot><tr><td colSpan={n + 2}>Available</td><td className="n">{usd(cash)} cash<div>{usd(uncalled)} uncalled</div></td>{both && <td className="n">{usd(sp.cash)} cash<div>{usd(sp.line)} line</div></td>}</tr></tfoot>
    </table>
  );
}

function AppraisalTable({ br, rentVs, mixed }: { br: ValueBridge; rentVs: number | null; mixed: boolean }) {
  return (
    <table className="tb">
      <thead><tr><th>Lender's appraisal, today</th><th className="n">Amount</th></tr></thead>
      <tbody>{br.steps.map((st, n) => <tr key={st.key}><td>{bridgeLine(st.key, br, rentVs, mixed)}</td><td className="n">{n === 0 ? usd(st.v) : usdSigned(st.v)}</td></tr>)}</tbody>
      <tfoot><tr><td>Lender's appraisal</td><td className="n">{usd(br.total)}</td></tr></tfoot>
    </table>
  );
}

const OWNED_ROWS = 5;
/** This building at your price beside the ones you own at appraised value, nearest in price a foot first. */
function OwnedTable({ game, parcels, rec, px, noi }: { game: GameState; parcels: ParcelTable; rec: ParcelRecord; px: number; noi: number }) {
  useNativeReads();
  const [all, setAll] = useState(false);
  const at = px / Math.max(1, rec.bldgArea);
  const pts = useMemo(() => {
    const out: { bbl: string; name: string; psf: number; cap: number }[] = [];
    for (const h of Object.values(game.holdings)) {
      const r = resolveRec(parcels, game, h.bbl);
      if (!r || r.class === "land" || r.class === "house" || !(r.bldgArea > 0)) continue;
      const v = ownedHoldingValue(game, parcels, h);
      if (!(v > 0)) continue;
      const n = ownedHoldingNoiYr(game, parcels, h);
      out.push({ bbl: h.bbl, name: r.address ?? h.bbl, psf: v / r.bldgArea, cap: n / v });
    }
    return out;
  }, [nativeReadsVersion(), game, parcels]);
  if (pts.length === 0) return null;
  const near = [...pts].sort((a, b) => Math.abs(a.psf - at) - Math.abs(b.psf - at));
  return (
    <Fold line id="buy:owned" title="Against your portfolio" summary="Value/GSF and cap rate">
      <table className="tb">
        <thead><tr><th>Your portfolio</th><th className="n">Value/GSF</th><th className="n"><Gloss term="cap rate">Cap rate</Gloss></th></tr></thead>
        <tbody>
          <tr className="on"><td>This building</td><td className="n">${Math.round(at).toLocaleString("en-US")}</td><td className="n">{px > 0 && noi > 0 ? pc(noi / px) : "None"}</td></tr>
          {(all ? near : near.slice(0, OWNED_ROWS)).map((p) => (
            <tr key={p.bbl}><td><button type="button" className="tb-link" onClick={() => useStore.getState().select(p.bbl)}>{p.name}</button></td><td className="n">${Math.round(p.psf).toLocaleString("en-US")}</td><td className="n">{pc(p.cap)}</td></tr>
          ))}
        </tbody>
      </table>
      {pts.length > OWNED_ROWS && <button type="button" className="tb-link tb-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${pts.length}`}</button>}
    </Fold>
  );
}

/** Who sells it: the owner's books, how long it has held, and what it last paid. */
function SellerTable({ bbl, game, parcels, rec, seller, listing }: { bbl: string; game: GameState; parcels: ParcelTable; rec: ParcelRecord; seller: Seller; listing: GameState["listings"][number] | undefined }) {
  useNativeReads();
  const holder = !listing?.sellerId ? holderOf(game, parcels, bbl) : null;
  const lost = takenBack(listing) || holder?.kind === "lender";
  const o = lost ? null : ownerAt(game, parcels, bbl);
  const card = holder ? situationCard(game, rec, bbl, holder) : null;
  // (the state's own firm, not the copy ownerOf answers with: labelOf refuses a copy)
  const firmId = lost ? undefined : ownerOf(game, bbl)?.id, firm = firmId ? game.rivals?.find((r) => r.id === firmId) : undefined;
  const kind = o?.publicOwner ? "Public" : lost ? (listing && bankSale(listing) === "wound up" ? "Liquidation" : "Lender (REO)") : listing?.receiverFor && listing.sellerId ? "Receiver" : (firm ? labelOf(game, firm) : card && STATUS_WORD[card.status]) || KIND_WORD[seller.kind] || "Private owner";
  const rows: [string, ReactNode, string?][] = [["Type", kind]];
  if (listing?.receiverFor && bankSale(listing) !== "wound up") rows.push([listing.sellerId ? "Failed owner" : "Lender", capFirst(listing.receiverFor)]);
  if (o && !o.publicOwner) {
    rows.push(["Portfolio", `${o.book.length} propert${o.book.length === 1 ? "y" : "ies"}, ${usd(o.sheet.assets)}`]);
    rows.push(["LTV", o.sheet.debt > 0 ? `${(o.sheet.ltv * 100).toFixed(0)}%` : "No debt"]);
    rows.push(["Cash flow after debt", `${usd(o.income.net)}/yr`, o.income.net < 0 ? "pf-warn" : ""]);
    if (o.failedM !== undefined) rows.push(["Status", "In receivership", "pf-warn"]);
    else if (o.stressed) rows.push(["Status", "Distressed", "pf-warn"]);
  }
  if (card && !lost && card.yearsHeld > 0) rows.push(["Held", `${card.yearsHeld} yr`]);
  if (card?.lastSale) rows.push(["Last sale", `${usd(card.lastSale.price)}, ${monthLabel(card.lastSale.m)}`]);
  // the mortgage on this property, a public record: what is owed and when it falls due
  const owes = !lost && !o?.publicOwner ? game.cityLoans?.[bbl] ?? game.streetLoans?.[bbl] : undefined;
  if (owes && owes.balance > 0) {
    const late = owes.status !== "current" && owes.status !== "watch", soon = owes.maturityM - game.month <= 12;
    rows.push(["Mortgage", `${usd(owes.balance)}, ${late ? "in default" : `due ${monthLabel(owes.maturityM)}`}`, late || soon ? "pf-warn" : ""]);
  }
  // (a loan of its owner's that falls due may be on another property: this one's is the row above)
  const why = useMemo(() => (holder ? holdersUnderPressure(game, parcels).find((x) => x.h.id === holder.id)?.why.filter((w) => w !== "maturity") : undefined), [nativeReadsVersion(), game, parcels, holder?.id]);
  if (why?.length && !lost) rows.push(["Reason to sell", why.map((w) => WHY_SELL[w]).join(", "), "pf-warn"]);
  if (card?.estate) rows.push(["Estate tax due", `${monthLabel(card.estate.dueM)}, extendable to ${monthLabel(card.estate.extensionUpToM)}`]);
  // what gives you the upper hand, said on the line itself
  const pressed = o?.failedM !== undefined && !lost ? "in receivership" : o?.stressed && !lost ? "distressed" : why?.length && !lost ? `selling for ${why.map((w) => WHY_SELL[w].toLowerCase()).join(", ")}` : "";
  return (
    <Fold line id="buy:seller" title="Seller" summary={<>{capFirst(seller.name)}{pressed && <span className="pf-warn">, {pressed}</span>}</>}>
      <table className="tb">
        <tbody>
          <tr><td>Name</td><td className="n"><OwnerName seller={seller} game={game} bbl={bbl} privateId={!!o && !o.publicOwner} /></td></tr>
          {rows.map(([k, v, c]) => <tr key={k}><td>{k === "LTV" ? <Gloss term="LTV" /> : k}</td><td className={"n " + (c ?? "")}>{v}</td></tr>)}
        </tbody>
      </table>
    </Fold>
  );
}
const STATUS_WORD: Record<string, string> = { exempt: "Tax-exempt", reit: "REIT", estate: "Estate", corporate: "Corporation", partnership: "Fund partnership" };
const KIND_WORD: Record<string, string> = { estate: "Estate", institution: "Institution", developer: "Developer", partnership: "Partnership", lender: "Lender (REO)" };

/** The month an owner who no longer talks to you showed its books; null while it does. */
const shownM = (a?: Approach): number | null => (a?.refused ? a.seenM ?? a.q : null);

/** A lender sells it: no owner's books or manner are the seller's. */
const takenBack = (li: GameState["listings"][number] | undefined): boolean => !!li?.receiverFor && !li.sellerId;

function RollBlock({ bbl, rec, ip, px }: { bbl: string; rec: ParcelRecord; ip: ReturnType<typeof inPlace>; px: number }) {
  useNativeReads();
  // (an owner that has stopped talking shows nothing newer)
  const game = useHeldGame(bbl), shown = game.listings.some((l) => l.bbl === bbl) ? null : shownM(game.approaches[bbl]);
  if (!ip.h) return null;
  return <Fold line id="buy:roll" title={`Rent roll and income${shown !== null ? `, shown ${monthLabel(shown)}` : ""}`} summary={rollWords(rec, ip.h).replace(/\.$/, "")}><DisclosedRoll bbl={bbl} at={px} /></Fold>;
}

// ---------------------------------------------------------------- the price line

const H = 128, PADX = 22, AXIS_Y = 60;

function PriceLine({ apLabel, lo, hi, step, value, onChange, locked, ap, ask, askLabel, their, trail, loanBasis, blind, blank, lastBid, settle, builder, boxed }: {
  /** its own price box: not where the same price is typed beside the offer */ boxed: boolean;
  apLabel: string; lo: number; hi: number; step: number; value: number; onChange: (v: number) => void; locked: boolean;
  ap: Ap; ask: number | null; askLabel: string; their: number | null; settle?: SettleRead | null;
  trail: { by: string; price: number }[]; loanBasis?: number; blind: boolean; /** no price named yet */ blank?: boolean; lastBid?: number;
  /** what a builder can pay for the lot, 0 where there is none */ builder: number;
}) {
  useNativeReads();
  const svg = useRef<SVGSVGElement | null>(null);
  // drawn at the width it has, so the labels keep their size in a small window
  const [W, setW] = useState(760);
  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const read = () => setW(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [typing, setTyping] = useState<string | null>(null);
  // said when a typed price was outside what can be offered here, so the change is never silent
  const [clamped, setClamped] = useState<string | null>(null);
  // the scale shows everything on the table, not only the handle's reach
  const sG = settle?.known && ask !== null && settle.lo > 0 && settle.lo < ask - 0.5 ? { lo: settle.lo, hi: settle.hi, at: (settle.lo + settle.hi) / 2 } : null;
  const marks = [lo, hi, ap.lo, ap.hi, ...(ask ? [ask] : []), ...(sG ? [sG.lo, sG.hi] : []), ...(their ? [their] : []), ...trail.map((t) => t.price), ...(lastBid ? [lastBid] : []), builder]
    .filter((x) => Number.isFinite(x) && x > 0);
  const dLo = Math.min(...marks) * 0.97, dHi = Math.max(...marks) * 1.02;
  const xOf = (v: number) => PADX + ((v - dLo) / Math.max(1, dHi - dLo)) * (W - 2 * PADX);
  const vOf = (x: number) => dLo + ((x - PADX) / (W - 2 * PADX)) * (dHi - dLo);
  const snap = (v: number) => Math.max(lo, Math.min(hi, Math.round(v / step) * step));
  const move = (v: number) => { setClamped(null); onChange(v); };
  const type = (v: number) => {
    const word = blind ? "bid" : "offer";
    setClamped(v < lo ? `Min ${word} ${usd(lo)}` : v > hi ? `Max ${word} ${usd(hi)}` : null);
    onChange(Math.max(lo, Math.min(hi, Math.round(v))));
  };
  const fromEvent = (e: RPointerEvent<SVGSVGElement>) => {
    const r = svg.current!.getBoundingClientRect();
    return snap(vOf(((e.clientX - r.left) / r.width) * W));
  };
  const drag = useRef(false);
  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (locked) return;
    drag.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); move(fromEvent(e));
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => { if (drag.current) move(fromEvent(e)); };
  const onUp = () => { drag.current = false; };
  const onKey = (e: RKeyboardEvent) => {
    if (locked) return;
    const big = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); move(snap(value + step * big)); }
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); move(snap(value - step * big)); }
    if (e.key === "Home") { e.preventDefault(); move(lo); }
    if (e.key === "End") { e.preventDefault(); move(hi); }
  };
  const x = xOf(value);
  // The ask and the seller's number share a line. Close together, each label
  // hangs off its own side of the gap so they never print over each other.
  const inside = (at: number) => Math.max(56, Math.min(W - 56, at));
  const lblAsk = ask !== null ? inside(xOf(ask)) : 0, lblThem = their !== null ? inside(xOf(their)) : 0;
  const tight = ask !== null && their !== null && Math.abs(lblAsk - lblThem) < 96;
  const mid = Math.max(104, Math.min(W - 104, (lblAsk + lblThem) / 2));
  const side = (at: number, left: boolean) => (!tight ? { x: at, textAnchor: "middle" as const }
    : left ? { x: Math.min(at + 4, mid - 4), textAnchor: "end" as const } : { x: Math.min(W - 100, Math.max(at - 4, mid + 4)), textAnchor: "start" as const });
  const ticks = (() => {
    const n = 1, out: number[] = [];
    for (let i = 0; i <= n; i++) out.push(dLo + ((dHi - dLo) * i) / n);
    return out;
  })();
  return (
    <div className="pf-bpl">
      <svg ref={svg} className={"pf-bpl-svg" + (locked ? " locked" : "")} viewBox={`0 0 ${W} ${H}`} height={H} role="slider"
        aria-label="Your price" aria-valuemin={Math.round(lo)} aria-valuemax={Math.round(hi)} aria-valuenow={Math.round(value)}
        aria-valuetext={usd(value)} tabIndex={locked ? -1 : 0} onKeyDown={onKey}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {/* the handle's reach */}
        <rect x={xOf(lo)} y={AXIS_Y - 3} width={Math.max(1, xOf(hi) - xOf(lo))} height={6} rx={3} className="pf-bpl-reach" />
        {/* appraisal band; none to draw when it is $0 */}
        {ap.mid > 0 && <>
        <rect x={xOf(ap.lo)} y={AXIS_Y - 26} width={Math.max(2, xOf(ap.hi) - xOf(ap.lo))} height={14} rx={3} className="pf-bpl-ap" />
        <text x={inside((xOf(ap.lo) + xOf(ap.hi)) / 2)} y={AXIS_Y - 30} className="pf-bpl-lbl" textAnchor="middle">{apLabel}</text>
        <line x1={xOf(ap.mid)} x2={xOf(ap.mid)} y1={AXIS_Y - 26} y2={AXIS_Y - 12} className="pf-bpl-apmid" />
        </>}
        {/* the seller's usual close */}
        {loanBasis !== undefined && loanBasis > 0 && loanBasis >= dLo && loanBasis <= dHi && (
          <g><line x1={xOf(loanBasis)} x2={xOf(loanBasis)} y1={AXIS_Y - 8} y2={AXIS_Y + 8} className="pf-bpl-basis" />
            <text x={xOf(loanBasis)} y={AXIS_Y + 46} className="pf-bpl-lbl" textAnchor="middle">Debt {usd(loanBasis)}</text></g>
        )}
        {/* ask and their last number */}
        {ask !== null && <g><line x1={xOf(ask)} x2={xOf(ask)} y1={AXIS_Y - 10} y2={AXIS_Y + 8} className="pf-bpl-ask" />
          <text {...side(lblAsk, lblAsk < lblThem)} y={AXIS_Y - 46} className="pf-bpl-lbl pf-bpl-lbl-ask">{askLabel} {usd(ask)}</text></g>}
        {/* WHERE THE SELLER IS READ TO SETTLE (acquire.rs settle_read): a range off the street's record until its own
            counters show how fast it comes down, then one price. */}
        {sG !== null && (
          <g>{sG.hi - sG.lo > sG.hi * 0.005 && <rect x={xOf(sG.lo)} y={AXIS_Y - 8} width={Math.max(2, xOf(sG.hi) - xOf(sG.lo))} height={16} className="pf-bpl-settle-range" />}
            {[...new Set([sG.lo, sG.hi])].map((v) => <line key={v} x1={xOf(v)} x2={xOf(v)} y1={AXIS_Y - 8} y2={AXIS_Y + 8} className="pf-bpl-settle" />)}
            <text x={xOf(sG.at)} y={AXIS_Y + 34} className="pf-bpl-lbl" textAnchor="middle">Est. close {usd(sG.lo)}{usd(sG.hi) !== usd(sG.lo) ? ` to ${usd(sG.hi)}` : ""}</text></g>
        )}
        {builder > 0 && <g><line x1={xOf(builder)} x2={xOf(builder)} y1={AXIS_Y - 8} y2={AXIS_Y + 8} className="pf-bpl-ask" />
          <text x={Math.max(80, Math.min(W - 80, xOf(builder)))} y={AXIS_Y + 48} className="pf-bpl-lbl" textAnchor="middle">Worth to a builder {usd(builder)}</text></g>}
        {/* the talks so far: you below the line, them above it */}
        {trail.map((t, i) => (
          <circle key={i} cx={xOf(t.price)} cy={AXIS_Y} r={4} opacity={0.35 + (0.65 * (i + 1)) / trail.length}
            className={t.by === "buyer" ? "pf-bpl-you" : "pf-bpl-them"}><title>{t.by === "buyer" ? "You" : "Seller"} {usd(t.price)}</title></circle>
        ))}
        {their !== null && <text {...side(lblThem, lblThem <= lblAsk)} y={AXIS_Y - 46} className="pf-bpl-lbl pf-bpl-lbl-them">Seller {usd(their)}</text>}
        {blind && lastBid ? <g><circle cx={xOf(lastBid)} cy={AXIS_Y} r={4} className="pf-bpl-you" opacity={0.5} />
          <text x={xOf(lastBid)} y={AXIS_Y + 46} className="pf-bpl-lbl" textAnchor="middle">Last bid</text></g> : null}
        {/* your handle */}
        {!blank && (!locked || value > 0) ? (
          <g className="pf-bpl-handle">
            <line x1={x} x2={x} y1={AXIS_Y - 18} y2={AXIS_Y + 18} />
            <circle cx={x} cy={AXIS_Y} r={8} />
          </g>
        ) : null}
        {ticks.map((t, i) => (
          <text key={i} x={xOf(t)} y={H - 4} className="pf-bpl-tick" textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>{usd(t)}</text>
        ))}
      </svg>
      {(boxed || locked) && <div className="pf-bpl-you-row">
        <span className="pf-dim">{locked ? "Price" : blind ? "Your bid" : "Your price"}</span>
        {locked ? <b>{usdExact(value)}</b> : (
          <input className="pf-bpl-input" aria-label="Price" value={typing ?? (blank ? "" : usdExact(value))}
            onFocus={(e) => { openForTyping(e.target, setTyping, blank ? "" : String(Math.round(value))); }}
            onChange={(e) => setTyping(e.target.value)}
            onBlur={() => { const v = parsePriceInput(typing ?? ""); if (Number.isFinite(v) && (blank || Math.round(v) !== Math.round(value))) type(v); setTyping(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        )}
        {clamped && <span className="pf-warn" role="status">{clamped}</span>}
      </div>}
    </div>
  );
}

// ---------------------------------------------------------------- the talks

function Notices({ bbl, game, parcels, listing, phase }: {
  bbl: string; game: GameState; parcels: ParcelTable; listing: GameState["listings"][number] | undefined; phase: Phase;
}) {
  useNativeReads();
  const rows: [string, ReactNode, string?][] = [];
  const earlyLeft = listing && listing.earlyUntilM !== undefined && game.month < listing.earlyUntilM ? listing.earlyUntilM - game.month : 0;
  if (earlyLeft > 0 && listing) {
    const shop = listing.quietFrom ?? (listing.via ? game.brokerRel?.[listing.via]?.name : undefined);
    rows.push(["First look", `${shop ?? "Broker"}, exclusive ${earlyLeft} mo. ${listing.quietFrom ? "Then listed publicly." : "Letting it lapse hurts the broker relationship."}`]);
  }
  if (listing?.halfBuilt) {
    const hb = listing.halfBuilt;
    const need = takeoverEquityNeed(game, parcels, bbl, hb);
    rows.push(["Unfinished", `${hb.floors}-floor ${hb.use}, ${Math.round(hb.progress * 100)}% complete. ${usd(need)} equity to finish, required to close.`, "pf-bad"]);
  }
  // once your price is agreed the building is yours to close on: no other offer can win it
  const live = phase.k === "contract" ? [] : streetView(game, bbl).firms.filter((f) => f.state === "open" || f.state === "walked");
  if (live.length) {
    const said = otherFirmsLine(live);
    // a counter over the asking price is the next step over a firm's standing bid (engine-rs actions/buy.rs negotiate)
    const over = !!listing && (game.talks?.[bbl]?.theirPrice ?? 0) > listing.ask && live.some((f) => f.state === "open");
    rows.push(["Other buyers", <>{said.count}<div className="pf-dim">{said.names}</div>{over && <div className="pf-warn">The seller wants more than its asking price: another offer is higher than yours</div>}</>]);
  }
  const others = Object.values(game.talks ?? {}).filter((t) => t.bbl !== bbl);
  if (others.length > 0) rows.push(["Your other deals", others.map((t) => `${parcels[t.bbl]?.address ?? t.bbl} ${usd(t.agreedPrice ?? t.theirPrice)}${t.agreed ? ", under contract" : ""}`).join("; ")]);
  // IT TOUCHES ONE OF YOURS (owner, 2026-12-07: assembly was hard to find): buy it, and once it is empty it can join that site
  const adj = useStore.getState().adjacency;
  const mine = [...new Set((adj?.[bbl] ?? []).map((n) => game.merged?.[n] ?? n))].filter((n) => game.holdings[n] && n !== bbl);
  if (mine.length) {
    const r0 = resolveRec(parcels, game, mine[0]), here = resolveRec(parcels, game, bbl);
    const empty = !!here && (here.class === "land" || !(here.bldgArea > 0));
    rows.push(["Adjoins", `Your ${r0?.address ?? "lot"}${mine.length > 1 ? ` and ${mine.length - 1} more` : ""}. Can be assembled${empty ? "" : " once demolished"}${here ? `, +${sf(here.lotArea)}` : ""}.`]);
  }
  if (rows.length === 0) return null;
  return <table className="tb tb-text"><tbody>{rows.map(([k, v, c]) => <tr key={k}><td>{k}</td><td className={c}>{v}</td></tr>)}</tbody></table>;
}

// A native action finishes asynchronously. Keep feedback local to the
// button so it can paint without recomputing the whole property file.
function OwnerAction({ run, pending, children, disabled, ...props }: {
  run: () => Promise<void>; pending: string; children: ReactNode; className: string; title?: string; disabled?: boolean;
}) {
  const [waiting, setWaiting] = useState(false);
  return <button {...props} type="button" disabled={disabled || waiting} aria-busy={waiting}
    onClick={async () => {
      setWaiting(true);
      try { await run(); } finally { setWaiting(false); }
    }}>{waiting ? pending : children}</button>;
}

/** The deposit a price puts at risk, and the month it is lost. */
const DepositLine = ({ price, month }: { price: number; month: number }) => (
  <div className="pf-buy-small">Deposit {usd(depositAt(price))} on acceptance, non-refundable. Close by {closeByFrom(month)} or forfeit it.</div>
);

/** What was said before an owner ended the talks. */
const endedRows = (a: Approach): [string, ReactNode, string?][] => [
  a.left ? ["You ended talks", monthLabel(a.endM!)] : ["Owner ended talks", monthLabel(a.endM!), "pf-warn"],
  ...(a.ask !== undefined ? [["Owner's price", usd(a.ask)] as [string, ReactNode]] : []),
  ...(a.lastBid ? [[(a.probes ?? 1) > 1 ? `Your last bid, of ${a.probes}` : "Your bid", `${usdExact(a.lastBid)}${a.left ? "" : ", refused"}`] as [string, ReactNode]] : []),
];

function Facts({ rows }: { rows: [string, ReactNode, string?][] }) {
  return <table className="tb"><tbody>{rows.map(([k, v, c]) => <tr key={k}><td>{k}</td><td className={"n " + (c ?? "")}><b>{v}</b></td></tr>)}</tbody></table>;
}

function Act({ bbl, game, parcels, phase, px, listing, adjacency, ap, blank, isFinal, setIsFinal, dial }: {
  /** where your price is set; none where it is not yours to set */ dial: ReactNode;
  /** no price named yet: nothing to send */ blank: boolean;
  bbl: string; game: GameState; parcels: ParcelTable; phase: Phase; px: number;
  listing: GameState["listings"][number] | undefined;
  adjacency: ReturnType<typeof useStore.getState>["adjacency"]; ap: Ap;
  isFinal: boolean; setIsFinal: (v: boolean) => void;
}) {
  useNativeReads();
  const st = useStore.getState;
  const purse = spendable(game, parcels).total;
  const p = Math.round(px);
  // CAN YOU CLOSE IT, said before a price is agreed (playtest O7): the engine
  // takes an offer once the deposit can be paid, so every price a button here
  // would agree (your offer, the ask, their number) is checked against the
  // close the financing will ask for.
  const t0 = phase.k === "talks" ? phase.t : null;
  const bidReady = !ap.pending;
  const agreeAt = blank ? [] : bidOnOf(phase) && bidReady ? [blindBidPrice(p)]
    : phase.k === "cold" ? [phase.px]
    : phase.k === "listed" || phase.k === "talks" ? [p, ...(t0 ? [Math.round(t0.theirPrice)] : listing ? [Math.round(listing.ask)] : [])]
    : [];
  const shortKey = [...new Set(agreeAt)].join(",");
  const shorts = useMemo(() => (shortKey ? shortKey.split(",").map(Number) : [])
    .map((x) => ({ x, c: closeShort(game, parcels, bbl, x) })).filter((r) => r.c.short > 0),
  [nativeReadsVersion(), game, parcels, bbl, shortKey]);
  // A deposit you cannot pay comes first: the button for that price is off, and this says why.
  const noDeposit = (x: number) => depositShortLine(x, purse, game.cash, yourDeposit(game, parcels, bbl, x));
  const shortNote = shorts.length > 0 && (
    <div className="pf-buy-small pf-bad" role="alert">{shorts.map((r) => <div key={r.x}>{noDeposit(r.x) ?? closeShortLine(r.c, r.x)}</div>)}</div>
  );
  switch (phase.k) {
    case "checking": return <div role="status">Contacting owner</div>;
    case "cold": return (
      <>
        <div className="pf-bad">{phase.msg}</div>
        <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
        <OfferPayer game={game} parcels={parcels} bbl={bbl} price={phase.px} />
        <div className="pf-lever-acts"><button type="button" className="btn btn-buy" disabled={!!noDeposit(phase.px)} onClick={() => st().offer(bbl, phase.px, false)}>Offer {usdExact(phase.px)}</button></div>
        {shortNote}
        <DepositLine price={phase.px} month={game.month} />
      </>
    );
    case "listed":
    case "talks": {
      const t = phase.k === "talks" ? phase.t : null;
      const refused = t ? null : finalRefused(game, listing);
      if (refused && listing) return (
        <>
          <Facts rows={[
            ["Your final offer", `${usdExact(refused.price)}, refused ${monthLabel(refused.m)}`, "pf-bad"],
            ["Next offer", "Asking price only"],
            ["Listed until", monthLabel(lastMonthOf(game, listing))],
          ]} />
          <div className="pf-lever-acts"><button type="button" className="btn" disabled={!!noDeposit(listing.ask)} onClick={() => st().offer(bbl, listing.ask, false)}>Offer {usdExact(listing.ask)}</button></div>
          {noDeposit(listing.ask) && <div className="pf-buy-small pf-bad" role="alert">{noDeposit(listing.ask)}</div>}
          <DepositLine price={listing.ask} month={game.month} />
        </>
      );
      const talk = t ? game.negs?.[negId(bbl, { k: "player" })] : undefined;
      const ladder = talk?.offers ?? [];
      const offeredThisMonth = ladder.some((o) => o.by === "buyer" && o.m === game.month);
      const monthsLeft = t ? Math.max(0, t.maxRounds - t.round) : 0;
      // the engine marks a counter "final" only when the seller makes one; a refusal in the last month leaves the same two moves
      const lastMonth = !!t && (!!t.final || monthsLeft === 0);
      const done = !!t && talksDone(t, offeredThisMonth);
      return (
        <>
          {t && talk?.calledM === game.month && <div className="pf-warn" role="status">Seller has another offer and wants your best this month.</div>}
          {t ? <>
            <Facts rows={[
              ["Seller", `${usdExact(t.theirPrice)}${t.final ? ", final" : ""}`],
              ["Your offer", usdExact(t.yourPrice)],
              ...(t.theirPrice > t.yourPrice ? [["Gap", usdExact(t.theirPrice - t.yourPrice), t.theirPrice - t.yourPrice > t.yourPrice * 0.08 ? "pf-warn" : ""] as [string, string, string]] : []),
              ["Off market", lastMonth ? "End of this month" : `In ${monthsLeft} mo`, lastMonth ? "pf-bad" : ""],
              ["Next offer", done ? "None left" : offeredThisMonth ? monthLabel(game.month + 1) : lastMonth ? "Now, last one" : "Now"],
            ]} />
            {ladder.length > 1 && (
              <table className="tb"><thead><tr><th>Offers</th><th className="n">You</th><th className="n">Seller</th></tr></thead>
                <tbody>{ladder.map((o, i) => <tr key={i}><td>{monthLabel(o.m)}{o.final ? ", final" : ""}</td><td className="n">{o.by === "buyer" ? usdExact(o.price) : ""}</td><td className="n">{o.by === "buyer" ? "" : usdExact(o.price)}</td></tr>)}</tbody>
              </table>
            )}
          </> : listing && <div>Listed until <b>{monthLabel(lastMonthOf(game, listing))}</b>. One offer a month.</div>}
          {!done && dial}
          {!done && (
            <label className="pf-buy-check">
              <input type="checkbox" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
              Best and final. A refusal ends talks.
            </label>
          )}
          <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
          <OfferPayer game={game} parcels={parcels} bbl={bbl} price={done && t ? Math.round(t.theirPrice) : p} />
          <div className="pf-lever-acts">
            {!done && <button type="button" className="btn btn-buy" disabled={offeredThisMonth || !!noDeposit(p)}
              onClick={() => { st().offer(bbl, p, isFinal); setIsFinal(false); }}>
              {t ? "Counter" : "Offer"} {usdExact(p)}
            </button>}
            {!t && listing && p !== Math.round(listing.ask) && <button type="button" className="btn" disabled={!!noDeposit(listing.ask)} onClick={() => st().offer(bbl, listing.ask, false)}>Offer {usdExact(listing.ask)}</button>}
            {t && <button type="button" className={"btn" + (done ? " btn-buy" : "")} disabled={!!noDeposit(t.theirPrice)}
              onClick={() => st().acceptCounter(bbl)}>Accept {usdExact(t.theirPrice)}</button>}
            {t && <LeaveTalks bbl={bbl} />}
          </div>
          {shortNote}
          {!done && <div className="pf-buy-small">Your offer stands until you change it. The seller can accept at any month end.</div>}
          <DepositLine price={done && t ? t.theirPrice : p} month={game.month} />
        </>
      );
    }
    case "contract": {
      const t = phase.t;
      // the engine ends the contract at closeByM, so the last month to close in is the one before
      const lastM = (t.closeByM ?? game.month + 3) - 1;
      const left = lastM - game.month;
      return (
        <>
          <Facts rows={[
            ["Close by", `${monthLabel(lastM)}, ${left <= 0 ? "this month" : `${left} mo`}`, left <= 0 ? "pf-bad" : ""],
            ["Deposit at risk", usd(t.deposit ?? 0)],
          ]} />
          <Finance bbl={bbl} price={phase.t.agreedPrice ?? phase.t.theirPrice} at={`contract:${t.closeByM ?? ""}`} off={false} />
        </>
      );
    }
    case "named": {
      const a = phase.a;
      return (
        <>
          {a.say && <div>“{a.say}”</div>}
          <Facts rows={[
            [a.no ? "It would take" : "Owner's price", usdExact(a.ask!)],
            ...(a.mode === "offer" && a.lastBid ? [["Your last bid", usdExact(a.lastBid)] as [string, ReactNode]] : []),
            ["Good until", monthLabel(phase.last)],
          ]} />
          {!a.countered ? (
            <>
              <div className="pf-buy-small">{a.named ? "Near the owner's floor. " : ""}{a.holds ? "One counter only. Their answer is final." : "One counter only. Too low can end talks for 6 months or more."}</div>
              {dial}
              <div className="pf-lever-acts">
                <OwnerAction pending="Sending" className="btn" run={() => st().counterOff(bbl, p)}>Counter {usdExact(p)}</OwnerAction>
                <LeaveTalks bbl={bbl} />
              </div>
            </>
          ) : <>
            <div className="pf-buy-small">Owner's price is final.</div>
            <div className="pf-lever-acts"><LeaveTalks bbl={bbl} /></div>
          </>}
          <Finance bbl={bbl} price={a.ask!} at={`named:${a.askM ?? a.q}`} off heading={`Purchase at ${usd(a.ask!)}`} />
        </>
      );
    }
    case "blind": {
      const a = phase.a;
      const probes = a.probes ?? 0;
      const bid = blindBidPrice(p);
      const refused = a.lastBid && bid <= a.lastBid ? `Refused at ${usdExact(a.lastBid)}. Bid higher.` : null;
      return (
        <>
          {a.say && <div>“{a.say}”</div>}
          {a.wants && a.lastBid && <div>On {usdExact(a.lastBid)}: “{a.wants}”</div>}
          <Facts rows={[
            ["Owner's price", "Undisclosed"],
            ["Open until", monthLabel(phase.last)],
            ...(probes > 0 ? [["Bids", `${probes}${a.lastBid ? `, last ${usdExact(a.lastBid)}` : ""}`, probes >= 2 ? "pf-warn" : ""] as [string, ReactNode, string]] : []),
          ]} />
          <div className={"pf-buy-small" + (probes >= 2 ? " pf-warn" : "")}>{probes >= 2 ? "One more low bid ends talks." : a.holds ? "A third low bid ends talks." : "A very low bid, or a third low bid, can end talks."}</div>
          <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
          {bidReady ? <>
            {dial}
            <OfferPayer game={game} parcels={parcels} bbl={bbl} price={bid} />
            <div className="pf-lever-acts"><OwnerAction pending="Sending" className="btn btn-buy" disabled={!!noDeposit(bid) || !!refused} run={() => st().bidBlind(bbl, bid)}>Bid {usdExact(bid)}</OwnerAction><LeaveTalks bbl={bbl} /></div>
            {refused && <div className="pf-buy-small pf-bad" role="alert">{refused}</div>}
            {shortNote}
            <DepositLine price={bid} month={game.month} />
          </> : <div role="status">Loading appraisal</div>}
        </>
      );
    }
    case "blindCold": {
      const a = phase.a;
      return (
        <>
          <div className="pf-buy-small">{a.ask !== undefined ? `Owner's price of ${usd(a.ask)} has expired.` : `Bidding has expired.${a.lastBid ? ` Last bid ${usd(a.lastBid)}.` : ""}`}</div>
          <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
          <div className="pf-lever-acts"><OwnerAction pending="Contacting owner" className="btn btn-buy" run={() => st().approach(bbl)}>Approach owner</OwnerAction></div>
        </>
      );
    }
    case "refused": {
      const a = phase.a, bidOn = bidOnOf(phase);
      const open = game.month >= phase.reopenM;
      const bid = blindBidPrice(p);
      const same = a.lastBid && bid <= a.lastBid ? `Refused at ${usdExact(a.lastBid)}. Offer more.` : null;
      return (
        <>
          {a.say && <div>“{a.say}”</div>}
          {a.wants && a.lastBid && <div>On {usdExact(a.lastBid)}: “{a.wants}”</div>}
          {a.endM === undefined ? <div className="pf-buy-small">Declined {monthLabel(a.q)}.</div> : <Facts rows={endedRows(a)} />}
          <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
          {open && <div className="pf-lever-acts">
            <OwnerAction pending="Contacting owner" className="btn btn-buy" run={() => st().approach(bbl)}>Approach owner</OwnerAction>
          </div>}
          {bidOn && bidReady && <>
            <div className={"pf-buy-small" + (a.probes ? " pf-warn" : "")}>{a.probes ? "They will read one more offer." : "They will read two offers. It takes far more than the usual price."}</div>
            <div className="pf-lever-acts"><OwnerAction pending="Sending" className="btn" disabled={blank || !!noDeposit(bid) || !!same} title={blank ? "Enter a price" : undefined} run={() => st().bidBlind(bbl, bid)}>{blank ? "Offer" : `Offer ${usdExact(bid)}`}</OwnerAction></div>
            {!blank && <>
              {same && <div className="pf-buy-small pf-bad" role="alert">{same}</div>}
              {shortNote}
              <DepositLine price={bid} month={game.month} />
            </>}
          </>}
          {!open && <div className="pf-buy-small">{askAgain(a)}</div>}
        </>
      );
    }
    case "unlisted": {
      const holdout = adjacency && assemblagePressure(game, adjacency, bbl) > 0.3;
      return (
        <>
          {holdout && <div className="pf-buy-small pf-warn">You own adjoining lots. Expect a premium.</div>}
          <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
          <div className="pf-lever-acts"><OwnerAction pending="Contacting owner" className="btn btn-buy" run={() => st().approach(bbl)}>Approach owner</OwnerAction></div>
        </>
      );
    }
  }
}

// ---------------------------------------------------------------- the money

/** Sources and uses, the lenders, and the returns at a price on the table. The same math as AcquireDesk's BuyButtons. */
function Finance({ bbl, price, at, off, heading = "Closing" }: { bbl: string; price: number; /** which price this is, for the loan picked on it */ at: string; off: boolean; heading?: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const isLand = (resolveRec(parcels, game, bbl) ?? parcels[bbl])?.class === "land";
  const draft = useStore((s) => s.buyDraft[bbl]), kept = draft?.loanAt === at ? draft : undefined;
  const product = kept?.product ?? null, levSet = kept?.lev ?? null;
  const setProduct = (id: string) => useStore.getState().setBuyDraft(bbl, { loanAt: at, product: id, lev: kept?.lev });
  const setLev = (v: number) => useStore.getState().setBuyDraft(bbl, { loanAt: at, product: kept?.product, lev: v });
  const [showAll, setShowAll] = useState(false);
  const offerPrice = Math.round(price);
  const { quoteOf, select } = purchaseOffers((id, leverage) => buyQuote(game, parcels, bbl, offerPrice, id, leverage));
  const choices = PRODUCTS.filter((p) => !p.mezz && (isLand ? !onIncome(p) : onIncome(p)))
    .map((p) => ({ p, q: quoteOf(p.id) }))
    .sort((a, b) => (b.q.principal > 0 ? 1 : 0) - (a.q.principal > 0 ? 1 : 0) || a.q.allInPct - b.q.allInPct)
    .map((x) => x.p);
  // two loans of one length from one lender: what tells them apart is how fast they are paid down
  const twin = (p: (typeof choices)[number]) => choices.some((o) => o !== p && o.lender === p.lender && loanTerm(o) === loanTerm(p) && o.amortYears !== p.amortYears);
  const rec = resolveRec(parcels, game, bbl);
  const ip = rec ? inPlace(rec, game, bbl, offerPrice) : null;
  const goingInPct = offerPrice > 0 ? ((ip?.noi ?? 0) / offerPrice) * 100 : 0;
  const cheapest = choices.map((p) => quoteOf(p.id)).filter((q) => q.principal > 0).sort((a, b) => a.allInPct - b.allInPct)[0];
  const allNegLev = !!cheapest && goingInPct > 0 && cheapest.allInPct > goingInPct;
  const picked = (() => {
    // the same rule the cash-to-close bar and Within reach read (afford.ts)
    if (product === null) return pickBuyProduct(game, parcels, bbl, offerPrice);
    if (product === "cash" || quoteOf(product).principal > 0) return product;
    return choices.find((p) => quoteOf(p.id).principal > 0)?.id ?? "cash";
  })();
  const why = product === null ? whyThisLoan(game, parcels, bbl, offerPrice) : null;
  // (it opened on the whole loan, over the limit of the fund that was buying, with Close switched off)
  const full = quoteOf(picked).principal, room = fundLoanRoom(game, parcels, bbl, offerPrice);
  const lev = levSet ?? loanWithin(full, room);
  const { max, selected, prodDef, annualDs, annualDsAm, ioToBalloon, pending, closeProduct, closeLev } = select(picked, lev);
  const { principal, equity } = selected;
  const split = fundSplitOf(game, parcels, bbl, offerPrice);
  const postedDeposit = !off && game.talks?.[bbl]?.agreed ? (game.talks[bbl].deposit ?? 0) : 0;
  const fundPosted = postedDeposit > 0 ? (game.talks?.[bbl]?.fundDeposit ?? 0) : 0;
  const fundPurse = (game.fund?.cash ?? 0) + (game.fund?.uncalled ?? 0);
  const { short, sponsorDue, fundShort } =
    purchaseFunding(selected, postedDeposit, split, spendable(game, parcels).total, fundPurse, game.cash, fundPosted);
  const noi = ip?.noi ?? 0;
  const dscrAm = annualDsAm > 0 ? noi / annualDsAm : null;
  const dscrNow = annualDs > 0 ? noi / annualDs : null;
  const dscrIo = prodDef && prodDef.ioM > 0 && !ioToBalloon ? dscrNow : null;
  // months the leases in place have given away in your first year, from the month after closing (this month's rent is the seller's): the NOI
  // above counts them as paid, the lender's first year will not (engine-rs credit.rs first_year_noi)
  const free12 = ip?.h ? Math.max(0, remainingAbatement(ip.h, game.month + 1) - remainingAbatement(ip.h, game.month + 13)) : 0;
  const dy = principal > 0 ? (noi / principal) * 100 : 0;
  // the part of your cheque the credit line pays is borrowed too (a deal you share with the fund: that is your side's, not the deal's)
  const lineInt = lineInterestYr(game, parcels, sponsorDue, split);
  const cf = noi - annualDs - lineInt;
  const cov = prodDef ? covenantTest(prodDef, selected, game.month, noi) : null;
  const coc = equity > 0 ? (cf / equity) * 100 : 0;
  const negLev = principal > 0 && goingInPct < selected.ratePct;
  const builtInc = !!rec && rec.class !== "land" && rec.bldgArea > 0;
  const limit = loanLimitLine(prodDef, max, offerPrice);
  const noLoan = max.principal > 0 ? null : noLoanLine(prodDef, max, rec);
  const lines = closingLines(selected, offerPrice, postedDeposit);
  // the closing itself, run on a copy (closingcheck.rs): whatever it would refuse is said here, not after the press
  const check = useClosingCheck(game, parcels, off ? "buyOffMarket" : "closeDeal", pending ? null : [bbl, closeProduct, closeLev]);
  const refused = pending ? null : fundRefusal(game, parcels, bbl, offerPrice, equity, principal) ?? (short > 0 ? null : check.err);
  // a loan of 4% of the price is no way to buy it: with the declined, not among the rows to choose from
  const real = (id: string) => quoteOf(id).principal > SMALL_LOAN * offerPrice;
  const none = choices.filter((p) => quoteOf(p.id).principal <= 0).length, small = choices.filter((p) => !real(p.id)).length - none;
  // the covenant and when it is tested: beside the cash flow when this loan would fail it
  const fails = !!cov && cov.at < cov.min;
  const tests = <>
                {principal > 0 && <tr><td>DSCR covenant</td><td className={"n" + (cov && cov.at < cov.min ? " pf-bad" : "")}>{cov ? `min ${cov.min.toFixed(2)}x` : "None"}</td></tr>}
                {cov && <tr><td>First test</td><td className={"n" + (cov.at < cov.min ? " pf-bad" : "")}>{monthLabel(cov.firstM)}{cov.at < cov.min ? ` at ${fixed(cov.at, 2)}x` : ""}</td></tr>}
                {cov && <tr><td>Tested</td><td className="n">{cov.every}</td></tr>}
                {principal > 0 && <tr><td><Gloss term="debt yield">Debt yield</Gloss></td><td className={"n" + (dy < 8 ? " pf-warn" : "")}>{fixed(dy, 1)}%</td></tr>}
                {principal > 0 && prodDef && <tr><td>Rate <WhyButton id={loanWhy(game, prodDef.lender)} lead={loanLead(game, prodDef.lender, selected.ratePct)} /></td><td className={"n" + (negLev ? " pf-bad" : "")}>{selected.ratePct.toFixed(2)}%</td></tr>}
  </>;
  return (
    <div className="pf-fin" aria-busy={pending}>
      <table className="tb tb-pick" role="radiogroup" aria-label="Lender">
        <thead><tr><th>Lender</th><th>Terms</th><th className="n">Rate</th><th className="n"><Gloss term="all-in rate">All-in</Gloss></th><th className="n">Max, % of price</th></tr></thead>
        <tbody>
          {choices.filter((p) => showAll || real(p.id) || p.id === picked)
            .sort((a, b) => Number(quoteOf(b.id).principal > 0) - Number(quoteOf(a.id).principal > 0) || quoteOf(a.id).allInPct - quoteOf(b.id).allInPct).map((p) => {
            const q = quoteOf(p.id);
            const desk = lenderByName(game, p.lender);
            const sp = desk ? stayingPower(game, desk) : null;
            const no = refusalReason(q, rec);
            return (
              <tr key={p.id} className={picked === p.id ? "on" : ""} aria-disabled={!!no} onClick={() => { if (!no) setProduct(p.id); }}>
                <td><label><input type="radio" name={`lender-${bbl}`} checked={picked === p.id} disabled={!!no} onChange={() => setProduct(p.id)} /><Mark kind="lender" name={p.lender} />{p.lender}
                  {sp && sp.word !== "solid" && !no && <span className={sp.word === "at risk" ? "pf-bad" : "pf-warn"}>{sp.word}</span>}</label></td>
                <td>{loanTerm(p)}{twin(p) && <div className="pf-dim">{p.amortYears} yr amort</div>}</td>
                {no ? <td className="n" colSpan={3}>{no}</td> : <><td className="n">{q.ratePct.toFixed(2)}%</td><td className="n">{q.allInPct.toFixed(2)}%</td><td className="n">{Math.round((100 * q.principal) / Math.max(1, offerPrice))}%</td></>}
              </tr>
            );
          })}
          <tr className={picked === "cash" ? "on" : ""} onClick={() => setProduct("cash")}>
            <td colSpan={5}><label><input type="radio" name={`lender-${bbl}`} checked={picked === "cash"} onChange={() => setProduct("cash")} />All cash</label></td>
          </tr>
        </tbody>
      </table>
      {choices.some((p) => !real(p.id)) && (
        <button type="button" className="tb-link tb-more" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : [small > 0 && `Show ${small} under ${SMALL_LOAN * 100}% of the price`, none > 0 && `${small > 0 ? "" : "Show "}${none} declined`].filter(Boolean).join(", ")}
        </button>
      )}
      {max.principal > 0 && (
        <div className="pf-fin-lev">
          <span>Loan</span>
          <input className="pf-range" type="range" min={0} max={1} step={0.02} value={lev} aria-label="Loan size" onChange={(e) => setLev(Number(e.target.value))} />
          <b>{pending ? "Updating" : principal > 0 ? `${usd(principal)}, ${((principal / Math.max(1, offerPrice)) * 100).toFixed(0)}% of price${(selected.appraised ?? 0) > 0 ? `, ${((100 * principal) / selected.appraised!).toFixed(0)}% of the lender's ${usd(selected.appraised!)} appraisal, today` : ""}` : lev === 0 ? "None" : "Below minimum loan"}</b>
        </div>
      )}
      {!pending && noLoan && <div className="pf-buy-small">{noLoan}</div>}
      {!off && !pending && <LoanSince game={game} parcels={parcels} bbl={bbl} picked={picked} lends={(id) => quoteOf(id).principal > 0} />}
      {!pending && principal > 0 && prodDef && <div className="pf-buy-small">{loanWords(prodDef)}, {((100 * selected.pointsFee) / principal).toFixed(2)} points. {selected.allInPct.toFixed(2)}% <Gloss term="all-in rate">all-in</Gloss>{overWords(selected.over)}. {loanFacts(prodDef, selected)} Matures {monthLabel(game.month + prodDef.termM)}. {limit}</div>}
      {!pending && product !== null && picked !== product && <div className="pf-buy-small pf-warn" role="status">{PRODUCTS.find((p) => p.id === product)?.lender ?? "Your lender"} no longer offers this loan. {picked === "cash" ? "All cash" : prodDef?.lender} picked.</div>}
      {!pending && product === null && why && <div className="pf-buy-small">{why}</div>}
      {!pending && allNegLev && <div className="pf-buy-small pf-bad"><Gloss term="negative leverage">Negative leverage</Gloss>: cheapest loan {cheapest!.allInPct.toFixed(2)}% all-in, going-in cap {fixed(goingInPct, 2)}%.{product === null && picked === "cash" ? " All cash selected." : ""}</div>}
      {!pending && (
        <div className="pf-buy-pair">
          <table className="tb">
            <thead><tr><th>{heading}</th><th /></tr></thead>
            <tbody>
              {([["Price", lines.price], ["Closing costs", lines.closing], [selected.capPremium > 0 ? "Loan fees and rate cap" : "Loan fees", lines.loanFees],
                ["Tenant deposits, owed back", -lines.tenantDeposits], ["Loan", -lines.loan], ["Deposit paid", -lines.posted]] as [string, number][])
                .filter(([, v]) => Math.round(v) !== 0).map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{usd(v)}</td></tr>)}
            </tbody>
            <tfoot><tr><td>Due at closing</td><td className="n">{usd(lines.due)}</td></tr></tfoot>
          </table>
          {builtInc && (
            <table className="tb">
              <thead><tr><th>Per year, in-place rent</th><th /></tr></thead>
              <tbody>
                <tr><td>NOI</td><td className="n">{usd(noi)}</td></tr>
                {principal > 0 && <tr><td>Debt service{dscrIo !== null ? <>, <Gloss term="IO" /></> : null}</td><td className="n">{usd(-annualDs)}</td></tr>}
                {lineInt > 0 && <tr><td>Credit line interest</td><td className="n">{usd(-lineInt)}</td></tr>}
                <tr><td>Cash flow</td><td className={"n" + (cf < 0 ? " pf-bad" : "")}>{usd(cf)}</td></tr>
                {dscrIo !== null && <tr><td>Cash flow after <Gloss term="IO" />, from {monthLabel(game.month + prodDef!.ioM)}</td><td className={"n" + (noi < annualDsAm + lineInt ? " pf-bad" : "")}>{usd(noi - annualDsAm - lineInt)}</td></tr>}
                {dscrAm !== null && <tr><td><Gloss term="DSCR" /></td><td className={"n" + (dscrAm < 1 ? " pf-bad" : dscrAm < 1.25 ? " pf-warn" : "")}>{fixed(dscrAm, 2)}x{dscrIo !== null ? `, ${fixed(dscrIo, 2)}x IO` : ""}</td></tr>}
                {free12 > 0 && <tr><td>Free rent, first 12 mo after closing</td><td className="n pf-bad">{usd(-free12)}</td></tr>}
                {free12 > 0 && dscrNow !== null && <tr><td>DSCR, first 12 mo</td><td className={"n" + (noi - free12 < annualDs ? " pf-bad" : "")}>{fixed((noi - free12) / annualDs, 2)}x</td></tr>}
                {fails && tests}
              </tbody>
            </table>
          )}
        </div>
      )}
      {!pending && builtInc && <Fold line id="buy:tests" title={principal > 0 ? "Return and loan tests" : "Return"} summary={`${fixed(coc, 1)}% cash on cash`}>
        <table className="tb"><tbody>
                <tr><td><Gloss term="cash-on-cash">Cash on cash</Gloss></td><td className={"n" + (coc < 0 ? " pf-bad" : "")}>{fixed(coc, 1)}%</td></tr>
                {!fails && tests}
        </tbody></table>
      </Fold>}
      <FundChoice game={game} parcels={parcels} bbl={bbl} price={offerPrice} equity={equity} posted={postedDeposit} fundPosted={fundPosted} />
      {!pending && sponsorDue > 0 && <LocSplitHint need={sponsorDue} game={game} parcels={parcels} after={check.line} />}
      <HistoricBanner brief bbl={bbl} game={game} parcels={parcels} />
      <div className="pf-lever-acts">
        <button type="button" className="btn btn-buy" disabled={pending || short > 0 || !!refused} onClick={() => {
          if (off) useStore.getState().buyOff(bbl, closeProduct as never, closeLev);
          else useStore.getState().closeDeal(bbl, closeProduct, closeLev);
        }}>{off ? "Buy" : "Close"}, {pending ? "updating" : closeWords(game, split, equity, postedDeposit, fundPosted)}</button>
        {!off && <CancelPurchaseButton bbl={bbl} deposit={postedDeposit} />}
      </div>
      {!pending && short > 0 && <div className="pf-buy-small pf-bad">{usd(short)} short.{fundShort > 0 ? " The fund cannot cover its share." : ""}</div>}
      {refused && <div className="pf-buy-small pf-bad">{refused}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- the facts drawer

function BuyDrawer({ bbl, built, game, tab, onTab, onClose }: { bbl: string; built: boolean; game: GameState; tab: "memo" | "history"; onTab: (t: "memo" | "history") => void; onClose: () => void }) {
  useNativeReads();
  const timeline = tab === "history" ? propertyTimeline(game, bbl) : [];
  // Escape closes the drawer and leaves the page, as on a building you own (PropertyFile.tsx). A card on top keeps its own.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || useStore.getState().bizFocus !== null || document.querySelector(".modal-backdrop")) return;
      close.current();
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return overPage(
    <div className="pf-drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pf-drawer" role="dialog" aria-label="Property records">
        <div className="pf-drawer-head">
          <div className="pf-drawer-tabs">
            <button type="button" className={"pf-drawer-tab" + (tab === "memo" ? " on" : "")} onClick={() => onTab("memo")}>Facts</button>
            <button type="button" className={"pf-drawer-tab" + (tab === "history" ? " on" : "")} onClick={() => onTab("history")}>History</button>
          </div>
          <button type="button" className="panel-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="pf-drawer-body">
          {tab === "memo" && <>{built && <PropertyMemo bbl={bbl} />}<ParcelPanel embedded tab="summary" memo={built} /></>}
          {tab === "history" && <>
            <AssetHistory bbl={bbl} />
            <div className="mini-list">
              {timeline.length === 0 && <div className="hint">No transactions on record.</div>}
              {timeline.map((event, i) => {
                const row = describePropertyEvent(event);
                return <div className="mini-row" key={`${event.m}:${event.kind}:${i}`}><span><strong>{row.title}</strong><span className="dim"> · {row.detail}</span></span><span className="mono dim">{row.when}</span></div>;
              })}
            </div>
          </>}
        </div>
      </aside>
    </div>,
  );
}
