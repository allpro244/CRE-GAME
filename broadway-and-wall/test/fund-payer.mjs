// WHOSE MONEY PAYS. A cost on a building comes out of the pot that owns it: the fund's on the fund's, each owner's part
// on a building both own. The fund's idle cash earns the bank's rate, its loans pay their own fees, it pays its own
// deposits, and your cash flow counts only what is yours. Every step balances: cash moved = the books + the line.
//   node test/fund-payer.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { loadCity } from "./city.mjs";
const E = await fixtureEngine();
const { parcels: P, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " · " + detail : ""}`); };
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const books = (g) => (g.books ?? []).reduce((a, y) => a + IN.reduce((b, k) => b + (y[k] ?? 0), 0) - OUT.reduce((b, k) => b + (y[k] ?? 0), 0), 0);
const pots = (g) => g.cash + (g.fund?.cash ?? 0) - (g.loc?.balance ?? 0) - Object.values(g.holdings).reduce((a, h) => a + (h.tenants ?? []).reduce((b, t) => b + (t.deposit ?? 0), 0), 0);
const balances = (what, a, b) => ok(`${what}: every dollar is in the books`, near(pots(b) - pots(a), books(b) - books(a)), `${Math.round(pots(b) - pots(a))} moved, ${Math.round(books(b) - books(a))} booked`);
const fund = (x = {}) => ({ raisedM: 0, size: 8e6, uncalled: 4e6, cash: 4e6, called: 4e6, distributed: 0, promotePaid: 0, prefAccrued: 0, investEndM: 60, lifeEndM: 120,
  pref: 0.08, promote: 0.2, gpCommit: 240_000, flows: { call: 4e6 }, deedTagged: 0, deedSettled: 0, deedInvested: 0, mgmtFee: 0.0125, ...x });
const set = (g, f) => { const n = structuredClone(g); f(n); E.touched(n); return n; };
const base = set(E.firstListings(E.newGame(4242, P, 5_000_000), P, bbls), (g) => { g.fund = fund(); });
/** A mortgaged building bought at `split`, the first on the market a lender takes. */
const bought = (split) => {
  const g = set(base, (n) => { n.fundSplit = split; });
  for (const l of g.listings) {
    const r = E.resolveRec(P, g, l.bbl);
    if (r.class === "land" || !(r.bldgArea > 0) || l.ask > 4e6 || l.ask < 1.5e6) continue;
    const q = E.executePurchase(g, P, l.bbl, l.ask, "harbor", false, 0.5);
    if (!q.err) return [q.s, l.bbl];
  }
  throw Error("no mortgaged purchase");
};

for (const [split, name] of [[1, "fund"], [0.6, "mixed"]]) {
  const [g0, bbl] = bought(split);
  const amt = 200_000;
  const poor = set(g0, (n) => { n.cash = split === 1 ? 5_000 : 100_000; n.loc = { ...n.loc, balance: 0 }; });
  const a = E.paydownLoan(poor, P, bbl, amt);
  ok(`${name}: a loan paydown is paid by its owner`, !a.err, a.err ?? "");
  if (!a.err) {
    const due = pots(poor) - pots(a.s), mine = poor.cash - a.s.cash, theirs = due - mine;
    ok(`${name}: the fund pays ${split * 100}%`, near(theirs, due * split), `fund ${Math.round(theirs)} of ${Math.round(due)}`);
    ok(`${name}: nothing was lent and no line drawn`, !(a.s.fund.gpAdvance > 0) && a.s.loc.balance === 0);
    balances(name, poor, a.s);
  }
  ok(`${name}: what can be paid on it counts the fund`, E.fundableNow(poor, P, { bbl }) > E.fundableNow(poor, P));
}
{
  const [g0, bbl] = bought(1);
  const dry = set(g0, (n) => { n.fund.cash = 50_000; n.fund.uncalled = 0; n.cash = 2e6; });
  const a = E.paydownLoan(dry, P, bbl, 200_000);
  ok("a dry fund's shortfall is a loan from you, as before", !a.err && a.s.fund.gpAdvance > 0 && dry.cash - a.s.cash === a.s.fund.gpAdvance, a.err ?? `lent ${a.s.fund.gpAdvance}`);
  if (!a.err) balances("dry fund", dry, a.s);
  // a refinance that pays out: its fee comes from the proceeds, not from a call
  const low = set(g0, (n) => { n.fund.cash = 0; n.cash = 3e6; const l = n.holdings[bbl].loan; l.balance = Math.round(l.balance * 0.4); l.originM = -60; l.prepay = undefined; });
  const q = E.refinance?.(low, P, bbl, "harbor", 1);
  if (!q) throw Error("no refinance call");
  ok("a refinance that pays out calls nobody", !q.err && q.s.fund.uncalled === low.fund.uncalled && q.s.fund.cash > 0, q.err ?? `fund ${Math.round(q.s.fund.cash)}, called ${low.fund.uncalled - q.s.fund.uncalled}`);
  if (!q.err) { ok("and leaves your cash alone", near(q.s.cash, low.cash)); balances("refinance", low, q.s); }
}
{
  // idle cash: the fund's earns what yours does
  const g = set(base, (n) => { n.fund.cash = 5e6; n.cash = 5e6; n.fund.mgmtFee = 0; });
  const n = E.advanceQuarter(g, P, bbls, adjacency);
  ok("idle fund cash earns interest", n.fund.flows.interest > 0, `${Math.round(n.fund.flows.interest)} on $5.0M`);
  balances("a month of interest", g, n);
}
{
  // the deposit, each way a contract can end
  for (const split of [1, 0.6, 0]) {
    const g = set(base, (n) => { n.fundSplit = split; });
    let r, l;
    for (l of g.listings) {
      const c = E.resolveRec(P, g, l.bbl);
      if (c.class === "land" || !(c.bldgArea > 0) || l.ask > 3e6) continue;
      r = E.negotiate(g, P, l.bbl, Math.round(l.ask * 1.1), false);
      if (r.s?.talks?.[l.bbl]?.agreed) break;
      r = null;
    }
    if (!r) throw Error("no contract");
    const t = r.s.talks[l.bbl], part = t.fundDeposit ?? 0;
    ok(`at ${split * 100}% fund, the fund pays its part of the deposit`, near(part, t.deposit * split) && near(g.cash - r.s.cash, t.deposit - part), `deposit ${t.deposit}, fund ${part}`);
    balances("deposit", g, r.s);
    const w = E.walkAway(r.s, P, l.bbl);
    ok("walking away loses it for whoever paid", near(w.s.cash, r.s.cash) && near(w.s.fund.cash, r.s.fund.cash));
    balances("walk", r.s, w.s);
    for (const at of [split, split === 0 ? 1 : 0]) {
      const c = E.closeDeal(set(r.s, (n) => { n.fundPicks[l.bbl] = at; }), P, l.bbl, "cash", 1);
      ok(`closing at ${at * 100}% puts each part on its own side`, !c.err && near(g.fund.cash + g.fund.uncalled - c.s.fund.cash - c.s.fund.uncalled, (g.cash + g.fund.cash + g.fund.uncalled - c.s.cash - c.s.fund.cash - c.s.fund.uncalled - (c.s.loc.balance - g.loc.balance)) * at, 5), c.err ?? "");
      if (!c.err) balances("closing", g, c.s);
    }
  }
}
{
  const [g1] = bought(1), [g6, b6] = bought(0.6), g0 = base;
  // on no cash of your own: what it earns is in the figure, and each deal left you a different sum
  const flow = (g) => E.portfolioMonthlyCF(set(g, (n) => { n.cash = 0; }), P);
  ok("your cash flow leaves the fund's building out", near(flow(g1), flow(g0)));
  ok("and counts the fund's fee", near(flow(g0) - flow(set(g0, (n) => { n.fund = null; })), Math.round(8e6 * 0.0125 / 12)));
  const whole = flow(set(g6, (n) => { delete n.holdings[b6].fundShare; })) - flow(g0);
  ok("and your 40% of a mixed one", near(flow(g6) - flow(g0), whole * 0.4));
}
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
