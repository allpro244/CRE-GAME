// A firm with a lot under contract to build on, when the owner's lender takes the lot back before the start: the
// contract dies with the owner's title and the deposit comes home; a firm that starts there buys it from the lender.
// The firm paid the old owner for a deed it had lost, and the lender's lot stayed up for sale under the building.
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

// each plan due to start, its lot taken back by a lender the month before
let due = 0, twice = 0, noBooks = 0, kept = 0, contracts = 0, bought = 0;
let s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
for (let m = 0; m < 130; m++) {
  s = E.advanceMonth(s, parcels, bbls, adjacency);
  const plans = (s.cityPlans ?? []).filter((p) => p.breakM === s.month + 1 && !p.assemble?.length && !p.redev && p.firmId && !s.rivals.some((r) => r.bbls.includes(p.bbl)));
  if (!plans.length) continue;
  E.checkpoint(s);
  const text = E.heldText();
  for (const p of plans) {
    const g = JSON.parse(text, reviver), bank = g.lenders.find((l) => l.failedM == null), firm = (x) => x.rivals.find((r) => r.id === p.firmId);
    if (firm(g).failedM != null) continue;
    if (g.streetLoans) delete g.streetLoans[p.bbl];
    if (g.streetDeedHolder) delete g.streetDeedHolder[p.bbl];
    // (the lender carries the lot at $1M, so whatever it sells for moves its books)
    g.listings = g.listings.filter((l) => l.bbl !== p.bbl).concat({ bbl: p.bbl, ask: 20000, listedM: g.month, expiresM: g.month + 12, distress: true, receiverFor: bank.name, reason: "receiver", loanBasis: 20000, reoBook: 1e6, reoLoss: 0, reoShare: 1 });
    g.cityPlans = [{ ...p, breakM: g.month }];
    const cash = firm(g).cash;
    E.touched(g); E.checkpoint(g);
    const r = E.rs.state_step_held("breakCommittedPlans");
    assert.ok(!String(r).startsWith("error"), r);
    const a = JSON.parse(E.heldText(), reviver), owned = a.rivals.some((q) => q.bbls.includes(p.bbl)), listed = a.listings.some((l) => l.bbl === p.bbl);
    due++;
    if (owned) bought++;
    if (owned && listed) twice++;
    if (owned && a.lenders.find((l) => l.name === bank.name).capital === bank.capital) noBooks++;
    if (p.contract?.holder && p.contract.deposit > 0) { contracts++; if (!owned && firm(a).cash < cash + p.contract.deposit - 1) kept++; }
  }
}
assert.ok(due >= 10 && contracts >= 5, `starts on a lender's lot (${due}, ${contracts} under contract)`);
check(!twice, `no lot is both sold and for sale (${twice} of ${due})`);
check(!noBooks, `a lender whose lot is bought is paid for it (${noBooks} of ${bought} are not)`);
check(!kept, `the deposit comes back when the seller has lost the lot (${kept} of ${contracts} do not)`);
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
