// THE PLAYER'S ACTIONS IN RUST, the firms' reads (rivals.ts; engine-rs actions/rivals.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps. Read only. A firm is passed by its id.
import { E, held, OTHER, parcels, rand, rec } from "./common.mjs";

// firms running their plant hard and gently, a firm failed, the street's dry powder history
function rivalsPrep(x) {
  for (const r of x.rivals ?? []) { const u = rand(); if (u < 0.3) r.condIdx = 0.5 + rand() * 0.45; else if (u < 0.4) delete r.condIdx; }
  if (x.rivals?.length && rand() < 0.3) x.rivals[0].failedM = x.month - 1;
  if (rand() < 0.4) x.dryHist = [3e8, 4e8, 2e8, 5e8].slice(0, 1 + Math.floor(rand() * 4));
}
const firm = (s, id) => (s.rivals ?? []).find((r) => r.id === id);
const ids = (s) => [...(s.rivals ?? []).slice(0, 8).map((r) => r.id)];
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: rivalsPrep });

export default {
  rivalCondition: q((s, [id]) => E.rivalCondition(firm(s, id)), (s) => ids(s).map((id) => [id])),
  assetGrade: q((s, [id, b]) => E.assetGrade(firm(s, id), rec(s, b)), (s) => (s.rivals ?? []).slice(0, 6).flatMap((r) => [...r.bbls.slice(0, 2), OTHER[1]].filter(Boolean).map((b) => [r.id, b]))),
  gradeOf: q((s, [b]) => E.gradeOf(s, rec(s, b)), (s) => [...(s.rivals ?? []).flatMap((r) => r.bbls.slice(0, 1)).slice(0, 8), ...held(s).slice(0, 2), ...OTHER].map((b) => [b])),
  livingRivals: q((s) => E.livingRivals(s), () => [[]]),
  markRival: q((s, [id]) => E.markRival(s, parcels, firm(s, id)), (s) => ids(s).map((id) => [id])),
  marketAppetite: q((s) => E.marketAppetite(s), () => [[]]),
  firmEntryPitch: q((s) => E.firmEntryPitch(s), () => [[]]),
};
