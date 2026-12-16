// THE PLAYER'S ACTIONS IN RUST, ground leases (actions.ts; engine-rs actions/groundlease.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

const bare = (b) => parcels[b] && parcels[b].class === "land" && !(parcels[b].bldgArea > 0);
const LOTS = bbls.filter(bare).filter((_, i) => i % 23 === 3).slice(0, 12);
const TERMS = [[30], [49], [60, "cpi"], [74], [75], [99], [99, "fmv"], [62, "fmv"], [80, "cpi"]];

// THE GROUND-LEASE STATES: vacant lots of yours, some already offered, ground-leased, under a loan (and a mezz),
// listed, pledged to the facility, folded into another, its land sold under it, under construction
function groundPrep(x) {
  const proto = Object.values(x.holdings ?? {})[0];
  if (!proto) return;
  const loanOf = Object.values(x.holdings).find((h) => h.loan)?.loan;
  LOTS.filter((b) => !x.holdings[b]).slice(0, 8).forEach((b, i) => {
    const h = x.holdings[b] = { ...JSON.parse(JSON.stringify(proto)), bbl: b, tenants: [], loan: null };
    delete h.sale; delete h.mezz; delete h.groundRentOut; delete h.groundLeased; delete h.groundOffer;
    const u = rand();
    if (u < 0.1) h.groundOffer = { years: 99, sinceM: x.month - 1, review: "fixed" };
    else if (u < 0.2 && loanOf) { h.loan = { ...loanOf, balance: Math.round(1e5 + rand() * 1e6) }; if (rand() < 0.5) h.mezz = { ...loanOf, balance: 5e4 }; }
    else if (u < 0.28) h.sale = { ask: 2e6, listedM: x.month - 1, mode: "marketed" };
    else if (u < 0.34) (x.groundLeases ??= {})[b] = { bbl: b, startM: x.month - 2, endM: x.month + 900, rentYr: 1e5, openRentYr: 1e5, stepPct: 12, stepEveryM: 120, lastStepM: x.month - 2, tenant: "x" };
    else if (u < 0.4) h.groundRentOut = { holder: "x", rentYr: 1e5, stepPct: 0.1, startM: x.month - 2, endM: x.month + 900, lastStepM: x.month - 2, price: 1e6 };
    else if (u < 0.46 && i > 0) (x.merged ??= {})[b] = LOTS[0];
    else if (u < 0.52 && x.facility) x.facility.bbls = [...new Set([...x.facility.bbls, b])];
  });
}
const lotsOf = (s) => [...new Set([...LOTS.filter((b) => s.holdings[b]), ...held(s).slice(0, 2), ...OTHER])];
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: groundPrep });

export default {
  // actions.ts: a ground lease's cash flow, whether its improvements revert free, and what a tenant would sign
  groundLeaseExpenseBreakdown: q((_s, [r]) => E.groundLeaseExpenseBreakdown(r), () => [[0], [-5e3], [123456.7], [2.5e6]]),
  groundLeaseFreeReversion: q((_s, [gl]) => E.groundLeaseFreeReversion(gl),
    (s) => [{ startM: 0, endM: 900 }, { startM: 12, endM: 911.99 }, { startM: s.month, endM: s.month + 588 }, { startM: 0, endM: 899.99999 }].map((g) => [g])),
  groundLeaseQuote: q((s, a) => E.groundLeaseQuote(s, parcels, ...a), (s) => lotsOf(s).slice(0, 6).flatMap((b) => TERMS.map((t) => [b, ...t]))),
  // actions.ts offerGroundLease: a lot offered (each term and review), and refused for each thing in the way
  offerGroundLease: {
    ts: (s, a) => E.offerGroundLease(s, parcels, ...a),
    cases: (s) => lotsOf(s).flatMap((b) => [[b, 99], [b, 62, "cpi"], [b, 75, "fmv"], [b, 30]]),
    prep: groundPrep,
  },
};
