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
// PR12a: a firm and a private holder who has not listed (an approach). The
// tape (12b) and quiet firm-to-firm sales (12c) follow on the same pieces.

import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Negotiation, NegOffer, PartyRef, Rival } from "./types";
import { mindOf } from "./firmMind";
import { marketAppraisal, resolveRec } from "./value";
import {
  bidAt, buyerAnswer, negId, ownerAnswer, partyKey, postedOpening, standing, tapeHazard, tickDown,
  type BuyerBook, type OwnerBid,
} from "./negotiation";
import { affordable, dealView, equityNeed, equityRoom, type DealView } from "./propmarket";
import { dealLtvCap, dealRoom, firmMaxPrice, gradeOf, rivalBuys } from "./rivals";
import { ownerAnswersCall, OWNER_ROOM } from "./actions";
import { approachLive, CLOSE_WINDOW_M, DEPOSIT_PCT, pFail } from "./acquire";
import { holderOf } from "./owners";
import { ownerFirm } from "./firms";
import { deskCalls, type DeskCall } from "./offmarket";
import { streetRefiProceeds } from "./debt";
import { money } from "./money";

// ------------------------------------------------------------------ the firm's horizon and the tape's pace

/**
 * HOW LONG A FIRM CHASES ONE DEAL — its private horizon Tb (the competitor
 * rebuild, step 5 §3.6). A closed-end fund buys only until its investment
 * period ends (firmMind Horizon investEndM); and every firm plans its buying
 * by the year — its acquisitions team is held to a year's count of deals
 * (rivals.ts dealsPerYear) — so a deal it has chased for a year from its
 * first number is replanned against the next year's tape [D: the period of
 * that count]. Private: the fund's end is not on its card, only its LP vote.
 */
export const CHASE_M = 12;
export function chaseEnds(s: GameState, r: Rival, t0: number): number {
  const hz = mindOf(s, r).horizon;
  const year = t0 + CHASE_M;
  return hz.kind === "closed_end" ? Math.max(t0, Math.min(year, hz.investEndM)) : year;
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
export function firmBook(a: { W: number; rhoF: number; b0: number; t0: number; Tb: number; T: number; h: number }): BuyerBook {
  return { W: a.W, rhoF: a.rhoF, b0: a.b0, t0: a.t0, Tb: Math.min(a.Tb, a.T), h: a.h };
}

export type FirmMove = { kind: "offer"; price: number; accept: boolean } | { kind: "walk"; why: "past-limit" };

/**
 * THE FIRM'S MOVE IN MONTH t against the seller's standing ask `a` (null: an
 * owner taking offers, with no ask). With no ask it offers its opening in
 * its first month and its line's next point after (bidAt t+1, as a counter
 * is). Against an ask it answers on buyerAnswer: it takes the ask, or
 * counters on its line. Bids never fall: a counter is never under the offer
 * it already has standing. Past its limit at its horizon it walks — unless
 * this is the seller's last month, where walking would only withdraw an
 * offer the seller may still take at max(F, O): it stands at its line's top.
 */
export function firmMove(bk: BuyerBook, t: number, a: number | null, standingBid: number | null, T: number): FirmMove {
  const floor = standingBid ?? 0;
  if (a === null) {
    const px = t <= bk.t0 ? bidAt(bk, t) : Math.max(floor, bidAt(bk, t + 1));
    return { kind: "offer", price: px, accept: false };
  }
  const mv = buyerAnswer(bk, t, a);
  if (mv.kind === "accept") return { kind: "offer", price: a, accept: true };
  if (mv.kind === "counter") return { kind: "offer", price: Math.max(floor, mv.price), accept: false };
  if (t >= T) return { kind: "offer", price: Math.max(floor, tickDown(Math.min(bk.W, bk.rhoF))), accept: false };
  return { kind: "walk", why: "past-limit" };
}

// ------------------------------------------------------------------ offers and settling

/**
 * A SIDE'S STANDING OFFER IN A FIRM'S TALK: it replaces that side's last one
 * (§39: a counter withdraws the earlier offer, so a firm's talk keeps one
 * offer a side). One per side per month, as postOffer. Mutates `n`.
 */
export function postStanding(n: Negotiation, o: NegOffer): boolean {
  if (n.state !== "open" || !(o.price > 0) || !Number.isFinite(o.price)) return false;
  const last = standing(n, o.by);
  if (last && last.m === o.m) return false;
  n.offers = [...n.offers.filter((x) => x.by !== o.by), o];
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

/** A firm's talks that are over are let go; an approach ends with its talk (its door is on the firm). Mutates `s`. */
export function pruneFirmNegs(s: GameState): void {
  if (!s.negs) return;
  for (const [id, n] of Object.entries(s.negs)) {
    if (n.buyer.k !== "firm" || n.state === "open") continue;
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

/** W today: the firm's limit on the deed (firmMaxPrice, as its desk read it) and what it can fund at it (affordable). */
function walkToday(s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord, bbl: string, max: number, ref: number): number {
  const v = chequeView(s, rec, bbl, ref);
  const afford = v ? affordable(s, parcels, r, v as DealView, { ltvCap: dealLtvCap(r) }) : 0;
  return firmW({ max, afford });
}

// ------------------------------------------------------------------ approaches: a firm and an owner who has not listed

const firmParty = (r: Rival): PartyRef => ({ k: "firm", id: r.id });
const rivalById = (s: GameState, id: string): Rival | undefined => (s.rivals ?? []).find((x) => x.id === id);
/** The month the owner's standing number was named: the window runs from it (acquire.ts approachLive). */
const askM = (n: Negotiation): number => standing(n, "seller")?.m ?? n.openedM;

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
  const W = walkToday(s, parcels, r, rec, bbl, max, ans.value);
  const rhoF = marketAppraisal(s, rec, bbl, gradeOf(s, rec), parcels);
  if (!(W > 0) || !(rhoF > 0)) { door(); return; }
  const ask = ans.ask ?? null;
  const Tb = Math.min(chaseEnds(s, r, t), t + CLOSE_WINDOW_M - 1);
  const Rhat = ask !== null ? Math.min(rhoF, ask / (1 + OWNER_ROOM)) : rhoF;
  const open = postedOpening(W, Rhat);
  const b0 = ask !== null ? Math.min(ask, open) : open;
  if (!(b0 > 0)) { door(); return; }
  const mv = firmMove(firmBook({ W, rhoF, b0, t0: t, Tb, T: Infinity, h: 0 }), t, ask, null, Infinity);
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

/** End a firm's talk. Mutates `n` (and the firm's door, when it is the firm that leaves or the number lapses). */
function endTalk(s: GameState, n: Negotiation, state: Negotiation["state"], why?: Negotiation["why"], door?: boolean): void {
  n.state = state;
  if (why) n.why = why;
  else delete n.why;
  if (door) {
    const r = rivalById(s, (n.buyer as { id: string }).id);
    if (r) (r.doors ??= {})[n.bbl] = chaseEnds(s, r, n.openedM);
  }
}

/**
 * ONE MONTH OF AN OPEN APPROACH, the firm's side. The talk ends when the
 * deed lists (its seller's situation; 12b carries it onto the tape), when it
 * changes hands or its holder's estate opens, or when the owner's number
 * lapses (CLOSE_WINDOW_M from the month it was named). Otherwise the firm
 * moves on its line, re-underwriting (its limit and cheque today, never
 * under its opening) only when it would accept or has reached its horizon.
 * A firm whose team has no place left for it walks for the pursuits that
 * took them. Mutates `s`.
 */
function serviceApproach(s: GameState, parcels: ParcelTable, n: Negotiation): void {
  const t = s.month, bbl = n.bbl;
  const r = rivalById(s, (n.buyer as { id: string }).id);
  if (!r || r.failedM !== undefined || !n.priv) { delete s.negs![n.id]; return; }
  if (s.listings.some((l) => l.bbl === bbl)) { endTalk(s, n, "expired", "situation"); return; }
  const held = holderOf(s, parcels, bbl);
  if (ownerFirm(s, bbl) !== null || !held || held.id !== (n.seller as { id: string }).id) { endTalk(s, n, "sold-elsewhere"); return; }
  if ((s.holderExit?.[held.id] ?? -Infinity) >= n.openedM) { endTalk(s, n, "expired", "situation"); return; }
  if (t > askM(n) + CLOSE_WINDOW_M - 1) { endTalk(s, n, "expired", undefined, true); return; }
  if (dealRoom(s, r, bbl) <= 0) { endTalk(s, n, "walked", "pursuit", true); return; }
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) { endTalk(s, n, "expired", "situation"); return; }
  const p = n.priv, b0 = p.b0 ?? 0;
  const a = standing(n, "seller")?.price ?? null;
  const sb = standing(n, "buyer")?.price ?? null;
  let bk = firmBook({ W: p.W ?? 0, rhoF: p.rho ?? 0, b0, t0: n.t0, Tb: p.Tb ?? t, T: n.T, h: 0 });
  let mv = firmMove(bk, t, a, sb, n.T);
  if ((mv.kind === "offer" && mv.accept) || t >= bk.Tb) {
    // PR9's convention: W today, never under the number it opened with
    const W2 = Math.max(walkToday(s, parcels, r, rec, bbl, firmMaxPrice(s, r, rec, parcels), a ?? sb ?? b0), b0);
    p.W = W2;
    bk = { ...bk, W: W2 };
    mv = firmMove(bk, t, a, sb, n.T);
  }
  if (mv.kind === "walk") { endTalk(s, n, "walked", "past-limit", true); return; }
  postStanding(n, { m: t, by: "buyer", price: mv.price });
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
  // 2. the new calls
  for (const c of deskCalls(s, parcels)) openApproach(s, parcels, adjacency, c);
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
    return { firmId: r.id, key: bbl, price: m.price, surplus: (n.priv?.W ?? m.price) - m.price, equity: v ? equityNeed(v, r, m.price) : m.price };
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
  let pending: Accept[] = [];
  for (const bbl of deeds) { const a = acceptOf(bbl); if (a) pending.push(a); }
  const sold = new Set<string>();
  const walked: Accept[] = [];
  for (let pass = 0; pending.length && pass < 1_000; pass++) {
    const st = settle(pending, capsFor(), rerun);
    walked.push(...st.dropped);
    pending = [];
    for (const a of st.kept) {
      if (closeApproach(s, parcels, a)) { sold.add(a.key); continue; }
      out.add(`${a.firmId}|${a.key}`);
      const again = acceptOf(a.key);
      if (again) pending.push(again);
    }
  }
  // a firm that let a deed go for a pursuit with more surplus walks from it
  for (const d of walked) {
    const n = s.negs?.[negId(d.key, { k: "firm", id: d.firmId })];
    if (n && n.state === "open") endTalk(s, n, "walked", "pursuit", true);
  }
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
