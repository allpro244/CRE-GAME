// THE PLAYER'S ACTIONS IN RUST, buying off the market (actions.ts; engine-rs actions/offmarket.rs): this module's
// entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, adjacency, appWhere, b64, bbls, city, E, EARLIER, H, held, OTHER, parcels, pick, rand, rec, replacer, reseed, reviver, someBbls, USES, usesOf } from "./common.mjs";

// THE OFF-MARKET STATES (actions.ts): owners asked, on deeds with a named holder and without — waiting for a bid
// (fresh, on the third bid, a holder pricing on its own floor), with a number named (opened, in answer to a bid, already
// countered), refused, run out; a holder who will not take your call
function offPrep(x) {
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
const offCases = (s) => [...new Set([...Object.keys(s.approaches ?? {}).slice(0, 10), ...OTHER])];

export default {
  // actions.ts, off the market: a blind bid to an owner who asked for one (at, under and far under its floor, a third
  // bid), and the one counter to a number an owner named (taken, met halfway, held, walked from)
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
