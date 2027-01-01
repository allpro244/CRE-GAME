// A BUYER CREDITS THE FREE RENT STILL TO RUN (owner, 2026-12-11: "when you
// sell a property, and some of the tenants are in free rent period, do buyers
// calculate the future rent?").
//
// The income every reader takes is the contract (value.ts contractNoiYr): a
// tenant inside its free months reads as paying. The appraisal then takes the
// months not yet burned off off the price, dollar for dollar (holdingValue:
// remainingAbatement). The bidders did not: dealView carried no abatement, so a
// building sold mid-abatement drew bids over its own mark by about the free
// rent the buyer would never collect. One law for both:
//
//   1. dealView carries the abatement (remainingAbatement on the roll it reads);
//   2. each firm's limit (plans.ts firmLimit: its walk-away and the number its
//      bid comes from) falls by it, net of the closing, for every firm that
//      keeps the tenants, and never by more;
//   3. the appraisal falls by it too (unchanged; the yardstick).
// (The street's own bid, propmarket valueTo, takes the same view and
// subtracts the abatement beside the catch-up works.)
//
//   pnpm engine && node test/abatement-bid.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const usd = (n) => `$${Math.round(n).toLocaleString()}`;

// Own a let commercial building and list it, so bidders read its roll.
function listedLetBuilding(seed) {
  let g = E.firstListings(E.newGame(seed, parcels, 80_000_000), parcels, bbls);
  for (let m = 0; m < 18; m++) {
    if (m) g = E.advanceMonth(g, parcels, bbls, adjacency);
    for (const li of g.listings) {
      const r = E.resolveRec(parcels, g, li.bbl);
      if (!r || r.class === "land" || r.class === "multifamily" || !(r.bldgArea > 0)) continue;
      const b = E.buyListing(g, parcels, li.bbl, "cash");
      if (b.err) continue;
      const h = b.s.holdings[li.bbl];
      if (!h || h.groundLeased || !(h.tenants?.length)) { continue; }
      g = b.s;
      const rec = E.resolveRec(parcels, g, li.bbl);
      const L = E.listForSale(g, parcels, li.bbl, Math.round(E.assetValue(rec, g.econ, E.initialCondition(rec))), "marketed");
      if (L.err) continue;
      return { g: L.s, bbl: li.bbl };
    }
  }
  return null;
}

// The same state with every lease's free rent set to run `months` from now (0: none).
function withFree(g, bbl, months) {
  const s = structuredClone(g);
  for (const t of s.holdings[bbl].tenants) t.freeUntilM = months > 0 ? s.month + months : undefined;
  return s;
}

let tested = 0;
for (const seed of [4242, 1717, 9001, 31337, 777]) {
  const set = listedLetBuilding(seed);
  if (!set) continue;
  tested++;
  const { g, bbl } = set;
  const g0 = withFree(g, bbl, 0), g1 = withFree(g, bbl, 9);
  const rec = E.resolveRec(parcels, g0, bbl);
  const owed = E.remainingAbatement(g1.holdings[bbl], g1.month);
  console.log(`seed ${seed}: ${bbl} (${rec.class}), ${g1.holdings[bbl].tenants.length} leases, free rent still to run ${usd(owed)}`);
  const ask = g0.holdings[bbl].sale?.ask ?? E.assetValue(rec, g0.econ, E.initialCondition(rec));
  const view = (s) => E.asOutsider(() => E.dealView(s, rec, bbl, ask, s.holdings[bbl].condition, s.holdings[bbl].condIdx));
  const v0 = view(g0), v1 = view(g1);

  // 1. the view carries it
  check(!v0.abate && Math.abs((v1.abate ?? 0) - owed) < 1, `dealView abate ${usd(v1.abate ?? 0)} = remaining abatement ${usd(owed)}; none without free rent`);
  check(Math.abs(v0.noiPre - v1.noiPre) < 1, `the contract income is the same either way (${usd(v0.noiPre)}/yr)`);

  const firms = (g0.rivals ?? []).filter((r) => r.failedM === undefined);
  // 2. each firm's limit
  const limits = (s, v) => E.reading(s, () => E.asOutsider(() => firms.map((r) => E.firmLimit(s, parcels, r, rec, v))));
  const max0 = limits(g0, v0), max1 = limits(g1, v1);
  let firmsRead = 0, firmsOk = 0;
  for (const [i, r] of firms.entries()) {
    const l0 = max0[i], l1 = max1[i];
    if (!l0 || !l1) continue;
    firmsRead++;
    const drop = l0.max - l1.max;
    const keeps = ["hold", "lease_up_sell", "lease_up_hold", "reposition", "occupy"].includes(l1.plan.plan);
    // a firm that keeps the roll pays the abatement out of its price (at most
    // that, a little less where the closing rides on the price); one that
    // clears the building buys the tenants out instead and need not move.
    // A firm that borrows can fall a hair further: its loan is sized to the price, so it shrinks too
    const ok = keeps ? drop > owed * 0.85 && drop <= owed * 1.01 : drop >= -1 && drop <= owed * 1.001;
    if (ok) firmsOk++;
    else console.log(`    ${r.name}: ${l0.plan.plan} ${usd(l0.max)} -> ${l1.plan.plan} ${usd(l1.max)} (drop ${usd(drop)})`);
  }
  check(firmsRead > 0 && firmsOk === firmsRead, `${firmsOk}/${firmsRead} firms' limits fall by the abatement (net of closing), never by more`);

  // 3. the appraisal (the yardstick)
  const appraisal = (s) => { E.sync(s); return E.holdingValue(rec); };
  const a0 = appraisal(g0), a1 = appraisal(g1);
  check(Math.abs((a0 - a1) - owed) < Math.max(1000, owed * 0.02), `appraisal ${usd(a0)} -> ${usd(a1)} (falls by ${usd(a0 - a1)})`);
}
check(tested >= 2, `${tested} seeds gave a let building to list`);
if (bad) { console.log(`\nabatement-bid: ${bad} FAIL`); process.exit(1); }
console.log("\nabatement-bid: all OK");
