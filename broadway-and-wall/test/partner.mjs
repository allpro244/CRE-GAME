// A partner in one deed, for tests that need its cash, consent and exit rules. Stake sales are gone (owner,
// 2026-12-21): the one way a deed gets a partner is a fund's wind-down the sponsor cannot pay for, which leaves the
// fund's share with its liquidating trust. test/coinvest.mjs drives that real path; this writes the same record
// (engine-rs/src/month/winddown.rs) on a deed of the caller's choice.
export function trustPartner(E, g, parcels, bbl, share) {
  const h = g.holdings[bbl];
  if (!h || h.jv || h.fundOwned || h.fundShare) throw Error(`no deed free for a partner: ${bbl}`);
  E.touched(g);
  const value = E.ownedHoldingValue(g, parcels, h);
  const price = Math.max(0, Math.round((value - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0)) * share));
  if (h.yrApprY === undefined) { h.yrApprY = Math.floor(g.month / 12); h.yrApprV = h.costBasis; }
  h.costBasis = Math.round(h.costBasis * (1 - share));
  if (h.deprTaken) h.deprTaken = Math.round(h.deprTaken * (1 - share));
  h.jv = { partner: "Your fund's liquidating trust", share, sinceM: g.month, price };
  E.touched(g);
  return g;
}
