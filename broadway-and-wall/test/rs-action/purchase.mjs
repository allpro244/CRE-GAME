// THE PLAYER'S ACTIONS IN RUST, your purchase (actions.ts executePurchase; engine-rs actions/purchase.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, bbls, held, parcels, pick, rand } from "./common.mjs";

/**
 * YOUR PURCHASE (engine-rs actions/purchase.rs): executePurchase(s, parcels, bbl, price, product, offMarket, lev?,
 * opts?) on a listing (most of the time), an approach, a firm's deed off-market, a failed firm's deed a desk holds
 * as receiver, a deed of your own, a lot the city took or leases, a site with a crane, an unknown lot; at the ask, a
 * third under it and three times it; all cash or on any desk; full or part leverage; an entity deal or not.
 * PURCHASE_PREP: the fund investing (a split, all of it, or none; cash short or flush; its GP advance near its cap),
 * the sponsor flush or short, 1031s open, listings with their paper or none, distressed, desks' REO with a surplus,
 * half-built jobs, approaches with paper, house rules for new deeds, landmarks, the city's lots.
 */
const purchaseCase = (x) => {
  const li = x.listings ?? [], ap = Object.keys(x.approaches ?? {}), firm = (x.rivals ?? []).flatMap((r) => r.bbls.slice(0, 2));
  const u = rand();
  const dead = (x.rivals ?? []).filter((r) => r.failedM !== undefined && r.bbls.length).flatMap((r) => r.bbls);
  const civic = Object.keys(x.civicLand ?? {});
  const bbl = civic.length && rand() < 0.1 ? pick(civic) : u < 0.12 && dead.length ? pick(dead) : u < 0.6 && li.length ? pick(li).bbl : u < 0.72 && ap.length ? pick(ap) : u < 0.82 && firm.length ? pick(firm)
    : u < 0.86 ? (held(x).length ? pick(held(x)) : "9999999999") : u < 0.9 ? pick([...Object.keys(x.civicLand ?? {}), ...Object.keys(x.cityGroundLeases ?? {}), "0-nowhere"])
    : u < 0.94 && (x.cityJobs ?? []).length ? pick(x.cityJobs).bbl : pick(bbls);
  const ask = li.find((l) => l.bbl === bbl)?.ask ?? 3e6;
  // a price that is not a number (a jittered market's NaN): refused in both engines (actions.ts executePurchase)
  const price = rand() < 0.08 ? NaN : Math.round(ask * pick([1, 1, 0.67, 3]));
  const product = rand() < 0.35 ? "cash" : pick(E.PRODUCTS).id;
  // a failed firm's deed, which a desk holds as its receiver (portfoliosale.ts buyPortfolio)
  const failed = (x.rivals ?? []).find((r) => r.failedM !== undefined && r.bbls.includes(bbl));
  const opts = failed && rand() < 0.7 ? { receiverFor: pick(x.lenders ?? [{ name: "Harbor" }]).name }
    : rand() < 0.25 ? { ...(rand() < 0.5 ? { entity: true } : {}), ...(rand() < 0.5 ? { noExchange: true } : {}), ...(rand() < 0.4 ? { receiverFor: pick(x.lenders ?? [{ name: "Harbor" }]).name } : {}) } : undefined;
  return [bbl, price, product, rand() < 0.3, pick([1, 1, 0.6, 0.2]), ...(opts ? [opts] : [])];
};
function purchasePrep(x) {
  const m = x.month, grades = ["good", "standard", "worn", "obsolete"], uses = ["office", "retail", "multifamily", "industrial"];
  if (rand() < 0.6) x.fund = { raisedM: m - 20, size: 5e7, uncalled: 3e7 * rand(), cash: 6e6 * rand(), called: 2e7, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: m + 30, lifeEndM: m + 90, pref: 8, promote: 20, gpCommit: 0.02, ...(rand() < 0.3 ? { gpAdvance: 7.4e6 } : {}), ...(rand() < 0.1 ? { settled: true } : {}) };
  const v = rand();
  if (v < 0.3) x.fundSplit = pick([0.4, 1, 0.7]); else if (v < 0.4) x.fundPay = true;
  x.cash = pick([5e5, 4e6, 3e7, 2e8]);
  if (rand() < 0.4) x.exchanges = [{ deferredTax: 8e5, rolledGain: 3e6, minPrice: 6e6, deadlineM: m + 4, what: "1 Main St", replaced: rand() < 0.5 ? 2e6 : 0 }];
  for (const li of x.listings ?? []) {
    if (rand() < 0.3) { delete li.roll; delete li.occ; }
    if (rand() < 0.25) li.distress = true;
    if (rand() < 0.2) li.cond = pick(grades);
    if (rand() < 0.1) { li.receiverFor = pick(x.lenders ?? [{ name: "Harbor" }]).name; li.reoBook = 2e6 + 4e6 * rand(); li.reoLoss = 5e5; if (rand() < 0.5) li.reoSurplus = { claim: 1e6, juniors: [{ to: "player", amt: 2e5 }], owner: "x:owner" }; }
    if (rand() < 0.08 && parcels[li.bbl]?.lotArea > 0) li.halfBuilt = { use: pick(uses), sf: 4e4 + 2e5 * rand(), floors: 4 + 20 * rand(), progress: rand(), costToComplete: 2e6 + 2e7 * rand() };
  }
  for (const a of Object.values(x.approaches ?? {})) if (rand() < 0.3) { a.refused = rand() < 0.5; a.occ = rand(); if (rand() < 0.5) a.cond = pick(grades); }
  if (rand() < 0.4) x.opsPolicy = { service: pick([-1, 0, 1]), plan: pick([0, 1]), ...(rand() < 0.5 ? { stance: 0.5 } : {}) };
  if (rand() < 0.3) x.minLeaseDefault = 2500;
  const u = rand(); if (u < 0.3) x.autoLeaseNew = true; else if (u < 0.5) x.autoLeaseNew = false;
  for (const li of (x.listings ?? []).slice(0, 3)) if (rand() < 0.3) (x.landmarks ??= {})[li.bbl] = m - 50;
  if (rand() < 0.3) { const b = pick(bbls); (x.civicLand ??= {})[b] = { kind: "park", fromM: m - 3 }; }
  if (rand() < 0.3) x.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  // a fund too small for the deal, or with little cash (a call on commitments)
  if (x.fund && rand() < 0.3) { x.fund.cash = 1e5; if (rand() < 0.5) { x.fund.uncalled = 2e5; x.fundSplit = pick([1, 0.5]); } }
  // paper with no grade on it; works under way on a deed for sale
  for (const li of x.listings ?? []) { if (rand() < 0.3) delete li.cond; if (rand() < 0.1) (x.deedWorks ??= {})[li.bbl] = { q: 0.7, doneM: m - 2, cost: 2e5, holderId: "h1" }; }
  // a failed firm whose deeds a desk holds
  const fr = (x.rivals ?? []).filter((r) => r.bbls.length);
  if (fr.length && rand() < 0.4) pick(fr).failedM = m - 1;
  // the city's own ground leases
  if (rand() < 0.3) { const b = pick(bbls); (x.cityGroundLeases ??= {})[b] = { bbl: b, startM: 0, endM: 999, rentYr: 1e5, stepPct: 2, stepEveryM: 60, lastStepM: 0, tenant: "Lessee" }; }
}

export default {
  // eight purchases drawn a state (purchaseCase)
  executePurchase: {
    ts: (s, a) => E.executePurchase(s, parcels, ...a),
    cases: (s) => Array.from({ length: 8 }, () => purchaseCase(s)),
    prep: purchasePrep,
  },
};
