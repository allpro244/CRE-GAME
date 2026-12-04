// PRIVATE CREDIT — you are the expensive yes.
//
// Distressed notes let you BUY paper. This lets you WRITE it. Rivals who cannot
// clear a bank desk (hold, sponsor, speed, Cordage too rich) ask your sleeve
// for a short, expensive bridge. You fund from cash; the loan becomes a Note
// you own so tickNotes / foreclosure / July already work.
//
// Phase B flips the desk: when banks refuse or hold-cap YOUR takeout, a rival
// with dry powder quotes a Cordage-shaped bridge onto Holding.loan — same
// tickLoan / workout path as every other mortgage.
//
// Design contract: PRIVATE_CREDIT.md. Not a bank charter. Not multiplayer.
import type { ParcelTable } from "@/data/types";
import type { GameState, Loan, Note, PrivateBorrowQuote, PrivateCreditAsk, Rival } from "./types";
import { cloneState, logBooks, logPrincipal, monthLabel, mleg, rk } from "./types";
import { dollarLevel, rng, rrange } from "./market";
import { assetValue, collateralAsIs, netWorth, resolveRec } from "./value";
import { assetGrade, fundCheque, positionOf } from "./rivals";
import { lineRatePct } from "./rivalDebt";
import { mindOf } from "./firmMind";
import { loanBookTouched, syncDebt } from "./rivalDebt";
import { firmShort } from "./firm";
import { lenderByName } from "./lenders";
import { coverCashShortfall, fundableNow, sweepLocIdleCash } from "./credit";
import { prepayPenalty, refiQuotes, isPrivatePaper, productById, productSpread, underwritingStandards } from "./debt";
import { bankRatePct } from "./pricing";
import { shortIndexOf } from "./market";
import { money } from "./money";

const clone = (s: GameState): GameState => cloneState(s);
const cl = (lo: number, hi: number, x: number) => Math.max(lo, Math.min(hi, x));

/** Leave this much cash after funding — G&A and a bad month. */
export const PRIVATE_CASH_RESERVE = 500_000;
/** Outstanding private-originated face ≤ this share of net worth. */
export const PRIVATE_BOOK_NW = 0.35;
/** Purchased + originated credit claims ≤ this share of NW (Phase C rail). */
export const CREDIT_BOOK_NW = 0.50;
/** Originated face to one rival ≤ this share of NW. */
export const PRIVATE_OBLIGOR_NW = 0.15;
/** At most this many live asks — a shortlist, not a marketplace. */
const MAX_ASKS = 2;
/** Ask lives two months; silence is a pass. */
const ASK_LIFE_M = 2;
/** At most this many live borrow quotes to you. */
const MAX_BORROW_QUOTES = 2;
/** Cheap desks — if these clear the balloon, private money stays quiet. */
const CHEAP_DESKS = new Set(["savings", "harbor", "pelican", "conduit"]);

/**
 * WHAT PRIVATE MONEY COSTS — priced off the market it is the alternative to.
 *
 * This was the index plus a random six to nine points, in every month of every
 * cycle, so in a crunch — when the debt fund itself widens by half again —
 * private paper got relatively CHEAPER than the institutional bridge it exists
 * to undercut on speed, and in a boom it sat five points over a Cordage sheet
 * nobody needed it to beat. A private bridge is priced as a premium over the
 * debt fund's own floating sheet (the same price law every desk reads,
 * pricing.ts): what the borrower would pay Cordage today, plus what certainty
 * and a cheque that clears this month are worth. 2.5-5 points over the fund
 * is the private-bridge / hard-money band over institutional bridge; the draw
 * stays a draw because who is lending, and how badly they want it, varies.
 * [S~: commercial-mortgage brokers put hard money 200-400 bp over
 * institutional bridge, with 2-5 points of fees against 1-2.]
 */
const PRIVATE_PREMIUM: [number, number] = [2.5, 5.0];
function privateBase(s: GameState): number {
  const fund = productById("cordage");
  // The fund's own bridge price today (debt.ts productSpread: its costs and
  // its competitive margin), which private money prices over.
  return bankRatePct(shortIndexOf(s.econ), productSpread(s, fund));
}
/**
 * HOW FAR PRIVATE MONEY ADVANCES, before the borrower's own distress. It sat
 * at a fixed 55-68% whatever the market; it now moves with the same
 * underwriting standards every desk reads — a few points looser at the top of
 * a cycle, more points tighter at the bottom, with the same asymmetry
 * (standards tighten faster than they loosen).
 */
function privateAdvance(s: GameState): number {
  const st = underwritingStandards(s);
  return 0.58 + (st >= 0 ? 0.04 * st : 0.10 * st);
}

/** Face you have already written that is still on the book. */
export function privateBookFace(s: GameState): number {
  return (s.notes ?? [])
    .filter((n) => n.privateOriginated)
    .reduce((a, n) => a + n.face, 0);
}

/**
 * HOW MUCH MORE FACE YOU CAN WRITE. Cash sleeve + NW rail. Unlevered — the
 * LOC is for buildings, not for warehousing other people's mortgages.
 */
export function privateSleeveCapacity(s: GameState, parcels: ParcelTable): number {
  const nw = Math.max(0, netWorth(s, parcels));
  const byNw = Math.max(0, nw * PRIVATE_BOOK_NW - privateBookFace(s));
  const byCash = Math.max(0, s.cash - PRIVATE_CASH_RESERVE);
  const byBook = creditBookRoom(s, parcels);
  return Math.floor(Math.min(byNw, byCash, byBook));
}

/** Purchased notes at basis + originated face — the whole credit sleeve. */
export function creditBookFace(s: GameState): number {
  const purchased = (s.notes ?? [])
    .filter((n) => !n.privateOriginated)
    .reduce((a, n) => a + n.basis, 0);
  return privateBookFace(s) + purchased;
}

/** How much more credit face/basis you can still put on. */
export function creditBookRoom(s: GameState, parcels: ParcelTable): number {
  const nw = Math.max(0, netWorth(s, parcels));
  return Math.max(0, Math.floor(nw * CREDIT_BOOK_NW - creditBookFace(s)));
}

/** Originated face already out to one rival. */
export function privateObligorFace(s: GameState, rivalId: string): number {
  return (s.notes ?? [])
    .filter((n) => n.privateOriginated && n.obligorId === rivalId)
    .reduce((a, n) => a + n.face, 0);
}

/**
 * Drop or transfer the cityLoans row in your name.
 * Payoff / deed → delete. Sale of the note → rename the lender; the obligor's
 * debt stays — you transferred the claim, you did not forgive it.
 */
export function releasePrivateStreetRecord(s: GameState, n: Note, newLender?: string) {
  if (!n.privateOriginated) return;
  const row = s.cityLoans?.[n.bbl];
  if (!row || !s.cityLoans || row.lender !== firmShort(s)) return;
  if (newLender) row.lender = newLender;
  else { delete s.cityLoans[n.bbl]; loanBookTouched(); }
}

/** Extinguish the claim — rival debt down and street record cleared. */
export function clearPrivateOrigination(s: GameState, n: Note) {
  if (!n.privateOriginated) return;
  const r = s.rivals?.find((x) => x.id === n.obligorId);
  releasePrivateStreetRecord(s, n);
  if (r) syncDebt(s, r);
}

function deedAlreadyLiens(s: GameState, bbl: string): boolean {
  if ((s.notes ?? []).some((n) => n.bbl === bbl)) return true;
  if (s.cityLoans?.[bbl]) return true;
  if (s.holdings[bbl]?.loan) return true;
  return false;
}

function rivalNeedsPrivate(
  s: GameState, r: Rival, asIs: number,
): { face: number; why: string } | null {
  if (r.failedM !== undefined || !r.bbls.length) return null;
  const stressed = (r.stressMs ?? 0) >= 3;
  const dry = r.cash < Math.max(200_000 * dollarLevel(s.econ), 0.02 * Math.max(1, r.aum ?? 0));
  const balloonSoon = Object.values(r.extendedTo ?? {}).some((m) => m - s.month <= 6 && m >= s.month);
  if (!stressed && !dry && !balloonSoon) return null;

  // Size: bridge, not a permanent takeout — 55–68% of as-is, capped.
  const ltv = cl(0.45, 0.72, privateAdvance(s) + ((r.stressMs ?? 0) > 8 ? 0.08 : 0));
  let face = Math.round(asIs * ltv / 25_000) * 25_000;
  // A bridge desk's ticket band, carried at the town's inflation.
  const infl = s.econ.cpi ?? 1;
  face = cl(250_000 * infl, 12_000_000 * infl, face);
  if (face < 250_000 * infl || asIs < face / 0.7) return null;

  // The volume bank is the one a stressed sponsor calls first. This looked up
  // "Alden National", a desk that has never existed, so `bankShut` was always
  // true and every ask in the game said "the banks have stopped answering" —
  // in booms as well as panics.
  const alden = lenderByName(s, "Alden Savings & Trust");
  const cordage = lenderByName(s, "Cordage Debt Partners");
  const bankShut = !alden || (alden.appetite ?? 1) < 0.2 || alden.failedM !== undefined;
  const why = bankShut
    ? "Banks not lending; needs funding this month."
    : balloonSoon
      ? "Balloon due within six months; banks will not refinance in time."
      : cordage && (s.econ.creditIdx ?? 1) < 0.85
        ? "Cordage's rate is uneconomic; asking you instead."
        : stressed
          ? "Borrower under stress; does not qualify at a bank."
          : null;
  // Merely short of cash, unstressed, no balloon, the volume bank open and the
  // debt fund's rate sane: the sponsor borrows there, at the bank's price,
  // not at the fund's price plus a private premium from you.
  if (!why) return null;
  return { face, why };
}

/** Cool-down key for a sponsor's asks, kept apart from the per-deed borrow
 *  quote keys in the same map. */
const askCoolKey = (rivalId: string) => "ask:" + rivalId;

/** Spawn / expire private asks. */
export function tickPrivateCredit(s: GameState, parcels: ParcelTable) {
  if (!s.privateAsks) s.privateAsks = [];

  // Expire
  for (let i = s.privateAsks.length - 1; i >= 0; i--) {
    const a = s.privateAsks[i];
    if (s.month < a.expiresM) continue;
    s.privateAsks.splice(i, 1);
    // A sponsor you let lapse does not ring again next month: it has gone to
    // its next call (PRIVATE_QUOTE_COOL_M, the same pipeline year the private
    // market leaves your buildings alone for after you pass on a quote).
    (s.privateQuoteCool ??= {})[askCoolKey(a.rivalId)] = s.month + PRIVATE_QUOTE_COOL_M;
    // They went somewhere — read off the books, not a coin on whether the
    // paper hears of it (this was a 40% draw on printing the line at all).
    const r = s.rivals?.find((x) => x.id === a.rivalId);
    const where = !r || r.failedM !== undefined ? "the borrower has failed"
      : !r.bbls.includes(a.bbl) ? "the building was sold"
      : deedAlreadyLiens(s, a.bbl) ? "another lender wrote the loan"
      : "no lender wrote it";
    s.news.unshift({
      q: s.month, kind: "rumor",
      text: `Loan request lapsed · ${a.rivalName} · ${a.address} · ${where}.`,
    });
  }

  if (s.privateAsks.length >= MAX_ASKS) return;
  const sleeve = privateSleeveCapacity(s, parcels);
  if (sleeve < 250_000) return;

  // WHEN A SPONSOR CALLS YOU — its decision, not a coin. This was one try a
  // month at 22%, whoever was in trouble. Now every sponsor that needs the
  // money (rivalNeedsPrivate: stressed, dry, or a balloon inside six months)
  // and has nowhere cheaper to go asks, once: private paper prices over the
  // debt fund's own sheet (privateBase), so a sponsor that is merely short of
  // cash while the volume bank is open borrows there instead of from you. A
  // sponsor you passed on waits out the cool-down before it asks again, and
  // MAX_ASKS keeps the desk a shortlist.

  const candidates: { r: Rival; bbl: string; asIs: number; face: number; why: string }[] = [];
  for (const r of s.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    for (const bbl of r.bbls) {
      if (deedAlreadyLiens(s, bbl)) continue;
      if (s.privateAsks.some((a) => a.bbl === bbl || a.rivalId === r.id)) continue;
      if ((s.privateQuoteCool?.[askCoolKey(r.id)] ?? -1) > s.month) continue;
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || rec.class === "land" || !rec.bldgArea) continue;
      const asIs = Math.round(collateralAsIs(rec, s.econ, r.occ ?? 0.7)
        || assetValue(rec, s.econ, assetGrade(r, rec)));
      if (asIs < 400_000) continue;
      const need = rivalNeedsPrivate(s, r, asIs);
      if (!need) continue;
      if (need.face > sleeve) continue;
      candidates.push({ r, bbl, asIs, face: need.face, why: need.why });
    }
  }
  if (!candidates.length) return;
  const pick = candidates[Math.floor(rng(s) * candidates.length)];
  const rec = resolveRec(parcels, s, pick.bbl)!;
  const ratePct = +(privateBase(s) + rrange(s, PRIVATE_PREMIUM[0], PRIVATE_PREMIUM[1])).toFixed(2);
  const points = +rrange(s, 0.012, 0.028).toFixed(3);
  const termM = Math.round(rrange(s, 6, 18));
  const ask: PrivateCreditAsk = {
    id: "P" + (s.nextPrivateAskId = (s.nextPrivateAskId ?? 1) + 1),
    rivalId: pick.r.id,
    rivalName: pick.r.name,
    bbl: pick.bbl,
    address: rec.address,
    face: pick.face,
    ratePct,
    points,
    termM,
    ltv: pick.face / Math.max(1, pick.asIs),
    asIs: pick.asIs,
    why: pick.why,
    offeredM: s.month,
    expiresM: s.month + ASK_LIFE_M,
  };
  s.privateAsks.push(ask);
  s.news.unshift({
    q: s.month, kind: "rumor",
    text: `Loan request · ${ask.rivalName} asks ${firmShort(s)} for ${money(ask.face)} against ${ask.address} `
      + `— ${ask.ratePct.toFixed(2)}%, ${(ask.points * 100).toFixed(1)} points, ${ask.termM} months. `
      + ask.why,
  });
}

/**
 * FUND THE ASK. Cash out, points in, rival gets the advance, you hold a Note.
 */
export function fundPrivateAsk(
  s: GameState, parcels: ParcelTable, id: string,
): { s: GameState; err?: string; msg?: string } {
  const ask = s.privateAsks?.find((a) => a.id === id);
  if (!ask) return { s, err: "That loan request is no longer open." };
  if (s.month > ask.expiresM) return { s, err: "That loan request has lapsed." };
  const r = s.rivals?.find((x) => x.id === ask.rivalId);
  if (!r || r.failedM !== undefined) return { s, err: "The borrower is no longer a going concern." };
  if (!r.bbls.includes(ask.bbl)) return { s, err: "They no longer own the collateral." };
  if (deedAlreadyLiens(s, ask.bbl)) return { s, err: "There is already a lien on that deed." };

  const pointsCost = Math.round(ask.face * ask.points);
  // You fund face from cash; points are paid by the borrower from the advance
  // (standard hard-money: net cheque = face × (1 − points)).
  const netToBorrower = ask.face - pointsCost;
  const sleeve = privateSleeveCapacity(s, parcels);
  if (ask.face > sleeve) {
    return { s, err: `Your private sleeve will only carry another ${money(sleeve)} of face.` };
  }
  // CASH ONLY, AND THE FILE ALREADY SAID SO: "the LOC is for buildings, not
  // for warehousing other people's mortgages" — see `privateSleeveCapacity`,
  // whose cash sleeve is one of the three rails that size this book. Funding
  // hard-money paper on a revolver is borrowing short and callable to lend
  // long and illiquid, against collateral you do not control, to a borrower
  // whose distress is the reason they are asking. That is not a liquidity
  // refusal the way a roof or an appeal fee was; it is the shape of the
  // business, and the reserve is what stops one ask taking the firm with it.
  // Buying somebody else's note at a discount (notes.ts) is a different trade
  // and reaches the line — there you are acquiring an asset, not opening a
  // lending desk.
  if (s.cash < ask.face + PRIVATE_CASH_RESERVE) {
    return { s, err: `Funding ${money(ask.face)} would leave you under the ${money(PRIVATE_CASH_RESERVE)} cash reserve.` };
  }
  const nw = Math.max(0, netWorth(s, parcels));
  const obligorCap = Math.max(0, nw * PRIVATE_OBLIGOR_NW - privateObligorFace(s, ask.rivalId));
  if (ask.face > obligorCap) {
    return {
      s,
      err: `Single-borrower limit on ${ask.rivalName}: ${money(obligorCap)} left.`,
    };
  }

  const next = clone(s);
  const rival = next.rivals!.find((x) => x.id === ask.rivalId)!;
  const rec = resolveRec(parcels, next, ask.bbl);
  if (!rec) return { s, err: "The parcel is gone." };

  next.cash -= ask.face;
  logBooks(next, "bought", ask.face); // capital deployed into a claim
  // Points are fee income the month you close — borrower net is face − points.
  next.cash += pointsCost;
  logBooks(next, "interest", pointsCost);

  rival.cash += netToBorrower;
  mleg(next, rk(rival), "cash", netToBorrower, "privateLoan", "player");
  if ((rival.stressMs ?? 0) > 0) rival.stressMs = Math.max(0, (rival.stressMs ?? 0) - 2);

  if (!next.cityLoans) next.cityLoans = {};
  loanBookTouched();
  next.cityLoans[ask.bbl] = {
    bbl: ask.bbl,
    lender: firmShort(next),
    obligorId: rival.id,
    balance: ask.face,
    ratePct: ask.ratePct,
    originM: next.month,
    maturityM: next.month + ask.termM,
    origValue: ask.asIs,
    klass: rec.class,
    status: "current",
    heldBy: "player",
  };
  syncDebt(next, rival);

  if (!next.notes) next.notes = [];
  next.notes.push({
    id: "N" + (next.nextNoteId = (next.nextNoteId ?? 1) + 1),
    bbl: ask.bbl,
    address: ask.address,
    originator: firmShort(next),
    obligorId: rival.id,
    obligor: rival.name,
    face: ask.face,
    ratePct: ask.ratePct,
    maturityM: next.month + ask.termM,
    perf: "performing",
    boughtM: next.month,
    basis: ask.face, // carry at face; points already taken as income
    collected: pointsCost,
    mods: 0,
    privateOriginated: true,
  });

  next.privateAsks = (next.privateAsks ?? []).filter((a) => a.id !== ask.id);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Private loan funded · ${firmShort(next)} to ${rival.name} · ${ask.address} · ${money(ask.face)} — `
      + `${ask.ratePct.toFixed(2)}%, ${(ask.points * 100).toFixed(1)} points, due ${monthLabel(next.month + ask.termM)}. `
      + `Net to borrower ${money(netToBorrower)}.`,
  });
  return {
    s: next,
    msg: `Funded ${money(ask.face)} · ${money(pointsCost)} points in.`,
  };
}

export function declinePrivateAsk(s: GameState, id: string): { s: GameState; err?: string; msg?: string } {
  const ask = s.privateAsks?.find((a) => a.id === id);
  if (!ask) return { s, err: "That loan request is no longer open." };
  const next = clone(s);
  next.privateAsks = (next.privateAsks ?? []).filter((a) => a.id !== id);
  (next.privateQuoteCool ??= {})[askCoolKey(ask.rivalId)] = next.month + PRIVATE_QUOTE_COOL_M;
  next.news.unshift({
    q: next.month, kind: "info",
    text: `${firmShort(next)} declined ${ask.rivalName}'s loan request on ${ask.address}.`,
  });
  return { s: next, msg: "Passed." };
}

// ---------------------------------------------------------------------------
// Phase B — YOU borrow private
// ---------------------------------------------------------------------------

/**
 * THE RATE A FIRM WOULD LEND AT (step 10.16): the lowest coupon that earns it
 * its own required return on its own basis. A firm whose mandate buys debt
 * (box.plans has buy_debt) holds a bridge as it holds anything, with back
 * leverage at its target (ltvTarget) on its own line (lineRatePct): its
 * equity earns (rate − L·line)/(1 − L), and it wants index + premiumPp, so
 * rate = (index + premiumPp)(1 − L) + L·line [D]. An unlevered firm (L = 0)
 * would need its premium on the coupon itself. Never under the hard-money
 * floor (privateBase + PRIVATE_PREMIUM[0], the band's [S~] floor): no private
 * desk quotes under the band. Null when its mandate does not lend.
 */
export function rivalLendRatePct(s: GameState, r: Rival): number | null {
  const m = mindOf(s, r);
  if (!m.box.plans.includes("buy_debt")) return null;
  const index = shortIndexOf(s.econ);
  const L = m.basis === "levered_irr" ? Math.max(0, Math.min(0.95, m.ltvTarget)) : 0;
  const own = (index + m.premiumPp) * (1 - L) + L * lineRatePct(s, r);
  return Math.max(privateBase(s) + PRIVATE_PREMIUM[0], own);
}

/**
 * WHETHER A FIRM WILL WRITE THIS BRIDGE (step 10.16). It may if its mandate
 * buys debt; it will if the private market's price pays its own required
 * return (its rate is inside the band: no more than privateBase plus the
 * band's top [S~], the most a borrower pays for private money over the debt
 * fund) and it can fund the advance from what it could deploy (positionOf:
 * cash, line and callable capital, less its promises and its reserve) [D].
 */
function rivalCanLend(s: GameState, parcels: ParcelTable | null, r: Rival, need: number): boolean {
  if (r.failedM !== undefined || r.stressMs) return false;
  const rate = rivalLendRatePct(s, r);
  if (rate === null || rate > privateBase(s) + PRIVATE_PREMIUM[1]) return false;
  return positionOf(s, parcels, r).deployable >= need;
}

/** Of the firms that will write it, the cheapest (ties by id), and its rate. */
function cheapestLender(s: GameState, parcels: ParcelTable, need: number): { lender: Rival; ratePct: number } | null {
  let best: { lender: Rival; ratePct: number } | null = null;
  for (const r of s.rivals ?? []) {
    if (!rivalCanLend(s, parcels, r, need)) continue;
    const ratePct = +rivalLendRatePct(s, r)!.toFixed(2);
    if (!best || ratePct < best.ratePct || (ratePct === best.ratePct && r.id < best.lender.id)) best = { lender: r, ratePct };
  }
  return best;
}

/**
 * When cheap desks cannot clear a takeout (or a balloon file is open), a rival
 * with powder may quote. Cordage may still be open — this is episodic capital
 * from a named firm, not a fourth permanent product chip.
 */
function playerNeedsPrivateBorrow(
  s: GameState, parcels: ParcelTable, bbl: string,
): { principal: number; asIs: number; why: string } | null {
  const h = s.holdings[bbl];
  const rec = resolveRec(parcels, s, bbl);
  if (!h || !rec || rec.class === "land" || !rec.bldgArea) return null;
  if (s.facility?.bbls.includes(bbl)) return null;
  if (h.loan && isPrivatePaper(h.loan)) {
    // Already on private paper from a named holder — no stack.
    return null;
  }
  // Mezz must be cleared in a takeout — do not quote a bridge that would
  // orphan the junior (accept pays it; spawn waits until the stack is clean).
  if (h.mezz && h.mezz.balance > 0) return null;
  // Fresh paper — bank or private — is not re-bridged for a year. Stops the
  // bot (and a panicked player) from churning 6-month bridges every quarter.
  if (h.loan && s.month - h.loan.originM < 12) return null;
  // A private bridge on this deed cools for two years even if you take it out
  // with a bank — otherwise the desk becomes a revolving door.
  if (h.lastPrivateBridgeM !== undefined && s.month - h.lastPrivateBridgeM < 36) return null;

  const { quotes, value, payoff } = refiQuotes(s, parcels, bbl);
  if (value < 400_000) return null;
  const asIs = Math.round(value);

  const cheap = quotes.filter((q) => CHEAP_DESKS.has(q.id));
  const bestCheap = Math.max(0, ...cheap.filter((q) => q.available).map((q) => q.maxProceeds));
  const cordage = quotes.find((q) => q.id === "cordage");
  const cordagePx = cordage?.available ? cordage.maxProceeds : 0;

  const balloonFile = s.workouts?.[bbl]?.cause === "balloon";
  const dueSoon = !!h.loan && h.loan.maturityM - s.month <= 6;
  const cheapGap = payoff > 0 && bestCheap < payoff * 0.95;
  const shutOut = cheap.every((q) => !q.available);
  if (!balloonFile && !dueSoon && !cheapGap && !shutOut) return null;
  // NEED, NOT STANDING. A free-and-clear building has nothing to take out: a
  // shut bank desk is a reason a borrower cannot refinance, not a reason a
  // private lender rings an owner with no debt to refinance — measured, the
  // largest firm on the street holding $30M of cash was sent 12–14% bridge
  // quotes on its unlevered buildings a few times a year.
  if (payoff <= 0 && !balloonFile) return null;
  // If a cheap desk already clears you, private money has nothing to say.
  if (payoff > 0 && bestCheap >= payoff) return null;

  const ltv = cl(0.45, 0.72, privateAdvance(s) + 0.03 + (balloonFile ? 0.06 : 0));
  let principal = Math.round((asIs * ltv) / 25_000) * 25_000;
  principal = cl(250_000 * (s.econ.cpi ?? 1), 12_000_000 * (s.econ.cpi ?? 1), principal);
  // A quote that cannot touch the balloon is noise — size at least toward payoff.
  if (payoff > 0) principal = Math.max(principal, Math.min(Math.round(payoff / 25_000) * 25_000, Math.round(asIs * 0.7)));
  if (principal < 250_000) return null;

  const why = balloonFile
    ? "Balloon in default; banks will not refinance."
    : shutOut
      ? "Institutional lenders declined; private lender available."
      : cheapGap
        ? `Banks max out near ${money(bestCheap)} vs ${money(payoff)} due (hold size or DSCR limit).`
        : dueSoon
          ? "Maturity within six months; permanent lenders will not cover the takeout."
          : "Bank financing unavailable; bridge loan.";
  // WHEN THE DEBT FUND ALREADY CLEARS YOU, a private lender has nothing to
  // sell. Its price is the fund's own sheet plus a premium (privateBase), so
  // the only thing it offers over Cordage is speed and certainty — worth
  // paying for when the balloon file is open, not otherwise. This was a coin
  // (quote anyway 35% of the time); a lender does not pitch a deal it knows
  // the borrower can do cheaper across the street.
  if (!balloonFile && cordagePx >= payoff && payoff > 0) return null;
  return { principal, asIs, why };
}

/**
 * How long the private market leaves a building alone after a quote on it
 * lapses or is declined. A shape choice (a year — one budgeting cycle for a
 * lender's pipeline), not calibrated to a measured outcome.
 */
export const PRIVATE_QUOTE_COOL_M = 12;

/** Spawn / expire private borrow quotes to the player. */
export function tickPrivateBorrow(s: GameState, parcels: ParcelTable) {
  if (!s.privateBorrowQuotes) s.privateBorrowQuotes = [];

  for (let i = s.privateBorrowQuotes.length - 1; i >= 0; i--) {
    const q = s.privateBorrowQuotes[i];
    if (s.month < q.expiresM) continue;
    s.privateBorrowQuotes.splice(i, 1);
    (s.privateQuoteCool ??= {})[q.bbl] = s.month + PRIVATE_QUOTE_COOL_M;
    // The quote was made to you, so you hear it lapse — every time. This was
    // a 45% draw on whether the line printed at all.
    s.news.unshift({
      q: s.month, kind: "rumor",
      text: `${q.lenderName}'s private quote on ${q.address} lapsed. `
        + `Remaining options: Cordage, a sale, or a cure payment.`,
    });
  }

  if (s.privateBorrowQuotes.length >= MAX_BORROW_QUOTES) return;
  // WHEN A LENDER QUOTES — when there is a deal, not on a 28% monthly coin.
  // playerNeedsPrivateBorrow already asks the lender's question (a lien to
  // take out that no cheaper desk will clear, at a size the collateral
  // carries) and rivalCanLend its own (cash for the advance over its
  // reserve). Where both say yes it quotes; the per-deed cool-down
  // (PRIVATE_QUOTE_COOL_M), the year since origination and the two years
  // after a private bridge keep it from re-pitching the same building.

  const candidates: {
    bbl: string; principal: number; asIs: number; why: string; lender: Rival; ratePct: number;
  }[] = [];

  for (const h of Object.values(s.holdings)) {
    if (s.privateBorrowQuotes.some((q) => q.bbl === h.bbl)) continue;
    if ((s.privateQuoteCool?.[h.bbl] ?? -1) > s.month) continue;
    const need = playerNeedsPrivateBorrow(s, parcels, h.bbl);
    if (!need) continue;
    // THE CHEAPEST LENDER QUOTES, at its own rate (it was a random name at a
    // random point in the band).
    const best = cheapestLender(s, parcels, need.principal);
    if (!best) continue;
    candidates.push({ bbl: h.bbl, ...need, ...best });
  }
  if (!candidates.length) return;

  const pick = candidates[Math.floor(rng(s) * candidates.length)];
  const rec = resolveRec(parcels, s, pick.bbl)!;
  const ratePct = pick.ratePct;
  const points = +rrange(s, 0.012, 0.028).toFixed(3);
  const termM = Math.round(rrange(s, 6, 18));
  const quote: PrivateBorrowQuote = {
    id: "B" + (s.nextPrivateBorrowId = (s.nextPrivateBorrowId ?? 1) + 1),
    lenderId: pick.lender.id,
    lenderName: pick.lender.name,
    bbl: pick.bbl,
    address: rec.address,
    principal: pick.principal,
    ratePct,
    points,
    termM,
    ltv: pick.principal / Math.max(1, pick.asIs),
    asIs: pick.asIs,
    why: pick.why,
    offeredM: s.month,
    expiresM: s.month + ASK_LIFE_M,
  };
  s.privateBorrowQuotes.push(quote);
  s.news.unshift({
    q: s.month, kind: "rumor",
    text: `Private loan quote · ${quote.lenderName} · ${quote.address} · ${money(quote.principal)} — `
      + `${quote.ratePct.toFixed(2)}%, ${(quote.points * 100).toFixed(1)} points, ${quote.termM} months. `
      + quote.why,
  });
}

function buildPrivateLoan(s: GameState, q: PrivateBorrowQuote): Loan {
  const pmt = Math.round((q.principal * q.ratePct) / 100 / 12);
  return {
    product: "private",
    holder: q.lenderName,
    floating: true,
    bench: "long",   // spread struck off the loan index; see save.ts migrateFloatingBench
    points: q.points,
    recourse: false,
    prepay: "open",
    prepayUntilM: s.month,
    principal: q.principal,
    balance: q.principal,
    ratePct: q.ratePct,
    spread: +(q.ratePct - s.econ.indexRate).toFixed(2),
    ioUntilM: s.month + q.termM,
    amortYears: 30,
    maturityM: s.month + q.termM,
    monthlyPmt: pmt,
    minDSCR: 0.90,
    maxLTV: 0.92,
    sweep: false,
    cleanQs: 0,
    originM: s.month,
    origValue: Math.round(q.asIs),
  };
}

/**
 * TAKE THE PRIVATE BRIDGE. Same conserve shape as refinance: pay off the old
 * lien, book net draw, put Cordage-shaped paper on the deed with the rival as
 * holder. Their cash funds the advance.
 */
export function acceptPrivateBorrowQuote(
  s: GameState, parcels: ParcelTable, id: string,
): { s: GameState; err?: string; msg?: string } {
  const quote = s.privateBorrowQuotes?.find((q) => q.id === id);
  if (!quote) return { s, err: "That quote is no longer open." };
  if (s.month > quote.expiresM) return { s, err: "That quote has lapsed." };
  const h = s.holdings[quote.bbl];
  const rec = resolveRec(parcels, s, quote.bbl);
  if (!h || !rec) return { s, err: "You don't own that." };
  if (s.facility?.bbls.includes(quote.bbl)) {
    return { s, err: "This deed is pledged to your facility. Release it first." };
  }
  const lender = s.rivals?.find((r) => r.id === quote.lenderId);
  if (!lender || lender.failedM !== undefined) {
    return { s, err: "That lender is no longer lending." };
  }
  if (!rivalCanLend(s, parcels, lender, quote.principal)) {
    return { s, err: `${lender.name} lacks the capital to fund this.` };
  }

  const pointsFee = Math.round(quote.principal * quote.points);
  const seniorBal = h.loan?.balance ?? 0;
  const mezzBal = h.mezz?.balance ?? 0;
  const oldBal = seniorBal + mezzBal;
  const penalty = (h.loan ? prepayPenalty(h.loan, s.month, s.econ) : 0)
    + (h.mezz ? prepayPenalty(h.mezz, s.month, s.econ) : 0);
  // Bridge closes without a bank rate-cap tax — the coupon is already the hedge.
  const fee = pointsFee + penalty;
  const need = Math.max(0, oldBal + fee - quote.principal);
  if (need > 0 && fundableNow(s, parcels) < need) {
    return {
      s,
      err: penalty > 0
        ? `Proceeds don't cover the payoff after ${money(penalty)} to break the old paper.`
        : mezzBal > 0
          ? "Proceeds don't cover the senior and the mezz — you're underwater on this bridge."
          : "Proceeds don't cover the payoff — you're underwater on this bridge.",
    };
  }

  const next = clone(s);
  const holding = next.holdings[quote.bbl]!;
  const rival = next.rivals!.find((r) => r.id === quote.lenderId)!;
  const netToYou = quote.principal - pointsFee;
  const netDraw = quote.principal - oldBal;

  // Lender wires face; keeps points; borrower nets face − points before payoff maths.
  fundCheque(next, parcels, rival, netToYou);   // cash first, then its partners' money and its line
  rival.cash -= netToYou;
  mleg(next, rk(rival), "cash", -netToYou, "privateLend", "player");
  next.cash += netDraw - fee;
  coverCashShortfall(next, parcels);
  if (fee > 0) logBooks(next, "debtSvc", fee, quote.bbl);
  logPrincipal(next, netDraw, quote.bbl);   // signed: cash-out +, paydown −

  holding.loan = buildPrivateLoan(next, quote);
  holding.lastPrivateBridgeM = next.month;
  // Private takeout retires the whole stack — mezz does not float free.
  if (holding.mezz) holding.mezz = null;
  if (next.workouts?.[quote.bbl]) delete next.workouts[quote.bbl];
  next.privateBorrowQuotes = (next.privateBorrowQuotes ?? []).filter((q) => q.id !== id);
  // Player mortgages live on Holding.loan — cityLoans is the rival street
  // projection and would delete a "player" obligor on the next ledger tick.

  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Private loan closed · ${quote.lenderName} · ${quote.address} · ${money(quote.principal)} — `
      + `${quote.ratePct.toFixed(2)}%, ${(quote.points * 100).toFixed(1)} points, due ${monthLabel(next.month + quote.termM)}. `
      + (penalty > 0 ? `Prepayment ${money(penalty)}. ` : "")
      + `Net to you ${money(Math.max(0, netToYou - oldBal - penalty))} after payoff.`,
  });
  sweepLocIdleCash(next, { announce: true });
  return {
    s: next,
    msg: `Borrowed ${money(quote.principal)} from ${quote.lenderName}.`,
  };
}

export function declinePrivateBorrowQuote(
  s: GameState, id: string,
): { s: GameState; err?: string; msg?: string } {
  const quote = s.privateBorrowQuotes?.find((q) => q.id === id);
  if (!quote) return { s, err: "That quote is no longer open." };
  const next = clone(s);
  next.privateBorrowQuotes = (next.privateBorrowQuotes ?? []).filter((q) => q.id !== id);
  (next.privateQuoteCool ??= {})[quote.bbl] = next.month + PRIVATE_QUOTE_COOL_M;
  next.news.unshift({
    q: next.month, kind: "info",
    text: `${firmShort(next)} passed on ${quote.lenderName}'s private quote against ${quote.address}. `
      + `Remaining options: banks, Cordage, or a cure payment.`,
  });
  return { s: next, msg: "Passed." };
}
