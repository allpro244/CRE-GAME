// THE PLAYER'S ACTIONS IN RUST, your own market study and two switches (yourStudy.ts, setup.ts, types.ts; engine-rs
// actions/study.rs): read only. The plans are the town's own (dev.ts underwriteDevelopment on its vacant lots), the
// studies each kind the screen can hold: whole, missing a rent, the months or the cap, a vacancy of each kind.
import { bbls, E, parcels, rand } from "./common.mjs";

const LOTS = bbls.filter((b) => parcels[b].class === "land" && parcels[b].lotArea > 4000).filter((_, i) => i % 29 === 2).slice(0, 4);
let PLANS = null;
const plansOf = (s) => {
  if (PLANS) return PLANS;
  PLANS = [];
  for (const b of LOTS) for (const [use, fl] of [["office", 6], ["multifamily", 5], ["retail", 1], ["mixed", 4]]) {
    try { const u = E.underwriteDevelopment(s, parcels, b, use, fl, 0.6); if (u?.plan?.useLines) PLANS.push(JSON.parse(JSON.stringify(u.plan))); } catch { /* a lot the scheme does not fit */ }
  }
  return PLANS;
};
const STUDIES = (plan) => {
  const rent = Object.fromEntries(Object.keys(plan.useLines ?? {}).map((u) => [u, 30 + rand() * 40]));
  const whole = { rent, vac: Object.fromEntries(Object.keys(rent).map((u) => [u, [3, 8, -1][Math.floor(rand() * 3)]])), leaseUpM: 12, cap: 6.25 };
  return [undefined, {}, whole, { ...whole, leaseUpM: 0 }, { ...whole, vac: undefined }, { ...whole, cap: 0 }, { ...whole, rent: {} }, { ...whole, leaseUpM: -1 }];
};
// a game ironman or not, a sandbox, the new-building switch set either way and left unset
function studyPrep(x) {
  x.setup = { ...(x.setup ?? { v: 1, field: "standard", inherit: 0, home: "any" }), sandbox: rand() < 0.3, ...(rand() < 0.5 ? { ironman: true } : {}) };
  const u = rand(); if (u < 0.3) x.autoLeaseNew = true; else if (u < 0.6) x.autoLeaseNew = false; else delete x.autoLeaseNew;
  for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.4) h.autoLease = true;
}
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: studyPrep });

export default {
  usesOf: q((_s, [p]) => E.usesOf(p), (s) => plansOf(s).map((p) => [p])),
  vacOf: q((_s, [g, u]) => E.vacOf(g, u), (s) => plansOf(s).slice(0, 3).flatMap((p) => STUDIES(p).flatMap((g) => ["office", "multifamily", "retail", "industrial"].map((u) => [g, u])))),
  studyMissing: q((_s, [p, g]) => E.studyMissing(p, g), (s) => plansOf(s).flatMap((p) => STUDIES(p).map((g) => [p, g]))),
  yourProForma: q((_s, [p, g]) => E.yourProForma(p, g), (s) => plansOf(s).flatMap((p) => STUDIES(p).map((g) => [p, g]))),
  isIronman: q((s) => E.isIronman(s), () => [[]]),
  autoLeaseOnClose: q((s) => E.autoLeaseOnClose(s), () => [[]]),
};
