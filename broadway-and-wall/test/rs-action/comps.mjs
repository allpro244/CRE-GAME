// THE PLAYER'S ACTIONS IN RUST, the street's record (comps.ts; engine-rs actions/comps.rs): this module's entries in
// test/rs-action.mjs's ACTIONS. Read only, on the states a played game leaves (its comps, its sales tape, your rents).
import { E, rand } from "./common.mjs";

// a played game's record, and one thinned to two comps a class (under compStats' three)
function compsPrep(x) {
  if (rand() < 0.3) x.comps = (x.comps ?? []).filter((_, i) => i % 9 === 0);
  if (rand() < 0.3) for (const c of x.comps ?? []) if (rand() < 0.3) c.distress = true;
}
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: compsPrep });
const CLS = ["office", "retail", "multifamily", "industrial", "land", "house"];

export default {
  compStats: q((s, a) => E.compStats(s, ...a), () => CLS.flatMap((c) => [[c], [c, 12], [c, 120]])),
  salesYear: q((s, a) => E.salesYear(s, ...a), () => [[], ["office"], ["land"], ["retail"], ["multifamily"]]),
  compFlows: q((s, a) => E.compFlows(s, ...a), () => [[], [12], [240]]),
  portfolioIndustries: q((s) => E.portfolioIndustries(s), () => [[]]),
};
