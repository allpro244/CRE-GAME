// A FUND IS FUNDED OR IT DEFAULTS (owner, F19).
//   node test/fund-default.mjs
//
// The vehicle pays its bills from cash, then a call on uncalled commitments,
// then a GP protective advance at the sponsor's line rate (types.ts
// vehiclePay). The advance was uncapped: seed 12007's bot fund ran the
// sponsor's account as its credit line to $2.54M on a $2.5M fund — 101% of
// commitments — and the sponsor's cash fell from $2.46M to $28K. An LPA caps
// fund-level indebtedness (fund.ts FUND_BORROW_CAP, 15% of commitments, ILPA
// model LPA); past it the vehicle defaults, its LPs remove the GP and wind it
// up in kind, and the GP is repaid from the trust as far as its NAV reaches.
//
// Checks:
//   1. the cap is 15% of commitments; under it, interest accrues, no default
//   2. a bill that carries the advance over the cap defaults the vehicle at the
//      close: settled, failed, every deed in kind although the sponsor holds
//      $50M; the sponsor's cash moves only by the deposits it advances; the
//      trust note is the GP's claim on the trust; on the record once
//   3. that month reconciles: Δ(cash + fund.cash) == books + Δloc + Δdeposits
//   4. a fund job in the ground at default goes to the receiver; its surplus
//      repays the advance first
//   5. a discretionary paydown on a fund deed that would cross the cap is
//      refused with the LPA's words; one under it goes through
//   6. interest alone crossing the cap is a default
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};
const M = (n) => `$${(n / 1e6).toFixed(3)}M`;
const clone = (g) => structuredClone(g);

// The conserve identity's lists (test/conserve.mjs).
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const ledger = (g) => { let t = 0; for (const e of g.books ?? []) { for (const k of IN) t += e[k] ?? 0; for (const k of OUT) t -= e[k] ?? 0; } return t; };
const deposits = (g) => Object.values(g.holdings).reduce((a, h) => a + h.tenants.reduce((b, t) => b + (t.deposit ?? 0), 0), 0);
const pos = (g) => g.cash + (g.fund?.cash ?? 0) - (g.loc?.balance ?? 0) - deposits(g);

const SIZE = 10_000_000;
const freshFund = (over = {}) => ({
  lend: true, raisedM: 0, size: SIZE, uncalled: 0, cash: SIZE,
  called: SIZE, distributed: 0, promotePaid: 0, prefAccrued: 0,
  investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: Math.round(SIZE * 0.03),
  ...over,
});

// A sponsor with $50M of its own and a $10M vehicle that bought `nFund`
// stabilised buildings for cash. The vehicle is then left with no cash and
// nothing to call — every further bill is a GP advance.
function setup(seed, nFund) {
  let g = E.firstListings(E.newGame(seed, parcels, 50_000_000), parcels, bbls);
  g.fund = freshFund();
  const fund = [];
  for (let m = 0; m < 48 && fund.length < nFund; m++) {
    for (const L of [...(g.listings ?? [])]) {
      if (fund.length >= nFund) break;
      const rec = E.resolveRec(parcels, g, L.bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || L.ask < 300_000 || L.ask > 2_400_000) continue;
      g.fundSplit = 1;
      const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
      if (r.err || !r.s.holdings[L.bbl]) continue;
      g = r.s;
      fund.push(L.bbl);
    }
    g.fundSplit = 0;
    if (fund.length < nFund) g = E.advanceMonth(g, parcels, bbls, adjacency);
  }
  g.fundSplit = 0;
  const f = g.fund;
  f.raisedM = g.month; f.investEndM = g.month + 60; f.lifeEndM = g.month + 120;
  // What the vehicle did not spend went back to its partners: no cash, nothing to call.
  f.distributed += Math.max(0, f.cash); f.cash = 0; f.uncalled = 0;
  return { g, fund: fund.filter((b) => g.holdings[b]) };
}
const navOf = (g) => {
  let nav = 0;
  for (const h of Object.values(g.holdings)) {
    if (!h.fundOwned) continue;
    // (what a sale would leave after its costs: the trust still has to sell it)
    E.touched(g);
    nav += Math.max(0, Math.round(E.saleTaxQuote(h, E.ownedHoldingValue(g, parcels, h), g).net - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0)));
  }
  return nav;
};
const fundDeposits = (g) => Object.values(g.holdings).filter((h) => h.fundOwned).reduce((a, h) => a + E.depositsOn(h), 0);
const defaultEvents = (g) => (g.sponsor?.events ?? []).filter((e) => e.kind === "forced" && e.address === "fund default").length;

const { g: g0, fund } = setup(9101, 4);
ok("setup: a $10M vehicle with three or four deeds and a $50M sponsor", fund.length >= 3 && g0.cash > 40e6, `${fund.length} deeds, sponsor ${M(g0.cash)}`);
const CAP = E.fundAdvanceCap(g0.fund);

// ---- 1. THE CAP, AND UNDER IT ---------------------------------------------
{
  ok("the cap is 15% of commitments", CAP === 1_500_000 && E.FUND_BORROW_CAP === 0.15, M(CAP));
  const g = clone(g0);
  g.fund.gpAdvance = 1_400_000;
  E.tickFund(g);
  const f = g.fund;
  ok("a $1.4M advance under the cap: no default, the fund lives", f.defaultM === undefined && !f.settled);
  ok("...and its interest accrues at the line rate", (f.gpAdvance ?? 0) > 1_400_000 && (f.advInterest ?? 0) > 0,
    `advance ${M(f.gpAdvance)}, interest ${M(f.advInterest ?? 0)}`);
  ok("the room under the cap is what is left of it", E.fundAdvanceRoom(f) === Math.max(0, CAP - f.gpAdvance), M(E.fundAdvanceRoom(f)));
}

// ---- 2. A BILL OVER THE CAP: DEFAULT, IN KIND ------------------------------
{
  const g = clone(g0);
  g.fund.gpAdvance = CAP - 10_000;
  // A deposit handed back from a vehicle with no cash: the sponsor advances it.
  const c0 = g.cash;
  const adv = E.vehiclePay(g, 50_000, "deposit");
  ok("setup: a $50K bill the vehicle cannot pay is advanced, past the cap", adv === 50_000 && g.fund.gpAdvance > CAP && g.cash === c0 - 50_000,
    `advance ${M(g.fund.gpAdvance)} vs cap ${M(CAP)}`);
  // The close, in the sim's order: tickFund, then windDownFund (sim.ts).
  const n = clone(g);
  const cash0 = n.cash;
  E.tickFund(n);
  ok("the vehicle defaults at the close", n.fund.defaultM === n.month && n.fund.extendedTo === n.month, `defaultM ${n.fund.defaultM}`);
  const nav = navOf(n), deps = fundDeposits(n), owed = Math.round(n.fund.gpAdvance);
  const claim = E.gpInterestInFund({ ...n.fund, gpAdvance: owed + deps }, nav);
  E.windDownFund(n, parcels);
  const f = n.fund;
  ok("...is wound up and stamped failed", f.settled === true && f.failed === true);
  const left = fund.filter((b) => n.holdings[b]);
  ok("every fund deed went in kind although the sponsor holds $50M", left.length === 0 && f.inKind === fund.length && cash0 > 40e6,
    `${fund.length - left.length} of ${fund.length} gone, ${f.inKind ?? 0} in kind`);
  ok("the sponsor's cash moved only by the deposits it advanced to the trust", Math.abs((n.cash - cash0) + deps) < 1,
    `Δcash ${M(n.cash - cash0)} vs deposits ${M(-deps)}`);
  const note = n.trustNote?.balance ?? 0;
  ok("the trust note is the GP's claim on the trust: advance senior (deposits included), co-invest pro rata", Math.abs(note - claim) <= 1_000,
    `note ${M(note)} vs claim ${M(claim)} on NAV ${M(nav)}`);
  const writtenOff = Math.max(0, owed + deps - nav);
  const news = n.news.find((x) => /defaulted fund is wound up/.test(x.text))?.text ?? "";
  ok("what the trust cannot cover is written off and said", writtenOff > 0 ? /written off/.test(news) : !/written off/.test(news),
    `written off ${M(writtenOff)} · "${news.slice(0, 140)}"`);
  ok("the vehicle is not left overdrawn", f.cash >= 0, M(f.cash));
  ok("the default is on the sponsor's record exactly once", defaultEvents(n) === 1, `${defaultEvents(n)} events`);
  // The investors read it off the record (reputation.ts playerEvidence): a
  // credit event and the fund's multiple, judged as every realised vehicle is.
  // No separate gate on the next raise — the record is the mechanism.
  const evid = E.playerEvidence(n);
  ok("the investors' record carries the default as a credit event, and the fund's outcome",
    evid.some((e) => e.kind === "credit" && /fund default/.test(e.label)) && evid.some((e) => e.kind === "investor" && /Your fund/.test(e.label)),
    evid.filter((e) => /fund/i.test(e.label)).map((e) => `${e.label} (${e.ev.toFixed(1)})`).join("; "));

  // ---- 3. ...THROUGH THE MONTH: THE MONTH RECONCILES -----------------------
  const p0 = pos(g), l0 = ledger(g);
  const t = E.advanceMonth(clone(g), parcels, bbls, adjacency);
  ok("on the tick: the fund defaults the next month and settles failed", t.fund.defaultM === t.month && t.fund.settled && t.fund.failed,
    `defaultM ${t.fund.defaultM} month ${t.month}`);
  ok("...with no fund deed left", fund.every((b) => !t.holdings[b]?.fundOwned));
  const drift = (pos(t) - p0) - (ledger(t) - l0);
  ok("Δ(cash + fund.cash) == books + Δloc + Δdeposits over the default month", Math.abs(drift) < 5, `residual $${drift.toFixed(2)}`);
  ok("...on the record once", defaultEvents(t) === 1, `${defaultEvents(t)} events`);
  ok("...and no 'fund raised and returned' milestone", !t.news.some((x) => x.q === t.month && /Milestone: A fund raised and returned/.test(x.text)));
}

// ---- 4. A FUND JOB IN THE GROUND GOES TO THE RECEIVER ----------------------
{
  const g = clone(g0);
  // Test-only surgery: one fund deed becomes a job in the ground, all equity,
  // no construction loan, so the receiver's sale clears a surplus. The other
  // fund deeds stay buildings.
  const b = fund[0];
  const h = g.holdings[b];
  const rec = E.resolveRec(parcels, g, b);
  h.loan=null; delete h.mezz;
  const sunk = 3_000_000;
  g.developments[b] = { bbl: b, use: "multifamily", sf: rec.bldgArea, floors: rec.floors ?? 1, startM: g.month - 6, deliverM: g.month + 12,
    mix:{multifamily:rec.bldgArea}, hardCost:6_000_000, contract:"gmp", contingency:0, contingencyUsed:0, commitment:0, interestReserve:0, reserveUsed:0, equityBudget:6_000_000, ratePct:0, baseMonths:18, events:0, costTotal: 6_000_000, equitySpent: sunk, drawn: 0, loanBalance: 0, lender: "the construction lender" };
  g.fund.gpAdvance = CAP + 1;
  // What the receiver's sale clears: land plus 55% of what was sunk, less 5%
  // of sale costs, less a lien of zero (sim.ts receiverTakesJob).
  const surplus = Math.round(Math.round(E.landValue(rec, g.econ) + sunk * 0.55) * 0.95);
  const n = clone(g);
  E.tickFund(n);
  ok("setup: the job's surplus covers the advance", n.fund.defaultM === n.month && surplus >= n.fund.gpAdvance,
    `surplus ${M(surplus)} vs advance ${M(n.fund.gpAdvance)}`);
  const owed = Math.round(n.fund.gpAdvance), cash0 = n.cash, sold0 = n.fund.flows?.proceeds ?? 0;
  E.windDownFund(n, parcels);
  ok("a defaulted fund does not wait for its job to deliver: it settles this month", n.fund.settled === true);
  ok("the receiver took the job: no development is left on a fund deed", !n.developments[b] && !n.holdings[b]
    && !Object.values(n.developments).some((d) => n.holdings[d.bbl]?.fundOwned));
  ok("...and put the frame on the tape for someone else to finish", (n.cityJobs ?? []).some((j) => j.bbl === b && j.orphaned));
  const news = n.news.find((x) => /defaulted fund is wound up/.test(x.text))?.text ?? "";
  ok("the surplus repaid the GP advance first, in cash: nothing written off", n.cash - cash0 >= owed - 1 && !/written off/.test(news),
    `sponsor Δcash ${M(n.cash - cash0)} vs advance ${M(owed)} · "${news.slice(0, 120)}"`);
  ok("...and the rest of it went into the vehicle", (n.fund.flows?.proceeds ?? 0) - sold0 >= surplus - owed - 1,
    `${M((n.fund.flows?.proceeds ?? 0) - sold0)} into the purse`);
}

// ---- 5. A DISCRETIONARY ACTION CANNOT CROSS THE CAP ------------------------
{
  // A levered fund deed: buy one on a mortgage through the vehicle.
  let g = clone(g0);
  g.fund.cash = 5_000_000; g.fund.flows = undefined;
  let lev = null;
  for (let m = 0; m < 24 && !lev; m++) {
    for (const L of [...(g.listings ?? [])]) {
      const rec = E.resolveRec(parcels, g, L.bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || L.ask < 1_000_000 || L.ask > 6_000_000) continue;
      g.fundSplit = 1;
      const r = E.executePurchase(g, parcels, L.bbl, L.ask, "harbor", false, 0.6);
      g.fundSplit = 0;
      if (r.err || !r.s.holdings[L.bbl]?.loan) continue;
      g = r.s; lev = L.bbl; break;
    }
    if (!lev) g = E.advanceMonth(g, parcels, bbls, adjacency);
  }
  ok("setup: a levered fund deed", !!lev, lev ?? "none");
  if (lev) {
    g.fund.distributed += Math.max(0, g.fund.cash); g.fund.cash = 0; g.fund.uncalled = 0;
    g.fund.gpAdvance = CAP - 100_000;
    const bal = g.holdings[lev].loan.balance;
    const big = E.paydownLoan(g, parcels, lev, Math.min(Math.round(bal / 2), 400_000));
    ok("a paydown that would take the advance past the cap is refused with the LPA's words",
      !!big.err && /its agreement allows/.test(big.err) && big.s === g, big.err ?? "went through");
    const small = E.paydownLoan(g, parcels, lev, 50_000);
    ok("a paydown that stays under the cap goes through as an advance",
      !small.err && small.s.fund.gpAdvance > g.fund.gpAdvance && small.s.fund.gpAdvance <= CAP,
      small.err ?? `advance ${M(g.fund.gpAdvance)} → ${M(small.s.fund.gpAdvance)}`);
    // A refinance that brings cash to the table (a smaller loan) is the same cheque.
    const { quotes } = E.refiQuotes(g, parcels, lev);
    const q = quotes.find((x) => x.available && !x.mezz);
    if (q) {
      const r = E.refinance(g, parcels, lev, q.id, 0.05);
      const rose = !r.err && (r.s.fund.gpAdvance ?? 0) > (g.fund.gpAdvance ?? 0);
      ok("a refinance that would need a GP advance past the cap is refused, or needs no advance",
        r.err ? /its agreement allows/.test(r.err) || !/advance/.test(r.err) : !rose || r.s.fund.gpAdvance <= CAP,
        r.err ?? `advance ${M(r.s.fund.gpAdvance ?? 0)}`);
    }
  }
}

// ---- 6. INTEREST ALONE CROSSING THE CAP IS A DEFAULT -----------------------
{
  const g = clone(g0);
  g.fund.gpAdvance = CAP - 1;
  E.tickFund(g);
  ok("a month of interest that carries the advance over the cap defaults the vehicle", g.fund.defaultM === g.month,
    `advance ${M(g.fund.gpAdvance)} vs cap ${M(CAP)}`);
}

console.log(fails ? `\n${fails} fund-default failure(s)` : "\nfund-default pass");
process.exit(fails ? 1 : 0);
