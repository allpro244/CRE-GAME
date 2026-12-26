// FIN-05 and FIN-06. Exercise the typed engine's own closes and checkpoints.
import assert from "node:assert/strict";
import { harnessEngine } from "./rs-engine.mjs";
import { loadCity, appWhere } from "./city.mjs";

Object.assign(process.env, { BW_SEED: "1703", BW_SIZE: "hamlet", BW_DENSITY: "village", BW_STREETS: "" });
const E = await harnessEngine();
const city = loadCity(0, E.normalizeParcels, 22); // Original deed and condition
const { parcels: P, bbls: B, adjacency: A } = city;
E.loadTown(P, A);
const initial = E.firstListings(E.newGame(1703, P, 10_000_000, undefined, appWhere(city)), P, B);
function until(g, month) {
  while (g.month < month) g = E.advanceMonth(g, P, B, A);
  return g;
}
function buy(g, bbl, price) {
  const r = E.executePurchase(g, P, bbl, price, "cash", false, 1);
  assert.ok(!r.err, r.err);
  return r.s;
}
const june = E.checkpoint(until(initial, 5));
const dec = until(E.restoreCheckpoint(june), 11);
const prior = dec.books.find(b => b.yr === 0);
assert.equal(prior.noi, 0);
const due = Math.round((prior.interest - prior.ga) / 4);
const checkpoint = E.checkpoint(dec);
const retail = "1000490001";
const baseline = until(E.restoreCheckpoint(checkpoint), 12);
const bought = until(buy(E.restoreCheckpoint(checkpoint), retail, 511_000), 12);

const lot = "1000640001";
const july = until(buy(E.restoreCheckpoint(june), lot, 83_000), 6);
const original = july.holdings[lot].costBasis;
const cash = july.cash;
const capex = july.books[0].capex;
// the shed must be nearly empty and short of top condition to renovate; who rents it at month 5 and how well its owner
// kept it are the town's business and move with every change to it
const emptied = structuredClone(july);
emptied.holdings[lot].tenants = [];
emptied.holdings[lot].condition = "standard";
if (emptied.holdings[lot].occ !== undefined) emptied.holdings[lot].occ = 0;
const said = E.renovationFunding(P[lot], emptied);
const result = E.startRenovation(emptied, P, lot);
assert.ok(!result.err, result.err);
const active = E.restoreCheckpoint(E.checkpoint(E.setAutoLease(result.s, P, lot, true)));
const invoice = cash - active.cash;
// The bill is the work as it was quoted at the month of commitment (engine-rs tests/full_renovation.rs holds the price).
assert.equal(P[lot].class, "industrial");
assert.equal(P[lot].bldgArea, 6588);
assert.ok(said.work > 0 && said.buyout === 0);
assert.equal(invoice, said.work);
assert.equal(active.books[0].capex - capex, invoice);
assert.equal(active.holdings[lot].renovatingUntilM, 6 + said.months);
const completed = until(active, 6 + said.months);
const next = until(E.restoreCheckpoint(E.checkpoint(completed)), 7 + said.months);
const quote = E.saleProceedsToSeller(next, P, next.holdings[lot], 228_000);
assert.deepEqual({
  taxes: [baseline.taxesPaid, bought.taxesPaid],
  basis: [completed.holdings[lot].costBasis, next.holdings[lot].costBasis],
  saleTax: quote.tax,
}, {
  taxes: [due, due],
  basis: [original + invoice, original + invoice],
  saleTax: 0,
});
assert.ok(quote.gain < 0);
assert.equal(next.holdings[lot].renovationInProgress, undefined);
assert.equal(bought.depositInterestYr, bought.books.find(b => b.yr === 1).interest);
assert.equal(bought.pnl.find(b => b.yr === 0).depr, 0);
assert.ok(bought.holdings[retail].deprTaken > 0);
assert.equal(bought.holdings[retail].deprTaken, bought.pnl.find(b => b.yr === 1).depr);
console.log("tax-cutoff passed");
