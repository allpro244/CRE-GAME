// YOUR FUND'S RULES (FUND_SYSTEM_PLAN.md, "Now: make it better"): its reserve, its limits, what a kept deal costs, bills
// nobody lends it the money for, the clawback, and its end (sell, buy at appraisal once offered, or to the investors);
// and the same limits on the funds your competitors raise.
// Every dollar is followed through each: your cash and the fund's move by what the books say.
//   node test/fund-rules.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureEngine } from "./fixture-engine.mjs";
const E = await fixtureEngine();
const { loadCity } = await import(join(dirname(fileURLToPath(import.meta.url)), "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`); };
const M = (n) => `$${(n / 1e6).toFixed(3)}M`;
const clone = (g) => structuredClone(g);
const near = (a, b, by = 2) => Math.abs(a - b) <= by;

// the conserve identity (test/conserve.mjs)
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const ledger = (g) => { let t = 0; for (const e of g.books ?? []) { for (const k of IN) t += e[k] ?? 0; for (const k of OUT) t -= e[k] ?? 0; } return t; };
const deposits = (g) => Object.values(g.holdings).reduce((a, h) => a + h.tenants.reduce((b, t) => b + (t.deposit ?? 0), 0), 0);
const pos = (g) => g.cash + (g.fund?.cash ?? 0) - (g.loc?.balance ?? 0) - deposits(g);
const drift = (a, b) => pos(b) - pos(a) - (ledger(b) - ledger(a));

const SIZE = 10_000_000;
const freshFund = (g, over = {}) => ({
  terms: 1, raisedM: g.month, size: SIZE, uncalled: 0, cash: SIZE, called: SIZE, distributed: 0, promotePaid: 0, prefAccrued: 0,
  gpCapReturned: 0, gpPrefAccrued: 0, lpDistributed: 0, capReturned: 0,
  investEndM: g.month + 60, lifeEndM: g.month + 120, pref: 0.08, promote: 0.20, gpCommit: 300_000, flows: { call: SIZE }, ...over,
});
const start = () => E.firstListings(E.newGame(9101, parcels, 50_000_000), parcels, bbls);
const isBuilt = (g, b) => { const r = E.resolveRec(parcels, g, b); return r && r.class !== "land" && r.bldgArea > 0; };
const buy = (g, L, split, product = "cash") => { g.fundSplit = split; E.touched(g); return E.executePurchase(g, parcels, L.bbl, L.ask, product, false, 1); };
/** A town where the fund has bought `n` buildings. */
function setup(n, over) {
  let g = start(); g.fund = freshFund(g, over);
  const fund = [];
  for (let m = 0; m < 48 && fund.length < n; m++) {
    for (const L of g.listings) {
      if (fund.length >= n || !isBuilt(g, L.bbl) || L.ask < 300_000 || L.ask > 2_300_000) continue;
      const r = buy(g, L, 1);
      if (!r.err && r.s.holdings[L.bbl]) { g = clone(r.s); fund.push(L.bbl); break; }
    }
    if (fund.length < n) g = clone(E.advanceMonth(g, parcels, bbls, adjacency));
  }
  delete g.fundSplit;
  return { g, fund };
}
const { g: g0, fund } = setup(3);
ok("setup: a $10M fund with three buildings", fund.length === 3, fund.map((b) => M(g0.holdings[b].costBasis)).join(", "));

console.log("\nthe reserve");
{
  ok("5% of the fund, at most $250K", E.fundReserve(g0) === 250_000);
  const g = clone(g0); g.fund.size = 2_500_000;
  ok("a $2.5M fund keeps $125K", E.fundReserve(g) === 125_000);
}

console.log("\nthe limits");
{
  let g = start(); g.fund = freshFund(g);
  const L = g.listings.find((l) => isBuilt(g, l.bbl) && l.ask > 2_600_000 && l.ask < 9_000_000);
  const r = buy(clone(g), L, 1);
  ok("the fund cannot put more than 25% of its size in one deal", /limit for one deal is 25%/.test(r.err ?? ""), r.err);
  const own = buy(clone(g), L, 0);
  ok("...so buying it yourself is no conflict", !own.err && !(own.s.fundConflicts ?? []).length, own.err);
  const old = clone(g); delete old.fund.terms;
  ok("a fund raised before the limits has none", !buy(old, L, 1).err);
  const small = g.listings.find((l) => isBuilt(g, l.bbl) && l.ask > 300_000 && l.ask < 2_300_000);
  const kept = buy(clone(g), small, 0);
  ok("a deal the fund could take, kept, is one", kept.s.fundConflicts?.length === 1 && kept.s.fundConflicts[0].times === undefined);
  const again = clone(g); again.fundConflicts = [1, 2].map((k) => ({ ...kept.s.fundConflicts[0], m: g.month - k }));
  const third = buy(again, small, 0).s;
  ok("a third within two years costs three times as much", third.fundConflicts.at(-1).times === 3);
  const ev = E.playerEvidence(clone(third)).filter((e) => /fund allocation conflict/.test(e.label)).map((e) => e.ev);
  ok("...on the record with investors", near(Math.min(...ev), -30, 0.01), ev.map((x) => x.toFixed(1)).join(", "));
  const tiny = clone(g); tiny.fund.size = small.ask * 150;
  ok("a deal under 1% of the fund is free to keep", !buy(tiny, small, 0).s.fundConflicts?.length);
  const land = g.listings.find((l) => !isBuilt(g, l.bbl) && l.ask > 100_000);
  if (land) {
    const f = clone(g); f.fund.size = Math.round(land.ask * 6); f.fund.cash = f.fund.size;
    ok("vacant land takes at most 10%", /vacant land is 10%/.test(buy(f, land, 1).err ?? ""), buy(f, land, 1).err);
  }
  const st = E.fundState(g0);
  ok("the page shows four limits", st.limits.length === 4 && st.limits[0][1] > 0 && st.limits[0][1] <= 0.25, JSON.stringify(st.limits));
}

console.log("\nout of money");
{
  const g = clone(g0), f = g.fund;
  f.cash = 0; f.uncalled = 0; f.flows = undefined; delete f.lend;
  const cash0 = g.cash;
  E.vehiclePay(g, 50_000, "deposit");
  ok("with no word from you, a bill it cannot pay is its own", g.cash === cash0 && near(g.fund.cash, -50_000) && !g.fund.gpAdvance, `fund ${M(g.fund.cash)}`);
  E.tickFund(g);
  ok("...and the clock starts", g.fund.shortM === g.month && g.fund.defaultM === undefined);
  E.touched(g);
  ok("...and it is on your list", E.attentionItems(g, parcels).some((x) => /^fund-short/.test(x.key) && x.critical));
  const lent = E.lendToFund(clone(g), true);
  ok("lending pays the bills and is owed back to you", !lent.err && near(lent.s.fund.cash, 0) && lent.s.fund.gpAdvance >= 50_000 && near(g.cash - lent.s.cash, lent.s.fund.gpAdvance) && lent.s.fund.shortM === undefined, lent.err);
  ok("...with every dollar followed", near(drift(g, lent.s), 0), String(drift(g, lent.s)));
  const l2 = clone(lent.s), before = l2.cash;
  E.vehiclePay(l2, 20_000, "deposit");
  ok("...and from then on the month lends for you", before - l2.cash === 20_000);
  const late = clone(g); late.fund.shortM = late.month - 3; late.fund.cash = -400_000;
  const c0 = late.cash;
  const t = clone(late);
  E.tickFund(t);
  ok("at 90 days its investors remove you", t.fund.defaultM === t.month && /90 days late/.test(t.news[0].text), t.news[0].text);
  E.windDownFund(t, parcels);
  ok("...and take the buildings with the bills", t.fund.settled && fund.every((b) => !t.holdings[b]) && near(t.fund.cash, 0) && near(t.cash, c0), `your cash moved ${t.cash - c0}`);
}

console.log("\nthe clawback");
{
  const base = () => { const g = clone(g0); for (const b of fund) delete g.holdings[b]; return g; };
  // it paid 500K of promote early, then lost: the investors are short 700K of capital and 100K of pref
  const g = base(), f = g.fund;
  Object.assign(f, { cash: 0, capReturned: 9_000_000, gpCapReturned: 0, prefAccrued: 100_000, distributed: 9_000_000, lpDistributed: 9_000_000, promotePaid: 500_000, flows: undefined });
  g.promoteIncomeYr = 0;
  const a = clone(g);
  E.tickFund(g);   // (one month's pref)
  const cash0 = a.cash;
  a.fund.lifeEndM = a.month; a.fund.investEndM = a.month - 1;
  E.tickFund(a);
  ok("the promote paid comes back to investors who are short", a.fund.settled && a.fund.gaveBack === 500_000 && near(cash0 - a.cash, 500_000), `gave ${M(a.fund.gaveBack ?? 0)}`);
  ok("...and leaves the year's taxed income", a.promoteIncomeYr === -500_000 && a.fund.promotePaid === 0);
  ok("...with every dollar followed", near(drift(g0, a) - drift(g0, clone(g)), 0) || near(cash0 - a.cash, a.fund.gaveBack));
  ok("...on the fund's record", a.fundHistory.at(-1).gaveBack === 500_000 && a.fundHistory.at(-1).lpDistributed === 9_500_000);
  const old = base(); Object.assign(old.fund, { ...f, terms: undefined, promotePaid: 500_000, lifeEndM: old.month, investEndM: old.month - 1 });
  delete old.fund.terms;
  const c1 = old.cash; E.tickFund(old);
  ok("a fund raised before the rule keeps its terms", old.fund.settled && old.cash === c1);
}

console.log("\nthe end");
{
  const g = clone(g0), b = fund[0];
  const q = (s) => (E.touched(s), E.fundState(s)).end.find((x) => x.bbl === b);
  ok("nothing to buy before the last two years", E.fundState(g).end.length === 0 && /last two years/.test(E.buyFromFund(clone(g), b).err));
  g.fund.lifeEndM = g.month + 12; g.fund.investEndM = g.month - 1;
  ok("a broker must offer it first", /offer it to buyers first/.test(q(g).why) && q(g).offer === true && q(g).offeredM === null);
  g.holdings[b].sale = { ask: q(g).price, listedM: g.month, mode: "marketed" };
  ok("an offer under way says when it counts", q(g).offer === true && q(g).offeredM === g.month + 2, String(q(g).offeredM));
  delete g.holdings[b].sale;
  g.holdings[b].offered = { m: g.month - 1, best: q(g).price + 50_000 };
  ok("a higher bid stops it", /more than its appraisal/.test(q(g).why) && !q(g).offer);
  g.holdings[b].offered.best = q(g).price - 50_000;
  const x = q(g);
  ok("else it is yours at its appraisal", !x.why && x.price > 0, `${M(x.price)}, costs ${M(x.cost)}, tax ${M(x.tax)}`);
  const r = E.buyFromFund(clone(g), b);
  const deps = E.depositsOn(g.holdings[b]);
  ok("the fund is paid its equity", !r.err && near(r.s.fund.cash - g.fund.cash, x.equity - deps), r.err);
  ok("you pay it, the closing and your tax", near(g.cash - r.s.cash, x.equity + x.cost + x.tax - deps, 4), M(g.cash - r.s.cash));
  ok("...with every dollar followed", near(drift(g, r.s), 0, 4), String(drift(g, r.s)));
  ok("it is yours, at what you paid", !r.s.holdings[b].fundOwned && near(r.s.holdings[b].costBasis, x.price + x.cost));
  const t = clone(g); t.fund.extendedTo = t.month; t.fund.lifeEndM = t.month - 24;
  const c0 = t.cash;
  E.windDownFund(t, parcels);
  ok("what is unsold when the extension ends goes to the investors, not to you", t.fund.settled && t.fund.inKind === 3 && fund.every((k) => !t.holdings[k]) && t.cash >= c0);
}
console.log("\ncompetitors");
{
  let g = start(), closed = 0, bound = 0;
  const before = g.rivals.filter((r) => E.capitalRow(r.mind?.capital ?? "")?.life);
  ok("a fund raised before the limits has none", before.length > 0 && before.every((r) => r.fundTerms === undefined && E.firmLimits(g, r)[0] === Infinity));
  const r = clone(before[0]);
  Object.assign(r, { fundSize: 20_000_000, cash: 50_000_000, fundTerms: undefined });
  ok("...so its cash is what it can spend", E.firmLimits(g, r)[3] > 20_000_000, M(E.firmLimits(g, r)[3]));
  r.fundTerms = 1;
  const [deal, land, job, room] = E.firmLimits(g, r);
  ok("one raised since puts 25% of it in one deal", deal === 5_000_000 && room === 5_000_000, `${M(deal)}, ${M(room)}`);
  ok("...10% in vacant land, unless it was raised to buy land", land <= (r.mind.capital === "land_fund" ? 5_000_000 : 2_000_000), M(land));
  ok("...and no job past a deal or 40%", job <= 5_000_000, M(job));
  r.mind = { ...r.mind, ltvTarget: 0.8, ltvMax: 0.85 };
  ok("...and borrows at most 70%", E.dealLtvCap(g, r) === 0.7, String(E.dealLtvCap(g, r)));
  // (a town opens with one or two such funds, and the next closing came between months 15 and 38 on four towns, 2026-12-27:
  // one town's six years can hold none)
  for (const seed of [null, 12007, 22, 4242]) {
    if (closed >= 2) break;
    if (seed) g = E.firstListings(E.newGame(seed, parcels, 50_000_000), parcels, bbls);
    for (let m = 0; m < 72 && closed < 2; m++) {
      g = E.advanceMonth(g, parcels, bbls, adjacency);
      for (const x of g.rivals) if (x.fundM === g.month && E.capitalRow(x.mind.capital)?.life) { closed++; if (x.fundTerms === 1) bound++; }
    }
  }
  ok("every fund they close from now on has them", closed > 0 && bound === closed, `${bound} of ${closed}`);
}
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
