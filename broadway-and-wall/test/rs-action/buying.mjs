// THE PLAYER'S ACTIONS IN RUST, the bids that end in your purchase (actions.ts buyListing, buyOffMarket, acquire.ts
// closeDeal) and a call declined (sim.ts hangUpOnCall; engine-rs
// actions/buying.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps (on the listings
// session's: buy.mjs buyPrep, offmarket.mjs offPrep).
import { E, parcels, pick, rand } from "./common.mjs";
import { buyPrep } from "./buy.mjs";
import { offCases, offPrep } from "./offmarket.mjs";

/**
 * A BID ON A LISTING (engine-rs actions/buying.rs): buyListing(s, parcels, bbl, product, lev = 1, bid?) at the ask, under
 * it, over it, at a seller's floor, or not a number; all cash or on a desk; on a listing, one gone, one the table does
 * not know. Its states are buyPrep's (the talks of every kind, firms' standing offers, cold holders, reads, floors),
 * and BID_PREP's: offers made this month, a listing the table does not know, the purse short or flush.
 */
function bidPrep(x) {
  buyPrep(x);
  const m = x.month, li = x.listings ?? [];
  for (const l of li) if (rand() < 0.15) l.offeredM = m;
  // a listing on a lot the table does not know (split since)
  if (li.length && rand() < 0.4) { const { offeredM: _o, ...l0 } = li[0]; li.push({ ...l0, bbl: "0-split-since" }); }
  const c = rand(); if (c < 0.2) x.cash = 2e5; else if (c < 0.4) x.cash = 2e8;
}
function bidCases(s) {
  const li = s.listings ?? [];
  const out = [];
  for (let i = 0; i < 8; i++) {
    const odd = li.find((x) => x.bbl === "0-split-since");
    const l = odd && rand() < 0.3 ? odd : li.length && rand() < 0.9 ? pick(li) : { bbl: "9999999999", ask: 3e6 };
    const product = rand() < 0.4 ? "cash" : pick(E.PRODUCTS).id;
    const lev = pick([1, 1, 0.6]);
    const u = rand();
    const bid = u < 0.25 ? [] : u < 0.45 ? [Math.round(l.ask * (0.7 + 0.25 * rand()))] : u < 0.6 ? [l.ask * 1.1 + 0.4] : u < 0.7 ? [l.reserve ?? l.ask] : u < 0.8 ? [Math.round(l.ask * 0.4)] : u < 0.87 ? [0] : u < 0.94 ? [null] : [-5];
    out.push([l.bbl, product, lev, ...bid]);
  }
  return out;
}

export default {
  // a contract you signed, funded (acquire.ts closeDeal): buyPrep's agreed talks (earnest money down or none), a talk
  // not yet agreed, none; all cash or on a desk, full or part leverage; the purse short or flush
  closeDeal: {
    ts: (s, a) => E.closeDeal(s, parcels, ...a),
    cases: (s) => [...new Set([...Object.keys(s.talks ?? {}).filter((b) => s.talks[b].agreed), ...Object.keys(s.talks ?? {}).slice(0, 4), "9999999999"])]
      .flatMap((b) => [[b, "cash", 1], [b, pick(E.PRODUCTS).id, pick([1, 0.6])]]),
    prep: (x) => {
      buyPrep(x);
      const talks = x.talks ?? {}, agreed = Object.keys(talks).filter((b) => talks[b].agreed);
      // the contract the only talk on the desk (closing it leaves none), or one on a lot the table does not know
      if (agreed.length && rand() < 0.3) { const b = pick(agreed); x.talks = { [b]: talks[b] }; }
      else if (agreed.length && rand() < 0.3) x.talks["0-split-since"] = { ...talks[agreed[0]], bbl: "0-split-since" };
      const c = rand(); if (c < 0.25) x.cash = 2e5; else if (c < 0.5) x.cash = 2e8;
    },
  },
  // an owner's inbound call declined (sim.ts hangUpOnCall): a live call with a number, one refused, one with none, none
  hangUpOnCall: {
    ts: (s, a) => ({ s: E.hangUpOnCall(s, ...a) }), unchanged: true,
    cases: (s) => [...Object.keys(s.approaches ?? {}).slice(0, 6), "9999999999"].map((b) => [b]),
    prep: (x) => { offPrep(x); for (const a of Object.values(x.approaches ?? {})) if (rand() < 0.6) a.inbound = true; },
  },
  buyListing: { ts: (s, a) => E.buyListing(s, parcels, ...a), cases: bidCases, prep: bidPrep },
  // the owner's number taken (at or over its ask), yours put to it (over its floor, within its room, far under), a
  // blind bid where it asked for one, a lapsed or refused call, not a number; on offPrep's approaches, the purse short or flush
  buyOffMarket: {
    ts: (s, a) => E.buyOffMarket(s, parcels, ...a),
    cases: (s) => offCases(s).flatMap((b) => {
      const ap = s.approaches?.[b], k = ap?.ask ?? ap?.reserve ?? 2e6;
      return Array.from({ length: 3 }, () => {
        const product = rand() < 0.4 ? "cash" : pick(E.PRODUCTS).id, lev = pick([1, 1, 0.6]);
        return [b, product, lev, ...pick([[], [k], [k * 1.05], [k * 0.97], [k * 0.9], [k * 0.8], [k * 0.5], [-1], [null]])];
      });
    }),
    prep: (x) => {
      offPrep(x);
      // an owner's ask that has lapsed, and a call with neither an ask nor a floor on it
      for (const a of Object.values(x.approaches ?? {})) { if (a.ask && rand() < 0.2) a.askM = x.month - 9; else if (!a.refused && rand() < 0.1) { delete a.ask; delete a.reserve; } }
      const c = rand(); if (c < 0.2) x.cash = 2e5; else if (c < 0.4) x.cash = 2e8;
    },
  },
};
