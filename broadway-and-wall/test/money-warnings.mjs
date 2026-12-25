// MONEY ABOUT TO GO IS SAID IN TIME (src/state/moneyAhead.ts, moneyCards.ts): which test a loan fails next and what it
// takes, what stops a year, and one card for each thing that happened to the player's money. The engine's reads are
// handed in; its own tests hold them.
//
//   node test/money-warnings.mjs          # ~1 s
import assert from "node:assert/strict";
import { build } from "esbuild";

const w = (globalThis.__w = {});
const stub = (names, from) => `const w = globalThis.__w; ${names.map((n) => `export const ${n} = ${from(n)};`).join(" ")}`;
const stubs = {
  "@/iface/gen/debt": stub(["dscr", "ltv", "lenderValue", "nextLenderValue", "equityCureNeed", "ltvTested"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/credit": stub(["fundableNow"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/facility": stub(["facilityMetrics", "facilityCureNeed"], (n) => `(...a) => w.${n}(...a)`),
  "@/iface/gen/value": stub(["ownedHoldingValue"], (n) => `(...a) => w.${n}(...a)`),
  "@/state/store": `export const useStore = { getState: () => ({}), setState() {}, subscribe() {} };`,
  "@/state/nativeReads": `export const settleReads = async (f) => f();`,
};
const code = (await build({ stdin: { contents: `export * from "@/state/moneyAhead"; export * from "@/state/moneyCards";`, resolveDir: ".", loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => (stubs[a.path] ? { path: a.path, namespace: "stub" } : b.resolve("./src/" + a.path.slice(2), { resolveDir: process.cwd(), kind: a.kind })));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js" }));
  } }] })).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const loan = (x = {}) => ({ product: "harborFloat", balance: 700_000, minDSCR: 1.2, maxLTV: 0.8, sweep: false, originM: 0, monthlyPmt: 5000, ...x });
const reads = (x = {}) => ({ dscr: 1.5, ltv: 0.7, need: 0, lender: 1_000_000, next: 1_000_000, have: 1_000_000, ...x });
const at = (month, l, r, on = false, apprM = 0) => M.testAhead("b", month, l, apprM, on, reads(r));

// coverage: said from the first month it fails, in the loan's free first year too, for the first test after it
assert.equal(at(4, loan(), { dscr: 1.5 }), null, "a loan that passes says nothing");
assert.deepEqual(at(4, loan(), { dscr: 1.0, need: 200_000 }), { bbl: "b", kind: "DSCR", testM: 14, need: 200_000, have: 1_000_000, at: 1.0, limit: 1.2 });
assert.equal(at(4, loan(), { dscr: 1.0, need: 20_000 }), null, "a small paydown is not worth a card");
assert.equal(at(4, loan({ testM: 12 }), { dscr: 1.0, need: 200_000 }), null, "a test over a year off is not said yet");
assert.equal(at(14, loan(), { dscr: 1.0, need: 200_000 }).testM, 17, "in a test's own month, the next one");
assert.equal(at(4, loan(), { dscr: -0.2, need: 200_000 }), null, "no paydown passes a building that loses money");

// loan to value: next January's appraisal, worked out from today's value; the test it fails in its free year waits for the end of it
const l = at(20, loan(), { next: 800_000 }, true, 12);
assert.equal(l.testM, 24); assert.equal(l.kind, "LTV"); assert.equal(l.need, 700_000 - 0.8 * 800_000);
assert.equal(at(20, loan(), { next: 800_000 }, false, 12), null, "a loan with no such test");
assert.equal(at(4, loan(), { ltv: 0.9, need: 100_000 }, true).testM, 12);
assert.equal(at(14, loan(), { ltv: 0.9, need: 100_000 }, true).testM, 15);

// what stops a year: first seen, the month before the test, and a contract's last month; never the same thing twice
const addr = () => "1 Anchor Ln";
const test = { bbl: "b", kind: "DSCR", testM: 14, need: 200_000, have: 1e6, at: 1, limit: 1.2 };
const talk = { bbl: "c", agreed: true, openedM: 0, closeByM: 5, deposit: 422_000, theirPrice: 9e6, sellerName: "Aldous Vane" };
assert.deepEqual([...M.moneyStops(4, [test], { c: talk }, addr).keys()], ["contract-last:c", "loan-test:b"]);
assert.deepEqual([...M.moneyStops(3, [test], { c: talk }, addr).keys()], ["loan-test:b"]);
assert.deepEqual([...M.moneyStops(13, [test], undefined, addr).keys()], ["loan-test:b", "loan-last:b"]);
assert.equal(M.tested({ money: ["loan-last:b", "loan-test:b"] }, new Map()), "loan-paid:b", "the year stops in the test's month");
assert.equal(M.tested({ money: ["loan-test:b"] }, new Map()), undefined);

// the same for a month only the engine holds: asked of it, and nothing is asked where nothing pays by itself
const g = { month: 4, seed: 1, cash: 1e6, holdings: { b: { bbl: "b", apprM: 0, loan: loan() } }, talks: { c: talk } };
const asked = [];
const ask = async (n) => { asked.push(n); return { dscr: 1.0, ltvTested: false, equityCureNeed: 200_000, fundableNow: 1e6 }[n]; };
assert.deepEqual([...(await M.moneyStopsHeld(g, 13, {}, ask)).keys()], ["loan-test:b", "loan-last:b"]);
asked.length = 0;
assert.deepEqual([...(await M.moneyStopsHeld({ ...g, noAutoCure: true }, 4, {}, ask)).keys()], ["contract-last:c"]);
assert.equal(asked.length, 0);
assert.equal((await M.moneyStopsHeld({ ...g, spectator: true }, 4, {}, ask)).size, 0);

// THE PORTFOLIO FACILITY: tested every month once its first year is over, so one that fails in that year is said ahead
const pool = (x = {}) => ({ balance: 5e6, minDSCR: 1.25, maxLTV: 0.7, originM: 0, lender: "Harbor Trust", recourse: false, bbls: ["b"], ...x });
const weak = { dscr: 1.0, ltv: 0.6, need: 900_000, have: 1e6 };
const p1 = M.poolTestAhead(4, pool(), weak);
assert.deepEqual(p1, { bbl: "facility", kind: "DSCR", testM: 12, need: 900_000, have: 1e6, at: 1.0, limit: 1.25 });
assert.equal(M.poolTestAhead(20, pool(), weak).testM, 21, "after its first year, next month");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: 1.4 }), null, "a pool that passes says nothing");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: 1.4, ltv: 0.8 }).kind, "LTV");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, need: 20_000 }), null, "a small paydown is not worth a card");
assert.equal(M.poolTestAhead(4, pool(), { ...weak, dscr: -0.1 }), null, "no paydown passes a pool that loses money");
assert.equal(M.poolTestAhead(20, pool({ sweep: true, breachedSince: 19 }), weak), null, "one in breach has its own row");
const gp = { month: 4, seed: 1, cash: 1e6, holdings: {}, talks: {}, facility: pool() };
Object.assign(w, { facilityMetrics: () => ({ dscr: 1.0, ltv: 0.6 }), facilityCureNeed: () => 900_000, fundableNow: () => 1e6 });
assert.deepEqual(M.loanTests(gp, {}), [p1]);
assert.deepEqual([...M.moneyStops(11, [p1], undefined, addr).entries()], ["test", "last"].map((k) => [`loan-${k}:facility`, "Portfolio facility: Jan 2001 DSCR test takes about $900K of cash"]));
const askPool = async (n) => ({ facilityMetrics: { dscr: 1.0, ltv: 0.6 }, facilityCureNeed: 900_000, fundableNow: 1e6 })[n];
assert.deepEqual([...(await M.moneyStopsHeld(gp, 11, {}, askPool)).keys()], ["loan-test:facility", "loan-last:facility"]);
assert.equal(M.cardHolds(M.testCards(gp, [p1], new Set())[0], gp), true);
assert.equal(M.cardHolds(M.testCards(gp, [p1], new Set())[0], { ...gp, facility: undefined }), false, "repaid, its card goes");

// one card an event
const kinds = (a, b) => M.eventsBetween(M.factsOf(a), b).map((c) => c.kind);
const open = { ...talk, agreed: undefined };
assert.deepEqual(kinds({ ...g, month: 1, talks: { c: open } }, { ...g, month: 2 }), ["signed"]);
assert.deepEqual(kinds({ ...g, month: 2 }, { ...g, month: 3 }), []);
assert.deepEqual(kinds({ ...g, month: 3 }, { ...g, month: 4 }), ["last"]);
assert.deepEqual(kinds({ ...g, month: 4 }, { ...g, month: 5, talks: {} }), ["expired"]);
assert.deepEqual(kinds({ ...g, month: 3 }, { ...g, month: 4, talks: {} }), [], "a contract that ended early was not left to run out");
const paid = (x, o = 0) => ({ ...g, talks: {}, holdings: { b: { bbl: "b", loan: loan({ curedPaid: x, originM: o }) } } });
assert.deepEqual(kinds(paid(0), { ...paid(178_000), month: 5 }), ["paid"]);
assert.deepEqual(kinds(paid(0), { ...paid(10_000), month: 5 }), [], "a small paydown stays a line of news");
assert.deepEqual(kinds(paid(0), { ...paid(178_000, 5), month: 5 }), [], "another loan");
const cards = (m, before) => M.testCards({ ...g, month: m }, [test], new Set(before)).map((c) => c.next);
assert.deepEqual(cards(4, []), [false]);
assert.deepEqual(cards(5, ["loan-test:b"]), []);
assert.deepEqual(cards(13, ["loan-test:b"]), [true]);
assert.deepEqual(M.testCards({ ...g, noAutoCure: true }, [test], new Set()), []);

// January's appraisals: the buildings held in both, the largest change first
const note = M.appraisalNote(new Map([["a", 100_000], ["b", 500_000], ["s", 9e6]]), new Map([["a", 120_000], ["b", 347_000], ["n", 1e6]]), 14, (b) => b.toUpperCase());
assert.equal(note.key, "appraisals:12");
assert.match(note.title, /^Jan 2001 appraisals: /);
assert.match(note.sub, /^B .*, A /);
assert.equal(M.appraisalNote(new Map([["a", 1]]), new Map([["a", 1]]), 12, addr), null);
console.log("money-warnings: ok");
