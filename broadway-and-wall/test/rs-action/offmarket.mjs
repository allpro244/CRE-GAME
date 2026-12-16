// THE PLAYER'S ACTIONS IN RUST, buying off the market (actions.ts; engine-rs actions/offmarket.rs): this module's
// entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { adjacency, bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

// THE OFF-MARKET STATES (actions.ts): owners asked, on deeds with a named holder and without — waiting for a bid
// (fresh, on the third bid, a holder pricing on its own floor), with a number named (opened, in answer to a bid, already
// countered), refused, run out; a holder who will not take your call
export function offPrep(x) {
  const m = x.month, ap = (x.approaches ??= {});
  const held = Object.keys(x.streetDeedHolder ?? {}).filter((b) => !x.holdings[b]).slice(0, 6);
  const bare = bbls.filter((b) => !x.holdings[b] && !(x.streetDeedHolder ?? {})[b] && parcels[b].bldgArea > 0).slice(40, 43);
  [...held, ...bare].forEach((b, i) => {
    const R = Math.round(1e6 + rand() * 6e6), k = i % 6;
    const base = { q: m - (rand() < 0.15 ? 9 : 1), refused: false };
    if (k <= 1) ap[b] = { ...base, reserve: R, ...(rand() < 0.4 ? { probes: 2 } : {}), ...(rand() < 0.3 ? { holds: true } : {}) };
    else if (k <= 3) ap[b] = { ...base, ask: Math.round(R * 1.12 / 1000) * 1000, askM: m - 1, ...(rand() < 0.5 ? { reserve: R } : {}), ...(rand() < 0.3 ? { named: true } : {}), ...(rand() < 0.25 ? { holds: true } : {}), ...(rand() < 0.2 ? { countered: true } : {}) };
    else if (k === 4) ap[b] = { ...base, refused: true, coldUntilM: m + 4, ask: R };
    else ap[b] = { ...base, reserve: R, probes: 3 };
    if (rand() < 0.1) { const h = E.holderOf(x, parcels, b); if (h) (x.holderRel ??= {})[h.id] = { coldUntilM: m + 2, offences: 1 }; }
  });
  if (rand() < 0.3) x.cash = 1000;
}
export const offCases = (s) => [...new Set([...Object.keys(s.approaches ?? {}).slice(0, 10), ...OTHER])];

// THE APPROACH STATES: owners rung before (recently, refused, cold for years, waiting on your bid, a number named), a
// holder who will not take your call, a firm stressed for months, a building with a crane on it, lots of yours next door
function approachPrep(x) {
  const m = x.month, ap = (x.approaches ??= {});
  approachCases(x).forEach(([b], i) => {
    const k = i % 9;
    if (k === 0) ap[b] = { q: m - 2, refused: false, ask: 3e6, askM: m - 2 };
    else if (k === 1) ap[b] = { q: m - 3, refused: true, coldUntilM: m + (rand() < 0.5 ? 2 : 30) };
    else if (k === 2) ap[b] = { q: m - 1, refused: false, reserve: 2e6 };
    else if (k === 3) ap[b] = { q: m - 8, refused: false, ask: 3e6 };
    else if (k === 4) { const h = E.holderOf(x, parcels, b); if (h) (x.holderRel ??= {})[h.id] = { coldUntilM: m + (rand() < 0.5 ? 3 : 40), offences: 1 }; }
    else if (k === 5) (x.cityJobs ??= []).push({ bbl: b, use: "office", sf: 1e4, floors: 3, startM: m - 2, deliverM: m + 10 });
    else if (k === 6 && rand() < 0.5) (x.holderRel ??= {})[E.holderOf(x, parcels, b)?.id ?? "x"] = { offences: 2, deals: 1 };
  });
  for (const r of x.rivals ?? []) if (rand() < 0.3) r.stressMs = 6;
}
/** Buildings and lots to ring: private holders', firms', vacant dirt, the city's own, a listing, yours, nobody's. */
function approachCases(s) {
  const firms = (s.rivals ?? []).filter((r) => r.failedM === undefined).flatMap((r) => r.bbls.slice(0, 2)).slice(0, 6);
  const privs = Object.keys(s.streetDeedHolder ?? {}).filter((b) => !s.holdings[b]).slice(0, 10);
  const land = bbls.filter((b) => parcels[b].class === "land" && !s.holdings[b]).filter((_, i) => i % 41 === 7).slice(0, 4);
  return [...new Set([...privs, ...firms, ...land, ...OTHER, s.listings[0]?.bbl, Object.keys(s.holdings)[0], "0-x"].filter(Boolean))].map((b) => [b]);
}
export default {
  // actions.ts, off the market: a blind bid to an owner who asked for one (at, under and far under its floor, a third
  // bid), and the one counter to a number an owner named (taken, met halfway, held, walked from)
  // actions.ts approachOwner: you ring an owner (refused, an ask, a bid wanted; a firm's own floor; a holder's floor;
  // dirt's reservation) and each reason the call does not go through
  approachOwner: {
    ts: (s, a) => E.approachOwner(s, parcels, adjacency, ...a),
    cases: (s) => approachCases(s),
    prep: approachPrep,
  },
  submitBlindBid: {
    ts: (s, a) => E.submitBlindBid(s, parcels, ...a),
    cases: (s) => offCases(s).flatMap((b) => { const r = s.approaches[b]?.reserve ?? 2e6; return [[b, r * 1.2], [b, r], [b, r * 0.95], [b, r * 0.85], [b, r * 0.5], [b, 0]]; }),
    prep: (x) => offPrep(x),
  },
  counterOffMarket: {
    ts: (s, a) => E.counterOffMarket(s, parcels, adjacency, ...a),
    cases: (s) => offCases(s).flatMap((b) => { const k = s.approaches[b]?.ask ?? 2e6; return [[b], [b, k], [b, k * 0.95], [b, k * 0.9], [b, k * 0.8], [b, k * 0.5], [b, -1]]; }),
    prep: (x) => offPrep(x),
  },
};
