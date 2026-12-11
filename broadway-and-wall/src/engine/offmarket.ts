/**
 * THE STREET'S ACQUISITIONS DESKS (2026-10-10; on the negotiation protocol
 * since step 5 PR12a, firmDeals.ts; who rings whom rebuilt in step 6.14).
 *
 * Firms bought what was listed and nothing else. The off-market call — ring
 * the owner of a building that is not for sale and ask — was the player's
 * alone, though it is how a large share of small and mid-market property
 * actually trades (a third to a half, on the brokerage industry's own
 * accounts), and the firms the player competes with are ringing the same
 * owners. This module is who rings whom; what is said is firmDeals.ts.
 *
 *  - LEADS (facts, built once a month, shared). A private owner whose loan
 *    on the register falls due within REFI_LEAD_M and would not refinance
 *    (the street desks' proceeds on its value and income are under the
 *    balance); a private loan on watch or in default (a notice of default is
 *    recorded); a listing that came off the tape unsold in the last
 *    WITHDRAWN_LEAD_M (s.withdrawn). A firm's own leads: the deeds next to
 *    its own dirt (an assembly), and a deed it has dealt on before whose door
 *    has reopened. An estate or a partnership is a legal form held from the
 *    start, not an event, and is no lead.
 *  - WHO HEARS FIRST. A firm's own leads are its alone. A public lead is
 *    heard in its first month by the firms holding a deed in its district
 *    (their presence there), and by every firm from the next month (as a
 *    listing is premarketed first, beliefs.ts PREMARKET_M). No draw.
 *  - KNOCKS. What is left of the desk's month (its team's looks, L; rivals.ts
 *    teamOf) after the leads goes on cold knocks: each picks a district in
 *    proportion to the firm's deeds there plus one [M: a Laplace prior over
 *    the town], then a deed uniformly within it, on the "reach" stream —
 *    who hears of what, weighted by where the firm is. That is the one
 *    draw here, and the mechanism audit files it as allowed ("hears").
 *  - SCREEN AND NAPKIN. Each lead or knock must be a deed its mandate has a
 *    plan for (plans.ts boxAdmits), over its minimum ticket, and a cheque its
 *    deployable equity covers at its own leverage. Ranked on the napkin: the
 *    building's income over the price the owner would expect (propmarket.ts
 *    anchoredAsk: the appraisal, or a loss-averse owner's basis; the owner's
 *    own floor is private) less the firm's own rate (plans.ts
 *    firmAssetRate); a lease-up mandate's income is the building let, over
 *    the price plus the catch-up work (dev.ts catchUpCapex). Only a napkin
 *    over zero is valued, at most L, in order: its best plan's value
 *    (plans.ts firmLimit).
 *  - THE CALL. The best headroom (its value over the expected price) is rung
 *    while the team has room for another deal and the equity fits what it
 *    can deploy. What the owner says is the player's rule (actions.ts
 *    ownerAnswersCall) and the talk is the one rulebook (firmDeals.ts).
 *  - A DOOR IT LEFT. A deed a firm walked from, or whose owner had nothing to
 *    say, is not rung again before the firm's next planning year
 *    (firmDeals.ts chaseEnds) — unless the owner named a number
 *    (Rival.namedAsk, a fact the firm keeps; never the player's relations,
 *    owners.ts offend) and the firm's fresh value now reaches it.
 *
 * Gone (step 6.14): the call rate (CALLS_MO 0.6 x appetite x credit x reach x
 * deploy pressure) and its hashed phase, the 8 doors a call (SAMPLE) and the
 * home-turf share of them, the style's hunting table, the trait sheet's fit,
 * and the capacity line (aum x 0.6 + cash x 4).
 */
import { ownerFirm } from "./firms";
import type { Adjacency, ParcelRecord, ParcelTable } from "@/data/types";
import type { Condition, GameState, Rival } from "./types";
import { rng } from "./market";
import { assetValue, condIdxForGrade, initialCondition, noiYr, resolveRec } from "./value";
import { isCivicLand } from "./demand";
import { holderOf, type Holder } from "./owners";
import { livingRivals, dealRoom, dealLtvCap, ticketOf, positionOf, staffOf, exiting, REFI_LEAD_M } from "./rivals";
import { tableVersion } from "./tableVersion";
import { negId } from "./negotiation";
import { mindOf } from "./firmMind";
import { boxAdmits, buildEquityOf, firmLimit, firmAssetRate, ownReadOf, streetReader } from "./plans";
import { anchoredAsk, BUY_CLOSING, dealView, type DealView } from "./propmarket";
import { catchUpCapex } from "./dev";
import { streetRefiProceeds } from "./debt";

/** A listing that came off the tape unsold is a lead for this long [S~: the year a broker works its expired listings]. */
export const WITHDRAWN_LEAD_M = 12;

// per cut of the table (tableVersion.ts): a plat's lots and a split's pieces are deeds with owners to ring
let keyCache: { p: ParcelTable; v: number; districts: string[]; byDistrict: Map<string, string[]> } | null = null;
function lotIndex(parcels: ParcelTable) {
  if (keyCache?.p !== parcels || keyCache.v !== tableVersion(parcels)) {
    const byDistrict = new Map<string, string[]>();
    for (const k of Object.keys(parcels)) { const d = parcels[k]?.district; if (d) (byDistrict.get(d) ?? byDistrict.set(d, []).get(d)!).push(k); }
    keyCache = { p: parcels, v: tableVersion(parcels), districts: [...byDistrict.keys()].sort(), byDistrict };
  }
  return keyCache;
}

/** One desk's call this month: the firm, the deed, its holder, and the firm's limit on it (firmLimit). */
/** `keep`: the equity its plan must keep past the closing (plans.ts buildEquityOf; firmDeals.ts limitToday). */
export interface DeskCall { r: Rival; rec: ParcelRecord; held: Holder; max: number; keep?: number }

/** Why a deed is in front of a firm this month. */
export type LeadKind = "refi" | "default" | "withdrawn" | "adjacent" | "dealt" | "knock";

/**
 * THE TOWN'S PUBLIC LEADS THIS MONTH (step 6.14): deeds whose owner the
 * record says may sell — a loan due within REFI_LEAD_M that would not
 * refinance, a loan on watch or in default, a listing that came off the tape
 * unsold within WITHDRAWN_LEAD_M. Stamps the month each was first a lead
 * (s.leadSeen) and forgets the ones that are no longer. Mutates `s`.
 */
export function publicLeads(s: GameState): Map<string, { kind: LeadKind; since: number }> {
  const out = new Map<string, { kind: LeadKind; since: number }>();
  const t = s.month;
  for (const x of Object.values(s.streetLoans ?? {})) {
    if (x.status === "watch" || x.status === "default") { out.set(x.bbl, { kind: "default", since: t }); continue; }
    if (x.maturityM - t > REFI_LEAD_M || x.maturityM < t) continue;
    if (streetRefiProceeds(s, x.value, x.noiYr, 0.95).principal < x.balance) out.set(x.bbl, { kind: "refi", since: t });
  }
  for (const [bbl, w] of Object.entries(s.withdrawn ?? {})) {
    if (t - w.m > WITHDRAWN_LEAD_M) { delete s.withdrawn![bbl]; continue; }
    if (!out.has(bbl)) out.set(bbl, { kind: "withdrawn", since: t });
  }
  const seen = (s.leadSeen ??= {});
  for (const b of Object.keys(seen)) if (!out.has(b)) delete seen[b];
  for (const [b, l] of out) l.since = (seen[b] ??= t);
  return out;
}

/**
 * What any desk reads of a deed this month: public facts, shared by every firm.
 * The building's view (`view`, dealView with no loan: it only screens the mandate)
 * is read only for a firm whose ticket and purse the ask passes (perf,
 * 2026-12-04): most deeds a desk knocks on fail those first, and nothing the
 * view reads (the tape, your desks, the economy, the lenders) is written
 * while the desks make their calls. `undefined` until read.
 */
interface DeedRead { rec: ParcelRecord; held: Holder; grade: Condition; ask: number; view?: DealView | null; land: boolean }

/**
 * THE CALLS THE DESKS MAKE THIS MONTH: who rings which owner (step 6.14).
 * What is said is firmDeals.ts openApproach. Mutates the firms' door
 * memory, the town's lead stamps and the "reach" stream.
 */
export function deskCalls(s: GameState, parcels: ParcelTable, adjacency?: Adjacency): DeskCall[] {
  const out: DeskCall[] = [];
  const idx = lotIndex(parcels);
  if (!idx.districts.length) return out;
  const t = s.month;
  const leads = publicLeads(s);
  const listed = new Set(s.listings.map((l) => l.bbl));
  const building = new Set((s.cityJobs ?? []).map((j) => j.bbl));
  // the deed's public read, once a month for every desk
  const reads = new Map<string, DeedRead | null>();
  const street = streetReader("street");
  const readOf = (bbl: string): DeedRead | null => {
    let d = reads.get(bbl);
    if (d !== undefined) return d;
    d = null;
    if (ownerFirm(s, bbl) === null && !isCivicLand(s, bbl) && !listed.has(bbl) && !s.developments[bbl] && !building.has(bbl)
      && t - (s.lastTradeM?.[bbl] ?? -999) >= 24) {
      const rec = resolveRec(parcels, s, bbl);
      const held = rec && rec.lotArea > 0 ? holderOf(s, parcels, bbl) : null;
      if (rec && held) {
        const grade = initialCondition(rec);
        const land = rec.class === "land" || !(rec.bldgArea > 0);
        // WHAT THE DESK EXPECTS THE OWNER TO WANT (2026-12-05): the street's read of the deed (a broker's
        // opinion: plans.ts streetReader, the survey through the house shop, at the condition its age shows
        // from the kerb), anchored on what the owner paid; dirt at the land tape. The owner's own number is
        // its own (firmDeals.ts openApproach); this was the appraisal (assetValue), which no caller reads.
        const ask = anchoredAsk(s, rec, land ? assetValue(rec, s.econ, grade) : ownReadOf(s, street, rec, bbl, 0, grade));
        if (ask > 0) d = { rec, held, grade, ask, land, view: land ? null : undefined };
      }
    }
    reads.set(bbl, d);
    return d;
  };
  const leadDistrict = new Map<string, string | undefined>();
  for (const b of leads.keys()) leadDistrict.set(b, resolveRec(parcels, s, b)?.district);

  for (const r of livingRivals(s)) {
    // a firm selling its whole book against a deadline rings nobody (rivals.ts exiting)
    if (r.stressMs || exiting(r)) continue;
    let room = dealRoom(s, r);
    if (!(room > 0)) continue;
    const L = Math.max(1, Math.floor(staffOf(s, r).L));
    const m = mindOf(s, r);
    const own = new Set(r.bbls);
    const present = new Map<string, number>();
    for (const b of r.bbls) { const d = resolveRec(parcels, s, b)?.district; if (d) present.set(d, (present.get(d) ?? 0) + 1); }
    // a door it left stays shut until its next planning year, unless the owner named a number it may now reach
    const shut = (bbl: string) => (r.doors?.[bbl] ?? 0) > t && r.namedAsk?.[bbl] === undefined;
    const seen = new Set<string>();
    const cand: string[] = [];
    const add = (bbl: string) => {
      if (seen.has(bbl) || own.has(bbl)) return;
      seen.add(bbl);
      cand.push(bbl);
    };
    // its own leads: next to its own dirt (an assembly), and a deed it dealt on whose door has reopened
    if (adjacency) {
      for (const b of r.bbls) {
        if (resolveRec(parcels, s, b)?.class !== "land") continue;
        for (const n of adjacency[b] ?? []) add(s.merged?.[n] ?? n);
      }
    }
    for (const b of Object.keys(r.namedAsk ?? {}).sort()) add(b);
    for (const [b, until] of Object.entries(r.doors ?? {}).sort((x, y) => (x[0] < y[0] ? -1 : 1))) if (until <= t) { add(b); delete r.doors![b]; }
    // the public leads it hears: in a lead's first month where the firm is present, from the next month all
    for (const [b, l] of leads) {
      const d = leadDistrict.get(b);
      if (l.since === t && !(d && present.has(d))) continue;
      add(b);
    }
    const deployable = positionOf(s, parcels, r).deployable;
    const lev = dealLtvCap(s, r);
    const ticket = ticketOf(s, parcels, r);
    const rate = firmAssetRate(s, r);
    const letUp = m.box.plans.includes("lease_up_hold") || m.box.plans.includes("lease_up_sell");
    type Napkin = { d: DeedRead; nap: number };
    const napkins: Napkin[] = [];
    const screen = (bbl: string): Napkin | null => {
      if (shut(bbl)) return null;
      const d = readOf(bbl);
      if (!d || d.ask < ticket || d.ask * (1 + BUY_CLOSING - lev) > deployable) return null;
      if (s.negs?.[negId(bbl, { k: "firm", id: r.id })]?.state === "open") return null;
      // the view screens the mandate (boxAdmits: the grade, the empty space, the let share), never the loan: no desk is asked (dealView noLoan)
      if (!d.land && d.view === undefined) d.view = dealView(s, d.rec, bbl, d.ask, d.grade, undefined, false, false, undefined, true);
      if (d.land ? !boxAdmits(s, parcels, r, d.rec) : !d.view || !boxAdmits(s, parcels, r, d.rec, d.view)) return null;
      // THE NAPKIN [D]: the building's income over the price, less the firm's own rate. Dirt
      // earns nothing until it is built on: a lot its mandate builds or banks goes to its number.
      let nap = 1;
      if (!d.land) {
        if (letUp) {
          const cu = catchUpCapex(d.rec, condIdxForGrade({ month: t, deedCond: s.deedCond }, d.rec, d.grade), s.econ.costIdx ?? 1, s.econ.m ?? t);
          nap = noiYr(d.rec, s.econ, d.grade, true) / (d.ask + cu) - rate;
        } else nap = noiYr(d.rec, s.econ, d.grade) / d.ask - rate;
      }
      return nap > 0 ? { d, nap } : null;
    };
    for (const b of cand) { const n = screen(b); if (n) napkins.push(n); }
    // KNOCKS: the looks left after the leads, each on the "reach" stream
    const knocks = Math.max(0, L - napkins.length);
    if (knocks > 0) {
      const ds = idx.districts;
      const w = ds.map((d) => (present.get(d) ?? 0) + 1);
      const W = w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < knocks; i++) {
        // one uniform picks the district by its weight and, from what is left of it, the deed within it [M]
        let u = rng(s, "reach") * W, k = 0;
        while (k < ds.length - 1 && u >= w[k]) { u -= w[k]; k++; }
        const pool = idx.byDistrict.get(ds[k])!;
        const bbl = pool[Math.min(pool.length - 1, Math.floor((u / w[k]) * pool.length))];
        if (seen.has(bbl) || own.has(bbl)) continue;
        seen.add(bbl);
        const n = screen(bbl);
        if (n) napkins.push(n);
      }
    }
    if (!napkins.length) continue;
    napkins.sort((a, b) => b.nap - a.nap || (a.d.rec.bbl < b.d.rec.bbl ? -1 : 1));
    // VALUED: its best plan's number, on at most L, in napkin order
    const valued: { d: DeedRead; max: number; keep: number }[] = [];
    for (const n of napkins.slice(0, L)) {
      const bbl = n.d.rec.bbl;
      const lim = firmLimit(s, parcels, r, n.d.rec);
      const max = lim?.max ?? 0;
      const named = r.namedAsk?.[bbl];
      if (named !== undefined) {
        // the owner's named number: re-called only once its fresh value reaches it
        if (max < named) continue;
        delete r.namedAsk![bbl];
        if (r.doors) delete r.doors[bbl];
      }
      if (max > n.d.ask) valued.push({ d: n.d, max, keep: buildEquityOf(s, r, lim!.plan.inputs.build ?? 0) });
    }
    valued.sort((a, b) => (b.max - b.d.ask) - (a.max - a.d.ask) || (a.d.rec.bbl < b.d.rec.bbl ? -1 : 1));
    // THE CALLS: the best headroom first, while the team has room and the equity fits
    let free = deployable;
    for (const v of valued) {
      if (!(room > 0)) break;
      const eq = v.d.ask * (1 + BUY_CLOSING - lev);
      if (eq > free) continue;
      out.push({ r, rec: v.d.rec, held: v.d.held, max: v.max, keep: v.keep });
      free -= eq;
      room--;
    }
  }
  return out;
}
