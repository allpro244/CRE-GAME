// THE INTERFACE'S READS IN RUST, lenders.ts: each desk's capital, health, staying power and constitution, deposits and
// the cash split (engine-rs actions/lendersreads.rs): this module's entries in test/rs-action.mjs's ACTIONS.
import { E, pick, rand } from "./common.mjs";

// the desks pressed, failed, conduits in a shut window, deposits priced, the policy rate, a chosen bank
const prep = (x) => {
  for (const l of x.lenders ?? []) {
    const u = rand();
    if (u < 0.25) l.capital *= 0.1 + 0.6 * rand(); else if (u < 0.35) l.capital *= 2;
    if (rand() < 0.2) l.delinquent = pick([0.01, 0.05, 0.08, 0.12]);
    if (rand() < 0.1) { l.failedM = x.month - 3; if (rand() < 0.5) l.reopenM = 24; }
    if (rand() < 0.2) l.appetite = 0.05;
    if (l.dep && rand() < 0.5) l.dep.rate = 2 + 3 * rand();
  }
  if (rand() < 0.3) x.econ.creditIdx = 0.5;
  if (rand() < 0.3 && x.econ.nat) x.econ.nat.creditNat = pick([0.4, 0.8]);
  if (rand() < 0.3 && x.econ.nat) x.econ.nat.policy = pick([0.5, 2, 5]);
  if (rand() < 0.3) x.depositCover = pick([0.5, 2.5]);
  if (rand() < 0.3) x.cash = pick([-1e5, 5e4, 5e7]);
  if (rand() < 0.3 && (x.lenders ?? []).length) x.bankId = pick(x.lenders).id;
};
const r = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep, ...extra });
const each = (s) => (s.lenders ?? []).map((l) => [l]);
const names = (s) => [...(s.lenders ?? []).map((l) => l.name), "Nobody Bank"].map((n) => [n]);

export default {
  capitalRatio: r((s, a) => E.capitalRatio(...a), each),
  cashSplit: r((s) => E.cashSplit(s), () => [[]]),
  depositApy: r((s, a) => E.depositApy(...a), (s) => [[s.econ], [undefined], [{}], ...(s.lenders ?? []).slice(0, 4).map((l) => [s.econ, l])]),
  insuredLimit: r((s) => E.insuredLimit(s), () => [[]]),
  lenderBlurb: r((s, a) => E.lenderBlurb(...a), names),
  lenderByName: r((s, a) => E.lenderByName(s, ...a), names),
  lenderConstitution: r((s, a) => E.lenderConstitution(...a), (s) => [...each(s), [{ name: "Nobody Bank", kind: "bank" }], [{ name: "Nobody Life", kind: "life" }]]),
  lenderHealth: r((s, a) => E.lenderHealth(...a), (s) => (s.lenders ?? []).flatMap((l) => [[l], [l, s.econ]])),
  lenderPressure: r((s, a) => E.lenderPressure(...a), (s) => [...each(s), [undefined]]),
  marketDepositRate: r((s) => E.marketDepositRate(s), () => [[]]),
  // its `why` explains every word; "refused" is a desk not quoting
  stayingPower: r((s, a) => E.stayingPower(s, ...a), each, { refused: (x) => x?.word === "closed" }),
  targetCapital: r((s, a) => E.targetCapital(...a), names),
};
