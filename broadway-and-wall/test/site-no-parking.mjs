// A LOT WITH A BUILDING GOING UP ON IT IS NOT A CAR PARK.
//
//   pnpm engine && node test/site-no-parking.mjs
//
// A vacant lot takes surface car park income while it waits (value.ts
// interimUsePsfYr) and pays tax and insurance on its value (idleLandCarryRate).
// Found 2026-12-08: the player's lot went on booking the car park every month
// after ground broke, to the day the building opened. From the month ground
// breaks until delivery a lot with a job on it takes nothing and still pays
// its carry, whoever holds it:
//   1. the player's lot: the statement, the deed NOI and the month the ledger
//      books (Holding.noi12) all drop the car park and keep the carry;
//   2. anybody's lot with a job in the ground (s.cityJobs): the market NOI a
//      firm's book and a private holder's read (noiYr) is the carry alone;
//   3. a job only planned (s.cityPlans) is still a waiting lot;
//   4. the lot's value as land does not move with the job (a site is valued
//      as though vacant), so the carry is the same carry.
import { permittedUse } from "./permitted-use.mjs";
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (cond, msg) => { console.log(`  ${cond ? "OK  " : "FAIL"}  ${msg}`); if (!cond) bad++; };
const usd = (x) => `$${Math.round(x).toLocaleString()}`;
console.log("\nSITE, NOT CAR PARK: a lot with a job on it takes no parking and still pays its carry\n");

let g = E.firstListings(E.newGame(12007, parcels, 120_000_000), parcels, bbls);
// a lot on the tape whose car park pays today, so there is something to lose
const lotsNow = () => g.listings
  .map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
  .filter((x) => x.rec?.class === "land" && x.rec.lotArea > 4000 && E.lotStatementYr(x.rec, g.econ).park > 0)
  .sort((a, b) => E.lotStatementYr(b.rec, g.econ).park - E.lotStatementYr(a.rec, g.econ).park);
for (let m = 0; m < 48 && lotsNow().length === 0; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const lots = lotsNow();
ok(lots.length > 0, `a lot on the tape whose car park pays (${lots.length})`);
if (!lots.length) process.exit(1);
const { l } = lots[0];
g = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1).s;

// ---- 1. the player's lot
{
  const before = E.resolveRec(parcels, g, l.bbl);
  const st0 = E.lotStatementYr(before, g.econ);
  ok(!before.jobOn && !st0.works && st0.park > 0, `waiting, the lot takes ${usd(st0.park)} a year as a car park and carries ${usd(st0.carry)}`);
  ok(Math.abs(E.ownedHoldingNoiYr(g, parcels, g.holdings[l.bbl]) - (st0.park - st0.carry)) < 1e-6, "and its deed NOI is the takings less the carry");

  const use = permittedUse(E, before, g.econ, ["multifamily", "office"]);
  // a low building: the job only has to run long enough to read a year of months
  const fl = Math.max(2, Math.min(5, Math.round(E.maxFloorsFor(before, 0.6, use) * 0.8)));
  const start = E.startDevelopment(g, parcels, l.bbl, use, fl, 0.6, "gmp");
  ok(!start.err, `ground breaks on a ${fl}-floor ${use} job${start.err ? `: ${start.err}` : ""}`);
  if (start.err) process.exit(1);
  let s = start.s;
  const rec = E.resolveRec(parcels, s, l.bbl);
  const st = E.lotStatementYr(rec, s.econ);
  ok(rec.jobOn === true && st.works, "the lot's record says a building is going up on it");
  ok(st.park === 0, `the month ground breaks it takes no parking (${usd(st.park)})`);
  ok(st.carry > 0 && Math.abs(st.carry - st0.carry) < 1e-6, `and still pays the same tax and insurance (${usd(st.carry)} a year)`);
  ok(Math.abs(st.noi + st.carry) < 1e-9, "its NOI is the carry alone");
  ok(Math.abs(E.ownedHoldingNoiYr(s, parcels, s.holdings[l.bbl]) + st.carry) < 1e-6, "the deed NOI every desk reads says the same");
  // 4. the job does not move what the dirt is worth as land
  const bare = { ...rec, jobOn: undefined };
  ok(E.landValue(rec, s.econ) === E.landValue(bare, s.econ), "the lot's value as land is the same with and without the job");

  // the ledger, month by month, until the building opens
  let months = 0, parked = 0, unpaid = 0, off = 0, worst = 0, deliveredAt = -1;
  for (let m = 0; m < 72; m++) {
    s = E.advanceMonth(s, parcels, bbls, adjacency);
    if (s.gameOver) break;
    if (!s.developments[l.bbl]) { deliveredAt = m; break; }
    const h = s.holdings[l.bbl];
    const booked = h.noi12[h.noi12.length - 1];
    const now = E.lotStatementYr(E.resolveRec(parcels, s, l.bbl), s.econ);
    months++;
    if (now.park !== 0) parked++;
    if (!(booked < 0)) unpaid++;
    // the month's booking against the statement at the month's close (the
    // land survey can reprice the dirt within the month, so not to the dollar)
    const gap = Math.abs(booked + now.carry / 12) / Math.max(1, now.carry / 12);
    worst = Math.max(worst, gap);
    if (gap > 0.05) off++;
  }
  ok(months >= 3, `the job ran ${months} months`);
  ok(parked === 0, `in none of them did the lot take parking (${parked} did)`);
  ok(unpaid === 0, `in every one the ledger booked a carry (${unpaid} months with none)`);
  ok(off === 0, `and the month's booking was the carry alone (largest gap to the statement ${(worst * 100).toFixed(2)}%)`);
  ok(deliveredAt >= 0, `delivered (${deliveredAt + 1} months)`);
  if (deliveredAt >= 0) {
    const done = E.resolveRec(parcels, s, l.bbl);
    ok(!done.jobOn && done.bldgArea > 0, "the finished building's record carries no job");
  }
}

// ---- 2 and 3. anybody's lot
{
  let s = g, seen = 0, wrong = 0, carried = 0, wouldPark = 0, example = "";
  let plans = 0, planStamped = 0;
  for (let m = 0; m < 60 && seen < 40; m++) {
    s = E.advanceMonth(s, parcels, bbls, adjacency);
    if (s.gameOver) break;
    for (const j of s.cityJobs ?? []) {
      if (j.startM > s.month || s.holdings[j.bbl]) continue;
      const rec = E.resolveRec(parcels, s, j.bbl);
      if (!rec || !(rec.lotArea > 0) || (rec.class !== "land" && rec.bldgArea > 0)) continue;
      seen++;
      const st = E.lotStatementYr(rec, s.econ);
      const vacant = E.lotStatementYr({ ...rec, jobOn: undefined }, s.econ);
      if (vacant.park > 0) wouldPark++;
      if (st.carry > 0) carried++;
      const noi = E.noiYr(rec, s.econ, "standard");
      if (!rec.jobOn || st.park !== 0 || Math.abs(noi + st.carry) > 1e-6 || Math.abs(st.carry - vacant.carry) > 1e-6) {
        wrong++;
        if (!example) example = `${j.bbl} in month ${s.month}: jobOn ${rec.jobOn}, park ${usd(st.park)}, noiYr ${usd(noi)}, carry ${usd(st.carry)}`;
      }
    }
    const jobs = new Set((s.cityJobs ?? []).map((j) => j.bbl));
    for (const p of s.cityPlans ?? []) {
      if (jobs.has(p.bbl) || s.developments[p.bbl]) continue;
      plans++;
      if (E.resolveRec(parcels, s, p.bbl)?.jobOn) planStamped++;
    }
  }
  ok(seen > 0, `${seen} lot-months of other people's jobs in the ground`);
  ok(wouldPark > 0, `${wouldPark} of them on lots that would take parking if they were empty`);
  ok(wrong === 0, `on every one the market NOI is the carry alone (${wrong} were not${example ? "; " + example : ""})`);
  ok(carried === seen, `and every one still carries its tax and insurance (${carried} of ${seen})`);
  ok(plans > 0 && planStamped === 0, `a job only planned has not broken ground: ${plans} planned lot-months, ${planStamped} read as sites`);
}

console.log(bad ? `\nsite-no-parking: ${bad} FAILED\n` : "\nsite-no-parking: ok\n");
process.exit(bad ? 1 : 0);
