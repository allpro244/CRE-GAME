// A FIRM WITH NOTHING LEFT IS NOT STILL ON THE STREET.
//
// A rival that has sold or handed back its last building holds no collateral,
// so whatever is still on `r.debt` is unsecured and gets called: paid out of
// the account, or — if the account cannot cover it — the firm goes onto the
// arrears calendar and is wound up. A solvent empty firm then gets two years
// to redeploy before the vehicle is wound up.
//
// The arrears calendar is the one in workout.ts, the player's own: NOTICE_M to
// cure and FORECLOSE_M once the desks have filed, 6 + 14 = 20 months since
// ec405a8d (Trepp: CMBS delinquency to REO 19.5 months). The checks read it
// off the engine rather than a literal, which went stale when it moved.
//
// Measured before (seed 22, no player): at year 38, 13 of 25 "live" firms held
// no building and still owed $1k-$501k, the retirement clock (`emptyMs`) was 0
// on every one of them because it needs a clear balance, and they sat with
// cash distributed down to the $2M working-reserve floor — so the street's
// median equity read $2.00-2.02M for the last twelve years of the run. A
// statistic measuring a floor. On the old engine this file fails 7 of 8.
//
// The last check (median off the floor) cannot fail inside 16 years on this
// seed — the floor only became the median after year 27 — and is kept as a
// guard for a longer YEARS=; the three street checks above it are
// the ones that catch the fault (782, 51 and 399 firm-months on the old engine).
//
//   pnpm engine && node test/rival-husks.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
console.log("\nRIVAL HUSKS — an empty book is paid off and wound up, not carried\n");

// 1. The mechanism, on one firm. Strip a firm's book, leave it a crumb of debt
//    and cash on the reserve floor, and run a month.
{
  let g = E.firstListings(E.newGame(12007, parcels, 2_500_000), parcels, bbls);
  const r = (g.rivals ?? []).find((x) => x.failedM === undefined && !(g.cityJobs ?? []).some((j) => j.firmId === x.id));
  // Its debt is read off the loan book (rivalDebt.syncDebt: mortgages + line
  // + job facilities), so the buildings' mortgages go with the buildings and
  // the crumb is a drawn line — what is left on an empty firm in life.
  for (const [b, l] of Object.entries(g.cityLoans ?? {})) if (l.obligorId === r.id) delete g.cityLoans[b];
  r.bbls = []; r.lineBal = 48_000; r.debt = 48_000; r.cash = 2_010_000; r.stressMs = 0; r.basis = 1; r.extendedTo = {};
  const id = r.id;
  // THE CONTROL: the same firm, the same month, no crumb. A month's money-
  // market yield on the balance tracks the policy rate, which the simulated
  // opening sets, so the repayment is read against the control rather than a
  // fixed balance.
  const ctl = structuredClone(g);
  { const c = ctl.rivals.find((x) => x.id === id); c.debt = 0; c.lineBal = 0; }
  const c1 = E.advanceMonth(ctl, parcels, bbls, adjacency).rivals.find((x) => x.id === id);
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const r1 = g.rivals.find((x) => x.id === id);
  // THE CRUMB IS THE LINE, and whatever else the firm owes besides a deed it
  // bought this month: a firm with $2M in the bank and an empty book goes
  // shopping, and a building bought on a mortgage is not the crumb. This read
  // `debt === 0` and failed whenever the firm bought (seed 12007, 2026-12-02:
  // a $400K mortgage on a block of flats the same month, line repaid to $0).
  const bought = Object.values(g.cityLoans ?? {}).filter((l) => l.obligorId === id).reduce((a, l) => a + l.balance * (l.share ?? 1), 0);
  const left = Math.round(r1.debt - bought);
  check((r1.lineBal ?? 0) === 0 && left <= 0,
    `the $48k crumb is called and repaid (line $${(r1.lineBal ?? 0).toLocaleString()}; owed besides this month's purchases $${left.toLocaleString()})`);
  check(c1.cash - r1.cash > 40_000, `out of the account ($${(r1.cash / 1e6).toFixed(3)}M left, $${Math.round((c1.cash - r1.cash) / 1000)}K under the debt-free control)`);
  check((r1.emptyMs ?? 0) >= 1, `and the wind-up clock has started (emptyMs ${r1.emptyMs ?? 0})`);

  // A firm that cannot cover the call does not sit on the street with
  // negative equity: it is in arrears, and the calendar winds it up.
  let h = E.firstListings(E.newGame(12007, parcels, 2_500_000), parcels, bbls);
  const q = (h.rivals ?? []).find((x) => x.failedM === undefined && !(h.cityJobs ?? []).some((j) => j.firmId === x.id));
  for (const [b, l] of Object.entries(h.cityLoans ?? {})) if (l.obligorId === q.id) delete h.cityLoans[b];
  q.bbls = []; q.lineBal = 900_000; q.debt = 900_000; q.cash = 300_000; q.stressMs = 0; q.basis = 1; q.extendedTo = {}; q.uncalled = 0;
  const qid = q.id;
  let gone = null;
  for (let m = 0; m < 24 && gone === null; m++) {
    h = E.advanceMonth(h, parcels, bbls, adjacency);
    if (h.gameOver) h = { ...h, gameOver: null, cash: 6e6 };
    const x = h.rivals.find((y) => y.id === qid);
    if (x.failedM !== undefined) gone = m + 1;
  }
  // The firm fails once it is more than NOTICE_M + FORECLOSE_M months behind
  // (rivals.ts), so the last month counted is the calendar plus one.
  const cal = E.NOTICE_M + E.FORECLOSE_M;
  check(gone !== null && gone >= E.NOTICE_M && gone <= cal + 1,
    `an insolvent shell is wound up on the arrears calendar (${gone ?? "never"} months; calendar ${cal})`);
}

// 2. The street, unplayed. Nobody may sit on the board with no building,
//    money still owed and cash in the bank, and the median firm may not be
//    the reserve floor.
{
  const SEED = Number(process.env.SEED ?? 22);
  const YEARS = Number(process.env.YEARS ?? 16);
  let g = E.firstListings(E.newGame(SEED, parcels, 5_000_000), parcels, bbls);
  let carried = 0, carriedWorst = "", negEmpty = 0, stuck = 0;
  const meds = [];
  const emptySince = {};
  const owedRun = {};
  for (let m = 0; m < YEARS * 12; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e6 };
    for (const r of g.rivals ?? []) {
      if (r.failedM !== undefined) { delete emptySince[r.id]; continue; }
      // A builder between schemes is not a husk (GameState.builderFirms): it
      // waits for its next site and retires after fifteen idle years (dev.ts).
      if (r.builderProf) continue;
      const building = (g.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
      if (r.bbls.length || building) { delete emptySince[r.id]; continue; }
      emptySince[r.id] ??= g.month;
      // One month is allowed: a deed that leaves by a path settled inside the
      // tick (a deed in lieu, a receiver) is paid off at the next one.
      if (r.debt > 0 && r.cash > 0) {
        owedRun[r.id] = (owedRun[r.id] ?? 0) + 1;
        if (owedRun[r.id] > 1) { carried++; carriedWorst = `${r.name} m${g.month} debt $${r.debt.toLocaleString()} cash $${r.cash.toLocaleString()}`; }
      } else delete owedRun[r.id];
      if (E.rivalEquity(E.markRival(g, parcels, r), r) < 0 && !(r.stressMs > 0)) negEmpty++;
      // Two years to redeploy, plus the arrears calendar for one that cannot
      // pay (NOTICE_M + FORECLOSE_M, workout.ts), plus a year for a new fund
      // that has not yet called its capital.
      //
      // A vehicle raised on the street that has never held a deed is a blind
      // pool inside its investment period: it keeps its called capital for
      // FUND_INVEST_M months (the player's LPA, fund.ts) and only then starts
      // returning it, which is when the two-year clock starts.
      const blindPool = r.uncalled !== undefined && !(r.basis > 0);
      const arrears = E.NOTICE_M + E.FORECLOSE_M;
      const window = blindPool
        ? Math.max(24 + arrears + 12, (r.bornM ?? 0) + E.FUND_INVEST_M + 24 + arrears - emptySince[r.id])
        : 24 + arrears + 12;
      if (g.month - emptySince[r.id] > window) stuck++;
    }
    if (g.month % 12 === 11) meds.push(E.streetStanding(g, parcels).medianRival);
  }
  const live = (g.rivals ?? []).filter((r) => r.failedM === undefined);
  const empty = live.filter((r) => !r.bbls.length);
  check(carried === 0, `no empty-book firm carries debt with cash in the bank past the next month (${carried} firm-months${carried ? `; e.g. ${carriedWorst}` : ""})`);
  check(negEmpty === 0, `no empty-book firm sits at negative equity outside arrears (${negEmpty} firm-months)`);
  check(stuck === 0, `no empty-book firm outlives its wind-up window (${stuck} firm-months)`);
  const late = meds.slice(-6);
  const onFloor = late.filter((x) => Math.abs(x - 2_000_000) < 30_000).length;
  check(onFloor <= 1, `the median firm is not the $2M reserve floor (last six Decembers: ${late.map((x) => (x / 1e6).toFixed(2)).join(", ")}M)`);
  console.log(`\n  seed ${SEED}, ${YEARS} years: ${live.length} live firms, ${empty.length} with an empty book, ${(g.rivals ?? []).length - live.length} wound up`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nAll husk checks pass.\n");
process.exit(bad ? 1 : 0);
