// THE PLAYER'S ACTIONS IN RUST, a syndicate's investors bought out, and its quote (engine-rs actions/recap.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, E, parcels, recapState } from "./common.mjs";

export default {
  // recap.ts: the sponsor buys its syndicate's investors out of a stabilised deal
  recapBuyout: { ts: (s, a) => E.recapBuyout(s, parcels, ...a), prep: recapState,
    cases: (s) => [...Object.keys(s.syndications ?? {}).slice(0, 4).map((b) => [b]), ...Object.keys(s.holdings ?? {}).slice(0, 1).map((b) => [b]), ["9999999999"]] },
  recapQuote: { read: true, refused: (r) => !r.ok, ts: (s, [b]) => E.recapQuote(s, parcels, b), prep: recapState, cases: (s) => ACTIONS.recapBuyout.cases(s) },
};
