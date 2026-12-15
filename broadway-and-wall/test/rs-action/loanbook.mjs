// THE INTERFACE'S READS IN RUST, loanbook.ts: every named loan in town as the bank profile and Markets read it
// (engine-rs actions/loanbook.rs): this module's entries in test/rs-action.mjs's ACTIONS.
import { ACTIONS, E, OTHER, parcels, pick, rand } from "./common.mjs";

// a little of every loan and every status: the player's workouts, arrears, sweeps, mezz, the facility, the line,
// construction; the street's mortgages in workout or on watch, capped floaters, notes sold out of the banks, private
// owners' loans, the firms' lines under stress, their jobs orphaned or repudiated, merchant builders' loans
const prep = (x) => {
  for (const k of ["workoutState", "facilityState", "noteState"]) if (rand() < 0.5) ACTIONS[k](x);
  for (const h of Object.values(x.holdings ?? {})) {
    if (h.loan && rand() < 0.25) h.loan.sweep = true;
    if (h.loan && rand() < 0.2) h.loan.arrearsMs = 1 + Math.floor(2 * rand());
    if (h.loan && rand() < 0.15) h.loan.holder = pick(["Some Fund", ""]);
    if (h.loan && rand() < 0.1) h.loan.ratePct = NaN;
    if (h.loan && rand() < 0.2) h.mezz = { ...h.loan, product: "mezz", balance: 1e6 * rand(), ratePct: 11, arrearsMs: rand() < 0.3 ? 1 : 0, holder: rand() < 0.5 ? "Some Fund" : undefined };
    if (h.mezz && rand() < 0.2) h.loan = null;
  }
  if (x.facility && rand() < 0.3) x.facility.sweep = true;
  if (x.facility && rand() < 0.2) x.facility.arrearsMs = 1;
  if (rand() < 0.4) x.loc.balance = (x.loc.balance ?? 0) + 2e6 * rand();
  for (const c of Object.values(x.cityLoans ?? {})) {
    const u = rand();
    if (u < 0.15) c.status = "workout"; else if (u < 0.3) c.status = "watch";
    if (rand() < 0.1) c.heldBy = "Note Buyer";
    if (rand() < 0.15) { c.spread = 2.5; c.cap = { strike: 6, expiresM: x.month + 12 }; }
    if (rand() < 0.1) c.share = 0.5;
    if (rand() < 0.05) c.obligorId = "gone";
  }
  for (const c of Object.values(x.streetLoans ?? {})) { const u = rand(); if (u < 0.15) c.status = "default"; else if (u < 0.3) c.status = "watch"; if (rand() < 0.1) c.share = 0.5; }
  for (const r of x.rivals ?? []) { if (rand() < 0.3) { r.lineBal = 1e6 + 1e7 * rand(); r.lineBank = pick((x.lenders ?? []).map((l) => l.name)); } if (rand() < 0.3) r.stressMs = pick([1, 3, 5]); }
  for (const j of x.cityJobs ?? []) { const u = rand(); if (u < 0.15) j.orphaned = true; else if (u < 0.3) j.repudiatedM = x.month - 1; }
  // a merchant builder's job (no firm: its loan on the desk from groundbreak) and the player's own frame going up
  for (const j of (x.cityJobs ?? []).slice(0, 2)) if (rand() < 0.5) { delete j.firmId; j.merchant = { basis: 2e7, loan: 1.2e7 * rand(), lender: pick((x.lenders ?? []).map((l) => l.name)), noi: 1.5e6, yld: 0.06, leaseUp: 12, rent0: 50, cap0: 0.055, mix: { office: 1 } }; if (rand() < 0.5) j.builderId = "b1"; }
  if (rand() < 0.5) {
    const b = OTHER[0];
    x.developments = { ...x.developments, [b]: { bbl: b, use: "office", mix: { office: 1 }, sf: 1e5, floors: 6, costTotal: 3e7, hardCost: 2e7, contract: "gmp", contingency: 1e6, contingencyUsed: 0, commitment: 2e7, drawn: 5e6, loanBalance: rand() < 0.2 ? 0 : 5e6 * rand(), interestReserve: 1e6, reserveUsed: 0, equityBudget: 1e7, equitySpent: 1e7, ratePct: 7, startM: x.month - 3, deliverM: x.month + 20, baseMonths: 24, events: 0, ...(rand() < 0.6 ? { lender: pick((x.lenders ?? []).map((l) => l.name)) } : {}) } };
  }
};

export default {
  cityLoanBook: { read: true, noWhy: true, ts: (s) => E.cityLoanBook(s, parcels), cases: () => [[]], prep, copies: 3 },
};
