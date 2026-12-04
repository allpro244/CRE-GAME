/**
 * THE STREET'S ACQUISITIONS DESKS (2026-10-10; on the negotiation protocol
 * since step 5 PR12a, firmDeals.ts).
 *
 * Firms bought what was listed and nothing else. The off-market call — ring
 * the owner of a building that is not for sale and ask — was the player's
 * alone, though it is how a large share of small and mid-market property
 * actually trades (a third to a half, on the brokerage industry's own
 * accounts), and the firms the player competes with are ringing the same
 * owners. So each month a firm's desk may make one call. This module is who
 * rings whom; what is said is firmDeals.ts:
 *
 *  - WHO CALLS. How hard a style hunts is its appetite (STYLE.appetite) moved
 *    by the credit window the way its listed buying is (procyclical, contra).
 *    A firm under stress does not cold-call.
 *  - WHAT THEY RING ABOUT. A handful of privately held lots sampled from the
 *    map, kept to what the style buys and can afford, and the one the firm
 *    can pay most for against its appraisal (`firmMaxPrice`) gets the call.
 *    A deed the firm is already in talks on is not rung again.
 *  - WHAT THE OWNER SAYS. Exactly what the owner says to the player
 *    (actions.ts `ownerAnswersCall`): its own floor and a named number, or
 *    "make me an offer". No coin and no insult memory: a seller prices a
 *    buyer, it does not refuse one.
 *  - WHAT THE FIRM DOES. It opens a talk on the one rulebook (firmDeals.ts
 *    openApproach, negotiation.ts): its opening against its read of the
 *    owner's floor, conceding on its own line to its horizon; the owner takes
 *    the best offer that reaches its floor and every other offer it holds.
 *  - REACH (COMPETITORS_PLAN.md §1). How far a firm's network runs: a firm
 *    with Reach 100 hears about owners nobody else does — it calls more
 *    often (×1.6) and knows more doors per call (12 lots, not 8); Reach 0
 *    only works the open tape (×0.4, 4 lots). Reach 50 is the old desk
 *    exactly, so a firm with no sheet is unchanged.
 *  - A DOOR IT LEFT. A deed a firm walked from, or whose owner had nothing to
 *    say, is not rung again before the firm's next planning year
 *    (firmDeals.ts chaseEnds, CHASE_M [D]).
 *
 * Each has its own stream (market.ts RNG_CHANNELS): the doors a desk knocks
 * on are "reach", the owner's answer is "calls". They were "rivals" and
 * "owners", and "owners" also decides which private holders list (sim.ts
 * tickHolders), so every change in how many calls firms made re-rolled which
 * holders sold. The player's own approaches keep the "sales" stream they had.
 */
import { ownerFirm } from "./firms";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { rng } from "./market";
import { assetValue, initialCondition, resolveRec } from "./value";
import { isCivicLand } from "./demand";
import { holderOf, type Holder } from "./owners";
import { livingRivals, firmMaxPrice, styleHunt, fitOf, deployPressure, dealRoom } from "./rivals";
import { tableVersion } from "./tableVersion";
import { hash01 } from "./competitorTraits";
import { negId } from "./negotiation";

/**
 * Calls a month for a firm of appetite 1 in an ordinary credit market. A
 * shape parameter, stated as such. Measured at this setting over two
 * 100-year Frontier towns, no player: 20-21% of what firms buy closes
 * off-market with a private holder, against 2% before (firm-to-firm quiet
 * sales only). Deliberately under the third-to-a-half brokers quote for the
 * whole market, because private holders also sell to each other off-market
 * and nothing models those trades.
 */
const CALLS_MO = 0.6;
/** Lots sampled per call. */
const SAMPLE = 8;

// per cut of the table (tableVersion.ts): a plat's lots and a split's pieces are deeds with owners to ring
let keyCache: { p: ParcelTable; v: number; keys: string[]; byDistrict: Map<string, string[]> } | null = null;
function lotKeys(parcels: ParcelTable): string[] {
  return lotIndex(parcels).keys;
}
function lotIndex(parcels: ParcelTable) {
  if (keyCache?.p !== parcels || keyCache.v !== tableVersion(parcels)) {
    const keys = Object.keys(parcels);
    const byDistrict = new Map<string, string[]>();
    for (const k of keys) { const d = parcels[k]?.district; if (d) (byDistrict.get(d) ?? byDistrict.set(d, []).get(d)!).push(k); }
    keyCache = { p: parcels, v: tableVersion(parcels), keys, byDistrict };
  }
  return keyCache;
}

/** One desk's call this month: the firm, the deed, its holder, and the firm's limit on it (firmMaxPrice). */
export interface DeskCall { r: Rival; rec: ParcelRecord; held: Holder; max: number }

/**
 * THE CALLS THE DESKS MAKE THIS MONTH: who rings which owner (the "reach"
 * draws). What is said is firmDeals.ts openApproach. Mutates each firm's
 * call clock.
 */
export function deskCalls(s: GameState, parcels: ParcelTable): DeskCall[] {
  const out: DeskCall[] = [];
  const keys = lotKeys(parcels);
  if (!keys.length) return out;
  const ci = s.econ.creditIdx ?? 1;
  for (const r of livingRivals(s)) {
    if (r.stressMs) continue;
    const st = styleHunt(r);
    const cyc = Math.max(0.05, 1 + st.procyclical * (ci - 1) + st.contra * (1 - ci));
    const reach = (r.sheet?.reach ?? 50) / 100;
    // THE DESK'S CADENCE. No die: the desk works the phones at its rate —
    // how hard its style hunts, the credit window, its network and how much
    // undeployed capital is pressing on it — and makes a call each time that
    // work adds up to one. The phase is hashed off the id so desks stagger.
    const rate = Math.min(0.9, CALLS_MO * st.appetite * cyc * (0.4 + 1.2 * reach) * deployPressure(s, r));
    r.callAcc = (r.callAcc ?? hash01(`${s.seed}:call:${r.id}`)) + rate;
    if (r.callAcc < 1) continue;
    r.callAcc -= 1;
    let best: { rec: ParcelRecord; max: number; fit: number; held: NonNullable<ReturnType<typeof holderOf>> } | null = null;
    const doors = Math.max(2, Math.round(SAMPLE * (0.5 + reach)));
    // A HOME-TURF FIRM KNOWS ITS OWN STREETS: that share of its calls goes to
    // owners in its home district (Home turf 80 → four calls in five).
    const homeKeys = r.home && r.sheet ? lotIndex(parcels).byDistrict.get(r.home) : undefined;
    const homeShare = homeKeys?.length ? (r.sheet!.homeTurf / 100) : 0;
    const homeDoors = Math.round(doors * homeShare);
    for (let i = 0; i < doors; i++) {
      const pool = i < homeDoors ? homeKeys! : keys;
      const bbl = pool[Math.floor(rng(s, "reach") * pool.length)];
      if ((r.doors?.[bbl] ?? 0) > s.month) continue;
      if (ownerFirm(s, bbl) !== null || isCivicLand(s, bbl)) continue;
      if (s.listings.some((l) => l.bbl === bbl)) continue;
      if (s.developments[bbl] || (s.cityJobs ?? []).some((j) => j.bbl === bbl)) continue;
      if (s.month - (s.lastTradeM?.[bbl] ?? -999) < 24) continue;
      const held = holderOf(s, parcels, bbl);
      if (!held) continue;
      // a deed it is already in talks on is not rung twice (after the draw, so the stream does not move)
      if (s.negs?.[negId(bbl, { k: "firm", id: r.id })]?.state === "open") continue;
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || !(rec.lotArea > 0)) continue;
      // WHAT AND WHERE (COMPETITORS_PLAN.md §2) — the same fit the open tape
      // reads: a firm rings owners of the buildings its sheet wants, on its
      // own turf, and a hard rule is a door it does not knock on. (Read
      // before its number: the fit is cheap, the number is a valuation.)
      const want = fitOf(s, parcels, r, rec);
      if (!(want > 0)) continue;
      const max = firmMaxPrice(s, r, rec, parcels);
      if (!(max > 0)) continue;
      // A call about a building the firm could never close is not a call.
      if (max > (r.aum ?? 0) * 0.6 + r.cash * 4) continue;
      // Headroom: what the firm can pay against what the building appraises at.
      const fit = (max / Math.max(1, assetValue(rec, s.econ, initialCondition(rec)))) * want;
      if (!best || fit > best.fit) best = { rec, max, fit, held };
    }
    // A desk whose team has no room for another deal (dealRoom) does not ring
    // an owner it could not close with; the doors it looked at stay open.
    if (best && dealRoom(s, r, best.rec.bbl) > 0) out.push({ r, rec: best.rec, held: best.held, max: best.max });
  }
  return out;
}
