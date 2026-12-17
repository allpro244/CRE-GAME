// THE PLAYER'S ACTIONS IN RUST, the month close's small reads: a vehicle's consent, the fund's share of a deed, a
// raise's commitments (engine-rs actions/reads.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their
// states' preps.
import { E, filingsState, jvState, rand } from "./common.mjs";

export default {
  consentFor: { read: true, refused: (r) => r !== null, ts: (s, [b, act]) => E.consentFor(s, s.holdings[b], act), prep: jvState,
    cases: (s) => Object.keys(s.holdings ?? {}).slice(0, 4).flatMap((b) => ["debt", "redevelop", "assemble", "groundLease", "pledge", "stake", "exchange"].map((act) => [b, act])) },
  fundShareOf: { read: true, noWhy: true, ts: (s, [b]) => E.fundShareOf(s, s.holdings[b]), prep: jvState, cases: (s) => Object.keys(s.holdings ?? {}).slice(0, 4).map((b) => [b]) },
  // the sponsor's shares held back by open raises, all of them and all but one
  heldByRaises: { read: true, noWhy: true, ts: (s, [b]) => E.heldByRaises(s, b ?? undefined), prep: (x) => { filingsState(x); for (const r of Object.values(x.raises ?? {})) if (rand() < 0.7) r.reserve = Math.round(5e6 * rand()); },
    cases: (s) => [[null], ...Object.keys(s.raises ?? {}).map((b) => [b]), ["9999999999"]] },
  committedTotal: { read: true, noWhy: true, ts: (s, [b]) => E.committedTotal(s.raises[b]), prep: (x) => { filingsState(x); for (const r of Object.values(x.raises ?? {})) r.committed = { ff: Math.round(1e6 * rand()), local: Math.round(3e6 * rand()) }; },
    cases: (s) => Object.keys(s.raises ?? {}).map((b) => [b]) },
};
