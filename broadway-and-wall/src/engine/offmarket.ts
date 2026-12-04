/**
 * THE STREET'S ACQUISITIONS DESKS (2026-10-10).
 *
 * Firms bought what was listed and nothing else. The off-market call — ring
 * the owner of a building that is not for sale and ask — was the player's
 * alone, though it is how a large share of small and mid-market property
 * actually trades (a third to a half, on the brokerage industry's own
 * accounts), and the firms the player competes with are ringing the same
 * owners. So each month a firm's desk may make one call:
 *
 *  - WHO CALLS. How hard a style hunts is its appetite (STYLE.appetite) moved
 *    by the credit window the way its listed buying is (procyclical, contra).
 *    A firm under stress does not cold-call.
 *  - WHAT THEY RING ABOUT. A handful of privately held lots sampled from the
 *    map, kept to what the style buys and can afford, and the one the firm
 *    can pay most for against its appraisal (`firmMaxPrice`) gets the call.
 *  - WHAT THE OWNER SAYS. Exactly what the owner says to the player
 *    (`ownerAnswersCall`): refusal, a named number, or "make me an offer",
 *    priced off a private valuation that may be years stale.
 *  - WHAT THE FIRM DOES. It pays a named number up to its own limit. Asked to
 *    make an offer, it opens a little under its limit and, if the owner comes
 *    back with a figure it can meet, meets it. Opportunistic, PE and vulture
 *    money fishes: when the number is far over its limit it counters low
 *    anyway, and an owner who is insulted does not take that firm's call
 *    again for years — the same memory the player is subject to.
 *  - REACH (COMPETITORS_PLAN.md §1). How far a firm's network runs: a firm
 *    with Reach 100 hears about owners nobody else does — it calls more
 *    often (×1.6) and knows more doors per call (12 lots, not 8); Reach 0
 *    only works the open tape (×0.4, 4 lots). Reach 50 is the old desk
 *    exactly, so a firm with no sheet is unchanged.
 *  - WHO FINDS OUT. A building bought from under a conversation the player
 *    had open is news to the player, and goes on the beaten list, so the
 *    firm rings the player first when it sells (`s.beaten`).
 *
 * Each has its own stream (market.ts RNG_CHANNELS): the doors a desk knocks
 * on are "reach", the owner's answer and how long an insulted owner stays
 * cold are "calls". They were "rivals" and "owners", and "owners" also
 * decides which private holders list (sim.ts tickHolders), so every change in
 * how many calls firms made re-rolled which holders sold. The player's own
 * approaches keep the "sales" stream they had.
 */
import { approachLive } from "./acquire";
import { ownerFirm } from "./firms";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Rival, RivalStyle } from "./types";
import { rng, rrange } from "./market";
import { assetValue, initialCondition, resolveRec } from "./value";
import { isCivicLand } from "./demand";
import { holderOf } from "./owners";
import { ownerAnswersCall } from "./actions";
import { livingRivals, rivalBuys, firmMaxPrice, styleHunt, fitOf, deployPressure, dealRoom } from "./rivals";
import { money } from "./money";
import { tableVersion } from "./tableVersion";
import { hash01 } from "./competitorTraits";
import { loneBid } from "./propmarket";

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
/** A building a firm walked away from is not rung again for this long. */
const REDIAL_M = 12;
/** Lots sampled per call. */
const SAMPLE = 8;
/** Styles that counter far under a number rather than walk away. */
const FISHES: Partial<Record<RivalStyle, boolean>> = { opportunistic: true, pe: true, vulture: true };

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

export function tickOffMarketCalls(s: GameState, parcels: ParcelTable): void {
  const keys = lotKeys(parcels);
  if (!keys.length) return;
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
      if (!held || (r.coldHolders?.[held.id] ?? 0) > s.month) continue;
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
    if (best && dealRoom(s, r, best.rec.bbl) > 0) callOwner(s, parcels, r, best.rec, best.held, best.max);
  }
}

function callOwner(
  s: GameState, parcels: ParcelTable, r: Rival, rec: ParcelRecord,
  held: NonNullable<ReturnType<typeof holderOf>>, max: number,
): void {
  const bbl = rec.bbl;
  const walk = () => { (r.doors ??= {})[bbl] = s.month + REDIAL_M; };
  const ans = ownerAnswersCall(s, rec, held, "calls");
  if (ans.refused) { walk(); return; }
  let price = 0;
  if (ans.quotes) {
    if (ans.reserve <= max) price = ans.reserve;
  } else {
    // "Make me an offer": open under the limit; an owner whose number is
    // within reach names it, and the firm meets it if it can.
    // Nobody else is on the phone, so it shades as a lone bidder (propmarket.ts).
    const bid = Math.round(loneBid(max) / 1000) * 1000;
    if (bid >= ans.reserve) price = bid;
    else if (bid >= ans.reserve * 0.9 && ans.reserve <= max) price = ans.reserve;
  }
  if (!price) {
    if (FISHES[r.style] && max < ans.reserve * 0.8) {
      // The low counter. An owner told their building is worth three
      // quarters of what they think does not forget who said it.
      (r.coldHolders ??= {})[held.id] = s.month + Math.round(rrange(s, 24, 60, "calls"));
    }
    walk();
    return;
  }
  const playerTalk = s.approaches?.[bbl];
  const buyer = rivalBuys(s, parcels, rec, price, r, held.name, true);
  if (!buyer) { walk(); return; }
  (s.lastTradeM ??= {})[bbl] = s.month;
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
}

/** Does the player own a building in this district? */
function nearYou(s: GameState, parcels: ParcelTable, district: string | undefined): boolean {
  if (!district) return false;
  for (const b of Object.keys(s.holdings)) if (resolveRec(parcels, s, b)?.district === district) return true;
  return false;
}
