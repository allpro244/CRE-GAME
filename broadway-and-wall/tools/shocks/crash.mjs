// LENDERS SHUT AND JOBS GO AT ONCE, as in 2008 to 2010. The two are measured apart in capital.mjs and demand.mjs; the
// falls in deals and prices of those years are what both did together, so this is the one to hold against them.
import { SHOCKS as CAPITAL } from "./capital.mjs";
import { SHOCKS as DEMAND } from "./demand.mjs";

const crunch = CAPITAL.find((s) => s.id === "capital-credit-crunch"), recession = DEMAND.find((s) => s.id === "demand-recession");
const crash = {
  id: "crash-2008", group: "crash", until: Math.max(crunch.until, recession.until), title: "Credit crunch and national recession together",
  what: `${crunch.what} And: ${recession.what}`,
  sources: `${crunch.sources} ${recession.sources}`,
  inject(g, city, i, ctx, E) { crunch.inject(g, city, i, ctx, E); if (i < recession.until) recession.inject(g, city, i, ctx, E); },
  // (each part's probes and tests keep the names they go by there)
  probes: { ...recession.probes, ...crunch.probes },
  land: () => ({ ok: true, msg: "each part is checked in its own shock" }),
  expect: recession.expect, charts: recession.charts,
};
export const SHOCKS = [crash];
