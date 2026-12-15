// SELLING A BOOK IN ONE TICKET.
//
// Everything in this game trades one building at a time, and that is not how
// the biggest transactions in this business happen. A fund winds down and sells
// eleven buildings to one buyer. A bank that has foreclosed on a borrower's
// whole relationship does not want eleven separate closings; it wants the
// problem off its balance sheet in one afternoon. And a principal who has spent
// twenty years assembling a portfolio does not liquidate it lot by lot into a
// market that will notice what he is doing by the third one.
//
// Two things follow, and they are the whole of this file.
//
// PORTFOLIOS TRADE AT A DISCOUNT, because the cheque is enormous and the number
// of people who can write it is small. That is the size discount, and it is
// real: a package of assets is worth less per building than the sum of its
// buildings, unless the buyer wants scale badly enough to pay for it.
//
// AND A RECEIVER'S BOOK WALKS ITS OWN PRICE DOWN. A bank that has taken a
// portfolio into receivership is not a landlord and does not want to be one. It
// puts the book out at a price a little under the market, and if nobody comes,
// it cuts — every quarter, forever, until somebody does. That is the mechanism
// by which bad debt eventually finds a clearing price instead of sitting on the
// tape at a number nobody will pay.
import { NEVER_INSULTING_SHARE } from "./acquire";
import type { GameState, Holding, PortfolioListing, Rival } from "./types";
import type { ParcelRecord, ParcelTable } from "../data/types";
import { dollarLevel, rrange } from "./market";
import { assetValue, capRateFor, collateralAsIs, inPlace, resolveRec, marketAppraisal } from "./value";
import { boxAdmits } from "./plans";
import { gradeOf, ownerOf, receiverDeskFor, forgetDeed, streetSaleCost, noteDeployed, packageRoom, notePackage, noteDeal, packageFinance, ltvCeiling } from "./rivals";
export { packageFinance };
import { packageBids, sellerTerms, forcedSaleAsk, BUY_CLOSING, dealView, type DealView } from "./propmarket";
import { lenderByName, lenderPressure, raiseAlert, settleReoSale } from "./lenders";
import { settleReoSurplus } from "./auction";
import { financePackage, settleSale } from "./rivalDebt";
import { acceptSaleOffer, applyExchangeReplacement, executePurchase } from "./actions";
import { adoptState, cloneState, mleg, rk } from "./types";
import { sweepLocIdleCash, fundableNow } from "./credit";

const money = (n: number) =>
  Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}K`;

/** What the individual buildings are worth, before the discount for buying them together. */
export function grossOf(s: GameState, parcels: ParcelTable, bbls: string[]): number {
  let v = 0;
  for (const b of bbls) {
    const rec = resolveRec(parcels, s, b);
    if (rec) v += assetValue(rec, s.econ, gradeOf(s, rec));
  }
  return v;
}

/** The debt riding on the player's own buildings in a package — it has to be paid off at close. */
export function playerDebtOn(s: GameState, bbls: string[]): number {
  let d = 0;
  for (const b of bbls) {
    const h = s.holdings[b];
    if (h?.loan) d += h.loan.balance ?? 0;
  }
  return d;
}

/**
 * WHAT A BUYER UNDERWRITES WHEN THEY OPEN A STREET / REO BOOK.
 *
 * The Marketplace card used to show ask, gross and a discount — three price
 * numbers and nothing about the income. A package is a going-in yield decision
 * against a cash cheque; without occupancy and NOI the discount is scenery.
 *
 * REO books use the same worn + borrower-occ basis the foreclosure auction
 * sheet already shows (`collateralAsIs` / `capRateFor(worn)`). Fund wind-downs
 * and player packages use `inPlace` — disclosed roll when one exists, market
 * model otherwise — so the card cannot invent a happier rent roll than the
 * engine will hand you at close.
 */
export type StreetBookAsset = {
  bbl: string;
  address: string;
  cls: string;
  sf: number;
  floors: number;
  yearBuilt: number;
  val: number;
  askShare: number;
  noi: number;
  occ: number;
  land: boolean;
  disclosed: boolean;
};

export type StreetBookStats = {
  totSf: number;
  leasedSf: number;
  /** SF-weighted occupancy across operated buildings; null if the book is all land. */
  occ: number | null;
  noi: number;
  yieldOnAsk: number | null;
  yieldOnGross: number | null;
  askPsf: number | null;
  byClass: { cls: string; n: number; sf: number; noi: number }[];
  assets: StreetBookAsset[];
  /** Where the income reading came from — drives the hint on the card. */
  basis: "receiver" | "disclosed" | "market" | "mixed";
};

export function streetBookStats(
  s: GameState, parcels: ParcelTable, p: PortfolioListing,
): StreetBookStats {
  const borrower = p.reoBorrower
    ? (s.rivals ?? []).find((r) => r.name === p.reoBorrower)
    : p.sellerId
      ? (s.rivals ?? []).find((r) => r.id === p.sellerId)
      : null;
  // Receiver books: underwrite worn at the borrower's book occupancy — the
  // same reading the July docket uses. A failed sponsor's `occ` is why the
  // package is cheap; pricing it at citywide market would lie.
  const receiverOcc = p.reo
    ? Math.max(0.15, Math.min(0.95, borrower?.occ ?? 0.4))
    : null;

  const vals = p.bbls.map((bbl) => {
    const rec = resolveRec(parcels, s, bbl);
    const val = rec ? Math.max(1, assetValue(rec, s.econ, gradeOf(s, rec))) : 1;
    return { bbl, rec, val };
  });
  const totV = vals.reduce((a, x) => a + x.val, 0) || 1;

  const assets: StreetBookAsset[] = [];
  let totSf = 0, leasedSf = 0, noi = 0;
  let anyDisc = false, anyMkt = false, anyRecv = false;
  const classMap = new Map<string, { n: number; sf: number; noi: number }>();

  for (const { bbl, rec, val } of vals) {
    const askShare = Math.max(1000, Math.round(p.ask * (val / totV)));
    if (!rec) {
      assets.push({
        bbl, address: bbl, cls: "?", sf: 0, floors: 0, yearBuilt: 0,
        val: 0, askShare, noi: 0, occ: 0, land: true, disclosed: false,
      });
      continue;
    }
    const land = rec.class === "land" || !rec.bldgArea;
    let assetNoi = 0, occ = 0, disclosed = false;
    if (land) {
      assetNoi = 0;
      occ = 0;
      disclosed = true;
    } else if (receiverOcc !== null) {
      const asIs = collateralAsIs(rec, s.econ, receiverOcc);
      const cap = capRateFor(rec, s.econ, "worn");
      assetNoi = cap > 0 ? Math.round(asIs * cap / 100) : 0;
      occ = receiverOcc;
      disclosed = true;
      anyRecv = true;
    } else {
      const ip = inPlace(rec, s, bbl, askShare);
      assetNoi = Math.round(ip.noi);
      occ = ip.occ;
      disclosed = ip.disclosed;
      if (disclosed) anyDisc = true;
      else anyMkt = true;
    }
    const sf = land ? 0 : rec.bldgArea;
    totSf += sf;
    leasedSf += Math.round(sf * occ);
    noi += assetNoi;
    const cls = land ? "land" : rec.class;
    const bucket = classMap.get(cls) ?? { n: 0, sf: 0, noi: 0 };
    bucket.n++; bucket.sf += sf; bucket.noi += assetNoi;
    classMap.set(cls, bucket);
    assets.push({
      bbl,
      address: rec.address ?? bbl,
      cls,
      sf,
      floors: rec.floors ?? 0,
      yearBuilt: rec.yearBuilt ?? 0,
      val,
      askShare,
      noi: assetNoi,
      occ,
      land,
      disclosed,
    });
  }

  assets.sort((a, b) => b.val - a.val);
  const byClass = [...classMap.entries()]
    .map(([cls, v]) => ({ cls, ...v }))
    .sort((a, b) => b.sf - a.sf || b.n - a.n);

  let basis: StreetBookStats["basis"] = "market";
  if (anyRecv && !anyDisc && !anyMkt) basis = "receiver";
  else if (anyDisc && !anyMkt && !anyRecv) basis = "disclosed";
  else if (anyMkt && !anyDisc && !anyRecv) basis = "market";
  else if (anyRecv || anyDisc || anyMkt) basis = "mixed";

  return {
    totSf,
    leasedSf,
    occ: totSf > 0 ? leasedSf / totSf : null,
    noi,
    yieldOnAsk: p.ask > 0 ? noi / p.ask : null,
    yieldOnGross: p.gross > 0 ? noi / p.gross : null,
    askPsf: totSf > 0 ? p.ask / totSf : null,
    byClass,
    assets,
    basis,
  };
}

// ---------------------------------------------------------------------------
// LISTING ONE (street book on game.portfolios — not portfolio.ts listPortfolio,
// which is the player's own marketed portfolioSale).
// ---------------------------------------------------------------------------
export function listStreetPortfolio(
  s: GameState, parcels: ParcelTable, bbls: string[], askOverride?: number,
): { s: GameState; err?: string; msg?: string } {
  const clean = [...new Set(bbls)].filter((b) => s.holdings[b] && !s.listings.some((l) => l.bbl === b));
  if (clean.length < 2) return { s, err: "A portfolio sale needs at least two buildings you own and have not already listed." };
  if ((s.portfolios ?? []).some((p) => p.player)) return { s, err: "A package is already listed. One at a time." };
  // Same crossed-deed wall as portfolio.listPortfolio — a package close is one
  // trade with no per-deed release table, so pledging facility collateral into
  // it used to walk the deeds off and leave the facility balance behind.
  const crossed = clean.filter((b) => s.facility?.bbls.includes(b));
  if (crossed.length > 0) {
    return { s, err: `${crossed.length} of these are pledged to your facility. Release them first, or sell them individually.` };
  }
  const inWorkout = clean.filter((b) => s.workouts?.[b]);
  if (inWorkout.length > 0) {
    return { s, err: `${inWorkout.length} of these are in workout. Resolve them first.` };
  }
  const gross = grossOf(s, parcels, clean);
  if (gross <= 0) return { s, err: "Those parcels have no package value." };
  // The guide is the sum of the appraisals; what the book clears at is what
  // the firms that can write the cheque bid (propmarket.ts packageBids).
  const guide = Math.round(gross / 1000) * 1000;
  const ask = askOverride && askOverride > 0 ? Math.round(askOverride / 1000) * 1000 : guide;
  s.portfolios ??= [];
  s.portfolios.push({
    id: `pf${s.nextPortfolioId = (s.nextPortfolioId ?? 1) + 1}`,
    bbls: clean, ask, gross, listedM: s.month,
    expiresM: s.month + 18, cuts: 0, player: true,
    reason: "Offered as one package.",
  });
  for (const b of clean) { const h = s.holdings[b]; if (h) h.inPackage = true; }
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `Package listed · ${clean.length} buildings · ${money(ask)}. `
      + `Appraised ${money(gross)}; it clears at what the bidders who can fund the whole cheque offer.`,
  });
  return { s, msg: `${clean.length} buildings offered as one package at ${money(ask)}.` };
}

export function withdrawPortfolio(s: GameState, id: string): GameState {
  const p = (s.portfolios ?? []).find((x) => x.id === id);
  if (!p) return s;
  for (const b of p.bbls) { const h = s.holdings[b]; if (h) delete h.inPackage; }
  s.portfolios = (s.portfolios ?? []).filter((x) => x.id !== id);
  return s;
}

/**
 * WHAT A RECEIVER WILL TAKE FOR THE BOOK.
 *
 * A bank that just took the package wants it off the books. The single-asset
 * receiver desk already reserves at 88% of ask / loan basis; a book is the
 * same animal, only larger. A fund winding down is less desperate — 92%.
 * The floor is not published on the card.
 */
export function bookReservation(p: PortfolioListing): number {
  const haircut = p.reo || p.sellerLender ? 0.88 : 0.92;
  return Math.round(p.ask * haircut);
}

/** The player buying somebody else's book, in one transaction. */
export function buyPortfolio(
  s: GameState, parcels: ParcelTable, id: string, price?: number,
): { s: GameState; err?: string; msg?: string } {
  const p = (s.portfolios ?? []).find((x) => x.id === id);
  if (!p || p.player) return { s, err: "That package is no longer available." };
  const struck = Math.round(price ?? p.ask);
  if (struck <= 0) return { s, err: "Name a price." };
  // ONE CHEQUE, AND NO MORTGAGE AT THE TABLE — but a committed line is money.
  //
  // This used to be cash-only, on the argument that the discount is earned by
  // the scarcity of buyers who can settle a whole book at once and the line
  // would widen that pool. It is the wrong side of that argument: a sponsor
  // with a committed revolver IS one of the few buyers who can settle the
  // book, which is exactly what a corporate facility is for, and every other
  // closing in this engine (single deeds, development equity, conversions)
  // already counts it. What stays true is that nobody lends against the
  // package itself: there is no acquisition mortgage here, so the cheque is
  // cash plus the line, and a book bought on the line leaves no room for the
  // next bad month anywhere else. Each deed still closes through
  // `executePurchase`, which draws cash first and then the revolver.
  const closing = Math.round(struck * BUY_CLOSING);
  const purse = fundableNow(s, parcels);
  if (purse < struck + closing) {
    return { s, err: `${money(struck + closing - purse)} short (cash plus undrawn line). Packages are all-cash.` };
  }
  const seller = p.sellerId ? (s.rivals ?? []).find((r) => r.id === p.sellerId) : null;
  const sellerName = seller?.name ?? p.sellerLender ?? "a receiver";
  // Allocate the price across the buildings by what each is worth, so the
  // basis on each deed is honest and the tax on a later sale is right.
  const vals = p.bbls.map((b) => {
    const rec = resolveRec(parcels, s, b);
    return { b, v: rec ? Math.max(1, assetValue(rec, s.econ, gradeOf(s, rec))) : 1 };
  });
  const tot = vals.reduce((a, x) => a + x.v, 0) || 1;
  // ALL OR NOTHING. Skipping a blocked deed and still dropping the package
  // used to charge the full ask, convey a subset, and leave the rest with the
  // seller while the listing vanished — a partial close pretending to be one.
  let cur = s;
  const taken: string[] = [];
  const conveyed: { b: string; price: number }[] = [];
  for (const { b, v } of vals) {
    const share = Math.max(1000, Math.round(struck * (v / tot)));
    // Not deed by deed against a live 1031: the package is applied as one
    // replacement below, once every deed has conveyed.
    // A desk's REO package: each deed is the desk's, paid to its receiver.
    const r = executePurchase(cur, parcels, b, share, "cash", true, 1, { noExchange: true, ...(p.reo && p.sellerLender ? { receiverFor: p.sellerLender } : {}) });
    if (r.err) {
      return {
        s,
        err: `Could not convey every building (${r.err}). Nothing closed.`,
      };
    }
    cur = r.s;
    { const bk = p.reoBooks?.[b]; if (bk && p.sellerLender) { settleReoSale(cur, { bbl: b, receiverFor: p.sellerLender, ...bk }, share); settleReoSurplus(cur, { bbl: b, ...bk }, share); } }
    taken.push(b);
    conveyed.push({ b, price: share });
  }
  if (!taken.length) return { s, err: "Nothing in that package could be conveyed." };
  // A PACKAGE IS REPLACEMENT PROPERTY FOR A 1031, at the prices its deeds
  // conveyed at: the gain those prices cover rolls into the deeds' basis by
  // their share, and a shortfall against what was sold is boot
  // (applyExchangeReplacement). A deed the fund bought is the vehicle's, not
  // the sponsor's replacement property.
  {
    const deeds = conveyed
      .map(({ b, price }) => ({ h: cur.holdings[b], price }))
      .filter((d): d is { h: Holding; price: number } => !!d.h && !d.h.fundOwned);
    if (deeds.length) applyExchangeReplacement(cur, deeds, `the ${taken.length}-building package`);
  }
  cur.portfolios = (cur.portfolios ?? []).filter((x) => x.id !== id);
  cur.news.unshift({
    q: cur.month, kind: "deal",
    text: `Package bought · ${taken.length} buildings from ${sellerName} · ${money(struck)}. `
      + `Appraised ${money(p.gross)} (${((1 - struck / Math.max(1, p.gross)) * 100).toFixed(0)}% discount).`,
  });
  return { s: cur, msg: `${taken.length} buildings, one closing, ${money(struck)}.` };
}

/**
 * NAME A PRICE ON A STREET / REO BOOK.
 *
 * Take-it-or-leave-it at the posted ask is the wrong market for a lender that
 * just took the package — they would love it off the books. Same shape as
 * the single-asset receiver desk: at or above the ask they take the ask; at
 * or above the reservation they take your number; inside the talking range
 * they come back once; too low and they wait for the next quarterly cut.
 */
export function offerStreetBook(
  s: GameState, parcels: ParcelTable, id: string, price: number,
): { s: GameState; err?: string; msg?: string } {
  const p = (s.portfolios ?? []).find((x) => x.id === id);
  if (!p || p.player) return { s, err: "That package is no longer available." };
  const px = Math.round(price);
  if (px <= 0) return { s, err: "Name a price." };
  const reservation = bookReservation(p);
  const ask = p.ask;
  if (px >= ask) return buyPortfolio(s, parcels, id, ask);
  if (px >= reservation) return buyPortfolio(s, parcels, id, px);
  if (p.talks?.final && px < p.talks.theirPrice) {
    return { s, err: `They said ${money(p.talks.theirPrice)} was final.` };
  }
  // (never within ten per cent of the ask: acquire.ts NEVER_INSULTING_SHARE)
  const insult = Math.min(Math.round(reservation * 0.82), Math.round(ask * NEVER_INSULTING_SHARE));
  if (px < insult) {
    return { s, err: "Too far below their price. They will wait for the next quarterly cut." };
  }
  const prev = p.talks?.theirPrice ?? ask;
  const theirs = Math.max(reservation, Math.round((prev + px) / 2));
  const next = cloneState(s);
  const live = (next.portfolios ?? []).find((x) => x.id === id);
  if (!live) return { s, err: "That package is no longer available." };
  const final = !!p.talks;
  live.talks = { yourPrice: px, theirPrice: theirs, openedM: s.month, final };
  return {
    s: next,
    msg: final
      ? `They will take ${money(theirs)} and that is the last number.`
      : `They come back at ${money(theirs)}.`,
  };
}

/** Take the receiver's last number. */
export function acceptStreetBook(
  s: GameState, parcels: ParcelTable, id: string,
): { s: GameState; err?: string; msg?: string } {
  const p = (s.portfolios ?? []).find((x) => x.id === id);
  if (!p?.talks) return { s, err: "No counter on the table." };
  return buyPortfolio(s, parcels, id, p.talks.theirPrice);
}

// ---------------------------------------------------------------------------
// WHO CAN CLOSE A WHOLE BOOK
// ---------------------------------------------------------------------------
/** Each deed's view at its appraisal, read once a month for every firm that asks (dealView). */
const viewCache = new WeakMap<GameState, { m: number; v: Map<string, DealView | null> }>();
function packageView(s: GameState, parcels: ParcelTable, rec: ParcelRecord): DealView | null {
  let c = viewCache.get(s);
  if (!c || c.m !== s.month) { c = { m: s.month, v: new Map() }; viewCache.set(s, c); }
  let v = c.v.get(rec.bbl);
  if (v === undefined) { v = dealView(s, rec, rec.bbl, marketAppraisal(s, rec, rec.bbl, undefined, parcels)); c.v.set(rec.bbl, v); }
  return v;
}
/**
 * A PACKAGE HAS TO SUIT THE BUYER, deed by deed (step 10.17c): every deed in
 * it must be one its mandate has a plan for (plans.ts boxAdmits), or it does
 * not bid for the lot — 1 if all pass, else 0. What the lot is worth to it is
 * firmLimit's job, not a fit score.
 */
export function packageFit(s: GameState, parcels: ParcelTable, r: Rival, recs: ParcelRecord[]): number {
  if (!recs.length) return 0;
  for (const rec of recs) {
    const land = rec.class === "land" || !(rec.bldgArea > 0);
    if (!boxAdmits(s, parcels, r, rec, land ? null : packageView(s, parcels, rec))) return 0;
  }
  return 1;
}


/**
 * CAN THIS FIRM WRITE THE CHEQUE FOR THE WHOLE BOOK. The whole reason a
 * portfolio trades back from the sum of its parts is that this list is short:
 * the buyer needs the equity for the entire package at once, with a reserve
 * left over, and its leverage after the deal inside its own limit. The same
 * test for a street book (tickPortfolios) and for yours (portfolio.ts): every
 * portfolio buyer is a firm on the Players list, and when none passes there is
 * no bid.
 */
export function packageCanClose(
  s: GameState, parcels: ParcelTable, r: Rival, bbls: string[], price: number,
): boolean {
  if (r.failedM !== undefined || r.stressMs) return false;
  if (bbls.some((b) => ownerOf(s, b) === r)) return false;
  // ...and its acquisition team can take the book on (rivals.ts packageRoom).
  if (!packageRoom(s, r, bbls.length)) return false;
  const recs = bbls.map((b) => resolveRec(parcels, s, b)).filter(Boolean) as ParcelRecord[];
  if (!(packageFit(s, parcels, r, recs) > 0)) return false;
  const { debt, equity } = packageFinance(s, parcels, r, bbls, price);
  if (r.cash < equity + Math.max(1_000_000 * dollarLevel(s.econ), r.cash * 0.05)) return false;
  const aumAfter = (r.aum ?? 0) + price;
  if (aumAfter > 0 && (r.debt + debt) / aumAfter > ltvCeiling(s, r)) return false;   // its mandate's ceiling (step 6.13)
  return true;
}

// ---------------------------------------------------------------------------
// THE MONTHLY LIFE OF THE PACKAGE MARKET
// ---------------------------------------------------------------------------
export function tickPortfolios(s: GameState, parcels: ParcelTable) {
  s.portfolios ??= [];

  // --- 1. does anything on the tape find a buyer this month? ---------------
  // BY ID, READ LIVE (2026-12-15): your package's closing copies a finished clone over the state (below), and a
  // book read from the list as it was before then is a stale copy, so its re-mark, cut or withdrawal never landed.
  for (const id of s.portfolios.map((x) => x.id)) {
    const p: PortfolioListing | undefined = s.portfolios.find((x) => x.id === id);
    if (!p) continue;
    // A PACKAGE CONVEYS ONLY WHAT ITS SELLER STILL OWNS (2026-10-10). A deed
    // can leave the seller while the package sits on the tape — sold on its
    // own, taken by a lender, bought out of a receivership — and the register
    // move below then took it from whoever held it by then, for nothing.
    // Measured: seed 22, month 189, a building Alden Development had bought on
    // its own in month 185 went to Granite Mutual inside a package Alden never
    // listed, and Alden kept the $725K mortgage with no deed and no proceeds
    // (test/rival-husks.mjs).
    const stillTheirs = (b: string) => p.player
      ? !!s.holdings[b]
      : p.sellerId
        ? ownerOf(s, b)?.id === p.sellerId
        : !ownerOf(s, b) && !s.holdings[b];
    if (!p.bbls.every(stillTheirs)) {
      const all = grossOf(s, parcels, p.bbls);
      p.bbls = p.bbls.filter(stillTheirs);
      if (!p.bbls.length) { s.portfolios = s.portfolios.filter((x) => x.id !== p.id); continue; }
      // ...and asks for what is left, at the share of today's value it is.
      const kept = grossOf(s, parcels, p.bbls);
      if (all > 0 && kept > 0) p.ask = Math.max(1000, Math.round((p.ask * kept / all) / 1000) * 1000);
    }
    // Re-mark: a package sitting unsold for three years is not still worth what
    // it was when it was listed, and the ask has to be read against today.
    p.gross = grossOf(s, parcels, p.bbls) || p.gross;

    // WHO CAN ACTUALLY CLOSE IT. The whole reason a portfolio trades back from
    // the sum of its parts is that this list is short: the buyer needs the
    // equity for the entire package at once, and the debt has to be lendable
    // against a book that just grew by eleven buildings.
    // THE PRICE IS THE BIDS (step 7b, propmarket.ts packageBids): each firm
    // with a track record values the book deed by deed on its own
    // underwriting and bids what it can fund itself. The book clears at the
    // best bid over the seller's floor, or not at all; there is no size
    // discount (FORMULA_LEDGER #27, Removed).
    const top = packageBids(s, parcels, p.bbls, p.sellerId, !!p.reo)[0];
    const floorPx = p.reserve ?? p.ask * (p.reo ? 0.88 : 0.92);
    if (top) {
      if (top.bid >= floorPx) {
        let winner = top.r;
        p.ask = top.bid;
        const winDebt = Math.min(p.ask, packageFinance(s, parcels, winner, p.bbls, p.ask).debt);
        const winEq = p.ask - winDebt;
        // YOUR OWN PACKAGE CLEARING. Close each deed through acceptSaleOffer so
        // the mortgage payoff, facility release, prepay, tax, deposits and
        // Books lines match a single-asset sale. The old path deleted holdings
        // and credited ask − debt − 2% with no ledger and no release — a
        // facility-backed package walked the collateral off and left the loan.
        let toYou = 0, debtOff = 0, conveyed = 0;
        if (p.player) {
          // ALL OR NOTHING on your own package too. Closing some deeds and
          // leaving the rest on the listing was a partial package sale with
          // a full-ask news line — same class of fault as buyPortfolio used
          // to have the other direction.
          const cash0 = s.cash;
          const totV = p.bbls.reduce((a, b) => {
            const rec = resolveRec(parcels, s, b);
            return a + (rec ? Math.max(1, assetValue(rec, s.econ, gradeOf(s, rec))) : 1);
          }, 0) || 1;
          let work = cloneState(s);
          const owned = p.bbls.filter((b) => work.holdings[b]);
          if (!owned.length) continue;
          let ok = true;
          for (const b of owned) {
            const h = work.holdings[b]!;
            debtOff += h.loan?.balance ?? 0;
            const rec = resolveRec(parcels, work, b);
            const share = Math.max(1000, Math.round(p.ask * ((rec ? Math.max(1, assetValue(rec, work.econ, gradeOf(work, rec))) : 1) / totV)));
            work.holdings[b] = {
              ...work.holdings[b],
              sale: {
                ask: share, listedM: work.month,
                offer: { price: share, expiresM: work.month + 1, from: winner.name, firmId: winner.id, pkg: true },
              },
            };
            const closed = acceptSaleOffer(work, parcels, b);
            if (closed.err) { ok = false; break; }
            work = closed.s;
            conveyed++;
          }
          if (!ok || conveyed !== owned.length) continue;
          // THE CLOSING'S STATE, WHOLE (2026-12-15, types.ts adoptState): Object.assign alone copied the keys the
          // clone has and kept the ones it dropped, so a ground lease that left with its deed (actions.ts
          // transferGroundLeaseOffBook deletes an emptied `groundLeases`) stayed on your books. Found by the Rust
          // port's replay (rs-step tickPortfolios).
          adoptState(s, work);
          // ...and the winner is the state's own firm again: the one read before the copy is a stale clone, so the
          // buyer of your package paid nothing and its register never took the deeds (found by the Rust port's
          // replay, test/rs-step.mjs tickPortfolios, 2026-12-15).
          winner = (s.rivals ?? []).find((r) => r.id === top.r.id) ?? winner;
          toYou = Math.max(0, Math.round(s.cash - cash0));
          sweepLocIdleCash(s, { announce: true });
        }
        // EACH DEED CLOSES ON ITS SHARE of the one cheque: the seller's
        // mortgage on it is paid off out of that share (then its line), and
        // the winner's debt is written deed by deed (rivalDebt).
        const marks = p.bbls.map((b) => {
          const rec = resolveRec(parcels, s, b);
          const v = rec ? Math.max(1, assetValue(rec, s.econ, gradeOf(s, rec))) : 1;
          return { bbl: b, v, noi: rec ? inPlace(rec, s, b, v).noi : 0, klass: rec?.class, condition: rec ? gradeOf(s, rec) : undefined };
        });
        const markV = marks.reduce((a, x) => a + x.v, 0) || 1;
        // each deed's share of the one price, by its mark; the last takes the
        // rounding, so the shares sum to the price the winner pays (money-audit)
        const shares = new Map<string, number>();
        {
          let left = p.ask;
          p.bbls.forEach((b, i) => {
            const sh = i === p.bbls.length - 1 ? left : Math.round(p.ask * ((marks.find((x) => x.bbl === b)?.v ?? 1) / markV));
            shares.set(b, sh); left -= sh;
          });
        }
        const shareOf = (b: string) => shares.get(b) ?? 0;
        for (const b of p.bbls) {
          // Player deeds already left via acceptSaleOffer; rival-to-rival still
          // needs the register move below.
          if (p.player && !s.holdings[b]) {
            const rec = resolveRec(parcels, s, b);
            if (rec) {
              if (!winner.bbls.includes(b)) winner.bbls.push(b);
              (winner.heldSince ??= {})[b] = s.month;
              noteDeal(winner, b, s.month);
              s.lastTradeM ??= {}; s.lastTradeM[b] = s.month;
            }
            continue;
          }
          const rec = resolveRec(parcels, s, b);
          if (!rec) continue;
          const prev = ownerOf(s, b);
          if (prev) {
            prev.bbls = prev.bbls.filter((x) => x !== b); forgetDeed(prev, b, s);
            if (prev.failedM === undefined) {
              const share = shareOf(b);
              const cost = streetSaleCost(share, s), relief = settleSale(s, prev, b, share, cost);
              prev.cash += share - relief - cost;
              mleg(s, rk(prev), "cash", share, "sale", rk(winner));
              mleg(s, rk(prev), "cash", -relief, "repay", "bank:*");
              mleg(s, rk(prev), "cash", -cost, "saleCosts", "x:costs");
              mleg(s, rk(winner), "cash", -share, "purchase", rk(prev));
            } else {
              mleg(s, rk(winner), "cash", -shareOf(b), "purchase", "x:receiver");
            }
          } else mleg(s, rk(winner), "cash", -shareOf(b), "purchase", "x:receiver");
          // the desk's REO sale trues its charge-off up, deed by deed, as a
          // single REO listing's sale does (lenders.ts settleReoSale)
          const bk = p.reoBooks?.[b];
          if (bk && p.sellerLender) { settleReoSale(s, { bbl: b, receiverFor: p.sellerLender, ...bk }, shareOf(b)); settleReoSurplus(s, { bbl: b, ...bk }, shareOf(b)); }
          if (!winner.bbls.includes(b)) winner.bbls.push(b);
          (winner.heldSince ??= {})[b] = s.month;
          noteDeal(winner, b, s.month);
          s.lastTradeM ??= {}; s.lastTradeM[b] = s.month;
        }
        // one transaction, every building's diligence: the team works the book off (rivals.ts packageRoom)
        notePackage(s, winner, p.bbls.filter((b) => winner.bbls.includes(b)), s.month);
        if (p.player) {
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `${winner.name} has bought your ${conveyed}-building package at ${money(p.ask)} — one closing, `
              + `${money(debtOff)} of debt retired from proceeds, ${money(toYou)} net cash.`,
          });
          winner.cash -= winEq;
          mleg(s, rk(winner), "cash", -p.ask, "purchase", "player");
          mleg(s, rk(winner), "cash", winDebt, "draw", "bank:*");
          noteDeployed(winner, winEq);
          financePackage(s, winner, winDebt, marks);
          winner.aum = Math.round((winner.aum ?? 0) + p.ask);
          s.portfolios = s.portfolios.filter((x) => x.id !== p.id);
          continue;
        }
        winner.cash -= winEq;
        mleg(s, rk(winner), "cash", winDebt, "draw", "bank:*");
        noteDeployed(winner, winEq);
        financePackage(s, winner, winDebt, marks);
        winner.aum = Math.round((winner.aum ?? 0) + p.ask);
        // The seller was paid deed by deed above, net of the loans on them.
        const seller = p.sellerId ? (s.rivals ?? []).find((r) => r.id === p.sellerId) : null;
        s.portfolios = s.portfolios.filter((x) => x.id !== p.id);
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${winner.name} has bought ${p.bbls.length} buildings from ${seller?.name ?? p.sellerLender ?? "a receiver"} in a single transaction at ${money(p.ask)}. `
            + `${((1 - p.ask / Math.max(1, p.gross)) * 100).toFixed(0)}% under individual appraisals.`,
        });
        continue;
      }
    }

    // --- 2. THE PRICE WALK ------------------------------------------------
    // A receiver cuts every quarter until it clears. Everybody else has an
    // expiry and a floor: a fund selling into strength will take the book back
    // off the market rather than give it away.
    const age = s.month - p.listedM;
    if (age > 0 && age % 3 === 0) {
      if (p.reo) {
        // NO FLOOR, ONLY PATIENCE RUNNING OUT. This is the mechanism the whole
        // bad-debt story needed: a bank holding REO is losing money every month
        // it holds it, so the number comes down until somebody says yes. Cuts
        // accelerate — the first is a nudge, the sixth is an admission.
        const cut = 0.035 + 0.008 * Math.min(8, p.cuts);
        p.ask = Math.round(p.ask * (1 - cut) / 1000) * 1000;
        p.cuts++;
        p.expiresM = s.month + 12;
        if (p.talks && p.talks.theirPrice > p.ask) p.talks.theirPrice = p.ask;
        if (p.cuts === 4 || p.cuts === 8) {
          s.news.unshift({
            q: s.month, kind: "warn",
            text: `${p.sellerLender} has cut the ${p.bbls.length}-building ${p.reoBorrower ? `${p.reoBorrower} ` : ""}book again, to ${money(p.ask)} — `
              + `${((1 - p.ask / Math.max(1, p.gross)) * 100).toFixed(0)}% under appraisal now. `
              + `Held ${Math.round(age / 12)} years.`,
          });
        }
        // AND EVENTUALLY IT BREAKS UP. A book nobody wants whole gets sold in
        // pieces, which is worse for the bank and better for everyone else.
        if (p.cuts >= 10) {
          for (const b of p.bbls) {
            const rec = resolveRec(parcels, s, b);
            if (!rec || s.holdings[b] || s.listings.some((l) => l.bbl === b)) continue;
            const v = assetValue(rec, s.econ, gradeOf(s, rec));
            s.listings.push({
              // priced to move: what the best buyer on the street would pay
              // for it (propmarket.ts forcedSaleAsk — its value, not this
              // month's cash; a deal that cannot be funded still fails at the table)
              bbl: b, ask: Math.round((forcedSaleAsk(s, parcels, rec, b, v) || v) / 1000) * 1000,
              listedM: s.month, expiresM: s.month + 12, distress: true,
              // ...and it takes the best bid: a book cut ten times and broken
              // up has no floor left, only the room (step 5 P1: the stamp says so)
              reserve: 0,
              // STILL THE DESK'S (2026-12-04): each piece is its REO listing,
              // named and booked as every other one is, so a sale pays the
              // receiver and trues the charge-off up, and the register's read
              // does not hand the desk's building to a private holder
              receiverFor: p.sellerLender, reason: "receiver",
              ...(p.reoBooks?.[b] ?? {}),
            });
          }
          s.portfolios = s.portfolios.filter((x) => x.id !== p.id);
          s.news.unshift({
            q: s.month, kind: "warn",
            text: `${p.sellerLender} broke up the ${p.reoBorrower ?? "receivership"} package. `
              + `All ${p.bbls.length} buildings listed individually at discounted prices.`,
          });
        }
      } else if (p.ask > p.gross * 0.72) {
        p.ask = Math.round(p.ask * 0.972 / 1000) * 1000;
        p.cuts++;
        if (p.talks && p.talks.theirPrice > p.ask) p.talks.theirPrice = p.ask;
      }
    }

    // --- 3. expiry ---------------------------------------------------------
    if (!p.reo && s.month >= p.expiresM) {
      if (p.player) {
        for (const b of p.bbls) { const h = s.holdings[b]; if (h) delete h.inPackage; }
        s.news.unshift({
          q: s.month, kind: "info",
          text: `Package withdrawn unsold · ${p.bbls.length} buildings. No buyer this year.`,
        });
      }
      s.portfolios = s.portfolios.filter((x) => x.id !== p.id);
    }
  }

  // --- 3b. A COMPETITOR'S WHOLE RELATIONSHIP, TAKEN BACK IN ONE MONTH ------
  //
  // This is the supply the file's header promised and the game had no way to
  // produce. A firm on this street that fails does not hand back a building —
  // it hands back everything it still owns, in one Friday, to the desks that
  // financed it, and the desk with the largest piece of it leads the workout.
  // A bank does not want to be a landlord eleven times over, so the book goes
  // out whole, priced at what clears the balance sheet rather than at what the
  // buildings are worth: see `openReoPortfolio`. It then walks its own number
  // down every quarter until somebody says yes, which is the whole of section 2
  // above.
  //
  // Four buildings is the floor, because two is a pair of deals and the point
  // of a package is that the list of people who can write the cheque is short.
  for (const r of s.rivals ?? []) {
    if (r.failedM !== s.month || r.bbls.length < 4) continue;
    if (s.portfolios.some((pf) => pf.reoBorrower === r.name)) continue;
    const { desk, owed } = receiverDeskFor(s, parcels, r);
    if (!desk) continue;
    const take = r.bbls.filter((b) => !s.holdings[b]);
    if (take.length < 4) continue;
    openReoPortfolio(s, parcels, desk, take, r.name, owed);
    // AND IT IS AN ALERT, NOT A LINE IN THE PAPER. A failure takes one hundred
    // per cent of what the firm still owned — everything left goes to the
    // desks in the same month, which clears the ">=75% of a portfolio
    // foreclosed" bar by construction — and it is simultaneously the single
    // best buying window in this business and a warning about the desk that
    // just ate the loss. Four buildings is the floor so a two-building shop
    // winding up does not interrupt anybody.
    const p = s.portfolios.find((x) => x.reoBorrower === r.name);
    raiseAlert(s, {
      kind: "portfolio", tone: "bad",
      title: `${desk} has taken back the whole of ${r.name}`,
      body: `${take.length} buildings went to the lenders this month — everything ${r.name} still owned. `
        + `${desk} is selling them as one package, priced to the loan rather than value. `
        + `On Marketplace under Books for sale; all cash, no financing. `
        + `Price cut each quarter until it sells.`,
      detail: p
        ? `${money(p.ask)} for the package against ${money(p.gross)} of buildings — ${((1 - p.ask / Math.max(1, p.gross)) * 100).toFixed(0)}% back from the sum of the parts.`
        : `${money(owed)} of debt against ${take.length} buildings.`,
    });
  }

  // --- 4. a rival winds a book down as one ticket --------------------------
  // A fund at the end of its life would rather do one closing than eleven.
  // That is now the fund's own decision at its deadline (rivals.ts windDown,
  // step 6.11, which calls listWindDownPackage below), not an annual review
  // on a month staggered by a hash of the firm's id two years past a style's
  // hold clock.
}

/**
 * A FUND'S LAST BUILDINGS AS ONE TICKET (step 6.11). Called by rivals.ts
 * windDown when four or more of a fund's deeds are left at the point the
 * fourth-last must go to market on forced terms: one closing instead of
 * four or more, each with its own diligence, inside the time the extension
 * has left. Four is the street's floor for a package (section 3b: two is a
 * pair of deals). The book clears at what the firms that can fund the whole
 * cheque bid (section 1), never under what clears the loans on it (each
 * deed's forced reserve, propmarket.ts sellerTerms). It runs to the fund's
 * hard end (`expiresM`).
 *
 * A SELLER LISTS A PACKAGE ONLY WHERE A BUYER CAN CLOSE IT (step 9.03): at
 * least one living firm (packageCanClose: its box admits every deed, its
 * equity covers the cheque at the ask, its leverage after stays under its
 * ceiling) or the player (cash plus the undrawn line covers the ask and the
 * closing costs, buyPortfolio's own test) [D: a seller's broker lists a book
 * as one ticket only when the buyer list for it is not empty]. One package
 * per seller. This replaces a cap of three non-player packages on the street
 * [K]. False when nobody can close it and the fund sells deed by deed.
 */
export function packageBuyers(s: GameState, parcels: ParcelTable, sellerId: string, bbls: string[], ask: number): number {
  let n = fundableNow(s, parcels) >= ask * (1 + BUY_CLOSING) ? 1 : 0;
  for (const x of s.rivals ?? []) if (x.id !== sellerId && packageCanClose(s, parcels, x, bbls, ask)) n++;
  return n;
}
export function listWindDownPackage(s: GameState, parcels: ParcelTable, r: Rival, take: string[], expiresM: number, calledHome: boolean): boolean {
  s.portfolios ??= [];
  if (take.length < 4 || s.portfolios.some((p) => p.sellerId === r.id)) return false;
  const gross = grossOf(s, parcels, take);
  // A FUND AT THE END OF ITS LIFE must sell, but not for less than clears
  // the loans on the book (propmarket.ts sellerTerms, forced).
  let reserve = 0;
  for (const b of take) {
    const rec = resolveRec(parcels, s, b);
    if (rec) reserve += sellerTerms(s, parcels, r, rec, b, Math.max(1, assetValue(rec, s.econ, gradeOf(s, rec))), "forced").reserve;
  }
  const ask = Math.round(Math.max(gross, reserve) / 1000) * 1000;
  if (packageBuyers(s, parcels, r.id, take, ask) < 1) return false;
  s.portfolios.push({
    id: `pf${s.nextPortfolioId = (s.nextPortfolioId ?? 1) + 1}`,
    bbls: take, ask, gross, reserve,
    listedM: s.month, expiresM, cuts: 0, sellerId: r.id,
    reason: calledHome
      ? `${r.name}'s investors have called their money home, and it would rather do one closing than ${take.length}.`
      : `${r.name} is winding the fund down and would rather do one closing than ${take.length}.`,
  });
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `${r.name} has put ${take.length} buildings on the market as one package at ${money(ask)}. `
      + `${calledHome ? "Money called home" : "Fund-life sale"}; it clears at what the firms that can fund the whole cheque bid.`,
  });
  return true;
}

/**
 * A BANK TAKES A BORROWER'S WHOLE RELATIONSHIP INTO RECEIVERSHIP.
 *
 * Called when a lender ends up holding more than one building off the same
 * failed borrower. It does not want to be a landlord eleven times over, so the
 * book goes out as one ticket, a little under the market — and then it walks
 * its own price down, quarter after quarter, until somebody takes it. That is
 * the whole answer to "what happens when nobody bids".
 */
export function openReoPortfolio(
  s: GameState, parcels: ParcelTable, lender: string, bbls: string[], borrower?: string,
  // WHAT THE DESK IS CARRYING THE BOOK AT. Supplied when the caller knows —
  // a failed sponsor's remaining debt is exactly what the desks took the book
  // against — and omitted when it does not, which is the player's own
  // foreclosures coming off the July docket in auction.ts.
  basis?: number,
) {
  const clean = bbls.filter((b) => !s.holdings[b]);
  if (clean.length < 2) return;
  const gross = grossOf(s, parcels, clean);
  if (gross <= 0) return;
  // WHERE A BANK STARTS, and it depends on the bank.
  //
  // With a known basis this is the same rule the single-asset receiver listings
  // use (rivals.reoAsk): a desk with capital markets the book properly and
  // wants the mark; one with its regulator in the building wants the loan off
  // the balance sheet at what it is carried at, and takes the market when the
  // loan is above it. `lenderPressure` interpolates and is zero for a healthy
  // desk, so there is no discount to be had from a bank that does not need one.
  // Without a basis it opens at 80-100% of the parts and finds out from there,
  // which is what it always did.
  //
  // AND ON A FAILED SPONSOR'S BOOK THE OPENING NUMBER IS USUALLY THE MARK, not
  // a bargain: measured over 28 receivership packages on three unplayed
  // centuries the opening discount off the sum of the parts is 0.0% at the
  // median. That is the right answer and it is worth being explicit about it.
  // A firm that failed is a firm whose debt had caught its buildings, so the
  // desk's basis is ABOVE the market and there is nothing in the basis to give
  // away. The discount on a dead borrower's book is not in the opening price,
  // it is in section 2 — the quarterly walk down, which is the only thing that
  // finds out what a book nobody wants is actually worth.
  const p = basis !== undefined ? lenderPressure(lenderByName(s, lender)) : 0;
  const open = basis !== undefined
    ? Math.max(1000, Math.round((gross * (1 - p) + Math.min(gross, Math.max(0, basis)) * p) / 1000) * 1000)
    : Math.round(gross * rrange(s, 0.80, 1.00) / 1000) * 1000;
  // the desk's book on each deed travels with the package (settleReoSale at its sale)
  const reoBooks: NonNullable<PortfolioListing["reoBooks"]> = {};
  for (const l of s.listings) {
    if (clean.includes(l.bbl) && l.receiverFor === lender && ((l.reoBook && l.reoBook > 0) || l.reoSurplus)) {
      reoBooks[l.bbl] = { reoBook: l.reoBook ?? 0, reoLoss: l.reoLoss, reoShare: l.reoShare, ...(l.reoSurplus ? { reoSurplus: l.reoSurplus } : {}) };
    }
  }
  s.listings = s.listings.filter((l) => !clean.includes(l.bbl));
  s.portfolios ??= [];
  s.portfolios.push({
    id: `pf${s.nextPortfolioId = (s.nextPortfolioId ?? 1) + 1}`,
    bbls: clean, ask: open, gross, listedM: s.month, expiresM: s.month + 12,
    cuts: 0, reo: true, sellerLender: lender, reoBorrower: borrower,
    ...(Object.keys(reoBooks).length ? { reoBooks } : {}),
    reason: `${lender} took the whole relationship. They are not landlords and they are carrying it at a loss every month.`,
  });
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${lender} has taken ${clean.length} buildings${borrower ? ` off ${borrower}` : ""} into receivership and put the book out whole at ${money(open)}. `
      + `Package on Marketplace under Books for sale. `
      + `Price cut each quarter until it sells.`,
  });
}
