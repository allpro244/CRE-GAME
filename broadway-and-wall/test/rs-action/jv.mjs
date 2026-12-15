// THE PLAYER'S ACTIONS IN RUST, the player's partners: a stake sold, a partner bought out, the fund's share of a
// site, and their quotes (engine-rs actions/jv.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their
// states' preps.
import { ACTIONS, E, jvState, parcels } from "./common.mjs";

export default {
  // jv.ts: a minority stake sold (a quarter, just under half, a share it cannot be), the partner bought out, and the
  // fund taking a share of a site (a part, the whole, none, too much)
  sellStake: { ts: (s, a) => E.sellStake(s, parcels, ...a), prep: jvState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 4).flatMap((b) => [[b, 0.25], [b, 0.49]]), [Object.keys(s.holdings ?? {})[0] ?? "9999999999", 0.3], ["9999999999", 0.25]] },
  buyOutPartner: { ts: (s, a) => E.buyOutPartner(s, parcels, ...a), prep: jvState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 4).map((b) => [b]), ["9999999999"]] },
  fundTakesSiteShare: { ts: (s, a) => E.fundTakesSiteShare(s, parcels, ...a), prep: jvState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 4).flatMap((b) => [[b, 0.5], [b, 1]]), [Object.keys(s.holdings ?? {})[0] ?? "9999999999", 0], ["9999999999", 0.5]] },
  // THE MONTH CLOSE'S READS (actions/reads.rs): the sale, partners and Books screens' quotes, a holding or a raise
  // passed as its bbl
  stakeQuote: { read: true, refused: (r) => !r.ok, ts: (s, [b, sh]) => E.stakeQuote(s, parcels, b, sh), prep: jvState, cases: (s) => ACTIONS.sellStake.cases(s) },
  siteShareQuote: { read: true, refused: (r) => !r.ok, ts: (s, [b, sh]) => E.siteShareQuote(s, parcels, b, sh), prep: jvState, cases: (s) => ACTIONS.fundTakesSiteShare.cases(s) },
  buyoutCost: { read: true, refused: (r) => !(r > 0), ts: (s, [b]) => E.buyoutCost(s, parcels, s.holdings[b]), prep: jvState, cases: (s) => Object.keys(s.holdings ?? {}).slice(0, 4).map((b) => [b]) },
};
