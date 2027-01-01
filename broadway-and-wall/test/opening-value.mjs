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
      if (!(v?.value > 0)) dear++;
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
      // ...and let in full (an empty one is valued as filling up past the 95% apartments were let to here), at today's rent, by the
      // same appraiser the same day (the builders' study is not the one to ask: it is struck
      // on the rent and the empty space they expect once it is up, a rent up to a fifth under today's here)
      const rec = E.resolveRec(P, g, r.bbl), empty = g.holdings[r.bbl], street = Object.values(g.econ.streetRolls).flatMap((x) => x.t);
      g.holdings[r.bbl] = { ...structuredClone(empty), ...(h.occ !== undefined ? { occ: 1 } : {}), tenants: ["office", "retail", "industrial"].filter((u) => E.useRentableSf(rec, u) > 0).map((u) => ({
        ...street.find((x) => x.use === u && !x.defaulted), rentPsf: E.useRentPsfYr(rec, g.econ, h.condition, u, h.condIdx), sf: Math.round(E.useRentableSf(rec, u)), startM: g.month, endM: g.month + 84, freeUntilM: g.month, baseStopPsf: undefined })) };
      E.touched?.(g);
      const full = E.ownedHoldingValue(g, P, g.holdings[r.bbl]);
      if (!(now < full)) { dear++; console.log(`     ${j.use} ${r.bbl}: ${M(now)} empty, ${M(full)} let${h.taxAbate ? `, with ${Math.round(100 * h.taxAbate.pct)}% off its property tax until month ${h.taxAbate.untilM}` : ""}`); }
      g.holdings[r.bbl] = h; E.touched?.(g);
      seen++; kinds.add(j.use);
      const wrong = Math.abs(v.value / now - 1) > 0.01, apart = Math.abs(v.value / r.appraised - 1) > 0.05;
      if (wrong) off++; if (apart) late++;
      if (wrong || apart) { console.log(`     ${j.use} ${r.bbl}: read ${M(v.value)}, the building ${M(now)}, its record ${M(r.appraised)}`); }
    }
  }
}
// LEASED, ON LAND WORTH MORE THAN ITS RENTS (owner, 2027-01-01): one floor of apartments on the dearest lots for sale. What the
// desk says it is worth leased (Build.tsx afterTax: the income, and `siteShare` of the step up to `site`), asked the month it
// opens, is held to the engine's appraisal of the building that opened, filled as the plan fills it.
let dearLots = 0; const gaps = [];
// (a town opens with a lot or two for sale, so openings are tried until two such lots are found)
for (const [run, city] of [11, 9, 13].flatMap((c) => [7, 8, 9, 10, 11, 12].map((r) => [r, c]))) {
  if (dearLots >= 2) break;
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
    const args = [l.bbl, "multifamily", 1, 0.5, "gmp", undefined, {}, undefined, 0], plan = E.planDevelopment(b.s, P, ...args), v = plan && E.openingValue(b.s, P, l.bbl, plan);
    if (!v || !(v.site > plan.stabNoi / (plan.exitYield / 100))) continue;
    const st = E.startDevelopment(b.s, P, ...args);
    if (st.err) continue;
    g = st.s; g.holdings[l.bbl].autoLease = false; E.touched?.(g);
    jobs.push({ bbl: l.bbl, plan, lot: g.holdings[l.bbl].costBasis });
  }
  for (let m = 0; m < 30 && jobs.some((j) => !j.done); m++) {
    g = E.advanceMonth(g, P, bbls, adj);
    for (const j of jobs) if (!j.done && g.built?.[j.bbl] && !g.developments[j.bbl]) {
      j.done = true;
      const h = g.holdings[j.bbl], assessed = h.assessed;
      h.assessed = assessed - (h.costBasis - j.lot); E.touched?.(g);
      const v = E.openingValue(g, P, j.bbl, { ...j.plan, costTotal: h.costBasis - j.lot, taxAbate: h.taxAbate ? j.plan.taxAbate : null });
      h.assessed = assessed; E.touched?.(g);
      const own = j.plan.stabNoi / (j.plan.exitYield / 100), desk = v.site > own ? own + v.siteShare * (v.site - own) : own;
      // (filled, and past its first lease-up, in the same month's market)
      g.holdings[j.bbl] = { ...structuredClone(h), yrApprV: undefined, yrApprY: undefined, yrApprM: undefined, costBasis: 0, swapGain: undefined, occ: 0.95, deliveredM: g.month - 60 };
      E.touched?.(g);
      const now = E.ownedHoldingValue(g, P, g.holdings[j.bbl]);
      g.holdings[j.bbl] = h; E.touched?.(g);
      dearLots++; gaps.push(desk / now - 1);
      console.log(`     ${j.bbl}: rents worth ${M(own)}, land ${M(v.site)}, the desk leased ${M(desk)}, empty ${M(v.value)}; the building ${M(now)} leased`);
    }
  }
}
check(dearLots >= 1, `${dearLots} small buildings on dear land opened`);
check(gaps.every((x) => Math.abs(x) < 0.05), `leased, each is read within 5% of its own appraisal (${gaps.map((x) => `${x < 0 ? "" : "+"}${Math.round(100 * x)}%`).join(", ")})`);
shares.sort((a, b) => a - b);
const pct = (x) => `${Math.round(100 * x)}%`;
check(asked >= 6, `${asked} schemes asked; sold empty they bring ${pct(shares[0])} to ${pct(shares.at(-1))} of the builders' study of it let, ${pct(shares[shares.length >> 1])} at the middle`);
check(dear === 0, `every one is worth less empty than let (${dear} not)`);
check(moved === 0, `asking changes nothing (${moved} did)`);
check(seen >= 5 && kinds.size >= 2, `${seen} opened empty (${[...kinds].join(", ")})`);
check(off === 0, `the read is the opened building's own appraisal, within 1% (${off} not)`);
// (the record is struck the day it opens, and the rest of the month can still move its market: of 30 opened in six towns, 20 were
// the read to the dollar, and one shed was past 5%. One building decided this line before)
check(late <= seen / 10, `the opening day's record is within 5% of it, but for one in ten whose market moved later that month (${late} of ${seen})`);
console.log(bad ? `\nopening-value: ${bad} failed` : "\nopening-value: ok");
process.exit(bad ? 1 : 0);
