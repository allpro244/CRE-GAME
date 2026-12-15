// THE PLAYER'S ACTIONS IN RUST, a share of a deed sold and bought back (engine-rs actions/jv.rs: jv.ts and
// recap.ts): this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, parcels, pick, rand } from "./common.mjs";

const NOT_HELD = "9999999999";
const held = (s) => Object.keys(s.holdings ?? {});
/** A deed's shapes a stake turns on: a partner in it, a fund's share, ground leased, pledged, in workout, listed, being renovated; the player flush or short. */
function prepDeeds(x) {
  const u = rand();
  if (u < 0.25) x.cash = 5e8; else if (u < 0.45) { x.cash = 1e4; x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 }; }
  for (const h of Object.values(x.holdings ?? {})) {
    const v = rand();
    if (v < 0.25) h.jv = { partner: "Ashgrove Family Office", share: pick([0.25, 0.49]), sinceM: x.month - 6, price: 1e6 };
    else if (v < 0.3) h.groundLeased = true;
    else if (v < 0.35) h.fundShare = 0.3;
    else if (v < 0.4) h.sale = { ask: 1e7, listedM: x.month - 1, mode: "marketed" };
    else if (v < 0.45) h.renovatingUntilM = x.month + 3;
    else if (v < 0.5) x.workouts = { ...(x.workouts ?? {}), [h.bbl]: { bbl: h.bbl, lender: "First Harbor Bank", startM: x.month - 2, stage: "notice", cause: "covenant", cure: 1e5, decideM: x.month + 4, asks: 0, missedMs: 0 } };
    else if (v < 0.55 && h.loan) h.loan.balance = 1e10;
    if (rand() < 0.4) h.deprTaken = h.costBasis * 0.2 * rand();
    if (rand() < 0.3) h.costBasis *= 0.3;
  }
  const hs = Object.values(x.holdings ?? {});
  if (hs[0] && rand() < 0.15) x.facility = { bbls: [hs[0].bbl], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: x.month - 10, maturityM: x.month + 40, ioUntilM: x.month, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
}
/** The player's fund, investing or not, rich or short; deeds emptied to sites, syndicated, co-owned. */
function prepFund(x) {
  prepDeeds(x);
  const called = 2e7 * rand();
  x.fund = { raisedM: x.month - 20, size: 5e7, uncalled: rand() < 0.2 ? 0 : 1e7 * rand(), cash: rand() < 0.3 ? 0 : 5e6 * rand(), called, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: x.month + (rand() < 0.2 ? -1 : 12), lifeEndM: x.month + 60, pref: 0.08, promote: 0.2, gpCommit: 1e6, ...(rand() < 0.1 ? { settled: true } : {}) };
  if (rand() < 0.1) delete x.fund;
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.6) { delete h.jv; delete h.fundShare; delete h.sale; }
    if (rand() < 0.6) h.tenants = [];
    const d0 = Object.values(x.developments ?? {})[0];
    if (d0 && rand() < 0.15) x.developments[h.bbl] = { ...d0, bbl: h.bbl };
  }
  for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.1) x.syndications = { ...(x.syndications ?? {}), [h.bbl]: synOn(x, h.bbl) };
}
/** A syndicate on a deed: investors' capital in, a pref running, a promote above it, a period not yet settled. */
function synOn(x, bbl) {
  const lpCap = 2e6 + 6e6 * rand(), gpCap = lpCap * (rand() < 0.3 ? 2 : 0.25);
  const hurdles = rand() < 0.5 ? [0.09, 0.12, 0.18] : [0.12, 0.15];
  return { bbl, investor: pick(["Friends and family", "Local private investors"]), formedM: x.month - Math.floor(rand() * 40), lpShare: lpCap / (lpCap + gpCap), lpCommit: lpCap * 1.1, lpCalled: lpCap, lpDist: 1e5 * rand(),
    gpIn: gpCap, gpDist: 0, hurdles, promotes: hurdles.length === 3 ? [0, 0.2, 0.3] : [0, 0.1], lpBal: hurdles.map((_, k) => lpCap * (1.05 + 0.1 * k)), gpBal: gpCap * 1.05, lpCap, gpCap,
    pending: (rand() - 0.4) * 2e5, tagged: 0, settled: 0, lpFlows: [x.month - 30, -lpCap], ...(rand() < 0.5 ? { pitchIrr: 0.14 } : {}), ...(rand() < 0.3 ? { amFee: 0.01 } : {}) };
}
/** Syndicates on the deeds, seasoned or not, delivered or not; the investors' band; the player flush or short. */
function prepSyn(x) {
  prepDeeds(x);
  for (const h of Object.values(x.holdings ?? {})) {
    if (rand() < 0.8) x.syndications = { ...(x.syndications ?? {}), [h.bbl]: synOn(x, h.bbl) };
    if (rand() < 0.4) h.deliveredM = x.month - Math.floor(rand() * 30);
    if (rand() < 0.3) { delete h.sale; delete h.renovatingUntilM; }
  }
  x.reputation = { ...(x.reputation ?? { score: 0, rank: 0, of: 0, m: x.month }), band: pick(["Toxic", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"]) };
}
// the stake read off every share the interface offers, and shares it does not
const shares = (s) => [...held(s).flatMap((b) => [[b, 0.25], [b, 0.49], [b, 0.3]]), [NOT_HELD, 0.25]];

export default {
  stakeQuote: { read: true, ts: (s, a) => E.stakeQuote(s, parcels, ...a), cases: shares, prep: prepDeeds, refused: (r) => !r.ok, tag: (r) => r.ok ? "ok" : r.why.slice(0, 30) },
  sellStake: { ts: (s, a) => E.sellStake(s, parcels, ...a), cases: shares, prep: prepDeeds },
  buyoutCost: { read: true, noWhy: true, ts: (s, [b]) => E.buyoutCost(s, parcels, s.holdings[b]), cases: (s) => held(s).map((b) => [b]), prep: prepDeeds },
  buyOutPartner: { ts: (s, a) => E.buyOutPartner(s, parcels, ...a), cases: (s) => [...held(s).map((b) => [b]), [NOT_HELD]], prep: prepDeeds },
  fundTakesSiteShare: { ts: (s, a) => E.fundTakesSiteShare(s, parcels, ...a), cases: (s) => [...held(s).flatMap((b) => [[b, 0.3], [b, 1], [b, 0], [b, 1.5]]), [NOT_HELD, 0.5]], prep: prepFund },
  recapQuote: { read: true, ts: (s, [b]) => E.recapQuote(s, parcels, b), cases: (s) => [...held(s).map((b) => [b]), [NOT_HELD]], prep: prepSyn, refused: (r) => !r.ok, tag: (r) => r.ok ? "ok" : r.why.slice(0, 30) },
  recapBuyout: { ts: (s, a) => E.recapBuyout(s, parcels, ...a), cases: (s) => [...held(s).map((b) => [b]), [NOT_HELD]], prep: prepSyn },
};
