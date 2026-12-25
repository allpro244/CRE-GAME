// THE FUND — must work AND bite (facility's standard).
//   node test/fund.mjs
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
import {creditEngine} from "./credit-engine.mjs";
const E=await creditEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
// The sponsor's booked cash flow to date — conserve's identity (CLAUDE.md), summed over the years.
const IN = ["noi", "sold", "interest", "borrowed"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga"];
const bookFlow = (g) => (g.books ?? []).reduce((a, y) => a + IN.reduce((b, k) => b + (y[k] ?? 0), 0) - OUT.reduce((b, k) => b + (y[k] ?? 0), 0), 0);

// Second cash account: LP call raises fund.cash, not s.cash; promote moves to GP.
{
  let g = E.newGame(4242, parcels);
  g.fund = {
    raisedM: 0, size: 10_000_000, uncalled: 5_000_000, cash: 0,
    called: 0, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000,
  };
  const cash0 = g.cash;
  const r = E.callFundCapital(g, 2_000_000);
  ok("call ok", !r.err);
  g = r.s;
  ok("LP call → fund.cash", g.fund.cash === 2_000_000);
  ok("GP cash unchanged on LP call", g.cash === cash0);
  ok("lpCalled booked", (g.books?.[0]?.lpCalled ?? 0) === 2_000_000);

  const liq0 = E.totalLiquidity(g);
  const d = E.distributeFund(g, 1_000_000);
  ok("distribute ok", !d.err);
  g = d.s;
  // LP leg leaves the system; promote is a transfer (Δliq = −lpDistributed).
  const lpOut = g.books?.[0]?.lpDistributed ?? 0;
  ok("liquidity falls by LP distributions only", Math.abs((liq0 - E.totalLiquidity(g)) - lpOut) < 1);
  ok("LP distribution booked", lpOut > 0);
}

// Pref bites: with accrued pref unpaid, 100% of a distribution goes to LPs — no promote.
{
  let g = E.newGame(4243, parcels);
  g.fund = {
    raisedM: 0, size: 10_000_000, uncalled: 0, cash: 1_000_000,
    called: 5_000_000, distributed: 0, promotePaid: 0, prefAccrued: 800_000,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000,
  };
  const cash0 = g.cash;
  const d = E.distributeFund(g, 500_000);
  g = d.s;
  // The GP's co-invest is capital like the LPs' and takes its pro-rata share
  // of the pref tier; what it never takes while pref is owed is the promote.
  const gpPref = Math.round(500_000 * 300_000 / 5_000_000);
  ok("pref-first: no promote while pref unpaid", g.fund.promotePaid === 0 && Math.abs(g.cash - cash0 - gpPref) <= 1, `GP cash +${g.cash - cash0} vs its co-invest share ${gpPref}`);
  ok("pref-first: LP got the whole cheque", g.fund.distributed === 500_000);
  ok("pref-first: pref accrued reduced", g.fund.prefAccrued === 300_000);
}

// Promote crystallises only after pref is current.
{
  let g = E.newGame(4244, parcels);
  g.fund = {
    raisedM: 0, size: 10_000_000, uncalled: 0, cash: 1_000_000,
    called: 5_000_000, distributed: 5_000_000, capReturned: 5_000_000, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000,
  };
  // Pref current AND capital back (the LPA order: pref, capital, then split),
  // so the whole cheque is in the split: 20% promote, 80% to the capital
  // accounts pro rata — the GP's co-invest included.
  const w = E.waterfall(g.fund, 1_000_000);
  const cash0 = g.cash;
  const liq0 = E.totalLiquidity(g);
  const d = E.distributeFund(g, 1_000_000);
  g = d.s;
  ok("promote after pref: GP received the 20% promote plus its co-invest share", w.promote === 200_000 && g.cash === cash0 + w.promote + w.toGpCoinvest, `cash +${g.cash - cash0} vs ${w.promote + w.toGpCoinvest}`);
  ok("promote after pref: 80% to the capital accounts", g.fund.distributed === 5_800_000);
  ok("the payout is one line on the fund's record, your part of it said", g.fund.moves?.length === 1 && g.fund.moves[0].amt === -1_000_000 && g.fund.moves[0].you <= -200_000, JSON.stringify(g.fund.moves));
  ok("promote after pref: Δliq = −LP share", Math.abs((liq0 - E.totalLiquidity(g)) - w.toLp) < 1, `${liq0 - E.totalLiquidity(g)} vs ${w.toLp}`);
}

// Raise is gated — no menu.
{
  const g = E.newGame(1, parcels);
  const q = E.fundRaiseQuote(g);
  ok("fresh firm cannot raise", !q.ok);
  const r = E.raiseFund(g);
  ok("raiseFund refuses", !!r.err);
}

// Raise works for a sponsor investors read as Institutional, in an open window,
// sized by the investor money the city has left this year (investors.ts).
{
  let g = E.firstListings(E.newGame(12007, parcels, 20_000_000), parcels, bbls);
  g.econ.phase = "expansion";
  // The raise reads the credit window, not the label (fund.ts): an open one.
  g.econ.creditIdx = 1;
  g.reputation = { band: "Institutional", score: 45, rank: 2, of: 30, m: 0 };
  g.sponsor = { events: [] };
  const open0 = ["local", "family", "endowment"].reduce((a, id) => a + E.poolLeft(g, id), 0);
  // Friends and family, then every pool the band opens (openSources), with
  // the sponsor's co-invest on top.
  const offered = E.openSources(g, "Institutional", E.ffAvailable(g)).reduce((a, x) => a + x.left, 0);
  const q = E.fundRaiseQuote(g);
  ok("eligible to raise", q.ok, q.reason);
  ok("sized by the network and the open investor pools", Math.abs(q.size - offered / (1 - E.FUND_GP_COINVEST)) <= 100_000, `${q.size} vs ${offered}`);
  const r = E.raiseFund(g);
  ok("raise goes on the road", !r.err && r.s.fundRaise?.target === q.size && r.s.fundRaise.m === g.month, r.err);
  g = r.s;
  // ON THE ROAD NOTHING IS COMMITTED (one rulebook with rivals.ts
  // maybeSuccessorFunds): no vehicle, no pool drawn, no second raise.
  ok("nothing seated or drawn while on the road", !g.fund && Math.abs(["local", "family", "endowment"].reduce((a, id) => a + E.poolLeft(g, id), 0) - open0) < 1);
  ok("one raise at a time", !E.fundRaiseQuote(g).ok && !!E.raiseFund(g).err);
  ok("fund counsel booked as G&A at launch", (g.books?.reduce((a, y) => a + (y.ga ?? 0), 0) ?? 0) >= E.raiseLegalCost(g, q.size));
  // Through the road, the band held where the test set it.
  const pin = (x) => { x.reputation = { band: "Institutional", score: 45, rank: 2, of: 30, m: x.month }; x.sponsor ??= { events: [] }; };
  const target = g.fundRaise.target;
  while (g.month < g.fundRaise.m + E.RAISE_M - 1) { pin(g); g = E.advanceQuarter(g, parcels, bbls); }
  ok("still on the road the month before its close", !!g.fundRaise && !g.fund, `month ${g.month}`);
  pin(g);
  const openPre = ["local", "family", "endowment"].reduce((a, id) => a + E.poolLeft(g, id), 0);
  const offeredPre = E.openSources(g, "Institutional", E.ffAvailable(g)).reduce((a, x) => a + x.left, 0);
  const cash0 = g.cash, flow0 = bookFlow(g);
  g = E.advanceQuarter(g, parcels, bbls);
  ok("the raise closes RAISE_M months on", !g.fundRaise && !!g.fund && g.fund.raisedM === g.month && g.month === r.s.fundRaise.m + E.RAISE_M, `month ${g.month}`);
  ok("sized by the network and the open investor pools at the close, up to its target",
    g.fund.size <= target && g.fund.size <= offeredPre / (1 - E.FUND_GP_COINVEST) + 100_000, `${g.fund.size} vs target ${target}, open ${offeredPre}`);
  ok("fund seated", !!g.fund && g.fund.cash > 0);
  // The co-invest is the one unbooked move out of GP cash that month (a
  // transfer into the vehicle); every other movement of an idle sponsor's
  // cash is on its books.
  // (the bank's interest on the new fund's cash is on the books too, and the fund's)
  const booked = bookFlow(g) - flow0 - (g.fund.flows?.interest ?? 0);
  ok("GP co-invest left GP cash", g.fund.gpCommit > 0 && Math.abs((g.cash - cash0) - (booked - g.fund.gpCommit)) < 2, `Δcash ${g.cash - cash0}, booked ${booked}, co-invest ${g.fund.gpCommit}`);
  ok("uncalled positive", g.fund.uncalled > 0);
  ok("lpCalled on books", (g.books?.reduce((a, y) => a + (y.lpCalled ?? 0), 0) ?? 0) > 0);
  {
    const all = g.listings.map((l) => [l, E.buyQuote(g, parcels, l.bbl, l.ask, "cash").equity]), have = g.fund.cash + g.fund.uncalled;
    const yes = all.find(([, q]) => q <= have), no = { ...structuredClone(g), fund: { ...g.fund, cash: 1000, uncalled: 0 } };
    ok("a new deal is the fund's when it can pay for all of it", g.fundSplit === undefined && !!yes && E.fundSplitOf(g, parcels, yes[0].bbl, yes[0].ask) === 1);
    ok("and yours when it cannot", E.fundSplitOf(no, parcels, yes[0].bbl, yes[0].ask) === 0);
  }
  const open1 = ["local", "family", "endowment"].reduce((a, id) => a + E.poolLeft(g, id), 0);
  ok("the raise drew the LPs' money out of the pool", open1 <= openPre - (g.fund.size - g.fund.gpCommit - (g.fund.ffCommit ?? 0)) + 100, `${openPre} → ${open1}`);
  ok("the friends-and-family commitment ties up the network", (g.fund.ffCommit ?? 0) > 0 && E.ffAvailable(g) < E.ffNetwork(g).cap, `ff ${g.fund.ffCommit}`);
  // A month of the management fee: on commitments through the investment period.
  const c0 = g.cash, f0 = g.fund.cash;
  E.tickFund(g);
  const fee = Math.round(g.fund.size * E.FUND_MGMT_FEE / 12);
  ok("the management fee moves from the vehicle to the sponsor", g.cash - c0 === fee && Math.abs((f0 - g.fund.cash) - fee) <= 1, `${g.cash - c0} vs ${fee}`);
}

// THE SUCCESSOR CLAUSE — the player's live fund holds the next one by the
// same LPA clause a competitor's does (rivals.ts maybeSuccessorFunds): 75%
// invested or the investment period over, not "wound up".
{
  const live = (over = {}) => ({
    raisedM: 0, size: 10_000_000, uncalled: 0, cash: 0, called: 0, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000, deedInvested: 0, flows: { call: 0 }, ...over,
  });
  const need = (1 - E.SUCCESSOR_DRY_SHARE) * 10_000_000;
  ok("a live fund under 75% invested holds its successor", !!E.successorBar(live({ flows: { purchase: -(need - 1) } }), 24));
  let g = E.newGame(4247, parcels);
  g.fund = live({ flows: { purchase: -(need - 1) } });
  g.month = 24;
  ok("...and the quote says why", !E.fundRaiseQuote(g).ok && /75% invested/.test(E.fundRaiseQuote(g).reason), E.fundRaiseQuote(g).reason);
  ok("75% invested frees it, the fund still live", E.successorBar(live({ flows: { purchase: -need } }), 24) === null);
  ok("the investment period over frees it", E.successorBar(live(), 61) === null);
  ok("a fund whose deployment is not on record waits for its period", !!E.successorBar(live({ deployUnmeasured: true, flows: { purchase: -need } }), 24));
}

// A fund that returned its capital is good evidence on the record.
{
  let g = E.newGame(4246, parcels);
  g.fundHistory = [{ raisedM: -120, closedM: 0, size: 20_000_000, called: 18_000_000, distributed: 30_000_000, gpCommit: 600_000 }];
  const ev = E.playerEvidence(g).find((e) => /Your fund/.test(e.label));
  ok("a returned fund is positive evidence, sized by its commitments", ev && ev.ev > 4 && ev.size > 1, ev ? `${ev.ev.toFixed(1)} at size ${ev.size.toFixed(2)}` : "none");
}

// An Unknown sponsor raises only what its friends and family will put in:
// the institutions are not in the room.
{
  let g = E.firstListings(E.newGame(12007, parcels, 20_000_000), parcels, bbls);
  const q = E.fundRaiseQuote(g);
  const ff = E.ffAvailable(g);
  ok("an Unknown sponsor's fund is its friends and family", Math.abs(q.size - ff / (1 - E.FUND_GP_COINVEST)) <= 100_000, `${q.size} vs network ${ff}: ${q.reason}`);
  // THE SIZE IS YOURS, up to what they would back: your part and the lawyers follow it, and the largest your cash covers is said.
  ok("what backs it adds up to the most", Math.abs(q.backs.reduce((n, x) => n + x[1], 0) / (1 - E.FUND_GP_COINVEST) - q.most) <= 100_000 && q.size === q.most, JSON.stringify(q.backs));
  const half = Math.round(q.most / 2 / 100_000) * 100_000, h = E.fundRaiseQuote(g, half);
  ok("a smaller fund is quoted at its own size", h.size === half && h.own === Math.round(half * E.FUND_GP_COINVEST) && h.most === q.most, `${h.size} of ${h.most}`);
  ok("none larger than they would back", E.fundRaiseQuote(g, q.most * 9).size === q.most);
  const tight = { ...g, cash: q.own }, t1 = E.fundRaiseQuote(tight), t2 = E.fundRaiseQuote(tight, t1.covers);
  ok("short of cash for the most, not for what cash covers", !t1.ok && t1.covers > 0 && t1.covers < t1.most && t2.ok && t2.own + t2.legal <= tight.cash && !E.fundRaiseQuote(tight, t1.covers + 100_000).ok, `${t1.covers} of ${t1.most}: ${t1.reason}`);
  const rr = E.raiseFund(g, half);
  ok("the raise goes out at the size picked", !rr.err && rr.s.fundRaise.target === half, rr.err);
  // A Toxic one raises nothing.
  g.reputation = { band: "Toxic", score: -20, rank: 30, of: 30, m: 0 };
  const t = E.fundRaiseQuote(g);
  ok("a Toxic sponsor is refused", !t.ok && t.size === 0, t.reason);
}

// IT BITES — a fund that cannot return capital stamps the second death.
{
  let g = E.newGame(4245, parcels);
  g.fund = {
    raisedM: 0, size: 10_000_000, uncalled: 0, cash: 100_000,
    called: 5_000_000, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 10, pref: 0.08, promote: 0.20, gpCommit: 300_000,
  };
  g.month = 10;
  E.settleFund(g);
  ok("failed fund settled", g.fund.settled && g.fund.failed);
  ok("fundFailedM stamped", g.fundFailedM === 10);
  ok("the failed fund is on the record", (g.fundHistory ?? []).length === 1 && E.playerEvidence(g).some((e) => /Your fund/.test(e.label) && e.ev < 0));
  E.updateReputation(g);
  const q = E.fundRaiseQuote(g);
  ok("investors will not back the next one", !q.ok, q.reason);
  const r = E.raiseFund(g);
  ok("raiseFund refuses after failure", !!r.err);
}

// Vehicle purchase tags the deed and leaves GP cash alone.
{
  // The tape lists from the first month (firstListings seeds an empty one).
  let g = E.advanceQuarter(E.firstListings(E.newGame(77, parcels, 50_000_000), parcels, bbls), parcels, bbls);
  g.fund = {
    raisedM: 0, size: 20_000_000, uncalled: 0, cash: 20_000_000,
    called: 20_000_000, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 600_000,
  };
  g.fundSplit = 1;
  const cash0 = g.cash;
  const fund0 = g.fund.cash;
  let bought = null;
  for (const L of g.listings ?? []) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    if (L.ask > 8_000_000) continue;
    const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
    if (!r.err && r.s.holdings[L.bbl]) { g = r.s; bought = L.bbl; break; }
  }
  ok("bought with vehicle", !!bought);
  if (bought) {
    ok("deed tagged fundOwned", g.holdings[bought].fundOwned === true);
    ok("GP cash untouched on fund buy", g.cash === cash0);
    ok("vehicle cash fell", g.fund.cash < fund0);
  }
}

// Capital is called as deals close: a vehicle holding less cash than a deal's
// equity calls the rest from uncalled commitments, on the ledger as lpCalled.
{
  let g = E.advanceQuarter(E.firstListings(E.newGame(78, parcels, 50_000_000), parcels, bbls), parcels, bbls);
  g.fund = {
    raisedM: 0, size: 20_000_000, uncalled: 15_000_000, cash: 500_000,
    called: 5_000_000, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 600_000,
  };
  g.fundSplit = 1;
  const lp0 = (g.books ?? []).reduce((a, e) => a + (e.lpCalled ?? 0), 0);
  let bought = null;
  for (const L of g.listings ?? []) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || L.ask < 1_000_000 || L.ask > 8_000_000) continue;
    const r = E.executePurchase(g, parcels, L.bbl, L.ask, "cash", false, 1);
    if (!r.err && r.s.holdings[L.bbl]) { g = r.s; bought = L.bbl; break; }
  }
  const called = g.fund.called - 5_000_000;
  const lp1 = (g.books ?? []).reduce((a, e) => a + (e.lpCalled ?? 0), 0);
  ok("a deal bigger than vehicle cash calls the shortfall", !!bought && called > 0 && g.fund.uncalled === 15_000_000 - called && g.fund.cash >= 0, `called ${called}, cash ${g.fund.cash}`);
  ok("the call is on the ledger as LP equity in", Math.abs((lp1 - lp0) - called) < 1);
  ok("the call is a line on the fund's record, for the building that needed it", (g.fund.moves ?? []).filter((x) => x.amt > 0).reduce((a, x) => a + x.amt, 0) === called && g.fund.moves.some((x) => x.bbl), JSON.stringify(g.fund.moves));
}

// THE VEHICLE NEVER OVERDRAWS (F19). A deposit handed back from a vehicle
// with no cash took fund.cash below zero for years, an interest-free loan
// nobody made. Now: its cash, a call on what is uncalled, then, where you said you lend, a GP advance
// (where you did not, its unpaid bills: test/fund-rules.mjs).
{
  let g = E.newGame(4247, parcels);
  g.fund = {
    lend: true, raisedM: 0, size: 10_000_000, uncalled: 0, cash: 0,
    called: 5_000_000, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000, flows: {},
  };
  const deed = { fundOwned: true };
  const cash0 = g.cash;
  E.moveDeposit(g, deed, -40_000);
  ok("a deposit the vehicle cannot hand back is a GP advance, not an overdraft",
    g.fund.cash === 0 && g.fund.gpAdvance === 40_000 && g.cash - cash0 === -40_000,
    `fund cash ${g.fund.cash}, advance ${g.fund.gpAdvance}, sponsor Δ${g.cash - cash0}`);
  g.fund.uncalled = 25_000;
  const lp0 = (g.books ?? []).reduce((a, y) => a + (y.lpCalled ?? 0), 0);
  E.moveDeposit(g, deed, -40_000);
  const lp1 = (g.books ?? []).reduce((a, y) => a + (y.lpCalled ?? 0), 0);
  ok("...uncalled commitments are called first, the advance takes the rest",
    g.fund.cash === 0 && g.fund.uncalled === 0 && lp1 - lp0 === 25_000 && g.fund.gpAdvance === 55_000,
    `called ${lp1 - lp0}, advance ${g.fund.gpAdvance}`);
  const sum = Object.values(g.fund.flows).reduce((a, v) => a + v, 0);
  ok("...and the vehicle's ledger still sums to its cash", Math.abs(sum - g.fund.cash) < 1, `${sum} vs ${g.fund.cash}`);
  g.fund.cash = -5_000;
  ok("the invariant names an overdrawn vehicle", E.checkInvariants(g, parcels).some((v) => /below zero/.test(v.detail ?? v.msg ?? JSON.stringify(v))));
}

// THE ADVANCE CARRIES THE SPONSOR'S LINE RATE, and is repaid interest first.
{
  let g = E.newGame(4248, parcels);
  g.fund = {
    lend: true, raisedM: 0, size: 10_000_000, uncalled: 0, cash: 0,
    called: 5_000_000, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 60, lifeEndM: 120, pref: 0.08, promote: 0.20, gpCommit: 300_000, flows: {},
    gpAdvance: 1_000_000,
  };
  const rate = E.locRate(g);
  E.tickFund(g);
  const i = Math.round(1_000_000 * rate / 1200);
  ok("a month of interest at the line rate accrues on the advance", rate > 3 && Math.abs(g.fund.gpAdvance - (1_000_000 + i)) <= 1 && g.fund.advInterest === i,
    `rate ${rate.toFixed(2)}%, advance ${g.fund.gpAdvance}, interest ${g.fund.advInterest}`);
  g.fund.cash = 2_000_000; g.fund.flows.call = 2_000_000;
  const inc0 = E.pnlYear(g).intInc, fee0 = g.feeIncomeYr ?? 0;
  E.applyDistribute(g, 2_000_000);
  const lpShare = 1 - 300_000 / 5_000_000;
  ok("a distribution repays the advance first, interest included", Math.abs(g.fund.gpAdvance) < 1 && g.fund.advInterest === 0, `advance ${g.fund.gpAdvance}, interest ${g.fund.advInterest}`);
  ok("the LPs' share of the interest is the sponsor's income when paid",
    Math.abs((E.pnlYear(g).intInc - inc0) - i * lpShare) < 1 && Math.abs(((g.feeIncomeYr ?? 0) - fee0) - i * lpShare) < 1,
    `intInc +${E.pnlYear(g).intInc - inc0} vs ${i * lpShare}`);
  // A vehicle with spare cash over its reserve pays its GP back without waiting for a distribution.
  g.fund.gpAdvance = 300_000; g.fund.advInterest = 0; g.fund.cash = 400_000;
  const c0 = g.cash;
  E.tickFund(g);
  ok("spare vehicle cash repays the advance", Math.abs(g.fund.gpAdvance) < 1 && g.cash - c0 > 300_000, `advance ${g.fund.gpAdvance}, sponsor Δ${g.cash - c0}`);
}

// THE LPs' REVIEW (F10). A fund that raised and bought nothing collected five
// years of fees on commitments; a majority of LPs ends its investment period
// at the first annual review, and an empty vehicle winds up on the spot.
{
  const sized = (over = {}) => ({
    raisedM: -12, size: 2_500_000, uncalled: 1_818_750, cash: 600_000,
    called: 681_250, distributed: 0, promotePaid: 0, prefAccrued: 0,
    investEndM: 48, lifeEndM: 108, pref: 0.08, promote: 0.20, gpCommit: 75_000,
    mgmtFee: E.FUND_MGMT_FEE, flows: { call: 681_250, fee: -81_250 }, ...over,
  });
  let g = E.newGame(4249, parcels);
  g.fund = sized();
  E.tickFund(g);
  ok("year one, nothing bought: the LPs end the period and the empty vehicle winds up",
    g.fund.lpEndedM === g.month && g.fund.settled && g.fund.failed && g.fund.uncalled === 0,
    `lpEndedM ${g.fund.lpEndedM}, settled ${g.fund.settled}, failed ${g.fund.failed}`);
  ok("...and the street will not back the next one", !E.fundRaiseQuote(g).ok);

  let h = E.newGame(4249, parcels);
  h.fund = sized({ cash: 0, flows: { call: 681_250, fee: -56_250, purchase: -625_000 } });
  E.tickFund(h);
  ok("a quarter invested in year one is ahead of an even pace: no vote", h.fund.lpEndedM === undefined && !h.fund.settled,
    `behind ${E.fundDeployment(h.fund, h.month).behindM.toFixed(1)} months`);

  // Year two, a sliver invested, buildings held: the period ends, the vehicle runs on.
  let k = E.newGame(4249, parcels);
  k.fund = sized({ raisedM: -24, investEndM: 36, lifeEndM: 96, flows: { call: 681_250, fee: -306_250, purchase: -375_000 }, cash: 0 });
  k.holdings["fake-deed"] = { bbl:"fake-deed", fundOwned:true, tenants:[], boughtM:k.month, costBasis:0, loan:null, condition:"standard", cfHistory:[] };
  ok("year two at 15% invested is a year behind an even pace", E.lpWouldEndPeriod(k.fund, k.month), `behind ${E.fundDeployment(k.fund, k.month).behindM.toFixed(1)} months`);
  E.tickFund(k);
  delete k.holdings["fake-deed"];
  ok("...the LPs end the period; a vehicle with buildings keeps running and buys nothing new",
    k.fund.lpEndedM === k.month && !k.fund.settled && k.fund.investEndM === k.month - 1 && !E.fundCanBuy(k),
    `lpEndedM ${k.fund.lpEndedM}, investEndM ${k.fund.investEndM}, settled ${k.fund.settled}`);

  // A job's construction draws after day one settle through the deed ledger
  // ("deed" on the vehicle's flows, mixed with rents): they are money at work
  // all the same, and a fund building out its commitments is not idle.
  let c = E.newGame(4249, parcels);
  c.fund = sized({ cash: 2_000_000, flows: { call: 681_250, fee: -81_250, build: -300_000 }, deedInvested: 0 });
  c.holdings["fake-deed"] = { bbl:"fake-deed", fundOwned:true, tenants:[], boughtM:c.month, costBasis:0, loan:null, condition:"standard", cfHistory:[] };
  const d0 = E.fundDeployment(c.fund, c.month).deployed;
  E.logBooks(c, "dev", 400_000, "fake-deed");
  E.logBooks(c, "noi", 50_000, "fake-deed"); // a rent cheque is not deployment
  const d1 = E.fundDeployment(c.fund, c.month).deployed;
  delete c.holdings["fake-deed"];
  ok("a construction draw on a vehicle deed counts as deployed; rent does not", d0 === 300_000 && d1 === 700_000,
    `deployed ${d0} -> ${d1}`);
}

console.log(`\n${fails === 0 ? "fund pass" : `${fails} fund failure(s)`}`);
process.exit(fails === 0 ? 0 : 1);
