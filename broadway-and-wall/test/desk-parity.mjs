// THE BUILD DESK AND THE TOWN'S BUILDERS UNDERWRITE ONE WAY (F9, 2026-11-28).
//
//   1. The exit yield is the market's cap plus the property tax, and says so:
//      exitYield == marketCap + taxLoadPct, and marketCap is today's market
//      cap for the building in every month sampled; the tax load is the tax bill's own
//      rate (COMMERCIAL_EFFECTIVE x the council's levy x the owner's share);
//      worth == NOI before tax / exit yield == NOI after tax / cap.
//   2. Asking the town (townBuilderRead) writes nothing: a desk render must
//      never move the sim.
//   3. On the city's own starts, the desk's pro forma on the same lot, the
//      month before, matches the builder's book, and townBuilderRead says a
//      builder in town would start it — read in the month the builder decided
//      (a town developer's scheme is committed months before it breaks
//      ground) — and how many of them the desk's 17% verdict calls "does not
//      pencil" is printed, not asserted.
//
// Run: node test/desk-parity.mjs   (SEED, MONTHS to override; about 40-90 s)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007);
// Section 3 samples the city's own starts until it has ENOUGH (a coverage
// floor, not a pinned outcome): how many starts a world makes by a given month
// moves with every change to the market, so a fixed 18-month window can starve
// the comparison. It stops at the first ENOUGH starts or at MONTHS.
const MONTHS = Number(process.env.MONTHS ?? 48);
const ENOUGH = 6;

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log(`\nDESK PARITY — seed ${SEED}\n`);

let parcels = structuredClone(P0);
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const USES = ["office", "multifamily", "retail", "industrial"];
// The share of the tax bill the owner bears, by class (value.ts taxBorneShare): flats pay it all.
const share = (u) => 1 - (u === "multifamily" ? 0 : E.RECOVERY_RATE[u]);

// ---------------------------------------------------------------------------
// 1. The yield's parts, on every land listing at month 0.
// ---------------------------------------------------------------------------
{
  const rich = { ...g, cash: 5e8 };
  const tm = g.econ.taxMult ?? 1;
  const plans = [];
  // Every land listing at month 0, priced at its ask; and when the opening
  // left too few lots on the tape for a sample, vacant urban lots at their
  // land value — the desk's arithmetic is the same on any lot.
  const lots = g.listings.map((li) => ({ bbl: li.bbl, price: li.ask }));
  const vacant = bbls.filter((b) => !g.listings.some((li) => li.bbl === b)).map((b) => E.resolveRec(parcels, g, b))
    .filter((r) => r && r.class === "land" && r.lotArea > 0 && !r.ag && !r.homeLot && !r.tract)
    .map((r) => ({ bbl: r.bbl, price: E.landValue(r, g.econ) })).filter((x) => x.price > 0);
  for (const lot of [...lots, ...vacant]) {
    if (plans.length >= 60 && lots.indexOf(lot) < 0) break;
    const rec = E.resolveRec(parcels, g, lot.bbl);
    if (!rec || rec.class !== "land") continue;
    for (const use of USES) {
      if (E.zoneUseBar(rec, use, g.econ)) continue;
      const top = E.maxFloorsFor(rec, 0.6, use);
      for (const fl of [1, 2, 3, 4, 6, 8].filter((x) => x <= top)) {
        const p = E.planDevelopment(rich, parcels, lot.bbl, use, fl, 0.6, "gmp", undefined, undefined, undefined, 0.5, lot.price);
        if (p) plans.push({ p, use, bbl: lot.bbl });
      }
    }
  }
  let sumErr = 0, taxErr = 0, worthErr = 0, pure = 0, capEq = 0, capIdx = 0, abated = 0;
  for (const { p, use } of plans) {
    sumErr = Math.max(sumErr, Math.abs(p.exitYield - (p.marketCap + p.taxLoadPct)));
    if (p.taxAbate && p.taxAbate.pct > 0) { abated++; continue; }
    const worth = p.stabNoi / (p.exitYield / 100);
    worthErr = Math.max(worthErr, Math.abs(worth - (p.stabNoi - p.taxYr1) / (p.marketCap / 100)) / worth);
    // a single-use building (no shops at grade folded in) carries its class's share exactly
    if ((p.mix?.[use] ?? 0) > 1 - 1e-12) {
      pure++;
      taxErr = Math.max(taxErr, Math.abs(p.taxLoadPct - E.COMMERCIAL_EFFECTIVE * 100 * tm * share(use)));
    }
    if (Math.abs(p.marketCap - p.capToday) < 1e-9) capEq++;
    if (Math.abs(p.marketCap - g.econ.capRate[use]) < 1e-9) capIdx++;
  }
  const mf = plans.find((x) => x.use === "multifamily" && (x.p.mix?.multifamily ?? 0) > 1 - 1e-12)?.p;
  console.log(`  ${plans.length} plans on ${new Set(plans.map((x) => x.bbl)).size} lots (${lots.length} listed); ${pure} single-use, ${abated} abated; levy ${tm.toFixed(3)}`);
  if (mf) console.log(`  e.g. flats: worth = NOI before tax / (${mf.marketCap.toFixed(2)}% cap + ${mf.taxLoadPct.toFixed(2)}% tax = ${mf.exitYield.toFixed(2)}%); today's cap ${mf.capToday.toFixed(2)}%, Markets ${g.econ.capRate.multifamily.toFixed(2)}%`);
  check(plans.length >= 40, `the listings plan (${plans.length} plans)`);
  check(sumErr < 1e-9, `exit yield = market cap + tax load on every plan (worst ${sumErr.toExponential(1)})`);
  check(pure >= 20 && taxErr < 1e-9, `the tax load is ${(E.COMMERCIAL_EFFECTIVE * 100).toFixed(3)}% x levy x the owner's share on ${pure} single-use plans (worst ${taxErr.toExponential(1)})`);
  check(worthErr < 1e-6, `worth = NOI before tax / exit yield = NOI after tax / cap (worst ${worthErr.toExponential(1)})`);
  // THE EXIT CAP IS THE MARKET'S CAP (owner, F9: "the desk's exit yield is the
  // market cap plus a sourced, explained tax load"). This asserted it only at
  // month 0, where a four-year memory of the cap (capExp) had not yet moved off
  // the tape; that memory is retired (land PR3), so it holds in every month
  // sampled: here and on every city start in section 3. `capToday` is
  // capRateFor on the live econ (the class's Markets cap with the cap grid's
  // adjustment for this building), so equality means the desk prices the
  // building exactly where the Markets screen's deals put it.
  check(capEq === plans.length, `month 0: the desk's cap is today's market cap for the building on every plan (${capEq}/${plans.length})`);
  console.log(`  (${capIdx}/${plans.length} plans sit exactly on the Markets cap${capIdx < plans.length ? "; the rest carry the cap grid's adjustment for a new building at the lot" : ""})`);

  // -------------------------------------------------------------------------
  // 2. Asking the town writes nothing — on a fresh month-0 game, where the
  //    equity-stretch memory has not been started yet.
  // -------------------------------------------------------------------------
  const before = JSON.stringify(g);
  const memo0 = g.econ.ltcUsualM;
  let reads = 0, yes = 0;
  for (const { p, use, bbl } of plans) {
    const r = E.townBuilderRead(g, parcels, bbl, p, use);
    reads++;
    if (r.h >= 1) yes++;
    if (!Number.isFinite(r.vc)) { check(false, `townBuilderRead returns a value/cost on ${bbl}`); break; }
  }
  check(JSON.stringify(g) === before, `${reads} town reads leave the game byte-identical (memory month ${memo0 ?? "unset"})`);
  // The memory a screen must not start or advance: unset, and a month stale.
  for (const [tag, edit] of [["unset", (e) => { delete e.ltcUsualM; delete e.ltcUsual; delete e.ltcNow; }], ["stale", (e) => { e.ltcUsualM = -1; e.ltcUsual = (e.ltcUsual ?? 0.6) - 0.15; }]]) {
    const c1 = structuredClone(g);
    edit(c1.econ);
    const c2 = structuredClone(c1);
    const snap = JSON.stringify(c1);
    const peek = E.equityStretchPeek(c1);
    check(JSON.stringify(c1) === snap && peek === E.equityStretch(c2), `equityStretchPeek on a ${tag} memory gives equityStretch's number (${peek.toFixed(4)}) and writes nothing`);
  }
  console.log(`  month 0: the town would start ${yes} of ${reads} listing plans; the desk's 17% passes ${plans.filter((x) => x.p.hurdleRatio >= 1).length}`);
}

// ---------------------------------------------------------------------------
// 3. The city's own starts: the desk's pro forma on the same lot and month.
// ---------------------------------------------------------------------------
{
  const seen = new Set((g.cityJobs ?? []).map((j) => j.bbl + ":" + j.startM));
  const rows = [];
  let impure = 0;
  // A TOWN DEVELOPER DECIDES, THEN STARTS MONTHS LATER (dev.ts developerLook
  // "COMMITTED NOW, STARTED LATER": 15 months for an office scheme, 9 for
  // flats and shops, 6 for a shed). At the break the scheme is re-priced and
  // goes ahead unless it has fallen under the shelve line (breakCommittedPlans,
  // SHELVE_AT: the land deposit and the drawings are sunk) — it does not sit
  // its commitment test again. `townBuilderRead` is that commitment test, so a
  // committed scheme is read in the month it was decided: on that month's
  // market (the post-tick state, the lot still vacant), the month the builder
  // decided on, as the desk is compared with the builder's book on the
  // builder's own month (384ca709). Seed 1717 measured: the one start read
  // under 0.95 at its break (0.9455) read 1.39 in the month it was decided.
  const decision = new Map();   // bbl:decidedM -> the town's read in that month
  // `plans`: the town's committed schemes after month m's tick; `s`: that month's state.
  const readDecisions = (plans, s, sParcels, m) => {
    for (const cp of plans ?? []) {
      const key = cp.bbl + ":" + cp.decidedM;
      if (decision.has(key)) continue;
      // AN ASSEMBLED SCHEME WAS DECIDED ON THE ASSEMBLED SITE (developerLook:
      // the lot and its neighbours merged, the land at the lots' asks plus the
      // assembly premium and filing). Read on the lot alone it is a different
      // plan: seed 12007, a 2-storey flats scheme decided at month 9 on a
      // 16,148 sf site read 0.93 on its 4,240 sf lot and 1.27 on the site the
      // builder bought. So it is read on that site, in a copy of the month.
      const sa = cp.assemble?.length ? structuredClone(s) : s;
      const landOv = cp.assemble?.length ? E.assembledLandBasis(sa, sParcels, cp.bbl, cp.assemble) : undefined;
      const dp = E.planDevelopment({ ...sa, cash: 5e8 }, sParcels, cp.bbl, cp.use, cp.floors, cp.plate, "gmp", undefined, undefined, undefined, cp.spec ?? 0.5, landOv);
      if (!dp) { decision.set(key, null); continue; }
      const snap = JSON.stringify(sa);
      const t = E.townBuilderRead(sa, sParcels, cp.bbl, dp, cp.use);
      if (JSON.stringify(sa) !== snap) impure++;
      const st = E.streetHurdle(sa, dp, cp.use, dp.ltcMax > 0 && dp.commitment > 0, true);
      decision.set(key, { m, t, st });
    }
  };
  readDecisions(g.cityPlans, g, parcels, 0);
  for (let m = 1; m <= MONTHS && rows.length < ENOUGH; m++) {
    const prev = structuredClone(g);
    const prevParcels = structuredClone(parcels);
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    readDecisions(g.cityPlans, g, parcels, m);
    for (const j of g.cityJobs ?? []) {
      const key = j.bbl + ":" + j.startM;
      if (seen.has(key)) continue;
      seen.add(key);
      const rec = E.resolveRec(prevParcels, prev, j.bbl);
      if (!rec || rec.class !== "land" || !j.merchant) continue;
      const p = E.planDevelopment({ ...prev, cash: 5e8 }, prevParcels, j.bbl, j.use, j.floors, E.cityCoverage(j.use), "gmp", undefined, undefined, undefined, j.spec ?? 0.5);
      if (!p) continue;
      // The builder booked its NOI inside this month's tick, on this month's
      // rents (dev.ts merchantBook at startM). The same desk on the same lot,
      // read on that month's market (the lot still vacant: prevParcels), is
      // the like-for-like comparison; last month's market can sit several
      // per cent away when rents move.
      const pNow = E.planDevelopment({ ...g, cash: 5e8 }, prevParcels, j.bbl, j.use, j.floors, E.cityCoverage(j.use), "gmp", undefined, undefined, undefined, j.spec ?? 0.5) ?? p;
      const snap = JSON.stringify(prev);
      const tBreak = E.townBuilderRead(prev, prevParcels, j.bbl, p, j.use);
      if (JSON.stringify(prev) !== snap) impure++;
      const stBreak = E.streetHurdle(prev, p, j.use, p.ltcMax > 0 && p.commitment > 0, true);
      // A scheme that was pending at the start of this month and broke ground
      // in it is a committed one (breakCommittedPlans): its test was taken the
      // month it was decided.
      const cp = (prev.cityPlans ?? []).find((x) => x.bbl === j.bbl && x.breakM <= g.month);
      const d = cp ? decision.get(cp.bbl + ":" + cp.decidedM) : undefined;
      const t = d ? d.t : tBreak, st = d ? d.st : stBreak;
      rows.push({ m, j, p, pNow, t, st });
      console.log(`  m${m} ${j.bbl} ${j.use}/${j.floors}fl: book ${(j.merchant.yld * 100).toFixed(2)}% noi ${Math.round(j.merchant.noi)} | desk ${pNow.exitYield.toFixed(2)}% noi ${Math.round(pNow.stabNoi)} (last month ${Math.round(p.stabNoi)}) hurdle ${p.hurdleRatio.toFixed(2)} | `
        + (d ? `decided m${d.m}: street ${st.toFixed(2)} town ${t.h.toFixed(2)} ${t.who ?? "(merchants)"} (at the break: town ${tBreak.h.toFixed(2)})`
          : `street ${st.toFixed(2)} town ${t.h.toFixed(2)} ${t.who ?? "(merchants)"}`));
    }
  }
  const n = rows.length;
  const yldOk = rows.filter((r) => Math.abs(r.pNow.exitYield - 100 * r.j.merchant.yld) <= 0.35).length;
  const noiOk = rows.filter((r) => Math.abs(r.pNow.stabNoi / r.j.merchant.noi - 1) <= 0.05).length;
  const townOk = rows.filter((r) => r.t.h >= 0.95).length;
  const under = rows.filter((r) => r.p.hurdleRatio < 1).length;
  const atLeastStreet = rows.filter((r) => r.t.h >= r.st - 1e-12).length;
  const capNow = rows.filter((r) => Math.abs(r.p.marketCap - r.p.capToday) < 1e-9 && Math.abs(r.pNow.marketCap - r.pNow.capToday) < 1e-9).length;
  check(n >= 5, `${n} city starts on vacant land to compare`);
  check(yldOk === n, `the desk's exit yield is the builder's within 0.35 points on ${yldOk}/${n}`);
  check(noiOk === n, `the desk's NOI is the builder's within 5% on ${noiOk}/${n}`);
  check(atLeastStreet === n, `the town read is never below the street's own start test (${atLeastStreet}/${n})`);
  check(capNow === n, `in every month sampled the desk's cap is today's market cap for the building (${capNow}/${n} starts, both months)`);
  check(townOk >= Math.ceil(0.85 * n), `the town would start ${townOk}/${n} of the plans it did start, read in the month each was decided (town read >= 0.95)`);
  // An observation, not a requirement: how many of the town's own starts the
  // merchant's 17% would have called short. Pinning it would fail the day the
  // town's builders happen to start only schemes that clear 17%.
  console.log(`  (the desk's 17% margin calls ${under}/${n} of them short — the town builds under it)`);
  check(impure === 0, `town reads on ${n} mid-game states write nothing`);
}

console.log("");
process.exit(bad ? 1 : 0);
