// THE PRIVATE OWNERS' MORTGAGES, LOAN BY LOAN (2026-10-28).
//
// Most of the buildings on the map belong to the deed register (owners.ts):
// families, partnerships, estates, institutions, builders who kept a few.
// The desks have always lent to them — that is most of a real town's
// commercial mortgage book — but here it was an ANONYMOUS book in lenders.ts:
// a balance that grew with the bank's appetite and a delinquency rate drawn
// from the city's vacancy plus noise. So a bank's losses were a formula, and
// not one of them could be traced to anybody.
//
// Now each of those mortgages is a loan on the record, to a named holder,
// against a named building:
//
//   THE OPENING BOOK is seeded from the holders' own deeds: each note is
//   derived from the holder's leverage target and the deed's basis month
//   (openingNote, step 8 8.22): bought at the target, rolled at each term,
//   re-levered when leverage paid, amortised since. The desk on each note is the
//   cheapest sheet in town that would write it today, filled in the
//   proportions the market's shape implies (lenders.ts bookShareOf) — a
//   seasoned book is spread across the desks, not piled on the cheapest one.
//
//   THE PAYMENT is made or missed out of the holder's own money. Every
//   quarter the register's buildings are read — what each earns after tax
//   (the street rolls decide how full it is), and what the holder's whole
//   book pays before debt once leasing, the capital plan and the overhead
//   are out (ownership.ts holderCfads). Every month the holder's account
//   takes that and pays its debt service; when the account runs dry the
//   holder stops feeding the buildings that carry themselves least, the way
//   the street's firms do (rivalDebt.markPayments). A missed payment is a
//   default the month it is missed — the rule every named loan is counted
//   under — and unpaid interest is added to what is owed.
//
//   THE BALLOON is refinanced at the best quote the holder can get
//   (rivalDebt.deskQuotes — the borrower shops, it does not ring the desk it
//   had). Short of a takeout the holder pays the gap if it can, the desk
//   extends a loan whose building still covers its coupon, and otherwise the
//   balloon is a default.
//
//   FORECLOSURE runs on the player's calendar — NOTICE_M to cure, FORECLOSE_M
//   once filed (workout.ts) — and ends with the desk selling the building at
//   what it will fetch (reoAsk). What it will not fetch is that desk's
//   charge-off, booked against the holder by name.
//
//   A CHANGE OF HANDS retires the old loan out of the sale (a short sale is a
//   loss) and the new owner finances its purchase at its own leverage target,
//   never over what the desk writes (step 8 8.15), at the best quote.
//
// Nothing here draws on the RNG stream: every choice is a hash of the deed
// or a quote, so adding a loan cannot re-roll anybody's century.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { CityLoan, GameState, Rival, StreetLoan } from "./types";
import { mleg, moneyProbe, rk } from "./types";
import { resolveRec, assetValue, noiAfterTaxYr } from "./value";
import { gradeOf, streetSaleCost, REFI_LEAD_M } from "./rivals";
import { holderOf, register } from "./owners";
import { holderSaleTax, holderView, revealPremium } from "./holderFloor";
import { ownerFirm } from "./firms";
import { isCivicLand } from "./demand";
import type { Holder } from "./owners";
import { holderCfads, deedUpkeep, HOLDER_AMORT_M } from "./ownership";
import type { DeedUpkeep } from "./ownership";
import { datedNeeds, holderMind, estateDeathM, holderBasisMonth } from "./holderLife";
import { deskQuotes, loanBookTouched, noteCompetition, shopLoan, syncDebt, streetLoanCost } from "./rivalDebt";
import { bridgeDesk, matchedRate, productById, nameLimit, productSpread, streetPrepayPenalty, noteLoanClosed, noteShutOut, noteLoanDefault, noteResolved, DEFAULT_DPD_M } from "./debt";
import { chargeLenderLoss, reoAsk, bookShareOf, targetCapital, deskPxOf, parentOf } from "./lenders";
import { cityLoanBook, deskTotals } from "./loanbook";
import { NOTICE_M, FORECLOSE_M } from "./workout";
import { forcedSaleAsk, dealView } from "./propmarket";
import { defaultFloor, reoReserve } from "./holderFloor";
import { shortIndexOf } from "./market";
import { money } from "./money";
import { bankRatePct, liveSpread } from "./pricing";
import { why } from "./why";

const usdK = (n: number) => `$${Math.round(n / 1000).toLocaleString("en-US")}k`;

/** Balance left after `k` months of a `n`-month schedule at `ratePct`. */
function amortised(principal: number, ratePct: number, n: number, k: number): number {
  const i = ratePct / 100 / 12;
  if (k <= 0) return principal;
  if (i <= 0) return principal * Math.max(0, 1 - k / n);
  const g = Math.pow(1 + i, n);
  return Math.max(0, principal * (g - Math.pow(1 + i, k)) / (g - 1));
}

/** One month's debt service on a loan: interest, and principal once its interest-only period has run. */
export function streetDebtService(s: GameState, x: StreetLoan): { interest: number; amort: number } {
  const p = productById(x.product);
  const interest = x.balance * x.ratePct / 100 / 12;
  const io = (p?.ioM ?? 0) > 0 && s.month < x.originM + (p?.ioM ?? 0);
  if (io) return { interest, amort: 0 };
  const n = Math.max(12, Math.round((p?.amortYears ?? HOLDER_AMORT_M / 12) * 12));
  const into = Math.max(0, s.month - x.originM - (p?.ioM ?? 0));
  const left = Math.max(1, n - into);
  const i = x.ratePct / 100 / 12;
  const pmt = i > 0 ? x.balance * i / (1 - Math.pow(1 + i, -left)) : x.balance / left;
  return { interest, amort: Math.max(0, Math.min(x.balance, pmt - interest)) };
}

/**
 * CAN THIS DESK CARRY ANOTHER `amount` TO THIS HOLDER — the two limits every
 * desk lends under, the same two `rivalDebt.deskRoom` applies to the firms:
 * one borrower's share of its book (singleNameCap) and the book its capital
 * carries at its own target. Measured the first time, a private owner's new
 * mortgage went to the cheapest desk whatever it held: a community bank with
 * $0.8M of capital wrote one estate a $7.1M loan, and the estate's default
 * closed it (seed 73303, year 21). `extra` is what the desk has already
 * written this month, which its book does not show yet.
 */
/**
 * `from` plus what this desk has lent this holder on the street register, in
 * the register's order (the same sum, to the bit, as walking
 * Object.values: SPEED 2026-12-07, without copying the register each ask).
 */
function holderExposure(s: GameState, lender: string, holderId: string, from: number): number {
  let exposure = from;
  const L = s.streetLoans;
  if (L) for (const k in L) {
    const x = L[k];
    if (x.lender === lender && x.holderId === holderId) exposure += x.balance * (x.share ?? 1);
  }
  return exposure;
}

/**
 * What every desk has lent this holder on the street register, by desk: one
 * walk for a shop that asks each desk's room for the same holder while the
 * register stands still. Each desk's sum starts at 0 and adds in the
 * register's order, the same arithmetic, to the bit, as holderExposure from 0
 * (SPEED 2026-12-07: maturityReviews and rollBalloon walked the whole
 * register once per quote).
 */
function holderExposures(s: GameState, holderId: string): Map<string, number> {
  const out = new Map<string, number>();
  const L = s.streetLoans;
  if (L) for (const k in L) {
    const x = L[k];
    if (x.holderId === holderId) out.set(x.lender, (out.get(x.lender) ?? 0) + x.balance * (x.share ?? 1));
  }
  return out;
}

/** The room a desk has for one more loan to this holder: the lesser of its single-name and capital limits. */
export function roomOf(s: GameState, lender: string, holderId: string, replacing = 0, held?: Map<string, number>): number {
  const l = (s.lenders ?? []).find((x) => x.name === lender);
  if (!l || l.failedM !== undefined) return 0;
  const book = Math.max(0, l.book) - replacing;
  // (`held` only stands in for a sum from 0: with `replacing` the walk starts at -replacing)
  const exposure = held && replacing === 0 ? held.get(lender) ?? 0 : holderExposure(s, lender, holderId, -replacing);
  const nameRoom = nameLimit(l, book) - exposure;
  return Math.min(nameRoom, l.capital / Math.max(0.01, targetCapital(l.name)) - book);
}

export function deskHasRoom(s: GameState, lender: string, holderId: string, amount: number, extra: Map<string, number>, replacing = 0, held?: Map<string, number>): boolean {
  const l = (s.lenders ?? []).find((x) => x.name === lender);
  if (!l || l.failedM !== undefined) return false;
  const book = Math.max(0, l.book) + (extra.get(lender) ?? 0) - replacing;
  const exposure = (held ? held.get(lender) ?? 0 : holderExposure(s, lender, holderId, 0)) - replacing;
  const nameRoom = nameLimit(l, book) - exposure;
  const capRoom = l.capital / Math.max(0.01, targetCapital(l.name)) - book;
  return Math.min(nameRoom, capRoom) >= amount;
}

type Deed = { bbl: string; h: Holder; v: number; noi: number; dirt: boolean; klass: string; condition?: string; up?: DeedUpkeep };

/** Write a loan at the best quote this building can get today. Null if no desk will lend on it. */
export function writeLoan(
  s: GameState, d: Deed, amount: number, into: number, pick?: (q: ReturnType<typeof deskQuotes>[number]) => boolean, strict = false,
): StreetLoan | null {
  // the one shop (rivalDebt.ts shopLoan): every open sheet, each desk's room
  // for this owner read for the record of the contest; the owner's choice
  // below is its own
  let held: Map<string, number> | undefined;
  const qs = shopLoan(s, { value: d.v, noiYr: d.noi, amount, klass: d.klass, condition: d.condition, room: (lender) => roomOf(s, lender, d.h.id, 0, held ??= holderExposures(s, d.h.id)) }).offers;
  if (!qs.length) return null;
  // the cheapest that will write the amount (and has room for it)
  let q = qs.find((c) => c.principal >= amount * 0.98 && (!pick || pick(c)))
    ?? qs.find((c) => !pick || pick(c))
    ?? (strict ? undefined : qs[0]);
  if (!q) return null;
  // never over what the desk writes on the building [D]
  amount = Math.min(amount, q.principal);
  // ...held to the runner-up's term sheet (debt.ts matchedRate, plan step 4)
  q = { ...q, ratePct: matchedRate(s, q, qs, amount, d.v, d.klass === "land" ? undefined : d.klass) };
  noteCompetition(s, q, qs, amount, d.v, d.klass === "land" ? undefined : d.klass);
  const p = productById(q.product);
  const termM = q.termM;
  const k = into % Math.max(1, termM);
  const n = Math.max(12, (p?.amortYears ?? 25) * 12);
  const balance = Math.round(amortised(amount, q.ratePct, n, Math.max(0, k - (p?.ioM ?? 0))));
  const loan: StreetLoan = {
    bbl: d.bbl, lender: q.lender, holderId: d.h.id, holder: d.h.name, balance,
    ratePct: q.ratePct, product: q.product, originM: s.month - k, maturityM: s.month - k + termM,
    klass: d.klass, status: "current", arrearsMs: 0, noiYr: Math.round(d.noi), value: Math.round(d.v),
  };
  if (p?.floating) loan.spread = +(q.ratePct - shortIndexOf(s.econ)).toFixed(2);
  return loan;
}

/**
 * THE ADVANCE A PRIVATE BUYER TAKES ON A PURCHASE (step 8 8.15, design D15):
 * its kind of money's leverage target, ltvTarget_h (holderLife.ts holderMind,
 * founded inside its firmMind CAPITAL row) [D] — the same target the firms
 * finance a purchase to (rivals.ts ltvAim), one rulebook. It replaced
 * HOLDER_ADVANCE's kind ltv and the clear-odds hash; the opening book reads
 * it too (openingNote, 8.22). A lender's book carries no mortgage (it IS the
 * mortgage); dirt is held to the land advance.
 */
function buyerAdvance(s: GameState, h: Holder, dirt: boolean): number {
  if (h.kind === "lender") return 0;
  const aim = holderMind(s, h).ltvTarget;
  return dirt ? Math.min(aim, LAND_ADVANCE) : aim;
}
/** The most a lender advances on a vacant lot. [S~ land loans 25-35% LTV, lender term sheets] */
const LAND_ADVANCE = 0.35;

/**
 * THE NOTE A PRIVATE DEED CARRIES ON THE FIRST DAY (step 8 8.22, design D22),
 * derived from the holder's own leverage and the deed's history [D]:
 *  - ON ITS BASIS MONTH (holderLife.ts holderBasisMonth) the holder financed
 *    it as a buyer on this street does: min(ltvTarget_h x V, the desk's
 *    principal) (buyerAdvance, 8.15);
 *  - THE PAPER ROLLED at each of the desk's terms since. At each roll the
 *    note was renewed at its balance, on the original schedule, or
 *    re-levered to the target when leverage paid for the table, the rule a
 *    holder renews under now (cashOutAtRenewal, 8.13: the building yields
 *    over the coupon, and the spread over the term covers the cost). An
 *    estate in administration does not re-lever.
 *  - TODAY it is `into` months into the term it was last written on.
 * Clear when the purchase note has amortised away (held a schedule or more
 * without re-levering), or the target is nil. The town's history before the
 * game has no rate or value series, so each roll is read at today's quote
 * and today's value [K: the only series there is]. Null when clear. No RNG.
 */
export function openingNote(
  s: GameState, h: Holder, d: { bbl: string; v: number; noi: number; dirt: boolean; klass: string; condition?: string },
): { amount: number; into: number } | null {
  const aim = buyerAdvance(s, h, d.dirt);
  if (!(aim > 0) || !(d.v > 0)) return null;
  const q = deskQuotes(s, d.v, d.noi, { klass: d.klass, condition: d.condition })[0];
  if (!q) return null;
  const p = productById(q.product);
  const n = Math.max(12, (p?.amortYears ?? 25) * 12);
  const termM = Math.max(1, q.termM);
  const age = Math.max(0, s.month - holderBasisMonth(s, h, d.bbl));
  const into = age % termM;
  const rolledAt = age - into;
  const first = Math.min(aim * d.v, q.principal);
  // what the purchase note had come to at the last roll, never re-levered
  const rolled = rolledAt > 0 ? amortised(first, q.ratePct, n, rolledAt) : first;
  let amount = rolled;
  const take = first - rolled;
  if (rolledAt > 0 && take > 0 && !d.dirt && estateDeathM(s, h) === undefined) {
    const spread = d.noi / d.v - q.ratePct / 100;
    const cost = streetLoanCost({ product: q.product } as CityLoan, take, first);
    if (spread > 0 && spread * take * termM / 12 > cost) amount = first;
  }
  amount = Math.round(amount);
  return amount >= 1 ? { amount, into } : null;
}

/**
 * The buyer's note: down the quotes from the cheapest, each desk writes
 * min(want, its own principal on the building) when it has the room for it
 * [D]. Null when no desk will.
 */
export function buyerLoan(s: GameState, d: Deed, want: number, extra: Map<string, number>): StreetLoan | null {
  // THE FIRMS' RULE (rivalDebt.ts pickDesk, BANKING_COMPETITION_PLAN.md step
  // 5): the cheapest desk that writes the whole note and has room for it;
  // when none does, the biggest cheque a desk with room will write. It took
  // the cheapest desk that would write anything, so a buyer wanting $10M took
  // $6M at 6.40% over $10M at 6.45% and filled the rest with equity.
  const shop = shopLoan(s, { value: d.v, noiYr: d.noi, amount: want, klass: d.klass, condition: d.condition });
  const fits = (q: (typeof shop.offers)[number]) => { const amt = Math.min(want, q.principal); return amt > 0 && deskHasRoom(s, q.lender, d.h.id, amt, extra) ? amt : 0; };
  const full = shop.offers.find((q) => q.principal >= want * 0.98 && fits(q) > 0);
  const q = full ?? [...shop.offers].sort((a, b) => fits(b) - fits(a))[0];
  const amt = q ? fits(q) : 0;
  if (!q || !(amt > 0)) return null;
  return writeLoan(s, d, amt, 0, (c) => c.product === q.product && c.lender === q.lender, true);
}

/**
 * The seller's broker, legal and transfer tax on a private sale: what every
 * seller on the street pays (rivals.ts streetSaleCost), the same the
 * holder's floor nets (holderFloor.ts). It was its own 3% [S~], a second
 * number for the same cost (step 5).
 */

/**
 * THE CLOSING, ON THE SELLER'S SIDE (2026-11-30). A private owner that sells
 * is paid the price into its own account (s.holderCash); its broker and
 * closing costs come out of it, then its mortgage is paid off to the desk at
 * the table, and what is left is the owner's. A sale short of the note is a
 * short sale: the desk takes what the sale nets and charges off the rest.
 *
 * Before this the buyer paid a counterparty off the books ("x:owner": $511M
 * on seed 11 over ten years, test/money-audit.mjs), the owner's account was
 * never credited, and its mortgage was deleted at the deed's appraisal with
 * nobody paying it.
 */
function ownerCloses(
  s: GameState, parcels: ParcelTable, sellerId: string, x: StreetLoan | undefined, bbl: string, price: number, buyer: string,
  lent?: { cp: string; amt: number },
): void {
  const cash = (s.holderCash ??= {});
  const k = `holder:${sellerId}`;
  const px = Math.max(0, Math.round(price));
  const costs = streetSaleCost(px, s);
  // THE GAINS TAX, PAID AT THE CLOSING (step 5 PR11; holderFloor.ts
  // holderSaleTax): the tax the holder's floor priced the sale on — its
  // status, its basis (an estate's stepped up), the year's rates — or none
  // where its floor goes through an exchange (§1031). It was never charged:
  // a private owner kept the whole gain while every firm and the player paid.
  const h = register(s, parcels).find((c) => c.id === sellerId);
  const rec = h ? resolveRec(parcels, s, bbl) : null;
  const tax = h && rec ? holderSaleTax(s, parcels, h, rec, bbl, px).tax : 0;
  let payoff = 0, penalty = 0;
  if (x) {
    payoff = Math.min(x.balance, px - costs);
    // THE PREPAYMENT PENALTY (step 8 8.14): a note paid off inside its
    // product's window pays its terms to the desk at the table, out of what
    // the sale nets after the note [S: the product's terms; debt.ts].
    if (payoff >= x.balance) penalty = Math.min(streetPrepayPenalty(x, s.month, s.econ), Math.max(0, px - costs - payoff));
    if (payoff < x.balance) {
      chargeLenderLoss(s, x.lender, Math.round((x.balance - payoff) * (x.share ?? 1)), {
        borrower: x.holder, id: "h:" + x.holderId, bbl: x.bbl, cls: x.klass === "land" ? "land" : "income", how: "short sale",
      });
      mleg(s, k, "debt", -(x.balance - payoff), "shortSale", `bank:${x.lender}`);
      // a sale the desk took a loss on is a default in the town's book (step 9.08b)
      noteResolved(s, undefined, x, x.balance * (x.share ?? 1), Math.round((x.balance - payoff) * (x.share ?? 1)));
    } else if (x.dflt) {
      noteResolved(s, undefined, x, x.balance * (x.share ?? 1), 0, true);   // a default the sale paid in full
    }
    delete s.streetLoans![x.bbl];
  }
  cash[sellerId] = Math.round((cash[sellerId] ?? 0) + px - costs - payoff - penalty - tax);
  // the part of the price the buyer's lender advanced straight to the closing
  // (a construction desk's land advance) is paid by that desk
  const viaDesk = lent ? Math.max(0, Math.min(px, Math.round(lent.amt))) : 0;
  mleg(s, k, "cash", px - viaDesk, "sale", buyer);
  if (lent) mleg(s, k, "cash", viaDesk, "sale", lent.cp);
  mleg(s, k, "cash", -costs, "saleCosts", "x:costs");
  if (x) mleg(s, k, "cash", -payoff, "repay", `bank:${x.lender}`);
  if (x && penalty > 0) mleg(s, k, "cash", -penalty, "prepayPenalty", `bank:${x.lender}`);
  mleg(s, k, "cash", -tax, "tax", "x:tax");
  delete s.streetDeedHolder?.[bbl];
}

/**
 * A PRIVATE OWNER SELLS A DEED AT THE CLOSING (rivals.ts rivalBuys, the
 * player's purchase, a land developer's farm): the owner the register last
 * read on it is paid, and its note is paid off out of the price. Returns the
 * seller's account key for the buyer's leg — "x:owner" only for a deed that
 * reached the register since its last read and so has no holder on the
 * record yet (counted by test/money-audit.mjs).
 */
export function ownerSells(
  s: GameState, parcels: ParcelTable, bbl: string, price: number, buyer: string, lent?: { cp: string; amt: number },
): string {
  const id = s.streetDeedHolder?.[bbl];
  const pending = s.registerBuys?.[bbl];
  if (pending) delete s.registerBuys![bbl];
  // A deed sold to the market since the register's last read has no holder
  // on record yet: the market that bought it (noteRegisterBuy, booked against
  // x:market) is the one selling it on, so the leg names the market.
  if (id === undefined) return pending ? "x:market" : "x:owner";
  ownerCloses(s, parcels, id, s.streetLoans?.[bbl], bbl, price, buyer, lent);
  return `holder:${id}`;
}

/**
 * HEIRS WHO KEEP THE BOOK AS A FIRM (step 8 8.10, holderEvents.ts) take it in
 * kind: no sale, no proceeds. Each deed's note goes with it — the firm
 * assumes it on the same desk, balance, coupon and maturity (a CityLoan row,
 * rivalDebt.ts) — and the holder's account goes to the firm as its cash. The
 * register's next read finds nothing to settle on these deeds.
 */
export function assumeStreetNotes(s: GameState, holderId: string, firm: Rival, bbls: string[]): number {
  const k = `holder:${holderId}`;
  let assumed = 0;
  for (const bbl of bbls) {
    const x = s.streetLoans?.[bbl];
    if (x && x.holderId === holderId && x.balance > 0) {
      const row: CityLoan = {
        bbl, lender: x.lender, obligorId: firm.id, balance: x.balance, ratePct: x.ratePct,
        originM: x.originM, maturityM: x.maturityM, origValue: Math.max(1, x.value), klass: x.klass,
        status: x.status === "default" ? "workout" : x.status, product: x.product,
        ...(x.arrearsMs ? { arrearsMs: x.arrearsMs } : {}),
        ...(x.spread !== undefined ? { spread: x.spread } : {}),
        ...(x.share !== undefined ? { share: x.share } : {}),
      };
      (s.cityLoans ??= {})[bbl] = row;
      mleg(s, k, "debt", -x.balance, "assumed", rk(firm));
      mleg(s, rk(firm), "debt", x.balance, "assumed", k);
      assumed += x.balance;
      delete s.streetLoans![bbl];
    }
    delete s.streetDeedHolder?.[bbl];
    delete s.registerBuys?.[bbl];
  }
  loanBookTouched();
  syncDebt(s, firm);
  const cash = Math.max(0, Math.round(s.holderCash?.[holderId] ?? 0));
  if (cash > 0) {
    mleg(s, k, "cash", -cash, "inheritance", rk(firm));
    mleg(s, rk(firm), "cash", cash, "inheritance", k);
    firm.cash += cash;
    s.holderCash![holderId] = 0;
  }
  return assumed;
}

/** A deed sold to the private market: the register's new holder pays this price at the next read. */
export function noteRegisterBuy(s: GameState, bbl: string, price: number, from: string): void {
  (s.registerBuys ??= {})[bbl] = { px: Math.max(0, Math.round(price)), from };
}

/** A note on a deed with no holder on the record to settle it (a backstop): retired at the deed's value, and the debt leg says so. */
function retire(s: GameState, x: StreetLoan, price: number) {
  const net = price - streetSaleCost(price, s);
  if (net < x.balance) {
    chargeLenderLoss(s, x.lender, Math.round((x.balance - Math.max(0, net)) * (x.share ?? 1)), {
      borrower: x.holder, id: "h:" + x.holderId, bbl: x.bbl, cls: x.klass === "land" ? "land" : "income", how: "short sale",
    });
  }
  mleg(s, `holder:${x.holderId}`, "debt", -x.balance, "retiredUnpaid", `bank:${x.lender}`);
  delete s.streetLoans![x.bbl];
}

/** The desk takes the building and sells it; what it will not fetch is its charge-off, against the holder by name. */
function foreclose(s: GameState, x: StreetLoan, addr: string, rec: ParcelRecord | null | undefined) {
  const ask = reoAsk(s, x.value, x.balance, x.lender);
  const loss = Math.max(0, Math.round(x.balance - ask));
  chargeLenderLoss(s, x.lender, Math.round(loss * (x.share ?? 1)), {
    borrower: x.holder, id: "h:" + x.holderId, bbl: x.bbl, cls: x.klass === "land" ? "land" : "income", how: "foreclosure", why: x.whyId,
  });
  noteResolved(s, undefined, x, x.balance * (x.share ?? 1), Math.round(loss * (x.share ?? 1)));   // the town's book (step 9.08b)
  const lossWhy = s.lenders?.find((l) => l.name === x.lender)?.lossWhy;
  // the deed and the note go to the desk together: the owner owes nothing more and holds nothing
  mleg(s, `holder:${x.holderId}`, "debt", -x.balance, "foreclosure", `bank:${x.lender}`);
  delete s.streetLoans![x.bbl];
  delete s.streetDeedHolder?.[x.bbl];
  // The building has a new owner: whoever buys it from the desk. The register
  // draws them afresh from today (owners.ts deedSalt), and the desk puts it
  // on the tape first — the player can bid at the desk's price.
  (s.deedSalt ??= {})[x.bbl] = s.month;
  (s.lastTradeM ??= {})[x.bbl] = s.month;
  if (!s.holdings[x.bbl] && !s.listings.some((l) => l.bbl === x.bbl)) {
    s.listings.push({
      bbl: x.bbl, ask, listedM: s.month, expiresM: s.month + 12, distress: true, receiverFor: x.lender, reason: "receiver",
      loanBasis: Math.min(x.value, x.balance), mark: Math.round(x.value), reoBook: ask, reoLoss: loss, reoShare: x.share ?? 1,
      // the desk's floor on the loan it foreclosed (holderFloor.ts reoReserve)
      reserve: rec ? reoReserve(s, rec, x.bbl, x.lender, x.balance, x.value, ask) : 0,
    });
  }
  s.news.unshift({
    q: s.month, kind: "info", bbl: x.bbl, why: lossWhy ?? x.whyId,
    text: `${x.lender} foreclosed on ${x.holder} at ${addr}: ${money(x.balance)} owed, `
      + `listed at ${money(ask)}${loss > 0 ? `, a ${money(loss)} loss to the bank` : ""}.`,
  });
}

/**
 * THE QUARTERLY READ: who holds what, what it earns, and every change of
 * hands since the last one. The first call seeds the opening book.
 */
export function readHolders(s: GameState, parcels: ParcelTable) {
  const e = s.econ;
  const seeding = !s.streetLoans;
  const L = (s.streetLoans ??= {});
  const seen = (s.streetDeedHolder ??= {});
  const vals = (s.streetDeedValue ??= {});
  const books = new Map<string, { h: Holder; deeds: Deed[] }>();
  const here = new Set<string>();
  // a change of hands to the register: what the new holder pays, and to whom
  const fresh: { d: Deed; ltv: number; into: number; px?: number; from?: string }[] = [];
  // A deed a desk took back and is selling (a receiver listing) is the desk's
  // until it sells: no private owner holds it, earns on it or is paid for it.
  const receiver = new Set(s.listings.filter((l) => l.receiverFor).map((l) => l.bbl));
  // ...and so is one in a desk's REO package (portfoliosale.ts openReoPortfolio),
  // which took the deeds off their single listings while the book is on offer
  for (const p of s.portfolios ?? []) if (p.reo && p.sellerLender) for (const b of p.bbls) receiver.add(b);
  const buys = (s.registerBuys ??= {});
  for (const bbl of Object.keys(parcels)) {
    // a lot folded into a site is not a deed of its own: its land is the parent's
    if (s.merged?.[bbl]) continue;
    if (receiver.has(bbl)) continue;
    const h = holderOf(s, parcels, bbl);
    if (!h) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const grade = gradeOf(s, rec);
    // THE APPRAISAL IS ANNUAL (and on first sight); the income is read every
    // quarter off the street's own rolls. Valuing every private building in
    // town is the expensive half of this read and an owner does not re-mark
    // a book every quarter either.
    const v = s.month % 12 === 0 || vals[bbl] === undefined ? assetValue(rec, e, grade) : vals[bbl];
    vals[bbl] = Math.round(v);
    const dirt = rec.class === "land" || !(rec.bldgArea > 0);
    const noi = noiAfterTaxYr(rec, e, grade, v);
    // what keeping it costs, the street's own reading (ownership.ts deedUpkeep, 8.16)
    const d: Deed = { bbl, h, v, noi, dirt, klass: dirt ? "land" : rec.class, condition: dirt ? undefined : grade, up: deedUpkeep(s, rec, v, dirt, grade) };
    here.add(bbl);
    const b = books.get(h.id) ?? { h, deeds: [] };
    b.deeds.push(d); books.set(h.id, b);
    const x = L[bbl];
    if (seeding) {
      const t = v > 0 ? openingNote(s, h, d) : null;
      if (t) fresh.push({ d, ltv: t.amount / v, into: t.into });
    } else if (seen[bbl] !== h.id) {
      // A change of hands, or a deed the register has not carried before
      // (a delivery, a building the player or a firm sold to the market).
      // THE NEW HOLDER PAYS: the price the deed sold to the market at, when a
      // sale put it here (noteRegisterBuy), else — one private owner to
      // another, off the tape — its appraisal. The old holder, if the
      // register had one, is paid that price and pays off its note.
      const old = seen[bbl];
      const px = buys[bbl]?.px ?? Math.round(v);
      // (a firm, the player or a desk that sold to the market booked its side
      // against the market; the price is the same number on both sides)
      const from = old !== undefined ? `holder:${old}` : "x:market";
      if (old !== undefined) ownerCloses(s, parcels, old, x, bbl, px, `holder:${h.id}`);
      else if (x) retire(s, x, v);
      delete buys[bbl];
      // WHAT THE PRICE REVEALS (step 8 8.04, holderFloor.ts revealPremium):
      // the new holder's required return on this deed is what it just paid
      // for; its keep, and so its floor, reads that premium from now on.
      if (!dirt && h.kind !== "lender") {
        const hv = holderView(s, rec, bbl, h.id);
        if (hv) revealPremium(s, h, bbl, hv.view, px);
      }
      // THE BUYER FINANCES AT ITS OWN LEVERAGE (step 8 8.15, design D15): its
      // kind of money's target (holderLife.ts holderMind ltvTarget_h), never
      // over what a desk writes on the building (sized below, per quote) [D].
      const ltv = buyerAdvance(s, h, dirt);
      fresh.push({ d, ltv: v > 0 ? ltv : 0, into: 0, px, from });
    } else if (x) {
      x.value = Math.round(v);
      x.noiYr = Math.round(noi);
    }
    seen[bbl] = h.id;
  }
  // A deed that left the register (bought by you or a firm, taken by the city)
  // paid its mortgage off at the closing. The closings that know their price
  // settle there (ownerSells); a deed that left by any other road (a lot sold
  // into a site, land the city took) is settled here at its last appraisal,
  // from a buyer the record names only by kind (x:assembly, x:city, ...) —
  // test/money-audit.mjs counts each.
  for (const bbl of Object.keys(seen)) {
    if (here.has(bbl)) continue;
    // who took it, as far as the record says: folded into a builder's site,
    // taken by the city, the player's or a firm's by a road with no closing
    const by = s.merged?.[bbl] ? "x:assembly" : isCivicLand(s, bbl) ? "x:city"
      : s.holdings[bbl] ? "x:unrecorded:player" : ownerFirm(s, bbl) !== null ? "x:unrecorded:firm" : "x:unrecorded";
    if (!receiver.has(bbl)) ownerCloses(s, parcels, seen[bbl], L[bbl], bbl, vals[bbl] ?? L[bbl]?.value ?? 0, by);
    delete seen[bbl];
  }
  for (const bbl of Object.keys(L)) if (!here.has(bbl)) retire(s, L[bbl], L[bbl].value);
  for (const bbl of Object.keys(buys)) if (!here.has(bbl)) delete buys[bbl];
  for (const bbl of Object.keys(vals)) if (!here.has(bbl)) delete vals[bbl];
  if (s.holderPrem) for (const bbl of Object.keys(s.holderPrem)) if (!here.has(bbl)) delete s.holderPrem[bbl];

  if (seeding && fresh.length) {
    // THE OPENING BOOK, spread across the desks in the market's proportions:
    // each desk's share of the town's property debt (bookShareOf), less what
    // it already holds of the firms' and the cranes' paper.
    const total = fresh.reduce((a, f) => a + f.d.v * f.ltv, 0);
    const named = deskTotals(cityLoanBook(s));
    const live = (s.lenders ?? []).filter((l) => l.failedM === undefined);
    const shareSum = live.reduce((a, l) => a + bookShareOf(l.name, l.kind), 0) || 1;
    const all = total + live.reduce((a, l) => a + (named[l.name]?.named ?? 0), 0);
    const room = new Map<string, number>();
    // ...and no single note bigger than the desk's one-borrower limit on the
    // book it is opening with (a community bank does not hold a quarter of its
    // book against one estate).
    const nameCap = new Map<string, number>();
    for (const l of live) {
      const target = all * bookShareOf(l.name, l.kind) / shareSum;
      room.set(l.name, target - (named[l.name]?.named ?? 0));
      nameCap.set(l.name, nameLimit({ name: l.name, kind: l.kind, book: target, capital: target * targetCapital(l.name) }));
    }
    // WHICH DEALS GET THE ROOM FIRST: the desks' own order, not a hash. A
    // lender with limited room writes its best credit first, and the measure
    // every commercial desk sizes on is debt yield — the building's NOI over
    // the loan (MBA / CRE Finance Council underwriting practice). Dirt with no
    // income comes last. Ties fall to the register's own order.
    const dy = (f: (typeof fresh)[number]) => f.d.noi / Math.max(1, f.d.v * f.ltv);
    fresh.sort((a, b) => dy(b) - dy(a) || (a.d.bbl < b.d.bbl ? -1 : a.d.bbl > b.d.bbl ? 1 : 0));
    for (const f of fresh) {
      const amt = f.d.v * f.ltv;
      const loan = writeLoan(s, f.d, amt, f.into, (q) => (room.get(q.lender) ?? 0) >= amt && amt <= (nameCap.get(q.lender) ?? 0));
      if (!loan || !(loan.balance > 0)) continue;
      room.set(loan.lender, (room.get(loan.lender) ?? 0) - loan.balance);
      L[f.d.bbl] = loan;
      noteLoanClosed(s, undefined, loan.maturityM - loan.originM);   // the town's book counts it (step 9.08b)
    }
  } else {
    const extra = new Map<string, number>();
    for (const f of fresh) {
      const want = f.d.v * f.ltv;
      // principal = min(ltvTarget_h·V, desk principal) [D]: the cheapest desk
      // with the room to carry what it would write; with none, the buyer pays cash
      const loan = want > 0 ? buyerLoan(s, f.d, want, extra) : null;
      const debt = loan && loan.balance > 0 ? loan.balance : 0;
      if (loan && debt > 0) {
        L[f.d.bbl] = loan; extra.set(loan.lender, (extra.get(loan.lender) ?? 0) + loan.balance);
        noteLoanClosed(s, undefined, loan.maturityM - loan.originM);   // the town's book counts it (step 9.08b)
      }
      // THE NEW OWNER'S MORTGAGE FUNDS ITS PURCHASE (2026-11-30): the desk
      // advances the note to the seller at the closing and the owner's own
      // equity — its partners', its family's, from outside the city's books —
      // pays the rest. The working account is not raided for it. Before this
      // the note was written with no proceeds going anywhere.
      if (f.px !== undefined) {
        const k = `holder:${f.d.h.id}`;
        if (loan && debt > 0) mleg(s, k, "cash", debt, "draw", `bank:${loan.lender}`);
        mleg(s, k, "cash", f.px - debt, "equity", "x:proprietors");
        mleg(s, k, "cash", -f.px, "purchase", f.from ?? "x:market");
      }
    }
  }
  if (seeding) for (const x of Object.values(L)) mleg(s, `holder:${x.holderId}`, "debt", x.balance, "opening", `bank:${x.lender}`);

  // What each holder's buildings pay before debt service, a year.
  const cf = (s.holderCfads = {} as Record<string, { cfads: number; cap: number }>);
  const cash = (s.holderCash ??= {});
  // ITS RESERVE (step 8 8.07, ownership.ts holderReserve): a year's debt
  // service against what the buildings pay, and what falls due inside the
  // year (holderLife.ts datedNeeds: balloons its takeout will not cover, sums
  // it owes on a date).
  const svcYr = new Map<string, number>();
  const maturing = new Map<string, { balance: number; value: number; maturityM: number; gap?: number }[]>();
  for (const x of Object.values(L)) {
    const d = streetDebtService(s, x);
    svcYr.set(x.holderId, (svcYr.get(x.holderId) ?? 0) + 12 * (d.interest + d.amort));
    if (x.maturityM - s.month <= 12) {
      const a = maturing.get(x.holderId);
      const row = { balance: x.balance, value: x.value, maturityM: x.maturityM, gap: x.gap };
      if (a) a.push(row); else maturing.set(x.holderId, [row]);
    }
  }
  for (const [id, b] of books) {
    const r = holderCfads(s, b.h, b.deeds, svcYr.get(id) ?? 0, datedNeeds(s, b.h, 12, maturing.get(id)));
    cf[id] = { cfads: r.cfads, cap: r.cashCap };
    // A HOLDER'S WORKING ACCOUNT is its owners' money: the opening book's
    // on the first read, and a holder new to the register brings its reserve
    // from its owners (its partners, its family, its institution — outside
    // the city's books, "x:proprietors"), as it brought the purchase equity.
    if (cash[id] === undefined) {
      cash[id] = Math.round(r.cashCap);
      mleg(s, `holder:${id}`, "cash", cash[id], seeding ? "opening" : "equity", seeding ? "x:opening" : "x:proprietors");
    }
  }
  // An owner that holds nothing in town any more takes its money home: the
  // sale proceeds and the reserve go back to its owners.
  for (const id of Object.keys(cash)) if (!cf[id]) { mleg(s, `holder:${id}`, "cash", -(cash[id] ?? 0), "exit", "x:proprietors"); delete cash[id]; }
}

/** Each holder pays its debt service out of what its buildings earned, or does not. */
function payMonth(s: GameState, parcels: ParcelTable) {
  const L = s.streetLoans;
  if (!L) return;
  const by = new Map<string, StreetLoan[]>();
  for (const x of Object.values(L)) {
    const a = by.get(x.holderId);
    if (a) a.push(x); else by.set(x.holderId, [x]);
  }
  const cash = (s.holderCash ??= {});
  const idx = shortIndexOf(s.econ);
  // EVERY HOLDER WITH A BOOK runs its account (step 8 8.07): one with no
  // mortgage is paid its buildings' cash flow and pays out what is over its
  // reserve, as one with a mortgage does. It used to run only for holders
  // with a note, so a clear book's account sat at its opening months of
  // outgoings for ever.
  for (const id in s.holderCfads ?? {}) if (!by.has(id)) by.set(id, []);
  for (const [id, loans] of by) {
    // Floating paper floats (rivalDebt.repriceFloating does the same for the firms').
    for (const x of loans) if (x.spread !== undefined) x.ratePct = +Math.max(0.05, idx + x.spread).toFixed(2);
    const svc = loans.map((x) => ({ x, ...streetDebtService(s, x) }));
    const due = svc.reduce((a, d) => a + d.interest + d.amort, 0);
    const flow = s.holderCfads?.[id];
    let c = (cash[id] ?? 0) + (flow ? flow.cfads / 12 : 0) - due;
    const missed = new Set<StreetLoan>();
    if (c < 0) {
      // Stop feeding the buildings that carry themselves least, until what is
      // not paid covers the hole.
      const cover = (d: typeof svc[number]) => d.x.noiYr / 12 / Math.max(1, d.interest + d.amort);
      for (const d of [...svc].sort((a, b) => cover(a) - cover(b))) {
        if (c >= 0) break;
        missed.add(d.x);
        c += d.interest + d.amort;
      }
    }
    for (const d of svc) {
      const x = d.x;
      // A BALLOON NOT REPAID is a default every month it stays unpaid, whether
      // or not the coupon keeps arriving: the clock runs on the principal.
      if (x.balloonM !== undefined && !missed.has(x)) {
        x.arrearsMs += 1;
        x.balance = Math.max(0, Math.round(x.balance - d.amort));
        x.status = "default";
        continue;
      }
      if (missed.has(x)) {
        // THE CAUSE LEDGER: the month a named owner first misses, and why —
        // what its buildings paid against what it owed.
        if (x.arrearsMs === 0) {
          x.whyId = why(s, {
            k: "loan.default", a: "household", aid: "h:" + x.holderId, name: x.holder, bbl: x.bbl,
            n: { owedMo: Math.round(d.interest + d.amort), buildingNoiMo: Math.round(x.noiYr / 12), holderCfadsMo: Math.round((flow?.cfads ?? 0) / 12), holderDueMo: Math.round(due), balance: x.balance },
            t: `${x.holder} missed its payment to ${x.lender} · its buildings clear ${usdK((flow?.cfads ?? 0) / 12)}/mo before debt against ${usdK(due)}/mo owed · cash gone`,
          });
        }
        x.arrearsMs += 1;
        // ninety days past due on its coupon: a default in the town's book (step 9.08b)
        if (x.arrearsMs >= DEFAULT_DPD_M) noteLoanDefault(s, undefined, x);
        const owed = Math.round(x.balance + d.interest);   // unpaid interest is still owed
        mleg(s, `holder:${x.holderId}`, "debt", owed - x.balance, "interestAccrued", `bank:${x.lender}`);
        x.balance = owed;
      } else {
        x.arrearsMs = 0;
        if (x.dflt) noteResolved(s, undefined, x, x.balance * (x.share ?? 1), 0, true);   // cured: resolved at no loss
        x.balance = Math.max(0, Math.round(x.balance - d.amort));
      }
      const own = x.noiYr / 12 / Math.max(1, d.interest + d.amort);
      x.status = x.arrearsMs >= 1 ? "default" : (x.extensions ?? 0) > 0 || (x.klass !== "land" && !bridgeDesk(x.lender) && own < 1) ? "watch" : "current";
    }
    {
      cash[id] = Math.round(Math.max(0, Math.min(c, Math.max(flow?.cap ?? 0, 0))));
      if (moneyProbe.on) {
        // its buildings' cash flow in, the service it paid out, what it kept
        // over its cap taken out by the owner, and any floor at zero
        const k = `holder:${id}`;
        let paidI = 0, paidA = 0;
        for (const d of svc) if (!missed.has(d.x)) { paidI += d.interest; paidA += d.amort; }
        const kept = Math.min(c, Math.max(flow?.cap ?? 0, 0));
        mleg(s, k, "cash", -paidI, "interest", "bank:*");
        mleg(s, k, "cash", -paidA, "amort", "bank:*");
        // THE DISTRIBUTION: what a private owner keeps over its working
        // reserve (ownership.ts holderReserve) is paid out to its owners —
        // the family, the partners, the institution's own book — as income.
        //
        // OUT OF THE CITY, NOT INTO ITS HOUSEHOLDS (decided 2026-11-30). The
        // households' ledger (economy.ts) already has a landlord sector that
        // takes every rent the tenant firms and the households pay
        // ("firm>land:rent", "hh>land:rent"); this account's income comes in
        // from the rent rolls the register reads ("noi x:tenants"), a second
        // book of the same rents. Paying its draws into the households would
        // count those rents twice inside the city and break that ledger's
        // identity (its balances sum to zero). So the draw leaves by the same
        // door the income came in: to the proprietors, outside the city's
        // books, as the purchase equity and a new holder's reserve came from
        // them ("equity x:proprietors"). Joining the two books is open work
        // (test/money-audit.mjs prints both).
        mleg(s, k, "cash", -(c - kept), "ownerDraw", "x:proprietors");
        // and a book whose buildings lose more than the account holds is
        // carried out of the owners' own pockets, not by nobody
        if (kept < 0) mleg(s, k, "cash", -kept, "ownerFunds", "x:proprietors");
        mleg(s, k, "cash", flow ? flow.cfads / 12 : 0, "noi", "x:tenants");   // the statement's own line, not a residual
      }
    }
  }
  // The calendar: balloons, then the court.
  for (const x of Object.values(L)) {
    if (x.balance <= 0) { delete L[x.bbl]; continue; }
    if (x.arrearsMs >= NOTICE_M + FORECLOSE_M) {
      const rec = resolveRec(parcels, s, x.bbl);
      foreclose(s, x, rec?.address ?? x.bbl, rec);
      continue;
    }
    if (s.month >= x.maturityM) rollBalloon(s, x, parcels);
  }
}

/** THE BALLOON: the best takeout in town, or the gap paid, or an extension, or a default. */
function rollBalloon(s: GameState, x: StreetLoan, parcels: ParcelTable) {
  const cash = (s.holderCash ??= {});
  // A loan in arrears on its coupon is nobody's takeout; one whose only
  // default is the balloon itself keeps ringing round every month.
  if (x.arrearsMs === 0 || x.balloonM !== undefined) {
    // the borrower shops every desk with room for it (its own desk's room
    // counts the loan it would be replacing)
    const none = new Map<string, number>();
    const all = shopLoan(s, { value: x.value, noiYr: x.noiYr, amount: x.balance, klass: x.klass }).offers;
    let held: Map<string, number> | undefined;
    const qs = all.filter((q) => deskHasRoom(s, q.lender, x.holderId, Math.min(q.principal, x.balance), none, q.lender === x.lender ? x.balance : 0, held ??= holderExposures(s, x.holderId)));
    // ...and if no desk in town can carry the whole balance, the cheapest
    // that will write it leads a syndicate and keeps what its room allows
    // (CityLoan.share): the rest is sold to banks out of town.
    let full = qs.find((q) => q.principal >= x.balance * 0.98);
    let share = 1;
    if (!full) {
      const lead = all.find((q) => q.principal >= x.balance * 0.98);
      if (lead) {
        const room = roomOf(s, lead.lender, x.holderId, lead.lender === x.lender ? x.balance * (x.share ?? 1) : 0);
        if (room > 0) { full = lead; share = Math.max(0.05, Math.min(1, room / x.balance)); }
      }
    }
    const most = [...qs].sort((a, b) => b.principal - a.principal)[0];
    const gap = most ? x.balance - most.principal : Infinity;
    const take = full ?? (most && (cash[x.holderId] ?? 0) >= gap ? most : undefined);
    const regular = x.balloonM === undefined;
    if (take) {
      if (!full) { mleg(s, `holder:${x.holderId}`, "cash", Math.round((cash[x.holderId] ?? 0) - gap) - (cash[x.holderId] ?? 0), "repay", `bank:${x.lender}`); cash[x.holderId] = Math.round((cash[x.holderId] ?? 0) - gap); x.balance = Math.round(x.balance - gap); }
      // the renewing desk is held to the runner-up's term sheet (debt.ts matchedRate, plan step 4)
      const klassEl = x.klass === "land" ? undefined : x.klass;
      const rate = matchedRate(s, take, qs, x.balance, x.value, klassEl);
      noteCompetition(s, { ...take, ratePct: rate }, qs, x.balance, x.value, klassEl);
      // (a national desk this borrower could not use for want of room)
      noteShutOut(s, { ...take, ratePct: rate }, all.filter((q) => !qs.includes(q) && parentOf(q.lender))
        .map((q) => ({ ...q, room: roomOf(s, q.lender, x.holderId, q.lender === x.lender ? x.balance : 0) })), x.balance);
      const p = productById(take.product);
      x.lender = take.lender; x.product = take.product; x.ratePct = rate;
      if (x.dflt) noteResolved(s, undefined, x, x.balance * (x.share ?? 1), 0, true);   // a default refinanced away: no loss
      noteLoanClosed(s, undefined, take.termM);   // new paper (step 9.08b)
      x.originM = s.month; x.maturityM = s.month + take.termM; x.extensions = 0;
      x.arrearsMs = 0; delete x.balloonM;
      if (share < 1) x.share = +share.toFixed(4); else delete x.share;
      if (p?.floating) x.spread = +(rate - shortIndexOf(s.econ)).toFixed(2); else delete x.spread;
      x.status = "current";
      // AND AN OWNER THAT LEVERS RE-LEVERS AT RENEWAL (step 8 8.13): the
      // firms' rule (step 6.13) on the holder's own kind of money.
      if (full && regular) cashOutAtRenewal(s, parcels, x);
      return;
    }
    // A desk extends paper whose building still pays its coupon rather than
    // file on it — twice, a year at a time, at its own price today.
    const coupon = x.balance * x.ratePct / 100;
    if (x.balloonM === undefined && x.noiYr >= coupon && (x.extensions ?? 0) < 2) {
      x.extensions = (x.extensions ?? 0) + 1;
      x.maturityM = s.month + 12;
      const p = productById(x.product);
      const ltvNow = x.value && x.value > 0 ? x.balance / x.value : undefined;
      const spr = p ? productSpread(s, p, { ltv: ltvNow, klass: x.klass === "land" ? undefined : x.klass })
        : liveSpread(deskPxOf(s, x.lender), x.klass === "land" ? "land" : "income");
      if (p?.floating) x.spread = +spr.toFixed(2);
      else x.ratePct = bankRatePct(s.econ.indexRate, spr);
      x.status = "watch";
      return;
    }
  }
  // No takeout, no extension: the balloon is not paid, and the clock starts.
  if (x.balloonM === undefined) {
    x.balloonM = s.month; x.arrearsMs = Math.max(1, x.arrearsMs);
    const most = deskQuotes(s, x.value, x.noiYr, { klass: x.klass }).reduce((a, q) => Math.max(a, q.principal), 0);
    x.whyId = why(s, {
      k: "loan.default", a: "household", aid: "h:" + x.holderId, name: x.holder, bbl: x.bbl,
      n: { balance: x.balance, bestTakeout: Math.round(most), value: x.value, noiYr: x.noiYr, holderCash: Math.round(cash[x.holderId] ?? 0) },
      t: `${x.holder}'s balloon with ${x.lender} came due unpaid · owes ${usdK(x.balance)} · the most any desk will lend on it is ${usdK(most)} · building worth ${usdK(x.value)}`,
    });
    // AN OWNER WITH EQUITY SELLS (2026-11-07). A building worth more than its
    // note is not handed to the court: its owner lists it, at what its broker
    // hears the street would pay today, and the sale pays the note at the
    // closing — the deed leaves the register and the mortgage with it
    // (readHolders) — with the surplus the owner's. The court's calendar runs
    // meanwhile; a building nobody buys in time is foreclosed as before.
    // Without this, every private balloon default went to the court, at LTV
    // 0.21-0.75 in a credit crunch (median about 0.5): the owner's equity
    // booked as nobody's.
    const rec = resolveRec(parcels, s, x.bbl);
    if (rec && !s.holdings[x.bbl] && !s.listings.some((l) => l.bbl === x.bbl)) {
      // WHAT ITS BROKER TELLS IT TO ASK (propmarket.ts forcedSaleAsk): what
      // the best buyer thinks the building is worth, not what the richest
      // firm holds in cash this month. Listed on forcedSalePrice (the room's
      // cash-limited bid), these asked 42-45% under the deed's own appraisal
      // in a street that had spent its cash (invariants seed 4000, m6-m27).
      const heard = forcedSaleAsk(s, parcels, rec, x.bbl, x.value);
      // what the sale nets after the seller's costs (rivals.ts streetSaleCost, the
      // same every seller on the street pays) clears the note: it was 0.97 [step 8 8.13]
      if (heard - streetSaleCost(heard, s) > x.balance) {
        // not under what the court would leave it (holderFloor.ts defaultFloor)
        // (a lot earns nothing over the court's calendar: courtRecovery reads no income for land; step 5 P1)
        const building = rec.class !== "land" && rec.bldgArea > 0;
        const reserve = Math.round(defaultFloor(s, x, rec, x.value, building ? dealView(s, rec, x.bbl, x.value)?.noiPre : undefined) / 1000) * 1000;
        const ask = Math.round(heard / 1000) * 1000;
        s.listings.push({
          bbl: x.bbl, ask: Math.max(ask, reserve), listedM: s.month, expiresM: s.month + NOTICE_M + FORECLOSE_M, distress: true,
          reserve,
        });
      }
    }
  }
  x.status = "default";
  x.maturityM = s.month + 1;
}

/**
 * A HOLDER TAKES CASH OUT AT RENEWAL (step 8 8.13) by the rule the firms
 * renew under (rivals.ts, step 6.13): the new note is sized on today's value
 * up to its kind of money's leverage target (holderLife.ts holderMind
 * ltvTarget_h), never over what the desk writes, and only when it pays [D]:
 *  - POSITIVE LEVERAGE: the coupon is under the building's yield (NOI over
 *    value) [S: Geltner & Miller, Commercial Real Estate Analysis and
 *    Investments, ch. 13];
 *  - THE SPREAD OVER THE TERM COVERS THE TABLE: points, the renewal fee, a
 *    floater's cap (rivalDebt.ts streetLoanCost);
 *  - THE DESK HAS ROOM (deskHasRoom).
 * Never for an estate in administration: an executor raises money to pay
 * the estate's bills (the Graegin rung, holderBorrow), not to distribute.
 * It replaced RELEVERS and a hashed advance (ownership.ts holderRefiAdvance).
 */
function cashOutAtRenewal(s: GameState, parcels: ParcelTable, x: StreetLoan): void {
  if (x.klass === "land" || !(x.value > 0) || x.share !== undefined) return;
  const h = holderOf(s, parcels, x.bbl);
  if (!h || h.id !== x.holderId || h.kind === "lender" || estateDeathM(s, h) !== undefined) return;
  const aim = holderMind(s, h).ltvTarget;
  const q = deskQuotes(s, x.value, x.noiYr, { klass: x.klass }).find((c) => c.lender === x.lender && c.product === x.product);
  if (!q) return;
  const take = Math.round(Math.min(aim * x.value, q.principal) - x.balance);
  if (!(take > 0)) return;
  const termY = Math.max(0, x.maturityM - s.month) / 12;
  const spread = x.noiYr / x.value - x.ratePct / 100;
  const cost = streetLoanCost({ product: x.product } as CityLoan, take, x.balance + take);
  if (!(spread > 0) || spread * take * termY <= cost) return;
  if (!deskHasRoom(s, x.lender, x.holderId, x.balance + take, new Map(), x.balance)) return;
  const cash = (s.holderCash ??= {});
  const k = `holder:${x.holderId}`;
  x.balance += take;
  cash[x.holderId] = Math.round((cash[x.holderId] ?? 0) + take - cost);
  mleg(s, k, "cash", take, "draw", `bank:${x.lender}`);
  mleg(s, k, "cash", -cost, "loanFee", `bank:${x.lender}`);
  loanBookTouched();
}

/**
 * A HOLDER BORROWS AGAINST ITS BOOK FOR A DATED NEED (step 8 8.13): an
 * estate's tax and commission (the Graegin rung, design D9/D13), heirs' or
 * survivors' buyouts. Deed by deed, biggest first, it re-papers a building's
 * note at the cheapest desk that will write more and has the room for it, up
 * to `ltvCap` of the building's value, and only at a coupon under `maxRatePct`
 * (the holder's own required return: money dearer than what keeping the
 * building earns it is better raised by selling) [D]. The old note is paid
 * off from the new one; the increase and the table's cost (points, the
 * renewal fee: streetLoanCost) go through the holder's account. A note in
 * default or past its balloon is nobody's collateral. Returns what it raised,
 * net of the table, and the dearest coupon it paid.
 */
export function holderBorrow(
  s: GameState, parcels: ParcelTable, holderId: string, bbls: string[], want: number, maxRatePct: number, ltvCap: number,
): { raised: number; ratePct: number } {
  const L = (s.streetLoans ??= {});
  const cash = (s.holderCash ??= {});
  const h = register(s, parcels).find((c) => c.id === holderId);
  if (!h || !(want > 0)) return { raised: 0, ratePct: 0 };
  const k = `holder:${holderId}`;
  const extra = new Map<string, number>();
  const deeds = bbls.map((bbl) => {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) return null;
    const grade = gradeOf(s, rec);
    const v = s.streetDeedValue?.[bbl] ?? assetValue(rec, s.econ, grade);
    return { bbl, v, noi: noiAfterTaxYr(rec, s.econ, grade, v), klass: rec.class, condition: grade };
  }).filter((d): d is NonNullable<typeof d> => !!d && d.v > 0).sort((a, b) => b.v - a.v);
  let raised = 0, rate = 0;
  for (const d of deeds) {
    if (raised >= want) break;
    const x = L[d.bbl];
    if (x && (x.status === "default" || x.balloonM !== undefined || x.holderId !== holderId || x.share !== undefined)) continue;
    const bal = x?.balance ?? 0;
    const qs = deskQuotes(s, d.v, d.noi, { klass: d.klass, condition: d.condition }).filter((q) => q.ratePct < maxRatePct);
    for (const q of qs) {
      const head = Math.min(q.principal, ltvCap * d.v) - bal;
      if (!(head > 0)) continue;
      const cost0 = streetLoanCost({ product: q.product } as CityLoan, 1, 0);
      const add = Math.round(Math.min(head, (want - raised) / Math.max(0.5, 1 - cost0)));
      if (!(add > 0)) continue;
      if (!deskHasRoom(s, q.lender, holderId, bal + add, extra, x && x.lender === q.lender ? bal : 0)) continue;
      // the old note paid off inside its window pays its penalty (8.14)
      const pen = x ? streetPrepayPenalty(x, s.month, s.econ) : 0;
      const cost = streetLoanCost({ product: q.product } as CityLoan, add, bal) + pen;
      if (!(add > cost)) continue;
      const p = productById(q.product);
      if (x && pen > 0) mleg(s, k, "cash", -pen, "prepayPenalty", `bank:${x.lender}`);
      if (x) {
        if (x.lender !== q.lender) {
          // the new desk pays the old one off at the table
          mleg(s, k, "cash", bal, "draw", `bank:${q.lender}`);
          mleg(s, k, "cash", -bal, "repay", `bank:${x.lender}`);
        }
        x.lender = q.lender; x.product = q.product; x.ratePct = q.ratePct;
        x.originM = s.month; x.maturityM = s.month + q.termM; x.extensions = 0;
        x.balance = bal + add;
        if (p?.floating) x.spread = +(q.ratePct - shortIndexOf(s.econ)).toFixed(2); else delete x.spread;
        x.status = "current";
      } else {
        const loan: StreetLoan = {
          bbl: d.bbl, lender: q.lender, holderId, holder: h.name, balance: add,
          ratePct: q.ratePct, product: q.product, originM: s.month, maturityM: s.month + q.termM,
          klass: d.klass, status: "current", arrearsMs: 0, noiYr: Math.round(d.noi), value: Math.round(d.v),
        };
        if (p?.floating) loan.spread = +(q.ratePct - shortIndexOf(s.econ)).toFixed(2);
        L[d.bbl] = loan;
      }
      extra.set(q.lender, (extra.get(q.lender) ?? 0) + add);
      cash[holderId] = Math.round((cash[holderId] ?? 0) + add - cost);
      mleg(s, k, "cash", add, "draw", `bank:${q.lender}`);
      mleg(s, k, "cash", -(cost - pen), "loanFee", `bank:${q.lender}`);
      raised += add - cost;
      rate = Math.max(rate, q.ratePct);
      break;
    }
  }
  if (raised > 0) loanBookTouched();
  return { raised: Math.round(raised), ratePct: rate };
}

/**
 * THE MATURITY WINDOW (step 8 8.13, design D13). REFI_LEAD_M (12) months
 * before a balloon its owner works on the refinancing [S~: practitioners
 * plan a refinancing 12-18 months out]. Once per note term, the holder reads
 * its takeout at today's terms (the most any desk with room would write,
 * deskQuotes) against what it owes. A gap its account can fund by the
 * balloon (its cash now and what its book clears after debt service until
 * then) is an ordinary review of the deed — the review lists it iff the
 * street pays its floor. A gap it cannot fund leaves it the outcome of a
 * default: it sells ahead of the balloon ("duress", reason "maturity") rather
 * than hand the building to the court. Returns both sets; the note is marked
 * (leadM) so the window opens once a term.
 */
export function maturityReviews(s: GameState, parcels: ParcelTable): { review: Set<string>; duress: StreetLoan[] } {
  const out = { review: new Set<string>(), duress: [] as StreetLoan[] };
  const L = s.streetLoans;
  if (!L) return out;
  let svc: Map<string, number> | null = null;
  let deedsOf: Map<string, string[]> | null = null;
  const none = new Map<string, number>();
  // every holder's exposure by desk, off ONE walk of the register: each sum
  // starts at 0 and adds in the register's order, as holderExposures does, and
  // nothing in this walk moves a balance until a holder borrows (holderBorrow),
  // which drops it (perf, 2026-12-11: a big map's register runs to thousands
  // of notes, and each note in its window walked all of them)
  let exposures: Map<string, Map<string, number>> | null = null;
  const exposureOf = (holderId: string): Map<string, number> => {
    if (!exposures) {
      exposures = new Map();
      for (const k in L) {
        const y = L[k];
        let m = exposures.get(y.holderId);
        if (!m) exposures.set(y.holderId, (m = new Map()));
        m.set(y.lender, (m.get(y.lender) ?? 0) + y.balance * (y.share ?? 1));
      }
    }
    return exposures.get(holderId) ?? new Map();
  };
  for (const bbl of Object.keys(L)) {
    const x = L[bbl];
    if (!x) continue;
    const left = x.maturityM - s.month;
    if (left <= 0 || left > REFI_LEAD_M || x.status === "default" || x.balloonM !== undefined) continue;
    if (x.leadM !== undefined && x.leadM >= x.originM) continue;
    x.leadM = s.month;
    if (s.listings.some((l) => l.bbl === bbl) || s.holdings[bbl]) continue;
    let held: Map<string, number> | undefined;
    const takeout = deskQuotes(s, x.value, x.noiYr, { klass: x.klass })
      .filter((q) => deskHasRoom(s, q.lender, x.holderId, Math.min(q.principal, x.balance), none, q.lender === x.lender ? x.balance : 0, held ??= exposureOf(x.holderId)))
      .reduce((a, q) => Math.max(a, q.principal), 0);
    const gap = Math.round(x.balance - takeout);
    if (gap <= 0) { delete x.gap; out.review.add(bbl); continue; }
    // the reserve keeps the gap from now to the balloon (holderLife.ts datedNeeds)
    x.gap = gap;
    if (!svc) {
      svc = new Map();
      for (const k in L) { const d = streetDebtService(s, L[k]); svc.set(L[k].holderId, (svc.get(L[k].holderId) ?? 0) + d.interest + d.amort); }
    }
    const net = (s.holderCfads?.[x.holderId]?.cfads ?? 0) / 12 - (svc.get(x.holderId) ?? 0);
    let fund = Math.max(0, s.holderCash?.[x.holderId] ?? 0) + left * Math.max(0, net);
    if (fund < gap) {
      // THE LADDER'S NEXT RUNG: borrowing against its other buildings, at a
      // coupon under its own required return (holderBorrow) and to its own
      // kind of money's leverage target.
      const h = register(s, parcels).find((c) => c.id === x.holderId);
      if (h && h.kind !== "lender" && estateDeathM(s, h) === undefined) {
        if (!deedsOf) {
          deedsOf = new Map();
          for (const b in s.streetDeedHolder ?? {}) {
            const id = s.streetDeedHolder![b];
            const a = deedsOf.get(id); if (a) a.push(b); else deedsOf.set(id, [b]);
          }
        }
        const hm = holderMind(s, h);
        const others = (deedsOf.get(h.id) ?? []).filter((b) => b !== bbl && !s.holdings[b]);
        fund += holderBorrow(s, parcels, h.id, others, gap - fund, s.econ.indexRate + hm.premiumPp, hm.ltvTarget).raised;
        exposures = null;
      }
    }
    if (fund >= gap) out.review.add(bbl); else out.duress.push(x);
  }
  return out;
}

/**
 * One month of the private owners' mortgages. Runs before the desks close
 * their books (tickLenders), so the statement counts this month's payments.
 */
/** Pay off the private owners' notes on lots folded into a site this month (see tickStreetLoans). */
export function retireFoldedLoans(s: GameState, parcels: ParcelTable): void {
  if (!s.streetLoans || !s.merged) return;
  for (const bbl of Object.keys(s.streetLoans)) {
    if (!s.merged[bbl]) continue;
    const x = s.streetLoans[bbl];
    // its owner is paid at the deed's last mark and pays its note off out of
    // it; the builder's land cost (dev.ts assembledLandBasis) is not booked
    // as a payment to anybody, so the buyer is one the record does not name
    const id = s.streetDeedHolder?.[bbl];
    if (id !== undefined) ownerCloses(s, parcels, id, x, bbl, s.streetDeedValue?.[bbl] ?? x.value, "x:assembly");
    else retire(s, x, x.value);
  }
}

export function tickStreetLoans(s: GameState, parcels: ParcelTable) {
  if (!s.lenders?.length) return;
  // A LOT FOLDED INTO A SITE WAS SOLD INTO IT. A builder that assembles a
  // site buys the neighbours' lots (dev.ts assembledLandBasis, teardownKids),
  // and a private owner's mortgage is paid off at that closing, at the deed's
  // last mark — the same retirement a deed leaving the register gets in
  // readHolders. Left on the folded lot, whose land now belongs to the
  // parent (value.ts resolveRec: lotArea 0), the note became a lien on
  // nothing, went into arrears on no income and was foreclosed and listed at
  // $0 (deepplay seed 7919, month 31: "$1.28M owed, listed at $0").
  // Monthly, not with the quarterly read, so no payment falls due on it, and
  // again at the month's close (sim.ts) for a lot folded after this tick ran.
  retireFoldedLoans(s, parcels);
  if (!s.streetLoans || s.month % 3 === 0) readHolders(s, parcels);
  payMonth(s, parcels);
}
