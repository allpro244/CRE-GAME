// THE LATE GAME'S TWO STUDIES (src/ui/rebuild.ts, src/ui/debtAhead.ts), on the saved games in engine-rs/regress, asked of
// the real engine: a rebuild's costs are what the loan payoff, the buyouts and the demolition then charge, one at a time
// and in the one press that does all three, and three years of debt add up to the cash they end on.
//
//   node test/late-desks.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { typedDir } from "./rs-engine.mjs";

const bundle = await build({
  stdin: { contents: `export * from "@/ui/rebuild"; export * from "@/ui/debtAhead"; export { install, ifaceState } from "@/iface/runtime"; export { DEV_MARGIN } from "@/shared/value";
    export { payOffLoan } from "@/iface/gen/debt"; export { buyOutTenants } from "@/iface/gen/leasing"; export { clearAndDemolish } from "@/iface/gen/dev";`, resolveDir: ".", loader: "ts" },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false, loader: { ".css": "empty" },
  define: { "import.meta.env": "{}" }, logLevel: "error",
  plugins: [{ name: "workers", setup(b) {
    b.onResolve({ filter: /\?worker/ }, () => ({ path: "worker", namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export default class {}" }));
    b.onResolve({ filter: /^maplibre-gl/ }, () => ({ path: "map", namespace: "nomap" }));
    b.onLoad({ filter: /.*/, namespace: "nomap" }, () => ({ contents: "module.exports = {}" }));
  } }],
  banner: { js: `globalThis.window ??= globalThis; globalThis.location ??= { search: "", href: "http://x/" }; globalThis.addEventListener ??= () => {};
    globalThis.document ??= { addEventListener() {}, removeEventListener() {} };
    globalThis.localStorage ??= { getItem: () => null, setItem() {} }; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });` },
});
const dir = mkdtempSync(join(tmpdir(), "bw-late-")), file = join(dir, "page.mjs");
writeFileSync(file, bundle.outputFiles[0].contents);
const R = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });
const E = createRequire(import.meta.url)(join(typedDir(), "engine_rs.js"));
const load = (name) => gunzipSync(readFileSync("engine-rs/regress/" + name)).toString();
const parcels = JSON.parse(load("town0.parcels-6a0d2a4c.json.gz")), adjacency = JSON.parse(load("town0.adjacency.json.gz"));
R.install(E, { parcels: () => parcels, adjacency: () => adjacency, cuts: () => 0 });
const near = (a, b, what, by = 2) => assert.ok(Math.abs(a - b) <= by, `${what}: ${Math.round(a)} against ${Math.round(b)}`);

// THREE YEARS, BY HAND: a loan a new one covers costs nothing, one it does not costs the gap, and half of a shared one is half
const loan = (dueM, owed, net, mine = 1) => ({ bbl: "x", dueM, owed, loan: net ?? 0, net, lender: "", ratePct: null, wasPct: 6, mine, was: 0, next: null });
const due = [loan(5, 100, 150), loan(8, 100, 60), loan(20, 100, null, 0.5), loan(36, 40, 40)];
const y = R.yearsAhead(1000, 0, 10, due, [{ left: 90, endM: 18 }], 7);
assert.deepEqual(y.map((x) => [x.due, x.short, x.tests]), [[2, 40, 7], [1, 50, 0], [1, 0, 0]]);
near(y[0].jobs, 60, "a job's money goes in over the months it is built", 1e-9);
near(y[1].jobs, 30, "and the rest the year after", 1e-9);
near(y[2].cash, 1000 + 30 - 90 - 90 - 7, "three years add up", 1e-9);
// a new loan's payments take over from the old one's the month it is due: interest only first, then the paydown
const dear = { ...loan(6, 100, 100), was: 1, next: { io: 2, full: 3, ioM: 12 } };
assert.deepEqual(R.yearsAhead(1000, 0, 0, [dear], [], 0).map((x) => x.pay), [6, 6 + 12, 24], "6 months at 1 more, then 2 more");
near(R.yearsAhead(1000, 0, 0, [{ ...loan(12, 100, null), was: 1 }], [], 0)[2].cash, 1000 - 100 + 24, "a loan repaid from cash stops being paid", 1e-9);
assert.equal(R.yearsAhead(1000, 0, 0, [{ ...dear, mine: 0.5 }], [], 0)[2].pay, 12, "half of a shared one is half");
// the line pays what cash cannot, its interest is owed the year after, and spare cash pays it down
const l3 = R.yearsAhead(0, 0, 10, [loan(5, 60, null)], [], 0, { owed: 20, room: 40, ratePct: 10 });
assert.deepEqual(l3.map((x) => [x.cash, x.line, x.pay]), [[-10, 60, 0], [-4, 60, 4], [0, 58, 4]]);
assert.ok(R.yearsAhead(500, 0, 0, [], [], 0, { owed: 200, room: 0, ratePct: 5 })[0].line === 0, "spare cash pays the line down");
// a 1031 exchange's tax is paid the month after its window closes, in the year that month is in
assert.deepEqual(R.yearsAhead(1000, 0, 0, [], [], 0, undefined, [{ m: 7, tax: 374 }, { m: 12, tax: 26 }, { m: 13, tax: 100 }]).map((x) => [x.tax, x.cash]), [[400, 600], [100, 500], [0, 500]]);
const none = R.rebuildSum({ worth: 100, build: 50, lease: 0, today: 50, rent: 0, buyouts: 0, penalty: 0 });
assert.ok(none.gain === 0 && none.ratio < 1, "a building that only earns its cost back does not pay a builder");

let studied = 0, charged = 0, loans = 0;
for (const f of readdirSync("engine-rs/regress").filter((x) => x.endsWith(".state.json.gz"))) {
  const s = JSON.parse(load(f)), name = f.slice(-18, -14);
  R.ifaceState(s);
  const a = R.debtAhead(s, parcels);
  loans += a.due.length;
  near(a.years.at(-1).cash, s.cash + a.years.reduce((n, x) => n + x.flow - x.pay - x.short - x.jobs - x.tests - x.tax, 0) + a.years.at(-1).line - (s.loc?.balance ?? 0), `${name}: cash after three years`);
  for (const h of Object.values(s.holdings)) {
    const r = R.rebuildOf(s, parcels, h);
    if (!r) continue;
    studied++;
    near(r.gain, r.worth - r.build - r.lease - r.today - r.rent - r.buyouts - r.penalty, `${name} ${r.rec.address}: the lines add up to the gain`);
    near(r.cash, r.payoff + r.clear + r.equity, `${name}: the cash lines add up`);
    if (h.sale || s.facility?.bbls.includes(h.bbl)) continue;
    // then do it: each step takes what the study said
    let g = { ...s, cash: 1e9 };
    R.ifaceState(g);
    // (the button's own bill: tenants in a fifth of it or less are not bought out)
    const bill = R.clearBill(g, parcels, h, r.rec).total;
    const step = (what, fn, cost) => {
      const n = fn(g, parcels, h.bbl);
      assert.ok(!n.err, `${name} ${r.rec.address}: ${what}: ${n.err}`);
      near(g.cash - n.s.cash, cost, `${name} ${r.rec.address}: ${what}`);
      g = n.s; R.ifaceState(g); charged++;
    };
    if (r.payoff > 0) step("loan payoff", R.payOffLoan, r.payoff);
    if (r.clear > 0) step("lease buyouts", R.buyOutTenants, r.clear);
    step("demolition", R.clearAndDemolish, r.plan.demo);
    // the button that does all of it at once takes the bill beside it
    g = { ...s, cash: 1e9 }; R.ifaceState(g);
    step("all of it in one press", R.clearAndDemolish, bill);
    assert.ok(!(g.built[h.bbl].bldgArea > 0) && !g.holdings[h.bbl].loan && !g.holdings[h.bbl].tenants.length, `${name}: an empty lot, free of its loan`);
    R.ifaceState(s);
  }
}
assert.ok(studied >= 2 && charged >= 6 && loans >= 3, `studied ${studied}, charged ${charged}, loans ${loans}`);
console.log(`late-desks: ok, ${studied} rebuilds, ${charged} charges, ${loans} loans due`);
