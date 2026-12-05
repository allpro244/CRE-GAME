// TAKING A RIVAL PRIVATE — buying a competitor whole.
//
// A 38-year playtest ended with nowhere to put the money: the tape had thinned
// to a few dozen small listings, cash was 67-90% of net worth, and deposit
// interest out-earned the buildings. That is not a balance problem, it is a
// missing trade. A firm at that stage does not wait for one-building listings;
// it buys somebody's book — or the somebody. Entity deals are how most large
// portfolios in this business actually change hands (a fund buys a platform, a
// REIT is taken private, a founder with no successor sells the company).
//
// THE PRICE is what the firm's owners would get by not selling it to you: the
// board asks the higher of its NAV — its deeds marked as they convey, less the
// debt against them, plus the cash in the account — and what its book is worth
// to it to keep, deed by deed, on the terms it would sell each building on
// (propmarket.ts sellerTerms, from its own situation), less the debt, plus the
// cash. Cash trades at par: nobody pays a premium for a dollar.
//
// WHAT TRANSFERS: every deed, each through the ordinary closing
// (`executePurchase`), so the roll, the grade, the deposits, the per-deed
// ledger and any acquisition loan are exactly what an individual purchase of
// that building would convey. The firm's cash comes across at par, and its
// mortgages are PAID OFF at the closing — see `DUE ON SALE` below. The
// allocation of the price to each deed is by value, which is how a purchase
// price allocation on an entity deal is written for basis and transfer tax.
//
// WHAT IT COSTS ON TOP: the closing costs an ordinary purchase pays (2% of the
// real estate — which is also the 1-2% of enterprise value an entity deal pays
// its advisers, lawyers and title company), and transfer tax on the real estate
// at the deed-stamp rate. An entity deal does not dodge the stamps: New York
// and most states tax a controlling-interest transfer as a conveyance of the
// underlying property, and this codebase already charges the buyer of an
// interest the stamps (jv.ts `buyoutCost`).
//
// NOTHING HERE DRAWS ON THE WORLD'S RANDOM STREAM. The board's number is its
// own arithmetic, and the unsolicited approach is hashed off the seed and the
// month (market.ts newsChance), so a city in which the player never picks up
// the phone is the same city whether this file exists or not.
import { NEVER_INSULTING_SHARE } from "./acquire";
import type { ParcelTable } from "../data/types";
import type { GameState, Rival, TakePrivateRecord } from "./types";
import { cloneState, monthLabel, mleg, rk } from "./types";
import { closeRecord } from "./firmRecord";
import { resolveRec, holdingNOIYr, heldOccupancy } from "./value";
import { conveyedDeed, depositsOn } from "./leasing";
import { assetGrade, livingRivals, markRival, positionOf, streetSaleCost, fundCheque, tie, transferDeed, noteDeployed, ltvCeiling, spinOnEnd, conveyedCondIdx, takeConveyedCond } from "./rivals";
import { assumeBook, loanBookTouched, syncDebt } from "./rivalDebt";
import { buyQuote, executePurchase } from "./actions";
import { transferTaxRate } from "./citygov";
import { fundableNow, fundAndBook } from "./credit";
import { isCivicLand } from "./demand";
import { PRODUCTS, allInCostPct, productById, onIncome } from "./debt";
import { newsChance } from "./market";
import { BUY_CLOSING, sellerTerms, type SaleWhy } from "./propmarket";
import { mindOf, sourceOf, type CapitalSource } from "./firmMind";
import { firmLimit } from "./plans";

const money = (n: number) =>
  Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1000)}K`;

/** "Pell Street Holdings'" — not "Holdings's". */
export const poss = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

/** The kind of money a firm runs on — its mind's, else what it was dealt as. */
const capitalOf = (r: Rival): CapitalSource => r.mind?.capital ?? sourceOf(r);

// NO SUCCESSION SITUATION. A founder aged 70+ with nobody behind them used to
// put a healthy firm in play at an orderly-wind-down price (premium capped at
// 1.03). Nobody in this game ages or dies (owner decision — ECONOMY.md "No
// age, no mortality"), so that trigger is gone and nothing replaces it: a firm
// is put in play by the non-age reasons that already existed — arrears
// (distressed), leverage near its ceiling or losing the leasing war
// (strained) — or it is healthy and asks what keeping its book is worth.
export type TakePrivateSituation = "distressed" | "strained" | "healthy";

export interface TakePrivateDeed {
  bbl: string;
  address: string;
  cls: string;
  sf: number;
  land: boolean;
  /** As the deed conveys it — `conveyedValue`, the same number the tape's asks use. */
  value: number;
  noi: number;
  occ: number;
  deposits: number;
}

export interface TakePrivateQuote {
  firmId: string;
  name: string;
  /** Its kind of money (the mind's capital source). */
  capital: CapitalSource;
  available: boolean;
  /** Why the board will not take the call, or why it cannot be done. */
  why?: string;
  situation: TakePrivateSituation;
  situationWhy: string;
  deeds: TakePrivateDeed[];
  gross: number;
  /** What the street table marks their book at — their own portfolio occupancy, not the deeds' rolls. */
  bookMark: number;
  debt: number;
  cash: number;
  propertyEquity: number;
  nav: number;
  /**
   * What the equity is worth to its owners to keep: Σ over the deeds of the
   * least each would sell for on the firm's own terms (sellerTerms reserve,
   * from its situation), less the debt, plus the cash.
   */
  keep: number;
  /**
   * The premium the ask implies over property equity (cash at par) — a
   * measure, not an input. Reported against Goodwin's REIT M&A reviews
   * (public-target premiums 2012-2017: median 13.3%, mean 16.4%), never
   * targeted (test/take-private.mjs prints the distribution).
   */
  premium: number;
  /** How the board got to its number. */
  askWhy: string[];
  /** What the board asks for the equity — and the least it takes: max(NAV, keep). */
  ask: number;
  noi: number;
  deposits: number;
}

function situationOf(s: GameState, r: Rival, ltv: number): { sit: TakePrivateSituation; why: string } {
  if ((r.stressMs ?? 0) > 0) {
    return { sit: "distressed", why: `${r.name} is ${r.stressMs} month${r.stressMs === 1 ? "" : "s"} behind on debt service. The board would rather sell the company than hand the lenders the keys one building at a time.` };
  }
  const ceiling = ltvCeiling(s, r);   // its mandate's (step 6.13)
  if (ltv > ceiling * 0.92) {
    return { sit: "strained", why: `${r.name} is at ${(ltv * 100).toFixed(0)}% leverage against a ${(ceiling * 100).toFixed(0)}% ceiling — one bad year from being a forced seller, and the board knows it.` };
  }
  if (r.occ !== undefined && r.mktOcc !== undefined && r.occ < r.mktOcc - 0.08) {
    return { sit: "strained", why: `${poss(r.name)} book is ${(r.occ * 100).toFixed(0)}% let against a market running ${(r.mktOcc * 100).toFixed(0)}%. They are losing the leasing war.` };
  }
  return { sit: "healthy", why: `${r.name} is performing and does not need to sell. A board that does not need to sell is paid to.` };
}

/**
 * HOW A SITUATION SELLS. The board prices the company on the terms it would
 * sell each building on (propmarket.ts sellerTerms), because that is its
 * alternative to you: in arrears it is under duress (it would take the best
 * bid in the room), near its limits it is a forced seller (not for less than
 * clears each loan), and healthy it sells only at what keeping is worth to it,
 * plus the tax a sale crystallises and the cost of selling. One rulebook: the
 * same terms rivalAsk and the fund-life package sale quote.
 */
const SALE_WHY: Record<TakePrivateSituation, SaleWhy> = { distressed: "duress", strained: "forced", healthy: "voluntary" };

/** Deeds the entity deal would have to move, and anything that stops one moving. */
function blockers(s: GameState, parcels: ParcelTable, r: Rival): string | null {
  if ((s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned)) {
    return `${r.name} has a building under construction. A construction lender does not consent to a change of control mid-job — wait for it to top out.`;
  }
  for (const bbl of r.bbls) {
    const addr = resolveRec(parcels, s, bbl)?.address ?? bbl;
    if (s.holdings[bbl]) return `The record shows you already own ${addr}. The title company will not close this until that is straightened out.`;
    if (s.cityGroundLeases?.[bbl] || isCivicLand(s, bbl)) return `${addr} is not freehold — it cannot convey with the company.`;
    if ((s.notes ?? []).some((n) => n.bbl === bbl)) return `You hold the loan on ${addr}. Settle the note before buying the borrower.`;
    if (s.talks?.[bbl]) return `You are already negotiating for ${addr}. Finish or walk from that deal first.`;
  }
  return null;
}

/**
 * WHAT THE FIRM IS WORTH AND WHAT ITS BOARD WANTS FOR IT. Pure: reads the
 * state, draws nothing, writes nothing.
 */
export function takePrivateQuote(s: GameState, parcels: ParcelTable, firmId: string): TakePrivateQuote | null {
  const r = (s.rivals ?? []).find((x) => x.id === firmId);
  if (!r) return null;
  const m = markRival(s, parcels, r);
  const { sit, why: situationWhy } = situationOf(s, r, m.ltv);
  const saleWhy = SALE_WHY[sit];
  const deeds: TakePrivateDeed[] = [];
  let gross = 0, noi = 0, deposits = 0, reserve = 0;
  for (const bbl of r.bbls) {
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) continue;
    const land = rec.class === "land" || !rec.bldgArea;
    // AS THE DEED CONVEYS IT: the grade this firm has run the plant to, and the
    // roll the closing will hand over — the same vessel `executePurchase` will
    // write (genRentRoll is deterministic per parcel). Pricing the company on
    // the street table's mark instead would pay for the firm's portfolio
    // occupancy and receive each building's own roll: two answers to one
    // quantity, and a pump whichever way they differed.
    const grade = assetGrade(r, rec);
    const { value, vessel } = conveyedDeed(s, rec, bbl, false, grade);
    const dn = land ? 0 : Math.round(holdingNOIYr(rec, s.econ, vessel, s.month));
    const dep = depositsOn(vessel);
    deeds.push({
      bbl, address: rec.address ?? bbl, cls: land ? "land" : rec.class, sf: land ? 0 : rec.bldgArea, land,
      value: Math.round(value), noi: dn, occ: land ? 0 : heldOccupancy(rec, s.econ, vessel), deposits: dep,
    });
    gross += Math.round(value); noi += dn; deposits += dep;
    // the least this building would sell for on the firm's own terms, at the
    // same mark the deed conveys at (rivalAsk reads the same two numbers)
    reserve += sellerTerms(s, parcels, r, rec, bbl, Math.max(1, value), saleWhy, grade).reserve;
  }
  deeds.sort((a, b) => b.value - a.value);
  const debt = Math.max(0, Math.round(r.debt));
  const cash = Math.round(r.cash);
  const propertyEquity = gross - debt;
  const nav = propertyEquity + cash;
  // THE ASK: the higher of the NAV (what the book lists at, deed by deed, at
  // its marks — the floor every situation shares; portfoliosale.ts lists a
  // package at the higher of its gross and its reserve the same way) and the
  // keep value of the equity. The firm's cash is in both: it comes across.
  const keep = reserve - debt + cash;
  const ask = Math.round(Math.max(nav, keep) / 1000) * 1000;
  const premium = propertyEquity > 0 ? (ask - cash) / propertyEquity : 1;
  const askWhy: string[] = [];
  const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
  if (keep > nav && propertyEquity > 0) {
    askWhy.push(`keeping the buildings is worth ${money(reserve)} to it — its own plans for them, the tax a sale would crystallise and the cost of selling — ${pct(premium - 1)} over the equity at the marks`);
  } else if (sit === "distressed") {
    askWhy.push("in arrears: it would take the best bid for each building, but not less for the company than its buildings list at");
  } else if (sit === "strained") {
    askWhy.push("near its limits: it must sell, and sells at NAV — the marks less the debt, plus the cash");
  } else {
    askWhy.push("its own plans for the buildings are worth no more than their marks: it sells at NAV");
  }
  const q: TakePrivateQuote = {
    firmId: r.id, name: r.name, capital: capitalOf(r), available: true,
    situation: sit, situationWhy, deeds, gross, bookMark: Math.round(m.aum), debt, cash,
    propertyEquity, nav, keep, premium, askWhy, ask, noi, deposits,
  };
  const no = (why: string) => { q.available = false; q.why = why; return q; };
  if (r.failedM !== undefined) return no(r.takenPrivateM !== undefined ? "You already own this firm." : `${r.name} is gone. What is left is the receiver's.`);
  if (!deeds.length) return no(`${r.name} owns nothing. There is no book to buy.`);
  // AN OWNER-USER'S BUILDINGS ARE ITS PREMISES: what it built or bought, it
  // occupies. There is no real estate firm to sell — only a business.
  if (q.capital === "owner_user") return no(`${r.name} is a company that owns its own premises, not a real estate firm. There is no book for sale — only a business you do not want.`);
  if (propertyEquity <= 0) {
    return no(`${poss(r.name)} buildings no longer cover their paper. The equity is worth nothing and the board cannot sell what the lenders own — that conversation is with the receiver.`);
  }
  const coolUntil = s.takePrivate?.cool?.[r.id];
  if (coolUntil !== undefined && s.month < coolUntil) {
    return no(`${poss(r.name)} board turned you down. They will not take the call again before ${monthLabel(coolUntil)}.`);
  }
  const block = blockers(s, parcels, r);
  if (block) return no(block);
  return q;
}

/** One deed's share of the closing, at a struck price. */
export interface TakePrivateLeg {
  bbl: string;
  address: string;
  /** Allocated real-estate price — basis, and what the closing is run at. */
  price: number;
  transferTax: number;
  product: string;
  principal: number;
  /** The cheque at this deed's closing table (price + 2% − loan + fees). */
  equity: number;
}

export interface TakePrivateTerms {
  price: number;
  /** Premium the struck price implies over property equity. */
  premium: number;
  realEstatePrice: number;
  closingCosts: number;
  transferTax: number;
  loans: number;
  deposits: number;
  /** Cash and line the closing draws, before deposits come across. */
  need: number;
  purse: number;
  short: number;
  legs: TakePrivateLeg[];
}

/** The same working copy the closing runs on — the firm's own marketing withdrawn. */
function prepared<T extends GameState>(s: T, bbls: Set<string>): T {
  return {
    ...s,
    listings: s.listings.filter((l) => !bbls.has(l.bbl)),
    approaches: Object.fromEntries(Object.entries(s.approaches ?? {}).filter(([b]) => !bbls.has(b))),
  };
}

/**
 * THE DESK THAT WOULD LEND ON EACH DEED. Acquisition financing on an entity
 * deal is written deed by deed against the same appraisal a single purchase
 * gets (a take-private is funded with property-level mortgages, not a loan
 * against the shares). The cheapest all-in term desk that will size a loan;
 * land goes to the land desk; the bridge and the mezzanine are not a default
 * anybody would choose for a book of stabilised buildings.
 */
function bestProduct(s: GameState, parcels: ParcelTable, bbl: string, price: number, land: boolean): { id: string; principal: number; equity: number } {
  const cash = buyQuote(s, parcels, bbl, price, "cash", 1);
  let best = { id: "cash", principal: 0, equity: cash.equity, allIn: Infinity };
  for (const p of PRODUCTS) {
    if (p.mezz || p.bridge) continue;
    if (land ? onIncome(p) : !onIncome(p)) continue;   // land loans have no income test
    const q = buyQuote(s, parcels, bbl, price, p.id, 1);
    if (!(q.principal > 0)) continue;
    const allIn = allInCostPct(productById(p.id), q.ratePct);
    if (allIn < best.allIn) best = { id: p.id, principal: q.principal, equity: q.equity, allIn };
  }
  return best;
}

/** The price split across the deeds by value — the purchase price allocation. */
function allocate(q: TakePrivateQuote, realEstatePrice: number): number[] {
  let allocated = 0;
  return q.deeds.map((d, i) => {
    // The last deed takes the rounding so the legs sum to the price exactly.
    const share = i === q.deeds.length - 1
      ? realEstatePrice - allocated
      : Math.round(realEstatePrice * (d.value / Math.max(1, q.gross)));
    allocated += share;
    return share;
  });
}

/**
 * THE CLOSING ITSELF, deed by deed, on the state it is handed.
 *
 * The desk picks each deed's lender AS THE CLOSING REACHES IT, because the
 * desks remember: a lender that has just written three of your loans has less
 * single-name room for the fourth, and a recourse desk sizes against the
 * guarantor you are after the last deed, not before it. Measured on the first
 * cut of this file, which priced every leg against the opening state: the
 * quote promised $2.25M of mortgages on an eight-building book and the closing
 * wrote $1.98M, because the land desk would not write a second land loan to
 * the same name. The quote and the closing are therefore the same function.
 */
function runClose(
  s: GameState, parcels: ParcelTable, q: TakePrivateQuote, price: number, financing: "cash" | "debt",
): { s?: GameState; err?: string; terms: TakePrivateTerms } {
  const px = Math.max(0, Math.round(price));
  const realEstatePrice = Math.max(0, px - q.cash + q.debt);
  const shares = allocate(q, realEstatePrice);
  const set = new Set(q.deeds.map((d) => d.bbl));
  const purse = fundableNow(s, parcels);
  // THE FIRM'S OWN MARKETING IS WITHDRAWN at signing: a building of theirs on
  // the tape, a package with a receiver's name on it, a file on your desk —
  // the company is selling everything to you, so none of those sales happen,
  // and each deed conveys the roll the quote read (see `prepared`).
  let cur = prepared(cloneState(s), set);
  cur.portfolios = (cur.portfolios ?? []).filter((p) => p.player || !p.bbls.some((b) => set.has(b)));
  const cash0 = cur.cash, loc0 = cur.loc?.balance ?? 0;
  const legs: TakePrivateLeg[] = [];
  let loans = 0, tt = 0, closing = 0, err: string | undefined;
  let estNeed = 0;
  q.deeds.forEach((d, i) => {
    const share = shares[i];
    const legTt = Math.round(d.value * transferTaxRate(s));
    tt += legTt;
    closing += Math.round(share * BUY_CLOSING);
    if (err) {
      // Past a failure, the rest is priced on the state where it stopped so the
      // desk can still say how far short the whole closing is.
      const e = buyQuote(cur, parcels, d.bbl, share, "cash", 1).equity;
      estNeed += e + legTt;
      legs.push({ bbl: d.bbl, address: d.address, price: share, transferTax: legTt, product: "cash", principal: 0, equity: e });
      return;
    }
    const pick = financing === "cash"
      ? { id: "cash", principal: 0, equity: buyQuote(cur, parcels, d.bbl, share, "cash", 1).equity }
      : bestProduct(cur, parcels, d.bbl, share, d.land);
    const r = executePurchase(cur, parcels, d.bbl, share, pick.id, true, 1, { entity: true });
    if (r.err) {
      err = `${d.address} could not convey (${r.err}). Nothing has closed.`;
      estNeed += pick.equity + legTt;
      legs.push({ bbl: d.bbl, address: d.address, price: share, transferTax: legTt, product: pick.id, principal: 0, equity: pick.equity });
      return;
    }
    cur = r.s;
    if (legTt > 0) {
      const paid = fundAndBook(cur, parcels, legTt, "bought", { bbl: d.bbl });
      if (paid < legTt) err = `The transfer tax on ${d.address} could not be funded. Nothing has closed.`;
      const h = cur.holdings[d.bbl];
      if (h) h.costBasis += legTt;   // stamps are capitalised, like the rest of the closing
    }
    const principal = cur.holdings[d.bbl]?.loan?.principal ?? 0;
    loans += principal;
    legs.push({ bbl: d.bbl, address: d.address, price: share, transferTax: legTt, product: cur.holdings[d.bbl]?.loan?.product ?? "cash", principal, equity: pick.equity });
  });
  // WHAT THE CLOSING DREW: cash out plus line drawn, before the tenants'
  // deposits that came across with the rolls — the number `fundableNow` has to
  // cover, since a deed's cheque is due before its deposits arrive.
  const drawn = (cash0 - cur.cash) + ((cur.loc?.balance ?? 0) - loc0) + q.deposits;
  const need = err ? Math.max(estNeed + drawn, purse + 1) : drawn;
  const terms: TakePrivateTerms = {
    price: px,
    premium: q.propertyEquity > 0 ? (px - q.cash) / q.propertyEquity : 0,
    realEstatePrice, closingCosts: closing, transferTax: tt, loans, deposits: q.deposits,
    need, purse, short: err ? Math.max(1, need - purse) : 0, legs,
  };
  if (err) return { err, terms };

  // THE FIRM IS RETIRED FROM THE STREET. Its deeds are yours, its mortgages
  // were paid off out of the price (see DUE ON SALE below: the real estate
  // price is the equity price plus the paper), and its cash came across netted
  // in the same arithmetic. What is left on its own sheet is zero by
  // construction; the per-deed settlement in `executePurchase` paid the firm as
  // if it were selling buildings, and that money is the money you just paid, so
  // the shell is cleared rather than left holding it.
  //
  // DUE ON SALE. Commercial mortgages carry a due-on-sale clause, and the
  // standard loan documents define a change of control of the borrower as a
  // transfer. Assumption needs the lender's consent, a fee (typically 1%) and
  // a fresh underwrite. The street carries one aggregate debt number per firm
  // with no per-loan terms to assume, so the honest default is the one most
  // entity deals take: the paper is repaid at par at the closing and the
  // buyer's own lenders write new loans on each deed. No prepayment premium is
  // charged because the street's debt is priced at the index plus a spread
  // (floating), which prepays at par.
  const r = (cur.rivals ?? []).find((x) => x.id === q.firmId)!;
  r.bbls = [];
  // Every mortgage and the line repaid at the closing.
  for (const x of Object.values(cur.cityLoans ?? {})) if (x.obligorId === r.id) { mleg(cur, rk(r), "debt", -x.balance, "takePrivateClose", `bank:${x.lender}`); delete cur.cityLoans![x.bbl]; }
  mleg(cur, rk(r), "debt", -(r.lineBal ?? 0), "takePrivateClose", `bank:${r.lineBank ?? "?"}`);
  loanBookTouched();
  mleg(cur, rk(r), "line", -(r.lineBal ?? 0), "repay", `bank:${r.lineBank ?? "?"}`);
  r.lineBal = 0;
  r.debt = 0;
  closeRecord(cur, r, r.cash, "takenPrivate");
  spinOnEnd(cur, r);
  mleg(cur, rk(r), "cash", -r.cash, "windUp", "x:lp");
  r.cash = 0;
  mleg(cur, rk(r), "uncalled", -(r.uncalled ?? 0), "release", "x:lp");
  r.uncalled = 0;
  r.aum = 0;
  r.stressMs = 0;
  r.heldSince = {};
  delete r.extendedTo; delete r.balloonSale;
  delete r.deliveredM;
  r.failedM = cur.month;
  r.endReason = "takenPrivate";
  r.takenPrivateM = cur.month;
  // A firm that was bought is not a firm that failed: no courthouse-steps
  // epilogue years later. -1 never matches a month, and setting it means the
  // epilogue's scheduling draw is never taken either.
  r.epilogueM = -1;
  const rec: TakePrivateRecord = {
    m: cur.month, firmId: q.firmId, name: q.name, capital: q.capital, deeds: q.deeds.length,
    gross: q.gross, debtRetired: q.debt, cashAcquired: q.cash, nav: q.nav, premium: terms.premium,
    equityPrice: px, realEstatePrice, closingCosts: closing,
    transferTax: tt, newLoans: loans, situation: q.situation,
  };
  cur.takePrivate ??= {};
  (cur.takePrivate.done ??= []).push(rec);
  if (cur.takePrivate.offer?.firmId === q.firmId) delete cur.takePrivate.offer;
  const vsNav = q.propertyEquity > 0 ? (terms.premium - 1) * 100 : 0;
  cur.news.unshift({
    q: cur.month, kind: "deal",
    text: `${q.name} is yours. ${q.deeds.length} building${q.deeds.length === 1 ? "" : "s"} marked at ${money(q.gross)} came across in one closing: `
      + `${money(px)} to the owners (${Math.abs(vsNav).toFixed(0)}% ${vsNav >= 0 ? "over" : "under"} NAV, cash at par); `
      + `${money(q.debt)} of their debt repaid${loans > 0 ? `, ${money(loans)} of new mortgages` : ""}; `
      + `${money(closing + tt)} closing costs and transfer tax.`,
  });
  return { s: cur, terms };
}

/**
 * WHAT A GIVEN PRICE COSTS YOU, deed by deed. `price` is for the equity; the
 * real estate is then `price − cash + debt` (the cash comes across, the paper
 * is paid off), allocated across the deeds by value. Computed by running the
 * closing on a copy — see `runClose` for why nothing cheaper is honest.
 */
export function takePrivateTerms(
  s: GameState, parcels: ParcelTable, q: TakePrivateQuote, price: number, financing: "cash" | "debt",
): TakePrivateTerms {
  return runClose(s, parcels, q, price, financing).terms;
}

/**
 * MAKE THE OFFER. At or over the ask the board takes the ask. Under it, the
 * board says no and will not take the call for a year — two if the number was
 * an insult. The ask IS its floor: it is built from the least each building
 * would sell for and the NAV, so there is nothing under it the board would
 * rather have than its alternative (the hashed two-to-six-point slack it used
 * to keep under the ask is gone).
 * The money is checked BEFORE the board is asked, as `buyListing` does: an
 * offer you could not fund is not an offer.
 */
export function offerTakePrivate(
  s: GameState, parcels: ParcelTable, firmId: string, price: number, financing: "cash" | "debt",
): { s: GameState; err?: string; msg?: string; refused?: boolean } {
  const q = takePrivateQuote(s, parcels, firmId);
  if (!q) return { s, err: "No such firm." };
  if (!q.available) return { s, err: q.why };
  const offered = Math.round(price);
  if (!(offered > 0)) return { s, err: "Name a price." };
  const struck = Math.min(offered, q.ask);
  const done = runClose(s, parcels, q, struck, financing);
  const t = done.terms;
  if (done.err || !done.s) {
    return {
      s,
      err: t.short > 0
        ? `The closing needs ${money(t.need)} of cash and line and you can raise ${money(t.purse)} — ${money(t.short)} short.`
        : done.err,
    };
  }
  if (struck < q.ask) {
    const next = cloneState(s);
    next.takePrivate ??= {};
    // (never within ten per cent of the board's own ask: acquire.ts NEVER_INSULTING_SHARE)
    const insult = struck < q.ask * NEVER_INSULTING_SHARE;
    (next.takePrivate.cool ??= {})[firmId] = next.month + (insult ? 24 : 12);
    if (insult) tie(next, firmId).insults++;
    if (next.takePrivate.offer?.firmId === firmId) delete next.takePrivate.offer;
    next.news.unshift({
      q: next.month, kind: "info",
      text: insult
        ? `${poss(q.name)} board rejected your ${money(struck)} bid as a lowball (ask ${money(q.ask)}).`
        : `${poss(q.name)} board rejected ${money(struck)} (ask ${money(q.ask)}). No new talks for a year.`,
    });
    return { s: next, refused: true, msg: insult ? "Thrown out — and they will remember it." : "Refused. The board will not talk again for a year." };
  }
  return { s: done.s, msg: `${q.name} taken private — ${q.deeds.length} buildings, ${money(struck)} for the equity.` };
}


/**
 * THE BOARD RINGS YOU. A firm that is struggling
 * retains a banker, and the banker calls the buyers who could close. Once a
 * year at most is checked (July), no more than one conversation every three
 * years, and only the firms whose situation is a reason to sell. The call
 * comes to you only when the equity cheque on ordinary acquisition leverage
 * (about 60% loans, the typical term desk) plus costs is inside what you could
 * raise today — a banker does not waste a board's time on a buyer who cannot
 * close. Gated by a hash, not the RNG, so an unplayed city is untouched.
 */
export function tickTakePrivateApproach(s: GameState, parcels: ParcelTable) {
  const tp = s.takePrivate;
  if (tp?.offer && s.month > tp.offer.expiresM) delete tp.offer;
  if (s.gameOver || s.month % 12 !== 6) return;
  if (tp?.offer) return;
  if (tp?.lastApproachM !== undefined && s.month - tp.lastApproachM < 36) return;
  if (!newsChance(s, "take-private-approach", 0.5)) return;
  const purse = fundableNow(s, parcels);
  if (purse <= 0) return;
  // A SELL-SIDE BANKER'S LIST IS BUYERS WITH A RECORD. A board does not open
  // its books to a name that has never owned a building; two deeds of your own
  // is the least that puts you on the list.
  if (Object.keys(s.holdings).length < 2) return;
  let best: { r: Rival; q: TakePrivateQuote } | null = null;
  for (const r of livingRivals(s)) {
    if (r.bbls.length < 2 || capitalOf(r) === "owner_user") continue;
    if ((s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned)) continue;
    const cool = tp?.cool?.[r.id];
    if (cool !== undefined && s.month < cool) continue;
    // Cheap screen on the street's own mark before the full quote reads the rolls.
    const aum = r.aum ?? 0;
    const eq = aum - r.debt;
    if (eq <= 0) continue;
    const est = (eq + r.debt) * 0.40 + aum * 0.026;
    if (est > purse) continue;
    const q = takePrivateQuote(s, parcels, r.id);
    if (!q?.available || q.situation === "healthy") continue;
    const needEst = (q.ask - q.cash + q.debt) * 0.42 + q.gross * transferTaxRate(s);
    if (needEst > purse) continue;
    if (!best || q.gross > best.q.gross) best = { r, q };
  }
  if (!best) return;
  const { r, q } = best;
  s.takePrivate ??= {};
  s.takePrivate.lastApproachM = s.month;
  s.takePrivate.offer = { firmId: r.id, name: r.name, m: s.month, expiresM: s.month + 4, ask: q.ask, why: q.situationWhy };
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `Company for sale · ${r.name}: banker approached you. ${q.situationWhy} `
      + `Ask ${money(q.ask)} — ${q.deeds.length} buildings marked at ${money(q.gross)}, ${money(q.debt)} debt, ${money(q.cash)} cash. Details on the Competitors page.`,
  });
}


// ------------------------------------------------------- firm-on-firm raids
//
// COMPETITORS_PLAN.md §3.1 #25. A raider buys a weakened competitor WHOLE, on
// the same quote the take-private desk gives you: the board's own ask for
// the equity (the higher of its NAV and its keep value, cash included),
// and nothing the player is not also offered. The difference is the paper.
// The player's closing repays it at par and writes new loans; a raider with
// no appetite for that ASSUMES it — the lender's consent and a fee of 1% of
// the balance assumed, the standard assumption charge — and only if the
// combined book stays inside the raider's own leverage limit. Closing costs
// are the 2% the street pays on any purchase. The target's owners are paid
// out and the name comes off the street.
//
// WHO RAIDS, AND WHAT IT PAYS (step 10.12b): no trait sheet and no raider
// profile — the same tests a buyer of a company would run on itself:
//   · its mandate buys control through the capital structure (box.plans has
//     buy_debt: the opportunity fund's loan-to-own and distressed-control
//     business, firmMind.ts CAPITAL);
//   · it can fund the cheque: deployable (positionOf) covers the price less
//     the target's cash, plus the fees;
//   · the company is worth the price TO IT: Σ its own number on each deed
//     (plans.ts firmLimit; a deed its mandate has no plan for counts at what
//     it would net on resale), less the target's debt, plus its cash, less
//     the fees, at least the ask;
//   · the combined book stays inside its own leverage ceiling (mind.ltvMax).
// It values targets in cheap-score order (equity per dollar of ask, a board
// in arrears first) and only as many as its team can look at in a month
// (teamOf L, the same look budget as for buildings); the one with the most to
// gain over the ask wins, ties by id. Fees stay 1% of the debt assumed (the
// lender's assumption charge) and 2% of gross (the street's closing) [S~].
//
// Once a year, mid-year; a raider looks at most once, and only when it has
// bought no building in the past year. No RNG stream is touched, so a raid
// cannot re-roll anything it did not cause.

export function tickRivalTakeovers(s: GameState, parcels: ParcelTable) {
  if (s.month % 12 !== 6) return;
  // firmLimit on a deed, once per raider and deed this month
  const limits = new Map<string, number>();
  const worthTo = (raider: Rival, d: TakePrivateDeed): number => {
    const k = `${raider.id}|${d.bbl}|${s.month}`;
    let v = limits.get(k);
    if (v === undefined) {
      const rec = resolveRec(parcels, s, d.bbl);
      const lim = rec ? firmLimit(s, parcels, raider, rec) : null;
      v = lim ? lim.max : d.value - streetSaleCost(d.value, s);
      limits.set(k, v);
    }
    return v;
  };
  for (const raider of livingRivals(s)) {
    if (raider.builderProf || raider.stressMs) continue;
    const mind = mindOf(s, raider);
    if (!mind.box.plans.includes("buy_debt")) continue;
    // A RAIDER TURNS TO CORPORATE M&A WHEN THE TAPE HAS NOT FED IT. No die: a
    // desk that took a deed in the last twelve months is busy with buildings;
    // one that has not looks for a whole company instead.
    if (Object.values(raider.heldSince ?? {}).some((m) => s.month - m < 12)) continue;
    const pos = positionOf(s, parcels, raider);
    const rm = markRival(s, parcels, raider);
    const cands: { q: TakePrivateQuote; t: Rival; score: number }[] = [];
    for (const t of livingRivals(s)) {
      if (t === raider) continue;
      const q = takePrivateQuote(s, parcels, t.id);
      if (!q?.available || q.ask <= 0) continue;
      cands.push({ q, t, score: (q.situation === "distressed" ? 2 : 1) * Math.max(0, q.propertyEquity) / q.ask });
    }
    cands.sort((x, y) => y.score - x.score || (x.t.id < y.t.id ? -1 : x.t.id > y.t.id ? 1 : 0));
    let pick: { q: TakePrivateQuote; t: Rival; gain: number } | null = null;
    for (const c of cands.slice(0, Math.max(1, pos.team.L))) {
      const { q } = c;
      const fees = Math.round(q.debt * 0.01 + q.gross * 0.02);
      if (pos.deployable < q.ask - q.cash + fees) continue;
      const debtAfter = raider.debt + q.debt;
      const aumAfter = rm.aum + q.bookMark;
      if (aumAfter <= 0 || debtAfter / aumAfter > mind.ltvMax) continue;
      let worth = 0;
      for (const d of q.deeds) worth += worthTo(raider, d);
      const gain = worth - q.debt + q.cash - fees - q.ask;
      if (gain < 0) continue;
      if (!pick || gain > pick.gain) pick = { q, t: c.t, gain };
    }
    if (!pick) continue;
    const { q, t } = pick;
    const fees = Math.round(q.debt * 0.01 + q.gross * 0.02);
    // Everything the target had in motion goes with the company: its listings
    // are now the raider's to sell, its note claims the raider's to collect,
    // and a books-for-sale package it had put up is withdrawn.
    for (const li of s.listings) if (li.sellerId === t.id) li.sellerId = raider.id;
    for (const rn of s.rivalNotes ?? []) if (rn.firmId === t.id) { rn.firmId = raider.id; rn.firm = raider.name; }
    if (s.portfolios) s.portfolios = s.portfolios.filter((p) => !p.bbls.some((b) => t.bbls.includes(b)));
    // THE PAPER IS ASSUMED (the 1% in `fees` is the lenders' consent): every
    // mortgage, the line and the cranes move to the raider with the deeds.
    assumeBook(s, t, raider);
    for (const j of s.cityJobs ?? []) if (j.firmId === t.id && !j.orphaned) {
      mleg(s, rk(t), "debt", -(j.debt ?? 0), "assumed", rk(raider));
      mleg(s, rk(raider), "debt", j.debt ?? 0, "assumed", rk(t));
      j.firmId = raider.id;
    }
    // each building comes across in the condition its old owner kept it in (rivals.ts takeConveyedCond)
    for (const bbl of [...t.bbls]) {
      const recB = resolveRec(parcels, s, bbl);
      const q0 = recB && recB.class !== "land" && recB.bldgArea > 0 ? conveyedCondIdx(s, recB) : undefined;
      transferDeed(s, bbl, raider, 0, false);
      if (recB) takeConveyedCond(s, raider, recB, q0);
    }
    syncDebt(s, raider);
    // the price less the cash that comes across, and the fees, out of its account, its partners' money and its line
    fundCheque(s, parcels, raider, q.ask + fees - q.cash);
    raider.cash += q.cash - q.ask - fees;
    mleg(s, rk(raider), "cash", q.cash, "takeover", rk(t));
    mleg(s, rk(raider), "cash", -q.ask, "takeoverPrice", "x:lp");
    // The target's partners get the price; to the raider it is a purchase, not a flow (step 9 §1.4).
    closeRecord(s, t, q.ask, "takeover");
    spinOnEnd(s, t);
    mleg(s, rk(raider), "cash", -fees, "closing", "x:costs");
    mleg(s, rk(t), "cash", -t.cash, "takeover", rk(raider));
    mleg(s, rk(t), "uncalled", -(t.uncalled ?? 0), "release", "x:lp");
    // The equity the raider put into the target's buildings: the price and fees, less the cash it took over.
    noteDeployed(raider, q.ask + fees - q.cash);
    t.distributed = (t.distributed ?? 0) + q.ask;
    t.bbls = []; t.debt = 0; t.cash = 0; t.uncalled = 0; t.aum = 0; t.stressMs = 0;
    t.heldSince = {};
    delete t.extendedTo; delete t.balloonSale; delete t.deliveredM;
    t.failedM = s.month;
    t.endReason = "absorbed";
    t.takenOverBy = raider.id;
    t.epilogueM = -1;
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${raider.name} has bought ${t.name} outright — ${q.deeds.length} building${q.deeds.length === 1 ? "" : "s"} marked at ${money(q.gross)}, `
        + `${money(q.ask)} to the owners${q.situation === "distressed" ? " (distressed)" : ""}, ${money(q.debt)} of debt assumed.`,
    });
  }
}
