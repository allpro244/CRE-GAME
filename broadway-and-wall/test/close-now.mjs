// A SALE CLOSES WHEN ITS BUYER IS READY (engine-rs month/sales.rs sign_offer), one to three months after you accept. A test about
// what a closing does, and not about when, signs it here and has it close the same day: `held` is a signed sale whose month has come.
const due = (E, r, mark) => { const s = structuredClone(r.s); mark(s); E.touched?.(s); return s; };

/** The offer on this building, accepted and closed today. */
export function closeSale(E, s, parcels, bbl) {
  const r = s.holdings[bbl]?.sale?.offer?.contract ? { s } : E.acceptSaleOffer(s, parcels, bbl);   // (a bid taken from the list is signed already)
  if (r.err || !r.s.holdings[bbl]?.sale?.offer?.contract) return r;
  return E.acceptSaleOffer(due(E, r, (t) => { t.holdings[bbl].sale.offer.held = true; }), parcels, bbl);
}
/** A package bid, accepted and closed today: the month's own closing, with none of the month's other work. */
export function closePackage(E, s, parcels, who) {
  const r = E.acceptPortfolioBid(s, parcels, who);
  if (r.err || r.s.portfolioSale?.bids?.[0]?.signedM === undefined) return r;
  return E.acceptPortfolioBid(due(E, r, (t) => { t.portfolioSale.bids[0].signedM = t.month; }), parcels, who);
}
