// THE OWNER'S KEEP VALUE (competitor rebuild step 6.06; defects D4, D5).
//
// A firm that owns a building values keeping it on its own clock: the hold it
// has LEFT (its planned hold less the years it has held the deed), inside the
// term of the fund that bought it (firmMind.ts deedEndM), never a fresh hold
// (plans.ts sellYears). And it prices the plans its mandate has on the town's
// parcels, so a converter's number for what it owns carries the conversion
// (propmarket.ts sellerTerms passes parcels). A bid passes no clock: a buyer's
// hold starts the day it buys, on its current fund, so bidding is unchanged.
//
// It plays a town, then reads every firm's built deeds: the years each sell
// plan prices, the bid's years, and evergreen money that converts nothing
// (unmoved). It reports the share of deeds whose keep reserve is at or under
// the broker's value (conveyedValue: the review's list test) before and after.
// No draw of its own.
//
//   pnpm engine && node test/keep-value.mjs        (SEED=7919 STEPS=12)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const SEED = Number(process.env.SEED ?? 7919);
const STEPS = Number(process.env.STEPS ?? 12);
process.env.BW_SIZE ??= "town";

let bad = 0;
const check = (ok, msg) => { if (!ok) { if (bad < 20) console.log(`  FAIL  ${msg}`); bad++; } return ok; };
const SELLS = new Set(["hold", "lease_up_sell", "reposition"]);

const C = loadCity(0, E.normalizeParcels), P = C.parcels;
let g = E.firstListings(E.newGame(SEED, P), P, C.bbls);
for (let i = 0; i < STEPS; i++) g = E.advanceQuarter(g, P, C.bbls, C.adjacency);

let deeds = 0, sellPlans = 0, bids = 0, still = 0, listNew = 0, listOld = 0, converts = 0, heldYrs = 0;
const ratio = {};
for (const r of E.livingRivals(g)) {
  const m = r.mind;
  if (!m) continue;
  for (const b of r.bbls) {
    if (g.holdings[b] || g.listings.some((l) => l.bbl === b)) continue;
    const rec = E.resolveRec(P, g, b);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const grade = E.assetGrade(r, rec);
    const v = E.conveyedValue(g, rec, b, false, grade);
    if (!(v > 0)) continue;
    const view = E.dealView(g, rec, b, Math.max(1, v), grade);
    if (!view) continue;
    deeds++;
    const who = `month ${g.month} ${r.name} ${b}`;
    const heldM = E.deedHeldM(g, r, b), endM = E.deedEndM(g, r, b);
    heldYrs += heldM / 12;
    // THE OWNER'S YEARS: what is left of the hold, inside its deed's own fund
    const own = E.bestPlan(g, P, r, rec, view, { owner: true, heldM, endM });
    if (own && SELLS.has(own.plan) && own.inputs.years !== null && m.holdYears !== null) {
      sellPlans++;
      let want = Math.round(m.holdYears - heldM / 12);
      if (endM !== undefined) want = Math.min(want, Math.floor((endM - g.month) / 12));
      want = Math.max(1, want);
      check(own.inputs.years === want, `${who}: owner's ${own.plan} prices ${own.inputs.years} years, its hold left is ${want} (held ${heldM} months, hold ${m.holdYears}, end ${endM})`);
    }
    if (own?.plan === "convert") converts++;
    // THE BID'S YEARS: a fresh hold on its current fund, as before
    const bid = E.bestPlan(g, P, r, rec, view);
    if (bid && SELLS.has(bid.plan) && bid.inputs.years !== null && m.holdYears !== null) {
      bids++;
      let want = Math.round(m.holdYears);
      if (m.horizon.kind === "closed_end") want = Math.min(want, Math.floor((m.horizon.endM - g.month) / 12));
      check(bid.inputs.years === Math.max(1, want), `${who}: a bid prices ${bid.inputs.years} years, a fresh hold is ${Math.max(1, want)}`);
    }
    // BEFORE: no parcels, a fresh hold on the current fund (the deed's own pin and purchase forgotten)
    const rOld = { ...r, heldSince: { ...(r.heldSince ?? {}), [b]: g.month }, deedFundM: undefined };
    const neu = E.sellerTerms(g, P, r, rec, b, v, "voluntary", grade);
    const old = E.sellerTerms(g, undefined, rOld, rec, b, v, "voluntary", grade);
    // evergreen money that converts nothing has no clock and no new plan: unmoved
    if (m.holdYears === null && !m.box.plans.includes("convert")) { still++; check(neu.inUse === old.inUse && neu.reserve === old.reserve, `${who}: evergreen keep moved ${old.inUse} -> ${neu.inUse}`); }
    if (neu.reserve <= v) listNew++;
    if (old.reserve <= v) listOld++;
    (ratio[m.capital] ??= []).push(neu.inUse / Math.max(1, old.inUse));
  }
}
const med = (a) => { const x = [...a].sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
console.log(`  month ${g.month}: ${deeds} built deeds read (mean ${(heldYrs / Math.max(1, deeds)).toFixed(1)} years held); ${sellPlans} owner sell plans, ${bids} bid sell plans checked; ${still} evergreen deeds unmoved; ${converts} owners' best plan is to convert`);
console.log(`  keep reserve <= broker's value: ${listOld} of ${deeds} before (${(100 * listOld / Math.max(1, deeds)).toFixed(0)}%), ${listNew} after (${(100 * listNew / Math.max(1, deeds)).toFixed(0)}%)`);
for (const [c, a] of Object.entries(ratio).sort()) console.log(`    ${c.padEnd(18)} n ${String(a.length).padStart(3)}  keep value after/before: median ${med(a).toFixed(3)}  min ${Math.min(...a).toFixed(3)}  max ${Math.max(...a).toFixed(3)}`);
check(deeds > 0 && sellPlans > 0 && bids > 0, `the town has deeds, owner sell plans and bid sell plans to read`);
if (bad) { console.log(`FAIL ${bad}`); process.exit(1); }
console.log("PASS");
