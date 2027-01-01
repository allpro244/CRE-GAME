import { BuildingPicture, hasBuilding } from "@/ui/kit/BuildingPicture";
import { movedFrom, passesNow, whenDue } from "@/ui/workoutDate";
import { chargeLabel, fileDueOn } from "@/ui/loanCharges";
import { costPaid } from "@/shared/value";
import type { GameState, Holding, Workout } from "@/shared/engineTypes";
import type { ParcelRecord } from "@/data/types";
import { isIronman } from "@/shared/setup";
import { farUnder } from "@/ui/panels/file/read";
import { FirmLink } from "@/ui/FirmLink";
import { useEffect, useState } from "react";
import Slider, { counterPriceBounds } from "@/ui/Slider";
import { useStore, rewindPrefix } from "@/state/store";
import { newsWaiting } from "@/state/newsAway";
import { listSaves, type SaveMeta } from "@/state/saves";
import { monthLabel } from "@/shared/types";
import { START_YEAR } from "@/shared/types";
import { ownedHoldingValue, ownedMonthlyNoi, resolveRec } from "@/iface/gen/value";
import { lenderValue } from "@/iface/gen/debt";
import { districtLabel, isMixedUse, mixName, uses as usesOf } from "@/iface/gen/mix";
import { soldAt } from "@/ui/soldAt";
import { ordinal } from "@/iface/gen/standing";
import { counterFrom, groundLeaseFreeReversion, saleClosesIntoExchange, saleProceedsToSeller, sellerCashAtClose } from "@/iface/gen/actions";
import { opportunitiesStop } from "@/iface/gen/sim";
import { MILESTONES } from "@/shared/sim";
import { decidedGoals } from "@/shared/goals";
import { exclusiveFeeRate, loiNeedsPrincipal } from "@/iface/gen/leasing";
import { fundableNow, locRate } from "@/iface/gen/credit";
import { deedDebtService } from "@/ui/deedMarks";
import { floorsOf, capFirst, sf, usd, usdExact } from "@/ui/format";
import { KeyFigures } from "@/ui/kit/KeyFigures";
import { packageQuote } from "@/ui/panels/PortfolioPage";
import { PackageCard } from "@/ui/panels/PackageDesk";
import { PackageBids } from "@/ui/panels/PackageBids";
import { apMid, devUseLabel, NWChart, occLabel, occRead, useLabel } from "@/ui/panels/shared";
import { Facts, type Fact } from "@/ui/Facts";
import { Gloss } from "@/ui/Glossary";
import { placeName } from "@/ui/placeName";
import { openViewOn } from "@/ui/deskView";
import { CounterNote, letterRead, LoiCounterDraft, LoiTermsGrid, loiAskPsf, marketCounter, cannotSign, signingFunds } from "@/ui/panels/LoiNegotiate";
import { bidsForYou, bidsPutOff, bidsSeenKey, offerWithBroker, packageBidsForYou } from "@/ui/bidsSeen";
import { CounterOrder } from "./CounterOrder";
import { SaleAcceptConfirm, buyerRecord, exchangeLine, pricedBefore } from "@/ui/panels/SaleConfirm";

import { fundName } from "@/ui/kit/Owner";
import { buyerFailed, closesIn, closing, closingFailed, closingFailedWhy, closingWords, taxWords } from "@/ui/saleClose";
import { atClosing, COUNTER_RULE, counterAt, defaultedLoan, EXTENSIONS_MAX, OVER_WORTH, overUnder, overWorth } from "@/ui/advisor";
import { readThen, useCardWait, useNativeReads } from "@/state/nativeReads";
import { firmOrigin, tenantTrade } from "@/ui/econView";
import { BuildingOpened } from "@/ui/FrontPage";
import { useNewLook } from "@/ui/look";
import { Mark, tenantMark } from "@/ui/kit/Mark";

/** Buildings owned from which a letter mentions auto-lease: letters are the most repeated decision in a large portfolio. */
const AUTO_LEASE_HINT = 10;

/** The space a letter is for, in words (owner, 2026-12-01: "specify if this is an office tenant, or whatever asset type it is"). */
const LOI_USE_WORD: Record<string, string> = { office: "Office", retail: "Retail", industrial: "Industrial", multifamily: "Apartment" };

/** The building a letter is for, in the words its own page opens with: a street address alone does not say which one it is. */
const buildingFacts = (game: GameState, rec: ParcelRecord, h: Holding) => {
  const job = game.developments[rec.bbl];
  const what = job ? devUseLabel(job.use, job.mix, job.floors) : isMixedUse(rec) ? mixName(rec) : useLabel(rec), n = job ? job.floors : rec.floors;
  return [capFirst(what), `${n} floor${n === 1 ? "" : "s"}`, districtLabel(rec), !job && rec.bldgArea > 0 && `${occLabel(occRead(rec, h))} leased`].filter(Boolean).join(", ");
};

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
    // (a loan that passes its tests again wants nothing: only a notice given this month is news)
    .filter((w) => w.stage !== "forbearance" && !seen.includes(noticeKey(w)) && !(passesNow(w) && w.stage === "notice" && w.startM < g.month)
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
  const cardWaits = useCardWait();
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
  const due = whenDue(game, open), deadline = due.m ?? game.month + 1;
  const rec = resolveRec(parcels, game, open.bbl), value = ownedHoldingValue(game, parcels, h);
  const owed = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  // (what the default adds to the payoff is owed too, as the rule that stops a payment counts it: advisor.ts overWorth)
  const charges = fileDueOn(h);
  const equity = value - owed - charges;
  // what the engine charges a month to a borrower who keeps paying (service_workout)
  const monthly = due.monthly;
  const have = fundableNow(game, parcels, { bbl: open.bbl });
  const canPay = have >= open.cure, passes = passesNow(open);
  // the engine files only when cash and the line cannot make the ordinary payment (coupon_fundable)
  const waits = due.pays;
  const payOff = open.cause === "balloon";
  // Can the other buildings carry this loan while you sell it? What they earn
  // after their own loans and the line's interest, not before.
  const others = Object.keys(game.holdings).filter((b) => b !== open.bbl)
    .reduce((a, b) => a + ownedMonthlyNoi(game, parcels, game.holdings[b]) - deedDebtService(game, parcels, b).dsMo, 0)
    - ((game.loc?.balance ?? 0) * locRate(game)) / 100 / 12;
  const dismiss = () => markCardSeen(noticeKey(open));
  const address = placeName(rec?.address, open.bbl);
  // a year past its due date the lender extends the loan or files (playerworkout.rs holdover_decision)
  const lateM = Math.max(game.month + 1, loan.maturityM + 12);
  const pastYear = payOff && game.month - loan.maturityM >= 12;
  const mayExtend = (loan.extensions ?? 0) < EXTENSIONS_MAX;
  const said = open.cause === "balloon" ? `Your loan matured ${monthLabel(loan.maturityM)} and has not been repaid.`
    : open.cause === "covenant" ? "Your loan is in breach of its covenants." : "Payments on your loan have been missed.";
  // (a year past its date it files whatever month the notice named: the sooner of the two is the date)
  const next = !waits ? `We may file to foreclose from ${monthLabel(deadline)}.${payOff && lateM > deadline ? ` If you can make the monthly payment, we wait until ${monthLabel(lateM)} at most.` : ""}`
    : !payOff ? "We will not file while you can make the monthly payment."
    : mayExtend ? `We extend it or file to foreclose by ${monthLabel(lateM)}. An extension takes a fee and any paydown from your cash, raises the rate and starts a cash sweep.`
    : `No further extension is available. We file to foreclose in ${monthLabel(lateM)}.`;
  // what happens without an answer: the engine's own order (playerworkout.rs auto_cure_if_funded, reinstate_funded_foreclosures)
  const limit = game.debtPolicy?.rollMaxJumpBp === undefined ? "" : " Neither happens if the new rate exceeds your limit.";
  const auto = game.noAutoCure ? "Automatic payment is off."
    : overWorth(game, parcels, h) ? OVER_WORTH
    : payOff && !open.junior ? (canPay ? `Next month the loan is refinanced. Your cash and credit pay any shortfall, up to the full balance.${limit}`
      : `Next month the loan is refinanced if a lender will quote and your cash and credit cover the gap${limit && ", unless the new rate exceeds your limit"}.`)
    : "Paid automatically next month if cash and credit cover it.";
  const calledOff = filed && waits && !pastYear ? " The auction is called off next month if you can still make the monthly payment." : "";

  return (
    <div className="modal-backdrop modal-layer-default" data-queue={waiting.length} data-waiting={cardWaits(noticeKey(open))}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: 660 }}>
        <div className="modal-kicker">{open.lender}, {monthLabel(game.month)}</div>
        <div className="modal-title">{filed ? "Foreclosure filed" : "Notice of default"}, {address}</div>
        <div className="modal-sub">
          {filed ? `We have filed to foreclose. Auction ${monthLabel(deadline)}${movedFrom(open)}. Pay, sell or return the deed before then.` : `${said} ${next}`}
        </div>
        <Facts rows={[
          !passes && [payOff ? "Payoff amount" : <Gloss key="c" term="cure">Cure amount</Gloss>, <b key="v">{usd(open.cure)}</b>],
          ["Cash and available credit", usd(have)],
          !canPay && ["Shortfall", usd(open.cure - have), "neg"],
          [h.mezz ? "Mortgage and mezzanine balance" : "Loan balance", usd(owed)],
          charges >= 1 && ["Default charges", usd(charges)],
          rec && ["Lender's appraisal", usd(lenderValue(game, rec, h, parcels))],
          ["Market value today", usd(value)],
          [equity >= 0 ? "Equity" : "Equity shortfall", usd(Math.abs(equity)), equity < 0 ? "neg" : ""],
          [open.cause === "covenant" ? "Monthly payment" : "Payment with default interest", `${usd(monthly)}/mo`, waits && others < monthly ? "neg" : ""],
          ["Other buildings, after debt service", `${usd(others)}/mo`, others < monthly ? "neg" : ""],
        ]} />
        <div className="modal-note">
          {passes ? filed ? "The loan passes its tests." : "The loan passes its tests. The file closes after 2 good quarters." : auto}{calledOff}
          {filed ? " Returning the deed hurts your credit less than an auction."
            : open.servicing || passes ? "" : ` Paying ${usd(monthly)}/mo holds off foreclosure. ${payOff ? "The balance stays due." : "12 payments close the default."}`}
        </div>
        <div className="btn-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
          {!passes && <button className={"btn" + (canPay ? " btn-primary" : "")} disabled={!canPay}
            title={canPay ? undefined : `Short ${usd(open.cure - have)}`} onClick={() => cureDefault(open.bbl)}>
            {payOff ? "Pay off" : "Cure"}, {usd(open.cure)}
          </button>}
          {!filed && !open.servicing && !passes && (
            <button className="btn" disabled={have < monthly}
              title={have < monthly ? `Short ${usd(monthly - have)}` : undefined}
              onClick={() => { serviceWorkout(open.bbl, true); dismiss(); }}>
              Pay {usd(monthly)}/mo
            </button>
          )}
          <button className="btn" onClick={() => { select(open.bbl); focus(open.bbl, true); setPage("property"); dismiss(); }}>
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
 * differences — the colour of the line over the title, the line under the button, and the fact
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
    !s.game?.gameOver && !noticesWaiting(s.game, s.cardSeen).length && newsWaiting(s.game, s.newsAway).some((a) => ALWAYS_STOP.has(a.kind) || (!s.alertsOff && !s.mutedAlerts.includes(a.kind))));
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
    return newsWaiting(g, s.newsAway).filter((a) => !cardStays(g, a, s.alertsOff, s.mutedAlerts)).length;
  });
  useEffect(() => {
    if (!stray) return;
    // old news is dropped without a word; it is in the news list
    // and "Bids received" has nothing to add to the card with the bid on it
    useStore.getState().passAlerts((a) => { const st = useStore.getState(); return cardStays(st.game!, a, st.alertsOff, st.mutedAlerts); },
      (a) => { const g = useStore.getState().game!; return stale(g, a) || bidsHaveCard(g, a); });
  }, [stray]);
  if (!awake || stray) return null;
  return <AlertBody />;
}

/** A card more than a year old is no longer news. */
const stale = (g: GameState, a: AlertRow) => g.month - a.q > 12 || bidsGone(g, a);
/** Bids on a building sold or taken off the market since: the card offered to review bids there were none of. */
function bidsGone(g: GameState, a: AlertRow): boolean {
  const { parcels } = useStore.getState();
  if (a.kind !== "sale" || a.tone !== "good" || !parcels || !/ (at|on) /.test(a.title)) return false;
  return !Object.values(g.holdings).some((h) => h.sale && namesIt(a, parcels[h.bbl]?.address));
}
/** The building an alert about bids is on: "Garrison Mutual Life has bid on 84 Foundry St" (sales.rs), "at" in saves from before December 2026. */
const namesIt = (a: AlertRow, address?: string): boolean => !!address && (a.title.endsWith(` on ${address}`) || a.title.endsWith(` at ${address}`));
type AlertRow = NonNullable<NonNullable<ReturnType<typeof useStore.getState>["game"]>["alerts"]>[number];
/** Does this card stay on screen? A swan always; anything else unless the cards are off, its kind is muted, or it does not take the screen. */
/** Cards no setting silences: a swan, and the central bank moving (owner, Oct 2026). */
const ALWAYS_STOP = new Set<string>(["swan", "fed"]);
function cardStays(g: NonNullable<ReturnType<typeof useStore.getState>["game"]>, a: AlertRow, off: boolean, muted: string[]): boolean {
  if (stale(g, a)) return false;
  if (ALWAYS_STOP.has(a.kind)) return true;
  if (off || muted.includes(a.kind) || bidsHaveCard(g, a)) return false;
  return alertTakesScreen(g, a);
}
/** Bids on a building you listed that come up as a card of their own, with the price and what it nets you (DecisionModal).
 *  The engine's alert names the building only by its address, at the end of the title (sales.rs). */
function bidsHaveCard(g: GameState, a: AlertRow): boolean {
  const { popupsOff, parcels } = useStore.getState();
  // a package's bid too: its card came up twice, once to say so and once to answer
  if (a.kind === "portfolio" && a.tone === "good" && !popupsOff && g.portfolioSale?.bids?.length) return !g.portfolioSale.unsolicited || opportunitiesStop(g);
  if (a.kind !== "sale" || a.tone !== "good" || popupsOff || !parcels) return false;
  return Object.values(g.holdings).some((h) => bidsForYou(g, h.sale).length > 0 && namesIt(a, resolveRec(parcels, g, h.bbl)?.address));
}
/** What "don't stop me for these" mutes, in the player's words. */
const MUTE_LABEL: Record<string, string> = {
  bank: "bank failures", portfolio: "package bids", ground: "ground leases",
  sale: "sale bids", delivered: "completions", tenant: "tenant bankruptcies",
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
  const waiting = newsWaiting(game, useStore((s) => s.newsAway));
  const a = waiting[0], late = useNewLook();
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
  if (late && a.kind === "delivered" && a.bbl) return <BuildingOpened key={alertKey} bbl={a.bbl} queue={waiting.length} close={dismissAlert} />;
  // (a new central bank chair is news, whichever way it leans: no red screen)
  const bad = a.tone !== "good" && a.kind !== "fed";
  const KICKER: Record<string, [string, string]> = {
    // [what a bad one is called, what a good one is called]
    swan: ["Market shock", "Market event"],
    bank: ["Bank failure", "Credit"],
    portfolio: ["Portfolio foreclosed", "Package bid"],
    ground: ["Ground lease default", "Ground lease signed"],
    sale: ["Sale failed", "Bids received"],
    fed: ["Central bank chair", "Central bank chair"],
    delivered: ["Construction complete", "Construction complete"],
    tenant: ["Tenant bankruptcy", "Tenant bankruptcy"],
  };
  let kicker = (KICKER[a.kind] ?? ["Alert", "Alert"])[bad ? 0 : 1];
  // "Your portfolio" over a call you did not make reads as though the game has
  // put your book on the market. It has not: they chose the deeds and rang.
  if (a.kind === "portfolio" && !bad && game.portfolioSale?.unsolicited) kicker = "Unsolicited package bid";
  const queued = waiting.length - 1;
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
  // own banner and a table of what the paper is.
  const ground = a.kind === "ground";
  const gl = ground && a.bbl ? game.groundLeases?.[a.bbl] : undefined;
  const glYears = gl ? Math.round((gl.endM - gl.startM) / 12) : 0;
  const glReview = gl ? (gl.review === "cpi" ? "CPI, 2% to 4% a year" : gl.review === "fmv" ? "Reset to market every 20 yr, capped" : `+${gl.stepPct}% every ${Math.round(gl.stepEveryM / 12)} yr`) : "";
  const lots = useStore.getState().parcels, builtRec = goBuilt && lots ? resolveRec(lots, game, a.bbl!) : null;
  const builtFlats = !!builtRec && usesOf(builtRec).every((u) => u === "multifamily");
  const foot = goBooks ? "Sold as one package, all cash."
    // what the deed actually carries (dev.ts delivery sets it only by the firm's default, autoLeaseOnClose)
    : goBuilt ? (game.holdings[a.bbl!]?.autoLease ? "Auto-lease on. Large leases still need your signature." : builtFlats ? "Apartments lease by themselves at your asking rent." : "Auto-lease off. LOIs need your signature.")
    : null;
  return (
    <div className={"modal-backdrop alert-back" + (bad ? " alert-tint-bad" : "") + (ground ? " alert-tint-ground" : "")} data-queue={queued + 1}
      onClick={(e) => { if (e.target === e.currentTarget) dismissAlert(); }}>
      <div className={"modal alert-card " + (bad ? "alert-bad" : "alert-good") + (ground ? " alert-ground" : "")} role="dialog" aria-modal="true">
        <div className={ground ? "ground-banner" : "alert-kicker"}>{kicker}, {monthLabel(a.q)}</div>
        <div className="modal-title">{a.title}</div>
        {/* a signed ground lease is its terms: the engine's paragraph says the same ones again */}
        {gl && !bad ? (
          <Facts rows={[
            ["Ground tenant", gl.tenant],
            ["Term", `${glYears} yr, to ${monthLabel(gl.endM)}`],
            ["Ground rent", `${usd(gl.rentYr)}/yr`],
            ["Escalation", glReview],
            ["Building", gl.floors && gl.use ? `${floorsOf(gl.floors)}, ${devUseLabel(gl.use).toLowerCase()}${gl.sf ? `, ${sf(gl.sf)}` : ""}` : "None"],
            ["Built and operated by", "Ground tenant"],
            ["At expiration", groundLeaseFreeReversion(gl) ? "Building reverts to you" : "You buy the building or it is demolished"],
          ]} />
        ) : (
          <>
            <div className="alert-body">{a.body}</div>
            {a.detail && !a.body.includes(a.detail) && <div className="alert-detail">{a.detail}</div>}
          </>
        )}
        {foot && <div className="alert-foot">{foot}</div>}
        <div className="modal-actions">
          {goBooks && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("market"); }}>
              View package
            </button>
          )}
          {goOwnBook && (
            <button className="btn btn-buy" onClick={() => { dismissAlert(); setPage("portfolio"); }}>
              Review bid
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
            <button className="btn" onClick={() => { dismissAlert(); openViewOn("economy", "town"); setPage("economy"); }}>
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
              Review bids
            </button>
          )}
          {ground && a.bbl && (
            <button className="btn" onClick={() => { dismissAlert(); useStore.getState().focus(a.bbl!); setPage("property"); }}>
              Open lot
            </button>
          )}
          {!ALWAYS_STOP.has(a.kind) && (
            <button className="btn"
              onClick={() => { useStore.getState().muteAlertKind(a.kind, true); dismissAlert(); }}>
              Mute {MUTE_LABEL[a.kind] ?? "these"}
            </button>
          )}
          <button className={"btn" + (!goBooks && !goOwnBook && !goSale && !goBuilt && !bad ? " btn-buy" : "")} data-esc onClick={() => dismissAlert()}>
            {goOwnBook || goSale ? "Decide later" : goBooks || goBuilt ? "Close" : "OK"}
          </button>
        </div>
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
function offerWantsAnswer(g: GameState, o: NonNullable<Holding["sale"]>["offer"]): boolean {
  return !!o && (!(o.contract && !o.held) || buyerFailed(g, o));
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
  if (packageBidsForYou(g).length > 0 && (opp || !g.portfolioSale!.unsolicited)) return true;
  // Auto-lease letters stay quiet (only a referred major lease comes up).
  // Ground-leased fees never wake the modal — the lessee is the landlord.
  for (const h of Object.values(g.holdings)) {
    if (offerWantsAnswer(g, h.sale?.offer) && !offerWithBroker(g, h.sale) && (opp || !h.sale!.unsolicited)) return true;
    // Live bids only — a best-and-final where everyone walked left bids.length
    // > 0 with every row dropped, so the modal still woke and Take errored.
    if (bidsForYou(g, h.sale).length) return true;
  }
  return false;
}

export function DecisionModal() {
  // Keep local outcome mounted after a counter resolves (lois may be empty).
  const [outcome, setOutcome] = useState<{ text: string; ok: boolean } | null>(null);
  // whose letter it is comes from the engine: a game just loaded has not been told yet, and must look again when it is
  useNativeReads();
  const awake = useStore((s) => decisionAwake(s.game, s.popupsOff));
  if (!awake && !outcome) return null;
  if (outcome) {
    return (
      <div className="modal-backdrop modal-layer-decision">
        <div className="modal" role="dialog" aria-modal="true">
          <div className={"modal-kicker" + (outcome.ok ? "" : " kicker-inbound")}>
            {outcome.ok ? "Tenant's reply" : "Not completed"}
          </div>
          <div className="modal-title">{outcome.text}</div>
          <div className="modal-actions">
            <button className="btn btn-buy" data-esc onClick={() => setOutcome(null)}>OK</button>
          </div>
        </div>
      </div>
    );
  }
  return <DecisionBody setOutcome={setOutcome} />;
}

/**
 * WHERE THE MONEY GOES, line by line: what comes off a price before the cash
 * reaches you, on the bids card and the offer card alike. The engine's own
 * waterfall (saleProceedsToSeller), so the lines add up to the net under them.
 */
function SaleCosts({ h, price, first }: { h: Holding; price: number; first: Fact[] }) {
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
  const off = (k: string, v: number): Fact => Math.abs(v) > 1 && [k, usd(-v)];
  const back = soldAt(game, parcels, h, price);
  const exchange = deferred ? exchangeLine(game, parcels, h, price) : null;
  return (
    <>
      <Facts rows={[
        ...first,
        off("Selling costs", price - p.net),
        off(p.forgiven > 0 ? `Loan payoff, lender forgives ${usd(p.forgiven)}` : "Loan payoff", p.loanPayoff),
        off(chargeLabel(p.breakFee, fileDueOn(h)), p.breakFee),
        off("Lender's profit share", p.kick),
        off("Portfolio facility release", p.release),
        off(`${h.jv?.partner ?? "Partner"}, ${Math.round((h.jv?.share ?? 0) * 100)}%`, p.partner),
        off("Investors, paid at month end", p.investors),
        off(`${fundName(game)}, ${Math.round((h.fundOwned ? 1 : h.fundShare ?? 0) * 100)}%`, toFund),
        [`${h.fundOwned && fund ? "Your estimated tax" : "Estimated tax"}${p.gain > 0 ? `, ${usd(p.gain)} gain` : ", sold at a loss"}`, p.tax < 1 ? "None" : deferred ? `${usd(p.tax)}, deferred` : usd(-p.tax)],
        off("Tenant deposits and unpaid commissions", owed),
      ]} foot={[net < 0 ? (h.fundOwned && fund ? "Your tax" : "You pay at closing") : "Net proceeds", usd(Math.abs(net)), net < 0 ? "neg" : ""]} />
      {back && <Facts rows={[["Equity invested", usd(back.put)], [<><Gloss term="equity multiple">Equity multiple</Gloss>, rent included</>, `${back.mult.toFixed(2)}x`, back.mult < 1 ? "neg" : ""]]} />}
      {exchange && <div className="modal-note">{exchange}</div>}
    </>
  );
}

function DecisionBody({ setOutcome }: { setOutcome: (o: { text: string; ok: boolean } | null) => void }) {
  useNativeReads();
  const waits = useCardWait();
  const game = useStore((s) => s.game)!;
  const parcels = useStore((s) => s.parcels);
  const { respondLoi, acceptOffer, declineOffer, counterSale, takeBid, markCardSeen, setPage } = useStore.getState();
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
  const pbs = cardsOff ? [] : packageBidsForYou(game), pb = pbs[0];
  const pKey = pb ? bidsSeenKey(`portfolio:${game.portfolioSale!.listedM}`, pbs, game.month) : "";
  if (pb && !bidsPutOff(pKey, seen)) {
    const live = game.portfolioSale!;
    const q = packageQuote(game, parcels, live.bbls);
    // (not answered yet)
    if (!q) return <div className="modal-backdrop modal-layer-decision" data-waiting={waits(pKey) ?? "late"}><div className="modal" role="dialog" aria-modal="true"><div className="modal-title">Package bid</div></div></div>;
    const inbound = !!live.unsolicited;
    return (
      <div className="modal-backdrop modal-layer-decision" data-waiting={waits(pKey)}>
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">
            {inbound ? "Unsolicited offer" : "Package bid"}, {live.bbls.length} buildings
          </div>
          <div className="modal-title">{usd(pb.price)} from <FirmLink name={pb.name} id={pb.firmId} /></div>
          {!inbound && <div className="modal-sub">{live.bids.length > 1 ? `Best of ${live.bids.length}. ` : ""}Asking {usd(live.ask)}.</div>}
          <PackageBids live={live} q={q}
            trailing={<button className="btn btn-sm" data-esc onClick={() => markCardSeen(pKey)}>Decide later</button>}>
            {({ price, name, book }) => (
              <>
                <div className="pkg-at">At {name}</div>
                <PackageCard live={live} q={q} price={price} book={book} />
              </>
            )}
          </PackageBids>
        </div>
      </div>
    );
  }

  // THE BIDS ON YOUR LISTINGS: one building with bids not yet put off has its own card, two or more share one.
  const liveBids = (b: string) => (game.holdings[b].sale?.bids ?? []).map((x, i) => ({ b: x, i })).filter(({ b: x }) => !x.dropped);
  const bidsKey = (b: string) => bidsSeenKey(`bids:${b}:${game.holdings[b].sale!.listedM}`, bidsForYou(game, game.holdings[b].sale), game.month);
  const onBid = cardsOff ? [] : Object.keys(game.holdings).filter((b) => bidsForYou(game, game.holdings[b].sale).length > 0 && !bidsPutOff(bidsKey(b), seen));
  if (onBid.length > 1) {
    const taking = onBid.find((b) => bidsKey(b) === saleAcceptConfirm);
    if (taking) {
      const top = liveBids(taking)[0]!, h = game.holdings[taking];
      return (
        <SaleAcceptConfirm waiting={waits(`confirm:${bidsKey(taking)}`)} address={placeName(resolveRec(parcels, game, taking)?.address, taking)}
          price={top.b.price} close={closing(game, parcels, h, top.b.price)} exchangeNote={exchangeLine(game, parcels, h, top.b.price)}
          contract closeM={top.b.closeM} pricedM={pricedBefore(game, top.b)} record={buyerRecord(game, top.b.firmId)}
          onCancel={() => setSaleAcceptConfirm(null)}
          onConfirm={() => { void takeBid(taking, top.i, top.b.name); setSaleAcceptConfirm(null); }} />
      );
    }
    const later = () => { for (const b of onBid) markCardSeen(bidsKey(b)); };
    return (
      <div className="modal-backdrop modal-layer-decision" data-waiting={waits(onBid.map(bidsKey).join("|"))}>
        <div className="modal modal-bids" role="dialog" aria-modal="true">
          <div className="modal-title">Bids on {onBid.length} buildings</div>
          <table className="tb">
            <thead><tr><th>Property</th><th className="n">Best bid</th><th className="n">Against asking</th><th className="n">You net</th><th /></tr></thead>
            <tbody>
              {onBid.map((b) => {
                const all = liveBids(b), top = all[0]!, h = game.holdings[b], address = placeName(resolveRec(parcels, game, b)?.address, b);
                const net = closing(game, parcels, h, top.b.price);
                return (
                  <tr key={b}>
                    <td><button type="button" className="tb-link" onClick={() => { later(); useStore.getState().openProperty(b, "deal"); }}>{address}</button></td>
                    <td className="n">{usdExact(top.b.price)}{(all.length > 1 || top.b.final || top.b.closeM !== undefined) && <div className="dim">{[all.length > 1 && `Best of ${all.length}`, top.b.final && "Final", closesIn(top.b)].filter(Boolean).join(", ")}</div>}</td>
                    <td className={"n" + (top.b.price < h.sale!.ask ? " neg" : "")}>{overUnder(top.b.price, h.sale!.ask)}</td>
                    <td className={"n" + (net.you < 0 ? " neg" : "")}>{net.share > 0 ? closingWords(net, atClosing) : usd(net.you)}<div className="dim">{taxWords(net)}</div></td>
                    <td className="n"><button type="button" className="btn btn-sm" aria-label={`Accept ${usdExact(top.b.price)} for ${address}`} onClick={() => setSaleAcceptConfirm(bidsKey(b))}>Accept</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <CounterOrder />
          <div className="modal-actions">
            <button className="btn" onClick={() => { later(); setPage("deals"); }}>Open Deals</button>
            <button className="btn" data-esc onClick={later}>Decide later</button>
          </div>
        </div>
      </div>
    );
  }
  const bidBbl = onBid[0];
  if (bidBbl) {
    const h = game.holdings[bidBbl];
    const sale = h.sale!;
    const live = liveBids(bidBbl);
    const top = live[0]!;
    const second = live[1];
    const bidRec = resolveRec(parcels, game, bidBbl), address = placeName(bidRec?.address, bidBbl);
    const key = bidsKey(bidBbl);
    // every cost, the closing date and what the buyer may still do are on this card, so its button signs
    const pricedM = pricedBefore(game, top.b);
    const counter = top.b.counterM !== game.month && !sale.round && !top.b.final ? counterFrom(sale.ask, top.b.price) : 0;
    return (
      <div className="modal-backdrop modal-layer-decision" data-waiting={waits(key)}>
        <div className="modal" role="dialog" aria-modal="true">
          {hasBuilding(bidRec) && <BuildingPicture bbl={bidBbl} w={120} h={80} className="card-pic" />}
          <div className="modal-kicker">Bids, {address}{top.b.final ? ", best and final" : ""}</div>
          <div className="modal-title">{usd(top.b.price)} from <FirmLink name={top.b.name} id={top.b.firmId} /></div>
          <div className="modal-sub">
            {live.length > 1 ? `Best of ${live.length}. ` : ""}{second ? `Second ${usd(second.b.price)}. ` : ""}{top.b.expiresM !== undefined ? `Expires ${monthLabel(top.b.expiresM)}. ` : ""}Asking {usd(sale.ask)}.
          </div>
          <SaleCosts h={h} price={top.b.price} first={[
            ["Against asking price", overUnder(top.b.price, sale.ask), top.b.price < sale.ask ? "neg" : ""],
            [h.yrApprY === undefined && costPaid(h) > 0 ? "Against cost" : "Against appraisal", overUnder(top.b.price, apMid(bidBbl, ownedHoldingValue(game, parcels, h)))],
          ]} />
          {(top.b.note || buyerRecord(game, top.b.firmId)) && <div className="modal-note">Buyer: {[top.b.note, buyerRecord(game, top.b.firmId)].filter(Boolean).join(" ")}</div>}
          <div className="modal-note">{capFirst(closesIn({ closeM: top.b.closeM ?? 2 }))} once you sign.{pricedM !== undefined && ` The buyer bid in ${monthLabel(pricedM)} and prices it again today: it may ask for less or withdraw.`}{counter > top.b.price && ` If you counter: ${COUNTER_RULE}`}</div>
          {top.b.price < sale.ask && <CounterOrder />}
          <div className="modal-actions">
            <button className="btn btn-buy" onClick={() => void takeBid(bidBbl, top.i, top.b.name)}>
              Sign contract at {usd(top.b.price)}
            </button>
            {counter > top.b.price && <button className="btn" onClick={() => void useStore.getState().counterBid(bidBbl, top.i, counter, top.b.name)}>Counter at {usdExact(counter)}</button>}
            <button className="btn" onClick={() => {
              markCardSeen(key);
              // straight to the building's Sell tab, where the bids are (owner, 2026-12-01)
              useStore.getState().openProperty(bidBbl, "deal");
            }}>
              All bids
            </button>
            <button className="btn" data-esc onClick={() => markCardSeen(key)}>Decide later</button>
          </div>
        </div>
      </div>
    );
  }

  // Only letters the principal still owns interrupt — covered / leased-fee paper is quiet.
  // a tenant touring the market with your counter has nothing for you to decide until it answers
  // Put off, it comes back once, in its last month: a renewal ran out that way and the tenant left with no word.
  // Its last word on your counter is a new letter: put off before you countered, it never came up and ran out.
  const loiKey = (l: (typeof game.lois)[number]) => `loi:${l.id}${l.stage === "countered" ? ":final" : ""}${l.expiresM - 1 <= game.month ? ":last" : ""}`;
  const loiOnDesk = (l: (typeof game.lois)[number]) =>
    !seen.includes(loiKey(l)) && l.awaitM === undefined && loiNeedsPrincipal(game, l);
  const loi = game.lois.find(loiOnDesk);
  const offerKey = (b: string) => `offer:${b}:${game.holdings[b].sale?.offer?.from ?? ""}=${game.holdings[b].sale?.offer?.price}`;
  // (an offer on a building you never put up waits on Portfolio unless you asked for those to stop you, as in decisionAwake)
  const offerBbl = cardsOff ? undefined
    : Object.keys(game.holdings).find((b) => (opportunitiesStop(game) || !game.holdings[b].sale?.unsolicited) && offerWantsAnswer(game, game.holdings[b].sale?.offer) && !offerWithBroker(game, game.holdings[b].sale) && !seen.includes(offerKey(b)));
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
    // Your ask for THIS letter's use, as the building's page posts it. Same desk
    // as DealsPage (LoiNegotiate), so the modal and the page never disagree.
    const ask = loiAskPsf(game, parcels, loi).face;
    const fee = exclusiveFeeRate(h, loi);
    // what signing takes from your cash (below 0 the deposit brings cash in)
    const bill = letterRead(game, parcels, loi).bill;
    const cost = Math.max(0, bill.now);
    const live = game.lois.filter(loiOnDesk);
    const funds = signingFunds(game, parcels, loi);
    const short = funds.short;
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
    // A COUNTER'S ANSWER: their final terms come back as this letter's next card, with the reason and Sign or Decline on
    // it, and a lease they took is a toast (respondLoi). Only a tenant that walked, or a failure, needs a card of its own.
    const counter = async (c: NonNullable<Parameters<typeof respondLoi>[3]>) => {
      const r = await respondLoi(loi.id, "counter", short > 0, c);
      const g = useStore.getState().game;
      const walked = g?.leaseReplies?.some((x) => x.m === g.month && x.bbl === loi.bbl && x.name === loi.name && x.outcome === "walked");
      if (r.msg && (!r.ok || walked)) setOutcome({ text: r.msg, ok: r.ok });
      setModalCounter(false);
    };
    const isFinal = loi.stage === "countered";
    // FAR UNDER MARKET (playtest M5) because the building asks that: Sign stops
    // being the default; the first button opens the ask.
    const low = farUnder(game, parcels, loi);
    // no counter at the market to a tenant that has offered all it can pay: it could only be refused
    const atMarket = low.limit ? null : marketCounter(game, parcels, loi);
    const signLabel = loi.kind === "prelease" ? "Sign, nothing due now"
      : short > 0 && funds.ok ? `Borrow ${usd(short)} and sign` : `${low.askLow ? "Sign anyway" : "Sign"}, ${bill.fund ? "fund pays" : usd(cost)}`;
    return (
      <div className="modal-backdrop modal-layer-decision" data-queue={live.length} data-waiting={waits(loiKey(loi))}>
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">
            {loi.kind === "renewal" ? "Renewal LOI"
              : loi.kind === "expansion" ? "Expansion LOI"
                : loi.kind === "prelease" ? `Pre-lease LOI, building opens ${monthLabel(loi.deliverM ?? game.month)}`
                  : "LOI"}
            {isFinal ? ", best and final" : ""}{loiKey(loi).endsWith(":last") ? ", last month to answer" : ""}{loi.referred ? ", referred by your leasing team" : ""}
          </div>
          <div className="modal-title"><Mark kind={tenantMark(loi.use ?? rec.class)} name={loi.name} />{loi.name} at <button type="button" className="tb-link" title="Open this building" onClick={() => {
            markCardSeen(loiKey(loi));
            useStore.getState().openProperty(loi.bbl, "leasing");
          }}>{placeName(rec.address, loi.bbl)}</button></div>
          <div className="modal-place">{buildingFacts(game, rec, h)}</div>
          <div className="modal-sub">
            {LOI_USE_WORD[loi.use ?? rec.class] ?? (loi.use ?? rec.class)} space. {tenantTrade(game, loi)}{firmOrigin(loi) ? `, ${firmOrigin(loi)}` : ""}{loi.quality !== undefined ? `, business quality ${loi.quality}/100` : ""}.
          </div>
          <LoiTermsGrid loi={loi} game={game} ask={ask} feeRate={fee} />
          {low.why && <div className="modal-note neg">{low.why}</div>}
          {!funds.ok ? <div className="modal-note neg">{cannotSign(funds)}</div>
            : short > 0 && <div className="modal-note">{usd(short)} is drawn on your line of credit at {locRate(game).toFixed(2)}%.</div>}
          {!modalCounter && atMarket && <div className="modal-note"><CounterNote game={game} loi={loi} /></div>}
          {!modalCounter && !isFinal && !h.autoLease && Object.keys(game.holdings).length >= AUTO_LEASE_HINT && (
            <button type="button" className="tb-link" onClick={() => { for (const l of live) markCardSeen(loiKey(l)); openViewOn("leasing", "policy"); useStore.getState().setPage("leasing"); }}>
              Let auto-lease answer LOIs like this
            </button>
          )}
          {!modalCounter && (
            <div className="modal-actions">
              {low.askLow && (
                <button className="btn btn-buy"
                  onClick={() => {
                    markCardSeen(loiKey(loi));
                    useStore.getState().openProperty(loi.bbl, "ask");
                  }}>
                  Change asking rent
                </button>
              )}
              <button
                className={low.askLow ? "btn" : "btn btn-buy"}
                disabled={!funds.ok}
                onClick={() => act("accept")}
              >
                {signLabel}
              </button>
              {atMarket && (
                <button className="btn" onClick={() => void counter(atMarket)}>
                  Counter at ${atMarket.rentPsf.toFixed(2)} rent
                </button>
              )}
              {!isFinal && !loi.countered && (
                <button className="btn" onClick={() => setModalCounter(true)}>
                  Counter…
                </button>
              )}
              <button className="btn" onClick={() => act("decline")}>Decline</button>
              <button
                className="btn"
                data-esc
                onClick={() => {
                  // Seen and put off: the deadline does not stop the clock again.
                  markCardSeen(loiKey(loi));
                }}
              >
                Decide later
              </button>
            </div>
          )}
          {modalCounter && !isFinal && !loi.countered && (
            <LoiCounterDraft
              key={loi.id}
              loi={loi}
              ask={ask}
              // (closed first: the next letter must open on its own card, not on these sliders)
              sign={{ label: signLabel, go: () => { setModalCounter(false); void act("accept"); } }}
              onSend={counter}
              onBack={() => setModalCounter(false)}
            />
          )}
        </div>
      </div>
    );
  }

  const h = game.holdings[offerBbl!]!;
  const rec = resolveRec(parcels, game, offerBbl!);
  const offer = h.sale!.offer!;
  const scNow = scPx || counterFrom(h.sale!.ask, offer.price);
  if (!rec || !parcels) return null;
  const value = ownedHoldingValue(game, parcels, h);
  const counterBounds = (() => {
    const b = counterPriceBounds(offer.price, apMid(offerBbl!, value));
    return { ...b, min: Math.max(b.min, offer.price + b.step) };
  })();
  const offKey = offerKey(offerBbl!);
  if (saleAcceptConfirm === offKey) {
    return (
      <SaleAcceptConfirm
        waiting={waits(`confirm:${offKey}`)}
        address={placeName(rec.address, offerBbl!)}
        price={offer.price}
        close={closing(game, parcels, h, offer.price)}
        exchangeNote={exchangeLine(game, parcels, h, offer.price)}
        closeM={offer.contract ? undefined : offer.closeM ?? 2}
        onCancel={() => setSaleAcceptConfirm(null)}
        onConfirm={() => {
          acceptOffer(offerBbl!);
          setSaleAcceptConfirm(null);
        }}
      />
    );
  }
  // THE BUYER'S FIRM FAILED BEFORE THE CLOSING. "Accept offer" was refused two clicks later and the same card came back:
  // there is nothing to accept, so it says so and puts the building back on the market.
  if (buyerFailed(game, offer)) {
    const unasked = !!h.sale!.unsolicited;
    return (
      <div className="modal-backdrop modal-layer-decision" data-waiting={waits(`off:${offKey}`)}>
        <div className="modal" role="dialog" aria-modal="true">
          <div className="modal-kicker">{placeName(rec.address, offerBbl!)}</div>
          <div className="modal-title">Buyer failed, sale is off</div>
          <div className="modal-sub">{offer.from ?? "The buyer"} went out of business and cannot close at {usd(offer.price)}.</div>
          <Facts rows={[["Appraised value", usd(value)], !unasked && ["Asking price", usd(h.sale!.ask)]]} />
          <div className="modal-actions">
            <button className="btn btn-buy" data-esc={unasked || undefined} onClick={() => useStore.getState().dropFailedBuyer(offerBbl!)}>{unasked ? "OK" : "Relist"}</button>
            {!unasked && <button className="btn" onClick={() => { useStore.getState().delistSale(offerBbl!); }}>Delist</button>}
            {!unasked && <button className="btn" data-esc onClick={() => markCardSeen(offKey)}>Decide later</button>}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal-backdrop modal-layer-decision" data-waiting={waits(offKey)}>
      <div className="modal" role="dialog" aria-modal="true">
        {hasBuilding(rec) && <BuildingPicture bbl={offerBbl!} w={120} h={80} className="card-pic" />}
        {/* WHICH DIRECTION THIS DEAL POINTS, before anything else on the card.
            An offer to buy YOUR building and a letter of intent you sent for
            somebody else's arrive in the same modal shape, and the player has
            to know inside a second which one they are looking at — the money
            moves the opposite way. The unsolicited ones get the strongest form
            of it because nothing on screen led up to them. */}
        <div className={"modal-kicker" + (h.sale!.unsolicited ? " kicker-inbound" : "")}>
          {closingFailed(offer) ? "Closing failed" : offer.retrade ? "Reduced offer" : h.sale!.unsolicited ? "Unsolicited offer" : "Offer"}
        </div>
        <div className="modal-title">{usd(offer.price)} for {placeName(rec.address, offerBbl!)}</div>
        {/* AN UNSOLICITED APPROACH HAS NO ASK TO COMPARE TO. The engine parks
            the approach in `sale` with ask = their number, so this card said
            "Your ask is $1.88M · vs. your ask 0.0%" about a building the
            player never listed. The number is theirs; say so. */}
        <div className="modal-sub">
          {offer.from && <><FirmLink name={offer.from} id={offer.firmId} />{offer.from.endsWith(".") ? " " : ". "}</>}{closingFailed(offer) ? `${closingFailedWhy(offer)} The contract ends after` : "Expires"} {monthLabel(offer.expiresM)}.{h.sale!.unsolicited ? "" : ` Asking ${usd(h.sale!.ask)}.`}
        </div>
        <SaleCosts h={h} price={offer.price} first={[
          !h.sale!.unsolicited && ["Against asking price", overUnder(offer.price, h.sale!.ask)],
          /* The room behind the number: the next-best bid that month (bid round). */
          !offer.contract && offer.closeM !== undefined && ["Closes in", `${offer.closeM} mo`],
          offer.cover && ["Next best bid", `${usd(offer.cover.price)}, ${offer.cover.from}`],
          ["Against appraisal", overUnder(offer.price, apMid(offerBbl!, value))],
          costPaid(h) > 0 && ["Against cost", overUnder(offer.price, costPaid(h))],
        ]} />
        {offer.retrade && <div className="modal-note">Buyer&rsquo;s reason: {offer.retrade}.</div>}
        {offer.countered && <div className="modal-note">Buyer accepted your counter.</div>}
        <div className="modal-actions">
          <button className="btn btn-buy" onClick={() => setSaleAcceptConfirm(offKey)}>
            {offer.contract ? "Close sale" : "Accept offer"}
          </button>
          {!offer.countered && !offer.contract && !offer.retrade && offer.counterM !== game.month && !saleCounter && (
            <button className="btn" onClick={() => readThen(() => counterFrom(h.sale!.ask, offer.price), (px) => { setScPx(px); setSaleCounter(true); })}>
              Counter…
            </button>
          )}
          <button className="btn" onClick={() => (closingFailed(offer) ? useStore.getState().dropFailedBuyer(offerBbl!) : declineOffer(offerBbl!))}>{closingFailed(offer) ? "End the contract" : "Decline"}</button>
          <button className="btn" data-esc onClick={() => markCardSeen(offKey)}>
            Decide later
          </button>
        </div>
        {saleCounter && !offer.countered && (
          <>
            <Slider
              label="Counter"
              value={scNow}
              min={counterBounds.min}
              max={counterBounds.max}
              step={counterBounds.step}
              typedMin={counterBounds.typedMin}
              typedMax={counterBounds.typedMax}
              editable="price"
              onChange={setScPx}
              format={(v) => `${usd(v)}, +${((v / offer.price - 1) * 100).toFixed(1)}% on offer`}
              marks={[
                { at: Math.round(offer.price * 1.03), label: "+3%" },
                { at: Math.round(offer.price * 1.08), label: "+8%" },
                { at: h.sale!.ask, label: h.sale!.unsolicited ? "Offer" : "Asking" },
              ]}
              hint={COUNTER_RULE}
            />
            <div className="modal-actions">
              <button className="btn" disabled={!scNow} onClick={() => { counterSale(offerBbl!, scNow); setSaleCounter(false); }}>
                Send counter, {counterAt(scNow, offer.price)}
              </button>
              <button className="btn" onClick={() => setSaleCounter(false)}>Back</button>
              <span className="deal-net">{closingWords(closing(game, parcels, h, scNow), (v) => `${v < 0 ? "You pay at closing" : "Net proceeds"} ${usd(Math.abs(v))}`)}, {taxWords(closing(game, parcels, h, scNow))}</span>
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
  // What was lost and what is owed. The engine's cause stands in when the lenders took nothing.
  const lost = taken > 0
    ? `${game.exits.every((e) => !e.forced || e.takenBy === "creditors") ? "Creditors" : "Lenders and creditors"} took ${taken === n ? (n === 1 ? "your only building" : `all ${n} buildings`) : `${taken} of your buildings`}.${finalNw < 0 ? ` You still owe ${usd(-finalNw)}.` : ""}`
    : over.cause;
  const miles = Object.keys(game.milestones ?? {}).length, goals = decidedGoals(game);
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
        <p className="gameover-lost">{lost}{isIronman(game) ? " Ironman: this game cannot be loaded again." : ""}</p>
        {/* the way out sits above the long table, so no list of lost buildings pushes it off the screen */}
        <div className="btn-row gameover-acts">
          {!isIronman(game) && (
            <button className="btn" onClick={() => useStore.getState().setPage("saves")}>
              Load save
            </button>
          )}
          <button className="btn btn-buy" onClick={() => useStore.getState().newRun()}>New game</button>
        </div>
        <KeyFigures items={[
          { label: "Final net worth", value: usd(finalNw), tone: finalNw < 0 && "bad" },
          { label: "Peak net worth", value: usd(peak) },
          { label: "Years", value: years },
          best && { label: "Best size rank", value: `${ordinal(best.rank)} of ${best.of}`, note: `in ${START_YEAR + best.y}` },
        ]} />
        <NWChart data={game.nwHistory} height={140} />
        <div className="gameover-stats">
          <Facts rows={[
            [gains < 0 ? "Loss on sales" : "Gain on sales", usd(Math.abs(gains)), gains < 0 ? "neg" : ""],
            ["Taxes paid", usd(game.taxesPaid ?? 0)],
          ]} />
          <Facts rows={[
            ["Sales", taken > 0 ? `${n}, ${taken} forced` : n],
            ["Milestones", `${miles} of ${MILESTONES.length}`],
            goals.length > 0 && ["Goals", `${goals.filter((g) => g.doneM !== undefined).length} met, ${goals.filter((g) => g.failedM !== undefined).length} missed`],
          ]} />
        </div>
        <PostMortem />
        {!isIronman(game) && <RewindRow seed={game.seed} month={game.month} />}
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
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const yrs = (game.books ?? []).slice(-5);
  const lo = (yrs[0]?.yr ?? 0) * 12;
  const forced = (game.exits ?? []).filter((e) => e.forced && e.soldM >= lo);
  const events = (game.sponsor?.events ?? []).filter((e) => e.m >= lo);
  if (!yrs.length) return null;
  const opCash = (b: (typeof yrs)[number]) => b.noi + b.interest - b.debtSvc - b.leasing - b.capex - b.dev - b.taxes - b.ga;
  return (
    <div className="gameover-postmortem">
      <div className="tb-h">Operating cash flow, last {yrs.length === 1 ? "year" : `${yrs.length} years`}</div>
      <table className="tb">
        <thead>
          <tr><th>Year</th><th className="n"><Gloss term="NOI" /></th><th className="n">Interest income</th><th className="n">Debt service</th><th className="n">Leasing and <Gloss term="capex" /></th>{yrs.some((b) => b.dev) && <th className="n">Development</th>}<th className="n"><Gloss term="G&A" /></th><th className="n">Taxes</th><th className="n">Net cash flow</th></tr>
        </thead>
        <tbody>
          {yrs.map((b) => {
            const c = opCash(b);
            return (
              <tr key={b.yr}>
                <td>{START_YEAR + b.yr}</td>
                <td className="n">{usd(b.noi)}</td>
                <td className="n">{usd(b.interest)}</td>
                <td className="n">{usd(-b.debtSvc)}</td>
                <td className="n">{usd(-(b.leasing + b.capex))}</td>
                {yrs.some((x) => x.dev) && <td className="n">{usd(-b.dev)}</td>}
                <td className="n">{usd(-b.ga)}</td>
                <td className="n">{usd(-b.taxes)}</td>
                <td className={"n" + (c < 0 ? " neg" : "")}><b>{usd(c)}</b></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* One list in date order: the forced sales and the lender's actions
          were two runs of Jan–Mar one after the other, so the story read
          backwards halfway down. */}
      {(forced.length > 0 || events.length > 0) && (
        <table className="tb">
          <thead><tr><th>Date</th><th>Property</th><th>Event</th><th className="n">Sale price</th><th className="n">Cost basis</th><th className="n">Loan shortfall</th></tr></thead>
          <tbody>
          {(() => {
            // ONE SALE, ONE LINE. A creditors' sale is recorded twice, as the
            // exit and as the lender's mark on the sponsor: the mark rides on
            // the sale's line.
            const what = (e: (typeof events)[number]) =>
              e.kind === "seized" ? "Taken by lender" : e.kind === "deficiency" ? "Deficiency judgment" : e.kind === "dpo" ? "Discounted payoff" : "Forced sale";
            const used = new Set<number>();
            const sales = forced.map((e) => {
              const j = events.findIndex((x, i) => !used.has(i) && x.m === e.soldM && x.address === e.address);
              if (j >= 0) used.add(j);
              return { m: e.soldM, k: `f${e.bbl}${e.soldM}`, at: placeName(e.address, e.bbl), what: e.takenBy === "creditors" ? "Taken by creditors" : j >= 0 ? what(events[j]) : "Forced sale", price: usd(e.price), basis: usd(e.basis), short: j >= 0 ? events[j].amount : 0 };
            });
            return [...sales, ...events.flatMap((e, i) => used.has(i) ? [] : [{ m: e.m, k: `s${i}`, at: capFirst(e.address), what: what(e), price: "", basis: "", short: e.amount }])];
          })().sort((a, b) => a.m - b.m).map((r) => (
            <tr key={r.k}><td>{monthLabel(r.m)}</td><td>{r.at}</td><td>{r.what}</td><td className="n">{r.price}</td><td className="n">{r.basis}</td><td className="n">{r.short > 0 ? usd(r.short) : ""}</td></tr>
          ))}
          </tbody>
        </table>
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
    <div style={{ marginTop: 16 }}>
      <div className="tb-h">Restart from</div>
      <div className="btn-row" style={{ flexWrap: "wrap" }}>
        {points.map((m) => (
          <button key={m.slot} className="btn" onClick={() => void useStore.getState().loadFrom(m.slot)}>
            {monthLabel(m.month)}, {usd(m.cash)} cash
          </button>
        ))}
      </div>
    </div>
  );
}

// The net-worth line, drawn plainly: a century in one stroke.
