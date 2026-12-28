/**
 * WHAT A FIRM YOUR SIZE COULD DO NOW, for January's review: an owner with a reason to sell, a firm for sale, a lot worth
 * building on, a loan of yours that costs more than a new one would, a building of yours that brings more sold than held.
 *
 * Each is read off the page a click opens, by that page's own functions, and only where your cash covers it: Likely
 * sellers (Owners), a firm's dates (FirmMindCard), foreclosure notices (For sale), firms for sale (TakePrivateDesk), Building
 * sites (SiteFinder), the Refinance desk and the Sale desk. Nothing here is a figure the player could not have found, and
 * nothing is asked of the owner: it may still say no.
 */
import type { GameState, Holding } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { monthLabel } from "@/shared/types";
import { capPremiumOn } from "@/shared/debt";
import { allOwners } from "@/iface/gen/ownership";
import { holdersUnderPressure } from "@/iface/gen/holderLife";
import { positionOf } from "@/iface/gen/rivals";
import { coldOnDeed } from "@/iface/gen/owners";
import { spendable, fundableNow } from "@/iface/gen/credit";
import { payOffDue, refiQuotes } from "@/iface/gen/debt";
import { takePrivateQuote, takePrivateTerms } from "@/iface/gen/takeprivate";
import { streetBestBid } from "@/iface/gen/propmarket";
import { holdVsSell } from "@/iface/gen/holdSell";
import { isLeasedFee, landRead, ownedHoldingValue, resolveRec } from "@/iface/gen/value";
import { landPencils, sitesThatPencil } from "@/iface/gen/buybox";
import { apMid } from "@/ui/panels/shared";
import { appraisedAt } from "@/ui/panels/broker";
import { deadlineText } from "@/ui/panels/CompetitorCards";
import { leastNeed, MOST_LENT } from "@/ui/panels/TakePrivateDesk";
import { schemeLabel } from "@/ui/panels/SiteFinder";
import { WHY_SELL } from "@/ui/panels/OwnersDesk";
import { buildNow, deskScheme } from "@/ui/kit/scheme";
import { cashToClose } from "@/ui/afford";
import { placeName } from "@/ui/placeName";
import { capFirst, usd } from "@/ui/format";

export interface Opening {
  kind: "owner" | "firm" | "lot" | "refi" | "sell";
  /** What to do, and the reason it is there. */
  what: string; why: string;
  /** The money it takes, or brings, in words. */
  sum: string;
  bbl?: string; firm?: string;
  tab?: "summary" | "money" | "deal";
}
/** The most of them shown, and how many of those are for your money to buy. */
const MOST = 3, BUYS = 2;
/** The candidates of a kind that are priced in full, the largest first: each asks every lender in town. */
const TRIES = 8;

/** How much more the money for a building can be once its rent roll is known: the most seen in seventeen years of play, $154K that
 *  became $248K as an appraisal of $655K became $823K (December 2026). An opening your cash covers only by less is not one yet. */
const ROLL_MOVES = 0.6;

type Read = Generator<void, Opening | null>;

/** An owner whose own page gives a reason to sell, and a building of theirs you could close on at its appraisal. */
function* anOwner(game: GameState, parcels: ParcelTable, purse: number): Read {
  const listed = new Set([...game.listings.map((l) => l.bbl), ...(game.cityJobs ?? []).map((j) => j.bbl), ...(game.cityPlans ?? []).flatMap((x) => [x.bbl, ...(x.assemble ?? [])])]);   // (a building site, or a lot a builder has signed for, is not for sale)
  const open = (b: string) => !listed.has(b) && !game.holdings[b] && !game.talks?.[b] && !game.approaches[b] && !game.developments[b];
  // How much each reason is one to sell at a price near the appraisal. An owner ending something (an estate, a buyout, a
  // divorce, a retirement) or a lender's auction comes first; one with a loan due must first clear the loan. Over 230 owners
  // rung in a saved town at 1, 5 and 10 years the first took 0.84 to 0.98 of the appraisal in the middle case, the others
  // 1.12 to 1.86. Last, one who only loses money.
  const from: { bbl: string; who: string; why: string; press: number }[] = [];
  for (const f of game.bankFcls ?? []) if (open(f.bbl)) from.push({ bbl: f.bbl, who: "", why: `${f.lender} auctions it ${monthLabel(f.saleM)}, ${usd(f.debt)} owed`, press: 0 });
  for (const r of game.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    yield;
    for (const d of positionOf(game, parcels, r).deadlines) {
      if (d.kind === "invest_end" || d.kind === "leverage" || (d.kind === "maturity" && !((d.gap ?? 0) > 0)) || d.hardM > game.month + 24) continue;
      // (a date with no building named is on so many of the firm's: said of one only where it is on them all)
      if (!d.bbl && d.n !== r.bbls.length) continue;
      for (const b of d.bbl ? [d.bbl] : r.bbls) if (open(b)) from.push({ bbl: b, who: r.name, why: `${deadlineText(d, parcels)}, ${monthLabel(d.hardM)}`, press: d.kind === "maturity" ? 1 : 0 });
    }
  }
  const book = new Map(allOwners(game, parcels).map((o) => [o.id, o] as const));
  const pressed = new Set<string>();
  for (const x of holdersUnderPressure(game, parcels)) {
    const o = book.get(x.h.id);
    pressed.add(x.h.id);
    if (o && !o.cold) for (const b of o.book) if (open(b)) from.push({ bbl: b, who: o.name, why: `${x.why.map((w) => WHY_SELL[w]).join(", ")}${o.book.length > 1 ? `. ${o.book.length} properties` : ""}`, press: x.why.some((w) => w !== "maturity") ? 0 : 1 });
  }
  for (const o of book.values()) if (!o.operator && !o.cold && !pressed.has(o.id) && o.income.net < 0)
    for (const b of o.book) if (open(b)) from.push({ bbl: b, who: o.name, why: `Loses ${usd(-o.income.net)}/yr`, press: 2 });
  for (const press of [0, 1, 2]) {
    const priced: { x: (typeof from)[number]; px: number }[] = [], seen = new Set<string>();
    for (const x of from) {
      if (x.press !== press || seen.has(x.bbl)) continue;
      seen.add(x.bbl);
      yield;
      const rec = resolveRec(parcels, game, x.bbl), px = rec && rec.class !== "house" ? appraisedAt(game, parcels, x.bbl) : 0;
      if (px > 0 && (1 - MOST_LENT) * px <= purse) priced.push({ x, px });
    }
    for (const { x, px } of priced.sort((a, b) => b.px - a.px).slice(0, TRIES)) {
      yield;
      if (coldOnDeed(game, parcels, x.bbl)) continue;
      // (the loan its page opens on where you can close with it, else the one that asks least)
      const c = cashToClose(game, parcels, x.bbl, px);
      const roll = resolveRec(parcels, game, x.bbl)?.class !== "land", most = roll ? purse / (1 + ROLL_MOVES) : purse;
      const [need, how] = c.usual !== null && c.usual <= most ? [c.usual, `with ${c.usualLender}`] : c.loan !== null && c.loan <= most && c.loan < c.cash ? [c.loan, `with ${c.lender}`] : [c.cash, "all cash"];
      if (need <= most) return { kind: "owner", bbl: x.bbl, tab: "deal", what: `Make an offer on ${placeName(parcels[x.bbl]?.address, x.bbl)}`,
        why: `${x.who ? `${capFirst(x.who)}. ` : ""}${capFirst(x.why)}. Appraised at ${usd(px)}${roll ? " before its rent roll" : ""}`, sum: `${roll ? "About " : ""}${usd(need)} ${how}` };
    }
  }
  return null;
}

/** A firm whose owners would sell it whole, the largest you can pay for. */
function* aFirm(game: GameState, parcels: ParcelTable, purse: number): Read {
  const quotes = [];
  for (const r of game.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    yield;
    const q = takePrivateQuote(game, parcels, r.id);
    if (q?.available && leastNeed(q) <= purse) quotes.push(q);
  }
  // (a closing is run one building at a time: the firms of the fewest buildings answer soonest)
  for (const q of quotes.sort((a, b) => b.ask - a.ask).slice(0, TRIES)) {
    yield;
    const t = takePrivateTerms(game, parcels, q, q.ask, "debt");
    if (t && !t.blocked && t.short <= 0 && t.need <= purse) return { kind: "firm", firm: q.firmId, what: `Buy ${q.name}`,
      why: `${q.deeds.length} ${q.deeds.length === 1 ? "property" : "properties"} worth ${usd(q.gross)}${q.cash >= 1000 ? `, cash ${usd(q.cash)}` : ""}${q.debt >= 1000 ? `, debt ${usd(q.debt)}` : ""}. Owners ask ${usd(q.ask)}`, sum: `${usd(t.need)} at closing` };
  }
  return null;
}

/** A lot whose best building pays for it, with the money to buy it and to build. */
function* aLot(game: GameState, parcels: ParcelTable, purse: number): Read {
  const sites: { bbl: string; px: number; pay: number; use: string; floors: number; listed: boolean }[] = [];
  for (const l of game.listings) {
    yield;
    const rec = resolveRec(parcels, game, l.bbl);
    if (!rec || rec.class !== "land" || rec.bldgArea > 0 || !landPencils(rec, game.econ, l.ask).pencils) continue;
    const r = landRead(rec, game.econ), s = buildNow(r);
    if (s && s.floors > 0) sites.push({ bbl: l.bbl, px: l.ask, pay: r.builder * rec.lotArea, use: s.use, floors: s.floors, listed: true });
  }
  for (const p of sitesThatPencil(game, parcels, 999)) if (!game.approaches[p.bbl]) sites.push({ bbl: p.bbl, px: appraisedAt(game, parcels, p.bbl), pay: p.builderPsf * p.lotArea, use: p.use, floors: p.floors, listed: false });
  for (const x of sites.filter((x) => x.px < purse).sort((a, b) => Number(b.listed) - Number(a.listed) || b.pay / b.px - a.pay / a.px).slice(0, TRIES)) {
    yield;
    const d = deskScheme(game, parcels, x.bbl, undefined, false), build = d.plan && d.profit > 0 ? d.need.whole : null;
    const all = build === null ? Infinity : build + cashToClose(game, parcels, x.bbl, x.px).cash;
    if (all > purse) continue;
    return { kind: "lot", bbl: x.bbl, tab: "summary", what: `Build on ${placeName(parcels[x.bbl]?.address, x.bbl)}`,
      why: `${schemeLabel(d.use, d.floors)}, worth ${usd(d.profit)} more than it costs. Lot ${x.listed ? "for sale at" : "not listed, appraised at"} ${usd(x.px)}`, sum: `${usd(all)}, lot and equity` };
  }
  return null;
}

/** The loan a new one of the same kind would save most on, after what changing it costs. */
function* aLoan(game: GameState, parcels: ParcelTable): Read {
  let best: Opening | null = null, most = 0;
  for (const h of Object.values(game.holdings)) {
    const l = h.loan;
    if (!l || !(l.balance > 0) || h.mezz || game.workouts?.[h.bbl] || h.sale) continue;
    yield;
    const { quotes, payoff } = refiQuotes(game, parcels, h.bbl), penalty = payOffDue(l, game.month, game.econ).penalty, room = fundableNow(game, parcels, { bbl: h.bbl, allowLoc: false });
    for (const q of quotes) {
      // (a floating rate is lower only until it rises: it stands in for a floating loan and no other)
      if (!q.available || q.maxProceeds < payoff || !!q.floating !== !!l.floating) continue;
      const cost = Math.round(payoff * (0.01 + q.points)) + penalty + (q.floating ? capPremiumOn(payoff) : 0);
      const yr = Math.round((payoff * (l.ratePct - q.ratePct)) / 100), left = Math.min(l.maturityM - game.month, q.termM) / 12;
      const gain = yr * left - cost;
      if (cost > room || gain <= most) continue;
      most = gain;
      best = { kind: "refi", bbl: h.bbl, tab: "money", what: `Refinance ${placeName(parcels[h.bbl]?.address, h.bbl)}`, why: `${q.lender} at ${q.ratePct.toFixed(2)}%, yours is ${l.ratePct.toFixed(2)}%. Saves ${usd(yr)}/yr of interest`, sum: `${usd(cost)} in fees` };
    }
  }
  return best;
}

/** The building the best buyer in town would pay most over what it is worth to you held. */
function* aSale(game: GameState, parcels: ParcelTable): Read {
  let best: Opening | null = null, most = 0;
  for (const h of Object.values(game.holdings) as Holding[]) {
    const rec = resolveRec(parcels, game, h.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || h.sale || h.fundOwned || game.developments[h.bbl] || isLeasedFee(h)) continue;
    yield;
    const mid = apMid(h.bbl, ownedHoldingValue(game, parcels, h)), bid = mid > 0 ? streetBestBid(game, parcels, rec, { bbl: h.bbl, ask: mid, cond: h.condition, condIdx: h.condIdx }) : 0;
    const v = bid > 0 ? holdVsSell(game, parcels, rec, h, bid) : null;
    if (!v || v.shared || !(v.keep > 0) || -v.edge <= most) continue;
    most = -v.edge;
    best = { kind: "sell", bbl: h.bbl, tab: "deal", what: `Sell ${placeName(rec.address, h.bbl)}`, why: `Best bid about ${usd(bid)}, broker's estimate. ${usd(most)} more than holding it`, sum: `Nets ${usd(v.sellCash)}` };
  }
  return best;
}

export function* readOpenings(game: GameState, parcels: ParcelTable): Generator<void, Opening[]> {
  // (your own money: a deal that needs the credit line too leaves nothing for the building)
  const purse = Math.min(game.cash, spendable(game, parcels).total);
  const buys: Opening[] = [], own: Opening[] = [];
  for (const read of purse > 0 ? [aFirm, anOwner, aLot] : []) { const x = yield* read(game, parcels, purse); if (x) buys.push(x); }
  for (const read of [aLoan, aSale]) { const x = yield* read(game, parcels); if (x) own.push(x); }
  const first = [...buys.slice(0, BUYS), ...own.slice(0, MOST - Math.min(BUYS, buys.length))];
  return [...first, ...buys.slice(BUYS), ...own].filter((x, i, a) => a.indexOf(x) === i).slice(0, MOST);
}
