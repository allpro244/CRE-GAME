// WHAT BROKE WHEN THE CHANGES OF 24 DECEMBER MET (FINDINGS_NEW_BREAKAGES.md), the screens' part. The engine's reads are
// handed in; its own tests hold them (engine-rs/tests/new_breakages.rs, loan_tests_ahead.rs).
//
//   node test/new-breakages.mjs          # ~1 s
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const w = (globalThis.__w = {});
const code = (await build({ stdin: { contents: `export { buildDocket } from "@/ui/docket/build"; export * from "@/ui/rebuild"; export * from "@/ui/debtAhead"; export { buyerFailed } from "@/ui/saleClose"; export { nextDue } from "@/ui/nextDue"; export { opensUnder, testsAtClosing } from "@/ui/panels/loanBasis";`, resolveDir: ".", loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node", loader: { ".css": "empty" }, define: { "import.meta.env": "{}" }, logLevel: "error",
  banner: { js: `globalThis.window ??= globalThis; globalThis.location ??= { search: "", href: "http://x/" }; globalThis.addEventListener ??= () => {}; globalThis.document ??= { addEventListener() {}, removeEventListener() {} };
    globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });` },
  plugins: [{ name: "stubs", setup(b) {
    // every read of the engine answers what this test puts in \`w\`, else nothing
    b.onResolve({ filter: /^@\/iface\/gen\// }, (a) => ({ path: a.path, namespace: "gen" }));
    b.onLoad({ filter: /.*/, namespace: "gen" }, (a) => ({ loader: "js", contents: [...readFileSync("src/iface/gen/" + a.path.split("/").pop() + ".ts", "utf8").matchAll(/^export const (\w+):/gm)]
      .map(([, n]) => `export const ${n} = (...a) => { const f = globalThis.__w.${n}; return typeof f === "function" ? f(...a) : f; };`).join("\n") }));
    b.onResolve({ filter: /\?worker/ }, () => ({ path: "worker", namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default class {}" }));
    b.onResolve({ filter: /^maplibre-gl/ }, () => ({ path: "map", namespace: "nomap" }));
    b.onLoad({ filter: /.*/, namespace: "nomap" }, () => ({ contents: "module.exports = {}" }));
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./src/" + a.path.slice(2), { resolveDir: process.cwd(), kind: a.kind }));
  } }] })).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const parcels = Object.fromEntries([1, 2, 3].map((i) => [`100000000${i}`, { bbl: `100000000${i}`, address: `${i} Anchor Ln` }]));
const [a, b, c] = Object.keys(parcels);
const g = (x = {}) => ({ month: 10, seed: 1, cash: 20e6, holdings: {}, talks: {}, lois: [], exits: [], developments: {}, rivals: [], econ: {}, news: [], ...x });
const worn = (bbl, ids) => ({ key: `parts-due:${bbl}:${ids}`, label: `Roof due at ${parcels[bbl].address}. $20K to replace`, soft: true, cost: 20_000, lose: bbl === a ? 0 : 5_000 });
Object.assign(w, { fundableNow: 20e6, loiNeedsPrincipal: true, portfolioFreeRent: { mo: 0, left: 0, until: 10 } });

// WORN PARTS OF SEVERAL BUILDINGS ARE ONE ROW (a takeover of 17 made one each); one building's keeps its own words
w.attentionItems = [worn(a, "roof"), worn(b, "roof+lobby"), worn(c, "facade")];
const rows = M.buildDocket(g(), parcels, {}, true);
assert.equal(rows.length, 1); assert.equal(rows[0].title, "Parts due at 3 buildings, $60K to replace, $10K of it at a loss");
assert.deepEqual(rows[0].bbls, [a, b, c]);
assert.equal(M.buildDocket(g(), parcels, { [rows[0].key]: 13 }, true).length, 0, "put off, it goes");
w.attentionItems = [worn(a, "roof"), worn(b, "roof+lobby"), worn(c, "facade+mech")];
assert.equal(M.buildDocket(g(), parcels, { [rows[0].key]: 13 }, true).length, 1, "and comes back when another part wears out");
w.attentionItems = [worn(a, "roof")];
assert.match(M.buildDocket(g(), parcels, {}, true)[0].title, /^Roof due at 1 Anchor Ln/);
w.attentionItems = [];

// SPACE STANDING EMPTY HAS A ROW, the buildings on one; and your own news is not crowded out by the town's
Object.assign(w, { resolveRec: (_p, _g, bbl) => ({ bbl, class: "office", bldgArea: 10_000 }), rentableSf: 10_000, useRentableSf: 0 });
const roll = (...sf) => ({ holdings: Object.fromEntries(sf.map((n, i) => [[a, b, c][i], { bbl: [a, b, c][i], tenants: n ? [{ name: "T", sf: n, endM: 90 }] : [] }])) });
assert.deepEqual(M.buildDocket(g(roll(8_000)), parcels, {}, true), [], "a fifth empty is not worth a row");
assert.equal(M.buildDocket(g(roll(3_000)), parcels, {}, true)[0].title, "1 Anchor Ln: 7,000 sf vacant");
assert.equal(M.buildDocket(g(roll(3_000, 9_000, 0)), parcels, {}, true)[0].title, "17,000 sf vacant at 2 buildings");
const town = [1, 2, 3, 4, 5].map((i) => ({ q: 10, kind: "warn", text: `Somebody failed at ${i} Elsewhere St` }));
assert.deepEqual(M.buildDocket(g({ ...roll(3_000), news: [...town, { q: 10, kind: "deal", text: "Heron signed at 1 Anchor Ln" }] }), parcels, {}, true).map((r) => r.title), ["Heron signed at 1 Anchor Ln", "1 Anchor Ln: 7,000 sf vacant"]);
Object.assign(w, { resolveRec: undefined, rentableSf: undefined, useRentableSf: undefined });

// a line kept for two months, on the building it is about
const lapsed = { key: "lapsed:7", m: 9, stay: true, bbl: a, title: "Battery Laundromat renewal offer lapsed at 1 Anchor Ln" };
assert.deepEqual(M.buildDocket(g(), parcels, {}, true, [lapsed]).map((r) => r.title), [lapsed.title]);
assert.equal(M.buildDocket(g({ month: 11 }), parcels, {}, true, [lapsed]).length, 0);

// A SMALL TEST LEAVES THE LIST AND NOT THE FORECAST: with the credit line drawn, $475K went out of both
const loan = (x = {}) => ({ product: "harbor", balance: 7e6, minDSCR: 1.2, maxLTV: 0.8, originM: 0, monthlyPmt: 5000, maturityM: 90, ratePct: 6, ...x });
const held = g({ holdings: { [a]: { bbl: a, loan: loan(), tenants: [] } } });
Object.assign(w, { loansDue: [], loanTestAhead: { firstM: 14, fails: { kind: "DSCR", testM: 14, need: 475_000, at: 1.0, limit: 1.2 } }, dscr: 1.0, ltvTested: false, locAvailable: 0, locRate: 8, refiQuotes: { quotes: [] }, resolveRec: null });
assert.ok(!M.buildDocket(held, parcels, {}, true).some((r) => r.key.startsWith("loan-test")), "2% of the cash is not worth a row");
assert.equal(M.debtAhead(held, parcels).years[0].tests, 475_000, "it is still taken");
assert.equal(M.nextDue(held, parcels), null);
w.fundableNow = 2e6;
assert.ok(M.buildDocket(held, parcels, {}, true).some((r) => r.key === `loan-test:${a}`));

// a loan near its limit says when it is tested and what no paydown passes; one over its limit with no test in the year comes last, dated
assert.deepEqual(M.nearLimits(held, parcels).map((r) => [r.testM, r.cure]), [[14, 475_000]]);
w.loanTestAhead = { firstM: 14, fails: { kind: "DSCR", testM: 14, need: 0, at: -0.5, limit: 1.05 } }; w.dscr = -0.5;
assert.equal(M.nearLimits(held, parcels)[0].cure, null, "a building that loses money is not \"None\" to pay");
w.loanTestAhead = { firstM: null, fails: null };
assert.deepEqual(M.nearLimits(g({ holdings: { [a]: { bbl: a, loan: loan({ holidayUntilM: 30 }), tenants: [] } } }), parcels).map((r) => [r.early, r.testM, r.cure]), [[true, 32, 0]], "a new building, leasing up: its first test's date, and nothing to pay yet");
// EACH LIMIT HAS ITS OWN TEST: LTV is read next month and coverage in December. The coverage row said next month
w.loanTestAhead = { firstM: 13, fails: null }; w.dscr = 1.0; w.ltvTested = true; w.ltv = 0.5;
const both = (x = {}) => g({ month: 12, holdings: { [a]: { bbl: a, loan: loan({ originM: -12, testM: 12, ...x }), tenants: [] } } });
assert.deepEqual(M.nearLimits(both(), parcels).map((r) => [r.kind, r.testM, !!r.early]), [["DSCR", 23, false]]);
assert.deepEqual(M.nearLimits(both({ maturityM: 20 }), parcels), [], "and a loan repaid before its test has none");
w.ltv = 0.78;
assert.deepEqual(M.nearLimits(both({ maturityM: 20 }), parcels).map((r) => [r.kind, r.testM]), [["LTV", 13]], "but its value, tested before it falls due, still has its row");
w.ltvTested = false;
w.dscr = 2;
assert.deepEqual(M.nearLimits(held, parcels), [], "and no row where it would pass");

// A LOAN IN DEFAULT IS OWED NOW: the forecast left it out
const late = g({ workouts: { [a]: { bbl: a, cause: "balloon", cure: 3e6 } }, holdings: { [a]: { bbl: a, loan: loan({ balance: 2.8e6 }), tenants: [] } } });
assert.deepEqual(M.pastDue(late), [{ n: 1, owed: 2.8e6, pay: 3e6 }]);
late.workouts[a].stage = "forbearance"; late.workouts[a].decideM = 20;
assert.deepEqual(M.pastDue(late), [{ n: 1, owed: 2.8e6, pay: 3e6, byM: 20 }], "an extended loan is due on its date, not now");
const called = g({ facility: { balance: 9e6, bbls: [a, b], accelM: 9, maturityM: 20, ratePct: 6, monthlyPmt: 1 } });
assert.deepEqual([M.pastDue(called).map((x) => x.owed), M.loansDue(called, parcels).length], [[9e6], 0], "a facility its lender has called is owed now, not renewed");
// what you pay on a loan due if the income, the value or the rates move: the engine's own answer, your part of it; a facility's falls with its loan
const dueLoan = { bbl: a, owed: 1e6, loan: 1e6, net: 0.99e6, mine: 0.5, ifs: { noi: 158_500, value: 10_000, rates: 40_000, leases: null, fall: 0.15, points: 1 } };
assert.deepEqual(["noi", "value", "rates"].map((k) => M.shortIf(dueLoan, k)), [79_250, 5_000, 20_000], "each its own figure"); assert.equal(M.shortIf(dueLoan, "leases"), null, "no lease ends first");
assert.equal(M.shortIf({ ...dueLoan, mezz: true, net: 0, ifs: undefined }, "rates"), 5e5, "a mezzanine loan is never renewed");
assert.deepEqual(["noi", "rates"].map((k) => { const v = M.shortIf({ ...dueLoan, bbl: null, mine: 1, ifs: undefined }, k); return v === null ? v : Math.round(v); }), [158_500, null]);
w.refiQuotes = { quotes: [] };

// A BRIDGE LOAN CLOSES UNDER ITS OWN MINIMUM, and the desk says so beside the button, on the payment its first test will read
assert.deepEqual([M.testsAtClosing({ id: "cordage" }), M.testsAtClosing({ id: "harbor" })], [false, true]);
const note = { id: "cordage", keepsDSCR: 0.9, ioM: 24 };
assert.match(M.opensUnder(g(), note, 66, 100, 90), /^DSCR 0\.73x on leases in place, below this loan's min 0\.90x\. First test Dec 2001, then cash sweep\.$/);
assert.equal(M.opensUnder(g(), note, 85, 100, 90), "", "0.85x once it pays down, 0.94x while the test reads interest only");
assert.notEqual(M.opensUnder(g(), { ...note, ioM: 0 }, 85, 100, 90), "");

// THE TAX OF A 1031 EXCHANGE IS IN THE FORECAST
w.exchangeTaxAtRisk = (ex) => ex.t;
assert.equal(M.debtAhead(g({ exchanges: [{ deadlineM: 14, t: 374_000 }, { deadlineM: 15, t: 333_000 }] }), parcels).years[0].tax, 707_000);

// A BUILDING IN THE PORTFOLIO FACILITY COSTS ITS RELEASE PRICE, and the part over its share is a cost
Object.assign(w, { releaseCost: 2.1e6, allocatedAmount: 2.1e6 / 1.15, facilityMetrics: () => ({ penalty: 0 }) });
const pool = (n) => g({ facility: { balance: 9e6, bbls: [a, b, c].slice(0, n) } });
assert.equal(M.releaseOf(pool(3), parcels, a).cash, 2.1e6); assert.equal(Math.round(M.releaseOf(pool(3), parcels, a).over), Math.round(2.1e6 - 2.1e6 / 1.15));
assert.deepEqual(M.releaseOf(pool(2), parcels, a), { cash: 9e6, over: 0 }, "the last two go only when all of it is repaid");
assert.deepEqual(M.releaseOf(pool(1), parcels, b), { cash: 0, over: 0 });

// it opens on the loan that leaves the most cash
const q = (id, netToYou, available = true) => ({ id, netToYou, available });
assert.equal(M.mostCash([q("savings", -3.51e6), q("conduit", 6.86e6), q("life", 9e6, false)]).id, "conduit");
assert.equal(M.mostCash([q("savings", -3e6), q("harbor", -1e6)]).id, "harbor", "or asks the least");
assert.equal(M.mostCash([q("x", 1, false)]), undefined);

// a buyer whose firm has failed cannot close, and is no deadline
const firm = (id, name, failedM) => ({ id, name, ...(failedM === undefined ? {} : { failedM }) });
const offer = { price: 1.92e6, expiresM: 11, from: "Rook", firmId: "r1", contract: true, held: true };
const sale = (r) => g({ rivals: [r], holdings: { [a]: { bbl: a, tenants: [], sale: { ask: 2e6, offer } } } });
assert.equal(M.buyerFailed(sale(firm("r1", "Rook")), offer), false); assert.equal(M.buyerFailed(sale(firm("r1", "Rook", 9)), offer), true);
assert.equal(M.buyerFailed(sale(firm("r1", "Rook", 9)), { ...offer, pkg: true }), false);
assert.equal(M.nextDue(sale(firm("r1", "Rook")), parcels).what, "Offer"); assert.equal(M.nextDue(sale(firm("r1", "Rook", 9)), parcels), null);

// A CARD THAT OPENS BY ITSELF WAITS FOR ITS FIGURES, and a package is asked once more before it is sold
for (const [f, n] of [["src/ui/panels/modals.tsx", 7], ["src/ui/panels/MoneyCards.tsx", 1], ["src/ui/YearReview.tsx", 2]])
  assert.ok((readFileSync(f, "utf8").match(/data-waiting=\{|waiting=\{waits\(/g) ?? []).length >= n, `${f}: a card shows its first, empty answers`);
assert.doesNotMatch(readFileSync("src/ui/panels/PackageBids.tsx", "utf8"), /onClick=\{\(\) => \{? ?acceptPortfolio/, "one click sells a package");
console.log("new-breakages: ok");
