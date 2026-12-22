// The town's households do not pile up as rows. Off the island one row stands for several households, and people moving
// out, pairing up and parting splits rows. The register is meant to put light rows back together past 8,500
// (households.rs MERGE_AT) and it never did: it asked for two rows with the same employer. A small town went from 3,200
// such rows to 12,400 in 50 years, and Great City from 5,000 to 22,000 in five, each one read every month.
//
//   node test/household-rows.mjs
import assert from "node:assert/strict";
import { harnessEngine, reviver } from "./rs-engine.mjs";
import { loadCity } from "./city.mjs";

Object.assign(process.env, { BW_SIZE: "hamlet", BW_SEED: "20261216", CITY_SEEDS: "", BW_STREETS: "natural", BW_DENSITY: "" });
const E = await harnessEngine();
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
E.loadTown(parcels, adjacency);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const RENT = 0, NONE = -1, UNEMP = -2, RETIRED = -4;   // tables.rs TEN_RENT, EMP_*
const works = (x) => x !== NONE && x !== UNEMP && x !== RETIRED;

/** The register's totals: rows off the island, households, people, jobs held, a year's pay, savings, homes' debt. */
function totals(h) {
  const a = h.a, o = { rows: 0, households: 0, people: 0, jobs: 0, pay: 0, savings: 0, mortgages: 0 }, trades = {};
  for (let i = 0; i < h.n; i++) {
    const w = a.wt[i];
    if (a.ten[i] !== RENT) o.rows++;
    o.households += w; o.people += w * (a.adults[i] + a.kids[i]); o.savings += w * a.sav[i]; o.mortgages += w * a.mort[i];
    for (const k of [1, 2, 3]) if (works(a["emp" + k][i])) { o.jobs += w; o.pay += w * a["wage" + k][i]; trades[a["ind" + k][i]] = (trades[a["ind" + k][i]] ?? 0) + w; }
  }
  return { o, trades };
}

let s = E.firstListings(E.newGame(777, parcels), parcels, bbls);
s = E.advanceMonth(s, parcels, bbls, adjacency);
E.checkpoint(s);
s = JSON.parse(E.heldText(), reviver);
// an old town's register: every household off the island in six rows of a sixth, none quite like another
const K = 6, f = Array.from({ length: K }, (_, c) => 0.4 + 0.24 * c), h = s.households, a = h.a, from = [];
for (let i = 0; i < h.n; i++) for (let c = 0; c < (a.ten[i] === RENT ? 1 : K); c++) from.push([i, a.ten[i] === RENT ? 1 : f[c], a.ten[i] === RENT ? 1 : 1 / K]);
const cap = 2 ** Math.ceil(Math.log2(from.length + 1));
for (const k of Object.keys(a)) {
  const was = a[k], now = new was.constructor(cap);
  from.forEach(([i, x, w], q) => { now[q] = k === "wt" ? was[i] * w : ["wage1", "wage2", "wage3", "sav", "mort"].includes(k) ? was[i] * x : k === "id" ? q + 1 : was[i]; });
  a[k] = now;
}
h.n = from.length; h.cap = cap; h.nextId = from.length + 1;
const was = totals(h);
assert.ok(was.o.rows > 10_000, "the old town has more rows than the register keeps");

E.touched(s); E.checkpoint(s);
const r = E.rs.state_step_held("tickHouseholdRegister");
assert.ok(!String(r).startsWith("error"), r);
const now = totals(JSON.parse(E.heldText(), reviver).households);
check(now.o.rows <= 8_500, `${was.o.rows.toLocaleString("en-US")} rows off the island are put back to ${now.o.rows.toLocaleString("en-US")}`);
// a month of births, moves and hiring goes by too: what is left must be that, not households or dollars lost in the merging
for (const k of ["households", "people", "jobs", "pay", "savings", "mortgages"]) check(Math.abs(now.o[k] / was.o[k] - 1) < 0.02, `${k} are kept: ${(100 * (now.o[k] / was.o[k] - 1)).toFixed(2)}% in a month`);
const moved = Object.keys({ ...was.trades, ...now.trades }).reduce((t, k) => t + Math.abs((now.trades[k] ?? 0) - (was.trades[k] ?? 0)), 0) / was.o.jobs;
check(moved < 0.05, `jobs stay in their trades: ${(100 * moved).toFixed(1)}% differ`);
console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
