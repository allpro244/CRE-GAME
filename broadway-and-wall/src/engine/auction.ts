// THE JULY AUCTION.
//
// A completed foreclosure does not hand anybody a building. It produces a
// SALE — and in this county the sale happens once a year, in July, on the
// courthouse steps, everything that finished the process crossing the block
// in one afternoon: the bank's REO, the receiver's leftovers, and your own
// seized collateral when you are the one holding the note.
//
// The rules are the real ones, because the real ones are the interesting ones:
//
//   CREDIT BID   the foreclosing lender bids what it is owed without writing a
//                cheque. Nobody buys a building below the debt unless the
//                lender lets it go — and an impaired lender does exactly that,
//                because cash today beats REO on an examined balance sheet.
//   PAID OFF     a cash bid above the debt does not fight the noteholder; it
//                RETIRES them. Principal, arrears, legal — all of it, in one
//                wire. Holding the mortgage never guaranteed you the keys;
//                it guaranteed you the money or the keys, whichever the room
//                decides. That is the whole reason paper is cheaper than brick.
//   SURPLUS      anything above the debt belongs to the borrower who just lost
//                the building. The law has no interest in punishing them twice.
//   AS-IS        ten per cent down the day you register, the balance at the
//                hammer, no diligence, no financing contingency, no warranty.
//
// WHY THIS IS NOT A CHORE. The docket is published when the calendar lands on
// July and the hammer falls one tick later. One card, once a year, that you
// can read or ignore — passing costs nothing but the bargain, and nothing
// here ever asks for a second click.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { AuctionLot, AuctionResultRow, Exit, GameState, Holding, Rival } from "./types";
import { logBooks, moveDeposit, monthLabel, nextJulyAfter, cloneState, closeDeedLedger, autoLeaseOnClose, mleg, rk } from "./types";
import { rng, rrange } from "./market";
import { bidRound } from "./propmarket";
import { openReoPortfolio } from "./portfoliosale";
import { leaveDeedCond, collateralAsIs, ownedHoldingValue, resolveRec } from "./value";
import { lenderPressure, lenderByName, chargeLenderLoss, lenderConstitution } from "./lenders";
import { markSponsor } from "./sponsor";
import { recordComp } from "./comps";
import { firmShort } from "./firm";
import { genRentRoll, depositsOn, settleDeedPayablesAtExit } from "./leasing";
import { bumpLenderRel, loanLender, noteResolved } from "./debt";
import { saleTaxQuote, transferGroundLeaseOffBook } from "./actions";
import { takeDeed, FILE_COST } from "./notes";
import { clearRivalClaims, forgetDeed, noteLost, markAsset, noteDeployed, noteDeal } from "./rivals";
import { dropDeed, originateRow, syncDebt } from "./rivalDebt";
import { reinstateFundedForeclosures } from "./workout";
import { spendable, fundAndBook } from "./credit";
import { money } from "./money";
import { routeProceeds } from "./vehicles";
import { reoReserve } from "./holderFloor";

const clone = (s: GameState): GameState => cloneState(s);

/**
 * Down the day you register, forfeit if you cannot close. [S: New York
 * foreclosure terms of sale — 10% of the bid by certified check to the referee
 * at the sale, the balance within 30 days (NY courts' Queens and New York County
 * auction rules).]
 */
export const DEPOSIT_PCT = 0.10;
/** Lots on one docket. [K] a size for the screen, not a fact. */
const MAX_LOTS = 8;

/**
 * What a bid actually puts down. On your own note's lot your debt already
 * bids for you — cash is only ever needed for the part ABOVE the debt.
 */
export function depositFor(lot: AuctionLot, amt: number): number {
  const cashPart = lot.kind === "note" ? Math.max(0, amt - lot.debt) : amt;
  return Math.round(cashPart * DEPOSIT_PCT);
}

// ---------------------------------------------------------------- the pipeline

/**
 * THE BANKS RUN THE SAME PROCESS ON THE STREET THAT THEY RUN ON YOU.
 *
 * A desk with a delinquency problem and a borrower six months into a squeeze
 * notices a sale — and then the interesting part happens: most of the firms
 * that recover, reinstate. Measured on the live tree, 23–56% of rival stress
 * episodes end in recovery, and every one of those is now a foreclosure that
 * QUIETLY DIES, which is what most foreclosures do. The docket in July is the
 * residue of the year's failures, not its scares.
 */
export function tickBankForeclosures(s: GameState, parcels: ParcelTable) {
  if (!s.bankFcls) s.bankFcls = [];

  // reinstatements and washouts first
  for (let i = s.bankFcls.length - 1; i >= 0; i--) {
    const f = s.bankFcls[i];
    const r = s.rivals?.find((x) => x.id === f.firmId);
    const rec = resolveRec(parcels, s, f.bbl);
    // the building moved, or the file is stale — it dies without a line
    if (!rec || !r || !r.bbls.includes(f.bbl) || s.holdings[f.bbl]) { s.bankFcls.splice(i, 1); continue; }
    // A DEAD BORROWER DOES NOT REINSTATE — the lot rides to July with the
    // receiver's paperwork instead of the firm's.
    if (r.failedM !== undefined) continue;
    // out of the squeeze: they catch up, the file closes, the docket thins.
    // And a firm STILL in the squeeze protects the building with a date on it
    // first — reinstating one mortgage is cheaper than losing one building,
    // and any borrower with the arrears in hand does exactly that.
    const cure = Math.max(1, Math.round(f.debt * 0.08));
    const canFund = r.cash >= cure;
    // THE BORROWER'S OWN SUM, NOT A DIE (2026-11-10). A firm still in the
    // squeeze used to reinstate on a 9% monthly coin. It now does what a
    // borrower with the arrears in hand does: pays them when the building is
    // worth more than the debt on it — the cure buys back equity it would
    // otherwise lose at the July sale (any surplus at the hammer goes to the
    // borrower, but a sale as-is, with no diligence, rarely leaves one). An
    // underwater building is handed back: paying arrears on a loan larger than
    // the asset throws good money after bad. Its value is the same as-is
    // collateral read the docket and the note desks use.
    const equity = collateralAsIs(rec, s.econ, Math.max(0.15, Math.min(0.95, r.occ ?? 0.6))) - f.debt;
    if (canFund && ((r.stressMs ?? 0) === 0 || equity > cure)) {
      r.cash -= cure;
      mleg(s, rk(r), "cash", -cure, "cure", `bank:${s.cityLoans?.[f.bbl]?.lender ?? "?"}`);
      s.bankFcls.splice(i, 1);
      // Reinstating IS paying the arrears: the row is current again, or the
      // desk would file on the same missed months next tick.
      const row = s.cityLoans?.[f.bbl];
      if (row && row.lender === f.lender && row.obligorId === r.id) row.arrearsMs = 0;
      s.news.unshift({
        q: s.month, kind: "info",
        text: `${r.name} paid $${(cure / 1000).toFixed(0)}K to reinstate at ${rec.address}; ${f.lender} has withdrawn the sale. `
          + `Sale cancelled.`,
      });
    }
  }

  // and a desk out of patience notices a new one — at most one a month citywide
  if (s.bankFcls.length >= 4) return;
  for (const l of s.lenders ?? []) {
    if (l.failedM !== undefined) continue;
    // A DESK FILES ON ITS OWN LOAN, AND ONLY ONE THAT IS NOT BEING PAID. The
    // pool used to be any firm four months into a squeeze, on any of its
    // buildings, for an owed figure drawn as 75-115% of the building's as-is
    // value. It is now this desk's own rows three months in arrears
    // (rivalDebt.markPayments), for what is actually owed on them.
    const rows = Object.values(s.cityLoans ?? {}).filter((x) =>
      x.lender === l.name && !x.heldBy && (x.arrearsMs ?? 0) >= 3
      && !s.holdings[x.bbl] && !s.bankFcls!.some((f) => f.bbl === x.bbl)
      && (s.rivals ?? []).some((r) => r.id === x.obligorId && r.failedM === undefined && r.bbls.includes(x.bbl)));
    if (!rows.length) continue;
    // The longest-unpaid file first (it was a random one of them).
    const row = rows.reduce((a, b) => ((b.arrearsMs ?? 0) > (a.arrearsMs ?? 0) || ((b.arrearsMs ?? 0) === (a.arrearsMs ?? 0) && b.balance > a.balance) ? b : a));
    const r = (s.rivals ?? []).find((x) => x.id === row.obligorId)!;
    const bbl = row.bbl;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land") return;
    if (row.balance < 600_000) return;
    // FORECLOSE, MODIFY OR WAIT: THE DESK'S OWN SUMS (2026-11-11). This was a
    // 9% coin for a desk 3.5% delinquent; filing on every 90-day default set
    // off fire-sale cascades. A real desk works the loan out when that beats
    // the courthouse (the 2009 interagency policy statement on prudent CRE
    // loan workouts; "extend and pretend", 2009-12):
    //   MODIFY when the building's own income still covers an interest-only
    //   coupon — the arrears go on the balance, the term runs on a year, and a
    //   paying loan is worth more than a forced sale. Once per two years.
    //   WAIT when foreclosing would book a loss that takes the desk under its
    //   own capital target: it carries the loan rather than recognise the hole.
    //   FILE otherwise.
    {
      const noi = markAsset(s, r, rec).noi;
      const ioCoupon = row.balance * (row.ratePct / 100);
      const recovery = collateralAsIs(rec, s.econ, Math.max(0.15, Math.min(0.95, r.occ ?? 0.6))) * (1 - FILE_COST);
      const loss = Math.max(0, row.balance - recovery);
      const target = lenderConstitution(l).target;
      const capAfter = l.book > 0 ? (l.capital - loss) / Math.max(1, l.book - row.balance) : 1;
      const lastMod = (row as { modM?: number }).modM;
      if (noi >= ioCoupon && (lastMod === undefined || s.month - lastMod >= 24)) {
        mleg(s, rk(r), "debt", Math.round(row.balance + ioCoupon / 12 * (row.arrearsMs ?? 0)) - row.balance, "interestCapitalised", `bank:${row.lender}`);
        row.balance = Math.round(row.balance + ioCoupon / 12 * (row.arrearsMs ?? 0));
        row.arrearsMs = 0;
        row.maturityM = Math.max(row.maturityM, s.month) + 12;
        (row as { modM?: number }).modM = s.month;
        // The arrears are owed on the note now, and the firm's debt says so
        // (2026-11-18). Left unsynced, the ledger's backstop (ledger.ts
        // tickLedger) read r.debt as short of its rows and PAID THE ROWS DOWN
        // to match — the capitalised interest forgiven with no cash moving
        // (rival-loans: gaps of $98K-$698K a month on four seeds).
        syncDebt(s, r);
        continue;
      }
      if (loss > 0 && capAfter < target) continue;
    }
    const debt = Math.round(row.balance);
    s.bankFcls.push({
      bbl, lender: l.name, firmId: r.id, firm: r.name, debt,
      noticedM: s.month, saleM: nextJulyAfter(s.month, 5),
    });
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${l.name} has noticed a foreclosure sale on ${r.name}'s building at ${rec.address} — `
        + `${money(debt)} owed, down for the ${monthLabel(nextJulyAfter(s.month, 5))} auction. `
        + `${r.name} can reinstate until the sale.`,
    });
    return;
  }
}

// ------------------------------------------------------------------ the docket

function estimate(s: GameState, asIs: number): number {
  // the flyer's number: a drive-by appraisal with no access to the roll
  return Math.round(asIs * rrange(s, 0.92, 1.08) / 10_000) * 10_000;
}

function buildDocket(s: GameState, parcels: ParcelTable) {
  const lots: AuctionLot[] = [];
  const july = s.month;               // we ARE July; the hammer is next tick
  const push = (lot: AuctionLot) => { if (lots.length < MAX_LOTS) lots.push(lot); };

  // 1. Your paper, filed and ripe. Your debt is the credit bid.
  for (const n of s.notes ?? []) {
    if (n.perf !== "nonperforming" || n.filedM === undefined) continue;
    if (n.saleM === undefined || n.saleM > july) continue;
    const rec = resolveRec(parcels, s, n.bbl);
    if (!rec) continue;
    const r = s.rivals?.find((x) => x.id === n.obligorId);
    const occ = r ? Math.max(0.15, Math.min(0.95, r.occ ?? 0.6)) : 0.35;
    const debt = Math.round(n.face + (n.arrears ?? 0) + n.face * FILE_COST);
    push({
      id: `A${july}-${n.bbl}`, bbl: n.bbl, address: n.address, kind: "note",
      debt, holder: firmShort(s), borrowerId: n.obligorId, borrower: n.obligor,
      noteId: n.id, upset: debt,
      est: estimate(s, collateralAsIs(rec, s.econ, occ)),
    });
  }

  // 2. Your own building, if your lender got to the end of the process.
  for (const w of Object.values(s.workouts ?? {})) {
    if (w.stage !== "foreclosure" || w.saleM === undefined || w.saleM > july) continue;
    const h = s.holdings[w.bbl];
    const rec = resolveRec(parcels, s, w.bbl);
    if ((!h?.loan && !(h?.mezz && h.mezz.balance > 0)) || !rec) continue;
    const owed = Math.round(
      (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0) + (w.accrued ?? 0),
    );
    push({
      id: `A${july}-${w.bbl}`, bbl: w.bbl, address: rec.address, kind: "yours",
      debt: owed, holder: w.lender,
      borrower: firmShort(s), upset: owed,
      est: estimate(s, ownedHoldingValue(s, parcels, h)),
    });
  }

  // 3. The street. Banks that ran the process on a rival all year.
  for (const f of s.bankFcls ?? []) {
    if (f.saleM > july) continue;
    const rec = resolveRec(parcels, s, f.bbl);
    const r = s.rivals?.find((x) => x.id === f.firmId);
    if (!rec || !r || !r.bbls.includes(f.bbl)) continue;
    if (s.listings.some((l) => l.bbl === f.bbl)) continue;   // a receiver got there first
    const occ = Math.max(0.15, Math.min(0.95, r.occ ?? 0.6));
    push({
      id: `A${july}-${f.bbl}`, bbl: f.bbl, address: rec.address, kind: "bank",
      debt: f.debt, holder: f.lender, borrowerId: f.firmId, borrower: f.firm,
      upset: f.debt, est: estimate(s, collateralAsIs(rec, s.econ, occ)),
    });
  }

  // 4. The receiver's lots: a dead firm's buildings, up to two a year, sold
  //    for whatever they bring above the referee's floor.
  const dead = (s.rivals ?? []).filter((r) => r.failedM !== undefined && r.bbls.length > 0);
  let rc = 0;
  for (const r of dead) {
    if (rc >= 2) break;
    const cands = r.bbls.filter((b) =>
      !s.holdings[b] && !s.listings.some((l) => l.bbl === b)
      && !lots.some((x) => x.bbl === b) && !(s.notes ?? []).some((n) => n.bbl === b));
    if (!cands.length) continue;
    const bbl = cands[Math.floor(rng(s) * cands.length)];
    const rec = resolveRec(parcels, s, bbl);
    if (!rec || rec.class === "land") continue;
    const asIs = collateralAsIs(rec, s.econ, Math.max(0.15, Math.min(0.95, r.occ ?? 0.5)));
    if (asIs < 400_000) continue;
    const share = Math.min(0.95 * asIs, r.aum ? r.debt * (asIs / Math.max(1, r.aum)) : 0.8 * asIs);
    push({
      id: `A${july}-${bbl}`, bbl, address: rec.address, kind: "receiver",
      debt: Math.round(share), holder: `the receiver for ${r.name}`,
      borrowerId: r.id, borrower: r.name,
      upset: Math.round(asIs * 0.55), est: estimate(s, asIs),
    });
    rc++;
  }

  if (!lots.length) return;
  s.auction = { m: july + 1, lots, deposit: 0 };
  s.news.unshift({
    q: july, kind: "event",
    text: `County foreclosure auction: ${lots.length} lot${lots.length === 1 ? "" : "s"} this month. `
      + `As-is, 10% down, all cash, no warranty. Sale at the end of July.`,
  });
}

// ------------------------------------------------------------------ the hammer

/** The firm in the room takes the deed onto its own book, on its own money. */
function thirdPartyTakes(s: GameState, _parcels: ParcelTable, rec: ParcelRecord, px: number, r: Rival): string {
  {
    const equity = Math.min(r.cash, Math.round(px * 0.35));
    r.cash -= equity;
    mleg(s, rk(r), "cash", -px, "purchase", "x:auction");
    noteDeployed(r, equity);
    r.bbls.push(rec.bbl);
    // Bought on the steps with a desk's money behind it, on the deed.
    const row = originateRow(s, r, rec.bbl, px - equity, Math.max(px, collateralAsIs(rec, s.econ, 0.6)), 0, { klass: rec.class, condition: "worn" });
    mleg(s, rk(r), "cash", px - equity, "draw", `bank:${row?.lender ?? "NONE"}`);
    // WHEN THE DEED ARRIVED, and it arrived today. Without it the hold clock
    // falls back to `r.bornM` and reads a building bought at the courthouse
    // this morning as having been owned since the firm opened — older than
    // anything the firm legitimately holds, so it always won the "oldest
    // holding" contest and went straight back on the tape.
    (r.heldSince ??= {})[rec.bbl] = s.month;
    noteDeal(r, rec.bbl, s.month);
    r.basis = Math.round((r.basis ?? 0) + px);
    return r.name;
  }
}

/** The player takes a lot for cash: worn bones, the roll the borrower left. */
function playerTakes(s: GameState, parcels: ParcelTable, lot: AuctionLot, paid: number, occ: number) {
  const rec = resolveRec(parcels, s, lot.bbl)!;
  const h: Holding = {
    bbl: lot.bbl, boughtM: s.month, costBasis: paid,
    assessed: Math.round(collateralAsIs(rec, s.econ, occ)),
    loan: null, condition: "worn", tenants: [], cfHistory: [],
    ...(s.landmarks?.[lot.bbl] !== undefined ? { landmarked: true } : {}),
    ...(autoLeaseOnClose(s) ? { autoLease: true } : {}),
  };
  genRentRoll(s, rec, h);
  const total = h.tenants.reduce((a, t) => a + t.sf, 0);
  let cur = total, guard = 0;
  while (h.tenants.length && cur > total * occ && guard++ < 200) {
    const gone = h.tenants.splice(Math.floor(rng(s) * h.tenants.length), 1)[0];
    cur -= gone.sf;
    moveDeposit(s, h, -(gone.deposit ?? 0));      // never handed across at a courthouse sale
  }
  if (h.occ !== undefined) h.occ = Math.min(h.occ, occ);
  clearRivalClaims(s, lot.bbl);
  s.holdings[lot.bbl] = h;
  s.listings = s.listings.filter((l) => l.bbl !== lot.bbl);
  delete s.approaches[lot.bbl];
  s.lastTradeM = s.lastTradeM ?? {};
  s.lastTradeM[lot.bbl] = s.month;
  recordComp(s, parcels, rec, paid, firmShort(s), lot.holder, true, "worn");
}

function resolveAuction(s: GameState, parcels: ParcelTable) {
  const a = s.auction!;
  delete s.auction;
  let sold = 0, reo = 0, pulled = 0;

  /**
   * WHAT HAPPENED TO YOUR NUMBER, recorded rather than only narrated.
   *
   * Everything below already decided whether you won, were outbid, were paid
   * off or could not close — and the only place any of it surfaced was the news
   * tape. A player who registered a bid closed the sheet and then had to go
   * reading the ticker to find out whether they owned a building. So each lot
   * the player had a number on writes a row here, the panel shows it once, and
   * `seenM` on the card retires it.
   */
  s.auctionResults = { m: s.month, rows: [] };
  const said = (bbl: string, address: string, outcome: AuctionResultRow["outcome"],
                yourBid: number, price: number, winner?: string, note?: string) => {
    s.auctionResults!.rows.push({ bbl, address, outcome, yourBid, price, winner, note });
  };

  for (const lot of a.lots) {
    const rec = resolveRec(parcels, s, lot.bbl);
    if (!rec) continue;
    const bid = lot.yourBid ?? 0;
    const deposit = bid > 0 ? depositFor(lot, bid) : 0;

    // ---- pulled from the docket: the borrower found the money -------------
    const note = lot.noteId ? (s.notes ?? []).find((n) => n.id === lot.noteId) : undefined;
    const w = lot.kind === "yours" ? s.workouts?.[lot.bbl] : undefined;
    const live =
      lot.kind === "note" ? !!note && note.perf === "nonperforming" && note.filedM !== undefined
      // a mezz-only stack forecloses too (the docket admits it; see above)
      : lot.kind === "yours" ? !!w && w.stage === "foreclosure"
        && (!!s.holdings[lot.bbl]?.loan || (s.holdings[lot.bbl]?.mezz?.balance ?? 0) > 0)
      : lot.kind === "bank" ? (s.bankFcls ?? []).some((f) => f.bbl === lot.bbl) && !s.holdings[lot.bbl]
        && !!s.rivals?.find((r) => r.id === lot.borrowerId)?.bbls.includes(lot.bbl)
      : !s.holdings[lot.bbl] && !!s.rivals?.find((r) => r.id === lot.borrowerId)?.bbls.includes(lot.bbl);
    if (!live) {
      pulled++;
      if (bid > 0) {
        s.cash += deposit; logBooks(s, "sold", deposit); // deposit back
        said(lot.bbl, lot.address, "pulled", bid, 0, undefined,
          `The borrower reinstated before the hammer. Your ${money(deposit)} deposit came back.`);
      }
      s.news.unshift({
        q: s.month, kind: "info",
        text: `Lot at ${lot.address} was pulled on the courthouse steps — borrower reinstated or the case was dropped.`,
      });
      continue;
    }

    // ---- the room, the credit bid, and your number ------------------------
    // THE ROOM IS THE FIRMS WHO REGISTER (2026-11-06). Every named firm that
    // buys distress and can close bids its own number for the building
    // (propmarket bidRound, open outcry: each stays in up to what it can pay).
    // This replaced a room of 0-5 phantom heads drawn off the cycle, each at
    // distressPrice x 84-102%, and a x1.03-1.14 "fever" when four showed up.
    // an impaired holder does not protect its whole debt — cash beats REO
    const holderL = lot.kind === "yours" || lot.kind === "bank" ? lenderByName(s, lot.holder) : undefined;
    const protect = lot.kind === "note" ? lot.debt
      : lot.kind === "receiver" ? lot.upset
      : Math.round(lot.debt * (1 - 0.35 * lenderPressure(holderL)));
    // An English auction: the top firm stays in until the runner-up drops out
    // or the floor (the credit bid) is met, whichever is higher — and it will
    // go on against you up to its own limit, so you take it only at `topV`.
    const floor = lot.kind === "note" ? Math.round(lot.debt * 1.01) : protect;
    // The credit bid is the seller's floor on the steps: a firm that cannot
    // fund its own number stays in only if it can fund the credit bid
    // (propmarket.ts bidRound, owner 2026-11-27) — never at its bank balance.
    const round = bidRound(s, parcels, rec, { bbl: lot.bbl, ask: lot.est, distress: true, open: true, floor });
    const roomFirm = round.bids[0]?.r;
    const topV = round.bids[0]?.bid ?? 0;
    const secondV = round.bids[1]?.bid ?? 0;
    let heads = round.bids.length;
    let room = topV >= floor ? Math.max(secondV, floor) : topV;
    if (!roomFirm) { room = 0; heads = 0; }
    // your bid only counts if you can actually close the balance — and on
    // your own note's lot the cash you owe is only the part above your debt
    const owedAtHammer = lot.kind === "note" ? Math.max(0, bid - lot.debt) : bid;
    let yours = bid;
    // THE SAME PURSE AS REGISTRATION: cash plus the undrawn line. Winning
    // debits the price and month-end draws the line for any gap, so a firm
    // with room on its revolver could always close — and was told it could not.
    if (yours > 0 && spendable(s, parcels).total + deposit < owedAtHammer) {
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `Auction default · ${lot.address}: balance unfunded at the sale. `
          + `${money(deposit)} deposit forfeited.`,
      });
      said(lot.bbl, lot.address, "nocash", bid, 0, undefined,
        `The balance was due at the hammer and the cash was not there. The referee kept your ${money(deposit)} deposit.`);
      yours = 0;
    } else if (yours > 0) {
      s.cash += deposit;               // roll the deposit back in; winners pay in full below
      logBooks(s, "sold", deposit);
    }

    const bestCash = Math.max(room, yours);
    // AT the posted minimum is a sale: "minimum is X — bid that" has to win.
    const youWin = yours > 0 && yours >= topV && yours >= room && bestCash >= protect
      && !(lot.kind === "note");       // your own lot: handled below, credit bid first
    const notePlayerWins = lot.kind === "note" && (yours >= Math.max(topV, lot.debt) || room <= lot.debt);

    // ---- settle, by kind --------------------------------------------------
    if (lot.kind === "note") {
      const n = note!;
      const r = s.rivals?.find((x) => x.id === n.obligorId);
      if (!notePlayerWins) {
        // outbid over your debt: you are PAID OFF, they get the building
        const paid = Math.round(Math.max(room, yours, lot.debt * 1.01));
        s.cash += lot.debt; logBooks(s, "sold", lot.debt);
        const surplus = Math.max(0, paid - lot.debt);
        const buyer = thirdPartyTakes(s, parcels, rec, paid, roomFirm!);
        if (r) {
          r.bbls = r.bbls.filter((b) => b !== n.bbl);
          noteLost(s, r, n.bbl);
          forgetDeed(r, n.bbl, s);
          dropDeed(s, r, n.bbl, "foreclosed");       // the debt went with the deed
          r.cash += surplus;           // the law hands the wiped borrower the rest
          mleg(s, rk(r), "cash", surplus, "foreclosureSurplus", "x:auction");
        }
        s.listings = s.listings.filter((l) => l.bbl !== n.bbl);
        s.lastTradeM = s.lastTradeM ?? {};
        s.lastTradeM[n.bbl] = s.month;
        recordComp(s, parcels, rec, paid, buyer, n.obligor, true, "worn");
        s.notes = s.notes!.filter((x) => x.id !== n.id);
        sold++;
        said(lot.bbl, lot.address, "paidoff", bid, paid, buyer,
          `Over your debt, so you were paid off in full — ${money(lot.debt)} against ${money(n.basis)} in.`);
        s.news.unshift({
          q: s.month, kind: "deal",
          text: `${buyer} took ${lot.address} on the steps at ${money(paid)}, over your debt; note repaid in full: `
            + `${money(lot.debt)} vs ${money(n.basis)} basis.${surplus > 0 ? ` Surplus ${money(surplus)} to ${n.obligor}.` : ``}`,
        });
      } else {
        // the room stopped under your debt — or you overbid to be sure
        const over = Math.max(0, yours - lot.debt);
        if (over > 0 && r) {
          s.cash -= over; logBooks(s, "bought", over);
          r.cash += over;
          mleg(s, rk(r), "cash", over, "foreclosureSurplus", "player");
        }
        said(lot.bbl, lot.address, "won", bid, Math.max(yours, lot.debt), undefined,
          `The room stopped under your debt, so the credit bid took it. You did not buy a building at a discount; you bought a job.`);
        takeDeed(s, parcels, n, "foreclosure");
        s.notes = s.notes!.filter((x) => x.id !== n.id);
        sold++;
      }
      continue;
    }

    if (lot.kind === "yours") {
      const h = s.holdings[lot.bbl]!;
      const seniorBal = h.loan?.balance ?? 0;
      const mezzBal = h.mezz?.balance ?? 0;
      const bal = Math.round(seniorBal + mezzBal + (w?.accrued ?? 0));
      // EACH NOTE'S CLAIM ON THE PROCEEDS. The default interest on the file
      // (w.accrued) is the meter of whichever note was accelerated: the
      // senior's on its own file (debt.ts tickLoan), the junior's on a junior
      // file (serviceMezz), where the first mortgage stays current. A mezz with
      // no senior in front of it claims the lot.
      const seniorClaim = h.loan ? Math.round(seniorBal + (w?.junior ? 0 : (w?.accrued ?? 0))) : 0;
      const mezzClaim = bal - seniorClaim;
      // the lender credit-bids `protect`; the room may or may not clear it
      const gross = room > protect ? room : Math.round(protect);
      const toREO = room <= protect;
      // THE REFEREE IS PAID BEFORE ANYBODY ELSE IS. A sale on the courthouse
      // steps carries the same commission, stamps and legal as a sale across a
      // table — more, if anything — and they come off the hammer price before
      // the mortgage sees a cent. The surplus the law hands the borrower is
      // what is left after all of it, which is why a surplus is so rare.
      const { net } = saleTaxQuote(h, gross, s);
      const shortfall = Math.max(0, bal - net);
      // The law hands the surplus to the owners — a JV partner takes its share.
      const rp = routeProceeds(s, h, Math.max(0, net - bal));
      const surplus = rp.toSponsor + rp.toVehicle;
      if (surplus > 0) { s.cash += surplus; logBooks(s, "sold", surplus, lot.bbl); }
      // THE JUNIOR TAKES THE FIRST LOSS, WHOEVER RAN THE FILE. The net pays the
      // senior's claim first and the junior's after it (the intercreditor
      // agreement's waterfall), so a shortfall is the junior's up to its whole
      // claim and only the rest is the senior's. This charged the senior's
      // claim first, and charged it to the lender on the file: on a senior file
      // the bank ate a hole the mezz behind it was there to absorb, and on a
      // junior file the mezz lender was booked the senior's hole as its own.
      // Each hole goes to its own note's holder — or, where that note carries
      // a guarantee, to the firm: a guarantee follows the note it was given on.
      const mezzHole = Math.min(shortfall, Math.max(0, mezzClaim));
      const seniorHole = shortfall - mezzHole;
      const seniorHolder = h.loan ? loanLender(h.loan) : lot.holder;
      const mezzHolder = h.mezz?.holder ?? "Cordage Debt Partners";
      const youPay = (seniorHole > 0 && h.loan?.recourse ? seniorHole : 0) + (mezzHole > 0 && h.mezz?.recourse ? mezzHole : 0);
      const recourse = youPay > 0;
      if (youPay > 0) { s.cash -= youPay; logBooks(s, "debtSvc", youPay, lot.bbl); }
      if (seniorHole > 0 && !h.loan?.recourse) chargeLenderLoss(s, seniorHolder, seniorHole, { borrower: "You", id: "player", bbl: lot.bbl, cls: "income", how: "auction" });
      if (mezzHole > 0 && !h.mezz?.recourse) chargeLenderLoss(s, mezzHolder, mezzHole, { borrower: "You", id: "player", bbl: lot.bbl, cls: "junior", how: "auction" });
      // THE RECORD (step 9.08b): a foreclosure sale is a default resolved —
      // each note at its claim, and what its holder lost (a guarantee paid is
      // no loss to the desk).
      if (h.loan) s.creditRec = noteResolved(s, s.creditRec, h.loan, seniorClaim, h.loan.recourse ? 0 : seniorHole);
      if (h.mezz && mezzClaim > 0) s.creditRec = noteResolved(s, s.creditRec, h.mezz, mezzClaim, h.mezz.recourse ? 0 : mezzHole);
      // Who ate what, for the result card and the tape.
      const lenderLoss = [
        ...(seniorHole > 0 && !h.loan?.recourse ? [`${seniorHolder} ${money(seniorHole)}`] : []),
        ...(mezzHole > 0 && !h.mezz?.recourse ? [`${mezzHolder} ${money(mezzHole)}${seniorHole > 0 ? " (first loss)" : ""}`] : []),
      ].join(", ");
      // A signed note whose guarantee was not called — the whole hole sat in the
      // other note — is not "non-recourse" paper; say what happened.
      const notCalled = h.loan?.recourse || h.mezz?.recourse ? "Your guarantee was not called (the hole sat in the note you did not sign for)" : "Non-recourse";
      {
        const ex: Exit = {
          bbl: lot.bbl, address: lot.address, boughtM: h.boughtM, soldM: s.month,
          price: gross, basis: h.costBasis, gain: gross - h.costBasis, forced: true,
        };
        settleDeedPayablesAtExit(s, parcels, lot.bbl, h);   // the firm still owes its brokers
        closeDeedLedger(s, ex);
        s.exits.push(ex);
      }
      // A COMPETITOR HOLDING YOUR PAPER takes the deed on its credit bid, onto
      // its own book; if the room outbid it, it is paid what the steps cleared.
      const holderFirm = h.loan?.holderFirmId ? (s.rivals ?? []).find((r) => r.id === h.loan!.holderFirmId && r.failedM === undefined) : undefined;
      if (holderFirm) {
        const held = (s.firmHeldLoans ?? []).find((x) => x.bbl === lot.bbl && x.firmId === holderFirm.id);
        if (toREO) {
          // REO THROUGH ITS OWN PAPER IS AN ACQUISITION, and is counted as
          // one (2026-11-30, reviewed against transferDeed's entity rule).
          // Unlike a merger, title moves: a foreclosure deed is a new
          // conveyance at a new basis (the credit bid), and property taken in
          // foreclosure starts a new holding period [S: 26 U.S.C. §1223 —
          // no tacking for a purchase or a foreclosure acquisition; IRS Pub.
          // 544 (2023), "Foreclosures and repossessions"]. And it is the
          // team's work: buying the note never took a place in its deal log
          // (notes.ts, the note purchases do not call noteDeal), so the deed
          // is the one point this building enters the log — leaving it out
          // would let a firm take buildings through paper with no team at
          // all. The hold clock restarts and the deal counts.
          holderFirm.bbls.push(lot.bbl);
          (holderFirm.heldSince ??= {})[lot.bbl] = s.month;
          noteDeal(holderFirm, lot.bbl, s.month);
          holderFirm.basis = Math.round((holderFirm.basis ?? 0) + (held?.paid ?? gross));
          if (held) held.payoff = 0;
        } else if (held) {
          // the senior's own recovery: its claim off the net, and its guarantee
          held.payoff = Math.min(seniorClaim, net) + (h.loan?.recourse ? seniorHole : 0);
        }
      }
      // Outbid: the firm in the room takes the deed onto its own book.
      const roomBuyer = toREO ? null : thirdPartyTakes(s, parcels, rec, gross, roomFirm!);
      // A CREDIT BID IS NOT A PRICE (2026-11-11). When nobody beats the lender,
      // `gross` is what it was owed, not what anyone paid — recorded as a sale
      // it put the loan on the comps sheet, above what the building was worth,
      // for every appraisal and bid that reads the tape. The lender's resale
      // is the trade the tape sees.
      if (!toREO) recordComp(s, parcels, rec, gross, roomBuyer!, firmShort(s), true, h.condition);
      if (s.groundLeases?.[lot.bbl]) transferGroundLeaseOffBook(s, lot.bbl);
      moveDeposit(s, h, -depositsOn(h));
      s.lastTradeM = s.lastTradeM ?? {};
      s.lastTradeM[lot.bbl] = s.month;
      leaveDeedCond(s, lot.bbl);
      delete s.holdings[lot.bbl];
      delete s.workouts![lot.bbl];
      s.lois = s.lois.filter((l) => l.bbl !== lot.bbl);
      said(lot.bbl, lot.address, "lostyours", 0, gross, toREO ? lot.holder : roomBuyer!,
        shortfall > 0
          ? (recourse ? `You signed for this one — the ${money(youPay)} deficiency came out of your account.${lenderLoss ? ` ${lenderLoss} written off.` : ""}`
                      : `${notCalled}, so the lenders ate the ${money(shortfall)}: ${lenderLoss}.`)
          : `It cleared the debt and ${money(surplus)} came back to you.`);
      markSponsor(s, recourse ? "deficiency" : "seized", lot.address, recourse ? youPay : shortfall);
      bumpLenderRel(s, lot.holder, -20);
      sold++;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${lot.address} crossed the block at ${money(gross)}${toREO ? ` — no bid met ${lot.holder}'s credit bid, so it is their REO now` : ` to ${roomBuyer}`}. `
          + (shortfall > 0
            ? recourse
              ? `Recourse: ${money(youPay)} of the ${money(shortfall)} shortfall charged to you.${lenderLoss ? ` Written off: ${lenderLoss}.` : ""}`
              : `${notCalled}: the ${money(shortfall)} shortfall is written off — ${lenderLoss}.`
            : `Debt cleared; surplus to you ${money(surplus)}.`),
      });
      continue;
    }

    // bank and receiver lots: a rival's building crosses the block
    const r = s.rivals?.find((x) => x.id === lot.borrowerId);
    if (youWin) {
      const paid = Math.max(yours, Math.round(lot.upset));
      // The whole price books at the hammer: the registration deposit was
      // rolled back in above, so this cheque is the deed's entire equity.
      s.cash -= paid; logBooks(s, "bought", paid, lot.bbl);
      const occ = Math.max(0.15, Math.min(0.95, r?.occ ?? 0.4));
      if (r) {
        r.bbls = r.bbls.filter((b) => b !== lot.bbl);
        noteLost(s, r, lot.bbl);
        forgetDeed(r, lot.bbl, s);
        dropDeed(s, r, lot.bbl, "foreclosed");
        r.cash += Math.max(0, paid - lot.debt);
        mleg(s, rk(r), "cash", Math.max(0, paid - lot.debt), "foreclosureSurplus", "x:auction");
      }
      if (lot.kind === "bank") s.bankFcls = (s.bankFcls ?? []).filter((f) => f.bbl !== lot.bbl);
      playerTakes(s, parcels, lot, paid, occ);
      sold++;
      said(lot.bbl, lot.address, "won", bid, paid, undefined,
        `${heads} other head${heads === 1 ? "" : "s"} in the room. It is worn and nobody is coming to fix that but you.`);
      const leased = s.holdings[lot.bbl]!.tenants.reduce((x, t) => x + t.sf, 0);
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `The hammer fell to YOU at ${lot.address} — ${money(paid)}, as-is, ${heads} other bidder${heads === 1 ? "" : "s"}. `
          + `Worn condition, ${rec.bldgArea > 0 ? `${Math.round(100 * leased / Math.max(1, rec.bldgArea))}% leased` : "vacant site"}.`,
      });
      continue;
    }
    if (room > protect && room >= lot.upset) {
      const paid = Math.max(room, Math.min(topV, yours));
      const buyer = thirdPartyTakes(s, parcels, rec, paid, roomFirm!);
      if (bid > 0) said(lot.bbl, lot.address, "outbid", bid, paid, buyer,
        `The room went past you. Your deposit came back.`);
      if (r) {
        r.bbls = r.bbls.filter((b) => b !== lot.bbl);
        noteLost(s, r, lot.bbl);
        forgetDeed(r, lot.bbl, s);
        dropDeed(s, r, lot.bbl, "foreclosed");
        r.cash += Math.max(0, paid - lot.debt);
        mleg(s, rk(r), "cash", Math.max(0, paid - lot.debt), "foreclosureSurplus", "x:auction");
      }
      if (lot.kind === "bank") s.bankFcls = (s.bankFcls ?? []).filter((f) => f.bbl !== lot.bbl);
      s.listings = s.listings.filter((l) => l.bbl !== lot.bbl);
      s.lastTradeM = s.lastTradeM ?? {};
      s.lastTradeM[lot.bbl] = s.month;
      recordComp(s, parcels, rec, paid, buyer, lot.borrower ?? lot.holder, true, "worn");
      sold++;
      s.news.unshift({
        q: s.month, kind: "event",
        text: `${buyer} took ${lot.address} on the steps at ${money(paid)}${paid > lot.debt ? ` — ${money(paid - lot.debt)} over the debt, which goes to ${lot.borrower}` : ``}.`,
      });
    } else {
      // struck to the foreclosing party: REO, and the tape will see it again
      reo++;
      if (lot.kind === "bank") {
        const f = (s.bankFcls ?? []).find((x) => x.bbl === lot.bbl);
        if (f && r) {
          r.bbls = r.bbls.filter((b) => b !== lot.bbl);
          noteLost(s, r, lot.bbl);
          forgetDeed(r, lot.bbl, s);
          // the desk's own paper (deedInLieu reads it the same way): its share
          // of a syndicated row and the default behind it, before the row goes
          const row = s.cityLoans?.[lot.bbl];
          const own = !!row && !row.heldBy && row.lender === lot.holder;
          const held = row?.share ?? 1, loanWhy = row?.whyId;
          const owed = dropDeed(s, r, lot.bbl, "foreclosed");
          s.bankFcls = s.bankFcls!.filter((x) => x.bbl !== lot.bbl);
          const lst = Math.round(lot.est * rrange(s, 0.78, 0.9) / 1000) * 1000;
          // THE DESK BOOKS ITS LOSS AT THE HAMMER (2026-12-04), as every other
          // REO path does (rivals.ts deedInLieu, streetLoans.ts foreclose,
          // dev.ts settleMerchant): the building at its ask, the rest of the
          // loan charged off against the borrower by name, and the sale trued
          // up against that book (lenders.ts settleReoSale). The row left the
          // record through dropDeed with nothing charged anywhere.
          const reoLoss = own ? Math.max(0, owed - lst) : 0;
          if (reoLoss > 0) chargeLenderLoss(s, lot.holder, reoLoss * held, { borrower: r.name, id: r.id, bbl: lot.bbl, cls: rec.class === "land" ? "land" : "income", how: "foreclosure", why: loanWhy });
          // the borrower may have listed it in the month between docket and
          // hammer — the REO desk replaces that ticket, it does not stack one
          s.listings = s.listings.filter((x) => x.bbl !== lot.bbl);
          // ...AND THE TICKET IS THE DESK'S (2026-12-04), as every other REO
          // listing says it is (rivals.ts deedInLieu, streetLoans.ts
          // foreclose, conveyForeclosed): the deed has left the firm and the
          // register never held it, so the listing is the only record of who
          // sells it. Unnamed, a firm that bought it paid an owner nobody
          // holds (rivals.ts sellerKey, streetLoans.ts ownerSells: "x:owner";
          // test/money-audit.mjs, seed 11 month 78, $2.771M), and the
          // register's next read would have handed the desk's building to a
          // private holder (readHolders skips only a receiver's listing).
          s.listings.push({
            bbl: lot.bbl, ask: lst, listedM: s.month,
            expiresM: s.month + Math.round(rrange(s, 8, 14)), distress: true,
            // the desk's floor on the debt it bid in (holderFloor.ts reoReserve)
            reserve: reoReserve(s, rec, lot.bbl, lot.holder, lot.debt, lot.est, lst),
            receiverFor: lot.holder, reason: "receiver",
            ...(own ? { loanBasis: Math.min(lot.est, Math.max(0, owed)), mark: lot.est, reoBook: lst, reoLoss, reoShare: held } : {}),
          });
          s.lastTradeM = s.lastTradeM ?? {};
          s.lastTradeM[lot.bbl] = s.month;
          s.news.unshift({
            q: s.month, kind: "event",
            text: `No bid reached ${lot.holder}'s number on ${lot.address}. It is their REO now, `
              + `listed at ${money(lst)}.`,
          });
        }
      }
      // receiver lots that fail simply stay with the receiver for the drip
      // ...and a bid that did not reach the holder's number is in the results.
      if (yours > 0) said(lot.bbl, lot.address, "outbid", bid, 0, lot.holder,
        `No bid reached ${lot.holder}'s number (${money(protect)}); it stays with them.`);
    }
  }
  // A BANK THAT TOOK MORE THAN ONE BUILDING OFF THE SAME BORROWER DOES NOT WANT
  // ELEVEN CLOSINGS. It wants the relationship off the balance sheet, and the
  // way that is actually done is one ticket for the whole book — put out a
  // little under the market and then cut, quarter after quarter, until somebody
  // takes it. See engine/portfoliosale.ts for the walk.
  {
    const byLender = new Map<string, { bbls: string[]; borrower?: string }>();
    for (const lot of a.lots) {
      if (lot.kind !== "bank") continue;
      const li = s.listings.find((x) => x.bbl === lot.bbl && x.distress);
      if (!li) continue;                        // it did not become REO this month
      const k = lot.holder;
      if (!byLender.has(k)) byLender.set(k, { bbls: [], borrower: lot.borrower });
      byLender.get(k)!.bbls.push(lot.bbl);
    }
    for (const [lender, g] of byLender) {
      if (g.bbls.length < 2) continue;
      openReoPortfolio(s, parcels, lender, g.bbls, g.borrower);
    }
  }
  if (sold + reo + pulled > 1) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: `The July sale is done: ${sold} lot${sold === 1 ? "" : "s"} hammered${reo ? `, ${reo} struck to the lender` : ""}`
        + `${pulled ? `, ${pulled} pulled by reinstatement` : ""}.`,
    });
  }
}

// -------------------------------------------------------------------- the tick

/**
 * THE FIRST DOCKET OF THE CAMPAIGN, in the third July.
 *
 * A foreclosure is the end of a long process — a loan struck, a market turned,
 * arrears run up, a notice filed, a redemption period run out. None of that
 * can have happened to anybody in the first eighteen months of a run, so a
 * docket in the first July is the game showing you distress it has not yet
 * had time to produce. By the third summer the street has had a cycle to get
 * into trouble in, and the lots on the block have a story behind them.
 */
export const FIRST_DOCKET_M = 30;

export function tickAuction(s: GameState, parcels: ParcelTable) {
  tickBankForeclosures(s, parcels);
  // A funded reinstate pulls your building off the docket BEFORE the hammer.
  // The county used to settle first and let the workout desk run after NOI —
  // so a sponsor with the arrears in hand lost the building on the same tick
  // the cure cheque would have cleared.
  reinstateFundedForeclosures(s, parcels);
  // the hammer first — an auction resolved before July's docket is built
  if (s.auction && s.month >= s.auction.m) resolveAuction(s, parcels);
  if (s.month >= FIRST_DOCKET_M && s.month % 12 === 6 && !s.auction) buildDocket(s, parcels);
}

// ------------------------------------------------------------------ the action

/**
 * REGISTER YOUR BIDS — one call, replacing whatever you had down. Ten per
 * cent of each bid leaves your account today; losers get it back at the
 * hammer, winners see it credited, and a winner who cannot close forfeits it.
 */
export function registerAuctionBids(
  s: GameState, parcels: ParcelTable, bids: Record<string, number>,
): { s: GameState; err?: string; msg?: string } {
  if (!s.auction) return { s, err: "No auction scheduled. The county docket is published in July." };
  const next = clone(s);
  const a = next.auction!;
  // hand back whatever was already down
  next.cash += a.deposit; if (a.deposit) logBooks(next, "sold", a.deposit);
  a.deposit = 0;
  for (const lot of a.lots) lot.yourBid = undefined;
  let dep = 0, placed = 0;
  for (const [id, amt] of Object.entries(bids)) {
    const lot = a.lots.find((x) => x.id === id);
    if (!lot || !(amt > 0)) continue;
    if (lot.kind === "yours") {
      return { s, err: `Your own foreclosure; you cannot bid. Cure it or hand back the keys.` };
    }
    if (lot.kind !== "note" && amt < lot.upset) {
      return { s, err: `Minimum bid on ${lot.address} is ${money(lot.upset)}.` };
    }
    lot.yourBid = Math.round(amt);
    dep += depositFor(lot, Math.round(amt));
    placed++;
  }
  // THE SAME INSTRUMENT AS EARNEST MONEY, SO THE SAME PURSE. `strikeDeal` says
  // it out loud — hard money down, credited if you take the deed, gone if you
  // do not — and it funds off cash plus the line. Testing the courthouse
  // deposit against the operating account alone gave one quantity two answers,
  // and it was the stricter of the two on the only path where the SETTLEMENT
  // does not test cash at all: winning a lot debits the full price and lets
  // month-end `coverCashShortfall` draw for it. So the old rule stopped you
  // registering for a sale you could have settled.
  //
  // What is unchanged: ten per cent of every bid is really gone from the
  // account the day you register, the forfeiture on a winner who cannot close
  // still bites, and a firm that registers on the line has spent the room it
  // needs at the hammer.
  const liq = spendable(next, parcels);
  if (dep > liq.total) {
    return {
      s,
      err: `Bid deposits total ${money(dep)}; available ${money(liq.total)} `
        + `(${money(liq.cash)} cash, ${money(liq.line)} on the line).`,
    };
  }
  if (dep) fundAndBook(next, parcels, dep, "bought");
  a.deposit = dep;
  return {
    s: next,
    msg: placed ? `${placed} bid${placed === 1 ? "" : "s"} registered — ${money(dep)} down.` : "Bids withdrawn.",
  };
}
