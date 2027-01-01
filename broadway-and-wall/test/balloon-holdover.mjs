// A YEAR OF HOLDOVER IS ALL A DESK GIVES — a matured note that nobody will
// take out is extended once by a desk with capital, or filed on; it does not
// sit past its maturity being serviced forever.
//
//   pnpm engine && node test/balloon-holdover.mjs
//
// Before workout.ts holdoverDecision, three thirty-year campaigns carried 61
// building-months of matured paper on the book with the file reading "still
// waiting on a takeout". The invariants now flag any note more than a month
// past maturity with no file open, and any note fourteen months past maturity
// without an extension or a filing.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
process.env.BW_SIZE ??= "town";   // the rule is about one note, not the size of the town
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

// A building with a bank loan, whose balloon lands in two months, on a firm
// with no cash and an empty building, so the ladder cannot renew it and the
// coupon is the only thing that clears.
const opened = new Map();
function setUp(seed0) {
  if (!opened.has(seed0)) opened.set(seed0, openLoan(seed0));
  return structuredClone(opened.get(seed0));
}
function openLoan(seed0) {
  // the first seed from seed0 whose tape carries a mid-size office: the test
  // is about the balloon, not about which lots one opening happens to list.
  // MID-SIZE MEANS A FLOOR TOO (2026-10-09): with only a ceiling, a tape whose
  // largest office was $498K handed the test a $206K loan, and a sponsor that
  // started with $6M simply paid it off — correctly — so scenario C's premise
  // ("the payoff does not clear") was false and its file never existed.
  let g, li, r;
  for (let seed = seed0; seed < seed0 + 40 && !li; seed++) {
    g = E.firstListings(E.newGame(seed, parcels, 6_000_000), parcels, bbls);
    for (let m = 0; m < 6; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
    li = E.reading(g, () => g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))).filter((x) => x.rec && x.rec.class === "office" && x.rec.bldgArea > 8000 && x.l.ask >= 1_500_000 && x.l.ask < 3_500_000).sort((a, b) => b.l.ask - a.l.ask)
      // (and one the bank will lend on: it makes no loan this small on some)
      .find((x) => { r = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, "harbor", false, 1); return !r.err; });
  }
  if (!li) throw new Error(`no office on the tape a bank would lend on: ${r?.err ?? "none listed"}`);
  g = structuredClone(r.s);
  const h = g.holdings[li.l.bbl];
  h.loan.maturityM = g.month + 2;
  return { g, bbl: li.l.bbl };
}
const monthsOf = (g, bbl, n, log) => {
  for (let i = 0; i < n; i++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null };
    const h = g.holdings[bbl];
    if (log && h?.loan) log.push(`m${g.month} mat${h.loan.maturityM} ext${h.loan.extensions ?? 0} wk:${g.workouts?.[bbl]?.stage ?? "-"}/${g.workouts?.[bbl]?.cause ?? "-"} svc${g.workouts?.[bbl]?.servicedMs ?? "-"}`);
  }
  return g;
};

console.log("\nBALLOON HOLDOVER — the desk extends once, or files\n");

// ---- scenario A: a serviced balloon file, a desk with capital — after a year of
// holdover the desk documents the extension itself.
{
  const { g: g0, bbl } = setUp(4242);
  let g = structuredClone(g0);
  const h = g.holdings[bbl];
  h.tenants = []; h.occ = 0;                       // nothing a permanent desk will size against
  // ...and more owed than the building is worth: an empty one is lent on at its value, and a firm whose lender will not
  // move takes that new loan in place of an extension (2026-12-25)
  h.loan.balance = h.loan.principal = Math.round(E.ownedHoldingValue(g, parcels, h) * 1.4);
  g.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  for (const l of g.lenders ?? []) if (l.name === "First Harbor Bank") { l.capital = Math.max(l.capital, l.book * 0.12); l.delinquent = Math.min(l.delinquent, 0.01); }
  // The note matured eleven months ago and the firm has cleared every coupon
  // since — the file the old engine left open forever. Opened through the
  // engine's own door so it carries every field a real file does.
  h.loan.maturityM = g.month - 11;
  h.loan.ioUntilM = g.month + 120;
  h.loan.monthlyPmt = Math.round((h.loan.balance * h.loan.ratePct) / 100 / 12);
  E.openWorkout(g, bbl, "balloon", Math.round(h.loan.balance * 1.01));
  const w0 = g.workouts?.[bbl];
  check(!!w0 && w0.cause === "balloon", `a balloon file is open (${w0?.cause ?? "none"})`);
  w0.servicing = true; w0.servicedMs = 11;
  // Clears the coupon for months; cash and line together nowhere near the
  // payoff — the line fully drawn, or the auto-cure pays the note off out of
  // the revolver (which is the right thing for a funded sponsor to do).
  // Enough for a quarter of coupons and the empty building's carry, sized to
  // THIS loan — a flat $30k was a bet on the rate the opening happened to
  // print, and a different rate path bounced the coupon in month one and
  // tested the filing instead of the holdover. Still nowhere near the payoff.
  g.cash = Math.max(30_000, Math.round(h.loan.monthlyPmt * 3 + 30_000));
  { const lim = E.locLimit(g, parcels); g.loc = { balance: lim, drawnTotal: lim, interestPaid: 0 }; }
  const bal0 = h.loan.balance; const mat0 = h.loan.maturityM; const rate0 = h.loan.ratePct;
  const log = [];
  g = monthsOf(g, bbl, 2, log);
  const h2 = g.holdings[bbl]; const w2 = g.workouts?.[bbl];
  if (!h2?.loan) console.log("    (note gone — " + g.news.slice(0, 3).map((x) => x.text.slice(0, 120)).join(" // ") + ")");
  const extended = !!h2?.loan && h2.loan.maturityM > g.month && (h2.loan.extensions ?? 0) === 1;
  check(extended, `after twelve serviced months the desk documented an extension (${extended ? `to m${h2.loan.maturityM} from m${mat0}, ${rate0}% → ${h2.loan.ratePct}%` : log.join(" | ")})`);
  if (extended) {
    check(h2.loan.ratePct >= rate0, "an extension never lowers the rate (a sound bank leaves it, the others raise it)");
    check(h2.loan.sweep === true, "extended paper is swept paper");
    check(h2.loan.balance <= bal0 * 1.03 + 1, `the fee, if capitalised, is a point or two (${(h2.loan.balance / bal0 * 100 - 100).toFixed(2)}%)`);
    const interest = (h2.loan.balance * h2.loan.ratePct) / 100 / 12;
    check(h2.loan.monthlyPmt + 1 >= interest * 0.999, "the re-priced cheque covers the re-priced interest");
    check(!!w2 && w2.stage === "forbearance" && w2.decideM === h2.loan.maturityM, `the file reads forbearance to the new maturity (${w2?.stage} → m${w2?.decideM})`);
    check(E.requestForbearance(g, parcels, bbl).err !== undefined, "the borrower cannot ask again on the same default");
    // ride it out: at the extended maturity the note is an ordinary balloon again — renewed by a desk, filed on, or gone; never extended a third time
    const until = h2.loan.maturityM - g.month + 15;
    g = monthsOf(g, bbl, until, log);
    const h3 = g.holdings[bbl]; const w3 = g.workouts?.[bbl];
    check(!h3?.loan || (h3.loan.extensions ?? 0) <= 2, `never extended more than twice (${!h3?.loan ? "note gone" : `ext ${h3.loan.extensions ?? 0}, mat m${h3.loan.maturityM}, file ${w3?.stage ?? "-"}`})`);
    check(!h3?.loan || h3.loan.maturityM > g.month - 14 || w3?.stage === "foreclosure", `at the extended maturity something happened (${!h3?.loan ? "gone" : `mat m${h3.loan.maturityM} at m${g.month}, file ${w3?.stage ?? "-"}, renewed ${h3.loan.renewedM ?? "-"}`})`);
  }
  const v = E.checkInvariants(g, parcels).filter((x) => x.code === "balloon");
  check(v.length === 0, `no balloon invariant at the end (${v.map((x) => x.detail).join("; ") || "clean"})`);
}

// ---- scenario B: every desk in receivership — a receiver does not extend, it files
{
  const { g: g0, bbl } = setUp(550991);
  let g = structuredClone(g0);
  const h = g.holdings[bbl];
  h.tenants = []; h.occ = 0; g.cash = 40_000; g.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  for (const l of g.lenders ?? []) l.failedM = g.month;
  const log = [];
  g = monthsOf(g, bbl, 16, log);
  const w = g.workouts?.[bbl]; const h2 = g.holdings[bbl];
  check(!h2?.loan || (w && w.stage === "foreclosure") || (h2.loan.extensions ?? 0) === 0, `a receiver files rather than extends (${!h2?.loan ? "note gone" : `${w?.stage ?? "no file"}, ext ${h2.loan.extensions ?? 0}`})`);
  check(!h2?.loan || h2.loan.maturityM > g.month - 14 || w?.stage === "foreclosure", `nothing sits past maturity unfiled (${log.slice(-2).join(" | ")})`);
}

// ---- scenario C: a FILED balloon past its holdover year, on its last extension,
// whose coupon becomes fundable. Paying interest does not retire a principal that
// fell due: both pull-backs (the monthly tick and the July docket) used to return
// it to notice, 13+ months past maturity with neither an extension nor a filing —
// found by test/invariants.mjs (levered bot, seed 4000, m114). The control is the
// same file before its holdover year is out, which IS pulled back: the rule that
// a lender does not auction a note being paid still holds inside the year.
{
  const filed = (monthsPast) => {
    const { g: g0, bbl } = setUp(4242);
    const g = structuredClone(g0);
    const h = g.holdings[bbl];
    h.loan.maturityM = g.month - monthsPast;
    h.loan.extensions = 2;
    h.loan.ioUntilM = g.month + 120;
    h.loan.monthlyPmt = Math.round((h.loan.balance * h.loan.ratePct) / 100 / 12);
    E.openWorkout(g, bbl, "balloon", Math.round(h.loan.balance * 1.01));
    const w = g.workouts[bbl];
    // the decision month is now, so the monthly tick reaches its pull-back branch
    w.stage = "foreclosure"; w.saleM = g.month + 3; w.decideM = g.month;
    // the coupon clears many times over; the payoff does not
    g.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
    g.cash = Math.min(h.loan.balance * 0.2, h.loan.monthlyPmt * 24);
    // the firm is not left to refinance it and pay the gap (case E below): the pull-back alone is under test
    g.noAutoCure = true;
    return { g, bbl, h };
  };
  for (const [name, run] of [["the July docket", (g) => E.reinstateFundedForeclosures(g, parcels)], ["the monthly tick", (g) => E.tickWorkouts(g, parcels)]]) {
    const late = filed(13);
    check(E.couponFundable(late.g, parcels, late.h), `${name}: the coupon is fundable (the case under test)`);
    run(late.g);
    check(late.g.workouts?.[late.bbl]?.stage === "foreclosure", `${name}: 13 months past maturity on its last extension, it stays filed (${late.g.workouts?.[late.bbl]?.stage ?? "no file"})`);
    const early = filed(8);
    run(early.g);
    check(early.g.workouts?.[early.bbl]?.stage === "notice", `${name}: 8 months past, inside the holdover year, a fundable coupon still pulls it back (${early.g.workouts?.[early.bbl]?.stage ?? "no file"})`);
  }
}

// ---- THE DAY A LOAN COMES DUE, AND THE FILE AFTER IT (the player's own loan bugs, 2026-12-22). Each case is one loan on
// one building, so the month's books are the loan's own.
const K = (x) => `$${Math.round(x / 1e3)}K`;
const month = (g) => { const n = E.advanceMonth(g, parcels, bbls, adjacency); return { n, b: n.booksMonthly.at(-1), said: n.news.filter((x) => x.q === n.month).map((x) => x.text).join(" || ") }; };
const ltvLoan = (g, bbl, ltv) => {
  const h = g.holdings[bbl], L = h.loan;
  L.balance = L.principal = Math.round(E.ownedHoldingValue(g, parcels, h) * ltv);
  L.monthlyPmt = Math.round((L.balance * L.ratePct) / 1200); L.ioUntilM = g.month + 120; L.minDSCR = 0; L.maxLTV = 9;
  g.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  return L;
};
const fileOn = (g, bbl) => { const L = g.holdings[bbl].loan; L.maturityM = g.month - 1; E.openWorkout(g, bbl, "balloon", Math.round(L.balance * 1.01)); return g.workouts[bbl]; };
const lineFull = (g) => { const lim = E.locLimit(g, parcels); g.loc = { balance: lim, drawnTotal: lim, interestPaid: 0 }; };

console.log("\nD. paying a defaulted loan monthly costs what the notice says\n");
{
  const { g, bbl } = setUp(4242);
  const L = ltvLoan(g, bbl, 1.4);
  fileOn(g, bbl);
  g.cash = L.monthlyPmt * 8; lineFull(g);
  const says = Math.round(L.monthlyPmt + L.balance * 0.04 / 12);   // four points of default interest
  const on = E.serviceWorkout(g, bbl, true, parcels);
  const { n, b } = month(on.s);
  // the line's own interest is booked beside it: the same month without the monthly payment is what that costs
  const off = month(structuredClone(g)).b;
  const extra = b.debtSvc - off.debtSvc;
  check(!on.err && n.workouts[bbl].servicedMs === 1, `the month counts as paid (${on.err ?? n.workouts[bbl].servicedMs})`);
  check(Math.abs(L.monthlyPmt + extra - says) <= 1, `${K(says)} a month on the notice; charged ${Math.round(L.monthlyPmt)} with the building's payment and ${Math.round(extra)} on top`);
}

console.log("\nE. a new loan that is short: the player pays the gap, not the loan\n");
{
  const { g, bbl } = setUp(4242);
  const L = ltvLoan(g, bbl, 0.98);
  g.cash = L.balance * 3; L.maturityM = g.month + 1;
  const r = month(g), l1 = r.n.holdings[bbl].loan;
  check(!!l1 && l1.balance < L.balance && l1.originM === r.n.month, `a new loan of ${K(l1?.balance ?? 0)} on the ${K(L.balance)} owed`);
  check(!!l1 && Math.abs(r.b.borrowed + (L.balance - l1.balance)) <= 1, `the other ${K(L.balance - (l1?.balance ?? 0))} came from cash (booked ${K(r.b.borrowed)}), with ${K(g.cash)} there to pay it all`);
  // nobody lends on it: the balance is repaid with no fee for a loan that was never made
  const none = setUp(4242), L0 = ltvLoan(none.g, none.bbl, 0.98);
  none.g.cash = L0.balance * 3; L0.maturityM = none.g.month + 1;
  for (const l of none.g.lenders) l.failedM = none.g.month;
  const r0 = month(none.g);
  check(!r0.n.holdings[none.bbl].loan && Math.abs(r0.b.borrowed + L0.balance) <= 1, `no lender open: the ${K(L0.balance)} is repaid (booked ${K(r0.b.borrowed)})`);
  check(r0.b.debtSvc <= L0.monthlyPmt + 1, `and no fee is charged on it (debt service ${Math.round(r0.b.debtSvc)}, the month's payment ${L0.monthlyPmt})`);
}

console.log("\nF. a renewal over the player's limit waits for the player\n");
{
  const { g, bbl } = setUp(4242);
  const L = ltvLoan(g, bbl, 0.4);
  L.product = "savings"; L.floating = false; L.ratePct = 1.5; L.monthlyPmt = Math.round((L.balance * 1.5) / 1200);
  g.cash = L.balance * 3; L.maturityM = g.month + 1;
  const free = month(structuredClone(g));
  check(free.n.holdings[bbl].loan?.renewedM === free.n.month, `with no limit it renews on its own (${free.n.holdings[bbl].loan?.ratePct}% after 1.5%)`);
  g.debtPolicy = { rollMaxJumpBp: 100 };
  const stop = (mo) => { const s = structuredClone(g); s.holdings[bbl].loan.maturityM = s.month + mo; return E.attentionItems(s, parcels).find((x) => x.key.startsWith(`balloon:${bbl}`)); };
  const [far, near, last] = [stop(12), stop(6), stop(1)];
  check(!far.soft && !near.soft && near.critical && last.critical && new Set([far.key, near.key, last.key]).size === 3, `it stops the clock three times on the way (${[far, near, last].map((x) => x.key.split(":").slice(2).join(":")).join(", ")})`);
  const r = month(structuredClone(g)), l1 = r.n.holdings[bbl].loan;
  check(l1?.balance === L.balance && r.n.workouts?.[bbl]?.cause === "balloon" && Math.abs(r.b.borrowed) < 1, `over the limit it is neither renewed nor paid off (${K(l1?.balance ?? 0)} owed, file ${r.n.workouts?.[bbl]?.cause ?? "none"})`);
  check(/over your limit of 1.00/i.test(r.said), "and the news says it was the limit");
  // a floating loan beside a fixed one: over its own benchmark, whatever short rates are today
  const f = structuredClone(g), F = f.holdings[bbl].loan;
  F.product = "cordage"; F.floating = true; F.spread = 9; F.ratePct = 2;
  f.holdings[bbl].loan.maturityM = f.month + 6;
  const it = E.attentionItems(f, parcels).find((x) => x.key.startsWith(`balloon:${bbl}`));
  check(it.key.endsWith(":rolls"), `a 9-point floater reading 2% today is not a rate rise to a fixed loan (${it.key.split(":").slice(2).join(":")})`);
}

console.log("\nG. a player who asked to be asked is not cured by his firm\n");
{
  const { g, bbl } = setUp(4242);
  const L = ltvLoan(g, bbl, 0.4);
  fileOn(g, bbl);
  g.cash = L.balance * 3;
  const ask = structuredClone(g); ask.noAutoCure = true;
  const r = month(ask);
  check(!!r.n.workouts?.[bbl] && Math.abs(r.b.borrowed) < 1, `asked: the file stays and nothing is paid (${K(-r.b.borrowed)})`);
  const pay = E.cureWorkout(structuredClone(r.n), parcels, bbl);
  check(!pay.err && !pay.s.workouts?.[bbl], `his own payment still clears it (${pay.err ?? "cleared"})`);
  const auto = month(g);
  check(!auto.n.workouts?.[bbl] && Math.abs(auto.b.borrowed) < 1 && auto.n.holdings[bbl].loan?.renewedM === auto.n.month, `left to the firm, it is refinanced in full and the balance stays borrowed (${K(-auto.b.borrowed)} paid down)`);
}

console.log("\nH. an extension's higher rate is charged on a floating loan\n");
{
  const { g, bbl } = setUp(4242);
  const L = ltvLoan(g, bbl, 1.4);
  L.product = "cordage"; L.floating = true; L.bench = "short"; L.spread = 4; delete L.cap; L.ratePct = 5; L.lender = "Cordage Debt Partners";
  g.cash = L.balance * 0.3; lineFull(g);
  fileOn(g, bbl);
  const r = E.requestForbearance(g, parcels, bbl);
  check(!r.err, `the extension is granted (${r.err ?? "yes"})`);
  if (!r.err) {
    const bump = +(r.s.holdings[bbl].loan.ratePct - L.ratePct).toFixed(2);
    const n = month(r.s).n, l1 = n.holdings[bbl].loan;
    const bench = n.econ.shortIndex;
    check(bump > 0 && Math.abs(l1.ratePct - (bench + 4 + bump)) < 0.02, `next month it charges ${l1.ratePct}%: the benchmark ${bench.toFixed(2)}, the 4.00 margin and the ${bump} step`);
    check(l1.monthlyPmt >= Math.floor((l1.balance * l1.ratePct) / 1200), "and the payment covers it");
  }
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
