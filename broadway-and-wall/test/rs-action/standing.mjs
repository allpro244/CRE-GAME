// THE PLAYER'S ACTIONS IN RUST, the street and the record: standing, reputation, the investors' read, a syndicate's
// view (engine-rs actions/standing.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states'
// preps.
import { E, parcels, rand, recapState, viewState } from "./common.mjs";

/**
 * States for the street and the record: viewState's partners and fund, a band the investors read (any of the seven,
 * mid-promotion or not, ranked by size or not), a misconduct on the record, a fund that returned its capital.
 */
function standingState(x) {
  viewState(x);
  if (rand() < 0.85) {
    const of = 5 + Math.floor(20 * rand());
    x.reputation = { ...(x.reputation ?? { score: 0, rank: 0, of: 0, m: x.month }), band: E.BANDS[Math.floor(rand() * E.BANDS.length)], of, ...(rand() < 0.7 ? { sizeRank: 1 + Math.floor(of * rand()) } : {}) };
  }
  if (rand() < 0.15) (x.synClosed ??= []).push({ bbl: "misc", address: "1 Misconduct Way", investor: "Friends and family", formedM: x.month - 30, closedM: x.month - 5, lpIn: 1e6, lpOut: 2e5, lpIrr: -0.3, gpIn: 1e5, gpOut: 0, pitchIrr: 0.15, misconduct: true });
  if (rand() < 0.2) (x.fundHistory ??= []).push({ raisedM: x.month - 130, closedM: x.month - 10, size: 2e7, called: 2e7, distributed: 2.4e7, gpCommit: 6e5 });
}

export default {
  cityAttractiveness: { read: true, noWhy: true, ts: (s) => E.cityAttractiveness(s.econ), prep: standingState, cases: () => [[]] },
  scaleMult: { read: true, noWhy: true, ts: (s) => E.scaleMult(s), prep: standingState, cases: () => [[]] },
  bandIdx: { read: true, noWhy: true, ts: (s, [b]) => E.bandIdx(b), prep: standingState, cases: () => [...E.BANDS, "Nobody"].map((b) => [b]) },
  ffAvailable: { read: true, noWhy: true, ts: (s) => E.ffAvailable(s), prep: recapState, cases: () => [[]] },
  ordinal: { read: true, noWhy: true, ts: (s, [n]) => E.ordinal(n), prep: standingState, cases: () => [1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111, 112, 0].map((n) => [n]) },
  termsLine: { read: true, noWhy: true, ts: (s, [t]) => E.termsLine(t), prep: standingState, cases: () => Object.values(E.BAND_TERMS).map((t) => [{ hurdles: t.hurdles, promotes: t.promotes }]) },
  playerTerms: { read: true, noWhy: true, ts: (s) => E.playerTerms(s), prep: standingState, cases: () => [[]] },
  rankStreet: { read: true, noWhy: true, ts: (s) => E.rankStreet(s), prep: standingState, cases: () => [[]] },
  nextBandNeeds: { read: true, refused: (r) => r === null, ts: (s) => E.nextBandNeeds(s), prep: standingState, cases: () => [[]] },
  reputationNow: { read: true, noWhy: true, ts: (s) => E.reputationNow(s), prep: standingState, cases: () => [[]] },
  rivalEquity: { read: true, noWhy: true, ts: (s, [id]) => { const r = s.rivals.find((x) => x.id === id); return r ? E.rivalEquity(E.markRival(s, parcels, r), r) : null; }, prep: standingState,
    cases: (s) => s.rivals.filter((r) => r.failedM === undefined).slice(0, 4).map((r) => [r.id]) },
  streetStanding: { read: true, noWhy: true, ts: (s, a) => E.streetStanding(s, parcels, ...a), prep: standingState, cases: () => [[], [5e6], [-1e6]] },
  positiveLeverage: { read: true, noWhy: true, ts: (s) => E.positiveLeverage(s, parcels), prep: standingState, cases: () => [[]] },
  syndicateView: { read: true, refused: (r) => r === null, ts: (s, [b]) => E.syndicateView(s, parcels, b), prep: recapState, cases: (s) => [...Object.keys(s.syndications ?? {}), ...Object.keys(s.holdings ?? {}).slice(0, 1)].map((b) => [b]) },
};
