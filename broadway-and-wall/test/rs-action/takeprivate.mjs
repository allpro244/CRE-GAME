// THE PLAYER'S ACTIONS IN RUST, a firm taken private (takeprivate.ts; engine-rs actions/takeprivate.rs): this module's
// entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, parcels, pick, rand } from "./common.mjs";

/** A few firms with books (a different few each month), and one that does not exist. */
const tpFirms = (s) => (s.rivals ?? []).filter((r) => r.bbls.length).slice(0, 40).filter((_, i) => i % 9 === (s.month % 9)).slice(0, 3).map((r) => r.id);
const TP = {
  offerTakePrivate: {
    ts: (s, a) => E.offerTakePrivate(s, parcels, ...a),
    cases: (s) => [...tpFirms(s), "r-none"].flatMap((id) => {
      const k = E.takePrivateQuote(s, parcels, id)?.ask ?? 1e7, fin = rand() < 0.5 ? "cash" : "debt";
      return [[id, k, fin], [id, k * 0.95, fin], [id, k * 0.7, fin], [id, 0, fin], [id, k * 1.2, fin]];
    }),
    prep: (x) => {
      if (rand() < 0.75) x.cash += 1e8 + 3e8 * rand();
      const riv = (x.rivals ?? []).filter((r) => r.bbls.length);
      if (riv.length && rand() < 0.3) { const r = pick(riv); ((x.takePrivate ??= {}).cool ??= {})[r.id] = x.month + 6; }
      if (riv.length && rand() < 0.3) { const r = pick(riv); (x.takePrivate ??= {}).offer = { firmId: r.id, name: r.name, m: x.month - 1, expiresM: x.month + 3, ask: 1e7, why: "A banker rang." }; }
      if (riv.length && rand() < 0.15) { const r = pick(riv); r.failedM = x.month - 1; if (rand() < 0.5) r.takenPrivateM = x.month - 1; }
    },
  },
};
// the screen's reads (actions/takeprivate.rs): the quote on a firm, and the terms at a price and a financing
Object.assign(TP, {
  takePrivateQuote: {
    read: true, refused: (r) => !r || !r.available,
    ts: (s, a) => E.takePrivateQuote(s, parcels, ...a),
    cases: (s) => [...tpFirms(s), "r-none"].map((id) => [id]),
    prep: (x) => TP.offerTakePrivate.prep(x),
  },
  takePrivateTerms: {
    read: true, refused: (r) => !r || r.short > 0,
    // the screen's quote is takePrivateQuote on the same state: the Rust arm reads it afresh from the firm's id
    ts: (s, [id, px, fin]) => { const q = E.takePrivateQuote(s, parcels, id); return q ? E.takePrivateTerms(s, parcels, q, px, fin) : null; },
    cases: (s) => TP.offerTakePrivate.cases(s).filter(([, px]) => px > 0),
    prep: (x) => TP.offerTakePrivate.prep(x),
  },
});
export default TP;
