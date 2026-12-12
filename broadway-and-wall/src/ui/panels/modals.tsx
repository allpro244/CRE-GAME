import { isIronman } from "@/engine/setup";
import { currentAskPsfYr } from "@/engine/absorption";
import { dominantUse } from "@/engine/mix";
import { ASK_GAP_BAD, askGapWord } from "@/ui/panels/file/read";
import { FirmLink } from "@/ui/FirmLink";
import { Fragment, useEffect, useState } from "react";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { useStore, rewindPrefix } from "@/state/store";
import { listSaves, type SaveMeta } from "@/engine/save";
import { monthLabel, CREDIT_LABEL, START_YEAR } from "@/engine/types";
import { ownedHoldingValue, ownedMonthlyNoi, resolveRec, collateralAsIs, capRateFor } from "@/engine/value";
import { ordinal } from "@/engine/standing";
import { counterFrom, groundLeaseFreeReversion, saleClosesIntoExchange, saleExchangeNote, saleProceedsToSeller, sellerCashAtClose } from "@/engine/actions";
import { MILESTONES, opportunitiesStop } from "@/engine/sim";
import { loiSigningCash, exclusiveFeeRate, loiNeedsPrincipal } from "@/engine/leasing";
import { depositFor as auctionDepositFor } from "@/engine/auction";
import { portfolioQuote, portfolioSettlement } from "@/engine/portfolio";
import { fundableNow, locAvailable } from "@/engine/credit";
import { usd, pctSigned } from "@/ui/format";
import { PortfolioCap, PortfolioLegList, PortfolioProceeds, PortfolioBidActions } from "@/ui/panels/PortfolioPage";
import { physicalOcc, apMid, NWChart, Big, Row } from "@/ui/panels/shared";
import { LoiCounterDraft, LoiTermsGrid, loiMarketPsf } from "@/ui/panels/LoiNegotiate";
import { SaleAcceptConfirm } from "@/ui/panels/SaleConfirm";

import { auctionRead, leasingDeskName, loiRead, saleOfferRead, workoutRead } from "@/ui/advisor";

/** The space a letter is for, in words (owner, 2026-12-01: "specify if this is an office tenant, or whatever asset type it is"). */
const LOI_USE_WORD: Record<string, string> = { office: "Office", retail: "Retail", industrial: "Industrial", multifamily: "Residential" };

/**
 * THE JULY AUCTION — one card, once a year.
 *
 * The docket goes up when the calendar lands on July and the hammer falls on
 * the next tick, so this modal exists for exactly one month. Everything on it
 * is as-is: no diligence, no financing, ten per cent down the day you
 * register. Passing costs nothing but the bargain — "watch from the back"
 * dismisses it and the sale reports itself through the news like any other
 * thing that happened in this town without you.
 */
/**
 * THE LETTER FROM THE LENDER.
 *
 * A foreclosure in this engine already takes a year and a bit — six months of
 * notice, then a filing, then the next July docket at least eight months out —
 * and none of that reached the player as anything but one line of news in a
 * feed six months earlier. Auto-advance ran straight past it. The owner asked
 * for the notice to be a pop-up, in advance, so there is time to sell instead
 * of watching it go to the steps, and that is exactly how it works in life: the
 * default letter arrives long before the filing, and most of what happens next
 * is decided in that window.
 *
 * It fires ONCE per building per stage. Dismissing it is free — the file is on
 * the property page and in the attention list either way — and the popup
 * opt-out is honoured, because a player who has turned cards off has said what
 * they want.
 */
function workoutAwake(g: ReturnType<typeof useStore.getState>["game"], popupsOff: boolean): boolean {
  if (!g || g.gameOver || popupsOff) return false;
  return Object.keys(g.workouts ?? {}).length > 0;
}

export function DefaultNoticeModal() {
  // Idle: do not subscribe to full `game` — walking the book for "rest of CF"
  // on every Advance was one of the click-lag culprits.
  const awake = useStore((s) => workoutAwake(s.game, s.popupsOff));
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  if (!awake) return null;
  return <DefaultNoticeBody seen={seen} setSeen={setSeen} />;
}

function DefaultNoticeBody({
  seen, setSeen,
}: {
  seen: Record<string, boolean>;
  setSeen: (s: Record<string, boolean>) => void;
}) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const setPage = useStore((s) => s.setPage);
  const select = useStore((s) => s.select);
  const focus = useStore((s) => s.focus);
  const { serviceWorkout } = useStore.getState();
  if (!parcels || game.gameOver) return null;
  const open = Object.values(game.workouts ?? {})
    .filter((w) => !seen[`${w.bbl}:${w.stage}`])
    .sort((a, b) => (a.saleM ?? a.decideM) - (b.saleM ?? b.decideM))[0];
  if (!open) return null;
  const rec = resolveRec(parcels, game, open.bbl);
  const h = game.holdings[open.bbl];
  if (!rec || !h?.loan) return null;

  const filed = open.stage === "foreclosure";
  const deadline = open.saleM ?? open.decideM;
  const monthsLeft = Math.max(0, deadline - game.month);
  const value = ownedHoldingValue(game, parcels, h);
  const equity = value - open.cure;
  const monthly = Math.round(h.loan.monthlyPmt * 1.15);
  const allowLoc = open.cause !== "covenant";
  const liquidity = Math.max(0, Math.floor(game.cash)) + (allowLoc ? locAvailable(game, parcels) : 0);
  const couponOk = !filed && fundableNow(game, parcels) >= h.loan.monthlyPmt;
  // What the REST of the book throws off, which is the whole question the
  // owner asked: can the other buildings carry this one while you sell it?
  const otherCF = Object.values(game.holdings)
    .filter((x) => x.bbl !== open.bbl)
    .reduce((a, x) => a + ownedMonthlyNoi(game, parcels, x), 0);
  const dismiss = () => setSeen({ ...seen, [`${open.bbl}:${open.stage}`]: true });

  return (
    <div
      className="modal-backdrop modal-layer-default"
      data-queue={Object.values(game.workouts ?? {}).filter((w) => !seen[`${w.bbl}:${w.stage}`]).length}
    >
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 660 }}>
        <div className="modal-kicker">{open.lender} · {monthLabel(game.month)}</div>
        <div className="modal-title">
          {filed ? `Foreclosure filed · ${rec.address}` : `Notice of default · ${rec.address}`}
        </div>
        <div className="modal-sub">
          {filed
            ? `Auction ${monthLabel(deadline)} · options: full arrears, deed in lieu, or auction`
            : `${open.cause === "balloon" ? "Matured, no takeout"
                 : open.cause === "covenant" ? "Covenant breach"
                 : couponOk ? "Late payments" : "Payments stopped"} · ${couponOk
                 ? "coupon current, no filing while paid"
                 : `can file in ${monthsLeft} month${monthsLeft === 1 ? "" : "s"}`}`}
        </div>
        <div className="grid" style={{ marginTop: 10 }}>
          <Row k="Cure" v={usd(open.cure)} strong />
          <Row k="Value" v={usd(value)} />
          <Row k={equity >= 0 ? "Equity" : "Underwater by"} v={usd(Math.abs(equity))} bad={equity < 0} />
          <Row k={allowLoc ? "Liquidity (cash + line)" : "Cash on hand"} v={usd(liquidity)} bad={liquidity < open.cure} />
          <Row k="Rest of book NOI" v={`${usd(otherCF)} / mo`} />
          <Row k="Default-rate payment" v={`${usd(monthly)} / mo`}
               bad={monthly > otherCF} />
        </div>
        {!filed && otherCF > monthly && (
          <div className="hint" style={{ marginTop: 8 }}>
            Rest of book covers the payment {(otherCF / Math.max(1, monthly)).toFixed(1)}×
          </div>
        )}
        {(() => {
          const read = workoutRead(game, parcels, open, h);
          return read ? (
            <div className="advisor-line">
              {read} <span className="advisor-desk">· Workout desk</span>
            </div>
          ) : null;
        })()}
        <div className="btn-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          {!filed && !open.servicing && (
            /* The card's primary used to be this button even when the advisor
               line beneath it said the coupon was not fundable — the loudest
               thing on the card was the one thing the firm could not do. */
            <button
              className={"btn" + (couponOk ? " btn-primary" : "")}
              disabled={!couponOk}
              title={couponOk ? undefined : `Have ${usd(fundableNow(game, parcels))} · need ${usd(h.loan.monthlyPmt)}/mo`}
              onClick={() => { serviceWorkout(open.bbl, true); dismiss(); }}
            >
              Keep it current · {usd(monthly)}/mo
            </button>
          )}
          <button className="btn" onClick={() => { select(open.bbl); focus(open.bbl, true); setPage("property"); dismiss(); }}>
            Open property
          </button>
          <button className="btn" data-esc onClick={dismiss}>Close</button>
        </div>
      </div>
    </div>
  );
}

function auctionAwake(s: ReturnType<typeof useStore.getState>): boolean {
  const g = s.game;
  if (!g || g.gameOver) return false;
  if (g.auctionResults?.rows?.length) return true;
  const a = g.auction;
  if (!a || g.month >= a.m) return false;
  // Keep the subscriber alive when they asked for the sheet, or when the card
  // would still auto-open. Quiet/popups-off with no request stays cold.
  // The docket is an opportunity — it sits on Marketplace — unless one of the
  // lots is YOUR building, which is the one auction that must be seen.
  const yours = a.lots.some((l) => l.kind === "yours");
  return s.auctionOpen || (!s.popupsOff && !g.auctionQuiet && (yours || opportunitiesStop(g)));
}

export function AuctionModal() {
  const awake = useStore(auctionAwake);
  const [seenM, setSeenM] = useState(-1);
  const [seenResM, setSeenResM] = useState(-1);
  const [bids, setBids] = useState<Record<string, string>>({});
  if (!awake) return null;
  return (
    <AuctionBody
      seenM={seenM} setSeenM={setSeenM}
      seenResM={seenResM} setSeenResM={setSeenResM}
      bids={bids} setBids={setBids}
    />
  );
}

function AuctionBody({
  seenM, setSeenM, seenResM, setSeenResM, bids, setBids,
}: {
  seenM: number; setSeenM: (n: number) => void;
  seenResM: number; setSeenResM: (n: number) => void;
  bids: Record<string, string>; setBids: (b: Record<string, string>) => void;
}) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  // Registration and the hammer both read cash plus the undrawn line (auction.ts).
  const purse = parcels ? fundableNow(game, parcels) : game.cash;
  const focus = useStore((s) => s.focus);
  const auctionOpen = useStore((s) => s.auctionOpen);
  const popupsOff = useStore((s) => s.popupsOff);
  const setAuctionOpen = useStore((s) => s.setAuctionOpen);
  const { bidAuction } = useStore.getState();

  /* WHAT THE HAMMER DID TO YOUR NUMBER. You registered a bid, the sheet
     closed, and the only record of whether you owned a building was a line on
     the news ticker. The engine decided won / outbid / paid-off / could-not-
     close all along; this is that decision, said to the person who made it. */
  const res = game.auctionResults;
  if (res && res.rows.length && seenResM !== res.m && !popupsOff) {
    const WORD: Record<string, [string, string]> = {
      won: ["WON", ""],
      outbid: ["OUTBID", " neg"],
      paidoff: ["PAID OFF IN FULL", ""],
      nocash: ["FAILED TO CLOSE", " neg"],
      pulled: ["PULLED", ""],
      lostyours: ["YOUR BUILDING SOLD", " neg"],
    };
    return (
      <div className="modal-backdrop modal-layer-auction">
        <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 660 }}>
          <div className="modal-kicker">Auction results · {monthLabel(res.m)}</div>
          <div className="modal-title">{res.rows.length} lot{res.rows.length === 1 ? "" : "s"} bid</div>
          <table className="tbl" style={{ marginTop: 8 }}>
            <thead>
              <tr><th>Lot</th><th>Outcome</th><th className="num">Your bid</th><th className="num">Price</th><th>Winner</th></tr>
            </thead>
            <tbody>
              {res.rows.map((r) => (
                <tr key={r.bbl}>
                  <td style={{ cursor: "pointer" }} onClick={() => focus(r.bbl, true)}>{r.address}</td>
                  <td className={"mono" + (WORD[r.outcome]?.[1] ?? "")}>{WORD[r.outcome]?.[0] ?? r.outcome}</td>
                  <td className="num">{r.yourBid > 0 ? usd(r.yourBid) : "—"}</td>
                  <td className="num">{r.price > 0 ? usd(r.price) : "—"}</td>
                  <td className="dim">{r.winner ?? (r.outcome === "won" ? "you" : "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {res.rows.map((r) => r.note && (
            <div key={r.bbl} className="hint" style={{ marginTop: 6 }}><b>{r.address}</b> · {r.note}</div>
          ))}
          <div className="modal-actions">
            <button className="btn btn-buy" data-esc onClick={() => { setSeenResM(res.m); useStore.setState({ game: { ...game, auctionResults: undefined } }); }}>
              OK
            </button>
          </div>
        </div>
      </div>
    );
  }

  const a = game.auction;
  if (!parcels || game.gameOver || !a || game.month >= a.m) return null;
  // A player who has turned the card off still gets the auction — the docket
  // is on Marketplace and the bidding is the same — they just do not get it
  // thrown at them. Opening it from that page sets `auctionOpen`, and that
  // request beats BOTH of the reasons the sheet would otherwise stay shut:
  // having dismissed it once this month, and having turned the card off for
  // good. Asking for something and not getting it is the one outcome an
  // opt-out must never produce.
  if (auctionOpen) { /* they asked for it */ }
  else if (seenM === a.m || game.auctionQuiet || popupsOff
    || !(a.lots.some((l) => l.kind === "yours") || opportunitiesStop(game))) return null;

  const parsed: Record<string, number> = {};
  for (const [id, v] of Object.entries(bids)) {
    const n = Math.round(parseFloat(v) * 1e6);
    if (n > 0) parsed[id] = n;
  }
  const dep = a.lots.reduce((acc, l) => acc + (parsed[l.id] ? auctionDepositFor(l, parsed[l.id]) : 0), 0);
  const kindWord = (k: string) =>
    k === "note" ? "your foreclosure" : k === "yours" ? "YOUR BUILDING" : k === "bank" ? "bank foreclosure" : "receiver sale";
  return (
    <div className="modal-backdrop modal-layer-auction">
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 720 }}>
        <div className="modal-kicker">Foreclosure auction · {monthLabel(game.month)}</div>
        <div className="modal-title">
          {a.lots.length} lot{a.lots.length === 1 ? "" : "s"}
          {/* THE ONE NUMBER YOU BID AGAINST. It was buried under the table in a
              dim line that only appeared once you had typed something, so the
              sheet asked for a number while hiding the constraint on it. */}
          <span className="mono dim" style={{ float: "right", fontSize: 15 }}>cash {usd(game.cash)}</span>
        </div>
        <div className="modal-sub">
          All cash · 10% at registration · as-is · lender credit-bids the debt; surplus to borrower
        </div>
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead>
            <tr><th>Lot</th><th>Type</th><th className="num">NOI / yr</th><th className="num">Occ</th>
              <th className="num">Debt / floor</th><th className="num">Flyer est.</th><th className="num">Your bid ($M)</th></tr>
          </thead>
          <tbody>
            {a.lots.map((l) => {
              // The broker's one line on the lot, under the lot — floor
              // against flyer, from the numbers already in the row.
              const read = auctionRead(game, l);
              return (
              <Fragment key={l.id}>
              <tr>
                <td style={{ cursor: "pointer" }} onClick={() => focus(l.bbl, true)}>{l.address}</td>
                <td className={l.kind === "yours" ? "neg" : "dim"}>
                  {kindWord(l.kind)} · {l.holder}{l.borrower && l.kind !== "yours" ? ` v. ${l.borrower}` : ""}
                </td>
                {/* WHAT YOU ARE ACTUALLY BUYING. The sheet quoted the debt and a
                    flyer estimate — the seller's two numbers — and neither of
                    the two a buyer underwrites. These are read off the same
                    receiver's-condition basis `playerTakes` will hand you if you
                    win: worn, at the borrower's occupancy, not the clean
                    appraisal. Bidding blind on income was the whole complaint. */}
                {(() => {
                  const rec = resolveRec(parcels, game, l.bbl);
                  if (!rec || rec.class === "land" || !rec.bldgArea) {
                    return (<><td className="num dim">site</td><td className="num dim">—</td></>);
                  }
                  const borrower = game.rivals?.find((x) => x.id === l.borrowerId);
                  // Your building may have left the book since the docket was posted
                  // (sold out of default, deed in lieu): read the borrower's estimate then.
                  const yoursNow = l.kind === "yours" ? game.holdings[l.bbl] : undefined;
                  const occ = yoursNow
                    ? physicalOcc(rec as never, yoursNow)
                    : Math.max(0.15, Math.min(0.95, borrower?.occ ?? 0.4));
                  // The engine's own receiver basis: worn condition, scaled by
                  // the borrower's occupancy. Capitalised back through the
                  // building's cap rate so the row shows income rather than a
                  // second opinion about value. One source, two readings.
                  const asIs = collateralAsIs(rec, game.econ, occ);
                  const cap = capRateFor(rec, game.econ, "worn");
                  const noi = cap > 0 ? Math.round(asIs * cap / 100) : 0;
                  return (
                    <>
                      <td className="num" title="Worn condition at borrower's occupancy">
                        {noi > 0 ? usd(noi) : <span className="neg">{usd(noi)}</span>}
                      </td>
                      <td className={"num" + (occ < 0.6 ? " neg" : "")}>{(occ * 100).toFixed(0)}%</td>
                    </>
                  );
                })()}
                <td className="num">{usd(l.kind === "receiver" ? l.upset : l.debt)}</td>
                <td className="num">{usd(l.est)}</td>
                <td className="num">
                  {l.kind === "yours"
                    ? <span className="dim" title="Cannot bid on your own foreclosure">—</span>
                    : <input className="mono" style={{ width: 72, textAlign: "right" }} inputMode="decimal"
                        placeholder={l.kind === "note" ? "credit" : (l.upset / 1e6).toFixed(2)}
                        value={bids[l.id] ?? ""}
                        onChange={(e) => setBids({ ...bids, [l.id]: e.target.value })} />}
                </td>
              </tr>
              {read && (
                <tr className="advisor-row">
                  <td colSpan={7}>
                    <div className="advisor-line">
                      {read} <span className="advisor-desk">· Broker</span>
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="dim" style={{ marginTop: 6 }}>
          {Object.keys(parsed).length
            ? <>Deposits due: <b className="mono">{usd(dep)}</b> · cash + line {usd(purse)}</>
            : a.lots.some((l) => l.kind === "note")
              ? "Your notes credit-bid automatically."
              : "Enter bids in $M."}
        </div>
        <div className="modal-actions">
          <button className="btn btn-buy" disabled={!Object.keys(parsed).length || dep > purse}
            onClick={() => { bidAuction(parsed); setSeenM(a.m); setAuctionOpen(false); }}>
            Register bids{dep > 0 ? ` · ${usd(dep)} down` : ""}
          </button>
          <button className="btn" data-esc onClick={() => { setSeenM(a.m); setAuctionOpen(false); }}>Pass</button>
          {/* THE CARD IS NOT THE AUCTION. Turning this off stops the interruption
              and nothing else — so it has to say, in the same breath, where the
              docket went and how to get the card back. An opt-out that leaves
              the player unable to find the thing again is a trap. */}
          {!game.auctionQuiet && (
            <button
              className="btn"
              title="Auction still runs every July · see Marketplace"
              onClick={() => {
                const st = useStore.getState();
                useStore.setState({ game: { ...st.game!, auctionQuiet: true } });
                setSeenM(a.m);
                setAuctionOpen(false);
              }}
            >
              Hide this card
            </button>
          )}
        </div>
        <div className="modal-queue">
          Sale at month end · also on <b>Marketplace</b>
        </div>
      </div>
    </div>
  );
}

/**
 * THE THREE THINGS THIS GAME STILL INTERRUPTS YOU FOR.
 *
 * A broker calling was moved off the modal and onto Marketplace last pass, and
 * that was right: an off-market file runs for a year, it is a DECISION, and a
 * decision with a twelve-month fuse belongs on a page. None of that argument
 * applies to what this card carries. A bank going down, a level event in the
 * real economy, and a lender taking three quarters of your book are not
 * decisions and they are not waiting on you — they have already happened, there
 * is no button that undoes them, and the only reason to put them on the screen
 * is that a player who scrolls past one line of tape has not been told.
 *
 * WHAT THIS COMPONENT KNOWS ABOUT THE WORLD: nothing. The engine raises and the
 * UI renders. `tone` is the only styling instruction it takes and it is an
 * economic fact rather than a colour; the headline, the prose and the one
 * number that matters are all written where the event fires, by the code that
 * knows what happened. If the engine never pushes an alert, `game.alerts` is
 * undefined, this returns null on the first line, and nothing anywhere breaks.
 *
 * A WHITE SWAN IS NOT A WARNING PAINTED GREEN. The good and bad cards differ in
 * more than a colour, because they are read at different speeds: a black swan
 * is something you have to survive and the card's job is to make you stop, and
 * a white swan is something somebody is about to make a great deal of money on
 * and the card's job is to make you want to be that somebody. Same shape, three
 * differences — the rule down the side, the line under the button, and the fact
 * that the good one's dismiss is the affirmative button rather than the plain
 * one.
 *
 * IT IS NOT ON THE POP-UP SWITCH, and that is deliberate rather than an
 * oversight. Settings turns off the DECISION cards, and the reason it costs
 * nothing to turn them off is that every one of them also lives on a page with
 * its own clock — the letters on the Deals desk, the offers on the Portfolio,
 * the calls on Marketplace. These three do not live anywhere you can answer
 * them, because there is nothing to answer. Suppressing one would either lose
 * it outright or queue it up to ambush the player later, and a person who
 * turned cards off to simulate twenty years is exactly the person a bank
 * failure in year nine most needs to stop.
 */
export function AlertModal() {
  // A SWAN ALWAYS TAKES THE SCREEN — no switch silences it (owner, Oct 2026:
  // with the cards off a black swan went by unseen).
  const awake = useStore((s) =>
    !s.game?.gameOver && (s.game?.alerts ?? []).some((a) => ALWAYS_STOP.has(a.kind) || (!s.alertsOff && !s.mutedAlerts.includes(a.kind))));
  // THE WORLD'S NEWS NO LONGER TAKES THE SCREEN (owner, Oct 2026): "a lot of
  // stuff stops the game that shouldn't, like when portfolios are taken back
  // by the bank." A rival's book repossessed, a bank closed, a swan, a buyer
  // ringing about your deeds — every one is filed in the news by raiseAlert
  // and the opportunities sit on Marketplace and the docket. They pass as a
  // line in the toast lane and play goes on. Only what is about your own
  // deeds and needs your answer — your ground tenant's default, bids on a
  // building you listed, an indication on a book you put up — still takes
  // the screen; "Opportunities too" or "Everything" restores the cards.
  const stray = useStore((s) => {
    const g = s.game;
    if (!g?.alerts?.length || g.gameOver) return 0;
    return g.alerts.filter((a) => !cardStays(g, a, s.alertsOff, s.mutedAlerts)).length;
  });
  useEffect(() => {
    if (!stray) return;
    const st = useStore.getState();
    const g = st.game;
    if (!g?.alerts) return;
    const pass = g.alerts.filter((a) => !cardStays(g, a, st.alertsOff, st.mutedAlerts));
    const keep = g.alerts.filter((a) => cardStays(g, a, st.alertsOff, st.mutedAlerts));
    useStore.setState({
      game: { ...g, alerts: keep },
      toast: { text: pass.map((a) => a.title).join(" · "), kind: "ok", at: Date.now() },
    });
  }, [stray]);
  if (!awake || stray) return null;
  return <AlertBody />;
}

type AlertRow = NonNullable<NonNullable<ReturnType<typeof useStore.getState>["game"]>["alerts"]>[number];
/** Does this card stay on screen? A swan always; anything else unless the cards are off, its kind is muted, or it does not take the screen. */
/** Cards no setting silences: a swan, and the central bank moving (owner, Oct 2026). */
const ALWAYS_STOP = new Set<string>(["swan", "fed"]);
function cardStays(g: NonNullable<ReturnType<typeof useStore.getState>["game"]>, a: AlertRow, off: boolean, muted: string[]): boolean {
  if (ALWAYS_STOP.has(a.kind)) return true;
  if (off || muted.includes(a.kind)) return false;
  return alertTakesScreen(g, a);
}
/** What "don't stop me for these" mutes, in the player's words. */
const MUTE_LABEL: Record<string, string> = {
  bank: "bank failures", portfolio: "books and portfolio offers", ground: "ground-lease defaults",
  sale: "bid lists on your sales", delivered: "deliveries", tenant: "large tenant defaults",
};
function alertTakesScreen(g: NonNullable<ReturnType<typeof useStore.getState>["game"]>, a: AlertRow): boolean {
  if (opportunitiesStop(g)) return true;
  // A new central-bank chair stops the game (owner, Oct 2026).
  // A swan is the event the city will date itself by — it takes the screen.
  if (a.kind === "ground" || a.kind === "tenant" || a.kind === "sale" || a.kind === "fed" || a.kind === "delivered" || a.kind === "swan") return true;
  return a.kind === "portfolio" && a.tone === "good" && !!g.portfolioSale && !g.portfolioSale.unsolicited;
}

function AlertBody() {
  const game = useStore((s) => s.game)!;
  const dismissAlert = useStore((s) => s.dismissAlert);
  const setPage = useStore((s) => s.setPage);
  const a = game.alerts?.[0];
  // AN ALERT CAN ALWAYS BE ANSWERED (owner, 2026-11-12: a black swan landed
  // as something else opened and its OK could not be clicked). Enter or
  // Escape dismisses it from anywhere, ahead of every other key handler; a
  // click on the backdrop does too; and the layer sits above everything.
  const alertKey = a ? `${a.q}|${a.kind}|${a.title}` : "";
  useEffect(() => {
    if (!alertKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      // only while it is the card on screen (the queue hides later cards)
      const el = document.querySelector<HTMLElement>(".alert-back");
      if (!el || getComputedStyle(el).display === "none") return;
      e.preventDefault(); e.stopImmediatePropagation();
      dismissAlert();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [alertKey, dismissAlert]);
  // A dead firm gets the game-over screen and nothing else on top of it.
  // ...and a player who has asked for total silence gets it. Every alert is
  // filed in the news feed by `raiseAlert` as it fires, so this drops the
  // interruption and not the event — which is the condition the paragraph
  // above sets for a card being safe to turn off.
  if (!a || game.gameOver) return null;
  const bad = a.tone !== "good";
  const KICKER: Record<string, [string, string]> = {
    // [what a bad one is called, what a good one is called]
    swan: ["Black swan", "White swan"],
    bank: ["Bank failure", "Credit"],
    portfolio: ["Portfolio seized", "Portfolio bid"],
    ground: ["Ground-lease default", "Ground lease signed"],
    sale: ["Sale failed", "Bids in"],
    fed: ["New central bank chair", "New central bank chair"],
    delivered: ["Building delivered", "Building delivered"],
    tenant: ["Major tenant default", "Major tenant default"],
  };
  let kicker = (KICKER[a.kind] ?? ["Alert", "Alert"])[bad ? 0 : 1];
  // "Your portfolio" over a call you did not make reads as though the game has
  // put your book on the market. It has not: they chose the deeds and rang.
  if (a.kind === "portfolio" && !bad && game.portfolioSale?.unsolicited) kicker = "Unsolicited bid";
  const queued = (game.alerts?.length ?? 1) - 1;
  // A seized rival book is inventory, not scenery — the package is on Marketplace.
  const streetBooks = (game.portfolios ?? []).filter((p) => !p.player);
  const goBooks = a.kind === "portfolio" && bad && streetBooks.length > 0;
  // An indication on YOUR book belongs on Portfolio / Deals, not the tape.
  const goOwnBook = a.kind === "portfolio" && !bad && !!game.portfolioSale;
  const goNotes = a.kind === "bank" && bad;
  // YOUR OWN BIDS ARE A DECISION, NOT WEATHER. The good-news footer ("Nobody
  // rings a bell for one of these…") and a lone "Good." button were written
  // for a white swan; on a bid list they read as scenery and offered no way
  // to the list the body says is waiting.
  const goSale = a.kind === "sale" && !bad;
  const goFed = a.kind === "fed";
  const goBuilt = a.kind === "delivered" && !!a.bbl;
  // A fire or a campus has a place; show it.
  const goSwan = a.kind === "swan" && !!a.bbl;
  // A major tenant gone: the space is now yours to re-let.
  const goTenant = a.kind === "tenant" && !!a.bbl;
  // A GROUND LEASE MUST NOT LOOK LIKE A LEASE (owner, Oct 2026): "I got
  // offered a ground lease but thought it was a regular lease." Every ground
  // card — a lessee signing off your offer book, or one defaulting — gets its
  // own banner, colour and a plain-words panel of what the paper is.
  const ground = a.kind === "ground";
  const gl = ground && a.bbl ? game.groundLeases?.[a.bbl] : undefined;
  const glYears = gl ? Math.round((gl.endM - gl.startM) / 12) : 0;
  const glReview = gl ? (gl.review === "cpi" ? "CPI each year, 2–4%" : gl.review === "fmv" ? "Market reset every 20 years, capped" : `+${gl.stepPct}% every ${Math.round(gl.stepEveryM / 12)} years`) : "";
  return (
    <div className={"modal-backdrop alert-back" + (bad ? " alert-tint-bad" : "") + (ground ? " alert-tint-ground" : "")} data-queue={queued + 1}
      onClick={(e) => { if (e.target === e.currentTarget) dismissAlert(); }}>
      <div className={"modal alert-card " + (bad ? "alert-bad" : "alert-good") + (ground ? " alert-ground" : "")} role="dialog" aria-modal="true">
        {ground && (
          <div className="ground-banner" aria-hidden="true">
            <span className="ground-banner-word">Ground lease</span>
            <span className="ground-banner-sub">land only · not building space</span>
          </div>
        )}
        <div className="alert-kicker">{kicker}</div>
        <div className="modal-title">{a.title}</div>
        <div className="modal-sub">{monthLabel(a.q)}</div>
        <div className="alert-body">{a.body}</div>
        {gl && !bad && (
          <div className="ground-terms">
            <div><span>Term</span><b>{glYears} years · to {monthLabel(gl.endM)}</b></div>
            <div><span>Ground rent</span><b>{usd(gl.rentYr)} / yr</b></div>
            <div><span>Rent review</span><b>{glReview}</b></div>
            <div><span>Builds</span><b>Lessee{gl.floors && gl.use ? ` · ${gl.floors} fl ${gl.use}` : ""}</b></div>
            <div><span>Operates</span><b>Lessee</b></div>
            <div><span>At expiry</span><b>{groundLeaseFreeReversion(gl) ? "Building reverts to you" : "Buy out the building, or it is cleared"}</b></div>
          </div>
        )}
        {a.detail && <div className="alert-detail">{a.detail}</div>}
        <div className="alert-foot">
          {ground && !bad
            ? "Signed from your ground-lease offer list."
            : goBooks
            ? "For sale on Marketplace · Books for sale · all cash."
            : goOwnBook
              ? game.portfolioSale?.unsolicited
                ? "Not listed · accept, counter or decline on Portfolio or Deals."
                : "Respond on Portfolio or Deals before it expires."
              : goBuilt
                // what the deed actually carries (dev.ts delivery sets it only
                // by the firm's default, autoLeaseOnClose): a first building
                // delivers with auto-lease OFF, and this line used to say it
                // was on, so the player waited for leases nobody was signing
                ? game.holdings[a.bbl!]?.autoLease
                  ? "Auto-lease on at your rent setting. Major leases still come to you."
                  : "Auto-lease is off: letters come to you to sign (Leasing)."
              : goFed
                ? "Rates and inflation policy may change."
              : goSale
                ? "Accept, call best-and-final, or counter · Deals → Your sales."
              : goTenant
                ? "The space goes to make-ready, then back on the market."
              : "No action required."}
        </div>
        <div className="modal-actions">
          {goBooks && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("market"); }}>
              Books for sale
            </button>
          )}
          {goOwnBook && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("portfolio"); }}>
              {game.portfolioSale?.unsolicited ? "View buildings" : "Open Portfolio"}
            </button>
          )}
          {goBuilt && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); useStore.getState().focus(a.bbl!); setPage("property"); }}>
              Open building
            </button>
          )}
          {goSwan && (
            <button className="btn" onClick={() => { dismissAlert(); useStore.getState().focus(a.bbl!); setPage("property"); }}>
              Show on map
            </button>
          )}
          {goTenant && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); useStore.getState().openProperty(a.bbl!, "leasing"); }}>
              Open building
            </button>
          )}
          {goFed && (
            <button className="btn" onClick={() => { dismissAlert(); setPage("economy"); }}>
              Central bank
            </button>
          )}
          {goNotes && (
            <button className="btn" onClick={() => { dismissAlert(); setPage("notes"); }}>
              Open Notes
            </button>
          )}
          {goSale && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("deals"); }}>
              Open bids
            </button>
          )}
          {ground && a.bbl && (
            <button className="btn" onClick={() => { dismissAlert(); useStore.getState().focus(a.bbl!); setPage("property"); }}>
              Open lot
            </button>
          )}
          {!ALWAYS_STOP.has(a.kind) && (
            <button className="btn" title="Show as a toast instead · undo in Settings"
              onClick={() => { useStore.getState().muteAlertKind(a.kind, true); dismissAlert(); }}>
              Mute {MUTE_LABEL[a.kind] ?? "these"}
            </button>
          )}
          <button className={"btn" + (!goBooks && !goOwnBook && !goSale && !goBuilt && !bad ? " btn-buy" : "")} data-esc onClick={dismissAlert}>
            {(bad && !goBooks) || ground ? "OK" : goBooks || goOwnBook || goSale || goBuilt ? "Later" : "OK"}
          </button>
        </div>
        {queued > 0 && (
          <div className="modal-queue">
            {queued} more this month
          </div>
        )}
      </div>
    </div>
  );
}

// Some decisions don't wait their turn. A letter of intent and a live offer
// on your building both take the screen until you answer — they expire, and
// finding out later that one lapsed while you clicked past it is no fun.
/** A papered contract closes itself (sim.ts attentionItems files it as a soft
 *  docket row); only one held for the owner's signature wants an answer. The
 *  card used to wake on every contract, so taking a bid put a second card in
 *  front of the player — "Offer in hand: Accept / Counter / Decline" — for the
 *  sale they had accepted one click earlier. */
function offerWantsAnswer(o: { contract?: boolean; held?: boolean } | undefined): boolean {
  return !!o && !(o.contract && !o.held);
}

function decisionAwake(g: ReturnType<typeof useStore.getState>["game"], popupsOff: boolean): boolean {
  if (!g || g.gameOver) return false;
  // EVERY LETTER IS A CARD (owner, 2026-12-12: "make sure every LOI is a pop up
  // card and stops the game unless you're on autoleasing"). A letter the owner
  // still answers takes the screen whatever the card settings say; a building
  // on auto-lease answers its own (loiNeedsPrincipal), save the major lease it
  // refers up. The clock stops for the same letters (sim.ts stopRule).
  if (g.lois.some((l) => l.awaitM === undefined && loiNeedsPrincipal(g, l))) return true;
  if (popupsOff) return false;
  // Somebody ringing about deeds you never put up is an opportunity: it waits
  // on Portfolio unless the player asked for opportunities to interrupt.
  const opp = opportunitiesStop(g);
  if (g.portfolioSale?.bids?.[0] && (opp || !g.portfolioSale.unsolicited)) return true;
  // Auto-lease letters stay quiet (only a referred major lease comes up).
  // Ground-leased fees never wake the modal — the lessee is the landlord.
  for (const h of Object.values(g.holdings)) {
    if (offerWantsAnswer(h.sale?.offer) && (opp || !h.sale!.unsolicited)) return true;
    // Live bids only — a best-and-final where everyone walked left bids.length
    // > 0 with every row dropped, so the modal still woke and Take errored.
    if ((h.sale?.bids ?? []).some((b) => !b.dropped)) return true;
  }
  return false;
}

export function DecisionModal() {
  // Keep local outcome mounted after a counter resolves (lois may be empty).
  const [outcome, setOutcome] = useState<{ text: string; ok: boolean } | null>(null);
  /* WHAT "DECIDE LATER" HAS TO SURVIVE.
     The deferrals used to live inside `DecisionBody`, which unmounts whenever
     the card sleeps and whenever the answer screen below takes over. So
     deferring the portfolio card and then answering any unrelated letter
     remounted the body with an empty set and put the portfolio card straight
     back in front of the player — the "it asks again" this modal is accused
     of. Up here the set outlives both, because this component is mounted for
     the life of the run whether or not it draws anything. */
  const [deferred, setDeferred] = useState<Set<number | string>>(new Set());
  const awake = useStore((s) => decisionAwake(s.game, s.popupsOff));
  if (!awake && !outcome) return null;
  if (outcome) {
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className={"modal-kicker" + (outcome.ok ? "" : " kicker-inbound")}>
            {outcome.ok ? "Response" : "Failed"}
          </div>
          <div className="modal-title" style={{ fontSize: 20, lineHeight: 1.35 }}>{outcome.text}</div>
          <div className="modal-actions">
            <button className="btn btn-buy" data-esc onClick={() => setOutcome(null)}>OK</button>
          </div>
        </div>
      </div>
    );
  }
  return <DecisionBody setOutcome={setOutcome} deferred={deferred} setDeferred={setDeferred} />;
}

function DecisionBody({
  setOutcome, deferred, setDeferred,
}: {
  setOutcome: (o: { text: string; ok: boolean } | null) => void;
  deferred: Set<number | string>;
  setDeferred: (f: (d: Set<number | string>) => Set<number | string>) => void;
}) {
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const { respondLoi, acceptOffer, declineOffer, counterSale, takeBid } = useStore.getState();
  // Lease counter draft — sliders live in LoiCounterDraft so the modal and
  // the Deals page cannot drift apart.
  const [modalCounter, setModalCounter] = useState(false);
  // …and the same for an offer to buy one of yours. The card had Accept and
  // Decline and nothing between them, so the one move every seller alive makes
  // — pick up the phone once — could only be reached by dismissing the popup
  // and going to find the building's own record. `counterSale` has always
  // handled it, including the unsolicited case; nothing here ever called it.
  const [saleCounter, setSaleCounter] = useState(false);
  const [scPx, setScPx] = useState(0);
  const [saleAcceptConfirm, setSaleAcceptConfirm] = useState<null | { exchange?: boolean }>(null);
  if (!parcels || game.gameOver) return null;

  /* AN INDICATION ON YOUR BOOK IS A DECISION, AND IT ARRIVED SILENTLY.
     A bid on a single building throws this modal; a bid on a portfolio you
     listed did not, so the one trade that moves the most money was the one you
     had to go to Deals and hunt for. Same card, same three answers — the desk
     on the portfolio page still holds the counter slider for a number you want
     to set by hand. */
  // Cards off: only the letters (which always take the screen) are drawn.
  const cardsOff = useStore.getState().popupsOff;
  const pb = cardsOff ? undefined : game.portfolioSale?.bids?.[0];
  /* KEYED ON THE NUMBER, NOT ON THE CARD. "Decide later" has to hold until
     something changes, and a buyer moving their number IS something changing —
     a countered bid that comes back up is new information and belongs back in
     front of the player. A flat "this card is muted" would delete that fuse. */
  const pKey = pb ? `portfolio:${pb.name}:${pb.price}` : "";
  if (pb && !deferred.has(pKey)) {
    const live = game.portfolioSale!;
    const q = portfolioQuote(game, parcels, live.bbls);
    const inside = q.sumOfParts > 0 ? (1 - pb.price / q.sumOfParts) * 100 : 0;
    const inbound = !!live.unsolicited;
    // The schedule the close runs, deed by deed — payoffs, mezzanine, kick,
    // break fee, facility release, tax. Not a second copy of it: the accept
    // button below is spending this exact object.
    const book = portfolioSettlement(game, parcels, live.bbls, pb.price);
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">
            {inbound
              ? `◆ UNSOLICITED BID · ${live.bbls.length} BUILDINGS · NOT LISTED`
              : `◆ PORTFOLIO BID · ${live.bbls.length} BUILDINGS`}
          </div>
          <div className="modal-title">{usd(pb.price)} from <FirmLink name={pb.name} id={pb.firmId} /></div>
          <div className="modal-sub">
            {inbound
              ? `Expires ${monthLabel(pb.expiresM)}`
              : `Expires ${monthLabel(pb.expiresM)} · ask ${usd(live.ask)}`}
          </div>
          <div className="grid">
            <Row k="Bid" v={usd(pb.price)} strong />
            {!inbound && <Row k="vs. your ask" v={pctSigned(pb.price / Math.max(1, live.ask) - 1)} />}
            <Row k="Sum of marks" v={usd(q.sumOfParts)} />
            <Row k="Discount to marks" v={`${inside.toFixed(1)}%`} bad={inside > 10} />
            <PortfolioProceeds book={book} />
            <PortfolioCap q={q} ask={pb.price} bbls={live.bbls} />
            {pb.countered && <Row k="Rounds" v="countered once" bad />}
          </div>
          {/* WHICH BUILDINGS. The card carried a count and nothing else, so on
              an approach — where the buyer picked the deeds — there was no way
              to learn what was being sold without dismissing it. */}
          <PortfolioLegList book={book} />
          <PortfolioBidActions
            key={pKey}
            bid={pb} sumOfParts={q.sumOfParts} book={book} rowClass="modal-actions"
            trailing={
              <button className="btn" data-esc onClick={() => setDeferred((d) => new Set(d).add(pKey))}>
                Decide later
              </button>
            }
          />
        </div>
      </div>
    );
  }

  // A MARKETED BID LIST — the campaign's whole reason for existing.
  const bidBbl = deferred.has(-3) || cardsOff
    ? undefined
    : Object.keys(game.holdings).find((b) =>
      (game.holdings[b].sale?.bids ?? []).some((x) => !x.dropped));
  if (bidBbl) {
    const h = game.holdings[bidBbl];
    const sale = h.sale!;
    const live = (sale.bids ?? [])
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => !b.dropped);
    const top = live[0]!;
    const second = live[1];
    const rec = resolveRec(parcels, game, bidBbl);
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">◆ BIDS IN · {live.length} bidder{live.length === 1 ? "" : "s"}</div>
          <div className="modal-title">{usd(top.b.price)} from <FirmLink name={top.b.name} id={top.b.firmId} /></div>
          <div className="modal-sub">
            {rec?.address ?? bidBbl} · whisper {usd(sale.ask)}
            {second ? ` · second ${usd(second.b.price)}` : ""}
          </div>
          <div className="grid">
            <Row k="Best bid" v={usd(top.b.price)} strong />
            <Row k="vs. whisper" v={pctSigned(top.b.price / Math.max(1, sale.ask) - 1)}
              bad={top.b.price < sale.ask} />
            <Row k="Bidders" v={`${live.length} bidder${live.length === 1 ? "" : "s"}`} />
            {top.b.note && <Row k="Terms" v={top.b.note} />}
          </div>
          <div className="modal-actions">
            <button className="btn btn-buy" onClick={() => { takeBid(bidBbl, top.i, top.b.name); setDeferred((d) => new Set(d).add(-3)); }}>
              Sell to {top.b.name} · {usd(top.b.price)}
            </button>
            <button className="btn" onClick={() => {
              setDeferred((d) => new Set(d).add(-3));
              // straight to the building's Sell tab, where the bids are (owner, 2026-12-01)
              useStore.getState().openProperty(bidBbl, "deal");
            }}>
              All bids…
            </button>
            <button className="btn" data-esc onClick={() => setDeferred((d) => new Set(d).add(-3))}>Decide later</button>
          </div>
        </div>
      </div>
    );
  }

  // Only letters the principal still owns interrupt — covered / leased-fee paper is quiet.
  // a tenant touring the market with your counter has nothing for you to decide until it answers
  const loiOnDesk = (l: (typeof game.lois)[number]) =>
    !deferred.has(l.id) && l.awaitM === undefined && loiNeedsPrincipal(game, l);
  const loi = game.lois.find(loiOnDesk);
  const offerBbl = deferred.has(-1) || cardsOff ? undefined : Object.keys(game.holdings).find((b) => offerWantsAnswer(game.holdings[b].sale?.offer));
  if (!loi && !offerBbl) return null;

  // THE BROKER'S CALL IS NOT A CARD ANY MORE — it is a row on Marketplace.
  //
  // It used to render here, a full-screen backdrop over whatever page you were
  // reading, and it was the only interruption in the game that was not a
  // deadline: a letter of intent expires in weeks and an offer on your own
  // building expires in weeks, but an off-market file runs for a YEAR (sim.ts
  // deletes the approach at a.q + 12). A decision with a twelve-month fuse does
  // not belong in front of the charts. The whole panel — their number, the
  // spread to appraisal, in-place NOI, the going-in cap off the disclosed roll,
  // the stabilised pro-forma, occupancy, demand — and all three of its actions
  // moved verbatim onto the Marketplace page, where the rest of the tape lives.
  // See BrokerCalls() below. The lapse is unchanged and still runs on the
  // engine's clock whether or not anybody opens that page, so the tab carries a
  // count and every row carries its own countdown.

  if (loi) {
    const rec = resolveRec(parcels, game, loi.bbl);
    const h = game.holdings[loi.bbl];
    if (!rec || !h) return null;
    // Market for THIS letter's use — not the blended building ask. Same desk
    // as DealsPage (LoiNegotiate), so the modal and the page never disagree.
    const market = loiMarketPsf(game, parcels, loi);
    const fee = exclusiveFeeRate(h, loi);
    const cost = loiSigningCash(loi, fee);
    const live = game.lois.filter(loiOnDesk);
    const idx = live.findIndex((l) => l.id === loi.id) + 1;
    const short = Math.max(0, Math.ceil((cost - game.cash) / 1000) * 1000);
    const line = locAvailable(game, parcels);
    const fundable = short > 0 && short <= line;
    // No latch here on purpose. Every branch of respondLOI removes the letter
    // from the desk, so a double click is harmless — and a latch that only
    // cleared when the state changed was locking the whole modal any time an
    // action came back with an error instead of a new state.
    const act = (a: "accept" | "decline") => {
      const r = respondLoi(loi.id, a, short > 0);
      // Turning a letter away is your answer, not theirs: it already toasts
      // "Passed.", and a blocking card titled "Their answer" over the word
      // "Passed." read as the tenant walking. Only acceptances (and errors)
      // earn the answer card.
      // A signed lease is news, not a decision: a toast, not a card with an
      // OK button (playtest F3). A failure still takes the card.
      // (the store's respondLoi has already toasted it).
      if (r.msg && !r.ok) setOutcome({ text: r.msg, ok: r.ok });
    };
    const isFinal = loi.stage === "countered";
    // FAR UNDER MARKET (playtest M5): the letter follows the building's ask,
    // so a letter 40% under market is usually the ask's doing. Sign stops
    // being the default; the first button opens the ask.
    const farUnder = market > 0 && loi.rentPsf < market * (1 - ASK_GAP_BAD);
    const askLow = farUnder && currentAskPsfYr(rec, game.econ, h, loi.use ?? dominantUse(rec)) < market * (1 - ASK_GAP_BAD);
    return (
      <div className="modal-backdrop modal-layer-decision" data-queue={live.filter((l) => !deferred.has(l.id)).length}>
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">
            {loi.referred ? "Referred by your desk · " : ""}
            {loi.kind === "renewal" ? "Renewal"
              : loi.kind === "expansion" ? "Incumbent expansion"
                : loi.kind === "prelease" ? `Pre-lease · under construction, delivers ${monthLabel(loi.deliverM ?? game.month)}`
                  : "Letter of intent"}
            {isFinal ? " · final" : ""}
          </div>
          <div className="modal-title">{loi.name}</div>
          <div className="modal-sub">
            {loi.sector}{loi.quality !== undefined ? ` · quality ${loi.quality}/100` : ""} · credit {CREDIT_LABEL[loi.credit]} · {rec.address}{" "}
            <span className="loi-use-tag" title="The kind of space this tenant wants in the building">{LOI_USE_WORD[loi.use ?? rec.class] ?? (loi.use ?? rec.class)} tenant</span>
          </div>
          <LoiTermsGrid loi={loi} game={game} market={market} feeRate={fee} />
          {(() => {
            // The desk's one line on the letter — same helpers as the grid
            // above, signed by whoever covers the building.
            const read = loiRead(game, parcels, loi);
            return read ? (
              <div className="advisor-line">
                {read} <span className="advisor-desk">· {leasingDeskName(game, loi.bbl)}</span>
              </div>
            ) : null;
          })()}
          {farUnder && (
            <div className="advisor-line pf-bad">
              {`$${loi.rentPsf.toFixed(2)}/sf is ${askGapWord(loi.rentPsf / market - 1)} for the term.`}
              {askLow ? " Your ask is the cause: tenants offer what the building asks." : ""}
            </div>
          )}
          {!modalCounter && (
            <div className="modal-actions">
              {farUnder && (
                <button className="btn btn-buy" title="Open this building's asking rent; the letter waits on Deals"
                  onClick={() => {
                    setDeferred((d) => new Set(d).add(loi.id));
                    useStore.getState().markCardSeen(`loi:${loi.id}`);
                    useStore.getState().openProperty(loi.bbl, "ask");
                  }}>
                  Set the ask
                </button>
              )}
              <button
                className={farUnder ? "btn" : "btn btn-buy"}
                disabled={short > 0 && !fundable}
                title={short > 0 ? (fundable ? `Draws ${usd(short)} on the line for fit-out` : `Short ${usd(short)} · line has ${usd(line)}`) : undefined}
                onClick={() => act("accept")}
              >
                {loi.kind === "prelease" ? (isFinal ? "Accept final · signs at delivery" : "Accept · signs at delivery")
                  : short > 0 && fundable ? `Draw ${usd(short)} and sign` : isFinal ? `Accept final · ${usd(cost)}` : `${farUnder ? "Sign anyway" : "Sign"} · ${usd(cost)}`}
              </button>
              {!isFinal && !loi.countered && (
                <button className="btn" title="Rent, TI, free months, annual bump" onClick={() => setModalCounter(true)}>
                  Counter…
                </button>
              )}
              <button className="btn" onClick={() => act("decline")}>Pass</button>
              <button
                className="btn"
                data-esc
                title="Stays on Deals until it expires"
                onClick={() => {
                  setDeferred((d) => new Set(d).add(loi.id));
                  // Seen and put off: the deadline does not stop the clock again.
                  useStore.getState().markCardSeen(`loi:${loi.id}`);
                }}
              >
                Decide later
              </button>
            </div>
          )}
          {modalCounter && !isFinal && !loi.countered && (
            <LoiCounterDraft
              loi={loi}
              market={market}
              feeRate={fee}
              fundShort={short > 0}
              onSend={(c) => {
                const r = respondLoi(loi.id, "counter", short > 0, c);
                if (r.msg) setOutcome({ text: r.msg, ok: r.ok });
                setModalCounter(false);
              }}
              onBack={() => setModalCounter(false)}
            />
          )}
          <div className="modal-queue">
            {idx} of {live.length}
            {short > 0 && (fundable
              ? ` · fit-out exceeds cash by ${usd(short)} · draws on the line`
              : ` · short ${usd(short)} · line has ${usd(line)}`)}
          </div>
        </div>
      </div>
    );
  }

  const h = game.holdings[offerBbl!]!;
  const rec = resolveRec(parcels, game, offerBbl!);
  const offer = h.sale!.offer!;
  if (!rec || !parcels) return null;
  // Same waterfall acceptSaleOffer runs — loan, kicker, break fee, facility release, tax.
  const proceeds = saleProceedsToSeller(game, parcels, h, offer.price);
  const onFund = !!(h.fundOwned && game.fund && !game.fund.settled);
  // A syndicate's investors are paid out of the closing at the month's end:
  // what is yours is what is left after their waterfall share.
  const cashAtClose = sellerCashAtClose(game, parcels, h, offer.price);
  const value = ownedHoldingValue(game, parcels, h);
  const counterBounds = (() => {
    const b = counterPriceBounds(offer.price, apMid(offerBbl!, value));
    return { ...b, min: Math.max(b.min, offer.price + b.step) };
  })();
  if (saleAcceptConfirm) {
    return (
      <SaleAcceptConfirm
        address={rec.address}
        price={offer.price}
        net={sellerCashAtClose(game, parcels, h, offer.price)}
        exchangeNote={saleExchangeNote(game, parcels, h, offer.price)}
        onCancel={() => setSaleAcceptConfirm(null)}
        onConfirm={() => {
          acceptOffer(offerBbl!);
          setSaleAcceptConfirm(null);
        }}
      />
    );
  }
  return (
    <div className="modal-backdrop modal-layer-decision">
      <div className="modal" role="dialog" aria-modal="true">
        {/* WHICH DIRECTION THIS DEAL POINTS, before anything else on the card.
            An offer to buy YOUR building and a letter of intent you sent for
            somebody else's arrive in the same modal shape, and the player has
            to know inside a second which one they are looking at — the money
            moves the opposite way. The unsolicited ones get the strongest form
            of it because nothing on screen led up to them. */}
        <div className={"modal-kicker" + (h.sale!.unsolicited ? " kicker-inbound" : "")}>
          {h.sale!.unsolicited
            ? "◆ UNSOLICITED OFFER · NOT LISTED"
            : "Offer to buy · you are selling"}
        </div>
        <div className="modal-title">{usd(offer.price)} for {rec.address}</div>
        {/* AN UNSOLICITED APPROACH HAS NO ASK TO COMPARE TO. The engine parks
            the approach in `sale` with ask = their number, so this card said
            "Your ask is $1.88M · vs. your ask 0.0%" about a building the
            player never listed. The number is theirs; say so. */}
        <div className="modal-sub">
          {h.sale!.unsolicited
            ? <>Expires {monthLabel(offer.expiresM)}{offer.from ? <> · <FirmLink name={offer.from} id={offer.firmId} /></> : null}</>
            : <>Expires {monthLabel(offer.expiresM)} · ask {usd(h.sale!.ask)}{offer.from ? <> · <FirmLink name={offer.from} id={offer.firmId} /></> : null}</>}
        </div>
        <div className="grid">
          <Row k="Offer" v={usd(offer.price)} strong />
          {!h.sale!.unsolicited && <Row k="vs. your ask" v={pctSigned(offer.price / h.sale!.ask - 1)} />}
          {/* The room behind the number: the next-best bid that month (bid round). */}
          {offer.cover && <Row k="Next best bid" v={`${usd(offer.cover.price)} · ${offer.cover.from}`} />}
          <Row k="vs. appraisal" v={pctSigned(offer.price / apMid(offerBbl!, value) - 1)} />
          <Row k="Loan payoff" v={usd(proceeds.loanPayoff)} />
          {proceeds.breakFee > 0 && <Row k="Break fee" v={usd(proceeds.breakFee)} bad />}
          {proceeds.kick > 0 && <Row k="Lender kicker" v={usd(proceeds.kick)} bad />}
          {proceeds.release > 0 && <Row k="Facility release" v={usd(proceeds.release)} bad />}
          {proceeds.partner > 0 && <Row k={`To ${h.jv?.partner ?? "your partner"} (${Math.round((h.jv?.share ?? 0) * 100)}%)`} v={usd(proceeds.partner)} bad />}
          {proceeds.investors > 0 && <Row k="To investors (waterfall)" v={usd(proceeds.investors)} bad title="Capital, 12% pref and promote split · paid at month-end" />}
          <Row k="Gain over basis" v={usd(proceeds.gain)} bad={proceeds.gain < 0} />
          {/* A fund deed's gain passes through the vehicle: the proceeds go to
              the fund, and the sponsor's own tax is its co-invest share. */}
          {proceeds.tax > 0 && (saleClosesIntoExchange(game, h, proceeds.tax)
            ? <Row k="Capital-gains tax · deferred (1031)" v={usd(proceeds.tax)} title={saleExchangeNote(game, parcels, h, offer.price) ?? undefined} />
            : <Row k={onFund ? "Your share of gains tax" : "Capital-gains tax"} v={usd(proceeds.tax)} bad />)}
          {onFund && <Row k="To the fund" v={usd(proceeds.toSeller)} />}
          {!onFund && !!h.fundShare && game.fund && !game.fund.settled && <Row k={`To the fund (${Math.round(h.fundShare * 100)}%)`} v={usd(Math.round(proceeds.toSeller * h.fundShare))} />}
          <Row k="Net to you" v={usd(cashAtClose)} strong bad={cashAtClose < 0} />
        </div>
        {(() => {
          // The broker's one line: price against the mark and the basis, tax
          // from the same waterfall the buttons run.
          const read = saleOfferRead(game, parcels, h, offer);
          return read ? (
            <div className="advisor-line">
              {read} <span className="advisor-desk">· Broker</span>
            </div>
          ) : null;
        })()}
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={() => setSaleAcceptConfirm({})}>
            Accept · net {usd(cashAtClose)}
          </button>
          {!offer.countered && !offer.retrade && offer.counterM !== game.month && !saleCounter && (
            <button className="btn" onClick={() => { setScPx(counterFrom(h.sale!.ask, offer.price)); setSaleCounter(true); }}>
              Counter…
            </button>
          )}
          <button className="btn" onClick={() => declineOffer(offerBbl!)}>Decline</button>
          <button className="btn" data-esc title="Stays live until it expires" onClick={() => setDeferred((d) => new Set(d).add(-1))}>
            Decide later
          </button>
        </div>
        {offer.countered && (
          <div className="modal-queue">They took your number.</div>
        )}
        {saleCounter && !offer.countered && (
          <>
            <Slider
              label="Counter"
              value={scPx || counterFrom(h.sale!.ask, offer.price)}
              min={counterBounds.min}
              max={counterBounds.max}
              step={counterBounds.step}
              typedMin={counterBounds.typedMin}
              typedMax={counterBounds.typedMax}
              editable="price"
              onChange={setScPx}
              format={(v) => `${usd(v)} · +${((v / offer.price - 1) * 100).toFixed(1)}% vs bid`}
              marks={[
                { at: Math.round(offer.price * 1.03), label: "+3%" },
                { at: Math.round(offer.price * 1.08), label: "+8%" },
                { at: h.sale!.ask, label: "ask" },
              ]}
              hint="Above their bid · they answer on their own numbers, once a month"
            />
            <div className="modal-actions">
              <button className="btn" onClick={() => { counterSale(offerBbl!, scPx || counterFrom(h.sale!.ask, offer.price)); setSaleCounter(false); }}>
                Counter at {usd(scPx || counterFrom(h.sale!.ask, offer.price))}
              </button>
              <button className="btn" onClick={() => setSaleCounter(false)}>Back</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function GameOverPage() {
  const game = useStore((s) => s.game)!;
  const over = game.gameOver!;
  const peak = Math.max(...game.nwHistory);
  const finalNw = game.nwHistory[game.nwHistory.length - 1] ?? 0;
  const realized = game.exits.reduce((a, e) => a + e.gain, 0);
  const miles = Object.keys(game.milestones ?? {}).length;
  // WHERE THE FIRM FINISHED, AND ITS BEST YEAR. The card listed the firm's
  // own numbers and nothing to read them against; the street is the scale.
  const marks = (game.yearMarks ?? []).filter((m) => m.y >= 0);
  const best = marks.length ? marks.reduce((a, m) => (m.rank < a.rank ? m : a), marks[0]) : null;
  const years = Math.floor(game.month / 12);
  return (
    <div className="page-backdrop">
      <div className="page gameover-page">
        {/* `over.complete` was never assigned by anything — the century stopped
            being an ending when it became a marker you pass (see the milestone
            in sim.ts, "It used to set gameOver and stop the run cold"), and
            this branch was left behind. The only way the run ends is
            insolvency, so that is the only title there is. */}
        <div className="page-title">Game over</div>
        <p style={{ maxWidth: 640, margin: "10px auto" }}>{over.cause}</p>
        <NWChart data={game.nwHistory} height={140} />
        <div className="stat-strip gameover-stats" style={{ justifyContent: "center", marginTop: 14 }}>
          <Big label="Final net worth" value={usd(finalNw)} bad={finalNw < 0} />
          <Big label="Peak" value={usd(peak)} />
          <Big label="Realized gains" value={usd(realized)} bad={realized < 0} />
          <Big label="Exits" value={String(game.exits.length)} />
          <Big label="Taxes paid" value={usd(game.taxesPaid ?? 0)} />
          <Big label="Milestones" value={`${miles} / ${MILESTONES.length}`} />
          {best && <Big label="Best rank" value={`${ordinal(best.rank)} of ${best.of} · ${START_YEAR + best.y}`} />}
          <Big label="Years" value={String(years)} />
        </div>
        {/* THE RUN IS OVER IS NOT THE SAME AS THE CITY IS OVER.
            The only way out of this screen was "Start a new run", which rerolls
            the seed — so the town you had just spent forty years in stopped
            existing at the exact moment you wanted to go back three years and
            do it differently. Worse, the Saves page opened
            correctly UNDERNEATH this card and every button on it was
            unclickable, so it looked like the game had simply eaten your
            saves. */}
        <PostMortem />
        {!isIronman(game) && <RewindRow seed={game.seed} month={game.month} />}
        <div className="btn-row" style={{ marginTop: 16, justifyContent: "center" }}>
          {!isIronman(game) && (
            <button className="btn" onClick={() => useStore.getState().setPage("saves")}
              title="Load an earlier save of this city">
              ⛁ Load an earlier save
            </button>
          )}
          <button className="btn btn-buy" onClick={() => useStore.getState().newRun()}>Start a new run</button>
        </div>
        <div className="hint" style={{ textAlign: "center", marginTop: 10 }}>
          {isIronman(game) ? "Ironman: this run is over." : "New run = new city. Earlier saves restore this city."}
        </div>
      </div>
    </div>
  );
}

/**
 * WHAT KILLED IT. The card used to give the totals and a net-worth line, and
 * the line only says THAT the firm fell. The ledger says why: each of the last
 * few years' operating cash, bucket by bucket (the same BooksYear the Books
 * page reads), and the deeds lost on the way down. A run that dies of carry
 * on two unlet deliveries reads as exactly that.
 */
function PostMortem() {
  const game = useStore((s) => s.game)!;
  const yrs = (game.books ?? []).slice(-5);
  const lo = (yrs[0]?.yr ?? 0) * 12;
  const forced = (game.exits ?? []).filter((e) => e.forced && e.soldM >= lo);
  const events = (game.sponsor?.events ?? []).filter((e) => e.m >= lo);
  if (!yrs.length) return null;
  const opCash = (b: (typeof yrs)[number]) => b.noi + b.interest - b.debtSvc - b.leasing - b.capex - b.dev - b.taxes - b.ga;
  const worst = yrs.reduce((a, b) => (opCash(b) < opCash(a) ? b : a), yrs[0]);
  const big = (b: (typeof yrs)[number]) => {
    const out: [string, number][] = [["debt service", b.debtSvc], ["development", b.dev], ["overhead", b.ga], ["taxes", b.taxes], ["leasing", b.leasing], ["capex", b.capex]];
    return out.sort((x, y) => y[1] - x[1])[0];
  };
  const [bigName, bigAmt] = big(worst);
  return (
    <div className="page-section gameover-postmortem" style={{ marginTop: 16, maxWidth: 980, marginLeft: "auto", marginRight: "auto" }}>
      <div className="page-section-head">Operating cash · last {yrs.length} year{yrs.length === 1 ? "" : "s"}</div>
      <table className="tbl tbl-static">
        <thead>
          <tr><th>Year</th><th className="num">Rent in (NOI)</th><th className="num">Interest earned</th><th className="num">Debt service</th><th className="num">Leasing &amp; capex</th><th className="num">Development</th><th className="num">Overhead</th><th className="num">Tax</th><th className="num">Operating cash</th></tr>
        </thead>
        <tbody>
          {yrs.map((b) => {
            const c = opCash(b);
            return (
              <tr key={b.yr}>
                <td>{START_YEAR + b.yr}</td>
                <td className="num">{usd(b.noi)}</td>
                <td className="num">{usd(b.interest)}</td>
                <td className="num">{usd(-b.debtSvc)}</td>
                <td className="num">{usd(-(b.leasing + b.capex))}</td>
                <td className="num">{usd(-b.dev)}</td>
                <td className="num">{usd(-b.ga)}</td>
                <td className="num">{usd(-b.taxes)}</td>
                <td className={"num" + (c < 0 ? " neg" : "")}><strong>{usd(c)}</strong></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hint">
        NOI + interest − operating outflows, excl. purchases, sales, borrowing. Worst year {START_YEAR + worst.yr} ·
        largest outflow {bigName} {usd(bigAmt)}.
      </div>
      {/* One list in date order: the forced sales and the lender's actions
          were two runs of Jan–Mar one after the other, so the story read
          backwards halfway down. */}
      {(forced.length > 0 || events.length > 0) && (
        <ul className="gameover-events">
          {(() => {
            // ONE SALE, ONE LINE. A creditors' sale is recorded twice — as the
            // exit and as the lender's mark on the sponsor — and the list said
            // the same building was "sold under duress" and "taken by the
            // lender" in the same month. The mark rides on the sale's line.
            const what = (e: (typeof events)[number]) =>
              `${e.kind === "seized" ? "seized by lender" : e.kind === "deficiency" ? "deficiency judgment" : e.kind === "dpo" ? "discounted payoff" : "forced sale"}${e.amount > 0 ? ` · ${usd(e.amount)} shortfall` : ""}`;
            const used = new Set<number>();
            const sales = forced.map((e) => {
              const j = events.findIndex((x, i) => !used.has(i) && x.m === e.soldM && x.address === e.address);
              if (j >= 0) used.add(j);
              return { m: e.soldM, k: `f${e.bbl}${e.soldM}`, text: `${e.address} · forced sale ${usd(e.price)} · basis ${usd(e.basis)}${j >= 0 ? ` · ${what(events[j])}` : ""}` };
            });
            return [...sales, ...events.flatMap((e, i) => used.has(i) ? [] : [{ m: e.m, k: `s${i}`, text: `${e.address} · ${what(e)}` }])];
          })().sort((a, b) => a.m - b.m).map((r) => (
            <li key={r.k}><span className="mono dim">{monthLabel(r.m)}</span> {r.text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * GO BACK A FEW YEARS. The rewind points are the first autosave of each of the
 * run's last few calendar years (see writeRewind in the store) — the lesson
 * of a balloon that landed in a bad market is worth more replayed from the
 * January before it than read about on this card.
 */
function RewindRow({ seed, month }: { seed: number; month: number }) {
  const [points, setPoints] = useState<SaveMeta[]>([]);
  useEffect(() => {
    let live = true;
    void listSaves().then((all) => {
      if (!live) return;
      const pre = rewindPrefix(seed);
      setPoints(all.filter((m) => m.slot.startsWith(pre) && m.month < month).sort((a, b) => b.month - a.month));
    }).catch(() => { /* no save store: nothing to offer */ });
    return () => { live = false; };
  }, [seed, month]);
  if (!points.length) return null;
  return (
    <div style={{ marginTop: 16, textAlign: "center" }}>
      <div className="page-section" style={{ textAlign: "center" }}>Rewind</div>
      <div className="btn-row" style={{ justifyContent: "center", flexWrap: "wrap" }}>
        {points.map((m) => (
          <button key={m.slot} className="btn" onClick={() => void useStore.getState().loadFrom(m.slot)}
            title={`Cash ${usd(m.cash)}`}>
            ↺ {monthLabel(m.month)}
          </button>
        ))}
      </div>
    </div>
  );
}

// The net-worth line, drawn plainly: a century in one stroke.
