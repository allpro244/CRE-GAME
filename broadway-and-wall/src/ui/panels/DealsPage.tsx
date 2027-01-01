import { HistoricChip } from "@/ui/kit/Historic";
import { OwnerMark, fundName } from "@/ui/kit/Owner";
import { fundSplitOf } from "@/iface/gen/fund";
import { FirmLink } from "@/ui/FirmLink";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { GameState, LOI } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { lettersTo, useStore } from "@/state/store";
import { WriteOwners } from "@/ui/kit/Star";
import { askAgain, reopensM } from "@/shared/acquire";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL } from "@/shared/types";
import { capRateFor, resolveRec, useRentableSf } from "@/iface/gen/value";
import { buyerNoiYr } from "@/ui/deedMarks";
import { recoveryOf } from "@/shared/value";
import { approachLastM } from "@/iface/gen/acquire";
import { leasableUses, minLettableSf, useVacantSf, bumpOf, netEffectivePsf, loiNeedsPrincipal, loiOutcome, letterView, preleasedShare, askRead } from "@/iface/gen/leasing";
import { counterFrom, exchangeTaxAtRisk } from "@/iface/gen/actions";
import { fundableNow, spendable } from "@/iface/gen/credit";
import { cashToClose, closeShort, closeShortLine, yourDeposit } from "@/ui/afford";
import { depositAt, depositShortLine } from "@/ui/panels/purchaseTerms";
import { usd, usdExact, usdShort, sf } from "@/ui/format";
import { Facts } from "@/ui/Facts";
import Fold from "@/ui/Fold";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { Menu } from "@/ui/kit/Menu";
import { PortfolioSaleDesk } from "@/ui/panels/PortfolioPage";
import { liveBrokerCalls } from "@/ui/panels/broker";
import { Row, ViewSwitch, apMid, devUseLabel } from "@/ui/panels/shared";
import { LoiCounterDraft, LoiHero, letterRead, loiAskPsf, renewalRead, openingNe, cannotSign, signingFunds, strandedSf, vsMarketWords } from "@/ui/panels/LoiNegotiate";
import { AskRow } from "@/ui/panels/file/Sale";
import { LeaveTalks, SaleAcceptConfirm, buyerRecord, pricedBefore, exchangeLine } from "@/ui/panels/SaleConfirm";
import { Gloss } from "@/ui/Glossary";
import { jobRead, shareOf } from "@/ui/panels/file/job";
import { buyerFailed, closesIn, closing, closingFailed, closingFailedWhy, closingWords, taxWords, type Closing } from "@/ui/saleClose";
import { atClosing, COUNTER_RULE, counterAt, CREDIT_WORDS, moneyLasts, MONEY_RESTS_ON, saleOfferRead, vsAsk } from "@/ui/advisor";
import { useNativeReads } from "@/state/nativeReads";
import { WholeReads } from "@/ui/WholeReads";
import { buyerWaits } from "@/ui/desks";
import { brokerHas, offerWithBroker, packageBidsForYou } from "@/ui/bidsSeen";
import { CounterOrder } from "./CounterOrder";
import { nativeReadsVersion } from "@/iface/runtime";
import { firmOrigin, tenantTrade } from "@/ui/econView";
import { Mark, tenantMark } from "@/ui/kit/Mark";

/** The card's figures, one read per letter, shared by the card and the side-by-side marks. */
export function loiFigures(game: GameState, parcels: ParcelTable, loi: LOI) {
  const { market, ne, vsMkt, bill } = letterRead(game, parcels, loi);
  const h = game.holdings[loi.bbl];
  if (loi.kind === "prelease") {
    // THE BUILDING IT WILL BE (letterView): what it pays from delivery, the
    // share of it pre-leased with this letter, and what signing costs on the
    // day it opens (nothing moves today)
    const view = letterView(game, parcels, loi);
    const out = view ? loiOutcome(view.rec, view.h, loi, loi.deliverM ?? game.month) : { contract: 0, occAfter: 0, waltAfter: 0 };
    const pre = preleasedShare(game, parcels, loi.bbl);
    const lettable = view ? leasableLettable(view.rec, loi) : 0;
    return { market, ne, vsMkt, cost: bill.fitOut + bill.commission, fund: bill.fund,
      ...out, occAfter: Math.min(1, pre + (lettable > 0 ? loi.sf / lettable : 0)) };
  }
  const rec = parcels[loi.bbl];
  const out = h && rec ? loiOutcome(rec, h, loi, game.month) : { contract: 0, occAfter: 0, waltAfter: 0 };
  return { market, ne, vsMkt, cost: Math.max(0, bill.now), fund: bill.fund, ...out };
}

/** The rentable feet of the use a pre-lease is for, in the building it will be. */
function leasableLettable(rec: import("@/data/types").ParcelRecord, loi: LOI): number {
  return useRentableSf(rec, (loi.use ?? "office") as Parameters<typeof useRentableSf>[1]);
}

/**
 * THE LETTERS, with TWO OFFERS FOR THE SAME SPACE side by side (§3b): a tour
 * is one suite and only one of its letters can sign, so they share a row and
 * the better figure in each is marked (more rent, worth and occupancy, less
 * cost to sign), only where the letters differ.
 */
export function LoiGrid({ lois, go }: { lois: LOI[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const sorted = [...lois].sort((a, b) => (b.referred ? 1 : 0) - (a.referred ? 1 : 0)
    || (a.tourId ?? -a.id) - (b.tourId ?? -b.id) || a.id - b.id);
  // THE SAME SPACE IS NOT ONLY THE SAME TOUR (playtest I5): two letters from
  // different tours for one building's last suite compete as surely, because
  // signing one leaves too little for the other and the engine withdraws it
  // (leasing.ts withdrawDeadLetters: what is left under the smallest suite the
  // use lets). Joined here by that same test.
  const kills = (a: LOI, b: LOI): boolean => {
    if (a.bbl !== b.bbl || a.kind === "renewal" || b.kind === "renewal" || a.kind === "prelease" || b.kind === "prelease") return false;
    const rec = resolveRec(parcels, game, a.bbl);
    const h = game.holdings[a.bbl];
    if (!rec || !h) return false;
    const ua = a.use ?? leasableUses(rec)[0] ?? "office", ub = b.use ?? leasableUses(rec)[0] ?? "office";
    if (ua !== ub) return false;
    const vac = Math.round(useVacantSf(rec, h, ua, game.month));
    const floorB = b.kind === "expansion" ? Math.min(b.sf, minLettableSf(rec, ub)) : minLettableSf(rec, ub);
    return vac - a.sf < floorB;
  };
  const groups: LOI[][] = [];
  for (const l of sorted) {
    const g = groups.find((x) => x.some((o) => (l.tourId !== undefined && o.tourId === l.tourId) || kills(o, l) || kills(l, o)));
    if (g) g.push(l); else groups.push([l]);
  }
  return (
    <div className="loi-grid">
      {groups.map((g) => {
        if (g.length === 1) return <WholeReads key={g[0].id} about={String(g[0].id)}><LoiCard loi={g[0]} go={go} /></WholeReads>;
        const figs = g.map((l) => loiFigures(game, parcels, l));
        const best = g.map(() => new Set<string>());
        const keys: ["vsMkt" | "ne" | "contract" | "cost" | "occAfter", 1 | -1][] = [["vsMkt", 1], ["ne", 1], ["contract", 1], ["cost", -1], ["occAfter", 1]];
        for (const [k, dir] of keys) {
          const v = figs.map((f) => f[k]);
          const top = dir > 0 ? Math.max(...v) : Math.min(...v);
          const at = v.filter((x) => Math.abs(x - top) < 1e-6);
          if (at.length === 1) best[v.findIndex((x) => Math.abs(x - top) < 1e-6)].add(k);
        }
        return (
          <div key={"same" + g[0].id} className="loi-same">
            <div className="loi-same-h">{g.length} LOIs for the same space. Sign one. Best figures in green.</div>
            <div className="loi-same-row" style={{ gridTemplateColumns: `repeat(${g.length}, minmax(0, 1fr))` }}>
              {g.map((l, i) => <WholeReads key={l.id} about={String(l.id)}><LoiCard loi={l} go={go} best={best[i]} /></WholeReads>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The terms of a letter in one phrase: "$20.00/sf, $10/sf TI, 2 mo free, 2.50%/yr increases". */
function letterTerms(rent: number, ti?: number, free?: number, bump?: number): string {
  return [`$${rent.toFixed(2)}/sf`, ti ? `$${ti}/sf TI` : ti === 0 ? "no TI" : "",
    free ? `${free} mo free` : "", bump !== undefined ? `${bump.toFixed(2)}%/yr increases` : ""].filter(Boolean).join(", ");
}

export function LoiCard({ loi, go, best }: { loi: import("@/shared/types/engine/types").LOI; go: (bbl: string) => void; best?: Set<string> }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const loiFocusId = useStore((s) => s.loiFocusId);
  const { respondLoi, setLoiFocus } = useStore.getState();
  const rec = parcels[loi.bbl];
  const [countering, setCountering] = useState(false);
  useEffect(() => {
    if (loiFocusId === loi.id) {
      setCountering(useStore.getState().loiFocusCounter);
      setLoiFocus(null);
    }
  }, [loiFocusId, loi.id, setLoiFocus]);
  const ask = loiAskPsf(game, parcels, loi).face;
  const pre = loi.kind === "prelease";
  // Whether signing borrows on the line, or cannot be paid for at all: the same
  // test the pop-up card runs.
  const funds = signingFunds(game, parcels, loi);
  const short = funds.short > 0;
  const now = renewalRead(game, parcels, loi), sitting = now?.t;
  const prevRent = sitting?.rentPsf, starts = sitting?.endM ?? 0;
  const final = loi.stage === "countered";
  const theirNe = openingNe(loi);
  const bump = bumpOf(loi);
  const nowNe = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bump);
  const F = useMemo(() => loiFigures(game, parcels, loi), [nativeReadsVersion(), game, parcels, loi]);
  const sign = {
    label: pre ? "Sign, $0 today" : short && funds.ok ? `Sign, draw ${usd(funds.short)}` : F.fund ? "Sign, fund pays" : `Sign, ${usd(F.cost)}`,
    title: pre ? undefined : short && funds.ok ? `Draws ${usd(funds.short)} on the line of credit` : undefined,
    go: () => { setCountering(false); respondLoi(loi.id, "accept", short); },
  };
  // WHO ELSE IS CHASING THIS SPACE. The entire point of a tour is that you can
  // only have one of them, so the card has to say so before you press Accept.
  const rivalsOnTour = loi.tourId === undefined ? 0
    : game.lois.filter((l) => l.tourId === loi.tourId && l.id !== loi.id).length;
  return (
    <div className="loi" data-deal={`loi:${loi.id}`}>
      <button className="loi-addr" onClick={() => go(loi.bbl)}><OwnerMark game={game} bbl={loi.bbl} />{rec?.address ?? loi.bbl}</button>
      {pre && (
        <div className="loi-line loi-prelease">
          <b>Pre-lease</b>, delivers {monthLabel(loi.deliverM ?? game.month)}. TI and commission due at opening.
        </div>
      )}
      <LoiHero loi={loi} />
      <div className="loi-line loi-who">
        <b title={loi.name}><Mark kind={tenantMark(loi.use ?? rec?.class)} name={loi.name} />{loi.name}</b> <span className="chip loi-credit mono" title={CREDIT_WORDS}>{CREDIT_LABEL[loi.credit]}</span> <span className="dim">{tenantTrade(game, loi)}{firmOrigin(loi) ? `, ${firmOrigin(loi)}` : ""}</span>
        {loi.kind === "renewal" && <span className="chip">Renewal</span>}
        {loi.kind === "expansion" && <span className="chip">Expansion</span>}
        {loi.referred && <span className="chip" title="Outside your auto-lease limits">Referred</span>}
        {rivalsOnTour > 0 && <span className="chip">{rivalsOnTour + 1} for this space</span>}
        {final && <span className="chip">Final offer</span>}
      </div>
      {now?.size && <div className={"loi-line" + (now.back > 0 ? " warn" : "")}>Current space {now.size}</div>}
      {loi.kind === "renewal" && prevRent !== undefined && prevRent > 0 && (() => {
        // against their last word once they have given it, not the letter they opened with
        const offer = final ? loi.counterRentPsf ?? loi.rentPsf : loi.openRentPsf ?? loi.rentPsf;
        const d = Math.round((offer / prevRent - 1) * 100);
        return (
          <div className="loi-line dim">
            ${prevRent.toFixed(2)} to ${offer.toFixed(2)}/sf ({d > 0 ? "+" : d < 0 ? "−" : ""}{Math.abs(d)}%){final ? ", final offer" : ""}{starts > game.month ? `, from ${monthLabel(starts)}` : ""}
          </div>
        );
      })()}
      {loi.kind === "expansion" && (
        <div className="loi-line dim">Coterminous with current lease</div>
      )}
      {(() => {
        const s = parcels ? strandedSf(game, parcels, loi).left : 0;
        return s > 0 ? <div className="loi-line warn">Leaves {sf(s)} unleasable</div> : null;
      })()}
      {/* THE CARD IS FIGURES (UI_IMPROVEMENTS_PLAN §3): what it pays against
          the market, what it is worth, what it costs, what it leaves. Every
          number is the engine's: netEffectivePsf, loiMarketPsf, loiOutcome,
          loiSigningBill. The desk's sentence rides on the first figure's hover. */}
      {(() => {
        const mark = (k: string) => (best?.has(k) ? " loi-best" : "");
        const vs = F.vsMkt;
        return (<>
          <div className="loi-figs">
            <div className={"loi-fig" + mark("ne")}>
              <span className="loi-fig-k">Net effective</span><b className="mono">${F.ne.toFixed(2)}/sf</b>
              <em className={vs < -0.1 ? "warn" : undefined} title={`Market $${F.market.toFixed(2)}`}>{vsMarketWords(vs)}</em>
            </div>
            <div className={"loi-fig" + mark("occAfter")}>
              <span className="loi-fig-k">Leased after</span><b className="mono">{Math.round(F.occAfter * 100)}%</b>
            </div>
            <div className="loi-fig">
              <span className="loi-fig-k">Answer by</span>
              <b className={"mono" + (loi.expiresM - 1 <= game.month ? " neg" : loi.expiresM - 2 <= game.month ? " warn" : "")}>{monthLabel(loi.expiresM - 1)}</b>
              {loi.expiresM - 1 <= game.month && <em className="neg">this month</em>}
            </div>
          </div>
          {/* the paper itself; what signing takes is on the Sign button */}
          <details className="more-fold"><summary>Terms</summary>
            <Facts rows={[
              ["Rent", `$${loi.rentPsf.toFixed(2)}/sf, ${recoveryOf(loi) === "nnn" ? "NNN" : recoveryOf(loi) === "base" ? "base-year stop" : "full gross"}`],
              ["Annual increase", `${bump.toFixed(2)}%`],
              [<Gloss key="t" term="TI" />, loi.tiPsf > 0 ? `$${loi.tiPsf}/sf` : "None"],
              ["Free rent", loi.freeM > 0 ? `${loi.freeM} mo` : "None"],
              !final && Math.abs(theirNe - nowNe) > 0.05 && ["First offer, net effective", `$${theirNe.toFixed(2)}/sf`],
              ["Total rent", usd(F.contract), best?.has("contract") ? "loi-best" : ""],
              [pre ? "At opening" : "To sign", !pre && F.fund ? "Paid by the fund" : usd(F.cost), best?.has("cost") ? "loi-best" : short ? "neg" : ""],
              ["WALT after", `${F.waltAfter.toFixed(1)} yr`],
              now && ["If they leave", now.leaves],
            ]} />
          </details>
        </>);
      })()}
      {/* THE CONVERSATION, on the card. When they come back at you the card
          used to silently overwrite the terms with the new ones, so there was
          no way to see what your counter had actually achieved. */}
      {final && loi.askedRentPsf !== undefined && (
        <div className="loi-line mono" style={{ color: "var(--warn)" }}>
          You asked {letterTerms(loi.askedRentPsf, loi.askedTiPsf, loi.askedFreeM, loi.askedBumpPct)}
          {loi.openRentPsf !== undefined ? ` (first offer $${loi.openRentPsf.toFixed(2)})` : ""}.
          {" "}Final offer: {letterTerms(loi.counterRentPsf ?? loi.rentPsf, loi.counterTiPsf, loi.counterFreeM, loi.counterBumpPct)}.
          {loi.counterWhy ? ` ${loi.counterWhy}.` : ""}
        </div>
      )}
      {countering && !final && !loi.countered && (
        <LoiCounterDraft
          loi={loi}
          ask={ask}
          sign={sign}
          onSend={(c) => { respondLoi(loi.id, "counter", short, c); setCountering(false); }}
          onBack={() => setCountering(false)}
        />
      )}
      {/* TOURING WITH YOUR COUNTER (leasing.ts respondLOI): their letter is off
          the table while they look at their other options; the answer comes on
          its month. Passing withdraws the counter and lets them go. */}
      {loi.awaitM !== undefined && loi.pending && (
        <div className="loi-line">
          Counter sent: {letterTerms(loi.pending.rentPsf, loi.pending.tiPsf, loi.pending.freeM)}. Reply in {monthLabel(loi.awaitM)}.
        </div>
      )}
      {!countering && loi.awaitM !== undefined && (
        <div className="btn-row">
          <button className="btn" onClick={() => respondLoi(loi.id, "decline")}>Withdraw</button>
        </div>
      )}
      {!countering && loi.awaitM === undefined && !funds.ok && <div className="loi-line neg">{cannotSign(funds)}</div>}
      {!countering && loi.awaitM === undefined && (
        <div className="btn-row">
          <button className="btn btn-buy" disabled={!funds.ok} title={sign.title} onClick={sign.go}>{sign.label}</button>
          {!loi.countered && !final && (
            <button className="btn" onClick={() => setCountering(true)}>Counter…</button>
          )}
          <button className="btn" onClick={() => respondLoi(loi.id, "decline")}>Decline</button>
        </div>
      )}
    </div>
  );
}

/**
 * AN OFFER ON ONE OF YOURS, answerable in full from the deals screen.
 *
 * Accept and Decline were the only two moves here, which meant a bid you would
 * have taken five per cent higher had to be thrown away or chased down into
 * the building's own record. Every seller alive picks up the phone instead —
 * once. That third button is the whole of selling well.
 */
export function SaleOfferCard({ bbl, ask, go }: { bbl: string; ask: number; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const { acceptOffer, declineOffer, counterSale } = useStore.getState();
  const [counter, setCounter] = useState(0);
  const [countering, setCountering] = useState(false);
  const [taking, setTaking] = useState(false);
  const h = game.holdings[bbl];
  const offer = h?.sale?.offer;
  // signed, and nothing left to approve: a sale waiting for its closing month
  const signed = !!offer?.contract && !offer.held;
  const off = !!offer && buyerFailed(game, offer);
  const suggested = offer ? counterFrom(h?.sale?.ask ?? ask, offer.price) : 0;
  const value = h && parcels ? apMid(bbl, ask) : ask;
  const closeNet = (px: number) => {
    if (!h || !parcels) return { you: 0, fund: 0, share: 0, name: "" };
    return closing(game, parcels, h, px);
  };
  const counterBounds = offer
    ? (() => {
        const b = counterPriceBounds(offer.price, value);
        return { ...b, min: Math.max(b.min, offer.price + b.step) };
      })()
    : null;
  return (
    <div className="loi" data-deal={`sale:${bbl}`}>
      {taking && h && offer && (
        <SaleAcceptConfirm
          address={parcels?.[bbl]?.address ?? bbl}
          price={offer.price}
          close={closeNet(offer.price)}
          exchangeNote={parcels ? exchangeLine(game, parcels, h, offer.price) : null}
          closeM={offer.contract ? undefined : offer.closeM ?? 2}
          record={buyerRecord(game, offer.firmId)}
          onCancel={() => setTaking(false)}
          onConfirm={() => { acceptOffer(bbl); setTaking(false); }}
        />
      )}
      <button className="loi-addr" onClick={() => go(bbl)}>{parcels?.[bbl]?.address ?? bbl}</button>
      {!signed && <div className="loi-line dim">{h?.sale?.unsolicited ? "Unsolicited" : [`Asking ${usd(ask)}`, parcels && askCap(game, parcels, bbl, ask)].filter(Boolean).join(", ")}</div>}
      {offer ? (
        <>
          <div className="loi-line">
            {off ? <><b className="neg">Buyer failed, sale is off</b>. {offer.from ?? "The buyer"} cannot close at {usd(offer.price)}</> : signed ? <><b>Sold</b> to {offer.from ? <FirmLink name={offer.from} id={offer.firmId} /> : "the buyer"} for <b className="mono">{usd(offer.price)}</b>, closes {monthLabel(offer.expiresM)}</> : <>
              {closingFailed(offer) ? <b className="neg">Closing failed: </b> : offer.retrade ? <b className="neg">Price cut: </b> : null}
              <b className="mono">{usd(offer.price)}</b> {offer.contract ? "contract" : "offered"}{offer.from ? <> by <FirmLink name={offer.from} id={offer.firmId} /></> : ""}
              {h?.sale?.unsolicited ? "" : `, ${vsAsk(offer.price, ask)}`}, {offer.contract ? "ends after" : "expires"} {monthLabel(offer.expiresM)}{!offer.contract && offer.closeM !== undefined && <>, <b>{closesIn(offer)}</b></>}{closingFailed(offer) ? `. ${closingFailedWhy(offer)}` : ""}
              {offer.cover ? <>, backup {usd(offer.cover.price)} from {offer.cover.from}</> : null}
            </>}
          </div>
          {off && <div className="btn-row"><button className="btn btn-buy" onClick={() => useStore.getState().dropFailedBuyer(bbl)}>{h?.sale?.unsolicited ? "Clear" : "Relist"}</button></div>}
          {!signed && !off && h && parcels && (() => {
            // The broker's one line: the price against the appraisal and what it
            // cost, and the tax from the same waterfall Accept runs.
            const read = saleOfferRead(game, parcels, h, offer);
            return read ? (
              <div className="advisor-line">
                {read}
              </div>
            ) : null;
          })()}
          {/* A SIGNED CONTRACT IS NOT AN OFFER. It closes on its date, when the buyer is ready: nothing here is left to decide. */}
          {signed && !off && (
            <div className="btn-row">
              <NetLine net={closeNet(offer.price)} />
            </div>
          )}
          {!countering && !signed && !off && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => setTaking(true)}>{offer.contract ? "Close sale" : `Accept ${usd(offer.price)}`}</button>
              <button className="btn" onClick={() => (closingFailed(offer) ? useStore.getState().dropFailedBuyer(bbl) : declineOffer(bbl))}>{closingFailed(offer) ? "End the contract" : "Decline"}</button>
              {!offer.countered && !offer.contract && !offer.retrade && offer.counterM !== game.month && (
                <button className="btn" onClick={() => { setCounter(suggested); setCountering(true); }}>Counter…</button>
              )}
              {!h?.sale?.unsolicited && !offer.contract && <TakeOff bbl={bbl} name={parcels?.[bbl]?.address ?? bbl} loses="The offer is lost" />}
              <NetLine net={closeNet(offer.price)} />
            </div>
          )}
          {countering && !offer.countered && counterBounds && (
            <>
              <Slider
                label="Counter"
                value={counter || suggested}
                min={counterBounds.min}
                max={counterBounds.max}
                step={counterBounds.step}
                typedMin={counterBounds.typedMin}
                typedMax={counterBounds.typedMax}
                editable="price"
                onChange={setCounter}
                format={(v) => `${usd(v)}, +${(((v / offer.price) - 1) * 100).toFixed(1)}% over offer`}
                marks={[
                  { at: Math.round(offer.price * 1.03), label: "+3%" },
                  { at: Math.round(offer.price * 1.08), label: "+8%" },
                  { at: ask, label: h?.sale?.unsolicited ? "offer" : "asking" },
                ]}
                hint={COUNTER_RULE}
              />
              <div className="btn-row">
                <button className="btn btn-buy" onClick={() => { counterSale(bbl, counter || suggested); setCountering(false); }}>
                  Counter at {counterAt(counter || suggested, offer.price)}
                </button>
                <button className="btn" onClick={() => setCountering(false)}>Back</button>
                <NetLine net={closeNet(counter || suggested)} lead="If accepted, " />
              </div>
            </>
          )}
          {!signed && (offer.countered ? <div className="loi-line dim">Buyer agreed to your price.</div>
            : offer.counterM === game.month ? <div className="loi-line dim">Next counter next month.</div> : null)}
        </>
      ) : null}
    </div>
  );
}

/** YOUR ASK AS A CAP RATE, the number a buyer turns it into, beside this building's own market cap: "8.10% cap, market 8.58%". On the
 *  rent roll re-assessed at the ask, as a buyer strikes it, and on the contract, not this month's cheque. */
function askCap(game: GameState, parcels: ParcelTable, bbl: string, ask: number): string | null {
  const h = game.holdings[bbl], rec = resolveRec(parcels, game, bbl);
  if (!rec || !h || rec.class === "land" || !rec.bldgArea || ask <= 0) return null;
  const noi = buyerNoiYr(game, rec, h, ask);
  return noi > 0 ? `${((noi / ask) * 100).toFixed(2)}% cap, market ${capRateFor(rec, game.econ, h.condition, h.condIdx).toFixed(2)}%` : null;
}

/** The listing ended, where the sale is answered. `loses`: what goes with it. */
const TakeOff = ({ bbl, name, loses, small }: { bbl: string; name: string; loses?: string; small?: boolean }) => (
  <button type="button" className={"btn" + (small ? " btn-sm" : "")} title={loses} aria-label={`Delist ${name}`} onClick={() => useStore.getState().delistSale(bbl)}>Delist</button>
);

/** BIDS ON YOUR BUILDINGS, A ROW EACH: the best one, what it leaves you, its last month, and the answer. The rest of them, and
 *  the counter, are on the building's Sale panel. The bid nearest its asking price first, then no bids, longest for sale first. */
function SalesTable({ bbls, go }: { bbls: string[]; go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [taking, setTaking] = useState<{ bbl: string; i: number } | null>(null);
  const rows = bbls.flatMap((bbl) => {
    const h = game.holdings[bbl], sale = h?.sale;
    if (!sale) return [];
    const bids = (sale.bids ?? []).map((b, i) => ({ b, i })).filter(({ b }) => !b.dropped);
    return [{ bbl, h, sale, bids, near: bids.length ? bids[0].b.price / Math.max(1, sale.ask) : -1 }];
  }).sort((a, b) => b.near - a.near || a.sale.listedM - b.sale.listedM);
  // (a row being repriced stays where it is)
  const [pricing, setPricing] = useState<{ bbl: string; order: string[] } | null>(null);
  if (pricing) rows.sort((a, b) => pricing.order.indexOf(a.bbl) - pricing.order.indexOf(b.bbl));
  const open = pricing?.bbl;
  const t = taking && rows.find((r) => r.bbl === taking.bbl), bid = t?.bids.find((x) => x.i === taking?.i)?.b;
  const name = (bbl: string) => resolveRec(parcels, game, bbl)?.address ?? bbl;
  return (
    <>
      {t && bid && (
        <SaleAcceptConfirm address={name(t.bbl)} price={bid.price} close={closing(game, parcels, t.h, bid.price)}
          exchangeNote={exchangeLine(game, parcels, t.h, bid.price)} contract closeM={bid.closeM} pricedM={pricedBefore(game, bid)} record={buyerRecord(game, bid.firmId)}
          onCancel={() => setTaking(null)}
          onConfirm={() => { useStore.getState().takeBid(t.bbl, taking!.i, bid.name); setTaking(null); }} />
      )}
      <table className="tb deals-sales">
        <thead><tr><th>Property</th><th className="n">Asking</th>{rows.some((r) => r.bids.length)
          ? <><th className="n">Best bid</th><th>Buyer</th><th className="n">You net</th><th>Closes in</th><th>Expires</th><th /></> : <th colSpan={6}>Bids</th>}</tr></thead>
        <tbody>
          {rows.map(({ bbl, h, sale, bids }) => {
            const best = bids[0], net = best && closing(game, parcels, h, best.b.price);
            const change = !sale.unsolicited && <><button type="button" className={"btn btn-sm" + (open === bbl ? " btn-on" : "")} aria-expanded={open === bbl} aria-label={`Change price of ${name(bbl)}`}
              onClick={() => setPricing(open === bbl ? null : { bbl, order: rows.map((x) => x.bbl) })}>Change price</button>
              <TakeOff small bbl={bbl} name={name(bbl)} loses={bids.length ? "The bids stand again only if you relist before they expire" : undefined} /></>;
            return (
              <Fragment key={bbl}>
              <tr data-deal={`sale:${bbl}`}>
                <td><button type="button" className="tb-link" onClick={() => go(bbl)}>{name(bbl)}</button></td>
                <td className="n" title={askCap(game, parcels, bbl, sale.ask) ?? undefined}>{usd(sale.ask)}</td>
                {best && net ? <>
                  <td className="n">{usdExact(best.b.price)}<div><b>{vsAsk(best.b.price, sale.ask)}</b></div></td>
                  <td><FirmLink name={best.b.name} id={best.b.firmId} />{bids.length > 1 && <div className="dim">{bids.length} bids, second {usd(bids[1].b.price)}</div>}{brokerHas(game, sale, best.b.price) && <div className="dim">Broker countered at asking</div>}</td>
                  <td className={"n" + (net.you < 0 ? " neg" : "")} title="After selling costs, loan payoff, investors and tax">{net.share > 0 ? closingWords(net, atClosing) : usd(net.you)}<div className="dim">{taxWords(net)}</div></td>
                  <td>{best.b.closeM !== undefined && `${best.b.closeM} mo`}</td>
                  <td className={best.b.expiresM !== undefined && best.b.expiresM <= game.month ? "warn" : undefined}>{best.b.expiresM !== undefined ? monthLabel(best.b.expiresM) : ""}</td>
                  <td className="n deals-acts">
                    <button type="button" className="btn btn-sm" aria-label={`Accept ${usdExact(best.b.price)} for ${name(bbl)}`} onClick={() => setTaking({ bbl, i: best.i })}>Accept</button>
                    <button type="button" className="btn btn-sm" aria-label={`All bids for ${name(bbl)}`} onClick={() => useStore.getState().openProperty(bbl, "deal")}>All bids</button>
                    {change}
                  </td>
                </> : <><td colSpan={5} className="dim">{sale.offer
                  ? <>{usd(sale.offer.price)} from <FirmLink name={sale.offer.from ?? "a buyer"} id={sale.offer.firmId} />, {vsAsk(sale.offer.price, sale.ask)}. Broker countered at asking</>
                  : <>No bids, for sale since {monthLabel(sale.listedM)}</>}</td><td className="n deals-acts">{change}</td></>}
              </tr>
              {open === bbl && <tr><td colSpan={8}><AskRow bbl={bbl} onDone={() => setPricing(null)} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** What a sale at this price leaves you with on the closing day, beside the button that takes it. */
function NetLine({ net, lead = "" }: { net: Closing; lead?: string }) {
  return <span className={"deal-net" + (net.you < 0 && net.share < 1 ? " neg" : "")} title="After selling costs, loan payoff, investors and tax">{lead}{closingWords(net, atClosing)}, {taxWords(net)}</span>;
}

/** Which tab of the page an attention key is answered on, and the card it means. */
function dealOf(key: string): { desk: "live" | "sales"; card: string } | null {
  const [kind, id] = key.split(":");
  if (kind === "loi" || kind === "tenant-ask") return { desk: "live", card: `${kind}:${id}` };
  if (kind === "talks" || kind === "contract") return { desk: "live", card: `talks:${id}` };
  if (kind === "offer" || kind === "sale-bids" || kind === "sale-off" || kind === "contract-close") return { desk: "sales", card: `sale:${id}` };
  return null;
}

/**
 * WHAT YOUR SIGNED PURCHASES STILL NEED, in cash: the cheque the buy file's
 * close opens on (ui/afford.ts, lenders' own quotes) less the deposit already
 * paid, against what you can lay hands on. The whole price beside your cash
 * read as a shortfall on every deal a lender would pay most of.
 */
function ContractCash() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const sum = useMemo(() => {
    const agreed = Object.values(game.talks ?? {}).filter((t) => t.agreed);
    let price = 0, need = 0, fund = 0, loans = 0;
    for (const t of agreed) {
      const px = t.agreedPrice ?? t.theirPrice;
      const c = cashToClose(game, parcels, t.bbl, px);
      const loan = c.usual ?? c.loan;
      price += px;
      // (each side pays its own part, and its own part of the deposit is paid)
      const whole = loan ?? c.cash, part = Math.round(whole * fundSplitOf(game, parcels, t.bbl, px)), paid = t.fundDeposit ?? 0;
      fund += Math.max(0, part - paid);
      need += Math.max(0, whole - part - ((t.deposit ?? 0) - paid));
      if (loan !== null) loans++;
    }
    return { n: agreed.length, price, need, fund, loans };
  }, [nativeReadsVersion(), game, parcels]);
  if (!sum.n) return null;
  const have = spendable(game, parcels).total;
  const how = sum.loans === 0 ? "No loan available" : sum.loans < sum.n ? `Loans on ${sum.loans} of ${sum.n}` : sum.n === 1 ? "With a loan" : "With loans";
  const theirs = Math.max(0, game.fund?.cash ?? 0) + Math.max(0, game.fund?.uncalled ?? 0);
  return (
    <KeyFigures items={[
      { label: "Under contract", value: usdShort(sum.price), exact: usdExact(sum.price) },
      { label: "Your cash to close", value: usdShort(sum.need), exact: usdExact(sum.need), note: how, tone: sum.need > have && "bad" },
      { label: "Cash and credit", value: usdShort(have), exact: usdExact(have) },
      sum.fund > 0 && { label: `${fundName(game)} pays`, value: usdShort(sum.fund), exact: usdExact(sum.fund), note: `Has ${usd(theirs)}`, tone: sum.fund > theirs && "bad" },
    ]} />
  );
}

/** THE ANSWER ON THE ROW: the seller's number taken or the talks ended, without opening the page (click count, small ones). What the deposit and the close need is said as the page says it. */
function TalkAnswer({ game, parcels, bbl, price }: { game: GameState; parcels: ParcelTable; bbl: string; price: number }) {
  useNativeReads();
  const c = closeShort(game, parcels, bbl, price), dep = yourDeposit(game, parcels, bbl, price);
  const off = depositShortLine(price, c.purse, game.cash, dep), note = off ?? (c.short > 0 ? closeShortLine(c, price) : null);
  const st = useStore.getState;
  return (
    <>
      <button type="button" className="btn btn-sm" disabled={!!off} onClick={() => st().acceptCounter(bbl)}>Accept {usdExact(price)}</button>
      <LeaveTalks bbl={bbl} className="btn btn-sm" />
      {note && <div className="neg">{note}</div>}
    </>
  );
}

/** Your shortlist, written to in one go, and the owners who said no: with what they said, so nobody is asked twice. */
function OwnerLetters({ game, go }: { game: GameState; go: (bbl: string) => void }) {
  const parcels = useStore((s) => s.parcels)!;
  const n = lettersTo(game).length;
  const nos = Object.entries(game.approaches).filter(([bbl, a]) => a.refused && !a.left && a.say && !game.holdings[bbl]).sort((a, b) => b[1].q - a[1].q);
  if (!n && !nos.length) return null;
  return (
    <>
      {n > 0 && <div className="hint" style={{ marginTop: 12 }}>
        {n} shortlisted propert{n === 1 ? "y" : "ies"} not for sale
        <div className="btn-row" style={{ marginTop: 8 }}>
          <WriteOwners n={n} />
        </div>
      </div>}
      {nos.length > 0 && <div className="page-section">Owners who declined, {nos.length}</div>}
      {nos.length > 0 && <div className="mini-list">
        {nos.map(([bbl, a]) => (
          <button key={bbl} className="neighbor" onClick={() => go(bbl)}>
            <span className="neighbor-addr">{parcels[bbl]?.address ?? bbl}</span>
            <span className="neighbor-meta">“{a.say}” {(game.month < reopensM(a) && askAgain(a)) || monthLabel(a.q)}</span>
          </button>
        ))}
      </div>}
    </>
  );
}

export function DealsPage() {
  useNativeReads();
  const parcels = useStore((s) => s.parcels)!;
  const game = useStore((s) => s.game)!;
  const focus = useStore((s) => s.focus);
  const setPage = useStore((s) => s.setPage);
  const go = (bbl: string) => { focus(bbl); setPage("property"); };

  const sales: { bbl: string; ask: number; offer?: { price: number; expiresM: number } }[] = [];
  // YOUR OWN KNOCKS, and only yours. This list used to carry the inbound calls
  // too, which was right while their only other home was a pop-up. They have a
  // page now — Marketplace prints the whole offering memorandum and the lapse
  // clock for each one — and two lists of the same files is one list the player
  // has to choose between. The desk keeps what the desk is for: the doors you
  // knocked on yourself, where an owner has given you a number.
  const calls = Object.entries(game.approaches)
    .filter(([bbl, a]) => !a.refused && !a.inbound && !game.holdings[bbl] && (a.ask || a.reserve))
    .map(([bbl, a]) => ({
      bbl,
      ask: a.ask,
      blind: a.ask === undefined && a.reserve !== undefined,
      lapseM: approachLastM(a),
    }))
    .sort((a, b) => a.lapseM - b.lapseM);
  const inbound = liveBrokerCalls(game);
  for (const h of Object.values(game.holdings)) {
    if (h.sale) sales.push({ bbl: h.bbl, ask: h.sale.ask, offer: h.sale.offer });
  }
  // one buyer's offer or contract has a card, answered there; bids still coming in are rows of a table, and so is an offer your broker has
  const onOffer = (bbl: string) => { const s = game.holdings[bbl]?.sale; return !!s?.offer && !s.bids?.some((b) => !b.dropped) && !offerWithBroker(game, s); };
  const saleCount = sales.length + (game.portfolioSale ? 1 : 0);
  const liveCount = Object.keys(game.talks ?? {}).length
    + (game.asks ?? []).filter((a) => !game.holdings[a.bbl]?.groundLeased).length
    + game.lois.filter((l) => loiNeedsPrincipal(game, l)).length;
  const openCount = liveCount + calls.length;
  const quietDesk = openCount === 0 && inbound.length === 0;
  const jobCount = Object.keys(game.developments).length;
  // Your sales opens first only when a buyer waits for an answer there, or when there is nothing else.
  const answers = packageBidsForYou(game).length > 0 || sales.some(({ bbl }) => buyerWaits(game, game.holdings[bbl]));
  const first = answers || (saleCount > 0 && openCount === 0) ? "sales" : "live";
  const [desk, setDesk] = useState<"live" | "sales" | "build">(first);
  // (the page stays up behind the others: it comes back on the tab it was left on, unless a notice asks for another)
  // SENT HERE FOR ONE DEAL (Counter on the desk strip, a notice, Next due): show
  // the tab it is on, bring its card into view and outline it for a moment.
  const room = useRef<HTMLDivElement>(null);
  const loiFocusId = useStore((s) => s.loiFocusId);
  const pageJump = useStore((s) => s.pageJump);
  const [card, setCard] = useState<string | null>(null);
  useEffect(() => {
    const to = loiFocusId !== null ? dealOf(`loi:${loiFocusId}`) : pageJump ? dealOf(pageJump) : null;
    if (!to) return;
    setDesk(to.desk);
    setCard(to.card);
    if (loiFocusId === null) useStore.setState({ pageJump: null });
  }, [loiFocusId, pageJump]);
  useEffect(() => {
    if (!card) return;
    // after the page's own scroll to the top
    const t = window.setTimeout(() => {
      const el = room.current?.querySelector(`[data-deal="${card}"]`);
      el?.scrollIntoView({ block: "center" });
      el?.classList.add("deal-lit");
      window.setTimeout(() => el?.classList.remove("deal-lit"), 4000);
      setCard(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [card, desk]);

  return (
    <div ref={room}>
      {(game.exchanges ?? []).map((ex, i) => (
        <div key={i} className="hint exchange-clock">
          <Gloss term="1031 exchange">1031 exchange</Gloss>{ex.what ? ` (${ex.what})` : ""}: buy {usd(Math.max(0, ex.minPrice - (ex.replaced ?? 0)))} more property by {monthLabel(ex.deadlineM)} to defer {usd(exchangeTaxAtRisk(ex))} tax. Any shortfall is taxed.
        </div>
      ))}
      <div className="deals-bar">
        <ViewSwitch<"live" | "sales" | "build"> label="Deals" on={desk} set={setDesk} views={[
          { id: "live", label: "Open deals", n: openCount },
          { id: "sales", label: "Your sales", n: saleCount },
          { id: "build", label: "Construction", n: jobCount },
        ]} />
        <span className="controls-end">
          <Menu label="More" items={[{ label: "Take unsolicited offers", tick: true, on: !game.noUnsolicited, act: () => useStore.getState().setNoUnsolicited(!game.noUnsolicited) }]} />
        </span>
      </div>
      {/* One column: the live desk is a single <section>, and the two-column
          grid left the right half of the room empty. */}
      <div className="deals-grid deals-one">

      {/* AN EMPTY DESK IS ONE CARD, NOT THREE EMPTY HEADINGS. With nothing
          live the room printed "On the table · 0", "Letters of intent · 0" and
          "Doors you knocked on · 0", each with its own sentence, and the
          section rail above made chips for all three. One card says where
          deals come from and offers the two doors that start one. */}
      {desk === "live" && quietDesk && (
        <section className="empty-desk">
          <div className="empty-desk-title">No open deals</div>
          <div className="btn-row">
            <button className="btn btn-buy" onClick={() => setPage("market")}>Open Market</button>
            {Object.keys(game.holdings).length > 0 && <button className="btn" onClick={() => setPage("leasing")}>Open Leasing</button>}
          </div>
        </section>
      )}
      {desk === "live" && !quietDesk && <section>
        {/* EVERYTHING ON THE TABLE, contracts first — because a contract has
            a clock on it and a conversation does not. This used to be able to
            show exactly one row, since the game could only hold one. */}
        {(() => {
          const live = Object.values(game.talks ?? {})
            .sort((a, b) => (b.agreed ? 1 : 0) - (a.agreed ? 1 : 0) || (a.closeByM ?? 1e9) - (b.closeByM ?? 1e9));
          // AN EMPTY SECTION IS NO SECTION: the heading only when there is a deal under it.
          if (!live.length) return null;
          return (
            <>
              <ContractCash />
              <div className="page-section">Offers and contracts</div>
              <table className="tb deals-talks">
                <thead><tr><th>Property</th><th>Status</th><th className="n">Price</th><th className="n">Your offer</th><th className="n">Deposit</th><th /></tr></thead>
                <tbody>
                  {live.map((t) => (
                    <tr key={t.bbl} data-deal={`talks:${t.bbl}`}>
                      <td><button type="button" className="tb-link" onClick={() => go(t.bbl)}>{parcels[t.bbl]?.address ?? t.bbl}</button> <HistoricChip game={game} bbl={t.bbl} /><div className="dim">{t.sellerName}</div></td>
                      <td>{t.agreed ? <>Close by <b>{monthLabel((t.closeByM ?? game.month + 1) - 1)}</b></>
                        : t.final ? "Final price" : t.round >= t.maxRounds ? "Last round" : `Round ${t.round} of ${t.maxRounds}`}</td>
                      <td className="n"><b>{usdExact(t.agreed ? t.agreedPrice ?? t.theirPrice : t.theirPrice)}</b></td>
                      <td className="n">{t.agreed ? "" : usdExact(t.yourPrice)}</td>
                      <td className="n">{usd(t.agreed ? t.deposit ?? 0 : depositAt(t.theirPrice))}<div className="dim">{t.agreed ? "lost if not closed" : "to accept, non-refundable"}</div></td>
                      <td className="n deals-acts">
                        <button type="button" className={"btn btn-sm" + (t.agreed ? " btn-buy" : "")} onClick={() => go(t.bbl)}>{t.agreed ? "Choose financing" : "Open"}</button>
                        {!t.agreed && <TalkAnswer game={game} parcels={parcels} bbl={t.bbl} price={t.theirPrice} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          );
        })()}
        {/* TENANTS ASKING. Mid-lease relief letters — deliberately cards on
            this desk and never pop-ups: with thirty tenants a modal per ask
            would be a fire alarm every quarter. Both buttons are the whole
            decision; the letter lapses in three months and a lapse is a no. */}
        {(() => {
          const asks = (game.asks ?? []).filter((a) => !game.holdings[a.bbl]?.groundLeased);
          if (!asks.length) return null;
          const funds = fundableNow(game, parcels);
          return (
          <>
            <div className="page-section">Tenant requests, {asks.length}</div>
            <div className="mini-list">
              {asks.map((a) => {
                const rec = resolveRec(parcels, game, a.bbl);
                const monthsLeft = a.expiresM - game.month;
                const yrsIn = Math.floor((game.month - a.tenantStartM) / 12);
                const addYrs = Math.round(a.addM / 12);
                const read = askRead(game, a.id);
                const legal = read?.legal ?? 0;
                const endM = game.holdings[a.bbl]?.tenants.find((t) => t.name === a.name && t.startM === a.tenantStartM)?.endM;
                return (
                  <div key={a.id} data-deal={`tenant-ask:${a.id}`} className="deal" style={{ marginBottom: 16 }}>
                    <div className="deal-head">
                      {a.name}{yrsIn >= 8 ? `, tenant ${yrsIn} yr` : ""}, {rec?.address ?? a.bbl}
                    </div>
                    <div className="grid">
                      {a.kind === "giveback" ? (
                        <>
                          <Row k="Give back" v={`${sf(a.giveSf ?? 0)} of ${sf(a.sf)}`} strong />
                          <Row k="Rent lost" v={`${usd(Math.round(a.currentPsf * (a.giveSf ?? 0)))}/yr`} />
                        </>
                      ) : (
                        <>
                          <Row k="Rent relief" v={`$${a.currentPsf.toFixed(2)} to $${a.askPsf.toFixed(2)}/sf`} strong />
                          <Row k="Extension" v={`${addYrs} yr`} />
                          <Row k="Rent lost" v={`${usd(Math.round((a.currentPsf - a.askPsf) * a.sf))}/yr on ${sf(a.sf)}`} />
                        </>
                      )}
                      <Row k="If declined" v={`${a.kind === "giveback" ? `Pays for all ${sf(a.sf)}` : `Pays the full $${a.currentPsf.toFixed(2)}/sf`}${endM !== undefined ? ` to ${monthLabel(endM)}` : ""}`} />
                      {read && <Row k="Tenant's money, est." v={moneyLasts(a, read)} title={MONEY_RESTS_ON} bad={read.leastM !== null && read.leastM < 12} />}
                      {read && read.no !== null && <Row k="Avg net rent, est." v={`$${(read.yes ?? 0).toFixed(2)}/sf granted, $${read.no.toFixed(2)} declined`} title="Over the lease offered: the rent while the tenant's money lasts, then the space re-let." />}
                      <Row k="Answer by" v={`${monthLabel(a.expiresM - 1)}${monthsLeft <= 1 ? " (this month)" : ""}, no answer declines`} bad={monthsLeft <= 1} />
                    </div>
                    <details className="more-fold"><summary>More</summary>
                      <Facts rows={[
                        a.kind === "giveback" && ["Space condition", "Needs work before re-leasing"],
                        read && read.market !== null && ["Market rent", `$${read.market.toFixed(2)}/sf`],
                        read && read.no !== null && ["Re-letting, est.", `${usd(read.reletCost ?? 0)}, ${Math.round(read.waitM ?? 0)} mo empty`],
                        read && ["Credit", CREDIT_LABEL[read.credit]],
                      ]} />
                    </details>
                    {funds < legal && <div className="loi-line neg">Legal {usd(legal)}, cash and credit {usd(funds)}.</div>}
                    <div className="btn-row">
                      <button className="btn btn-sm btn-buy" disabled={funds < legal} onClick={() => useStore.getState().answerAsk(a.id, "grant")}>
                        {a.kind === "giveback" ? "Take space back" : "Grant relief"}, {usd(legal)} legal
                      </button>
                      <button className="btn btn-sm" onClick={() => useStore.getState().answerAsk(a.id, "decline")}>
                        Decline
                      </button>
                      {read && read.fid !== null && <button className="btn btn-sm" onClick={() => useStore.getState().openBiz(read.fid!, true)}>Financials</button>}
                      <button className="btn btn-sm" onClick={() => go(a.bbl)}>Open building</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
          );
        })()}
        {(() => {
          // Only letters the owner answers — auto-lease and leased-fee paper is quiet.
          const desk = game.lois.filter((l) => loiNeedsPrincipal(game, l));
          if (!desk.length) return null;
          return (
            <>
        <div className="page-section">
          LOIs, {desk.length}
        </div>
        <LoiGrid lois={desk} go={go} />
            </>
          );
        })()}
        {/* HOW THEY ANSWERED. A counter used to resolve into a toast that was
            gone in three seconds and a card that vanished off the grid — so the
            most consequential leasing decision in the game left no account of
            itself. What you asked, what they did, and what it was worth. */}
        {!!game.leaseReplies?.length && (
          <>
            <Fold id="deals:replies" title={`Counter results, ${game.leaseReplies.length}`}><div className="mini-list">
              {game.leaseReplies.map((r, i) => {
                const delta = (r.theirRentPsf - r.askedRentPsf) * r.sf;
                const free = (m = 0) => `${m || "no"} mo free`;
                const askedFree = r.askedFreeM ?? 0, gotFree = r.theirFreeM ?? askedFree;
                return (
                  <button key={i} className="neighbor" onClick={() => go(r.bbl)}>
                    <span className="neighbor-addr">
                                            {r.name}
                      <span className="dim">, {r.address}</span>
                    </span>
                    <span className="neighbor-meta mono">
                      {r.outcome === "took"
                        ? `Accepted $${r.askedRentPsf.toFixed(2)}/sf${askedFree ? `, ${free(askedFree)}` : ""}, ${usd(r.askedRentPsf * r.sf)}/yr on ${sf(r.sf)}`
                        : r.outcome === "walked"
                          ? `Walked at $${r.askedRentPsf.toFixed(2)}/sf${r.askedNetPsf !== undefined ? `, $${r.askedNetPsf.toFixed(2)} net effective, market $${r.marketPsf.toFixed(2)}` : ""}, ${sf(r.sf)}`
                          : `Final $${r.theirRentPsf.toFixed(2)}/sf vs your $${r.askedRentPsf.toFixed(2)}${askedFree !== gotFree ? `, ${free(gotFree)} vs ${askedFree}` : ""}, ${delta < 0 ? "−" : "+"}${usd(Math.abs(delta))}/yr`}
                      {", "}{monthLabel(r.m)}
                    </span>
                  </button>
                );
              })}
            </div></Fold>
          </>
        )}
        {/* An off-market approach that you set aside has to be findable, or
            "Not now" is the same as "never" — and a number an owner gave you is
            a live deal whether or not you looked at it today. */}
        {calls.length > 0 && <div className="page-section">Owners contacted, {calls.length}</div>}
        {calls.length > 0 && <div className="mini-list">
          {calls.map((c) => (
            <button key={c.bbl} className="neighbor" onClick={() => go(c.bbl)}>
              <span className="neighbor-addr">{parcels[c.bbl]?.address ?? c.bbl} <HistoricChip game={game} bbl={c.bbl} /></span>
              <span className="neighbor-meta">
                {c.blind ? "Open to offers" : `Asks ${usd(c.ask!)}`}, until {monthLabel(c.lapseM)}{c.lapseM <= game.month ? " (this month)" : ""}
              </span>
            </button>
          ))}
        </div>}
        {/* The other direction of the same channel, and it is somebody else's
            clock. One line, pointing at the page that holds the file — not a
            second copy of it. */}
        {inbound.length > 0 && (
          <div className="hint" style={{ cursor: "pointer" }} onClick={() => useStore.getState().setPage("market")}>
            Off market offers, <strong>{inbound.length}</strong>. {inbound.length === 1 ? "Expires" : "First expires"} <b>{monthLabel(inbound[0].lapseM)}</b>. View on Market
          </div>
        )}
      </section>}

      {desk === "live" && <OwnerLetters game={game} go={go} />}

      {desk === "sales" && <section>
        {/* EVERYTHING YOU ARE SELLING, ON THE DESK YOU SELL FROM.
            A book of buildings in the market was visible only on the Portfolio
            page, behind the bundling tool that created it — so the one screen
            called "Deals" could show you four individual listings and be
            silent about the largest transaction you had open. A portfolio is a
            sale in progress; it goes with the sales in progress, and the whole
            desk comes with it so the bid can be answered from here. */}
        {saleCount === 0 && <div className="dim">No sales</div>}
        {(sales.some((sl) => !game.holdings[sl.bbl].sale?.unsolicited) || !!game.portfolioSale && !game.portfolioSale.unsolicited) && <CounterOrder />}
        {game.portfolioSale && <div style={{ marginBottom: 16 }}><PortfolioSaleDesk bundle={[]} clear={() => { /* nothing to clear: not bundling here */ }} /></div>}
        {sales.filter((sl) => onOffer(sl.bbl)).map((sl) => <SaleOfferCard key={sl.bbl} bbl={sl.bbl} ask={sl.ask} go={go} />)}
        {sales.some((sl) => !onOffer(sl.bbl)) && <SalesTable bbls={sales.map((sl) => sl.bbl).filter((b) => !onOffer(b))} go={go} />}
      </section>}

      {desk === "build" && <section>
        <DevJobs go={(bbl) => useStore.getState().openProperty(bbl, "build")} />
      </section>}

      {/* The Watch tab that sat here listed leases rolling within a year and
          loans ballooning — the Leasing desk's roll and the Debt desk's wall,
          a third time each. Deals is where things are negotiated; the docket
          on the map is where a clock that wants you is flagged. */}
      </div>
    </div>
  );
}

// The credit window, in words rather than an index nobody can calibrate.

/**
 * EVERY JOB IN THE GROUND, ON THE DESK (cleanup plan §3, PR 9). Development
 * had no place of its own: a job showed as one line in the book and its
 * figures lived on the building's Build tab. One row a job, every figure a
 * field the engine keeps on the `Development` record (types.ts) — the same
 * reads the new shell's Pipeline › Building table makes.
 */
function DevJobs({ go }: { go: (bbl: string) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  // one read of a job, shared with the property file's job bench (file/job.ts): the two cannot disagree
  const jobs = Object.values(game.developments).sort((a, b) => a.deliverM - b.deliverM).map((d) => jobRead(game, parcels, d));
  if (!jobs.length) return <div className="dim">No projects</div>;
  return (
    <>
      <table className="tbl">
        <thead>
          <tr>
            <th>Address</th>
            <th>Use</th>
            <th className="num">Budget</th>
            <th className="num">Spent</th>
            <th className="num">Contingency used</th>
            <th className="num">Interest reserve used</th>
            <th className="num">Opens</th>
            <th className="num">Pre-leased</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => {
            const d = j.d;
            return (
              <tr key={j.bbl} onClick={() => go(j.bbl)} style={{ cursor: "pointer" }}
                title={`${d.floors} floor${d.floors === 1 ? "" : "s"}, ${sf(d.sf)}${j.setbacks > 0 ? `, ${j.setbacks} site problem${j.setbacks === 1 ? "" : "s"}` : ""}`}>
                <td>
                  <OwnerMark game={game} bbl={j.bbl} />{j.address}
                  {j.stalled && <span className="neg" title={`Construction lender failed.${j.replaceM !== null ? ` Replacement lender possible ${monthLabel(j.replaceM)}.` : ""}`}>, stopped, no lender</span>}
                </td>
                <td>{devUseLabel(d.use, d.mix, d.floors)}</td>
                <td className="num">{usd(j.budget)}</td>
                <td className="num" title={usd(j.spent)}>{shareOf(j.spent, j.budget)}</td>
                <td className={"num" + (j.contingencyOf > 0 && j.contingencyUsed >= j.contingencyOf ? " neg" : "")}
                  title={`${usd(j.contingencyUsed)} of ${usd(j.contingencyOf)}`}>
                  {shareOf(j.contingencyUsed, j.contingencyOf)}
                </td>
                <td className={"num" + (j.reserveOf > 0 && j.reserveUsed >= j.reserveOf ? " neg" : "")}
                  title={`${usd(j.reserveUsed)} of ${usd(j.reserveOf)}`}>
                  {shareOf(j.reserveUsed, j.reserveOf)}
                </td>
                <td className="num">{monthLabel(j.deliverM)}</td>
                <td className="num" title={j.preletSf > 0 ? `${sf(j.preletSf)} of ${sf(d.sf)}` : undefined}>{shareOf(j.preletSf, d.sf)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
