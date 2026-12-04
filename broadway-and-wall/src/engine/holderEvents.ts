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
 *
 * Nothing here reads or advances an RNG stream (test/rng-discipline.mjs
 * RNG_FREE): a death is a pure function of the seed and the holder
 * (holderLife.ts livesOf), and what follows from it is law and arithmetic.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { register, holdingsOf, type Holder } from "./owners";
import { livesOf, lifeAnchorOf, type HolderLifeState, type LifePerson } from "./holderLife";
import { holderBasis, estateTaxLaw, yearOfMonth } from "./holderFloor";
import { resolveRec, assetValue } from "./value";
import { gradeOf } from "./rivals";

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
  return `${s.seed}|${lifeAnchorOf(s)}|${n}|${gens}`;
}
function deathsAt(s: GameState, parcels: ParcelTable, m: number): { h: Holder; i: number }[] {
  const reg = register(s, parcels);
  const key = idxKey(s, reg.length);
  if (!IDX || IDX.key !== key) {
    const at = new Map<number, { id: string; i: number }[]>();
    for (const h of reg) {
      if (h.kind === "institution" || h.kind === "lender") continue;
      const L = livesOf(s, h);
      L.principals.forEach((p, i) => {
        if (p.diedM <= L.anchorM) return;
        const a = at.get(p.diedM);
        if (a) a.push({ id: h.id, i }); else at.set(p.diedM, [{ id: h.id, i }]);
      });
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
  reason: "estate" | "buyout" | "windup" | "trust";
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
  if (!deaths.length) return out;
  const bookOf = bookIndex(s, parcels);
  for (const { h, i } of deaths) {
    const L = livesOf(s, h);
    const p = L.principals[i];
    if (!p) continue;
    const book = bookOf(h.id);
    // a name with nothing in town: its people's lives are not news here
    if (!book.length) continue;
    const st = lifeState(s, h.id);
    if (!applyOnce(st, `d${L.gen}:${i}`)) continue;
    const others = L.principals.filter((q, j) => j !== i && aliveAt(q, s.month));
    if ((L.form === "family" || L.form === "developer") && (p.role === "head" || p.role === "spouse") && others.some((q) => q.role === "head" || q.role === "spouse")) {
      // A COUPLE'S FIRST DEATH: to the survivor, no tax (§2056), half stepped up (§2040(b)), the unused exclusion ported (DSUE).
      stepUp(s, parcels, h, book, 0.5);
      st.dsue = Math.round(estateTaxLaw(yearOfMonth(s.month), s).exclusion);
      st.reviewM = s.month;
      continue;
    }
    if (L.form === "llc" && others.length) {
      // AN LLC MEMBER: the estate is an assignee, no dissolution; the member's share steps up (§743(b), §754) [K: equal shares].
      stepUp(s, parcels, h, book, 1 / Math.max(1, L.principals.length));
      st.reviewM = s.month;
      continue;
    }
  }
  return out;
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
