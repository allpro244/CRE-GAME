// THE PLAYER'S ACTIONS IN RUST, the player's fund vehicle: raising it, calling and distributing its capital, and its
// reads (engine-rs actions/fund.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, E, pick, rand } from "./common.mjs";

export default {
  // the player's fund vehicle (fund.ts): none, a live one (in its investment period or past it, invested or dry,
  // with cash and uncalled commitments, a GP advance), one settled (returned capital or failed), one on the road;
  // the player short of cash for the co-invest, the split set or the old fundPay flag
  fundState: (x) => {
    const u = rand();
    const live = (extra) => ({ mgmtFee: 0.015, raisedM: x.month - Math.floor(30 * rand()), size: 2e7 + 8e7 * rand(), uncalled: 1e7 * rand(), cash: rand() < 0.2 ? 0 : 5e6 * rand(),
      flows: { call: 6e6, purchase: -(rand() < 0.5 ? 1e6 : 6e7) }, deedTagged: 0, deedSettled: 0, deedInvested: 0, called: 6e6 + 2e7 * rand(), distributed: 2e6 * rand(), promotePaid: 0,
      prefAccrued: 5e5 * rand(), investEndM: x.month + (rand() < 0.3 ? -2 : 24), lifeEndM: x.month + 60, pref: 0.08, promote: 0.2, gpCommit: 6e5, ...extra });
    if (u < 0.2) delete x.fund;
    else if (u < 0.7) x.fund = live(rand() < 0.2 ? { deployUnmeasured: true } : rand() < 0.3 ? { gpAdvance: 2e6 * rand() } : {});
    else if (u < 0.85) x.fund = live({ settled: true, ...(rand() < 0.4 ? { failed: true } : {}) });
    else x.fundRaise = { m: x.month - 3, target: 5e7 };
    if (rand() < 0.4) x.fundsRaised = Math.floor(3 * rand());
    if (rand() < 0.3) x.cash = 2e5 * rand(); else if (rand() < 0.3) x.cash = 5e8;
    const v = rand(); if (v < 0.6) x.fundSplit = pick([0, 0.4, 1, 1.7, -0.5]); else if (v < 0.85) { delete x.fundSplit; x.fundPay = rand() < 0.5; }
  },
  raiseFund: { ts: (s) => E.raiseFund(s), cases: () => [[]], prep: (x) => ACTIONS.fundState(x) },
  fundRaiseQuote: { read: true, refused: (r) => !r.ok, ts: (s) => E.fundRaiseQuote(s), cases: () => [[]], prep: (x) => ACTIONS.fundState(x) },
  callFundCapital: { ts: (s, a) => E.callFundCapital(s, ...a), cases: (s) => { const u = s.fund?.uncalled ?? 1e6; return [[0], [-5], [NaN], [1e5], [u / 2], [u], [1e12]]; }, prep: (x) => ACTIONS.fundState(x) },
  distributeFund: { ts: (s, a) => E.distributeFund(s, ...a), cases: (s) => { const c = s.fund?.cash ?? 1e6; return [[0], [-5], [NaN], [1e5], [c / 2], [c], [1e12]]; }, prep: (x) => ACTIONS.fundState(x) },
  fundSplitOf: { read: true, refused: (r) => !(r > 0), ts: (s) => E.fundSplitOf(s), cases: () => [[]], prep: (x) => ACTIONS.fundState(x) },
  // read only: the vehicle's reads the interface imports, on the fund states (`game.fund` passed as the interface does)
  fundAdvanceCap: { read: true, noWhy: true, ts: (s, a) => E.fundAdvanceCap(...a), cases: (s) => (s.fund ? [[s.fund]] : []), prep: (x) => ACTIONS.fundState(x) },
  fundCanBuy: { read: true, noWhy: true, ts: (s) => E.fundCanBuy(s), cases: () => [[]], prep: (x) => ACTIONS.fundState(x) },
  fundDeployment: { read: true, noWhy: true, ts: (s, a) => E.fundDeployment(...a), cases: (s) => (s.fund ? [s.month, s.month + 7, s.fund.investEndM].map((m) => [s.fund, m]) : []), prep: (x) => ACTIONS.fundState(x) },
  fundReserve: { read: true, noWhy: true, ts: (s) => E.fundReserve(s), cases: () => [[]], prep: (x) => { ACTIONS.fundState(x); for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.5) h.fundOwned = true; } },
  gpInterestInFund: { read: true, noWhy: true, ts: (s, a) => E.gpInterestInFund(...a), cases: (s) => [0, 1e6, 2e7, 1e8, NaN].map((v) => [s.fund, v]), prep: (x) => ACTIONS.fundState(x) },
  lpWouldEndPeriod: { read: true, noWhy: true, ts: (s, a) => E.lpWouldEndPeriod(...a), cases: (s) => (s.fund ? [s.month, s.month + 12, s.month + 30].map((m) => [s.fund, m]) : []), prep: (x) => ACTIONS.fundState(x) },
  splitCheques: { read: true, noWhy: true, ts: (s, a) => E.splitCheques(s, ...a), cases: () => [[1e6, 0, 5e6], [1e6, 1, 5e6], [4e6, 0.4, 1e6], [5e7, 1, 0], [2e6, 0.6, 2e6]], prep: (x) => ACTIONS.fundState(x) },
  waterfall: { read: true, noWhy: true, ts: (s, a) => E.waterfall(...a), cases: (s) => (s.fund ? [0, 5e5, 5e6, 5e7, -3].map((v) => [s.fund, v]) : []), prep: (x) => ACTIONS.fundState(x) },
};
