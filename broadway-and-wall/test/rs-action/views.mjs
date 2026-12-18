// THE PLAYER'S ACTIONS IN RUST, the books, the fund's views and the tax reads (engine-rs actions/views.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, jvState, parcels, rand, viewState } from "./common.mjs";

/**
 * States for the tax reads: jvState's deeds (depreciation taken, on the market or not), live 1031 exchanges (part
 * replaced, nothing rolled, a gain of nothing), and a nation with no policy rate yet.
 */
function taxState(x) {
  jvState(x);
  x.exchanges = [];
  const n = Math.floor(3 * rand());
  for (let i = 0; i < n; i++) x.exchanges.push({ deferredTax: Math.round(2e6 * rand()), rolledGain: rand() < 0.15 ? 0 : Math.round(8e6 * rand()), minPrice: Math.round(2e7 * rand()), deadlineM: x.month + 4,
    ...(rand() < 0.6 ? { replaced: Math.round(1e7 * rand()) } : {}), ...(rand() < 0.5 ? { rolled: Math.round(6e6 * rand()) } : {}) });
  if (rand() < 0.1 && x.econ.nat) x.econ.nat.policy = NaN;
}

export default {
  buildBalanceSheet: { read: true, noWhy: true, ts: (s) => E.buildBalanceSheet(s, parcels), prep: viewState, cases: () => [[]] },
  balanceSnapshotView: { read: true, noWhy: true, ts: (s, [i]) => s.balanceHistory?.[i] ? E.balanceSnapshotView(s.balanceHistory[i]) : null, prep: viewState, cases: (s) => (s.balanceHistory ?? []).map((_, i) => [i]) },
  booksMonthAsYear: { read: true, noWhy: true, ts: (s, [i]) => E.booksMonthAsYear(s.booksMonthly[i]), prep: viewState, cases: (s) => (s.booksMonthly ?? []).slice(-3).map((_, i, a) => [(s.booksMonthly.length - a.length) + i]) },
  pnlView: { read: true, noWhy: true, ts: (s, [i]) => E.pnlView(s, s.pnl[i]), prep: viewState, cases: (s) => (s.pnl ?? []).map((_, i) => [i]) },
  splitCheques: { read: true, noWhy: true, ts: (s, [eq, sp, can]) => E.splitCheques(s, eq, sp, can), prep: viewState, cases: () => [[5e6, 1, 1e7], [5e6, 0.35, 1e6], [8e7, 0.5, 0], [3e6, 0, 2e6]] },
  fundReserve: { read: true, noWhy: true, ts: (s) => E.fundReserve(s), prep: viewState, cases: () => [[]] },
  fundCanBuy: { read: true, noWhy: true, ts: (s) => E.fundCanBuy(s), prep: viewState, cases: () => [[]] },
  waterfall: { read: true, noWhy: true, ts: (s, [amt]) => s.fund ? E.waterfall(s.fund, amt) : null, prep: viewState, cases: () => [[0], [1e6], [2.5e7], [9e7]] },
  gpInterestInFund: { read: true, noWhy: true, ts: (s, [nav]) => s.fund ? E.gpInterestInFund(s.fund, nav) : null, prep: viewState, cases: () => [[-1], [2e6], [3e7], [1e8]] },
  fundDeployment: { read: true, noWhy: true, ts: (s) => s.fund ? E.fundDeployment(s.fund, s.month) : null, prep: viewState, cases: () => [[]] },
  lpWouldEndPeriod: { read: true, noWhy: true, ts: (s) => s.fund ? E.lpWouldEndPeriod(s.fund, s.month) : null, prep: viewState, cases: () => [[]] },
  // the month asked: the state's, before the fund was raised, and after its investment period
  successorBar: { read: true, noWhy: true, ts: (s, [, m]) => s.fund ? E.successorBar(s.fund, m) : null, prep: viewState,
    cases: (s) => [[null, s.month], [null, s.month - 30], [null, (s.fund?.investEndM ?? s.month) + 1]] },
  fundAdvanceCap: { read: true, noWhy: true, ts: (s) => s.fund ? E.fundAdvanceCap(s.fund) : null, prep: viewState, cases: () => [[]] },
  saleTaxQuote: { read: true, noWhy: true, ts: (s, [b, p]) => s.holdings[b] ? E.saleTaxQuote(s.holdings[b], p, s) : null, prep: taxState,
    cases: (s) => Object.keys(s.holdings ?? {}).slice(0, 3).flatMap((b) => [5e5, 4e6, 3e7].map((p) => [b, p])) },
  exchangeTaxAtRisk: { read: true, noWhy: true, ts: (s, [i]) => E.exchangeTaxAtRisk(s.exchanges[i]), prep: taxState, cases: (s) => (s.exchanges ?? []).map((_, i) => [i]) },
  exchangesTaxAtRisk: { read: true, noWhy: true, ts: (s) => E.exchangesTaxAtRisk(s), prep: taxState, cases: () => [[]] },
  exchangesStillToBuy: { read: true, noWhy: true, ts: (s) => E.exchangesStillToBuy(s), prep: taxState, cases: () => [[]] },
  sweepApy: { read: true, noWhy: true, ts: (s) => E.sweepApy(s.econ), prep: taxState, cases: () => [[]] },
  depositsHeld: { read: true, noWhy: true, ts: (s) => E.depositsHeld(s), prep: taxState, cases: () => [[]] },
  compFlows: { read: true, noWhy: true, ts: (s, a) => E.compFlows(s, ...a), prep: taxState, cases: () => [[], [12], [600]] },
};
