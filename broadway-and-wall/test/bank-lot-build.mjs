// A lot a builder means to start on, after the owner's lender has taken it back. A contract dies with the owner's title
// and its deposit comes home; a firm that still wants the site buys it from the lender when its three months are up. The firm paid the old owner for a
// deed it had lost, or nobody at all, and the lender's lot stayed up for sale under the building.
//
//   node test/bank-lot-build.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

// each plan whose land is due to close, its lot taken back by a lender the month before
// (a site of several lots has a deposit with each owner, #2027)
const deposits = (p) => (p.contract?.holder ? p.contract.deposit : 0) + (p.contract?.lots ?? []).reduce((a, l) => a + l.deposit, 0);
const WINDOW = 3;
/** You and the site's owner agreed on a sale: its firm closes on it and does not break ground. */
const agreedOn = (bbl, month) => ({ [bbl]: { bbl, openedM: month, sellerName: "", sellerKind: "developer", yourPrice: 1, theirPrice: 1, round: 1, maxRounds: 3, note: "", agreed: true, agreedPrice: 1, deposit: 1, offMarket: true, closeByM: month + 3 } });
let sites = 0, broke = 0, dropped = 0, starts = 0;
let due = 0, twice = 0, noBooks = 0, free = 0, kept = 0, contracts = 0, bought = 0;
let s = E.firstListings(E.newGame(5, parcels), parcels, bbls);
for (let m = 0; m < 130; m++) {
  s = E.advanceMonth(s, parcels, bbls, adjacency);
  // a site its firm has agreed to sell to you by the day it closes on it: it buys, the ground is not broken under your contract, and the scheme waits for it
  const ready = sites < 40 ? (s.cityPlans ?? []).filter((p) => p.decidedM + WINDOW === s.month + 1 && s.rivals.some((r) => r.id === p.firmId && r.failedM == null)) : [];
  if (ready.length) {
    E.checkpoint(s);
    const text = E.heldText();
    for (const p of ready) for (const agreed of [false, true]) {   // (nothing agreed first: only a site it goes on to buy is asked twice)
      const g = JSON.parse(text, reviver);
      g.cityPlans = [{ ...p, decidedM: g.month - WINDOW }];
      if (agreed) g.talks = agreedOn(p.bbl, g.month);
      E.touched(g); E.checkpoint(g);
      const r = E.rs.state_step_held("breakCommittedPlans");
      assert.ok(!String(r).startsWith("error"), r);
      const a = JSON.parse(E.heldText(), reviver), job = (a.cityJobs ?? []).some((j) => j.bbl === p.bbl);
      if (!a.rivals.some((r) => r.id === p.firmId && r.bbls.includes(p.bbl))) break;
      if (!agreed) { if (job) starts++; continue; }
      sites++;
      if (job) broke++;
      if (!(a.cityPlans ?? []).length) dropped++;
    }
    E.checkpoint(s);
  }
  const plans = (s.cityPlans ?? []).filter((p) => p.decidedM + WINDOW === s.month + 1 && !p.redev && p.firmId && !s.rivals.some((r) => r.bbls.includes(p.bbl)));
  if (!plans.length) continue;
  E.checkpoint(s);
  const text = E.heldText();
  for (const p of plans.flatMap((p) => (p.contract ? [p, { ...p, contract: undefined }] : [p]))) {
    if (!p.contract) delete p.contract;
    const g = JSON.parse(text, reviver), bank = g.lenders.find((l) => l.failedM == null), firm = (x) => x.rivals.find((r) => r.id === p.firmId);
    if (firm(g).failedM != null) continue;
    if (g.streetLoans) delete g.streetLoans[p.bbl];
    if (g.streetDeedHolder) delete g.streetDeedHolder[p.bbl];
    // (the lender carries the lot at $2M, over any price here: one sold for more than its book, with no loss to win back, moves nothing)
    g.listings = g.listings.filter((l) => l.bbl !== p.bbl).concat({ bbl: p.bbl, ask: 20000, listedM: g.month, expiresM: g.month + 12, distress: true, receiverFor: bank.name, reason: "receiver", loanBasis: 20000, reoBook: 2e6, reoLoss: 0, reoShare: 1 });
    g.cityPlans = [{ ...p, decidedM: g.month - WINDOW }];
    g.talks = agreedOn(p.bbl, g.month);   // (so what it pays is the lot's price alone, with no building begun the same month)
    const cash = firm(g).cash;
    E.touched(g); E.checkpoint(g);
    const r = E.rs.state_step_held("breakCommittedPlans");
    assert.ok(!String(r).startsWith("error"), r);
    const a = JSON.parse(E.heldText(), reviver), owned = a.rivals.some((q) => q.bbls.includes(p.bbl)), listed = a.listings.some((l) => l.bbl === p.bbl);
    due++;
    if (owned) {
      bought++;
      // what it paid: out of its cash, off its credit line and from its partners in the site, with the old owner's deposit
      // back in hand first. It is all there is of the price it books.
      const f0 = firm(g), f1 = firm(a), home = deposits(p);
      const paid = cash - f1.cash + (f1.revolver ?? 0) - (f0.revolver ?? 0) + (f1.jvs?.[p.bbl]?.lp ?? 0) + home, price = (f1.basis ?? 0) - (f0.basis ?? 0);
      if (!(price > 0) || Math.abs(paid - price) > 3) { free++; if (free <= 5) console.log(`        ${p.bbl} month ${g.month}: booked at ${price}, paid ${paid}`); }
    }
    if (owned && listed) twice++;
    if (owned && a.lenders.find((l) => l.name === bank.name).capital === bank.capital) noBooks++;
    if (deposits(p) > 0) { contracts++; if (!owned && firm(a).cash < cash + deposits(p) - 1) kept++; }
  }
}
// (checked on the sites found along the way)
assert.ok(sites, "a firm holds a site it means to build on");
check(!broke && !dropped, `no firm builds on a site it has agreed to sell you (${broke} of ${sites} do, ${dropped} forget their plan; ${starts} start with nothing agreed)`);
assert.ok(starts, "some of those sites start when nothing is agreed");
assert.ok(due >= 10 && contracts >= 5 && bought >= 2, `closings on a lender's lot (${due}, ${contracts} under contract, ${bought} go ahead)`);
check(!twice, `no lot is both sold and for sale (${twice} of ${due})`);
check(!free, `a firm that takes the lot pays its whole price, in cash, off its line or from partners (${free} of ${bought} do not)`);
check(!noBooks, `the sale is on the lender's books (${noBooks} of ${bought} are not)`);
check(!kept, `the deposit comes back when the seller has lost the lot (${kept} of ${contracts} do not)`);
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
