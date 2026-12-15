// THE PLAYER'S ACTIONS IN RUST, a renovation (actions.ts startRenovation; engine-rs actions/renovation.rs): this
// module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { E, held, OTHER, parcels, rand } from "./common.mjs";

// THE RENOVATION STATES: your buildings worn and emptied (so the job can start), still leased past a third, already in
// good condition, already under way, ground-leased; too little cash and line for the job
function renoPrep(x) {
  for (const h of Object.values(x.holdings ?? {})) {
    const u = rand();
    if (u < 0.45) { h.condition = rand() < 0.5 ? "worn" : "standard"; h.tenants = h.tenants.slice(0, rand() < 0.5 ? 0 : 1); if (rand() < 0.5) h.occ = 0.2; }
    else if (u < 0.55) h.condition = "good";
    else if (u < 0.62) h.renovatingUntilM = x.month + 3;
    else if (u < 0.68) h.groundLeased = true;
    else h.condition = "worn";
  }
  if (rand() < 0.25) { x.cash = 1000; if (x.loc) x.loc.balance = 1e12; }
}

export default {
  startRenovation: {
    ts: (s, a) => E.startRenovation(s, parcels, ...a),
    cases: (s) => [...held(s), ...OTHER].map((b) => [b]),
    prep: renoPrep,
  },
};
