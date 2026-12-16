// THE PLAYER'S ACTIONS IN RUST, who owns what: the owner cards and the register (engine-rs actions/owners.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

/** States for the owner cards: firms with a record against you (deals, beats, insults), one stressed, one failed; holders cold, insulted, dealt with; a lot the city took. */
function ownerState(x) {
  const m = x.month;
  for (const r of (x.rivals ?? []).slice(0, 6)) {
    if (rand() < 0.5) (x.street ??= {})[r.id] = { deals: Math.floor(rand() * 3), beats: Math.floor(rand() * 2), insults: Math.floor(rand() * 3), lastM: m - 2 };
    if (rand() < 0.2) r.stressMs = 1 + Math.floor(rand() * 4);
  }
  if ((x.rivals ?? []).length > 6 && rand() < 0.4) x.rivals[6].failedM = m - 1;
  for (const b of bbls.filter((_, i) => i % 157 === 11).slice(0, 6)) {
    const h = E.holderOf(x, parcels, b);
    if (!h) continue;
    const v = rand();
    (x.holderRel ??= {})[h.id] = v < 0.3 ? { coldUntilM: m + 5, offences: 2 } : v < 0.6 ? { deals: Math.floor(1 + rand() * 4) } : { offences: 1 };
  }
  for (const b of bbls.filter((_, i) => i % 211 === 7).slice(0, 2)) if (rand() < 0.6) (x.civicLand ??= {})[b] = { kind: rand() < 0.5 ? "park" : "station", fromM: m - 1 };
}
const someLots = (s) => [...held(s).slice(0, 1), ...OTHER, ...bbls.filter((_, i) => i % 157 === 11).slice(0, 6), ...Object.keys(s.civicLand ?? {}).slice(0, 2), ...(s.rivals ?? []).slice(0, 3).flatMap((r) => r.bbls.slice(0, 1)), "0-none"];

export default {
  ownerAt: { read: true, refused: (r) => r === null, ts: (s, [b]) => E.ownerAt(s, parcels, b), prep: ownerState, cases: (s) => someLots(s).map((b) => [b]) },
  ownerById: { read: true, refused: (r) => r === null, ts: (s, [id]) => E.ownerById(s, parcels, id), prep: ownerState,
    cases: (s) => [...(s.rivals ?? []).slice(0, 4).map((r) => r.id), ...someLots(s).map((b) => E.holderOf(s, parcels, b)?.id).filter(Boolean).slice(0, 4), "nobody"].map((id) => [id]) },
  // the whole register, ranked by assets: on a jittered copy most marks are NaN, so the order is V8's TimSort's own
  // (firmops::js_sort_by); the index is struck per state in both (ownership.ts keeps it per state object)
  allOwners: { read: true, noWhy: true, ts: (s) => E.allOwners(s, parcels), prep: ownerState, cases: () => [[]],
    tag: (r) => `${r.length > 200 ? "200+" : "under 200"} owners, ${r.some((o) => o.failedM !== undefined) ? "a failed firm" : "no failed firm"}, ${r.some((o) => !Number.isFinite(o.sheet.assets)) ? "NaN marks" : "all marked"}` },
  ownerIndex: { read: true, noWhy: true, ts: (s) => { const i = E.ownerIndex(s, parcels); return { books: [...i.books.entries()], rivals: [...i.rivals.keys()] }; }, cases: () => [[]] },
};
