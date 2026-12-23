import { OwnerMark } from "@/ui/kit/Owner";
import { FirmLink } from "@/ui/FirmLink";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameState, LOI } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { lettersTo, useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL } from "@/shared/types";
import { contractNoiYr, resolveRec, asIfOwned, recoveryOf, capRateFor, ownedHoldingValue, useRentableSf } from "@/iface/gen/value";
import { approachLastM } from "@/iface/gen/acquire";
import { leasableUses, minLettableSf, useVacantSf, bumpOf, exclusiveFeeRate, netEffectivePsf, loiNeedsPrincipal, loiOutcome, letterView, preleasedShare } from "@/iface/gen/leasing";
import { counterFrom, exchangeTaxAtRisk } from "@/iface/gen/actions";
import { fundableNow, spendable } from "@/iface/gen/credit";
import { cashToClose } from "@/ui/afford";
import { usd, sf, pctSigned } from "@/ui/format";
import { PortfolioSaleDesk } from "@/ui/panels/PortfolioPage";
import { liveBrokerCalls } from "@/ui/panels/broker";
import { Row, apMid, devUseLabel } from "@/ui/panels/shared";
import { LoiCounterDraft, LoiHero, letterRead, loiMarketPsf, openingNe, cannotSign, signingFunds } from "@/ui/panels/LoiNegotiate";
import { SaleAcceptConfirm, exchangeLine } from "@/ui/panels/SaleConfirm";
import { priceVerdict } from "@/ui/panels/ValueBridge";
import { Gloss } from "@/ui/Glossary";
import { jobRead, shareOf } from "@/ui/panels/file/job";
import { closing, closingWords, type Closing } from "@/ui/saleClose";
import { atClosing, COUNTER_RULE, counterAt, CREDIT_WORDS, leasingDeskName, loiRead, saleOfferRead, vsAsk } from "@/ui/advisor";
import { useNativeReads } from "@/state/nativeReads";
import { nativeReadsVersion } from "@/iface/runtime";
import { tenantTrade } from "@/ui/econView";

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
        if (g.length === 1) return <LoiCard key={g[0].id} loi={g[0]} go={go} />;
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
            <div className="loi-same-h">{g.length} letters for the same space. You can sign only one. <span className="loi-best-key">●</span> marks the better figure.</div>
            <div className="loi-same-row" style={{ gridTemplateColumns: `repeat(${g.length}, minmax(0, 1fr))` }}>
              {g.map((l, i) => <LoiCard key={l.id} loi={l} go={go} best={best[i]} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The terms of a letter in one phrase: "$20.00/sf, $10/sf of fit-out, 2 months free, up 2.50% a year". */
function letterTerms(rent: number, ti?: number, free?: number, bump?: number): string {
  return [`$${rent.toFixed(2)}/sf`, ti ? `$${ti}/sf of fit-out` : ti === 0 ? "no fit-out" : "",
    free ? `${free} month${free === 1 ? "" : "s"} free` : "", bump !== undefined ? `up ${bump.toFixed(2)}% a year` : ""].filter(Boolean).join(", ");
}

export function LoiCard({ loi, go, best }: { loi: import("@/shared/types/engine/types").LOI; go: (bbl: string) => void; best?: Set<string> }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const loiFocusId = useStore((s) => s.loiFocusId);
  const { respondLoi, setLoiFocus } = useStore.getState();
  const rec = parcels[loi.bbl];
  const [countering, setCountering] = useState(loiFocusId === loi.id);
  useEffect(() => {
    if (loiFocusId === loi.id) {
      setCountering(true);
      setLoiFocus(null);
    }
  }, [loiFocusId, loi.id, setLoiFocus]);
  const h = game.holdings[loi.bbl];
  const market = loiMarketPsf(game, parcels, loi);
  const fee = exclusiveFeeRate(h, loi);
  const pre = loi.kind === "prelease";
  // Whether signing borrows on the line, or cannot be paid for at all: the same
  // test the pop-up card runs.
  const funds = signingFunds(game, parcels, loi);
  const short = funds.short > 0;
  const prevRent = loi.kind === "renewal" && loi.tenantIdx !== undefined ? h?.tenants[loi.tenantIdx]?.rentPsf : undefined;
  const final = loi.stage === "countered";
  const theirNe = openingNe(loi);
  const bump = bumpOf(loi);
  const nowNe = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bump);
  const F = useMemo(() => loiFigures(game, parcels, loi), [nativeReadsVersion(), game, parcels, loi]);
  const sign = {
    label: pre ? "Sign · nothing to pay today" : short && funds.ok ? `Borrow ${usd(funds.short)} and sign` : F.fund ? "Sign · the fund pays" : `Sign · ${usd(F.cost)}`,
    title: pre ? "The lease starts when the building opens. You pay nothing today." : short && funds.ok ? `Borrows ${usd(funds.short)} on your line of credit` : undefined,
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
        <div className="loi-line loi-prelease" title="A tenant offers to rent space in a building you are still building. If you sign, the space is theirs, and the lease starts the month the building opens. You pay the fit-out and commission then, and receive the deposit. They pay a little less rent because the building may be late.">
          <b>Pre-lease</b> · still being built, opens {monthLabel(loi.deliverM ?? game.month)}
        </div>
      )}
      <LoiHero loi={loi} />
      <div className="loi-line loi-who">
        <b title={loi.name}>{loi.name}</b> <span className="chip loi-credit mono" title={CREDIT_WORDS}>{CREDIT_LABEL[loi.credit]}</span> <span className="dim">{tenantTrade(game, loi)}</span>
        {loi.kind === "renewal" && <span className="chip chip-renewal">RENEWAL</span>}
        {loi.kind === "expansion" && <span className="chip chip-expansion">EXPANSION</span>}
        {loi.referred && <span className="chip" title="Your leasing team passed this one to you: it is outside the limits you set">PASSED TO YOU</span>}
        {rivalsOnTour > 0 && <span className="chip" title="These tenants want the same space. You can sign only one.">{rivalsOnTour + 1} FOR SAME SPACE</span>}
        {final && <span className="chip" title="Their last word: sign or decline">FINAL</span>}
      </div>
      {loi.kind === "renewal" && prevRent !== undefined && prevRent > 0 && (() => {
        const offer = loi.openRentPsf ?? loi.rentPsf;
        const d = Math.round((offer / prevRent - 1) * 100);
        return (
          <div className="loi-line dim" title={`They pay $${prevRent.toFixed(2)}/sf now and offer $${offer.toFixed(2)}/sf`}>
            {d === 0 ? "Offers the rent they pay now" : `Offers ${Math.abs(d)}% ${d < 0 ? "less" : "more"} than the rent they pay now`}
          </div>
        );
      })()}
      {loi.kind === "expansion" && (
        <div className="loi-line dim">Your tenant wants more space. Both leases would end the same month.</div>
      )}
      {/* THE CARD IS FIGURES (UI_IMPROVEMENTS_PLAN §3): what it pays against
          the market, what it is worth, what it costs, what it leaves. Every
          number is the engine's: netEffectivePsf, loiMarketPsf, loiOutcome,
          loiSigningBill. The desk's sentence rides on the first figure's hover. */}
      {(() => {
        const read = loiRead(game, parcels, loi);
        const mark = (k: string) => (best?.has(k) ? " loi-best" : "");
        const vs = F.vsMkt;
        return (
          <div className="loi-figs">
            <div className={"loi-fig loi-fig-lead" + mark("vsMkt")} title={read ? `${read} · ${leasingDeskName(game, loi.bbl)}` : `$${F.ne.toFixed(2)}/sf after free rent and fit-out, against $${F.market.toFixed(2)} for the market measured the same way`}>
              <span className="loi-fig-k">Rent vs market</span>
              <b className={"mono" + (vs < -0.1 ? " warn" : "")}>{pctSigned(vs, 0)}</b>
              <i className="loi-bar" aria-hidden><i style={{ left: "50%", width: `${Math.min(50, Math.abs(vs) * 250)}%`, transform: vs < 0 ? "translateX(-100%)" : undefined }} /></i>
            </div>
            <div className={"loi-fig" + mark("ne")} title={`The rent after free months and fit-out. The letter says $${loi.rentPsf.toFixed(2)}/sf a year (${recoveryOf(loi) === "nnn" ? "the tenant also pays taxes, insurance and running costs" : recoveryOf(loi) === "base" ? "the tenant pays only the rise in running costs after the first year" : "you pay the running costs"}), up ${bump.toFixed(2)}% a year, ${loi.tiPsf > 0 ? `you pay $${loi.tiPsf}/sf of fit-out` : "no fit-out"}, ${loi.freeM > 0 ? `${loi.freeM} month${loi.freeM === 1 ? "" : "s"} free` : "no free months"}.${!final && Math.abs(theirNe - nowNe) > 0.05 ? ` Their first letter came to $${theirNe.toFixed(2)}/sf.` : ""}`}>
              <span className="loi-fig-k">Net effective</span><b className="mono">${F.ne.toFixed(2)}/sf</b>
            </div>
            <div className={"loi-fig" + mark("contract")} title="All the rent they would pay over the lease, with its yearly rises and free months">
              <span className="loi-fig-k">Total rent</span><b className="mono">{usd(F.contract)}</b>
            </div>
            {pre ? (
              <div className={"loi-fig" + mark("cost")} title={`Fit-out and ${fee ? "your exclusive broker's fee" : "the broker's commission"}, paid the month the building opens, from the loan's lease-up reserve first. You pay nothing today.`}>
                <span className="loi-fig-k">When it opens</span><b className="mono">{usd(F.cost)}</b>
              </div>
            ) : (
              <div className={"loi-fig" + mark("cost")} title={`What leaves your cash today: fit-out, a dividing wall if one is needed and ${fee ? "your exclusive broker's fee" : "the broker's commission"}, less the tenant's deposit`}>
                <span className="loi-fig-k">To sign</span><b className={"mono" + (short ? " neg" : "")}>{F.fund ? "fund pays" : usd(F.cost)}</b>
              </div>
            )}
            <div className={"loi-fig" + mark("occAfter")} title={pre ? `With this letter ${Math.round(F.occAfter * 100)}% of the space is leased before the building opens, for ${F.waltAfter.toFixed(1)} years on average (WALT)` : `With this lease ${Math.round(F.occAfter * 100)}% of the building is let, and its leases have ${F.waltAfter.toFixed(1)} years left on average (WALT)`}>
              <span className="loi-fig-k">After signing</span><b className="mono">{Math.round(F.occAfter * 100)}% let</b><em>leases {F.waltAfter.toFixed(1)} years</em>
            </div>
            <div className="loi-fig">
              <span className="loi-fig-k">Answer by</span>
              <b className={"mono" + (loi.expiresM - 1 - game.month <= 1 ? " neg" : "")}>{monthLabel(loi.expiresM - 1)}</b>
              {loi.expiresM - 1 <= game.month && <em className="neg">this month</em>}
            </div>
          </div>
        );
      })()}
      {/* THE CONVERSATION, on the card. When they come back at you the card
          used to silently overwrite the terms with the new ones, so there was
          no way to see what your counter had actually achieved. */}
      {final && loi.askedRentPsf !== undefined && (
        <div className="loi-line mono" style={{ color: "#7a5c1e" }}>
          You asked {letterTerms(loi.askedRentPsf, loi.askedTiPsf, loi.askedFreeM, loi.askedBumpPct)}
          {loi.openRentPsf !== undefined ? ` (their first offer was $${loi.openRentPsf.toFixed(2)})` : ""}.
          {" "}Their last word: {letterTerms(loi.counterRentPsf ?? loi.rentPsf, loi.counterTiPsf, loi.counterFreeM, loi.counterBumpPct)}.
        </div>
      )}
      {countering && !final && !loi.countered && (
        <LoiCounterDraft
          loi={loi}
          market={market}
          sign={sign}
          onSend={(c) => { respondLoi(loi.id, "counter", short, c); setCountering(false); }}
          onBack={() => setCountering(false)}
        />
      )}
      {/* TOURING WITH YOUR COUNTER (leasing.ts respondLOI): their letter is off
          the table while they look at their other options; the answer comes on
          its month. Passing withdraws the counter and lets them go. */}
      {loi.awaitM !== undefined && loi.pending && (
        <div className="loi-line" title="They are comparing your terms with other buildings.">
          Your counter is with them: {letterTerms(loi.pending.rentPsf, loi.pending.tiPsf, loi.pending.freeM)}. They answer in {monthLabel(loi.awaitM)}.
        </div>
      )}
      {!countering && loi.awaitM !== undefined && (
        <div className="btn-row">
          <button className="btn" title="They look for space elsewhere" onClick={() => respondLoi(loi.id, "decline")}>Withdraw and decline</button>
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
  const { acceptOffer, declineOffer, counterSale, takeBid } = useStore.getState();
  const [counter, setCounter] = useState(0);
  const [countering, setCountering] = useState(false);
  const [acceptConfirm, setAcceptConfirm] = useState<null | { exchange?: boolean; bidIndex?: number }>(null);
  const h = game.holdings[bbl];
  const offer = h?.sale?.offer;
  const liveBids = (h?.sale?.bids ?? [])
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => !b.dropped);
  // signed, and nothing left to approve: a sale waiting for its closing month
  const signed = !!offer?.contract && !offer.held;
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
      {acceptConfirm && h && (() => {
        const px = acceptConfirm.bidIndex !== undefined
          ? liveBids.find((x) => x.i === acceptConfirm.bidIndex)!.b.price
          : offer!.price;
        return (
          <SaleAcceptConfirm
            address={parcels?.[bbl]?.address ?? bbl}
            price={px}
            close={closeNet(px)}
            exchangeNote={parcels ? exchangeLine(game, parcels, h, px) : null}
            contract={acceptConfirm.bidIndex !== undefined}
            onCancel={() => setAcceptConfirm(null)}
            onConfirm={() => {
              if (acceptConfirm.bidIndex !== undefined) takeBid(bbl, acceptConfirm.bidIndex, h?.sale?.bids?.[acceptConfirm.bidIndex]?.name);
              else acceptOffer(bbl);
              setAcceptConfirm(null);
            }}
          />
        );
      })()}
      <button className="loi-addr" onClick={() => go(bbl)}>{parcels?.[bbl]?.address ?? bbl}</button>
      {!signed && <div className="loi-line">
        {h?.sale?.unsolicited ? "You did not list this building" : <>You ask <b className="mono">{usd(ask)}</b></>}
        {h?.sale?.mode === "marketed" ? " · a broker shows it to buyers" : ""}
        {/* THE NUMBER EVERY BUYER CONVERTS YOUR ASK INTO before they answer the
            phone. It was on the property card and not here, which is the one
            screen you actually work your sales from. */}
        {(() => {
          const st = useStore.getState();
          const rec = st.parcels ? resolveRec(st.parcels, game, bbl) : null;
          if (!rec || !h || rec.class === "land" || !rec.bldgArea || ask <= 0) return null;
          // Re-assessed at the ask, because that is what a buyer's going-in cap
          // is struck on — see the offer card, which quotes the same way. On the
          // contract, not this month's cheque (value.ts contractNoiYr).
          const noi = contractNoiYr(rec, game.econ,
            asIfOwned(game, bbl, ask, { roll: h.tenants, occ: h.occ, cond: h.condition, condIdx: h.condIdx, resRentPsf: h.resRentPsf }, rec), game.month);
          if (noi <= 0) return null;
          const cap = (noi / ask) * 100;
          // This building's cap, and the ask against the appraisal (the Sell
          // slider's rule) — not the class index against an in-place yield (F20).
          const mkt = capRateFor(rec, game.econ, h.condition, h.condIdx);
          const v = priceVerdict(ask, apMid(bbl, ownedHoldingValue(game, st.parcels!, h)));
          return (
            <> · <Gloss term="cap rate">cap rate</Gloss> at that price <b className="mono">{cap.toFixed(2)}%</b>
              <span title="This building's market cap rate, and your price against the appraisal. A lower cap rate means a higher price.">, the market's {mkt.toFixed(2)}% · <span className={v === "above market" ? "neg" : ""}>priced {v}</span></span>
            </>
          );
        })()}
      </div>}
      {liveBids.length > 0 ? (
        <>
          <div className="loi-line">
            <b>{liveBids.length} bid{liveBids.length === 1 ? "" : "s"}</b>
            {" "}· best <b className="mono">{usd(liveBids[0].b.price)}</b> from <FirmLink name={liveBids[0].b.name} id={liveBids[0].b.firmId} />, {vsAsk(liveBids[0].b.price, ask)}
            {liveBids.length > 1 ? <> · second <span className="mono">{usd(liveBids[1].b.price)}</span></> : null}
          </div>
          <div className="btn-row">
            <button className="btn btn-buy" onClick={() => setAcceptConfirm({ bidIndex: liveBids[0].i })}>
              Accept {usd(liveBids[0].b.price)} from {liveBids[0].b.name}
            </button>
            <button className="btn" onClick={() => useStore.getState().openProperty(bbl, "deal")} title="Compare the bids, ask for final bids or counter">
              All bids…
            </button>
            <NetLine net={closeNet(liveBids[0].b.price)} />
          </div>
        </>
      ) : offer ? (
        <>
          <div className="loi-line">
            {signed ? <><b>Sold</b> to {offer.from ? <FirmLink name={offer.from} id={offer.firmId} /> : "the buyer"} for <b className="mono">{usd(offer.price)}</b> · closes {monthLabel(offer.expiresM)}</> : <>
              {offer.retrade ? <b className="neg">They cut their price · </b> : null}
              <b className="mono">{usd(offer.price)}</b> offered{offer.from ? <> by <FirmLink name={offer.from} id={offer.firmId} /></> : ""}
              {h?.sale?.unsolicited ? "" : `, ${vsAsk(offer.price, ask)}`} · expires {monthLabel(offer.expiresM)}
              {offer.cover ? <> · next best {usd(offer.cover.price)} from {offer.cover.from}</> : null}
            </>}
          </div>
          {!signed && h && parcels && (() => {
            // The broker's one line: the price against the appraisal and what it
            // cost, and the tax from the same waterfall Accept runs.
            const read = saleOfferRead(game, parcels, h, offer);
            return read ? (
              <div className="advisor-line">
                {read} <span className="advisor-desk">· Broker</span>
              </div>
            ) : null;
          })()}
          {/* A SIGNED CONTRACT IS NOT AN OFFER. It closes itself on its date;
              Decline and Counter on a deal you already signed were controls
              for a decision that no longer exists. Closing early is the one
              real choice. */}
          {signed && (
            <div className="btn-row">
              <button className="btn" onClick={() => setAcceptConfirm({})}>Close now</button>
              <NetLine net={closeNet(offer.price)} />
            </div>
          )}
          {!countering && !signed && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => setAcceptConfirm({})}>Accept {usd(offer.price)}</button>
              <button className="btn" onClick={() => declineOffer(bbl)}>Decline</button>
              {!offer.countered && !offer.retrade && offer.counterM !== game.month && (
                <button className="btn" onClick={() => { setCounter(suggested); setCountering(true); }}>Counter…</button>
              )}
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
                format={(v) => `${usd(v)} · +${(((v / offer.price) - 1) * 100).toFixed(1)}% on their offer`}
                marks={[
                  { at: Math.round(offer.price * 1.03), label: "+3%" },
                  { at: Math.round(offer.price * 1.08), label: "+8%" },
                  { at: ask, label: h?.sale?.unsolicited ? "their offer" : "your ask" },
                ]}
                hint={COUNTER_RULE}
              />
              <div className="btn-row">
                <button className="btn btn-buy" onClick={() => { counterSale(bbl, counter || suggested); setCountering(false); }}>
                  Counter at {counterAt(counter || suggested, offer.price)}
                </button>
                <button className="btn" onClick={() => setCountering(false)}>Back</button>
                <NetLine net={closeNet(counter || suggested)} lead="if they accept, " />
              </div>
            </>
          )}
          {!signed && (offer.countered ? <div className="loi-line dim">They agreed to your price. It is yours to accept.</div>
            : offer.counterM === game.month ? <div className="loi-line dim">They have answered your counter this month. You can counter again next month.</div> : null)}
        </>
      ) : (
        <div className="loi-line dim">
          {h?.sale?.callM !== undefined
            ? `Buyers are looking at it. Bids are due in ${monthLabel(h.sale.callM)}.`
            : "No offers yet."}
        </div>
      )}
    </div>
  );
}

/** What a sale at this price leaves you with on the closing day, beside the button that takes it. */
function NetLine({ net, lead = "" }: { net: Closing; lead?: string }) {
  return <span className={"deal-net" + (net.you < 0 && net.share < 1 ? " neg" : "")} title="After selling costs, the loan, any partner or investors, and tax">{lead}{closingWords(net, atClosing)}</span>;
}

/** Which tab of the page an attention key is answered on, and the card it means. */
function dealOf(key: string): { desk: "live" | "sales"; card: string } | null {
  const [kind, id] = key.split(":");
  if (kind === "loi" || kind === "tenant-ask") return { desk: "live", card: `${kind}:${id}` };
  if (kind === "talks" || kind === "contract") return { desk: "live", card: `talks:${id}` };
  if (kind === "offer" || kind === "sale-bids" || kind === "contract-close") return { desk: "sales", card: `sale:${id}` };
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
    let price = 0, need = 0, loans = 0;
    for (const t of agreed) {
      const px = t.agreedPrice ?? t.theirPrice;
      const c = cashToClose(game, parcels, t.bbl, px);
      const loan = c.usual ?? c.loan;
      price += px;
      need += Math.max(0, (loan ?? c.cash) - (t.deposit ?? 0));
      if (loan !== null) loans++;
    }
    return { n: agreed.length, price, need, loans };
  }, [nativeReadsVersion(), game, parcels]);
  if (!sum.n) return null;
  const have = spendable(game, parcels).total;
  const how = sum.loans === 0 ? "; no lender will lend" : sum.loans < sum.n ? ", with loans where a lender will lend" : sum.n === 1 ? " with a loan" : " with loans";
  return (
    <div className={"hint" + (sum.need > have ? " alarm" : "")} title="The deposits you have paid are already taken off">
      Under contract: {usd(sum.price)} · about {usd(sum.need)} cash needed{how} · you have {usd(have)} in cash and line of credit
    </div>
  );
}

/** The engine's legal bill for answering yes (month/autolease.rs answer_ask): 1% of a year of the rent it touches, $8,000 at least. */
const askLegal = (a: { kind?: string; askPsf: number; currentPsf: number; sf: number; giveSf?: number }) =>
  Math.max(8000, Math.round((a.kind === "giveback" ? a.currentPsf * (a.giveSf ?? 0) : a.askPsf * a.sf) * 0.01));

/** Your shortlist, written to in one go, and the owners who said no: with what they said, so nobody is asked twice. */
function OwnerLetters({ game, go }: { game: GameState; go: (bbl: string) => void }) {
  const parcels = useStore((s) => s.parcels)!;
  const [busy, setBusy] = useState(false);
  const n = lettersTo(game).length;
  const nos = Object.entries(game.approaches).filter(([bbl, a]) => a.refused && a.say && !game.holdings[bbl]).sort((a, b) => b[1].q - a[1].q);
  if (!n && !nos.length) return null;
  return (
    <>
      {n > 0 && <div className="hint" style={{ marginTop: 12 }}>
        {n} propert{n === 1 ? "y" : "ies"} on your shortlist {n === 1 ? "is" : "are"} not for sale. You can ask {n === 1 ? "the owner" : "all the owners at once"}.
        <div className="btn-row" style={{ marginTop: 6 }}>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { await useStore.getState().writeOwners(); } finally { setBusy(false); } }}>
            {busy ? "Writing…" : `Write to ${n} owner${n === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>}
      {nos.length > 0 && <div className="page-section" style={{ marginTop: 18 }}>Owners who said no · {nos.length}</div>}
      {nos.length > 0 && <div className="mini-list">
        {nos.map(([bbl, a]) => (
          <button key={bbl} className="neighbor" onClick={() => go(bbl)}>
            <span className="neighbor-addr">{parcels[bbl]?.address ?? bbl}</span>
            <span className="neighbor-meta">“{a.say}” · {monthLabel(a.q)}</span>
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
  const saleCount = sales.length + (game.portfolioSale ? 1 : 0);
  const liveCount = Object.keys(game.talks ?? {}).length
    + (game.asks ?? []).filter((a) => !game.holdings[a.bbl]?.groundLeased).length
    + game.lois.filter((l) => loiNeedsPrincipal(game, l)).length;
  const openCount = liveCount + calls.length;
  const quietDesk = openCount === 0 && inbound.length === 0;
  const jobCount = Object.keys(game.developments).length;
  // Your sales opens first only when a buyer waits for an answer there, or when there is nothing else.
  const buyerWaits = !!game.portfolioSale?.bids?.length || sales.some(({ bbl }) => {
    const { offer, bids } = game.holdings[bbl].sale!;
    return (!!offer && !(offer.contract && !offer.held)) || !!bids?.some((b) => !b.dropped);
  });
  const [desk, setDesk] = useState<"live" | "sales" | "build">(
    buyerWaits || (saleCount > 0 && openCount === 0) ? "sales" : "live",
  );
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
          <Gloss term="1031 exchange">1031 exchange</Gloss>{ex.what ? ` (${ex.what})` : ""}: buy {usd(Math.max(0, ex.minPrice - (ex.replaced ?? 0)))} more of property by {monthLabel(ex.deadlineM)} to put off {usd(exchangeTaxAtRisk(ex))} of tax.
          {" "}Any property counts, bought with cash or a loan. Buy less and part of the tax is due.
        </div>
      ))}
      <div className="btn-row" style={{ marginBottom: 10 }} role="tablist" aria-label="Deals desk">
        <button type="button" role="tab" aria-selected={desk === "live"}
          className={"btn" + (desk === "live" ? " btn-on" : "")}
          onClick={() => setDesk("live")}>
          {/* It said "Letters" over purchase negotiations, counter-asks and
              contracts as well as tenants' letters. */}
          Open deals · {openCount}
        </button>
        <button type="button" role="tab" aria-selected={desk === "sales"}
          className={"btn" + (desk === "sales" ? " btn-on" : "")}
          onClick={() => setDesk("sales")}>
          Your sales · {saleCount}
        </button>
        <button type="button" role="tab" aria-selected={desk === "build"}
          className={"btn" + (desk === "build" ? " btn-on" : "")}
          title="Development jobs in progress"
          onClick={() => setDesk("build")}>
          Building · {jobCount}
        </button>
        <button type="button"
          className={"btn btn-mini" + (game.noUnsolicited ? " btn-on" : "")}
          style={{ marginLeft: "auto" }}
          aria-pressed={!!game.noUnsolicited}
          title={game.noUnsolicited ? "Competitors cannot make offers on buildings you have not listed. Click to allow them." : "Stop competitors making offers on buildings you have not listed."}
          onClick={() => useStore.getState().setNoUnsolicited(!game.noUnsolicited)}>
          {game.noUnsolicited ? "Unasked offers blocked ✓" : "Block unasked offers"}
        </button>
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
          <div className="empty-desk-lines">
            <div><b>Buying:</b> make an offer on a building for sale, or ask any owner. You pay a deposit when a price is agreed.</div>
            {Object.keys(game.holdings).length > 0 && <div><b>Leasing:</b> tenants' offers for your empty space appear here.</div>}
            <div><b>Not listed yet:</b> brokers sometimes offer you a building first. Those are on Market.</div>
          </div>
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
              <div className="page-section">Offers and contracts · {live.length}</div>
              {live.map((t) => (
                <div key={t.bbl} data-deal={`talks:${t.bbl}`} className="hint" style={{ cursor: "pointer", marginBottom: 6 }} onClick={() => go(t.bbl)}>
                  <div>
                    <strong>{parcels[t.bbl]?.address ?? t.bbl}</strong>
                    {t.agreed ? (
                      <> · price agreed with {t.sellerName}: <b className="mono">{usd(t.agreedPrice ?? t.theirPrice)}</b> · deposit paid {usd(t.deposit ?? 0)} ·
                        close by <b>{monthLabel((t.closeByM ?? game.month + 1) - 1)}</b> or lose the deposit</>
                    ) : (
                      <> · {t.sellerName} asks <b className="mono">{usd(t.theirPrice)}</b> · you offered {usd(t.yourPrice)} ·{" "}
                        {t.final ? "their final price" : t.round >= t.maxRounds ? "last round" : `round ${t.round} of ${t.maxRounds}`}</>
                    )}
                  </div>
                  <button className={"btn btn-sm" + (t.agreed ? " btn-buy" : "")}
                    style={{ marginTop: 5 }}
                    onClick={(e) => { e.stopPropagation(); go(t.bbl); }}>
                    {t.agreed ? "Go to closing" : "Open the talks"}
                  </button>
                </div>
              ))}
              <ContractCash />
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
            <div className="page-section">Tenant requests · {asks.length}</div>
            <div className="mini-list">
              {asks.map((a) => {
                const rec = resolveRec(parcels, game, a.bbl);
                const monthsLeft = a.expiresM - game.month;
                const yrsIn = Math.floor((game.month - a.tenantStartM) / 12);
                const addYrs = Math.round(a.addM / 12);
                return (
                  <div key={a.id} data-deal={`tenant-ask:${a.id}`} className="deal" style={{ marginBottom: 8 }}>
                    <div className="deal-head">
                      {a.name}{yrsIn >= 8 ? ` · your tenant for ${yrsIn} years` : ""} · {rec?.address ?? a.bbl}
                    </div>
                    <div className="grid">
                      {a.kind === "giveback" ? (
                        <>
                          <Row k="They want" v={`to give back ${sf(a.giveSf ?? 0)} of their ${sf(a.sf)}`} strong />
                          <Row k="Rent you lose" v={`about ${usd(Math.round(a.currentPsf * (a.giveSf ?? 0)))} a year`} />
                          <Row k="That space" v="must be refitted before it can be let" />
                        </>
                      ) : (
                        <>
                          <Row k="They want" v={`their rent cut from $${a.currentPsf.toFixed(2)} to $${a.askPsf.toFixed(2)}/sf`} strong />
                          <Row k="In return" v={`they stay ${addYrs} more year${addYrs === 1 ? "" : "s"}`} />
                          <Row k="Rent you lose" v={`about ${usd(Math.round((a.currentPsf - a.askPsf) * a.sf))} a year on ${sf(a.sf)}`} />
                        </>
                      )}
                      <Row k="If you decline" v="the lease stays as it is, and the full rent makes them more likely to fail" />
                      <Row k="Answer by" v={`${monthLabel(a.expiresM - 1)}${monthsLeft <= 1 ? " (this month)" : ""} · no answer means no`} bad={monthsLeft <= 1} />
                    </div>
                    {funds < askLegal(a) && <div className="loi-line neg">You need {usd(askLegal(a))} to agree. Your cash and line of credit come to {usd(funds)}.</div>}
                    <div className="modal-actions">
                      <button className="btn btn-buy" title="Legal costs, paid today" disabled={funds < askLegal(a)} onClick={() => useStore.getState().answerAsk(a.id, "grant")}>
                        {a.kind === "giveback" ? "Take the space back" : "Cut the rent"} · {usd(askLegal(a))} legal
                      </button>
                      <button className="btn" onClick={() => useStore.getState().answerAsk(a.id, "decline")}>
                        Decline
                      </button>
                      <button className="btn" onClick={() => go(a.bbl)}>Open building</button>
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
          Letters from tenants · {desk.length}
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
            <div className="page-section" style={{ marginTop: 18 }}>How tenants answered your counters · last {game.leaseReplies.length}</div>
            <div className="mini-list">
              {game.leaseReplies.map((r, i) => {
                const delta = (r.theirRentPsf - r.askedRentPsf) * r.sf;
                const free = (m = 0) => `${m || "no"} month${m === 1 ? "" : "s"} free`;
                const askedFree = r.askedFreeM ?? 0, gotFree = r.theirFreeM ?? askedFree;
                return (
                  <button key={i} className="neighbor" onClick={() => go(r.bbl)}>
                    <span className="neighbor-addr">
                      {r.outcome === "took" ? "✓ " : r.outcome === "walked" ? "✕ " : "↩ "}
                      {r.name}
                      <span className="dim"> · {r.address}</span>
                    </span>
                    <span className="neighbor-meta mono">
                      {r.outcome === "took"
                        ? `accepted your $${r.askedRentPsf.toFixed(2)}/sf${askedFree ? `, ${free(askedFree)}` : ""} · ${usd(r.askedRentPsf * r.sf)} a year on ${sf(r.sf)}`
                        : r.outcome === "walked"
                          ? `walked away · you asked $${r.askedRentPsf.toFixed(2)}/sf, market $${r.marketPsf.toFixed(2)} · ${sf(r.sf)}`
                          : `came back at $${r.theirRentPsf.toFixed(2)}/sf, you asked $${r.askedRentPsf.toFixed(2)}${askedFree !== gotFree ? ` · ${free(gotFree)}, you offered ${askedFree}` : ""} · ${usd(Math.abs(delta))} a year ${delta < 0 ? "less" : "more"} than you asked`}
                      {" · "}{monthLabel(r.m)}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {/* An off-market approach that you set aside has to be findable, or
            "Not now" is the same as "never" — and a number an owner gave you is
            a live deal whether or not you looked at it today. */}
        {calls.length > 0 && <div className="page-section" style={{ marginTop: 18 }}>Your approaches · {calls.length}</div>}
        {calls.length > 0 && <div className="mini-list">
          {calls.map((c) => (
            <button key={c.bbl} className="neighbor" onClick={() => go(c.bbl)}>
              <span className="neighbor-addr">{parcels[c.bbl]?.address ?? c.bbl}</span>
              <span className="neighbor-meta">
                {c.blind ? "Waiting for your bid" : `asks ${usd(c.ask!)}`} · until {monthLabel(c.lapseM)}{c.lapseM <= game.month ? " (this month)" : ""}
              </span>
            </button>
          ))}
        </div>}
        {/* The other direction of the same channel, and it is somebody else's
            clock. One line, pointing at the page that holds the file — not a
            second copy of it. */}
        {inbound.length > 0 && (
          <div className="hint" style={{ cursor: "pointer" }} onClick={() => useStore.getState().setPage("market")}>
            Brokers offer you <strong>{inbound.length}</strong> building{inbound.length === 1 ? " that is" : "s that are"} not listed yet · {inbound.length === 1 ? "until" : "the first until"} <b>{monthLabel(inbound[0].lapseM)}</b> · see Market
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
        <div className="page-section">
          Sales in progress · {sales.length + (game.portfolioSale ? 1 : 0)}
        </div>
        {sales.length === 0 && !game.portfolioSale
          && <div className="dim">Nothing for sale. Open a building you own and choose Sell.</div>}
        {game.portfolioSale && <div style={{ marginBottom: 14 }}><PortfolioSaleDesk bundle={[]} clear={() => { /* nothing to clear: not bundling here */ }} /></div>}
        {sales.map((sl) => <SaleOfferCard key={sl.bbl} bbl={sl.bbl} ask={sl.ask} go={go} />)}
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
  if (!jobs.length) return <div className="dim">No projects. Open a lot you own and choose Build.</div>;
  return (
    <>
      <div className="page-section">Building · {jobs.length}</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Address</th>
            <th>Use</th>
            <th className="num" title="The whole cost as it stands today, price rises included">Budget</th>
            <th className="num" title="Paid to the builder so far, share of the budget">Spent</th>
            <th className="num" title="Money set aside for surprises: the share already used">Contingency used</th>
            <th className="num" title="The part of the loan that pays the loan's own interest while you build: the share already used">Interest reserve used</th>
            <th className="num" title="The month the building opens. It moves when the work is late.">Opens</th>
            <th className="num" title="Space already leased to tenants, share of the building">Pre-leased</th>
            <th title="The company doing the work">Builder</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => {
            const d = j.d;
            return (
              <tr key={j.bbl} onClick={() => go(j.bbl)} style={{ cursor: "pointer" }}
                title={`${d.floors} floor${d.floors === 1 ? "" : "s"} · ${sf(d.sf)}${j.setbacks > 0 ? ` · ${j.setbacks} problem${j.setbacks === 1 ? "" : "s"} on site so far` : ""}`}>
                <td>
                  <OwnerMark game={game} bbl={j.bbl} />{j.address}
                  {j.stalled && <span className="neg" title={`The bank lending for this job failed and has stopped paying.${j.replaceM !== null ? ` Another bank could take over in ${monthLabel(j.replaceM)}.` : ""}`}> · stopped, no lender</span>}
                </td>
                <td>{devUseLabel(d.use)}</td>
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
                <td>{j.gc ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
