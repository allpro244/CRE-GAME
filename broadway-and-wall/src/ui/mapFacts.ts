// THE MAP'S FACTS: what the badges, the negotiation callout and the event pops say and where,
// read off the game. Moved out of src/map (Badges.tsx, EventPops.tsx) so the Godot shell's
// overlays (src/godot) and the old map draw the same chips from the same code; nothing here
// imports a map library.
import { dueWords } from "@/ui/workoutDate";
import { nativeReadsVersion } from "@/iface/runtime";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { loiNeedsPrincipal } from "@/iface/gen/leasing";
import { usd } from "@/ui/format";
import type { ParcelTable, Adjacency } from "@/data/types";

export type BadgeCls = "danger" | "warn" | "accent" | "neutral";
export type BadgeRoute = "debt" | "property" | "leasing" | "deals" | "focus";
export interface Badge {
  bbl: string;
  /** The word on the chip; `label` replaces it on hover. */
  tag: string;
  cls: BadgeCls;
  label: string;
  route: BadgeRoute;
  /** Severity — lower is worse. Decides which fact wins a crowded parcel. */
  rank: number;
}

// One badge per parcel, worst fact first. A building can be in a workout AND
// carry letters AND face a balloon; the chip shows the thing that costs the
// most to ignore. Meaning is never carried by colour alone: every chip says
// its fact in a word, so the chips read in monochrome too.
const RANK_WORKOUT = 0;
const RANK_COVENANT = 1;
const RANK_BALLOON_NEAR = 2;
const RANK_LOI = 3;
const RANK_BALLOON_FAR = 4;
const RANK_ROLLOVER = 5;
const RANK_DELIVERY = 6;

// More chips than this and the skyline becomes a table. Severity decides who
// keeps their pin; a delivery countdown yields to a foreclosure file.
export const MAX_BADGES = 48;

// Below this the parcels are too small to own a chip — same idea as the
// station labels, which only come up once the streets are readable.
export const BADGE_MIN_ZOOM = 14;

/**
 * Everything on the player's book that deserves a pin. Pure read: the
 * conditions are the same tests the desks run — loan.sweep is the Debt page's
 * SWEPT flag, loiNeedsPrincipal is the Deals queue's own filter, the 12-month
 * roll window is the one the Deals desk lists expiring tenants with. Nothing
 * here is re-derived; a chip and its desk can never disagree.
 */
export function badgesFor(g: GameState, parcels: ParcelTable): Badge[] {
  const m = g.month;
  const best = new Map<string, Badge>();
  const put = (b: Badge) => {
    if (!parcels[b.bbl]) return; // merged ghosts and stale keys get no pin
    const cur = best.get(b.bbl);
    if (!cur || b.rank < cur.rank) best.set(b.bbl, b);
  };

  for (const h of Object.values(g.holdings)) {
    const w = g.workouts?.[h.bbl];
    if (w) {
      put({
        bbl: h.bbl, tag: "Default", cls: "danger", route: "property", rank: RANK_WORKOUT,
        label: dueWords(g, w),
      });
    }
    if (h.loan) {
      if (h.loan.sweep || (h.loan.breachMs ?? 0) > 0) {
        put({
          bbl: h.bbl, tag: "Covenant", cls: "danger", route: "debt", rank: RANK_COVENANT,
          // a breach is not a sweep yet: the cash is kept only once `sweep` is on
          label: h.loan.sweep
            ? "Covenant failed, cash sweep on"
            : "Covenant failed, cash sweep may start",
        });
      }
      const mo = h.loan.maturityM - m;
      // Eighteen months is when a refinancing conversation starts; six is when
      // it stops being a conversation. Same window the mesh notice boards use.
      // The months left ride the chip so the tier survives monochrome.
      if (mo <= 6) {
        put({
          bbl: h.bbl, tag: `Loan ${mo} mo`, cls: "danger", route: "debt", rank: RANK_BALLOON_NEAR,
          label: `Loan due ${monthLabel(h.loan.maturityM)}, ${mo} mo`,
        });
      } else if (mo <= 18) {
        put({
          bbl: h.bbl, tag: `Loan ${mo} mo`, cls: "warn", route: "debt", rank: RANK_BALLOON_FAR,
          label: `Loan due ${monthLabel(h.loan.maturityM)}, ${mo} mo`,
        });
      }
    }
    // Rollover cluster: over a third of the leased feet ending inside a year.
    // Holdovers count as ending — a tenant past their date is the roll risk,
    // not the escape from it. Ground-leased fees are the lessee's problem.
    if (!h.groundLeased && h.tenants.length) {
      let leased = 0, ending = 0;
      for (const t of h.tenants) {
        leased += t.sf;
        if (t.endM - m <= 12) ending += t.sf;
      }
      if (leased > 0 && ending / leased > 0.35) {
        put({
          bbl: h.bbl, tag: "Expirations", cls: "warn", route: "leasing", rank: RANK_ROLLOVER,
          label: `${Math.round((100 * ending) / leased)}% of commercial leases expire within 12 mo`,
        });
      }
    }
  }

  // Letters that are actually waiting on the principal — the agent's paper
  // stays off the skyline, exactly as it stays out of the Deals queue.
  const letters = new Map<string, number>();
  for (const l of g.lois ?? []) {
    if (loiNeedsPrincipal(g, l)) letters.set(l.bbl, (letters.get(l.bbl) ?? 0) + 1);
  }
  for (const [bbl, n] of letters) {
    put({
      bbl, tag: n === 1 ? "LOI" : `${n} LOIs`, cls: "accent", route: "deals", rank: RANK_LOI,
      label: `${n === 1 ? "LOI needs" : `${n} LOIs need`} an answer`,
    });
  }

  for (const d of Object.values(g.developments ?? {})) {
    put({
      bbl: d.bbl, tag: "Building", cls: "neutral", route: "focus", rank: RANK_DELIVERY,
      label: `Under construction, delivers ${monthLabel(d.deliverM)}`,
    });
  }

  return [...best.values()]
    .sort((a, b) => a.rank - b.rank || (a.bbl < b.bbl ? -1 : 1))
    .slice(0, MAX_BADGES);
}

/**
 * The anchored callout on the selected parcel, when there is a negotiation
 * live on it: a contract clock, an owner's number, or a letter with a date on
 * it. One line, and every figure in it is the state's own — theirPrice is what
 * the Deals page prints, never a re-derivation.
 */
export interface Callout { bbl: string; text: string }
export function calloutFor(g: GameState, bbl: string | null, parcels: ParcelTable): Callout | null {
  if (!bbl || !parcels[bbl]) return null;
  const t = g.talks?.[bbl];
  if (t) {
    if (t.agreed) {
      return { bbl, text: `Under contract at ${usd(t.agreedPrice ?? t.theirPrice)}, close by ${monthLabel((t.closeByM ?? g.month + 1) - 1)}` };
    }
    return { bbl, text: `Seller asks ${usd(t.theirPrice)}, round ${t.round} of ${t.maxRounds}` };
  }
  // A live approach where the owner has named a number. The reserve is the
  // one figure that must never surface here or anywhere — only the ask.
  const a = g.approaches?.[bbl];
  if (a && !a.refused && !g.holdings[bbl] && a.ask !== undefined) {
    return { bbl, text: `Owner asks ${usd(a.ask)}` };
  }
  // Same filter as the chip layer and the Deals queue — the agent's paper
  // does not summon the principal from the map either.
  const onIt = (g.lois ?? []).filter((l) => l.bbl === bbl && loiNeedsPrincipal(g, l));
  if (onIt.length) {
    const first = onIt.reduce((p, c) => (c.expiresM < p.expiresM ? c : p));
    return {
      bbl,
      text: onIt.length === 1
        ? `LOI: answer by ${monthLabel(first.expiresM - 1)}`
        : `${onIt.length} LOIs: answer first by ${monthLabel(first.expiresM - 1)}`,
    };
  }
  return null;
}

// The badge walk is holdings-cheap but the store ticks on every click, so the
// list is memoised on the game object's identity — the same discipline as
// mapPaintSig. A clone that changed nothing a badge reads still recomputes
// once, and the signature below keeps that from touching the DOM.
let memoGame: GameState | null = null;
let memoParcels: ParcelTable | null = null;
let memoBadges: Badge[] = [];
let memoReads = -1;
export function cachedBadges(g: GameState, parcels: ParcelTable): Badge[] {
  if (g !== memoGame || parcels !== memoParcels || memoReads !== nativeReadsVersion()) {
    memoBadges = badgesFor(g, parcels);
    memoGame = g;
    memoParcels = parcels;
    memoReads = nativeReadsVersion();
  }
  return memoBadges;
}

// Markers are torn down and rebuilt only when this string changes — the
// dynSigRef pattern. It encodes everything the DOM shows, so a stable
// signature is a proof the chips are already right.
export const badgeSig = (badges: Badge[], co: Callout | null) =>
  badges.map((b) => `${b.bbl}·${b.tag}·${b.cls}·${b.label}`).join("|")
  + (co ? `§${co.bbl}·${co.text}` : "");

export function routeTo(b: Badge) {
  const st = useStore.getState();
  st.focus(b.bbl);
  if (b.route !== "focus") st.setPage(b.route);
}


// ---- the event pops (EventPops.tsx) ----

export type Pop = { bbl: string; text: string; cls: "good" | "bad" | "info" };

export const MAX_POPS = 14;
export const LIFE_MS = 5200;

const kSf = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k sf` : `${Math.round(n).toLocaleString()} sf`);

export function popsFor(prev: GameState, next: GameState, parcels: ParcelTable, adjacency: Adjacency | null): Pop[] {
  const out: Pop[] = [];
  const lo = prev.month + 1, hi = next.month;
  const inside = (m?: number) => m !== undefined && m >= lo && m <= hi;
  for (const h of Object.values(next.holdings)) {
    const before = prev.holdings[h.bbl];
    if (!before) { out.push({ bbl: h.bbl, text: "Bought", cls: "info" }); continue; }
    const signed = h.tenants.filter((t) => inside(t.startM) && t.startM > h.boughtM).reduce((a, t) => a + t.sf, 0);
    if (signed > 0) out.push({ bbl: h.bbl, text: `Leased ${kSf(signed)}`, cls: "good" });
    const names = new Set(h.tenants.map((t) => t.name));
    const gone = before.tenants.filter((t) => !names.has(t.name)).reduce((a, t) => a + t.sf, 0);
    if (gone > 0 && signed === 0) out.push({ bbl: h.bbl, text: `Move-out ${kSf(gone)}`, cls: "bad" });
    if (prev.developments?.[h.bbl] && !next.developments?.[h.bbl]) out.push({ bbl: h.bbl, text: "Delivered", cls: "good" });
  }
  for (const e of next.exits ?? []) {
    if (!inside(e.soldM) || prev.holdings[e.bbl] === undefined) continue;
    out.push({ bbl: e.bbl, text: `Sold ${usd(e.price)}`, cls: e.forced ? "bad" : "good" });
  }
  // A trade on a lot that touches one of yours: the comp that will reprice you.
  if (adjacency) {
    const mine = new Set(Object.keys(next.holdings));
    for (const n of next.news ?? []) {
      if (!inside(n.q) || n.kind !== "deal" || !n.bbl || mine.has(n.bbl)) continue;
      if (!(adjacency[n.bbl] ?? []).some((b) => mine.has(b))) continue;
      out.push({ bbl: n.bbl, text: "Neighbor sold", cls: "info" });
    }
  }
  const seen = new Set<string>();
  return out.filter((p) => parcels[p.bbl] && !seen.has(p.bbl + p.text) && seen.add(p.bbl + p.text)).slice(0, MAX_POPS);
}

