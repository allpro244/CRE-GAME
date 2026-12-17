// THE PLAYER'S ACTIONS IN RUST, buying off the tape (acquire.ts; engine-rs actions/buy.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, OTHER, parcels, rand } from "./common.mjs";

// THE BUYING ACTIONS' STATES (acquire.ts): talks of every kind on the tape (open, with the seller's word this month or
// last, its final, lapsed, agreed with earnest money down, off-market, walked from), firms with offers standing this
// month, holders who will not take your call, a listing with its read stamped or not, too little cash for a deposit
export function buyPrep(x) {
  const m = x.month, lis = x.listings ?? [], talks = (x.talks ??= {}), negs = (x.negs ??= {});
  const neg = (bbl, o) => ({ id: `${bbl}|player`, bbl, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "h1" }, openedM: m - 3, t0: m - 3, T: m + 2, clock: "listing", A0: 2e6, offers: [], state: "open", priv: { F: 0, L: 0, G: 0, rho: 1.5e6 }, ...o });
  const talk = (bbl, o) => ({ bbl, sellerKind: "local", sellerName: "the owner", yourPrice: 0, theirPrice: 2e6, round: 1, maxRounds: 3, openedM: m - 2, note: "", ...o });
  lis.forEach((li, i) => {
    if (i > 30 || rand() < 0.25) return;
    const b = li.bbl, k = i % 6;
    if (rand() < 0.4) li.reserve = Math.round(li.ask * (0.5 + rand() * 0.6));
    if (rand() < 0.3) delete li.read; else if (rand() < 0.3) li.read = Math.round(li.ask * (0.8 + rand() * 0.4));
    if (rand() < 0.2) li.expiresM = m + (rand() < 0.5 ? 0 : 1);
    const said = (mm, p, fin) => ({ m: mm, by: "seller", price: Math.round(li.ask * p), ...(fin ? { final: true } : {}) });
    if (k === 0) {
      // your offer last month (or already this month), the seller's word last month; a listing past its term still on
      // the tape, whose talks have run out
      const lapsed = rand() < 0.4, same = rand() < 0.3;
      if (lapsed) li.expiresM = m - 1;
      talks[b] = talk(b, { theirPrice: li.ask });
      negs[`${b}|player`] = neg(b, { A0: li.ask, openedM: li.listedM, offers: [{ m: same ? m : m - 1, by: "buyer", price: Math.round(li.ask * 0.8) }, said(m - 1, 0.95, rand() < 0.3)], T: lapsed ? m - 2 : li.expiresM - 1 });
    } else if (k === 1) { talks[b] = talk(b, { theirPrice: li.ask }); negs[`${b}|player`] = neg(b, { A0: li.ask, offers: [{ m: m - 1, by: "buyer", price: Math.round(li.ask * 0.8) }, said(m, 0.9 + rand() * 0.2)], T: li.expiresM - 1 }); }
    else if (k === 2) { talks[b] = talk(b, { agreed: true, agreedPrice: li.ask, deposit: rand() < 0.3 ? 0 : 3e4, closeByM: m + 2, ...(rand() < 0.3 ? { offMarket: true } : {}) }); if (rand() < 0.5) negs[`${b}|player`] = neg(b, { state: "psa" }); }
    else if (k === 3) { talks[b] = talk(b, { offMarket: true }); if (rand() < 0.6) negs[`${b}|player`] = neg(b, { via: "approach", clock: "owner", T: null }); }
    else if (k === 4) { negs[`${b}|player`] = neg(b, { state: rand() < 0.6 ? "walked" : "closed", openedM: rand() < 0.5 ? li.listedM : li.listedM - 5, A0: li.ask, offers: [said(m - 2, 1)] }); }
    else { talks[b] = talk(b, { yourPrice: Math.round(li.ask * 0.7) }); }
    // firms in talks with offers standing this month (and one from last month)
    if (rand() < 0.4) for (const f of (x.rivals ?? []).slice(0, 1 + Math.floor(rand() * 3))) {
      negs[`${b}|firm:${f.id}`] = neg(b, { id: `${b}|firm:${f.id}`, buyer: { k: "firm", id: f.id }, offers: [{ m: rand() < 0.8 ? m : m - 1, by: "buyer", price: Math.round(li.ask * (0.7 + rand() * 0.5)) }] });
    }
    // a holder who will not take your call
    if (rand() < 0.2) { const h = E.holderOf(x, parcels, b); if (h) (x.holderRel ??= {})[h.id] = { ...(x.holderRel?.[h.id] ?? {}), coldUntilM: m + 3 }; }
  });
  // a talk on a deed no longer listed, and a buyer short of the deposit
  if (rand() < 0.3) talks["0-gone"] = talk("0-gone");
  if (rand() < 0.2) x.cash = 1000;
  if (!Object.keys(talks).length) delete x.talks;
}
/** The parcels a buying action is asked about: every talk, a dozen listings, a building nobody lists, and none at all. */
const buyCases = (s) => [...new Set([...Object.keys(s.talks ?? {}), ...s.listings.slice(0, 12).map((l) => l.bbl), ...OTHER, "0-not-listed"])];

export default {
  // acquire.ts, buying off the tape: an offer on a listing (each price against the ask, and a best and final), the
  // seller's number taken, the table left; on every talk, every listing, and parcels off the market
  negotiate: {
    ts: (s, a) => E.negotiate(s, parcels, ...a),
    cases: (s) => buyCases(s).flatMap((b) => {
      const ask = s.listings.find((l) => l.bbl === b)?.ask ?? 2e6;
      return [[b, ask * 0.85], [b, ask, true], [b, ask * 1.3], ...(rand() < 0.3 ? [[b, 0], [b, -5], [b, ask * 0.5, true]] : [])];
    }),
    prep: (x) => buyPrep(x),
  },
  acceptCounter: { ts: (s, a) => E.acceptCounter(s, parcels, ...a), cases: (s) => buyCases(s).map((b) => [b]), prep: (x) => buyPrep(x) },
  // an agreed deal funded: in cash or on a loan product, flush or short; a talk not agreed (refused)
  closeDeal: { ts: (s, a) => E.closeDeal(s, parcels, ...a), cases: (s) => buyCases(s).flatMap((b) => [[b, "cash", 1], [b, E.PRODUCTS[0].id, 0.6]]),
    prep: (x) => { buyPrep(x); const c = rand(); if (c < 0.3) x.cash = 1e4; else if (c < 0.6) x.cash = 5e8; } },
  walkAway: { ts: (s, a) => E.walkAway(s, parcels, ...a), cases: (s) => buyCases(s).map((b) => [b]), prep: (x) => buyPrep(x), noWhy: true },
};
