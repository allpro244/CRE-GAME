// THE PLAYER'S ACTIONS IN RUST, the player's filings: a raise withdrawn, a tax appeal, a variance, a landmark
// contested (engine-rs actions/filings.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states'
// preps.
import { ACTIONS, E, filingsState, ownSome, parcels, rand } from "./common.mjs";
import { offPrep } from "./offmarket.mjs";

/**
 * States for the zoning filings: the player's buildings calendared for landmarking (one already contested, one held
 * by someone else), one designated, one landmarked against a variance; applications pending (and an old save's
 * single one); a lot folded into another; the account and the line empty.
 */
function zoningState(x) {
  const own = Object.keys(x.holdings ?? {});
  const other = Object.keys(parcels).find((b) => !x.holdings[b] && parcels[b].class !== "land" && parcels[b].bldgArea > 0);
  x.landmarkCalendar = {};
  own.forEach((b, i) => {
    if (i === 0 || rand() < 0.4) x.landmarkCalendar[b] = { calM: x.month - 1, voteM: x.month + 5, ...(i === 1 || rand() < 0.2 ? { contest: { by: "player", m: x.month - 1, cost: 1e5 } } : {}) };
    if (i === 1 && rand() < 0.5) (x.landmarks ??= {})[b] = x.month - 10;
    if (i === 2 && rand() < 0.5) (x.varianceApps ??= {})[b] = { bbl: b, filedM: x.month - 2, decideM: x.month + 8, cost: 2e5, grant: 1.2 };
  });
  if (other) x.landmarkCalendar[other] = { calM: x.month - 1, voteM: x.month + 5 };
  // a lot of the player's with nothing standing on it, calendared all the same (nothing to designate)
  const dirt = own.find((b) => { const r = E.resolveRec(parcels, x, b); return r && (r.class === "land" || !r.bldgArea); });
  if (dirt) x.landmarkCalendar[dirt] = { calM: x.month - 1, voteM: x.month + 5 };
  else if (own.length) { const b = own[own.length - 1]; x.built[b] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 }; x.landmarkCalendar[b] = { calM: x.month - 1, voteM: x.month + 5 }; }
  if (own.length > 1 && rand() < 0.3) { x.varianceApp = { bbl: own[1], filedM: x.month - 2, decideM: x.month + 8, cost: 2e5, grant: 1 }; delete x.varianceApps; }
  if (own.length > 1 && rand() < 0.2) (x.merged ??= {})[own[1]] = own[0];
  if (rand() < 0.3) { x.cash = 0; x.loc = { ...(x.loc ?? {}), balance: 1e12, drawnTotal: 1e12 }; }
}

export default {
  // THE PLAYER'S FILINGS (actions/filings.rs): a raise withdrawn; a tax appeal filed (the line pays the fee)
  cancelRaise: { ts: (s, a) => E.cancelRaise(s, ...a), prep: filingsState,
    cases: (s) => [...Object.keys(s.raises ?? {}).slice(0, 2).map((b) => [b]), ["9999999999"]] },
  // a raise closed early: half in or not, the groundbreaking refused (a building standing) or taken
  closeRaiseNow: { ts: (s, a) => E.closeRaiseNow(s, parcels, ...a),
    prep: (x) => { filingsState(x); for (const r of Object.values(x.raises ?? {})) r.committed = rand() < 0.3 ? { local: 1e6 } : { local: 4e6, ff: Math.round(4e6 * rand()) };
      // one raise on bare dirt (the groundbreaking can go ahead), the other on a standing building (refused)
      const b = Object.keys(x.raises ?? {})[0]; if (b) x.built[b] = { class: "land", bldgArea: 0, floors: 0, yearBuilt: 0 }; },
    cases: (s) => [...Object.keys(s.raises ?? {}).map((b) => [b]), ["9999999999"]] },
  // an owner's call hung up on: inbound with an ask, refused, outbound, no ask
  hangUpOnCall: { noWhy: true, ts: (s, a) => ({ s: E.hangUpOnCall(s, ...a) }),
    prep: (x) => { offPrep(x); for (const a of Object.values(x.approaches ?? {})) { const v = rand(); if (v < 0.5) { a.inbound = true; a.ask ??= 2e6; } else if (v < 0.6) { a.inbound = true; delete a.ask; } } },
    cases: (s) => [...Object.keys(s.approaches ?? {}).slice(0, 6).map((b) => [b]), ["9999999999"]] },
  fileTaxAppeal: { ts: (s, a) => E.fileTaxAppeal(s, parcels, ...a), prep: filingsState,
    cases: (s) => [...ownSome(s).map((b) => [b]), ["9999999999"]] },
  // zoning.ts: a variance applied for (the envelope asked, or the default), and a landmarking contested
  fileVariance: { ts: (s, a) => E.fileVariance(s, parcels, ...a), prep: zoningState,
    cases: (s) => [...Object.keys(s.holdings ?? {}).slice(0, 3).flatMap((b) => [[b], [b, 9], [b, 0.5]]), ["9999999999"]] },
  contestLandmark: { ts: (s, a) => E.contestLandmark(s, parcels, ...a), prep: zoningState,
    cases: (s) => [...Object.keys(s.landmarkCalendar ?? {}).slice(0, 5).map((b) => [b]), ...ownSome(s).map((b) => [b])] },
  taxAppealQuote: { read: true, refused: (r) => r === null, ts: (s, [b]) => E.taxAppealQuote(s, parcels, b), prep: filingsState, cases: (s) => ACTIONS.fileTaxAppeal.cases(s) },
};
