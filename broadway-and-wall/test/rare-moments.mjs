// THE MONTHS NOBODY HAD PLAYED (FINDINGS_NEW_BREAKAGES.md, part three), the screens' part: a building taken from you has
// a card, a fund's end says what went to its investors and what you are owed, and money that moved says where.
// The engine's part is engine-rs/tests/rare_moments.rs.
//
//   node test/rare-moments.mjs          # ~1 s
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const w = (globalThis.__w = {});
const code = (await build({ stdin: { contents: `export * from "@/state/moneyCards"; export { testLine } from "@/state/moneyAhead";`, resolveDir: ".", loader: "ts" },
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

const g = (x = {}) => ({ month: 10, seed: 1, cash: 1e6, holdings: {}, talks: {}, lois: [], exits: [], exchanges: [], developments: {}, rivals: [], econ: {}, news: [], loc: { balance: 0 }, ...x });
const events = (a, b) => M.eventsBetween(M.factsOf(a), b);
const loan = (balance) => ({ balance, originM: 1, minDSCR: 1.2, maxLTV: 0.8 });

// CREDITORS TOOK THE BEST BUILDING and the month said "cash +$513K"
const had = g({ month: 29, cash: -77e3, holdings: { a: { bbl: "a", loan: loan(1.64e6), mezz: { balance: 1e5 }, tenants: [] }, b: { bbl: "b", loan: loan(2e6), tenants: [] } } });
const exit = (bbl, x) => ({ bbl, address: `${bbl} Anchor Ln`, boughtM: 2, soldM: 30, price: 2.2e6, basis: 3e6, gain: -8e5, forced: true, ...x });
const [c] = events(had, g({ month: 30, cash: 435e3, exits: [exit("a", { takenBy: "creditors", takenCash: 531e3 })] }));
assert.deepEqual([c.kind, c.by, c.cash, c.lost], ["taken", "creditors", 531e3, [{ bbl: "a", address: "a Anchor Ln", price: 2.2e6, owed: 1.74e6, cash: 531e3 }]]);
// a pool that went to one lender is one card, and what a guarantee cost is in it
const pool = events(had, g({ month: 31, exits: [exit("a", { takenBy: "Alden" }), exit("b", { takenBy: "Alden", takenCash: -169e3 })] }));
assert.deepEqual(M.takenSums({ by: "creditors", cash: 1e5, lost: [{ address: "x", price: 5e5, owed: 3e5, cash: 1e5 }] }, () => 0), { sale: 1e5, off: 0, bills: 0 });
// "Foreclosed, 2 buildings, cost to you" says of what: each one's guarantee, and what left with its deed
const two = { by: "Alden", cash: -600e3, lost: [{ address: "x", price: 3.2e6, owed: 3.4e6, cash: -420e3 }, { address: "y", price: 1e6, owed: 9e5, cash: -180e3 }] };
assert.deepEqual(M.takenSums(two, (a) => (a === "x" ? 400e3 : 0)), { sale: 200e3, off: 0, bills: 200e3 });
assert.deepEqual(M.takenSums({ ...two, lost: [{ address: "x", price: 3e6, owed: 2e6, cash: 900e3 }, two.lost[1]] }, () => 0), { sale: 100e3, off: 0, bills: 180e3 }, "one that left you money hides nothing of the other");
assert.deepEqual(M.takenSums({ ...two, lost: [{ address: "x", price: 3e6, owed: 3.7e6, cash: -300e3 }] }, () => 300e3), { sale: 0, off: 400e3, bills: 0 }, "a second loan you did not guarantee is its lender's loss, not a gain on the costs");
assert.deepEqual(M.takenSums({ ...two, cash: 100e3, pool: 4e6 }, () => 0), { sale: 100e3, off: 0, bills: 0 }, "a pool is sold for one debt");
const mixed = events(g({ month: 29, holdings: had.holdings, facility: { bbls: ["b"], balance: 4e6 } }), g({ month: 30, exits: [exit("a", { takenBy: "Alden" }), exit("b", { takenBy: "Alden" })] }));
assert.deepEqual(mixed.map((x) => [x.lost.length, x.pool]), [[1, undefined], [1, 4e6]], "and its lender's mortgage on another building is not in it");
assert.equal(pool.length, 1); assert.equal(pool[0].lost.length, 2); assert.equal(pool[0].cash, -169e3);
// what one of them resells for over its debt is a card the month it is paid, and only then
const later = exit("a", { takenBy: "creditors", takenCash: 36e3, resold: { m: 34, cash: 108e3, tax: 22e3 } });
assert.deepEqual(events(g({ month: 33, exits: [exit("a", { takenBy: "creditors", takenCash: 36e3 })] }), g({ month: 34, exits: [later] })).map((x) => [x.kind, x.address, x.paid, x.tax]), [["resold", "a Anchor Ln", 108e3, 22e3]]);
assert.deepEqual(events(g({ month: 34 }), g({ month: 35, exits: [later] })), []);
// a deed you gave back yourself, and a loss already told, bring none
assert.deepEqual(events(had, g({ month: 30, exits: [exit("a", {}), exit("b", { takenBy: "Alden", soldM: 29 })] })), []);

// A FUND'S END: three buildings unsold are not "nothing left to sell", and what its trust owes you is said
const fund = { raisedM: 14, size: 20.6e6, called: 16.4e6, distributed: 0, cash: 0, uncalled: 0 };
const over = (x, h = {}) => events(g({ month: 157, fund }), g({ month: 158, fund: { ...fund, settled: true, ...x }, fundHistory: [{ raisedM: 14, closedM: 158, size: 20.6e6, called: 16.4e6, distributed: 14.2e6, lpDistributed: 13.6e6 }], ...h }))[0];
const end = over({ inKind: 3, failed: true }, { trustNote: { balance: 155_729, monthly: 12_978, fromM: 158 } });
assert.deepEqual([end.why, end.inKind, end.trust, end.trustMo], ["life", 3, 155_729, 12_978]);
assert.equal(over({ lpEndedM: 158 }).why, "review"); assert.equal(over({ lpEndedM: 38 }).why, "life", "stopped ten years before, it ended when its last building was sold");
const cards = readFileSync("src/ui/panels/MoneyCards.tsx", "utf8");
assert.match(cards, /c\.kind === "taken"/); assert.match(cards, /c\.trust > 0 &&/);
assert.doesNotMatch(cards, /came out of your cash|comes out of your cash/, "a fund's loan is not paid from your cash");
assert.doesNotMatch(M.testLine({ bbl: "a", kind: "DSCR", testM: 12, need: 2, have: 1, at: 1, limit: 2 }, "a"), /your cash/);

// WHERE THE MONEY WENT, for a move no building names
const moves = (a, b) => M.moneyMoves(M.factsOf(a), b);
assert.deepEqual(moves(g({ cash: 0, loc: { balance: 1e5 } }), g({ loc: { balance: 1.3e5 } })), ["$30K drawn on your credit line"]);
assert.deepEqual(moves(g({ loc: { balance: 7e5 } }), g({ loc: { balance: 3e5 } })), ["$400K of your credit line paid down"]);
assert.deepEqual(moves(g({ cash: 2e7, fund }), g({ fund: { ...fund, gpAdvance: 1.2e6 } })), ["$1.20M lent to your fund"]);
assert.deepEqual(moves(g({ cash: 2e7, loc: { balance: 1e5 } }), g({ loc: { balance: 1.3e5 } })), [], "small beside the cash you have");
assert.deepEqual(moves(g({ fund }), g({ fund: { ...fund, raisedM: 60, gpAdvance: 1e6 } })), [], "another fund's loan");

// WHAT YOU DISTRIBUTED IS WHAT LEFT THE FUND: its own record of payouts leaves the promote out, and $939K went missing
assert.match(readFileSync("src/state/store.ts", "utf8"), /const out = \(game\.fund\?\.cash \?\? 0\) - \(r\.s\.fund\?\.cash \?\? 0\)/);
// A REFINANCE COSTS WHAT ITS BUTTON SAYS: the 1% is on the new loan (engine-rs month/refi.rs refi_cost). On the larger of
// the new loan and the old, one that paid a loan down said $958K and took $949K
for (const f of ["src/ui/panels/file/Debt.tsx", "src/ui/panels/RefiDesk.tsx"]) assert.doesNotMatch(readFileSync(f, "utf8"), /Math\.max\((proceeds|px), payoff\) \* 0\.01/, f);
console.log("rare-moments: ok");
