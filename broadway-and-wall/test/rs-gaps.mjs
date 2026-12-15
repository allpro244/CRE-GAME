// THE MONTH'S TYPESCRIPT GAPS (RUST_PORT_PLAN.md, phase 4: the month in one Rust call).
//
// The month becomes one Rust call when nothing runs in TypeScript between its
// ported steps. This plays months in TypeScript alone (no Rust needed) and,
// at every step wrapped in viaRs (sim.ts), compares the state the step is
// handed with the state the previous step left. Where they differ, code that
// is not yet ported ran in between and changed something: a GAP. It prints the
// month's order of steps with each gap marked, how many there are, and the
// time the month spends in gaps against the time in ported steps.
//
// A gap is a LOWER bound on what is left: unported code that changed nothing
// this month (or changed only module memory, e.g. rivalLedger's OPEX) does not
// show. Run several months and seeds; the gap count reaching 0 on every one is
// phase 4's precondition, and the time share is what the port has left to win.
//
// It also FAILS on a gap that no viaTs or monthMark (sim.ts) covers: see THE MARKS below.
//
//   node test/rs-gaps.mjs [--months 3] [--seeds 550991,12007] [--list] [--levered]
import { assertFreshBundle } from "./fresh.mjs";
import { createHash } from "node:crypto";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MONTHS = Number(arg("--months", 3));
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
const LIST = process.argv.includes("--list");
// --levered: the player opens with a few levered deeds (test/rs-player.mjs), so the holdings loop and the line run
const lever = process.argv.includes("--levered") ? (await import("./rs-player.mjs")).leverPlayer : null;

const replacer = (_k, v) => (ArrayBuffer.isView(v) && !(v instanceof DataView) ? Array.from(v) : v);
const hash = (s) => createHash("md5").update(JSON.stringify(s, replacer)).digest("hex");

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;

/** gap key "after → before" -> { n, ms } over every month and seed */
const gaps = new Map();
let stepMs = 0, gapMs = 0, hashMs = 0, monthsPlayed = 0;
let depth = 0, lastHash = null, lastName = "(month opens)", lastT = 0;
/** stretches that took time but left the state as they found it (unported code that did nothing this month, or only module memory) */
const quiet = new Map();
const SLOW_MS = 5;
const note = (key, ms) => { const g = gaps.get(key) ?? { n: 0, ms: 0 }; g.n++; g.ms += ms; gaps.set(key, g); };
// THE MARKS (sim.ts viaTs / monthMark). A month driven by Rust holds the state in Rust across consecutive steps and
// gives it back only where the month says TypeScript runs. A gap no mark covers is TypeScript writing a state Rust
// holds: under the switch-on it writes a stale copy and the write is lost. Such a gap FAILS this test.
// (A read no mark covers cannot be seen by hashing; test/rs-drive.mjs --held catches what it changes.)
let tsMark = true, tsDepth = 0, sawTs = true;
const unmarked = new Map();
E.monthMarkHook.mark = (_s, at) => { tsMark = at === "ts"; if (tsMark) sawTs = true; };
E.monthMarkHook.ts = (_name, _s, run) => { sawTs = true; tsDepth++; try { return run(); } finally { tsDepth--; } };
E.monthStepHook.on = (name, s, run) => {
  if (depth > 0) return run(); // a step inside a step: part of the outer one
  const t0 = performance.now();
  const h0 = hash(s);
  const t1 = performance.now();
  hashMs += t1 - t0;
  const between = t0 - lastT;
  if (lastHash !== null) {
    gapMs += between;
    if (h0 !== lastHash) {
      note(`${lastName} → ${name}`, between);
      if (!(sawTs || tsMark || tsDepth > 0)) unmarked.set(`${lastName} → ${name}`, (unmarked.get(`${lastName} → ${name}`) ?? 0) + 1);
    }
    else if (between > SLOW_MS) quiet.set(`${lastName} → ${name}`, (quiet.get(`${lastName} → ${name}`) ?? 0) + between);
  }
  depth++;
  let r;
  try { r = run(); } finally { depth--; }
  const t2 = performance.now();
  stepMs += t2 - t1;
  lastHash = hash(s);
  sawTs = tsMark || tsDepth > 0;
  lastName = name;
  lastT = performance.now();
  hashMs += lastT - t2;
  return r;
};

const order = [];
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  if (lever) g = lever(E, g, parcels);
  for (let m = 1; m <= MONTHS; m++) {
    lastHash = null; lastName = "(month opens)";
    const t0 = performance.now();
    const h0 = hash(g);
    hashMs += performance.now() - t0;
    // the month's opening: from advanceMonth's call to the first step
    const open = { h: h0, t: performance.now() };
    let first = true;
    const inner = E.monthStepHook.on;
    E.monthStepHook.on = (name, s, run) => {
      if (first && depth === 0) {
        first = false;
        const h = hash(s);
        if (h !== open.h) note(`(month opens) → ${name}`, performance.now() - open.t);
        gapMs += performance.now() - open.t;
        lastT = performance.now();
      }
      if (depth === 0 && seed === SEEDS[0] && m === 1) order.push(name);
      return inner(name, s, run);
    };
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    E.monthStepHook.on = inner;
    // the month's close: from the last step to advanceMonth's return
    gapMs += performance.now() - lastT;
    if (hash(g) !== lastHash) note(`${lastName} → (month closes)`, performance.now() - lastT);
    lastHash = null; // what runs between months (a new game's opening listings) is no gap of the month
    monthsPlayed++;
  }
}
E.monthStepHook.on = null;

const rows = [...gaps.entries()].sort((a, b) => b[1].ms - a[1].ms);
if (LIST) console.log(`      the month's ported steps in order (seed ${SEEDS[0]}, month 1): ${order.join(", ")}`);
console.log(`      ${rows.length} gap(s) where TypeScript between two ported steps changed the state (${monthsPlayed} month(s), seeds ${SEEDS.join(",")}):`);
for (const [k, v] of rows) console.log(`        ${(v.ms / 1000).toFixed(2).padStart(7)} s  ${String(v.n).padStart(3)}x  ${k}`);
const q = [...quiet.entries()].sort((a, b) => b[1] - a[1]);
if (q.length) console.log(`      ${q.length} stretch(es) over ${SLOW_MS} ms that left the state unchanged (TypeScript still to port, idle here):\n${q.map(([k, ms]) => `        ${(ms / 1000).toFixed(2).padStart(7)} s  ${k}`).join("\n")}`);
const tot = stepMs + gapMs;
console.log(`      time: ported steps ${(stepMs / 1000).toFixed(1)} s (${((100 * stepMs) / tot).toFixed(0)}%), TypeScript between them ${(gapMs / 1000).toFixed(1)} s (${((100 * gapMs) / tot).toFixed(0)}%); hashing ${(hashMs / 1000).toFixed(1)} s not counted`);
for (const [k, n] of unmarked) console.error(`FAIL  ${n}x ${k}: TypeScript changed the state between two steps with no viaTs or monthMark around it (sim.ts), so a month held in Rust would lose the change`);
console.log(`rs-gaps: ${rows.length ? `${rows.length} gap(s) left before the month is one Rust call` : "no gaps: the month is ported steps end to end"}${unmarked.size ? `; ${unmarked.size} UNMARKED` : ", every one marked"}`);
if (unmarked.size) process.exit(1);
