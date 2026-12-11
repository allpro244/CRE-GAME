// SELLING MORE THAN ONE BUILDING AT A TIME.
//
// Everything on this desk has been a one-asset business: one sign, one run,
// one buyer, one closing. That is how a broker sells a building and it is not
// how anybody exits a book. The two transactions that actually move real
// estate at scale are the portfolio trade and the entity trade, and both work
// on a principle that is almost the opposite of a single sale:
//
//   YOU ARE NOT SELLING THE AVERAGE. YOU ARE SELLING THE WORST ONE.
//
// A bundle prices off its weakest member, because the buyer is being made to
// take the half-empty office to get the two stabilised apartment blocks, and
// they will price that risk rather than accept it. Which is exactly why
// sellers bundle: it is the only way the half-empty office ever trades at all.
// The premium for scale is real but small — an institution will pay a couple
// of points for size, homogeneity and one management platform. The discount
// for a mixed bag is much larger than the premium, and the discount for size
// itself past a certain cheque is larger still, because in a city this size
// there are perhaps four buyers who can write it.
//
// So the decision this creates is a genuine one and it is not obvious: sell
// them one at a time and take three years and the best price on each, or
// clear the whole position in a quarter and pay for the privilege. In a
// falling market the second one is right, and it stops being right about six
// months after everybody has worked that out.
import type { ParcelTable } from "@/data/types";
import type { Exit, GameState, Holding, Rival } from "./types";
import { logBooks, moveDeposit, moveFundCash, vehiclePay, monthLabel, raiseAlert, cloneState, closeDeedLedger, mleg, rk } from "./types";
import { firmShort } from "./firm";
import { rrange } from "./market";
import { sweepLocIdleCash } from "./credit";
import { leaveDeedCond, ownedHoldingValue, ownedHoldingNoiYr, resolveRec, holdingNOIYr, asIfOwned, rentableSf, useRentableSf, inPlace, asOutsider, marketAppraisal } from "./value";
import { depositsOn, settleDeedPayablesAtExit } from "./leasing";
import { recordComp } from "./comps";
import { EXCHANGE_WINDOW_M, openExchange, transferGroundLeaseOffBook, saleProceedsToSeller } from "./actions";
import { FACILITY_MIN_ASSETS } from "./facility";
import { sponsorStanding } from "./sponsor";
import { money } from "./money";
import { purseOf, partnerShare } from "./vehicles";
import { livingRivals, deployRamp, noteDeployed, packageRoom, notePackage, noteDeal } from "./rivals";
import { hash01 } from "./hash";
import { packageCanClose, packageFinance } from "./portfoliosale";
import { financePackage } from "./rivalDebt";
import { logFirm } from "./firmLog";
import { BUY_CLOSING, dealView, packageBids } from "./propmarket";

const clone = (s: GameState): GameState => cloneState(s);

/** How full a building physically is, counting flats and commercial together. */
function occOf(rec: { bldgArea: number; floors: number }, h: Holding): number {
  if (!rec.bldgArea) return 0;
  const comm = h.tenants.reduce((a, t) => a + t.sf, 0);
  const res = useRentableSf(rec as never, "multifamily") * (h.occ ?? 0);
  return Math.min(1, (comm + res) / Math.max(1, rentableSf(rec)));
}

/** How long a portfolio stays on the market before the process goes stale. */
const RUN_M = 9;
/** A desk underwrites a book only when its indicative is at least this share of the ask ([K], 2026-11-11: a quarter over is the walk-away). */
const REACH = 0.8;
/** A fund behind its pace rings an owner unprompted once this far through the cycle to its LPs' next review, which it would lose at today's pace (deployRamp, rivals.ts) — past half the time to its deadline ([K]). */
export const RING_RAMP = 0.5;

/**
 * WHO WRITES PORTFOLIO CHEQUES IN THIS TOWN: the firms on the Players list
 * that could close this exact book at this price, out of their own cash with
 * their leverage inside their own limit (`packageCanClose`).
 *
 * This was a list of six desks that existed nowhere else in the game —
 * "Kestrel Core Fund", "Marchpane Institutional" — with a minimum ticket each
 * and no balance sheet. They bid on the player's book, won it, paid with money
 * that did not exist, and the buildings went into no one's portfolio. The
 * owner built the largest book in the city, offered it, and was bid on by a
 * name that was not on the players list. A buyer is now somebody you can
 * click on, and the cheque comes out of its account; when nobody on the street
 * is big enough, there is no bid.
 */
export function portfolioBuyers(s: GameState, parcels: ParcelTable, bbls: string[], price: number): Rival[] {
  return livingRivals(s).filter((r) => packageCanClose(s, parcels, r, bbls, price));
}

/** How many firms on the street can underwrite this book at this price. */
export function portfolioBuyerDepth(s: GameState, parcels: ParcelTable, bbls: string[], price: number): number {
  return portfolioBuyers(s, parcels, bbls, price).length;
}

export interface PortfolioQuote {
  /** What the buildings are worth one at a time, added up. */
  sumOfParts: number;
  /** What a bundle of exactly these buildings is worth. */
  indicative: number;
  /** indicative ÷ sumOfParts − 1. Usually negative, and that is the point. */
  spreadPct: number;
  /** Every adjustment, in the words a broker would use. */
  why: { label: string; pct: number }[];
  /** Roughly how many buyers in this city can write this cheque. */
  depth: number;
  count: number;
  /**
   * THE NUMBER THE BUYER CONVERTS THE ASK INTO, for the bundle as one ticket.
   *
   * A portfolio is quoted as a cap rate, not as a price — an institution's
   * committee paper has one going-in yield on it and the price is whatever
   * that yield implies. The desk was showing the ask in dollars and the spread
   * against the sum of the parts, neither of which is the number the buyer is
   * actually underwriting to, so a player could take a book to market with no
   * idea whether they were asking a 5% or an 8%.
   *
   * Aggregate NOI, not an average of per-building cap rates: yields do not
   * average, and blending them by anything other than income is one of the
   * standard ways to be wrong about a portfolio. Struck the same way the
   * single-building card strikes it — re-assessed AT THE ASK through
   * `asIfOwned`, because the tax bill a buyer inherits is set by what they pay
   * and not by what the seller paid.
   */
  noiYr: number;
  /** The going-in cap the CURRENT ask implies, in percent. 0 when unknowable. */
  capAtAsk(ask: number): number;
}

/**
 * WHAT A BUNDLE IS WORTH, and why it is not the sum of the parts.
 *
 * Each term below is a real thing an acquisitions committee does to a rent
 * roll, and every one of them is readable in the UI before you commit, because
 * a discount you cannot see coming is a punishment rather than a decision.
 */
export function portfolioQuote(s: GameState, parcels: ParcelTable, bbls: string[]): PortfolioQuote {
  const rows = bbls
    .map((b) => ({ bbl: b, h: s.holdings[b], rec: resolveRec(parcels, s, b) }))
    .filter((r) => r.h && r.rec) as { bbl: string; h: Holding; rec: NonNullable<ReturnType<typeof resolveRec>> }[];
  const vals = rows.map((r) => ownedHoldingValue(s, parcels, r.h));
  const sumOfParts = Math.round(vals.reduce((a, v) => a + v, 0));
  const why: { label: string; pct: number }[] = [];
  if (!rows.length || sumOfParts <= 0) {
    return { sumOfParts: 0, indicative: 0, spreadPct: 0, why, depth: 0, count: 0, noiYr: 0, capAtAsk: () => 0 };
  }

  // --- scale ---------------------------------------------------------------
  // An institution pays a little for size: one diligence, one closing, one
  // property-management contract instead of nine. It is worth two or three
  // points and no more, and it is the only term here that is ever positive.
  const scale = Math.min(0.035, 0.006 * Math.log2(Math.max(2, rows.length)) + Math.min(0.018, sumOfParts / 4e9));
  if (rows.length > 1) why.push({ label: `Scale — one diligence, one closing, ${rows.length} deeds`, pct: scale });

  // --- homogeneity ---------------------------------------------------------
  // A clean single-class portfolio in one submarket underwrites itself. A
  // scattered mixed bag is nine separate underwritings sold as one, and the
  // buyer charges for every one of them.
  const byClass = new Map<string, number>();
  const byDistrict = new Map<string, number>();
  rows.forEach((r, i) => {
    const k = r.rec.class;
    byClass.set(k, (byClass.get(k) ?? 0) + vals[i]);
    const d = r.rec.district ?? "?";
    byDistrict.set(d, (byDistrict.get(d) ?? 0) + vals[i]);
  });
  const topClass = Math.max(...byClass.values()) / sumOfParts;
  const topDist = Math.max(...byDistrict.values()) / sumOfParts;
  // 100% one class is clean; a four-way split is a car boot sale
  const mixed = -(1 - topClass) * 0.075 - (1 - topDist) * 0.03;
  if (mixed < -0.002) {
    why.push({
      label: topClass < 0.6
        ? `Mixed asset classes — ${byClass.size} of them, no majority`
        : `Not quite one story — ${(topClass * 100).toFixed(0)}% ${[...byClass.entries()].sort((a, b) => b[1] - a[1])[0][0]}, ${byDistrict.size} districts`,
      pct: mixed,
    });
  }

  // --- THE WEAKEST MEMBER --------------------------------------------------
  // The whole reason a portfolio trade exists. The buyer underwrites the
  // problems, not the average, and the more of the value that sits in a
  // half-empty or tired building the harder the blend gets marked. This is
  // simultaneously why you bundle — that building has no bid on its own — and
  // why it costs you on the ones that did.
  let weak = 0;
  rows.forEach((r, i) => {
    // A performing leased fee is income paper — do not haircut it as a vacant
    // shell just because resolveRec shows the lessee's building empty of YOUR tenants.
    if (r.h.groundLeased) return;
    const built = r.rec.class !== "land" && r.rec.bldgArea > 0;
    const occ = built ? occOf(r.rec, r.h) : 1;
    const share = vals[i] / sumOfParts;
    let d = 0;
    if (built && occ < 0.82) d += (0.82 - occ) * 0.42;
    if (r.h.condition === "standard") d += 0.03;
    if (r.h.condition === "worn") d += 0.09;
    if (r.h.condition === "obsolete") d += 0.20;   // they are pricing a rebuild, not a building
    if (!built) d += 0.06;                       // dirt in an income portfolio is a rounding error nobody wants
    weak += share * d;
  });
  if (weak > 0.002) {
    why.push({ label: "Underwritten off the weakest buildings, not the average", pct: -weak });
  }

  // --- who can actually write this cheque ----------------------------------
  // Asked at the price the book is indicated at before this term.
  const before = Math.round(sumOfParts * (1 + why.reduce((a, x) => a + x.pct, 0)));
  const depth = portfolioBuyerDepth(s, parcels, rows.map((r) => r.bbl), before);
  if (depth <= 0) {
    why.push({
      label: "No firm in town can fund this book in one cheque — sell them one at a time",
      pct: -0.08,
    });
  } else {
    const thin = depth === 1 ? -0.06 : depth === 2 ? -0.025 : 0;
    if (thin < 0) {
      why.push({
        label: `Thin bidder pool — ${depth} firm${depth === 1 ? "" : "s"} in town can fund it`,
        pct: thin,
      });
    }
  }

  // --- the cycle -----------------------------------------------------------
  // A portfolio bid is a leveraged bid. When the debt markets are shut there
  // is no such thing as a big cheque, at any cap rate — this is the single
  // largest term in a real downturn and the reason distressed sellers sell one
  // building at a time.
  const ci = s.econ.creditIdx ?? 1;
  const credit = -Math.max(0, 1 - ci) * 0.18;   // the credit window is the term; no label on top
  if (credit < -0.004) {
    why.push({ label: ci < 0.8 ? "Credit is tight — nobody is funding a portfolio right now" : "Financing markets are soft", pct: credit });
  }

  // --- your name -----------------------------------------------------------
  const st = sponsorStanding(s);
  if (st.advanceCut > 0) {
    why.push({ label: "Your record — buyers price a forced seller", pct: -Math.min(0.05, st.advanceCut * 0.6) });
  }

  // --- how much of your book this is ---------------------------------------
  // Selling everything you own tells the market something, and the market
  // charges you for telling it.
  const bookShare = sumOfParts / Math.max(1, Object.keys(s.holdings).reduce((a, b) => {
    const rec = resolveRec(parcels, s, b); const h = s.holdings[b];
    return a + (rec && h ? ownedHoldingValue(s, parcels, h) : 0);
  }, 0));
  if (bookShare > 0.75 && rows.length >= 3) {
    why.push({ label: "This is essentially your whole book — everybody knows why you are selling", pct: -0.02 });
  }

  // A FLOOR UNDER THE BLEND. Every term above is defensible on its own and
  // they compound: an empty mixed bag, in a crunch, from a sponsor with a
  // record, too big for the room, arrives at eighty points of discount, and
  // there is no such trade. Past about forty points a real seller stops
  // bundling and sells them one at a time, because that is strictly better —
  // so the model has to stop there too. In a genuine crunch the bundle does
  // not get cheaper; it simply gets no bid at all, which is what the arrival
  // rate in tickPortfolio already does.
  const total = Math.max(-0.40, why.reduce((a, x) => a + x.pct, 0));
  const indicative = Math.round(sumOfParts * (1 + total));
  // Income for the bundle, each building re-assessed at its share of the ask.
  // Land and anything unbuilt contributes nothing and is not an error: a site
  // in a portfolio is sold on the dirt, and dividing by an ask that includes it
  // is exactly what depresses a mixed book's quoted yield in life.
  const noiAt = (ask: number) => rows.reduce((a, r, i) => {
    // Ground coupon is deed income even when the resolved class is still land
    // (lessee mid-build) or a vacant shell of theirs.
    if (r.h.groundLeased) return a + Math.max(0, ownedHoldingNoiYr(s, parcels, r.h));
    if (r.rec.class === "land" || !r.rec.bldgArea) return a;
    const share = sumOfParts > 0 ? vals[i] / sumOfParts : 1 / rows.length;
    const px = Math.max(1, Math.round(ask * share));
    const n = holdingNOIYr(r.rec, s.econ,
      asIfOwned(s, r.bbl, px, { roll: r.h.tenants, occ: r.h.occ, cond: r.h.condition }, r.rec), s.month);
    return a + Math.max(0, n);
  }, 0);
  return {
    sumOfParts, indicative, spreadPct: total, why, depth, count: rows.length,
    noiYr: Math.round(noiAt(indicative)),
    capAtAsk: (ask: number) => (ask > 0 ? (noiAt(ask) / ask) * 100 : 0),
  };
}

/** Take a bundle to market. */
/** Is this deed on the live fund's book (rather than the sponsor's balance sheet)? */
export function onFundBook(s: GameState, bbl: string): boolean {
  return purseOf(s, s.holdings[bbl]) === "fund";
}

/** A bundle with deeds on both the fund's book and the sponsor's. */
export function mixesVehicles(s: GameState, bbls: string[]): boolean {
  let fund = 0;
  for (const b of bbls) if (onFundBook(s, b)) fund++;
  return fund > 0 && fund < bbls.length;
}

export function listPortfolio(
  s: GameState, parcels: ParcelTable, bbls: string[], ask: number,
): { s: GameState; err?: string; msg?: string } {
  if (s.portfolioSale) {
    // ONE PROCESS AT A TIME, AND SAY WHICH ONE. An unsolicited approach sits in
    // the same slot as a marketed book, so the refusal has to name the thing
    // that is actually in the way — a player who never listed anything was
    // being told they had a portfolio in the market.
    const buyer = s.portfolioSale.bids?.[0]?.name;
    return {
      s,
      err: s.portfolioSale.unsolicited
        ? `${buyer ?? "A buyer"} has approached you about ${s.portfolioSale.bbls.length} of your buildings. `
          + `Answer that or tell them no before you take a book of your own to market — one process at a time.`
        : "You already have a portfolio in the market. One process at a time.",
    };
  }
  const clean = [...new Set(bbls)].filter((b) => s.holdings[b]);
  // THE LPs' BUILDINGS AND THE SPONSOR'S DO NOT SHARE A PRICE. One number for
  // a mixed bundle is the GP deciding, on both sides, how much of it the fund
  // gets — the conflict an LPAC exists to refuse. Bundle either book, not both.
  if (mixesVehicles(s, clean)) {
    return { s, err: "Cannot mix fund and firm buildings in one portfolio (LP conflict). Sell the fund's buildings separately." };
  }
  // A partner's building does not go into somebody else's package without them.
  if (clean.some((b) => partnerShare(s, s.holdings[b]) > 0)) return { s, err: "One building has a JV partner with consent rights. Sell it alone or buy them out first." };
  if (clean.length < 2) return { s, err: "A portfolio needs at least two buildings." };
  if (clean.some((b) => s.workouts?.[b])) {
    return { s, err: "One building is in default workout. Resolve it first." };
  }
  // A CRANE IS NOT SALEABLE, IN A BUNDLE OR OUT OF ONE. `listForSale` has
  // always refused a deed under construction; this path did not, and the close
  // deletes the holding without touching the development — a job still drawing
  // its construction loan and still due to deliver, on land somebody else now
  // owns. Same rule, same reason, both directions.
  const cranes = clean.filter((b) => s.developments[b]);
  if (cranes.length > 0) {
    return {
      s,
      err: `${cranes.length === 1 ? "One of these has" : `${cranes.length} of these have`} a crane on site. `
        + `Deliver it first or exclude it.`,
    };
  }
  // A PLEDGED DEED IS NOT A REFUSAL, IT IS A COST. This used to bounce the
  // whole bundle if a single building sat in the facility, and told the player
  // to release it first — which `releaseFromFacility` refuses below three
  // deeds while the balance is live, so a facility-financed book could never
  // be sold as one at all. The close already settles the release per deed at
  // the premium (see `portfolioSettlement`), and repays the balance outright
  // when the pool falls through its floor. The premium is still charged and it
  // is on the desk and the card before you commit; what has gone is the wall.
  const q = portfolioQuote(s, parcels, clean);
  if (ask <= 0) return { s, err: "Name a price." };
  // AN EMPTY ROOM IS NOT A PROCESS. Rolling the arrival die against zero
  // buyers used to burn nine months of silence and then call the book stale —
  // which reads as "the market passed" when the truth is nobody was ever
  // invited. Say so at the door.
  if (q.depth <= 0) {
    return {
      s,
      err: `No firm in town can fund a ${money(q.sumOfParts)} portfolio. `
        + `Sell individually, or wait for a bigger buyer.`,
    };
  }
  const next = clone(s);
  // A building cannot be in two processes at once.
  for (const b of clean) if (next.holdings[b]?.sale) delete next.holdings[b].sale;
  next.portfolioSale = { bbls: clean, ask: Math.round(ask), listedM: next.month, sumOfParts: q.sumOfParts, bids: [] };
  const eager = Math.min(1, q.indicative / Math.max(1, ask));
  const richAsk = ask > q.indicative * 1.05;
  // What the pool takes out of this trade, said at the door rather than at the
  // table. The desk prints the same two numbers off the same function.
  const book = portfolioSettlement(next, parcels, clean, Math.round(ask));
  const pledged = book.release + book.facilityDue;
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Portfolio listed · ${clean.length} buildings · ask ${money(ask)} vs `
      + `${money(q.sumOfParts)} sum of marks: `
      + `${ask >= q.sumOfParts ? "a premium" : `${((1 - ask / q.sumOfParts) * 100).toFixed(0)}% under the sum of the parts`}. `
      + `${q.depth} firm${q.depth === 1 ? "" : "s"} in town can fund it. `
      + (richAsk
        ? `Above the indicated value (${money(q.indicative)}); expect thin interest. `
        : eager >= 0.95
          ? `Priced at the indication; expect a bid within a quarter. `
          : "")
      + (pledged > 0
        ? `${money(pledged)} goes to facility releases at closing (allocated shares at the `
          + `release premium${book.facilityDue > 0 ? `, plus full repayment once the pool drops below ${FACILITY_MIN_ASSETS} assets` : ""}). `
        : "")
      + `Process expires in ${RUN_M} months without an indication.`,
  });
  return { s: next, msg: richAsk ? "In the market — ask is rich against the indication." : "In the market." };
}

export function delistPortfolio(s: GameState): GameState {
  const next = clone(s);
  delete next.portfolioSale;
  return next;
}

/** Move the ask. A portfolio that has sat for six months is telling you something. */
export function repricePortfolio(s: GameState, ask: number): { s: GameState; err?: string; msg?: string } {
  if (!s.portfolioSale) return { s, err: "Nothing in the market." };
  // Nothing to reprice on a book you never listed: they named the number and
  // the answer to a number is a counter, not an ask.
  if (s.portfolioSale.unsolicited) {
    return { s, err: "Unsolicited bid; nothing to reprice. Counter or decline." };
  }
  if (ask <= 0) return { s, err: "Name a price." };
  const next = clone(s);
  const old = next.portfolioSale!.ask;
  next.portfolioSale!.ask = Math.round(ask);
  // Cutting the number restarts interest; raising it into a live process ends it.
  if (ask > old * 1.02) {
    next.portfolioSale!.bids = [];
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `Portfolio ask raised to ${money(ask)} mid-process. `
        + `All indications withdrawn.`,
    });
  } else {
    next.portfolioSale!.listedM = next.month - 1;
    next.news.unshift({ q: next.month, kind: "info", text: `Portfolio repriced to ${money(ask)}.` });
  }
  return { s: next, msg: "Repriced." };
}

/** Answer a bid with a number of your own. */
/**
 * HOW MUCH ROOM THIS BUYER HAS ABOVE ITS OWN BID.
 *
 * Every institution used to have the same one — an 11% ceiling, hardcoded and
 * identical for all of them — which made countering a rule to be learnt once
 * rather than a read on the counterparty. Committee-approved numbers are not
 * all the same distance from the opening bid: some desks open near their limit
 * because they want to look serious, some open low because they expect to be
 * countered. Four to sixteen per cent is that spread.
 */
function bidderLimit(s: GameState): number {
  return +(1 + rrange(s, 0.04, 0.16)).toFixed(3);
}

/**
 * ANSWERING A BUNDLE BID, AND THE THREE THINGS A BUYER CAN DO.
 *
 * Reported by the owner: "when you get an offer on your portfolio you have
 * listed, it seems if you counter it that they always reject the counter, no
 * matter what." Confirmed, and it was worse than that. The odds were:
 *
 *     counter +1%    36% they walk        +8%    81% they walk
 *     counter +5%    62% they walk       +11%   100% they walk
 *     anything at or beyond +11%         100%, always, with no exception
 *
 * `give = max(0, 1 - (stretch - 1) / 0.11)` reaches zero at exactly 11% and
 * stays there, so every counter past that point was a certainty rather than a
 * risk. And there were only two outcomes — they move, or they WITHDRAW and the
 * bid is deleted — so a failed counter did not fail, it destroyed the offer.
 *
 * That is not how a bid gets answered. A buyer who will not meet your number
 * usually restates their own and waits; walking away entirely is what happens
 * when you push far past their limit, not when you push past it at all. So
 * there are three outcomes now, which is what the table actually has:
 *
 *   THEY MOVE   inside their limit, and they split the difference.
 *   THEY HOLD   past it but not absurdly. Their number stands and stays on the
 *               table; you have had your go and can still take it.
 *   THEY WALK   far past it, or the bundle was never worth the trouble.
 *
 * And the limit is per-bidder now (see `bidderLimit`), so the question is what
 * THIS buyer will bear rather than what the rule says.
 */
export function counterPortfolio(s: GameState, price: number): { s: GameState; err?: string; msg?: string } {
  const ps = s.portfolioSale;
  const best = ps?.bids?.[0];
  if (!ps || !best) return { s, err: "Nothing to answer." };
  if (best.countered) return { s, err: "Already countered once." };
  const next = clone(s);
  const nb = next.portfolioSale!.bids[0];
  const stretch = price / Math.max(1, best.price);
  nb.countered = true;
  if (stretch <= 1.005) return { s, err: "That is their final price. Accept or decline." };

  const limit = best.limit ?? 1.11;
  if (stretch <= limit) {
    // Inside the committee's room. They still do not simply pay it — they split
    // the difference, which is what the room was for.
    const meet = Math.round(best.price + (price - best.price) * rrange(next, 0.45, 0.9));
    nb.price = meet;
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `${best.name} raised its portfolio bid to ${money(meet)}. Final.`,
    });
    return { s: next, msg: "Bid raised." };
  }

  // Past the limit. How far past decides whether this is a no or a goodbye —
  // a bundle is a discretionary purchase and there is always another one, but
  // nobody abandons a live file over a few per cent.
  const over = (stretch - limit) / Math.max(0.01, limit - 1);
  // The buyer's own limit decides, not a 30% coin: a counter less than its
  // room again past its limit is a no — it restates its bid and waits; one
  // further out than that is a goodbye, and it withdraws.
  if (over < 1) {
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `${best.name} declined ${money(price)}; holds at ${money(best.price)}, final.`,
    });
    return { s: next, msg: "Bid held." };
  }
  next.portfolioSale!.bids = next.portfolioSale!.bids.filter((b) => b.name !== best.name);
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `${best.name} withdrew from the portfolio rather than pay ${money(price)}.`,
  });
  return { s: next, msg: "Bidder walked." };
}

/** One deed inside a bundle, priced and settled on its own. */
export interface PortfolioLeg {
  bbl: string;
  address: string;
  /** Resolved class, or "land". What the player needs to recognise the deed. */
  cls: string;
  /** What it is worth on its own — the weight the bundle price is split by. */
  mark: number;
  /** Its share of the bundle price. */
  price: number;
  net: number; gain: number; tax: number; kick: number; breakFee: number;
  release: number; loanPayoff: number; toSeller: number;
}

/**
 * WHAT EVERY DEED IN A BUNDLE ACTUALLY SETTLES AT — one function, three readers.
 *
 * There is one price for the portfolio and one closing date, and underneath
 * that there are nine separate settlements: brokerage and transfer tax, the
 * mortgage and whatever mezzanine sits behind it, the participation, the
 * prepayment break, the facility release, the gain and the tax on it. This is
 * that schedule, and the decision card, the desk and the close all read it,
 * because the alternative is what was here before — the card netting through
 * `saleProceedsToSeller` (mezzanine included) while the close netted through
 * the senior balance alone. On a mezz-levered deed the player was shown one
 * number, paid another, and the mezzanine was written off with the holding.
 *
 * The pool is walked in the order the close walks it: each release is that
 * deed's allocated share of what is LEFT in the facility, at the premium, so
 * the sequence and the balance cap are the same arithmetic in both places.
 * The walk runs on a shallow view of the state — `releaseCost` reads the
 * facility and the holdings and nothing else — so this stays a pure read.
 */
export interface PortfolioSettlement {
  legs: PortfolioLeg[];
  /** Sum of the individual marks used to allocate the price. */
  totalMark: number;
  price: number;
  loanPayoff: number; kick: number; breakFee: number; release: number; tax: number;
  /** Proceeds after every payoff, before tax. */
  toSeller: number;
  /**
   * WHAT IS LEFT OF THE FACILITY WHEN THE POOL FALLS THROUGH ITS FLOOR.
   *
   * A facility is written against a pool, not a building: below
   * `FACILITY_MIN_ASSETS` deeds the lender does not have a facility any more,
   * it has a mortgage it never underwrote. Selling the pool out from under it
   * repays it at the table. That is the cost the old crossed-deed refusal was
   * hiding, and it is charged rather than hidden — see `listPortfolio`.
   */
  facilityDue: number;
  /** Cash that reaches you: proceeds less tax less any facility payoff. */
  netToYou: number;
  /** The bundle is the fund's book: `netToYou` is what reaches the vehicle, not the sponsor. */
  toFund: boolean;
}

export function portfolioSettlement(
  s: GameState, parcels: ParcelTable, bbls: string[], price: number,
): PortfolioSettlement {
  const live = bbls.filter((b) => s.holdings[b]);
  const marks = live.map((b) => ownedHoldingValue(s, parcels, s.holdings[b]));
  const totalMark = marks.reduce((a, v) => a + v, 0);
  // Shallow view: the facility is the only thing the walk mutates, and the
  // caller's copy of it must not move.
  let work: GameState = s.facility
    ? { ...s, facility: { ...s.facility, bbls: [...s.facility.bbls] } }
    : s;
  const legs: PortfolioLeg[] = [];
  for (let i = 0; i < live.length; i++) {
    const bbl = live[i];
    const h = s.holdings[bbl];
    const rec = resolveRec(parcels, s, bbl);
    // PURCHASE PRICE ALLOCATION. The bundle price lands on each deed in
    // proportion to what it was worth, which is how the schedule to a purchase
    // and sale agreement gets written, and why one weak building drags the tax
    // basis of every strong one.
    const alloc = totalMark > 0 ? Math.round(price * (marks[i] / totalMark)) : 0;
    const p = saleProceedsToSeller(work, parcels, h, alloc);
    legs.push({
      bbl, address: rec?.address ?? bbl, cls: rec?.class ?? "—",
      mark: marks[i], price: alloc, ...p,
    });
    // The deed leaves the pool whether or not its allocated share came to
    // anything — a conveyed building is not collateral, and leaving a sold
    // address on the schedule is the collateral walk `pnpm facility` watches for.
    if (work.facility?.bbls.includes(bbl)) {
      work.facility.balance = Math.max(0, work.facility.balance - p.release);
      work.facility.bbls = work.facility.bbls.filter((b) => b !== bbl);
      if (work.facility.balance <= 0) work = { ...work, facility: undefined };
    }
  }
  const pool = work.facility;
  const facilityDue = pool && pool.balance > 0 && pool.bbls.length < FACILITY_MIN_ASSETS
    ? pool.balance : 0;
  const sum = (f: (l: PortfolioLeg) => number) => legs.reduce((a, l) => a + f(l), 0);
  const toSeller = sum((l) => l.toSeller);
  const tax = sum((l) => l.tax);
  return {
    legs, totalMark, price,
    loanPayoff: sum((l) => l.loanPayoff),
    kick: sum((l) => l.kick),
    breakFee: sum((l) => l.breakFee),
    release: sum((l) => l.release),
    tax, toSeller, facilityDue,
    // A book the sponsor owns closes into a 1031 (acceptPortfolioBid): the
    // tax is due when the window closes, not at the table.
    netToYou: toSeller - (live.length > 0 && onFundBook(s, live[0]) ? tax : 0) - facilityDue,
    toFund: live.length > 0 && onFundBook(s, live[0]),
  };
}

/**
 * CLOSE IT. Every building settles individually, because that is what actually
 * happens at the table: one price for the portfolio, allocated across the
 * deeds pro rata to value, and then nine separate loan payoffs, nine separate
 * gain calculations and nine separate tax bills — `portfolioSettlement`, the
 * same schedule the card and the desk print before you sign.
 */
export function acceptPortfolioBid(
  s: GameState, parcels: ParcelTable,
): { s: GameState; err?: string; msg?: string } {
  const ps = s.portfolioSale;
  const bid = ps?.bids?.[0];
  if (!ps || !bid) return { s, err: "No live indication." };
  if (s.month > bid.expiresM) return { s, err: "That indication lapsed." };
  // THE BIDDER PAYS, AND IT HAS TO STILL BE ABLE TO. A firm that has failed,
  // fallen into trouble or spent the money since it bid cannot close.
  const firm0 = bid.firmId
    ? (s.rivals ?? []).find((r) => r.id === bid.firmId)
    : livingRivals(s).find((r) => r.name === bid.name);
  if (!firm0 || firm0.failedM !== undefined) return { s, err: `${bid.name} is not on the street any more — there is nobody to close with.` };
  if (!packageRoom(s, firm0, ps.bbls.filter((b) => s.holdings[b]).length)) {
    return { s, err: `${bid.name}'s acquisitions team has taken on other deals since it bid and cannot work the book now.` };
  }
  if (!packageCanClose(s, parcels, firm0, ps.bbls.filter((b) => s.holdings[b]), bid.price)) {
    return { s, err: `${bid.name} cannot fund ${money(bid.price)} for the book any more.` };
  }
  const next = clone(s);
  const winner = next.rivals.find((r) => r.id === firm0.id)!;
  const live = ps.bbls.filter((b) => next.holdings[b]);
  const book = portfolioSettlement(next, parcels, live, bid.price);
  // What the winner underwrites, read before the deeds leave your book.
  const fin = packageFinance(next, parcels, winner, live, bid.price);
  const marks = live.map((b) => {
    const rec = resolveRec(parcels, next, b);
    const h = next.holdings[b];
    const v = h ? Math.max(1, ownedHoldingValue(next, parcels, h)) : 1;
    return { bbl: b, v, noi: rec ? Math.max(0, inPlace(rec, next, b, v).noi) : 0, klass: rec?.class, condition: h?.condition };
  });
  if (book.totalMark <= 0) return { s, err: "There is nothing left in that portfolio." };
  // Refused at the door (listPortfolio, the unsolicited approach); refused
  // here too, because a vehicle can wind down under a live process.
  if (mixesVehicles(next, live)) {
    return { s, err: "Portfolio now mixes fund and firm buildings (LP conflict). Withdraw and sell each separately." };
  }
  // THE FUND'S BOOK SETTLES INTO THE FUND. Each fund deed's leg — proceeds
  // and deposits — runs through `fund.cash` exactly as acceptSaleOffer runs a
  // single fund sale; the tax is the sponsor's co-invest share, from its own
  // account. This paid every leg to the sponsor: measured, a bundle
  // of four fund deeds lifted sponsor cash +$4.29M and net worth +36% in one
  // click, with the LPs' buildings gone and their vehicle not a dollar richer.
  const intoFund = live.length > 0 && onFundBook(next, live[0]);
  // Every taxable book the sponsor owns closes into a 1031 (actions.ts
  // openExchange); the fund's gains are the vehicle's and pay at the close.
  const exchange = !intoFund;

  // Same waterfall as acceptSaleOffer, deed by deed: loan and mezzanine,
  // kicker, break fee, facility release, deposits (including assemblage
  // children). The old path booked kick/break as debtSvc while also netting
  // them out of sold — conserve saw money appear — and skipped release + child
  // deposits entirely.
  let cashToYou = 0, taxTotal = 0, gainTotal = 0, toFund = 0;
  // The vehicle's proceeds land before its deeds' deposits leave — at a
  // closing the deposits are credited against the price at the table — so the
  // vehicle never calls or borrows to hand over money the sale itself pays.
  // A book that nets below its payoffs is a cheque the vehicle writes: its
  // cash, a call, then a GP advance (vehiclePay), never an overdraft.
  if (intoFund && next.fund) {
    const net = book.legs.reduce((a, l) => a + l.toSeller, 0);
    if (net >= 0) moveFundCash(next.fund, net, "sale");
    else vehiclePay(next, -net, "sale");
  }
  book.legs.forEach((leg) => {
    const bbl = leg.bbl;
    const h = next.holdings[bbl];
    const rec = resolveRec(parcels, next, bbl)!;
    const price = leg.price;
    if (intoFund) toFund += leg.toSeller;
    else cashToYou += leg.toSeller;
    if (next.facility?.bbls.includes(bbl)) {
      next.facility.balance = Math.max(0, next.facility.balance - leg.release);
      next.facility.bbls = next.facility.bbls.filter((b) => b !== bbl);
      if (next.facility.balance <= 0) delete next.facility;
    }
    gainTotal += leg.gain;
    taxTotal += leg.tax;
    // Each deed's leg books on its own ledger — the portfolio closes as one
    // price, but it settles as nine separate sales, and the firm's books see
    // exactly the same total as one line did.
    logBooks(next, "sold", leg.toSeller + leg.kick + leg.breakFee, bbl, intoFund);
    if (leg.kick + leg.breakFee > 0) logBooks(next, "debtSvc", leg.kick + leg.breakFee, bbl, intoFund);
    {
      const ex: Exit = {
        bbl, address: rec.address, boughtM: h.boughtM, soldM: next.month,
        price, basis: h.costBasis, gain: leg.gain,
      };
      settleDeedPayablesAtExit(next, parcels, bbl, h);   // the brokers, out of this leg's proceeds
      closeDeedLedger(next, ex);
      next.exits.push(ex);
    }
    recordComp(next, parcels, rec, price, bid.name, firmShort(next), undefined, h.condition);
    if (next.groundLeases?.[bbl]) transferGroundLeaseOffBook(next, bbl);
    // The deposits go with the deed, out of the purse the sale lands in.
    moveDeposit(next, h, -depositsOn(h));
    // AN ASSEMBLED SITE SELLS AS ONE SITE. The lots stay folded into it — the
    // building, if one stands, stands across all of them — and leave your book
    // with the parent.
    for (const [child, parent] of Object.entries(next.merged ?? {})) {
      if (parent !== bbl || !next.holdings[child]) continue;
      moveDeposit(next, next.holdings[child], -depositsOn(next.holdings[child]));
      delete next.holdings[child];
      if (next.workouts?.[child]) delete next.workouts[child];
    }
    next.lastTradeM = next.lastTradeM ?? {};
    next.lastTradeM[bbl] = next.month;
    leaveDeedCond(next, bbl);
    delete next.holdings[bbl];
    if (next.workouts?.[bbl]) delete next.workouts[bbl];
    next.lois = next.lois.filter((l) => l.bbl !== bbl);
  });
  // THE POOL CANNOT SURVIVE THE BUILDINGS IT WAS WRITTEN AGAINST. Under the
  // deed floor the balance is repaid out of the proceeds — the same clause
  // `releaseFromFacility` enforces when you release one deed at a time, except
  // that here nobody is left to release against. It is a payoff of principal,
  // so it comes out of `sold` for the same reason the releases do.
  if (book.facilityDue > 0 && next.facility) {
    cashToYou -= book.facilityDue;
    // Pool principal, not any one deed's: it stays off the deed ledgers.
    logBooks(next, "sold", -book.facilityDue);
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `${money(book.facilityDue)} of portfolio proceeds repaid the ${next.facility.lender} facility in full: `
        + `the pool fell below ${FACILITY_MIN_ASSETS} assets at closing.`,
    });
    delete next.facility;
  }
  while (next.exits.length > 200) next.exits.shift();
  next.cash += cashToYou;
  mleg(next, "player", "cash", bid.price, "sale", rk(winner));   // test/money-audit.mjs netting only
  // `sold` and the fees were booked leg by leg above, and the pool payoff
  // against `sold` with them.
  if (exchange && taxTotal > 0) {
    // The whole price is the owner's: a deed with a JV partner cannot ride in
    // a book (listPortfolio refuses it), so nothing here is a partner's share.
    openExchange(next, { deferredTax: taxTotal, rolledGain: gainTotal, minPrice: bid.price, what: `the ${live.length}-building portfolio` }, live);
  } else if (taxTotal > 0) {
    // The sponsor's own tax: on the fund's deeds, its co-invest share of the
    // vehicle's gain (sponsorsSaleTax, via saleProceedsToSeller) — the
    // vehicle is a partnership and pays none.
    next.cash -= taxTotal;
    next.taxesPaid = (next.taxesPaid ?? 0) + taxTotal;
    logBooks(next, "taxes", taxTotal);
  }
  // THE DEEDS LAND IN THE BUYER'S BOOK, ON THE BUYER'S MONEY. Equity and the
  // the buyer's closing (BUY_CLOSING) out of its account, the rest on acquisition mortgages written
  // deed by deed (rivalDebt.financePackage) — the same close a street book
  // gets in tickPortfolios.
  {
    const closing = Math.round(bid.price * BUY_CLOSING);
    winner.cash -= fin.equity + closing;
    mleg(next, rk(winner), "cash", -bid.price, "purchase", "player");
    mleg(next, rk(winner), "cash", fin.equity === bid.price - fin.debt ? fin.debt : bid.price - fin.equity, "draw", "bank:*");
    mleg(next, rk(winner), "cash", -closing, "closing", "x:costs");
    noteDeployed(winner, fin.equity + closing);
    financePackage(next, winner, fin.debt, marks);
    winner.basis = Math.round((winner.basis ?? 0) + fin.equity + closing);
    winner.aum = Math.round((winner.aum ?? 0) + bid.price);
    for (const b of live) {
      if (!winner.bbls.includes(b)) winner.bbls.push(b);
      (winner.heldSince ??= {})[b] = next.month;
      noteDeal(winner, b, next.month);
    }
    notePackage(next, winner, live, next.month);
    logFirm(next, winner, "buy", `Bought ${live.length} buildings from ${firmShort(next)} as one portfolio`, live[0], bid.price);
  }
  delete next.portfolioSale;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Closed the portfolio: ${live.length} buildings to ${bid.name} at ${money(bid.price)}, `
      + (intoFund
        ? `${money(toFund)} to the fund after payoffs. `
          + (cashToYou < 0 ? `${money(-cashToYou)} of your own went to the facility. ` : "")
        : `${money(cashToYou)} to you after payoffs. `)
      + (exchange && taxTotal > 0
        ? `1031 open: redeploy ${money(bid.price)} by ${monthLabel(next.month + EXCHANGE_WINDOW_M)} to defer all of it; any shortfall is taxed (up to ${money(taxTotal)}).`
        : taxTotal > 0 ? `${money(taxTotal)} of tax withheld.` : "No gain, no tax."),
  });
  sweepLocIdleCash(next, { announce: true });
  return { s: next, msg: "Portfolio closed." };
}

/**
 * The process, month by month. Indications arrive, they are never as good as
 * the ask, and a bundle nobody bids on is the market telling you what it
 * thinks of the weakest building in it.
 */
export function tickPortfolio(s: GameState, parcels: ParcelTable) {
  const ps = s.portfolioSale;
  if (ps) {
    // buildings can leave the bundle by any route — foreclosure, a child deed
    // folded into an assemblage — and a process on nothing is not a process
    ps.bbls = ps.bbls.filter((b) => s.holdings[b]);
    if (ps.bbls.length < 2) {
      delete s.portfolioSale;
      s.news.unshift({ q: s.month, kind: "warn", text: "Portfolio sale cancelled: fewer than two buildings left." });
    }
  }
  const live = s.portfolioSale;
  if (live) {
    live.bids = (live.bids ?? []).filter((b) => s.month <= b.expiresM);
    const age = s.month - live.listedM;
    // AN APPROACH IS ONE BID, NOT A PROCESS (playtest 2026-12-09). It sat in
    // this slot until the nine-month marketing clock ran out, long after its
    // four-month bid had lapsed, and the branch below went on calling desks
    // for indications on a book the player never put on the market. Every
    // deed in it stayed locked out of listForSale the whole time: the flipper
    // bot (seed 550991) was refused 401 times in 20 years. The approach ends
    // the month its bid does.
    if (live.unsolicited && !live.bids.length) {
      delete s.portfolioSale;
      s.news.unshift({
        q: s.month, kind: "info",
        text: `Unsolicited portfolio approach on ${live.bbls.length} buildings lapsed. Portfolio desk free.`,
      });
    } else if (live.unsolicited) {
      // their number stands until it lapses; nobody else was invited to bid
    } else if (age > RUN_M && !live.bids.length) {
      delete s.portfolioSale;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Portfolio process expired · ask ${money(live.ask)} · `
          + `no indication in nine months.`,
      });
    } else {
      const q = portfolioQuote(s, parcels, live.bbls);
      const pool = portfolioBuyers(s, parcels, live.bbls, Math.min(live.ask, q.indicative))
        .filter((r) => !live.bids.some((x) => x.firmId === r.id || x.name === r.name));
      // No desk left to call — do not burn months on a die that can never land.
      if (!pool.length && !live.bids.length) {
        if (age > 0 && age % 3 === 0) {
          s.news.unshift({
            q: s.month, kind: "warn",
            text: `No firm in town can fund the portfolio at ${money(q.sumOfParts)} of marks. `
              + `Withdraw it and sell individually, or it will expire.`,
          });
        }
      } else {
        // WHO INDICATES, AND WHEN. No die: each desk that can fund the book
        // underwrites it, which takes it one to three months (staggered by a
        // hash of the firm and the listing), and indicates when it is done —
        // if the ask is within reach of what the book bundles to. A desk does
        // not spend a committee on a book asking more than a quarter over its
        // indicative ([K] REACH). One new indication a month, three in all.
        const due = (r: Rival) => live.listedM + 1 + Math.floor(hash01(`${s.seed}:pfdd:${r.id}:${live.listedM}`) * 3);
        const ready = q.indicative >= live.ask * REACH
          ? pool.filter((r) => s.month >= due(r)).sort((a, b) => due(a) - due(b) || (a.id < b.id ? -1 : 1))
          : [];
        if (ready.length && live.bids.length < 3) {
          const who = ready[0];
          const price = Math.round(Math.min(live.ask, q.indicative * rrange(s, 0.88, 1.02)));
          live.bids.push({ name: who.name, firmId: who.id, price, expiresM: s.month + 3, limit: bidderLimit(s) });
          live.bids.sort((a, b) => b.price - a.price);
          // EVERY indication is a decision with a fuse. The first one answers
          // whether anybody wanted the book; the second and third used to land
          // as news only, so a player with pop-ups off (or who missed the first
          // card) could watch three months of silence and never know a bid was
          // sitting on Deals until it lapsed.
          raiseAlert(s, {
            kind: "portfolio", tone: "good",
            title: `${who.name} has indicated on your portfolio`,
            body: `${money(price)} for the ${live.bbls.length}-building book, `
              + `${((1 - price / Math.max(1, q.sumOfParts)) * 100).toFixed(0)}% inside the sum of the individual marks. `
              + `That spread is what you are paying to clear ${live.bbls.length} buildings in one closing. `
              + `It is on the Deals desk and it lapses ${monthLabel(s.month + 3)}.`,
            detail: money(price),
          });
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `${who.name} indicated ${money(price)} on the portfolio — `
              + `${((1 - price / Math.max(1, q.sumOfParts)) * 100).toFixed(0)}% inside the sum of the individual marks. `
              + `Bulk discount for ${live.bbls.length} buildings in one closing.`,
          });
        }
      }
    }
  }

  // --- THE UNSOLICITED APPROACH -------------------------------------------
  // Somebody has been watching you accumulate. Once in a great while an
  // institution comes to you with a number for a coherent slice of the book —
  // never for the whole thing, never for the bad ones, and always for the
  // assets you would least like to part with, because those are the ones worth
  // buying.
  // WHO RINGS. No die: a raised fund behind its pace, past half the time to
  // the LPs' review it would lose (deployRamp), is the buyer that pays a
  // premium to skip a contest, because the alternative is its LPs ending the
  // investment period and its commitments going unused. It rings once. A
  // fund on pace does not cold-call for portfolios.
  const ringers = !s.portfolioSale && Object.keys(s.holdings).length >= 5
    ? livingRivals(s).filter((r) => r.rangPlayerM === undefined && deployRamp(s, r) >= RING_RAMP)
    : [];
  if (ringers.length) {
    const byClass = new Map<string, string[]>();
    for (const bbl of Object.keys(s.holdings)) {
      if (s.workouts?.[bbl] || s.holdings[bbl].sale) continue;
      const rec = resolveRec(parcels, s, bbl);
      if (!rec || rec.class === "land") continue;
      // THEY WANT THE GOOD ONES, as the street sees them (FIRM_CHARACTER_PLAN
      // step 0): the let share an outsider reads off the building, not your
      // rent roll, which nobody outside has seen (value.ts hiddenFromStreet).
      const seen = asOutsider(() => dealView(s, rec, bbl, Math.max(1, marketAppraisal(s, rec, bbl, undefined, parcels))));
      if (!seen || !(seen.occ >= 0.8)) continue;
      // A slice is wholly on one book: the fund's deeds and the sponsor's are
      // two sellers, and an approach for a mix would land the GP in the same
      // conflict listPortfolio refuses.
      const key = `${rec.class}${onFundBook(s, bbl) ? "\u0000fund" : ""}`;
      const arr = byClass.get(key) ?? [];
      arr.push(bbl); byClass.set(key, arr);
    }
    const bestKey = [...byClass.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    const best = bestKey ? [bestKey[0].split("\u0000")[0], bestKey[1]] as const : undefined;
    if (best && best[1].length >= 3) {
      const bbls = best[1].slice(0, 6);
      // your own desk's marks, for the alert's comparison (what you see)
      const q = portfolioQuote(s, parcels, bbls);
      // ITS OWN NUMBER, AS AN OUTSIDER (FIRM_CHARACTER_PLAN step 0). The
      // caller values the slice deed by deed on its own underwriting, the
      // way it bids for any book (propmarket.ts packageBids), from what the
      // street can see of your buildings, and bids what the field would make
      // it pay were the book marketed (shadedBid over the firms that could
      // close it). Its pressure to deploy is already in its number (bidderOf:
      // deployDiscountPp). It was your own appraisal times a drawn 1.00-1.09.
      const bids = asOutsider(() => packageBids(s, parcels, bbls));
      const ring = new Set(ringers.map((r) => r.id));
      const who = bids.filter((b) => ring.has(b.r.id) && packageCanClose(s, parcels, b.r, bbls, b.bid));
      if (who.length) {
        // The most pressed fund rings: the one closest to its deadline.
        const top = who.sort((a, b) => deployRamp(s, b.r) - deployRamp(s, a.r))[0];
        const buyer = top.r, price = top.bid;
        buyer.rangPlayerM = s.month;
        // Declined at the switchboard (Deals page): drawn, not sent, so the
        // stream does not shift with the setting.
        if (s.noUnsolicited) return;
        s.portfolioSale = {
          bbls, ask: price, listedM: s.month, sumOfParts: q.sumOfParts, unsolicited: true,
          bids: [{ name: buyer.name, firmId: buyer.id, price, expiresM: s.month + 4, limit: bidderLimit(s) }],
        };
        // AN OFFER FOR A BOOK OF BUILDINGS IS NOT A NEWS LINE.
        //
        // This wrote to the feed and stopped, so the single largest unsolicited
        // number the game can put in front of a player arrived as one of a
        // hundred and twenty rolling lines and expired four months later
        // whether or not it was ever read. The alert card already carries a
        // `portfolio` kind — the lender's seizure raises one — and this is the
        // other thing that happens to a book of buildings.
        // AND IT IS AN APPROACH, NOT A LISTING. The offer lives in the same
        // slot a marketed book does, so every word on the way out has to say
        // whose idea this was: nothing of the player's has been put on the
        // market, they picked the deeds, and the only thing owed is an answer.
        raiseAlert(s, {
          kind: "portfolio", tone: "good",
          title: `${buyer.name} has approached you about ${bbls.length} of your buildings`,
          body: `They rang unprompted with ${money(price)} for ${bbls.length} of your ${best[0]} buildings, `
            + `${price >= q.sumOfParts ? "above" : `${((1 - price / q.sumOfParts) * 100).toFixed(0)}% inside`} the sum of the `
            + `individual marks. Nobody offers on a portfolio they have not already underwritten. Nothing of yours `
            + `has been listed — the buildings are theirs to name and the answer is yours. It is on the Portfolio `
            + `and Deals desks, and it lapses ${monthLabel(s.month + 4)}.`,
          detail: money(price),
        });
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `Unsolicited portfolio bid · ${buyer.name} · ${money(price)} for ${bbls.length} of your ${best[0]} buildings — `
            + `${price >= q.sumOfParts ? "above" : `${((1 - price / q.sumOfParts) * 100).toFixed(0)}% inside`} the sum of the individual marks. `
            + `Fully underwritten; targets your best buildings.`,
        });
      }
    }
  }
}
