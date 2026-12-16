// THE PLAYER'S ACTIONS IN RUST, land assembly (actions.ts; engine-rs actions/assembly.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { adjacency, bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

const bare = (b) => parcels[b] && parcels[b].class === "land" && !(parcels[b].bldgArea > 0);
/** Chains of three touching vacant lots in the city (the sites a player could assemble). */
const CHAINS = (() => {
  const out = [];
  for (const a of bbls) {
    if (!bare(a)) continue;
    const b = (adjacency[a] ?? []).find(bare);
    if (!b) continue;
    const c = (adjacency[b] ?? []).find((x) => x !== a && bare(x));
    out.push(c ? [a, b, c] : [a, b]);
    if (out.length >= 40) break;
  }
  return out;
})();

// THE ASSEMBLY STATES: touching vacant lots of yours (two or three, one already folded into another), some with a loan
// (and a mezz), one on the market, under construction, landmarked, ground-leased, its land sold, a lot that does not
// touch, a facility holding them, too little cash for the filing
function assemblyPrep(x) {
  const proto = Object.values(x.holdings ?? {})[0];
  if (!proto) return;
  const loanOf = Object.values(x.holdings).find((h) => h.loan)?.loan;
  const own = (b) => {
    x.holdings[b] = { ...JSON.parse(JSON.stringify(proto)), bbl: b, tenants: [], loan: null, costBasis: Math.round(5e5 + rand() * 3e6), boughtM: x.month - 1 - Math.floor(rand() * 30) };
    delete x.holdings[b].sale; delete x.holdings[b].mezz; delete x.holdings[b].groundRentOut; delete x.holdings[b].groundLeased;
  };
  const chains = CHAINS.filter((c) => c.every((b) => !x.holdings[b]));
  for (let k = 0; k < Math.min(4, chains.length); k++) {
    const c = chains[Math.floor(rand() * chains.length)];
    if (c.some((b) => x.holdings[b])) continue;
    for (const b of c) own(b);
    const u = rand();
    if (u < 0.2 && loanOf) { x.holdings[c[0]].loan = { ...loanOf, balance: Math.round(2e5 + rand() * 6e5) }; if (rand() < 0.4) x.holdings[c[0]].mezz = { ...loanOf, balance: 1e5 }; }
    else if (u < 0.3) x.holdings[c[1]].sale = { ask: 2e6, listedM: x.month - 1, mode: "marketed" };
    else if (u < 0.36) (x.landmarks ??= {})[c[0]] = x.month - 3;
    else if (u < 0.42) (x.groundLeases ??= {})[c[0]] = { bbl: c[0], startM: x.month - 2, endM: x.month + 900, rentYr: 1e5, openRentYr: 1e5, stepPct: 0.1, stepEveryM: 60, lastStepM: x.month - 2, tenant: "x", use: "office", sf: 1e4, floors: 3 };
    else if (u < 0.48) x.holdings[c[0]].groundRentOut = { holder: "x", rentYr: 1e5, stepPct: 0.1, startM: x.month - 2, endM: x.month + 900, lastStepM: x.month - 2, price: 1e6 };
    else if (u < 0.6 && c.length === 3) (x.merged ??= {})[c[2]] = c[1];
  }
  if (rand() < 0.25) x.cash = 2000;
  if (rand() < 0.2 && x.facility) x.facility.bbls = [...new Set([...x.facility.bbls, ...held(x).slice(-2)])];
}
const mine = (s) => held(s).filter(bare);
/** Pairs and trios of your lots to fold: touching ones, a lot and one that does not touch, and a lot on its own. */
const assembleCases = (s) => {
  const m = mine(s), out = [];
  for (const a of m) {
    const t = (adjacency[a] ?? []).filter((b) => s.holdings[b]);
    if (t.length) { out.push([[a, t[0]]], [[a, t[0]], { payoff: true }]); if (t.length > 1) out.push([[a, ...t]]); }
  }
  if (m.length > 1) out.push([[m[0], m[m.length - 1]]]);
  out.push([[m[0] ?? held(s)[0] ?? "x"]], [[held(s)[0] ?? "x", OTHER[0]]]);
  return out.slice(0, 14);
};
const someSite = (s) => [...new Set([...mine(s), ...held(s).slice(0, 3), ...Object.keys(s.merged ?? {}), ...OTHER])];
const q = (ts, cases) => ({ read: true, noWhy: true, ts, cases, prep: assemblyPrep });

export default {
  // actions.ts: the reads the interface makes of a site
  assemblagePressure: q((s, [b]) => E.assemblagePressure(s, adjacency, b), (s) => [...someSite(s), ...s.listings.slice(0, 4).map((l) => l.bbl)].map((b) => [b])),
  mergeCost: q((s, [n]) => E.mergeCost(s, n), () => [[1], [2], [3], [7]]),
  // siteDeeds: answered here (assembly.rs); its cases are queries.mjs's (merged children, a bbl not in the town)
  siteLotArea: q((s, [b]) => E.siteLotArea(s, parcels, b), (s) => someSite(s).map((b) => [b])),
  hasOwnedSiteNeighbor: q((s, [b]) => E.hasOwnedSiteNeighbor(s, adjacency, b), (s) => someSite(s).map((b) => [b])),
  contiguousOwnedRoots: q((s, [b]) => E.contiguousOwnedRoots(s, adjacency, b), (s) => someSite(s).map((b) => [b])),
  assemblyPayoff: q((s, [bs]) => E.assemblyPayoff(s, bs), (s) => [[mine(s)], [held(s)], [mine(s).slice(0, 1)]]),
  // actions.ts assembleLots: lots folded into one site (done; blocked by a building, a listing, a loan, a landmark, a
  // ground lease, the land sold; not touching; one lot; short of the filing), and with their loans retired
  assembleLots: {
    ts: (s, a) => E.assembleLots(s, parcels, adjacency, ...a),
    cases: (s) => assembleCases(s),
    prep: assemblyPrep,
  },
};
