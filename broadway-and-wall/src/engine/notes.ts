// BUY THE DEBT.
//
// You can buy buildings. Now you can buy the loans against them, and the two
// are not the same business.
//
// A note is a claim on somebody else's rent, secured by a building you do not
// own and cannot manage. What you are actually underwriting is not the
// collateral — it is the borrower's ability to make you go away. A performing
// loan on a solvent firm is a bond: it pays its coupon and one day it is
// repaid, and the only decision is whether that beats the deposit rate. A
// defaulted loan on a half-empty office block is a building you have bid on
// privately, in an auction with one bidder, at a price the owner never agreed
// to — and if you win it you inherit two years of deferred maintenance and a
// rent roll nobody has renewed.
//
// WHERE THE PAPER COMES FROM is what makes this a system rather than a shop.
// Nothing here is generated for the player's benefit. A desk sells a loan for
// exactly two reasons, both already modelled in engine/lenders.ts:
//
//   1. It has stopped paying, and a lender with a regulator does not carry
//      non-performing paper through an examination. Odds off `delinquent`.
//   2. The desk needs the capital more than it needs the asset. Odds off
//      `capitalRatio` against the target its own kind of institution runs at.
//      You are buying because THEY are in trouble, and you could read it
//      coming on the Research page a year ago.
//
// THE PRICE IS THE SELLER'S PROBLEM, NOT THE COLLATERAL'S QUALITY. Measured
// over 24,000 lender-months, a desk is under real pressure 25.4% of the time
// and badly impaired 5.5%. When it is not, the ask is six per cent ABOVE fair
// and the correct move is to pass.
//
// AND IT IS NOT FREE MONEY. Measured over 324 offers across ten fifty-year
// runs: a bot that buys every note offered gets 0.99 back per dollar in. A bot
// that buys the CHEAPEST paper gets 0.88 — the worst policy in the table. Two
// bots that underwrite, one on the collateral and one on the borrower, get
// 1.11 and 1.08. Eight to eleven points for being right, and the 2.4x is in
// the stabilised value, which you only reach by fixing a worn building with
// half a rent roll over years.
//
// WHY THIS IS NOT A CHORE. Buying a note is a decision. Servicing one is not,
// and there is no button for it: tickNotes sweeps the coupon into your cash
// every month, silently, forever. A note speaks to you exactly twice — once
// when it stops paying and once when it resolves — and `toldM` guarantees it.
// Modify is capped at one per note; filing is a clock that runs itself;
// selling ends it. Nothing here can turn into a monthly rhythm of clicks.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, Holding, Note, Rival } from "./types";
import { logBooks, logPrincipal, moveDeposit, monthLabel, nextJulyAfter, cloneState, autoLeaseOnClose, mleg, rk } from "./types";
import { rng, rrange } from "./market";
import { assetValue, collateralAsIs, holdingValue, ownedHoldingValue, resolveRec } from "./value";
import { lenderByName, lenderPressure, chargeLenderLoss } from "./lenders";
import { assetGrade, clearRivalClaims, forgetDeed, noteLost, markAsset, lineRoom, noteDeployed, noteDeal, positionOf, livingRivals, fundCheque } from "./rivals";
import { dealView, forcedSalePrice, bidRound } from "./propmarket";
import { boxAdmits, firmLimit, newRoom } from "./plans";
import { mindOf } from "./firmMind";
import { addToLine, dropDeed, syncDebt } from "./rivalDebt";
import { hash01 } from "./hash";
import { genRentRoll } from "./leasing";
import { recordComp } from "./comps";
import { markSponsor } from "./sponsor";
import { firmShort } from "./firm";
import { productById, loanLender, bumpLenderRel } from "./debt";
import { clearPrivateOrigination, creditBookRoom, releasePrivateStreetRecord } from "./privateCredit";
import { spendable, fundAndBook, fundCashNeed } from "./credit";
import { money } from "./money";

const clone = (s: GameState): GameState => cloneState(s);
const cl = (lo: number, hi: number, x: number) => Math.max(lo, Math.min(hi, x));

/** Three live at once, and they expire. An inventory is a chore; a shortlist is a decision. */
const MAX_OFFERS = 3;
/** Legal, as a share of face, paid the month you file. */
export const FILE_COST = 0.02;
/** How long a foreclosure takes once you have filed. You collect nothing through it. */
const FILE_MIN_M = 9, FILE_MAX_M = 17;
/** What a distressed-debt buyer charges for fourteen months of waiting. */
const TIME_DISC = Math.pow(1.13, -14 / 12);

// ---------------------------------------------------------------- reading it

function obligorOf(s: GameState, id: string): Rival | undefined {
  return s.rivals?.find((x) => x.id === id);
}

/** How well the obligor has been running the building. Already tracked; now it has a price. */
function ownerOcc(r: Rival | undefined): number {
  return r ? cl(0.15, 0.95, r.occ ?? 0.6) : 0.35;
}

/**
 * CAN THE BORROWER MAKE YOU GO AWAY? The whole underwriting, in one number.
 *
 * Every input is on a screen the player already reads: the street table has
 * their cash, their debt and their AUM; the stress counter is visible as "they
 * are selling under pressure"; the credit index is on the Economy page. A note
 * where this is 0.55 is a bond you are buying at a discount. One where it is
 * 0.03 is a building. They sit on the same list and want opposite underwriting.
 *
 * Measured across 324 offers: p10 0.03, p50 0.34, p90 0.56 — genuinely bimodal.
 */
export function pCure(s: GameState, r: Rival | undefined, face: number): number {
  if (!r || r.failedM !== undefined) return 0.02;
  const aum = r.aum ?? 0;
  const ltv = aum > 0 ? r.debt / aum : 2;
  return cl(0.03, 0.85,
    0.55
    - 0.45 * Math.min(1, (r.stressMs ?? 0) / 18)
    - 0.30 * Math.max(0, (ltv - 0.75) / 0.35)
    + 0.25 * Math.min(1, Math.max(0, r.cash) / Math.max(1, face))
    + 0.15 * ((s.econ.creditIdx ?? 1) - 1));
}

/**
 * WHAT THE PAPER IS WORTH, as a share of face.
 *
 * A blend of the two things that can happen. If they cure you get face; if
 * they do not you get the building, at what a building looks like the day you
 * take it off a receiver. Discounted fourteen months at a distressed buyer's
 * cost of capital, because that is how long the calendar takes.
 */
export function noteFairPct(
  s: GameState, rec: ParcelRecord, r: Rival | undefined, face: number,
  perf: "performing" | "nonperforming",
): number {
  if (perf === "performing") {
    // A performing loan is a bond. Its risk is that the collateral is thin.
    const cover = collateralAsIs(rec, s.econ, ownerOcc(r)) / Math.max(1, face);
    return cl(0.55, 1.0, 0.70 + 0.30 * Math.min(1, cover / 1.15));
  }
  const cure = pCure(s, r, face);
  const asIs = collateralAsIs(rec, s.econ, ownerOcc(r));
  return cl(0.08, 1.0,
    (cure * face + (1 - cure) * Math.min(face, asIs)) * TIME_DISC / Math.max(1, face));
}

/**
 * WHAT THEY WILL TAKE FOR IT.
 *
 * Fair, moved by how badly the desk needs the money. At zero pressure the ask
 * is six per cent ABOVE fair and you should not buy; at full pressure they
 * leave twenty points on the table. That gap is the entire business, and it is
 * only open in the months when somebody else's balance sheet is on fire.
 */
export function noteAskPct(
  s: GameState, rec: ParcelRecord, r: Rival | undefined, face: number,
  perf: "performing" | "nonperforming", lender: string,
): number {
  const p = lenderPressure(lenderByName(s, lender));
  return cl(0.08, 1.02, noteFairPct(s, rec, r, face, perf) * (1.06 - 0.20 * p));
}

/**
 * WHAT THE PAPER IS WORTH TO ONE BUYER (2026-11-10) — the number a firm sets
 * against a desk's ask before it buys a loan. It replaced the coins that
 * decided whether a firm bought (8% a month for a loan-to-own hunter, 55% and
 * 50% at an offer's expiry, 12% for your own defaulted loan): a firm now buys
 * when the paper is worth the ask TO IT, and the seller takes the best of them.
 *
 *   NON-PERFORMING  the borrower cures (pCure, the same read the offer sheet
 *                   prints) and the buyer is paid face; or it does not, and the
 *                   buyer takes the deed, worth to it what it would bid for the
 *                   building at a sale (propmarket maxPrice), less the legal
 *                   to get there (FILE_COST). Discounted at the buyer's own
 *                   cost of capital over the fourteen months the calendar takes.
 *   PERFORMING      a bond: the coupon to maturity and the balance back,
 *                   discounted at the rate a new loan on the same building
 *                   pays today (the buyer's own debt rate on it, uw.rd) —
 *                   buying old paper below that yield is worse than lending
 *                   fresh. Never worth more than the building behind it.
 */
export function paperWorth(
  s: GameState, parcels: ParcelTable | undefined, rec: ParcelRecord, bbl: string, buyer: Rival, obligor: Rival | undefined,
  face: number, perf: "performing" | "nonperforming", ratePct = 0, maturityM = s.month + 60,
): number {
  const view = dealView(s, rec, bbl, collateralAsIs(rec, s.econ, ownerOcc(obligor)));
  if (!view) return 0;
  // the deed behind the paper, worth what the buyer's own best plan for it says (plans.ts), on the town's
  // parcels as every other buyer's limit is: its equity room for a plan that builds, and the convert scheme read
  // (reuseScheme). Asked with no table it skipped the room and read the convert scheme off the month's memo
  // (warm when an earlier caller had asked with the table, null when not), so the same paper was worth two
  // amounts depending on what ran first.
  const lim = firmLimit(s, parcels, buyer, rec, view);
  if (!lim) return 0;
  const { max: deed, uw } = lim;
  if (!(deed > 0)) return 0;
  if (perf === "performing") {
    const n = Math.max(1, maturityM - s.month);
    const y = Math.max(0.0001, uw.rd) / 12;
    const c = (ratePct / 100 / 12) * face;
    const pv = c * (1 - Math.pow(1 + y, -n)) / y + face * Math.pow(1 + y, -n);
    return Math.min(pv, deed);
  }
  const cure = pCure(s, obligor, face);
  const recover = cure * face + (1 - cure) * Math.max(0, deed - face * FILE_COST);
  return recover / Math.pow(1 + Math.max(0, uw.r), 14 / 12);
}

/**
 * WHO BUYS PAPER (step 10.15), one rule for every desk that sells a loan.
 *
 * A firm whose mandate buys debt (box.plans has buy_debt: the opportunity
 * fund's loan-to-own and distressed-control plan, firmMind CAPITAL) [D] buys
 * paper in default. A performing loan is a bond, not a way into a building:
 * its buyers are those same debt buyers and the pension and insurance
 * separate accounts, the street's standing holders of whole commercial
 * mortgages (life insurers hold about 15% of US commercial mortgage debt,
 * MBA quarterly CRE debt outstanding, 2023) [S~]. Either way the firm must
 * have the money (positionOf deployable ≥ the price: cash, line and callable
 * capital less its reserve and promises) and room under its own ceiling
 * (lev ≤ ltvMax) [D]. A loan-to-own buyer must also be one that would own the
 * building (boxAdmits). Which of them buys is bestPaperBuyer's: the one that
 * values the paper most.
 */
export function paperBuyers(
  s: GameState, parcels: ParcelTable, px: number, perf: "performing" | "nonperforming",
  obligorId?: string, rec?: ParcelRecord | null,
): Rival[] {
  const out: Rival[] = [];
  for (const r of livingRivals(s)) {
    if (r.failedM !== undefined || r.stressMs || r.id === obligorId) continue;
    const m = mindOf(s, r);
    const debt = m.box.plans.includes("buy_debt");
    if (!debt && !(perf === "performing" && m.capital === "pension_sma")) continue;
    const pos = positionOf(s, parcels, r);
    if (pos.lev > m.ltvMax || pos.deployable < px) continue;
    if (perf === "nonperforming" && rec && !boxAdmits(s, parcels, r, rec)) continue;
    out.push(r);
  }
  return out;
}

/** Of the firms that would pay the ask for an offer, the one that values it most (ties: the first by id). */
export function bestPaperBuyer(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord,
  o: { bbl: string; obligorId: string; face: number; perf: "performing" | "nonperforming"; ratePct: number; maturityM: number },
  px: number, pool: Rival[],
): Rival | undefined {
  let best: Rival | undefined, bestW = px;
  const obligor = obligorOf(s, o.obligorId);
  for (const r of pool) {
    const w = paperWorth(s, parcels, rec, o.bbl, r, obligor, o.face, o.perf, o.ratePct, o.maturityM);
    if (w > bestW || (w === bestW && (!best || r.id < best.id))) { best = r; bestW = w; }
  }
  return best;
}

/** In words, for the panel: why is this on the market at all? */
function sellingBecause(s: GameState, lender: string, perf: string): string {
  const l = lenderByName(s, lender);
  if (!l) return "";
  const p = lenderPressure(l);
  if (perf === "nonperforming" && p < 0.15) {
    return `${lender} is not in trouble — they simply will not carry a non-performing loan through an examination. `
      + `They are pricing it like people who do not have to sell.`;
  }
  if (p > 0.7) {
    return `${lender} is at ${(100 * (l.capital / Math.max(1, l.book))).toFixed(1)}% capital with `
      + `${(l.delinquent * 100).toFixed(1)}% of the book not paying. This is not a trade for them, it is a `
      + `capital ratio. They will take a number.`;
  }
  if (p > 0.25) {
    return `${lender} is shrinking the book — ${(l.delinquent * 100).toFixed(1)}% delinquent and the capital `
      + `will not carry it. There is some room in the price.`;
  }
  return `${lender} is comfortable and quoting like it. There is nothing in this for you at their number.`;
}

// ------------------------------------------------------------------ the tick

export function tickNotes(s: GameState, parcels: ParcelTable) {
  if (!s.notes) s.notes = [];
  if (!s.noteOffers) s.noteOffers = [];
  serviceNotes(s, parcels);
  takeRivalNotes(s, parcels);
  loanToOwnBids(s, parcels);
  expireOffers(s, parcels);
  bringPaperToMarket(s, parcels);
}

/**
 * ONE MONTH OF OWNING PAPER, and it costs the player nothing to read.
 *
 * The coupon lands in cash. Nothing appears on screen. The only things that
 * generate a line of news are the four state changes — it stopped paying, they
 * paid you off, they handed you the keys, or the hammer fell — and each of
 * those happens once.
 */
export function serviceNotes(s: GameState, parcels: ParcelTable) {
  for (let i = s.notes!.length - 1; i >= 0; i--) {
    const n = s.notes![i];
    const rec = resolveRec(parcels, s, n.bbl);
    if (!rec) { s.notes!.splice(i, 1); continue; }
    const r = obligorOf(s, n.obligorId);
    const dead = !r || r.failedM !== undefined;

    // THE COLLATERAL TRADED. A first mortgage is satisfied out of the proceeds
    // — all of it if the sale covered you, only what was there if it did not.
    // Sitting on a defaulted note while somebody else sells your building is
    // how a note buyer loses money without ever being wrong about the building.
    if (r && !r.bbls.includes(n.bbl)) {
      const got = n.perf === "performing"
        ? n.face
        : Math.min(n.face + (n.arrears ?? 0), Math.round(collateralAsIs(rec, s.econ, ownerOcc(r))));
      s.cash += got; logBooks(s, "sold", got);
      clearPrivateOrigination(s, n);
      s.news.unshift({
        q: s.month, kind: got >= n.basis ? "deal" : "warn",
        text: `Note repaid on sale · ${n.address} · ${money(got)} `
          + `vs ${money(n.face)} face; your basis ${money(n.basis)}. `
          + (got >= n.basis
            ? `Repaid in full.`
            : `Sale proceeds fell short; no recovery.`),
      });
      s.notes!.splice(i, 1); continue;
    }

    // THE BUILDING'S OWN BOOKS (2026-11-10). Whether a borrower pays, refinances,
    // reinstates or hands over the keys is its decision on this building — what
    // it earns and what it is worth, as the firm marks it (rivals.ts markAsset,
    // the mark its own refinancing cliff sizes on) — and on what the firm can
    // fund. These were coins on a hand-weighted score (pCure: 0.55 − 0.45 ×
    // stress − 0.30 × leverage …): a 55-95% coin at maturity, 9% a month of
    // default while the firm was "stressed", a 72% reinstatement coin and a 3%
    // a month deed-in-lieu coin, none of them reading the building.
    const cpn = Math.round((n.face * n.ratePct) / 100 / 12);
    const mark = r && !dead ? markAsset(s, r, rec) : null;
    const noiMo = mark ? mark.noi / 12 : 0;
    const funds = r && !dead ? Math.max(0, r.cash) + Math.max(0, lineRoom(s, r, r.aum ?? 0, r.markNoi ?? 0, r.markLand ?? 0)) : 0;
    // what the street's desks would lend against it today (dealView: the same
    // sizing a buyer's loan gets), the refinancing a borrower can find
    const refiFor = (): number => {
      if (!mark || !(mark.v > 0)) return 0;
      const v = dealView(s, rec, n.bbl, mark.v);
      return v ? Math.min(v.debtA * mark.v, v.debtCap) : 0;
    };
    // The firm takes you out: new money for what the desks will lend (booked
    // on its line — debt for debt), its own cash for the rest.
    const takeOut = (amt: number) => {
      if (!r) return;
      const lent = Math.min(amt, refiFor());
      const own = Math.min(Math.max(0, r.cash), amt - lent);
      r.cash -= own;
      addToLine(s, r, amt - own);
      // the line (the refinancing with it) pays the rest straight to the note's holder
      mleg(s, rk(r), "cash", amt - own, "draw", `bank:${r.lineBank ?? "?"}`);
      { const prin = Math.min(amt, s.cityLoans?.[n.bbl]?.balance ?? amt);
        mleg(s, rk(r), "cash", -prin, "notePayoff", "player");
        mleg(s, rk(r), "cash", prin - amt, "notePremium", "player"); }
    };

    // --- the coupon, silently ------------------------------------------------
    if (n.perf === "performing" && n.filedM === undefined) {
      const cpn = Math.round((n.face * n.ratePct) / 100 / 12);
      s.cash += cpn; n.collected += cpn; logBooks(s, "interest", cpn);
      // it matures and they repay, or it does not and they do not
      if (s.month >= n.maturityM) {
        // it repays if a new lender will take it out — the refinancing plus
        // what the firm can put in from its cash and its line
        if (!dead && refiFor() + funds >= n.face) {
          s.cash += n.face; logBooks(s, "sold", n.face);
          if (r) { takeOut(n.face); dropDeed(s, r, n.bbl); }
          clearPrivateOrigination(s, n);
          s.news.unshift({
            q: s.month, kind: "deal",
            text: `Note repaid at maturity · ${n.address} · ${n.obligor} · ${money(n.face)} vs `
              + `${money(n.basis)} basis, ${money(n.collected)} interest collected.`,
          });
          s.notes!.splice(i, 1); continue;
        }
        goBad(s, n, `${n.obligor} could not repay the loan on ${n.address} at maturity`);
        continue;
      }
      // or it stops paying: the building does not cover the coupon and the
      // firm either cannot fund the shortfall or will not, because it has no
      // equity left in the building to protect (a strategic default)
      const short = cpn - noiMo;
      if (dead || (short > 0 && (mark!.v <= n.face || funds < short))) {
        goBad(s, n, `${n.obligor} has stopped paying on ${n.address}`);
      }
      continue;
    }

    // --- it is not paying ----------------------------------------------------
    // The coupon it is not paying piles up as arrears — a real claim, capped
    // at two years because a court will not let interest run forever.
    n.arrears = Math.min(cpn * 24, (n.arrears ?? 0) + cpn);

    // THE BORROWER CAN COME BACK, and filing does not stop them — the right to
    // reinstate runs to the hammer itself: when the building carries its
    // coupon again and there is equity to protect, they find the arrears, the
    // file closes, and you own a performing loan again. The other way out is
    // a full payoff — outside money refinancing you out at face plus
    // everything owed.
    const legal = n.filedM !== undefined ? Math.round(n.face * FILE_COST) : 0;
    const reinstate = Math.round((n.arrears ?? 0) * 1.05) + legal;
    const owed = n.face + (n.arrears ?? 0);
    // A refinancing that clears everything owed pays you off; otherwise a
    // borrower whose building covers the coupon again, with equity above the
    // arrears, reinstates if it can fund them (its cash and its line).
    const refiNow = !dead ? refiFor() : 0;
    const canPayOff = !dead && refiNow + funds >= Math.round(n.face * 1.02 + (n.arrears ?? 0));
    const canReinstate = !dead && noiMo >= cpn && mark!.v > owed + reinstate && funds >= reinstate;
    if (canReinstate || canPayOff) {
      if (canReinstate) {
        const own = Math.min(Math.max(0, r!.cash), reinstate);
        r!.cash -= own;
        addToLine(s, r!, reinstate - own);
        mleg(s, rk(r!), "cash", reinstate - own, "draw", `bank:${r!.lineBank ?? "?"}`);
        mleg(s, rk(r!), "cash", -reinstate, "noteArrears", "player");
        s.cash += reinstate; n.collected += reinstate; logBooks(s, "interest", reinstate);
        n.perf = "performing";
        n.arrears = 0;
        n.filedM = undefined; n.saleM = undefined; n.toldM = undefined;
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `Loan reinstated · ${n.address} · ${n.obligor} paid ${money(reinstate)} of arrears${legal ? " and legal costs" : ""}; `
            + `loan current. `
            + (legal ? `Foreclosure withdrawn.` : ``),
        });
        continue;
      }
      // they could not fund the arrears, or they went and found a refinancing
      const px = Math.round(n.face * 1.02 + (n.arrears ?? 0));
      takeOut(px);
      dropDeed(s, r, n.bbl);
      s.cash += px; logBooks(s, "sold", px);
      clearPrivateOrigination(s, n);
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `Note paid off · ${n.address} · ${n.obligor} · ${money(px)} incl. arrears vs ${money(n.basis)} basis.`,
      });
      s.notes!.splice(i, 1); continue;
    }

    // THE KEYS, OFFERED. A borrower who is hopelessly under water would rather
    // stop bleeding than fight you for eight months. No decision to make: it is
    // strictly better than what you were going to get.
    // ...when THIS building is under water and does not carry its coupon
    if (!dead && mark!.v < owed && noiMo < cpn) {
      takeDeed(s, parcels, n, "deed");
      s.notes!.splice(i, 1); continue;
    }

    // The file you opened runs to the county's calendar now: the sale is the
    // July auction, the docket and the hammer live in engine/auction.ts, and
    // until that gavel the borrower can still reinstate — see above.
  }
}

/** It stopped paying. One line of news, once, and then it never speaks again. */
function goBad(s: GameState, n: Note, what: string) {
  n.perf = "nonperforming";
  if (n.toldM !== undefined) return;
  n.toldM = s.month;
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${what}. Your note: ${money(n.face)} face, ${money(n.basis)} basis. `
      + `Options: extend once, foreclose or sell the note.`,
  });
}

/**
 * YOU OWN IT NOW.
 *
 * Worn bones and a rent roll culled to whatever the obligor was actually
 * running the building at, because a firm that stopped paying its mortgage
 * stopped leasing a year earlier. Measured, that is 0.43x a clean comparable —
 * and from here it is an ordinary building and every other system in the game
 * takes over.
 */
export function takeDeed(s: GameState, parcels: ParcelTable, n: Note, how: "foreclosure" | "deed") {
  const rec = resolveRec(parcels, s, n.bbl);
  if (!rec) return;
  const r = obligorOf(s, n.obligorId);
  const occ = ownerOcc(r);
  const h: Holding = {
    bbl: n.bbl,
    boughtM: s.month,
    costBasis: Math.round(n.basis + (how === "foreclosure" ? n.face * FILE_COST : 0)),
    assessed: Math.round(collateralAsIs(rec, s.econ, occ)),
    loan: null,
    condition: "worn",
    tenants: [],
    cfHistory: [],
    ...(s.landmarks?.[n.bbl] !== undefined ? { landmarked: true } : {}),
    ...(autoLeaseOnClose(s) ? { autoLease: true } : {}),
  };
  wreckedRoll(s, rec, h, occ);
  s.holdings[n.bbl] = h;
  if (r) {
    r.bbls = r.bbls.filter((b) => b !== n.bbl);
    noteLost(s, r, n.bbl);
    forgetDeed(r, n.bbl, s);
    dropDeed(s, r, n.bbl, "foreclosed");   // the debt went with the deed
  }
  clearRivalClaims(s, n.bbl);
  s.listings = s.listings.filter((l) => l.bbl !== n.bbl);
  delete s.approaches[n.bbl];
  if (s.talks?.[n.bbl]) { delete s.talks[n.bbl]; if (!Object.keys(s.talks).length) delete s.talks; }
  s.lastTradeM = s.lastTradeM ?? {};
  s.lastTradeM[n.bbl] = s.month;
  const mark = Math.round(holdingValue(rec, s.econ, h, s.month));
  recordComp(s, parcels, rec, mark, firmShort(s), n.obligor, true, "worn");
  const leased = h.tenants.reduce((a, t) => a + t.sf, 0);
  s.news.unshift({
    q: s.month, kind: "deal",
    text: how === "deed"
      ? `Deed in lieu · ${n.address} from ${n.obligor}. `
        + `Basis ${money(n.basis)}, worn condition, ${rec.bldgArea > 0 ? `${Math.round(100 * leased / Math.max(1, rec.bldgArea))}% leased` : "vacant site"}. `
        + `Marked at ${money(mark)}.`
      : `Won at foreclosure auction · ${n.address} · credit bid unopposed. Basis ${money(h.costBasis)} all in, `
        + `worn, ${rec.bldgArea > 0 ? `${Math.round(100 * leased / Math.max(1, rec.bldgArea))}% leased` : "vacant site"}, marked at ${money(mark)}.`,
  });
}

/**
 * THE ROLL YOU INHERIT.
 *
 * genRentRoll writes a market rent roll. This is what is left of one after two
 * years of a landlord who could not fund a tenant improvement or answer a
 * renewal — the tenants who could leave, left, and their deposits never came
 * across the settlement statement because there was no settlement statement.
 */
function wreckedRoll(s: GameState, rec: ParcelRecord, h: Holding, occ: number) {
  genRentRoll(s, rec, h);
  const total = h.tenants.reduce((a, t) => a + t.sf, 0);
  let cur = total;
  let guard = 0;
  while (h.tenants.length && cur > total * occ && guard++ < 200) {
    const i = Math.floor(rng(s) * h.tenants.length);
    const gone = h.tenants.splice(i, 1)[0];
    cur -= gone.sf;
    moveDeposit(s, h, -(gone.deposit ?? 0));    // that money was never handed over
  }
  if (h.occ !== undefined) h.occ = Math.min(h.occ, occ);
}

// -------------------------------------------------------------- the offer sheet

/**
 * LOAN-TO-OWN (COMPETITORS_PLAN.md §3.1 #20). A firm that hunts distress and
 * hears about paper early does not wait for you to pass on it: it buys the
 * non-performing loan while the offer is still open, on the same terms the
 * tape is offering you, and files on the deed. You find out when the offer is
 * gone. Each such firm looks at each open offer once a month, on a hashed
 * clock (no RNG stream), and only when its book can carry the paper — the
 * test the expiry buyer below already applies.
 */
export function loanToOwnBids(s: GameState, parcels: ParcelTable) {
  if (!s.noteOffers?.length) return;
  for (let i = s.noteOffers.length - 1; i >= 0; i--) {
    const o = s.noteOffers[i];
    if (o.perf === "performing") continue;
    const px = Math.round(o.face * o.askPct);
    // It buys the loan to own the building, so the building has to be one it
    // would own (its box), and it must have the money (paperBuyers).
    const orec = resolveRec(parcels, s, o.bbl);
    if (!orec) continue;
    // It buys when the paper is worth the ask to it (paperWorth), not on an
    // 8% hashed clock; of the hunters who would, the desk sells to the one
    // that values it most.
    const buyer = bestPaperBuyer(s, parcels, orec, o, px, paperBuyers(s, parcels, px, "nonperforming", o.obligorId, orec));
    if (!buyer) continue;
    s.noteOffers.splice(i, 1);
    const equity = Math.min(Math.max(0, buyer.cash), Math.round(px * 0.35));
    buyer.cash -= equity;
    addToLine(s, buyer, px - equity);     // the paper is bought on the line
    mleg(s, rk(buyer), "cash", px - equity, "draw", `bank:${buyer.lineBank ?? "?"}`);
    mleg(s, rk(buyer), "cash", -px, "notePurchase", `bank:${o.lender}`);
    holdPaper(s, o.bbl, buyer.id);
    (s.rivalNotes ??= []).push({
      bbl: o.bbl, firmId: buyer.id, firm: buyer.name, face: o.face,
      takeM: s.month + FILE_MIN_M + Math.floor(hash01(`${s.seed}:lto-file:${o.id}`) * (FILE_MAX_M - FILE_MIN_M + 1)),
    });
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${buyer.name} bought the defaulted loan on ${o.address} off ${o.lender} at ${(100 * o.askPct).toFixed(0)} cents before anyone else moved. `
        + `Loan-to-own; ${o.obligor} has about a year.`,
    });
  }
}

function expireOffers(s: GameState, parcels: ParcelTable) {
  for (let i = s.noteOffers!.length - 1; i >= 0; i--) {
    const o = s.noteOffers![i];
    if (s.month < o.expiresM) continue;
    s.noteOffers!.splice(i, 1);
    // SOMEBODY ELSE HAS MONEY. An opportunist takes what you passed on, and in
    // fourteen months the deed moves to them. That is what makes the window on
    // an offer mean something, and it is a way for the street to grow that is
    // not "they outbid you on the tape".
    const px = Math.round(o.face * o.askPct);
    // A fund does not buy paper out of its checking account; it buys on its
    // line, against a book that can carry it. The old test wanted 1.6x the
    // price in idle CASH from firms that distribute everything above a working
    // reserve — measured over eight fifty-year runs, 139 of 139 expired offers
    // were taken by NOBODY, which made passing on paper free. It is not free now.
    //
    // Phase C: performing paper can leave too — as a BOND. Core / PE / opportunistic
    // names take it; there is no deed chase, because the borrower is current.
    if (o.perf === "performing") {
      // A firm buys the bond when its yield at the ask beats a new loan on the
      // same building (paperWorth) — it was a 50% coin and a random name.
      const brec = resolveRec(parcels, s, o.bbl);
      const bb = brec ? bestPaperBuyer(s, parcels, brec, o, px, paperBuyers(s, parcels, px, "performing", o.obligorId)) : undefined;
      if (!bb) continue;
      fundCheque(s, parcels, bb, px);     // cash first, then its partners' money and its line
      bb.cash -= px;
      mleg(s, rk(bb), "cash", -px, "notePurchase", `bank:${o.lender}`);
      holdPaper(s, o.bbl, bb.id);
      s.news.unshift({
        q: s.month, kind: "event",
        text: `${bb.name} bought the performing loan on ${o.address} off ${o.lender} at `
          + `${(100 * o.askPct).toFixed(0)} cents. ${o.obligor} keeps the deed.`,
      });
      continue;
    }
    // Taken by the firm that values the paper most, if any values it at the
    // ask (paperWorth) — it was a 55% coin and a random name.
    const arec = resolveRec(parcels, s, o.bbl);
    const buyer = arec ? bestPaperBuyer(s, parcels, arec, o, px, paperBuyers(s, parcels, px, "nonperforming", o.obligorId, arec)) : undefined;
    if (!buyer) continue;
    const equity = Math.min(Math.max(0, buyer.cash), Math.round(px * 0.35));
    buyer.cash -= equity;
    holdPaper(s, o.bbl, buyer.id);       // the record follows the paper
    addToLine(s, buyer, px - equity);
    mleg(s, rk(buyer), "cash", px - equity, "draw", `bank:${buyer.lineBank ?? "?"}`);
    mleg(s, rk(buyer), "cash", -px, "notePurchase", `bank:${o.lender}`);
    if (!s.rivalNotes) s.rivalNotes = [];
    s.rivalNotes.push({
      bbl: o.bbl, firmId: buyer.id, firm: buyer.name, face: o.face,
      takeM: s.month + Math.round(rrange(s, FILE_MIN_M, FILE_MAX_M)),
    });
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${buyer.name} bought the loan on ${o.address} off ${o.lender} at ${(100 * o.askPct).toFixed(0)} cents. `
        + `Loan-to-own; ${o.obligor} has about a year to repay.`,
    });
  }
}

export function takeRivalNotes(s: GameState, parcels: ParcelTable) {
  if (!s.rivalNotes?.length) return;
  for (let i = s.rivalNotes.length - 1; i >= 0; i--) {
    const rn = s.rivalNotes[i];
    if (s.month < rn.takeM) continue;
    s.rivalNotes.splice(i, 1);
    const to = s.rivals?.find((x) => x.id === rn.firmId);
    const rec = resolveRec(parcels, s, rn.bbl);
    if (!to || to.failedM !== undefined || !rec || s.holdings[rn.bbl]) continue;
    const from = s.rivals?.find((x) => x.bbls.includes(rn.bbl));
    if (!from || from.id === to.id) continue;
    // A FORECLOSURE IS A PUBLIC SALE, WHOEVER BOUGHT THE PAPER (2026-11-11).
    // The firm that bought the loan took the deed on a timer — "no auction or
    // listing" — so buying a defaulted loan at the bank's price bought the
    // building, however far the debt stood above what the building was worth
    // to anyone else. In life the note buyer still forecloses on the steps:
    // it credit-bids what it is owed, every firm that works distress bids its
    // own number for the building as-is (propmarket bidRound, open outcry, as
    // the July docket runs it — auction.ts), and a bid above the debt takes
    // the deed, repays the note in full and hands the surplus to the old
    // owner. Only when nobody pays the debt does the note buyer own it.
    {
      // the note buyer's credit bid (the face) is the floor a firm short of its own number must fund (bidRound)
      const round = bidRound(s, parcels, rec, { bbl: rn.bbl, ask: rn.face, distress: true, open: true, floor: rn.face });
      const room = round.bids.filter((b) => b.r.id !== to.id && b.r.id !== from.id && b.r.failedM === undefined);
      const top = room[0];
      if (top && top.bid > rn.face) {
        const price = Math.round(Math.min(top.bid, Math.max(rn.face + 1000, room[1]?.bid ?? 0)));
        from.bbls = from.bbls.filter((b) => b !== rn.bbl);
        noteLost(s, from, rn.bbl);
        forgetDeed(from, rn.bbl, s);
        dropDeed(s, from, rn.bbl, "foreclosed");
        top.r.cash -= price;
        mleg(s, rk(top.r), "cash", -rn.face, "foreclosurePurchase", rk(to));
        mleg(s, rk(top.r), "cash", -(price - rn.face), "foreclosurePurchase", rk(from));
        noteDeployed(top.r, price);
        top.r.bbls.push(rn.bbl);
        (top.r.heldSince ??= {})[rn.bbl] = s.month;
        noteDeal(top.r, rn.bbl, s.month);
        top.r.basis = Math.round((top.r.basis ?? 0) + price);
        to.cash += rn.face;                                  // the note is repaid in full
        mleg(s, rk(to), "cash", rn.face, "heldLoanRepaid", rk(top.r));   // `to` is the lender: its asset, not its debt
        from.cash += Math.max(0, price - rn.face);           // the surplus is the old owner's
        mleg(s, rk(from), "cash", Math.max(0, price - rn.face), "foreclosureSurplus", rk(top.r));
        s.lastTradeM = s.lastTradeM ?? {};
        s.lastTradeM[rn.bbl] = s.month;
        recordComp(s, parcels, rec, price, top.r.name, from.name, true, "worn");
        s.news.unshift({
          q: s.month, kind: "event",
          text: `${top.r.name} took ${rec.address} on the steps at ${money(price)}, over the ${money(rn.face)} ${to.name} was owed `
            + `on the loan it bought. ${to.name} is repaid; ${money(Math.max(0, price - rn.face))} goes to ${from.name}.`,
        });
        continue;
      }
    }
    from.bbls = from.bbls.filter((b) => b !== rn.bbl);
    noteLost(s, from, rn.bbl);
    forgetDeed(from, rn.bbl, s);
    dropDeed(s, from, rn.bbl, "foreclosed");
    to.bbls.push(rn.bbl);
    // Taking title through the paper is still taking title today — see the
    // same line in auction.ts for what an undated deed does to the hold clock,
    // and auction.ts (toREO) for why an REO through a firm's own paper is a
    // deal for its team and a new holding period, where a deed that comes
    // with a company is neither (rivals.ts transferDeed).
    (to.heldSince ??= {})[rn.bbl] = s.month;
    noteDeal(to, rn.bbl, s.month);
    to.basis = Math.round((to.basis ?? 0) + rn.face * 0.7);
    s.lastTradeM = s.lastTradeM ?? {};
    s.lastTradeM[rn.bbl] = s.month;
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${to.name} took ${rec.address} from ${from.name} by foreclosing on the loan it bought: `
        + `no bid on the steps came near the ${money(rn.face)} it was owed, so its credit bid took the deed.`,
    });
  }
}

/**
 * A DESK BRINGS SOMETHING TO MARKET.
 *
 * One a month at most, city-wide. Measured at 31.6 offers per fifty-year run —
 * 24.4 non-performing, 7.3 performing — which is a real decision about every
 * nineteen months and never an inbox.
 */
export function bringPaperToMarket(s: GameState, parcels: ParcelTable) {
  if (s.noteOffers!.length >= MAX_OFFERS) return;
  for (const l of s.lenders ?? []) {
    // THE RECEIVER SELLS THE BOOK. A failed desk used to be skipped here
    // entirely, so a receivership sold nothing and a bank failure was a hole
    // in the market instead of a flood into it. What actually happens is the
    // opposite of quiet: the FDIC-equivalent empties the filing cabinet at
    // whatever the paper fetches, which is where a note buyer's best decade
    // comes from. lenderPressure is already 1 for a failed desk, so the ask
    // arrives at full distress without a special price path.
    // The receiver keeps selling after the franchise has reopened under new
    // owners — a P&A transfers the good book and leaves the bad one behind —
    // so the filing cabinet empties for `receiverUntilM`, but only of paper
    // that is not paying once the new owners hold the rest.
    const receiving = l.failedM !== undefined || (l.receiverUntilM ?? -1) > s.month;
    if (receiving) {
      // A receiver's job is to empty the cabinet, so it puts a loan out every
      // month it has one to sell (it was a 30% monthly coin). The shortlist cap
      // and one offer a month city-wide still pace it.
      const rows = Object.values(s.cityLoans ?? {}).filter((x) => x.lender === l.name
        && (l.failedM !== undefined || x.status !== "current"));
      const sale = rows.filter((x) => {
        const r = obligorOf(s, x.obligorId);
        return r && r.failedM === undefined && x.balance >= 750_000
          && !s.holdings[x.bbl] && !s.notes!.some((n) => n.bbl === x.bbl)
          && !s.noteOffers!.some((o) => o.bbl === x.bbl)
          && !(s.rivalNotes ?? []).some((rn) => rn.bbl === x.bbl);
      });
      if (!sale.length) continue;
      // worst first — that is the paper the receiver wants gone
      sale.sort((a, b) => (a.status === b.status ? 0 : a.status === "current" ? 1 : -1));
      const x = sale[Math.floor(rng(s) * Math.min(2, sale.length))];
      const r = obligorOf(s, x.obligorId)!;
      const rec = resolveRec(parcels, s, x.bbl);
      if (!rec) continue;
      const kind: "performing" | "nonperforming" = x.status === "current" ? "performing" : "nonperforming";
      const id = "NO" + (s.nextNoteId = (s.nextNoteId ?? 1) + 1);
      s.noteOffers!.push({
        id, bbl: x.bbl, address: rec.address, lender: l.name,
        obligorId: r.id, obligor: r.name,
        face: x.balance, ratePct: x.ratePct, maturityM: x.maturityM,
        perf: kind,
        askPct: +noteAskPct(s, rec, r, x.balance, kind, l.name).toFixed(4),
        cure: +pCure(s, r, x.balance).toFixed(3),
        offeredM: s.month,
        expiresM: s.month + Math.round(rrange(s, 2, 4)),   // a receiver's window is short
        why: `${l.name} is in receivership. This is not a desk pricing a loan — it is a receiver emptying `
          + `a filing cabinet, and the ask is what that always is: the number that makes it somebody else's file.`,
      });
      const fail = [...(s.bankFails ?? [])].reverse().find((b) => b.lender === l.name && b.reopenedM === undefined);
      if (fail) {
        fail.sold = (fail.sold ?? 0) + 1;
        fail.soldFace = (fail.soldFace ?? 0) + Math.round(x.balance);
        fail.soldAsk = (fail.soldAsk ?? 0) + Math.round(x.balance * s.noteOffers![s.noteOffers!.length - 1].askPct);
      }
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `The receiver for ${l.name} is selling the loan on ${rec.address} — ${money(x.balance)} of face at `
          + `${(100 * s.noteOffers![s.noteOffers!.length - 1].askPct).toFixed(0)} cents.`,
      });
      return;
    }
    const p = lenderPressure(l);
    // THE DESK'S OWN POSITION DECIDES (2026-11-10). These were three coins —
    // (delinquency - 2.8%) x 3.2 for a non-performing sale, 8.5% x pressure
    // for a performing one, 14% x pressure for a capital sale. The desk now
    // sells when its own numbers say it must, and the shortlist cap and one
    // offer a month city-wide pace how fast that reaches the market:
    //   - non-performing paper, when the book is past the line where the
    //     examiners make a desk classify and dispose of what is not paying
    //     (~2.8% delinquent, the line this code has always used [K]);
    //   - performing paper, when it needs capital: lenderPressure above 0.22,
    //     capital under ~0.95 of its target (the old window's own edge).
    const npl = l.delinquent > 0.028;
    const perf = !npl && p > 0.22;
    if (!npl && !perf) continue;

    const live = (s.rivals ?? []).filter((r) =>
      r.failedM === undefined && r.bbls.length && (r.aum ?? 0) > 0);
    if (!live.length) return;
    // A firm does not have to be dying to miss a payment on one building.
    const pool = npl
      ? live.filter((r) => (r.stressMs ?? 0) > 0 || r.debt / Math.max(1, r.aum!) > 0.62)
      : live;
    if (!pool.length) return;
    const r = pool[Math.floor(rng(s) * pool.length)];

    // THE CORNER YOU LOST. If this firm once came over the top of you on a
    // building, that is the one the desk shows you — because the game knows it
    // is the one you want, and because a note is the only way back into a
    // building whose owner will never list it.
    const beat = (s.beaten ?? []).find((b) => b.firmId === r.id && r.bbls.includes(b.bbl));
    // THE LOAN THE STATEMENT ALREADY SHOWS. The desk sells out of the same
    // mortgage record the Research page prints — this lender's own row on
    // this borrower where one exists — so the loan you watched go to
    // "watch" on a statement last spring is the loan that turns up here.
    const mine = r.bbls.filter((b) => s.cityLoans?.[b]?.lender === l.name);
    // Performing sales prefer a CURRENT row on this desk — real bank assets,
    // not a synthetic face invented for the offer.
    const currentMine = mine.filter((b) => s.cityLoans?.[b]?.status === "current");
    const kind: "performing" | "nonperforming" = npl ? "nonperforming" : "performing";
    // The corner you lost is offered when it is THIS desk's paper to sell —
    // its own row on the deed, current if this is a performing sale — not on a
    // 45% coin. A desk sells loans it holds; when it holds that one, it is
    // the one that reaches you.
    const beatHeld = !!beat && r.bbls.includes(beat.bbl)
      && (kind === "performing" ? currentMine.includes(beat.bbl) : mine.includes(beat.bbl));
    const bbl = beatHeld ? beat!.bbl
      : kind === "performing" && currentMine.length
        ? currentMine[Math.floor(rng(s) * currentMine.length)]
      : mine.length ? mine[Math.floor(rng(s) * mine.length)]
      : r.bbls[Math.floor(rng(s) * r.bbls.length)];
    if (s.holdings[bbl] || s.notes!.some((n) => n.bbl === bbl)) return;
    if (s.noteOffers!.some((o) => o.bbl === bbl)) return;
    if ((s.rivalNotes ?? []).some((x) => x.bbl === bbl)) return;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land") return;

    const row = s.cityLoans?.[bbl];
    const clean = assetValue(rec, s.econ, assetGrade(r, rec));
    if (clean < 500_000) return;
    // Performing paper without a ledger row is not a bank asset — skip rather
    // than invent face (NPL can still use synthetic when the record is thin).
    if (kind === "performing" && !(row && row.lender === l.name)) continue;
    const face = row && row.lender === l.name ? row.balance
      : Math.round(clean * Math.min(1.4, r.debt / Math.max(1, r.aum!)));
    if (face < 750_000) return;
    const id = "NO" + (s.nextNoteId = (s.nextNoteId ?? 1) + 1);
    s.noteOffers!.push({
      id, bbl, address: rec.address, lender: l.name,
      obligorId: r.id, obligor: r.name,
      face,
      ratePct: row && row.lender === l.name ? row.ratePct : +(s.econ.indexRate + rrange(s, 1.6, 3.2)).toFixed(2),
      maturityM: row && row.lender === l.name ? Math.max(s.month + 3, row.maturityM) : s.month + Math.round(rrange(s, 6, 84)),
      perf: kind,
      askPct: +noteAskPct(s, rec, r, face, kind, l.name).toFixed(4),
      cure: +pCure(s, r, face).toFixed(3),
      offeredM: s.month,
      expiresM: s.month + Math.round(rrange(s, 3, 6)),
      why: sellingBecause(s, l.name, kind),
    });
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `${l.name} is offering the ${kind === "nonperforming" ? "defaulted " : ""}loan on ${rec.address} — `
        + `${money(face)} of face at ${(100 * s.noteOffers![s.noteOffers!.length - 1].askPct).toFixed(0)} cents. `
        + `Borrower: ${r.name}.`,
    });
    return;   // one a month, city-wide
  }
}

// --------------------------------------------------------------- the actions

export function buyNote(s: GameState, parcels: ParcelTable, id: string): { s: GameState; err?: string; msg?: string } {
  const o = s.noteOffers?.find((x) => x.id === id);
  if (!o) return { s, err: "That note is no longer offered." };
  const px = Math.round(o.face * o.askPct);
  // NOBODY LENDS AGAINST THE NOTE. That has not changed and it is the honest
  // part of the old refusal — there is no repo line on a defaulted mortgage
  // you just bought at sixty cents. What changed is that the corporate
  // revolver is not asset financing: it is the firm's own working capital, and
  // a buyer who can write the cheque out of an undrawn line writes it. The
  // credit-book rail below still says how much paper the firm may carry, which
  // is the constraint that was actually doing the work.
  const liq = spendable(s, parcels);
  if (liq.total < px) {
    return {
      s,
      err: `Costs ${money(px)}; available ${money(liq.total)} — ${money(liq.cash)} cash, `
        + `${money(liq.line)} on the line. Notes cannot be financed.`,
    };
  }
  // Phase C — purchased paper counts against the combined credit book.
  const room = creditBookRoom(s, parcels);
  if (px > room) {
    return { s, err: `Credit book limit: ${money(room)} more (originated and purchased notes share one limit).` };
  }
  const next = clone(s);
  fundAndBook(next, parcels, px, "bought");
  next.noteOffers = next.noteOffers!.filter((x) => x.id !== o.id);
  holdPaper(next, o.bbl, "player");   // off the bank's statement — it is your paper now, and still owed
  next.notes!.push({
    id: "N" + (next.nextNoteId = (next.nextNoteId ?? 1) + 1),
    bbl: o.bbl, address: o.address, originator: o.lender,
    obligorId: o.obligorId, obligor: o.obligor,
    face: o.face, ratePct: o.ratePct, maturityM: o.maturityM,
    perf: o.perf, boughtM: next.month, basis: px, collected: 0, mods: 0,
  });
  bumpLenderRel(next, o.lender, 3);   // you took a problem off their book
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `${firmShort(next)} has bought the loan on ${o.address} from ${o.lender} — ${money(o.face)} of face for `
      + `${money(px)}. ${o.obligor} now owes you.`,
  });
  return { s: next, msg: `Bought at ${(100 * o.askPct).toFixed(0)} cents.` };
}

/**
 * BE THE PATIENT LENDER, ONCE.
 *
 * The exact mirror of requestForbearance in workout.ts, from the other chair.
 * Extend them, cut the coupon, take a paydown today. If their balance sheet
 * can carry it you own a performing note at a discount basis, which is the
 * best outcome in the business. If it cannot you have learned they are
 * finished and burned eighteen months of optionality finding out.
 */
export function modifyNote(s: GameState, _parcels: ParcelTable, id: string): { s: GameState; err?: string; msg?: string } {
  const n = s.notes?.find((x) => x.id === id);
  if (!n) return { s, err: "You do not hold that note." };
  if (n.mods >= 1) return { s, err: "Already restructured once; no second extension." };
  if (n.filedM !== undefined) return { s, err: "Foreclosure already filed." };
  const next = clone(s);
  const nn = next.notes!.find((x) => x.id === id)!;
  const r = obligorOf(next, nn.obligorId);
  nn.mods = 1;
  const paydown = Math.round(nn.face * 0.05);
  const canPay = !!r && r.failedM === undefined && r.cash > paydown;
  if (!canPay) {
    next.news.unshift({
      q: next.month, kind: "warn",
      text: `${nn.obligor} could not fund the 5% paydown on ${nn.address}. `
        + `Restructuring failed.`,
    });
    return { s: next, msg: "They could not fund it." };
  }
  r!.cash -= paydown;
  mleg(next, rk(r!), "cash", -paydown, "notePaydown", "player");
  next.cash += paydown; logBooks(next, "sold", paydown);
  nn.face = Math.max(0, nn.face - paydown);
  const row = next.cityLoans?.[nn.bbl];
  if (row && row.obligorId === r!.id) { row.balance = Math.max(0, row.balance - paydown); syncDebt(next, r!); }
  nn.ratePct = +Math.max(1, nn.ratePct - 1.5).toFixed(2);
  nn.maturityM = next.month + Math.round(rrange(next, 24, 36));
  nn.perf = "performing";
  nn.toldM = undefined;
  next.news.unshift({
    q: next.month, kind: "info",
    text: `You extended ${nn.obligor} on ${nn.address} to ${monthLabel(nn.maturityM)} — ${money(paydown)} down, `
      + `rate to ${nn.ratePct.toFixed(2)}%.`,
  });
  return { s: next, msg: "Restructured." };
}

/** File to foreclose. Legal money out, and then you wait. */
export function fileOnNote(s: GameState, parcels: ParcelTable, id: string): { s: GameState; err?: string; msg?: string } {
  const n = s.notes?.find((x) => x.id === id);
  if (!n) return { s, err: "You do not hold that note." };
  if (n.perf === "performing") return { s, err: "Loan is current; cannot foreclose." };
  if (n.filedM !== undefined) return { s, err: "You have already filed." };
  const cost = Math.round(n.face * FILE_COST);
  // Foreclosure counsel is a legal fee on paper you already own, and a note
  // buyer who cannot start the process because the operating account is light
  // this month simply watches the collateral rot. The line pays the retainer;
  // the years on the courthouse calendar and the collect-nothing gap stand.
  const liq = spendable(s, parcels);
  if (liq.total < cost) {
    return {
      s,
      err: `Filing costs ${money(cost)} in legal; available ${money(liq.total)} `
        + `(${money(liq.cash)} cash, ${money(liq.line)} on the line).`,
    };
  }
  const next = clone(s);
  fundAndBook(next, parcels, cost, "ga");
  const nn = next.notes!.find((x) => x.id === id)!;
  nn.filedM = next.month;
  // The process takes what it takes, and then it waits for the county: one
  // sale a year, in July, everything on the courthouse steps together.
  nn.saleM = nextJulyAfter(next.month, Math.round(rrange(next, FILE_MIN_M, FILE_MAX_M)) - 5);
  next.news.unshift({
    q: next.month, kind: "warn",
    text: `Foreclosure filed · ${nn.address} · auction ${monthLabel(nn.saleM)}. `
      + `No interest until then; ${nn.obligor} may reinstate before the sale. `
      + `If outbid at auction, you are repaid and the bidder gets the building.`,
  });
  return { s: next, msg: "Filed." };
}

/** What a note is worth to somebody else today, and who would write the cheque. */
export function noteBid(s: GameState, parcels: ParcelTable, n: Note): { px: number; buyer: string | null } {
  const rec = resolveRec(parcels, s, n.bbl);
  if (!rec) return { px: 0, buyer: null };
  const r = obligorOf(s, n.obligorId);
  // A buyer pays fair less a spread, and only if they have the money. In a
  // crunch there is no bid at all, which is the correct lesson about paper.
  const px = Math.round(n.face * noteFairPct(s, rec, r, n.face, n.perf) * 0.94);
  // The bid is the street's, through the same rule as every desk's paper.
  const buyer = bestPaperBuyer(s, parcels, rec, n, px, paperBuyers(s, parcels, px, n.perf, n.obligorId, rec));
  return { px, buyer: buyer?.name ?? null };
}

export function sellNote(s: GameState, parcels: ParcelTable, id: string): { s: GameState; err?: string; msg?: string } {
  const n = s.notes?.find((x) => x.id === id);
  if (!n) return { s, err: "You do not hold that note." };
  const { px, buyer } = noteBid(s, parcels, n);
  if (!buyer) return { s, err: "No bid for the note this month." };
  const next = clone(s);
  const b = next.rivals!.find((x) => x.name === buyer)!;
  fundCheque(next, parcels, b, px);
  b.cash -= px;
  mleg(next, rk(b), "cash", -px, "notePurchase", "player");
  next.cash += px; logBooks(next, "sold", px);
  // Selling transfers the claim — do not forgive the obligor's debt.
  // Street record follows the paper so the deed does not look clear.
  releasePrivateStreetRecord(next, n, buyer);
  next.notes = next.notes!.filter((x) => x.id !== id);
  const g = px - n.basis;
  next.news.unshift({
    q: next.month, kind: g >= 0 ? "deal" : "warn",
    text: `Note sold · ${n.address} · ${buyer} · ${money(px)} — ${g >= 0 ? "a" : "a"} `
      + `${g >= 0 ? "gain" : "loss"} of ${money(Math.abs(g))} on a ${money(n.basis)} basis.`,
  });
  return { s: next, msg: `Sold at ${money(px)}.` };
}

// -------------------------------------------------------------- your own paper

/**
 * THE DISCOUNTED PAYOFF.
 *
 * The same arithmetic, pointed at you. A desk that would rather have cash than
 * your building will take less than it is owed to make the problem go away —
 * and it will only do that when its own capital is the reason. This converts
 * cash into equity at a discount in exactly the month when nobody has cash,
 * which is the entire lesson of the note desk learned from the wrong end.
 *
 * It is a credit event. It is reported, and the street remembers.
 */
export function payoffQuote(
  s: GameState, parcels: ParcelTable, bbl: string,
): { px: number; bal: number; why: string; open: boolean } | null {
  const h = s.holdings[bbl];
  const w = s.workouts?.[bbl];
  // A junior's file is the mezz holder's: the senior bank has nothing to
  // discount, and this prices the senior.
  if (!h?.loan || !w || w.junior) return null;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return null;
  const lender = loanLender(h.loan);
  const l = lenderByName(s, lender);
  const p = lenderPressure(l);
  const bal = Math.round(h.loan.balance);
  // A COMPETITOR THAT BOUGHT YOUR LOAN will take a profit instead of the
  // building — 35% on what it paid, never more than you owe. It is the cheapest
  // way out of its hands and it is not cheap.
  const held = (s.firmHeldLoans ?? []).find((x) => x.bbl === bbl && x.firmId === h.loan!.holderFirmId);
  if (held) {
    const px = Math.min(bal, Math.round(held.paid * 1.35));
    return {
      px, bal, open: true,
      why: `${lender} paid ${money(held.paid)} for this loan to get the building. It will take ${money(px)} instead — `
        + `a third over what it paid — against ${money(bal)} owed.`,
    };
  }
  const value = ownedHoldingValue(s, parcels, h);
  // What the bank gets if it forecloses instead: the room's best bid today
  // (propmarket forcedSalePrice), not a formula off the cycle.
  const auction = forcedSalePrice(s, parcels, rec, bbl, value);
  const under = auction < bal;
  const open = p > 0.25 || under;
  const px = Math.round(Math.min(bal, Math.max(auction, bal * (0.98 - 0.26 * p)) * (1.04 - 0.10 * p)));
  return {
    px, bal, open,
    why: !open
      ? `${lender} has the capital to wait you out and the loan is inside the value. There is no discount here.`
      : `${lender} would get about ${money(Math.round(auction))} at an auction and it would take them two years. `
        + `They will take ${money(px)} today against ${money(bal)} owed — `
        + `${p > 0.5 ? "they need the capital more than they need your building." : "you are worth more to them as cash than as an asset."}`,
  };
}

export function discountedPayoff(s: GameState, parcels: ParcelTable, bbl: string): { s: GameState; err?: string; msg?: string } {
  const q = payoffQuote(s, parcels, bbl);
  const h = s.holdings[bbl];
  const w = s.workouts?.[bbl];
  if (!q || !h?.loan || !w) return { s, err: "No loan in default there." };
  if (!q.open) return { s, err: q.why };
  // A DPO IS A CURE, NOT A VOLUNTARY PAYDOWN. The rule against funding debt
  // reduction on the revolver is about retiring cheap term paper you were
  // happily servicing; this is a defaulted loan on a building the desk is
  // about to take, retired below par. credit.ts already says a sponsor who can
  // reinstate from the line does not lose the deed, and refusing the same line
  // for the better version of that trade — same deed, less money — was the
  // inconsistency. Everything that makes it dangerous stays: the credit event
  // is still reported, the lender relationship still takes eighteen points,
  // and `markSponsor` still cuts the advance rate afterwards, which can put
  // the very draw that funded it over the line.
  const liq = spendable(s, parcels);
  if (liq.total < q.px) {
    return {
      s,
      err: `Discounted payoff is ${money(q.px)}; available ${money(liq.total)} `
        + `(${money(liq.cash)} cash, ${money(liq.line)} on the line).`,
    };
  }
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const next = clone(s);
  const lender = loanLender(h.loan);
  const discount = q.bal - q.px;
  // PRINCIPAL RETIRED, NOT DEBT SERVICE: the cheque buys the loan out below
  // par, so every dollar of it is principal repaid (logPrincipal, `borrowed`),
  // as on payOff. The discount is the lender's loss and no cash moves for it.
  logPrincipal(next, -fundCashNeed(next, parcels, q.px), bbl);
  const held = (next.firmHeldLoans ?? []).find((x) => x.bbl === bbl);
  if (held) held.payoff = q.px;
  next.holdings[bbl]!.loan = null;
  delete next.workouts![bbl];
  chargeLenderLoss(next, lender, discount, { borrower: "You", id: "player", bbl, cls: "income", how: "discounted payoff" });
  bumpLenderRel(next, lender, -18);
  markSponsor(next, "dpo", rec.address, discount);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Discounted payoff · ${rec.address} · ${lender} took ${money(q.px)}, ${money(discount)} below `
      + `the balance. Expect tighter terms from lenders.`,
  });
  return { s: next, msg: `Paid off at ${(100 * q.px / q.bal).toFixed(0)} cents.` };
}

/**
 * A COMPETITOR BUYS YOUR DEFAULTED LOAN — and wants the building.
 *
 * A bank holding a loan in default has two ways to be rid of it: run the
 * foreclosure itself, or sell the paper to somebody who will. The buyers of
 * defaulted commercial paper are loan-to-own funds: they price the loan off
 * the BUILDING, not the coupon, because the building is what they intend to
 * end up with. So when your loan is in a workout file and the bank has a
 * reason to sell — its own capital is under pressure, or the file has run
 * three months with no cure — a competitor that hunts distress (Distress 80+,
 * Reach 55+) can buy it.
 *
 *   THE PRICE is what the paper is worth to an owner: the building's value
 *   at a distress discount, never more than the balance — 55 to 95 cents.
 *   The bank books the difference as a loss (`chargeLenderLoss`).
 *   THE BUYER funds it like any note: a third of it equity, the rest on its
 *   line, and only if its book can carry it.
 *   AFTER: the loan's holder is that firm. It will not extend or forbear —
 *   it paid to own the building (`workoutMood`). It collects your coupon
 *   while you pay it; if you cure or refinance, it is repaid at par; a
 *   discounted payoff costs you its purchase price plus a profit; and if the
 *   July auction ends at its credit bid, the deed goes onto its book.
 *
 * Each candidate looks once a month on a hashed clock (no RNG stream). One
 * loan per firm per month.
 */
/**
 * WHAT A BANK TAKES FOR YOUR DEFAULTED LOAN: what it would recover itself —
 * the building or the balance, fourteen months out — marked down by how
 * badly it needs the capital (lenderPressure p). A bank under no pressure
 * sells only at or over its own recovery.
 */
export function paperAsk(bal: number, value: number, p: number): number {
  return Math.min(bal, value) * TIME_DISC * (1.06 - 0.20 * p);
}

function sellYourDefaultToACompetitor(s: GameState, parcels: ParcelTable) {
  if (!s.workouts) return;
  // the debt buyers (paperBuyers), with what each has to deploy
  const hunters = paperBuyers(s, parcels, 0, "nonperforming");
  if (!hunters.length) return;
  const used = new Set<string>();
  for (const w of Object.values(s.workouts)) {
    const h = s.holdings[w.bbl];
    // A MEZZ FILE IS NOT THE SENIOR'S PAPER TO SELL: the first mortgage on a
    // junior default is performing, and the bank has no defaulted loan to sell.
    if (w.junior || !h?.loan || h.loan.holder || w.stage === "forbearance") continue;
    const bank = productById(h.loan.product).lender;
    const p = lenderPressure(lenderByName(s, bank));
    if (p < 0.35 && s.month - w.startM < 3) continue;
    const rec = resolveRec(parcels, s, w.bbl);
    if (!rec) continue;
    const bal = Math.round(h.loan.balance);
    const value = ownedHoldingValue(s, parcels, h);
    // THE PRICE IS THE BUYER'S (2026-11-06). A loan-to-own fund pays for the
    // paper what the building is worth to it — its own bid for the deed
    // (propmarket maxPrice, the number it would pay at a sale) — discounted at
    // its own cost of capital over the months until the July auction hands
    // it the deed, because a loan in default pays it nothing meanwhile. Never
    // more than the balance: at par the bank simply sells it whole. This
    // replaced distressPrice x 0.92 held between 55 and 95 cents.
    const view = dealView(s, rec, w.bbl, value);
    if (!view) continue;
    const toJuly = ((6 - (s.month % 12)) + 12) % 12 || 12;
    // WHO BUYS, AND WHETHER THE BANK SELLS (2026-11-10). Each hunter used to
    // look on a 12% hashed coin and the bank took the first number. Every
    // hunter that can fund it now makes its offer; the bank takes the best,
    // and only if it beats the bank's own ask for the paper — the law the
    // offer sheet prices by (noteAskPct): what the bank would recover itself,
    // the building or the balance, fourteen months out, marked down by how
    // badly it needs the capital (lenderPressure).
    let buyer: Rival | undefined; let px = 0;
    const shared = newRoom(rec.bbl);
    for (const r of hunters) {
      if (used.has(r.id) || !boxAdmits(s, parcels, r, rec, view)) continue;
      const lim = firmLimit(s, parcels, r, rec, view, { room: shared });
      if (!lim) continue;
      const { max, uw } = lim;
      const offer = Math.round(Math.min(bal, max / Math.pow(1 + Math.max(0, uw.r), toJuly / 12)));
      if (!(offer > px)) continue;
      if (positionOf(s, parcels, r).deployable >= offer) { buyer = r; px = offer; }
    }
    if (!buyer) continue;
    if (px < paperAsk(bal, value, p)) continue;
    const pct = px / Math.max(1, bal);
    used.add(buyer.id);
    const equity = Math.round(px * 0.34);
    buyer.cash -= equity;
    addToLine(s, buyer, px - equity);
    mleg(s, rk(buyer), "cash", px - equity, "draw", `bank:${buyer.lineBank ?? "?"}`);
    mleg(s, rk(buyer), "cash", -px, "notePurchase", `bank:${bank}`);
    chargeLenderLoss(s, bank, bal - px, { borrower: "You", id: "player", bbl: w.bbl, cls: "income", how: "note sold at a discount" });
    h.loan.holder = buyer.name;
    h.loan.holderFirmId = buyer.id;
    w.lender = buyer.name;
    (s.firmHeldLoans ??= []).push({ bbl: w.bbl, firmId: buyer.id, paid: px, bal, m: s.month });
    s.news.unshift({
      q: s.month, kind: "warn", bbl: w.bbl,
      text: `${bank} has sold your defaulted loan on ${rec.address} to ${buyer.name}, at ${(pct * 100).toFixed(0)} cents. `
        + `Loan-to-own buyer: no extensions; if the July auction `
        + `ends at its credit bid it takes the deed. Cure, refinance, sell or negotiate a discounted payoff.`,
    });
  }
}

/**
 * THE PAPER SETTLES. Once a month, every loan of yours a competitor holds is
 * squared with that competitor's books — the coupon while you pay, par when
 * the loan is paid off by any route (a cure, a refinancing, a sale), the
 * agreed number on a discounted payoff or the auction's net when the room
 * outbids its credit bid, and nothing at all when the deed itself came to it
 * (it took the building instead of the money).
 */
/** The row stays on the record — the borrower still owes it — but it is no desk's paper now. */
function holdPaper(s: GameState, bbl: string, by: string) {
  const x = s.cityLoans?.[bbl];
  if (x) x.heldBy = by;
}

export function tickFirmHeldLoans(s: GameState) {
  if (!s.firmHeldLoans?.length) return;
  for (let i = s.firmHeldLoans.length - 1; i >= 0; i--) {
    const x = s.firmHeldLoans[i];
    const firm = (s.rivals ?? []).find((r) => r.id === x.firmId);
    const loan = s.holdings[x.bbl]?.loan;
    if (loan && loan.holderFirmId === x.firmId) {
      // still theirs: the coupon reaches them only when it was actually paid
      // (the whole payment: the principal it amortises is theirs as much as the coupon)
      if (firm && !(loan.arrearsMs ?? 0)) { firm.cash += Math.round(loan.monthlyPmt ?? 0); mleg(s, rk(firm), "cash", Math.round(loan.monthlyPmt ?? 0), "heldLoanPayment", "player"); }
      x.bal = Math.round(loan.balance);
      continue;
    }
    s.firmHeldLoans.splice(i, 1);
    if (!firm) continue;
    if (firm.bbls.includes(x.bbl)) continue;           // they took the building
    firm.cash += x.payoff ?? x.bal;                    // repaid: par, or the agreed number
    mleg(s, rk(firm), "cash", x.payoff ?? x.bal, "heldLoanRepaid", "player");   // the firm is the lender here: its asset, not its debt
  }
}

/** The firm holding this loan of yours, if a competitor bought it. */
export function firmHoldingYourLoan(s: GameState, bbl: string) {
  const id = s.holdings[bbl]?.loan?.holderFirmId;
  return id ? (s.rivals ?? []).find((r) => r.id === id) : undefined;
}

/**
 * A DESK SELLS YOUR LOAN.
 *
 * Called from tickNotes' sibling in the lender tick. One field changes and the
 * counterparty across the table becomes somebody else — which is the whole
 * point: a bank wants a performing loan, and a fund that bought your paper at
 * seventy cents wants your building.
 */
export function maybeSellYourLoan(s: GameState, parcels: ParcelTable) {
  sellYourDefaultToACompetitor(s, parcels);
  // THE DESK'S CAPITAL DECIDES (2026-11-10), not a 3.5% monthly coin. A desk
  // whose capital has fallen well under target (lenderPressure 0.55 or more,
  // the line this always used) sells performing loans to raise it — the
  // largest first, since that frees the most capital, one a month per desk —
  // to a debt fund that has the capital to take it (no pressure of its own).
  const soldFrom = new Set<string>();
  const book = Object.values(s.holdings).filter((h) => h.loan && !h.loan.holder)
    .sort((a, b) => b.loan!.balance - a.loan!.balance);
  for (const h of book) {
    if (!h.loan || h.loan.holder) continue;
    const from = productById(h.loan.product).lender;
    if (soldFrom.has(from)) continue;
    const l = lenderByName(s, from);
    const p = lenderPressure(l);
    if (p < 0.55) continue;
    const to = (s.lenders ?? []).find((x) => x.kind === "fund" && x.failedM === undefined && x.name !== from && lenderPressure(x) === 0);
    if (!to) continue;
    soldFrom.add(from);
    h.loan.holder = to.name;
    const rec = resolveRec(parcels, s, h.bbl);
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `${from} sold your loan on ${rec?.address ?? h.bbl} to ${to.name}. Same balance and rate; `
        + `new holder unlikely to grant extensions.`,
    });
  }
}
