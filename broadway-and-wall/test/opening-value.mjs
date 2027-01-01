// THE BUILD DESK'S "SOLD AT OPENING" IS WHAT THE ENGINE THEN APPRAISES THE BUILDING AT. `openingValue` (dev.rs
// opening_value) values the finished scheme before the ground breaks. This starts jobs, runs each to its opening, and
// holds the read, asked on that month's market, to the appraisal of the building that opened and to the as-complete one
// the engine filed that day (devmonth.rs deliver). The read leaves the state as it was, and an empty building is worth less than a let one.
//
//   RS_TYPED=<dir> node test/opening-value.mjs
import { rsEngine } from "./rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const E = await rsEngine();
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const M = (n) => `$${(n / 1e6).toFixed(2)}M`;
let seen = 0, off = 0, late = 0, moved = 0, dear = 0, asked = 0;
const kinds = new Set(), shares = [];
for (const [run, city] of [[12007, 7], [4242, 11], [1, 3], [2, 5]]) {
  const { parcels: P, adjacency: adj } = makeCity("somewhere", city, { size: "town", density: "village", streets: "natural" });
  const bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 80_000_000), P, bbls);
  E.loadTown(P, adj);
  const jobs = {};
  const had = (use) => Object.values(jobs).filter((j) => j.use === use).length;
  for (let m = 0; m < 44; m++) {
    // lots for sale in the first year, a different use each time where the zoning lets it
    if (m < 12) for (const l of [...g.listings]) {
      const n = Object.keys(jobs).length;
      if (n >= 5) break;
      const rec = E.resolveRec(P, g, l.bbl);
      if (rec?.class !== "land" || rec.bldgArea > 0 || l.ask > 4e6) continue;
      const use = ["retail", "multifamily", "industrial", "office"].filter((u) => !E.zoneUseBar(rec, u, g.econ)).sort((a, b) => had(a) - had(b))[0];
      if (!use) continue;
      const b = E.buyListing(g, P, l.bbl, "cash", 1);
      if (b.err) continue;
      const args = [l.bbl, use, Math.min(3, E.maxFloorsFor(rec, 0.5, use)), 0.5, "gmp", undefined, {}, undefined, n % 2 ? 0.75 : 0.5];
      const plan = E.planDevelopment(b.s, P, ...args);
      if (!plan) continue;
      const before = E.netWorth(b.s, P), v = E.openingValue(b.s, P, l.bbl, plan);
      asked++;
      const again = E.planDevelopment(b.s, P, ...args);
      if (E.netWorth(b.s, P) !== before || JSON.stringify(again) !== JSON.stringify(plan) || E.resolveRec(P, b.s, l.bbl).class !== "land") moved++;
      const whenLet = plan.stabNoi / (plan.exitYield / 100);
      // (an empty building on a lot worth more than it is a lot to clear, and letting it is what stands in the way: 1% for the closing)
      const lot = E.ownedHoldingValue(b.s, P, b.s.holdings[l.bbl]);
      if (!(v?.value > 0) || !(v.value < whenLet || v.value <= 1.01 * lot)) dear++;
      shares.push(v.value / whenLet);
      const st = E.startDevelopment(b.s, P, ...args);
      if (st.err) continue;
      g = st.s;
      g.holdings[l.bbl].autoLease = false;   // opens empty: nothing signed while it is built
      E.touched?.(g);
      jobs[l.bbl] = { plan, use, lot: g.holdings[l.bbl].costBasis };
    }
    g = E.advanceMonth(g, P, bbls, adj);
    for (const r of g.builtRecords ?? []) {
      const j = jobs[r.bbl];
      if (!j || j.done) continue;
      j.done = true;
      if ((g.holdings[r.bbl]?.tenants ?? []).length) continue;
      // (asked of the lot as it stood before the work: assessed without it)
      const h = g.holdings[r.bbl], assessed = h.assessed;
      h.assessed = assessed - (h.costBasis - j.lot); E.touched?.(g);
      const v = E.openingValue(g, P, r.bbl, { ...j.plan, costTotal: h.costBasis - j.lot, taxAbate: h.taxAbate ? j.plan.taxAbate : null });
      h.assessed = assessed; E.touched?.(g);
      // ...and the building that opened, appraised in the same month end's market (the record is from earlier in the month)
      g.holdings[r.bbl] = { ...structuredClone(h), yrApprV: undefined, yrApprY: undefined, yrApprM: undefined, costBasis: 0, swapGain: undefined, ...(h.occ !== undefined ? { occ: 0 } : {}) };
      E.touched?.(g);
      const now = E.ownedHoldingValue(g, P, g.holdings[r.bbl]);
      g.holdings[r.bbl] = h; E.touched?.(g);
      seen++; kinds.add(j.use);
      const wrong = Math.abs(v.value / now - 1) > 0.01, apart = Math.abs(v.value / r.appraised - 1) > 0.05;
      if (wrong) off++; if (apart) late++;
      if (wrong || apart) { console.log(`     ${j.use} ${r.bbl}: read ${M(v.value)}, the building ${M(now)}, its record ${M(r.appraised)}`); }
    }
  }
}
// LEASED, ON LAND WORTH MORE THAN ITS RENTS (owner, 2027-01-01): one floor on the dearest lots for sale, of the use that earns the
// least against the land. The desk's
// worth of it leased (Build.tsx afterTax: the income, and `siteShare` of the step up to `site`) is held to the engine's
// appraisal of the building that opens there, filled as the plan fills it.
let dearLots = 0; const gaps = [];
for (const [run, city] of [[7, 9], [7, 11]]) {
  const { parcels: P, adjacency: adj } = makeCity("somewhere", city, { size: "city", density: "metropolis", streets: "natural" });
  const bbls = Object.keys(P);
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run, P, 400_000_000), P, bbls);
  E.loadTown(P, adj);
  const jobs = [];
  const lots = g.listings.filter((l) => { const r = E.resolveRec(P, g, l.bbl); return r?.class === "land" && !(r.bldgArea > 0); })
    .sort((a, b) => b.ask / P[b.bbl].lotArea - a.ask / P[a.bbl].lotArea).slice(0, 4);
  for (const l of lots) {
    const b = E.buyListing(g, P, l.bbl, "cash", 1);
    if (b.err) continue;
    const at = (use) => { const args = [l.bbl, use, 1, 0.5, "gmp", undefined, {}, undefined, 0], plan = E.planDevelopment(b.s, P, ...args), v = plan && E.openingValue(b.s, P, l.bbl, plan);
      return { args, plan, v, over: v ? v.site / (plan.stabNoi / (plan.exitYield / 100)) : 0 }; };
    const { args, plan, v, over } = ["multifamily", "retail", "office", "industrial"].map(at).sort((a, b) => b.over - a.over)[0];
    if (!(over > 1)) continue;
    const st = E.startDevelopment(b.s, P, ...args);
    if (st.err) { console.log("     " + st.err); continue; }
    g = st.s; E.touched?.(g); jobs.push({ bbl: l.bbl, plan, v });
  }
  for (let m = 0; m < 30 && jobs.some((j) => !j.done); m++) {
    g = E.advanceMonth(g, P, bbls, adj);
    for (const j of jobs) if (!j.done && g.built?.[j.bbl] && !g.developments[j.bbl]) {
      j.done = true;
      const h = g.holdings[j.bbl], own = j.plan.stabNoi / (j.plan.exitYield / 100), desk = own + j.v.siteShare * (j.v.site - own);
      // (filled, and past its first lease-up, in the market the plan was read on)
      g.holdings[j.bbl] = { ...structuredClone(h), yrApprV: undefined, yrApprY: undefined, yrApprM: undefined, costBasis: 0, swapGain: undefined, ...(j.plan.use === "multifamily" || h.occ !== undefined ? { occ: 0.95 } : {}), deliveredM: g.month - 60 };
      E.touched?.(g);
      const now = E.ownedHoldingValue(g, P, g.holdings[j.bbl]);
      g.holdings[j.bbl] = h; E.touched?.(g);
      dearLots++; gaps.push(desk / now - 1);
      console.log(`     ${j.bbl}: rents worth ${M(own)}, land ${M(j.v.site)}, the desk leased ${M(desk)}, empty ${M(j.v.value)}; the building ${M(now)} once leased`);
    }
  }
}
check(dearLots >= 1, `${dearLots} small buildings on dear land opened`);
check(gaps.every((x) => Math.abs(x) < 0.25), `leased, each is read within 25% of what it is appraised at a year or two on (${gaps.map((x) => `${x < 0 ? "" : "+"}${Math.round(100 * x)}%`).join(", ")})`);
shares.sort((a, b) => a - b);
const pct = (x) => `${Math.round(100 * x)}%`;
check(asked >= 6, `${asked} schemes asked; sold empty they bring ${pct(shares[0])} to ${pct(shares.at(-1))} of their let value, ${pct(shares[shares.length >> 1])} at the middle`);
check(dear === 0, `every one is worth less empty than let (${dear} not)`);
check(moved === 0, `asking changes nothing (${moved} did)`);
check(seen >= 5 && kinds.size >= 2, `${seen} opened empty (${[...kinds].join(", ")})`);
check(off === 0, `the read is the opened building's own appraisal, within 1% (${off} not)`);
// (the record is struck the day it opens, and the rest of the month can still move its market: of 30 opened in six towns, 20 were
// the read to the dollar, and one shed was past 5%. One building decided this line before)
check(late <= seen / 10, `the opening day's record is within 5% of it, but for one in ten whose market moved later that month (${late} of ${seen})`);
console.log(bad ? `\nopening-value: ${bad} failed` : "\nopening-value: ok");
process.exit(bad ? 1 : 0);
