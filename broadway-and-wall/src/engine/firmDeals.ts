// THE FIRM SIDE OF EVERY TALK (the competitor rebuild, step 5 PR12;
// COMPETITORS_STEP5_NEGOTIATION.md §3.6, §4).
//
// negotiation.ts is the protocol, pure. This module puts the firms on it:
// their book (W, ρ_f, b0, t0, Tb, h), their move each month, which of their
// accepted deals they can carry (settle), and the month's tick of the talks
// that are not on the tape. It draws nothing (test/rng-discipline.mjs lists it
// in RNG_FREE): the only draw a firm's call makes is the owner's file age, in
// actions.ts ownerAnswersCall, on the "calls" stream; who is rung is
// offmarket.ts deskCalls, on "reach".
//
// PR12a: a firm and a private holder who has not listed (an approach).
// PR12b: every firm on the town's tape (reviewTape). PR12c: a forced
// seller's quiet sale to one firm (openQuiet, serviceQuiet).

import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Listing, Negotiation, NegOffer, PartyRef, Rival } from "./types";
import { memoCheck } from "./types";
import { withLoanIndexHeld } from "./rivalDebt";
import { mindOf } from "./firmMind";
import { landValue, noiYr, resolveRec, marketAppraisal } from "./value";
import { ownRead, ownReadOf, sellerReadOf } from "./plans";
import {
  bidAt, buyerAnswer, negId, ownerAnswer, partyKey, postedOpening, sellerAnswer, sellerTarget, sellerWalkAway, standing, tapeHazard, tickDown, tickUp,
  type BuyerBook, type OwnerBid, type SellerBook, type SellerMove, type StandingBid, type SellerLineRead, readLine,
} from "./negotiation";
import {
  affordable, bidRound, dealView, equityNeed, equityRoom, impliedCap, landBidRound, listingReserve, voluntaryAtReserve, noteLandRoundFailed, noteRoundClosed, noteRoundFailed,
  shortSaleFloor, withRoomMemo, type Bid, type DealView,
} from "./propmarket";
import { dealLtvCap, dealRoom, gradeOf, listForcedExit, OFFERS_PER_LOOK, ownerOf, quietSoldNews, rivalBuys, rivalCanClose, staffOf, tie, yearLeft } from "./rivals";
import { buildEquityOf, firmLimit } from "./plans";
import { teamFor } from "./devTeam";
import { ownerAnswersCall, OWNER_ROOM } from "./actions";
import { approachLive, CLOSE_WINDOW_M, concessionRead, DEPOSIT_PCT, lastMonthOf, mirrorTalk, notePsa, pFail, sellerOf, strikeDeal } from "./acquire";
import { spendable } from "./credit";
import { isCivicLand } from "./demand";
import { settleReoSale } from "./lenders";
import { PREMARKET_M } from "./beliefs";
import { holderOf } from "./owners";
import { ownerFirm } from "./firms";
import { deskCalls, type DeskCall } from "./offmarket";
import { streetRefiProceeds } from "./debt";
import { money } from "./money";
import { VALUATION_SD } from "./beliefs";
import { FUND_EXTENSION_M } from "./fund";

// ------------------------------------------------------------------ the firm's horizon and the tape's pace

/**
 * HOW LONG A FIRM CHASES ONE DEAL — its private horizon Tb (the competitor
 * rebuild, step 5 §3.6). A closed-end fund buys only until its investment
 * period ends (firmMind Horizon investEndM). Every firm plans its buying by
 * the year — its acquisitions team is held to a year's count of deals
 * (rivals.ts dealsPerYear / Rival.team) — and a deal it chases is one of the
 * deals left in that count.
 *
 * ITS OWN DEPLOYMENT CALENDAR, NOT A PUBLIC YEAR (2026-12-05). The horizon
 * was its first number plus twelve months for every firm: public and
 * identical, so a seller could wait for it to the month and collect the
 * firm's limit (red team: the ratchet bot). Now it is the months its team's
 * year has left at its own pace: the deals left in its rolling count over its
 * closing rate, 12 × left / N (rivals.ts yearLeft) [D: the time its team
 * takes to close what its count still allows; a firm with one deal left of
 * six will have filled that place from its pipeline within two months, so a
 * talk that runs longer is replanned against the next year's count]. It is
 * re-read every month from the firm's own book (its closings and the deals in
 * hand), so it moves as the firm deals elsewhere, and it is private: the
 * player sees a firm's closings on the tape, not its count. At least a month
 * (a talk is answered once a month), never past CHASE_M (the period of the
 * count). A firm held to no sheet (a builder, its development team's pace)
 * keeps the year.
 */
export const CHASE_M = 12;
const horizonMemo = new WeakMap<GameState, { m: number; by: Map<string, number> }>();
export function chaseHorizon(s: GameState, r: Rival): number {
  let memo = horizonMemo.get(s);
  if (!memo || memo.m !== s.month) { memo = { m: s.month, by: new Map() }; horizonMemo.set(s, memo); }
  let H = memo.by.get(r.id);
  if (H === undefined) {
    const y = yearLeft(s, r);
    H = y ? Math.max(1, Math.min(CHASE_M, Math.ceil(12 * y.left / y.N))) : CHASE_M;
    memo.by.set(r.id, H);
  }
  return H;
}
export function chaseEnds(s: GameState, r: Rival, t0: number): number {
  const hz = mindOf(s, r).horizon;
  const year = t0 + chaseHorizon(s, r);
  return hz.kind === "closed_end" ? Math.max(t0, Math.min(year, hz.investEndM)) : year;
}

/**
 * HOW MANY TALKS A FIRM'S TEAM CAN CARRY AT ONCE (2026-12-04). Every firm in
 * the room of a listing opened a talk on it and kept it to its horizon, so a
 * one-professional firm (6.5 closes a year, two deals at once) held 130-250
 * open negotiations, nearly every listing in town, and the town 2,300-3,500
 * at once on 110-160 listings (seed 7777, months 1-24): fifteen firms in
 * talks on each listing, against the 6.5 bids a marketed property draws
 * (propmarket.ts, Kallberg, Liu & Nowak [S~]).
 *
 * A team makes an offer on OFFERS_PER_LOOK of the L opportunities it looks at
 * in a month [S: GKM 2016 Table 19], and keeps a talk open at most until its
 * horizon, CHASE_M months from its first number (chaseEnds) [D]. By Little's
 * law the talks it carries are the offers it starts a month times the months
 * each runs, so at most ceil(L x OFFERS_PER_LOOK x CHASE_M): 25 for a
 * one-professional team (L = 9) [D]. A team carrying more would be making
 * more offers per close than the funnel says, or holding them past its year.
 * Over it, the firm keeps the pursuits that rank first (tapePursuits) and
 * walks from the rest for them ("pursuit", the design's named walk, step 5
 * §3.6), free to resume one on its own line when it ranks back in.
 * A firm buying for its development team (a builder) reads that team's looks
 * (devTeam.ts teamFor); a builder with none is held to nothing, as dealRoom
 * holds it. Pure.
 */
export function talkRoom(s: GameState, r: Rival): number {
  const L = r.builderProf ? teamFor(s, r)?.L : staffOf(s, r).L;
  return L === undefined ? Infinity : Math.ceil(L * OFFERS_PER_LOOK * CHASE_M);
}

/**
 * THE SELLER'S OWN CLOCK (step 5 12e). A listing's term is the broker's
 * contract (sim.ts LISTING_LIFE_M, rivals.ts 6-16 months): exogenous, kept.
 * Two sellers have a date of their own that comes first, and the talk's T is
 * the earlier of the two, so its line reaches the seller's floor by then:
 *  - an estate whose settlement has begun owes its estate tax at the due
 *    date: ESTATE_DUE_M after the death, twelve more where the executor is
 *    granted an extension for an illiquid estate [S: §6075(a), §6161(a)(1)].
 *    holderFloor reads that date (its `estate.dueM`); the caller passes it.
 *  - a closed-end fund sells by the end of its life (firmMind Horizon
 *    endM) and, past it, by the end of its LPA's two one-year extensions
 *    (FUND_EXTENSION_M [S per fund.ts], after which the book goes as one
 *    package, portfoliosale.ts) [D].
 * A date already behind the month is no clock any more (the tax is late and
 * its interest is in the estate's floor; a fund past its extensions winds
 * down as a package): the listing keeps its term [K]. Receivers run their
 * own (reoTerm, the court's calendar). No RNG.
 */
export function sellerDeadline(s: GameState, li: Listing, estateDueM?: number): { m: number; clock: "estate" | "fund" } | null {
  if (li.receiverFor) return null;
  if (estateDueM !== undefined) return estateDueM >= s.month ? { m: estateDueM, clock: "estate" } : null;
  if (!li.sellerId) return null;
  const r = (s.rivals ?? []).find((x) => x.id === li.sellerId);
  if (!r || r.failedM !== undefined) return null;
  const hz = mindOf(s, r).horizon;
  if (hz.kind !== "closed_end") return null;
  const m = s.month <= hz.endM ? hz.endM : hz.endM + FUND_EXTENSION_M;
  return m >= s.month ? { m, clock: "fund" } : null;
}
/** A creator's listing on its seller's clock: `expiresM` clamped to T + 1 (T its last month), the clock named. Mutates and returns `li`. */
export function onSellerClock<L extends Listing>(s: GameState, li: L, estateDueM?: number): L {
  const d = sellerDeadline(s, li, estateDueM);
  if (!d) return li;
  if (d.m + 1 < li.expiresM) {
    li.expiresM = Math.max(s.month + 1, d.m + 1);
    li.clock = d.clock;
  }
  return li;
}

/** h by class for the whole tape, in one pass over the listings (negotiation.ts tapeHazard). */
export function classHazards(s: GameState, parcels: ParcelTable): (cls: string) => number {
  const classes = (s.listings ?? []).map((l) => resolveRec(parcels, s, l.bbl)?.class ?? "land");
  const memo = new Map<string, number>();
  return (cls) => {
    let h = memo.get(cls);
    if (h === undefined) { h = tapeHazard(s.comps ?? [], classes, cls, s.month); memo.set(cls, h); }
    return h;
  };
}
/** h, the monthly hazard a deed of this class sells on today's tape (negotiation.ts tapeHazard). */
export function classHazard(s: GameState, parcels: ParcelTable, cls: string): number {
  return classHazards(s, parcels)(cls);
}

// ------------------------------------------------------------------ the firm's book and move

/** A firm's walk-away: the lower of its own number and what it can fund, on the tick rounded down (a buyer's number is never rounded over its line). */
export const firmW = (b: { max: number; afford?: number }): number => tickDown(Math.max(0, Math.min(b.max, b.afford ?? b.max)));

/**
 * THE FIRM'S BOOK. Its horizon is its own Tb, but never past the seller's
 * public last month T: after it the deed is not for sale on these terms
 * [D: Tb_eff = min(Tb, T)].
 */
export function firmBook(a: { W: number; rhoF: number; b0: number; t0: number; Tb: number; T: number; h: number; top?: number; rivals?: number; final?: boolean; line?: SellerLineRead }): BuyerBook {
  return {
    W: a.W, rhoF: a.rhoF, b0: a.b0, t0: a.t0, Tb: Math.min(a.Tb, a.T), h: a.h, ...(a.top !== undefined ? { top: a.top } : {}),
    ...(a.rivals ? { rivals: a.rivals } : {}), ...(a.final ? { final: true } : {}), ...(a.line ? { line: a.line } : {}),
  };
}

export type FirmMove = { kind: "offer"; price: number; accept: boolean } | { kind: "walk"; why: "past-limit" | "pursuit" };

/**
 * THE FIRM'S MOVE IN MONTH t against the seller's standing ask `a` (null: an
 * owner taking offers, with no ask). With no ask it offers its opening in
 * its first month and its line's next point after (bidAt t+1, as a counter
 * is). Against an ask it answers on buyerAnswer: it takes the ask, or
 * counters on its line. Bids never fall: a counter is never under the offer
 * it already has standing, unless its own number has fallen under that offer
 * (then it re-trades at its number). Past its limit at its horizon it walks — unless
 * this is the seller's last month, where walking would only withdraw an
 * offer the seller may still take at max(F, O): it stands at its final offer.
 */
export function firmMove(bk: BuyerBook, t: number, a: number | null, standingBid: number | null, T: number, rival?: { sealed: number; W: number }): FirmMove {
  // HONEST LIMITS (2026-12-05): bids never fall, but for one reason — the
  // firm's own number fell under the offer it has standing. Its committee
  // approved a maximum, and the deal team does not leave an offer over it on
  // the table: the offer is revoked and the counter re-traded under the new
  // number (Restatement (Second) of Contracts §42; a counter withdraws the
  // earlier offer, §39). The bid is never over W.
  const floor = Math.min(standingBid ?? 0, bk.W);
  // OUTBID: the seller's word is over its posted ask, which it says only to
  // a buyer it holds a better offer than (sellerWalkAway: max(F, O + tick)).
  // Taking that word would only tie the rival again a tick up, a month at a
  // time, until the seller's deadline (the measured median: every covered
  // listing sold in its last month). Its rival is in the room now, so the
  // firm puts in its sealed bid for the room as it stands this month
  // (`rival.sealed`: propmarket.ts shadedBid, its own number shaded for the
  // bidders in the room [D: Vickrey 1961]), or the counter where that is
  // higher, and never over its number today (`rival.W`, firmW: not the
  // number it carried in from an earlier month); the better number takes the
  // deed [D: sellerAnswer accepts the best bid that reaches max(F, O + tick)].
  // Past its number it is outbid: it stands on its line, as any counter it
  // cannot take.
  if (rival && a !== null && a <= rival.W) {
    const px = Math.max(floor, Math.min(Math.max(a, rival.sealed), rival.W));
    return { kind: "offer", price: tickDown(px) >= floor ? tickDown(px) : floor, accept: false };
  }
  if (a === null) {
    const px = t <= bk.t0 ? bidAt(bk, t) : Math.max(floor, bidAt(bk, t + 1));
    return { kind: "offer", price: px, accept: false };
  }
  // the seller's last month makes its word final: its walk-away, a credible floor (buyerAnswer)
  const mv = buyerAnswer(t >= T ? { ...bk, final: true } : bk, t, a);
  if (mv.kind === "accept") return { kind: "offer", price: a, accept: true };
  if (mv.kind === "walk" && mv.why === "pursuit") return { kind: "walk", why: "pursuit" };
  if (mv.kind === "counter") return { kind: "offer", price: Math.max(floor, mv.price), accept: false };
  // PAST ITS LIMIT AT ITS HORIZON IT STANDS AT ITS FINAL OFFER (2026-12-05):
  // the seller's line may yet come to it, and walking only withdraws an offer
  // the seller may take. It walked, and was out for the listing's life, while
  // the seller's line was still falling (2,165 talks lost with a zone,
  // firm-iq). The place the talk holds is ranked with the rest of its
  // pursuits (tapePursuits), and goes when a better one needs it.
  return { kind: "offer", price: Math.max(floor, tickDown(Math.min(bk.W, bk.top ?? bk.W))), accept: false };
}

// ------------------------------------------------------------------ offers and settling

/**
 * A SIDE'S STANDING OFFER IN A FIRM'S TALK: it replaces that side's last one
 * (§39: a counter withdraws the earlier offer, so a firm's talk keeps one
 * offer a side). One per side per month, as postOffer. Mutates `n`.
 */
export function postStanding(n: Negotiation, o: NegOffer, s?: GameState): boolean {
  if (n.state !== "open" || !(o.price > 0) || !Number.isFinite(o.price)) return false;
  const last = standing(n, o.by);
  if (last && last.m === o.m) return false;
  n.offers = [...n.offers.filter((x) => x.by !== o.by), o];
  // a firm's bid is a fact on the firm: an evergreen vehicle that makes none winds up (rivals.ts, step 9.03)
  if (s && o.by === "buyer" && n.buyer.k === "firm") {
    const id = n.buyer.id, r = (s.rivals ?? []).find((x) => x.id === id);
    if (r) r.lastBidM = o.m;
  }
  return true;
}

/** One firm's accepted deal awaiting the settle: its surplus (W - price) and the equity it takes. */
export interface Accept { firmId: string; key: string; price: number; surplus: number; equity: number }

/**
 * WHICH ACCEPTED DEALS A FIRM CARRIES. Each firm keeps its accepts by
 * surplus (then key) while it has team places (`k`, rivals.ts dealRoom) and
 * equity (`eq`, propmarket.ts equityRoom) for them; an accept it cannot carry
 * is a walk for a pursuit with more surplus (design §3.6). The seller of a
 * dropped deal answers again without that firm (`rerun`), which can accept
 * another firm, and the pass repeats. The excluded set only grows, so it
 * ends, and the result does not depend on the order of the accepts: the
 * deferred-acceptance property of Gale & Shapley (1962), sellers proposing
 * to firms that hold their best (the settle that replaces propmarket.ts
 * settleRooms in 12b). `capOf` reads a firm's caps; the caller reads each
 * firm's once per settle, before any closing.
 */
export function settle(
  acc: Accept[], capOf: (firmId: string) => { k: number; eq: number },
  rerun: (key: string, out: Set<string>) => Accept | null,
): { kept: Accept[]; dropped: Accept[] } {
  const out = new Set<string>();
  const dropped: Accept[] = [];
  let cur = acc.slice();
  for (let pass = 0; pass < 10_000; pass++) {
    const byFirm = new Map<string, Accept[]>();
    for (const a of cur) (byFirm.get(a.firmId) ?? byFirm.set(a.firmId, []).get(a.firmId)!).push(a);
    const drop: Accept[] = [];
    for (const [id, list] of byFirm) {
      list.sort((x, y) => y.surplus - x.surplus || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
      const cap = capOf(id);
      let kept = 0, eq = 0;
      for (const a of list) {
        if (kept < cap.k && eq + a.equity <= cap.eq) { kept++; eq += a.equity; } else drop.push(a);
      }
    }
    if (!drop.length) break;
    for (const d of drop) { out.add(`${d.firmId}|${d.key}`); dropped.push(d); }
    cur = cur.filter((a) => !drop.includes(a));
    for (const key of [...new Set(drop.map((d) => d.key))].sort()) {
      const again = rerun(key, out);
      if (again) cur.push(again);
    }
  }
  return { kept: cur.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0)), dropped };
}

/**
 * TEST-ONLY: a reader of each firm talk as it is let go, with the private
 * reads of its last month (tools/firm-iq.mjs: a talk that ends is pruned in
 * the month it ends, so without this the audit saw only the month before).
 * Off unless a harness sets `on`; it reads and never writes the run.
 */
export const talkProbe: { on?: (n: Negotiation, m: number) => void } = {};

/**
 * A firm's talks that are over are let go; an approach ends with its talk
 * (its door is on the firm). A firm that walked from a listing keeps its talk
 * while the same listing lives: past its limit it is out for the listing's
 * life, and one that walked for a pursuit resumes on the same line (as the
 * player's, acquire.ts pruneNegs) — so a walk is not a way to reset a line.
 * Mutates `s`.
 */
export function pruneFirmNegs(s: GameState): void {
  if (!s.negs) return;
  for (const [id, n] of Object.entries(s.negs)) {
    if (n.buyer.k !== "firm" || n.state === "open") continue;
    if (n.state === "walked" && n.via === "listing") {
      const li = s.listings.find((l) => l.bbl === n.bbl);
      if (li && li.listedM <= n.t0 && li.expiresM > s.month) continue;
    }
    if (talkProbe.on) talkProbe.on(n, s.month);
    delete s.negs[id];
  }
  if (!Object.keys(s.negs).length) delete s.negs;
}

// ------------------------------------------------------------------ the firm's underwriting of one deed

/** The lender's read of a deed for a firm's cheque: the building's deal view, or for dirt the land desk's advance (debt.ts "land"). */
function chequeView(s: GameState, rec: ParcelRecord, bbl: string, ref: number): Pick<DealView, "bbl" | "debtA" | "debtCap"> | null {
  if (!(ref > 0)) return null;
  if (rec.class !== "land" && rec.bldgArea > 0) return dealView(s, rec, bbl, ref);
  const land = streetRefiProceeds(s, ref, 0, 0.95);
  return { bbl, debtA: land.principal / ref, debtCap: Infinity };
}

/**
 * A FIRM'S LIMIT ON A DEED TODAY (plans.ts firmLimit, as its desk reads it)
 * and the equity its plan needs kept past the closing: a plan to clear and
 * build stands only if the firm can put up the scheme's equity after the
 * price (plans.ts fundablePlan), and that equity is not money for the price
 * (buildEquityOf) — the rule its bids in a round are made on (propmarket.ts
 * bidRound, landBidRound), so its walk-away in a talk is the same number.
 */
export function limitToday(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord): { max: number; keep: number } {
  const lim = firmLimit(s, parcels, r, rec);
  return { max: lim?.max ?? 0, keep: buildEquityOf(s, r, lim?.plan.inputs.build ?? 0) };
}

/** W today: the firm's limit on the deed (limitToday) and what it can fund at it (affordable), keeping its scheme's equity. */
export function walkToday(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, bbl: string, lim: { max: number; keep?: number }, ref: number): number {
  const v = chequeView(s, rec, bbl, ref);
  const afford = v ? affordable(s, parcels, r, v as DealView, { ltvCap: dealLtvCap(s, r) }, lim.keep ?? 0) : 0;
  return firmW({ max: lim.max, afford });
}

// ------------------------------------------------------------------ approaches: a firm and an owner who has not listed

const firmParty = (r: Rival): PartyRef => ({ k: "firm", id: r.id });
const rivalById = (s: GameState, id: string): Rival | undefined => (s.rivals ?? []).find((x) => x.id === id);
/** The month the owner's standing number was named: the window runs from it (acquire.ts approachLive). */
const askM = (n: Negotiation): number => standing(n, "seller")?.m ?? n.openedM;

/**
 * THE OPENING ON A READ OF THE SELLER'S FLOOR R̂ held with credibility Z
 * (step 9.09): the posted-price optimum with the spread of the read
 * σ = VALUATION_SD·√(1 − Z) [D: the shrunk read's residual uncertainty]; a
 * read held with full credibility is the floor itself, never over W.
 */
function readOpening(W: number, Rhat: number, Z: number): number {
  const sigma = VALUATION_SD * Math.sqrt(Math.max(0, 1 - Z));
  return sigma > 0 ? postedOpening(W, Rhat, sigma) : tickDown(Math.min(W, Rhat));
}

/**
 * THE FIRM'S FINAL OFFER ON A LISTING (BuyerBook.top; 2026-12-05): the offer
 * it makes at its horizon, the posted-price optimum against its read R̂ of
 * the seller's walk-away to it (readOpening), never over W. R̂ is the
 * seller's word to it today — the ask it stands on, its best public evidence
 * of where it will sell. It no longer reads the other buyers' standing
 * offers: the broker tells it how many there are, not what they are (NAR SoP
 * 1-15; the room's count goes into its take-now test instead, roomStill). A
 * seller that holds a better offer says so in its own word (its counter over
 * the ask, sellerWalkAway), and the firm answers that (firmMove, outbid). The
 * spread of the read narrows with what the street knows of this seller
 * (concessionRead's credibility Z). Its acceptance still reaches W. Read only.
 */
function finalOffer(s: GameState, seller: PartyRef, W: number, a: number): number {
  const Rhat = Number.isFinite(a) ? a : 0;
  return Rhat > 0 ? Math.min(W, readOpening(W, Rhat, concessionRead(s, partyKey(seller)).Z)) : W;
}

/**
 * A FIRM'S CALL OPENS A TALK (replaces offmarket.ts callOwner). The owner
 * answers it on the player's rule (actions.ts ownerAnswersCall); the firm's
 * book is its limit and what it can fund (W), its read of value (ρ_f, the
 * appraisal), and its horizon: its planning year, but never past the day the
 * owner's number lapses, which is public (CLOSE_WINDOW_M, the owner's rule of
 * 2026-12-01 for the player, applied to the firm for parity). An unlisted
 * deed has no tape pace: h = 0 [D: tapeHazard's own no-evidence value, κ = 1].
 * Its opening is the posted-price optimum against its read of the owner's
 * floor: the appraisal, and for an owner who quoted no more than the ask less
 * the narrowest room an owner opens with (OWNER_ROOM) — never over the ask.
 * The owner answers in the month's round (tickOffTape). Mutates `s`.
 */
function openApproach(s: GameState, parcels: ParcelTable, adjacency: Adjacency, c: DeskCall): void {
  const { r, rec, held, max } = c;
  const t = s.month, bbl = rec.bbl;
  const door = () => { (r.doors ??= {})[bbl] = chaseEnds(s, r, t); };
  const ans = ownerAnswersCall(s, parcels, adjacency, rec, held, r, "calls");
  if (ans.refused) { door(); return; }
  const W = walkToday(s, parcels, r, rec, bbl, { max, keep: c.keep ?? 0 }, ans.value);
  const ask = ans.ask ?? null;
  // ITS OWN READ OF WHAT THE MARKET PAYS (plans.ts ownRead), never the appraisal
  const rhoF = ownReadOf(s, r, rec, bbl, ask ?? ans.value, gradeOf(s, rec));
  if (!(W > 0) || !(rhoF > 0)) { door(); return; }
  const Tb = Math.min(chaseEnds(s, r, t), t + CLOSE_WINDOW_M - 1);
  // its read of the owner's room, and its offer on it (ownerRead): its opening and its final offer
  const open = ownerRead(s, held.id, W, ask, rhoF);
  const b0 = ask !== null ? Math.min(ask, open) : open;
  if (!(b0 > 0)) { door(); return; }
  const mv = firmMove(firmBook({ W, rhoF, b0, t0: t, Tb, T: Infinity, h: 0, top: open }), t, ask, null, Infinity);
  if (mv.kind === "walk" || !(mv.price > 0)) { door(); return; }
  const n: Negotiation = {
    id: negId(bbl, firmParty(r)), bbl, via: "approach", buyer: firmParty(r), seller: { k: "holder", id: held.id },
    openedM: t, t0: t, T: Infinity, clock: "owner", A0: ask ?? 0,
    offers: [...(ask !== null ? [{ m: t, by: "seller" as const, price: ask }] : []), { m: t, by: "buyer" as const, price: mv.price }],
    state: "open",
    priv: { F: ans.reserve, L: ans.reserve, G: ans.reserve, W, Tb, rho: rhoF, b0 },
  };
  (s.negs ??= {})[n.id] = n;
}

/**
 * THE POSTED-PRICE OPTIMUM AGAINST AN OWNER (step 9.09; the opening, and from
 * 2026-12-05 the final offer each month as the owner's number moves): its
 * read of the owner's floor is the owner's own concessions on the street's
 * record, shrunk to the street's (acquire.ts concessionRead) off the owner's
 * ask, or with no record anywhere the ask less the narrowest room an owner
 * opens with (OWNER_ROOM); with no ask, its read of value. The better it
 * knows the owner, the tighter its read. Read only.
 */
function ownerRead(s: GameState, holderId: string, W: number, ask: number | null, rhoF: number): number {
  const cr = concessionRead(s, `holder:${holderId}`);
  const Rhat = ask !== null ? Math.min(rhoF, cr.c !== undefined ? ask * Math.exp(-cr.c) : ask / (1 + OWNER_ROOM)) : rhoF;
  return readOpening(W, Rhat, cr.Z);
}

/** End a firm's talk. Mutates `n` (and the firm's door, when it is the firm that leaves or the number lapses). */
function endTalk(s: GameState, n: Negotiation, state: Negotiation["state"], why?: Negotiation["why"], door?: boolean): void {
  n.state = state;
  if (why) n.why = why;
  else delete n.why;
  if (door) {
    const r = rivalById(s, (n.buyer as { id: string }).id);
    if (r) {
      (r.doors ??= {})[n.bbl] = chaseEnds(s, r, n.openedM);
      // the owner's standing number, a fact the firm keeps: it rings again when its value reaches it (offmarket.ts)
      const named = n.via === "approach" && n.seller.k === "holder" ? standing(n, "seller")?.price : undefined;
      if (named !== undefined && named > 0) (r.namedAsk ??= {})[n.bbl] = named;
    }
  }
}

/**
 * ONE MONTH OF AN OPEN APPROACH, the firm's side. The talk ends when the
 * deed lists (its seller's situation; 12b carries it onto the tape), when it
 * changes hands or its holder's estate opens, or when the owner's number
 * lapses (CLOSE_WINDOW_M from the month it was named). Otherwise the firm
 * moves on its line, re-underwriting its limit and cheque every month (an
 * offer standing over today's number is re-traded, firmMove).
 * A firm whose team has no place left for it walks for the pursuits that
 * took them. Mutates `s`.
 */
function serviceApproach(s: GameState, parcels: ParcelTable, n: Negotiation): void {
  const t = s.month, bbl = n.bbl;
  const r = rivalById(s, (n.buyer as { id: string }).id);
  if (!r || r.failedM !== undefined || !n.priv) { delete s.negs![n.id]; return; }
  // THE DEED LISTED (step 5 PR12b): the talk goes onto the tape in place. The
  // firm meets the listing on its own line (its opening and horizon are
  // kept); the seller's line now runs from the ask it posted to its term.
  const li = s.listings.find((l) => l.bbl === bbl);
  if (li) { toListingTalk(s, n, li); return; }
  const held = holderOf(s, parcels, bbl);
  if (ownerFirm(s, bbl) !== null || !held || held.id !== (n.seller as { id: string }).id) { endTalk(s, n, "sold-elsewhere"); return; }
  if ((s.holderExit?.[held.id] ?? -Infinity) >= n.openedM) { endTalk(s, n, "expired", "situation"); return; }
  if (t > askM(n) + CLOSE_WINDOW_M - 1) { endTalk(s, n, "expired", undefined, true); return; }
  // NO PLACE THIS MONTH IS NOT A WALK (2026-12-05): a firm whose team is full
  // makes no offer this month (a seller holds a buyer to proof of funds each
  // month), and its talk stands until the owner's number lapses. It walked,
  // and lost the deal it was nearest, for a place that freed the next month.
  if (dealRoom(s, r, bbl) <= 0) return;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) { endTalk(s, n, "expired", "situation"); return; }
  const p = n.priv, b0 = p.b0 ?? 0;
  const a = standing(n, "seller")?.price ?? null;
  const sb = standing(n, "buyer")?.price ?? null;
  // HONEST LIMITS (2026-12-05): its number and its cheque re-read every month
  // it makes an offer, as on the tape (firmOnListing), not only when it would
  // accept: an offer standing over today's number is re-traded (firmMove)
  p.W = walkToday(s, parcels, r, rec, bbl, limitToday(s, parcels, r, rec), a ?? sb ?? b0);
  const top = p.W > 0 && (p.rho ?? 0) > 0 ? ownerRead(s, held.id, p.W, a, p.rho!) : p.W;
  const mv = firmMove(firmBook({ W: p.W, rhoF: p.rho ?? 0, b0, t0: n.t0, Tb: p.Tb ?? t, T: n.T, h: 0, top }), t, a, sb, n.T);
  if (!(p.W > 0) || (mv.kind === "offer" && !(mv.price > 0))) { endTalk(s, n, "walked", "past-limit", true); return; }
  if (mv.kind === "walk") { endTalk(s, n, "walked", mv.why, true); return; }
  postStanding(n, { m: t, by: "buyer", price: mv.price }, s);
}

/** The owner's view of one deed's offers this month: each firm's, with its own floor (its own holdout). */
function deedBids(s: GameState, bbl: string, out: Set<string>): { bids: OwnerBid[]; talks: Map<string, Negotiation> } {
  const t = s.month;
  const talks = new Map<string, Negotiation>();
  const bids: OwnerBid[] = [];
  for (const n of Object.values(s.negs ?? {})) {
    if (n.bbl !== bbl || n.via !== "approach" || n.buyer.k !== "firm" || n.state !== "open" || !n.priv) continue;
    if (out.has(`${n.buyer.id}|${bbl}`)) continue;
    const b = standing(n, "buyer");
    if (!b || b.m !== t) continue;
    const F = n.priv.F;
    talks.set(n.id, n);
    bids.push({
      id: n.id, price: b.price, pFail: pFail(s, partyKey(n.buyer)), deposit: Math.round(b.price * DEPOSIT_PCT),
      F, ask: standing(n, "seller")?.price ?? null, nameAt: Math.round(F * (1 + OWNER_ROOM) / 1000) * 1000,
    });
  }
  bids.sort((x, y) => (x.id < y.id ? -1 : 1));
  return { bids, talks };
}

/** The player's live approach bid on the deed: an offer the owner holds but decides on the player's own path (cover). */
function playerCover(s: GameState, bbl: string): number {
  const a = s.approaches?.[bbl];
  return a && approachLive(a, s.month) ? a.lastBid ?? 0 : 0;
}

/**
 * THE FIRM DEALS THAT ARE NOT ON THE TAPE, month t (step 5 PR12a; sim.ts,
 * before the player's sale and the tape, so cash and places a firm spends
 * here are already spent there — order, not a draw):
 *  1. each open approach, the firm's side (serviceApproach), in id order;
 *  2. the desks' new calls (offmarket.ts deskCalls, then openApproach);
 *  3. each owner answers the offers on its deed (negotiation.ts ownerAnswer),
 *     with the player's live bid as cover;
 *  4. the accepts are settled against each firm's places and equity, and
 *     closed in deed order (rivals.ts rivalBuys). An accept the firm cannot
 *     close after all (a covenant or desk test the cheque does not see) is
 *     void, not a failed contract — nothing was signed: that firm is out of
 *     the deed this month, its talk stays open, the owner answers again;
 *  5. a deed not sold hears the owner's word: its ask stands, or a firm
 *     within a room of its floor hears its number (the window restarts).
 * Mutates `s`.
 */
export function tickOffTape(s: GameState, parcels: ParcelTable, adjacency: Adjacency): void {
  const t = s.month;
  // 1. the open talks, the firm's move
  for (const n of Object.values(s.negs ?? {}).filter((x) => x.via === "approach" && x.buyer.k === "firm" && x.state === "open" && x.openedM < t).sort((x, y) => (x.id < y.id ? -1 : 1))) {
    serviceApproach(s, parcels, n);
  }
  // 1b. the quiet firm-to-firm talks (PR12c): the buyer's move, then the seller's answer
  const quietAcc: Accept[] = [];
  for (const n of Object.values(s.negs ?? {}).filter((x) => x.via === "quiet" && x.state === "open" && x.openedM < t).sort((x, y) => (x.id < y.id ? -1 : 1))) {
    const a = serviceQuiet(s, parcels, n);
    if (a) quietAcc.push(a);
  }
  // 2. the new calls
  for (const c of deskCalls(s, parcels, adjacency)) openApproach(s, parcels, adjacency, c);
  // 3. the owners' answers
  const out = new Set<string>();
  const deeds = [...new Set(Object.values(s.negs ?? {}).filter((n) => n.via === "approach" && n.buyer.k === "firm" && n.state === "open").map((n) => n.bbl))].sort();
  const answer = (bbl: string) => {
    const { bids, talks } = deedBids(s, bbl, out);
    return { moves: ownerAnswer({ F: 0, ask: null, nameAt: 0, room: OWNER_ROOM, cover: playerCover(s, bbl) }, bids), talks };
  };
  const acceptOf = (bbl: string): Accept | null => {
    const { moves, talks } = answer(bbl);
    const m = moves.find((x) => x.kind === "accept");
    if (!m || m.kind !== "accept") return null;
    const n = talks.get(m.id)!;
    const r = rivalById(s, (n.buyer as { id: string }).id);
    const rec = resolveRec(parcels, s, bbl);
    if (!r || !rec) return null;
    const v = chequeView(s, rec, bbl, m.price);
    return { firmId: r.id, key: bbl, price: m.price, surplus: (n.priv?.W ?? m.price) - m.price, equity: v ? equityNeed(s, v, r, m.price) : m.price };
  };
  // each settle reads a firm's places and equity once, before any of its closings
  const capsFor = () => {
    const caps = new Map<string, { k: number; eq: number }>();
    return (id: string) => {
      let c = caps.get(id);
      if (!c) { const r = rivalById(s, id)!; c = { k: dealRoom(s, r), eq: equityRoom(s, parcels, r) }; caps.set(id, c); }
      return c;
    };
  };
  const rerun = (key: string, o: Set<string>) => { for (const x of o) out.add(x); return acceptOf(key); };
  let pending: Accept[] = [...quietAcc];
  const quietKeys = new Set(quietAcc.map((a) => a.key));
  for (const bbl of deeds) { const a = acceptOf(bbl); if (a) pending.push(a); }
  const sold = new Set<string>();
  for (let pass = 0; pending.length && pass < 1_000; pass++) {
    const st = settle(pending, capsFor(), rerun);
    pending = [];
    for (const a of st.kept) {
      if (quietKeys.has(a.key)) {
        // a quiet sale has one buyer: one that cannot close this month stays in talks
        if (closeQuiet(s, parcels, a)) sold.add(a.key);
        continue;
      }
      if (closeApproach(s, parcels, a)) { sold.add(a.key); continue; }
      out.add(`${a.firmId}|${a.key}`);
      const again = acceptOf(a.key);
      if (again) pending.push(again);
    }
  }
  // AN ACCEPT A FIRM COULD NOT CARRY THIS MONTH IS NOT A WALK (2026-12-05):
  // it keeps the deals that rank first (settle, by surplus) and the rest of
  // its talks stand, out of this month's deal only; the seller has answered
  // the others without it. It walked from them, the deals nearest done.
  // 5. the owner's word on every deed not sold
  for (const bbl of deeds) {
    if (sold.has(bbl)) continue;
    const { moves, talks } = answer(bbl);
    for (const m of moves) {
      if (m.kind !== "name") continue;
      const n = talks.get(m.id)!;
      if (postStanding(n, { m: t, by: "seller", price: m.price }) && n.priv) {
        // the number is named this month: its window, and so the firm's horizon, run from today
        const r = rivalById(s, (n.buyer as { id: string }).id);
        if (r) n.priv.Tb = Math.min(chaseEnds(s, r, n.openedM), t + CLOSE_WINDOW_M - 1);
      }
    }
  }
  pruneFirmNegs(s);
}

/** Close one settled approach: the deed changes hands (rivals.ts rivalBuys), the talks on it end, and the player hears what it should. Mutates `s`. */
function closeApproach(s: GameState, parcels: ParcelTable, a: Accept): boolean {
  const n = s.negs?.[negId(a.key, { k: "firm", id: a.firmId })];
  const r = rivalById(s, a.firmId);
  const rec = resolveRec(parcels, s, a.key);
  const held = holderOf(s, parcels, a.key);
  if (!n || !r || !rec || !held) return false;
  const bbl = a.key, price = a.price;
  const playerTalk = s.approaches?.[bbl];
  const buyer = rivalBuys(s, parcels, rec, price, r, held.name, true);
  if (!buyer) return false;
  (s.lastTradeM ??= {})[bbl] = s.month;
  endTalk(s, n, "closed");
  for (const o of Object.values(s.negs ?? {})) if (o !== n && o.bbl === bbl && o.buyer.k === "firm" && o.state === "open") endTalk(s, o, "sold-elsewhere");
  if (playerTalk && approachLive(playerTalk, s.month)) {
    // Somebody else was on the phone too.
    delete s.approaches[bbl];
    (s.beaten ??= []).push({
      bbl, firmId: r.id, firm: r.name, m: s.month,
      yours: playerTalk.lastBid ?? playerTalk.ask ?? 0, theirs: price,
    });
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `${r.name} bought ${rec.address} from ${held.name} for ${money(price)} during your negotiation. `
        + `Never listed. Your negotiation is closed.`,
    });
  } else if (nearYou(s, parcels, rec.district)) {
    // WHO HEARS ABOUT IT: an unlisted sale is news to the player only on
    // streets where they own something — the neighbours and the super talk.
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `${r.name} bought ${rec.address} off-market from ${held.name} for ${money(price)}. Nobody else saw it.`,
    });
  }
  return true;
}

/** Does the player own a building in this district? */
function nearYou(s: GameState, parcels: ParcelTable, district: string | undefined): boolean {
  if (!district) return false;
  for (const b of Object.keys(s.holdings)) if (resolveRec(parcels, s, b)?.district === district) return true;
  return false;
}

// ------------------------------------------------------------------ the tape: each firm in talks with the sellers its team can carry (PR12b, talkRoom)

/**
 * AN APPROACH ON A DEED THAT HAS LISTED goes onto the tape in place (design
 * §4.6): the seller's line is now its listing's, from the ask it posted this
 * month to its last month on the market; the firm keeps its opening and its
 * horizon (openedM, priv.b0), so it meets the listing on its own line. Its
 * standing offers stand: the owner's number is now its posted ask. Mutates `n`.
 */
function toListingTalk(s: GameState, n: Negotiation, li: Listing): void {
  n.via = "listing";
  n.clock = li.clock ?? "listing";
  n.t0 = s.month;
  n.A0 = li.ask;
  n.T = lastMonthOf(s, li);
  if (li.sellerId) n.seller = { k: "firm", id: li.sellerId };
  else if (li.receiverFor) n.seller = { k: "lender", id: li.receiverFor };
  n.offers = n.offers.filter((o) => o.by === "buyer");
}

/**
 * THE TALKS BY DEED, while the sellers answer (perf, 2026-12-07): reviewTape's
 * answers (B to E) ask each room's talks again at every settle pass, and every
 * ask walked the town's whole book of talks. No talk is opened from there on
 * (a talk that ends keeps its place: the filters below are read on it live),
 * so the book is indexed by deed once. The harness's check (types.ts
 * memoCheck) compares every read with the walk.
 */
let TALKS_BY_DEED: { negs: GameState["negs"]; by: Map<string, Negotiation[]> } | null = null;
function talksByDeed(s: GameState): Map<string, Negotiation[]> {
  const by = new Map<string, Negotiation[]>();
  for (const n of Object.values(s.negs ?? {})) {
    const a = by.get(n.bbl);
    if (a) a.push(n); else by.set(n.bbl, [n]);
  }
  return by;
}
/** The open firm talks on a listing with a standing offer made this month (the street the seller holds). */
function firmTalksOn(s: GameState, bbl: string): Negotiation[] {
  const ix = TALKS_BY_DEED && TALKS_BY_DEED.negs === s.negs ? TALKS_BY_DEED.by : null;
  const out = firmTalksIn(s, bbl, ix ? ix.get(bbl) ?? [] : Object.values(s.negs ?? {}));
  if (ix && memoCheck.on) {
    const fresh = firmTalksIn(s, bbl, Object.values(s.negs ?? {}));
    if (fresh.length !== out.length || fresh.some((n, i) => n !== out[i])) throw new Error(`MEMO_CHECK firmTalksOn ${bbl} month ${s.month}: the index missed a talk`);
  }
  return out;
}
function firmTalksIn(s: GameState, bbl: string, xs: Negotiation[]): Negotiation[] {
  const t = s.month;
  const out: Negotiation[] = [];
  for (const n of xs) {
    if (n.bbl !== bbl || n.via !== "listing" || n.buyer.k !== "firm" || n.state !== "open") continue;
    const b = standing(n, "buyer");
    if (b && b.m === t) out.push(n);
  }
  return out.sort((x, y) => (x.id < y.id ? -1 : 1));
}

/**
 * THE STREET'S STANDING OFFERS ON A LISTING THIS MONTH, as the seller weighs
 * them (step 5 PR12b): each firm in talks with an offer made at this month's
 * review, with its own record (pFail) and earnest money. What the player's
 * number is weighed against (acquire.ts negotiate, sellerNeeds). Read only.
 */
export function firmOffersOn(s: GameState, bbl: string): StandingBid[] {
  return firmTalksOn(s, bbl).map((n) => {
    const price = standing(n, "buyer")!.price;
    return { id: n.id, price, pFail: pFail(s, partyKey(n.buyer)), deposit: Math.round(price * DEPOSIT_PCT) };
  });
}

/** The best standing offer a firm has made on the deed this month (O), which firm, and how many firms are in talks. Read only. */
export function standingTop(s: GameState, bbl: string): { price: number; firmId?: string; n: number } {
  const xs = firmTalksOn(s, bbl);
  let price = 0, firmId: string | undefined;
  for (const n of xs) {
    const p = standing(n, "buyer")!.price;
    if (p > price) { price = p; firmId = (n.buyer as { id: string }).id; }
  }
  return { price, firmId, n: xs.length };
}

/**
 * WHAT THE PLAYER SEES OF THE STREET ON A DEED (the offer desk's competition
 * row): each firm in talks — its name, whether it has an offer standing this
 * month, how long it has been in talks, and the state of its talk, with the
 * public reason when it walked. NOT what it offered (2026-12-05): a listing
 * broker may tell a buyer that other offers exist, not their terms (NAR Code
 * of Ethics, Standard of Practice 1-15), and the firms are told no more of
 * yours (reviewTape: they count the room). The amounts were on the desk, and
 * a player bought what a firm stood a few points under at the ask and sold
 * it to that firm (red team: the frontRun bot). Never its walk-away or its
 * horizon (priv). Read only.
 */
export function streetView(s: GameState, bbl: string): { firms: { id: string; name: string; offer: boolean; sinceM: number; state: Negotiation["state"]; why?: Negotiation["why"] }[]; offers: number } {
  const firms: { id: string; name: string; offer: boolean; sinceM: number; state: Negotiation["state"]; why?: Negotiation["why"] }[] = [];
  let offers = 0;
  for (const n of Object.values(s.negs ?? {})) {
    if (n.bbl !== bbl || n.buyer.k !== "firm" || (n.via !== "listing" && n.via !== "approach")) continue;
    const r = rivalById(s, n.buyer.id);
    const offer = n.state === "open" && !!standing(n, "buyer");
    if (offer) offers++;
    firms.push({ id: n.buyer.id, name: r?.name ?? "a firm", offer, sinceM: n.openedM, state: n.state, ...(n.why ? { why: n.why } : {}) });
  }
  firms.sort((x, y) => (y.offer ? 1 : 0) - (x.offer ? 1 : 0) || x.sinceM - y.sinceM || (x.id < y.id ? -1 : 1));
  return { firms, offers };
}

/**
 * A NUMBER SIGNED UNDER THE OLD BEST AND FINAL (a save from before PR12b):
 * a firm whose number beat the player's final signed at it and closes at
 * the next round if it still can — honoured once, as the contract it was,
 * and then gone (nothing writes Listing.final any more). Mutates `s`.
 */
function honourLegacyFinals(s: GameState, parcels: ParcelTable): void {
  const sold = new Set<string>();
  for (const li of s.listings ?? []) {
    const f = li.final;
    if (!f) continue;
    delete li.final;
    if (f.firmId === undefined || f.px === undefined || f.lost === undefined || f.m < s.month - 1) continue;
    const r = rivalById(s, f.firmId);
    const rec = resolveRec(parcels, s, li.bbl);
    if (!r || !rec) continue;
    const buyer = rivalCanClose(s, parcels, r, rec, f.px) ? rivalBuys(s, parcels, rec, f.px, r) : null;
    notePsa(s, `firm:${f.firmId}`, buyer !== r);
    if (buyer) { (s.lastTradeM ??= {})[li.bbl] = s.month; settleReoSale(s, li, f.px); sold.add(li.bbl); }
  }
  if (sold.size) s.listings = s.listings.filter((l) => !sold.has(l.bbl));
}

/** One listing as the month's review reads it. */
interface TapeRoom {
  li: Listing; rec: ParcelRecord; building: boolean;
  bids: Bid[]; n: number; view: DealView | null;
  /** the seller's floor F and line book this month */
  F: number; T: number;
}

/** A seller's answer to the offers on its listing this month, with whose they are. */
interface TapeAnswer {
  ans: { moves: SellerMove[]; expired: boolean };
  /** bid id -> its talk (the player's included) */
  talks: Map<string, Negotiation>;
  /** bid id -> the seller's walk-away to that buyer (L_i) */
  L: Map<string, number>;
}

/**
 * THE MONTH'S REVIEW OF THE TAPE (step 5 PR12b; replaces the sealed round and
 * the best and final, actions.ts tickListingAbsorption). Every firm that would
 * and could buy a listing (propmarket.ts bidRound / landBidRound: its mandate,
 * its limit, its cheque) is in talks with the seller, as far as its team can
 * carry talks (talkRoom: it keeps its best-ranked pursuits, tapePursuits, and
 * walks from the rest for them), on the one rulebook the player's talk runs on:
 *  A. each firm moves on its own line (firmMove): it takes the seller's
 *     standing ask when its line reaches it, or stands at its line's next
 *     point; bids never fall; past its horizon (its planning year, never past
 *     the seller's last month) with the ask over its walk-away it walks. A
 *     firm out of the room this month (no plan, no money, no place) makes no
 *     offer: a seller holds a buyer to proof of funds each month [D].
 *  B. each seller answers every standing offer at once (negotiation.ts
 *     sellerAnswer) — the firms' and the player's, each on its own line, each
 *     weighed by its buyer's record: it takes the best when it reaches that
 *     buyer's next ask, or in its last month its walk-away max(F, O); it
 *     counters the rest.
 *  C. the accepts are settled across listings: a firm keeps those its places
 *     and equity carry, by surplus; the rest are walks for a pursuit with more
 *     surplus, and those sellers answer again without it (settle).
 *  D. the deals close in deed order (rivals.ts rivalBuys; the player's by a
 *     contract with earnest money, acquire.ts strikeDeal).
 *  E. every counter is posted; an unsold listing's offers go on the cap tape
 *     as evidence of what the street pays.
 * There is no sealed round, no shade lift, no best-and-final call and no ask
 * cut on a failed round: firms reach their line's top by their horizon or the
 * seller's last month, so deals bunching at the deadline is emergent. Draws
 * nothing, but for a half-built lot, which keeps its old path (rivalBuys with
 * no named buyer). Mutates `s`.
 */
export function reviewTape(s: GameState, parcels: ParcelTable): void {
  const t = s.month;
  honourLegacyFinals(s, parcels);
  // talks on a listing that has gone (withdrawn, lapsed, sold off the tape) end with it
  const listed = new Map(s.listings.map((l) => [l.bbl, l]));
  for (const n of Object.values(s.negs ?? {})) {
    if (n.buyer.k === "firm" && n.via === "listing" && n.state === "open" && !listed.has(n.bbl)) endTalk(s, n, "expired", "situation");
  }
  const hz = classHazards(s, parcels);
  const drop = new Set<string>();
  const halfBuilt: { li: Listing; rec: ParcelRecord }[] = [];
  const rooms = new Map<string, TapeRoom>();
  const asks: TapeAsk[] = [];

  // ---- A. the rooms, and each firm's move (no loan is written here: the record summed once, rivalDebt.ts withLoanIndexHeld)
  withLoanIndexHeld(s, () => withRoomMemo(() => {
    for (const li of s.listings) {
      const rec = resolveRec(parcels, s, li.bbl);
      if (!rec || isCivicLand(s, li.bbl)) { drop.add(li.bbl); continue; }
      // a deed under contract to you is not on the market; a first look is yours alone
      if (s.talks?.[li.bbl]?.agreed) continue;
      if (li.earlyUntilM !== undefined && t < li.earlyUntilM) continue;
      const building = rec.class !== "land" && rec.bldgArea > 0;
      if (!building && li.halfBuilt) { halfBuilt.push({ li, rec }); continue; }
      const appr = marketAppraisal(s, rec, li.bbl, gradeOf(s, rec), parcels);
      // AN UNDERWATER SELLER'S FLOOR IS ITS LENDER'S, re-read each month
      // (propmarket.ts shortSaleFloor): as the market or the building moves,
      // so does what the lender takes instead of foreclosing.
      if (building && li.reserve !== undefined && li.reserve > 0) {
        const firm = ownerOf(s, li.bbl);
        const floor = firm ? shortSaleFloor(s, firm, rec, li.bbl, appr, noiYr(rec, s.econ, gradeOf(s, rec))) : undefined;
        if (floor !== undefined && floor < li.reserve) li.reserve = Math.round(floor / 1000) * 1000;
      }
      // ρ, the seller's own read of what the market pays (plans.ts sellerReadOf,
      // never the appraisal): struck at its first review, the same for every buyer
      li.read ??= Math.round(sellerReadOf(s, parcels, rec, li.bbl, li.ask, li.holder) || li.ask);
      const rd = building ? bidRound(s, parcels, rec, { ...li, tape: true }) : { ...landBidRound(s, parcels, rec, { ...li, tape: true }), view: null };
      const room: TapeRoom = { li, rec, building, bids: rd.bids, n: rd.n, view: rd.view, F: listingReserve(li), T: lastMonthOf(s, li) };
      rooms.set(li.bbl, room);
      const h = hz(rec.class);
      // each firm's own read of what the market pays (plans.ts ownRead), on the room's view
      const land = building ? 0 : landValue(rec, s.econ);
      for (const b of rd.bids) {
        const rhoF = building ? Math.max(landValue(rec, s.econ), ownRead(s, b.r, rec, rd.view)) : land;
        asks.push({ rm: room, b, rhoF: rhoF > 0 ? rhoF : li.read, h });
      }
    }
    // each firm keeps the pursuits its team can carry (talkRoom), struck once
    // over the whole tape, so no listing's place in the town's order decides it
    const { kept, dropped, forgone, order } = tapePursuits(s, rooms, asks);
    for (const r of s.rivals ?? []) {
      const v = forgone.get(r.id);
      if (v !== undefined) r.forgone = { m: t, v: Math.round(v) };
      else if (r.forgone) delete r.forgone;
    }
    const onDeed = new Map<string, Negotiation[]>();
    for (const n of Object.values(s.negs ?? {})) {
      if (n.via !== "listing" || n.buyer.k !== "firm" || n.state !== "open" || !rooms.has(n.bbl)) continue;
      const a = onDeed.get(n.bbl);
      if (a) a.push(n); else onDeed.set(n.bbl, [n]);
    }
    // WHO ELSE IS IN THE ROOM (2026-12-05): the broker tells every bidder how
    // many others are in talks, never what they offered (NAR Code of Ethics,
    // Standard of Practice 1-15: the existence of offers may be disclosed,
    // their terms only with the seller's leave). A firm counts the other
    // firms in the room this month and you, if your talk on it is open.
    const yourTalk = (bbl: string): boolean => {
      const y = s.negs?.[negId(bbl, { k: "player" })];
      return !!y && y.via === "listing" && y.state === "open" && !!s.talks?.[bbl] && !s.talks[bbl].agreed;
    };
    const byRoom = new Map<TapeRoom, TapeAsk[]>();
    for (const x of asks) {
      const a = byRoom.get(x.rm);
      if (a) a.push(x); else byRoom.set(x.rm, [x]);
    }
    // ONE FIRM, ITS BEST PURSUITS FIRST: each firm moves in its rooms in the
    // order it ranks them (tapePursuits' score). It says yes to every ask it
    // would take, as a buyer puts letters out on more deals than it will
    // close (3.7 offers a close, OFFERS_PER_LOOK); the settle (C) keeps for
    // it the accepts its places and its equity carry, by surplus, and every
    // seller whose buyer it drops answers again without it (deferred
    // acceptance, Gale & Shapley 1962: the step-5 design). A cap of one yes
    // per place (2026-12-05 morning) made a firm spend its place on the deal
    // it ranked first even when a rival won that deal, and stand under the ask
    // on the next: measured on firm-iq with the talks scored as they ended,
    // taking it off raised the covered listings bought by the next month from
    // 47% to 56% (seed 550991, 10 years) and moved the talks lost with a zone
    // by nothing beyond the run's noise (39% / 41%). The count that cap was
    // set on (3,102 of 6,407 lost) scored each walk for a pursuit the month it
    // was seen, though most resumed and many closed.
    const others = new Map<TapeRoom, number>();
    for (const [bbl, room] of rooms) {
      const here = (byRoom.get(room) ?? []).filter((x) => kept.has(x)).length;
      others.set(room, here - 1 + (yourTalk(bbl) ? 1 : 0));
    }
    for (const x of order) firmOnListing(s, x.rm, x.b, x.rhoF, x.h, others.get(x.rm) ?? 0);
    for (const [bbl, room] of rooms) {
      const inRoom = new Set<string>(), over = new Set<string>();
      for (const x of byRoom.get(room) ?? []) {
        if (!kept.has(x)) { over.add(x.b.r.id); continue; }
        inRoom.add(x.b.r.id);
      }
      for (const n of onDeed.get(bbl) ?? []) {
        if (n.state !== "open" || inRoom.has((n.buyer as { id: string }).id)) continue;
        const id = (n.buyer as { id: string }).id;
        // over its team's talks: it walks for the pursuits that ranked above this one
        if (over.has(id) || dropped.has(n)) { endTalk(s, n, "walked", "pursuit"); continue; }
        // an absent firm makes no offer this month; at its horizon it walks
        const r = rivalById(s, id);
        if (!r) { endTalk(s, n, "expired", "situation"); continue; }
        if (t >= Math.min(chaseEnds(s, r, n.openedM), n.T)) {
          // a full team is no reason to walk (2026-12-05): its talk stands, out of this month's deal
          if (dealRoom(s, r, bbl) <= 0) continue;
          // HONEST LIMITS: its walk-away on the day it walks is its number and
          // its cheque today (firmW), not the one it carried the last month it
          // could bid: a firm that has gone quiet for want of money walks with
          // the limit it has (2026-12-05)
          if (n.priv) n.priv.W = walkToday(s, parcels, r, room.rec, bbl, limitToday(s, parcels, r, room.rec), room.li.ask);
          endTalk(s, n, "walked", "past-limit");
        }
      }
    }
    // MORE THAN ONE BUYER MET THE ASK: BEST AND FINAL THIS MONTH (2026-12-05)
    for (const [bbl, room] of rooms) if (!yourTalk(bbl)) callForBest(s, room);
  }));

  // ---- B. each seller's answer (the talks indexed by deed from here: firmTalksOn)
  const outerTalks = TALKS_BY_DEED;
  TALKS_BY_DEED = { negs: s.negs, by: talksByDeed(s) };
  try { answerTape(s, parcels, rooms, drop, halfBuilt); } finally { TALKS_BY_DEED = outerTalks; }
}

/** reviewTape B to the end: the sellers answer, the deals close, the tape is pruned. Mutates `s`. */
function answerTape(s: GameState, parcels: ParcelTable, rooms: Map<string, TapeRoom>, drop: Set<string>, halfBuilt: { li: Listing; rec: ParcelRecord }[]): void {
  const t = s.month;
  const out = new Set<string>();
  const answers = new Map<string, TapeAnswer>();
  const answer = (bbl: string): TapeAnswer | null => {
    const rm = rooms.get(bbl);
    if (!rm) return null;
    const a = sellerReview(s, parcels, rm, out);
    answers.set(bbl, a);
    return a;
  };
  const acceptOf = (bbl: string): Accept | null => {
    const a = answer(bbl);
    const m = a?.ans.moves.find((x) => x.kind === "accept");
    if (!a || !m) return null;
    const n = a.talks.get(m.id)!;
    if (n.buyer.k !== "firm") return null;
    const r = rivalById(s, n.buyer.id);
    const rm = rooms.get(bbl)!;
    if (!r) return null;
    const v = rm.view ?? chequeView(s, rm.rec, bbl, m.price);
    return { firmId: r.id, key: bbl, price: m.price, surplus: (n.priv?.W ?? m.price) - m.price, equity: v ? equityNeed(s, v, r, m.price) : m.price };
  };
  const playerAccept = (bbl: string): number | null => {
    const a = answers.get(bbl);
    const m = a?.ans.moves.find((x) => x.kind === "accept");
    return m && a!.talks.get(m.id)?.buyer.k === "player" ? m.price : null;
  };
  let pending: Accept[] = [];
  for (const bbl of [...rooms.keys()].sort()) { const x = acceptOf(bbl); if (x) pending.push(x); }

  // ---- D (the player's). A standing offer of yours the seller's line reached is a contract: you post the
  // earnest money now (acquire.ts strikeDeal). If you cannot, the seller answers again without you.
  const signed = new Set<string>();
  for (const bbl of [...rooms.keys()].sort()) {
    const px = playerAccept(bbl);
    if (px === null) continue;
    if (signPlayer(s, parcels, rooms.get(bbl)!, px)) { signed.add(bbl); continue; }
    out.add(`player|${bbl}`);
    pending = pending.filter((a) => a.key !== bbl);
    const again = acceptOf(bbl);
    if (again) pending.push(again);
  }

  // ---- C and D. settle the firms' accepts, then close them in deed order
  const capsFor = () => {
    const caps = new Map<string, { k: number; eq: number }>();
    return (id: string) => {
      let c = caps.get(id);
      if (!c) { const r = rivalById(s, id)!; c = { k: dealRoom(s, r), eq: equityRoom(s, parcels, r) }; caps.set(id, c); }
      return c;
    };
  };
  const rerun = (key: string, o: Set<string>) => {
    for (const x of o) out.add(x);
    if (signed.has(key)) return null;
    return acceptOf(key);
  };
  const sold = new Map<string, number>();
  const walked: Accept[] = [];
  for (let pass = 0; pending.length && pass < 1_000; pass++) {
    const st = settle(pending.filter((a) => !signed.has(a.key)), capsFor(), rerun);
    walked.push(...st.dropped);
    pending = [];
    for (const a of st.kept) {
      if (closeOnTape(s, parcels, rooms.get(a.key)!, a)) { sold.set(a.key, a.price); continue; }
      // void: the cheque did not clear a test the room does not see; nothing was signed
      out.add(`${a.firmId}|${a.key}`);
      const again = acceptOf(a.key);
      if (again) pending.push(again);
    }
  }
  // an accept a firm could not carry this month leaves its talk standing (tickOffTape)

  // ---- E. counters, and the street's evidence on the deeds that did not sell
  for (const [bbl, rm] of rooms) {
    if (sold.has(bbl) || signed.has(bbl)) continue;
    const a = answers.get(bbl);
    if (!a) continue;
    if (a.ans.expired) {
      for (const n of a.talks.values()) if (n.buyer.k === "firm") endTalk(s, n, "expired");
      continue;
    }
    for (const m of a.ans.moves) {
      if (m.kind !== "counter") continue;
      const n = a.talks.get(m.id);
      if (!n || n.state !== "open") continue;
      const o = { m: t, by: "seller" as const, price: m.price, ...(m.final ? { final: true as const } : {}) };
      if (n.buyer.k === "firm") { postStanding(n, o); continue; }
      // your talk: the seller's word this month, on the desk
      if (standing(n, "seller")?.m === t) continue;
      n.offers = [...n.offers, o];
      const top = standingTop(s, bbl);
      const seller = s.talks?.[bbl] ? { kind: s.talks[bbl].sellerKind, name: s.talks[bbl].sellerName } : sellerOf(s, parcels, bbl);
      mirrorTalk(s, n, seller, `${seller.name.charAt(0).toUpperCase()}${seller.name.slice(1)} came back at ${money(m.price)}${m.final ? ", final" : ""}.`
        + (top.n ? ` ${top.n} firm${top.n === 1 ? "" : "s"} in talks with offers standing.` : ""));
    }
    // a listing still being shown to its broker's own clients has not been to market (beliefs.ts PREMARKET_M)
    if (rm.li.listedM !== undefined && t - rm.li.listedM < PREMARKET_M) continue;
    const room = standingRoom(s, rm);
    if (!room.bids.length) continue;
    if (rm.building) noteRoundFailed(s, parcels, rm.rec, rm.li, room);
    else noteLandRoundFailed(s, rm.rec, rm.li, room);
  }

  // ---- THE MARKET HAS ANSWERED (step 6.09): a firm's voluntary listing posted
  // at its own reserve has a flat line — it can come no further — so a month
  // past premarketing in which no accept met it ends the listing, as a willing
  // seller whose broker brings nothing at its price withdraws rather than sit
  // out its LISTING_TERM_M (propmarket.ts voluntaryAtReserve). Not with you in talks.
  // A month in which a buyer did meet its price, and only could not carry the
  // deal this month (settle: a walk for a pursuit, free to come back), is not
  // that answer: the market met the ask (2026-12-05).
  const met = new Set(walked.map((d) => d.key));
  for (const [bbl, rm] of rooms) {
    if (sold.has(bbl) || signed.has(bbl) || met.has(bbl) || s.talks?.[bbl]) continue;
    if (rm.li.listedM !== undefined && t - rm.li.listedM < PREMARKET_M) continue;
    if (voluntaryAtReserve(rm.li)) { drop.add(bbl); (s.withdrawn ??= {})[bbl] = { m: t, ask: rm.li.ask }; }
  }

  // ---- half-built lots: today's path (the builders' residual at the ask)
  for (const { li, rec } of halfBuilt) {
    const buyer = rivalBuys(s, parcels, rec, li.ask);
    if (!buyer) continue;
    sold.set(li.bbl, li.ask);
    afterSale(s, parcels, li, rec, buyer, li.ask);
  }

  if (sold.size || drop.size) s.listings = s.listings.filter((l) => !sold.has(l.bbl) && !drop.has(l.bbl));
  pruneFirmNegs(s);
}

/**
 * A CALL FOR BEST AND FINAL (2026-12-05). When two or more firms' offers
 * this month meet the seller's word to them (each took the ask), the
 * listing broker does not counter them all a tick up and wait a month to
 * hear again: it tells them there are other offers at the ask and asks for
 * each one's highest and best by the review, the multiple-offer practice of
 * the trade (NAR, "multiple offers": the seller may ask all buyers for their
 * best and final; the terms of the others are not disclosed, SoP 1-15). Each
 * answers with the bid it makes against the room — its sealed bid
 * (propmarket.ts shadedBid, Vickrey 1961), never over its number today
 * (firmW, carried as priv.W) and never under the offer it has standing: the
 * same bid it made a month later before, when the counter a tick over the
 * ask told it it was outbid (firmMove, outbid). The seller then takes the
 * best, at its own price (sellerAnswer). Every firm here has a place for the
 * deal already (its yes, reviewTape A). Not run while your talk is open on
 * the deed: you answer a seller once a month, so the round waits for you
 * (the counters go out and every buyer answers next month, as before).
 * Mutates the firms' standing offers.
 */
function callForBest(s: GameState, rm: TapeRoom): void {
  const t = s.month, li = rm.li;
  const met: { n: Negotiation; o: NegOffer; b: Bid }[] = [];
  for (const b of rm.bids) {
    const n = s.negs?.[negId(li.bbl, firmParty(b.r))];
    if (!n || n.state !== "open" || n.via !== "listing") continue;
    const o = standing(n, "buyer");
    if (!o || o.m !== t) continue;
    const word = Math.min(standing(n, "seller")?.price ?? Infinity, li.ask);
    if (o.price >= word) met.push({ n, o, b });
  }
  if (met.length < 2) return;
  for (const { n, o, b } of met) {
    const W = n.priv?.W ?? 0;
    const px = tickDown(Math.min(Math.max(o.price, b.bid), Math.max(o.price, W)));
    if (px > o.price) n.offers = n.offers.map((x) => (x === o ? { ...o, price: px } : x));
  }
}

/** One firm's place in the room of one listing this month (reviewTape A): its bid, and the reads its move takes. */
interface TapeAsk { rm: TapeRoom; b: Bid; rhoF: number; h: number }

/**
 * WHICH PURSUITS ON THE TAPE EACH FIRM'S TEAM CARRIES THIS MONTH (talkRoom).
 * A firm's places go first to the talks it has off the tape (an owner it
 * called, a quiet sale) and on a listing that has no room this month (one
 * under contract to you, one in its first look): those it is in already.
 * The rest it gives to the listings whose rooms it is in, best first: the
 * seller's word to it (its counter, never over the ask posted to everybody;
 * the ask where it has none) against the firm's walk-away there (firmW, as
 * firmOnListing reads it), as a
 * share of that word, (W - a) / a [D]: the deal nearest its number, and the
 * margin it keeps on it, in the same terms for a small deed and a large one,
 * since a team's place is one deal whatever its size. Ties by deed. Last come
 * its talks on listings whose rooms it is not in this month (no place or no
 * cheque for the deal today): a talk it cannot move on is the first it drops
 * for one it can. A talk it walked past its limit is out for the listing's
 * life and takes no place. Each firm ranks only its own rooms, so the result
 * does not depend on the order of the listings or the firms. Pure: `kept` are
 * the bids it moves on, `dropped` the idle talks it walks from.
 */
function tapePursuits(s: GameState, rooms: Map<string, TapeRoom>, asks: TapeAsk[]): { kept: Set<TapeAsk>; dropped: Set<Negotiation>; forgone: Map<string, number>; order: TapeAsk[] } {
  const present = new Set<string>();
  for (const x of asks) present.add(`${x.b.r.id}|${x.rm.li.bbl}`);
  const held = new Map<string, number>();
  const idle = new Map<string, Negotiation[]>();
  for (const n of Object.values(s.negs ?? {})) {
    if (n.buyer.k !== "firm" || n.state !== "open") continue;
    const id = n.buyer.id;
    if (n.via !== "listing" || !rooms.has(n.bbl)) { held.set(id, (held.get(id) ?? 0) + 1); continue; }
    if (present.has(`${id}|${n.bbl}`)) continue;
    const a = idle.get(id);
    if (a) a.push(n); else idle.set(id, [n]);
  }
  const by = new Map<string, { x: TapeAsk; score: number; surplus: number }[]>();
  for (const x of asks) {
    const li = x.rm.li, r = x.b.r;
    const n = s.negs?.[negId(li.bbl, firmParty(r))];
    const ours = n && n.via === "listing" && n.t0 >= (li.listedM ?? -Infinity) ? n : null;
    if (ours && ours.state === "walked" && ours.why === "past-limit") continue;
    const line = ours && (ours.state === "open" || ours.state === "walked") ? ours : null;
    const W = firmW(x.b);
    const a = Math.min(line ? standing(line, "seller")?.price ?? Infinity : Infinity, li.ask);
    const score = a > 0 ? (W - a) / a : -Infinity;
    const list = by.get(r.id);
    const e = { x, score, surplus: Number.isFinite(a) ? W - a : 0 };
    if (list) list.push(e); else by.set(r.id, [e]);
  }
  const kept = new Set<TapeAsk>(), dropped = new Set<Negotiation>(), forgone = new Map<string, number>();
  const order: TapeAsk[] = [];
  const firms = [...new Set<string>([...by.keys(), ...idle.keys()])].sort();
  const rank = (p: { x: TapeAsk; score: number }, q: { x: TapeAsk; score: number }) => q.score - p.score || (p.x.rm.li.bbl < q.x.rm.li.bbl ? -1 : p.x.rm.li.bbl > q.x.rm.li.bbl ? 1 : 0);
  for (const id of firms) {
    const list = by.get(id) ?? [], still = idle.get(id) ?? [];
    list.sort(rank);
    const r = list.length ? list[0].x.b.r : rivalById(s, id);
    let room = (r ? talkRoom(s, r) : Infinity) - (held.get(id) ?? 0);
    if (room < list.length) {
      // the best pursuit it lets go for want of a place: what a place on its team is worth elsewhere this month
      const first = list[Math.max(0, room)];
      if (first && first.surplus > 0) forgone.set(id, first.surplus);
    }
    for (const e of list) if (room-- > 0) { kept.add(e.x); order.push(e.x); }
    if (room < still.length) {
      // the idle talks it keeps are its best by the same measure, its last
      // walk-away against the seller's word to it (they ranked by deed: a
      // firm dropped whichever its deed number put last, 2026-12-05)
      const idleScore = (n: Negotiation) => {
        const a = standing(n, "seller")?.price ?? rooms.get(n.bbl)?.li.ask ?? 0;
        return a > 0 && n.priv?.W !== undefined ? (n.priv.W - a) / a : -Infinity;
      };
      still.sort((p, q) => idleScore(q) - idleScore(p) || (p.bbl < q.bbl ? -1 : p.bbl > q.bbl ? 1 : 0));
      for (let k = Math.max(0, room); k < still.length; k++) dropped.add(still[k]);
    }
  }
  return { kept, dropped, forgone, order };
}

/**
 * WHAT A PLACE ON THE FIRM'S TEAM IS WORTH ELSEWHERE (2026-12-05): the
 * surplus, $, of the best pursuit on the tape it let go at the last review
 * for want of a place (tapePursuits), while that review is this month's or
 * last month's; undefined when it let none go (a place with no other use).
 * What a stalled talk is weighed against (negotiation.ts buyerAnswer `alt`).
 * Read only.
 */
export function forgoneOf(s: GameState, r: Rival): number | undefined {
  const f = r.forgone;
  return f && s.month - f.m <= 1 && f.v > 0 ? f.v : undefined;
}

/**
 * ONE FIRM IN THE ROOM OF ONE LISTING, its move this month (reviewTape A).
 * Its talk is the one it has on this listing — resumed on the same line if
 * it walked for a pursuit, none at all if it walked past its limit (out for
 * the listing's life) — or a new one opened today at the room's shaded bid
 * (propmarket.ts shadedBid: the opening, design §3.6). Its walk-away is its
 * number and its cheque today: an offer over it is re-traded. Mutates `s`.
 */
function firmOnListing(s: GameState, rm: TapeRoom, b: Bid, rhoF: number, h: number, rivals: number): void {
  const t = s.month, li = rm.li, r = b.r;
  const id = negId(li.bbl, firmParty(r));
  let n = s.negs?.[id];
  // this listing's talk: one opened on it, or an approach carried onto it (its line starts at the listing)
  const ours = n && n.via === "listing" && n.t0 >= (li.listedM ?? -Infinity);
  if (n && ours && n.state === "walked" && n.why === "past-limit") return;
  if (n && ours && n.state === "walked") { n.state = "open"; delete n.why; }
  if (!n || !ours || n.state !== "open") {
    n = {
      id, bbl: li.bbl, via: "listing", buyer: firmParty(r), seller: { k: "holder", id: "owner" },
      openedM: t, t0: t, T: rm.T, clock: li.clock ?? "listing", A0: li.ask, offers: [], state: "open",
      priv: { F: rm.F, L: rm.F, G: rm.F, b0: b.bid },
    };
    if (li.sellerId) n.seller = { k: "firm", id: li.sellerId };
    else if (li.receiverFor) n.seller = { k: "lender", id: li.receiverFor };
    else n.seller = { k: "holder", id: li.holder ?? "owner" };
    (s.negs ??= {})[id] = n;
  }
  n.T = Math.max(n.T, li.expiresM - 1);
  const p = (n.priv ??= { F: rm.F, L: rm.F, G: rm.F });
  const b0 = p.b0 ?? b.bid;
  p.b0 = b0;
  // its walk-away is its number and its cheque today (firmW): an offer it has
  // standing over that is re-traded, not honoured past its own limit (firmMove)
  const W = firmW(b);
  const Tb = chaseEnds(s, r, n.openedM);
  p.W = W; p.Tb = Tb; p.rho = rhoF;
  if (standing(n, "buyer")?.m === t) return;
  // the seller's word to this firm: its counter, never over the ask it posts
  // to everybody — unless that counter is over the ask because another buyer
  // stands over it (sellerWalkAway): then it is outbid, and answers (firmMove)
  const said = standing(n, "seller")?.price;
  const outbid = said !== undefined && said > li.ask;
  const a = outbid ? said : Math.min(said ?? Infinity, li.ask);
  // ITS READ OF THE SELLER'S LINE (negotiation.ts readLine): the seller's own
  // last word to it on the line that runs from the ask it met (A0 at t0) to the
  // seller's public last month; before any word, the street's record of this
  // seller's concessions off that ask (acquire.ts concessionRead), or none
  const sw = standing(n, "seller");
  const cr = concessionRead(s, partyKey(n.seller));
  const line = readLine(n.A0, n.t0, n.T, sw && !outbid ? sw.price : null, sw?.m ?? t, cr.c !== undefined ? n.A0 * Math.exp(-cr.c) : Math.min(a, li.ask));
  const bk = firmBook({ W, rhoF, b0, t0: n.openedM, Tb, T: n.T, h, top: finalOffer(s, n.seller, W, Math.min(a, li.ask)), rivals, final: !!sw?.final, line });
  const mv = firmMove(bk, t, a, standing(n, "buyer")?.price ?? null, n.T, outbid ? { sealed: Math.min(b.bid, W), W } : undefined);
  if (mv.kind === "walk") { endTalk(s, n, "walked", mv.why); return; }
  postStanding(n, { m: t, by: "buyer", price: mv.price }, s);
}

/**
 * THE SELLER'S REVIEW OF ITS LISTING (reviewTape B): every standing offer it
 * holds this month — each firm in talks that made one, and yours if your talk
 * is open and you could post the earnest money on it (strikeDeal: you can
 * only sign what you can put money behind) — weighed at once. Each offer is
 * answered on its buyer's own line (its t0, and its walk-away max(F, O_i)
 * when another's bid has gone over the ask: acquire.ts negotiate), and never
 * over the counter that buyer already holds or the ask posted to everybody.
 * Read only (`out`: buyers already out of this deed this month).
 */
function sellerReview(s: GameState, parcels: ParcelTable, rm: TapeRoom, out: Set<string>): TapeAnswer {
  const t = s.month, li = rm.li, bbl = li.bbl;
  const talks = new Map<string, Negotiation>();
  const raw: { n: Negotiation; price: number; pFail: number }[] = [];
  for (const n of firmTalksOn(s, bbl)) {
    if (out.has(`${(n.buyer as { id: string }).id}|${bbl}`)) continue;
    raw.push({ n, price: standing(n, "buyer")!.price, pFail: pFail(s, partyKey(n.buyer)) });
  }
  const yours = s.negs?.[negId(bbl, { k: "player" })];
  const yb = yours && yours.via === "listing" && yours.state === "open" && s.talks?.[bbl] && !s.talks[bbl].agreed ? standing(yours, "buyer") : null;
  if (yours && yb && !out.has(`player|${bbl}`) && spendable(s, parcels).total >= Math.round(yb.price * DEPOSIT_PCT)) {
    raw.push({ n: yours, price: yb.price, pFail: pFail(s, "player") });
  }
  const L = new Map<string, number>();
  const bids: StandingBid[] = raw.map((x) => {
    let O = 0;
    for (const y of raw) if (y !== x) O = Math.max(O, y.price);
    const Li = sellerWalkAway(rm.F, O > 0 ? O : null);
    L.set(x.n.id, Li);
    talks.set(x.n.id, x.n);
    const said = standing(x.n, "seller")?.price;
    return {
      id: x.n.id, price: x.price, pFail: x.pFail, deposit: Math.round(x.price * DEPOSIT_PCT),
      counter: Math.min(said ?? Infinity, tickUp(Math.max(li.ask, Li))),
      line: { A0: Math.max(x.n.A0, Li), t0: x.n.t0 },
    };
  });
  const book: SellerBook = { A0: li.ask, t0: li.listedM ?? t, T: rm.T, F: rm.F, rho: li.read ?? li.ask };
  const ans = sellerAnswer(book, t, bids);
  for (const [id, n] of talks) if (n.buyer.k === "firm" && n.priv) {
    const Li = L.get(id)!;
    n.priv.F = rm.F; n.priv.L = Li; n.priv.G = sellerTarget(Li, book.rho);
  }
  return { ans, talks, L };
}

/** The room as the street stood this month: each firm in it at its standing offer (the evidence the cap tape keeps). */
function standingRoom(s: GameState, rm: TapeRoom): { bids: Bid[]; n: number; view: DealView | null } {
  const bids: Bid[] = [];
  for (const b of rm.bids) {
    const n = s.negs?.[negId(rm.li.bbl, firmParty(b.r))];
    const o = n && n.state === "open" ? standing(n, "buyer") : null;
    if (o && o.m === s.month) bids.push({ ...b, bid: o.price });
  }
  bids.sort((x, y) => y.bid - x.bid);
  return { bids, n: rm.n, view: rm.view };
}

/** Your standing offer, taken: a contract with earnest money posted today (acquire.ts strikeDeal). Mutates `s`. */
function signPlayer(s: GameState, parcels: ParcelTable, rm: TapeRoom, px: number): boolean {
  const bbl = rm.li.bbl;
  const t0 = s.talks?.[bbl];
  const seller = t0 ? { kind: t0.sellerKind, name: t0.sellerName } : sellerOf(s, parcels, bbl);
  const struck = strikeDeal(s, parcels, bbl, px, seller, rm.rec.address);
  if (struck.err) return false;
  const n = s.negs?.[negId(bbl, { k: "player" })];
  if (n) {
    n.state = "psa";
    n.psa = { price: px, deposit: s.talks?.[bbl]?.deposit ?? 0, signedM: s.month, closeByM: s.talks?.[bbl]?.closeByM ?? s.month + CLOSE_WINDOW_M };
  }
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `${seller.name.charAt(0).toUpperCase()}${seller.name.slice(1)} took your standing offer of ${money(px)} on ${rm.rec.address}. Under contract; fund it.`,
  });
  return true;
}

/** A firm's accept on the tape, closed (rivals.ts rivalBuys), with the record and the news. False when the cheque did not clear. Mutates `s`. */
function closeOnTape(s: GameState, parcels: ParcelTable, rm: TapeRoom, a: Accept): boolean {
  const r = rivalById(s, a.firmId);
  if (!r) return false;
  const { li, rec } = rm;
  const room = standingRoom(s, rm);
  const askCap = rm.view ? impliedCap(s, rec, li.bbl, li.ask, rm.view.cond, rm.view.condIdx, parcels) : null;
  const buyer = rivalBuys(s, parcels, rec, a.price, r);
  if (!buyer) return false;
  if (rm.building) noteRoundClosed(s, li.bbl, room, askCap);
  const won = s.negs?.[negId(li.bbl, firmParty(r))];
  if (won) endTalk(s, won, "closed");
  afterSale(s, parcels, li, rec, buyer, a.price);
  return true;
}

/** After a firm buys a listing: the trade stamped, a receiver's book settled, the other talks over, and the news that is about you. Mutates `s`. */
function afterSale(s: GameState, parcels: ParcelTable, li: Listing, rec: ParcelRecord, buyer: Rival, px: number): void {
  (s.lastTradeM ??= {})[li.bbl] = s.month;
  settleReoSale(s, li, px);
  for (const o of Object.values(s.negs ?? {})) {
    if (o.bbl === li.bbl && o.buyer.k === "firm" && o.state === "open") endTalk(s, o, "sold-elsewhere");
  }
  const talk = s.talks?.[li.bbl];
  if (talk && !talk.agreed) {
    const yours = s.negs?.[negId(li.bbl, { k: "player" })];
    if (yours) yours.state = "sold-elsewhere";
    delete s.talks![li.bbl];
    if (!Object.keys(s.talks!).length) delete s.talks;
    s.beaten = s.beaten ?? [];
    s.beaten.unshift({ bbl: li.bbl, firmId: buyer.id, firm: buyer.name, m: s.month, yours: talk.yourPrice, theirs: px });
    if (s.beaten.length > 24) s.beaten.length = 24;
    const beatBefore = (s.street?.[buyer.id]?.beats ?? 0);
    tie(s, buyer.id).beats++;
    const lastBeat = (s.beaten ?? []).slice(1).find((b) => b.firmId === buyer.id);
    const history = beatBefore > 0 && lastBeat
      ? ` ${["", "", "Second", "Third", "Fourth", "Fifth"][beatBefore + 1] ?? `${beatBefore + 1}th`} time they have outbid you.`
      : "";
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Outbid · ${rec.address} · ${buyer.name} paid ${money(px)} vs your ${money(talk.yourPrice)}.${history}`,
    });
    return;
  }
  // The trade goes on the comps sheet (rivalBuys); the news is for things about you.
  const yoursBlocks = new Set(Object.values(s.holdings).map((h) => resolveRec(parcels, s, h.bbl)?.block));
  const onBlock = yoursBlocks.has(rec.block);
  if (onBlock || s.street?.[buyer.id]) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: onBlock ? `${buyer.name} took ${rec.address} at ${money(px)} — on your block.` : `${buyer.name} took ${rec.address} at ${money(px)}. Prior counterparty.`,
    });
  }
}

// ------------------------------------------------------------------ quiet firm-to-firm sales (PR12c)

/**
 * A FORCED SELLER RINGS ONE BUYER PRIVATELY (step 5 PR12c; rivals.ts, the
 * quiet treaty). The seller is a firm that must sell — a fund at the end of
 * its life, a non-core disposal, money called home — and the buyer the firm
 * whose own number for the deed is highest. They negotiate on the one
 * rulebook:
 *  - the seller's floor F is what the open tape would fetch, max(its reserve,
 *    the second firm's number): it does not sell privately under its outside
 *    option [K: full information, as the route test; step 6.10]; its line
 *    runs from its ask (A0) to max(F, its read of value) by its deadline T
 *    (rivals.ts: the fund's extension, a year for a non-core sale, this
 *    month when the wait is over);
 *  - the buyer's walk-away is its number and its cheque (firmW), its read
 *    the appraisal, its opening the posted-price optimum against the lower of
 *    the ask and that read (PR9 quietOffer), its horizon its planning year
 *    but never past T; nobody else is offered the deed before T, so h = 0 [D].
 * This month: the buyer moves, the seller answers. An accept closes now
 * (rivals.ts rivalBuys, the named buyer). A counter opens the talk, which
 * tickOffTape services monthly beside the approaches. A walk, or a last
 * month with no deal, falls through to the open tape. Mutates `s`.
 */
export function openQuiet(
  s: GameState, parcels: ParcelTable, seller: Rival, rec: ParcelRecord, bbl: string,
  a: { F: number; A0: number; T: number; top: Bid; reason: Listing["reason"]; whyId?: number },
): { kind: "sold"; buyer: Rival; price: number } | { kind: "open" } | { kind: "fell" } {
  const t = s.month, r = a.top.r;
  // its private ask is never under its floor: it does not open privately
  // under what the open tape would fetch (a.F), whatever it would list at
  const A0 = Math.max(a.A0, tickUp(a.F));
  a = { ...a, A0 };
  // each side's own read of what the market pays (plans.ts ownRead), never the appraisal
  const rho = ownReadOf(s, r, rec, bbl, a.A0, gradeOf(s, rec));
  const rhoS = ownReadOf(s, seller, rec, bbl, a.A0, gradeOf(s, rec));
  const W = firmW(a.top);
  if (!(W > 0) || !(rho > 0)) return { kind: "fell" };
  // its read of the seller's floor: the ask less the seller's own concessions on record (step 9.09)
  const cr = concessionRead(s, partyKey(firmParty(seller)));
  const top = readOpening(W, Math.min(a.A0 * Math.exp(-(cr.c ?? 0)), rho), cr.Z);
  const b0 = Math.min(a.A0, top);
  const Tb = Math.min(chaseEnds(s, r, t), a.T);
  const mv = firmMove(firmBook({ W, rhoF: rho, b0, t0: t, Tb, T: a.T, h: 0, top }), t, a.A0, null, a.T);
  if (mv.kind === "walk" || !(mv.price > 0)) return { kind: "fell" };
  const id = negId(bbl, firmParty(r));
  const book: SellerBook = { A0: a.A0, t0: t, T: a.T, F: a.F, rho: rhoS };
  const ans = sellerAnswer(book, t, [{ id, price: mv.price, pFail: pFail(s, partyKey(firmParty(r))), deposit: Math.round(mv.price * DEPOSIT_PCT) }]);
  const m = ans.moves[0];
  if (m?.kind === "accept") {
    const buyer = rivalBuys(s, parcels, rec, m.price, r, undefined, true);
    return buyer ? { kind: "sold", buyer, price: m.price } : { kind: "fell" };
  }
  if (!m) return { kind: "fell" };
  const L = sellerWalkAway(a.F, null);
  const n: Negotiation = {
    id, bbl, via: "quiet", buyer: firmParty(r), seller: firmParty(seller),
    openedM: t, t0: t, T: a.T, clock: "fund", A0: a.A0,
    offers: [{ m: t, by: "buyer", price: mv.price }, { m: t, by: "seller", price: m.price, ...(m.final ? { final: true as const } : {}) }],
    state: "open",
    priv: { F: a.F, L, G: sellerTarget(L, rhoS), W, Tb, rho: Math.round(rho), b0 },
    exit: { reason: a.reason, ...(a.whyId !== undefined ? { whyId: a.whyId } : {}) },
  };
  (s.negs ??= {})[id] = n;
  return { kind: "open" };
}

/** A quiet talk that ended without a sale: the deed goes to the open tape (rivals.ts listForcedExit). Mutates `s`. */
function quietFallsThrough(s: GameState, parcels: ParcelTable, n: Negotiation): void {
  const seller = n.seller.k === "firm" ? rivalById(s, n.seller.id) : undefined;
  const rec = resolveRec(parcels, s, n.bbl);
  if (!seller || !rec || seller.failedM !== undefined) return;
  listForcedExit(s, parcels, seller, rec, n.bbl, n.exit?.reason ?? "fund-life", n.exit?.whyId, false);
}

/**
 * ONE MONTH OF A QUIET TALK (tickOffTape). It ends if the seller no longer
 * holds the deed (it sold, or failed) or the buyer has gone; past the
 * seller's deadline it expires and the deed lists. The buyer moves on its
 * line (re-underwriting every month; an offer standing over today's number
 * is re-traded); the seller answers on its line. An
 * accept goes to the month's settle. Mutates `s`.
 */
function serviceQuiet(s: GameState, parcels: ParcelTable, n: Negotiation): Accept | null {
  const t = s.month, bbl = n.bbl;
  const seller = n.seller.k === "firm" ? rivalById(s, n.seller.id) : undefined;
  if (!seller || seller.failedM !== undefined || ownerOf(s, bbl) !== seller || s.listings.some((l) => l.bbl === bbl)) { endTalk(s, n, "expired", "situation"); return null; }
  const r = rivalById(s, (n.buyer as { id: string }).id);
  const rec = resolveRec(parcels, s, bbl);
  if (!r || r.failedM !== undefined || !rec || !n.priv) { endTalk(s, n, "expired", "situation"); quietFallsThrough(s, parcels, n); return null; }
  if (t > n.T) { endTalk(s, n, "expired"); quietFallsThrough(s, parcels, n); return null; }
  // no place this month: no offer this month, the talk stands to the seller's deadline (serviceApproach)
  if (dealRoom(s, r, bbl) <= 0) return null;
  const p = n.priv, b0 = p.b0 ?? 0;
  const a = standing(n, "seller")?.price ?? n.A0;
  const sb = standing(n, "buyer")?.price ?? null;
  // HONEST LIMITS: its number and cheque re-read every month (serviceApproach)
  p.W = walkToday(s, parcels, r, rec, bbl, limitToday(s, parcels, r, rec), a);
  // its final offer against its read of the seller's floor, as it opened (openQuiet), off the seller's word today
  const cr = concessionRead(s, partyKey(n.seller));
  const top = p.W > 0 ? readOpening(p.W, Math.min(a * Math.exp(-(cr.c ?? 0)), p.rho ?? a), cr.Z) : p.W;
  const mv = firmMove(firmBook({ W: p.W, rhoF: p.rho ?? 0, b0, t0: n.t0, Tb: p.Tb ?? t, T: n.T, h: 0, top }), t, a, sb, n.T);
  if (!(p.W > 0) || (mv.kind === "offer" && !(mv.price > 0))) { endTalk(s, n, "walked", "past-limit"); quietFallsThrough(s, parcels, n); return null; }
  if (mv.kind === "walk") { endTalk(s, n, "walked", mv.why); quietFallsThrough(s, parcels, n); return null; }
  postStanding(n, { m: t, by: "buyer", price: mv.price }, s);
  const price = standing(n, "buyer")!.price;
  // the seller's own read (openQuiet stored its target G = max(L, its read); p.rho is the buyer's)
  const book: SellerBook = { A0: n.A0, t0: n.t0, T: n.T, F: p.F, rho: p.G > 0 ? p.G : p.rho ?? n.A0 };
  const ans = sellerAnswer(book, t, [{ id: n.id, price, pFail: pFail(s, partyKey(n.buyer)), deposit: Math.round(price * DEPOSIT_PCT), counter: standing(n, "seller")?.price ?? null }]);
  const m = ans.moves[0];
  if (m?.kind === "accept") {
    const v = chequeView(s, rec, bbl, m.price);
    return { firmId: r.id, key: bbl, price: m.price, surplus: (p.W ?? m.price) - m.price, equity: v ? equityNeed(s, v, r, m.price) : m.price };
  }
  if (m?.kind === "counter") { postStanding(n, { m: t, by: "seller", price: m.price, ...(m.final ? { final: true as const } : {}) }); return null; }
  // its last month and no deal: it lists
  endTalk(s, n, "expired");
  quietFallsThrough(s, parcels, n);
  return null;
}

/** Close a settled quiet sale (rivals.ts rivalBuys, the named buyer). Mutates `s`. */
function closeQuiet(s: GameState, parcels: ParcelTable, a: Accept): boolean {
  const n = s.negs?.[negId(a.key, { k: "firm", id: a.firmId })];
  const r = rivalById(s, a.firmId);
  const rec = resolveRec(parcels, s, a.key);
  const seller = n && n.seller.k === "firm" ? rivalById(s, n.seller.id) : undefined;
  if (!n || !r || !rec || !seller) return false;
  const buyer = rivalBuys(s, parcels, rec, a.price, r, undefined, true);
  if (!buyer) return false;
  endTalk(s, n, "closed");
  quietSoldNews(s, parcels, seller, rec, buyer);
  return true;
}
