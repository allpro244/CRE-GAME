/**
 * THE BUYING FILE: what opens for a building or a lot you do not own
 * (owner, 2026-12-03). The property file's mirror for the other side of the
 * table. Houses keep the classic page.
 *
 * One screen, built around the price:
 *   - six answers across the top: price, income, how full, rent against
 *     market, cap rate, and who is selling (land: price, land $/sf, zoning,
 *     seller). Income and occupancy say whether they are the seller's
 *     disclosed roll ("Known") or the market model ("Estimate"); disclosure
 *     is per building, so the tag is a yes or a no, never a meter;
 *   - the price line: the appraisal band,
 *     the ask, the talks so far, and your price as a handle to drag. Under
 *     it what the price buys: going-in cap, stabilised yield, cash to close,
 *     and whether you can pay it;
 *   - three futures at your price (hold it as it is, re-let it, rebuild),
 *     the "why this price" waterfall from the appraisal's own bridge, and a
 *     scatter of this building against the ones you own;
 *   - beside it the steps (look, offer, under contract, close) with the one
 *     thing to do now, and the money once a price is agreed: the capital
 *     stack as a bar, the lenders as chips, leverage as a dial.
 *
 * No 3D (owner, 2026-12-03). No IRR: the engine does not compute one for a
 * building you do not own, so the page does not invent one.
 *
 * Display only. Every figure is the engine's, every action the store's (the
 * same ones AcquireDesk.tsx and ParcelDesk.tsx call), so nothing here can
 * disagree with another screen. The seller's reserve in a blind conversation
 * is never shown in any form (types.ts Approach.reserve).
 */
import { nativeReadsVersion } from "@/iface/runtime";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useStore } from "@/state/store";
import { useHeldGame } from "@/ui/heldGame";
import type { GameState, BuiltClass, Approach, Talks } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import type { ParcelTable, ParcelRecord } from "@/data/types";
import { resolveRec, marketValueBridge, capRateFor, inPlace, appraise, ownedHoldingValue, ownedHoldingNoiYr } from "@/iface/gen/value";
import type { ValueBridge } from "@/shared/types/engine/value";
import { takeoverEquityNeed } from "@/iface/gen/dev";
import { farMaxFor } from "@/iface/gen/proforma";
import { landSaleComps } from "./comps";
import { LandComps } from "./LandComps";
import { gradeOf, ownerOf } from "@/iface/gen/rivals";
import { FirmLink } from "@/ui/FirmLink";
import { sellerOf, sellerText, lastMonthOf, approachLive, approachLastM, settleRead } from "@/iface/gen/acquire";
import { DEPOSIT_PCT } from "@/shared/acquire";
type SettleRead = ReturnType<typeof settleRead>;
import { negId } from "@/shared/negotiation";
import { streetView } from "@/iface/gen/firmDeals";
import { situationCard } from "@/iface/gen/holderFloor";
import { ownerAt } from "@/iface/gen/ownership";
import { coldOnDeed, coldRefuseMsg, holderOf } from "@/iface/gen/owners";
import { assemblagePressure, buyQuote } from "@/iface/gen/actions";
import { deskAdvice, onIncome } from "@/iface/gen/debt";
import { PRODUCTS, STAB_LTV } from "@/shared/debt";
import { stayingPower, lenderByName } from "@/iface/gen/lenders";
import { spendable, locDrawFor } from "@/iface/gen/credit";
import { cashToClose, closeShort, closeShortLine, pickBuyProduct } from "@/ui/afford";
import { fundSplitOf } from "@/iface/gen/fund";
import { lookingFor } from "@/iface/gen/streetRolls";
import { useVacantSf, marketRentFor, renewalIntent, minLettableSf } from "@/iface/gen/leasing";
import { useRentableSf, flatsRollPsf, flatsMarkPsf, landRead } from "@/iface/gen/value";
import { schemeLabel } from "@/ui/panels/SiteFinder";
import { dominantUse } from "@/iface/gen/mix";
import { landmarkHardship } from "@/iface/gen/zoning";
import { districtLabel, isMixedUse, mixName, uses as usesOf } from "@/iface/gen/mix";
import { describePropertyEvent, propertyTimeline } from "@/iface/gen/history";
import { usd, sf } from "@/ui/format";
import { blindBidPrice, parsePriceInput, nicePriceStep } from "@/ui/priceBounds";
import { openViewOn } from "@/ui/deskView";
import { FundSplit } from "@/ui/panels/FundSplit";
import { WhyButton } from "@/ui/WhyChain";
import { loanWhy, loanLead } from "@/ui/whyLinks";
import { annualPayment, ltvCeilingWord, LocSplitHint, useLabel } from "@/ui/panels/shared";
import { bridgeLine, priceVerdict } from "@/ui/panels/ValueBridge";
import { DisclosedRoll } from "@/ui/panels/AcquireDesk";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { PropertyMemo } from "@/ui/panels/PropertyOverview";
import { ParcelPanel } from "@/ui/panels/ParcelDesk";
import { AssetHistory } from "@/ui/panels/PropertyDesks";
import { Vital } from "./PropertyFile";
import { SiteCtx, useSiteSel, SiteStage, SiteLensCtl } from "./Site";
import "./file.css";
import { useNativeReads } from "@/state/nativeReads";

const pc = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
const signedPc = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`;
const usdSigned = (x: number) => `${x >= 0 ? "+" : "−"}${usd(Math.abs(x))}`;

// ---------------------------------------------------------------- the state

/** Where this deed stands with you: the one thing the steps rail and the card follow. */
type Phase =
  | { k: "cold"; msg: string }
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
    if (cold) return { k: "cold", msg: coldRefuseMsg(cold) };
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
    // the door's own clock when the refusal recorded one (approachOwner reads the same two numbers)
    const reopenM = Math.max(appr.q + 6, appr.coldUntilM !== undefined ? appr.coldUntilM : 0);
    return { k: "refused", a: appr, reopenM };
  }
  return { k: "unlisted" };
}

const STEP_OF: Record<Phase["k"], number> = {
  checking: 1, cold: 0, listed: 1, talks: 1, contract: 2, named: 1, blind: 1, blindCold: 0, refused: 0, unlisted: 0,
};
const STEPS = ["Look", "Offer", "Under contract", "Close"];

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
  return (
    <SiteCtx.Provider value={siteSel}>
      <div className="pf pf-buy">
        <BuyHeader rec={rec} bbl={bbl} game={game} phase={phase} listed={!!listing} onDrawer={setDrawer} />
        {built && <LandmarkBanner bbl={bbl} game={game} parcels={parcels} />}
        <BuyBody key={bbl} rec={rec} bbl={bbl} game={game} parcels={parcels} built={built} phase={phase}
          adjacency={adjacency} />
        {drawer && <BuyDrawer bbl={bbl} built={built} game={game} tab={drawer} onTab={setDrawer} onClose={() => setDrawer(null)} />}
      </div>
    </SiteCtx.Provider>
  );
}

function BuyHeader({ rec, bbl, game, phase, listed, onDrawer }: {
  rec: ParcelRecord; bbl: string; game: GameState; phase: Phase; listed: boolean; onDrawer: (t: "memo" | "history") => void;
}) {
  useNativeReads();
  const watching = !!game.watch?.includes(bbl);
  const year = START_YEAR + Math.floor(game.month / 12);
  const facts: string[] = [];
  if (rec.class !== "land" && rec.bldgArea > 0) {
    facts.push(isMixedUse(rec) ? mixName(rec) : useLabel(rec));
    facts.push(`${rec.floors} floor${rec.floors === 1 ? "" : "s"}`, `${sf(rec.bldgArea)} gross`, year > rec.yearBuilt ? `built ${rec.yearBuilt} (${year - rec.yearBuilt} yrs)` : `built ${rec.yearBuilt}`);
  } else facts.push("Vacant land", `${sf(rec.lotArea)} lot`);
  facts.push(`${districtLabel(rec)} · ${rec.zoneDist}`);
  const listing = game.listings.find((l) => l.bbl === bbl);
  return (
    <div className="pf-id">
      <div className="pf-id-facts">
        {phase.k === "contract" ? <span className="pf-chip pf-chip-work">Under contract · {usd(phase.t.agreedPrice ?? phase.t.theirPrice)}</span>
          : listed && listing ? <span className="pf-chip pf-chip-sale">Listed · {usd(listing.ask)}</span>
          : <span className="pf-chip">Not on the market</span>}
        {listing?.distress && <span className="pf-chip pf-chip-bad">Distressed seller</span>}
        {game.landmarks?.[bbl] !== undefined && <span className="pf-chip pf-chip-bad">Landmark · cannot come down</span>}
        {game.landmarkCalendar?.[bbl] && game.landmarks?.[bbl] === undefined && <span className="pf-chip pf-chip-bad">Up for landmarking</span>}
        {facts.map((x, i) => <span key={i} className="pf-fact">{x}</span>)}
      </div>
      <div className="pf-id-btns">
        <button type="button" className={"btn btn-sm" + (watching ? " btn-on" : "")} title="Alert when listed; news filed under Your book."
          onClick={() => useStore.getState().toggleWatch(bbl)}>{watching ? "★ Watching" : "☆ Watch"}</button>
        <button type="button" className="btn btn-sm" title="The memo, the facts and the neighbours" onClick={() => onDrawer("memo")}>Facts</button>
        <button type="button" className="btn btn-sm" title="Every sale, lease and loan on this deed" onClick={() => onDrawer("history")}>History</button>
        <button type="button" className="btn btn-sm" title="Show it on the map" onClick={() => useStore.getState().focus(bbl, true)}>⌖ Map</button>
      </div>
    </div>
  );
}

/**
 * A LANDMARK SAYS SO BEFORE YOU BUY IT (owner, 2026-12-12: "it's easy to miss
 * that you're buying something you can't tear down"). A chip among the facts
 * was all a designated building showed, so the buyer learned it at the
 * demolish button. This sits under the header in the alarm colour, says what
 * the designation takes away, and states the only way out — hardship relief,
 * the law's test (zoning.ts landmarkHardship) — with its bar on today's roll.
 * No verdict: what the building earns for a buyer depends on the price and the
 * reassessment after the sale, and the card beside it shows the income.
 * A building the commission has calendared says when it votes.
 */
function LandmarkBanner({ bbl, game, parcels }: { bbl: string; game: GameState; parcels: ParcelTable }) {
  useNativeReads();
  const designated = game.landmarks?.[bbl] !== undefined;
  const cal = game.landmarkCalendar?.[bbl];
  if (!designated && !cal) return null;
  const hq = landmarkHardship(game, parcels, bbl);
  return (
    <div className="pf-landmark-warn" role="alert">
      <div className="pf-landmark-h">
        {designated ? "Landmark: you cannot tear this building down" : `Up for landmarking: the commission votes ${monthLabel(cal!.voteM)}`}
      </div>
      <div className="pf-landmark-t">
        {designated
          ? "You would be buying the building that stands, for good. No demolition, no bigger building on the lot, and no folding it into a larger site. It lets about 7% over the market."
          : "Nothing on it may come down before the vote. Uncontested, it will be designated: no demolition, no bigger building, no assemblage, ever."}
        {hq && <>{" "}{designated ? "The only way out is hardship relief" : "The owner may contest on hardship"}: the commission grants it only when the building earns under 6% of its assessed value, about {usd(hq.needed)} a year on today's roll (it is reassessed once you own it). Counsel costs about {usd(hq.counsel)}.</>}
      </div>
    </div>
  );
}

/** One line at the button: the same warning where the money is committed. */
function LandmarkAtButton({ bbl, game }: { bbl: string; game: GameState }) {
  const designated = game.landmarks?.[bbl] !== undefined;
  if (!designated && !game.landmarkCalendar?.[bbl]) return null;
  return <div className="pf-landmark-line">{designated ? "This is a landmark: it can never be torn down or enlarged." : "This building is up for landmarking: if designated, it can never be torn down."}</div>;
}

/** The price the page reads at: the number on the table, else the appraisal's centre. */
function anchorOf(phase: Phase, listingAsk: number | undefined, apMidV: number): number {
  if (phase.k === "contract") return phase.t.agreedPrice ?? phase.t.theirPrice;
  if (phase.k === "named") return phase.a.ask!;
  if (listingAsk !== undefined) return listingAsk;
  return apMidV;
}

/** WHO OWNS IT, CLICKABLE (owner, 2026-12-07): a firm opens its page; a private owner, who has none, opens the Seller lever here. */
const SellerOpen = createContext<() => void>(() => {});
type BuyLeverKey = "seller" | "roll" | null;

function OwnerName({ seller, game, bbl }: { seller: Seller; game: GameState; bbl: string }) {
  useNativeReads();
  const openSeller = useContext(SellerOpen);
  const firm = ownerOf(game, bbl);
  if (firm && firm.failedM === undefined) {
    return <button type="button" className="pf-owner-link" title={`Open ${firm.name}'s page`}
      onClick={(e) => { e.stopPropagation(); useStore.getState().openFirm(firm.id); }}>{seller.name}</button>;
  }
  return <button type="button" className="pf-owner-link" title="Who they are, what they own, and how they sell"
    onClick={(e) => { e.stopPropagation(); openSeller(); }}>{seller.name}</button>;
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
  const ap = { ...appraise(bbl, value), pending: memo.appraisalPending };
  const anchor = anchorOf(phase, listing?.ask, ap.mid);
  const grade = gradeOf(game, rec);
  const br = useMemo(() => (built ? marketValueBridge(game, rec, bbl, grade, parcels) : null), [nativeReadsVersion(), game, rec, bbl, grade, parcels, built]);
  const seller = sellerOf(game, parcels, bbl);
  const [lever, setLever] = useState<BuyLeverKey>(null);
  const openSeller = useCallback(() => {
    setLever("seller");
    requestAnimationFrame(() => document.querySelector(".pf-buy-levers")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }, []);

  // YOUR PRICE. One number for the whole page: the handle, the futures, the
  // scatter and the offer button all read it. It follows the conversation:
  // each time a round lands it starts from what you last said.
  const talks = phase.k === "talks" ? phase.t : null;
  const settle = useMemo(() => (listing && phase.k !== "contract" ? settleRead(game, parcels, bbl) : null), [nativeReadsVersion(), game, parcels, bbl, listing, phase.k]);
  const blindMode = phase.k === "blind";
  const namedMode = phase.k === "named";
  const start = talks ? Math.round(talks.yourPrice)
    : blindMode ? Math.round(ap.mid / 1000) * 1000
    // AT THE ASK (playtest 2026-12-07: it opened at the ask less 6%, or 12% for
    // a distressed seller — numbers no model chose — while every seller in town
    // countered at full ask). Where the seller is read to settle is the tick on
    // the line (acquire.ts settleRead); the price is yours to move.
    : namedMode ? Math.round(anchor)
    : listing ? Math.round(listing.ask)
    : Math.round(anchor);
  const [bid, setBid] = useState<number | null>(null);
  const syncKey = `${phase.k}:${talks ? `${talks.round}:${talks.yourPrice}` : ""}`;
  const [synced, setSynced] = useState(syncKey);
  if (syncKey !== synced) { setSynced(syncKey); setBid(null); }
  // the conversation so far, as the engine records it (negotiation.ts)
  const neg = game.negs?.[negId(bbl, { k: "player" })];
  const trail = talks && neg ? neg.offers.map((o) => ({ by: o.by, price: o.price })) : [];
  // THE HANDLE'S REACH, by the conversation it is in:
  //  - a listing: around the ask (priceBounds' rule: an offer lives around the ask);
  //  - a named ask: the one counter, 70-98% of it (counterOffMarket's range);
  //  - blind: 0.5x to 4x the appraisal, the same for every parcel, so where it
  //    stops says nothing about where this owner is.
  const range = blindMode ? { lo: blindBidPrice(ap.mid * 0.5), hi: blindBidPrice(ap.mid * 4) }
    : namedMode ? { lo: anchor * 0.7, hi: anchor * 0.98 }
    : phase.k === "contract" ? { lo: anchor, hi: anchor }
    : { lo: Math.min(anchor * 0.6, ap.lo * 0.9), hi: Math.max(anchor * 1.12, ap.hi * 1.05) };
  const step = blindMode ? 1000 : nicePriceStep(anchor);
  const priceReady = phase.k === "contract" || (range.hi > range.lo && ap.mid > 0 && !(blindMode && ap.pending));
  const px = phase.k === "contract" ? anchor : Math.max(range.lo, Math.min(range.hi, bid ?? start));

  const ip = useMemo(() => inPlace(rec, game, bbl, px), [nativeReadsVersion(), rec, game, bbl, px]);
  const mktCap = built ? capRateFor(rec, game.econ, ip.h?.condition ?? grade, ip.h?.condIdx) : 0;

  return (
    <SellerOpen.Provider value={openSeller}>
      {built ? <BuiltTiles memo={memo} ip={ip} px={px} mktCap={mktCap} seller={seller} anchor={anchor} phase={phase} listingAsk={listing?.ask} ap={ap} rec={rec} />
        : <LandTiles rec={rec} anchor={anchor} phase={phase} listingAsk={listing?.ask} ap={ap} seller={seller} />}
      <div className="pf-main">
        <div className="pf-stage pf-buy-stage">
          <div className="pf-stage-bar"><span className="pf-stage-t">The price</span>
            <span className="pf-dim pf-buy-hint">{phase.k === "contract" ? "Agreed. Fund it on the right." : blindMode ? "Drag to set your bid. Their number is not shown." : "Drag the handle to set your price."}</span>
          </div>
          {priceReady ? <PriceLine
            lo={range.lo} hi={range.hi} step={step} value={px} onChange={setBid} locked={phase.k === "contract" || phase.k === "checking" || phase.k === "cold" || phase.k === "refused" || phase.k === "blindCold"}
            ap={ap}
            ask={listing ? listing.ask : namedMode ? anchor : null}
            their={talks ? talks.theirPrice : null} trail={trail} loanBasis={listing?.loanBasis} settle={settle}
            blind={blindMode} lastBid={blindMode ? phase.a.lastBid : undefined}
          /> : <div className="pf-dim" role="status">Loading appraisal…</div>}
          {priceReady && <Readout game={game} parcels={parcels} rec={rec} built={built} px={px} ip={ip} mktCap={mktCap} />}
          {built && <Futures rec={rec} game={game} px={px} ip={ip} />}
          {!built && <LandComps game={game} parcels={parcels} bbl={bbl} />}
          {built && br && <Waterfall br={br} px={px} />}
          {built && <Scatter game={game} parcels={parcels} rec={rec} px={px} noi={ip.noi} />}
          {!built && (
            <div className="pf-buy-site">
              <div className="pf-stage-bar"><span className="pf-stage-t">The block</span><SiteLensCtl /></div>
              <SiteStage bbl={bbl} game={game} parcels={parcels} mine={false} />
            </div>
          )}
        </div>
        <div className="pf-side-col">
          <StepsCard bbl={bbl} game={game} parcels={parcels} rec={rec} built={built} phase={phase} px={px} anchor={anchor}
            listing={listing} seller={seller} adjacency={adjacency} ip={ip} ap={ap} lever={lever} setLever={setLever} />
        </div>
      </div>
    </SellerOpen.Provider>
  );
}

// ---------------------------------------------------------------- six answers

type Ap = { lo: number; mid: number; hi: number; pending: boolean };
type Seller = ReturnType<typeof sellerOf>;

function PriceTile({ phase, listingAsk, ap, anchor }: { phase: Phase; listingAsk?: number; ap: Ap; anchor: number }) {
  const k = phase.k === "contract" ? "agreed" : listingAsk !== undefined ? "ask" : phase.k === "named" ? "owner's ask" : "appraisal · not for sale";
  const v = usd(anchor);
  const vs = anchor / Math.max(1, ap.mid) - 1;
  return (
    <Vital q="What does it cost?" k={k} v={v}
      sub={listingAsk !== undefined || phase.k === "named" || phase.k === "contract"
        ? <>{signedPc(vs)} vs appraisal {usd(ap.lo)}–{usd(ap.hi)}</>
        : <>Nobody has named a price · band {usd(ap.lo)}–{usd(ap.hi)}</>}
      title="The number on the table, against the appraisal band (an opinion with a range, not the true number)." />
  );
}

function Tag({ known }: { known: boolean }) {
  return <span className={"pf-tag" + (known ? " pf-tag-known" : "")} title={known
    ? "The seller has disclosed the rent roll: this is the building's own income."
    : "Nothing disclosed: the market model's read for a building like this."}>{known ? "Known" : "Estimate"}</span>;
}

function SellerTile({ seller, game, bbl }: { seller: Seller; game: GameState; bbl: string }) {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const o = ownerAt(game, parcels, bbl);
  const prof = sellerText(seller.kind);
  return (
    <Vital q="Who is selling?" k={prof.label} v={<span className="pf-buy-seller"><OwnerName seller={seller} game={game} bbl={bbl} /></span>}
      sub={o && !o.publicOwner ? <>{o.book.length} propert{o.book.length === 1 ? "y" : "ies"} · <span className={o.income.net < 0 ? "pf-warn" : ""}>{usd(o.income.net)}/yr after debt</span></> : prof.blurb}
      bad={!!o && (o.stressed || o.failedM !== undefined)} title={prof.blurb} />
  );
}

function BuiltTiles({ memo, ip, px, mktCap, seller, anchor, phase, listingAsk, ap, rec }: {
  memo: ReturnType<typeof readMemo>; ip: ReturnType<typeof inPlace>; px: number; mktCap: number; seller: Seller;
  anchor: number; phase: Phase; listingAsk?: number; ap: Ap; rec: ParcelRecord;
}) {
  useNativeReads();
  const game = useHeldGame(memo.bbl);
  const known = memo.disclosed;
  const rentVs = memo.inPlaceRent !== null && memo.marketOnLet ? memo.inPlaceRent / memo.marketOnLet - 1 : null;
  const capAt = px > 0 && ip.noi > 0 ? ip.noi / px : 0;
  const parcels = useStore((s) => s.parcels);
  // THE COMMERCIAL ROLL AND THE FLATS, APART (playtest M6). One blended
  // "+3% vs market" hid a grocer 26% over market inside a block of flats
  // at market. Each against its own market, effective (marketRentFor).
  const roll = memo.roll;
  const split = useMemo(() => {
    if (!roll || !parcels) return null;
    let sfC = 0, rentC = 0, mktC = 0;
    for (const t of roll.tenants ?? []) {
      sfC += t.sf; rentC += t.sf * t.rentPsf;
      mktC += t.sf * marketRentFor(game.econ, rec, roll, (t.use ?? dominantUse(rec)) as BuiltClass, "effective");
    }
    const resLet = useRentableSf(rec, "multifamily") * (roll.occ ?? 0);
    const flats = resLet > 0 ? flatsRollPsf(rec, game.econ, roll) / Math.max(0.01, flatsMarkPsf(rec, game.econ, roll)) - 1 : null;
    return { comm: sfC > 0 && mktC > 0 ? rentC / mktC - 1 : null, flats };
  }, [nativeReadsVersion(), roll, parcels, game.econ, rec]);
  // A LEASE WORTH MORE THAN A TENTH OF THE RENT THAT ENDS WITHIN THREE
  // MONTHS (playtest M6): the buyer is buying that renewal. Its odds are the
  // owned file's own (renewalIntent), read on the seller's disclosed roll.
  const ending = useMemo(() => {
    if (!roll || !parcels || !memo.disclosed) return [];
    const total = (roll.tenants ?? []).reduce((a, t) => a + t.sf * t.rentPsf, 0);
    if (!(total > 0)) return [];
    return (roll.tenants ?? [])
      .filter((t) => t.sf * t.rentPsf > 0.1 * total && t.endM - game.month <= 3 && t.endM >= game.month)
      .map((t) => {
        const use = (t.use ?? dominantUse(rec)) as BuiltClass;
        const mk = marketRentFor(game.econ, rec, roll, use, "effective");
        return { t, share: t.sf * t.rentPsf / total, vs: mk > 0 ? t.rentPsf / mk - 1 : null, p: renewalIntent(game, rec, roll, t, parcels).p };
      });
  }, [nativeReadsVersion(), roll, parcels, memo.disclosed, game, rec]);
  return (
    <div className="pf-vitals">
      <PriceTile phase={phase} listingAsk={listingAsk} ap={ap} anchor={anchor} />
      <Vital q="What does it earn?" k={<>NOI / yr <Tag known={known} /></>} v={usd(ip.noi)} bad={ip.noi < 0}
        sub={rec.bldgArea > 0 ? `$${(ip.noi / rec.bldgArea).toFixed(2)}/sf, after the tax a buyer at your price pays` : undefined} />
      <Vital q="How full is it?" k={<>occupied <Tag known={known} /></>} v={pc(memo.occ, 0)} bad={memo.occ < 0.75}
        sub={memo.waltYrs !== null ? `${memo.waltYrs.toFixed(1)} yrs of leases left on average` : known ? "No commercial leases" : "The corner's typical fill"}>
        <div className="pf-buy-fill" aria-hidden><div style={{ width: pc(Math.max(0, Math.min(1, memo.occ)), 0) }} /></div>
      </Vital>
      <Vital q="Rent against market?" k={rentVs === null ? "nothing let to compare" : Math.abs(rentVs) < 0.005 ? "market" : rentVs > 0 ? "above market" : "below market"}
        v={rentVs === null ? "—" : Math.abs(rentVs) < 0.005 ? "at" : signedPc(rentVs, 0)}
        sub={<>
          {split && split.comm !== null && split.flats !== null
            ? `leases ${signedPc(split.comm, 0)} · flats ${signedPc(split.flats, 0)}, each against its market, effective`
            : memo.inPlaceRent !== null && memo.marketOnLet !== null
              ? `$${memo.inPlaceRent.toFixed(2)} paid · $${memo.marketOnLet.toFixed(2)} market, effective /sf`
              : `market, effective $${memo.marketRent.toFixed(2)}/sf`}
          {ending.map((e) => (
            <span key={e.t.name} className="pf-buy-chip pf-bad" title={`Renewal odds are the owned file's own (renewalIntent) on the seller's disclosed roll.`}>
              {e.t.name}: {Math.round(e.share * 100)}% of the rent, ends {e.t.endM === game.month ? "this month" : monthLabel(e.t.endM)}{e.vs !== null ? `, ${signedPc(e.vs, 0)} vs market` : ""} · {Math.round(e.p * 100)}% to renew
            </span>
          ))}
        </>}
        bad={rentVs !== null && rentVs > 0.1 || ending.length > 0}
        title="Rent paid on the let feet against what the same feet let for today (effective: net of free rent and fit-out). Above market is income at risk at renewal; below is upside." />
      <Vital q="What does it yield?" k="going-in cap at your price" v={capAt > 0 ? pc(capAt) : px > 0 ? "no income" : "—"} bad={capAt > 0 && capAt * 100 < mktCap - 1}
        sub={`market ${mktCap.toFixed(2)}% for this building`}
        title={`In-place NOI over your price. ${game.econ ? "The market figure is this building's own cap (class, location, condition, spec)." : ""}`} />
      <SellerTile seller={seller} game={game} bbl={memo.bbl} />
    </div>
  );
}

function LandTiles({ rec, anchor, phase, listingAsk, ap, seller }: {
  rec: ParcelRecord; anchor: number; phase: Phase; listingAsk?: number; ap: Ap; seller: Seller;
}) {
  useNativeReads();
  const game = useHeldGame(rec.bbl);
  const far = farMaxFor(rec);
  const at = anchor / Math.max(1, rec.lotArea);
  const parcels = useStore((s) => s.parcels);
  const near = useMemo(() => (parcels ? landSaleComps(game, parcels, rec.bbl, 1)[0] : undefined), [nativeReadsVersion(), game.month, game.comps?.length, rec.bbl, parcels]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="pf-vitals pf-vitals-4">
      <PriceTile phase={phase} listingAsk={listingAsk} ap={ap} anchor={anchor} />
      <Vital q="What have lots sold for?" k={near ? `nearest sale, ${monthLabel(near.soldM)}` : "nearest lot sale"} v={near ? `$${near.psf.toFixed(0)}/sf` : "—"}
        sub={`${listingAsk !== undefined || phase.k === "named" ? `asking $${at.toFixed(0)}/sf · ` : ""}${near ? `${near.address}, ${near.km < 1 ? `${Math.round(near.km * 1000)} m` : `${near.km.toFixed(1)} km`} away` : "no lot near here sold lately"}`}
        title="What was actually paid a foot of lot at the nearest recent sale. The rest are under the price line." />
      {(() => {
        // THE SITES VERDICT ON THE LOT'S OWN FILE (playtest I3): the same
        // land residual the Sites table reads (landRead), against this price.
        const read = landRead(rec, game.econ);
        const pay = Math.max(0, read.builder) * rec.lotArea;
        const ratio = anchor > 0 ? pay / anchor : 0;
        return (
          <Vital q="What may go here?" k={`zoning ${rec.zoneDist} · FAR ${far.toFixed(1)}`} v={pay > 0 ? `${ratio.toFixed(2)}×` : "doesn't pencil"}
            bad={pay <= 0 || ratio < 0.8}
            sub={<>{sf(Math.round(far * rec.lotArea))} on a {sf(rec.lotArea)} lot · {pay > 0
              ? <>a builder can pay {usd(pay)}{read.scheme ? ` for ${schemeLabel(read.scheme.use, read.scheme.floors)}` : ""}, {ratio >= 1 ? "at or over" : "under"} this price</>
              : "no scheme pays for the dirt at today's rents"}</>}
            title="What a builder can pay for this dirt and still earn the developer margin (the land residual, the same figure as Market › Land › Sites), over the price above. At 1.0× or more a scheme clears its hurdle at this price." />
        );
      })()}
      <SellerTile seller={seller} game={game} bbl={rec.bbl} />
    </div>
  );
}

// ---------------------------------------------------------------- the price line

const W = 640, H = 128, PADX = 22, AXIS_Y = 70;

function PriceLine({ lo, hi, step, value, onChange, locked, ap, ask, their, trail, loanBasis, blind, lastBid, settle }: {
  lo: number; hi: number; step: number; value: number; onChange: (v: number) => void; locked: boolean;
  ap: Ap; ask: number | null; their: number | null; settle?: SettleRead | null;
  trail: { by: string; price: number }[]; loanBasis?: number; blind: boolean; lastBid?: number;
}) {
  useNativeReads();
  const svg = useRef<SVGSVGElement | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  // the scale shows everything on the table, not only the handle's reach
  const sG = settle && ask !== null && settle.G > 0 && settle.G < ask - 0.5 ? settle.G : null;
  const marks = [lo, hi, ap.lo, ap.hi, ...(ask ? [ask] : []), ...(sG ? [sG] : []), ...(their ? [their] : []), ...trail.map((t) => t.price), ...(lastBid ? [lastBid] : [])]
    .filter((x) => Number.isFinite(x) && x > 0);
  const dLo = Math.min(...marks) * 0.97, dHi = Math.max(...marks) * 1.02;
  const xOf = (v: number) => PADX + ((v - dLo) / Math.max(1, dHi - dLo)) * (W - 2 * PADX);
  const vOf = (x: number) => dLo + ((x - PADX) / (W - 2 * PADX)) * (dHi - dLo);
  const snap = (v: number) => Math.max(lo, Math.min(hi, Math.round(v / step) * step));
  const fromEvent = (e: RPointerEvent<SVGSVGElement>) => {
    const r = svg.current!.getBoundingClientRect();
    return snap(vOf(((e.clientX - r.left) / r.width) * W));
  };
  const drag = useRef(false);
  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (locked) return;
    drag.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); onChange(fromEvent(e));
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => { if (drag.current) onChange(fromEvent(e)); };
  const onUp = () => { drag.current = false; };
  const onKey = (e: RKeyboardEvent) => {
    if (locked) return;
    const big = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); onChange(snap(value + step * big)); }
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); onChange(snap(value - step * big)); }
    if (e.key === "Home") { e.preventDefault(); onChange(lo); }
    if (e.key === "End") { e.preventDefault(); onChange(hi); }
  };
  const x = xOf(value);
  const ticks = (() => {
    const n = 5, out: number[] = [];
    for (let i = 0; i <= n; i++) out.push(dLo + ((dHi - dLo) * i) / n);
    return out;
  })();
  return (
    <div className="pf-bpl">
      <svg ref={svg} className={"pf-bpl-svg" + (locked ? " locked" : "")} viewBox={`0 0 ${W} ${H}`} role="slider"
        aria-label="Your price" aria-valuemin={Math.round(lo)} aria-valuemax={Math.round(hi)} aria-valuenow={Math.round(value)}
        aria-valuetext={usd(value)} tabIndex={locked ? -1 : 0} onKeyDown={onKey}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {/* the handle's reach */}
        <rect x={xOf(lo)} y={AXIS_Y - 3} width={Math.max(1, xOf(hi) - xOf(lo))} height={6} rx={3} className="pf-bpl-reach" />
        {/* appraisal band */}
        <rect x={xOf(ap.lo)} y={AXIS_Y - 26} width={Math.max(2, xOf(ap.hi) - xOf(ap.lo))} height={14} rx={3} className="pf-bpl-ap" />
        <text x={(xOf(ap.lo) + xOf(ap.hi)) / 2} y={AXIS_Y - 30} className="pf-bpl-lbl" textAnchor="middle">appraisal</text>
        <line x1={xOf(ap.mid)} x2={xOf(ap.mid)} y1={AXIS_Y - 26} y2={AXIS_Y - 12} className="pf-bpl-apmid" />
        {/* the seller's usual close */}
        {loanBasis !== undefined && loanBasis > 0 && loanBasis >= dLo && loanBasis <= dHi && (
          <g><line x1={xOf(loanBasis)} x2={xOf(loanBasis)} y1={AXIS_Y - 8} y2={AXIS_Y + 8} className="pf-bpl-basis" />
            <text x={xOf(loanBasis)} y={AXIS_Y + 46} className="pf-bpl-lbl" textAnchor="middle">loan {usd(loanBasis)}</text></g>
        )}
        {/* ask and their last number */}
        {ask !== null && <g><line x1={xOf(ask)} x2={xOf(ask)} y1={AXIS_Y - 10} y2={AXIS_Y + 8} className="pf-bpl-ask" />
          <text x={xOf(ask)} y={AXIS_Y - 46} className="pf-bpl-lbl pf-bpl-lbl-ask" textAnchor="middle">ask {usd(ask)}</text></g>}
        {/* WHERE THE SELLER IS READ TO SETTLE (acquire.ts settleRead): its line
            from the ask to its target by its last month, as a firm on the
            street reads it. At the ask when nothing on record says otherwise. */}
        {sG !== null && settle && (
          <g><line x1={xOf(sG)} x2={xOf(sG)} y1={AXIS_Y - 8} y2={AXIS_Y + 8} className="pf-bpl-settle" />
            <text x={xOf(sG)} y={AXIS_Y + 34} className="pf-bpl-lbl pf-bpl-lbl-settle" textAnchor="middle">settles ~{usd(sG)}</text>
            <title>{settle.fromWord
              ? `Read from the seller's last counter: its asks run down to about ${usd(sG)} by its last month.`
              : `The street's record: sellers like this one have come off their asks about ${((1 - Math.exp(-(settle.c ?? 0))) * 100).toFixed(1)}% (credibility ${(settle.Z * 100).toFixed(0)}% on this seller's own record). Its line reaches about ${usd(sG)} by its last month — if nobody else takes it first.`}</title></g>
        )}
        {/* the talks so far: you below the line, them above it */}
        {trail.map((t, i) => (
          <circle key={i} cx={xOf(t.price)} cy={AXIS_Y} r={4} opacity={0.35 + (0.65 * (i + 1)) / trail.length}
            className={t.by === "buyer" ? "pf-bpl-you" : "pf-bpl-them"}><title>{t.by === "buyer" ? "you" : "them"} {usd(t.price)}</title></circle>
        ))}
        {their !== null && <text x={xOf(their)} y={AXIS_Y - 46 + (ask !== null && Math.abs(xOf(their) - xOf(ask)) < 70 ? -12 : 0)} className="pf-bpl-lbl pf-bpl-lbl-them" textAnchor="middle">they say {usd(their)}</text>}
        {blind && lastBid ? <g><circle cx={xOf(lastBid)} cy={AXIS_Y} r={4} className="pf-bpl-you" opacity={0.5} />
          <text x={xOf(lastBid)} y={AXIS_Y + 46} className="pf-bpl-lbl" textAnchor="middle">last bid</text></g> : null}
        {/* your handle */}
        {!locked || value > 0 ? (
          <g className="pf-bpl-handle">
            <line x1={x} x2={x} y1={AXIS_Y - 18} y2={AXIS_Y + 18} />
            <circle cx={x} cy={AXIS_Y} r={8} />
          </g>
        ) : null}
        {ticks.map((t, i) => (
          <text key={i} x={xOf(t)} y={H - 4} className="pf-bpl-tick" textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>{usd(t)}</text>
        ))}
      </svg>
      <div className="pf-bpl-you-row">
        <span className="pf-dim">{locked ? "Price" : blind ? "Your bid" : "Your price"}</span>
        {locked ? <b className="pf-mono">{usd(value)}</b> : (
          <input className="pf-bpl-input" aria-label="Type your price" value={typing ?? usd(value)}
            onFocus={() => setTyping(String(Math.round(value)))}
            onChange={(e) => setTyping(e.target.value)}
            onBlur={() => { const v = parsePriceInput(typing ?? ""); if (Number.isFinite(v)) onChange(snap(v)); setTyping(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        )}
        <span className="pf-dim">{blind ? `${(value / Math.max(1, ap.mid)).toFixed(2)}× appraisal` : ask ? `${signedPc(value / ask - 1)} vs ask` : `${signedPc(value / Math.max(1, ap.mid) - 1)} vs appraisal`}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- what the price buys

function Readout({ game, parcels, rec, built, px, ip, mktCap }: {
  game: GameState; parcels: ParcelTable; rec: ParcelRecord; built: boolean; px: number; ip: ReturnType<typeof inPlace>; mktCap: number;
}) {
  useNativeReads();
  const purse = spendable(game, parcels).total;
  // the lenders' own quotes at this price (ui/afford.ts), not a flat share of it
  const ctc = useMemo(() => cashToClose(game, parcels, rec.bbl, px), [nativeReadsVersion(), game, parcels, rec.bbl, px]);
  const outright = ctc.cash;
  // the bar leads with the cheque the close button will ask for (the cheapest
  // money, pickBuyProduct); the least any desk will take is a second mark
  const levered = ctc.usual ?? ctc.loan ?? outright;
  const least = ctc.loan !== null && ctc.loan < levered - 1000 ? ctc.loan : null;
  const goingIn = px > 0 ? ip.noi / px : 0;
  const max = Math.max(outright, purse) * 1.02;
  const w = (v: number) => `${(Math.max(0, Math.min(1, v / max)) * 100).toFixed(1)}%`;
  return (
    <div className="pf-buy-read">
      {built && <div className="pf-buy-read-k">
        <div><span>Going-in cap</span><b>{ip.noi > 0 ? pc(goingIn) : "no income"}</b><em>{ip.disclosed ? "in-place NOI" : "market estimate"}</em></div>
        <div><span>This building's cap</span><b>{mktCap.toFixed(2)}%</b><em>the street's, for its class, location and condition</em></div>
      </div>}
      {!built && <div className="pf-buy-read-k">
        <div><span>Price per lot sf</span><b>${(px / Math.max(1, rec.lotArea)).toFixed(0)}</b><em>{sf(rec.lotArea)} lot</em></div>
      </div>}
      <div className="pf-buy-cash" title={`All cash: price plus closing. ${ctc.loan !== null ? `With a loan: the least equity any lender's quote at this price needs (${ctc.lender} · ${ctc.label}), closing, points and fees included.` : "No lender will quote this purchase."} Available: cash plus line capacity.`}>
        <div className="pf-buy-cash-h"><span>Cash to close</span><span className={purse < levered ? "pf-bad" : "pf-dim"}>available {usd(purse)}</span></div>
        <div className="pf-buy-bar">
          <div className="pf-buy-bar-have" style={{ width: w(purse) }} />
          {ctc.usual !== null && <i className="pf-buy-bar-mark" style={{ left: w(levered) }} title={`${usd(levered)} with ${ctc.usualLender}: the cheapest money, and the loan the close opens on`} />}
          {least !== null && <i className="pf-buy-bar-mark pf-buy-bar-mark3" style={{ left: w(least) }} title={`${usd(least)} with ${ctc.lender}${ctc.bridge ? ": bridge money, short and floating, with a balloon" : ""}`} />}
          <i className="pf-buy-bar-mark pf-buy-bar-mark2" style={{ left: w(outright) }} title={`${usd(outright)} all cash`} />
        </div>
        <div className="pf-buy-cash-k">
          <span>{ctc.usual !== null ? <>{usd(levered)} with {ctc.usualLender}{least !== null && <em className="pf-dim"> · as little as {usd(least)} with {ctc.lender}{ctc.bridge ? " (a bridge)" : ""}</em>}</>
            : ctc.loan !== null ? <>{usd(levered)} with {ctc.lender}</> : "no lender quotes"}</span>
          <span>{usd(outright)} all cash</span>
        </div>
      </div>
      <AfterClose game={game} parcels={parcels} ways={[...(ctc.loan !== null ? [{ k: ctc.usual !== null ? `With ${ctc.usualLender}` : "With a loan", need: levered }] : []), ...(least !== null ? [{ k: `With ${ctc.lender}`, need: least }] : []), { k: "All cash", need: outright }]} />
    </div>
  );
}

/**
 * WHAT THE DEAL LEAVES YOU (UI_IMPROVEMENTS_PLAN §6, the counterpart of the
 * sale file's cash-to-you): the cheque split as the close would split it
 * (locDrawFor: cash first, then the line), and what is left of each after.
 */
function AfterClose({ game, parcels, ways }: { game: GameState; parcels: ParcelTable; ways: { k: string; need: number }[] }) {
  useNativeReads();
  const sp = spendable(game, parcels);
  const cap = Math.max(1, sp.total);
  return (
    <div className="pf-buy-after" aria-label="After closing">
      <div className="pf-buy-after-h"><span>After closing <span className="pf-buy-after-key"><i className="ac-cash" />paid from cash <i className="ac-line" />drawn on the line <i className="ac-left" />cash left</span></span><span className="pf-dim">cash {usd(sp.cash)} · line free {usd(sp.line)}</span></div>
      {ways.map((w) => {
        const d = locDrawFor(game, parcels, w.need);
        const left = sp.cash - d.cash;
        const pct = (v: number) => `${((Math.max(0, v) / cap) * 100).toFixed(1)}%`;
        return (
          <div key={w.k} className="pf-buy-after-row" title={`${w.k}: ${usd(d.cash)} from cash${d.draw > 0 ? `, ${usd(d.draw)} drawn on the line at ${d.rate.toFixed(2)}%` : ""}${d.short > 0 ? `, ${usd(d.short)} short` : ""}.`}>
            <span className="pf-buy-after-k">{w.k}</span>
            <span className="pf-buy-after-bar" aria-hidden>
              <i className="ac-cash" style={{ width: pct(d.cash) }} />
              <i className="ac-line" style={{ width: pct(d.draw) }} />
              <i className="ac-left" style={{ width: pct(left) }} />
            </span>
            <b className={"pf-mono" + (d.short > 0 ? " pf-bad" : "")}>{d.short > 0 ? `${usd(d.short)} short` : `${usd(left)} cash left`}</b>
            <em>{d.draw > 0 ? `${usd(d.draw)} on the line` : "line untouched"}</em>
          </div>
        );
      })}
    </div>
  );
}

function Futures({ rec, game, px, ip }: {
  rec: ParcelRecord; game: GameState; px: number; ip: ReturnType<typeof inPlace>;
}) {
  useNativeReads();
  const hold = px > 0 ? ip.noi / px : 0;
  // EMPTY SPACE, BY LEG. Shops and offices are empty where no lease covers
  // them (useVacantSf); flats are let by occupancy, not by lease, so their
  // empty share is the roll's own `occ` (the tile's occupancy reads the same).
  // Space under the smallest suite or unit a use lets (minLettableSf) is a
  // remnant, not space to let (playtest P4: "2 sf empty today" under "Fully let").
  let vac = 0, remnant = 0, look = { firms: 0, sf: 0 }, comm: BuiltClass | null = null;
  if (ip.h) {
    for (const u of usesOf(rec)) {
      const v = u === "multifamily" ? useRentableSf(rec, u) * Math.max(0, 1 - (ip.h.occ ?? 0)) : useVacantSf(rec, ip.h, u, game.month);
      if (v < minLettableSf(rec, u)) { remnant += v; continue; }
      vac += v;
      if (u !== "multifamily" && !comm) comm = u;
    }
    if (comm) look = lookingFor(game, comm);
  }
  return (
    <div className="pf-buy-sec">
      <div className="pf-h">What you would be buying, at {usd(px)}</div>
      <div className="pf-fut pf-fut-2">
        <div className="pf-fut-c">
          <div className="pf-fut-t">The income in place</div>
          <div className="pf-fut-v">{ip.noi > 0 ? pc(hold) : "—"}</div>
          <div className="pf-fut-k">yield on today's income at your price</div>
          <div className="pf-fut-s">{usd(ip.noi)}/yr {ip.disclosed ? "in place" : "(an estimate: the roll is not disclosed)"}</div>
        </div>
        <div className="pf-fut-c">
          <div className="pf-fut-t">The space to let</div>
          <div className="pf-fut-v">{!ip.h ? "—" : vac > 0.5 ? sf(Math.round(vac)) : "None"}</div>
          <div className="pf-fut-k">{!ip.h ? "roll not disclosed" : vac > 0.5 ? "empty today" : "every suite is let"}</div>
          <div className="pf-fut-s">{!ip.h ? "" : vac > 0.5 && comm ? `${look.firms} firm${look.firms === 1 ? "" : "s"} in town looking for ${comm} space (${Math.round(look.sf / 1000).toLocaleString()}k sf)` : vac > 0.5 ? "Flats to let" : remnant >= 1 ? `${sf(Math.round(remnant))} left over, smaller than any suite: it lets only to a neighbour` : ""}</div>
        </div>
      </div>
      <div className="pf-fx-note">What it lets for once full, or what the lot is worth cleared, is your call.</div>
    </div>
  );
}


function Waterfall({ br, px }: { br: ValueBridge; px: number }) {
  useNativeReads();
  const [hot, setHot] = useState<number | null>(null);
  // running total after each step
  const rows: { label: string; tip: string; from: number; to: number; level: boolean }[] = [];
  let run = 0;
  br.steps.forEach((st, n) => {
    const { label, tip } = bridgeLine(st.key, br);
    if (n === 0) { rows.push({ label, tip, from: 0, to: st.v, level: true }); run = st.v; }
    else { rows.push({ label, tip, from: run, to: run + st.v, level: false }); run += st.v; }
  });
  rows.push({ label: "Appraisal, centre of the band", tip: "What the steps add up to.", from: 0, to: br.total, level: true });
  const top = Math.max(px, ...rows.map((r) => Math.max(r.from, r.to))) * 1.05;
  const w = (v: number) => (Math.max(0, v) / top) * 100;
  const v = priceVerdict(px, br.band.mid);
  return (
    <div className="pf-buy-sec">
      <div className="pf-h">Why this price <span className="pf-dim">· your {usd(px)} is {v}</span></div>
      <div className="pf-wf" onMouseLeave={() => setHot(null)}>
        {rows.map((r, i) => {
          const a = Math.min(r.from, r.to), b = Math.max(r.from, r.to);
          const neg = !r.level && r.to < r.from;
          return (
            <div key={i} className={"pf-wf-row" + (hot === i ? " on" : "")} title={`${r.label}. ${r.tip ?? ""}`} onMouseEnter={() => setHot(i)}>
              <span className="pf-wf-k">{r.label}</span>
              <span className="pf-wf-track">
                <i className={"pf-wf-bar" + (r.level ? " lvl" : neg ? " neg" : " pos")} style={{ left: `${w(a)}%`, width: `${Math.max(0.6, w(b) - w(a))}%` }} />
                <i className="pf-wf-px" style={{ left: `${w(px)}%` }} />
              </span>
              <span className="pf-wf-v">{r.level ? usd(r.to) : usdSigned(r.to - r.from)}</span>
            </div>
          );
        })}
      </div>
      <div className="pf-fx-note">The dark tick on each line is your price.</div>
    </div>
  );
}

function Scatter({ game, parcels, rec, px, noi }: { game: GameState; parcels: ParcelTable; rec: ParcelRecord; px: number; noi: number }) {
  useNativeReads();
  const [hot, setHot] = useState<string | null>(null);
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
  // nothing owned, nothing to compare: no empty chart (playtest P4)
  if (pts.length === 0) return null;
  const me = { psf: px / Math.max(1, rec.bldgArea), cap: px > 0 ? noi / px : 0 };
  const all = [...pts, me];
  const xs = all.map((p) => p.psf), ys = all.map((p) => p.cap);
  const x0 = Math.min(...xs) * 0.85, x1 = Math.max(...xs) * 1.1 || 1;
  const y0 = Math.min(0, ...ys), y1 = Math.max(0.01, ...ys) * 1.15;
  const SW = 640, SH = 180, L = 44, B = 22;
  const X = (v: number) => L + ((v - x0) / Math.max(1e-9, x1 - x0)) * (SW - L - 10);
  const Y = (v: number) => SH - B - ((v - y0) / Math.max(1e-9, y1 - y0)) * (SH - B - 10);
  const hp = pts.find((p) => p.bbl === hot);
  return (
    <div className="pf-buy-sec">
      <div className="pf-h">Against what you own <span className="pf-dim">· price per sf and yield</span></div>
      <svg className="pf-sc" viewBox={`0 0 ${SW} ${SH}`} onMouseLeave={() => setHot(null)}>
        <line x1={L} x2={SW - 10} y1={SH - B} y2={SH - B} className="pf-sc-axis" />
        <line x1={L} x2={L} y1={10} y2={SH - B} className="pf-sc-axis" />
        <text x={L - 6} y={14} className="pf-bpl-tick" textAnchor="end">{pc(y1, 1)}</text>
        <text x={L - 6} y={SH - B} className="pf-bpl-tick" textAnchor="end">{pc(y0, 1)}</text>
        <text x={L} y={SH - 6} className="pf-bpl-tick">${x0.toFixed(0)}/sf</text>
        <text x={SW - 10} y={SH - 6} className="pf-bpl-tick" textAnchor="end">${x1.toFixed(0)}/sf</text>
        {pts.map((p) => (
          <circle key={p.bbl} cx={X(p.psf)} cy={Y(p.cap)} r={hot === p.bbl ? 7 : 5.5} className="pf-sc-mine"
            onMouseEnter={() => setHot(p.bbl)} onClick={() => useStore.getState().select(p.bbl)} />
        ))}
        <g className="pf-sc-this">
          <circle cx={X(me.psf)} cy={Y(me.cap)} r={8} />
          <text x={X(me.psf) + 12} y={Y(me.cap) + 4} className="pf-bpl-lbl">this building at your price</text>
        </g>
        {hp && <text x={Math.min(SW - 160, X(hp.psf) + 10)} y={Y(hp.cap) - 10} className="pf-bpl-lbl">{hp.name} · ${hp.psf.toFixed(0)}/sf · {pc(hp.cap)}</text>}
      </svg>
      <div className="pf-legend"><span><i className="pf-lg-mine" />yours (marked value)</span><span><i className="pf-lg-this" />this building</span></div>
    </div>
  );
}

// ---------------------------------------------------------------- the steps

function StepsCard({ bbl, game, parcels, built, phase, px, anchor, listing, seller, adjacency, ip, ap, lever, setLever }: {
  lever: BuyLeverKey; setLever: (k: BuyLeverKey) => void;
  bbl: string; game: GameState; parcels: ParcelTable; rec: ParcelRecord; built: boolean; phase: Phase; px: number; anchor: number;
  listing: GameState["listings"][number] | undefined; seller: Seller;
  adjacency: ReturnType<typeof useStore.getState>["adjacency"]; ip: ReturnType<typeof inPlace>; ap: Ap;
}) {
  const at = STEP_OF[phase.k];
  const others = Object.values(game.talks ?? {}).filter((t) => t.bbl !== bbl);
  return (
    <div className="pf-card pf-next pf-buy-steps">
      <ol className="pf-steps" aria-label="Where this purchase stands">
        {STEPS.map((s, i) => <li key={s} className={i < at ? "done" : i === at ? "on" : ""}><i>{i < at ? "✓" : i + 1}</i>{s}</li>)}
      </ol>
      <Notices bbl={bbl} game={game} parcels={parcels} listing={listing} phase={phase} others={others} />
      <div className="pf-buy-act">
        <Act bbl={bbl} game={game} parcels={parcels} phase={phase} px={px} anchor={anchor} listing={listing} seller={seller}
          adjacency={adjacency} ap={ap} />
      </div>
      <div className="pf-levers pf-buy-levers">
        <BuyLever k="seller" on={lever === "seller"} set={setLever} title="Seller" v={seller.name}>
          <SellerBlock bbl={bbl} game={game} parcels={parcels} seller={seller} />
        </BuyLever>
        {built && (
          <BuyLever k="roll" on={lever === "roll"} set={setLever} title="Rent roll" v={ip.disclosed ? `${ip.h?.tenants.length ?? 0} lease${(ip.h?.tenants.length ?? 0) === 1 ? "" : "s"} disclosed` : "not disclosed"}>
            {ip.disclosed ? <DisclosedRoll bbl={bbl} /> : <div className="pf-lever-text">The seller has not shown you the roll. Income and occupancy on this page are the market model's read for a building like this.</div>}
          </BuyLever>
        )}
      </div>
    </div>
  );
}

function BuyLever({ k, on, set, title, v, children }: { k: "seller" | "roll"; on: boolean; set: (k: "seller" | "roll" | null) => void; title: string; v: string; children: ReactNode }) {
  return (
    <div className={"pf-lever" + (on ? " on" : "")}>
      <button type="button" className="pf-lever-head" aria-expanded={on} onClick={() => set(on ? null : k)}>
        <span className="pf-lever-k">{title}</span><span className="pf-lever-v">{v}</span><span className="pf-lever-chev">{on ? "−" : "+"}</span>
      </button>
      {on && <div className="pf-lever-body">{children}</div>}
    </div>
  );
}

function SellerBlock({ bbl, game, parcels, seller }: { bbl: string; game: GameState; parcels: ParcelTable; seller: Seller }) {
  useNativeReads();
  const o = ownerAt(game, parcels, bbl);
  const prof = sellerText(seller.kind);
  if (o?.publicOwner) return <div className="pf-lever-text">{o.note}</div>;
  return (
    <>
      <div className="pf-lever-text"><b>{ownerOf(game, bbl) ? <FirmLink name={seller.name} id={ownerOf(game, bbl)!.id} /> : seller.name}</b>{seller.name.endsWith(".") ? "" : "."} {prof.blurb}</div>
      {o && <>
        <div className="pf-lever-facts">
          <span>{o.book.length} propert{o.book.length === 1 ? "y" : "ies"}</span>
          <span>{usd(o.sheet.assets)} assets</span>
          <span>{o.sheet.debt > 0 ? `${(o.sheet.ltv * 100).toFixed(0)}% LTV` : "no debt"}</span>
          <span className={o.income.net < 0 ? "pf-warn" : ""}>{usd(o.income.net)}/yr after debt service</span>
          {o.failedM !== undefined ? <span className="pf-warn">in receivership</span> : o.stressed ? <span className="pf-warn">distressed</span> : null}
          <span>{o.standing}</span>
        </div>
        <div className="pf-lever-text pf-dim">{o.note}</div>
        <div className="pf-lever-acts">
          <button type="button" className="btn btn-sm" onClick={() => {
            openViewOn("players", o.operator ? "street" : "owners");
            if (o.operator) useStore.getState().openFirm(o.id); else useStore.getState().setPage("players");
          }}>Open their file ›</button>
        </div>
      </>}
    </>
  );
}

function Notices({ bbl, game, parcels, listing, phase, others }: {
  bbl: string; game: GameState; parcels: ParcelTable; listing: GameState["listings"][number] | undefined; phase: Phase; others: Talks[];
}) {
  useNativeReads();
  const out: ReactNode[] = [];
  const earlyLeft = listing && listing.earlyUntilM !== undefined && game.month < listing.earlyUntilM ? listing.earlyUntilM - game.month : 0;
  if (earlyLeft > 0 && listing) {
    const shop = listing.quietFrom ?? (listing.via ? game.brokerRel?.[listing.via]?.name : undefined);
    out.push(<><b>First look.</b> From {shop ?? "broker"} · exclusive {earlyLeft} mo.{listing.quietFrom ? " Seller distressed; public listing after window." : " Lapsing hurts broker relationship."}</>);
  }
  // A LENDER ASKS ITS MARK OF THE BUILDING (lenders.ts reoAsk); the debt it is
  // owed sets only its floor (holderFloor.ts lenderReserve: what the courts
  // would recover). "Anchored to $111K of debt" printed on a $382K ask.
  if (listing?.distress && phase.k !== "contract") out.push(<>Distressed seller{listing.receiverFor
    ? `: ${listing.receiverFor} took this building back from a borrower and asks its own mark of it; the debt it is owed sets only how low it will go`
    : ""}. It answers at once; one offer a month.</>);
  if (listing?.halfBuilt) {
    const hb = listing.halfBuilt;
    const need = takeoverEquityNeed(game, parcels, bbl, hb);
    out.push(<span className="pf-bad">Partial construction: {Math.round(hb.progress * 100)}% built, {hb.floors}-floor {hb.use}. You take the job on at closing: {usd(need)} of equity to complete, and the purchase is refused unless you can fund it.</span>);
  }
  if (others.length > 0) {
    out.push(<>Other negotiations: {others.map((t) => `${parcels[t.bbl]?.address ?? t.bbl} at ${usd(t.agreedPrice ?? t.theirPrice)}${t.agreed ? " (under contract)" : ""}`).join(" · ")}.</>);
  }
  const rec = resolveRec(parcels, game, bbl);
  const holder = rec && !listing?.sellerId ? holderOf(game, parcels, bbl) : null;
  const card = holder && rec && holder.kind !== "lender" ? situationCard(game, rec, bbl, holder) : null;
  if (card) out.push(<span className="pf-dim">{card.name} · {card.status === "exempt" ? "tax-exempt" : card.status === "reit" ? "a REIT" : card.status === "estate" ? "an estate" : card.status === "corporate" ? "a corporation" : card.status === "partnership" ? "a fund partnership" : "taxed as people"}
    {card.yearsHeld > 0 ? ` · held ${card.yearsHeld} yr${card.yearsHeld === 1 ? "" : "s"}` : ""}
    {card.lastSale ? ` · last sold ${usd(card.lastSale.price)}, ${monthLabel(card.lastSale.m)}` : ""}
    {card.estate ? ` · estate tax due ${monthLabel(card.estate.dueM)} (extension to ${monthLabel(card.estate.extensionUpToM)})` : ""}
    {card.listing ? ` · listed ${monthLabel(card.listing.listedM)}, runs to ${monthLabel(card.listing.expiresM - 1)}` : ""}</span>);
  const live = streetView(game, bbl).firms.filter((f) => f.state === "open" || f.state === "walked");
  if (live.length) out.push(<>Firms in talks: {live.map((f) => `${f.name} ${f.offer ? "offer in" : f.state === "walked" ? `walked (${f.why === "pursuit" ? "chasing other deals" : f.why === "past-limit" ? "past its limit" : "out"})` : "no offer this month"} · ${Math.max(0, game.month - f.sinceM)} mo`).join(" · ")}.</>);
  // IT TOUCHES ONE OF YOURS (owner, 2026-12-07: assembly was hard to find): buy it, and once it is empty it can join that site
  {
    const adj = useStore.getState().adjacency;
    const mine = [...new Set((adj?.[bbl] ?? []).map((n) => game.merged?.[n] ?? n))].filter((n) => game.holdings[n] && n !== bbl);
    if (mine.length) {
      const r0 = resolveRec(parcels, game, mine[0]);
      const here = resolveRec(parcels, game, bbl);
      const empty = !!here && (here.class === "land" || !(here.bldgArea > 0));
      out.push(<><b>Next to your {r0 ? r0.address : "lot"}{mine.length > 1 ? ` and ${mine.length - 1} more of yours` : ""}.</b> Buy it{empty ? "" : " and clear it"}, and it can be joined to your site as one bigger lot ({here ? `${sf(here.lotArea)} more land` : "more land"}): Site &amp; assembly on your lot's file.</>);
    }
  }
  if (out.length === 0) return null;
  return <div className="pf-buy-notes">{out.map((x, i) => <div key={i} className="pf-buy-note">{x}</div>)}</div>;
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

function Act({ bbl, game, parcels, phase, px, anchor, listing, seller, adjacency, ap }: {
  bbl: string; game: GameState; parcels: ParcelTable; phase: Phase; px: number; anchor: number;
  listing: GameState["listings"][number] | undefined; seller: Seller;
  adjacency: ReturnType<typeof useStore.getState>["adjacency"]; ap: Ap;
}) {
  useNativeReads();
  const st = useStore.getState;
  const [isFinal, setIsFinal] = useState(false);
  const prof = sellerText(seller.kind);
  const lbl = prof.label ? prof.label[0].toUpperCase() + prof.label.slice(1) : "The seller";
  const typical = `${lbl} takes what clears its own floor; it never walks because an offer is low.${listing ? ` On the market to ${monthLabel(lastMonthOf(game, listing))}.` : ""}`;
  const p = Math.round(px);
  // CAN YOU CLOSE IT, said before a price is agreed (playtest O7): the engine
  // takes an offer once the deposit can be paid, so every price a button here
  // would agree (your offer, the ask, their number) is checked against the
  // close the Commit tab will ask for.
  const t0 = phase.k === "talks" ? phase.t : null;
  const bidReady = ap.mid > 0 && !ap.pending;
  const agreeAt = phase.k === "blind" && bidReady ? [blindBidPrice(p)]
    : phase.k === "listed" || phase.k === "talks" ? [p, ...(t0 ? [Math.round(t0.theirPrice)] : listing ? [Math.round(listing.ask)] : [])]
    : [];
  const shortKey = [...new Set(agreeAt)].join(",");
  const shorts = useMemo(() => (shortKey ? shortKey.split(",").map(Number) : [])
    .map((x) => ({ x, c: closeShort(game, parcels, bbl, x) })).filter((r) => r.c.short > 0),
  [nativeReadsVersion(), game, parcels, bbl, shortKey]);
  const shortNote = shorts.length > 0 && (
    <div className="pf-buy-small pf-bad" role="alert">{shorts.map((r) => <div key={r.x}><b>Cash short.</b> {closeShortLine(r.c, r.x)}</div>)}</div>
  );
  switch (phase.k) {
    case "checking": return <div role="status">Checking the owner’s terms…</div>;
    case "cold":
      return <div className="pf-buy-say pf-bad"><b>Not to you.</b> {phase.msg}<div className="pf-dim">Ask {usd(anchor)}. Not available to you.</div></div>;
    case "listed":
    case "talks": {
      const t = phase.k === "talks" ? phase.t : null;
      const ladder = t && game.negs?.[negId(bbl, { k: "player" })]?.offers || [];
      const offeredThisMonth = ladder.some((o) => o.by === "buyer" && o.m === game.month);
      const monthsLeft = t ? Math.max(0, t.maxRounds - t.round) : 0;
      const idleM = t ? Math.max(0, game.month - t.openedM) : 0;
      return (
        <>
          {t ? (
            <div className="pf-buy-talk">
              <div className="pf-buy-talk-row"><span>They say</span><b>{usd(t.theirPrice)}</b></div>
              <div className="pf-buy-talk-row"><span>You said</span><b>{usd(t.yourPrice)}</b></div>
              <div className="pf-buy-talk-row"><span>Gap</span><b className={t.theirPrice - t.yourPrice > t.yourPrice * 0.08 ? "pf-warn" : ""}>{usd(Math.max(0, t.theirPrice - t.yourPrice))}</b></div>
              <div className="pf-buy-talk-row"><span>Seller's deadline</span><b className={t.final ? "pf-bad" : ""}>{t.final ? "Final: its last month" : `${monthsLeft} mo left on its listing`}</b></div>
              <div className="pf-buy-say">“{t.note}”</div>
              {ladder.length > 0 && <div className="pf-dim pf-buy-small">{ladder.map((o, i) => <span key={i}>{i > 0 ? " · " : ""}{monthLabel(o.m)} {o.by === "buyer" ? "you" : "them"} {usd(o.price)}{o.final ? " final" : ""}</span>)}</div>}
              <div className="pf-dim pf-buy-small">{t?.final
                ? (offeredThisMonth ? "Your offer is in. The listing ends this month: if they don't take it, it leaves the market." : "The listing ends this month: an offer now is the last one they will see.")
                : <>{offeredThisMonth ? `Your offer is in · next one ${monthLabel(game.month + 1)}` : idleM <= 0 ? "Your move" : `Open ${idleM} mo · your move`}. A standing offer stays until you replace it; the seller can take it at its monthly review.</>}</div>
            </div>
          ) : (
            <div className="pf-buy-say">{typical}</div>
          )}
          {!t?.final && (
            <label className="pf-buy-check">
              <input type="checkbox" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
              Best and final (a no ends the talks)
            </label>
          )}
          <LandmarkAtButton bbl={bbl} game={game} />
          <div className="pf-lever-acts">
            {!t?.final && <button type="button" className="btn btn-buy" disabled={offeredThisMonth} title={offeredThisMonth ? `One offer a month. The next goes in ${monthLabel(game.month + 1)}.` : undefined}
              onClick={() => { st().offer(bbl, p, isFinal); setIsFinal(false); }}>
              {t ? (p >= t.theirPrice ? `Meet them at ${usd(p)}` : `Counter at ${usd(p)}`) : `Offer ${usd(p)}`}{isFinal ? " · final" : ""}
            </button>}
            {!t && listing && <button type="button" className="btn" title="Offer at ask. Seller may still counter." onClick={() => st().offer(bbl, listing.ask, false)}>Pay ask · {usd(listing.ask)}</button>}
            {t && <button type="button" className="btn btn-buy" title={`Under contract. ${usd(Math.round(t.theirPrice * DEPOSIT_PCT))} deposit hard today; balance due in 3 mo.`}
              onClick={() => st().acceptCounter(bbl)}>Take {usd(t.theirPrice)}</button>}
            {t && <button type="button" className="btn" onClick={() => st().walkAway(bbl)}>Walk away</button>}
          </div>
          {shortNote}
          <div className="pf-dim pf-buy-small">A price agreed puts it under contract: {usd(Math.round(p * DEPOSIT_PCT))} deposit goes hard, then 3 months to finance and close or forfeit it.</div>
        </>
      );
    }
    case "contract": {
      const t = phase.t;
      const left = (t.closeByM ?? game.month + 3) - game.month;
      return (
        <>
          <div className="pf-buy-talk">
            <div className="pf-buy-talk-row"><span>Agreed price</span><b>{usd(anchor)}</b></div>
            <div className="pf-buy-talk-row"><span>Fund by</span><b className={left <= 1 ? "pf-bad" : ""}>{monthLabel((t.closeByM ?? game.month + 3) - 1)} · {left <= 0 ? "now" : `${left} mo`}</b></div>
            <div className="pf-buy-talk-row"><span>Deposit posted</span><b>{usd(t.deposit ?? 0)}</b></div>
            <div className="pf-buy-say">{t.note}</div>
          </div>
          <Finance bbl={bbl} price={anchor} off={false} />
        </>
      );
    }
    case "named": {
      const a = phase.a;
      return (
        <>
          {a.mode === "offer" && <div className="pf-buy-say">Ask named after your bid{a.lastBid ? ` of ${usd(a.lastBid)}` : ""}.</div>}
          <div className="pf-buy-talk">
            <div className="pf-buy-talk-row"><span>Owner's ask</span><b>{usd(a.ask!)}</b></div>
            <div className="pf-buy-talk-row"><span>vs appraisal</span><b>{signedPc(a.ask! / Math.max(1, ap.mid) - 1)}</b></div>
            <div className="pf-buy-talk-row"><span>Good until</span><b>{monthLabel(phase.last)}</b></div>
          </div>
          {!a.countered ? (
            <>
              <div className="pf-buy-say">{a.named ? "Ask near the seller's floor. Small counters only." : "One counter allowed."} {typical}</div>
              <div className="pf-lever-acts">
                <OwnerAction pending="Sending counter…" className="btn" run={() => st().counterOff(bbl, p)}>Counter · {usd(p)} ({signedPc(p / a.ask! - 1, 0)})</OwnerAction>
              </div>
            </>
          ) : <div className="pf-buy-say">Final ask {usd(a.ask!)}.</div>}
          <Finance bbl={bbl} price={a.ask!} off closeLabel={`Buy at ${usd(a.ask!)}`} />
        </>
      );
    }
    case "blind": {
      const a = phase.a;
      const probes = a.probes ?? 0;
      const bid = blindBidPrice(p);
      return (
        <>
          <div className="pf-buy-say">The owner will not name a price. Bid blind: drag the handle.</div>
          <div className="pf-buy-talk">
            <div className="pf-buy-talk-row"><span>Asking price</span><b>Not disclosed</b></div>
            <div className="pf-buy-talk-row"><span>Open until</span><b>{monthLabel(phase.last)}</b></div>
            {probes > 0 && <div className="pf-buy-talk-row"><span>Bids made</span><b className={probes >= 3 ? "pf-warn" : ""}>{probes}{a.lastBid ? ` · last ${usd(a.lastBid)}` : ""}</b></div>}
          </div>
          <div className="pf-dim pf-buy-small">Above their reserve: a deal at your bid. Just below: they may name an ask. Well below: declined. Far below: talks end.{probes >= 2 ? ` ${probes} bids so far; their patience is limited.` : ""}</div>
          <LandmarkAtButton bbl={bbl} game={game} />
          {bidReady ? <>
            <div className="pf-lever-acts"><OwnerAction pending="Sending bid…" className="btn btn-buy" run={() => st().bidBlind(bbl, bid)}>Bid {usd(bid)}</OwnerAction></div>
            {shortNote}
            <div className="pf-dim pf-buy-small">Price only. If accepted: {usd(Math.round(bid * DEPOSIT_PCT))} deposit goes hard; 3 mo to finance and close.</div>
          </> : <div role="status">Loading appraisal…</div>}
        </>
      );
    }
    case "blindCold": {
      const a = phase.a;
      const probes = a.probes ?? 0;
      return (
        <>
          <div className="pf-buy-say">{probes > 0 ? `Last bid ${a.lastBid ? usd(a.lastBid) : "—"}.` : "No bid made."} The window closed; the owner will take a fresh call.</div>
          <div className="pf-lever-acts"><OwnerAction pending="Contacting owner…" className="btn" run={() => st().approach(bbl)}>Approach again</OwnerAction></div>
        </>
      );
    }
    case "refused": {
      const open = game.month >= phase.reopenM;
      return (
        <>
          <div className="pf-buy-say">Owner declined {monthLabel(phase.a.q)}.{open ? " You can approach again." : ` Re-approach from ${monthLabel(phase.reopenM)}.`}</div>
          <div className="pf-lever-acts">
            <OwnerAction pending="Contacting owner…" className="btn" disabled={!open} title={open ? undefined : `${phase.reopenM - game.month} mo until re-approach`} run={() => st().approach(bbl)}>Approach the owner again</OwnerAction>
          </div>
        </>
      );
    }
    case "unlisted": {
      const holdout = adjacency && assemblagePressure(game, adjacency, bbl) > 0.3;
      return (
        <>
          <div className="pf-buy-say">Not listed. Everything has a price: ask the owner. They may name a number, ask you for one, or say no.{holdout ? " You own lots next door: expect holdout pricing." : ""}</div>
          <div className="pf-lever-acts"><OwnerAction pending="Contacting owner…" className="btn btn-buy" run={() => st().approach(bbl)}>Approach the owner</OwnerAction></div>
        </>
      );
    }
  }
}

// ---------------------------------------------------------------- the money

/** The capital stack against an agreed price. The same math as AcquireDesk's BuyButtons, drawn as a bar. */
function Finance({ bbl, price, off, closeLabel }: { bbl: string; price: number; off: boolean; closeLabel?: string }) {
  useNativeReads();
  const game = useHeldGame(bbl);
  const parcels = useStore((s) => s.parcels)!;
  const isLand = (resolveRec(parcels, game, bbl) ?? parcels[bbl])?.class === "land";
  const [product, setProduct] = useState<string | null>(null);
  const [lev, setLev] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const offerPrice = Math.round(price);
  const qCache = new Map<string, ReturnType<typeof buyQuote>>();
  const quoteOf = (id: string) => {
    let q = qCache.get(id);
    if (!q) { q = buyQuote(game, parcels, bbl, offerPrice, id, 1); qCache.set(id, q); }
    return q;
  };
  const choices = PRODUCTS.filter((p) => !p.mezz && (isLand ? !onIncome(p) : onIncome(p)))
    .map((p) => ({ p, q: quoteOf(p.id) }))
    .sort((a, b) => (b.q.principal > 0 ? 1 : 0) - (a.q.principal > 0 ? 1 : 0) || a.q.allInPct - b.q.allInPct)
    .map((x) => x.p);
  const rec = resolveRec(parcels, game, bbl);
  const ip = rec ? inPlace(rec, game, bbl, offerPrice) : null;
  const advice = deskAdvice(choices.map((p) => { const q = quoteOf(p.id); return { id: p.id, label: p.label, lender: p.lender, maxProceeds: q.principal, allInPct: q.allInPct, bridge: p.bridge, available: q.principal > 0 }; }), 0, (ip?.occ ?? 0) >= 0.85);
  const goingInPct = offerPrice > 0 ? ((ip?.noi ?? 0) / offerPrice) * 100 : 0;
  const cheapest = choices.map((p) => quoteOf(p.id)).filter((q) => q.principal > 0).sort((a, b) => a.allInPct - b.allInPct)[0];
  const allNegLev = !!cheapest && goingInPct > 0 && cheapest.allInPct > goingInPct;
  const canCash = spendable(game, parcels).total >= Math.round(offerPrice * 1.02);
  const picked = (() => {
    // the same rule the cash-to-close bar and Within reach read (afford.ts)
    if (product === null) return pickBuyProduct(game, parcels, bbl, offerPrice);
    if (product === "cash" || quoteOf(product).principal > 0) return product;
    return choices.find((p) => quoteOf(p.id).principal > 0)?.id ?? "cash";
  })();
  const max = quoteOf(picked);
  const principal = Math.round(max.principal * lev) < 100_000 ? 0 : Math.round(max.principal * lev);
  const closing = Math.round(offerPrice * 0.02);
  const fees = (max.capPremium ? Math.round(max.capPremium * lev) : 0) + Math.round((max.pointsFee ?? 0) * lev);
  const equity = max.equity > 0 && lev >= 0.999 ? max.equity : offerPrice - principal + closing + fees - (max.deposits ?? 0);
  const split = fundSplitOf(game);
  const fromFund = split >= 1;
  const postedDeposit = game.talks?.[bbl]?.agreed ? (game.talks[bbl].deposit ?? 0) : 0;
  const fundPurse = (game.fund?.cash ?? 0) + (game.fund?.uncalled ?? 0);
  const ownPurse = spendable(game, parcels).total;
  const closePurse = (fromFund ? fundPurse : split > 0 ? Math.min(ownPurse / (1 - split), fundPurse / split) : ownPurse) + postedDeposit;
  const noi = ip?.noi ?? 0;
  const prodDef = PRODUCTS.find((pp) => pp.id === picked);
  const annualDs = principal > 0 ? (prodDef && prodDef.ioM > 0 ? principal * (max.ratePct / 100) : annualPayment(principal, max.ratePct, prodDef?.amortYears ?? 30)) : 0;
  const ioToBalloon = !!prodDef && prodDef.termM <= prodDef.ioM;
  const annualDsAm = principal > 0 ? (ioToBalloon ? principal * (max.ratePct / 100) : annualPayment(principal, max.ratePct, prodDef?.amortYears ?? 30)) : 0;
  const dscrAm = annualDsAm > 0 ? noi / annualDsAm : null;
  const dscrNow = annualDs > 0 ? noi / annualDs : null;
  const dscrIo = prodDef && prodDef.ioM > 0 && !ioToBalloon && principal > 0 ? noi / (principal * (max.ratePct / 100)) : null;
  const coverWord = dscrAm === null ? "" : ioToBalloon ? `DSCR ${dscrAm.toFixed(2)} interest-only` : `DSCR ${dscrAm.toFixed(2)} amortizing${dscrIo !== null ? ` (${dscrIo.toFixed(2)} IO)` : ""}`;
  const lendPct = Math.round(100 * max.principal / Math.max(1, offerPrice));
  const advPct = Math.round(max.ltvCap * 100);
  const payWord = ioToBalloon ? "interest-only payment" : "amortizing payment";
  const atRate = prodDef?.floating ? " at the stressed rate" : ` at ${max.ratePct.toFixed(2)}%`;
  const dy = principal > 0 ? (noi / principal) * 100 : 0;
  const cf = noi - annualDs;
  const coc = equity > 0 ? (cf / equity) * 100 : 0;
  const negLev = principal > 0 && goingInPct < max.ratePct;
  const builtInc = !!rec && rec.class !== "land" && rec.bldgArea > 0;
  const total = principal + Math.max(0, equity) + postedDeposit;
  const seg = (v: number) => `${(Math.max(0, v) / Math.max(1, total)) * 100}%`;
  const bindWhy = max.principal <= 0 ? null
    : max.bind === "guarantor" ? `${max.guarantorWhy ?? "Capped by sponsor balance sheet."} Recourse: guarantor net worth must cover 50% of loan. Non-recourse lenders size on the asset only.`
    : max.bind === "appraisal" ? `Lender appraisal ${usd(max.appraised ?? 0)}; sized on ${usd(max.uwBasis ?? 0)} (lesser of appraisal and ${usd(offerPrice)}). ${usd(max.overpay ?? 0)} above appraisal is all equity.`
    : max.bind === "ltv" ? `Advance-constrained: at their ${advPct}% advance today (${max.sheetWhy ?? "lender terms"}).`
    : max.bind === "stab" ? (Math.abs(max.principal - STAB_LTV * max.stabValue) < 1
        ? `Sized on the business plan: ${Math.round(STAB_LTV * 100)}% of the ${usd(max.stabValue)} stabilised value (pro-forma NOI ${usd(max.stabNoi)}). `
        : `Sized on the business plan, held by the as-is limit to ${lendPct}% LTV (their ${advPct}% advance today${max.advanceWhy ? `; ${max.advanceWhy}` : ""}); ${Math.round(STAB_LTV * 100)}% of the ${usd(max.stabValue)} stabilised value (pro-forma NOI ${usd(max.stabNoi)}) would be more. `)
      + `Their in-place tests on today's NOI (${usd(max.uwNoi)}) size less.`
    : max.bind === "dscr" && max.modelBound ? `Risk-model constrained: ${lendPct}% LTV against their ${advPct}% advance today. ${prodDef?.lender ?? "The desk"}'s loss model on this building's in-place NOI (${usd(max.uwNoi)}) lends no more; at that loan the NOI covers the ${payWord} ${max.uwDscr.toFixed(2)}x${atRate}${prodDef?.bridge ? "." : `, above their ${max.reqDscr.toFixed(2)}x test.`}`
    : max.bind === "dscr" ? `Coverage-constrained: ${lendPct}% LTV against their ${advPct}% advance today. In-place NOI ${usd(max.uwNoi)} covers the ${payWord} ${max.uwDscr.toFixed(2)}x${atRate}, their ${max.reqDscr.toFixed(2)}x minimum.`
    : max.bind === "dy" ? `Debt-yield constrained: their ${advPct}% advance today not reached.`
    : `${lendPct}% LTV vs their ${advPct}% advance today (${max.sheetWhy ?? "lender terms"}) · ${max.advanceWhy ?? "reduced by credit conditions and track record"}.`;
  const noLoan = max.principal > 0 ? null
    : picked === "cash" ? "All cash."
    : max.bind === "condition" ? "Lender declines on property condition. All cash or another lender."
    : max.bind === "closed" ? "Lender not quoting. All cash or another lender."
    : max.bind === "minloan" ? "Supportable loan below $100K minimum. All cash only."
    : "Income supports no loan. All cash only.";
  return (
    <div className="pf-fin">
      <div className="pf-h pf-fin-h">The money</div>
      <div className="pf-bstack" aria-label="Capital stack">
        {principal > 0 && <div className="pf-bstack-debt" style={{ width: seg(principal) }} title={`Loan ${usd(principal)}`}><span>Loan {usd(principal)}</span></div>}
        {postedDeposit > 0 && <div className="pf-bstack-dep" style={{ width: seg(postedDeposit) }} title={`Deposit already posted ${usd(postedDeposit)}`} />}
        <div className={"pf-bstack-eq" + (equity > closePurse ? " short" : "")} style={{ width: seg(equity) }} title={`Your equity ${usd(equity)} (price less loan, plus 2% closing and lender fees, less deposits)`}><span>Equity {usd(equity)}</span></div>
      </div>
      <div className="pf-legend"><span><i className="pf-lg-debt" />loan</span>{postedDeposit > 0 && <span><i className="pf-lg-dep" />deposit posted</span>}<span><i className="pf-lg-eq" />your cheque</span></div>
      <div className="pf-chips" role="radiogroup" aria-label="Lender">
        {choices.filter((p) => showAll || quoteOf(p.id).principal > 0 || p.id === picked).map((p) => {
          const q = quoteOf(p.id);
          const desk = lenderByName(game, p.lender);
          const sp = desk ? stayingPower(game, desk) : null;
          return (
            <button key={p.id} type="button" role="radio" aria-checked={picked === p.id} disabled={q.principal <= 0}
              className={"pf-chip-btn" + (picked === p.id ? " on" : "")}
              title={q.principal <= 0 ? `${p.label}: no quote. ${p.blurb}` : `${p.blurb}\n${ltvCeilingWord(p)} · ${p.amortYears}-yr amort · ${Math.round(p.termM / 12)}-yr term${sp ? `\nStaying power: ${sp.word}. ${sp.why}` : ""}`}
              onClick={() => setProduct(p.id)}>
              <b>{p.label}</b>
              <span>{q.principal > 0 ? `${q.ratePct.toFixed(2)}% · ${q.allInPct.toFixed(2)}% all in · ${Math.round(100 * q.principal / Math.max(1, offerPrice))}% of price` : "won't quote"}</span>
              {sp && sp.word !== "solid" && q.principal > 0 && <em className={sp.word === "at risk" ? "pf-bad" : "pf-warn"}>{sp.word}</em>}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={picked === "cash"} className={"pf-chip-btn" + (picked === "cash" ? " on" : "")} onClick={() => setProduct("cash")}>
          <b>All cash</b><span>no debt</span>
        </button>
        {choices.some((p) => quoteOf(p.id).principal <= 0) && (
          <button type="button" className="pf-link" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Hide the lenders that won't quote" : `${choices.filter((p) => quoteOf(p.id).principal <= 0).length} more won't quote · show`}
          </button>
        )}
      </div>
      {advice && <div className="pf-fx-note">{advice}</div>}
      {allNegLev && <div className="pf-fx-note pf-bad">Negative leverage on all lenders: cheapest {cheapest!.allInPct.toFixed(2)}% all-in vs {goingInPct.toFixed(2)}% going-in yield.{canCash ? " Defaulted to all cash." : ""}</div>}
      {max.principal > 0 && (
        <div className="pf-fin-lev">
          <div className="pf-lever-line"><span>Leverage</span><b className="pf-mono">{principal > 0 ? `${usd(principal)} · ${((principal / Math.max(1, offerPrice)) * 100).toFixed(0)}% of price` : "all cash"}</b></div>
          <div className="pf-range-wrap"><input className="pf-range" type="range" min={0} max={1} step={0.02} value={lev} aria-label="Leverage" onChange={(e) => setLev(Number(e.target.value))} /></div>
          <div className="pf-fx-note">{max.ratePct}% coupon{coverWord ? ` · ${coverWord}` : ""}</div>
        </div>
      )}
      {bindWhy && <div className="pf-fx-note">{bindWhy}</div>}
      {noLoan && <div className="pf-fx-note">{noLoan}</div>}
      {builtInc && (
        <div className="pf-fin-grid">
          <div><span>Going-in cap</span><b className={negLev ? "pf-bad" : ""}>{goingInPct.toFixed(2)}%</b></div>
          {principal > 0 && <div><span>Coupon {prodDef && <WhyButton id={loanWhy(game, prodDef.lender)} lead={loanLead(game, prodDef.lender, max.ratePct)} />}</span><b className={negLev ? "pf-bad" : ""}>{max.ratePct.toFixed(2)}% · {max.allInPct.toFixed(2)}% all in{negLev ? " · negative leverage" : ""}</b></div>}
          {principal > 0 && <div><span>Debt yield</span><b className={dy < 8 ? "pf-warn" : ""}>{dy.toFixed(1)}%</b></div>}
          {principal > 0 && <div><span>Debt service</span><b>−{usd(annualDs)}{prodDef && prodDef.ioM > 0 ? " IO" : ""}</b></div>}
          <div><span>Year-1 cash flow</span><b className={cf < 0 ? "pf-bad" : ""}>{usd(cf)}</b></div>
          <div><span>Cash-on-cash</span><b className={coc < 0 ? "pf-bad" : dscrNow !== null && dscrNow < 1.25 ? "pf-warn" : ""}>{coc.toFixed(1)}%</b></div>
          {prodDef && principal > 0 && <div className="pf-fin-wide"><span>Terms</span><b>{`${prodDef.ioM ? `${Math.round(prodDef.ioM / 12)}-yr IO, ` : ""}${prodDef.amortYears}-yr amort, ${Math.round(prodDef.termM / 12)}-yr term · ${ltvCeilingWord(prodDef)}`}</b></div>}
        </div>
      )}
      <FundSplit game={game} parcels={parcels} equity={equity} />
      {!fromFund && <LocSplitHint need={Math.round(equity * (1 - split))} game={game} parcels={parcels} />}
      <LandmarkAtButton bbl={bbl} game={game} />
      <div className="pf-lever-acts">
        <button type="button" className="btn btn-buy" disabled={equity > closePurse} onClick={() => {
          const prod = principal <= 0 ? "cash" : picked;
          const l = principal <= 0 ? 1 : lev;
          if (off) useStore.getState().buyOff(bbl, prod as never, l);
          else useStore.getState().closeDeal(bbl, prod, l);
        }}>{closeLabel ?? `Close at ${usd(offerPrice)}`} · {usd(equity)} equity</button>
        {!off && <button type="button" className="btn" title="Terminate contract. Seller keeps deposit." onClick={() => useStore.getState().walkAway(bbl)}>Terminate</button>}
      </div>
      {equity > closePurse && <div className="pf-fx-note pf-bad">Short {usd(equity - closePurse)}{fromFund ? " · call capital or use firm cash (Capital → Debt)." : " · raise cash or free line capacity."}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- the facts drawer

function BuyDrawer({ bbl, built, game, tab, onTab, onClose }: { bbl: string; built: boolean; game: GameState; tab: "memo" | "history"; onTab: (t: "memo" | "history") => void; onClose: () => void }) {
  useNativeReads();
  const timeline = tab === "history" ? propertyTimeline(game, bbl) : [];
  return createPortal(
    <div className="pf-drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pf-drawer" role="dialog" aria-label="The file">
        <div className="pf-drawer-head">
          <div className="pf-drawer-tabs">
            <button type="button" className={"pf-drawer-tab" + (tab === "memo" ? " on" : "")} onClick={() => onTab("memo")}>Facts</button>
            <button type="button" className={"pf-drawer-tab" + (tab === "history" ? " on" : "")} onClick={() => onTab("history")}>Deed history</button>
          </div>
          <button type="button" className="panel-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="pf-drawer-body">
          {tab === "memo" && <>{built && <PropertyMemo bbl={bbl} />}<ParcelPanel embedded tab="summary" memo={built} /></>}
          {tab === "history" && <>
            <AssetHistory bbl={bbl} />
            <div className="mini-list">
              {timeline.length === 0 && <div className="hint">Nothing on record yet.</div>}
              {timeline.map((event, i) => {
                const row = describePropertyEvent(event);
                return <div className="mini-row" key={`${event.m}:${event.kind}:${i}`}><span><strong>{row.title}</strong><span className="dim"> · {row.detail}</span></span><span className="mono dim">{row.when}</span></div>;
              })}
            </div>
          </>}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
