import { FirmLink } from "@/ui/FirmLink";
import { useEffect, useMemo, useState } from "react";
import type { GameState, LOI } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { useStore } from "@/state/store";
import { monthLabel, CREDIT_LABEL } from "@/engine/types";
import { contractNoiYr, resolveRec, asIfOwned, recoveryOf, capRateFor, ownedHoldingValue } from "@/engine/value";
import { APPROACH_LIFE_M } from "@/engine/sim";
import { bumpOf, loiSigningCash, exclusiveFeeRate, netEffectivePsf, loiNeedsPrincipal, deskHoldsPen, deskMonthNow, previewTray, loiOutcome } from "@/engine/leasing";
import { counterFrom, exchangeTaxAtRisk, sellerCashAtClose } from "@/engine/actions";
import { usd, sf, pctSigned } from "@/ui/format";
import { PortfolioSaleDesk } from "@/ui/panels/PortfolioPage";
import { liveBrokerCalls } from "@/ui/panels/broker";
import { Row, apMid, devUseLabel } from "@/ui/panels/shared";
import { LoiCounterDraft, LoiHero, loiMarketPsf, openingNe } from "@/ui/panels/LoiNegotiate";
import { SaleAcceptConfirm } from "@/ui/panels/SaleConfirm";
import { priceVerdict } from "@/ui/panels/ValueBridge";
import { Gloss } from "@/ui/Glossary";
import { leasingDeskName, loiRead, saleOfferRead } from "@/ui/advisor";

/**
 * CLEAR THE TRAY AGAINST MY TERMS. With more than a couple of letters on the
 * desk, one pass reads all of them against your own number — what signs as
 * written, what gets countered, what cannot reach it, and what is yours to
 * decide (competing tours, expansions, the treasury) — and shows the three
 * piles before anything happens. Untick anything you want to answer by hand.
 * You still hold the pen; this is your Accept / Counter / Pass, in bulk.
 */
export function TrayClear() {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const [open, setOpen] = useState(false);
  const [skip, setSkip] = useState<number[]>([]);
  const rows = previewTray(game, parcels);
  if (rows.length < 2) return null;
  // RENEWALS BY BUILDING. A building's rolling year is one negotiation
  // pretending to be several; answer the lot against your terms in one go.
  const byBldg = new Map<string, number[]>();
  for (const r of rows) if (r.loi.kind === "renewal") byBldg.set(r.loi.bbl, [...(byBldg.get(r.loi.bbl) ?? []), r.loi.id]);
  const batches = [...byBldg.entries()].filter(([, ids]) => ids.length >= 2);
  const pile = (p: string) => rows.filter((r) => r.pile === p);
  const label: Record<string, string> = { sign: "Sign", counter: "Counter", pass: "Pass", yours: "Your call" };
  const counts = (["sign", "counter", "pass", "yours"] as const).map((p) => `${pile(p).length} ${label[p].toLowerCase()}`).join(" · ");
  return (
    <div className="agent-bar" style={{ display: "block", marginBottom: 8 }}>
      <div className="btn-row" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="agent-title">{rows.length} LOIs</div>
          <div className="agent-sub">{counts}</div>
        </div>
        <div className="btn-row">
          <button className="btn" onClick={() => setOpen((o) => !o)}>{open ? "Hide" : "Preview"}</button>
          <button className="btn btn-buy" onClick={() => { useStore.getState().clearTray(skip); setSkip([]); setOpen(false); }}>
            Apply leasing plan to all
          </button>
        </div>
      </div>
      {batches.map(([bbl, ids]) => (
        <div key={bbl} className="btn-row" style={{ marginTop: 6, justifyContent: "space-between" }}>
          <span className="agent-sub">{parcels[bbl]?.address ?? bbl} · {ids.length} renewals</span>
          <button className="btn" onClick={() => useStore.getState().clearTray(rows.map((r) => r.loi.id).filter((id) => !ids.includes(id)))}>
            Apply plan to all {ids.length}
          </button>
        </div>
      ))}
      {open && (["sign", "counter", "pass", "yours"] as const).map((p) => pile(p).length ? (
        <div key={p} style={{ marginTop: 8 }}>
          <div className="page-section-head">{label[p]}</div>
          {pile(p).map((r) => (
            <label key={r.loi.id} className="loi-line" style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              {p !== "yours" && (
                <input type="checkbox" checked={!skip.includes(r.loi.id)}
                  onChange={(e) => setSkip((sk) => e.target.checked ? sk.filter((x) => x !== r.loi.id) : [...sk, r.loi.id])} />
              )}
              <span><b>{r.loi.name}</b> · {parcels[r.loi.bbl]?.address ?? r.loi.bbl} · {Math.round(r.loi.sf).toLocaleString()} sf
                {r.neScore !== undefined ? ` · nets ${(r.neScore * 100).toFixed(0)}%` : ""}
                {r.counter ? ` → $${r.counter.rentPsf.toFixed(2)}/sf, same package` : ""}
                {r.why ? <span className="dim"> · {r.why}</span> : null}</span>
            </label>
          ))}
        </div>
      ) : null)}
    </div>
  );
}

/** The card's figures, one read per letter, shared by the card and the side-by-side marks. */
export function loiFigures(game: GameState, parcels: ParcelTable, loi: LOI) {
  const market = loiMarketPsf(game, parcels, loi);
  const ne = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bumpOf(loi));
  const h = game.holdings[loi.bbl];
  const rec = parcels[loi.bbl];
  const out = h && rec ? loiOutcome(rec, h, loi, game.month) : { contract: 0, occAfter: 0, waltAfter: 0 };
  return { market, ne, vsMkt: market > 0 ? ne / market - 1 : 0, cost: loiSigningCash(loi, exclusiveFeeRate(h)), ...out };
}

/**
 * THE LETTERS, with TWO OFFERS FOR THE SAME SPACE side by side (§3b): a tour
 * is one suite and only one of its letters can sign, so they share a row and
 * the better figure in each is marked (more rent, worth and occupancy, less
 * cost to sign), only where the letters differ.
 */
export function LoiGrid({ lois, go }: { lois: LOI[]; go: (bbl: string) => void }) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const sorted = [...lois].sort((a, b) => (b.referred ? 1 : 0) - (a.referred ? 1 : 0)
    || (a.tourId ?? -a.id) - (b.tourId ?? -b.id) || a.id - b.id);
  const groups: LOI[][] = [];
  for (const l of sorted) {
    const g = l.tourId !== undefined ? groups.find((x) => x[0].tourId === l.tourId) : undefined;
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
          <div key={"tour" + g[0].tourId} className="loi-same">
            <div className="loi-same-h">{g.length} letters for the same space · only one can sign · <span className="loi-best-key">●</span> the better figure</div>
            <div className="loi-same-row" style={{ gridTemplateColumns: `repeat(${g.length}, minmax(0, 1fr))` }}>
              {g.map((l, i) => <LoiCard key={l.id} loi={l} go={go} best={best[i]} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LoiCard({ loi, go, best }: { loi: import("@/engine/types").LOI; go: (bbl: string) => void; best?: Set<string> }) {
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
  const fee = exclusiveFeeRate(h);
  const cost = loiSigningCash(loi, fee);
  // Whether signing draws the line — the same cash test the interrupt modal
  // passes to respondLoi. `fund: true` unconditionally was drawing the
  // revolver for players whose cash already covered the letter.
  const short = cost > game.cash;
  const prevRent = loi.kind === "renewal" && loi.tenantIdx !== undefined ? h?.tenants[loi.tenantIdx]?.rentPsf : undefined;
  const final = loi.stage === "countered";
  const theirNe = openingNe(loi);
  const bump = bumpOf(loi);
  const nowNe = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bump);
  const F = useMemo(() => loiFigures(game, parcels, loi), [game, parcels, loi]);
  // WHO ELSE IS CHASING THIS SPACE. The entire point of a tour is that you can
  // only have one of them, so the card has to say so before you press Accept.
  const rivalsOnTour = loi.tourId === undefined ? 0
    : game.lois.filter((l) => l.tourId === loi.tourId && l.id !== loi.id).length;
  // YOUR TERMS ON THIS LETTER — the counter the clearing engine would put,
  // read from your posted sheet or, without one, from what you have signed.
  const [initial, setInitial] = useState<undefined | { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number }>(undefined);
  const myTerms = () => {
    const row = previewTray(game, parcels).find((r) => r.loi.id === loi.id);
    if (row?.counter) { setInitial(row.counter); setCountering(true); }
    else if (row?.pile === "sign") useStore.getState().respondLoi(loi.id, "accept", short);
    else { setInitial(undefined); setCountering(true); }
  };
  return (
    <div className="loi">
      <button className="loi-addr" onClick={() => go(loi.bbl)}>{rec?.address ?? loi.bbl}</button>
      <LoiHero loi={loi} />
      <div className="loi-line loi-who">
        <b title={loi.name}>{loi.name}</b> <span className="chip loi-credit mono" title="Tenant credit">{CREDIT_LABEL[loi.credit]}</span> <span className="dim">{loi.sector}</span>
        {/* the renewal's move against the rent it pays now rides on its chip
            (it was a line of its own, and the card ran past 220 px) */}
        {loi.kind === "renewal" && (() => {
          const offer = loi.openRentPsf ?? loi.rentPsf;
          const d = prevRent !== undefined && prevRent > 0 ? offer / prevRent - 1 : undefined;
          return (
            <span className="chip chip-renewal" title={prevRent !== undefined ? `Pays $${prevRent.toFixed(2)}/sf now · offered $${offer.toFixed(2)}` : undefined}>
              RENEWAL{d !== undefined && <span className="mono"> {d >= 0 ? "+" : "−"}{Math.abs(d * 100).toFixed(1)}%</span>}
            </span>
          );
        })()}
        {loi.kind === "expansion" && <span className="chip chip-expansion">EXPANSION</span>}
        {loi.referred && <span className="chip" title="Referred by your desk · outside plan limits">REFERRED</span>}
        {rivalsOnTour > 0 && <span className="chip" title="Competing for the same space · only one can sign">{rivalsOnTour + 1} FOR SAME SPACE</span>}
        {final && <span className="chip">FINAL</span>}
      </div>
      {loi.kind === "expansion" && (
        <div className="hint">
          Existing tenant · <Gloss term="coterminous">coterminous</Gloss> with current lease
        </div>
      )}
      {/* THE CARD IS FIGURES (UI_IMPROVEMENTS_PLAN §3): what it pays against
          the market, what it is worth, what it costs, what it leaves. Every
          number is the engine's: netEffectivePsf, loiMarketPsf, loiOutcome,
          loiSigningCash. The desk's sentence rides on the first figure's hover. */}
      {(() => {
        const read = loiRead(game, parcels, loi);
        const mark = (k: string) => (best?.has(k) ? " loi-best" : "");
        const vs = F.vsMkt;
        return (
          <div className="loi-figs">
            <div className={"loi-fig loi-fig-lead" + mark("vsMkt")} title={read ? `${read} · ${leasingDeskName(game, loi.bbl)}` : `Net effective $${F.ne.toFixed(2)}/sf against the market's ~$${market.toFixed(2)}`}>
              <span className="loi-fig-k">Rent vs market</span>
              <b className={"mono" + (vs < -0.1 ? " warn" : "")}>{pctSigned(vs, 0)}</b>
              <i className="loi-bar" aria-hidden><i style={{ left: "50%", width: `${Math.min(50, Math.abs(vs) * 250)}%`, transform: vs < 0 ? "translateX(-100%)" : undefined }} /></i>
            </div>
            <div className={"loi-fig" + mark("ne")} title={`Face $${loi.rentPsf.toFixed(2)}/sf ${recoveryOf(loi) === "nnn" ? "NNN" : recoveryOf(loi) === "base" ? "base-year" : "gross"} · ${bump.toFixed(2)}%/yr · ${loi.tiPsf > 0 ? `TI $${loi.tiPsf}/sf` : "no TI"} · ${loi.freeM > 0 ? `${loi.freeM} mo free` : "no free rent"}${!final && Math.abs(theirNe - nowNe) > 0.05 ? ` · opened $${theirNe.toFixed(2)}` : ""}`}>
              <span className="loi-fig-k">Effective /sf</span><b className="mono">${F.ne.toFixed(2)}</b>
            </div>
            <div className={"loi-fig" + mark("contract")} title="Contract rent over the term: face rent stepping by its bump, nothing in the free months">
              <span className="loi-fig-k">Worth over term</span><b className="mono">{usd(F.contract)}</b>
            </div>
            <div className={"loi-fig" + mark("cost")} title={`Fit-out and demising less the deposit, on the day · ${h?.broker ? "6% exclusive broker fee" : "broker commission"} deferred`}>
              <span className="loi-fig-k">To sign</span><b className={"mono" + (short ? " neg" : "")}>{usd(cost)}</b>{short && <em className="neg">cash short</em>}
            </div>
            <div className={"loi-fig" + mark("occAfter")} title="Lettable occupancy and WALT of the building with this lease signed">
              <span className="loi-fig-k">Building after</span><b className="mono">{Math.round(F.occAfter * 100)}% · {F.waltAfter.toFixed(1)}y</b>
            </div>
            <div className="loi-fig">
              <span className="loi-fig-k">Answer by</span>
              <b className={"mono" + (loi.expiresM - 1 - game.month <= 1 ? " neg" : "")}>{monthLabel(loi.expiresM - 1)}</b>
            </div>
          </div>
        );
      })()}
      {/* THE CONVERSATION, on the card. When they come back at you the card
          used to silently overwrite the terms with the new ones, so there was
          no way to see what your counter had actually achieved. */}
      {final && loi.askedRentPsf !== undefined && (
        <div className="loi-line mono" style={{ color: "#7a5c1e" }}>
          your counter ${loi.askedRentPsf.toFixed(2)}
          {loi.askedTiPsf !== undefined ? ` · TI $${loi.askedTiPsf}` : ""}
          {loi.askedFreeM ? ` · ${loi.askedFreeM}\u00a0mo\u00a0free` : ""}
          {loi.askedBumpPct !== undefined ? ` · ${loi.askedBumpPct.toFixed(2)}%/yr` : ""}
          {loi.openRentPsf !== undefined ? ` (opened $${loi.openRentPsf.toFixed(2)})` : ""}
          {" "}→ final ${(loi.counterRentPsf ?? loi.rentPsf).toFixed(2)}/sf
          {loi.counterTiPsf !== undefined ? ` · TI $${loi.counterTiPsf}` : ""}
          {(loi.counterFreeM ?? 0) > 0 ? ` · ${loi.counterFreeM}\u00a0mo\u00a0free` : ""}
          {loi.counterBumpPct !== undefined ? ` · ${loi.counterBumpPct.toFixed(2)}%/yr` : ""}
        </div>
      )}
      {countering && !final && !loi.countered && (
        <LoiCounterDraft
          loi={loi}
          market={market}
          feeRate={fee}
          fundShort={short}
          initial={initial}
          onSend={(c) => { respondLoi(loi.id, "counter", short, c); setCountering(false); }}
          onBack={() => setCountering(false)}
        />
      )}
      {/* TOURING WITH YOUR COUNTER (leasing.ts respondLOI): their letter is off
          the table while they look at their other options; the answer comes on
          its month. Passing withdraws the counter and lets them go. */}
      {loi.awaitM !== undefined && loi.pending && (
        <div className="loi-line" title="They are comparing your terms with their other options and will answer on the month shown.">
          Touring the market with your counter · ${loi.pending.rentPsf.toFixed(2)}/sf
          {loi.pending.freeM > 0 ? ` · ${loi.pending.freeM} mo free` : ""} · ${loi.pending.tiPsf}/sf TI · answer {monthLabel(loi.awaitM)}
        </div>
      )}
      {!countering && loi.awaitM !== undefined && (
        <div className="btn-row">
          <button className="btn" onClick={() => respondLoi(loi.id, "decline")}>Withdraw · pass</button>
        </div>
      )}
      {!countering && loi.awaitM === undefined && (
        <div className="btn-row">
          <button className="btn btn-buy" onClick={() => respondLoi(loi.id, "accept", short)}>
            {final ? "Accept final" : "Accept"}
          </button>
          {!loi.countered && !final && (
            <button className="btn" onClick={() => { setInitial(undefined); setCountering(true); }}>Counter…</button>
          )}
          {!loi.countered && !final && (
            <button className="btn" title="Counter at your leasing plan's rent · signs if already met" onClick={myTerms}>
              My terms
            </button>
          )}
          <button className="btn" onClick={() => respondLoi(loi.id, "decline")}>Pass</button>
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
  const suggested = offer ? counterFrom(h?.sale?.ask ?? ask, offer.price) : 0;
  const value = h && parcels ? apMid(bbl, ask) : ask;
  const closeNet = (px: number, ex = false) => {
    if (!h || !parcels) return 0;
    return sellerCashAtClose(game, parcels, h, px, ex);
  };
  const counterBounds = offer
    ? (() => {
        const b = counterPriceBounds(offer.price, value);
        return { ...b, min: Math.max(b.min, offer.price + b.step) };
      })()
    : null;
  return (
    <div className="loi">
      {acceptConfirm && h && (() => {
        const px = acceptConfirm.bidIndex !== undefined
          ? liveBids.find((x) => x.i === acceptConfirm.bidIndex)!.b.price
          : offer!.price;
        return (
          <SaleAcceptConfirm
            address={parcels?.[bbl]?.address ?? bbl}
            price={px}
            net={closeNet(px, !!acceptConfirm.exchange)}
            exchange={acceptConfirm.exchange}
            contract={acceptConfirm.bidIndex !== undefined}
            onCancel={() => setAcceptConfirm(null)}
            onConfirm={() => {
              if (acceptConfirm.bidIndex !== undefined) takeBid(bbl, acceptConfirm.bidIndex, h?.sale?.bids?.[acceptConfirm.bidIndex]?.name);
              else acceptOffer(bbl, acceptConfirm.exchange);
              setAcceptConfirm(null);
            }}
          />
        );
      })()}
      <button className="loi-addr" onClick={() => go(bbl)}>{useStore.getState().parcels?.[bbl]?.address ?? bbl}</button>
      <div className="loi-line mono">
        ask {usd(ask)}
        {offer ? ` · offer ${usd(offer.price)} · net ${usd(closeNet(offer.price))}` : ""}
        {h?.sale?.mode === "marketed" ? " · marketed" : ""}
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
            <> · <b>{cap.toFixed(2)}%</b> cap at ask
              <span className={v === "above market" ? " neg" : ""} title="This building's cap rate; the verdict is the ask against the appraisal."> (market {mkt.toFixed(2)}% · {v})</span>
            </>
          );
        })()}
      </div>
      {liveBids.length > 0 ? (
        <>
          <div className="loi-line mono">
            <b>{liveBids.length} bid{liveBids.length === 1 ? "" : "s"}</b>
            {" "}· best <b>{usd(liveBids[0].b.price)}</b> from <FirmLink name={liveBids[0].b.name} id={liveBids[0].b.firmId} />
            {liveBids.length > 1 ? ` · second ${usd(liveBids[1].b.price)}` : ""}
            {" "}· {((liveBids[0].b.price / Math.max(1, ask) - 1) * 100).toFixed(1)}% vs whisper
          </div>
          <div className="btn-row">
            <button className="btn btn-buy" onClick={() => setAcceptConfirm({ bidIndex: liveBids[0].i })}>
              Take {liveBids[0].b.name} · {usd(liveBids[0].b.price)}
            </button>
            <button className="btn" onClick={() => useStore.getState().openProperty(bbl, "deal")} title="Best-and-final, counters, all bids">
              All bids…
            </button>
          </div>
        </>
      ) : offer ? (
        <>
          <div className="loi-line mono">
            {offer.retrade ? <b className="neg">retraded · </b> : null}
            <b>{usd(offer.price)}</b> offered{offer.from ? <> by <FirmLink name={offer.from} id={offer.firmId} /></> : ""} · expires {monthLabel(offer.expiresM)}
            {" "}· {((offer.price / Math.max(1, ask) - 1) * 100).toFixed(1)}% vs ask
            {offer.cover ? <> · next best {usd(offer.cover.price)} from {offer.cover.from}</> : null}
          </div>
          {h && parcels && (() => {
            // The broker's one line: price against the mark and the basis,
            // tax from the same waterfall Accept runs.
            const read = saleOfferRead(game, parcels, h, offer);
            return read ? (
              <div className="advisor-line">
                {read} <span className="advisor-desk">· Broker</span>
              </div>
            ) : null;
          })()}
          {/* A PAPERED CONTRACT IS NOT AN OFFER. It closes itself on its
              date (sim.ts files it as a soft docket row); Decline and Counter
              on a deal you already signed were controls for a decision that
              no longer exists. Closing early is the one real choice. */}
          {offer.contract && !offer.held && (
            <div className="btn-row">
              <span className="loi-line dim" style={{ margin: 0 }}>Under contract · closes {monthLabel(offer.expiresM)}</span>
              <button className="btn" onClick={() => setAcceptConfirm({})}>Close now · net {usd(closeNet(offer.price))}</button>
            </div>
          )}
          {!countering && !(offer.contract && !offer.held) && (
            <div className="btn-row">
              <button className="btn btn-buy" onClick={() => setAcceptConfirm({})}>Accept {usd(offer.price)}</button>
              <button className="btn" onClick={() => declineOffer(bbl)}>Decline</button>
              {!offer.countered && !offer.retrade && offer.counterM !== game.month && (
                <button className="btn" onClick={() => { setCounter(suggested); setCountering(true); }}>Counter…</button>
              )}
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
                format={(v) => `${usd(v)} · +${(((v / offer.price) - 1) * 100).toFixed(1)}% vs bid`}
                marks={[
                  { at: Math.round(offer.price * 1.03), label: "+3%" },
                  { at: Math.round(offer.price * 1.08), label: "+8%" },
                  { at: ask, label: "ask" },
                ]}
                hint="Above their bid · they answer on their own numbers, once a month"
              />
              <div className="btn-row">
                <button className="btn btn-buy" onClick={() => { counterSale(bbl, counter || suggested); setCountering(false); }}>
                  Counter at {usd(counter || suggested)}
                </button>
                <button className="btn" onClick={() => setCountering(false)}>Back</button>
              </div>
            </>
          )}
          {offer.countered && <div className="loi-line dim">Already countered · final.</div>}
        </>
      ) : (
        <div className="loi-line dim">
          {h?.sale?.callM !== undefined
            ? `OM out · offers due ${monthLabel(h.sale.callM)}`
            : "no offers"}
        </div>
      )}
    </div>
  );
}

export function DealsPage() {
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
      lapseM: a.q + APPROACH_LIFE_M,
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
  const quietDesk = liveCount === 0 && calls.length === 0 && inbound.length === 0;
  const jobCount = Object.keys(game.developments).length;
  const [desk, setDesk] = useState<"live" | "sales" | "build">(
    saleCount > 0 ? "sales" : "live",
  );

  return (
    <div>
      {game.exchange && (
        <div className="hint exchange-clock">
          ⏱ 1031: buy {usd(Math.max(0, game.exchange.minPrice - (game.exchange.replaced ?? 0)))} more by {monthLabel(game.exchange.deadlineM)} to defer all
          {" "}· a shortfall is taxed (up to {usd(exchangeTaxAtRisk(game.exchange))})
        </div>
      )}
      <div className="btn-row" style={{ marginBottom: 10 }} role="tablist" aria-label="Deals desk">
        <button type="button" role="tab" aria-selected={desk === "live"}
          className={"btn" + (desk === "live" ? " btn-on" : "")}
          onClick={() => setDesk("live")}>
          {/* It said "Letters" over purchase negotiations, counter-asks and
              contracts as well as tenants' letters. */}
          Open deals · {liveCount}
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
          title={game.noUnsolicited ? "Rivals can't ring with offers for your buildings. Click to allow." : "Stop rivals ringing with offers for your buildings."}
          onClick={() => useStore.getState().setNoUnsolicited(!game.noUnsolicited)}>
          {game.noUnsolicited ? "No unsolicited offers ✓" : "No unsolicited offers"}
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
            <div><b>Acquisitions:</b> offer on a listing or approach any owner · each handshake posts earnest money</div>
            <div><b>Leasing:</b> tenant LOIs for your vacant space</div>
            <div><b>Off-market:</b> broker calls on Marketplace</div>
            {deskHoldsPen(game) && (() => {
              const t = deskMonthNow(game);
              return <div className="dim">Leasing desk signing{t ? ` · this month ${t.signed} signed, ${t.passed} passed, ${t.referred} referred, ${t.walked} walked` : ""}</div>;
            })()}
          </div>
          <div className="btn-row">
            <button className="btn btn-buy" onClick={() => setPage("market")}>Marketplace →</button>
            {Object.keys(game.holdings).length > 0 && <button className="btn" onClick={() => setPage("leasing")}>Leasing plan →</button>}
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
          const committed = live.reduce((a, t) => a + (t.agreed ? (t.agreedPrice ?? t.theirPrice) : 0), 0);
          // AN EMPTY SECTION IS NO SECTION: the heading only when there is a deal under it.
          if (!live.length) return null;
          return (
            <>
              <div className="page-section">Negotiations · {live.length}</div>
              {live.map((t) => (
                <div key={t.bbl} className="hint" style={{ cursor: "pointer", marginBottom: 6 }} onClick={() => go(t.bbl)}>
                  <div>
                    <strong>{parcels[t.bbl]?.address ?? t.bbl}</strong>
                    {t.agreed ? (
                      <> · agreed <b className="mono">{usd(t.agreedPrice ?? t.theirPrice)}</b> · {t.sellerName} · {usd(t.deposit ?? 0)} deposit ·
                        fund by <b>{monthLabel((t.closeByM ?? game.month + 1) - 1)}</b> or forfeit</>
                    ) : (
                      <> · {t.sellerName} <b className="mono">{usd(t.theirPrice)}</b> · you {usd(t.yourPrice)} ·{" "}
                        {t.final ? "final" : `round ${t.round} of ${t.maxRounds}`}</>
                    )}
                  </div>
                  <button className={"btn btn-sm" + (t.agreed ? " btn-buy" : "")}
                    style={{ marginTop: 5 }}
                    onClick={(e) => { e.stopPropagation(); go(t.bbl); }}>
                    {t.agreed ? "Fund →" : "Open →"}
                  </button>
                </div>
              ))}
              {committed > 0 && (
                <div className={"hint" + (committed > game.cash * 4 ? " alarm" : "")}>
                  Agreed, unfunded: {usd(committed)} · cash {usd(game.cash)}
                  {committed > game.cash * 4 && " · exceeds 4× cash"}
                </div>
              )}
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
          return (
          <>
            <div className="page-section">Tenant requests · {asks.length}</div>
            <div className="mini-list">
              {asks.map((a) => {
                const rec = resolveRec(parcels, game, a.bbl);
                const monthsLeft = a.expiresM - game.month;
                const yrsIn = Math.floor((game.month - a.tenantStartM) / 12);
                return (
                  <div key={a.id} className="deal" style={{ marginBottom: 8 }}>
                    <div className="deal-head">
                      {a.name}{yrsIn >= 8 ? ` · ${yrsIn} yrs tenancy` : ""} · {rec?.address ?? a.bbl}
                    </div>
                    {a.kind === "giveback" ? (
                      <div className="grid">
                        <Row k="Request" v={`give back ${sf(a.giveSf ?? 0)} of ${sf(a.sf)}`} strong />
                        <Row k="Rent lost" v={`~${usd(Math.round(a.currentPsf * (a.giveSf ?? 0)))} / yr · space to make-ready`} />
                        <Row k="If declined" v="lease stands · tenant default risk 3×" />
                        <Row k="Expires" v={`${monthsLeft} month${monthsLeft === 1 ? "" : "s"} · lapse = decline`} bad={monthsLeft <= 1} />
                      </div>
                    ) : (
                      <div className="grid">
                        <Row k="Request" v={`$${a.currentPsf.toFixed(2)} → $${a.askPsf.toFixed(2)}/sf · +${Math.round(a.addM / 12)} yrs term`} strong />
                        <Row k="Rent forgone" v={`~${usd(Math.round((a.currentPsf - a.askPsf) * a.sf))} / yr on ${sf(a.sf)}`} />
                        <Row k="If declined" v="lease stands · tenant default risk 3×" />
                        <Row k="Expires" v={`${monthsLeft} month${monthsLeft === 1 ? "" : "s"} · lapse = decline`} bad={monthsLeft <= 1} />
                      </div>
                    )}
                    <div className="modal-actions">
                      <button className="btn btn-buy" onClick={() => useStore.getState().answerAsk(a.id, "grant")}>
                        {a.kind === "giveback" ? "Accept give-back" : "Grant relief"}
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
          // Only letters the principal still owns — covered / leased-fee paper is quiet.
          const desk = game.lois.filter((l) => loiNeedsPrincipal(game, l));
          const quiet = deskHoldsPen(game);
          // No letters, no section (the desk's own tally is on the empty-desk card).
          if (!desk.length) return null;
          return (
            <>
        <div className="page-section">
          LOIs · {desk.length}
          {quiet ? " · referred" : ""}
        </div>
        <TrayClear />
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
            <div className="page-section" style={{ marginTop: 18 }}>Counter results · last {game.leaseReplies.length}</div>
            <div className="mini-list">
              {game.leaseReplies.map((r, i) => {
                const delta = (r.theirRentPsf - r.askedRentPsf) * r.sf;
                const freeBit = (asked?: number, got?: number) =>
                  asked || got
                    ? ` · free ${asked ?? 0}→${got ?? asked ?? 0}mo`
                    : "";
                return (
                  <button key={i} className="neighbor" onClick={() => go(r.bbl)}>
                    <span className="neighbor-addr">
                      {r.outcome === "took" ? "✓ " : r.outcome === "walked" ? "✕ " : "↩ "}
                      {r.name}
                      <span className="dim"> · {r.address}</span>
                    </span>
                    <span className="neighbor-meta mono">
                      {r.outcome === "took"
                        ? `accepted $${r.askedRentPsf.toFixed(2)}/sf${r.askedFreeM ? ` / ${r.askedFreeM}\u00a0mo\u00a0free` : ""} · ${usd(r.askedRentPsf * r.sf)}/yr on ${sf(r.sf)}`
                        : r.outcome === "walked"
                          ? `walked · asked $${r.askedRentPsf.toFixed(2)} vs $${r.marketPsf.toFixed(2)} market · ${sf(r.sf)} vacant`
                          : `countered $${r.theirRentPsf.toFixed(2)} vs your $${r.askedRentPsf.toFixed(2)}${freeBit(r.askedFreeM, r.theirFreeM)} · ${delta >= 0 ? "+" : "−"}${usd(Math.abs(delta))}/yr`}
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
                {c.blind ? "no ask" : usd(c.ask!)} · lapses {monthLabel(c.lapseM)}
              </span>
            </button>
          ))}
        </div>}
        {/* The other direction of the same channel, and it is somebody else's
            clock. One line, pointing at the page that holds the file — not a
            second copy of it. */}
        {inbound.length > 0 && (
          <div className="hint" style={{ cursor: "pointer" }} onClick={() => useStore.getState().setPage("market")}>
            <strong>{inbound.length}</strong> off-market broker call{inbound.length === 1 ? "" : "s"} · next lapses <b>{monthLabel(inbound[0].lapseM)}</b> ({Math.max(0, inbound[0].lapseM - game.month)} mo) · Marketplace →
          </div>
        )}
      </section>}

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
          && <div className="dim" title="List from a building's Sell tab">None</div>}
        {game.portfolioSale && <PortfolioSaleDesk bundle={[]} clear={() => { /* nothing to clear: not bundling here */ }} />}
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
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const jobs = Object.values(game.developments).sort((a, b) => a.deliverM - b.deliverM);
  if (!jobs.length) return <div className="dim">None</div>;
  const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)}%` : "—");
  const gcName = (id?: number) => (id === undefined ? "—" : game.econ.gcs?.firms.find((f) => f.id === id)?.name ?? "—");
  return (
    <>
      <div className="page-section">Building · {jobs.length}</div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Address</th>
            <th>Use</th>
            <th className="num" title="Budget as it stands today, escalation included">Budget</th>
            <th className="num" title="Construction spend paid so far">Spent</th>
            <th className="num" title="Contingency drawn against change orders, of the amount held">Contingency</th>
            <th className="num" title="Interest reserve used, of the reserve in the loan">Int. reserve</th>
            <th className="num" title="Delivery month (slips when the job does)">Completes</th>
            <th className="num" title="Space signed during construction, share of the building">Pre-let</th>
            <th>GC</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((d) => {
            const spent = d.buildSpent ?? d.equitySpent + d.drawn;
            const signed = (d.signed ?? []).reduce((a, x) => a + x.sf, 0);
            const stalled = d.repudiatedM !== undefined;
            return (
              <tr key={d.bbl} onClick={() => go(d.bbl)} style={{ cursor: "pointer" }}
                title={`${d.floors} fl · ${sf(d.sf)}${d.events > 0 ? ` · ${d.events} setback${d.events === 1 ? "" : "s"}` : ""}`}>
                <td>
                  {resolveRec(parcels, game, d.bbl)?.address ?? parcels[d.bbl]?.address ?? d.bbl}
                  {stalled && <span className="neg" title={d.replaceM !== undefined ? `Lender seized · replacement loan ${monthLabel(d.replaceM)}` : "Lender seized"}> · stalled</span>}
                </td>
                <td>{devUseLabel(d.use)}</td>
                <td className="num">{usd(d.costTotal)}</td>
                <td className="num" title={usd(spent)}>{pct(spent, d.costTotal)}</td>
                <td className={"num" + (d.contingency > 0 && d.contingencyUsed >= d.contingency ? " neg" : "")}
                  title={`${usd(d.contingencyUsed)} of ${usd(d.contingency)}`}>
                  {pct(d.contingencyUsed, d.contingency)}
                </td>
                <td className={"num" + (d.interestReserve > 0 && d.reserveUsed >= d.interestReserve ? " neg" : "")}
                  title={`${usd(d.reserveUsed)} of ${usd(d.interestReserve)}`}>
                  {pct(d.reserveUsed, d.interestReserve)}
                </td>
                <td className="num">{monthLabel(d.deliverM)}</td>
                <td className="num" title={signed > 0 ? `${sf(signed)} of ${sf(d.sf)}` : undefined}>{pct(signed, d.sf)}</td>
                <td>{gcName(d.gc)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
