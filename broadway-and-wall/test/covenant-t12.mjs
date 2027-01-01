// THE COVERAGE COVENANT READS THE LAST TWELVE MONTHS, AT EACH QUARTER END.
//
//   node test/covenant-t12.mjs        (~1 min)
//
// A playtest replay (seed 12007, a Harbor loan on 1000790004, auto-lease) paid
// four covenant cures in four consecutive months — $115K, $247K, $8K, $6K —
// each with its own news line, because coverage was tested every month on that
// month's rent roll annualised: one lease roll was a cure, and every stub after
// it another. Loan agreements test debt service coverage on trailing-twelve-
// month NOI, quarterly, and lift the cash trap after two consecutive passing
// quarters (UBS CCUBS 2017-C1 and Barclays 2026 424B2s, cited in debt.ts at
// COVENANT_TRAIL_M). This holds that shape:
//
//   (i)   dscr() is the sum of the deed's last twelve booked months of NOI
//         over a year of payments;
//   (ii)  one empty month inside a full year does not breach a quarter-end
//         test the year passes, though a monthly spot test would have;
//   (iii) no coverage cure or coverage breach is announced off a quarter end,
//         and there is at most one coverage cure a quarter;
//   (iv)  a coverage cure lands T-12 coverage on the covenant and is booked as
//         principal repaid;
//   (v)   a swept loan whose year recovers is released after two passing
//         quarter-end tests — about six months, never two;
//   (vii) an automatic cure is paid only when the cash passes the test, and
//         then it passes to the dollar; short of that nothing is paid;
//   (viii) each kind of lender tests as it does in life: a bank each December,
//         a bond loan each quarter with a cash trap that is no default, an
//         insurer never (sources in engine-rs playerloans.rs coverage_test).
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
import { harnessEngine } from "./rs-engine.mjs";
import { readFileSync } from "node:fs";
const E = await harnessEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const K = (x) => `$${Math.round(x / 1e3)}K`;
const parcels = structuredClone(P0);
const adv = (g) => E.advanceMonth(g, parcels, bbls, adjacency);
const isQ = (m) => E.covenantTestMonth(m);
const sum = (a) => a.reduce((x, y) => x + y, 0);

// p4's purchase: a Harbor loan on a let commercial building whose lease roll
// trips the coverage test. The replay's building (1000790004) is no longer on
// this tape (the generated city moved on), so the building is CHOSEN, not
// hard-coded: the first let shop, shed or office listed in month 1, from seed
// 12007 on, that, bought on Harbor paper with auto-lease on, pays a coverage cure
// within 27 months. The claim is about the covenant, not about one lot.
// (a bank tests once a year, so 27 months hold two tests: the towns are opened one after another until a loan fails one)
const openTown = (seed) => adv(E.firstListings(E.newGame(seed, parcels), parcels, bbls));
let g0 = openTown(12007);
// (one constant since #1917: holdingsmonth.rs keeps it, credit.rs, loantest.rs and rivaltests.rs read it there and set none of their own)
const srcOf = (mod) => readFileSync(join(HERE,"../engine-rs/src/month",mod+".rs"),"utf8");
check(/const COVENANT_TRAIL_M: usize = 12;/.test(srcOf("holdingsmonth"))
    && ["credit","loantest","rivaltests"].every((mod) => /holdingsmonth::COVENANT_TRAIL_M/.test(srcOf(mod)) && !/const COVENANT_TRAIL_M/.test(srcOf(mod))) && [2, 5, 8, 11].every(isQ) && ![0, 1, 3, 4].some(isQ),
  "the test is the trailing twelve months, struck in Mar / Jun / Sep / Dec");


const candidatesOf = () => g0.listings.filter((li) => {
  const r = E.resolveRec(parcels, g0, li.bbl);
  return r && ["retail", "industrial", "office"].includes(r.class) && r.bldgArea > 0 && li.roll && !li.distress && !li.halfBuilt;
}).map((li) => li.bbl);

/** Buy B on Harbor paper, auto-lease, and run 27 months, logging the coverage news and cures. */
function replay(B) {
  const bought = E.buyListing(g0, parcels, B, "harbor", 1);
  if (bought.err || !bought.s.holdings[B]?.loan) return { err: bought.err ?? "no loan" };
  let g = E.setAutoLease(bought.s, parcels, B, true);
  const covMonths = [];
  const cures = [];
  let snapAtFullYear = null;
  for (let i = 0; i < 27; i++) {
    const prev = g.holdings[B]?.loan;
    const curedBefore = prev?.curedPaid ?? 0;
    g = adv(g);
    const h = g.holdings[B], L = h?.loan;
    if (!L) break;
    const R = E.resolveRec(parcels, g, B);
    const covNews = g.news.filter((n) => n.q === g.month && /Covenant (cure|breach)/.test(n.text) && /DSCR/.test(n.text));
    for (const n of covNews) covMonths.push(g.month);
    const paid = (L.curedPaid ?? 0) - curedBefore;
    if (paid > 0 && covNews.some((n) => /Covenant cure/.test(n.text))) {
      const bm = g.booksMonthly.at(-1);
      cures.push({ m: g.month, paid, d: E.dscr(R, g, h), min: L.minDSCR, borrowed: bm.borrowed, swept: L.sweep });
    }
    if (!snapAtFullYear && (h.noi12?.length ?? 0) >= 12) snapAtFullYear = structuredClone(g);
  }
  return { g, covMonths, cures, snapAtFullYear };
}

let B = null, run = null, tried = 0;
for (let seed = 12007; !B && seed < 12015; seed++) {
  if (seed > 12007) g0 = openTown(seed);
  let unlent = 0, sound = 0;
  for (const bbl of candidatesOf()) {
    const r = replay(bbl);
    tried++;
    if (r.err) { unlent++; continue; }
    if (r.cures.length) { B = bbl; run = r; break; }
    sound++;
  }
  console.log(`  (town ${seed}: ${unlent} not bought on Harbor paper, ${sound} with no coverage cure in 27 months${B ? `, then ${B}` : ""})`);
}
check(!!B, `a let commercial listing whose lease roll trips the coverage test, bought on Harbor paper (${B ?? `none of ${tried}`})`);
if (!B) process.exit(1);
let { g, covMonths, cures, snapAtFullYear } = run;

console.log(`\n(iii)/(iv) — the replay on ${B} (${E.resolveRec(parcels, g0, B).class}): coverage cures only at quarter ends, and they land on the covenant\n`);
for (const c of cures) console.log(`  m${c.m}: coverage cure ${K(c.paid)}; T-12 DSCR after ${c.d?.toFixed(3)} vs ${c.min.toFixed(2)}; books borrowed ${K(c.borrowed)}`);
check(covMonths.every(isQ), `coverage cure / breach news only at quarter ends (months ${covMonths.join(", ") || "none"})`);
const perQ = {};
for (const c of cures) perQ[Math.floor(c.m / 3)] = (perQ[Math.floor(c.m / 3)] ?? 0) + 1;
check(Object.values(perQ).every((n) => n <= 1), `at most one coverage cure a quarter (${cures.length} in 27 months; the monthly test paid four in m13-m16)`);
for (const c of cures) {
  check(c.d !== null && c.d >= c.min && c.d < c.min + 0.01, `m${c.m}: after the cure T-12 coverage ${c.d?.toFixed(5)} is on the ${c.min.toFixed(2)}x covenant`);
  check(c.swept || Math.abs(c.borrowed + c.paid) <= 1, `m${c.m}: the cure is principal repaid (borrowed ${K(c.borrowed)} = -${K(c.paid)})`);
}

console.log("\n(i) — dscr() is the last twelve booked months over a year of payments\n");
{
  const s = snapAtFullYear;
  check(!!s, "a year of history accrued");
  if (s) {
    const h = s.holdings[B], R = E.resolveRec(parcels, s, B);
    const want = sum(h.noi12.slice(-12)) / (12 * h.loan.monthlyPmt);
    const got = E.dscr(R, s, h);
    check(h.noi12.length === 12 && Math.abs(got - want) < 1e-9, `T-12 DSCR ${got.toFixed(4)} = ${K(sum(h.noi12))} / (12 x ${K(h.loan.monthlyPmt)}) = ${want.toFixed(4)}`);
  }
}

/** A state one month before a quarter end, holiday over, LTV out of the way. */
function beforeQuarterEnd(s0) {
  let s = structuredClone(s0);
  while (!isQ(s.month + 1)) s = adv(s);
  const L = s.holdings[B].loan;
  L.holidayUntilM = s.month;
  L.maxLTV = 0.99;
  delete L.testM;   // the quarter-end rules are under test here; a bank's yearly test is (viii)
  E.touched(s);
  return s;
}

console.log("\n(ii) — one empty month inside a passing year does not breach\n");
{
  const s = beforeQuarterEnd(g);
  const h = s.holdings[B], L = h.loan, R = E.resolveRec(parcels, s, B);
  L.sweep = false; L.cleanQs = 0; L.breachMs = 0; delete L.dscrFail;
  E.touched(s);
  const spotMo = E.ownedHoldingNoiYr(s, parcels, h) / 12;
  const x = Math.max(spotMo, 1000) * 1.4;
  h.noi12 = [x, x, x, x, x, 0, x, x, x, x, x, x];   // one month of nothing in the middle
  const spot = spotMo * 12 / (12 * L.monthlyPmt);
  L.minDSCR = +(Math.max(spot, 0.2) * 1.1).toFixed(3);   // a covenant this month's rent roll alone would fail
  const bal0 = L.balance;
  E.touched(s);
  const s1 = adv(s);
  const h1 = s1.holdings[B], L1 = h1.loan;
  const d1 = E.dscr(R, s1, h1);
  check(isQ(s1.month), `month ${s1.month} is a quarter end`);
  check(d1 >= L.minDSCR, `T-12 coverage ${d1.toFixed(2)} passes the ${L.minDSCR.toFixed(2)}x test with an empty month in the year (spot ${spot.toFixed(2)})`);
  check(!L1.sweep && !L1.dscrFail && !(L1.breachMs > 0), "no breach, no sweep");
  check(!s1.news.some((n) => n.q === s1.month && /Covenant/.test(n.text)), "nothing on the news about a covenant");
  check(bal0 - L1.balance < L.monthlyPmt, `no cure paid (${K(bal0)} → ${K(L1.balance)})`);
}

console.log("\n(v) — the trap lifts after two passing quarters, not two months\n");
{
  const s = beforeQuarterEnd(g);
  s.noAutoCure = true;
  const h = s.holdings[B], L = h.loan;
  E.touched(s);
  const spotMo = E.ownedHoldingNoiYr(s, parcels, h) / 12;
  L.minDSCR = 1.2;
  // in breach on the record and swept; the year now covers its debt twice over
  L.sweep = true; L.dscrFail = true; L.cleanQs = 0; L.breachMs = 4;
  h.noi12 = Array(12).fill(Math.max(spotMo, L.monthlyPmt * 2.5));
  let cur = s, lift = null, tests = 0;
  const m0 = s.month;
  for (let i = 0; i < 9 && lift === null; i++) {
    E.touched(cur);
    cur = adv(cur);
    const Lc = cur.holdings[B].loan;
    // keep the year passing whatever the roll does this month
    cur.holdings[B].noi12 = Array(12).fill(Math.max(spotMo, Lc.monthlyPmt * 2.5));
    if (isQ(cur.month)) tests++;
    if (!Lc.sweep) lift = cur.month;
  }
  check(lift !== null, `the sweep lifted (month ${lift})`);
  check(lift !== null && lift - m0 >= 4 && isQ(lift) && tests === 2, `on the second passing quarter-end test: ${lift - m0} months after the trap stood, ${tests} tests (never two months)`);
}

console.log("\n(vi) — a hand-written cure follows the same rule as the automatic one\n");
{
  // An LTV-only breach (no failed quarter-end coverage test on the record):
  // a paydown that puts LTV back onside lifts the trap, whatever today's T-12
  // reads — tickLoan's automatic cure does exactly that (equityCureNeed
  // `coverage: false`). With a failed coverage test standing, an LTV cheque
  // alone does not.
  const run = (dscrFail) => {
    const s = structuredClone(g);
    const h = s.holdings[B], L = h.loan, R = E.resolveRec(parcels, s, B);
    L.minDSCR = 9;                      // today's T-12 is far under it
    L.maxLTV = (E.ltv(R, s, h, parcels) ?? 0) * 0.9;   // LTV in breach, by less than a cheque for a quarter of the loan puts right however little is owed
    L.sweep = true; L.breachMs = 2; L.cleanQs = 0;
    if (dscrFail) L.dscrFail = true; else delete L.dscrFail;
    L.prepay = "open"; L.prepayUntilM = s.month - 1;
    E.touched(s);
    const r = E.paydownLoan(s, parcels, B, Math.ceil(L.balance * 0.25));
    const h1 = r.s.holdings[B];
    return { err: r.err, sweep: h1.loan.sweep, ltvOk: (E.ltv(R, r.s, h1, parcels) ?? 1) <= L.maxLTV };
  };
  const a = run(false), b = run(true);
  check(!a.err && a.ltvOk && !a.sweep, `LTV-only breach: a paydown that cures LTV lifts the sweep (${a.err ?? `sweep ${a.sweep}`})`);
  check(!b.err && b.ltvOk && b.sweep, `coverage breach on the record: an LTV cheque alone leaves the trap (${b.err ?? `sweep ${b.sweep}`})`);
}

console.log("\n(vii) — a cure is paid when it cures, and not otherwise\n");
{
  const cured = (s, share, spent = false) => {
    const h = s.holdings[B], L = h.loan;
    L.sweep = false; L.cleanQs = 0; L.breachMs = 0; delete L.dscrFail; delete L.curedPaid;
    s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
    delete s.noAutoCure;
    E.touched(s);
    const need = E.equityCureNeed(E.resolveRec(parcels, s, B), s, h, parcels);
    s.cash = Math.round(share === undefined ? L.balance : need * share);
    E.touched(s);
    // (the credit line drawn to its limit: nothing but the cash can pay)
    if (spent) { s.loc.balance = E.lineCovenant(s, parcels).limit; E.touched(s); }
    const n = adv(s), L1 = n.holdings[B].loan;
    return { need, paid: L1.curedPaid ?? 0, sweep: L1.sweep, short: n.news.some((x) => x.q === n.month && /Covenant breach.*nothing was paid/.test(x.text)),
      d: E.dscr(E.resolveRec(parcels, n, B), n, n.holdings[B]), min: L1.minDSCR, pmt: L1.monthlyPmt };
  };
  // coverage at a spread of depths under the test: each cure paid in full passes, whatever the payment rounds to
  let failed = 0, ran = 0;
  for (const depth of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6]) {
    const s = beforeQuarterEnd(g), h = s.holdings[B], L = h.loan;
    L.minDSCR = 1.2;
    h.noi12 = Array(12).fill(L.monthlyPmt * 1.2 * depth);
    const r = cured(s);   // cash for the whole loan: what the month's own income leaves to cure can be well over what was needed before it
    if (!(r.paid > 0) && !r.sweep) continue;   // the month's own income carried the year over the test
    ran++;
    if (!(r.paid > 0) || r.sweep || !(r.d >= r.min)) { failed++; console.log(`    depth ${depth}: need ${K(r.need)}, paid ${K(r.paid)}, coverage ${r.d?.toFixed(5)} of ${r.min}, sweep ${r.sweep}`); }
  }
  check(ran >= 4 && failed === 0, `${ran - failed} of ${ran} cures paid in full pass the test they were paid for`);
  const s = beforeQuarterEnd(g), h = s.holdings[B];
  h.loan.minDSCR = 1.2;
  h.noi12 = Array(12).fill(h.loan.monthlyPmt * 0.7);
  const r = cured(structuredClone(s), 0.4, true);
  check(r.paid === 0 && r.sweep, `with 40% of the ${K(r.need)} it takes and no credit left, nothing is paid (${K(r.paid)}) and the sweep starts`);
  check(r.short, "and the notice says what passing takes and what there is to pay it");
  const w = cured(structuredClone(s), 0.4);
  check(w.paid > 0 && !w.sweep, `with the same cash and a credit line, the line pays the rest (${K(w.paid)}) and nothing is swept`);
  // the last interest-only month: tested on the interest-only payment, so cured on it too
  const io = beforeQuarterEnd(g), k = io.holdings[B], L = k.loan;
  L.minDSCR = 1.2; L.ioUntilM = io.month + 1;
  const ioPmt = Math.ceil(L.balance * L.ratePct / 1200);
  L.monthlyPmt = ioPmt;
  k.noi12 = Array(12).fill(ioPmt * 1.2 * 0.8);
  const bal = L.balance, q = cured(io, 3), least = bal - q.d * q.pmt / 1.2 / (L.ratePct / 1200);
  check(q.paid > 0 && !q.sweep && Math.abs(q.paid - least) < bal * 0.005, `the last interest-only month is cured on the payment it was tested on (${K(q.paid)} paid, about ${K(least)} passes)`);
}

console.log("\n(viii) — who tests, how often, and what failing does\n");
{
  check(g0.holdings[B] === undefined && run.g.holdings[B].loan.testM === 12, "a bank's loan is tested every 12 months");
  // failing income all year: nothing at the September test, a breach in December
  const s = beforeQuarterEnd(g), L = s.holdings[B].loan;
  while ((s.month + 1) % 12 !== 8) { s.month++; }
  L.testM = 12; L.holidayUntilM = s.month; L.sweep = false; L.breachMs = 0; delete L.dscrFail; L.minDSCR = 9; s.noAutoCure = true;
  E.touched(s);
  let cur = adv(s), sept = cur.holdings[B].loan;
  check(!sept.sweep && !sept.dscrFail, "coverage under the level in September: a bank does not look until December");
  while (cur.month % 12 !== 11) cur = adv(cur);
  check(cur.holdings[B].loan.dscrFail === true && cur.holdings[B].loan.sweep, "in December it looks, and the sweep starts");

  // the same file on a bond loan: swept at the quarter end, and never a default however long it lasts
  const bond = (product) => {
    const x = beforeQuarterEnd(g), l = x.holdings[B].loan;
    l.product = product; if (product === "conduit") l.trap = true; else delete l.trap; l.minDSCR = 9; l.sweep = true; l.dscrFail = true; l.breachMs = 23; l.maturityM = x.month + 60; x.noAutoCure = true;
    E.touched(x);
    return adv(x);
  };
  check(bond("conduit").workouts?.[B] === undefined, "two years under a bond loan's trap opens no default file");
  check(bond("harbor").workouts?.[B]?.cause === "covenant", "two years under a bank's covenant does");

  // the levels each lender writes into a new loan, and the ones its quote shows
  const q = E.refiQuotes(g, parcels, B).quotes;
  const of = (id) => q.find((x) => x.id === id);
  check(["pelican", "ashford"].every((id) => of(id).keepsDSCR === 0), "an insurer's loan is not tested once it has closed");
  check(["harbor", "savings", "bowline"].every((id) => of(id).testM === 12 && of(id).keepsDSCR > 0 && of(id).keepsDSCR <= of(id).minDSCR), "a bank's keeps the level it was made at, or today's if that is lower");
  const c = of("conduit");
  check(c.testM === undefined && c.keepsDSCR >= 1.1 && c.keepsDSCR <= 1.2, `a bond loan's trap sits at ${c.keepsDSCR}x, a quarter turn under ${c.dscrAtMax.toFixed(2)}x, between 1.10 and 1.20`);
  check(!(c.maxProceeds > 0) || c.keepsDSCR === +Math.min(1.2, Math.max(1.1, c.dscrAtMax - 0.25)).toFixed(2), "the panel's sum (shared/debt.ts coverageKept) is the engine's");
}

console.log(bad ? `\n${bad} check(s) failed.` : "\nAll checks pass.");
process.exit(bad ? 1 : 0);
