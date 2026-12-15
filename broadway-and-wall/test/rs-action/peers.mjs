// THE PLAYER'S ACTIONS IN RUST, peers.ts's ranking of the town against its real peers (engine-rs actions/peers.rs):
// this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, pick, rand } from "./common.mjs";

export default {
  // inside the record's years and past it (projected), on a world missing the nation's own series, and with a
  // record too short to read ten years back
  cityRankings: {
    read: true, noWhy: true, copies: 4,
    ts: (s, [n]) => E.cityRankings(s, n),
    cases: () => [["Our Town"], [""]],
    prep: (x) => {
      x.month = pick([0, 37, 150, 290, 410, 700, 1300]);
      const e = x.econ;
      for (const k of ["nat", "natWageIdx", "natCpi", "wage0", "priceLevel", "effRentIdx", "population", "unemployment"]) if (rand() < 0.25) delete e[k];
      if (rand() < 0.3) e.history = e.history.slice(-5);
      else if (rand() < 0.3 && e.history.length) e.history = Array.from({ length: 130 }, (_, i) => ({ ...e.history[0], population: i === 0 && rand() < 0.5 ? 0 : 3e5 + 1e3 * i }));
    },
    tag: (r) => (r.rows.some((x) => x.projected) ? "projected" : "record"),
  },
};
