// THE LENDER CREDIT-BIDS (2026-11-28, playtest wave 2).
//
// A foreclosure room with nobody in it paid the borrower the full mark, while
// a room with one low bid paid the bid: an empty courthouse beat a bidder.
// foreclosureSale read the fair-value rule (NY RPAPL 1371(2)) backwards: that
// rule caps a DEFICIENCY at the debt less the greater of the price and the
// property's fair value; it does not pay the borrower fair value in cash.
// With no third-party bid over its claim the foreclosing creditor bids its
// claim (never more than the debt: a bid above it is cash out of its own
// pocket, and never more than the value: the fair-value rule credits that
// anyway), takes title, and the borrower's surplus exists only above the
// claim. The rivals' foreclosure (rivals.ts) already paid surplus only over a
// third-party bid; the player's paths now run the same function.
//
// 1. Pure, seed 12007 month 1: an empty room clears at min(mark, claim) with
//    no bid; a room with a bid clears at max(bid, min(mark, claim)), a third
//    party's only when it beats the creditor's credit bid; the borrower's
//    surplus is nondecreasing in the bid and nil when no third party beats
//    the claim.
// 2. The creditors' seizure (sim.ts), one building, two notes: a small one,
//    where the room bids over the creditors' claim (a firm buys it, a distress
//    print, the surplus is the borrower's); one over the mark, where the
//    mortgagee's credit bid takes it as REO (no comp, no surplus, the
//    shortfall its loss on non-recourse paper).
// 3. The crossed facility's receiver (facility.ts): the receiver sells until
//    the balance and its costs are covered and releases the rest (a satisfied
//    lien is discharged); an empty room means the lender takes the first deed
//    by credit bid. Non-recourse, short: the lender charges off the shortfall.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const K = (x) => `${x < 0 ? "-" : ""}$${Math.round(Math.abs(x) / 1000)}K`;
const clone = (x) => structuredClone(x);
const rngOf = (s) => JSON.stringify([s.rng, s.streams ?? null]);

const parcels = clone(P0);
let g0 = E.firstListings(E.newGame(12007, parcels, 30_000_000), parcels, bbls);
g0 = E.advanceMonth(g0, parcels, bbls, adjacency);
const stressAll = (g) => { for (const r of E.livingRivals(g)) r.stressMs = 6; };

// ---- 1. the sale, pure -------------------------------------------------------
console.log("\nTHE LENDER CREDIT-BIDS — an empty room clears at the claim, not the mark\n");
{
  const g = clone(g0);
  let empty = null, bid = null;
  for (const b of Object.keys(parcels).sort()) {
    if (bid) break;
    const rec = E.resolveRec(parcels, g, b);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || g.holdings[b]) continue;
    const mark = E.marketAppraisal(g, rec, b, E.initialCondition(rec), parcels);
    if (!(mark > 200_000)) continue;
    // THE COURTHOUSE ROOM (2026-11-30): a foreclosure is sold on the steps,
    // open outcry, the room auction.ts runs for the player's lots
    // (propmarket.ts courthouseBid); `top` is the best firm's limit.
    const top = E.courthouseBid(g, parcels, rec, b, mark, 0);
    if (!empty && !(top.top > 0)) empty = { b, rec, mark };
    if (!bid && top.top > 0 && top.top < mark * 0.98 && top.r) bid = { b, rec, mark, px: top.top, r: top.r };
  }
  // A populated map can attract bids on every lot. Construct the same
  // stressed room used in the paired test and prove it has no bidder.
  const noBids=clone(g);
  stressAll(noBids);
  if(!empty && bid && E.courthouseBid(noBids,parcels,bid.rec,bid.b,bid.mark,0).top===0)
    empty={...bid,stressed:true};
  check(!!empty && !!bid, `found an empty room (${empty?.rec.address}, mark ${K(empty?.mark ?? 0)}) and a room with a bid (${bid?.rec.address}, ${K(bid?.px ?? 0)} on a ${K(bid?.mark ?? 0)} mark)`);
  const r0 = rngOf(g);
  if (empty) {
    const { b, rec, mark } = empty;
    for (const claim of [mark * 0.5, mark * 1.5]) {
      const x = E.foreclosureSale(empty.stressed?noBids:g, parcels, rec, b, mark, claim);
      check(x.px === Math.round(Math.min(mark, claim)) && !x.bid && !x.winner,
        `empty room, claim ${K(claim)}: the creditor takes it by credit bid at ${K(x.px)} = min(mark, claim); no bid, no buyer`);
    }
  }
  if (bid) {
    const { b, rec, mark, px } = bid;
    const surplus = (x, claim) => x.bid ? Math.max(0, x.px - claim) : 0;
    const cases = [["under the bid", px * 0.6], ["between the bid and the mark", (px + mark) / 2], ["over the mark", mark * 1.4]];
    let prev = Infinity;
    for (const [what, claim] of cases) {
      const x = E.foreclosureSale(g, parcels, rec, b, mark, claim);
      // the room's bid with the credit bid as its floor: an English auction
      // clears at the runner-up's limit or the credit bid, whichever is higher
      const credit = Math.min(mark, claim);
      const room = E.courthouseBid(g, parcels, rec, b, mark, credit);
      const beats = room.top > credit;
      const want = Math.round(Math.max(beats ? room.px : 0, credit));
      check(x.px === want && x.bid === beats && (!beats || x.px <= room.top),
        `bid room, claim ${what} (${K(claim)}): clears at ${K(x.px)} = max(bid, min(mark, claim)), ${x.bid ? `the third party's (${x.winner?.name}, limit ${K(room.top)})` : "a credit bid"}`);
      const s = surplus(x, claim);
      check(s >= 0 && (x.bid || s === 0) && s <= prev, `...the borrower's surplus is ${K(s)}${x.bid ? " (over the claim)" : " (nobody beat the claim)"}`);
      prev = s;
      // the same building with nobody in the room: never more than with the bid
      const gE = clone(g); stressAll(gE);
      const y = E.foreclosureSale(gE, parcels, rec, b, mark, claim);
      check(!y.bid && y.px <= x.px && surplus(y, claim) <= s,
        `...and with the room empty it clears at ${K(y.px)} with nil surplus — never above the room with a bid (the old rule paid the mark, ${K(mark)})`);
    }
  }
  check(rngOf(g) === r0, "the sale reads the room and draws nothing");
}

// ---- 2. the creditors' seizure (sim.ts) -------------------------------------
console.log("\nTHE CREDITORS' SEIZURE — a third party only over the claim; otherwise a credit bid\n");
// A let building bought on a note, a hole in the account and the six-month
// clock about to strike. Two notes on the same building:
//  (i)  small: the room bids over what the creditors are owed, so a firm buys
//       it (a distress print) and the surplus over the claim is the borrower's;
//  (ii) over the mark: nobody can outbid the mortgagee's credit bid (a bid is
//       never above the mark), so it takes the deed as REO at the mark — no
//       comp, no surplus, the shortfall its loss on non-recourse paper.
// (The case in between — a claim under the mark and over the room's bid — is
// section 1's and section 3's: on this town at month 1 a building the player
// can buy draws a room bidding its full mark, and putting every firm under
// stress does not empty a room for a month, as a firm's arrears clock resets
// once its account is back over zero.)
/** A basis no sale can show a gain over, at an unchanged mark (an unappraised deed is marked off its basis). */
function noGain(g, h) {
  const mark = E.ownedHoldingValue(g, parcels, h);
  h.costBasis = Math.round(h.costBasis * 3);
  h.yrApprV = Math.round(mark); h.yrApprY = Math.floor(g.month / 12);
  E.touched(g);
}
function buyLet(g, n, product) {
  const got = [];
  const cands = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 4000 && x.l.ask > 400_000 && x.l.ask < 4_000_000)
    .filter((x) => (x.l.roll ?? []).reduce((a, t) => a + t.sf, 0) >= 0.6 * E.useRentableSf(x.rec, x.rec.class))
    .sort((a, b) => b.l.ask - a.l.ask);
  // Rank eligible collateral by the actual room's margin at purchase.
  // Neither trial month has been played when the deed is chosen.
  let best;
  for (const x of cands) {
    if (got.length >= n) break;
    if (product !== "cash" && !((E.buyQuote(g, parcels, x.l.bbl, x.l.ask, product, 1).principal ?? 0) > 0)) continue;
    const r = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, product, false, 1);
    if (r.err || !r.s.holdings[x.l.bbl]) continue;
    if(product!=="cash"){
      // Screen the post-purchase room with the actual owned mark. Listing
      // and occupied marks can differ by millions. The remaining inputs
      // match the low-debt fixture, before either trial month is played.
      const b=x.l.bbl, candidate=clone(r.s), h=candidate.holdings[b];
      noGain(candidate,h); // same tax fixture as run()
      candidate.cash=-150_000;
      const mark=E.ownedHoldingValue(candidate,parcels,h);
      const claim=Math.round(0.2*mark)+150_000;
      const room=E.courthouseBid(candidate,parcels,x.rec,b,mark,claim);
      console.log("eligible collateral",b,"mark",mark,"bid limit",room.top,"minimum claim",claim);
      const margin=room.top-claim;
      if(margin>0 && (!best || margin>best.margin)) best={margin,g:r.s,b};
      continue;
    }
    g = r.s;
    got.push(x.l.bbl);
  }
  if(best) return {g:best.g,got:[best.b]};
  return { g, got };
}
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const bookTot = (s) => { let t = 0; for (const y of s.books ?? []) { for (const k of IN) t += y[k] ?? 0; for (const k of OUT) t -= y[k] ?? 0; } return t; };
const depAll = (s) => Object.values(s.holdings).reduce((a, hh) => a + E.depositsOn(hh), 0);
const conserves = (a, b) => (b.cash - a.cash) - (bookTot(b) - bookTot(a)) - ((b.loc?.balance ?? 0) - (a.loc?.balance ?? 0)) - (depAll(b) - depAll(a));
{
  const { g: gb, got } = buyLet(clone(g0), 1, "harbor");
  check(got.length === 1, `bought a let building on a note (${got[0] ? E.resolveRec(parcels, gb, got[0]).address : "none"})`);
  if (got.length === 1) {
    const bbl = got[0];
    const run = (lienOf) => {
      const g = clone(gb);
      const h = g.holdings[bbl];
      noGain(g, h);   // the sale's own tax is not the subject here
      g.cash = -150_000;
      const mark = E.ownedHoldingValue(g, parcels, h);
      h.loan.balance = h.loan.principal = Math.round(lienOf(mark));
      h.loan.monthlyPmt = Math.round((h.loan.balance * h.loan.ratePct) / 100 / 12);
      h.loan.recourse = false;
      // the line drawn to its limit on THIS note (a smaller note is a bigger line)
      { const lim = E.locLimit(g, parcels); g.loc = { balance: lim, drawnTotal: lim, interestPaid: 0 }; }
      const lender = h.loan.holder ?? E.productById(h.loan.product).lender;
      const deposits = E.depositsOn(h);
      const off0 = E.lenderByName(g, lender)?.chargeOffsTotal ?? 0;
      const control = clone(g); control.insolventMs = 0; control.underwaterMs = 0;
      const seize = clone(g); seize.insolventMs = 5; seize.underwaterMs = 5;
      const c = E.advanceMonth(control, parcels, bbls, adjacency);
      const x = E.advanceMonth(seize, parcels, bbls, adjacency);
      return {
        g, c, x, seize, mark, lien: h.loan.balance, lender, deposits,
        ex: (x.exits ?? []).find((e) => e.bbl === bbl && e.forced),
        li: x.listings.find((l) => l.bbl === bbl),
        comp: (x.comps ?? []).find((cp) => cp.bbl === bbl && cp.m === x.month),
        news: x.news.find((n) => /creditors took/.test(n.text))?.text ?? "",
        off: (E.lenderByName(x, lender)?.chargeOffsTotal ?? 0) - off0,
      };
    };
    // (i) a small note: the room's bid is over the claim
    {
      const r = run((m) => m * 0.2);
      if(!r.comp) console.error("missing distress comp",bbl,r.news,"listing",r.li?.receiverFor,"owner",r.x.rivals.find(x=>x.bbls.includes(bbl))?.id);
      check(!!r.c.holdings[bbl], "control: no seizure, the building is still owned");
      check(!!r.ex && !r.x.holdings[bbl], `(i) the seizure took the deed (${r.ex ? `${K(r.ex.price)} on a ${K(r.mark)} mark, ${K(r.lien)} note` : "not taken"})`);
      if (r.ex) {
        check(!!r.comp && !!r.comp.distress && !r.li,
          `(i) a firm bid over the creditors' claim and bought it: a distress print (${r.comp ? `${r.comp.buyer} at ${K(r.comp.price)}${r.comp.distress ? ", distress" : ""}` : "no comp"}), not listed`);
        check(r.x.cash > r.c.cash, `(i) the surplus over the claim is the borrower's (cash ${K(r.x.cash)} against ${K(r.c.cash)} with no seizure)`);
        check(Math.abs(conserves(r.seize, r.x)) <= 2, `(i) the month conserves cash (residual ${Math.round(conserves(r.seize, r.x))})`);
      }
    }
    // (ii) a note over the mark: the mortgagee's credit bid takes it
    {
      const r = run((m) => m * 1.5);
      check(!!r.ex && !r.x.holdings[bbl], `(ii) the seizure took the deed (${r.ex ? `${K(r.ex.price)} on a ${K(r.mark)} mark, ${K(r.lien)} note` : "not taken"})`);
      if (r.ex) {
        check(!!r.li && r.li.receiverFor === r.lender && r.li.reason === "receiver" && r.li.reoBook === r.ex.price,
          `(ii) by the mortgagee's credit bid: ${r.lender} holds it as REO, booked at its bid (${r.li ? `${K(r.li.reoBook)}, ask ${K(r.li.ask)}` : "not listed"})`);
        check(!!r.li && r.li.loanBasis === Math.min(Math.round(r.li.mark ?? 0), r.lien), `(ii) loan basis is the loan, capped at the mark (${K(r.li?.loanBasis ?? 0)})`);
        check(r.off > 0 && !!r.li && Math.abs((r.li.reoLoss ?? 0) - r.off) <= 2, `(ii) non-recourse: the shortfall is ${r.lender}'s loss (${K(r.off)}), carried on the REO for the sale to true up (${K(r.li?.reoLoss ?? 0)})`);
        check(!r.comp, `(ii) no comp printed: nothing traded at arm's length (${r.comp ? `${r.comp.buyer} at ${K(r.comp.price)}` : "none"})`);
        check(/credit bid/.test(r.news), `(ii) the news says so (${r.news.slice(0, 160)})`);
        const d = r.x.cash - r.c.cash;
        // the deposits held at the month's end: a tenant that left during it took its own back in both worlds
        const left = depAll(r.c);
        check(Math.abs(d + left) <= 2, `(ii) no surplus and no cash from the borrower beyond the deposits that go with the deed (${K(d)}; deposits ${K(-left)})`);
        const inv = E.checkInvariants(r.x, parcels);
        check(inv.length === 0, `(ii) invariants hold${inv.length ? ` — ${inv.slice(0, 2).map((v) => v.code ?? v).join("; ")}` : ""}`);
        check(Math.abs(conserves(r.seize, r.x)) <= 2, `(ii) the month conserves cash (residual ${Math.round(conserves(r.seize, r.x))})`);
      }
    }
  }
}

// ---- 3. the facility's receiver (facility.ts) ------------------------------
console.log("\nTHE FACILITY'S RECEIVER — sells what covers the balance, releases the rest\n");
{
  let { g, got } = buyLet(clone(g0), 3, "cash");
  check(got.length === 3, `bought three let buildings for the pool (${got.length})`);
  if (got.length === 3) {
    const lender = (g.lenders ?? []).find((l) => l.kind === "bank")?.name ?? g.lenders[0].name;
    const marks = got.map((b) => E.ownedHoldingValue(g, parcels, g.holdings[b]));
    const deps = got.map((b) => E.depositsOn(g.holdings[b]));
    const pool = (balance, recourse) => {
      const s = clone(g);
      stressAll(s);   // tickFacility alone: no month passes, so the room stays empty
      s.facility = {
        bbls: [...got], balance, drawn: balance, ratePct: 7, lender, productId: "pool", originM: 0, maturityM: s.month + 60,
        ioUntilM: s.month + 60, amortYears: 30, monthlyPmt: Math.round(balance * 0.07 / 12), minDSCR: 1.25, maxLTV: 0.65,
        recourse, accelM: s.month - 3, accelWhy: "arrears",
      };
      return s;
    };
    const compsOn = (s) => (s.comps ?? []).filter((c) => got.includes(c.bbl)).length;
    // (a) a balance well under the first deed's mark
    {
      const balance = Math.round(marks[0] * 0.4);
      const s = pool(balance, true);
      const cash0 = s.cash, comps0 = compsOn(s);
      E.tickFacility(s, parcels);
      const li = s.listings.find((l) => l.bbl === got[0]);
      const need = Math.ceil(balance / 0.94);
      check(!s.holdings[got[0]] && !!li && li.receiverFor === lender && li.reoBook === need,
        `the first deed is taken by the lender's credit bid for the balance and the receiver's costs (${li ? `book ${K(li.reoBook)} for a ${K(balance)} balance, mark ${K(marks[0])}` : "not listed"})`);
      check(!!s.holdings[got[1]] && !!s.holdings[got[2]], "the other two are released to the borrower: the lien is satisfied");
      check(!s.facility, "the facility is discharged");
      check(Math.abs(s.cash - cash0 + deps[0]) <= 2, `no surplus: cash moves by the deposits that go with the deed and nothing else (${Math.round(s.cash - cash0)}; deposits ${-deps[0]})`);
      check(compsOn(s) === comps0, "no comp printed for a credit bid");
    }
    // (b) non-recourse, the balance over every mark
    {
      const balance = Math.round((marks[0] + marks[1] + marks[2]) * 1.3);
      const s = pool(balance, false);
      const cash0 = s.cash;
      const off0 = E.lenderByName(s, lender).chargeOffsTotal ?? 0;
      E.tickFacility(s, parcels);
      const all = got.every((b) => !s.holdings[b] && s.listings.some((l) => l.bbl === b && l.receiverFor === lender));
      check(all, "all three deeds go to the lender by credit bid at their marks");
      const gross = marks.reduce((a, b) => a + Math.round(b), 0);
      const short = balance - Math.round(gross - Math.round(gross * 0.06));
      const off = (E.lenderByName(s, lender).chargeOffsTotal ?? 0) - off0;
      const logged = (E.lenderByName(s, lender).lossLog ?? []).find((x) => x.id === "player" && x.how === "receiver sale");
      check(Math.abs(off - short) <= 3 && !!logged, `non-recourse: the lender charges off the shortfall (${K(off)} of ${K(short)}; it was booked nowhere before)`);
      const reoLoss = s.listings.filter((l) => got.includes(l.bbl)).reduce((a, l) => a + (l.reoLoss ?? 0), 0);
      check(Math.abs(reoLoss - short) <= 3, `...and its REO listings carry that loss, for settleReoSale to true up (${K(reoLoss)})`);
      check(Math.abs(s.cash - cash0 + deps[0] + deps[1] + deps[2]) <= 2, `...and the borrower pays nothing beyond the deposits that go with the deeds (${Math.round(s.cash - cash0)})`);
    }
  }
}

console.log(bad ? `\n${bad} FAILED` : "\nforeclosure-credit-bid: OK");
process.exit(bad ? 1 : 0);
