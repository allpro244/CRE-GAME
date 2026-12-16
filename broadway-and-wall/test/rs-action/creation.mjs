// A NEW GAME AND A SAVE RESUMED IN RUST (engine-rs actions/creation.rs): sim.ts newGame on the town (a few seeds,
// cheques and setups, on the opening state only: it is the same call on any), and save.ts prepareSaveForResume on
// each state (the save resumed, read only; a save from an older version answers in TypeScript).
import { E, parcels, appWhere, city, replacer } from "./common.mjs";

export default {
  newGame: {
    // a new game has no refusal: there is no other side to see
    oneSided: true,
    ts: (_s, a) => ({ s: E.newGame(a[0], parcels, a[1], a[2] ?? undefined, a[3] ?? undefined) }),
    cases: (s) => (s.month > 0 ? [] : [[s.seed + 1, 3_000_000, null, appWhere(city) ?? null], [s.seed + 2, 2_500_000, { sandbox: true }, null], [s.seed + 3, 1_000_000, { inherit: 2, home: "core" }, appWhere(city) ?? null]]),
  },
  prepareSaveForResume: {
    read: true, noWhy: true,
    // the resumed state as a crossing writes it (its typed columns as { __ta, b64 })
    ts: (s) => JSON.parse(JSON.stringify(E.prepareSaveForResume(s), replacer)),
    // a save of this version (the fuzz jitters every number, the version too; an older one migrates in TypeScript)
    cases: (s) => (s.v === 40 ? [[]] : []),
  },
};
