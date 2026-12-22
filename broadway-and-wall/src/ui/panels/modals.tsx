import type { GameState, Holding, Workout } from "@/shared/engineTypes";
import { isIronman } from "@/shared/setup";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { dominantUse } from "@/iface/gen/mix";
import { ASK_GAP_BAD, askGapWord } from "@/ui/panels/file/read";
import { FirmLink } from "@/ui/FirmLink";
import { useEffect, useState } from "react";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { useStore, rewindPrefix } from "@/state/store";
import { listSaves, type SaveMeta } from "@/state/saves";
import { monthLabel } from "@/shared/types";
import { CREDIT_LABEL, START_YEAR } from "@/shared/types";
import { ownedHoldingValue, ownedMonthlyNoi, resolveRec } from "@/iface/gen/value";
import { ordinal } from "@/iface/gen/standing";
import { counterFrom, groundLeaseFreeReversion, saleClosesIntoExchange, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { opportunitiesStop } from "@/iface/gen/sim";
import { MILESTONES } from "@/shared/sim";
import { exclusiveFeeRate, loiNeedsPrincipal } from "@/iface/gen/leasing";
import { portfolioQuote, portfolioSettlement } from "@/iface/gen/portfolio";
import { fundableNow, locRate } from "@/iface/gen/credit";
import { deedDebtService } from "@/ui/deedMarks";
import { usd } from "@/ui/format";
import { PortfolioCap, PortfolioLegList, PortfolioProceeds, PortfolioBidActions } from "@/ui/panels/PortfolioPage";
import { apMid, devUseLabel, NWChart, Big, Row } from "@/ui/panels/shared";
import { letterRead, LoiCounterDraft, LoiTermsGrid, loiMarketPsf, cannotSign, signingFunds } from "@/ui/panels/LoiNegotiate";
import { SaleAcceptConfirm, exchangeLine } from "@/ui/panels/SaleConfirm";
import { sameSpace } from "@/ui/panels/DealsPage";

import { atClosing, COUNTER_RULE, counterAt, CREDIT_WORDS, defaultedLoan, leasingDeskName, loiRead, saleOfferRead, overUnder, workoutRead } from "@/ui/advisor";
import { useNativeReads } from "@/state/nativeReads";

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
 * It fires once per building when the lender gives notice and once when it
 * files. Closing it is free: the choices stay on the building's page and in the
 * attention list. An extension you just agreed is not news and raises no card.
 * It is not on the pop-up switch: a lender about to take a building is the one
 * card nobody turned pop-ups off to miss.
 */
const noticeKey = (w: Workout) => `default:${w.bbl}:${w.startM}:${w.stage}`;
/** The default notice waiting to be read, the nearest date first. */
function noticesWaiting(g: GameState | null, seen: string[]): Workout[] {
  if (!g || g.gameOver) return [];
  return Object.values(g.workouts ?? {})
    .filter((w) => w.stage !== "forbearance" && !seen.includes(noticeKey(w))
      && !!g.holdings[w.bbl] && !!defaultedLoan(w, g.holdings[w.bbl]))
    .sort((a, b) => (a.saleM ?? a.decideM) - (b.saleM ?? b.decideM));
}

export function DefaultNoticeModal() {
  // Idle: do not subscribe to full `game` — walking the book for "rest of CF"
  // on every Advance was one of the click-lag culprits.
  const awake = useStore((s) => noticesWaiting(s.game, s.cardSeen).length > 0);
  if (!awake) return null;
  return <DefaultNoticeBody />;
}

function DefaultNoticeBody() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const setPage = useStore((s) => s.setPage);
  const select = useStore((s) => s.select);
  const focus = useStore((s) => s.focus);
  const seen = useStore((s) => s.cardSeen);
  const { serviceWorkout, cureDefault, markCardSeen } = useStore.getState();
  const waiting = noticesWaiting(game, seen);
  const open = waiting[0];
  if (!parcels || !open) return null;
  const h = game.holdings[open.bbl];
  const loan = defaultedLoan(open, h)!;

  const filed = open.stage === "foreclosure";
  const deadline = open.saleM ?? open.decideM;
  const monthsLeft = Math.max(0, deadline - game.month);
  const value = ownedHoldingValue(game, parcels, h);
  const owed = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  const equity = value - owed;
  // what the engine charges a month to a borrower who keeps paying (service_workout)
  const monthly = Math.round(loan.monthlyPmt * 1.15);
  const have = fundableNow(game, parcels);
  const canPay = have >= open.cure;
  // the engine files only when cash and the line cannot make the ordinary payment (coupon_fundable)
  const waits = have >= loan.monthlyPmt;
  const payOff = open.cause === "balloon";
  // Can the other buildings carry this loan while you sell it? What they earn
  // after their own loans and the line's interest, not before.
  const others = Object.keys(game.holdings).filter((b) => b !== open.bbl)
    .reduce((a, b) => a + ownedMonthlyNoi(game, parcels, game.holdings[b]) - deedDebtService(game, parcels, b).dsMo, 0)
    - ((game.loc?.balance ?? 0) * locRate(game)) / 100 / 12;
  const dismiss = () => markCardSeen(noticeKey(open));
  const address = resolveRec(parcels, game, open.bbl)?.address ?? open.bbl;
  const why = open.cause === "balloon" ? "The loan came due and was not repaid"
    : open.cause === "covenant" ? "The loan's terms were broken (covenant breach)" : "Loan payments were missed";

  return (
    <div className="modal-backdrop modal-layer-default" data-queue={waiting.length}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 660 }}>
        <div className="modal-kicker">{open.lender} · {monthLabel(game.month)}</div>
        <div className="modal-title">
          {filed ? `Foreclosure filed · ${address}` : `Notice of default · ${address}`}
        </div>
        <div className="modal-sub">
          {filed
            ? `The lender auctions the building in ${monthLabel(deadline)}. Until then: pay in full, sell it, or hand it back.`
            : `${why}. ${waits ? "No foreclosure while you can make its monthly payment."
                : `The lender can start foreclosure in ${monthsLeft} month${monthsLeft === 1 ? "" : "s"}.`}`}
        </div>
        <div className="grid" style={{ marginTop: 10 }}>
          <Row k={payOff ? "To pay off the loan" : "To clear the default"} v={usd(open.cure)} strong
            title={payOff ? "The whole balance and the lender's costs." : open.cause === "covenant" ? "Paid off the balance, so the loan meets its terms again." : "The missed payments and the lender's costs. The loan then goes on as before."} />
          <Row k="Cash and line of credit" v={usd(have)} bad={!canPay} />
          <Row k="Balance owed" v={usd(owed)} title={h.mezz ? "The mortgage and the mezzanine loan behind it." : undefined} />
          <Row k="Appraised value" v={usd(value)} />
          <Row k={equity >= 0 ? "Your equity" : "Owed above value"} v={usd(Math.abs(equity))} bad={equity < 0}
            title="Appraised value less the balance owed." />
          <Row k="Monthly payment in default" v={`${usd(monthly)} / mo`} bad={waits && others < monthly}
            title="The normal payment and 15% on top, for as long as the loan is in default." />
          <Row k="Other buildings after loans" v={`${usd(others)} / mo`} bad={others < monthly}
            title="What your other buildings earn in a month, less their own loan payments and the interest on your line of credit." />
        </div>
        {!filed && others > monthly && (
          <div className="hint" style={{ marginTop: 8 }}>Your other buildings earn enough to make this payment.</div>
        )}
        {(() => {
          const read = workoutRead(game, parcels, open, h);
          return read ? (
            <div className="advisor-line">
              {read} <span className="advisor-desk">· Your loans team</span>
            </div>
          ) : null;
        })()}
        <div className="btn-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          <button className={"btn" + (canPay ? " btn-primary" : "")} disabled={!canPay}
            title={canPay ? undefined : `You have ${usd(have)}`} onClick={() => cureDefault(open.bbl)}>
            {payOff ? `Pay off loan · ${usd(open.cure)}` : `Pay ${usd(open.cure)} and clear it`}
          </button>
          {!filed && !open.servicing && (
            <button className="btn" disabled={have < monthly}
              title={have < monthly ? `You have ${usd(have)} and need ${usd(monthly)} a month`
                : `Stops foreclosure while you pay. ${payOff ? "The loan itself is still owed; the lender waits a year at most." : "After 12 months of payments the lender closes the default."}`}
              onClick={() => { serviceWorkout(open.bbl, true); dismiss(); }}>
              Pay monthly · {usd(monthly)}/mo
            </button>
          )}
          <button className="btn" title="Sell it, ask for more time or hand it back" onClick={() => { select(open.bbl); focus(open.bbl, true); setPage("property"); dismiss(); }}>
            Open building
          </button>
          <button className="btn" data-esc onClick={dismiss}>Close</button>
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
  // THE LENDER'S NOTICE COMES FIRST: news waits behind a building you can lose.
  const awake = useStore((s) =>
    !s.game?.gameOver && !noticesWaiting(s.game, s.cardSeen).length && (s.game?.alerts ?? []).some((a) => ALWAYS_STOP.has(a.kind) || (!s.alertsOff && !s.mutedAlerts.includes(a.kind))));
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
    // old news is dropped without a word; it is in the news list
    useStore.getState().passAlerts((a) => { const st = useStore.getState(); return cardStays(st.game!, a, st.alertsOff, st.mutedAlerts); },
      (a) => stale(useStore.getState().game!, a));
  }, [stray]);
  if (!awake || stray) return null;
  return <AlertBody />;
}

/** A card more than a year old is no longer news. */
const stale = (g: GameState, a: AlertRow) => g.month - a.q > 12;
type AlertRow = NonNullable<NonNullable<ReturnType<typeof useStore.getState>["game"]>["alerts"]>[number];
/** Does this card stay on screen? A swan always; anything else unless the cards are off, its kind is muted, or it does not take the screen. */
/** Cards no setting silences: a swan, and the central bank moving (owner, Oct 2026). */
const ALWAYS_STOP = new Set<string>(["swan", "fed"]);
function cardStays(g: NonNullable<ReturnType<typeof useStore.getState>["game"]>, a: AlertRow, off: boolean, muted: string[]): boolean {
  if (stale(g, a)) return false;
  if (ALWAYS_STOP.has(a.kind)) return true;
  if (off || muted.includes(a.kind)) return false;
  return alertTakesScreen(g, a);
}
/** What "don't stop me for these" mutes, in the player's words. */
const MUTE_LABEL: Record<string, string> = {
  bank: "bank failures", portfolio: "package sales", ground: "ground leases",
  sale: "bids on your sales", delivered: "deliveries", tenant: "large tenant defaults",
};
function alertTakesScreen(g: NonNullable<ReturnType<typeof useStore.getState>["game"]>, a: AlertRow): boolean {
  if (opportunitiesStop(g)) return true;
  // A new central-bank chair stops the game (owner, Oct 2026).
  // A swan is the event the city will date itself by — it takes the screen.
  if (a.kind === "ground" || a.kind === "tenant" || a.kind === "sale" || a.kind === "fed" || a.kind === "delivered" || a.kind === "swan") return true;
  return a.kind === "portfolio" && a.tone === "good" && !!g.portfolioSale && !g.portfolioSale.unsolicited;
}

function AlertBody() {
  useNativeReads();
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
    portfolio: ["Buildings seized", "Package bid"],
    ground: ["Ground-lease default", "Ground lease signed"],
    sale: ["Sale failed", "Bids in"],
    fed: ["New central bank chair", "New central bank chair"],
    delivered: ["Building delivered", "Building delivered"],
    tenant: ["Large tenant gone", "Large tenant gone"],
  };
  let kicker = (KICKER[a.kind] ?? ["Alert", "Alert"])[bad ? 0 : 1];
  // "Your portfolio" over a call you did not make reads as though the game has
  // put your book on the market. It has not: they chose the deeds and rang.
  if (a.kind === "portfolio" && !bad && game.portfolioSale?.unsolicited) kicker = "Bid you did not ask for";
  const queued = (game.alerts?.length ?? 1) - 1;
  // A seized rival book is inventory, not scenery — the package is on Market.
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
  const glReview = gl ? (gl.review === "cpi" ? "Rises with prices each year, 2% to 4%" : gl.review === "fmv" ? "Reset to market every 20 years, with a cap" : `+${gl.stepPct}% every ${Math.round(gl.stepEveryM / 12)} years`) : "";
  return (
    <div className={"modal-backdrop alert-back" + (bad ? " alert-tint-bad" : "") + (ground ? " alert-tint-ground" : "")} data-queue={queued + 1}
      onClick={(e) => { if (e.target === e.currentTarget) dismissAlert(); }}>
      <div className={"modal alert-card " + (bad ? "alert-bad" : "alert-good") + (ground ? " alert-ground" : "")} role="dialog" aria-modal="true">
        {ground && (
          <div className="ground-banner" aria-hidden="true">
            <span className="ground-banner-word">Ground lease</span>
            <span className="ground-banner-sub">you rent out the land, not space in a building</span>
          </div>
        )}
        <div className="alert-kicker" title={a.kind === "swan" ? "A rare event that few saw coming" : undefined}>{kicker}</div>
        <div className="modal-title">{a.title}</div>
        <div className="modal-sub">{monthLabel(a.q)}</div>
        <div className="alert-body">{a.body}</div>
        {gl && !bad && (
          <div className="ground-terms">
            <div><span>Term</span><b>{glYears} years · to {monthLabel(gl.endM)}</b></div>
            <div><span>Ground rent</span><b>{usd(gl.rentYr)} / yr</b></div>
            <div><span>Rent review</span><b>{glReview}</b></div>
            <div><span>Builds</span><b>The tenant{gl.floors && gl.use ? ` · ${gl.floors} floors, ${devUseLabel(gl.use).toLowerCase()}` : ""}</b></div>
            <div><span>Runs the building</span><b>The tenant</b></div>
            <div><span>At the end</span><b>{groundLeaseFreeReversion(gl) ? "The building becomes yours" : "You buy the building, or it is cleared"}</b></div>
          </div>
        )}
        {a.detail && <div className="alert-detail">{a.detail}</div>}
        <div className="alert-foot">
          {ground && !bad
            ? "Signed from your ground-lease offers."
            : goBooks
            ? "For sale on Market as one package, cash only."
            : goOwnBook
              ? game.portfolioSale?.unsolicited
                ? "You did not list these. Accept, counter or decline on Portfolio or Deals."
                : "Answer on Portfolio or Deals before it expires."
              : goBuilt
                // what the deed actually carries (dev.ts delivery sets it only
                // by the firm's default, autoLeaseOnClose): a first building
                // delivers with auto-lease OFF, and this line used to say it
                // was on, so the player waited for leases nobody was signing
                ? game.holdings[a.bbl!]?.autoLease
                  ? "Auto-lease is on: your team signs tenants at your rent setting. Large leases still come to you."
                  : "Auto-lease is off: tenants' letters come to you to sign, on Leasing."
              : goFed
                ? "Interest rates and prices may change course."
              : goSale
                ? "Accept, ask for final bids, or counter on Deals, Your sales."
              : goTenant
                ? "The space is refitted, then offered for rent again."
              : a.kind === "swan" && bad ? "Nothing to answer. Check which loans come due this year."
              : "Nothing to answer."}
        </div>
        <div className="modal-actions">
          {goBooks && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("market"); }}>
              See the package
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
              Open building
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
            <button className="btn" title="Show these as a short message instead of a card. Undo in Settings."
              onClick={() => { useStore.getState().muteAlertKind(a.kind, true); dismissAlert(); }}>
              Mute {MUTE_LABEL[a.kind] ?? "these"}
            </button>
          )}
          <button className={"btn" + (!goBooks && !goOwnBook && !goSale && !goBuilt && !bad ? " btn-buy" : "")} data-esc onClick={() => dismissAlert()}>
            {goOwnBook || goSale ? "Decide later" : goBooks || goBuilt ? "Close" : "OK"}
          </button>
        </div>
        {queued > 0 && (
          <div className="modal-queue">
            {queued} more alert{queued === 1 ? "" : "s"}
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
  const awake = useStore((s) => decisionAwake(s.game, s.popupsOff));
  if (!awake && !outcome) return null;
  if (outcome) {
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className={"modal-kicker" + (outcome.ok ? "" : " kicker-inbound")}>
            {outcome.ok ? "Their answer" : "Not done"}
          </div>
          <div className="modal-title" style={{ fontSize: 20, lineHeight: 1.35 }}>{outcome.text}</div>
          <div className="modal-actions">
            <button className="btn btn-buy" data-esc onClick={() => setOutcome(null)}>OK</button>
          </div>
        </div>
      </div>
    );
  }
  return <DecisionBody setOutcome={setOutcome} />;
}

/** Months to buy another property before a put-off tax falls due (engine tables.rs EXCHANGE_WINDOW_M). */
const EXCHANGE_WINDOW_M = 6;
/**
 * WHERE THE MONEY GOES, line by line: what comes off a price before the cash
 * reaches you, on the bids card and the offer card alike. The engine's own
 * waterfall (saleProceedsToSeller), so the lines add up to the net under them.
 */
function SaleCosts({ h, price }: { h: Holding; price: number }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels)!;
  const p = saleProceedsToSeller(game, parcels, h, price);
  const net = sellerCashAtClose(game, parcels, h, price);
  const deferred = saleClosesIntoExchange(game, h, p.tax);
  const fund = game.fund && !game.fund.settled ? game.fund : null;
  // the fund's building pays the fund; a share of any other goes to it
  const toFund = !fund ? 0 : h.fundOwned ? p.toSeller : h.fundShare ? Math.round(p.toSeller * h.fundShare) : 0;
  // deposits and brokers' bills the engine takes off at the close
  const owed = p.toSeller - toFund - p.investors - (deferred ? 0 : p.tax) - net;
  const off = (k: string, v: number, title?: string) => (Math.abs(v) > 1 ? <Row k={k} v={usd(-v)} title={title} /> : null);
  return (
    <>
      {off("Selling costs", price - p.net, "Brokers and closing costs.")}
      {off("Loan payoff", p.loanPayoff, p.forgiven > 0 ? `The lender lets the last ${usd(p.forgiven)} go.` : undefined)}
      {off("Prepayment penalty", p.breakFee, "The lender's charge for repaying the loan early.")}
      {off("Lender's share of the gain", p.kick, "This loan gives the lender part of the profit on a sale.")}
      {off("Paid to portfolio facility", p.release, "The part of the loan over several buildings that must be repaid to let this one go.")}
      {off(`To ${h.jv?.partner ?? "your partner"} (${Math.round((h.jv?.share ?? 0) * 100)}%)`, p.partner)}
      {off("To investors", p.investors, "Their capital, 12% a year on it, and their share of the profit. Paid at month end.")}
      {off(h.fundOwned ? "To the fund" : `To the fund (${Math.round((h.fundShare ?? 0) * 100)}%)`, toFund)}
      {!deferred && off(h.fundOwned && fund ? "Your share of gains tax" : "Capital gains tax", p.tax)}
      {off("Deposits and broker bills", owed, "Tenants' deposits go to the buyer with the building, and unpaid leasing commissions are settled.")}
      <Row k={net < 0 ? "You pay at closing" : "You receive at closing"} v={usd(Math.abs(net))} strong bad={net < 0} />
      {deferred && <Row k="Tax put off" v={`${usd(p.tax)} if you buy by ${monthLabel(game.month + EXCHANGE_WINDOW_M)}`}
        title={exchangeLine(game, parcels, h, price) ?? undefined} />}
      <Row k={p.gain < 0 ? "Loss for tax" : "Taxable gain"} v={usd(Math.abs(p.gain))}
        title="The price after selling costs, less what the building cost you after depreciation. It can be a gain on a building sold for less than it cost." />
    </>
  );
}

function DecisionBody({ setOutcome }: { setOutcome: (o: { text: string; ok: boolean } | null) => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const { respondLoi, acceptOffer, declineOffer, counterSale, takeBid, markCardSeen } = useStore.getState();
  /* "DECIDE LATER" IS KEPT IN THE STORE (cardSeen), one key for the very offer
     or bids that were on the card: it outlives the card, photo mode and any
     other answer, a new price is a new key, and loading a save clears it. */
  const seen = useStore((s) => s.cardSeen);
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
  const [saleAcceptConfirm, setSaleAcceptConfirm] = useState<string | null>(null);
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
  if (pb && !seen.includes(pKey)) {
    const live = game.portfolioSale!;
    const q = portfolioQuote(game, parcels, live.bbls);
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
              ? `Bid for ${live.bbls.length} of your buildings · you did not list them`
              : `Bid for your package · ${live.bbls.length} buildings`}
          </div>
          <div className="modal-title">{usd(pb.price)} from <FirmLink name={pb.name} id={pb.firmId} /></div>
          <div className="modal-sub">
            {inbound
              ? `Expires ${monthLabel(pb.expiresM)}`
              : `Expires ${monthLabel(pb.expiresM)} · your asking price ${usd(live.ask)}`}
          </div>
          <div className="grid">
            <Row k="Bid" v={usd(pb.price)} strong />
            {!inbound && <Row k="Against your ask" v={overUnder(pb.price, live.ask)} />}
            <Row k="Appraised total" v={usd(q.sumOfParts)} title="The buildings' appraised values, added up." />
            <Row k="Against appraisal" v={overUnder(pb.price, q.sumOfParts)} bad={pb.price < q.sumOfParts * 0.9} />
            <PortfolioProceeds book={book} />
            <PortfolioCap q={q} ask={pb.price} bbls={live.bbls} />
            {pb.countered && <Row k="Counters" v="you have countered once" />}
          </div>
          {/* WHICH BUILDINGS. The card carried a count and nothing else, so on
              an approach — where the buyer picked the deeds — there was no way
              to learn what was being sold without dismissing it. */}
          <PortfolioLegList book={book} />
          <PortfolioBidActions
            key={pKey}
            bid={pb} sumOfParts={q.sumOfParts} book={book} rowClass="modal-actions"
            trailing={
              <button className="btn" data-esc onClick={() => markCardSeen(pKey)}>
                Decide later
              </button>
            }
          />
        </div>
      </div>
    );
  }

  // A MARKETED BID LIST — the campaign's whole reason for existing. Put off for
  // this building and these bids only: the next building's card still comes, and
  // so does this one when a bidder joins, leaves or changes its price.
  const liveBids = (b: string) => (game.holdings[b].sale?.bids ?? []).map((x, i) => ({ b: x, i })).filter(({ b: x }) => !x.dropped);
  const bidsKey = (b: string) => `bids:${b}:${liveBids(b).map(({ b: x }) => `${x.name}=${x.price}`).join(",")}`;
  const bidBbl = cardsOff ? undefined
    : Object.keys(game.holdings).find((b) => liveBids(b).length > 0 && !seen.includes(bidsKey(b)));
  if (bidBbl) {
    const h = game.holdings[bidBbl];
    const sale = h.sale!;
    const live = liveBids(bidBbl);
    const top = live[0]!;
    const second = live[1];
    const address = resolveRec(parcels, game, bidBbl)?.address ?? bidBbl;
    const key = bidsKey(bidBbl);
    // Taking a bid signs a contract: the same question Deals and the Sell tab ask first.
    if (saleAcceptConfirm === key) {
      return (
        <SaleAcceptConfirm
          address={address}
          price={top.b.price}
          net={sellerCashAtClose(game, parcels, h, top.b.price)}
          exchangeNote={exchangeLine(game, parcels, h, top.b.price)}
          contract
          onCancel={() => setSaleAcceptConfirm(null)}
          onConfirm={() => { void takeBid(bidBbl, top.i, top.b.name); setSaleAcceptConfirm(null); }}
        />
      );
    }
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">Bids in · {address}</div>
          <div className="modal-title">{usd(top.b.price)} from <FirmLink name={top.b.name} id={top.b.firmId} /></div>
          <div className="modal-sub">
            {live.length === 1 ? "The only bid" : `The best of ${live.length} bids`}
            {second ? ` · second ${usd(second.b.price)}` : ""} · you asked {usd(sale.ask)}
          </div>
          <div className="grid">
            <Row k="Best bid" v={usd(top.b.price)} strong />
            <Row k="Against your ask" v={overUnder(top.b.price, sale.ask)} bad={top.b.price < sale.ask} />
            <Row k="Against appraisal" v={overUnder(top.b.price, apMid(bidBbl, ownedHoldingValue(game, parcels, h)))} />
            {top.b.note && <Row k="The buyer" v={top.b.note} />}
            <SaleCosts h={h} price={top.b.price} />
          </div>
          <div className="modal-actions">
            <button className="btn btn-buy" onClick={() => setSaleAcceptConfirm(key)}>
              Accept {usd(top.b.price)} from {top.b.name}
            </button>
            <button className="btn" title="Compare the bids, ask for final bids or counter" onClick={() => {
              markCardSeen(key);
              // straight to the building's Sell tab, where the bids are (owner, 2026-12-01)
              useStore.getState().openProperty(bidBbl, "deal");
            }}>
              All bids…
            </button>
            <button className="btn" data-esc title="The bids stay on Deals, Your sales" onClick={() => markCardSeen(key)}>Decide later</button>
          </div>
        </div>
      </div>
    );
  }

  // Only letters the principal still owns interrupt — covered / leased-fee paper is quiet.
  // a tenant touring the market with your counter has nothing for you to decide until it answers
  const loiOnDesk = (l: (typeof game.lois)[number]) =>
    !seen.includes(`loi:${l.id}`) && l.awaitM === undefined && loiNeedsPrincipal(game, l);
  const loi = game.lois.find(loiOnDesk);
  const offerKey = (b: string) => `offer:${b}:${game.holdings[b].sale?.offer?.from ?? ""}=${game.holdings[b].sale?.offer?.price}`;
  const offerBbl = cardsOff ? undefined
    : Object.keys(game.holdings).find((b) => offerWantsAnswer(game.holdings[b].sale?.offer) && !seen.includes(offerKey(b)));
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
    // what signing takes from your cash (below 0 the deposit brings cash in)
    const bill = letterRead(game, parcels, loi).bill;
    const cost = Math.max(0, bill.now);
    const live = game.lois.filter(loiOnDesk);
    const idx = live.findIndex((l) => l.id === loi.id) + 1;
    const funds = signingFunds(game, parcels, loi);
    const short = funds.short;
    // the letters that go when this one is signed, the ones you put off included
    const rivals = game.lois.filter((l) => l.id !== loi.id && loiNeedsPrincipal(game, l) && sameSpace(game, parcels, l, loi));
    // No latch here on purpose. Every branch of respondLOI removes the letter
    // from the desk, so a double click is harmless — and a latch that only
    // cleared when the state changed was locking the whole modal any time an
    // action came back with an error instead of a new state.
    const act = async (a: "accept" | "decline") => {
      const r = await respondLoi(loi.id, a, short > 0);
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
      <div className="modal-backdrop modal-layer-decision" data-queue={live.length}>
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">
            {loi.referred ? "Passed to you by your leasing team · " : ""}
            {loi.kind === "renewal" ? "Renewal"
              : loi.kind === "expansion" ? "Your tenant wants more space"
                : loi.kind === "prelease" ? `Pre-lease · still being built, opens ${monthLabel(loi.deliverM ?? game.month)}`
                  : "Letter of intent"}
            {isFinal ? " · final" : ""}
          </div>
          <div className="modal-title">{loi.name}</div>
          <div className="modal-sub">
            {loi.sector}{loi.quality !== undefined ? <> · <span title="How well the tenant's business is doing, out of 100">quality {loi.quality}/100</span></> : null} · <span title={CREDIT_WORDS}>credit {CREDIT_LABEL[loi.credit]}</span> · {rec.address}{" "}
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
            <div className="advisor-line neg">
              {`$${loi.rentPsf.toFixed(2)}/sf is ${askGapWord(loi.rentPsf / market - 1)} for the term.`}
              {askLow ? " Your ask is the cause: tenants offer what the building asks." : ""}
            </div>
          )}
          {rivals.length > 0 && (
            <div className="advisor-line">
              {rivals.length === 1 ? `${rivals[0].name} wants` : `${rivals.length} other tenants want`} the same space. You can sign only one. Deals shows them side by side.
            </div>
          )}
          {!modalCounter && (
            <div className="modal-actions">
              {farUnder && (
                <button className="btn btn-buy" title="Open this building's asking rent; the letter waits on Deals"
                  onClick={() => {
                    markCardSeen(`loi:${loi.id}`);
                    useStore.getState().openProperty(loi.bbl, "ask");
                  }}>
                  Set the ask
                </button>
              )}
              <button
                className={farUnder ? "btn" : "btn btn-buy"}
                disabled={!funds.ok}
                title={short > 0 && funds.ok ? `Borrows ${usd(funds.draw)} on your line of credit` : undefined}
                onClick={() => act("accept")}
              >
                {loi.kind === "prelease" ? "Sign · nothing to pay today"
                  : short > 0 && funds.ok ? `Borrow ${usd(funds.draw)} and sign` : `${farUnder ? "Sign anyway" : "Sign"} · ${bill.fund ? "the fund pays" : usd(cost)}`}
              </button>
              {!isFinal && !loi.countered && (
                <button className="btn" title="Change the rent, fit-out, free months, length or yearly rise" onClick={() => setModalCounter(true)}>
                  Counter…
                </button>
              )}
              <button className="btn" onClick={() => act("decline")}>Decline</button>
              <button
                className="btn"
                data-esc
                title="The letter stays on Deals until it expires"
                onClick={() => {
                  // Seen and put off: the deadline does not stop the clock again.
                  markCardSeen(`loi:${loi.id}`);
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
              onSend={async (c) => {
                const r = await respondLoi(loi.id, "counter", short > 0, c);
                if (r.msg) setOutcome({ text: r.msg, ok: r.ok });
                setModalCounter(false);
              }}
              onBack={() => setModalCounter(false)}
            />
          )}
          <div className="modal-queue">
            Letter {idx} of {live.length}
            {!funds.ok && <> · <span className="neg">{cannotSign(funds)}</span></>}
          </div>
        </div>
      </div>
    );
  }

  const h = game.holdings[offerBbl!]!;
  const rec = resolveRec(parcels, game, offerBbl!);
  const offer = h.sale!.offer!;
  if (!rec || !parcels) return null;
  // A syndicate's investors are paid out of the closing at the month's end:
  // what is yours is what is left after their waterfall share.
  const cashAtClose = sellerCashAtClose(game, parcels, h, offer.price);
  const value = ownedHoldingValue(game, parcels, h);
  const counterBounds = (() => {
    const b = counterPriceBounds(offer.price, apMid(offerBbl!, value));
    return { ...b, min: Math.max(b.min, offer.price + b.step) };
  })();
  const offKey = offerKey(offerBbl!);
  // a sale you signed that did not close in its month: it waits for your word
  const stuck = !!offer.contract && !!offer.held;
  if (saleAcceptConfirm === offKey) {
    return (
      <SaleAcceptConfirm
        address={rec.address}
        price={offer.price}
        net={sellerCashAtClose(game, parcels, h, offer.price)}
        exchangeNote={exchangeLine(game, parcels, h, offer.price)}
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
            ? "Offer for your building · you did not list it"
            : stuck ? "Sale you signed · it did not close"
            : offer.retrade ? "The buyer cut its price · you are selling"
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
            : <>{stuck ? "Close by" : "Expires"} {monthLabel(offer.expiresM)} · you asked {usd(h.sale!.ask)}{offer.from ? <> · <FirmLink name={offer.from} id={offer.firmId} /></> : null}</>}
        </div>
        {offer.retrade && <div className="modal-sub">You accepted their bid, then they lowered it: {offer.retrade}.</div>}
        <div className="grid">
          <Row k={stuck ? "Price" : "Offer"} v={usd(offer.price)} strong />
          {!h.sale!.unsolicited && <Row k="Against your ask" v={overUnder(offer.price, h.sale!.ask)} />}
          {/* The room behind the number: the next-best bid that month (bid round). */}
          {offer.cover && <Row k="Next best bid" v={`${usd(offer.cover.price)} · ${offer.cover.from}`} />}
          <Row k="Against appraisal" v={overUnder(offer.price, apMid(offerBbl!, value))} />
          <SaleCosts h={h} price={offer.price} />
        </div>
        {(() => {
          // The broker's one line: the price against the appraisal and what it
          // cost, tax from the same waterfall the buttons run.
          const read = saleOfferRead(game, parcels, h, offer);
          return read ? (
            <div className="advisor-line">
              {read} <span className="advisor-desk">· Broker</span>
            </div>
          ) : null;
        })()}
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={() => setSaleAcceptConfirm(offKey)}>
            {stuck ? "Close the sale" : "Accept"} · {cashAtClose < 0 ? "pay" : "receive"} {usd(Math.abs(cashAtClose))}
          </button>
          {!offer.countered && !offer.retrade && !offer.contract && offer.counterM !== game.month && !saleCounter && (
            <button className="btn" onClick={() => { setScPx(counterFrom(h.sale!.ask, offer.price)); setSaleCounter(true); }}>
              Counter…
            </button>
          )}
          <button className="btn" onClick={() => declineOffer(offerBbl!)}>Decline</button>
          <button className="btn" data-esc title="The offer stays on Deals until it expires" onClick={() => markCardSeen(offKey)}>
            Decide later
          </button>
        </div>
        {offer.countered && (
          <div className="modal-queue">They agreed to your price. It is yours to accept.</div>
        )}
        {!offer.countered && offer.counterM === game.month && (
          <div className="modal-queue">They have answered your counter{offer.final ? ". This is their best price." : " this month. You can counter again next month."}</div>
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
              format={(v) => `${usd(v)} · +${((v / offer.price - 1) * 100).toFixed(1)}% on their offer`}
              marks={[
                { at: Math.round(offer.price * 1.03), label: "+3%" },
                { at: Math.round(offer.price * 1.08), label: "+8%" },
                { at: h.sale!.ask, label: h.sale!.unsolicited ? "their offer" : "your ask" },
              ]}
              hint={COUNTER_RULE}
            />
            <div className="modal-actions">
              <button className="btn" onClick={() => { counterSale(offerBbl!, scPx || counterFrom(h.sale!.ask, offer.price)); setSaleCounter(false); }}>
                Counter at {counterAt(scPx || counterFrom(h.sale!.ask, offer.price), offer.price)}
              </button>
              <button className="btn" onClick={() => setSaleCounter(false)}>Back</button>
              <span className="deal-net">if they accept, {atClosing(sellerCashAtClose(game, parcels, h, scPx || counterFrom(h.sale!.ask, offer.price)))}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function GameOverPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const over = game.gameOver!;
  const peak = Math.max(...game.nwHistory);
  const finalNw = game.nwHistory[game.nwHistory.length - 1] ?? 0;
  const gains = game.exits.reduce((a, e) => a + e.price - e.basis, 0);
  const taken = game.exits.filter((e) => e.forced).length;
  const n = game.exits.length;
  // What was lost and what is owed, in a sentence. The engine's cause stands in when the lenders took nothing.
  const lost = taken > 0
    ? `Your lenders took ${taken === n ? (n === 1 ? "your only building" : n === 2 ? "both buildings" : `all ${countWord(n)} buildings`) : `${countWord(taken)} of your buildings`}${finalNw < 0 ? ` and you still owe ${usd(-finalNw)}` : ""}.`
    : over.cause;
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
        <p style={{ maxWidth: 640, margin: "10px auto" }}>{lost}</p>
        {/* the way out sits above the long table, so no list of lost buildings pushes it off the screen */}
        <div className="btn-row" style={{ margin: "0 0 12px", justifyContent: "center" }}>
          {!isIronman(game) && (
            <button className="btn" onClick={() => useStore.getState().setPage("saves")} title="Go back to an earlier save of this city">
              Load a save
            </button>
          )}
          <button className="btn btn-buy" title="Start again in a new city" onClick={() => useStore.getState().newRun()}>New game</button>
        </div>
        {isIronman(game) && <div className="hint" style={{ textAlign: "center", marginBottom: 10 }}>Ironman: this game cannot be loaded again.</div>}
        <NWChart data={game.nwHistory} height={140} />
        <div className="stat-strip gameover-stats" style={{ justifyContent: "center", marginTop: 14 }}>
          <Big label="Final net worth" value={usd(finalNw)} bad={finalNw < 0} title="Everything you own less everything you owe, on the last day." />
          <Big label="Highest net worth" value={usd(peak)} />
          <Big label={gains < 0 ? "Lost on sales" : "Gained on sales"} value={usd(Math.abs(gains))} bad={gains < 0} title="The price of every building sold or taken, less what each cost you." />
          <Big label="Sales" value={taken === n && n > 0 ? `${n} · all forced` : taken > 0 ? `${n} · ${taken} forced` : String(n)} title="Forced: the lender took or sold the building." />
          <Big label="Taxes paid" value={usd(game.taxesPaid ?? 0)} />
          <Big label="Milestones" value={`${miles} / ${MILESTONES.length}`} />
          {best && <Big label="Best size rank" value={`${ordinal(best.rank)} of ${best.of} · ${START_YEAR + best.y}`} title="Your best place among the city's firms, by the value of what each owns." />}
          <Big label="Years" value={String(years)} />
        </div>
        <PostMortem />
        {!isIronman(game) && <RewindRow seed={game.seed} month={game.month} />}
      </div>
    </div>
  );
}

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const countWord = (n: number) => COUNT_WORDS[n] ?? String(n);

/**
 * WHAT KILLED IT. The card used to give the totals and a net-worth line, and
 * the line only says THAT the firm fell. The ledger says why: each of the last
 * few years' operating cash, bucket by bucket (the same BooksYear the Books
 * page reads), and the deeds lost on the way down. A run that dies of carry
 * on two unlet deliveries reads as exactly that.
 */
function PostMortem() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const yrs = (game.books ?? []).slice(-5);
  const lo = (yrs[0]?.yr ?? 0) * 12;
  const forced = (game.exits ?? []).filter((e) => e.forced && e.soldM >= lo);
  const events = (game.sponsor?.events ?? []).filter((e) => e.m >= lo);
  if (!yrs.length) return null;
  const opCash = (b: (typeof yrs)[number]) => b.noi + b.interest - b.debtSvc - b.leasing - b.capex - b.dev - b.taxes - b.ga;
  const worst = yrs.reduce((a, b) => (opCash(b) < opCash(a) ? b : a), yrs[0]);
  const big = (b: (typeof yrs)[number]) => {
    const out: [string, number][] = [["loan payments", b.debtSvc], ["development", b.dev], ["firm overhead", b.ga], ["tax", b.taxes], ["leasing", b.leasing], ["repairs", b.capex]];
    return out.sort((x, y) => y[1] - x[1])[0];
  };
  const [bigName, bigAmt] = big(worst);
  return (
    <div className="page-section gameover-postmortem" style={{ marginTop: 16, maxWidth: 980, marginLeft: "auto", marginRight: "auto" }}>
      <div className="page-section-head">Cash in and out · last {yrs.length === 1 ? "year" : `${yrs.length} years`}</div>
      <table className="tbl tbl-static">
        <thead>
          <tr><th>Year</th><th className="num" title="Rent less the buildings' running costs (net operating income, NOI)">Income</th><th className="num">Interest earned</th><th className="num">Loan payments</th><th className="num" title="Fit-out, commissions and work on the buildings">Leasing &amp; repairs</th><th className="num">Development</th><th className="num">Firm overhead</th><th className="num">Tax</th><th className="num">Cash left</th></tr>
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
        Buying, selling and borrowing are left out. The worst year was {START_YEAR + worst.yr}, when the largest cost was {bigName}, {usd(bigAmt)}.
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
              `${e.kind === "seized" ? "taken by the lender" : e.kind === "deficiency" ? "court order to pay the rest of the loan" : e.kind === "dpo" ? "lender accepted less than the full balance" : "forced sale"}${e.amount > 0 ? ` · ${usd(e.amount)} short` : ""}`;
            const used = new Set<number>();
            const sales = forced.map((e) => {
              const j = events.findIndex((x, i) => !used.has(i) && x.m === e.soldM && x.address === e.address);
              if (j >= 0) used.add(j);
              return { m: e.soldM, k: `f${e.bbl}${e.soldM}`, text: `${e.address} · ${j >= 0 ? what(events[j]) : "forced sale"} · sold for ${usd(e.price)} · cost you ${usd(e.basis)}` };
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
  useNativeReads();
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
      <div className="page-section" style={{ textAlign: "center" }}>Go back to</div>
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
