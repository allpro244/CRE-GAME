// THE PLAYER'S ACTIONS IN RUST, the land under the player's buildings sold and leased back, and bought back, and
// their quotes (engine-rs actions/leasehold.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their
// states' preps.
import { ACTIONS, bbls, E, parcels, rand } from "./common.mjs";

/**
 * States for the leaseholds: the land under one building sold already (bought back, or not affordable), a mortgage
 * bigger than the land (the sale short), a partner in one, one pledged, on the market, under works, a fee leased out.
 */
function leaseholdState(x) {
  const own = Object.keys(x.holdings ?? {});
  const m = x.month;
  own.forEach((b, i) => {
    const h = x.holdings[b];
    const u = rand();
    // a light mortgage (the land pays it off and leaves the owner something), a cleared lot (nothing to sell under)
    if (i === 1 && h.loan) { h.loan.balance = Math.round((h.costBasis ?? 1e6) * 0.05); return; }
    if (i === 2 && rand() < 0.5) { x.built[b] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 }; return; }
    if (i === 0 || u < 0.25) h.groundRentOut = { holder: "Harrow Ground Trust", rentYr: 1e5, stepPct: 0.02, startM: m - 30, endM: m - 30 + 1188, lastStepM: m - 6, price: 2e6, resetEveryM: 240, lastResetM: m - 30 };
    else if (u < 0.35 && h.loan) h.loan.balance = Math.round((h.costBasis ?? 1e6) * 3);
    else if (u < 0.45) h.jv = { partner: "Merrow Endowment", share: 0.25, sinceM: m - 6, price: 1e6 };
    else if (u < 0.52) h.sale = { ask: 4e6, listedM: m - 1, mode: "marketed" };
    else if (u < 0.58) h.renovatingUntilM = m + 3;
    else if (u < 0.63) h.groundLeased = true;
  });
  if (own.length > 1 && rand() < 0.25) x.facility = { bbls: [own[own.length - 1]], balance: 1e6, drawn: 1e6, ratePct: 6, lender: "First Harbor Bank", productId: "harbor", originM: m - 10, maturityM: m + 40, ioUntilM: m, amortYears: 30, monthlyPmt: 6e3, minDSCR: 1.2, maxLTV: 0.7, recourse: true };
  if (rand() < 0.25) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e12, drawnTotal: 1e12 }; }
}

export default {
  // leasehold.ts: the land under a building sold and leased back, and bought back
  sellLandLeaseBack: { ts: (s, a) => E.sellLandLeaseBack(s, parcels, ...a), prep: leaseholdState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 5).map((b) => [b]), ["9999999999"]] },
  buyLandBack: { ts: (s, a) => E.buyLandBack(s, parcels, ...a), prep: leaseholdState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 5).map((b) => [b]), ["9999999999"]] },
  leaseholdQuote: { read: true, refused: (r) => !r.ok, ts: (s, [b]) => E.leaseholdQuote(s, parcels, b), prep: leaseholdState, cases: (s) => ACTIONS.sellLandLeaseBack.cases(s) },
  landBuybackCost: { read: true, refused: (r) => !(r > 0), ts: (s, [b]) => E.landBuybackCost(s, parcels, s.holdings[b]), prep: leaseholdState, cases: (s) => Object.keys(s.holdings ?? {}).slice(0, 5).map((b) => [b]) },
};
