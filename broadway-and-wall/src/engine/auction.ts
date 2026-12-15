// FORECLOSURE SALES.
//
// A completed foreclosure does not hand anybody a building. It produces a
// SALE, on the file's own date (a July: workout.ts, notes.ts and the banks'
// notices all set `saleM` with nextJulyAfter), and the foreclosing party takes
// the deed on its credit bid: the lender bids what it is owed without writing
// a cheque, and the building goes to its REO desk, which sells it from there
// (the REO listing and, for a book, lenders' package: portfoliosale.ts).
//
// THE COURTHOUSE AUCTION IS GONE (owner, 2026-12-15: "they don't really work
// today"). It was a room of the street's firms bidding against the credit bid
// once a year; a lot the room did not clear went the way every lot now goes.
// What that moved: no deed sells at the hammer to a firm or to you any more,
// so the forced sales at auction discounts are gone and those deeds now sell
// from REO; a dead firm's leftovers stay with its receiver for its drip of
// sales instead of crossing the block; and no file waits a year for a place on
// an eight-lot docket.
//
//   CREDIT BID   the lender takes the deed at what it is owed, less what an
//                impaired desk would rather have in cash (lenderPressure).
//   SURPLUS      anything the sale clears above the debt belongs to the
//                borrower who lost the building.
//   DEFICIENCY   what it does not clear is the lender's loss — or the
//                borrower's, where a guarantee was signed.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Exit, GameState } from "./types";
import { logBooks, moveDeposit, monthLabel, nextJulyAfter, closeDeedLedger, mleg, rk } from "./types";
import { rrange } from "./market";
import { openReoPortfolio } from "./portfoliosale";
import { leaveDeedCond, collateralAsIs, ownedHoldingValue, resolveRec } from "./value";
import { lenderPressure, lenderByName, chargeLenderLoss, lenderConstitution } from "./lenders";
import { markSponsor } from "./sponsor";
import { depositsOn, settleDeedPayablesAtExit } from "./leasing";
import { bumpLenderRel, loanLender, noteResolved } from "./debt";
import { saleTaxQuote, transferGroundLeaseOffBook } from "./actions";
import { takeDeed, FILE_COST } from "./notes";
import { forgetDeed, noteLost, markAsset, noteDeal } from "./rivals";
import { dropDeed, syncDebt } from "./rivalDebt";
import { reinstateFundedForeclosures } from "./workout";
import { money } from "./money";
import { routeProceeds } from "./vehicles";
import { reoReserve } from "./holderFloor";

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
      const lastMod = row.modM;
      if (noi >= ioCoupon && (lastMod === undefined || s.month - lastMod >= 24)) {
        mleg(s, rk(r), "debt", Math.round(row.balance + ioCoupon / 12 * (row.arrearsMs ?? 0)) - row.balance, "interestCapitalised", `bank:${row.lender}`);
        row.balance = Math.round(row.balance + ioCoupon / 12 * (row.arrearsMs ?? 0));
        row.arrearsMs = 0;
        row.maturityM = Math.max(row.maturityM, s.month) + 12;
        row.modM = s.month;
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

/**
 * THE FIRST SALES OF THE CAMPAIGN come in the third summer (the docket's old
 * first July, month 30), and each file's sale settles the month after its
 * July, as the hammer fell the tick after the docket.
 */
export const FIRST_SALE_M = 31;

/** Every file whose July has passed, settled on the foreclosing party's credit bid (exported for the tests). */
export function settleForeclosures(s: GameState, parcels: ParcelTable) {
  const july = s.month - 1;
  let sold = 0;
  // your note on a firm's deed: your credit bid takes it
  for (const n of [...(s.notes ?? [])]) {
    if (n.perf !== "nonperforming" || n.filedM === undefined) continue;
    if (n.saleM === undefined || n.saleM > july) continue;
    if (!resolveRec(parcels, s, n.bbl)) continue;
    takeDeed(s, parcels, n, "foreclosure");
    s.notes = s.notes!.filter((x) => x.id !== n.id);
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `Foreclosure sale · ${n.address}: your credit bid took the deed. You did not buy a building at a discount; you bought a job.`,
    });
    sold++;
  }
  // your building under a workout in foreclosure: the lender's credit bid takes it
  for (const w of Object.values(s.workouts ?? {})) {
    if (w.stage !== "foreclosure" || w.saleM === undefined || w.saleM > july) continue;
    const h = s.holdings[w.bbl];
    const rec = resolveRec(parcels, s, w.bbl);
    if ((!h?.loan && !(h?.mezz && h.mezz.balance > 0)) || !rec) continue;
    yoursToLender(s, parcels, rec, w.bbl, rec.address ?? w.bbl);
    sold++;
  }
  // a firm's building on a lender's notice: the desk's credit bid takes it to REO
  const reo: { lender: string; bbl: string; borrower: string }[] = [];
  for (const f of [...(s.bankFcls ?? [])]) {
    if (f.saleM > july) continue;
    const rec = resolveRec(parcels, s, f.bbl);
    const r = s.rivals?.find((x) => x.id === f.firmId);
    if (!rec || !r || !r.bbls.includes(f.bbl) || s.holdings[f.bbl]) continue;
    // on the tape already (a receiver got there first, or the borrower is selling): the file waits, as the docket did
    if (s.listings.some((l) => l.bbl === f.bbl)) continue;
    const occ = Math.max(0.15, Math.min(0.95, r.occ ?? 0.6));
    const est = estimate(s, collateralAsIs(rec, s.econ, occ));
    r.bbls = r.bbls.filter((b) => b !== f.bbl);
    noteLost(s, r, f.bbl);
    forgetDeed(r, f.bbl, s);
    // the desk's own paper (deedInLieu reads it the same way): its share
    // of a syndicated row and the default behind it, before the row goes
    const row = s.cityLoans?.[f.bbl];
    const own = !!row && !row.heldBy && row.lender === f.lender;
    const held = row?.share ?? 1, loanWhy = row?.whyId;
    const owed = dropDeed(s, r, f.bbl, "foreclosed");
    s.bankFcls = s.bankFcls!.filter((x) => x.bbl !== f.bbl);
    const lst = Math.round(est * rrange(s, 0.78, 0.9) / 1000) * 1000;
    // THE DESK BOOKS ITS LOSS AT THE SALE, as every other REO path does
    // (rivals.ts deedInLieu, streetLoans.ts foreclose, dev.ts settleMerchant):
    // the building at its ask, the rest of the loan charged off against the
    // borrower by name, and the sale trued up against that book (lenders.ts
    // settleReoSale).
    const reoLoss = own ? Math.max(0, owed - lst) : 0;
    if (reoLoss > 0) chargeLenderLoss(s, f.lender, reoLoss * held, { borrower: r.name, id: r.id, bbl: f.bbl, cls: rec.class === "land" ? "land" : "income", how: "foreclosure", why: loanWhy });
    // the borrower's own ticket gives way to the desk's
    s.listings = s.listings.filter((x) => x.bbl !== f.bbl);
    // ...AND THE TICKET IS THE DESK'S: the deed has left the firm and the
    // register never held it, so the listing is the only record of who sells
    // it (rivals.ts sellerKey, streetLoans.ts ownerSells).
    s.listings.push({
      bbl: f.bbl, ask: lst, listedM: s.month,
      expiresM: s.month + Math.round(rrange(s, 8, 14)), distress: true,
      // the desk's floor on the debt it bid in (holderFloor.ts reoReserve)
      reserve: reoReserve(s, rec, f.bbl, f.lender, f.debt, est, lst),
      receiverFor: f.lender, reason: "receiver",
      ...(own ? { loanBasis: Math.min(est, Math.max(0, owed)), mark: est, reoBook: lst, reoLoss, reoShare: held } : {}),
    });
    s.lastTradeM = s.lastTradeM ?? {};
    s.lastTradeM[f.bbl] = s.month;
    s.news.unshift({
      q: s.month, kind: "event",
      text: `${f.lender} took ${r.name}'s building at ${rec.address} on its credit bid. It is their REO now, listed at ${money(lst)}.`,
    });
    reo.push({ lender: f.lender, bbl: f.bbl, borrower: f.firm });
    sold++;
  }
  // A BANK THAT TOOK MORE THAN ONE BUILDING OFF THE SAME BORROWER DOES NOT WANT
  // ELEVEN CLOSINGS. It wants the relationship off the balance sheet, and the
  // way that is actually done is one ticket for the whole book (portfoliosale.ts).
  const byLender = new Map<string, { bbls: string[]; borrower?: string }>();
  for (const x of reo) {
    if (!byLender.has(x.lender)) byLender.set(x.lender, { bbls: [], borrower: x.borrower });
    byLender.get(x.lender)!.bbls.push(x.bbl);
  }
  for (const [lender, g] of byLender) if (g.bbls.length >= 2) openReoPortfolio(s, parcels, lender, g.bbls, g.borrower);
  if (sold > 1) s.news.unshift({ q: s.month, kind: "info", text: `This summer's foreclosure sales are done: ${sold} deed${sold === 1 ? "" : "s"} taken on credit bids.` });
}

/**
 * YOUR BUILDING TO THE LENDER, on its credit bid: what it is owed, less what an
 * impaired desk would rather have in cash. The net (after the sale's costs and
 * tax) pays the senior's claim, then the junior's; the junior takes the first
 * loss; a guarantee follows the note it was given on; a competitor holding your
 * paper takes the deed onto its own book.
 */
function yoursToLender(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string, address: string) {
  const w = s.workouts![bbl];
  const h = s.holdings[bbl]!;
  const seniorBal = h.loan?.balance ?? 0;
  const mezzBal = h.mezz?.balance ?? 0;
  const bal = Math.round(seniorBal + mezzBal + (w?.accrued ?? 0));
  const holder = w.lender;
  const holderL = lenderByName(s, holder);
  const gross = Math.round(Math.round(bal * (1 - 0.35 * lenderPressure(holderL))));
  const seniorClaim = h.loan ? Math.round(seniorBal + (w?.junior ? 0 : (w?.accrued ?? 0))) : 0;
  const mezzClaim = bal - seniorClaim;
  const { net } = saleTaxQuote(h, gross, s);
  const shortfall = Math.max(0, bal - net);
  const rp = routeProceeds(s, h, Math.max(0, net - bal));
  const surplus = rp.toSponsor + rp.toVehicle;
  if (surplus > 0) { s.cash += surplus; logBooks(s, "sold", surplus, bbl); }
  const mezzHole = Math.min(shortfall, Math.max(0, mezzClaim));
  const seniorHole = shortfall - mezzHole;
  const seniorHolder = h.loan ? loanLender(h.loan) : holder;
  const mezzHolder = h.mezz?.holder ?? "Cordage Debt Partners";
  const youPay = (seniorHole > 0 && h.loan?.recourse ? seniorHole : 0) + (mezzHole > 0 && h.mezz?.recourse ? mezzHole : 0);
  const recourse = youPay > 0;
  if (youPay > 0) { s.cash -= youPay; logBooks(s, "debtSvc", youPay, bbl); }
  if (seniorHole > 0 && !h.loan?.recourse) chargeLenderLoss(s, seniorHolder, seniorHole, { borrower: "You", id: "player", bbl, cls: "income", how: "auction" });
  if (mezzHole > 0 && !h.mezz?.recourse) chargeLenderLoss(s, mezzHolder, mezzHole, { borrower: "You", id: "player", bbl, cls: "junior", how: "auction" });
  if (h.loan) s.creditRec = noteResolved(s, s.creditRec, h.loan, seniorClaim, h.loan.recourse ? 0 : seniorHole);
  if (h.mezz && mezzClaim > 0) s.creditRec = noteResolved(s, s.creditRec, h.mezz, mezzClaim, h.mezz.recourse ? 0 : mezzHole);
  const lenderLoss = [
    ...(seniorHole > 0 && !h.loan?.recourse ? [`${seniorHolder} ${money(seniorHole)}`] : []),
    ...(mezzHole > 0 && !h.mezz?.recourse ? [`${mezzHolder} ${money(mezzHole)}${seniorHole > 0 ? " (first loss)" : ""}`] : []),
  ].join(", ");
  const notCalled = h.loan?.recourse || h.mezz?.recourse ? "Your guarantee was not called (the hole sat in the note you did not sign for)" : "Non-recourse";
  {
    const ex: Exit = { bbl, address, boughtM: h.boughtM, soldM: s.month, price: gross, basis: h.costBasis, gain: gross - h.costBasis, forced: true };
    settleDeedPayablesAtExit(s, parcels, bbl, h);   // the firm still owes its brokers
    closeDeedLedger(s, ex);
    s.exits.push(ex);
  }
  // A COMPETITOR HOLDING YOUR PAPER takes the deed on its credit bid, onto its
  // own book: a new conveyance at a new basis, and the team's deal (notes.ts
  // note purchases never entered the deal log) [S: 26 U.S.C. §1223; IRS Pub. 544].
  const holderFirm = h.loan?.holderFirmId ? (s.rivals ?? []).find((r) => r.id === h.loan!.holderFirmId && r.failedM === undefined) : undefined;
  if (holderFirm) {
    const held = (s.firmHeldLoans ?? []).find((x) => x.bbl === bbl && x.firmId === holderFirm.id);
    holderFirm.bbls.push(bbl);
    (holderFirm.heldSince ??= {})[bbl] = s.month;
    noteDeal(holderFirm, bbl, s.month);
    holderFirm.basis = Math.round((holderFirm.basis ?? 0) + (held?.paid ?? gross));
    if (held) held.payoff = 0;
  }
  // THE DESK LISTS ITS REO (2026-12-15). A bank that takes a building on its
  // credit bid owns it and sells it, as every other REO path does (the bank
  // lots above, rivals.ts deedInLieu, streetLoans.ts foreclose). Before the
  // auction went, a lot nobody outbid only left your books: no listing, no
  // desk owning it, and the register's next read handed it to a private
  // holder. The desk carries it at what its bid recovered on its own note
  // (the net, up to its claim: the hole above was charged off already), and
  // its sale trues up against that (lenders.ts settleReoSale). Where a firm
  // holds your paper it took the deed onto its own book instead (above).
  if (!holderFirm) {
    const est = estimate(s, ownedHoldingValue(s, parcels, h));
    const lst = Math.round(est * rrange(s, 0.78, 0.9) / 1000) * 1000;
    const senior = !!h.loan && !w?.junior;
    const claim = senior ? seniorClaim : mezzClaim;
    const recovered = senior ? Math.min(seniorClaim, net) : Math.max(0, net - seniorClaim);
    const hole = senior ? (h.loan?.recourse ? 0 : seniorHole) : (h.mezz?.recourse ? 0 : mezzHole);
    const book = lenderByName(s, holder) ? Math.max(0, Math.min(claim, recovered)) : 0;
    s.listings = s.listings.filter((x) => x.bbl !== bbl);
    s.listings.push({
      bbl, ask: lst, listedM: s.month,
      expiresM: s.month + Math.round(rrange(s, 8, 14)), distress: true,
      reserve: reoReserve(s, rec, bbl, holder, bal, est, lst),
      receiverFor: holder, reason: "receiver",
      ...(book > 0 ? { loanBasis: Math.min(est, claim), mark: est, reoBook: book, reoLoss: hole, reoShare: 1 } : {}),
    });
  }
  // A CREDIT BID IS NOT A PRICE: it is what the lender was owed, not what
  // anyone paid, so it goes on no comps sheet; the lender's resale is the trade.
  if (s.groundLeases?.[bbl]) transferGroundLeaseOffBook(s, bbl);
  moveDeposit(s, h, -depositsOn(h));
  s.lastTradeM = s.lastTradeM ?? {};
  s.lastTradeM[bbl] = s.month;
  leaveDeedCond(s, bbl);
  delete s.holdings[bbl];
  delete s.workouts![bbl];
  s.lois = s.lois.filter((l) => l.bbl !== bbl);
  markSponsor(s, recourse ? "deficiency" : "seized", address, recourse ? youPay : shortfall);
  bumpLenderRel(s, holder, -20);
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${address} went to ${holder} on its credit bid of ${money(gross)}; it is their REO now. `
      + (shortfall > 0
        ? recourse
          ? `Recourse: ${money(youPay)} of the ${money(shortfall)} shortfall charged to you.${lenderLoss ? ` Written off: ${lenderLoss}.` : ""}`
          : `${notCalled}: the ${money(shortfall)} shortfall is written off — ${lenderLoss}.`
        : `Debt cleared; surplus to you ${money(surplus)}.`),
  });
}

// -------------------------------------------------------------------- the tick

export function tickAuction(s: GameState, parcels: ParcelTable) {
  tickBankForeclosures(s, parcels);
  // A funded reinstate pulls your building out of the sale BEFORE it settles.
  reinstateFundedForeclosures(s, parcels);
  if (s.month >= FIRST_SALE_M && s.month % 12 === 7) settleForeclosures(s, parcels);
}
