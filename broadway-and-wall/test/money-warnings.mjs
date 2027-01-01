// MONEY ABOUT TO GO IS SAID IN TIME (src/state/moneyAhead.ts, moneyCards.ts): which test a loan fails next and what it
// takes, what stops a year, and one card for each thing that happened to the player's money. The engine's reads are
// handed in; its own tests hold them.
//
//   node test/money-warnings.mjs          # ~1 s
import assert from "node:assert/strict";
import { build, transform } from "esbuild";

const w = (globalThis.__w = {});
const stub = (names, from) => `const w = globalThis.__w; ${names.map((n) => `export const ${n} = ${from(n)};`).join(" ")}`;
const stubs = {
  "@/iface/gen/debt": stub(["loanTestAhead"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/credit": stub(["fundableNow"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/facility": stub(["facilityMetrics", "facilityCureNeed"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/value": stub(["netWorth", "nextAppraisals", "ownedHoldingValue"], (n) => `(...a) => w.${n}(...a)`),
  "@/state/store": `export const useStore = { getState: () => ({}), setState() {}, subscribe() {} }; export const tellNews = () => {};`,
  "@/state/nativeReads": `export const settleReads = async (f) => f();`,
};
const code = (await build({ stdin: { contents: `export * from "@/state/moneyAhead"; export * from "@/state/moneyCards"; export * from "@/state/monthNews"; export * from "@/ui/bidsSeen"; export { swapTaxLeft } from "@/shared/tax";`, resolveDir: ".", loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => (stubs[a.path] ? { path: a.path, namespace: "stub" } : b.resolve("./src/" + a.path.slice(2), { resolveDir: process.cwd(), kind: a.kind })));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js" }));
  } }] })).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const loan = (x = {}) => ({ product: "harborFloat", balance: 700_000, minDSCR: 1.2, maxLTV: 0.8, sweep: false, originM: 0, monthlyPmt: 5000, ...x });
const read = (need, x = {}) => ({ firstM: 14, fails: { kind: "DSCR", testM: 14, need, at: 1.0, limit: 1.2, ...x } });

// which test comes and what it takes on its own date is the engine's (engine-rs tests/loan_tests_ahead.rs): the page adds the cash
assert.equal(M.testAhead("b", { firstM: 14, fails: null }, 1e6), null, "a loan that passes says nothing");
assert.equal(M.testAhead("b", null, 1e6), null, "nor one not answered yet");
assert.equal(M.testAhead("b", read(0, { at: -0.2 }), 1e6), null, "no paydown passes a building that loses money, so none is taken");
assert.deepEqual(M.testAhead("b", read(200_000), 1e6), { bbl: "b", kind: "DSCR", testM: 14, need: 200_000, have: 1e6, at: 1.0, limit: 1.2 });

// six months or more ahead a tenant can leave first, and the figure says it is rough
assert.equal(M.testLine(M.testAhead("b", read(200_000), 1e6, 8), "1 Main St"), "1 Main St: Mar 2001 DSCR test takes about $200K of cash, rough estimate");
assert.equal(M.testAhead("b", read(200_000), 1e6, 9).rough, undefined);

// A SMALL TEST IS LEFT OUT OF A LIST, NEVER OUT OF A SUM: raising cash took a $475K test off the page and out of the forecast
const rich = M.testAhead("b", read(475_000), 20e6), poor = M.testAhead("b", read(475_000), 2e6);
assert.equal(M.worthSaying(rich), false); assert.equal(M.worthSaying(poor), true);
Object.assign(w, { loanTestAhead: () => read(475_000), fundableNow: () => 20e6, facilityMetrics: () => null, facilityCureNeed: () => 0 });
assert.equal(M.loanTests({ month: 4, holdings: { b: { bbl: "b", loan: loan() } } }, { b: {} })[0].need, 475_000, "the sum has it");
// a loan due in month 10 is repaid or renewed before a test in month 14: $615K was said to be at stake on one due ten months earlier
assert.deepEqual(M.loanTests({ month: 4, holdings: { b: { bbl: "b", loan: { ...loan(), maturityM: 10 } } } }, { b: {} }), [], "a test after the loan is due is never made");

// THE CREDIT LINE PAYS WHAT THE CASH DOES NOT (job 35): the split is said, and a large line makes no paydown small
const both = M.testAhead("b", read(48_000), 500_000, 13, 32_000);
assert.equal(M.testLine(both, "1 Main St"), "1 Main St: Mar 2001 DSCR test takes about $48K: $32K cash, $16K credit line");
assert.equal(M.worthSaying(M.testAhead("b", read(48_000), 5e6, 13, 200_000)), true);
assert.equal(M.testLine(M.testAhead("b", read(600_000), 500_000, 13, 32_000), "1 Main St"), "1 Main St: Mar 2001 DSCR test needs about $600K, more than your cash and credit to pay it");
assert.equal(M.testAhead("b", read(48_000), 5e5, 13, 5e5).cash, undefined, "no room on the line: as before");

// what stops a year: first seen, the month before the test, and a contract's last month; never the same thing twice
const addr = () => "1 Anchor Ln";
const test = { bbl: "b", kind: "DSCR", testM: 14, need: 200_000, have: 1e6, at: 1, limit: 1.2 };
const talk = { bbl: "c", agreed: true, openedM: 0, closeByM: 5, deposit: 422_000, theirPrice: 9e6, sellerName: "Aldous Vane" };
const now = (tests, x = {}) => ({ contracts: new Map(), tests, paid: {}, have: {}, ...x });
const stop = (month, n, told = {}, rule = {}) => M.newMoney({ money: [], told, ...rule }, month, n, addr)?.key;
const told = (m, x = {}, was = {}) => M.tell(m, [{ ...test, ...x }], was);
assert.equal(stop(4, now([test])), "loan-test:b");
assert.equal(stop(13, now([test])), "loan-last:b", "first seen in its last month, it is said once");
assert.equal(stop(5, now([test]), told(4)), undefined, "said already");
assert.equal(stop(5, now([]), told(4)), undefined);
assert.equal(stop(6, now([test]), M.tell(5, [], told(4))), undefined, "a month out of sight does not make it new");
assert.equal(stop(6, now([{ ...test, need: 240_000 }]), told(4)), undefined);
assert.equal(stop(6, now([{ ...test, need: 260_000 }]), told(4)), "loan-test:b", "it takes over a quarter more than was said");
assert.equal(stop(6, now([{ ...test, need: 100_000 }]), told(4)), undefined, "less is no reason to stop");
assert.equal(stop(6, now([{ ...test, need: 200_001, have: 200_000 }]), told(4)), undefined, "a dollar over the cash is not a second card");
assert.equal(stop(13, now([test]), told(4)), undefined, "as it was said: a line in the month it is paid");
const poor2 = { need: 260_000, have: 255_000 };
assert.equal(stop(13, now([{ ...test, ...poor2 }]), told(4, poor2)), "loan-last:b", "the cash is not there: the last month to act");
assert.equal(stop(13, now([{ ...test, need: 917_000, have: 3.6e6 }]), told(4, { need: 917_000, have: 3.6e6 })), "loan-last:b", "nor is a quarter of all the cash let go without a word");
assert.equal(stop(13, now([{ ...test, need: 917_000, have: 3.6e6 }]), told(13, { need: 917_000, have: 3.6e6 })), undefined, "once");
assert.equal(stop(13, now([{ ...test, need: 260_000 }]), told(4)), "loan-last:b", "or it takes more");
assert.equal(stop(13, now([test]), told(13)), undefined);
// THE SAME LOAN FAILING THE QUARTER AFTER at as much or less is not said again, however many quarters it goes on
const after = { ...test, testM: 17 };
assert.equal(stop(14, now([after]), told(13)), undefined);
assert.equal(stop(16, now([after]), told(13)), undefined);
{
  let t = told(4);
  const quarters = [];
  for (let m = 5; m < 40; m++) { const x = now([{ ...test, need: 200_000 - m * 2_000, testM: 14 + 3 * Math.max(0, Math.floor((m - 11) / 3)) }]); if (stop(m, x, t)) quarters.push(m); t = M.tell(m, x.tests, t); }
  assert.deepEqual(quarters, [], "ten quarters of a test that shrinks");
  assert.equal(stop(40, now([{ ...test, testM: 41, need: 260_000 }]), t), "loan-last:b", "until it takes more");
}
assert.equal(stop(17, now([{ ...test, testM: 20 }]), M.tell(16, [], told(13))), "loan-test:b", "once it has passed a test, a new failure is new");
assert.equal(stop(10, now([{ ...test, testM: 20, need: 190_000 }]), told(4)), "loan-test:b", "the one told of passes, and a later one fails: that is new");
// the month it is made stops for more than was said, and for nothing else
const took = (paid) => now([], { paid: { b: paid }, have: { b: 800_000 } });
assert.equal(stop(14, took(200_000), told(13), { paid: { b: 0 } }), undefined, "paid as it was told");
assert.equal(stop(14, took(300_000), told(13), { paid: { b: 0 } }), "loan-paid:b", "more than was told");
assert.equal(stop(14, took(300_000), {}, { paid: { b: 0 } }), "loan-paid:b", "never told");
assert.equal(stop(15, took(40_000), {}, { paid: { b: 0 } }), undefined, "a small one is a line of news");
assert.equal(M.newMoney({ told: {}, paid: { b: 0, f: 0 } }, 14, now([], { paid: { b: 40_000, f: 9_000 }, have: { b: 1e6, f: 1e6 } }), addr), undefined, "each against the cash that pays it");
assert.equal(stop(5, now([{ ...test, loanM: 5 }]), told(4, { loanM: 0 })), "loan-test:b", "a new loan's test is new");
assert.equal(stop(4, now([], { contracts: new Map([["contract-last:c", "x"]]) })), "contract-last:c");
assert.equal(stop(5, now([], { contracts: new Map([["contract-last:c", "x"]]) }), {}, { money: ["contract-last:c"] }), undefined);
// a year begun in a contract's last month ran on to January, and the card for the deposit lost in October was dated then
assert.deepEqual(M.newMoney({ money: ["contract-last:c"], told: {} }, 5, now([]), addr), { key: "contract-lost:c", label: "1 Anchor Ln: purchase contract ended" });

// the same for a month only the engine holds: asked of it, and nothing is asked where nothing pays by itself
const g = { month: 4, seed: 1, cash: 1e6, holdings: { b: { bbl: "b", apprM: 0, loan: loan() } }, talks: { c: talk } };
const asked = [];
const ask = async (n) => { asked.push(n); return { loanTestAhead: read(200_000), fundableNow: 1e6 }[n]; };
assert.deepEqual((await M.moneyHeld(g, 13, {}, ask)).tests.map((t) => [t.bbl, t.need]), [["b", 200_000]]);
assert.deepEqual((await M.moneyHeld(g, 13, {}, async (n) => ({ loanTestAhead: { firstM: null, fails: null, paid: 70_000 }, fundableNow: 9e5 })[n])), { contracts: new Map(), tests: [], paid: { b: 70_000 }, have: { b: 9e5 } });
asked.length = 0;
{ const n = await M.moneyHeld({ ...g, noAutoCure: true }, 4, {}, ask); assert.deepEqual([[...n.contracts.keys()], n.tests], [["contract-last:c"], []]); }
assert.equal(asked.length, 0);
assert.equal((await M.moneyHeld({ ...g, spectator: true }, 4, {}, ask)).contracts.size, 0);

// THE PORTFOLIO LOAN: its value is tested every month once its first year is over and its coverage each quarter, as on one
// building, so one that fails in that year is said ahead
const pool = (x = {}) => ({ balance: 5e6, minDSCR: 1.25, maxLTV: 0.7, originM: 0, lender: "Harbor Trust", recourse: false, bbls: ["b"], ...x });
const weak = { dscr: 1.0, ltv: 0.6, testsLtv: true, need: 900_000, have: 1e6, cash: 1e6 };
const p1 = M.poolTestAhead(4, pool(), weak);
assert.deepEqual(p1, { bbl: "facility", kind: "DSCR", testM: 14, need: 900_000, have: 1e6, cash: 1e6, at: 1.0, limit: 1.25, rough: true });
assert.equal(M.poolTestAhead(20, pool(), weak).testM, 23, "after its first year, the next quarter");
assert.equal(M.poolTestAhead(20, pool(), { ...weak, dscr: 1.4, ltv: 0.8 }).testM, 21, "its value, next month");
assert.equal(M.poolTestAhead(20, pool(), { ...weak, dscr: 1.4, ltv: 0.8, testsLtv: false }), null, "a lender that does not test value says nothing of it");
assert.equal(M.poolTestAhead(20, pool(), { ...weak, have: 3e6, cash: 5e5 }).cash, 5e5, "what of it is cash");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: 1.4 }), null, "a pool that passes says nothing");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: 1.4, ltv: 0.8 }).kind, "LTV");
assert.equal(M.worthSaying(M.poolTestAhead(4, pool(), { ...weak, need: 20_000 })), false, "a small paydown is not worth a card");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: -0.1 }), null, "no paydown passes a pool that loses money");
assert.equal(M.poolTestAhead(20, pool({ sweep: true, breachedSince: 19 }), weak), null, "one in breach has its own row");
const gp = { month: 4, seed: 1, cash: 1e6, holdings: {}, talks: {}, facility: pool() };
Object.assign(w, { facilityMetrics: () => ({ dscr: 1.0, ltv: 0.6, testsLtv: true }), facilityCureNeed: () => 900_000, fundableNow: () => 1e6 });
assert.deepEqual(M.loanTests(gp, {}), [p1]);
assert.deepEqual(M.newMoney({ told: {} }, 13, now([p1]), addr), { key: "loan-last:facility", label: "Portfolio facility: Mar 2001 DSCR test takes about $900K of cash, rough estimate" });
assert.equal(stop(15, now([{ ...p1, testM: 16 }]), M.tell(13, [p1], {})), undefined, "its value tested every month, it is not new every month");
assert.equal(stop(14, now([]), M.tell(13, [p1], {})), "loan-paid:facility", "the month it is tested");
const askPool = async (n) => ({ facilityMetrics: { dscr: 1.0, ltv: 0.6, testsLtv: true }, facilityCureNeed: 900_000, fundableNow: 1e6 })[n];
assert.deepEqual((await M.moneyHeld(gp, 13, {}, askPool)).tests.map((t) => t.bbl), ["facility"]);
assert.equal(M.cardHolds(M.testCards(gp, [p1], {})[0], gp), true);
assert.equal(M.cardHolds(M.testCards(gp, [p1], {})[0], { ...gp, facility: undefined }), false, "repaid, its card goes");

// one card an event
const kinds = (a, b) => M.eventsBetween(M.factsOf(a), b).map((c) => c.kind);
const open = { ...talk, agreed: undefined };
assert.deepEqual(kinds({ ...g, month: 1, talks: { c: open } }, { ...g, month: 2 }), ["signed"]);
assert.deepEqual(kinds({ ...g, month: 2 }, { ...g, month: 3 }), []);
assert.deepEqual(kinds({ ...g, month: 3 }, { ...g, month: 4 }), ["last"]);
{
  const two = { c: talk, d: { ...talk, bbl: "d" } }, [all, ...more] = M.eventsBetween(M.factsOf({ ...g, month: 3, talks: two }), { ...g, month: 4, talks: two });
  assert.deepEqual([all.kind, all.deals.map((x) => x.bbl), more.length], ["lasts", ["c", "d"], 0], "contracts in their last month together are one card");
  assert.deepEqual([M.cardHolds(all, { ...g, talks: { d: two.d } }), M.cardHolds(all, { ...g, talks: {} })], [true, false], "until the last of them is closed");
}
assert.deepEqual(kinds({ ...g, month: 4 }, { ...g, month: 5, talks: {} }), ["expired"]);
assert.equal(M.eventsBetween(M.factsOf({ ...g, month: 4 }), { ...g, month: 9, talks: {} })[0].m, 5, "dated when it ran out, not when the clock stopped");
assert.deepEqual(kinds({ ...g, month: 3 }, { ...g, month: 4, talks: {} }), [], "a contract that ended early was not left to run out");
const paid = (x, o = 0) => ({ ...g, talks: {}, holdings: { b: { bbl: "b", loan: loan({ curedPaid: x, originM: o }) } } });
assert.deepEqual(kinds(paid(0), { ...paid(178_000), month: 5 }), ["paid"]);
assert.deepEqual(kinds(paid(0), { ...paid(10_000), month: 5 }), [], "a small paydown stays a line of news");
assert.deepEqual(kinds(paid(0), { ...paid(178_000, 5), month: 5 }), [], "another loan");
// a paydown as large as was said is a line; one larger, or never said, has its card
const b0 = paid(0), b1 = { ...paid(200_000), month: 5 }, toldB = { b: { testM: 5, need: 190_000, short: false, last: true } };
assert.deepEqual(M.eventsBetween(M.factsOf(b0), b1, toldB), []);
assert.deepEqual(M.paidAsSaid(M.factsOf(b0), b1, toldB, addr), ["$200K paid at 1 Anchor Ln's loan test"]);
assert.deepEqual(M.eventsBetween(M.factsOf(b0), b1, { b: { ...toldB.b, need: 2_827 } }).map((c) => c.kind), ["paid"]);
const cards = (m, was) => M.testCards({ ...g, month: m }, [test], was).map((c) => c.next);
assert.deepEqual(cards(4, {}), [false]);
assert.deepEqual(cards(5, told(4)), []);
assert.deepEqual(cards(13, told(4)), [], "a card only where the clock stopped");
assert.deepEqual(cards(13, {}), [true]);
assert.deepEqual(M.testCards({ ...g, noAutoCure: true }, [test], {}), []);
// SEVERAL LOANS IN ONE MONTH ARE ONE CARD (a firm of 31 loans closed nine in a row), and it stays while any of them is still owed
const three = ["b", "c", "d"].map((bbl, i) => ({ ...test, bbl, need: 100_000 * (i + 1) }));
const owed = { ...g, month: test.testM - 1, noAutoCure: undefined, holdings: Object.fromEntries(three.map((t) => [t.bbl, { bbl: t.bbl, loan: loan() }])) };
const one = M.testCards(owed, three, {});
assert.equal(one.length, 1); assert.equal(one[0].kind, "tests"); assert.deepEqual(one[0].tests.map((t) => t.bbl), ["d", "c", "b"], "the largest first");
assert.equal(M.testCards(owed, three, M.tell(owed.month, three.slice(0, 2), {}))[0].kind, "test");
assert.equal(M.cardHolds(one[0], owed), true); assert.equal(M.cardHolds(one[0], { ...owed, holdings: {} }), false);
const paidBy = (n) => ({ ...owed, exchanges: [], talks: {}, lois: [], holdings: Object.fromEntries(three.map((t) => [t.bbl, { bbl: t.bbl, loan: { ...loan(), curedPaid: n } }])) });
const tookAll = M.eventsBetween({ ...M.factsOf({ ...paidBy(0), cash: 1e6 }), month: owed.month - 1 }, paidBy(90_000));
assert.deepEqual(tookAll.map((c) => [c.kind, c.loans.length]), [["paids", 3]]);

// OUTBID, A SWAP RUN OUT AND A FUND ENDED: each has its card, however many months a quick T put between two looks
const fund = (x = {}) => ({ raisedM: 0, size: 22.7e6, called: 2e6, distributed: 0, gpCommit: 1e6, ...x });
const swap = { what: "209 Front St", deadlineM: 4, deferredTax: 374_000, rolledGain: 1.5e6, rolled: 0, minPrice: 3e6, replaced: 0 };
const quiet = { ...g, talks: {}, holdings: {}, month: 2 };
const [out1] = M.eventsBetween(M.factsOf(quiet), { ...quiet, month: 4, beaten: [{ bbl: "c", firm: "Rook", m: 3, yours: 8e5, theirs: 842_000 }, { bbl: "d", firm: "Old", m: 1, yours: 1, theirs: 2 }] });
assert.deepEqual([out1.kind, out1.firm, out1.price], ["outbid", "Rook", 842_000]);
const [s1, ...none] = M.eventsBetween(M.factsOf({ ...quiet, month: 3, exchanges: [swap] }), { ...quiet, month: 6, exchanges: [] });
assert.deepEqual([s1.kind, s1.tax, s1.what, none.length], ["swap", 374_000, "209 Front St", 0]);
assert.deepEqual(kinds({ ...quiet, month: 3, exchanges: [swap] }, { ...quiet, month: 4, exchanges: [] }), [], "completed in time: no tax, no card");
assert.equal(M.swapTaxLeft({ deferredTax: 100_000, rolledGain: 400_000, rolled: 300_000 }), 25_000, "the part of the gain not carried over");
const over = { raisedM: 0, closedM: 24, size: 22.7e6, called: 2e6, distributed: 1.5e6, lpDistributed: 1e6 };
const [f1] = M.eventsBetween(M.factsOf({ ...quiet, month: 23, fund: fund() }), { ...quiet, month: 25, fund: fund({ settled: true, lpEndedM: 24, failed: true }), fundHistory: [over] });
assert.deepEqual([f1.kind, f1.wound, f1.why, f1.lp, f1.marked], ["fund", true, "review", 1e6, true]);
const [f2] = M.eventsBetween(M.factsOf({ ...quiet, month: 23, fund: fund() }), { ...quiet, month: 24, fund: fund({ lpEndedM: 24 }) });
assert.deepEqual([f2.kind, f2.wound], ["fund", false], "with buildings in it, only its buying ends");
assert.deepEqual(kinds({ ...quiet, month: 24, fund: fund({ lpEndedM: 24 }) }, { ...quiet, month: 25, fund: fund({ lpEndedM: 24 }) }), [], "said once");

// A LIST OF BIDS PUT OFF COMES BACK for a new bidder, a higher best price and the best bid's last month, once each; not for a month gone by
{
  const bid = (name, price, expiresM = 9) => ({ name, price, expiresM }), key = (m, ...b) => M.bidsSeenKey("bids:b:1", b, m);
  const seen = [key(4, bid("Rook", 100), bid("Acme", 90))];
  const off = (m, ...b) => M.bidsPutOff(key(m, ...b), seen);
  assert.equal(off(5, bid("Rook", 100), bid("Acme", 90)), true, "a month gone by");
  assert.equal(off(5, bid("Rook", 95)), true, "a lower price, and a bidder gone");
  assert.equal(off(5, bid("Rook", 101)), false, "a higher best price");
  assert.equal(off(5, bid("Rook", 100), bid("Old", 80)), false, "a new bidder");
  assert.equal(off(9, bid("Rook", 100)), false, "its last month");
  seen.push(key(9, bid("Rook", 100)));
  assert.equal(off(9, bid("Rook", 100)), true);
  assert.equal(off(11, bid("Rook", 100, 11)), true, "renewed, its next last month is not said again");
  assert.equal(M.bidsPutOff(M.bidsSeenKey("bids:b:7", [bid("Rook", 90)], 7), seen), false, "another listing");
}

// a letter that ran out unanswered has a line; one a leasing team answers, a counter still out and one you signed do not
const letter = (id, x = {}) => ({ id, bbl: "b", name: "Battery Laundromat", kind: "renewal", expiresM: 4, ...x });
const deed = (x = {}) => ({ b: { bbl: "b", ...x } });
const lapse = (l, h = {}) => M.lapsedLetters(M.factsOf({ ...quiet, month: 3, lois: [l] }), { ...quiet, month: 4, lois: [], holdings: deed(h) }, addr).map((n) => n.title);
assert.deepEqual(lapse(letter(1)), ["Battery Laundromat renewal offer lapsed at 1 Anchor Ln"]);
assert.deepEqual([lapse(letter(1), { autoLease: true }), lapse(letter(1, { awaitM: 4 })), lapse(letter(1, { expiresM: 6 }))], [[], [], []]);
const finalWord = { id: 1, bbl: "b", name: "Battery Laundromat", outcome: "countered", m: 4 };
assert.equal(M.lapsedLetters(M.factsOf({ ...quiet, month: 3, lois: [letter(1, { awaitM: 4, expiresM: 5 })] }), { ...quiet, month: 5, lois: [], leaseReplies: [finalWord], holdings: deed() }, addr).length, 1, "its last word on your counter came and ran out");
assert.deepEqual(lapse(letter(1, { referred: true }), { autoLease: true }).length, 1, "referred up, it was yours");
const kept = { key: "x", m: 4, title: "", stay: true };
assert.deepEqual([4, 5, 6].map((m) => M.noteShows(kept, m)), [true, true, false]);
assert.deepEqual([4, 5].map((m) => M.noteShows({ ...kept, stay: undefined }, m)), [true, false]);

// TWO MONTHS BETWEEN TWO LOOKS: a sale and a finished building of the first of them are still found
const sold = [{ bbl: "a" }, { bbl: "f", forced: true }, { bbl: "z" }];
assert.deepEqual(M.newExits({ exits: sold.slice(0, 1) }, { exits: sold }), [2]);
assert.deepEqual(M.newDeliveries({ month: 3, developments: { a: {}, b: {} } }, { month: 5, holdings: { a: { deliveredM: 4 }, b: {}, c: { deliveredM: 5 } } }), ["a"]);
M.addLines(["one", "two"]); M.saidLines(["one"]);
assert.deepEqual(M.monthLines(), ["two"], "a line waits until a message has carried it");

// January's appraisals: the buildings held in both, the largest change first
const note = M.appraisalNote(new Map([["a", 100_000], ["b", 500_000], ["s", 9e6]]), new Map([["a", 120_000], ["b", 347_000], ["n", 1e6]]), 14, (b) => b.toUpperCase());
assert.equal(note.key, "appraisals:12");
assert.match(note.title, /^Jan 2001 appraisals: /);
assert.match(note.sub, /^B .*, A /);
assert.equal(M.appraisalNote(new Map([["a", 1]]), new Map([["a", 1]]), 12, addr), null);
const minus = (x) => x.replace(/[\u2060\u202f]/g, "");
// what moved January, and the same said during the year once it is a large part of what you are worth
const why = { from: 500_000, market: -100_000, income: -60_000, condition: 7_000, paid: 0 };
assert.match(minus(M.appraisalNote(new Map([["b", 500_000]]), new Map([["b", 347_000]]), 12, addr, () => why).sub), /^Market −\$100K, leases −\$60K, condition \+\$7,000\. /);
const ahead = [{ bbl: "b", from: 500_000, to: 347_000, why }];
assert.equal(M.aheadNote(ahead, 8, 4e6, addr), null, "under 5% of net worth: nothing said");
const said = M.aheadNote(ahead, 8, 1e6, addr);
assert.equal(said.key, "appraisals-ahead:12");
assert.match(said.title, /^Jan 2001 appraisals: about .*, estimate/);
assert.equal(M.aheadNote([{ ...ahead[0], to: 900_000 }], 8, 1e6, addr), null, "a rise is January's news");

// A SKIP OVER SEVERAL JANUARIES names the span and no causes, which are the last January's alone (FINDINGS_TWENTY_YEARS.md)
const span = M.appraisalNote(new Map([["a", 1e6]]), new Map([["a", 1.5e6]]), 60, () => "1 Main St", () => ({ market: -58_000 }), 20);
assert.equal(minus(span.title), "Appraisals since Sep 2001: +$500K");
assert.equal(minus(span.sub), "1 Main St +$500K");

// A RECORD THAT FELL names what pulled it down, a building once, and one that rose what lifted it
const moved = [{ bbl: "a", label: "sale", by: 3 }, { bbl: "b", label: "default", by: -4.2 }, { bbl: "b", label: "default", by: -1 }];
assert.equal(M.recordMoves(moved, false, (b) => `${b} St`), "b St −5.2");
assert.equal(M.recordMoves(moved, true, (b) => `${b} St`), "a St +3");

// AFTER A TURN OF MANY MONTHS only the last month's larger paydown has a card, as it is what stopped the turn; the rest is a line
const turned = [M.factsOf(paid(0)), { ...paid(178_000), month: 20 }];
assert.deepEqual(M.eventsBetween(...turned, {}, {}).map((c) => c.kind), []);
assert.deepEqual(M.paidAsSaid(...turned, {}, addr, {}), ["$178K paid at 1 Anchor Ln's loan test"]);
assert.deepEqual(M.eventsBetween(...turned, {}, { b: 100_000 }).map((c) => [c.kind, c.paid]), [["paid", 100_000]]);
assert.deepEqual(M.paidAsSaid(...turned, {}, addr, { b: 100_000 }), ["$78K paid at 1 Anchor Ln's loan test"]);

console.log("money-warnings: ok");

// A FIGURE KEPT FROM AN OLD ANSWER IS NOT SETTLED THE SECOND TIME EITHER (src/ui/derive.ts). January's review waits for the
// engine's answers, asked twice while net worth was still December's, and took the kept one for January's: +3.0% on the
// message, +7.7% on the page it opened.
{
  const r = (globalThis.__r = { version: 1, missed: 0 });
  const js = (await build({ stdin: { contents: `export { derive } from "@/ui/derive";`, resolveDir: process.cwd() }, bundle: true, write: false, format: "esm", platform: "node",
    plugins: [{ name: "stubs", setup(b) {
      b.onResolve({ filter: /^@\// }, (a) => (a.path === "@/ui/derive" ? b.resolve("./src/ui/derive", { resolveDir: process.cwd(), kind: a.kind }) : { path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ loader: "js", contents: a.path === "@/iface/runtime"
        ? `const r = globalThis.__r; export const nativeReadsVersion = () => r.version, readsEmpty = () => 0, readsMissed = () => r.missed, missedAgain = () => { r.missed++; };`
        : `export const capFirst = 0, netWorth = 0, streetStanding = 0, ownerOf = 0, holderOf = 0, ownerAt = 0;` }));
    } }] })).outputFiles[0].text;
  const { derive } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  const g = { seed: 1, month: 12 };
  let answered = false;
  const read = () => { const was = r.missed, v = derive(g, "nw", () => { if (!answered) r.missed++; return answered ? 107 : 103; }); return { v, settled: r.missed === was }; };
  assert.deepEqual(read(), { v: 103, settled: false });
  assert.deepEqual(read(), { v: 103, settled: false }, "kept, and still last month's");
  answered = true; r.version++;
  assert.deepEqual(read(), { v: 107, settled: true });
  assert.deepEqual(read(), { v: 107, settled: true });
}

// A BUILD DESK WITH NO SCHEME PRICED YET HAS NO SHARES TO NAME (src/ui/panels/file/Build.tsx mixShares): an empty mix read
// past its end, and the desk did not open the first time it was asked for. Else the shares add to 100.
{
  const text = (await import("node:fs")).readFileSync("src/ui/panels/file/Build.tsx", "utf8"), i = text.indexOf("function mixShares");
  assert.ok(i > 0, "Build.tsx no longer has mixShares: bring this up to date");
  const js = (await transform(text.slice(i, text.indexOf("\n}\n", i) + 3), { loader: "ts" })).code, mixShares = new Function(`${js}; return mixShares;`)();
  assert.deepEqual([mixShares(undefined), mixShares({})], [[], []]);
  for (const m of [{ office: 1 }, { retail: 0.625, multifamily: 0.375 }, { retail: 1 / 3, office: 1 / 3, multifamily: 1 / 3 }]) assert.equal(mixShares(m).reduce((n, x) => n + x[1], 0), 100, JSON.stringify(m));
}
