// A mezz balloon in default is the JUNIOR's file, and curing it retires the
// junior — never the senior.
//
// The leak this guards (found by the wave-1 debt review, 2026-11-28): the mezz
// balloon opened its workout file without `junior`, so the file named the
// senior's bank, priced the senior's balance as the cure, put the performing
// first mortgage up for sale as a defaulted loan, and the cure then retired
// the SENIOR and left the matured mezz on the deed. A mezz with no senior in
// front of it was then never serviced again (tickLoan returned before the
// junior whenever the senior was gone): its coupons and balloon were free
// money. Passing `junior` alone was worse — the cure cheque was three coupons
// and the senior was erased for it.
//
// (vi) is the same stack on the courthouse steps: the junior takes the first
// loss, and each note's hole is booked to that note's holder (auction.ts).
//
//   pnpm engine && node test/mezz-cure.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const check = (ok, msg) => {
  if (!ok) { fails++; console.log("  FAIL", msg); }
  else console.log("  OK  ", msg);
};
const K = (x) => `$${Math.round(x / 1e3)}K`;
const adv = (g) => E.advanceMonth(g, parcels, bbls, adjacency);
const books = (g) => g.booksMonthly?.at(-1) ?? {};

// mezz-sale.mjs's stack: $25M, a cash purchase, a 50% Harbor senior (IO, covenant
// holiday so no equity cure muddies the books), Cordage mezz: the first listing $25M
// can close on that Cordage will write behind.
let stack = null;
function setup() {
  for (let seed = 12007; !stack && seed < 12027; seed++) {
    const g0 = E.firstListings(E.newGame(seed, parcels, 25_000_000), parcels, bbls);
    for (const l of g0.listings) {
      const bought = E.buyListing(g0, parcels, l.bbl, "cash");
      if (bought.err || !bought.s.holdings[l.bbl]) continue;
      const g = bought.s, bbl = l.bbl, h = g.holdings[bbl];
      const asIs = Math.round(E.ownedHoldingValue(g, parcels, h));
      const senior = Math.round((asIs * 0.5) / 25_000) * 25_000;
      h.loan = {
        product: "harbor", principal: senior, balance: senior, ratePct: 6, spread: 2,
        ioUntilM: g.month + 36, amortYears: 30, maturityM: g.month + 60,
        monthlyPmt: Math.round((senior * 6) / 100 / 12), minDSCR: 1.2, maxLTV: 0.8,
        sweep: false, cleanQs: 0, originM: g.month - 12, origValue: asIs,
        prepay: "open", prepayUntilM: g.month - 1, holidayUntilM: g.month + 99,
      };
      const placed = E.placeMezz(g, parcels, bbl);
      if (!placed.err) { stack = { g: placed.s, bbl }; break; }
    }
  }
  if (!stack) throw new Error("no listing $25M can buy and Cordage will write a mezz on");
  return structuredClone(stack);
}

console.log("— (i) a mezz balloon the firm cannot repay opens the JUNIOR's file —");
let { g, bbl } = setup();
const h0 = g.holdings[bbl];
const seniorBal = h0.loan.balance, seniorPmt = h0.loan.monthlyPmt;
const mezzBal = h0.mezz.balance, holder = h0.mezz.holder ?? "Cordage Debt Partners";
h0.mezz.maturityM = g.month + 1;
g.cash = Math.max(50_000, mezzBal * 0.4 - E.locAvailable(g, parcels));
g = adv(g);
{
  const w = g.workouts?.[bbl], h = g.holdings[bbl];
  check(!!w && w.junior === true && w.cause === "balloon",
    `file open, junior, balloon (${w ? `${w.cause}/${w.stage} junior=${!!w.junior}` : "none"})`);
  check(w?.lender === holder, `the file is the mezz holder's (${w?.lender})`);
  const due = Math.round(mezzBal + (w?.accrued ?? 0));
  check(Math.abs((w?.cure ?? 0) - due) <= 1, `cure is the mezz balloon and its default interest: ${K(w?.cure ?? 0)} vs ${K(due)}`);
  check(h.loan && h.loan.balance === seniorBal && !h.loan.holder,
    `senior untouched and not sold (${h.loan ? `${K(h.loan.balance)} holder ${h.loan.holder ?? "bank"}` : "gone"})`);
}

console.log("— (ii) while the junior's file is open both notes are serviced —");
g = adv(g);
{
  const h = g.holdings[bbl], b = books(g);
  const coupon = h.mezz?.monthlyPmt ?? 0;
  check(coupon > 0 && (b.debtSvc ?? 0) >= seniorPmt + coupon - 1,
    `debt service carries the senior ${K(seniorPmt)} and the mezz coupon ${K(coupon)} (books ${K(b.debtSvc ?? 0)})`);
  check(!g.news.some((n) => /sold your defaulted loan/.test(n.text)), "nobody sold the performing senior");
}

console.log("— (iii) money arrives: the cure retires the mezz, the senior stays —");
{
  const coupon = g.holdings[bbl].mezz.monthlyPmt;
  g.cash += 1.2 * mezzBal;
  g = adv(g);
  const h = g.holdings[bbl], b = books(g);
  check(!g.workouts?.[bbl], "file closed");
  check(!h.mezz, `mezz retired (${h.mezz ? K(h.mezz.balance) : "none"})`);
  check(h.loan && h.loan.balance === seniorBal, `senior still ${K(seniorBal)} (${h.loan ? K(h.loan.balance) : "gone"})`);
  check(Math.abs((b.borrowed ?? 0) + mezzBal) <= 1, `books borrowed ${K(b.borrowed ?? 0)} == -mezz ${K(mezzBal)}`);
  check((b.debtSvc ?? 0) <= seniorPmt + coupon + 0.01 * mezzBal + 2,
    `debt service is payments plus the default interest, not principal (${K(b.debtSvc ?? 0)} <= ${K(seniorPmt + coupon + 0.01 * mezzBal)})`);
  check(g.news.some((n) => n.q === g.month && n.text.startsWith("Mezzanine loan on ") && n.text.endsWith(` to ${holder}. First mortgage unchanged.`) && /repaid in full/.test(n.text)), "news says the mezz was repaid and the senior stands");
}

console.log("— (iv) a mezz that outlives its senior is still serviced, and still matures —");
{
  let { g: g4, bbl: b4 } = setup();
  const h = g4.holdings[b4];
  h.loan = null;                       // the senior is gone (paid off), the junior is live
  const m0 = h.mezz.balance;
  g4.cash = 2_000_000;
  g4 = adv(g4);
  const hm = g4.holdings[b4].mezz, b = books(g4);
  check(hm && hm.balance === m0, `mezz balance unchanged ${K(m0)} (${hm ? K(hm.balance) : "gone"})`);
  check(hm && (b.debtSvc ?? 0) >= hm.monthlyPmt - 1, `the coupon was paid (${K(b.debtSvc ?? 0)} >= ${K(hm?.monthlyPmt ?? 0)})`);
  hm.maturityM = g4.month + 1;
  g4 = adv(g4);
  const b2 = books(g4);
  check(!g4.holdings[b4].mezz, "at maturity, with the cash, the mezz is retired");
  check(Math.abs((b2.borrowed ?? 0) + m0) <= 1, `books borrowed ${K(b2.borrowed ?? 0)} == -mezz ${K(m0)}`);
}

console.log("— (v) the old leak: a junior balloon file's cure prices and retires the junior —");
{
  let { g: g5, bbl: b5 } = setup();
  const h = g5.holdings[b5];
  const sen = h.loan.balance, mez = h.mezz.balance;
  h.mezz.maturityM = g5.month;
  E.openWorkout(g5, b5, "balloon", mez, true);
  // The purse is sized off the stack, as (iii) sizes it: these were $400K and
  // $2M against a $606K mezz, and the stack is whatever building the seed
  // lists first — f8743743 re-rolled the roster's draws and the same setup now
  // places a $3.05M mezz, so $2M no longer covered the cure it was meant to.
  g5.cash = Math.max(0, Math.round(mez * 0.66) - E.locAvailable(g5, parcels));
  const r = E.cureWorkout(g5, parcels, b5);
  check(/Cure costs/.test(r.err ?? ""), `short of the cure, it refuses (${r.err ?? r.msg})`);
  check(r.s.holdings[b5].loan?.balance === sen, "senior intact after the refusal");
  g5.cash = Math.round(mez * 1.2);
  const cash0 = g5.cash, loc0 = g5.loc?.balance ?? 0;
  const r2 = E.cureWorkout(g5, parcels, b5);
  const h2 = r2.s.holdings[b5];
  const paid = cash0 - r2.s.cash + ((r2.s.loc?.balance ?? 0) - loc0);
  check(!r2.err, `cured (${r2.err ?? r2.msg})`);
  check(h2.loan?.balance === sen, `senior intact ${K(sen)} (${h2.loan ? K(h2.loan.balance) : "gone"})`);
  check(!h2.mezz, "mezz retired");
  check(Math.abs(paid - mez) <= 1, `paid ${K(paid)} == the cure ${K(mez)}`);
}

// (vi) THE STEPS: THE JUNIOR TAKES THE FIRST LOSS, EACH HOLE TO ITS OWN HOLDER.
// The auction charged the senior's claim first, and to the lender on the file:
// a senior file's bank ate the hole the mezz behind it was there for, and a
// junior file's mezz lender was booked the senior's hole as its own (with its
// own default interest counted as the senior's). The net pays the senior's
// claim first; the shortfall is the junior's up to its whole claim (balance
// and, on its own file, its default interest), the senior's after that.
console.log("— (vi) on the steps the junior takes the first loss, each hole to its own holder —");
{
  // To the foreclosure sale: the file in foreclosure, the firm with no cash and no line.
  const toSteps = (junior, o = {}) => {
    const { g: s, bbl: b } = setup();
    const h = s.holdings[b];
    const asIs = Math.round(E.ownedHoldingValue(s, parcels, h));
    if (o.seniorFrac) { h.loan.balance = h.loan.principal = Math.round(asIs * o.seniorFrac); h.loan.monthlyPmt = Math.round(h.loan.balance * 0.005); }
    if (o.mezzBal !== undefined) h.mezz.balance = h.mezz.principal = o.mezzBal;
    if (o.recourse) h.loan.recourse = true;
    // (bought for what it owes: the debt cleared is no gain, so no tax is in what the firm paid)
    h.costBasis = Math.max(h.costBasis, h.loan.balance + h.mezz.balance + (o.accrued ?? 0));
    E.openWorkout(s, b, "arrears", 1, junior);
    const w = s.workouts[b];
    w.stage = "foreclosure"; w.saleM = s.month - 1; w.accrued = o.accrued ?? 0;
    s.cash = 0;
    const owed = Math.round(h.loan.balance + h.mezz.balance + w.accrued);
    const sName = E.loanLender(h.loan), mName = h.mezz.holder ?? "Cordage Debt Partners";
    const co = (n) => E.lenderByName(s, n)?.chargeOffsTotal ?? NaN;
    const before = { sen: co(sName), mez: co(mName), cash: s.cash, dep: E.depositsOn(h) };
    const claim = { sen: h.loan.balance + (junior ? 0 : w.accrued), mez: h.mezz.balance + (junior ? w.accrued : 0) };
    E.settleForeclosures(s, parcels);
    const ex = s.exits.at(-1);
    return {
      gone: !s.holdings[b] && !!ex && ex.bbl === b, sName, mName, claim, lender: w.lender,
      sen: co(sName) - before.sen, mez: co(mName) - before.mez,
      // the cash the firm paid on the deficiency (tenant deposits leave with the deed)
      youPaid: before.cash - s.cash - before.dep,
    };
  };

  // (the shortfall is measured against what the building is worth, so each of these owes more than that)
  const a = toSteps(false, { seniorFrac: 0.9 });
  const shortA = a.sen + a.mez;
  check(a.gone && a.lender === a.sName && shortA > 0,
    `senior file to the steps: sold, ${K(shortA)} short (file ${a.lender})`);
  check(shortA <= a.claim.mez && a.mez === shortA && a.sen === 0,
    `a hole inside the mezz's ${K(a.claim.mez)} claim is all the mezz's: ${a.mName} ${K(a.mez)}, ${a.sName} ${K(a.sen)} (was all ${a.sName}'s)`);

  const b2 = toSteps(true, { seniorFrac: 1.1, mezzBal: 20_000, accrued: 5_000 });
  const shortB = b2.sen + b2.mez;
  check(b2.gone && b2.lender === b2.mName && shortB > b2.claim.mez,
    `junior file whose hole (${K(shortB)}) beats the junior's whole claim (${K(b2.claim.mez)}): file ${b2.lender}`);
  check(Math.abs(b2.mez - b2.claim.mez) <= 1,
    `the junior loses its whole claim, balance and its own default interest: ${K(b2.mez)} == ${K(b2.claim.mez)} (was the whole ${K(shortB)})`);
  check(b2.sen > 0 && Math.abs(b2.sen - (shortB - b2.claim.mez)) <= 1,
    `the rest is the senior's, booked to ${b2.sName}: ${K(b2.sen)} (was ${K(0)})`);
  check(Math.abs(b2.youPaid) <= 1, `non-recourse: the firm paid nothing (${K(b2.youPaid)})`);

  const c = toSteps(true, { seniorFrac: 1.1, mezzBal: 20_000, accrued: 5_000, recourse: true });
  check(c.gone && Math.abs(c.mez - c.claim.mez) <= 1 && c.sen === 0,
    `a guarantee on the senior: ${c.mName} still writes off its ${K(c.claim.mez)}, ${c.sName} nothing (${K(c.sen)})`);
  check(c.youPaid > 0 && Math.abs(c.youPaid - (shortB - c.claim.mez)) <= 1,
    `the firm pays the senior's deficiency only: ${K(c.youPaid)} == ${K(shortB - c.claim.mez)} (was the whole ${K(shortB)})`);
}

console.log(fails ? `\n${fails} FAIL` : "\nmezz cure: all OK");
process.exit(fails ? 1 : 0);
