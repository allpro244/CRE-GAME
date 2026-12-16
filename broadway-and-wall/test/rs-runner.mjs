// THE MONTH'S GLUE IN RUST, STRETCH BY STRETCH (RUST_PORT_PLAN.md phase 4, "the phase-4 runner").
//
// engine-rs month/runner.rs is sim.ts tickMonthSteps as a table: the ported steps in order, the conditions around
// them and the locals carried between them. It runs from an entry to the next one still in TypeScript and says
// where it stopped. This plays the month in TypeScript alone and, through sim.ts's hooks (monthStepHook, and
// monthMarkHook's viaTs and marks), takes the state at the two ends of every stretch the month spends outside
// TypeScript. The runner is started on the state at each stretch's start and must give the state, the locals and
// the stopping entry TypeScript reached at its end. It also checks the table against the month: the steps
// TypeScript ran in a stretch are the table's, in its order, and a table entry TypeScript skipped is a conditional
// one. Nothing in the game calls the runner yet.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-runner.mjs --typed <dir> [--months 12] [--seeds 550991,12007] [--levered]
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";
import { leverPlayer } from "./rs-player.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
const HELD = process.argv.includes("--held");
if (!TYPED) { console.error("rs-runner: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 12));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
if (!E.monthMarkHook) { console.error("rs-runner: sim.ts has no monthMarkHook (the held state's marks, #1318)"); process.exit(2); }

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
/** The first differences between two JSON values. */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`); return; }
  if (a.__ta && b.__ta) { if (a.b64 !== b.b64) out.push(`${path}: typed column differs`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

/** [name, "rs" | "ts", when] — month/runner.rs MONTH */
const TABLE = JSON.parse(rs.month_table());
const TS_AT = TABLE.map(([, k], i) => (k === "ts" ? i : -1)).filter((i) => i >= 0);
console.log(`      the runner's month: ${TABLE.length} entries, ${TS_AT.length} still in TypeScript (${TS_AT.map((i) => TABLE[i][0]).join(", ")})`);
const nextTs = (i) => TS_AT.find((j) => j >= i) ?? null;

const city = loadCity(0, E.normalizeParcels);
const { adjacency } = city;
const PARCELS_TEXT = JSON.stringify(city.parcels);

let bad = 0, stretches = 0, empty = 0;
const ran = {};
for (const seed of SEEDS) {
  const parcels = JSON.parse(PARCELS_TEXT), bbls = [...city.bbls];
  rs.parcels_load(PARCELS_TEXT);
  rs.adjacency_load(JSON.stringify(adjacency ?? null));
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  if (process.argv.includes("--levered")) g = leverPlayer(E, g, parcels);
  const t0 = performance.now();
  let rsMs = 0;
  for (let m = 1; m <= MONTHS && !bad; m++) {
    // where the month is: the last TypeScript entry passed (-1 as it opens: the month starts in the table, its
    // prologue and set-up included), whether TypeScript runs now (a mark's stretch or a viaTs), how deep in hooked
    // calls, and the stretch being taken. advanceMonth's month: its prologue runs (Ctx.prologue).
    let tsAt = -1, inTs = true, depth = 0, open = null, drawnAtOpen = null, locMemo = null, nw = null;
    const ctxNow = (s) => ({ drawnAtOpen, locMemo: E.locMemoOf(s) ?? locMemo, nw, prologue: true });
    const begin = (s) => { if (!open && !bad) open = { from: tsAt + 1, text: JSON.stringify(s, replacer), ctx: ctxNow(s), steps: [] }; inTs = false; };
    const end = (s, at) => {
      inTs = true;
      if (!open || bad) return;
      const st = open; open = null;
      stretches++;
      if (!st.steps.length) empty++;
      const wantText = JSON.stringify(s, replacer);
      // the table against the month: what TypeScript ran is the table's stretch, in order, less conditional entries
      const stop = nextTs(st.from);
      const table = TABLE.slice(st.from, stop ?? TABLE.length);
      let j = 0;
      for (const name of st.steps) {
        while (j < table.length && table[j][0] !== name) {
          if (table[j][2] === "Always") { bad++; console.error(`FAIL  seed ${seed} month ${m}: the table runs ${table[j][0]} where the month ran ${name} (stretch from ${TABLE[st.from - 1]?.[0] ?? "the month's start"})`); return; }
          j++;
        }
        if (j === table.length) { bad++; console.error(`FAIL  seed ${seed} month ${m}: the month ran ${name}, which the table's stretch from ${TABLE[st.from - 1]?.[0] ?? "the month's start"} does not hold`); return; }
        j++;
      }
      for (; j < table.length; j++) if (table[j][2] === "Always") { bad++; console.error(`FAIL  seed ${seed} month ${m}: the table runs ${table[j][0]}, which the month did not`); return; }
      if (stop !== at) { bad++; console.error(`FAIL  seed ${seed} month ${m}: the table stops at ${TABLE[stop]?.[0] ?? "the month's end"}, the month at ${TABLE[at]?.[0] ?? "its end"}`); return; }
      // ...and the runner on the stretch's first state
      const t = performance.now();
      // --held: the runner on the state held in Rust (state_hold, month_run_held, state_held), the slot the interface's
      // calls share (src/iface): the same month on the one copy, no second one
      const got = HELD ? (() => {
        const h = rs.state_hold(st.text); if (h) return h;
        const r = rs.month_run_held(JSON.stringify(st.ctx), st.from); if (r.startsWith("error: ")) return r;
        const o = JSON.parse(r); return JSON.stringify({ at: o.at, ctx: o.ctx, state: JSON.parse(rs.state_held()) });
      })() : rs.month_run(st.text, JSON.stringify(st.ctx), st.from);
      rsMs += performance.now() - t;
      if (got.startsWith("error: ")) { bad++; console.error(`FAIL  seed ${seed} month ${m}: the runner from ${TABLE[st.from][0]}: ${got.slice(0, 300)}`); return; }
      const out = JSON.parse(got);
      const diffs = [];
      if (out.at !== at) diffs.push(`stopped at ${TABLE[out.at]?.[0] ?? "the month's end"}, TypeScript at ${TABLE[at]?.[0] ?? "the month's end"}`);
      diff(JSON.parse(wantText), out.state, "$", diffs);
      // the locals the rest of the month reads (debtClaims's drawnAtOpen, the line's memo, markMonth's net worth)
      const want = ctxNow(s);
      if (st.steps.includes("monthOpens")) diff(want.drawnAtOpen, out.ctx.drawnAtOpen ?? null, "ctx.drawnAtOpen", diffs);
      if (st.steps.includes("debtClaims")) diff(want.locMemo, out.ctx.locMemo ?? null, "ctx.locMemo", diffs);
      if (st.steps.includes("markMonth")) diff(JSON.parse(JSON.stringify(want.nw)), out.ctx.nw ?? null, "ctx.nw", diffs);
      if (diffs.length) { bad++; console.error(`FAIL  seed ${seed} month ${m}: the runner from ${TABLE[st.from][0]} (${st.steps.length} steps) differs\n        ${diffs.join("\n        ")}`); return; }
      for (const n of st.steps) ran[n] = (ran[n] ?? 0) + 1;
    };
    E.monthStepHook.on = (name, s, run) => {
      if (depth > 0) return run();
      // the month's first step turns it, and its stretch opens before the first mark
      if (name === "monthOpens") begin(s);
      if (inTs) { depth++; try { return run(); } finally { depth--; } }
      open?.steps.push(name);
      depth++;
      let r;
      try { r = run(); } finally { depth--; }
      if (name === "monthOpens") drawnAtOpen = s.loc?.drawnTotal ?? 0;
      if (name === "holdingsMonth" || name === "debtClaims") locMemo = r ?? null;
      if (name === "markMonth") nw = r;
      return r;
    };
    E.monthMarkHook.ts = (name, s, run) => {
      if (depth > 0 || inTs) { depth++; try { return run(); } finally { depth--; } }
      const at = TABLE.findIndex(([n, k], i) => k === "ts" && i > tsAt && n === name);
      if (at < 0) { bad++; console.error(`FAIL  seed ${seed} month ${m}: viaTs ${name} is not a TypeScript entry after ${TABLE[tsAt]?.[0] ?? "the month's start"}`); }
      end(s, at < 0 ? null : at);
      tsAt = Math.max(at, tsAt);
      depth++;
      try { return run(); } finally { depth--; begin(s); }
    };
    E.monthMarkHook.mark = (s, at) => {
      if (depth > 0) return;
      if (at === "rs") { begin(s); return; }
      if (inTs) return;
      const i = nextTs(tsAt + 1);
      end(s, i);
      tsAt = i ?? TABLE.length;
    };
    try { g = E.advanceMonth(g, parcels, bbls, adjacency); } finally { E.monthStepHook.on = null; E.monthMarkHook.ts = null; E.monthMarkHook.mark = null; }
  }
  console.log(`      seed ${seed}: ${MONTHS} month(s) in ${((performance.now() - t0) / 1000).toFixed(1)} s (the runner ${(rsMs / 1000).toFixed(1)} s)`);
  if (bad) break;
}
console.log(`      ${stretches} stretches run by the runner (${empty} empty), ${Object.keys(ran).length} steps: ${Object.entries(ran).map(([k, n]) => `${k} ${n}`).join(", ")}`);
if (bad) { console.error("rs-runner: the runner's month differs from TypeScript's"); process.exit(1); }
console.log("rs-runner: the runner plays every stretch of the month TypeScript plays");
