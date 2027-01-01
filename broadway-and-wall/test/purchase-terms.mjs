// RS_TYPED=<typed build> node test/purchase-terms.mjs
// Exercise the same functions rendered by the two purchase screens against
// real contracts and their closing entries. No mutations of held state.
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { rsEngine } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

const root = fileURLToPath(new URL("../src/", import.meta.url));
const bundle = buildSync({
  stdin: { contents: `
    export * from "@/ui/panels/purchaseTerms";
    export { balancePath } from "@/shared/amortize";
    export { buyQuote } from "@/iface/gen/actions";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
});
const { purchaseOffers, purchaseFunding, balancePath, buyQuote } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

// No installed engine. A placeholder quote must never enable a cash close.
assert.equal(purchaseOffers((id, lev) => buyQuote({}, {}, "1", 565000, id, lev)).select("harbor", 0.6).pending, true);

const q = { principal: 386470, equity: 192149 };
assert.deepEqual(purchaseFunding(q, 8475, 0, 183674, 0),
  { remaining: 183674, total: 578619, short: 0, sponsorDue: 183674, fundShort: 0 });
assert.equal(purchaseFunding(q, 8475, 0, 183673, 0).short, 1);
// The sponsor's posted deposit cannot cover a shortage in the fund.
assert.equal(purchaseFunding(q, 8475, 1, 999999, 192148).fundShort, 1);

const path = balancePath({ balance: 142943, ratePct: 8, amortYears: 25, monthlyPmt: 953,
  originM: 17, ioUntilM: 29, maturityM: 77 }, 17);
assert.equal(path.length, 61);
let expected = 142943;
for (let i = 1; i <= 60; i++) {
  if (i > 12) expected += expected * 0.08 / 12 - 1103;
  assert.ok(Math.abs(path[i] - expected) < 0.00001, 'balance after instalment ' + i);
}

const E = await rsEngine();
let repriced = 0, cash = 0, financed = 0;
for (const [seed, density, plan] of [[1703, "village", 22], [41, "provincial", 22], [1703, "village"], [41, "provincial"]]) {
  Object.assign(process.env, { BW_SEED: String(seed), BW_SIZE: "hamlet", BW_DENSITY: density });
  const city = loadCity(0, E.normalizeParcels, plan);
  const { parcels: P, bbls, adjacency } = city;
  E.reloadTown(P, adjacency);
  // At the guarantor limit, counting both the escrow asset and its cash
  // credit increases proceeds dollar for dollar by the posted amount.
  if (seed === 1703 && plan === 22) {
    // Which deeds are for sale at the opening is the town's business and moves with every change to it, so take the ones
    // the guarantor limit binds and the buyer can pay for. Two at least, or the case is not tested.
    let bound = 0;
    for (const capital of [250000, 300000, 350000, 400000, 450000, 550000, 700000]) {
     const opening = E.firstListings(E.newGame(seed, P, capital, undefined, appWhere(city)), P, bbls);
     for (const { bbl, ask } of opening.listings) {
      if (P[bbl]?.class === "land") continue;
      const signed = E.negotiate(opening, P, bbl, ask, false).s;
      if (!signed.talks?.[bbl]?.agreed) continue;
      const posted = signed.talks[bbl].deposit;
      assert.ok(posted > 0);
      const terms = E.buyQuote(signed, P, bbl, ask, "harbor", 1);
      if (terms.bind !== "guarantor" || terms.equity > capital) continue;
      bound++;
      // the limit, less what the lender holds back for the leases in place (as on a refinance)
      assert.equal(terms.principal, Math.round(capital * terms.haircut));
      // An unsuccessful attempt must restore both cash and escrow for retry.
      const rejected = E.closeDeal(signed, P, bbl, "cash", 1);
      assert.ok(rejected.err);
      assert.equal(rejected.s.cash, capital - posted);
      assert.equal(rejected.s.talks[bbl].deposit, posted);
      const closed = E.closeDeal(rejected.s, P, bbl, "harbor", 1);
      assert.ok(!closed.err, closed.err);
      assert.equal(closed.s.holdings[bbl].loan.balance, terms.principal);
      assert.equal(capital - closed.s.cash, terms.equity);
     }
    }
    assert.ok(bound >= 2, `the guarantor limit bound ${bound} purchases`);
  }
  const g = E.firstListings(E.newGame(seed, P, 10000000, undefined, appWhere(city)), P, bbls);
  let count = 0;
  for (const { bbl, ask } of g.listings) {
    if (ask > g.cash * 0.92 || P[bbl]?.class === "land") continue;
    let { s } = E.negotiate(g, P, bbl, ask, false);
    if (s.talks?.[bbl] && !s.talks[bbl].agreed) s = E.acceptCounter(s, P, bbl).s;
    if (!s.talks?.[bbl]?.agreed) continue;
    const { agreedPrice: price, deposit } = s.talks[bbl];
    const book = purchaseOffers((id, lev) => E.buyQuote(s, P, bbl, price, id, lev));
    for (const id of ["harbor", "cordage", "savings", "harborFloat", "conduit"]) {
      if (!book.quoteOf(id).principal) continue;
      for (const lev of [1, 0.6, 0.04, 0.02]) {
        const deal = book.select(id, lev);
        const { selected, pending, max, annualDs, closeProduct, closeLev } = deal;
        assert.equal(pending, false);
        const result = E.closeDeal(s, P, bbl, closeProduct, closeLev);
        assert.ok(!result.err, result.err);
        const loan = result.s.holdings[bbl].loan;
        const funding = purchaseFunding(selected, deposit, 0, s.cash, 0);
        assert.equal(funding.remaining, s.cash - result.s.cash);
        assert.equal(funding.total, price + E.closingCosts(s, price, 1) + selected.pointsFee + selected.capPremium - selected.deposits);
        if (loan) {
          financed++;
          assert.equal(selected.principal, loan.balance);
          assert.equal(selected.ratePct, loan.ratePct);
          assert.equal(annualDs, loan.monthlyPmt * 12);
          if (max.ratePct !== loan.ratePct) repriced++;
        } else {
          cash++;
          assert.equal(closeProduct, "cash");
          assert.equal(annualDs, 0);
          assert.equal(selected.equity, book.quoteOf("cash").equity);
          assert.equal(selected.pointsFee + selected.capPremium, 0);
        }
      }
    }
    if (++count >= 6) break;
  }
}
assert.ok(repriced && cash && financed, JSON.stringify({ repriced, cash, financed }));
console.log("Purchase terms reconciled", { repriced, cash, financed });
