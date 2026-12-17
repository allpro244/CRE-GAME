/**
 * WHAT HAPPENS TO A HOLDER WHEN ITS PEOPLE DIE (competitor rebuild step 8,
 * design D8-D11).
 *
 * holderLife.ts founds each private holder's people and dates their deaths
 * (life.ts, the SSA table scaled to wealthy mortality). This file applies
 * those deaths in the month they fall, by the law the holding is in:
 *
 *   A COUPLE'S FIRST DEATH (8.08): everything passes to the survivor under
 *     the will [K: will form], so the §2056 marital deduction leaves no tax;
 *     the decedent's half steps up (§2040(b)) [K: joint form]; the unused
 *     exclusion ports to the survivor (§2010(c)(4), DSUE) [K: portability
 *     elected]. The survivor reviews the book.
 *   AN LLC MEMBER'S DEATH (8.08): the estate takes the interest as an
 *     assignee; the company does not dissolve [S: NY LLC Law §608, §701] and
 *     the member's share of the inside basis steps up [S: §743(b), with the
 *     §754 election made, K]. The surviving members review the book.
 *   THE LAST DEATH (8.10): an estate opens on its statutory clock — letters
 *     about three months on, the §6075(a) return at nine, distribution once
 *     SCPA 1802's seven months after letters have run and the return is in.
 *     Every deed's basis steps up (§1014). THE ESTATE'S BILL (8.09): New
 *     York's tax and the federal tax on the book (levyEstate), the SCPA 2307
 *     commission on what the executors collect and sell, paid from a ladder —
 *     the account, then a Graegin loan against the book, then the deeds
 *     whose sale gives up least — with §6161's extension on what waits for
 *     a sale.
 *   A DAY-ONE TRUST ENDS (8.10) at its life beneficiary's death: the marital
 *     (A) share is in her estate (§2044) and steps up; the bypass (B) share,
 *     the first decedent's exclusion over the estate then (formula clause, K),
 *     does not.
 *   DISTRIBUTION IN KIND (8.10): title vests in the heirs (a new generation
 *     on the same name). Each heir weighs keeping (its best plan on its own
 *     kind of money, plans.ts) against its share of a sale at the stepped-up
 *     basis. Keepers buy the sellers out at value — from the estate's cash,
 *     then their own borrowing against the book — or sell the deeds that cost
 *     them least to give up until the buyout is funded; with no keeper, or
 *     nothing that funds it, the book is sold (a partition, RPAPL Art. 9).
 *     The first keeper by birth order succeeds [K]. Heirs who keep a book big
 *     enough for a family office, while the street has a seat for a firm,
 *     become one: the deeds go in kind and the notes are assumed.
 *   A GENERAL PARTNER'S DEATH (8.11) dissolves the partnership [S: NY
 *     Partnership Law §62(4)]; the survivors carry on [K: continuation
 *     agreement] and owe the estate the value of the interest at the
 *     dissolution with the legal rate on it [S: §73; CPLR 5004, 9%], or the
 *     profits attributable to it, at the estate's option — it takes the
 *     larger [D]. Appreciation after the dissolution is not the estate's
 *     [S: Breidbart v Wiesenthal]. It is due at the decedent's §6075 date, or
 *     at once where the partnership's money costs less than 9%; it is met
 *     from the account and the survivors' own borrowing, else by least-cost
 *     sales ("buyout"), else by winding the partnership up ("windup"). A
 *     partnership down to one partner is that partner's.
 *
 * Nothing here reads or advances an RNG stream (test/rng-discipline.mjs
 * RNG_FREE): a death is a pure function of the seed and the holder
 * (holderLife.ts livesOf), and what follows from it is law and arithmetic.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { mleg } from "./types";
import { money } from "./money";
import { openRecord } from "./firmRecord";
import { register, holdingsOf, type Holder } from "./owners";
import {
  livesOf, lifeAnchorOf, foundHeirs, holderKeepPlan, holderMind, LETTERS_M, CREDITORS_M,
  selfManaged, managers, retireMOf, divorceMOf,
  type HolderLifeState, type LifePerson, type HolderForm,
} from "./holderLife";
import { holderBasis, estateTaxLaw, yearOfMonth, statutoryDollars, holderView, ESTATE_DUE_M, ESTATE_EXTENSION_M, estateTaxOn, scpaCommission, underpaymentRatePct } from "./holderFloor";
import { resolveRec, assetValue, noiAfterTaxYr } from "./value";
import { deskQuotes } from "./rivalDebt";
import type { DealView } from "./propmarket";
import { gradeOf, streetSaleCost, investorSeats, positionOf, forgetPosition } from "./rivals";
import { capitalRow, founding, holderPremiumPp, foundMind } from "./firmMind";
import { holderPlanValues, INCOME_PLANS } from "./plans";
import { assumeStreetNotes, holderBorrow, streetDebtService } from "./streetLoans";

// ------------------------------------------------------------------ records

/** A deed's basis after a step-up: the new cost basis and the depreciation still carried on the share that did not step up. */
export interface SteppedBasis { m: number; B: number; Dc: number }

/** The holder's event record, created on first need. */
export function lifeState(s: GameState, id: string): HolderLifeState {
  const all = (s.holderLife ??= {});
  return (all[id] ??= { gen: 0 });
}

function applyOnce(st: HolderLifeState, ev: string): boolean {
  const a = (st.applied ??= []);
  if (a.includes(ev)) return false;
  a.push(ev);
  return true;
}

// ------------------------------------------------------------------ the index

/**
 * EVERY DEATH ON THE REGISTER, BY MONTH. Built once from the register's
 * lives (each a few hashes and an inverse survival), and again only when a
 * holder's generation turns over (8.10) or the register changes size.
 */
let IDX: { key: string; at: Map<number, { id: string; i: number }[]> } | null = null;
function idxKey(s: GameState, n: number): string {
  let gens = 0;
  for (const k in s.holderLife ?? {}) gens += s.holderLife![k].gen;
  // THE MONTH IS IN THE KEY (2026-12-15): the index reads more than the register's size and generations — each
  // holder's lives (a firm's people, livesOf), a firm's anchor (its first deed's pin) and whether it manages its own
  // deeds (holderCapital) — so a firm's first deed, a change of its money or its people left the dates it held
  // standing. It is read once a month (tickHolderLives), so it is struck afresh at each read.
  return `${s.seed}|${lifeAnchorOf(s)}|${n}|${gens}|${s.month}`;
}
function deathsAt(s: GameState, parcels: ParcelTable, m: number): { h: Holder; i: number }[] {
  const reg = register(s, parcels);
  const key = idxKey(s, reg.length);
  if (!IDX || IDX.key !== key) {
    const at = new Map<number, { id: string; i: number }[]>();
    for (const h of reg) {
      if (h.kind === "institution" || h.kind === "lender") continue;
      const L = livesOf(s, h);
      const put = (m: number, i: number) => { const a = at.get(m); if (a) a.push({ id: h.id, i }); else at.set(m, [{ id: h.id, i }]); };
      L.principals.forEach((p, i) => { if (p.diedM > L.anchorM) put(p.diedM, i); });
      // a couple's divorce (8.21), while both live (i = -5)
      const dm = divorceMOf(s, h, L);
      if (dm !== null && dm > L.anchorM) put(dm, -5);
      // a managing owner's retirement (8.19), while alive (i = -10 - j)
      if (selfManaged(s, h)) for (const j of managers(L)) {
        const rm = retireMOf(s, h, L, j);
        if (rm > L.anchorM && rm < L.principals[j].diedM) put(rm, -10 - j);
      }
      // a day-one estate in administration distributes on its own clock (i = -1)
      if (L.form === "estate" && L.estate && L.estate.distM > L.anchorM) put(L.estate.distM, -1);
      // ...and its bill, assessed the first month in play when its return is still to be filed (i = -2)
      if (L.form === "estate" && L.estate && L.estate.taxDueM > L.anchorM + 1) put(L.anchorM + 1, -2);
    }
    IDX = { key, at };
  }
  const due = IDX.at.get(m);
  if (!due?.length) return [];
  const byId = new Map(reg.map((h) => [h.id, h]));
  return due.map((d) => ({ h: byId.get(d.id)!, i: d.i })).filter((d) => d.h);
}

/** Each holder's deeds this month, read off the register's last read (streetLoans.ts) where there is one. */
function bookIndex(s: GameState, parcels: ParcelTable): (id: string) => string[] {
  const seen = s.streetDeedHolder;
  if (!seen) return (id) => holdingsOf(s, parcels, id);
  const by = new Map<string, string[]>();
  for (const bbl in seen) {
    const a = by.get(seen[bbl]);
    if (a) a.push(bbl); else by.set(seen[bbl], [bbl]);
  }
  return (id) => (by.get(id) ?? []).filter((b) => !s.holdings[b]);
}

// ------------------------------------------------------------------ the basis

/** The deed's value at a death: the register's last appraisal (annual, streetLoans.ts readHolders), else today's. */
export function deedValueNow(s: GameState, rec: ParcelRecord, bbl: string): number {
  return s.streetDeedValue?.[bbl] ?? assetValue(rec, s.econ, gradeOf(s, rec));
}

/**
 * A STEP-UP ON `share` OF THE HOLDER'S BASIS IN EACH DEED (§1014(a)): that
 * share takes the deed's value at the death; the rest keeps its adjusted
 * basis, and the depreciation taken on it is still recaptured at a sale [D].
 */
export function stepUp(s: GameState, parcels: ParcelTable, h: Holder, book: string[], share: number): number {
  const st = lifeState(s, h.id);
  const out = (st.stepped ??= {});
  let n = 0;
  for (const bbl of book) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const V = deedValueNow(s, rec, bbl);
    if (!(V > 0)) continue;
    const prior = holderBasis(s, rec, bbl, h, V);
    const w = Math.min(1, Math.max(0, share));
    out[bbl] = { m: s.month, B: Math.round(w * V + (1 - w) * prior.B), Dc: Math.round((1 - w) * prior.D) };
    n++;
  }
  return n;
}

// ------------------------------------------------------------------ the month

export interface HolderEventListing {
  bbl: string;
  reason: "estate" | "buyout" | "windup" | "trust" | "divorce";
  distress: boolean;
}

const aliveAt = (p: LifePerson, m: number) => p.bornM <= m && p.diedM > m;

/**
 * ONE MONTH OF DEATHS ON THE REGISTER. Returns the deeds the month's events
 * put on the market (8.10 on) and marks the holders whose book is reviewed
 * this month (`reviewM`: sim.ts refreshListings reviews their deeds whatever
 * the hold clock says). Idempotent within a month.
 */
export function tickHolderLives(s: GameState, parcels: ParcelTable): HolderEventListing[] {
  const out: HolderEventListing[] = [];
  const deaths = deathsAt(s, parcels, s.month);
  const dist: { h: Holder; reason: "estate" | "trust" }[] = [];
  for (const id in s.holderLife ?? {}) {
    const e = s.holderLife![id].estate;
    if (e && e.doneM === undefined && e.distM <= s.month) {
      const h = register(s, parcels).find((x) => x.id === id);
      if (h) dist.push({ h, reason: e.reason });
    }
  }
  if (!deaths.length && !dist.length) { payNeeds(s); return out; }
  const bookOf = bookIndex(s, parcels);
  for (const { h, i } of deaths) {
    const L = livesOf(s, h);
    const book = bookOf(h.id);
    // a name with nothing in town: its people's lives are not news here
    if (!book.length) continue;
    if (i === -2) {
      // a day-one estate's bill (8.09), on its own clock
      const st = lifeState(s, h.id);
      if (L.estate && applyOnce(st, `levy${L.gen}`)) out.push(...levyEstate(s, parcels, h, book, L.estate, 1));
      continue;
    }
    if (i <= -10) {
      out.push(...retires(s, parcels, h, book, L, -10 - i));
      continue;
    }
    if (i === -5) {
      out.push(...divorces(s, parcels, h, book, L));
      continue;
    }
    if (i < 0) {
      // a day-one estate's distribution date
      const st = lifeState(s, h.id);
      if (applyOnce(st, `dist${L.gen}`)) out.push(...distribute(s, parcels, h, book, "estate"));
      continue;
    }
    const p = L.principals[i];
    if (!p) continue;
    const st = lifeState(s, h.id);
    if (!applyOnce(st, `d${L.gen}:${i}`)) continue;
    // a partner or spouse who already left the holding alive (8.19, 8.21) dies outside it
    const left = new Set(st.left ?? []);
    if (left.has(i)) continue;
    const others = L.principals.filter((q, j) => j !== i && !left.has(j) && aliveAt(q, s.month));
    if ((L.form === "family" || L.form === "developer") && (p.role === "head" || p.role === "spouse") && others.some((q) => q.role === "head" || q.role === "spouse")) {
      // A COUPLE'S FIRST DEATH: to the survivor, no tax (§2056), half stepped up (§2040(b)), the unused exclusion ported (DSUE).
      stepUp(s, parcels, h, book, 0.5);
      st.dsue = Math.round(estateTaxLaw(yearOfMonth(s.month), s).exclusion);
      st.reviewM = s.month;
      continue;
    }
    if (L.form === "llc") {
      // AN LLC MEMBER: the estate is an assignee, no dissolution; the member's share steps up (§743(b), §754) [K: equal shares].
      stepUp(s, parcels, h, book, 1 / Math.max(1, L.principals.length));
      st.reviewM = s.month;
      // the last member: the company's assignees are all estates now, and the last one's executors distribute it (8.10)
      if (!others.length) out.push(...openEstate(s, parcels, h, book, p.diedM, "estate"));
      continue;
    }
    if (L.form === "trust" && p.role === "spouse") {
      // A DAY-ONE TRUST ENDS: the A share is in the survivor's estate (§2044) and steps up; the B share does not.
      const bShare = bypassShare(s, parcels, h, book, L.principals[0]?.diedM ?? s.month);
      st.trust = { bShare };
      stepUp(s, parcels, h, book, 1 - bShare);
      out.push(...openEstate(s, parcels, h, book, p.diedM, "trust"));
      continue;
    }
    if (L.form === "general_partnership") {
      out.push(...partnerLeaves(s, parcels, h, book, p, others, "death"));
      continue;
    }
    if ((L.form === "family" || L.form === "developer" || L.form === "settled") && !others.length) {
      // THE LAST DEATH: every deed steps up (§1014), and the estate's clock starts.
      stepUp(s, parcels, h, book, 1);
      out.push(...openEstate(s, parcels, h, book, p.diedM, "estate"));
      continue;
    }
  }
  for (const { h, reason } of dist) {
    const book = bookOf(h.id);
    const e = s.holderLife![h.id].estate!;
    if (!book.length) { e.doneM = s.month; continue; }
    out.push(...distribute(s, parcels, h, book, reason));
  }
  payNeeds(s);
  return out;
}

// ------------------------------------------------------------------ estates

/** The estate's clock from the last death: letters, the §6075(a) return, distribution after SCPA 1802's creditors' period; and its bill (levyEstate). */
function openEstate(s: GameState, parcels: ParcelTable, h: Holder, book: string[], diedM: number, reason: "estate" | "trust"): HolderEventListing[] {
  const st = lifeState(s, h.id);
  const lettersM = diedM + LETTERS_M, taxDueM = diedM + ESTATE_DUE_M;
  st.estate = { diedM, lettersM, taxDueM, distM: Math.max(lettersM + CREDITORS_M, taxDueM), reason };
  // a trust's bypass share is not in the life beneficiary's estate (§2044 reaches the marital share only)
  return levyEstate(s, parcels, h, book, st.estate, reason === "trust" ? 1 - (st.trust?.bShare ?? 0) : 1);
}

/** What the holder's book clears in a month after its debt service (its account's monthly net, streetLoans.ts payMonth). */
function monthlyNet(s: GameState, id: string): number {
  let svc = 0;
  for (const k in s.streetLoans ?? {}) {
    const x = s.streetLoans![k];
    if (x.holderId !== id) continue;
    const d = streetDebtService(s, x);
    svc += d.interest + d.amort;
  }
  return (s.holderCfads?.[id]?.cfads ?? 0) / 12 - svc;
}

/**
 * THE ESTATE'S BILL AND HOW IT IS PAID (design D9, PR 8.09).
 *
 * THE TAX: the book's net value at the death, its share in this estate
 * (`share`; a trust's bypass share is not), is the gross estate. The deeds
 * are taken as the whole estate (ρ = 1, design D9's fallback: the register
 * records no other wealth, so apportioning the tax to the real estate under
 * EPTL 2-1.8 leaves the deeds the whole of it) [D]. New York's tax and the
 * federal tax (holderFloor.ts estateTaxOn), with a first spouse's unused
 * exclusion (DSUE) ported. No §6166 deferral: renting buildings is not an
 * active trade or business [S: Rev. Rul. 2006-34].
 * THE COMMISSION: SCPA 2307 on the cash the executors collect and on what
 * they sell, nothing on deeds distributed in kind (scpaCommission).
 * THE LADDER, in order [D: cheapest money first]:
 *   1. the account, with what the book clears after debt service until the
 *      return is due (§6075(a), nine months);
 *   2. a Graegin loan against the book, when a desk will write it under the
 *      estate's own required return and has the room (streetLoans.ts
 *      holderBorrow); its interest to distribution is deducted (§2053;
 *      Estate of Graegin, T.C. Memo 1988-477) [S];
 *   3. the deeds whose sale gives up least of what keeping them is worth to
 *      the estate ((K − S)/S), until what they net funds the rest — the
 *      commission on each sale counted, the whole re-solved up to three times
 *      because the schedule is piecewise [M].
 * What waits for a sale is extended (§6161(a)(1), twelve months) with
 * interest from the return's date at the underpayment rate (§6621(a)(2)).
 * The bills are dated needs on the record: payNeeds pays them, the tax to the
 * treasury (estateTax, estateTaxInterest) and the commission to the
 * executors (executorCommission, x:fiduciary), and the reserve keeps them
 * (holderLife.ts datedNeeds).
 */
function levyEstate(
  s: GameState, parcels: ParcelTable, h: Holder, book: string[],
  clock: { diedM: number; taxDueM: number; distM: number }, share: number,
): HolderEventListing[] {
  const st = lifeState(s, h.id);
  const { V, D, cash } = navOf(s, parcels, h.id, book);
  const GE = Math.max(0, share * (V - D + cash));
  const dsue = st.dsue ?? 0;
  const avail = cash + Math.max(0, clock.taxDueM - s.month) * Math.max(0, monthlyNet(s, h.id));
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  let deduct = 0, borrowed = 0, tried = false;
  const sold: { bbl: string; S: number; debt: number }[] = [];
  let order: { bbl: string; S: number; K: number; debt: number }[] | null = null;
  let law = estateTaxOn(GE, clock.diedM, s, dsue);
  let comm = scpaCommission(cash, clock.diedM, s);
  for (let pass = 0; pass < 3; pass++) {
    const proceeds = sold.reduce((a, d) => a + d.S, 0);
    law = estateTaxOn(GE, clock.diedM, s, dsue, deduct);
    comm = scpaCommission(cash + proceeds, clock.diedM, s);
    let short = law.total + comm - avail - borrowed - sold.reduce((a, d) => a + Math.max(0, d.S - d.debt), 0);
    if (short <= 0) break;
    if (!tried) {
      tried = true;
      const hm = holderMind(s, h);
      const b = holderBorrow(s, parcels, h.id, book, short, s.econ.indexRate + hm.premiumPp, hm.ltvTarget);
      if (b.raised > 0) {
        borrowed = b.raised;
        deduct = b.raised * b.ratePct / 100 * Math.max(0, clock.distM - s.month) / 12;
        pass--;
        continue;
      }
    }
    if (!order) {
      order = book.filter((b) => !sold.some((d) => d.bbl === b)).map((bbl) => {
        const rec = resolveRec(parcels, s, bbl);
        const Vd = rec ? deedValueNow(s, rec, bbl) : 0;
        const S = Vd * (1 - c);
        const built = !!rec && rec.class !== "land" && rec.bldgArea > 0;
        const hv = built && rec ? holderView(s, rec, bbl, h.id) : null;
        const K = hv && rec ? keepOf(s, parcels, h, rec, hv.view, bbl) ?? S : S;
        return { bbl, S, K, debt: s.streetLoans?.[bbl]?.balance ?? 0 };
      }).sort((a, b) => (a.K - a.S) / Math.max(1, a.S) - (b.K - b.S) / Math.max(1, b.S));
    }
    while (short > 0 && order.length) {
      const d = order.shift()!;
      sold.push(d);
      short -= Math.max(0, d.S - d.debt);
    }
    if (!order.length) break;
  }
  const raisedNow = avail + borrowed;
  const total = law.total;
  const onTime = Math.min(total, Math.max(0, raisedNow));
  const ratePct = underpaymentRatePct(s);
  const needs = (st.needs ??= []);
  // the tax, from the return's date: what the account and the loan cover then, and the rest extended for the sales (§6161)
  if (onTime > 0) needs.push({ dueM: clock.taxDueM, usd: Math.round(onTime), ratePct, sinceM: clock.taxDueM, what: "estateTax", to: "the treasury" });
  const extendedM = total - onTime > 0 ? clock.taxDueM + ESTATE_EXTENSION_M : undefined;
  if (extendedM !== undefined) needs.push({ dueM: extendedM, usd: Math.round(total - onTime), ratePct, sinceM: clock.taxDueM, what: "estateTax", to: "the treasury" });
  // the commission, on the executors' accounting at distribution
  if (comm > 0) needs.push({ dueM: Math.max(s.month, clock.distM), usd: Math.round(comm), ratePct: 0, sinceM: clock.distM, what: "commission", to: "the executors" });
  const cf = s.holderCfads?.[h.id];
  if (cf) cf.cap += Math.round(total + comm);
  st.levy = {
    m: s.month, taxUsd: total, nyUsd: law.ny, commissionUsd: comm, borrowed: Math.round(borrowed),
    sold: sold.length, ...(extendedM !== undefined ? { extendedM } : {}),
  };
  if (total > 0 || sold.length) {
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${h.name}: the executors put the estate's tax at ${money(total)}`
        + (borrowed > 0 ? `, borrow against the buildings` : "")
        + (sold.length ? ` and sell ${sold.length === 1 ? "one building" : `${sold.length} buildings`} to pay it` : "") + ".",
    });
  }
  return sold.map((d) => ({ bbl: d.bbl, reason: "estate" as const, distress: false }));
}

/** What the holder's book is worth to its owners: the deeds' values less the notes, plus its account. */
function navOf(s: GameState, parcels: ParcelTable, id: string, book: string[]): { V: number; D: number; cash: number } {
  let V = 0, D = 0;
  for (const bbl of book) {
    const rec = resolveRec(parcels, s, bbl);
    if (rec) V += deedValueNow(s, rec, bbl);
    D += s.streetLoans?.[bbl]?.balance ?? 0;
  }
  return { V, D, cash: Math.max(0, s.holderCash?.[id] ?? 0) };
}

/**
 * THE BYPASS SHARE OF A DAY-ONE A/B TRUST [K: formula clause]: the first
 * decedent's exclusion that year over the estate then, at most all of it. The
 * estate then is read as the book today in real terms (estateTaxLaw states
 * the exclusion in this town's dollars today) [D], with the deeds the whole
 * estate (ρ = 1, design D9's fallback).
 */
function bypassShare(s: GameState, parcels: ParcelTable, h: Holder, book: string[], firstDiedM: number): number {
  const { V, D, cash } = navOf(s, parcels, h.id, book);
  const GE = Math.max(1, V - D + cash);
  return Math.min(1, estateTaxLaw(yearOfMonth(firstDiedM), s).exclusion / GE);
}

/**
 * A SINGLE-FAMILY OFFICE IS VIABLE from about $100M of assets [S~: EY,
 * "Family Office Guide" 2016; UBS/Campden, Global Family Office Report 2019:
 * a dedicated office's fixed cost, $1M+ a year, wants a book of $100M or
 * more], in 2019 dollars carried into this town's (statutoryDollars).
 */
const SFO_MIN_USD = 100e6;
const SFO_YEAR = 2019;

/**
 * THE ESTATE DISTRIBUTES IN KIND (design D10). Returns the deeds that go to
 * market: a buyout's least-cost sales, or the whole book when nobody keeps it.
 */
function distribute(s: GameState, parcels: ParcelTable, h: Holder, book: string[], reason: "estate" | "trust"): HolderEventListing[] {
  const st = lifeState(s, h.id);
  if (st.estate) st.estate.doneM = s.month;
  const L = livesOf(s, h);
  const heirs = L.heirs.filter((p) => aliveAt(p, s.month));
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const gen = st.gen + 1;
  // each deed: its value, its note, what a sale nets (on a stepped-up basis, no gain to tax), and each heir's keep
  const row = capitalRow("private_operator");
  const minds = heirs.map((_, j) => {
    const hid = `${h.id}:g${gen}:${j}`;
    return {
      capital: "private_operator" as const,
      premiumPp: holderPremiumPp(s, hid, "private_operator"),
      ltvTarget: Math.round((row.ltv[0] + (row.ltv[2] - row.ltv[0]) * founding(s, `hmind:${hid}`, "ltv")) * 100) / 100,
      ltvMax: row.ltv[2],
      plans: row.plans.filter((x) => INCOME_PLANS.has(x) || x === "reposition"),
      hid,
    };
  });
  const deeds = book.map((bbl) => {
    const rec = resolveRec(parcels, s, bbl);
    const V = rec ? deedValueNow(s, rec, bbl) : 0;
    const S = V * (1 - c);
    const debt = s.streetLoans?.[bbl]?.balance ?? 0;
    const built = !!rec && rec.class !== "land" && rec.bldgArea > 0;
    const hv = built && rec ? holderView(s, rec, bbl, h.id) : null;
    const K = minds.map((m) => (hv && rec ? holderPlanValues(s, parcels, m.hid, m, rec, hv.view)[0]?.value ?? S : S));
    return { bbl, V, S, debt, K };
  });
  const Stot = deeds.reduce((a, d) => a + d.S, 0);
  const keep = minds.map((_, j) => deeds.reduce((a, d) => a + d.K[j], 0) >= Stot);
  const keepers = heirs.filter((_, j) => keep[j]);
  const listAll = (why: HolderEventListing["reason"]) => {
    // the book goes to market whole: on the exit history the map's tell reads (8.12)
    (s.holderExit ??= {})[h.id] = s.month;
    return book.map((bbl) => ({ bbl, reason: why, distress: why !== "trust" }));
  };
  const turnOver = (people: LifePerson[], form: HolderForm) => {
    st.gen = gen;
    delete st.left;   // a new generation: nobody in it has left (8.19, 8.21)
    st.people = people.map((p, j) => ({ ...p, role: j === 0 ? "head" as const : "partner" as const }));
    st.heirs = people.length ? foundHeirs(s, h.id, gen, s.month, people[0]) : [];
    st.anchorM = s.month;
    st.form = form;
  };
  const form: HolderForm = h.kind === "estate" ? "settled" : h.kind === "developer" ? "developer" : "family";
  // NO HEIR, OR NONE WHO KEEPS: the executors sell (collateral heirs take cash).
  if (!keepers.length) {
    turnOver(heirs, form);
    s.news.unshift({ q: s.month, kind: "event", text: `${h.name}: the ${reason === "trust" ? "trustees" : "executors"} are selling — ${heirs.length ? "none of the heirs wants to keep" : "there are no close heirs to keep"} ${book.length === 1 ? "the building" : `the ${book.length} buildings`}.` });
    return listAll(reason);
  }
  const n = heirs.length, k = keepers.length;
  const V = deeds.reduce((a, d) => a + d.V, 0), D = deeds.reduce((a, d) => a + d.debt, 0);
  const cash = Math.max(0, s.holderCash?.[h.id] ?? 0);
  // THE SELLERS' SHARES AT VALUE: their part of the deeds' equity and of the estate's cash [D].
  const owed = Math.max(0, (n - k) / n * (V - D + cash));
  const fromCash = Math.min(cash, owed);
  if (fromCash > 0) {
    s.holderCash![h.id] = Math.round(cash - fromCash);
    mleg(s, `holder:${h.id}`, "cash", -Math.round(fromCash), "buyout", "x:proprietors");
  }
  let gap = owed - fromCash;
  // THE KEEPERS' OWN BORROWING against the book, to their kind of money's leverage (private_operator ltv target):
  // raised outside this town's books until 8.13 puts the desk rung on the ladder.
  const lead = minds[heirs.indexOf(keepers[0])];
  const capacity = Math.max(0, lead.ltvTarget * V - D);
  const out: HolderEventListing[] = [];
  if (gap > capacity) {
    // LEAST-COST SALES: the deeds the keepers lose least by selling ((K − S)/S, their best keep), until the net funds the gap.
    const best = (d: (typeof deeds)[number]) => Math.max(...keepers.map((p) => d.K[heirs.indexOf(p)]));
    const order = [...deeds].sort((a, b) => (best(a) - a.S) / Math.max(1, a.S) - (best(b) - b.S) / Math.max(1, b.S));
    let net = 0;
    for (const d of order) {
      if (net >= gap) break;
      out.push({ bbl: d.bbl, reason: "buyout", distress: false });
      net += Math.max(0, d.S - d.debt);
    }
    if (net < gap || out.length === book.length) {
      // NOTHING SHORT OF THE WHOLE BOOK FUNDS IT: a partition sale (RPAPL Art. 9).
      turnOver(heirs, form);
      s.news.unshift({ q: s.month, kind: "event", text: `${h.name}: the heirs cannot buy each other out, and the book goes to a partition sale.` });
      return listAll("estate");
    }
    // what the sales will pay the sellers, when they close
    (st.needs ??= []).push({ dueM: s.month, usd: Math.round(gap), ratePct: 0, sinceM: s.month, what: "buyout", to: "co-heirs" });
    const cf = s.holderCfads?.[h.id];
    if (cf) cf.cap += Math.round(gap);
    gap = 0;
  }
  turnOver(keepers, form);
  const kept = book.filter((b) => !out.some((o) => o.bbl === b));
  const keptNav = deeds.filter((d) => kept.includes(d.bbl)).reduce((a, d) => a + d.V - d.debt, 0) + Math.max(0, s.holderCash?.[h.id] ?? 0);
  const firm = keptNav >= statutoryDollars(SFO_MIN_USD, SFO_YEAR, s) ? seatHeirFirm(s, parcels, h, kept) : null;
  const who = keepers.length === 1 ? "one heir keeps" : `${keepers.length} heirs keep`;
  s.news.unshift({
    q: s.month, kind: "event",
    text: firm
      ? `${h.name} settled: ${who} ${kept.length === 1 ? "the building" : `${kept.length} buildings`} as ${firm.name}, a new competitor.`
      : `${h.name} settled: ${who} the book${n > k ? `, buying out ${n - k} ${n - k === 1 ? "sibling" : "siblings"}${out.length ? ` with the sale of ${out.length === 1 ? "one building" : `${out.length} buildings`}` : ""}` : ""}.`,
  });
  return out;
}

/**
 * THE HEIRS TAKE THE BOOK AS A FIRM, when the street has a seat for one: the
 * town has fewer building lessors than Census CBP counts for its population
 * now (rivals.ts investorSeats, step 2b PR4). The deeds go in kind, the notes
 * are assumed and the estate's account is its cash (streetLoans.ts
 * assumeStreetNotes).
 *
 * WHAT KIND OF MONEY IT IS (step 10.24a): the estate keeps the book as a
 * family office when it can carry it as one — its cash covers the firm's
 * reserve against the year's bills (rivals.ts positionOf) and its leverage
 * is inside a family office's ceiling (firmMind.ts CAPITAL family_office) —
 * and otherwise the heirs put it into a partnership with a value-add fund,
 * which brings the cash and the leverage tolerance the estate lacks [D: an
 * illiquid or over-levered estate recapitalises with an outside sponsor
 * rather than run a family office it cannot fund]. Either is founded by
 * foundMind. It was a dynasty profile's drawn trait sheet whatever the
 * estate's position.
 */
function seatHeirFirm(s: GameState, parcels: ParcelTable, h: Holder, kept: string[]): Rival | null {
  if (!kept.length || investorSeats(s) <= 0) return null;
  const st = lifeState(s, h.id);
  const id = `h:${h.id}:${s.month}`;
  let basis = 0;
  for (const b of kept) {
    const rec = resolveRec(parcels, s, b);
    if (rec) basis += deedValueNow(s, rec, b);
  }
  const fo = capitalRow("family_office");
  const firm: Rival = {
    id, name: h.name.replace(/ Estate$| Trust$| Family Trust$/, "") + " & Heirs",
    cash: 0, debt: 0, bbls: [...kept], targetLtv: fo.ltv[1],
    bornM: s.month, basis: Math.round(basis), aum: Math.round(basis),
    heldSince: Object.fromEntries(kept.map((b) => [b, s.month])),
    // inherited, not bought: its team has done no deal yet (rivals.ts teamLoad)
    deals: [], capital: "family_office",
  };
  (s.rivals ??= []).push(firm);
  firm.mind = foundMind(s, firm);
  assumeStreetNotes(s, h.id, firm, kept);
  const ltv = basis > 0 ? firm.debt / basis : firm.debt > 0 ? Infinity : 0;
  const keeps = firm.cash >= positionOf(s, parcels, firm).reserve && ltv <= fo.ltv[2];
  forgetPosition(s, firm);
  if (!keeps) {
    const va = capitalRow("value_add_fund");
    firm.capital = "value_add_fund";
    firm.targetLtv = Math.min(va.ltv[2], Math.max(va.ltv[1], ltv));
    firm.name = h.name.replace(/ Estate$| Trust$| Family Trust$/, "") + " Heirs Partners";
    firm.mind = foundMind(s, firm);
  }
  // The record opens at NAV with the inherited book at the estate's value
  // (an in-kind contribution enters at fair value; GIPS 2020) [S].
  openRecord(s, firm, Math.round(basis) - firm.debt + firm.cash);
  st.firmId = id;
  return firm;
}

// ------------------------------------------------------------------ partnerships

/** The legal rate on a §73 payout [S: NY CPLR 5004, 9% a year]. */
const LEGAL_RATE_PCT = 9;

/** A retiring general partner is paid out on the continuation agreement's date [K: a year on, the usual buy-sell term; §73 sets no date]. */
const RETIRE_PAYOUT_M = 12;

/**
 * A GENERAL PARTNER LEAVES (design D11, D19): dies, or retires. Equal shares
 * among the partners in it [K]. A retirement dissolves the partnership as a
 * death does [S: NY Partnership Law §62(1)(b), a partner's express will], the
 * rest carry on and owe the retiree its share by §73 — at the agreement's
 * date, not the decedent's return — and nothing steps up. Returns the deeds
 * the payout puts on the market.
 */
function partnerLeaves(s: GameState, parcels: ParcelTable, h: Holder, book: string[], p: LifePerson, others: LifePerson[], how: "death" | "retire"): HolderEventListing[] {
  const st = lifeState(s, h.id);
  st.dissolvedM = s.month;
  st.reviewM = s.month;
  if (how === "death") {
    // the decedent's share steps up (§743(b) with §754, or the dissolution's own distribution) [K: election made]
    stepUp(s, parcels, h, book, 1 / (others.length + 1));
    if (!others.length) {
      // the last partner: the partnership is the estate's to wind up
      return openEstate(s, parcels, h, book, p.diedM, "estate");
    }
  }
  const { V, D, cash } = navOf(s, parcels, h.id, book);
  const w = 1 / (others.length + 1);
  const payout = Math.max(0, w * (V - D + cash));
  // THE ESTATE'S ELECTION: the legal rate on its share, or the profits it earns (the book's cash flow over its equity) [D]
  const cfads = s.holderCfads?.[h.id]?.cfads ?? 0;
  const profitPct = 100 * Math.max(0, cfads) / Math.max(1, V - D + cash);
  const ratePct = Math.max(LEGAL_RATE_PCT, profitPct);
  // WHEN: at once if the partnership's money is cheaper than the legal rate, else at the decedent's return (§6075(a))
  const fund = fundingRatePct(s, parcels, book);
  const dueM = fund < LEGAL_RATE_PCT ? s.month : how === "death" ? p.diedM + ESTATE_DUE_M : s.month + RETIRE_PAYOUT_M;
  const payee = how === "death" ? "a late partner's estate" : "a retiring partner";
  // THE SURVIVORS' OWN BORROWING against the book, to their kind of money's leverage (raised outside this town's
  // books until 8.13 puts the desk rung on the ladder); the account then pays the rest when due.
  const funded = fundBuyout(s, parcels, h, book, payout, ratePct, dueM, payee, "buyout", { V, D, cash });
  if (funded.wound) {
    s.news.unshift({ q: s.month, kind: "event", text: `${h.name} is being wound up: a partner has ${how === "death" ? "died" : "retired"} and the others cannot pay ${how === "death" ? "the estate" : "the share"} out of anything short of the whole book.` });
    return funded.out;
  }
  const out = funded.out;
  if (others.length === 1) {
    // DOWN TO ONE PARTNER: a sole holder now, on that partner's own life
    st.gen += 1;
    delete st.left;   // a new generation: nobody in it has left (8.19, 8.21)
    st.people = [{ ...others[0], role: "head" }];
    st.heirs = foundHeirs(s, h.id, st.gen, s.month, others[0]);
    st.anchorM = s.month;
    st.form = "family";
  }
  s.news.unshift({
    q: s.month, kind: "event",
    text: `${h.name}: a partner has ${how === "death" ? "died, and the survivors are buying the estate out" : "retired, and the others are buying the share out"}${out.length ? ` — ${out.length === 1 ? "one building goes" : `${out.length} buildings go`} to market to pay for it` : ""}.`,
  });
  return out;
}

/**
 * A BUYOUT OWED ON A DATE, FUNDED (8.11, 8.19, 8.21): the payers' own
 * borrowing against the book to their kind of money's leverage (raised
 * outside this town's books), then the account when due; what neither
 * covers is met by the least-cost sales — the deeds whose sale gives up
 * least of what keeping them is worth ((K − S)/S on the holder's own
 * money) — until their net funds the gap; nothing short of the whole book
 * winds it up (every deed listed, reason "windup", or the event's own).
 */
function fundBuyout(
  s: GameState, parcels: ParcelTable, h: Holder, book: string[], payout: number, ratePct: number, dueM: number, to: string,
  reason: "buyout" | "divorce", nav: { V: number; D: number; cash: number },
): { out: HolderEventListing[]; wound: boolean } {
  const st = lifeState(s, h.id);
  const { V, D, cash } = nav;
  const c = streetSaleCost(1_000_000, s) / 1_000_000;
  const row = capitalRow("private_operator");
  const ltv = row.ltv[0] + (row.ltv[2] - row.ltv[0]) * founding(s, `hmind:${h.id}`, "ltv");
  const capacity = Math.max(0, ltv * V - D);
  const fromOutside = Math.min(payout, capacity);
  const owed = payout - fromOutside;
  const out: HolderEventListing[] = [];
  if (owed > 0) {
    (st.needs ??= []).push({ dueM, usd: Math.round(owed), ratePct, sinceM: s.month, what: "buyout", to });
    const cf = s.holderCfads?.[h.id];
    if (cf) cf.cap += Math.round(owed);
    const gap = owed - cash;
    if (gap > 0) {
      const deeds = book.map((bbl) => {
        const rec = resolveRec(parcels, s, bbl);
        const Vd = rec ? deedValueNow(s, rec, bbl) : 0;
        const S = Vd * (1 - c);
        const built = !!rec && rec.class !== "land" && rec.bldgArea > 0;
        const hv = built && rec ? holderView(s, rec, bbl, h.id) : null;
        const K = hv && rec ? keepOf(s, parcels, h, rec, hv.view, bbl) ?? S : S;
        return { bbl, S, K, debt: s.streetLoans?.[bbl]?.balance ?? 0 };
      }).sort((a, b) => (a.K - a.S) / Math.max(1, a.S) - (b.K - b.S) / Math.max(1, b.S));
      let net = 0;
      for (const d of deeds) {
        if (net >= gap) break;
        out.push({ bbl: d.bbl, reason, distress: false });
        net += Math.max(0, d.S - d.debt);
      }
      if (net < gap || out.length === book.length) {
        (s.holderExit ??= {})[h.id] = s.month;
        return { out: book.map((bbl) => ({ bbl, reason: reason === "buyout" ? "windup" as const : reason, distress: true })), wound: true };
      }
    }
  }
  return { out, wound: false };
}

/**
 * A DIVORCE (step 8 8.21, design D21), on the couple's founded clock
 * (holderLife.ts divorceMOf). The book is marital property and is divided
 * equitably [S: NY DRL §236(B)(5)]; half is the courts' usual division of a
 * long marriage's property [K]. The head, who runs the book, keeps it and
 * pays the spouse her half of its equity at the judgment, with the legal
 * rate on what waits [S: CPLR 5004, 9%] — a transfer between spouses incident
 * to a divorce recognises no gain and carries the basis over [S: §1041] —
 * from borrowing against the book, then the account, else by the least-cost
 * sales (reason "divorce"), else by selling the whole book. The spouse
 * leaves the holding; the head reviews what is left.
 */
function divorces(s: GameState, parcels: ParcelTable, h: Holder, book: string[], L: ReturnType<typeof livesOf>): HolderEventListing[] {
  const hi = L.principals.findIndex((p) => p.role === "head");
  const si = L.principals.findIndex((p) => p.role === "spouse");
  if (hi < 0 || si < 0 || !aliveAt(L.principals[hi], s.month) || !aliveAt(L.principals[si], s.month)) return [];
  const st = lifeState(s, h.id);
  if (!applyOnce(st, `v${L.gen}`)) return [];
  (st.left ??= []).push(si);
  st.reviewM = s.month;
  st.reviewWhy = "divorce";
  const nav = navOf(s, parcels, h.id, book);
  const payout = Math.max(0, 0.5 * (nav.V - nav.D + nav.cash));
  const funded = fundBuyout(s, parcels, h, book, payout, LEGAL_RATE_PCT, s.month, "a former spouse", "divorce", nav);
  st.divorce = { m: s.month, how: funded.out.length ? "sale" : "buyout" };
  s.news.unshift({
    q: s.month, kind: "event",
    text: funded.wound
      ? `${h.name}: a divorce settlement cannot be paid out of anything short of the whole book, and it is all going to market.`
      : `${h.name}: a divorce, and the family is buying the spouse's half out${funded.out.length ? ` — ${funded.out.length === 1 ? "one building goes" : `${funded.out.length} buildings go`} to market to pay for it` : ""}.`,
  });
  return funded.out;
}

/**
 * A MANAGING OWNER RETIRES (step 8 8.19, design D19), on its founded age
 * (holderLife.ts retireMOf). A general partner withdraws and is bought out
 * (partnerLeaves). An LLC member cannot withdraw [S: NY LLC Law §606, absent
 * a provision of the operating agreement] and stays a member; the company
 * keeps managing while any member still works. When the last manager stops
 * — a family's head, the last working member or partner — the holder hires
 * a manager (its keep now pays MGMT_FEE: selfManagementPV ends) and reviews
 * the whole book; a deed sells where the broker's value clears the floor on
 * those terms (sim.ts refreshListings, reason "retire").
 */
function retires(s: GameState, parcels: ParcelTable, h: Holder, book: string[], L: ReturnType<typeof livesOf>, j: number): HolderEventListing[] {
  const p = L.principals[j];
  if (!p || !aliveAt(p, s.month)) return [];
  const st = lifeState(s, h.id);
  const left = new Set(st.left ?? []);
  if (left.has(j) || !applyOnce(st, `r${L.gen}:${j}`)) return [];
  const working = managers(L).filter((k) => k !== j && !left.has(k) && aliveAt(L.principals[k], s.month) && retireMOf(s, h, L, k) > s.month);
  if (L.form === "general_partnership") {
    const inIt = L.principals.filter((q, k) => k !== j && !left.has(k) && aliveAt(q, s.month));
    if (inIt.length) {
      (st.left ??= []).push(j);
      const out = partnerLeaves(s, parcels, h, book, p, inIt, "retire");
      if (!working.length) { st.retiredM = s.month; st.reviewWhy = "retire"; }
      return out;
    }
  }
  if (working.length) return [];
  st.retiredM = s.month;
  st.reviewM = s.month;
  st.reviewWhy = "retire";
  s.news.unshift({ q: s.month, kind: "event", text: `${h.name} has retired from running its buildings and hired a manager; its book is under review.` });
  return [];
}

/** What the partnership's money costs: the cheapest desk in town on its biggest deed (rivalDebt.ts deskQuotes) [D]. */
function fundingRatePct(s: GameState, parcels: ParcelTable, book: string[]): number {
  let best: { V: number; rec: ParcelRecord } | null = null;
  for (const bbl of book) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const V = deedValueNow(s, rec, bbl);
    if (!best || V > best.V) best = { V, rec };
  }
  if (!best) return Infinity;
  const g = gradeOf(s, best.rec);
  const q = deskQuotes(s, best.V, noiAfterTaxYr(best.rec, s.econ, g, best.V), { klass: best.rec.class, condition: g });
  return q[0]?.ratePct ?? Infinity;
}

/** The holder's own keep on a deed (holderLife.ts holderKeepPlan's value), or null. */
function keepOf(s: GameState, parcels: ParcelTable, h: Holder, rec: ParcelRecord, view: DealView, bbl: string): number | null {
  return holderKeepPlan(s, parcels, h, rec, view, bbl)?.value ?? null;
}

/**
 * SUMS THE HOLDER OWES ON A DATE, paid from its account as they fall due
 * (its reserve kept them there, 8.07): a buyout's principal as "buyout" and
 * the interest run on it as "buyoutInterest", to the people paid (outside the
 * city's books, x:proprietors); an estate's tax and its interest to the
 * treasury (estateTax, estateTaxInterest, x:treasury); the executors'
 * commission to them (executorCommission, x:fiduciary, 8.09). A holder with nothing left in town pays what
 * it has, and the rest is the payees' loss.
 */
const NEED_LEGS: Record<import("./holderLife").DatedNeed["what"], [string, string, string]> = {
  buyout: ["buyout", "buyoutInterest", "x:proprietors"],
  estateTax: ["estateTax", "estateTaxInterest", "x:treasury"],
  commission: ["executorCommission", "executorCommission", "x:fiduciary"],
};
function payNeeds(s: GameState): void {
  for (const id in s.holderLife ?? {}) {
    const st = s.holderLife![id];
    if (!st.needs?.length) continue;
    const cash = s.holderCash ?? {};
    const keepNeeds: typeof st.needs = [];
    for (const n of st.needs) {
      if (n.dueM > s.month) { keepNeeds.push(n); continue; }
      const interest = n.usd * n.ratePct / 100 * Math.max(0, s.month - n.sinceM) / 12;
      const have = Math.max(0, cash[id] ?? 0);
      const pay = Math.min(have, n.usd + interest);
      if (pay > 0) {
        const toInt = Math.min(pay, interest);
        cash[id] = Math.round(have - pay);
        const [leg, intLeg, cp] = NEED_LEGS[n.what];
        if (toInt > 0) mleg(s, `holder:${id}`, "cash", -Math.round(toInt), intLeg, cp);
        mleg(s, `holder:${id}`, "cash", -Math.round(pay - toInt), leg, cp);
      }
      const left = n.usd + interest - pay;
      if (left < 1) continue;
      // still owed: the rest carries from today at its rate
      const still = s.streetDeedHolder ? Object.values(s.streetDeedHolder).includes(id) : true;
      if (still) keepNeeds.push({ ...n, usd: Math.round(left), sinceM: s.month });
    }
    st.needs = keepNeeds;
  }
}

/** The deeds whose holders review their books this month on an event (a death, 8.08 on): the review runs whatever the hold clock says. */
export function eventReviews(s: GameState, parcels: ParcelTable): Set<string> {
  const out = new Set<string>();
  let ids: string[] | null = null;
  for (const id in s.holderLife ?? {}) if (s.holderLife![id].reviewM === s.month) (ids ??= []).push(id);
  if (!ids) return out;
  const bookOf = bookIndex(s, parcels);
  for (const id of ids) for (const b of bookOf(id)) out.add(b);
  return out;
}
